// Additive synthesis of a plucked string, shaped by the circuit model.
import { harmonics, evaluate, humSource, cabs, carg, REFERENCE_CONFIG } from './model.js';

export const NOTES = [
  { id: 'E2', label: 'Low E (E2)', freqs: [82.41] },
  { id: 'A2', label: 'A (A2)', freqs: [110.0] },
  { id: 'D3', label: 'D (D3)', freqs: [146.83] },
  { id: 'G3', label: 'G (G3)', freqs: [196.0] },
  { id: 'B3', label: 'B (B3)', freqs: [246.94] },
  { id: 'E4', label: 'High E (E4)', freqs: [329.63] },
  { id: 'Echord', label: 'E major chord', freqs: [82.41, 123.47, 164.81, 207.65, 246.94, 329.63] },
];

const SR = 44100;
const DUR = 2.6;
const STRUM_S = 0.03;

function render(cfg, note, { hum = false, mains = 50 } = {}) {
  const len = Math.floor(SR * DUR);
  const buf = new Float32Array(len);
  note.freqs.forEach((f0, i) => {
    const start = Math.floor(i * STRUM_S * SR);
    for (const h of harmonics(cfg, f0)) {
      const amp = cabs(h.c);
      if (amp < 1e-7) continue;
      const ph = carg(h.c);
      const w = (2 * Math.PI * h.f) / SR;
      const tau = 2.2 / (1 + 0.12 * h.n) * (110 / (f0 + 30));
      const k = Math.exp(-1 / (tau * SR));
      let env = amp;
      for (let t = start; t < len; t++) {
        const local = t - start;
        const attack = local < 90 ? local / 90 : 1;
        buf[t] += env * attack * Math.sin(w * local + ph);
        env *= k;
        if (env < 1e-7) break;
      }
    }
  });
  if (hum) {
    for (const [mult, weight] of [[1, 1], [3, 0.5], [5, 0.25]]) {
      const c = evaluate(cfg, mains * mult, humSource);
      const a = cabs(c) * weight * HUM_GAIN;
      const w = (2 * Math.PI * mains * mult) / SR;
      for (let t = 0; t < len; t++) buf[t] += a * Math.sin(w * t + carg(c));
    }
  }
  return buf;
}

// The hum is scaled so a single coil hums at a clearly audible level next to a note.
const HUM_GAIN = 0.06;

const refPeak = new Map();
function referencePeak(note) {
  if (!refPeak.has(note.id)) {
    const b = render(REFERENCE_CONFIG, note);
    let p = 0;
    for (const x of b) p = Math.max(p, Math.abs(x));
    refPeak.set(note.id, p);
  }
  return refPeak.get(note.id);
}

let ctx = null;
let current = null;

export function play(cfg, noteId, opts) {
  const note = NOTES.find((n) => n.id === noteId) ?? NOTES[0];
  ctx ??= new AudioContext({ sampleRate: SR });
  const raw = render(cfg, note, opts);
  // Scale against the reference (one bridge coil) so switching positions changes the volume as it would at the amp.
  const g = 0.18 / referencePeak(note);
  const ab = ctx.createBuffer(1, raw.length, SR);
  const data = ab.getChannelData(0);
  const fade = Math.floor(SR * 0.05);
  for (let i = 0; i < raw.length; i++) {
    let x = Math.tanh(raw[i] * g);
    if (i > raw.length - fade) x *= (raw.length - i) / fade;
    data[i] = x;
  }
  current?.stop();
  current = ctx.createBufferSource();
  current.buffer = ab;
  current.connect(ctx.destination);
  current.start();
}
