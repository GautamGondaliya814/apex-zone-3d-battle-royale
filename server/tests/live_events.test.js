// APEX ZONE — Automated Live Events & Dynamic World Events Tests
// Run with: node --test server/tests/live_events.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  EVENT_TYPES,
  createMatchEventInstance,
  isEventScheduleActive,
  makeDefaultEventConfigs,
  sanitizeEventConfig,
  validateAndClaimEventReward,
} from '../events.js';
import { GameStore } from '../store.js';

test('all 7 dynamic event types & seeded multiplayer sync produce identical coordinates', () => {
  assert.equal(EVENT_TYPES.length, 7);
  for (const t of EVENT_TYPES) {
    const a = createMatchEventInstance({ type: t, seed: 4242, zoneCx: 10, zoneCz: -15, zoneRadius: 240, now: 1000, seq: 2 });
    const b = createMatchEventInstance({ type: t, seed: 4242, zoneCx: 10, zoneCz: -15, zoneRadius: 240, now: 1000, seq: 2 });
    assert.equal(a.instanceId, b.instanceId);
    assert.equal(a.x, b.x);
    assert.equal(a.z, b.z);
    assert.equal(a.state, 'active');
    assert.ok(a.expiresAt > a.startedAt);
  }
});

test('supply drop & treasure cache enforce single-claim duplicate prevention and range check', () => {
  const ev = createMatchEventInstance({ type: 'supply_drop', seed: 99, zoneCx: 0, zoneCz: 0, zoneRadius: 120, now: 10_000, seq: 1 });
  const acc1 = { accountId: 'a1', xp: 0, bp: 0, eventPoints: 0, eventBadges: [], unlockedCosmetics: [], completedEventHistory: [] };
  const acc2 = { accountId: 'a2', xp: 0, bp: 0, eventPoints: 0, eventBadges: [], unlockedCosmetics: [], completedEventHistory: [] };

  // Too far away -> rejected!
  const far = validateAndClaimEventReward({ event: ev, account: acc1, player: { x: ev.x + 200, z: ev.z }, action: 'collect_loot', now: 12_000 });
  assert.equal(far.ok, false);

  // First valid claim succeeds and marks crate claimed
  const ok1 = validateAndClaimEventReward({ event: ev, account: acc1, player: { x: ev.x + 2, z: ev.z + 2 }, action: 'collect_loot', now: 12_000 });
  assert.equal(ok1.ok, true);
  assert.equal(ev.state, 'claimed');
  assert.ok(acc1.xp > 0 && acc1.bp > 0 && acc1.eventPoints > 0);
  assert.equal(acc1.completedEventHistory.length, 1);

  // Duplicate claim by same or different player is blocked!
  const dup1 = validateAndClaimEventReward({ event: ev, account: acc1, player: { x: ev.x, z: ev.z }, action: 'collect_loot', now: 12_500 });
  const dup2 = validateAndClaimEventReward({ event: ev, account: acc2, player: { x: ev.x, z: ev.z }, action: 'collect_loot', now: 12_600 });
  assert.equal(dup1.ok, false);
  assert.equal(dup1.duplicate, true);
  assert.equal(dup2.ok, false);
  assert.equal(dup2.duplicate, true);

  // Expired event cannot be claimed
  const expEv = createMatchEventInstance({ type: 'special_loot_zone', seed: 55, now: 1000, seq: 3 });
  const expRes = validateAndClaimEventReward({ event: expEv, account: acc2, player: { x: expEv.x, z: expEv.z }, action: 'visit_zone', now: expEv.expiresAt + 100 });
  assert.equal(expRes.ok, false);
});

test('event scheduling, map filtering, seasonal presets & admin CRUD persistence', () => {
  const presets = makeDefaultEventConfigs(1000);
  assert.equal(presets.length, 4);
  assert.ok(presets.some((p) => p.seasonTheme === 'winter'));
  assert.ok(presets.some((p) => p.seasonTheme === 'monsoon'));
  assert.ok(presets.some((p) => p.seasonTheme === 'festival'));

  const scheduled = sanitizeEventConfig({
    name: 'FUTURE CONVOY',
    type: 'military_convoy',
    mapIds: ['desert_frontier'],
    startAt: 5000,
    endAt: 10000,
    enabled: true,
    reward: { xp: 300, eventPoints: 90, bp: 150, badge: 'CONVOY ACE' },
  });
  assert.equal(isEventScheduleActive(scheduled, 'desert_frontier', 3000), false); // future
  assert.equal(isEventScheduleActive(scheduled, 'desert_frontier', 6000), true);  // live
  assert.equal(isEventScheduleActive(scheduled, 'snow_valley', 6000), false);     // wrong map
  assert.equal(isEventScheduleActive(scheduled, 'desert_frontier', 12000), false); // expired

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex_evt_'));
  try {
    const store = new GameStore(path.join(dir, 'db.json'));
    const created = store.upsertLiveEvent(scheduled);
    assert.ok(store.getLiveEvents().some((e) => e.id === created.id));
    assert.equal(store.toggleLiveEvent(created.id, false).event.enabled, false);
    assert.equal(store.deleteLiveEvent(created.id).ok, true);
    assert.ok(!store.getLiveEvents().some((e) => e.id === created.id));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
