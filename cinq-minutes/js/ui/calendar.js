// Calendrier du défi : chaque jour coloré selon son état. Les jours passés restent lisibles.
import { html, raw, icon } from './dom.js';
import { weekday, frDate, frMonth, daysShort } from '../core/dates.js';
import { L } from '../i18n.js';
import { STATUS, stats } from '../core/challenge.js';

export function view(ctx) {
  const { timeline, pack, today } = ctx;
  if (!ctx.challenge || !pack) {
    return html`<h1 class="page-title">${L('Calendrier', 'Calendar')}</h1><div class="card empty">${icon('calendar')}<p>${L('Aucun défi en cours.', 'No challenge in progress.')}</p><a class="btn primary" href="#/nouveau-defi">${L('Choisir un pack', 'Choose a pack')}</a></div>`;
  }
  const s = stats(timeline, pack, today);
  const first = timeline[0].date;
  const last = timeline[timeline.length - 1].date;
  const months = [];
  for (const e of timeline) {
    const m = e.date.slice(0, 7);
    if (!months.length || months[months.length - 1].m !== m) months.push({ m, entries: [] });
    months[months.length - 1].entries.push(e);
  }
  const cellFor = (e) => {
    const d = e.date; const dayNum = Number(d.slice(8));
    if (e.rest) return html`<span class="cell rest" title="${frDate(d)} · ${e.rest.label}">${icon('candle')}<span class="dt">${dayNum}</span></span>`;
    const cls = e.date === today && e.status !== STATUS.COMPLETED ? 'today' : e.status;
    const label = { completed: L('fait', 'done'), missed: L('manqué', 'missed'), today: L('aujourd’hui', 'today'), locked: L('à venir', 'upcoming') }[e.status];
    const inner = html`<span class="n">${e.status === STATUS.COMPLETED ? icon('check') : e.day}</span><span class="dt">${dayNum}</span>${e.progress?.rating ? html`<span class="badge">★${e.progress.rating}</span>` : ''}`;
    return e.status === STATUS.LOCKED
      ? html`<span class="cell locked" title="${L(`Jour ${e.day}`, `Day ${e.day}`)} · ${frDate(d)} · ${label}">${inner}</span>`
      : html`<a class="cell ${cls}" href="#/jour/${e.day}" title="${L(`Jour ${e.day}`, `Day ${e.day}`)} · ${frDate(d)} · ${label}" aria-label="${L(`Jour ${e.day}`, `Day ${e.day}`)}, ${frDate(d)}, ${label}">${inner}</a>`;
  };
  const cells = months.map(({ m, entries }) => {
    const pads = (weekday(entries[0].date) + 6) % 7;
    return html`<div class="cal-month">${frMonth(entries[0].date)}</div>${Array.from({ length: pads }, () => raw('<span class="cell pad"></span>'))}${entries.map(cellFor)}`;
  });
  return html`
    <h1 class="page-title">${L('Calendrier', 'Calendar')}</h1>
    <p class="lead">${pack.name} · ${L(`du ${frDate(first, { weekday: false })} au ${frDate(last, { weekday: false, year: true })}`, `from ${frDate(first, { weekday: false })} to ${frDate(last, { weekday: false, year: true })}`)}</p>
    <div class="legend">
      <span class="chip ok">${icon('check')}${L(`${s.completed} fait${s.completed > 1 ? 's' : ''}`, `${s.completed} done`)}</span>
      <span class="chip miss">${icon('x')}${L(`${s.missed} manqué${s.missed > 1 ? 's' : ''}`, `${s.missed} missed`)}</span>
      ${pack.observes_shabbat ? html`<span class="chip rest">${icon('candle')}${L('Chabbat et fêtes', 'Shabbat and holidays')}</span>` : ''}
      <span class="chip gold">${icon('today')}${L('Aujourd’hui', 'Today')}</span>
      <span class="chip">${icon('lock')}${L('À venir', 'Upcoming')}</span>
    </div>
    <div class="card">
      <div class="cal-head">${[1, 2, 3, 4, 5, 6, 0].map((i) => daysShort()[i]).map((x) => html`<div>${x}</div>`)}</div>
      <div class="cal-grid">${cells}</div>
    </div>
    <p class="small faint" style="margin-top:14px">${L('Les jours manqués restent lisibles, mais ne se rattrapent pas. Chabbat et les fêtes ne cassent pas la série.', 'Missed days stay readable, but cannot be made up. Shabbat and holidays do not break your streak.')}</p>`;
}
