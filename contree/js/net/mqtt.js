// Client MQTT 3.1.1 minimal sur WebSocket (QoS 0) : CONNECT, SUBSCRIBE, PUBLISH, PINGREQ.
import { Emitter } from '../host/connection.js';
import { ReconnectingSocket } from './socket.js';
import { randomId } from './crypto.js';

const te = new TextEncoder();
const td = new TextDecoder();

function varLen(n) {
  const out = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return out;
}

function str(s) {
  const b = te.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
}

function packet(type, flags, body) {
  const head = [(type << 4) | flags, ...varLen(body.length)];
  const out = new Uint8Array(head.length + body.length);
  out.set(head, 0);
  out.set(body, head.length);
  return out;
}

export function connectPacket(clientId, keepalive) {
  const body = [...str('MQTT'), 4, 0x02, keepalive >> 8, keepalive & 255, ...str(clientId)];
  return packet(1, 0, Uint8Array.from(body));
}

export function subscribePacket(id, topic) {
  return packet(8, 2, Uint8Array.from([id >> 8, id & 255, ...str(topic), 0]));
}

export function publishPacket(topic, payload) {
  const t = str(topic);
  const body = new Uint8Array(t.length + payload.length);
  body.set(t, 0);
  body.set(payload, t.length);
  return packet(3, 0, body);
}

/** Découpe un flux d'octets en paquets MQTT complets. */
export class PacketReader {
  constructor() { this.buf = new Uint8Array(0); }
  push(chunk) {
    const b = new Uint8Array(this.buf.length + chunk.length);
    b.set(this.buf, 0);
    b.set(chunk, this.buf.length);
    this.buf = b;
    const out = [];
    for (;;) {
      if (this.buf.length < 2) break;
      let mult = 1, len = 0, i = 1, byte;
      do {
        if (i >= this.buf.length) return out;
        byte = this.buf[i++];
        len += (byte & 127) * mult;
        mult *= 128;
      } while (byte & 128 && i < 5);
      if (this.buf.length < i + len) break;
      out.push({ type: this.buf[0] >> 4, flags: this.buf[0] & 15, body: this.buf.slice(i, i + len) });
      this.buf = this.buf.slice(i + len);
    }
    return out;
  }
}

export function parsePublish(p) {
  const tl = (p.body[0] << 8) | p.body[1];
  const topic = td.decode(p.body.subarray(2, 2 + tl));
  let o = 2 + tl;
  const qos = (p.flags >> 1) & 3;
  if (qos > 0) o += 2;
  return { topic, payload: p.body.slice(o) };
}

export class MqttRelay extends Emitter {
  constructor(url, { keepalive = 30 } = {}) {
    super();
    this.url = url;
    this.type = 'mqtt';
    this.keepalive = keepalive;
    this.topics = new Set();
    this.ready = false;
    this.pid = 1;
    this.sock = new ReconnectingSocket(url, { protocols: ['mqtt'], binary: true });
    this.reader = new PacketReader();
    this.sock.on('open', () => this.onOpen());
    this.sock.on('close', () => this.onClose());
    this.sock.on('message', (d) => this.onData(d));
    this.ping = null;
    this.lastRx = 0;
  }

  connect() { this.sock.connect(); }
  nudge() { this.sock.nudge(); }

  onOpen() {
    this.reader = new PacketReader();
    this.lastRx = Date.now();
    this.sock.send(connectPacket('ctr' + randomId(8), this.keepalive));
  }

  onClose() {
    const was = this.ready;
    this.ready = false;
    clearInterval(this.ping);
    if (was) this.emit('status', false);
  }

  onData(data) {
    if (typeof data === 'string') return;
    this.lastRx = Date.now();
    for (const p of this.reader.push(new Uint8Array(data))) {
      switch (p.type) {
        case 2: // CONNACK
          if (p.body[1] !== 0) { this.sock.drop(); return; }
          this.ready = true;
          for (const t of this.topics) this.sock.send(subscribePacket(this.nextId(), t));
          clearInterval(this.ping);
          this.ping = setInterval(() => this.heartbeat(), (this.keepalive * 1000) / 2);
          this.emit('status', true);
          break;
        case 3: { // PUBLISH
          const { topic, payload } = parsePublish(p);
          if (this.topics.has(topic)) this.emit('data', payload);
          break;
        }
        default: break; // SUBACK, PINGRESP
      }
    }
  }

  heartbeat() {
    if (Date.now() - this.lastRx > this.keepalive * 1500) { this.sock.drop(); return; }
    this.sock.send(Uint8Array.from([0xc0, 0]));
  }

  nextId() { this.pid = (this.pid % 65000) + 1; return this.pid; }

  subscribe(topic) {
    this.topics.add(topic);
    if (this.ready) this.sock.send(subscribePacket(this.nextId(), topic));
  }

  publish(topic, bytes) {
    if (!this.ready) return false;
    return this.sock.send(publishPacket(topic, bytes));
  }

  close() {
    clearInterval(this.ping);
    if (this.sock.isOpen) this.sock.send(Uint8Array.from([0xe0, 0]));
    this.sock.close();
    this.ready = false;
  }
}
