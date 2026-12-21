// Accueil (premier lancement), choix du profil, nouveau défi, transfert depuis un autre appareil.
import { html, raw, icon, logo, toast, initials, dialog, $ } from './dom.js';
import { newProfile, newChallenge, parseBackup, mergeStates, decodeTransfer } from '../core/store.js';
import { CITIES, cityById, cityName, countryName } from '../core/jewish.js';
import { studyDate, addDays, frDate, deviceTimeZone } from '../core/dates.js';
import { packCompleteness } from '../core/packs.js';
import { L, getLang, setLang, LANGS } from '../i18n.js';

const LANG_NAMES = { fr: 'Français', en: 'English' };

/** Petit sélecteur FR | EN, discret, en haut de l’accueil et du choix de profil. */
function langToggle() {
  return html`<div class="lang-toggle" role="group" aria-label="Langue / Language">${LANGS.map((l, i) => html`${i ? html`<span aria-hidden="true">|</span>` : ''}<button type="button" data-lang="${l}" lang="${l}" aria-pressed="${getLang() === l}" title="${LANG_NAMES[l]}">${l.toUpperCase()}</button>`)}</div>`;
}
function mountLangToggle(el, ctx) {
  el.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
    const l = b.dataset.lang;
    if (l === getLang()) return;
    ctx.store.update((d) => { d.settings.lang = l; }); setLang(l); ctx.render();
  }));
}

/** Packs prêts, ceux de la langue courante d’abord. */
function readyPacks(ctx) {
  const ready = ctx.packs.filter((p) => packCompleteness(p).count > 0);
  const lang = getLang();
  const mine = (p) => (p.language || 'fr') === lang;
  return [...ready.filter(mine), ...ready.filter((p) => !mine(p))];
}
const firstPackId = (ctx) => readyPacks(ctx)[0]?.id || ctx.packs[0]?.id || null;

const draft = { step: 0, name: '', cityId: null, packId: null, start: 'today' };

function cityOptions(selected) {
  return CITIES.map((c) => html`<option value="${c.id}" ${c.id === Number(selected) ? raw('selected') : ''}>${cityName(c)} · ${countryName(c)}</option>`);
}
function guessCity() {
  const tz = deviceTimeZone();
  return (CITIES.find((c) => c.tz === tz) || CITIES[0]).id;
}

function packChoices(ctx, selected) {
  const ready = readyPacks(ctx);
  const lang = getLang();
  if (!ready.length) return html`<div class="card empty">${icon('file')}<p>${L('Aucun pack disponible pour l’instant.', 'No pack available yet.')}</p></div>`;
  return html`<div class="stack">${ready.map((p) => html`
    <button type="button" class="pack-card" data-pack="${p.id}" aria-pressed="${p.id === selected}">
      <div class="row between"><h3>${p.name}</h3>${p.id === selected ? html`<span class="chip brand">${icon('check')}${L('Choisi', 'Selected')}</span>` : ''}</div>
      <p class="muted small" style="margin:4px 0 10px">${p.description}</p>
      <div class="row wrap" style="gap:6px"><span class="chip">${L(`${p.duration_days} jours`, `${p.duration_days} days`)}</span>
      ${(p.language || 'fr') !== lang ? html`<span class="chip" lang="${p.language || 'fr'}">${LANG_NAMES[p.language || 'fr'] || p.language}</span>` : ''}
      ${p.observes_shabbat ? html`<span class="chip rest">${icon('candle')}${L('Respecte Chabbat', 'Keeps Shabbat')}</span>` : ''}
      ${p.custom ? html`<span class="chip">${L('Personnel', 'Personal')}</span>` : ''}</div>
    </button>`)}</div>`;
}

function startChoices(ctx, tz, value) {
  const today = studyDate(new Date(), tz);
  return html`<div class="stack">
    <label class="choice"><input type="radio" name="start" value="today" ${value === 'today' ? raw('checked') : ''}>
      <div><b>${L('Aujourd’hui', 'Today')}</b><div class="small muted">${L('Le jour 1 est disponible tout de suite.', 'Day 1 is available right away.')}</div></div></label>
    <label class="choice"><input type="radio" name="start" value="tomorrow" ${value === 'tomorrow' ? raw('checked') : ''}>
      <div><b>${L('Demain matin', 'Tomorrow morning')}</b><div class="small muted">${L(`Le jour 1 sort ${frDate(addDays(today, 1))} à 8 h.`, `Day 1 is released ${frDate(addDays(today, 1))} at 8 am.`)}</div></div></label>
  </div>`;
}

