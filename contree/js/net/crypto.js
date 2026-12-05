// Chiffrement de bout en bout : clé AES-GCM et sujet dérivés du code du salon.
// Format binaire d'un message : [1][iv 12 octets][AES-GCM( [flag][données] )]
//   flag 0 = JSON brut, 1 = JSON compressé (deflate-raw).
// Gros messages découpés : [2][id 8][index][total][morceau du message de type 1].

const te = new TextEncoder();
const td = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;

export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function normalizeCode(code) {
  return String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6);
}

export function isValidCode(code) {
  const c = String(code || '').toUpperCase();
  return c.length === 6 && [...c].every((ch) => CODE_ALPHABET.includes(ch));
}

export function randomCode(n = 6) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join('');
}

export function randomId(bytes = 8) {
  const a = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Dérive { key, topic } du code. PBKDF2 lent volontairement : rend coûteux le devinage du code. */
export async function deriveRoom(code) {
  const c = String(code).toUpperCase();
  const base = await subtle().importKey('raw', te.encode('contree/v1/' + c), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await subtle().deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('contree.salon.v1'), iterations: 60000 }, base, 384));
  const key = await subtle().importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const topic = Array.from(bits.slice(32, 48), (x) => x.toString(16).padStart(2, '0')).join('');
  return { key, topic };
}

async function pipe(bytes, stream) {
  const s = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(s).arrayBuffer());
}

const canCompress = () => typeof globalThis.CompressionStream === 'function';

export async function encodePlain(obj) {
  const json = te.encode(JSON.stringify(obj));
  if (json.length > 600 && canCompress()) {
    try {
      const z = await pipe(json, new CompressionStream('deflate-raw'));
      if (z.length < json.length) return concat([new Uint8Array([1]), z]);
    } catch { /* repli sans compression */ }
  }
  return concat([new Uint8Array([0]), json]);
}

export async function decodePlain(bytes) {
  const flag = bytes[0];
  let body = bytes.subarray(1);
  if (flag === 1) body = await pipe(body, new DecompressionStream('deflate-raw'));
  else if (flag !== 0) throw new Error('format inconnu');
  return JSON.parse(td.decode(body));
}

export async function encrypt(key, obj) {
  const plain = await encodePlain(obj);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, plain));
  return concat([new Uint8Array([1]), iv, ct]);
}

export async function decrypt(key, bytes) {
  if (bytes[0] !== 1) throw new Error('version inconnue');
  const iv = bytes.subarray(1, 13);
  const plain = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv }, key, bytes.subarray(13)));
  return decodePlain(plain);
}

export const CHUNK = 30000;

/** Découpe un message chiffré trop gros en morceaux autonomes. */
export function split(bytes, max = CHUNK) {
  if (bytes.length <= max) return [bytes];
  const id = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const n = Math.ceil(bytes.length / max);
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(concat([new Uint8Array([2]), id, new Uint8Array([i, n]), bytes.subarray(i * max, (i + 1) * max)]));
  }
  return out;
}

/** Recolle les morceaux ; renvoie le message complet ou null s'il en manque. */
export class Reassembler {
  constructor() { this.parts = new Map(); }
  push(bytes) {
    if (bytes[0] !== 2) return bytes;
    const id = Array.from(bytes.subarray(1, 9)).join(',');
    const i = bytes[9], n = bytes[10];
    let e = this.parts.get(id);
    if (!e) { e = { n, got: new Map(), at: Date.now() }; this.parts.set(id, e); }
    e.got.set(i, bytes.subarray(11));
    if (e.got.size < n) { this.gc(); return null; }
    this.parts.delete(id);
    return concat(Array.from({ length: n }, (_, k) => e.got.get(k)));
  }
  gc() {
    const now = Date.now();
    for (const [k, e] of this.parts) if (now - e.at > 60000) this.parts.delete(k);
  }
}

export function concat(arrs) {
  const len = arrs.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(str) {
  const s = atob(str);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
