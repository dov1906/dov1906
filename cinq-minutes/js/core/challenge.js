// Le déroulé d'un défi : quelle date porte quel contenu, et l'état de chaque jour.
//
// Règles (celles du cahier des charges) :
// - un contenu par jour actif, il sort à 8 h ; la journée d'étude dure jusqu'au lendemain 8 h ;
// - Chabbat et Yom Tov (si le pack les respecte) : jour « repos », aucun contenu, la série n'est pas cassée,
//   et le contenu n'est pas consommé (le défi dure donc un peu plus de 30 jours calendaires) ;
// - pas de rattrapage : un jour passé non fait est « manqué », on peut le relire mais plus le valider ;
// - la note se donne une seule fois.

import { addDays, diffDays } from './dates.js';
import { restInfo } from './jewish.js';
import { L } from '../i18n.js';

export const STATUS = {
  COMPLETED: 'completed', MISSED: 'missed', TODAY: 'today', LOCKED: 'locked', REST: 'rest',
};

/** Liste des dates du défi, de la date de début jusqu'au dernier contenu. */
export function buildTimeline(challenge, pack, cal, today) {
  const duration = Math.max(1, Number(pack?.duration_days) || pack?.days?.length || 30);
  const progress = challenge.progress || {};
  const entries = [];
  let d = challenge.startDate;
  let k = 0;
  for (let guard = 0; k < duration && guard < duration * 3 + 60; guard++) {
    const rest = pack?.observes_shabbat ? restInfo(d, cal) : null;
    if (rest) {
      entries.push({ date: d, rest, status: STATUS.REST, future: d > today });
    } else {
      k += 1;
      const p = progress[k];
      let status;
      if (p?.completedAt) status = STATUS.COMPLETED;
      else if (d > today) status = STATUS.LOCKED;
      else if (d === today) status = STATUS.TODAY;
      else status = STATUS.MISSED;
      entries.push({ date: d, day: k, status, progress: p || null });
    }
    d = addDays(d, 1);
  }
  return entries;
}

/** Résumé utile à l'écran « Aujourd'hui ». */
export function situation(entries, today) {
  if (!entries.length) return { phase: 'empty' };
  const first = entries[0].date;
  const last = entries[entries.length - 1].date;
  if (today < first) return { phase: 'upcoming', startsIn: diffDays(today, first), first };
  if (today > last) return { phase: 'finished' };
  const entry = entries.find((e) => e.date === today);
  if (entry?.rest) {
    const next = entries.find((e) => e.date > today && !e.rest);
    return { phase: 'rest', entry, next };
  }
  return { phase: 'active', entry };
}

export function streaks(entries, today) {
  let current = 0; let longest = 0;
  for (const e of entries) {
    if (e.date > today) break;
    if (e.status === STATUS.COMPLETED) { current += 1; longest = Math.max(longest, current); }
    else if (e.status === STATUS.MISSED) current = 0;
    // repos : neutre ; aujourd'hui pas encore fait : neutre
  }
  return { current, longest };
}

export function stats(entries, pack, today) {
  const active = entries.filter((e) => !e.rest);
  const completed = active.filter((e) => e.status === STATUS.COMPLETED);
  const missed = active.filter((e) => e.status === STATUS.MISSED);
  const elapsed = completed.length + missed.length;
  const rated = completed.filter((e) => e.progress?.rating);
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const byCat = new Map();
  for (const e of rated) {
    const cat = pack?.days?.find((x) => x.day_number === e.day)?.category || L('Sans catégorie', 'Uncategorized');
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(e.progress.rating);
  }
  const categories = [...byCat].map(([category, rs]) => ({ category, average: avg(rs), count: rs.length }))
    .sort((a, b) => b.average - a.average || b.count - a.count);
  const feedback = completed
    .filter((e) => e.progress?.feedback)
    .map((e) => ({ day: e.day, date: e.date, rating: e.progress.rating, text: e.progress.feedback,
      title: pack?.days?.find((x) => x.day_number === e.day)?.title || '' }))
    .reverse();
  return {
    total: active.length,
    completed: completed.length,
    missed: missed.length,
    rest: entries.filter((e) => e.rest && e.date <= today).length,
    completionRate: elapsed ? completed.length / elapsed : null,
    averageRating: avg(rated.map((e) => e.progress.rating)),
    ratedCount: rated.length,
    categories,
    favorites: categories.filter((c) => c.average >= 4).slice(0, 3),
    lowest: categories.length > 1 ? [...categories].reverse().filter((c) => c.average < 3.5).slice(0, 3) : [],
    feedback,
    ...streaks(entries, today),
  };
}

/** Une phrase d'analyse des goûts, dès 3 notes. */
export function insight(s) {
  if (s.ratedCount < 3) {
    const left = 3 - s.ratedCount;
    return L(`Encore ${left} note${left > 1 ? 's' : ''} et une première tendance apparaîtra.`,
      `${left} more rating${left === 1 ? '' : 's'} and a first trend will appear.`);
  }
  const top = s.categories[0];
  const low = s.categories.length > 1 ? s.categories[s.categories.length - 1] : null;
  let txt = L(`Ce qui te parle le plus pour l'instant : « ${top.category} » (${top.average.toFixed(1)}/5).`,
    `What speaks to you most so far: “${top.category}” (${top.average.toFixed(1)}/5).`);
  if (low && low.average < top.average - 0.4) {
    txt += L(` Moins : « ${low.category} » (${low.average.toFixed(1)}/5).`, ` Less so: “${low.category}” (${low.average.toFixed(1)}/5).`);
  }
  return txt;
}

/** Les jalons de régularité, sobres (fonction : les textes suivent la langue courante). */
export const milestones = () => [
  { days: 3, label: L('Trois jours d’affilée', 'Three days in a row'), text: L('Le rituel commence à prendre.', 'The ritual is starting to take hold.') },
  { days: 7, label: L('Une semaine', 'One week'), text: L('Sept jours de suite. La régularité s’installe.', 'Seven days in a row. Consistency is settling in.') },
  { days: 14, label: L('Deux semaines', 'Two weeks'), text: L('Quatorze jours. Ce n’est plus un effort, c’est une habitude.', 'Fourteen days. It is no longer an effort, it is a habit.') },
  { days: 21, label: L('Trois semaines', 'Three weeks'), text: L('Vingt et un jours de suite.', 'Twenty-one days in a row.') },
  { days: 30, label: L('Trente jours', 'Thirty days'), text: L('Le défi entier, sans interruption.', 'The whole challenge, without a break.') },
];
export function milestoneReached(streak) { return milestones().find((m) => m.days === streak) || null; }
