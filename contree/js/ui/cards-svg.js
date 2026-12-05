// Dessin original des cartes (SVG), portrait français stylisé.
import { suitOf, rankOf } from '../engine/cards.js';

const W = 250, H = 350;

// Pictogrammes des couleurs, dans une boîte 100 × 100.
export const SUIT_PATHS = [
  // Pique
  'M50 3C60 20 96 38 96 62C96 77 85 86 72 86C63 86 56 81 53 74C54 85 59 92 69 97H31C41 92 46 85 47 74C44 81 37 86 28 86C15 86 4 77 4 62C4 38 40 20 50 3Z',
  // Cœur
  'M50 92C47 86 4 60 4 32C4 15 16 5 29 5C39 5 46 11 50 20C54 11 61 5 71 5C84 5 96 15 96 32C96 60 53 86 50 92Z',
  // Carreau
  'M50 2C61 21 75 37 91 50C75 63 61 79 50 98C39 79 25 63 9 50C25 37 39 21 50 2Z',
  // Trèfle
  'M50 6A19 19 0 0 1 64 38A19 19 0 1 1 55 70C56 82 61 91 69 97H31C39 91 44 82 45 70A19 19 0 1 1 36 38A19 19 0 0 1 50 6Z',
];

const PALETTE = {
  two: ['#16161d', '#cc1830', '#cc1830', '#16161d'],
  four: ['#16161d', '#cc1830', '#1663c7', '#14803c'],
};

export function suitColor(suit, fourColors = false) {
  return (fourColors ? PALETTE.four : PALETTE.two)[suit];
}

function pip(suit, x, y, size, color, flip = false) {
  const s = size / 100;
  const t = `translate(${x - size / 2} ${y - size / 2}) scale(${s})`;
  const r = flip ? ` rotate(180 50 50)` : '';
  return `<path d="${SUIT_PATHS[suit]}" transform="${t}${r}" fill="${color}"/>`;
}

const RANK_TEXT = ['7', '8', '9', '10', 'V', 'D', 'R', 'A'];

// Positions des points (colonnes / lignes) pour 7, 8, 9, 10.
const L = 84, C = 125, R = 166;
const PIPS = {
  0: [[L, 78], [R, 78], [C, 126], [L, 175], [R, 175], [L, 272], [R, 272]],
  1: [[L, 78], [R, 78], [C, 126], [L, 175], [R, 175], [C, 224], [L, 272], [R, 272]],
  2: [[L, 78], [R, 78], [L, 143], [R, 143], [C, 175], [L, 207], [R, 207], [L, 272], [R, 272]],
  3: [[L, 78], [R, 78], [C, 111], [L, 143], [R, 143], [L, 207], [R, 207], [C, 239], [L, 272], [R, 272]],
};

function corner(rank, suit, color) {
  const txt = RANK_TEXT[rank];
  const fs = txt === '10' ? 40 : 46;
  const ls = txt === '10' ? -3 : 0;
  const one = `<g>
    <text x="27" y="56" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-weight="700"
      font-size="${fs}" letter-spacing="${ls}" fill="${color}">${txt}</text>
    ${pip(suit, 27, 82, 30, color)}
  </g>`;
  return one + `<g transform="rotate(180 ${W / 2} ${H / 2})">${one}</g>`;
}

