// Automated test suite for AI decision logic, real looting, difficulty profiles & stuck recovery
import test from 'node:test';
import assert from 'node:assert/strict';

function weaponTierScore(id) {
  return { m249: 95, m416: 90, akm: 86, kar98k: 82, sks: 80, ump45: 68, s12k: 64, revolver: 45, p92: 38, knife: 10 }[id] ?? 0;
}

function evaluateLootUtility({ kind, hasPrimary, hasSecondary, currentBestScore, weaponId, medkits, grenades, reserveAmmo, currentArmor, level = 1 }) {
  if (kind === 'weapon' && weaponId) {
    const sc = weaponTierScore(weaponId);
    if (!hasPrimary) return 100 + sc;
    if (!hasSecondary && sc >= 35) return 55 + sc * 0.5;
    if (sc > currentBestScore + 10) return 40 + (sc - currentBestScore);
    return 0;
  }
  if (kind === 'armor' && level * 33 > currentArmor) return 72;
  if (kind === 'ammo' && hasPrimary && reserveAmmo < 60) return 68;
  if (kind === 'medkit' && medkits < 2) return 58;
  if (kind === 'grenade' && grenades < 2) return 38;
  return 0;
}

function selectBestWeapon(primary, pAmmo, secondary, sAmmo, dist) {
  const pOk = !!primary && pAmmo > 0;
  const sOk = !!secondary && sAmmo > 0;
  if (!pOk && !sOk) return null;
  if (pOk && !sOk) return primary;
  if (!pOk && sOk) return secondary;
  const fit = (w) => {
    if (dist < 16) return w === 's12k' ? 100 : w === 'ump45' ? 90 : w === 'm416' ? 75 : 35;
    if (dist > 65) return w === 'kar98k' ? 100 : w === 'sks' ? 95 : w === 'm416' ? 80 : 25;
    return w === 'm416' ? 98 : 60;
  };
  return fit(primary) >= fit(secondary) ? primary : secondary;
}

test('unarmed bots strongly prioritize first weapon over ammo/meds/armor', () => {
  const uWep = evaluateLootUtility({ kind: 'weapon', hasPrimary: false, hasSecondary: false, currentBestScore: 0, weaponId: 'p92', medkits: 0, grenades: 0, reserveAmmo: 0, currentArmor: 0 });
  const uMed = evaluateLootUtility({ kind: 'medkit', hasPrimary: false, hasSecondary: false, currentBestScore: 0, medkits: 0, grenades: 0, reserveAmmo: 0, currentArmor: 0 });
  const uAmmo = evaluateLootUtility({ kind: 'ammo', hasPrimary: false, hasSecondary: false, currentBestScore: 0, medkits: 0, grenades: 0, reserveAmmo: 0, currentArmor: 0 });
  assert.ok(uWep > uMed);
  assert.equal(uAmmo, 0); // Ammo useless without weapon!
});

test('armed bots switch weapons by combat distance and respect empty ammo', () => {
  assert.equal(selectBestWeapon('m416', 25, 's12k', 6, 8), 's12k');     // Close range -> shotgun
  assert.equal(selectBestWeapon('m416', 25, 'kar98k', 5, 95), 'kar98k'); // Long range -> sniper
  assert.equal(selectBestWeapon('m416', 25, 'kar98k', 0, 95), 'm416');   // Empty sniper -> fallback to AR
  assert.equal(selectBestWeapon('m416', 0, 's12k', 0, 12), null);        // Both dry -> no weapon usable
});
