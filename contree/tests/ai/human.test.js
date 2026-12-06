// Expert « humain » : coups légaux, déductions de fin de donne exactes, plus fort que le Confirmé.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyAction, currentActor } from '../../js/engine/game.js';
import { viewFor } from '../../js/engine/view.js';
import { seedFromString } from '../../js/engine/rng.js';
import { decideSync } from '../../js/ai/brain.js';
import { playContext } from '../../js/ai/heuristics.js';
import { deduceHands } from '../../js/ai/human.js';

const isLegalIn = (view, a) => view.legal.some((x) => JSON.stringify(x) === JSON.stringify(a));

function playHand(seed, dealer, levelOf, visit) {
  let { state } = createGame({ target: 100000 }, seedFromString(seed), dealer);
  let g = 0;
  while (state.phase !== 'handEnd' && g++ < 400) {
    const seat = currentActor(state);
    const v = viewFor(state, seat);
    visit?.(state, v);
    const a = decideSync(v, levelOf(seat), { rng: `${seed}/${g}`, throwErrors: true });
    assert.ok(isLegalIn(v, a), `coup illégal ${JSON.stringify(a)}`);
    ({ state } = applyAction(state, seat, a));
  }
  return state.lastResult;
}

test('Expert humain : toujours un coup légal, et la fin de donne déduite est la vraie', () => {
  let deduced = 0;
  for (let d = 0; d < 150; d++) {
    playHand('hu' + d, d & 3, () => 'expert', (state, v) => {
      if (v.phase !== 'playing') return;
      const hands = deduceHands(playContext(v));
      if (!hands) return;
      deduced++;
      for (let s = 0; s < 4; s++) assert.deepEqual([...hands[s]].sort((a, b) => a - b), [...state.hands[s]].sort((a, b) => a - b), `donne ${d}, siège ${s}`);
    });
  }
  assert.ok(deduced > 100, `fins de donne déduites : ${deduced}`);
});

test('Expert humain plus fort que le Confirmé (duplicate, 1500 donnes)', () => {
  let sum = 0;
  const n = 1500;
  for (let i = 0; i < n; i++) {
    const r0 = playHand('dup' + i, i & 3, (s) => ((s & 1) === 0 ? 'expert' : 'confirme'));
    const r1 = playHand('dup' + i, i & 3, (s) => ((s & 1) === 1 ? 'expert' : 'confirme'));
    sum += ((r0.score[0] - r0.score[1]) + (r1.score[1] - r1.score[0])) / 2;
  }
  assert.ok(sum / n > 0, `écart moyen ${sum / n}`);
});
