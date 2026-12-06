// Session de défi : la table (moteur + bots Experts), l'enregistrement de chaque décision du
// joueur, l'analyse de ces décisions par l'Expert et la donne rejouée par l'Expert à sa place.
// Tout est sauvegardé au fil de l'eau : un rechargement reprend là où on en était.
import { TableHost } from '../host/table.js';
import { LocalConnection } from '../host/connection.js';
import { isLegal } from '../engine/game.js';
import { seriesDeals, playDeal, handDiff, summarize, levelOf } from './core.js';

const RUN_KEY = 'contree.defi.run';
const TABLE_KEY = 'contree.defi.table';
const LAST_KEY = 'contree.defi.last';
const RESULTS_KEY = 'contree.defi.results';
const NOTES_KEY = 'contree.defi.notes';

export const BOT_MS = 600;       // réflexion des bots (et de l'Expert qui rejoue à ta place)
export const ANALYSIS_MS = 800;  // réflexion par coup analysé

const read = (k, d = null) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('sauvegarde défi', e); } };

export function savedRun() {
  const r = read(RUN_KEY);
  return r && !r.finished && read(TABLE_KEY) ? r : null;
}
export function lastRun() { return read(LAST_KEY); }
export function results() { return read(RESULTS_KEY, []); }
export function notes() { return read(NOTES_KEY, {}); }
export function saveNote(id, note) {
  const all = notes();
  if (note) all[id] = note; else delete all[id];
  write(NOTES_KEY, all);
}
export function discardRun() { localStorage.removeItem(RUN_KEY); localStorage.removeItem(TABLE_KEY); }

/** Nouvelle série. key : date du jour, ou « libre-… » pour une série au hasard. */
export function newRun(key, n) {
  const official = !key.startsWith('libre') && !results().some((r) => r.key === key && r.n === n && r.official);
  return {
    id: `${key}/${n}/${Date.now().toString(36)}`,
    key, n, official,
    deals: seriesDeals(key, n),
    startedAt: Date.now(),
    hands: Array.from({ length: n }, () => ({ diff: null, refDiff: null, result: null, decisions: [] })),
    finished: false,
  };
}

/** Vue allégée, gardée pour l'analyse et la revue. */
function trimView(v) {
  const { events, players, history, lastResult, ready, awaitingReady, version, turnDeadline, turnTotal, scores, ...rest } = v;
  void events; void players; void history; void lastResult; void ready; void awaitingReady; void version; void turnDeadline; void turnTotal; void scores;
  return JSON.parse(JSON.stringify(rest));
}

function botSeed(key, n, hand, v) {
  const step = v.phase === 'bidding' ? `b${v.bidding.history.length}` : `p${v.play.tricks.length}.${v.play.trick.length}`;
  return `bot/${key}/${n}/${hand}/${v.seat}/${step}`;
}

/** Connexion du joueur : chaque décision est enregistrée avant d'être jouée. */
class DefiConnection extends LocalConnection {
  constructor(host, run) {
    super(host, 0);
    this.run = run;
  }
  act(action) {
    const v = this.host.viewFor(0);
    if (action && action.type !== 'ready' && isLegal(this.host.state, 0, action)) this.run.record(v, action);
    return super.act(action);
  }
  restart() { /* pas de « rejouer » dans un défi */ }
}

