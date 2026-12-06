// Niveau Expert « humain » : joue en direct, comme un très bon joueur, sans simuler de donnes.
// Il sait ce qui est tombé, qui ne peut plus fournir ou n'a plus d'atout, ce que disent les enchères,
// et en fin de donne, quand le compte lui dit exactement où sont les cartes, il joue la fin à coup sûr.
// Tout part de sa vue : il ne voit jamais les cartes des autres.
import { suitOf, teamOf } from '../engine/cards.js';
import { winningIndex } from '../engine/rules.js';
import { canHold } from './knowledge.js';
import { Solver, maskOf } from './solver.js';
import {
  playContext, isMaster, mayHaveTrump, likelyVoid, secure, beats, str, byAsc,
  discardLow, cheapestWinner, leadCard, lowLead, followCard,
} from './heuristics.js';

let solver = null;

/** Drapeaux des améliorations (pour les mesurer une à une avec tools/selfplay.js). */
export const DEFAULT_FLAGS = { endgame: true, readDiscards: true, partnerTrump: true, cheapRuff: true, keepLastTrump: true };

export function humanPlay(view, rng, flags = {}) {
  const f = { ...DEFAULT_FLAGS, ...flags };
  const legal = view.legal;
  const cards = [...new Set(legal.map((a) => a.card))];
  const pick = (card) => legal.find((a) => a.card === card && a.belote !== false) || legal.find((a) => a.card === card);
  if (cards.length === 1) return pick(cards[0]);
  const ctx = playContext(view);
  ctx.flags = f;
  // Diagnostic uniquement (tools/selfplay.js) : la Machine joue d'un seul côté, pour mesurer où est l'écart.
  if ((f.oracleTaker && ctx.isTaker) || (f.oracleDef && !ctx.isTaker)) return f.oracle(view, rng);
  if (f.endgame) {
    const c = knownEnding(ctx, cards);
    if (c !== null) return pick(c);
  }
  const card = ctx.trick.length === 0 ? expertLead(ctx, cards) : expertFollow(ctx, cards);
  return pick(card);
}

/* ------------------------------------------------------------------ */
/* Fin de donne comptée                                                 */
/* ------------------------------------------------------------------ */

/**
 * Où sont les cartes, si le compte le dit sans ambiguïté (absences connues, nombre de cartes de chacun).
 * Renvoie les mains de tous les joueurs, ou null s'il reste un doute.
 */
export function deduceHands(ctx) {
  const k = ctx.k;
  const me = ctx.me;
  const left = [0, 1, 2, 3].map((s) => (s === me ? 0 : k.counts[s] - k.forced[s].filter((c) => ctx.unseen.has(c)).length));
  const hands = [0, 1, 2, 3].map((s) => (s === me ? [...ctx.view.hand] : k.forced[s].filter((c) => ctx.unseen.has(c))));
  let todo = [...ctx.unseen].filter((c) => !hands.some((h) => h.includes(c)));
  for (let guard = 0; guard < 40 && todo.length; guard++) {
    let changed = false;
    const holders = new Map(todo.map((c) => [c, [0, 1, 2, 3].filter((s) => s !== me && left[s] > 0 && canHold(k, s, c))]));
    for (const [c, hs] of holders) {
      if (hs.length === 0) return null;
      if (hs.length === 1) { hands[hs[0]].push(c); left[hs[0]]--; changed = true; }
    }
    todo = todo.filter((c) => holders.get(c).length !== 1);
    // Un joueur qui doit encore recevoir autant de cartes qu'il en peut tenir : il les a toutes.
    for (const s of [0, 1, 2, 3]) {
      if (s === me || left[s] === 0) continue;
      const can = todo.filter((c) => canHold(k, s, c));
      if (can.length === left[s]) {
        for (const c of can) hands[s].push(c);
        left[s] = 0;
        todo = todo.filter((c) => !can.includes(c));
        changed = true;
      }
    }
    if (!changed) break;
  }
  return todo.length ? null : hands;
}

