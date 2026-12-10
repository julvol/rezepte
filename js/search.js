// Search in the table of contents: by recipe name, ingredients ("Zutaten:") and steps ("Zubereitung:").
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

/**
 * The texts of a recipe or sub-recipe below its labels: ingredients (every list item below "Zutaten:",
 * nested items included) and steps (list items and paragraphs below the other labels, e.g. "Zubereitung:").
 */
export function bodyTexts(node) {
  const out = { ingredients: [], steps: [] };
  let target = null;
  const walk = (list) => {
    for (const item of list.items) {
      if (item.text && item.text !== COLUMN_BREAK) target.push(plain(item.text));
      if (item.list) walk(item.list);
    }
  };
  for (const b of node.blocks) {
    if (b.type === 'label') target = b.text === 'Zutaten:' ? out.ingredients : out.steps;
    else if (target && b.type === 'list') walk(b);
    else if (target && b.type === 'para') target.push(plain(b.text));
  }
  return out;
}

/** What is searched for a recipe or sub-recipe; a sub-recipe is also found by its recipe's name. */
export function searchUnit(node, parent = null) {
  const { ingredients, steps } = bodyTexts(node);
  const entry = (text) => ({ text, folded: fold(text) });
  return {
    name: tocName(node),
    context: parent ? fold(tocName(parent)) : '',
    ingredients: ingredients.map(entry),
    steps: steps.map(entry),
  };
}

/**
 * null if the unit does not match all words. Otherwise, for the words that are not already in the name
 * (so it is clear why the recipe was found): the ingredients containing them, and for words found only in
 * the steps, a short excerpt of the first step containing them.
 */
export function matchUnit(unit, words) {
  const name = fold(unit.name);
  const hits = new Set();
  const steps = [];
  for (const w of words) {
    if (name.includes(w) || unit.context.includes(w)) continue;
    const found = unit.ingredients.filter((ing) => ing.folded.includes(w));
    if (found.length) {
      found.forEach((ing) => hits.add(ing));
      continue;
    }
    const step = unit.steps.find((st) => st.folded.includes(w));
    if (!step) return null;
    const text = excerpt(step.text, w);
    if (!steps.includes(text)) steps.push(text);
  }
  return { ingredients: unit.ingredients.filter((ing) => hits.has(ing)).map((ing) => ing.text), steps };
}

// text folded character by character, with the index in text of each folded character
function foldMap(text) {
  let folded = '';
  const origin = [];
  for (let i = 0; i < text.length; i++) {
    for (const f of fold(text[i])) { folded += f; origin.push(i); }
  }
  return { folded, origin };
}

/** About `radius` characters around the first place of word in text, cut at spaces, with "…" where cut. */
export function excerpt(text, word, radius = 18) {
  const { folded, origin } = foldMap(text);
  const at = folded.indexOf(word);
  if (at < 0) return text;
  let from = Math.max(0, origin[at] - radius);
  let to = Math.min(text.length, origin[at + word.length - 1] + 1 + radius);
  if (from > 0) { const sp = text.indexOf(' ', from); if (sp >= 0 && sp < origin[at]) from = sp + 1; }
  if (to < text.length) { const sp = text.lastIndexOf(' ', to); if (sp > origin[at + word.length - 1]) to = sp; }
  return `${from > 0 ? '…' : ''}${text.slice(from, to).replace(/[\s,;:]+$/, '')}${to < text.length ? '…' : ''}`;
}

/**
 * Splits text into parts [{ text, hit }] where hit marks the places that match one of the words
 * (compared folded, mapped back to the original characters).
 */
export function highlightParts(text, words) {
  if (!words.length) return [{ text, hit: false }];
  const { folded, origin } = foldMap(text);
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
