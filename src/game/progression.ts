export type WeaponSkinId = 'default' | 'desert' | 'arctic' | 'crimson' | 'emerald' | 'gold';

export const MAX_LEVEL = 100;
export const MAX_SEASON_LEVEL = 50;

export interface WeaponSkinDef {
  id: WeaponSkinId;
  name: string;
  hex: number;
  swatch: string;
  metalness: number;
  roughness: number;
  unlockLevel: number;
  bpCost: number;
}

export const WEAPON_SKINS: WeaponSkinDef[] = [
  { id: 'default', name: 'Factory Steel',  hex: 0xffffff, swatch: '#475569', metalness: 0.65, roughness: 0.42, unlockLevel: 1, bpCost: 0 },
  { id: 'desert',  name: 'Desert Dune',    hex: 0xd1b384, swatch: '#c2a57a', metalness: 0.42, roughness: 0.58, unlockLevel: 1, bpCost: 0 },
  { id: 'arctic',  name: 'Arctic Frost',   hex: 0xe2e8f0, swatch: '#cbd5e1', metalness: 0.55, roughness: 0.35, unlockLevel: 2, bpCost: 150 },
  { id: 'crimson', name: 'Crimson Carbon', hex: 0xdc2626, swatch: '#b91c1c', metalness: 0.68, roughness: 0.32, unlockLevel: 3, bpCost: 250 },
  { id: 'emerald', name: 'Emerald Viper',  hex: 0x10b981, swatch: '#059669', metalness: 0.72, roughness: 0.3,  unlockLevel: 4, bpCost: 350 },
  { id: 'gold',    name: 'Royal Sovereign',hex: 0xf59e0b, swatch: '#d97706', metalness: 0.92, roughness: 0.22, unlockLevel: 5, bpCost: 600 },
];

export interface CosmeticDef {
  id: string;
  kind: 'title' | 'frame' | 'parachute' | 'emote' | 'victory';
  name: string;
  unlockLevel: number;
  bpCost: number;
  accent: string;
}

export const COSMETICS_CATALOG: CosmeticDef[] = [
  { id: 'title_rookie',  kind: 'title',     name: 'Survivor',          unlockLevel: 1,  bpCost: 0,   accent: '#94a3b8' },
  { id: 'title_scout',   kind: 'title',     name: 'Pathfinder',        unlockLevel: 3,  bpCost: 150, accent: '#38bdf8' },
  { id: 'title_apex',    kind: 'title',     name: 'Apex Predator',     unlockLevel: 15, bpCost: 600, accent: '#f59e0b' },
  { id: 'frame_steel',   kind: 'frame',     name: 'Steel Frame',       unlockLevel: 1,  bpCost: 0,   accent: '#64748b' },
  { id: 'frame_amber',   kind: 'frame',     name: 'Amber Circuit',     unlockLevel: 4,  bpCost: 220, accent: '#fbbf24' },
  { id: 'frame_crown',   kind: 'frame',     name: 'Champion Crest',    unlockLevel: 12, bpCost: 500, accent: '#a855f7' },
  { id: 'chute_std',     kind: 'parachute', name: 'Standard Canopy',   unlockLevel: 1,  bpCost: 0,   accent: '#cbd5e1' },
  { id: 'chute_solar',   kind: 'parachute', name: 'Solar Flare',       unlockLevel: 5,  bpCost: 300, accent: '#f97316' },
  { id: 'chute_stealth', kind: 'parachute', name: 'Shadow Wing',       unlockLevel: 10, bpCost: 450, accent: '#1e293b' },
  { id: 'emote_salute',  kind: 'emote',     name: 'Tactical Salute',   unlockLevel: 1,  bpCost: 0,   accent: '#22c55e' },
  { id: 'emote_flex',    kind: 'emote',     name: 'Victory Flex',      unlockLevel: 6,  bpCost: 280, accent: '#38bdf8' },
  { id: 'vanim_fist',    kind: 'victory',   name: 'Champion Fist',     unlockLevel: 1,  bpCost: 0,   accent: '#fbbf24' },
  { id: 'vanim_flair',   kind: 'victory',   name: 'Flare Celebration', unlockLevel: 8,  bpCost: 400, accent: '#f43f5e' },
];