function frame(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#f3efe6"/>
    </linearGradient>
  </defs>
  <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="16" fill="url(#paper)" stroke="#c9c2b3" stroke-width="2"/>
  ${inner}
</svg>`;
}

/* ------------------------------------------------------------------ */
/* Figures (Valet, Dame, Roi) : portrait à deux têtes, motif original    */
/* ------------------------------------------------------------------ */

const FIG = {
  gold: '#d8a531', goldDark: '#9a6f12', skin: '#f6dcc0', skinShade: '#e8bf98',
  ink: '#1d1b24', red: '#c4192f', blue: '#244f9e', blackish: '#2b2b33', green: '#2f7d4a', white: '#fbf8f1',
};

function figureHalf(rank, suit, colors) {
  const { main, second } = colors;
  const ink = FIG.ink;
  // Tout est dessiné dans la moitié haute (y de 52 à 175), centrée en x = 125.
  const head = `
    <ellipse cx="125" cy="102" rx="21" ry="24" fill="${FIG.skin}" stroke="${ink}" stroke-width="2"/>
    <ellipse cx="116" cy="101" rx="2.6" ry="3.2" fill="${ink}"/><ellipse cx="134" cy="101" rx="2.6" ry="3.2" fill="${ink}"/>
    <path d="M110 94q6-4 11 0M129 94q5-4 11 0" stroke="${ink}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    <path d="M125 106v8l-3 2" stroke="${ink}" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    <path d="M118 120q7 4 14 0" stroke="${FIG.red}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;

  let hat = '', hair = '', robe = '', attribute = '';
  if (rank === 6) { // Roi : couronne, barbe, sceptre
    hat = `<path d="M100 82l4-26 11 14 10-20 10 20 11-14 4 26z" fill="${FIG.gold}" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>
      <rect x="99" y="78" width="52" height="9" rx="2" fill="${FIG.goldDark}" stroke="${ink}" stroke-width="2"/>
      <circle cx="125" cy="58" r="4" fill="${main}" stroke="${ink}" stroke-width="1.5"/>
      <circle cx="104" cy="60" r="3" fill="${second}"/><circle cx="146" cy="60" r="3" fill="${second}"/>`;
    hair = `<path d="M104 104q-2 26 21 34q23-8 21-34q-6 14-21 14t-21-14z" fill="#8a5a2b" stroke="${ink}" stroke-width="2"/>
      <path d="M118 120q7 4 14 0" stroke="${FIG.red}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
    attribute = `<path d="M176 64v108" stroke="${FIG.goldDark}" stroke-width="5" stroke-linecap="round"/>
      <circle cx="176" cy="60" r="9" fill="${FIG.gold}" stroke="${ink}" stroke-width="2"/>
      <path d="M170 60h12M176 54v12" stroke="${ink}" stroke-width="1.5"/>`;
  } else if (rank === 5) { // Dame : diadème, cheveux longs, fleur
    hat = `<path d="M103 84q22-22 44 0" fill="none" stroke="${FIG.gold}" stroke-width="7" stroke-linecap="round"/>
      <path d="M103 84q22-22 44 0" fill="none" stroke="${ink}" stroke-width="1.5"/>
      <circle cx="125" cy="70" r="5" fill="${main}" stroke="${ink}" stroke-width="1.5"/>`;
    hair = `<path d="M103 96q-6 30-14 54h22q-6-20-4-46zM147 96q6 30 14 54h-22q6-20 4-46z" fill="#5c3a1e" stroke="${ink}" stroke-width="2"/>`;
    attribute = `<path d="M74 168q2-40 6-80" stroke="${FIG.green}" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M80 104q-14-4-12-14q12 0 12 14z" fill="${FIG.green}" stroke="${ink}" stroke-width="1.5"/>
      <g transform="translate(80 80)"><circle r="7" fill="${second}" stroke="${ink}" stroke-width="1.5"/>
      <circle cx="-8" cy="-5" r="6" fill="${main}" stroke="${ink}" stroke-width="1.5"/>
      <circle cx="8" cy="-5" r="6" fill="${main}" stroke="${ink}" stroke-width="1.5"/>
      <circle cx="0" cy="-12" r="6" fill="${main}" stroke="${ink}" stroke-width="1.5"/>
      <circle r="4" fill="${FIG.gold}"/></g>`;
  } else { // Valet : toque à plume, hallebarde
    hat = `<path d="M100 88q2-26 25-28q23 2 25 28z" fill="${main}" stroke="${ink}" stroke-width="2"/>
      <rect x="98" y="83" width="54" height="8" rx="3" fill="${FIG.gold}" stroke="${ink}" stroke-width="2"/>
      <path d="M146 70q20-24 36-18q-10 4-14 12q-10 2-22 10z" fill="${FIG.white}" stroke="${ink}" stroke-width="1.6"/>`;
    hair = `<path d="M102 100q-4 14 2 22l6-16zM148 100q4 14-2 22l-6-16z" fill="#b8792f" stroke="${ink}" stroke-width="1.6"/>`;
    attribute = `<path d="M72 172V70" stroke="#7a5230" stroke-width="5" stroke-linecap="round"/>
      <path d="M72 52l9 16-9 6-9-6z" fill="#c9ccd3" stroke="${ink}" stroke-width="1.6"/>
      <path d="M72 74q-16 2-18 14q12-2 18-6z" fill="#c9ccd3" stroke="${ink}" stroke-width="1.6"/>`;
  }

  // Buste : épaules, col, motifs de la robe aux couleurs du portrait.
  robe = `
    <path d="M70 175q4-34 30-44l25 10 25-10q26 10 30 44z" fill="${main}" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M100 131l25 10 25-10-6 16-19 8-19-8z" fill="${FIG.white}" stroke="${ink}" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M112 152l13 23 13-23" fill="${second}" stroke="${ink}" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M86 150q8 6 6 25M164 150q-8 6-6 25" stroke="${FIG.gold}" stroke-width="4" fill="none"/>
    <circle cx="125" cy="162" r="3.5" fill="${FIG.gold}" stroke="${ink}" stroke-width="1"/>
    <path d="M78 160h10M162 160h10" stroke="${ink}" stroke-width="1.4"/>`;

  return `<g>${attribute}${robe}${hair}${head}${hat}</g>`;
}

function courtCard(rank, suit, opts) {
  const color = suitColor(suit, opts.fourColors);
  const palettes = [
    { main: FIG.blue, second: FIG.red },
    { main: FIG.red, second: FIG.blue },
    { main: FIG.red, second: FIG.gold },
    { main: FIG.blue, second: FIG.green },
  ];
  const pal = palettes[suit];
  const colors = rank === 5 ? { main: pal.second === FIG.gold ? FIG.blue : pal.second, second: pal.main } : pal;
  const half = figureHalf(rank, suit, colors);
  const fx = 48, fy = 50, fw = W - 96, fh = H - 100;
  const inner = `
    <defs><clipPath id="fc"><rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="6"/></clipPath></defs>
    <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="6" fill="#fbf6ea" stroke="${FIG.goldDark}" stroke-width="2"/>
    <g clip-path="url(#fc)">
      <g opacity="0.12">${hatch(fx, fy, fw, fh, color)}</g>
      ${half}
      <g transform="rotate(180 ${W / 2} ${H / 2})">${half}</g>
      <path d="M${fx} ${H / 2 + 22}L${fx + fw} ${H / 2 - 22}" stroke="${FIG.ink}" stroke-width="2"/>
      ${badge(rank === 6 ? fx + 19 : fx + fw - 19, fy + 19, suit, color, false)}
      ${badge(rank === 6 ? fx + fw - 19 : fx + 19, fy + fh - 19, suit, color, true)}
    </g>
    <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="6" fill="none" stroke="${FIG.ink}" stroke-width="2.5"/>
    ${corner(rank, suit, color)}`;
  return frame(inner);
}

function badge(x, y, suit, color, flip) {
  return `<circle cx="${x}" cy="${y}" r="15" fill="#fbf6ea" stroke="${FIG.goldDark}" stroke-width="1.5"/>${pip(suit, x, y, 20, color, flip)}`;
}

function hatch(x, y, w, h, color) {
  let s = '';
  for (let i = -h; i < w; i += 10) s += `<path d="M${x + i} ${y + h}l${h} ${-h}" stroke="${color}" stroke-width="2"/>`;
  return s;
}

function numberCard(rank, suit, opts) {
  const color = suitColor(suit, opts.fourColors);
  const pts = PIPS[rank].map(([x, y]) => pip(suit, x, y, 48, color, y > H / 2 + 1)).join('');
  return frame(pts + corner(rank, suit, color));
}

function aceCard(suit, opts) {
  const color = suitColor(suit, opts.fourColors);
  const inner = `
    <circle cx="${W / 2}" cy="${H / 2}" r="78" fill="none" stroke="${color}" stroke-opacity="0.18" stroke-width="2"/>
    <circle cx="${W / 2}" cy="${H / 2}" r="70" fill="none" stroke="${color}" stroke-opacity="0.12" stroke-width="8" stroke-dasharray="2 10"/>
    ${pip(suit, W / 2, H / 2, 112, color)}
    ${corner(7, suit, color)}`;
  return frame(inner);
}

export function cardSVG(card, opts = {}) {
  const r = rankOf(card), s = suitOf(card);
  if (r === 7) return aceCard(s, opts);
  if (r >= 4) return courtCard(r, s, opts);
  return numberCard(r, s, opts);
}

/* ------------------------------------------------------------------ */
/* Dos de cartes                                                        */
/* ------------------------------------------------------------------ */

export const BACKS = {
  bordeaux: { label: 'Bordeaux', base: '#7d1626', dark: '#4e0c17', line: '#d9a441' },
  royal: { label: 'Bleu royal', base: '#1d3f8a', dark: '#0f2352', line: '#e2c27a' },
  foret: { label: 'Forêt', base: '#1f5a3d', dark: '#0f3322', line: '#e0c36f' },
};

export function backSVG(style = 'bordeaux') {
  const b = BACKS[style] || BACKS.bordeaux;
  let lattice = '';
  for (let i = -10; i < 30; i++) {
    lattice += `<path d="M${i * 22 - 200} 0l350 350" stroke="${b.line}" stroke-opacity="0.35" stroke-width="1.6"/>`;
    lattice += `<path d="M${i * 22} 0l-350 350" stroke="${b.line}" stroke-opacity="0.35" stroke-width="1.6"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    <radialGradient id="bg" cx="0.5" cy="0.45" r="0.75"><stop offset="0" stop-color="${b.base}"/><stop offset="1" stop-color="${b.dark}"/></radialGradient>
    <clipPath id="in"><rect x="18" y="18" width="${W - 36}" height="${H - 36}" rx="8"/></clipPath>
  </defs>
  <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="16" fill="#fbf8f1" stroke="#c9c2b3" stroke-width="2"/>
  <rect x="12" y="12" width="${W - 24}" height="${H - 24}" rx="10" fill="url(#bg)"/>
  <g clip-path="url(#in)">${lattice}</g>
  <rect x="18" y="18" width="${W - 36}" height="${H - 36}" rx="8" fill="none" stroke="${b.line}" stroke-width="2.5"/>
  <rect x="25" y="25" width="${W - 50}" height="${H - 50}" rx="6" fill="none" stroke="${b.line}" stroke-opacity="0.6" stroke-width="1"/>
  <g transform="translate(${W / 2} ${H / 2})">
    <ellipse rx="58" ry="74" fill="${b.dark}" stroke="${b.line}" stroke-width="3"/>
    <ellipse rx="49" ry="65" fill="none" stroke="${b.line}" stroke-opacity="0.7" stroke-width="1.2"/>
    ${[0, 1, 2, 3].map((s, i) => {
      const a = (i * Math.PI) / 2;
      const x = Math.sin(a) * 30, y = -Math.cos(a) * 38;
      return `<path d="${SUIT_PATHS[s]}" transform="translate(${x - 13} ${y - 13}) scale(0.26)" fill="${b.line}"/>`;
    }).join('')}
    <circle r="7" fill="${b.line}"/>
  </g>
</svg>`;
}

/* ------------------------------------------------------------------ */
/* Cache d'URL                                                          */
/* ------------------------------------------------------------------ */

const cache = new Map();

function toUrl(svg) {
  if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
    return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  }
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function cardUrl(card, opts = {}) {
  const key = `${card}|${opts.fourColors ? 4 : 2}`;
  if (!cache.has(key)) cache.set(key, toUrl(cardSVG(card, opts)));
  return cache.get(key);
}

export function backUrl(style) {
  const key = `back|${style}`;
  if (!cache.has(key)) cache.set(key, toUrl(backSVG(style)));
  return cache.get(key);
}
