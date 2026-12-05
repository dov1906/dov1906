// Déverrouillage du contenu, stockage local de la progression, révisions espacées.

const ITER = 600000;
const LS = {
  get(k, d) { try { const v = localStorage.getItem('iris.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('iris.' + k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
  del(k) { try { localStorage.removeItem('iris.' + k); } catch { /* idem */ } },
};
export { LS };

export const normCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function decrypt(buf, code) {
  const u8 = new Uint8Array(buf);
  if (new TextDecoder().decode(u8.slice(0, 4)) !== 'KSK1') throw new Error('format');
  const salt = u8.slice(4, 20), iv = u8.slice(20, 32), ct = u8.slice(32);
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return JSON.parse(new TextDecoder().decode(plain));
}

// Renvoie le contenu déchiffré, ou lève 'code' si le code est faux, 'reseau' si le fichier est injoignable.
export async function unlock(code) {
  let buf;
  try {
    const r = await fetch('data/content.enc', { cache: 'no-cache' });
    if (!r.ok) throw new Error(String(r.status));
    buf = await r.arrayBuffer();
  } catch { throw new Error('reseau'); }
  try { return await decrypt(buf, normCode(code)); } catch { throw new Error('code'); }
}

// ---------- Progression ----------
// state.fiches[id] = { vu: ts, valide: ts|null, score: 0..1, essais: n, stage: bool }
// state.srs[cle]   = { due: jour, pas: n, ok: n, ko: n }   cle = "<ficheId>#c<i>" (carte) ou "<ficheId>#q<i>" (question ratée)
// state.jours[jour] = nombre de sessions ce jour-là
const DAY = 86400000;
export const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / DAY);
const PAS = [1, 3, 7, 21, 60, 150];

export const store = {
  state: LS.get('state', { fiches: {}, srs: {}, jours: {}, xp: 0 }),
  save() { LS.set('state', this.state); },
  fiche(id) { return this.state.fiches[id] || null; },
  marquerVue(id, stage = false) {
    const f = this.state.fiches[id] || (this.state.fiches[id] = { vu: Date.now(), valide: null, score: 0, essais: 0 });
    if (stage) f.stage = true;
    f.dernier = Date.now();
    this.save();
  },
  // Fin de quiz : valide la fiche si le score atteint le seuil, programme cartes et questions ratées.
  // resultats suit l'ordre de fiche.quiz ; null = question non posée (image indisponible sur l'appareil).
  finQuiz(fiche, resultats) {
    const f = this.state.fiches[fiche.id] || (this.state.fiches[fiche.id] = { vu: Date.now(), valide: null, score: 0, essais: 0 });
    const faits = resultats.filter(r => r != null);
    const bons = faits.filter(Boolean).length;
    const score = faits.length ? bons / faits.length : 0;
    f.essais++; f.score = Math.max(f.score, score); f.dernier = Date.now();
    const premiere = !f.valide && score >= 0.6;
    if (premiere) f.valide = Date.now();
    const t = today();
    if (f.valide) fiche.cartes.forEach((_, i) => { const k = `${fiche.id}#c${i}`; if (!this.state.srs[k]) this.state.srs[k] = { due: t + 1, pas: 0, ok: 0, ko: 0 }; });
    resultats.forEach((ok, i) => { const k = `${fiche.id}#q${i}`; if (ok === false) this.state.srs[k] = { due: t + 1, pas: 0, ok: 0, ko: (this.state.srs[k]?.ko || 0) + 1 }; });
    const gain = bons * 10 + (premiere ? 20 : 0);
    this.state.xp += gain;
    this.state.jours[t] = (this.state.jours[t] || 0) + 1;
    this.save();
    return { score, bons, total: faits.length, premiere, gain, valide: !!f.valide };
  },
  // Note d'une révision : 0 = à revoir, 1 = hésitant, 2 = su.
  noter(cle, note) {
    const s = this.state.srs[cle]; if (!s) return;
    const t = today();
    if (note === 0) { s.pas = 0; s.ko++; s.due = t + 1; }
    else { if (note === 2) s.pas = Math.min(s.pas + 1, PAS.length - 1); s.ok++; s.due = t + PAS[s.pas]; }
    if (cle.includes('#q') && note === 2 && s.pas >= 2) delete this.state.srs[cle]; // question ratée maîtrisée : elle sort de la file
    this.state.xp += note === 2 ? 4 : 2;
    this.save();
  },
  // Prochaine échéance de révision d'une fiche, en jours à partir d'aujourd'hui (null si rien de programmé).
  prochaineRevision(id) {
    const d = Object.entries(this.state.srs).filter(([k]) => k.startsWith(id + '#')).map(([, v]) => v.due);
    return d.length ? Math.min(...d) - today() : null;
  },
  dues() { const t = today(); return Object.entries(this.state.srs).filter(([, s]) => s.due <= t).sort((a, b) => a[1].due - b[1].due).map(([k]) => k); },
  finRevision() { const t = today(); this.state.jours[t] = (this.state.jours[t] || 0) + 1; this.save(); },
  // Rythme : nombre de sessions sur les 7 derniers jours, et semaines consécutives avec au moins une session.
  rythme() {
    const t = today(); let semaine = 0;
    for (let d = t - 6; d <= t; d++) semaine += this.state.jours[d] || 0;
    let serie = 0;
    for (let w = 0; w < 520; w++) {
      let n = 0; for (let d = t - 7 * w - 6; d <= t - 7 * w; d++) n += this.state.jours[d] || 0;
      if (n) serie++; else if (w > 0) break; else continue;
    }
    return { semaine, serie };
  },
  exporter() { return JSON.stringify({ app: 'iris', v: 1, date: new Date().toISOString(), state: this.state }); },
  importer(txt) {
    const d = JSON.parse(txt);
    if (d.app !== 'iris' || !d.state || typeof d.state.fiches !== 'object') throw new Error('fichier non reconnu');
    this.state = { fiches: {}, srs: {}, jours: {}, xp: 0, ...d.state }; this.save();
  },
  reset() { this.state = { fiches: {}, srs: {}, jours: {}, xp: 0 }; this.save(); },
};

// ---------- Contenu ----------
export const data = { blocs: [], fiches: [], byId: new Map(), figs: {}, legendes: new Map(), version: '' };
export function loadContent(c) {
  data.blocs = c.blocs; data.fiches = c.fiches; data.version = c.version; data.figs = c.figs || {};
  data.byId = new Map(c.fiches.map(f => [f.id, f]));
  data.legendes = new Map(c.fiches.flatMap(f => (f.figures || []).map(g => [g.num, g])));
}
export const fichesDuBloc = id => data.fiches.filter(f => f.bloc === id);
// Blocs qui ont des fiches, dans l'ordre du livre.
export const blocsOuverts = () => data.blocs.filter(b => data.fiches.some(f => f.bloc === b.id));
export const etat = id => { const f = store.fiche(id); return f?.valide ? 'done' : f ? 'seen' : 'todo'; };
// Bloc en cours : le dernier ouvert dans le parcours, sinon le premier qui a des fiches.
export const blocCourant = () => { const b = LS.get('bloc', ''); return data.fiches.some(f => f.bloc === b) ? b : (data.fiches.some(f => f.bloc === 'glaucome') ? 'glaucome' : data.fiches[0]?.bloc); };
export function prochaine(tour = 0, bloc = blocCourant()) {
  // Prochaine fiche non validée : d'abord dans le bloc en cours, tour par tour, puis dans les autres blocs.
  const tours = tour ? [tour] : [1, 2, 3];
  for (const liste of [data.fiches.filter(f => f.bloc === bloc), tour ? [] : data.fiches.filter(f => f.bloc !== bloc)]) {
    for (const t of tours) { const f = liste.find(x => x.tour === t && etat(x.id) !== 'done'); if (f) return f; }
  }
  return null;
}
// Fiches déjà ouvertes ou validées, la plus récente d'abord.
export function traitees() {
  return data.fiches.filter(f => store.fiche(f.id)).sort((a, b) => { const x = store.fiche(a.id), y = store.fiche(b.id); return (y.dernier || y.valide || y.vu) - (x.dernier || x.valide || x.vu); });
}
export function avancement(list = data.fiches) {
  const done = list.filter(f => etat(f.id) === 'done').length;
  return { done, total: list.length, pct: list.length ? Math.round(100 * done / list.length) : 0 };
}

export const SYMPTOMES = {
  'oeil-rouge-douloureux': 'Œil rouge douloureux', 'oeil-rouge-indolore': 'Œil rouge indolore',
  'bav-brutale': 'Baisse de vision brutale', 'bav-progressive': 'Baisse de vision progressive',
  'halos-colores': 'Halos colorés', 'cephalees': 'Céphalées', 'douleur-oculaire': 'Douleur oculaire',
  'photophobie': 'Photophobie', 'larmoiement': 'Larmoiement', 'deficit-champ-visuel': 'Déficit du champ visuel',
  'asymptomatique': 'Découverte fortuite', 'vision-floue-transitoire': 'Flou visuel transitoire',
  'buphtalmie': "Gros œil de l'enfant", 'leucocorie': 'Leucocorie', 'anisocorie': 'Anisocorie', 'diplopie': 'Diplopie',
  'exophtalmie': 'Exophtalmie', 'ptosis': 'Ptosis', 'myodesopsies-phosphenes': 'Myodésopsies, phosphènes',
  'metamorphopsies': 'Métamorphopsies', 'hemeralopie': 'Héméralopie', 'traumatisme': 'Traumatisme',
  'nausees-vomissements': 'Nausées, vomissements', 'cornee-trouble': 'Cornée trouble', 'hyphema': 'Hyphéma',
  'heterochromie': 'Hétérochromie', 'post-operatoire': 'Suites opératoires',
};
