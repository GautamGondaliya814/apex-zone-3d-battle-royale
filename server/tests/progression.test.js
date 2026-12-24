import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LEVEL,
  MAX_SEASON_LEVEL,
  awardAccountXp,
  calculateMatchXp,
  claimDailyLoginReward,
  claimMissionReward,
  ensureAccountProgression,
  equipOrUnlockCosmetic,
  getDailyLoginStatus,
  syncAccountMissions,
  unlockAchievements,
  xpForLevel,
  xpForSeasonLevel,
} from '../progression.js';

function makeAcc() {
  const acc = { level: 1, xp: 0, bp: 200, matches: 0, wins: 0, kills: 0, totalDamage: 0 };
  ensureAccountProgression(acc, Date.parse('2026-12-20T12:00:00Z'));
  return acc;
}

test('Level 1-100 & Season 1-50 XP curves scale monotonically and cap cleanly', () => {
  assert.ok(xpForLevel(1) < xpForLevel(10));
  assert.ok(xpForLevel(10) < xpForLevel(50));
  assert.ok(xpForLevel(50) < xpForLevel(100));
  assert.ok(xpForSeasonLevel(1) < xpForSeasonLevel(50));

  const acc = makeAcc();
  const r = awardAccountXp(acc, 50_000_000);
  assert.equal(r.leveledUp, true);
  assert.equal(acc.level, MAX_LEVEL);
  assert.equal(acc.seasonLevel, MAX_SEASON_LEVEL);
});

test('calculateMatchXp rewards participation, placement, kills, assists, damage & survival', () => {
  const base = calculateMatchXp({ placement: 20, total: 20, kills: 0, assists: 0, damage: 0, survivedSec: 0 });
  const win = calculateMatchXp({ placement: 1, total: 20, kills: 5, assists: 2, damage: 500, survivedSec: 300 });
  assert.ok(base >= 50);
  assert.ok(win > base + 1000);
});

test('7-day daily login enforces consecutive streak, resets on missed day, and blocks duplicate claims', () => {
  const acc = makeAcc();
  const d1 = Date.parse('2026-12-20T12:00:00Z');
  const d2 = Date.parse('2026-12-21T12:00:00Z');
  const d3 = Date.parse('2026-12-22T12:00:00Z');
  const dSkip = Date.parse('2026-12-25T12:00:00Z');

  assert.equal(claimDailyLoginReward(acc, d1).ok, true);
  assert.equal(acc.dailyLogin.streak, 1);
  // Duplicate claim on same UTC day strictly rejected
  assert.equal(claimDailyLoginReward(acc, d1 + 60_000).ok, false);

  assert.equal(claimDailyLoginReward(acc, d2).ok, true);
  assert.equal(acc.dailyLogin.streak, 2);

  // Day 3 unlocks title_scout cosmetic
  assert.equal(claimDailyLoginReward(acc, d3).ok, true);
  assert.equal(acc.dailyLogin.streak, 3);
  assert.ok(acc.unlockedCosmetics.includes('title_scout'));

  // Missing a day resets streak back to 0 -> next claim starts Day 1 again
  const st = getDailyLoginStatus(acc, dSkip);
  assert.equal(st.streak, 0);
  assert.equal(st.nextDay, 1);
  assert.equal(claimDailyLoginReward(acc, dSkip).ok, true);
  assert.equal(acc.dailyLogin.streak, 1);
});

test('daily and weekly missions auto-reset on UTC boundaries and block duplicate claims', () => {
  const acc = makeAcc();
  const day1 = Date.parse('2026-12-20T10:00:00Z'); // Sunday
  const day2 = Date.parse('2026-12-21T10:00:00Z'); // Monday (new UTC day AND new ISO week!)
  syncAccountMissions(acc, day1);

  const dk = acc.missions.list.find((m) => m.id === 'd_kills');
  dk.progress = dk.goal;
  assert.equal(claimMissionReward(acc, 'd_kills', day1).ok, true);
  // Duplicate claim rejected!
  assert.equal(claimMissionReward(acc, 'd_kills', day1).ok, false);

  const wk = acc.missions.list.find((m) => m.id === 'w_kills');
  wk.progress = wk.goal;
  assert.equal(claimMissionReward(acc, 'w_kills', day1).ok, true);

  // Advancing to Monday resets both daily & weekly automatically
  syncAccountMissions(acc, day2);
  assert.equal(acc.missions.list.find((m) => m.id === 'd_kills').claimed, false);
  assert.equal(acc.missions.list.find((m) => m.id === 'd_kills').progress, 0);
  assert.equal(acc.missions.list.find((m) => m.id === 'w_kills').claimed, false);
  assert.equal(acc.missions.list.find((m) => m.id === 'w_kills').progress, 0);
});

test('achievements and cosmetics unlock and validate BP balance', () => {
  const acc = makeAcc();
  acc.kills = 100;
  acc.wins = 10;
  acc.headshots = 12;
  acc.vehicleDistanceM = 6000;
  acc.totalSurvivedSec = 2000;
  acc.totalDamage = 1500;
  acc.missionsClaimedTotal = 5;
  acc.matches = 12;
  unlockAchievements(acc);

  for (const badge of ['FIRST BLOOD', 'FIRST VICTORY', '10 VICTORIES', 'CENTURION (100K)', 'HEADSHOT ACE', 'ROAD WARRIOR', 'SURVIVOR', 'SHARPSHOOTER', 'MISSION MASTER', 'VETERAN']) {
    assert.ok(acc.achievements.includes(badge), `Missing achievement: ${badge}`);
  }

  // Insufficient BP cannot unlock expensive cosmetic
  acc.bp = 10;
  assert.equal(equipOrUnlockCosmetic(acc, 'title_apex').ok, false);
  acc.bp = 700;
  assert.equal(equipOrUnlockCosmetic(acc, 'title_apex').ok, true);
  assert.equal(acc.equippedTitle, 'title_apex');
});
