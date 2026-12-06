// Point d'entrée : écrans, navigation, sessions solo et en ligne.
import { h, clear, toast } from './dom.js';
import { getSettings, setSettings, applyTheme, getPlayer, setPlayerName } from './settings.js';
import { unlockAudio, sfx } from './sounds.js';
import { ICONS } from './icons.js';
import { GameScreen } from './table.js';
import { openModal, closeModal } from './modals.js';
import { cardUrl, backUrl, BACKS } from './cards-svg.js';
import { rulesHtml } from './rules-page.js';
import { TableHost } from '../host/table.js';
import { LocalConnection } from '../host/connection.js';
import { getStats, recordHand, recordGame, resetStats } from '../store/stats.js';
import { RULES } from '../engine/ruleset.js';
import { DefiRun, newRun, savedRun, lastRun, discardRun } from '../defi/session.js';
import { defiMenu, defiResult, defiReview, summaryExtra } from '../defi/screens.js';

const app = document.getElementById('app');
const SOLO_KEY = 'contree.solo';
const ALL_LEVELS = [
  ['debutant', 'Débutant'],
  ['confirme', 'Confirmé'],
  ['expert', 'Expert'],
  ['machine', 'Machine'],
];
/** Niveaux proposés : la Machine seulement si elle est activée dans les réglages. */
const levels = () => ALL_LEVELS.filter(([id]) => id !== 'machine' || getSettings().showMachine);
const LEVEL_HELP = {
  debutant: 'Débutant : regarde surtout sa main, joue des réflexes simples et se trompe souvent.',
  confirme: 'Confirmé : compte les cartes tombées, sait qui est maître, tire les atouts, charge son partenaire.',
  expert: 'Expert : joue comme un très bon joueur, en direct : il lit les enchères et les défausses, coupe au plus juste, garde ses atouts et compte la fin de donne. Aucune simulation, il ne voit jamais votre jeu.',
  machine: 'Machine : simule des centaines de donnes possibles à chaque carte. Bien plus forte qu\'un humain.',
};
const BOT_NAMES = { 1: 'Ouest', 2: 'Nord', 3: 'Est' };

let screen = null;      // écran courant { destroy() }
let session = null;     // { host?, room?, conn, game }
let aiModule = null;

async function getAI() {
  if (aiModule) return aiModule;
  try {
    aiModule = (await import('../ai/client.js')).ai;
  } catch (e) {
    console.warn('IA indisponible, repli', e);
    aiModule = (await import('./ai-fallback.js')).ai;
  }
  return aiModule;
}

let netModule = null;
async function getNet() {
  if (!netModule) netModule = await import('../net/room.js');
  return netModule;
}

/* ================================================================== */
/* Navigation                                                           */
/* ================================================================== */

