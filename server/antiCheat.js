// APEX ZONE — Server-Side Anti-Cheat & Fair Play Protection
// Validates movement (with lag burst credit), weapons, attachments, ammo, fire rate,
// hits, loot pickups, and rate limits. Never auto-permabans on a single lag spike or report.

export const SUSPICION_THRESHOLDS = {
  FLAG_FOR_REVIEW: 45,
  TEMP_SUSPEND: 110,
  DECAY_PER_MINUTE: 2.5,
  TEMP_SUSPEND_MS: 60 * 60 * 1000, // 1 hour cooling suspension (permanent ban requires admin review)
};

export const VIOLATION_POINTS = {
  SPEED_HACK: 12,
  TELEPORT: 28,
  VEHICLE_SPEED_HACK: 16,
  UNAUTH_WEAPON: 24,
  UNAUTH_ATTACHMENT: 14,
  AMMO_EXPLOIT: 20,
  PREMATURE_RELOAD: 6,
  FIRE_RATE_EXPLOIT: 16,
  INVALID_HIT_RANGE: 18,
  INVALID_HIT_ANGLE: 14,
  INVALID_DAMAGE_CLAIM: 24,
  INVALID_INVENTORY_ACTION: 16,
  INVALID_MATCH_RESULT: 30,
  REPLAYED_ACTION: 12,
  FRIENDLY_FIRE_ATTEMPT: 4,
  DEAD_SHOOTER: 18,
  DUPLICATE_LOOT: 6,
  LOOT_RANGE: 15,
  RATE_SPAM: 8,
  INVALID_REWARD_CLAIM: 25,
  UNAUTHORIZED_ADMIN: 20,
};

export const VALID_ATTACHMENTS = new Set([
  'iron', 'reddot', 'holo', '2x', '3x', '4x', '6x', '8x',
  'suppressor', 'compensator', 'flash_hider',
  'vertical', 'angled', 'lightweight',
  'ext', 'extmag', 'quickdraw', 'ext_quick',
  'tactical', 'adjustable',
  'laser', 'tactical_light',
]);

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/**
 * Per-action sliding-window rate limiter to protect matchmaking, reports, and combat endpoints.
 */
export class ActionRateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  allow(key, maxCount, windowMs, now = Date.now()) {
    let b = this.buckets.get(key);
    if (!b || now - b.start >= windowMs) {
      b = { start: now, count: 0 };
      this.buckets.set(key, b);
    }
    b.count++;
    return b.count <= maxCount;
  }

  clearPrefix(prefix) {
    for (const k of this.buckets.keys()) {
      if (k.startsWith(prefix)) this.buckets.delete(k);
    }
  }
}

/**
 * Decay minor suspicion points over time so innocent players with temporary lag stay clean.
 */
export function decaySuspicion(account, now = Date.now()) {
  if (!account) return 0;
  const last = account.lastSuspicionAt || now;
  const elapsedMin = Math.max(0, (now - last) / 60_000);
  if (elapsedMin > 0 && account.suspicionScore > 0) {
    account.suspicionScore = Math.max(0, account.suspicionScore - elapsedMin * SUSPICION_THRESHOLDS.DECAY_PER_MINUTE);
    if (account.suspicionScore < SUSPICION_THRESHOLDS.FLAG_FOR_REVIEW && account.status === 'flagged') {
      account.status = 'active';
    }
  }
  account.lastSuspicionAt = now;
  return account.suspicionScore;
}

/**
 * Apply violation points to an account and return any status escalation (never auto-permaban).
 */
