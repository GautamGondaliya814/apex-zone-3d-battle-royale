// APEX ZONE — Automated Server Security, Anti-Cheat, Ranked, Leaderboard & Season Tests
// Run with: node --test server/tests/competitive.test.js (zero external deps!)

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  RANKS,
  buildLeaderboard,
  calculateMatchRewards,
  calculateRankDelta,
  canJoinRankedTeam,
  computeSeasonResetRp,
  findBestRankedRoom,
  getIsoWeekKey,
  getRankDivision,
  getRankForRp,
} from '../ranked.js';
import {
  ActionRateLimiter,
  SUSPICION_THRESHOLDS,
  applySuspicion,
  decaySuspicion,
  validateAttachment,
  validateHit,
  validateMovement,
  validatePickup,
  validateReload,
  validateShot,
} from '../antiCheat.js';
import { GameStore } from '../store.js';

const RULES = {
  m416: { damage: 28, headshotMult: 2.1, limbMult: 0.72, fireRate: 10.5, magSize: 30, range: 265, reloadTime: 2.1 },
  p92:  { damage: 18, headshotMult: 1.8, limbMult: 0.72, fireRate: 5.5,  magSize: 15, range: 100, reloadTime: 1.5 },
};

test('movement validation allows normal sprint, absorbs lag spike, flags teleport & speedhack', () => {
  const player = { x: 10, y: 2, z: 10, moveCredit: 6.0 };
  // Normal sprint (0.5m in 0.05s = 10 m/s)
  const ok1 = validateMovement({ player, nx: 10.5, ny: 2, nz: 10, inVehicle: false, isDropping: false, stance: 'stand', dt: 0.05 });
  assert.equal(ok1.ok, true);
  assert.equal(ok1.violation, null);

  // Brief lag burst absorbed cleanly by burst credit (NO false positive!)
  const lag = validateMovement({ player, nx: 15.0, ny: 2, nz: 10, inVehicle: false, isDropping: false, stance: 'stand', dt: 0.05 });
  assert.equal(lag.ok, true);
  assert.equal(lag.violation, null);
  assert.equal(lag.lagAbsorbed, true);

  // Sustained speedhack after credit depleted
  player.moveCredit = 0;
  const speed = validateMovement({ player, nx: 22.0, ny: 2, nz: 10, inVehicle: false, isDropping: false, stance: 'stand', dt: 0.05 });
  assert.equal(speed.ok, false);
  assert.equal(speed.violation, 'SPEED_HACK');

  // Instant teleport (90m)
  const tp = validateMovement({ player, nx: 100.0, ny: 2, nz: 10, inVehicle: false, isDropping: false, stance: 'stand', dt: 0.05 });
  assert.equal(tp.ok, false);
  assert.equal(tp.violation, 'TELEPORT');
});

test('weapon, attachment, ammo, fire-rate & reload validation block exploits', () => {
  const p = {
    alive: true,
    knocked: false,
    ownedWeapons: new Set(['m416']),
    ownedAttachments: new Set(),
    mags: { m416: 1 },
    lastShotAt: 1000,
    lastReloadAt: 1000,
  };

  // Unowned weapon rejected
  assert.equal(validateShot({ player: p, weaponId: 'p92', weaponRules: RULES, now: 2000 }).violation, 'UNAUTH_WEAPON');
  // Fire-rate spam rejected
  assert.equal(validateShot({ player: p, weaponId: 'm416', weaponRules: RULES, now: 1015 }).violation, 'FIRE_RATE_EXPLOIT');
  // Valid shot allowed
  assert.equal(validateShot({ player: p, weaponId: 'm416', weaponRules: RULES, now: 1200 }).ok, true);
  // Empty mag rejected
  p.mags.m416 = 0;
  assert.equal(validateShot({ player: p, weaponId: 'm416', weaponRules: RULES, now: 1400 }).violation, 'AMMO_EXPLOIT');
  // Premature reload rejected
  assert.equal(validateReload({ player: p, weaponId: 'm416', weaponRules: RULES, now: 1200 }).violation, 'PREMATURE_RELOAD');
  // Valid reload after cooldown
  const rl = validateReload({ player: p, weaponId: 'm416', weaponRules: RULES, now: 3000 });
  assert.equal(rl.ok, true);
  assert.equal(rl.maxMag, 30);
  // Unowned attachment rejected
  assert.equal(validateAttachment({ player: p, attachment: 'suppressor' }).violation, 'UNAUTH_ATTACHMENT');
  p.ownedAttachments.add('suppressor');
  assert.equal(validateAttachment({ player: p, attachment: 'suppressor' }).ok, true);
});

