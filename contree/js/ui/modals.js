// Fenêtres : fin de donne, fin de partie, feuille de marque, dernier pli, menu.
import { h } from './dom.js';
import { teamOf, SUIT_SYMBOLS } from '../engine/cards.js';
import { bidLabel } from '../engine/ruleset.js';
import { cardUrl } from './cards-svg.js';
import { getSettings } from './settings.js';
import { suitIcon } from './table.js';
import { sfx } from './sounds.js';
import { confetti } from './confetti.js';

let current = null;

export function closeModal() {
  if (current) { current.back.remove(); current.onClose?.(); current = null; }
}

export function openModal(content, { dismissable = true, onClose = null, cls = '' } = {}) {
  closeModal();
  const modal = h('div.modal' + (cls ? '.' + cls : ''), content);
  const back = h('div.modal-back', modal);
  if (dismissable) back.addEventListener('click', (e) => { if (e.target === back) closeModal(); });
  document.body.append(back);
  current = { back, modal, onClose };
  return current;
}

const SEATS = ['Sud', 'Ouest', 'Nord', 'Est'];

function contractText(c, name) {
  const coef = c.coef === 2 ? ' · contré' : c.coef === 4 ? ' · surcontré' : '';
  return `${bidLabel(c.value)} ${suitIcon(c.suit, 18)} par ${name(c.seat)}${coef}`;
}

/* ---------------- Fin de donne ---------------- */

export function showSummary(v, mySeat, { onContinue, isOnline, name, extra = null }) {
  const r = v.lastResult;
  const my = teamOf(mySeat);
  if (r.passed) return showPassed(v, { onContinue, extra });
  const usTook = r.takerTeam === my;
  const good = r.made === usTook;
  const title = r.made ? (usTook ? 'Contrat réussi !' : 'Ils ont réussi') : (usTook ? 'Chuté…' : 'Ils ont chuté !');
  const badges = h('div.badges');
  if (r.capot !== null) badges.append(h('span.badge', r.capot === my ? 'Capot pour nous' : 'Capot adverse'));
  if (r.generale) badges.append(h('span.badge', 'Générale !'));
  if (r.belote) badges.append(h('span.badge', { style: { background: '#ff7ad9', color: '#fff' } }, `Belote ${r.belote.team === my ? 'pour nous' : 'adverse'}`));
  if (r.contract.coef > 1) badges.append(h('span.badge', { style: { background: 'var(--red)', color: '#fff' } }, r.contract.coef === 2 ? 'Contré' : 'Surcontré'));

  const row = (label, a, b, cls = '') => h('tr' + (cls ? '.' + cls : ''), h('td', label), h('td.num.us', String(a)), h('td.num.them', String(b)));
  const pts = r.cardPoints, sc = r.score, tot = r.totals;
  const bel = [0, 0];
  if (r.belote) bel[r.belote.team] = 20;
  const table = h('table.grid.score-table',
    h('thead', h('tr', h('th', ''), h('th.num.us', 'Nous'), h('th.num.them', 'Eux'))),
    h('tbody',
      row('Points des plis', pts[my], pts[1 - my]),
      row('Plis', r.tricksWon[my], r.tricksWon[1 - my]),
      bel[0] + bel[1] ? row('Belote', bel[my], bel[1 - my]) : null,
      row('Marque de la donne', sc[my], sc[1 - my]),
      row('Total', tot[my], tot[1 - my], 'total')));

  const waiting = h('div.waiting');
  const btn = h('button.btn.primary.block', { on: { click: () => { btn.disabled = true; btn.textContent = isOnline ? 'En attente des autres joueurs…' : 'Distribution…'; onContinue(); } } }, v.winner !== null ? 'Voir le résultat' : 'Donne suivante');
  const content = h('div.summary',
    h('h2', { class: good ? 'result-made' : 'result-fail' }, title),
    h('div.contract-line', { html: contractText(r.contract, name) }),
    badges,
    table,
    extra,
    waiting,
    h('div.actions', btn));
  const m = openModal(content, { dismissable: false });
  m.update = (view) => {
    if (!view.awaitingReady) return;
    const others = view.awaitingReady.filter((s) => s !== mySeat);
    waiting.textContent = others.length && btn.disabled ? `En attente de ${others.map(name).join(', ')}…` : '';
  };
  showSummary.update = (view) => current === m && m.update(view);
  m.update(v);
}

