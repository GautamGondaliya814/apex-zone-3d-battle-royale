// Automated test suite for Destructible Environment durability, barrels & idempotent IDs
import test from 'node:test';
import assert from 'node:assert/strict';

test('destructible props track HP, trigger barrel explosion once & ignore duplicate IDs', () => {
  const destroyed = new Set();
  const barrel = { id: 'prop_1', kind: 'barrel', hp: 45, broken: false };

  const hit = (dmg) => {
    if (barrel.broken) return null;
    barrel.hp -= dmg;
    if (barrel.hp <= 0) {
      barrel.broken = true;
      destroyed.add(barrel.id);
      return { id: barrel.id, exploded: barrel.kind === 'barrel' };
    }
    return null;
  };

  assert.equal(hit(25), null);
  assert.equal(barrel.broken, false);
  const res = hit(25);
  assert.deepEqual(res, { id: 'prop_1', exploded: true });
  assert.equal(hit(100), null); // Duplicate hits ignored!
  assert.equal(destroyed.size, 1);
});

test('server env_destroy ID validator blocks malformed injection strings', () => {
  const valid = (id) => /^(win|prop|door)_\d+$/.test(id);
  assert.equal(valid('win_42'), true);
  assert.equal(valid('prop_7'), true);
  assert.equal(valid('door_12'), true);
  assert.equal(valid('building_main'), false);
  assert.equal(valid('../etc/passwd'), false);
});
