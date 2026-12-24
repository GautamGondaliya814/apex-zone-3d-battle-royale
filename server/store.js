// APEX ZONE — Atomic Persistent JSON Store (Accounts, Seasons, Anti-Cheat Incidents, Reports)
// Zero external database dependency required; atomic write via temp file + rename prevents corruption.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SEASON_REWARDS,
  VALID_REGIONS,
  computeSeasonResetRp,
  getIsoWeekKey,
  getRankForRp,
} from './ranked.js';
import {
  ensureAccountProgression,
  getDailyLoginStatus,
  xpForLevel,
  xpForSeasonLevel,
} from './progression.js';
import {
  makeDefaultEventConfigs,
  sanitizeEventConfig,
} from './events.js';
import {
  LoginAttemptGuard,
  SECURITY_CONSTANTS,
  buildOtpAuthUri,
  createVerifiedBackup,
  generateBackupCodes,
  generateOpaqueToken,
  generateTotpSecret,
  hashPassword,
  hashToken,
  listVerifiedBackups,
  sanitizeEmail,
  sanitizeText,
  sanitizeUsername,
  timingSafeEqualStr,
  validatePasswordStrength,
  verifyAndReadBackup,
  verifyPasswordHash,
  verifyTotpCode,
} from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.join(__dirname, 'data', 'db.json');

const SEASON_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30-day configurable season
const MAX_INCIDENTS = 2000;
const MAX_REPORTS = 1000;

function makeDefaultSeason(number = 1, now = Date.now()) {
  return {
    id: `S${number}`,
    number,
    name: `Season ${number}: Iron Horizon`,
    startedAt: now,
    endsAt: now + SEASON_DURATION_MS,
    rewards: DEFAULT_SEASON_REWARDS,
  };
}

function makeFreshDb(now = Date.now()) {
  return {
    version: 2,
    accounts: {},
    tokenToAccountId: {},
    emailToAccountId: {},
    sessions: {},
    recoveryTokens: [],
    verifyTokens: [],
    securityLogs: [],
    appeals: [],
    season: makeDefaultSeason(1, now),
    seasonHistory: [],
    incidents: [],
    reports: [],
    tournaments: [],
    liveEvents: makeDefaultEventConfigs(now),
  };
}

export class GameStore {
  constructor(dbPath = DEFAULT_DB_PATH) {
    this.dbPath = dbPath;
    this.backupDir = path.join(path.dirname(dbPath), 'backups');
    this.loginGuard = new LoginAttemptGuard();
    this.data = this._load();
    this._saveTimer = null;
  }