/** Série de donnes fixées : tout le monde a passé, la donne vaut 0. */
function showPassed(v, { onContinue, extra }) {
  const btn = h('button.btn.primary.block', { on: { click: () => { btn.disabled = true; btn.textContent = 'Distribution…'; onContinue(); } } }, v.winner !== null ? 'Voir le résultat' : 'Donne suivante');
  const content = h('div.summary',
    h('h2', 'Tout le monde passe'),
    h('div.sub', 'Personne n\'a pris : la donne vaut 0 pour les deux camps.'),
    extra,
    h('div.actions', btn));
  const m = openModal(content, { dismissable: false });
  m.update = () => {};
  showSummary.update = () => {};
}

/* ---------------- Fin de partie ---------------- */

export function showGameOver(v, mySeat, { canRestart, onRestart, onExit }) {
  const my = teamOf(mySeat);
  const won = v.winner === my;
  if (won) { sfx.win(); confetti(); } else sfx.lose();
  const content = h('div',
    h('div', { style: { fontSize: '3.2rem', textAlign: 'center' } }, won ? '🏆' : '🃏'),
    h('h2', { class: won ? 'result-made' : 'result-fail' }, won ? 'Victoire !' : 'Défaite'),
    h('div.sub', won ? 'Belle partie, bien joué.' : 'La revanche ?'),
    h('table.grid.score-table',
      h('tbody',
        h('tr.total', h('td', 'Score final'), h('td.num.us', String(v.scores[my])), h('td.num.them', String(v.scores[1 - my]))))),
    h('div.actions',
      canRestart ? h('button.btn.primary.block', { on: { click: () => { closeModal(); onRestart(); } } }, 'Rejouer') : h('div.muted.small', { style: { textAlign: 'center' } }, 'L\'hôte peut relancer une partie.'),
      h('button.btn.block', { on: { click: () => { closeModal(); onExit(); } } }, 'Retour au menu')));
  openModal(content, { dismissable: false });
}

/* ---------------- Feuille de marque ---------------- */

export function showScoreSheet(v, mySeat) {
  const my = teamOf(mySeat);
  const name = (s) => (v.players?.[s]?.name && s !== mySeat ? v.players[s].name : s === mySeat ? 'Vous' : SEATS[s]);
  const rows = v.history.map((r) => r.passed ? h('tr',
    h('td', String(r.handNo)), h('td.muted', 'Tout le monde passe'), h('td', ''), h('td.num.us', '0'), h('td.num.them', '0')) : h('tr',
    h('td', String(r.handNo)),
    h('td', { html: `${bidLabel(r.contract.value)} ${suitIcon(r.contract.suit, 13)}${r.contract.coef > 1 ? ' ×' + r.contract.coef : ''} <span class="muted small">${name(r.contract.seat)}</span>` }),
    h('td', { html: r.made ? '<span class="result-made">✓</span>' : '<span class="result-fail">✗</span>' }),
    h('td.num.us', String(r.score[my])),
    h('td.num.them', String(r.score[1 - my]))));
  const content = h('div',
    h('h2', 'Feuille de marque'),
    h('div.sub', v.config.deals ? `Défi en ${v.config.deals.length} donne${v.config.deals.length > 1 ? 's' : ''}` : `Partie en ${v.config.target} points`),
    v.history.length ? h('table.grid.score-table',
      h('thead', h('tr', h('th', '#'), h('th', 'Contrat'), h('th', ''), h('th.num.us', 'Nous'), h('th.num.them', 'Eux'))),
      h('tbody', ...rows,
        h('tr.total', h('td', ''), h('td', 'Total'), h('td', ''), h('td.num.us', String(v.scores[my])), h('td.num.them', String(v.scores[1 - my])))))
      : h('p.muted', { style: { textAlign: 'center' } }, 'Aucune donne terminée pour l\'instant.'),
    h('div.actions', h('button.btn.block', { on: { click: closeModal } }, 'Fermer')));
  openModal(content);
}

/* ---------------- Dernier pli ---------------- */

export function showLastTrick(v, mySeat) {
  const tricks = v.play?.tricks || [];
  if (!tricks.length) return;
  const t = tricks[tricks.length - 1];
  const name = (s) => (s === mySeat ? 'Vous' : v.players?.[s]?.name || SEATS[s]);
  const four = getSettings().fourColors;
  const content = h('div',
    h('h2', 'Dernier pli'),
    h('div.sub', `Remporté par ${name(t.winner)} · ${t.points} point${t.points > 1 ? 's' : ''}`),
    h('div.mini-cards', ...t.cards.map((c) => h('div.mc' + (c.seat === t.winner ? '.win' : ''),
      h('img', { src: cardUrl(c.card, { fourColors: four }), alt: '' }), name(c.seat)))),
    h('div.actions', h('button.btn.block', { on: { click: closeModal } }, 'Fermer')));
  openModal(content);
}

export { SUIT_SYMBOLS };
