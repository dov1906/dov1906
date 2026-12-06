// Statistique anti-triche : quand la Machine annonce sans le valet d'atout, qui a le valet ?
// Si l'IA voyait les cartes, son partenaire l'aurait bien plus souvent que le hasard (≈ 1/3).
// node tools/nocheat-stats.js [donnes=200] [début=0]
import { createGame, applyAction, currentActor } from '../js/engine/game.js';
import { viewFor } from '../js/engine/view.js';
import { seedFromString } from '../js/engine/rng.js';
import { decideSync } from '../js/ai/brain.js';

const N = +(process.argv[2] || 200), FROM = +(process.argv[3] || 0);
const JACK = 4; // rang du valet (rangs : 7 8 9 10 V D R A)
const stats = {};
const add = (k, who) => { stats[k] ??= { partner: 0, opp: 0 }; stats[k][who]++; };
for (let d = FROM; d < FROM + N; d++) {
  let { state } = createGame({ target: 100000 }, seedFromString('stat' + d), d & 3);
  while (state.phase === 'bidding') {
    const seat = currentActor(state);
    const v = viewFor(state, seat);
    const a = decideSync(v, 'machine', { rng: `st/${d}/${v.bidding.history.length}` });
    if (a.type === 'bid' && a.value < 250) {
      const jack = a.suit * 8 + JACK;
      if (!state.hands[seat].includes(jack)) {
        const holder = [0, 1, 2, 3].find((s) => state.hands[s].includes(jack));
        const who = (holder & 1) === (seat & 1) ? 'partner' : 'opp';
        const partnerBid = v.bidding.history.some((e) => e.type === 'bid' && e.seat === (seat ^ 2) && e.suit === a.suit);
        add(partnerBid ? 'soutien (le partenaire a annoncé la couleur)' : 'sans annonce du partenaire dans la couleur', who);
        if (a.value >= 110 && !partnerBid) add('≥ 110 sans annonce du partenaire', who);
      }
    }
    ({ state } = applyAction(state, seat, a));
  }
}
console.log(JSON.stringify(stats));
