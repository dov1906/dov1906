// L'IA ne voit que ce qu'un joueur a le droit de voir.
// Preuve : on redistribue au hasard les cartes cachées entre les trois autres joueurs ; la vue reçue
// par l'IA est identique octet pour octet, donc sa décision aussi (elle ne reçoit que cette vue).
// Les niveaux Débutant, Confirmé et Expert jouent à partir de cette seule vue ; la Machine tire en plus
// des donnes au hasard, d'où le test spécifique de ses enchères.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyAction, currentActor } from '../../js/engine/game.js';
import { viewFor } from '../../js/engine/view.js';
import { Rng, seedFromString } from '../../js/engine/rng.js';
import { decideSync } from '../../js/ai/brain.js';

/** Même état, mais les cartes cachées de `seat` sont redistribuées (chacun garde son nombre de cartes). */
function reshuffleHidden(state, seat, rng) {
  const others = [0, 1, 2, 3].filter((s) => s !== seat);
  const pool = others.flatMap((s) => state.hands[s]);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const s2 = structuredClone(state);
  let k = 0;
  for (const s of others) s2.hands[s] = pool.slice(k, (k += state.hands[s].length));
  // La belote non annoncée appartient à quelqu'un d'autre dans le monde redistribué : on la retire,
  // elle n'est de toute façon pas visible (sauf pour son détenteur, qui n'est pas `seat`).
  if (s2.play?.belote && s2.play.belote.seat !== seat && s2.play.belote.state < 1) s2.play.belote = null;
  return s2;
}

const strip = (v) => JSON.stringify(v);

test('la vue d\'un joueur ne dépend pas des cartes des autres', () => {
  const rng = new Rng('nocheat');
  let checked = 0;
  for (let d = 0; d < 40; d++) {
    let { state } = createGame({ target: 100000 }, seedFromString('nc' + d), d & 3);
    let guard = 0;
    while (state.phase !== 'handEnd' && guard++ < 400) {
      const seat = currentActor(state);
      const v = viewFor(state, seat);
      const alt = reshuffleHidden(state, seat, rng);
      assert.equal(strip(viewFor(alt, seat)), strip(v), `donne ${d} : la vue change quand on bouge les cartes cachées`);
      checked++;
      const a = decideSync(v, 'confirme', { rng: `nc/${d}/${guard}`, throwErrors: true });
      ({ state } = applyAction(state, seat, a));
    }
  }
  assert.ok(checked > 1000);
});

test('les graines du défi ne sont pas dans la vue', () => {
  const deals = [{ seed: 'secret-1', dealer: 0 }, { seed: 'secret-2', dealer: 1 }];
  const { state } = createGame({ deals, target: 0 }, 1, 0);
  const v = viewFor(state, 1);
  assert.equal(v.config.deals, null);
  assert.equal(v.config.series, 2);
  assert.ok(!JSON.stringify(v).includes('secret'));
});

test('enchères de la Machine (qui simule) : même décision quelles que soient les cartes cachées', () => {
  const rng = new Rng('nocheat-bids');
  let n = 0;
  for (let d = 0; d < 8; d++) {
    let { state } = createGame({ target: 100000 }, seedFromString('ncb' + d), d & 3);
    while (state.phase === 'bidding') {
      const seat = currentActor(state);
      const v = viewFor(state, seat);
      const alt = viewFor(reshuffleHidden(state, seat, rng), seat);
      const seed = `ncb/${d}/${v.bidding.history.length}`;
      // Sans limite de temps : le nombre de tirages ne dépend plus de la vitesse de la machine.
      const opts = { rng: seed, throwErrors: true, bidBudgetMs: 1e6 };
      const a = decideSync(v, 'machine', opts);
      const b = decideSync(alt, 'machine', opts);
      assert.deepEqual(b, a);
      n++;
      ({ state } = applyAction(state, seat, a));
    }
  }
  assert.ok(n > 16);
});
