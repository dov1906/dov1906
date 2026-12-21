// Profil : identité, défis, rappels (fichier calendrier), apparence, données, administration, déconnexion.
import { html, raw, icon, toast, initials, dialog, confirmDialog, downloadFile, copyText } from './dom.js';
import { SLOTS, exportBackup, encodeTransfer } from '../core/store.js';
import { CITIES, cityById, cityName, countryName } from '../core/jewish.js';
import { buildIcs } from '../core/ics.js';
import { reminderText } from '../core/packs.js';
import { STATUS, streaks } from '../core/challenge.js';
import { frDate } from '../core/dates.js';
import { restoreBackup } from './welcome.js';
import { L, getLang, setLang, LANGS } from '../i18n.js';

const LANG_LABELS = { fr: 'Français', en: 'English' };

/** '13:00' → « 13 h » ou « 1 pm » ; '21:30' → « 21 h 30 » ou « 9:30 pm ». */
export function slotLabel(s) {
  const [h, m] = s.split(':').map(Number);
  const fr = `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}`;
  const h12 = h % 12 || 12;
  const en = `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
  return L(fr, en);
}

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
    return html`<li><div class="grow"><div class="row between"><b>${p?.name || c.packId}</b>${isActive ? html`<span class="chip brand">${L('Affiché', 'Shown')}</span>` : html`<button class="btn sm" data-show="${c.id}">${L('Afficher', 'Show')}</button>`}</div>
      <div class="small muted" style="margin:2px 0 8px">${L(`Depuis ${frDate(c.startDate, { weekday: false })}`, `Since ${frDate(c.startDate, { weekday: false })}`)} · ${done}/${total} · ${L('série', 'streak')} ${streaks(tl, ctx.today).current}</div>
      <div class="progress"><i style="width:${(done / total) * 100}%"></i></div></div></li>`;
  })}</ul>` : html`<p class="muted small">${L('Aucun défi en cours.', 'No challenge in progress.')}</p>`;

  return { html: html`
    <div class="card"><div class="row">
      <span class="avatar" style="width:56px;height:56px;font-size:1.4rem">${initials(profile.name)}</span>
      <div class="grow"><h1 style="font-size:1.4rem">${profile.name || L('Mon profil', 'My profile')}</h1><div class="small muted">${cityName(city)} · ${profile.timezone}</div></div>
      <button class="icon-btn" data-edit aria-label="${L('Modifier le profil', 'Edit profile')}">${icon('edit')}</button></div></div>

    <div class="section-title">${L('Mes défis', 'My challenges')}</div>
    <div class="card">${challenges}<a class="btn block" style="margin-top:12px" href="#/nouveau-defi">${icon('plus')}${L('Nouveau défi', 'New challenge')}</a></div>

    <div class="section-title">${L('Rappels quotidiens — choisis tes créneaux', 'Daily reminders — choose your times')}</div>
    <div class="card">
      <div class="slots">${SLOTS.map((s) => html`<label class="slot"><span class="time">${slotLabel(s)}</span>
        <span class="msg">${reminderText(pack, s)}</span>
        <span class="switch"><input type="checkbox" data-slot="${s}" ${profile.reminderSlots[s] ? raw('checked') : ''} aria-label="${L(`Rappel de ${s}`, `Reminder at ${slotLabel(s)}`)}"><span></span></span></label>`)}</div>
      <p class="small faint" style="margin:12px 0 14px">${L('Le contenu sort à 8 h. Les rappels passent par le calendrier de ton téléphone : ajoute le fichier, et il te prévient aux heures choisies, sauf pendant Chabbat et les fêtes. Après chaque changement, ajoute-le à nouveau.', 'The content is released at 8 am. Reminders go through your phone’s calendar: add the file, and it will alert you at the times you chose, except during Shabbat and the holidays. After each change, add it again.')}</p>
      <button class="btn primary block" data-ics ${pack ? '' : raw('disabled')}>${icon('calendar')}${L('Ajouter les rappels à mon calendrier', 'Add the reminders to my calendar')}</button>
      <button class="btn ghost block" style="margin-top:6px" data-test>${icon('bell')}${L('Tester une notification', 'Test a notification')}</button>
      <p class="tiny faint" style="margin-top:8px">${L(`${enabled.length} créneau${enabled.length > 1 ? 'x' : ''} + l’annonce de 8 h. Une fois tes cinq minutes faites, les rappels restants du jour peuvent simplement être ignorés ; le fichier suivant n’inclura plus les jours déjà faits.`, `${enabled.length} time${enabled.length === 1 ? '' : 's'} + the 8 am announcement. Once your five minutes are done, the day’s remaining reminders can simply be ignored; the next file will no longer include days already completed.`)}</p>
    </div>

    <div class="section-title">${L('Apparence', 'Appearance')}</div>
    <div class="card"><div class="tabs" role="tablist" style="margin:0">${[['auto', L('Automatique', 'Automatic')], ['light', L('Clair', 'Light')], ['dark', L('Sombre', 'Dark')]].map(([v, l]) => html`<button role="tab" aria-selected="${state.settings.theme === v}" data-theme="${v}">${l}</button>`)}</div></div>

    <div class="section-title">Langue / Language</div>
    <div class="card"><div class="tabs" role="tablist" style="margin:0">${LANGS.map((v) => html`<button role="tab" aria-selected="${getLang() === v}" data-lang="${v}" lang="${v}">${LANG_LABELS[v]}</button>`)}</div></div>

    <div class="section-title">${L('Mes données', 'My data')}</div>
    <div class="card stack">
      <p class="small muted" style="margin:0">${L('Tout reste sur cet appareil. Pour changer de téléphone, utilise le lien de transfert ou une sauvegarde.', 'Everything stays on this device. To move to another phone, use the transfer link or a backup.')}</p>
      <button class="btn block" data-transfer>${icon('link')}${L('Copier un lien de transfert', 'Copy a transfer link')}</button>
      <div class="row"><button class="btn grow" data-export>${icon('download')}${L('Sauvegarder', 'Back up')}</button><button class="btn grow" data-import>${icon('upload')}${L('Restaurer', 'Restore')}</button></div>
    </div>

    <div class="section-title">${L('Administration', 'Administration')}</div>
    <a class="card row" href="#/admin" style="text-decoration:none;color:inherit">${icon('settings')}<div class="grow"><b>${L('Packs, profils et rappels', 'Packs, profiles and reminders')}</b><div class="small muted">${L('Créer un pack, importer un JSON, constructeur de prompt', 'Create a pack, import a JSON file, prompt builder')}</div></div>${icon('right')}</a>

    <div class="section-title">${L('Session', 'Session')}</div>
    <button class="btn danger block lg" data-logout>${icon('logout')}${L('Déconnexion', 'Log out')}</button>
    <p class="tiny faint" style="text-align:center;margin-top:10px">${state.profiles.length > 1 ? L(`${state.profiles.length} profils sur cet appareil · `, `${state.profiles.length} profiles on this device · `) : ''}${L('Tes données restent sur l’appareil après la déconnexion.', 'Your data stays on the device after you log out.')}</p>`,
  mount: (el) => mountProfile(el, ctx) };
}

