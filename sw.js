const CACHE_NAME = "harcama-pwa-v4.1.56";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.png",
  "./css/tokens.css",
  "./css/base.css",
  "./css/components.css",
  "./js/config.js",
  "./js/state.js",
  "./js/storage.js",
  "./js/format.js",
  "./js/api.js",
  "./js/ui.js",
  "./js/app.js",
  "./js/modules/budget.js",
  "./js/modules/timeline.js",
  "./js/modules/debts.js",
  "./js/modules/reports.js",
  "./js/modules/projects.js",
  "./js/modules/charts.js",
  "./js/modules/search.js"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(APP_SHELL.map((url) => cache.add(url)));
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Google Apps Script API isteklerini asla SW önbelleğinden sunma
  if (url.hostname.includes("script.google.com") || url.hostname.includes("googleusercontent.com")) {
    return;
  }

  // Aynı origin içindeki statik dosyalar için Network-First + Cache fallback
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req, { cache: "no-cache" })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match("./index.html")))
    );
  }
});
