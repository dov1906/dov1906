// Client de l'IA : calcul dans un Web Worker, repli sur le fil principal si besoin.
import { decideSync, hintSync, quickSync } from './brain.js';

const TIMEOUT_MS = 6000;

class AiClient {
  constructor() {
    this.worker = null;
    this.failed = false;
    this.seq = 0;
    this.pending = new Map();
  }

  ensureWorker() {
    if (this.worker || this.failed) return this.worker;
    if (typeof Worker === 'undefined') { this.failed = true; return null; }
    try {
      this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const { id, action } = e.data || {};
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        clearTimeout(p.timer);
        p.resolve(action || quickSync(p.view));
      };
      this.worker.onerror = (e) => {
        console.warn('Worker IA indisponible, calcul sur le fil principal', e?.message || e);
        this.failed = true;
        try { this.worker.terminate(); } catch { /* rien */ }
        this.worker = null;
        for (const [, p] of this.pending) { clearTimeout(p.timer); p.resolve(this.local(p)); }
        this.pending.clear();
      };
    } catch (e) {
      this.failed = true;
      this.worker = null;
    }
    return this.worker;
  }

  local(p) {
    try {
      return p.kind === 'hint' ? hintSync(p.view) : decideSync(p.view, p.level);
    } catch {
      return quickSync(p.view);
    }
  }

  request(kind, view, level) {
    return new Promise((resolve) => {
      const p = { kind, view, level, resolve };
      const w = this.ensureWorker();
      if (!w) {
        // Laisser respirer l'interface avant un calcul éventuellement long.
        setTimeout(() => resolve(this.local(p)), 0);
        return;
      }
      const id = ++this.seq;
      p.timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        resolve(quickSync(view));
      }, TIMEOUT_MS);
      this.pending.set(id, p);
      try {
        w.postMessage({ id, view, level, kind });
      } catch (e) {
        this.pending.delete(id);
        clearTimeout(p.timer);
        resolve(this.local(p));
      }
    });
  }

  decide(view, level) { return this.request('decide', view, level).catch(() => quickSync(view)); }
  hint(view) { return this.request('hint', view, 'expert').catch(() => quickSync(view)); }
}

export const ai = new AiClient();
