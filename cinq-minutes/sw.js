// Service worker : réseau d'abord (toujours la dernière version en ligne), cache en secours (hors ligne).
const VERSION = 'cinq-62f27a2a5c';
const PRECACHE = [
  "./",
  "./css/admin.css",
  "./css/app.css",
  "./data/packs/index.json",
  "./data/packs/torah-30-en/meta.json",
  "./data/packs/torah-30-en/pack.json",
  "./data/packs/torah-30/meta.json",
  "./data/packs/torah-30/pack.json",
  "./en/index.html",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/icon.svg",
  "./index.html",
  "./js/app.js",
  "./js/core/challenge.js",
  "./js/core/dates.js",
  "./js/core/ics.js",
  "./js/core/jewish.js",
  "./js/core/packs.js",
  "./js/core/prompt.js",
  "./js/core/store.js",
  "./js/i18n.js",
  "./js/ui/admin.js",
  "./js/ui/calendar.js",
  "./js/ui/dom.js",
  "./js/ui/profile.js",
  "./js/ui/stats.js",
  "./js/ui/today.js",
  "./js/ui/welcome.js",
  "./manifest.webmanifest"
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('cinq-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const fonts = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  const hebcal = url.hostname === 'www.hebcal.com';
  if (!sameOrigin && !fonts && !hebcal) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const res = await fetch(req);
      if (res.ok && (sameOrigin || fonts)) cache.put(req, res.clone());
      return res;
    } catch {
      const hit = await cache.match(req, { ignoreSearch: sameOrigin });
      if (hit) return hit;
      if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
      return Response.error();
    }
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('./'))));
});
