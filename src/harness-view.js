// Draws the lug-level switch wiring from harness.js, coloured by what each wire carries.
import { WIRES, CAPS, SWITCH_POSITIONS, resolveHarness } from './harness.js';
import { MAIN, SECONDARY, MINI } from './model.js';

const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, text) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};

const LUG_X = [480, 550, 620, 690];
const ROWS = { M: { T: 70, M: 130, B: 190 }, S: { T: 410, M: 470, B: 530 } };

const POS = {
  'VOL.1': [220, 120], 'VOL.2': [250, 120], 'VOL.3': [280, 120],
  'JACK.tip': [110, 95], 'JACK.sleeve': [110, 135],
  'TN.1': [180, 290], 'TN.2': [210, 290], 'TN.3': [240, 290], X: [330, 262],
  'TB.1': [870, 300], 'TB.2': [900, 300], 'TB.3': [930, 300],
  'NK+': [200, 590], 'NK-': [200, 625], 'BR+': [830, 590], 'BR-': [830, 625],
  'GND:vol': [310, 150], 'GND:jack': [110, 172], 'GND:main': [750, 225], 'GND:sec': [450, 440],
  'GND:tb': [965, 300], 'GND:br': [800, 655],
};
for (const sw of ['M', 'S']) {
  for (const [row, y] of Object.entries(ROWS[sw])) LUG_X.forEach((x, i) => (POS[`${sw}.${row}${i + 1}`] = [x, y]));
}

const ROLE_COLOR = { out: 'var(--accent)', gnd: 'var(--muted)', live: 'var(--pos)', idle: 'var(--off)' };

function roleOf(h, t) {
  const n = h.net(t);
  if (n === h.OUT || n === h.net('VOL.2')) return 'out';
  if (n === h.GND) return 'gnd';
  return h.live.has(n) ? 'live' : 'idle';
}

function ground(g, [x, y]) {
  for (const [dx, dy] of [[11, 0], [7, 5], [3, 10]]) {
    g.append(el('line', { x1: x - dx, y1: y + dy, x2: x + dx, y2: y + dy, stroke: 'var(--muted)', 'stroke-width': 1.6 }));
  }
}

function text(g, x, y, s, attrs = {}) {
  g.append(el('text', { x, y, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--muted)', ...attrs }, s));
}

function pot(g, h, prefix, cx, cy, name, setting) {
  g.append(el('circle', { cx, cy, r: 32, fill: 'var(--chrome)', stroke: 'var(--line)' }));
  for (let i = 1; i <= 3; i++) {
    const [x, y] = POS[`${prefix}.${i}`];
    g.append(el('line', { x1: x, y1: y, x2: x, y2: cy + (y < cy ? -26 : 26), stroke: 'var(--muted)', 'stroke-width': 4 }));
  }
  text(g, cx, cy - 2, name, { fill: 'var(--text)', 'font-size': 11 });
  text(g, cx, cy + 12, `500k at ${setting}`, { 'font-size': 10 });
}

function lug(g, h, t, r = 6) {
  const [x, y] = POS[t];
  g.append(el('circle', { cx: x, cy: y, r, fill: 'var(--panel)', stroke: ROLE_COLOR[roleOf(h, t)], 'stroke-width': 2.5 }));
}

function switchBody(g, sw, title, value, onClick) {
  const rows = ROWS[sw];
  const box = el('g', { class: 'hswitch', tabindex: 0, role: 'button', 'aria-label': `${title}: ${value}. Click to change.` });
  box.addEventListener('click', onClick);
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } });
  box.append(el('rect', { x: 452, y: rows.T - 28, width: 266, height: rows.B - rows.T + 56, rx: 8, fill: 'var(--chrome)', stroke: 'var(--line)' }));
  g.append(box);
}

// A label on a solid tag, drawn last so that wires pass behind it. Clicking it changes the switch.
function switchLabel(g, sw, title, value, onClick) {
  const y = ROWS[sw].M;
  const tag = el('g', { class: 'hswitch' });
  tag.addEventListener('click', onClick);
  const rect = el('rect', { x: 752, y: y - 24, height: 40, rx: 6, fill: 'var(--panel)', stroke: 'var(--line)' });
  tag.append(rect);
  const t1 = el('text', { x: 762, y: y - 8, 'font-size': 12, fill: 'var(--text)', 'font-weight': 600 }, title);
  const t2 = el('text', { x: 762, y: y + 9, 'font-size': 12, fill: 'var(--accent)' }, `${value} ▸`);
  tag.append(t1, t2);
  g.append(tag);
  rect.setAttribute('width', Math.max(t1.getComputedTextLength(), t2.getComputedTextLength()) + 20);
}

function switchContacts(g, h, sw) {
  for (const [a, b] of h.contacts.filter(([a]) => a.startsWith(sw + '.'))) {
    const [x1, y1] = POS[a], [x2, y2] = POS[b];
    g.append(el('line', { x1, y1, x2, y2, stroke: ROLE_COLOR[roleOf(h, a)], 'stroke-width': 8, 'stroke-linecap': 'round', opacity: 0.5, 'pointer-events': 'none' }));
  }
}