function show(build) {
  if (screen?.destroy) screen.destroy();
  closeModal();
  clear(app);
  screen = build() || {};
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function route() {
  const hash = location.hash || '#/';
  const join = hash.match(/^#join=([A-Za-z0-9]+)/);
  if (join) {
    const code = join[1].toUpperCase();
    if (session?.room && session.room.code === code) return;
    return joinFlow(code);
  }
  if (hash.startsWith('#/jeu') && session?.game) return; // déjà en jeu
  if (hash.startsWith('#/defi/jeu') && session?.mode === 'defi' && session.game) return;
  // Série jouée mais analyse pas finie : on garde l'Expert au travail même sur le menu des défis.
  const keepDefi = session?.mode === 'defi' && (/^#\/defi\/(resultat|revue|jeu)/.test(hash)
    || (hash === '#/defi' && session.run.played() >= session.run.r.n && !session.run.r.finished));
  if (session && !hash.startsWith('#/jeu') && !keepDefi) endSession();
  switch (hash.split('?')[0]) {
    case '#/defi': return show(defiMenuScreen);
    case '#/defi/jeu': {
      if (session?.mode === 'defi') return showDefiGame();
      const saved = savedRun();
      if (saved) return resumeDefi(saved);
      return go('#/defi');
    }
    case '#/defi/resultat': return show(() => mount(defiResult({ header, run: session?.mode === 'defi' ? session.run : null, record: lastRun(), go, onReplay: replayDefi })));
    case '#/defi/revue': return show(() => mount(defiReview({ header, run: session?.mode === 'defi' ? session.run : null, record: lastRun(), go })));
    case '#/solo': return show(soloScreen);
    case '#/en-ligne': return show(onlineScreen);
    case '#/regles': return show(rulesScreen);
    case '#/reglages': return show(settingsScreen);
    case '#/stats': return show(statsScreen);
    case '#/jeu': {
      const saved = savedSolo();
      if (saved) return resumeSolo(saved);
      return go('#/');
    }
    default: return show(homeScreen);
  }
}

function endSession({ forget = false } = {}) {
  if (!session) return;
  const s = session;
  session = null;
  try { s.game?.destroy(); } catch { /* ignoré */ }
  try { s.run?.destroy(); } catch { /* ignoré */ }
  try { s.analyst?.terminate(); } catch { /* ignoré */ }
  try { s.host?.destroy(); } catch { /* ignoré */ }
  try { if (s.room) s.room.close(s.isHost ? { forget } : undefined); } catch { /* ignoré */ }
  if (s.wake) s.wake.then((w) => w?.(false)).catch(() => {});
}

function header(title, back = '#/') {
  return h('div.screen-head',
    h('button.icon-btn', { 'aria-label': 'Retour', html: ICONS.back, on: { click: () => go(back) } }),
    h('h1', title));
}

function seg(options, value, onChange) {
  const el = h('div.seg', { role: 'group' });
  const render = (v) => {
    el.replaceChildren(...options.map(([val, label]) => h('button', {
      'aria-pressed': String(val === v),
      on: { click: () => { render(val); onChange(val); } },
    }, label)));
  };
  render(value);
  return el;
}

function switchEl(value, onChange) {
  const el = h('button.switch', { role: 'switch', 'aria-checked': String(value) });
  el.addEventListener('click', () => {
    const v = el.getAttribute('aria-checked') !== 'true';
    el.setAttribute('aria-checked', String(v));
    onChange(v);
  });
  return el;
}

/* ================================================================== */
/* Accueil                                                              */
/* ================================================================== */

function savedSolo() {
  try {
    const s = JSON.parse(localStorage.getItem(SOLO_KEY));
    if (s && s.snapshot && s.snapshot.state.phase !== 'gameEnd') return s;
  } catch { /* ignoré */ }
  return null;
}

function homeScreen() {
  const fanCards = [31, 20, 12, 3, 28];
  const fan = h('div.logo-fan', ...fanCards.map((c, i) => {
    const img = h('img', { src: cardUrl(c, { fourColors: getSettings().fourColors }), alt: '' });
    const a = (i - 2) * 13;
    img.style.transform = `translateX(-50%) rotate(${a}deg)`;
    img.style.animationDelay = `${i * 70}ms`;
    return img;
  }));
  const saved = savedSolo();
  const hosted = savedHostedRooms();
  const s = getStats();
  const el = h('div.screen.felt',
    h('div.wrap.home',
      h('div.logo', fan, h('h1', 'Contrée'), h('div.tag', 'Belote contrée')),
      h('div.menu',
        saved ? h('button.btn.primary', { on: { click: () => resumeSolo(saved) } },
          h('span', { html: ICONS.play }),
          h('span.lbl', 'Reprendre la partie', h('span.sub', `Nous ${scoreOf(saved, 0)} · Eux ${scoreOf(saved, 1)}`))) : null,
        ...hosted.map((r) => h('button.btn', { on: { click: () => go('#join=' + r.code) } },
          h('span', { html: ICONS.globe }),
          h('span.lbl', `Reprendre la table ${r.code}`, h('span.sub', r.started ? 'Partie en ligne en cours (vous êtes l\'hôte)' : 'Salon en ligne')))),
        h('button.btn' + (saved ? '' : '.primary'), { on: { click: () => go('#/solo') } },
          h('span', { html: ICONS.robot }),
          h('span.lbl', 'Jouer contre l\'ordinateur', h('span.sub', 'Partenaire et adversaires IA'))),
        h('button.btn', { on: { click: () => go('#/defi') } },
          h('span', { html: ICONS.chart }),
          h('span.lbl', 'Défi du jour', h('span.sub', 'Mesure ton niveau face à l\'Expert'))),
        h('button.btn', { on: { click: () => go('#/en-ligne') } },
          h('span', { html: ICONS.globe }),
          h('span.lbl', 'Jouer en ligne', h('span.sub', 'Table privée entre amis, sans compte'))),
        h('div.menu-row',
          h('button.btn', { on: { click: () => go('#/regles') } }, h('span', { html: ICONS.book }), 'Règles'),
          h('button.btn', { on: { click: () => go('#/reglages') } }, h('span', { html: ICONS.gear }), 'Réglages'),
          h('button.btn', { on: { click: () => go('#/stats') } }, h('span', { html: ICONS.chart }), 'Stats'))),
      s.games ? h('p.muted.small', { style: { textAlign: 'center', marginTop: '18px' } }, `${s.games} partie${s.games > 1 ? 's' : ''} · ${s.wins} victoire${s.wins > 1 ? 's' : ''}`) : null));
  app.append(el);
}

function savedHostedRooms() {
  const me = getPlayer();
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('contree.room.')) continue;
      const r = JSON.parse(localStorage.getItem(k));
      const fresh = Date.now() - (r?.savedAt || 0) < 6 * 3600 * 1000;
      if (r && r.hostPlayerId === me.id && fresh && r.table?.state?.phase !== 'gameEnd') out.push({ code: k.slice(13), started: !!r.started, savedAt: r.savedAt });
    }
  } catch { /* ignoré */ }
  return out.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).slice(0, 2);
}