export function view(ctx) {
  const s = draft;
  if (s.cityId == null) s.cityId = guessCity();
  const steps = html`<div class="steps">${[0, 1, 2, 3].map((i) => html`<i class="${i <= s.step ? 'on' : ''}"></i>`)}</div>`;
  let body;
  if (s.step === 0) {
    body = html`${langToggle()}<div style="text-align:center;padding:24px 0 8px">${logo('logo-xl')}
      <h1 class="page-title" style="font-size:2.2rem;margin-top:18px">${L('Cinq Minutes', 'Five Minutes')}</h1>
      <p class="lead" style="font-size:1.08rem">${L('Un rituel simple. Cinq minutes par jour, pendant trente jours.', 'A simple ritual. Five minutes a day, for thirty days.')}</p></div>
      <div class="card stack">
        <div class="row">${icon('today')}<div><b>${L('Chaque matin à 8 h', 'Every morning at 8 am')}</b><div class="small muted">${L('Un contenu court et profond, prêt pour la journée.', 'A short, meaningful text, ready for the day.')}</div></div></div>
        <div class="row">${icon('check')}<div><b>${L('Tu lis, tu valides, tu notes', 'You read, mark it done, and rate it')}</b><div class="small muted">${L('Tes notes montrent peu à peu ce qui te parle.', 'Over time, your ratings show what speaks to you.')}</div></div></div>
        <div class="row">${icon('candle')}<div><b>${L('Chabbat et fêtes respectés', 'Shabbat and holidays respected')}</b><div class="small muted">${L('Aucun contenu, aucun rappel, la série est préservée.', 'No content, no reminders, and your streak is kept.')}</div></div></div>
      </div>
      <button class="btn primary lg block" style="margin-top:20px" data-next>${L('Commencer', 'Get started')}</button>
      <div class="row wrap" style="justify-content:center;margin-top:12px">
        ${ctx.state.profiles.length ? html`<a class="btn ghost sm" href="#/profils">${L('J’ai déjà un profil', 'I already have a profile')}</a>` : ''}
        <button class="btn ghost sm" data-restore>${icon('upload')}${L('Restaurer une sauvegarde', 'Restore a backup')}</button></div>`;
  } else if (s.step === 1) {
    body = html`${steps}<h1 class="page-title">${L('Ton profil', 'Your profile')}</h1><p class="lead">${L('Il reste sur cet appareil. Aucun compte, aucun mot de passe.', 'It stays on this device. No account, no password.')}</p>
      <div class="card">
        <label class="field"><span>${L('Prénom', 'First name')} <span class="faint">${L('(facultatif, pour reconnaître ton profil)', '(optional, to recognize your profile)')}</span></span>
          <input class="input" data-name maxlength="40" autocomplete="given-name" value="${s.name}"></label>
        <label class="field"><span>${L('Ville', 'City')}</span><select class="input" data-city>${cityOptions(s.cityId)}</select>
          <div class="hint">${L('Elle sert à connaître les horaires de Chabbat et des fêtes.', 'It is used to know the times of Shabbat and the holidays.')}</div></label>
      </div>
      <div class="row between" style="margin-top:18px"><button class="btn ghost" data-back>${icon('left')}${L('Retour', 'Back')}</button><button class="btn primary" data-next>${L('Continuer', 'Continue')}${icon('right')}</button></div>`;
  } else if (s.step === 2) {
    if (!s.packId || !ctx.packs.some((p) => p.id === s.packId)) s.packId = firstPackId(ctx);
    body = html`${steps}<h1 class="page-title">${L('Que veux-tu apprendre ?', 'What would you like to learn?')}</h1><p class="lead">${L('Tu pourras ajouter d’autres packs plus tard.', 'You can add other packs later.')}</p>
      ${packChoices(ctx, s.packId)}
      <div class="row between" style="margin-top:18px"><button class="btn ghost" data-back>${icon('left')}${L('Retour', 'Back')}</button><button class="btn primary" data-next ${s.packId ? '' : raw('disabled')}>${L('Continuer', 'Continue')}${icon('right')}</button></div>`;
  } else {
    body = html`${steps}<h1 class="page-title">${L('Quand commencer ?', 'When would you like to start?')}</h1><p class="lead">${L('Le contenu sort chaque jour à 8 h et reste ouvert jusqu’au lendemain 8 h.', 'The content is released every day at 8 am and stays open until 8 am the next day.')}</p>
      ${startChoices(ctx, cityById(s.cityId).tz, s.start)}
      <div class="row between" style="margin-top:18px"><button class="btn ghost" data-back>${icon('left')}${L('Retour', 'Back')}</button><button class="btn primary lg" data-finish>${icon('check')}${L('C’est parti', 'Let’s begin')}</button></div>`;
  }
  return { html: html`<div class="welcome">${body}</div>`, mount: (el) => mountWelcome(el, ctx) };
}

