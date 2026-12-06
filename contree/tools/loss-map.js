// Où un niveau d'IA perd-il des points au jeu de la carte ? Chaque coup du siège 0 est jugé par
// l'analyse (simulation) et rangé par situation. node tools/loss-map.js [niveau=confirme] [donnes=150] [début=0] [ms=300]
import { createGame, applyAction, currentActor } from '../js/engine/game.js';
import { viewFor } from '../js/engine/view.js';
import { seedFromString } from '../js/engine/rng.js';
import { decideSync, analyzeSync } from '../js/ai/brain.js';
import { teamOf, suitOf, cardName } from '../js/engine/cards.js';

const [level = 'confirme', nS = '150', fromS = '0', msS = '300'] = process.argv.slice(2);
const N = +nS, FROM = +fromS, MS = +msS;
const cats = {};
const examples = [];
const add = (k, loss) => { cats[k] ??= { n: 0, loss: 0, big: 0 }; cats[k].n++; cats[k].loss += loss; if (loss >= 20) cats[k].big++; };
for (let d = FROM; d < FROM + N; d++) {
  let { state } = createGame({ target: 100000 }, seedFromString('lm' + d), d & 3);
  let g = 0;
  while (state.phase !== 'handEnd' && g++ < 400) {
    const seat = currentActor(state);
    const v = viewFor(state, seat);
    const lvl = seat === 0 ? level : 'confirme';
    const a = decideSync(v, v.phase === 'bidding' ? 'confirme' : lvl, { rng: `lm/${d}/${g}`, budgetMs: 300 });
    if (seat === 0 && v.phase === 'playing' && new Set(v.legal.map((x) => x.card)).size > 1) {
      const an = analyzeSync(v, { budgetMs: MS, rng: `an/${d}/${g}` });
      const best = an.values[0]?.u ?? 0;
      const mine = an.values.find((x) => x.card === a.card)?.u ?? best;
      const loss = Math.max(0, best - mine);
      const c = v.contract;
      const role = teamOf(c.seat) !== 0 ? 'défense' : c.seat === 0 ? 'preneur' : 'partenaire du preneur';
      const pos = ['entame', '2e', '3e', '4e'][v.play.trick.length];
      const tn = v.play.tricks.length + 1;
      const phase = tn === 1 ? 'pli 1' : tn <= 4 ? 'plis 2-4' : 'plis 5-8';
      const led = v.play.trick.length ? (suitOf(v.play.trick[0].card) === c.suit ? 'atout demandé' : 'couleur demandée') : '';
      add(`${role} · ${pos}`, loss);
      add(`${role} · ${phase}`, loss);
      if (led) add(`${pos} · ${led}`, loss);
      add('TOTAL', loss);
      if (loss >= 25) examples.push({ d, role, pos, tn, played: cardName(a.card), best: cardName(an.values[0].card), loss: Math.round(loss) });
    }
    ({ state } = applyAction(state, seat, a));
  }
}
console.log(JSON.stringify({ cats, examples, hands: N }));
