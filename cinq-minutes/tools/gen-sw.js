// Régénère la liste des fichiers mis en cache par le service worker, et sa version (empreinte du contenu).
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['tools', 'tests', 'node_modules', 'sw.js', 'package.json', 'README.md', 'BRIEF.md']);
async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name) || e.name.startsWith('.') || /^part-\d+\.json$/.test(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (relative(root, p) === join('data', 'jewish')) continue; out.push(...await walk(p)); }
    else out.push(p);
  }
  return out;
}
const files = (await walk(root)).sort();
const hash = createHash('sha256');
for (const f of files) hash.update(await readFile(f));
const list = ['./', ...files.map((f) => './' + relative(root, f).split('\\').join('/'))];
const tpl = await readFile(join(root, 'sw.js'), 'utf8');
const out = tpl
  .replace(/const VERSION = '[^']*';/, `const VERSION = 'cinq-${hash.digest('hex').slice(0, 10)}';`)
  .replace(/const PRECACHE = \[[\s\S]*?\];/, `const PRECACHE = ${JSON.stringify(list, null, 2)};`);
await writeFile(join(root, 'sw.js'), out);
console.log(`sw.js : ${list.length} fichiers`);
