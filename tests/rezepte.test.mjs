// Checks the recipe markdown (inhalt/) with the same parser the website and the LaTeX script use,
// so a formatting mistake in a new recipe is noticed before it breaks the website or the PDF.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { loadRecipes, documentTex, inlineTex } from "../tools/md2tex.mjs";
import { parseCategory, slugify, tocName, COLUMN_BREAK } from "../js/parser.js";
import { fold, queryWords, searchUnit, matchUnit, highlightParts, excerpt } from "../js/search.js";

const { index, categories } = loadRecipes();
const recipes = categories.flatMap((c) => c.children);

test("index lists title, author, version and the category files", () => {
  assert.equal(index.title, "Rezepte");
  assert.ok(index.author);
  assert.match(index.version, /^v\d+\.\d+\.\d+/);
  assert.equal(categories.length, index.files.length);
});

test("every recipe has ingredients (or sub-recipes) and only known metadata values", () => {
  for (const r of recipes) {
    const hasIngredients = r.blocks.some((b) => b.type === "label" && b.text === "Zutaten:");
    assert.ok(hasIngredients || r.children.length, `${r.title}: no "**Zutaten:**"`);
    if (r.meta.Spalten) assert.match(r.meta.Spalten, /^[12]$/, `${r.title}: Spalten`);
    if (r.meta.Zutatenspalten) assert.match(r.meta.Zutatenspalten, /^[12]$/, `${r.title}: Zutatenspalten`);
    if (r.meta.Seitenumbruch) assert.match(r.meta.Seitenumbruch, /^(ja|nein)$/, `${r.title}: Seitenumbruch`);
  }
});

test("recipe addresses (…/rezepte/slug) are unique and no file or folder of the site has the same name", () => {
  // sub-recipes get their own address too (…/rezepte/krautsalat), see show() in js/app.js
  const slugs = ["links", ...recipes.flatMap((r) => [r, ...r.children]).map((n) => slugify(n.title))];
  assert.equal(new Set(slugs).size, slugs.length);
  const root = readdirSync(new URL("..", import.meta.url)).map((f) => f.toLowerCase());
  for (const s of slugs) assert.ok(!root.includes(s), s);
});

test("a column break is only used in ingredient lists set in two columns", () => {
  for (const r of recipes) {
    const json = JSON.stringify(r.blocks);
    if (json.includes(COLUMN_BREAK)) assert.equal(r.meta.Zutatenspalten, "2", r.title);
  }
});

test("the LaTeX document contains every recipe and the links page", () => {
  const tex = documentTex(index, categories);
  for (const r of recipes) {
    assert.ok(tex.includes(`\\subsection*{${inlineTex(r.title)}}`), r.title);
    assert.ok(tex.includes(tocName(r).replace(/&/g, "\\&")), `${r.title} (Inhaltsverzeichnis)`);
  }
  assert.ok(tex.includes("Links zu den Originalrezepten"));
  assert.equal((tex.match(/\\begin\{(itemize|enumerate|multicols|center)\}/g) || []).length,
    (tex.match(/\\end\{(itemize|enumerate|multicols|center)\}/g) || []).length);
});

test("parser: metadata, nested lists, footnotes, images", () => {
  const cat = parseCategory([
    "# Kategorie",
    "Inhaltsverzeichnis: Kat",
    "",
    "## Rezept",
    "Quelle: Kochbuch",
    "",
    "Das Rezept ist geeignet für 2 Personen.",
    "",
    "**Zutaten:**",
    "- Teig",
    "    - 100 g Mehl",
    "- 1 Ei",
    "",
    "**Zubereitung:**",
    "1. Rühren.^[Mit dem Schneebesen.]",
    "2. Backen.",
    "",
    '![](foto.jpg "200pt") ![](foto2.jpg "200pt")',
  ].join("\n"), "test.md");
  assert.equal(tocName(cat), "Kat");
  const r = cat.children[0];
  assert.equal(r.meta.Quelle, "Kochbuch");
  assert.deepEqual(r.blocks.map((b) => b.type), ["para", "label", "list", "label", "list", "images"]);
  assert.equal(r.blocks[2].items[0].list.items[0].text, "100 g Mehl");
  assert.equal(r.blocks[4].ordered, true);
  assert.equal(inlineTex(r.blocks[4].items[0].text), "Rühren.\\footnote{Mit dem Schneebesen.}");
  assert.deepEqual(r.blocks[5].rows, [[{ src: "foto.jpg", width: "200pt" }, { src: "foto2.jpg", width: "200pt" }]]);
  assert.throws(() => parseCategory("# K\n\n## R\n\nQuelle: x\n", "x.md"), /directly below the heading/);
});

