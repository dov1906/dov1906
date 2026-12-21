// Accueil (premier lancement), choix du profil, nouveau défi, transfert depuis un autre appareil.
import { html, raw, icon, logo, toast, initials, dialog, $ } from './dom.js';
import { newProfile, newChallenge, parseBackup, mergeStates, decodeTransfer } from '../core/store.js';
import { CITIES, cityById } from '../core/jewish.js';
import { studyDate, addDays, frDate, deviceTimeZone } from '../core/dates.js';
import { packCompleteness } from '../core/packs.js';

const draft = { step: 0, name: '', cityId: null, packId: null, start: 'today' };

function cityOptions(selected) {
  return CITIES.map((c) => html`<option value="${c.id}" ${c.id === Number(selected) ? raw('selected') : ''}>${c.name} · ${c.country}</option>`);
}
function guessCity() {
  const tz = deviceTimeZone();
  return (CITIES.find((c) => c.tz === tz) || CITIES[0]).id;
}

function packChoices(ctx, selected) {
  const ready = ctx.packs.filter((p) => packCompleteness(p).count > 0);
  if (!ready.length) return html`<div class="card empty">${icon('file')}<p>Aucun pack disponible pour l’instant.</p></div>`;
  return html`<div class="stack">${ready.map((p) => html`
    <button type="button" class="pack-card" data-pack="${p.id}" aria-pressed="${p.id === selected}">
      <div class="row between"><h3>${p.name}</h3>${p.id === selected ? html`<span class="chip brand">${icon('check')}Choisi</span>` : ''}</div>
      <p class="muted small" style="margin:4px 0 10px">${p.description}</p>
      <div class="row wrap" style="gap:6px"><span class="chip">${p.duration_days} jours</span>
      ${p.observes_shabbat ? html`<span class="chip rest">${icon('candle')}Respecte Chabbat</span>` : ''}
      ${p.custom ? html`<span class="chip">Personnel</span>` : ''}</div>
    </button>`)}</div>`;
}

function startChoices(ctx, tz, value) {
  const today = studyDate(new Date(), tz);
  return html`<div class="stack">
    <label class="choice"><input type="radio" name="start" value="today" ${value === 'today' ? raw('checked') : ''}>
      <div><b>Aujourd’hui</b><div class="small muted">Le jour 1 est disponible tout de suite.</div></div></label>
    <label class="choice"><input type="radio" name="start" value="tomorrow" ${value === 'tomorrow' ? raw('checked') : ''}>
      <div><b>Demain matin</b><div class="small muted">Le jour 1 sort ${frDate(addDays(today, 1))} à 8 h.</div></div></label>
  </div>`;
}

