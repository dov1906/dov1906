// Assemble les fiches puis chiffre le tout avec le code secret
// (AES-GCM, clé dérivée par PBKDF2). Seul le fichier chiffré est publié :
// les sources en clair ne vont jamais dans le dépôt.
//
// Le site ne contient ni les pages ni les images du livre. Pour chaque figure citée par
// une fiche, on publie seulement son emplacement (page et cadre) : l'application la lit
// dans le PDF du lecteur, sur son appareil (js/livre.js).
//
// Usage : node tools/build-content.mjs <dossier-source> <CODE-SECRET>
//   <dossier-source>/content/<bloc>/*.json   fiches
//   <dossier-source>/figidx/*.json           emplacement des figures (tools/figindex.py)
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

// content.enc : KSK1 | sel(16) | iv(12) | chiffré
const ITER = 600000;
async function encrypt(obj, name) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  const out = Buffer.concat([Buffer.from('KSK1'), salt, iv, ct]);
  fs.writeFileSync(path.join(outDir, name), out);
  return out.length;
}

// Blocs du parcours (le pilote ne contient que le glaucome ; les autres s'affichent « bientôt »)
const BLOCS = [
  { id: 'bases', titre: "Bases de l'examen", sousTitre: "Chapitre 1 · techniques d'examen" },
  { id: 'paupieres', titre: 'Paupières', sousTitre: 'Chapitre 2' },
  { id: 'orbite', titre: 'Voies lacrymales et orbite', sousTitre: 'Chapitres 3 et 4' },
  { id: 'surface', titre: 'Surface oculaire', sousTitre: 'Chapitres 5 et 6 · sécheresse, conjonctive' },
  { id: 'cornee', titre: 'Cornée et sclère', sousTitre: 'Chapitres 7 à 9 · cornée, chirurgie réfractive, sclère' },
  { id: 'cristallin', titre: 'Cristallin', sousTitre: 'Chapitre 10 · cataracte et chirurgie' },
  { id: 'glaucome', titre: 'Glaucome', sousTitre: 'Chapitre 11' },
  { id: 'uveites', titre: 'Uvéites', sousTitre: 'Chapitre 12' },
  { id: 'retine-vasc', titre: 'Rétine vasculaire', sousTitre: 'Chapitre 13 · diabète, occlusions, prématurité' },
  { id: 'macula', titre: 'Macula', sousTitre: 'Chapitre 14 · DMLA et maculopathies acquises' },
  { id: 'dystrophies', titre: 'Dystrophies rétiniennes', sousTitre: 'Chapitre 15 · formes héréditaires' },
  { id: 'retine-chir', titre: 'Décollement de rétine et vitré', sousTitre: 'Chapitres 16 et 17' },
  { id: 'strabisme', titre: 'Strabisme', sousTitre: 'Chapitre 18' },
  { id: 'neuro', titre: 'Neuro-ophtalmologie', sousTitre: 'Chapitre 19' },
  { id: 'tumeurs', titre: 'Tumeurs et médicaments', sousTitre: 'Chapitres 20 et 21 · tumeurs, effets des traitements' },
  { id: 'trauma', titre: 'Traumatologie', sousTitre: 'Chapitre 22' },
];

// Emplacement des figures : num -> { page, box: [x0, y0, x1, y1] en points, origine en haut à gauche }
const where = {};
const idxDir = path.join(src, 'figidx');
if (fs.existsSync(idxDir)) for (const f of fs.readdirSync(idxDir).filter(f => f.endsWith('.json'))) Object.assign(where, JSON.parse(fs.readFileSync(path.join(idxDir, f), 'utf8')));
const dims = n => ({ page: where[n].page, w: Math.round(where[n].box[2] - where[n].box[0]), h: Math.round(where[n].box[3] - where[n].box[1]) });

const fiches = [], figs = {}, missing = [];
const contentRoot = path.join(src, 'content');
for (const bloc of fs.readdirSync(contentRoot)) {
  const dir = path.join(contentRoot, bloc);
  if (!BLOCS.some(b => b.id === bloc)) continue;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    d.figures = (d.figures || []).map(g => {
      if (!where[g.num]) { missing.push(`${d.id} fig. ${g.num}`); return { num: g.num, legende: g.legende }; }
      figs[g.num] = { p: where[g.num].page, b: where[g.num].box };
      return { num: g.num, legende: g.legende, ...dims(g.num) };
    });
    // Une question sur image dont la figure n'est pas repérée ne peut pas être posée.
    d.quiz = d.quiz.filter(q => { if (q.figure && !where[q.figure]) { missing.push(`${d.id} question fig. ${q.figure}`); return false; } return true; })
      .map(q => { if (!q.figure) return q; figs[q.figure] = { p: where[q.figure].page, b: where[q.figure].box }; const { w, h } = dims(q.figure); return { ...q, figW: w, figH: h }; });
    fiches.push(d);
  }
}
const rang = id => BLOCS.findIndex(b => b.id === id);
fiches.sort((a, b) => rang(a.bloc) - rang(b.bloc) || a.ordre - b.ordre);

const version = new Date().toISOString().slice(0, 16);
const size = await encrypt({ version, blocs: BLOCS, fiches, figs }, 'content.enc');
fs.writeFileSync(path.join(outDir, 'version.json'), JSON.stringify({ version, fiches: fiches.length }));
const nq = fiches.reduce((n, f) => n + f.quiz.filter(q => q.figure).length, 0);
const parBloc = BLOCS.map(b => [b.titre, fiches.filter(f => f.bloc === b.id).length]).filter(x => x[1]).map(x => `${x[0]} ${x[1]}`).join(', ');
console.log(`${fiches.length} fiches (${parBloc}) · content.enc ${(size / 1024).toFixed(0)} Ko · ${Object.keys(figs).length} figures repérées · ${nq} questions sur image · version ${version}`);
if (missing.length) console.log('Figures non repérées :', missing.join(', '));
const thin = fiches.filter(f => f.quiz.length < 5).map(f => `${f.id} (${f.quiz.length})`);
if (thin.length) console.log('Fiches avec moins de 5 questions :', thin.join(', '));
