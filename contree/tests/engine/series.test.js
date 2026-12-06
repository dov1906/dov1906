// Séries de donnes fixées (mode défi).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyAction, legalActions, currentActor } from '../../js/engine/game.js';

const deals = [{ seed: 'defi-a-0', dealer: 3 }, { seed: 'defi-a-1', dealer: 0 }, { seed: 'defi-a-2', dealer: 1 }];

/** Joue une donne : le siège `bidder` annonce 80 dans la couleur `suit` (ou tout le monde passe). */
function playHand(state, { bidder = null, suit = 0 } = {}) {
  let st = state;
  while (st.phase === 'bidding' || st.phase === 'playing') {
    const seat = currentActor(st);
    const legal = legalActions(st, seat);
    let a = legal.find((x) => x.type === 'pass') || legal[0];
    if (st.phase === 'bidding' && seat === bidder && !st.bidding.highest) a = legal.find((x) => x.type === 'bid' && x.value === 80 && x.suit === suit);
    if (st.phase === 'playing') a = legal[0];
    st = applyAction(st, seat, a).state;
  }
  return st;
}

test('série : même graine, mêmes mains et même donneur pour tout le monde', () => {
  const a = createGame({ deals }).state;
  const b = createGame({ deals }).state;
  assert.deepEqual(a.hands, b.hands);
  assert.equal(a.dealer, 3);
});

test('série : chaque donne ne dépend que de sa graine, pas de la donne précédente', () => {
  // Donne 1 jouée de deux façons différentes : la donne 2 doit être identique.
  let s1 = playHand(createGame({ deals }).state, { bidder: 0, suit: 0 });
  let s2 = playHand(createGame({ deals }).state, { bidder: 1, suit: 2 });
  s1 = applyAction(s1, -1, { type: 'next' }).state;
  s2 = applyAction(s2, -1, { type: 'next' }).state;
  assert.deepEqual(s1.hands, s2.hands);
  assert.equal(s1.dealer, 0);
  // Et elle est identique à une série qui commencerait directement par cette graine.
  const direct = createGame({ deals: deals.slice(1) }).state;
  assert.deepEqual(s1.hands, direct.hands);
});

test('série : tout le monde passe, la donne vaut 0 et on passe à la suivante', () => {
  const st = playHand(createGame({ deals }).state);
  assert.equal(st.phase, 'handEnd');
  assert.equal(st.lastResult.passed, true);
  assert.deepEqual(st.lastResult.score, [0, 0]);
  assert.equal(st.redeals, 0);
  const next = applyAction(st, -1, { type: 'next' }).state;
  assert.equal(next.phase, 'bidding');
  assert.equal(next.handNo, 2);
});

test('série : la partie s\'arrête après la dernière donne, sans score cible', () => {
  let st = createGame({ deals, target: 1 }).state;
  for (let i = 0; i < deals.length; i++) {
    st = playHand(st, { bidder: i % 4, suit: i % 4 });
    if (i < deals.length - 1) {
      assert.equal(st.winner, null, 'pas de vainqueur avant la fin de la série');
      st = applyAction(st, -1, { type: 'next' }).state;
    }
  }
  assert.notEqual(st.winner, null);
  st = applyAction(st, -1, { type: 'next' }).state;
  assert.equal(st.phase, 'gameEnd');
  assert.equal(st.history.length, 3);
});
