// Écran de jeu : plateau animé piloté par les vues et le journal d'événements de l'hôte.
import { h, sleep, vibrate } from './dom.js';
import { cardUrl, backUrl, suitColor, SUIT_PATHS } from './cards-svg.js';
import { sortHand, suitOf, teamOf, SUIT_SYMBOLS, cardName } from '../engine/cards.js';
import { winningIndex } from '../engine/rules.js';
import { bidLabel } from '../engine/ruleset.js';
import { getSettings, speedFactor, onSettings } from './settings.js';
import { sfx } from './sounds.js';
import { ICONS } from './icons.js';
import { BidPanel } from './bidpanel.js';
import { showSummary, showGameOver, showScoreSheet, showLastTrick, closeModal } from './modals.js';

const SEAT_NAMES_REL = ['Sud', 'Ouest', 'Nord', 'Est'];

export function suitIcon(suit, size = 18, four = getSettings().fourColors) {
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" style="vertical-align:-0.15em"><path d="${SUIT_PATHS[suit]}" fill="${suitColor(suit, four)}"/></svg>`;
}

export function bidText(entry, withSuitHtml = true) {
  if (entry.type === 'pass') return 'Passe';
  if (entry.type === 'contre') return 'Contre !';
  if (entry.type === 'surcontre') return 'Surcontre !';
  return `${bidLabel(entry.value)} ${withSuitHtml ? suitIcon(entry.suit, 20) : SUIT_SYMBOLS[entry.suit]}`;
}

export class GameScreen {
  /**
   * conn : Connection (voir js/host/connection.js)
   * opts : { mode: 'solo'|'online', onExit(), onNewGame(), hint(view) => Promise<action>, roomCode }
   */
  constructor(root, conn, opts = {}) {
    this.root = root;
    this.conn = conn;
    this.opts = opts;
    this.view = null;
    this.lastEventId = 0;
    this.queue = [];
    this.busy = false;
    this.cards = new Map();      // clé -> { el, inner, front, up, card }
    this.vm = null;
    this.pending = null;          // carte jouée en avance (optimiste)
    this.selected = null;
    this.summaryShownFor = null;
    this.gameOverShown = false;
    this.bubbles = new Map();
    this.destroyed = false;
    this.status = { state: 'connecting', direct: false };
    this.unsubs = [];
    this.build();
    this.unsubs.push(conn.on('view', (v) => this.onView(v)));
    this.unsubs.push(conn.on('status', (s) => this.onStatus(s)));
    this.unsubs.push(conn.on('reaction', (r) => this.showReaction(r)));
    this.unsubs.push(onSettings(() => this.refreshImages()));
    this.resizeObs = new ResizeObserver(() => this.onResize());
    this.resizeObs.observe(this.stage);
    if (conn.current) {
      const v = conn.current();
      if (v) this.onView(v);
    }
  }

  destroy() {
    this.destroyed = true;
    this.unsubs.forEach((u) => u());
    this.resizeObs.disconnect();
    window.removeEventListener('keydown', this.onKey);
    clearInterval(this.timerInt);
    closeModal();
    this.el.remove();
  }

  /* ================================================================ */
  /* Construction du DOM                                               */
  /* ================================================================ */

  build() {
    const online = this.opts.mode === 'online';
    this.scoreUs = h('div.val', '0');
    this.scoreThem = h('div.val', '0');
    this.liveUs = h('div.live');
    this.liveThem = h('div.live');
    this.targetEl = h('div.target', '');
    this.chip = h('div.contract-chip');
    this.netDot = h('div.net-dot', { title: 'Connexion' });
    this.topbar = h('header.topbar',
      h('button.icon-btn', { 'aria-label': 'Menu', html: ICONS.menu, on: { click: () => this.openMenu() } }),
      h('div.scores',
        h('div.score.us', h('div.lbl', 'Nous'), this.scoreUs, this.liveUs),
        this.targetEl,
        h('div.score.them', h('div.lbl', 'Eux'), this.scoreThem, this.liveThem)),
      this.chip,
      online ? this.netDot : null,
      h('button.icon-btn', { 'aria-label': 'Feuille de marque', html: ICONS.sheet, on: { click: () => this.view && showScoreSheet(this.view, this.mySeat()) } }),
    );

    this.cardsLayer = h('div.cards-layer');
    this.plates = [0, 1, 2, 3].map((rel) => this.makePlate(rel));
    this.msg = h('div.center-msg');
    this.lastBtn = h('button.float-btn', { html: ICONS.last + '<span>Dernier pli</span>', on: { click: () => this.view && showLastTrick(this.view, this.mySeat()) } });
    this.hintBtn = this.opts.hint ? h('button.float-btn', { html: ICONS.bulb + '<span>Conseil</span>', on: { click: () => this.askHint() } }) : null;
    this.reactBtn = online ? h('button.float-btn', { html: ICONS.smile, 'aria-label': 'Réagir', on: { click: (e) => this.toggleReactions(e) } }) : null;

    this.stage = h('div.stage.felt',
      h('div.watermark', 'CONTRÉE'),
      h('div.stage-vignette'),
      ...this.plates.map((p) => p.el),
      this.cardsLayer,
      this.msg,
      this.lastBtn, this.hintBtn, this.reactBtn);
    this.stage.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.onKey = (e) => this.handleKey(e);
    window.addEventListener('keydown', this.onKey);

    this.bidPanel = new BidPanel((action) => this.sendAction(action));
    this.stage.append(this.bidPanel.el);

    // Belote : cochée par défaut, on peut la décocher pour ne pas l'annoncer (coup de vice).
    this.beloteOn = true;
    this.beloteFor = null;
    this.beloteChk = h('button.belote-toggle', {
      type: 'button',
      on: { click: () => { this.beloteOn = !this.beloteOn; this.renderBeloteToggle(); } },
    });
    this.stage.append(this.beloteChk);

    this.el = h('div.game', this.topbar, this.stage);
    this.root.append(this.el);
    this.timerInt = setInterval(() => this.updateTimer(), 250);
  }

  makePlate(rel) {
    const avatar = h('div.avatar', '?');
    const nm = h('div.nm', '');
    const meta = h('div.meta', '');
    const el = h('div.plate', avatar, h('div.info', nm, meta));
    return { el, avatar, nm, meta, rel };
  }

  /* ================================================================ */
  /* Géométrie                                                         */
  /* ================================================================ */

  mySeat() { return this.view && this.view.seat >= 0 ? this.view.seat : 0; }