export class DefiRun {
  /**
   * record : objet créé par newRun (ou rechargé)
   * ai : client IA des bots ; analyst : second client IA (analyses et Expert à ta place)
   */
  constructor(record, { ai, analyst, playerName = 'Vous', snapshot = null, pace = undefined }) {
    this.r = record;
    this.ai = ai;
    this.analyst = analyst;
    this.listeners = new Set();
    this.destroyed = false;
    const key = record.key, n = record.n;
    const botAi = {
      decide: (v, level) => ai.decide(v, level, { budgetMs: BOT_MS, rng: botSeed(key, n, v.handNo - 1, v) }),
    };
    const players = [
      { id: 'me', name: playerName, kind: 'human', connected: true },
      { id: 'bot1', name: 'Ouest', kind: 'bot', level: 'expert' },
      { id: 'bot2', name: 'Nord', kind: 'bot', level: 'expert' },
      { id: 'bot3', name: 'Est', kind: 'bot', level: 'expert' },
    ];
    this.host = new TableHost({
      config: { deals: record.deals, target: 0 },
      players, ai: botAi, snapshot,
      options: { pace, persist: (snap) => write(TABLE_KEY, snap) },
    });
    if (snapshot) this.host.players[0].connected = true;
    this.conn = new DefiConnection(this.host, this);
    this.unsub = this.host.subscribe(() => this.onHost());
    this.save();
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  changed() {
    this.save();
    for (const fn of this.listeners) { try { fn(this); } catch (e) { console.error(e); } }
  }
  save() { if (!this.destroyed) write(RUN_KEY, this.r); }

  start() {
    this.host.start();
    // Reprendre les analyses et les donnes de référence manquantes.
    this.r.hands.forEach((hd, i) => hd.decisions.forEach((d, j) => { if (!d.analysis && !d.forced) this.analyze(i, j); }));
    this.refLoop();
  }

  /** Décision du joueur (avant qu'elle soit jouée). */
  record(v, action) {
    const i = v.handNo - 1;
    const hd = this.r.hands[i];
    if (!hd) return;
    const forced = v.legal.length === 1 || (v.phase === 'playing' && new Set(v.legal.map((a) => a.card)).size === 1);
    hd.decisions.push({ phase: v.phase, action, view: trimView(v), analysis: null, forced });
    this.changed();
    if (!forced) this.analyze(i, hd.decisions.length - 1);
  }

  async analyze(i, j) {
    const d = this.r.hands[i].decisions[j];
    const res = await this.analyst.analyze(d.view, { budgetMs: ANALYSIS_MS, rng: `an/${this.r.key}/${i}/${j}` }, 1);
    if (this.destroyed) return;
    d.analysis = res || { phase: d.phase, best: null, values: [], failed: true };
    this.changed();
  }

  /** L'Expert rejoue chaque donne à la place du joueur, en tâche de fond. */
  async refLoop() {
    if (this.refRunning) return;
    this.refRunning = true;
    const { key, n } = this.r;
    for (let i = 0; i < this.r.n && !this.destroyed; i++) {
      const hd = this.r.hands[i];
      if (hd.refDiff !== null) continue;
      try {
        const res = await playDeal(this.r.deals[i], async (v) => {
          const a = await this.analyst.decide(v, 'expert', { budgetMs: BOT_MS, rng: botSeed(key, n, i, v) }, 0);
          if (this.destroyed) throw new Error('fin');
          return a;
        });
        hd.refDiff = handDiff(res);
        hd.refResult = slimResult(res);
        this.changed();
      } catch (e) {
        if (!this.destroyed) console.warn('donne de référence', e);
        break;
      }
    }
    this.refRunning = false;
  }

  onHost() {
    const st = this.host.state;
    if ((st.phase === 'handEnd' || st.phase === 'gameEnd') && st.lastResult) {
      const i = st.lastResult.handNo - 1;
      const hd = this.r.hands[i];
      if (hd && hd.diff === null) {
        hd.diff = handDiff(st.lastResult);
        hd.result = slimResult(st.lastResult);
        this.changed();
      }
    }
  }

  pending() {
    let analyses = 0, refs = 0;
    for (const hd of this.r.hands) {
      if (hd.refDiff === null) refs++;
      for (const d of hd.decisions) if (!d.analysis && !d.forced) analyses++;
    }
    return { analyses, refs };
  }

  played() { return this.r.hands.filter((hd) => hd.diff !== null).length; }

  summary() { return summarize(this.r.hands.filter((hd) => hd.diff !== null)); }

  /** Fin de série : archive le résultat (le premier essai du jour compte pour le classement). */
  finish() {
    if (this.r.finished) return;
    const p = this.pending();
    if (p.analyses || p.refs) return;
    const s = this.summary();
    const lvl = levelOf(s);
    this.r.finished = true;
    this.r.summary = s;
    this.r.level = lvl.label;
    const list = results();
    list.unshift({
      id: this.r.id, key: this.r.key, n: this.r.n, official: this.r.official, at: Date.now(),
      level: lvl.label, lossPerHand: s.lossPerHand, dup: s.dup, diff: s.diff, ref: s.ref,
      playAgree: s.playAgree, bidAgree: s.bidAgree,
    });
    write(RESULTS_KEY, list.slice(0, 60));
    write(LAST_KEY, this.r);
    localStorage.removeItem(RUN_KEY);
    localStorage.removeItem(TABLE_KEY);
    this.changed();
  }

  destroy() {
    this.destroyed = true;
    this.unsub?.();
    this.host.destroy();
    this.conn.close();
    this.analyst.clear();
    this.listeners.clear();
  }
}

function slimResult(r) {
  if (!r) return null;
  return {
    passed: !!r.passed, contract: r.contract, takerTeam: r.takerTeam, made: r.made, score: r.score,
    cardPoints: r.cardPoints, capot: r.capot, belote: r.belote,
  };
}
