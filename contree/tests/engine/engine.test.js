import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyAction, legalActions, currentActor } from '../../js/engine/game.js';
import { legalCards, winningIndex } from '../../js/engine/rules.js';
import { cardId, cardPoints, fullDeck } from '../../js/engine/cards.js';
import { scoreHand } from '../../js/engine/scoring.js';
import { viewFor } from '../../js/engine/view.js';
import { Rng } from '../../js/engine/rng.js';

const S = 0, H = 1, D = 2, C = 3;
const c = (suit, label) => cardId(suit, ['7', '8', '9', '10', 'V', 'D', 'R', 'A'].indexOf(label));

test('total des points = 152 quel que soit l\'atout', () => {
  for (let t = 0; t < 4; t++) assert.equal(fullDeck().reduce((s, x) => s + cardPoints(x, t), 0), 152);
});

test('gagnant du pli : atout bat tout, sinon couleur demandée', () => {
  const trick = [{ seat: 0, card: c(H, 'A') }, { seat: 1, card: c(S, '7') }, { seat: 2, card: c(H, '10') }];
  assert.equal(winningIndex(trick, S), 1);
  assert.equal(winningIndex(trick, D), 0);
  const t2 = [{ seat: 0, card: c(S, 'A') }, { seat: 1, card: c(S, '9') }, { seat: 2, card: c(S, 'V') }];
  assert.equal(winningIndex(t2, S), 2);
});

test('atout demandé : monter obligatoire, même sur le partenaire', () => {
  const hand = [c(S, '9'), c(S, '7'), c(H, 'A')];
  const trick = [{ seat: 0, card: c(S, 'A') }];
  assert.deepEqual(legalCards(hand, trick, S, 2), [c(S, '9')]);
  const trick2 = [{ seat: 0, card: c(S, 'V') }];
  assert.deepEqual(legalCards(hand, trick2, S, 2).sort(), [c(S, '9'), c(S, '7')].sort());
});

test('fournir la couleur demandée', () => {
  const hand = [c(H, '7'), c(S, 'V'), c(D, 'A')];
  assert.deepEqual(legalCards(hand, [{ seat: 0, card: c(H, 'A') }], S, 1), [c(H, '7')]);
});

test('couper si l\'adversaire est maître, carte libre si le partenaire est maître', () => {
  const hand = [c(S, '7'), c(D, 'A'), c(C, '8')];
  assert.deepEqual(legalCards(hand, [{ seat: 0, card: c(H, 'A') }], S, 1), [c(S, '7')]);
  assert.equal(legalCards(hand, [{ seat: 0, card: c(H, 'A') }, { seat: 1, card: c(H, '7') }], S, 2).length, 3);
});

test('surcouper si possible, sinon carte libre (pas de sous-coupe obligatoire)', () => {
  const trick = [{ seat: 0, card: c(H, 'A') }, { seat: 1, card: c(S, '9') }];
  assert.deepEqual(legalCards([c(S, 'V'), c(S, '7'), c(D, 'A')], trick, S, 2), [c(S, 'V')]);
  const hand = [c(S, 'A'), c(S, '7'), c(D, 'A')];
  assert.deepEqual(legalCards(hand, trick, S, 2).sort(), [...hand].sort());
});

function forceDeal(seed = 'x') {
  return createGame({}, new Rng(seed).s, 3);
}

test('quatre passes : on redonne, le donneur tourne', () => {
  let { state } = forceDeal();
  assert.equal(state.dealer, 3);
  assert.equal(currentActor(state), 0);
  let evs = [];
  for (let i = 0; i < 4; i++) ({ state, events: evs } = applyAction(state, currentActor(state), { type: 'pass' }));
  assert.equal(state.dealer, 0);
  assert.equal(state.phase, 'bidding');
  assert.ok(evs.some((e) => e.type === 'redeal'));
  assert.equal(new Set(state.hands.flat()).size, 32);
});

test('enchère puis trois passes : contrat fixé, entame à gauche du donneur', () => {
  let { state } = forceDeal();
  ({ state } = applyAction(state, 0, { type: 'bid', value: 80, suit: H }));
  ({ state } = applyAction(state, 1, { type: 'bid', value: 90, suit: S }));
  for (const s of [2, 3, 0]) ({ state } = applyAction(state, s, { type: 'pass' }));
  assert.equal(state.phase, 'playing');
  assert.deepEqual(state.contract, { seat: 1, value: 90, suit: S, coef: 1 });
  assert.equal(state.play.turn, 0);
});

test('enchère inférieure refusée, contre sur son propre camp refusé', () => {
  let { state } = forceDeal();
  ({ state } = applyAction(state, 0, { type: 'bid', value: 100, suit: H }));
  assert.throws(() => applyAction(state, 1, { type: 'bid', value: 90, suit: S }));
  ({ state } = applyAction(state, 1, { type: 'pass' }));
  assert.throws(() => applyAction(state, 2, { type: 'contre' }));
});

test('contre puis surcontre', () => {
  let { state } = forceDeal();
  ({ state } = applyAction(state, 0, { type: 'bid', value: 100, suit: H }));
  ({ state } = applyAction(state, 1, { type: 'contre' }));
  assert.equal(currentActor(state), 2);
  assert.deepEqual(legalActions(state, 2).map((a) => a.type).sort(), ['pass', 'surcontre']);
  ({ state } = applyAction(state, 2, { type: 'pass' }));
  assert.equal(currentActor(state), 0);
  ({ state } = applyAction(state, 0, { type: 'surcontre' }));
  assert.equal(state.contract.coef, 4);
});

