import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, analyse, activeCoils, buildCircuit, toneMap } from '../src/model.js';

const cfg = (o) => ({ ...DEFAULT_CONFIG, ...o });

test('bridge position with split mini engages only the bridge screw coil', () => {
  const coils = activeCoils(buildCircuit(cfg({ main: 'bridge', bridgeMini: 'split' })));
  assert.deepEqual(coils.map((c) => `${c.pickup}.${c.coil}`), ['bridge.screw']);
});

test('a full humbucker on its own cancels hum', () => {
  for (const mode of ['series', 'parallel']) {
    const a = analyse(cfg({ main: 'bridge', bridgeMini: mode }));
    assert.ok(a.humCancelling, `${mode}: hum ${a.humDb.toFixed(1)} dB`);
  }
});

test('a split single coil does not cancel hum', () => {
  const a = analyse(cfg({ main: 'neck', neckMini: 'split' }));
  assert.ok(!a.humCancelling);
});

test('both screw coils are north, so in-phase split pairs hum and out-of-phase pairs cancel it', () => {
  const split = { main: 'combo', bridgeMini: 'split', neckMini: 'split' };
  assert.ok(!analyse(cfg({ ...split, secondary: 'series' })).humCancelling);
  assert.ok(!analyse(cfg({ ...split, secondary: 'parallel' })).humCancelling);
  assert.ok(analyse(cfg({ ...split, secondary: 'seriesOut' })).humCancelling);
});

test('in parallel both tone pots act on both pickups; in series each acts on its own', () => {
  const par = toneMap(cfg({ main: 'combo', secondary: 'parallel' }));
  assert.deepEqual(par.bridge.sort(), ['bridge', 'neck']);
  assert.deepEqual(par.neck.sort(), ['bridge', 'neck']);
  const ser = toneMap(cfg({ main: 'combo', secondary: 'series' }));
  assert.deepEqual(ser, { bridge: ['bridge'], neck: ['neck'] });
});

test('out of phase is quieter than in phase', () => {
  const inPhase = analyse(cfg({ main: 'combo', secondary: 'series' }));
  const outPhase = analyse(cfg({ main: 'combo', secondary: 'seriesOut' }));
  assert.ok(outPhase.outOfPhase && !inPhase.outOfPhase);
  assert.ok(outPhase.outputDb < inPhase.outputDb - 6);
});

test('series humbucker is louder than split', () => {
  const s = analyse(cfg({ main: 'bridge', bridgeMini: 'series' }));
  const sp = analyse(cfg({ main: 'bridge', bridgeMini: 'split' }));
  assert.ok(s.outputDb > sp.outputDb + 3);
});

test('volume at 0 is silent', () => {
  assert.ok(analyse(cfg({ volume: 0 })).outputDb < -80);
});

test('turning the tone down lowers the resonant peak', () => {
  const open = analyse(cfg({ main: 'bridge', toneBridge: 10 }));
  const shut = analyse(cfg({ main: 'bridge', toneBridge: 0 }));
  assert.ok(shut.resonanceHz < open.resonanceHz);
});
