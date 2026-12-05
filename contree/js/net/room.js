// Salons en ligne : hôte faisant autorité (RoomHost) et joueurs distants (RoomClient).
// L'hôte fait tourner TableHost et n'envoie à chaque joueur que SA vue (jamais les mains des autres).
import { Emitter } from '../host/connection.js';
import { TableHost } from '../host/table.js';
import { RoomBus } from './bus.js';
import { randomCode, randomId, normalizeCode, isValidCode } from './crypto.js';

export { normalizeCode, isValidCode };

const HOST = 'H';
const BOT_NAMES = ['Marcel', 'Josette', 'Gaston', 'Simone', 'Lucien', 'Paulette'];
const DEFAULT_TIMING = {
  helloMs: 2000,         // client : « bonjour » répété tant que l'hôte n'a pas répondu
  heartbeatMs: 5000,     // battements de cœur dans les deux sens
  presenceTimeoutMs: 15000, // hôte : joueur considéré déconnecté après ce silence
  hostTimeoutMs: 12000,  // client : hôte considéré absent après ce silence
  actRetryMs: 1500,
  actMaxTries: 60,
};

/* ------------------------------------------------------------------ */
/* Stockage                                                             */
/* ------------------------------------------------------------------ */

const memStore = new Map();
const memoryStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => memStore.set(k, String(v)),
  removeItem: (k) => memStore.delete(k),
};

function defaultStorage() {
  try {
    if (globalThis.localStorage) {
      globalThis.localStorage.getItem('x');
      return globalThis.localStorage;
    }
  } catch { /* navigation privée stricte */ }
  return memoryStorage;
}

const roomKey = (code) => 'contree.room.' + code;

export function newRoomCode() { return randomCode(6); }

export function roomLink(code) {
  const loc = globalThis.location;
  if (!loc) return '#join=' + code;
  return loc.origin + loc.pathname + '#join=' + code;
}

