// Assistant sur une fiche : il reçoit la fiche et, si le lecteur a ajouté son PDF, le texte
// des pages concernées et les figures, lus sur l'appareil.
// La clé d'API reste sur l'appareil (stockage local) :
// elle n'est ni dans le dépôt ni dans le contenu publié.
import Anthropic from '../vendor/anthropic.js';
import { LS } from './core.js';
import { textePage, figB64 } from './livre.js';

const MODEL = 'claude-opus-5-5';

export const apiKey = {
  get: () => LS.get('apikey', ''),
  set: k => (k ? LS.set('apikey', k.trim()) : LS.del('apikey')),
};

function ficheEnTexte(f) {
  const lignes = [`# ${f.titre}`, `Kanski, chapitre Glaucome, p. ${f.pages}`, '', f.resume, ''];
  for (const s of f.sections) {
    lignes.push(`## ${s.titre}`);
    for (const it of s.items) {
      if (typeof it === 'string') lignes.push(`- ${it}`);
      else { lignes.push(`- ${it.t}`); for (const x of it.sous || []) lignes.push(`  - ${x}`); }
    }
    if (s.tableau) { lignes.push(s.tableau.colonnes.join(' | ')); for (const l of s.tableau.lignes) lignes.push(l.join(' | ')); }
    lignes.push('');
  }
  lignes.push('## À retenir', ...f.aRetenir.map(x => `- ${x}`));
  if (f.figures?.length) lignes.push('', '## Figures du livre à regarder', ...f.figures.map(g => `- Fig. ${g.num}${g.page ? ` (p. ${g.page})` : ''} : ${g.legende}`));
  return lignes.join('\n');
}

// Pages du livre couvertes par la fiche (« 374-376 », « 388 »).
function pagesDe(f) {
  const out = [];
  for (const m of String(f.pages || '').matchAll(/(\d+)(?:\s*[-–]\s*(\d+))?/g)) { const a = +m[1], b = m[2] ? +m[2] : a; for (let p = a; p <= b && p < a + 15; p++) out.push(p); }
  return out;
}
// Texte des pages de la fiche, lu dans le PDF du lecteur. Vide si le PDF n'est pas sur l'appareil.
async function livreEnTexte(f) {
  const out = [];
  for (const p of pagesDe(f)) { try { const t = await textePage(p); if (t) out.push(`--- Kanski, page ${p} ---\n${t}`); } catch { /* page illisible : on continue */ } }
  return out.join('\n\n');
}
// Figures de la fiche, jointes au premier message pour que l'assistant puisse les commenter.
async function figuresJointes(f) {
  const blocs = [];
  for (const g of (f.figures || []).filter(g => g.w).slice(0, 6)) {
    try {
      const data = await figB64(g.num);
      blocs.push({ type: 'text', text: `Fig. ${g.num}${g.page ? ` (p. ${g.page})` : ''}` }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });
    } catch { /* image indisponible : on continue sans elle */ }
  }
  if (blocs.length) blocs[blocs.length - 1].cache_control = { type: 'ephemeral' };
  return blocs;
}

function systeme(f, livre) {
  return `Tu es l'assistant de révision d'un interne d'ophtalmologie (3e semestre) qui travaille le Kanski, Ophtalmologie clinique. Il est en train de réviser la fiche ci-dessous et te pose des questions dessus.

Tu disposes de sa fiche de synthèse${livre ? ', puis du texte des pages correspondantes du livre (extraction brute du PDF : les colonnes, tableaux et légendes peuvent être dans le désordre)' : ''}. Quand il a ajouté son PDF, les figures de la fiche sont jointes à son premier message.

Comment répondre :
- En français, direct et concis : quelques phrases ou une courte liste, pas de long exposé. Il lit sur son téléphone.
- Le livre fait foi : appuie-toi sur le texte du Kanski quand tu l'as, et sur la fiche. Quand tu complètes avec tes connaissances générales, dis-le en une formule courte (« hors Kanski : … ») pour qu'il sache quoi vérifier.
- Si la fiche et le livre se contredisent, signale-le : c'est peut-être une erreur de la fiche.
- Renvoie à la page ou à la figure du Kanski quand c'est utile, et décris ce qu'on voit sur une figure s'il te le demande.
- S'il te demande de l'interroger, pose une question à la fois, attends sa réponse, puis corrige-la brièvement avant la suivante.
- C'est un outil de révision : pour une décision concernant un vrai patient, rappelle-lui en une phrase de vérifier avec son senior et les protocoles du service.
- Texte brut, sans titres markdown.

Fiche en cours :

${ficheEnTexte(f)}${livre ? `\n\nTexte du livre pour cette fiche :\n\n${livre}` : ''}`;
}

// Envoie l'historique et diffuse la réponse. onText reçoit chaque morceau de texte.
// Renvoie { text, refus }. Lève une Error dont le message est lisible par l'utilisateur.
export async function ask(fiche, history, onText, signal) {
  const key = apiKey.get();
  if (!key) throw new Error("Ajoute ta clé d'API dans Réglages pour utiliser l'assistant.");
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  const [livre, figs] = await Promise.all([livreEnTexte(fiche), figuresJointes(fiche)]);
  // Les figures précèdent la première question ; l'historique affiché, lui, reste du texte.
  const messages = history.map((m, i) => (i === 0 && figs.length && typeof m.content === 'string'
    ? { role: m.role, content: [{ type: 'text', text: 'Figures du livre pour cette fiche :' }, ...figs, { type: 'text', text: m.content }] } : m));
  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: systeme(fiche, livre), cache_control: { type: 'ephemeral' } }],
      messages,
    }, { signal });
    stream.on('text', onText);
    const msg = await stream.finalMessage();
    const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
    if (msg.stop_reason === 'refusal') return { text, content: msg.content, refus: true };
    return { text, content: msg.content, refus: false };
  } catch (e) {
    if (e instanceof Anthropic.APIUserAbortError) throw new Error('Interrompu.');
    if (e instanceof Anthropic.AuthenticationError) throw new Error("Clé d'API refusée : vérifie-la dans Réglages.");
    if (e instanceof Anthropic.PermissionDeniedError) throw new Error("Cette clé n'a pas accès au modèle.");
    if (e instanceof Anthropic.RateLimitError) throw new Error('Trop de demandes pour le moment, réessaie dans une minute.');
    if (e instanceof Anthropic.APIConnectionError) throw new Error("Pas de connexion : l'assistant a besoin d'internet.");
    if (e instanceof Anthropic.APIError) throw new Error(`Erreur du service (${e.status ?? '?'}). Réessaie.`);
    throw e;
  }
}
