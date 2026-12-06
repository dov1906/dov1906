// Calibrage de la note du défi : chaque niveau d'IA joue à la place du joueur (siège 0), avec
// des Experts (humains, sans simulation) aux trois autres places, et on mesure exactement ce que mesure le défi :
// points perdus par donne (analyse Expert de chaque carte) et écart duplicate avec l'Expert.
// Usage : node tools/defi-calibrate.js [donnes=60] [budgetBotsMs=250] [budgetAnalyseMs=400] [threads=4]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { decideSync, analyzeSync } from '../js/ai/brain.js';
import { playDealSync, seriesDeals, summarize, handDiff } from '../js/defi/core.js';

const LEVELS = ['debutant', 'confirme', 'expert', 'machine'];

function runDeal(deal, i, botMs, anMs) {
  const bot = (v, seat, tag) => decideSync(v, 'expert', { rng: `${tag}-${i}-${seat}-${v.handNo}-${v.play?.tricks.length ?? 'b'}-${v.play?.trick.length ?? v.bidding?.history.length}` });
  const ref = handDiff(playDealSync(deal, (v, seat) => bot(v, seat, 'ref')));
  const out = { ref, levels: {} };
  for (const lvl of LEVELS) {
    const decisions = [];
    const res = playDealSync(deal, (v, seat) => {
      if (seat !== 0) return bot(v, seat, 'ref');
      const a = lvl === 'expert' ? bot(v, seat, 'me') : decideSync(v, lvl, { budgetMs: botMs, rng: `me-${i}-${v.play?.tricks.length}` });
      if (v.legal.length > 1) decisions.push({ phase: v.phase, action: a, analysis: analyzeSync(v, { budgetMs: anMs, rng: `an-${i}` }) });
      return a;
    });
    out.levels[lvl] = { diff: handDiff(res), refDiff: ref, decisions };
  }
  return out;
}

if (!isMainThread) {
  const { from, to, botMs, anMs } = workerData;
  const deals = seriesDeals('calibrage', to);
  const res = [];
  for (let i = from; i < to; i++) res.push(runDeal(deals[i], i, botMs, anMs));
  parentPort.postMessage(res);
} else {
  const [n = 60, botMs = 250, anMs = 400, threads = 4] = process.argv.slice(2).map(Number);
  const t0 = Date.now();
  const chunk = Math.ceil(n / threads);
  const parts = await Promise.all(Array.from({ length: threads }, (_, t) => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { from: t * chunk, to: Math.min(n, (t + 1) * chunk), botMs, anMs } });
    w.on('message', resolve);
    w.on('error', reject);
  })));
  const all = parts.flat();
  console.log(`${all.length} donnes, bots ${botMs} ms, analyse ${anMs} ms, ${Math.round((Date.now() - t0) / 1000)} s`);
  for (const lvl of LEVELS) {
    const hands = all.map((d) => d.levels[lvl]);
    const s = summarize(hands);
    const dups = hands.map((h) => h.diff - h.refDiff);
    const mean = dups.reduce((a, b) => a + b, 0) / dups.length;
    const sd = Math.sqrt(dups.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, dups.length - 1));
    const losses = hands.map((h) => summarize([h]).lossPerHand);
    const lm = losses.reduce((a, b) => a + b, 0) / losses.length;
    const lsd = Math.sqrt(losses.reduce((a, b) => a + (b - lm) ** 2, 0) / Math.max(1, losses.length - 1));
    console.log(`${lvl.padEnd(9)} pertes/donne ${s.lossPerHand.toFixed(1)} (é.-t. ${lsd.toFixed(1)}) · duplicate ${mean.toFixed(1)} ± ${(1.96 * sd / Math.sqrt(dups.length)).toFixed(1)} (é.-t. ${sd.toFixed(0)}) · cartes comme l'Expert ${(100 * s.playAgree).toFixed(0)} % · enchères ${(100 * s.bidAgree).toFixed(0)} % · grosses erreurs ${s.bigMistakes}`);
  }
}
