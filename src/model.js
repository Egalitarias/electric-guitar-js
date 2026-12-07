// Circuit model for the Blacklight ("Tardis") wiring.
// Pure functions only, so it runs in the browser and under `node --test`.
//
// Every pickup coil is a Thevenin source (EMF in series with R + jωL). The
// switches build a series/parallel network of those coils, the tone controls
// shunt it to ground, and the master volume plus cable plus amp load it.
// Evaluating that network at a frequency gives the complex output, which
// drives the status, spectrum and audio.

// ---------- physical data ----------

export const SCALE_MM = 628; // 24.75" scale (assumed)
export const PICK_MM = 110; // where the string is plucked, from the bridge (assumed)

// Magnet polarity comes from the Warman Retro Rocker spec in the 2025 wiring doc.
// The screw coils face inward, so the bridge screw coil sits on the neck side
// of the bridge pickup and the neck screw coil on the bridge side of the neck pickup.
// The distances (mm from the bridge saddle) are estimates.
export const PICKUPS = {
  bridge: {
    label: 'Bridge',
    coils: {
      screw: { pole: 'N', mm: 54 },
      slug: { pole: 'S', mm: 36 },
    },
  },
  neck: {
    label: 'Neck',
    coils: {
      screw: { pole: 'N', mm: 151 },
      slug: { pole: 'S', mm: 169 },
    },
  },
};

// Coil electrics. Warman does not publish them, so these are typical
// vintage-output humbucker values per coil.
export const COIL = { R: 4100, L: 2.3 };

export const POT_OHMS = 500e3; // A500 linear, as in the doc
export const TONE_CAP = { neck: 15e-9, bridge: 22e-9 }; // neck "153" = 15 nF; bridge cap value not stated (assumed 22 nF)
export const CABLE_F = 600e-12;
export const AMP_OHMS = 1e6;

// ---------- switch definitions ----------

export const MAIN = [
  { id: 'bridge', label: 'Bridge' },
  { id: 'combo', label: 'Combination' },
  { id: 'neck', label: 'Neck' },
];
export const SECONDARY = [
  { id: 'parallel', label: 'Parallel in phase' },
  { id: 'series', label: 'Series in phase' },
  { id: 'seriesOut', label: 'Series out of phase' },
];
export const MINI = [
  { id: 'series', label: 'Series' },
  { id: 'parallel', label: 'Parallel' },
  { id: 'split', label: 'Split (screw)' },
];

export const DEFAULT_CONFIG = {
  main: 'combo',
  secondary: 'series',
  bridgeMini: 'series',
  neckMini: 'series',
  volume: 10,
  toneNeck: 10,
  toneBridge: 10,
};

// ---------- complex arithmetic ----------

