// APEX ZONE — Server-Authoritative Live Events & Dynamic World Events System
// Pure Node.js (zero external deps): event templates, seasonal presets, seeded deterministic
// in-match spawning, objective validation, duplicate-safe rewards & cleanup.

import crypto from 'node:crypto';

export const EVENT_TYPES = [
  'supply_drop',
  'special_loot_zone',
  'military_convoy',
  'treasure_cache',
  'high_risk_zone',
  'emergency_supply',
  'vehicle_spawn',
];

export const VALID_MAPS = new Set(['green_island', 'desert_frontier', 'tropical_jungle', 'snow_valley']);

export const EVENT_TYPE_META = {
  supply_drop:       { title: 'SPECIAL SUPPLY DROP',     color: '#ef4444', radius: 18, durationSec: 95,  rewardXp: 140, rewardPoints: 50, rewardBp: 90,  objective: 'Collect the dropped supply crate' },
  special_loot_zone: { title: 'SPECIAL LOOT ZONE',       color: '#38bdf8', radius: 34, durationSec: 110, rewardXp: 120, rewardPoints: 40, rewardBp: 75,  objective: 'Enter the marked zone & grab high-tier gear' },
  military_convoy:   { title: 'MILITARY CONVOY',         color: '#f59e0b', radius: 28, durationSec: 120, rewardXp: 160, rewardPoints: 60, rewardBp: 110, objective: 'Secure convoy vehicles & weapon crates' },
  treasure_cache:    { title: 'TREASURE CACHE',          color: '#fbbf24', radius: 16, durationSec: 100, rewardXp: 180, rewardPoints: 75, rewardBp: 150, objective: 'Open the hidden gold cache before others' },
  high_risk_zone:    { title: 'HIGH-RISK COMBAT ZONE',   color: '#dc2626', radius: 44, durationSec: 75,  rewardXp: 150, rewardPoints: 65, rewardBp: 100, objective: 'Survive artillery strikes inside the red zone' },
  emergency_supply:  { title: 'EMERGENCY SUPPLY',        color: '#22c55e', radius: 18, durationSec: 80,  rewardXp: 100, rewardPoints: 35, rewardBp: 60,  objective: 'Retrieve urgent medical & armor supplies' },
  vehicle_spawn:     { title: 'VEHICLE SUPPLY DROP',     color: '#a855f7', radius: 22, durationSec: 120, rewardXp: 90,  rewardPoints: 30, rewardBp: 55,  objective: 'Claim a freshly deployed transport vehicle' },
};

export const SEASONAL_PRESETS = [
  {
    id: 'evt_winter_frost',
    name: 'WINTER FROST OPERATION',
    category: 'seasonal',
    type: 'supply_drop',
    seasonTheme: 'winter',
    weatherOverride: 'snow',
    mapIds: ['snow_valley', 'green_island'],
    description: 'Blizzard supply drops descend with arctic tactical gear and double survival bonuses.',
    enabled: true,
    startAt: 0, // Always eligible unless admin overrides
    endAt: 0,
    location: null, // Dynamic seeded
    reward: { xp: 200, eventPoints: 80, bp: 150, badge: 'FROST RUNNER', cosmeticId: 'chute_stealth' },
    objectives: [
      { id: 'obj_winter_visit', label: 'Visit a marked event zone', goal: 1, kind: 'visit_zone' },
      { id: 'obj_winter_drop', label: 'Secure a Special Supply Drop', goal: 1, kind: 'supply_drop' },
    ],
  },
  {
    id: 'evt_summer_heat',
    name: 'DESERT HEATWAVE',
    category: 'seasonal',
    type: 'military_convoy',
    seasonTheme: 'summer',
    weatherOverride: 'clear',
    mapIds: ['desert_frontier'],
    description: 'Scorching sands expose stranded military convoys and high-speed vehicle caches.',
    enabled: true,
    startAt: 0,
    endAt: 0,
    location: null,
    reward: { xp: 180, eventPoints: 70, bp: 130, badge: 'DUNE RAIDER', cosmeticId: 'title_scout' },
    objectives: [
      { id: 'obj_summer_convoy', label: 'Reach a Military Convoy', goal: 1, kind: 'visit_zone' },
      { id: 'obj_summer_loot', label: 'Collect special event supplies', goal: 1, kind: 'collect_loot' },
    ],
  },
  {
    id: 'evt_monsoon_storm',
    name: 'MONSOON RUSH',
    category: 'seasonal',
    type: 'high_risk_zone',
    seasonTheme: 'monsoon',
    weatherOverride: 'heavy_rain',
    mapIds: ['tropical_jungle', 'green_island'],
    description: 'Torrential storms blanket the island while emergency drops & danger zones intensify.',
    enabled: true,
    startAt: 0,
    endAt: 0,
    location: null,
    reward: { xp: 210, eventPoints: 85, bp: 160, badge: 'STORM SURVIVOR', cosmeticId: 'frame_amber' },
    objectives: [
      { id: 'obj_monsoon_survive', label: 'Survive inside a High-Risk Zone', goal: 1, kind: 'survive_zone' },
    ],
  },
  {
    id: 'evt_festival_lights',
    name: 'APEX LANTERN FESTIVAL',
    category: 'seasonal',
    type: 'treasure_cache',
    seasonTheme: 'festival',
    weatherOverride: 'sunset',
    mapIds: ['green_island', 'desert_frontier', 'tropical_jungle', 'snow_valley'],
    description: 'Golden sunset lantern beacons reveal hidden Treasure Caches across all battlegrounds.',
    enabled: true,
    startAt: 0,
    endAt: 0,
    location: null,
    reward: { xp: 250, eventPoints: 100, bp: 220, badge: 'FESTIVAL CHAMPION', cosmeticId: 'chute_solar' },
    objectives: [
      { id: 'obj_fest_cache', label: 'Open a Treasure Cache', goal: 1, kind: 'collect_loot' },
      { id: 'obj_fest_combat', label: 'Participate in 2 live events', goal: 2, kind: 'participate' },
    ],
  },
];