function scoreOf(saved, team) {
  const seat = 0;
  const my = seat & 1;
  return saved.snapshot.state.scores[team === 0 ? my : 1 - my];
}

/* ================================================================== */
/* Solo                                                                 */
/* ================================================================== */

function soloScreen() {
  const st = getSettings();
  let level = levels().some(([id]) => id === st.botLevel) ? st.botLevel : 'expert';
  let target = st.target;
  const help = h('p.muted.small', LEVEL_HELP[level]);
  const el = h('div.screen.felt',
    h('div.wrap',
      header('Partie contre l\'ordinateur'),
      h('div.card-panel',
        h('h2', 'Niveau de l\'IA'),
        seg(levels(), level, (v) => { level = v; help.textContent = LEVEL_HELP[v]; }),
        help),
      h('div.card-panel',
        h('h2', 'Partie en'),
        seg(RULES.targetScores.map((t) => [t, `${t} pts`]), target, (v) => { target = v; })),
      h('button.btn.primary.block', { on: { click: () => { setSettings({ botLevel: level, target }); startSolo(level, target); } } }, h('span', { html: ICONS.play }), 'Distribuer')));
  app.append(el);
}

async function startSolo(level, target) {
  unlockAudio();
  const ai = await getAI();
  const me = getPlayer();
  const players = [
    { id: me.id, name: me.name || 'Vous', kind: 'human', connected: true },
    { id: 'bot1', name: BOT_NAMES[1], kind: 'bot', level },
    { id: 'bot2', name: BOT_NAMES[2], kind: 'bot', level },
    { id: 'bot3', name: BOT_NAMES[3], kind: 'bot', level },
  ];
  launchSolo({ players, config: { target }, ai, level });
}

async function resumeSolo(saved) {
  unlockAudio();
  const ai = await getAI();
  launchSolo({ snapshot: saved.snapshot, ai, level: saved.level });
}

function paceFor() {
  const f = { lent: 1.45, normal: 1, rapide: 0.6 }[getSettings().speed] || 1;
  return { bid: 850 * f, play: 700 * f, trickPause: 1400 * f, dealPause: 2300 * f };
}

function launchSolo({ players, config, snapshot, ai, level }) {
  endSession();
  const host = new TableHost({
    config, players, ai, snapshot,
    options: {
      pace: paceFor(),
      persist: (snap) => {
        try { localStorage.setItem(SOLO_KEY, JSON.stringify({ snapshot: snap, level })); } catch { /* ignoré */ }
      },
    },
  });
  if (snapshot) host.players[0].connected = true;
  const conn = new LocalConnection(host, 0);
  session = { host, conn, mode: 'solo', level };
  location.hash = '#/jeu';
  show(() => {
    const game = new GameScreen(app, conn, {
      mode: 'solo',
      hint: (v) => ai.hint(v),
      onExit: () => { localStorage.removeItem(SOLO_KEY); go('#/'); },
      onGameEnd: (v) => { recordGame(v, 'solo', level); localStorage.removeItem(SOLO_KEY); },
      openMenu: (g) => gameMenu(g),
    });
    trackHands(conn, 0);
    session.game = game;
    return game;
  });
  host.start();
}

function trackHands(conn, seatGetter) {
  let lastHand = null;
  conn.on('view', (v) => {
    if (v.phase === 'handEnd' && v.lastResult && lastHand !== v.handNo && v.seat >= 0) {
      lastHand = v.handNo;
      recordHand(v.lastResult, v.seat);
    }
  });
  void seatGetter;
}

/* ================================================================== */
/* Défis                                                                */
/* ================================================================== */

/** Monte un écran { el, destroy } renvoyé par les écrans du défi. */
function mount(x) {
  app.append(x.el || x);
  return x.el ? x : {};
}

function defiMenuScreen() {
  return mount(defiMenu({
    header, go,
    onStart: (key, n) => {
      const cur = savedRun();
      if (!cur) return startDefi(newRun(key, n));
      const done = cur.hands.filter((x) => x.diff !== null).length;
      confirmBox(done >= cur.n
        ? 'Ta série précédente n\'a pas fini d\'être analysée : en lancer une nouvelle l\'abandonne. On y va ?'
        : `Une série est en cours (${done}/${cur.n} donnes jouées). L'abandonner pour commencer celle-ci ?`,
      'Commencer', () => startDefi(newRun(key, n)));
    },
    onResume: () => {
      const r = savedRun();
      if (!r) return session?.mode === 'defi' ? go('#/defi/resultat') : show(defiMenuScreen);
      if (session?.mode === 'defi' && session.run.r.id === r.id) return go(session.run.played() >= r.n ? '#/defi/resultat' : '#/defi/jeu');
      resumeDefi(r);
    },
    onAbandon: () => confirmBox('Abandonner le défi en cours ? Il ne sera pas compté.', 'Abandonner', () => { endSession(); discardRun(); show(defiMenuScreen); }),
  }));
}

