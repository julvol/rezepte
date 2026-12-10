// Search in the table of contents: by recipe name and by the ingredients ("Zutaten:").
// No DOM here, so the tests can run it in Node.

import { tocName, inlineTokens, COLUMN_BREAK } from './parser.js';

/** Lowercase, without accents and umlaut dots, ß -> ss: "Käse" and "kase" are the same. */
export function fold(s) {
  return s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Search words of a query (all of them have to match). */
export function queryWords(query) {
  return fold(query).split(/\s+/).filter(Boolean);
}

// text without markup and footnotes
const plain = (s) => inlineTokens(s).map((t) => (t.type === 'text' ? t.text : t.type === 'bold' ? plain(t.text) : '')).join('');

/** The ingredients of a recipe or sub-recipe: every list item below "Zutaten:", nested items included. */
export function ingredients(node) {
  const out = [];
  const walk = (list) => {
    for (const item of list.items) {
      if (item.text && item.text !== COLUMN_BREAK) out.push(plain(item.text));
      if (item.list) walk(item.list);
    }
  };
  let inIngredients = false;
  for (const b of node.blocks) {
    if (b.type === 'label') inIngredients = b.text === 'Zutaten:';
    else if (inIngredients && b.type === 'list') walk(b);
  }
  return out;
}

/** What is searched for a recipe or sub-recipe; a sub-recipe is also found by its recipe's name. */
export function searchUnit(node, parent = null) {
  return {
    name: tocName(node),
    context: parent ? fold(tocName(parent)) : '',
    ingredients: ingredients(node).map((text) => ({ text, folded: fold(text) })),
  };
}

/**
 * null if the unit does not match all words; otherwise the ingredients that contain a word which is not
 * already in the name (shown below the name, so it is clear why the recipe was found).
 */
export function matchUnit(unit, words) {
  const name = fold(unit.name);
  const hits = new Set();
  for (const w of words) {
    if (name.includes(w) || unit.context.includes(w)) continue;
    const found = unit.ingredients.filter((ing) => ing.folded.includes(w));
    if (!found.length) return null;
    found.forEach((ing) => hits.add(ing));
  }
  return { ingredients: unit.ingredients.filter((ing) => hits.has(ing)).map((ing) => ing.text) };
}

/**
 * Splits text into parts [{ text, hit }] where hit marks the places that match one of the words
 * (compared folded, mapped back to the original characters).
 */
export function highlightParts(text, words) {
  if (!words.length) return [{ text, hit: false }];
  let folded = '';
  const origin = []; // index in text for each character of folded
  for (let i = 0; i < text.length; i++) {
    for (const f of fold(text[i])) { folded += f; origin.push(i); }
  }
  const marked = new Array(text.length).fill(false);
  for (const w of words) {
    for (let i = folded.indexOf(w); i >= 0; i = folded.indexOf(w, i + 1)) {
      for (let k = origin[i]; k <= origin[i + w.length - 1]; k++) marked[k] = true;
    }
  }
  const parts = [];
  for (let k = 0; k < text.length; k++) {
    const last = parts[parts.length - 1];
    if (last && last.hit === marked[k]) last.text += text[k];
    else parts.push({ text: text[k], hit: marked[k] });
  }
  return parts;
}