  _load() {
    try {
      if (fs.existsSync(this.dbPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.dbPath, 'utf8'));
        if (parsed && parsed.accounts && parsed.season) {
          parsed.tokenToAccountId ||= {};
          parsed.emailToAccountId ||= {};
          parsed.sessions ||= {};
          parsed.recoveryTokens ||= [];
          parsed.verifyTokens ||= [];
          parsed.securityLogs ||= [];
          parsed.appeals ||= [];
          parsed.seasonHistory ||= [];
          parsed.incidents ||= [];
          parsed.reports ||= [];
          parsed.tournaments ||= [];
          if (!Array.isArray(parsed.liveEvents) || parsed.liveEvents.length === 0) {
            parsed.liveEvents = makeDefaultEventConfigs();
          }
          return parsed;
        }
      }
    } catch (err) {
      console.error('[STORE] Failed to load DB, initializing fresh store:', err.message);
    }
    return makeFreshDb();
  }

  saveNow() {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    try {
      const dir = path.dirname(this.dbPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmp = `${this.dbPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.dbPath);
      try { fs.chmodSync(this.dbPath, 0o600); } catch { /* ignore on non-POSIX */ }
    } catch (err) {
      console.error('[STORE] Failed to persist DB:', err.message);
    }
  }

  scheduleSave(delayMs = 400) {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.saveNow();
    }, delayMs);
  }

  getOrCreateAccount({ token, name = 'PLAYER', region = 'NA', preferredPlayerId = '' }) {
    const safeToken = String(token || crypto.randomUUID()).slice(0, 80);
    const tokenHash = crypto.createHash('sha256').update(safeToken).digest('hex').slice(0, 24);
    const safeName = String(name || 'PLAYER').trim().slice(0, 14) || 'PLAYER';
    const safeRegion = VALID_REGIONS.has(region) ? region : 'NA';

    const existingId = this.data.tokenToAccountId[tokenHash];
    if (existingId && this.data.accounts[existingId]) {
      const acc = this.data.accounts[existingId];
      acc.name = safeName;
      if (VALID_REGIONS.has(region)) acc.region = safeRegion;
      // Lift expired temporary suspensions cleanly
      if (acc.status === 'suspended' && acc.banExpiresAt && Date.now() >= acc.banExpiresAt) {
        acc.status = 'flagged';
        acc.banReason = '';
        acc.banExpiresAt = 0;
      }
      acc.lastSeenAt = Date.now();
      this.scheduleSave();
      return acc;
    }

    const accountId = 'acc_' + crypto.randomBytes(6).toString('hex');
    const cleanPid = /^AZ-\d{6}$/.test(preferredPlayerId)
      ? preferredPlayerId
      : 'AZ-' + Math.floor(100000 + Math.random() * 899999);
    const now = Date.now();
    const acc = {
      accountId,
      playerId: cleanPid,
      name: safeName,
      region: safeRegion,
      createdAt: now,
      lastSeenAt: now,
      level: 1,
      xp: 0,
      bp: 200,
      rp: 1000,
      peakRp: 1000,
      rank: getRankForRp(1000).name,
      matches: 0,
      wins: 0,
      kills: 0,
      totalDamage: 0,
      friends: [],
      seasonStats: {
        seasonId: this.data.season.id,
        rp: 1000,
        peakRp: 1000,
        wins: 0,
        kills: 0,
        matches: 0,
      },
      weekly: {
        weekKey: getIsoWeekKey(now),
        rpGained: 0,
        wins: 0,
        kills: 0,
        matches: 0,
      },
      claimedSeasonRewards: [], // e.g. ["S1:bronze", "S1:silver"]
      matchHistory: [],
      suspicionScore: 0,
      lastSuspicionAt: now,
      status: 'active', // 'active' | 'flagged' | 'suspended' | 'banned'
      banReason: '',
      banExpiresAt: 0,
    };

    this.data.accounts[accountId] = acc;
    this.data.tokenToAccountId[tokenHash] = accountId;
    this.scheduleSave();
    return acc;
  }

  getAccountById(accountId) {
    return this.data.accounts[accountId] || null;
  }

  getAccountByPlayerId(playerId) {
    return Object.values(this.data.accounts).find((a) => a.playerId === playerId) || null;
  }

  allAccounts() {
    return Object.values(this.data.accounts);
  }

  recordIncident({ matchId = '', roomId = '', accountId = '', playerId = '', playerName = '', code, points = 0, details = '' }) {
    const inc = {
      id: 'inc_' + crypto.randomBytes(5).toString('hex'),
      ts: Date.now(),
      matchId,
      roomId,
      accountId,
      playerId,
      playerName,
      code,
      points,
      details: String(details || '').slice(0, 180),
    };
    this.data.incidents.unshift(inc);
    if (this.data.incidents.length > MAX_INCIDENTS) {
      this.data.incidents.length = MAX_INCIDENTS;
    }
    this.scheduleSave();
    return inc;
  }

  createReport({ matchId = '', reporterId = '', reporterName = '', targetId = '', targetName = '', reason = 'cheating', notes = '' }) {
    const validReasons = new Set(['cheating', 'speedhack', 'aimbot', 'exploit', 'teaming', 'harassment']);
    const report = {
      id: 'rep_' + crypto.randomBytes(5).toString('hex'),
      ts: Date.now(),
      matchId,
      reporterId,
      reporterName: String(reporterName || 'PLAYER').slice(0, 14),
      targetId,
      targetName: String(targetName || 'UNKNOWN').slice(0, 14),
      reason: validReasons.has(reason) ? reason : 'cheating',
      notes: String(notes || '').slice(0, 240),
      status: 'pending', // 'pending' | 'reviewed' | 'dismissed' | 'actioned'
      reviewedBy: '',
      reviewedAt: 0,
      resolution: '',
    };
    this.data.reports.unshift(report);
    if (this.data.reports.length > MAX_REPORTS) {
      this.data.reports.length = MAX_REPORTS;
    }
    this.scheduleSave();
    return report;
  }

  claimSeasonReward(account, seasonId, tierId) {
    const claimKey = `${seasonId}:${tierId}`;
    if (account.claimedSeasonRewards.includes(claimKey)) {
      return { ok: false, error: 'Reward already claimed.' };
    }
    const seasonObj =
      this.data.season.id === seasonId
        ? this.data.season
        : this.data.seasonHistory.find((s) => s.id === seasonId);
    if (!seasonObj) {
      return { ok: false, error: 'Season not found.' };
    }
    const reward = seasonObj.rewards?.[tierId];
    if (!reward) {
      return { ok: false, error: 'Invalid reward tier.' };
    }
    const peakRp =
      seasonId === this.data.season.id
        ? Math.max(account.peakRp || 0, account.seasonStats?.peakRp || 0)
        : (seasonObj.standings?.find((s) => s.playerId === account.playerId)?.peakRp || 0);
    const tierRank = getRankForRp(peakRp);
    const rankOrder = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'crown', 'ace', 'master'];
    if (rankOrder.indexOf(tierId) > rankOrder.indexOf(tierRank.id)) {
      return { ok: false, error: `Requires ${tierId.toUpperCase()} peak rank in ${seasonId}.` };
    }
    account.claimedSeasonRewards.push(claimKey);
    account.bp += reward.bp;
    account.xp += reward.xp;
    this.scheduleSave();
    return { ok: true, reward, claimKey };
  }

  resetSeason(customName = '', now = Date.now()) {
    const cur = this.data.season;
    const standings = this.allAccounts()
      .map((a) => ({
        playerId: a.playerId,
        name: a.name,
        region: a.region,
        finalRp: a.rp,
        peakRp: a.seasonStats?.peakRp ?? a.peakRp ?? a.rp,
        rank: getRankForRp(a.rp).name,
        wins: a.seasonStats?.wins ?? 0,
        kills: a.seasonStats?.kills ?? 0,
        matches: a.seasonStats?.matches ?? 0,
      }))
      .sort((a, b) => b.finalRp - a.finalRp || b.wins - a.wins)
      .slice(0, 100);

    this.data.seasonHistory.unshift({
      ...cur,
      endedAt: now,
      standings,
    });
    if (this.data.seasonHistory.length > 12) {
      this.data.seasonHistory.length = 12;
    }

    const nextNum = (cur.number || 1) + 1;
    const nextSeason = makeDefaultSeason(nextNum, now);
    if (customName && String(customName).trim()) {
      nextSeason.name = String(customName).trim().slice(0, 48);
    }
    this.data.season = nextSeason;

    // Soft reset every player's RP cleanly
    for (const a of this.allAccounts()) {
      const nextRp = computeSeasonResetRp(a.rp ?? 1000);
      a.rp = nextRp;
      a.peakRp = nextRp;
      a.rank = getRankForRp(nextRp).name;
      a.seasonStats = {
        seasonId: nextSeason.id,
        rp: nextRp,
        peakRp: nextRp,
        wins: 0,
        kills: 0,
        matches: 0,
      };
    }

    this.saveNow();
    return { archivedSeasonId: cur.id, newSeason: nextSeason };
  }

  publicProfile(acc) {
    ensureAccountProgression(acc);
    // Explicitly allowlist safe public/self fields — NEVER leak passwordHash, totpSecret, or token hashes!
    return {
      playerId: acc.playerId,
      name: acc.name,
      region: acc.region,
      level: acc.level,
      xp: acc.xp,
      nextLevelXp: xpForLevel(acc.level),
      seasonLevel: acc.seasonLevel,
      seasonXp: acc.seasonXp,
      nextSeasonXp: xpForSeasonLevel(acc.seasonLevel),
      bp: acc.bp,
      rp: acc.rp,
      peakRp: acc.peakRp,
      rank: getRankForRp(acc.rp).name,
      rankColor: getRankForRp(acc.rp).color,
      matches: acc.matches,
      wins: acc.wins,
      kills: acc.kills,
      assists: acc.assists || 0,
      deaths: acc.deaths || 0,
      headshots: acc.headshots || 0,
      totalSurvivedSec: acc.totalSurvivedSec || 0,
      totalDistanceM: acc.totalDistanceM || 0,
      vehicleDistanceM: acc.vehicleDistanceM || 0,
      bestPlacement: acc.bestPlacement || 20,
      totalDamage: acc.totalDamage,
      friends: [...(acc.friends || [])],
      achievements: [...(acc.achievements || [])],
      dailyLogin: getDailyLoginStatus(acc),
      missions: acc.missions?.list || [],
      unlockedCosmetics: [...(acc.unlockedCosmetics || [])],
      equippedTitle: acc.equippedTitle || 'title_rookie',
      equippedFrame: acc.equippedFrame || 'frame_steel',
      equippedParachute: acc.equippedParachute || 'chute_std',
      equippedEmote: acc.equippedEmote || 'emote_salute',
      equippedVictoryAnim: acc.equippedVictoryAnim || 'vanim_fist',
      seasonStats: { ...(acc.seasonStats || {}) },
      claimedSeasonRewards: [...(acc.claimedSeasonRewards || [])],
      status: acc.status,
      banReason: acc.banReason || '',
      banExpiresAt: acc.banExpiresAt || 0,
      suspicionScore: acc.suspicionScore || 0,
      hasPassword: !!acc.passwordHash,
      email: acc.email || '',
      emailVerified: !!acc.emailVerified,
      totpEnabled: !!acc.totpEnabled,
      eventPoints: acc.eventPoints || 0,
      eventBadges: [...(acc.eventBadges || [])],
      completedEventHistory: [...(acc.completedEventHistory || [])].slice(0, 20),
    };
  }

  // --- LIVE EVENTS CRUD (Admin-controlled & persisted) ---
  getLiveEvents() {
    if (!Array.isArray(this.data.liveEvents) || this.data.liveEvents.length === 0) {
      this.data.liveEvents = makeDefaultEventConfigs();
    }
    return this.data.liveEvents;
  }

  upsertLiveEvent(raw) {
    const list = this.getLiveEvents();
    const existingIdx = raw?.id ? list.findIndex((e) => e.id === raw.id) : -1;
    const cfg = sanitizeEventConfig(raw, existingIdx >= 0 ? list[existingIdx].id : '');
    if (existingIdx >= 0) list[existingIdx] = cfg;
    else list.unshift(cfg);
    this.saveNow();
    return cfg;
  }

  toggleLiveEvent(eventId, enabled) {
    const cfg = this.getLiveEvents().find((e) => e.id === eventId);
    if (!cfg) return { ok: false, error: 'Event not found.' };
    cfg.enabled = !!enabled;
    cfg.updatedAt = Date.now();
    this.saveNow();
    return { ok: true, event: cfg };
  }

  deleteLiveEvent(eventId) {
    const list = this.getLiveEvents();
    const idx = list.findIndex((e) => e.id === eventId);
    if (idx < 0) return { ok: false, error: 'Event not found.' };
    const [removed] = list.splice(idx, 1);
    this.saveNow();
    return { ok: true, removed };
  }

  // --- SECURITY AUDIT LOGGING ---
  recordSecurityEvent({ category = 'auth', severity = 'info', code = '', accountId = '', playerId = '', playerName = '', ip = '', details = '' }) {
    const ev = {
      id: 'sec_' + crypto.randomBytes(5).toString('hex'),
      ts: Date.now(),
      category: sanitizeText(category, 24),
      severity: ['info', 'warn', 'high', 'critical'].includes(severity) ? severity : 'info',
      code: sanitizeText(code, 36),
      accountId: String(accountId || ''),
      playerId: String(playerId || ''),
      playerName: sanitizeUsername(playerName, ''),
      ip: sanitizeText(ip, 64),
      details: sanitizeText(details, 220),
    };
    this.data.securityLogs.unshift(ev);
    if (this.data.securityLogs.length > SECURITY_CONSTANTS.MAX_SECURITY_LOGS) {
      this.data.securityLogs.length = SECURITY_CONSTANTS.MAX_SECURITY_LOGS;
    }
    this.scheduleSave();
    return ev;
  }

  // --- SESSIONS (SHA-256 hashed opaque tokens only) ---
  createSession(account, { ip = '', userAgent = '', label = 'Browser Session', ttlMs = SECURITY_CONSTANTS.SESSION_TTL_MS } = {}, now = Date.now()) {
    const rawToken = generateOpaqueToken(32);
    const sessionHash = hashToken(rawToken);
    const sessionId = 'sid_' + crypto.randomBytes(6).toString('hex');
    const session = {
      sessionId,
      accountId: account.accountId,
      sessionHash,
      label: sanitizeText(label, 48) || 'Browser Session',
      userAgent: sanitizeText(userAgent, 120),
      ip: sanitizeText(ip, 64),
      createdAt: now,
      lastSeenAt: now,
      expiresAt: now + ttlMs,
      revokedAt: 0,
    };
    this.data.sessions[sessionId] = session;
    this.saveNow();
    return { token: rawToken, sessionId, expiresAt: session.expiresAt };
  }

  verifySession(rawToken, now = Date.now()) {
    if (typeof rawToken !== 'string' || rawToken.length < 16) return null;
    const h = hashToken(rawToken);
    const session = Object.values(this.data.sessions).find((s) => !s.revokedAt && timingSafeEqualStr(s.sessionHash, h));
    if (!session) return null;
    if (now >= session.expiresAt) {
      session.revokedAt = now;
      this.scheduleSave();
      return { expired: true, account: null, session: null };
    }
    const account = this.data.accounts[session.accountId];
    if (!account) return null;
    if (account.status === 'suspended' && account.banExpiresAt && now >= account.banExpiresAt) {
      account.status = 'flagged';
      account.banReason = '';
      account.banExpiresAt = 0;
    }
    session.lastSeenAt = now;
    this.scheduleSave();
    return { expired: false, account, session };
  }

  listUserSessions(accountId, currentSessionId = '', now = Date.now()) {
    return Object.values(this.data.sessions)
      .filter((s) => s.accountId === accountId && !s.revokedAt && now < s.expiresAt)
      .sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0))
      .map((s) => ({
        sessionId: s.sessionId,
        label: s.label,
        ip: s.ip,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
        isCurrent: s.sessionId === currentSessionId,
      }));
  }

  listAllActiveSessions(now = Date.now()) {
    return Object.values(this.data.sessions)
      .filter((s) => !s.revokedAt && now < s.expiresAt)
      .sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0))
      .slice(0, 120)
      .map((s) => {
        const acc = this.data.accounts[s.accountId];
        return {
          sessionId: s.sessionId,
          accountId: s.accountId,
          playerId: acc?.playerId || '',
          playerName: acc?.name || 'UNKNOWN',
          label: s.label,
          ip: s.ip,
          createdAt: s.createdAt,
          lastSeenAt: s.lastSeenAt,
          expiresAt: s.expiresAt,
        };
      });
  }

  revokeSession(accountId, sessionId, now = Date.now()) {
    const s = this.data.sessions[sessionId];
    if (!s || s.accountId !== accountId || s.revokedAt) return { ok: false, error: 'Session not found.' };
    s.revokedAt = now;
    this.saveNow();
    return { ok: true };
  }

  revokeAllSessions(accountId, keepSessionId = '', now = Date.now()) {
    let count = 0;
    for (const s of Object.values(this.data.sessions)) {
      if (s.accountId === accountId && !s.revokedAt && s.sessionId !== keepSessionId) {
        s.revokedAt = now;
        count++;
      }
    }
    this.saveNow();
    return { ok: true, revokedCount: count };
  }

  // --- REGISTRATION & LOGIN (scrypt + brute-force guard + optional TOTP 2FA) ---
  registerAccount({ email, password, name = 'PLAYER', region = 'NA', ip = '', userAgent = '' }) {
    const cleanEmail = sanitizeEmail(email);
    if (!cleanEmail) return { ok: false, error: 'Enter a valid email address.' };
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.ok) return pwCheck;
    if (this.data.emailToAccountId[cleanEmail]) {
      this.recordSecurityEvent({ category: 'auth', severity: 'warn', code: 'REGISTER_DUPLICATE', ip, details: `duplicate email attempt` });
      return { ok: false, error: 'An account with this email already exists.' };
    }
    const safeName = sanitizeUsername(name, 'PLAYER');
    const safeRegion = VALID_REGIONS.has(region) ? region : 'NA';
    const accountId = 'acc_' + crypto.randomBytes(6).toString('hex');
    const playerId = 'AZ-' + Math.floor(100000 + Math.random() * 899999);
    const now = Date.now();
    const acc = {
      accountId,
      playerId,
      email: cleanEmail,
      emailVerified: false,
      passwordHash: hashPassword(password),
      passwordUpdatedAt: now,
      totpEnabled: false,
      totpSecret: '',
      totpPendingSecret: '',
      totpBackupHashes: [],
      name: safeName,
      region: safeRegion,
      createdAt: now,
      lastSeenAt: now,
      level: 1,
      xp: 0,
      bp: 200,
      rp: 1000,
      peakRp: 1000,
      rank: getRankForRp(1000).name,
      matches: 0,
      wins: 0,
      kills: 0,
      totalDamage: 0,
      friends: [],
      seasonStats: { seasonId: this.data.season.id, rp: 1000, peakRp: 1000, wins: 0, kills: 0, matches: 0 },
      weekly: { weekKey: getIsoWeekKey(now), rpGained: 0, wins: 0, kills: 0, matches: 0 },
      claimedSeasonRewards: [],
      matchHistory: [],
      suspicionScore: 0,
      lastSuspicionAt: now,
      status: 'active',
      banReason: '',
      banExpiresAt: 0,
    };
    this.data.accounts[accountId] = acc;
    this.data.emailToAccountId[cleanEmail] = accountId;

    // Issue single-use email verification token
    const verifyRaw = generateOpaqueToken(24);
    this.data.verifyTokens.push({
      hash: hashToken(verifyRaw),
      accountId,
      email: cleanEmail,
      expiresAt: now + SECURITY_CONSTANTS.VERIFY_TTL_MS,
      usedAt: 0,
    });
    const session = this.createSession(acc, { ip, userAgent, label: 'Registration Session' }, now);
    this.recordSecurityEvent({ category: 'auth', severity: 'info', code: 'REGISTER_OK', accountId, playerId, playerName: safeName, ip, details: 'Account registered' });
    this.saveNow();
    return { ok: true, account: acc, session, verifyToken: verifyRaw };
  }

  loginAccount({ email, password, totpCode = '', backupCode = '', ip = '', userAgent = '' }, now = Date.now()) {
    const cleanEmail = sanitizeEmail(email);
    const guardKeyEmail = `email:${cleanEmail || 'invalid'}`;
    const guardKeyIp = `ip:${ip || 'local'}`;
    const chkEmail = this.loginGuard.check(guardKeyEmail, now);
    const chkIp = this.loginGuard.check(guardKeyIp, now);
    if (!chkEmail.allowed || !chkIp.allowed) {
      const retry = Math.max(chkEmail.retryAfterSec, chkIp.retryAfterSec);
      this.recordSecurityEvent({ category: 'auth', severity: 'high', code: 'LOGIN_LOCKED', ip, details: `Locked for ${retry}s` });
      return { ok: false, error: `Too many failed attempts. Try again in ${retry}s.`, retryAfterSec: retry, status: 429 };
    }

    const accountId = cleanEmail ? this.data.emailToAccountId[cleanEmail] : null;
    const acc = accountId ? this.data.accounts[accountId] : null;
    // Always run scrypt verification even if email missing (prevents timing enumeration)
    const pwOk = verifyPasswordHash(password, acc?.passwordHash || '');
    if (!acc || !pwOk) {
      const f1 = this.loginGuard.recordFailure(guardKeyEmail, now);
      this.loginGuard.recordFailure(guardKeyIp, now);
      this.recordSecurityEvent({
        category: 'auth',
        severity: f1.locked ? 'high' : 'warn',
        code: f1.locked ? 'LOGIN_BRUTEFORCE_LOCK' : 'LOGIN_FAIL',
        accountId: acc?.accountId || '',
        playerId: acc?.playerId || '',
        playerName: acc?.name || '',
        ip,
        details: `Failed login attempt #${f1.attempts}`,
      });
      return { ok: false, error: 'Invalid email or password.', status: 401 };
    }

    // Optional 2FA enforcement when enabled
    if (acc.totpEnabled) {
      const usedTotp = verifyTotpCode(acc.totpSecret, totpCode, now);
      let usedBackup = false;
      if (!usedTotp && backupCode) {
        const cleanBackup = String(backupCode).trim().toUpperCase();
        const bh = hashToken(cleanBackup);
        const idx = (acc.totpBackupHashes || []).findIndex((h) => timingSafeEqualStr(h, bh));
        if (idx >= 0) {
          acc.totpBackupHashes.splice(idx, 1); // Single-use consumption
          usedBackup = true;
        }
      }
      if (!usedTotp && !usedBackup) {
        if (!totpCode && !backupCode) {
          return { ok: false, requires2FA: true, error: 'Two-factor authentication code required.', status: 401 };
        }
        this.loginGuard.recordFailure(guardKeyEmail, now);
        this.recordSecurityEvent({
          category: 'auth',
          severity: 'warn',
          code: 'LOGIN_2FA_FAIL',
          accountId: acc.accountId,
          playerId: acc.playerId,
          playerName: acc.name,
          ip,
          details: 'Invalid 2FA code',
        });
        return { ok: false, requires2FA: true, error: 'Invalid two-factor authentication code.', status: 401 };
      }
    }

    this.loginGuard.clear(guardKeyEmail);
    this.loginGuard.clear(guardKeyIp);
    if (acc.status === 'suspended' && acc.banExpiresAt && now >= acc.banExpiresAt) {
      acc.status = 'flagged';
      acc.banReason = '';
      acc.banExpiresAt = 0;
    }
    acc.lastSeenAt = now;
    const session = this.createSession(acc, { ip, userAgent, label: 'Web Login' }, now);
    this.recordSecurityEvent({ category: 'auth', severity: 'info', code: 'LOGIN_OK', accountId: acc.accountId, playerId: acc.playerId, playerName: acc.name, ip, details: 'Login successful' });
    this.saveNow();
    return { ok: true, account: acc, session };
  }

  changePassword(account, { currentPassword, newPassword, currentSessionId = '', ip = '' }) {
    if (!account) return { ok: false, error: 'Authentication required.' };
    if (account.passwordHash && !verifyPasswordHash(currentPassword, account.passwordHash)) {
      this.recordSecurityEvent({ category: 'auth', severity: 'warn', code: 'PW_CHANGE_FAIL', accountId: account.accountId, playerId: account.playerId, playerName: account.name, ip, details: 'Incorrect current password' });
      return { ok: false, error: 'Current password is incorrect.' };
    }
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.ok) return pwCheck;
    account.passwordHash = hashPassword(newPassword);
    account.passwordUpdatedAt = Date.now();
    // Revoke all other sessions on password change!
    this.revokeAllSessions(account.accountId, currentSessionId);
    this.recordSecurityEvent({ category: 'auth', severity: 'info', code: 'PW_CHANGED', accountId: account.accountId, playerId: account.playerId, playerName: account.name, ip, details: 'Password changed; other sessions revoked' });
    this.saveNow();
    return { ok: true };
  }

  // --- SINGLE-USE EXPIRING PASSWORD RECOVERY (anti-enumeration!) ---
  requestPasswordReset(email, ip = '', now = Date.now()) {
    const cleanEmail = sanitizeEmail(email);
    const genericMsg = 'If an account matches that email, a password reset link has been generated.';
    if (!cleanEmail) return { ok: true, message: genericMsg, _devToken: null };
    const accountId = this.data.emailToAccountId[cleanEmail];
    const acc = accountId ? this.data.accounts[accountId] : null;
    if (!acc) {
      this.recordSecurityEvent({ category: 'recovery', severity: 'info', code: 'PW_RESET_REQ_UNKNOWN', ip, details: 'Recovery requested (generic response)' });
      return { ok: true, message: genericMsg, _devToken: null };
    }
    // Invalidate older unused tokens for this account
    for (const t of this.data.recoveryTokens) {
      if (t.accountId === accountId && !t.usedAt) t.usedAt = now;
    }
    const rawToken = generateOpaqueToken(32);
    this.data.recoveryTokens.push({
      hash: hashToken(rawToken),
      accountId,
      expiresAt: now + SECURITY_CONSTANTS.RECOVERY_TTL_MS,
      usedAt: 0,
    });
    if (this.data.recoveryTokens.length > 500) this.data.recoveryTokens = this.data.recoveryTokens.slice(-500);
    this.recordSecurityEvent({ category: 'recovery', severity: 'info', code: 'PW_RESET_REQUESTED', accountId, playerId: acc.playerId, playerName: acc.name, ip, details: 'Single-use recovery token issued (15m TTL)' });
    this.saveNow();
    return { ok: true, message: genericMsg, _devToken: rawToken };
  }

  confirmPasswordReset({ token, newPassword, ip = '' }, now = Date.now()) {
    const raw = String(token || '').trim();
    if (!raw || raw.length < 16) return { ok: false, error: 'Invalid or expired recovery token.' };
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.ok) return pwCheck;
    const h = hashToken(raw);
    const entry = this.data.recoveryTokens.find((t) => timingSafeEqualStr(t.hash, h));
    if (!entry) return { ok: false, error: 'Invalid or expired recovery token.' };
    if (entry.usedAt > 0) {
      this.recordSecurityEvent({ category: 'recovery', severity: 'high', code: 'PW_RESET_REUSE', accountId: entry.accountId, ip, details: 'Blocked reuse of recovery token' });
      return { ok: false, error: 'Recovery token has already been used.' };
    }
    if (now >= entry.expiresAt) {
      return { ok: false, error: 'Recovery token has expired.' };
    }
    const acc = this.data.accounts[entry.accountId];
    if (!acc) return { ok: false, error: 'Account not found.' };
    entry.usedAt = now;
    acc.passwordHash = hashPassword(newPassword);
    acc.passwordUpdatedAt = now;
    this.revokeAllSessions(acc.accountId, ''); // Force fresh login everywhere
    this.recordSecurityEvent({ category: 'recovery', severity: 'info', code: 'PW_RESET_OK', accountId: acc.accountId, playerId: acc.playerId, playerName: acc.name, ip, details: 'Password reset; all sessions revoked' });
    this.saveNow();
    return { ok: true };
  }

  // --- EMAIL VERIFICATION ---
  requestEmailVerification(account, ip = '', now = Date.now()) {
    if (!account || !account.email) return { ok: false, error: 'No email attached to account.' };
    if (account.emailVerified) return { ok: true, alreadyVerified: true };
    const rawToken = generateOpaqueToken(24);
    this.data.verifyTokens.push({
      hash: hashToken(rawToken),
      accountId: account.accountId,
      email: account.email,
      expiresAt: now + SECURITY_CONSTANTS.VERIFY_TTL_MS,
      usedAt: 0,
    });
    this.recordSecurityEvent({ category: 'auth', severity: 'info', code: 'EMAIL_VERIFY_SENT', accountId: account.accountId, playerId: account.playerId, playerName: account.name, ip, details: 'Verification token issued' });
    this.saveNow();
    return { ok: true, _devToken: rawToken };
  }

  confirmEmailVerification(rawToken, now = Date.now()) {
    const clean = String(rawToken || '').trim();
    if (!clean) return { ok: false, error: 'Invalid verification token.' };
    const h = hashToken(clean);
    const entry = this.data.verifyTokens.find((t) => timingSafeEqualStr(t.hash, h));
    if (!entry || entry.usedAt > 0 || now >= entry.expiresAt) {
      return { ok: false, error: 'Verification token is invalid or expired.' };
    }
    const acc = this.data.accounts[entry.accountId];
    if (!acc) return { ok: false, error: 'Account not found.' };
    entry.usedAt = now;
    acc.emailVerified = true;
    this.recordSecurityEvent({ category: 'auth', severity: 'info', code: 'EMAIL_VERIFIED', accountId: acc.accountId, playerId: acc.playerId, playerName: acc.name, details: 'Email verified' });
    this.saveNow();
    return { ok: true, account: acc };
  }

  // --- TOTP 2FA ---
  setupTotp(account) {
    if (!account) return { ok: false, error: 'Authentication required.' };
    const secret = generateTotpSecret();
    account.totpPendingSecret = secret;
    this.saveNow();
    return {
      ok: true,
      secret,
      otpauthUri: buildOtpAuthUri({ secret, email: account.email || account.playerId }),
    };
  }

  enableTotp(account, code, now = Date.now()) {
    if (!account || !account.totpPendingSecret) {
      return { ok: false, error: 'Start 2FA setup first.' };
    }
    if (!verifyTotpCode(account.totpPendingSecret, code, now)) {
      return { ok: false, error: 'Invalid 6-digit authenticator code.' };
    }
    const { rawCodes, hashes } = generateBackupCodes(8);
    account.totpSecret = account.totpPendingSecret;
    account.totpPendingSecret = '';
    account.totpEnabled = true;
    account.totpBackupHashes = hashes;
    this.recordSecurityEvent({ category: 'auth', severity: 'info', code: '2FA_ENABLED', accountId: account.accountId, playerId: account.playerId, playerName: account.name, details: 'TOTP 2FA enabled' });
    this.saveNow();
    return { ok: true, backupCodes: rawCodes };
  }

  disableTotp(account, { password, code = '' }, now = Date.now()) {
    if (!account || !account.totpEnabled) return { ok: false, error: '2FA is not enabled.' };
    if (account.passwordHash && !verifyPasswordHash(password, account.passwordHash)) {
      return { ok: false, error: 'Password is incorrect.' };
    }
    if (code && !verifyTotpCode(account.totpSecret, code, now)) {
      return { ok: false, error: 'Invalid 2FA code.' };
    }
    account.totpEnabled = false;
    account.totpSecret = '';
    account.totpPendingSecret = '';
    account.totpBackupHashes = [];
    this.recordSecurityEvent({ category: 'auth', severity: 'warn', code: '2FA_DISABLED', accountId: account.accountId, playerId: account.playerId, playerName: account.name, details: 'TOTP 2FA disabled' });
    this.saveNow();
    return { ok: true };
  }

  // --- PLAYER BAN / SUSPENSION APPEALS ---
  submitAppeal(account, { reason = 'ban_appeal', message = '' }) {
    if (!account) return { ok: false, error: 'Authentication required.' };
    const cleanMsg = sanitizeText(message, 400);
    if (cleanMsg.length < 10) return { ok: false, error: 'Please explain your appeal (at least 10 characters).' };
    const appeal = {
      id: 'apl_' + crypto.randomBytes(5).toString('hex'),
      ts: Date.now(),
      accountId: account.accountId,
      playerId: account.playerId,
      playerName: account.name,
      currentStatus: account.status,
      reason: sanitizeText(reason, 48),
      message: cleanMsg,
      status: 'pending',
      reviewedBy: '',
      reviewedAt: 0,
      resolution: '',
    };
    this.data.appeals.unshift(appeal);
    if (this.data.appeals.length > SECURITY_CONSTANTS.MAX_APPEALS) {
      this.data.appeals.length = SECURITY_CONSTANTS.MAX_APPEALS;
    }
    this.recordSecurityEvent({ category: 'appeal', severity: 'info', code: 'APPEAL_SUBMITTED', accountId: account.accountId, playerId: account.playerId, playerName: account.name, details: cleanMsg.slice(0, 120) });
    this.saveNow();
    return { ok: true, appeal };
  }

  reviewAppeal(appealId, { decision = 'approved', resolution = '', adminName = 'ADMIN' }) {
    const appeal = this.data.appeals.find((a) => a.id === appealId);
    if (!appeal) return { ok: false, error: 'Appeal not found.' };
    appeal.status = decision === 'approved' ? 'approved' : 'denied';
    appeal.reviewedBy = sanitizeUsername(adminName, 'ADMIN');
    appeal.reviewedAt = Date.now();
    appeal.resolution = sanitizeText(resolution, 200);
    if (appeal.status === 'approved') {
      const acc = this.data.accounts[appeal.accountId];
      if (acc) {
        acc.status = 'active';
        acc.banReason = '';
        acc.banExpiresAt = 0;
        acc.suspicionScore = 0;
      }
    }
    this.recordSecurityEvent({ category: 'admin', severity: 'info', code: 'APPEAL_REVIEWED', accountId: appeal.accountId, playerId: appeal.playerId, playerName: appeal.playerName, details: `${appeal.status} by ${appeal.reviewedBy}: ${appeal.resolution}` });
    this.saveNow();
    return { ok: true, appeal };
  }

  // --- VERIFIED ATOMIC BACKUP & RESTORE ---
  createBackup() {
    this.saveNow();
    const res = createVerifiedBackup(this.dbPath, this.backupDir);
    if (res.ok) {
      this.recordSecurityEvent({ category: 'backup', severity: 'info', code: 'BACKUP_CREATED', details: `${res.backup.id} (${res.backup.bytes}B)` });
    }
    return res;
  }

  listBackups() {
    return listVerifiedBackups(this.backupDir);
  }

  restoreBackup(backupId) {
    const res = verifyAndReadBackup(this.backupDir, backupId);
    if (!res.ok) {
      this.recordSecurityEvent({ category: 'backup', severity: 'critical', code: 'BACKUP_RESTORE_FAIL', details: res.error });
      return res;
    }
    this.data = res.data;
    this.data.tokenToAccountId ||= {};
    this.data.emailToAccountId ||= {};
    this.data.sessions ||= {};
    this.data.recoveryTokens ||= [];
    this.data.verifyTokens ||= [];
    this.data.securityLogs ||= [];
    this.data.appeals ||= [];
    this.saveNow();
    this.recordSecurityEvent({ category: 'backup', severity: 'warn', code: 'BACKUP_RESTORED', details: `Restored ${res.meta.id}` });
    return { ok: true, meta: res.meta };
  }
}
