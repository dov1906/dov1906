// Chabbat et Yom Tov : données Hebcal (www.hebcal.com, CORS ouvert), mises en cache,
// avec un calendrier embarqué en secours (data/jewish/<geonameid>.json) pour fonctionner hors ligne.

import { weekday } from './dates.js';
import { getLang } from '../i18n.js';

export const CITIES = [
  { id: 2988507, name: 'Paris', country: 'France', tz: 'Europe/Paris' },
  { id: 2996944, name: 'Lyon', country: 'France', tz: 'Europe/Paris' },
  { id: 2995469, name: 'Marseille', country: 'France', tz: 'Europe/Paris' },
  { id: 2990440, name: 'Nice', country: 'France', tz: 'Europe/Paris' },
  { id: 2973783, name: 'Strasbourg', country: 'France', tz: 'Europe/Paris' },
  { id: 2972315, name: 'Toulouse', country: 'France', tz: 'Europe/Paris' },
  { id: 2800866, name: 'Bruxelles', country: 'Belgique', tz: 'Europe/Brussels' },
  { id: 2660646, name: 'Genève', country: 'Suisse', tz: 'Europe/Zurich' },
  { id: 2643743, name: 'Londres', country: 'Royaume-Uni', tz: 'Europe/London' },
  { id: 281184, name: 'Jérusalem', country: 'Israël', tz: 'Asia/Jerusalem', israel: true },
  { id: 293397, name: 'Tel Aviv', country: 'Israël', tz: 'Asia/Jerusalem', israel: true },
  { id: 5128581, name: 'New York', country: 'États-Unis', tz: 'America/New_York' },
  { id: 5368361, name: 'Los Angeles', country: 'États-Unis', tz: 'America/Los_Angeles' },
  { id: 4164138, name: 'Miami', country: 'États-Unis', tz: 'America/New_York' },
  { id: 6077243, name: 'Montréal', country: 'Canada', tz: 'America/Toronto' },
];
const CITY_EN = { Bruxelles: 'Brussels', 'Genève': 'Geneva', Londres: 'London', 'Jérusalem': 'Jerusalem', 'Montréal': 'Montreal' };
const COUNTRY_EN = { France: 'France', Belgique: 'Belgium', Suisse: 'Switzerland', 'Royaume-Uni': 'United Kingdom', 'Israël': 'Israel', 'États-Unis': 'United States', Canada: 'Canada' };
export const cityName = (c) => (getLang() === 'en' && CITY_EN[c.name]) || c.name;
export const countryName = (c) => (getLang() === 'en' && COUNTRY_EN[c.country]) || c.country;

// Noms des fêtes (Hebcal en français) → anglais.
const HOLIDAY_EN = [[/Pessah/g, 'Pesach'], [/Chavou[’']ot/g, 'Shavuot'], [/Roch Hachanah?/g, 'Rosh Hashana'], [/Yom Kippour/g, 'Yom Kippur'],
  [/Soukkot/g, 'Sukkot'], [/Chemini Atz[ée]ret/g, 'Shmini Atzeret'], [/Simhat Torah/g, 'Simchat Torah']];
export function holidayName(label) {
  if (getLang() !== 'en') return label;
  return HOLIDAY_EN.reduce((s, [re, en]) => s.replace(re, en), String(label));
}
export const cityById = (id) => CITIES.find((c) => c.id === Number(id)) || CITIES[0];

const clean = (s) => String(s).replace(/\u0332/g, '').replace(/’’/g, '"').trim();

/** Transforme la réponse JSON de Hebcal en { yomtov: {iso: titre}, candles: {iso: 'HH:MM'} }. */
export function parseHebcal(json) {
  const out = { yomtov: {}, candles: {} };
  for (const it of json?.items || []) {
    const iso = String(it.date).slice(0, 10);
    if (it.category === 'holiday' && it.yomtov) out.yomtov[iso] = clean(it.title);
    if (it.category === 'candles') out.candles[iso] = String(it.date).slice(11, 16);
  }
  return out;
}

export function hebcalUrl(city, start, end) {
  const q = new URLSearchParams({
    v: '1', cfg: 'json', maj: 'on', min: 'off', mod: 'off', nx: 'off', ss: 'off', mf: 'off',
    c: 'on', M: 'on', s: 'off', lg: 'fr', geo: 'geoname', geonameid: String(city.id),
    i: city.israel ? 'on' : 'off', start, end,
  });
  return `https://www.hebcal.com/hebcal?${q}`;
}

export function mergeCal(...cals) {
  const out = { yomtov: {}, candles: {} };
  for (const c of cals) if (c) { Object.assign(out.yomtov, c.yomtov); Object.assign(out.candles, c.candles); }
  return out;
}

/** Statut d'une date : null si jour ordinaire, sinon { kind: 'shabbat'|'yomtov', label }. */
export function restInfo(iso, cal) {
  const yt = cal?.yomtov?.[iso];
  if (yt) return { kind: 'yomtov', label: holidayName(yt) };
  if (weekday(iso) === 6) return { kind: 'shabbat', label: getLang() === 'en' ? 'Shabbat' : 'Chabbat' };
  return null;
}

/** Heure d'allumage des bougies ce jour-là (veille de Chabbat ou de fête), sinon null. */
export function candleTime(iso, cal) { return cal?.candles?.[iso] || null; }