export function view(ctx) {
  const s = draft;
  if (s.cityId == null) s.cityId = guessCity();
  const steps = html`<div class="steps">${[0, 1, 2, 3].map((i) => html`<i class="${i <= s.step ? 'on' : ''}"></i>`)}</div>`;
  let body;
  if (s.step === 0) {
    body = html`<div style="text-align:center;padding:24px 0 8px">${logo('logo-xl')}
      <h1 class="page-title" style="font-size:2.2rem;margin-top:18px">Cinq Minutes</h1>
      <p class="lead" style="font-size:1.08rem">Un rituel simple. Cinq minutes par jour, pendant trente jours.</p></div>
      <div class="card stack">
        <div class="row">${icon('today')}<div><b>Chaque matin à 8 h</b><div class="small muted">Un contenu court et profond, prêt pour la journée.</div></div></div>
        <div class="row">${icon('check')}<div><b>Tu lis, tu valides, tu notes</b><div class="small muted">Tes notes montrent peu à peu ce qui te parle.</div></div></div>
        <div class="row">${icon('candle')}<div><b>Chabbat et fêtes respectés</b><div class="small muted">Aucun contenu, aucun rappel, la série est préservée.</div></div></div>
      </div>
      <button class="btn primary lg block" style="margin-top:20px" data-next>Commencer</button>
      <div class="row wrap" style="justify-content:center;margin-top:12px">
        ${ctx.state.profiles.length ? html`<a class="btn ghost sm" href="#/profils">J’ai déjà un profil</a>` : ''}
        <button class="btn ghost sm" data-restore>${icon('upload')}Restaurer une sauvegarde</button></div>`;
  } else if (s.step === 1) {
    body = html`${steps}<h1 class="page-title">Ton profil</h1><p class="lead">Il reste sur cet appareil. Aucun compte, aucun mot de passe.</p>
      <div class="card">
        <label class="field"><span>Prénom <span class="faint">(facultatif, pour reconnaître ton profil)</span></span>
          <input class="input" data-name maxlength="40" autocomplete="given-name" value="${s.name}"></label>
        <label class="field"><span>Ville</span><select class="input" data-city>${cityOptions(s.cityId)}</select>
          <div class="hint">Elle sert à connaître les horaires de Chabbat et des fêtes.</div></label>
      </div>
      <div class="row between" style="margin-top:18px"><button class="btn ghost" data-back>${icon('left')}Retour</button><button class="btn primary" data-next>Continuer${icon('right')}</button></div>`;
  } else if (s.step === 2) {
    if (!s.packId) s.packId = ctx.packs[0]?.id || null;
    body = html`${steps}<h1 class="page-title">Que veux-tu apprendre ?</h1><p class="lead">Tu pourras ajouter d’autres packs plus tard.</p>
      ${packChoices(ctx, s.packId)}
      <div class="row between" style="margin-top:18px"><button class="btn ghost" data-back>${icon('left')}Retour</button><button class="btn primary" data-next ${s.packId ? '' : raw('disabled')}>Continuer${icon('right')}</button></div>`;
  } else {
    body = html`${steps}<h1 class="page-title">Quand commencer ?</h1><p class="lead">Le contenu sort chaque jour à 8 h et reste ouvert jusqu’au lendemain 8 h.</p>
      ${startChoices(ctx, cityById(s.cityId).tz, s.start)}
      <div class="row between" style="margin-top:18px"><button class="btn ghost" data-back>${icon('left')}Retour</button><button class="btn primary lg" data-finish>${icon('check')}C’est parti</button></div>`;
  }
  return { html: html`<div class="welcome">${body}</div>`, mount: (el) => mountWelcome(el, ctx) };
}

function mountWelcome(el, ctx) {
  const s = draft;
  const rerender = () => ctx.render();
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
    toast('Bienvenue. Pense à régler tes rappels dans Profil.');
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
      toast(`Sauvegarde restaurée : ${incoming.profiles.length} profil${incoming.profiles.length > 1 ? 's' : ''}.`);
      ctx.navigate(ctx.store.get().currentProfileId ? '/' : '/profils');
    } catch (e) { toast(e.message || 'Fichier illisible.'); }
  });
  input.click();
}

