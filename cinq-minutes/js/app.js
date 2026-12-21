// Point d'entrée : état, packs, calendrier juif, routeur et rendu.
import { createStore, STORAGE_KEY } from './core/store.js';
import { studyDate } from './core/dates.js';
import { loadBuiltinPacks, allPacks, packById } from './core/packs.js';
import { buildTimeline } from './core/challenge.js';
import { cityById, hebcalUrl, parseHebcal, mergeCal } from './core/jewish.js';
import { html, raw, icon, logo, $, toast } from './ui/dom.js';
import * as Today from './ui/today.js';
import * as Calendar from './ui/calendar.js';
import * as Stats from './ui/stats.js';
import * as Profile from './ui/profile.js';
import * as Welcome from './ui/welcome.js';
import { L, setLang, detectLang, getLang } from './i18n.js';

const store = createStore();
let builtin = [];
const calendars = new Map(); // geonameid → { yomtov, candles }

// ---------- Thème ----------
const media = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const pref = store.get().settings.theme;
  document.documentElement.dataset.theme = pref === 'auto' ? (media.matches ? 'dark' : 'light') : pref;
  document.documentElement.style.setProperty('--text-scale', String(store.get().settings.textSize || 1));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', document.documentElement.dataset.theme === 'dark' ? '#14120f' : '#f6f2ea');
}
media.addEventListener?.('change', applyTheme);

// ---------- Calendrier juif ----------
const CAL_KEY = (id) => `cinq-minutes:cal:${id}`;
async function ensureCalendar(cityId) {
  if (calendars.has(cityId)) return calendars.get(cityId);
  let cal = { yomtov: {}, candles: {} };
  try { cal = mergeCal(cal, await (await fetch(`./data/jewish/${cityId}.json`)).json()); } catch { /* pas de fichier embarqué */ }
  try { const c = JSON.parse(localStorage.getItem(CAL_KEY(cityId)) || 'null'); if (c?.data) cal = mergeCal(cal, c.data); } catch { /* */ }
  calendars.set(cityId, cal);
  refreshCalendar(cityId); // mise à jour en ligne, en arrière-plan
  return cal;
}
async function refreshCalendar(cityId) {
  try {
    const cached = JSON.parse(localStorage.getItem(CAL_KEY(cityId)) || 'null');
    if (cached && Date.now() - cached.at < 7 * 86400000) return;
    const city = cityById(cityId);
    const start = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 420 * 86400000).toISOString().slice(0, 10);
    const res = await fetch(hebcalUrl(city, start, end));
    if (!res.ok) return;
    const data = parseHebcal(await res.json());
    localStorage.setItem(CAL_KEY(cityId), JSON.stringify({ at: Date.now(), data }));
    calendars.set(cityId, mergeCal(calendars.get(cityId), data));
    render();
  } catch { /* hors ligne : on garde le calendrier embarqué */ }
}

// ---------- Contexte partagé par les vues ----------
export function context() {
  const state = store.get();
  const profile = store.currentProfile();
  const packs = allPacks(builtin, state);
  const now = new Date();
  const tz = profile?.timezone || 'Europe/Paris';
  const today = studyDate(now, tz);
  const cal = calendars.get(profile?.cityId) || { yomtov: {}, candles: {} };
  const challenge = store.activeChallenge(profile);
  const pack = challenge ? packById(packs, challenge.packId) : null;
  const timeline = challenge && pack ? buildTimeline(challenge, pack, cal, today) : [];
  return { store, state, profile, packs, builtin, now, tz, today, cal, challenge, pack, timeline, navigate, render, ensureCalendar,
    timelineFor: (ch) => { const p = packById(packs, ch.packId); return p ? buildTimeline(ch, p, cal, today) : []; } };
}

// ---------- Routeur ----------
const ROUTES = [
  { re: /^\/$/, view: Today.view, tab: 'today' },
  { re: /^\/jour\/(\d+)$/, view: (c, m) => Today.dayView(c, Number(m[1])), tab: 'today' },
  { re: /^\/calendrier$/, view: Calendar.view, tab: 'calendar' },
  { re: /^\/stats$/, view: Stats.view, tab: 'stats' },
  { re: /^\/profil$/, view: Profile.view, tab: 'profile' },
  { re: /^\/profils$/, view: Welcome.pickerView, bare: true, public: true },
  { re: /^\/bienvenue$/, view: Welcome.view, bare: true, public: true },
  { re: /^\/nouveau-defi$/, view: Welcome.newChallengeView, tab: 'profile' },
  { re: /^\/transfert\/(.+)$/, view: (c, m) => Welcome.transferView(c, m[1]), bare: true, public: true },
  { re: /^\/admin(?:\/(.*))?$/, view: async (c, m) => (await import('./ui/admin.js')).view(c, m[1] || ''), tab: 'profile' },
];

