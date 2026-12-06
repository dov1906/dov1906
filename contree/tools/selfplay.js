// Matchs en duplicate entre niveaux d'IA (mêmes donnes, équipes inversées).
// Usage : node tools/selfplay.js <niveauA> <niveauB> [donnes=200] [budgetExpertMs=250] [threads=4]
// Résultat : écart moyen de score par donne (A − B) avec intervalle de confiance à 95 %.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { createGame, applyAction, currentActor } from '../js/engine/game.js';
import { viewFor } from '../js/engine/view.js';
import { Rng, seedFromString } from '../js/engine/rng.js';
import { decideSync } from '../js/ai/brain.js';
import { teamOf } from '../js/engine/cards.js';

function playHand(seed, levels, budget, aiSeed) {
  let { state } = createGame({ target: 100000 }, seedFromString(seed), Number(seed.slice(-1)) & 3);
  const rngs = [0, 1, 2, 3].map((s) => new Rng(aiSeed + ':' + s));
  const time = { bid: [0, 0], play: [0, 0] }; // [total ms, n] pour le niveau A (équipe des sièges 0/2 si orient=0)
  const timeByLevel = {};
  let guard = 0;
  while (state.phase !== 'handEnd' && guard++ < 500) {
    const seat = currentActor(state);
    const view = viewFor(state, seat);
    const spec = levels[seat & 1];
    // spec : niveau[:mN] ou enchères>jeu (ex. expert>confirme) pour isoler les enchères
    const [lvlSpec, ...mods] = spec.split(':');
    const [bidLvl, playLvl = bidLvl] = lvlSpec.split('>');
    const lvl = state.phase === 'bidding' ? bidLvl : playLvl;
    const extra = {};
    // mods : mN marge, wN mondes simulés aux enchères, sN couleurs simulées, kX poids de la simulation
    const MODS = { m: 'margin', w: 'bidWorlds', s: 'mcSuits', k: 'mcWeight', c: 'contreMc', b: 'budgetMs' };
    for (const m of mods) {
      if (m[0] === 'f') { const [k, x = '1'] = m.slice(1).split('='); (extra.flags ??= {})[k] = Number(x); continue; } // :fnom=0|1 (Expert humain)
      if (MODS[m[0]]) extra[MODS[m[0]]] = Number(m.slice(1));
    }
    const t0 = performance.now();
    const a = decideSync(view, lvl, { rng: rngs[seat], budgetMs: budget, throwErrors: true, ...extra });
    const dt = performance.now() - t0;
    const key = spec + ':' + state.phase;
    timeByLevel[key] ??= [0, 0, 0];
    timeByLevel[key][0] += dt; timeByLevel[key][1] += 1; timeByLevel[key][2] = Math.max(timeByLevel[key][2], dt);
    ({ state } = applyAction(state, seat, a));
  }
  void time;
  return { result: state.lastResult, redeals: state.redeals, timeByLevel };
}

function runRange(levelA, levelB, from, to, budget) {
  const out = [];
  for (let i = from; i < to; i++) {
    const seed = `deal-${i}`;
    // orientation 0 : A en 0/2 ; orientation 1 : A en 1/3
    const r0 = playHand(seed, [levelA, levelB], budget, `ai-${i}-0`);
    const r1 = playHand(seed, [levelB, levelA], budget, `ai-${i}-1`);
    const d0 = r0.result.score[0] - r0.result.score[1];
    const d1 = r1.result.score[1] - r1.result.score[0];
    const contracts = [];
    for (const [r, aTeam] of [[r0, 0], [r1, 1]]) {
      const res = r.result;
      contracts.push({
        byA: res.takerTeam === aTeam, made: res.made, value: res.contract.value, coef: res.contract.coef,
      });
    }
    out.push({ diff: (d0 + d1) / 2, contracts, times: [r0.timeByLevel, r1.timeByLevel] });
  }
  return out;
}

if (!isMainThread) {
  const { levelA, levelB, from, to, budget } = workerData;
  parentPort.postMessage(runRange(levelA, levelB, from, to, budget));
} else {
  const [levelA = 'expert', levelB = 'confirme', nStr = '200', budgetStr = '250', thrStr = '4'] = process.argv.slice(2);
  const n = Number(nStr), budget = Number(budgetStr), threads = Number(thrStr);
  const t0 = Date.now();
  const chunk = Math.ceil(n / threads);
  const parts = await Promise.all(Array.from({ length: threads }, (_, t) => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), {
      workerData: { levelA, levelB, from: t * chunk, to: Math.min(n, (t + 1) * chunk), budget },
    });
    w.on('message', resolve);
    w.on('error', reject);
  })));
  const rows = parts.flat();
  const diffs = rows.map((r) => r.diff);
  const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
  const sd = Math.sqrt(diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / (diffs.length - 1));
  const se = sd / Math.sqrt(diffs.length);
  const cs = rows.flatMap((r) => r.contracts);
  const stat = (byA) => {
    const xs = cs.filter((c) => c.byA === byA);
    const made = xs.filter((c) => c.made).length;
    const avg = xs.reduce((a, c) => a + Math.min(c.value, 170), 0) / (xs.length || 1);
    const contres = xs.filter((c) => c.coef > 1).length;
    return `${xs.length} contrats, ${(100 * made / (xs.length || 1)).toFixed(1)} % réussis, valeur moy. ${avg.toFixed(0)}, contrés ${contres}`;
  };
  const times = {};
  for (const r of rows) for (const tb of r.times) for (const [k, [tot, cnt, mx]] of Object.entries(tb)) {
    times[k] ??= [0, 0, 0];
    times[k][0] += tot; times[k][1] += cnt; times[k][2] = Math.max(times[k][2], mx);
  }
  console.log(`${levelA} contre ${levelB} — ${diffs.length} donnes en duplicate (${diffs.length * 2} donnes jouées), budget expert ${budget} ms`);
  console.log(`écart moyen par donne (A − B) : ${mean.toFixed(2)} ± ${(1.96 * se).toFixed(2)} (IC 95 %), écart-type ${sd.toFixed(1)}`);
  console.log(`A (${levelA}) : ${stat(true)}`);
  console.log(`B (${levelB}) : ${stat(false)}`);
  for (const [k, [tot, cnt, mx]] of Object.entries(times)) console.log(`temps ${k} : moyen ${(tot / cnt).toFixed(1)} ms, max ${mx.toFixed(0)} ms (${cnt} décisions)`);
  console.log(`durée ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  void teamOf;
}
