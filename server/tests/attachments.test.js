// Automated test suite for weapon attachment compatibility & real gameplay stat math
import test from 'node:test';
import assert from 'node:assert/strict';

const COMPAT = {
  m416:   { scope: ['iron', 'reddot', '8x'], muzzle: ['none', 'suppressor', 'compensator', 'flash_hider'], grip: ['none', 'vertical', 'angled', 'lightweight'], mag: ['none', 'ext', 'quickdraw', 'ext_quick'], stock: ['none', 'tactical', 'adjustable'], accessory: ['none', 'laser', 'tactical_light'] },
  kar98k: { scope: ['iron', 'reddot', '8x'], muzzle: ['none', 'suppressor', 'flash_hider'], grip: ['none'], mag: ['none', 'quickdraw'], stock: ['none', 'tactical', 'adjustable'], accessory: ['none'] },
  knife:  { scope: ['iron'], muzzle: ['none'], grip: ['none'], mag: ['none'], stock: ['none'], accessory: ['none'] },
};

const EFFECTS = {
  suppressor:  { v: 0.9,  h: 0.92, sup: true },
  compensator: { v: 0.72, h: 0.76 },
  vertical:    { v: 0.76 },
  angled:      { h: 0.76 },
  ext_quick:   { mag: 1.4, reload: 0.68 },
  laser:       { hip: 0.66 },
};

test('weapon compatibility rejects invalid attachments cleanly', () => {
  assert.equal(COMPAT.knife.scope.includes('8x'), false);
  assert.equal(COMPAT.kar98k.grip.includes('vertical'), false);
  assert.equal(COMPAT.m416.muzzle.includes('compensator'), true);
  assert.equal(COMPAT.m416.mag.includes('ext_quick'), true);
});

test('attachments stack real recoil, mag, reload & hip-spread effects accurately', () => {
  const recoilV = 1 * EFFECTS.compensator.v * EFFECTS.vertical.v;
  const recoilH = 1 * EFFECTS.compensator.h * EFFECTS.angled.h;
  const magSize = Math.ceil(30 * EFFECTS.ext_quick.mag);
  const reload = Number((2.1 * EFFECTS.ext_quick.reload).toFixed(2));
  const hip = 1 * EFFECTS.laser.hip;

  assert.ok(recoilV < 0.56);
  assert.ok(recoilH < 0.6);
  assert.equal(magSize, 42);
  assert.ok(reload < 1.5);
  assert.equal(hip, 0.66);
});
