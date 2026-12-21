// Bilan : régularité, séries, notes par catégorie, avis.
import { html, icon, catClass } from './dom.js';
import { stats, insight } from '../core/challenge.js';
import { frDate } from '../core/dates.js';

const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)} %`);
const num = (x) => (x == null ? '—' : x.toFixed(1).replace('.', ','));

export function view(ctx) {
  const { pack, timeline, today } = ctx;
  if (!ctx.challenge || !pack) {
    return html`<h1 class="page-title">Statistiques</h1><div class="card empty">${icon('chart')}<p>Les statistiques apparaîtront avec ton premier défi.</p></div>`;
  }
  const s = stats(timeline, pack, today);
  const kpis = html`<div class="kpis">
    <div class="kpi ok">${icon('check')}<div class="v">${pct(s.completionRate)}</div><div class="l">Régularité (${s.completed}/${s.completed + s.missed})</div></div>
    <div class="kpi gold">${icon('flame')}<div class="v">${s.current}</div><div class="l">Série en cours</div></div>
    <div class="kpi ind">${icon('sparkle')}<div class="v">${s.longest}</div><div class="l">Meilleure série</div></div>
    <div class="kpi rest">${icon('star')}<div class="v">${num(s.averageRating)}</div><div class="l">Note moyenne${s.ratedCount ? ` (${s.ratedCount})` : ''}</div></div>
  </div>`;

  const bars = s.categories.length ? html`<div class="card"><div class="bars">${s.categories.map((c) => html`
      <div class="bar ${c.average >= 4 ? 'good' : c.average < 3 ? 'low' : ''}">
        <div class="top"><span><span class="chip ${catClass(c.category)}">${c.category}</span></span><b>${num(c.average)}<span class="faint small"> · ${c.count} note${c.count > 1 ? 's' : ''}</span></b></div>
        <div class="track"><div class="fill" style="width:${(c.average / 5) * 100}%"></div></div></div>`)}</div></div>`
    : html`<div class="card empty small">Note tes premiers contenus pour voir ce qui te parle.</div>`;

  const fav = s.favorites.length || s.lowest.length ? html`<div class="row wrap" style="align-items:stretch">
      ${s.favorites.length ? html`<div class="card grow" style="min-width:220px;margin-top:14px"><div class="section-title" style="margin-top:0">Ce que tu préfères</div>${s.favorites.map((c) => html`<div class="row between small" style="padding:4px 0"><span>${c.category}</span><b>${num(c.average)}</b></div>`)}</div>` : ''}
      ${s.lowest.length ? html`<div class="card grow" style="min-width:220px;margin-top:14px"><div class="section-title" style="margin-top:0">Ce qui te parle moins</div>${s.lowest.map((c) => html`<div class="row between small" style="padding:4px 0"><span>${c.category}</span><b>${num(c.average)}</b></div>`)}</div>` : ''}
    </div>` : '';

  const fb = s.feedback.length ? html`<div class="card">${s.feedback.map((f) => html`
      <blockquote class="quote"><div class="row between tiny faint"><a href="#/jour/${f.day}">Jour ${f.day} · ${f.title}</a><span>${'★'.repeat(f.rating || 0)}</span></div><p>${f.text}</p></blockquote>`)}</div>`
    : html`<div class="card empty small">Tes avis écrits apparaîtront ici.</div>`;

  return html`
    <h1 class="page-title">Statistiques</h1>
    <p class="lead">${pack.name}${s.rest ? ` · ${s.rest} jour${s.rest > 1 ? 's' : ''} de Chabbat ou de fête` : ''}</p>
    ${kpis}
    <div class="banner info" style="margin-top:16px">${icon('sparkle')}<div>${insight(s)}</div></div>
    <div class="section-title">Notes par catégorie</div>${bars}${fav}
    <div class="section-title">Tes avis</div>${fb}
    <p class="tiny faint" style="margin-top:14px">Calculé le ${frDate(today)}. Les jours de repos ne comptent ni pour ni contre.</p>`;
}
