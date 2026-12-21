import { test } from 'node:test';
import assert from 'node:assert/strict';
import { studyDate, addDays, diffDays, weekday, zonedInstant, localParts, frDate, isIsoDate } from '../js/core/dates.js';
import { buildTimeline, situation, streaks, stats, insight, STATUS } from '../js/core/challenge.js';
import { parseHebcal, restInfo } from '../js/core/jewish.js';
import { parsePackJson, normalizeDay, makePack, packCompleteness } from '../js/core/packs.js';
import { buildPrompt } from '../js/core/prompt.js';
import { buildIcs, slotsForDate } from '../js/core/ics.js';
import { normalize, newProfile, newChallenge, createStore, mergeStates, encodeTransfer, decodeTransfer } from '../js/core/store.js';

const TZ = 'Europe/Paris';

test('dates : arithmétique et journée d’étude qui commence à 8 h', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-28', 1), '2027-03-29'); // changement d'heure
  assert.equal(diffDays('2026-12-21', '2027-01-20'), 30);
  assert.equal(weekday('2026-12-26'), 6);
  // 7 h 59 à Paris le 22 → encore la journée du 21 ; 8 h 00 → le 22
  assert.equal(studyDate(new Date('2026-12-22T06:59:00Z'), TZ), '2026-12-21');
  assert.equal(studyDate(new Date('2026-12-22T07:00:00Z'), TZ), '2026-12-22');
  assert.equal(studyDate(new Date('2026-12-22T07:00:00Z'), 'America/New_York'), '2026-12-21');
  const inst = zonedInstant('2027-07-01', 8, 0, TZ);
  assert.equal(inst.toISOString(), '2027-07-01T06:00:00.000Z');
  assert.deepEqual(localParts(inst, TZ), { iso: '2027-07-01', hour: 8, minute: 0 });
  assert.equal(frDate('2026-12-01'), 'mardi 1er décembre');
  assert.ok(isIsoDate('2027-02-28') && !isIsoDate('2027-02-30'));
});

const torah = { id: 't', duration_days: 5, observes_shabbat: true, days: [1, 2, 3, 4, 5].map((n) => ({ day_number: n, title: `J${n}`, category: n % 2 ? 'A' : 'B' })) };
const cal = { yomtov: { '2027-01-04': 'Fête test' }, candles: { '2027-01-01': '16:46' } };

test('déroulé : Chabbat et Yom Tov ne consomment pas de contenu', () => {
  const ch = { startDate: '2026-12-31', progress: {} }; // jeudi
  const tl = buildTimeline(ch, torah, cal, '2026-12-31');
  assert.deepEqual(tl.map((e) => e.rest ? e.rest.kind : e.day), [1, 2, 'shabbat', 3, 'yomtov', 4, 5]);
  assert.equal(tl[0].status, STATUS.TODAY);
  assert.equal(tl[1].status, STATUS.LOCKED);
  // pack sans Chabbat : pas de jour de repos
  const plain = buildTimeline(ch, { ...torah, observes_shabbat: false }, cal, '2026-12-31');
  assert.deepEqual(plain.map((e) => e.day), [1, 2, 3, 4, 5]);
});

test('séries : manqué casse, repos ne casse pas, pas de rattrapage', () => {
  const ch = { startDate: '2026-12-31', progress: { 1: { completedAt: 'x', rating: 5 }, 3: { completedAt: 'x', rating: 2, feedback: 'bof' } } };
  // le 05/01 : jour 4 aujourd'hui ; jour 2 manqué
  const tl = buildTimeline(ch, torah, cal, '2027-01-05');
  assert.deepEqual(tl.filter((e) => !e.rest).map((e) => e.status), ['completed', 'missed', 'completed', 'today', 'locked']);
  assert.deepEqual(streaks(tl, '2027-01-05'), { current: 1, longest: 1 });
  const ch2 = { startDate: '2026-12-31', progress: { 1: { completedAt: 'x' }, 2: { completedAt: 'x' }, 3: { completedAt: 'x' } } };
  assert.deepEqual(streaks(buildTimeline(ch2, torah, cal, '2027-01-05'), '2027-01-05'), { current: 3, longest: 3 });
  const s = stats(tl, torah, '2027-01-05');
  assert.equal(s.completed, 2); assert.equal(s.missed, 1);
  assert.equal(Math.round(s.completionRate * 100), 67);
  assert.equal(s.averageRating, 3.5);
  assert.equal(s.feedback[0].text, 'bof');
  assert.match(insight(s), /Encore 1 note/);
});

