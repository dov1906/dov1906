// Enchères : évaluateur calibré (modèle additif) + conventions simples.
//  - J'annonce l'estimation de mon équipe (main moyenne chez le partenaire), moins une marge.
//  - Le partenaire qui a annoncé v dans S a dit « équipe ≈ v + marge » : je relance si mon
//    soutien dépasse la moyenne.
//  - Contre / surcontre décidés à l'espérance de gain.
import { C0, W, AVG_SUPPORT, RMSE } from './weights.js';
import { handFeatures, dot } from './features.js';
import { suitOf, rankOf, teamOf, partnerOf, RK, RQ } from '../engine/cards.js';
import { RULES, CAPOT, GENERALE } from '../engine/ruleset.js';

export const PARAMS = {
  margin: { debutant: 25, confirme: 17, expert: 16, machine: 15 },
  oppPenalty: 6,
  // Calibration (tools/bias.js, 3000 donnes) : points réellement faits par le jeu Confirmé
  // ≈ calA + calB × estimation brute de la meilleure couleur (régression vers la moyenne).
  calA: 32.1,
  calB: 0.646,       // les adversaires ont annoncé : moins de points disponibles
  sd: Math.max(30, RMSE * 1.6), // dispersion réelle du résultat d'une équipe
  contreEdge: { confirme: 18, expert: 8 },
  contreMinFail: { confirme: 0.62, expert: 0.55 },
  surcontreMinMade: { confirme: 0.85, expert: 0.78 },
};

export const hasBeloteIn = (hand, s) => hand.includes(s * 8 + RK) && hand.includes(s * 8 + RQ);

/** Contribution de la main (W·f) avec l'atout `suit`. */
export function support(hand, suit) {
  return dot(W, handFeatures(hand, suit));
}

/** Estimation brute (double mort) des points de l'équipe, belote comprise, partenaire moyen. */
export function openEstimate(hand, suit) {
  return C0 + support(hand, suit) + AVG_SUPPORT + (hasBeloteIn(hand, suit) ? RULES.beloteValue : 0);
}

/** Estimation réaliste (calibrée sur le jeu réel). */
export function realEstimate(hand, suit) {
  return PARAMS.calA + PARAMS.calB * openEstimate(hand, suit);
}

/** Estimation de l'équipe quand le partenaire a annoncé `v` à `suit`. */
export function raiseEstimate(hand, suit, v, margin) {
  return v + margin + PARAMS.calB * (support(hand, suit) - AVG_SUPPORT) + (hasBeloteIn(hand, suit) ? RULES.beloteValue : 0);
}

