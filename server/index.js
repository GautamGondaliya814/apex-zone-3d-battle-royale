// APEX ZONE — Server-Authoritative WebSocket Multiplayer Server (v3.0)
// Features:
//   - Unique rooms (Quick Match, Create Room, Join by Room Code), up to 20 human players per match
//   - Solo / Duo / Squad team management, Casual & Ranked queues, SBMM & team rank-spread protection
//   - Server-authoritative health, armor, ammo, weapons, attachments, movement, damage, kills & match results
//   - Anti-Cheat engine: lag-tolerant speed/teleport checks, fire-rate, ammo/reload, aim-cone & range,
//     loot dedupe & range, action rate limiting, suspicion scoring & decay (NO auto-permaban!)
//   - 8 Competitive Ranks (Bronze..Master), 5 Leaderboards (global/regional/friends/weekly/seasonal)
//   - Configurable Seasons with soft resets & duplicate-claim-proof rewards
//   - Player Reporting & ADMIN_KEY-protected Admin Review interface
//   - Persistent atomic JSON store (server/data/db.json) + HTTP /health, /api/leaderboard, /api/season

import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { GameStore } from './store.js';
import {
  TournamentManager,
  publicCustomMatchConfig,
  sanitizeCustomMatchConfig,
  verifyPassword,
} from './tournaments.js';
import {
  awardAccountXp,
  calculateMatchXp,
  claimDailyLoginReward,
  claimMissionReward,
  ensureAccountProgression,
  equipOrUnlockCosmetic,
  unlockAchievements,
} from './progression.js';
import {
  RANKS,
  VALID_MATCH_TYPES,
  VALID_REGIONS,
  buildLeaderboard,
  calculateMatchRewards,
  calculateRankDelta,
  canJoinRankedTeam,
  findBestRankedRoom,
  getIsoWeekKey,
  getRankForRp,
} from './ranked.js';
import {
  ActionRateLimiter,
  applySuspicion,
  decaySuspicion,
  validateAttachment,
  validateHit,
  validateInventoryAction,
  validateMovement,
  validatePickup,
  validateReload,
  validateShot,
  validateVehicleMovement,
} from './antiCheat.js';
import {
  NonceGuard,
  isOriginAllowed,
  parseAllowedOrigins,
  sanitizeText,
} from './security.js';
import {
  EVENT_TYPES,
  createMatchEventInstance,
  isEventScheduleActive,
  validateAndClaimEventReward,
} from './events.js';

const PORT = Number(process.env.PORT || 8081);
const MAX_PLAYERS = 20;
const WORLD_BOUND = 565;
const RECONNECT_GRACE_MS = 45_000;
const TICK_RATE_MS = 50; // 20 Hz
const MAX_MSG_BYTES = 4096;
const MAX_MSGS_PER_SEC = 95;

// Admin key from environment or ephemeral random key generated per boot (never hardcoded!)
const ADMIN_KEY = process.env.ADMIN_KEY && process.env.ADMIN_KEY.length >= 8
  ? process.env.ADMIN_KEY
  : crypto.randomBytes(16).toString('hex');
const IS_EPHEMERAL_ADMIN_KEY = !(process.env.ADMIN_KEY && process.env.ADMIN_KEY.length >= 8);

function verifyAdminKey(provided) {
  if (typeof provided !== 'string' || provided.length < 8) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(ADMIN_KEY);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Canonical server-side weapon rules (clients CANNOT override damage, fire rate, or reload time!)
const WEAPON_RULES = {
  m416:     { damage: 28, headshotMult: 2.1,  limbMult: 0.72, fireRate: 10.5, magSize: 30, range: 265, reloadTime: 2.1 },
  akm:      { damage: 36, headshotMult: 2.15, limbMult: 0.72, fireRate: 8.6,  magSize: 30, range: 250, reloadTime: 2.3 },
  kar98k:   { damage: 86, headshotMult: 2.5,  limbMult: 0.72, fireRate: 0.9,  magSize: 5,  range: 430, reloadTime: 2.9 },
  sks:      { damage: 53, headshotMult: 2.35, limbMult: 0.72, fireRate: 3.5,  magSize: 10, range: 350, reloadTime: 2.4 },
  s12k:     { damage: 22, headshotMult: 1.5,  limbMult: 0.72, fireRate: 2.7,  magSize: 8,  range: 52,  reloadTime: 2.5 },
  ump45:    { damage: 23, headshotMult: 1.8,  limbMult: 0.72, fireRate: 11.8, magSize: 28, range: 145, reloadTime: 1.8 },
  m249:     { damage: 31, headshotMult: 1.95, limbMult: 0.72, fireRate: 12.2, magSize: 100, range: 255, reloadTime: 4.1 },
  p92:      { damage: 18, headshotMult: 1.8,  limbMult: 0.72, fireRate: 5.5,  magSize: 15, range: 100, reloadTime: 1.5 },
  revolver: { damage: 44, headshotMult: 2.1,  limbMult: 0.72, fireRate: 2.5,  magSize: 7,  range: 125, reloadTime: 2.1 },
  knife:    { damage: 58, headshotMult: 1.6,  limbMult: 0.85, fireRate: 2.5,  magSize: 999, range: 4.5, reloadTime: 0.4 },
};

const FORBIDDEN_CLIENT_EVENTS = new Set([
  'set_xp', 'claim_xp', 'add_xp', 'set_bp', 'add_bp', 'set_rank', 'set_rp', 'add_rp', 'grant_weapon', 'set_hp',
  'set_level', 'set_season_xp', 'grant_cosmetic', 'reset_daily',
  'submit_match_result', 'set_inventory', 'add_item', 'set_admin', 'bypass_auth',
  'set_verified', 'set_email_verified', 'force_win', 'set_kills',
]);
const ALLOWED_ORIGINS = parseAllowedOrigins();
const FORCE_HTTPS = process.env.FORCE_HTTPS === '1';
const DEV_RESET_PREVIEW = process.env.NODE_ENV !== 'production' || process.env.DEV_RESET_PREVIEW === '1';
const MAX_HTTP_BODY_BYTES = 16 * 1024;
const nonceGuard = new NonceGuard();

const VALID_STANCES = new Set(['stand', 'crouch', 'prone']);
const VALID_MODES = new Set(['solo', 'duo', 'squad']);
const VALID_MAPS = new Set(['green_island', 'desert_frontier', 'tropical_jungle', 'snow_valley']);
const VALID_CHARS = new Set(['max', 'luna', 'kai', 'maya', 'leo']);

const ZONE_PHASES = [
  { wait: 42, shrink: 40, radius: 340, dps: 2.0 },
  { wait: 35, shrink: 35, radius: 210, dps: 4.5 },
  { wait: 30, shrink: 30, radius: 120, dps: 8.0 },
  { wait: 25, shrink: 25, radius: 58, dps: 12.5 },
  { wait: 20, shrink: 22, radius: 22, dps: 19.0 },
  { wait: 15, shrink: 20, radius: 0, dps: 28.0 },
];

const store = new GameStore();
const tournaments = new TournamentManager(store);
const rateLimiter = new ActionRateLimiter();
const rooms = new Map();
const tokenIndex = new Map(); // sessionToken -> { roomId, playerId }

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function teamSizeForMode(mode) {
  return mode === 'solo' ? 1 : mode === 'duo' ? 2 : 4;
}

function autoAssignTeam(room, candidateRp = 1000) {
  const maxPerTeam = teamSizeForMode(room.mode);
  const teams = new Map();
  for (const p of room.players.values()) {
    if (!teams.has(p.team)) teams.set(p.team, []);
    teams.get(p.team).push(p.rp ?? 1000);
  }
  for (let t = 1; t <= MAX_PLAYERS; t++) {
    const members = teams.get(t) || [];
    if (members.length < maxPerTeam) {
      if (room.matchType === 'ranked' && members.length > 0) {
        if (!canJoinRankedTeam(members, candidateRp).ok) continue;
      }
      return t;
    }
  }
  return 1;
}

function createRoom(roomId, mode = 'squad', hostId = null, matchType = 'casual', mapId = 'green_island', customConfig = null) {
  const safeCfg = customConfig ? sanitizeCustomMatchConfig({ ...customConfig, mode: customConfig.mode || mode, mapId: customConfig.mapId || mapId }) : null;
  const resolvedMode = safeCfg ? safeCfg.mode : (VALID_MODES.has(mode) ? mode : 'squad');
  const resolvedMap = safeCfg ? safeCfg.mapId : (VALID_MAPS.has(mapId) ? mapId : 'green_island');
  const room = {
    id: roomId,
    matchId: 'm_' + crypto.randomBytes(5).toString('hex'),
    mode: resolvedMode,
    mapId: resolvedMap,
    matchType: safeCfg ? 'custom' : (VALID_MATCH_TYPES.has(matchType) ? matchType : 'casual'),
    customConfig: safeCfg,
    maxPlayers: safeCfg ? safeCfg.maxPlayers : MAX_PLAYERS,
    state: 'lobby', // 'lobby' | 'playing' | 'ended'
    hostId,
    seed: Math.floor(Math.random() * 1_000_000_000),
    players: new Map(),
    spectators: new Map(),
    killFeed: [],
    totalKills: 0,
    claimedLoot: new Set(),
    destroyedEnv: new Set(),
    createdAt: Date.now(),
    matchStartTime: 0,
    avgLobbyRp: 1000,
    airdropSent: false,
    zone: {
      phaseIndex: 0,
      state: 'waiting',
      timer: ZONE_PHASES[0].wait,
      cx: 0,
      cz: 0,
      radius: 520,
      nextCx: (Math.random() - 0.5) * 180,
      nextCz: (Math.random() - 0.5) * 180,
      nextRadius: ZONE_PHASES[0].radius,
    },
    dirty: false,
  };
  rooms.set(roomId, room);
  return room;
}

function serializePlayer(p) {
  return {
    id: p.id,
    playerId: p.playerId,
    name: p.name,
    team: p.team,
    rank: getRankForRp(p.rp ?? 1000).name,
    rp: Math.round(p.rp ?? 1000),
    characterId: p.characterId,
    x: Number(p.x.toFixed(2)),
    y: Number(p.y.toFixed(2)),
    z: Number(p.z.toFixed(2)),
    yaw: Number(p.yaw.toFixed(3)),
    pitch: Number(p.pitch.toFixed(3)),
    stance: p.stance,
    moveSpeed: Number(p.moveSpeed.toFixed(2)),
    forwardRatio: Number(p.forwardRatio.toFixed(2)),
    strafeRatio: Number(p.strafeRatio.toFixed(2)),
    isAiming: p.isAiming,
    isDropping: p.isDropping,
    hasParachute: p.hasParachute,
    unarmed: p.unarmed,
    weaponId: p.weaponId,
    inVehicle: p.inVehicle,
    hp: Math.round(p.hp),
    armor: Math.round(p.armor),
    alive: p.alive,
    knocked: p.knocked,
    kills: p.kills,
    disconnected: p.disconnected,
    isHost: p.isHost,
    ready: !!p.ready,
  };
}

function sendJson(ws, obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch { /* ignore */ }
  }
}

function broadcast(room, payload, excludeId = null, includeSpectators = true) {
  const raw = JSON.stringify(payload);
  for (const [id, p] of room.players) {
    if (id !== excludeId && !p.disconnected && p.ws && p.ws.readyState === 1) {
      try { p.ws.send(raw); } catch { /* ignore */ }
    }
  }
  if (includeSpectators && room.spectators) {
    for (const s of room.spectators.values()) {
      if (s.ws && s.ws.readyState === 1) {
        try { s.ws.send(raw); } catch { /* ignore */ }
      }
    }
  }
}

function getRoomTeamsAlive(room) {
  const set = new Set();
  for (const p of room.players.values()) {
    if (p.alive) set.add(room.mode === 'solo' ? p.id : p.team);
  }
  return set.size;
}

function serializeRoomSummary(room) {
  return {
    roomId: room.id,
    matchId: room.matchId,
    name: room.customConfig?.name || `${room.matchType.toUpperCase()} ${room.id}`,
    mode: room.mode,
    mapId: room.mapId,
    matchType: room.matchType,
    state: room.state,
    playerCount: room.players.size,
    aliveCount: [...room.players.values()].filter((p) => p.alive).length,
    teamsAlive: getRoomTeamsAlive(room),
    totalKills: room.totalKills || 0,
    maxPlayers: room.maxPlayers || MAX_PLAYERS,
    spectatorCount: room.spectators ? room.spectators.size : 0,
    hasPassword: !!room.customConfig?.hasPassword,
    isPrivate: !!room.customConfig?.isPrivate,
    allowSpectators: room.customConfig ? room.customConfig.allowSpectators !== false : true,
    customConfig: publicCustomMatchConfig(room.customConfig),
    matchTimeSec: room.matchStartTime > 0 ? Math.max(0, Math.round((Date.now() - room.matchStartTime) / 1000)) : 0,
    createdAt: room.createdAt,
  };
}

