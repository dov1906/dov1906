// Administration : packs (création, import, édition jour par jour), constructeur de prompt IA,
// profils de l'appareil et aperçu des rappels.
//
// Routes (après #/admin/) :
//   '' | 'packs'               liste des packs
//   'nouveau-pack'             créer un pack (vide)
//   'pack/<id>'                fiche d'un pack (?import=1 ouvre l'import)
//   'pack/<id>/reglages'       modifier les réglages (packs personnels)
//   'pack/<id>/jour/<n>'       éditer (personnel) ou lire (intégré) un jour
//   'prompt'                   constructeur de prompt (?pack=<id>)
//   'profils' | 'rappels'      onglets

import { html, raw, icon, dialog, confirmDialog, toast, copyText, downloadFile, query, catClass, initials, prose, inline } from './dom.js';
import { makePack, parsePackJson, normalizeDay, packCompleteness, packById, PACK_DEFAULTS, ACCENTS, defaultReminders, wordCount } from '../core/packs.js';
import { PROMPT_FIELDS, buildPrompt } from '../core/prompt.js';
import { newProfile, newChallenge } from '../core/store.js';
import { stats, STATUS } from '../core/challenge.js';
import { reminderPlan } from '../core/ics.js';
import { frDate, isIsoDate } from '../core/dates.js';
import { CITIES, cityById } from '../core/jewish.js';
import { L, getLang, isEn } from '../i18n.js';

// ---------- Constantes ----------

const TABS = () => [
  { id: 'packs', label: L('Packs', 'Packs') },
  { id: 'profils', label: L('Profils', 'Profiles') },
  { id: 'rappels', label: L('Rappels', 'Reminders') },
];

// Seules couleurs littérales : les pastilles d'accent (aperçu de la couleur du pack).
const ACCENT_INFO = () => ({
  indigo: { label: L('Indigo', 'Indigo'), hex: '#2f3a8f' },
  olive: { label: L('Olive', 'Olive'), hex: '#5b6b2e' },
  terracotta: { label: L('Terracotta', 'Terracotta'), hex: '#a2452c' },
  teal: { label: L('Sarcelle', 'Teal'), hex: '#1f6f6b' },
  plum: { label: L('Prune', 'Plum'), hex: '#6d2f6a' },
  slate: { label: L('Ardoise', 'Slate'), hex: '#374151' },
});

const LANGS = () => [['fr', L('Français', 'French')], ['en', L('Anglais', 'English')], ['he', L('Hébreu', 'Hebrew')], ['es', L('Espagnol', 'Spanish')]];
const REMINDER_SLOTS = ['08:00', '09:00', '11:00', '13:00', '16:00', '19:00', '20:00'];
const STATUS_LABELS = () => ({ active: L('En cours', 'Active'), paused: L('En pause', 'Paused'), cancelled: L('Annulé', 'Cancelled') });
const STATUS_KEYS = ['active', 'paused', 'cancelled'];

/** Réglages par défaut d'un nouveau pack, avec des titres de sections dans la langue du pack. */
function packDefaults(lang = getLang()) {
  const base = { ...PACK_DEFAULTS, language: isEn() ? 'en' : PACK_DEFAULTS.language, name: L(PACK_DEFAULTS.name, 'New pack') };
  if (lang !== 'en') return base;
  return { ...base, takeaway_label: 'Key takeaway', question_label: 'Reflection question', action_label: 'Today’s action' };
}
const PROMPT_KEY = 'cinq-minutes:admin:prompt';

const enc = encodeURIComponent;
const packPath = (id, rest = '') => `/admin/pack/${enc(id)}${rest}`;
const packHref = (id, rest = '') => `#${packPath(id, rest)}`;
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const accentHex = (a) => { const info = ACCENT_INFO(); return (info[a] || info.indigo).hex; };
const accentLabel = (a) => ACCENT_INFO()[a]?.label || a;
const langLabel = (code) => LANGS().find(([c]) => c === code)?.[1] || code || L('Français', 'French');
const hm = (t) => {
  const [h, m] = String(t).split(':');
  const H = Number(h);
  if (isEn()) return `${H % 12 || 12}${m && m !== '00' ? `:${m}` : ''} ${H < 12 ? 'am' : 'pm'}`;
  return `${H} h${m && m !== '00' ? ` ${m}` : ''}`;
};
// Pluriels : règle française (n > 1) et anglaise (n ≠ 1).
const plural = (n, word, many = `${word}s`) => `${n} ${n > 1 ? many : word}`;
const pluralEn = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const pl = (n, frOne, frMany, enOne, enMany) => L(plural(n, frOne, frMany), pluralEn(n, enOne, enMany));
const wcText = (n) => L(`${plural(n, 'mot')} · conseillé : 450 à 650`, `${pluralEn(n, 'word')} · recommended: 450 to 650`);

// On garde la position de défilement quand on redessine après une modification sur place.
let keepScrollOnce = false;
function rerender(ctx) { keepScrollOnce = true; ctx.render(); }

/** Réglages d'un pack, sans les jours ni les marqueurs internes. */
function packMeta(pack) {
  const m = { id: pack.id };
  for (const k of Object.keys(PACK_DEFAULTS)) if (pack[k] !== undefined) m[k] = pack[k];
  return m;
}

/** Nettoie des réglages venus d'un formulaire ou d'un JSON importé. */
function cleanMeta(meta) {
  const m = {};
  for (const k of Object.keys(PACK_DEFAULTS)) {
    if (meta[k] === undefined) continue;
    let v = meta[k];
    if (k === 'duration_days') { v = Math.round(Number(v)); if (!(v >= 1)) continue; v = Math.min(v, 365); }
    else if (k === 'observes_shabbat') v = v === true || v === 'true' || v === 1;
    else if (k === 'accent') { if (!ACCENTS.includes(v)) continue; }
    else if (k === 'reminder_messages') {
      if (!v || typeof v !== 'object') { v = null; } else {
        const r = {};
        for (const s of REMINDER_SLOTS) if (typeof v[s] === 'string' && v[s].trim()) r[s] = v[s].trim();
        v = Object.keys(r).length ? r : null;
      }
    } else v = String(v ?? '').trim();
    m[k] = v;
  }
  if (m.name === '') delete m.name;
  return m;
}

/** Packs utilisés par un défi en cours (ou en pause) : on ne les supprime pas. */
function packUsers(state, packId) {
  const out = [];
  for (const p of state.profiles) {
    for (const c of p.challenges) if (c.packId === packId && (c.status === 'active' || c.status === 'paused')) out.push(p);
  }
  return out;
}

function readSession(key) { try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { return null; } }
function writeSession(key, v) { try { sessionStorage.setItem(key, JSON.stringify(v)); } catch { /* stockage indisponible */ } }

/** Dialogue à formulaire : Entrée valide (au lieu d'annuler). */
function formDialog({ title, body, okLabel, read, danger = false }) {
  return dialog({
    title, body,
    actions: [
      { label: L('Annuler', 'Cancel'), value: null, cls: 'ghost' },
      { label: okLabel, value: read, cls: danger ? 'danger' : 'primary' },
    ],
    onOpen(d) {
      d.querySelector('input, select')?.focus();
      d.querySelector('form').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); d.close('1'); }
      });
    },
  });
}

// ---------- Point d'entrée ----------

export function view(ctx, sub = '') {
  const keep = keepScrollOnce; keepScrollOnce = false;
  const out = route(ctx, String(sub || ''));
  const res = out && typeof out === 'object' && 'html' in out ? out : { html: out };
  if (keep) res.keepScroll = true;
  return res;
}

function route(ctx, sub) {
  const [a, b, c, d] = sub.split('/').filter(Boolean).map(safeDecode);
  if (!a || a === 'packs') return packsTab(ctx);
  if (a === 'profils') return profilesTab(ctx);
  if (a === 'rappels') return remindersTab(ctx);
  if (a === 'nouveau-pack') return packFormView(ctx, null);
  if (a === 'prompt') return promptView(ctx);
  if (a === 'pack' && b) {
    const pack = packById(ctx.packs, b);
    if (!pack) return missing(L('Ce pack est introuvable', 'This pack could not be found'), L('Il a peut-être été supprimé, ou le lien est incomplet.', 'It may have been deleted, or the link is incomplete.'));
    if (!c) return packView(ctx, pack);
    if (c === 'reglages') return pack.builtin ? packView(ctx, pack) : packFormView(ctx, pack);
    if (c === 'jour') {
      const n = Number(d);
      if (!Number.isInteger(n) || n < 1 || n > pack.duration_days) {
        return missing(L('Ce jour n’existe pas', 'This day does not exist'), L(`Le pack « ${pack.name} » compte ${pack.duration_days} jours.`, `The pack “${pack.name}” has ${pluralEn(pack.duration_days, 'day')}.`), packHref(pack.id), L('Retour au pack', 'Back to pack'));
      }
      return pack.builtin ? dayReadView(ctx, pack, n) : dayEditView(ctx, pack, n);
    }
  }
  return missing(L('Page introuvable', 'Page not found'), L('Cette page de l’administration n’existe pas.', 'This admin page does not exist.'));
}

// ---------- Cadres communs ----------

