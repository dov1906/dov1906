// Écran « Aujourd'hui » et lecture d'un jour.
import { html, raw, icon, prose, inline, toast, catClass, $ } from './dom.js';
import { situation, streaks, milestoneReached, STATUS } from '../core/challenge.js';
import { dayContent, readingMinutes } from '../core/packs.js';
import { frDate, weekday, addDays, DAYS_SHORT } from '../core/dates.js';

const RATING_LABELS = ['', 'Pas pour moi', 'Bof', 'Correct', 'Bien', 'Excellent'];

function ring(done, total) {
  const r = 27; const c = 2 * Math.PI * r; const pct = total ? done / total : 0;
  return html`<div class="ring" aria-label="${done} jours faits sur ${total}">
    <svg viewBox="0 0 64 64"><circle class="track" cx="32" cy="32" r="${r}" fill="none" stroke-width="7"/>
    <circle class="value" cx="32" cy="32" r="${r}" fill="none" stroke-width="7" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}"/></svg>
    <b><span>${done}<small>/ ${total}</small></span></b></div>`;
}

function streakChip(n) {
  return html`<span class="streak ${n ? '' : 'zero'}" title="Série en cours">${icon('flame')}${n ? `${n} jour${n > 1 ? 's' : ''} de suite` : 'Nouvelle série à lancer'}</span>`;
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
      <span>${DAYS_SHORT[weekday(d)]}</span><span class="dot">${inner}</span></${tag}>`));
  }
  return html`<div class="week" aria-label="Cette semaine">${cells}</div>`;
}

function header(ctx, subtitle) {
  const { timeline, today, pack, profile, store } = ctx;
  const done = timeline.filter((e) => e.status === STATUS.COMPLETED).length;
  const { current } = streaks(timeline, today);
  const live = profile.challenges.filter((c) => c.status === 'active');
  const switcher = live.length > 1 ? html`<select class="input" style="min-height:36px;padding:4px 10px;width:auto;font-size:.85rem" data-switch aria-label="Changer de pack">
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
      <h2>Aucun défi en cours</h2><p class="muted">Choisis un pack pour recevoir ton contenu chaque matin à 8 h.</p>
      <a class="btn primary lg" href="#/nouveau-defi">${icon('plus')}Choisir un pack</a></div>`;
  }
  const sit = situation(timeline, today);
  if (sit.phase === 'active') return lessonPage(ctx, sit.entry, true);
  let body;
  if (sit.phase === 'upcoming') {
    body = html`<div class="card hero-state rise">
      <div class="big-icon" style="background:var(--gold-soft);color:var(--gold)">${icon('clock')}</div>
      <h2>Le défi commence ${sit.startsIn === 1 ? 'demain' : frDate(sit.first)}</h2>
      <p class="muted">Le premier contenu sort à 8 h. Ajoute les rappels à ton calendrier pour ne pas le manquer.</p>
      <a class="btn primary" href="#/profil">${icon('bell')}Régler mes rappels</a></div>`;
  } else if (sit.phase === 'rest') {
    const shabbat = sit.entry.rest.kind === 'shabbat';
    body = html`<div class="card hero-state rise">
      <div class="big-icon" style="background:var(--rest-soft);color:var(--rest)">${icon('candle')}</div>
      <h2>${shabbat ? 'Chabbat Chalom' : `${sit.entry.rest.label} · Hag saméah`}</h2>
      <p class="muted">Pas de contenu aujourd’hui. Ta série est préservée et rien n’est à rattraper.</p>
      ${sit.next ? html`<p class="small faint">Prochain contenu : ${frDate(sit.next.date)} à 8 h (jour ${sit.next.day}).</p>` : ''}</div>`;
  } else {
    const st = ctx.timeline.filter((e) => e.status === STATUS.COMPLETED).length;
    body = html`<div class="card hero-state rise">
      <div class="big-icon" style="background:var(--ok-soft);color:var(--ok)">${icon('sparkle')}</div>
      <h2>Défi terminé</h2>
      <p class="muted">${st} jour${st > 1 ? 's' : ''} sur ${pack.duration_days}. Tes notes montrent maintenant ce qui te parle vraiment.</p>
      <div class="row wrap" style="justify-content:center"><a class="btn primary" href="#/stats">${icon('chart')}Voir mon bilan</a>
      <a class="btn" href="#/nouveau-defi">${icon('plus')}Nouveau défi</a></div></div>`;
  }
  const subtitle = { upcoming: 'Bientôt', rest: 'Jour de repos', finished: 'Bilan' }[sit.phase];
  return { html: html`${header(ctx, subtitle)}${body}`, mount: (el) => mountSwitch(el, ctx) };
}

export function dayView(ctx, n) {
  if (!ctx.challenge || !ctx.pack) return view(ctx);
  const entry = ctx.timeline.find((e) => e.day === n);
  if (!entry) return html`<div class="card empty">${icon('info')}<p>Ce jour n’existe pas dans ce défi.</p><a class="btn" href="#/">Retour</a></div>`;
  return lessonPage(ctx, entry, entry.date === ctx.today);
}

function lessonPage(ctx, entry, isToday) {
  const { pack, today } = ctx;
  const day = dayContent(pack, entry.day);
  const head = isToday ? header(ctx, `Jour ${entry.day} sur ${pack.duration_days}`) : html`
    <div class="row between" style="margin-bottom:12px"><a class="btn ghost sm" href="#/calendrier">${icon('left')}Calendrier</a>
    <span class="chip">${frDate(entry.date)}</span></div>`;

  if (entry.status === STATUS.LOCKED) {
    return html`${head}<div class="card hero-state">
      <div class="big-icon" style="background:var(--lock-soft);color:var(--ink-3)">${icon('lock')}</div>
      <h2>Jour ${entry.day}</h2><p class="muted">Ce contenu sortira ${frDate(entry.date)} à 8 h.</p></div>`;
  }
  if (!day) {
    return html`${head}<div class="card empty">${icon('file')}<p>Le contenu du jour ${entry.day} n’a pas encore été ajouté à ce pack.</p>
      <a class="btn" href="#/admin/pack/${pack.id}">Compléter le pack</a></div>`;
  }

  let banner = '';
  if (entry.status === STATUS.MISSED) banner = html`<div class="banner miss">${icon('info')}<div><b>Jour manqué.</b> Tu peux le lire tranquillement ; il ne compte plus dans la série (pas de rattrapage).</div></div>`;
  else if (entry.status === STATUS.COMPLETED && !isToday) banner = html`<div class="banner ok">${icon('check')}<div>Fait ${frDate(entry.progress?.date || entry.date)}.</div></div>`;

  const sections = [
    day.reflection_question && html`<section class="sec q"><h3>${icon('question')}${pack.question_label}</h3><p>${inline(day.reflection_question)}</p></section>`,
    day.mini_action && html`<section class="sec a"><h3>${icon('target')}${pack.action_label}</h3><p>${inline(day.mini_action)}</p></section>`,
    day.practical_takeaway && html`<section class="sec t"><h3>${icon('key')}${pack.takeaway_label}</h3><p>${inline(day.practical_takeaway)}</p></section>`,
  ];

  const prev = ctx.timeline.find((e) => e.day === entry.day - 1);
  const next = ctx.timeline.find((e) => e.day === entry.day + 1 && e.status !== STATUS.LOCKED);

  const article = html`<article class="card lesson rise">
    <div class="lesson-head">
      <div class="meta"><span class="chip brand">Jour ${entry.day}/${pack.duration_days}</span>
        ${day.category ? html`<span class="chip ${catClass(day.category)}">${day.category}</span>` : ''}
        <span class="chip">${icon('clock')}≈ ${readingMinutes(day)} min</span></div>
      <h2>${day.title}</h2>
      ${day.source_inspiration ? html`<div class="source">${icon('book')}<span>${day.source_inspiration}</span></div>` : ''}
    </div>
    ${day.image_url ? html`<figure><img src="${day.image_url}" alt="" loading="lazy" referrerpolicy="no-referrer"></figure>` : ''}
    <div class="prose">${prose(day.main_text)}</div>
    ${sections}
    <div class="lesson-tools">
      <button class="icon-btn" data-text="-1" aria-label="Texte plus petit" title="Texte plus petit">${icon('text')}<span class="sr-only">-</span></button>
      <button class="btn ghost sm" data-text="1" aria-label="Texte plus grand">A+</button>
      <span class="spacer grow"></span>
      <button class="btn ghost sm" data-share>${icon('whatsapp')}Partager</button>
    </div>
  </article>`;

  const action = entry.status === STATUS.TODAY
    ? html`<div class="done-bar"><button class="btn primary lg block" data-done>${icon('check')}J’ai fait mes 5 minutes</button></div>`
    : entry.status === STATUS.COMPLETED ? ratingCard(entry) : '';

  const nav = html`<div class="row between" style="margin-top:16px">
    ${prev ? html`<a class="btn ghost sm" href="#/jour/${prev.day}">${icon('left')}Jour ${prev.day}</a>` : html`<span></span>`}
    ${next ? html`<a class="btn ghost sm" href="#/jour/${next.day}">Jour ${next.day}${icon('right')}</a>` : ''}</div>`;

  return { html: html`${head}${banner}${article}${action}${nav}`, mount: (el) => mountLesson(el, ctx, entry, day) };
}

function ratingCard(entry) {
  const p = entry.progress || {};
  const locked = !!p.rating;
  return html`<section class="card rate rise" id="rate" style="margin-top:16px">
    <h3>${locked ? 'Ta note' : 'Comment était ce contenu ?'}</h3>
    <p class="small muted">${locked ? 'La note se donne une seule fois.' : 'Une note, une seule fois. Elle sert à comprendre ce qui te parle.'}</p>
    <div class="stars ${locked ? 'locked' : ''}" role="radiogroup" aria-label="Note de 1 à 5">
      ${[1, 2, 3, 4, 5].map((n) => html`<button type="button" role="radio" aria-checked="${p.rating === n}" aria-label="${n} – ${RATING_LABELS[n]}" data-star="${n}" class="${p.rating >= n ? 'on' : ''}" ${locked ? raw('disabled') : ''}>${icon('star')}</button>`)}
    </div>
    <div class="star-label" data-star-label>${locked ? RATING_LABELS[p.rating] : ''}</div>
    ${locked
      ? (p.feedback ? html`<blockquote class="quote" style="text-align:left;margin-top:12px"><span class="tiny faint">Ton avis</span><p>${p.feedback}</p></blockquote>` : '')
      : html`<div data-feedback hidden style="text-align:left;margin-top:12px">
          <label class="field"><span>Qu’est-ce qui t’a parlé ? Qu’est-ce qui t’a moins plu ? <span class="faint">(facultatif)</span></span>
          <textarea class="input" maxlength="1500" data-fb></textarea></label>
          <button class="btn primary block" data-save-rating>Enregistrer ma note</button></div>`}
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
    const text = `${day.title}\n\n${first}\n\nCinq minutes par jour : ${url}`;
    if (navigator.share) { try { await navigator.share({ title: day.title, text, url }); return; } catch { /* annulé */ } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  });

  el.querySelector('[data-done]')?.addEventListener('click', () => {
    // On revérifie : la journée a pu changer depuis l'ouverture de la page.
    const fresh = ctx.render && entry.date === ctx.today;
    if (!fresh) { toast('La journée a changé. Ce jour ne peut plus être validé.'); ctx.render(); return; }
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
      toast('Merci. Note enregistrée.');
      ctx.render();
    });
  }
}

function celebrate(streak, day, total) {
  return new Promise((resolve) => {
    const m = milestoneReached(streak);
    const box = document.createElement('div');
    box.className = 'celebrate'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Jour validé');
    box.innerHTML = String(html`<div class="box">
      <div class="check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
      <h2>${m ? m.label : 'C’est fait.'}</h2>
      <p class="muted">${m ? m.text : day === total ? 'Le dernier jour du défi.' : 'Cinq minutes, chaque jour. Les rappels du jour s’arrêtent ici.'}</p>
      <p class="streak" style="justify-content:center;margin:14px 0 20px">${icon('flame')}${streak} jour${streak > 1 ? 's' : ''} de suite</p>
      <button class="btn primary lg block" data-ok>Noter ce contenu</button></div>`);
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
