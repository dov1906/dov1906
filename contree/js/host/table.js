// Hôte de table : fait tourner le moteur, les bots, le rythme de la partie.
// Utilisé tel quel en solo (tout est local) et par l'hôte d'une partie en ligne.
import { createGame, applyAction, currentActor, isLegal } from '../engine/game.js';
import { viewFor } from '../engine/view.js';
import { randomSeed } from '../engine/rng.js';

const EVENT_LOG = 60;

/**
 * players : [{ id, name, kind: 'human'|'bot', level }] indexé par siège (0 = Sud du créateur).
 * ai : { decide(view, level) => Promise<action> }
 * options : { pace: { bid, play, trickPause, dealPause }, autoNextMs, turnTimeMs, persist(snapshot) }
 */
export class TableHost {
  constructor({ config = {}, players, ai, options = {}, snapshot = null }) {
    this.ai = ai;
    this.options = {
      pace: { bid: 900, play: 750, trickPause: 1300, dealPause: 1900, ...(options.pace || {}) },
      autoNextMs: options.autoNextMs ?? 0,
      turnTimeMs: options.turnTimeMs ?? 0,
      persist: options.persist || null,
      fallbackLevel: options.fallbackLevel || 'confirme',
    };
    this.listeners = new Set();
    this.timer = null;
    this.turnTimer = null;
    this.thinking = 0;
    this.destroyed = false;
    this.paused = false;
    if (snapshot) {
      this.players = snapshot.players;
      this.state = snapshot.state;
      this.log = snapshot.log;
      this.seq = snapshot.seq;
      this.version = snapshot.version;
      this.ready = new Set(snapshot.ready || []);
      this.config = snapshot.config;
    } else {
      this.players = players.map((p) => ({ connected: p.kind === 'bot', ...p }));
      this.config = config;
      this.seq = 0;
      this.version = 0;
      this.log = [];
      this.ready = new Set();
      const { state, events } = createGame(config, randomSeed());
      this.state = state;
      this.pushEvents(events);
    }
    this.lastActionAt = Date.now();
    this.dealAt = Date.now();
  }

