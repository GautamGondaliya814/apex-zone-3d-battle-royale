// APEX ZONE — Competitive Ranking, SBMM, Leaderboards & Season System
// Pure server-authoritative math (zero client trust, zero external deps).

export const RANKS = [
  { id: 'bronze',   name: 'Bronze',   minRp: 0,    maxRp: 1199, color: '#b47448', entryCost: 0,  resetFloor: 1000 },
  { id: 'silver',   name: 'Silver',   minRp: 1200, maxRp: 1499, color: '#cbd5e1', entryCost: 6,  resetFloor: 1200 },
  { id: 'gold',     name: 'Gold',     minRp: 1500, maxRp: 1899, color: '#fbbf24', entryCost: 12, resetFloor: 1400 },
  { id: 'platinum', name: 'Platinum', minRp: 1900, maxRp: 2299, color: '#38bdf8', entryCost: 18, resetFloor: 1650 },
  { id: 'diamond',  name: 'Diamond',  minRp: 2300, maxRp: 2699, color: '#60a5fa', entryCost: 24, resetFloor: 1900 },
  { id: 'crown',    name: 'Crown',    minRp: 2700, maxRp: 3099, color: '#a855f7', entryCost: 30, resetFloor: 2150 },
  { id: 'ace',      name: 'Ace',      minRp: 3100, maxRp: 3499, color: '#f43f5e', entryCost: 36, resetFloor: 2350 },
  { id: 'master',   name: 'Master',   minRp: 3500, maxRp: 99999, color: '#f59e0b', entryCost: 44, resetFloor: 2550 },
];

export const VALID_REGIONS = new Set(['NA', 'EU', 'APAC', 'SA', 'ME']);
export const VALID_MATCH_TYPES = new Set(['casual', 'ranked']);
export const RANKED_MAX_TEAM_SPREAD = 850; // Prevents Bronze + Master unfair squad pairing

export const DEFAULT_SEASON_REWARDS = {
  bronze:   { bp: 150,  xp: 250,  badge: 'S-BRONZE' },
  silver:   { bp: 300,  xp: 450,  badge: 'S-SILVER' },
  gold:     { bp: 500,  xp: 700,  badge: 'S-GOLD' },
  platinum: { bp: 800,  xp: 1000, badge: 'S-PLATINUM' },
  diamond:  { bp: 1200, xp: 1400, badge: 'S-DIAMOND' },
  crown:    { bp: 1700, xp: 1900, badge: 'S-CROWN' },
  ace:      { bp: 2400, xp: 2600, badge: 'S-ACE' },
  master:   { bp: 3500, xp: 3500, badge: 'S-MASTER' },
};

export function getRankForRp(rp) {
  const safe = Math.max(0, Math.round(Number(rp) || 0));
  for (let i = RANKS.length - 1; i >= 0; i--) {
    if (safe >= RANKS[i].minRp) return RANKS[i];
  }
  return RANKS[0];
}

export function getRankIndex(rankNameOrId) {
  const q = String(rankNameOrId || '').toLowerCase();
  const idx = RANKS.findIndex((r) => r.id === q || r.name.toLowerCase() === q);
  return idx >= 0 ? idx : 0;
}

export function getRankDivision(rp) {
  const safe = Math.max(0, Math.round(Number(rp) || 0));
  const tier = getRankForRp(safe);
  const idx = getRankIndex(tier.id);
  if (idx === RANKS.length - 1) {
    return { tier, division: '', label: `${tier.name} (${safe} RP)`, nextLabel: 'MAX TIER', rpToNext: 0, pct: 100 };
  }
  const span = tier.maxRp - tier.minRp + 1;
  const step = Math.max(1, Math.floor(span / 4));
  const into = safe - tier.minRp;
  const divIdx = Math.min(3, Math.floor(into / step)); // 0=IV, 1=III, 2=II, 3=I
  const roman = ['IV', 'III', 'II', 'I'];
  const division = roman[divIdx];
  const nextThreshold = divIdx < 3 ? tier.minRp + (divIdx + 1) * step : RANKS[idx + 1].minRp;
  const nextLabel = divIdx < 3 ? `${tier.name} ${roman[divIdx + 1]}` : `${RANKS[idx + 1].name} IV`;
  const segStart = tier.minRp + divIdx * step;
  const pct = Math.max(0, Math.min(100, Math.round(((safe - segStart) / Math.max(1, nextThreshold - segStart)) * 100)));
  return {
    tier,
    division,
    label: `${tier.name} ${division}`,
    nextLabel,
    rpToNext: Math.max(0, nextThreshold - safe),
    pct,
  };
}