function shell(active, body) {
  return html`<div class="admin">
    <a class="btn ghost sm admin-back" href="#/profil">${icon('left')}${L('Profil', 'Profile')}</a>
    <h1 class="page-title">${L('Administration', 'Admin')}</h1>
    <p class="lead">${L('Packs de contenu, profils de cet appareil et rappels.', 'Content packs, profiles on this device, and reminders.')}</p>
    <nav class="tabs" aria-label="${L('Sections de l’administration', 'Admin sections')}">
      ${TABS().map((t) => html`<a href="#/admin/${t.id}" ${t.id === active ? raw('aria-current="page"') : ''}>${t.label}</a>`)}
    </nav>
    ${body}</div>`;
}

function subShell(backHref, backLabel, body) {
  return html`<div class="admin">
    <a class="btn ghost sm admin-back" href="${backHref}">${icon('left')}${backLabel}</a>
    ${body}</div>`;
}

function missing(title, text, href = '#/admin/packs', label = L('Retour aux packs', 'Back to packs')) {
  return subShell(href, label, html`<div class="card empty">${icon('info')}<h2 class="admin-empty-title">${title}</h2>
    <p>${text}</p><a class="btn" href="${href}">${label}</a></div>`);
}

function progressBar(done, total, label) {
  const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return html`<div class="progress" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><i style="width:${pct}%"></i></div>`;
}

function accentDot(accent) {
  return html`<span class="accent-dot" style="--sw:${accentHex(accent)}" aria-hidden="true"></span>`;
}

function kindChip(pack) {
  return pack.builtin
    ? html`<span class="chip">${icon('lock')}${L('Intégré', 'Built-in')}</span>`
    : html`<span class="chip brand">${icon('edit')}${L('Personnel', 'Personal')}</span>`;
}

// ---------- Onglet Packs ----------

function packCard(p) {
  const { count } = packCompleteness(p);
  const filled = Math.min(count, p.duration_days);
  return html`<a class="pack-card admin-pack" href="${packHref(p.id)}">
    <div class="admin-pack-top">${accentDot(p.accent)}<h3 class="grow">${p.name}</h3>${kindChip(p)}</div>
    ${p.description ? html`<p class="muted small admin-desc">${p.description}</p>` : ''}
    <div class="row wrap admin-meta">
      <span class="chip ${filled >= p.duration_days ? 'ok' : ''}">${L(`${filled}/${p.duration_days} jours écrits`, `${filled}/${p.duration_days} days written`)}</span>
      ${p.observes_shabbat ? html`<span class="chip rest">${icon('candle')}${L('Chabbat', 'Shabbat')}</span>` : ''}
    </div>
    ${progressBar(filled, p.duration_days, L(`${filled} jours écrits sur ${p.duration_days}`, `${filled} of ${p.duration_days} days written`))}
  </a>`;
}

function packsTab(ctx) {
  const custom = ctx.packs.filter((p) => !p.builtin);
  const builtin = ctx.packs.filter((p) => p.builtin);
  return shell('packs', html`
    <section class="card admin-create">
      <h2>${L('Nouveau pack', 'New pack')}</h2>
      <p class="muted small">${L('Un pack vide, à remplir jour par jour, par import d’un fichier JSON, ou avec l’aide d’une IA.', 'An empty pack to fill in day by day, by importing a JSON file, or with help from an AI.')}</p>
      <div class="admin-actions">
        <a class="btn primary" href="#/admin/nouveau-pack">${icon('plus')}${L('Créer un nouveau pack', 'Create a new pack')}</a>
        <a class="btn" href="#/admin/prompt">${icon('wand')}${L('Préparer un prompt IA', 'Prepare an AI prompt')}</a>
      </div>
    </section>
    <h2 class="section-title">${L('Mes packs', 'My packs')} · ${custom.length}</h2>
    ${custom.length
      ? html`<div class="admin-grid">${custom.map(packCard)}</div>`
      : html`<p class="faint small admin-note">${L('Aucun pack personnel pour l’instant. Crée-en un, ou duplique un pack intégré pour l’adapter.', 'No personal packs yet. Create one, or duplicate a built-in pack to adapt it.')}</p>`}
    <h2 class="section-title">${L('Packs intégrés', 'Built-in packs')} · ${builtin.length}</h2>
    ${builtin.length
      ? html`<div class="admin-grid">${builtin.map(packCard)}</div>`
      : html`<p class="faint small admin-note">${L('Les packs intégrés n’ont pas pu être chargés.', 'The built-in packs could not be loaded.')}</p>`}
  `);
}

// ---------- Formulaire de pack (création / réglages) ----------

function packFormFields(p) {
  const v = { ...packDefaults(), ...(p || {}) };
  const allLangs = LANGS();
  const langs = allLangs.some(([c]) => c === v.language) ? allLangs : [...allLangs, [v.language, v.language]];
  const rm = v.reminder_messages || {};
  return html`
    <label class="field"><span>${L('Nom du pack', 'Pack name')}</span>
      <input class="input" name="name" required maxlength="80" value="${p ? v.name : ''}" placeholder="${L('Ex. Pirkei Avot, Ophtalmologie pour l’internat', 'E.g. Pirkei Avot, Ophthalmology for residency')}"></label>
    <label class="field"><span>${L('Description', 'Description')}</span>
      <textarea class="input admin-short" name="description" maxlength="300" placeholder="${L('Une phrase pour dire à quoi sert ce pack.', 'One sentence on what this pack is for.')}">${v.description}</textarea></label>
    <div class="admin-two">
      <label class="field"><span>${L('Durée (jours)', 'Length (days)')}</span>
        <input class="input" name="duration_days" type="number" inputmode="numeric" min="1" max="365" required value="${v.duration_days}"></label>
      <label class="field"><span>${L('Langue', 'Language')}</span>
        <select class="input" name="language">${langs.map(([c, l]) => html`<option value="${c}" ${c === v.language ? raw('selected') : ''}>${l}</option>`)}</select></label>
    </div>
    <h3 class="admin-sub">${L('Titres des sections', 'Section titles')}</h3>
    <label class="field"><span>${L('Section finale', 'Final section')}</span>
      <input class="input" name="takeaway_label" maxlength="40" value="${v.takeaway_label}" placeholder="${L('Ex. Halakha pratique, Perle clinique, À retenir', 'E.g. Practical halakha, Clinical pearl, Key takeaway')}"></label>
    <div class="admin-two">
      <label class="field"><span>${L('Question', 'Question')}</span>
        <input class="input" name="question_label" maxlength="40" value="${v.question_label}" placeholder="${L('Question de réflexion', 'Reflection question')}"></label>
      <label class="field"><span>${L('Action', 'Action')}</span>
        <input class="input" name="action_label" maxlength="40" value="${v.action_label}" placeholder="${L('Action du jour', 'Today’s action')}"></label>
    </div>
    <label class="admin-switch">
      <span class="grow"><b>${L('Respecter Chabbat et les fêtes', 'Observe Shabbat and holidays')}</b><span class="hint">${L('Pas de contenu ni de rappel pendant Chabbat et les fêtes', 'No content or reminders during Shabbat and holidays')}</span></span>
      <span class="switch"><input type="checkbox" name="observes_shabbat" ${v.observes_shabbat ? raw('checked') : ''}><span></span></span>
    </label>
    <fieldset class="admin-fieldset">
      <legend>${L('Couleur du pack', 'Pack color')}</legend>
      <div class="swatches">
        ${ACCENTS.map((a) => html`<label class="swatch" title="${accentLabel(a)}">
          <input type="radio" name="accent" value="${a}" ${a === (v.accent || 'indigo') ? raw('checked') : ''}>
          <i style="--sw:${accentHex(a)}"></i><span class="sr-only">${accentLabel(a)}</span></label>`)}
      </div>
    </fieldset>
    <details class="admin-details">
      <summary>${L('Messages des rappels (facultatif)', 'Reminder messages (optional)')}</summary>
      <p class="hint">${L('Laisse vide pour garder le message par défaut, affiché en gris.', 'Leave blank to keep the default message, shown in gray.')}</p>
      ${REMINDER_SLOTS.map((s) => html`<label class="field"><span>${hm(s)}</span>
        <input class="input" name="rm-${s}" maxlength="160" value="${rm[s] || ''}" placeholder="${defaultReminders()[s]}"></label>`)}
    </details>`;
}

function readPackForm(form) {
  const fd = new FormData(form);
  const rm = {};
  for (const s of REMINDER_SLOTS) { const t = String(fd.get(`rm-${s}`) || '').trim(); if (t) rm[s] = t; }
  const def = packDefaults(fd.get('language'));
  return cleanMeta({
    name: fd.get('name'), description: fd.get('description'), duration_days: fd.get('duration_days'),
    language: fd.get('language'), takeaway_label: fd.get('takeaway_label') || def.takeaway_label,
    question_label: fd.get('question_label') || def.question_label,
    action_label: fd.get('action_label') || def.action_label,
    observes_shabbat: fd.get('observes_shabbat') === 'on', accent: fd.get('accent') || 'indigo',
    reminder_messages: rm,
  });
}

