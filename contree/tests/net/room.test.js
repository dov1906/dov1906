// Partie complète à 4 humains (hôte + 3 clients) par le chemin « relais », avec incidents :
// un client qui tombe puis revient, l'hôte qui « recharge sa page » (recréé depuis sa sauvegarde).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startBroker } from '../../tools/broker.js';
import { createRoom, joinRoom, savedHostRoom, newRoomCode } from '../../js/net/room.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000, what = 'condition') {
  if (process.env.NETDEBUG) console.log('[attente]', what);
  const t0 = Date.now();
  while (!(await fn())) {
    if (Date.now() - t0 > ms) throw new Error('délai dépassé : ' + what);
    await wait(25);
  }
}

const TIMING = { helloMs: 300, heartbeatMs: 400, presenceTimeoutMs: 1500, hostTimeoutMs: 2500, actRetryMs: 400, actMaxTries: 50 };
const PACE = { bid: 5, play: 5, trickPause: 5, dealPause: 5 };
const FORBIDDEN = ['hands', 'initialHands', 'rng', 'pile'];

function checkView(view, expectedSeat, label) {
  const json = JSON.stringify(view);
  for (const k of FORBIDDEN) assert.ok(!json.includes(`"${k}"`), `${label} : la vue contient « ${k} »`);
  assert.equal(view.seat, expectedSeat, `${label} : vue du siège ${view.seat} au lieu de ${expectedSeat}`);
  if (expectedSeat >= 0) assert.equal(view.hand.length, view.counts[expectedSeat], `${label} : taille de main`);
  else assert.equal(view.hand.length, 0);
}

// Choix aléatoire « raisonnable » parmi les actions légales.
function choose(view) {
  const legal = view.legal;
  if (!legal.length) return null;
  if (view.phase === 'bidding') {
    if (Math.random() < 0.75) return legal.find((a) => a.type === 'pass');
    const bids = legal.filter((a) => a.type === 'bid' && a.value <= 120);
    return bids.length ? bids[Math.floor(Math.random() * bids.length)] : legal[0];
  }
  return legal[Math.floor(Math.random() * legal.length)];
}

/** Fait jouer automatiquement une connexion (client ou hôte). */
function autoplay(conn, label, getSeat, stats) {
  let busy = false;
  let again = false;
  let lastActed = -1;
  const drive = async () => {
    if (busy) { again = true; return; }
    busy = true;
    try {
      do {
        again = false;
        await wait(1);
        const v = conn.current();
        if (!v || v.version === lastActed) continue;
        if (v.phase === 'handEnd' && v.awaitingReady.includes(v.seat)) {
          lastActed = v.version;
          await conn.ready();
        } else if (v.legal.length) {
          const a = choose(v);
          lastActed = v.version;
          if (a) await conn.act(a);
        }
      } while (again);
    } finally {
      busy = false;
    }
  };
  const off = conn.on('view', (view) => {
    stats.views = (stats.views || 0) + 1;
    checkView(view, getSeat() ?? -1, label);
    drive();
  });
  // Filet de sécurité : relance périodique (une vue perdue ne doit pas bloquer le test).
  const iv = setInterval(() => { lastActed = -1; drive(); }, 1500);
  return () => { off(); clearInterval(iv); };
}