/**
 * Compute authoritative RP delta for a finished match.
 * Casual matches always return 0 RP delta.
 */
export function calculateRankDelta({
  placement = 20,
  total = 20,
  kills = 0,
  damage = 0,
  survivedSec = 0,
  currentRp = 1000,
  avgLobbyRp = 1200,
  matchType = 'ranked',
}) {
  const oldRank = getRankForRp(currentRp);
  if (matchType !== 'ranked') {
    return {
      rpDelta: 0,
      newRp: currentRp,
      oldRank: oldRank.name,
      newRank: oldRank.name,
      promoted: false,
      demoted: false,
    };
  }

  const safeTotal = Math.max(2, Math.min(100, Math.round(total)));
  const safePlace = Math.max(1, Math.min(safeTotal, Math.round(placement)));
  const safeKills = Math.max(0, Math.min(25, Math.round(kills)));
  const safeDmg = Math.max(0, Math.min(5000, Number(damage) || 0));
  const safeSurv = Math.max(0, Math.min(3600, Number(survivedSec) || 0));

  // Placement score (sharp bonus for Top 5 & Winner)
  const norm = (safeTotal - safePlace) / (safeTotal - 1); // 0 (last) .. 1 (1st)
  let placePts = Math.round(norm * norm * 42);
  if (safePlace === 1) placePts += 18;
  else if (safePlace <= 3) placePts += 10;
  else if (safePlace <= 5) placePts += 5;

  // Kill score with diminishing returns to discourage lobby farming
  let killPts = 0;
  for (let i = 0; i < safeKills; i++) {
    killPts += i < 4 ? 10 : i < 8 ? 6 : 3;
  }

  const survivalPts = Math.min(14, Math.round(safeSurv / 45));
  const damagePts = Math.min(12, Math.round(safeDmg / 120));

  // Underdog / favorite multiplier based on average lobby RP
  const diff = (Number(avgLobbyRp) || currentRp) - currentRp;
  const mmrMult = Math.max(0.75, Math.min(1.3, 1 + diff / 1800));

  const rawGain = (placePts + killPts + survivalPts + damagePts) * mmrMult;
  const rpDelta = Math.max(-48, Math.min(75, Math.round(rawGain - oldRank.entryCost)));
  const newRp = Math.max(0, Math.round(currentRp + rpDelta));
  const newRank = getRankForRp(newRp);

  const oldIdx = getRankIndex(oldRank.id);
  const newIdx = getRankIndex(newRank.id);
  return {
    rpDelta,
    newRp,
    oldRank: oldRank.name,
    newRank: newRank.name,
    promoted: newIdx > oldIdx,
    demoted: newIdx < oldIdx,
  };
}

/**
 * Compute authoritative XP & BP rewards on the server.
 */
export function calculateMatchRewards({ placement = 20, total = 20, kills = 0, damage = 0, survivedSec = 0, matchType = 'casual' }) {
  const safeTotal = Math.max(2, Math.min(100, Math.round(total)));
  const safePlace = Math.max(1, Math.min(safeTotal, Math.round(placement)));
  const safeKills = Math.max(0, Math.min(25, Math.round(kills)));
  const safeDmg = Math.max(0, Math.min(5000, Number(damage) || 0));
  const safeSurv = Math.max(0, Math.min(3600, Number(survivedSec) || 0));

  const win = safePlace === 1;
  const placeBonus = win ? 400 : Math.max(20, (safeTotal - safePlace) * 18);
  const rankedBonus = matchType === 'ranked' ? 1.2 : 1.0;
  const xpEarned = Math.round((placeBonus + safeKills * 120 + safeDmg * 0.4 + safeSurv * 1.2) * rankedBonus);
  const bpEarned = Math.round(xpEarned * 0.55);
  return { xpEarned, bpEarned };
}

/**
 * Prevent extreme RP gaps inside a ranked team/party.
 */
