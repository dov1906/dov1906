// Écran « Aujourd'hui » et lecture d'un jour.
import { html, raw, icon, prose, inline, toast, catClass, $ } from './dom.js';
import { situation, streaks, milestoneReached, STATUS } from '../core/challenge.js';
import { dayContent, readingMinutes } from '../core/packs.js';
import { frDate, weekday, addDays, daysShort } from '../core/dates.js';
import { L } from '../i18n.js';

const ratingLabels = () => ['', L('Pas pour moi', 'Not for me'), L('Bof', 'So-so'), L('Correct', 'Okay'), L('Bien', 'Good'), L('Excellent', 'Excellent')];

function ring(done, total) {
  const r = 27; const c = 2 * Math.PI * r; const pct = total ? done / total : 0;
  return html`<div class="ring" aria-label="${L(`${done} jours faits sur ${total}`, `${done} of ${total} days done`)}">
    <svg viewBox="0 0 64 64"><circle class="track" cx="32" cy="32" r="${r}" fill="none" stroke-width="7"/>
    <circle class="value" cx="32" cy="32" r="${r}" fill="none" stroke-width="7" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}"/></svg>
    <b><span>${done}<small>/ ${total}</small></span></b></div>`;
}

function streakChip(n) {
  return html`<span class="streak ${n ? '' : 'zero'}" title="${L('Série en cours', 'Current streak')}">${icon('flame')}${n ? L(`${n} jour${n > 1 ? 's' : ''} de suite`, `${n}-day streak`) : L('Nouvelle série à lancer', 'A new streak to start')}</span>`;
}

function weekStrip(ctx) {
  const { today, timeline } = ctx;
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  const byDate = new Map(timeline.map((e) => [e.date, e]));
  const cells = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const e = byDate.get(d);
    const st = !e ? 'out' : e.rest ? 'rest' : e.status;
    const inner = st === 'completed' ? icon('check') : st === 'rest' ? icon('candle') : st === 'missed' ? icon('x') : e && !e.rest ? e.day : '·';
    const tag = e && !e.rest && st !== 'locked' ? 'a' : 'span';
    cells.push(raw(`<${tag} class="d ${st}${d === today ? ' is-today' : ''}" ${tag === 'a' ? `href="#/jour/${e.day}"` : ''} title="${frDate(d)}">
      <span>${daysShort()[weekday(d)]}</span><span class="dot">${inner}</span></${tag}>`));
  }
  return html`<div class="week" aria-label="${L('Cette semaine', 'This week')}">${cells}</div>`;
}

function header(ctx, subtitle) {
  const { timeline, today, pack, profile, store } = ctx;
  const done = timeline.filter((e) => e.status === STATUS.COMPLETED).length;
  const { current } = streaks(timeline, today);
  const live = profile.challenges.filter((c) => c.status === 'active');
  const switcher = live.length > 1 ? html`<select class="input" style="min-height:36px;padding:4px 10px;width:auto;font-size:.85rem" data-switch aria-label="${L('Changer de pack', 'Switch pack')}">
      ${live.map((c) => { const p = ctx.packs.find((x) => x.id === c.packId); return html`<option value="${c.id}" ${c.id === ctx.challenge.id ? raw('selected') : ''}>${p?.name || c.packId}</option>`; })}
    </select>` : html`<span class="chip brand">${pack.name}</span>`;
  return html`<div class="hello">${ring(done, pack.duration_days)}
    <div class="grow"><div class="row wrap" style="gap:8px;margin-bottom:6px">${switcher}</div>
    <h1>${subtitle}</h1>${streakChip(current)}</div></div>${weekStrip(ctx)}`;
}

function mountSwitch(el, ctx) {
  el.querySelector('[data-switch]')?.addEventListener('change', (e) => {
    ctx.store.update((d) => { d.profiles.find((p) => p.id === ctx.profile.id).activeChallengeId = e.target.value; });
    ctx.render();
  });
}