  /* ---------------- abonnements ---------------- */

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    this.version += 1;
    for (const fn of this.listeners) {
      try { fn(this.version); } catch (e) { console.error(e); }
    }
    this.save();
  }

  snapshot() {
    return {
      players: this.players, state: this.state, log: this.log, seq: this.seq,
      version: this.version, ready: [...this.ready], config: this.config,
    };
  }

  save() {
    if (this.options.persist) {
      try { this.options.persist(this.snapshot()); } catch (e) { console.warn('save', e); }
    }
  }

  pushEvents(events) {
    for (const e of events) {
      this.seq += 1;
      this.log.push({ id: this.seq, at: Date.now(), ...e });
      if (e.type === 'deal') this.dealAt = Date.now();
    }
    if (this.log.length > EVENT_LOG) this.log.splice(0, this.log.length - EVENT_LOG);
  }

  /** Vue complète envoyée à un siège (ou -1 pour un spectateur). */
  viewFor(seat) {
    const v = viewFor(this.state, seat);
    v.players = this.players.map((p) => ({ name: p.name, kind: p.kind, level: p.level, connected: p.connected, id: p.id }));
    v.events = this.log;
    v.version = this.version;
    v.ready = [...this.ready];
    v.awaitingReady = this.state.phase === 'handEnd'
      ? this.players.map((p, s) => (p.kind === 'human' && p.connected && !this.ready.has(s) ? s : -1)).filter((s) => s >= 0)
      : [];
    v.turnDeadline = this.turnDeadline || null;
    v.turnTotal = this.options.turnTimeMs || 0;
    return v;
  }

  /* ---------------- actions ---------------- */

  /** Action d'un joueur humain. Renvoie true si acceptée. */
  act(seat, action) {
    if (this.destroyed) return false;
    if (action?.type === 'ready') return this.markReady(seat);
    if (!isLegal(this.state, seat, action) || action.type === 'next') return false;
    this.apply(seat, action);
    return true;
  }

  apply(seat, action) {
    const { state, events } = applyAction(this.state, seat, action);
    this.state = state;
    this.pushEvents(events);
    this.lastActionAt = Date.now();
    if (state.phase === 'handEnd') this.ready = new Set();
    this.clearTurnTimer();
    this.emit();
    this.schedule();
  }

  markReady(seat) {
    if (this.state.phase !== 'handEnd') return false;
    this.ready.add(seat);
    this.emit();
    this.schedule();
    return true;
  }

  setPlayer(seat, patch) {
    this.players[seat] = { ...this.players[seat], ...patch };
    this.emit();
    this.schedule();
  }

  setPaused(p) {
    this.paused = p;
    if (p) { clearTimeout(this.timer); this.timer = null; this.clearTurnTimer(); }
    else this.schedule();
  }

  /** Nouvelle partie avec les mêmes joueurs. */
  restart() {
    clearTimeout(this.timer);
    const { state, events } = createGame(this.config, randomSeed(), (this.state.dealer + 1) & 3);
    this.state = state;
    this.log = [];
    this.pushEvents(events);
    this.ready = new Set();
    this.emit();
    this.schedule();
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.timer);
    this.clearTurnTimer();
    this.listeners.clear();
  }

  /* ---------------- rythme et bots ---------------- */

  start() { this.schedule(); }

  needsBot(seat) {
    const p = this.players[seat];
    return p.kind === 'bot' || !p.connected;
  }

  schedule() {
    if (this.destroyed || this.paused) return;
    clearTimeout(this.timer);
    this.timer = null;
    const st = this.state;
    if (st.phase === 'gameEnd') return;

    if (st.phase === 'handEnd') {
      const humans = this.players.map((p, s) => (p.kind === 'human' && p.connected ? s : -1)).filter((s) => s >= 0);
      const allReady = humans.every((s) => this.ready.has(s));
      if (allReady) {
        this.timer = setTimeout(() => this.next(), humans.length ? 250 : 2600);
      } else if (this.options.autoNextMs) {
        this.timer = setTimeout(() => this.next(), this.options.autoNextMs);
      }
      return;
    }

    const seat = currentActor(st);
    if (seat === null) return;
    if (this.needsBot(seat)) {
      const delay = this.botDelay();
      const version = this.version;
      this.timer = setTimeout(() => this.runBot(seat, version, this.players[seat].kind === 'bot' ? this.players[seat].level : this.options.fallbackLevel), delay);
    } else if (this.options.turnTimeMs) {
      this.startTurnTimer(seat);
    }
  }

  botDelay() {
    const st = this.state;
    const pace = this.options.pace;
    const sinceDeal = Date.now() - this.dealAt;
    let d;
    if (st.phase === 'bidding') {
      d = pace.bid * (0.8 + Math.random() * 0.5);
      if (sinceDeal < pace.dealPause) d += pace.dealPause - sinceDeal;
    } else {
      d = pace.play * (0.75 + Math.random() * 0.5);
      const p = st.play;
      if (p.trick.length === 0 && p.tricks.length > 0) d = Math.max(d, pace.trickPause);
      if (p.trick.length === 0 && p.tricks.length === 0) d = Math.max(d, pace.play * 1.3);
    }
    return Math.round(d);
  }

  async runBot(seat, version, level) {
    if (this.destroyed || this.version !== version || currentActor(this.state) !== seat) return;
    const started = Date.now();
    let action;
    try {
      action = await this.ai.decide(viewFor(this.state, seat), level);
    } catch (e) {
      console.warn('IA en échec, action de secours', e);
    }
    if (this.destroyed || this.version !== version || currentActor(this.state) !== seat) return;
    if (!action || !isLegal(this.state, seat, action)) {
      const v = viewFor(this.state, seat);
      action = v.legal.find((a) => a.type === 'pass') || v.legal.find((a) => a.belote !== false) || v.legal[0];
    }
    // Laisser le temps de « réfléchir » si l'IA a été très rapide (déjà inclus dans le délai).
    void started;
    this.apply(seat, action);
  }

  startTurnTimer(seat) {
    this.clearTurnTimer();
    const ms = this.options.turnTimeMs;
    this.turnDeadline = Date.now() + ms;
    const version = this.version;
    this.turnTimer = setTimeout(() => {
      this.turnDeadline = null;
      this.runBot(seat, version, this.options.fallbackLevel);
    }, ms);
  }

  clearTurnTimer() {
    clearTimeout(this.turnTimer);
    this.turnTimer = null;
    this.turnDeadline = null;
  }

  next() {
    if (this.state.phase !== 'handEnd') return;
    this.apply(-1, { type: 'next' });
  }
}
