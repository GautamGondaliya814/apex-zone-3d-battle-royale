// APEX ZONE — Automated Frame-Rate-Independent Physics Tests
// Run with: node --test server/tests/physics.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FixedTimestepAccumulator,
  computeExplosionKnockback,
  expDamp,
  expDecay,
  getWeaponMobilityMult,
} from '../../src/game/physics.ts';

test('exponential damping and decay match identically across 30 FPS, 60 FPS & 144 FPS', () => {
  const sim = (fps, fn) => {
    let v = 100;
    const dt = 1 / fps;
    for (let i = 0; i < fps; i++) v = fn(v, dt);
    return v;
  };

  // After 1.0s of exponential decay, 30 / 60 / 144 FPS must agree to < 0.001!
  const d30 = sim(30, (v, dt) => v * expDecay(2.5, dt));
  const d60 = sim(60, (v, dt) => v * expDecay(2.5, dt));
  const d144 = sim(144, (v, dt) => v * expDecay(2.5, dt));
  assert.ok(Math.abs(d30 - d60) < 0.001, `30=${d30} 60=${d60}`);
  assert.ok(Math.abs(d60 - d144) < 0.001, `60=${d60} 144=${d144}`);

  // After 1.0s of exponential smoothing toward 0, 30 / 60 / 144 FPS agree closely
  const s30 = sim(30, (v, dt) => expDamp(v, 0, 8, dt));
  const s144 = sim(144, (v, dt) => expDamp(v, 0, 8, dt));
  assert.ok(Math.abs(s30 - s144) < 0.01, `30=${s30} 144=${s144}`);
});

test('FixedTimestepAccumulator runs exact 60Hz substeps and prevents spiral of death', () => {
  const acc = new FixedTimestepAccumulator(1 / 60, 4);
  let steps = 0;
  acc.advance(0.05, () => steps++); // ~3 substeps at 60Hz
  assert.ok(steps >= 2 && steps <= 3);

  // Huge lag spike (5.0s tab switch) must clamp cleanly to maxSubsteps (4)
  steps = 0;
  acc.advance(5.0, () => steps++);
  assert.equal(steps, 4);
});

test('explosion knockback scales radially and returns zero outside blast radius', () => {
  const close = computeExplosionKnockback(0, 0, 0, 2, 0, 0, 12, 14);
  const far = computeExplosionKnockback(0, 0, 0, 9, 0, 0, 12, 14);
  const out = computeExplosionKnockback(0, 0, 0, 15, 0, 0, 12, 14);
  assert.ok(close.vx > far.vx && far.vx > 0);
  assert.ok(close.vy > 0);
  assert.equal(out.strength, 0);
  assert.equal(out.vx, 0);
});

test('weapon mobility multiplier gives heavier rifles/LMGs realistic weight', () => {
  assert.ok(getWeaponMobilityMult('m416', true) > getWeaponMobilityMult('m416', false));
  assert.ok(getWeaponMobilityMult('p92') > getWeaponMobilityMult('m416'));
  assert.ok(getWeaponMobilityMult('m416') > getWeaponMobilityMult('m249'));
});