function mountProfile(el, ctx) {
  const { store, profile } = ctx;
  const upd = (fn) => store.update((d) => fn(d.profiles.find((p) => p.id === profile.id), d));

  el.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => { upd((p) => { p.activeChallengeId = b.dataset.show; }); ctx.navigate('/'); }));
  el.querySelectorAll('[data-slot]').forEach((c) => c.addEventListener('change', () => { upd((p) => { p.reminderSlots[c.dataset.slot] = c.checked; }); }));
  el.querySelectorAll('[data-theme]').forEach((b) => b.addEventListener('click', () => { store.update((d) => { d.settings.theme = b.dataset.theme; }); ctx.render(); }));
  el.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
    const l = b.dataset.lang;
    if (l === getLang()) return;
    store.update((d) => { d.settings.lang = l; }); setLang(l); ctx.render();
  }));

  el.querySelector('[data-edit]').addEventListener('click', async () => {
    const res = await dialog({ title: L('Modifier le profil', 'Edit profile'), body: html`
      <label class="field"><span>${L('Prénom', 'First name')}</span><input class="input" name="name" maxlength="40" value="${profile.name}"></label>
      <label class="field"><span>${L('Ville', 'City')}</span><select class="input" name="city">${CITIES.map((c) => html`<option value="${c.id}" ${c.id === profile.cityId ? raw('selected') : ''}>${cityName(c)} · ${countryName(c)}</option>`)}</select>
      <div class="hint">${L('Le fuseau horaire suit la ville.', 'The time zone follows the city.')}</div></label>`,
    actions: [{ label: L('Annuler', 'Cancel'), value: null, cls: 'ghost' }, { label: L('Enregistrer', 'Save'), cls: 'primary', value: (d) => ({ name: d.querySelector('[name=name]').value, city: Number(d.querySelector('[name=city]').value) }) }] });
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
    toast(L('Ouvre le fichier pour l’ajouter à ton calendrier.', 'Open the file to add it to your calendar.'));
  });

  el.querySelector('[data-test]').addEventListener('click', async () => {
    const text = reminderText(ctx.pack, '09:00');
    if (!('Notification' in window)) { toast(text); return; }
    const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (perm !== 'granted') { toast(L('Notifications refusées par le navigateur. Le calendrier, lui, fonctionne quand même.', 'Notifications are blocked by the browser. The calendar still works.')); return; }
    const reg = await navigator.serviceWorker?.getRegistration?.();
    const opts = { body: text, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'cinq-test' };
    if (reg) reg.showNotification(L('Cinq Minutes', 'Five Minutes'), opts); else new Notification(L('Cinq Minutes', 'Five Minutes'), opts);
  });

  el.querySelector('[data-export]').addEventListener('click', () => {
    downloadFile(L(`cinq-minutes-sauvegarde-${ctx.today}.json`, `five-minutes-backup-${ctx.today}.json`), exportBackup(store.get()));
    toast(L('Sauvegarde téléchargée.', 'Backup downloaded.'));
  });
  el.querySelector('[data-import]').addEventListener('click', () => restoreBackup(ctx));
  el.querySelector('[data-transfer]').addEventListener('click', async () => {
    const st = store.get();
    const p = store.currentProfile();
    const used = new Set(p.challenges.map((c) => c.packId));
    const code = await encodeTransfer({ profiles: [p], customPacks: st.customPacks.filter((x) => used.has(x.id)) });
    const link = `${new URL('./', location.href).href}#/transfert/${code}`;
    if (await copyText(link)) toast(L('Lien copié. Ouvre-le sur l’autre appareil.', 'Link copied. Open it on the other device.'));
    else dialog({ title: L('Lien de transfert', 'Transfer link'), body: html`<textarea class="input" readonly>${link}</textarea>` });
  });

  el.querySelector('[data-logout]').addEventListener('click', async () => {
    const ok = await confirmDialog(L('Déconnexion', 'Log out'), L('Voulez-vous vraiment vous déconnecter ? Ta progression reste enregistrée sur cet appareil.', 'Do you really want to log out? Your progress stays saved on this device.'), { ok: L('Oui, me déconnecter', 'Yes, log me out'), danger: true });
    if (!ok) return;
    store.update((d) => { d.currentProfileId = null; });
    ctx.navigate('/profils');
  });
}
