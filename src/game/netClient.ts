import { Stance, TeamMode, WeaponId } from './types';
import { RegionCode } from './progression';
import { MapId } from './maps';
import { ActiveWorldEvent, EventCompletedRecord, LiveEventConfig } from './worldEvents';

export type MatchType = 'casual' | 'ranked' | 'custom';
export type LeaderboardScope = 'global' | 'regional' | 'friends' | 'weekly' | 'seasonal';
export type SpectatorCameraMode = 'tpp' | 'fpp' | 'free' | 'cinematic' | 'overhead';

export interface CustomMatchConfig {
  name: string;
  mapId?: MapId;
  mode?: TeamMode;
  maxPlayers: number;
  password?: string;
  hasPassword?: boolean;
  isPrivate: boolean;
  botFill: boolean;
  durationMinutes: number;
  zoneSpeedMult: number;
  lootLevel: 'low' | 'normal' | 'high' | 'ultra';
  startCondition: 'host' | 'full' | 'min_players';
  minPlayersToStart: number;
  allowSpectators: boolean;
  tournamentId?: string;
  roundIndex?: number;
  bracketMatchId?: string;
}

export interface CustomRoomSummary {
  roomId: string;
  matchId: string;
  name: string;
  mode: TeamMode;
  mapId: MapId;
  matchType: MatchType;
  state: 'lobby' | 'playing' | 'ended';
  playerCount: number;
  aliveCount: number;
  teamsAlive: number;
  totalKills: number;
  maxPlayers: number;
  spectatorCount: number;
  hasPassword: boolean;
  isPrivate: boolean;
  allowSpectators: boolean;
  customConfig: CustomMatchConfig | null;
  matchTimeSec: number;
}

export interface SpectatorKillEntry {
  killer: string;
  victim: string;
  weapon: string;
  headshot: boolean;
  time: number;
}

export interface SpectatorSnapshotPayload {
  roomId: string;
  matchId: string;
  state: 'lobby' | 'playing' | 'ended';
  mode: TeamMode;
  mapId: MapId;
  aliveCount: number;
  teamsAlive: number;
  totalKills: number;
  matchTimeSec: number;
  spectatorCount: number;
  fullAccess: boolean;
  zone: ZoneSyncPayload;
  killFeed: SpectatorKillEntry[];
  targetId: string;
  cameraMode: SpectatorCameraMode;
  players: OnlinePlayerInfo[];
}

export interface TournamentRules {
  lootLevel: 'low' | 'normal' | 'high' | 'ultra';
  zoneSpeedMult: number;
  durationMinutes: number;
  winPoints: number;
  killPoints: number;
  botFill: boolean;
}

export interface TournamentSummary {
  id: string;
  name: string;
  organizerId: string;
  organizerName: string;
  mapId: MapId;
  mode: TeamMode;
  maxTeams: number;
  teamSize: number;
  playerLimit: number;
  teamCount: number;
  scheduledAt: string;
  status: 'registration' | 'in_progress' | 'completed';
  winnerTeamName: string;
  announcement: string;
  rules: TournamentRules;
}

export interface TournamentTeam {
  id: string;
  name: string;
  captainId: string;
  captainName: string;
  members: Array<{ playerId: string; name: string }>;
  wins: number;
  losses: number;
  kills: number;
  points: number;
  matchesPlayed: number;
  eliminated: boolean;
}

export interface TournamentBracketMatch {
  id: string;
  roundIndex: number;
  matchIndex: number;
  label: string;
  scheduledAt: string;
  roomId: string;
  teamAId: string;
  teamBId: string;
  winnerTeamId: string;
  scoreA: number;
  scoreB: number;
  killsA: number;
  killsB: number;
  status: 'pending' | 'live' | 'completed';
}

export interface TournamentLeaderboardRow {
  rank: number;
  teamId: string;
  name: string;
  captainName: string;
  membersCount: number;
  wins: number;
  losses: number;
  kills: number;
  points: number;
  matchesPlayed: number;
  eliminated: boolean;
}

export interface TournamentDetail extends TournamentSummary {
  teams: TournamentTeam[];
  brackets: TournamentBracketMatch[][];
  results: Array<{
    matchId: string;
    roundIndex: number;
    label: string;
    teamAName: string;
    teamBName: string;
    winnerTeamId: string;
    winnerTeamName: string;
    scoreA: number;
    scoreB: number;
    completedAt: number;
  }>;
  leaderboard: TournamentLeaderboardRow[];
}

export interface AdminRoomInfo extends CustomRoomSummary {
  players: Array<{
    id: string;
    playerId?: string;
    name: string;
    team: number;
    hp: number;
    kills: number;
    alive: boolean;
    isHost: boolean;
  }>;
}

export interface OnlinePlayerInfo {
  id: string;
  playerId?: string;
  name: string;
  team: number;
  rank?: string;
  rp?: number;
  characterId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  stance: Stance;
  moveSpeed: number;
  forwardRatio: number;
  strafeRatio: number;
  isAiming: boolean;
  isDropping: boolean;
  hasParachute: boolean;
  unarmed: boolean;
  weaponId: WeaponId;
  inVehicle: boolean;
  hp: number;
  armor: number;
  alive: boolean;
  knocked: boolean;
  kills: number;
  disconnected: boolean;
  isHost: boolean;
  ready?: boolean;
}

export interface ZoneSyncPayload {
  phaseIndex: number;
  state: 'waiting' | 'shrinking';
  timer: number;
  cx: number;
  cz: number;
  radius: number;
  nextCx: number;
  nextCz: number;
  nextRadius: number;
}

export interface MatchStartedPayload {
  roomId: string;
  matchId?: string;
  mode: TeamMode;
  mapId?: MapId;
  matchType?: MatchType;
  seed: number;
  humanCount: number;
  botCount: number;
  zone: ZoneSyncPayload;
}

export interface RemoteShotPayload {
  attackerId: string;
  weaponId: WeaponId;
  suppressed: boolean;
  endX: number;
  endY: number;
  endZ: number;
}

export interface HitConfirmedPayload {
  attackerId: string;
  attackerName: string;
  targetId: string;
  targetName: string;
  weaponId: WeaponId;
  damage: number;
  hp: number;
  armor: number;
  alive: boolean;
  knocked: boolean;
  eliminated: boolean;
  headshot: boolean;
}

export interface LeaderboardRow {
  position: number;
  playerId: string;
  name: string;
  region: string;
  rank: string;
  rankColor: string;
  points: number;
  wins: number;
  kills: number;
  matches: number;
}

