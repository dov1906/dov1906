import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreDiff } from '../../js/ai/expert.js';
import { normalCdf, realEstimate, openEstimate, decideBid } from '../../js/ai/bidding.js';
import { cardId } from '../../js/engine/cards.js';
import { Rng } from '../../js/engine/rng.js';

test('scoreDiff suit le barème du moteur', () => {
  // contrat 100 réussi avec 110 points, non contré
  assert.equal(scoreDiff({ myTeam: 0, takerTeam: 0, value: 100, coef: 1, takerPts: 110, beloteTeam: -1, made: true }), (110 + 100) - 52);
  // chuté
  assert.equal(scoreDiff({ myTeam: 1, takerTeam: 0, value: 120, coef: 1, takerPts: 90, beloteTeam: -1, made: false }), 162 + 120);
  // contré réussi
  assert.equal(scoreDiff({ myTeam: 0, takerTeam: 0, value: 100, coef: 2, takerPts: 110, beloteTeam: 1, made: true }), 110 + 200 - 20);
});

test('outils statistiques', () => {
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(normalCdf(1.96) - 0.975) < 1e-3);
});

const c = (s, r) => cardId(s, ['7', '8', '9', '10', 'V', 'D', 'R', 'A'].indexOf(r));

function bidView(hand, history = [], seat = 0, highest = null) {
  const legal = [{ type: 'pass' }];
  const min = highest ? highest.value : 0;
  for (const v of [80, 90, 100, 110, 120, 130, 140, 150, 160, 250, 500]) if (v > min) for (let s = 0; s < 4; s++) legal.push({ type: 'bid', value: v, suit: s });
  if (highest && (highest.seat & 1) !== (seat & 1)) legal.push({ type: 'contre' });
  return { phase: 'bidding', seat, dealer: 3, hand, counts: [8, 8, 8, 8], legal, bidding: { history, highest, contre: null } };
}

test('enchères : grosse main d\'atout = annonce, main faible = passe', () => {
  const strong = [c(0, 'V'), c(0, '9'), c(0, 'A'), c(0, '10'), c(1, 'A'), c(2, 'A'), c(3, '7'), c(1, '8')];
  const weak = [c(0, '7'), c(1, '8'), c(2, '9'), c(3, '7'), c(1, 'D'), c(2, '8'), c(3, '8'), c(0, '8')];
  assert.ok(realEstimate(strong, 0) > realEstimate(weak, 0));
  assert.ok(openEstimate(strong, 0) > 120);
  const a = decideBid(bidView(strong), 'confirme', new Rng('a'));
  assert.equal(a.type, 'bid');
  assert.equal(a.suit, 0);
  assert.ok(a.value >= 100);
  assert.equal(decideBid(bidView(weak), 'confirme', new Rng('b')).type, 'pass');
});
