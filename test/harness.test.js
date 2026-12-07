import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveHarness } from '../src/harness.js';
import { buildCircuit, activeCoils, MAIN, SECONDARY, DEFAULT_CONFIG } from '../src/model.js';

// The transcribed switch wiring must give the same circuit as the model for every position.
for (const m of MAIN) {
  for (const s of SECONDARY) {
    test(`harness matches the model: ${m.label} / ${s.label}`, () => {
      const cfg = { ...DEFAULT_CONFIG, main: m.id, secondary: s.id, bridgeMini: 'split', neckMini: 'split' };
      const h = resolveHarness(cfg);
      const expected = {};
      for (const c of activeCoils(buildCircuit(cfg))) expected[c.pickup] = c.sign;
      assert.deepEqual(h.engaged, expected);
      const wiring = m.id !== 'combo' ? 'single' : s.id === 'parallel' ? 'parallel' : 'series';
      assert.equal(h.wiring, wiring);
    });
  }
}

test('neck tone sits across the neck pickup in series, and across the output in parallel', () => {
  const across = (cfg) => {
    const h = resolveHarness({ ...DEFAULT_CONFIG, ...cfg });
    return new Set([h.net('TN.1'), h.net('X')]);
  };
  const series = resolveHarness({ ...DEFAULT_CONFIG, main: 'combo', secondary: 'series' });
  assert.deepEqual(across({ main: 'combo', secondary: 'series' }), new Set([series.net('NK+'), series.net('NK-')]));
  const par = resolveHarness({ ...DEFAULT_CONFIG, main: 'combo', secondary: 'parallel' });
  assert.deepEqual(across({ main: 'combo', secondary: 'parallel' }), new Set([par.OUT, par.GND]));
});

test('bridge tone always sits from the bridge hot to ground', () => {
  for (const m of MAIN) {
    const h = resolveHarness({ ...DEFAULT_CONFIG, main: m.id });
    assert.equal(h.net('TB.1'), h.net('BR+'));
    assert.equal(h.net('BR-'), h.GND);
  }
});
