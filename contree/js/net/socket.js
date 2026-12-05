// Base commune des clients de relais : WebSocket avec reconnexion automatique (backoff + gigue).
import { Emitter } from '../host/connection.js';

export class ReconnectingSocket extends Emitter {
  constructor(url, { protocols, binary = false, label = url } = {}) {
    super();
    this.url = url;
    this.protocols = protocols;
    this.binary = binary;
    this.label = label;
    this.ws = null;
    this.closed = false;
    this.attempt = 0;
    this.timer = null;
    this.state = 'idle'; // idle | connecting | open | waiting
  }

  connect() {
    if (this.closed) return;
    clearTimeout(this.timer);
    this.timer = null;
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
    this.state = 'connecting';
    let ws;
    try {
      ws = this.protocols ? new WebSocket(this.url, this.protocols) : new WebSocket(this.url);
    } catch (e) {
      this.scheduleReconnect();
      return;
    }
    if (this.binary) ws.binaryType = 'arraybuffer';
    this.ws = ws;
    const openTimeout = setTimeout(() => { if (ws.readyState !== 1) try { ws.close(); } catch { /* */ } }, 10000);
    ws.onopen = () => {
      clearTimeout(openTimeout);
      if (this.ws !== ws) return;
      this.state = 'open';
      this.openedAt = Date.now();
      this.emit('open');
    };
    ws.onmessage = (m) => { if (this.ws === ws) this.emit('message', m.data); };
    ws.onerror = () => { /* onclose suit */ };
    ws.onclose = () => {
      clearTimeout(openTimeout);
      if (this.ws !== ws) return;
      const wasOpen = this.state === 'open';
      this.ws = null;
      this.state = 'waiting';
      if (wasOpen) this.emit('close');
      // Une connexion restée ouverte un moment remet le compteur à zéro.
      if (wasOpen && Date.now() - (this.openedAt || 0) > 20000) this.attempt = 0;
      this.scheduleReconnect();
    };
  }

  scheduleReconnect() {
    if (this.closed) return;
    this.state = 'waiting';
    const base = Math.min(30000, 800 * 2 ** Math.min(this.attempt, 6));
    this.attempt += 1;
    const delay = base * (0.7 + Math.random() * 0.6);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.connect(), delay);
  }

  /** Reconnexion immédiate (retour au premier plan, réseau revenu). */
  nudge() {
    if (this.closed) return;
    if (!this.ws || this.ws.readyState > 1) {
      this.attempt = 0;
      this.connect();
    }
  }

  get isOpen() { return !!this.ws && this.ws.readyState === 1; }

  send(data) {
    if (!this.isOpen) return false;
    try { this.ws.send(data); return true; } catch { return false; }
  }

  /** Force la fermeture de la connexion courante (elle se rouvrira). */
  drop() {
    if (this.ws) try { this.ws.close(); } catch { /* */ }
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try { ws.close(); } catch { /* */ }
    }
    this.state = 'idle';
  }
}