export interface SeasonData {
  id: string;
  number: number;
  name: string;
  startedAt: number;
  endsAt: number;
  rewards: Record<string, { bp: number; xp: number; badge: string }>;
}

export interface SeasonInfoPayload {
  season: SeasonData;
  history: Array<SeasonData & { standings?: Array<{ playerId: string; name: string; finalRp: number; rank: string; wins: number }> }>;
  claimedRewards: string[];
}

export interface MatchResultPayload {
  matchId: string;
  matchType: MatchType;
  placement: number;
  total: number;
  kills: number;
  damage: number;
  survivedSec: number;
  rpDelta: number;
  newRp: number;
  oldRank: string;
  newRank: string;
  promoted: boolean;
  demoted: boolean;
  xpEarned: number;
  bpEarned: number;
  profile?: Record<string, unknown>;
}

export interface ActiveSessionInfo {
  sessionId: string;
  accountId?: string;
  playerId?: string;
  playerName?: string;
  label: string;
  ip: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  isCurrent?: boolean;
}

export interface SecurityLogEntry {
  id: string;
  ts: number;
  category: string;
  severity: string;
  code: string;
  playerId: string;
  playerName: string;
  ip: string;
  details: string;
}

export interface AppealEntry {
  id: string;
  ts: number;
  playerId: string;
  playerName: string;
  currentStatus: string;
  reason: string;
  message: string;
  status: string;
  reviewedBy: string;
  resolution: string;
}

export interface BackupMetaInfo {
  id: string;
  createdAt: number;
  bytes: number;
  sha256: string;
  accountsCount: number;
  incidentsCount: number;
  securityLogsCount: number;
}

export interface AdminOverviewPayload {
  reports: Array<{ id: string; ts: number; targetId: string; targetName: string; reporterName: string; reason: string; notes: string; status: string }>;
  incidents: Array<{ id: string; ts: number; matchId: string; playerId: string; playerName: string; code: string; points: number; details: string }>;
  flaggedAccounts: Array<{ playerId: string; name: string; rank: string; rp: number; status: string; suspicionScore: number; banReason?: string }>;
  activeSessions?: ActiveSessionInfo[];
  securityLogs?: SecurityLogEntry[];
  loginFailures?: SecurityLogEntry[];
  validationFailures?: SecurityLogEntry[];
  appeals?: AppealEntry[];
  backups?: BackupMetaInfo[];
  liveEvents?: LiveEventConfig[];
  rooms?: AdminRoomInfo[];
  tournaments?: TournamentSummary[];
  season: SeasonData;
}

export interface NetCallbacks {
  onUpdate?: () => void;
  onMatchStarted?: (p: MatchStartedPayload) => void;
  onMatchForceEnded?: (roomId: string, reason: string) => void;
  onWorldSnapshot?: (players: OnlinePlayerInfo[], zone: ZoneSyncPayload) => void;
  onSpectateJoined?: (info: { spectatorId: string; roomId: string; state: 'lobby' | 'playing' | 'ended'; mode: TeamMode; mapId: MapId; spectatorCount: number }) => void;
  onSpectatorSnapshot?: (snap: SpectatorSnapshotPayload) => void;
  onSpectateLeft?: () => void;
  onRemoteShot?: (p: RemoteShotPayload) => void;
  onHitConfirmed?: (p: HitConfirmedPayload) => void;
  onLootTaken?: (lootId: string, byId: string) => void;
  onPlayerRevived?: (reviverName: string, targetId: string, targetName: string, hp: number) => void;
  onAirdropDrop?: (x: number, z: number) => void;
  onWorldEventStarted?: (ev: ActiveWorldEvent) => void;
  onWorldEventUpdated?: (ev: ActiveWorldEvent, claimedByName: string) => void;
  onWorldEventEnded?: (instanceId: string, title: string, state: 'claimed' | 'expired') => void;
  onWorldEventSync?: (events: ActiveWorldEvent[]) => void;
  onSquadPing?: (from: string, x: number, z: number, label: string) => void;
  onEnvDestroyed?: (id: string, byId: string) => void;
  onProfileSync?: (profile: Record<string, unknown>) => void;
  onMatchResult?: (res: MatchResultPayload) => void;
  onPositionCorrection?: (x: number, y: number, z: number) => void;
  onAntiCheatWarning?: (severity: string, message: string) => void;
  onToast?: (msg: string) => void;
}

function getOrCreateToken(): string {
  try {
    const key = 'apex_zone_net_token';
    let t = sessionStorage.getItem(key);
    if (!t || t.length < 8) {
      t = 'tok_' + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now());
      sessionStorage.setItem(key, t);
    }
    return t;
  } catch {
    return 'tok_' + Math.random().toString(36).slice(2) + Date.now();
  }
}

export class NetClient {
  private ws: WebSocket | null = null;
  public connected = false;
  public inOnlineMatch = false;
  public pingMs = 0;
  public roomId = '';
  public matchId = '';
  public roomMode: TeamMode = 'squad';
  public mapId: MapId = 'green_island';
  public matchType: MatchType = 'casual';
  public roomState: 'lobby' | 'playing' | 'ended' = 'lobby';
  public hostId = '';
  public maxPlayers = 20;
  public playerId = '';
  public token = getOrCreateToken();
  public players: OnlinePlayerInfo[] = [];
  public statusText = 'OFFLINE (Run cd server && npm start)';
  public lastError: string | null = null;

  public leaderboardScope: LeaderboardScope = 'global';
  public leaderboardRegion: RegionCode = 'NA';
  public leaderboardRows: LeaderboardRow[] = [];
  public seasonInfo: SeasonInfoPayload | null = null;
  public adminAuthenticated = false;
  public adminOverview: AdminOverviewPayload | null = null;
  // Opaque revocable session token ONLY (never passwords or secrets!)
  public sessionToken = (() => { try { return sessionStorage.getItem('apex_session_token') || ''; } catch { return ''; } })();
  public isAuthenticated = false;
  public accountEmail = '';
  public emailVerified = false;
  public totpEnabled = false;
  public accountStatus = 'active';
  public accountBanReason = '';
  public securityNotice = '';
  public activeSessions: ActiveSessionInfo[] = [];
  public pending2FASecret = '';
  public pending2FAUri = '';
  public lastBackupCodes: string[] = [];
  public resetTokenPreview = '';
  public verifyTokenPreview = '';
  public requires2FA = false;
  public liveEvents: LiveEventConfig[] = [];
  public eventPoints = 0;
  public eventBadges: string[] = [];
  public completedEventHistory: EventCompletedRecord[] = [];
  public customRooms: CustomRoomSummary[] = [];
  public tournaments: TournamentSummary[] = [];
  public activeTournament: TournamentDetail | null = null;
  public isSpectatingOnline = false;
  public spectatorCount = 0;
  public readyCount = 0;
  public countdownSec = 0;
  public spectatorFullAccess = false;
  public spectatorSnapshot: SpectatorSnapshotPayload | null = null;

