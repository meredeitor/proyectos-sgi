const cacheName = "caborca-projects-priority-v40";
const assets = ["./", "./index.html", "./styles.css?v=40", "./app.js?v=40", "./reports.js?v=32", "./schedule-import.js?v=40", "./schedule-core.mjs?v=40", "./schedule-store.mjs?v=40", "./imports/prompt-cronograma.txt", "./imports/plantilla-cronograma.json", "./manifest.webmanifest", "./icon.svg", "./favicon.ico"];
self.addEventListener("install", (event) => { self.skipWaiting(); event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(assets))); });
self.addEventListener("activate", (event) => { event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== cacheName).map((key) => caches.delete(key)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (event) => { if (event.request.method !== "GET") return; event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request))); });
