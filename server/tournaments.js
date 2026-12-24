// APEX ZONE — Custom Matches & Multi-Round Tournament System
// Zero external dependencies; uses Node built-in crypto (scryptSync + timingSafeEqual).

import crypto from 'node:crypto';

export const VALID_LOOT_LEVELS = new Set(['low', 'normal', 'high', 'ultra']);
export const VALID_START_CONDITIONS = new Set(['host', 'full', 'min_players']);
export const VALID_MAP_IDS = new Set(['green_island', 'desert_frontier', 'tropical_jungle', 'snow_valley']);
export const VALID_MODES = new Set(['solo', 'duo', 'squad', 'tdm']);
export const VALID_PERSPECTIVES = new Set(['both', 'tpp', 'fpp']);

export function hashPassword(password) {
  const clean = String(password || '');
  if (!clean) return null;
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash) return true;
  if (typeof password !== 'string' || !password) return false;
  const [salt, expectedHex] = String(storedHash).split(':');
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeCustomMatchConfig(raw = {}) {
  const mode = VALID_MODES.has(raw.mode) ? raw.mode : 'squad';
  const mapId = VALID_MAP_IDS.has(raw.mapId) ? raw.mapId : 'green_island';
  const maxPlayers = Math.round(clampNum(raw.maxPlayers, 2, 20, 20));
  const durationMinutes = Math.round(clampNum(raw.durationMinutes, 5, 45, 20));
  const zoneSpeedMult = Number(clampNum(raw.zoneSpeedMult, 0.5, 2.0, 1.0).toFixed(2));
  const lootLevel = VALID_LOOT_LEVELS.has(raw.lootLevel) ? raw.lootLevel : 'normal';
  const startCondition = VALID_START_CONDITIONS.has(raw.startCondition) ? raw.startCondition : 'host';
  const minPlayersToStart = Math.round(clampNum(raw.minPlayersToStart, 1, maxPlayers, Math.min(2, maxPlayers)));
  const rawPass = typeof raw.password === 'string' ? raw.password.trim().slice(0, 40) : '';
  const passwordHash = rawPass ? hashPassword(rawPass) : null;
  const isPrivate = !!raw.isPrivate || !!passwordHash;
  const name = String(raw.name || 'Custom Match').trim().slice(0, 36) || 'Custom Match';

  return {
    name,
    mapId,
    mode,
    maxPlayers,
    passwordHash,
    hasPassword: !!passwordHash,
    isPrivate,
    botFill: raw.botFill !== false,
    durationMinutes,
    zoneSpeedMult,
    lootLevel,
    startCondition,
    minPlayersToStart,
    allowSpectators: raw.allowSpectators !== false,
    friendlyFire: !!raw.friendlyFire,
    perspective: VALID_PERSPECTIVES.has(raw.perspective) ? raw.perspective : 'both',
    tournamentId: typeof raw.tournamentId === 'string' ? raw.tournamentId.slice(0, 32) : '',
    roundIndex: Number.isInteger(raw.roundIndex) ? raw.roundIndex : -1,
    bracketMatchId: typeof raw.bracketMatchId === 'string' ? raw.bracketMatchId.slice(0, 32) : '',
  };
}

export function publicCustomMatchConfig(cfg) {
  if (!cfg) return null;
  return {
    name: cfg.name,
    mapId: cfg.mapId,
    mode: cfg.mode,
    maxPlayers: cfg.maxPlayers,
    hasPassword: !!cfg.hasPassword,
    isPrivate: !!cfg.isPrivate,
    botFill: !!cfg.botFill,
    durationMinutes: cfg.durationMinutes,
    zoneSpeedMult: cfg.zoneSpeedMult,
    lootLevel: cfg.lootLevel,
    startCondition: cfg.startCondition,
    minPlayersToStart: cfg.minPlayersToStart,
    allowSpectators: cfg.allowSpectators !== false,
    friendlyFire: !!cfg.friendlyFire,
    perspective: VALID_PERSPECTIVES.has(cfg.perspective) ? cfg.perspective : 'both',
    tournamentId: cfg.tournamentId || '',
    roundIndex: cfg.roundIndex ?? -1,
    bracketMatchId: cfg.bracketMatchId || '',
  };
}