  /** Position relative (0 bas, 1 gauche/droite selon le sens, 2 haut, 3 l'autre côté). */
  relOf(seat) {
    const d = (seat - this.mySeat() + 4) & 3;
    if (d === 0 || d === 2) return d;
    const cw = getSettings().clockwise;
    // Sens horaire : le joueur suivant est à gauche.
    return d === 1 ? (cw ? 1 : 3) : (cw ? 3 : 1);
  }

  seatAtRel(rel) {
    for (let s = 0; s < 4; s++) if (this.relOf(s) === rel) return s;
    return 0;
  }

  onResize() {
    this.computeGeometry();
    this.layout(true);
    this.placeChrome();
  }

  computeGeometry() {
    const W = this.stage.clientWidth, H = this.stage.clientHeight;
    const landscape = W > H * 1.15;
    const compact = landscape && H < 520;            // téléphone en paysage
    let cw;
    if (compact) cw = Math.min(W / 10, H / 4.9);
    else if (landscape) cw = Math.min(W / 9, H / 4.6, 124);
    else cw = Math.min(W / 5.6, H / 6.4, 118);
    cw = Math.max(46, cw);
    const ch = cw * 1.4;
    const hs = compact ? 1.05 : landscape ? 1.12 : 1.2;   // échelle de ma main
    const myW = cw * hs, myH = ch * hs;
    const ss = compact ? 0.5 : landscape ? 0.62 : 0.5;    // échelle des mains adverses
    const sW = cw * ss, sH = ch * ss;
    let handY, topFanY, topPlateY, trickTop, trickBottom;
    if (compact) {
      handY = H - myH * 0.5 + myH * 0.2 - 4;            // la main dépasse un peu du bas
      topFanY = sH * 0.3;
      topPlateY = 24;
      trickTop = topFanY + sH * 0.5 + 6;
    } else {
      handY = H - myH * 0.5 - 16;
      topFanY = sH * 0.36;
      topPlateY = topFanY + sH * 0.5 + 14;
      trickTop = topPlateY + 30;
    }
    const handTop = handY - myH * 0.5;
    trickBottom = handTop - (compact ? 6 : 44);
    const sideX = sH * 0.62;
    const midY = landscape ? H * 0.42 : H * 0.4;
    const dy = ch * (compact ? 0.26 : landscape ? 0.36 : 0.38);
    let cy = (trickTop + trickBottom) / 2;
    if (!compact) cy = Math.max(trickTop + ch * 0.9, Math.min(cy, trickBottom - ch * 0.9));
    const n = 8;
    const sp = Math.min(myW * (landscape ? 0.6 : 0.68), (W - 16 - myW) / (n - 1));
    const handHalf = (myW + sp * (n - 1)) / 2;
    this.g = {
      W, H, cw, ch, hs, myW, myH, ss, sW, sH, handY, handTop, topFanY, topPlateY, sideX, midY, landscape, compact,
      handHalf, cx: W / 2, cy,
      dx: cw * (compact ? 0.95 : landscape ? 0.85 : 0.78), dy,
    };
    this.stage.style.setProperty('--cw', `${cw}px`);
    this.stage.style.setProperty('--ch', `${ch}px`);
    this.stage.classList.toggle('compact', compact);
    this.bidPanel?.el.classList.toggle('compact', compact);
  }

  platePos(rel) {
    const g = this.g;
    const fanHalf = (g.sW * 0.42 * 7) / 2 + g.sH / 2;
    if (g.compact) {
      if (rel === 0) return { x: Math.max(70, g.W / 2 - g.handHalf - 72), y: g.H - 30 };
      if (rel === 2) return { x: Math.min(g.W - 80, g.W / 2 + (g.sW * 0.42 * 7) / 2 + g.sW / 2 + 74), y: g.topPlateY };
      return { x: rel === 1 ? 70 : g.W - 70, y: Math.min(g.H - 30, g.midY + fanHalf + 22) };
    }
    if (rel === 0) return { x: g.W / 2, y: g.handTop - 31 };
    if (rel === 2) return { x: g.W / 2, y: g.topPlateY };
    if (g.landscape) return { x: rel === 1 ? 76 : g.W - 76, y: g.midY + fanHalf * 0.75 + 30 };
    const y = Math.min(g.midY + fanHalf + 26, g.cy + g.ch * 0.9);
    return { x: rel === 1 ? 62 : g.W - 62, y };
  }

  bubblePos(rel) {
    const g = this.g;
    if (g.compact) {
      const p = this.platePos(rel);
      if (rel === 0) return { x: p.x, y: p.y - 44 };
      if (rel === 2) return { x: p.x, y: p.y + 40 };
      return { x: rel === 1 ? g.sH + 64 : g.W - g.sH - 64, y: g.midY - 10 };
    }
    if (rel === 0) return { x: g.W / 2, y: g.handTop - 80 };
    if (rel === 2) return { x: g.W / 2, y: g.topPlateY + 42 };
    const x = rel === 1 ? Math.max(g.sH * 0.95 + 26, 92) : g.W - Math.max(g.sH * 0.95 + 26, 92);
    return { x, y: g.midY - 6 };
  }

  trickSlot(rel, card) {
    const g = this.g;
    const jitter = ((card * 37) % 11) - 5;
    switch (rel) {
      case 0: return { x: g.cx, y: g.cy + g.dy, r: jitter * 0.6 };
      case 1: return { x: g.cx - g.dx, y: g.cy, r: -9 + jitter * 0.6 };
      case 2: return { x: g.cx, y: g.cy - g.dy, r: jitter * 0.6 };
      default: return { x: g.cx + g.dx, y: g.cy, r: 9 + jitter * 0.6 };
    }
  }

  /** Position vers laquelle on ramasse les plis d'un joueur. */
  pilePos(rel) {
    const g = this.g;
    switch (rel) {
      case 0: return { x: g.W - g.cw * 0.7, y: g.handTop - g.ch * 0.2, r: 8 };
      case 1: return { x: -g.cw * 0.2, y: g.midY - g.ch, r: 90 };
      case 2: return { x: g.W * 0.25, y: -g.ch * 0.3, r: 172 };
      default: return { x: g.W + g.cw * 0.2, y: g.midY - g.ch, r: -90 };
    }
  }

  deckPos(seat) {
    const rel = this.relOf(seat);
    const g = this.g;
    switch (rel) {
      case 0: return { x: g.cx + g.cw * 0.9, y: g.handTop - g.ch * 0.55 };
      case 1: return { x: g.sH * 1.25 + g.cw * 0.2, y: g.cy - g.ch * 0.4 };
      case 2: return { x: g.cx - g.cw * 1.25, y: g.topPlateY + g.ch * 0.8 };
      default: return { x: g.W - g.sH * 1.25 - g.cw * 0.2, y: g.cy - g.ch * 0.4 };
    }
  }

