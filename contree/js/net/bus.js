// Canal de messages d'un salon : relais chiffrés + liens directs WebRTC, dédoublonnage.
// Enveloppe : { i: id, f: expéditeur, t: destinataire ('*' | id), y: type, p: contenu, e?: époque de l'hôte }
import { Emitter } from '../host/connection.js';
import { deriveRoom, encrypt, decrypt, split, Reassembler, randomId } from './crypto.js';
import { RelayPool } from './pool.js';
import { PeerLink } from './webrtc.js';
import { resolveRelays, webrtcAvailable } from './relays.js';

export class RoomBus extends Emitter {
  constructor({ code, self, relays, webrtc, epoch = 0 }) {
    super();
    this.code = code;
    this.self = self;
    this.relays = resolveRelays(relays);
    this.rtc = webrtcAvailable(webrtc);
    this.epoch = epoch;
    this.seen = new Set();
    this.seenOrder = [];
    this.links = new Map();
    this.reasm = new Reassembler();
    this.closed = false;
    this.stats = { relayOut: 0, relayIn: 0, directOut: 0, directIn: 0 };
  }

  async start() {
    const { key, topic } = await deriveRoom(this.code);
    this.key = key;
    this.topic = topic;
    this.pool = new RelayPool(this.relays, topic);
    this.pool.on('data', (b) => this.onRelayBytes(b));
    this.pool.on('status', (n) => this.emit('relays', n));
    this.pool.start();
  }

  get relayCount() { return this.pool ? this.pool.connectedCount : 0; }

  isDirect(peer) { return !!this.links.get(peer)?.open; }

  markSeen(id) {
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    this.seenOrder.push(id);
    if (this.seenOrder.length > 4000) this.seen.delete(this.seenOrder.shift());
    return true;
  }

  /** Envoie un message. Par le lien direct s'il est ouvert, sinon par les relais. */
  async send(to, type, payload, { relayOnly = false } = {}) {
    if (this.closed) return false;
    const env = { i: randomId(8), f: this.self, t: to, y: type, p: payload };
    if (this.epoch) env.e = this.epoch;
    this.markSeen(env.i);
    if (!relayOnly && to !== '*') {
      const link = this.links.get(to);
      if (link?.open && link.send(JSON.stringify(env))) {
        this.stats.directOut++;
        return true;
      }
    }
    return this.sendRelay(env);
  }

  async sendRelay(env) {
    if (!this.key) return false;
    const bytes = await encrypt(this.key, env);
    let ok = 0;
    for (const part of split(bytes)) ok += this.pool.publish(part);
    this.stats.relayOut++;
    return ok > 0;
  }

  async onRelayBytes(bytes) {
    const whole = this.reasm.push(bytes);
    if (!whole) return;
    let env;
    try { env = await decrypt(this.key, whole); } catch { return; } // bruit ou autre salon
    this.stats.relayIn++;
    this.handle(env, 'relay');
  }

  onDirect(peer, str) {
    let env;
    try { env = JSON.parse(str); } catch { return; }
    if (env.f !== peer) return;
    this.stats.directIn++;
    this.handle(env, 'direct');
  }

  handle(env, via) {
    if (!env || typeof env !== 'object' || !env.i) return;
    if (env.f === this.self) return;
    if (env.t !== this.self && env.t !== '*') return;
    if (!this.markSeen(env.i)) return;
    if (env.y === 'rtc') return this.onRtc(env);
    this.emit('message', env, via);
  }

  /* ---------------- WebRTC ---------------- */

  /** Côté client : ouvre un lien direct vers `peer`. */
  connectDirect(peer) {
    if (!this.rtc || this.closed) return null;
    const old = this.links.get(peer);
    if (old && !old.closed) return old;
    const sid = randomId(6);
    return this.attachLink(peer, new PeerLink({
      initiator: true, sid, signal: (d) => this.send(peer, 'rtc', { sid, ...d }, { relayOnly: true }),
    }));
  }

  onRtc(env) {
    if (!this.rtc) return;
    const p = env.p || {};
    let link = this.links.get(env.f);
    if (p.sdp && p.sdp.type === 'offer') {
      if (link) link.close('replaced');
      if (this.acceptPeer && !this.acceptPeer(env.f)) return;
      link = this.attachLink(env.f, new PeerLink({
        initiator: false, sid: p.sid, signal: (d) => this.send(env.f, 'rtc', { sid: p.sid, ...d }, { relayOnly: true }),
      }));
    }
    if (link && link.sid === p.sid) link.handleSignal(p);
  }

  attachLink(peer, link) {
    this.links.set(peer, link);
    link.on('open', () => this.emit('link', { peer, open: true }));
    link.on('message', (s) => this.onDirect(peer, s));
    link.on('close', (reason) => {
      if (this.links.get(peer) === link) this.links.delete(peer);
      this.emit('link', { peer, open: false, reason });
    });
    return link;
  }

  dropLink(peer) {
    this.links.get(peer)?.close('drop');
  }

  close() {
    this.closed = true;
    for (const l of this.links.values()) l.close('bus closed');
    this.links.clear();
    this.pool?.close();
  }
}