export function canJoinRankedTeam(teamMembersRp, candidateRp, maxSpread = RANKED_MAX_TEAM_SPREAD) {
  if (!Array.isArray(teamMembersRp) || teamMembersRp.length === 0) return { ok: true, spread: 0 };
  let min = candidateRp;
  let max = candidateRp;
  for (const r of teamMembersRp) {
    const v = Number(r) || 0;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const spread = max - min;
  if (spread > maxSpread) {
    return {
      ok: false,
      spread,
      reason: `Rank gap too wide (${spread} RP > ${maxSpread} RP limit) for Ranked team play.`,
    };
  }
  return { ok: true, spread };
}

/**
 * Find best skill-based matchmade ranked lobby room using expanding wait tolerances.
 */
export function findBestRankedRoom(rooms, playerRp, mode, maxPlayers = 20, now = Date.now()) {
  let best = null;
  let bestDiff = Infinity;
  for (const r of rooms) {
    if (r.state !== 'lobby' || r.matchType !== 'ranked' || r.mode !== mode) continue;
    if (r.players.size >= maxPlayers) continue;
    const waitSec = Math.max(0, (now - r.createdAt) / 1000);
    const tolerance = waitSec > 45 ? 1000 : waitSec > 20 ? 650 : 350;
    let sum = 0;
    let cnt = 0;
    for (const p of r.players.values()) {
      sum += Number(p.rp ?? 1000);
      cnt++;
    }
    const avgRp = cnt > 0 ? sum / cnt : playerRp;
    const diff = Math.abs(avgRp - playerRp);
    if (diff <= tolerance && diff < bestDiff) {
      bestDiff = diff;
      best = r;
    }
  }
  return best;
}

/**
 * Soft seasonal rank reset (keeps competitive ladders fresh while preserving prior prestige).
 */
export function computeSeasonResetRp(oldRp) {
  const rank = getRankForRp(oldRp);
  if (rank.id === 'bronze') return Math.max(900, Math.min(oldRp, 1100));
  const softPull = Math.round(1150 + (oldRp - 1150) * 0.48);
  return Math.max(rank.resetFloor, Math.min(softPull, 2700));
}

export function getIsoWeekKey(ts = Date.now()) {
  const d = new Date(ts);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/**
 * Build leaderboard views: global, regional, friends, weekly, seasonal.
 */
export function buildLeaderboard({
  accounts = [],
  scope = 'global',
  region = 'NA',
  friendIds = [],
  seasonId = '',
  weekKey = getIsoWeekKey(),
  limit = 50,
}) {
  const friendSet = new Set(friendIds);
  const filtered = accounts.filter((a) => {
    if (!a || a.status === 'banned') return false;
    if (scope === 'regional') return a.region === region;
    if (scope === 'friends') return friendSet.has(a.playerId);
    if (scope === 'weekly') return a.weekly && a.weekly.weekKey === weekKey && a.weekly.matches > 0;
    if (scope === 'seasonal') return !seasonId || (a.seasonStats && a.seasonStats.seasonId === seasonId);
    return true;
  });

  const rows = filtered.map((a) => {
    let points = a.rp ?? 1000;
    let wins = a.wins ?? 0;
    let kills = a.kills ?? 0;
    let matches = a.matches ?? 0;
    if (scope === 'weekly' && a.weekly && a.weekly.weekKey === weekKey) {
      points = a.weekly.rpGained ?? 0;
      wins = a.weekly.wins ?? 0;
      kills = a.weekly.kills ?? 0;
      matches = a.weekly.matches ?? 0;
    } else if (scope === 'seasonal' && a.seasonStats) {
      points = a.seasonStats.rp ?? a.rp ?? 1000;
      wins = a.seasonStats.wins ?? 0;
      kills = a.seasonStats.kills ?? 0;
      matches = a.seasonStats.matches ?? 0;
    }
    const rankObj = getRankForRp(scope === 'weekly' ? (a.rp ?? 1000) : points);
    return {
      playerId: a.playerId,
      name: a.name,
      region: a.region || 'NA',
      rank: rankObj.name,
      rankColor: rankObj.color,
      points: Math.round(points),
      wins,
      kills,
      matches,
    };
  });

  rows.sort((a, b) => b.points - a.points || b.wins - a.wins || b.kills - a.kills);
  return rows.slice(0, Math.max(1, Math.min(100, limit))).map((r, i) => ({
    position: i + 1,
    ...r,
  }));
}
