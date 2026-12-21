// Dates « civiles » en ISO (AAAA-MM-JJ), calculées sans dépendre du fuseau de l'appareil.
// Toute l'arithmétique passe par UTC à midi, ce qui évite les pièges des changements d'heure.

export const RELEASE_HOUR = 8; // le contenu du jour sort à 8 h (heure locale du profil)

const fmtCache = new Map();
function formatter(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
    }));
  }
  return fmtCache.get(tz);
}

/** Heure locale d'un instant dans un fuseau donné. */
export function localParts(date, tz) {
  const out = {};
  for (const p of formatter(tz).formatToParts(date)) out[p.type] = p.value;
  return {
    iso: `${out.year}-${out.month}-${out.day}`,
    hour: Number(out.hour), minute: Number(out.minute),
  };
}

export function deviceTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris'; } catch { return 'Europe/Paris'; }
}

export function isValidTimeZone(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

const toUTC = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d, 12); };
const fromUTC = (t) => new Date(t).toISOString().slice(0, 10);

export function addDays(iso, n) { return fromUTC(toUTC(iso) + n * 86400000); }
export function diffDays(a, b) { return Math.round((toUTC(b) - toUTC(a)) / 86400000); }
/** 0 = dimanche … 6 = samedi */
export function weekday(iso) { return new Date(toUTC(iso)).getUTCDay(); }
export function isIsoDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUTC(toUTC(s)) === s; }

/**
 * La « journée d'étude » en cours : elle commence à 8 h et dure 24 h.
 * Avant 8 h, on est encore dans la journée de la veille.
 */
export function studyDate(now, tz, releaseHour = RELEASE_HOUR) {
  const { iso, hour } = localParts(now, tz);
  return hour < releaseHour ? addDays(iso, -1) : iso;
}

/** Instant (Date) où commence la journée d'étude `iso` (à 8 h, heure locale). */
export function releaseInstant(iso, tz, releaseHour = RELEASE_HOUR) {
  return zonedInstant(iso, releaseHour, 0, tz);
}

/** Convertit une heure locale (date + h:m dans tz) en instant absolu. */
export function zonedInstant(iso, h, m, tz) {
  const [y, mo, d] = iso.split('-').map(Number);
  let guess = Date.UTC(y, mo - 1, d, h, m);
  for (let i = 0; i < 3; i++) {
    const p = localParts(new Date(guess), tz);
    const seen = Date.UTC(...p.iso.split('-').map((v, k) => (k === 1 ? Number(v) - 1 : Number(v))), p.hour, p.minute);
    const want = Date.UTC(y, mo - 1, d, h, m);
    if (seen === want) break;
    guess += want - seen;
  }
  return new Date(guess);
}

import { getLang } from '../i18n.js';

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Initiales des jours, dimanche en premier, dans la langue courante. */
export function daysShort() { return getLang() === 'en' ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'] : ['D', 'L', 'M', 'M', 'J', 'V', 'S']; }

/** Date lisible dans la langue courante (« lundi 21 décembre » / « Monday, 21 December »). */
export function frDate(iso, { weekday: wd = true, year = false } = {}) {
  const [y, m, d] = iso.split('-').map(Number);
  if (getLang() === 'en') {
    const s = `${d} ${MONTHS_EN[m - 1]}${year ? ' ' + y : ''}`;
    return wd ? `${DAYS_EN[weekday(iso)]}, ${s}` : s;
  }
  const s = `${d === 1 ? '1er' : d} ${MONTHS[m - 1]}${year ? ' ' + y : ''}`;
  return wd ? `${DAYS[weekday(iso)]} ${s}` : s;
}
export function frMonth(iso) {
  const [y, m] = iso.split('-').map(Number);
  return `${(getLang() === 'en' ? MONTHS_EN : MONTHS)[m - 1]} ${y}`;
}
