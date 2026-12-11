// Website for the recipes: reads the markdown in inhalt/ and shows one recipe per view (…/rezepte/slug),
// with the table of contents as start view (…/rezepte/) and the links to the original recipes (…/rezepte/links).
// The addresses are real paths (history.pushState); GitHub Pages answers them with 404.html, which
// forwards to the start page (see there), and the service worker answers them with the start page.

import {
  parseIndex,
  parseCategory,
  tocName,
  plainText,
  sourceParts,
  inlineTokens,
  hasSeparator,
  slugify,
  COLUMN_BREAK,
} from "./parser.js";
import { searchUnit, matchUnit, queryWords, highlightParts } from "./search.js";

const $ = (sel) => document.querySelector(sel);
const pageEl = $("#page");

// ---------- data ----------

async function fetchText(path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${res.statusText}`);
  return res.text();
}

async function loadAll() {
  const index = parseIndex(await fetchText("inhalt/rezepte.md"));
  const texts = await Promise.all(
    index.files.map((f) => fetchText(`inhalt/${f}`)),
  );
  const categories = texts.map((t, i) => parseCategory(t, index.files[i]));
  // pages in order (recipes, then the links page), with unique slugs
  const pages = [];
  const used = new Set();
  const unique = (s) => {
    let u = s;
    let n = 2;
    while (used.has(u)) u = `${s}-${n++}`;
    used.add(u);
    return u;
  };
  used.add("links");
  for (const cat of categories) {
    cat.children.forEach((recipe) => {
      recipe.slug = unique(slugify(recipe.title));
      recipe.category = cat;
      recipe.search = searchUnit(recipe);
      recipe.children.forEach((sub) => {
        sub.slug = slugify(sub.title);
        sub.search = searchUnit(sub, recipe);
      });
      pages.push(recipe);
    });
  }
  pages.push({
    slug: "links",
    links: true,
    title: "Links zu den Originalrezepten",
  });
  return { index, categories, pages };
}

// ---------- inline text ----------

const esc = (s) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

function inlineHtml(s, notes) {
  return inlineTokens(s)
    .map((t) => {
      if (t.type === "bold") return `<b>${inlineHtml(t.text, notes)}</b>`;
      if (t.type === "shy") return "&shy;";
      if (t.type === "footnote") {
        notes.push(inlineHtml(t.text, notes));
        return `<sup>${notes.length}</sup>`;
      }
      return esc(t.text);
    })
    .join("");
}

function sourceHtml(value) {
  return sourceParts(value)
    .map((p) =>
      p.url
        ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url)}</a>`
        : esc(p.text),
    )
    .join(", ");
}

function marked(text, words) {
  return highlightParts(text, words)
    .map((p) => (p.hit ? `<mark>${esc(p.text)}</mark>` : esc(p.text)))
    .join("");
}

function tocLabel(node, words = []) {
  const mark = node.meta.Markierung
    ? `<span class="marker">${esc(node.meta.Markierung)}</span> `
    : "";
  return mark + marked(tocName(node), words);
}

// ---------- blocks ----------

function listHtml(list, notes) {
  const tag = list.ordered ? "ol" : "ul";
  const items = list.items
    .filter((it) => it.text !== COLUMN_BREAK) // only a layout hint for the PDF
    .map(
      (it) =>
        `<li>${inlineHtml(it.text, notes)}${it.list ? listHtml(it.list, notes) : ""}</li>`,
    );
  return `<${tag}>${items.join("")}</${tag}>`;
}

function blockHtml(b, notes) {
  if (b.type === "para") return `<p>${inlineHtml(b.text, notes)}</p>`;
  if (b.type === "label")
    return `<p class="label">${inlineHtml(b.text, notes)}</p>`;
  if (b.type === "list") return listHtml(b, notes);
  if (b.type === "images") {
    const rows = b.rows.map(
      (row) =>
        `<div class="photo-row">${row
          .map(
            (img) =>
              `<img src="bilder/${encodeURI(img.src)}" alt="" loading="lazy" style="width:${imgWidth(img.width)}">`,
          )
          .join("")}</div>`,
    );
    return `<div class="photos">${rows.join("")}</div>`;
  }
  return "";
}

// "180pt" in the PDF (text width 17cm ≈ 482pt) -> share of the page width
function imgWidth(w) {
  const pt = parseFloat(w) || 250;
  return `${Math.min(100, Math.round((pt / 482) * 100 * 0.75))}%`;
}

