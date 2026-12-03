// Assemble les fiches puis chiffre le tout avec le code secret
// (AES-GCM, clé dérivée par PBKDF2). Seul le fichier chiffré est publié :
// les sources en clair ne vont jamais dans le dépôt.
//
// Le contenu publié se limite aux fiches de synthèse. Le texte et les images
// du livre n'y figurent pas : chaque fiche renvoie à la page et aux figures
// du Kanski à ouvrir.
//
// Usage : node tools/build-content.mjs <dossier-source> <CODE-SECRET>
//   <dossier-source>/content/<bloc>/*.json     fiches
//   <dossier-source>/figs/<chapitre>/index.json  page de chaque figure (facultatif)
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

const ITER = 600000;
async function encrypt(obj, name) {
  const plain = new TextEncoder().encode(JSON.stringify(obj));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = Buffer.concat([Buffer.from('KSK1'), salt, iv, ct]);
  fs.writeFileSync(path.join(outDir, name), out);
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

// Page du livre de chaque figure, pour afficher « Fig. 11.32 — p. 372 »
const figPage = {};
const figRoot = path.join(src, 'figs');
if (fs.existsSync(figRoot)) {
  for (const ch of fs.readdirSync(figRoot)) {
    const idx = path.join(figRoot, ch, 'index.json');
    if (fs.existsSync(idx)) for (const [num, v] of Object.entries(JSON.parse(fs.readFileSync(idx, 'utf8')))) figPage[num] = v.page;
  }
}

const fiches = [];
let dropped = 0;
const contentRoot = path.join(src, 'content');
for (const bloc of fs.readdirSync(contentRoot)) {
  const dir = path.join(contentRoot, bloc);
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    d.figures = (d.figures || []).map(g => ({ num: g.num, legende: g.legende, page: figPage[g.num] || null }));
    // Les questions qui exigent de voir une image du livre ne sont pas publiées :
    // l'application n'embarque pas les figures.
    const before = d.quiz.length;
    d.quiz = d.quiz.filter(q => !q.figure);
    dropped += before - d.quiz.length;
    fiches.push(d);
  }
}
fiches.sort((a, b) => a.bloc.localeCompare(b.bloc) || a.ordre - b.ordre);

const version = new Date().toISOString().slice(0, 16);
const size = await encrypt({ version, blocs: BLOCS, fiches }, 'content.enc');
fs.writeFileSync(path.join(outDir, 'version.json'), JSON.stringify({ version, fiches: fiches.length }));
console.log(`${fiches.length} fiches · content.enc ${(size / 1024).toFixed(0)} Ko · version ${version}`);
if (dropped) console.log(`${dropped} question(s) sur image écartée(s)`);
const thin = fiches.filter(f => f.quiz.length < 5).map(f => `${f.id} (${f.quiz.length})`);
if (thin.length) console.log('Fiches avec moins de 5 questions :', thin.join(', '));
