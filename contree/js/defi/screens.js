// Écrans du défi : choix de la série, résultat, revue coup par coup avec l'analyse.
import { h, toast } from '../ui/dom.js';
import { cardUrl, suitColor, SUIT_PATHS } from '../ui/cards-svg.js';
import { getSettings } from '../ui/settings.js';
import { cardName, sortHand, teamOf } from '../engine/cards.js';
import { bidLabel } from '../engine/ruleset.js';
import { SERIES, today, lossOf, sameAction, summarize, levelOf, LEVEL_REFS, LEVELS, SCALE_MAX } from './core.js';
import { savedRun, lastRun, results, notes, saveNote } from './session.js';

const SEAT = ['Vous', 'Ouest', 'Nord', 'Est'];
const SEAT_DE = ['vous', 'Ouest', 'Nord (partenaire)', 'Est'];
const fmt = (x, d = 1) => (x === null || x === undefined || Number.isNaN(x) ? '—' : x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const signed = (x, d = 0) => (x === null || x === undefined ? '—' : (x > 0 ? '+' : x < 0 ? '−' : '') + fmt(Math.abs(x), d));
const pct = (x) => (x === null || x === undefined ? '—' : `${Math.round(100 * x)} %`);

function suitIcon(s, size = 14) {
  return `<span class="si"><svg viewBox="0 0 100 100" width="${size}" height="${size}"><path d="${SUIT_PATHS[s]}" fill="${suitColor(s, getSettings().fourColors)}"/></svg></span>`;
}
const bidHtml = (e) => (e.type === 'pass' ? 'passe' : e.type === 'contre' ? 'contre' : e.type === 'surcontre' ? 'surcontre' : `${bidLabel(e.value)} ${suitIcon(e.suit)}`);
const actionHtml = (a) => (!a ? '—' : a.type === 'play' ? cardName(a.card) : a.type === 'bid' ? `annoncer ${bidHtml(a)}` : a.type === 'pass' ? 'passer' : a.type === 'contre' ? 'contrer' : 'surcontrer');

export function dateLabel(key) {
  if (key.startsWith('libre')) return 'Série d\'entraînement';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
}

function miniCard(c, cls = '', label = null) {
  return h('div.dc' + (cls ? '.' + cls : ''), h('img', { src: cardUrl(c, { fourColors: getSettings().fourColors }), alt: cardName(c) }), label ? h('span', label) : null);
}

/* ================================================================== */
/* Choix de la série                                                    */
/* ================================================================== */

export function defiMenu({ header, onStart, onResume, onAbandon, go }) {
  const run = savedRun();
  const key = today();
  const done = results();
  const last = lastRun();
  const statusOf = (n) => done.find((r) => r.key === key && r.n === n && r.official);
  const el = h('div.screen.felt',
    h('div.wrap.defi',
      header('Défis'),
      h('div.card-panel.defi-intro',
        h('p', 'Les ', h('b', 'mêmes cartes pour tout le monde'), ' aujourd\'hui. Tu joues avec un partenaire Expert contre deux Experts.'),
        h('p', 'Pendant que tu joues, l\'Expert ', h('b', 'rejoue chaque donne à ta place'), ' et l\'analyse (le calcul de la Machine) ', h('b', 'juge chacun de tes coups'),
          ' : à la fin, tu as ta note, et tu vois coup par coup ce qui rapportait le plus. Tu peux dire quand l\'analyse se trompe.')),
      run ? h('div.card-panel',
        h('h2', played(run) >= run.n ? 'Série terminée, analyse à finir' : 'Défi en cours'),
        h('p.muted', `${run.n === 1 ? 'Problème' : run.key.startsWith('libre') ? 'Entraînement' : 'Défi'} du ${dateLabel(run.key)} · ${played(run)}/${run.n} donne${run.n > 1 ? 's' : ''} jouée${run.n > 1 ? 's' : ''}`),
        h('div.actions',
          h('button.btn.primary.block', { on: { click: onResume } }, played(run) >= run.n ? 'Voir mon résultat' : 'Reprendre'),
          h('button.btn.block', { on: { click: onAbandon } }, 'Abandonner'))) : null,
      h('div.defi-series',
        ...SERIES.map((s) => {
          const r = statusOf(s.n);
          return h('button.btn.defi-pick' + (run ? '' : (s.n === 10 ? '.primary' : '')), { on: { click: () => onStart(key, s.n) } },
            h('span.lbl', s.title, h('span.sub', s.sub)),
            r ? h('span.done', h('b', r.level), h('span', `${fmt(r.lossPerHand)} pts perdus/donne`)) : h('span.go', 'Jouer'));
        })),
      h('button.btn.block.ghost', { on: { click: () => onStart('libre-' + Date.now().toString(36), 10) } },
        'Série d\'entraînement (cartes au hasard, non classée)'),
      last ? h('button.btn.block', { style: { marginTop: '10px' }, on: { click: () => go('#/defi/revue') } }, `Revoir ma dernière série (${dateLabel(last.key)})`) : null,
      done.length ? h('div.card-panel',
        h('h2', 'Mes résultats'),
        h('table.grid.defi-hist',
          h('thead', h('tr', h('th', 'Série'), h('th', 'Niveau'), h('th.num', 'Pertes/donne'), h('th.num', 'vs Expert'))),
          h('tbody', ...done.slice(0, 12).map((r) => h('tr' + (r.official ? '' : '.muted'),
            h('td', `${dateLabel(r.key)} · ${r.n}`),
            h('td', r.level),
            h('td.num', fmt(r.lossPerHand)),
            h('td.num', r.dup === null ? '—' : signed(r.dup, 0)))))),
        h('p.muted.small', 'En gris : séries d\'entraînement ou défi rejoué (non comptés).')) : null,
      h('div.card-panel',
        h('h2', 'Comment est calculée la note'),
        h('p.small', h('b', 'Points perdus par donne'), ' : à chaque carte que tu joues, l\'analyse (le calcul de la Machine, qui ne joue pas contre toi) simule des centaines de répartitions possibles des cartes cachées et estime ce que rapporte chaque carte. Si une autre carte rapportait en moyenne 12 points de plus, tu perds 12 points sur ce coup.'),
        h('p.small', h('b', 'vs Expert'), ' : l\'Expert rejoue les mêmes donnes à ta place ; on compare vos scores. Cette mesure inclut les enchères, mais varie beaucoup sur peu de donnes.'),
        h('p.small', `Repères mesurés sur 120 donnes : la Machine perd ${LEVEL_REFS.machine} pts/donne (c'est le bruit de la mesure : deux tirages ne jouent pas toujours pareil), l'IA Expert ${LEVEL_REFS.expert}, l'IA Confirmé ${LEVEL_REFS.confirme}, l'IA Débutant ${LEVEL_REFS.debutant}. L'Expert joue en humain : il gagne plus de points que le Confirmé, sans jouer comme la Machine.`),
        h('p.small', 'Niveaux : ', LEVELS.slice(0, 4).map((l) => `${l.label} ≤ ${l.max}`).join(' · '), ' pts perdus/donne, Débutant au-delà.'),
        notesCount() ? h('button.btn.block', { on: { click: () => exportNotes() } }, `Envoyer mes remarques à Claude (${notesCount()})`) : null)));
  return el;
}

const played = (r) => r.hands.filter((x) => x.diff !== null).length;
function notesCount() { return Object.keys(notes()).length; }

/* ================================================================== */
/* Résultat                                                             */
/* ================================================================== */

/**
 * run : DefiRun actif (analyses peut-être en cours) ou null ; record : série terminée.
 */
export function defiResult({ header, run, record, go, onReplay }) {
  const box = h('div.wrap.defi');
  const el = h('div.screen.felt', box);
  const r0 = run ? run.r : record;
  if (!r0) { replace(box, header('Défi', '#/defi'), h('p.muted', 'Aucune série terminée.')); return { el, destroy: () => {} }; }
  // Les boutons sont créés une seule fois : les analyses qui arrivent ne mettent à jour que les chiffres
  // (avant, tout l'écran était reconstruit à chaque coup analysé et un appui pouvait tomber dans le vide).
  const status = h('div');
  const level = h('div');
  const metrics = h('div');
  let current = null;
  const shareBtn = h('button.btn.block', { on: { click: () => current && share(r0, current.s, current.lvl) } }, 'Partager mon résultat');
  replace(box,
    header(r0.n === 1 ? 'Problème du jour' : r0.key.startsWith('libre') ? 'Série d\'entraînement' : `Défi du ${dateLabel(r0.key)}`, '#/defi'),
    status, level, metrics,
    h('div.actions',
      h('button.btn.primary.block', { on: { click: () => go('#/defi/revue') } }, 'Revoir mes coups avec l\'analyse'),
      shareBtn,
      onReplay && r0.n > 0 ? h('button.btn.block', { on: { click: onReplay } }, 'Rejouer cette série (non classée)') : null,
      h('button.btn.block', { on: { click: () => go('#/defi') } }, 'Retour aux défis')));
  let lastKey = '';
  const render = () => {
    const r = run ? run.r : record;
    const p = run ? run.pending() : { analyses: 0, refs: 0 };
    if (run && !p.analyses && !p.refs && !r.finished) run.finish(); // archive la série (et rappelle render si abonné)
    const s = r.summary || summarize(r.hands.filter((x) => x.diff !== null));
    const waiting = p.analyses + p.refs > 0;
    const lvl = levelOf(s);
    current = { s, lvl };
    const key = JSON.stringify([p, s, waiting]);
    if (key === lastKey) return;
    lastKey = key;
    shareBtn.style.display = waiting ? 'none' : '';
    replace(status, waiting ? h('div.card-panel.center',
      h('div.spinner'),
      h('p', 'Analyse de tes coups en cours…'),
      h('p.muted.small', [p.analyses ? `${p.analyses} coup${p.analyses > 1 ? 's' : ''} à analyser` : null, p.refs ? `${p.refs} donne${p.refs > 1 ? 's' : ''} à rejouer à ta place` : null].filter(Boolean).join(' · ')),
      h('p.muted.small', 'Tu peux déjà revoir tes coups : les analyses arrivent au fur et à mesure.')) : null);
    replace(level, h('div.card-panel.center.defi-level',
      h('div.muted', waiting ? 'Note provisoire' : 'Ton niveau sur cette série'),
      h('div.big', lvl.label),
      h('p.muted', lvl.note),
      scale(s.lossPerHand)));
    replace(metrics, h('div.card-panel',
      h('table.grid.defi-metrics', h('tbody',
        metric('Points perdus au jeu de la carte', `${fmt(s.lossPerHand)} / donne`, `${plural(s.plays, 'coup')} analysé${s.plays > 1 ? 's' : ''}`),
        metric('Cartes jouées comme l\'analyse', pct(s.playAgree), s.bigMistakes ? `${s.bigMistakes} grosse${s.bigMistakes > 1 ? 's' : ''} erreur${s.bigMistakes > 1 ? 's' : ''} (≥ 20 pts)` : 'aucune grosse erreur'),
        metric('Enchères comme l\'Expert', pct(s.bidAgree), plural(s.bids, 'décision')),
        metric('Ton score (ton équipe − l\'autre)', signed(s.diff), `sur ${s.hands} donne${s.hands > 1 ? 's' : ''}`),
        metric('L\'Expert à ta place', s.refHands ? signed(s.ref) : '…', s.refHands ? `écart ${signed(s.dup, 1)} pts / donne` : 'en cours'))),
      h('p.muted.small', s.hands < 10
        ? 'Sur si peu de donnes, la note est indicative : fais le défi de 10 ou 20 donnes pour une mesure fiable.'
        : 'Le score face à l\'Expert dépend encore de la chance des cartes ; les points perdus, mesurés coup par coup, sont plus fiables.')));
  };
  render();
  const off = run?.on(() => render());
  return { el, destroy: () => off?.() };
}

export function defiReview({ header, run, record, go }) {
  const box = h('div.wrap.defi.review');
  const el = h('div.screen.felt', box);
  let all = false;
  // Une donne n'est reconstruite que si quelque chose a changé pour elle (analyse reçue, donne de
  // référence terminée), et jamais pendant qu'on écrit une remarque ou qu'on a le doigt sur l'écran.
  let blocks = [];
  const sig = (hd) => JSON.stringify([all, hd.diff, hd.refDiff, hd.decisions.length, hd.decisions.map((d) => (d.analysis ? 1 : 0)).join('')]);
  const full = () => {
    const r = run ? run.r : record;
    if (!r) { replace(box, header('Revue', '#/defi'), h('p.muted', 'Aucune série à revoir.')); return; }
    const toggle = h('div.seg',
      h('button', { 'aria-pressed': String(!all), on: { click: () => { all = false; full(); } } }, 'Mes écarts'),
      h('button', { 'aria-pressed': String(all), on: { click: () => { all = true; full(); } } }, 'Tous mes coups'));
    blocks = r.hands.map((hd, i) => ({ sig: sig(hd), el: handBlock(r, hd, i, all) || h('div') }));
    replace(box,
      header('Revue de tes coups', run ? '#/defi/resultat' : '#/defi'),
      h('div.card-panel',
        h('p.small', 'Pour chaque coup où tu t\'écartes de l\'analyse : la carte qui rapportait le plus et combien ça vaut en moyenne. ',
          'Si elle se trompe, dis-le (bouton ', h('b', 'L\'analyse se trompe'), ') et explique pourquoi : tes remarques servent à régler les IA.'),
        toggle,
        h('button.btn.block', { style: { marginTop: '10px' }, on: { click: () => exportNotes(r) } }, 'Envoyer mes remarques à Claude')),
      ...blocks.map((b) => b.el));
  };
  let busyUntil = 0, timer = null;
  const touch = () => { busyUntil = Date.now() + 900; };
  el.addEventListener('pointerdown', touch, true);
  el.addEventListener('scroll', touch, { passive: true, capture: true });
  const update = () => {
    clearTimeout(timer);
    if (Date.now() < busyUntil || document.activeElement?.matches('textarea')) { timer = setTimeout(update, 700); return; }
    const r = run.r;
    r.hands.forEach((hd, i) => {
      const b = blocks[i];
      if (!b) return;
      const s = sig(hd);
      if (s === b.sig) return;
      const next = handBlock(r, hd, i, all) || h('div');
      b.el.replaceWith(next);
      b.el = next; b.sig = s;
    });
  };
  full();
  const off = run?.on(update);
  return { el, destroy: () => { off?.(); clearTimeout(timer); } };
}

/** replaceChildren sans les enfants absents (null, false). */
function replace(el, ...kids) { el.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); }
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