/**
 * Splits a recipe body into: introduction (text before the first label), groups (a label like "Zutaten:"
 * with the lists and text below it) and photos.
 */
function splitBody(blocks) {
  const intro = [];
  const groups = [];
  const images = [];
  for (const b of blocks) {
    if (b.type === "images") images.push(b);
    else if (b.type === "label") groups.push([b]);
    else if (groups.length) groups[groups.length - 1].push(b);
    else intro.push(b);
  }
  return { intro, groups, images };
}

function bodyHtml(node, notes) {
  const { intro, groups, images } = splitBody(node.blocks);
  let html = intro
    .map((b) => blockHtml(b, notes).replace("<p>", '<p class="intro">'))
    .join("");
  if (groups.length) {
    html += `<div class="recipe-body">${groups.map((g) => `<div class="group">${g.map((b) => blockHtml(b, notes)).join("")}</div>`).join("")}</div>`;
  }
  html += images.map((b) => blockHtml(b, notes)).join("");
  return html;
}

// ---------- views ----------

// the table of contents, filtered by the search words (all categories and links when there are none)
function tocHtml(categories, words) {
  const item = (cls, href, node, match) => {
    // why it was found: the matching ingredients, or an excerpt of the step
    const why = match
      ? [...match.ingredients.slice(0, 3), ...match.steps]
          .map((t) => marked(t, words))
          .join(" · ")
      : "";
    return `<li class="${cls}${match ? " hit" : ""}"><a href="${pageUrl(href)}">${tocLabel(node, words)}${why ? `<span class="toc-why">${why}</span>` : ""}</a></li>`;
  };
  const columns = [];
  categories.forEach((cat, i) => {
    const items = [];
    for (const r of cat.children) {
      const own = matchUnit(r.search, words);
      const subs = r.children
        .map((s) => [s, matchUnit(s.search, words)])
        .filter(([, m]) => m);
      if (!own && !subs.length) continue;
      items.push(item("toc-recipe", r.slug, r, own));
      for (const [s, m] of subs)
        items.push(item("toc-sub", s.slug, s, m));
    }
    if (!words.length && i === categories.length - 1) {
      items.push(
        `<li class="toc-sec toc-links"><a href="${pageUrl("links")}">Links zu den Originalrezepten</a></li>`,
      );
    }
    // every category keeps its column while searching, so the columns don't jump while typing
    if (!items.length)
      items.push('<li class="no-hits">keine Treffer</li>');
    columns.push(
      `<ul class="toc"><li class="toc-sec"><span>${esc(tocName(cat))}</span></li>${items.join("")}</ul>`,
    );
  });
  return columns.join("");
}

let searchQuery = ""; // kept while going to a recipe and back

function homeHtml(data) {
  const { index, categories } = data;
  return `
    <div class="title-block">
      <hr>
      <div class="title">${esc(index.title)}</div>
      <div class="version">${esc(index.version)}</div>
      <hr>
      <div class="author">${esc(index.author)}</div>
      <hr>
    </div>
    <section class="contents">
      <div class="contents-header">
        <h2>Inhaltsverzeichnis</h2>
        <div class="search${searchQuery ? " open" : ""}" id="search-box">
          <button type="button" class="search-button" id="search-button" aria-label="Suchen" title="Suchen"
            aria-expanded="${searchQuery ? "true" : "false"}" aria-controls="search">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
              <circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/>
            </svg>
          </button>
          <input type="search" id="search" placeholder="Suchen" aria-label="Suchen"
            autocomplete="off" spellcheck="false" value="${esc(searchQuery)}" tabindex="${searchQuery ? 0 : -1}">
        </div>
      </div>
      <div class="toc-columns" id="toc">${tocHtml(categories, queryWords(searchQuery))}</div>
    </section>
    <footer class="site-footer">
      <div class="site-footer-row">
        <small>${COPYRIGHT}</small>
        <small><a href="/">${LINK_ICON}Projekte</a> &middot; <a href="Rezepte.pdf">${LINK_ICON}PDF-Version</a> &middot; <a href="https://github.com/julvol/rezepte" target="_blank" rel="noopener">${LINK_ICON}GitHub</a></small>
      </div>
    </footer>`;
}