async function startDefi(record, snapshot = null) {
  unlockAudio();
  const ai = await getAI();
  let AiClient;
  try { ({ AiClient } = await import('../ai/client.js')); } catch { toast('Le défi a besoin de l\'IA, indisponible sur cet appareil.'); return; }
  endSession();
  if (!snapshot) discardRun();
  const analyst = new AiClient();
  const run = new DefiRun(record, { ai, analyst, playerName: getPlayer().name || 'Vous', snapshot, pace: paceFor() });
  session = { mode: 'defi', run, analyst, host: run.host, conn: run.conn };
  run.start();
  if (run.played() >= record.n) return go('#/defi/resultat');
  if (location.hash === '#/defi/jeu') showDefiGame();
  else location.hash = '#/defi/jeu';
}

function resumeDefi(saved) {
  let snap = null;
  try { snap = JSON.parse(localStorage.getItem('contree.defi.table')); } catch { /* ignoré */ }
  return startDefi(saved, snap);
}

function replayDefi() {
  const r = session?.mode === 'defi' ? session.run.r : lastRun();
  if (r) startDefi(newRun(r.key, r.n));
}

function showDefiGame() {
  const run = session.run;
  if (run.played() >= run.r.n) return go('#/defi/resultat');
  show(() => {
    const game = new GameScreen(app, run.conn, {
      mode: 'defi',
      onExit: () => go('#/defi'),
      onSeriesEnd: () => go('#/defi/resultat'),
      summaryExtra: (v) => summaryExtra(run, v),
      openMenu: (g) => gameMenu(g),
    });
    session.game = game;
    return game;
  });
}

/* ================================================================== */
/* Menu en jeu                                                          */
/* ================================================================== */

function gameMenu(game) {
  const st = getSettings();
  const isSolo = session?.mode === 'solo';
  const isDefi = session?.mode === 'defi';
  const content = h('div',
    h('h2', 'Menu'),
    h('div.card-panel', { style: { margin: '10px 0' } },
      h('div.row-setting', h('div.txt', 'Sons'), switchEl(st.sound, (v) => setSettings({ sound: v }))),
      h('div.row-setting', h('div.txt', 'Vitesse'), seg([['lent', 'Lente'], ['normal', 'Normale'], ['rapide', 'Rapide']], st.speed, (v) => {
        setSettings({ speed: v });
        if (session?.host) session.host.options.pace = paceFor();
      })),
      h('div.row-setting', h('div.txt', 'Quatre couleurs'), switchEl(st.fourColors, (v) => setSettings({ fourColors: v })))),
    h('div.actions',
      h('button.btn.primary.block', { on: { click: closeModal } }, 'Reprendre'),
      h('button.btn.block', { on: { click: () => { closeModal(); openRulesModal(); } } }, 'Règles'),
      isSolo ? h('button.btn.block', {
        on: {
          click: () => {
            closeModal();
            confirmBox('Abandonner cette partie et en commencer une nouvelle ?', 'Nouvelle partie', () => {
              localStorage.removeItem(SOLO_KEY);
              startSolo(session.level || st.botLevel, st.target);
            });
          },
        },
      }, 'Nouvelle partie') : null,
      isDefi ? h('button.btn.danger.block', { on: { click: () => { closeModal(); go('#/defi'); } } }, 'Menu des défis (défi sauvegardé)') : null,
      isDefi ? null : h('button.btn.danger.block', {
        on: {
          click: () => {
            closeModal();
            if (isSolo) go('#/');
            else if (session?.isHost) confirmBox('Quitter ? La table sera fermée pour tous les joueurs.', 'Fermer la table', () => { endSession({ forget: true }); go('#/'); });
            else confirmBox('Quitter la table ? L\'IA prendra votre place.', 'Quitter', () => go('#/'));
          },
        },
      }, isSolo ? 'Menu principal (partie sauvegardée)' : 'Quitter la table')));
  openModal(content);
  void game;
}

function confirmBox(text, okLabel, onOk) {
  openModal(h('div',
    h('p', { style: { textAlign: 'center', fontSize: '1.05rem', margin: '6px 0 4px' } }, text),
    h('div.actions',
      h('button.btn.primary.block', { on: { click: () => { closeModal(); onOk(); } } }, okLabel),
      h('button.btn.block', { on: { click: closeModal } }, 'Annuler'))));
}