export function normalCdf(x) {
  // Approximation d'Abramowitz-Stegun
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

/** Analyse de l'historique des enchères du point de vue de `seat`. */
export function biddingContext(history, seat) {
  const partner = partnerOf(seat);
  const lastBid = [null, null, null, null];       // dernière enchère de chaque joueur
  const firstBidInSuit = [null, null, null, null]; // par couleur : qui l'a annoncée en premier
  let oppBid = false;
  for (const h of history) {
    if (h.type !== 'bid') continue;
    lastBid[h.seat] = h;
    if (firstBidInSuit[h.suit] === null) firstBidInSuit[h.suit] = h.seat;
    if (teamOf(h.seat) !== teamOf(seat)) oppBid = true;
  }
  return { partner, lastBid, firstBidInSuit, oppBid };
}

/**
 * Estimation de l'équipe de `seat` pour chaque couleur, compte tenu des enchères.
 */
export function teamEstimates(hand, seat, history, level, marginOverride) {
  const margin = marginOverride ?? PARAMS.margin[level] ?? 4;
  const ctx = biddingContext(history, seat);
  const est = [0, 0, 0, 0];
  for (let s = 0; s < 4; s++) {
    const myBids = history.filter((h) => h.type === 'bid' && h.seat === seat && h.suit === s);
    const pBids = history.filter((h) => h.type === 'bid' && h.seat === ctx.partner && h.suit === s);
    const open = realEstimate(hand, s);
    if (pBids.length) {
      const pv = pBids[pBids.length - 1].value;
      if (myBids.length && ctx.firstBidInSuit[s] === seat) {
        // Le partenaire a relancé ma couleur : il a déjà compté ma main.
        est[s] = Math.max(open, pv + margin);
      } else {
        est[s] = raiseEstimate(hand, s, Math.min(pv, 160), margin);
      }
    } else {
      est[s] = open;
    }
    if (ctx.oppBid) est[s] -= PARAMS.oppPenalty;
  }
  return est;
}

const floor10 = (x) => Math.floor(x / 10) * 10;

/**
 * Décision d'enchère.
 *  view.legal contient les actions possibles.
 *  opts.mcEstimate(suit) facultatif : estimation Monte-Carlo (niveau expert).
 *  opts.capotProb(suit) facultatif : probabilité de faire tous les plis.
 */
export function decideBid(view, level, rng, opts = {}) {
  const legal = view.legal;
  const pass = legal.find((a) => a.type === 'pass');
  const b = view.bidding;
  const seat = view.seat;
  const hand = view.hand;
  const history = b.history;
  const cur = b.highest;
  const myTeam = teamOf(seat);
  const margin = opts.margin ?? PARAMS.margin[level] ?? 4;

  // Fenêtre de surcontre
  if (b.contre !== null) {
    if (level === 'debutant' || !cur) return pass;
    const est = teamEstimates(hand, seat, history, level, opts.margin)[cur.suit] - 10;
    if (cur.value > 160) return pass;
    const pMade = normalCdf((est - cur.value) / PARAMS.sd);
    const sur = legal.find((a) => a.type === 'surcontre');
    return pMade >= PARAMS.surcontreMinMade[level] && sur ? sur : pass;
  }

  let est = teamEstimates(hand, seat, history, level, opts.margin);
  if (opts.mcEstimate) {
    // Affiner les couleurs prometteuses par simulation.
    const order = [0, 1, 2, 3].sort((a, c) => est[c] - est[a]);
    const wMc = opts.mcWeight ?? 0.5;
    for (const s of order.slice(0, opts.mcSuits ?? 1)) {
      const boundary = (cur ? cur.value + 10 : RULES.minBid) + margin;
      if (est[s] < boundary - 30 || est[s] > boundary + 45) continue;
      const mc = opts.mcEstimate(s);
      if (mc !== null && mc !== undefined) est[s] = (1 - wMc) * est[s] + wMc * mc;
    }
  }
  if (level === 'debutant') {
    // Débutant : ne voit que sa propre main, prudent, un peu de hasard.
    est = [0, 1, 2, 3].map((s) => realEstimate(hand, s) + (rng.float() - 0.5) * 16);
  }

  let bestSuit = 0;
  for (let s = 1; s < 4; s++) if (est[s] > est[bestSuit]) bestSuit = s;
  // Préférer la couleur du partenaire en cas de quasi-égalité.
  const ctx = biddingContext(history, seat);
  const pLast = ctx.lastBid[ctx.partner];
  if (pLast && pLast.value <= 160 && est[pLast.suit] >= est[bestSuit] - 8) bestSuit = pLast.suit;

  let target = floor10(est[bestSuit] - margin);
  if (target > 160) target = 160;

  // Capot ?
  if (level !== 'debutant' && est[bestSuit] >= 150 && opts.capotProb) {
    // Le Capot ne rapporte plus qu'un 160 que s'il passe ~9 fois sur 10, et les
    // simulations (cartes vues) flattent le preneur : on exige un capot dans tous les tirages.
    const p = opts.capotProb(bestSuit);
    if (p >= 0.99) target = CAPOT;
  }

  const minNext = cur ? cur.value + 10 : RULES.minBid;
  const weHold = cur && teamOf(cur.seat) === myTeam;

  if (target >= RULES.minBid && target >= minNext && !(cur && cur.value >= GENERALE)) {
    // Ne pas surenchérir sur son partenaire sans vraie raison.
    if (weHold) {
      const sameSuit = bestSuit === cur.suit;
      const gain = target - cur.value;
      if (!(sameSuit ? gain >= 10 : gain >= 20)) return pass;
    }
    const value = target === CAPOT ? CAPOT : Math.max(target, minNext);
    const a = legal.find((x) => x.type === 'bid' && x.value === value && x.suit === bestSuit);
    if (a) return a;
  }

  // Contre ?
  if (cur && !weHold && level !== 'debutant' && cur.value <= 160) {
    const contre = legal.find((a) => a.type === 'contre');
    if (contre) {
      const v = cur.value;
      // Ce que l'adversaire espérait, moins ma force défensive dans son atout.
      let theirs = v + margin - PARAMS.calB * (support(hand, cur.suit) - AVG_SUPPORT);
      // Mon partenaire a annoncé : il a des cartes.
      if (pLast) theirs -= 6;
      // Leur partenaire a-t-il relancé ? Plus de force chez eux.
      if (opts.contreMc && opts.mcEstimate) {
        const mc = opts.mcEstimate(cur.suit, teamOf(cur.seat));
        if (mc !== null && mc !== undefined) theirs = (1 - opts.contreMc) * theirs + opts.contreMc * mc;
      }
      const pFail = normalCdf((v - theirs) / PARAMS.sd);
      const evNo = pFail * (162 + v) + (1 - pFail) * (162 - 2 * theirs - v);
      const evC = pFail * (162 + 2 * v) + (1 - pFail) * (-(theirs + 2 * v));
      if (pFail >= PARAMS.contreMinFail[level] && evC - evNo >= PARAMS.contreEdge[level]) return contre;
    }
  }
  return pass;
}

/** Valeur de vraisemblance (0..1) d'une main d'origine compte tenu des enchères de `seat`. */
export function bidLikelihood(origHand, seat, history) {
  let L = 1;
  let highest = null;
  const ctx0 = { partner: partnerOf(seat) };
  const opens = [0, 1, 2, 3].map((s) => realEstimate(origHand, s));
  for (let i = 0; i < history.length; i++) {
    const h = history[i];
    if (h.seat === seat) {
      if (h.type === 'bid' && h.value <= 160) {
        const prior = history.slice(0, i);
        const pBids = prior.filter((x) => x.type === 'bid' && x.seat === ctx0.partner && x.suit === h.suit);
        let est = opens[h.suit];
        if (pBids.length) est = raiseEstimate(origHand, h.suit, Math.min(pBids[pBids.length - 1].value, 160), 4);
        L *= logistic((est - h.value + 6) / 11);
      } else if (h.type === 'pass' && !highest) {
        const best = Math.max(...opens);
        L *= 0.25 + 0.75 * logistic((RULES.minBid + 8 - best) / 10);
      } else if (h.type === 'contre' && highest) {
        const def = PARAMS.calB * (support(origHand, highest.suit) - AVG_SUPPORT);
        L *= logistic((def + 5) / 12);
      }
    }
    if (h.type === 'bid') highest = h;
  }
  return L;
}

export function logistic(x) { return 1 / (1 + Math.exp(-x)); }

export { suitOf, rankOf };