test('hit validation checks range, friendly fire, dead shooter & aim cone', () => {
  const attacker = { id: 'a', alive: true, knocked: false, team: 1, x: 0, z: 0, yaw: 0, ownedWeapons: new Set(['m416']) };
  const targetAhead = { id: 'b', alive: true, team: 2, x: 0, z: -40 };
  const mate = { id: 'c', alive: true, team: 1, x: 0, z: -20 };
  const far = { id: 'd', alive: true, team: 2, x: 0, z: -400 };
  const behind = { id: 'e', alive: true, team: 2, x: 0, z: 40 };

  assert.equal(validateHit({ attacker, target: targetAhead, weaponId: 'm416', weaponRules: RULES, mode: 'squad' }).ok, true);
  assert.equal(validateHit({ attacker, target: mate, weaponId: 'm416', weaponRules: RULES, mode: 'squad' }).violation, 'FRIENDLY_FIRE_ATTEMPT');
  assert.equal(validateHit({ attacker, target: far, weaponId: 'm416', weaponRules: RULES, mode: 'squad' }).violation, 'INVALID_HIT_RANGE');
  assert.equal(validateHit({ attacker, target: behind, weaponId: 'm416', weaponRules: RULES, mode: 'squad' }).violation, 'INVALID_HIT_ANGLE');
});

test('loot dedupe & range check prevent vacuum and duplicate pickup hacks', () => {
  const p = { x: 10, z: 10 };
  const claimed = new Set(['loot_1']);
  assert.equal(validatePickup({ player: p, lootId: 'loot_1', claimedLoot: claimed, lx: 10, lz: 10 }).violation, 'DUPLICATE_LOOT');
  assert.equal(validatePickup({ player: p, lootId: 'loot_2', claimedLoot: claimed, lx: 80, lz: 80 }).violation, 'LOOT_RANGE');
  assert.equal(validatePickup({ player: p, lootId: 'loot_3', claimedLoot: claimed, lx: 12, lz: 11 }).ok, true);
});

test('suspicion scoring decays cleanly and never auto-permabans', () => {
  const now = 1_000_000;
  const acc = { suspicionScore: 0, status: 'active', lastSuspicionAt: now };
  const r1 = applySuspicion(acc, 'REPORT_RECEIVED', 3, now);
  assert.equal(r1.escalatedTo, null);
  assert.equal(acc.status, 'active'); // Single report NEVER bans!

  // Crossing flag threshold flags account
  applySuspicion(acc, 'SPEED_HACK', SUSPICION_THRESHOLDS.FLAG_FOR_REVIEW + 2, now);
  assert.equal(acc.status, 'flagged');

  // Crossing temp suspend threshold suspends temporarily (never permanent auto-ban!)
  applySuspicion(acc, 'TELEPORT', 80, now);
  assert.equal(acc.status, 'suspended');
  assert.notEqual(acc.status, 'banned');

  // Minor suspicion decays cleanly over time
  const cleanAcc = { suspicionScore: 30, status: 'active', lastSuspicionAt: now };
  decaySuspicion(cleanAcc, now + 15 * 60_000);
  assert.equal(cleanAcc.suspicionScore, 0);
});

test('rate limiter enforces window cap cleanly', () => {
  const rl = new ActionRateLimiter();
  assert.equal(rl.allow('k', 2, 1000, 100), true);
  assert.equal(rl.allow('k', 2, 1000, 200), true);
  assert.equal(rl.allow('k', 2, 1000, 300), false);
  assert.equal(rl.allow('k', 2, 1000, 1200), true);
});