function packFormView(ctx, pack) {
  const editing = !!pack;
  const back = editing ? packHref(pack.id) : '#/admin/packs';
  const body = html`
    <h1 class="page-title">${editing ? L('Réglages du pack', 'Pack settings') : L('Créer un nouveau pack', 'Create a new pack')}</h1>
    <p class="lead">${editing
      ? L('Le nom, la durée et les titres des sections. Le contenu des jours se modifie depuis la fiche du pack.', 'The name, length and section titles. Each day’s content is edited from the pack page.')
      : L('Commence par les réglages ; ensuite, tu rempliras les jours à la main, en important un JSON, ou en générant un prompt pour ton IA.', 'Start with the settings; then fill in the days by hand, by importing a JSON file, or by generating a prompt for your AI.')}</p>
    <form class="card" data-pack-form novalidate>
      ${packFormFields(pack)}
      <div class="admin-actions admin-form-end">
        <button class="btn primary" type="submit">${icon('check')}${editing ? L('Enregistrer', 'Save') : L('Créer le pack', 'Create pack')}</button>
        <a class="btn ghost" href="${back}">${L('Annuler', 'Cancel')}</a>
      </div>
    </form>`;
  return {
    html: subShell(back, editing ? L('Fiche du pack', 'Pack page') : L('Packs', 'Packs'), body),
    mount(el) {
      const form = el.querySelector('[data-pack-form]');
      form.addEventListener('change', (e) => {
        if (e.target.name === 'accent') document.documentElement.dataset.accent = e.target.value; // aperçu
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const meta = readPackForm(form);
        if (!meta.name) { toast(L('Donne un nom au pack.', 'Give the pack a name.')); form.elements.name.focus(); return; }
        if (!meta.duration_days) { toast(L('La durée doit être un nombre de jours, de 1 à 365.', 'The length must be a number of days, from 1 to 365.')); form.elements.duration_days.focus(); return; }
        if (!editing) {
          const created = makePack(meta, []);
          ctx.store.update((d) => { d.customPacks.push(created); });
          toast(L('Pack créé. Il reste à le remplir.', 'Pack created. Now fill it in.'));
          ctx.navigate(packPath(created.id));
          return;
        }
        const beyond = (pack.days || []).filter((x) => x.day_number > meta.duration_days);
        if (beyond.length) {
          const ok = await confirmDialog(L('Réduire la durée ?', 'Shorten the pack?'),
            L(`${plural(beyond.length, 'jour déjà écrit dépasse', 'jours déjà écrits dépassent')} la nouvelle durée de ${meta.duration_days} jours et ${beyond.length > 1 ? 'seront supprimés' : 'sera supprimé'}.`,
              `${pluralEn(beyond.length, 'day already written goes', 'days already written go')} beyond the new length of ${pluralEn(meta.duration_days, 'day')} and will be deleted.`),
            { ok: L('Réduire et supprimer', 'Shorten and delete'), danger: true });
          if (!ok) return;
        }
        ctx.store.update((d) => {
          const p = d.customPacks.find((x) => x.id === pack.id);
          if (!p) return;
          Object.assign(p, meta);
          p.days = (p.days || []).filter((x) => x.day_number <= meta.duration_days);
        });
        toast(L('Réglages enregistrés.', 'Settings saved.'));
        ctx.navigate(packPath(pack.id));
      });
    },
  };
}

// ---------- Fiche d'un pack ----------

function settingsSummary(pack) {
  const rmCount = Object.keys(pack.reminder_messages || {}).length;
  return html`<dl class="admin-dl">
    <div><dt>${L('Durée', 'Length')}</dt><dd>${pl(pack.duration_days, 'jour', 'jours', 'day', 'days')}</dd></div>
    <div><dt>${L('Langue', 'Language')}</dt><dd>${langLabel(pack.language)}</dd></div>
    <div><dt>${L('Chabbat et fêtes', 'Shabbat and holidays')}</dt><dd>${pack.observes_shabbat ? L('Respectés (pas de contenu ni de rappel)', 'Observed (no content or reminders)') : L('Non pris en compte', 'Not taken into account')}</dd></div>
    <div><dt>${L('Couleur', 'Color')}</dt><dd>${accentDot(pack.accent)} ${ACCENT_INFO()[pack.accent]?.label || L('Indigo', 'Indigo')}</dd></div>
    <div><dt>${L('Sections', 'Sections')}</dt><dd>${pack.question_label} · ${pack.action_label} · ${pack.takeaway_label}</dd></div>
    <div><dt>${L('Rappels', 'Reminders')}</dt><dd>${rmCount ? pl(rmCount, 'message personnalisé', 'messages personnalisés', 'custom message', 'custom messages') : L('Messages par défaut', 'Default messages')}</dd></div>
  </dl>`;
}

function importPanel(pack, open) {
  return html`<section class="card admin-import" id="import" data-import-panel ${open ? '' : raw('hidden')} aria-labelledby="import-title">
    <h2 id="import-title">${L('Importer un JSON', 'Import JSON')}</h2>
    <p class="muted small">${isEn()
      ? html`Paste the JSON you got from your AI, or choose a <code>.json</code> file. Nothing changes until you click “Import”.`
      : html`Colle le JSON obtenu de ton IA, ou choisis un fichier <code>.json</code>. Rien n’est modifié avant d’avoir cliqué sur « Importer ».`}</p>
    <label class="field"><span>${L('JSON à importer', 'JSON to import')}</span>
      <textarea class="input code-input" data-json rows="8" spellcheck="false" autocomplete="off" placeholder='{ "days": [ { "day_number": 1, "title": "…", "main_text": "…" } ] }'></textarea></label>
    <label class="field"><span>${L('Ou un fichier', 'Or a file')}</span>
      <input class="input" type="file" accept=".json,application/json,text/plain" data-file></label>
    <fieldset class="admin-fieldset">
      <legend>${L('Que faire des jours déjà écrits ?', 'What should happen to days already written?')}</legend>
      <label class="choice"><input type="radio" name="import-mode" value="merge" checked>
        <span><b>${L('Ajouter / remplacer les jours importés', 'Add / replace the imported days')}</b><span class="small muted admin-block">${L('Les autres jours restent tels quels.', 'The other days stay as they are.')}</span></span></label>
      <label class="choice"><input type="radio" name="import-mode" value="replace">
        <span><b>${L('Tout remplacer', 'Replace everything')}</b><span class="small muted admin-block">${L('Tous les jours actuels sont effacés, puis remplacés.', 'All current days are erased, then replaced.')}</span></span></label>
    </fieldset>
    <div data-preview aria-live="polite"></div>
    <div class="admin-actions">
      <button type="button" class="btn primary" data-do-import disabled>${icon('upload')}${L('Importer', 'Import')}</button>
      <button type="button" class="btn ghost" data-close-import>${L('Fermer', 'Close')}</button>
    </div>
  </section>`;
}

