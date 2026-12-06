// Banc d'essai du solveur : temps de résolution d'une donne complète (8 plis).
import { Solver, maskOf } from '../js/ai/solver.js';
import { fullDeck } from '../js/engine/cards.js';
import { Rng } from '../js/engine/rng.js';

const N = Number(process.argv[2] || 200);
const rng = new Rng('bench');
const s = new Solver();
const times = [];
let nodes = 0;
for (let k = 0; k < N; k++) {
  const deck = rng.shuffle(fullDeck());
  const hands = [0, 1, 2, 3].map((i) => maskOf(deck.slice(i * 8, i * 8 + 8)));
  s.setup(rng.int(4), rng.int(2), 'points');
  const t0 = performance.now();
  s.solve(hands, rng.int(4));
  times.push(performance.now() - t0);
  nodes += s.nodes;
}
times.sort((a, b) => a - b);
const avg = times.reduce((a, b) => a + b, 0) / N;
console.log(`donnes: ${N}  moyenne ${avg.toFixed(1)} ms  médiane ${times[N >> 1].toFixed(1)} ms  p90 ${times[Math.floor(N * 0.9)].toFixed(1)} ms  max ${times[N - 1].toFixed(1)} ms  nœuds/donne ${(nodes / N).toFixed(0)}`);