test('all 8 ranks, ranked RP delta, promotion/demotion, casual 0 RP & SBMM spread', () => {
  assert.deepEqual(RANKS.map((r) => r.name), ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Crown', 'Ace', 'Master']);
  assert.equal(getRankForRp(500).name, 'Bronze');
  assert.equal(getRankForRp(1300).name, 'Silver');
  assert.equal(getRankForRp(3600).name, 'Master');

  // Casual grants 0 RP
  const cas = calculateRankDelta({ placement: 1, total: 20, kills: 10, currentRp: 1500, matchType: 'casual' });
  assert.equal(cas.rpDelta, 0);
  assert.equal(cas.newRp, 1500);

  // Win promotes Silver -> Gold
  const promo = calculateRankDelta({ placement: 1, total: 20, kills: 6, damage: 650, survivedSec: 520, currentRp: 1475, avgLobbyRp: 1550, matchType: 'ranked' });
  assert.equal(promo.promoted, true);
  assert.equal(promo.oldRank, 'Silver');
  assert.equal(promo.newRank, 'Gold');

  // Early death in Master demotes
  const demo = calculateRankDelta({ placement: 20, total: 20, kills: 0, damage: 0, survivedSec: 15, currentRp: 3510, avgLobbyRp: 3300, matchType: 'ranked' });
  assert.equal(demo.demoted, true);
  assert.equal(demo.newRank, 'Ace');

  // Team spread check blocks Bronze + Master in ranked
  assert.equal(canJoinRankedTeam([1000], 3500).ok, false);
  assert.equal(canJoinRankedTeam([1900], 2200).ok, true);

  // SBMM room matcher picks closest RP room
  const rooms = [
    { id: 'R1', state: 'lobby', matchType: 'ranked', mode: 'squad', createdAt: 1000, players: new Map([['p1', { rp: 2800 }]]) },
    { id: 'R2', state: 'lobby', matchType: 'ranked', mode: 'squad', createdAt: 1000, players: new Map([['p2', { rp: 1550 }]]) },
  ];
  assert.equal(findBestRankedRoom(rooms, 1600, 'squad', 20, 2000)?.id, 'R2');

  // Rewards scale higher in ranked
  const rc = calculateMatchRewards({ placement: 1, total: 20, kills: 4, damage: 400, survivedSec: 300, matchType: 'casual' });
  const rr = calculateMatchRewards({ placement: 1, total: 20, kills: 4, damage: 400, survivedSec: 300, matchType: 'ranked' });
  assert.ok(rr.xpEarned > rc.xpEarned);

  // Rank divisions (IV -> I) and RP-to-next-tier calculation
  const b4 = getRankDivision(0);
  assert.equal(b4.label, 'Bronze IV');
  assert.equal(b4.nextLabel, 'Bronze III');
  assert.equal(b4.rpToNext, 300);

  const g2 = getRankDivision(1700);
  assert.equal(g2.label, 'Gold II');
  assert.equal(g2.nextLabel, 'Gold I');
  assert.equal(g2.rpToNext, 100);

  const g1 = getRankDivision(1850);
  assert.equal(g1.label, 'Gold I');
  assert.equal(g1.nextLabel, 'Platinum IV');
  assert.equal(g1.rpToNext, 50);

  const master = getRankDivision(3650);
  assert.equal(master.division, '');
  assert.equal(master.nextLabel, 'MAX TIER');
  assert.equal(master.rpToNext, 0);
  assert.equal(master.pct, 100);
});

test('leaderboards (all 5 scopes), season rewards, duplicate claim guard & soft reset', () => {
  const wk = getIsoWeekKey();
  const accounts = [
    { playerId: 'AZ-1', name: 'ALPHA', region: 'NA', rp: 3600, wins: 12, kills: 90, matches: 20, status: 'active', seasonStats: { seasonId: 'S1', rp: 3600, wins: 12, kills: 90, matches: 20 }, weekly: { weekKey: wk, rpGained: 120, wins: 2, kills: 10, matches: 3 } },
    { playerId: 'AZ-2', name: 'BRAVO', region: 'EU', rp: 2800, wins: 6,  kills: 50, matches: 14, status: 'active', seasonStats: { seasonId: 'S1', rp: 2800, wins: 6,  kills: 50, matches: 14 }, weekly: { weekKey: wk, rpGained: 260, wins: 4, kills: 20, matches: 5 } },
    { playerId: 'AZ-3', name: 'CHTR',  region: 'NA', rp: 9999, wins: 99, kills: 999, matches: 99, status: 'banned', seasonStats: { seasonId: 'S1', rp: 9999, wins: 99, kills: 999, matches: 99 } },
  ];

  // Banned accounts excluded from leaderboards!
  assert.equal(buildLeaderboard({ accounts, scope: 'global' }).length, 2);
  assert.equal(buildLeaderboard({ accounts, scope: 'global' })[0].name, 'ALPHA');
  assert.equal(buildLeaderboard({ accounts, scope: 'regional', region: 'EU' })[0].name, 'BRAVO');
  assert.equal(buildLeaderboard({ accounts, scope: 'friends', friendIds: ['AZ-2'] })[0].name, 'BRAVO');
  assert.equal(buildLeaderboard({ accounts, scope: 'weekly', weekKey: wk })[0].name, 'BRAVO');
  assert.equal(buildLeaderboard({ accounts, scope: 'seasonal', seasonId: 'S1' })[0].name, 'ALPHA');

  // Persistent GameStore + season reward duplicate guard + soft reset
  const tmpFile = path.join(os.tmpdir(), `apex_test_${Date.now()}.json`);
  try {
    const store = new GameStore(tmpFile);
    const acc = store.getOrCreateAccount({ token: 'tok_unit_test_1', name: 'TESTER', region: 'APAC' });
    acc.rp = 3550;
    acc.peakRp = 3550;
    acc.seasonStats.peakRp = 3550;

    const claim1 = store.claimSeasonReward(acc, 'S1', 'gold');
    assert.equal(claim1.ok, true);
    const claim2 = store.claimSeasonReward(acc, 'S1', 'gold');
    assert.equal(claim2.ok, false); // Duplicate claim blocked!

    const reset = store.resetSeason('Season 2: Apex Storm');
    assert.equal(reset.archivedSeasonId, 'S1');
    assert.equal(store.data.season.id, 'S2');
    assert.equal(acc.rp, computeSeasonResetRp(3550));
    assert.ok(store.data.seasonHistory.length === 1);
    assert.ok(fs.existsSync(tmpFile));
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});
