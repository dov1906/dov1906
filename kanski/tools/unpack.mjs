// Restaure les fiches en clair à partir du fichier chiffré, pour les modifier.
// Les images et le texte des pages se régénèrent depuis le PDF (tools/figs.py, pdftotext).
// Usage : node tools/unpack.mjs <CODE-SECRET> <dossier-de-sortie>
import fs from 'node:fs'; import path from 'node:path';
import { webcrypto as crypto } from 'node:crypto'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const [raw, out] = process.argv.slice(2);
if (!raw || !out) { console.error('Usage : node tools/unpack.mjs <CODE-SECRET> <dossier-de-sortie>'); process.exit(1); }
const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
const u8 = new Uint8Array(fs.readFileSync(path.join(here, '..', 'data', 'content.enc')));
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: u8.slice(4, 20), iterations: 600000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
let d; try { d = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.slice(20, 32) }, key, u8.slice(32)))); } catch { console.error('Code incorrect.'); process.exit(1); }
for (const f of d.fiches) {
  f.figures = (f.figures || []).map(g => ({ num: g.num, legende: g.legende }));
  f.quiz = f.quiz.map(({ figW, figH, ...q }) => q);
  const dir = path.join(out, 'content', f.bloc); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, f.id + '.json'), JSON.stringify(f, null, 2)); }
console.log(`${d.fiches.length} fiches restaurées dans ${out}/content`);
