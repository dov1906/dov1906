// Profil : identité, défis, rappels (fichier calendrier), apparence, données, administration, déconnexion.
import { html, raw, icon, toast, initials, dialog, confirmDialog, downloadFile, copyText } from './dom.js';
import { SLOTS, exportBackup, encodeTransfer } from '../core/store.js';
import { CITIES, cityById } from '../core/jewish.js';
import { buildIcs } from '../core/ics.js';
import { reminderText } from '../core/packs.js';
import { STATUS, streaks } from '../core/challenge.js';
import { frDate } from '../core/dates.js';
import { restoreBackup } from './welcome.js';

export function view(ctx) {
  const { profile, pack, state } = ctx;
  const city = cityById(profile.cityId);
  const live = profile.challenges.filter((c) => c.status === 'active');
  const enabled = SLOTS.filter((s) => profile.reminderSlots[s]);

  const challenges = live.length ? html`<ul class="list">${live.map((c) => {
    const p = ctx.packs.find((x) => x.id === c.packId);
    const tl = ctx.timelineFor(c);
    const done = tl.filter((e) => e.status === STATUS.COMPLETED).length;
    const total = p?.duration_days || 30;
    const isActive = c.id === ctx.challenge?.id;
    return html`<li><div class="grow"><div class="row between"><b>${p?.name || c.packId}</b>${isActive ? html`<span class="chip brand">Affiché</span>` : html`<button class="btn sm" data-show="${c.id}">Afficher</button>`}</div>
      <div class="small muted" style="margin:2px 0 8px">Depuis ${frDate(c.startDate, { weekday: false })} · ${done}/${total} · série ${streaks(tl, ctx.today).current}</div>
      <div class="progress"><i style="width:${(done / total) * 100}%"></i></div></div></li>`;
  })}</ul>` : html`<p class="muted small">Aucun défi en cours.</p>`;

  return { html: html`
    <div class="card"><div class="row">
      <span class="avatar" style="width:56px;height:56px;font-size:1.4rem">${initials(profile.name)}</span>
      <div class="grow"><h1 style="font-size:1.4rem">${profile.name || 'Mon profil'}</h1><div class="small muted">${city.name} · ${profile.timezone}</div></div>
      <button class="icon-btn" data-edit aria-label="Modifier le profil">${icon('edit')}</button></div></div>

    <div class="section-title">Mes défis</div>
    <div class="card">${challenges}<a class="btn block" style="margin-top:12px" href="#/nouveau-defi">${icon('plus')}Nouveau défi</a></div>

    <div class="section-title">Rappels quotidiens — choisis tes créneaux</div>
    <div class="card">
      <div class="slots">${SLOTS.map((s) => html`<label class="slot"><span class="time">${s.replace(':', ' h ').replace(' 00', '')}</span>
        <span class="msg">${reminderText(pack, s)}</span>
        <span class="switch"><input type="checkbox" data-slot="${s}" ${profile.reminderSlots[s] ? raw('checked') : ''} aria-label="Rappel de ${s}"><span></span></span></label>`)}</div>
      <p class="small faint" style="margin:12px 0 14px">Le contenu sort à 8 h. Les rappels passent par le calendrier de ton téléphone : ajoute le fichier, et il te prévient aux heures choisies, sauf pendant Chabbat et les fêtes. Après chaque changement, ajoute-le à nouveau.</p>
      <button class="btn primary block" data-ics ${pack ? '' : raw('disabled')}>${icon('calendar')}Ajouter les rappels à mon calendrier</button>
      <button class="btn ghost block" style="margin-top:6px" data-test>${icon('bell')}Tester une notification</button>
      <p class="tiny faint" style="margin-top:8px">${enabled.length} créneau${enabled.length > 1 ? 'x' : ''} + l’annonce de 8 h. Une fois tes cinq minutes faites, les rappels restants du jour peuvent simplement être ignorés ; le fichier suivant n’inclura plus les jours déjà faits.</p>
    </div>

    <div class="section-title">Apparence</div>
    <div class="card"><div class="tabs" role="tablist" style="margin:0">${[['auto', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']].map(([v, l]) => html`<button role="tab" aria-selected="${state.settings.theme === v}" data-theme="${v}">${l}</button>`)}</div></div>

    <div class="section-title">Mes données</div>
    <div class="card stack">
      <p class="small muted" style="margin:0">Tout reste sur cet appareil. Pour changer de téléphone, utilise le lien de transfert ou une sauvegarde.</p>
      <button class="btn block" data-transfer>${icon('link')}Copier un lien de transfert</button>
      <div class="row"><button class="btn grow" data-export>${icon('download')}Sauvegarder</button><button class="btn grow" data-import>${icon('upload')}Restaurer</button></div>
    </div>

    <div class="section-title">Administration</div>
    <a class="card row" href="#/admin" style="text-decoration:none;color:inherit">${icon('settings')}<div class="grow"><b>Packs, profils et rappels</b><div class="small muted">Créer un pack, importer un JSON, constructeur de prompt</div></div>${icon('right')}</a>

    <div class="section-title">Session</div>
    <button class="btn danger block lg" data-logout>${icon('logout')}Déconnexion</button>
    <p class="tiny faint" style="text-align:center;margin-top:10px">${state.profiles.length > 1 ? `${state.profiles.length} profils sur cet appareil · ` : ''}Tes données restent sur l’appareil après la déconnexion.</p>`,
  mount: (el) => mountProfile(el, ctx) };
}

