import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parsePackJson, wordCount } from '../js/core/packs.js';
import { buildTimeline } from '../js/core/challenge.js';
import { CITIES } from '../js/core/jewish.js';

const read = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const CATS = ['Bitahon et lâcher-prise', 'Moussar et caractère', 'Paracha et psychologie', 'Pirkei Avot', 'Halakha au quotidien',
  'Hessed et tsedaka', 'Parole et maîtrise de soi', 'Ambition et humilité', 'Famille et gratitude', 'Discipline et vérité'];

test('pack Torah : 30 jours complets, catégories du brief, longueurs', async () => {
  const pack = await read('../data/packs/torah-30/pack.json');
  const { days, errors } = parsePackJson(pack);
  assert.deepEqual(errors, []);
  assert.deepEqual(days.map((d) => d.day_number), Array.from({ length: 30 }, (_, i) => i + 1));
  for (const d of days) {
    assert.ok(CATS.includes(d.category), `jour ${d.day_number} : catégorie « ${d.category} »`);
    for (const f of ['source_inspiration', 'reflection_question', 'mini_action', 'practical_takeaway']) assert.ok(d[f], `jour ${d.day_number} : ${f}`);
    const w = wordCount(d.main_text);
    assert.ok(w >= 420 && w <= 680, `jour ${d.day_number} : ${w} mots`);
  }
  assert.deepEqual(days.slice(0, 3).map((d) => d.category), ['Bitahon et lâcher-prise', 'Paracha et psychologie', 'Parole et maîtrise de soi']);
  assert.equal(pack.observes_shabbat, true);
  assert.equal(pack.takeaway_label, 'Halakha pratique');
});

test('calendrier embarqué : chaque ville, Roch Hachana 5788 à Paris', async () => {
  for (const c of CITIES) {
    const cal = await read(`../data/jewish/${c.id}.json`);
    assert.ok(Object.keys(cal.yomtov).length >= 30, c.name);
  }
  const paris = await read('../data/jewish/2988507.json');
  assert.match(paris.yomtov['2027-10-02'] || '', /Roch|Rosh/i);
  // Un défi lancé la veille de Roch Hachana saute les deux jours de fête et le Chabbat.
  const pack = { duration_days: 30, observes_shabbat: true, days: [] };
  const tl = buildTimeline({ startDate: '2027-10-01', progress: {} }, pack, paris, '2027-10-01');
  assert.equal(tl.filter((e) => !e.rest).length, 30);
  assert.ok(tl.find((e) => e.date === '2027-10-02').rest);
  assert.ok(tl.find((e) => e.date === '2027-10-03').rest);
});

const CATS_EN = ['Bitachon & Letting Go', 'Mussar & Character', 'Parasha & Psychology', 'Pirkei Avot', 'Halacha in Daily Life',
  'Chesed & Tzedakah', 'Speech & Self-Control', 'Ambition & Humility', 'Family & Gratitude', 'Discipline & Truth'];

test('pack Torah anglais : 30 jours, mêmes sources que le français, longueurs', async () => {
  const pack = await read('../data/packs/torah-30-en/pack.json');
  const fr = await read('../data/packs/torah-30/pack.json');
  const { days, errors } = parsePackJson(pack);
  assert.deepEqual(errors, []);
  assert.equal(pack.language, 'en');
  assert.deepEqual(days.map((d) => d.day_number), Array.from({ length: 30 }, (_, i) => i + 1));
  days.forEach((d, i) => {
    assert.equal(CATS_EN.indexOf(d.category), CATS.indexOf(fr.days[i].category), `day ${d.day_number}: category ${d.category}`);
    for (const f of ['title', 'source_inspiration', 'reflection_question', 'mini_action', 'practical_takeaway']) assert.ok(d[f], `day ${d.day_number}: ${f}`);
    const w = wordCount(d.main_text);
    assert.ok(w >= 420 && w <= 680, `day ${d.day_number}: ${w} words`);
    assert.doesNotMatch(d.main_text, /\b(le|la|les|une|est|dans)\b/, `day ${d.day_number}: French left in main text`);
  });
});

test('i18n : dates, fêtes et villes en anglais', async () => {
  const { setLang } = await import('../js/i18n.js');
  const { frDate, frMonth, daysShort } = await import('../js/core/dates.js');
  const { restInfo, cityName, CITIES } = await import('../js/core/jewish.js');
  setLang('en');
  try {
    assert.equal(frDate('2026-12-21'), 'Monday, 21 December');
    assert.equal(frMonth('2027-01-04'), 'January 2027');
    assert.equal(daysShort()[1], 'M');
    assert.deepEqual(restInfo('2026-12-26', {}), { kind: 'shabbat', label: 'Shabbat' });
    assert.equal(restInfo('2026-09-21', { yomtov: { '2026-09-21': 'Yom Kippour' } }).label, 'Yom Kippur');
    assert.equal(cityName(CITIES.find((c) => c.id === 2643743)), 'London');
  } finally { setLang('fr'); }
  assert.equal(frDate('2026-12-01'), 'mardi 1er décembre');
});
