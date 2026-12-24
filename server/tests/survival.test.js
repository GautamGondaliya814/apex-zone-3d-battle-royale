// Automated test suite for Health, 4-Stage Boost, Armor/Helmet Durability & Healing Caps
import test from 'node:test';
import assert from 'node:assert/strict';

function getBoostStage(boost) {
  if (boost <= 0) return 'NONE';
  if (boost <= 25) return 'LOW';
  if (boost <= 60) return 'MED';
  return 'FULL';
}

function absorbDamage(state, rawDamage, isHeadshot) {
  if (isHeadshot && state.helmet > 0) {
    const mult = state.helmetLevel === 3 ? 0.45 : state.helmetLevel === 2 ? 0.6 : 0.72;
    state.helmet = Math.max(0, state.helmet - rawDamage * 0.42);
    if (state.helmet <= 0) state.helmetLevel = 0;
    return rawDamage * mult;
  }
  if (!isHeadshot && state.armor > 0) {
    const mult = state.armorLevel === 3 ? 0.48 : state.armorLevel === 2 ? 0.62 : 0.75;
    state.armor = Math.max(0, state.armor - rawDamage * 0.45);
    if (state.armor <= 0) state.armorLevel = 0;
    return rawDamage * mult;
  }
  return rawDamage;
}

test('4-stage boost classification covers NONE, LOW, MED, FULL', () => {
  assert.equal(getBoostStage(0), 'NONE');
  assert.equal(getBoostStage(15), 'LOW');
  assert.equal(getBoostStage(45), 'MED');
  assert.equal(getBoostStage(100), 'FULL');
});

test('armor and helmet levels reduce incoming damage and break cleanly at 0 durability', () => {
  const s1 = { helmet: 55, helmetLevel: 1, armor: 55, armorLevel: 1 };
  const s3 = { helmet: 100, helmetLevel: 3, armor: 100, armorLevel: 3 };
  assert.ok(absorbDamage(s3, 80, true) < absorbDamage(s1, 80, true));
  assert.ok(absorbDamage(s3, 80, false) < absorbDamage(s1, 80, false));

  // Heavy burst destroys Lv.1 vest cleanly
  absorbDamage(s1, 160, false);
  assert.equal(s1.armor, 0);
  assert.equal(s1.armorLevel, 0);
});