/** Instantané d'un salon dont ce navigateur était l'hôte (ou null). */
export function savedHostRoom(code, storage = defaultStorage()) {
  try {
    const raw = storage.getItem(roomKey(normalizeCode(code)));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function forgetHostRoom(code, storage = defaultStorage()) {
  try { storage.removeItem(roomKey(normalizeCode(code))); } catch { /* */ }
}

/* ------------------------------------------------------------------ */
/* Hôte                                                                 */
/* ------------------------------------------------------------------ */

export async function createRoom(opts) {
  const room = new RoomHost(opts);
  await room.init();
  return room;
}

export class RoomHost extends Emitter {
  constructor({ code, playerId, name, config = {}, botLevel, ai, hostOptions = {}, relays, webrtc, storage, timing }) {
    super();
    this.isHost = true;
    this.code = normalizeCode(code || newRoomCode());
    this.link = roomLink(this.code);
    this.playerId = playerId;
    this.name = name || 'Hôte';
    this.ai = ai;
    this.hostOptions = hostOptions;
    this.storage = storage || defaultStorage();
    this.timing = { ...DEFAULT_TIMING, ...(timing || {}) };
    this.relays = relays;
    this.webrtc = webrtc;
    this.config = { target: 1000, botLevel: botLevel || 'expert', turnTimeMs: 0, ...config };
    if (botLevel) this.config.botLevel = botLevel;
    this.seats = [
      { kind: 'human', playerId, name: this.name },
      { kind: 'empty' }, { kind: 'empty' }, { kind: 'empty' },
    ];
    this.peers = new Map();   // playerId -> { playerId, name, lastSeen, connected, aids, lastReact }
    this.kicked = new Set();
    this.lobbyVersion = 1;
    this.started = false;
    this.table = null;
    this.epoch = Date.now();
    this.timers = [];
    this.flushQueued = false;
    this.connection = new HostConnection(this);

    const saved = code ? savedHostRoom(this.code, this.storage) : null;
    if (saved && saved.hostPlayerId === playerId) this.restore(saved);
  }

  restore(saved) {
    this.resumed = true;
    this.config = { ...this.config, ...saved.config };
    this.seats = saved.seats;
    this.lobbyVersion = (saved.lobbyVersion || 1) + 1;
    for (const p of saved.players || []) {
      if (p.playerId !== this.playerId) {
        // Délai de grâce : on suppose les joueurs présents ; sans nouvelles d'eux, ils seront
        // marqués absents après presenceTimeoutMs (et les bots joueront pour eux).
        this.peers.set(p.playerId, { playerId: p.playerId, name: p.name, lastSeen: Date.now(), connected: true, aids: new Map() });
      }
    }
    if (saved.started && saved.table) {
      this.started = true;
      this.table = new TableHost({ ai: this.ai, options: this.tableOptions(), snapshot: saved.table });
      this.table.players.forEach((p) => {
        if (p.kind === 'human') p.connected = p.id === this.playerId || this.peers.has(p.id);
      });
      this.attachTable();
    }
  }

  tableOptions() {
    return {
      autoNextMs: 15000,
      ...this.hostOptions,
      turnTimeMs: this.config.turnTimeMs || 0,
      persist: () => this.save(),
    };
  }

  async init() {
    this.bus = new RoomBus({ code: this.code, self: HOST, relays: this.relays, webrtc: this.webrtc, epoch: this.epoch });
    this.bus.acceptPeer = (peer) => this.peers.has(peer) && !this.kicked.has(peer);
    this.bus.on('message', (env, via) => this.onMessage(env, via));
    this.bus.on('link', ({ peer }) => { this.emitStatus(); this.touchLobbyIfPeer(peer); });
    this.bus.on('relays', () => this.emitStatus());
    await this.bus.start();
    this.timers.push(setInterval(() => this.heartbeat(), this.timing.heartbeatMs));
    this.timers.push(setInterval(() => this.checkPresence(), 1000));
    this.save();
    if (this.table) this.table.start();
    queueMicrotask(() => { this.broadcastLobby(); this.emitStatus(); });
  }

  /* -------- état du salon -------- */

  get lobby() {
    const players = [{ playerId: this.playerId, name: this.name, seat: this.seatOf(this.playerId), connected: true, direct: true, host: true }];
    for (const p of this.peers.values()) {
      players.push({ playerId: p.playerId, name: p.name, seat: this.seatOf(p.playerId), connected: p.connected, direct: this.bus?.isDirect(p.playerId) || false });
    }
    return {
      code: this.code,
      hostId: this.playerId,
      config: { target: this.config.target, botLevel: this.config.botLevel, turnTimeMs: this.config.turnTimeMs },
      seats: this.seats.map((s) => {
        if (s.kind === 'human') {
          const connected = s.playerId === this.playerId || !!this.peers.get(s.playerId)?.connected;
          return { kind: 'human', playerId: s.playerId, name: this.nameOf(s.playerId) || s.name, connected };
        }
        if (s.kind === 'bot') return { kind: 'bot', playerId: null, name: s.name, connected: true, level: s.level };
        return { kind: 'empty', playerId: null, name: '', connected: false };
      }),
      players,
      started: this.started,
      version: this.lobbyVersion,
    };
  }

  nameOf(playerId) {
    if (playerId === this.playerId) return this.name;
    return this.peers.get(playerId)?.name;
  }

  seatOf(playerId) {
    const i = this.seats.findIndex((s) => s.kind === 'human' && s.playerId === playerId);
    return i < 0 ? null : i;
  }

  hostSeat() { return this.seatOf(this.playerId); }

  lobbyChanged() {
    this.lobbyVersion += 1;
    this.save();
    this.broadcastLobby();
    this.emitStatus();
  }

  touchLobbyIfPeer(peer) { if (this.peers.has(peer)) this.lobbyChanged(); }

  broadcastLobby() {
    const lobby = this.lobby;
    this.emit('lobby', lobby);
    this.connection.emit('lobby', lobby);
    if (!this.bus) return;
    this.bus.send('*', 'lobby', { lobby }, { relayOnly: true });
    for (const p of this.peers.values()) {
      if (p.connected && this.bus.isDirect(p.playerId)) this.bus.send(p.playerId, 'lobby', { lobby });
    }
  }

  emitStatus() {
    const st = {
      state: this.bus && this.bus.relayCount > 0 ? 'online' : 'connecting',
      relays: this.bus ? this.bus.relayCount : 0,
      direct: true,
      peers: [...this.peers.values()].map((p) => ({ playerId: p.playerId, name: p.name, connected: p.connected, direct: this.bus?.isDirect(p.playerId) || false })),
    };
    this.lastStatus = st;
    this.emit('status', st);
    this.connection.emit('status', st);
  }

  setConfig(patch) {
    this.config = { ...this.config, ...patch };
    if (this.table) {
      this.table.options.turnTimeMs = this.config.turnTimeMs || 0;
      if (patch.botLevel) this.table.players.forEach((p) => { if (p.kind === 'bot') p.level = patch.botLevel; });
    }
    for (const s of this.seats) if (s.kind === 'bot' && patch.botLevel) s.level = patch.botLevel;
    this.lobbyChanged();
  }

  botSeat(seat) {
    const used = new Set(this.seats.filter((s) => s.kind === 'bot').map((s) => s.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) || 'Ordi ' + (seat + 1);
    return { kind: 'bot', name, level: this.config.botLevel };
  }

  /** Place un joueur (playerId), un bot ('bot') ou vide (null) sur un siège. */
  assignSeat(seat, who) {
    if (seat < 0 || seat > 3) return false;
    if (who === 'bot') {
      this.setSeat(seat, this.botSeat(seat));
    } else if (who === null || who === undefined) {
      this.setSeat(seat, this.started ? this.botSeat(seat) : { kind: 'empty' });
    } else {
      if (who !== this.playerId && !this.peers.has(who)) return false;
      const from = this.seatOf(who);
      if (from === seat) return true;
      const target = this.seats[seat];
      // Échange : l'occupant humain du siège cible prend l'ancien siège du joueur déplacé.
      if (from !== null) {
        if (target.kind === 'human') this.setSeat(from, target, false);
        else this.setSeat(from, this.started ? this.botSeat(from) : { kind: 'empty' }, false);
      }
      this.setSeat(seat, { kind: 'human', playerId: who, name: this.nameOf(who) }, false);
    }
    this.lobbyChanged();
    if (this.table) this.flushViews(true);
    return true;
  }

  setSeat(seat, entry, notify = true) {
    this.seats[seat] = entry;
    if (this.table) {
      if (entry.kind === 'human') {
        const connected = entry.playerId === this.playerId || !!this.peers.get(entry.playerId)?.connected;
        this.table.setPlayer(seat, { id: entry.playerId, name: this.nameOf(entry.playerId) || entry.name, kind: 'human', connected, level: undefined });
      } else {
        const b = entry.kind === 'bot' ? entry : this.botSeat(seat);
        this.seats[seat] = b;
        this.table.setPlayer(seat, { id: 'bot' + seat, name: b.name, kind: 'bot', level: b.level, connected: true });
      }
    }
    if (notify) this.lobbyChanged();
  }

  start() {
    if (this.started) return this.table;
    for (let s = 0; s < 4; s++) if (this.seats[s].kind === 'empty') this.seats[s] = this.botSeat(s);
    const players = this.seats.map((s, i) => (s.kind === 'human'
      ? { id: s.playerId, name: this.nameOf(s.playerId) || s.name, kind: 'human', connected: s.playerId === this.playerId || !!this.peers.get(s.playerId)?.connected }
      : { id: 'bot' + i, name: s.name, kind: 'bot', level: s.level || this.config.botLevel, connected: true }));
    this.table = new TableHost({ config: { target: this.config.target }, players, ai: this.ai, options: this.tableOptions() });
    this.started = true;
    this.attachTable();
    this.lobbyChanged();
    this.table.start();
    this.flushViews(true);
    return this.table;
  }

  attachTable() {
    this.table.subscribe(() => this.queueFlush());
  }

  queueFlush() {
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => { this.flushQueued = false; this.flushViews(false); });
  }

  /** Envoie à chaque joueur connecté sa propre vue. */
  flushViews(force) {
    if (!this.table) return;
    this.connection.push();
    for (const p of this.peers.values()) {
      if (!p.connected) continue;
      if (!force && p.sentVersion === this.table.version) continue;
      this.sendView(p);
    }
  }

  sendView(p, opts) {
    if (!this.table || !this.bus) return;
    const seat = this.seatOf(p.playerId);
    p.sentVersion = this.table.version;
    this.bus.send(p.playerId, 'view', { view: this.table.viewFor(seat === null ? -1 : seat) }, opts);
  }

  sendState(p, opts) {
    this.bus.send(p.playerId, 'lobby', { lobby: this.lobby }, opts);
    if (this.table) this.sendView(p, opts);
  }

  /* -------- messages -------- */

  onMessage(env, via) {
    const id = env.f;
    if (this.kicked.has(id)) {
      this.bus.send(id, 'kick', {}, { relayOnly: true });
      return;
    }
    const p = env.p || {};
    let peer = this.peers.get(id);
    const isNew = !peer;
    if (!peer) {
      if (!(env.y === 'hello' || env.y === 'hb') || id === this.playerId) return;
      peer = { playerId: id, name: cleanName(p.name), lastSeen: 0, connected: false, aids: new Map() };
      this.peers.set(id, peer);
    }
    peer.lastSeen = Date.now();
    peer.via = via;
    if (p.name && cleanName(p.name) !== peer.name) {
      peer.name = cleanName(p.name);
      const seat = this.seatOf(id);
      if (seat !== null) this.seats[seat].name = peer.name;
      if (seat !== null && this.table) this.table.setPlayer(seat, { name: peer.name });
      this.lobbyChanged();
    }
    let sent = false;
    if (!peer.connected) {
      peer.connected = true;
      const seat = this.seatOf(id);
      if (seat !== null && this.table) this.table.setPlayer(seat, { connected: true });
      this.lobbyChanged();
      this.sendState(peer);
      sent = true;
    } else if (isNew) {
      this.lobbyChanged();
    }

    switch (env.y) {
      case 'hello':
        if (!sent) this.sendState(peer);
        break;
      case 'hb':
        if ((p.lv || 0) < this.lobbyVersion || (this.table && (p.v || 0) < this.table.version)) this.sendState(peer);
        break;
      case 'sync':
        this.sendState(peer, { relayOnly: !!p.relay });
        break;
      case 'sit': {
        const seat = Number(p.seat);
        const target = this.seats[seat];
        if (target && (target.kind === 'empty' || target.kind === 'bot')) this.assignSeat(seat, id);
        else if (p.seat === null) {
          const cur = this.seatOf(id);
          if (cur !== null) this.assignSeat(cur, null);
        }
        this.sendState(peer);
        break;
      }
      case 'act': {
        const aid = String(p.aid || '');
        if (peer.aids.has(aid)) {
          this.bus.send(id, 'ack', { aid, ok: peer.aids.get(aid) });
          break;
        }
        const seat = this.seatOf(id);
        const ok = !!(this.table && seat !== null && this.table.act(seat, p.action));
        peer.aids.set(aid, ok);
        if (peer.aids.size > 200) peer.aids.delete(peer.aids.keys().next().value);
        this.bus.send(id, 'ack', { aid, ok, v: this.table?.version });
        if (!ok && this.table) this.sendView(peer);
        break;
      }
      case 'react': {
        const now = Date.now();
        if (now - (peer.lastReact || 0) < 800) break;
        peer.lastReact = now;
        const seat = this.seatOf(id);
        if (seat !== null) this.broadcastReaction(seat, String(p.emoji || '').slice(0, 8));
        break;
      }
      case 'bye':
        this.markGone(peer);
        break;
      default:
        break;
    }
  }

  broadcastReaction(seat, emoji) {
    this.connection.emit('reaction', { seat, emoji });
    for (const p of this.peers.values()) if (p.connected) this.bus.send(p.playerId, 'react', { seat, emoji });
  }

  markGone(peer) {
    if (!peer.connected) return;
    peer.connected = false;
    peer.sentVersion = -1;
    const seat = this.seatOf(peer.playerId);
    if (seat !== null && this.table) this.table.setPlayer(seat, { connected: false });
    this.bus.dropLink(peer.playerId);
    this.lobbyChanged();
  }

  heartbeat() {
    const payload = { v: this.table ? this.table.version : 0, lv: this.lobbyVersion, t: Date.now() };
    this.bus.send('*', 'hb', payload, { relayOnly: true });
    for (const p of this.peers.values()) {
      if (p.connected && this.bus.isDirect(p.playerId)) this.bus.send(p.playerId, 'hb', payload);
    }
    this.emitStatus();
  }

  checkPresence() {
    const now = Date.now();
    // Page de l'hôte suspendue (écran verrouillé, onglet en arrière-plan) : pendant ce temps nous
    // n'avons rien pu recevoir. On redonne un délai de grâce au lieu de déclarer tout le monde absent.
    if (this.lastTick && now - this.lastTick > 4000) {
      for (const p of this.peers.values()) if (p.connected) p.lastSeen = now;
      this.bus.pool?.nudge();
      this.heartbeat();
    }
    this.lastTick = now;
    for (const p of this.peers.values()) {
      if (p.connected && now - p.lastSeen > this.timing.presenceTimeoutMs) this.markGone(p);
    }
  }

  kick(playerId) {
    if (playerId === this.playerId) return;
    this.kicked.add(playerId);
    this.bus.send(playerId, 'kick', {}, { relayOnly: true });
    const seat = this.seatOf(playerId);
    if (seat !== null) this.setSeat(seat, this.started ? this.botSeat(seat) : { kind: 'empty' }, false);
    this.peers.delete(playerId);
    this.bus.dropLink(playerId);
    this.lobbyChanged();
  }

  save() {
    try {
      const data = {
        v: 1,
        code: this.code,
        hostPlayerId: this.playerId,
        hostName: this.name,
        config: this.config,
        seats: this.seats,
        players: [...this.peers.values()].map((p) => ({ playerId: p.playerId, name: p.name })),
        lobbyVersion: this.lobbyVersion,
        started: this.started,
        table: this.table ? this.table.snapshot() : null,
        savedAt: Date.now(),
      };
      this.storage.setItem(roomKey(this.code), JSON.stringify(data));
    } catch (e) { console.warn('sauvegarde du salon impossible', e); }
  }

  /** Ferme le salon. forget : efface aussi la sauvegarde (partie terminée). */
  close({ forget = false } = {}) {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    if (this.table) this.table.destroy();
    if (forget) forgetHostRoom(this.code, this.storage);
    this.bus?.close();
    this.closed = true;
  }
}

function cleanName(n) {
  return String(n || 'Joueur').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20) || 'Joueur';
}

/** Connexion de l'hôte à sa propre table (même interface que LocalConnection). */
class HostConnection extends Emitter {
  on(type, fn) {
    const off = super.on(type, fn);
    queueMicrotask(() => {
      if (type === 'lobby') fn(this.room.lobby);
      else if (type === 'view' && this.room.table) fn(this.current());
      else if (type === 'status' && this.room.lastStatus) fn(this.room.lastStatus);
    });
    return off;
  }
  constructor(room) {
    super();
    this.room = room;
    this.isHost = true;
    this.local = true;
    this.lastVersion = -1;
  }
  get seat() { return this.room.hostSeat(); }
  get lobby() { return this.room.lobby; }
  push() {
    if (!this.room.table) return;
    const s = this.seat;
    this.emit('view', this.room.table.viewFor(s === null ? -1 : s));
  }
  current() {
    if (!this.room.table) return null;
    const s = this.seat;
    return this.room.table.viewFor(s === null ? -1 : s);
  }
  act(action) {
    const s = this.seat;
    return !!(this.room.table && s !== null && this.room.table.act(s, action));
  }
  ready() { return this.act({ type: 'ready' }); }
  react(emoji) { const s = this.seat; if (s !== null) this.room.broadcastReaction(s, emoji); }
  restart() { this.room.table?.restart(); }
  sit(seat) { return this.room.assignSeat(seat, this.room.playerId); }
  close() { this.room.close(); }
}

/* ------------------------------------------------------------------ */
/* Joueur distant                                                       */
/* ------------------------------------------------------------------ */

export async function joinRoom(code, opts) {
  const c = new RoomClient(code, opts);
  await c.init();
  return c;
}

export class RoomClient extends Emitter {
  constructor(code, { playerId, name, relays, webrtc, timing } = {}) {
    super();
    this.isHost = false;
    this.local = false;
    this.code = normalizeCode(code);
    this.link = roomLink(this.code);
    this.playerId = playerId;
    this.name = cleanName(name);
    this.relays = relays;
    this.webrtc = webrtc;
    this.timing = { ...DEFAULT_TIMING, ...(timing || {}) };
    this.lobby = null;
    this.view = null;
    this.version = -1;
    this.lv = 0;
    this.hostEpoch = 0;
    this.lastHostRx = 0;
    this.everConnected = false;
    this.pending = new Map();
    this.timers = [];
    this.statusState = null;
    this.rtcAttempts = 0;
    this.rtcTimer = null;
    this.closed = false;
  }

  on(type, fn) {
    const off = super.on(type, fn);
    queueMicrotask(() => {
      if (type === 'lobby' && this.lobby) fn(this.lobby);
      else if (type === 'view' && this.view) fn(this.view);
      else if (type === 'status' && this.statusState) fn(this.lastStatusPayload);
    });
    return off;
  }

  get seat() {
    if (!this.lobby) return null;
    const i = this.lobby.seats.findIndex((s) => s.kind === 'human' && s.playerId === this.playerId);
    return i < 0 ? null : i;
  }

  async init() {
    this.bus = new RoomBus({ code: this.code, self: this.playerId, relays: this.relays, webrtc: this.webrtc });
    this.bus.on('message', (env) => this.onMessage(env));
    this.bus.on('link', ({ peer, open }) => {
      if (peer !== HOST) return;
      if (open) { this.rtcAttempts = 0; this.send('hb', this.hbPayload()); }
      else this.scheduleRtc();
      this.updateStatus(true);
    });
    this.bus.on('relays', () => {
      this.updateStatus(true);
      if (!this.everConnected) this.hello();
    });
    await this.bus.start();
    this.emitStatus('connecting');
    this.hello();
    this.timers.push(setInterval(() => this.tick(), 1000));
  }

  hbPayload() { return { v: this.version, lv: this.lv, name: this.name }; }

  send(type, payload, opts) { return this.bus.send(HOST, type, payload, opts); }

  hello() {
    this.lastHello = Date.now();
    this.send('hello', { name: this.name, v: this.version, lv: this.lv }, { relayOnly: true });
  }

  tick() {
    const now = Date.now();
    if (this.lastTick && now - this.lastTick > 4000) {
      // Retour d'arrière-plan : reconnexion immédiate et demande d'état complet.
      this.bus.pool?.nudge();
      this.send('sync', { relay: true }, { relayOnly: true });
    }
    this.lastTick = now;
    const hostAway = !this.lastHostRx || now - this.lastHostRx > this.timing.hostTimeoutMs;
    if (hostAway && now - (this.lastHello || 0) >= this.timing.helloMs) this.hello();
    if (!hostAway && now - (this.lastHb || 0) >= this.timing.heartbeatMs) {
      this.lastHb = now;
      this.send('hb', this.hbPayload(), { relayOnly: !this.bus.isDirect(HOST) });
      // Le lien direct peut être ouvert mais muet (changement de réseau) : battement aussi par les relais.
      if (this.bus.isDirect(HOST)) this.bus.send(HOST, 'hb', this.hbPayload(), { relayOnly: true });
    }
    if (this.bus.isDirect(HOST)) {
      const link = this.bus.links.get(HOST);
      if (link && now - link.lastRx > this.timing.hostTimeoutMs) this.bus.dropLink(HOST);
    }
    this.updateStatus();
  }

  updateStatus(force) {
    const now = Date.now();
    let state;
    if (this.lastHostRx && now - this.lastHostRx <= this.timing.hostTimeoutMs) state = 'online';
    else state = this.everConnected ? 'reconnecting' : 'connecting';
    if (force || state !== this.statusState) this.emitStatus(state);
  }

  emitStatus(state) {
    this.statusState = state;
    this.lastStatusPayload = {
      state,
      direct: this.bus?.isDirect(HOST) || false,
      relays: this.bus?.relayCount || 0,
      detail: state === 'reconnecting' ? 'L\'hôte ne répond plus, reconnexion…' : '',
    };
    this.emit('status', this.lastStatusPayload);
  }

  onMessage(env) {
    if (env.f !== HOST) return; // seuls les messages de l'hôte comptent
    const e = env.e || 0;
    if (e < this.hostEpoch) return; // ancien onglet de l'hôte
    if (e > this.hostEpoch) {
      const had = this.hostEpoch;
      this.hostEpoch = e;
      if (had) {
        // L'hôte a redémarré : on accepte son nouvel état et on renégocie le lien direct.
        this.version = -1;
        this.lv = 0;
        this.bus.dropLink(HOST);
      }
    }
    this.lastHostRx = Date.now();
    if (!this.everConnected) {
      this.everConnected = true;
      this.scheduleRtc(300);
    }
    if (this.statusState !== 'online') this.updateStatus(true);
    const p = env.p || {};
    switch (env.y) {
      case 'lobby':
        if (p.lobby && (p.lobby.version || 0) >= this.lv) {
          this.lv = p.lobby.version || 0;
          this.lobby = p.lobby;
          this.emit('lobby', p.lobby);
        }
        break;
      case 'view':
        if (p.view && p.view.version > this.version) {
          this.version = p.view.version;
          this.view = p.view;
          this.emit('view', p.view);
        }
        break;
      case 'hb':
        if ((p.v || 0) > this.version || (p.lv || 0) > this.lv) {
          clearTimeout(this.syncTimer);
          this.syncTimer = setTimeout(() => {
            if ((p.v || 0) > this.version || (p.lv || 0) > this.lv) this.send('sync', { relay: true }, { relayOnly: true });
          }, 700);
        }
        break;
      case 'ack': {
        const pend = this.pending.get(p.aid);
        if (pend) {
          clearInterval(pend.timer);
          this.pending.delete(p.aid);
          pend.resolve(!!p.ok);
        }
        break;
      }
      case 'react':
        this.emit('reaction', { seat: p.seat, emoji: p.emoji });
        break;
      case 'kick':
        this.emit('error', { message: 'Vous avez été retiré de la table par l\'hôte.', kicked: true });
        this.close();
        break;
      default:
        break;
    }
  }

  scheduleRtc(delay) {
    if (this.closed || !this.bus.rtc) return;
    clearTimeout(this.rtcTimer);
    const d = delay ?? Math.min(120000, 8000 * 2 ** Math.min(this.rtcAttempts, 4));
    this.rtcTimer = setTimeout(() => {
      if (this.closed || this.bus.isDirect(HOST)) return;
      if (!this.lastHostRx || Date.now() - this.lastHostRx > this.timing.hostTimeoutMs) { this.scheduleRtc(); return; }
      this.rtcAttempts += 1;
      this.bus.connectDirect(HOST);
    }, d);
  }

  /** Jouer / enchérir. Réessaie jusqu'à l'accusé de réception de l'hôte. */
  act(action) {
    const aid = randomId(6);
    return new Promise((resolve) => {
      const pend = { tries: 0, resolve };
      const attempt = () => {
        pend.tries += 1;
        if (pend.tries > this.timing.actMaxTries || this.closed) {
          clearInterval(pend.timer);
          this.pending.delete(aid);
          resolve(false);
          return;
        }
        // Au-delà du premier essai, on passe aussi par les relais au cas où le lien direct serait muet.
        this.send('act', { aid, action }, { relayOnly: pend.tries > 2 });
      };
      this.pending.set(aid, pend);
      pend.timer = setInterval(attempt, this.timing.actRetryMs);
      attempt();
    });
  }

  ready() { return this.act({ type: 'ready' }); }
  sit(seat) { this.send('sit', { seat }); }
  react(emoji) { this.send('react', { emoji }); }
  restart() { /* réservé à l'hôte */ }
  current() { return this.view; }

  setName(name) {
    this.name = cleanName(name);
    this.send('hb', this.hbPayload());
  }

  close() {
    if (this.closed) return;
    this.send('bye', {}, { relayOnly: true });
    this.closed = true;
    for (const t of this.timers) clearInterval(t);
    clearTimeout(this.rtcTimer);
    clearTimeout(this.syncTimer);
    for (const pend of this.pending.values()) { clearInterval(pend.timer); pend.resolve(false); }
    this.pending.clear();
    // Laisser partir le « bye » avant de couper.
    setTimeout(() => this.bus.close(), 300);
  }
}
