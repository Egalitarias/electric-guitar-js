import {
  MAIN, SECONDARY, MINI, DEFAULT_CONFIG, PICKUPS,
  analyse, allCombos, buildCircuit, activeCoils, harmonics, evaluate, flatSource, cabs, REFERENCE_CONFIG,
} from './model.js';
import { NOTES, play } from './audio.js';
import { drawHarness } from './harness-view.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, text) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};

const state = loadState();

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem('blacklight-cfg'));
    if (s && typeof s === 'object') return { ...DEFAULT_CONFIG, ...s };
  } catch {}
  return { ...DEFAULT_CONFIG };
}
function saveState() {
  try { localStorage.setItem('blacklight-cfg', JSON.stringify(state)); } catch {}
}

// ---------- controls ----------

const SWITCHES = [
  { key: 'main', name: 'Main 3-way (4PDT)', opts: MAIN },
  { key: 'secondary', name: 'Secondary combination (4PDT)', opts: SECONDARY },
  { key: 'bridgeMini', name: 'Bridge mini switch', opts: MINI },
  { key: 'neckMini', name: 'Neck mini switch', opts: MINI },
];
const POTS = [
  { key: 'volume', name: 'Master volume' },
  { key: 'toneNeck', name: 'Neck tone' },
  { key: 'toneBridge', name: 'Bridge tone' },
];

function buildControls() {
  const sw = $('switches');
  for (const s of SWITCHES) {
    const g = document.createElement('div');
    g.className = 'group';
    g.innerHTML = `<div class="name">${s.name}</div>`;
    const seg = document.createElement('div');
    seg.className = 'seg';
    seg.dataset.key = s.key;
    for (const o of s.opts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = o.label;
      b.dataset.value = o.id;
      b.addEventListener('click', () => { state[s.key] = o.id; update(); });
      seg.append(b);
    }
    g.append(seg);
    sw.append(g);
  }
  const pots = $('pots');
  for (const p of POTS) {
    const row = document.createElement('label');
    row.className = 'pot';
    row.innerHTML = `<span>${p.name}</span><input type="range" min="0" max="10" step="0.5"><output></output>`;
    const input = row.querySelector('input');
    input.dataset.key = p.key;
    input.addEventListener('input', () => { state[p.key] = Number(input.value); update(); });
    pots.append(row);
  }
  for (const n of NOTES) $('note').append(new Option(n.label, n.id));
  $('note').value = state.note ?? 'A2';
  $('note').addEventListener('change', () => { state.note = $('note').value; update(); });
  $('hum').checked = !!state.hum;
  $('hum').addEventListener('change', () => { state.hum = $('hum').checked; saveState(); });
  $('mains').value = String(state.mains ?? 50);
  $('mains').addEventListener('change', () => { state.mains = Number($('mains').value); update(); });
  $('playBtn').addEventListener('click', () =>
    play(state, $('note').value, { hum: $('hum').checked, mains: Number($('mains').value) }));
}

function syncControls() {
  for (const seg of document.querySelectorAll('.seg')) {
    for (const b of seg.children) b.setAttribute('aria-pressed', String(state[seg.dataset.key] === b.dataset.value));
  }
  document.querySelector('.seg[data-key="secondary"]').classList.toggle('disabled', state.main !== 'combo');
  for (const input of document.querySelectorAll('.pot input')) {
    input.value = state[input.dataset.key];
    input.nextElementSibling.textContent = state[input.dataset.key];
  }
}

// ---------- pickup drawing ----------

