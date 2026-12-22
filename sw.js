/* NOVEM — service worker : jeu jouable hors ligne */
const CACHE = 'novem-1.4.3';
const FILES = ["./", "./index.html", "./novem.js", "./novem.css", "./manifest.webmanifest", "./fonts/novem-capitale.woff", "./fonts/novem-chiffres.woff", "./fonts/novem-texte-italique.woff", "./fonts/novem-texte.woff", "./fonts/novem-titre.woff", "./icons/apple-touch-icon.png", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png"];

self.addEventListener('install', (e) => {
  // cache: 'reload' : la nouvelle version est téléchargée du réseau, jamais reprise du cache HTTP (sinon mélange de versions)
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('novem-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit || caches.match('./index.html'));
      return hit || net;
    })
  );
});