// on every page: in the footer of the start page and in front of the source on the other pages
const COPYRIGHT = "&copy; 2026 julvol";

// arrow out of a square in front of the footer links (as in discgolfstats)
const LINK_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3h7v7M21 3l-10 10M18 14v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/></svg>';

function initSearch() {
  const box = $("#search-box");
  const toggle = $("#search-button");
  const input = $("#search");
  const toc = $("#toc");
  const setOpen = (open) => {
    box.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", open);
    input.tabIndex = open ? 0 : -1;
  };
  const setQuery = (q) => {
    input.value = q;
    searchQuery = q;
    toc.innerHTML = tocHtml(data.categories, queryWords(q));
  };
  input.addEventListener("input", () => setQuery(input.value));
  // magnifying glass (as in discgolfstats): opens the field; closes it again if it is empty
  toggle.addEventListener("mousedown", (e) => e.preventDefault()); // keeps the focus, so blur below doesn't fire first
  toggle.addEventListener("click", () => {
    if (box.classList.contains("open") && !input.value) {
      setOpen(false);
      input.blur();
    } else {
      setOpen(true);
      input.focus();
    }
  });
  input.addEventListener("blur", () => {
    if (!input.value) setOpen(false);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const first = toc.querySelector(".hit a"); // not a recipe that is only listed for its sub-recipes
      if (first) navigate(first.getAttribute("href"));
    } else if (e.key === "Escape") {
      setQuery("");
      setOpen(false);
      input.blur();
    }
  });
}

function recipeHtml(recipe) {
  const notes = [];
  let html = "";
  html += `<h1>${inlineHtml(recipe.title, notes)}</h1>`;
  html += bodyHtml(recipe, notes);
  if (recipe.children.length) {
    html += `<div class="sub-recipes">${recipe.children
      .map(
        (s) =>
          `<section class="sub-recipe" id="sub-${s.slug}"><h2>${inlineHtml(s.title, notes)}</h2>${bodyHtml(s, notes)}</section>`,
      )
      .join("")}</div>`;
  }
  if (hasSeparator(recipe)) html += '<div class="separator">Ξ · Ξ · Ξ</div>';

  // footer of the page: footnotes, then copyright · source, then the sources of sub-recipes by name
  let footer = "";
  if (notes.length)
    footer += `<div class="footnotes">${notes.map((n, i) => `<p><sup>${i + 1}</sup> ${n}</p>`).join("")}</div>`;
  const source = recipe.meta.Quelle || recipe.category.meta.Quelle;
  footer += `<div class="source">${COPYRIGHT}${source ? ` &middot; Quelle: ${sourceHtml(source)}` : ""}</div>`;
  for (const s of recipe.children) {
    if (s.meta.Quelle)
      footer += `<div class="source">Quelle ${esc(tocName(s))}: ${sourceHtml(s.meta.Quelle)}</div>`;
  }
  return `<article class="recipe"><div class="recipe-content">${html}</div><footer class="recipe-footer">${footer}</footer></article>`;
}

/** Same list as the last page of the PDF (see linksTex in tools/md2tex.mjs). */
function linksHtml(data) {
  const item = (n, slug) =>
    `<li><a class="name" href="${pageUrl(slug)}">${esc(n.meta.Quellenname || tocName(n))}</a>: ${sourceHtml(n.meta.Quelle)}</li>`;
  const out = [];
  for (const cat of data.categories) {
    const withSource = cat.children
      .flatMap((r) => [
        [r, r.slug],
        ...r.children.map((s) => [s, s.slug]),
      ])
      .filter(([n]) => n.meta.Quelle);
    if (cat.meta.Quelle) {
      out.push(
        `<li>${esc(cat.meta.Quellenname || tocName(cat))}: ${sourceHtml(cat.meta.Quelle)}${
          withSource.length
            ? ` bis auf<ul>${withSource.map(([n, s]) => item(n, s)).join("")}</ul>`
            : ""
        }</li>`,
      );
    } else {
      out.push(...withSource.map(([n, s]) => item(n, s)));
    }
  }
  return `<article class="recipe links"><div class="recipe-content"><h1>Links zu den Originalrezepten</h1><ul>${out.join("")}</ul></div><footer class="recipe-footer"><div class="source">${COPYRIGHT}</div></footer></article>`;
}

// ---------- compact layout ----------