export function view(ctx) {
  const { challenge, pack, timeline, today } = ctx;
  if (!challenge || !pack) {
    return html`<div class="card hero-state rise">
      <div class="big-icon" style="background:var(--brand-soft);color:var(--brand)">${icon('book')}</div>
      <h2>${L('Aucun défi en cours', 'No challenge in progress')}</h2><p class="muted">${L('Choisis un pack pour recevoir ton contenu chaque matin à 8 h.', 'Choose a pack to receive your content every morning at 8 am.')}</p>
      <a class="btn primary lg" href="#/nouveau-defi">${icon('plus')}${L('Choisir un pack', 'Choose a pack')}</a></div>`;
  }
  const sit = situation(timeline, today);
  if (sit.phase === 'active') return lessonPage(ctx, sit.entry, true);
  let body;
  if (sit.phase === 'upcoming') {
    body = html`<div class="card hero-state rise">
      <div class="big-icon" style="background:var(--gold-soft);color:var(--gold)">${icon('clock')}</div>
      <h2>${sit.startsIn === 1 ? L('Le défi commence demain', 'The challenge starts tomorrow') : L(`Le défi commence ${frDate(sit.first)}`, `The challenge starts on ${frDate(sit.first)}`)}</h2>
      <p class="muted">${L('Le premier contenu sort à 8 h. Ajoute les rappels à ton calendrier pour ne pas le manquer.', 'The first content is released at 8 am. Add the reminders to your calendar so you don’t miss it.')}</p>
      <a class="btn primary" href="#/profil">${icon('bell')}${L('Régler mes rappels', 'Set my reminders')}</a></div>`;
  } else if (sit.phase === 'rest') {
    const shabbat = sit.entry.rest.kind === 'shabbat';
    body = html`<div class="card hero-state rise">
      <div class="big-icon" style="background:var(--rest-soft);color:var(--rest)">${icon('candle')}</div>
      <h2>${shabbat ? L('Chabbat Chalom', 'Shabbat Shalom') : `${sit.entry.rest.label} · ${L('Hag saméah', 'Chag Sameach')}`}</h2>
      <p class="muted">${L('Pas de contenu aujourd’hui. Ta série est préservée et rien n’est à rattraper.', 'No content today. Your streak is safe and there is nothing to catch up on.')}</p>
      ${sit.next ? html`<p class="small faint">${L(`Prochain contenu : ${frDate(sit.next.date)} à 8 h (jour ${sit.next.day}).`, `Next content: ${frDate(sit.next.date)} at 8 am (day ${sit.next.day}).`)}</p>` : ''}</div>`;
  } else {
    const st = ctx.timeline.filter((e) => e.status === STATUS.COMPLETED).length;
    body = html`<div class="card hero-state rise">
      <div class="big-icon" style="background:var(--ok-soft);color:var(--ok)">${icon('sparkle')}</div>
      <h2>${L('Défi terminé', 'Challenge complete')}</h2>
      <p class="muted">${L(`${st} jour${st > 1 ? 's' : ''} sur ${pack.duration_days}. Tes notes montrent maintenant ce qui te parle vraiment.`, `${st} of ${pack.duration_days} days. Your ratings now show what truly speaks to you.`)}</p>
      <div class="row wrap" style="justify-content:center"><a class="btn primary" href="#/stats">${icon('chart')}${L('Voir mon bilan', 'See my summary')}</a>
      <a class="btn" href="#/nouveau-defi">${icon('plus')}${L('Nouveau défi', 'New challenge')}</a></div></div>`;
  }
  const subtitle = { upcoming: L('Bientôt', 'Coming soon'), rest: L('Jour de repos', 'Rest day'), finished: L('Bilan', 'Summary') }[sit.phase];
  return { html: html`${header(ctx, subtitle)}${body}`, mount: (el) => mountSwitch(el, ctx) };
}

export function dayView(ctx, n) {
  if (!ctx.challenge || !ctx.pack) return view(ctx);
  const entry = ctx.timeline.find((e) => e.day === n);
  if (!entry) return html`<div class="card empty">${icon('info')}<p>${L('Ce jour n’existe pas dans ce défi.', 'This day does not exist in this challenge.')}</p><a class="btn" href="#/">${L('Retour', 'Back')}</a></div>`;
  return lessonPage(ctx, entry, entry.date === ctx.today);
}