export interface DailyRewardDef {
  day: number;
  label: string;
  bp: number;
  xp: number;
  cosmeticId: string;
}

export const DAILY_LOGIN_REWARDS: DailyRewardDef[] = [
  { day: 1, label: 'DAY 1', bp: 80,  xp: 100, cosmeticId: '' },
  { day: 2, label: 'DAY 2', bp: 120, xp: 140, cosmeticId: '' },
  { day: 3, label: 'DAY 3', bp: 150, xp: 180, cosmeticId: 'title_scout' },
  { day: 4, label: 'DAY 4', bp: 200, xp: 220, cosmeticId: '' },
  { day: 5, label: 'DAY 5', bp: 250, xp: 280, cosmeticId: 'frame_amber' },
  { day: 6, label: 'DAY 6', bp: 320, xp: 340, cosmeticId: '' },
  { day: 7, label: 'DAY 7', bp: 500, xp: 500, cosmeticId: 'chute_solar' },
];

export const ACHIEVEMENT_DEFS = [
  { id: 'FIRST BLOOD',      desc: 'Score your first elimination' },
  { id: 'FIRST VICTORY',    desc: 'Win a Battle Royale match' },
  { id: '10 VICTORIES',     desc: 'Win 10 Battle Royale matches' },
  { id: 'CENTURION (100K)', desc: 'Reach 100 total eliminations' },
  { id: 'SHARPSHOOTER',     desc: 'Deal 1,000 cumulative damage' },
  { id: 'HEADSHOT ACE',     desc: 'Land 10 career headshots' },
  { id: 'SURVIVOR',         desc: 'Survive 30 minutes total' },
  { id: 'ROAD WARRIOR',     desc: 'Travel 5,000m by vehicle' },
  { id: 'MISSION MASTER',   desc: 'Claim 5 mission rewards' },
  { id: 'VETERAN',          desc: 'Complete 10 matches' },
];

export interface MissionState {
  id: string;
  kind: 'daily' | 'weekly';
  title: string;
  goal: number;
  progress: number;
  rewardXp: number;
  rewardBp: number;
  claimed: boolean;
}

export interface MatchHistoryEntry {
  date: string;
  placement: number;
  total: number;
  kills: number;
  damage: number;
  survivedSec: number;
  xpEarned: number;
}

export interface RankTierDef {
  id: string;
  name: string;
  minRp: number;
  maxRp: number;
  color: string;
}

export const RANK_TIERS: RankTierDef[] = [
  { id: 'bronze',   name: 'Bronze',   minRp: 0,    maxRp: 1199, color: '#b47448' },
  { id: 'silver',   name: 'Silver',   minRp: 1200, maxRp: 1499, color: '#cbd5e1' },
  { id: 'gold',     name: 'Gold',     minRp: 1500, maxRp: 1899, color: '#fbbf24' },
  { id: 'platinum', name: 'Platinum', minRp: 1900, maxRp: 2299, color: '#38bdf8' },
  { id: 'diamond',  name: 'Diamond',  minRp: 2300, maxRp: 2699, color: '#60a5fa' },
  { id: 'crown',    name: 'Crown',    minRp: 2700, maxRp: 3099, color: '#a855f7' },
  { id: 'ace',      name: 'Ace',      minRp: 3100, maxRp: 3499, color: '#f43f5e' },
  { id: 'master',   name: 'Master',   minRp: 3500, maxRp: 99999, color: '#f59e0b' },
];

export type RegionCode = 'NA' | 'EU' | 'APAC' | 'SA' | 'ME';

