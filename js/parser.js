// Parser for the recipe markdown files in rezepte/inhalt/ (format: see rezepte/README.md).
// Shared by the website (browser) and tools/md2tex.mjs (Node), so both always read the files the same way.

const META_KEYS = ['Inhaltsverzeichnis', 'Markierung', 'Quelle', 'Quellenname', 'Spalten', 'Seitenumbruch', 'Zutatenspalten'];
const META_RE = new RegExp(`^(${META_KEYS.join('|')}):\\s*(.*)$`);
const HEADING_RE = /^(#{1,3})\s+(.*\S)\s*$/;
const LIST_RE = /^(\s*)(-|\d+\.)(?:\s+(.*\S))?\s*$/;
const LABEL_RE = /^\*\*([^*]+:)\*\*\s*$/;
const IMAGE_RE = /!\[[^\]]*\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)/g;
const IMAGE_LINE_RE = /^(\s*!\[[^\]]*\]\([^)]*\))+\s*$/;
export const COLUMN_BREAK = '(Spaltenumbruch)';

export class RecipeFormatError extends Error {}

/** Index file (inhalt/rezepte.md): title, author, version and the category files in order. */
export function parseIndex(text) {
  const index = { title: '', author: '', version: '', files: [] };
  for (const line of text.split(/\r?\n/)) {
    let m;
    if ((m = line.match(/^#\s+(.*\S)/))) index.title = m[1];
    else if ((m = line.match(/^Autor:\s*(.*\S)/))) index.author = m[1];
    else if ((m = line.match(/^Version:\s*(.*\S)/))) index.version = m[1];
    else if ((m = line.match(/^\s*-\s.*\(([^)]+\.md)\)/))) index.files.push(m[1]);
  }
  return index;
}

/**
 * A category file: '# Category' with recipes ('## Recipe') and optional sub-recipes ('### Part').
 * Returns { title, meta, blocks, children: [recipe { title, meta, blocks, children: [sub-recipe] }] }.
 */
export function parseCategory(text, fileName = '') {
  const lines = text.split(/\r?\n/);
  const fail = (i, msg) => { throw new RecipeFormatError(`${fileName}:${i + 1}: ${msg}`); };
  let category = null;
  let recipe = null;
  let node = null; // the node whose body is being read
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const h = line.match(HEADING_RE);
    if (h) {
      const level = h[1].length;
      const n = { title: h[2], meta: {}, blocks: [], children: [], line: i + 1 };
      if (level === 1) {
        if (category) fail(i, 'only one "# Kategorie" heading per file');
        category = n;
      } else if (level === 2) {
        if (!category) fail(i, '"## Rezept" before "# Kategorie"');
        category.children.push(n);
        recipe = n;
      } else {
        if (!recipe) fail(i, '"### Teilrezept" before "## Rezept"');
        recipe.children.push(n);
      }
      node = n;
      i++;
      // metadata lines directly below the heading
      let m;
      while (i < lines.length && (m = lines[i].match(META_RE))) {
        n.meta[m[1]] = m[2].trim();
        i++;
      }
      continue;
    }
    if (!line.trim()) { i++; continue; }
    if (!node) fail(i, 'text before the first heading');
    if (line.match(META_RE) && !node.blocks.length) {
      fail(i, `"${line.split(':')[0]}:" must be directly below the heading (no empty line in between)`);
    }
    let m;
    if ((m = line.match(LABEL_RE))) {
      node.blocks.push({ type: 'label', text: m[1] });
      i++;
    } else if (LIST_RE.test(line)) {
      const listLines = [];
      while (i < lines.length && lines[i].trim() && !HEADING_RE.test(lines[i])) {
        const lm = lines[i].match(LIST_RE);
        if (!lm) fail(i, 'every line of a list has to start with "- " or "1. " (one line per item)');
        listLines.push({ indent: lm[1].replace(/\t/g, '    ').length, ordered: lm[2] !== '-', text: lm[3] || '', line: i });
        i++;
      }
      node.blocks.push(buildList(listLines, fail));
    } else if (IMAGE_LINE_RE.test(line)) {
      const rows = [];
      while (i < lines.length && IMAGE_LINE_RE.test(lines[i])) {
        rows.push([...lines[i].matchAll(IMAGE_RE)].map((im) => ({ src: im[1], width: im[2] || '' })));
        i++;
      }
      node.blocks.push({ type: 'images', rows });
    } else {
      const parts = [];
      while (i < lines.length && lines[i].trim() && !HEADING_RE.test(lines[i]) && !LIST_RE.test(lines[i])
        && !LABEL_RE.test(lines[i]) && !IMAGE_LINE_RE.test(lines[i])) {
        parts.push(lines[i].trim());
        i++;
      }
      node.blocks.push({ type: 'para', text: parts.join(' ') });
    }
  }
  if (!category) throw new RecipeFormatError(`${fileName}: no "# Kategorie" heading`);
  return category;
}

function buildList(listLines, fail) {
  // Turns indented lines into nested lists: { type: 'list', ordered, items: [{ text, list }] }
  const root = { type: 'list', ordered: listLines[0].ordered, items: [], indent: listLines[0].indent };
  const stack = [root];
  for (const l of listLines) {
    while (stack.length > 1 && l.indent < stack[stack.length - 1].indent) stack.pop();
    let top = stack[stack.length - 1];
    if (l.indent > top.indent) {
      const parentItem = top.items[top.items.length - 1];
      if (!parentItem) fail(l.line, 'indented list item without a parent item');
      const sub = { type: 'list', ordered: l.ordered, items: [], indent: l.indent };
      parentItem.list = sub;
      stack.push(sub);
      top = sub;
    }
    top.items.push({ text: l.text, list: null });
  }
  const strip = (list) => { delete list.indent; list.items.forEach((it) => it.list && strip(it.list)); return list; };
  return strip(root);
}

// ---------- shared helpers ----------

/** Plain text of a heading: without the soft hyphen marker "\-" and markdown bold. */
export function plainText(s) {
  return s.replace(/\\-/g, '').replace(/\*\*([^*]+)\*\*/g, '$1');
}

/** Name in the table of contents (Inhaltsverzeichnis: overrides the heading). */
export function tocName(node) {
  return node.meta.Inhaltsverzeichnis || plainText(node.title);
}

/** "Quelle:" split into parts: [{ url } | { text }] (several sources separated by ", "). */
export function sourceParts(value) {
  return value.split(/,\s+/).map((p) => (/^https?:\/\//.test(p.trim()) ? { url: p.trim() } : { text: p.trim() }));
}

/** Splits inline markdown into tokens: text, bold, footnote (^[...]) and soft hyphen (\-). */
export function inlineTokens(s) {
  const out = [];
  const re = /\*\*([^*]+)\*\*|\^\[([^\]]*)\]|\\-/g;
  let last = 0;
  let m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ type: 'text', text: s.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ type: 'bold', text: m[1] });
    else if (m[2] !== undefined) out.push({ type: 'footnote', text: m[2] });
    else out.push({ type: 'shy' });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ type: 'text', text: s.slice(last) });
  return out;
}

/** Recipes with sub-recipes (e.g. Grundrezepte) get no Ξ · Ξ · Ξ separator, like in the PDF. */
export function hasSeparator(recipe) {
  return recipe.children.length === 0;
}

/** Slug for links (#/slug): lowercase, umlauts transliterated. */
export function slugify(s) {
  return plainText(s).toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
