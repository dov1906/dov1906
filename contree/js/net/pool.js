// Ensemble de relais utilisés en parallèle. Publie sur tous, reçoit de tous (dédoublonnage plus haut).
import { Emitter } from '../host/connection.js';
import { MqttRelay } from './mqtt.js';
import { NostrRelay } from './nostr.js';

export class RelayPool extends Emitter {
  constructor(relays, topic) {
    super();
    this.topic = topic;
    this.clients = relays.map((r) => (r.type === 'nostr' ? new NostrRelay(r.url) : new MqttRelay(r.url)));
    this.mqttTopic = 'contree/v1/' + topic;
    for (const c of this.clients) {
      c.on('data', (bytes) => this.emit('data', bytes));
      c.on('status', () => this.emit('status', this.connectedCount));
    }
    this.onWake = () => this.nudge();
  }

  start() {
    for (const c of this.clients) {
      c.subscribe(c.type === 'mqtt' ? this.mqttTopic : this.topic);
      c.connect();
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onWake);
      document.addEventListener('visibilitychange', this.onVisible = () => {
        if (document.visibilityState === 'visible') this.nudge();
      });
    }
  }

  nudge() { for (const c of this.clients) c.nudge(); }

  get connectedCount() { return this.clients.filter((c) => c.ready).length; }

  /** Envoie sur tous les relais prêts ; renvoie le nombre de relais utilisés. */
  publish(bytes) {
    let n = 0;
    for (const c of this.clients) {
      if (c.publish(c.type === 'mqtt' ? this.mqttTopic : this.topic, bytes)) n++;
    }
    return n;
  }

  close() {
    for (const c of this.clients) c.close();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onWake);
      if (this.onVisible) document.removeEventListener('visibilitychange', this.onVisible);
    }
  }
}
