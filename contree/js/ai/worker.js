// Web Worker de l'IA : { id, view, level, kind, opts } -> { id, action } ou { id, result } (analyse)
import { decideSync, hintSync, analyzeSync } from './brain.js';

self.onmessage = (e) => {
  const { id, view, level, kind, opts } = e.data || {};
  try {
    if (kind === 'analyze') {
      self.postMessage({ id, result: analyzeSync(view, opts || {}) });
      return;
    }
    const action = kind === 'hint' ? hintSync(view, opts || {}) : decideSync(view, level, opts || {});
    self.postMessage({ id, action });
  } catch (err) {
    self.postMessage({ id, action: null, result: null, error: String(err?.message || err) });
  }
};
