// Niveau Expert : Monte-Carlo à information parfaite (PIMC).
// Tirage de mondes compatibles avec ce qui est connu, résolution exacte de chacun,
// choix du coup qui maximise l'espérance de l'écart de score de la donne.
import { Solver, maskOf, ABORT } from './solver.js';
import { analyse } from './knowledge.js';
import { sampleWorlds } from './sampler.js';
import { bidLikelihood, hasBeloteIn } from './bidding.js';
import { heuristicPlay } from './heuristics.js';
import { teamOf, cardPoints, suitOf, rankOf, RK, RQ } from '../engine/cards.js';
import { RULES, CAPOT, GENERALE } from '../engine/ruleset.js';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// Fenêtre autour du meilleur coup : au-delà, un coup est simplement « nettement moins bon ».
export const ROOT_WINDOW = 36;
// Ordre de grandeur de la vitesse du solveur (nœuds par milliseconde, ordinateur de bureau).
const NODES_PER_MS = 25000;

let sharedSolver = null;
const solver = () => (sharedSolver ||= new Solver());

/** Vraisemblance d'un monde au vu des enchères et des belotes non annoncées. */
export function worldLikelihood(view, k) {
  const history = view.bidding?.history || [];
  const trump = k.trump;
  return (hands) => {
    let L = 1;
    for (let s = 0; s < 4; s++) {
      if (s === k.me) continue;
      const orig = [...hands[s], ...k.playedBy[s]];
      L *= bidLikelihood(orig, s, history);
      if (trump >= 0 && k.noBelote[s]) {
        const hk = trump * 8 + RK, hq = trump * 8 + RQ;
        if (orig.includes(hk) && orig.includes(hq)) L *= 0.15;
      }
    }
    return L;
  };
}

/** Équipe qui marquera la belote dans ce monde (ou -1). */
function beloteTeamIn(view, k, hands) {
  const bel = view.play?.belote;
  if (bel) return bel.state >= 1 ? teamOf(bel.seat) : -1;
  if (view.play?.myBelote === 0 || view.play?.myBelote === 1) return teamOf(k.me);
  const t = k.trump;
  for (let s = 0; s < 4; s++) {
    if (s === k.me) continue;
    if (hasBeloteIn(hands[s], t)) return teamOf(s); // les deux encore en main
  }
  return -1;
}

/** Écart de score (mon équipe − l'autre) pour une fin de donne. */
export function scoreDiff({ myTeam, takerTeam, value, coef, takerPts, beloteTeam, made }) {
  const defTeam = 1 - takerTeam;
  const defPts = 162 - takerPts;
  const sc = [0, 0];
  if (made) {
    sc[takerTeam] = takerPts + value * coef;
    sc[defTeam] = coef === 1 ? defPts : 0;
  } else {
    sc[defTeam] = Math.max(162, defPts) + value * coef;
  }
  if (beloteTeam >= 0) sc[beloteTeam] += RULES.beloteValue;
  return sc[myTeam] - sc[1 - myTeam];
}

function pickAction(legal, card) {
  return legal.find((a) => a.card === card && a.belote !== false) || legal.find((a) => a.card === card);
}

export function expertPlay(view, rng, budgetMs = 900) {
  const ev = evaluatePlays(view, rng, budgetMs);
  return pickAction(view.legal, ev.best);
}

/**
 * Évalue chaque carte jouable : espérance du score (mon camp − l'autre) sur les donnes simulées.
 * Retourne { best, heur, worlds, values: [{ card, u }] } (values triées, meilleure d'abord ;
 * vide si le coup est forcé ou si aucune donne n'a pu être résolue).
 */
