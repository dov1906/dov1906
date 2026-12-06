// Réglages persistants et identité du joueur.

const KEY = 'contree.settings';
const PKEY = 'contree.player';

export const DEFAULT_SETTINGS = {
  theme: 'vert',            // vert | nuit | ocean
  back: 'bordeaux',         // bordeaux | royal | foret
  fourColors: false,
  clockwise: true,          // sens du jeu affiché (belote.com : sens horaire)
  speed: 'normal',          // lent | normal | rapide
  sound: true,
  vibrate: true,
  autoBelote: true,
  markTrumps: true,         // atouts légèrement grisés dans la main
  confirmPlay: false,       // toucher deux fois pour jouer
  botLevel: 'expert',
  showMachine: false,       // propose le niveau « Machine » (l'ancien Expert qui simule)
  target: 1000,
  showHints: true,
};

let settings = load();
const listeners = new Set();

function load() {
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(KEY)) || {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function getSettings() { return settings; }

export function setSettings(patch) {
  settings = { ...settings, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* quota */ }
  applyTheme();
  for (const fn of listeners) fn(settings);
}

export function onSettings(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function speedFactor() {
  return { lent: 1.45, normal: 1, rapide: 0.6 }[settings.speed] || 1;
}

export function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  const colors = { vert: '#0f3d26', nuit: '#12131a', ocean: '#0c2c4a' };
  if (meta) meta.setAttribute('content', colors[settings.theme] || colors.vert);
  root.style.setProperty('--speed', String(speedFactor()));
  root.classList.toggle('reduced-motion', matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function randomId() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getPlayer() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(PKEY)); } catch { /* ignoré */ }
  if (!p || !p.id) {
    p = { id: randomId(), name: '' };
    try { localStorage.setItem(PKEY, JSON.stringify(p)); } catch { /* ignoré */ }
  }
  return p;
}

export function setPlayerName(name) {
  const p = getPlayer();
  p.name = String(name || '').trim().slice(0, 16);
  localStorage.setItem(PKEY, JSON.stringify(p));
  return p;
}