function packView(ctx, pack) {
  const { count, missing: miss } = packCompleteness(pack);
  const filled = Math.min(count, pack.duration_days);
  const byNum = new Map((pack.days || []).map((d) => [d.day_number, d]));
  const openImport = !pack.builtin && query().get('import') === '1';
  const users = packUsers(ctx.state, pack.id);

  const missingText = miss.length
    ? L(`À écrire : ${miss.slice(0, 12).map((n) => `jour ${n}`).join(', ')}${miss.length > 12 ? ` et ${miss.length - 12} autres` : ''}.`,
      `Still to write: ${miss.slice(0, 12).map((n) => `day ${n}`).join(', ')}${miss.length > 12 ? ` and ${miss.length - 12} more` : ''}.`)
    : L('Tous les jours sont écrits.', 'All days are written.');

  const days = [];
  for (let n = 1; n <= pack.duration_days; n++) {
    const d = byNum.get(n);
    const words = d ? wordCount(d.main_text) : 0;
    days.push(html`<li><a class="admin-day" href="${packHref(pack.id, `/jour/${n}`)}">
      <span class="day-num ${d ? 'on' : ''}">${n}</span>
      <span class="grow admin-day-main">
        <span class="admin-day-title ${d?.title ? '' : 'faint'}">${d?.title || L('À écrire', 'To write')}</span>
        <span class="row wrap admin-day-meta">
          ${d?.category ? html`<span class="chip ${catClass(d.category)}">${d.category}</span>` : ''}
          ${d ? html`<span class="tiny faint">${pl(words, 'mot', 'mots', 'word', 'words')}</span>` : ''}
        </span>
      </span>
      <span class="admin-day-go" aria-hidden="true">${pack.builtin ? icon('book') : icon('edit')}</span>
      <span class="sr-only">${pack.builtin ? L(`Lire le jour ${n}`, `Read day ${n}`) : L(`Modifier le jour ${n}`, `Edit day ${n}`)}</span>
    </a></li>`);
  }

  const body = html`
    <header class="admin-pack-head">
      <div class="admin-pack-top">${accentDot(pack.accent)}<h1 class="page-title grow">${pack.name}</h1></div>
      <div class="row wrap admin-meta">${kindChip(pack)}${pack.observes_shabbat ? html`<span class="chip rest">${icon('candle')}${L('Chabbat', 'Shabbat')}</span>` : ''}
        ${users.length ? html`<span class="chip gold">${icon('users')}${L(`Utilisé par ${plural(users.length, 'profil')}`, `Used by ${pluralEn(users.length, 'profile')}`)}</span>` : ''}</div>
      ${pack.description ? html`<p class="lead">${pack.description}</p>` : ''}
    </header>

    ${pack.builtin ? html`<div class="banner info">${icon('lock')}<div><b>${L('Pack intégré, en lecture seule.', 'Built-in pack, read-only.')}</b> ${L('Pour l’adapter, duplique-le : la copie t’appartient et se modifie librement.', 'To adapt it, duplicate it: the copy is yours to edit freely.')}</div></div>` : ''}

    <section class="card">
      <div class="row between wrap admin-card-head"><h2 class="admin-h2">${L('Réglages', 'Settings')}</h2>
        ${pack.builtin
          ? html`<button type="button" class="btn primary sm" data-duplicate>${icon('copy')}${L('Dupliquer pour modifier', 'Duplicate to edit')}</button>`
          : html`<a class="btn sm" href="${packHref(pack.id, '/reglages')}">${icon('settings')}${L('Modifier les réglages', 'Edit settings')}</a>`}
      </div>
      ${settingsSummary(pack)}
    </section>

    <section class="card">
      <div class="row between admin-card-head"><h2 class="admin-h2">${L('Contenu', 'Content')}</h2><span class="chip ${filled >= pack.duration_days ? 'ok' : ''}">${L(`${filled}/${pack.duration_days} jours`, `${filled}/${pack.duration_days} days`)}</span></div>
      ${progressBar(filled, pack.duration_days, L(`${filled} jours écrits sur ${pack.duration_days}`, `${filled} of ${pack.duration_days} days written`))}
      <p class="small muted admin-note">${missingText}</p>
      <div class="admin-actions">
        ${pack.builtin ? '' : html`<button type="button" class="btn primary" data-open-import>${icon('upload')}${L('Importer un JSON', 'Import JSON')}</button>`}
        <a class="btn" href="#/admin/prompt?pack=${enc(pack.id)}">${icon('wand')}${L('Générer le prompt', 'Generate the prompt')}</a>
        <button type="button" class="btn" data-export>${icon('download')}${L('Exporter le JSON', 'Export JSON')}</button>
      </div>
    </section>

    ${pack.builtin ? '' : importPanel(pack, openImport)}

    <h2 class="section-title">${L(`Les ${pack.duration_days} jours`, pack.duration_days === 1 ? 'The 1 day' : `All ${pack.duration_days} days`)}</h2>
    <div class="card admin-days-card"><ul class="list admin-days">${days}</ul></div>

    ${pack.builtin ? '' : html`<section class="admin-danger">
      <button type="button" class="btn danger-outline" data-delete>${icon('trash')}${L('Supprimer le pack', 'Delete pack')}</button>
    </section>`}`;

  return {
    html: subShell('#/admin/packs', L('Packs', 'Packs'), body),
    mount(el) {
      el.addEventListener('click', async (e) => {
        const t = e.target.closest('button');
        if (!t) return;
        if (t.matches('[data-duplicate]')) duplicatePack(ctx, pack);
        else if (t.matches('[data-export]')) exportPack(pack);
        else if (t.matches('[data-delete]')) deletePack(ctx, pack);
        else if (t.matches('[data-open-import]')) {
          const panel = el.querySelector('[data-import-panel]');
          panel.hidden = false;
          panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
          panel.querySelector('[data-json]').focus({ preventScroll: true });
        } else if (t.matches('[data-close-import]')) {
          el.querySelector('[data-import-panel]').hidden = true;
          if (query().get('import')) history.replaceState(null, '', `#${packPath(pack.id)}`);
        }
      });
      const panel = el.querySelector('[data-import-panel]');
      if (panel) mountImport(panel, ctx, pack);
      if (openImport && panel) requestAnimationFrame(() => panel.scrollIntoView({ block: 'start' }));
    },
  };
}

function exportPack(pack) {
  const data = { ...packMeta(pack), days: (pack.days || []).map((d) => ({ ...d })) };
  downloadFile(`${pack.id}.json`, JSON.stringify(data, null, 2));
  toast(L('Fichier JSON téléchargé.', 'JSON file downloaded.'));
}

function duplicatePack(ctx, pack) {
  const meta = packMeta(pack);
  delete meta.id;
  meta.name = L(`${pack.name} (copie)`, `${pack.name} (copy)`);
  const copy = makePack(meta, structuredClone(pack.days || []));
  ctx.store.update((d) => { d.customPacks.push(copy); });
  toast(L('Copie créée. Tu peux maintenant la modifier.', 'Copy created. You can now edit it.'));
  ctx.navigate(packPath(copy.id));
}

async function deletePack(ctx, pack) {
  const users = packUsers(ctx.state, pack.id);
  if (users.length) {
    const names = users.map((p) => p.name || L('Sans nom', 'Unnamed'));
    const go = await dialog({
      title: L('Ce pack est en cours d’utilisation', 'This pack is in use'),
      body: html`<p class="muted">${L(`Un défi en cours ou en pause l’utilise (${[...new Set(names)].join(', ')}). Pour le supprimer, annule d’abord ce défi dans l’onglet « Profils ».`,
        `An active or paused challenge uses it (${[...new Set(names)].join(', ')}). To delete it, first cancel that challenge in the “Profiles” tab.`)}</p>`,
      actions: [{ label: L('Fermer', 'Close'), value: false, cls: 'ghost' }, { label: L('Voir les profils', 'View profiles'), value: true, cls: 'primary' }],
    });
    if (go) ctx.navigate('/admin/profils');
    return;
  }
  const nDays = (pack.days || []).length;
  const ok = await confirmDialog(L('Supprimer ce pack ?', 'Delete this pack?'),
    L(`« ${pack.name} » et ses ${plural(nDays, 'jour écrit', 'jours écrits')} seront effacés de cet appareil. Pense à exporter le JSON si tu veux le garder.`,
      `“${pack.name}” and its ${pluralEn(nDays, 'written day')} will be erased from this device. Export the JSON first if you want to keep it.`),
    { ok: L('Supprimer définitivement', 'Delete permanently'), danger: true });
  if (!ok) return;
  ctx.store.update((d) => { d.customPacks = d.customPacks.filter((p) => p.id !== pack.id); });
  toast(L('Pack supprimé.', 'Pack deleted.'));
  ctx.navigate('/admin/packs');
}

// ---------- Import JSON ----------

const META_LABELS = () => ({
  name: L('nom', 'name'), description: L('description', 'description'), duration_days: L('durée', 'length'), language: L('langue', 'language'),
  takeaway_label: L('titre de la section finale', 'final section title'), question_label: L('titre de la question', 'question title'), action_label: L('titre de l’action', 'action title'),
  observes_shabbat: L('Chabbat', 'Shabbat'), accent: L('couleur', 'color'), reminder_messages: L('messages des rappels', 'reminder messages'),
});

