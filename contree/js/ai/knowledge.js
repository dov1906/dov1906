// Ce qu'un joueur sait à partir de sa vue : cartes vues, absences, plafonds d'atout,
// belote annoncée. Aucune information cachée n'est utilisée.
import { suitOf, rankOf, rankStrength, teamOf, trickPower, RK, RQ } from '../engine/cards.js';
import { winningIndex } from '../engine/rules.js';
import { RULES } from '../engine/ruleset.js';

export const ALL = 0xffffffff | 0;

/**
 * Analyse la vue. Retourne :
 *  me, trump, hand, played (Set), unseen (cartes ni en main ni jouées),
 *  voids[seat][suit], trumpCap[seat] (force max d'atout possible, 7 = aucune limite, -1 = aucun atout),
 *  forced[seat] (cartes que ce joueur détient forcément), originalPlayed[seat] (cartes déjà jouées par lui),
 *  counts, noBelote[seat] (a joué R/D d'atout sans annoncer).
 */
export function analyse(view) {
  const me = view.seat;
  const trump = view.contract ? view.contract.suit : -1;
  const hand = [...view.hand];
  const played = new Set();
  const playedBy = [[], [], [], []];
  const voids = [0, 1, 2, 3].map(() => [false, false, false, false]);
  const trumpCap = [7, 7, 7, 7];
  const forced = [[], [], [], []];
  const noBelote = [false, false, false, false];

  const tricks = view.play ? [...view.play.tricks.map((t) => t.cards), view.play.trick] : [];
  for (const cards of tricks) {
    for (let i = 0; i < cards.length; i++) {
      const { seat, card } = cards[i];
      played.add(card);
      playedBy[seat].push(card);
      if (i === 0 || trump < 0) continue;
      const before = cards.slice(0, i);
      const led = suitOf(before[0].card);
      let hiTrump = -1;
      for (const t of before) if (suitOf(t.card) === trump) hiTrump = Math.max(hiTrump, rankStrength(t.card, trump));
      const s = suitOf(card);
      if (s !== led) {
        voids[seat][led] = true;
        if (led === trump) continue;
        const w = before[winningIndex(before, trump)];
        const partnerWins = teamOf(w.seat) === teamOf(seat);
        if (partnerWins) continue;
        if (s !== trump) {
          // Sans sous-coupe obligatoire, défausser sur une coupe adverse dit seulement « pas d'atout
          // plus fort » ; sur une carte non coupée, il fallait couper : plus d'atout.
          if (hiTrump >= 0 && !RULES.sousCoupe) trumpCap[seat] = Math.min(trumpCap[seat], hiTrump);
          else voids[seat][trump] = true;
        } else if (hiTrump >= 0 && rankStrength(card, trump) < hiTrump) {
          trumpCap[seat] = Math.min(trumpCap[seat], hiTrump);
        }
      } else if (s === trump && hiTrump >= 0 && rankStrength(card, trump) < hiTrump) {
        // atout demandé, n'a pas monté : pas d'atout plus fort que hiTrump
        trumpCap[seat] = Math.min(trumpCap[seat], hiTrump);
      }
    }
  }

  // Belote annoncée : le détenteur possède l'autre carte.
  const bel = view.play?.belote;
  if (bel && bel.state === 1 && trump >= 0) {
    const k = trump * 8 + RK, q = trump * 8 + RQ;
    const other = played.has(k) ? q : k;
    if (!played.has(other) && bel.seat !== me) forced[bel.seat].push(other);
  }
  // Roi ou dame d'atout joué sans annonce : ce joueur n'a (probablement) pas l'autre.
  if (trump >= 0) {
    for (let s = 0; s < 4; s++) {
      if (bel && bel.seat === s) continue;
      if (playedBy[s].some((c) => suitOf(c) === trump && (rankOf(c) === RK || rankOf(c) === RQ))) noBelote[s] = true;
    }
  }

  const mine = new Set(hand);
  const unseen = [];
  for (let c = 0; c < 32; c++) if (!mine.has(c) && !played.has(c)) unseen.push(c);

  return {
    me, trump, hand, played, playedBy, unseen, voids, trumpCap, forced, noBelote,
    counts: [...view.counts],
  };
}

/** Le joueur `seat` peut-il détenir la carte `card` d'après les contraintes strictes ? */
export function canHold(k, seat, card) {
  const s = suitOf(card);
  if (k.voids[seat][s]) return false;
  if (s === k.trump && rankStrength(card, k.trump) > k.trumpCap[seat]) return false;
  return true;
}

/** Carte maîtresse de chaque couleur parmi les cartes non jouées (y compris les miennes). */
export function masters(k) {
  const res = [-1, -1, -1, -1];
  for (let s = 0; s < 4; s++) {
    let best = -1, bs = -1;
    for (let r = 0; r < 8; r++) {
      const c = s * 8 + r;
      if (k.played.has(c)) continue;
      const st = rankStrength(c, k.trump);
      if (st > bs) { bs = st; best = c; }
    }
    res[s] = best;
  }
  return res;
}

export { trickPower };