function drawPickups() {
  const svg = $('pickups');
  svg.replaceChildren();
  const coils = activeCoils(buildCircuit(state));
  const sign = (p, c) => coils.find((x) => x.pickup === p && x.coil === c)?.sign ?? 0;

  // Neck at the top (towards the fretboard), bridge at the bottom. Screw coils face inward.
  const layout = [
    { pickup: 'neck', y: 20, rows: ['slug', 'screw'] },
    { pickup: 'bridge', y: 170, rows: ['screw', 'slug'] },
  ];
  for (const { pickup, y, rows } of layout) {
    svg.append(el('rect', { x: 60, y, width: 200, height: 110, rx: 8, fill: 'var(--ring)' }));
    svg.append(el('rect', { x: 72, y: y + 10, width: 176, height: 90, rx: 4, fill: 'var(--chrome)' }));
    svg.append(el('text', { x: 160, y: y - 5 + (pickup === 'bridge' ? 0 : 0), 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--muted)' }, PICKUPS[pickup].label.toUpperCase()));
    rows.forEach((coil, r) => {
      const cy = y + 32 + r * 46;
      const s = sign(pickup, coil);
      const fill = s > 0 ? 'var(--pos)' : s < 0 ? 'var(--neg)' : 'var(--off)';
      for (let i = 0; i < 6; i++) {
        const cx = 92 + i * 27;
        svg.append(el('circle', { cx, cy, r: 9, fill }));
        if (coil === 'screw') svg.append(el('line', { x1: cx - 5, y1: cy, x2: cx + 5, y2: cy, stroke: 'var(--panel)', 'stroke-width': 2 }));
      }
      const pole = PICKUPS[pickup].coils[coil].pole;
      svg.append(el('text', { x: 52, y: cy + 4, 'text-anchor': 'end', 'font-size': 11, fill: 'var(--text)' }, `${coil} ${pole}`));
      svg.append(el('text', { x: 268, y: cy + 4, 'font-size': 13, 'font-weight': 700, fill }, s > 0 ? '+' : s < 0 ? '−' : 'off'));
    });
  }
}

// ---------- status ----------

const fmtDb = (x) => (x < -60 ? '< −60 dB' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)} dB`);
const fmtHz = (f) => (f >= 1000 ? `${(f / 1000).toFixed(1)} kHz` : `${Math.round(f)} Hz`);
const noteF0 = () => NOTES.find((n) => n.id === $('note').value)?.freqs[0] ?? 110;

function drawStatus(a) {
  const rows = [
    ['Engaged', a.wiring],
    ['Phase', a.pickups.length < 2 ? '—' : a.outOfPhase ? '<span class="bad">Out of phase</span>' : 'In phase'],
    ['Hum', a.humCancelling ? `<span class="good">Cancelling</span> (${fmtDb(a.humDb)})` : `<span class="bad">Not cancelling</span> (${fmtDb(a.humDb)})`],
    ['Output', `${fmtDb(a.outputDb)} <span class="muted">vs. one bridge coil</span>`],
    ['Resonant peak', fmtHz(a.resonanceHz)],
  ];
  $('status').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  $('notes').innerHTML = a.notes.map((n) => `<li>${n}</li>`).join('');
}

// ---------- spectrum ----------

function drawSpectrum() {
  const svg = $('spectrum');
  svg.replaceChildren();
  const W = 720, H = 260, L = 44, R = 10, T = 10, B = 28;
  const fMin = 50, fMax = 12000, dbMin = -50, dbMax = 20;
  const x = (f) => L + ((Math.log10(f) - Math.log10(fMin)) / (Math.log10(fMax) - Math.log10(fMin))) * (W - L - R);
  const y = (d) => T + ((dbMax - Math.max(dbMin, Math.min(dbMax, d))) / (dbMax - dbMin)) * (H - T - B);

  for (let d = dbMin; d <= dbMax; d += 10) {
    svg.append(el('line', { x1: L, x2: W - R, y1: y(d), y2: y(d), stroke: 'var(--line)' }));
    svg.append(el('text', { x: L - 6, y: y(d) + 4, 'text-anchor': 'end', 'font-size': 10, fill: 'var(--muted)' }, d));
  }
  for (const f of [100, 200, 500, 1000, 2000, 5000, 10000]) {
    svg.append(el('line', { x1: x(f), x2: x(f), y1: T, y2: H - B, stroke: 'var(--line)' }));
    svg.append(el('text', { x: x(f), y: H - 10, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--muted)' }, f >= 1000 ? `${f / 1000}k` : f));
  }

  const f0 = noteF0();
  $('specNote').textContent = `(${NOTES.find((n) => n.id === $('note').value).label}, fundamental ${f0} Hz)`;
  const ref = harmonics(REFERENCE_CONFIG, f0);
  const refMax = Math.max(...ref.map((h) => cabs(h.c)));
  for (const h of harmonics(state, f0)) {
    const d = 20 * Math.log10(Math.max(cabs(h.c), 1e-9) / refMax);
    svg.append(el('line', { x1: x(h.f), x2: x(h.f), y1: y(dbMin), y2: y(d), stroke: 'var(--accent)', 'stroke-width': 3, 'stroke-linecap': 'round' }));
  }

  // Circuit response with every active coil driven equally and in phase: shows the load and resonance only.
  const base = cabs(evaluate(state, 100, flatSource)) || 1;
  const pts = [];
  for (let f = fMin; f <= fMax; f *= 1.03) {
    const d = 20 * Math.log10(Math.max(cabs(evaluate(state, f, flatSource)), 1e-9) / base);
    pts.push(`${x(f).toFixed(1)},${y(d).toFixed(1)}`);
  }
  svg.append(el('polyline', { points: pts.join(' '), fill: 'none', stroke: 'var(--muted)', 'stroke-width': 1.5 }));
}

// ---------- comparison table ----------

function drawTable() {
  const t = $('combos');
  const f0 = noteF0();
  const mains = Number($('mains').value);
  t.innerHTML = '<thead><tr><th>Main</th><th>Secondary</th><th>Engaged</th><th>Phase</th><th>Hum</th><th class="num">Output</th><th class="num">Peak</th></tr></thead>';
  const tb = document.createElement('tbody');
  for (const r of allCombos(state)) {
    const a = analyse(r.cfg, { f0, mains });
    const tr = document.createElement('tr');
    const sel = state.main === r.main.id && (r.main.id !== 'combo' || state.secondary === r.secondary.id);
    if (sel) tr.className = 'sel';
    tr.innerHTML = `<td>${r.main.label}</td><td>${r.secondary?.label ?? '—'}</td><td>${a.wiring}</td>
      <td>${a.pickups.length < 2 ? '—' : a.outOfPhase ? 'Out' : 'In'}</td>
      <td class="${a.humCancelling ? 'good' : 'bad'}">${a.humCancelling ? 'Cancels' : 'Hums'}</td>
      <td class="num">${fmtDb(a.outputDb)}</td><td class="num">${fmtHz(a.resonanceHz)}</td>`;
    tr.addEventListener('click', () => {
      state.main = r.main.id;
      if (r.secondary) state.secondary = r.secondary.id;
      update();
    });
    tb.append(tr);
  }
  t.append(tb);
}

// ---------- wiring diagram ----------

// Lays the circuit tree out as a left-to-right schematic: ground on the left, hot on the right.
// Each block knows its width, height, the y of its terminal wire (t) and how to draw itself.
const wire = (g, x1, y1, x2, y2, stroke = 'var(--text)') =>
  g.append(el('line', { x1, y1, x2, y2, stroke, 'stroke-width': 1.6, 'stroke-linecap': 'round' }));
const dot = (g, cx, cy) => g.append(el('circle', { cx, cy, r: 3, fill: 'var(--text)' }));
const label = (g, x, y, text, attrs = {}) =>
  g.append(el('text', { x, y, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--muted)', ...attrs }, text));

function coilBlock(node) {
  const w = 130, h = 62, t = 26;
  return {
    w, h, t,
    draw(g, x, y) {
      const ty = y + t;
      const col = node.sign > 0 ? 'var(--pos)' : 'var(--neg)';
      wire(g, x, ty, x + 30, ty);
      wire(g, x + 100, ty, x + w, ty);
      g.append(el('path', { d: `M${x + 30},${ty} ${'a8.75,8.75 0 0 1 17.5,0 '.repeat(4)}`, fill: 'none', stroke: col, 'stroke-width': 2.4 }));
      // Positive end: right (towards hot) when in phase, left when reversed.
      label(g, node.sign > 0 ? x + 106 : x + 24, ty - 8, '+', { 'font-size': 14, 'font-weight': 700, fill: col });
      const c = PICKUPS[node.pickup].coils[node.coil];
      label(g, x + w / 2, ty + 22, `${PICKUPS[node.pickup].label} ${node.coil} (${c.pole})`, { fill: 'var(--text)' });
      if (node.sign < 0) label(g, x + w / 2, ty + 35, 'reversed', { fill: col });
    },
  };
}

function toneBlock(which) {
  const w = 170, h = 62, t = 26;
  return {
    w, h, t,
    draw(g, x, y) {
      const ty = y + t;
      wire(g, x, ty, x + 20, ty);
      const zz = [0, 1, 2, 3, 4, 5].map((i) => `${x + 25 + i * 10},${ty + (i % 2 ? 7 : -7)}`).join(' ');
      g.append(el('polyline', { points: `${x + 20},${ty} ${zz} ${x + 80},${ty}`, fill: 'none', stroke: 'var(--text)', 'stroke-width': 1.6 }));
      wire(g, x + 80, ty, x + 112, ty);
      wire(g, x + 112, ty - 11, x + 112, ty + 11);
      wire(g, x + 120, ty - 11, x + 120, ty + 11);
      wire(g, x + 120, ty, x + w, ty);
      const pos = which === 'neck' ? state.toneNeck : state.toneBridge;
      const cap = which === 'neck' ? '15 nF' : '22 nF';
      label(g, x + 50, ty + 24, `${which === 'neck' ? 'Neck' : 'Bridge'} tone`, { fill: 'var(--text)' });
      label(g, x + 50, ty + 37, `500k at ${pos}`);
      label(g, x + 116, ty + 24, cap);
    },
  };
}

function wiringLayout(node) {
  switch (node.type) {
    case 'coil':
      return coilBlock(node);
    case 'tone':
      return parallelBlock(wiringLayout(node.child), toneBlock(node.which));
    case 'series': {
      const block = seriesBlock(wiringLayout(node.a), wiringLayout(node.b));
      return isPickup(node) ? boxBlock(block, `${PICKUPS[node.a.pickup].label} humbucker (series)`) : block;
    }
    case 'parallel': {
      const block = parallelBlock(wiringLayout(node.a), wiringLayout(node.b));
      return isPickup(node) ? boxBlock(block, `${PICKUPS[node.a.pickup].label} humbucker (parallel)`) : block;
    }
  }
  throw new Error('bad node ' + node.type);
}

const isPickup = (n) => n.a.type === 'coil' && n.b.type === 'coil' && n.a.pickup === n.b.pickup;

function seriesBlock(a, b) {
  const t = Math.max(a.t, b.t);
  return {
    w: a.w + b.w,
    h: t + Math.max(a.h - a.t, b.h - b.t),
    t,
    draw(g, x, y) {
      a.draw(g, x, y + t - a.t);
      b.draw(g, x + a.w, y + t - b.t);
    },
  };
}

function parallelBlock(a, b) {
  const P = 18, GAP = 12;
  const w = Math.max(a.w, b.w) + 2 * P;
  return {
    w,
    h: a.h + GAP + b.h,
    t: a.t,
    draw(g, x, y) {
      const yb = y + a.h + GAP;
      a.draw(g, x + P, y);
      b.draw(g, x + P, yb);
      const y1 = y + a.t, y2 = yb + b.t;
      wire(g, x, y1, x, y2);
      wire(g, x + w, y1, x + w, y2);
      wire(g, x, y1, x + P, y1);
      wire(g, x + P + a.w, y1, x + w, y1);
      wire(g, x, y2, x + P, y2);
      wire(g, x + P + b.w, y2, x + w, y2);
      dot(g, x, y1);
      dot(g, x + w, y1);
    },
  };
}

function boxBlock(inner, text) {
  const P = 8, TOP = 20;
  return {
    w: inner.w + 2 * P,
    h: inner.h + TOP + P,
    t: inner.t + TOP,
    draw(g, x, y) {
      g.append(el('rect', {
        x: x + 3, y: y + 4, width: inner.w + 2 * P - 6, height: inner.h + TOP + P - 6, rx: 6,
        fill: 'none', stroke: 'var(--muted)', 'stroke-dasharray': '4 3',
      }));
      label(g, x + 10, y + 17, text, { 'text-anchor': 'start', 'font-weight': 600 });
      const ty = y + TOP + inner.t;
      wire(g, x, ty, x + P, ty);
      wire(g, x + P + inner.w, ty, x + inner.w + 2 * P, ty);
      inner.draw(g, x + P, y + TOP);
    },
  };
}

function drawWiring() {
  const svg = $('wiring');
  svg.replaceChildren();
  const root = buildCircuit(state);
  const net = wiringLayout(root);

  const M = 16, GND = 40, VOL = 140, JACK = 90;
  const W = M + GND + net.w + VOL + JACK + M;
  const H = M + Math.max(net.h, net.t + 50) + M;
  const ty = M + net.t;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W);

  // Ground on the left.
  let x = M + 10;
  wire(svg, x, ty, M + GND, ty);
  wire(svg, x, ty, x, ty + 18);
  for (const [dx, dy] of [[12, 18], [8, 23], [4, 28]]) wire(svg, x - dx, ty + dy, x + dx, ty + dy);
  label(svg, x, ty + 42, 'GND');

  net.draw(svg, M + GND, M);

  // Master volume, drawn as a pot: wiper to the jack, track end to ground.
  x = M + GND + net.w;
  wire(svg, x, ty, x + 30, ty);
  const zz = [0, 1, 2, 3, 4, 5].map((i) => `${x + 35 + i * 10},${ty + (i % 2 ? 7 : -7)}`).join(' ');
  svg.append(el('polyline', { points: `${x + 30},${ty} ${zz} ${x + 90},${ty}`, fill: 'none', stroke: 'var(--text)', 'stroke-width': 1.6 }));
  const wx = x + 30 + (state.volume / 10) * 60;
  wire(svg, wx, ty - 20, wx, ty - 9);
  svg.append(el('path', { d: `M${wx - 4},${ty - 14} L${wx},${ty - 8} L${wx + 4},${ty - 14}`, fill: 'none', stroke: 'var(--text)', 'stroke-width': 1.6 }));
  wire(svg, wx, ty - 20, x + VOL + 10, ty - 20);
  wire(svg, x + 90, ty, x + 112, ty);
  wire(svg, x + 112, ty, x + 112, ty + 22);
  for (const [dx, dy] of [[9, 22], [6, 26], [3, 30]]) wire(svg, x + 112 - dx, ty + dy, x + 112 + dx, ty + dy);
  label(svg, x + 55, ty + 24, 'Master volume', { fill: 'var(--text)' });
  label(svg, x + 55, ty + 37, `500k at ${state.volume}`);

  // Output jack.
  x += VOL + 10;
  svg.append(el('circle', { cx: x + 14, cy: ty - 20, r: 10, fill: 'none', stroke: 'var(--text)', 'stroke-width': 1.6 }));
  svg.append(el('circle', { cx: x + 14, cy: ty - 20, r: 3, fill: 'var(--text)' }));
  label(svg, x + 14, ty + 4, 'Output', { fill: 'var(--text)' });
  label(svg, x + 14, ty + 17, 'jack');

  const on = new Set(activeCoils(root).map((c) => `${c.pickup}:${c.coil}`));
  const off = [];
  for (const [p, def] of Object.entries(PICKUPS)) {
    for (const c of Object.keys(def.coils)) if (!on.has(`${p}:${c}`)) off.push(`${def.label.toLowerCase()} ${c}`);
  }
  const main = MAIN.find((m) => m.id === state.main).label;
  const sec = state.main === 'combo' ? ` + ${SECONDARY.find((s) => s.id === state.secondary).label.toLowerCase()}` : '';
  $('wiringNote').textContent = `${main}${sec}${off.length ? ` · not connected: ${off.join(', ')}` : ''}`;
}

// ---------- main loop ----------

function update() {
  syncControls();
  drawPickups();
  drawStatus(analyse(state, { f0: noteF0(), mains: Number($('mains').value) }));
  drawSpectrum();
  drawTable();
  drawWiring();
  drawHarness($('harness'), state, (key, value) => { state[key] = value; update(); });
  saveState();
}

buildControls();
update();