function knownEnding(ctx, cards) {
  const v = ctx.view;
  const tricksLeft = 8 - v.play.tricks.length;
  if (tricksLeft > 5) return null;
  const hands = deduceHands(ctx);
  if (!hands) return null;
  const c = v.contract;
  if (c.value > 160) return null;
  solver ||= new Solver();
  solver.setup(c.suit, teamOf(c.seat), 'points', c.seat);
  const res = solver.evaluateMoves(hands.map(maskOf), v.play.trick, v.seat, null, 0);
  const sign = teamOf(v.seat) === teamOf(c.seat) ? 1 : -1;
  let best = null, bv = -Infinity;
  for (const { card, value } of res) {
    if (!cards.includes(card)) continue;
    if (sign * value > bv) { bv = sign * value; best = card; }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Entame et jeu en cours de pli                                        */
/* ------------------------------------------------------------------ */

const RA = 7, R10 = 3;

/** Cartes d'une couleur déjà jouées ? */
const suitPlayed = (ctx, s) => [...ctx.k.played].some((c) => suitOf(c) === s);

/** Les adversaires ont-ils montré une absence ou une coupe dans cette couleur ? */
function oppsMayRuff(ctx, s) {
  return [(ctx.me + 1) & 3, (ctx.me + 3) & 3].some((o) => likelyVoid(ctx, o, s) && mayHaveTrump(ctx, o));
}

/** Couleurs dont le partenaire s'est défaussé (il n'en veut pas). */
function partnerRefused(ctx) {
  const t = ctx.trump;
  const out = new Set();
  for (const tr of [...ctx.view.play.tricks.map((x) => x.cards), ctx.trick]) {
    if (!tr.length) continue;
    const led = suitOf(tr[0].card);
    for (const { seat, card } of tr.slice(1)) {
      if (seat !== ctx.partner) continue;
      const s = suitOf(card);
      if (s !== led && s !== t) out.add(s);
    }
  }
  return out;
}

function expertLead(ctx, cards) {
  const f = ctx.flags;
  const t = ctx.trump;
  const myTrumps = cards.filter((c) => suitOf(c) === t).sort((a, b) => str(b, t) - str(a, t));
  const side = cards.filter((c) => suitOf(c) !== t);
  const oppTrump = [(ctx.me + 1) & 3, (ctx.me + 3) & 3].some((o) => mayHaveTrump(ctx, o));
  // Preneur sans l'atout maître : encaisser d'abord ses as dans les couleurs pas encore jouées,
  // avant que l'adversaire ne prenne la main à l'atout et ne fasse couper.
  if (f.aceFirst && ctx.isTaker && ctx.view.contract.seat === ctx.me && myTrumps.length && oppTrump && !isMaster(ctx, myTrumps[0])) {
    const aces = side.filter((c) => (c & 7) === RA && !suitPlayed(ctx, suitOf(c)) && !oppsMayRuff(ctx, suitOf(c)));
    if (aces.length) return aces[0];
  }
  // Preneur : si les adversaires n'ont plus qu'un atout et qu'il est plus fort que les miens,
  // ne pas le leur faire tomber avec un des miens : jouer ses couleurs, ils couperont quand ils pourront.
  if (f.lastTrump && ctx.isTaker && myTrumps.length && oppTrump && !isMaster(ctx, myTrumps[0])) {
    const out = [...ctx.unseen].filter((c) => suitOf(c) === t);
    if (out.length === 1 && str(out[0], t) > str(myTrumps[0], t) && side.length) return leadCard(ctx, side);
  }
  // Partenaire du preneur : jouer atout pour lui d'abord (avant ses as), s'il en reste chez l'adversaire.
  if (f.partnerTrump && ctx.isTaker && ctx.view.contract.seat === ctx.partner && myTrumps.length && oppTrump) {
    const low = myTrumps[myTrumps.length - 1];
    if (isMaster(ctx, myTrumps[0])) return myTrumps[0];
    if ((low & 7) !== 4 && (low & 7) !== 2) return low; // pas le valet ni le 9
  }
  // Preneur sans l'atout maître : on ne tire atout que si on peut épuiser ceux des adversaires
  // (compte des atouts dehors). Sinon on encaisse ses maîtres avant qu'ils ne coupent.
  if (f.trumpCount && ctx.isTaker && ctx.view.contract.seat === ctx.me && myTrumps.length && oppTrump && !isMaster(ctx, myTrumps[0]) && side.length) {
    const opps = [(ctx.me + 1) & 3, (ctx.me + 3) & 3];
    const theirs = [...ctx.unseen].filter((c) => suitOf(c) === t && opps.some((o) => canHold(ctx.k, o, c))).length;
    if (myTrumps.length < theirs + (f.trumpCount === 2 ? 1 : 0)) {
      const masters = side.filter((c) => isMaster(ctx, c) && !oppsMayRuff(ctx, suitOf(c))).sort((x, y) => (y & 7) - (x & 7));
      if (masters.length) return masters[0];
      if (f.trumpCountSide) return leadCard(ctx, side);
    }
  }
  // Preneur : ne pas entamer son dernier petit atout (non maître) : il servira à couper.
  if (f.keepLastTrump && ctx.isTaker && myTrumps.length === 1 && !isMaster(ctx, myTrumps[0]) && side.length) {
    const c = leadCard(ctx, cards);
    if (suitOf(c) === t) return leadCard(ctx, side);
    return c;
  }
  // Défense : éviter d'entamer dans une couleur annoncée par un adversaire (il y a l'as ou le 10).
  if (f.avoidOppSuit && !ctx.isTaker && side.length) {
    const oppSuits = new Set(ctx.view.bidding.history.filter((e) => e.type === 'bid' && teamOf(e.seat) !== ctx.myTeam && e.suit !== t).map((e) => e.suit));
    const c = leadCard(ctx, cards);
    if (oppSuits.has(suitOf(c)) && !isMaster(ctx, c)) {
      const others = side.filter((x) => !oppSuits.has(suitOf(x)));
      if (others.length) return leadCard(ctx, [...others, ...myTrumps]);
    }
  }
  // Défense : ne pas rejouer une couleur dont le partenaire s'est défaussé.
  if (f.readDiscards && !ctx.isTaker && side.length) {
    const refused = partnerRefused(ctx);
    if (refused.size) {
      const c = leadCard(ctx, cards);
      if (refused.has(suitOf(c)) && !isMaster(ctx, c)) {
        const others = side.filter((x) => !refused.has(suitOf(x)));
        if (others.length) return leadCard(ctx, [...others, ...myTrumps]);
      }
      return c;
    }
  }
  return leadCard(ctx, cards);
}

function expertFollow(ctx, cards) {
  const f = ctx.flags;
  const t = ctx.trump;
  const c = followCard(ctx, cards);
  // Couper (ou monter) au plus juste : un atout maître gagne de toute façon plus tard,
  // inutile de le dépenser si un petit atout prend sans risque.
  if (f.cheapRuff && suitOf(c) === t) {
    const trick = ctx.trick;
    const led = suitOf(trick[0].card);
    const win = trick[winningIndex(trick, t)];
    if (teamOf(win.seat) !== ctx.myTeam || led !== t) {
      const cheaper = cards.filter((x) => suitOf(x) === t && str(x, t) < str(c, t) && beats(x, win.card, led, t) && secure(ctx, x, ctx.myTeam));
      if (cheaper.length) return cheaper.sort((a, b) => str(a, t) - str(b, t))[0];
    }
  }
  return c;
}

export { suitOf, winningIndex, isMaster, mayHaveTrump, likelyVoid, secure, beats, str, byAsc, discardLow, cheapestWinner, lowLead };
