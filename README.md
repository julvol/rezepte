# Rezepte

Visit https://julvol.github.io/rezepte/ for the recipes. They are also available as a PDF: [Rezepte.pdf](Rezepte.pdf).

The recipes are written in markdown ([inhalt/](inhalt/)). From the same files:

- the website reads the markdown directly. After a markdown change is pushed, the website is up to date, with no build step.
- [tools/md2tex.mjs](tools/md2tex.mjs) generates the LaTeX file and the PDF. It uses the same layout as the old Overleaf document.

## Website

- The start page shows the title block and the table of contents of the PDF; the red **X** marks are the same as in the PDF. Its footer links to the landing page [julvol.github.io](https://julvol.github.io/) ("Projekte"), to the PDF and to this repository.
- The magnifying glass next to "Inhaltsverzeichnis" opens a search field that filters the table of contents while typing, by recipe name, ingredients ("Zutaten") and steps ("Zubereitung"), sub-recipes included. Case and umlauts are ignored ("kase" finds "Käse"); with several words, all of them must match. Below each hit, the matching ingredients (or a short excerpt of the step) show why it was found. Enter opens the first hit, Esc clears and closes the field.
- Each recipe is a page of its own with its own link (e.g. `julvol.github.io/rezepte/falafel`; GitHub Pages answers these addresses with `404.html`, which forwards to the start page). To turn the pages, use the links in the header (‹ previous · Inhalt · next ›), the arrow keys, or swipe left/right on a tablet or phone.
- The layout fits as much as possible on one screen, without scrolling. The ingredients ("Zutaten") and the steps ("Zubereitung") are shown either one below the other, as in the PDF (the ingredients possibly in 2 or 3 columns), or side by side. For every recipe and screen size, the arrangement that needs the least height is chosen. On a phone they are always one below the other.
- A− / A+ change the font size; the setting is remembered. A resets it to the default.
- The moon / sun button switches between a light and a dark color scheme. Until it is used, the site follows the system setting; then the choice is remembered.
- Tapping a photo shows it full screen. With several photos, ‹ / ›, the arrow keys or swiping switch between them; tapping the photo, × or Esc closes it.
- The site can be installed as an app (e.g. "Zum Startbildschirm hinzufügen" on a tablet) and works offline: all recipes are stored on the first visit, photos and the PDF once they have been shown ([sw.js](sw.js)). Online, the newest version is always loaded. The icons in [icons/](icons/) are drawn by [tools/make-icons.py](tools/make-icons.py).
- While a recipe is open, the screen stays on, so it does not turn off while cooking (where the browser supports it).
- Each recipe page has a footer with its footnotes and its source ("Quelle"), at the bottom of the screen if the recipe is shorter. The page "Links zu den Originalrezepten" lists all sources, as in the PDF.

## Adding or changing a recipe

1. Edit the category file in [inhalt/](inhalt/) (`fleischgerichte.md`, `vegetarisch.md`, `desserts.md`, `sonstiges.md`). The order in the file is the order in the PDF and on the website. A new category is a new file, listed in [inhalt/rezepte.md](inhalt/rezepte.md).
2. Raise the version in [inhalt/rezepte.md](inhalt/rezepte.md) (it is shown in the header of the website and the PDF).
3. Run `node tools/md2tex.mjs --pdf`. This writes `build/rezepte.tex` and `Rezepte.pdf` and needs `pdflatex` (MiKTeX or TeX Live). Without `--pdf`, only the tex file is written.
4. Run `node --test` to check the markdown. The GitHub workflow runs it on every push, too.
5. Commit the markdown and `Rezepte.pdf`. The tex file and all other LaTeX files are in `.gitignore`.

A recipe looks like this:

```markdown
## Orange Chicken
Quelle: https://www.chefkoch.de/rezepte/2087471337176561/Danielas-Orange-Chicken.html

Das Rezept ist geeignet für 3-4 Personen.

**Zutaten:**
- 750 g Hähnchenbrustfilet
- für die Orangensoße:
    - 1,25 EL Sojasoße

**Zubereitung:**
1. Eier, Salz und Pfeffer verschlagen.
2. In einer hohen Pfanne Pflanzenöl erhitzen.^[Wenn an einem Holzstäbchen Bläschen aufsteigen, ist die perfekte Hitze erreicht.]

![](IMAG2705-min.jpg "180pt") ![](IMAG2706-min.jpg "180pt")
```

- `# Kategorie` once per file, `## Rezept` for a recipe, `### Teilrezept` for the parts of a recipe like "Grundrezepte-Mengen".
- **Lists:** one line per item, starting with `- ` (bullets) or `1. ` (numbered). A nested list is indented by 4 spaces.
- **Inline markup:**
  - `**bold**`.
  - `^[text]` makes a footnote.
  - `\-` marks a place where a long word may be hyphenated (e.g. `Granat\-apfel`).
- **Photos:** one line per row of photos; photos on the same line are shown side by side. The width (`"180pt"`) is the width in the PDF. The photo files go into `bilder/`. Photos that are not there are left out of the PDF (with a warning) and hidden on the website.
- **Metadata:** optional lines directly below the heading (no empty line in between):

| Line | Meaning |
| --- | --- |
| `Quelle: …` | Where the recipe is from: URLs and/or text, several separated by `, `. Shown below the recipe and on the page "Links zu den Originalrezepten". On a category, it applies to all recipes without their own `Quelle` (e.g. desserts: "lokal bis auf …"). |
| `Quellenname: …` | Name on the links page, if it differs from the name in the table of contents. |
| `Inhaltsverzeichnis: …` | Name in the table of contents, if it differs from the heading. |
| `Markierung: X` | Red mark in front of the name in the table of contents. |
| `Spalten: 2` | PDF only: the recipe is set in two columns (for short recipes, two per page). |
| `Seitenumbruch: nein` | PDF only: no new page (or column) before the recipe. For a `### Teilrezept`, it is the other way round: `Seitenumbruch: ja` starts a new page. |
| `Zutatenspalten: 2` | PDF only: the ingredients are set in two columns. A list item `- (Spaltenumbruch)` forces the start of the second column. |

## Fonts

The website uses Latin Modern (the font of the PDF), subset to Latin characters ([fonts/](fonts/)). It is distributed under the [GUST Font License](https://www.gust.org.pl/projects/e-foundry/licenses).

## License

The code (`index.html`, `sw.js`, `manifest.webmanifest`, `css/`, `js/`, `icons/`, `tools/`, `tests/`) is under the [MIT License](LICENSE). The recipes, photos and the PDF (`inhalt/`, `bilder/`, `Rezepte.pdf`) are not: all rights reserved, and recipes adapted from the sources named in them remain with their authors.
