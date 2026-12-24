// Automated test suite for deterministic aircraft flight corridor & landing damage math
import test from 'node:test';
import assert from 'node:assert/strict';

function seededRoute(seed) {
  let s = seed >>> 0;
  const rng = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return {
    angle: rng() * Math.PI * 2,
    offset: (rng() - 0.5) * 140,
    windX: (rng() - 0.5) * 3.8,
    windZ: (rng() - 0.5) * 3.8,
  };
}

test('seeded aircraft flight route is identical across multiplayer clients', () => {
  const a = seededRoute(987654321);
  const b = seededRoute(987654321);
  const c = seededRoute(123456789);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('hard landing damage triggers only above safe descent threshold', () => {
  const calc = (vy) => (vy > 18 ? Math.min(45, (vy - 16) * 2.8) : 0);
  assert.equal(calc(7.2), 0); // Safe parachute landing
  assert.ok(calc(28) > 25);   // Unchuted hard impact hurts!
});
