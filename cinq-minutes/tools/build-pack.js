// Assemble data/packs/<pack>/part-*.json en pack.json et vérifie chaque jour.
// Usage : node tools/build-pack.js [torah-30|torah-30-en]
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { parsePackJson, wordCount } from '../js/core/packs.js';

const dir = new URL(`../data/packs/${process.argv[2] || 'torah-30'}/`, import.meta.url);
const parts = (await readdir(dir)).filter((f) => /^part-\d+\.json$/.test(f)).sort();
const days = [];
for (const f of parts) days.push(...JSON.parse(await readFile(new URL(f, dir), 'utf8')));
const { errors, warnings, days: clean } = parsePackJson(days);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
for (const w of warnings) console.warn(w);
for (const d of clean) {
  const m = wordCount(d.main_text); const h = wordCount(d.practical_takeaway);
  const flag = m < 450 || m > 650 || h < 80 || h > 150 ? '  ⚠' : '';
  console.log(`${String(d.day_number).padStart(2)}  ${m} / ${h} mots  ${d.category} — ${d.title}${flag}`);
}
const meta = JSON.parse(await readFile(new URL('meta.json', dir), 'utf8'));
await writeFile(new URL('pack.json', dir), JSON.stringify({ ...meta, days: clean }, null, 1) + '\n');
console.log(`pack.json : ${clean.length} jours`);
