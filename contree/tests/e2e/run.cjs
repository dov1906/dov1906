// Tests de bout en bout dans un vrai navigateur (Playwright + Chromium).
// Usage : node tests/e2e/run.cjs [solo|defi|online|all]
// Lance un serveur statique et un relais MQTT local, puis joue de vraies parties par l'interface.
const { chromium, devices } = require('playwright');
const { spawn } = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..', '..');
const HTTP = 18765, MQTT = 18799;
const BASE = `http://127.0.0.1:${HTTP}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const which = process.argv[2] || 'all';

function start(cmd, args) {
  const p = spawn(cmd, args, { cwd: ROOT, stdio: 'ignore' });
  return p;
}

async function waitHttp(url) {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(url); if (r.ok) return; } catch { /* attente */ }
    await sleep(100);
  }
  throw new Error('serveur indisponible');
}

async function newPlayer(browser, name, dev = devices['iPhone 13']) {
  const ctx = await browser.newContext({ ...dev, deviceScaleFactor: 1 });
  await ctx.addInitScript((n) => {
    if (!localStorage.getItem('contree.player')) localStorage.setItem('contree.player', JSON.stringify({ id: n + '-' + Math.random().toString(16).slice(2), name: n }));
    localStorage.setItem('contree.settings', JSON.stringify({ speed: 'rapide', sound: false }));
  }, name);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return { ctx, page, name, errors };
}

/** Fait jouer un joueur par l'interface s'il a la main. */
async function step(pl, bidder = false) {
  const st = await pl.page.evaluate(() => {
    const s = window.__contree?.session;
    const v = s?.conn?.current?.();
    if (!v) return null;
    return { phase: v.phase, legal: v.legal.length, busy: !!s.game?.busy, hand: v.handNo, seat: v.seat,
      canContinue: !!document.querySelector('.summary .btn.primary:not([disabled])'),
      panel: !!document.querySelector('.bid-panel.show') };
  }).catch(() => null);
  if (!st) return null;
  if (st.phase === 'handEnd' && st.canContinue) { await pl.page.click('.summary .btn.primary').catch(() => {}); return st; }
  if (!st.legal || st.busy) return st;
  if (st.phase === 'bidding' && st.panel) {
    // Vrais clics dans le panneau d'enchères.
    const hasBid = await pl.page.evaluate(() => !!window.__contree.session.conn.current().bidding.highest);
    const contre = await pl.page.$('.bid-panel .btn.surcontre');
    if (contre) await pl.page.click('.bid-panel .btn.pass');
    else if (bidder && !hasBid) {
      // Valeur réglée avec « + », puis la couleur annonce directement.
      await pl.page.click('.bid-panel .bp-step >> nth=1');
      await pl.page.click('.bid-suits button >> nth=1');
    } else await pl.page.click('.bid-panel .btn.pass');
  } else if (st.phase === 'playing') {
    // Vise une partie visible de la carte (dans l'éventail, la voisine en recouvre une partie).
    const box = await pl.page.evaluate(() => {
      const el = document.querySelector('.card.mine.playable');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      for (let dy = 14; dy < r.height - 10; dy += 12) {
        for (let dx = 8; dx < r.width - 4; dx += 6) {
          const x = r.x + dx, y = r.y + dy;
          if (document.elementFromPoint(x, y)?.closest('.card') === el) return { x, y };
        }
      }
      return null;
    });
    if (box) await pl.page.mouse.click(box.x, box.y);
  }
  return st;
}

async function soloTest(browser) {
  const pl = await newPlayer(browser, 'Solo');
  await pl.page.goto(BASE + '#/solo');
  await pl.page.click('text=Distribuer');
  const t0 = Date.now();
  let done = false;
  while (Date.now() - t0 < 120000) {
    const st = await step(pl, true);
    if (st && st.hand >= 2) { done = true; break; }
    await sleep(120);
  }
  assert.ok(done, 'une donne complète en solo');
  const scores = await pl.page.evaluate(() => window.__contree.session.conn.current().scores);
  assert.ok(scores[0] + scores[1] > 0, 'des points ont été marqués');
  // Reprise après rechargement
  await pl.page.reload();
  await sleep(1500);
  const resumed = await pl.page.evaluate(() => window.__contree.session?.conn?.current()?.handNo);
  assert.ok(resumed >= 2, 'partie reprise après rechargement');
  assert.deepEqual(pl.errors, [], 'aucune erreur JavaScript');
  await pl.ctx.close();
  console.log('ok - solo : donne complète, score, reprise après rechargement');
}

async function onlineTest(browser) {
  const url = `${BASE}?relay=ws://127.0.0.1:${MQTT}`;
  const host = await newPlayer(browser, 'Alice');
  await host.page.goto(url + '#/en-ligne');
  await host.page.click('button:has-text("Créer une table")');
  await host.page.waitForSelector('.room-code');
  await sleep(600);
  const code = (await host.page.textContent('.room-code')).trim();
  const players = [host];
  for (const n of ['Bruno', 'Chloé']) {
    const pl = await newPlayer(browser, n, n === 'Chloé' ? { viewport: { width: 1280, height: 800 } } : undefined);
    await pl.page.goto(url + '#join=' + code);
    await pl.page.waitForSelector('.lobby-seat.free', { timeout: 20000 });
    await sleep(800);
    await pl.page.click('.lobby-seat.free');
    await sleep(900);
    players.push(pl);
  }
  await host.page.click('button:has-text("Lancer la partie")');
  const t0 = Date.now();
  let dropped = false, back = false, reached = false;
  while (Date.now() - t0 < 200000) {
    let maxHand = 0;
    for (const [i, pl] of players.entries()) {
      if (pl.closed) continue;
      const st = await step(pl, i === 1);
      if (st?.hand) maxHand = Math.max(maxHand, st.hand);
    }
    if (!dropped && maxHand >= 2) {
      dropped = true;
      await players[1].page.close();
      players[1].closed = true;
      players[1].t = Date.now();
    }
    if (dropped && !back && Date.now() - players[1].t > 19000) {
      const flags = await host.page.evaluate(() => window.__contree.session.conn.current().players.map((p) => p.connected));
      assert.equal(flags[1] === false || flags.filter((f) => f === false).length === 1, true, 'le joueur parti est marqué déconnecté');
      back = true;
      players[1].page = await players[1].ctx.newPage();
      await players[1].page.goto(url + '#join=' + code);
      players[1].closed = false;
    }
    if (back && maxHand >= 3) { reached = true; break; }
    await sleep(120);
  }
  assert.ok(reached, 'partie en ligne poursuivie jusqu\'à la 3e donne');
  for (const pl of players) {
    const v = await pl.page.evaluate(() => window.__contree.session.conn.current());
    assert.equal(v.hand.length, v.counts[v.seat], `${pl.name} : main cohérente`);
    assert.ok(v.players.every((p) => p.connected), `${pl.name} : tout le monde est connecté`);
  }
  const errs = players.flatMap((p) => p.errors).filter((e) => !/WebSocket|ERR_|net::/.test(e));
  assert.deepEqual(errs, [], 'aucune erreur JavaScript');
  for (const pl of players) await pl.ctx.close();
  console.log(`ok - en ligne : 3 humains + IA, départ et retour d'un joueur, code ${code}`);
}