function mountImport(panel, ctx, pack) {
  const ta = panel.querySelector('[data-json]');
  const file = panel.querySelector('[data-file]');
  const preview = panel.querySelector('[data-preview]');
  const btn = panel.querySelector('[data-do-import]');
  let result = null;
  let timer = 0;

  const mode = () => panel.querySelector('input[name="import-mode"]:checked')?.value || 'merge';

  function update() {
    const text = ta.value.trim();
    if (!text) { result = null; preview.innerHTML = ''; btn.disabled = true; return; }
    result = parsePackJson(text);
    const meta = cleanMeta(result.meta || {});
    const metaKeys = Object.keys(meta);
    const nums = result.days.map((d) => d.day_number).filter((n) => Number.isInteger(n));
    const existing = new Set((pack.days || []).map((d) => d.day_number));
    const replaced = nums.filter((n) => existing.has(n)).length;
    const maxDay = nums.length ? Math.max(...nums) : 0;
    const targetDuration = meta.duration_days && metaKeys.length ? meta.duration_days : pack.duration_days;
    const parts = [];
    if (result.errors.length) {
      parts.push(html`<div class="errors" role="alert"><b>${L(`${plural(result.errors.length, 'problème bloque', 'problèmes bloquent')} l’import :`, `${pluralEn(result.errors.length, 'problem is', 'problems are')} blocking the import:`)}</b>
        <ul>${result.errors.slice(0, 30).map((x) => html`<li>${x}</li>`)}${result.errors.length > 30 ? html`<li>${L(`… et ${result.errors.length - 30} autres.`, `… and ${result.errors.length - 30} more.`)}</li>` : ''}</ul></div>`);
    } else if (!result.days.length) {
      parts.push(html`<div class="errors" role="alert">${L('Le JSON ne contient aucun jour.', 'The JSON contains no days.')}</div>`);
    } else {
      const n = result.days.length;
      const lo = Math.min(...nums);
      const summary = mode() === 'replace'
        ? L(`${plural(n, 'jour sera importé', 'jours seront importés')} (jours ${lo} à ${maxDay}) ; les ${plural(existing.size, 'jour actuel', 'jours actuels')} seront effacés.`,
          `${pluralEn(n, 'day', 'days')} will be imported (days ${lo} to ${maxDay}); the ${pluralEn(existing.size, 'current day', 'current days')} will be erased.`)
        : L(`${plural(n, 'jour sera importé', 'jours seront importés')} (jours ${lo} à ${maxDay})${replaced ? `, dont ${replaced} qui ${replaced > 1 ? 'remplacent des jours existants' : 'remplace un jour existant'}` : ''}.`,
          `${pluralEn(n, 'day', 'days')} will be imported (days ${lo} to ${maxDay})${replaced ? `, ${replaced === 1 ? 'including 1 that replaces an existing day' : `including ${replaced} that replace existing days`}` : ''}.`);
      parts.push(html`<div class="banner ok">${icon('check')}<div>${summary}</div></div>`);
      if (maxDay > targetDuration) parts.push(html`<p class="small muted">${L(`La durée du pack passera à ${maxDay} jours pour accueillir tous les jours importés.`, `The pack length will increase to ${maxDay} days to fit all the imported days.`)}</p>`);
    }
    if (result.warnings.length) {
      parts.push(html`<details class="admin-details admin-warnings"><summary>${L(`${plural(result.warnings.length, 'remarque', 'remarques')} (sans gravité)`, `${pluralEn(result.warnings.length, 'note')} (minor)`)}</summary>
        <ul>${result.warnings.slice(0, 40).map((x) => html`<li>${x}</li>`)}</ul></details>`);
    }
    if (metaKeys.length && !result.errors.length) {
      const checked = !(pack.days || []).length;
      parts.push(html`<label class="admin-switch admin-meta-apply">
        <span class="grow"><b>${L('Appliquer aussi les réglages du JSON', 'Also apply the settings from the JSON')}</b>
          <span class="hint">${metaKeys.map((k) => META_LABELS()[k] || k).join(', ')}${meta.name ? L(` — nom : « ${meta.name} »`, ` — name: “${meta.name}”`) : ''}</span></span>
        <span class="switch"><input type="checkbox" data-apply-meta ${checked ? raw('checked') : ''}><span></span></span></label>`);
    }
    preview.innerHTML = String(html`${parts}`);
    btn.disabled = !!result.errors.length || !result.days.length;
  }

  ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 250); });
  panel.addEventListener('change', (e) => { if (e.target.name === 'import-mode') update(); });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast(L('Fichier trop lourd (5 Mo au plus).', 'File too large (5 MB max).')); file.value = ''; return; }
    try { ta.value = await f.text(); update(); } catch { toast(L('Impossible de lire ce fichier.', 'Could not read this file.')); }
  });

  btn.addEventListener('click', async () => {
    update();
    if (!result || result.errors.length || !result.days.length) return;
    const m = mode();
    const applyMeta = !!panel.querySelector('[data-apply-meta]')?.checked;
    if (m === 'replace' && (pack.days || []).length) {
      const ok = await confirmDialog(L('Tout remplacer ?', 'Replace everything?'),
        L(`Les ${plural(pack.days.length, 'jour actuel', 'jours actuels')} de « ${pack.name} » seront effacés et remplacés par les ${result.days.length} jours importés.`,
          `The ${pluralEn(pack.days.length, 'current day', 'current days')} of “${pack.name}” will be erased and replaced by the ${pluralEn(result.days.length, 'imported day')}.`),
        { ok: L('Tout remplacer', 'Replace everything'), danger: true });
      if (!ok) return;
    }
    const incoming = result.days.map((d) => ({ ...d, image_url: /^https?:\/\//.test(d.image_url) ? d.image_url : '' }));
    const nums = new Set(incoming.map((d) => d.day_number));
    const meta = cleanMeta(result.meta || {});
    ctx.store.update((draft) => {
      const p = draft.customPacks.find((x) => x.id === pack.id);
      if (!p) return;
      if (applyMeta) Object.assign(p, meta);
      const kept = m === 'replace' ? [] : (p.days || []).filter((d) => !nums.has(d.day_number));
      p.days = [...kept, ...incoming].sort((a, b) => a.day_number - b.day_number);
      const max = p.days.reduce((x, d) => Math.max(x, d.day_number), 0);
      p.duration_days = Math.max(1, Number(p.duration_days) || 30, max);
    });
    toast(`${pl(incoming.length, 'jour importé', 'jours importés', 'day imported', 'days imported')}.`);
    ctx.navigate(packPath(pack.id));
  });
}

// ---------- Jour : édition (pack personnel) ----------

function dayEditView(ctx, pack, n) {
  const day = (pack.days || []).find((d) => d.day_number === n) || null;
  const v = day || normalizeDay({}, n);
  const cats = [...new Set((pack.days || []).map((d) => d.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, getLang()));
  const total = pack.duration_days;
  const words = wordCount(v.main_text);
  const body = html`
    <div class="row between wrap admin-day-head">
      <div><p class="small faint admin-kicker">${pack.name}</p><h1 class="page-title">${L(`Jour ${n}`, `Day ${n}`)} <span class="faint">/ ${total}</span></h1></div>
      <div class="row admin-pager">
        ${n > 1 ? html`<a class="btn sm" href="${packHref(pack.id, `/jour/${n - 1}`)}" data-guard aria-label="${L('Jour précédent', 'Previous day')}">${icon('left')}${n - 1}</a>` : ''}
        ${n < total ? html`<a class="btn sm" href="${packHref(pack.id, `/jour/${n + 1}`)}" data-guard aria-label="${L('Jour suivant', 'Next day')}">${n + 1}${icon('right')}</a>` : ''}
      </div>
    </div>
    ${day ? '' : html`<div class="banner info">${icon('edit')}<div>${L('Ce jour n’est pas encore écrit.', 'This day is not written yet.')}</div></div>`}
    <form class="card" data-day-form novalidate>
      <label class="field"><span>${L('Titre', 'Title')}</span>
        <input class="input" name="title" required maxlength="120" value="${v.title}" placeholder="${L('Titre court et fort', 'A short, strong title')}"></label>
      <div class="admin-two">
        <label class="field"><span>${L('Catégorie', 'Category')}</span>
          <input class="input" name="category" maxlength="60" list="admin-cats" value="${v.category}" placeholder="${L('Ex. Sémiologie', 'E.g. Clinical signs')}" autocomplete="off">
          <datalist id="admin-cats">${cats.map((c) => html`<option value="${c}"></option>`)}</datalist></label>
        <label class="field"><span>${L('Source', 'Source')}</span>
          <input class="input" name="source_inspiration" maxlength="200" value="${v.source_inspiration}" placeholder="${L('Référence précise', 'Precise reference')}"></label>
      </div>
      <label class="field"><span>${L('Texte principal', 'Main text')}</span>
        <textarea class="input admin-main" name="main_text" rows="14" placeholder="${L('Paragraphes séparés par une ligne vide. **Une phrase clé** en gras si besoin.', 'Paragraphs separated by a blank line. **One key sentence** in bold if needed.')}">${v.main_text}</textarea>
        <span class="hint admin-wc" data-wc aria-live="polite">${wcText(words)}</span></label>
      <label class="field"><span>${pack.question_label}</span>
        <textarea class="input admin-short" name="reflection_question" rows="3">${v.reflection_question}</textarea></label>
      <label class="field"><span>${pack.action_label}</span>
        <textarea class="input admin-short" name="mini_action" rows="3">${v.mini_action}</textarea></label>
      <label class="field"><span>${pack.takeaway_label}</span>
        <textarea class="input" name="practical_takeaway" rows="5">${v.practical_takeaway}</textarea></label>
      <label class="field"><span>${L('Image (adresse, facultatif)', 'Image (URL, optional)')}</span>
        <input class="input" name="image_url" type="url" inputmode="url" value="${v.image_url}" placeholder="https://…"></label>
      <div class="admin-actions admin-form-end">
        <button class="btn primary" type="submit" value="back">${icon('check')}${L('Enregistrer', 'Save')}</button>
        ${n < total ? html`<button class="btn" type="submit" value="next">${L('Enregistrer et suivant', 'Save and next')}${icon('right')}</button>` : ''}
        <a class="btn ghost" href="${packHref(pack.id)}" data-guard>${L('Annuler', 'Cancel')}</a>
      </div>
    </form>
    ${day ? html`<section class="admin-danger"><button type="button" class="btn danger-outline sm" data-clear>${icon('trash')}${L('Effacer ce jour', 'Clear this day')}</button></section>` : ''}`;

  return {
    html: subShell(packHref(pack.id), L('Fiche du pack', 'Pack page'), body),
    mount(el) {
      const form = el.querySelector('[data-day-form]');
      const wc = el.querySelector('[data-wc]');
      let dirty = false;
      form.addEventListener('input', (e) => {
        dirty = true;
        if (e.target.name === 'main_text') wc.textContent = wcText(wordCount(e.target.value));
      });
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('a[data-guard], a.admin-back');
        if (a && dirty) {
          e.preventDefault();
          const ok = await confirmDialog(L('Quitter sans enregistrer ?', 'Leave without saving?'), L('Les modifications de ce jour seront perdues.', 'Your changes to this day will be lost.'), { ok: L('Quitter', 'Leave'), cancel: L('Rester', 'Stay') });
          if (ok) { dirty = false; location.hash = a.getAttribute('href'); }
          return;
        }
        if (e.target.closest('[data-clear]')) {
          const ok = await confirmDialog(L(`Effacer le jour ${n} ?`, `Clear day ${n}?`), L('Son contenu sera supprimé ; le jour redeviendra « à écrire ».', 'Its content will be deleted; the day will go back to “to write”.'), { ok: L('Effacer', 'Clear'), danger: true });
          if (!ok) return;
          ctx.store.update((d) => {
            const p = d.customPacks.find((x) => x.id === pack.id);
            if (p) p.days = (p.days || []).filter((x) => x.day_number !== n);
          });
          toast(L(`Jour ${n} effacé.`, `Day ${n} cleared.`));
          ctx.navigate(packPath(pack.id));
        }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(form));
        if (!String(data.title || '').trim()) { toast(L('Le titre est obligatoire.', 'A title is required.')); form.elements.title.focus(); return; }
        const img = String(data.image_url || '').trim();
        if (img && !/^https?:\/\//.test(img)) { toast(L('L’adresse de l’image doit commencer par https://', 'The image URL must start with https://')); form.elements.image_url.focus(); return; }
        const next = e.submitter?.value === 'next' && n < total;
        const saved = normalizeDay({ ...data, day_number: n }, n);
        ctx.store.update((d) => {
          const p = d.customPacks.find((x) => x.id === pack.id);
          if (!p) return;
          p.days = [...(p.days || []).filter((x) => x.day_number !== n), saved].sort((a, b) => a.day_number - b.day_number);
        });
        dirty = false;
        toast(L(`Jour ${n} enregistré.`, `Day ${n} saved.`));
        ctx.navigate(next ? packPath(pack.id, `/jour/${n + 1}`) : packPath(pack.id));
      });
    },
  };
}

// ---------- Jour : lecture (pack intégré) ----------

function dayReadView(ctx, pack, n) {
  const day = (pack.days || []).find((d) => d.day_number === n);
  const total = pack.duration_days;
  const pager = html`<div class="row admin-pager">
    ${n > 1 ? html`<a class="btn sm" href="${packHref(pack.id, `/jour/${n - 1}`)}" aria-label="${L('Jour précédent', 'Previous day')}">${icon('left')}${n - 1}</a>` : ''}
    ${n < total ? html`<a class="btn sm" href="${packHref(pack.id, `/jour/${n + 1}`)}" aria-label="${L('Jour suivant', 'Next day')}">${n + 1}${icon('right')}</a>` : ''}</div>`;
  const head = html`<div class="row between wrap admin-day-head">
    <div><p class="small faint admin-kicker">${pack.name} · ${L('lecture seule', 'read-only')}</p><h1 class="page-title">${L(`Jour ${n}`, `Day ${n}`)} <span class="faint">/ ${total}</span></h1></div>${pager}</div>`;
  if (!day) {
    return subShell(packHref(pack.id), L('Fiche du pack', 'Pack page'), html`${head}<div class="card empty">${icon('file')}<p>${L('Ce jour n’est pas écrit dans ce pack.', 'This day is not written in this pack.')}</p></div>`);
  }
  const sections = [
    day.reflection_question && html`<section class="block q"><h3>${icon('question')}${pack.question_label}</h3><p>${inline(day.reflection_question)}</p></section>`,
    day.mini_action && html`<section class="block a"><h3>${icon('target')}${pack.action_label}</h3><p>${inline(day.mini_action)}</p></section>`,
    day.practical_takeaway && html`<section class="block t"><h3>${icon('key')}${pack.takeaway_label}</h3><p>${inline(day.practical_takeaway)}</p></section>`,
  ];
  const page = subShell(packHref(pack.id), L('Fiche du pack', 'Pack page'), html`${head}
    <article class="card lesson">
      <div class="lesson-head">
        <div class="meta">${day.category ? html`<span class="chip ${catClass(day.category)}">${day.category}</span>` : ''}
          <span class="chip">${pl(wordCount(day.main_text), 'mot', 'mots', 'word', 'words')}</span></div>
        <h2>${day.title}</h2>
        ${day.source_inspiration ? html`<div class="source">${icon('book')}<span>${day.source_inspiration}</span></div>` : ''}
      </div>
      ${day.image_url && /^https?:\/\//.test(day.image_url) ? html`<figure><img src="${day.image_url}" alt="" loading="lazy" referrerpolicy="no-referrer"></figure>` : ''}
      <div class="prose">${prose(day.main_text)}</div>
      ${sections}
    </article>
    <div class="admin-actions admin-form-end"><button type="button" class="btn" data-duplicate>${icon('copy')}${L('Dupliquer le pack pour modifier', 'Duplicate the pack to edit')}</button></div>`);
  return { html: page, mount(el) { el.querySelector('[data-duplicate]')?.addEventListener('click', () => duplicatePack(ctx, pack)); } };
}

// ---------- Constructeur de prompt ----------

function languageName(code) {
  const names = isEn()
    ? { fr: 'French', en: 'English', he: 'Hebrew', es: 'Spanish' }
    : { fr: 'français', en: 'anglais', he: 'hébreu', es: 'espagnol' };
  return names[code] || code || names[getLang()];
}
function languageCode(name) {
  const s = String(name || '').trim().toLowerCase();
  if (/^(fr|fran)/.test(s)) return 'fr';
  if (/^(en|ang)/.test(s)) return 'en';
  if (/^(he|héb|heb|iv)/.test(s)) return 'he';
  if (/^(es|esp|spa)/.test(s)) return 'es';
  return isEn() ? 'en' : 'fr';
}

function promptDefaults(pack) {
  const v = {};
  for (const f of PROMPT_FIELDS()) v[f.key] = f.default != null ? String(f.default) : '';
  if (pack) {
    v.subject = pack.description ? `${pack.name} — ${pack.description}` : pack.name;
    v.days = String(pack.duration_days);
    v.language = languageName(pack.language);
    v.takeaway_label = pack.takeaway_label;
    v.question_label = pack.question_label;
    v.action_label = pack.action_label;
    const cats = [...new Set((pack.days || []).map((d) => d.category).filter(Boolean))];
    if (cats.length) v.categories = cats.join('\n');
  }
  return v;
}

function promptView(ctx) {
  const wanted = query().get('pack');
  const pack = wanted ? packById(ctx.packs, wanted) : null;
  const target = pack && !pack.builtin ? pack : null; // les packs intégrés ne reçoivent pas d'import
  const stored = readSession(PROMPT_KEY);
  const key = pack?.id || null;
  const values = stored && stored.packId === key && stored.values ? { ...promptDefaults(pack), ...stored.values } : promptDefaults(pack);
  const shown = !!(stored && stored.packId === key && stored.generated);

  const field = (f) => {
    const val = values[f.key] ?? '';
    const id = `pf-${f.key}`;
    const control = f.type === 'textarea'
      ? html`<textarea class="input admin-short" id="${id}" name="${f.key}" rows="3" placeholder="${f.placeholder || ''}">${val}</textarea>`
      : html`<input class="input" id="${id}" name="${f.key}" ${f.type === 'number' ? raw('type="number" inputmode="numeric" min="1" max="365"') : raw('type="text"')}
          value="${val}" placeholder="${f.placeholder || ''}" ${f.required ? raw('required') : ''}>`;
    return html`<label class="field ${f.type === 'textarea' ? 'admin-full' : ''}" for="${id}"><span>${f.label}${f.required ? ' *' : ''}</span>${control}</label>`;
  };

  const intro = wanted && !pack
    ? html`<div class="banner miss">${icon('info')}<div>${L('Le pack demandé est introuvable. Le prompt créera un nouveau pack.', 'The requested pack could not be found. The prompt will create a new pack.')}</div></div>`
    : pack?.builtin
      ? html`<div class="banner info">${icon('lock')}<div>${L(`« ${pack.name} » est un pack intégré : le résultat sera importé dans un nouveau pack personnel.`, `“${pack.name}” is a built-in pack: the result will be imported into a new personal pack.`)}</div></div>`
      : target ? html`<div class="banner info">${icon('info')}<div>${L(`Pour le pack « ${target.name} » : le JSON obtenu sera importé dans ce pack.`, `For the pack “${target.name}”: the resulting JSON will be imported into this pack.`)}</div></div>` : '';

  const body = html`
    <h1 class="page-title">${L('Préparer un prompt IA', 'Prepare an AI prompt')}</h1>
    <p class="lead">${L('Réponds à quelques questions : tu obtiens un prompt qui fait écrire tout le pack par ton IA, au bon format.', 'Answer a few questions to get a prompt that has your AI write the whole pack, in the right format.')}</p>
    ${intro}
    <ol class="admin-steps card">
      <li>${isEn() ? html`<b>Copy the prompt</b> generated below.` : html`<b>Copie le prompt</b> généré ci-dessous.`}</li>
      <li>${isEn() ? html`<b>Paste it into your AI</b> (Claude, ChatGPT…) and let it answer.` : html`<b>Colle-le dans ton IA</b> (Claude, ChatGPT…) et laisse-la répondre.`}</li>
      <li>${isEn() ? html`<b>Come back to import the JSON</b> into the pack.` : html`<b>Reviens importer le JSON</b> obtenu dans le pack.`}</li>
    </ol>
    <form class="card admin-prompt-form" data-prompt-form novalidate>
      <div class="admin-fields">${PROMPT_FIELDS().map(field)}</div>
      <div class="admin-actions admin-form-end">
        <button class="btn primary" type="submit">${icon('sparkle')}${L('Générer le prompt', 'Generate the prompt')}</button>
        <button class="btn ghost" type="button" data-reset>${L('Effacer le formulaire', 'Clear the form')}</button>
      </div>
    </form>
    <section class="card admin-output" data-output ${shown ? '' : raw('hidden')} aria-labelledby="prompt-title">
      <div class="row between wrap admin-card-head"><h2 class="admin-h2" id="prompt-title">${L('Ton prompt', 'Your prompt')}</h2>
        <button type="button" class="btn primary sm" data-copy>${icon('copy')}${L('Copier le prompt', 'Copy the prompt')}</button></div>
      <pre class="code" data-prompt tabindex="0"></pre>
      <p class="small muted admin-note">${L('Une fois la réponse de l’IA obtenue, copie tout le JSON et importe-le.', 'Once the AI has answered, copy all of the JSON and import it.')}</p>
      <div class="admin-actions">
        <button type="button" class="btn" data-go-import>${icon('upload')}${target ? L('Importer le JSON dans ce pack', 'Import the JSON into this pack') : L('Créer le pack et importer le JSON', 'Create the pack and import the JSON')}</button>
      </div>
    </section>`;

  return {
    html: subShell(target ? packHref(target.id) : '#/admin/packs', target ? L('Fiche du pack', 'Pack page') : L('Packs', 'Packs'), body),
    mount(el) {
      const form = el.querySelector('[data-prompt-form]');
      const out = el.querySelector('[data-output]');
      const pre = el.querySelector('[data-prompt]');
      let generated = shown;
      const read = () => Object.fromEntries(new FormData(form));
      const save = () => writeSession(PROMPT_KEY, { packId: key, values: read(), generated });
      const show = () => { pre.textContent = buildPrompt(read()); out.hidden = false; };
      if (shown) show();

      form.addEventListener('input', () => { save(); if (generated) pre.textContent = buildPrompt(read()); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!String(form.elements.subject.value).trim()) { toast(L('Indique le sujet du pack.', 'Enter the pack subject.')); form.elements.subject.focus(); return; }
        generated = true; save(); show();
        out.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      el.querySelector('[data-reset]').addEventListener('click', async () => {
        const ok = await confirmDialog(L('Effacer le formulaire ?', 'Clear the form?'), L('Les réponses reviennent aux valeurs par défaut.', 'The answers go back to their default values.'), { ok: L('Effacer', 'Clear') });
        if (!ok) return;
        writeSession(PROMPT_KEY, null);
        rerender(ctx);
      });
      el.querySelector('[data-copy]').addEventListener('click', async () => {
        const ok = await copyText(pre.textContent);
        toast(ok ? L('Prompt copié. Colle-le dans ton IA.', 'Prompt copied. Paste it into your AI.') : L('Copie impossible : sélectionne le texte à la main.', 'Could not copy: select the text by hand.'));
      });
      el.querySelector('[data-go-import]').addEventListener('click', () => {
        if (target) { ctx.navigate(`${packPath(target.id)}?import=1`); return; }
        const v = read();
        const language = languageCode(v.language);
        const def = packDefaults(language);
        const created = makePack(cleanMeta({
          name: String(v.subject || '').trim().slice(0, 60) || def.name,
          description: String(v.goal || '').trim(),
          duration_days: Number(v.days) || 30,
          language,
          takeaway_label: v.takeaway_label || def.takeaway_label,
          question_label: v.question_label || def.question_label,
          action_label: v.action_label || def.action_label,
        }), []);
        ctx.store.update((d) => { d.customPacks.push(created); });
        writeSession(PROMPT_KEY, { packId: created.id, values: v, generated: true });
        toast(L('Pack créé. Colle maintenant le JSON de ton IA.', 'Pack created. Now paste the JSON from your AI.'));
        ctx.navigate(`${packPath(created.id)}?import=1`);
      });
    },
  };
}

// ---------- Onglet Profils ----------

function challengeRow(ctx, profile, ch) {
  const pack = packById(ctx.packs, ch.packId);
  const entries = pack ? ctx.timelineFor(ch) : [];
  const s = pack ? stats(entries, pack, ctx.today) : null;
  const total = pack?.duration_days || 0;
  const done = s?.completed || 0;
  const labels = STATUS_LABELS();
  const statuses = STATUS_KEYS.includes(ch.status) ? STATUS_KEYS : [...STATUS_KEYS, ch.status];
  const isCurrent = profile.activeChallengeId === ch.id && ch.status === 'active';
  return html`<li class="admin-challenge" data-profile="${profile.id}" data-challenge="${ch.id}">
    <div class="grow">
      <div class="row wrap admin-ch-title"><b>${pack ? pack.name : L('Pack introuvable', 'Pack not found')}</b>
        ${isCurrent ? html`<span class="chip brand">${L('Affiché', 'Shown')}</span>` : ''}
        ${!pack ? html`<span class="chip miss">${L('supprimé', 'deleted')}</span>` : ''}</div>
      <div class="admin-ch-controls">
        <label class="field"><span>${L('Début', 'Start')}</span>
          <input class="input" type="date" data-start value="${ch.startDate}" data-old="${ch.startDate}"></label>
        <label class="field"><span>${L('État', 'Status')}</span>
          <select class="input" data-status>${statuses.map((st) => html`<option value="${st}" ${st === ch.status ? raw('selected') : ''}>${labels[st] || st}</option>`)}</select></label>
      </div>
      ${pack ? html`${progressBar(done, total, L(`${done} jours faits sur ${total}`, `${done} of ${total} days done`))}
        <p class="tiny muted admin-ch-stats">${L(`${done}/${total} jours faits · ${s.missed} manqué${s.missed > 1 ? 's' : ''} · `, `${done}/${total} days done · ${s.missed} missed · `)}${icon('flame')} ${L(`série de ${s.current}`, `streak of ${s.current}`)}</p>` : ''}
    </div>
  </li>`;
}

function profileCard(ctx, p) {
  const current = p.id === ctx.state.currentProfileId;
  const city = cityById(p.cityId);
  return html`<section class="card admin-profile ${current ? 'is-current' : ''}" data-profile="${p.id}">
    <div class="row admin-profile-head">
      <span class="avatar" aria-hidden="true">${initials(p.name)}</span>
      <div class="grow">
        <div class="row wrap admin-profile-name"><b>${p.name || L('Sans nom', 'Unnamed')}</b>${current ? html`<span class="chip ok">${icon('check')}${L('Profil actuel', 'Current profile')}</span>` : ''}</div>
        <div class="small muted">${city.name} · ${pl(p.challenges.length, 'défi', 'défis', 'challenge', 'challenges')}</div>
      </div>
      <label class="row admin-active" title="${L('Profil actif', 'Active profile')}">
        <span class="small muted">${L('Actif', 'Active')}</span>
        <span class="switch"><input type="checkbox" data-active aria-label="${L(`Profil ${p.name || 'sans nom'} actif`, `Profile ${p.name || 'unnamed'} active`)}" ${p.active !== false ? raw('checked') : ''}><span></span></span>
      </label>
    </div>
    ${p.challenges.length
      ? html`<ul class="list admin-challenges">${p.challenges.map((c) => challengeRow(ctx, p, c))}</ul>`
      : html`<p class="faint small admin-note">${L('Aucun défi pour ce profil.', 'No challenges for this profile.')}</p>`}
    <div class="admin-actions">
      <button type="button" class="btn sm" data-assign>${icon('plus')}${L('Assigner un pack', 'Assign a pack')}</button>
      ${current ? '' : html`<button type="button" class="btn sm" data-use>${icon('user')}${L('Utiliser ce profil', 'Use this profile')}</button>`}
      <button type="button" class="btn danger-outline sm" data-remove>${icon('trash')}${L('Supprimer', 'Delete')}</button>
    </div>
  </section>`;
}

function profilesTab(ctx) {
  const { profiles } = ctx.state;
  return {
    html: shell('profils', html`
      <div class="row between wrap admin-card-head">
        <p class="muted small admin-note grow">${L(`${plural(profiles.length, 'profil')} sur cet appareil. Chaque profil a ses défis et sa progression.`, `${pluralEn(profiles.length, 'profile')} on this device. Each profile has its own challenges and progress.`)}</p>
        <button type="button" class="btn primary sm" data-add-profile>${icon('plus')}${L('Ajouter un profil', 'Add a profile')}</button>
      </div>
      ${profiles.length ? profiles.map((p) => profileCard(ctx, p)) : html`<div class="card empty">${icon('users')}<p>${L('Aucun profil.', 'No profiles.')}</p></div>`}`),
    mount(el) {
      const profileOf = (node) => ctx.store.get().profiles.find((p) => p.id === node.closest('[data-profile]')?.dataset.profile);

      el.addEventListener('click', async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.matches('[data-add-profile]')) return addProfile(ctx);
        const p = profileOf(b);
        if (!p) return;
        if (b.matches('[data-assign]')) return assignPack(ctx, p);
        if (b.matches('[data-use]')) {
          ctx.store.update((d) => { d.currentProfileId = p.id; });
          toast(L(`Profil actuel : ${p.name || 'Sans nom'}.`, `Current profile: ${p.name || 'Unnamed'}.`));
          return rerender(ctx);
        }
        if (b.matches('[data-remove]')) {
          const isCurrent = p.id === ctx.store.get().currentProfileId;
          const ok = await confirmDialog(L(`Supprimer « ${p.name || 'Sans nom'} » ?`, `Delete “${p.name || 'Unnamed'}”?`),
            L(`Ses défis, sa progression et ses notes seront effacés de cet appareil.${isCurrent ? ' C’est le profil actuel : tu devras en choisir un autre.' : ''}`,
              `Its challenges, progress and notes will be erased from this device.${isCurrent ? ' This is the current profile: you will need to choose another one.' : ''}`),
            { ok: L('Supprimer', 'Delete'), danger: true });
          if (!ok) return;
          ctx.store.update((d) => {
            d.profiles = d.profiles.filter((x) => x.id !== p.id);
            if (d.currentProfileId === p.id) d.currentProfileId = null;
          });
          toast(L('Profil supprimé.', 'Profile deleted.'));
          return rerender(ctx);
        }
      });

      el.addEventListener('change', async (e) => {
        const t = e.target;
        const p = profileOf(t);
        if (!p) return;
        if (t.matches('[data-active]')) {
          ctx.store.update((d) => { const x = d.profiles.find((y) => y.id === p.id); if (x) x.active = t.checked; });
          toast(t.checked ? L('Profil activé.', 'Profile activated.') : L('Profil désactivé.', 'Profile deactivated.'));
          return;
        }
        const chId = t.closest('[data-challenge]')?.dataset.challenge;
        if (!chId) return;
        const setCh = (fn) => ctx.store.update((d) => {
          const c = d.profiles.find((y) => y.id === p.id)?.challenges.find((y) => y.id === chId);
          if (c) fn(c, d.profiles.find((y) => y.id === p.id));
        });
        if (t.matches('[data-start]')) {
          const old = t.dataset.old;
          if (!isIsoDate(t.value)) { t.value = old; toast(L('Date invalide.', 'Invalid date.')); return; }
          if (t.value === old) return;
          const ok = await confirmDialog(L('Changer la date de début ?', 'Change the start date?'),
            L(`Le défi commencera ${frDate(t.value, { year: true })}. Tous les jours seront décalés d’autant ; les jours déjà faits restent faits.`,
              `The challenge will start on ${frDate(t.value, { year: true })}. Every day will shift by the same amount; days already done stay done.`),
            { ok: L('Décaler le défi', 'Shift the challenge') });
          if (!ok) { t.value = old; return; }
          setCh((c) => { c.startDate = t.value; });
          toast(L('Date de début modifiée.', 'Start date changed.'));
          return rerender(ctx);
        }
        if (t.matches('[data-status]')) {
          setCh((c, prof) => {
            c.status = t.value;
            if (t.value === 'active' && !prof.challenges.some((y) => y.id === prof.activeChallengeId && y.status === 'active')) prof.activeChallengeId = c.id;
          });
          toast(L(`Défi : ${STATUS_LABELS()[t.value] || t.value}.`, `Challenge: ${STATUS_LABELS()[t.value] || t.value}.`));
          return rerender(ctx);
        }
      });
    },
  };
}

