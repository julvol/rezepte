// Service worker (open item #14): makes the site installable and usable offline (as in discgolfstats).
//
// - Network first, so changes show up right away when online. The cache is only the fallback when
//   offline (or when the network is very slow), so the cache name never needs to change.
// - Stored right away when installed: the page, scripts, fonts and all recipe files (the category
//   files listed in inhalt/rezepte.md), so every recipe opens offline.
// - Photos and the PDF are stored when they are first shown (8 MB each, too much to load up front).
//   A photo that isn't stored is left out offline, like a missing photo.
// - The PDF always waits for the network and is never taken from the browser's own cache, because an outdated
//   PDF can't be told from the current one. Its stored copy is for offline use only.

const CACHE = "rezepte";

// how long to wait for the network before showing the cached version
const NETWORK_TIMEOUT = 4000;

const SITE_FILES = [
  "./",
  "manifest.webmanifest",
  "css/rezepte.css",
  "js/app.js",
  "js/parser.js",
  "js/search.js",
  "fonts/lmroman10-regular.woff",
  "fonts/lmroman10-bold.woff",
  "fonts/lmromancaps10-regular.woff",
  "fonts/lmmono10-regular.woff",
  "icons/icon-192.png",
  "icons/favicon.ico",
  "inhalt/rezepte.md",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      const fresh = (url) => new Request(url, { cache: "no-cache" });
      await cache.addAll(SITE_FILES.map(fresh));
      // the category files, from the list in inhalt/rezepte.md
      const index = await (await cache.match("inhalt/rezepte.md")).text();
      const files = [...index.matchAll(/\(([^)\s]+\.md)\)/g)].map((m) => `inhalt/${m[1]}`);
      await cache.addAll(files.map(fresh));
    }),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(networkFirst(event));
});

async function networkFirst(event) {
  const request = event.request;
  const cache = await caches.open(CACHE);
  // the start page is stored as "./" ("index.html" too). The addresses of the recipes (…/rezepte/flammkuchen)
  // are the start page as well: js/app.js shows the recipe. Other pages opened directly, like the PDF, keep
  // their own address.
  const url = new URL(request.url);
  const startPage = new URL("./", self.registration.scope).pathname;
  const isStart = url.pathname === startPage || url.pathname === `${startPage}index.html`;
  const isRecipe =
    request.mode === "navigate" &&
    url.pathname.startsWith(startPage) &&
    /^[^/.]+$/.test(url.pathname.slice(startPage.length));
  const isPdf = url.pathname.endsWith(".pdf");
  const cacheKey = isStart || isRecipe ? "./" : request;

  const fromNetwork = fetch(isRecipe ? startPage : request, isPdf ? { cache: "no-cache" } : {}).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(cache.put(cacheKey, copy));
    }
    return response;
  });

  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT));
  const answer = fromNetwork.catch(() => undefined);
  const response = await (isPdf ? answer : Promise.race([answer, timeout]));
  if (response?.ok) return response;

  // offline, slow or an error page (e.g. a Wi-Fi login): use the cache, or else what the network gives
  return (await cache.match(cacheKey, { ignoreSearch: true })) ?? response ?? fromNetwork;
}
