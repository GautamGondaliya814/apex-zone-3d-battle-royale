import { Difficulty, WeaponId } from './types';

export interface DifficultyProfile {
  accuracy: number;
  reactionTime: number;
  detectRange: number;
  hearingRange: number;
  damageMult: number;
  fireRateMult: number;
  strafeSkill: number;
  flankChance: number;
  grenadeChance: number;
  coverPreference: number;
  lootRadius: number;
}

export const AI_PROFILES: Record<Difficulty, DifficultyProfile> = {
  easy: {
    accuracy: 2.35,
    reactionTime: 0.92,
    detectRange: 64,
    hearingRange: 52,
    damageMult: 0.48,
    fireRateMult: 0.62,
    strafeSkill: 0.35,
    flankChance: 0.08,
    grenadeChance: 0.0,
    coverPreference: 0.25,
    lootRadius: 150,
  },
  normal: {
    accuracy: 1.42,
    reactionTime: 0.5,
    detectRange: 96,
    hearingRange: 88,
    damageMult: 0.72,
    fireRateMult: 0.84,
    strafeSkill: 0.72,
    flankChance: 0.42,
    grenadeChance: 0.22,
    coverPreference: 0.62,
    lootRadius: 210,
  },
  hard: {
    accuracy: 0.88,
    reactionTime: 0.24,
    detectRange: 136,
    hearingRange: 128,
    damageMult: 1.0,
    fireRateMult: 1.06,
    strafeSkill: 1.0,
    flankChance: 0.75,
    grenadeChance: 0.45,
    coverPreference: 0.88,
    lootRadius: 260,
  },
};

export function weaponTierScore(id: WeaponId): number {
  switch (id) {
    case 'm249': return 95;
    case 'm416': return 90;
    case 'akm': return 86;
    case 'kar98k': return 82;
    case 'sks': return 80;
    case 'ump45': return 68;
    case 's12k': return 64;
    case 'revolver': return 45;
    case 'p92': return 38;
    case 'knife': return 10;
    default: return 0;
  }
}

export function evaluateLootUtility(opts: {
  kind: string;
  hasPrimary: boolean;
  hasSecondary: boolean;
  currentBestScore: number;
  weaponId?: WeaponId;
  level?: number;
  currentArmor: number;
  medkits: number;
  grenades: number;
  reserveAmmo: number;
}): number {
  if (opts.kind === 'weapon' && opts.weaponId) {
    const sc = weaponTierScore(opts.weaponId);
    if (!opts.hasPrimary) return 100 + sc; // Highest urgency: get armed!
    if (!opts.hasSecondary && sc >= 35) return 55 + sc * 0.5;
    if (sc > opts.currentBestScore + 10) return 40 + (sc - opts.currentBestScore);
    return 0;
  }
  if (opts.kind === 'armor' && (opts.level ?? 1) * 33 > opts.currentArmor) return 72;
  if (opts.kind === 'helmet' && (opts.level ?? 1) * 33 > opts.currentArmor) return 60;
  if (opts.kind === 'ammo' && opts.hasPrimary && opts.reserveAmmo < 60) return 68;
  if ((opts.kind === 'medkit' || opts.kind === 'firstaid' || opts.kind === 'bandage') && opts.medkits < 2) return 58;
  if (opts.kind === 'grenade' && opts.grenades < 2) return 38;
  return 0;
}

/**
 * Pick best owned weapon for combat distance (never equips unowned weapons!).
 */
export function selectBestWeaponForDistance(
  primary: WeaponId | null,
  primaryAmmo: number,
  secondary: WeaponId | null,
  secondaryAmmo: number,
  distance: number
): WeaponId | null {
  const canUse = (w: WeaponId | null, ammo: number) => !!w && (w === 'knife' || ammo > 0);
  const pOk = canUse(primary, primaryAmmo);
  const sOk = canUse(secondary, secondaryAmmo);
  if (!pOk && !sOk) return null;
  if (pOk && !sOk) return primary;
  if (!pOk && sOk) return secondary;

  // Score by engagement distance
  const rangeFit = (w: WeaponId): number => {
    if (distance < 16) return w === 's12k' ? 100 : w === 'ump45' ? 90 : w === 'm249' ? 85 : w === 'akm' || w === 'm416' ? 75 : 35;
    if (distance > 65) return w === 'kar98k' ? 100 : w === 'sks' ? 95 : w === 'm416' ? 80 : w === 'akm' ? 68 : 25;
    return w === 'm416' ? 98 : w === 'akm' ? 94 : w === 'm249' ? 92 : w === 'ump45' ? 74 : w === 'sks' ? 78 : 50;
  };
  return rangeFit(primary!) >= rangeFit(secondary!) ? primary : secondary;
}

/**
 * Compute perpendicular escape offset when bot is stuck against geometry.
 */
export function computeUnstuckDirection(dx: number, dz: number, side: 1 | -1): { x: number; z: number } {
  const len = Math.hypot(dx, dz) || 1;
  const nx = dx / len;
  const nz = dz / len;
  return { x: -nz * side, z: nx * side };
}