test('salon complet par relais : partie, déconnexion, retour, rechargement de l\'hôte', { timeout: 180000 }, async () => {
  const broker = await startBroker(0);
  const relays = [{ type: 'mqtt', url: broker.url }];
  const storage = new Map();
  const store = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) };
  const ai = { decide: async (view) => choose(view) };
  const code = newRoomCode();

  const hostOpts = { code, playerId: 'host-id', name: 'Hôte', config: { target: 600 }, botLevel: 'debutant', ai, hostOptions: { pace: PACE, autoNextMs: 0 }, relays, storage: store, timing: TIMING, webrtc: false };
  let room = await createRoom(hostOpts);
  assert.equal(room.code, code);

  const clients = [];
  for (let i = 1; i <= 3; i++) {
    const c = await joinRoom(code, { playerId: 'p' + i, name: 'Joueur ' + i, relays, timing: TIMING, webrtc: false });
    clients.push(c);
  }
  await until(() => room.lobby.players.filter((p) => p.connected).length === 4, 10000, 'tous dans le salon');
  for (const c of clients) await until(() => c.lobby && c.lobby.players.length === 4, 5000, 'lobby client');

  // Chacun choisit un siège.
  clients.forEach((c, i) => c.sit(i + 1));
  await until(() => room.lobby.seats.every((s) => s.kind === 'human'), 5000, 'sièges pris');
  for (const c of clients) await until(() => c.seat !== null, 5000, 'siège vu par le client');
  assert.deepEqual(clients.map((c) => c.seat), [1, 2, 3]);

  const stats = { host: {}, c: [{}, {}, {}] };
  const unsub = [];
  unsub.push(autoplay(room.connection, 'hôte', () => room.hostSeat(), stats.host));
  clients.forEach((c, i) => unsub.push(autoplay(c, 'client ' + (i + 1), () => c.seat, stats.c[i])));

  room.start();
  await until(() => room.table && room.table.state.handNo >= 1 && room.table.state.phase !== 'bidding' || (room.table?.state.history.length ?? 0) > 0, 20000, 'partie lancée');

  // 1) Le client 2 tombe après la première donne : les bots jouent pour lui, puis il revient.
  await until(() => room.table.state.history.length >= 1, 60000, 'première donne terminée');
  clients[1].close();
  await until(() => room.table.players[2].connected === false, 8000, 'déconnexion détectée');
  const actionsBefore = room.table.seq;
  await until(() => room.table.seq > actionsBefore + 8, 20000, 'la partie continue sans lui');
  const back = await joinRoom(code, { playerId: 'p2', name: 'Joueur 2', relays, timing: TIMING, webrtc: false });
  clients[1] = back;
  stats.c[1] = {};
  unsub.push(autoplay(back, 'client 2 (retour)', () => back.seat, stats.c[1]));
  await until(() => room.table.players[2].connected === true, 8000, 'retour détecté');
  await until(() => back.seat === 2 && back.view, 8000, 'siège repris');

  // 2) L'hôte « recharge la page » : on le ferme puis on le recrée depuis sa sauvegarde.
  await until(() => room.table.state.history.length >= 2, 90000, 'deuxième donne terminée');
  const saved = savedHostRoom(code, store);
  assert.ok(saved && saved.started && saved.table, 'sauvegarde de l\'hôte');
  const versionBefore = room.table.version;
  unsub[0]();
  room.close();
  await wait(1200);
  for (const c of clients) assert.notEqual(c.statusState, 'offline');
  room = await createRoom(hostOpts);
  assert.ok(room.resumed, 'reprise depuis la sauvegarde');
  assert.ok(room.table.version >= versionBefore);
  unsub[0] = autoplay(room.connection, 'hôte (repris)', () => room.hostSeat(), stats.host);
  room.connection.push();

  // 3) Fin de partie.
  await until(() => room.table.state.phase === 'gameEnd' || room.table.state.winner !== null, 150000, 'fin de partie');
  for (const c of clients) await until(() => c.view && (c.view.winner !== null), 10000, 'fin vue par les clients');

  for (const [i, s] of stats.c.entries()) assert.ok(s.views > 5, `client ${i + 1} a reçu des vues`);
  assert.ok(broker.stats.publishes > 50);

  unsub.forEach((u) => u && u());
  for (const c of clients) c.close();
  room.close({ forget: true });
  assert.equal(savedHostRoom(code, store), null);
  await wait(400);
  await broker.close();
});

test('actions dédoublonnées et exclusion', { timeout: 30000 }, async () => {
  const broker = await startBroker(0);
  const relays = [{ type: 'mqtt', url: broker.url }];
  const ai = { decide: async (view) => choose(view) };
  const store = { m: new Map(), getItem(k) { return this.m.get(k) ?? null; }, setItem(k, v) { this.m.set(k, v); }, removeItem(k) { this.m.delete(k); } };
  const room = await createRoom({ playerId: 'h', name: 'H', ai, hostOptions: { pace: { bid: 100000, play: 100000, trickPause: 1, dealPause: 1 } }, relays, storage: store, timing: TIMING, webrtc: false });
  const c = await joinRoom(room.code, { playerId: 'x', name: 'X', relays, timing: TIMING, webrtc: false });
  await until(() => c.lobby, 5000, 'lobby');
  c.sit(1);
  await until(() => c.seat === 1, 5000, 'assis');
  room.start();
  await until(() => c.view, 5000, 'vue');
  // On force le tour du client : le donneur est aléatoire, on joue jusqu'à son tour avec l'hôte.
  await until(async () => {
    const v = room.table.viewFor(room.table.state.bidding.turn);
    if (room.table.state.bidding.turn === 1) return true;
    room.table.act(room.table.state.bidding.turn, { type: 'pass' });
    return false;
  }, 5000, 'tour du client');
  const seqBefore = room.table.seq;
  // Même action envoyée deux fois avec le même identifiant : appliquée une seule fois.
  c.bus.send('H', 'act', { aid: 'same', action: { type: 'bid', value: 80, suit: 0 } });
  c.bus.send('H', 'act', { aid: 'same', action: { type: 'bid', value: 80, suit: 0 } });
  await wait(500);
  assert.equal(room.table.seq, seqBefore + 1);
  // Un client ne peut pas jouer à la place d'un autre siège.
  const ok = await c.act({ type: 'pass' });
  assert.equal(ok, false, 'pas son tour');

  let kicked = false;
  c.on('error', (e) => { if (e.kicked) kicked = true; });
  room.kick('x');
  await until(() => kicked, 5000, 'exclusion reçue');
  assert.equal(room.lobby.seats[1].kind, 'bot');
  room.close({ forget: true });
  await wait(400);
  await broker.close();
});
