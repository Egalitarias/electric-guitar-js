// Lug-level wiring of the main and secondary 4PDT on/on/on switches, transcribed from the
// "Principal wiring" drawing in 2025_05_blacklight_aka_tardis_3. After its mini switch each
// humbucker is a two-wire pickup: black = hot (+), green = minus (−).
//
// Lugs are named <switch>.<row><pole>: switch M (main) or S (secondary), rows T/M/B as drawn,
// poles 1–4 left to right. Each pole's common is its middle lug. Per the doc's switching chart:
// position 1 joins M–T on every pole, position 3 joins M–B, and position 2 joins M–B on
// poles 1 and 3 and M–T on poles 2 and 4.
//
// Every terminal named GND or GND:<where> is the common ground. `via` points are drawing
// hints only; they do not affect connectivity.

export const SWITCH_POSITIONS = {
  M: ['bridge', 'combo', 'neck'],
  S: ['parallel', 'series', 'seriesOut'],
};

export function throwOf(posIndex, pole) {
  if (posIndex === 0) return 'T';
  if (posIndex === 2) return 'B';
  return pole % 2 ? 'B' : 'T';
}

export const WIRES = [
  // Main switch
  { a: 'M.T1', b: 'M.T3', via: [[550, 42]] },
  { a: 'M.T2', b: 'S.T3', via: [[585, 100], [585, 300], [600, 385]] },
  { a: 'M.T4', b: 'S.M1', via: [[700, 22], [420, 22], [420, 450]] },
  { a: 'M.M1', b: 'M.M2' },
  { a: 'M.M1', b: 'VOL.1', via: [[445, 160], [210, 165]] },
  { a: 'M.M3', b: 'BR+', via: [[655, 160], [790, 330], [800, 560]] },
  { a: 'M.M4', b: 'X', via: [[725, 160], [725, 245], [420, 280], [360, 262]] },
  { a: 'M.B1', b: 'TN.1', via: [[450, 215], [180, 215]] },
  { a: 'M.B3', b: 'S.M3', via: [[650, 220], [655, 380], [655, 440]] },
  { a: 'M.B4', b: 'GND:main', via: [[750, 190]] },
  // Volume, jack and neck tone
  { a: 'VOL.2', b: 'JACK.tip', via: [[250, 150], [140, 150], [140, 95]] },
  { a: 'VOL.3', b: 'GND:vol', via: [[310, 120]] },
  { a: 'JACK.sleeve', b: 'GND:jack' },
  { a: 'X', b: 'S.M4', via: [[380, 262], [560, 365], [745, 365], [745, 470]] },
  { a: 'TN.1', b: 'S.M2', via: [[140, 290], [140, 420], [400, 500], [515, 500]] },
  // Secondary switch
  { a: 'S.T1', b: 'GND:sec', via: [[450, 410]] },
  { a: 'S.T2', b: 'S.B4', via: [[585, 440], [585, 500], [655, 500]] },
  { a: 'S.T4', b: 'S.B2', via: [[725, 440], [725, 565], [550, 565]] },
  { a: 'S.B1', b: 'S.B3', via: [[550, 515]] },
  { a: 'S.B4', b: 'NK+', via: [[705, 590], [230, 590]] },
  { a: 'S.B2', b: 'NK-', via: [[520, 545], [520, 625], [230, 625]] },
  // Bridge pickup and tone
  { a: 'BR+', b: 'TB.1', via: [[815, 420], [845, 300]] },
  { a: 'BR-', b: 'GND:br', via: [[800, 620]] },
];

// Components that are not plain wires.
export const PICKUP_TERMINALS = { bridge: ['BR+', 'BR-'], neck: ['NK+', 'NK-'] };
export const CAPS = [
  { id: 'C153', label: '153 (15 nF)', labelBelow: true, a: 'TN.2', b: 'X' },
  { id: 'CBR', label: 'Bridge C', a: 'TB.2', b: 'GND:tb' },
];

const isGround = (t) => t === 'GND' || t.startsWith('GND:');

/** Work out the nets for a switch setting, and how the pickups end up connected. */
export function resolveHarness(cfg) {
  const parent = new Map();
  const find = (x) => {
    if (isGround(x)) x = 'GND';
    if (!parent.has(x)) parent.set(x, x);
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const union = (a, b) => parent.set(find(a), find(b));

  for (const w of WIRES) union(w.a, w.b);
  const contacts = [];
  for (const [sw, key] of [['M', 'main'], ['S', 'secondary']]) {
    const pos = SWITCH_POSITIONS[sw].indexOf(cfg[key]);
    if (pos < 0) throw new Error(`unknown ${key} position ${cfg[key]}`);
    for (let p = 1; p <= 4; p++) {
      const to = `${sw}.${throwOf(pos, p)}${p}`;
      contacts.push([`${sw}.M${p}`, to]);
      union(`${sw}.M${p}`, to);
    }
  }

  const net = (t) => find(t);
  const OUT = net('VOL.1');
  const GND = net('GND');

  // Every simple path from OUT to GND through the pickups, noting which end each pickup is entered by.
  const paths = [];
  const walk = (at, used, steps) => {
    if (at === GND) {
      if (steps.length) paths.push(steps);
      return;
    }
    for (const [p, [plus, minus]] of Object.entries(PICKUP_TERMINALS)) {
      if (used.has(p)) continue;
      const a = net(plus), b = net(minus);
      if (a === b) continue;
      if (a === at) walk(b, new Set([...used, p]), [...steps, { pickup: p, sign: 1 }]);
      else if (b === at) walk(a, new Set([...used, p]), [...steps, { pickup: p, sign: -1 }]);
    }
  };
  walk(OUT, new Set(), []);

  const engaged = {};
  for (const path of paths) for (const s of path) engaged[s.pickup] = s.sign;
  let wiring = 'none';
  if (paths.some((p) => p.length === 2)) wiring = 'series';
  else if (paths.length === 2) wiring = 'parallel';
  else if (paths.length === 1) wiring = 'single';

  // Nets that carry signal: the output, ground, and any pickup terminal of an engaged pickup.
  const live = new Set([OUT, GND]);
  for (const p of Object.keys(engaged)) for (const t of PICKUP_TERMINALS[p]) live.add(net(t));

  return { net, OUT, GND, engaged, wiring, live, contacts };
}
