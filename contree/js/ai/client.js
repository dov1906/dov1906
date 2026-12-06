// Client de l'IA : calcul dans un Web Worker, repli sur le fil principal si besoin.
// Les demandes passent une par une (le worker ne calcule qu'une chose à la fois), dans l'ordre
// de priorité : une décision de bot ou une analyse demandée passe avant un calcul de fond.
import { decideSync, hintSync, quickSync, analyzeSync } from './brain.js';

const TIMEOUT_MS = 6000;

export class AiClient {
  constructor() {
    this.worker = null;
    this.failed = false;
    this.seq = 0;
    this.queue = [];
    this.inflight = null;
  }

  ensureWorker() {
    if (this.worker || this.failed) return this.worker;
    if (typeof Worker === 'undefined') { this.failed = true; return null; }
    try {
      this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const { id, action, result } = e.data || {};
        const p = this.inflight;
        if (!p || p.id !== id) return;
        this.finish(p, p.kind === 'analyze' ? result ?? null : action || quickSync(p.view));
      };
      this.worker.onerror = (e) => {
        console.warn('Worker IA indisponible, calcul sur le fil principal', e?.message || e);
        this.failed = true;
        try { this.worker.terminate(); } catch { /* rien */ }
        this.worker = null;
        const p = this.inflight;
        if (p) this.finish(p, this.local(p));
      };
    } catch (e) {
      this.failed = true;
      this.worker = null;
    }
    return this.worker;
  }

  local(p) {
    try {
      if (p.kind === 'analyze') return analyzeSync(p.view, p.opts);
      return p.kind === 'hint' ? hintSync(p.view, p.opts) : decideSync(p.view, p.level, p.opts);
    } catch {
      return p.kind === 'analyze' ? null : quickSync(p.view);
    }
  }

  finish(p, value) {
    if (p.done) return;
    p.done = true;
    clearTimeout(p.timer);
    if (this.inflight === p) this.inflight = null;
    p.resolve(value);
    this.pump();
  }

  request(kind, view, level, opts = {}, priority = 1) {
    return new Promise((resolve) => {
      const p = { id: ++this.seq, kind, view, level, opts, priority, resolve };
      // Insertion par priorité (stable : à priorité égale, premier arrivé, premier servi).
      let i = this.queue.length;
      while (i > 0 && this.queue[i - 1].priority < priority) i--;
      this.queue.splice(i, 0, p);
      this.pump();
    });
  }

  pump() {
    if (this.inflight || !this.queue.length) return;
    const p = this.queue.shift();
    this.inflight = p;
    const w = this.ensureWorker();
    const timeout = p.opts.timeoutMs ?? (p.kind === 'analyze' ? 30000 : TIMEOUT_MS);
    p.timer = setTimeout(() => this.finish(p, p.kind === 'analyze' ? null : quickSync(p.view)), timeout);
    if (!w) {
      // Laisser respirer l'interface avant un calcul éventuellement long.
      setTimeout(() => { if (!p.done) this.finish(p, this.local(p)); }, 0);
      return;
    }
    const { timeoutMs, ...opts } = p.opts;
    void timeoutMs;
    try {
      w.postMessage({ id: p.id, view: p.view, level: p.level, kind: p.kind, opts });
    } catch (e) {
      this.finish(p, this.local(p));
    }
  }

  decide(view, level, opts = {}, priority = 2) { return this.request('decide', view, level, opts, priority).catch(() => quickSync(view)); }
  hint(view) { return this.request('hint', view, 'expert', {}, 3).catch(() => quickSync(view)); }
  analyze(view, opts = {}, priority = 1) { return this.request('analyze', view, 'expert', opts, priority).catch(() => null); }

  /** Abandonne les demandes en attente (fin de défi, retour au menu). */
  clear() {
    for (const p of this.queue) { p.done = true; p.resolve(null); }
    this.queue = [];
  }

  terminate() {
    this.clear();
    try { this.worker?.terminate(); } catch { /* rien */ }
    this.worker = null;
    if (this.inflight) { const p = this.inflight; this.inflight = null; p.done = true; clearTimeout(p.timer); p.resolve(null); }
  }
}

export const ai = new AiClient();
