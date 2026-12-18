/* AK Technik Plan – Service Worker
 * App-Shell offline verfügbar machen. Daten liegen ohnehin lokal in IndexedDB.
 * Strategie: Seitenaufrufe zuerst aus dem Netz (damit Updates ankommen), sonst aus dem Cache.
 * Statische Dateien (JS/CSS/Icons, mit Hash im Namen) zuerst aus dem Cache. */
// Wird beim Build ersetzt: Version und Liste aller App-Dateien (für vollständige Offline-Nutzung)
const VERSION = "__VERSION__";
const PRECACHE = __PRECACHE__;
const CACHE = "ak-plan-" + VERSION;
const SHELL = [...new Set(["./", "./index.html", "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./icon-512.png", ...PRECACHE])];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // KI-Anbieter, Kartenkacheln usw. nicht cachen

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html", { ignoreVary: true })),
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || "./";
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((list) => {
      for (const c of list) {
        if ("focus" in c) {
          c.navigate ? c.navigate(link) : null;
          return c.focus();
        }
      }
      return self.clients.openWindow(link);
    }),
  );
});
