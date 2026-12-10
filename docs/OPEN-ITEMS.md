# Open Items

Feature ideas for the [recipe website](https://julvol.github.io/rezepte/). They are about the website only: the PDF stays as it is unless an item says otherwise. Tick an item off once it's done, and remove items that are no longer wanted.

Each item has a fixed number that stays the same when other items are added or removed. New items get the next free number (currently #16); numbers of removed items are not reused.

## Navigation and finding recipes

- [x] **#1 No next-recipe link on the start page:** the header navigation (‹ previous · Inhalt · next ›) is only shown on recipe pages and the links page; on the start page the arrow keys and swiping do nothing either.
- [x] **#2 Table of contents in category columns:** one column per category on the start page (wrapping to fewer columns on narrow screens), "Links zu den Originalrezepten" at the end of the last column.
- [ ] **#4 Search:** a search field above the table of contents that filters it while typing, by recipe name and optionally by ingredient (e.g. "Feta" shows every recipe with feta). Enter opens the first hit.
- [ ] **#5 Random recipe:** a "Was koche ich heute?" button on the start page that opens a random recipe, optionally only from one category.
- [ ] **#6 Favorites:** a star on each recipe page that marks it as a favorite (stored in the browser, so per device); the favorites are shown as their own column or row at the top of the table of contents.

## Cooking

- [x] **#3 Reset font size:** an "A" button between A− and A+ that goes back to the default size; it is greyed out while the default size is used.
- [ ] **#7 Tick off ingredients and steps:** tapping an ingredient or a step crosses it out, so you can see where you are while cooking. Kept while the recipe is open (or for a few hours), reset with a button.
- [ ] **#8 Scale portions:** for recipes that say how many people they are for, a − / + next to it that recalculates the quantities ("750 g" → "1000 g", "1/2 Würfel" → "2/3 Würfel"). Needs a careful parser for the quantities; amounts that can't be read (e.g. "1 Prise") stay as they are.
- [ ] **#9 Timers from the steps:** durations in the steps ("45 Minuten gehen lassen", "10 Minuten backen") become tappable and start a countdown in the header, with a sound/vibration when it's done. Several timers at once.
- [ ] **#10 Bigger photos:** tapping a photo opens it full screen (swipe or arrow keys between the photos of the recipe, tap or Esc to close).
- [ ] **#11 Footnotes as popovers:** tapping a footnote mark shows its text right there instead of only at the bottom of the recipe.

## Planning and sharing

- [ ] **#12 Shopping list:** select one or more recipes, then get a combined list of their ingredients (same ingredients added up where possible) that can be ticked off, copied or shared.
- [ ] **#13 Share a recipe:** a button on each recipe page that opens the share menu on phones (or copies the link on computers), with the recipe name and link.

## App

- [ ] **#14 Installable app and offline use:** a web app manifest and a service worker (as in discgolfstats), so the site can go on a tablet's or phone's home screen and opens offline with the recipes and photos of the last visit.
- [ ] **#15 Dark mode:** a dark color scheme following the system setting (or a toggle), for cooking in the evening. Needs care with the red section headings and the photos.