export function applySuspicion(account, code, customPoints = null, now = Date.now()) {
  decaySuspicion(account, now);
  const pts = customPoints ?? VIOLATION_POINTS[code] ?? 10;
  account.suspicionScore = Math.round(((account.suspicionScore || 0) + pts) * 10) / 10;
  account.lastSuspicionAt = now;

  let escalatedTo = null;
  if (account.status === 'banned') return { score: account.suspicionScore, points: pts, escalatedTo: null };

  if (account.suspicionScore >= SUSPICION_THRESHOLDS.TEMP_SUSPEND && account.status !== 'suspended') {
    account.status = 'suspended';
    account.banReason = `Automated cooling suspension (review pending): repeated ${code}`;
    account.banExpiresAt = now + SUSPICION_THRESHOLDS.TEMP_SUSPEND_MS;
    escalatedTo = 'suspended';
  } else if (account.suspicionScore >= SUSPICION_THRESHOLDS.FLAG_FOR_REVIEW && account.status === 'active') {
    account.status = 'flagged';
    escalatedTo = 'flagged';
  }
  return { score: account.suspicionScore, points: pts, escalatedTo };
}

/**
 * Validate player movement with lag-burst credit so temporary latency spikes avoid false positives.
 */
export function validateMovement({
  player,
  nx,
  ny,
  nz,
  inVehicle,
  isDropping,
  stance,
  dt,
  worldBound = 565,
}) {
  const safeX = clamp(num(nx, player.x), -worldBound, worldBound);
  const safeY = clamp(num(ny, player.y), -10, 260);
  const safeZ = clamp(num(nz, player.z), -worldBound, worldBound);

  // First placement from aircraft
  if (player.x === 0 && player.z === 0) {
    return { ok: true, x: safeX, y: safeY, z: safeZ, violation: null, speed: 0 };
  }

  const safeDt = Math.max(0.016, Math.min(1.5, dt));
  const horizDist = Math.hypot(safeX - player.x, safeZ - player.z);
  const vertDist = Math.abs(safeY - player.y);

  // Base speed allowances (generous for slopes/jumps/lag while catching hacks)
  let maxHorizSpeed = 13.5; // sprint + slope buffer
  if (stance === 'crouch') maxHorizSpeed = 9.0;
  if (stance === 'prone') maxHorizSpeed = 6.0;
  if (inVehicle) maxHorizSpeed = 48.0;
  if (isDropping) maxHorizSpeed = 64.0;

  // Lag burst credit bank (recovers slowly, absorbs brief network stalls!)
  const credit = typeof player.moveCredit === 'number' ? player.moveCredit : 6.0;
  const baseAllowance = maxHorizSpeed * safeDt + 2.2;
  const maxWithCredit = baseAllowance + credit;

  // Hard teleport detection (even with full burst credit!)
  if (horizDist > Math.max(42, maxHorizSpeed * safeDt + 28) || (vertDist > 38 && !isDropping)) {
    return {
      ok: false,
      x: player.x,
      y: player.y,
      z: player.z,
      violation: 'TELEPORT',
      speed: horizDist / safeDt,
      details: `dist=${horizDist.toFixed(1)}m dy=${vertDist.toFixed(1)}m dt=${safeDt.toFixed(2)}s`,
    };
  }

  if (horizDist <= baseAllowance) {
    player.moveCredit = Math.min(8.0, credit + safeDt * 1.4);
    return { ok: true, x: safeX, y: safeY, z: safeZ, violation: null, speed: horizDist / safeDt };
  }

  if (horizDist <= maxWithCredit) {
    // Absorbed smoothly by lag-burst credit (NO false-positive flag!)
    player.moveCredit = Math.max(0, credit - (horizDist - baseAllowance));
    return { ok: true, x: safeX, y: safeY, z: safeZ, violation: null, speed: horizDist / safeDt, lagAbsorbed: true };
  }

  // Sustained impossible speed beyond credit bank
  player.moveCredit = 0;
  return {
    ok: false,
    x: player.x,
    y: player.y,
    z: player.z,
    violation: 'SPEED_HACK',
    speed: horizDist / safeDt,
    details: `speed=${(horizDist / safeDt).toFixed(1)}m/s max=${maxHorizSpeed}m/s`,
  };
}

/**
 * Validate reload timing & weapon ownership on server.
 */