test("search: by name and ingredient, umlauts and case ignored, all words must match", () => {
  const find = (q) => {
    const words = queryWords(q);
    return recipes.filter((r) => matchUnit(searchUnit(r), words)).map((r) => tocName(r));
  };
  assert.equal(fold("Käsespätzle Soße"), "kasespatzle sosse");
  assert.ok(find("falafel").includes("Falafel"));
  assert.ok(find("KASESPATZLE").includes("Käsespätzle"));
  const zwiebel = find("zwiebel");
  assert.ok(zwiebel.length >= 5, "onions are in many recipes");
  const both = find("zwiebel knoblauch");
  assert.ok(both.length > 0 && both.length < zwiebel.length);
  for (const name of both) assert.ok(zwiebel.includes(name));
  assert.deepEqual(find("xyzzy"), []);

  const cat = parseCategory("# K\n## Grundrezepte\n### Pfannkuchenteig\n**Zutaten:**\n- 2 **Eier**^[groß]\n- (Spaltenumbruch)\n- für die Soße:\n    - 200 ml Sahne\n");
  const parent = cat.children[0];
  const sub = searchUnit(parent.children[0], parent);
  assert.deepEqual(sub.ingredients.map((i) => i.text), ["2 Eier", "für die Soße:", "200 ml Sahne"]);
  assert.deepEqual(matchUnit(sub, queryWords("grundrezepte")).ingredients, []);
  assert.deepEqual(matchUnit(sub, queryWords("pfannkuchen sahne")).ingredients, ["200 ml Sahne"]);
  assert.equal(matchUnit(sub, queryWords("sahne milch")), null);
});

test("search: words found only in the steps show an excerpt of the step", () => {
  const cat = parseCategory("# K\n## Kuchen\n**Zutaten:**\n- 2 Eier\n- 100 g Zucker\n\n**Zubereitung:**\n1. Die Eier mit dem Zucker schaumig schlagen, dann vorsichtig das Mehl unterheben und alles in eine gefettete Form füllen.\n2. Im Ofen backen.\n");
  const unit = searchUnit(cat.children[0]);
  assert.equal(unit.steps.length, 2);
  const m = matchUnit(unit, queryWords("eier mehl"));
  assert.deepEqual(m.ingredients, ["2 Eier"]);
  assert.equal(m.steps.length, 1);
  assert.match(m.steps[0], /^….*Mehl unterheben.*…$/);
  assert.ok(m.steps[0].length < 60);
  assert.equal(excerpt("Im Ofen backen.", "ofen"), "Im Ofen backen.");
  assert.equal(matchUnit(unit, queryWords("eier hefe")), null);

  const find = (q) => recipes.filter((r) => matchUnit(searchUnit(r), queryWords(q))).map((r) => tocName(r));
  assert.ok(find("zerbroseln").includes("Ofenkürbis mit Feta"));
});

test("search: highlighting maps folded matches back to the original text", () => {
  const html = (t, q) => highlightParts(t, queryWords(q)).map((p) => (p.hit ? `[${p.text}]` : p.text)).join("");
  assert.equal(html("Käsespätzle", "kase"), "[Käse]spätzle");
  assert.equal(html("Weiße Soße", "sosse"), "Weiße [Soße]");
  assert.equal(html("Tomate, Tomaten", "tomate"), "[Tomate], [Tomate]n");
  assert.equal(html("Feta", ""), "Feta");
});

test("app: the files the service worker stores and the manifest icons exist", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  const root = new URL("../", import.meta.url);
  const sw = readFileSync(new URL("sw.js", root), "utf8");
  const list = sw.match(/const SITE_FILES = \[([\s\S]*?)\];/)[1];
  const files = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((f) => f !== "./");
  assert.ok(files.length > 5);
  for (const f of files) assert.ok(existsSync(new URL(f, root)), `sw.js: ${f} is missing`);
  const manifest = JSON.parse(readFileSync(new URL("manifest.webmanifest", root), "utf8"));
  for (const icon of manifest.icons) assert.ok(existsSync(new URL(icon.src, root)), `manifest: ${icon.src} is missing`);
  // every font the stylesheet uses is stored for offline use
  const css = readFileSync(new URL("css/rezepte.css", root), "utf8");
  for (const [, font] of css.matchAll(/url\(['"]?\.\.\/(fonts\/[^'")]+)/g)) assert.ok(files.includes(font), `sw.js: ${font} not stored`);
});
