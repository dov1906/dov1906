// Panneau d'enchères.
import { h } from './dom.js';
import { RULES, bidLabel, CAPOT, GENERALE } from '../engine/ruleset.js';
import { SUIT_NAMES, SUIT_SYMBOLS } from '../engine/cards.js';
import { suitColor, SUIT_PATHS } from './cards-svg.js';
import { getSettings } from './settings.js';

function suitSvg(s, size = 30) {
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}"><path d="${SUIT_PATHS[s]}" fill="${suitColor(s, getSettings().fourColors)}"/></svg>`;
}

export class BidPanel {
  constructor(onAction) {
    this.onAction = onAction;
    this.value = null;
    this.suit = null;
    this.title = h('div.bp-title');
    this.history = h('div.bid-history');
    this.values = h('div.bid-values', { style: { gridTemplateColumns: 'repeat(7, 1fr)' } });
    this.valueBtns = new Map();
    for (const v of RULES.bidValues) {
      const b = h('button', { 'aria-pressed': 'false', on: { click: () => this.pickValue(v) } }, bidLabel(v));
      if (v === CAPOT) b.style.gridColumn = 'span 2';
      if (v === GENERALE) b.style.gridColumn = 'span 3';
      this.valueBtns.set(v, b);
      this.values.append(b);
    }
    this.suits = h('div.bid-suits');
    this.suitBtns = [0, 1, 2, 3].map((s) => {
      const b = h('button', { 'aria-pressed': 'false', 'aria-label': SUIT_NAMES[s], html: suitSvg(s), on: { click: () => this.pickSuit(s) } });
      this.suits.append(b);
      return b;
    });
    this.passBtn = h('button.btn', { on: { click: () => this.onAction({ type: 'pass' }) } }, 'Passer');
    this.bidBtn = h('button.btn.primary', { on: { click: () => this.submit() } }, 'Annoncer');
    this.contreBtn = h('button.btn.contre.full', { on: { click: () => this.onAction({ type: 'contre' }) } }, 'Contrer');
    this.surBtn = h('button.btn.surcontre', { on: { click: () => this.onAction({ type: 'surcontre' }) } }, 'Surcontrer');
    this.actions = h('div.bid-actions');
    this.el = h('div.bid-panel', this.title, this.history, this.values, h('div.bp-row2', this.suits, this.actions));
  }

  refreshSuitIcons() {
    this.suitBtns.forEach((b, s) => { b.innerHTML = suitSvg(s); });
  }

  show(view, nameOf) {
    const b = view.bidding;
    const legal = view.legal;
    const key = `${view.handNo}-${b.history.length}`;
    this.refreshSuitIcons();
    this.history.innerHTML = '';
    const last = b.history.slice(-6);
    if (last.length) {
      this.history.append(...last.map((e) => h('span', {
        html: `${nameOf(e.seat)} : ${e.type === 'pass' ? 'passe' : e.type === 'bid' ? `${bidLabel(e.value)} ${SUIT_SYMBOLS[e.suit]}` : e.type}${' · '}`,
      })));
      const lastSpan = this.history.lastChild;
      lastSpan.innerHTML = lastSpan.innerHTML.replace(/ · $/, '');
    }
    if (b.contre !== null) {
      this.title.innerHTML = `<span>${nameOf(b.contre)} vous contre !</span><span class="cur">${bidLabel(b.highest.value)} ${SUIT_SYMBOLS[b.highest.suit]}</span>`;
      this.values.style.display = 'none';
      this.suits.style.display = 'none';
      this.actions.replaceChildren(this.passBtn, this.surBtn);
      this.passBtn.textContent = 'Laisser';
    } else {
      this.values.style.display = '';
      this.suits.style.display = '';
      this.passBtn.textContent = 'Passer';
      const cur = b.highest ? `Enchère : ${bidLabel(b.highest.value)} ${SUIT_SYMBOLS[b.highest.suit]} (${nameOf(b.highest.seat)})` : 'Aucune enchère';
      this.title.innerHTML = `<span>À vous de parler</span><span class="cur">${cur}</span>`;
      const legalValues = new Set(legal.filter((a) => a.type === 'bid').map((a) => a.value));
      for (const [v, btn] of this.valueBtns) btn.disabled = !legalValues.has(v);
      if (this.key !== key) {
        this.value = legalValues.size ? Math.min(...legalValues) : null;
        this.suit = null;
      }
      const canContre = legal.some((a) => a.type === 'contre');
      const acts = [this.passBtn, this.bidBtn];
      if (canContre) acts.push(this.contreBtn);
      this.actions.replaceChildren(...acts);
      this.updateButtons();
    }
    this.key = key;
    this.el.classList.add('show');
  }

  hide() {
    this.el.classList.remove('show');
  }

  pickValue(v) { this.value = v; this.updateButtons(); }
  pickSuit(s) { this.suit = s; this.updateButtons(); }

  updateButtons() {
    for (const [v, btn] of this.valueBtns) btn.setAttribute('aria-pressed', String(v === this.value));
    this.suitBtns.forEach((b, s) => b.setAttribute('aria-pressed', String(s === this.suit)));
    const ok = this.value !== null && this.suit !== null;
    this.bidBtn.disabled = !ok;
    this.bidBtn.innerHTML = ok ? `Annoncer ${bidLabel(this.value)} ${suitSvg(this.suit, 18)}` : 'Choisissez une couleur';
  }

  submit() {
    if (this.value === null || this.suit === null) return;
    this.onAction({ type: 'bid', value: this.value, suit: this.suit });
  }

  suggest(a) {
    if (a.type === 'bid') { this.value = a.value; this.suit = a.suit; this.updateButtons(); }
    const btn = a.type === 'pass' ? this.passBtn : a.type === 'contre' ? this.contreBtn : a.type === 'surcontre' ? this.surBtn : this.bidBtn;
    btn.animate([{ boxShadow: '0 0 0 0 #7ef0ff' }, { boxShadow: '0 0 0 6px #7ef0ff' }, { boxShadow: '0 0 0 0 #7ef0ff' }], { duration: 900, iterations: 2 });
  }
}
