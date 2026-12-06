// Petit broker MQTT 3.1.1 sur WebSocket, sans dépendance, pour les tests.
// Usage : node tools/broker.js [port]   ou   import { startBroker } from './broker.js'
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

function wsAccept(key) {
  return crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
}

function frame(payload, opcode = 2) {
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([head, payload]);
}

class WsConn {
  constructor(socket, onMessage, onClose) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.frag = [];
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.closed = false;
    socket.on('data', (d) => this.data(d));
    socket.on('close', () => this.close());
    socket.on('error', () => this.close());
  }
  data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      if (this.buf.length < 2) return;
      const fin = this.buf[0] & 0x80, op = this.buf[0] & 15, masked = this.buf[1] & 0x80;
      let len = this.buf[1] & 127, o = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); o = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); o = 10; }
      const mo = o; if (masked) o += 4;
      if (this.buf.length < o + len) return;
      let payload = Buffer.from(this.buf.subarray(o, o + len));
      if (masked) for (let i = 0; i < len; i++) payload[i] ^= this.buf[mo + (i & 3)];
      this.buf = this.buf.subarray(o + len);
      if (op === 8) { this.close(); return; }
      if (op === 9) { this.socket.write(frame(payload, 10)); continue; }
      if (op === 10) continue;
      this.frag.push(payload);
      if (fin) { const m = Buffer.concat(this.frag); this.frag = []; this.onMessage(m); }
    }
  }
  send(buf) { if (!this.closed) this.socket.write(frame(buf, 2)); }
  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.socket.end(frame(Buffer.alloc(0), 8)); } catch { /* */ }
    this.socket.destroy();
    this.onClose();
  }
}

function readLen(buf, i) {
  let mult = 1, len = 0, byte;
  do {
    if (i >= buf.length) return null;
    byte = buf[i++];
    len += (byte & 127) * mult;
    mult *= 128;
  } while (byte & 128);
  return { len, i };
}

function encLen(n) {
  const out = [];
  do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; out.push(b); } while (n > 0);
  return Buffer.from(out);
}

export function startBroker(port = 0, { log = false } = {}) {
  const subs = new Map(); // topic -> Set(client)
  const clients = new Set();
  const stats = { publishes: 0, delivered: 0 };

  const server = http.createServer((req, res) => { res.writeHead(426); res.end('MQTT over WebSocket only'); });
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const protos = String(req.headers['sec-websocket-protocol'] || '').split(',').map((s) => s.trim());
    const headers = ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Accept: ' + wsAccept(key)];
    if (protos.includes('mqtt')) headers.push('Sec-WebSocket-Protocol: mqtt');
    socket.write(headers.join('\r\n') + '\r\n\r\n');
    socket.setNoDelay(true);
    const client = { topics: new Set(), buf: Buffer.alloc(0) };
    const ws = new WsConn(socket, (m) => onData(client, m), () => {
      clients.delete(client);
      for (const t of client.topics) subs.get(t)?.delete(client);
    });
    client.ws = ws;
    clients.add(client);
  });

  function onData(client, chunk) {
    client.buf = Buffer.concat([client.buf, chunk]);
    for (;;) {
      if (client.buf.length < 2) return;
      const r = readLen(client.buf, 1);
      if (!r || client.buf.length < r.i + r.len) return;
      const type = client.buf[0] >> 4, flags = client.buf[0] & 15;
      const body = client.buf.subarray(r.i, r.i + r.len);
      const whole = client.buf.subarray(0, r.i + r.len);
      client.buf = client.buf.subarray(r.i + r.len);
      handle(client, type, flags, body, whole);
    }
  }

  function handle(client, type, flags, body, whole) {
    switch (type) {
      case 1: client.ws.send(Buffer.from([0x20, 2, 0, 0])); break; // CONNACK
      case 8: { // SUBSCRIBE
        const id = body.subarray(0, 2);
        let o = 2; const granted = [];
        while (o < body.length) {
          const tl = body.readUInt16BE(o); const topic = body.subarray(o + 2, o + 2 + tl).toString(); o += 2 + tl + 1;
          client.topics.add(topic);
          if (!subs.has(topic)) subs.set(topic, new Set());
          subs.get(topic).add(client);
          granted.push(0);
        }
        client.ws.send(Buffer.concat([Buffer.from([0x90]), encLen(2 + granted.length), id, Buffer.from(granted)]));
        break;
      }
      case 3: { // PUBLISH (QoS 0 relayé tel quel)
        const tl = body.readUInt16BE(0); const topic = body.subarray(2, 2 + tl).toString();
        stats.publishes++;
        const qos = (flags >> 1) & 3;
        let out = whole;
        if (qos > 0) { // re-encoder en QoS 0
          const payload = body.subarray(2 + tl + 2);
          const nb = Buffer.concat([body.subarray(0, 2 + tl), payload]);
          out = Buffer.concat([Buffer.from([0x30]), encLen(nb.length), nb]);
        }
        for (const c of subs.get(topic) || []) { c.ws.send(Buffer.from(out)); stats.delivered++; }
        break;
      }
      case 12: client.ws.send(Buffer.from([0xd0, 0])); break; // PINGREQ
      case 14: client.ws.close(); break; // DISCONNECT
      default: break;
    }
  }

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const p = server.address().port;
      if (log) console.log('broker MQTT/WS sur ws://127.0.0.1:' + p);
      resolve({
        port: p,
        url: 'ws://127.0.0.1:' + p,
        stats,
        clientCount: () => clients.size,
        /** Coupe toutes les connexions (simulation de panne). */
        dropAll() { for (const c of [...clients]) c.ws.close(); },
        close() {
          for (const c of [...clients]) c.ws.close();
          return new Promise((r) => server.close(() => r()));
        },
      });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  startBroker(Number(process.argv[2]) || 1883, { log: true });
}
