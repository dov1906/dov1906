// Règles du jeu de la carte : cartes jouables et gagnant du pli.
import { suitOf, rankOf, trickPower, teamOf, RK, RQ } from './cards.js';
import { RULES } from './ruleset.js';

/** Indice (dans `trick`) de la carte qui remporte actuellement le pli. */
export function winningIndex(trick, trump) {
  if (trick.length === 0) return -1;
  const led = suitOf(trick[0].card);
  let best = 0, bestPow = trickPower(trick[0].card, led, trump);
  for (let i = 1; i < trick.length; i++) {
    const p = trickPower(trick[i].card, led, trump);
    if (p > bestPow) { bestPow = p; best = i; }
  }
  return best;
}

/**
 * Cartes jouables pour `seat` qui a `hand`, dans le pli en cours `trick` ([{seat, card}]).
 * Règles :
 *  - atout demandé : fournir, et monter si possible (même sur le partenaire) ;
 *  - autre couleur demandée : fournir ; sinon, si le partenaire est maître, carte libre ;
 *    sinon couper si possible, en surcoupant si possible ; si on ne peut pas surcouper, carte libre
 *    (RULES.sousCoupe = true : obligation de sous-couper, règle officielle) ;
 *  - sans atout en main et sans la couleur : carte libre.
 */
export function legalCards(hand, trick, trump, seat) {
  if (trick.length === 0) return [...hand];
  const led = suitOf(trick[0].card);
  const follow = hand.filter((c) => suitOf(c) === led);
  const trumps = hand.filter((c) => suitOf(c) === trump);
  const highestTrump = maxTrumpPower(trick, trump);

  if (led === trump) {
    if (follow.length === 0) return [...hand];
    const higher = follow.filter((c) => trickPower(c, led, trump) > highestTrump);
    return higher.length ? higher : follow;
  }
  if (follow.length) return follow;

  const win = trick[winningIndex(trick, trump)];
  if (teamOf(win.seat) === teamOf(seat)) return [...hand];
  if (trumps.length === 0) return [...hand];
  if (highestTrump < 0) return trumps;
  const over = trumps.filter((c) => trickPower(c, led, trump) > highestTrump);
  if (over.length) return over;
  return RULES.sousCoupe ? trumps : [...hand];
}

function maxTrumpPower(trick, trump) {
  let m = -1;
  for (const t of trick) if (suitOf(t.card) === trump) m = Math.max(m, trickPower(t.card, trump, trump));
  return m;
}

/** Le joueur détient-il Roi et Dame d'atout ? */
export function hasBelote(hand, trump) {
  return hand.includes(trump * 8 + RK) && hand.includes(trump * 8 + RQ);
}

export function isBeloteCard(card, trump) {
  return suitOf(card) === trump && (rankOf(card) === RK || rankOf(card) === RQ);
}
