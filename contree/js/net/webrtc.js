// Lien direct WebRTC (DataChannel) entre un client et l'hôte, négocié via les relais chiffrés.
import { Emitter } from '../host/connection.js';
import { ICE_SERVERS } from './relays.js';

export class PeerLink extends Emitter {
  /**
   * @param {{ initiator: boolean, sid: string, signal: (data:object)=>void, iceServers?: any[] }} o
   */
  constructor({ initiator, sid, signal, iceServers = ICE_SERVERS }) {
    super();
    this.sid = sid;
    this.initiator = initiator;
    this.signal = signal;
    this.open = false;
    this.closed = false;
    this.pendingCands = [];
    this.haveRemote = false;
    this.lastRx = Date.now();
    this.pc = new RTCPeerConnection({ iceServers });
    this.pc.onicecandidate = (e) => {
      if (e.candidate) this.signal({ cand: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate });
    };
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState;
      if (s === 'failed' || s === 'closed') this.close('state ' + s);
      if (s === 'disconnected') {
        clearTimeout(this.discTimer);
        this.discTimer = setTimeout(() => {
          if (this.pc.connectionState === 'disconnected') this.close('disconnected');
        }, 6000);
      }
    };
    if (initiator) {
      this.setup(this.pc.createDataChannel('contree', { ordered: true }));
      this.negotiate();
    } else {
      this.pc.ondatachannel = (e) => this.setup(e.channel);
    }
    // Abandon si rien ne s'ouvre en 20 s (NAT symétrique, réseau filtrant…) : les relais suffisent.
    this.giveUp = setTimeout(() => { if (!this.open) this.close('timeout'); }, 20000);
  }

  async negotiate() {
    try {
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      this.signal({ sdp: { type: offer.type, sdp: offer.sdp } });
    } catch (e) { this.close('offer ' + e.message); }
  }

  setup(dc) {
    this.dc = dc;
    dc.onopen = () => {
      this.open = true;
      clearTimeout(this.giveUp);
      this.lastRx = Date.now();
      this.emit('open');
    };
    dc.onclose = () => this.close('dc closed');
    dc.onerror = () => {};
    dc.onmessage = (m) => {
      this.lastRx = Date.now();
      this.emit('message', m.data);
    };
  }

  async handleSignal(data) {
    if (this.closed) return;
    try {
      if (data.sdp) {
        await this.pc.setRemoteDescription(data.sdp);
        this.haveRemote = true;
        for (const c of this.pendingCands.splice(0)) await this.pc.addIceCandidate(c).catch(() => {});
        if (data.sdp.type === 'offer') {
          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);
          this.signal({ sdp: { type: answer.type, sdp: answer.sdp } });
        }
      } else if (data.cand) {
        if (this.haveRemote) await this.pc.addIceCandidate(data.cand).catch(() => {});
        else this.pendingCands.push(data.cand);
      }
    } catch (e) {
      this.close('signal ' + e.message);
    }
  }

  send(str) {
    if (!this.open || this.dc.readyState !== 'open') return false;
    try { this.dc.send(str); return true; } catch { return false; }
  }

  close(reason = 'close') {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    clearTimeout(this.giveUp);
    clearTimeout(this.discTimer);
    try { this.dc?.close(); } catch { /* */ }
    try { this.pc.close(); } catch { /* */ }
    this.emit('close', reason);
  }
}
