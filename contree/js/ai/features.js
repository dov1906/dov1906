// Caractéristiques d'une main pour l'évaluation des enchères (atout = suit).
import { suitOf, rankOf, R7, R8, R9, R10, RJ, RQ, RK, RA } from '../engine/cards.js';

export const FEATURE_NAMES = [
  'valet', 'neuf', 'as_atout', 'dix_atout', 'roi_atout', 'dame_atout', 'petits_atouts',
  'longueur_sup3', 'valet_et_neuf', 'as_cote', 'dix_garde_as', 'dix_sec_ou_court', 'dix_long',
  'roi_cote_avec_as_dix', 'chicanes', 'singletons', 'atouts_x_chicanes',
];

export const NF = FEATURE_NAMES.length;

export function handFeatures(hand, suit) {
  const f = new Float64Array(NF);
  const bySuit = [[], [], [], []];
  for (const c of hand) bySuit[suitOf(c)].push(rankOf(c));
  const tr = bySuit[suit];
  const has = (r) => tr.includes(r);
  f[0] = has(RJ) ? 1 : 0;
  f[1] = has(R9) ? 1 : 0;
  f[2] = has(RA) ? 1 : 0;
  f[3] = has(R10) ? 1 : 0;
  f[4] = has(RK) ? 1 : 0;
  f[5] = has(RQ) ? 1 : 0;
  f[6] = (has(R7) ? 1 : 0) + (has(R8) ? 1 : 0);
  f[7] = Math.max(0, tr.length - 3);
  f[8] = has(RJ) && has(R9) ? 1 : 0;
  let voids = 0, singles = 0;
  for (let s = 0; s < 4; s++) {
    if (s === suit) continue;
    const rs = bySuit[s];
    const a = rs.includes(RA), t = rs.includes(R10), k = rs.includes(RK);
    if (a) f[9] += 1;
    if (t && a) f[10] += 1;
    else if (t && rs.length <= 2) f[11] += 1;
    else if (t) f[12] += 1;
    if (k && a && t) f[13] += 1;
    if (rs.length === 0) voids++;
    if (rs.length === 1) singles++;
  }
  f[14] = voids;
  f[15] = singles;
  f[16] = voids * Math.max(0, tr.length - 2);
  return f;
}

export function dot(w, f) {
  let s = 0;
  for (let i = 0; i < f.length; i++) s += w[i] * f[i];
  return s;
}
