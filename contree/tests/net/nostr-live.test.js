// Test en conditions réelles sur les relais Nostr publics (ignoré hors ligne ou si NO_NETWORK=1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RELAYS } from '../../js/net/relays.js';
import { RoomBus } from '../../js/net/bus.js';
import { createRoom, joinRoom, newRoomCode } from '../../js/net/room.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) return false; await wait(50); }
  return true;
}

const NOSTR = DEFAULT_RELAYS.filter((r) => r.type === 'nostr');

async function online() {
  if (process.env.NO_NETWORK) return false;
  try {
    const ws = new WebSocket(NOSTR[0].url);
    return await new Promise((res) => {
      const t = setTimeout(() => { res(false); try { ws.close(); } catch { /* */ } }, 6000);
      ws.onopen = () => { clearTimeout(t); ws.close(); res(true); };
      ws.onerror = () => { clearTimeout(t); res(false); };
    });
  } catch { return false; }
}

const isOnline = await online();

test('relais Nostr publics : messages chiffrés entre deux pairs', { skip: !isOnline && 'hors ligne', timeout: 60000 }, async () => {
  const code = newRoomCode();
  const a = new RoomBus({ code, self: 'alice', relays: NOSTR, webrtc: false });
  const b = new RoomBus({ code, self: 'bob', relays: NOSTR, webrtc: false });
  await Promise.all([a.start(), b.start()]);
  assert.ok(await until(() => a.relayCount >= 2 && b.relayCount >= 2, 15000), `relais connectés : ${a.relayCount}/${b.relayCount}`);
  await wait(800);
  const got = [];
  b.on('message', (env) => got.push(env));
  const t0 = Date.now();
  await a.send('bob', 'test', { carte: 'valet de pique', big: 'x'.repeat(4000) });
  assert.ok(await until(() => got.length > 0, 10000), 'message reçu');
  const latency = Date.now() - t0;
  console.log(`# latence Nostr : ${latency} ms, relais : ${a.relayCount}`);
  assert.equal(got[0].p.carte, 'valet de pique');
  // Dédoublonnage : le même message arrive par plusieurs relais mais n'est livré qu'une fois.
  await wait(1500);
  assert.equal(got.length, 1);
  a.close(); b.close();
});

test('salon complet sur relais Nostr publics : rejoindre, s\'asseoir, recevoir sa vue', { skip: !isOnline && 'hors ligne', timeout: 90000 }, async () => {
  const ai = { decide: async (v) => v.legal.find((x) => x.type === 'pass') || v.legal[0] };
  const store = { m: new Map(), getItem(k) { return this.m.get(k) ?? null; }, setItem(k, v) { this.m.set(k, v); }, removeItem(k) { this.m.delete(k); } };
  const room = await createRoom({ playerId: 'h-live', name: 'Hôte', ai, relays: NOSTR, storage: store, webrtc: false, hostOptions: { pace: { bid: 200, play: 200, trickPause: 200, dealPause: 200 } } });
  const c = await joinRoom(room.code, { playerId: 'c-live', name: 'Client', relays: NOSTR, webrtc: false });
  assert.ok(await until(() => !!c.lobby, 20000), 'lobby reçu par le client');
  c.sit(2);
  assert.ok(await until(() => c.seat === 2, 15000), 'client assis');
  room.start();
  assert.ok(await until(() => c.view && c.view.seat === 2 && c.view.hand.length === 8, 15000), 'vue reçue');
  c.close();
  room.close({ forget: true });
  await wait(500);
});

// Partie complète à 4 sur relais publics : vérifie que les limites de débit des relais tiennent.
// Lourd : seulement avec LIVE_FULL=1.
test('partie complète à 4 sur relais Nostr publics', { skip: (!isOnline || !process.env.LIVE_FULL) && 'LIVE_FULL non défini', timeout: 600000 }, async () => {
  const choose = (v) => {
    if (v.phase === 'bidding') return (!v.bidding.highest && v.legal.find((x) => x.type === 'bid' && x.value === 80)) || v.legal.find((x) => x.type === 'pass');
    return v.legal[Math.floor(Math.random() * v.legal.length)];
  };
  const ai = { decide: async (v) => choose(v) };
  const store = { m: new Map(), getItem(k) { return this.m.get(k) ?? null; }, setItem(k, v) { this.m.set(k, v); }, removeItem(k) { this.m.delete(k); } };
  const room = await createRoom({ playerId: 'h-full', name: 'Hôte', config: { target: 300 }, ai, relays: NOSTR, storage: store, webrtc: false, hostOptions: { pace: { bid: 300, play: 300, trickPause: 300, dealPause: 300 }, autoNextMs: 1000 } });
  const clients = [];
  for (let i = 1; i <= 3; i++) clients.push(await joinRoom(room.code, { playerId: 'c-full' + i, name: 'C' + i, relays: NOSTR, webrtc: false }));
  assert.ok(await until(() => clients.every((c) => c.lobby), 20000));
  clients.forEach((c, i) => c.sit(i + 1));
  assert.ok(await until(() => clients.every((c, i) => c.seat === i + 1), 20000));
  const acted = new Map();
  const drive = (conn) => {
    const v = conn.current();
    if (!v || acted.get(conn) === v.version) return;
    if (v.legal.length) { acted.set(conn, v.version); conn.act(choose(v)); }
    else if (v.phase === 'handEnd' && v.awaitingReady.includes(v.seat)) { acted.set(conn, v.version); conn.ready(); }
  };
  const all = [room.connection, ...clients];
  const iv = setInterval(() => all.forEach(drive), 200);
  room.start();
  const t0 = Date.now();
  const ok = await until(() => room.table.state.phase === 'gameEnd' || room.table.state.winner !== null, 540000);
  clearInterval(iv);
  console.log(`# partie Nostr : ${Math.round((Date.now() - t0) / 1000)} s, ${room.table.state.history.length} donnes, actions ${room.table.seq}`);
  assert.ok(ok, 'partie terminée');
  clients.forEach((c) => c.close());
  room.close({ forget: true });
  await wait(500);
});