function metric(label, value, sub) {
  return h('tr', h('td', label, sub ? h('div.muted.small', sub) : null), h('td.num.big', value));
}

/** Échelle des pertes par donne avec les repères des IA. */
function scale(x) {
  const max = SCALE_MAX;
  const pos = (v) => `${Math.min(100, (v / max) * 100)}%`;
  return h('div.defi-scale',
    h('div.bar', h('div.fill', { style: { width: pos(x) } })),
    h('div.marks',
      h('span', { style: { left: pos(LEVEL_REFS.machine) } }, 'Machine'),
      h('span.low', { style: { left: pos(LEVEL_REFS.expert) } }, 'IA Expert'),
      h('span', { style: { left: pos(LEVEL_REFS.confirme) } }, 'IA Confirmé'),
      h('span.low', { style: { left: pos(LEVEL_REFS.debutant) } }, 'IA Débutant')),
    h('div.you', { style: { left: pos(x) } }, 'toi'));
}

async function share(r, s, lvl) {
  const title = r.n === 1 ? `Problème du ${dateLabel(r.key)}` : r.key.startsWith('libre') ? 'Série d\'entraînement' : `Défi du ${dateLabel(r.key)} (${r.n} donnes)`;
  const url = location.href.split('#')[0] + '#/defi';
  const text = [
    `Contrée — ${title}`,
    `Niveau : ${lvl.label}`,
    `Points perdus : ${fmt(s.lossPerHand)} / donne · cartes comme l'analyse ${pct(s.playAgree)}`,
    s.dup !== null ? `Face à l'Expert à ma place : ${signed(s.dup, 1)} pts / donne` : null,
    url,
  ].filter(Boolean).join('\n');
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
  } catch { /* annulé */ }
  try { await navigator.clipboard.writeText(text); toast('Résultat copié : colle-le où tu veux'); } catch { toast('Copie impossible'); }
}

