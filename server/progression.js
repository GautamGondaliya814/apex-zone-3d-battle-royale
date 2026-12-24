// APEX ZONE — Server-Authoritative Player Progression, Missions, Achievements & Daily Login Rewards
// Zero external dependencies. All XP, streaks, missions & cosmetic unlocks are validated server-side.

export const MAX_LEVEL = 100;
export const MAX_SEASON_LEVEL = 50;

export function xpForLevel(level) {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(level) || 1)));
  return 150 + lv * 95 + Math.floor(lv * lv * 1.8);
}

export function xpForSeasonLevel(level) {
  const lv = Math.max(1, Math.min(MAX_SEASON_LEVEL, Math.floor(Number(level) || 1)));
  return 250 + lv * 75;
}

export function getUtcDayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10); // YYYY-MM-DD
}

export function getPreviousUtcDayKey(now = Date.now()) {
  return new Date(now - 86_400_000).toISOString().slice(0, 10);
}

export function getIsoWeekKey(now = Date.now()) {
  const d = new Date(now);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc - yearStart) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export const DAILY_LOGIN_REWARDS = [
  { day: 1, label: 'Day 1', bp: 80,  xp: 100, cosmeticId: '' },
  { day: 2, label: 'Day 2', bp: 120, xp: 140, cosmeticId: '' },
  { day: 3, label: 'Day 3', bp: 150, xp: 180, cosmeticId: 'title_scout' },
  { day: 4, label: 'Day 4', bp: 200, xp: 220, cosmeticId: '' },
  { day: 5, label: 'Day 5', bp: 250, xp: 280, cosmeticId: 'frame_amber' },
  { day: 6, label: 'Day 6', bp: 320, xp: 340, cosmeticId: '' },
  { day: 7, label: 'Day 7', bp: 500, xp: 500, cosmeticId: 'chute_solar' },
];

export const COSMETICS_CATALOG = [
  { id: 'title_rookie',   kind: 'title',     name: 'Survivor',          unlockLevel: 1,  bpCost: 0 },
  { id: 'title_scout',    kind: 'title',     name: 'Pathfinder',        unlockLevel: 3,  bpCost: 150 },
  { id: 'title_apex',     kind: 'title',     name: 'Apex Predator',     unlockLevel: 15, bpCost: 600 },
  { id: 'frame_steel',    kind: 'frame',     name: 'Steel Frame',       unlockLevel: 1,  bpCost: 0 },
  { id: 'frame_amber',    kind: 'frame',     name: 'Amber Circuit',     unlockLevel: 4,  bpCost: 220 },
  { id: 'frame_crown',    kind: 'frame',     name: 'Champion Crest',    unlockLevel: 12, bpCost: 500 },
  { id: 'chute_std',      kind: 'parachute', name: 'Standard Canopy',   unlockLevel: 1,  bpCost: 0 },
  { id: 'chute_solar',    kind: 'parachute', name: 'Solar Flare',       unlockLevel: 5,  bpCost: 300 },
  { id: 'chute_stealth',  kind: 'parachute', name: 'Shadow Wing',       unlockLevel: 10, bpCost: 450 },
  { id: 'emote_salute',   kind: 'emote',     name: 'Tactical Salute',   unlockLevel: 1,  bpCost: 0 },
  { id: 'emote_flex',     kind: 'emote',     name: 'Victory Flex',      unlockLevel: 6,  bpCost: 280 },
  { id: 'vanim_fist',     kind: 'victory',   name: 'Champion Fist',     unlockLevel: 1,  bpCost: 0 },
  { id: 'vanim_flair',    kind: 'victory',   name: 'Flare Celebration', unlockLevel: 8,  bpCost: 400 },
];

export function makeDefaultMissions(now = Date.now()) {
  const dayKey = getUtcDayKey(now);
  const weekKey = getIsoWeekKey(now);
  return {
    dayKey,
    weekKey,
    list: [
      { id: 'd_play3',   kind: 'daily',  title: 'Play 3 Matches',         goal: 3,    progress: 0, rewardXp: 160, rewardBp: 100, claimed: false },
      { id: 'd_kills',   kind: 'daily',  title: 'Eliminate 3 Opponents',  goal: 3,    progress: 0, rewardXp: 180, rewardBp: 110, claimed: false },
      { id: 'd_damage',  kind: 'daily',  title: 'Deal 250 Damage',        goal: 250,  progress: 0, rewardXp: 150, rewardBp: 95,  claimed: false },
      { id: 'd_survive', kind: 'daily',  title: 'Survive 120 Seconds',    goal: 120,  progress: 0, rewardXp: 130, rewardBp: 80,  claimed: false },
      { id: 'w_kills',   kind: 'weekly', title: 'Score 10 Eliminations',  goal: 10,   progress: 0, rewardXp: 420, rewardBp: 280, claimed: false },
      { id: 'w_top5',    kind: 'weekly', title: 'Finish Top 5 Twice',     goal: 2,    progress: 0, rewardXp: 360, rewardBp: 220, claimed: false },
      { id: 'w_win',     kind: 'weekly', title: 'Win a Match',            goal: 1,    progress: 0, rewardXp: 600, rewardBp: 400, claimed: false },
      { id: 'w_dist',    kind: 'weekly', title: 'Travel 1500m',           goal: 1500, progress: 0, rewardXp: 340, rewardBp: 210, claimed: false },
    ],
  };
}