async function addProfile(ctx) {
  const body = html`
    <label class="field"><span>${L('Prénom ou nom', 'First name or name')}</span><input class="input" name="pname" maxlength="40" autocomplete="off" placeholder="${L('Ex. Léa', 'E.g. Sarah')}"></label>
    <label class="field"><span>${L('Ville (horaires de Chabbat)', 'City (Shabbat times)')}</span>
      <select class="input" name="pcity">${CITIES.map((c) => html`<option value="${c.id}">${c.name} · ${c.country}</option>`)}</select></label>
    <p class="hint">${L('Le profil est ajouté sans changer le profil actuel.', 'The profile is added without changing the current profile.')}</p>`;
  const res = await formDialog({
    title: L('Ajouter un profil', 'Add a profile'), body, okLabel: L('Ajouter', 'Add'),
    read: (d) => ({ name: d.querySelector('[name="pname"]').value, cityId: Number(d.querySelector('[name="pcity"]').value) }),
  });
  if (!res) return;
  const city = cityById(res.cityId);
  const p = newProfile({ name: res.name, cityId: city.id, timezone: city.tz });
  ctx.store.update((d) => { d.profiles.push(p); });
  toast(L(`Profil « ${p.name || 'Sans nom'} » ajouté.`, `Profile “${p.name || 'Unnamed'}” added.`));
  rerender(ctx);
}

