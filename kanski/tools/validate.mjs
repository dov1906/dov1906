// Usage: node validate.mjs <dir-or-file> ...   — vérifie le format des fiches
import fs from 'node:fs'; import path from 'node:path';
const SYM = ["oeil-rouge-douloureux","oeil-rouge-indolore","bav-brutale","bav-progressive","halos-colores","cephalees","douleur-oculaire","photophobie","larmoiement","deficit-champ-visuel","asymptomatique","vision-floue-transitoire","buphtalmie","leucocorie","anisocorie","diplopie","exophtalmie","ptosis","myodesopsies-phosphenes","metamorphopsies","hemeralopie","traumatisme","nausees-vomissements","cornee-trouble","hyphema","heterochromie","post-operatoire"];
const CLES = ["terrain","classification","symptomes","signes","bilan","diagnostic-differentiel","traitement","suivi","technique","indications","complications","pieges","molecules","effets-secondaires","pronostic","physiologie","mesure"];
const files = process.argv.slice(2).flatMap(p => fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter(f=>f.endsWith('.json')).map(f=>path.join(p,f)) : [p]);
let bad = 0;
const words = s => String(s).trim().split(/\s+/).length;
for (const f of files) {
  const errs = []; const E = m => errs.push(m);
  let d; try { d = JSON.parse(fs.readFileSync(f,'utf8')); } catch (e) { console.log(`✗ ${f}: JSON invalide — ${e.message}`); bad++; continue; }
  const str = (k,max) => { if (typeof d[k] !== 'string' || !d[k].trim()) E(`${k} manquant`); else if (max && d[k].length > max) E(`${k} trop long (${d[k].length} > ${max})`); };
  str('id'); str('titre',52); str('accroche',110); str('pages'); str('resume',330);
  if (d.id && path.basename(f) !== d.id + '.json') E(`nom de fichier ≠ id`);
  if (d.bloc !== 'glaucome') E('bloc doit valoir "glaucome"');
  if (typeof d.ordre !== 'number') E('ordre (nombre) manquant');
  if (![1,2,3].includes(d.tour)) E('tour doit valoir 1, 2 ou 3');
  if (typeof d.urgence !== 'boolean') E('urgence (booléen) manquant');
  if (!(d.duree >= 6 && d.duree <= 15)) E('duree entre 6 et 15');
  if (!Array.isArray(d.symptomes)) E('symptomes (tableau) manquant'); else for (const s of d.symptomes) if (!SYM.includes(s)) E(`symptome inconnu: ${s}`);
  if (!Array.isArray(d.sections) || d.sections.length < 3 || d.sections.length > 6) E('3 à 6 sections attendues');
  else d.sections.forEach((s,i) => {
    if (!CLES.includes(s.cle)) E(`section ${i}: cle inconnue "${s.cle}"`);
    if (!s.titre) E(`section ${i}: titre manquant`);
    if (!Array.isArray(s.items) || s.items.length < 1 || s.items.length > 8) E(`section ${i}: 1 à 8 items`);
    else s.items.forEach((it,j) => {
      const t = typeof it === 'string' ? it : it && it.t;
      if (typeof t !== 'string' || !t.trim()) E(`section ${i} item ${j}: texte manquant`);
      else if (words(t) > 34) E(`section ${i} item ${j}: trop long (${words(t)} mots)`);
      if (typeof it === 'object' && it.sous && (!Array.isArray(it.sous) || it.sous.some(x => typeof x !== 'string'))) E(`section ${i} item ${j}: sous doit être un tableau de textes`);
    });
    if (s.tableau) { const tb = s.tableau; if (!Array.isArray(tb.colonnes) || !Array.isArray(tb.lignes) || tb.colonnes.length > 5 || tb.lignes.some(l => !Array.isArray(l) || l.length !== tb.colonnes.length)) E(`section ${i}: tableau mal formé`); }
  });
  if (!Array.isArray(d.aRetenir) || d.aRetenir.length < 2 || d.aRetenir.length > 5) E('aRetenir: 2 à 5 points');
  if (d.mnemo !== null && !(d.mnemo && d.mnemo.titre && d.mnemo.texte)) E('mnemo: null ou {titre, texte}');
  if (!Array.isArray(d.figures)) E('figures (tableau, éventuellement vide) manquant');
  else for (const g of d.figures) if (!/^11\.\d+$/.test(g.num||'') || !g.legende) E(`figure mal formée: ${JSON.stringify(g)}`);
  if (!Array.isArray(d.quiz) || d.quiz.length < 6 || d.quiz.length > 8) E('quiz: 6 à 8 questions');
  else { const types = new Set();
    d.quiz.forEach((q,i) => { types.add(q.type);
      if (!q.q) E(`quiz ${i}: q manquant`); if (!q.explication) E(`quiz ${i}: explication manquante`);
      if (q.figure && !/^11\.\d+$/.test(q.figure)) E(`quiz ${i}: figure mal formée`);
      if (q.type === 'vf') { if (typeof q.vrai !== 'boolean') E(`quiz ${i}: vrai (booléen) manquant`); }
      else if (['qcu','qcm','cas'].includes(q.type)) {
        if (!Array.isArray(q.options) || q.options.length < 3 || q.options.length > 5) E(`quiz ${i}: 3 à 5 options`);
        if (!Array.isArray(q.bonnes) || !q.bonnes.length || q.bonnes.some(b => !Number.isInteger(b) || b < 0 || b >= (q.options||[]).length)) E(`quiz ${i}: bonnes invalide`);
        if (q.type !== 'qcm' && q.bonnes && q.bonnes.length !== 1) E(`quiz ${i}: ${q.type} = une seule bonne réponse`);
        if (q.type === 'qcm' && q.bonnes && q.bonnes.length < 2) E(`quiz ${i}: qcm = au moins 2 bonnes réponses`);
        if (q.type === 'cas' && !q.vignette) E(`quiz ${i}: vignette manquante`);
      } else E(`quiz ${i}: type inconnu "${q.type}"`);
    });
    if (types.size < 3) E('quiz: au moins 3 types différents (qcu, qcm, vf, cas)');
  }
  if (!Array.isArray(d.cartes) || d.cartes.length < 4 || d.cartes.length > 6) E('cartes: 4 à 6'); else d.cartes.forEach((c,i) => { if (!c.recto || !c.verso) E(`carte ${i}: recto/verso manquant`); });
  if (errs.length) { bad++; console.log(`✗ ${path.basename(f)}\n   - ` + errs.join('\n   - ')); } else console.log(`✓ ${path.basename(f)}`);
}
console.log(`\n${files.length - bad}/${files.length} fiches valides`); process.exit(bad ? 1 : 0);
