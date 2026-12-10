#!/usr/bin/env node
// Turns the recipe markdown (inhalt/*.md) into LaTeX (build/rezepte.tex).
// With --pdf it also runs pdflatex (three times, until the page numbers in the table of contents are settled) and copies the result to Rezepte.pdf.
//
//   node tools/md2tex.mjs          -> build/rezepte.tex
//   node tools/md2tex.mjs --pdf    -> build/rezepte.tex + Rezepte.pdf
//
// Photos are taken from bilder/; photos that are not there are left out (with a warning).

import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseIndex, parseCategory, tocName, sourceParts, inlineTokens, hasSeparator, COLUMN_BREAK,
} from '../js/parser.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_DIR = join(ROOT, 'inhalt');
const PHOTO_DIR = join(ROOT, 'bilder');
const BUILD = join(ROOT, 'build');
const WEBSITE = 'https://julvol.github.io/rezepte/'; // on the first page of the PDF

// ---------- inline text ----------

const TEX_ESCAPES = {
  '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_',
  '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
  '≥': '$\\geq$', '≤': '$\\leq$',
};

export function escapeTex(s) {
  return s.replace(/[\\&%$#_{}~^≥≤]/g, (c) => TEX_ESCAPES[c]);
}

export function inlineTex(s) {
  return inlineTokens(s).map((t) => {
    if (t.type === 'bold') return `\\textbf{${inlineTex(t.text)}}`;
    if (t.type === 'footnote') return `\\footnote{${inlineTex(t.text)}}`;
    if (t.type === 'shy') return '\\-';
    return escapeTex(t.text);
  }).join('');
}

function sourceTex(value) {
  return sourceParts(value).map((p) => (p.url ? `{\\url{${p.url}}}` : escapeTex(p.text))).join(', ');
}

// ---------- blocks ----------

function listTex(list, indent, out) {
  const env = list.ordered ? 'enumerate' : 'itemize';
  const pad = '    '.repeat(indent);
  out.push(`${pad}\\begin{${env}}`);
  for (const item of list.items) {
    if (item.text === COLUMN_BREAK) { out.push(`${pad}    \\columnbreak`); continue; }
    out.push(`${pad}    \\item ${inlineTex(item.text)}`.trimEnd());
    if (item.list) listTex(item.list, indent + 1, out);
  }
  out.push(`${pad}\\end{${env}}`);
}

const missingImages = [];

function bodyTex(node, out) {
  const blocks = node.blocks;
  let afterIngredientsLabel = false;
  blocks.forEach((b, i) => {
    const next = blocks[i + 1];
    const prev = blocks[i - 1];
    if (b.type === 'para') {
      if (next && next.type === 'label') out.push(inlineTex(b.text), '\\\\~\\\\');
      else out.push(inlineTex(b.text), '');
    } else if (b.type === 'label') {
      if (prev && prev.type !== 'para') out.push('~\\\\');
      out.push(`\\textbf{${inlineTex(b.text)}}`);
      afterIngredientsLabel = b.text === 'Zutaten:';
    } else if (b.type === 'list') {
      const twoCols = afterIngredientsLabel && node.meta.Zutatenspalten === '2';
      // with a forced column break, the columns are not stretched to the same height
      const ragged = twoCols && b.items.some((it) => it.text === COLUMN_BREAK);
      if (twoCols) out.push(ragged ? '\\begingroup\\raggedcolumns\n\\begin{multicols}{2}' : '\\begin{multicols}{2}');
      listTex(b, 0, out);
      if (twoCols) out.push(ragged ? '\\end{multicols}\n\\endgroup' : '\\end{multicols}');
      afterIngredientsLabel = false;
    } else if (b.type === 'images') {
      const rows = b.rows
        .map((row) => row.filter((img) => {
          if (existsSync(join(PHOTO_DIR, img.src))) return true;
          missingImages.push(img.src);
          return false;
        }))
        .filter((row) => row.length)
        .map((row) => row.map((img) => `\\includegraphics[width=${img.width || '250pt'}]{${img.src}}`).join('\n'));
      if (rows.length) out.push(`\\begin{center}${rows.join('\\\\~\\\\\n')}\\end{center}`);
    }
  });
}

const SEPARATOR = '$$\\Xi \\mbox{ $\\cdot$ } \\Xi \\mbox{ $\\cdot$ } \\Xi$$';

function sectionTex(title, toc, out) {
  out.push(`\\section*{\\fcolorbox{red}{yellow}{\\textmd{\\textsc{\\textcolor{red}{${inlineTex(title)}}}}}}`);
  out.push(`\\newsec{\\protect\\numberline{}${escapeTex(toc)}}`);
}

function tocEntryTex(node) {
  const mark = node.meta.Markierung ? `\\textcolor{red}{\\textbf{${escapeTex(node.meta.Markierung)}}} ` : '';
  return `${mark}${escapeTex(tocName(node))}`;
}

// ---------- links to the original recipes ----------

function linksTex(categories, out) {
  const item = (pad, node) => `${pad}\\item ${escapeTex(node.meta.Quellenname || tocName(node))}: ${sourceTex(node.meta.Quelle)}`;
  const withSource = (cat) => cat.children.flatMap((r) => [r, ...r.children]).filter((n) => n.meta.Quelle);
  out.push('\\begin{sloppypar}', '    \\begin{itemize}');
  for (const cat of categories) {
    if (cat.meta.Quelle) {
      // category-wide source (e.g. "Süßgebäck und Desserts: lokal bis auf" + the exceptions)
      const exceptions = withSource(cat);
      out.push(item('        ', cat) + (exceptions.length ? ' bis auf' : ''));
      if (exceptions.length) {
        out.push('        \\begin{itemize}');
        exceptions.forEach((n) => out.push(item('            ', n)));
        out.push('        \\end{itemize}');
      }
    } else {
      withSource(cat).forEach((n) => out.push(item('        ', n)));
    }
  }
  out.push('    \\end{itemize}', '\\end{sloppypar}');
}

// ---------- document ----------

export function documentTex(index, categories) {
  const out = [];
  out.push(
    '% Generated from inhalt/*.md by tools/md2tex.mjs. Do not edit: change the markdown and run the script again.',
    '\\documentclass[a4paper]{article}',
    '',
    '\\usepackage[utf8]{inputenc}',
    '\\usepackage[left=2cm,right=2cm,top=3cm,bottom=3cm]{geometry}',
    '\\setlength{\\columnsep}{1.5cm}',
    '\\usepackage{amsmath}',
    '\\usepackage{amssymb}',
    '\\usepackage{graphicx}',
    '\\graphicspath{{../bilder/}}',
    '\\usepackage{textcomp}',
    '\\usepackage{multicol}',
    '\\usepackage[ngerman]{babel}',
    '\\usepackage{fancyhdr}',
    '\\usepackage{xcolor}',
    '\\usepackage[hidelinks]{hyperref}',
    '\\expandafter\\def\\expandafter\\UrlBreaks\\expandafter{\\UrlBreaks\\do\\-}',
    '',
    '\\setlength{\\parindent}{0pt}',
    '\\setlength{\\parskip}{2ex plus 0.5ex minus 0.2ex}',
    '\\addtolength{\\headheight}{1\\baselineskip}',
    '',
    '\\newcommand{\\newsec}{\\addcontentsline{toc}{section}}',
    '\\newcommand{\\newsubsec}{\\addcontentsline{toc}{subsection}}',
    '\\newcommand{\\newsubsubsec}{\\addcontentsline{toc}{subsubsection}}',
    `\\newcommand{\\version}{${escapeTex(index.version)}}`,
    '',
    '\\title{}',
    '\\date{}',
    '\\author{}',
    '',
    `\\fancyhead[L]{\\textbf{${escapeTex(index.title)}} -- \\version}`,
    `\\fancyhead[R]{${escapeTex(index.author)}}`,
    '\\fancyfoot[C]{\\thepage}',
    '\\pagestyle{fancy}',
    '',
    '\\begin{document}',
    '\\maketitle',
    '\\begin{center}',
    '\t\\rule{\\textwidth}{0.1pt}\\\\[1cm]',
    '',
    `\t\\Large {\\bf ${escapeTex(index.title)}}`,
    '',
    '\t\\small \\version',
    '\\end{center}',
    '\\begin{center}',
    '\t\\rule{\\textwidth}{0.1pt}\\\\[0.5cm]',
    '',
    `\t{\\Large ${escapeTex(index.author)}}`,
    '',
    '\t\\rule{\\textwidth}{0.1pt}\\\\[0.4cm]',
    '',
    // the website, between the name and the table of contents
    `\t{\\small Webversion: \\url{${WEBSITE}}}`,
    '',
    '\\end{center}',
    '\\vspace{0.4cm}',
    '\\tableofcontents',
  );

  let cols = 1;
  for (const cat of categories) {
    cat.children.forEach((recipe, ri) => {
      const wantCols = recipe.meta.Spalten === '2' ? 2 : 1;
      out.push('');
      if (wantCols !== cols) {
        out.push(wantCols === 2 ? '\\newpage\n\\twocolumn' : '\\onecolumn\n\\newpage');
        cols = wantCols;
      } else if (recipe.meta.Seitenumbruch !== 'nein') {
        out.push('\\newpage');
      }
      if (ri === 0) sectionTex(cat.title, tocName(cat), out);
      out.push(`\\subsection*{${inlineTex(recipe.title)}}`);
      out.push(`\\newsubsec{\\protect\\numberline{}${tocEntryTex(recipe)}}`);
      bodyTex(recipe, out);
      for (const sub of recipe.children) {
        if (sub.meta.Seitenumbruch === 'ja') out.push('\\newpage');
        out.push(`\\subsubsection*{${inlineTex(sub.title)}}`);
        out.push(`\\newsubsubsec{\\protect\\numberline{}${tocEntryTex(sub)}}`);
        bodyTex(sub, out);
      }
      if (hasSeparator(recipe)) out.push(SEPARATOR);
    });
  }

  out.push('', cols === 2 ? '\\onecolumn\n\\newpage' : '\\newpage');
  sectionTex('Links zu den Originalrezepten', 'Links zu den Originalrezepten', out);
  linksTex(categories, out);
  out.push('\\end{document}', '');
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function loadRecipes() {
  const index = parseIndex(readFileSync(join(CONTENT_DIR, 'rezepte.md'), 'utf8'));
  const categories = index.files.map((f) => parseCategory(readFileSync(join(CONTENT_DIR, f), 'utf8'), f));
  return { index, categories };
}

function main() {
  const { index, categories } = loadRecipes();
  mkdirSync(BUILD, { recursive: true });
  const texFile = join(BUILD, 'rezepte.tex');
  writeFileSync(texFile, documentTex(index, categories), 'utf8');
  const count = categories.reduce((n, c) => n + c.children.length, 0);
  console.log(`${texFile} written (${categories.length} categories, ${count} recipes).`);
  if (missingImages.length) console.warn(`Photos not in bilder/ (left out): ${missingImages.join(', ')}`);

  if (process.argv.includes('--pdf')) {
    for (let run = 1; run <= 3; run++) {
      try {
        execFileSync('pdflatex', ['-interaction=nonstopmode', '-halt-on-error', 'rezepte.tex'], { cwd: BUILD, stdio: 'pipe' });
      } catch (e) {
        console.error(String(e.stdout || '').split('\n').filter((l) => /^!|^l\.\d+/.test(l)).join('\n') || e.message);
        console.error(`pdflatex failed, see ${join(BUILD, 'rezepte.log')}`);
        process.exit(1);
      }
    }
    copyFileSync(join(BUILD, 'rezepte.pdf'), join(ROOT, 'Rezepte.pdf'));
    console.log(`${join(ROOT, 'Rezepte.pdf')} written.`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