async function assignPack(ctx, profile) {
  if (!ctx.packs.length) { toast(L('Aucun pack disponible.', 'No packs available.')); return; }
  const body = html`
    <p class="muted small">${L(`Pour ${profile.name || 'ce profil'}. Le nouveau défi devient celui qui s’affiche.`, `For ${profile.name || 'this profile'}. The new challenge becomes the one shown.`)}</p>
    <label class="field"><span>${L('Pack', 'Pack')}</span>
      <select class="input" name="apack">${ctx.packs.map((p) => html`<option value="${p.id}">${p.name}${p.builtin ? '' : L(' (personnel)', ' (personal)')} · ${L(`${p.duration_days} j`, `${p.duration_days} d`)}</option>`)}</select></label>
    <label class="field"><span>${L('Date de début', 'Start date')}</span><input class="input" type="date" name="astart" value="${ctx.today}"></label>`;
  const res = await formDialog({
    title: L('Assigner un pack', 'Assign a pack'), body, okLabel: L('Assigner', 'Assign'),
    read: (d) => ({ packId: d.querySelector('[name="apack"]').value, start: d.querySelector('[name="astart"]').value }),
  });
  if (!res) return;
  if (!isIsoDate(res.start)) { toast(L('Date de début invalide.', 'Invalid start date.')); return; }
  if (!packById(ctx.packs, res.packId)) { toast(L('Pack introuvable.', 'Pack not found.')); return; }
  const ch = newChallenge(res.packId, res.start);
  ctx.store.update((d) => {
    const p = d.profiles.find((x) => x.id === profile.id);
    if (!p) return;
    p.challenges.push(ch);
    p.activeChallengeId = ch.id;
  });
  toast(L('Pack assigné.', 'Pack assigned.'));
  rerender(ctx);
}