export function validateReload({ player, weaponId, weaponRules, now = Date.now() }) {
  const rule = weaponRules[weaponId];
  if (!rule || !player.ownedWeapons.has(weaponId)) {
    return { ok: false, violation: 'UNAUTH_WEAPON', details: `reload unowned ${weaponId}` };
  }
  const minCooldownMs = (rule.reloadTime || 1.2) * 1000 * 0.55;
  if (player.lastReloadAt && now - player.lastReloadAt < minCooldownMs) {
    return { ok: false, violation: 'PREMATURE_RELOAD', details: `dt=${now - player.lastReloadAt}ms` };
  }
  const hasExt = !!player.ownedAttachments?.has('extmag');
  const maxMag = hasExt ? Math.ceil(rule.magSize * 1.4) : rule.magSize;
  return { ok: true, maxMag };
}

/**
 * Validate firing ownership, ammo, and fire rate on server.
 */
export function validateShot({ player, weaponId, weaponRules, now = Date.now() }) {
  if (!player.alive || player.knocked) {
    return { ok: false, violation: 'DEAD_SHOOTER', details: 'shot while dead/knocked' };
  }
  const rule = weaponRules[weaponId];
  if (!rule || !player.ownedWeapons.has(weaponId)) {
    return { ok: false, violation: 'UNAUTH_WEAPON', details: `shot unowned ${weaponId}` };
  }
  const minInterval = (1000 / rule.fireRate) * 0.72;
  if (player.lastShotAt && now - player.lastShotAt < minInterval) {
    return { ok: false, violation: 'FIRE_RATE_EXPLOIT', details: `dt=${now - player.lastShotAt}ms min=${Math.round(minInterval)}ms` };
  }
  if (weaponId !== 'knife') {
    const curMag = player.mags[weaponId] ?? 0;
    if (curMag <= 0) {
      return { ok: false, violation: 'AMMO_EXPLOIT', details: `empty mag for ${weaponId}` };
    }
  }
  return { ok: true, rule };
}

/**
 * Validate claimed hit against server-authoritative coordinates, ownership, team, and aim cone.
 */
export function validateHit({ attacker, target, weaponId, weaponRules, mode }) {
  if (!attacker.alive || attacker.knocked) {
    return { ok: false, violation: 'DEAD_SHOOTER', details: 'hit while dead/knocked' };
  }
  const rule = weaponRules[weaponId];
  if (!rule || !attacker.ownedWeapons.has(weaponId)) {
    return { ok: false, violation: 'UNAUTH_WEAPON', details: `hit with unowned ${weaponId}` };
  }
  if (!target || !target.alive || target.id === attacker.id) {
    return { ok: false, violation: null };
  }
  if (mode !== 'solo' && target.team === attacker.team) {
    return { ok: false, violation: 'FRIENDLY_FIRE_ATTEMPT', details: `teammate ${target.id}` };
  }

  const dx = target.x - attacker.x;
  const dz = target.z - attacker.z;
  const dist = Math.hypot(dx, dz);
  if (dist > rule.range + 18) {
    return {
      ok: false,
      violation: 'INVALID_HIT_RANGE',
      details: `${weaponId} dist=${dist.toFixed(1)}m max=${rule.range + 18}m`,
    };
  }

  // Aim-cone sanity check against server-tracked yaw (wide 75° allowance for latency / hip-fire turning!)
  if (dist > 6) {
    const expectedYaw = Math.atan2(-dx, -dz);
    const angleDiff = normalizeAngleDiff(attacker.yaw || 0, expectedYaw);
    if (angleDiff > 1.32) {
      return {
        ok: false,
        violation: 'INVALID_HIT_ANGLE',
        details: `yawDiff=${((angleDiff * 180) / Math.PI).toFixed(0)}deg dist=${dist.toFixed(1)}m`,
      };
    }
  }

  return { ok: true, rule, distance: dist };
}

/**
 * Validate pickup claim (prevents duplicate claims and extreme-range vacuum hacks).
 */
