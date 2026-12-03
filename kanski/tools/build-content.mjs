// Assemble le contenu puis chiffre le tout avec le code secret
// (AES-GCM, clé dérivée par PBKDF2). Seuls des fichiers chiffrés sont publiés :
// les sources en clair ne vont jamais dans le dépôt.
//
// Usage : node tools/build-content.mjs <dossier-source> <CODE-SECRET>
//   <dossier-source>/content/<bloc>/*.json        fiches
//   <dossier-source>/figs/ch<N>/index.json + fig-N-x.jpg   figures du chapitre (tools/figs.py)
//   <dossier-source>/ch<N>/p<page>.txt            texte des pages, pour l'assistant
//
// Sorties : data/content.enc (fiches), data/fig/<num>.enc (une image par fichier),
// data/txt/<bloc>.enc (texte des pages), data/version.json.
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto as crypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [src, rawCode] = process.argv.slice(2);
if (!src || !rawCode) { console.error('Usage : node tools/build-content.mjs <dossier-source> <CODE-SECRET>'); process.exit(1); }
const code = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
const outDir = path.join(here, '..', 'data');
fs.mkdirSync(outDir, { recursive: true });

// Une seule clé par construction. Le sel est repris du content.enc existant pour que les
// fichiers d'images inchangés restent identiques d'une construction à l'autre (pas de
// réécriture de tout le dossier à chaque fois).
const ITER = 600000;
const prev = path.join(outDir, 'content.enc');
const old = fs.existsSync(prev) ? fs.readFileSync(prev) : null;
const salt = old && old.subarray(0, 4).toString() === 'KSK1' ? new Uint8Array(old.subarray(4, 20)) : crypto.getRandomValues(new Uint8Array(16));
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, 512));
const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt']);   // la même que celle dérivée dans le navigateur
const ivKey = await crypto.subtle.importKey('raw', bits.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);

// content.enc : KSK1 | sel(16) | iv(12) | chiffré — iv aléatoire.
async function encryptMain(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  const out = Buffer.concat([Buffer.from('KSK1'), salt, iv, ct]);
  fs.writeFileSync(prev, out);
  return out.length;
}
// Annexes : KSK2 | iv(12) | chiffré — iv tiré du contenu (HMAC), donc sortie stable pour un contenu identique.
async function encryptAsset(bytes, rel) {
  const iv = new Uint8Array(await crypto.subtle.sign('HMAC', ivKey, bytes)).slice(0, 12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const out = Buffer.concat([Buffer.from('KSK2'), iv, ct]);
  const file = path.join(outDir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file) || !fs.readFileSync(file).equals(out)) fs.writeFileSync(file, out);
  return out.length;
}

// Blocs du parcours (le pilote ne contient que le glaucome ; les autres s'affichent « bientôt »)
const BLOCS = [
  { id: 'bases', titre: 'Bases', sousTitre: "Techniques d'examen", prevu: 12 },
  { id: 'annexes', titre: 'Annexes et orbite', sousTitre: 'Paupières, lacrymal, orbite', prevu: 71 },
  { id: 'surface', titre: 'Surface oculaire', sousTitre: 'Conjonctive, cornée, sclère', prevu: 82 },
  { id: 'cristallin', titre: 'Cristallin', sousTitre: 'Cataracte et chirurgie', prevu: 18 },
  { id: 'glaucome', titre: 'Glaucome', sousTitre: 'Chapitre 11 du Kanski', chapitre: 11 },
  { id: 'uveites', titre: 'Uvéites', sousTitre: 'Chapitre 12', prevu: 45 },
  { id: 'retine-med', titre: 'Rétine médicale', sousTitre: 'Vasculaire, macula, dystrophies', prevu: 84 },
  { id: 'retine-chir', titre: 'Rétine chirurgicale', sousTitre: 'Décollement, vitré, traumatologie', prevu: 30 },
  { id: 'neuro', titre: 'Neuro-ophtalmologie', sousTitre: 'Et strabisme', prevu: 62 },
  { id: 'tumeurs', titre: 'Tumeurs et médicaments', sousTitre: 'Chapitres 20 et 21', prevu: 38 },
];

