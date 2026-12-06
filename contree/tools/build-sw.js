// Régénère sw.js : liste des fichiers à mettre en cache et numéro de version.
// Usage : node tools/build-sw.js
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const include = ['index.html', 'manifest.webmanifest', 'css', 'js', 'icons', 'vendor/qrcode.mjs', 'vendor/noble-secp256k1.js'];
const files = [];
const walk = (p) => {
  const st = statSync(p);
  if (st.isDirectory()) for (const f of readdirSync(p)) walk(join(p, f));
  else files.push(relative(root, p));
};
for (const i of include) walk(join(root, i));
files.sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(join(root, f)));
const version = hash.digest('hex').slice(0, 10);
const list = ['./', ...files.map((f) => './' + f.split('\\').join('/'))];
const tpl = readFileSync(join(root, 'tools', 'sw.template.js'), 'utf8');
writeFileSync(join(root, 'sw.js'), tpl.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(list, null, 2)));
console.log(`sw.js : ${list.length} fichiers, version ${version}`);
