import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveRoom, encrypt, decrypt, split, Reassembler, randomCode, isValidCode, CODE_ALPHABET, toBase64, fromBase64 } from '../../js/net/crypto.js';

test('codes de salon : 6 caractères non ambigus', () => {
  for (let i = 0; i < 200; i++) {
    const c = randomCode();
    assert.ok(isValidCode(c), c);
    assert.ok(!/[01OIL]/.test(c));
  }
  assert.equal(CODE_ALPHABET.length, 31);
});

test('chiffrement : aller-retour, compression, mauvaise clé refusée', async () => {
  const a = await deriveRoom('ABC234');
  const b = await deriveRoom('ABC234');
  const other = await deriveRoom('ABC235');
  assert.equal(a.topic, b.topic);
  assert.notEqual(a.topic, other.topic);
  const msg = { hello: 'monde', big: 'x'.repeat(5000), n: [1, 2, 3] };
  const bytes = await encrypt(a.key, msg);
  assert.ok(bytes.length < 1000, 'compressé : ' + bytes.length);
  assert.deepEqual(await decrypt(b.key, bytes), msg);
  await assert.rejects(() => decrypt(other.key, bytes));
  // Le texte clair n'apparaît pas dans le chiffré.
  const small = await encrypt(a.key, { secret: 'VALET-DE-PIQUE' });
  assert.ok(!Buffer.from(small).toString('latin1').includes('VALET'));
});

test('découpage et recollage des gros messages', async () => {
  const { key } = await deriveRoom('ZZZ999');
  const rnd = Array.from({ length: 9000 }, () => Math.random().toString(36).slice(2)).join('');
  const bytes = await encrypt(key, { rnd });
  const parts = split(bytes, 10000);
  assert.ok(parts.length > 2);
  const r = new Reassembler();
  const shuffled = [...parts].reverse();
  let out = null;
  for (const p of shuffled) out = r.push(p) || out;
  assert.deepEqual(await decrypt(key, out), { rnd });
});

test('base64', () => {
  const b = new Uint8Array(70000).map((_, i) => i * 7);
  assert.deepEqual(fromBase64(toBase64(b)), b);
});
