// Toutes les valeurs chiffrées des règles « Contrée » (mode belote.com).
// Modifier ici suffit pour ajuster le barème.

export const RULES = Object.freeze({
  minBid: 80,
  maxBid: 160,
  bidStep: 10,
  capotValue: 250,
  generaleValue: 500,
  // Les enchères possibles, dans l'ordre croissant.
  bidValues: Object.freeze([80, 90, 100, 110, 120, 130, 140, 150, 160, 250, 500]),
  dixDeDer: 10,
  capotDixDeDer: 100,     // dernier pli quand une équipe fait tous les plis
  generaleDixDeDer: 350,  // dernier pli quand un seul joueur fait tous les plis (contrat générale)
  failBase: 162,          // ce que marque la défense quand le contrat chute (+ contrat × coef)
  beloteValue: 20,
  beloteCountsForContract: true,
  // Sous-coupe obligatoire ? false : qui ne peut pas surcouper joue la carte qu'il veut (règle de la maison).
  sousCoupe: false,
  targetScores: Object.freeze([1000, 1500, 2000]),
  defaultTarget: 1000,
});

export const CAPOT = 250;
export const GENERALE = 500;

/** Libellé d'une valeur d'enchère. */
export function bidLabel(value) {
  if (value === CAPOT) return 'Capot';
  if (value === GENERALE) return 'Générale';
  return String(value);
}