export function makeDefaultEventConfigs(now = Date.now()) {
  return SEASONAL_PRESETS.map((p) => ({
    ...p,
    objectives: p.objectives.map((o) => ({ ...o })),
    reward: { ...p.reward },
    updatedAt: now,
  }));
}

function seededRand(seed) {
  let s = (Math.floor(Number(seed) || 1) >>> 0) || 1337;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function isEventScheduleActive(cfg, mapId = '', now = Date.now()) {
  if (!cfg || !cfg.enabled) return false;
  if (cfg.startAt > 0 && now < cfg.startAt) return false;
  if (cfg.endAt > 0 && now >= cfg.endAt) return false;
  if (mapId && Array.isArray(cfg.mapIds) && cfg.mapIds.length > 0 && !cfg.mapIds.includes(mapId)) {
    return false;
  }
  return true;
}

export function sanitizeEventConfig(raw, existingId = '') {
  const type = EVENT_TYPES.includes(raw?.type) ? raw.type : 'supply_drop';
  const id = (existingId || String(raw?.id || `evt_${crypto.randomBytes(4).toString('hex')}`))
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 36);
  const mapIds = Array.isArray(raw?.mapIds)
    ? raw.mapIds.filter((m) => VALID_MAPS.has(m))
    : ['green_island', 'desert_frontier', 'tropical_jungle', 'snow_valley'];
  const loc =
    raw?.location && Number.isFinite(Number(raw.location.x)) && Number.isFinite(Number(raw.location.z))
      ? {
          x: clamp(Math.round(Number(raw.location.x)), -420, 420),
          z: clamp(Math.round(Number(raw.location.z)), -420, 420),
        }
      : null;
  const meta = EVENT_TYPE_META[type];
  return {
    id,
    name: String(raw?.name || meta.title).replace(/[<>]/g, '').trim().slice(0, 48) || meta.title,
    category: ['seasonal', 'scheduled', 'special'].includes(raw?.category) ? raw.category : 'scheduled',
    type,
    seasonTheme: ['none', 'winter', 'summer', 'monsoon', 'festival'].includes(raw?.seasonTheme) ? raw.seasonTheme : 'none',
    weatherOverride: String(raw?.weatherOverride || '').replace(/[^a-z_]/g, '').slice(0, 24),
    mapIds: mapIds.length > 0 ? mapIds : ['green_island'],
    description: String(raw?.description || meta.objective).replace(/[<>]/g, '').trim().slice(0, 200),
    enabled: raw?.enabled !== false,
    startAt: Math.max(0, Number(raw?.startAt) || 0),
    endAt: Math.max(0, Number(raw?.endAt) || 0),
    location: loc,
    reward: {
      xp: clamp(Math.round(Number(raw?.reward?.xp) || meta.rewardXp), 0, 2000),
      eventPoints: clamp(Math.round(Number(raw?.reward?.eventPoints) || meta.rewardPoints), 0, 500),
      bp: clamp(Math.round(Number(raw?.reward?.bp) || meta.rewardBp), 0, 2000),
      badge: String(raw?.reward?.badge || '').replace(/[<>]/g, '').trim().slice(0, 32),
      cosmeticId: String(raw?.reward?.cosmeticId || '').replace(/[^a-z0-9_]/g, '').slice(0, 32),
    },
    objectives: Array.isArray(raw?.objectives) && raw.objectives.length > 0
      ? raw.objectives.slice(0, 4).map((o, i) => ({
          id: String(o.id || `${id}_obj_${i}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36),
          label: String(o.label || meta.objective).replace(/[<>]/g, '').trim().slice(0, 80),
          goal: clamp(Math.round(Number(o.goal) || 1), 1, 20),
          kind: ['visit_zone', 'collect_loot', 'supply_drop', 'survive_zone', 'participate', 'combat_kill'].includes(o.kind)
            ? o.kind
            : 'participate',
        }))
      : [{ id: `${id}_obj_0`, label: meta.objective, goal: 1, kind: 'participate' }],
    updatedAt: Date.now(),
  };
}

/**
 * Deterministically spawn a playable in-match world event instance inside the safe zone.
 */
export function createMatchEventInstance({
  type,
  config = null,
  seed = 1,
  zoneCx = 0,
  zoneCz = 0,
  zoneRadius = 260,
  now = Date.now(),
  seq = 1,
}) {
  const safeType = EVENT_TYPES.includes(type) ? type : 'supply_drop';
  const meta = EVENT_TYPE_META[safeType];
  const rng = seededRand(seed + seq * 7919);

  let x = 0;
  let z = 0;
  if (config?.location) {
    x = config.location.x;
    z = config.location.z;
  } else {
    const angle = rng() * Math.PI * 2;
    const dist = Math.sqrt(rng()) * Math.min(200, Math.max(40, zoneRadius * 0.55));
    x = clamp(Math.round(zoneCx + Math.cos(angle) * dist), -420, 420);
    z = clamp(Math.round(zoneCz + Math.sin(angle) * dist), -420, 420);
  }

  return {
    instanceId: `wevt_${seq}_${(seed >>> 0).toString(16).slice(0, 5)}`,
    configId: config?.id || '',
    type: safeType,
    title: config?.name || meta.title,
    description: config?.description || meta.objective,
    objective: meta.objective,
    color: meta.color,
    seasonTheme: config?.seasonTheme || 'none',
    x,
    z,
    radius: meta.radius,
    startedAt: now,
    expiresAt: now + meta.durationSec * 1000,
    durationSec: meta.durationSec,
    state: 'active', // 'active' | 'claimed' | 'expired'
    claimedBy: [],   // accountIds/playerIds that already collected unique crate/reward
    visitedBy: [],
    reward: config?.reward ? { ...config.reward } : {
      xp: meta.rewardXp,
      eventPoints: meta.rewardPoints,
      bp: meta.rewardBp,
      badge: '',
      cosmeticId: '',
    },
  };
}

/**
 * Validate and grant an in-match event reward cleanly on the server (duplicate-proof + range checked).
 */
export function validateAndClaimEventReward({
  event,
  account,
  player,
  action = 'collect_loot',
  maxRangeBuffer = 24,
  now = Date.now(),
}) {
  if (!event || event.state === 'expired' || now >= event.expiresAt) {
    return { ok: false, error: 'Event has already expired.' };
  }
  const actorKey = account?.accountId || player?.id || '';
  if (!actorKey) return { ok: false, error: 'Invalid player.' };

  // Unique single-claim crate events (supply drop / treasure cache / emergency supply)
  const isUniqueCrate = event.type === 'supply_drop' || event.type === 'treasure_cache' || event.type === 'emergency_supply';
  if (action === 'collect_loot' && isUniqueCrate && event.claimedBy.length > 0) {
    return { ok: false, duplicate: true, error: 'Event supplies already claimed by another player.' };
  }
  if (event.claimedBy.includes(actorKey)) {
    return { ok: false, duplicate: true, error: 'Event reward already claimed.' };
  }

  // Distance validation when player coordinates are present
  if (player && Number.isFinite(player.x) && Number.isFinite(player.z) && !(player.x === 0 && player.z === 0)) {
    const dist = Math.hypot(player.x - event.x, player.z - event.z);
    if (dist > event.radius + maxRangeBuffer) {
      return { ok: false, error: 'Too far from event location.' };
    }
  }

  event.claimedBy.push(actorKey);
  if (isUniqueCrate && action === 'collect_loot') {
    event.state = 'claimed';
  }

  if (account) {
    account.eventPoints = (account.eventPoints || 0) + (event.reward.eventPoints || 0);
    account.xp = (account.xp || 0) + (event.reward.xp || 0);
    account.bp = (account.bp || 0) + (event.reward.bp || 0);
    account.eventBadges ||= [];
    if (event.reward.badge && !account.eventBadges.includes(event.reward.badge)) {
      account.eventBadges.push(event.reward.badge);
    }
    account.unlockedCosmetics ||= [];
    if (event.reward.cosmeticId && !account.unlockedCosmetics.includes(event.reward.cosmeticId)) {
      account.unlockedCosmetics.push(event.reward.cosmeticId);
    }
    account.completedEventHistory ||= [];
    account.completedEventHistory.unshift({
      instanceId: event.instanceId,
      title: event.title,
      type: event.type,
      completedAt: now,
      rewardXp: event.reward.xp || 0,
      rewardPoints: event.reward.eventPoints || 0,
      rewardBp: event.reward.bp || 0,
    });
    if (account.completedEventHistory.length > 40) {
      account.completedEventHistory.length = 40;
    }
  }

  return {
    ok: true,
    reward: event.reward,
    eventState: event.state,
  };
}