  handPositions(n, rel, lift = null) {
    const g = this.g;
    const out = [];
    if (rel === 0) {
      const avail = g.W - 16;
      const sp = n > 1 ? Math.min(g.myW * (g.landscape ? 0.6 : 0.68), (avail - g.myW) / (n - 1)) : 0;
      const total = g.myW + sp * (n - 1);
      const x0 = g.W / 2 - total / 2 + g.myW / 2;
      const mid = (n - 1) / 2;
      const step = n > 1 ? Math.min(3.2, 22 / n) : 0;
      for (let i = 0; i < n; i++) {
        const d = i - mid;
        out.push({ x: x0 + sp * i, y: g.handY + d * d * 0.9 - (lift?.[i] || 0), r: d * step, s: g.hs, z: 100 + i });
      }
      return out;
    }
    const sp = g.sW * 0.42;
    const total = sp * (n - 1);
    for (let i = 0; i < n; i++) {
      const t = -total / 2 + sp * i;
      const d = i - (n - 1) / 2;
      if (rel === 2) out.push({ x: g.W / 2 + t, y: g.topFanY + Math.abs(d) * 1.2, r: 180 + d * 2.5, s: g.ss, z: 10 + i });
      else if (rel === 1) out.push({ x: g.sideX, y: g.midY + t, r: 90 + d * 2.5, s: g.ss, z: 10 + i });
      else out.push({ x: g.W - g.sideX, y: g.midY + t, r: -90 - d * 2.5, s: g.ss, z: 10 + i });
    }
    return out;
  }

  /* ================================================================ */
  /* Éléments de carte                                                 */
  /* ================================================================ */

  cardEl(key, card = null, pos = null) {
    let c = this.cards.get(key);
    if (c) return c;
    const front = h('img', { alt: '', draggable: false });
    const back = h('img', { alt: '', draggable: false, src: backUrl(getSettings().back) });
    const inner = h('div.card-inner', h('div.face', front), h('div.back', back));
    const el = h('div.card', inner);
    c = { key, el, inner, front, back, up: false, card: null };
    this.cards.set(key, c);
    if (card !== null) this.setFace(c, card);
    this.cardsLayer.append(el);
    if (pos) this.place(c, pos, true);
    return c;
  }

  setFace(c, card) {
    c.card = card;
    c.front.src = cardUrl(card, { fourColors: getSettings().fourColors });
    c.front.alt = cardName(card);
    c.el.dataset.card = card;
  }

  flip(c, up) {
    c.up = up;
    c.el.classList.toggle('up', up);
  }

  place(c, { x, y, r = 0, s = 1, z = 1 }, instant = false) {
    const g = this.g;
    if (instant) c.el.classList.add('instant');
    c.el.style.transform = `translate3d(${(x - g.cw / 2).toFixed(1)}px, ${(y - g.ch / 2).toFixed(1)}px, 0) rotate(${r.toFixed(2)}deg) scale(${s})`;
    c.el.style.zIndex = String(z);
    c.pos = { x, y, r, s, z };
    if (instant) {
      void c.el.offsetWidth;
      c.el.classList.remove('instant');
    }
  }

  removeCard(key) {
    const c = this.cards.get(key);
    if (!c) return;
    this.cards.delete(key);
    c.el.remove();
  }

  rekey(oldKey, newKey) {
    const c = this.cards.get(oldKey);
    if (!c) return null;
    this.cards.delete(oldKey);
    c.key = newKey;
    this.cards.set(newKey, c);
    return c;
  }

  refreshImages() {
    const s = getSettings();
    for (const c of this.cards.values()) {
      c.back.src = backUrl(s.back);
      if (c.card !== null) c.front.src = cardUrl(c.card, { fourColors: s.fourColors });
    }
    if (this.view) { this.computeGeometry(); this.layout(true); this.placeChrome(); this.renderChrome(this.view); }
  }

  /* ================================================================ */
  /* Modèle visuel et mise en page                                     */
  /* ================================================================ */

  emptyVm(handNo) {
    return { handNo, mine: [], others: { 0: 0, 1: 0, 2: 0, 3: 0 }, trick: [], collecting: [], keep: new Set(), trump: -1 };
  }

  /** Place toutes les cartes selon le modèle visuel. */
  layout(instant = false) {
    if (!this.vm || !this.g) return;
    const vm = this.vm;
    const me = this.mySeat();
    const used = new Set();
    // Ma main
    const legal = this.playableSet();
    const lift = vm.mine.map((card) => (this.selected === card ? 22 : legal && legal.has(card) ? 10 : 0));
    const pos0 = this.handPositions(vm.mine.length, 0, lift);
    const trumpMark = getSettings().markTrumps !== false && this.view?.phase !== 'bidding' ? (this.view?.contract?.suit ?? -1) : -1;
    vm.mine.forEach((card, i) => {
      const c = this.cardEl('c' + card, card);
      used.add(c.key);
      c.el.classList.add('mine');
      c.el.classList.toggle('playable', !!legal && legal.has(card));
      c.el.classList.toggle('dim', !!legal && !legal.has(card));
      c.el.classList.toggle('selected', this.selected === card);
      c.el.classList.toggle('trump', trumpMark >= 0 && suitOf(card) === trumpMark);
      if (!c.up && !vm.hideMine) this.flip(c, true);
      this.place(c, pos0[i], instant);
    });
    // Mains adverses (dos)
    for (let s = 0; s < 4; s++) {
      if (s === me && this.view?.seat >= 0) continue;
      const rel = this.relOf(s);
      const n = vm.others[s] || 0;
      const ps = this.handPositions(n, rel);
      for (let k = 0; k < n; k++) {
        const c = this.cardEl(`b${s}_${k}`);
        used.add(c.key);
        c.el.classList.remove('mine', 'playable', 'dim', 'selected', 'trump');
        if (c.up) this.flip(c, false);
        this.place(c, ps[k], instant);
      }
    }
    // Pli en cours
    const trump = this.view?.contract?.suit ?? -1;
    const wi = vm.trick.length ? winningIndex(vm.trick, trump) : -1;
    vm.trick.forEach((t, i) => {
      const c = this.cardEl('c' + t.card, t.card);
      used.add(c.key);
      c.el.classList.remove('mine', 'playable', 'dim', 'selected', 'trump');
      c.el.classList.toggle('winning', i === wi && vm.trick.length === 4);
      if (!c.up) this.flip(c, true);
      const sl = this.trickSlot(this.relOf(t.seat), t.card);
      this.place(c, { ...sl, s: 1, z: 300 + i }, instant);
    });
    // Ramassage en cours
    for (const k of vm.collecting) used.add(k);
    for (const k of vm.keep) used.add(k);
    for (const key of [...this.cards.keys()]) if (!used.has(key)) this.removeCard(key);
  }