async function defiTest(browser) {
  const pl = await newPlayer(browser, 'Defi');
  await pl.page.goto(BASE + '#/defi');
  await pl.page.click('button:has-text("Problème du jour")');
  const t0 = Date.now();
  while (Date.now() - t0 < 120000 && !pl.page.url().includes('resultat')) {
    await step(pl, true);
    await sleep(120);
  }
  assert.ok(pl.page.url().includes('#/defi/resultat'), 'écran de résultat du défi');
  await pl.page.waitForSelector('.defi-level .big', { timeout: 60000 });
  for (let i = 0; i < 90 && await pl.page.$('.spinner'); i++) await sleep(1000);
  const level = (await pl.page.textContent('.defi-level .big')).trim();
  assert.ok(['Expert', 'Très fort', 'Confirmé', 'Intermédiaire', 'Débutant'].includes(level), 'un niveau est donné');
  const saved = await pl.page.evaluate(() => JSON.parse(localStorage.getItem('contree.defi.results') || '[]'));
  assert.equal(saved.length, 1, 'résultat enregistré');
  await pl.page.click('text=Revoir mes coups');
  await pl.page.waitForSelector('.review-hand');
  assert.deepEqual(pl.errors, [], 'aucune erreur JavaScript');
  await pl.ctx.close();
  console.log(`ok - défi : problème du jour joué, niveau « ${level} », revue affichée`);
}

(async () => {
  const srv = start('node', ['tools/serve.js', String(HTTP)]);
  const brk = start('node', ['tools/broker.js', String(MQTT)]);
  let code = 0;
  try {
    await waitHttp(BASE);
    const browser = await chromium.launch();
    if (which === 'solo' || which === 'all') await soloTest(browser);
    if (which === 'defi' || which === 'all') await defiTest(browser);
    if (which === 'online' || which === 'all') await onlineTest(browser);
    await browser.close();
  } catch (e) {
    console.error('ÉCHEC', e);
    code = 1;
  } finally {
    srv.kill();
    brk.kill();
  }
  process.exit(code);
})();
