// Rappels sans serveur : un fichier calendrier (.ics) avec un rendez-vous par jour actif, à 8 h,
// et une alarme pour chaque créneau choisi. Le téléphone s'occupe d'envoyer les rappels.
// Jamais d'événement ni d'alarme pendant Chabbat / Yom Tov, ni après l'allumage des bougies la veille.

import { candleTime } from './jewish.js';
import { addDays, RELEASE_HOUR } from './dates.js';
import { reminderText } from './packs.js';
import { L as tr } from '../i18n.js';

const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

function fold(line) {
  // RFC 5545 : lignes de 75 octets max.
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = []; let cur = ''; let len = 0;
  for (const ch of line) {
    const l = new TextEncoder().encode(ch).length;
    if (len + l > (out.length ? 74 : 75)) { out.push(cur); cur = ''; len = 0; }
    cur += ch; len += l;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const toMinutes = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

/** Créneaux retenus pour une date : on retire ceux qui tombent après l'allumage des bougies. */
export function slotsForDate(iso, slots, cal, isFriday) {
  const candles = candleTime(iso, cal);
  return slots.filter((s) => {
    if (candles) return toMinutes(s) < toMinutes(candles) - 15;
    if (isFriday) return toMinutes(s) < 15 * 60; // sans données : prudence le vendredi après-midi
    return true;
  });
}

/**
 * @param entries   déroulé du défi (buildTimeline)
 * @param opts      { pack, tz, slots: ['09:00', …], cal, appUrl, today, challengeId, uidSeed }
 */
export function buildIcs(entries, { pack, tz, slots, cal, appUrl, today, challengeId }) {
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cinq Minutes//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(`${tr('Cinq Minutes', 'Five Minutes')} · ${pack.name}`)}`, `X-WR-TIMEZONE:${tz}`];
  const sorted = [...slots].sort();
  for (const e of entries) {
    if (e.rest || e.date < today || e.status === 'completed') continue;
    const d = e.date.replace(/-/g, '');
    const day = pack.days?.find((x) => x.day_number === e.day);
    const link = `${appUrl}#/jour/${e.day}`;
    const isFriday = new Date(`${e.date}T12:00:00Z`).getUTCDay() === 5;
    const daySlots = slotsForDate(e.date, sorted, cal, isFriday);
    L.push('BEGIN:VEVENT');
    L.push(`UID:${challengeId}-${e.day}@cinq-minutes`);
    L.push(`DTSTAMP:${stamp}`);
    L.push(`DTSTART;TZID=${tz}:${d}T${pad(RELEASE_HOUR)}0000`);
    L.push(`DTEND;TZID=${tz}:${d}T${pad(RELEASE_HOUR)}0500`);
    L.push(`SUMMARY:${esc(`${tr('Cinq Minutes', 'Five Minutes')} · ${tr('Jour', 'Day')} ${e.day}/${pack.duration_days}${day?.title ? ` — ${day.title}` : ''}`)}`);
    L.push(`DESCRIPTION:${esc(`${reminderText(pack, '08:00')}\n\n${link}`)}`);
    L.push(`URL:${link}`);
    L.push('TRANSP:TRANSPARENT');
    L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0M', `DESCRIPTION:${esc(reminderText(pack, '08:00'))}`, 'END:VALARM');
    for (const s of daySlots) {
      const delta = toMinutes(s) - RELEASE_HOUR * 60;
      if (delta <= 0) continue;
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:PT${delta}M`, `DESCRIPTION:${esc(reminderText(pack, s))}`, 'END:VALARM');
    }
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

/** Aperçu lisible des rappels prévus (journal « ce qui serait envoyé »). */
export function reminderPlan(entries, { pack, slots, cal, today, days = 7 }) {
  const out = [];
  for (const e of entries) {
    if (e.date < today) continue;
    if (out.length >= days) break;
    if (e.rest) { out.push({ date: e.date, rest: e.rest, items: [] }); continue; }
    const isFriday = new Date(`${e.date}T12:00:00Z`).getUTCDay() === 5;
    const s = ['08:00', ...slotsForDate(e.date, [...slots].sort(), cal, isFriday)];
    out.push({ date: e.date, day: e.day, items: s.map((t) => ({ time: t, text: reminderText(pack, t) })) });
  }
  return out;
}

export { addDays };
