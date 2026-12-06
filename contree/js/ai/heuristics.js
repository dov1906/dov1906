// Jeu de la carte par heuristiques (niveau « Confirmé », et repli rapide).
import { suitOf, rankStrength, cardPoints, teamOf, partnerOf } from '../engine/cards.js';
import { winningIndex } from '../engine/rules.js';
import { analyse, canHold } from './knowledge.js';

/** Contexte de jeu commun. */
export function playContext(view) {
  const k = analyse(view);
  const trump = k.trump;
  const me = view.seat;
  const takerTeam = teamOf(view.contract.seat);
  const myTeam = teamOf(me);
  const trick = view.play.trick;
  const unseen = new Set(k.unseen);
  return { view, k, trump, me, takerTeam, myTeam, isTaker: takerTeam === myTeam, trick, unseen, partner: partnerOf(me) };
}

export const str = (c, t) => rankStrength(c, t);

/** Aucune carte inconnue plus forte dans la couleur ? */
export function isMaster(ctx, c) {
  const s = suitOf(c);
  for (let r = 0; r < 8; r++) {
    const d = s * 8 + r;
    if (ctx.unseen.has(d) && str(d, ctx.trump) > str(c, ctx.trump)) return false;
  }
  return true;
}

export function unseenIn(ctx, suit) {
  let n = 0;
  for (let r = 0; r < 8; r++) if (ctx.unseen.has(suit * 8 + r)) n++;
  return n;
}

/** Le joueur `seat` pourrait-il détenir de l'atout ? */
export function mayHaveTrump(ctx, seat) {
  if (ctx.k.voids[seat][ctx.trump]) return false;
  for (let r = 0; r < 8; r++) {
    const c = ctx.trump * 8 + r;
    if (ctx.unseen.has(c) && canHold(ctx.k, seat, c)) return true;
  }
  return false;
}

/** Probablement sans la couleur `suit` ? */
export function likelyVoid(ctx, seat, suit) {
  if (ctx.k.voids[seat][suit]) return true;
  return unseenIn(ctx, suit) === 0;
}

/** `seat` peut-il battre `card` dans un pli de couleur `led` ? */
export function couldBeat(ctx, seat, card, led) {
  const t = ctx.trump;
  const k = ctx.k;
  const s = suitOf(card);
  const ledUnseen = unseenIn(ctx, led);
  const voidLed = likelyVoid(ctx, seat, led) || (led !== t && ledUnseen <= 1 && ctx.trick.length <= 1);
  if (s === t) {
    if (led !== t && !voidLed) return false;
    for (let r = 0; r < 8; r++) {
      const d = t * 8 + r;
      if (ctx.unseen.has(d) && str(d, t) > str(card, t) && canHold(k, seat, d)) return true;
    }
    return false;
  }
  // carte de la couleur demandée (non atout)
  if (!k.voids[seat][led]) {
    for (let r = 0; r < 8; r++) {
      const d = led * 8 + r;
      if (ctx.unseen.has(d) && str(d, t) > str(card, t) && canHold(k, seat, d)) return true;
    }
  }
  if (voidLed && mayHaveTrump(ctx, seat)) return true;
  return false;
}

/** Après mon coup, `card` posée par le camp `team` restera-t-elle maîtresse du pli ? */
export function secure(ctx, card, team) {
  const trick = ctx.trick;
  const led = trick.length ? suitOf(trick[0].card) : suitOf(card);
  const pos = trick.length; // ma position
  for (let i = pos + 1; i < 4; i++) {
    const seat = (ctx.me + (i - pos)) & 3;
    if (teamOf(seat) === team) continue;
    if (couldBeat(ctx, seat, card, led)) return false;
  }
  return true;
}

export function beats(c, win, led, trump) {
  const sc = suitOf(c), sw = suitOf(win);
  if (sc === trump) return sw !== trump || str(c, trump) > str(win, trump);
  if (sc === led && sw === led) return str(c, trump) > str(win, trump);
  return false;
}

export const byAsc = (f) => (a, b) => f(a) - f(b);

/** Coût de perdre une carte (pour les défausses). */
export function keepValue(ctx, c) {
  const t = ctx.trump;
  let v = cardPoints(c, t);
  if (suitOf(c) === t) v += 25 + str(c, t) * 3;
  if (isMaster(ctx, c)) v += 15;
  return v;
}