  playableSet() {
    const v = this.view;
    if (!v || this.busy || v.phase !== 'playing' || v.play?.turn !== v.seat || this.pending) return null;
    return new Set(v.legal.filter((a) => a.type === 'play').map((a) => a.card));
  }

  /* ================================================================ */
  /* Réception des vues                                                */
  /* ================================================================ */

  onStatus(s) {
    this.status = s;
    if (this.opts.mode === 'online') {
      if (!this.banner) { this.banner = h('div.net-banner'); this.stage.append(this.banner); }
      const bad = s.state !== 'online';
      this.banner.textContent = s.detail || (s.state === 'offline' ? 'Hors ligne' : 'Connexion à la table…');
      clearTimeout(this.bannerT);
      if (bad) this.bannerT = setTimeout(() => this.banner.classList.add('show'), 1500);
      else this.banner.classList.remove('show');
    }
    this.netDot.className = 'net-dot ' + (s.state === 'online' ? (s.direct ? '' : 'relay') : s.state);
    this.netDot.title = s.state === 'online' ? (s.direct ? 'Connexion directe' : 'Connecté via relais') : s.state === 'offline' ? 'Hors ligne' : 'Reconnexion…';
  }

  onView(v) {
    if (this.destroyed) return;
    const first = !this.view;
    this.view = v;
    if (first) {
      this.computeGeometry();
      const evs = v.events || [];
      const last = evs[evs.length - 1];
      // Au tout début d'une partie, on anime la distribution.
      if (last && last.type === 'deal' && Date.now() - (last.at || 0) < 2500 && v.phase === 'bidding' && v.bidding.history.length === 0) {
        this.lastEventId = last.id - 1;
        this.vm = this.emptyVm(v.handNo);
      } else {
        this.lastEventId = last ? last.id : 0;
        this.staticSync(v);
        return;
      }
    }
    const evs = (v.events || []).filter((e) => e.id > this.lastEventId);
    if (evs.length && evs[0].id !== this.lastEventId + 1 && this.lastEventId !== 0) {
      // Trou dans le journal : on resynchronise sans animation.
      this.queue = [];
      this.lastEventId = evs[evs.length - 1].id;
      this.staticSync(v);
      return;
    }
    for (const e of evs) { this.queue.push(e); this.lastEventId = e.id; }
    if (this.queue.length > 14) {
      this.queue = [];
      this.staticSync(v);
      return;
    }
    this.pump();
  }

  async pump() {
    if (this.busy) return;
    this.busy = true;
    this.bidPanel.hide();
    try {
      while (this.queue.length && !this.destroyed) {
        const ev = this.queue.shift();
        await this.animate(ev);
      }
    } catch (e) {
      console.error(e);
    }
    this.busy = false;
    if (!this.destroyed && this.view) this.settle(this.view);
  }

  /** Synchronisation complète, sans animation (premier affichage, reprise, trou). */
  staticSync(v) {
    this.computeGeometry();
    this.vm = this.emptyVm(v.handNo);
    if (v.phase === 'bidding' || v.phase === 'playing') {
      this.vm.mine = this.sorted(v.hand, v);
      for (let s = 0; s < 4; s++) this.vm.others[s] = v.counts[s];
      this.vm.trick = v.play ? v.play.trick.map((t) => ({ ...t })) : [];
    } else if (v.phase === 'handEnd' && v.play) {
      this.vm.trick = [];
    }
    this.pending = null;
    this.selected = null;
    this.clearBubbles();
    if (v.phase === 'bidding') this.showBidBubbles(v, false);
    this.layout(true);
    this.placeChrome();
    this.settle(v);
  }

  sorted(hand, v = this.view) {
    const trump = v?.contract ? v.contract.suit : -1;
    return sortHand(hand, trump);
  }

  /** Après les animations : interface conforme à la dernière vue. */
  settle(v) {
    if (!this.vm || this.vm.handNo !== v.handNo) return this.staticSync(v);
    if (v.phase === 'bidding' || v.phase === 'playing') {
      // Réconciliation de ma main (au cas où une action optimiste aurait été refusée).
      const want = this.sorted(v.hand, v);
      const pendingOk = this.pending && !v.hand.includes(this.pending.card);
      if (this.pending && (pendingOk || Date.now() - this.pending.at > 4000)) this.pending = null;
      if (!this.pending) {
        this.vm.mine = want;
        for (let s = 0; s < 4; s++) if (s !== v.seat) this.vm.others[s] = v.counts[s];
        if (v.play) this.vm.trick = v.play.trick.map((t) => ({ ...t }));
      }
    }
    if (this.selected !== null && !this.vm.mine.includes(this.selected)) this.selected = null;
    this.layout();
    this.renderChrome(v);
    this.updateInteraction(v);
    this.updateModals(v);
  }

  /* ================================================================ */
  /* Animations par événement                                          */
  /* ================================================================ */

  get f() { return speedFactor(); }

  async animate(ev) {
    const v = this.view;
    switch (ev.type) {
      case 'deal': return this.animDeal(ev, v);
      case 'bid': return this.animBid(ev);
      case 'redeal': return this.animRedeal(ev);
      case 'contract': return this.animContract(ev, v);
      case 'play': return this.animPlay(ev, v);
      case 'trick': return this.animTrick(ev, v);
      case 'handEnd': return this.animHandEnd(ev, v);
      case 'gameEnd': return undefined;
      default: return undefined;
    }
  }

