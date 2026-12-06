// Relais publics utilisés pour la signalisation et le relais de secours.
// Tout ce qui y transite est chiffré de bout en bout (voir crypto.js) : les relais ne voient que du bruit.
//
// Sonde des relais Nostr (tools/probe-nostr.js, depuis un conteneur cloud, décembre 2026) :
//   événements éphémères kind 25050, abonnement '#t', 6 envois dont un de 6 Ko :
//   wss://nos.lol             6/6 livrés, ~125 ms, max 128 Ko
//   wss://relay.snort.social  6/6 livrés, ~105 ms, max 512 Ko
//   wss://nostr.mom           6/6 livrés, ~120 ms, max 128 Ko
//   wss://offchain.pub        6/6 livrés, ~130 ms, max 128 Ko
//   wss://relay.primal.net    6/6 livrés, ~190 ms, max 1 Mo
//   wss://relay.damus.io      connexion refusée depuis le conteneur (à réessayer : souvent fiable ailleurs)
//   wss://nostr.wine, relay.nostrplebs.com : écriture réservée aux abonnés ; relay.nostr.band, nostr.bg,
//   nostr.oxtr.dev, wellorder, mostr, 0xchat, wiz.biz : injoignables.
// Brokers MQTT publics (ports 8084/8884/8081, bloqués depuis le conteneur, testés via tools/broker.js) :
//   broker.emqx.io, broker.hivemq.com, test.mosquitto.org.
// Les deux familles sont utilisées en parallèle : si un réseau bloque les ports MQTT (réseau d'entreprise),
// les relais Nostr sur le port 443 prennent le relais, et inversement.

export const DEFAULT_RELAYS = [
  { type: 'nostr', url: 'wss://nos.lol' },
  { type: 'nostr', url: 'wss://relay.snort.social' },
  { type: 'nostr', url: 'wss://nostr.mom' },
  { type: 'nostr', url: 'wss://offchain.pub' },
  { type: 'mqtt', url: 'wss://broker.emqx.io:8084/mqtt' },
  { type: 'mqtt', url: 'wss://broker.hivemq.com:8884/mqtt' },
  { type: 'mqtt', url: 'wss://test.mosquitto.org:8081/mqtt' },
];

export const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

/** « mqtt:ws://localhost:1883,nostr:wss://x » -> [{type,url}]. Sans préfixe : mqtt. */
export function parseRelayList(str) {
  return String(str).split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(/^(mqtt|nostr):(.*)$/);
    if (m) return { type: m[1], url: m[2] };
    return { type: 'mqtt', url: s };
  });
}

/** Relais à utiliser : paramètre d'URL ?relay=... (tests), sinon la liste par défaut. */
export function resolveRelays(explicit) {
  if (explicit && explicit.length) return typeof explicit === 'string' ? parseRelayList(explicit) : explicit;
  try {
    const q = new URLSearchParams(globalThis.location?.search || '');
    if (q.get('relay')) return parseRelayList(q.get('relay'));
  } catch { /* hors navigateur */ }
  return DEFAULT_RELAYS;
}

/** WebRTC désactivé par ?nortc=1 (tests) ou absent (Node). */
export function webrtcAvailable(explicit) {
  if (explicit === false) return false;
  if (typeof globalThis.RTCPeerConnection !== 'function') return false;
  try {
    const q = new URLSearchParams(globalThis.location?.search || '');
    if (q.get('nortc')) return false;
  } catch { /* rien */ }
  return true;
}