test('contre sans surcontre : coef 2', () => {
  let { state } = forceDeal();
  ({ state } = applyAction(state, 0, { type: 'bid', value: 100, suit: H }));
  ({ state } = applyAction(state, 1, { type: 'pass' }));
  ({ state } = applyAction(state, 2, { type: 'pass' }));
  ({ state } = applyAction(state, 3, { type: 'contre' }));
  ({ state } = applyAction(state, 0, { type: 'pass' }));
  ({ state } = applyAction(state, 2, { type: 'pass' }));
  assert.equal(state.contract.coef, 2);
  assert.equal(state.phase, 'playing');
});

test('après la Générale, plus aucune surenchère', () => {
  let { state } = forceDeal();
  ({ state } = applyAction(state, 0, { type: 'bid', value: 500, suit: H }));
  assert.deepEqual(legalActions(state, 1).map((a) => a.type).sort(), ['contre', 'pass']);
});

function mkState(contract, tricks, belote = null) {
  return { handNo: 1, dealer: 0, config: { beloteCountsForContract: true }, contract, play: { tricks, belote } };
}
function trick(winner, points) { return { winner, points, cards: [] }; }

test('barème : contrat réussi / chuté', () => {
  // 8 plis : équipe 0 fait 100 points de cartes (+10 der), équipe 1 fait 52.
  const tricks = [trick(0, 30), trick(1, 20), trick(0, 30), trick(1, 32), trick(0, 20), trick(0, 10), trick(0, 5), trick(0, 5)];
  let r = scoreHand(mkState({ seat: 0, value: 100, suit: 0, coef: 1 }, tricks));
  assert.deepEqual(r.cardPoints, [110, 52]);
  assert.equal(r.made, true);
  assert.deepEqual(r.score, [210, 52]);
  r = scoreHand(mkState({ seat: 0, value: 120, suit: 0, coef: 1 }, tricks));
  assert.equal(r.made, false);
  assert.deepEqual(r.score, [0, 282]);
  r = scoreHand(mkState({ seat: 0, value: 100, suit: 0, coef: 2 }, tricks));
  assert.deepEqual(r.score, [310, 0]);
  r = scoreHand(mkState({ seat: 0, value: 120, suit: 0, coef: 4 }, tricks));
  assert.deepEqual(r.score, [0, 162 + 480]);
});

test('barème : la belote compte pour le contrat et reste acquise', () => {
  const tricks = [trick(0, 30), trick(1, 20), trick(0, 30), trick(1, 32), trick(0, 10), trick(1, 20), trick(0, 0), trick(0, 10)];
  // équipe 0 : 80 + 10 = 90
  const bel = { seat: 2, state: 2 };
  let r = scoreHand(mkState({ seat: 0, value: 100, suit: 0, coef: 1 }, tricks, bel));
  assert.equal(r.made, true);
  assert.deepEqual(r.score, [90 + 100 + 20, 72]);
  r = scoreHand(mkState({ seat: 1, value: 80, suit: 0, coef: 1 }, tricks, bel));
  assert.equal(r.made, false);
  assert.deepEqual(r.score, [162 + 80 + 20, 0]);
});

test('barème : capot', () => {
  const tricks = Array.from({ length: 8 }, () => trick(0, 19));
  let r = scoreHand(mkState({ seat: 0, value: 250, suit: 0, coef: 1 }, tricks));
  assert.equal(r.capot, 0);
  assert.equal(r.made, true);
  assert.deepEqual(r.score, [152 + 100 + 250, 0]);
  const t2 = [...tricks.slice(0, 7), trick(1, 19)];
  r = scoreHand(mkState({ seat: 0, value: 250, suit: 0, coef: 1 }, t2));
  assert.equal(r.made, false);
  assert.deepEqual(r.score, [0, 162 + 250]);
});

function playRandomGame(seed) {
  const rng = new Rng(seed);
  let { state } = createGame({ target: 1000 }, rng.s);
  let steps = 0;
  while (state.phase !== 'gameEnd' && steps < 20000) {
    steps++;
    if (state.phase === 'handEnd') {
      const r = state.lastResult;
      const total = r.cardPoints[0] + r.cardPoints[1];
      assert.ok(total === 162 || total === 252 || total === 502, `total ${total}`);
      ({ state } = applyAction(state, -1, { type: 'next' }));
      continue;
    }
    const seat = currentActor(state);
    const acts = legalActions(state, seat);
    assert.ok(acts.length > 0);
    // Enchères : on passe souvent pour finir les donnes.
    let a;
    if (state.phase === 'bidding') {
      const r = rng.float();
      a = r < 0.7 ? { type: 'pass' } : rng.pick(acts.filter((x) => x.type !== 'bid' || x.value <= 160 || r > 0.98));
    } else a = rng.pick(acts);
    const view = viewFor(state, seat);
    assert.equal(view.hand.length, state.hands[seat].length);
    ({ state } = applyAction(state, seat, a));
    const all = [...state.hands.flat(), ...(state.play ? state.play.trick.map((t) => t.card) : []), ...(state.play ? state.play.tricks.flatMap((t) => t.cards.map((x) => x.card)) : [])];
    if (state.phase === 'playing' || state.phase === 'bidding') assert.equal(new Set(all).size, 32);
  }
  assert.equal(state.phase, 'gameEnd');
  return state;
}

test('parties aléatoires complètes sans état illégal', () => {
  for (let i = 0; i < 300; i++) playRandomGame('g' + i);
});
