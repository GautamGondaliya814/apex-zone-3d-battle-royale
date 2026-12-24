// APEX ZONE — Frame-Rate-Independent Physics Helpers (Fixed Timestep, Exp Damping, Knockback & Weapon Weight)
// Pure TypeScript with zero Three.js dependency so Node unit tests verify it directly!

export const FIXED_PHYSICS_DT = 1 / 60; // 60 Hz deterministic simulation step

/**
 * Exact frame-rate-independent exponential smoothing factor.
 * Guarantees identical response curves at 30 FPS, 60 FPS, 120 FPS, and 144 FPS.
 */
export function expDampFactor(lambda: number, dt: number): number {
  return 1 - Math.exp(-Math.max(0, lambda) * Math.max(0, dt));
}

export function expDamp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * expDampFactor(lambda, dt);
}

/**
 * Exponential decay multiplier for friction/coasting (identical at any frame rate).
 */
export function expDecay(rate: number, dt: number): number {
  return Math.exp(-Math.max(0, rate) * Math.max(0, dt));
}

/**
 * Fixed-timestep accumulator with spiral-of-death clamping (max 4 substeps per rendered frame).
 */
export class FixedTimestepAccumulator {
  private accum = 0;
  public readonly stepDt: number;
  public readonly maxSubsteps: number;

  constructor(stepDt = FIXED_PHYSICS_DT, maxSubsteps = 4) {
    this.stepDt = stepDt;
    this.maxSubsteps = maxSubsteps;
  }

  public advance(rawDt: number, stepFn: (dt: number) => void): number {
    const clamped = Math.max(0, Math.min(0.1, rawDt));
    this.accum += clamped;
    let steps = 0;
    while (this.accum >= this.stepDt && steps < this.maxSubsteps) {
      stepFn(this.stepDt);
      this.accum -= this.stepDt;
      steps++;
    }
    if (steps >= this.maxSubsteps) {
      this.accum = 0; // avoid permanent backlog after tab switch
    }
    return this.accum / this.stepDt; // interpolation alpha [0..1)
  }

  public reset(): void {
    this.accum = 0;
  }
}

/**
 * Weapon weight / mobility multiplier (heavier rifles & LMGs slow sprint slightly compared to SMGs/pistols).
 */
const WEAPON_MOBILITY: Record<string, number> = {
  knife: 1.05,
  grenade: 1.02,
  smoke: 1.02,
  stun: 1.02,
  p92: 1.02,
  revolver: 1.0,
  ump45: 0.98,
  s12k: 0.94,
  m416: 0.95,
  akm: 0.93,
  sks: 0.92,
  kar98k: 0.9,
  m249: 0.85,
};

export function getWeaponMobilityMult(weaponId: string, unarmed = false): number {
  if (unarmed) return 1.05;
  return WEAPON_MOBILITY[weaponId] ?? 0.95;
}

/**
 * Physically plausible radial explosion knockback impulse with upward lift.
 */
export function computeExplosionKnockback(
  originX: number,
  originY: number,
  originZ: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  radius = 12,
  maxForce = 14
): { vx: number; vy: number; vz: number; strength: number } {
  const dx = targetX - originX;
  const dy = targetY - originY;
  const dz = targetZ - originZ;
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= radius || dist < 0.0001) {
    return { vx: 0, vy: 0, vz: 0, strength: 0 };
  }
  const falloff = 1 - dist / radius;
  const strength = falloff * falloff; // realistic inverse-square-like punch
  const hLen = Math.hypot(dx, dz) || 1;
  return {
    vx: (dx / hLen) * maxForce * strength,
    vy: (0.45 + 0.55 * strength) * maxForce * 0.58 * strength,
    vz: (dz / hLen) * maxForce * strength,
    strength,
  };
}