function openRulesModal() {
  openModal(h('div.rules', h('h2', 'Règles de la contrée'), h('div', { html: rulesHtml() }),
    h('div.actions', h('button.btn.block', { on: { click: closeModal } }, 'Fermer'))));
}

/* ================================================================== */
/* Règles, réglages, statistiques                                       */
/* ================================================================== */

function rulesScreen() {
  app.append(h('div.screen.felt', h('div.wrap.rules', header('Règles de la contrée'), h('div.card-panel', { html: rulesHtml() }))));
}

function settingsScreen() {
  const st = getSettings();
  const me = getPlayer();
  const themeSw = (id, label, colors) => h('button.swatch', {
    'aria-pressed': String(st.theme === id),
    on: { click: () => { setSettings({ theme: id }); show(settingsScreen); } },
  }, h('div.sw', { style: { background: colors } }), label);
  const backSw = (id) => h('button.swatch', {
    'aria-pressed': String(st.back === id),
    on: { click: () => { setSettings({ back: id }); show(settingsScreen); } },
  }, h('img', { src: backUrl(id), alt: '' }), BACKS[id].label);
  const row = (label, sub, ctrl) => h('div.row-setting', h('div.txt', label, sub ? h('small', sub) : null), ctrl);
  const nameInput = h('input.text-input', { value: me.name, placeholder: 'Votre prénom', maxlength: 16 });
  nameInput.addEventListener('change', () => { setPlayerName(nameInput.value); toast('Nom enregistré'); });
  app.append(h('div.screen.felt', h('div.wrap',
    header('Réglages'),
    h('div.card-panel', h('h2', 'Joueur'), nameInput),
    h('div.card-panel', h('h2', 'Tapis'),
      h('div.swatches',
        themeSw('vert', 'Tapis vert', 'radial-gradient(#2f8a55,#0c3a25)'),
        themeSw('nuit', 'Nuit', 'radial-gradient(#2b2f3d,#0d0f15)'),
        themeSw('ocean', 'Océan', 'radial-gradient(#2a6fa8,#0b2a49)'))),
    h('div.card-panel', h('h2', 'Dos des cartes'), h('div.swatches', ...Object.keys(BACKS).map(backSw))),
    h('div.card-panel', h('h2', 'Jeu'),
      row('Vitesse des animations', null, seg([['lent', 'Lente'], ['normal', 'Normale'], ['rapide', 'Rapide']], st.speed, (v) => setSettings({ speed: v }))),
      row('Sens du jeu', st.clockwise ? 'Horaire (comme belote.com)' : 'Antihoraire (tradition)', seg([[true, 'Horaire'], [false, 'Antihoraire']], st.clockwise, (v) => { setSettings({ clockwise: v }); show(settingsScreen); })),
      row('Quatre couleurs', 'Carreau bleu, trèfle vert', switchEl(st.fourColors, (v) => setSettings({ fourColors: v }))),
      row('Marquer les atouts', 'Les atouts de ta main sont légèrement grisés.', switchEl(st.markTrumps !== false, (v) => setSettings({ markTrumps: v }))),
      row('Belote cochée par défaut', 'Pendant la donne, décoche la case « Annoncer la belote » pour jouer roi et dame sans rien dire.', switchEl(st.autoBelote, (v) => setSettings({ autoBelote: v }))),
      row('Toucher deux fois pour jouer', 'Évite les erreurs de doigt', switchEl(st.confirmPlay, (v) => setSettings({ confirmPlay: v }))),
      row('Bouton « Conseil » en solo', null, switchEl(st.showHints, (v) => setSettings({ showHints: v }))),
      row('Niveau « Machine »', 'L\'ancien Expert : il simule des centaines de donnes à chaque carte. Bien plus fort qu\'un humain, proposé seulement si tu l\'actives.', switchEl(!!st.showMachine, (v) => setSettings({ showMachine: v })))),
    h('div.card-panel', h('h2', 'Son et vibrations'),
      row('Sons', null, switchEl(st.sound, (v) => { setSettings({ sound: v }); if (v) { unlockAudio(); sfx.belote(); } })),
      row('Vibrations', null, switchEl(st.vibrate, (v) => setSettings({ vibrate: v })))),
  )));
}