  async animDeal(ev, v) {
    if (v.handNo !== ev.handNo) return; // une donne déjà dépassée : la resynchro s'en charge
    closeModal();
    this.summaryShownFor = null;
    this.clearBubbles();
    this.chip.classList.remove('show');
    this.renderPlates(v, { forceTurn: null, dealer: ev.dealer });
    const me = this.mySeat();
    const spectator = v.seat < 0;
    // Ma main de départ = main actuelle + cartes déjà jouées par moi dans cette donne.
    let myCards = [];
    if (!spectator) {
      myCards = [...v.hand];
      if (v.play) {
        for (const t of v.play.tricks) for (const c of t.cards) if (c.seat === me) myCards.push(c.card);
        for (const c of v.play.trick) if (c.seat === me) myCards.push(c.card);
      }
      if (myCards.length !== 8) { this.staticSync(v); return; }
    }
    // Retirer tout ce qui reste.
    for (const key of [...this.cards.keys()]) this.removeCard(key);
    this.vm = this.emptyVm(ev.handNo);
    this.vm.hideMine = true;
    const deck = this.deckPos(ev.dealer);
    const pile = [];
    for (let i = 0; i < 32; i++) {
      const c = this.cardEl('deck' + i, null, { x: deck.x - i * 0.25, y: deck.y - i * 0.35, r: 4, s: 0.9, z: 400 + i });
      this.vm.keep.add(c.key);
      pile.push(c);
    }
    sfx.shuffle();
    await sleep(380 * this.f);
    const dealtMine = [];
    let k = 31;
    for (const n of [3, 2, 3]) {
      for (let i = 1; i <= 4; i++) {
        const seat = (ev.dealer + i) & 3;
        const packet = [];
        for (let j = 0; j < n; j++) packet.push(pile[k--]);
        if (seat === me && !spectator) {
          for (const c of packet) {
            const card = myCards[dealtMine.length];
            this.vm.keep.delete(c.key);
            this.rekey(c.key, 'c' + card);
            this.setFace(c, card);
            dealtMine.push(card);
          }
          this.vm.mine = [...dealtMine];
        } else {
          for (const c of packet) {
            this.vm.keep.delete(c.key);
            this.rekey(c.key, `b${seat}_${this.vm.others[seat]}`);
            this.vm.others[seat] += 1;
          }
        }
        for (const c of packet) c.el.classList.add('fast');
        this.layout();
        sfx.deal();
        await sleep(125 * this.f);
      }
    }
    await sleep(260 * this.f);
    for (const c of this.cards.values()) c.el.classList.remove('fast');
    // On retourne et on trie la main.
    this.vm.hideMine = false;
    this.vm.mine = this.sorted(dealtMine, v);
    this.layout();
    await sleep(480 * this.f);
  }

  async animBid(ev) {
    const cls = ev.type === 'bid' ? (ev.type) : '';
    void cls;
    const text = bidText(ev);
    const kind = ev.type === 'pass' ? 'pass' : ev.type === 'contre' ? 'contre' : ev.type === 'surcontre' ? 'surcontre' : 'bid';
    this.bubble(ev.seat, text, kind);
    if (kind === 'pass') sfx.pass(); else if (kind === 'bid') sfx.bid(); else { sfx.contre(); vibrate(30); }
    this.renderPlates(this.view, { forceTurn: null });
    await sleep((kind === 'pass' ? 260 : 420) * this.f);
  }

  async animRedeal() {
    this.flash('Tout le monde passe : on redistribue', 1500);
    await sleep(700 * this.f);
    const deck = this.deckPos(this.view.dealer);
    for (const c of this.cards.values()) {
      if (c.up) this.flip(c, false);
      c.el.classList.add('slow');
      this.place(c, { x: deck.x, y: deck.y, r: 0, s: 0.9, z: 400 });
    }
    sfx.collect();
    await sleep(700 * this.f);
    this.clearBubbles();
  }

  async animContract(ev, v) {
    await sleep(350 * this.f);
    this.clearBubbles();
    this.renderContract(ev);
    const coef = ev.coef === 2 ? ' contré' : ev.coef === 4 ? ' surcontré' : '';
    const name = this.playerName(ev.seat);
    this.flash(`${name} : ${bidLabel(ev.value)} ${SUIT_SYMBOLS[ev.suit]}${coef}`, 1700);
    if (this.vm) {
      this.vm.mine = sortHand(this.vm.mine, ev.suit);
      this.layout();
    }
    void v;
    await sleep(650 * this.f);
  }

  async animPlay(ev, v) {
    const me = this.mySeat();
    const vm = this.vm;
    if (!vm) return;
    const already = vm.trick.some((t) => t.card === ev.card);
    if (!already) {
      if (ev.seat === me && v.seat >= 0) {
        vm.mine = vm.mine.filter((c) => c !== ev.card);
      } else {
        const n = vm.others[ev.seat];
        if (n > 0) {
          const c = this.rekey(`b${ev.seat}_${n - 1}`, 'c' + ev.card);
          if (c) this.setFace(c, ev.card);
          vm.others[ev.seat] = n - 1;
        }
      }
      vm.trick.push({ seat: ev.seat, card: ev.card });
    }
    if (this.pending && this.pending.card === ev.card) this.pending = null;
    this.selected = null;
    this.renderPlates(v, { forceTurn: null });
    this.layout();
    if (!already) sfx.card();
    if (ev.announce) {
      const c = this.cards.get('c' + ev.card);
      c?.el.classList.add('belote-glow');
      setTimeout(() => c?.el.classList.remove('belote-glow'), 1400);
      this.bubble(ev.seat, ev.announce === 'belote' ? 'Belote !' : 'Rebelote !', 'belote', 1500);
      sfx.belote();
    }
    await sleep((already ? 120 : 400) * this.f);
  }

  async animTrick(ev, v) {
    const vm = this.vm;
    if (!vm) return;
    this.layout(); // met en valeur la carte gagnante
    await sleep(650 * this.f);
    const rel = this.relOf(ev.winner);
    const target = this.pilePos(rel);
    const keys = vm.trick.map((t) => 'c' + t.card);
    vm.collecting = keys;
    vm.trick = [];
    keys.forEach((k, i) => {
      const c = this.cards.get(k);
      if (!c) return;
      c.el.classList.remove('winning');
      c.el.classList.add('slow');
      this.place(c, { x: target.x + i * 2, y: target.y + i * 2, r: target.r, s: 0.55, z: 200 + i });
      c.el.style.opacity = '0.0';
    });
    sfx.collect();
    this.trickCounts = this.trickCounts || {};
    await sleep(520 * this.f);
    vm.collecting = [];
    for (const k of keys) this.removeCard(k);
    this.renderPlates(v, { forceTurn: null, tricksUpTo: ev.index + 1 });
    if (v.contract) { this.renderContract(v.contract, v, ev.index + 1); this.renderLive(v, ev.index + 1); }
  }

  async animHandEnd(ev, v) {
    const r = ev.result;
    if (r.passed) {
      // Série fixée : personne n'a pris, on ramasse sans redistribuer.
      this.flash('Tout le monde passe : donne à 0', 1500);
      await sleep(600 * this.f);
      const deck = this.deckPos(this.view?.dealer ?? 0);
      for (const c of this.cards.values()) {
        if (c.up) this.flip(c, false);
        c.el.classList.add('slow');
        this.place(c, { x: deck.x, y: deck.y, r: 0, s: 0.9, z: 400 });
      }
      sfx.collect();
      await sleep(600 * this.f);
      this.clearBubbles();
      return;
    }
    await sleep(500 * this.f);
    const myTeam = teamOf(this.mySeat());
    if (r.made) (r.takerTeam === myTeam ? sfx.made : sfx.fail)();
    else (r.takerTeam === myTeam ? sfx.fail : sfx.made)();
    this.bumpScores(v);
  }

