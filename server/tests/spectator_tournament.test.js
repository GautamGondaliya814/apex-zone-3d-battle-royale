import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { GameStore } from '../store.js';
import {
  TournamentManager,
  hashPassword,
  publicCustomMatchConfig,
  sanitizeCustomMatchConfig,
  verifyPassword,
} from '../tournaments.js';

function makeTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-trn-test-'));
  return { store: new GameStore(path.join(dir, 'db.json')), dir };
}

test('private match password hashing never stores plaintext and verifies safely', () => {
  const hash = hashPassword('Scrim#2026');
  assert.ok(hash && hash.includes(':'));
  assert.ok(!hash.includes('Scrim#2026'));
  assert.equal(verifyPassword('Scrim#2026', hash), true);
  assert.equal(verifyPassword('wrong-pass', hash), false);
  assert.equal(verifyPassword('', hash), false);
  assert.equal(verifyPassword('anything', null), true);
});

test('sanitizeCustomMatchConfig clamps bounds and public view hides passwordHash', () => {
  const cfg = sanitizeCustomMatchConfig({
    name: 'Pro Scrim Lobby',
    mapId: 'desert_frontier',
    mode: 'duo',
    maxPlayers: 99,
    password: 'secret',
    durationMinutes: 120,
    zoneSpeedMult: 5.0,
    lootLevel: 'ultra',
    startCondition: 'min_players',
    minPlayersToStart: 4,
    allowSpectators: true,
  });
  assert.equal(cfg.maxPlayers, 20);
  assert.equal(cfg.durationMinutes, 45);
  assert.equal(cfg.zoneSpeedMult, 2.0);
  assert.equal(cfg.hasPassword, true);
  assert.equal(cfg.isPrivate, true);
  assert.ok(cfg.passwordHash);

  const pub = publicCustomMatchConfig(cfg);
  assert.equal('passwordHash' in pub, false);
  assert.equal(pub.hasPassword, true);
  assert.equal(pub.lootLevel, 'ultra');
});

test('tournament lifecycle: registration, duplicate guard, multi-round bracket, BYE, leaderboard & winner', () => {
  const { store, dir } = makeTempStore();
  try {
    const tm = new TournamentManager(store);
    const created = tm.createTournament({
      name: 'APEX Winter Cup',
      organizerId: 'AZ-100001',
      organizerName: 'ORG',
      mapId: 'snow_valley',
      mode: 'squad',
      maxTeams: 4,
      teamSize: 4,
      rounds: 2,
      rules: { winPoints: 10, killPoints: 2, lootLevel: 'high' },
    });
    assert.equal(created.ok, true);
    const tid = created.tournament.id;

    // Register 3 teams (so Round 1 includes 1 automatic BYE!)
    const r1 = tm.registerTeam({ tournamentId: tid, teamName: 'Alpha Wolves', captainId: 'AZ-111111', captainName: 'A1' });
    const r2 = tm.registerTeam({ tournamentId: tid, teamName: 'Frost Giants', captainId: 'AZ-222222', captainName: 'B1' });
    const r3 = tm.registerTeam({ tournamentId: tid, teamName: 'Night Hawks', captainId: 'AZ-333333', captainName: 'C1' });
    assert.equal(r1.ok && r2.ok && r3.ok, true);

    // Duplicate team name & duplicate captain rejected
    assert.equal(tm.registerTeam({ tournamentId: tid, teamName: 'alpha wolves', captainId: 'AZ-444444', captainName: 'D1' }).ok, false);
    assert.equal(tm.registerTeam({ tournamentId: tid, teamName: 'Dup Squad', captainId: 'AZ-111111', captainName: 'A1' }).ok, false);

    // Unauthorized bracket generation rejected
    assert.equal(tm.generateBracket(tid, 'AZ-999999', false).ok, false);

    // Organizer generates bracket cleanly
    const br = tm.generateBracket(tid, 'AZ-100001', false);
    assert.equal(br.ok, true);
    assert.equal(br.tournament.brackets.length, 2); // 2 rounds for 3->4 padded bracket

    // Complete all pending matches (semi + grand final)
    const r0Pending = br.tournament.brackets[0].find((m) => m.status === 'pending');
    assert.ok(r0Pending);
    const res1 = tm.recordMatchResult({
      tournamentId: tid,
      roundIndex: 0,
      matchId: r0Pending.id,
      winnerTeamId: r0Pending.teamAId,
      killsA: 5,
      killsB: 2,
      requesterId: 'AZ-100001',
    });
    assert.equal(res1.ok, true);

    const finalMatch = tm.getById(tid).brackets[1][0];
    assert.ok(finalMatch.teamAId && finalMatch.teamBId);

    // Unauthorized result recording rejected
    assert.equal(tm.recordMatchResult({
      tournamentId: tid,
      roundIndex: 1,
      matchId: finalMatch.id,
      winnerTeamId: finalMatch.teamAId,
      requesterId: 'AZ-999999',
      isAdmin: false,
    }).ok, false);

    // Record final winner
    const fin = tm.recordMatchResult({
      tournamentId: tid,
      roundIndex: 1,
      matchId: finalMatch.id,
      winnerTeamId: finalMatch.teamBId,
      killsA: 3,
      killsB: 7,
      requesterId: 'AZ-100001',
    });
    assert.equal(fin.ok, true);
    const detail = tm.publicDetail(tid);
    assert.equal(detail.status, 'completed');
    assert.ok(detail.winnerTeamName.length > 0);
    assert.ok(detail.announcement.includes('CHAMPION'));
    assert.equal(detail.leaderboard[0].teamId, finalMatch.teamBId);
    assert.ok(detail.leaderboard[0].points >= 10 + 14);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tournament withdrawal enforces permissions and locks after start', () => {
  const { store, dir } = makeTempStore();
  try {
    const tm = new TournamentManager(store);
    const { tournament } = tm.createTournament({ name: 'Perm Test', organizerId: 'ORG1', maxTeams: 4, mode: 'duo' });
    const tA = tm.registerTeam({ tournamentId: tournament.id, teamName: 'Team A', captainId: 'CAP1', captainName: 'C1' }).team;
    const tB = tm.registerTeam({ tournamentId: tournament.id, teamName: 'Team B', captainId: 'CAP2', captainName: 'C2' }).team;

    // Random player cannot withdraw Team A
    assert.equal(tm.withdrawTeam({ tournamentId: tournament.id, teamId: tA.id, requesterId: 'OTHER', isAdmin: false }).ok, false);
    // Captain can withdraw Team B during registration
    assert.equal(tm.withdrawTeam({ tournamentId: tournament.id, teamId: tB.id, requesterId: 'CAP2', isAdmin: false }).ok, true);

    // Re-add Team B and start bracket -> non-admin withdrawal blocked
    const tB2 = tm.registerTeam({ tournamentId: tournament.id, teamName: 'Team B', captainId: 'CAP2', captainName: 'C2' }).team;
    tm.generateBracket(tournament.id, 'ORG1', false);
    assert.equal(tm.withdrawTeam({ tournamentId: tournament.id, teamId: tB2.id, requesterId: 'CAP2', isAdmin: false }).ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
