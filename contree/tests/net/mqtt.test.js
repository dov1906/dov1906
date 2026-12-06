import test from 'node:test';
import assert from 'node:assert/strict';
import { startBroker } from '../../tools/broker.js';
import { MqttRelay, PacketReader, publishPacket } from '../../js/net/mqtt.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('délai dépassé'); await wait(20); }
}

test('lecteur de paquets : paquets coupés et collés', () => {
  const p1 = publishPacket('a/b', new Uint8Array(300).fill(7));
  const p2 = publishPacket('c', new Uint8Array([1, 2, 3]));
  const all = new Uint8Array([...p1, ...p2]);
  const r = new PacketReader();
  const out = [...r.push(all.subarray(0, 5)), ...r.push(all.subarray(5, 200)), ...r.push(all.subarray(200))];
  assert.equal(out.length, 2);
  assert.equal(out[0].type, 3);
  assert.equal(out[1].body.length, 2 + 1 + 3);
});

test('publication / abonnement et reconnexion après panne du broker', async () => {
  const broker = await startBroker(0);
  const a = new MqttRelay(broker.url), b = new MqttRelay(broker.url);
  const got = [];
  b.on('data', (d) => got.push([...d]));
  a.subscribe('t1'); b.subscribe('t1');
  a.connect(); b.connect();
  await until(() => a.ready && b.ready);
  await wait(50);
  a.publish('t1', new Uint8Array([9, 8, 7]));
  await until(() => got.length === 1);
  assert.deepEqual(got[0], [9, 8, 7]);
  broker.dropAll();
  await until(() => !a.ready && !b.ready);
  await until(() => a.ready && b.ready, 8000);
  await wait(100);
  a.publish('t1', new Uint8Array([1]));
  await until(() => got.length === 2);
  a.close(); b.close();
  await broker.close();
});
