// Décompte d'une donne (mode Contrée).
import { RULES, CAPOT, GENERALE } from './ruleset.js';
import { teamOf } from './cards.js';

/**
 * Calcule le résultat d'une donne terminée (8 plis joués).
 * Retourne { handNo, dealer, contract, takerTeam, cardPoints:[a,b], belote:{team}|null,
 *            capot:team|null, generale:boolean, made, score:[a,b], handWinner }
 */
export function scoreHand(state) {
  const { contract, play } = state;
  const takerTeam = teamOf(contract.seat);
  const defTeam = 1 - takerTeam;
  const tricks = play.tricks;

  const cardPts = [0, 0];
  const tricksWon = [0, 0];
  for (const t of tricks) {
    cardPts[teamOf(t.winner)] += t.points;
    tricksWon[teamOf(t.winner)] += 1;
  }
  const last = tricks[tricks.length - 1];
  const lastTeam = teamOf(last.winner);
  let capot = null;
  if (tricksWon[0] === 8) capot = 0;
  if (tricksWon[1] === 8) capot = 1;
  const generale = tricks.every((t) => t.winner === contract.seat);

  let der = RULES.dixDeDer;
  if (capot !== null) der = RULES.capotDixDeDer;
  if (contract.value === GENERALE && generale) der = RULES.generaleDixDeDer;
  cardPts[lastTeam] += der;

  let beloteTeam = null;
  if (play.belote && play.belote.state === 2) beloteTeam = teamOf(play.belote.seat);
  const bel = [0, 0];
  if (beloteTeam !== null) bel[beloteTeam] = RULES.beloteValue;

  let made;
  if (contract.value === GENERALE) made = generale;
  else if (contract.value === CAPOT) made = capot === takerTeam;
  else {
    const counted = cardPts[takerTeam] + (state.config.beloteCountsForContract ? bel[takerTeam] : 0);
    made = counted >= contract.value;
  }

  const coef = contract.coef;
  const score = [0, 0];
  if (made) {
    score[takerTeam] = cardPts[takerTeam] + contract.value * coef;
    score[defTeam] = coef === 1 ? cardPts[defTeam] : 0;
  } else {
    score[defTeam] = Math.max(RULES.failBase, cardPts[defTeam]) + contract.value * coef;
    score[takerTeam] = 0;
  }
  score[0] += bel[0];
  score[1] += bel[1];

  return {
    handNo: state.handNo,
    dealer: state.dealer,
    contract: { ...contract },
    takerTeam,
    cardPoints: cardPts,
    tricksWon,
    belote: beloteTeam === null ? null : { team: beloteTeam, seat: play.belote.seat },
    capot,
    generale: contract.value === GENERALE && generale,
    made,
    score,
    handWinner: made ? takerTeam : defTeam,
  };
}