function pickup(g, h, which, x, y, mini) {
  const sign = h.engaged[which];
  const col = sign > 0 ? 'var(--pos)' : sign < 0 ? 'var(--neg)' : 'var(--off)';
  g.append(el('rect', { x, y, width: 150, height: 72, rx: 8, fill: 'var(--ring)', stroke: col, 'stroke-width': 3 }));
  const name = which === 'neck' ? 'Neck' : 'Bridge';
  text(g, x + 75, y + 24, `${name} humbucker`, { fill: '#fff', 'font-weight': 600 });
  text(g, x + 75, y + 41, `mini: ${MINI.find((m) => m.id === mini).label}`, { fill: '#c9c7c2', 'font-size': 11 });
  text(g, x + 75, y + 58, sign > 0 ? 'in phase' : sign < 0 ? 'reversed' : 'not in circuit', { fill: col, 'font-size': 11 });
  const tx = which === 'neck' ? x + 150 : x;
  for (const [t, lbl] of which === 'neck' ? [['NK+', '+ black'], ['NK-', '− green']] : [['BR+', '+ black'], ['BR-', '− green']]) {
    const [px, py] = POS[t];
    g.append(el('line', { x1: tx, y1: py, x2: px, y2: py, stroke: ROLE_COLOR[roleOf(h, t)], 'stroke-width': 3 }));
    text(g, which === 'neck' ? px + 12 : px - 12, py - 6, lbl, { 'text-anchor': which === 'neck' ? 'start' : 'end', 'font-size': 10 });
  }
}

function cap(g, h, c) {
  // Caps are drawn on a short dog-leg: up from the pot wiper, then across.
  const [x1, y1] = POS[c.a], [x2, y2] = POS[c.b];
  const ym = Math.min(y1, y2) - 28;
  const mx = (x1 + x2) / 2;
  const colA = ROLE_COLOR[roleOf(h, c.a)], colB = ROLE_COLOR[roleOf(h, c.b)];
  g.append(el('polyline', { points: `${x1},${y1} ${x1},${ym} ${mx - 5},${ym}`, fill: 'none', stroke: colA, 'stroke-width': 3, 'stroke-linejoin': 'round' }));
  g.append(el('polyline', { points: `${mx + 5},${ym} ${x2},${ym} ${x2},${y2}`, fill: 'none', stroke: colB, 'stroke-width': 3, 'stroke-linejoin': 'round' }));
  for (const dx of [-5, 5]) g.append(el('line', { x1: mx + dx, y1: ym - 12, x2: mx + dx, y2: ym + 12, stroke: 'var(--text)', 'stroke-width': 2.5 }));
  text(g, mx, c.labelBelow ? ym + 26 : ym - 16, c.label, { 'font-size': 10 });
}

export function drawHarness(svg, state, onChange) {
  svg.replaceChildren();
  svg.setAttribute('viewBox', '0 0 1000 690');
  const h = resolveHarness(state);
  const g = svg;
  const cycle = (key, list) => () => {
    const i = list.indexOf(state[key]);
    onChange(key, list[(i + 1) % list.length]);
  };
  switchBody(g, 'M', 'Main 3-way', MAIN.find((m) => m.id === state.main).label, cycle('main', SWITCH_POSITIONS.M));
  switchBody(g, 'S', 'Secondary', SECONDARY.find((s) => s.id === state.secondary).label, cycle('secondary', SWITCH_POSITIONS.S));

  // Wires next, so lugs and components draw over their ends.
  for (const w of WIRES) {
    const pts = [POS[w.a], ...(w.via ?? []), POS[w.b]].map(([x, y]) => `${x},${y}`).join(' ');
    g.append(el('polyline', { points: pts, fill: 'none', stroke: ROLE_COLOR[roleOf(h, w.a)], 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'pointer-events': 'none' }));
  }
  for (const c of CAPS) cap(g, h, c);
  for (const t of Object.keys(POS).filter((t) => t.startsWith('GND:'))) ground(g, POS[t]);

  // Jack and volume
  g.append(el('circle', { cx: 70, cy: 115, r: 30, fill: 'var(--chrome)', stroke: 'var(--line)' }));
  g.append(el('circle', { cx: 70, cy: 115, r: 9, fill: 'var(--ring)' }));
  text(g, 70, 165, 'Output jack', { fill: 'var(--text)' });
  text(g, 132, 88, 'tip', { 'font-size': 10 });
  text(g, 136, 132, 'sleeve', { 'font-size': 10 });
  pot(g, h, 'VOL', 250, 60, 'Master volume', state.volume);
  pot(g, h, 'TN', 210, 345, 'Neck tone', state.toneNeck);
  pot(g, h, 'TB', 900, 355, 'Bridge tone', state.toneBridge);

  switchContacts(g, h, 'M');
  switchContacts(g, h, 'S');
  for (const t of Object.keys(POS)) if (!t.startsWith('GND')) lug(g, h, t, t === 'X' ? 5 : 6);
  g.append(el('circle', { cx: POS.X[0], cy: POS.X[1], r: 5, fill: ROLE_COLOR[roleOf(h, 'X')] }));

  pickup(g, h, 'neck', 40, 572, state.neckMini);
  pickup(g, h, 'bridge', 840, 572, state.bridgeMini);
  switchLabel(g, 'M', 'Main 3-way', MAIN.find((m) => m.id === state.main).label, cycle('main', SWITCH_POSITIONS.M));
  switchLabel(g, 'S', 'Secondary', SECONDARY.find((s) => s.id === state.secondary).label, cycle('secondary', SWITCH_POSITIONS.S));
  ground(g, [215, 665]);
  g.append(el('line', { x1: 150, y1: 644, x2: 215, y2: 665, stroke: 'var(--muted)', 'stroke-width': 1.6, 'stroke-dasharray': '3 3' }));
  text(g, 270, 682, 'neck shield: own wire to ground', { 'font-size': 10 });

  return h;
}