// Figures : une image chiffrée par fichier, chargée à la demande.
const figs = {};   // num -> { page, w, h }
const figRoot = path.join(src, 'figs');
const keep = new Set(); let figBytes = 0;
if (fs.existsSync(figRoot)) {
  for (const ch of fs.readdirSync(figRoot)) {
    const idx = path.join(figRoot, ch, 'index.json');
    if (!fs.existsSync(idx)) continue;
    for (const [num, v] of Object.entries(JSON.parse(fs.readFileSync(idx, 'utf8')))) {
      const slug = num.replace('.', '-'), img = path.join(figRoot, ch, `fig-${slug}.jpg`);
      if (!fs.existsSync(img)) continue;
      figs[num] = { page: v.page, w: v.w, h: v.h };
      figBytes += await encryptAsset(fs.readFileSync(img), `fig/${slug}.enc`);
      keep.add(`${slug}.enc`);
    }
  }
}
const figOut = path.join(outDir, 'fig');
if (fs.existsSync(figOut)) for (const f of fs.readdirSync(figOut)) if (!keep.has(f)) fs.rmSync(path.join(figOut, f));

const fiches = [];
const missing = [];
const contentRoot = path.join(src, 'content');
for (const bloc of fs.readdirSync(contentRoot)) {
  const dir = path.join(contentRoot, bloc);
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    d.figures = (d.figures || []).map(g => ({ num: g.num, legende: g.legende, ...(figs[g.num] || {}) }));
    for (const g of d.figures) if (!figs[g.num]) missing.push(`${d.id} fig. ${g.num}`);
    // Une question sur image dont la figure manque ne peut pas être posée.
    d.quiz = d.quiz.filter(q => { if (q.figure && !figs[q.figure]) { missing.push(`${d.id} question fig. ${q.figure}`); return false; } return true; })
      .map(q => (q.figure ? { ...q, figW: figs[q.figure].w, figH: figs[q.figure].h } : q));
    fiches.push(d);
  }
}
fiches.sort((a, b) => a.bloc.localeCompare(b.bloc) || a.ordre - b.ordre);

// Texte des pages du livre, par bloc, pour l'assistant.
let txtBytes = 0;
for (const b of BLOCS.filter(b => b.chapitre)) {
  const dir = path.join(src, `ch${b.chapitre}`);
  if (!fs.existsSync(dir)) continue;
  const pages = {};
  for (const f of fs.readdirSync(dir)) { const m = f.match(/^p(\d+)\.txt$/); if (m) pages[m[1]] = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\f/g, '').replace(/\n{3,}/g, '\n\n').trim(); }
  txtBytes += await encryptAsset(new TextEncoder().encode(JSON.stringify({ pages })), `txt/${b.id}.enc`);
  b.texte = true;
}

const version = new Date().toISOString().slice(0, 16);
const size = await encryptMain({ version, blocs: BLOCS, fiches });
fs.writeFileSync(path.join(outDir, 'version.json'), JSON.stringify({ version, fiches: fiches.length }));
const nq = fiches.reduce((n, f) => n + f.quiz.filter(q => q.figure).length, 0);
console.log(`${fiches.length} fiches · content.enc ${(size / 1024).toFixed(0)} Ko · ${keep.size} figures ${(figBytes / 1048576).toFixed(1)} Mo · texte ${(txtBytes / 1024).toFixed(0)} Ko · ${nq} questions sur image · version ${version}`);
if (missing.length) console.log('Figures introuvables :', missing.join(', '));
const thin = fiches.filter(f => f.quiz.length < 5).map(f => `${f.id} (${f.quiz.length})`);
if (thin.length) console.log('Fiches avec moins de 5 questions :', thin.join(', '));
