// Calibre l'évaluateur d'enchères à partir de donnes résolues en double mort.
// Usage : node tools/calibrate.js [nombreDeDonnes] > js/ai/weights.js
// Modèle additif : points de l'équipe ≈ c0 + w·f(main A) + w·f(main B) (atout fixé).
import { Solver, maskOf } from '../js/ai/solver.js';
import { fullDeck } from '../js/engine/cards.js';
import { Rng } from '../js/engine/rng.js';
import { handFeatures, NF, FEATURE_NAMES } from '../js/ai/features.js';

const N = Number(process.argv[2] || 2000);
const rng = new Rng('calibration-' + N);
const solver = new Solver();
const rows = [];
const t0 = Date.now();
for (let k = 0; k < N; k++) {
  const deck = rng.shuffle(fullDeck());
  const hands = [0, 1, 2, 3].map((i) => deck.slice(i * 8, i * 8 + 8));
  const masks = hands.map(maskOf);
  const leader = rng.int(4);
  for (let suit = 0; suit < 4; suit++) {
    solver.setup(suit, 0, 'points');
    const y0 = solver.solve(masks, leader);
    const feats = hands.map((h) => handFeatures(h, suit));
    for (const team of [0, 1]) {
      const x = new Float64Array(NF);
      for (const s of [team, team + 2]) for (let i = 0; i < NF; i++) x[i] += feats[s][i];
      // le camp qui entame a un léger avantage : on garde l'information
      rows.push({ x, y: team === 0 ? y0 : 162 - y0, single: [feats[team], feats[team + 2]] });
    }
  }
  if (k % 200 === 0) process.stderr.write(`${k}/${N} ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
}

// Moindres carrés avec ordonnée à l'origine (+ légère régularisation).
const D = NF + 1;
const A = Array.from({ length: D }, () => new Float64Array(D));
const b = new Float64Array(D);
for (const { x, y } of rows) {
  const v = [1, ...x];
  for (let i = 0; i < D; i++) {
    b[i] += v[i] * y;
    for (let j = 0; j < D; j++) A[i][j] += v[i] * v[j];
  }
}
for (let i = 1; i < D; i++) A[i][i] += 1e-3 * rows.length;
const w = solve(A, b);
const c0 = w[0];
const weights = Array.from(w.slice(1));

// Contribution moyenne d'une main quelconque, résidu, et erreur type.
let sumSingle = 0, nSingle = 0, sse = 0;
for (const r of rows) {
  let pred = c0;
  for (let i = 0; i < NF; i++) pred += weights[i] * r.x[i];
  sse += (pred - r.y) ** 2;
  for (const f of r.single) { let s = 0; for (let i = 0; i < NF; i++) s += weights[i] * f[i]; sumSingle += s; nSingle++; }
}
const avgSupport = sumSingle / nSingle;
const rmse = Math.sqrt(sse / rows.length);

const lines = FEATURE_NAMES.map((n, i) => `  ${weights[i].toFixed(3)}, // ${n}`).join('\n');
process.stdout.write(`// Généré par tools/calibrate.js (${N} donnes, ${rows.length} observations, ${new Date().toISOString().slice(0, 10)}).
// Points de l'équipe (double mort, dix de der compris) ≈ C0 + W·f(main 1) + W·f(main 2).
export const C0 = ${c0.toFixed(3)};
export const W = [
${lines}
];
// Contribution moyenne d'une main quelconque (W·f).
export const AVG_SUPPORT = ${avgSupport.toFixed(3)};
// Erreur quadratique moyenne du modèle sur l'échantillon.
export const RMSE = ${rmse.toFixed(3)};
`);
process.stderr.write(`terminé en ${((Date.now() - t0) / 1000).toFixed(0)} s, rmse ${rmse.toFixed(2)}\n`);

function solve(M, v) {
  const n = v.length;
  const a = M.map((row, i) => [...row, v[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    [a[i], a[p]] = [a[p], a[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = a[r][i] / a[i][i];
      for (let c = i; c <= n; c++) a[r][c] -= f * a[i][c];
    }
  }
  return a.map((row, i) => row[n] / row[i]);
}