export class TournamentManager {
  constructor(store) {
    this.store = store;
    if (!Array.isArray(this.store.data.tournaments)) {
      this.store.data.tournaments = [];
    }
  }

  _list() {
    if (!Array.isArray(this.store.data.tournaments)) {
      this.store.data.tournaments = [];
    }
    return this.store.data.tournaments;
  }

  getById(id) {
    return this._list().find((t) => t.id === id) || null;
  }

  createTournament({
    name,
    organizerId = '',
    organizerName = 'ORGANIZER',
    mapId = 'green_island',
    mode = 'squad',
    maxTeams = 8,
    teamSize,
    rounds = 3,
    scheduledAt = '',
    rules = {},
  }) {
    const safeMode = VALID_MODES.has(mode) ? mode : 'squad';
    const defaultSize = safeMode === 'solo' ? 1 : safeMode === 'duo' ? 2 : 4;
    const safeTeamSize = Math.round(clampNum(teamSize, 1, 4, defaultSize));
    const safeMaxTeams = Math.round(clampNum(maxTeams, 2, 16, 8));
    const safeRounds = Math.round(clampNum(rounds, 1, 4, Math.ceil(Math.log2(safeMaxTeams))));
    const now = Date.now();

    const t = {
      id: 'trn_' + crypto.randomBytes(4).toString('hex'),
      name: String(name || 'APEX Cup').trim().slice(0, 48) || 'APEX Cup',
      organizerId: String(organizerId || ''),
      organizerName: String(organizerName || 'ORGANIZER').slice(0, 18),
      mapId: VALID_MAP_IDS.has(mapId) ? mapId : 'green_island',
      mode: safeMode,
      maxTeams: safeMaxTeams,
      teamSize: safeTeamSize,
      playerLimit: safeMaxTeams * safeTeamSize,
      roundsRequested: safeRounds,
      scheduledAt: String(scheduledAt || new Date(now + 3600_000).toISOString()).slice(0, 32),
      createdAt: now,
      status: 'registration', // 'registration' | 'in_progress' | 'completed'
      rules: {
        lootLevel: VALID_LOOT_LEVELS.has(rules?.lootLevel) ? rules.lootLevel : 'normal',
        zoneSpeedMult: Number(clampNum(rules?.zoneSpeedMult, 0.5, 2.0, 1.0).toFixed(2)),
        durationMinutes: Math.round(clampNum(rules?.durationMinutes, 5, 45, 20)),
        winPoints: Math.round(clampNum(rules?.winPoints, 1, 50, 10)),
        killPoints: Math.round(clampNum(rules?.killPoints, 0, 10, 1)),
        botFill: rules?.botFill !== false,
      },
      teams: [],
      brackets: [], // Array<Array<BracketMatch>>
      results: [],  // Flat match history
      winnerTeamId: '',
      winnerTeamName: '',
      announcement: '',
    };

    this._list().unshift(t);
    if (this._list().length > 50) this._list().length = 50;
    this.store.scheduleSave();
    return { ok: true, tournament: t };
  }

