// Moteur de partie : machine à états pure et déterministe.
// applyAction(state, seat, action) -> { state, events }  (l'état d'entrée n'est jamais modifié)
import { RULES, CAPOT, GENERALE } from './ruleset.js';
import { fullDeck, suitOf, teamOf, nextSeat, cardPoints } from './cards.js';
import { legalCards, winningIndex, hasBelote, isBeloteCard } from './rules.js';
import { nextInt, shuffleInPlace, randomSeed, seedFromString } from './rng.js';
import { scoreHand } from './scoring.js';

export const DEFAULT_CONFIG = Object.freeze({
  target: RULES.defaultTarget,
  shuffleEachDeal: false,          // réaliste : on ne bat pas les cartes entre les donnes, on coupe
  beloteCountsForContract: RULES.beloteCountsForContract,
  // Série de donnes fixées (défi) : [{ seed, dealer }]. Chaque donne est battue à neuf à partir
  // de sa graine, identique pour tout le monde ; si tout le monde passe, la donne vaut 0 ;
  // la partie s'arrête après la dernière donne, sans score cible.
  deals: null,
});

const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));

export function createGame(config = {}, seed = randomSeed(), firstDealer = null) {
  const deals = config.deals?.length ? config.deals : null;
  if (deals) { seed = seedFromString(String(deals[0].seed)); firstDealer = deals[0].dealer & 3; }
  const rng = Array.isArray(seed) ? [...seed] : seedFromString(String(seed));
  const state = {
    v: 1,
    config: { ...DEFAULT_CONFIG, ...config },
    rng,
    phase: 'bidding',
    handNo: 0,
    dealer: firstDealer ?? nextInt(rng, 4),
    hands: [[], [], [], []],
    initialHands: null,
    bidding: null,
    contract: null,
    play: null,
    scores: [0, 0],
    history: [],
    lastResult: null,
    winner: null,
    pile: null,          // cartes ramassées, pour la donne suivante
    redeals: 0,
    dealIndex: 0,
  };
  const events = [];
  startDeal(state, events, true);
  return { state, events };
}

/* ------------------------------------------------------------------ */
/* Distribution                                                         */
/* ------------------------------------------------------------------ */

function startDeal(state, events, first = false) {
  let deck;
  if (first || state.config.shuffleEachDeal || !state.pile || state.pile.length !== 32) {
    deck = shuffleInPlace(fullDeck(), state.rng);
  } else {
    deck = state.pile;
  }
  // Coupe : au moins 3 cartes de chaque côté.
  const cut = 3 + nextInt(state.rng, 27);
  deck = deck.slice(cut).concat(deck.slice(0, cut));
  const hands = [[], [], [], []];
  let k = 0;
  for (const n of [3, 2, 3]) {
    for (let i = 1; i <= 4; i++) {
      const seat = (state.dealer + i) & 3;
      for (let j = 0; j < n; j++) hands[seat].push(deck[k++]);
    }
  }
  state.handNo += 1;
  state.hands = hands;
  state.initialHands = hands.map((h) => [...h]);
  state.pile = null;
  state.phase = 'bidding';
  state.contract = null;
  state.play = null;
  state.bidding = {
    turn: nextSeat(state.dealer),
    history: [],
    highest: null,
    contre: null,
    surcontre: null,
    passes: 0,
    queue: null,
  };
  events.push({ type: 'deal', dealer: state.dealer, handNo: state.handNo, cut });
}

/* ------------------------------------------------------------------ */
/* Actions légales                                                      */
/* ------------------------------------------------------------------ */

export function currentActor(state) {
  if (state.phase === 'bidding') return state.bidding.turn;
  if (state.phase === 'playing') return state.play.turn;
  return null;
}

/** Liste des actions légales pour `seat` (vide si ce n'est pas son tour). */
export function legalActions(state, seat) {
  if (currentActor(state) !== seat) return [];
  if (state.phase === 'bidding') return legalBids(state, seat);
  if (state.phase === 'playing') return legalPlays(state, seat);
  return [];
}

