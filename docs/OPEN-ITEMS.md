# Open Items

Feature ideas for the [recipe website](https://julvol.github.io/rezepte/). They are about the website only: the PDF stays as it is unless an item says otherwise. Tick an item off once it's done, and remove items that are no longer wanted.

Each item has a fixed number that stays the same when other items are added or removed. New items get the next free number (currently #18); numbers of removed items are not reused.

## Navigation and finding recipes

- [x] **#1 No next-recipe link on the start page:** the header navigation (‹ previous · Inhalt · next ›) is only shown on recipe pages and the links page; on the start page the arrow keys do nothing either.
- [x] **#2 Table of contents in category columns:** one column per category on the start page (wrapping to fewer columns on narrow screens), "Links zu den Originalrezepten" at the end of the last column.
- [x] **#4 Search:** a round button with a magnifying glass next to "Inhaltsverzeichnis" that expands into a search field (as in discgolfstats) and filters the table of contents while typing, by recipe name, ingredients and steps (e.g. "zwiebel knoblauch": all words have to match; case and umlauts ignored). Below each hit, the matching ingredients or a short excerpt of the step, highlighted; every category keeps its column ("keine Treffer"). Enter opens the first hit, Esc clears and closes; the search stays when going to a recipe and back.

- [x] **#16 Addresses without #:** every recipe has a plain address like `julvol.github.io/rezepte/flammkuchen` (sub-recipes too, e.g. `…/rezepte/krautsalat`) instead of `…/rezepte/#/flammkuchen`. Old `#/` links still work and are turned into the new ones.

## Cooking

- [x] **#3 Reset font size:** an "A" button between A− and A+ that goes back to the default size; it is greyed out while the default size is used.
- [ ] **#9 Timers from the steps:** durations in the steps ("45 Minuten gehen lassen", "10 Minuten backen") become tappable and start a countdown in the header, with a sound/vibration when it's done. Several timers at once.
- [x] **#10 Bigger photos:** tapping a photo opens it full screen on a black background; with several photos in a recipe, ‹ / › buttons, the arrow keys or swiping switch between them (with a "2 / 3" counter); the arrow keys only turn the page again once it is closed. Tapping the photo or the background, × or Esc closes it.

## App

- [x] **#14 Installable app and offline use:** a web app manifest with icons (a red "R" on yellow, like the section headings of the PDF) and a service worker (network first, as in discgolfstats), so the site can go on a tablet's or phone's home screen and opens offline: all recipes are stored on the first visit, photos and the PDF once they have been shown (a photo that isn't stored is left out offline).
- [x] **#15 Dark mode:** a dark color scheme for cooking in the evening. It follows the system setting until the moon/sun button next to A− A A+ is used; then the choice is remembered. Lighter red for the marks and headings, photos slightly dimmed (full brightness full screen); printing stays black on white.
- [ ] **#17 Link previews:** Open Graph tags, so a shared link to https://julvol.github.io/rezepte/ shows a proper preview in messengers, as on the [landing page](https://julvol.github.io/): title "Rezepte", description "Rezeptsammlung seit 2021." and a 1200×630 image with the "R" icon and a title block in LM Roman like on the start page ([suggestion](link-preview-suggestion.png)). The image is a static copy and has to be redrawn if the icon changes. Links to a single recipe get the same general preview, because the recipe is in the part after `#`, which crawlers ignore; a preview per recipe would need a separate page for each one.
