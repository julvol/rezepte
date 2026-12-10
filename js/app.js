// Website for the recipes: reads the markdown in inhalt/ and shows one recipe per view (#/slug),
// with the table of contents as start view (#/) and the links to the original recipes (#/links).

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
const seite = $("#seite");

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
    ? `<span class="markierung">${esc(node.meta.Markierung)}</span> `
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
        `<div class="reihe">${row
          .map(
            (img) =>
              `<img src="bilder/${encodeURI(img.src)}" alt="" loading="lazy" style="width:${imgWidth(img.width)}">`,
          )
          .join("")}</div>`,
    );
    return `<div class="bilder">${rows.join("")}</div>`;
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
    .map((b) => blockHtml(b, notes).replace("<p>", '<p class="einleitung">'))
    .join("");
  if (groups.length) {
    html += `<div class="koerper">${groups.map((g) => `<div class="gruppe">${g.map((b) => blockHtml(b, notes)).join("")}</div>`).join("")}</div>`;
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
    return `<li class="${cls}${match ? " treffer" : ""}"><a href="#/${href}">${tocLabel(node, words)}${why ? `<span class="toc-treffer">${why}</span>` : ""}</a></li>`;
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
      items.push(item("toc-rez", r.slug, r, own));
      for (const [s, m] of subs)
        items.push(item("toc-sub", `${r.slug}/${s.slug}`, s, m));
    }
    if (!words.length && i === categories.length - 1) {
      items.push(
        '<li class="toc-sec toc-links"><a href="#/links">Links zu den Originalrezepten</a></li>',
      );
    }
    // every category keeps its column while searching, so the columns don't jump while typing
    if (!items.length)
      items.push('<li class="keine-treffer">keine Treffer</li>');
    columns.push(
      `<ul class="toc"><li class="toc-sec"><a href="#/${cat.children[0].slug}">${esc(tocName(cat))}</a></li>${items.join("")}</ul>`,
    );
  });
  return columns.join("");
}

let searchQuery = ""; // kept while going to a recipe and back

function homeHtml(data) {
  const { index, categories } = data;
  return `
    <div class="titelblock">
      <hr>
      <div class="titel">${esc(index.title)}</div>
      <div class="version">${esc(index.version)}</div>
      <hr>
      <div class="autor">${esc(index.author)}</div>
      <hr>
      <div class="pdf"><a href="Rezepte.pdf">Als PDF</a></div>
    </div>
    <section class="inhalt">
      <div class="inhalt-kopf">
        <h2>Inhaltsverzeichnis</h2>
        <div class="suche${searchQuery ? " offen" : ""}" id="suchbox">
          <button type="button" class="suche-knopf" id="suche-knopf" aria-label="Suchen" title="Suchen"
            aria-expanded="${searchQuery ? "true" : "false"}" aria-controls="suche">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
              <circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/>
            </svg>
          </button>
          <input type="search" id="suche" placeholder="Suchen" aria-label="Suchen"
            autocomplete="off" spellcheck="false" value="${esc(searchQuery)}" tabindex="${searchQuery ? 0 : -1}">
        </div>
      </div>
      <div class="toc-spalten" id="toc">${tocHtml(categories, queryWords(searchQuery))}</div>
    </section>`;
}

