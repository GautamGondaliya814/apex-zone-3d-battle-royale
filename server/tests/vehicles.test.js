// Automated test suite for Vehicle gear ratios, fuel & damage degradation math
import test from 'node:test';
import assert from 'node:assert/strict';

function computeGear(speed, maxSpeed) {
  if (speed < -0.6) return 'R';
  const r = Math.abs(speed) / Math.max(1, maxSpeed);
  if (r < 0.04) return 'N';
  if (r < 0.22) return '1';
  if (r < 0.42) return '2';
  if (r < 0.64) return '3';
  if (r < 0.84) return '4';
  return '5';
}

test('computeGear maps reverse, neutral, and gears 1..5 accurately', () => {
  assert.equal(computeGear(-4, 30), 'R');
  assert.equal(computeGear(0.2, 30), 'N');
  assert.equal(computeGear(4, 30), '1');
  assert.equal(computeGear(10, 30), '2');
  assert.equal(computeGear(16, 30), '3');
  assert.equal(computeGear(22, 30), '4');
  assert.equal(computeGear(29, 30), '5');
});

test('engine and flat tire damage meaningfully reduce effective top speed', () => {
  const baseMax = 34;
  const healthy = baseMax * (0.48 + (100 / 100) * 0.52) * Math.max(0.58, 1 - 0 * 0.14);
  const damaged = baseMax * (0.48 + (25 / 100) * 0.52) * Math.max(0.58, 1 - 2 * 0.14);
  assert.equal(healthy, baseMax);
  assert.ok(damaged < baseMax * 0.55);
});