export function pickerView(ctx) {
  const { state } = ctx;
  if (!state.profiles.length) { ctx.navigate('/bienvenue', { replace: true }); return null; }
  return { html: html`<div class="welcome"><div style="text-align:center;padding:18px 0">${logo('logo-xl')}<h1 class="page-title" style="margin-top:14px">Qui étudie ?</h1></div>
    <div class="card"><ul class="list">${state.profiles.map((p) => {
      const ch = p.challenges.find((c) => c.id === p.activeChallengeId) || p.challenges.find((c) => c.status === 'active');
      const pack = ch && ctx.packs.find((x) => x.id === ch.packId);
      const done = ch ? Object.values(ch.progress || {}).filter((x) => x.completedAt).length : 0;
      return html`<li><span class="avatar">${initials(p.name)}</span><div class="grow"><b>${p.name || 'Sans nom'}</b>
        <div class="small muted">${pack ? `${pack.name} · ${done} jour${done > 1 ? 's' : ''} faits` : 'Aucun défi en cours'}${p.active === false ? ' · inactif' : ''}</div></div>
        <button class="btn primary sm" data-use="${p.id}">Entrer</button></li>`;
    })}</ul></div>
    <div class="row wrap" style="justify-content:center;margin-top:16px"><a class="btn" href="#/bienvenue" data-new>${icon('plus')}Nouveau profil</a>
    <button class="btn ghost" data-restore>${icon('upload')}Restaurer une sauvegarde</button></div></div>`,
  mount: (el) => {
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
  if (!s.packId || !ctx.packs.some((p) => p.id === s.packId)) s.packId = ctx.packs[0]?.id || null;
  const running = ctx.profile.challenges.find((c) => c.status === 'active' && c.packId === s.packId);
  return { html: html`<a class="btn ghost sm" href="#/profil">${icon('left')}Profil</a>
    <h1 class="page-title" style="margin-top:10px">Nouveau défi</h1><p class="lead">Plusieurs défis peuvent tourner en même temps ; tu passes de l’un à l’autre depuis « Aujourd’hui ».</p>
    ${packChoices(ctx, s.packId)}
    ${running ? html`<div class="banner info" style="margin-top:14px">${icon('info')}<div>Ce pack est déjà en cours. Un nouveau défi repartira du jour 1.</div></div>` : ''}
    <div class="section-title">Début</div>${startChoices(ctx, ctx.tz, s.start)}
    <button class="btn primary lg block" style="margin-top:18px" data-go ${s.packId ? '' : raw('disabled')}>${icon('check')}Commencer ce défi</button>`,
  mount: (el) => {
    el.querySelectorAll('[data-pack]').forEach((b) => b.addEventListener('click', () => { s.packId = b.dataset.pack; ctx.render(); }));
    el.querySelectorAll('input[name="start"]').forEach((r) => r.addEventListener('change', () => { s.start = r.value; }));
    el.querySelector('[data-go]')?.addEventListener('click', () => {
      const ch = newChallenge(s.packId, s.start === 'today' ? ctx.today : addDays(ctx.today, 1));
      ctx.store.update((d) => { const p = d.profiles.find((x) => x.id === ctx.profile.id); p.challenges.push(ch); p.activeChallengeId = ch.id; });
      toast('Défi lancé.');
      ctx.navigate('/');
    });
  } };
}

export async function transferView(ctx, code) {
  let data;
  try { data = await decodeTransfer(decodeURIComponent(code)); } catch {
    return html`<div class="welcome"><div class="card empty">${icon('info')}<p>Ce lien de transfert est incomplet ou abîmé.</p><a class="btn" href="#/">Retour</a></div></div>`;
  }
  const incoming = parseBackup({ profiles: data.profiles || [], customPacks: data.customPacks || [] });
  const p = incoming.profiles[0];
  if (!p) return html`<div class="welcome"><div class="card empty"><p>Rien à importer.</p></div></div>`;
  const done = p.challenges.reduce((n, c) => n + Object.values(c.progress || {}).filter((x) => x.completedAt).length, 0);
  const exists = ctx.state.profiles.some((x) => x.id === p.id);
  return { html: html`<div class="welcome"><div style="text-align:center;padding:18px 0">${logo('logo-xl')}</div>
    <div class="card"><h1 class="page-title">Transférer un profil</h1>
    <p class="muted">Profil <b>${p.name || 'sans nom'}</b> · ${p.challenges.length} défi${p.challenges.length > 1 ? 's' : ''} · ${done} jour${done > 1 ? 's' : ''} faits.</p>
    ${exists ? html`<div class="banner info">${icon('info')}<div>Ce profil existe déjà ici : il sera remplacé par la version du lien.</div></div>` : ''}
    <button class="btn primary block lg" data-import>${icon('download')}Importer sur cet appareil</button>
    <a class="btn ghost block" style="margin-top:8px" href="#/">Annuler</a></div></div>`,
  mount: (el) => el.querySelector('[data-import]').addEventListener('click', () => {
    const merged = mergeStates(ctx.store.get(), incoming);
    merged.currentProfileId = p.id;
    ctx.store.replace(merged);
    toast('Profil importé.');
    ctx.navigate('/');
  }) };
}