function lessonPage(ctx, entry, isToday) {
  const { pack, today } = ctx;
  const day = dayContent(pack, entry.day);
  const head = isToday ? header(ctx, L(`Jour ${entry.day} sur ${pack.duration_days}`, `Day ${entry.day} of ${pack.duration_days}`)) : html`
    <div class="row between" style="margin-bottom:12px"><a class="btn ghost sm" href="#/calendrier">${icon('left')}${L('Calendrier', 'Calendar')}</a>
    <span class="chip">${frDate(entry.date)}</span></div>`;

  if (entry.status === STATUS.LOCKED) {
    return html`${head}<div class="card hero-state">
      <div class="big-icon" style="background:var(--lock-soft);color:var(--ink-3)">${icon('lock')}</div>
      <h2>${L(`Jour ${entry.day}`, `Day ${entry.day}`)}</h2><p class="muted">${L(`Ce contenu sortira ${frDate(entry.date)} à 8 h.`, `This content will be released on ${frDate(entry.date)} at 8 am.`)}</p></div>`;
  }
  if (!day) {
    return html`${head}<div class="card empty">${icon('file')}<p>${L(`Le contenu du jour ${entry.day} n’a pas encore été ajouté à ce pack.`, `The content for day ${entry.day} has not been added to this pack yet.`)}</p>
      <a class="btn" href="#/admin/pack/${pack.id}">${L('Compléter le pack', 'Complete the pack')}</a></div>`;
  }

  let banner = '';
  if (entry.status === STATUS.MISSED) banner = html`<div class="banner miss">${icon('info')}<div><b>${L('Jour manqué.', 'Missed day.')}</b> ${L('Tu peux le lire tranquillement ; il ne compte plus dans la série (pas de rattrapage).', 'You can still read it at your own pace; it no longer counts toward your streak (no catching up).')}</div></div>`;
  else if (entry.status === STATUS.COMPLETED && !isToday) banner = html`<div class="banner ok">${icon('check')}<div>${L(`Fait ${frDate(entry.progress?.date || entry.date)}.`, `Done on ${frDate(entry.progress?.date || entry.date)}.`)}</div></div>`;

  const sections = [
    day.reflection_question && html`<section class="sec q"><h3>${icon('question')}${pack.question_label}</h3><p>${inline(day.reflection_question)}</p></section>`,
    day.mini_action && html`<section class="sec a"><h3>${icon('target')}${pack.action_label}</h3><p>${inline(day.mini_action)}</p></section>`,
    day.practical_takeaway && html`<section class="sec t"><h3>${icon('key')}${pack.takeaway_label}</h3><p>${inline(day.practical_takeaway)}</p></section>`,
  ];

  const prev = ctx.timeline.find((e) => e.day === entry.day - 1);
  const next = ctx.timeline.find((e) => e.day === entry.day + 1 && e.status !== STATUS.LOCKED);

  const article = html`<article class="card lesson rise">
    <div class="lesson-head">
      <div class="meta"><span class="chip brand">${L(`Jour ${entry.day}/${pack.duration_days}`, `Day ${entry.day}/${pack.duration_days}`)}</span>
        ${day.category ? html`<span class="chip ${catClass(day.category)}">${day.category}</span>` : ''}
        <span class="chip">${icon('clock')}≈ ${readingMinutes(day)} min</span></div>
      <h2>${day.title}</h2>
      ${day.source_inspiration ? html`<div class="source">${icon('book')}<span>${day.source_inspiration}</span></div>` : ''}
    </div>
    ${day.image_url ? html`<figure><img src="${day.image_url}" alt="" loading="lazy" referrerpolicy="no-referrer"></figure>` : ''}
    <div class="prose">${prose(day.main_text)}</div>
    ${sections}
    <div class="lesson-tools">
      <button class="icon-btn" data-text="-1" aria-label="${L('Texte plus petit', 'Smaller text')}" title="${L('Texte plus petit', 'Smaller text')}">${icon('text')}<span class="sr-only">-</span></button>
      <button class="btn ghost sm" data-text="1" aria-label="${L('Texte plus grand', 'Larger text')}">A+</button>
      <span class="spacer grow"></span>
      <button class="btn ghost sm" data-share>${icon('whatsapp')}${L('Partager', 'Share')}</button>
    </div>
  </article>`;

  const action = entry.status === STATUS.TODAY
    ? html`<div class="done-bar"><button class="btn primary lg block" data-done>${icon('check')}${L('J’ai fait mes 5 minutes', 'I did my 5 minutes')}</button></div>`
    : entry.status === STATUS.COMPLETED ? ratingCard(entry) : '';

  const nav = html`<div class="row between" style="margin-top:16px">
    ${prev ? html`<a class="btn ghost sm" href="#/jour/${prev.day}">${icon('left')}${L(`Jour ${prev.day}`, `Day ${prev.day}`)}</a>` : html`<span></span>`}
    ${next ? html`<a class="btn ghost sm" href="#/jour/${next.day}">${L(`Jour ${next.day}`, `Day ${next.day}`)}${icon('right')}</a>` : ''}</div>`;

  return { html: html`${head}${banner}${article}${action}${nav}`, mount: (el) => mountLesson(el, ctx, entry, day) };
}