function broadcastSpectators(room) {
  if (!room.spectators || room.spectators.size === 0) return;
  const alivePlayers = [...room.players.values()].filter((p) => p.alive);
  const teamsAlive = getRoomTeamsAlive(room);
  const matchTimeSec = room.matchStartTime > 0 ? Math.max(0, Math.round((Date.now() - room.matchStartTime) / 1000)) : 0;

  for (const s of room.spectators.values()) {
    if (!s.ws || s.ws.readyState !== 1) continue;
    // Permission-scoped info: observers with admin/organizer rights get full player list & positions;
    // standard eliminated spectators see alive targets, team, HP, kills, weapon, and public kill feed.
    const fullAccess = !!s.isAdmin || (s.accountId && room.customConfig?.tournamentId && tournaments.getById(room.customConfig.tournamentId)?.organizerId === s.accountId);
    const list = fullAccess ? [...room.players.values()] : alivePlayers;
    sendJson(s.ws, {
      type: 'spectator_snapshot',
      roomId: room.id,
      matchId: room.matchId,
      state: room.state,
      mode: room.mode,
      mapId: room.mapId,
      aliveCount: alivePlayers.length,
      teamsAlive,
      totalKills: room.totalKills || 0,
      matchTimeSec,
      spectatorCount: room.spectators.size,
      fullAccess: !!fullAccess,
      zone: room.zone,
      killFeed: (room.killFeed || []).slice(0, 10),
      targetId: s.targetId,
      cameraMode: s.cameraMode,
      players: list.map(serializePlayer),
    });
  }
}

function clearRoomCountdown(room) {
  if (!room) return;
  if (room.countdownInterval) {
    clearInterval(room.countdownInterval);
    room.countdownInterval = null;
  }
  room.countdownEndAt = 0;
}

function maybeStartReadyCountdown(room) {
  if (!room || room.state !== 'lobby') { clearRoomCountdown(room); return; }
  const connected = [...room.players.values()].filter((p) => !p.disconnected);
  const allReady = connected.length > 0 && connected.every((p) => p.ready);
  if (!allReady) {
    if (room.countdownEndAt > 0) {
      clearRoomCountdown(room);
      broadcastRoomState(room);
    }
    return;
  }
  if (room.countdownEndAt > 0) return; // never start duplicate countdowns!
  room.countdownEndAt = Date.now() + 5000;
  broadcastRoomState(room);
  room.countdownInterval = setInterval(() => {
    if (room.state !== 'lobby') { clearRoomCountdown(room); return; }
    const stillConnected = [...room.players.values()].filter((p) => !p.disconnected);
    if (stillConnected.length === 0 || !stillConnected.every((p) => p.ready)) {
      clearRoomCountdown(room);
      broadcastRoomState(room);
      return;
    }
    if (Date.now() >= room.countdownEndAt) {
      clearRoomCountdown(room);
      startRoomMatch(room, Date.now());
    } else {
      broadcastRoomState(room);
    }
  }, 1000);
}

function broadcastRoomState(room) {
  const connected = [...room.players.values()].filter((p) => !p.disconnected);
  const readyCount = connected.filter((p) => p.ready).length;
  const countdownSec = room.countdownEndAt > 0 ? Math.max(0, Math.ceil((room.countdownEndAt - Date.now()) / 1000)) : 0;
  broadcast(room, {
    type: 'room_state',
    roomId: room.id,
    matchId: room.matchId,
    mode: room.mode,
    mapId: room.mapId,
    matchType: room.matchType,
    state: room.state,
    hostId: room.hostId,
    maxPlayers: room.maxPlayers || MAX_PLAYERS,
    spectatorCount: room.spectators ? room.spectators.size : 0,
    teamsAlive: getRoomTeamsAlive(room),
    totalKills: room.totalKills || 0,
    readyCount,
    countdownSec,
    customConfig: publicCustomMatchConfig(room.customConfig),
    players: [...room.players.values()].map(serializePlayer),
  });
}

function startRoomMatch(room, now = Date.now()) {
  if (!room || room.state !== 'lobby') return;
  clearRoomCountdown(room);
  room.state = 'playing';
  room.matchId = 'm_' + crypto.randomBytes(5).toString('hex');
  room.matchStartTime = now;
  room.airdropSent = false;
  room.activeEvents = [];
  room.completedEvents = [];
  room.eventSeq = 0;
  room.nextEventAt = now + 28_000;
  room.totalKills = 0;
  room.killFeed = [];
  room.claimedLoot.clear();
  room.destroyedEnv.clear();

  let rpSum = 0;
  for (const p of room.players.values()) {
    rpSum += p.rp ?? 1000;
    p.hp = 100;
    p.armor = 0;
    p.alive = true;
    p.knocked = false;
    p.kills = 0;
    p.damageDealt = 0;
    p.resultFinalized = false;
    p.unarmed = true;
    p.ownedWeapons.clear();
    p.ownedAttachments.clear();
    p.mags = {};
    p.moveCredit = 6.0;
    p.lastShotAt = 0;
    p.lastReloadAt = 0;
    p.isDropping = true;
  }
  room.avgLobbyRp = room.players.size > 0 ? rpSum / room.players.size : 1000;

  const zoneMult = room.customConfig?.zoneSpeedMult ?? 1.0;
  room.zone = {
    phaseIndex: 0,
    state: 'waiting',
    timer: Math.max(8, ZONE_PHASES[0].wait / zoneMult),
    cx: 0,
    cz: 0,
    radius: 520,
    nextCx: (Math.random() - 0.5) * 180,
    nextCz: (Math.random() - 0.5) * 180,
    nextRadius: ZONE_PHASES[0].radius,
  };

  const humanCount = room.players.size;
  const maxP = room.maxPlayers || MAX_PLAYERS;
  const botFill = room.customConfig ? room.customConfig.botFill : true;
  const botCount = botFill ? Math.max(0, maxP - humanCount) : 0;
  broadcast(room, {
    type: 'match_started',
    roomId: room.id,
    matchId: room.matchId,
    mode: room.mode,
    mapId: room.mapId,
    matchType: room.matchType,
    seed: room.seed,
    humanCount,
    botCount,
    customConfig: publicCustomMatchConfig(room.customConfig),
    zone: room.zone,
  });
  broadcastRoomState(room);
  console.log(`[MATCH START] ${room.matchType.toUpperCase()} ${room.matchId}: ${humanCount} humans + ${botCount} AI bots`);
}

function forceEndRoomMatch(room, reason = 'Match ended by admin.') {
  if (!room || room.state === 'ended') return;
  room.state = 'ended';
  const sorted = [...room.players.values()].sort((a, b) => (b.alive ? 1 : 0) - (a.alive ? 1 : 0) || b.kills - a.kills);
  sorted.forEach((p, idx) => {
    if (!p.resultFinalized) finalizePlayerMatchResult(room, p, idx + 1);
  });
  broadcast(room, { type: 'match_force_ended', roomId: room.id, reason });
  broadcastRoomState(room);
  broadcastSpectators(room);
}

function flagViolation(player, room, code, details = '', customPoints = null) {
  const acc = player?.accountId ? store.getAccountById(player.accountId) : null;
  const res = acc ? applySuspicion(acc, code, customPoints) : { score: 0, points: customPoints ?? 10, escalatedTo: null };
  store.recordIncident({
    matchId: room?.matchId || '',
    roomId: room?.id || '',
    accountId: player?.accountId || '',
    playerId: player?.playerId || '',
    playerName: player?.name || '',
    code,
    points: res.points,
    details,
  });
  store.recordSecurityEvent({
    category: code.includes('HIT') || code.includes('SPEED') || code.includes('TELEPORT') || code.includes('AMMO') || code.includes('FIRE_RATE') || code.includes('INVENTORY') || code.includes('MATCH_RESULT') ? 'validation' : 'anticheat',
    severity: res.escalatedTo === 'suspended' ? 'critical' : res.points >= 20 ? 'high' : 'warn',
    code,
    accountId: player?.accountId || '',
    playerId: player?.playerId || '',
    playerName: player?.name || '',
    details,
  });
  if (res.escalatedTo === 'suspended' && player?.ws) {
    sendJson(player.ws, {
      type: 'anticheat_warning',
      severity: 'suspended',
      code,
      message: 'Account temporarily suspended pending fair-play review.',
    });
    console.warn(`[ANTICHEAT] Suspended ${player.name} (${player.playerId}) score=${res.score} code=${code}`);
  } else if (res.escalatedTo === 'flagged' && player?.ws) {
    sendJson(player.ws, {
      type: 'anticheat_warning',
      severity: 'flagged',
      code,
      message: 'Unusual gameplay activity detected and logged for review.',
    });
  }
}

function finalizePlayerMatchResult(room, p, placement) {
  if (p.resultFinalized) return;
  p.resultFinalized = true;
  const acc = store.getAccountById(p.accountId);
  if (!acc) return;

  ensureAccountProgression(acc);
  const survivedSec = Math.max(0, Math.round((Date.now() - room.matchStartTime) / 1000));
  const rankRes = calculateRankDelta({
    placement,
    total: MAX_PLAYERS,
    kills: p.kills,
    damage: p.damageDealt || 0,
    survivedSec,
    currentRp: acc.rp,
    avgLobbyRp: room.avgLobbyRp,
    matchType: room.matchType,
  });
  const rew = calculateMatchRewards({
    placement,
    total: MAX_PLAYERS,
    kills: p.kills,
    damage: p.damageDealt || 0,
    survivedSec,
    matchType: room.matchType,
  });
  const serverXp = calculateMatchXp({
    placement,
    total: MAX_PLAYERS,
    kills: p.kills,
    assists: p.assists || 0,
    damage: p.damageDealt || 0,
    survivedSec,
  });

  acc.matches++;
  if (placement === 1) acc.wins++;
  else acc.deaths = (acc.deaths || 0) + 1;
  acc.kills += p.kills;
  acc.assists = (acc.assists || 0) + (p.assists || 0);
  acc.headshots = (acc.headshots || 0) + (p.headshots || 0);
  acc.totalSurvivedSec = (acc.totalSurvivedSec || 0) + survivedSec;
  acc.placementSum = (acc.placementSum || 0) + placement;
  acc.bestPlacement = Math.min(acc.bestPlacement || 20, placement);
  acc.totalDamage += Math.round(p.damageDealt || 0);
  acc.rp = rankRes.newRp;
  acc.peakRp = Math.max(acc.peakRp || 0, rankRes.newRp);
  acc.rank = rankRes.newRank;
  acc.bp += rew.bpEarned;
  awardAccountXp(acc, Math.max(rew.xpEarned, serverXp));

  // Update server-time daily & weekly missions
  for (const m of acc.missions?.list || []) {
    if (m.claimed) continue;
    if (m.id === 'd_play3') m.progress = Math.min(m.goal, m.progress + 1);
    else if (m.id === 'd_kills' || m.id === 'w_kills') m.progress = Math.min(m.goal, m.progress + p.kills);
    else if (m.id === 'd_damage') m.progress = Math.min(m.goal, m.progress + Math.round(p.damageDealt || 0));
    else if (m.id === 'd_survive') m.progress = Math.min(m.goal, m.progress + survivedSec);
    else if (m.id === 'w_top5' && placement <= 5) m.progress = Math.min(m.goal, m.progress + 1);
    else if (m.id === 'w_win' && placement === 1) m.progress = Math.min(m.goal, m.progress + 1);
  }
  unlockAchievements(acc);

  // Update season stats
  const seasonId = store.data.season.id;
  if (!acc.seasonStats || acc.seasonStats.seasonId !== seasonId) {
    acc.seasonStats = { seasonId, rp: acc.rp, peakRp: acc.rp, wins: 0, kills: 0, matches: 0 };
  }
  acc.seasonStats.rp = acc.rp;
  acc.seasonStats.peakRp = Math.max(acc.seasonStats.peakRp || 0, acc.rp);
  acc.seasonStats.matches++;
  acc.seasonStats.kills += p.kills;
  if (placement === 1) acc.seasonStats.wins++;

  // Update weekly stats
  const wk = getIsoWeekKey();
  if (!acc.weekly || acc.weekly.weekKey !== wk) {
    acc.weekly = { weekKey: wk, rpGained: 0, wins: 0, kills: 0, matches: 0 };
  }
  acc.weekly.matches++;
  acc.weekly.kills += p.kills;
  acc.weekly.rpGained += rankRes.rpDelta;
  if (placement === 1) acc.weekly.wins++;

  acc.matchHistory.unshift({
    matchId: room.matchId,
    matchType: room.matchType,
    date: new Date().toISOString().slice(0, 10),
    placement,
    total: MAX_PLAYERS,
    kills: p.kills,
    damage: Math.round(p.damageDealt || 0),
    survivedSec,
    rpDelta: rankRes.rpDelta,
    xpEarned: rew.xpEarned,
    bpEarned: rew.bpEarned,
  });
  if (acc.matchHistory.length > 20) acc.matchHistory.length = 20;

  p.rp = acc.rp;
  store.scheduleSave();

  sendJson(p.ws, {
    type: 'match_result',
    matchId: room.matchId,
    matchType: room.matchType,
    placement,
    total: MAX_PLAYERS,
    kills: p.kills,
    damage: Math.round(p.damageDealt || 0),
    survivedSec,
    rpDelta: rankRes.rpDelta,
    newRp: rankRes.newRp,
    oldRank: rankRes.oldRank,
    newRank: rankRes.newRank,
    promoted: rankRes.promoted,
    demoted: rankRes.demoted,
    xpEarned: rew.xpEarned,
    bpEarned: rew.bpEarned,
    profile: store.publicProfile(acc),
  });
}