function statsScreen() {
  const s = getStats();
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + ' %' : '—');
  const stat = (v, label) => h('div.stat', h('b', String(v)), h('span', label));
  const lv = ALL_LEVELS.map(([id, label]) => {
    const b = s.byLevel[id];
    return b ? h('tr', h('td', label), h('td.num', String(b.games)), h('td.num', String(b.wins)), h('td.num', pct(b.wins, b.games))) : null;
  }).filter(Boolean);
  app.append(h('div.screen.felt', h('div.wrap',
    header('Statistiques'),
    h('div.card-panel', h('div.stats-grid',
      stat(s.games, 'parties jouées'),
      stat(pct(s.wins, s.games), 'de victoires'),
      stat(s.hands, 'donnes jouées'),
      stat(pct(s.made, s.taken), `contrats réussis (${s.made}/${s.taken})`),
      stat(s.capots, 'capots réalisés'),
      stat(s.belotes, 'belotes annoncées'),
      stat(s.contresWon, 'contres gagnants'),
      stat(s.bestGame, 'meilleur score'))),
    lv.length ? h('div.card-panel', h('h2', 'Contre l\'ordinateur'),
      h('table.grid', h('thead', h('tr', h('th', 'Niveau'), h('th.num', 'Parties'), h('th.num', 'Victoires'), h('th.num', '%'))), h('tbody', ...lv))) : null,
    s.onlineGames ? h('div.card-panel', h('h2', 'En ligne'), h('p', `${s.onlineGames} parties, ${s.onlineWins} victoires (${pct(s.onlineWins, s.onlineGames)})`)) : null,
    h('button.btn.danger', { on: { click: () => confirmBox('Effacer toutes les statistiques ?', 'Effacer', () => { resetStats(); show(statsScreen); }) } }, 'Remettre à zéro'))));
}

/* ================================================================== */
/* En ligne                                                             */
/* ================================================================== */

function nameField() {
  const me = getPlayer();
  const input = h('input.text-input', { value: me.name, placeholder: 'Votre prénom', maxlength: 16, autocomplete: 'nickname' });
  return input;
}

function requireName(input) {
  const name = input.value.trim();
  if (!name) { toast('Choisissez un prénom'); input.focus(); return null; }
  setPlayerName(name);
  return name;
}

function onlineScreen() {
  const st = getSettings();
  const nameInput = nameField();
  let target = st.target, botLevel = st.botLevel, turn = 0;
  const codeInput = h('input.text-input.code-input', { placeholder: 'CODE', maxlength: 6, autocapitalize: 'characters', autocomplete: 'off', spellcheck: false });
  codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  const createBtn = h('button.btn.primary.block', {
    on: {
      click: async () => {
        const name = requireName(nameInput); if (!name) return;
        createBtn.disabled = true;
        try { await createOnline({ name, target, botLevel, turnTimeMs: turn }); } catch (e) { console.error(e); toast('Impossible de créer la table : ' + (e.message || e)); createBtn.disabled = false; }
      },
    },
  }, h('span', { html: ICONS.plus }), 'Créer une table');
  const joinBtn = h('button.btn.block', {
    on: {
      click: () => {
        const name = requireName(nameInput); if (!name) return;
        const code = codeInput.value.trim();
        if (code.length < 4) { toast('Entrez le code de la table'); return; }
        go('#join=' + code);
      },
    },
  }, h('span', { html: ICONS.enter }), 'Rejoindre');
  app.append(h('div.screen.felt', h('div.wrap',
    header('Jouer en ligne'),
    h('div.card-panel', h('h2', 'Votre prénom'), nameInput),
    h('div.card-panel', h('h2', 'Rejoindre une table'),
      h('div.field', codeInput), joinBtn),
    h('div.card-panel', h('h2', 'Créer une table'),
      h('div.field', h('label', 'Partie en'), seg(RULES.targetScores.map((t) => [t, `${t}`]), target, (v) => { target = v; })),
      h('div.field', h('label', 'Niveau des bots (sièges libres)'), seg(levels(), botLevel, (v) => { botLevel = v; })),
      h('div.field', h('label', 'Temps par coup'), seg([[0, 'Illimité'], [30000, '30 s'], [60000, '60 s']], turn, (v) => { turn = v; })),
      h('div', { style: { height: '6px' } }),
      createBtn),
    h('p.muted.small', 'Partagez le code ou le lien : vos amis rejoignent depuis leur téléphone ou leur ordinateur. Les sièges vides sont tenus par l\'IA. Les échanges sont chiffrés de bout en bout.'))));
}

async function createOnline({ name, target, botLevel, turnTimeMs, code }) {
  unlockAudio();
  const net = await getNet();
  const ai = await getAI();
  const me = getPlayer();
  endSession();
  const room = await net.createRoom({
    code, playerId: me.id, name, ai, botLevel,
    config: { target, botLevel, turnTimeMs },
    hostOptions: { pace: paceFor(), autoNextMs: 15000, turnTimeMs },
  });
  session = { room, conn: room.connection, mode: 'online', isHost: true };
  attachOnline(room.connection, room);
  history.replaceState(null, '', '#join=' + room.code);
  show(() => lobbyScreen(room));
}