function mountProfile(el, ctx) {
  const { store, profile } = ctx;
  const upd = (fn) => store.update((d) => fn(d.profiles.find((p) => p.id === profile.id), d));

  el.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => { upd((p) => { p.activeChallengeId = b.dataset.show; }); ctx.navigate('/'); }));
  el.querySelectorAll('[data-slot]').forEach((c) => c.addEventListener('change', () => { upd((p) => { p.reminderSlots[c.dataset.slot] = c.checked; }); }));
  el.querySelectorAll('[data-theme]').forEach((b) => b.addEventListener('click', () => { store.update((d) => { d.settings.theme = b.dataset.theme; }); ctx.render(); }));

  el.querySelector('[data-edit]').addEventListener('click', async () => {
    const res = await dialog({ title: 'Modifier le profil', body: html`
      <label class="field"><span>Prénom</span><input class="input" name="name" maxlength="40" value="${profile.name}"></label>
      <label class="field"><span>Ville</span><select class="input" name="city">${CITIES.map((c) => html`<option value="${c.id}" ${c.id === profile.cityId ? raw('selected') : ''}>${c.name} · ${c.country}</option>`)}</select>
      <div class="hint">Le fuseau horaire suit la ville.</div></label>`,
    actions: [{ label: 'Annuler', value: null, cls: 'ghost' }, { label: 'Enregistrer', cls: 'primary', value: (d) => ({ name: d.querySelector('[name=name]').value, city: Number(d.querySelector('[name=city]').value) }) }] });
    if (!res) return;
    const city = cityById(res.city);
    upd((p) => { p.name = res.name.trim().slice(0, 40); p.cityId = city.id; p.timezone = city.tz; });
    ctx.render();
  });

  el.querySelector('[data-ics]')?.addEventListener('click', () => {
    const fresh = store.currentProfile();
    const slots = SLOTS.filter((s) => fresh.reminderSlots[s]);
    const appUrl = new URL('./', location.href).href;
    const ics = buildIcs(ctx.timeline, { pack: ctx.pack, tz: fresh.timezone, slots, cal: ctx.cal, appUrl, today: ctx.today, challengeId: ctx.challenge.id });
    downloadFile(`cinq-minutes-${ctx.pack.id}.ics`, ics, 'text/calendar');
    toast('Ouvre le fichier pour l’ajouter à ton calendrier.');
  });

  el.querySelector('[data-test]').addEventListener('click', async () => {
    const text = reminderText(ctx.pack, '09:00');
    if (!('Notification' in window)) { toast(text); return; }
    const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (perm !== 'granted') { toast('Notifications refusées par le navigateur. Le calendrier, lui, fonctionne quand même.'); return; }
    const reg = await navigator.serviceWorker?.getRegistration?.();
    const opts = { body: text, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'cinq-test' };
    if (reg) reg.showNotification('Cinq Minutes', opts); else new Notification('Cinq Minutes', opts);
  });

  el.querySelector('[data-export]').addEventListener('click', () => {
    downloadFile(`cinq-minutes-sauvegarde-${ctx.today}.json`, exportBackup(store.get()));
    toast('Sauvegarde téléchargée.');
  });
  el.querySelector('[data-import]').addEventListener('click', () => restoreBackup(ctx));
  el.querySelector('[data-transfer]').addEventListener('click', async () => {
    const st = store.get();
    const p = store.currentProfile();
    const used = new Set(p.challenges.map((c) => c.packId));
    const code = await encodeTransfer({ profiles: [p], customPacks: st.customPacks.filter((x) => used.has(x.id)) });
    const link = `${new URL('./', location.href).href}#/transfert/${code}`;
    if (await copyText(link)) toast('Lien copié. Ouvre-le sur l’autre appareil.');
    else dialog({ title: 'Lien de transfert', body: html`<textarea class="input" readonly>${link}</textarea>` });
  });

  el.querySelector('[data-logout]').addEventListener('click', async () => {
    const ok = await confirmDialog('Déconnexion', 'Voulez-vous vraiment vous déconnecter ? Ta progression reste enregistrée sur cet appareil.', { ok: 'Oui, me déconnecter', danger: true });
    if (!ok) return;
    store.update((d) => { d.currentProfileId = null; });
    ctx.navigate('/profils');
  });
}
