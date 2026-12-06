// Mode défi : logique commune au navigateur et aux outils (calibrage).
// Une série = N donnes fixées par graine, identiques pour tout le monde le même jour.
// On mesure le joueur de deux façons :
//   1. en duplicate : l'Expert rejoue chaque donne à sa place (mêmes cartes, mêmes adversaires) ;
//   2. coup par coup : à chaque carte jouée, l'Expert estime ce que vaut chaque carte possible ;
//      la « perte » d'un coup est l'écart entre la meilleure carte et celle jouée.
import { createGame, applyAction, currentActor } from '../engine/game.js';
import { viewFor } from '../engine/view.js';

export const SERIES = [
  { n: 1, title: 'Problème du jour', sub: 'Une donne, à jouer au mieux' },
  { n: 10, title: 'Défi du jour', sub: '10 donnes · environ 10 minutes' },
  { n: 20, title: 'Évaluation complète', sub: '20 donnes · la note la plus fiable' },
];

/** Date locale AAAA-MM-JJ. */
export function today(d = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Les donnes d'une série : même date + même taille = mêmes cartes pour tout le monde. */
export function seriesDeals(key, n) {
  return Array.from({ length: n }, (_, i) => ({ seed: `contree-defi/${key}/${n}/${i}`, dealer: (i + 3) & 3 }));
}

/** Score de la donne vu par l'équipe du siège 0 (moi et mon partenaire). */
export function handDiff(result) {
  return result ? result.score[0] - result.score[1] : 0;
}

/**
 * Joue une donne entière sans interface. decide(view, seat) -> action (éventuellement async).
 * Renvoie le résultat de la donne (lastResult).
 */
export async function playDeal(deal, decide) {
  let st = createGame({ deals: [deal] }).state;
  while (st.phase === 'bidding' || st.phase === 'playing') {
    const seat = currentActor(st);
    const v = viewFor(st, seat);
    const a = await decide(v, seat);
    st = applyAction(st, seat, a).state;
  }
  return st.lastResult;
}

/** Même chose, en synchrone (outils Node). */
export function playDealSync(deal, decide) {
  let st = createGame({ deals: [deal] }).state;
  while (st.phase === 'bidding' || st.phase === 'playing') {
    const seat = currentActor(st);
    st = applyAction(st, seat, decide(viewFor(st, seat), seat)).state;
  }
  return st.lastResult;
}

export const sameAction = (a, b) => !!a && !!b && a.type === b.type && a.value === b.value
  && a.suit === b.suit && a.card === b.card;

/** Perte estimée d'un coup (points), d'après l'analyse de l'Expert ; null si non mesurable. */
export function lossOf(analysis, action) {
  if (!analysis || analysis.phase !== 'playing' || !analysis.values?.length || action?.type !== 'play') return null;
  const best = analysis.values[0].u;
  const mine = analysis.values.find((x) => x.card === action.card);
  if (!mine) return null;
  return Math.max(0, best - mine.u);
}

/**
 * Bilan d'une série.
 * hands : [{ diff, refDiff|null, decisions: [{ phase, action, analysis|null, forced }] }]
 */
export function summarize(hands) {
  let diff = 0, ref = 0, refN = 0, loss = 0, plays = 0, playsSame = 0, bids = 0, bidsSame = 0, big = 0;
  for (const hd of hands) {
    diff += hd.diff ?? 0;
    if (hd.refDiff !== null && hd.refDiff !== undefined) { ref += hd.refDiff; refN++; }
    for (const d of hd.decisions || []) {
      if (!d.analysis || d.forced) continue;
      if (d.phase === 'playing') {
        const l = lossOf(d.analysis, d.action);
        if (l === null) continue;
        plays++;
        loss += l;
        if (l < 1 || sameAction(d.analysis.best, d.action)) playsSame++;
        if (l >= 20) big++;
      } else {
        bids++;
        if (sameAction(d.analysis.best, d.action)) bidsSame++;
      }
    }
  }
  const n = hands.length;
  return {
    hands: n,
    diff, ref, refHands: refN,
    // Écart duplicate par donne : (mon score − score de l'Expert à ma place) / donne.
    dup: refN ? (hands.filter((x) => x.refDiff != null).reduce((s, x) => s + x.diff - x.refDiff, 0)) / refN : null,
    lossPerHand: n ? loss / n : 0,
    playAgree: plays ? playsSame / plays : null,
    bidAgree: bids ? bidsSame / bids : null,
    plays, bids, bigMistakes: big,
  };
}

/**
 * Niveau estimé à partir des points perdus au jeu de la carte (la mesure la plus stable ;
 * l'écart duplicate, qui inclut les enchères, varie trop sur 10 ou 20 donnes pour noter).
 * Repères mesurés par tools/defi-calibrate.js sur 120 donnes (bots Expert, analyse 500 ms) :
 *   IA Machine 14,5 · IA Expert 31,2 · IA Confirmé 36,9 · IA Débutant 55,6 points perdus par donne.
 * L'analyse est le calcul de la Machine : elle « perd » elle-même ~15 points (bruit de la mesure,
 * deux tirages différents). L'Expert, qui joue en humain sans simuler, est plus fort que le Confirmé
 * en points réels (+5 par donne en duplicate) mais pas beaucoup plus proche de la Machine.
 */
export const LEVEL_REFS = { machine: 15, expert: 31, confirme: 37, debutant: 56 };

export const LEVELS = [
  { max: 20, label: 'Machine', note: 'Tu joues la carte comme le calcul de la Machine.' },
  { max: 32, label: 'Expert', note: 'Au niveau de l\'Expert : très peu de points laissés en route.' },
  { max: 40, label: 'Confirmé', note: 'Solide, avec quelques coups coûteux.' },
  { max: 50, label: 'Intermédiaire', note: 'Des points perdus régulièrement.' },
  { max: Infinity, label: 'Débutant', note: 'Beaucoup de points laissés en route.' },
];

export const SCALE_MAX = 65;

export function levelOf(summary) {
  return LEVELS.find((l) => summary.lossPerHand <= l.max);
}