/* ================================================================== */
/* Revue coup par coup                                                  */
/* ================================================================== */

function handBlock(r, hd, i, all) {
  if (hd.diff === null && !hd.decisions.length) return null;
  const res = hd.result;
  const contract = res?.passed ? 'Tout le monde passe' : res?.contract
    ? `${bidLabel(res.contract.value)} ${suitIcon(res.contract.suit)} par ${SEAT[res.contract.seat]}${res.contract.coef === 2 ? ' · contré' : res.contract.coef === 4 ? ' · surcontré' : ''} · ${res.made ? 'réussi' : 'chuté'}`
    : 'en cours';
  const ref = hd.refResult;
  const refLine = hd.refDiff === null ? 'l\'Expert rejoue cette donne…'
    : `l'Expert à ta place : ${signed(hd.refDiff)}${ref?.contract ? ` (${bidLabel(ref.contract.value)} ${suitIcon(ref.contract.suit)} par ${SEAT[ref.contract.seat]}${ref.made ? ', réussi' : ', chuté'})` : ref?.passed ? ' (tout le monde passe)' : ''}`;
  const items = [];
  hd.decisions.forEach((d, j) => {
    if (d.forced) return;
    const loss = lossOf(d.analysis, d.action);
    const differs = d.analysis && d.analysis.best && !sameAction(d.analysis.best, d.action) && (d.phase !== 'playing' || (loss ?? 0) >= 1);
    if (!all && !differs) return;
    items.push(decisionCard(r, i, j, d, loss, differs));
  });
  return h('div.card-panel.review-hand',
    h('h2', `Donne ${i + 1}`),
    h('div.small', { html: `${contract} · toi : <b>${signed(hd.diff)}</b>` }),
    h('div.small.muted', { html: refLine }),
    items.length ? items : h('p.muted.small', hd.decisions.some((d) => !d.analysis && !d.forced) ? 'Analyse en cours…' : 'Aucun écart avec l\'analyse sur cette donne. 👌'));
}