function checkRoomMatchEnd(room) {
  if (room.state !== 'playing') return;
  const alive = [...room.players.values()].filter((p) => p.alive);
  if (room.players.size >= 2 && alive.length <= 1) {
    room.state = 'ended';
    if (alive.length === 1) {
      finalizePlayerMatchResult(room, alive[0], 1);
    }
    // Auto-record tournament bracket match outcome if linked
    const cfg = room.customConfig;
    if (cfg?.tournamentId && cfg.bracketMatchId && cfg.roundIndex >= 0 && alive.length === 1) {
      const trn = tournaments.getById(cfg.tournamentId);
      if (trn && trn.teams.length >= 2) {
        const winName = alive[0].name.toLowerCase();
        const winTeam = trn.teams.find((t) =>
          t.name.toLowerCase() === winName ||
          t.captainName.toLowerCase() === winName ||
          t.members.some((m) => m.playerId === alive[0].playerId)
        );
        if (winTeam) {
          tournaments.recordMatchResult({
            tournamentId: cfg.tournamentId,
            roundIndex: cfg.roundIndex,
            matchId: cfg.bracketMatchId,
            winnerTeamId: winTeam.id,
            killsA: alive[0].kills,
            killsB: 0,
            isAdmin: true,
          });
        }
      }
    }
    broadcastRoomState(room);
    broadcastSpectators(room);
  }
}

function migrateHost(room) {
  const cur = room.players.get(room.hostId);
  if (cur && !cur.disconnected) return;
  for (const p of room.players.values()) {
    if (!p.disconnected) {
      if (cur) cur.isHost = false;
      p.isHost = true;
      room.hostId = p.id;
      return;
    }
  }
}

function removePlayerFromRoom(room, playerId) {
  const p = room.players.get(playerId);
  if (!p) return;
  tokenIndex.delete(p.token);
  room.players.delete(playerId);
  migrateHost(room);
  if (room.players.size === 0) {
    clearRoomCountdown(room);
    rooms.delete(room.id);
    console.log(`[ROOM] Deleted empty room ${room.id}`);
  } else {
    maybeStartReadyCountdown(room);
    broadcastRoomState(room);
  }
}

function sendSeasonInfo(ws, acc) {
  sendJson(ws, {
    type: 'season_info',
    season: store.data.season,
    history: store.data.seasonHistory.slice(0, 6),
    ranks: RANKS,
    claimedRewards: acc ? [...(acc.claimedSeasonRewards || [])] : [],
  });
}

// --- HTTP HELPERS (Security Headers, CORS Allowlist, Body Guard, Bearer Auth) ---
function getClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return (fwd || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_HTTP_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('INVALID_JSON')); }
    });
    req.on('error', reject);
  });
}

function extractBearer(req) {
  const hdr = String(req.headers.authorization || '');
  if (hdr.startsWith('Bearer ')) return hdr.slice(7).trim();
  return '';
}

function buildAdminOverviewData() {
  const logs = store.data.securityLogs || [];
  return {
    reports: store.data.reports.slice(0, 60),
    incidents: store.data.incidents.slice(0, 80),
    flaggedAccounts: store.allAccounts()
      .filter((a) => (a.suspicionScore || 0) > 0 || a.status !== 'active')
      .sort((a, b) => (b.suspicionScore || 0) - (a.suspicionScore || 0))
      .slice(0, 40)
      .map((a) => store.publicProfile(a)),
    activeSessions: store.listAllActiveSessions(),
    securityLogs: logs.slice(0, 120),
    loginFailures: logs.filter((l) => l.code.startsWith('LOGIN_FAIL') || l.code.includes('LOCK') || l.code === 'LOGIN_2FA_FAIL').slice(0, 60),
    validationFailures: logs.filter((l) => l.category === 'validation' || l.category === 'anticheat').slice(0, 60),
    appeals: (store.data.appeals || []).slice(0, 60),
    backups: store.listBackups(),
    liveEvents: store.getLiveEvents(),
    rooms: [...rooms.values()].map((r) => ({
      ...serializeRoomSummary(r),
      players: [...r.players.values()].map((p) => ({
        id: p.id,
        playerId: p.playerId,
        name: p.name,
        team: p.team,
        hp: Math.round(p.hp),
        kills: p.kills,
        alive: p.alive,
        isHost: p.isHost,
      })),
    })),
    tournaments: tournaments.publicList(),
    season: store.data.season,
  };
}

// --- HTTP SERVER (shares PORT 8081 with WebSocketServer) ---
const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const origin = String(req.headers.origin || '');
  const ip = getClientIp(req);
  const now = Date.now();

  // Security headers on every response
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (FORCE_HTTPS) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (origin && isOriginAllowed(origin, ALLOWED_ORIGINS)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Key');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    if (origin && !isOriginAllowed(origin, ALLOWED_ORIGINS)) {
      res.writeHead(403);
      res.end(JSON.stringify({ error: 'Origin not allowed.' }));
      return;
    }
    res.writeHead(204);
    res.end();
    return;
  }

  // Enforce strict CORS for browser requests
  if (origin && !isOriginAllowed(origin, ALLOWED_ORIGINS)) {
    res.writeHead(403);
    res.end(JSON.stringify({ error: 'CORS origin denied.' }));
    return;
  }

  // Per-IP HTTP rate limiting (120 req/min general; tighter on auth routes)
  if (!rateLimiter.allow(`http:${ip}`, 120, 60_000, now)) {
    res.writeHead(429);
    res.end(JSON.stringify({ error: 'Rate limit exceeded.' }));
    return;
  }

  // Optional production HTTPS enforcement on sensitive auth/security/admin endpoints
  if (FORCE_HTTPS && /^\/api\/(auth|security|admin)\//.test(url.pathname)) {
    const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http'));
    if (proto !== 'https') {
      res.writeHead(426);
      res.end(JSON.stringify({ error: 'HTTPS required for authentication and security endpoints.' }));
      return;
    }
  }

  const sendHttp = (code, obj) => {
    res.writeHead(code);
    res.end(JSON.stringify(obj));
  };

  if (url.pathname === '/health') {
    return sendHttp(200, { ok: true, version: '3.1', rooms: rooms.size, season: store.data.season.id });
  }
  if (url.pathname === '/api/leaderboard') {
    const scope = url.searchParams.get('scope') || 'global';
    const region = url.searchParams.get('region') || 'NA';
    const rows = buildLeaderboard({
      accounts: store.allAccounts(),
      scope,
      region,
      seasonId: store.data.season.id,
      limit: 50,
    });
    return sendHttp(200, { scope, region, season: store.data.season.id, rows });
  }
  if (url.pathname === '/api/season') {
    return sendHttp(200, { season: store.data.season, ranks: RANKS, history: store.data.seasonHistory.slice(0, 6) });
  }
  if (url.pathname === '/api/rooms') {
    return sendHttp(200, { rooms: [...rooms.values()].map(serializeRoomSummary) });
  }
  if (url.pathname === '/api/tournaments') {
    return sendHttp(200, { tournaments: tournaments.publicList() });
  }
  if (url.pathname === '/api/events') {
    const mapFilter = url.searchParams.get('mapId') || '';
    const all = store.getLiveEvents();
    return sendHttp(200, {
      events: all,
      active: all.filter((e) => isEventScheduleActive(e, mapFilter, now)),
      eventTypes: EVENT_TYPES,
    });
  }

  // --- REST AUTH & SECURITY ENDPOINTS ---
  if (url.pathname.startsWith('/api/auth/') || url.pathname.startsWith('/api/security/') || url.pathname.startsWith('/api/admin/')) {
    if (req.method === 'POST' && !rateLimiter.allow(`httpauth:${ip}`, 30, 60_000, now)) {
      return sendHttp(429, { error: 'Too many requests.' });
    }
    let body = {};
    if (req.method === 'POST') {
      try { body = await readJsonBody(req); }
      catch (err) {
        return sendHttp(err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: err.message === 'PAYLOAD_TOO_LARGE' ? 'Payload too large.' : 'Invalid JSON body.' });
      }
    }

    if (url.pathname === '/api/auth/register' && req.method === 'POST') {
      const r = store.registerAccount({ email: body.email, password: body.password, name: body.name, region: body.region, ip, userAgent: req.headers['user-agent'] || '' });
      if (!r.ok) return sendHttp(400, { ok: false, error: r.error });
      return sendHttp(201, { ok: true, token: r.session.token, sessionId: r.session.sessionId, expiresAt: r.session.expiresAt, profile: store.publicProfile(r.account), ...(DEV_RESET_PREVIEW ? { verifyTokenPreview: r.verifyToken } : {}) });
    }
    if (url.pathname === '/api/auth/login' && req.method === 'POST') {
      const r = store.loginAccount({ email: body.email, password: body.password, totpCode: body.totpCode, backupCode: body.backupCode, ip, userAgent: req.headers['user-agent'] || '' });
      if (!r.ok) return sendHttp(r.status || 401, { ok: false, error: r.error, requires2FA: !!r.requires2FA, retryAfterSec: r.retryAfterSec || 0 });
      return sendHttp(200, { ok: true, token: r.session.token, sessionId: r.session.sessionId, expiresAt: r.session.expiresAt, profile: store.publicProfile(r.account) });
    }
    if (url.pathname === '/api/auth/password/forgot' && req.method === 'POST') {
      const r = store.requestPasswordReset(body.email, ip, now);
      return sendHttp(200, { ok: true, message: r.message, ...(DEV_RESET_PREVIEW && r._devToken ? { resetTokenPreview: r._devToken } : {}) });
    }
    if (url.pathname === '/api/auth/password/reset' && req.method === 'POST') {
      const r = store.confirmPasswordReset({ token: body.token, newPassword: body.newPassword, ip }, now);
      return sendHttp(r.ok ? 200 : 400, r);
    }
    if (url.pathname === '/api/auth/email/verify/confirm' && req.method === 'POST') {
      const r = store.confirmEmailVerification(body.token, now);
      return sendHttp(r.ok ? 200 : 400, r.ok ? { ok: true, emailVerified: true } : r);
    }

    // Authenticated admin routes (strict constant-time X-Admin-Key)
    if (url.pathname.startsWith('/api/admin/')) {
      const key = String(req.headers['x-admin-key'] || '');
      if (!verifyAdminKey(key)) {
        store.recordSecurityEvent({ category: 'admin', severity: 'high', code: 'UNAUTHORIZED_ADMIN', ip, details: `HTTP ${url.pathname}` });
        return sendHttp(403, { error: 'Administrator authentication required.' });
      }
      if (url.pathname === '/api/admin/security' && req.method === 'GET') {
        return sendHttp(200, { ok: true, ...buildAdminOverviewData() });
      }
      if (url.pathname === '/api/admin/backup' && req.method === 'POST') {
        const r = store.createBackup();
        return sendHttp(r.ok ? 200 : 500, r);
      }
      if (url.pathname === '/api/admin/restore' && req.method === 'POST') {
        const r = store.restoreBackup(body.backupId);
        return sendHttp(r.ok ? 200 : 400, r);
      }
      if (url.pathname === '/api/admin/appeal/review' && req.method === 'POST') {
        const r = store.reviewAppeal(body.appealId, { decision: body.decision, resolution: body.resolution, adminName: 'HTTP_ADMIN' });
        return sendHttp(r.ok ? 200 : 404, r);
      }
      if (url.pathname === '/api/admin/events' && req.method === 'POST') {
        const saved = store.upsertLiveEvent(body);
        store.recordSecurityEvent({ category: 'admin', severity: 'info', code: 'ADMIN_EVENT_UPSERT', ip, details: saved.name });
        return sendHttp(200, { ok: true, event: saved });
      }
      if (url.pathname === '/api/admin/events/toggle' && req.method === 'POST') {
        const r = store.toggleLiveEvent(String(body.eventId || ''), !!body.enabled);
        return sendHttp(r.ok ? 200 : 404, r);
      }
      return sendHttp(404, { error: 'Admin endpoint not found.' });
    }

    // Authenticated player session routes
    const authRes = store.verifySession(extractBearer(req), now);
    if (!authRes || !authRes.account || authRes.expired) {
      return sendHttp(401, { error: authRes?.expired ? 'Session expired.' : 'Authentication required.' });
    }
    const { account: reqAcc, session: reqSess } = authRes;

    if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
      store.revokeSession(reqAcc.accountId, reqSess.sessionId, now);
      return sendHttp(200, { ok: true });
    }
    if (url.pathname === '/api/auth/logout-all' && req.method === 'POST') {
      const r = store.revokeAllSessions(reqAcc.accountId, '', now);
      return sendHttp(200, r);
    }
    if (url.pathname === '/api/auth/password/change' && req.method === 'POST') {
      const r = store.changePassword(reqAcc, { currentPassword: body.currentPassword, newPassword: body.newPassword, currentSessionId: reqSess.sessionId, ip });
      return sendHttp(r.ok ? 200 : 400, r);
    }
    if (url.pathname === '/api/auth/email/verify/request' && req.method === 'POST') {
      const r = store.requestEmailVerification(reqAcc, ip, now);
      return sendHttp(r.ok ? 200 : 400, { ok: r.ok, alreadyVerified: !!r.alreadyVerified, error: r.error, ...(DEV_RESET_PREVIEW && r._devToken ? { verifyTokenPreview: r._devToken } : {}) });
    }
    if (url.pathname === '/api/security/sessions' && req.method === 'GET') {
      return sendHttp(200, { ok: true, sessions: store.listUserSessions(reqAcc.accountId, reqSess.sessionId, now) });
    }
    if (url.pathname === '/api/security/sessions/revoke' && req.method === 'POST') {
      const r = body.allOthers
        ? store.revokeAllSessions(reqAcc.accountId, reqSess.sessionId, now)
        : store.revokeSession(reqAcc.accountId, String(body.sessionId || ''), now);
      return sendHttp(r.ok ? 200 : 400, r);
    }
    if (url.pathname === '/api/security/2fa/setup' && req.method === 'POST') {
      return sendHttp(200, store.setupTotp(reqAcc));
    }
    if (url.pathname === '/api/security/2fa/enable' && req.method === 'POST') {
      const r = store.enableTotp(reqAcc, body.code, now);
      return sendHttp(r.ok ? 200 : 400, r);
    }
    if (url.pathname === '/api/security/2fa/disable' && req.method === 'POST') {
      const r = store.disableTotp(reqAcc, { password: body.password, code: body.code }, now);
      return sendHttp(r.ok ? 200 : 400, r);
    }
    if (url.pathname === '/api/security/appeal' && req.method === 'POST') {
      const r = store.submitAppeal(reqAcc, { reason: body.reason, message: body.message });
      return sendHttp(r.ok ? 201 : 400, r);
    }
  }

  return sendHttp(404, { error: 'Not found' });
});