export function ensureAccountProgression(acc, now = Date.now()) {
  acc.assists ||= 0;
  acc.deaths ||= 0;
  acc.headshots ||= 0;
  acc.totalSurvivedSec ||= 0;
  acc.totalDistanceM ||= 0;
  acc.vehicleDistanceM ||= 0;
  acc.placementSum ||= 0;
  acc.bestPlacement ||= 20;
  acc.weaponKills ||= {};
  acc.seasonXp ||= 0;
  acc.seasonLevel ||= 1;
  acc.missionsClaimedTotal ||= 0;
  acc.achievements ||= [];
  acc.unlockedCosmetics ||= ['title_rookie', 'frame_steel', 'chute_std', 'emote_salute', 'vanim_fist'];
  acc.equippedTitle ||= 'title_rookie';
  acc.equippedFrame ||= 'frame_steel';
  acc.equippedParachute ||= 'chute_std';
  acc.equippedEmote ||= 'emote_salute';
  acc.equippedVictoryAnim ||= 'vanim_fist';
  acc.dailyLogin ||= { streak: 0, lastClaimDay: '' };
  if (!acc.missions || !Array.isArray(acc.missions.list)) {
    acc.missions = makeDefaultMissions(now);
  }
  syncAccountMissions(acc, now);
}

export function syncAccountMissions(acc, now = Date.now()) {
  const dayKey = getUtcDayKey(now);
  const weekKey = getIsoWeekKey(now);
  if (!acc.missions || !Array.isArray(acc.missions.list)) {
    acc.missions = makeDefaultMissions(now);
    return;
  }
  if (acc.missions.dayKey !== dayKey) {
    acc.missions.dayKey = dayKey;
    for (const m of acc.missions.list) {
      if (m.kind === 'daily') {
        m.progress = 0;
        m.claimed = false;
      }
    }
  }
  if (acc.missions.weekKey !== weekKey) {
    acc.missions.weekKey = weekKey;
    for (const m of acc.missions.list) {
      if (m.kind === 'weekly') {
        m.progress = 0;
        m.claimed = false;
      }
    }
  }
}

export function awardAccountXp(acc, amount) {
  const safeAmt = Math.max(0, Math.round(Number(amount) || 0));
  acc.xp = (acc.xp || 0) + safeAmt;
  acc.seasonXp = (acc.seasonXp || 0) + safeAmt;
  let leveledUp = false;
  while (acc.level < MAX_LEVEL && acc.xp >= xpForLevel(acc.level)) {
    acc.xp -= xpForLevel(acc.level);
    acc.level++;
    acc.bp = (acc.bp || 0) + 100;
    leveledUp = true;
    for (const c of COSMETICS_CATALOG) {
      if (acc.level >= c.unlockLevel && !acc.unlockedCosmetics.includes(c.id)) {
        acc.unlockedCosmetics.push(c.id);
      }
    }
  }
  while (acc.seasonLevel < MAX_SEASON_LEVEL && acc.seasonXp >= xpForSeasonLevel(acc.seasonLevel)) {
    acc.seasonXp -= xpForSeasonLevel(acc.seasonLevel);
    acc.seasonLevel++;
    acc.bp = (acc.bp || 0) + 75;
  }
  return { leveledUp, newLevel: acc.level, seasonLevel: acc.seasonLevel };
}

export function calculateMatchXp({ placement, total = 20, kills = 0, assists = 0, damage = 0, survivedSec = 0 }) {
  const win = placement === 1;
  const participationXp = 50;
  const placementXp = win ? 400 : Math.max(20, (total - placement) * 18);
  const killXp = Math.max(0, kills) * 120;
  const assistXp = Math.max(0, assists) * 45;
  const damageXp = Math.round(Math.max(0, damage) * 0.4);
  const survivalXp = Math.round(Math.max(0, survivedSec) * 1.2);
  return participationXp + placementXp + killXp + assistXp + damageXp + survivalXp;
}