export function navigate(path, { replace = false } = {}) {
  const h = `#${path}`;
  if (replace) history.replaceState(null, '', h); else if (location.hash !== h) { location.hash = h; return; }
  render();
}

function currentPath() { return (location.hash.replace(/^#/, '') || '/').split('?')[0]; }


const TABS = () => [
  { id: 'today', href: '#/', label: L('Aujourd’hui', 'Today'), icon: 'today' },
  { id: 'calendar', href: '#/calendrier', label: L('Calendrier', 'Calendar'), icon: 'calendar' },
  { id: 'stats', href: '#/stats', label: 'Stats', icon: 'chart' },
  { id: 'profile', href: '#/profil', label: L('Profil', 'Profile'), icon: 'user' },
];

/** Titre, langue du document et textes d'installation suivent la langue choisie. */
function applyLang() {
  const lang = setLang(store.get().settings.lang || getLang());
  const name = L('Cinq Minutes', 'Five Minutes');
  if (document.title !== name) document.title = name;
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', name);
  document.querySelector('meta[name="description"]')?.setAttribute('content', L(
    'Cinq minutes d’étude par jour, pendant trente jours. Un contenu chaque matin à 8 h, Chabbat et fêtes respectés.',
    'Five minutes of study a day, for thirty days. A new lesson every morning at 8, Shabbat and holidays respected.'));
  return lang;
}

let renderSeq = 0;
export async function render() {
  const seq = ++renderSeq;
  applyTheme();
  applyLang();
  const path = currentPath();
  const route = ROUTES.find((r) => r.re.test(path)) || ROUTES[0];
  const state = store.get();
  const profile = store.currentProfile();
  if (!route.public && !profile) {
    return navigate(state.profiles.length ? '/profils' : '/bienvenue', { replace: true });
  }
  if (profile) await ensureCalendar(profile.cityId);
  if (seq !== renderSeq) return;
  const ctx = context();
  document.documentElement.dataset.accent = ctx.pack?.accent || 'indigo';
  const out = await route.view(ctx, path.match(route.re));
  if (seq !== renderSeq || out == null) return;
  const root = $('#app');
  const nav = route.bare ? '' : html`
    <nav class="tabbar" aria-label="Navigation">${TABS().map((t) => html`<a href="${t.href}" ${t.id === route.tab ? raw('aria-current="page"') : ''}>${icon(t.icon)}<span>${t.label}</span></a>`)}</nav>`;
  const top = route.bare ? '' : html`
    <header class="topbar">
      <a class="brand" href="#/">${logo()}<span>${L('Cinq Minutes', 'Five Minutes')}</span></a>
      <span class="spacer"></span>
      <nav class="topnav" aria-label="Navigation">${TABS().map((t) => html`<a href="${t.href}" ${t.id === route.tab ? raw('aria-current="page"') : ''}>${t.label}</a>`)}</nav>
    </header>`;
  root.innerHTML = String(html`<div class="app">${top}<main id="main">${out.html ?? out}</main>${nav}</div>`);
  out.mount?.(root.querySelector('main'), ctx);
  if (!out.keepScroll) window.scrollTo(0, 0);
}

// ---------- Démarrage ----------
async function boot() {
  // Langue : ?lang=en dans l'adresse (lien à partager) est retenu, puis retiré de l'adresse.
  const lang = detectLang(store.get().settings.lang);
  if (store.get().settings.lang !== lang) store.update((d) => { d.settings.lang = lang; });
  if (new URLSearchParams(location.search).has('lang')) history.replaceState(null, '', location.pathname + location.hash);
  applyLang();
  applyTheme();
  try { builtin = await loadBuiltinPacks(); }
  catch { toast(L('Impossible de charger les contenus. Vérifie la connexion.', 'Could not load the lessons. Check your connection.')); }
  window.addEventListener('hashchange', render);
  window.addEventListener('storage', (e) => { if (e.key === STORAGE_KEY) location.reload(); });
  // À 8 h pile (ou au retour sur l'onglet), le contenu du jour change : on redessine.
  let lastDay = context().today;
  const tick = () => { const t = context().today; if (t !== lastDay) { lastDay = t; render(); } };
  setInterval(tick, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  await render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}
boot();
