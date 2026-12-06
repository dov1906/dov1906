// Vue d'un joueur : uniquement ce qu'il a le droit de voir.
import { legalActions } from './game.js';

export function viewFor(state, seat) {
  const p = state.play;
  const v = {
    phase: state.phase,
    seat,
    handNo: state.handNo,
    dealer: state.dealer,
    // Les graines des donnes du défi restent chez l'hôte : avec elles, on pourrait recalculer toutes les mains.
    config: { ...state.config, deals: null, series: state.config.deals?.length || 0 },
    hand: seat >= 0 ? [...state.hands[seat]] : [],
    counts: state.hands.map((h) => h.length),
    bidding: state.bidding && {
      turn: state.bidding.turn,
      history: state.bidding.history.map((h) => ({ ...h })),
      highest: state.bidding.highest && { ...state.bidding.highest },
      contre: state.bidding.contre,
      surcontre: state.bidding.surcontre,
    },
    contract: state.contract && { ...state.contract },
    play: p && {
      leader: p.leader,
      turn: p.turn,
      trick: p.trick.map((t) => ({ ...t })),
      tricks: p.tricks.map((t) => ({ ...t, cards: t.cards.map((c) => ({ ...c })) })),
      belote: p.belote && p.belote.state >= 1 ? { seat: p.belote.seat, state: p.belote.state } : null,
      // Le détenteur sait qu'il a la belote, même avant de l'annoncer.
      myBelote: p.belote && p.belote.seat === seat ? p.belote.state : null,
    },
    scores: [...state.scores],
    history: state.history.map((h) => ({ ...h })),
    lastResult: state.lastResult,
    winner: state.winner,
    legal: seat >= 0 ? legalActions(state, seat) : [],
  };
  return v;
}
