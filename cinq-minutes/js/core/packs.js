// Packs de contenu : ceux livrés avec l'application (data/packs) et ceux créés sur l'appareil.
// Un pack = des réglages (libellés, durée, Chabbat…) + une liste de jours.

import { uid } from './store.js';
import { L, getLang } from '../i18n.js';

export const PACK_DEFAULTS = {
  name: 'Nouveau pack', description: '', duration_days: 30, language: 'fr',
  takeaway_label: 'À retenir', question_label: 'Question de réflexion', action_label: 'Action du jour',
  observes_shabbat: false, reminder_messages: null, accent: 'indigo',
};

export const ACCENTS = ['indigo', 'olive', 'terracotta', 'teal', 'plum', 'slate'];

export const DEFAULT_REMINDERS = {
  '08:00': 'Le contenu du jour est prêt. Cinq minutes suffisent.',
  '09:00': 'Le contenu du jour est prêt. Cinq minutes suffisent pour garder le lien.',
  '11:00': 'Petit rappel calme : prends cinq minutes aujourd’hui.',
  '13:00': 'Le moment peut être simple : cinq minutes, une idée, une action.',
  '16:00': 'Il reste encore du temps aujourd’hui pour faire tes cinq minutes.',
  '19:00': 'Rappel du soir : le contenu du jour t’attend.',
  '20:00': 'Dernier rappel de la journée : cinq minutes suffisent. Fais-le simplement, sans pression.',
};
export const DEFAULT_REMINDERS_EN = {
  '08:00': 'Today’s lesson is ready. Five minutes is enough.',
  '09:00': 'Today’s lesson is ready. Five minutes is enough to stay connected.',
  '11:00': 'A quiet reminder: take five minutes today.',
  '13:00': 'It can be simple: five minutes, one idea, one action.',
  '16:00': 'There is still time today for your five minutes.',
  '19:00': 'Evening reminder: today’s lesson is waiting for you.',
  '20:00': 'Last reminder of the day: five minutes is enough. Keep it simple, no pressure.',
};
export function defaultReminders() { return getLang() === 'en' ? DEFAULT_REMINDERS_EN : DEFAULT_REMINDERS; }
export function reminderText(pack, slot) {
  const def = defaultReminders();
  return (pack?.reminder_messages && String(pack.reminder_messages[slot] || '').trim()) || def[slot] || def['09:00'];
}

const FIELDS = ['title', 'category', 'source_inspiration', 'main_text', 'reflection_question', 'mini_action', 'practical_takeaway', 'image_url'];

/** Nettoie un jour importé. Accepte `practical_halakha` comme ancien nom de `practical_takeaway`. */
export function normalizeDay(raw, fallbackNumber) {
  const d = { day_number: Number(raw?.day_number ?? raw?.day ?? fallbackNumber) };
  for (const f of FIELDS) {
    let v = raw?.[f];
    if (f === 'practical_takeaway' && (v == null || v === '')) v = raw?.practical_halakha;
    d[f] = v == null ? '' : String(v).trim();
  }
  return d;
}

/**
 * Valide un JSON de jours (tableau, ou objet { days: [...] } avec éventuellement les réglages du pack).
 * Renvoie { days, meta, errors, warnings }.
 */
export function parsePackJson(text) {
  const errors = []; const warnings = [];
  let data;
  try { data = typeof text === 'string' ? JSON.parse(stripFences(text)) : text; }
  catch (e) { return { days: [], meta: {}, errors: [L(`Le texte n’est pas un JSON valide (${e.message}).`, `This text is not valid JSON (${e.message}).`)], warnings }; }
  const list = Array.isArray(data) ? data : Array.isArray(data?.days) ? data.days : null;
  if (!list) return { days: [], meta: {}, errors: [L('Le JSON doit être une liste de jours, ou un objet avec une clé « days ».', 'The JSON must be a list of days, or an object with a "days" key.')], warnings };
  const meta = Array.isArray(data) ? {} : pickMeta(data);
  const days = list.map((x, i) => normalizeDay(x, i + 1));
  const seen = new Set();
  days.forEach((d, i) => {
    const where = L(`Jour ${Number.isFinite(d.day_number) ? d.day_number : `n° ${i + 1}`}`, `Day ${Number.isFinite(d.day_number) ? d.day_number : `#${i + 1}`}`);
    if (!Number.isInteger(d.day_number) || d.day_number < 1) errors.push(L(`${where} : « day_number » doit être un entier à partir de 1.`, `${where}: "day_number" must be a whole number from 1.`));
    else if (seen.has(d.day_number)) errors.push(L(`${where} : numéro en double.`, `${where}: duplicate number.`));
    seen.add(d.day_number);
    if (!d.title) errors.push(L(`${where} : titre manquant.`, `${where}: missing title.`));
    if (!d.main_text) errors.push(L(`${where} : texte principal (« main_text ») manquant.`, `${where}: missing main text ("main_text").`));
    if (d.main_text && wordCount(d.main_text) < 120) warnings.push(L(`${where} : texte principal court (${wordCount(d.main_text)} mots).`, `${where}: short main text (${wordCount(d.main_text)} words).`));
    if (d.image_url && !/^https?:\/\//.test(d.image_url)) warnings.push(L(`${where} : « image_url » ignorée (adresse non valide).`, `${where}: "image_url" ignored (invalid address).`));
  });
  days.sort((a, b) => a.day_number - b.day_number);
  return { days, meta, errors, warnings };
}

function stripFences(t) { return String(t).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, ''); }

function pickMeta(o) {
  const m = {};
  for (const k of Object.keys(PACK_DEFAULTS)) if (o[k] !== undefined) m[k] = o[k];
  return m;
}

export function wordCount(s) { return String(s || '').split(/\s+/).filter(Boolean).length; }
export function readingMinutes(day) {
  const w = wordCount(day.main_text) + wordCount(day.practical_takeaway) + wordCount(day.reflection_question) + wordCount(day.mini_action);
  return Math.max(1, Math.round(w / 180));
}

export function makePack(meta = {}, days = []) {
  const p = { ...PACK_DEFAULTS, ...meta, id: meta.id || `perso-${uid().slice(0, 8)}`, custom: true, days };
  p.duration_days = Math.max(1, Number(p.duration_days) || days.length || 30);
  return p;
}

export function packCompleteness(pack) {
  const have = new Set((pack.days || []).map((d) => d.day_number));
  const missing = [];
  for (let i = 1; i <= pack.duration_days; i++) if (!have.has(i)) missing.push(i);
  return { count: have.size, missing };
}

// ---------- Chargement des packs intégrés ----------

let builtinCache = null;
export async function loadBuiltinPacks(base = './data/packs/') {
  if (builtinCache) return builtinCache;
  const index = await (await fetch(`${base}index.json`)).json();
  builtinCache = await Promise.all(index.packs.map(async (entry) => {
    const data = await (await fetch(`${base}${entry.file}`)).json();
    return { ...PACK_DEFAULTS, ...entry, ...pickMeta(data), id: entry.id, builtin: true, days: (data.days || []).map((d, i) => normalizeDay(d, i + 1)) };
  }));
  return builtinCache;
}

export function allPacks(builtin, state) { return [...builtin, ...(state.customPacks || [])]; }
export function packById(packs, id) { return packs.find((p) => p.id === id) || null; }
export function dayContent(pack, n) { return pack?.days?.find((d) => d.day_number === n) || null; }
