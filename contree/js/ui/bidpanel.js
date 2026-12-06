// Panneau d'enchères, façon belote.com : on règle la valeur avec − / +,
// puis on touche la couleur pour annoncer. Le fil des annonces reste visible au-dessus.
import { h } from './dom.js';
import { bidLabel } from '../engine/ruleset.js';
import { SUIT_NAMES } from '../engine/cards.js';
import { suitColor, SUIT_PATHS } from './cards-svg.js';
import { getSettings } from './settings.js';

function suitSvg(s, size = 30) {
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><path d="${SUIT_PATHS[s]}" fill="${suitColor(s, getSettings().fourColors)}"/></svg>`;
}

/** Texte court d'une annonce : « 120 ♥ », « passe », « contre »… */
export function bidText(e, size = 15) {
  if (e.type === 'pass') return 'passe';
  if (e.type === 'contre') return 'contre !';
  if (e.type === 'surcontre') return 'surcontre !';
  return `${bidLabel(e.value)} ${suitSvg(e.suit, size)}`;
}

export class BidPanel {
  constructor(onAction) {
    this.onAction = onAction;
    this.values = [];
    this.index = 0;
    this.title = h('div.bp-title');
    this.history = h('div.bp-hist');
    this.minus = h('button.bp-step', { 'aria-label': 'Baisser', html: '−' });
    this.plus = h('button.bp-step', { 'aria-label': 'Monter', html: '+' });
    this.valueEl = h('div.bp-value', { 'aria-live': 'polite' });
    this.holdRepeat(this.minus, -1);
    this.holdRepeat(this.plus, 1);
    this.stepper = h('div.bp-stepper', this.minus, this.valueEl, this.plus);
    this.suits = h('div.bid-suits');
    this.suitBtns = [0, 1, 2, 3].map((s) => {
      const b = h('button', { on: { click: () => this.submit(s) } });
      this.suits.append(b);
      return b;
    });
    this.passBtn = h('button.btn.pass', { on: { click: () => this.onAction({ type: 'pass' }) } }, 'Passer');
    this.contreBtn = h('button.btn.contre', { on: { click: () => this.onAction({ type: 'contre' }) } }, 'Contrer');
    this.surBtn = h('button.btn.surcontre', { on: { click: () => this.onAction({ type: 'surcontre' }) } }, 'Surcontrer');
    this.actions = h('div.bid-actions');
    this.rowA = h('div.bp-row', this.stepper, this.actions);
    this.el = h('div.bid-panel', this.title, this.history, this.rowA, this.suits);
  }

  /** Appui long sur − / + : la valeur défile. */
  holdRepeat(btn, dir) {
    let t = null;
    const stop = () => { clearTimeout(t); clearInterval(t); t = null; };
    // Le défilement s'arrête au relâché, où qu'il ait lieu (un bouton devenu inactif ne reçoit plus pointerup),
    // et dès qu'on atteint une borne.
    const tick = () => { if (!this.step(dir)) stop(); };
    btn.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      stop();
      if (!this.step(dir)) return;
      t = setTimeout(() => { t = setInterval(tick, 110); }, 380);
    });
    for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, stop);
    btn.addEventListener('pointerleave', stop);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.step(dir); } });
  }

  /** Avance d'un cran ; renvoie false si on est déjà à la borne. */
  step(dir) {
    if (!this.values.length) return false;
    const i = Math.max(0, Math.min(this.values.length - 1, this.index + dir));
    if (i === this.index) return false;
    this.index = i;
    this.render();
    return true;
  }

  get value() { return this.values[this.index] ?? null; }

  show(view, nameOf) {
    const b = view.bidding;
    const legal = view.legal;
    const key = `${view.handNo}-${b.history.length}`;
    this.renderHistory(b, view.seat, nameOf, view.dealer);
    if (b.contre !== null) {
      this.title.innerHTML = `<span class="hot">${nameOf(b.contre)} vous contre !</span><span class="cur">${bidText({ type: 'bid', ...b.highest }, 14)} · ${nameOf(b.highest.seat)}</span>`;
      this.stepper.style.display = 'none';
      this.suits.style.display = 'none';
      this.passBtn.textContent = 'Laisser';
      this.actions.replaceChildren(this.passBtn, this.surBtn);
    } else {
      this.stepper.style.display = '';
      this.suits.style.display = '';
      this.passBtn.textContent = 'Passer';
      const cur = b.highest
        ? `<span class="cur">À battre : <b>${bidText({ type: 'bid', ...b.highest }, 14)}</b> · ${nameOf(b.highest.seat)}</span>`
        : '<span class="cur">Aucune annonce</span>';
      this.title.innerHTML = `<span>À vous de parler</span>${cur}`;
      const vals = [...new Set(legal.filter((a) => a.type === 'bid').map((a) => a.value))].sort((x, y) => x - y);
      const prev = this.value;
      this.values = vals;
      if (this.key !== key) this.index = 0;
      else this.index = Math.max(0, vals.indexOf(prev));
      const acts = [this.passBtn];
      if (legal.some((a) => a.type === 'contre')) acts.push(this.contreBtn);
      this.actions.replaceChildren(...acts);
      this.render();
    }
    this.key = key;
    this.el.classList.add('show');
  }

  /**
   * Tableau des enchères, une colonne par joueur dans l'ordre de parole, un tour par ligne
   * (comme sur une feuille) : on voit d'un coup d'œil qui a dit quoi. Bleu : nous ; orange : eux.
   */
  renderHistory(b, mySeat, nameOf, dealer) {
    const first = (dealer + 1) & 3;
    const order = [0, 1, 2, 3].map((i) => (first + i) & 3);
    const team = (s) => ((s & 1) === (mySeat & 1) ? 'us' : 'them');
    const head = h('div.bp-row-h', ...order.map((s) => h('div.bp-cell.head.' + team(s), s === mySeat ? 'Vous' : nameOf(s))));
    const rows = [];
    let row = null;
    const lastIdx = b.history.length - 1;
    b.history.forEach((e, i) => {
      const col = order.indexOf(e.seat);
      if (!row || col === 0 || row.cells[col]) { row = { cells: [null, null, null, null] }; rows.push(row); }
      row.cells[col] = { e, last: i === lastIdx };
    });
    // Case « à vous » : là où ira ma prochaine annonce.
    const myCol = order.indexOf(mySeat);
    if (!rows.length || rows[rows.length - 1].cells[myCol] || myCol < rows[rows.length - 1].cells.findLastIndex((c) => c)) rows.push({ cells: [null, null, null, null] });
    rows[rows.length - 1].cells[myCol] = rows[rows.length - 1].cells[myCol] || { me: true };
    const body = rows.slice(-3).map((r) => h('div.bp-row-h', ...r.cells.map((c, j) => {
      if (!c) return h('div.bp-cell.empty');
      if (c.me) return h('div.bp-cell.turn.' + team(order[j]), '?');
      const kind = c.e.type === 'pass' ? '.pass' : c.e.type === 'bid' ? '.bid' : '.hot';
      return h('div.bp-cell' + kind + '.' + team(order[j]) + (c.last ? '.last' : ''), { html: bidText(c.e, 13) });
    })));
    this.history.replaceChildren(head, ...body);
  }

  render() {
    const v = this.value;
    const has = v !== null;
    this.valueEl.textContent = has ? bidLabel(v) : '—';
    this.valueEl.classList.toggle('word', has && v > 160);
    this.minus.disabled = !has || this.index === 0;
    this.plus.disabled = !has || this.index >= this.values.length - 1;
    this.suitBtns.forEach((btn, s) => {
      btn.disabled = !has;
      btn.innerHTML = `${suitSvg(s, 26)}<span>${has ? bidLabel(v) : ''}</span>`;
      btn.setAttribute('aria-label', has ? `Annoncer ${bidLabel(v)} ${SUIT_NAMES[s]}` : SUIT_NAMES[s]);
    });
  }

  hide() {
    this.el.classList.remove('show');
  }

  refreshSuitIcons() { this.render(); }

  submit(suit) {
    const v = this.value;
    if (v === null) return;
    this.onAction({ type: 'bid', value: v, suit });
  }

  /** Conseil : place la valeur et fait clignoter le bouton à toucher. */
  suggest(a) {
    let btn;
    if (a.type === 'bid') {
      const i = this.values.indexOf(a.value);
      if (i >= 0) { this.index = i; this.render(); }
      btn = this.suitBtns[a.suit];
    } else btn = a.type === 'pass' ? this.passBtn : a.type === 'contre' ? this.contreBtn : this.surBtn;
    btn?.animate([{ boxShadow: '0 0 0 0 #7ef0ff' }, { boxShadow: '0 0 0 6px #7ef0ff' }, { boxShadow: '0 0 0 0 #7ef0ff' }], { duration: 900, iterations: 2 });
  }
}