function ratingCard(entry) {
  const p = entry.progress || {};
  const locked = !!p.rating;
  const RATING_LABELS = ratingLabels();
  return html`<section class="card rate rise" id="rate" style="margin-top:16px">
    <h3>${locked ? L('Ta note', 'Your rating') : L('Comment était ce contenu ?', 'How was this content?')}</h3>
    <p class="small muted">${locked ? L('La note se donne une seule fois.', 'A rating can only be given once.') : L('Une note, une seule fois. Elle sert à comprendre ce qui te parle.', 'One rating, given once. It helps show what speaks to you.')}</p>
    <div class="stars ${locked ? 'locked' : ''}" role="radiogroup" aria-label="${L('Note de 1 à 5', 'Rating from 1 to 5')}">
      ${[1, 2, 3, 4, 5].map((n) => html`<button type="button" role="radio" aria-checked="${p.rating === n}" aria-label="${n} – ${RATING_LABELS[n]}" data-star="${n}" class="${p.rating >= n ? 'on' : ''}" ${locked ? raw('disabled') : ''}>${icon('star')}</button>`)}
    </div>
    <div class="star-label" data-star-label>${locked ? RATING_LABELS[p.rating] : ''}</div>
    ${locked
      ? (p.feedback ? html`<blockquote class="quote" style="text-align:left;margin-top:12px"><span class="tiny faint">${L('Ton avis', 'Your feedback')}</span><p>${p.feedback}</p></blockquote>` : '')
      : html`<div data-feedback hidden style="text-align:left;margin-top:12px">
          <label class="field"><span>${L('Qu’est-ce qui t’a parlé ? Qu’est-ce qui t’a moins plu ?', 'What resonated with you? What worked less well?')} <span class="faint">${L('(facultatif)', '(optional)')}</span></span>
          <textarea class="input" maxlength="1500" data-fb></textarea></label>
          <button class="btn primary block" data-save-rating>${L('Enregistrer ma note', 'Save my rating')}</button></div>`}
  </section>`;
}

