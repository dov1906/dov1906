// Constructeur de prompt : on répond à quelques questions, on obtient un prompt à coller dans une IA
// (Claude, ChatGPT…), qui renvoie un JSON prêt à importer dans un nouveau pack.
// Le prompt est rédigé dans la langue de l'interface ; les noms des champs JSON ne changent pas.

import { L } from '../i18n.js';

/** Questions du formulaire (évaluées à l'affichage, dans la langue courante). */
export const PROMPT_FIELDS = () => [
  { key: 'subject', label: L('Sujet du pack', 'Pack subject'), placeholder: L('Ex. ophtalmologie pour l’internat, droit des contrats, Pirkei Avot…', 'E.g. ophthalmology for residency, contract law, Pirkei Avot…'), required: true },
  { key: 'audience', label: L('Pour qui ?', 'Who is it for?'), placeholder: L('Ex. interne en 2e année, débutant curieux, adulte qui reprend l’étude…', 'E.g. second-year resident, curious beginner, adult returning to study…') },
  { key: 'goal', label: L('Objectif après le défi', 'Goal after the challenge'), placeholder: L('Ex. maîtriser les urgences ophtalmologiques courantes', 'E.g. master common eye emergencies') },
  { key: 'days', label: L('Nombre de jours', 'Number of days'), type: 'number', placeholder: '30', default: 30 },
  { key: 'language', label: L('Langue', 'Language'), placeholder: L('français', 'English'), default: L('français', 'English') },
  { key: 'tone', label: L('Ton', 'Tone'), placeholder: L('calme, sérieux, direct, sans jargon inutile', 'calm, serious, direct, no needless jargon'), default: L('calme, sérieux, direct, mature, sans culpabilisation', 'calm, serious, direct, mature, never guilt-inducing') },
  { key: 'categories', label: L('Thèmes à faire tourner (un par ligne, facultatif)', 'Themes to rotate (one per line, optional)'), type: 'textarea', placeholder: L('Sémiologie\nUrgences\nPharmacologie', 'Clinical signs\nEmergencies\nPharmacology') },
  { key: 'sources', label: L('Sources de référence (facultatif)', 'Reference sources (optional)'), type: 'textarea', placeholder: L('Ex. recommandations HAS, Collège des ophtalmologistes', 'E.g. AAO guidelines, standard textbooks') },
  { key: 'takeaway_label', label: L('Titre de la section finale', 'Final section title'), placeholder: L('Ex. Perle clinique, Halakha pratique, À retenir', 'E.g. Clinical pearl, Practical halakha, Key takeaway'), default: L('À retenir', 'Key takeaway') },
  { key: 'question_label', label: L('Titre de la question', 'Question title'), placeholder: L('Question de réflexion', 'Reflection question'), default: L('Question de réflexion', 'Reflection question') },
  { key: 'action_label', label: L('Titre de l’action', 'Action title'), placeholder: L('Action du jour', 'Today’s action'), default: L('Action du jour', 'Today’s action') },
  { key: 'words', label: L('Longueur du texte principal (mots)', 'Main text length (words)'), placeholder: '450-650', default: '450-650' },
  { key: 'extra', label: L('Consignes en plus (facultatif)', 'Extra instructions (optional)'), type: 'textarea', placeholder: L('Ex. un cas clinique concret par jour', 'E.g. one concrete clinical case per day') },
];