export function legalBids(state, seat) {
  const b = state.bidding;
  if (b.contre !== null) return [{ type: 'pass' }, { type: 'surcontre' }];
  const acts = [{ type: 'pass' }];
  const min = b.highest ? b.highest.value : 0;
  for (const v of RULES.bidValues) {
    if (v > min) for (let s = 0; s < 4; s++) acts.push({ type: 'bid', value: v, suit: s });
  }
  if (b.highest && teamOf(b.highest.seat) !== teamOf(seat)) acts.push({ type: 'contre' });
  return acts;
}

export function legalPlays(state, seat) {
  const p = state.play;
  const trump = state.contract.suit;
  const cards = legalCards(state.hands[seat], p.trick, trump, seat);
  const acts = [];
  for (const card of cards) {
    if (p.belote && p.belote.seat === seat && p.belote.state === 0 && isBeloteCard(card, trump)) {
      acts.push({ type: 'play', card, belote: true });
      acts.push({ type: 'play', card, belote: false });
    } else {
      acts.push({ type: 'play', card });
    }
  }
  return acts;
}

export function isLegal(state, seat, action) {
  if (!action || typeof action !== 'object') return false;
  if (action.type === 'next') return state.phase === 'handEnd';
  const acts = legalActions(state, seat);
  return acts.some((a) => a.type === action.type
    && (a.value === undefined || a.value === action.value)
    && (a.suit === undefined || a.suit === action.suit)
    && (a.card === undefined || a.card === action.card)
    && (a.belote === undefined || a.belote === !!action.belote));
}

/* ------------------------------------------------------------------ */
/* Application d'une action                                             */
/* ------------------------------------------------------------------ */

export class IllegalAction extends Error {}

export function applyAction(input, seat, action) {
  if (!isLegal(input, seat, action)) {
    throw new IllegalAction(`Action illégale pour le siège ${seat} : ${JSON.stringify(action)}`);
  }
  const state = clone(input);
  const events = [];
  if (action.type === 'next') nextHand(state, events);
  else if (state.phase === 'bidding') applyBid(state, seat, action, events);
  else applyPlay(state, seat, action, events);
  return { state, events };
}

function applyBid(state, seat, action, events) {
  const b = state.bidding;
  const entry = { seat, type: action.type };
  if (action.type === 'bid') { entry.value = action.value; entry.suit = action.suit; }
  b.history.push(entry);
  events.push({ type: 'bid', ...entry });

  if (b.contre !== null) {
    // Fenêtre de surcontre : seuls les joueurs du camp preneur parlent.
    if (action.type === 'surcontre') {
      b.surcontre = seat;
      return fixContract(state, events, 4);
    }
    b.queue.shift();
    if (b.queue.length === 0) return fixContract(state, events, 2);
    b.turn = b.queue[0];
    return;
  }

  switch (action.type) {
    case 'pass': {
      b.passes += 1;
      if (!b.highest && b.passes === 4) {
        return state.config.deals ? passedOut(state, events) : redeal(state, events);
      }
      if (b.highest && b.passes === 3) return fixContract(state, events, 1);
      b.turn = nextSeat(seat);
      return;
    }
    case 'bid': {
      b.highest = { seat, value: action.value, suit: action.suit };
      b.passes = 0;
      b.turn = nextSeat(seat);
      return;
    }
    case 'contre': {
      b.contre = seat;
      b.queue = [(seat + 1) & 3, (seat + 3) & 3];
      b.turn = b.queue[0];
      return;
    }
    default:
      throw new IllegalAction('Enchère inconnue');
  }
}

function redeal(state, events) {
  events.push({ type: 'redeal', dealer: state.dealer });
  // Ramasser les mains telles quelles, puis le donneur suivant coupe et distribue.
  const order = [0, 1, 2, 3].map((i) => (state.dealer + 1 + i) & 3);
  state.pile = order.flatMap((s) => state.hands[s]);
  state.redeals += 1;
  state.dealer = nextSeat(state.dealer);
  startDeal(state, events);
}

/** Série fixée : tout le monde a passé, la donne vaut 0 pour les deux camps. */
function passedOut(state, events) {
  const result = {
    handNo: state.handNo, dealer: state.dealer, passed: true, contract: null, takerTeam: null,
    cardPoints: [0, 0], tricksWon: [0, 0], belote: null, capot: null, generale: false,
    made: null, score: [0, 0], handWinner: null,
  };
  state.bidding.turn = null;
  finishHand(state, events, result);
}