export function getDailyLoginStatus(acc, now = Date.now()) {
  ensureAccountProgression(acc, now);
  const today = getUtcDayKey(now);
  const yest = getPreviousUtcDayKey(now);
  const claimedToday = acc.dailyLogin.lastClaimDay === today;
  const streak = acc.dailyLogin.lastClaimDay === today || acc.dailyLogin.lastClaimDay === yest
    ? acc.dailyLogin.streak
    : 0;
  const nextDay = claimedToday ? ((streak - 1) % 7) + 1 : (streak % 7) + 1;
  return { claimedToday, streak, nextDay, serverDay: today };
}

export function claimDailyLoginReward(acc, now = Date.now()) {
  const status = getDailyLoginStatus(acc, now);
  if (status.claimedToday) {
    return { ok: false, error: 'Daily login reward already claimed today.' };
  }
  const nextStreak = status.streak + 1;
  const rewardDay = ((nextStreak - 1) % 7) + 1;
  const reward = DAILY_LOGIN_REWARDS[rewardDay - 1];
  acc.dailyLogin.streak = nextStreak;
  acc.dailyLogin.lastClaimDay = status.serverDay;
  acc.bp = (acc.bp || 0) + reward.bp;
  const lvRes = awardAccountXp(acc, reward.xp);
  if (reward.cosmeticId && !acc.unlockedCosmetics.includes(reward.cosmeticId)) {
    acc.unlockedCosmetics.push(reward.cosmeticId);
  }
  return { ok: true, reward, streak: nextStreak, leveledUp: lvRes.leveledUp };
}

export function claimMissionReward(acc, missionId, now = Date.now()) {
  ensureAccountProgression(acc, now);
  const m = acc.missions.list.find((x) => x.id === missionId);
  if (!m) return { ok: false, error: 'Mission not found.' };
  if (m.claimed) return { ok: false, error: 'Mission reward already claimed.' };
  if (m.progress < m.goal) return { ok: false, error: 'Mission not yet complete.' };
  m.claimed = true;
  acc.missionsClaimedTotal = (acc.missionsClaimedTotal || 0) + 1;
  acc.bp = (acc.bp || 0) + m.rewardBp;
  const lvRes = awardAccountXp(acc, m.rewardXp);
  unlockAchievements(acc);
  return { ok: true, mission: m, leveledUp: lvRes.leveledUp };
}

export function unlockAchievements(acc) {
  const add = (id) => {
    if (!acc.achievements.includes(id)) acc.achievements.push(id);
  };
  if ((acc.kills || 0) >= 1) add('FIRST BLOOD');
  if ((acc.wins || 0) >= 1) add('FIRST VICTORY');
  if ((acc.wins || 0) >= 10) add('10 VICTORIES');
  if ((acc.kills || 0) >= 100) add('CENTURION (100K)');
  if ((acc.totalDamage || 0) >= 1000) add('SHARPSHOOTER');
  if ((acc.headshots || 0) >= 10) add('HEADSHOT ACE');
  if ((acc.totalSurvivedSec || 0) >= 1800) add('SURVIVOR');
  if ((acc.vehicleDistanceM || 0) >= 5000) add('ROAD WARRIOR');
  if ((acc.missionsClaimedTotal || 0) >= 5) add('MISSION MASTER');
  if ((acc.matches || 0) >= 10) add('VETERAN');
}

export function equipOrUnlockCosmetic(acc, cosmeticId) {
  ensureAccountProgression(acc);
  const item = COSMETICS_CATALOG.find((c) => c.id === cosmeticId);
  if (!item) return { ok: false, error: 'Unknown cosmetic.' };
  if (!acc.unlockedCosmetics.includes(cosmeticId)) {
    if ((acc.level || 1) >= item.unlockLevel && item.bpCost === 0) {
      acc.unlockedCosmetics.push(cosmeticId);
    } else if ((acc.bp || 0) >= item.bpCost) {
      acc.bp -= item.bpCost;
      acc.unlockedCosmetics.push(cosmeticId);
    } else {
      return { ok: false, error: `Need ${item.bpCost} BP (or reach Level ${item.unlockLevel}).` };
    }
  }
  if (item.kind === 'title') acc.equippedTitle = cosmeticId;
  else if (item.kind === 'frame') acc.equippedFrame = cosmeticId;
  else if (item.kind === 'parachute') acc.equippedParachute = cosmeticId;
  else if (item.kind === 'emote') acc.equippedEmote = cosmeticId;
  else if (item.kind === 'victory') acc.equippedVictoryAnim = cosmeticId;
  return { ok: true, item };
}