const wss = new WebSocketServer({
  server: httpServer,
  verifyClient: (info, done) => {
    const origin = String(info.origin || '');
    if (origin && !isOriginAllowed(origin, ALLOWED_ORIGINS)) {
      return done(false, 403, 'Origin not allowed');
    }
    return done(true);
  },
});

wss.on('connection', (ws, req) => {
  let activeRoom = null;
  let player = null;
  let spectator = null;
  let spectateRoomRef = null;
  let account = null;
  let sessionId = '';
  let isAdmin = false;
  let msgCount = 0;
  let rateWindow = Date.now();
  const connId = 'c_' + crypto.randomBytes(4).toString('hex');
  const clientIp = req ? getClientIp(req) : 'ws-local';
  const clientUa = req ? String(req.headers?.['user-agent'] || '').slice(0, 120) : '';

  function sendAdminOverview() {
    sendJson(ws, {
      type: 'admin_overview',
      ...buildAdminOverviewData(),
    });
  }

  sendJson(ws, {
    type: 'connected',
    serverVersion: '3.0',
    maxPlayers: MAX_PLAYERS,
    seasonId: store.data.season.id,
    ranks: RANKS,
  });

  ws.on('message', (data) => {
    if (data.length > MAX_MSG_BYTES) return;
    const now = Date.now();
    if (now - rateWindow >= 1000) {
      msgCount = 0;
      rateWindow = now;
    }
    if (++msgCount > MAX_MSGS_PER_SEC) {
      if (player) flagViolation(player, activeRoom, 'RATE_SPAM', `msgs=${msgCount}/s`, 4);
      return;
    }

    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;

    // Explicitly block & log unauthorized XP/BP/RP/weapon injection attempts!
    if (FORBIDDEN_CLIENT_EVENTS.has(msg.type)) {
      if (player) flagViolation(player, activeRoom, 'INVALID_REWARD_CLAIM', `event=${msg.type}`);
      sendJson(ws, { type: 'error', message: 'Unauthorized action rejected by server.' });
      return;
    }

    if (msg.type === 'ping') {
      sendJson(ws, { type: 'pong', ts: num(msg.ts) });
      return;
    }

    // --- AUTH / ACCOUNT PROFILE SYNC (guest/legacy token OR verified session token) ---
    if (msg.type === 'auth_profile') {
      if (!rateLimiter.allow(`auth:${connId}`, 12, 10_000, now)) return;
      if (typeof msg.sessionToken === 'string' && msg.sessionToken.length >= 16) {
        const sres = store.verifySession(msg.sessionToken, now);
        if (sres && sres.account && !sres.expired) {
          account = sres.account;
          sessionId = sres.session.sessionId;
          decaySuspicion(account, now);
          sendJson(ws, { type: 'profile_sync', profile: store.publicProfile(account), authenticated: true });
          sendSeasonInfo(ws, account);
          return;
        }
      }
      account = store.getOrCreateAccount({
        token: msg.token,
        name: msg.name,
        region: msg.region,
        preferredPlayerId: String(msg.playerId || ''),
      });
      decaySuspicion(account, now);
      sendJson(ws, { type: 'profile_sync', profile: store.publicProfile(account), authenticated: false });
      sendSeasonInfo(ws, account);
      return;
    }

    // --- SECURE WS ACCOUNT AUTH, RECOVERY, SESSIONS, 2FA & APPEALS ---
    if (msg.type === 'auth_session') {
      if (!rateLimiter.allow(`auths:${connId}`, 10, 10_000, now)) return;
      const sres = store.verifySession(String(msg.token || ''), now);
      if (!sres || !sres.account || sres.expired) {
        sendJson(ws, { type: 'auth_session_result', ok: false, expired: !!sres?.expired, error: sres?.expired ? 'Session expired. Please sign in again.' : 'Invalid session.' });
        return;
      }
      account = sres.account;
      sessionId = sres.session.sessionId;
      decaySuspicion(account, now);
      sendJson(ws, { type: 'auth_session_result', ok: true, sessionId, profile: store.publicProfile(account) });
      sendSeasonInfo(ws, account);
      return;
    }

    if (msg.type === 'auth_register') {
      if (!rateLimiter.allow(`reg:${clientIp}`, 6, 60_000, now)) {
        sendJson(ws, { type: 'auth_result', ok: false, error: 'Too many registration attempts.' });
        return;
      }
      const r = store.registerAccount({ email: msg.email, password: msg.password, name: msg.name, region: msg.region, ip: clientIp, userAgent: clientUa });
      if (!r.ok) { sendJson(ws, { type: 'auth_result', ok: false, error: r.error }); return; }
      account = r.account;
      sessionId = r.session.sessionId;
      sendJson(ws, {
        type: 'auth_result',
        ok: true,
        action: 'register',
        sessionToken: r.session.token,
        sessionId: r.session.sessionId,
        expiresAt: r.session.expiresAt,
        profile: store.publicProfile(account),
        ...(DEV_RESET_PREVIEW ? { verifyTokenPreview: r.verifyToken } : {}),
      });
      return;
    }

    if (msg.type === 'auth_login') {
      if (!rateLimiter.allow(`login:${clientIp}`, 12, 60_000, now)) {
        sendJson(ws, { type: 'auth_result', ok: false, error: 'Too many login attempts.' });
        return;
      }
      const r = store.loginAccount({ email: msg.email, password: msg.password, totpCode: msg.totpCode, backupCode: msg.backupCode, ip: clientIp, userAgent: clientUa }, now);
      if (!r.ok) {
        sendJson(ws, { type: 'auth_result', ok: false, requires2FA: !!r.requires2FA, error: r.error });
        return;
      }
      account = r.account;
      sessionId = r.session.sessionId;
      sendJson(ws, {
        type: 'auth_result',
        ok: true,
        action: 'login',
        sessionToken: r.session.token,
        sessionId: r.session.sessionId,
        expiresAt: r.session.expiresAt,
        profile: store.publicProfile(account),
      });
      return;
    }

    if (msg.type === 'auth_logout' && account) {
      if (sessionId) store.revokeSession(account.accountId, sessionId, now);
      sessionId = '';
      sendJson(ws, { type: 'auth_result', ok: true, action: 'logout' });
      return;
    }

    if (msg.type === 'auth_logout_all' && account) {
      const r = store.revokeAllSessions(account.accountId, '', now);
      sessionId = '';
      sendJson(ws, { type: 'auth_result', ok: true, action: 'logout_all', revokedCount: r.revokedCount });
      return;
    }

    if (msg.type === 'auth_change_password' && account) {
      if (!rateLimiter.allow(`pwc:${account.accountId}`, 5, 60_000, now)) return;
      const r = store.changePassword(account, { currentPassword: msg.currentPassword, newPassword: msg.newPassword, currentSessionId: sessionId, ip: clientIp });
      sendJson(ws, { type: 'security_action_result', action: 'change_password', ...r });
      return;
    }

    if (msg.type === 'auth_forgot_password') {
      if (!rateLimiter.allow(`fgt:${clientIp}`, 6, 60_000, now)) return;
      const r = store.requestPasswordReset(msg.email, clientIp, now);
      sendJson(ws, {
        type: 'security_action_result',
        action: 'forgot_password',
        ok: true,
        message: r.message,
        ...(DEV_RESET_PREVIEW && r._devToken ? { resetTokenPreview: r._devToken } : {}),
      });
      return;
    }

    if (msg.type === 'auth_reset_password') {
      if (!rateLimiter.allow(`rst:${clientIp}`, 8, 60_000, now)) return;
      const r = store.confirmPasswordReset({ token: msg.token, newPassword: msg.newPassword, ip: clientIp }, now);
      sendJson(ws, { type: 'security_action_result', action: 'reset_password', ...r });
      return;
    }

    if (msg.type === 'auth_verify_email_request' && account) {
      if (!rateLimiter.allow(`evr:${account.accountId}`, 4, 60_000, now)) return;
      const r = store.requestEmailVerification(account, clientIp, now);
      sendJson(ws, {
        type: 'security_action_result',
        action: 'verify_email_request',
        ok: r.ok,
        alreadyVerified: !!r.alreadyVerified,
        error: r.error,
        ...(DEV_RESET_PREVIEW && r._devToken ? { verifyTokenPreview: r._devToken } : {}),
      });
      return;
    }

    if (msg.type === 'auth_verify_email') {
      if (!rateLimiter.allow(`evc:${clientIp}`, 10, 60_000, now)) return;
      const r = store.confirmEmailVerification(msg.token, now);
      sendJson(ws, {
        type: 'security_action_result',
        action: 'verify_email',
        ok: r.ok,
        error: r.error,
        ...(r.ok ? { profile: store.publicProfile(r.account) } : {}),
      });
      return;
    }

    if (msg.type === 'security_get_sessions' && account) {
      sendJson(ws, { type: 'security_sessions', sessions: store.listUserSessions(account.accountId, sessionId, now) });
      return;
    }

    if (msg.type === 'security_revoke_session' && account) {
      const r = store.revokeSession(account.accountId, String(msg.sessionId || ''), now);
      sendJson(ws, { type: 'security_action_result', action: 'revoke_session', ...r });
      sendJson(ws, { type: 'security_sessions', sessions: store.listUserSessions(account.accountId, sessionId, now) });
      return;
    }

    if (msg.type === 'security_revoke_others' && account) {
      const r = store.revokeAllSessions(account.accountId, sessionId, now);
      sendJson(ws, { type: 'security_action_result', action: 'revoke_others', ...r });
      sendJson(ws, { type: 'security_sessions', sessions: store.listUserSessions(account.accountId, sessionId, now) });
      return;
    }

    if (msg.type === 'security_2fa_setup' && account) {
      const r = store.setupTotp(account);
      sendJson(ws, { type: 'security_2fa_setup_result', ...r });
      return;
    }

    if (msg.type === 'security_2fa_enable' && account) {
      const r = store.enableTotp(account, msg.code, now);
      sendJson(ws, { type: 'security_action_result', action: '2fa_enable', ...r, ...(r.ok ? { profile: store.publicProfile(account) } : {}) });
      return;
    }

    if (msg.type === 'security_2fa_disable' && account) {
      const r = store.disableTotp(account, { password: msg.password, code: msg.code }, now);
      sendJson(ws, { type: 'security_action_result', action: '2fa_disable', ...r, ...(r.ok ? { profile: store.publicProfile(account) } : {}) });
      return;
    }

    if (msg.type === 'submit_appeal' && account) {
      if (!rateLimiter.allow(`apl:${account.accountId}`, 3, 60_000, now)) return;
      const r = store.submitAppeal(account, { reason: msg.reason, message: msg.message });
      sendJson(ws, { type: 'security_action_result', action: 'submit_appeal', ok: r.ok, error: r.error, appeal: r.appeal });
      return;
    }

    // --- REGION / FRIENDS ---
    if (msg.type === 'set_region' && account) {
      if (VALID_REGIONS.has(msg.region)) {
        account.region = msg.region;
        store.scheduleSave();
        sendJson(ws, { type: 'profile_sync', profile: store.publicProfile(account) });
      }
      return;
    }

    if (msg.type === 'add_friend' && account) {
      if (!rateLimiter.allow(`friend:${account.accountId}`, 10, 30_000, now)) return;
      const targetPid = String(msg.playerId || '').trim().toUpperCase();
      const target = store.getAccountByPlayerId(targetPid);
      if (!target || target.playerId === account.playerId) {
        sendJson(ws, { type: 'error', message: 'Player ID not found.' });
        return;
      }
      if (!account.friends.includes(target.playerId)) {
        account.friends.push(target.playerId);
        store.scheduleSave();
      }
      sendJson(ws, { type: 'profile_sync', profile: store.publicProfile(account) });
      return;
    }

    // --- LEADERBOARD ---
    if (msg.type === 'get_leaderboard') {
      if (!rateLimiter.allow(`lb:${connId}`, 15, 10_000, now)) return;
      const scope = ['global', 'regional', 'friends', 'weekly', 'seasonal'].includes(msg.scope) ? msg.scope : 'global';
      const region = VALID_REGIONS.has(msg.region) ? msg.region : (account?.region || 'NA');
      const friendIds = account ? [account.playerId, ...(account.friends || [])] : [];
      const rows = buildLeaderboard({
        accounts: store.allAccounts(),
        scope,
        region,
        friendIds,
        seasonId: store.data.season.id,
        limit: 50,
      });
      sendJson(ws, { type: 'leaderboard_data', scope, region, seasonId: store.data.season.id, rows });
      return;
    }

    // --- SEASON INFO & DUPLICATE-SAFE REWARD CLAIM ---
    if (msg.type === 'get_season_info') {
      sendSeasonInfo(ws, account);
      return;
    }

    if (msg.type === 'claim_season_reward' && account) {
      if (!rateLimiter.allow(`srew:${account.accountId}`, 8, 10_000, now)) return;
      const seasonId = String(msg.seasonId || store.data.season.id);
      const tierId = String(msg.tierId || '').toLowerCase();
      const res = store.claimSeasonReward(account, seasonId, tierId);
      if (!res.ok) {
        if (res.error === 'Reward already claimed.') {
          store.recordIncident({
            accountId: account.accountId,
            playerId: account.playerId,
            playerName: account.name,
            code: 'INVALID_REWARD_CLAIM',
            points: 8,
            details: `dup season claim ${seasonId}:${tierId}`,
          });
        }
        sendJson(ws, { type: 'error', message: res.error });
        return;
      }
      sendJson(ws, { type: 'season_reward_claimed', claimKey: res.claimKey, reward: res.reward, profile: store.publicProfile(account) });
      sendSeasonInfo(ws, account);
      return;
    }

    // --- SERVER-VALIDATED DAILY LOGIN, MISSIONS & COSMETICS ---
    if (msg.type === 'claim_daily_reward' && account) {
      if (!rateLimiter.allow(`daily:${account.accountId}`, 5, 10_000, now)) return;
      const res = claimDailyLoginReward(account, now);
      if (!res.ok) {
        store.recordIncident({
          accountId: account.accountId,
          playerId: account.playerId,
          playerName: account.name,
          code: 'INVALID_REWARD_CLAIM',
          points: 6,
          details: 'dup daily login claim',
        });
        sendJson(ws, { type: 'error', message: res.error });
        return;
      }
      store.scheduleSave();
      sendJson(ws, { type: 'daily_reward_claimed', reward: res.reward, streak: res.streak, leveledUp: res.leveledUp, profile: store.publicProfile(account) });
      return;
    }

    if (msg.type === 'claim_mission_reward' && account) {
      if (!rateLimiter.allow(`mrew:${account.accountId}`, 10, 10_000, now)) return;
      const res = claimMissionReward(account, String(msg.missionId || ''), now);
      if (!res.ok) {
        if (res.error === 'Mission reward already claimed.') {
          store.recordIncident({
            accountId: account.accountId,
            playerId: account.playerId,
            playerName: account.name,
            code: 'INVALID_REWARD_CLAIM',
            points: 6,
            details: `dup mission claim ${String(msg.missionId || '')}`,
          });
        }
        sendJson(ws, { type: 'error', message: res.error });
        return;
      }
      store.scheduleSave();
      sendJson(ws, { type: 'mission_reward_claimed', missionId: res.mission.id, leveledUp: res.leveledUp, profile: store.publicProfile(account) });
      return;
    }

    if (msg.type === 'equip_cosmetic' && account) {
      if (!rateLimiter.allow(`cosm:${account.accountId}`, 15, 10_000, now)) return;
      const res = equipOrUnlockCosmetic(account, String(msg.cosmeticId || ''));
      if (!res.ok) { sendJson(ws, { type: 'error', message: res.error }); return; }
      store.scheduleSave();
      sendJson(ws, { type: 'profile_sync', profile: store.publicProfile(account) });
      return;
    }

    // --- PLAYER REPORTING (NEVER auto-permabans on a single report!) ---
    if (msg.type === 'report_player') {
      if (!account) {
        account = store.getOrCreateAccount({ token: msg.token || connId, name: msg.reporterName || 'PLAYER' });
      }
      if (!rateLimiter.allow(`rep:${account.accountId}`, 4, 60_000, now)) {
        sendJson(ws, { type: 'error', message: 'Report rate limit reached. Try again shortly.' });
        return;
      }
      const targetId = String(msg.targetId || '').trim().slice(0, 32);
      const targetName = String(msg.targetName || 'UNKNOWN').trim().slice(0, 14);
      if (!targetId) {
        sendJson(ws, { type: 'error', message: 'Missing target player ID.' });
        return;
      }
      const report = store.createReport({
        matchId: activeRoom?.matchId || String(msg.matchId || ''),
        reporterId: account.playerId,
        reporterName: account.name,
        targetId,
        targetName,
        reason: String(msg.reason || 'cheating'),
        notes: String(msg.notes || ''),
      });
      // Add only minor review nudge (never auto-ban from single report!)
      const targetAcc = store.getAccountByPlayerId(targetId);
      if (targetAcc && targetAcc.accountId !== account.accountId) {
        applySuspicion(targetAcc, 'REPORT_RECEIVED', 3, now);
      }
      sendJson(ws, { type: 'report_submitted', reportId: report.id, targetName });
      console.log(`[REPORT] ${account.name} reported ${targetName} (${targetId}) reason=${report.reason}`);
      return;
    }

    // --- ADMIN REVIEW INTERFACE (Protected by constant-time ADMIN_KEY check!) ---
    if (msg.type === 'admin_auth') {
      if (!rateLimiter.allow(`adm:${connId}`, 5, 30_000, now)) {
        sendJson(ws, { type: 'error', message: 'Too many admin auth attempts.' });
        return;
      }
      if (!verifyAdminKey(msg.key)) {
        store.recordIncident({
          accountId: account?.accountId || '',
          playerId: account?.playerId || '',
          playerName: account?.name || 'ANON',
          code: 'UNAUTHORIZED_ADMIN',
          points: 20,
          details: 'failed admin_auth',
        });
        sendJson(ws, { type: 'admin_auth_result', ok: false, error: 'Invalid admin key.' });
        return;
      }
      isAdmin = true;
      store.recordSecurityEvent({ category: 'admin', severity: 'info', code: 'ADMIN_LOGIN_OK', accountId: account?.accountId || '', playerId: account?.playerId || '', playerName: account?.name || 'ADMIN', ip: clientIp, details: 'Admin console authenticated' });
      sendJson(ws, { type: 'admin_auth_result', ok: true });
      sendAdminOverview();
      return;
    }

    if (msg.type === 'admin_get_overview' && isAdmin) {
      sendAdminOverview();
      return;
    }

    if (msg.type === 'admin_start_room' && isAdmin) {
      const r = rooms.get(String(msg.roomId || '').toUpperCase());
      if (!r) { sendJson(ws, { type: 'error', message: 'Room not found.' }); return; }
      startRoomMatch(r, now);
      sendJson(ws, { type: 'admin_action_ok', message: `Force-started room ${r.id}` });
      return;
    }

    if (msg.type === 'admin_end_room' && isAdmin) {
      const r = rooms.get(String(msg.roomId || '').toUpperCase());
      if (!r) { sendJson(ws, { type: 'error', message: 'Room not found.' }); return; }
      forceEndRoomMatch(r, String(msg.reason || 'Match ended by administrator.'));
      sendJson(ws, { type: 'admin_action_ok', message: `Ended room ${r.id}` });
      return;
    }

    if (msg.type === 'admin_kick_player' && isAdmin) {
      const r = rooms.get(String(msg.roomId || '').toUpperCase());
      const targetId = String(msg.playerId || '');
      if (!r || !r.players.has(targetId)) { sendJson(ws, { type: 'error', message: 'Participant not found.' }); return; }
      const tp = r.players.get(targetId);
      sendJson(tp.ws, { type: 'error', message: 'Removed from match by administrator.' });
      try { tp.ws?.close(4003, 'Kicked by admin'); } catch { /* ignore */ }
      removePlayerFromRoom(r, targetId);
      store.recordSecurityEvent({ category: 'admin', severity: 'warn', code: 'ADMIN_KICK_PLAYER', playerName: tp.name, ip: clientIp, details: `Removed from room ${r.id}` });
      sendJson(ws, { type: 'admin_action_ok', message: `Removed ${tp.name} from ${r.id}` });
      return;
    }

    if (msg.type === 'admin_move_team' && isAdmin) {
      const r = rooms.get(String(msg.roomId || '').toUpperCase());
      const targetId = String(msg.playerId || '');
      const tp = r?.players.get(targetId);
      if (!r || !tp) { sendJson(ws, { type: 'error', message: 'Participant not found.' }); return; }
      const maxTeams = Math.ceil((r.maxPlayers || MAX_PLAYERS) / teamSizeForMode(r.mode));
      tp.team = clamp(Math.floor(num(msg.team, 1)), 1, maxTeams);
      broadcastRoomState(r);
      sendJson(ws, { type: 'admin_action_ok', message: `Moved ${tp.name} to Team ${tp.team}` });
      return;
    }

    // --- CUSTOM ROOM BROWSER ---
    if (msg.type === 'list_custom_rooms') {
      sendJson(ws, { type: 'custom_rooms_list', rooms: [...rooms.values()].map(serializeRoomSummary) });
      return;
    }

    // --- SPECTATOR / OBSERVER CONNECTIONS (Isolated from active player control!) ---
    if (msg.type === 'spectate_room') {
      if (!rateLimiter.allow(`spec:${connId}`, 8, 10_000, now)) return;
      const reqCode = String(msg.roomId || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      const room = rooms.get(reqCode);
      if (!room) {
        sendJson(ws, { type: 'error', message: `Room ${reqCode} not found.` });
        return;
      }
      if (room.customConfig && room.customConfig.allowSpectators === false && !isAdmin) {
        sendJson(ws, { type: 'error', message: 'Spectators are disabled for this private match.' });
        return;
      }
      // Eliminated players inside this room may spectate without re-entering the password
      const isParticipant = !!account && [...room.players.values()].some((p) => p.accountId === account.accountId);
      if (room.customConfig?.hasPassword && !isAdmin && !isParticipant) {
        if (!verifyPassword(String(msg.password || ''), room.customConfig.passwordHash)) {
          sendJson(ws, { type: 'error', message: 'Invalid private match password.' });
          return;
        }
      }
      // Detach any prior spectator slot
      if (spectateRoomRef && spectator) {
        spectateRoomRef.spectators?.delete(spectator.id);
      }
      const specId = 'sp_' + crypto.randomBytes(4).toString('hex');
      spectator = {
        id: specId,
        ws,
        name: String(msg.name || account?.name || 'OBSERVER').slice(0, 14),
        accountId: account?.accountId || '',
        playerId: account?.playerId || '',
        isAdmin,
        targetId: '',
        cameraMode: ['tpp', 'fpp', 'free', 'cinematic', 'overhead'].includes(msg.cameraMode) ? msg.cameraMode : 'tpp',
        joinedAt: now,
      };
      room.spectators.set(specId, spectator);
      spectateRoomRef = room;
      sendJson(ws, {
        type: 'spectate_joined',
        spectatorId: specId,
        roomId: room.id,
        matchId: room.matchId,
        state: room.state,
        mode: room.mode,
        mapId: room.mapId,
        spectatorCount: room.spectators.size,
      });
      broadcastRoomState(room);
      broadcastSpectators(room);
      console.log(`[SPECTATE] ${spectator.name} observing room ${room.id} (total=${room.spectators.size})`);
      return;
    }

    if (msg.type === 'spectator_target' && spectateRoomRef && spectator) {
      const tid = String(msg.targetId || '');
      const cam = ['tpp', 'fpp', 'free', 'cinematic', 'overhead'].includes(msg.cameraMode) ? msg.cameraMode : spectator.cameraMode;
      if (tid && spectateRoomRef.players.has(tid)) {
        spectator.targetId = tid;
      }
      spectator.cameraMode = cam;
      return;
    }

    if (msg.type === 'leave_spectate') {
      if (spectateRoomRef && spectator) {
        spectateRoomRef.spectators?.delete(spectator.id);
        broadcastRoomState(spectateRoomRef);
      }
      spectateRoomRef = null;
      spectator = null;
      sendJson(ws, { type: 'spectate_left' });
      return;
    }

    // --- TOURNAMENT SYSTEM ---
    if (msg.type === 'list_tournaments') {
      sendJson(ws, { type: 'tournaments_list', tournaments: tournaments.publicList() });
      return;
    }

    if (msg.type === 'get_tournament') {
      const detail = tournaments.publicDetail(String(msg.tournamentId || ''));
      if (!detail) { sendJson(ws, { type: 'error', message: 'Tournament not found.' }); return; }
      sendJson(ws, { type: 'tournament_detail', tournament: detail });
      return;
    }

    if (msg.type === 'create_tournament') {
      if (!rateLimiter.allow(`trn:${connId}`, 4, 30_000, now)) {
        sendJson(ws, { type: 'error', message: 'Tournament creation rate limited.' });
        return;
      }
      if (!account) {
        account = store.getOrCreateAccount({ token: msg.token || connId, name: msg.organizerName || 'PLAYER' });
      }
      const res = tournaments.createTournament({
        name: msg.name,
        organizerId: account.playerId,
        organizerName: account.name,
        mapId: msg.mapId,
        mode: msg.mode,
        maxTeams: msg.maxTeams,
        teamSize: msg.teamSize,
        rounds: msg.rounds,
        scheduledAt: msg.scheduledAt,
        rules: msg.rules || {},
      });
      if (!res.ok) { sendJson(ws, { type: 'error', message: res.error }); return; }
      sendJson(ws, { type: 'tournament_detail', tournament: tournaments.publicDetail(res.tournament.id) });
      sendJson(ws, { type: 'tournaments_list', tournaments: tournaments.publicList() });
      console.log(`[TOURNAMENT] Created ${res.tournament.id} "${res.tournament.name}" by ${account.name}`);
      return;
    }

    if (msg.type === 'register_tournament_team') {
      if (!account) {
        account = store.getOrCreateAccount({ token: msg.token || connId, name: msg.captainName || 'PLAYER' });
      }
      const res = tournaments.registerTeam({
        tournamentId: String(msg.tournamentId || ''),
        teamName: msg.teamName,
        captainId: account.playerId,
        captainName: account.name,
        members: msg.members || [],
      });
      if (!res.ok) { sendJson(ws, { type: 'error', message: res.error }); return; }
      sendJson(ws, { type: 'tournament_detail', tournament: tournaments.publicDetail(res.tournament.id) });
      sendJson(ws, { type: 'tournaments_list', tournaments: tournaments.publicList() });
      return;
    }

    if (msg.type === 'withdraw_tournament_team') {
      const res = tournaments.withdrawTeam({
        tournamentId: String(msg.tournamentId || ''),
        teamId: String(msg.teamId || ''),
        requesterId: account?.playerId || '',
        isAdmin,
      });
      if (!res.ok) { sendJson(ws, { type: 'error', message: res.error }); return; }
      sendJson(ws, { type: 'tournament_detail', tournament: tournaments.publicDetail(res.tournament.id) });
      sendJson(ws, { type: 'tournaments_list', tournaments: tournaments.publicList() });
      return;
    }

    if (msg.type === 'generate_tournament_bracket') {
      const res = tournaments.generateBracket(String(msg.tournamentId || ''), account?.playerId || '', isAdmin);
      if (!res.ok) { sendJson(ws, { type: 'error', message: res.error }); return; }
      sendJson(ws, { type: 'tournament_detail', tournament: tournaments.publicDetail(res.tournament.id) });
      sendJson(ws, { type: 'tournaments_list', tournaments: tournaments.publicList() });
      return;
    }

    if (msg.type === 'record_tournament_result') {
      const res = tournaments.recordMatchResult({
        tournamentId: String(msg.tournamentId || ''),
        roundIndex: Math.floor(num(msg.roundIndex, 0)),
        matchId: String(msg.matchId || ''),
        winnerTeamId: String(msg.winnerTeamId || ''),
        killsA: num(msg.killsA, 0),
        killsB: num(msg.killsB, 0),
        requesterId: account?.playerId || '',
        isAdmin,
      });
      if (!res.ok) { sendJson(ws, { type: 'error', message: res.error }); return; }
      sendJson(ws, { type: 'tournament_detail', tournament: tournaments.publicDetail(res.tournament.id) });
      sendJson(ws, { type: 'tournaments_list', tournaments: tournaments.publicList() });
      return;
    }

    if (msg.type === 'update_tournament_config') {
      const res = tournaments.updateConfig(String(msg.tournamentId || ''), msg.patch || {}, account?.playerId || '', isAdmin);
      if (!res.ok) { sendJson(ws, { type: 'error', message: res.error }); return; }
      sendJson(ws, { type: 'tournament_detail', tournament: tournaments.publicDetail(res.tournament.id) });
      return;
    }

    if (msg.type === 'admin_review_report' && isAdmin) {
      const rep = store.data.reports.find((r) => r.id === msg.reportId);
      if (!rep) return;
      const validStatus = new Set(['reviewed', 'dismissed', 'actioned']);
      rep.status = validStatus.has(msg.status) ? msg.status : 'reviewed';
      rep.reviewedBy = account?.name || 'ADMIN';
      rep.reviewedAt = now;
      rep.resolution = String(msg.resolution || '').slice(0, 180);
      store.scheduleSave();
      sendJson(ws, { type: 'admin_action_ok', message: `Report ${rep.id} marked ${rep.status}.` });
      return;
    }

    if (msg.type === 'admin_review_account' && isAdmin) {
      const target = store.getAccountByPlayerId(String(msg.playerId || ''));
      if (!target) return;
      const action = String(msg.action || 'clear');
      if (action === 'clear') {
        target.status = 'active';
        target.suspicionScore = 0;
        target.banReason = '';
        target.banExpiresAt = 0;
      } else if (action === 'suspend') {
        target.status = 'suspended';
        target.banReason = String(msg.reason || 'Admin temporary suspension').slice(0, 160);
        target.banExpiresAt = now + 24 * 60 * 60 * 1000;
      } else if (action === 'ban') {
        target.status = 'banned';
        target.banReason = String(msg.reason || 'Confirmed anti-cheat violation').slice(0, 160);
        target.banExpiresAt = 0;
      }
      store.saveNow();
      store.recordSecurityEvent({
        category: 'admin',
        severity: action === 'ban' ? 'high' : 'warn',
        code: `ADMIN_ACCOUNT_${action.toUpperCase()}`,
        accountId: target.accountId,
        playerId: target.playerId,
        playerName: target.name,
        ip: clientIp,
        details: `${target.banReason || 'Cleared'} by ${account?.name || 'ADMIN'}`,
      });
      sendJson(ws, { type: 'admin_action_ok', message: `${target.playerId} -> ${target.status.toUpperCase()}` });
      return;
    }

    if (msg.type === 'admin_review_appeal' && isAdmin) {
      const r = store.reviewAppeal(String(msg.appealId || ''), {
        decision: msg.decision === 'approved' ? 'approved' : 'denied',
        resolution: String(msg.resolution || ''),
        adminName: account?.name || 'ADMIN',
      });
      if (!r.ok) { sendJson(ws, { type: 'error', message: r.error }); return; }
      sendJson(ws, { type: 'admin_action_ok', message: `Appeal ${r.appeal.id} -> ${r.appeal.status.toUpperCase()}` });
      sendAdminOverview();
      return;
    }

    if (msg.type === 'admin_revoke_sessions' && isAdmin) {
      const target = store.getAccountByPlayerId(String(msg.playerId || ''));
      if (!target) { sendJson(ws, { type: 'error', message: 'Account not found.' }); return; }
      const r = store.revokeAllSessions(target.accountId, '', now);
      store.recordSecurityEvent({ category: 'admin', severity: 'warn', code: 'ADMIN_REVOKE_SESSIONS', accountId: target.accountId, playerId: target.playerId, playerName: target.name, ip: clientIp, details: `Revoked ${r.revokedCount} sessions` });
      sendJson(ws, { type: 'admin_action_ok', message: `Revoked ${r.revokedCount} sessions for ${target.playerId}` });
      sendAdminOverview();
      return;
    }

    if (msg.type === 'admin_backup' && isAdmin) {
      const r = store.createBackup();
      if (!r.ok) { sendJson(ws, { type: 'error', message: r.error }); return; }
      sendJson(ws, { type: 'admin_action_ok', message: `Backup created: ${r.backup.id}` });
      sendAdminOverview();
      return;
    }

    if (msg.type === 'admin_restore' && isAdmin) {
      const r = store.restoreBackup(String(msg.backupId || ''));
      if (!r.ok) { sendJson(ws, { type: 'error', message: r.error }); return; }
      sendJson(ws, { type: 'admin_action_ok', message: `Restored backup ${r.meta.id}` });
      sendAdminOverview();
      return;
    }

    if (msg.type === 'admin_reset_season' && isAdmin) {
      const res = store.resetSeason(String(msg.seasonName || ''));
      store.recordSecurityEvent({ category: 'admin', severity: 'info', code: 'ADMIN_RESET_SEASON', ip: clientIp, details: `${res.archivedSeasonId} -> ${res.newSeason.id}` });
      sendJson(ws, { type: 'admin_action_ok', message: `Archived ${res.archivedSeasonId}, started ${res.newSeason.id}` });
      sendSeasonInfo(ws, account);
      return;
    }

    // --- LIVE EVENTS & DYNAMIC WORLD EVENTS ---
    if (msg.type === 'get_live_events') {
      const all = store.getLiveEvents();
      sendJson(ws, {
        type: 'live_events_data',
        events: all,
        activeRoomEvents: activeRoom?.activeEvents || [],
        completedRoomEvents: activeRoom?.completedEvents || [],
        eventPoints: account?.eventPoints || 0,
        eventBadges: account?.eventBadges || [],
        completedHistory: account?.completedEventHistory || [],
      });
      return;
    }

    if (msg.type === 'event_interact' && activeRoom && activeRoom.state === 'playing' && player && player.alive) {
      if (!rateLimiter.allow(`evt:${player.id}`, 8, 2000, now)) return;
      if (msg.nonce && !nonceGuard.use(`evt:${player.id}`, msg.nonce, now)) {
        flagViolation(player, activeRoom, 'REPLAYED_ACTION', 'event_interact nonce replay');
        return;
      }
      const ev = (activeRoom.activeEvents || []).find((e) => e.instanceId === String(msg.instanceId || ''));
      if (!ev) { sendJson(ws, { type: 'error', message: 'World event not found or expired.' }); return; }
      const action = ['visit_zone', 'collect_loot', 'survive_zone', 'supply_drop'].includes(msg.action) ? msg.action : 'collect_loot';
      const res = validateAndClaimEventReward({ event: ev, account, player, action, now });
      if (!res.ok) {
        if (!res.duplicate) sendJson(ws, { type: 'error', message: res.error });
        return;
      }
      if (account) store.scheduleSave();
      sendJson(ws, {
        type: 'event_reward_claimed',
        instanceId: ev.instanceId,
        title: ev.title,
        reward: res.reward,
        profile: account ? store.publicProfile(account) : undefined,
      });
      broadcast(activeRoom, {
        type: 'world_event_updated',
        event: ev,
        claimedByName: player.name,
      });
      return;
    }

    if (msg.type === 'admin_upsert_event' && isAdmin) {
      const saved = store.upsertLiveEvent(msg.event || msg);
      store.recordSecurityEvent({ category: 'admin', severity: 'info', code: 'ADMIN_EVENT_UPSERT', ip: clientIp, details: `${saved.name} (${saved.type})` });
      sendJson(ws, { type: 'admin_action_ok', message: `Saved event: ${saved.name}` });
      sendAdminOverview();
      return;
    }

    if (msg.type === 'admin_toggle_event' && isAdmin) {
      const r = store.toggleLiveEvent(String(msg.eventId || ''), !!msg.enabled);
      if (!r.ok) { sendJson(ws, { type: 'error', message: r.error }); return; }
      store.recordSecurityEvent({ category: 'admin', severity: 'info', code: 'ADMIN_EVENT_TOGGLE', ip: clientIp, details: `${r.event.name} -> ${r.event.enabled ? 'ON' : 'OFF'}` });
      sendJson(ws, { type: 'admin_action_ok', message: `${r.event.name} ${r.event.enabled ? 'ENABLED' : 'DISABLED'}` });
      sendAdminOverview();
      return;
    }

    if (msg.type === 'admin_delete_event' && isAdmin) {
      const r = store.deleteLiveEvent(String(msg.eventId || ''));
      if (!r.ok) { sendJson(ws, { type: 'error', message: r.error }); return; }
      store.recordSecurityEvent({ category: 'admin', severity: 'warn', code: 'ADMIN_EVENT_DELETE', ip: clientIp, details: r.removed.name });
      sendJson(ws, { type: 'admin_action_ok', message: `Deleted event: ${r.removed.name}` });
      sendAdminOverview();
      return;
    }

    if (msg.type === 'admin_trigger_event' && isAdmin) {
      const targetRoom = rooms.get(String(msg.roomId || '').toUpperCase()) || [...rooms.values()].find((rm) => rm.state === 'playing');
      if (!targetRoom || targetRoom.state !== 'playing') {
        sendJson(ws, { type: 'error', message: 'No active playing room available.' });
        return;
      }
      const cfg = store.getLiveEvents().find((e) => e.id === String(msg.eventId || '')) || null;
      const evType = cfg?.type || (EVENT_TYPES.includes(msg.eventType) ? msg.eventType : 'supply_drop');
      targetRoom.eventSeq = (targetRoom.eventSeq || 0) + 1;
      const inst = createMatchEventInstance({
        type: evType,
        config: cfg,
        seed: targetRoom.seed + targetRoom.eventSeq * 31,
        zoneCx: targetRoom.zone.nextCx,
        zoneCz: targetRoom.zone.nextCz,
        zoneRadius: targetRoom.zone.nextRadius,
        now,
        seq: targetRoom.eventSeq,
      });
      targetRoom.activeEvents ||= [];
      targetRoom.activeEvents.push(inst);
      broadcast(targetRoom, { type: 'world_event_started', event: inst });
      store.recordSecurityEvent({ category: 'admin', severity: 'info', code: 'ADMIN_EVENT_TRIGGER', ip: clientIp, details: `${inst.title} in ${targetRoom.id}` });
      sendJson(ws, { type: 'admin_action_ok', message: `Triggered ${inst.title} in ${targetRoom.id}` });
      return;
    }

    // --- CREATE / JOIN / QUICK MATCH (Rate-limited & Ban-checked!) ---
    if (msg.type === 'create_room' || msg.type === 'join_room' || msg.type === 'quick_match') {
      if (!rateLimiter.allow(`mm:${connId}`, 10, 10_000, now)) {
        sendJson(ws, { type: 'error', message: 'Matchmaking rate limit reached.' });
        return;
      }

      const token = typeof msg.token === 'string' && msg.token.length >= 8
        ? msg.token.slice(0, 64)
        : crypto.randomUUID();
      const name = String(msg.name || 'PLAYER').trim().slice(0, 14) || 'PLAYER';
      const charId = VALID_CHARS.has(msg.characterId) ? msg.characterId : 'max';
      const mode = VALID_MODES.has(msg.mode) ? msg.mode : 'squad';
      const mapId = VALID_MAPS.has(msg.mapId) ? msg.mapId : 'green_island';
      const matchType = VALID_MATCH_TYPES.has(msg.matchType) ? msg.matchType : 'casual';
      const region = VALID_REGIONS.has(msg.region) ? msg.region : 'NA';

      account = store.getOrCreateAccount({
        token,
        name,
        region,
        preferredPlayerId: String(msg.playerId || ''),
      });
      decaySuspicion(account, now);

      if (account.status === 'banned') {
        sendJson(ws, { type: 'error', message: `Account banned: ${account.banReason || 'Fair-play violation'}` });
        return;
      }
      if (account.status === 'suspended' && matchType === 'ranked') {
        sendJson(ws, { type: 'error', message: `Ranked suspended pending review: ${account.banReason}` });
        return;
      }

      // Reconnect check using persistent sessionToken!
      const existing = tokenIndex.get(token);
      if (existing && rooms.has(existing.roomId)) {
        const oldRoom = rooms.get(existing.roomId);
        const oldPlayer = oldRoom.players.get(existing.playerId);
        if (oldPlayer) {
          if (oldPlayer.ws && oldPlayer.ws !== ws && oldPlayer.ws.readyState === 1) {
            try { oldPlayer.ws.close(4000, 'Replaced by new session'); } catch { /* ignore */ }
          }
          oldPlayer.ws = ws;
          oldPlayer.disconnected = false;
          oldPlayer.disconnectAt = 0;
          oldPlayer.name = name;
          oldPlayer.characterId = charId;
          activeRoom = oldRoom;
          player = oldPlayer;
          sendJson(ws, {
            type: 'welcome',
            playerId: player.id,
            accountPlayerId: account.playerId,
            token,
            roomId: oldRoom.id,
            matchType: oldRoom.matchType,
            reconnected: true,
            state: oldRoom.state,
            seed: oldRoom.seed,
            zone: oldRoom.zone,
            profile: store.publicProfile(account),
            activeEvents: oldRoom.activeEvents || [],
          });
          if (oldRoom.activeEvents && oldRoom.activeEvents.length > 0) {
            sendJson(ws, { type: 'world_event_sync', events: oldRoom.activeEvents });
          }
          broadcastRoomState(oldRoom);
          console.log(`[RECONNECT] ${player.name} (${player.id}) rejoined ${oldRoom.id}`);
          return;
        }
      }

      if (activeRoom && player) {
        removePlayerFromRoom(activeRoom, player.id);
        activeRoom = null;
        player = null;
      }

      let room = null;
      if (msg.type === 'create_room') {
        const reqCode = String(msg.roomId || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        const code = reqCode.length >= 3 && !rooms.has(reqCode) ? reqCode : makeRoomCode();
        const cfg = msg.customConfig && typeof msg.customConfig === 'object' ? { ...msg.customConfig, mode, mapId } : null;
        room = createRoom(code, mode, null, matchType, mapId, cfg);
      } else if (msg.type === 'quick_match') {
        if (matchType === 'ranked') {
          room = findBestRankedRoom(rooms.values(), account.rp, mode, MAX_PLAYERS, now);
        } else {
          for (const r of rooms.values()) {
            if (r.state === 'lobby' && r.matchType === 'casual' && !r.customConfig?.isPrivate && r.mode === mode && r.mapId === mapId && r.players.size < (r.maxPlayers || MAX_PLAYERS)) {
              room = r;
              break;
            }
          }
        }
        if (!room) room = createRoom(makeRoomCode(), mode, null, matchType, mapId);
      } else {
        const reqCode = String(msg.roomId || 'ALPHA').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'ALPHA';
        room = rooms.get(reqCode) || createRoom(reqCode, mode, null, matchType, mapId);
      }

      if (room.customConfig?.hasPassword && !isAdmin) {
        if (!verifyPassword(String(msg.password || ''), room.customConfig.passwordHash)) {
          sendJson(ws, { type: 'error', message: `Room ${room.id} requires a valid password.` });
          return;
        }
      }

      const roomCap = room.maxPlayers || MAX_PLAYERS;
      if (room.players.size >= roomCap) {
        sendJson(ws, { type: 'error', message: `Room ${room.id} is full (${roomCap}/${roomCap}).` });
        return;
      }
      if (room.state === 'playing' && msg.type === 'quick_match') {
        sendJson(ws, { type: 'error', message: 'Match already in progress.' });
        return;
      }

      const playerId = 'p_' + crypto.randomBytes(4).toString('hex');
      const isHost = room.players.size === 0 || !room.hostId;
      if (isHost) room.hostId = playerId;

      player = {
        id: playerId,
        accountId: account.accountId,
        playerId: account.playerId,
        rp: account.rp,
        token,
        name,
        characterId: charId,
        team: autoAssignTeam(room, account.rp),
        isHost,
        hp: 100,
        armor: 0,
        alive: true,
        knocked: false,
        knockTimer: 0,
        kills: 0,
        damageDealt: 0,
        resultFinalized: false,
        x: 0,
        y: 155,
        z: 0,
        yaw: 0,
        pitch: 0,
        stance: 'stand',
        moveSpeed: 0,
        forwardRatio: 0,
        strafeRatio: 0,
        isAiming: false,
        isDropping: true,
        hasParachute: false,
        unarmed: true,
        weaponId: 'p92',
        inVehicle: false,
        ownedWeapons: new Set(),
        ownedAttachments: new Set(),
        mags: {},
        moveCredit: 6.0,
        lastShotAt: 0,
        lastReloadAt: 0,
        lastUpdateAt: now,
        disconnected: false,
        disconnectAt: 0,
        ws,
      };
      room.players.set(playerId, player);
      tokenIndex.set(token, { roomId: room.id, playerId });
      activeRoom = room;

      sendJson(ws, {
        type: 'welcome',
        playerId,
        accountPlayerId: account.playerId,
        token,
        roomId: room.id,
        matchType: room.matchType,
        reconnected: false,
        state: room.state,
        seed: room.seed,
        zone: room.zone,
        profile: store.publicProfile(account),
      });
      sendSeasonInfo(ws, account);
      broadcastRoomState(room);
      // Auto-start check for custom matches configured with 'full' or 'min_players'
      const cfg = room.customConfig;
      if (cfg && room.state === 'lobby') {
        if (cfg.startCondition === 'full' && room.players.size >= roomCap) {
          startRoomMatch(room, now);
        } else if (cfg.startCondition === 'min_players' && room.players.size >= (cfg.minPlayersToStart || 2)) {
          startRoomMatch(room, now);
        }
      }
      console.log(`[JOIN] ${player.name} [${getRankForRp(account.rp).name} ${account.rp}] -> ${room.matchType.toUpperCase()} Room ${room.id}`);
      return;
    }

    // Strictly reject any gameplay actions from spectator connections!
    if (spectator && !player) {
      sendJson(ws, { type: 'error', message: 'Spectators cannot perform gameplay actions.' });
      return;
    }

    if (!activeRoom || !player) return;

    // --- LEAVE ROOM ---
    if (msg.type === 'leave_room') {
      const r = activeRoom;
      const pid = player.id;
      activeRoom = null;
      player = null;
      removePlayerFromRoom(r, pid);
      return;
    }

    // --- SQUAD / TEAM SELECTION (With Ranked RP-Spread Check!) ---
    if (msg.type === 'set_team' && activeRoom.state === 'lobby') {
      const maxTeams = Math.ceil(MAX_PLAYERS / teamSizeForMode(activeRoom.mode));
      const reqTeam = clamp(Math.floor(num(msg.team, 1)), 1, maxTeams);
      const teamMembersRp = [];
      for (const p of activeRoom.players.values()) {
        if (p.team === reqTeam && p.id !== player.id) teamMembersRp.push(p.rp ?? 1000);
      }
      if (teamMembersRp.length >= teamSizeForMode(activeRoom.mode)) return;
      if (activeRoom.matchType === 'ranked' && teamMembersRp.length > 0) {
        const chk = canJoinRankedTeam(teamMembersRp, player.rp ?? 1000);
        if (!chk.ok) {
          sendJson(ws, { type: 'error', message: chk.reason });
          return;
        }
      }
      player.team = reqTeam;
      broadcastRoomState(activeRoom);
      return;
    }

    // --- PLAYER READY / UNREADY TOGGLE (Synchronized Server Countdown!) ---
    if (msg.type === 'set_ready' && activeRoom.state === 'lobby') {
      player.ready = !!msg.ready;
      broadcastRoomState(activeRoom);
      maybeStartReadyCountdown(activeRoom);
      return;
    }

    // --- HOST STARTS MATCH ---
    if (msg.type === 'start_match' && activeRoom.state === 'lobby') {
      if (player.id !== activeRoom.hostId && !isAdmin) return;
      startRoomMatch(activeRoom, now);
      return;
    }

    // --- AUTHORITATIVE STATE UPDATE (Lag-Tolerant Speed & Teleport Protection) ---
    if (msg.type === 'state_update' && activeRoom.state === 'playing') {
      if (!player.alive) return;
      const dt = Math.max(0.016, Math.min(1.5, (now - player.lastUpdateAt) / 1000));
      player.lastUpdateAt = now;

      const stance = VALID_STANCES.has(msg.stance) ? msg.stance : 'stand';
      const mv = msg.inVehicle
        ? validateVehicleMovement({
            player,
            nx: msg.x,
            ny: msg.y,
            nz: msg.z,
            vehicleType: typeof msg.vehicleType === 'string' ? sanitizeText(msg.vehicleType, 18) : 'default',
            dt,
            worldBound: WORLD_BOUND,
          })
        : validateMovement({
            player,
            nx: msg.x,
            ny: msg.y,
            nz: msg.z,
            inVehicle: false,
            isDropping: !!msg.isDropping,
            stance,
            dt,
            worldBound: WORLD_BOUND,
          });

      if (mv.ok) {
        player.x = mv.x;
        player.y = mv.y;
        player.z = mv.z;
      } else if (mv.violation) {
        flagViolation(player, activeRoom, mv.violation, mv.details);
        // Rubberband cheating client back to authoritative position
        sendJson(ws, { type: 'position_correction', x: player.x, y: player.y, z: player.z });
      }

      player.yaw = num(msg.yaw, player.yaw);
      player.pitch = clamp(num(msg.pitch, player.pitch), -1.35, 1.35);
      player.stance = stance;
      player.moveSpeed = clamp(num(msg.moveSpeed, 0), 0, 64);
      player.forwardRatio = clamp(num(msg.forwardRatio, 0), -1, 1);
      player.strafeRatio = clamp(num(msg.strafeRatio, 0), -1, 1);
      player.isAiming = !!msg.isAiming;
      player.isDropping = !!msg.isDropping;
      player.hasParachute = !!msg.hasParachute;
      player.inVehicle = !!msg.inVehicle;
      if (msg.unarmed) {
        player.unarmed = true;
      } else if (typeof msg.weaponId === 'string' && player.ownedWeapons.has(msg.weaponId)) {
        player.unarmed = false;
        player.weaponId = msg.weaponId;
      }
      activeRoom.dirty = true;
      return;
    }

    // --- AUTHORITATIVE LOOT PICKUP (Duplicate + Nonce Replay + Range Validated) ---
    if (msg.type === 'pickup_claim' && activeRoom.state === 'playing' && player.alive) {
      if (msg.nonce && !nonceGuard.use(`pickup:${player.id}`, msg.nonce, now)) {
        flagViolation(player, activeRoom, 'REPLAYED_ACTION', `pickup nonce replay`);
        return;
      }
      const lootKey = String(msg.lootId || '');
      const check = validatePickup({
        player,
        lootId: lootKey,
        claimedLoot: activeRoom.claimedLoot,
        lx: msg.x !== undefined ? num(msg.x) : NaN,
        lz: msg.z !== undefined ? num(msg.z) : NaN,
      });
      if (!check.ok) {
        if (check.violation) flagViolation(player, activeRoom, check.violation, check.details);
        return;
      }
      if (msg.kind === 'weapon' && WEAPON_RULES[msg.weaponId]) {
        if (lootKey) activeRoom.claimedLoot.add(lootKey);
        player.ownedWeapons.add(msg.weaponId);
        player.mags[msg.weaponId] = WEAPON_RULES[msg.weaponId].magSize;
        player.unarmed = false;
        player.weaponId = msg.weaponId;
        broadcast(activeRoom, { type: 'loot_taken', lootId: lootKey, byId: player.id });
      } else if (msg.kind === 'armor') {
        if (lootKey) activeRoom.claimedLoot.add(lootKey);
        const lvl = clamp(Math.floor(num(msg.level, 1)), 1, 3);
        player.armor = Math.max(player.armor, lvl === 3 ? 100 : lvl === 2 ? 70 : 45);
        broadcast(activeRoom, { type: 'loot_taken', lootId: lootKey, byId: player.id });
      } else if (msg.kind === 'heal') {
        player.hp = Math.min(100, player.hp + clamp(num(msg.amount, 25), 5, 100));
      } else if (msg.kind === 'attachment' && typeof msg.attachment === 'string') {
        if (lootKey) activeRoom.claimedLoot.add(lootKey);
        player.ownedAttachments.add(msg.attachment);
        broadcast(activeRoom, { type: 'loot_taken', lootId: lootKey, byId: player.id });
      }
      return;
    }

    // --- AUTHORITATIVE RELOAD ---
    if (msg.type === 'reload_claim' && activeRoom.state === 'playing' && player.alive) {
      const wid = String(msg.weaponId || '');
      const check = validateReload({ player, weaponId: wid, weaponRules: WEAPON_RULES, now });
      if (!check.ok) {
        if (check.violation) flagViolation(player, activeRoom, check.violation, check.details);
        return;
      }
      player.lastReloadAt = now;
      player.mags[wid] = check.maxMag;
      return;
    }

    // --- AUTHORITATIVE SHOT EVENT ---
    if (msg.type === 'shot_event' && activeRoom.state === 'playing') {
      const wid = String(msg.weaponId || '');
      const check = validateShot({ player, weaponId: wid, weaponRules: WEAPON_RULES, now });
      if (!check.ok) {
        if (check.violation) flagViolation(player, activeRoom, check.violation, check.details);
        return;
      }
      if (msg.suppressed) {
        const attChk = validateAttachment({ player, attachment: 'suppressor' });
        if (!attChk.ok) flagViolation(player, activeRoom, attChk.violation, attChk.details);
      }
      if (wid !== 'knife') {
        player.mags[wid] = Math.max(0, (player.mags[wid] ?? 0) - 1);
      }
      player.lastShotAt = now;

      broadcast(activeRoom, {
        type: 'remote_shot',
        attackerId: player.id,
        weaponId: wid,
        suppressed: !!msg.suppressed && player.ownedAttachments.has('suppressor'),
        endX: clamp(num(msg.endX, player.x), -WORLD_BOUND, WORLD_BOUND),
        endY: clamp(num(msg.endY, player.y + 1.4), -10, 260),
        endZ: clamp(num(msg.endZ, player.z), -WORLD_BOUND, WORLD_BOUND),
      }, player.id);
      return;
    }

    // --- AUTHORITATIVE HIT VALIDATION & DAMAGE ---
    if (msg.type === 'hit_claim' && activeRoom.state === 'playing') {
      const wid = String(msg.weaponId || '');
      const target = activeRoom.players.get(String(msg.targetId || ''));
      const check = validateHit({ attacker: player, target, weaponId: wid, weaponRules: WEAPON_RULES, mode: activeRoom.mode });
      if (!check.ok) {
        if (check.violation) flagViolation(player, activeRoom, check.violation, check.details);
        return;
      }

      const rule = check.rule;
      const d = check.distance;
      const isHead = !!msg.headshot;
      const isLimb = !!msg.limb;
      let dmg = rule.damage * (isHead ? rule.headshotMult : isLimb ? rule.limbMult : 1.0);
      if (d > 140) dmg *= Math.max(0.68, 1 - (d - 140) / 360);

      if (target.armor > 0 && !isHead) {
        const absorbed = Math.min(target.armor, dmg * 0.38);
        target.armor = Math.max(0, target.armor - absorbed);
        dmg -= absorbed * 0.65;
      }

      player.damageDealt = (player.damageDealt || 0) + dmg;
      target.hp = Math.max(0, target.hp - dmg);
      let eliminated = false;
      if (target.hp <= 0) {
        const hasLivingMate =
          activeRoom.mode !== 'solo' &&
          !target.knocked &&
          [...activeRoom.players.values()].some((o) => o.id !== target.id && o.team === target.team && o.alive && !o.knocked);
        if (hasLivingMate) {
          target.knocked = true;
          target.hp = 100;
          target.knockTimer = 35;
        } else {
          const aliveBefore = [...activeRoom.players.values()].filter((o) => o.alive).length;
          target.alive = false;
          target.knocked = false;
          eliminated = true;
          player.kills++;
          activeRoom.totalKills = (activeRoom.totalKills || 0) + 1;
          activeRoom.killFeed.unshift({
            killer: player.name,
            victim: target.name,
            weapon: wid.toUpperCase(),
            headshot: isHead,
            time: Math.max(0, Math.round((now - activeRoom.matchStartTime) / 1000)),
          });
          if (activeRoom.killFeed.length > 20) activeRoom.killFeed.length = 20;
          finalizePlayerMatchResult(activeRoom, target, aliveBefore);
        }
      }

      broadcast(activeRoom, {
        type: 'hit_confirmed',
        attackerId: player.id,
        attackerName: player.name,
        targetId: target.id,
        targetName: target.name,
        weaponId: wid,
        damage: Math.round(dmg),
        hp: Math.round(target.hp),
        armor: Math.round(target.armor),
        alive: target.alive,
        knocked: target.knocked,
        eliminated,
        headshot: isHead,
      });
      activeRoom.dirty = true;
      checkRoomMatchEnd(activeRoom);
      return;
    }

    // --- AUTHORITATIVE DESTRUCTIBLE ENVIRONMENT SYNC (windows, crates, barrels) ---
    if (msg.type === 'env_destroy' && activeRoom.state === 'playing' && player.alive) {
      if (!rateLimiter.allow(`env:${player.id}`, 12, 2000, now)) return;
      const envId = String(msg.id || '').slice(0, 24);
      if (!/^(win|prop|door)_\d+$/.test(envId)) return;
      if (activeRoom.destroyedEnv.has(envId)) return;
      activeRoom.destroyedEnv.add(envId);
      broadcast(activeRoom, { type: 'env_destroyed', id: envId, byId: player.id });
      return;
    }

    // --- SERVER-VALIDATED HEALING (Prevents >100 HP & duplicate heal spam!) ---
    if (msg.type === 'heal_claim' && activeRoom.state === 'playing' && player.alive && !player.knocked) {
      const invChk = validateInventoryAction({ player, action: 'heal', amount: msg.amount });
      if (!invChk.ok) {
        if (invChk.violation) flagViolation(player, activeRoom, invChk.violation, invChk.details);
        return;
      }
      if (!rateLimiter.allow(`heal:${player.id}`, 1, 1400, now)) return;
      const kind = String(msg.kind || 'bandage');
      if (kind === 'medkit') player.hp = 100;
      else if (kind === 'firstaid') player.hp = Math.min(100, Math.max(player.hp, 75));
      else if (kind === 'bandage') player.hp = Math.min(75, player.hp + 25);
      else if (kind === 'boost') player.hp = Math.min(100, player.hp + 6);
      player.hp = clamp(player.hp, 0, 100);
      activeRoom.dirty = true;
      return;
    }

    // --- SQUAD WAYPOINT PING SYNC ---
    if (msg.type === 'ping_marker' && activeRoom.state === 'playing') {
      const px = clamp(num(msg.x, 0), -WORLD_BOUND, WORLD_BOUND);
      const pz = clamp(num(msg.z, 0), -WORLD_BOUND, WORLD_BOUND);
      const label = String(msg.label || 'PING').slice(0, 16);
      for (const mate of activeRoom.players.values()) {
        if (mate.id !== player.id && (activeRoom.mode === 'solo' ? false : mate.team === player.team)) {
          sendJson(mate.ws, { type: 'squad_ping', from: player.name, x: px, z: pz, label });
        }
      }
      return;
    }

    // --- TEAMMATE REVIVE ---
    if (msg.type === 'revive_claim' && activeRoom.state === 'playing' && player.alive && !player.knocked) {
      const target = activeRoom.players.get(String(msg.targetId || ''));
      if (!target || !target.alive || !target.knocked || target.team !== player.team) return;
      const d = Math.hypot(target.x - player.x, target.z - player.z);
      if (d > 4.5) return;
      target.knocked = false;
      target.hp = 40;
      broadcast(activeRoom, {
        type: 'player_revived',
        reviverName: player.name,
        targetId: target.id,
        targetName: target.name,
        hp: target.hp,
      });
      activeRoom.dirty = true;
    }
  });

  ws.on('close', () => {
    if (spectateRoomRef && spectator) {
      spectateRoomRef.spectators?.delete(spectator.id);
      broadcastRoomState(spectateRoomRef);
      spectateRoomRef = null;
      spectator = null;
    }
    if (!activeRoom || !player) return;
    if (activeRoom.state === 'lobby') {
      removePlayerFromRoom(activeRoom, player.id);
    } else {
      player.disconnected = true;
      player.ready = false;
      player.disconnectAt = Date.now();
      player.ws = null;
      clearRoomCountdown(activeRoom);
      migrateHost(activeRoom);
      broadcastRoomState(activeRoom);
      console.log(`[DISCONNECT] ${player.name} held for ${RECONNECT_GRACE_MS / 1000}s reconnect in ${activeRoom.id}`);
    }
  });
});

// 20 Hz authoritative room sync + safe-zone progression + reconnect expiration
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    for (const p of [...room.players.values()]) {
      if (p.disconnected && p.disconnectAt > 0 && now - p.disconnectAt > RECONNECT_GRACE_MS) {
        console.log(`[TIMEOUT] Removing ${p.name} from ${room.id}`);
        removePlayerFromRoom(room, p.id);
      }
      if (room.state === 'playing' && p.alive && p.knocked) {
        p.knockTimer -= TICK_RATE_MS / 1000;
        p.hp = Math.max(0, (p.knockTimer / 35) * 100);
        if (p.knockTimer <= 0) {
          const aliveBefore = [...room.players.values()].filter((o) => o.alive).length;
          p.alive = false;
          p.knocked = false;
          finalizePlayerMatchResult(room, p, aliveBefore);
          broadcast(room, {
            type: 'hit_confirmed',
            attackerId: 'zone',
            attackerName: 'BLEEDOUT',
            targetId: p.id,
            targetName: p.name,
            weaponId: 'p92',
            damage: 0,
            hp: 0,
            armor: 0,
            alive: false,
            knocked: false,
            eliminated: true,
            headshot: false,
          });
          checkRoomMatchEnd(room);
        }
        room.dirty = true;
      }
    }

    if (room.state === 'playing' && !room.airdropSent && now - room.matchStartTime > 48_000) {
      room.airdropSent = true;
      const ax = room.zone.nextCx + (Math.random() - 0.5) * Math.min(45, room.zone.nextRadius * 0.5);
      const az = room.zone.nextCz + (Math.random() - 0.5) * Math.min(45, room.zone.nextRadius * 0.5);
      broadcast(room, { type: 'airdrop_drop', x: Math.round(ax), z: Math.round(az) });
    }

    // Dynamic World Events scheduler + expiration cleanup (max 3 concurrent)
    if (room.state === 'playing') {
      room.activeEvents ||= [];
      room.completedEvents ||= [];
      for (let i = room.activeEvents.length - 1; i >= 0; i--) {
        const ev = room.activeEvents[i];
        if (now >= ev.expiresAt || ev.state === 'claimed') {
          ev.state = ev.state === 'claimed' ? 'claimed' : 'expired';
          room.completedEvents.unshift(ev);
          if (room.completedEvents.length > 20) room.completedEvents.length = 20;
          room.activeEvents.splice(i, 1);
          broadcast(room, { type: 'world_event_ended', instanceId: ev.instanceId, title: ev.title, state: ev.state });
        }
      }
      if (room.activeEvents.length < 3 && now >= (room.nextEventAt || Infinity)) {
        room.nextEventAt = now + 55_000;
        room.eventSeq = (room.eventSeq || 0) + 1;
        const eligible = store.getLiveEvents().filter((e) => isEventScheduleActive(e, room.mapId, now));
        const cfg = eligible.length > 0 ? eligible[(room.eventSeq - 1) % eligible.length] : null;
        const evType = EVENT_TYPES[(room.seed + room.eventSeq) % EVENT_TYPES.length];
        const inst = createMatchEventInstance({
          type: cfg && room.eventSeq % 2 === 1 ? cfg.type : evType,
          config: cfg && room.eventSeq % 2 === 1 ? cfg : null,
          seed: room.seed,
          zoneCx: room.zone.nextCx,
          zoneCz: room.zone.nextCz,
          zoneRadius: room.zone.nextRadius,
          now,
          seq: room.eventSeq,
        });
        room.activeEvents.push(inst);
        broadcast(room, { type: 'world_event_started', event: inst });
      }
    }

    if (room.state === 'playing') {
      // Enforce custom match duration limit
      const maxDurMs = (room.customConfig?.durationMinutes || 0) * 60_000;
      if (maxDurMs > 0 && now - room.matchStartTime >= maxDurMs) {
        forceEndRoomMatch(room, `Match duration limit (${room.customConfig.durationMinutes}m) reached.`);
        continue;
      }

      const z = room.zone;
      const zoneMult = room.customConfig?.zoneSpeedMult ?? 1.0;
      const dt = (TICK_RATE_MS / 1000) * zoneMult;
      z.timer -= dt;
      const phase = ZONE_PHASES[Math.min(z.phaseIndex, ZONE_PHASES.length - 1)];
      if (z.state === 'waiting' && z.timer <= 0) {
        z.state = 'shrinking';
        z.timer = phase.shrink;
      } else if (z.state === 'shrinking') {
        const step = dt / Math.max(0.1, z.timer + dt);
        z.cx += (z.nextCx - z.cx) * step;
        z.cz += (z.nextCz - z.cz) * step;
        z.radius += (z.nextRadius - z.radius) * step;
        if (z.timer <= 0) {
          z.cx = z.nextCx;
          z.cz = z.nextCz;
          z.radius = z.nextRadius;
          if (z.phaseIndex < ZONE_PHASES.length - 1) {
            z.phaseIndex++;
            const np = ZONE_PHASES[z.phaseIndex];
            z.state = 'waiting';
            z.timer = np.wait;
            z.nextRadius = np.radius;
            z.nextCx += (Math.random() - 0.5) * (z.radius * 0.35);
            z.nextCz += (Math.random() - 0.5) * (z.radius * 0.35);
          } else {
            z.timer = 0;
          }
        }
      }

      if (room.dirty) {
        room.dirty = false;
        broadcast(room, {
          type: 'world_snapshot',
          players: [...room.players.values()].map(serializePlayer),
          zone: z,
        }, null, false);
        broadcastSpectators(room);
      }
    }
  }
}, TICK_RATE_MS);

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`APEX ZONE v3.1 server listening on ws://0.0.0.0:${PORT} (CORS allowlist: ${ALLOWED_ORIGINS.join(', ')})`);
  console.log(`[SECURITY] FORCE_HTTPS=${FORCE_HTTPS ? 'ON' : 'OFF'} • DB mode=0600 • scrypt KDF • SHA-256 hashed tokens • TOTP 2FA ready`);
  if (IS_EPHEMERAL_ADMIN_KEY) {
    console.log(`[ADMIN] Ephemeral ADMIN_KEY for this session: ${ADMIN_KEY} (set env ADMIN_KEY to pin it)`);
  }
});
