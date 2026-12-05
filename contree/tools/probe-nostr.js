// Sonde des relais Nostr : acceptent-ils des événements éphémères et les livrent-ils vite ?
// Usage : node tools/probe-nostr.js [relay ...]
import { schnorr, sha256, bytesToHex } from '../vendor/noble-secp256k1.js';

const RELAYS = process.argv.slice(2).length ? process.argv.slice(2) : [
  'wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom',
  'wss://relay.snort.social', 'wss://offchain.pub', 'wss://relay.nostr.band', 'wss://nostr.wine',
  'wss://relay.nostr.bg', 'wss://nostr.oxtr.dev', 'wss://relay.nostrplebs.com', 'wss://nostr-pub.wellorder.net',
  'wss://relay.mostr.pub', 'wss://nostr.fmt.wiz.biz', 'wss://relay.0xchat.com', 'wss://ftp.halifax.rwth-aachen.de/nostr',
];
const KIND = 25050;
const enc = new TextEncoder();

function makeEvent(sk, topic, content) {
  const pubkey = bytesToHex(schnorr.getPublicKey(sk));
  const created_at = Math.floor(Date.now() / 1000);
  const tags = [['t', topic]];
  const id = bytesToHex(sha256(enc.encode(JSON.stringify([0, pubkey, created_at, KIND, tags, content]))));
  const sig = bytesToHex(schnorr.sign(id, sk));
  return { id, pubkey, created_at, kind: KIND, tags, content, sig };
}

async function nip11(url) {
  try {
    const r = await fetch(url.replace('wss://', 'https://'), { headers: { Accept: 'application/nostr+json' }, signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    return j.limitation || {};
  } catch { return null; }
}

function open(url) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(url);
    const t = setTimeout(() => { try { ws.close(); } catch {} rej(new Error('timeout')); }, 7000);
    ws.onopen = () => { clearTimeout(t); res(ws); };
    ws.onerror = () => { clearTimeout(t); rej(new Error('error')); };
  });
}

async function probe(url) {
  const out = { url, ok: false };
  const lim = await nip11(url);
  if (lim) out.limits = { max_message_length: lim.max_message_length, max_content_length: lim.max_content_length, auth: lim.auth_required, pow: lim.min_pow_difficulty, payment: lim.payment_required };
  let sub, pub;
  try { [sub, pub] = await Promise.all([open(url), open(url)]); } catch (e) { out.error = 'connect ' + e.message; return out; }
  const topic = 'probe' + Math.random().toString(36).slice(2);
  const sent = new Map(); const lat = []; const oks = [];
  sub.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d[0] === 'EVENT' && sent.has(d[2].id)) lat.push(Date.now() - sent.get(d[2].id));
  };
  pub.onmessage = (m) => { const d = JSON.parse(m.data); if (d[0] === 'OK') oks.push(d[2] ? 'ok' : String(d[3]).slice(0, 60)); if (d[0] === 'NOTICE') oks.push('NOTICE ' + String(d[1]).slice(0, 60)); };
  sub.send(JSON.stringify(['REQ', 's1', { kinds: [KIND], '#t': [topic], since: Math.floor(Date.now() / 1000) - 5 }]));
  await new Promise((r) => setTimeout(r, 800));
  const sk = schnorr.utils.randomPrivateKey();
  const big = 'x'.repeat(6000);
  for (let i = 0; i < 6; i++) {
    const ev = makeEvent(sk, topic, i === 5 ? big : 'hello' + i);
    sent.set(ev.id, Date.now());
    pub.send(JSON.stringify(['EVENT', ev]));
    await new Promise((r) => setTimeout(r, 250));
  }
  await new Promise((r) => setTimeout(r, 2500));
  out.delivered = lat.length + '/6';
  out.latencyMs = lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null;
  out.oks = [...new Set(oks)];
  out.ok = lat.length >= 5;
  sub.close(); pub.close();
  return out;
}

const res = await Promise.all(RELAYS.map((u) => probe(u).catch((e) => ({ url: u, error: e.message }))));
for (const r of res) console.log(JSON.stringify(r));
process.exit(0);
