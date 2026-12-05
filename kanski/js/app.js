import { LS, unlock, normCode, store, data, loadContent, fichesDuBloc, blocsOuverts, blocCourant, traitees, etat, prochaine, avancement, SYMPTOMES, today } from './core.js';
import { figURL, dispo, aUnPdf, etatLivre, ajouter, retirer } from './livre.js';

const $app = document.getElementById('app');
const $tabs = document.getElementById('tabbar');
const $sheet = document.getElementById('sheet-root');
const $toast = document.getElementById('toast');

// ---------- utilitaires ----------
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const go = h => { location.hash = h; };
let toastT;
function toast(msg) { $toast.textContent = msg; $toast.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $toast.classList.remove('on'), 2200); }
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = document.createElement('div'); el.className = 'confetti';
  const cols = ['var(--primary)', 'var(--ok)', 'var(--warn)', 'var(--bad)'];
  for (let i = 0; i < 46; i++) { const p = document.createElement('i'); p.style.left = Math.random() * 100 + '%'; p.style.background = cols[i % 4]; p.style.animationDelay = Math.random() * .5 + 's'; p.style.transform = `rotate(${Math.random() * 360}deg)`; el.appendChild(p); }
  document.body.appendChild(el); setTimeout(() => el.remove(), 2400);
}
const I = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const ICON = {
  home: I('<path d="M4 11.5 12 4l8 7.5V20h-5.5v-5h-5v5H4z"/>'),
  path: I('<circle cx="6" cy="18" r="2.4"/><circle cx="18" cy="6" r="2.4"/><path d="M8.4 18H14a4 4 0 0 0 0-8h-4a4 4 0 0 1 0-8h5.6" transform="translate(0 2)"/>'),
  review: I('<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5"/><path d="M20 4v4.5h-4.5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5"/><path d="M4 20v-4.5h4.5"/>'),
  eye: I('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  book: I('<path d="M5 4.5h11a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>'),
  back: I('<path d="M15 5l-7 7 7 7"/>'),
  close: I('<path d="M6 6l12 12M18 6 6 18"/>'),
  check: I('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'stroke-width="3"'),
  chat: I('<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6l-4.5 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/>'),
  gear: I('<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>'),
  search: I('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
  send: I('<path d="M5 12h13M12 5l7 7-7 7"/>'),
  bolt: I('<path d="M13 3 5 13.5h6L10 21l9-11.5h-6.5z"/>'),
  star: I('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z"/>'),
  lock: I('<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  steth: I('<path d="M6 4v5a4 4 0 0 0 8 0V4"/><path d="M10 13v2.5a4.5 4.5 0 0 0 9 0V13"/><circle cx="19" cy="11" r="2"/>'),
};
const SEC_ICON = { terrain: 'path', physiologie: 'path', classification: 'book', symptomes: 'chat', signes: 'eye', mesure: 'eye', bilan: 'search', 'diagnostic-differentiel': 'review', indications: 'check', technique: 'gear', molecules: 'bolt', 'effets-secondaires': 'bolt', traitement: 'steth', complications: 'bolt', suivi: 'review', pronostic: 'star', pieges: 'bolt' };
const LOGO = `<svg class="logo" viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="44" fill="var(--primary)"/><circle cx="48" cy="48" r="27" fill="none" stroke="#fff" stroke-width="7" stroke-dasharray="9 6.2" stroke-linecap="round"/><circle cx="48" cy="48" r="12" fill="#fff"/><circle cx="53" cy="43" r="3.6" fill="var(--primary)"/></svg>`;

const tourLabel = t => ({ 1: 'Essentiel', 2: 'Classique', 3: 'Rareté' }[t]);
const chips = f => `<div class="chips">${f.urgence ? '<span class="chip urgent">Urgence</span>' : ''}<span class="chip ${f.tour === 1 ? 't1' : ''}">${tourLabel(f.tour)}</span><span class="chip">${f.duree} min</span><span class="chip">p. ${esc(f.pages)}</span></div>`;

function setTabs(active) {
  if (!active) { $tabs.hidden = true; $app.classList.add('no-tabs'); return; }
  $app.classList.remove('no-tabs'); $tabs.hidden = false;
  const due = store.dues().length;
  const tab = (id, href, icon, label, badge = '') => `<a href="#${href}" class="${active === id ? 'on' : ''}">${ICON[icon]}${badge}<span>${label}</span></a>`;
  $tabs.innerHTML = `<div class="in">${tab('home', '/', 'home', 'Accueil')}${tab('path', '/parcours', 'path', 'Parcours')}${tab('review', '/reviser', 'review', 'Réviser', due ? `<span class="dot num">${due > 99 ? '99+' : due}</span>` : '')}${tab('sympt', '/symptomes', 'eye', 'Symptômes')}${tab('lib', '/fiches', 'book', 'Fiches')}</div>`;
}
function render(html, tab) { setTabs(tab); $app.innerHTML = html; window.scrollTo(0, 0); }

// ---------- verrou ----------
function viewLock(msg = '') {
  render(`<div class="lock">
    ${LOGO}
    <div class="stack" style="gap:6px"><h1>Iris</h1><p class="muted">Le Kanski, une fiche à la fois.</p></div>
    <form id="f" class="stack">
      <input class="field" id="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CODE SECRET" aria-label="Code secret">
      <div class="err" id="err">${esc(msg)}</div>
      <button class="btn" id="ok">Entrer</button>
    </form>
    <p class="muted small">Le code n'est demandé qu'une fois sur cet appareil.</p>
  </div>`, null);
  const f = document.getElementById('f'), code = document.getElementById('code'), err = document.getElementById('err'), ok = document.getElementById('ok');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (normCode(code.value).length < 6) { err.textContent = 'Code trop court.'; return; }
    ok.disabled = true; ok.textContent = 'Déverrouillage…'; err.textContent = '';
    try { loadContent(await unlock(code.value)); LS.set('code', normCode(code.value)); go('/'); route(); }
    catch (ex) { err.textContent = ex.message === 'reseau' ? 'Contenu injoignable : vérifie ta connexion.' : 'Code incorrect.'; ok.disabled = false; ok.textContent = 'Entrer'; }
  });
}

// ---------- accueil ----------
function viewHome() {
  const av = avancement(), t1 = avancement(data.fiches.filter(f => f.tour === 1));
  const next = prochaine(), due = store.dues().length, r = store.rythme();
  const bloc = next && data.blocs.find(b => b.id === next.bloc);
  const hero = next
    ? `<div class="card hero stack"><div><h3 style="color:rgba(255,255,255,.8)">${etat(next.id) === 'seen' ? 'À valider' : 'Prochaine fiche'}${bloc ? ` · ${esc(bloc.titre)}` : ''}</h3><h2 style="margin-top:4px;font-size:23px">${esc(next.titre)}</h2><p class="muted" style="margin-top:6px">${esc(next.accroche)}</p></div><button class="btn" data-go="/fiche/${next.id}">Commencer · ${next.duree} min</button></div>`
    : `<div class="card hero stack center"><h2>Tout est validé</h2><p class="muted">Toutes les fiches disponibles sont validées. Entretiens-les avec les révisions.</p></div>`;
  const faites = traitees().length;
  render(`<div class="stack">
    <div class="spread"><div><h1>Bonjour</h1><p class="muted">${r.semaine ? `${r.semaine} session${r.semaine > 1 ? 's' : ''} cette semaine` : 'Prêt pour une session ?'}</p></div><button class="iconbtn" data-go="/reglages" aria-label="Réglages">${ICON.gear}</button></div>
    ${due ? `<button class="card tap" data-go="/reviser?go=1"><div class="spread"><div><h2>${due} révision${due > 1 ? 's' : ''} à faire</h2><p class="muted small">Environ ${Math.max(1, Math.round(due * 0.3))} min</p></div><span class="chip warn">Maintenant</span></div></button>` : ''}
    ${hero}
    <div class="stats"><div class="stat"><b class="num">${av.pct}%</b><span>des fiches</span></div><div class="stat"><b class="num">${r.serie}</b><span>sem. de suite</span></div><div class="stat"><b class="num">${store.state.xp}</b><span>points</span></div></div>
    <div class="card stack"><div class="spread"><h3>L'essentiel pour le stage</h3><span class="num small muted">${t1.done}/${t1.total}</span></div><div class="bar"><i style="width:${t1.pct}%"></i></div>${blocsOuverts().map(b => { const a = avancement(fichesDuBloc(b.id)); return `<button class="rowbtn" data-go="/parcours?bloc=${b.id}"><div class="spread"><h3>${esc(b.titre)}</h3><span class="num small muted">${a.done}/${a.total}</span></div><div class="bar primary"><i style="width:${a.pct}%"></i></div></button>`; }).join('')}</div>
    ${faites ? `<button class="card tap" data-go="/reviser"><div class="row"><span class="tile">${ICON.check}</span><div class="grow"><b>Déjà traité</b><p class="muted small">${faites} fiche${faites > 1 ? 's' : ''} ouverte${faites > 1 ? 's' : ''} : relis-les ou réinterroge-toi quand tu veux.</p></div></div></button>` : ''}
    <button class="card tap" data-go="/fiches?stage=1"><div class="row"><span class="tile">${ICON.steth}</span><div class="grow"><b>Vu en stage aujourd'hui ?</b><p class="muted small">Ouvre directement la fiche d'un patient que tu as vu.</p></div></div></button>
    <div id="pdfhint"></div>
  </div>`, 'home');
  aUnPdf().then(ok => { const el = document.getElementById('pdfhint'); if (el && !ok) el.innerHTML = `<button class="card tap" data-go="/reglages"><div class="row"><span class="tile">${ICON.eye}</span><div class="grow"><b>Ajoute ton Kanski pour voir les images</b><p class="muted small">Les figures sont lues dans ton PDF, sur cet appareil. À faire une fois, dans Réglages.</p></div></div></button>`; });
}

// ---------- parcours ----------
function viewPath(q) {
  const ouverts = blocsOuverts();
  const id = ouverts.some(b => b.id === q.get('bloc')) ? q.get('bloc') : blocCourant();
  const bloc = data.blocs.find(b => b.id === id); LS.set('bloc', id);
  const tour = Number(q.get('tour') || LS.get('tour', 1));
  LS.set('tour', tour);
  const list = fichesDuBloc(id).filter(f => !tour || f.tour === tour);
  const next = prochaine(tour || 0, id);
  const nodes = list.map((f, i) => {
    const e = etat(f.id), isNext = next && next.id === f.id;
    return `<button class="node ${e === 'done' ? 'done' : isNext ? 'next' : e === 'seen' ? 'seen' : ''}" data-go="/fiche/${f.id}"><span class="disc">${e === 'done' ? ICON.check : f.urgence ? ICON.bolt : `<span class="num">${Math.round(f.ordre)}</span>`}</span><span class="label"><b>${esc(f.titre)}</b><span>${f.duree} min${f.urgence ? ' · urgence' : ''}${e === 'seen' && !isNext ? ' · à valider' : ''}</span></span></button>`;
  }).join('');
  const picker = ouverts.map(b => { const a = avancement(fichesDuBloc(b.id)); return `<button class="blocpick ${b.id === id ? 'on' : ''}" data-go="/parcours?bloc=${b.id}"><b>${esc(b.titre)}</b><span class="num">${a.done}/${a.total}</span></button>`; }).join('');
  const others = data.blocs.filter(b => !ouverts.includes(b)).map(b => `<div class="card bloc"><span class="ico">${ICON.lock.replace('<svg', '<svg width="22" height="22"')}</span><div class="grow"><b>${esc(b.titre)}</b><p class="muted small">${esc(b.sousTitre)}${b.prevu ? ` · ${b.prevu} fiches prévues` : ''}</p></div><span class="chip">Bientôt</span></div>`).join('');
  const av = avancement(fichesDuBloc(id));
  render(`<div class="stack">
    <div class="blocpicks">${picker}</div>
    <div><h1>${esc(bloc.titre)}</h1><p class="muted">${esc(bloc.sousTitre)} · ${av.done} validée${av.done > 1 ? 's' : ''} sur ${av.total}</p></div>
    <div class="seg" role="tablist">${[[1, 'Essentiel'], [2, 'Classiques'], [3, 'Raretés'], [0, 'Tout']].map(([t, l]) => `<button class="${tour === t ? 'on' : ''}" data-go="/parcours?bloc=${id}&tour=${t}">${l}</button>`).join('')}</div>
    <div class="path">${nodes || '<p class="empty">Aucune fiche dans ce tour.</p>'}</div>
    ${others ? `<h3 style="margin-top:8px">Les autres blocs du Kanski</h3><div class="blocs">${others}</div>` : ''}
  </div>`, 'path');
  document.querySelector('.blocpick.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}

// ---------- figures ----------
// L'image est découpée à la demande dans le PDF du lecteur ; le cadre garde ses proportions en attendant.
const figImg = (num, w, h, cls = '') => `<button class="figimg ${cls}" data-zoom="${esc(num)}" style="aspect-ratio:${w || 4}/${h || 3}" aria-label="Agrandir la figure ${esc(num)}"><img data-fig="${esc(num)}" alt="Figure ${esc(num)}"></button>`;
const legende = num => { const g = data.legendes.get(num), p = data.figs[num]?.p; return `<b>Fig. ${esc(num)}</b>${p ? ` <span class="muted">· p. ${p}</span>` : ''}${g ? `<br>${md(g.legende)}` : ''}`; };
function hydrateFigs(root = document) {
  root.querySelectorAll('img[data-fig]:not([src])').forEach(img => {
    figURL(img.dataset.fig).then(u => { img.src = u; }).catch(e => {
      const b = img.closest('.figimg'); if (!b) return;
      b.classList.add('ko'); b.removeAttribute('data-zoom');
      if (e.message === 'pdf') { b.dataset.go = '/reglages'; b.dataset.msg = `Ajoute ton Kanski (PDF) dans Réglages pour voir la figure ${img.dataset.fig}`; }
      else b.dataset.msg = `Figure ${img.dataset.fig} : à regarder dans le livre${data.figs[img.dataset.fig] ? `, p. ${data.figs[img.dataset.fig].p}` : ''}`;
    });
  });
}
function openZoom(num) {
  const el = document.createElement('div'); el.className = 'zoom';
  el.innerHTML = `<div class="zoom-scroll"><img alt="Figure ${esc(num)}"></div><div class="zoom-cap">${legende(num)}</div><button class="iconbtn zoom-x" aria-label="Fermer">${ICON.close}</button>`;
  const img = el.querySelector('img');
  figURL(num).then(u => { img.src = u; }).catch(() => el.remove());
  img.onclick = e => { e.stopPropagation(); el.classList.toggle('big'); };
  el.querySelector('.zoom-x').onclick = () => el.remove();
  el.querySelector('.zoom-scroll').onclick = () => el.remove();
  document.body.appendChild(el);
}
document.addEventListener('click', e => { const z = e.target.closest('[data-zoom]'); if (z) openZoom(z.dataset.zoom); });

// ---------- fiche ----------
// Mode leçon (une section par écran) tant que la fiche n'est pas validée ; affichage complet ensuite, ou à la demande.
function viewFiche(id, q) {
  const f = data.byId.get(id); if (!f) return go('/parcours');
  store.marquerVue(id, q.get('stage') === '1');
  const e = etat(id);
  const sec = s => `<div class="card section"><h2><span class="ico">${ICON[SEC_ICON[s.cle] || 'book']}</span>${esc(s.titre)}</h2><ul class="items">${s.items.map(it => typeof it === 'string' ? `<li>${md(it)}</li>` : `<li>${md(it.t)}${it.sous?.length ? `<ul>${it.sous.map(x => `<li>${md(x)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ul>${s.tableau ? `<div class="tablewrap"><table><thead><tr>${s.tableau.colonnes.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${s.tableau.lignes.map(l => `<tr>${l.map(c => `<td>${md(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}</div>`;
  const intro = `<div class="stack" style="gap:10px">${chips(f)}<h1>${esc(f.titre)}</h1><p style="font-size:18px">${md(f.resume)}</p>${f.symptomes.length ? `<div class="chips">${f.symptomes.map(s => `<button class="chip" data-go="/symptomes/${s}">${esc(SYMPTOMES[s] || s)}</button>`).join('')}</div>` : ''}</div>`;
  const keep = `<div class="card section keep"><h2><span class="ico">${ICON.star}</span>À retenir</h2><ul class="items">${f.aRetenir.map(x => `<li>${md(x)}</li>`).join('')}</ul></div>${f.mnemo ? `<div class="card section mnemo"><h2><span class="ico">${ICON.bolt}</span>${esc(f.mnemo.titre)}</h2><p>${md(f.mnemo.texte)}</p></div>` : ''}`;
  const figs = f.figures?.length ? `<div class="card section"><h2><span class="ico">${ICON.eye}</span>En images</h2><div class="stack" style="gap:18px">${f.figures.map(g => `<figure class="fig">${g.w ? figImg(g.num, g.w, g.h) : ''}<figcaption><b>Fig. ${esc(g.num)}</b>${g.page ? ` <span class="muted">· p. ${g.page}</span>` : ''}<br>${md(g.legende)}</figcaption></figure>`).join('')}</div></div>` : '';
  const foot = `<p class="muted small center">Fiche de synthèse · source : Kanski, p. ${esc(f.pages)} · <button class="link" id="err">signaler une erreur</button></p>`;
  const wire = () => {
    document.getElementById('chat').onclick = () => openChat(f);
    const er = document.getElementById('err'); if (er) er.onclick = () => {
      const note = prompt('Quelle erreur as-tu repérée dans cette fiche ?'); if (!note) return;
      const l = LS.get('erreurs', []); l.push({ fiche: f.id, note, date: new Date().toISOString() }); LS.set('erreurs', l);
      toast('Noté. Tu la retrouves dans Réglages.');
    };
  };
  const chatBtn = `<button class="iconbtn" id="chat" aria-label="Poser une question">${ICON.chat}</button>`;
  const all = () => {
    render(`<div class="stack">
      <div class="topbar"><button class="iconbtn" data-back aria-label="Retour">${ICON.back}</button><div class="grow"></div>${chatBtn}</div>
      ${intro}${f.sections.map(sec).join('')}${figs}${keep}${foot}
    </div>
    <div class="sticky-cta"><div class="in"><button class="btn ${e === 'done' ? 'ghost' : ''}" data-go="/quiz/${f.id}">${e === 'done' ? 'Refaire le quiz' : 'Valider avec le quiz'}</button></div></div>`, null);
    wire(); hydrateFigs();
  };
  if (e === 'done' || q.get('vue') === 'tout') return all();
  const steps = [intro + `<button class="link small" id="tout" style="align-self:flex-start">Afficher toute la fiche d'un coup</button>`, ...f.sections.map(sec), ...(figs ? [figs] : []), keep + foot];
  let i = 0;
  const draw = () => {
    const last = i === steps.length - 1;
    render(`<div class="stack">
      <div class="topbar"><button class="iconbtn" ${i ? 'id="prev"' : 'data-back'} aria-label="${i ? 'Section précédente' : 'Retour'}">${i ? ICON.back : ICON.close}</button><div class="bar primary"><i style="width:${100 * (i + 1) / (steps.length + 1)}%"></i></div>${chatBtn}</div>
      ${i ? `<span class="q-kind">${esc(f.titre)}</span>` : ''}
      ${steps[i]}
    </div>
    <div class="sticky-cta"><div class="in"><button class="btn" ${last ? `data-go="/quiz/${f.id}"` : 'id="next"'}>${last ? 'Passer au quiz' : i ? 'Continuer' : 'Commencer la leçon'}</button></div></div>`, null);
    wire(); hydrateFigs();
    const n = document.getElementById('next'); if (n) n.onclick = () => { i++; draw(); };
    const pv = document.getElementById('prev'); if (pv) pv.onclick = () => { i--; draw(); };
    const t = document.getElementById('tout'); if (t) t.onclick = all;
  };
  draw();
}

// ---------- quiz ----------
const KIND = { qcu: 'Une seule réponse', qcm: 'Plusieurs réponses', vf: 'Vrai ou faux', cas: 'Cas clinique' };
function runQuestions(items, { title, onDone, backTo }) {
  // items : [{ q (question), fiche, cle }]
  let i = 0; const res = [];
  const step = () => {
    if (i >= items.length) return onDone(res);
    const { q, fiche } = items[i]; let sel = new Set(), locked = false;
    const draw = () => {
      const opts = q.type === 'vf'
        ? `<div class="vf">${[[true, 'Vrai'], [false, 'Faux']].map(([v, l]) => `<button class="opt ${locked ? 'locked ' + (v === q.vrai ? 'right' : sel.has(v) ? 'wrong' : '') : ''}" data-v="${v}">${l}</button>`).join('')}</div>`
        : `<div class="opts">${q.options.map((o, k) => `<button class="opt ${locked ? 'locked ' + (q.bonnes.includes(k) ? 'right' : sel.has(k) ? 'wrong' : '') : sel.has(k) ? 'sel' : ''}" data-k="${k}"><span class="key">${'ABCDE'[k]}</span><span class="grow">${md(o)}</span></button>`).join('')}</div>`;
      render(`<div class="stack">
        <div class="topbar"><button class="iconbtn" data-go="${backTo}" aria-label="Quitter">${ICON.close}</button><div class="bar"><i style="width:${100 * i / items.length}%"></i></div><span class="num small muted">${i + 1}/${items.length}</span></div>
        <div class="stack" style="gap:10px"><span class="q-kind">${KIND[q.type]}${title ? '' : ` · ${esc(fiche.titre)}`}</span>${q.vignette ? `<div class="vignette">${md(q.vignette)}</div>` : ''}${q.figure ? figImg(q.figure, q.figW, q.figH, 'q') : ''}<h2 style="font-size:21px">${md(q.q)}</h2></div>
        ${opts}
      </div>
      ${locked ? '' : q.type === 'qcm' ? `<div class="sticky-cta"><div class="in"><button class="btn" id="val" ${sel.size ? '' : 'disabled'}>Valider</button></div></div>` : ''}`, null);
      hydrateFigs();
      if (locked) return feedback();
      $app.querySelectorAll('.opt').forEach(b => b.onclick = () => {
        if (q.type === 'vf') { sel = new Set([b.dataset.v === 'true']); return check(); }
        const k = Number(b.dataset.k);
        if (q.type === 'qcm') { sel.has(k) ? sel.delete(k) : sel.add(k); return draw(); }
        sel = new Set([k]); check();
      });
      const val = document.getElementById('val'); if (val) val.onclick = check;
    };
    const check = () => { locked = true; draw(); };
    const feedback = () => {
      const good = q.type === 'vf' ? sel.has(q.vrai) : q.bonnes.length === sel.size && q.bonnes.every(k => sel.has(k));
      res.push(good);
      const el = document.createElement('div'); el.className = `feedback ${good ? 'good' : 'miss'}`;
      el.innerHTML = `<div class="in"><h2>${good ? 'Exact' : 'Pas tout à fait'}</h2><p>${md(q.explication)}</p>${q.figure && data.legendes.has(q.figure) ? `<p class="small figleg">${legende(q.figure)}</p>` : ''}<button class="btn ${good ? 'ok' : 'bad'}">${i + 1 < items.length ? 'Continuer' : 'Terminer'}</button></div>`;
      document.body.appendChild(el);
      $app.style.paddingBottom = el.offsetHeight + 24 + 'px';
      el.querySelector('button').onclick = () => { el.remove(); $app.style.paddingBottom = ''; i++; step(); };
    };
    draw();
  };
  step();
}

// Questions posables sur cet appareil : celles sans image, et celles dont l'image peut être affichée.
async function posables(items) {
  const ok = await Promise.all(items.map(it => !it.q.figure || dispo(it.q.figure)));
  return items.filter((_, k) => ok[k]);
}
async function viewQuiz(id) {
  const f = data.byId.get(id); if (!f) return go('/parcours');
  const items = await posables(f.quiz.map((q, i) => ({ q, fiche: f, i })));
  runQuestions(items, { title: true, backTo: `/fiche/${id}`, onDone: res => {
    const tout = f.quiz.map(() => null); items.forEach((it, k) => { tout[it.i] = res[k]; });
    viewResult(f, store.finQuiz(f, tout));
  } });
}
function ring(pct, color) { const c = 2 * Math.PI * 66; return `<div class="ring"><svg viewBox="0 0 150 150"><circle cx="75" cy="75" r="66" fill="none" stroke="var(--surface-2)" stroke-width="13"/><circle cx="75" cy="75" r="66" fill="none" stroke="${color}" stroke-width="13" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}"/></svg><b class="num">${pct}%</b></div>`; }
function viewResult(f, r) {
  const pct = Math.round(r.score * 100), next = prochaine();
  if (r.premiere) confetti();
  render(`<div class="stack center" style="padding-top:20px">
    ${ring(pct, r.valide ? 'var(--ok)' : 'var(--warn)')}
    <h1>${r.premiere ? 'Fiche validée' : r.valide ? 'Bien joué' : 'Encore un effort'}</h1>
    <p class="muted">${r.bons} bonne${r.bons > 1 ? 's' : ''} réponse${r.bons > 1 ? 's' : ''} sur ${r.total} · +${r.gain} points</p>
    <div class="card" style="text-align:left"><b>${esc(f.titre)}</b><p class="muted small" style="margin-top:4px">${r.valide ? 'Ses cartes entrent dans tes révisions : première échéance demain.' : 'Il faut 60 % pour valider. Relis la fiche, puis retente le quiz.'}</p></div>
  </div>
  <div class="sticky-cta"><div class="in" style="flex-direction:column">${r.valide && next ? `<button class="btn" data-go="/fiche/${next.id}">Fiche suivante</button>` : !r.valide ? `<button class="btn" data-go="/fiche/${f.id}">Relire la fiche</button>` : ''}<button class="btn ghost" data-go="/">Accueil</button></div></div>`, null);
}

// ---------- révisions ----------
function viewReview(q) {
  const dues = store.dues().filter(k => data.byId.has(k.split('#')[0]));
  if (!dues.length || q?.get('go') !== '1') {
    const prochain = Object.values(store.state.srs).map(s => s.due).sort((a, b) => a - b)[0];
    const dans = prochain ? prochain - today() : null;
    const liste = traitees(), filtre = q?.get('f') || 'tout';
    const vue = liste.filter(f => filtre === 'tout' || (filtre === 'valider' ? etat(f.id) !== 'done' : etat(f.id) === 'done'));
    const ligne = f => {
      const st = store.fiche(f.id), done = !!st.valide, rev = store.prochaineRevision(f.id), b = data.blocs.find(x => x.id === f.bloc);
      const quand = rev == null ? '' : rev <= 0 ? ' · révision prête' : rev === 1 ? ' · révision demain' : ` · révision dans ${rev} j`;
      return `<button class="card tap done-row" data-go="/fiche/${f.id}"><span class="mark ${done ? 'ok' : 'warn'}">${done ? ICON.check : ICON.book}</span><div class="grow"><b>${esc(f.titre)}</b><p class="muted small">${esc(b?.titre || '')} · ${done ? `validée à ${Math.round(st.score * 100)} %` : st.essais ? `${Math.round(st.score * 100)} % au quiz, à valider` : 'lue, quiz à faire'}${quand}</p></div></button>`;
    };
    return render(`<div class="stack"><h1>Réviser</h1>
      ${dues.length
        ? `<div class="card stack"><div><h2>${dues.length} révision${dues.length > 1 ? 's' : ''} à faire</h2><p class="muted small">Cartes mémo et questions ratées arrivées à échéance · environ ${Math.max(1, Math.round(dues.length * 0.3))} min</p></div><button class="btn" data-go="/reviser?go=1">Commencer</button></div>`
        : `<div class="card row"><span class="mark ok">${ICON.check}</span><div class="grow"><b>Rien à réviser pour l'instant</b><p class="muted small">${dans != null ? `Prochaine échéance ${dans <= 1 ? 'demain' : `dans ${dans} jours`}.` : 'Valide une fiche : ses cartes reviendront à J+1, J+3, J+7, J+21 et J+60.'}</p></div></div>`}
      <button class="btn ghost" data-go="/entrainement">Entraînement libre · 10 questions</button>
      <div class="spread" style="margin-top:8px"><h2>Déjà traité</h2><span class="num small muted">${liste.length} fiche${liste.length > 1 ? 's' : ''}</span></div>
      ${liste.length ? `<div class="seg">${[['tout', 'Toutes'], ['validees', 'Validées'], ['valider', 'À valider']].map(([v, l]) => `<button class="${filtre === v ? 'on' : ''}" data-go="/reviser?f=${v}">${l}</button>`).join('')}</div>
      <div class="stack" style="gap:10px">${vue.map(ligne).join('') || '<p class="empty">Aucune fiche ici.</p>'}</div>`
        : '<p class="empty">Les fiches que tu ouvres apparaissent ici, sans attendre leur date de révision. Tu peux les relire ou refaire leur quiz à tout moment.</p>'}
    </div>`, 'review');
  }
  const batch = dues.slice(0, 20); let i = 0; const vues = new Set(), sansImage = new Set();
  const step = () => {
    if (i >= batch.length) { store.finRevision(); return render(`<div class="stack center" style="padding-top:40px">${ring(100, 'var(--ok)')}<h1>Révisions faites</h1><p class="muted">${batch.length} élément${batch.length > 1 ? 's' : ''} revu${batch.length > 1 ? 's' : ''}${dues.length > batch.length ? ` · encore ${dues.length - batch.length} en attente` : ''}.</p></div><div class="sticky-cta"><div class="in" style="flex-direction:column">${dues.length > batch.length ? '<button class="btn" data-go="/reviser">Continuer</button>' : ''}<button class="btn ghost" data-go="/">Accueil</button></div></div>`, null); }
    const cle = batch[i], [fid, ref] = cle.split('#'), f = data.byId.get(fid), n = Number(ref.slice(1));
    const head = `<div class="topbar"><button class="iconbtn" data-go="/" aria-label="Quitter">${ICON.close}</button><div class="bar"><i style="width:${100 * i / batch.length}%"></i></div><span class="num small muted">${i + 1}/${batch.length}</span></div>`;
    if (ref[0] === 'q') {
      const q = f.quiz[n]; if (!q) { delete store.state.srs[cle]; i++; return step(); }
      if (q.figure && !sansImage.has(q.figure) && !vues.has(q.figure)) { return dispo(q.figure).then(ok => { (ok ? vues : sansImage).add(q.figure); step(); }); }
      if (q.figure && sansImage.has(q.figure)) { i++; return step(); }   // image indisponible ici : la question attendra
      return runQuestions([{ q, fiche: f }], { backTo: '/', onDone: ([ok]) => { store.noter(cle, ok ? 2 : 0); i++; step(); } });
    }
    const c = f.cartes[n]; if (!c) { delete store.state.srs[cle]; i++; return step(); }
    let shown = false;
    const draw = () => {
      render(`<div class="stack">${head}<span class="q-kind">${esc(f.titre)}</span><button class="card flash" id="flip"><div><div>${md(c.recto)}</div>${shown ? `<div class="verso">${md(c.verso)}</div>` : ''}</div></button>${shown ? '' : '<p class="muted center small">Réponds dans ta tête, puis retourne la carte.</p>'}</div>
      <div class="sticky-cta"><div class="in">${shown ? `<div class="rate grow"><button class="btn bad" data-n="0">À revoir</button><button class="btn ghost" data-n="1">Hésitant</button><button class="btn ok" data-n="2">Su</button></div>` : '<button class="btn" id="show">Voir la réponse</button>'}</div></div>`, null);
      const flip = () => { shown = true; draw(); };
      document.getElementById('flip').onclick = flip; const s = document.getElementById('show'); if (s) s.onclick = flip;
      $app.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { store.noter(cle, Number(b.dataset.n)); i++; step(); });
    };
    draw();
  };
  step();
}

async function viewTraining() {
  const vues = data.fiches.filter(f => etat(f.id) !== 'todo');
  const pool = (vues.length ? vues : data.fiches).flatMap(f => f.quiz.map(q => ({ q, fiche: f })));
  const pick = (await posables(pool.sort(() => Math.random() - .5).slice(0, 30))).slice(0, 10);
  runQuestions(pick, { backTo: '/reviser', onDone: res => { store.finRevision(); const bons = res.filter(Boolean).length; render(`<div class="stack center" style="padding-top:40px">${ring(Math.round(100 * bons / res.length), 'var(--primary)')}<h1>Entraînement terminé</h1><p class="muted">${bons} sur ${res.length}${vues.length ? ' · questions tirées de tes fiches déjà vues' : ''}.</p></div><div class="sticky-cta"><div class="in" style="flex-direction:column"><button class="btn" data-go="/entrainement">Encore 10 questions</button><button class="btn ghost" data-go="/">Accueil</button></div></div>`, null); } });
}

// ---------- symptômes ----------
function viewSymptoms(key) {
  if (key && SYMPTOMES[key]) {
    const list = data.fiches.filter(f => f.symptomes.includes(key)).sort((a, b) => Number(b.urgence) - Number(a.urgence) || a.tour - b.tour);
    return render(`<div class="stack"><div class="topbar"><button class="iconbtn" data-go="/symptomes" aria-label="Retour">${ICON.back}</button></div><div><h1>${esc(SYMPTOMES[key])}</h1><p class="muted">Les diagnostics du chapitre à évoquer, les urgences d'abord.</p></div><div class="list">${list.map(itemRow).join('')}</div></div>`, 'sympt');
  }
  const counts = {}; data.fiches.forEach(f => f.symptomes.forEach(s => counts[s] = (counts[s] || 0) + 1));
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([s, n]) => `<button class="card tap" data-go="/symptomes/${s}"><div class="spread"><b>${esc(SYMPTOMES[s] || s)}</b><span class="chip num">${n} fiche${n > 1 ? 's' : ''}</span></div></button>`).join('');
  render(`<div class="stack"><div><h1>Par symptôme</h1><p class="muted">Pars du motif de consultation, comme en garde.</p></div><div class="list">${rows || '<p class="empty">Aucun symptôme renseigné.</p>'}</div><p class="muted small center">Cette entrée s'enrichira à chaque nouveau chapitre ajouté.</p></div>`, 'sympt');
}
const itemRow = f => `<button class="card tap" data-go="/fiche/${f.id}"><div class="item"><span class="state ${etat(f.id)}"></span><div class="grow"><b>${esc(f.titre)}</b><p class="muted small">${esc(f.accroche)}</p></div>${f.urgence ? '<span class="chip urgent">Urgence</span>' : ''}</div></button>`;

// ---------- bibliothèque ----------
function viewLibrary(q) {
  const stage = q.get('stage') === '1';
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const hay = new Map(data.fiches.map(f => [f.id, norm([f.titre, f.accroche, f.resume, ...f.aRetenir, ...f.sections.flatMap(s => s.items.map(i => typeof i === 'string' ? i : i.t))].join(' '))]));
  render(`<div class="stack"><div><h1>${stage ? 'Vu en stage' : 'Toutes les fiches'}</h1><p class="muted">${stage ? 'Cherche la pathologie de ton patient : la fiche comptera dans ta progression.' : `${data.fiches.length} fiches · recherche dans les titres et le contenu.`}</p></div><label class="search">${ICON.search.replace('<svg', '<svg width="22" height="22" style="color:var(--muted)"')}<input id="s" type="search" placeholder="Pseudoexfoliation, iridotomie, PIO…" autocomplete="off"></label><div class="list" id="res"></div></div>`, stage ? null : 'lib');
  const res = document.getElementById('res'), s = document.getElementById('s');
  const draw = () => { const t = norm(s.value.trim()).split(/\s+/).filter(Boolean); const list = data.fiches.filter(f => t.every(w => hay.get(f.id).includes(w))); res.innerHTML = list.length ? list.map(f => itemRow(f).replace(`/fiche/${f.id}"`, `/fiche/${f.id}${stage ? '?stage=1' : ''}"`)).join('') : '<p class="empty">Aucune fiche ne correspond.</p>'; };
  s.addEventListener('input', draw); draw(); if (stage) s.focus();
}

// ---------- réglages ----------
async function viewSettings() {
  const { apiKey } = await import('./chat.js');
  const errs = LS.get('erreurs', []), theme = LS.get('theme', 'auto');
  render(`<div class="stack"><div class="topbar"><button class="iconbtn" data-back aria-label="Retour">${ICON.back}</button><h1 class="grow">Réglages</h1></div>
    <div class="card stack"><h3>Assistant</h3><p class="small muted">Colle ta clé d'API Claude. Elle reste sur cet appareil et n'est envoyée qu'au service d'Anthropic.</p><p class="small muted">Pour en créer une : platform.claude.com, « Se connecter à la Claude API », choix « Ailleurs » (clé API). Elle commence par sk-ant-.</p><input class="field plain" id="key" type="password" placeholder="sk-ant-…" value="${esc(apiKey.get())}" autocomplete="off"><button class="btn slim" id="savekey">Enregistrer la clé</button></div>
    <div class="card stack"><h3>Mon Kanski (PDF)</h3><p class="small muted">Ajoute ton PDF du Kanski une seule fois : les images des fiches y sont lues, sur cet appareil. Le fichier reste dans l'appli et n'est envoyé nulle part ; l'assistant reçoit seulement les pages de la fiche quand tu lui poses une question. Le livre découpé en trois parties marche aussi.</p><div id="livre" class="stack" style="gap:6px"></div><div class="row"><button class="btn slim grow" id="addpdf">Ajouter mon PDF</button><button class="btn slim ghost" id="rmpdf" hidden>Retirer</button></div><input type="file" id="pdf" accept="application/pdf,.pdf" multiple hidden></div>
    <div class="card stack"><h3>Apparence</h3><div class="seg">${[['auto', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']].map(([v, l]) => `<button class="${theme === v ? 'on' : ''}" data-theme-set="${v}">${l}</button>`).join('')}</div></div>
    <div class="card stack"><h3>Sauvegarde de la progression</h3><p class="small muted">La progression est enregistrée sur cet appareil. Exporte-la pour la mettre à l'abri ou la transférer sur un autre appareil.</p><div class="row"><button class="btn slim ghost grow" id="exp">Exporter</button><button class="btn slim ghost grow" id="imp">Importer</button></div><input type="file" id="file" accept="application/json,.json" hidden></div>
    ${errs.length ? `<div class="card stack"><h3>Erreurs signalées (${errs.length})</h3>${errs.map(e => `<p class="small"><b>${esc(data.byId.get(e.fiche)?.titre || e.fiche)}</b><br>${esc(e.note)}</p>`).join('')}<button class="btn slim ghost" id="copyerr">Copier la liste</button></div>` : ''}
    <div class="card stack"><h3>Appareil</h3><button class="btn slim ghost" id="lockbtn">Verrouiller (redemander le code)</button><button class="btn slim ghost" id="resetbtn" style="color:var(--bad)">Effacer la progression</button></div>
    <p class="muted small center">Contenu du ${esc(data.version.replace('T', ' à '))} · ${data.fiches.length} fiches</p>
  </div>`, null);
  const livre = async () => {
    const st = await etatLivre(), box = document.getElementById('livre'); if (!box) return;
    const tout = st.every(p => p.ok), rien = !st.some(p => p.ok);
    box.innerHTML = tout || rien ? `<div class="spread small"><span>Kanski, pages 1 à 926</span><span class="chip ${tout ? 'ok' : ''}">${tout ? 'Ajouté' : 'Pas encore ajouté'}</span></div>`
      : st.map(p => `<div class="spread small"><span>Pages ${p.de} à ${p.a}</span><span class="chip ${p.ok ? 'ok' : ''}">${p.ok ? 'Ajouté' : 'Manquant'}</span></div>`).join('');
    document.getElementById('rmpdf').hidden = rien;
    document.getElementById('addpdf').textContent = tout ? 'Remplacer mon PDF' : rien ? 'Ajouter mon PDF' : 'Ajouter les parties manquantes';
  };
  livre();
  const pdf = document.getElementById('pdf'), addpdf = document.getElementById('addpdf');
  addpdf.onclick = () => pdf.click();
  pdf.onchange = async () => {
    if (!pdf.files.length) return;
    addpdf.disabled = true; addpdf.textContent = 'Lecture des fichiers…';
    try {
      const res = await ajouter([...pdf.files]);
      const ko = res.filter(r => !r.ok);
      toast(ko.length ? `Non reconnu : ${ko.map(r => r.nom).join(', ')}. Il faut le PDF du Kanski, édition française (942 pages).` : `${res.length > 1 ? 'Fichiers ajoutés' : 'PDF ajouté'} : les images s'affichent dans les fiches.`);
    } catch { toast("Lecture impossible sur cet appareil."); }
    addpdf.disabled = false; pdf.value = ''; livre();
  };
  document.getElementById('rmpdf').onclick = async () => { if (confirm('Retirer les PDF et les images de cet appareil ?')) { await retirer(); toast('PDF retirés de cet appareil.'); livre(); } };
  document.getElementById('savekey').onclick = () => { apiKey.set(document.getElementById('key').value); toast('Clé enregistrée sur cet appareil.'); };
  $app.querySelectorAll('[data-theme-set]').forEach(b => b.onclick = () => { LS.set('theme', b.dataset.themeSet); applyTheme(); viewSettings(); });
  document.getElementById('exp').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([store.exporter()], { type: 'application/json' })); a.download = `iris-progression-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  const file = document.getElementById('file');
  document.getElementById('imp').onclick = () => file.click();
  file.onchange = async () => { try { store.importer(await file.files[0].text()); toast('Progression importée.'); viewSettings(); } catch { toast('Fichier non reconnu.'); } };
  const ce = document.getElementById('copyerr'); if (ce) ce.onclick = async () => { try { await navigator.clipboard.writeText(errs.map(e => `${e.fiche} — ${e.note}`).join('\n')); toast('Liste copiée.'); } catch { toast('Copie impossible sur cet appareil.'); } };
  document.getElementById('lockbtn').onclick = () => { LS.del('code'); location.reload(); };
  document.getElementById('resetbtn').onclick = () => { if (confirm('Effacer toute la progression de cet appareil ? Cette action est définitive.')) { store.reset(); toast('Progression effacée.'); go('/'); } };
}
function applyTheme() { const t = LS.get('theme', 'auto'); if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t; }

// ---------- assistant ----------
function openChat(f) {
  const history = []; let busy = false, ctrl = null;
  $sheet.innerHTML = `<div class="sheet-back"></div><div class="sheet" role="dialog" aria-label="Assistant"><div class="head"><div class="grow"><b>Assistant</b><p class="muted small">${esc(f.titre)}</p></div><button class="iconbtn" id="cx" aria-label="Fermer">${ICON.close}</button></div><div class="body" id="cb"><div class="msg note">Pose une question sur cette fiche. Si ton PDF est ajouté, l'assistant lit aussi les pages du Kanski et les figures de la fiche. Il te signale ce qui n'en vient pas.</div><div class="suggest" id="sg">${['Interroge-moi sur cette fiche', 'Explique-moi plus simplement', 'Quels sont les pièges à éviter ?'].map(s => `<button>${s}</button>`).join('')}</div></div><form class="foot" id="cf"><textarea id="ci" rows="1" placeholder="Ta question…"></textarea><button class="iconbtn" style="background:var(--primary);color:#fff;border-color:var(--primary)" aria-label="Envoyer">${ICON.send}</button></form></div>`;
  const body = document.getElementById('cb'), input = document.getElementById('ci');
  const close = () => { ctrl?.abort(); $sheet.innerHTML = ''; };
  $sheet.querySelector('.sheet-back').onclick = close; document.getElementById('cx').onclick = close;
  const add = (cls, txt) => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.textContent = txt; body.appendChild(d); body.scrollTop = body.scrollHeight; return d; };
  const send = async text => {
    text = text.trim(); if (!text || busy) return;
    busy = true; document.getElementById('sg')?.remove(); add('me', text); input.value = '';
    history.push({ role: 'user', content: text });
    const out = add('bot', '…'); let acc = '';
    try {
      const { ask } = await import('./chat.js');
      ctrl = new AbortController();
      const r = await ask(f, history, t => { acc += t; out.textContent = acc; body.scrollTop = body.scrollHeight; }, ctrl.signal);
      if (r.refus) { out.remove(); history.pop(); add('note', "L'assistant n'a pas répondu à cette question. Reformule-la ou pose-la autrement."); }
      else { out.textContent = r.text || acc; history.push({ role: 'assistant', content: r.content }); }
    } catch (e) { out.remove(); history.pop(); add('note', e.message || 'Erreur inattendue.'); }
    busy = false;
  };
  document.getElementById('cf').onsubmit = e => { e.preventDefault(); send(input.value); };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input.value); } });
  body.querySelectorAll('.suggest button').forEach(b => b.onclick = () => send(b.textContent));
}

// ---------- routeur ----------
function route() {
  $sheet.innerHTML = ''; document.querySelectorAll('.feedback,.zoom').forEach(e => e.remove()); $app.style.paddingBottom = '';
  if (!data.fiches.length) return viewLock();
  const [p, qs] = (location.hash.slice(1) || '/').split('?'); const q = new URLSearchParams(qs || ''); const seg = p.split('/').filter(Boolean);
  switch (seg[0]) {
    case undefined: return viewHome();
    case 'parcours': return viewPath(q);
    case 'fiche': return viewFiche(seg[1], q);
    case 'quiz': return viewQuiz(seg[1]);
    case 'reviser': return viewReview(q);
    case 'entrainement': return viewTraining();
    case 'symptomes': return viewSymptoms(seg[1]);
    case 'fiches': return viewLibrary(q);
    case 'reglages': return viewSettings();
    default: return go('/');
  }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-go],[data-back]'); if (!b) return;
  if (b.hasAttribute('data-back')) { history.length > 1 ? history.back() : go('/parcours'); return; }
  const h = b.dataset.go; if ('#' + h === location.hash) route(); else go(h);
});
window.addEventListener('hashchange', route);

applyTheme();
(async () => {
  const saved = LS.get('code', '');
  if (saved) { try { loadContent(await unlock(saved)); } catch (e) { if (e.message === 'code') LS.del('code'); else return viewLock('Contenu injoignable : vérifie ta connexion.'); } }
  route();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