export function evaluatePlays(view, rng, budgetMs = 900) {
  const legal = view.legal;
  const cards = [...new Set(legal.map((a) => a.card))];
  if (cards.length === 1) return { best: cards[0], heur: cards[0], worlds: 0, values: [], forced: true };

  const t0 = now();
  const k = analyse(view);
  const c = view.contract;
  const takerTeam = teamOf(c.seat);
  const myTeam = teamOf(view.seat);
  const mode = c.value === GENERALE ? 'seat' : c.value === CAPOT ? 'tricks' : 'points';

  // Acquis
  let takerPts = 0, takerTricks = 0, seatTricks = 0;
  for (const tr of view.play.tricks) {
    if (teamOf(tr.winner) === takerTeam) { takerPts += tr.points; takerTricks++; }
    if (tr.winner === c.seat) seatTricks++;
  }
  const tricksLeft = 8 - view.play.tricks.length;
  const heur = heuristicPlay(view, rng, 'confirme').card;

  const sv = solver();
  sv.setup(c.suit, takerTeam, mode, c.seat);
  const like = worldLikelihood(view, k);
  const sum = new Map(cards.map((x) => [x, 0]));
  let worlds = 0;
  const maxWorlds = tricksLeft <= 2 ? 30 : 160;
  const cache = new Map();

  const minWorlds = 4;
  let aborted = 0;
  const hardCap = budgetMs * 2.2;
  const enough = () => {
    const el = now() - t0;
    return (worlds >= minWorlds && el > budgetMs) || (worlds >= 1 && el > hardCap);
  };
  while (worlds < maxWorlds && !enough()) {
    const batch = sampleWorlds(k, rng, 6, like, 3);
    for (const hands of batch) {
      let res = cache.get(hands);
      if (!res) {
        // Un monde ne doit pas dépasser ~1 budget à lui seul.
        sv.nodes = 0;
        sv.nodeLimit = Math.max(200000, budgetMs * NODES_PER_MS);
        try {
          res = sv.evaluateMoves(hands.map(maskOf), view.play.trick, view.seat, null, mode === 'points' ? ROOT_WINDOW : 0);
        } catch (e) {
          if (e !== ABORT) throw e;
          res = null;
        } finally {
          sv.nodeLimit = Infinity;
        }
        if (!res) { aborted++; if (aborted >= 2) break; continue; }
        cache.set(hands, res);
      }
      const belTeam = mode === 'points' ? beloteTeamIn(view, k, hands) : -1;
      for (const { card, value } of res) {
        let u;
        if (mode === 'points') {
          const tp = takerPts + value;
          const counted = tp + (belTeam === takerTeam && RULES.beloteCountsForContract ? RULES.beloteValue : 0);
          u = scoreDiff({ myTeam, takerTeam, value: c.value, coef: c.coef, takerPts: tp, beloteTeam: belTeam, made: counted >= c.value });
          // légère préférence pour les points bruts (départage)
          u += (myTeam === takerTeam ? value : -value) * 0.01;
        } else {
          const made = mode === 'tricks' ? takerTricks + value === 8 : seatTricks + value === 8;
          const base = made ? 252 + c.value * c.coef : 162 + c.value * c.coef;
          u = (made ? 1 : -1) * (myTeam === takerTeam ? base : -base);
          u += (myTeam === takerTeam ? value : -value) * 0.5;
        }
        sum.set(card, sum.get(card) + u);
      }
      worlds++;
      if (enough() || worlds >= maxWorlds) break;
    }
    if (tricksLeft === 1 || aborted >= 2) break;
  }
  if (worlds === 0) return { best: heur, heur, worlds: 0, values: [] };

  let best = cards[0], bestU = -Infinity;
  for (const x of cards) {
    const u = sum.get(x) / worlds;
    if (u > bestU + 1e-9) { bestU = u; best = x; }
  }
  // À quasi-égalité, garder le coup « naturel » de l'heuristique.
  if (sum.has(heur) && sum.get(heur) / worlds >= bestU - 0.75) best = heur;
  const values = cards.map((x) => ({ card: x, u: sum.get(x) / worlds })).sort((p, q) => q.u - p.u);
  return { best, heur, worlds, values };
}

/* ------------------------------------------------------------------ */
/* Aides pour les enchères                                              */
/* ------------------------------------------------------------------ */

function biddingKnowledge(view) {
  const k = analyse({ ...view, contract: null, play: null });
  return k;
}

export const DD_BIAS = 6;
 // optimisme du double mort pour le camp qui annonce

/** Estimation Monte-Carlo des points d'une équipe (la mienne par défaut) avec l'atout `suit`. */
export function mcEstimate(view, rng, suit, n = 10, budgetMs = 250, takerTeam = teamOf(view.seat)) {
  const t0 = now();
  const k = biddingKnowledge(view);
  const like = (hands) => {
    let L = 1;
    for (let s = 0; s < 4; s++) if (s !== k.me) L *= bidLikelihood(hands[s], s, view.bidding.history);
    return L;
  };
  const worlds = sampleWorlds(k, rng, n, like, 3);
  const sv = solver();
  const leader = (view.dealer + 1) & 3;
  let tot = 0, cnt = 0;
  for (const hands of worlds) {
    sv.setup(suit, takerTeam, 'points');
    const v = boundedSolve(sv, hands, leader, budgetMs);
    if (v !== null) { tot += v; cnt++; }
    if (now() - t0 > budgetMs) break;
  }
  if (cnt < 3) return null;
  const mine = takerTeam === teamOf(view.seat);
  const bel = mine && hasBeloteIn(view.hand, suit) ? RULES.beloteValue : 0;
  return tot / cnt + bel - DD_BIAS;
}

/** Probabilité que mon équipe fasse tous les plis avec l'atout `suit`. */
export function capotProbability(view, rng, suit, n = 10, budgetMs = 200) {
  const t0 = now();
  const k = biddingKnowledge(view);
  const worlds = sampleWorlds(k, rng, n);
  const sv = solver();
  const myTeam = teamOf(view.seat);
  const leader = (view.dealer + 1) & 3;
  let ok = 0, cnt = 0;
  for (const hands of worlds) {
    sv.setup(suit, myTeam, 'tricks');
    const v = boundedSolve(sv, hands, leader, budgetMs);
    if (v !== null) { cnt++; if (v === 8) ok++; }
    if (now() - t0 > budgetMs) break;
  }
  return cnt >= 5 ? ok / cnt : 0;
}

function boundedSolve(sv, hands, leader, budgetMs) {
  sv.nodes = 0;
  sv.nodeLimit = Math.max(100000, budgetMs * NODES_PER_MS * 0.5);
  try {
    return sv.solve(hands.map(maskOf), leader);
  } catch (e) {
    if (e !== ABORT) throw e;
    return null;
  } finally {
    sv.nodeLimit = Infinity;
  }
}

export { cardPoints, suitOf, rankOf };