async function joinFlow(code) {
  const me = getPlayer();
  if (!me.name) {
    show(() => {
      const nameInput = nameField();
      app.append(h('div.screen.felt', h('div.wrap',
        header('Rejoindre la table ' + code),
        h('div.card-panel', h('h2', 'Votre prénom'), nameInput,
          h('div', { style: { height: '10px' } }),
          h('button.btn.primary.block', { on: { click: () => { if (requireName(nameInput)) joinFlow(code); } } }, 'Rejoindre')))));
    });
    return;
  }
  unlockAudio();
  const net = await getNet();
  // Suis-je l'hôte de cette table (rechargement de page) ?
  const saved = net.savedHostRoom?.(code);
  if (saved) {
    try {
      const ai = await getAI();
      endSession();
      const room = await net.createRoom({ code, playerId: me.id, name: me.name, ai, botLevel: saved.botLevel, config: saved.config, hostOptions: { pace: paceFor(), autoNextMs: 15000 } });
      session = { room, conn: room.connection, mode: 'online', isHost: true };
      attachOnline(room.connection, room);
      if (room.lobby?.started) enterOnlineGame();
      else show(() => lobbyScreen(room));
      return;
    } catch (e) { console.warn('reprise hôte impossible', e); }
  }
  endSession();
  show(() => {
    app.append(h('div.screen.felt', h('div.wrap', header('Connexion…', '#/en-ligne'),
      h('div.card-panel', h('div.room-code', code), h('p.muted', { style: { textAlign: 'center' } }, 'Recherche de la table…')))));
  });
  try {
    const client = await net.joinRoom(code, { playerId: me.id, name: me.name });
    session = { room: client, conn: client, mode: 'online', isHost: false };
    attachOnline(client, client);
    if (!client.current?.()) show(() => lobbyScreen(client));
  } catch (e) {
    console.error(e);
    show(() => {
      app.append(h('div.screen.felt', h('div.wrap', header('Table introuvable', '#/en-ligne'),
        h('div.card-panel', h('p', `Impossible de rejoindre la table ${code}.`), h('p.muted.small', String(e.message || e)),
          h('button.btn.primary.block', { on: { click: () => joinFlow(code) } }, 'Réessayer')))));
    });
  }
}

function attachOnline(conn, room) {
  let entered = false;
  conn.on('view', (v) => {
    if (!session || session.conn !== conn) return;
    if (!entered && v && v.phase) {
      entered = true;
      enterOnlineGame();
    }
  });
  conn.on('lobby', (l) => {
    if (!session || session.conn !== conn) return;
    if (!l.started && entered) {
      // Retour au salon (nouvelle partie configurée par l'hôte)
      entered = false;
      if (session.game) { session.game.destroy(); session.game = null; }
      show(() => lobbyScreen(session.room));
    }
  });
  conn.on('error', (e) => { toast(e.message || 'Erreur réseau', 4000); if (e.kicked) go('#/'); });
  session.wake = import('../net/wakelock.js').then((m) => { m.keepAwake?.(true); return m.keepAwake; }).catch(() => null);
  void room;
}

function enterOnlineGame() {
  if (!session) return;
  const conn = session.conn;
  show(() => {
    const game = new GameScreen(app, conn, {
      mode: 'online',
      onExit: () => go('#/'),
      onGameEnd: (v) => recordGame(v, 'online'),
      openMenu: (g) => gameMenu(g),
    });
    session.game = game;
    trackHands(conn, null);
    return game;
  });
}