const C = (re, im = 0) => ({ re, im });
const add = (a, b) => C(a.re + b.re, a.im + b.im);
const mul = (a, b) => C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a, b) => {
  const d = b.re * b.re + b.im * b.im;
  return C((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const scale = (a, k) => C(a.re * k, a.im * k);
export const cabs = (a) => Math.hypot(a.re, a.im);
export const carg = (a) => Math.atan2(a.im, a.re);

// ---------- circuit tree ----------

function pickupTree(pickup, mode, sign) {
  const coil = (name) => ({ type: 'coil', pickup, coil: name, sign });
  if (mode === 'split') return coil('screw');
  return { type: mode, a: coil('screw'), b: coil('slug') };
}

function toneNode(which, child) {
  return { type: 'tone', which, child };
}

/** Build the switch network for a config. Returns the root node, before the volume and load. */
export function buildCircuit(cfg) {
  const neckSign = cfg.secondary === 'seriesOut' ? -1 : 1;
  const bridge = pickupTree('bridge', cfg.bridgeMini, 1);
  // MAIN.ON3:SECONDARY.ON3 reverses the neck on its own as well (see the doc's analysis).
  const neck = pickupTree('neck', cfg.neckMini, neckSign);

  if (cfg.main === 'bridge') return toneNode('bridge', bridge);
  if (cfg.main === 'neck') return toneNode('neck', neck);

  if (cfg.secondary === 'parallel') {
    // In parallel both tone networks hang across the combined output.
    return toneNode('neck', toneNode('bridge', { type: 'parallel', a: bridge, b: neck }));
  }
  // In series each tone network sits across its own pickup.
  return { type: 'series', a: toneNode('bridge', bridge), b: toneNode('neck', neck) };
}

/** List every coil that is active, with its signal polarity. */
export function activeCoils(node, out = []) {
  if (node.type === 'coil') out.push(node);
  else if (node.type === 'tone') activeCoils(node.child, out);
  else {
    activeCoils(node.a, out);
    activeCoils(node.b, out);
  }
  return out;
}

function tonesAffecting(node, pickup, acc = new Set()) {
  // Tone controls that sit above any coil of `pickup` in the tree.
  if (node.type === 'coil') return node.pickup === pickup;
  if (node.type === 'tone') {
    const hit = tonesAffecting(node.child, pickup, acc);
    if (hit) acc.add(node.which);
    return hit;
  }
  const a = tonesAffecting(node.a, pickup, acc);
  const b = tonesAffecting(node.b, pickup, acc);
  return a || b;
}

export function toneMap(cfg) {
  const root = buildCircuit(cfg);
  const res = {};
  for (const p of ['bridge', 'neck']) {
    const acc = new Set();
    if (tonesAffecting(root, p, acc)) res[p] = [...acc];
  }
  return res;
}

// ---------- network evaluation ----------

/**
 * Evaluate the network at frequency f (Hz).
 * src(coilNode, coilData) returns the coil's real EMF, polarity not included.
 * Returns the complex voltage at the output jack.
 */
export function evaluate(cfg, f, src) {
  const w = 2 * Math.PI * f;
  const root = buildCircuit(cfg);

  const th = (node) => {
    switch (node.type) {
      case 'coil': {
        const data = PICKUPS[node.pickup].coils[node.coil];
        return { v: C(node.sign * src(node, data)), z: C(COIL.R, w * COIL.L) };
      }
      case 'series': {
        const a = th(node.a), b = th(node.b);
        return { v: add(a.v, b.v), z: add(a.z, b.z) };
      }
      case 'parallel': {
        const a = th(node.a), b = th(node.b);
        const zs = add(a.z, b.z);
        return { v: div(add(mul(a.v, b.z), mul(b.v, a.z)), zs), z: div(mul(a.z, b.z), zs) };
      }
      case 'tone': {
        const s = th(node.child);
        const pos = node.which === 'neck' ? cfg.toneNeck : cfg.toneBridge;
        const zt = add(C((pos / 10) * POT_OHMS), div(C(1), C(0, w * TONE_CAP[node.which])));
        const zs = add(s.z, zt);
        return { v: div(mul(s.v, zt), zs), z: div(mul(s.z, zt), zs) };
      }
    }
    throw new Error('bad node ' + node.type);
  };

  const s = th(root);
  // Master volume (linear): R1 in series, R2 to ground, in parallel with the cable and amp.
  const v = Math.min(10, Math.max(0, cfg.volume)) / 10;
  const r1 = C((1 - v) * POT_OHMS);
  const yLoad = add(add(C(1 / Math.max(v * POT_OHMS, 1e-9)), C(1 / AMP_OHMS)), C(0, w * CABLE_F));
  const zb = div(C(1), yLoad);
  return div(mul(s.v, zb), add(add(s.z, r1), zb));
}

// ---------- sources ----------

const poleSign = (data) => (data.pole === 'N' ? 1 : -1);

/** The EMF a coil picks up from string harmonic n, without polarity. */
export const stringSource = (n) => (_node, data) => Math.sin((n * Math.PI * data.mm) / SCALE_MM);

/**
 * Hum source. A coil's signal ∝ magnet × winding, but its hum ∝ winding only.
 * Its hum polarity is therefore (signal polarity) × (magnet), and the network
 * already applies the signal polarity, so the source here is just the magnet sign.
 */
export const humSource = (_node, data) => poleSign(data);

/** Every coil driven equally: this shows the load and tone response. */
export const flatSource = () => 1;

// ---------- derived measurements ----------

const db = (x) => 20 * Math.log10(Math.max(x, 1e-12));

export const REFERENCE_CONFIG = {
  ...DEFAULT_CONFIG,
  main: 'bridge',
  bridgeMini: 'split',
  volume: 10,
  toneBridge: 10,
  toneNeck: 10,
};

/** Harmonic amplitudes (complex) of a plucked note at f0 as heard at the jack. */
export function harmonics(cfg, f0, maxHz = 12000) {
  const out = [];
  const p = PICK_MM / SCALE_MM;
  for (let n = 1; n * f0 <= maxHz; n++) {
    // Pluck excitation: mode displacement ∝ sin(nπp)/n². The coil sees velocity (×n).
    const excite = Math.sin(n * Math.PI * p) / n;
    const h = evaluate(cfg, n * f0, stringSource(n));
    out.push({ n, f: n * f0, c: scale(h, excite) });
  }
  return out;
}

function rms(hs) {
  return Math.sqrt(hs.reduce((s, h) => s + cabs(h.c) ** 2, 0) / 2);
}

export function humLevel(cfg, mains = 50) {
  // Mains hum is mostly the fundamental plus odd harmonics.
  let s = 0;
  for (const [k, w] of [[1, 1], [3, 0.5], [5, 0.25]]) s += (w * cabs(evaluate(cfg, k * mains, humSource))) ** 2;
  return Math.sqrt(s);
}

export function resonance(cfg) {
  let best = { f: 0, m: -1 };
  for (let f = 500; f <= 15000; f *= 1.01) {
    const m = cabs(evaluate(cfg, f, flatSource));
    if (m > best.m) best = { f, m };
  }
  return best.f;
}

/** Summarise a config: what is engaged, how it is wired, and its levels relative to a single bridge coil. */
export function analyse(cfg, { f0 = 110, mains = 50 } = {}) {
  const root = buildCircuit(cfg);
  const coils = activeCoils(root);
  const pickups = [...new Set(coils.map((c) => c.pickup))];
  const refOut = rms(harmonics({ ...REFERENCE_CONFIG }, f0));
  const refHum = humLevel({ ...REFERENCE_CONFIG }, mains);
  const out = rms(harmonics(cfg, f0));
  const hum = humLevel(cfg, mains);

  const outputDb = db(out / refOut);
  const humDb = db(hum / refHum);
  const outOfPhase = coils.some((c) => c.sign < 0) && coils.some((c) => c.sign > 0);

  let wiring;
  if (pickups.length === 1) wiring = `${PICKUPS[pickups[0]].label} only`;
  else wiring = cfg.secondary === 'parallel' ? 'Bridge + Neck in parallel' : 'Bridge + Neck in series';

  const modeText = (p) => {
    const m = p === 'bridge' ? cfg.bridgeMini : cfg.neckMini;
    return m === 'split' ? 'split to screw coil' : `humbucker (${m})`;
  };

  const tones = toneMap(cfg);
  const notes = pickups.map((p) => `${PICKUPS[p].label}: ${modeText(p)}; tone controls: ${tones[p].map((t) => (t === 'neck' ? 'Neck tone' : 'Bridge tone')).join(' + ')}`);
  if (outOfPhase) notes.push('Neck is reversed relative to bridge: lows cancel, giving a thin, nasal tone.');
  if (cfg.main === 'neck' && cfg.secondary === 'seriesOut') notes.push('Neck polarity is reversed, but on its own that is inaudible.');

  return {
    coils,
    pickups,
    wiring,
    outOfPhase,
    outputDb,
    humDb,
    humCancelling: humDb < -20,
    resonanceHz: resonance(cfg),
    notes,
  };
}

export function allCombos(cfg) {
  const rows = [];
  for (const m of MAIN) {
    const secs = m.id === 'combo' ? SECONDARY : [SECONDARY[0]];
    for (const s of secs) {
      const c = { ...cfg, main: m.id, secondary: m.id === 'combo' ? s.id : cfg.secondary };
      rows.push({ main: m, secondary: m.id === 'combo' ? s : null, cfg: c });
    }
  }
  return rows;
}
