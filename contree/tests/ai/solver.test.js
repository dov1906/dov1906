import test from 'node:test';
import assert from 'node:assert/strict';
import { Solver, maskOf } from '../../js/ai/solver.js';
import { legalCards, winningIndex } from '../../js/engine/rules.js';
import { cardPoints, fullDeck } from '../../js/engine/cards.js';
import { Rng } from '../../js/engine/rng.js';

// Minimax naïf (sans élagage), règles du moteur.
function brute(hands, trick, seat, trump, maxTeam, mode) {
  if (hands.every((h) => h.length === 0) && trick.length === 0) return 0;
  const legal = legalCards(hands[seat], trick, trump, seat);
  const maxing = (seat & 1) === maxTeam;
  let best = maxing ? -Infinity : Infinity;
  for (const c of legal) {
    const nh = hands.map((h, i) => (i === seat ? h.filter((x) => x !== c) : h));
    const nt = [...trick, { seat, card: c }];
    let v;
    if (nt.length === 4) {
      const w = nt[winningIndex(nt, trump)].seat;
      const last = nh.every((h) => h.length === 0);
      const pts = nt.reduce((s, t) => s + cardPoints(t.card, trump), 0) + (last ? 10 : 0);
      const g = (w & 1) === maxTeam ? (mode === 'points' ? pts : 1) : 0;
      v = g + brute(nh, [], w, trump, maxTeam, mode);
    } else v = brute(nh, nt, (seat + 1) & 3, trump, maxTeam, mode);
    best = maxing ? Math.max(best, v) : Math.min(best, v);
  }
  return best;
}

function randomEndgame(rng, n) {
  const deck = rng.shuffle(fullDeck());
  return [0, 1, 2, 3].map((i) => deck.slice(i * n, i * n + n));
}

test('solveur = minimax naïf sur des fins de partie (2-3 plis)', () => {
  const rng = new Rng('solver');
  const s = new Solver();
  for (let k = 0; k < 300; k++) {
    const n = 2 + (k % 2);
    const hands = randomEndgame(rng, n);
    const trump = rng.int(4), leader = rng.int(4), maxTeam = rng.int(2);
    const mode = k % 3 === 0 ? 'tricks' : 'points';
    s.setup(trump, maxTeam, mode);
    const v = s.solve(hands.map(maskOf), leader);
    assert.equal(v, brute(hands, [], leader, trump, maxTeam, mode), `cas ${k}`);
  }
});

test('evaluateMoves = minimax naïf en milieu de pli', () => {
  const rng = new Rng('solver2');
  const s = new Solver();
  for (let k = 0; k < 200; k++) {
    const hands = randomEndgame(rng, 3);
    const trump = rng.int(4), leader = rng.int(4), maxTeam = rng.int(2);
    // jouer 1 ou 2 cartes du premier pli
    const trick = [];
    let seat = leader;
    const np = 1 + (k % 3);
    for (let i = 0; i < np; i++) {
      const c = rng.pick(legalCards(hands[seat], trick, trump, seat));
      hands[seat] = hands[seat].filter((x) => x !== c);
      trick.push({ seat, card: c });
      seat = (seat + 1) & 3;
    }
    s.setup(trump, maxTeam, 'points');
    const res = s.evaluateMoves(hands.map(maskOf), trick, seat);
    const legal = legalCards(hands[seat], trick, trump, seat);
    assert.equal(res.length, legal.length);
    for (const r of res) {
      const nh = hands.map((h, i) => (i === seat ? h.filter((x) => x !== r.card) : h));
      const nt = [...trick, { seat, card: r.card }];
      let expect;
      if (nt.length === 4) {
        const w = nt[winningIndex(nt, trump)].seat;
        const last = nh.every((h) => h.length === 0);
        const pts = nt.reduce((a, t) => a + cardPoints(t.card, trump), 0) + (last ? 10 : 0);
        expect = ((w & 1) === maxTeam ? pts : 0) + brute(nh, [], w, trump, maxTeam, 'points');
      } else expect = brute(nh, nt, (seat + 1) & 3, trump, maxTeam, 'points');
      assert.equal(r.value, expect, `cas ${k}`);
    }
  }
});