  /* ================================================================ */
  /* Interface autour du plateau                                       */
  /* ================================================================ */

  playerName(seat) {
    const p = this.view?.players?.[seat];
    if (seat === this.view?.seat) return 'Vous';
    return p?.name || SEAT_NAMES_REL[this.relOf(seat)];
  }

  placeChrome() {
    if (!this.g) return;
    for (const p of this.plates) {
      const pos = this.platePos(p.rel);
      p.el.style.left = pos.x + 'px';
      p.el.style.top = pos.y + 'px';
    }
    const g = this.g;
    if (g.compact) {
      const p0 = this.platePos(0);
      this.msg.style.top = (p0.y - 46) + 'px';
      this.msg.style.left = p0.x + 'px';
    } else {
      this.msg.style.top = (g.handTop - 80) + 'px';
      this.msg.style.left = '50%';
    }
    this.lastBtn.style.left = '8px';
    this.lastBtn.style.top = (g.landscape ? 8 : g.topPlateY + 26) + 'px';
    if (this.hintBtn) { this.hintBtn.style.right = '8px'; this.hintBtn.style.top = (g.landscape ? 8 : g.topPlateY + 26) + 'px'; }
    if (this.reactBtn) { this.reactBtn.style.right = '8px'; this.reactBtn.style.top = (g.landscape ? 8 : g.topPlateY + 26) + 'px'; }
    this.bidPanel.el.style.bottom = (g.H - g.handTop + (g.compact ? 2 : 10)) + 'px';
    this.beloteChk.style.top = (g.handTop - 44) + 'px';
    for (const [seat, b] of this.bubbles) {
      const pos = this.bubblePos(this.relOf(seat));
      b.el.style.left = pos.x + 'px';
      b.el.style.top = pos.y + 'px';
    }
  }

  renderChrome(v) {
    this.renderScores(v);
    this.renderPlates(v);
    if (v.contract && (v.phase === 'playing' || v.phase === 'handEnd')) this.renderContract(v.contract, v);
    else this.chip.classList.remove('show');
    this.renderLive(v);
    this.lastBtn.disabled = !(v.play && v.play.tricks.length);
    if (this.hintBtn) this.hintBtn.style.display = getSettings().showHints ? '' : 'none';
  }

  renderScores(v) {
    const my = teamOf(this.mySeat());
    this.scoreUs.textContent = v.scores[my];
    this.scoreThem.textContent = v.scores[1 - my];
    const n = v.config.series;
    this.targetEl.innerHTML = n
      ? `<div>${Math.min(v.handNo, n)}/${n}</div><div>donne${n > 1 ? 's' : ''}</div>`
      : `<div>${v.config.target}</div><div>pts</div>`;
  }

  bumpScores(v) {
    this.renderScores(v);
    for (const el of [this.scoreUs, this.scoreThem]) {
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
    }
  }

  /** Points de chaque camp dans la donne en cours (plis ramassés + belote annoncée). */
  livePoints(v, upTo = null) {
    const pts = [0, 0], tricks = [0, 0];
    if (!v.play) return { pts, tricks, belote: -1 };
    for (const t of v.play.tricks.slice(0, upTo ?? v.play.tricks.length)) { pts[teamOf(t.winner)] += t.points; tricks[teamOf(t.winner)]++; }
    const belote = v.play.belote && v.play.belote.state >= 1 ? teamOf(v.play.belote.seat) : -1;
    return { pts, tricks, belote };
  }

  renderLive(v, upTo = null) {
    const show = v.contract && v.play && (v.phase === 'playing' || v.phase === 'handEnd');
    const my = teamOf(this.mySeat());
    for (const [el, team] of [[this.liveUs, my], [this.liveThem, 1 - my]]) {
      if (!show) { el.textContent = ''; continue; }
      const { pts, belote } = this.livePoints(v, upTo);
      el.textContent = `${pts[team]}${belote === team ? '+20' : ''} pts`;
      el.title = 'Points de la donne en cours';
    }
  }

  renderContract(c, v = this.view, upTo = null) {
    const who = this.playerName(c.seat);
    const coef = c.coef === 2 ? '<span class="coef">×2</span>' : c.coef === 4 ? '<span class="coef">×4</span>' : '';
    let need = '';
    if (v?.play) {
      const tt = teamOf(c.seat);
      const { pts, tricks, belote } = this.livePoints(v, upTo);
      const done = v.play.tricks.slice(0, upTo ?? v.play.tricks.length).length;
      if (c.value <= 160) {
        const have = pts[tt] + (belote === tt ? 20 : 0);
        const left = 162 + (belote >= 0 ? 20 : 0) - pts[0] - pts[1];
        need = have >= c.value ? '<span class="need ok">fait</span>'
          : have + left < c.value ? '<span class="need ko">chuté</span>'
            : `<span class="need">manque ${c.value - have}</span>`;
      } else {
        const lost = tricks[1 - tt] > 0;
        need = lost ? '<span class="need ko">chuté</span>' : `<span class="need">${done}/8 plis</span>`;
      }
    }
    this.chip.innerHTML = `<span class="l1"><span>${bidLabel(c.value)}</span><span class="suit">${suitIcon(c.suit, 18)}</span>${coef}</span><span class="l2"><span class="who">${who}</span>${need}</span>`;
    this.chip.classList.add('show');
  }