/** Choix d'une défausse (on ne gagne pas le pli). */
export function discardLow(ctx, cards) {
  const hand = ctx.view.hand;
  const len = (s) => hand.filter((c) => suitOf(c) === s).length;
  return [...cards].sort(byAsc((c) => {
    let v = keepValue(ctx, c) * 2;
    const s = suitOf(c);
    // garder la petite carte qui protège un dix non maître
    const ten = s * 8 + 3;
    if (s !== ctx.trump && hand.includes(ten) && !isMaster(ctx, ten) && len(s) === 2 && c !== ten) v += 12;
    v += len(s) * 0.5; // préférer se défausser des couleurs courtes (créer une coupe)
    if (s !== ctx.trump && len(s) === 1) v -= 1.5;
    return v;
  }))[0];
}

/** Charger : donner des points au partenaire maître. */
export function discardHigh(ctx, cards) {
  return [...cards].sort(byAsc((c) => {
    const t = ctx.trump;
    let v = -cardPoints(c, t) * 2;
    if (suitOf(c) === t) v += 40 + str(c, t) * 4;
    if (isMaster(ctx, c) && cardPoints(c, t) >= 10) {
      // un As maître se garde, sauf si la couleur est presque épuisée
      v += unseenIn(ctx, suitOf(c)) >= 2 ? 25 : 0;
    }
    return v;
  }))[0];
}

export function cheapestWinner(ctx, cards) {
  const t = ctx.trump;
  return [...cards].sort(byAsc((c) => (suitOf(c) === t ? 100 : 0) + str(c, t) * 2 - cardPoints(c, t) * 0.1))[0];
}

/* ------------------------------------------------------------------ */

export function heuristicPlay(view, rng, level = 'confirme') {
  const legal = view.legal;
  const cards = [...new Set(legal.map((a) => a.card))];
  const pick = (card) => legal.find((a) => a.card === card && a.belote !== false) || legal.find((a) => a.card === card);
  if (cards.length === 1) return pick(cards[0]);
  if (level === 'debutant') return pick(beginnerCard(view, cards, rng));
  const ctx = playContext(view);
  const card = ctx.trick.length === 0 ? leadCard(ctx, cards) : followCard(ctx, cards);
  return pick(card);
}

function beginnerCard(view, cards, rng) {
  const t = view.contract.suit;
  if (rng.float() < 0.25) return rng.pick(cards);
  const trick = view.play.trick;
  if (trick.length === 0) {
    const sorted = [...cards].sort((a, b) => cardPoints(b, t) - cardPoints(a, t));
    return rng.float() < 0.6 ? sorted[0] : sorted[sorted.length - 1];
  }
  const led = suitOf(trick[0].card);
  const win = trick[winningIndex(trick, t)];
  const winners = cards.filter((c) => beats(c, win.card, led, t));
  if (winners.length && teamOf(win.seat) !== teamOf(view.seat)) {
    return winners.sort((a, b) => str(b, t) - str(a, t))[0];
  }
  return [...cards].sort((a, b) => cardPoints(a, t) - cardPoints(b, t))[0];
}

export function leadCard(ctx, cards) {
  const t = ctx.trump;
  const myTrumps = cards.filter((c) => suitOf(c) === t).sort((a, b) => str(b, t) - str(a, t));
  const side = cards.filter((c) => suitOf(c) !== t);
  const opps = [(ctx.me + 1) & 3, (ctx.me + 3) & 3];
  const oppTrump = opps.some((s) => mayHaveTrump(ctx, s));
  const contract = ctx.view.contract;

  const safeSide = (c) => {
    // un adversaire qui coupe ?
    return !opps.some((s) => likelyVoid(ctx, s, suitOf(c)) && mayHaveTrump(ctx, s));
  };
  const masterSide = side.filter((c) => isMaster(ctx, c) && safeSide(c))
    .sort((a, b) => cardPoints(b, t) - cardPoints(a, t));

  if (ctx.isTaker) {
    if (oppTrump && myTrumps.length) {
      if (isMaster(ctx, myTrumps[0])) return myTrumps[0];
      const low = myTrumps[myTrumps.length - 1];
      const iAmTaker = contract.seat === ctx.me;
      // tirer les atouts avec une petite carte (pas le 9 ou l'As non maîtres)
      if (cardPoints(low, t) <= 4 && (iAmTaker || myTrumps.length >= 2 || !ctx.k.voids[ctx.partner][t])) return low;
    }
    if (masterSide.length) return masterSide[0];
    // Partenaire preneur : jouer atout pour lui s'il en reste chez l'adversaire
    if (myTrumps.length && oppTrump && contract.seat === ctx.partner) {
      const low = myTrumps[myTrumps.length - 1];
      if (cardPoints(low, t) <= 4) return low;
    }
    if (!oppTrump && myTrumps.length && side.length === 0) return myTrumps[0];
    return lowLead(ctx, side.length ? side : cards);
  }
  // Défense
  if (masterSide.length) return masterSide[0];
  // couleur annoncée par le partenaire
  const pBid = ctx.view.bidding?.history?.filter((h) => h.seat === ctx.partner && h.type === 'bid' && h.suit !== t).pop();
  if (pBid) {
    const inSuit = side.filter((c) => suitOf(c) === pBid.suit);
    if (inSuit.length) return lowLead(ctx, inSuit);
  }
  // Atout maître en défense : tirer pour protéger nos points quand le preneur coupe
  if (myTrumps.length && isMaster(ctx, myTrumps[0]) && side.length === 0) return myTrumps[0];
  if (side.length) return lowLead(ctx, side);
  return myTrumps[myTrumps.length - 1];
}

