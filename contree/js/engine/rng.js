// Générateur pseudo-aléatoire à graine (sfc32), état sérialisable.

export function seedFromString(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  const out = [];
  for (let i = 0; i < 4; i++) {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    out.push(h >>> 0);
  }
  return out;
}

export function randomSeed() {
  const a = new Uint32Array(4);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(a);
  else for (let i = 0; i < 4; i++) a[i] = (Math.random() * 2 ** 32) >>> 0;
  return Array.from(a);
}

/** Avance l'état et renvoie un flottant dans [0, 1). L'état (tableau de 4 entiers) est modifié. */
export function nextFloat(st) {
  let [a, b, c, d] = st;
  a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
  const t = (a + b) | 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) | 0;
  c = (c << 21) | (c >>> 11);
  d = (d + 1) | 0;
  const r = (t + d) | 0;
  c = (c + r) | 0;
  st[0] = a >>> 0; st[1] = b >>> 0; st[2] = c >>> 0; st[3] = d >>> 0;
  return (r >>> 0) / 4294967296;
}

export function nextInt(st, n) {
  return Math.floor(nextFloat(st) * n);
}

export function shuffleInPlace(arr, st) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = nextInt(st, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Petit objet pratique autour d'un état. */
export class Rng {
  constructor(seed = randomSeed()) {
    this.s = Array.isArray(seed) ? [...seed] : seedFromString(String(seed));
    for (let i = 0; i < 12; i++) nextFloat(this.s);
  }
  float() { return nextFloat(this.s); }
  int(n) { return nextInt(this.s, n); }
  pick(arr) { return arr[this.int(arr.length)]; }
  shuffle(arr) { return shuffleInPlace(arr, this.s); }
}
