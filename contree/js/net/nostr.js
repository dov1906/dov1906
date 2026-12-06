// Client de relais Nostr : événements éphémères (non stockés), signés BIP-340.
import { Emitter } from '../host/connection.js';
import { ReconnectingSocket } from './socket.js';
import { schnorr, sha256, bytesToHex } from '../../vendor/noble-secp256k1.js';
import { toBase64, fromBase64, randomId } from './crypto.js';

export const NOSTR_KIND = 25050;
const te = new TextEncoder();

let sessionKey = null;
function keys() {
  if (!sessionKey) {
    const sk = schnorr.utils.randomPrivateKey();
    sessionKey = { sk, pk: bytesToHex(schnorr.getPublicKey(sk)) };
  }
  return sessionKey;
}

export function signEvent(content, topic, created_at = Math.floor(Date.now() / 1000)) {
  const { sk, pk } = keys();
  const tags = [['t', topic]];
  const id = bytesToHex(sha256(te.encode(JSON.stringify([0, pk, created_at, NOSTR_KIND, tags, content]))));
  const sig = bytesToHex(schnorr.sign(id, sk));
  return { id, pubkey: pk, created_at, kind: NOSTR_KIND, tags, content, sig };
}

export class NostrRelay extends Emitter {
  constructor(url) {
    super();
    this.url = url;
    this.type = 'nostr';
    this.topics = new Set();
    this.ready = false;
    this.subId = 'c' + randomId(6);
    this.throttledUntil = 0;
    this.sock = new ReconnectingSocket(url);
    this.sock.on('open', () => this.onOpen());
    this.sock.on('close', () => this.onClose());
    this.sock.on('message', (d) => this.onData(d));
    this.ping = null;
    this.lastRx = 0;
  }

  connect() { this.sock.connect(); }
  nudge() { this.sock.nudge(); }

  onOpen() {
    this.ready = true;
    this.lastRx = Date.now();
    this.resubscribe();
    clearInterval(this.ping);
    // Certains relais coupent les connexions muettes : on « pingue » par un REQ vide périodique.
    this.ping = setInterval(() => this.keepAlive(), 25000);
    this.emit('status', true);
  }

  onClose() {
    const was = this.ready;
    this.ready = false;
    clearInterval(this.ping);
    if (was) this.emit('status', false);
  }

  resubscribe() {
    if (!this.ready || this.topics.size === 0) return;
    this.sock.send(JSON.stringify(['REQ', this.subId, {
      kinds: [NOSTR_KIND], '#t': [...this.topics], since: Math.floor(Date.now() / 1000) - 60,
    }]));
  }

  keepAlive() {
    if (Date.now() - this.lastRx > 90000) { this.sock.drop(); return; }
    const id = 'p' + randomId(4);
    this.sock.send(JSON.stringify(['REQ', id, { kinds: [NOSTR_KIND], '#t': ['ping-' + id], limit: 1 }]));
    setTimeout(() => this.sock.send(JSON.stringify(['CLOSE', id])), 3000);
  }

  onData(data) {
    this.lastRx = Date.now();
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!Array.isArray(m)) return;
    if (m[0] === 'EVENT' && m[1] === this.subId) {
      const ev = m[2];
      if (!ev || ev.kind !== NOSTR_KIND) return;
      const t = ev.tags?.find((x) => x[0] === 't');
      if (!t || !this.topics.has(t[1])) return;
      try { this.emit('data', fromBase64(ev.content)); } catch { /* contenu invalide */ }
    } else if (m[0] === 'OK' && m[2] === false) {
      const msg = String(m[3] || '');
      if (/rate|slow|limit/i.test(msg)) this.throttledUntil = Date.now() + 4000;
    } else if (m[0] === 'CLOSED' && m[1] === this.subId) {
      setTimeout(() => this.resubscribe(), 3000);
    }
  }

  subscribe(topic) {
    this.topics.add(topic);
    this.resubscribe();
  }

  publish(topic, bytes) {
    if (!this.ready || Date.now() < this.throttledUntil) return false;
    const ev = signEvent(toBase64(bytes), topic);
    return this.sock.send(JSON.stringify(['EVENT', ev]));
  }

  close() {
    clearInterval(this.ping);
    if (this.ready) this.sock.send(JSON.stringify(['CLOSE', this.subId]));
    this.sock.close();
    this.ready = false;
  }
}