  renderPlates(v, { forceTurn, dealer, tricksUpTo } = {}) {
    if (!v) return;
    const turnSeat = forceTurn !== undefined ? forceTurn : (v.phase === 'bidding' ? v.bidding.turn : v.phase === 'playing' ? v.play.turn : null);
    const tricksBy = [0, 0, 0, 0];
    if (v.play) v.play.tricks.slice(0, tricksUpTo ?? v.play.tricks.length).forEach((t) => { tricksBy[t.winner] += 1; });
    for (let s = 0; s < 4; s++) {
      const p = this.plates[this.relOf(s)];
      const pl = v.players?.[s] || {};
      const name = this.playerName(s);
      p.el.className = `plate team${teamOf(s) === teamOf(this.mySeat()) ? 0 : 1}`;
      if (turnSeat === s && !this.busy) p.el.classList.add('turn');
      if (pl.kind === 'human' && pl.connected === false) p.el.classList.add('offline');
      const initials = pl.kind === 'bot' ? '🤖' : (name === 'Vous' ? (pl.name || 'V') : name).slice(0, 1).toUpperCase();
      p.avatar.innerHTML = '';
      p.avatar.append(initials);
      if ((dealer ?? v.dealer) === s) p.avatar.append(h('div.dealer-chip', { title: 'Donneur' }, 'D'));
      if (v.contract && v.contract.seat === s && v.phase !== 'bidding') {
        p.avatar.append(h('div.taker-chip', { html: `${bidLabel(v.contract.value)}${suitIcon(v.contract.suit, 10)}` }));
      }
      p.nm.textContent = name;
      const level = pl.kind === 'bot' ? ({ debutant: 'Débutant', confirme: 'Confirmé', expert: 'Expert', machine: 'Machine' }[pl.level] || 'IA') : '';
      const tk = v.play && v.phase !== 'bidding' ? `<span class="tk">${tricksBy[s]} pli${tricksBy[s] > 1 ? 's' : ''}</span>` : '';
      p.meta.innerHTML = [level, tk].filter(Boolean).join(' · ') || (teamOf(s) === teamOf(this.mySeat()) ? 'Partenaire' : 'Adversaire');
      if (s === this.mySeat() && v.seat >= 0) p.meta.innerHTML = tk || 'Vous';
      p.timerSeat = s;
    }
  }

  updateTimer() {
    const v = this.view;
    if (!v || !v.turnDeadline) {
      for (const p of this.plates) p.el.querySelector('.timer-ring')?.remove();
      return;
    }
    const seat = v.phase === 'bidding' ? v.bidding.turn : v.play?.turn;
    if (seat == null) return;
    const p = this.plates[this.relOf(seat)];
    let ring = p.el.querySelector('.timer-ring');
    if (!ring) {
      ring = h('div', { html: '<svg class="timer-ring" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18"/></svg>' }).firstChild;
      p.avatar.append(ring);
    }
    const total = v.turnTotal || 30000;
    const left = Math.max(0, v.turnDeadline - Date.now());
    const c = 2 * Math.PI * 18;
    const circle = ring.querySelector('circle');
    circle.style.strokeDasharray = `${c}`;
    circle.style.strokeDashoffset = `${c * (1 - left / total)}`;
  }

  /* ---------- bulles ---------- */

  bubble(seat, html, kind = 'bid', ttl = 0) {
    const rel = this.relOf(seat);
    let b = this.bubbles.get(seat);
    if (!b) {
      b = { el: h('div.bubble') };
      this.stage.append(b.el);
      this.bubbles.set(seat, b);
    }
    clearTimeout(b.t);
    const pos = this.bubblePos(rel);
    b.el.style.left = pos.x + 'px';
    b.el.style.top = pos.y + 'px';
    const isBid = ['bid', 'pass', 'contre', 'surcontre'].includes(kind);
    b.el.className = 'bubble ' + kind + (isBid ? (teamOf(seat) === teamOf(this.mySeat()) ? ' us' : ' them') : '');
    // Enchères : le nom du joueur dans la bulle, pour savoir qui a dit quoi même quand le panneau cache sa place.
    b.el.innerHTML = isBid && seat !== this.mySeat() ? `<span class="nm">${this.playerName(seat)}</span>${html}` : html;
    requestAnimationFrame(() => b.el.classList.add('show'));
    if (ttl) b.t = setTimeout(() => b.el.classList.remove('show'), ttl * this.f);
  }

  clearBubbles() {
    for (const b of this.bubbles.values()) { clearTimeout(b.t); b.el.remove(); }
    this.bubbles.clear();
  }

  showBidBubbles(v) {
    const last = new Map();
    for (const e of v.bidding.history) last.set(e.seat, e);
    for (const [seat, e] of last) {
      const kind = e.type === 'pass' ? 'pass' : e.type === 'bid' ? 'bid' : e.type;
      this.bubble(seat, bidText(e), kind);
    }
  }

  showReaction({ seat, emoji }) {
    if (!this.g) return;
    const pos = this.bubblePos(this.relOf(seat));
    const el = h('div.bubble.react', emoji);
    el.style.left = pos.x + 'px';
    el.style.top = (pos.y - 30) + 'px';
    this.stage.append(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, 2200);
  }

  toggleReactions() {
    if (this.reactBox) { this.reactBox.remove(); this.reactBox = null; return; }
    const box = h('div.reactions', ...['👍', '👏', '😂', '😮', '😅', '🔥', '🙏'].map((e) => h('button', {
      on: { click: () => { this.conn.react(e); box.remove(); this.reactBox = null; } },
    }, e)));
    box.style.right = '8px';
    box.style.top = (parseFloat(this.reactBtn.style.top) + 44) + 'px';
    this.stage.append(box);
    this.reactBox = box;
  }

  flash(text, ms = 1600, yours = false) {
    this.msg.textContent = text;
    this.msg.classList.toggle('yours', yours);
    this.msg.classList.add('show');
    clearTimeout(this.msgT);
    if (ms) this.msgT = setTimeout(() => this.msg.classList.remove('show'), ms);
  }

  /* ================================================================ */
  /* Interaction                                                       */
  /* ================================================================ */

  updateInteraction(v) {
    const myTurn = v.seat >= 0 && v.legal && v.legal.length > 0 && !this.pending;
    if (v.phase === 'bidding' && myTurn) {
      this.bidPanel.show(v, (s) => this.playerName(s));
      if (this.lastPrompt !== `b${v.handNo}-${v.bidding.history.length}`) {
        this.lastPrompt = `b${v.handNo}-${v.bidding.history.length}`;
        sfx.turn();
        if (getSettings().vibrate) vibrate(15);
      }
      this.msg.classList.remove('show');
    } else {
      this.bidPanel.hide();
    }
    this.updateBeloteToggle(v);
    if (v.phase === 'playing' && myTurn) {
      const key = `p${v.handNo}-${v.play.tricks.length}-${v.play.trick.length}`;
      if (this.lastPrompt !== key) {
        this.lastPrompt = key;
        if (getSettings().vibrate) vibrate(12);
        this.flash('À vous de jouer', 0, true);
      }
    } else if (this.msg.classList.contains('yours')) {
      this.msg.classList.remove('show', 'yours');
    }
  }

  /** La case « Belote » n'apparaît que tant qu'on tient roi et dame d'atout sans avoir rien annoncé. */
  updateBeloteToggle(v) {
    const show = v.phase === 'playing' && v.seat >= 0 && v.play?.myBelote === 0;
    if (show && this.beloteFor !== v.handNo) {
      this.beloteFor = v.handNo;
      this.beloteOn = getSettings().autoBelote !== false;
    }
    this.beloteChk.classList.toggle('show', show);
    if (show) this.renderBeloteToggle();
  }

