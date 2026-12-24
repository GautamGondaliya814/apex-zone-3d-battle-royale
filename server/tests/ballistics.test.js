import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePenetration,
  mapCollisionTagToMaterial,
  vehiclePartDamageMult,
} from '../../src/game/ballistics.ts';

test('glass always shatters cleanly retaining high damage', () => {
  const res = computePenetration({ weaponId: 'p92', material: 'glass', thicknessMeters: 0.05, remainingDamage: 20 });
  assert.equal(res.penetrates, true);
  assert.ok(res.exitDamage >= 17);
});

test('sniper penetrates wooden crate while shotgun pellets cannot penetrate thick concrete', () => {
  const woodHit = computePenetration({ weaponId: 'kar98k', material: 'wood', thicknessMeters: 0.4, remainingDamage: 86 });
  assert.equal(woodHit.penetrates, true);
  assert.ok(woodHit.exitDamage > 30 && woodHit.exitDamage < 86);

  const concHit = computePenetration({ weaponId: 's12k', material: 'concrete', thicknessMeters: 0.8, remainingDamage: 22 });
  assert.equal(concHit.penetrates, false);
  assert.equal(concHit.exitDamage, 0);

  const rockHit = computePenetration({ weaponId: 'kar98k', material: 'rock', thicknessMeters: 0.5, remainingDamage: 86 });
  assert.equal(rockHit.penetrates, false);
});

test('material mapper and vehicle part multipliers behave accurately', () => {
  assert.equal(mapCollisionTagToMaterial('crate', 'wall'), 'wood');
  assert.equal(mapCollisionTagToMaterial('bridge', 'wall'), 'metal');
  assert.equal(mapCollisionTagToMaterial(undefined, 'terrain'), 'terrain');
  assert.equal(mapCollisionTagToMaterial('wall', 'wall'), 'concrete');
  assert.ok(vehiclePartDamageMult('engine') > vehiclePartDamageMult('body'));
  assert.ok(vehiclePartDamageMult('body') > vehiclePartDamageMult('glass'));
});