function decisionCard(r, i, j, d, loss, differs) {
  const v = d.view;
  const a = d.analysis;
  const id = `${r.id}/${i}/${j}`;
  const note = notes()[id];
  let title, context;
  if (d.phase === 'playing') {
    const k = v.play.tricks.length + 1;
    const pos = ['tu entames', 'tu joues 2e', 'tu joues 3e', 'tu joues en dernier'][v.play.trick.length];
    title = `Pli ${k} · ${pos}`;
    const c = v.contract;
    context = h('div.ctx',
      h('div.small', { html: `Contrat : ${bidLabel(c.value)} ${suitIcon(c.suit)} par ${SEAT_DE[c.seat]}${c.coef === 2 ? ' · contré' : c.coef === 4 ? ' · surcontré' : ''}` }),
      v.play.trick.length ? h('div.trick-row', ...v.play.trick.map((t) => miniCard(t.card, '', SEAT[t.seat]))) : null);
  } else {
    title = d.phase === 'bidding' && v.bidding.contre !== null ? 'Enchères · fenêtre de surcontre' : 'Enchères';
    context = h('div.ctx', h('div.bid-line', { html: v.bidding.history.length ? v.bidding.history.map((e) => `<span>${SEAT[e.seat]} : ${bidHtml(e)}</span>`).join('') : '<span>Tu parles en premier</span>' }));
  }
  const trump = v.contract ? v.contract.suit : -1;
  const best = a?.best;
  const hand = h('div.hand-row', ...sortHand(v.hand, trump).map((c) => {
    const mine = d.action.type === 'play' && d.action.card === c;
    const exp = best?.type === 'play' && best.card === c;
    return miniCard(c, [mine && !exp ? 'mine' : '', exp ? 'best' : ''].filter(Boolean).join('.'), exp ? 'analyse' : mine ? 'toi' : null);
  }));
  let verdict;
  if (!a) verdict = h('p.muted.small', 'Analyse en cours…');
  else if (a.failed || !best) verdict = h('p.muted.small', 'Ce coup n\'a pas pu être analysé.');
  else if (!differs) verdict = h('p.small.ok', { html: `Tu as joué comme l'analyse : <b>${actionHtml(d.action)}</b>.` });
  else if (d.phase === 'playing') verdict = h('p.small', { html: `Tu as joué <b>${actionHtml(d.action)}</b> · l'analyse préfère <b>${actionHtml(best)}</b>, environ <b class="bad">${fmt(loss, 0)} pts</b> de mieux en moyenne.` });
  else verdict = h('p.small', { html: `Tu as choisi de <b>${actionHtml(d.action)}</b> · l'Expert aurait choisi de <b>${actionHtml(best)}</b>.` });
  const values = d.phase === 'playing' && a?.values?.length > 1 ? h('div.values',
    ...a.values.filter((x, k) => k < 4 || x.card === d.action.card || x.card === best?.card).map((x) => h('span' + (x.card === d.action.card ? '.mine' : '') + (x.card === best?.card ? '.best' : ''),
      cardName(x.card), h('b', x.u === a.values[0].u ? 'meilleur' : `−${fmt(a.values[0].u - x.u, 0)}`))),
    h('div.muted.small', `${a.worlds} donnes simulées`)) : null;
  const ta = h('textarea', { rows: 2, placeholder: 'Pourquoi ? (ex. : il fallait garder l\'as pour couper la route au preneur)', value: note?.text || '' });
  const noteBox = h('div.note' + (note?.verdict === 'wrong' ? '.open' : ''), ta,
    h('button.btn.small', { on: { click: () => { saveNote(id, { verdict: 'wrong', text: ta.value.trim(), at: Date.now() }); toast('Remarque enregistrée'); } } }, 'Enregistrer'));
  const setVerdict = (verdict) => {
    if (verdict === 'wrong') { noteBox.classList.add('open'); saveNote(id, { verdict, text: ta.value.trim(), at: Date.now() }); ta.focus(); } else { noteBox.classList.remove('open'); saveNote(id, { verdict, at: Date.now() }); }
    agreeBtn.setAttribute('aria-pressed', String(verdict === 'right'));
    wrongBtn.setAttribute('aria-pressed', String(verdict === 'wrong'));
  };
  const agreeBtn = h('button', { 'aria-pressed': String(note?.verdict === 'right'), on: { click: () => setVerdict('right') } }, '👍 L\'analyse a raison');
  const wrongBtn = h('button', { 'aria-pressed': String(note?.verdict === 'wrong'), on: { click: () => setVerdict('wrong') } }, '👎 L\'analyse se trompe');
  return h('div.decision' + (differs ? '.differs' : ''),
    h('div.dtitle', h('b', title), differs && loss !== null && d.phase === 'playing' ? h('span.badge-loss', `−${fmt(loss, 0)}`) : differs ? h('span.badge-loss.bid', 'écart') : null),
    context,
    hand,
    verdict,
    values,
    a && best && differs ? h('div.feedback', agreeBtn, wrongBtn) : null,
    a && best && differs ? noteBox : null);
}

