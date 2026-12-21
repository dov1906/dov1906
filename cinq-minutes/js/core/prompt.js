// Constructeur de prompt : on répond à quelques questions, on obtient un prompt à coller dans une IA
// (Claude, ChatGPT…), qui renvoie un JSON prêt à importer dans un nouveau pack.

export const PROMPT_FIELDS = [
  { key: 'subject', label: 'Sujet du pack', placeholder: 'Ex. ophtalmologie pour l’internat, droit des contrats, Pirkei Avot…', required: true },
  { key: 'audience', label: 'Pour qui ?', placeholder: 'Ex. interne en 2e année, débutant curieux, adulte qui reprend l’étude…' },
  { key: 'goal', label: 'Objectif après le défi', placeholder: 'Ex. maîtriser les urgences ophtalmologiques courantes' },
  { key: 'days', label: 'Nombre de jours', type: 'number', placeholder: '30', default: 30 },
  { key: 'language', label: 'Langue', placeholder: 'français', default: 'français' },
  { key: 'tone', label: 'Ton', placeholder: 'calme, sérieux, direct, sans jargon inutile', default: 'calme, sérieux, direct, mature, sans culpabilisation' },
  { key: 'categories', label: 'Thèmes à faire tourner (un par ligne, facultatif)', type: 'textarea', placeholder: 'Sémiologie\nUrgences\nPharmacologie' },
  { key: 'sources', label: 'Sources de référence (facultatif)', type: 'textarea', placeholder: 'Ex. recommandations HAS, Collège des ophtalmologistes' },
  { key: 'takeaway_label', label: 'Titre de la section finale', placeholder: 'Ex. Perle clinique, Halakha pratique, À retenir', default: 'À retenir' },
  { key: 'question_label', label: 'Titre de la question', placeholder: 'Question de réflexion', default: 'Question de réflexion' },
  { key: 'action_label', label: 'Titre de l’action', placeholder: 'Action du jour', default: 'Action du jour' },
  { key: 'words', label: 'Longueur du texte principal (mots)', placeholder: '450-650', default: '450-650' },
  { key: 'extra', label: 'Consignes en plus (facultatif)', type: 'textarea', placeholder: 'Ex. un cas clinique concret par jour' },
];

export function buildPrompt(v) {
  const val = (k) => String(v?.[k] ?? PROMPT_FIELDS.find((f) => f.key === k)?.default ?? '').trim();
  const days = Math.max(1, Math.min(365, Number(val('days')) || 30));
  const cats = val('categories').split('\n').map((s) => s.trim()).filter(Boolean);
  const [wmin, wmax] = (val('words').match(/\d+/g) || ['450', '650']).map(Number);
  const lines = [];
  lines.push(`Tu es un excellent pédagogue. Rédige un programme d’apprentissage de ${days} jours sur : ${val('subject') || '[sujet]'}.`);
  lines.push(`Chaque jour = une étude qui se lit en 5 minutes, dans l’application « Cinq Minutes » : on lit, on valide, on note le contenu de 1 à 5.`);
  if (val('audience')) lines.push(`Public : ${val('audience')}.`);
  if (val('goal')) lines.push(`Objectif à la fin du programme : ${val('goal')}.`);
  lines.push('');
  lines.push('STYLE');
  lines.push(`- Langue : ${val('language') || 'français'}. Ton : ${val('tone')}.`);
  lines.push('- Pas d’argot, pas de culpabilisation, pas de gamification infantile. Ne t’adresse jamais au lecteur par un prénom.');
  lines.push('- Chaque jour s’ouvre sur une situation concrète, développe une idée forte, et se termine par une application pratique.');
  lines.push('- Aucune répétition d’un jour à l’autre ; progression logique du plus simple au plus fin.');
  lines.push('- N’invente jamais une source, une citation, un chiffre ou une étude. En cas de doute, reste général.');
  if (val('sources')) lines.push(`- Appuie-toi sur : ${val('sources').replace(/\n+/g, ' ; ')}.`);
  if (val('extra')) lines.push(`- ${val('extra').replace(/\n+/g, '\n- ')}`);
  lines.push('');
  lines.push('STRUCTURE DE CHAQUE JOUR');
  lines.push(`- title : titre court et fort (3 à 8 mots).`);
  lines.push(`- category : ${cats.length ? `exactement un de ces thèmes, à faire tourner : ${cats.map((c) => `« ${c} »`).join(', ')}` : 'le thème du jour, en 2 à 4 mots (utilise 6 à 10 thèmes au total, en rotation)'}.`);
  lines.push('- source_inspiration : la ou les références précises du jour.');
  lines.push(`- main_text : le texte principal, ${wmin} à ${wmax} mots, paragraphes séparés par une ligne vide (\\n\\n). Pas de titres internes ni de listes à puces. Tu peux mettre une seule phrase clé en gras avec **…**.`);
  lines.push(`- reflection_question : section « ${val('question_label')} » — une question personnelle et ouverte.`);
  lines.push(`- mini_action : section « ${val('action_label')} » — une action concrète, faisable aujourd’hui en moins de 10 minutes.`);
  lines.push(`- practical_takeaway : section « ${val('takeaway_label')} » — 80 à 150 mots, un point pratique, exact et utile.`);
  lines.push('');
  lines.push('FORMAT DE SORTIE (impératif)');
  lines.push(`Réponds uniquement avec un JSON valide, sans texte avant ni après, de cette forme :`);
  lines.push(JSON.stringify({
    name: `[nom court du pack]`, description: '[une phrase]', duration_days: days,
    takeaway_label: val('takeaway_label'), question_label: val('question_label'), action_label: val('action_label'),
    days: [{ day_number: 1, title: '…', category: '…', source_inspiration: '…', main_text: '…', reflection_question: '…', mini_action: '…', practical_takeaway: '…' }],
  }, null, 2));
  lines.push(`Le tableau « days » contient exactement ${days} objets, day_number de 1 à ${days}.`);
  if (days > 10) lines.push(`Si ta réponse est trop longue pour tenir en une fois, donne les jours 1 à 10 ; j’écrirai « suite » pour les suivants, dans le même format (un tableau « days »).`);
  return lines.join('\n');
}