  renderBeloteToggle() {
    const on = this.beloteOn;
    this.beloteChk.setAttribute('aria-pressed', String(on));
    this.beloteChk.innerHTML = `<span class="box">${on ? '✓' : ''}</span><span>Belote</span>`;
    this.beloteChk.title = on ? 'Décocher pour jouer roi et dame sans annoncer' : 'Cocher pour annoncer belote et rebelote';
  }

  onPointerDown(e) {
    const cardEl = e.target.closest?.('.card.mine');
    if (!cardEl) {
      if (this.selected !== null) { this.selected = null; this.layout(); }
      if (this.reactBox && !e.target.closest('.reactions') && !e.target.closest('.float-btn')) { this.reactBox.remove(); this.reactBox = null; }
      return;
    }
    const card = Number(cardEl.dataset.card);
    const legal = this.playableSet();
    if (!legal) return;
    if (!legal.has(card)) {
      sfx.error();
      const c = this.cards.get('c' + card);
      c?.el.animate([{ translate: '0 0' }, { translate: '-5px 0' }, { translate: '5px 0' }, { translate: '0 0' }], { duration: 220 });
      this.flash(this.whyIllegal(card), 1800);
      return;
    }
    // Glisser vers le haut ou toucher.
    const startY = e.clientY;
    let moved = false;
    const onMove = (ev) => { if (startY - ev.clientY > 30) moved = true; };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (moved || !getSettings().confirmPlay || this.selected === card) this.playCard(card);
      else { this.selected = card; this.layout(); }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: false });
  }

  /** Clavier : flèches pour choisir une carte jouable, Entrée pour la jouer. */
  handleKey(e) {
    if (document.querySelector('.modal-back') || e.target.closest?.('input, textarea')) return;
    const legal = this.playableSet();
    if (!legal) return;
    const cards = this.vm.mine.filter((c) => legal.has(c));
    if (!cards.length) return;
    let i = cards.indexOf(this.selected);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      i = i < 0 ? 0 : (i + (e.key === 'ArrowRight' ? 1 : cards.length - 1)) % cards.length;
      this.selected = cards[i];
      this.layout();
      e.preventDefault();
    } else if ((e.key === 'Enter' || e.key === ' ') && this.selected !== null && legal.has(this.selected)) {
      e.preventDefault();
      this.playCard(this.selected);
    } else if (/^[1-8]$/.test(e.key)) {
      const card = this.vm.mine[Number(e.key) - 1];
      if (card !== undefined && legal.has(card)) this.playCard(card);
    }
  }

  whyIllegal(card) {
    const v = this.view;
    const trick = v.play.trick;
    if (!trick.length) return 'Carte non jouable';
    const led = suitOf(trick[0].card);
    const trump = v.contract.suit;
    if (v.hand.some((c) => suitOf(c) === led) && suitOf(card) !== led) return 'Vous devez fournir à la couleur demandée';
    if (led === trump || suitOf(card) === trump) return 'Vous devez monter à l\'atout';
    return 'Vous devez couper';
  }

  playCard(card) {
    const v = this.view;
    const options = v.legal.filter((a) => a.type === 'play' && a.card === card);
    if (!options.length) return;
    let action = options[0];
    if (options.length > 1) action = options.find((a) => !!a.belote === this.beloteOn) || options[0];
    this.commitPlay(action);
  }

  commitPlay(action) {
    const v = this.view;
    this.selected = null;
    this.pending = { card: action.card, at: Date.now() };
    // Optimiste : la carte part tout de suite vers le centre.
    this.vm.mine = this.vm.mine.filter((c) => c !== action.card);
    this.vm.trick.push({ seat: v.seat, card: action.card });
    this.msg.classList.remove('show', 'yours');
    this.layout();
    sfx.card();
    const ok = this.conn.act(action);
    if (ok === false) {
      this.pending = null;
      this.settle(this.view);
    }
    setTimeout(() => { if (this.pending && this.pending.card === action.card && Date.now() - this.pending.at > 3900) this.settle(this.view); }, 4100);
  }

  sendAction(action) {
    this.bidPanel.hide();
    const ok = this.conn.act(action);
    if (ok === false) this.settle(this.view);
  }

  async askHint() {
    if (!this.opts.hint || !this.view || !this.view.legal?.length || this.busy) return;
    const v = this.view;
    this.hintBtn.disabled = true;
    try {
      const a = await this.opts.hint(v);
      if (!a || this.view !== v) return;
      if (a.type === 'play') {
        const c = this.cards.get('c' + a.card);
        c?.el.classList.add('hint');
        setTimeout(() => c?.el.classList.remove('hint'), 2500);
        this.flash(`Conseil : ${cardName(a.card)}`, 2500);
      } else {
        this.bidPanel.suggest(a);
        this.flash(`Conseil : ${a.type === 'pass' ? 'passer' : a.type === 'bid' ? `${bidLabel(a.value)} ${SUIT_SYMBOLS[a.suit]}` : a.type}`, 2500);
      }
    } finally {
      this.hintBtn.disabled = false;
    }
  }

  /* ================================================================ */
  /* Fenêtres                                                          */
  /* ================================================================ */

  updateModals(v) {
    if (v.phase === 'handEnd' && v.lastResult && this.summaryShownFor !== v.handNo) {
      this.summaryShownFor = v.handNo;
      showSummary(v, this.mySeat(), {
        onContinue: () => this.conn.ready(),
        isOnline: this.opts.mode === 'online',
        name: (s) => this.playerName(s),
        extra: this.opts.summaryExtra?.(v) || null,
      });
    } else if (v.phase === 'handEnd' && this.summaryShownFor === v.handNo) {
      showSummary.update?.(v);
    }
    if (v.phase === 'gameEnd' && !this.gameOverShown && this.opts.onSeriesEnd) {
      this.gameOverShown = true;
      closeModal();
      this.opts.onSeriesEnd(v);
    }
    if (v.phase === 'gameEnd' && !this.gameOverShown) {
      this.gameOverShown = true;
      closeModal();
      showGameOver(v, this.mySeat(), {
        canRestart: this.opts.mode === 'solo' || this.conn.isHost,
        onRestart: () => { this.gameOverShown = false; this.conn.restart(); },
        onExit: () => this.opts.onExit?.(),
      });
      this.opts.onGameEnd?.(v);
    }
    if (v.phase !== 'gameEnd') this.gameOverShown = false;
  }

  openMenu() {
    this.opts.openMenu?.(this);
  }
}