/** Entame d'une petite carte, en évitant de dégarnir un dix. */
export function lowLead(ctx, cards) {
  const t = ctx.trump;
  const hand = ctx.view.hand;
  const opps = [(ctx.me + 1) & 3, (ctx.me + 3) & 3];
  return [...cards].sort(byAsc((c) => {
    const s = suitOf(c);
    let v = cardPoints(c, t) * 2;
    if (s === t) v += 30;
    const ten = s * 8 + 3, ace = s * 8 + 7;
    if (s !== t && hand.includes(ten) && !hand.includes(ace) && ctx.unseen.has(ace)) v += 10;
    // couleur où un adversaire coupe : à éviter (sauf s'il n'a plus d'atout)
    if (opps.some((o) => likelyVoid(ctx, o, s) && mayHaveTrump(ctx, o))) v += 18;
    // couleur où mon partenaire coupe : intéressant quand on a la main
    if (s !== t && likelyVoid(ctx, ctx.partner, s) && mayHaveTrump(ctx, ctx.partner)) v -= 8;
    const len = hand.filter((x) => suitOf(x) === s).length;
    v -= len * 1.5;
    return v;
  }))[0];
}

export function followCard(ctx, cards) {
  const t = ctx.trump;
  const trick = ctx.trick;
  const led = suitOf(trick[0].card);
  const wi = winningIndex(trick, t);
  const win = trick[wi];
  const partnerWins = teamOf(win.seat) === ctx.myTeam;
  const last = trick.length === 3;
  const trickPts = trick.reduce((s, x) => s + cardPoints(x.card, t), 0);
  const winners = cards.filter((c) => beats(c, win.card, led, t));

  if (partnerWins) {
    if (last || secure(ctx, win.card, ctx.myTeam)) return discardHigh(ctx, cards);
    // partenaire en danger : reprendre sûrement si ça vaut le coup
    const safeWin = winners.filter((c) => secure(ctx, c, ctx.myTeam));
    if (safeWin.length && trickPts >= 10) return cheapestWinner(ctx, safeWin);
    return discardLow(ctx, cards);
  }

  if (winners.length) {
    if (last) {
      // gagner au moindre coût ; avec un atout seulement si le pli vaut quelque chose
      const nonTrump = winners.filter((c) => suitOf(c) !== t);
      if (nonTrump.length) return [...nonTrump].sort(byAsc((c) => str(c, t)))[0];
      const allTrumps = cards.every((c) => suitOf(c) === t);
      if (trickPts >= 5 || allTrumps) return cheapestWinner(ctx, winners);
      return discardLow(ctx, cards);
    }
    const safeWin = winners.filter((c) => secure(ctx, c, ctx.myTeam));
    if (safeWin.length) {
      // Prendre avec la carte sûre la moins chère, mais un As maître se joue volontiers.
      return [...safeWin].sort(byAsc((c) => (suitOf(c) === t ? 60 : 0) + str(c, t) * 2 - cardPoints(c, t)))[0];
    }
    // Personne de sûr : le partenaire joue encore après ? alors on peut économiser.
    const allForced = cards.every((c) => winners.includes(c));
    if (allForced) return cheapestWinner(ctx, winners);
    return discardLow(ctx, cards);
  }
  return discardLow(ctx, cards);
}
