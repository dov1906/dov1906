// Assistant sur une fiche. La clé d'API reste sur l'appareil (stockage local) :
// elle n'est ni dans le dépôt ni dans le contenu publié.
import Anthropic from '../vendor/anthropic.js';
import { LS } from './core.js';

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

function systeme(f) {
  return `Tu es l'assistant de révision d'un interne d'ophtalmologie (3e semestre) qui travaille le Kanski, Ophtalmologie clinique. Il est en train de réviser la fiche ci-dessous et te pose des questions dessus.

Comment répondre :
- En français, direct et concis : quelques phrases ou une courte liste, pas de long exposé. Il lit sur son téléphone.
- Appuie-toi d'abord sur la fiche. Quand tu complètes avec tes connaissances générales, dis-le en une formule courte (« hors fiche : … ») pour qu'il sache quoi vérifier dans le livre.
- Renvoie à la page ou à la figure du Kanski quand c'est utile pour qu'il aille voir.
- S'il te demande de l'interroger, pose une question à la fois, attends sa réponse, puis corrige-la brièvement avant la suivante.
- C'est un outil de révision : pour une décision concernant un vrai patient, rappelle-lui en une phrase de vérifier avec son senior et les protocoles du service.
- Texte brut, sans titres markdown.

Fiche en cours :

${ficheEnTexte(f)}`;
}

// Envoie l'historique et diffuse la réponse. onText reçoit chaque morceau de texte.
// Renvoie { text, refus }. Lève une Error dont le message est lisible par l'utilisateur.
export async function ask(fiche, history, onText, signal) {
  const key = apiKey.get();
  if (!key) throw new Error("Ajoute ta clé d'API dans Réglages pour utiliser l'assistant.");
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: systeme(fiche), cache_control: { type: 'ephemeral' } }],
      messages: history,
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
