import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyAction, currentActor } from '../../js/engine/game.js';
import { viewFor } from '../../js/engine/view.js';
import { Rng, seedFromString } from '../../js/engine/rng.js';
import { suitOf, rankStrength } from '../../js/engine/cards.js';
import { analyse, canHold } from '../../js/ai/knowledge.js';
import { sampleOnce, sampleWorld, sampleWorlds } from '../../js/ai/sampler.js';
import { decideSync, hintSync } from '../../js/ai/brain.js';
import { ai } from '../../js/ai/client.js';

const isLegalIn = (view, a) => view.legal.some((x) => JSON.stringify(x) === JSON.stringify(a));

/** Joue des donnes avec un mélange de niveaux ; appelle visit(state, view) avant chaque décision. */
function playMany(nHands, visit, levels = ['debutant', 'confirme', 'debutant', 'confirme']) {
  for (let i = 0; i < nHands; i++) {
    const rng = new Rng('h' + i);
    let { state } = createGame({ target: 100000 }, seedFromString('d' + i), i & 3);
    let guard = 0;
    while (state.phase !== 'handEnd' && guard++ < 400) {
      const seat = currentActor(state);
      const view = viewFor(state, seat);
      visit?.(state, view, rng);
      const a = decideSync(view, levels[seat], { rng, throwErrors: true });
      assert.ok(isLegalIn(view, a), `action illégale ${JSON.stringify(a)}`);
      ({ state } = applyAction(state, seat, a));
    }
    assert.equal(state.phase, 'handEnd');
  }
}

test('le tirage respecte les contraintes strictes et les effectifs', () => {
  let checked = 0;
  playMany(60, (state, view, rng) => {
    if (view.phase !== 'playing') return;
    const k = analyse(view);
    // Les contraintes déduites doivent être vraies pour la vraie répartition.
    for (let s = 0; s < 4; s++) {
      if (s === view.seat) continue;
      for (const c of state.hands[s]) assert.ok(canHold(k, s, c), `contrainte fausse : siège ${s} carte ${c}`);
      for (const c of k.forced[s]) assert.ok(state.hands[s].includes(c), 'carte forcée absente');
    }
    for (let j = 0; j < 3; j++) {
      const w = sampleOnce(k, rng, 0);
      assert.ok(w, 'tirage impossible alors que la vraie donne existe');
      for (let s = 0; s < 4; s++) {
        assert.equal(w[s].length, view.counts[s]);
        if (s === view.seat) { assert.deepEqual([...w[s]].sort(), [...view.hand].sort()); continue; }
        for (const c of w[s]) assert.ok(canHold(k, s, c));
      }
      const all = w.flat();
      assert.equal(new Set(all).size, all.length);
      for (const c of all) assert.ok(!k.played.has(c));
      checked++;
    }
  });
  assert.ok(checked > 500);
});

test('tirages pondérés : effectifs corrects', () => {
  playMany(5, (state, view, rng) => {
    if (view.phase !== 'playing') return;
    const k = analyse(view);
    const ws = sampleWorlds(k, rng, 6, () => rng.float());
    assert.equal(ws.length, 6);
    for (const w of ws) for (let s = 0; s < 4; s++) assert.equal(w[s].length, view.counts[s]);
  });
});

test('décisions toujours légales (débutant, confirmé)', () => {
  playMany(150);
});

test('décisions toujours légales (expert, budget réduit)', () => {
  for (let i = 0; i < 6; i++) {
    const rng = new Rng('x' + i);
    let { state } = createGame({ target: 100000 }, seedFromString('ex' + i), i & 3);
    while (state.phase !== 'handEnd') {
      const seat = currentActor(state);
      const view = viewFor(state, seat);
      const a = decideSync(view, seat & 1 ? 'expert' : 'confirme', { rng, budgetMs: 40, bidWorlds: 4, throwErrors: true });
      assert.ok(isLegalIn(view, a));
      ({ state } = applyAction(state, seat, a));
    }
  }
});

test('conseil et client sans Worker (Node)', async () => {
  const { state } = createGame({}, seedFromString('client'), 0);
  const view = viewFor(state, currentActor(state));
  const a = await ai.decide(view, 'confirme');
  assert.ok(isLegalIn(view, a));
  const h = await ai.hint(view);
  assert.ok(isLegalIn(view, h));
  assert.ok(isLegalIn(view, hintSync(view, { budgetMs: 30 })));
});

test('vues sans action : null', () => {
  assert.equal(decideSync({ legal: [] }, 'expert'), null);
  void suitOf; void rankStrength; void sampleWorld;
});
