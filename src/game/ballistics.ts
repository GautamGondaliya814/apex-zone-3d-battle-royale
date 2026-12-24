// APEX ZONE — Material-Based Bullet Penetration & Vehicle Part Damage Rules
// Pure TS module (zero Three.js imports) so both browser engine & Node tests share identical logic.

export type SurfaceMaterial =
  | 'glass'
  | 'wood'
  | 'metal'
  | 'brick'
  | 'concrete'
  | 'vehicle'
  | 'rock'
  | 'terrain'
  | 'water';

export type VehicleHitPart = 'body' | 'engine' | 'tire' | 'glass';

export const MATERIAL_RESISTANCE: Record<SurfaceMaterial, number> = {
  glass: 0.08,
  wood: 0.34,
  metal: 0.58,
  vehicle: 0.55,
  brick: 0.85,
  concrete: 0.96,
  rock: 1.0,
  terrain: 1.0,
  water: 0.9,
};

export const WEAPON_PENETRATION_POWER: Record<string, number> = {
  kar98k: 1.0,
  sks: 0.78,
  m249: 0.72,
  akm: 0.66,
  m416: 0.58,
  revolver: 0.48,
  ump45: 0.34,
  p92: 0.28,
  s12k: 0.24,
  knife: 0,
  grenade: 0,
  smoke: 0,
};

export function mapCollisionTagToMaterial(tag?: string, surface?: string): SurfaceMaterial {
  if (surface === 'terrain') return 'terrain';
  if (tag === 'crate') return 'wood';
  if (tag === 'rock') return 'rock';
  if (tag === 'vehicle') return 'vehicle';
  if (tag === 'bridge') return 'metal';
  if (tag === 'roof') return 'metal';
  return 'concrete';
}

export function computePenetration(params: {
  weaponId: string;
  material: SurfaceMaterial;
  thicknessMeters: number;
  remainingDamage: number;
}): { penetrates: boolean; exitDamage: number; damageLossRatio: number } {
  const { weaponId, material, thicknessMeters, remainingDamage } = params;
  const power = WEAPON_PENETRATION_POWER[weaponId] ?? 0.4;
  if (power <= 0 || remainingDamage <= 1) {
    return { penetrates: false, exitDamage: 0, damageLossRatio: 1 };
  }
  if (material === 'rock' || material === 'terrain' || material === 'water') {
    return { penetrates: false, exitDamage: 0, damageLossRatio: 1 };
  }

  const baseResist = MATERIAL_RESISTANCE[material] ?? 0.9;
  const thickFactor = material === 'glass' ? 1.0 : Math.max(0.45, Math.min(2.6, thicknessMeters / 0.45));
  const effectiveResist = baseResist * thickFactor;

  if (power <= effectiveResist * 0.92 && material !== 'glass') {
    return { penetrates: false, exitDamage: 0, damageLossRatio: 1 };
  }

  const loss = material === 'glass' ? 0.08 : Math.min(0.82, Math.max(0.2, effectiveResist * 0.72));
  const exitDamage = Math.max(0, Math.round(remainingDamage * (1 - loss)));
  return {
    penetrates: exitDamage >= 4,
    exitDamage,
    damageLossRatio: loss,
  };
}

export function vehiclePartDamageMult(part: VehicleHitPart): number {
  if (part === 'engine') return 1.35;
  if (part === 'tire') return 0.85;
  if (part === 'glass') return 0.65;
  return 1.0;
}
