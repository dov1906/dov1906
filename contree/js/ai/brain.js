// Point d'entrée de l'IA : une décision à partir de la vue d'un joueur.
import { Rng, randomSeed } from '../engine/rng.js';
import { decideBid } from './bidding.js';
import { heuristicPlay } from './heuristics.js';
import { humanPlay } from './human.js';
import { expertPlay, evaluatePlays, mcEstimate, capotProbability } from './expert.js';

// debutant, confirme, expert : jouent « en direct », avec ce qu'un joueur voit et compte (aucune simulation).
// machine : l'ancien Expert, qui simule des centaines de donnes possibles à chaque carte (en option).
export const LEVELS = ['debutant', 'confirme', 'expert', 'machine'];
export const DEFAULT_BUDGET = { debutant: 0, confirme: 0, expert: 0, machine: 900 };

function makeRng(r) {
  if (r instanceof Rng) return r;
  if (r === undefined || r === null) return new Rng(randomSeed());
  return new Rng(r);
}

/** Retourne une des actions de view.legal (null si aucune). */
export function decideSync(view, level = 'confirme', opts = {}) {
  if (!view || !Array.isArray(view.legal) || view.legal.length === 0) return null;
  if (!LEVELS.includes(level)) level = 'confirme';
  const rng = makeRng(opts.rng);
  let action = null;
  try {
    if (view.phase === 'bidding') {
      const helpers = { margin: opts.margin ?? (level === 'machine' ? 15 : undefined), mcSuits: opts.mcSuits, mcWeight: opts.mcWeight, contreMc: opts.contreMc };
      if (level === 'machine') {
        helpers.mcEstimate = (s, taker) => mcEstimate(view, rng, s, opts.bidWorlds ?? 10, opts.bidBudgetMs ?? 250, taker);
        helpers.capotProb = (s) => capotProbability(view, rng, s, 10, opts.bidBudgetMs ?? 200);
      } else if (level === 'confirme') {
        helpers.capotProb = (s) => capotProbability(view, rng, s, 6);
      }
      action = decideBid(view, level === 'machine' ? 'expert' : level, rng, helpers);
    } else if (view.phase === 'playing') {
      if (level === 'machine') action = expertPlay(view, rng, opts.budgetMs ?? DEFAULT_BUDGET.machine);
      else if (level === 'expert') action = humanPlay(view, rng, opts.flags && { ...opts.flags, oracle: (v, r) => expertPlay(v, r, opts.budgetMs ?? 200) });
      else action = heuristicPlay(view, rng, level);
    }
  } catch (e) {
    if (opts.throwErrors) throw e;
    console.warn('IA : erreur, action de secours', e);
    action = null;
  }
  return normalise(view, action) ?? fallback(view);
}

/** Conseil pour le joueur humain : décision experte. */
export function hintSync(view, opts = {}) {
  return decideSync(view, 'expert', { budgetMs: 700, ...opts });
}

/**
 * Analyse d'une décision pour la revue du défi.
 *  jeu de la carte : { phase, best (action), values: [{ card, u }], worlds, forced }
 *    u = espérance du score de la donne (mon camp − l'autre), en points ;
 *  enchères : { phase, best (action) }.
 */
export function analyzeSync(view, opts = {}) {
  if (!view?.legal?.length) return null;
  const rng = makeRng(opts.rng);
  if (view.phase === 'playing') {
    const ev = evaluatePlays(view, rng, opts.budgetMs ?? 900);
    const best = normalise(view, view.legal.find((a) => a.card === ev.best && a.belote !== false) || view.legal.find((a) => a.card === ev.best));
    return { phase: 'playing', best, values: ev.values, worlds: ev.worlds, forced: !!ev.forced };
  }
  return { phase: view.phase, best: decideSync(view, 'expert', { ...opts, rng }) };
}

/** Décision instantanée (repli en cas de délai dépassé). */
export function quickSync(view) {
  return decideSync(view, 'confirme', {});
}

function normalise(view, action) {
  if (!action) return null;
  return view.legal.find((a) => a.type === action.type
    && a.value === action.value && a.suit === action.suit
    && a.card === action.card && a.belote === action.belote) || null;
}

function fallback(view) {
  return view.legal.find((a) => a.type === 'pass')
    || view.legal.find((a) => a.type === 'play' && a.belote !== false)
    || view.legal[0];
}
