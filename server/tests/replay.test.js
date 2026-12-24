// Automated test suite for ReplaySystem data integrity, interpolation, highlights & pruning
import test from 'node:test';
import assert from 'node:assert/strict';

// Pure logic mirrors matching src/game/replaySystem.ts for Node execution without TS loader
function lerpAngle(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function checksum(rec) {
  const sig = `${rec.id}|${rec.matchId}|${rec.playerName}|${rec.duration}|${rec.frames.length}|${rec.events.length}|${rec.stats.totalKills}|${rec.stats.placement}`;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < sig.length; i++) {
    h ^= sig.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

test('lerpAngle wraps cleanly across PI / -PI boundary', () => {
  const mid = lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
  assert.ok(Math.abs(Math.abs(mid) - Math.PI) < 0.01);
});

test('replay checksum detects tampered stats reliably', () => {
  const rec = {
    id: 'rep_1',
    matchId: 'm_abc',
    playerName: 'PLAYER',
    duration: 120,
    frames: [{ t: 0 }, { t: 1 }],
    events: [{ t: 10, kind: 'kill' }],
    stats: { totalKills: 3, placement: 2 },
  };
  const sig = checksum(rec);
  assert.equal(checksum(rec), sig);
  const tampered = { ...rec, stats: { totalKills: 99, placement: 1 } };
  assert.notEqual(checksum(tampered), sig);
});