export function validatePickup({ player, lootId, claimedLoot, lx, lz, maxDist = 14 }) {
  if (lootId && claimedLoot.has(lootId)) {
    return { ok: false, violation: 'DUPLICATE_LOOT', details: `lootId=${lootId}` };
  }
  if (Number.isFinite(lx) && Number.isFinite(lz)) {
    const d = Math.hypot(lx - player.x, lz - player.z);
    if (d > maxDist && !(player.x === 0 && player.z === 0)) {
      return { ok: false, violation: 'LOOT_RANGE', details: `dist=${d.toFixed(1)}m max=${maxDist}m` };
    }
  }
  return { ok: true };
}

/**
 * Validate attachment usage against server-owned attachments.
 */
export function validateAttachment({ player, attachment }) {
  if (!attachment || attachment === 'iron') return { ok: true };
  if (!VALID_ATTACHMENTS.has(attachment)) {
    return { ok: false, violation: 'UNAUTH_ATTACHMENT', details: `invalid=${attachment}` };
  }
  if (!player.ownedAttachments?.has(attachment)) {
    return { ok: false, violation: 'UNAUTH_ATTACHMENT', details: `unowned=${attachment}` };
  }
  return { ok: true };
}

/**
 * Validate inventory actions (equip/drop/heal) against server-owned items.
 */
export function validateInventoryAction({ player, action, weaponId, attachment, amount }) {
  if (!player.alive) {
    return { ok: false, violation: 'INVALID_INVENTORY_ACTION', details: 'dead player inventory action' };
  }
  if (action === 'equip_weapon' || action === 'drop_weapon') {
    if (!weaponId || !player.ownedWeapons?.has(weaponId)) {
      return { ok: false, violation: 'UNAUTH_WEAPON', details: `${action} unowned ${weaponId}` };
    }
  } else if (action === 'equip_attachment') {
    return validateAttachment({ player, attachment });
  } else if (action === 'heal') {
    const amt = Number(amount);
    if (Number.isFinite(amt) && (amt < 0 || amt > 100)) {
      return { ok: false, violation: 'INVALID_INVENTORY_ACTION', details: `invalid heal amount=${amt}` };
    }
  }
  return { ok: true };
}

/**
 * Strict server-side vehicle speed & position validator per vehicle class.
 */
const VEHICLE_MAX_SPEEDS = {
  jeep: 38,
  suv: 40,
  pickup: 36,
  buggy: 44,
  motorcycle: 50,
  sports: 56,
  default: 48,
};

export function validateVehicleMovement({ player, nx, ny, nz, vehicleType = 'default', dt, worldBound = 565 }) {
  const safeX = clamp(num(nx, player.x), -worldBound, worldBound);
  const safeY = clamp(num(ny, player.y), -10, 180);
  const safeZ = clamp(num(nz, player.z), -worldBound, worldBound);
  if (player.x === 0 && player.z === 0) {
    return { ok: true, x: safeX, y: safeY, z: safeZ, violation: null, speed: 0 };
  }
  const safeDt = Math.max(0.016, Math.min(1.5, dt));
  const dist = Math.hypot(safeX - player.x, safeZ - player.z);
  const maxSpd = VEHICLE_MAX_SPEEDS[vehicleType] ?? VEHICLE_MAX_SPEEDS.default;
  const speed = dist / safeDt;
  if (dist > Math.max(58, maxSpd * safeDt + 32)) {
    return {
      ok: false,
      x: player.x,
      y: player.y,
      z: player.z,
      violation: 'TELEPORT',
      speed,
      details: `vehicle=${vehicleType} dist=${dist.toFixed(1)}m dt=${safeDt.toFixed(2)}s`,
    };
  }
  if (speed > maxSpd * 1.28 && dist > maxSpd * safeDt + 3.0) {
    return {
      ok: false,
      x: player.x,
      y: player.y,
      z: player.z,
      violation: 'VEHICLE_SPEED_HACK',
      speed,
      details: `vehicle=${vehicleType} speed=${speed.toFixed(1)}m/s max=${maxSpd}m/s`,
    };
  }
  return { ok: true, x: safeX, y: safeY, z: safeZ, violation: null, speed };
}