  private pingTimer = 0;
  private reconnectTimer = 0;
  private reconnectAttempt = 0;
  private manualDisconnect = false;
  private lastUrl = 'ws://localhost:8081';
  private lastName = 'PLAYER';
  private lastCharId = 'max';
  private lastRegion: RegionCode = 'NA';
  private lastPlayerId = '';
  private callbacks: NetCallbacks = {};

  public setCallbacks(cbs: NetCallbacks): void {
    this.callbacks = cbs;
  }

  public isHost(): boolean {
    return this.connected && this.playerId !== '' && this.playerId === this.hostId;
  }

  public getLocalPlayer(): OnlinePlayerInfo | undefined {
    return this.players.find((p) => p.id === this.playerId);
  }

  public connectAction(
    url: string,
    action: 'create_room' | 'join_room' | 'quick_match',
    roomId: string,
    mode: TeamMode,
    name: string,
    characterId: string,
    matchType: MatchType = 'casual',
    region: RegionCode = 'NA',
    preferredPlayerId = '',
    mapId: MapId = 'green_island',
    extra?: { password?: string; customConfig?: Partial<CustomMatchConfig> }
  ): void {
    this.manualDisconnect = false;
    this.lastUrl = url.trim() || 'ws://localhost:8081';
    this.lastName = name;
    this.lastCharId = characterId;
    this.roomMode = mode;
    this.mapId = mapId;
    this.matchType = matchType;
    this.lastRegion = region;
    this.lastPlayerId = preferredPlayerId;
    this.lastError = null;

    const payload = {
      type: action, roomId, mode, mapId, matchType, region, name, characterId,
      playerId: preferredPlayerId, token: this.token,
      password: extra?.password || '',
      customConfig: extra?.customConfig,
    };

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return;
    }

    this.closeSocketOnly();
    this.statusText = 'CONNECTING...';
    this.callbacks.onUpdate?.();