/**
 * Tries a few arrangements of "Zutaten" and "Zubereitung" and keeps the lowest one, so as little as possible
 * has to be scrolled: one below the other (as in the PDF, the ingredients optionally in 2-3 columns) or side by
 * side with different widths. Depends on the recipe: many ingredients and few steps fit differently than
 * few ingredients and many steps.
 */
function arrange(root) {
  for (const body of root.querySelectorAll(".recipe-body")) {
    const groups = body.children.length;
    const width = body.clientWidth;
    const candidates = [{ cls: [] }];
    // ingredients in columns only for longer lists (a few short lines look lost in 3 columns)
    const lines = body.firstElementChild.querySelectorAll("li").length;
    if (width > 560 && lines >= 8) candidates.push({ cls: ["ingredients-2"] });
    if (width > 1000 && lines >= 14) candidates.push({ cls: ["ingredients-3"] });
    if (groups === 2) {
      for (const f of [0.28, 0.34, 0.4, 0.46, 0.52]) {
        if (f * width >= 210 && (1 - f) * width >= 300)
          candidates.push({ cls: ["side-by-side"], frac: f });
      }
    }
    let best = null;
    for (const c of candidates) {
      body.className = ["recipe-body", ...c.cls].join(" ");
      body.style.setProperty("--ingredients-width", c.frac ? `${c.frac * 100}%` : "");
      c.height = body.getBoundingClientRect().height;
      // prefer the PDF arrangement (earlier candidates) unless another one saves noticeably
      if (!best || c.height < best.height * 0.97) best = c;
    }
    body.className = ["recipe-body", ...best.cls].join(" ");
    body.style.setProperty("--ingredients-width", best.frac ? `${best.frac * 100}%` : "");
  }
}

// ---------- navigation ----------

let data = null;

function setNav(id, page, text) {
  const a = $(id);
  a.hidden = !page;
  if (!page) return;
  a.href = pageUrl(page.slug);
  if (text !== undefined) a.querySelector("span").textContent = text;
}

// the folder of index.html: /rezepte/ on GitHub, / with Live Server
const BASE = new URL("../", import.meta.url).pathname;
const pageUrl = (slug) => BASE + slug;

// the slug in the address: "" for the start page, "flammkuchen", "links", or a sub-recipe ("krautsalat")
function currentSlug() {
  if (!location.pathname.startsWith(BASE)) return "";
  const slug = decodeURIComponent(location.pathname.slice(BASE.length));
  return slug === "index.html" ? "" : slug.replace(/\/+$/, "");
}

// old addresses (#/flammkuchen, #/grundrezepte/krautsalat) and the ones 404.html forwards to
// become the new ones: …/rezepte/flammkuchen, …/rezepte/krautsalat
function fromHash() {
  if (!location.hash.startsWith("#/")) return;
  const parts = location.hash.slice(2).split("/").filter(Boolean);
  history.replaceState(null, "", pageUrl(parts.at(-1) ?? ""));
}

function navigate(href) {
  const url = new URL(href, location.href);
  if (url.pathname === location.pathname) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
  show();
}

// links to pages of the site open without loading the page again
function isPageLink(url) {
  if (url.origin !== location.origin || !url.pathname.startsWith(BASE)) return false;
  return /^[^/.]*$/.test(url.pathname.slice(BASE.length)); // not Rezepte.pdf, bilder/…
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href]");
  if (!a || !data || e.defaultPrevented || e.button !== 0) return;
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || a.target) return;
  const url = new URL(a.href);
  if (!isPageLink(url)) return;
  e.preventDefault();
  navigate(url.href);
});

