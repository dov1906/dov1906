// Service worker : réseau d'abord (toujours la dernière version en ligne), cache en secours (hors ligne).
const VERSION = 'contree-45362bade6';
const PRECACHE = [
  "./",
  "./css/app.css",
  "./css/table.css",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/icon.svg",
  "./index.html",
  "./js/ai/bidding.js",
  "./js/ai/brain.js",
  "./js/ai/client.js",
  "./js/ai/expert.js",
  "./js/ai/features.js",
  "./js/ai/heuristics.js",
  "./js/ai/human.js",
  "./js/ai/knowledge.js",
  "./js/ai/sampler.js",
  "./js/ai/solver.js",
  "./js/ai/weights.js",
  "./js/ai/worker.js",
  "./js/defi/core.js",
  "./js/defi/screens.js",
  "./js/defi/session.js",
  "./js/engine/cards.js",
  "./js/engine/game.js",
  "./js/engine/rng.js",
  "./js/engine/rules.js",
  "./js/engine/ruleset.js",
  "./js/engine/scoring.js",
  "./js/engine/view.js",
  "./js/host/connection.js",
  "./js/host/table.js",
  "./js/net/bus.js",
  "./js/net/crypto.js",
  "./js/net/mqtt.js",
  "./js/net/nostr.js",
  "./js/net/pool.js",
  "./js/net/relays.js",
  "./js/net/room.js",
  "./js/net/socket.js",
  "./js/net/wakelock.js",
  "./js/net/webrtc.js",
  "./js/store/stats.js",
  "./js/ui/ai-fallback.js",
  "./js/ui/app.js",
  "./js/ui/bidpanel.js",
  "./js/ui/cards-svg.js",
  "./js/ui/confetti.js",
  "./js/ui/dom.js",
  "./js/ui/icons.js",
  "./js/ui/modals.js",
  "./js/ui/rules-page.js",
  "./js/ui/settings.js",
  "./js/ui/sounds.js",
  "./js/ui/table.js",
  "./manifest.webmanifest",
  "./vendor/noble-secp256k1.js",
  "./vendor/qrcode.mjs"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('contree-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))),
  );
});
