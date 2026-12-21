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
import { makePack, parsePackJson, normalizeDay, packCompleteness, packById, PACK_DEFAULTS, ACCENTS, DEFAULT_REMINDERS, wordCount } from '../core/packs.js';
import { PROMPT_FIELDS, buildPrompt } from '../core/prompt.js';
import { newProfile, newChallenge } from '../core/store.js';
import { stats, STATUS } from '../core/challenge.js';
import { reminderPlan } from '../core/ics.js';
import { frDate, isIsoDate } from '../core/dates.js';
import { CITIES, cityById } from '../core/jewish.js';

// ---------- Constantes ----------

const TABS = [
  { id: 'packs', label: 'Packs' },
  { id: 'profils', label: 'Profils' },
  { id: 'rappels', label: 'Rappels' },
];

// Seules couleurs littérales : les pastilles d'accent (aperçu de la couleur du pack).
const ACCENT_INFO = {
  indigo: { label: 'Indigo', hex: '#2f3a8f' },
  olive: { label: 'Olive', hex: '#5b6b2e' },
  terracotta: { label: 'Terracotta', hex: '#a2452c' },
  teal: { label: 'Sarcelle', hex: '#1f6f6b' },
  plum: { label: 'Prune', hex: '#6d2f6a' },
  slate: { label: 'Ardoise', hex: '#374151' },
};

const LANGS = [['fr', 'Français'], ['en', 'Anglais'], ['he', 'Hébreu'], ['es', 'Espagnol']];
const REMINDER_SLOTS = ['08:00', '09:00', '11:00', '13:00', '16:00', '19:00', '20:00'];
const STATUS_LABELS = { active: 'En cours', paused: 'En pause', cancelled: 'Annulé' };
const PROMPT_KEY = 'cinq-minutes:admin:prompt';

const enc = encodeURIComponent;
const packPath = (id, rest = '') => `/admin/pack/${enc(id)}${rest}`;
const packHref = (id, rest = '') => `#${packPath(id, rest)}`;
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const accentHex = (a) => (ACCENT_INFO[a] || ACCENT_INFO.indigo).hex;
const langLabel = (code) => LANGS.find(([c]) => c === code)?.[1] || code || 'Français';
const hm = (t) => { const [h, m] = String(t).split(':'); return `${Number(h)} h${m && m !== '00' ? ` ${m}` : ''}`; };
const plural = (n, word, many = `${word}s`) => `${n} ${n > 1 ? many : word}`;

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
      { label: 'Annuler', value: null, cls: 'ghost' },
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
    if (!pack) return missing('Ce pack est introuvable', 'Il a peut-être été supprimé, ou le lien est incomplet.');
    if (!c) return packView(ctx, pack);
    if (c === 'reglages') return pack.builtin ? packView(ctx, pack) : packFormView(ctx, pack);
    if (c === 'jour') {
      const n = Number(d);
      if (!Number.isInteger(n) || n < 1 || n > pack.duration_days) {
        return missing('Ce jour n’existe pas', `Le pack « ${pack.name} » compte ${pack.duration_days} jours.`, packHref(pack.id), 'Retour au pack');
      }
      return pack.builtin ? dayReadView(ctx, pack, n) : dayEditView(ctx, pack, n);
    }
  }
  return missing('Page introuvable', 'Cette page de l’administration n’existe pas.');
}

// ---------- Cadres communs ----------

function shell(active, body) {
  return html`<div class="admin">
    <a class="btn ghost sm admin-back" href="#/profil">${icon('left')}Profil</a>
    <h1 class="page-title">Administration</h1>
    <p class="lead">Packs de contenu, profils de cet appareil et rappels.</p>
    <nav class="tabs" aria-label="Sections de l’administration">
      ${TABS.map((t) => html`<a href="#/admin/${t.id}" ${t.id === active ? raw('aria-current="page"') : ''}>${t.label}</a>`)}
    </nav>
    ${body}</div>`;
}

function subShell(backHref, backLabel, body) {
  return html`<div class="admin">
    <a class="btn ghost sm admin-back" href="${backHref}">${icon('left')}${backLabel}</a>
    ${body}</div>`;
}

function missing(title, text, href = '#/admin/packs', label = 'Retour aux packs') {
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
    ? html`<span class="chip">${icon('lock')}Intégré</span>`
    : html`<span class="chip brand">${icon('edit')}Personnel</span>`;
}

// ---------- Onglet Packs ----------

function packCard(p) {
  const { count } = packCompleteness(p);
  const filled = Math.min(count, p.duration_days);
  return html`<a class="pack-card admin-pack" href="${packHref(p.id)}">
    <div class="admin-pack-top">${accentDot(p.accent)}<h3 class="grow">${p.name}</h3>${kindChip(p)}</div>
    ${p.description ? html`<p class="muted small admin-desc">${p.description}</p>` : ''}
    <div class="row wrap admin-meta">
      <span class="chip ${filled >= p.duration_days ? 'ok' : ''}">${filled}/${p.duration_days} jours écrits</span>
      ${p.observes_shabbat ? html`<span class="chip rest">${icon('candle')}Chabbat</span>` : ''}
    </div>
    ${progressBar(filled, p.duration_days, `${filled} jours écrits sur ${p.duration_days}`)}
  </a>`;
}

function packsTab(ctx) {
  const custom = ctx.packs.filter((p) => !p.builtin);
  const builtin = ctx.packs.filter((p) => p.builtin);
  return shell('packs', html`
    <section class="card admin-create">
      <h2>Nouveau pack</h2>
      <p class="muted small">Un pack vide, à remplir jour par jour, par import d’un fichier JSON, ou avec l’aide d’une IA.</p>
      <div class="admin-actions">
        <a class="btn primary" href="#/admin/nouveau-pack">${icon('plus')}Créer un nouveau pack</a>
        <a class="btn" href="#/admin/prompt">${icon('wand')}Préparer un prompt IA</a>
      </div>
    </section>
    <h2 class="section-title">Mes packs · ${custom.length}</h2>
    ${custom.length
      ? html`<div class="admin-grid">${custom.map(packCard)}</div>`
      : html`<p class="faint small admin-note">Aucun pack personnel pour l’instant. Crée-en un, ou duplique un pack intégré pour l’adapter.</p>`}
    <h2 class="section-title">Packs intégrés · ${builtin.length}</h2>
    ${builtin.length
      ? html`<div class="admin-grid">${builtin.map(packCard)}</div>`
      : html`<p class="faint small admin-note">Les packs intégrés n’ont pas pu être chargés.</p>`}
  `);
}