function mountWelcome(el, ctx) {
  const s = draft;
  const rerender = () => ctx.render();
  mountLangToggle(el, ctx);
  el.querySelector('[data-name]')?.addEventListener('input', (e) => { s.name = e.target.value; });
  el.querySelector('[data-city]')?.addEventListener('change', (e) => { s.cityId = Number(e.target.value); });
  el.querySelectorAll('[data-pack]').forEach((b) => b.addEventListener('click', () => { s.packId = b.dataset.pack; rerender(); }));
  el.querySelectorAll('input[name="start"]').forEach((r) => r.addEventListener('change', () => { s.start = r.value; }));
  el.querySelector('[data-next]')?.addEventListener('click', () => { s.step += 1; rerender(); });
  el.querySelector('[data-back]')?.addEventListener('click', () => { s.step -= 1; rerender(); });
  el.querySelector('[data-restore]')?.addEventListener('click', () => restoreBackup(ctx));
  el.querySelector('[data-finish]')?.addEventListener('click', () => {
    const city = cityById(s.cityId);
    const profile = newProfile({ name: s.name, timezone: city.tz, cityId: city.id });
    const today = studyDate(new Date(), city.tz);
    const ch = newChallenge(s.packId, s.start === 'today' ? today : addDays(today, 1));
    profile.challenges.push(ch); profile.activeChallengeId = ch.id;
    ctx.store.update((d) => { d.profiles.push(profile); d.currentProfileId = profile.id; });
    Object.assign(draft, { step: 0, name: '', cityId: null, packId: null, start: 'today' });
    toast(L('Bienvenue. Pense à régler tes rappels dans Profil.', 'Welcome. Remember to set your reminders in Profile.'));
    ctx.navigate('/');
  });
}

export function restoreBackup(ctx) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    const f = input.files?.[0]; if (!f) return;
    try {
      const incoming = parseBackup(await f.text());
      ctx.store.replace(mergeStates(ctx.store.get(), incoming));
      const n = incoming.profiles.length;
      toast(L(`Sauvegarde restaurée : ${n} profil${n > 1 ? 's' : ''}.`, `Backup restored: ${n} profile${n === 1 ? '' : 's'}.`));
      ctx.navigate(ctx.store.get().currentProfileId ? '/' : '/profils');
    } catch (e) { toast(e.message || L('Fichier illisible.', 'Unreadable file.')); }
  });
  input.click();
}

export function pickerView(ctx) {
  const { state } = ctx;
  if (!state.profiles.length) { ctx.navigate('/bienvenue', { replace: true }); return null; }
  return { html: html`<div class="welcome">${langToggle()}<div style="text-align:center;padding:18px 0">${logo('logo-xl')}<h1 class="page-title" style="margin-top:14px">${L('Qui étudie ?', 'Who is studying?')}</h1></div>
    <div class="card"><ul class="list">${state.profiles.map((p) => {
      const ch = p.challenges.find((c) => c.id === p.activeChallengeId) || p.challenges.find((c) => c.status === 'active');
      const pack = ch && ctx.packs.find((x) => x.id === ch.packId);
      const done = ch ? Object.values(ch.progress || {}).filter((x) => x.completedAt).length : 0;
      return html`<li><span class="avatar">${initials(p.name)}</span><div class="grow"><b>${p.name || L('Sans nom', 'Unnamed')}</b>
        <div class="small muted">${pack ? `${pack.name} · ${L(`${done} jour${done > 1 ? 's' : ''} faits`, `${done} day${done === 1 ? '' : 's'} done`)}` : L('Aucun défi en cours', 'No challenge in progress')}${p.active === false ? L(' · inactif', ' · inactive') : ''}</div></div>
        <button class="btn primary sm" data-use="${p.id}">${L('Entrer', 'Enter')}</button></li>`;
    })}</ul></div>
    <div class="row wrap" style="justify-content:center;margin-top:16px"><a class="btn" href="#/bienvenue" data-new>${icon('plus')}${L('Nouveau profil', 'New profile')}</a>
    <button class="btn ghost" data-restore>${icon('upload')}${L('Restaurer une sauvegarde', 'Restore a backup')}</button></div></div>`,
  mount: (el) => {
    mountLangToggle(el, ctx);
    el.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => {
      ctx.store.update((d) => { d.currentProfileId = b.dataset.use; });
      ctx.navigate('/');
    }));
    el.querySelector('[data-new]')?.addEventListener('click', () => { draft.step = 1; });
    el.querySelector('[data-restore]')?.addEventListener('click', () => restoreBackup(ctx));
  } };
}