/* ================================================================== */
/* Remarques pour Claude                                                */
/* ================================================================== */

/** Exporte les remarques (et le détail des coups concernés) en texte à coller dans la conversation. */
export async function exportNotes(onlyRecord = null) {
  const all = notes();
  const records = [onlyRecord, lastRun()].filter(Boolean);
  const items = [];
  for (const [id, n] of Object.entries(all)) {
    const [key, size, stamp, i, j] = id.split('/');
    const rec = records.find((r) => r.id === `${key}/${size}/${stamp}`);
    const d = rec?.hands[+i]?.decisions[+j];
    if (onlyRecord && rec !== onlyRecord) continue;
    const v = d?.view;
    items.push({
      serie: `${key}/${size}`, donne: +i + 1, coup: +j + 1, avis: n.verdict === 'wrong' ? 'l\'analyse se trompe' : 'l\'analyse a raison', remarque: n.text || '',
      ...(d ? {
        phase: d.phase,
        main: v.hand.map(cardName),
        contrat: v.contract ? `${bidLabel(v.contract.value)} ${['pique', 'cœur', 'carreau', 'trèfle'][v.contract.suit]} par ${SEAT[v.contract.seat]} (coef ${v.contract.coef})` : null,
        encheres: v.bidding?.history.map((e) => `${SEAT[e.seat]} ${e.type === 'bid' ? bidLabel(e.value) + ' ' + ['♠', '♥', '♦', '♣'][e.suit] : e.type}`),
        plis: v.play?.tricks.map((t) => t.cards.map((c) => `${SEAT[c.seat]} ${cardName(c.card)}`).join(', ')),
        pli_en_cours: v.play?.trick.map((c) => `${SEAT[c.seat]} ${cardName(c.card)}`),
        joue: actionText(d.action),
        expert: actionText(d.analysis?.best),
        valeurs: d.analysis?.values?.map((x) => `${cardName(x.card)} ${Math.round(x.u)}`),
        donne_seed: rec.deals[+i],
      } : {}),
    });
  }
  if (!items.length) { toast('Aucune remarque pour l\'instant : utilise les boutons 👍 / 👎 dans la revue.'); return; }
  const text = 'Remarques sur les IA (Contrée)\n' + JSON.stringify({ format: 'contree-remarques', v: 1, items }, null, 1);
  try {
    await navigator.clipboard.writeText(text);
    toast('Remarques copiées : colle-les dans ta conversation avec Claude');
  } catch {
    const blob = new Blob([text], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'remarques-contree.json' });
    document.body.append(a); a.click(); a.remove();
    toast('Fichier de remarques téléchargé');
  }
}

