// Génère data/jewish/<geonameid>.json (fêtes et bougies) pour chaque ville, pour un usage hors ligne.
// Usage : node tools/build-jewish-calendar.js [annéeDébut] [annéeFin]
import { writeFile, mkdir } from 'node:fs/promises';
import { CITIES, hebcalUrl, parseHebcal, mergeCal } from '../js/core/jewish.js';

const [from = 2026, to = 2029] = process.argv.slice(2).map(Number);
await mkdir(new URL('../data/jewish/', import.meta.url), { recursive: true });
for (const city of CITIES) {
  const parts = [];
  for (let y = from; y <= to; y++) {
    const res = await fetch(hebcalUrl(city, `${y}-01-01`, `${y}-12-31`));
    if (!res.ok) throw new Error(`${city.name} ${y}: HTTP ${res.status}`);
    parts.push(parseHebcal(await res.json()));
  }
  const cal = mergeCal(...parts);
  const out = { city: city.name, geonameid: city.id, range: [`${from}-01-01`, `${to}-12-31`], ...cal };
  await writeFile(new URL(`../data/jewish/${city.id}.json`, import.meta.url), JSON.stringify(out));
  console.log(`${city.name}: ${Object.keys(cal.yomtov).length} jours de fête, ${Object.keys(cal.candles).length} allumages`);
}
