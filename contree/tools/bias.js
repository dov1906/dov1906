// Mesure l'écart entre l'estimation d'ouverture et les points réellement faits
// (contrat imposé au siège 0 dans sa meilleure couleur, jeu par le niveau donné).
// Usage : node tools/bias.js [niveau=confirme] [donnes=400] [budgetExpert=150]
import { createGame, applyAction, currentActor } from '../js/engine/game.js';
import { viewFor } from '../js/engine/view.js';
import { Rng, seedFromString } from '../js/engine/rng.js';
import { decideSync } from '../js/ai/brain.js';
import { openEstimate } from '../js/ai/bidding.js';
import { Solver, maskOf } from '../js/ai/solver.js';

const [level = 'confirme', nStr = '400', bStr = '150'] = process.argv.slice(2);
const n = Number(nStr);
const sv = new Solver();
const buckets = new Map();
let sumE = 0, sumA = 0, sumDD = 0, cnt = 0;
const pts = [];
for (let i = 0; i < n; i++) {
  let { state } = createGame({ target: 100000 }, seedFromString('bias' + i), 3);
  const hand = state.hands[0];
  const est = [0, 1, 2, 3].map((s) => openEstimate(hand, s));
  const suit = est.indexOf(Math.max(...est));
  sv.setup(suit, 0, 'points');
  const dd = sv.solve(state.hands.map(maskOf), 0);
  ({ state } = applyAction(state, 0, { type: 'bid', value: 80, suit }));
  for (const s of [1, 2, 3]) ({ state } = applyAction(state, s, { type: 'pass' }));
  const rng = new Rng('b' + i);
  while (state.phase === 'playing') {
    const seat = currentActor(state);
    const v = viewFor(state, seat);
    ({ state } = applyAction(state, seat, decideSync(v, level, { rng, budgetMs: Number(bStr), throwErrors: true })));
  }
  const r = state.lastResult;
  const actual = r.cardPoints[0] + (r.belote && r.belote.team === 0 ? 20 : 0);
  const e = est[suit];
  const ddb = dd + (r.belote && r.belote.team === 0 ? 20 : 0);
  pts.push([e, actual, ddb]);
  sumE += e; sumA += actual; sumDD += ddb; cnt++;
  const b = Math.floor(e / 20) * 20;
  const x = buckets.get(b) || [0, 0, 0, 0];
  x[0]++; x[1] += actual; x[2] += ddb; x[3] += e;
  buckets.set(b, x);
}
console.log(`${level}: estimation moy. ${(sumE / cnt).toFixed(1)}, double mort ${(sumDD / cnt).toFixed(1)}, réel ${(sumA / cnt).toFixed(1)}`);
for (const [b, [c, a, d, e]] of [...buckets].sort((x, y) => x[0] - y[0])) console.log(`  est ${b}-${b + 19}: n=${c} est=${(e / c).toFixed(0)} dd=${(d / c).toFixed(0)} réel=${(a / c).toFixed(0)}`);

// Ajustement linéaire réel ~ a + b·est et double mort ~ a + b·est
for (const [name, j] of [['réel', 1], ['double mort', 2]]) {
  const m = pts.length;
  const mx = pts.reduce((s, p) => s + p[0], 0) / m, my = pts.reduce((s, p) => s + p[j], 0) / m;
  let sxy = 0, sxx = 0, res = 0;
  for (const p of pts) { sxy += (p[0] - mx) * (p[j] - my); sxx += (p[0] - mx) ** 2; }
  const b = sxy / sxx, a = my - b * mx;
  for (const p of pts) res += (p[j] - a - b * p[0]) ** 2;
  console.log(`${name} ≈ ${a.toFixed(1)} + ${b.toFixed(3)} × est   (écart-type résiduel ${Math.sqrt(res / m).toFixed(1)})`);
}