    try {
      const ws = new WebSocket(this.lastUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.reconnectAttempt = 0;
        this.statusText = 'CONNECTED — ENTERING ROOM...';
        ws.send(JSON.stringify(payload));
        this.pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
          }
        }, 2500);
        this.callbacks.onUpdate?.();
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try { msg = JSON.parse(String(ev.data)); } catch { return; }
        const type = msg.type;

        if (type === 'pong') {
          this.pingMs = Math.round(performance.now() - Number(msg.ts || 0));
          this.callbacks.onUpdate?.();
        } else if (type === 'error') {
          this.lastError = String(msg.message || 'Server error');
          this.statusText = this.lastError;
          this.callbacks.onToast?.(this.lastError);
          this.callbacks.onUpdate?.();
        } else if (type === 'welcome') {
          this.playerId = String(msg.playerId || '');
          this.roomId = String(msg.roomId || roomId);
          this.matchType = (msg.matchType as MatchType) || this.matchType;
          this.roomState = (msg.state as 'lobby' | 'playing' | 'ended') || 'lobby';
          this.statusText = msg.reconnected
            ? `RECONNECTED — ROOM ${this.roomId}`
            : `CONNECTED — ${this.matchType.toUpperCase()} ROOM ${this.roomId}`;
          if (msg.profile) this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
          if (msg.reconnected && msg.state === 'playing') this.inOnlineMatch = true;
          this.callbacks.onUpdate?.();
        } else if (type === 'profile_sync') {
          if (msg.profile) this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
          this.callbacks.onUpdate?.();
        } else if (type === 'leaderboard_data') {
          this.leaderboardScope = (msg.scope as LeaderboardScope) || 'global';
          this.leaderboardRegion = (msg.region as RegionCode) || this.leaderboardRegion;
          this.leaderboardRows = Array.isArray(msg.rows) ? (msg.rows as LeaderboardRow[]) : [];
          this.callbacks.onUpdate?.();
        } else if (type === 'season_info') {
          this.seasonInfo = {
            season: msg.season as SeasonData,
            history: Array.isArray(msg.history) ? (msg.history as SeasonInfoPayload['history']) : [],
            claimedRewards: Array.isArray(msg.claimedRewards) ? (msg.claimedRewards as string[]) : [],
          };
          this.callbacks.onUpdate?.();
        } else if (type === 'season_reward_claimed') {
          if (msg.profile) this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
          this.callbacks.onToast?.(`CLAIMED SEASON REWARD (${String(msg.claimKey || '')})`);
          this.callbacks.onUpdate?.();
        } else if (type === 'daily_reward_claimed') {
          if (msg.profile) this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
          this.callbacks.onToast?.(`DAILY LOGIN DAY ${String((msg.reward as { day?: number })?.day || '')} CLAIMED!`);
          this.callbacks.onUpdate?.();
        } else if (type === 'mission_reward_claimed') {
          if (msg.profile) this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
          this.callbacks.onToast?.(`MISSION REWARD CLAIMED!`);
          this.callbacks.onUpdate?.();
        } else if (type === 'match_result') {
          if (msg.profile) this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
          this.callbacks.onMatchResult?.(msg as unknown as MatchResultPayload);
          this.callbacks.onUpdate?.();
        } else if (type === 'position_correction') {
          this.callbacks.onPositionCorrection?.(Number(msg.x || 0), Number(msg.y || 0), Number(msg.z || 0));
        } else if (type === 'anticheat_warning') {
          this.callbacks.onAntiCheatWarning?.(String(msg.severity || 'flagged'), String(msg.message || 'Fair-play warning'));
        } else if (type === 'report_submitted') {
          this.callbacks.onToast?.(`REPORT SUBMITTED FOR ${String(msg.targetName || 'PLAYER')}`);
        } else if (type === 'admin_auth_result') {
          this.adminAuthenticated = !!msg.ok;
          this.callbacks.onToast?.(msg.ok ? 'ADMIN ACCESS GRANTED' : String(msg.error || 'INVALID ADMIN KEY'));
          this.callbacks.onUpdate?.();
        } else if (type === 'admin_overview') {
          this.adminOverview = msg as unknown as AdminOverviewPayload;
          this.callbacks.onUpdate?.();
        } else if (type === 'admin_action_ok') {
          this.callbacks.onToast?.(String(msg.message || 'Action applied'));
          this.send({ type: 'admin_get_overview' });
        } else if (this.handleSecurityMessage(msg)) {
          /* handled */
        } else if (type === 'room_state') {
          this.roomId = String(msg.roomId || this.roomId);
          this.matchId = String(msg.matchId || this.matchId);
          this.roomMode = (msg.mode as TeamMode) || this.roomMode;
          this.mapId = (msg.mapId as MapId) || this.mapId;
          this.matchType = (msg.matchType as MatchType) || this.matchType;
          this.roomState = (msg.state as 'lobby' | 'playing' | 'ended') || 'lobby';
          this.hostId = String(msg.hostId || '');
          this.maxPlayers = Number(msg.maxPlayers || 20);
          this.spectatorCount = Number(msg.spectatorCount || 0);
          this.readyCount = Number(msg.readyCount || 0);
          this.countdownSec = Number(msg.countdownSec || 0);
          this.players = Array.isArray(msg.players) ? (msg.players as OnlinePlayerInfo[]) : [];
          this.statusText = `${this.matchType.toUpperCase()} ${this.roomId} • ${this.players.length}/${this.maxPlayers} PLAYERS`;
          this.callbacks.onUpdate?.();
        } else if (type === 'custom_rooms_list') {
          this.customRooms = Array.isArray(msg.rooms) ? (msg.rooms as CustomRoomSummary[]) : [];
          this.callbacks.onUpdate?.();
        } else if (type === 'tournaments_list') {
          this.tournaments = Array.isArray(msg.tournaments) ? (msg.tournaments as TournamentSummary[]) : [];
          this.callbacks.onUpdate?.();
        } else if (type === 'tournament_detail') {
          this.activeTournament = (msg.tournament as TournamentDetail) || null;
          this.callbacks.onUpdate?.();
        } else if (type === 'spectate_joined') {
          this.isSpectatingOnline = true;
          this.roomId = String(msg.roomId || '');
          this.roomState = (msg.state as 'lobby' | 'playing' | 'ended') || 'playing';
          this.roomMode = (msg.mode as TeamMode) || this.roomMode;
          this.mapId = (msg.mapId as MapId) || this.mapId;
          this.spectatorCount = Number(msg.spectatorCount || 1);
          this.callbacks.onSpectateJoined?.({
            spectatorId: String(msg.spectatorId || ''),
            roomId: this.roomId,
            state: this.roomState,
            mode: this.roomMode,
            mapId: this.mapId,
            spectatorCount: this.spectatorCount,
          });
          this.callbacks.onUpdate?.();
        } else if (type === 'spectator_snapshot') {
          const snap = msg as unknown as SpectatorSnapshotPayload;
          this.spectatorSnapshot = snap;
          this.spectatorCount = snap.spectatorCount;
          this.spectatorFullAccess = snap.fullAccess;
          this.players = snap.players || this.players;
          this.callbacks.onSpectatorSnapshot?.(snap);
        } else if (type === 'spectate_left') {
          this.isSpectatingOnline = false;
          this.spectatorSnapshot = null;
          this.callbacks.onSpectateLeft?.();
          this.callbacks.onUpdate?.();
        } else if (type === 'match_force_ended') {
          this.callbacks.onMatchForceEnded?.(String(msg.roomId || ''), String(msg.reason || 'Match ended.'));
          this.callbacks.onUpdate?.();
        } else if (type === 'match_started') {
          this.inOnlineMatch = true;
          this.roomState = 'playing';
          this.matchId = String(msg.matchId || this.matchId);
          this.mapId = (msg.mapId as MapId) || this.mapId;
          this.matchType = (msg.matchType as MatchType) || this.matchType;
          this.callbacks.onMatchStarted?.(msg as unknown as MatchStartedPayload);
          this.callbacks.onUpdate?.();
        } else if (type === 'world_snapshot') {
          this.players = (msg.players as OnlinePlayerInfo[]) || this.players;
          this.callbacks.onWorldSnapshot?.(this.players, msg.zone as ZoneSyncPayload);
        } else if (type === 'remote_shot') {
          this.callbacks.onRemoteShot?.(msg as unknown as RemoteShotPayload);
        } else if (type === 'hit_confirmed') {
          this.callbacks.onHitConfirmed?.(msg as unknown as HitConfirmedPayload);
        } else if (type === 'loot_taken') {
          this.callbacks.onLootTaken?.(String(msg.lootId || ''), String(msg.byId || ''));
        } else if (type === 'player_revived') {
          this.callbacks.onPlayerRevived?.(
            String(msg.reviverName || ''),
            String(msg.targetId || ''),
            String(msg.targetName || ''),
            Number(msg.hp || 40)
          );
        } else if (type === 'airdrop_drop') {
          this.callbacks.onAirdropDrop?.(Number(msg.x || 0), Number(msg.z || 0));
        } else if (type === 'squad_ping') {
          this.callbacks.onSquadPing?.(String(msg.from || 'TEAM'), Number(msg.x || 0), Number(msg.z || 0), String(msg.label || 'PING'));
        } else if (type === 'env_destroyed') {
          this.callbacks.onEnvDestroyed?.(String(msg.id || ''), String(msg.byId || ''));
        }
      };

      ws.onerror = () => {
        this.connected = false;
        this.statusText = 'SERVER OFFLINE (Run cd server && npm start)';
        this.callbacks.onUpdate?.();
      };

      ws.onclose = () => {
        this.connected = false;
        if (this.pingTimer) { window.clearInterval(this.pingTimer); this.pingTimer = 0; }
        if (!this.manualDisconnect && this.inOnlineMatch && this.reconnectAttempt < 5) {
          this.reconnectAttempt++;
          const delay = Math.min(6000, 1200 * this.reconnectAttempt);
          this.statusText = `RECONNECTING (${this.reconnectAttempt}/5)...`;
          this.callbacks.onUpdate?.();
          this.reconnectTimer = window.setTimeout(() => {
            this.connectAction(this.lastUrl, 'join_room', this.roomId, this.roomMode, this.lastName, this.lastCharId, this.matchType, this.lastRegion, this.lastPlayerId);
          }, delay);
        } else if (!this.statusText.includes('OFFLINE')) {
          this.statusText = 'DISCONNECTED';
          this.callbacks.onUpdate?.();
        }
      };
    } catch {
      this.connected = false;
      this.statusText = 'SERVER OFFLINE';
      this.callbacks.onUpdate?.();
    }
  }

  public requestLeaderboard(scope: LeaderboardScope, region: RegionCode): void {
    this.leaderboardScope = scope;
    this.leaderboardRegion = region;
    if (this.connected) {
      this.send({ type: 'get_leaderboard', scope, region });
    } else {
      // Fallback read-only HTTP query against running server if available
      fetch(`http://localhost:8081/api/leaderboard?scope=${encodeURIComponent(scope)}&region=${encodeURIComponent(region)}`)
        .then((r) => r.json())
        .then((d) => {
          if (Array.isArray(d.rows)) {
            this.leaderboardRows = d.rows;
            this.callbacks.onUpdate?.();
          }
        })
        .catch(() => { /* server offline */ });
    }
  }

  public requestSeasonInfo(): void {
    if (this.connected) {
      this.send({ type: 'get_season_info' });
    } else {
      fetch('http://localhost:8081/api/season')
        .then((r) => r.json())
        .then((d) => {
          if (d.season) {
            this.seasonInfo = { season: d.season, history: d.history || [], claimedRewards: [] };
            this.callbacks.onUpdate?.();
          }
        })
        .catch(() => { /* server offline */ });
    }
  }

  public claimSeasonReward(seasonId: string, tierId: string): void {
    this.send({ type: 'claim_season_reward', seasonId, tierId });
  }

  public claimDailyReward(): void {
    this.send({ type: 'claim_daily_reward' });
  }

  public claimMissionReward(missionId: string): void {
    this.send({ type: 'claim_mission_reward', missionId });
  }

  public equipCosmetic(cosmeticId: string): void {
    this.send({ type: 'equip_cosmetic', cosmeticId });
  }

  public setRegion(region: RegionCode): void {
    this.lastRegion = region;
    this.send({ type: 'set_region', region });
  }

  public addFriend(playerId: string): void {
    this.send({ type: 'add_friend', playerId });
  }

  public reportPlayer(targetId: string, targetName: string, reason: string, notes: string): void {
    this.send({
      type: 'report_player',
      token: this.token,
      reporterName: this.lastName,
      matchId: this.matchId,
      targetId,
      targetName,
      reason,
      notes,
    });
  }

  public adminLogin(key: string): void {
    this.send({ type: 'admin_auth', key });
  }

  public adminRefresh(): void {
    this.send({ type: 'admin_get_overview' });
  }

  public adminReviewReport(reportId: string, status: 'reviewed' | 'dismissed' | 'actioned', resolution = ''): void {
    this.send({ type: 'admin_review_report', reportId, status, resolution });
  }

  public adminReviewAccount(playerId: string, action: 'clear' | 'suspend' | 'ban', reason = ''): void {
    this.send({ type: 'admin_review_account', playerId, action, reason });
  }

  public adminResetSeason(seasonName: string): void {
    this.send({ type: 'admin_reset_season', seasonName });
  }

  public adminStartRoom(roomId: string): void {
    this.send({ type: 'admin_start_room', roomId });
  }

  public adminEndRoom(roomId: string, reason = 'Ended by admin'): void {
    this.send({ type: 'admin_end_room', roomId, reason });
  }

  public adminKickPlayer(roomId: string, playerId: string): void {
    this.send({ type: 'admin_kick_player', roomId, playerId });
  }

  public adminMoveTeam(roomId: string, playerId: string, team: number): void {
    this.send({ type: 'admin_move_team', roomId, playerId, team });
  }

  public ensureConnected(url: string, name: string, region: RegionCode, playerId: string, onReady?: () => void): void {
    this.lastUrl = url.trim() || this.lastUrl || 'ws://localhost:8081';
    this.lastName = name;
    this.lastRegion = region;
    this.lastPlayerId = playerId;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      onReady?.();
      return;
    }
    this.manualDisconnect = false;
    this.closeSocketOnly();
    this.statusText = 'CONNECTING...';
    this.callbacks.onUpdate?.();
    try {
      const ws = new WebSocket(this.lastUrl);
      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        this.statusText = 'CONNECTED';
        ws.send(JSON.stringify({ type: 'auth_profile', token: this.token, sessionToken: this.sessionToken, name, region, playerId }));
        this.pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
          }
        }, 2500);
        onReady?.();
        this.callbacks.onUpdate?.();
      };
      // Reuse existing message listener logic by routing through a compact handler via connectAction?
      // Better: expose a shared _attachSocketHandlers helper!
      this._attachHandlers(ws);
    } catch {
      this.connected = false;
      this.statusText = 'SERVER OFFLINE';
      this.callbacks.onUpdate?.();
    }
  }

  public listCustomRooms(url?: string): void {
    if (this.connected && this.ws?.readyState === WebSocket.OPEN) {
      this.send({ type: 'list_custom_rooms' });
    } else {
      const httpBase = (url || this.lastUrl || 'ws://localhost:8081').replace(/^ws/, 'http');
      fetch(`${httpBase}/api/rooms`)
        .then((r) => r.json())
        .then((d) => {
          if (Array.isArray(d.rooms)) {
            this.customRooms = d.rooms;
            this.callbacks.onUpdate?.();
          }
        })
        .catch(() => { /* offline */ });
    }
  }

  public spectateRoom(url: string, roomId: string, name: string, password = '', cameraMode: SpectatorCameraMode = 'tpp'): void {
    const sendSpec = () => this.send({ type: 'spectate_room', roomId, name, password, cameraMode });
    if (this.connected && this.ws?.readyState === WebSocket.OPEN) {
      sendSpec();
    } else {
      this.connectSpectateSocket(url, roomId, name, password, cameraMode);
    }
  }

  public setSpectatorTarget(targetId: string, cameraMode: SpectatorCameraMode): void {
    if (!this.isSpectatingOnline) return;
    this.send({ type: 'spectator_target', targetId, cameraMode });
  }

  public leaveSpectate(): void {
    if (this.isSpectatingOnline) {
      this.send({ type: 'leave_spectate' });
    }
    this.isSpectatingOnline = false;
    this.spectatorSnapshot = null;
  }

  public listTournaments(url?: string): void {
    if (this.connected && this.ws?.readyState === WebSocket.OPEN) {
      this.send({ type: 'list_tournaments' });
    } else {
      const httpBase = (url || this.lastUrl || 'ws://localhost:8081').replace(/^ws/, 'http');
      fetch(`${httpBase}/api/tournaments`)
        .then((r) => r.json())
        .then((d) => {
          if (Array.isArray(d.tournaments)) {
            this.tournaments = d.tournaments;
            this.callbacks.onUpdate?.();
          }
        })
        .catch(() => { /* offline */ });
    }
  }

  public getTournament(tournamentId: string): void {
    this.send({ type: 'get_tournament', tournamentId });
  }

  public createTournament(payload: {
    name: string; mapId: MapId; mode: TeamMode; maxTeams: number; teamSize: number;
    rounds: number; scheduledAt: string; rules: Partial<TournamentRules>;
  }): void {
    this.send({ type: 'create_tournament', token: this.token, organizerName: this.lastName, ...payload });
  }

  public registerTournamentTeam(tournamentId: string, teamName: string): void {
    this.send({ type: 'register_tournament_team', token: this.token, captainName: this.lastName, tournamentId, teamName });
  }

  public withdrawTournamentTeam(tournamentId: string, teamId: string): void {
    this.send({ type: 'withdraw_tournament_team', tournamentId, teamId });
  }

  public generateTournamentBracket(tournamentId: string): void {
    this.send({ type: 'generate_tournament_bracket', tournamentId });
  }

  public recordTournamentResult(tournamentId: string, roundIndex: number, matchId: string, winnerTeamId: string, killsA = 0, killsB = 0): void {
    this.send({ type: 'record_tournament_result', tournamentId, roundIndex, matchId, winnerTeamId, killsA, killsB });
  }

  private connectSpectateSocket(url: string, roomId: string, name: string, password: string, cameraMode: SpectatorCameraMode): void {
    this.manualDisconnect = false;
    this.lastUrl = url.trim() || 'ws://localhost:8081';
    this.lastName = name;
    this.closeSocketOnly();
    this.statusText = 'CONNECTING AS OBSERVER...';
    this.callbacks.onUpdate?.();
    try {
      const ws = new WebSocket(this.lastUrl);
      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        ws.send(JSON.stringify({ type: 'auth_profile', token: this.token, name, region: this.lastRegion, playerId: this.lastPlayerId }));
        ws.send(JSON.stringify({ type: 'spectate_room', roomId, name, password, cameraMode }));
        this.pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
          }
        }, 2500);
        this.callbacks.onUpdate?.();
      };
      this._attachHandlers(ws);
    } catch {
      this.connected = false;
      this.statusText = 'SERVER OFFLINE';
      this.callbacks.onUpdate?.();
    }
  }

  private _attachHandlers(ws: WebSocket): void {
    ws.onmessage = (ev) => {
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      const type = msg.type;
      if (type === 'pong') {
        this.pingMs = Math.round(performance.now() - Number(msg.ts || 0));
        this.callbacks.onUpdate?.();
      } else if (type === 'error') {
        this.lastError = String(msg.message || 'Server error');
        this.statusText = this.lastError;
        this.callbacks.onToast?.(this.lastError);
        this.callbacks.onUpdate?.();
      } else if (type === 'profile_sync') {
        if (msg.profile) this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
        this.callbacks.onUpdate?.();
      } else if (type === 'custom_rooms_list') {
        this.customRooms = Array.isArray(msg.rooms) ? (msg.rooms as CustomRoomSummary[]) : [];
        this.callbacks.onUpdate?.();
      } else if (type === 'tournaments_list') {
        this.tournaments = Array.isArray(msg.tournaments) ? (msg.tournaments as TournamentSummary[]) : [];
        this.callbacks.onUpdate?.();
      } else if (type === 'tournament_detail') {
        this.activeTournament = (msg.tournament as TournamentDetail) || null;
        this.callbacks.onUpdate?.();
      } else if (type === 'spectate_joined') {
        this.isSpectatingOnline = true;
        this.roomId = String(msg.roomId || '');
        this.roomState = (msg.state as 'lobby' | 'playing' | 'ended') || 'playing';
        this.roomMode = (msg.mode as TeamMode) || this.roomMode;
        this.mapId = (msg.mapId as MapId) || this.mapId;
        this.spectatorCount = Number(msg.spectatorCount || 1);
        this.callbacks.onSpectateJoined?.({
          spectatorId: String(msg.spectatorId || ''),
          roomId: this.roomId,
          state: this.roomState,
          mode: this.roomMode,
          mapId: this.mapId,
          spectatorCount: this.spectatorCount,
        });
        this.callbacks.onUpdate?.();
      } else if (type === 'spectator_snapshot') {
        const snap = msg as unknown as SpectatorSnapshotPayload;
        this.spectatorSnapshot = snap;
        this.spectatorCount = snap.spectatorCount;
        this.spectatorFullAccess = snap.fullAccess;
        this.players = snap.players || this.players;
        this.callbacks.onSpectatorSnapshot?.(snap);
      } else if (type === 'spectate_left') {
        this.isSpectatingOnline = false;
        this.spectatorSnapshot = null;
        this.callbacks.onSpectateLeft?.();
        this.callbacks.onUpdate?.();
      } else if (type === 'admin_auth_result') {
        this.adminAuthenticated = !!msg.ok;
        this.callbacks.onToast?.(msg.ok ? 'ADMIN ACCESS GRANTED' : String(msg.error || 'INVALID ADMIN KEY'));
        this.callbacks.onUpdate?.();
      } else if (type === 'admin_overview') {
        this.adminOverview = msg as unknown as AdminOverviewPayload;
        this.callbacks.onUpdate?.();
      } else if (type === 'admin_action_ok') {
        this.callbacks.onToast?.(String(msg.message || 'Action applied'));
        this.send({ type: 'admin_get_overview' });
      } else {
        this.handleSecurityMessage(msg);
      }
    };
    ws.onerror = () => {
      this.connected = false;
      this.statusText = 'SERVER OFFLINE (Run cd server && npm start)';
      this.callbacks.onUpdate?.();
    };
    ws.onclose = () => {
      this.connected = false;
      if (this.pingTimer) { window.clearInterval(this.pingTimer); this.pingTimer = 0; }
      this.isSpectatingOnline = false;
      this.callbacks.onUpdate?.();
    };
  }

  public leaveRoom(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'leave_room' }));
    }
    this.inOnlineMatch = false;
    this.players = [];
    this.roomId = '';
    this.disconnect();
  }

  public setTeam(team: number): void {
    this.send({ type: 'set_team', team });
  }

  public setReady(ready: boolean): void {
    this.send({ type: 'set_ready', ready });
  }

  public startMatch(): void {
    this.send({ type: 'start_match' });
  }

  public sendStateUpdate(payload: {
    x: number; y: number; z: number; yaw: number; pitch: number;
    stance: Stance; moveSpeed: number; forwardRatio: number; strafeRatio: number;
    isAiming: boolean; isDropping: boolean; hasParachute: boolean;
    unarmed: boolean; weaponId: WeaponId; inVehicle: boolean;
  }): void {
    if (!this.inOnlineMatch) return;
    this.send({ type: 'state_update', ...payload });
  }

  public sendPickup(
    lootId: string,
    kind: 'weapon' | 'armor' | 'heal' | 'attachment',
    extra?: { weaponId?: WeaponId; level?: number; amount?: number; attachment?: string; x?: number; z?: number }
  ): void {
    if (!this.inOnlineMatch) return;
    this.send({ type: 'pickup_claim', lootId, kind, ...extra });
  }

  public sendReload(weaponId: WeaponId): void {
    if (!this.inOnlineMatch) return;
    this.send({ type: 'reload_claim', weaponId });
  }

  public sendShot(weaponId: WeaponId, suppressed: boolean, endX: number, endY: number, endZ: number): void {
    if (!this.inOnlineMatch) return;
    this.send({ type: 'shot_event', weaponId, suppressed, endX, endY, endZ });
  }

  public sendHitClaim(targetId: string, weaponId: WeaponId, headshot: boolean, limb: boolean): void {
    if (!this.inOnlineMatch) return;
    this.send({ type: 'hit_claim', targetId, weaponId, headshot, limb });
  }

  public sendRevive(targetId: string): void {
    if (!this.inOnlineMatch) return;
    this.send({ type: 'revive_claim', targetId });
  }

  public sendPingMarker(x: number, z: number, label = 'PING'): void {
    if (!this.inOnlineMatch) return;
    this.send({ type: 'ping_marker', x, z, label });
  }

  public sendEnvDestroy(id: string): void {
    if (!this.inOnlineMatch) return;
    this.send({ type: 'env_destroy', id });
  }

  private send(obj: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try { this.ws.send(JSON.stringify(obj)); } catch { /* ignore */ }
    }
  }

  private closeSocketOnly(): void {
    if (this.pingTimer) { window.clearInterval(this.pingTimer); this.pingTimer = 0; }
    if (this.reconnectTimer) { window.clearTimeout(this.reconnectTimer); this.reconnectTimer = 0; }
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }
    this.connected = false;
  }

  private storeSessionToken(token: string): void {
    this.sessionToken = token;
    try {
      if (token) sessionStorage.setItem('apex_session_token', token);
      else sessionStorage.removeItem('apex_session_token');
    } catch { /* ignore */ }
  }

  private applySecurityProfile(p: Record<string, unknown>): void {
    this.accountEmail = String(p.email || this.accountEmail || '');
    this.emailVerified = !!p.emailVerified;
    this.totpEnabled = !!p.totpEnabled;
    this.accountStatus = String(p.status || 'active');
    this.accountBanReason = String(p.banReason || '');
  }

  private handleSecurityMessage(msg: Record<string, unknown>): boolean {
    const type = msg.type;
    if (type === 'auth_result') {
      if (msg.ok) {
        if (msg.action === 'logout' || msg.action === 'logout_all') {
          this.storeSessionToken('');
          this.isAuthenticated = false;
          this.activeSessions = [];
          this.securityNotice = msg.action === 'logout_all'
            ? `Signed out of all devices (${Number(msg.revokedCount || 0)} revoked).`
            : 'Signed out cleanly.';
        } else {
          if (msg.sessionToken) this.storeSessionToken(String(msg.sessionToken));
          this.isAuthenticated = true;
          this.requires2FA = false;
          if (msg.verifyTokenPreview) this.verifyTokenPreview = String(msg.verifyTokenPreview);
          if (msg.profile) {
            this.applySecurityProfile(msg.profile as Record<string, unknown>);
            this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
          }
          this.securityNotice = msg.action === 'register' ? 'Account created & session secured.' : 'Signed in successfully.';
          this.send({ type: 'security_get_sessions' });
        }
        this.callbacks.onToast?.(this.securityNotice);
      } else {
        this.requires2FA = !!msg.requires2FA;
        this.securityNotice = String(msg.error || 'Authentication failed.');
        this.callbacks.onToast?.(this.securityNotice);
      }
      this.callbacks.onUpdate?.();
      return true;
    }
    if (type === 'auth_session_result') {
      if (msg.ok) {
        this.isAuthenticated = true;
        if (msg.profile) {
          this.applySecurityProfile(msg.profile as Record<string, unknown>);
          this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
        }
        this.send({ type: 'security_get_sessions' });
      } else {
        this.storeSessionToken('');
        this.isAuthenticated = false;
        if (msg.expired) this.securityNotice = 'Session expired. Please sign in again.';
      }
      this.callbacks.onUpdate?.();
      return true;
    }
    if (type === 'security_sessions') {
      this.activeSessions = Array.isArray(msg.sessions) ? (msg.sessions as ActiveSessionInfo[]) : [];
      this.callbacks.onUpdate?.();
      return true;
    }
    if (type === 'security_2fa_setup_result') {
      if (msg.ok) {
        this.pending2FASecret = String(msg.secret || '');
        this.pending2FAUri = String(msg.otpauthUri || '');
        this.securityNotice = 'Scan or enter the secret in your authenticator app, then enter the 6-digit code.';
      } else {
        this.securityNotice = String(msg.error || '2FA setup failed.');
      }
      this.callbacks.onUpdate?.();
      return true;
    }
    if (type === 'security_action_result') {
      const action = String(msg.action || '');
      if (msg.ok) {
        if (msg.profile) {
          this.applySecurityProfile(msg.profile as Record<string, unknown>);
          this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
        }
        if (msg.resetTokenPreview) this.resetTokenPreview = String(msg.resetTokenPreview);
        if (msg.verifyTokenPreview) this.verifyTokenPreview = String(msg.verifyTokenPreview);
        if (action === '2fa_enable') {
          this.pending2FASecret = '';
          this.pending2FAUri = '';
          this.lastBackupCodes = Array.isArray(msg.backupCodes) ? (msg.backupCodes as string[]) : [];
          this.securityNotice = 'Two-Factor Authentication enabled! Save your backup codes now.';
        } else if (action === '2fa_disable') {
          this.lastBackupCodes = [];
          this.securityNotice = 'Two-Factor Authentication disabled.';
        } else if (action === 'forgot_password') {
          this.securityNotice = String(msg.message || 'If an account exists, a reset token was generated.');
        } else if (action === 'reset_password') {
          this.resetTokenPreview = '';
          this.securityNotice = 'Password reset complete. All prior sessions revoked.';
        } else if (action === 'verify_email') {
          this.verifyTokenPreview = '';
          this.emailVerified = true;
          this.securityNotice = 'Email address verified!';
        } else if (action === 'submit_appeal') {
          this.securityNotice = 'Appeal submitted for administrator review.';
        } else {
          this.securityNotice = String(msg.message || `${action.replace(/_/g, ' ').toUpperCase()} complete.`);
        }
        this.callbacks.onToast?.(this.securityNotice);
      } else {
        this.securityNotice = String(msg.error || 'Security action failed.');
        this.callbacks.onToast?.(this.securityNotice);
      }
      this.callbacks.onUpdate?.();
      return true;
    }
    if (type === 'live_events_data') {
      this.liveEvents = Array.isArray(msg.events) ? (msg.events as LiveEventConfig[]) : [];
      this.eventPoints = Number(msg.eventPoints || 0);
      this.eventBadges = Array.isArray(msg.eventBadges) ? (msg.eventBadges as string[]) : [];
      this.completedEventHistory = Array.isArray(msg.completedHistory) ? (msg.completedHistory as EventCompletedRecord[]) : [];
      if (Array.isArray(msg.activeRoomEvents)) {
        this.callbacks.onWorldEventSync?.(msg.activeRoomEvents as ActiveWorldEvent[]);
      }
      this.callbacks.onUpdate?.();
      return true;
    }
    if (type === 'world_event_started' && msg.event) {
      this.callbacks.onWorldEventStarted?.(msg.event as ActiveWorldEvent);
      this.callbacks.onUpdate?.();
      return true;
    }
    if (type === 'world_event_updated' && msg.event) {
      this.callbacks.onWorldEventUpdated?.(msg.event as ActiveWorldEvent, String(msg.claimedByName || ''));
      this.callbacks.onUpdate?.();
      return true;
    }
    if (type === 'world_event_ended') {
      this.callbacks.onWorldEventEnded?.(String(msg.instanceId || ''), String(msg.title || ''), (msg.state as 'claimed' | 'expired') || 'expired');
      this.callbacks.onUpdate?.();
      return true;
    }
    if (type === 'world_event_sync' && Array.isArray(msg.events)) {
      this.callbacks.onWorldEventSync?.(msg.events as ActiveWorldEvent[]);
      this.callbacks.onUpdate?.();
      return true;
    }
    if (type === 'event_reward_claimed') {
      if (msg.profile) this.callbacks.onProfileSync?.(msg.profile as Record<string, unknown>);
      const rw = msg.reward as { xp?: number; eventPoints?: number; bp?: number } | undefined;
      this.callbacks.onToast?.(`EVENT REWARD: +${rw?.xp || 0} XP • +${rw?.eventPoints || 0} EP • +${rw?.bp || 0} BP`);
      this.callbacks.onUpdate?.();
      return true;
    }
    return false;
  }

  public requestLiveEvents(): void {
    this.send({ type: 'get_live_events' });
  }
  public sendEventInteract(instanceId: string, action: 'visit_zone' | 'collect_loot' | 'survive_zone' | 'supply_drop'): void {
    if (!this.inOnlineMatch) return;
    this.send({ type: 'event_interact', instanceId, action });
  }
  public adminUpsertEvent(event: Partial<LiveEventConfig>): void {
    this.send({ type: 'admin_upsert_event', event });
  }
  public adminToggleEvent(eventId: string, enabled: boolean): void {
    this.send({ type: 'admin_toggle_event', eventId, enabled });
  }
  public adminDeleteEvent(eventId: string): void {
    this.send({ type: 'admin_delete_event', eventId });
  }
  public adminTriggerEvent(eventId: string, eventType = 'supply_drop', roomId = ''): void {
    this.send({ type: 'admin_trigger_event', eventId, eventType, roomId });
  }

  public authRegister(email: string, password: string, name: string, region: RegionCode): void {
    this.send({ type: 'auth_register', email, password, name, region });
  }
  public authLogin(email: string, password: string, totpCode = '', backupCode = ''): void {
    this.send({ type: 'auth_login', email, password, totpCode, backupCode });
  }
  public authLogout(): void {
    this.send({ type: 'auth_logout' });
  }
  public authLogoutAll(): void {
    this.send({ type: 'auth_logout_all' });
  }
  public authChangePassword(currentPassword: string, newPassword: string): void {
    this.send({ type: 'auth_change_password', currentPassword, newPassword });
  }
  public authForgotPassword(email: string): void {
    this.send({ type: 'auth_forgot_password', email });
  }
  public authResetPassword(token: string, newPassword: string): void {
    this.send({ type: 'auth_reset_password', token, newPassword });
  }
  public authRequestEmailVerify(): void {
    this.send({ type: 'auth_verify_email_request' });
  }
  public authConfirmEmailVerify(token: string): void {
    this.send({ type: 'auth_verify_email', token });
  }
  public securityGetSessions(): void {
    this.send({ type: 'security_get_sessions' });
  }
  public securityRevokeSession(sessionId: string): void {
    this.send({ type: 'security_revoke_session', sessionId });
  }
  public securityRevokeOtherSessions(): void {
    this.send({ type: 'security_revoke_others' });
  }
  public securitySetup2FA(): void {
    this.send({ type: 'security_2fa_setup' });
  }
  public securityEnable2FA(code: string): void {
    this.send({ type: 'security_2fa_enable', code });
  }
  public securityDisable2FA(password: string, code = ''): void {
    this.send({ type: 'security_2fa_disable', password, code });
  }
  public submitAppeal(reason: string, message: string): void {
    this.send({ type: 'submit_appeal', reason, message });
  }
  public adminReviewAppeal(appealId: string, decision: 'approved' | 'denied', resolution = ''): void {
    this.send({ type: 'admin_review_appeal', appealId, decision, resolution });
  }
  public adminRevokeUserSessions(playerId: string): void {
    this.send({ type: 'admin_revoke_sessions', playerId });
  }
  public adminCreateBackup(): void {
    this.send({ type: 'admin_backup' });
  }
  public adminRestoreBackup(backupId: string): void {
    this.send({ type: 'admin_restore', backupId });
  }

  public disconnect(): void {
    this.manualDisconnect = true;
    this.adminAuthenticated = false;
    this.closeSocketOnly();
    this.statusText = 'OFFLINE (Run cd server && npm start)';
  }
}
