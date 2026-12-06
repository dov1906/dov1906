// Web Worker de l'IA : { id, view, level, kind } -> { id, action }
import { decideSync, hintSync } from './brain.js';

self.onmessage = (e) => {
  const { id, view, level, kind, opts } = e.data || {};
  let action = null;
  try {
    action = kind === 'hint' ? hintSync(view, opts) : decideSync(view, level, opts || {});
  } catch (err) {
    self.postMessage({ id, action: null, error: String(err?.message || err) });
    return;
  }
  self.postMessage({ id, action });
};
