// Palitan ang version (v2, v3...) tuwing may babaguhin kang file,
// para makuha ng iPad ang bagong bersyon.
const CACHE = "pharmacy-pos-v26";

// Idagdag dito ang bawat bagong file ng system.
const FILES = [
  "./",
  "./index.html",
  "./pos.html",
  "./pos.js",
  "./sales.html",
  "./sales.js",
  "./reports.html",
  "./reports.js",
  "./inventory.html",
  "./backup.html",
  "./style.css",
  "./inter.woff2",
  "./inter-ext.woff2",
  "./dexie.min.js",
  "./db.js",
  "./app.js",
  "./lock.js",
  "./layout.js",
  "./sync.js",
  "./cloud.js",
  "./chart.js",
  "./inventory.js",
  "./suppliers.html",
  "./suppliers.js",
  "./purchase-orders.html",
  "./purchase-orders.js",
  "./jspdf.min.js",
  "./manifest.json",
  "./logo.png",
  "./bg.jpg",
  "./icon-180.png",
  "./icon-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k.startsWith("pharmacy-pos-") && k !== CACHE).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== location.origin) return; // huwag galawin ang Firebase
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true })
      .then(saved => saved || fetch(event.request))
  );
});