function mountLesson(el, ctx, entry, day) {
  mountSwitch(el, ctx);
  const { store, profile, challenge, pack } = ctx;
  const mutateProgress = (fn) => store.update((d) => {
    const ch = d.profiles.find((p) => p.id === profile.id).challenges.find((c) => c.id === challenge.id);
    ch.progress[entry.day] = fn({ ...(ch.progress[entry.day] || {}) });
  });

  el.querySelectorAll('[data-text]').forEach((b) => b.addEventListener('click', () => {
    const steps = [0.9, 1, 1.12, 1.25, 1.4];
    const cur = store.get().settings.textSize || 1;
    const i = Math.max(0, Math.min(steps.length - 1, steps.indexOf(steps.reduce((a, s) => (Math.abs(s - cur) < Math.abs(a - cur) ? s : a))) + Number(b.dataset.text)));
    store.update((d) => { d.settings.textSize = steps[i]; });
    document.documentElement.style.setProperty('--text-scale', String(steps[i]));
  }));

  el.querySelector('[data-share]')?.addEventListener('click', async () => {
    const url = new URL('./', location.href).href;
    const first = String(day.main_text).replace(/\*\*/g, '').split(/(?<=[.!?])\s/)[0];
    const text = L(`${day.title}\n\n${first}\n\nCinq minutes par jour : ${url}`, `${day.title}\n\n${first}\n\nFive minutes a day: ${url}`);
    if (navigator.share) { try { await navigator.share({ title: day.title, text, url }); return; } catch { /* annulé */ } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  });

  el.querySelector('[data-done]')?.addEventListener('click', () => {
    // On revérifie : la journée a pu changer depuis l'ouverture de la page.
    const fresh = ctx.render && entry.date === ctx.today;
    if (!fresh) { toast(L('La journée a changé. Ce jour ne peut plus être validé.', 'The day has changed. This day can no longer be marked as done.')); ctx.render(); return; }
    mutateProgress((p) => ({ ...p, completedAt: new Date().toISOString(), date: entry.date }));
    const fresh2 = ctx.timelineFor(store.activeChallenge(store.currentProfile()));
    const { current } = streaks(fresh2, ctx.today);
    celebrate(current, entry.day, pack.duration_days).then(() => {
      ctx.render();
      setTimeout(() => document.getElementById('rate')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    });
  });

  const stars = el.querySelectorAll('[data-star]');
  if (stars.length && !entry.progress?.rating) {
    let chosen = 0;
    const label = el.querySelector('[data-star-label]');
    const RATING_LABELS = ratingLabels();
    const paint = (n) => stars.forEach((s) => { s.classList.toggle('on', Number(s.dataset.star) <= n); s.setAttribute('aria-checked', String(Number(s.dataset.star) === n)); });
    stars.forEach((s) => {
      s.addEventListener('mouseenter', () => { paint(Number(s.dataset.star)); label.textContent = RATING_LABELS[s.dataset.star]; });
      s.addEventListener('mouseleave', () => { paint(chosen); label.textContent = RATING_LABELS[chosen] || ''; });
      s.addEventListener('click', () => {
        chosen = Number(s.dataset.star); paint(chosen); label.textContent = RATING_LABELS[chosen];
        const fb = el.querySelector('[data-feedback]'); fb.hidden = false; fb.querySelector('textarea').focus({ preventScroll: true });
      });
    });
    el.querySelector('[data-save-rating]')?.addEventListener('click', () => {
      if (!chosen) return;
      const text = el.querySelector('[data-fb]').value.trim();
      mutateProgress((p) => (p.rating ? p : { ...p, rating: chosen, feedback: text || null, ratedAt: new Date().toISOString() }));
      toast(L('Merci. Note enregistrée.', 'Thank you. Rating saved.'));
      ctx.render();
    });
  }
}

function celebrate(streak, day, total) {
  return new Promise((resolve) => {
    const m = milestoneReached(streak);
    const box = document.createElement('div');
    box.className = 'celebrate'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', L('Jour validé', 'Day completed'));
    box.innerHTML = String(html`<div class="box">
      <div class="check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
      <h2>${m ? m.label : L('C’est fait.', 'Done.')}</h2>
      <p class="muted">${m ? m.text : day === total ? L('Le dernier jour du défi.', 'The last day of the challenge.') : L('Cinq minutes, chaque jour. Les rappels du jour s’arrêtent ici.', 'Five minutes, every day. Today’s reminders stop here.')}</p>
      <p class="streak" style="justify-content:center;margin:14px 0 20px">${icon('flame')}${L(`${streak} jour${streak > 1 ? 's' : ''} de suite`, `${streak}-day streak`)}</p>
      <button class="btn primary lg block" data-ok>${L('Noter ce contenu', 'Rate this content')}</button></div>`);
    document.body.append(box);
    sparks();
    const close = () => { box.remove(); resolve(); };
    box.querySelector('[data-ok]').addEventListener('click', close);
    box.querySelector('[data-ok]').focus();
  });
}

function sparks() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['var(--gold)', 'var(--ok)', 'var(--brand)', 'var(--rest)'];
  const cx = innerWidth / 2; const cy = innerHeight / 2 - 60;
  for (let i = 0; i < 26; i++) {
    const s = document.createElement('i');
    s.className = 'spark';
    const a = (i / 26) * Math.PI * 2; const d = 90 + Math.random() * 110;
    s.style.cssText = `left:${cx}px;top:${cy}px;background:${colors[i % 4]};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d + 40}px`;
    document.body.append(s);
    setTimeout(() => s.remove(), 1200);
  }
}
