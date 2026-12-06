// Cartes : identifiant 0..31 = couleur * 8 + rang.
// Couleurs : 0 pique, 1 cœur, 2 carreau, 3 trèfle.
// Rangs : 0 sept, 1 huit, 2 neuf, 3 dix, 4 valet, 5 dame, 6 roi, 7 as.

export const SUITS = [0, 1, 2, 3];
export const SUIT_SYMBOLS = ['♠', '♥', '♦', '♣'];
export const SUIT_NAMES = ['Pique', 'Cœur', 'Carreau', 'Trèfle'];
export const SUIT_NAMES_DE = ['de pique', 'de cœur', 'de carreau', 'de trèfle'];
export const RANK_LABELS = ['7', '8', '9', '10', 'V', 'D', 'R', 'A'];
export const RANK_NAMES = ['Sept', 'Huit', 'Neuf', 'Dix', 'Valet', 'Dame', 'Roi', 'As'];

export const R7 = 0, R8 = 1, R9 = 2, R10 = 3, RJ = 4, RQ = 5, RK = 6, RA = 7;

export const suitOf = (c) => c >> 3;
export const rankOf = (c) => c & 7;
export const cardId = (suit, rank) => suit * 8 + rank;

// Points
const PLAIN_POINTS = [0, 0, 0, 10, 2, 3, 4, 11];
const TRUMP_POINTS = [0, 0, 14, 10, 20, 3, 4, 11];
// Force dans la couleur (plus grand = plus fort)
const PLAIN_ORDER = [0, 1, 2, 6, 3, 4, 5, 7];   // 7 8 9 V D R 10 A
const TRUMP_ORDER = [0, 1, 6, 4, 7, 2, 3, 5];   // 7 8 D R 10 A 9 V

export function cardPoints(card, trump) {
  const r = rankOf(card);
  return suitOf(card) === trump ? TRUMP_POINTS[r] : PLAIN_POINTS[r];
}

/** Force d'une carte dans sa couleur, selon que la couleur est atout ou non. */
export function rankStrength(card, trump) {
  const r = rankOf(card);
  return suitOf(card) === trump ? TRUMP_ORDER[r] : PLAIN_ORDER[r];
}

/** Force absolue dans un pli dont la couleur demandée est `led`. -1 si la carte ne peut pas gagner. */
export function trickPower(card, led, trump) {
  const s = suitOf(card);
  if (s === trump) return 100 + TRUMP_ORDER[rankOf(card)];
  if (s === led) return PLAIN_ORDER[rankOf(card)];
  return -1;
}

export function cardLabel(card) {
  return RANK_LABELS[rankOf(card)] + SUIT_SYMBOLS[suitOf(card)];
}

export function cardName(card) {
  return `${RANK_NAMES[rankOf(card)]} ${SUIT_NAMES_DE[suitOf(card)]}`;
}

export function fullDeck() {
  return Array.from({ length: 32 }, (_, i) => i);
}

/**
 * Tri d'une main pour l'affichage : couleurs alternées rouge/noir, atout à gauche,
 * cartes rangées par force décroissante.
 */
export function sortHand(cards, trump = -1) {
  const present = new Set(cards.map(suitOf));
  let order = [0, 1, 3, 2]; // pique, cœur, trèfle, carreau : alternance noir/rouge
  if (trump >= 0 && present.has(trump)) {
    order = [trump, ...order.filter((s) => s !== trump)];
  }
  // Ré-ordonner les couleurs présentes pour alterner les teintes quand c'est possible.
  const suits = order.filter((s) => present.has(s));
  const arranged = alternate(suits, trump);
  const pos = new Map(arranged.map((s, i) => [s, i]));
  return [...cards].sort((a, b) => {
    const sa = pos.get(suitOf(a)), sb = pos.get(suitOf(b));
    if (sa !== sb) return sa - sb;
    return rankStrength(b, trump) - rankStrength(a, trump);
  });
}

const isRed = (s) => s === 1 || s === 2;

function alternate(suits, trump) {
  if (suits.length < 3) return suits;
  const first = trump >= 0 && suits.includes(trump) ? [trump] : [];
  const rest = suits.filter((s) => !first.includes(s));
  // Essaie toutes les permutations du reste pour minimiser les voisins de même teinte.
  let best = null, bestScore = Infinity;
  for (const p of permutations(rest)) {
    const seq = [...first, ...p];
    let score = 0;
    for (let i = 1; i < seq.length; i++) if (isRed(seq[i]) === isRed(seq[i - 1])) score++;
    if (score < bestScore) { bestScore = score; best = seq; }
  }
  return best;
}

function permutations(arr) {
  if (arr.length <= 1) return [arr];
  const out = [];
  arr.forEach((x, i) => {
    for (const p of permutations([...arr.slice(0, i), ...arr.slice(i + 1)])) out.push([x, ...p]);
  });
  return out;
}

export const teamOf = (seat) => seat & 1;
export const partnerOf = (seat) => (seat + 2) & 3;
export const nextSeat = (seat) => (seat + 1) & 3;