// ---------- Formulaire de pack (création / réglages) ----------

function packFormFields(p) {
  const v = { ...PACK_DEFAULTS, ...(p || {}) };
  const langs = LANGS.some(([c]) => c === v.language) ? LANGS : [...LANGS, [v.language, v.language]];
  const rm = v.reminder_messages || {};
  return html`
    <label class="field"><span>Nom du pack</span>
      <input class="input" name="name" required maxlength="80" value="${p ? v.name : ''}" placeholder="Ex. Pirkei Avot, Ophtalmologie pour l’internat"></label>
    <label class="field"><span>Description</span>
      <textarea class="input admin-short" name="description" maxlength="300" placeholder="Une phrase pour dire à quoi sert ce pack.">${v.description}</textarea></label>
    <div class="admin-two">
      <label class="field"><span>Durée (jours)</span>
        <input class="input" name="duration_days" type="number" inputmode="numeric" min="1" max="365" required value="${v.duration_days}"></label>
      <label class="field"><span>Langue</span>
        <select class="input" name="language">${langs.map(([c, l]) => html`<option value="${c}" ${c === v.language ? raw('selected') : ''}>${l}</option>`)}</select></label>
    </div>
    <h3 class="admin-sub">Titres des sections</h3>
    <label class="field"><span>Section finale</span>
      <input class="input" name="takeaway_label" maxlength="40" value="${v.takeaway_label}" placeholder="Ex. Halakha pratique, Perle clinique, À retenir"></label>
    <div class="admin-two">
      <label class="field"><span>Question</span>
        <input class="input" name="question_label" maxlength="40" value="${v.question_label}" placeholder="Question de réflexion"></label>
      <label class="field"><span>Action</span>
        <input class="input" name="action_label" maxlength="40" value="${v.action_label}" placeholder="Action du jour"></label>
    </div>
    <label class="admin-switch">
      <span class="grow"><b>Respecter Chabbat et les fêtes</b><span class="hint">Pas de contenu ni de rappel pendant Chabbat et les fêtes</span></span>
      <span class="switch"><input type="checkbox" name="observes_shabbat" ${v.observes_shabbat ? raw('checked') : ''}><span></span></span>
    </label>
    <fieldset class="admin-fieldset">
      <legend>Couleur du pack</legend>
      <div class="swatches">
        ${ACCENTS.map((a) => html`<label class="swatch" title="${ACCENT_INFO[a]?.label || a}">
          <input type="radio" name="accent" value="${a}" ${a === (v.accent || 'indigo') ? raw('checked') : ''}>
          <i style="--sw:${accentHex(a)}"></i><span class="sr-only">${ACCENT_INFO[a]?.label || a}</span></label>`)}
      </div>
    </fieldset>
    <details class="admin-details">
      <summary>Messages des rappels (facultatif)</summary>
      <p class="hint">Laisse vide pour garder le message par défaut, affiché en gris.</p>
      ${REMINDER_SLOTS.map((s) => html`<label class="field"><span>${hm(s)}</span>
        <input class="input" name="rm-${s}" maxlength="160" value="${rm[s] || ''}" placeholder="${DEFAULT_REMINDERS[s]}"></label>`)}
    </details>`;
}

function readPackForm(form) {
  const fd = new FormData(form);
  const rm = {};
  for (const s of REMINDER_SLOTS) { const t = String(fd.get(`rm-${s}`) || '').trim(); if (t) rm[s] = t; }
  return cleanMeta({
    name: fd.get('name'), description: fd.get('description'), duration_days: fd.get('duration_days'),
    language: fd.get('language'), takeaway_label: fd.get('takeaway_label') || PACK_DEFAULTS.takeaway_label,
    question_label: fd.get('question_label') || PACK_DEFAULTS.question_label,
    action_label: fd.get('action_label') || PACK_DEFAULTS.action_label,
    observes_shabbat: fd.get('observes_shabbat') === 'on', accent: fd.get('accent') || 'indigo',
    reminder_messages: rm,
  });
}

function packFormView(ctx, pack) {
  const editing = !!pack;
  const back = editing ? packHref(pack.id) : '#/admin/packs';
  const body = html`
    <h1 class="page-title">${editing ? 'Réglages du pack' : 'Créer un nouveau pack'}</h1>
    <p class="lead">${editing
      ? 'Le nom, la durée et les titres des sections. Le contenu des jours se modifie depuis la fiche du pack.'
      : 'Commence par les réglages ; ensuite, tu rempliras les jours à la main, en important un JSON, ou en générant un prompt pour ton IA.'}</p>
    <form class="card" data-pack-form novalidate>
      ${packFormFields(pack)}
      <div class="admin-actions admin-form-end">
        <button class="btn primary" type="submit">${icon('check')}${editing ? 'Enregistrer' : 'Créer le pack'}</button>
        <a class="btn ghost" href="${back}">Annuler</a>
      </div>
    </form>`;
  return {
    html: subShell(back, editing ? 'Fiche du pack' : 'Packs', body),
    mount(el) {
      const form = el.querySelector('[data-pack-form]');
      form.addEventListener('change', (e) => {
        if (e.target.name === 'accent') document.documentElement.dataset.accent = e.target.value; // aperçu
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const meta = readPackForm(form);
        if (!meta.name) { toast('Donne un nom au pack.'); form.elements.name.focus(); return; }
        if (!meta.duration_days) { toast('La durée doit être un nombre de jours, de 1 à 365.'); form.elements.duration_days.focus(); return; }
        if (!editing) {
          const created = makePack(meta, []);
          ctx.store.update((d) => { d.customPacks.push(created); });
          toast('Pack créé. Il reste à le remplir.');
          ctx.navigate(packPath(created.id));
          return;
        }
        const beyond = (pack.days || []).filter((x) => x.day_number > meta.duration_days);
        if (beyond.length) {
          const ok = await confirmDialog('Réduire la durée ?',
            `${plural(beyond.length, 'jour déjà écrit dépasse', 'jours déjà écrits dépassent')} la nouvelle durée de ${meta.duration_days} jours et ${beyond.length > 1 ? 'seront supprimés' : 'sera supprimé'}.`,
            { ok: 'Réduire et supprimer', danger: true });
          if (!ok) return;
        }
        ctx.store.update((d) => {
          const p = d.customPacks.find((x) => x.id === pack.id);
          if (!p) return;
          Object.assign(p, meta);
          p.days = (p.days || []).filter((x) => x.day_number <= meta.duration_days);
        });
        toast('Réglages enregistrés.');
        ctx.navigate(packPath(pack.id));
      });
    },
  };
}