function show() {
  const slug = currentSlug();
  let sub = "";
  let pos = data.pages.findIndex((p) => p.slug === slug);
  if (pos < 0) {
    // a sub-recipe: its recipe's page, scrolled to it
    pos = data.pages.findIndex((p) => p.children?.some((s) => s.slug === slug));
    if (pos >= 0) sub = slug;
    else if (slug) history.replaceState(null, "", pageUrl("")); // unknown: the start page
  }
  const page = data.pages[pos];
  const prev = pos > 0 ? data.pages[pos - 1] : page ? { slug: "" } : null;
  const next = page ? data.pages[pos + 1] : null;

  if (lightbox.open) lightbox.close();
  if (!page) {
    pageEl.innerHTML = homeHtml(data);
    initSearch();
    document.title = "Rezepte";
  } else if (page.links) {
    pageEl.innerHTML = linksHtml(data);
    document.title = `${page.title} – Rezepte`;
  } else {
    pageEl.innerHTML = recipeHtml(page);
    document.title = `${plainText(page.title)} – Rezepte`;
    for (const img of pageEl.querySelectorAll(".photos img")) {
      img.addEventListener("click", () => openPhoto(img));
      img.addEventListener("error", () => {
        const row = img.parentElement;
        img.remove();
        if (!row.children.length) row.remove();
      });
    }
    arrange(pageEl);
  }
  setNav(
    "#prev",
    prev,
    prev && (prev.slug === "" ? "Inhalt" : plainText(prev.title)),
  );
  setNav("#next", next, next && plainText(next.title));
  $("#contents").hidden = !page || prev.slug === "";

  const target = sub && document.getElementById(`sub-${sub}`);
  if (target) target.scrollIntoView({ block: "start" });
  else window.scrollTo(0, 0);
  pageEl.focus({ preventScroll: true });
  wakeLock(!!page && !page.links);
}

// keep the screen on while a recipe is open (while cooking)
let lock = null;
let wantLock = false;
async function wakeLock(on) {
  wantLock = on;
  try {
    if (
      on &&
      !lock &&
      "wakeLock" in navigator &&
      document.visibilityState === "visible"
    ) {
      lock = await navigator.wakeLock.request("screen");
      lock.addEventListener("release", () => {
        lock = null;
      });
    } else if (!on && lock) {
      await lock.release();
      lock = null;
    }
  } catch {
    /* not allowed (e.g. battery saver): the screen just turns off as usual */
  }
}
document.addEventListener("visibilitychange", () => {
  if (wantLock) wakeLock(true);
});

function go(id) {
  const a = $(id);
  if (!a.hidden) navigate(a.getAttribute("href"));
}

// ---------- photos full screen ----------

const lightbox = document.createElement("dialog");
lightbox.className = "lightbox";
lightbox.setAttribute("aria-label", "Foto");
lightbox.tabIndex = -1;
lightbox.innerHTML = `
  <img alt="">
  <!-- icons instead of × ‹ ›, which no font centers in the circle -->
  <button type="button" class="lightbox-button lightbox-close" aria-label="Schließen"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
  <button type="button" class="lightbox-button lightbox-prev" aria-label="Vorheriges Foto"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 5l-7 7 7 7"/></svg></button>
  <button type="button" class="lightbox-button lightbox-next" aria-label="Nächstes Foto"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 5l7 7-7 7"/></svg></button>
  <div class="lightbox-counter"></div>`;
document.body.append(lightbox);
let photos = [];
let photoIndex = 0;

function showPhoto(i) {
  if (i < 0 || i >= photos.length) return;
  photoIndex = i;
  lightbox.querySelector("img").src = photos[i];
  const several = photos.length > 1;
  lightbox.querySelector(".lightbox-prev").hidden = !several || i === 0;
  lightbox.querySelector(".lightbox-next").hidden = !several || i === photos.length - 1;
  lightbox.querySelector(".lightbox-counter").textContent = several ? `${i + 1} / ${photos.length}` : "";
}

function openPhoto(img) {
  const all = [...pageEl.querySelectorAll(".photos img")];
  photos = all.map((im) => im.src);
  showPhoto(all.indexOf(img));
  lightbox.showModal();
  lightbox.focus(); // not the close button, which would show a focus ring right away
}

// a tap on the photo or the dark background closes it; the arrows switch photos
lightbox.addEventListener("click", (e) => {
  if (e.target.closest(".lightbox-prev")) showPhoto(photoIndex - 1);
  else if (e.target.closest(".lightbox-next")) showPhoto(photoIndex + 1);
  else lightbox.close();
});

document.addEventListener("keydown", (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest("input, textarea"))
    return;
  if (lightbox.open) {
    if (e.key === "ArrowLeft") showPhoto(photoIndex - 1);
    else if (e.key === "ArrowRight") showPhoto(photoIndex + 1);
  } else if (e.key === "ArrowLeft") go("#prev");
  else if (e.key === "ArrowRight") go("#next");
});