// ---------- Onglet Rappels ----------

function remindersTab(ctx) {
  const { profile, challenge, pack, timeline } = ctx;
  const intro = html`<section class="card admin-explain">
    <p>${L('Les rappels ne passent par aucun serveur : ils sont inscrits dans le fichier calendrier (.ics) créé depuis l’écran Profil, et c’est ton téléphone qui les affiche.', 'Reminders never go through a server: they are written into the calendar file (.ics) created from the Profile screen, and your phone displays them.')}</p>
    <p class="muted small">${L('Voici ce que ce fichier fera afficher pendant les 7 prochains jours, pour le profil actuel.', 'Here is what this file will display over the next 7 days, for the current profile.')}</p>
    <a class="btn sm" href="#/profil">${icon('bell')}${L('Régler les rappels dans Profil', 'Set reminders in Profile')}</a>
  </section>`;
  if (!profile || !challenge || !pack) {
    return shell('rappels', html`${intro}<div class="card empty">${icon('bell')}<p>${L('Aucun défi en cours pour le profil actuel : aucun rappel n’est prévu.', 'No active challenge for the current profile: no reminders are scheduled.')}</p></div>`);
  }
  const slots = Object.entries(profile.reminderSlots || {}).filter(([, on]) => on).map(([s]) => s).sort();
  const plan = reminderPlan(timeline, { pack, slots, cal: ctx.cal, today: ctx.today, days: 7 });
  const log = plan.map((d) => html`<li class="admin-log-day">
    <div class="row between wrap"><h3 class="admin-log-date">${frDate(d.date)}${d.date === ctx.today ? html` <span class="chip gold">${L('Aujourd’hui', 'Today')}</span>` : ''}</h3>
      ${d.rest ? html`<span class="chip rest">${icon('candle')}${d.rest.label}</span>` : html`<span class="chip brand">${L(`Jour ${d.day}/${pack.duration_days}`, `Day ${d.day}/${pack.duration_days}`)}</span>`}</div>
    ${d.rest
      ? html`<p class="small muted admin-note">${L('Chabbat / fête : aucun rappel.', 'Shabbat / holiday: no reminders.')}</p>`
      : html`<ul class="admin-log">${d.items.map((it) => html`<li><time>${hm(it.time)}</time><span>${it.text}</span></li>`)}</ul>`}
  </li>`);
  return shell('rappels', html`${intro}
    <div class="row wrap admin-meta admin-rem-meta">
      <span class="chip brand">${pack.name}</span>
      <span class="chip">${icon('clock')}${hm('08:00')} ${slots.length ? `+ ${slots.map((s) => hm(s)).join(', ')}` : L('(aucun autre créneau)', '(no other time slot)')}</span>
      ${pack.observes_shabbat ? html`<span class="chip rest">${icon('candle')}${L('Sans rappel pendant Chabbat', 'No reminders during Shabbat')}</span>` : ''}
    </div>
    <h2 class="section-title">${L('Ce qui sera envoyé', 'What will be sent')}</h2>
    ${plan.length ? html`<ol class="card admin-log-list">${log}</ol>` : html`<div class="card empty">${icon('bell')}<p>${L('Le défi est terminé : plus aucun rappel à venir.', 'The challenge is over: no more reminders to come.')}</p></div>`}`);
}
