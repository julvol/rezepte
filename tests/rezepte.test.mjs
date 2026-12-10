// Checks the recipe markdown (inhalt/) with the same parser the website and the LaTeX script use,
// so a formatting mistake in a new recipe is noticed before it breaks the website or the PDF.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadRecipes, documentTex, inlineTex } from "../tools/md2tex.mjs";
import { parseCategory, slugify, tocName, COLUMN_BREAK } from "../js/parser.js";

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

test("recipe links (#/slug) are unique", () => {
  const slugs = recipes.map((r) => slugify(r.title));
  assert.equal(new Set(slugs).size, slugs.length);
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