function lobbyScreen(room) {
  const me = getPlayer();
  const isHost = !!room.isHost;
  const statusEl = h('span.status-pill.connecting', 'Connexion…');
  const tableEl = h('div.lobby-table.felt');
  const qrBox = h('div.qr');
  const startBtn = isHost ? h('button.btn.primary.block', { on: { click: () => { room.start(); } } }, h('span', { html: ICONS.play }), 'Lancer la partie') : null;
  const waitEl = !isHost ? h('p.muted', { style: { textAlign: 'center' } }, 'En attente du lancement par l\'hôte…') : null;
  const link = room.link || (location.origin + location.pathname + '#join=' + room.code);

  const shareRow = h('div.share-row',
    h('button.btn.small', { html: ICONS.copy + '<span>Copier le lien</span>', on: { click: () => copy(link) } }),
    navigator.share ? h('button.btn.small', { html: ICONS.share + '<span>Partager</span>', on: { click: () => navigator.share({ title: 'Contrée', text: `Rejoins ma table de contrée (code ${room.code})`, url: link }).catch(() => {}) } }) : null);

  import('../../vendor/qrcode.mjs').then(({ qrcode }) => {
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    qrBox.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }).catch(() => {});

  const seatPos = (rel) => [[50, 86], [17, 50], [50, 14], [83, 50]][rel];
  const render = (lobby) => {
    if (!lobby) return;
    const mySeatIdx = lobby.seats.findIndex((s) => s.playerId === me.id);
    const base = mySeatIdx >= 0 ? mySeatIdx : 0;
    const cw = getSettings().clockwise;
    tableEl.replaceChildren(...lobby.seats.map((s, seat) => {
      const d = (seat - base + 4) & 3;
      const rel = d === 0 || d === 2 ? d : d === 1 ? (cw ? 1 : 3) : (cw ? 3 : 1);
      const [x, y] = seatPos(rel);
      const team = seat & 1;
      const mine = s.playerId === me.id;
      const el = h('button.lobby-seat' + (mine ? '.me' : '') + (s.kind === 'empty' ? '.free' : ''),
        { style: { left: x + '%', top: y + '%' } },
        h('div.tm.t' + (team === (base & 1) ? 0 : 1), team === (base & 1) ? 'Nous' : 'Eux'),
        h('div.nm', s.kind === 'empty' ? 'Libre' : s.kind === 'bot' ? '🤖 IA' : s.name + (mine ? ' (vous)' : '')),
        s.kind === 'human' ? h('div.st', h('span.dot' + (s.connected === false ? '.off' : '')), s.connected === false ? 'déconnecté' : (lobby.hostId === s.playerId ? 'hôte' : 'prêt')) : h('div.st', s.kind === 'empty' ? (isHost ? 'IA si vide' : 'S\'asseoir ici') : 'Tenu par l\'IA'));
      el.addEventListener('click', () => onSeat(seat, s, lobby));
      return el;
    }));
    const n = lobby.players.filter((p) => p.connected !== false).length;
    if (startBtn) startBtn.textContent = `Lancer la partie (${n} joueur${n > 1 ? 's' : ''})`;
  };

  const onSeat = (seat, s, lobby) => {
    if (isHost) {
      const options = [];
      if (s.playerId !== me.id) options.push(['Me placer ici', () => room.assignSeat(seat, me.id)]);
      if (s.kind !== 'bot') options.push(['Mettre l\'IA', () => room.assignSeat(seat, 'bot')]);
      if (s.kind !== 'empty' && s.playerId !== me.id) options.push(['Libérer le siège', () => room.assignSeat(seat, null)]);
      const spect = lobby.players.filter((p) => p.seat === null || p.seat === undefined);
      for (const p of spect) options.push([`Placer ${p.name}`, () => room.assignSeat(seat, p.playerId)]);
      if (s.kind === 'human' && s.playerId !== me.id) options.push([`Exclure ${s.name}`, () => room.kick(s.playerId)]);
      openModal(h('div', h('h2', `Siège ${['Sud', 'Ouest', 'Nord', 'Est'][seat]}`),
        h('div.actions', ...options.map(([label, fn]) => h('button.btn.block', { on: { click: () => { closeModal(); fn(); } } }, label)),
          h('button.btn.ghost.block', { on: { click: closeModal } }, 'Annuler'))));
    } else if (s.kind !== 'human') {
      room.sit(seat);
    }
  };

  const unsubs = [
    room.on('lobby', render),
    room.on('status', (st) => {
      statusEl.className = 'status-pill ' + (st.state || 'online');
      statusEl.textContent = st.state === 'online' ? (isHost ? 'Table ouverte' : 'Connecté') : st.state === 'offline' ? 'Hors ligne' : 'Connexion…';
    }),
  ];
  if (room.lobby) render(room.lobby);
  if (room.status) statusEl.className = 'status-pill ' + room.status.state;

  app.append(h('div.screen.felt', h('div.wrap',
    header('Table en ligne', '#/en-ligne'),
    h('div.card-panel', { style: { textAlign: 'center' } },
      h('div.muted.small', 'Code de la table'),
      h('div.room-code', room.code),
      shareRow, qrBox, statusEl),
    h('div.card-panel', h('h2', 'Places'), tableEl,
      h('p.muted.small', isHost ? 'Touchez un siège pour y placer quelqu\'un, l\'IA, ou le libérer.' : 'Touchez un siège libre pour vous y asseoir.')),
    startBtn, waitEl)));
  return { destroy: () => unsubs.forEach((u) => u?.()) };
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Lien copié'); } catch {
    const ta = h('textarea', { value: text });
    document.body.append(ta); ta.select();
    try { document.execCommand('copy'); toast('Lien copié'); } catch { toast(text, 5000); }
    ta.remove();
  }
}

/* ================================================================== */
/* Démarrage                                                            */
/* ================================================================== */

applyTheme();
window.addEventListener('hashchange', route);
document.addEventListener('pointerdown', unlockAudio, { once: true });
route();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// Pour les tests automatisés.
window.__contree = { get session() { return session; }, go };