// swipe left / right to switch photos while one is shown full screen (turning the page by swiping was
// removed: it happened by accident too easily)
let touch = null;
document.addEventListener(
  "touchstart",
  (e) => {
    touch =
      e.touches.length === 1
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }
        : null;
  },
  { passive: true },
);
document.addEventListener(
  "touchend",
  (e) => {
    if (!touch || !lightbox.open) return;
    const dx = e.changedTouches[0].clientX - touch.x;
    const dy = e.changedTouches[0].clientY - touch.y;
    if (
      Date.now() - touch.t < 600 &&
      Math.abs(dx) > 80 &&
      Math.abs(dx) > 2 * Math.abs(dy)
    )
      showPhoto(photoIndex + (dx < 0 ? 1 : -1));
    touch = null;
  },
  { passive: true },
);

// font size
const SIZES = [14, 15, 16, 17, 18, 20, 22, 24];
const root = document.documentElement;
const currentSize = () => parseFloat(getComputedStyle(root).fontSize);
// the size without the user's setting (17px, 16px on phones)
function defaultSize() {
  const own = root.style.getPropertyValue("--font-size");
  root.style.removeProperty("--font-size");
  const px = currentSize();
  if (own) root.style.setProperty("--font-size", own);
  return px;
}
function updateSizeButtons() {
  const cur = currentSize();
  $("#smaller").disabled = cur <= SIZES[0];
  $("#larger").disabled = cur >= SIZES[SIZES.length - 1];
  $("#normal").disabled = cur === defaultSize();
}
function setSize(px) {
  if (px && px !== defaultSize()) {
    root.style.setProperty("--font-size", `${px}px`);
    localStorage.setItem("rezepte-font-size", String(px));
  } else {
    root.style.removeProperty("--font-size");
    localStorage.removeItem("rezepte-font-size");
  }
  updateSizeButtons();
  if (data) arrange(pageEl);
}
function stepSize(dir) {
  const cur = currentSize();
  const i = SIZES.findIndex((s) => s >= cur);
  setSize(
    SIZES[
      Math.max(
        0,
        Math.min(SIZES.length - 1, (i < 0 ? SIZES.length - 1 : i) + dir),
      )
    ],
  );
}
$("#smaller").addEventListener("click", () => stepSize(-1));
$("#larger").addEventListener("click", () => stepSize(1));
$("#normal").addEventListener("click", () => setSize(0));
// "rezepte-schrift": the key before the names in the code were English
const saved = parseFloat(
  localStorage.getItem("rezepte-font-size") ??
    localStorage.getItem("rezepte-schrift"),
);
localStorage.removeItem("rezepte-schrift");
if (SIZES.includes(saved)) root.style.setProperty("--font-size", `${saved}px`);
updateSizeButtons();

// light / dark (open item #15): follows the system setting until the button is used, then the choice is
// remembered. index.html sets the first value before the page is drawn.
function initTheme() {
  const button = $("#theme");
  const system = matchMedia("(prefers-color-scheme: dark)");
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const apply = (theme) => {
    root.dataset.theme = theme;
    const dark = theme === "dark";
    button.title = dark ? "Heller Modus" : "Dunkler Modus";
    button.setAttribute("aria-label", button.title);
    // the browser bar on phones and the installed app
    themeColor.content = getComputedStyle(root).getPropertyValue("--bg").trim();
  };
  apply(
    localStorage.getItem("rezepte-theme") || (system.matches ? "dark" : "light"),
  );
  button.addEventListener("click", () => {
    const theme = root.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem("rezepte-theme", theme);
    apply(theme);
  });
  system.addEventListener("change", () => {
    if (!localStorage.getItem("rezepte-theme"))
      apply(system.matches ? "dark" : "light");
  });
}
initTheme();

let resizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    updateSizeButtons(); // the default differs between phone and larger screens
    if (data) arrange(pageEl);
  }, 150);
});

// ---------- start ----------

try {
  data = await loadAll();
  $("#version").textContent = data.index.version;
  await document.fonts.ready;
  fromHash();
  window.addEventListener("popstate", show);
  window.addEventListener("hashchange", () => {
    fromHash();
    show();
  });
  show();
} catch (e) {
  pageEl.innerHTML = `<p class="error">Die Rezepte konnten nicht geladen werden.\n${esc(String(e.message || e))}</p>`;
}

// installable app and offline use (see sw.js)
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