test('situation : avant le début, repos, fin', () => {
  const ch = { startDate: '2026-12-31', progress: {} };
  assert.equal(situation(buildTimeline(ch, torah, cal, '2026-12-30'), '2026-12-30').phase, 'upcoming');
  const sat = situation(buildTimeline(ch, torah, cal, '2027-01-02'), '2027-01-02');
  assert.equal(sat.phase, 'rest'); assert.equal(sat.next.day, 3);
  assert.equal(situation(buildTimeline(ch, torah, cal, '2027-02-01'), '2027-02-01').phase, 'finished');
});

test('Hebcal : lecture des fêtes et des bougies', () => {
  const c = parseHebcal({ items: [
    { title: 'Pessah\u0332 I', date: '2027-04-22', category: 'holiday', yomtov: true },
    { title: 'Erev', date: '2027-04-21', category: 'holiday', yomtov: null },
    { title: 'Allumage', date: '2027-04-21T20:32:00+02:00', category: 'candles' },
  ] });
  assert.deepEqual(c, { yomtov: { '2027-04-22': 'Pessah I' }, candles: { '2027-04-21': '20:32' } });
  assert.equal(restInfo('2027-04-22', c).kind, 'yomtov');
  assert.equal(restInfo('2027-04-24', c).kind, 'shabbat');
  assert.equal(restInfo('2027-04-21', c), null);
});

test('import JSON : alias practical_halakha, erreurs claires, blocs ```json', () => {
  const r = parsePackJson('```json\n[{"day_number":2,"title":"B","main_text":"x","practical_halakha":"h"},{"day_number":1,"title":"A","main_text":"y"}]\n```');
  assert.deepEqual(r.errors, []);
  assert.equal(r.days[0].day_number, 1);
  assert.equal(r.days[1].practical_takeaway, 'h');
  const bad = parsePackJson('[{"day_number":1},{"day_number":1,"title":"x","main_text":"y"}]');
  assert.ok(bad.errors.some((e) => /titre manquant/.test(e)));
  assert.ok(bad.errors.some((e) => /double/.test(e)));
  assert.match(parsePackJson('{oops').errors[0], /JSON valide/);
  const withMeta = parsePackJson({ name: 'Ophtalmo', takeaway_label: 'Perle clinique', days: [{ title: 'a', main_text: 'b' }] });
  assert.equal(withMeta.meta.takeaway_label, 'Perle clinique');
  const p = makePack({ name: 'X', duration_days: 3 }, [normalizeDay({ title: 'a', main_text: 'b' }, 1)]);
  assert.deepEqual(packCompleteness(p).missing, [2, 3]);
});

test('prompt : contient le format JSON et les libellés', () => {
  const p = buildPrompt({ subject: 'Ophtalmologie', days: 20, takeaway_label: 'Perle clinique', categories: 'Urgences\nSémiologie' });
  assert.match(p, /Ophtalmologie/); assert.match(p, /Perle clinique/); assert.match(p, /« Urgences »/);
  assert.match(p, /exactement 20 objets/);
});

test('calendrier .ics : pas de rappel pendant Chabbat ni après les bougies', () => {
  const ch = { startDate: '2026-12-31', progress: {} };
  const tl = buildTimeline(ch, torah, cal, '2026-12-31');
  const ics = buildIcs(tl, { pack: torah, tz: TZ, slots: ['09:00', '13:00', '20:00'], cal, appUrl: 'https://x/', today: '2026-12-31', challengeId: 'c1' });
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 5);
  assert.ok(!ics.includes('20270102')); // samedi
  assert.ok(!ics.includes('20270104')); // fête
  assert.deepEqual(slotsForDate('2027-01-01', ['09:00', '13:00', '20:00'], cal, true), ['09:00', '13:00']);
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
});

test('stockage : normalisation, fusion, lien de transfert', async () => {
  const p = newProfile({ name: 'Test' });
  p.challenges.push(newChallenge('torah-30', '2026-12-21'));
  const s = normalize({ profiles: [p, { junk: true }], currentProfileId: 'nope' });
  assert.equal(s.profiles.length, 1); assert.equal(s.currentProfileId, null);
  const store = createStore(s);
  store.update((d) => { d.currentProfileId = p.id; });
  assert.equal(store.currentProfile().name, 'Test');
  assert.equal(store.activeChallenge().packId, 'torah-30');
  const merged = mergeStates(normalize({}), s);
  assert.equal(merged.profiles.length, 1);
  const code = await encodeTransfer({ profile: p });
  assert.deepEqual(await decodeTransfer(code), JSON.parse(JSON.stringify({ profile: p })));
});