export function buildPrompt(v) {
  const fields = PROMPT_FIELDS();
  const val = (k) => String(v?.[k] ?? fields.find((f) => f.key === k)?.default ?? '').trim();
  const days = Math.max(1, Math.min(365, Number(val('days')) || 30));
  const cats = val('categories').split('\n').map((s) => s.trim()).filter(Boolean);
  const [wmin, wmax] = (val('words').match(/\d+/g) || ['450', '650']).map(Number);
  const q = (s) => L(`« ${s} »`, `“${s}”`);
  const lines = [];
  lines.push(L(
    `Tu es un excellent pédagogue. Rédige un programme d’apprentissage de ${days} jours sur : ${val('subject') || '[sujet]'}.`,
    `You are an excellent teacher. Write a ${days}-day learning program on: ${val('subject') || '[subject]'}.`));
  lines.push(L(
    `Chaque jour = une étude qui se lit en 5 minutes, dans l’application « Cinq Minutes » : on lit, on valide, on note le contenu de 1 à 5.`,
    `Each day = one study that takes 5 minutes to read, in the “Five Minutes” app: the reader reads it, marks it done, and rates the content from 1 to 5.`));
  if (val('audience')) lines.push(L(`Public : ${val('audience')}.`, `Audience: ${val('audience')}.`));
  if (val('goal')) lines.push(L(`Objectif à la fin du programme : ${val('goal')}.`, `Goal by the end of the program: ${val('goal')}.`));
  lines.push('');
  lines.push(L('STYLE', 'STYLE'));
  lines.push(L(
    `- Langue : ${val('language') || 'français'}. Ton : ${val('tone')}.`,
    `- Write all content in ${val('language') || 'English'}. Tone: ${val('tone')}.`));
  lines.push(L(
    '- Pas d’argot, pas de culpabilisation, pas de gamification infantile. Ne t’adresse jamais au lecteur par un prénom.',
    '- No slang, no guilt-tripping, no childish gamification. Never address the reader by a first name.'));
  lines.push(L(
    '- Chaque jour s’ouvre sur une situation concrète, développe une idée forte, et se termine par une application pratique.',
    '- Each day opens with a concrete situation, develops one strong idea, and ends with a practical application.'));
  lines.push(L(
    '- Aucune répétition d’un jour à l’autre ; progression logique du plus simple au plus fin.',
    '- No repetition from one day to the next; a logical progression from the simplest to the most nuanced.'));
  lines.push(L(
    '- N’invente jamais une source, une citation, un chiffre ou une étude. En cas de doute, reste général.',
    '- Never invent a source, a quotation, a figure or a study. When in doubt, stay general.'));
  if (val('sources')) lines.push(L(`- Appuie-toi sur : ${val('sources').replace(/\n+/g, ' ; ')}.`, `- Draw on: ${val('sources').replace(/\n+/g, '; ')}.`));
  if (val('extra')) lines.push(`- ${val('extra').replace(/\n+/g, '\n- ')}`);
  lines.push('');
  lines.push(L('STRUCTURE DE CHAQUE JOUR', 'STRUCTURE OF EACH DAY'));
  lines.push(L(`- title : titre court et fort (3 à 8 mots).`, `- title: a short, strong title (3 to 8 words).`));
  lines.push(cats.length
    ? L(`- category : exactement un de ces thèmes, à faire tourner : ${cats.map(q).join(', ')}.`,
      `- category: exactly one of these themes, in rotation: ${cats.map(q).join(', ')}.`)
    : L('- category : le thème du jour, en 2 à 4 mots (utilise 6 à 10 thèmes au total, en rotation).',
      '- category: the day’s theme, in 2 to 4 words (use 6 to 10 themes in total, in rotation).'));
  lines.push(L('- source_inspiration : la ou les références précises du jour.', '- source_inspiration: the precise reference(s) for the day.'));
  lines.push(L(
    `- main_text : le texte principal, ${wmin} à ${wmax} mots, paragraphes séparés par une ligne vide (\\n\\n). Pas de titres internes ni de listes à puces. Tu peux mettre une seule phrase clé en gras avec **…**.`,
    `- main_text: the main text, ${wmin} to ${wmax} words, paragraphs separated by a blank line (\\n\\n). No internal headings or bullet lists. You may put a single key sentence in bold with **…**.`));
  lines.push(L(
    `- reflection_question : section ${q(val('question_label'))} — une question personnelle et ouverte.`,
    `- reflection_question: the ${q(val('question_label'))} section — a personal, open-ended question.`));
  lines.push(L(
    `- mini_action : section ${q(val('action_label'))} — une action concrète, faisable aujourd’hui en moins de 10 minutes.`,
    `- mini_action: the ${q(val('action_label'))} section — one concrete action that can be done today in under 10 minutes.`));
  lines.push(L(
    `- practical_takeaway : section ${q(val('takeaway_label'))} — 80 à 150 mots, un point pratique, exact et utile.`,
    `- practical_takeaway: the ${q(val('takeaway_label'))} section — 80 to 150 words, one practical, accurate and useful point.`));
  lines.push('');
  lines.push(L('FORMAT DE SORTIE (impératif)', 'OUTPUT FORMAT (mandatory)'));
  lines.push(L(
    `Réponds uniquement avec un JSON valide, sans texte avant ni après, de cette forme :`,
    `Reply only with valid JSON, with no text before or after it, in this shape:`));
  lines.push(JSON.stringify({
    name: L('[nom court du pack]', '[short pack name]'), description: L('[une phrase]', '[one sentence]'), duration_days: days,
    takeaway_label: val('takeaway_label'), question_label: val('question_label'), action_label: val('action_label'),
    days: [{ day_number: 1, title: '…', category: '…', source_inspiration: '…', main_text: '…', reflection_question: '…', mini_action: '…', practical_takeaway: '…' }],
  }, null, 2));
  lines.push(L(
    `Le tableau « days » contient exactement ${days} objets, day_number de 1 à ${days}.`,
    `The “days” array contains exactly ${days} ${days > 1 ? 'objects' : 'object'}, day_number from 1 to ${days}.`));
  if (days > 10) lines.push(L(
    `Si ta réponse est trop longue pour tenir en une fois, donne les jours 1 à 10 ; j’écrirai « suite » pour les suivants, dans le même format (un tableau « days »).`,
    `If your answer is too long to fit in one reply, give days 1 to 10; I will write “continue” for the next ones, in the same format (a “days” array).`));
  return lines.join('\n');
}
