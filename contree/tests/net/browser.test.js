// Vérification dans Chromium : montée en lien direct WebRTC, et repli sur les relais quand WebRTC est coupé.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startBroker } from '../../tools/broker.js';
import { serve } from '../../tools/serve.js';

const require = createRequire(import.meta.url);
let playwright = null;
try { playwright = require('playwright'); } catch { /* absent */ }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function pollPage(page, expr, ms = 20000, what = expr) {
  const t0 = Date.now();
  for (;;) {
    const v = await page.evaluate(expr).catch(() => null);
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('délai dépassé : ' + what);
    await wait(100);
  }
}

test('navigateur : lien direct WebRTC puis repli relais', { skip: !playwright, timeout: 120000 }, async () => {
  const broker = await startBroker(0);
  const server = await serve(0);
  const browser = await playwright.chromium.launch();
  try {
    const relay = encodeURIComponent('mqtt:' + broker.url);
    const ctx = await browser.newContext();
    const base = `${server.url}tests/net/harness.html?relay=${relay}`;

    // 1) WebRTC actif : le client doit passer en direct.
    const code = 'TEST23';
    const host = await ctx.newPage();
    host.on('console', (m) => { if (m.type() === 'error') console.log('[hôte]', m.text()); });
    await host.goto(`${base}&role=host&code=${code}&id=hostA`);
    await pollPage(host, 'window.__net && window.__net.room && 1', 15000, 'hôte prêt');
    const cl = await ctx.newPage();
    cl.on('console', (m) => { if (m.type() === 'error') console.log('[client]', m.text()); });
    await cl.goto(`${base}&role=client&code=${code}&id=c1`);
    await pollPage(cl, 'window.__net.lobby && window.__net.status && window.__net.status.state === "online"', 15000, 'client en ligne');
    const direct = await pollPage(cl, 'window.__net.status && window.__net.status.direct', 30000, 'lien direct');
    assert.ok(direct);

    // Partie : le client s'assoit, l'hôte lance ; le client reçoit sa vue par le lien direct.
    await cl.evaluate('window.__net.client.sit(2)');
    await pollPage(host, 'window.__net.lobby.seats[2].kind === "human"', 10000, 'siège');
    await host.evaluate('window.__net.room.start()');
    await pollPage(cl, 'window.__net.view && window.__net.view.seat === 2', 10000, 'vue du client');
    const statsDirect = await cl.evaluate('({...window.__net.client.bus.stats})');
    assert.ok(statsDirect.directIn > 0, 'messages reçus en direct : ' + JSON.stringify(statsDirect));
    // Le client joue quand c'est son tour.
    await pollPage(cl, `(async () => {
      const v = window.__net.view;
      if (v && v.legal.length) { const ok = await window.__net.client.act(v.legal.find((a) => a.type === 'pass') || v.legal[0]); return ok ? 'joué' : null; }
      return null;
    })()`, 30000, 'le client joue en direct');

    // 2) WebRTC coupé chez un second client : tout passe par les relais.
    const cl2 = await ctx.newPage();
    await cl2.goto(`${base}&role=client&code=${code}&id=c2&nortc=1`);
    await pollPage(cl2, 'window.__net.lobby && window.__net.status && window.__net.status.state === "online"', 15000, 'client 2 en ligne');
    await cl2.evaluate('window.__net.client.sit(null)');
    const v2 = await pollPage(cl2, 'window.__net.view && window.__net.view.seat === -1 ? window.__net.view : null', 15000, 'vue spectateur');
    assert.equal(v2.hand.length, 0);
    await wait(1500);
    const st2 = await cl2.evaluate('window.__net.status');
    assert.equal(st2.direct, false);
    // Réaction relayée par l'hôte.
    await cl.evaluate('window.__net.client.react("👏")');
    await pollPage(cl2, 'window.__net.reactions.length > 0', 10000, 'réaction relayée');

    // 3) Le lien direct tombe : le client continue par les relais.
    await cl.evaluate('window.__net.client.bus.dropLink("H")');
    await wait(500);
    const before = await cl.evaluate('window.__net.views');
    await host.evaluate('window.__net.room.table.restart()');
    await pollPage(cl, `window.__net.views > ${before}`, 15000, 'vue reçue après chute du lien direct');
    await ctx.close();
  } finally {
    await browser.close();
    await server.close();
    await broker.close();
  }
});