export function getRankForRp(rp: number): RankTierDef {
  const safe = Math.max(0, Math.round(Number(rp) || 0));
  for (let i = RANK_TIERS.length - 1; i >= 0; i--) {
    if (safe >= RANK_TIERS[i].minRp) return RANK_TIERS[i];
  }
  return RANK_TIERS[0];
}

export function getRankDivision(rp: number): { tier: RankTierDef; division: string; label: string; nextLabel: string; rpToNext: number; pct: number } {
  const safe = Math.max(0, Math.round(Number(rp) || 0));
  const tier = getRankForRp(safe);
  const idx = RANK_TIERS.findIndex((r) => r.id === tier.id);
  if (idx === RANK_TIERS.length - 1) {
    return { tier, division: '', label: `${tier.name} (${safe} RP)`, nextLabel: 'MAX TIER', rpToNext: 0, pct: 100 };
  }
  const span = tier.maxRp - tier.minRp + 1;
  const step = Math.max(1, Math.floor(span / 4));
  const into = safe - tier.minRp;
  const divIdx = Math.min(3, Math.floor(into / step));
  const roman = ['IV', 'III', 'II', 'I'];
  const division = roman[divIdx];
  const nextThreshold = divIdx < 3 ? tier.minRp + (divIdx + 1) * step : RANK_TIERS[idx + 1].minRp;
  const nextLabel = divIdx < 3 ? `${tier.name} ${roman[divIdx + 1]}` : `${RANK_TIERS[idx + 1].name} IV`;
  const segStart = tier.minRp + divIdx * step;
  const pct = Math.max(0, Math.min(100, Math.round(((safe - segStart) / Math.max(1, nextThreshold - segStart)) * 100)));
  return { tier, division, label: `${tier.name} ${division}`, nextLabel, rpToNext: Math.max(0, nextThreshold - safe), pct };
}

export function xpForNextLevel(level: number): number {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(level) || 1)));
  return 150 + lv * 95 + Math.floor(lv * lv * 1.8);
}

export function xpForNextSeasonLevel(level: number): number {
  const lv = Math.max(1, Math.min(MAX_SEASON_LEVEL, Math.floor(Number(level) || 1)));
  return 250 + lv * 75;
}

function utcDayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

function prevUtcDayKey(now = Date.now()): string {
  return new Date(now - 86_400_000).toISOString().slice(0, 10);
}