// ---------- Fiche d'un pack ----------

function settingsSummary(pack) {
  const rmCount = Object.keys(pack.reminder_messages || {}).length;
  return html`<dl class="admin-dl">
    <div><dt>Durée</dt><dd>${pack.duration_days} jours</dd></div>
    <div><dt>Langue</dt><dd>${langLabel(pack.language)}</dd></div>
    <div><dt>Chabbat et fêtes</dt><dd>${pack.observes_shabbat ? 'Respectés (pas de contenu ni de rappel)' : 'Non pris en compte'}</dd></div>
    <div><dt>Couleur</dt><dd>${accentDot(pack.accent)} ${ACCENT_INFO[pack.accent]?.label || 'Indigo'}</dd></div>
    <div><dt>Sections</dt><dd>${pack.question_label} · ${pack.action_label} · ${pack.takeaway_label}</dd></div>
    <div><dt>Rappels</dt><dd>${rmCount ? `${plural(rmCount, 'message personnalisé', 'messages personnalisés')}` : 'Messages par défaut'}</dd></div>
  </dl>`;
}

function importPanel(pack, open) {
  return html`<section class="card admin-import" id="import" data-import-panel ${open ? '' : raw('hidden')} aria-labelledby="import-title">
    <h2 id="import-title">Importer un JSON</h2>
    <p class="muted small">Colle le JSON obtenu de ton IA, ou choisis un fichier <code>.json</code>. Rien n’est modifié avant d’avoir cliqué sur « Importer ».</p>
    <label class="field"><span>JSON à importer</span>
      <textarea class="input code-input" data-json rows="8" spellcheck="false" autocomplete="off" placeholder='{ "days": [ { "day_number": 1, "title": "…", "main_text": "…" } ] }'></textarea></label>
    <label class="field"><span>Ou un fichier</span>
      <input class="input" type="file" accept=".json,application/json,text/plain" data-file></label>
    <fieldset class="admin-fieldset">
      <legend>Que faire des jours déjà écrits ?</legend>
      <label class="choice"><input type="radio" name="import-mode" value="merge" checked>
        <span><b>Ajouter / remplacer les jours importés</b><span class="small muted admin-block">Les autres jours restent tels quels.</span></span></label>
      <label class="choice"><input type="radio" name="import-mode" value="replace">
        <span><b>Tout remplacer</b><span class="small muted admin-block">Tous les jours actuels sont effacés, puis remplacés.</span></span></label>
    </fieldset>
    <div data-preview aria-live="polite"></div>
    <div class="admin-actions">
      <button type="button" class="btn primary" data-do-import disabled>${icon('upload')}Importer</button>
      <button type="button" class="btn ghost" data-close-import>Fermer</button>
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
    ? `À écrire : ${miss.slice(0, 12).map((n) => `jour ${n}`).join(', ')}${miss.length > 12 ? ` et ${miss.length - 12} autres` : ''}.`
    : 'Tous les jours sont écrits.';

  const days = [];
  for (let n = 1; n <= pack.duration_days; n++) {
    const d = byNum.get(n);
    const words = d ? wordCount(d.main_text) : 0;
    days.push(html`<li><a class="admin-day" href="${packHref(pack.id, `/jour/${n}`)}">
      <span class="day-num ${d ? 'on' : ''}">${n}</span>
      <span class="grow admin-day-main">
        <span class="admin-day-title ${d?.title ? '' : 'faint'}">${d?.title || 'À écrire'}</span>
        <span class="row wrap admin-day-meta">
          ${d?.category ? html`<span class="chip ${catClass(d.category)}">${d.category}</span>` : ''}
          ${d ? html`<span class="tiny faint">${plural(words, 'mot')}</span>` : ''}
        </span>
      </span>
      <span class="admin-day-go" aria-hidden="true">${pack.builtin ? icon('book') : icon('edit')}</span>
      <span class="sr-only">${pack.builtin ? 'Lire' : 'Modifier'} le jour ${n}</span>
    </a></li>`);
  }

  const body = html`
    <header class="admin-pack-head">
      <div class="admin-pack-top">${accentDot(pack.accent)}<h1 class="page-title grow">${pack.name}</h1></div>
      <div class="row wrap admin-meta">${kindChip(pack)}${pack.observes_shabbat ? html`<span class="chip rest">${icon('candle')}Chabbat</span>` : ''}
        ${users.length ? html`<span class="chip gold">${icon('users')}Utilisé par ${plural(users.length, 'profil')}</span>` : ''}</div>
      ${pack.description ? html`<p class="lead">${pack.description}</p>` : ''}
    </header>

    ${pack.builtin ? html`<div class="banner info">${icon('lock')}<div><b>Pack intégré, en lecture seule.</b> Pour l’adapter, duplique-le : la copie t’appartient et se modifie librement.</div></div>` : ''}

    <section class="card">
      <div class="row between wrap admin-card-head"><h2 class="admin-h2">Réglages</h2>
        ${pack.builtin
          ? html`<button type="button" class="btn primary sm" data-duplicate>${icon('copy')}Dupliquer pour modifier</button>`
          : html`<a class="btn sm" href="${packHref(pack.id, '/reglages')}">${icon('settings')}Modifier les réglages</a>`}
      </div>
      ${settingsSummary(pack)}
    </section>

    <section class="card">
      <div class="row between admin-card-head"><h2 class="admin-h2">Contenu</h2><span class="chip ${filled >= pack.duration_days ? 'ok' : ''}">${filled}/${pack.duration_days} jours</span></div>
      ${progressBar(filled, pack.duration_days, `${filled} jours écrits sur ${pack.duration_days}`)}
      <p class="small muted admin-note">${missingText}</p>
      <div class="admin-actions">
        ${pack.builtin ? '' : html`<button type="button" class="btn primary" data-open-import>${icon('upload')}Importer un JSON</button>`}
        <a class="btn" href="#/admin/prompt?pack=${enc(pack.id)}">${icon('wand')}Générer le prompt</a>
        <button type="button" class="btn" data-export>${icon('download')}Exporter le JSON</button>
      </div>
    </section>

    ${pack.builtin ? '' : importPanel(pack, openImport)}

    <h2 class="section-title">Les ${pack.duration_days} jours</h2>
    <div class="card admin-days-card"><ul class="list admin-days">${days}</ul></div>

    ${pack.builtin ? '' : html`<section class="admin-danger">
      <button type="button" class="btn danger-outline" data-delete>${icon('trash')}Supprimer le pack</button>
    </section>`}`;

  return {
    html: subShell('#/admin/packs', 'Packs', body),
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
  toast('Fichier JSON téléchargé.');
}

function duplicatePack(ctx, pack) {
  const meta = packMeta(pack);
  delete meta.id;
  meta.name = `${pack.name} (copie)`;
  const copy = makePack(meta, structuredClone(pack.days || []));
  ctx.store.update((d) => { d.customPacks.push(copy); });
  toast('Copie créée. Tu peux maintenant la modifier.');
  ctx.navigate(packPath(copy.id));
}

async function deletePack(ctx, pack) {
  const users = packUsers(ctx.state, pack.id);
  if (users.length) {
    const names = users.map((p) => p.name || 'Sans nom');
    const go = await dialog({
      title: 'Ce pack est en cours d’utilisation',
      body: html`<p class="muted">Un défi en cours ou en pause l’utilise (${[...new Set(names)].join(', ')}). Pour le supprimer, annule d’abord ce défi dans l’onglet « Profils ».</p>`,
      actions: [{ label: 'Fermer', value: false, cls: 'ghost' }, { label: 'Voir les profils', value: true, cls: 'primary' }],
    });
    if (go) ctx.navigate('/admin/profils');
    return;
  }
  const ok = await confirmDialog('Supprimer ce pack ?',
    `« ${pack.name} » et ses ${plural((pack.days || []).length, 'jour écrit', 'jours écrits')} seront effacés de cet appareil. Pense à exporter le JSON si tu veux le garder.`,
    { ok: 'Supprimer définitivement', danger: true });
  if (!ok) return;
  ctx.store.update((d) => { d.customPacks = d.customPacks.filter((p) => p.id !== pack.id); });
  toast('Pack supprimé.');
  ctx.navigate('/admin/packs');
}

// ---------- Import JSON ----------

const META_LABELS = {
  name: 'nom', description: 'description', duration_days: 'durée', language: 'langue',
  takeaway_label: 'titre de la section finale', question_label: 'titre de la question', action_label: 'titre de l’action',
  observes_shabbat: 'Chabbat', accent: 'couleur', reminder_messages: 'messages des rappels',
};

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
      parts.push(html`<div class="errors" role="alert"><b>${plural(result.errors.length, 'problème bloque', 'problèmes bloquent')} l’import :</b>
        <ul>${result.errors.slice(0, 30).map((x) => html`<li>${x}</li>`)}${result.errors.length > 30 ? html`<li>… et ${result.errors.length - 30} autres.</li>` : ''}</ul></div>`);
    } else if (!result.days.length) {
      parts.push(html`<div class="errors" role="alert">Le JSON ne contient aucun jour.</div>`);
    } else {
      const summary = mode() === 'replace'
        ? `${plural(result.days.length, 'jour sera importé', 'jours seront importés')} (jours ${Math.min(...nums)} à ${maxDay}) ; les ${plural(existing.size, 'jour actuel', 'jours actuels')} seront effacés.`
        : `${plural(result.days.length, 'jour sera importé', 'jours seront importés')} (jours ${Math.min(...nums)} à ${maxDay})${replaced ? `, dont ${replaced} qui ${replaced > 1 ? 'remplacent des jours existants' : 'remplace un jour existant'}` : ''}.`;
      parts.push(html`<div class="banner ok">${icon('check')}<div>${summary}</div></div>`);
      if (maxDay > targetDuration) parts.push(html`<p class="small muted">La durée du pack passera à ${maxDay} jours pour accueillir tous les jours importés.</p>`);
    }
    if (result.warnings.length) {
      parts.push(html`<details class="admin-details admin-warnings"><summary>${plural(result.warnings.length, 'remarque', 'remarques')} (sans gravité)</summary>
        <ul>${result.warnings.slice(0, 40).map((x) => html`<li>${x}</li>`)}</ul></details>`);
    }
    if (metaKeys.length && !result.errors.length) {
      const checked = !(pack.days || []).length;
      parts.push(html`<label class="admin-switch admin-meta-apply">
        <span class="grow"><b>Appliquer aussi les réglages du JSON</b>
          <span class="hint">${metaKeys.map((k) => META_LABELS[k] || k).join(', ')}${meta.name ? ` — nom : « ${meta.name} »` : ''}</span></span>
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
    if (f.size > 5 * 1024 * 1024) { toast('Fichier trop lourd (5 Mo au plus).'); file.value = ''; return; }
    try { ta.value = await f.text(); update(); } catch { toast('Impossible de lire ce fichier.'); }
  });

  btn.addEventListener('click', async () => {
    update();
    if (!result || result.errors.length || !result.days.length) return;
    const m = mode();
    const applyMeta = !!panel.querySelector('[data-apply-meta]')?.checked;
    if (m === 'replace' && (pack.days || []).length) {
      const ok = await confirmDialog('Tout remplacer ?', `Les ${plural(pack.days.length, 'jour actuel', 'jours actuels')} de « ${pack.name} » seront effacés et remplacés par les ${result.days.length} jours importés.`, { ok: 'Tout remplacer', danger: true });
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
    toast(`${plural(incoming.length, 'jour importé', 'jours importés')}.`);
    ctx.navigate(packPath(pack.id));
  });
}