function initSearch() {
  const box = $("#suchbox");
  const toggle = $("#suche-knopf");
  const input = $("#suche");
  const toc = $("#toc");
  const setOpen = (open) => {
    box.classList.toggle("offen", open);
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
    if (box.classList.contains("offen") && !input.value) {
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
      const first = toc.querySelector(".treffer a"); // not a recipe that is only listed for its sub-recipes
      if (first) location.hash = first.getAttribute("href");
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
    html += `<div class="unterrezepte">${recipe.children
      .map(
        (s) =>
          `<section class="unterrezept" id="u-${s.slug}"><h2>${inlineHtml(s.title, notes)}</h2>${bodyHtml(s, notes)}</section>`,
      )
      .join("")}</div>`;
  }
  if (hasSeparator(recipe)) html += '<div class="trenner">Ξ · Ξ · Ξ</div>';

  // footer of the page: footnotes, then the source(s) (sub-recipes with their own source by name)
  let footer = "";
  if (notes.length)
    footer += `<div class="fussnoten">${notes.map((n, i) => `<p><sup>${i + 1}</sup> ${n}</p>`).join("")}</div>`;
  const source = recipe.meta.Quelle || recipe.category.meta.Quelle;
  if (source) footer += `<div class="quelle">Quelle: ${sourceHtml(source)}</div>`;
  for (const s of recipe.children) {
    if (s.meta.Quelle)
      footer += `<div class="quelle">Quelle ${esc(tocName(s))}: ${sourceHtml(s.meta.Quelle)}</div>`;
  }
  return `<article class="rezept"><div class="rezept-inhalt">${html}</div>${footer ? `<footer class="rezept-fuss">${footer}</footer>` : ""}</article>`;
}

/** Same list as the last page of the PDF (see linksTex in tools/md2tex.mjs). */
function linksHtml(data) {
  const item = (n, slug) =>
    `<li><a class="name" href="#/${slug}">${esc(n.meta.Quellenname || tocName(n))}</a>: ${sourceHtml(n.meta.Quelle)}</li>`;
  const out = [];
  for (const cat of data.categories) {
    const withSource = cat.children
      .flatMap((r) => [
        [r, r.slug],
        ...r.children.map((s) => [s, `${r.slug}/${s.slug}`]),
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
  return `<article class="rezept links"><div class="sektion">Links zu den Originalrezepten</div><ul>${out.join("")}</ul></article>`;
}

// ---------- compact layout ----------

/**
 * Tries a few arrangements of "Zutaten" and "Zubereitung" and keeps the lowest one, so as little as possible
 * has to be scrolled: one below the other (as in the PDF, the ingredients optionally in 2-3 columns) or side by
 * side with different widths. Depends on the recipe: many ingredients and few steps fit differently than
 * few ingredients and many steps.
 */
function arrange(root) {
  for (const body of root.querySelectorAll(".koerper")) {
    const groups = body.children.length;
    const width = body.clientWidth;
    const candidates = [{ cls: [] }];
    // ingredients in columns only for longer lists (a few short lines look lost in 3 columns)
    const lines = body.firstElementChild.querySelectorAll("li").length;
    if (width > 560 && lines >= 8) candidates.push({ cls: ["zutaten-2"] });
    if (width > 1000 && lines >= 14) candidates.push({ cls: ["zutaten-3"] });
    if (groups === 2) {
      for (const f of [0.28, 0.34, 0.4, 0.46, 0.52]) {
        if (f * width >= 210 && (1 - f) * width >= 300)
          candidates.push({ cls: ["neben"], frac: f });
      }
    }
    let best = null;
    for (const c of candidates) {
      body.className = ["koerper", ...c.cls].join(" ");
      body.style.setProperty("--zutaten", c.frac ? `${c.frac * 100}%` : "");
      c.height = body.getBoundingClientRect().height;
      // prefer the PDF arrangement (earlier candidates) unless another one saves noticeably
      if (!best || c.height < best.height * 0.97) best = c;
    }
    body.className = ["koerper", ...best.cls].join(" ");
    body.style.setProperty("--zutaten", best.frac ? `${best.frac * 100}%` : "");
  }
}

// ---------- navigation ----------

let data = null;

function setNav(id, page, text) {
  const a = $(id);
  a.hidden = !page;
  if (!page) return;
  a.href = `#/${page.slug === "" ? "" : page.slug}`;
  if (text !== undefined) a.querySelector("span").textContent = text;
}

function show() {
  const [slug = "", sub = ""] = decodeURIComponent(
    location.hash.replace(/^#\/?/, ""),
  ).split("/");
  const pos = data.pages.findIndex((p) => p.slug === slug);
  const page = data.pages[pos];
  const prev = pos > 0 ? data.pages[pos - 1] : page ? { slug: "" } : null;
  const next = page ? data.pages[pos + 1] : null;

  if (grossbild.open) grossbild.close();
  if (!page) {
    seite.innerHTML = homeHtml(data);
    initSearch();
    document.title = "Rezepte";
  } else if (page.links) {
    seite.innerHTML = linksHtml(data);
    document.title = `${page.title} – Rezepte`;
  } else {
    seite.innerHTML = recipeHtml(page);
    document.title = `${plainText(page.title)} – Rezepte`;
    for (const img of seite.querySelectorAll(".bilder img")) {
      img.addEventListener("click", () => openPhoto(img));
      img.addEventListener("error", () => {
        const row = img.parentElement;
        img.remove();
        if (!row.children.length) row.remove();
      });
    }
    arrange(seite);
  }
  setNav(
    "#zurueck",
    prev,
    prev && (prev.slug === "" ? "Inhalt" : plainText(prev.title)),
  );
  setNav("#weiter", next, next && plainText(next.title));
  $("#inhalt").hidden = !page || prev.slug === "";

  const target = sub && document.getElementById(`u-${sub}`);
  if (target) target.scrollIntoView({ block: "start" });
  else window.scrollTo(0, 0);
  seite.focus({ preventScroll: true });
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
  if (!a.hidden) location.hash = a.getAttribute("href");
}

// ---------- photos full screen ----------

const grossbild = document.createElement("dialog");
grossbild.className = "grossbild";
grossbild.setAttribute("aria-label", "Foto");
grossbild.tabIndex = -1;
grossbild.innerHTML = `
  <img alt="">
  <button type="button" class="gb-knopf gb-zu" aria-label="Schließen">×</button>
  <button type="button" class="gb-knopf gb-zurueck" aria-label="Vorheriges Foto">‹</button>
  <button type="button" class="gb-knopf gb-weiter" aria-label="Nächstes Foto">›</button>
  <div class="gb-zaehler"></div>`;
document.body.append(grossbild);
let photos = [];
let photoIndex = 0;

function showPhoto(i) {
  if (i < 0 || i >= photos.length) return;
  photoIndex = i;
  grossbild.querySelector("img").src = photos[i];
  const several = photos.length > 1;
  grossbild.querySelector(".gb-zurueck").hidden = !several || i === 0;
  grossbild.querySelector(".gb-weiter").hidden = !several || i === photos.length - 1;
  grossbild.querySelector(".gb-zaehler").textContent = several ? `${i + 1} / ${photos.length}` : "";
}

function openPhoto(img) {
  const all = [...seite.querySelectorAll(".bilder img")];
  photos = all.map((im) => im.src);
  showPhoto(all.indexOf(img));
  grossbild.showModal();
  grossbild.focus(); // not the close button, which would show a focus ring right away
}

// a tap on the photo or the dark background closes it; the arrows switch photos
grossbild.addEventListener("click", (e) => {
  if (e.target.closest(".gb-zurueck")) showPhoto(photoIndex - 1);
  else if (e.target.closest(".gb-weiter")) showPhoto(photoIndex + 1);
  else grossbild.close();
});

document.addEventListener("keydown", (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest("input, textarea"))
    return;
  if (grossbild.open) {
    if (e.key === "ArrowLeft") showPhoto(photoIndex - 1);
    else if (e.key === "ArrowRight") showPhoto(photoIndex + 1);
  } else if (e.key === "ArrowLeft") go("#zurueck");
  else if (e.key === "ArrowRight") go("#weiter");
});

// swipe left / right to turn the page (or to switch photos while one is shown full screen)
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
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.x;
    const dy = e.changedTouches[0].clientY - touch.y;
    if (
      Date.now() - touch.t < 600 &&
      Math.abs(dx) > 80 &&
      Math.abs(dx) > 2 * Math.abs(dy)
    )
      if (grossbild.open) showPhoto(photoIndex + (dx < 0 ? 1 : -1));
      else go(dx < 0 ? "#weiter" : "#zurueck");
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
  const own = root.style.getPropertyValue("--schrift");
  root.style.removeProperty("--schrift");
  const px = currentSize();
  if (own) root.style.setProperty("--schrift", own);
  return px;
}
function updateSizeButtons() {
  const cur = currentSize();
  $("#kleiner").disabled = cur <= SIZES[0];
  $("#groesser").disabled = cur >= SIZES[SIZES.length - 1];
  $("#normal").disabled = cur === defaultSize();
}
function setSize(px) {
  if (px && px !== defaultSize()) {
    root.style.setProperty("--schrift", `${px}px`);
    localStorage.setItem("rezepte-schrift", String(px));
  } else {
    root.style.removeProperty("--schrift");
    localStorage.removeItem("rezepte-schrift");
  }
  updateSizeButtons();
  if (data) arrange(seite);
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
$("#kleiner").addEventListener("click", () => stepSize(-1));
$("#groesser").addEventListener("click", () => stepSize(1));
$("#normal").addEventListener("click", () => setSize(0));
const saved = parseFloat(localStorage.getItem("rezepte-schrift"));
if (SIZES.includes(saved)) root.style.setProperty("--schrift", `${saved}px`);
updateSizeButtons();

let resizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    updateSizeButtons(); // the default differs between phone and larger screens
    if (data) arrange(seite);
  }, 150);
});

// ---------- start ----------

try {
  data = await loadAll();
  $("#version").textContent = data.index.version;
  $("#autor").textContent = data.index.author;
  await document.fonts.ready;
  window.addEventListener("hashchange", show);
  show();
} catch (e) {
  seite.innerHTML = `<p class="fehler">Die Rezepte konnten nicht geladen werden.\n${esc(String(e.message || e))}</p>`;
}

// installable app and offline use (see sw.js)
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