const ncDraft = { packId: null, start: 'today' };
export function newChallengeView(ctx) {
  const s = ncDraft;
  if (!s.packId || !ctx.packs.some((p) => p.id === s.packId)) s.packId = firstPackId(ctx);
  const running = ctx.profile.challenges.find((c) => c.status === 'active' && c.packId === s.packId);
  return { html: html`<a class="btn ghost sm" href="#/profil">${icon('left')}${L('Profil', 'Profile')}</a>
    <h1 class="page-title" style="margin-top:10px">${L('Nouveau défi', 'New challenge')}</h1><p class="lead">${L('Plusieurs défis peuvent tourner en même temps ; tu passes de l’un à l’autre depuis « Aujourd’hui ».', 'Several challenges can run at the same time; you switch between them from “Today”.')}</p>
    ${packChoices(ctx, s.packId)}
    ${running ? html`<div class="banner info" style="margin-top:14px">${icon('info')}<div>${L('Ce pack est déjà en cours. Un nouveau défi repartira du jour 1.', 'This pack is already in progress. A new challenge will start again from day 1.')}</div></div>` : ''}
    <div class="section-title">${L('Début', 'Start')}</div>${startChoices(ctx, ctx.tz, s.start)}
    <button class="btn primary lg block" style="margin-top:18px" data-go ${s.packId ? '' : raw('disabled')}>${icon('check')}${L('Commencer ce défi', 'Start this challenge')}</button>`,
  mount: (el) => {
    el.querySelectorAll('[data-pack]').forEach((b) => b.addEventListener('click', () => { s.packId = b.dataset.pack; ctx.render(); }));
    el.querySelectorAll('input[name="start"]').forEach((r) => r.addEventListener('change', () => { s.start = r.value; }));
    el.querySelector('[data-go]')?.addEventListener('click', () => {
      const ch = newChallenge(s.packId, s.start === 'today' ? ctx.today : addDays(ctx.today, 1));
      ctx.store.update((d) => { const p = d.profiles.find((x) => x.id === ctx.profile.id); p.challenges.push(ch); p.activeChallengeId = ch.id; });
      toast(L('Défi lancé.', 'Challenge started.'));
      ctx.navigate('/');
    });
  } };
}

export async function transferView(ctx, code) {
  let data;
  try { data = await decodeTransfer(decodeURIComponent(code)); } catch {
    return html`<div class="welcome"><div class="card empty">${icon('info')}<p>${L('Ce lien de transfert est incomplet ou abîmé.', 'This transfer link is incomplete or damaged.')}</p><a class="btn" href="#/">${L('Retour', 'Back')}</a></div></div>`;
  }
  const incoming = parseBackup({ profiles: data.profiles || [], customPacks: data.customPacks || [] });
  const p = incoming.profiles[0];
  if (!p) return html`<div class="welcome"><div class="card empty"><p>${L('Rien à importer.', 'Nothing to import.')}</p></div></div>`;
  const done = p.challenges.reduce((n, c) => n + Object.values(c.progress || {}).filter((x) => x.completedAt).length, 0);
  const exists = ctx.state.profiles.some((x) => x.id === p.id);
  return { html: html`<div class="welcome"><div style="text-align:center;padding:18px 0">${logo('logo-xl')}</div>
    <div class="card"><h1 class="page-title">${L('Transférer un profil', 'Transfer a profile')}</h1>
    <p class="muted">${L('Profil', 'Profile')} <b>${p.name || L('sans nom', 'unnamed')}</b> · ${L(`${p.challenges.length} défi${p.challenges.length > 1 ? 's' : ''} · ${done} jour${done > 1 ? 's' : ''} faits.`, `${p.challenges.length} challenge${p.challenges.length === 1 ? '' : 's'} · ${done} day${done === 1 ? '' : 's'} done.`)}</p>
    ${exists ? html`<div class="banner info">${icon('info')}<div>${L('Ce profil existe déjà ici : il sera remplacé par la version du lien.', 'This profile already exists here: it will be replaced by the version in the link.')}</div></div>` : ''}
    <button class="btn primary block lg" data-import>${icon('download')}${L('Importer sur cet appareil', 'Import to this device')}</button>
    <a class="btn ghost block" style="margin-top:8px" href="#/">${L('Annuler', 'Cancel')}</a></div></div>`,
  mount: (el) => el.querySelector('[data-import]').addEventListener('click', () => {
    const merged = mergeStates(ctx.store.get(), incoming);
    merged.currentProfileId = p.id;
    ctx.store.replace(merged);
    toast(L('Profil importé.', 'Profile imported.'));
    ctx.navigate('/');
  }) };
}
