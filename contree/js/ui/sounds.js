// Sons synthétisés (Web Audio), aucun fichier audio tiers.
import { getSettings } from './settings.js';

let ctx = null;
let noiseBuf = null;

function audio() {
  if (!getSettings().sound) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

/** À appeler sur un geste utilisateur pour débloquer l'audio sur mobile. */
export function unlockAudio() { audio(); }

function noise({ dur = 0.08, freq = 2500, q = 0.8, gain = 0.25, type = 'bandpass', sweep = 0, delay = 0 }) {
  const c = audio(); if (!c) return;
  const t = c.currentTime + delay;
  const src = c.createBufferSource(); src.buffer = noiseBuf;
  const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(80, freq + sweep), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(t, Math.random() * 0.3); src.stop(t + dur + 0.02);
}

function tone({ freq = 660, dur = 0.15, gain = 0.12, type = 'sine', delay = 0, to = 0 }) {
  const c = audio(); if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + dur + 0.05);
}

export const sfx = {
  card() { noise({ dur: 0.07, freq: 3200, q: 0.7, gain: 0.32 }); noise({ dur: 0.05, freq: 900, q: 1.2, gain: 0.12, delay: 0.01 }); },
  deal() { noise({ dur: 0.05, freq: 4200, q: 0.6, gain: 0.14, sweep: -2500 }); },
  collect() { noise({ dur: 0.22, freq: 1800, q: 0.5, gain: 0.18, sweep: -1400 }); },
  shuffle() { for (let i = 0; i < 10; i++) noise({ dur: 0.04, freq: 3000 + Math.random() * 1500, gain: 0.1, delay: i * 0.035 }); },
  bid() { tone({ freq: 520, dur: 0.09, gain: 0.07, type: 'triangle' }); },
  pass() { tone({ freq: 330, dur: 0.08, gain: 0.05, type: 'triangle' }); },
  contre() { tone({ freq: 392, dur: 0.12, gain: 0.1, type: 'square' }); tone({ freq: 523, dur: 0.18, gain: 0.08, type: 'square', delay: 0.1 }); },
  belote() { tone({ freq: 784, dur: 0.16, gain: 0.08 }); tone({ freq: 1046, dur: 0.24, gain: 0.08, delay: 0.12 }); },
  turn() { tone({ freq: 880, dur: 0.12, gain: 0.06 }); tone({ freq: 1320, dur: 0.16, gain: 0.04, delay: 0.08 }); },
  error() { tone({ freq: 200, dur: 0.12, gain: 0.08, type: 'sawtooth' }); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.3, gain: 0.09, delay: i * 0.12 })); },
  lose() { [440, 392, 349, 294].forEach((f, i) => tone({ freq: f, dur: 0.3, gain: 0.07, type: 'triangle', delay: i * 0.14 })); },
  made() { tone({ freq: 660, dur: 0.14, gain: 0.08 }); tone({ freq: 990, dur: 0.22, gain: 0.08, delay: 0.1 }); },
  fail() { tone({ freq: 300, dur: 0.25, gain: 0.08, type: 'triangle', to: 200 }); },
};