function actionText(a) {
  if (!a) return null;
  if (a.type === 'play') return cardName(a.card);
  if (a.type === 'bid') return `annonce ${bidLabel(a.value)} ${['pique', 'cœur', 'carreau', 'trèfle'][a.suit]}`;
  return a.type;
}

export { teamOf };

/** Ligne ajoutée au bilan de chaque donne : l'Expert à ta place, et tes écarts sur la donne. */
export function summaryExtra(run, v) {
  const i = (v.lastResult?.handNo ?? v.handNo) - 1;
  const el = h('div.defi-extra');
  const render = () => {
    const hd = run.r.hands[i];
    if (!hd) return;
    const pend = hd.decisions.filter((d) => !d.analysis && !d.forced).length;
    const s = summarize([hd]);
    const loss = pend ? 'analyse de tes coups…' : s.plays ? `${fmt(s.lossPerHand, 0)} pts perdus au jeu de la carte` : 'aucun coup à analyser';
    el.innerHTML = `<div><span class="muted">L'Expert à ta place :</span> <b>${hd.refDiff === null ? '…' : signed(hd.refDiff)}</b></div><div class="muted small">${loss}</div>`;
  };
  render();
  const off = run.on(() => { if (!el.isConnected && el.dataset.shown) { off(); return; } el.dataset.shown = '1'; render(); });
  return el;
}
