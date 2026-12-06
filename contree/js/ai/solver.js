// Solveur « double mort » (toutes les mains visibles) par alpha-bêta.
// Mains en masques de 32 bits (bit = identifiant de carte), table de transposition
// aux débuts de pli, clé = cartes restantes + entameur.
import { cardPoints, rankStrength } from '../engine/cards.js';
import { RULES } from '../engine/ruleset.js';

export const SUIT_MASK = [0xff, 0xff00, 0xff0000, 0xff000000 | 0];
const INF = 1 << 20;
export const ABORT = new Error('limite de nœuds atteinte');

const lowBitIndex = (m) => 31 - Math.clz32(m & -m);

export function maskOf(cards) {
  let m = 0;
  for (const c of cards) m |= 1 << c;
  return m;
}

export function cardsOf(mask) {
  const out = [];
  let m = mask;
  while (m) {
    const b = m & -m;
    out.push(31 - Math.clz32(b));
    m ^= b;
  }
  return out;
}

export function popcount(m) {
  m = m - ((m >>> 1) & 0x55555555);
  m = (m & 0x33333333) + ((m >>> 2) & 0x33333333);
  return (((m + (m >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * Modes :
 *  'points'  : valeur = points de cartes (+ dix de der) gagnés par l'équipe maxTeam ;
 *  'tricks'  : valeur = nombre de plis gagnés par l'équipe maxTeam ;
 *  'seat'    : valeur = nombre de plis gagnés par le joueur modeSeat (générale).
 */
export class Solver {
  constructor() {
    this.h = new Int32Array(4);
    this.pts = new Int32Array(32);
    this.higher = new Int32Array(32); // cartes plus fortes de la même couleur
    // Table de transposition : adressage ouvert, effacée par compteur de génération.
    this.ttBits = 18;
    this.ttKey = new Int32Array(1 << this.ttBits);
    this.ttGen = new Int32Array(1 << this.ttBits);
    this.ttVal = new Int32Array(1 << this.ttBits);
    this.gen = 1;
    this.nodes = 0;
    this.nodeLimit = Infinity;
    this.eqUp = new Int32Array(32);
    // tampons de tri par profondeur
    this.buf = Array.from({ length: 40 }, () => new Int32Array(8));
    this.key = Array.from({ length: 40 }, () => new Float64Array(8));
    this._ret = { value: 0, card: 0 };
  }

  setup(trump, maxTeam, mode = 'points', modeSeat = -1) {
    this.trump = trump;
    this.maxTeam = maxTeam;
    this.mode = mode;
    this.modeSeat = modeSeat;
    for (let c = 0; c < 32; c++) {
      this.pts[c] = cardPoints(c, trump);
      let hm = 0;
      const s = c >> 3;
      for (let d = s * 8; d < s * 8 + 8; d++) if (rankStrength(d, trump) > rankStrength(c, trump)) hm |= 1 << d;
      this.higher[c] = hm;
    }
    // Cartes équivalentes : deux cartes à 0 point directement voisines en force.
    for (let c = 0; c < 32; c++) {
      this.eqUp[c] = -1;
      if (this.pts[c] !== 0) continue;
      for (let d = (c >> 3) * 8; d < (c >> 3) * 8 + 8; d++) {
        if (this.pts[d] === 0 && rankStrength(d, trump) === rankStrength(c, trump) + 1) this.eqUp[c] = d;
      }
    }
    this.clearTT();
    this.nodes = 0;
  }

  setHands(hands) {
    for (let i = 0; i < 4; i++) this.h[i] = hands[i];
    this.clearTT();
  }

  clearTT() {
    this.gen++;
    if (this.gen > 0x3fffffff) { this.ttGen.fill(0); this.gen = 1; }
  }

  ttSlot(remaining, leader) {
    // remaining (32 bits) + entameur : sonde linéaire
    const mask = (1 << this.ttBits) - 1;
    let i = (Math.imul(remaining ^ (leader * 0x9e3779b1), 0x85ebca6b) >>> (32 - this.ttBits)) & mask;
    const k = remaining;
    for (let probe = 0; probe < 16; probe++) {
      if (this.ttGen[i] !== this.gen) return i;
      if (this.ttKey[i] === k && (this.ttVal[i] >>> 29) === leader) return i;
      i = (i + 1) & mask;
    }
    return i; // écrase
  }

  /** Bat-elle la carte maîtresse actuelle ? */
  beats(c, win, led) {
    const tr = this.trump;
    const sc = c >> 3, sw = win >> 3;
    if (sc === tr) return sw !== tr || (this.higher[win] & (1 << c)) !== 0;
    if (sc === led && sw === led) return (this.higher[win] & (1 << c)) !== 0;
    return false;
  }

  legalMask(seat, pos, led, winSeat, hiTrump) {
    const hand = this.h[seat];
    if (pos === 0) return hand;
    const tr = this.trump;
    const follow = hand & SUIT_MASK[led];
    if (led === tr) {
      if (!follow) return hand;
      if (hiTrump < 0) return follow;
      const higher = follow & this.higher[hiTrump];
      return higher || follow;
    }
    if (follow) return follow;
    if (((winSeat ^ seat) & 1) === 0) return hand;
    const trumps = hand & SUIT_MASK[tr];
    if (!trumps) return hand;
    if (hiTrump < 0) return trumps;
    const over = trumps & this.higher[hiTrump];
    return over || (RULES.sousCoupe ? trumps : hand);
  }

  trickValue(winSeat, tpts, last) {
    const m = this.mode;
    if (m === 'points') return ((winSeat & 1) === this.maxTeam) ? tpts + (last ? 10 : 0) : 0;
    if (m === 'tricks') return ((winSeat & 1) === this.maxTeam) ? 1 : 0;
    return winSeat === this.modeSeat ? 1 : 0;
  }

  upperBound(remaining) {
    if (this.mode === 'points') {
      let s = 10, m = remaining;
      while (m) { const b = m & -m; s += this.pts[31 - Math.clz32(b)]; m ^= b; }
      return s;
    }
    return popcount(remaining) >> 2;
  }

  /** Début de pli : valeur des plis restants pour maxTeam. */
  search(leader, alpha, beta, depth) {
    const h = this.h;
    const remaining = h[0] | h[1] | h[2] | h[3];
    if (remaining === 0) return 0;
    if (++this.nodes > this.nodeLimit) throw ABORT;
    if (popcount(remaining) === 4) return this.lastTrick(leader);
    const slot = this.ttSlot(remaining, leader);
    const hit = this.ttGen[slot] === this.gen && this.ttKey[slot] === remaining && (this.ttVal[slot] >>> 29) === leader;
    const e = this.ttVal[slot];
    let lo = 0, hi, best = -1;
    if (hit) {
      lo = e & 511;
      hi = (e >>> 9) & 511;
      best = ((e >>> 18) & 63) - 1;
      if (lo >= beta) return lo;
      if (hi <= alpha) return hi;
      if (lo === hi) return lo;
    } else {
      hi = this.upperBound(remaining);
      if (hi <= alpha) return hi;
      if (beta <= 0) return 0;
    }
    const a0 = Math.max(alpha, lo), b0 = Math.min(beta, hi);
    // Si une borne est déjà décisive, la passe suivante peut l'exploiter.
    const v = this.lead(leader, a0, b0, depth, best);
    const value = v.value;
    let nlo = lo, nhi = hi;
    if (value <= a0) nhi = Math.min(nhi, value);
    else if (value >= b0) nlo = Math.max(nlo, value);
    else { nlo = value; nhi = value; }
    if (nlo > nhi) { nlo = value; nhi = value; }
    this.ttGen[slot] = this.gen;
    this.ttKey[slot] = remaining;
    this.ttVal[slot] = nlo | (nhi << 9) | ((v.card + 1) << 18) | (leader << 29);
    return value;
  }

  lead(seat, alpha, beta, depth, ttBest) {
    const n = this.orderLead(seat, depth, ttBest);
    const buf = this.buf[depth];
    const maxing = (seat & 1) === this.maxTeam;
    let best = maxing ? -INF : INF, bestCard = buf[0];
    const h = this.h;
    for (let i = 0; i < n; i++) {
      const c = buf[i];
      h[seat] ^= 1 << c;
      const v = this.follow(1, (seat + 1) & 3, c >> 3, seat, c, (c >> 3) === this.trump ? c : -1, this.pts[c], alpha, beta, depth + 1);
      h[seat] ^= 1 << c;
      if (maxing) {
        if (v > best) { best = v; bestCard = c; }
        if (best > alpha) alpha = best;
      } else {
        if (v < best) { best = v; bestCard = c; }
        if (best < beta) beta = best;
      }
      if (alpha >= beta) break;
    }
    this._ret.value = best;
    this._ret.card = bestCard;
    return this._ret;
  }

  follow(pos, seat, led, winSeat, winCard, hiTrump, tpts, alpha, beta, depth) {
    this.nodes++;
    const h = this.h;
    const legal = this.legalMask(seat, pos, led, winSeat, hiTrump);
    const buf = this.buf[depth];
    const n = this.orderFollow(legal, seat, led, winSeat, winCard, depth);
    const maxing = (seat & 1) === this.maxTeam;
    let best = maxing ? -INF : INF;
    const tr = this.trump;
    for (let i = 0; i < n; i++) {
      const c = buf[i];
      let nWinSeat = winSeat, nWinCard = winCard;
      if (this.beats(c, winCard, led)) { nWinSeat = seat; nWinCard = c; }
      let nHi = hiTrump;
      if ((c >> 3) === tr && (hiTrump < 0 || (this.higher[hiTrump] & (1 << c)) !== 0)) nHi = c;
      const np = tpts + this.pts[c];
      h[seat] ^= 1 << c;
      let v;
      if (pos === 3) {
        const last = (h[0] | h[1] | h[2] | h[3]) === 0;
        const g = this.trickValue(nWinSeat, np, last);
        v = g + this.search(nWinSeat, alpha - g, beta - g, depth + 1);
      } else {
        v = this.follow(pos + 1, (seat + 1) & 3, led, nWinSeat, nWinCard, nHi, np, alpha, beta, depth + 1);
      }
      h[seat] ^= 1 << c;
      if (maxing) {
        if (v > best) best = v;
        if (best > alpha) alpha = best;
      } else {
        if (v < best) best = v;
        if (best < beta) beta = best;
      }
      if (alpha >= beta) break;
    }
    return best;
  }

  /** Dernier pli : une carte par joueur, résultat direct. */
  lastTrick(leader) {
    const h = this.h;
    const c0 = 31 - Math.clz32(h[leader]);
    const led = c0 >> 3;
    let winSeat = leader, winCard = c0, tpts = this.pts[c0];
    for (let i = 1; i < 4; i++) {
      const s = (leader + i) & 3;
      const c = 31 - Math.clz32(h[s]);
      tpts += this.pts[c];
      if (this.beats(c, winCard, led)) { winSeat = s; winCard = c; }
    }
    return this.trickValue(winSeat, tpts, true);
  }

  orderLead(seat, depth, ttBest) {
    const h = this.h;
    const hand = h[seat];
    const others = (h[0] | h[1] | h[2] | h[3]) & ~hand;
    const buf = this.buf[depth], key = this.key[depth];
    let n = 0, m = hand;
    while (m) {
      const b = m & -m;
      const c = 31 - Math.clz32(b);
      m ^= b;
      const up = this.eqUp[c];
      if (up >= 0 && (hand & (1 << up)) !== 0 && c !== ttBest) continue;
      let k;
      if (c === ttBest) k = 1000;
      else {
        const master = (others & this.higher[c]) === 0;
        k = (master ? 100 : 0) + this.pts[c] * (master ? 1 : -1) + ((c >> 3) === this.trump ? 5 : 0);
      }
      // insertion triée décroissante
      let j = n++;
      while (j > 0 && key[j - 1] < k) { key[j] = key[j - 1]; buf[j] = buf[j - 1]; j--; }
      key[j] = k; buf[j] = c;
    }
    return n;
  }

  orderFollow(legal, seat, led, winSeat, winCard, depth) {
    const buf = this.buf[depth], key = this.key[depth];
    const partnerWins = ((winSeat ^ seat) & 1) === 0;
    let n = 0, m = legal;
    while (m) {
      const b = m & -m;
      const c = 31 - Math.clz32(b);
      m ^= b;
      const up = this.eqUp[c];
      if (up >= 0 && (legal & (1 << up)) !== 0) continue;
      let k;
      if (partnerWins) k = this.pts[c] * 2 - ((c >> 3) === this.trump ? 30 : 0);
      else if (this.beats(c, winCard, led)) k = 200 - this.pts[c] - ((c >> 3) === this.trump ? 20 : 0);
      else k = -this.pts[c];
      let j = n++;
      while (j > 0 && key[j - 1] < k) { key[j] = key[j - 1]; buf[j] = buf[j - 1]; j--; }
      key[j] = k; buf[j] = c;
    }
    return n;
  }

  /**
   * Évalue chaque coup légal de `seat` dans la position décrite.
   * hands : masques (cartes encore en main), trick : [{seat, card}] déjà posées dans le pli.
   * Retourne [{ card, value }] où value = valeur pour maxTeam des cartes restantes
   * (pli en cours compris).
   */
  evaluateMoves(hands, trick, seat, onlyCards = null, window = 0) {
    this.setHands(hands);
    const pos = trick.length;
    let led = -1, winSeat = -1, winCard = -1, hiTrump = -1, tpts = 0;
    for (const t of trick) {
      if (led < 0) { led = t.card >> 3; winSeat = t.seat; winCard = t.card; }
      else if (this.beats(t.card, winCard, led)) { winSeat = t.seat; winCard = t.card; }
      if ((t.card >> 3) === this.trump && (hiTrump < 0 || (this.higher[hiTrump] & (1 << t.card)) !== 0)) hiTrump = t.card;
      tpts += this.pts[t.card];
    }
    const legal = this.legalMask(seat, pos, led, winSeat, hiTrump);
    // Ordre : le coup le plus prometteur d'abord, pour que la fenêtre serve.
    let order;
    if (pos === 0) {
      const n = this.orderLead(seat, 39, -1);
      order = Array.from(this.buf[39].subarray(0, n));
      // orderLead ignore les cartes équivalentes : les rajouter en fin de liste
      for (const c of cardsOf(legal)) if (!order.includes(c)) order.push(c);
    } else {
      const n = this.orderFollow(legal, seat, led, winSeat, winCard, 39);
      order = Array.from(this.buf[39].subarray(0, n));
      for (const c of cardsOf(legal)) if (!order.includes(c)) order.push(c);
    }
    const maxing = (seat & 1) === this.maxTeam;
    const res = [];
    let best = null;
    for (const c of order) {
      if (onlyCards && !onlyCards.includes(c)) continue;
      let alpha = -INF, beta = INF;
      if (window > 0 && best !== null) {
        if (maxing) alpha = best - window; else beta = best + window;
      }
      const v = this.valueAfter(seat, c, pos, led, winSeat, winCard, hiTrump, tpts, alpha, beta);
      res.push({ card: c, value: v });
      if (best === null || (maxing ? v > best : v < best)) best = v;
    }
    return res;
  }

  valueAfter(seat, c, pos, led, winSeat, winCard, hiTrump, tpts, alpha = -INF, beta = INF) {
    const h = this.h;
    const tr = this.trump;
    if (pos === 0) { led = c >> 3; winSeat = seat; winCard = c; hiTrump = (c >> 3) === tr ? c : -1; }
    else {
      if (this.beats(c, winCard, led)) { winSeat = seat; winCard = c; }
      if ((c >> 3) === tr && (hiTrump < 0 || (this.higher[hiTrump] & (1 << c)) !== 0)) hiTrump = c;
    }
    const np = tpts + this.pts[c];
    h[seat] ^= 1 << c;
    let v;
    if (pos === 3) {
      const last = (h[0] | h[1] | h[2] | h[3]) === 0;
      const g = this.trickValue(winSeat, np, last);
      v = g + this.search(winSeat, alpha - g, beta - g, 0);
    } else {
      v = this.follow(pos + 1, (seat + 1) & 3, led, winSeat, winCard, hiTrump, np, alpha, beta, 0);
    }
    h[seat] ^= 1 << c;
    return v;
  }

  /** Valeur exacte depuis un début de pli. */
  solve(hands, leader) {
    this.setHands(hands);
    return this.search(leader, -INF, INF, 0);
  }
}