function isoWeekKey(now = Date.now()): string {
  const d = new Date(now);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export interface PlayerProfile {
  playerId: string;
  level: number;
  xp: number;
  seasonLevel: number;
  seasonXp: number;
  bp: number;
  rp: number;
  peakRp: number;
  rank: string;
  region: RegionCode;
  matches: number;
  wins: number;
  kills: number;
  assists: number;
  deaths: number;
  headshots: number;
  totalSurvivedSec: number;
  totalDistanceM: number;
  vehicleDistanceM: number;
  placementSum: number;
  totalDamage: number;
  bestPlacement: number;
  weaponKills: Record<string, number>;
  mapsPlayed: string[];
  missionsClaimedTotal: number;
  missionDayKey: string;
  missionWeekKey: string;
  dailyLogin: { streak: number; lastClaimDay: string; claimedToday?: boolean; nextDay?: number };
  equippedSkin: WeaponSkinId;
  unlockedSkins: WeaponSkinId[];
  unlockedCosmetics: string[];
  equippedTitle: string;
  equippedFrame: string;
  equippedParachute: string;
  equippedEmote: string;
  equippedVictoryAnim: string;
  missions: MissionState[];
  matchHistory: MatchHistoryEntry[];
  achievements: string[];
}

const STORAGE_KEY = 'apex_zone_profile_v1';

function makeDefaultMissions(): MissionState[] {
  return [
    { id: 'd_play3',   kind: 'daily',  title: 'Play 3 Matches',        goal: 3,    progress: 0, rewardXp: 160, rewardBp: 100, claimed: false },
    { id: 'd_kills',   kind: 'daily',  title: 'Eliminate 3 Opponents', goal: 3,    progress: 0, rewardXp: 180, rewardBp: 110, claimed: false },
    { id: 'd_damage',  kind: 'daily',  title: 'Deal 250 Damage',       goal: 250,  progress: 0, rewardXp: 150, rewardBp: 95,  claimed: false },
    { id: 'd_survive', kind: 'daily',  title: 'Survive 120 Seconds',   goal: 120,  progress: 0, rewardXp: 130, rewardBp: 80,  claimed: false },
    { id: 'w_kills',   kind: 'weekly', title: 'Score 10 Eliminations', goal: 10,   progress: 0, rewardXp: 420, rewardBp: 280, claimed: false },
    { id: 'w_top5',    kind: 'weekly', title: 'Finish Top 5 Twice',    goal: 2,    progress: 0, rewardXp: 360, rewardBp: 220, claimed: false },
    { id: 'w_win',     kind: 'weekly', title: 'Win a Match',           goal: 1,    progress: 0, rewardXp: 600, rewardBp: 400, claimed: false },
    { id: 'w_dist',    kind: 'weekly', title: 'Travel 1500m',          goal: 1500, progress: 0, rewardXp: 340, rewardBp: 210, claimed: false },
  ];
}

export class ProgressionManager {
  public profile: PlayerProfile;

  constructor() {
    this.profile = this.load();
    this.syncResets();
  }

  private load(): PlayerProfile {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
        if (parsed && parsed.playerId) {
          const rp = parsed.rp ?? 1000;
          return {
            playerId: parsed.playerId,
            level: Math.min(MAX_LEVEL, parsed.level ?? 1),
            xp: parsed.xp ?? 0,
            seasonLevel: Math.min(MAX_SEASON_LEVEL, parsed.seasonLevel ?? 1),
            seasonXp: parsed.seasonXp ?? 0,
            bp: parsed.bp ?? 200,
            rp,
            peakRp: parsed.peakRp ?? rp,
            rank: parsed.rank ?? getRankForRp(rp).name,
            region: parsed.region ?? 'NA',
            matches: parsed.matches ?? 0,
            wins: parsed.wins ?? 0,
            kills: parsed.kills ?? 0,
            assists: parsed.assists ?? 0,
            deaths: parsed.deaths ?? 0,
            headshots: parsed.headshots ?? 0,
            totalSurvivedSec: parsed.totalSurvivedSec ?? 0,
            totalDistanceM: parsed.totalDistanceM ?? 0,
            vehicleDistanceM: parsed.vehicleDistanceM ?? 0,
            placementSum: parsed.placementSum ?? 0,
            totalDamage: parsed.totalDamage ?? 0,
            bestPlacement: parsed.bestPlacement ?? 20,
            weaponKills: parsed.weaponKills && typeof parsed.weaponKills === 'object' ? parsed.weaponKills : {},
            mapsPlayed: Array.isArray(parsed.mapsPlayed) ? parsed.mapsPlayed : [],
            missionsClaimedTotal: parsed.missionsClaimedTotal ?? 0,
            missionDayKey: parsed.missionDayKey ?? utcDayKey(),
            missionWeekKey: parsed.missionWeekKey ?? isoWeekKey(),
            dailyLogin: parsed.dailyLogin ?? { streak: 0, lastClaimDay: '' },
            equippedSkin: parsed.equippedSkin ?? 'default',
            unlockedSkins: Array.isArray(parsed.unlockedSkins) ? parsed.unlockedSkins : ['default', 'desert'],
            unlockedCosmetics: Array.isArray(parsed.unlockedCosmetics) ? parsed.unlockedCosmetics : ['title_rookie', 'frame_steel', 'chute_std', 'emote_salute', 'vanim_fist'],
            equippedTitle: parsed.equippedTitle ?? 'title_rookie',
            equippedFrame: parsed.equippedFrame ?? 'frame_steel',
            equippedParachute: parsed.equippedParachute ?? 'chute_std',
            equippedEmote: parsed.equippedEmote ?? 'emote_salute',
            equippedVictoryAnim: parsed.equippedVictoryAnim ?? 'vanim_fist',
            missions: Array.isArray(parsed.missions) && parsed.missions.length >= 6 ? parsed.missions : makeDefaultMissions(),
            matchHistory: Array.isArray(parsed.matchHistory) ? parsed.matchHistory : [],
            achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
          };
        }
      }
    } catch {
      // Fallback to fresh profile
    }
    const id = 'AZ-' + Math.floor(100000 + Math.random() * 899999);
    const fresh: PlayerProfile = {
      playerId: id,
      level: 1,
      xp: 0,
      seasonLevel: 1,
      seasonXp: 0,
      bp: 200,
      rp: 1000,
      peakRp: 1000,
      rank: 'Bronze',
      region: 'NA',
      matches: 0,
      wins: 0,
      kills: 0,
      assists: 0,
      deaths: 0,
      headshots: 0,
      totalSurvivedSec: 0,
      totalDistanceM: 0,
      vehicleDistanceM: 0,
      placementSum: 0,
      totalDamage: 0,
      bestPlacement: 20,
      weaponKills: {},
      mapsPlayed: [],
      missionsClaimedTotal: 0,
      missionDayKey: utcDayKey(),
      missionWeekKey: isoWeekKey(),
      dailyLogin: { streak: 0, lastClaimDay: '' },
      equippedSkin: 'default',
      unlockedSkins: ['default', 'desert'],
      unlockedCosmetics: ['title_rookie', 'frame_steel', 'chute_std', 'emote_salute', 'vanim_fist'],
      equippedTitle: 'title_rookie',
      equippedFrame: 'frame_steel',
      equippedParachute: 'chute_std',
      equippedEmote: 'emote_salute',
      equippedVictoryAnim: 'vanim_fist',
      missions: makeDefaultMissions(),
      matchHistory: [],
      achievements: [],
    };
    this.save(fresh);
    return fresh;
  }

  private save(p: PlayerProfile = this.profile): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch {
      // Ignore storage quota issues
    }
  }

  public syncResets(now = Date.now()): void {
    const dk = utcDayKey(now);
    const wk = isoWeekKey(now);
    let dirty = false;
    if (this.profile.missionDayKey !== dk) {
      this.profile.missionDayKey = dk;
      for (const m of this.profile.missions) {
        if (m.kind === 'daily') { m.progress = 0; m.claimed = false; }
      }
      dirty = true;
    }
    if (this.profile.missionWeekKey !== wk) {
      this.profile.missionWeekKey = wk;
      for (const m of this.profile.missions) {
        if (m.kind === 'weekly') { m.progress = 0; m.claimed = false; }
      }
      dirty = true;
    }
    if (dirty) this.save();
  }

  public getDailyLoginStatus(now = Date.now()): { claimedToday: boolean; streak: number; nextDay: number } {
    const today = utcDayKey(now);
    const yest = prevUtcDayKey(now);
    const claimedToday = this.profile.dailyLogin.lastClaimDay === today;
    const streak = this.profile.dailyLogin.lastClaimDay === today || this.profile.dailyLogin.lastClaimDay === yest
      ? this.profile.dailyLogin.streak
      : 0;
    const nextDay = claimedToday ? ((streak - 1) % 7) + 1 : (streak % 7) + 1;
    return { claimedToday, streak, nextDay };
  }

  public claimDailyLogin(now = Date.now()): { ok: boolean; msg: string; reward?: DailyRewardDef; leveledUp?: boolean } {
    const st = this.getDailyLoginStatus(now);
    if (st.claimedToday) return { ok: false, msg: 'Daily login reward already claimed today!' };
    const nextStreak = st.streak + 1;
    const day = ((nextStreak - 1) % 7) + 1;
    const reward = DAILY_LOGIN_REWARDS[day - 1];
    this.profile.dailyLogin.streak = nextStreak;
    this.profile.dailyLogin.lastClaimDay = utcDayKey(now);
    this.profile.bp += reward.bp;
    if (reward.cosmeticId && !this.profile.unlockedCosmetics.includes(reward.cosmeticId)) {
      this.profile.unlockedCosmetics.push(reward.cosmeticId);
    }
    const leveledUp = this.addXp(reward.xp);
    this.save();
    return { ok: true, msg: `Day ${day} Claimed! +${reward.bp} BP • +${reward.xp} XP`, reward, leveledUp };
  }

  public getAveragePlacement(): number {
    return this.profile.matches > 0 ? Math.round((this.profile.placementSum / this.profile.matches) * 10) / 10 : 0;
  }

  public getFavouriteWeapon(): string {
    const entries = Object.entries(this.profile.weaponKills || {});
    if (entries.length === 0) return '—';
    entries.sort((a, b) => b[1] - a[1]);
    return `${entries[0][0].toUpperCase()} (${entries[0][1]}K)`;
  }

  public addXp(amount: number): boolean {
    const safe = Math.max(0, Math.round(amount));
    this.profile.xp += safe;
    this.profile.seasonXp += safe;
    let leveledUp = false;
    while (this.profile.level < MAX_LEVEL && this.profile.xp >= xpForNextLevel(this.profile.level)) {
      this.profile.xp -= xpForNextLevel(this.profile.level);
      this.profile.level++;
      this.profile.bp += 100;
      leveledUp = true;
      for (const skin of WEAPON_SKINS) {
        if (this.profile.level >= skin.unlockLevel && !this.profile.unlockedSkins.includes(skin.id)) {
          this.profile.unlockedSkins.push(skin.id);
        }
      }
      for (const c of COSMETICS_CATALOG) {
        if (this.profile.level >= c.unlockLevel && !this.profile.unlockedCosmetics.includes(c.id)) {
          this.profile.unlockedCosmetics.push(c.id);
        }
      }
    }
    while (this.profile.seasonLevel < MAX_SEASON_LEVEL && this.profile.seasonXp >= xpForNextSeasonLevel(this.profile.seasonLevel)) {
      this.profile.seasonXp -= xpForNextSeasonLevel(this.profile.seasonLevel);
      this.profile.seasonLevel++;
      this.profile.bp += 75;
    }
    this.save();
    return leveledUp;
  }

  private checkAchievements(): void {
    const add = (id: string) => {
      if (!this.profile.achievements.includes(id)) this.profile.achievements.push(id);
    };
    if (this.profile.kills >= 1) add('FIRST BLOOD');
    if (this.profile.wins >= 1) add('FIRST VICTORY');
    if (this.profile.wins >= 10) add('10 VICTORIES');
    if (this.profile.kills >= 100) add('CENTURION (100K)');
    if (this.profile.totalDamage >= 1000) add('SHARPSHOOTER');
    if (this.profile.headshots >= 10) add('HEADSHOT ACE');
    if (this.profile.totalSurvivedSec >= 1800) add('SURVIVOR');
    if (this.profile.vehicleDistanceM >= 5000) add('ROAD WARRIOR');
    if (this.profile.missionsClaimedTotal >= 5) add('MISSION MASTER');
    if (this.profile.matches >= 10) add('VETERAN');
  }

  public recordMatch(
    placement: number,
    total: number,
    kills: number,
    damage: number,
    survivedSec: number,
    extra?: { assists?: number; headshots?: number; distanceM?: number; vehicleDistM?: number; mapId?: string; topWeapon?: string }
  ): { xpEarned: number; bpEarned: number; leveledUp: boolean } {
    this.syncResets();
    const win = placement === 1;
    const assists = extra?.assists ?? 0;
    const headshots = extra?.headshots ?? 0;
    const distM = Math.round(extra?.distanceM ?? 0);
    const vehM = Math.round(extra?.vehicleDistM ?? 0);
    const placeBonus = win ? 400 : Math.max(20, (total - placement) * 18);
    const xpEarned = 50 + placeBonus + kills * 120 + assists * 45 + Math.round(damage * 0.4) + Math.round(survivedSec * 1.2);
    const bpEarned = Math.round(xpEarned * 0.55);

    this.profile.matches++;
    if (win) this.profile.wins++;
    else this.profile.deaths++;
    this.profile.kills += kills;
    this.profile.assists += assists;
    this.profile.headshots += headshots;
    this.profile.totalSurvivedSec += Math.round(survivedSec);
    this.profile.totalDistanceM += distM;
    this.profile.vehicleDistanceM += vehM;
    this.profile.placementSum += placement;
    this.profile.totalDamage += Math.round(damage);
    this.profile.bestPlacement = Math.min(this.profile.bestPlacement, placement);
    this.profile.bp += bpEarned;
    if (extra?.mapId && !this.profile.mapsPlayed.includes(extra.mapId)) {
      this.profile.mapsPlayed.push(extra.mapId);
    }
    if (extra?.topWeapon && kills > 0) {
      this.profile.weaponKills[extra.topWeapon] = (this.profile.weaponKills[extra.topWeapon] || 0) + kills;
    }

    for (const m of this.profile.missions) {
      if (m.claimed) continue;
      if (m.id === 'd_play3') m.progress = Math.min(m.goal, m.progress + 1);
      else if (m.id === 'd_kills' || m.id === 'w_kills') m.progress = Math.min(m.goal, m.progress + kills);
      else if (m.id === 'd_survive') m.progress = Math.min(m.goal, m.progress + Math.round(survivedSec));
      else if (m.id === 'd_damage') m.progress = Math.min(m.goal, m.progress + Math.round(damage));
      else if (m.id === 'w_top5' && placement <= 5) m.progress = Math.min(m.goal, m.progress + 1);
      else if (m.id === 'w_win' && win) m.progress = Math.min(m.goal, m.progress + 1);
      else if (m.id === 'w_dist') m.progress = Math.min(m.goal, m.progress + distM);
    }

    this.checkAchievements();

    this.profile.matchHistory.unshift({
      date: new Date().toLocaleDateString(),
      placement,
      total,
      kills,
      damage: Math.round(damage),
      survivedSec: Math.round(survivedSec),
      xpEarned,
    });
    if (this.profile.matchHistory.length > 15) this.profile.matchHistory.length = 15;

    const leveledUp = this.addXp(xpEarned);
    this.save();
    return { xpEarned, bpEarned, leveledUp };
  }

  public claimMission(missionId: string): boolean {
    this.syncResets();
    const m = this.profile.missions.find((x) => x.id === missionId);
    if (!m || m.claimed || m.progress < m.goal) return false;
    m.claimed = true;
    this.profile.missionsClaimedTotal++;
    this.profile.bp += m.rewardBp;
    this.addXp(m.rewardXp);
    this.checkAchievements();
    this.save();
    return true;
  }

  public equipOrUnlockCosmetic(cosmeticId: string): { ok: boolean; msg: string } {
    const def = COSMETICS_CATALOG.find((c) => c.id === cosmeticId);
    if (!def) return { ok: false, msg: 'Unknown cosmetic' };
    if (!this.profile.unlockedCosmetics.includes(cosmeticId)) {
      if (this.profile.bp < def.bpCost) {
        return { ok: false, msg: `Need ${def.bpCost} BP (or reach Lv.${def.unlockLevel})` };
      }
      this.profile.bp -= def.bpCost;
      this.profile.unlockedCosmetics.push(cosmeticId);
    }
    if (def.kind === 'title') this.profile.equippedTitle = cosmeticId;
    else if (def.kind === 'frame') this.profile.equippedFrame = cosmeticId;
    else if (def.kind === 'parachute') this.profile.equippedParachute = cosmeticId;
    else if (def.kind === 'emote') this.profile.equippedEmote = cosmeticId;
    else if (def.kind === 'victory') this.profile.equippedVictoryAnim = cosmeticId;
    this.save();
    return { ok: true, msg: `Equipped ${def.name}` };
  }

  public applyServerProfile(srv: Record<string, unknown>): void {
    if (typeof srv.playerId === 'string') this.profile.playerId = srv.playerId;
    if (typeof srv.region === 'string') this.profile.region = srv.region as RegionCode;
    if (typeof srv.level === 'number') this.profile.level = srv.level;
    if (typeof srv.xp === 'number') this.profile.xp = srv.xp;
    if (typeof srv.seasonLevel === 'number') this.profile.seasonLevel = srv.seasonLevel;
    if (typeof srv.seasonXp === 'number') this.profile.seasonXp = srv.seasonXp;
    if (typeof srv.bp === 'number') this.profile.bp = srv.bp;
    if (typeof srv.rp === 'number') this.profile.rp = srv.rp;
    if (typeof srv.peakRp === 'number') this.profile.peakRp = srv.peakRp;
    if (typeof srv.rank === 'string') this.profile.rank = srv.rank;
    else this.profile.rank = getRankForRp(this.profile.rp).name;
    if (typeof srv.matches === 'number') this.profile.matches = srv.matches;
    if (typeof srv.wins === 'number') this.profile.wins = srv.wins;
    if (typeof srv.kills === 'number') this.profile.kills = srv.kills;
    if (typeof srv.assists === 'number') this.profile.assists = srv.assists;
    if (typeof srv.deaths === 'number') this.profile.deaths = srv.deaths;
    if (typeof srv.headshots === 'number') this.profile.headshots = srv.headshots;
    if (typeof srv.totalSurvivedSec === 'number') this.profile.totalSurvivedSec = srv.totalSurvivedSec;
    if (typeof srv.totalDamage === 'number') this.profile.totalDamage = srv.totalDamage;
    if (Array.isArray(srv.achievements)) this.profile.achievements = srv.achievements as string[];
    if (Array.isArray(srv.unlockedCosmetics)) this.profile.unlockedCosmetics = srv.unlockedCosmetics as string[];
    if (typeof srv.equippedTitle === 'string') this.profile.equippedTitle = srv.equippedTitle;
    if (typeof srv.equippedFrame === 'string') this.profile.equippedFrame = srv.equippedFrame;
    if (typeof srv.equippedParachute === 'string') this.profile.equippedParachute = srv.equippedParachute;
    if (typeof srv.equippedEmote === 'string') this.profile.equippedEmote = srv.equippedEmote;
    if (typeof srv.equippedVictoryAnim === 'string') this.profile.equippedVictoryAnim = srv.equippedVictoryAnim;
    this.save();
  }

  public setRegion(region: RegionCode): void {
    this.profile.region = region;
    this.save();
  }

  public equipOrUnlockSkin(skinId: WeaponSkinId): { ok: boolean; msg: string } {
    const def = WEAPON_SKINS.find((s) => s.id === skinId);
    if (!def) return { ok: false, msg: 'Unknown skin' };
    if (this.profile.unlockedSkins.includes(skinId)) {
      this.profile.equippedSkin = skinId;
      this.save();
      return { ok: true, msg: `Equipped ${def.name}` };
    }
    if (this.profile.bp < def.bpCost) {
      return { ok: false, msg: `Need ${def.bpCost} BP (or reach Lv.${def.unlockLevel})` };
    }
    this.profile.bp -= def.bpCost;
    this.profile.unlockedSkins.push(skinId);
    this.profile.equippedSkin = skinId;
    this.save();
    return { ok: true, msg: `Unlocked & equipped ${def.name}!` };
  }
}