function fixContract(state, events, coef) {
  const h = state.bidding.highest;
  state.contract = { seat: h.seat, value: h.value, suit: h.suit, coef };
  state.bidding.turn = null;
  state.phase = 'playing';
  const leader = nextSeat(state.dealer);
  let belote = null;
  for (let s = 0; s < 4; s++) if (hasBelote(state.hands[s], h.suit)) belote = { seat: s, state: 0 };
  state.play = { leader, turn: leader, trick: [], tricks: [], belote };
  events.push({ type: 'contract', ...state.contract, leader });
}

function applyPlay(state, seat, action, events) {
  const p = state.play;
  const trump = state.contract.suit;
  const card = action.card;
  state.hands[seat] = state.hands[seat].filter((c) => c !== card);
  p.trick.push({ seat, card });
  const ev = { type: 'play', seat, card };
  if (p.belote && p.belote.seat === seat && isBeloteCard(card, trump)) {
    if (p.belote.state === 0) {
      p.belote.state = action.belote ? 1 : -1;
      if (action.belote) ev.announce = 'belote';
    } else if (p.belote.state === 1) {
      p.belote.state = 2;
      ev.announce = 'rebelote';
    }
  }
  events.push(ev);

  if (p.trick.length < 4) {
    p.turn = nextSeat(seat);
    return;
  }
  const wi = winningIndex(p.trick, trump);
  const winner = p.trick[wi].seat;
  const points = p.trick.reduce((s, t) => s + cardPoints(t.card, trump), 0);
  const trick = { leader: p.leader, cards: p.trick, winner, points };
  p.tricks.push(trick);
  events.push({ type: 'trick', winner, points, index: p.tricks.length - 1 });
  p.trick = [];
  p.leader = winner;
  p.turn = winner;
  if (p.tricks.length === 8) endHand(state, events);
}

function endHand(state, events) {
  const result = scoreHand(state);
  state.play.turn = null;
  finishHand(state, events, result);
}

function finishHand(state, events, result) {
  state.lastResult = result;
  state.history.push(result);
  state.scores = [state.scores[0] + result.score[0], state.scores[1] + result.score[1]];
  result.totals = [...state.scores];
  state.phase = 'handEnd';
  const deals = state.config.deals;
  if (deals) {
    if ((state.dealIndex ?? 0) >= deals.length - 1) {
      state.winner = state.scores[0] >= state.scores[1] ? 0 : 1;
    }
  } else if (state.scores[0] >= state.config.target || state.scores[1] >= state.config.target) {
    if (state.scores[0] !== state.scores[1]) state.winner = state.scores[0] > state.scores[1] ? 0 : 1;
    else state.winner = result.handWinner;
  }
  events.push({ type: 'handEnd', result, winner: state.winner });
}

function nextHand(state, events) {
  if (state.winner !== null) {
    state.phase = 'gameEnd';
    events.push({ type: 'gameEnd', winner: state.winner, scores: [...state.scores] });
    return;
  }
  if (state.config.deals) {
    // Donne suivante de la série : nouvelle graine, nouveau paquet battu.
    state.dealIndex = (state.dealIndex ?? 0) + 1;
    const d = state.config.deals[state.dealIndex];
    state.rng = seedFromString(String(d.seed));
    state.dealer = d.dealer & 3;
    state.pile = null;
    return startDeal(state, events, true);
  }
  // Ramassage : les plis de chaque équipe, une pile sur l'autre.
  const piles = [[], []];
  for (const t of state.play.tricks) piles[teamOf(t.winner)].push(...t.cards.map((x) => x.card));
  const firstPile = nextInt(state.rng, 2);
  state.pile = [...piles[firstPile], ...piles[1 - firstPile]];
  state.dealer = nextSeat(state.dealer);
  startDeal(state, events);
}

/* ------------------------------------------------------------------ */
/* Aides                                                                */
/* ------------------------------------------------------------------ */

export function trickPointsByTeam(state) {
  const pts = [0, 0];
  if (!state.play) return pts;
  for (const t of state.play.tricks) pts[teamOf(t.winner)] += t.points;
  return pts;
}

export function contractLabelValue(value) {
  if (value === CAPOT) return 'Capot';
  if (value === GENERALE) return 'Générale';
  return String(value);
}

export { suitOf };