  registerTeam({ tournamentId, teamName, captainId, captainName, members = [] }) {
    const t = this.getById(tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (t.status !== 'registration') return { ok: false, error: 'Registration is closed.' };
    if (t.teams.length >= t.maxTeams) return { ok: false, error: `Tournament full (${t.maxTeams} teams).` };
    if (!captainId) return { ok: false, error: 'Authentication required to register.' };

    const cleanName = String(teamName || `${captainName}'s Squad`).trim().slice(0, 28);
    if (cleanName.length < 2) return { ok: false, error: 'Team name too short.' };

    if (t.teams.some((tm) => tm.name.toLowerCase() === cleanName.toLowerCase())) {
      return { ok: false, error: 'Team name is already registered.' };
    }
    if (t.teams.some((tm) => tm.captainId === captainId || tm.members.some((m) => m.playerId === captainId))) {
      return { ok: false, error: 'You are already registered on a team in this tournament.' };
    }

    const cleanedMembers = [{ playerId: captainId, name: String(captainName || 'CAPTAIN').slice(0, 16) }];
    if (Array.isArray(members)) {
      for (const m of members) {
        if (cleanedMembers.length >= t.teamSize) break;
        const pid = String(m?.playerId || '').trim().slice(0, 24);
        const nm = String(m?.name || pid).trim().slice(0, 16);
        if (!pid || cleanedMembers.some((x) => x.playerId === pid)) continue;
        if (t.teams.some((tm) => tm.members.some((x) => x.playerId === pid))) continue;
        cleanedMembers.push({ playerId: pid, name: nm });
      }
    }

    const team = {
      id: 'tm_' + crypto.randomBytes(4).toString('hex'),
      name: cleanName,
      captainId,
      captainName: String(captainName || 'CAPTAIN').slice(0, 16),
      members: cleanedMembers,
      registeredAt: Date.now(),
      wins: 0,
      losses: 0,
      kills: 0,
      points: 0,
      matchesPlayed: 0,
      eliminated: false,
    };

    t.teams.push(team);
    this.store.scheduleSave();
    return { ok: true, team, tournament: t };
  }

  withdrawTeam({ tournamentId, teamId, requesterId, isAdmin = false }) {
    const t = this.getById(tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (t.status !== 'registration' && !isAdmin) {
      return { ok: false, error: 'Cannot withdraw after bracket has started.' };
    }
    const idx = t.teams.findIndex((tm) => tm.id === teamId);
    if (idx === -1) return { ok: false, error: 'Team not found.' };
    const tm = t.teams[idx];
    if (!isAdmin && tm.captainId !== requesterId && t.organizerId !== requesterId) {
      return { ok: false, error: 'Not authorized to remove this team.' };
    }
    t.teams.splice(idx, 1);
    this.store.scheduleSave();
    return { ok: true, tournament: t };
  }

  generateBracket(tournamentId, requesterId = '', isAdmin = false) {
    const t = this.getById(tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (!isAdmin && t.organizerId !== requesterId) {
      return { ok: false, error: 'Only the organizer or an admin can generate the bracket.' };
    }
    if (t.teams.length < 2) {
      return { ok: false, error: 'Need at least 2 registered teams to generate a bracket.' };
    }

    // Pad to next power of 2 for clean multi-round bracket with automatic BYEs
    const count = t.teams.length;
    let size = 2;
    while (size < count) size *= 2;
    const totalRounds = Math.log2(size);

    // Fisher-Yates shuffle copy for fair seeding
    const seeded = [...t.teams];
    for (let i = seeded.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [seeded[i], seeded[j]] = [seeded[j], seeded[i]];
    }

    const brackets = [];
    const baseMs = Date.parse(t.scheduledAt) || Date.now();

    for (let r = 0; r < totalRounds; r++) {
      const matchCount = size / Math.pow(2, r + 1);
      const roundMatches = [];
      for (let m = 0; m < matchCount; m++) {
        roundMatches.push({
          id: `bm_r${r + 1}_m${m + 1}`,
          roundIndex: r,
          matchIndex: m,
          label: r === totalRounds - 1 ? 'GRAND FINAL' : r === totalRounds - 2 ? 'SEMI-FINAL' : `ROUND ${r + 1} • M${m + 1}`,
          scheduledAt: new Date(baseMs + r * 35 * 60_000 + m * 5 * 60_000).toISOString(),
          roomId: '',
          teamAId: '',
          teamBId: '',
          winnerTeamId: '',
          scoreA: 0,
          scoreB: 0,
          killsA: 0,
          killsB: 0,
          status: 'pending', // 'pending' | 'live' | 'completed'
        });
      }
      brackets.push(roundMatches);
    }

    // Populate Round 1 and auto-advance BYEs
    for (let i = 0; i < size / 2; i++) {
      const a = seeded[i * 2] || null;
      const b = seeded[i * 2 + 1] || null;
      const match = brackets[0][i];
      match.teamAId = a ? a.id : '';
      match.teamBId = b ? b.id : '';
      if (a && !b) {
        match.winnerTeamId = a.id;
        match.status = 'completed';
        if (brackets[1]) {
          const next = brackets[1][Math.floor(i / 2)];
          if (i % 2 === 0) next.teamAId = a.id;
          else next.teamBId = a.id;
        }
      }
    }

    t.brackets = brackets;
    t.status = 'in_progress';
    t.winnerTeamId = '';
    t.winnerTeamName = '';
    t.announcement = '';
    this.store.scheduleSave();
    return { ok: true, tournament: t };
  }

  recordMatchResult({
    tournamentId,
    roundIndex,
    matchId,
    winnerTeamId,
    killsA = 0,
    killsB = 0,
    requesterId = '',
    isAdmin = false,
  }) {
    const t = this.getById(tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (!isAdmin && t.organizerId !== requesterId) {
      return { ok: false, error: 'Only the organizer or an admin can record match results.' };
    }
    const round = t.brackets[roundIndex];
    if (!round) return { ok: false, error: 'Invalid round.' };
    const match = round.find((m) => m.id === matchId);
    if (!match) return { ok: false, error: 'Bracket match not found.' };
    if (match.status === 'completed') return { ok: false, error: 'Match already completed.' };
    if (!winnerTeamId || (winnerTeamId !== match.teamAId && winnerTeamId !== match.teamBId)) {
      return { ok: false, error: 'Winner must be one of the competing teams.' };
    }

    const teamA = t.teams.find((x) => x.id === match.teamAId);
    const teamB = t.teams.find((x) => x.id === match.teamBId);
    const winPts = t.rules?.winPoints ?? 10;
    const killPts = t.rules?.killPoints ?? 1;

    match.killsA = Math.max(0, Math.round(Number(killsA) || 0));
    match.killsB = Math.max(0, Math.round(Number(killsB) || 0));
    match.scoreA = match.killsA * killPts + (winnerTeamId === match.teamAId ? winPts : 0);
    match.scoreB = match.killsB * killPts + (winnerTeamId === match.teamBId ? winPts : 0);
    match.winnerTeamId = winnerTeamId;
    match.status = 'completed';

    if (teamA) {
      teamA.matchesPlayed++;
      teamA.kills += match.killsA;
      teamA.points += match.scoreA;
      if (winnerTeamId === teamA.id) teamA.wins++;
      else { teamA.losses++; teamA.eliminated = true; }
    }
    if (teamB) {
      teamB.matchesPlayed++;
      teamB.kills += match.killsB;
      teamB.points += match.scoreB;
      if (winnerTeamId === teamB.id) teamB.wins++;
      else { teamB.losses++; teamB.eliminated = true; }
    }

    const winnerTeam = t.teams.find((x) => x.id === winnerTeamId);
    t.results.unshift({
      matchId: match.id,
      roundIndex,
      label: match.label,
      teamAName: teamA?.name || 'BYE',
      teamBName: teamB?.name || 'BYE',
      winnerTeamId,
      winnerTeamName: winnerTeam?.name || 'UNKNOWN',
      scoreA: match.scoreA,
      scoreB: match.scoreB,
      completedAt: Date.now(),
    });

    // Advance winner to next round or crown tournament champion
    if (roundIndex + 1 < t.brackets.length) {
      const next = t.brackets[roundIndex + 1][Math.floor(match.matchIndex / 2)];
      if (match.matchIndex % 2 === 0) next.teamAId = winnerTeamId;
      else next.teamBId = winnerTeamId;
    } else {
      t.status = 'completed';
      t.winnerTeamId = winnerTeamId;
      t.winnerTeamName = winnerTeam?.name || 'UNKNOWN';
      t.announcement = `🏆 CHAMPION: ${t.winnerTeamName} won ${t.name}!`;
    }

    this.store.scheduleSave();
    return { ok: true, match, tournament: t };
  }

  updateConfig(tournamentId, patch = {}, requesterId = '', isAdmin = false) {
    const t = this.getById(tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (!isAdmin && t.organizerId !== requesterId) {
      return { ok: false, error: 'Not authorized to modify tournament settings.' };
    }
    if (patch.name) t.name = String(patch.name).trim().slice(0, 48);
    if (VALID_MAP_IDS.has(patch.mapId)) t.mapId = patch.mapId;
    if (patch.scheduledAt) t.scheduledAt = String(patch.scheduledAt).slice(0, 32);
    if (patch.rules && typeof patch.rules === 'object') {
      if (VALID_LOOT_LEVELS.has(patch.rules.lootLevel)) t.rules.lootLevel = patch.rules.lootLevel;
      if (patch.rules.zoneSpeedMult !== undefined) t.rules.zoneSpeedMult = Number(clampNum(patch.rules.zoneSpeedMult, 0.5, 2.0, t.rules.zoneSpeedMult).toFixed(2));
      if (patch.rules.durationMinutes !== undefined) t.rules.durationMinutes = Math.round(clampNum(patch.rules.durationMinutes, 5, 45, t.rules.durationMinutes));
      if (patch.rules.winPoints !== undefined) t.rules.winPoints = Math.round(clampNum(patch.rules.winPoints, 1, 50, t.rules.winPoints));
      if (patch.rules.killPoints !== undefined) t.rules.killPoints = Math.round(clampNum(patch.rules.killPoints, 0, 10, t.rules.killPoints));
      if (typeof patch.rules.botFill === 'boolean') t.rules.botFill = patch.rules.botFill;
    }
    this.store.scheduleSave();
    return { ok: true, tournament: t };
  }

  computeLeaderboard(t) {
    const winId = t?.status === 'completed' ? t.winnerTeamId : '';
    return [...(t?.teams || [])]
      .sort((a, b) => {
        if (winId) {
          if (a.id === winId) return -1;
          if (b.id === winId) return 1;
        }
        return b.points - a.points || b.wins - a.wins || b.kills - a.kills || a.losses - b.losses;
      })
      .map((tm, idx) => ({
        rank: idx + 1,
        teamId: tm.id,
        name: tm.name,
        captainName: tm.captainName,
        membersCount: tm.members.length,
        wins: tm.wins,
        losses: tm.losses,
        kills: tm.kills,
        points: tm.points,
        matchesPlayed: tm.matchesPlayed,
        eliminated: tm.eliminated,
      }));
  }

  publicList() {
    return this._list().map((t) => ({
      id: t.id,
      name: t.name,
      organizerId: t.organizerId,
      organizerName: t.organizerName,
      mapId: t.mapId,
      mode: t.mode,
      maxTeams: t.maxTeams,
      teamSize: t.teamSize,
      playerLimit: t.playerLimit,
      teamCount: t.teams.length,
      scheduledAt: t.scheduledAt,
      status: t.status,
      winnerTeamName: t.winnerTeamName,
      announcement: t.announcement,
      rules: { ...t.rules },
    }));
  }

  publicDetail(id) {
    const t = this.getById(id);
    if (!t) return null;
    return {
      ...t,
      rules: { ...t.rules },
      teams: t.teams.map((tm) => ({ ...tm, members: [...tm.members] })),
      brackets: t.brackets.map((rnd) => rnd.map((m) => ({ ...m }))),
      results: [...t.results],
      leaderboard: this.computeLeaderboard(t),
    };
  }
}
