// Tirage de « mondes » : répartitions des cartes inconnues compatibles avec tout ce qui est su.
import { canHold } from './knowledge.js';
import { suitOf, rankStrength } from '../engine/cards.js';

/**
 * Tire une répartition. Retourne hands[4] (tableaux de cartes restantes ; ma main pour moi),
 * ou null si impossible sous les contraintes données.
 * relax : 0 = toutes les contraintes, 1 = sans plafonds d'atout, 2 = sans absences.
 */
export function sampleOnce(k, rng, relax = 0) {
  const others = [0, 1, 2, 3].filter((s) => s !== k.me);
  const need = [...k.counts];
  const hands = [[], [], [], []];
  hands[k.me] = [...k.hand];
  need[k.me] = 0;
  const pool = new Set(k.unseen);
  for (const s of others) {
    for (const c of k.forced[s]) {
      if (pool.has(c) && need[s] > 0) { hands[s].push(c); need[s]--; pool.delete(c); }
    }
  }
  const allowed = (s, c) => {
    if (relax >= 2) return true;
    if (relax >= 1) return !k.voids[s][suitOf(c)];
    return canHold(k, s, c);
  };
  const cards = rng.shuffle([...pool]);
  const opts = cards.map((c) => others.filter((s) => allowed(s, c)));
  const order = cards.map((_, i) => i).sort((a, b) => opts[a].length - opts[b].length);

  for (let attempt = 0; attempt < 24; attempt++) {
    const h = others.map((s) => [...hands[s]]);
    const nd = [...need];
    let ok = true;
    for (const i of order) {
      const c = cards[i];
      const cand = opts[i].filter((s) => nd[s] > 0);
      if (cand.length === 0) { ok = false; break; }
      let tot = 0;
      for (const s of cand) tot += nd[s];
      let r = rng.float() * tot, pick = cand[cand.length - 1];
      for (const s of cand) { r -= nd[s]; if (r < 0) { pick = s; break; } }
      h[others.indexOf(pick)].push(c);
      nd[pick]--;
    }
    if (ok) {
      others.forEach((s, j) => { hands[s] = h[j]; });
      return hands;
    }
    // re-mélange de l'ordre à égalité
    rng.shuffle(order);
    order.sort((a, b) => opts[a].length - opts[b].length);
  }
  // Recherche exhaustive (backtracking) pour les cas très contraints.
  const res = backtrack(cards, opts, need, others, rng);
  if (!res) return null;
  for (const s of others) hands[s].push(...res[s]);
  return hands;
}

function backtrack(cards, opts, need, others, rng) {
  const order = cards.map((_, i) => i).sort((a, b) => opts[a].length - opts[b].length);
  const nd = [...need];
  const assign = [[], [], [], []];
  let steps = 0;
  const rec = (j) => {
    if (++steps > 20000) return false;
    if (j === order.length) return true;
    const i = order[j];
    const cand = rng.shuffle(opts[i].filter((s) => nd[s] > 0));
    for (const s of cand) {
      nd[s]--; assign[s].push(cards[i]);
      if (rec(j + 1)) return true;
      nd[s]++; assign[s].pop();
    }
    return false;
  };
  return rec(0) ? assign : null;
}

/** Tire une répartition, en relâchant les contraintes si elles sont incohérentes. */
export function sampleWorld(k, rng) {
  for (let relax = 0; relax <= 2; relax++) {
    const w = sampleOnce(k, rng, relax);
    if (w) return w;
  }
  throw new Error('Répartition impossible');
}

/**
 * Tire n mondes pondérés par une vraisemblance (facultative), par échantillonnage
 * d'importance avec ré-échantillonnage (SIR).
 * likelihood(hands) -> poids dans [0, 1].
 */
export function sampleWorlds(k, rng, n, likelihood = null, oversample = 4) {
  if (!likelihood) return Array.from({ length: n }, () => sampleWorld(k, rng));
  const m = n * oversample;
  const cand = [], ws = [];
  let tot = 0;
  for (let i = 0; i < m; i++) {
    const w = sampleWorld(k, rng);
    const l = Math.max(1e-6, likelihood(w));
    cand.push(w); ws.push(l); tot += l;
  }
  // Ré-échantillonnage systématique
  const out = [];
  const step = tot / n;
  let u = rng.float() * step, acc = 0, i = 0;
  for (let j = 0; j < n; j++) {
    const target = u + j * step;
    while (acc + ws[i] < target && i < m - 1) { acc += ws[i]; i++; }
    out.push(cand[i]);
  }
  return out;
}

export { rankStrength };