// ---------- Jour : édition (pack personnel) ----------

function dayEditView(ctx, pack, n) {
  const day = (pack.days || []).find((d) => d.day_number === n) || null;
  const v = day || normalizeDay({}, n);
  const cats = [...new Set((pack.days || []).map((d) => d.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const total = pack.duration_days;
  const words = wordCount(v.main_text);
  const body = html`
    <div class="row between wrap admin-day-head">
      <div><p class="small faint admin-kicker">${pack.name}</p><h1 class="page-title">Jour ${n} <span class="faint">/ ${total}</span></h1></div>
      <div class="row admin-pager">
        ${n > 1 ? html`<a class="btn sm" href="${packHref(pack.id, `/jour/${n - 1}`)}" data-guard aria-label="Jour précédent">${icon('left')}${n - 1}</a>` : ''}
        ${n < total ? html`<a class="btn sm" href="${packHref(pack.id, `/jour/${n + 1}`)}" data-guard aria-label="Jour suivant">${n + 1}${icon('right')}</a>` : ''}
      </div>
    </div>
    ${day ? '' : html`<div class="banner info">${icon('edit')}<div>Ce jour n’est pas encore écrit.</div></div>`}
    <form class="card" data-day-form novalidate>
      <label class="field"><span>Titre</span>
        <input class="input" name="title" required maxlength="120" value="${v.title}" placeholder="Titre court et fort"></label>
      <div class="admin-two">
        <label class="field"><span>Catégorie</span>
          <input class="input" name="category" maxlength="60" list="admin-cats" value="${v.category}" placeholder="Ex. Sémiologie" autocomplete="off">
          <datalist id="admin-cats">${cats.map((c) => html`<option value="${c}"></option>`)}</datalist></label>
        <label class="field"><span>Source</span>
          <input class="input" name="source_inspiration" maxlength="200" value="${v.source_inspiration}" placeholder="Référence précise"></label>
      </div>
      <label class="field"><span>Texte principal</span>
        <textarea class="input admin-main" name="main_text" rows="14" placeholder="Paragraphes séparés par une ligne vide. **Une phrase clé** en gras si besoin.">${v.main_text}</textarea>
        <span class="hint admin-wc" data-wc aria-live="polite">${plural(words, 'mot')} · conseillé : 450 à 650</span></label>
      <label class="field"><span>${pack.question_label}</span>
        <textarea class="input admin-short" name="reflection_question" rows="3">${v.reflection_question}</textarea></label>
      <label class="field"><span>${pack.action_label}</span>
        <textarea class="input admin-short" name="mini_action" rows="3">${v.mini_action}</textarea></label>
      <label class="field"><span>${pack.takeaway_label}</span>
        <textarea class="input" name="practical_takeaway" rows="5">${v.practical_takeaway}</textarea></label>
      <label class="field"><span>Image (adresse, facultatif)</span>
        <input class="input" name="image_url" type="url" inputmode="url" value="${v.image_url}" placeholder="https://…"></label>
      <div class="admin-actions admin-form-end">
        <button class="btn primary" type="submit" value="back">${icon('check')}Enregistrer</button>
        ${n < total ? html`<button class="btn" type="submit" value="next">Enregistrer et suivant${icon('right')}</button>` : ''}
        <a class="btn ghost" href="${packHref(pack.id)}" data-guard>Annuler</a>
      </div>
    </form>
    ${day ? html`<section class="admin-danger"><button type="button" class="btn danger-outline sm" data-clear>${icon('trash')}Effacer ce jour</button></section>` : ''}`;

  return {
    html: subShell(packHref(pack.id), 'Fiche du pack', body),
    mount(el) {
      const form = el.querySelector('[data-day-form]');
      const wc = el.querySelector('[data-wc]');
      let dirty = false;
      form.addEventListener('input', (e) => {
        dirty = true;
        if (e.target.name === 'main_text') wc.textContent = `${plural(wordCount(e.target.value), 'mot')} · conseillé : 450 à 650`;
      });
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('a[data-guard], a.admin-back');
        if (a && dirty) {
          e.preventDefault();
          const ok = await confirmDialog('Quitter sans enregistrer ?', 'Les modifications de ce jour seront perdues.', { ok: 'Quitter', cancel: 'Rester' });
          if (ok) { dirty = false; location.hash = a.getAttribute('href'); }
          return;
        }
        if (e.target.closest('[data-clear]')) {
          const ok = await confirmDialog(`Effacer le jour ${n} ?`, 'Son contenu sera supprimé ; le jour redeviendra « à écrire ».', { ok: 'Effacer', danger: true });
          if (!ok) return;
          ctx.store.update((d) => {
            const p = d.customPacks.find((x) => x.id === pack.id);
            if (p) p.days = (p.days || []).filter((x) => x.day_number !== n);
          });
          toast(`Jour ${n} effacé.`);
          ctx.navigate(packPath(pack.id));
        }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(form));
        if (!String(data.title || '').trim()) { toast('Le titre est obligatoire.'); form.elements.title.focus(); return; }
        const img = String(data.image_url || '').trim();
        if (img && !/^https?:\/\//.test(img)) { toast('L’adresse de l’image doit commencer par https://'); form.elements.image_url.focus(); return; }
        const next = e.submitter?.value === 'next' && n < total;
        const saved = normalizeDay({ ...data, day_number: n }, n);
        ctx.store.update((d) => {
          const p = d.customPacks.find((x) => x.id === pack.id);
          if (!p) return;
          p.days = [...(p.days || []).filter((x) => x.day_number !== n), saved].sort((a, b) => a.day_number - b.day_number);
        });
        dirty = false;
        toast(`Jour ${n} enregistré.`);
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
    ${n > 1 ? html`<a class="btn sm" href="${packHref(pack.id, `/jour/${n - 1}`)}" aria-label="Jour précédent">${icon('left')}${n - 1}</a>` : ''}
    ${n < total ? html`<a class="btn sm" href="${packHref(pack.id, `/jour/${n + 1}`)}" aria-label="Jour suivant">${n + 1}${icon('right')}</a>` : ''}</div>`;
  const head = html`<div class="row between wrap admin-day-head">
    <div><p class="small faint admin-kicker">${pack.name} · lecture seule</p><h1 class="page-title">Jour ${n} <span class="faint">/ ${total}</span></h1></div>${pager}</div>`;
  if (!day) {
    return subShell(packHref(pack.id), 'Fiche du pack', html`${head}<div class="card empty">${icon('file')}<p>Ce jour n’est pas écrit dans ce pack.</p></div>`);
  }
  const sections = [
    day.reflection_question && html`<section class="block q"><h3>${icon('question')}${pack.question_label}</h3><p>${inline(day.reflection_question)}</p></section>`,
    day.mini_action && html`<section class="block a"><h3>${icon('target')}${pack.action_label}</h3><p>${inline(day.mini_action)}</p></section>`,
    day.practical_takeaway && html`<section class="block t"><h3>${icon('key')}${pack.takeaway_label}</h3><p>${inline(day.practical_takeaway)}</p></section>`,
  ];
  const page = subShell(packHref(pack.id), 'Fiche du pack', html`${head}
    <article class="card lesson">
      <div class="lesson-head">
        <div class="meta">${day.category ? html`<span class="chip ${catClass(day.category)}">${day.category}</span>` : ''}
          <span class="chip">${plural(wordCount(day.main_text), 'mot')}</span></div>
        <h2>${day.title}</h2>
        ${day.source_inspiration ? html`<div class="source">${icon('book')}<span>${day.source_inspiration}</span></div>` : ''}
      </div>
      ${day.image_url && /^https?:\/\//.test(day.image_url) ? html`<figure><img src="${day.image_url}" alt="" loading="lazy" referrerpolicy="no-referrer"></figure>` : ''}
      <div class="prose">${prose(day.main_text)}</div>
      ${sections}
    </article>
    <div class="admin-actions admin-form-end"><button type="button" class="btn" data-duplicate>${icon('copy')}Dupliquer le pack pour modifier</button></div>`);
  return { html: page, mount(el) { el.querySelector('[data-duplicate]')?.addEventListener('click', () => duplicatePack(ctx, pack)); } };
}

// ---------- Constructeur de prompt ----------

function languageName(code) {
  return { fr: 'français', en: 'anglais', he: 'hébreu', es: 'espagnol' }[code] || code || 'français';
}
function languageCode(name) {
  const s = String(name || '').trim().toLowerCase();
  if (/^(fr|fran)/.test(s)) return 'fr';
  if (/^(en|ang)/.test(s)) return 'en';
  if (/^(he|héb|heb|iv)/.test(s)) return 'he';
  if (/^(es|esp)/.test(s)) return 'es';
  return 'fr';
}

function promptDefaults(pack) {
  const v = {};
  for (const f of PROMPT_FIELDS) v[f.key] = f.default != null ? String(f.default) : '';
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
    ? html`<div class="banner miss">${icon('info')}<div>Le pack demandé est introuvable. Le prompt créera un nouveau pack.</div></div>`
    : pack?.builtin
      ? html`<div class="banner info">${icon('lock')}<div>« ${pack.name} » est un pack intégré : le résultat sera importé dans un nouveau pack personnel.</div></div>`
      : target ? html`<div class="banner info">${icon('info')}<div>Pour le pack « ${target.name} » : le JSON obtenu sera importé dans ce pack.</div></div>` : '';

  const body = html`
    <h1 class="page-title">Préparer un prompt IA</h1>
    <p class="lead">Réponds à quelques questions : tu obtiens un prompt qui fait écrire tout le pack par ton IA, au bon format.</p>
    ${intro}
    <ol class="admin-steps card">
      <li><b>Copie le prompt</b> généré ci-dessous.</li>
      <li><b>Colle-le dans ton IA</b> (Claude, ChatGPT…) et laisse-la répondre.</li>
      <li><b>Reviens importer le JSON</b> obtenu dans le pack.</li>
    </ol>
    <form class="card admin-prompt-form" data-prompt-form novalidate>
      <div class="admin-fields">${PROMPT_FIELDS.map(field)}</div>
      <div class="admin-actions admin-form-end">
        <button class="btn primary" type="submit">${icon('sparkle')}Générer le prompt</button>
        <button class="btn ghost" type="button" data-reset>Effacer le formulaire</button>
      </div>
    </form>
    <section class="card admin-output" data-output ${shown ? '' : raw('hidden')} aria-labelledby="prompt-title">
      <div class="row between wrap admin-card-head"><h2 class="admin-h2" id="prompt-title">Ton prompt</h2>
        <button type="button" class="btn primary sm" data-copy>${icon('copy')}Copier le prompt</button></div>
      <pre class="code" data-prompt tabindex="0"></pre>
      <p class="small muted admin-note">Une fois la réponse de l’IA obtenue, copie tout le JSON et importe-le.</p>
      <div class="admin-actions">
        <button type="button" class="btn" data-go-import>${icon('upload')}${target ? 'Importer le JSON dans ce pack' : 'Créer le pack et importer le JSON'}</button>
      </div>
    </section>`;

  return {
    html: subShell(target ? packHref(target.id) : '#/admin/packs', target ? 'Fiche du pack' : 'Packs', body),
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
        if (!String(form.elements.subject.value).trim()) { toast('Indique le sujet du pack.'); form.elements.subject.focus(); return; }
        generated = true; save(); show();
        out.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      el.querySelector('[data-reset]').addEventListener('click', async () => {
        const ok = await confirmDialog('Effacer le formulaire ?', 'Les réponses reviennent aux valeurs par défaut.', { ok: 'Effacer' });
        if (!ok) return;
        writeSession(PROMPT_KEY, null);
        rerender(ctx);
      });
      el.querySelector('[data-copy]').addEventListener('click', async () => {
        const ok = await copyText(pre.textContent);
        toast(ok ? 'Prompt copié. Colle-le dans ton IA.' : 'Copie impossible : sélectionne le texte à la main.');
      });
      el.querySelector('[data-go-import]').addEventListener('click', () => {
        if (target) { ctx.navigate(`${packPath(target.id)}?import=1`); return; }
        const v = read();
        const created = makePack(cleanMeta({
          name: String(v.subject || '').trim().slice(0, 60) || 'Nouveau pack',
          description: String(v.goal || '').trim(),
          duration_days: Number(v.days) || 30,
          language: languageCode(v.language),
          takeaway_label: v.takeaway_label || PACK_DEFAULTS.takeaway_label,
          question_label: v.question_label || PACK_DEFAULTS.question_label,
          action_label: v.action_label || PACK_DEFAULTS.action_label,
        }), []);
        ctx.store.update((d) => { d.customPacks.push(created); });
        writeSession(PROMPT_KEY, { packId: created.id, values: v, generated: true });
        toast('Pack créé. Colle maintenant le JSON de ton IA.');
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
  const statuses = Object.keys(STATUS_LABELS).includes(ch.status) ? Object.keys(STATUS_LABELS) : [...Object.keys(STATUS_LABELS), ch.status];
  const isCurrent = profile.activeChallengeId === ch.id && ch.status === 'active';
  return html`<li class="admin-challenge" data-profile="${profile.id}" data-challenge="${ch.id}">
    <div class="grow">
      <div class="row wrap admin-ch-title"><b>${pack ? pack.name : 'Pack introuvable'}</b>
        ${isCurrent ? html`<span class="chip brand">Affiché</span>` : ''}
        ${!pack ? html`<span class="chip miss">supprimé</span>` : ''}</div>
      <div class="admin-ch-controls">
        <label class="field"><span>Début</span>
          <input class="input" type="date" data-start value="${ch.startDate}" data-old="${ch.startDate}"></label>
        <label class="field"><span>État</span>
          <select class="input" data-status>${statuses.map((st) => html`<option value="${st}" ${st === ch.status ? raw('selected') : ''}>${STATUS_LABELS[st] || st}</option>`)}</select></label>
      </div>
      ${pack ? html`${progressBar(done, total, `${done} jours faits sur ${total}`)}
        <p class="tiny muted admin-ch-stats">${done}/${total} jours faits · ${s.missed} manqué${s.missed > 1 ? 's' : ''} · ${icon('flame')} série de ${s.current}</p>` : ''}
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
        <div class="row wrap admin-profile-name"><b>${p.name || 'Sans nom'}</b>${current ? html`<span class="chip ok">${icon('check')}Profil actuel</span>` : ''}</div>
        <div class="small muted">${city.name} · ${plural(p.challenges.length, 'défi')}</div>
      </div>
      <label class="row admin-active" title="Profil actif">
        <span class="small muted">Actif</span>
        <span class="switch"><input type="checkbox" data-active aria-label="Profil ${p.name || 'sans nom'} actif" ${p.active !== false ? raw('checked') : ''}><span></span></span>
      </label>
    </div>
    ${p.challenges.length
      ? html`<ul class="list admin-challenges">${p.challenges.map((c) => challengeRow(ctx, p, c))}</ul>`
      : html`<p class="faint small admin-note">Aucun défi pour ce profil.</p>`}
    <div class="admin-actions">
      <button type="button" class="btn sm" data-assign>${icon('plus')}Assigner un pack</button>
      ${current ? '' : html`<button type="button" class="btn sm" data-use>${icon('user')}Utiliser ce profil</button>`}
      <button type="button" class="btn danger-outline sm" data-remove>${icon('trash')}Supprimer</button>
    </div>
  </section>`;
}

function profilesTab(ctx) {
  const { profiles } = ctx.state;
  return {
    html: shell('profils', html`
      <div class="row between wrap admin-card-head">
        <p class="muted small admin-note grow">${plural(profiles.length, 'profil')} sur cet appareil. Chaque profil a ses défis et sa progression.</p>
        <button type="button" class="btn primary sm" data-add-profile>${icon('plus')}Ajouter un profil</button>
      </div>
      ${profiles.length ? profiles.map((p) => profileCard(ctx, p)) : html`<div class="card empty">${icon('users')}<p>Aucun profil.</p></div>`}`),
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
          toast(`Profil actuel : ${p.name || 'Sans nom'}.`);
          return rerender(ctx);
        }
        if (b.matches('[data-remove]')) {
          const isCurrent = p.id === ctx.store.get().currentProfileId;
          const ok = await confirmDialog(`Supprimer « ${p.name || 'Sans nom'} » ?`,
            `Ses défis, sa progression et ses notes seront effacés de cet appareil.${isCurrent ? ' C’est le profil actuel : tu devras en choisir un autre.' : ''}`,
            { ok: 'Supprimer', danger: true });
          if (!ok) return;
          ctx.store.update((d) => {
            d.profiles = d.profiles.filter((x) => x.id !== p.id);
            if (d.currentProfileId === p.id) d.currentProfileId = null;
          });
          toast('Profil supprimé.');
          return rerender(ctx);
        }
      });

      el.addEventListener('change', async (e) => {
        const t = e.target;
        const p = profileOf(t);
        if (!p) return;
        if (t.matches('[data-active]')) {
          ctx.store.update((d) => { const x = d.profiles.find((y) => y.id === p.id); if (x) x.active = t.checked; });
          toast(t.checked ? 'Profil activé.' : 'Profil désactivé.');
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
          if (!isIsoDate(t.value)) { t.value = old; toast('Date invalide.'); return; }
          if (t.value === old) return;
          const ok = await confirmDialog('Changer la date de début ?',
            `Le défi commencera ${frDate(t.value, { year: true })}. Tous les jours seront décalés d’autant ; les jours déjà faits restent faits.`,
            { ok: 'Décaler le défi' });
          if (!ok) { t.value = old; return; }
          setCh((c) => { c.startDate = t.value; });
          toast('Date de début modifiée.');
          return rerender(ctx);
        }
        if (t.matches('[data-status]')) {
          setCh((c, prof) => {
            c.status = t.value;
            if (t.value === 'active' && !prof.challenges.some((y) => y.id === prof.activeChallengeId && y.status === 'active')) prof.activeChallengeId = c.id;
          });
          toast(`Défi : ${STATUS_LABELS[t.value] || t.value}.`);
          return rerender(ctx);
        }
      });
    },
  };
}

async function addProfile(ctx) {
  const body = html`
    <label class="field"><span>Prénom ou nom</span><input class="input" name="pname" maxlength="40" autocomplete="off" placeholder="Ex. Léa"></label>
    <label class="field"><span>Ville (horaires de Chabbat)</span>
      <select class="input" name="pcity">${CITIES.map((c) => html`<option value="${c.id}">${c.name} · ${c.country}</option>`)}</select></label>
    <p class="hint">Le profil est ajouté sans changer le profil actuel.</p>`;
  const res = await formDialog({
    title: 'Ajouter un profil', body, okLabel: 'Ajouter',
    read: (d) => ({ name: d.querySelector('[name="pname"]').value, cityId: Number(d.querySelector('[name="pcity"]').value) }),
  });
  if (!res) return;
  const city = cityById(res.cityId);
  const p = newProfile({ name: res.name, cityId: city.id, timezone: city.tz });
  ctx.store.update((d) => { d.profiles.push(p); });
  toast(`Profil « ${p.name || 'Sans nom'} » ajouté.`);
  rerender(ctx);
}

async function assignPack(ctx, profile) {
  if (!ctx.packs.length) { toast('Aucun pack disponible.'); return; }
  const body = html`
    <p class="muted small">Pour ${profile.name || 'ce profil'}. Le nouveau défi devient celui qui s’affiche.</p>
    <label class="field"><span>Pack</span>
      <select class="input" name="apack">${ctx.packs.map((p) => html`<option value="${p.id}">${p.name}${p.builtin ? '' : ' (personnel)'} · ${p.duration_days} j</option>`)}</select></label>
    <label class="field"><span>Date de début</span><input class="input" type="date" name="astart" value="${ctx.today}"></label>`;
  const res = await formDialog({
    title: 'Assigner un pack', body, okLabel: 'Assigner',
    read: (d) => ({ packId: d.querySelector('[name="apack"]').value, start: d.querySelector('[name="astart"]').value }),
  });
  if (!res) return;
  if (!isIsoDate(res.start)) { toast('Date de début invalide.'); return; }
  if (!packById(ctx.packs, res.packId)) { toast('Pack introuvable.'); return; }
  const ch = newChallenge(res.packId, res.start);
  ctx.store.update((d) => {
    const p = d.profiles.find((x) => x.id === profile.id);
    if (!p) return;
    p.challenges.push(ch);
    p.activeChallengeId = ch.id;
  });
  toast('Pack assigné.');
  rerender(ctx);
}

// ---------- Onglet Rappels ----------

function remindersTab(ctx) {
  const { profile, challenge, pack, timeline } = ctx;
  const intro = html`<section class="card admin-explain">
    <p>Les rappels ne passent par aucun serveur : ils sont inscrits dans le fichier calendrier (.ics) créé depuis l’écran Profil, et c’est ton téléphone qui les affiche.</p>
    <p class="muted small">Voici ce que ce fichier fera afficher pendant les 7 prochains jours, pour le profil actuel.</p>
    <a class="btn sm" href="#/profil">${icon('bell')}Régler les rappels dans Profil</a>
  </section>`;
  if (!profile || !challenge || !pack) {
    return shell('rappels', html`${intro}<div class="card empty">${icon('bell')}<p>Aucun défi en cours pour le profil actuel : aucun rappel n’est prévu.</p></div>`);
  }
  const slots = Object.entries(profile.reminderSlots || {}).filter(([, on]) => on).map(([s]) => s).sort();
  const plan = reminderPlan(timeline, { pack, slots, cal: ctx.cal, today: ctx.today, days: 7 });
  const log = plan.map((d) => html`<li class="admin-log-day">
    <div class="row between wrap"><h3 class="admin-log-date">${frDate(d.date)}${d.date === ctx.today ? html` <span class="chip gold">Aujourd’hui</span>` : ''}</h3>
      ${d.rest ? html`<span class="chip rest">${icon('candle')}${d.rest.label}</span>` : html`<span class="chip brand">Jour ${d.day}/${pack.duration_days}</span>`}</div>
    ${d.rest
      ? html`<p class="small muted admin-note">Chabbat / fête : aucun rappel.</p>`
      : html`<ul class="admin-log">${d.items.map((it) => html`<li><time>${hm(it.time)}</time><span>${it.text}</span></li>`)}</ul>`}
  </li>`);
  return shell('rappels', html`${intro}
    <div class="row wrap admin-meta admin-rem-meta">
      <span class="chip brand">${pack.name}</span>
      <span class="chip">${icon('clock')}8 h ${slots.length ? `+ ${slots.map((s) => hm(s)).join(', ')}` : '(aucun autre créneau)'}</span>
      ${pack.observes_shabbat ? html`<span class="chip rest">${icon('candle')}Sans rappel pendant Chabbat</span>` : ''}
    </div>
    <h2 class="section-title">Ce qui sera envoyé</h2>
    ${plan.length ? html`<ol class="card admin-log-list">${log}</ol>` : html`<div class="card empty">${icon('bell')}<p>Le défi est terminé : plus aucun rappel à venir.</p></div>`}`);
}
