// Les images et le texte du livre sont lus dans le PDF du lecteur, sur son appareil.
// Le site ne contient aucune page du livre : seulement l'emplacement des figures (page et cadre).
// Les PDF ajoutés restent dans le stockage local du navigateur (IndexedDB) et n'en sortent pas.
import { data } from './core.js';

// Le livre tient en un fichier ou en trois ; on reconnaît chaque fichier à son nombre de pages.
// off : page du PDF = page du livre + off.
const PARTS = [
  { id: 'a', pages: 300, off: 16, de: 1, a: 284 },
  { id: 'b', pages: 302, off: -284, de: 285, a: 586 },
  { id: 'c', pages: 340, off: -586, de: 587, a: 926 },
  { id: 't', pages: 942, off: 16, de: 1, a: 926 },
];
const SCALE = 2.5;   // 180 points par pouce : net en plein écran sur un téléphone

let dbp = null;
const db = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open('iris-livre', 1);
  r.onupgradeneeded = () => { for (const s of ['pdf', 'fig', 'txt']) r.result.createObjectStore(s); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
}));
const tx = async (store, mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(store, mode); const rq = fn(t.objectStore(store)); t.oncomplete = () => res(rq?.result); t.onerror = t.onabort = () => rej(t.error); });
};
const get = (s, k) => tx(s, 'readonly', o => o.get(k)).catch(() => undefined);
const put = (s, k, v) => tx(s, 'readwrite', o => o.put(v, k)).catch(() => {});

let libP = null;
const lib = () => libP || (libP = import('../vendor/pdfjs/pdf.min.mjs').then(m => { m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href; return m; }));
// Ouvre un PDF sans le charger en entier : le lecteur demande les morceaux dont il a besoin.
async function ouvrir(blob) {
  const m = await lib();
  const tr = new m.PDFDataRangeTransport(blob.size, null);
  tr.requestDataRange = (begin, end) => { blob.slice(begin, end).arrayBuffer().then(b => tr.onDataRange(begin, new Uint8Array(b))); };
  return m.getDocument({ range: tr, length: blob.size, disableAutoFetch: true, disableStream: true, rangeChunkSize: 262144, wasmUrl: new URL('../vendor/pdfjs/wasm/', import.meta.url).href, standardFontDataUrl: new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href }).promise;
}

// ---------- fichiers du lecteur ----------
let partsP = null;   // parties présentes : { a: {nom}, … }
const presentes = () => partsP || (partsP = (async () => { const o = {}; for (const p of PARTS) { const v = await get('pdf', p.id); if (v) o[p.id] = { nom: v.nom }; } return o; })());
// État pour l'écran Réglages : les trois tranches du livre, présentes ou non.
export async function etatLivre() {
  const o = await presentes();
  return PARTS.slice(0, 3).map(p => ({ de: p.de, a: p.a, ok: !!(o[p.id] || o.t) }));
}
export async function aUnPdf() { return Object.keys(await presentes()).length > 0; }
// Ajoute un ou plusieurs PDF. Renvoie pour chacun { nom, ok, de, a }.
export async function ajouter(files) {
  const out = [];
  for (const f of files) {
    let n = 0;
    try { const doc = await ouvrir(f); n = doc.numPages; await doc.loadingTask.destroy(); } catch { /* pas un PDF lisible */ }
    const p = PARTS.find(x => x.pages === n);
    if (p) { await put('pdf', p.id, { blob: f, nom: f.name }); docs.delete(p.id); }
    out.push({ nom: f.name, ok: !!p, de: p?.de, a: p?.a });
  }
  partsP = null; memo.clear();
  return out;
}
export async function retirer() {
  for (const s of ['pdf', 'fig', 'txt']) await tx(s, 'readwrite', o => o.clear()).catch(() => {});
  for (const d of docs.values()) d.then(x => x.loadingTask.destroy()).catch(() => {});
  docs.clear(); partsP = null; memo.clear();
}

const docs = new Map();
async function source(page) {
  const o = await presentes();
  const p = PARTS.find(x => o[x.id] && page >= x.de && page <= x.a);
  if (!p) return null;
  if (!docs.has(p.id)) docs.set(p.id, get('pdf', p.id).then(v => ouvrir(v.blob)));
  return { doc: await docs.get(p.id), local: page + p.off };
}

// Une seule page rendue à la fois : le rendu occupe de la mémoire.
let queue = Promise.resolve();
const enFile = fn => { const r = queue.then(fn, fn); queue = r.catch(() => {}); return r; };
const cle = num => `${num}@${data.figs[num].b.join(',')}`;

async function rendre(num) {
  const g = data.figs[num]; if (!g) throw new Error('inconnue');
  const deja = await get('fig', cle(num)); if (deja) return deja;
  const src = await source(g.p); if (!src) throw new Error('pdf');
  return enFile(async () => {
    const again = await get('fig', cle(num)); if (again) return again;
    const page = await src.doc.getPage(src.local);
    const vp = page.getViewport({ scale: SCALE });
    const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    await page.render({ canvas: cv, canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    // Tant que la page est rendue, on découpe toutes ses figures.
    let mine = null;
    for (const [n, h] of Object.entries(data.figs)) {
      if (h.p !== g.p) continue;
      const [x0, y0, x1, y1] = h.b.map(v => Math.round(v * SCALE));
      const c = document.createElement('canvas'); c.width = x1 - x0; c.height = y1 - y0;
      c.getContext('2d').drawImage(cv, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86));
      if (blob) { await put('fig', cle(n), blob); if (n === num) mine = blob; }
      c.width = c.height = 0;
    }
    cv.width = cv.height = 0; page.cleanup();
    if (!mine) throw new Error('rendu');
    return mine;
  });
}

const memo = new Map();
const once = (k, fn) => { if (!memo.has(k)) memo.set(k, fn().catch(e => { memo.delete(k); throw e; })); return memo.get(k); };
// Adresse locale de l'image d'une figure (« 11.32 »). Lève 'pdf' si le PDF correspondant n'est pas ajouté.
export const figURL = num => once('u' + num, async () => URL.createObjectURL(await rendre(num)));
// La figure peut-elle être affichée sur cet appareil ?
export async function dispo(num) {
  const g = data.figs[num]; if (!g) return false;
  if (await get('fig', cle(num))) return true;
  const o = await presentes();
  return PARTS.some(x => o[x.id] && g.p >= x.de && g.p <= x.a);
}
// La même image en base64, pour la joindre à une question posée à l'assistant.
export async function figB64(num) {
  const u8 = new Uint8Array(await (await rendre(num)).arrayBuffer()); let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
// Texte d'une page du livre, lu dans le PDF du lecteur (null si le PDF n'est pas là).
export async function textePage(p) {
  const deja = await get('txt', p); if (deja != null) return deja;
  const src = await source(p); if (!src) return null;
  return enFile(async () => {
    const page = await src.doc.getPage(src.local);
    const tc = await page.getTextContent();
    let s = ''; for (const it of tc.items) s += it.str + (it.hasEOL ? '\n' : '');
    page.cleanup(); s = s.replace(/\n{3,}/g, '\n\n').trim();
    await put('txt', p, s);
    return s;
  });
}
