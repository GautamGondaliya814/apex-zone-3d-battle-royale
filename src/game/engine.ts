import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  CHARACTER_PRESETS,
  DEFAULT_SETTINGS,
  POIS,
  SCOPE_CONFIG,
  WEAPONS,
  WORLD_HALF,
} from './constants';
import {
  GameSettings,
  GraphicsQuality,
  InteractionPrompt,
  MapMarker,
  MinimapEntity,
  ScopeType,
  TeamMode,
  WeatherMode,
} from './types';
import { TransportAircraft } from './aircraft';
import { MapId, getMapDef } from './maps';
import { FixedTimestepAccumulator } from './physics';
import {
  AdaptivePerfScaler,
  DeviceProfile,
  GpuInfo,
  PerformanceModePreset,
  checkWebGLSupport,
  detectBrowserDevice,
  getPerformanceModePatch,
  probeGpuCapabilities,
  shouldFrameRun,
} from './device';
import {
  ActiveWorldEvent,
  DEFAULT_LOCAL_EVENT_CONFIGS,
  EventCompletedRecord,
  LiveEventConfig,
  WorldEventsManager,
} from './worldEvents';
import { TrainingGroundManager, TrainingStats, TrainingTargetConfig } from './trainingGround';
import {
  ActorTuple,
  ReplayCameraMode,
  ReplayRecord,
  ReplayRecorder,
  ReplayRenderer,
  VehicleTuple,
  stanceToCode,
} from './replaySystem';
import { WeaponId } from './types';
import {
  CustomMatchConfig,
  LeaderboardScope,
  MatchResultPayload,
  MatchType,
  NetClient,
  OnlinePlayerInfo,
  SpectatorCameraMode,
  TournamentRules,
} from './netClient';
import { RemotePlayerManager } from './remotePlayers';
import { PlayerProfile, ProgressionManager, RegionCode, WeaponSkinId } from './progression';
import { preloadMocapAnimations } from './animationLibrary';
import { preloadWeaponAssets } from './weaponLibrary';
import { applyOutdoorHDRI } from './envAssets';
import { AudioManager } from './audio';
import { CollisionWorld } from './collision';
import { buildWorld, WorldBuildResult } from './world';
import { EffectsManager } from './effects';
import { SafeZoneManager } from './safeZone';
import { LootManager } from './loot';
import { VehicleManager } from './vehicles';
import { PlayerController } from './player';
import { CameraController } from './camera';
import { InputManager } from './input';
import { BotManager } from './ai';
import { GrenadeSystem, applySpread, getWeaponDamageWithFalloff, rayHitCharacter } from './weapons';
import { GameStateManager } from './gameState';
import { EffectiveWeaponStats, computeEffectiveWeaponStats } from './attachments';
import { computePenetration, mapCollisionTagToMaterial, vehiclePartDamageMult } from './ballistics';
import { PostProcessingPipeline } from './postProcessing';
import { getRiverCenterX, getRiverHalfWidth, getWalkableGroundHeight, isBridgeDeckAt } from './terrain';

export interface HudSnapshot {
  phase: GameStateManager['phase'];
  health: number;
  armor: number;
  armorLevel: number;
  helmet: number;
  helmetLevel: number;
  stamina: number;
  boost: number;
  alive: number;
  total: number;
  kills: number;
  matchTime: number;
  countdownSec: number;
  inAircraft: boolean;
  planeStartX: number;
  planeStartZ: number;
  planeEndX: number;
  planeEndZ: number;
  planeX: number;
  planeZ: number;
  planeProgress: number;
  descentSpeedMs: number;
  windSpeedMs: number;
  aircraftInsideView: boolean;
  zoneState: 'waiting' | 'shrinking';
  zoneTimer: number;
  zonePhase: number;
  outsideZone: boolean;
  weaponSlots: Array<{ id: string; shortName: string; mag: number; magSize: number; reserve: number; active: boolean; color: string; fireMode: string; scope: string; suppressor: boolean; extMag: boolean } | null>;
  activeWeaponShort: string;
  activeWeaponId: string | null;
  activeAttachments: import('./types').WeaponAttachments | null;
  activeEffectiveStats: EffectiveWeaponStats | null;
  activeWeaponMag: number;
  activeWeaponReserve: number;
  activeFireMode: string;
  activeScope: ScopeType;
  activeSuppressor: boolean;
  activeExtMag: boolean;
  spareScopes: ScopeType[];
  spareSuppressors: number;
  spareExtMags: number;
  ammoPool: Record<string, number>;
  backpackLevel: 1 | 2 | 3;
  backpackUsed: number;
  backpackCap: number;
  grenades: number;
  smokes: number;
  medkits: number;
  firstAids: number;
  bandages: number;
  energyDrinks: number;
  painkillers: number;
  syringes: number;
  boostStage: 'NONE' | 'LOW' | 'MED' | 'FULL';
  lowHealthWarning: boolean;
  reloadProgress: number;
  healProgress: number;
  healLabel: string;
  isAiming: boolean;
  hasScope: boolean;
  scopeZoomLabel: string;
  isScopedSniper: boolean;
  isDropping: boolean;
  hasParachute: boolean;
  altitude: number;
  stance: string;
  perspective: string;
  yaw: number;
  playerX: number;
  playerZ: number;
  inVehicle: boolean;
  vehicleName: string;
  vehicleSpeedKmh: number;
  vehicleHealthPct: number;
  vehicleFuelPct: number;
  vehicleGear: string;
  vehicleEngineOn: boolean;
  vehicleEnginePct: number;
  vehicleFlatTires: number;
  vehicleSeatLabel: string;
  damageFlash: number;
  hitMarkerTimer: number;
  hitMarkerHeadshot: boolean;
  prompt: InteractionPrompt | null;
  toast: string | null;
  killFeed: GameStateManager['killFeed'];
  zoneCenterX: number;
  zoneCenterZ: number;
  zoneRadius: number;
  nextZoneCenterX: number;
  nextZoneCenterZ: number;
  nextZoneRadius: number;
  minimapEntities: MinimapEntity[];
  stats: GameStateManager['stats'];
  mapOpen: boolean;
  inventoryOpen: boolean;
  pointerLocked: boolean;
  settings: GameSettings;
  modelsLoaded: boolean;
  modelsError: string | null;
  netStatus: string;
  netConnected: boolean;
  netInMatch: boolean;
  netRoomId: string;
  netRoomMode: TeamMode;
  netIsHost: boolean;
  netPlayerId: string;
  netMaxPlayers: number;
  netReadyCount: number;
  netCountdownSec: number;
  netPingMs: number;
  netPlayers: NetClient['players'];
  teammates: OnlinePlayerInfo[];
  stunFlash: number;
  damageDirAngle: number;
  damageDirAlpha: number;
  reviveProgress: number;
  reviveTargetName: string;
  spectating: boolean;
  spectateName: string;
  spectateTeam: number;
  spectateHp: number;
  spectateArmor: number;
  spectateKills: number;
  spectateWeapon: string;
  spectateIsBot: boolean;
  spectateTargetIdx: number;
  spectateTargetCount: number;
  spectateCamMode: SpectatorCameraMode;
  spectateHudVisible: boolean;
  spectateObserverSpeed: number;
  spectateTeamsAlive: number;
  spectateTotalKills: number;
  spectateMatchTime: number;
  spectateCount: number;
  spectateFullAccess: boolean;
  spectateKillFeed: Array<{ killer: string; victim: string; weapon: string; headshot: boolean; time: number }>;
  netCustomRooms: NetClient['customRooms'];
  netTournaments: NetClient['tournaments'];
  netActiveTournament: NetClient['activeTournament'];
  netSpectatingOnline: boolean;
  profile: PlayerProfile;
  lobbyMode: TeamMode;
  lobbyMatchType: MatchType;
  netMatchType: MatchType;
  netLeaderboardScope: LeaderboardScope;
  netLeaderboardRegion: RegionCode;
  netLeaderboardRows: NetClient['leaderboardRows'];
  netSeasonInfo: NetClient['seasonInfo'];
  netAdminAuth: boolean;
  netAdminOverview: NetClient['adminOverview'];
  liveEvents: {
    configs: LiveEventConfig[];
    active: ActiveWorldEvent[];
    history: EventCompletedRecord[];
    eventPoints: number;
    eventBadges: string[];
  };
  netSecurity: {
    isAuthenticated: boolean;
    accountEmail: string;
    emailVerified: boolean;
    totpEnabled: boolean;
    accountStatus: string;
    accountBanReason: string;
    securityNotice: string;
    activeSessions: NetClient['activeSessions'];
    pending2FASecret: string;
    pending2FAUri: string;
    lastBackupCodes: string[];
    resetTokenPreview: string;
    verifyTokenPreview: string;
    requires2FA: boolean;
  };
  lastMatchResult: MatchResultPayload | null;
  customMarker: MapMarker | null;
  selectedMapId: MapId;
  hotZone: { name: string; x: number; z: number; radius: number } | null;
  isTraining: boolean;
  isTdm: boolean;
  tdmBlueScore: number;
  tdmRedScore: number;
  tdmTargetScore: number;
  tdmTimeLeft: number;
  trainingMenuOpen: boolean;
  trainingStats: TrainingStats;
  trainingConfig: TrainingTargetConfig;
  loadProgress: number;
  loadStage: string;
  loadingActive: boolean;
  fullscreenActive: boolean;
  device: DeviceProfile;
  touchActive: boolean;
  isPortrait: boolean;
  webglError: string;
  autoRunActive: boolean;
  savedReplays: ReplayRecord[];
  lastReplay: ReplayRecord | null;
  replayActive: boolean;
  replayIsKillCam: boolean;
  replayKillCamBanner: string;
  replayPlaying: boolean;
  replayTime: number;
  replayDuration: number;
  replaySpeed: number;
  replayCamMode: ReplayCameraMode;
  replayActor: string;
  replayActors: string[];
  activeReplay: ReplayRecord | null;
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  gpuGeometries: number;
  gpuTextures: number;
  heapMb: number;
  devPerfOpen: boolean;
  activeChunk: string;
  activeBots: number;
}

export class GameEngine {
  private renderer: THREE.WebGLRenderer;
  private postFx: PostProcessingPipeline;
  private prevCamYaw = 0;
  private prevCamPitch = 0;
  private _camEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private devPerfOpen = false;
  private scene: THREE.Scene;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private muzzleLight: THREE.PointLight;
  private muzzleLightTimer = 0;
  private camera: THREE.PerspectiveCamera;
  private world: WorldBuildResult;
  private collision = new CollisionWorld();
  private effects = new EffectsManager();
  private zone = new SafeZoneManager();
  private loot = new LootManager();
  private vehicles = new VehicleManager();
  private bots = new BotManager();
  private grenades = new GrenadeSystem();
  private aircraft = new TransportAircraft();
  private training = new TrainingGroundManager();
  private trainingMenuOpen = false;
  private trainingGrenadePreview: 'frag' | 'smoke' | 'stun' = 'frag';
  private replayRecorder = new ReplayRecorder();
  private replayRenderer = new ReplayRenderer();
  private lastKillCamKiller = '';
  private lastKillCamWeapon = '';
  private lastKillCamTime = 0;
  private aircraftInsideView = false;
  private matchSeed = 0;
  public net = new NetClient();
  public progression = new ProgressionManager();
  private lobbyMode: TeamMode = 'squad';
  private lobbyMatchType: MatchType = 'casual';
  private lastMatchResult: MatchResultPayload | null = null;
  private remotes = new RemotePlayerManager();
  private netSyncTimer = 0;
  private localKnocked = false;
  private audio = new AudioManager();
  private input: InputManager;
  private player: PlayerController;
  private camCtrl: CameraController;
  private state = new GameStateManager();
  private settings: GameSettings;

  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private fps = 60;
  private frameMs = 16.6;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private mapOpen = false;
  private inventoryOpen = false;
  private countdownTimer = 0;
  private lastCountdownInt = 0;
  private prevOutsideZone = false;
  private previewingCharacter = false;
  private toastMsg: string | null = null;
  private toastTimer = 0;
  private airdropSpawned = false;
  private airdropPos: THREE.Vector3 | null = null;
  private worldEvents = new WorldEventsManager();
  private vehiclePhysicsStep = new FixedTimestepAccumulator(1 / 60, 4);
  private readonly _expOrigin = new THREE.Vector3();
  private readonly _expUp = new THREE.Vector3(0, 1, 0);
  public device: DeviceProfile = detectBrowserDevice();
  public gpuInfo: GpuInfo = { maxTextureSize: 4096, maxRenderbufferSize: 4096, rendererName: 'unknown', tier: 'medium' };
  private adaptiveScaler = new AdaptivePerfScaler(1.0);
  private tabHidden = false;
  private webglError = '';
  private lastLimitedRenderMs = 0;
  private stunFlash = 0;
  private damageDirAngle = 0;
  private damageDirTimer = 0;
  private reviveTargetId: string | null = null;
  private reviveTargetName = '';
  private reviveTimer = 0;
  private readonly REVIVE_DURATION = 5.0;
  private reviveStartPos = new THREE.Vector3();
  private spectating = false;
  private observerOnlineMode = false;
  private spectateIdx = 0;
  private spectateName = '';
  private spectateTeam = 1;
  private spectateHp = 100;
  private spectateArmor = 0;
  private spectateKills = 0;
  private spectateWeapon = '';
  private spectateIsBot = false;
  private spectateTargetId = '';
  private spectateTargetCount = 0;
  private spectateCamMode: SpectatorCameraMode = 'tpp';
  private spectateHudVisible = true;
  private observerPos = new THREE.Vector3(0, 38, 0);
  private observerYaw = 0;
  private observerPitch = -0.35;
  private observerSpeed = 24;
  private spectateTeamsAlive = 0;
  private spectateTotalKills = 0;
  private spectateMatchTime = 0;
  private spectateKillFeed: Array<{ killer: string; victim: string; weapon: string; headshot: boolean; time: number }> = [];
  private modelsLoaded = false;
  private modelsError: string | null = null;
  private loadProgress = 18;
  private loadStage = 'Initializing 3D world...';
  private loadingActive = true;
  private isTraining = false;
  private isTdm = false;
  private tdmBlueScore = 0;
  private tdmRedScore = 0;
  private readonly tdmTargetScore = 15;
  private tdmTimeLeft = 180;
  private customMarker: MapMarker | null = null;
  private hotZone: { name: string; x: number; z: number; radius: number } | null = null;
  private activeWeather: WeatherMode = 'clear';
  private weatherShiftTimer = 45;
  private gunshotBlips: { x: number; z: number; time: number }[] = [];
  private onHudUpdate: (snap: HudSnapshot) => void;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snap: HudSnapshot) => void) {
    this.onHudUpdate = onHudUpdate;
    this.device = detectBrowserDevice();
    this.settings = this.loadSettings();
    const glCheck = checkWebGLSupport();
    if (!glCheck.supported) {
      this.webglError = glCheck.message;
      throw new Error(glCheck.message);
    }

    const effInitQ = this.settings.quality === 'auto' ? this.device.recommendedQuality : this.settings.quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.settings.antialias ?? (effInitQ !== 'low' && effInitQ !== 'very_low'), powerPreference: 'high-performance' });
    this.gpuInfo = probeGpuCapabilities(this.renderer.getContext());
    if (this.settings.quality === 'auto' && this.gpuInfo.tier === 'low') {
      this.device.recommendedQuality = this.device.kind === 'mobile' ? 'very_low' : 'low';
      this.device.recommendedScale = this.device.kind === 'mobile' ? 0.72 : 0.85;
    }
    this.adaptiveScaler.reset(this.device.recommendedScale);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = effInitQ !== 'low' && effInitQ !== 'very_low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8ec0e8);

    // Dynamic muzzle flash light that illuminates nearby walls, ground & character on every shot!
    this.muzzleLight = new THREE.PointLight(0xffb85c, 0, 14, 1.8);
    this.scene.add(this.muzzleLight);

    // Preload realistic full-body human GLBs & motion-captured RPM clips, plus CC BY 4.0 3D weapon GLBs in parallel
    let doneSteps = 0;
    const totalSteps = 2;
    const bumpLoad = (label: string) => {
      doneSteps++;
      this.loadProgress = Math.min(100, Math.round(25 + (doneSteps / totalSteps) * 75));
      this.loadStage = label;
      if (doneSteps >= totalSteps) {
        window.setTimeout(() => {
          this.loadingActive = false;
          this.emitHud();
        }, 280);
      }
      this.emitHud();
    };
    preloadMocapAnimations()
      .then(() => {
        this.modelsLoaded = true;
        this.modelsError = null;
        bumpLoad('Human character animations ready');
      })
      .catch((err) => {
        this.modelsError = err instanceof Error ? err.message : 'Model load failed';
        this.loadStage = `Asset error: ${this.modelsError}`;
        this.loadingActive = false;
        console.error('Failed to preload human assets:', err);
        this.emitHud();
      });
    preloadWeaponAssets()
      .then(() => bumpLoad('3D weapon models & attachments ready'))
      .catch((err) => {
        console.error('Failed to preload weapon GLBs:', err);
        bumpLoad('Weapons fallback active');
      });

    // PBR Image-Based Lighting: instant RoomEnvironment fallback -> swaps seamlessly to real CC0 Poly Haven HDRI sky!
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environment = envTex;
      pmrem.dispose();
    } catch {
      // Fallback if PMREM unavailable
    }
    applyOutdoorHDRI(this.scene, this.renderer);

    this.camera = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.15, 1300);
    this.camCtrl = new CameraController(this.camera, this.collision);

    this.hemi = new THREE.HemisphereLight(0xa8d1f7, 0x524c3a, 0.85);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff4d6, 2.75);
    this.sun.position.set(180, 165, -130);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 420;
    const d = 92; // Tighter frustum gives razor-sharp shadows on nearby houses, cars, trees & player!
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Build open world
    this.world = buildWorld(this.collision);
    this.scene.add(this.world.group);
    this.scene.add(this.effects.group);
    this.scene.add(this.zone.group);
    this.scene.add(this.loot.group);
    this.scene.add(this.worldEvents.group);
    this.scene.add(this.vehicles.group);
    this.scene.add(this.bots.group);
    this.scene.add(this.remotes.group);
    this.scene.add(this.grenades.group);
    this.scene.add(this.aircraft.group);
    this.scene.add(this.training.group);
    this.scene.add(this.replayRenderer.group);

    // Wire real-time online multiplayer callbacks
    this.net.setCallbacks({
      onUpdate: () => this.emitHud(),
      onMatchStarted: (payload) => {
        this.matchSeed = payload.seed || 0;
        if (payload.mapId) {
          this.settings.selectedMapId = payload.mapId;
          this.world.applyMapTheme(payload.mapId, this.scene, this.sun, this.hemi);
        }
        this.startMatch(payload.botCount, true);
        this.showToast(`ONLINE (${getMapDef(payload.mapId).name}): ${payload.humanCount} HUMANS + ${payload.botCount} AI`, 4.0);
      },
      onMatchForceEnded: (_roomId, reason) => {
        this.showToast(reason, 4.5);
        if (this.spectating && this.observerOnlineMode) {
          this.stopSpectate();
        }
      },
      onSpectateJoined: (info) => {
        this.spectating = true;
        this.observerOnlineMode = true;
        this.spectateIdx = 0;
        this.spectateHudVisible = true;
        this.settings.selectedMapId = info.mapId;
        this.world.applyMapTheme(info.mapId, this.scene, this.sun, this.hemi);
        this.observerPos.set(0, 42, 42);
        this.observerYaw = 0;
        this.observerPitch = -0.4;
        this.input.setGameplayActive(true);
        this.showToast(`OBSERVING ROOM ${info.roomId} (${info.spectatorCount} watching)`, 3.0);
        this.emitHud();
      },
      onSpectatorSnapshot: (snap) => {
        this.remotes.syncPlayers(snap.players, '', 0, true);
        this.spectateTeamsAlive = snap.teamsAlive;
        this.spectateTotalKills = snap.totalKills;
        this.spectateMatchTime = snap.matchTimeSec;
        this.spectateKillFeed = snap.killFeed || [];
        if (snap.zone) {
          this.zone.currentCenter.set(snap.zone.cx, snap.zone.cz);
          this.zone.currentRadius = snap.zone.radius;
          this.zone.nextCenter.set(snap.zone.nextCx, snap.zone.nextCz);
          this.zone.nextRadius = snap.zone.nextRadius;
          this.zone.phaseIndex = snap.zone.phaseIndex;
          this.zone.state = snap.zone.state;
          this.zone.timer = snap.zone.timer;
        }
      },
      onSpectateLeft: () => {
        this.observerOnlineMode = false;
        this.spectating = false;
        this.remotes.clear();
        this.input.releaseLock();
        this.input.setGameplayActive(false);
        this.emitHud();
      },
      onWorldSnapshot: (players, zone) => {
        const local = players.find((p) => p.id === this.net.playerId);
        const myTeam = local?.team ?? 1;
        this.remotes.syncPlayers(players, this.net.playerId, myTeam, this.net.roomMode === 'solo');
        if (zone && this.net.inOnlineMatch) {
          this.zone.currentCenter.set(zone.cx, zone.cz);
          this.zone.currentRadius = zone.radius;
          this.zone.nextCenter.set(zone.nextCx, zone.nextCz);
          this.zone.nextRadius = zone.nextRadius;
          this.zone.phaseIndex = zone.phaseIndex;
          this.zone.state = zone.state;
          this.zone.timer = zone.timer;
        }
      },
      onRemoteShot: (s) => {
        const muzzle = this.remotes.triggerShot(s.attackerId);
        if (muzzle) {
          this.effects.spawnTracer(muzzle, new THREE.Vector3(s.endX, s.endY, s.endZ), s.suppressed ? 0x94a3b8 : 0xffd27d);
          this.effects.spawnSmokePuff(muzzle);
          const dist = muzzle.distanceTo(this.player.position);
          const occ = this.collision.raycastWorld(muzzle, new THREE.Vector3().subVectors(this.player.position, muzzle).normalize(), Math.max(0.5, dist - 0.5), true);
          this.audio.playGunshot(s.weaponId, dist, s.suppressed, muzzle, occ.hit && occ.distance < dist - 1.0);
        }
      },
      onHitConfirmed: (h) => {
        if (h.targetId === this.net.playerId) {
          this.player.health = h.hp;
          this.player.damageFlash = 0.8;
          this.localKnocked = h.knocked;
          if (!h.alive) {
            this.player.alive = false;
            this.state.stats.causeOfDeath = `${h.attackerName} (${h.weaponId.toUpperCase()})`;
          }
          if (h.knocked) this.showToast('KNOCKED DOWN — WAIT FOR TEAMMATE REVIVE!', 3.0);
        }
        if (h.eliminated) {
          this.state.pushKill(h.attackerName, h.targetName, h.weaponId.toUpperCase(), h.headshot, this.settings.playerName);
          if (h.attackerId === this.net.playerId && h.targetId !== this.net.playerId) {
            this.state.stats.kills++;
            this.audio.playKillChime();
            this.showToast(`ELIMINATED ${h.targetName}${h.headshot ? ' • HEADSHOT' : ''}`, 2.4);
          }
        }
        this.emitHud();
      },
      onLootTaken: (lootId, byId) => {
        if (byId !== this.net.playerId) {
          const idNum = Number(lootId);
          if (Number.isFinite(idNum)) this.loot.collectById(idNum);
        }
      },
      onPlayerRevived: (reviver, targetId, targetName, hp) => {
        if (targetId === this.net.playerId) {
          this.localKnocked = false;
          this.player.health = hp;
          this.showToast(`REVIVED BY ${reviver}!`, 2.5);
        } else {
          this.showToast(`${reviver} REVIVED ${targetName}`, 2.0);
        }
        this.emitHud();
      },
      onAirdropDrop: (ax, az) => {
        if (!this.airdropSpawned) {
          this.airdropSpawned = true;
          const crate = this.loot.spawnAirdrop(ax, az);
          this.airdropPos = crate.position.clone();
          this.showToast('SUPPLY AIRDROP MARKED ON MAP!', 4.5);
        }
      },
      onWorldEventStarted: (ev) => {
        this.worldEvents.addOrSyncEvent(ev, this.loot, this.vehicles);
        this.showToast(`LIVE EVENT: ${ev.title}!`, 4.8);
        this.audio.playUI();
      },
      onWorldEventUpdated: (ev, claimedByName) => {
        this.worldEvents.addOrSyncEvent(ev, this.loot, this.vehicles);
        if (claimedByName) {
          this.showToast(`${claimedByName} SECURED ${ev.title}!`, 3.5);
        }
      },
      onWorldEventEnded: (instanceId, title, state) => {
        this.worldEvents.endEvent(instanceId, state);
        this.showToast(`EVENT ${state === 'claimed' ? 'COMPLETED' : 'ENDED'}: ${title}`, 3.0);
      },
      onWorldEventSync: (events) => {
        for (const ev of events) {
          this.worldEvents.addOrSyncEvent(ev, this.loot, this.vehicles);
        }
      },
      onSquadPing: (from, px, pz, label) => {
        this.customMarker = { x: px, z: pz, label: `${from}: ${label}`, color: '#38bdf8' };
        this.audio.playUI();
        this.showToast(`${from} PINGED ${label}`, 2.5);
        this.emitHud();
      },
      onEnvDestroyed: (id, byId) => {
        if (byId !== this.net.playerId) {
          this.world.destroyEnvById(id);
        }
      },
      onProfileSync: (srv) => {
        this.progression.applyServerProfile(srv as Parameters<ProgressionManager['applyServerProfile']>[0]);
      },
      onMatchResult: (res) => {
        this.lastMatchResult = res;
        const sign = res.rpDelta >= 0 ? '+' : '';
        const promoTag = res.promoted ? ` • PROMOTED TO ${res.newRank.toUpperCase()}!` : res.demoted ? ` • DEMOTED TO ${res.newRank.toUpperCase()}` : '';
        this.showToast(res.matchType === 'ranked' ? `RANKED: ${sign}${res.rpDelta} RP (${res.newRank})${promoTag}` : 'CASUAL MATCH COMPLETE', 4.5);
      },
      onPositionCorrection: (x, y, z) => {
        this.player.position.set(x, y, z);
        this.player.velocity.set(0, 0, 0);
      },
      onAntiCheatWarning: (severity, msg) => {
        this.showToast(severity === 'suspended' ? `SUSPENDED: ${msg}` : `FAIR PLAY: ${msg}`, 5.0);
      },
      onToast: (msg) => this.showToast(msg, 3.2),
    });

    this.player = new PlayerController(this.settings.selectedCharacterId);
    this.player.perspective = this.settings.cameraMode;
    this.player.position.set(-18, getWalkableGroundHeight(-18, -10), -10);
    this.player.rig.root.position.copy(this.player.position);
    this.player.rig.setWeaponSkin(this.progression.profile.equippedSkin);
    this.camera.position.set(-17.05, this.player.position.y + 1.38, -13.75);
    this.scene.add(this.player.rig.root);

    this.input = new InputManager(canvas);
    this.postFx = new PostProcessingPipeline(this.renderer, this.scene, this.camera, window.innerWidth, window.innerHeight);
    this.applyQuality(this.settings.quality);
    this.applyWeather(this.settings.weather);
    this.world.applyMapTheme(this.settings.selectedMapId ?? 'green_island', this.scene, this.sun, this.hemi);
    this.input.setSettings(
      this.settings.sensitivity,
      this.settings.invertY,
      this.settings.adsSensitivity ?? 0.78,
      this.settings.scopeSensitivity ?? 0.55
    );
    this.input.setKeybinds(this.settings.keybinds);
    this.applyUiScale(this.settings.uiScale ?? 1.0);
    this.audio.setBusSettings({
      master: this.settings.volume,
      muted: !!this.settings.muted,
      footsteps: this.settings.footstepsVolume ?? 0.85,
      weapons: this.settings.weaponsVolume ?? 0.9,
      environment: this.settings.environmentVolume ?? 0.7,
      vehicles: this.settings.vehiclesVolume ?? 0.8,
      music: this.settings.musicVolume ?? 0.45,
      voice: this.settings.voiceVolume ?? 0.8,
    });

    // Spawn world entities for lively live background menu
    this.zone.reset();
    this.world.resetDestruction();
    this.world.applyMapTheme(this.settings.selectedMapId ?? 'green_island', this.scene, this.sun, this.hemi);
    // Dynamic World Event: randomized Hot Zone (high-tier rare loot area!)
    const hzPoi = POIS[Math.floor(Math.random() * POIS.length)];
    this.hotZone = { name: hzPoi.name, x: hzPoi.x, z: hzPoi.z, radius: Math.max(42, hzPoi.radius * 0.65) };
    this.vehicles.spawnAll(this.world.vehicleSpawns);
    this.loot.spawnFromPoints(this.world.lootSpawns);

    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    canvas.addEventListener('click', () => {
      this.audio.unlock();
      if ((this.state.phase === 'playing' || this.state.phase === 'dropping' || this.state.phase === 'aircraft') && !this.mapOpen && !this.inventoryOpen) {
        this.input.requestLock();
      }
    });

    // Kick off first frame cleanly after constructor finishes
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private loadSettings(): GameSettings {
    try {
      const raw = localStorage.getItem('apex_zone_settings');
      if (raw) {
        const parsed = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
        parsed.matchSize = 20; // enforce exact 20-player Battle Royale match
        return parsed;
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_SETTINGS, matchSize: 20 };
  }

  public getSettings(): GameSettings {
    return { ...this.settings };
  }

  public updateSettings(patch: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...patch };
    try {
      localStorage.setItem('apex_zone_settings', JSON.stringify(this.settings));
    } catch {
      // ignore
    }
    if (
      patch.quality ||
      patch.resolutionScale !== undefined ||
      patch.viewDistance !== undefined ||
      patch.textureQuality !== undefined ||
      patch.vegetationDensity !== undefined ||
      patch.effectsQuality !== undefined ||
      patch.reflectionQuality !== undefined ||
      patch.postProcessing !== undefined ||
      patch.motionBlur !== undefined ||
      patch.antialias !== undefined
    ) {
      this.applyQuality(this.settings.quality);
    }
    if (patch.selectedMapId) {
      this.world.applyMapTheme(patch.selectedMapId, this.scene, this.sun, this.hemi);
      this.showToast(`MAP SELECTED: ${getMapDef(patch.selectedMapId).name}`, 1.8);
    }
    if (patch.preferredShoulder) {
      this.camCtrl.setPreferredShoulder(patch.preferredShoulder);
    }
    if (patch.joystickSensitivity !== undefined || patch.gyroEnabled !== undefined || patch.aimMode !== undefined) {
      this.input.setTouchOptions({
        joystickSensitivity: this.settings.joystickSensitivity,
        gyroEnabled: this.settings.gyroEnabled,
        aimMode: this.settings.aimMode,
      });
    }
    if (patch.uiScale !== undefined) {
      this.applyUiScale(patch.uiScale);
    }
    if (patch.weather) this.applyWeather(patch.weather);
    if (
      patch.sensitivity !== undefined ||
      patch.invertY !== undefined ||
      patch.adsSensitivity !== undefined ||
      patch.scopeSensitivity !== undefined
    ) {
      this.input.setSettings(
        this.settings.sensitivity,
        this.settings.invertY,
        this.settings.adsSensitivity ?? 0.78,
        this.settings.scopeSensitivity ?? 0.55
      );
    }
    if (patch.keybinds) {
      this.input.setKeybinds(patch.keybinds);
    }
    if (patch.fullscreen !== undefined) {
      this.toggleFullscreen(patch.fullscreen);
    }
    if (
      patch.volume !== undefined ||
      patch.muted !== undefined ||
      patch.footstepsVolume !== undefined ||
      patch.weaponsVolume !== undefined ||
      patch.environmentVolume !== undefined ||
      patch.vehiclesVolume !== undefined ||
      patch.musicVolume !== undefined ||
      patch.voiceVolume !== undefined
    ) {
      this.audio.setBusSettings({
        master: this.settings.volume,
        muted: !!this.settings.muted,
        footsteps: this.settings.footstepsVolume ?? 0.85,
        weapons: this.settings.weaponsVolume ?? 0.9,
        environment: this.settings.environmentVolume ?? 0.7,
        vehicles: this.settings.vehiclesVolume ?? 0.8,
        music: this.settings.musicVolume ?? 0.45,
        voice: this.settings.voiceVolume ?? 0.8,
      });
    }
    if (patch.cameraMode) this.player.perspective = patch.cameraMode;
    if (patch.selectedCharacterId) {
      this.player.setCharacter(patch.selectedCharacterId, this.scene as unknown as THREE.Group);
    }
    this.emitHud();
  }

  public setCharacterPreview(enabled: boolean): void {
    this.previewingCharacter = enabled;
  }

  public rotateLobbyCharacter(deltaPx: number): void {
    this.camCtrl.rotateMenuBy(deltaPx * 0.0085);
  }

  public toggleFullscreen(enable?: boolean): void {
    const want = enable ?? !document.fullscreenElement;
    if (want && !document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else if (!want && document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  public setCustomMarker(wx: number, wz: number, label = 'LOCATION', color = '#fbbf24'): void {
    this.customMarker = { x: wx, z: wz, label, color };
    if (this.net.inOnlineMatch) this.net.sendPingMarker(wx, wz, label);
    this.audio.playUI();
    this.emitHud();
  }

  public setMap(mapId: MapId): void {
    const def = getMapDef(mapId);
    this.updateSettings({ selectedMapId: mapId, weather: def.defaultWeather });
  }

  public clearCustomMarker(): void {
    this.customMarker = null;
    this.emitHud();
  }

  public startTeamDeathmatch(): void {
    this.audio.unlock();
    this.audio.playUI();
    this.isTraining = false;
    this.isTdm = true;
    this.trainingMenuOpen = false;
    this.spectating = false;
    this.previewingCharacter = false;
    this.tdmBlueScore = 0;
    this.tdmRedScore = 0;
    this.tdmTimeLeft = 180;

    this.effects.clear();
    this.grenades.clear();
    this.remotes.clear();
    this.aircraft.active = false;
    this.aircraft.group.visible = false;
    this.zone.reset();
    this.zone.currentRadius = 9999; // No shrinking blue zone in TDM arena!
    this.zone.nextRadius = 9999;
    this.state.startMatch(8);
    this.state.phase = 'playing';

    // Spawn player at Team Blue base with combat loadout ready
    this.player.alive = true;
    this.player.health = 100;
    this.player.velocity.set(0, 0, 0);
    const spawnY = getWalkableGroundHeight(-28, 12);
    this.player.position.set(-28, spawnY, 12);
    this.player.yaw = -Math.PI * 0.4;
    this.player.isDropping = false;
    this.player.hasParachute = false;
    this.player.rig.root.visible = true;
    this.player.inventory.reset();
    this.player.inventory.pickupWeapon('m416');
    this.player.inventory.pickupWeapon('p92');
    this.player.inventory.addAmmo('5.56mm', 240);
    this.player.inventory.addAmmo('9mm', 90);
    this.player.inventory.equipArmor(2);
    this.player.inventory.equipHelmet(2);
    this.player.rig.setWeapon(this.player.getCurrentWeaponId());
    this.player.rig.setArmorVisibility(true, true);

    // Spawn 4 Red enemies inside Central Arena
    this.bots.spawnBots(4);
    this.bots.bots.forEach((b, i) => {
      const bx = 22 + (i % 2) * 8;
      const bz = -10 - i * 4;
      b.position.set(bx, getWalkableGroundHeight(bx, bz), bz);
      b.onAircraft = false;
      b.isDropping = false;
      b.hasParachute = false;
      b.hasWeapon = true;
      b.weaponId = i % 2 === 0 ? 'akm' : 'ump45';
      b.ammoInMag = 30;
      b.reserveAmmo = 180;
      b.squadId = 2; // Red team
      b.health = 100;
      b.rig?.setWeapon(b.weaponId);
    });

    this.input.requestLock();
    this.showToast('TEAM DEATHMATCH (FIRST TO 15 ELIMS)!', 3.5);
    this.emitHud();
  }

  public startTrainingGround(): void {
    this.isTdm = false;
    this.audio.unlock();
    this.audio.playUI();
    this.isTraining = true;
    this.trainingMenuOpen = false;
    this.previewingCharacter = false;
    this.mapOpen = false;
    this.inventoryOpen = false;
    this.localKnocked = false;
    this.spectating = false;
    this.net.inOnlineMatch = false;
    this.remotes.clear();
    this.effects.clear();
    this.grenades.clear();
    this.zone.reset();
    this.training.setActive(true, this.collision);
    this.vehicles.spawnAll(this.training.vehicleSpawns);
    this.loot.spawnFromPoints(this.world.lootSpawns);
    this.aircraft.active = false;
    this.player.perspective = this.settings.cameraMode;
    this.player.setCharacter(this.settings.selectedCharacterId, this.scene);
    this.player.position.copy(this.training.spawnPoint);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = 0; // Face north straight down the 15M-150M firing lanes!
    this.player.pitch = 0;
    this.player.isDropping = false;
    this.player.hasParachute = false;
    this.player.alive = true;
    this.player.health = 100;
    this.player.rig.root.visible = true;
    this.player.inventory.reset();
    this.player.inventory.pickupWeapon('m416');
    this.player.inventory.pickupWeapon('kar98k');
    this.player.inventory.pickupWeapon('s12k');
    this.player.inventory.addAmmo('5.56mm', 360);
    this.player.inventory.addAmmo('7.62mm', 120);
    this.player.inventory.addAmmo('12g', 64);
    this.player.inventory.addAmmo('9mm', 200);
    this.player.inventory.addAmmo('frag', 6);
    this.player.inventory.addAmmo('smoke', 6);
    this.player.inventory.state.spareScopes.push('reddot', 'holo', '2x', '3x', '4x', '6x', '8x');
    this.player.inventory.state.spareSuppressors = 3;
    this.player.inventory.state.spareExtMags = 3;
    this.player.inventory.state.firstAids = 5;
    this.player.inventory.state.medkits = 3;
    this.player.inventory.state.syringes = 2;
    this.player.rig.setWeapon(this.player.getCurrentWeaponId());
    this.player.rig.setWeaponSkin(this.progression.profile.equippedSkin);
    const activeW = this.player.inventory.getActiveWeapon();
    if (activeW) this.player.rig.setWeaponAttachments(activeW.attachments);
    this.bots.spawnBots(0); // Dedicated targets only — no bot interruption inside range
    this.state.startMatch(1);
    this.state.phase = 'playing';
    this.input.setGameplayActive(true);
    this.input.requestLock();
    this.showToast('TRAINING GROUND — PRESS U FOR TRAINING MENU • G/Q/T GRENADES • E VEHICLES', 4.2);
    this.emitHud();
  }

  public toggleTrainingMenu(): void {
    if (!this.isTraining || this.state.phase !== 'playing') return;
    this.trainingMenuOpen = !this.trainingMenuOpen;
    if (this.trainingMenuOpen) {
      this.mapOpen = false;
      this.inventoryOpen = false;
      this.input.releaseLock();
    } else {
      this.input.requestLock();
    }
    this.audio.playUI();
    this.emitHud();
  }

  public equipTrainingWeapon(weaponId: WeaponId): void {
    if (!this.isTraining) return;
    const def = WEAPONS[weaponId];
    if (!def) return;
    if (def.ammoType === 'frag' || def.ammoType === 'smoke') {
      this.player.inventory.addAmmo(def.ammoType, 4);
      this.trainingGrenadePreview = def.ammoType === 'smoke' ? 'smoke' : 'frag';
      this.showToast(`+4 ${def.shortName} ADDED`, 1.4);
      this.emitHud();
      return;
    }
    this.player.inventory.pickupWeapon(weaponId);
    this.player.inventory.addAmmo(def.ammoType, Math.max(90, def.magSize * 4));
    this.player.rig.setWeapon(this.player.getCurrentWeaponId());
    this.player.rig.setWeaponSkin(this.progression.profile.equippedSkin);
    const act = this.player.inventory.getActiveWeapon();
    if (act) this.player.rig.setWeaponAttachments(act.attachments);
    this.audio.playPickup();
    this.showToast(`EQUIPPED ${def.shortName}`, 1.4);
    this.emitHud();
  }

  public applyTrainingAttachment(kind: 'scope' | 'suppressor' | 'extmag', scopeType?: ScopeType): void {
    if (!this.isTraining) return;
    if (kind === 'scope' && scopeType) {
      this.player.inventory.equipScopeOnActive(scopeType);
    } else if (kind === 'suppressor') {
      this.player.inventory.toggleSuppressorOnActive();
    } else if (kind === 'extmag') {
      this.player.inventory.toggleExtMagOnActive();
    }
    const act = this.player.inventory.getActiveWeapon();
    if (act) this.player.rig.setWeaponAttachments(act.attachments);
    this.audio.playUI();
    this.emitHud();
  }

  public setTrainingTargetConfig(patch: Partial<TrainingTargetConfig>): void {
    this.training.config = { ...this.training.config, ...patch };
    this.emitHud();
  }

  public resetTrainingPractice(): void {
    this.training.resetTargets();
    this.training.resetStats();
    this.player.inventory.addAmmo('5.56mm', 200);
    this.player.inventory.addAmmo('7.62mm', 80);
    this.player.inventory.addAmmo('12g', 40);
    this.player.inventory.addAmmo('9mm', 120);
    this.player.inventory.addAmmo('frag', 4);
    this.player.inventory.addAmmo('smoke', 4);
    this.player.health = 100;
    this.audio.playUI();
    this.showToast('PRACTICE RESET: TARGETS, STATS & AMMO RESTORED', 2.0);
    this.emitHud();
  }

  public setTrainingGrenadePreview(kind: 'frag' | 'smoke' | 'stun'): void {
    this.trainingGrenadePreview = kind;
    this.training.config.showTrajectory = true;
    this.emitHud();
  }

  public logoutOrExit(): void {
    this.net.leaveRoom();
    try {
      sessionStorage.removeItem('apex_zone_net_token');
    } catch { /* ignore */ }
    this.remotes.clear();
    this.isTraining = false;
    this.isTdm = false;
    this.state.phase = 'menu';
    this.showToast('Logged out of online session.', 2.2);
    this.emitHud();
  }

  public setLobbyMode(mode: TeamMode): void {
    this.lobbyMode = mode;
    this.audio.playUI();
    this.emitHud();
  }

  public setLobbyMatchType(matchType: MatchType): void {
    this.lobbyMatchType = matchType;
    this.audio.playUI();
    this.emitHud();
  }

  public setRegion(region: RegionCode): void {
    this.progression.setRegion(region);
    this.net.setRegion(region);
    this.emitHud();
  }

  public requestLeaderboard(scope: LeaderboardScope, region: RegionCode): void {
    this.net.requestLeaderboard(scope, region);
  }

  public requestSeasonInfo(): void {
    this.net.requestSeasonInfo();
  }

  public claimSeasonReward(seasonId: string, tierId: string): void {
    this.net.claimSeasonReward(seasonId, tierId);
  }

  public addFriend(playerId: string): void {
    this.net.addFriend(playerId);
  }

  public reportPlayer(targetId: string, targetName: string, reason: string, notes: string): void {
    if (!this.net.connected) {
      this.showToast('Connect to multiplayer server to submit reports.', 2.5);
      return;
    }
    this.net.reportPlayer(targetId, targetName, reason, notes);
  }

  public adminLogin(key: string): void {
    this.net.ensureConnected(
      'ws://localhost:8081',
      this.settings.playerName,
      this.progression.profile.region,
      this.progression.profile.playerId,
      () => this.net.adminLogin(key)
    );
  }

  public adminRefresh(): void {
    this.net.adminRefresh();
  }

  public adminReviewReport(reportId: string, status: 'reviewed' | 'dismissed' | 'actioned'): void {
    this.net.adminReviewReport(reportId, status);
  }

  public adminReviewAccount(playerId: string, action: 'clear' | 'suspend' | 'ban'): void {
    this.net.adminReviewAccount(playerId, action);
  }

  public adminResetSeason(name: string): void {
    this.net.adminResetSeason(name);
  }

  public adminStartRoom(roomId: string): void {
    this.net.adminStartRoom(roomId);
  }

  public adminEndRoom(roomId: string, reason = 'Ended by admin'): void {
    this.net.adminEndRoom(roomId, reason);
  }

  public adminKickPlayer(roomId: string, playerId: string): void {
    this.net.adminKickPlayer(roomId, playerId);
  }

  public adminMoveTeam(roomId: string, playerId: string, team: number): void {
    this.net.adminMoveTeam(roomId, playerId, team);
  }

  public authRegister(email: string, password: string, name: string, region: RegionCode): void {
    this.net.ensureConnected('ws://localhost:8081', name, region, this.progression.profile.playerId, () => {
      this.net.authRegister(email, password, name, region);
    });
  }
  public authLogin(email: string, password: string, totpCode = '', backupCode = ''): void {
    this.net.ensureConnected('ws://localhost:8081', this.settings.playerName, this.progression.profile.region, this.progression.profile.playerId, () => {
      this.net.authLogin(email, password, totpCode, backupCode);
    });
  }
  public securityEnsureConnected(): void {
    this.net.ensureConnected('ws://localhost:8081', this.settings.playerName, this.progression.profile.region, this.progression.profile.playerId, () => {
      if (this.net.sessionToken && !this.net.isAuthenticated) {
        this.net.securityGetSessions();
      }
    });
  }
  public authLogout(): void { this.net.authLogout(); }
  public authLogoutAll(): void { this.net.authLogoutAll(); }
  public authChangePassword(currentPassword: string, newPassword: string): void { this.net.authChangePassword(currentPassword, newPassword); }
  public authForgotPassword(email: string): void { this.net.authForgotPassword(email); }
  public authResetPassword(token: string, newPassword: string): void { this.net.authResetPassword(token, newPassword); }
  public authRequestEmailVerify(): void { this.net.authRequestEmailVerify(); }
  public authConfirmEmailVerify(token: string): void { this.net.authConfirmEmailVerify(token); }
  public securityGetSessions(): void { this.net.securityGetSessions(); }
  public securityRevokeSession(sessionId: string): void { this.net.securityRevokeSession(sessionId); }
  public securityRevokeOtherSessions(): void { this.net.securityRevokeOtherSessions(); }
  public securitySetup2FA(): void { this.net.securitySetup2FA(); }
  public securityEnable2FA(code: string): void { this.net.securityEnable2FA(code); }
  public securityDisable2FA(password: string, code = ''): void { this.net.securityDisable2FA(password, code); }
  public submitAppeal(reason: string, message: string): void { this.net.submitAppeal(reason, message); }
  public adminReviewAppeal(appealId: string, decision: 'approved' | 'denied', resolution = ''): void { this.net.adminReviewAppeal(appealId, decision, resolution); }
  public adminRevokeUserSessions(playerId: string): void { this.net.adminRevokeUserSessions(playerId); }
  public adminCreateBackup(): void { this.net.adminCreateBackup(); }
  public adminRestoreBackup(backupId: string): void { this.net.adminRestoreBackup(backupId); }
  public requestLiveEvents(): void {
    this.net.ensureConnected('ws://localhost:8081', this.settings.playerName, this.progression.profile.region, this.progression.profile.playerId, () => {
      this.net.requestLiveEvents();
    });
  }
  public adminUpsertEvent(event: Partial<LiveEventConfig>): void { this.net.adminUpsertEvent(event); }
  public adminToggleEvent(eventId: string, enabled: boolean): void { this.net.adminToggleEvent(eventId, enabled); }
  public adminDeleteEvent(eventId: string): void { this.net.adminDeleteEvent(eventId); }
  public adminTriggerEvent(eventId: string, eventType = 'supply_drop'): void { this.net.adminTriggerEvent(eventId, eventType); }

  public refreshCustomRooms(url?: string): void {
    this.net.listCustomRooms(url);
  }

  public createCustomMatch(url: string, roomId: string, cfg: CustomMatchConfig): void {
    this.net.connectAction(
      url,
      'create_room',
      roomId,
      cfg.mode || this.lobbyMode,
      this.settings.playerName,
      this.settings.selectedCharacterId,
      'custom',
      this.progression.profile.region,
      this.progression.profile.playerId,
      cfg.mapId || this.settings.selectedMapId || 'green_island',
      { password: cfg.password, customConfig: cfg }
    );
  }

  public joinCustomMatch(url: string, roomId: string, password = ''): void {
    this.net.connectAction(
      url,
      'join_room',
      roomId,
      this.lobbyMode,
      this.settings.playerName,
      this.settings.selectedCharacterId,
      'custom',
      this.progression.profile.region,
      this.progression.profile.playerId,
      this.settings.selectedMapId || 'green_island',
      { password }
    );
  }

  public spectateOnlineRoom(url: string, roomId: string, password = ''): void {
    this.net.spectateRoom(url, roomId, this.settings.playerName, password, this.spectateCamMode);
  }

  public refreshTournaments(url?: string): void {
    this.net.listTournaments(url);
  }

  public openTournament(id: string, url?: string): void {
    this.net.ensureConnected(
      url || 'ws://localhost:8081',
      this.settings.playerName,
      this.progression.profile.region,
      this.progression.profile.playerId,
      () => this.net.getTournament(id)
    );
  }

  public createTournament(url: string, payload: {
    name: string; mapId: MapId; mode: TeamMode; maxTeams: number; teamSize: number;
    rounds: number; scheduledAt: string; rules: Partial<TournamentRules>;
  }): void {
    this.net.ensureConnected(
      url || 'ws://localhost:8081',
      this.settings.playerName,
      this.progression.profile.region,
      this.progression.profile.playerId,
      () => this.net.createTournament(payload)
    );
  }

  public registerTournamentTeam(url: string, tournamentId: string, teamName: string): void {
    this.net.ensureConnected(
      url || 'ws://localhost:8081',
      this.settings.playerName,
      this.progression.profile.region,
      this.progression.profile.playerId,
      () => this.net.registerTournamentTeam(tournamentId, teamName)
    );
  }

  public withdrawTournamentTeam(tournamentId: string, teamId: string): void {
    this.net.withdrawTournamentTeam(tournamentId, teamId);
  }

  public generateTournamentBracket(tournamentId: string): void {
    this.net.generateTournamentBracket(tournamentId);
  }

  public recordTournamentResult(tournamentId: string, roundIndex: number, matchId: string, winnerTeamId: string, killsA = 0, killsB = 0): void {
    this.net.recordTournamentResult(tournamentId, roundIndex, matchId, winnerTeamId, killsA, killsB);
  }

  public selectWeaponSkin(skinId: WeaponSkinId): void {
    const res = this.progression.equipOrUnlockSkin(skinId);
    if (res.ok) {
      this.player.rig.setWeaponSkin(skinId);
      this.audio.playPickup();
    }
    this.showToast(res.msg, 2.0);
    this.emitHud();
  }

  public claimMission(missionId: string): void {
    if (this.net.connected) {
      this.net.claimMissionReward(missionId);
      return;
    }
    if (this.progression.claimMission(missionId)) {
      this.audio.playKillChime();
      this.showToast('MISSION REWARD CLAIMED!', 2.0);
      this.emitHud();
    }
  }

  public claimDailyLogin(): void {
    if (this.net.connected) {
      this.net.claimDailyReward();
      return;
    }
    const res = this.progression.claimDailyLogin();
    if (res.ok) {
      this.audio.playKillChime();
      this.showToast(res.leveledUp ? `${res.msg} • LEVEL UP!` : res.msg, 3.0);
    } else {
      this.showToast(res.msg, 2.2);
    }
    this.emitHud();
  }

  public equipCosmetic(cosmeticId: string): void {
    if (this.net.connected) {
      this.net.equipCosmetic(cosmeticId);
      return;
    }
    const res = this.progression.equipOrUnlockCosmetic(cosmeticId);
    if (res.ok) this.audio.playPickup();
    this.showToast(res.msg, 2.2);
    this.emitHud();
  }

  public applyPerformanceMode(mode: PerformanceModePreset): void {
    const patch = getPerformanceModePatch(mode);
    this.adaptiveScaler.reset(patch.resolutionScale);
    this.updateSettings(patch);
    this.showToast(`PERFORMANCE MODE: ${mode.toUpperCase()}`, 1.8);
  }

  public resetSettingsToDefault(): void {
    const fresh: GameSettings = {
      ...DEFAULT_SETTINGS,
      quality: 'auto',
      controlMode: 'auto',
      joystickSensitivity: 1.0,
      buttonSize: this.device.recommendedButtonSize,
      buttonOpacity: 0.78,
      autoRun: false,
      aimMode: 'hold',
      gyroEnabled: false,
      fpsLimit: 0,
      fov: 66,
      cameraShake: true,
      headBob: true,
      preferredShoulder: 'right',
    };
    this.updateSettings(fresh);
    this.showToast('SETTINGS RESET TO DEFAULTS', 1.8);
  }

  public isTouchActive(): boolean {
    const cm = this.settings.controlMode ?? 'auto';
    if (cm === 'touch') return true;
    if (cm === 'pc') return false;
    return this.device.hasTouch;
  }

  public setVirtualMove(x: number, y: number): void { this.input.setVirtualMove(x, y); }
  public addVirtualLook(dx: number, dy: number): void { this.input.addVirtualLook(dx, dy); }
  public setVirtualFire(down: boolean): void { this.input.setVirtualFire(down); }
  public setVirtualAim(down: boolean): void {
    this.input.setVirtualAim(down, (this.settings.aimMode ?? 'hold') === 'toggle');
  }
  public setVirtualKey(code: string, down: boolean): void { this.input.setVirtualKey(code, down); }
  public triggerVirtualPress(code: string): void { this.input.triggerVirtualPress(code); }
  public toggleAutoRun(): void {
    this.input.autoRunActive = !this.input.autoRunActive;
    this.emitHud();
  }

  private applyQuality(qInput: GraphicsQuality): void {
    const q = qInput === 'auto' ? this.device.recommendedQuality : qInput;
    const resScale = Math.max(0.55, Math.min(1.5, this.settings.resolutionScale ?? (qInput === 'auto' ? this.device.recommendedScale : 1.0)));
    const userFar = this.settings.viewDistance ? Math.max(420, Math.min(1400, this.settings.viewDistance)) : 0;
    let dpr = 1.0;
    let defaultVeg = 0.6;
    let defaultAniso = 4;
    let defaultRefl: 'low' | 'medium' | 'high' = 'medium';
    let defaultPost = false;
    let bloomStrength = 0.16;

    if (q === 'very_low') {
      dpr = Math.min(window.devicePixelRatio || 1, 0.85) * Math.min(1.0, resScale);
      this.renderer.shadowMap.enabled = false;
      this.camera.far = userFar || 420;
      defaultVeg = 0.18;
      defaultAniso = 1;
      defaultRefl = 'low';
      defaultPost = false;
      bloomStrength = 0;
    } else if (q === 'low') {
      dpr = Math.min(window.devicePixelRatio, 1.0) * resScale;
      this.renderer.shadowMap.enabled = false;
      this.camera.far = userFar || 520;
      defaultVeg = 0.25;
      defaultAniso = 1;
      defaultRefl = 'low';
      defaultPost = false;
      bloomStrength = 0;
    } else if (q === 'medium') {
      dpr = Math.min(window.devicePixelRatio, 1.5) * resScale;
      this.renderer.shadowMap.enabled = true;
      this.sun.shadow.mapSize.set(1024, 1024);
      this.camera.far = userFar || 760;
      defaultVeg = 0.6;
      defaultAniso = 4;
      defaultRefl = 'medium';
      defaultPost = false;
      bloomStrength = 0.14;
    } else if (q === 'high') {
      dpr = Math.min(window.devicePixelRatio, 2.0) * resScale;
      this.renderer.shadowMap.enabled = true;
      this.sun.shadow.mapSize.set(2048, 2048);
      this.camera.far = userFar || 1120;
      defaultVeg = 0.9;
      defaultAniso = 8;
      defaultRefl = 'high';
      defaultPost = true;
      bloomStrength = 0.18;
    } else if (q === 'custom') {
      // Custom preset respects individual user sliders without forcing 4K shadows on weaker hardware
      dpr = Math.min(window.devicePixelRatio || 1, 2.0) * resScale;
      const sq = this.settings.effectsQuality ?? 'high';
      this.renderer.shadowMap.enabled = sq !== 'low';
      const sm = sq === 'high' ? 2048 : 1024;
      this.sun.shadow.mapSize.set(sm, sm);
      this.camera.far = userFar || 1100;
      defaultVeg = this.settings.vegetationDensity ?? 0.85;
      defaultAniso = this.settings.textureQuality === 'low' ? 1 : this.settings.textureQuality === 'medium' ? 4 : 8;
      defaultRefl = this.settings.reflectionQuality ?? 'medium';
      defaultPost = this.settings.postProcessing ?? true;
      bloomStrength = (this.settings.effectsQuality ?? 'high') === 'low' ? 0 : 0.2;
    } else {
      // Ultra preset: crisp 4K texel-snapped shadows + full horizon + bloom + FXAA + grade
      dpr = Math.min(window.devicePixelRatio, 2.0) * resScale;
      this.renderer.shadowMap.enabled = true;
      this.sun.shadow.mapSize.set(4096, 4096);
      this.camera.far = userFar || 1400;
      defaultVeg = 1.0;
      defaultAniso = 8;
      defaultRefl = 'high';
      defaultPost = true;
      bloomStrength = 0.24;
    }

    const veg = this.settings.vegetationDensity ?? defaultVeg;
    const refl = this.settings.reflectionQuality ?? defaultRefl;
    const texAniso = this.settings.textureQuality === 'low' ? 1 : this.settings.textureQuality === 'medium' ? 4 : defaultAniso;
    const postEnabled = this.settings.postProcessing ?? defaultPost;

    this.renderer.setPixelRatio(dpr);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    this.world.setVegetationDensity(veg);
    this.world.setReflectionQuality(refl, this.scene);
    this.world.setTextureAnisotropy(texAniso);

    this.postFx.setConfig({
      enabled: postEnabled,
      bloomEnabled: (this.settings.effectsQuality ?? 'high') !== 'low' && bloomStrength > 0,
      bloomStrength,
      fxaaEnabled: this.settings.antialias ?? true,
      motionBlurAmount: this.settings.motionBlur ? 0.6 : 0,
      sharpness: q === 'ultra' ? 0.18 : 0.12,
    });
    this.postFx.resize(window.innerWidth, window.innerHeight, dpr);
  }

  private renderFrame(isMenuPreview = false): void {
    if (this.settings.postProcessing && this.settings.motionBlur) {
      this._camEuler.setFromQuaternion(this.camera.quaternion, 'YXZ');
      const dyaw = this._camEuler.y - this.prevCamYaw;
      const dpitch = this._camEuler.x - this.prevCamPitch;
      this.prevCamYaw = this._camEuler.y;
      this.prevCamPitch = this._camEuler.x;
      this.postFx.setMotionBlurVelocity(dyaw * 0.45, dpitch * 0.45);
    } else {
      this.postFx.setMotionBlurVelocity(0, 0);
    }
    this.postFx.render(isMenuPreview);
  }

  private applyUiScale(scale: number): void {
    const safe = Math.max(0.8, Math.min(1.25, scale || 1.0));
    document.documentElement.style.setProperty('--ui-scale', String(safe));
  }

  private applyWeather(mode: WeatherMode): void {
    const resolved = mode === 'dynamic' ? this.pickDynamicWeather() : mode;
    this.activeWeather = resolved;
    this.world.setWeatherVisuals(resolved, this.scene, this.sun, this.hemi);
    this.postFx.setMood(resolved);
    const windLvl = resolved === 'storm' || resolved === 'sandstorm' ? 0.95 : resolved === 'windy' ? 0.78 : resolved === 'light_rain' ? 0.52 : resolved === 'overcast' ? 0.35 : 0.15;
    this.audio.updateWindIntensity(windLvl);
  }

  private pickDynamicWeather(): WeatherMode {
    const mid = this.settings.selectedMapId ?? 'green_island';
    const pools: Record<string, WeatherMode[]> = {
      green_island: ['clear', 'overcast', 'light_rain', 'storm', 'mist', 'windy'],
      desert_frontier: ['clear', 'sunset', 'windy', 'sandstorm'],
      tropical_jungle: ['overcast', 'mist', 'light_rain', 'storm', 'fog'],
      snow_valley: ['clear', 'overcast', 'fog', 'snow', 'windy'],
    };
    const list = pools[mid] ?? pools.green_island;
    return list[Math.floor(Math.random() * list.length)];
  }

  private getWeatherVisibilityMult(): number {
    const w = this.activeWeather;
    if (w === 'fog') return 0.52;
    if (w === 'sandstorm') return 0.56;
    if (w === 'storm') return 0.72;
    if (w === 'mist' || w === 'snow' || w === 'light_rain') return 0.82;
    return 1.0;
  }

  private getWeatherTractionMult(): number {
    const w = this.activeWeather;
    if (w === 'storm') return 0.68;
    if (w === 'snow') return 0.74;
    if (w === 'light_rain') return 0.82;
    return 1.0;
  }

  public startMatch(overrideBotCount?: number, isOnline = false): void {
    this.audio.unlock();
    this.audio.playUI();
    this.previewingCharacter = false;
    this.mapOpen = false;
    this.inventoryOpen = false;
    this.localKnocked = false;
    this.effects.clear();
    this.grenades.clear();
    if (!isOnline) {
      this.net.inOnlineMatch = false;
      this.remotes.clear();
    }
    this.gunshotBlips.length = 0;
    this.airdropSpawned = false;
    this.airdropPos = null;
    this.worldEvents.clear();
    this.stunFlash = 0;
    this.damageDirTimer = 0;
    this.reviveTargetId = null;
    this.reviveTimer = 0;
    this.spectating = false;
    this.spectateIdx = 0;
    this.isTraining = false;
    this.isTdm = false;
    this.replayRenderer.close();
    this.lastKillCamKiller = '';
    this.lastKillCamWeapon = '';
    this.lastMatchResult = null;
    this.prevOutsideZone = false;
    this.replayRecorder.start(`m_${Date.now().toString(36)}`, 20, this.settings.playerName);
    this.input.setGameplayActive(true);

    this.zone.reset();
    this.world.resetDestruction();
    this.world.applyMapTheme(this.settings.selectedMapId ?? 'green_island', this.scene, this.sun, this.hemi);
    // Dynamic World Event: randomized Hot Zone (high-tier rare loot area!)
    const hzPoi = POIS[Math.floor(Math.random() * POIS.length)];
    this.hotZone = { name: hzPoi.name, x: hzPoi.x, z: hzPoi.z, radius: Math.max(42, hzPoi.radius * 0.65) };
    this.vehicles.spawnAll(this.world.vehicleSpawns);
    this.loot.spawnFromPoints(this.world.lootSpawns);

    // Launch flying C-130 transport aircraft across the island (deterministic route when online!)
    this.aircraftInsideView = false;
    this.aircraft.startFlight(isOnline && this.matchSeed ? this.matchSeed : undefined);
    this.player.perspective = this.settings.cameraMode;
    this.player.setCharacter(this.settings.selectedCharacterId, this.scene);
    this.player.spawnForDrop(this.aircraft.position.x, this.aircraft.position.z);
    this.player.position.copy(this.aircraft.position);
    this.player.rig.root.visible = false;

    // Enforce exact 20-player Battle Royale match (humans + AI filling remaining slots!)
    const totalPlayers = 20;
    this.settings.matchSize = totalPlayers;
    const botCount = overrideBotCount !== undefined ? Math.max(0, overrideBotCount) : totalPlayers - 1;
    this.bots.spawnBots(botCount);
    this.state.startMatch(totalPlayers);
    this.state.phase = 'countdown';
    this.countdownTimer = 4.2;
    this.lastCountdownInt = 5;
    this.showToast(isOnline ? `ONLINE MATCH — ${20 - botCount} PLAYERS + ${botCount} AI!` : '20 PLAYERS ON AIRCRAFT — PREPARE TO DROP!', 3.5);
    this.input.requestLock();
    this.emitHud();
  }

  public deployParachute(): void {
    if (this.player.isDropping && !this.player.hasParachute) {
      this.player.hasParachute = true;
      this.audio.playPickup();
      this.emitHud();
    }
  }

  public toggleAircraftView(): void {
    this.aircraftInsideView = !this.aircraftInsideView;
    this.audio.playUI();
    this.emitHud();
  }

  public jumpFromAircraft(): void {
    if (this.state.phase !== 'aircraft') return;
    this.player.position.set(this.aircraft.position.x, this.aircraft.position.y - 6, this.aircraft.position.z);
    this.player.isDropping = true;
    this.player.hasParachute = false;
    this.player.velocity.copy(this.aircraft.dir).multiplyScalar(14);
    this.player.velocity.y = -16;
    this.player.yaw = this.aircraft.yaw;
    this.player.rig.root.visible = true;
    this.state.phase = 'dropping';
    this.audio.playPickup();
    this.showToast('FREEFALL — PRESS SPACE TO DEPLOY PARACHUTE', 3.5);
    this.emitHud();
  }

  public toggleInventory(): void {
    if (this.state.phase !== 'playing') return;
    this.inventoryOpen = !this.inventoryOpen;
    if (this.inventoryOpen) {
      this.mapOpen = false;
      this.input.releaseLock();
    } else {
      this.input.requestLock();
    }
    this.audio.playUI();
    this.emitHud();
  }

  public equipScope(scope: ScopeType): void {
    if (this.player.inventory.equipScopeOnActive(scope)) {
      const inst = this.player.inventory.getActiveWeapon();
      if (inst) this.player.rig.setWeaponAttachments(inst.attachments);
      this.audio.playUI();
      this.showToast(`EQUIPPED ${SCOPE_CONFIG[scope].label}`, 1.5);
      this.emitHud();
    }
  }

  public toggleSuppressor(): void {
    if (this.player.inventory.toggleSuppressorOnActive()) {
      const inst = this.player.inventory.getActiveWeapon();
      if (inst) this.player.rig.setWeaponAttachments(inst.attachments);
      this.audio.playUI();
      this.emitHud();
    }
  }

  public toggleExtMag(): void {
    if (this.player.inventory.toggleExtMagOnActive()) {
      const inst = this.player.inventory.getActiveWeapon();
      if (inst) this.player.rig.setWeaponAttachments(inst.attachments);
      this.audio.playUI();
      this.emitHud();
    }
  }

  public setActiveAttachment(
    slot: 'scope' | 'muzzle' | 'grip' | 'mag' | 'stock' | 'accessory',
    value: string
  ): void {
    if (this.player.inventory.setAttachmentOnActive(slot, value)) {
      const inst = this.player.inventory.getActiveWeapon();
      if (inst) this.player.rig.setWeaponAttachments(inst.attachments);
      this.audio.playUI();
      this.emitHud();
    } else {
      this.showToast(`INCOMPATIBLE ATTACHMENT (${value.toUpperCase()})`, 1.4);
    }
  }

  public swapSlots(a: 0 | 1 | 2, b: 0 | 1 | 2): void {
    this.player.inventory.swapWeaponSlots(a, b);
    const inst = this.player.inventory.getActiveWeapon();
    this.player.rig.setWeapon(this.player.getCurrentWeaponId());
    if (inst) this.player.rig.setWeaponAttachments(inst.attachments);
    this.audio.playUI();
    this.emitHud();
  }

  public dropWeaponSlot(slot: 0 | 1 | 2): void {
    const droppedId = this.player.inventory.dropSlot(slot);
    if (!droppedId) return;
    const fwd = new THREE.Vector3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
    const dropPos = this.player.position.clone().addScaledVector(fwd, 1.5);
    this.loot.spawnWeaponDrop(dropPos, droppedId);
    if (!this.player.inventory.isUnarmed()) {
      this.player.rig.setWeapon(this.player.getCurrentWeaponId());
    }
    this.audio.playUI();
    this.showToast(`DROPPED ${WEAPONS[droppedId].shortName}`, 1.6);
    this.emitHud();
  }

  public dropAmmo(type: '5.56mm' | '7.62mm' | '12g' | '9mm' | 'frag' | 'smoke', amount: number): void {
    const dropped = this.player.inventory.dropAmmo(type, amount);
    if (dropped > 0) {
      this.audio.playUI();
      this.showToast(`DROPPED ${dropped} ${type.toUpperCase()}`, 1.4);
      this.emitHud();
    }
  }

  public useConsumable(kind: 'medkit' | 'firstaid' | 'bandage' | 'energydrink' | 'painkiller' | 'syringe'): void {
    if (this.player.startHeal(kind, this.audio)) {
      this.inventoryOpen = false;
      this.input.requestLock();
      this.emitHud();
    }
  }

  public connectMultiplayer(url: string, action: 'create_room' | 'join_room' | 'quick_match', roomId: string, mode: TeamMode, matchType?: MatchType): void {
    this.net.connectAction(
      url,
      action,
      roomId,
      mode,
      this.settings.playerName,
      this.settings.selectedCharacterId,
      matchType ?? this.lobbyMatchType,
      this.progression.profile.region,
      this.progression.profile.playerId,
      this.settings.selectedMapId ?? 'green_island'
    );
  }

  public leaveMultiplayer(): void {
    this.net.leaveRoom();
    this.remotes.clear();
    this.emitHud();
  }

  public setOnlineTeam(team: number): void {
    this.net.setTeam(team);
  }

  public setLobbyReady(ready: boolean): void {
    this.net.setReady(ready);
  }

  public startOnlineMatch(): void {
    this.net.startMatch();
  }

  public startSpectate(): void {
    this.spectating = true;
    this.observerOnlineMode = false;
    this.spectateIdx = 0;
    this.spectateHudVisible = true;
    this.observerPos.set(this.player.position.x, Math.max(24, this.player.position.y + 18), this.player.position.z + 20);
    this.observerYaw = 0;
    this.observerPitch = -0.35;
    this.input.setGameplayActive(true);
    this.audio.playUI();
    this.emitHud();
  }

  public stopSpectate(): void {
    this.spectating = false;
    if (this.observerOnlineMode) {
      this.net.leaveSpectate();
      this.observerOnlineMode = false;
      this.remotes.clear();
    }
    this.input.releaseLock();
    this.input.setGameplayActive(false);
    this.audio.playUI();
    this.emitHud();
  }

  public cycleSpectate(dir: number): void {
    this.spectateIdx += dir;
    if (this.spectateCamMode === 'free' && dir !== 0) {
      this.spectateCamMode = 'tpp';
    }
    this.audio.playUI();
    this.emitHud();
  }

  public setSpectateCamMode(mode: SpectatorCameraMode): void {
    this.spectateCamMode = mode;
    if (mode === 'free') {
      this.observerPos.copy(this.camera.position);
      this.observerPos.y = Math.max(getWalkableGroundHeight(this.observerPos.x, this.observerPos.z) + 2, this.observerPos.y);
    }
    if (this.observerOnlineMode) {
      this.net.setSpectatorTarget(this.spectateTargetId, mode);
    }
    this.audio.playUI();
    this.emitHud();
  }

  public toggleSpectateFreeCam(): void {
    this.setSpectateCamMode(this.spectateCamMode === 'free' ? 'tpp' : 'free');
  }

  public toggleSpectateHud(): void {
    this.spectateHudVisible = !this.spectateHudVisible;
    this.emitHud();
  }

  public adjustObserverSpeed(delta: number): void {
    this.observerSpeed = Math.max(6, Math.min(110, this.observerSpeed + delta));
    this.emitHud();
  }

  public rotateObserverCamera(dxPx: number, dyPx: number): void {
    const sens = 0.004 * (this.settings.sensitivity || 1);
    this.observerYaw -= dxPx * sens;
    this.observerPitch = Math.max(-1.42, Math.min(1.15, this.observerPitch - dyPx * sens));
  }

  private updateSpectatorCamera(dt: number): void {
    this.remotes.update(dt);
    this.effects.update(dt);
    this.world.update(this.elapsed, dt, this.camera.position, this.settings.weather, this.scene, this.sun, this.hemi);

    // Observer keyboard shortcuts
    if (this.input.consumePress('KeyQ') || this.input.consumePress('ArrowLeft')) this.cycleSpectate(-1);
    if (this.input.consumePress('KeyE') || this.input.consumePress('ArrowRight')) this.cycleSpectate(1);
    if (this.input.consumePress('KeyF')) this.toggleSpectateFreeCam();
    if (this.input.consumePress('KeyH')) this.toggleSpectateHud();
    if (this.input.consumePress('KeyV')) {
      const order: SpectatorCameraMode[] = ['tpp', 'fpp', 'cinematic', 'overhead', 'free'];
      const next = order[(order.indexOf(this.spectateCamMode) + 1) % order.length];
      this.setSpectateCamMode(next);
    }
    if (this.input.consumePress('Escape')) {
      this.stopSpectate();
      return;
    }

    // Mouse wheel adjusts observer camera speed
    const wheel = this.input.consumeWheel();
    if (wheel !== 0) {
      this.adjustObserverSpeed(-wheel * 6);
    }

    // Build live living target list from online players + AI bots
    const liveTargets: Array<{
      id: string; name: string; team: number; pos: THREE.Vector3;
      hp: number; armor: number; kills: number; weapon: string;
      yaw: number; pitch: number; isBot: boolean;
    }> = [];

    for (const p of this.net.players) {
      if (p.alive && p.id !== this.net.playerId) {
        liveTargets.push({
          id: p.id, name: p.name, team: p.team || 1,
          pos: new THREE.Vector3(p.x, p.y, p.z),
          hp: Math.round(p.hp), armor: Math.round(p.armor), kills: p.kills || 0,
          weapon: p.unarmed ? 'UNARMED' : (p.weaponId || 'p92').toUpperCase(),
          yaw: p.yaw, pitch: p.pitch || 0, isBot: false,
        });
      }
    }
    if (!this.observerOnlineMode) {
      for (const b of this.bots.bots) {
        if (b.alive) {
          liveTargets.push({
            id: `bot_${b.id}`, name: b.name, team: b.squadId || (b.id + 1),
            pos: b.position.clone(),
            hp: Math.round(b.health), armor: Math.round(b.armor), kills: 0,
            weapon: b.hasWeapon ? b.weaponId.toUpperCase() : 'UNARMED',
            yaw: b.yaw, pitch: 0, isBot: true,
          });
        }
      }
    }

    this.spectateTargetCount = liveTargets.length;
    if (!this.observerOnlineMode) {
      const tSet = new Set(liveTargets.map((t) => t.team));
      this.spectateTeamsAlive = tSet.size;
      this.spectateTotalKills = this.state.stats.total - liveTargets.length;
      this.spectateMatchTime = this.state.stats.matchTime;
      this.spectateKillFeed = this.state.killFeed.slice(0, 8).map((k) => ({
        killer: k.killer, victim: k.victim, weapon: k.weapon, headshot: k.isHeadshot, time: Math.round(k.time),
      }));
    }

    if (this.spectateCamMode === 'free') {
      const md = this.input.consumeMouseDelta();
      if (this.input.pointerLocked) {
        this.observerYaw -= md.dx;
        this.observerPitch = Math.max(-1.42, Math.min(1.15, this.observerPitch - md.dy));
      }
      const boost = this.input.isDown('ShiftLeft') ? 2.1 : 1.0;
      const spd = this.observerSpeed * boost * dt;
      const fx = -Math.sin(this.observerYaw);
      const fz = -Math.cos(this.observerYaw);
      const rx = Math.cos(this.observerYaw);
      const rz = -Math.sin(this.observerYaw);
      if (this.input.isDown('KeyW')) { this.observerPos.x += fx * spd; this.observerPos.z += fz * spd; }
      if (this.input.isDown('KeyS')) { this.observerPos.x -= fx * spd; this.observerPos.z -= fz * spd; }
      if (this.input.isDown('KeyA')) { this.observerPos.x -= rx * spd; this.observerPos.z -= rz * spd; }
      if (this.input.isDown('KeyD')) { this.observerPos.x += rx * spd; this.observerPos.z += rz * spd; }
      if (this.input.isDown('Space')) this.observerPos.y += spd;
      if (this.input.isDown('ControlLeft') || this.input.isDown('ControlRight')) this.observerPos.y -= spd;
      const floorY = getWalkableGroundHeight(this.observerPos.x, this.observerPos.z) + 1.4;
      this.observerPos.x = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, this.observerPos.x));
      this.observerPos.z = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, this.observerPos.z));
      this.observerPos.y = Math.max(floorY, Math.min(260, this.observerPos.y));
      // Prevent free observer camera from passing directly through solid buildings/walls!
      this.collision.resolveCharacter(this.observerPos, 0.85, 1.2, floorY);

      this.camera.position.lerp(this.observerPos, Math.min(1, dt * 14));
      const lookX = this.camera.position.x + Math.cos(this.observerPitch) * fx * 20;
      const lookY = this.camera.position.y + Math.sin(this.observerPitch) * 20;
      const lookZ = this.camera.position.z + Math.cos(this.observerPitch) * fz * 20;
      this.camera.lookAt(lookX, lookY, lookZ);
      return;
    }

    if (liveTargets.length > 0) {
      const idx = ((this.spectateIdx % liveTargets.length) + liveTargets.length) % liveTargets.length;
      this.spectateIdx = idx;
      const tgt = liveTargets[idx];
      if (this.spectateTargetId !== tgt.id) {
        this.spectateTargetId = tgt.id;
        if (this.observerOnlineMode) this.net.setSpectatorTarget(tgt.id, this.spectateCamMode);
      }
      this.spectateName = tgt.name;
      this.spectateTeam = tgt.team;
      this.spectateHp = tgt.hp;
      this.spectateArmor = tgt.armor;
      this.spectateKills = tgt.kills;
      this.spectateWeapon = tgt.weapon;
      this.spectateIsBot = tgt.isBot;

      if (this.spectateCamMode === 'fpp') {
        const eye = new THREE.Vector3(tgt.pos.x, tgt.pos.y + 1.56, tgt.pos.z);
        this.camera.position.lerp(eye, Math.min(1, dt * 18));
        this.camera.lookAt(
          tgt.pos.x - Math.sin(tgt.yaw) * 28,
          tgt.pos.y + 1.56 + Math.sin(tgt.pitch) * 28,
          tgt.pos.z - Math.cos(tgt.yaw) * 28
        );
      } else if (this.spectateCamMode === 'cinematic') {
        const angle = this.elapsed * 0.42;
        const radius = 7.4;
        const desired = new THREE.Vector3(
          tgt.pos.x + Math.sin(angle) * radius,
          tgt.pos.y + 2.8 + Math.sin(this.elapsed * 0.7) * 0.65,
          tgt.pos.z + Math.cos(angle) * radius
        );
        this.camera.position.lerp(desired, Math.min(1, dt * 6));
        this.camera.lookAt(tgt.pos.x, tgt.pos.y + 1.25, tgt.pos.z);
      } else if (this.spectateCamMode === 'overhead') {
        const desired = new THREE.Vector3(tgt.pos.x, tgt.pos.y + 48, tgt.pos.z + 10);
        this.camera.position.lerp(desired, Math.min(1, dt * 7));
        this.camera.lookAt(tgt.pos.x, tgt.pos.y, tgt.pos.z);
      } else {
        const back = new THREE.Vector3(Math.sin(tgt.yaw) * 4.6, 2.35, Math.cos(tgt.yaw) * 4.6);
        this.camera.position.lerp(tgt.pos.clone().add(back), Math.min(1, dt * 9));
        this.camera.lookAt(tgt.pos.x, tgt.pos.y + 1.35, tgt.pos.z);
      }
    } else if (!this.observerOnlineMode) {
      this.spectating = false;
    }
  }

  public resumeMatch(): void {
    if (this.state.phase !== 'paused') return;
    this.state.phase = this.aircraft.active && this.player.rig.root.visible === false
      ? 'aircraft'
      : this.player.isDropping
      ? 'dropping'
      : 'playing';
    this.mapOpen = false;
    this.inventoryOpen = false;
    this.input.requestLock();
    this.audio.playUI();
    this.emitHud();
  }

  public pauseMatch(): void {
    if (this.state.phase !== 'playing' && this.state.phase !== 'dropping' && this.state.phase !== 'aircraft') return;
    this.state.phase = 'paused';
    this.mapOpen = false;
    this.inventoryOpen = false;
    this.audio.updateEngine(false, 0, false);
    this.input.releaseLock();
    this.emitHud();
  }

  public openReplay(id: string): boolean {
    const rec = this.replayRecorder.getReplayById(id);
    if (!rec) return false;
    this.enterReplayMode(rec, 0, false, rec.playerName, '');
    return true;
  }

  public watchLastReplay(): void {
    const rec = this.replayRecorder.lastReplay ?? this.replayRecorder.savedReplays[0];
    if (!rec) {
      this.showToast('No saved replay available yet.', 2.0);
      return;
    }
    this.enterReplayMode(rec, 0, false, rec.playerName, '');
  }

  public watchKillCam(): void {
    const rec = this.replayRecorder.lastReplay;
    if (!rec) {
      this.showToast('Kill cam unavailable for this match.', 2.0);
      return;
    }
    const startSec = Math.max(0, (this.lastKillCamTime || rec.duration) - 5.5);
    const killer = this.lastKillCamKiller || rec.playerName;
    const banner = `${killer} eliminated you with ${this.lastKillCamWeapon || 'WEAPON'}`;
    this.enterReplayMode(rec, startSec, true, killer, banner);
  }

  private enterReplayMode(rec: ReplayRecord, startSec: number, isKillCam: boolean, focusActor: string, banner: string): void {
    this.audio.unlock();
    this.audio.playUI();
    this.mapOpen = false;
    this.inventoryOpen = false;
    this.trainingMenuOpen = false;
    this.spectating = false;
    this.input.releaseLock();
    this.input.setGameplayActive(false);
    // Hide live actors cleanly without mutating live match state
    this.player.rig.root.visible = false;
    this.bots.group.visible = false;
    this.remotes.group.visible = false;
    this.replayRenderer.open(rec, startSec, isKillCam, focusActor, banner);
    this.emitHud();
  }

  public exitReplay(): void {
    this.replayRenderer.close();
    this.bots.group.visible = true;
    this.remotes.group.visible = true;
    if (this.state.phase === 'menu') {
      this.player.rig.root.visible = true;
    }
    this.audio.playUI();
    this.emitHud();
  }

  public replayTogglePlay(): void {
    this.replayRenderer.playing = !this.replayRenderer.playing;
    this.emitHud();
  }

  public replaySeek(timeSec: number): void {
    this.replayRenderer.seek(timeSec);
    this.emitHud();
  }

  public replaySetSpeed(speed: number): void {
    this.replayRenderer.speed = speed;
    this.emitHud();
  }

  public replaySetCamMode(mode: ReplayCameraMode): void {
    this.replayRenderer.cameraMode = mode;
    this.emitHud();
  }

  public replaySelectActor(name: string): void {
    this.replayRenderer.selectedActor = name;
    this.emitHud();
  }

  public replayJumpHighlight(hlId: string): void {
    const rec = this.replayRenderer.currentReplay;
    const hl = rec?.highlights.find((h) => h.id === hlId);
    if (!hl) return;
    this.replayRenderer.selectedActor = hl.actor || rec!.playerName;
    this.replayRenderer.seek(hl.startSec);
    this.replayRenderer.playing = true;
    this.emitHud();
  }

  public replayOrbitBy(dx: number, wheel = 0): void {
    this.replayRenderer.orbitYaw += dx * 0.009;
    this.replayRenderer.freeCamYaw -= dx * 0.006;
    if (wheel !== 0) {
      this.replayRenderer.orbitDist = Math.max(2.2, Math.min(18, this.replayRenderer.orbitDist + wheel * 0.65));
    }
  }

  public deleteReplay(id: string): void {
    this.replayRecorder.deleteReplay(id);
    this.emitHud();
  }

  public returnToMenu(): void {
    this.replayRenderer.close();
    this.bots.group.visible = true;
    this.remotes.group.visible = true;
    this.state.phase = 'menu';
    this.isTraining = false;
    this.isTdm = false;
    this.trainingMenuOpen = false;
    this.training.setActive(false, this.collision);
    this.mapOpen = false;
    this.inventoryOpen = false;
    this.input.setGameplayActive(false);
    this.player.currentVehicle = null;
    this.player.isDropping = false;
    this.player.rig.root.visible = true;
    this.player.position.set(-18, getWalkableGroundHeight(-18, -10), -10);
    this.player.rig.root.position.copy(this.player.position);
    this.player.rig.setWeaponSkin(this.progression.profile.equippedSkin);
    this.camera.position.set(-17.05, this.player.position.y + 1.38, -13.75);
    this.audio.updateEngine(false, 0, false);
    this.input.releaseLock();
    this.emitHud();
  }

  public toggleMap(): void {
    if (this.state.phase !== 'playing' && this.state.phase !== 'dropping') return;
    this.mapOpen = !this.mapOpen;
    if (this.mapOpen) this.input.releaseLock();
    else this.input.requestLock();
    this.audio.playUI();
    this.emitHud();
  }

  private showToast(msg: string, duration = 2.6): void {
    this.toastMsg = msg;
    this.toastTimer = duration;
  }

  private onVisibilityChange = (): void => {
    this.tabHidden = document.hidden;
    if (!this.tabHidden) {
      this.lastTime = performance.now();
    }
  };

  private onResize = (): void => {
    this.device = detectBrowserDevice();
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.postFx.resize(window.innerWidth, window.innerHeight, this.renderer.getPixelRatio());
  };

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    // Thermal & battery protection: skip rendering when browser tab/app is backgrounded!
    if (this.tabHidden) return;
    const fpsCap = this.settings.fpsLimit ?? 0;
    if (!shouldFrameRun(now, this.lastLimitedRenderMs, fpsCap)) {
      return;
    }
    this.lastLimitedRenderMs = now;
    const rawMs = Math.max(0.1, now - this.lastTime);
    // Adaptive thermal/resolution scaler (ONLY steps down in Auto mode after sustained <26 FPS!)
    if ((this.settings.quality === 'auto' || this.device.kind === 'mobile') && this.state.phase === 'playing') {
      const ad = this.adaptiveScaler.sample(rawMs, now);
      if (ad.changed) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * ad.nextScale;
        this.renderer.setPixelRatio(dpr);
        this.postFx.resize(window.innerWidth, window.innerHeight, dpr);
        this.showToast(`AUTO-OPTIMIZED: ${Math.round(ad.nextScale * 100)}% SCALE (${Math.round(ad.avgFps)} FPS)`, 2.2);
      }
    }
    const dt = Math.min(0.05, rawMs / 1000);
    this.lastTime = now;
    this.elapsed += dt;
    this.fpsAccum += rawMs;
    this.fpsFrames++;
    if (this.fpsAccum >= 350) {
      this.frameMs = this.fpsAccum / this.fpsFrames;
      this.fps = Math.round(1000 / Math.max(1, this.frameMs));
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastMsg = null;
    }
    if (this.muzzleLightTimer > 0) {
      this.muzzleLightTimer -= dt;
      this.muzzleLight.intensity = Math.max(0, (this.muzzleLightTimer / 0.06) * 8.5);
    }

    // Handle Esc pause / close modals
    if (this.input.consumePress('Escape')) {
      if (this.trainingMenuOpen) {
        this.toggleTrainingMenu();
      } else if (this.inventoryOpen) {
        this.toggleInventory();
      } else if (this.mapOpen) {
        this.toggleMap();
      } else if (this.state.phase === 'playing' || this.state.phase === 'dropping' || this.state.phase === 'aircraft') {
        this.pauseMatch();
      } else if (this.state.phase === 'paused') {
        this.resumeMatch();
      }
    }

    // Handle U Training Menu toggle
    if (this.input.consumePress('KeyU') && this.isTraining) {
      this.toggleTrainingMenu();
    }

    // Handle Tab / I Inventory toggle
    // Toggle developer-only performance diagnostics overlay with F3 (hidden by default!)
    if (this.input.consumePress('F3')) {
      this.devPerfOpen = !this.devPerfOpen;
      this.emitHud();
    }
    // Toggle weapon inspect pose with Y key
    if (this.input.consumePress('KeyY') && this.player.inventory.state.slots[this.player.inventory.state.activeSlot] && !this.player.currentVehicle) {
      this.player.rig.playAction('switch');
      this.showToast(`INSPECTING ${WEAPONS[this.player.getCurrentWeaponId()].name.toUpperCase()}`, 1.4);
    }
    if (this.input.consumePress('KeyI') || this.input.consumePress('Tab')) {
      this.toggleInventory();
    }

    // Handle M map toggle
    if (this.input.consumePress('KeyM')) {
      this.toggleMap();
    }

    // --- PRE-MATCH COUNTDOWN PHASE ---
    if (this.state.phase === 'countdown') {
      this.countdownTimer -= dt;
      const whole = Math.ceil(this.countdownTimer);
      if (whole < this.lastCountdownInt && whole > 0) {
        this.lastCountdownInt = whole;
        this.audio.playCountdownBeep(whole === 1);
      }
      this.world.update(this.elapsed, dt, this.aircraft.position, this.settings.weather, this.scene, this.sun, this.hemi);
      this.camera.position.set(this.aircraft.position.x - 28, this.aircraft.position.y + 12, this.aircraft.position.z - 28);
      this.camera.lookAt(this.aircraft.position);
      if (this.countdownTimer <= 0) {
        this.state.phase = 'aircraft';
        this.audio.playCountdownBeep(true);
        this.showToast('PRESS F OR SPACE TO JUMP FROM AIRCRAFT!', 4.0);
      }
      this.renderFrame(false);
      this.input.endFrame();
      this.emitHud();
      return;
    }

    // --- FLYING AIRCRAFT PHASE ---
    if (this.state.phase === 'aircraft') {
      const finished = this.aircraft.update(dt);
      this.player.position.copy(this.aircraft.position);
      this.world.update(this.elapsed, dt, this.aircraft.position, this.settings.weather, this.scene, this.sun, this.hemi);
      // Toggle inside cargo bay vs outside chase camera with V key!
      if (this.input.consumePress('KeyV')) {
        this.toggleAircraftView();
      }
      if (this.aircraftInsideView) {
        const rearPos = this.aircraft.position.clone().addScaledVector(this.aircraft.dir, -10.5).add(new THREE.Vector3(0, 0.8, 0));
        this.camera.position.lerp(rearPos, Math.min(1, dt * 10));
        this.camera.lookAt(this.aircraft.position.clone().addScaledVector(this.aircraft.dir, -40).add(new THREE.Vector3(0, -18, 0)));
      } else {
        const back = this.aircraft.dir.clone().multiplyScalar(-36);
        const camPos = this.aircraft.position.clone().add(back).add(new THREE.Vector3(0, 14, 0));
        this.camera.position.lerp(camPos, Math.min(1, dt * 6));
        this.camera.lookAt(this.aircraft.position.clone().addScaledVector(this.aircraft.dir, 24));
      }
      this.audio.updateWindIntensity(0.55);

      // Keep bots leaping out of the plane even while the player is still aboard!
      this.bots.update(
        dt,
        this.settings.difficulty,
        this.player.position,
        false,
        this.player.stance,
        this.zone,
        this.collision,
        this.effects,
        this.audio,
        () => {},
        this.handleKill,
        (a, b) => this.grenades.isPointObscuredBySmoke(a, b),
        this.loot,
        { pos: this.aircraft.position, progress: this.aircraft.progress, active: this.aircraft.active },
        (origin, dir) => {
          this.grenades.throwGrenade(origin, dir, false, 'frag');
        },
        this.getWeatherVisibilityMult()
      );

      if (finished || this.input.consumePress('KeyF') || this.input.consumePress('Space')) {
        this.jumpFromAircraft();
      }
      this.renderFrame(false);
      this.input.endFrame();
      this.hudTimer += dt;
      if (this.hudTimer >= 0.08) {
        this.hudTimer = 0;
        this.emitHud();
      }
      return;
    }

    // Keep aircraft gliding overhead even after player jumps
    if (this.aircraft.active) {
      this.aircraft.update(dt);
    }
    // Keep AI bots updating during aircraft/drop so they visibly jump out & parachute across the map!
    if (this.state.phase === 'dropping') {
      this.bots.update(
        dt,
        this.settings.difficulty,
        this.player.position,
        false,
        this.player.stance,
        this.zone,
        this.collision,
        this.effects,
        this.audio,
        () => {},
        this.handleKill,
        (a, b) => this.grenades.isPointObscuredBySmoke(a, b),
        this.loot,
        { pos: this.aircraft.position, progress: this.aircraft.progress, active: this.aircraft.active },
        (origin, dir) => {
          this.grenades.throwGrenade(origin, dir, false, 'frag');
        },
        this.getWeatherVisibilityMult()
      );
    }

    // --- DATA-DRIVEN REPLAY & KILL CAM PLAYBACK ---
    if (this.replayRenderer.active) {
      const { actors, zone, done } = this.replayRenderer.step(
        dt,
        (sx, sy, sz, tx, ty, tz) => {
          this.effects.spawnTracer(new THREE.Vector3(sx, sy, sz), new THREE.Vector3(tx, ty, tz), 0xffe9a6);
        },
        (ex, ey, ez) => {
          this.effects.spawnExplosion(new THREE.Vector3(ex, ey, ez));
        }
      );
      this.zone.currentCenter.set(zone[0], zone[1]);
      this.zone.currentRadius = zone[2];
      this.effects.update(dt);
      this.world.update(this.elapsed, dt, this.camera.position, this.settings.weather, this.scene, this.sun, this.hemi);

      const target = actors.find((a) => a.name === this.replayRenderer.selectedActor) || actors[0];
      const cm = this.replayRenderer.cameraMode;
      if (cm === 'free') {
        const moveSpd = (this.input.isDown('ShiftLeft') ? 38 : 18) * dt;
        const fx = -Math.sin(this.replayRenderer.freeCamYaw);
        const fz = -Math.cos(this.replayRenderer.freeCamYaw);
        const rx = Math.cos(this.replayRenderer.freeCamYaw);
        const rz = -Math.sin(this.replayRenderer.freeCamYaw);
        if (this.input.isDown('KeyW')) { this.replayRenderer.freeCamPos.x += fx * moveSpd; this.replayRenderer.freeCamPos.z += fz * moveSpd; }
        if (this.input.isDown('KeyS')) { this.replayRenderer.freeCamPos.x -= fx * moveSpd; this.replayRenderer.freeCamPos.z -= fz * moveSpd; }
        if (this.input.isDown('KeyA')) { this.replayRenderer.freeCamPos.x -= rx * moveSpd; this.replayRenderer.freeCamPos.z -= rz * moveSpd; }
        if (this.input.isDown('KeyD')) { this.replayRenderer.freeCamPos.x += rx * moveSpd; this.replayRenderer.freeCamPos.z += rz * moveSpd; }
        if (this.input.isDown('KeyE')) this.replayRenderer.freeCamPos.y += moveSpd;
        if (this.input.isDown('KeyQ')) this.replayRenderer.freeCamPos.y = Math.max(2, this.replayRenderer.freeCamPos.y - moveSpd);
        this.camera.position.copy(this.replayRenderer.freeCamPos);
        this.camera.lookAt(this.replayRenderer.freeCamPos.x + fx * 15, this.replayRenderer.freeCamPos.y - 3.5, this.replayRenderer.freeCamPos.z + fz * 15);
      } else if (target) {
        if (cm === 'fpp') {
          this.camera.position.set(target.x, target.y + (target.stance === 'crouch' ? 1.05 : target.stance === 'prone' ? 0.5 : 1.56), target.z);
          this.camera.lookAt(
            target.x - Math.sin(target.yaw) * 20,
            target.y + 1.56 + Math.sin(target.pitch) * 20,
            target.z - Math.cos(target.yaw) * 20
          );
        } else if (cm === 'follow') {
          const d = this.replayRenderer.orbitDist;
          const a = target.yaw + this.replayRenderer.orbitYaw;
          this.camera.position.lerp(new THREE.Vector3(target.x + Math.sin(a) * d, target.y + 2.6, target.z + Math.cos(a) * d), Math.min(1, dt * 9));
          this.camera.lookAt(target.x, target.y + 1.2, target.z);
        } else if (cm === 'cinematic') {
          const a = this.elapsed * 0.45;
          this.camera.position.lerp(new THREE.Vector3(target.x + Math.sin(a) * 8.2, target.y + 3.0 + Math.sin(this.elapsed * 0.65) * 0.8, target.z + Math.cos(a) * 8.2), Math.min(1, dt * 6));
          this.camera.lookAt(target.x, target.y + 1.3, target.z);
        } else if (cm === 'overhead') {
          this.camera.position.lerp(new THREE.Vector3(target.x, target.y + 52, target.z + 10), Math.min(1, dt * 7));
          this.camera.lookAt(target.x, target.y, target.z);
        } else {
          // TPP chase cam behind actor
          const back = new THREE.Vector3(Math.sin(target.yaw) * 3.8, 2.1, Math.cos(target.yaw) * 3.8);
          this.camera.position.lerp(new THREE.Vector3(target.x, target.y, target.z).add(back), Math.min(1, dt * 10));
          this.camera.lookAt(target.x - Math.sin(target.yaw) * 6, target.y + 1.4, target.z - Math.cos(target.yaw) * 6);
        }
      }

      if (this.input.consumePress('Escape')) this.exitReplay();
      if (this.input.consumePress('Space') && !this.replayRenderer.isKillCam) this.replayTogglePlay();
      if (done) this.exitReplay();

      this.renderFrame(false);
      this.input.endFrame();
      this.hudTimer += dt;
      if (this.hudTimer >= 0.1) {
        this.hudTimer = 0;
        this.emitHud();
      }
      return;
    }

    if (this.state.phase === 'menu') {
      if (this.spectating && this.observerOnlineMode) {
        this.updateSpectatorCamera(dt);
        this.audio.updateEngine(false, 0, false);
        this.renderFrame(false);
        this.input.endFrame();
        this.hudTimer += dt;
        if (this.hudTimer >= 0.12) {
          this.hudTimer = 0;
          this.emitHud();
        }
        return;
      }
      this.world.update(this.elapsed, dt, this.player.position, this.settings.weather, this.scene, this.sun, this.hemi);
      this.player.rig.root.visible = true;
      this.player.rig.root.position.copy(this.player.position);
      this.player.rig.root.rotation.y = this.previewingCharacter ? 0.15 : -0.25;
      this.player.rig.update(dt, {
        moveSpeed: 0, maxSpeed: 6, stance: 'stand', isGrounded: true,
        isAiming: false, isDropping: false, hasParachute: false, inVehicle: false,
        reloadProgress: 0, recoilKick: 0, dead: false, aimPitch: 0,
      });
      if (this.previewingCharacter) {
        this.camCtrl.updateCharacterPreview(dt, this.player.position);
      } else {
        this.camCtrl.updateMenuOrbit(dt, this.player.position);
      }
      this.renderFrame(true);
      this.input.endFrame();
      return;
    }

    if (this.state.phase === 'paused') {
      // Multiplayer pause safety: keep shared online world ticking even while local menu is open!
      if (this.net.inOnlineMatch && this.net.connected) {
        this.remotes.update(dt);
        this.effects.update(dt);
        this.world.update(this.elapsed, dt, this.player.position, this.settings.weather, this.scene, this.sun, this.hemi);
      }
      this.input.setGameplayActive(false);
      this.renderFrame(true);
      this.input.endFrame();
      return;
    }

    if (this.state.phase === 'victory' || this.state.phase === 'defeat') {
      if (this.spectating) {
        this.updateSpectatorCamera(dt);
      } else {
        this.effects.update(dt);
        this.world.update(this.elapsed, dt, this.player.position, this.settings.weather, this.scene, this.sun, this.hemi);
        this.camCtrl.updateMenuOrbit(dt * 1.4, this.player.position);
      }
      this.audio.updateEngine(false, 0, false);
      this.renderFrame(!this.spectating);
      this.input.endFrame();
      this.hudTimer += dt;
      if (this.hudTimer >= 0.12) {
        this.hudTimer = 0;
        this.emitHud();
      }
      return;
    }

    // --- ACTIVE MATCH SIMULATION ---
    this.state.stats.matchTime += dt;
    this.state.updateKillFeed(dt);

    // Decay gunshot blips
    for (let i = this.gunshotBlips.length - 1; i >= 0; i--) {
      this.gunshotBlips[i].time -= dt;
      if (this.gunshotBlips[i].time <= 0) this.gunshotBlips.splice(i, 1);
    }

    // Periodic Airdrop crate inside next safe zone
    if (!this.airdropSpawned && this.state.stats.matchTime > 48) {
      this.airdropSpawned = true;
      const ax = this.zone.nextCenter.x + (Math.random() - 0.5) * Math.min(45, this.zone.nextRadius * 0.5);
      const az = this.zone.nextCenter.y + (Math.random() - 0.5) * Math.min(45, this.zone.nextRadius * 0.5);
      const crate = this.loot.spawnAirdrop(ax, az);
      this.airdropPos = crate.position.clone();
      this.showToast('SUPPLY AIRDROP MARKED ON MAP!', 4.5);
    }

    // Dynamic World Events (playable 3D crates, convoy vehicles, loot rings & red-zone artillery)
    if (!this.isTraining && !this.isTdm) {
      this.worldEvents.update({
        dt,
        matchTimeSec: this.state.stats.matchTime,
        isOnline: this.net.inOnlineMatch,
        zoneCx: this.zone.nextCenter.x,
        zoneCz: this.zone.nextCenter.y,
        zoneRadius: this.zone.nextRadius,
        playerPos: this.player.position,
        loot: this.loot,
        vehicles: this.vehicles,
        effects: this.effects,
        onEventStarted: (ev) => {
          this.showToast(`LIVE EVENT: ${ev.title}!`, 4.8);
          this.audio.playUI();
        },
        onEventVisited: (ev) => {
          if (this.net.inOnlineMatch) {
            this.net.sendEventInteract(ev.instanceId, 'visit_zone');
          } else {
            this.showToast(`ENTERED ${ev.title} (+${ev.reward.xp} XP BONUS)`, 3.2);
          }
        },
        onEventEnded: (ev) => {
          this.showToast(`EVENT ENDED: ${ev.title}`, 2.8);
        },
        onHazardDamage: (dmg, label) => {
          if (this.player.alive) {
            this.player.health = Math.max(0, this.player.health - dmg);
            // Physical radial blast impulse from the closest high-risk event zone!
            const hzEv = this.worldEvents.activeEvents.find((e) => e.type === 'high_risk_zone');
            if (hzEv) {
              this.player.applyExplosionKnockback(hzEv.x, this.player.position.y, hzEv.z, hzEv.radius, 9.5);
            }
            this.showToast(`${label}: -${dmg} HP!`, 1.8);
            this.player.pitch = Math.min(1.2, this.player.pitch + 0.035);
            this.audio.playExplosion(12);
          }
        },
      });
    }

    // Update shadow camera snapped to shadow-map texel grid to eliminate shadow edge flickering/swimming!
    const frustumSize = this.sun.shadow.camera.right - this.sun.shadow.camera.left;
    const texelSize = frustumSize / Math.max(256, this.sun.shadow.mapSize.x);
    const snapX = Math.round(this.player.position.x / texelSize) * texelSize;
    const snapZ = Math.round(this.player.position.z / texelSize) * texelSize;
    this.sun.target.position.set(snapX, 0, snapZ);
    this.sun.position.set(
      snapX + (this.activeWeather === 'sunset' ? -150 : 120),
      this.activeWeather === 'sunset' ? 75 : 145,
      snapZ - 110
    );

    // Vehicle controls if driving
    let throttle = 0;
    let steer = 0;
    let handbrake = false;
    if (this.player.currentVehicle) {
      if (this.input.isDown('KeyW') || this.input.isDown('ArrowUp')) throttle = 1;
      if (this.input.isDown('KeyS') || this.input.isDown('ArrowDown')) throttle = -1;
      if (this.input.isDown('KeyA') || this.input.isDown('ArrowLeft')) steer = 1;
      if (this.input.isDown('KeyD') || this.input.isDown('ArrowRight')) steer = -1;
      handbrake = this.input.isDown('Space');

      this.audio.updateEngine(
        true,
        this.player.currentVehicle.speed / this.player.currentVehicle.spec.maxSpeed,
        this.player.currentVehicle.type === 'motorcycle',
        handbrake
      );
      if (this.input.consumePress('KeyH')) {
        this.audio.playHorn();
      }
      if (this.input.consumePress('KeyF')) {
        const on = this.vehicles.toggleEngine(this.player.currentVehicle);
        this.audio.playUI();
        this.showToast(on ? 'ENGINE STARTED' : this.player.currentVehicle.fuel <= 0.1 ? 'OUT OF FUEL!' : 'ENGINE STOPPED', 1.4);
      }

      // Ram bots with fast vehicle!
      if (Math.abs(this.player.currentVehicle.speed) > 9) {
        const vp = this.player.currentVehicle.position;
        for (const b of this.bots.bots) {
          if (!b.alive || b.isDropping) continue;
          if (Math.hypot(b.position.x - vp.x, b.position.z - vp.z) < 2.6) {
            this.bots.damageBot(b, 120, false, this.settings.playerName, this.player.currentVehicle.spec.name, this.handleKill);
          }
        }
      }
    } else {
      this.audio.updateEngine(false, 0, false);
    }

    // Update Player + dynamic Hip/ADS/Scope mouse sensitivity mode
    const actInst = this.player.inventory.getActiveWeapon();
    const effAdsFov = actInst ? this.player.inventory.getEffectiveAdsFov(actInst) : 60;
    this.input.setSensitivityMode(
      this.player.isAiming && !this.player.currentVehicle
        ? effAdsFov <= 36
          ? 'scope'
          : 'ads'
        : 'hip'
    );
    this.input.setGameplayActive(!this.mapOpen && !this.inventoryOpen);
    this.player.update(dt, this.input, this.collision, this.audio, () => {
      this.state.phase = 'playing';
      this.showToast('LANDED EMPTY-HANDED — SEARCH BUILDINGS & PRESS E TO LOOT!', 4.2);
    }, { x: this.aircraft.windX, z: this.aircraft.windZ });

    // Update Vehicles using controlled 60 Hz fixed-timestep physics accumulator (FPS-independent!)
    this.vehiclePhysicsStep.advance(dt, (stepDt) => {
      this.vehicles.update(
        stepDt,
        this.player.currentVehicle,
        throttle,
        steer,
        handbrake,
        this.collision,
        this.effects,
        (_spd, pos) => this.audio.playImpact('spark', pos),
        this.getWeatherTractionMult()
      );
    });

    // Interact (E): Exit vehicle / Enter vehicle / Loot item
    if (this.input.consumePress('KeyE') && !this.player.isDropping) {
      this.handleInteract();
    }

    // Fire Mode toggle (B)
    if (this.input.consumePress('KeyB') && !this.player.isDropping && !this.player.currentVehicle) {
      const m = this.player.inventory.cycleFireMode();
      if (m) {
        this.audio.playUI();
        this.showToast(`FIRE MODE: ${m.toUpperCase()}`, 1.2);
      }
    }

    // Smooth TPP Shoulder Switch (X) for left/right corner peeking
    if (this.input.consumePress('KeyX') && !this.player.currentVehicle && this.player.perspective === 'tpp') {
      this.camCtrl.toggleShoulder();
      this.audio.playUI();
      this.showToast(this.camCtrl.shoulderSide === 1 ? 'RIGHT SHOULDER' : 'LEFT SHOULDER', 0.9);
    }

    // Decay stun flash, directional damage indicator & process timed squad revive
    if (this.stunFlash > 0) this.stunFlash = Math.max(0, this.stunFlash - dt * 0.42);
    if (this.damageDirTimer > 0) this.damageDirTimer = Math.max(0, this.damageDirTimer - dt);
    if (this.reviveTargetId) {
      const movedDist = this.player.position.distanceTo(this.reviveStartPos);
      if (movedDist > 0.7 || !this.player.alive || this.localKnocked) {
        this.reviveTargetId = null;
        this.reviveTimer = 0;
        this.showToast('REVIVE CANCELLED', 1.2);
      } else {
        this.reviveTimer += dt;
        if (this.reviveTimer >= this.REVIVE_DURATION) {
          this.net.sendRevive(this.reviveTargetId);
          this.showToast(`REVIVED ${this.reviveTargetName}!`, 2.0);
          this.reviveTargetId = null;
          this.reviveTimer = 0;
        }
      }
    }

    // Frag Grenade (G), Smoke Grenade (Q) & Stun/Flashbang (T)
    if (this.input.consumePress('KeyT') && !this.player.isDropping && !this.player.currentVehicle) {
      this.player.grenadeThrowTimer = 0.45;
      this.player.rig.playAction('grenade_throw');
      const origin = new THREE.Vector3(this.player.position.x, this.player.position.y + 1.5, this.player.position.z);
      this.grenades.throwGrenade(origin, this.camCtrl.lookDir, true, 'stun');
      this.showToast('FLASHBANG OUT!', 1.2);
    }
    if (this.input.consumePress('KeyG') && !this.player.isDropping && !this.player.currentVehicle) {
      if (this.player.inventory.state.grenades > 0) {
        this.player.inventory.state.grenades--;
        this.player.inventory.state.ammo.frag = this.player.inventory.state.grenades;
        this.player.grenadeThrowTimer = 0.45;
        this.player.rig.playAction('grenade_throw');
        const origin = new THREE.Vector3(this.player.position.x, this.player.position.y + 1.5, this.player.position.z);
        this.grenades.throwGrenade(origin, this.camCtrl.lookDir, true, 'frag');
        this.showToast('FRAG OUT!', 1.2);
      } else {
        this.showToast('NO FRAG GRENADES LEFT', 1.4);
      }
    }
    if (this.input.consumePress('KeyQ') && !this.player.isDropping && !this.player.currentVehicle) {
      if (this.player.inventory.state.smokes > 0) {
        this.player.inventory.state.smokes--;
        this.player.inventory.state.ammo.smoke = this.player.inventory.state.smokes;
        this.player.grenadeThrowTimer = 0.45;
        this.player.rig.playAction('grenade_throw');
        const origin = new THREE.Vector3(this.player.position.x, this.player.position.y + 1.5, this.player.position.z);
        this.grenades.throwGrenade(origin, this.camCtrl.lookDir, true, 'smoke');
        this.showToast('SMOKE OUT!', 1.2);
      } else {
        this.showToast('NO SMOKE GRENADES LEFT', 1.4);
      }
    }

    // NOTE: Manual looting enforced! Player MUST press E near weapons, ammo, and items.

    // Fuel Station auto-refuel when driving near (-18, 145)
    if (this.player.currentVehicle && Math.hypot(this.player.currentVehicle.position.x + 18, this.player.currentVehicle.position.z - 145) < 13) {
      const v = this.player.currentVehicle;
      if (v.fuel < v.spec.maxFuel) {
        v.fuel = Math.min(v.spec.maxFuel, v.fuel + dt * 28);
        if (!this.toastMsg) this.showToast('REFUELING AT FUEL STATION...', 0.8);
      }
    }

    // Update Camera (uses equipped scope FOV!)
    const activeInst = this.player.inventory.getActiveWeapon();
    const activeWep = WEAPONS[this.player.getCurrentWeaponId()];
    const activeAdsFov = activeInst ? this.player.inventory.getEffectiveAdsFov(activeInst) : activeWep.adsFov;
    this.camCtrl.update(dt, {
      position: this.player.position,
      yaw: this.player.yaw,
      pitch: this.player.pitch,
      stance: this.player.stance,
      perspective: this.player.perspective,
      isAiming: this.player.isAiming,
      adsFov: activeAdsFov,
      isDropping: this.player.isDropping,
      hasParachute: this.player.hasParachute,
      inVehicle: !!this.player.currentVehicle,
      vehicleSpeedRatio: this.player.currentVehicle
        ? this.player.currentVehicle.speed / this.player.currentVehicle.spec.maxSpeed
        : 0,
      shake: this.player.screenShake,
      moveSpeed: Math.hypot(this.player.velocity.x, this.player.velocity.z),
      isSprinting: this.player.isSprinting,
      landingImpact: this.player.landingImpact,
      baseFov: this.settings.fov ?? 66,
      headBobEnabled: this.settings.headBob ?? true,
      cameraShakeEnabled: this.settings.cameraShake ?? true,
    });

    // Subtle indoor/outdoor eye-adaptation exposure shift (zero GC allocs!)
    this._expOrigin.set(this.player.position.x, this.player.position.y + 1.4, this.player.position.z);
    const upHit = this.collision.raycastWorld(this._expOrigin, this._expUp, 5.5, true);
    const targetExp = upHit.hit ? 1.26 : this.activeWeather === 'night' ? 1.22 : 1.12;
    this.renderer.toneMappingExposure += (targetExp - this.renderer.toneMappingExposure) * (1 - Math.exp(-3.5 * dt));

    // Player Shooting (Left Mouse — supports AUTO, BURST, and SINGLE fire modes!)
    if (!this.player.isDropping && !this.player.currentVehicle && this.input.pointerLocked && !this.mapOpen && !this.inventoryOpen && activeInst) {
      if (this.player.burstRemaining > 0) {
        this.player.burstTimer -= dt;
        if (this.player.burstTimer <= 0 && this.player.reloadTimer <= 0) {
          this.firePlayerWeapon();
          this.player.burstRemaining--;
          this.player.burstTimer = 0.08;
        }
      } else {
        const wantsFire = activeInst.fireMode === 'auto' ? this.input.mouseDownLeft : this.input.consumeLeftClick();
        if (wantsFire && this.player.fireCooldown <= 0 && this.player.reloadTimer <= 0) {
          this.firePlayerWeapon();
          if (activeInst.fireMode === 'burst') {
            this.player.burstRemaining = 2;
            this.player.burstTimer = 0.08;
          }
        }
      }
    }

    // Update Safe Zone + warning audio cue
    if (!this.isTraining) {
      this.zone.update(dt);
    } else {
      this.training.update(dt, this.elapsed);
      const origin = this.player.position.clone().add(new THREE.Vector3(0, 1.45, 0));
      this.training.updateTrajectoryArc(
        origin,
        this.camCtrl.lookDir,
        this.training.config.showTrajectory && !this.player.currentVehicle && !this.trainingMenuOpen,
        this.trainingGrenadePreview
      );
    }
    const isOutNow = this.player.alive && !this.player.isDropping && this.zone.isOutside(this.player.position.x, this.player.position.z);
    if (isOutNow && !this.prevOutsideZone) {
      this.audio.playZoneWarning();
      this.showToast('WARNING: OUTSIDE SAFE ZONE!', 2.6);
    }
    this.prevOutsideZone = isOutNow;
    if (isOutNow) {
      this.player.health = Math.max(0, this.player.health - this.zone.dps * dt);
      this.player.damageFlash = Math.max(this.player.damageFlash, 0.25);
      if (this.player.health <= 0) {
        this.player.alive = false;
        this.state.stats.causeOfDeath = 'BLUE ZONE';
      }
    }

    // Update Loot, Bots, Grenades, Effects, World
    this.loot.update(dt, this.player.position);
    this.grenades.update(dt, this.collision, this.effects, this.audio, this.player.position, (pos, fromPlayer, kind) => {
      if (kind === 'stun') {
        const pd = this.player.position.distanceTo(pos);
        if (pd < 15 && this.player.alive) {
          this.stunFlash = Math.min(1, 1.15 - pd / 15);
          this.audio.playFlashRing(this.stunFlash);
          this.showToast('FLASHBANGED!', 1.8);
        }
        return;
      }
      const blastRadius = 11.5;
      // Explosive destruction: shatter nearby glass windows & damage crates/barrels!
      for (const wr of this.world.shatterWindowsInRadius(pos, blastRadius)) {
        this.net.sendEnvDestroy(wr.id);
      }
      for (const pr of this.world.damageDestructibleNear(pos, 140, blastRadius)) {
        this.net.sendEnvDestroy(pr.id);
        if (pr.exploded) {
          this.effects.spawnExplosion(pr.pos);
          this.audio.playExplosion(pr.pos.distanceTo(this.player.position));
          this.player.applyExplosionKnockback(pr.pos.x, pr.pos.y, pr.pos.z, 11, 13);
        }
      }
      // Real radial knockback impulse from frag grenade blast!
      this.player.applyExplosionKnockback(pos.x, pos.y, pos.z, blastRadius, 14);
      // Damage bots
      for (const b of this.bots.bots) {
        if (!b.alive) continue;
        const d = b.position.distanceTo(pos);
        if (d < blastRadius) {
          const dmg = 135 * (1 - d / blastRadius);
          this.bots.damageBot(b, dmg, false, fromPlayer ? this.settings.playerName : 'GRENADE', 'FRAG', this.handleKill);
        }
      }
      // Damage player if too close
      const pd = this.player.position.distanceTo(pos);
      if (pd < blastRadius && this.player.alive) {
        const dmg = 95 * (1 - pd / blastRadius);
        this.player.takeDamage(dmg, false, this.audio);
        const dx = pos.x - this.player.position.x;
        const dz = pos.z - this.player.position.z;
        this.damageDirAngle = Math.atan2(-dx, -dz) - this.player.yaw;
        this.damageDirTimer = 1.3;
        if (!this.player.alive) this.state.stats.causeOfDeath = 'FRAG GRENADE';
      }
    });

    if (this.state.phase !== 'dropping') {
      this.bots.update(
        dt,
        this.settings.difficulty,
        this.player.position,
        this.player.alive,
        this.player.stance,
        this.zone,
        this.collision,
        this.effects,
        this.audio,
        (rawDmg, isHeadshot, botName, weaponName) => {
          if (this.player.currentVehicle) {
            this.vehicles.damageVehicle(this.player.currentVehicle, rawDmg * 0.9, this.effects, (pos) => {
              this.audio.playExplosion(pos.distanceTo(this.player.position));
              this.player.takeDamage(65, false, this.audio);
              this.player.currentVehicle = null;
            });
            return;
          }
          this.player.takeDamage(rawDmg, isHeadshot, this.audio);
          // Cancel active revive if hit & compute exact incoming damage direction arc!
          if (this.reviveTargetId) {
            this.reviveTargetId = null;
            this.reviveTimer = 0;
            this.showToast('REVIVE INTERRUPTED!', 1.2);
          }
          const attacker = this.bots.bots.find((x) => x.name === botName);
          if (attacker) {
            const dx = attacker.position.x - this.player.position.x;
            const dz = attacker.position.z - this.player.position.z;
            this.damageDirAngle = Math.atan2(-dx, -dz) - this.player.yaw;
            this.damageDirTimer = 1.35;
          }
          if (!this.player.alive) {
            this.state.stats.causeOfDeath = `${botName} (${weaponName})`;
            this.handleKill(botName, this.settings.playerName, weaponName, isHeadshot);
          }
        },
        this.handleKill,
        (a, b) => this.grenades.isPointObscuredBySmoke(a, b),
        this.loot,
        { pos: this.aircraft.position, progress: this.aircraft.progress, active: this.aircraft.active },
        (origin, dir) => {
          this.grenades.throwGrenade(origin, dir, false, 'frag');
        },
        this.getWeatherVisibilityMult()
      );
    }

    // Dynamic weather transitions mid-match when Weather === 'dynamic'
    if (this.settings.weather === 'dynamic') {
      this.weatherShiftTimer -= dt;
      if (this.weatherShiftTimer <= 0) {
        this.weatherShiftTimer = 42 + Math.random() * 28;
        const nextW = this.pickDynamicWeather();
        this.activeWeather = nextW;
        this.world.setWeatherVisuals(nextW, this.scene, this.sun, this.hemi);
        this.showToast(`WEATHER SHIFT: ${nextW.replace('_', ' ').toUpperCase()}`, 2.4);
      }
    } else {
      this.activeWeather = this.settings.weather;
    }

    this.effects.update(dt);
    this.world.update(this.elapsed, dt, this.player.position, this.activeWeather, this.scene, this.sun, this.hemi);
    this.remotes.update(dt);

    // Update 3D HRTF Audio Listener + dynamic outdoor/indoor/river/forest/storm ambience!
    this.audio.updateListener(this.camera.position, this.camCtrl.lookDir, new THREE.Vector3(0, 1, 0));
    this.audio.setMenuMusicActive(false);
    const distRiver = Math.abs(this.player.position.x - getRiverCenterX(this.player.position.z)) - getRiverHalfWidth(this.player.position.z);
    const nearRiverRatio = Math.max(0, Math.min(1, 1 - distRiver / 42));
    const ceilCheck = this.collision.raycastWorld(
      new THREE.Vector3(this.player.position.x, this.player.position.y + 1.4, this.player.position.z),
      new THREE.Vector3(0, 1, 0),
      8,
      true
    );
    this.audio.updateEnvironment(dt, {
      weather: this.settings.weather,
      nearRiverRatio,
      indoors: ceilCheck.hit && ceilCheck.distance < 7.5,
    });

    // Send 20 Hz local state snapshot when connected to an online match
    if (this.net.inOnlineMatch && this.net.connected) {
      this.netSyncTimer += dt;
      if (this.netSyncTimer >= 0.05) {
        this.netSyncTimer = 0;
        const hSpd = Math.hypot(this.player.velocity.x, this.player.velocity.z);
        const fx = -Math.sin(this.player.yaw), fz = -Math.cos(this.player.yaw);
        const rx = Math.cos(this.player.yaw), rz = -Math.sin(this.player.yaw);
        const inv = hSpd > 0.1 ? 1 / hSpd : 0;
        this.net.sendStateUpdate({
          x: this.player.position.x,
          y: this.player.position.y,
          z: this.player.position.z,
          yaw: this.player.yaw,
          pitch: this.player.pitch,
          stance: this.localKnocked ? 'prone' : this.player.stance,
          moveSpeed: hSpd,
          forwardRatio: (this.player.velocity.x * fx + this.player.velocity.z * fz) * inv,
          strafeRatio: (this.player.velocity.x * rx + this.player.velocity.z * rz) * inv,
          isAiming: this.player.isAiming,
          isDropping: this.player.isDropping,
          hasParachute: this.player.hasParachute,
          unarmed: this.player.inventory.isUnarmed(),
          weaponId: this.player.getCurrentWeaponId(),
          inVehicle: !!this.player.currentVehicle,
        });
      }
    }

    // Record compact periodic snapshot for Replay & Kill Cam (BR matches only, never Training)
    if (!this.isTraining && this.replayRecorder.recording) {
      const charIdx = (id: string) => Math.max(0, CHARACTER_PRESETS.findIndex((c) => c.id === id));
      const actors: ActorTuple[] = [
        [
          this.settings.playerName,
          charIdx(this.settings.selectedCharacterId),
          this.player.position.x,
          this.player.position.y,
          this.player.position.z,
          this.player.yaw,
          this.player.pitch,
          stanceToCode(this.player.stance),
          Math.hypot(this.player.velocity.x, this.player.velocity.z),
          this.player.health,
          (this.player.alive ? 1 : 0) |
            (this.player.isAiming ? 2 : 0) |
            (this.player.isDropping ? 4 : 0) |
            (this.player.hasParachute ? 8 : 0) |
            (this.player.currentVehicle ? 16 : 0) |
            (this.player.inventory.isUnarmed() ? 32 : 0),
          this.player.getCurrentWeaponId(),
        ],
      ];
      for (const b of this.bots.bots) {
        actors.push([
          b.name,
          b.id % CHARACTER_PRESETS.length,
          b.position.x,
          b.position.y,
          b.position.z,
          b.yaw,
          0,
          stanceToCode(b.stance),
          b.alive ? 3.5 : 0,
          b.health,
          (b.alive ? 1 : 0) | (b.isDropping ? 4 : 0) | (b.hasParachute ? 8 : 0) | (!b.hasWeapon ? 32 : 0),
          b.weaponId,
        ]);
      }
      const vehTuples: VehicleTuple[] = this.vehicles.vehicles.map((v, vi) => [
        vi, v.position.x, v.position.y, v.position.z, v.yaw, v.health,
      ]);
      this.replayRecorder.sampleFrame(
        this.state.stats.matchTime,
        dt,
        actors,
        [
          this.zone.currentCenter.x, this.zone.currentCenter.y, this.zone.currentRadius,
          this.zone.nextCenter.x, this.zone.nextCenter.y, this.zone.nextRadius,
        ],
        vehTuples,
        this.player.position.x,
        this.player.position.z
      );
    }

    // Check match end conditions
    const botsAlive = this.bots.getAliveCount();
    const remotesAlive = this.net.inOnlineMatch ? this.remotes.getAliveCount() : 0;
    this.state.stats.alive = botsAlive + remotesAlive + (this.player.alive ? 1 : 0);
    this.state.stats.distanceTraveled = this.player.distanceTraveled;

    if (this.isTdm) {
      this.tdmTimeLeft = Math.max(0, this.tdmTimeLeft - dt);
      if (!this.player.alive && this.state.phase === 'playing') {
        this.tdmRedScore++;
        this.player.alive = true;
        this.player.health = 100;
        const rx = -28 + (Math.random() - 0.5) * 8;
        const rz = 12 + (Math.random() - 0.5) * 8;
        this.player.position.set(rx, getWalkableGroundHeight(rx, rz), rz);
        this.player.velocity.set(0, 0, 0);
        this.showToast('RESPAWNED AT BLUE BASE!', 1.8);
      }
      if (this.tdmTimeLeft <= 0 || this.tdmBlueScore >= this.tdmTargetScore || this.tdmRedScore >= this.tdmTargetScore) {
        const won = this.tdmBlueScore >= this.tdmRedScore;
        this.state.stats.placement = won ? 1 : 2;
        this.state.phase = won ? 'victory' : 'defeat';
        this.input.releaseLock();
        this.showToast(`TDM OVER — BLUE ${this.tdmBlueScore} : ${this.tdmRedScore} RED`, 4.5);
        this.emitHud();
      }
    } else if (this.isTraining && !this.player.alive) {
      this.player.alive = true;
      this.player.health = 100;
      this.showToast('HEALTH RESTORED (TRAINING MODE)', 1.5);
    } else if (!this.player.alive) {
      this.state.stats.placement = botsAlive + remotesAlive + 1;
      if (!this.isTraining) {
        const res = this.progression.recordMatch(this.state.stats.placement, this.state.stats.total, this.state.stats.kills, this.state.stats.damageDealt, this.state.stats.matchTime);
        if (res.leveledUp) this.showToast(`LEVEL UP! NOW LV.${this.progression.profile.level}`, 3.5);
        this.replayRecorder.finalize(this.state.stats.placement, this.state.stats.kills, this.state.stats.damageDealt, false);
      }
      this.state.phase = 'defeat';
      this.input.releaseLock();
      this.audio.updateEngine(false, 0, false);
      this.emitHud();
    } else if (!this.isTdm && !this.isTraining && botsAlive === 0 && (!this.net.inOnlineMatch || remotesAlive === 0)) {
      this.state.stats.placement = 1;
      if (!this.isTraining) {
        const res = this.progression.recordMatch(1, this.state.stats.total, this.state.stats.kills, this.state.stats.damageDealt, this.state.stats.matchTime);
        if (res.leveledUp) this.showToast(`LEVEL UP! NOW LV.${this.progression.profile.level}`, 3.5);
        this.replayRecorder.finalize(1, this.state.stats.kills, this.state.stats.damageDealt, true);
      }
      this.state.phase = 'victory';
      this.audio.playKillChime();
      this.input.releaseLock();
      this.audio.updateEngine(false, 0, false);
      this.emitHud();
    }

    this.renderFrame(false);
    this.input.endFrame();

    // Throttle HUD DOM updates (~20Hz) for ultra-smooth FPS
    this.hudTimer += dt;
    if (this.hudTimer >= 0.05) {
      this.hudTimer = 0;
      this.emitHud();
    }
  };

  private handleKill = (killer: string, victim: string, weapon: string, headshot: boolean): void => {
    this.state.pushKill(killer, victim, weapon, headshot, this.settings.playerName);
    const deadBot = this.bots.bots.find((b) => b.name === victim && !b.alive);
    const kBot = this.bots.bots.find((b) => b.name === killer);
    const kp = killer === this.settings.playerName ? this.player.position : kBot?.position;
    const vp = victim === this.settings.playerName ? this.player.position : deadBot?.position;
    const dist = kp && vp ? Math.round(kp.distanceTo(vp)) : 0;
    this.replayRecorder.logEvent({
      t: this.state.stats.matchTime,
      kind: 'kill',
      actor: killer,
      target: victim,
      weapon,
      headshot,
      x: vp?.x ?? 0,
      y: vp?.y ?? 0,
      z: vp?.z ?? 0,
      value: dist,
    });
    if (victim === this.settings.playerName) {
      this.lastKillCamKiller = killer;
      this.lastKillCamWeapon = weapon;
      this.lastKillCamTime = this.state.stats.matchTime;
    }
    if (deadBot) {
      if (this.isTdm) {
        this.tdmBlueScore++;
        window.setTimeout(() => {
          if (!this.isTdm || this.state.phase !== 'playing') return;
          deadBot.alive = true;
          deadBot.health = 100;
          const bx = 22 + (Math.random() - 0.5) * 12;
          const bz = -12 + (Math.random() - 0.5) * 12;
          deadBot.position.set(bx, getWalkableGroundHeight(bx, bz), bz);
          deadBot.ammoInMag = 30;
          deadBot.reserveAmmo = 180;
          if (deadBot.rig) deadBot.rig.root.visible = true;
        }, 2200);
      } else {
        this.loot.spawnDeathBox(deadBot.position, victim, deadBot.weaponId);
      }
    }
    if (killer === this.settings.playerName && victim !== this.settings.playerName) {
      this.state.stats.kills++;
      this.audio.playKillChime();
      this.showToast(`ELIMINATED ${victim}${headshot ? ' • HEADSHOT' : ''}`, 2.4);
    }
  };

  private handleInteract(): void {
    // Exit vehicle safely (checks walls, rocks & buildings so player never clips inside!)
    if (this.player.currentVehicle) {
      const v = this.player.currentVehicle;
      v.driverIsPlayer = false;
      const safePos = this.vehicles.findSafeExitPosition(v, this.collision);
      this.player.position.set(
        THREE.MathUtils.clamp(safePos.x, -WORLD_HALF + 6, WORLD_HALF - 6),
        safePos.y,
        THREE.MathUtils.clamp(safePos.z, -WORLD_HALF + 6, WORLD_HALF - 6)
      );
      this.player.currentVehicle = null;
      this.audio.playUI();
      this.showToast(`EXITED ${v.spec.name.toUpperCase()}`, 1.4);
      return;
    }

    // Timed Revive for knocked online teammate (5.0s channel, cancelled on move or damage!)
    if (this.net.inOnlineMatch) {
      const localTeam = this.net.getLocalPlayer()?.team ?? 1;
      const downed = this.remotes.findKnockedTeammateNear(this.player.position, localTeam, this.net.roomMode === 'solo', 4.0);
      if (downed) {
        this.reviveTargetId = downed.id;
        this.reviveTargetName = downed.name;
        this.reviveTimer = 0;
        this.reviveStartPos.copy(this.player.position);
        this.showToast(`HOLD STILL — REVIVING ${downed.name} (5s)...`, 1.8);
        return;
      }
    }

    // Loot first if very close
    const nearLoot = this.loot.findNearest(this.player.position, 3.2);
    if (nearLoot) {
      this.collectLoot(nearLoot);
      return;
    }

    // Enter nearest vehicle
    const nearVeh = this.vehicles.findNearest(this.player.position, 5.2);
    if (nearVeh) {
      this.player.currentVehicle = nearVeh;
      nearVeh.driverIsPlayer = true;
      this.audio.playUI();
      this.showToast(`DRIVING ${nearVeh.spec.name.toUpperCase()} • E TO EXIT`, 2.2);
    }
  }

  private collectLoot(item: NonNullable<ReturnType<LootManager['findNearest']>>): void {
    if (item.isAirdrop) {
      this.player.inventory.pickupWeapon('m249');
      this.player.inventory.addAmmo('5.56mm', 100);
      this.player.inventory.equipArmor(3);
      this.player.inventory.equipHelmet(3);
      this.player.inventory.equipBackpack(3);
      this.player.inventory.state.medkits += 2;
      this.player.inventory.state.spareScopes.push('8x');
      this.player.inventory.state.spareSuppressors += 1;
      this.player.inventory.state.spareExtMags += 1;
      this.player.rig.setWeapon(this.player.getCurrentWeaponId());
      const activeA = this.player.inventory.getActiveWeapon();
      if (activeA) this.player.rig.setWeaponAttachments(activeA.attachments);
      this.showToast(`${item.label}: RARE WEAPON + 8X + LV.3 GEAR!`, 3.6);
      this.airdropPos = null;
      const matchEvt = this.worldEvents.activeEvents.find(
        (ev) => ev.state === 'active' && Math.hypot(ev.x - item.position.x, ev.z - item.position.z) < 16
      );
      if (matchEvt) {
        if (this.net.inOnlineMatch) {
          this.net.sendEventInteract(matchEvt.instanceId, matchEvt.type === 'supply_drop' ? 'supply_drop' : 'collect_loot');
        } else {
          this.worldEvents.endEvent(matchEvt.instanceId, 'claimed');
          this.progression.profile.bp += matchEvt.reward.bp;
          this.progression.addXp(matchEvt.reward.xp);
          this.showToast(`${matchEvt.title} CLAIMED: +${matchEvt.reward.xp} XP • +${matchEvt.reward.bp} BP`, 3.4);
        }
      }
    } else if (item.kind === 'deathbox') {
      if (item.weaponId) {
        this.player.inventory.addAmmo(WEAPONS[item.weaponId].ammoType, 30);
      }
      this.player.inventory.state.firstAids++;
      this.player.inventory.state.energyDrinks++;
      this.player.inventory.state.bandages += 2;
      this.player.inventory.state.spareExtMags++;
      this.showToast(`LOOTED ${item.label}`, 2.2);
    } else if (item.kind === 'weapon' && item.weaponId) {
      const name = this.player.inventory.pickupWeapon(item.weaponId);
      this.player.rig.setWeapon(this.player.getCurrentWeaponId());
      this.player.rig.setWeaponSkin(this.progression.profile.equippedSkin);
      const activeW = this.player.inventory.getActiveWeapon();
      if (activeW) this.player.rig.setWeaponAttachments(activeW.attachments);
      if (this.net.inOnlineMatch) {
        this.net.sendPickup(String(item.id), 'weapon', { weaponId: item.weaponId, x: item.position.x, z: item.position.z });
      }
      this.showToast(`EQUIPPED ${name}`, 1.8);
    } else if (item.kind === 'ammo' && item.ammoType) {
      this.player.inventory.addAmmo(item.ammoType, item.amount);
      this.showToast(`+${item.amount} ${item.ammoType}`, 1.5);
    } else if (item.kind === 'medkit') {
      this.player.inventory.state.medkits += item.amount;
      this.showToast(`+1 MEDKIT`, 1.5);
    } else if (item.kind === 'firstaid') {
      this.player.inventory.state.firstAids += item.amount;
      this.showToast(`+1 FIRST AID KIT`, 1.5);
    } else if (item.kind === 'bandage') {
      this.player.inventory.state.bandages += item.amount;
      this.showToast(`+${item.amount} BANDAGES`, 1.5);
    } else if (item.kind === 'energydrink') {
      this.player.inventory.state.energyDrinks += item.amount;
      this.showToast(`+1 ENERGY DRINK`, 1.5);
    } else if (item.kind === 'painkiller') {
      this.player.inventory.state.painkillers += item.amount;
      this.showToast(`+1 PAINKILLER`, 1.5);
    } else if (item.kind === 'armor' && item.level) {
      this.player.inventory.equipArmor(item.level);
      if (this.net.inOnlineMatch) this.net.sendPickup(String(item.id), 'armor', { level: item.level, x: item.position.x, z: item.position.z });
      this.showToast(`EQUIPPED VEST LV.${item.level}`, 1.6);
    } else if (item.kind === 'helmet' && item.level) {
      this.player.inventory.equipHelmet(item.level);
      this.showToast(`EQUIPPED HELMET LV.${item.level}`, 1.6);
    } else if (item.kind === 'backpack' && item.level) {
      this.player.inventory.equipBackpack(item.level);
      this.showToast(`EQUIPPED BACKPACK LV.${item.level}`, 1.8);
    } else if (item.kind === 'scope' && item.scopeType) {
      this.player.inventory.state.spareScopes.push(item.scopeType);
      if (this.net.inOnlineMatch) this.net.sendPickup(String(item.id), 'attachment', { attachment: item.scopeType, x: item.position.x, z: item.position.z });
      this.showToast(`COLLECTED ${SCOPE_CONFIG[item.scopeType].label} (TAB TO EQUIP)`, 2.0);
    } else if (item.kind === 'suppressor') {
      this.player.inventory.state.spareSuppressors++;
      if (this.net.inOnlineMatch) this.net.sendPickup(String(item.id), 'attachment', { attachment: 'suppressor', x: item.position.x, z: item.position.z });
      this.showToast(`COLLECTED SUPPRESSOR (TAB TO EQUIP)`, 2.0);
    } else if (item.kind === 'extmag') {
      this.player.inventory.state.spareExtMags++;
      if (this.net.inOnlineMatch) this.net.sendPickup(String(item.id), 'attachment', { attachment: 'extmag', x: item.position.x, z: item.position.z });
      this.showToast(`COLLECTED EXTENDED MAG (TAB TO EQUIP)`, 2.0);
    } else if (item.kind === 'grenade') {
      this.player.inventory.addAmmo('frag', item.amount);
      this.showToast(`+1 FRAG GRENADE`, 1.5);
    } else if (item.kind === 'smoke') {
      this.player.inventory.addAmmo('smoke', item.amount);
      this.showToast(`+1 SMOKE GRENADE`, 1.5);
    }
    this.loot.collect(item);
    this.player.rig.playAction('pickup');
    this.audio.playPickup();
  }

  private firePlayerWeapon(): void {
    const inst = this.player.inventory.getActiveWeapon();
    if (!inst) return;
    const def = WEAPONS[inst.id];
    if (def.category !== 'melee') {
      if (inst.mag <= 0) {
        this.audio.playEmptyClick();
        if (this.isTraining) this.training.stats.lastReloadSec = def.reloadTime;
        this.player.startReload(this.audio);
        return;
      }
      inst.mag--;
    }
    this.player.fireCooldown = 1 / def.fireRate;
    this.player.recoilKick = 1.0;
    this.player.screenShake = Math.min(0.65, this.player.screenShake + (def.category === 'sniper' || def.category === 'shotgun' ? 0.42 : 0.14));
    this.player.healTimer = 0;
    this.player.healKind = null;
    this.state.stats.shotsFired++;
    if (this.isTraining) {
      this.training.stats.shotsFired++;
    }

    // Sync live 3D weapon attachments + muzzle flash + shell casing ejection + smoke wisp!
    const effStats = computeEffectiveWeaponStats(def.id, inst.attachments);
    const isMelee = def.category === 'melee';
    const isSupp = effStats.suppressed;
    this.player.rig.setWeaponAttachments(inst.attachments);
    this.player.rig.playAction('shoot');
    const muzzleWorld = this.player.rig.getMuzzleWorldPosition(new THREE.Vector3());
    if (!effStats.flashHidden && !isMelee) {
      this.player.rig.triggerMuzzleFlash();
      this.muzzleLight.position.copy(muzzleWorld);
      this.muzzleLight.intensity = def.category === 'sniper' || def.category === 'shotgun' ? 11.5 : 8.5;
      this.muzzleLightTimer = 0.065;
    }
    if (!isMelee) {
      this.effects.spawnSmokePuff(muzzleWorld);
      const rightDir = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.player.yaw);
      const ejectOrigin = this.player.rig.weaponAnchor.getWorldPosition(new THREE.Vector3()).addScaledVector(rightDir, 0.06);
      this.effects.spawnShellCasing(ejectOrigin, rightDir, this.player.position.y);
      this.audio.playGunshot(def.id, 0, isSupp);
      if (Math.random() < 0.5) {
        const shellSurf = isBridgeDeckAt(this.player.position.x, this.player.position.z) ? 'metal' : 'concrete';
        window.setTimeout(() => this.audio.playShellBounce(shellSurf), 320 + Math.random() * 140);
      }
      this.bots.notifyGunshot(this.player.position, isSupp ? 38 : 115);
      this.gunshotBlips.push({ x: this.player.position.x, z: this.player.position.z, time: 1.5 });
    } else {
      this.audio.playUI();
    }

    // Compute exact ray through screen center crosshair (with scope precision + bullet drop!)
    const rayOrigin = this.camera.position.clone();
    const baseDir = this.camCtrl.lookDir.clone();
    const muzzle = this.player.perspective === 'tpp'
      ? this.player.rig.getMuzzleWorldPosition(new THREE.Vector3())
      : rayOrigin.clone().addScaledVector(baseDir, 0.5).add(new THREE.Vector3(0, -0.15, 0));

    const moving = Math.hypot(this.player.velocity.x, this.player.velocity.z) > 1.2;
    const spread = (this.player.isAiming ? def.spreadAds * effStats.adsSpreadMult : def.spreadHip * effStats.hipSpreadMult) * (moving ? def.spreadMoveMult : 1);

    let hitAny = false;
    let headshotAny = false;
    let remoteEndPoint: THREE.Vector3 | null = null;
    const localTeam = this.net.getLocalPlayer()?.team ?? 1;

    for (let p = 0; p < def.pellets; p++) {
      const dir = applySpread(baseDir, spread);
      const worldHit = collisionRayFast(this.collision, rayOrigin, dir, def.range);
      let bestDist = worldHit.distance;
      let hitBot: typeof this.bots.bots[number] | null = null;
      let hitRemoteId: string | null = null;
      let hitTarget: ReturnType<TrainingGroundManager['raycastTarget']>['target'] = null;
      let hitPoint = worldHit.point;
      let isHeadshot = false;
      let isLimb = false;

      // Test against Training Ground steel/headshot targets
      if (this.isTraining) {
        const th = this.training.raycastTarget(rayOrigin, dir, bestDist);
        if (th.hit && th.target && th.distance < bestDist) {
          bestDist = th.distance;
          hitTarget = th.target;
          hitPoint = th.point;
          isHeadshot = th.headshot;
        }
      }

      // Test against online human opponents (authoritative damage validated by server!)
      if (this.net.inOnlineMatch) {
        const rh = this.remotes.raycastShot(rayOrigin, dir, bestDist, localTeam, this.net.roomMode === 'solo');
        if (rh && rh.hit && rh.distance < bestDist) {
          bestDist = rh.distance;
          hitRemoteId = rh.id;
          hitPoint = rh.point;
          isHeadshot = rh.headshot;
          isLimb = rh.limb;
        }
      }

      // Test against all live bots (accounting for subtle long-range bullet drop)
      for (const b of this.bots.bots) {
        if (!b.alive) continue;
        const approxDist = rayOrigin.distanceTo(b.position);
        const dropY = approxDist > 75 ? (approxDist - 75) * 0.0022 * def.bulletDrop : 0;
        const bH = b.stance === 'prone' ? 0.65 : b.stance === 'crouch' ? 1.28 : 1.82;
        const adjustedOrigin = dropY > 0 ? new THREE.Vector3(rayOrigin.x, rayOrigin.y - dropY, rayOrigin.z) : rayOrigin;
        const res = rayHitCharacter(adjustedOrigin, dir, bestDist, b.position, bH, 0.58);
        if (res.hit && res.distance < bestDist) {
          bestDist = res.distance;
          hitBot = b;
          hitRemoteId = null;
          hitPoint = res.point;
          isHeadshot = res.headshot;
          isLimb = res.limb;
        }
      }

      remoteEndPoint = hitPoint;
      if (!isMelee) {
        this.effects.spawnTracer(muzzle, hitPoint, isSupp ? 0x94a3b8 : 0xffe9a6);
      }

      if (hitTarget) {
        hitAny = true;
        if (isHeadshot) headshotAny = true;
        const dmg = getWeaponDamageWithFalloff(def.id, bestDist, isHeadshot, false);
        const res = this.training.applyHit(hitTarget, dmg, isHeadshot, bestDist);
        this.effects.spawnImpact(hitPoint, 'spark');
        this.audio.playImpact('spark', hitPoint);
        this.training.recordImpact(hitPoint);
        this.showToast(
          `${this.training.stats.lastHitLabel}${res.downed ? ' • TARGET DOWN!' : ''}`,
          1.2
        );
      } else if (hitRemoteId) {
        hitAny = true;
        if (isHeadshot) headshotAny = true;
        this.effects.spawnImpact(hitPoint, 'blood');
        this.audio.playImpact('blood', hitPoint);
        this.net.sendHitClaim(hitRemoteId, def.id, isHeadshot, isLimb);
      } else if (hitBot) {
        hitAny = true;
        if (isHeadshot) headshotAny = true;
        const dmg = getWeaponDamageWithFalloff(def.id, bestDist, isHeadshot, isLimb);
        const res = this.bots.damageBot(hitBot, dmg, isHeadshot, this.settings.playerName, def.shortName, this.handleKill);
        this.state.stats.damageDealt += Math.round(res.dealt);
        this.effects.spawnImpact(hitPoint, 'blood');
        this.audio.playImpact('blood', hitPoint);
      } else if (worldHit.hit) {
        const hitMat = mapCollisionTagToMaterial(worldHit.tag, worldHit.surface);
        const effMat = hitMat === 'metal' || hitMat === 'wood' || hitMat === 'glass' || hitMat === 'brick' || hitMat === 'concrete'
          ? hitMat
          : worldHit.surface === 'wall' ? 'concrete' : 'dirt';
        this.effects.spawnImpactByMaterial(hitPoint, worldHit.normal, effMat);
        this.audio.playImpact(effMat === 'metal' ? 'spark' : 'dirt', hitPoint);
        if (worldHit.surface === 'wall' && !isMelee) {
          this.effects.spawnBulletHole(hitPoint, worldHit.normal, effMat);
        }
        // Check vehicle body-part gunfire damage before world penetration!
        const vehHit = !isMelee ? this.vehicles.raycastVehicles(rayOrigin, dir, bestDist) : null;
        if (vehHit && vehHit.vehicle !== this.player.currentVehicle) {
          const partMult = vehiclePartDamageMult(vehHit.part);
          this.vehicles.damageVehicle(vehHit.vehicle, def.damage * partMult, this.effects, (ep) => {
            this.effects.spawnExplosion(ep);
            this.audio.playExplosion(ep.distanceTo(this.player.position));
            this.player.applyExplosionKnockback(ep.x, ep.y, ep.z, 13, 15);
          }, 'bullet');
          const vNorm = dir.clone().negate();
          this.effects.spawnImpactByMaterial(vehHit.point, vNorm, vehHit.part === 'glass' ? 'glass' : 'vehicle');
          this.effects.spawnBulletHole(vehHit.point, vNorm, vehHit.part === 'glass' ? 'glass' : 'vehicle');
        }
        // Real material-based bullet penetration through wood crates, thin metal & glass!
        if (!isMelee && worldHit.surface === 'wall') {
          const pen = computePenetration({
            weaponId: def.id,
            material: hitMat,
            thicknessMeters: worldHit.thickness,
            remainingDamage: getWeaponDamageWithFalloff(def.id, bestDist, false, false),
          });
          if (pen.penetrates) {
            const exitOrigin = hitPoint.clone().addScaledVector(dir, Math.min(2.2, worldHit.thickness + 0.15));
            const exitEnd = exitOrigin.clone().addScaledVector(dir, 18);
            this.effects.spawnTracer(exitOrigin, exitEnd, 0xffd166);
            for (const b of this.bots.bots) {
              if (!b.alive) continue;
              const bH = b.stance === 'prone' ? 0.6 : b.stance === 'crouch' ? 1.25 : 1.78;
              const pr = rayHitCharacter(exitOrigin, dir, 18, b.position, bH, 0.58);
              if (pr.hit) {
                const dealt = this.bots.damageBot(b, pen.exitDamage, pr.headshot, this.settings.playerName, `${def.shortName} (PEN)`, this.handleKill);
                this.state.stats.damageDealt += Math.round(dealt.dealt);
                this.effects.spawnImpact(pr.point, 'blood');
                break;
              }
            }
          }
        }
        if (this.isTraining) {
          this.training.recordImpact(hitPoint);
        }
        if (worldHit.surface === 'wall') {
          for (const wr of this.world.shatterWindowsInRadius(hitPoint, 2.4)) {
            this.effects.spawnImpact(hitPoint, 'spark');
            this.audio.playImpact('spark', hitPoint);
            this.net.sendEnvDestroy(wr.id);
          }
        }
        // Check destructible wooden crates & explosive red fuel barrels!
        for (const pr of this.world.damageDestructibleNear(hitPoint, def.damage, 2.4)) {
          this.net.sendEnvDestroy(pr.id);
          if (pr.exploded) {
            this.effects.spawnExplosion(pr.pos);
            this.audio.playExplosion(pr.pos.distanceTo(this.player.position));
            this.showToast('FUEL BARREL EXPLODED!', 1.5);
            for (const b of this.bots.bots) {
              if (!b.alive) continue;
              const d = b.position.distanceTo(pr.pos);
              if (d < 9.5) {
                this.bots.damageBot(b, 110 * (1 - d / 9.5), false, this.settings.playerName, 'BARREL', this.handleKill);
              }
            }
            const pd = this.player.position.distanceTo(pr.pos);
            if (pd < 9.5 && this.player.alive) {
              this.player.takeDamage(75 * (1 - pd / 9.5), false, this.audio);
            }
          }
        }
      }
    }

    if (this.net.inOnlineMatch && remoteEndPoint) {
      this.net.sendShot(def.id, isSupp, remoteEndPoint.x, remoteEndPoint.y, remoteEndPoint.z);
    }
    if (!this.isTraining && remoteEndPoint && !isMelee) {
      this.replayRecorder.logEvent({
        t: this.state.stats.matchTime,
        kind: 'shot',
        actor: this.settings.playerName,
        weapon: def.shortName,
        x: muzzle.x, y: muzzle.y, z: muzzle.z,
        tx: remoteEndPoint.x, ty: remoteEndPoint.y, tz: remoteEndPoint.z,
      });
    }

    if (hitAny) {
      this.state.stats.shotsHit++;
      this.player.hitMarkerTimer = 0.22;
      this.player.hitMarkerHeadshot = headshotAny;
      this.audio.playHitMarker(headshotAny);
    }

    // Apply physical recoil climb (scaled by real compensator, grip, stock & suppressor multipliers!)
    this.player.pitch = THREE.MathUtils.clamp(
      this.player.pitch + def.recoilPitch * effStats.recoilVMult * (this.player.isAiming ? 0.72 : 1.0),
      -1.25,
      1.15
    );
    this.player.yaw += (Math.random() - 0.5) * def.recoilYaw * effStats.recoilHMult;

    // Auto-reload when mag runs dry
    if (inst.mag === 0 && this.player.inventory.canReloadActive()) {
      if (this.isTraining) this.training.stats.lastReloadSec = def.reloadTime;
      this.player.startReload(this.audio);
    }
  }

  private getPrompt(): InteractionPrompt | null {
    if (this.player.isDropping) return null;
    if (this.player.currentVehicle) {
      return { key: 'E', label: `EXIT ${this.player.currentVehicle.spec.name.toUpperCase()}` };
    }
    const loot = this.loot.findNearest(this.player.position, 3.2);
    if (loot) {
      return { key: 'E', label: loot.label, sublabel: loot.sublabel };
    }
    const veh = this.vehicles.findNearest(this.player.position, 5.2);
    if (veh) {
      return { key: 'E', label: `DRIVE ${veh.spec.name.toUpperCase()}` };
    }
    return null;
  }

  private emitHud(): void {
    const inv = this.player.inventory.state;
    const activeInst = this.player.inventory.getActiveWeapon();
    const activeDef = activeInst ? WEAPONS[activeInst.id] : null;
    const groundY = getWalkableGroundHeight(this.player.position.x, this.player.position.z);

    const minimapEntities: MinimapEntity[] = [
      { x: this.player.position.x, z: this.player.position.z, yaw: this.player.yaw, type: 'player' },
    ];
    const localTeam = this.net.getLocalPlayer()?.team ?? 1;
    const isSolo = this.net.roomMode === 'solo';
    if (this.net.inOnlineMatch) {
      minimapEntities.push(...this.remotes.getMinimapEntries(localTeam, isSolo));
    }
    const teammates = this.net.inOnlineMatch ? this.remotes.getTeammates(localTeam, isSolo) : [];
    for (const v of this.vehicles.vehicles) {
      if (!v.destroyed && v.position.distanceTo(this.player.position) < 260) {
        minimapEntities.push({ x: v.position.x, z: v.position.z, type: 'vehicle' });
      }
    }
    if (this.airdropPos) {
      minimapEntities.push({ x: this.airdropPos.x, z: this.airdropPos.z, type: 'airdrop' });
    }
    for (const ev of this.worldEvents.activeEvents) {
      minimapEntities.push({ x: ev.x, z: ev.z, type: 'airdrop' });
    }
    for (const b of this.bots.bots) {
      if (b.alive && b.alertTimer > 3.5 && b.position.distanceTo(this.player.position) < 110) {
        minimapEntities.push({ x: b.position.x, z: b.position.z, type: 'gunshot' });
      }
    }

    this.onHudUpdate({
      phase: this.state.phase,
      health: this.player.health,
      armor: inv.armor,
      armorLevel: inv.armorLevel,
      helmet: inv.helmet,
      helmetLevel: inv.helmetLevel,
      stamina: this.player.stamina,
      boost: this.player.boost,
      alive: this.state.stats.alive,
      total: this.state.stats.total,
      kills: this.state.stats.kills,
      matchTime: this.state.stats.matchTime,
      countdownSec: Math.max(0, Math.ceil(this.countdownTimer)),
      inAircraft: this.state.phase === 'aircraft',
      planeStartX: this.aircraft.start.x,
      planeStartZ: this.aircraft.start.z,
      planeEndX: this.aircraft.end.x,
      planeEndZ: this.aircraft.end.z,
      planeX: this.aircraft.position.x,
      planeZ: this.aircraft.position.z,
      planeProgress: Math.round(this.aircraft.progress * 100),
      descentSpeedMs: Math.round(Math.abs(this.player.velocity.y)),
      windSpeedMs: Number(Math.hypot(this.aircraft.windX, this.aircraft.windZ).toFixed(1)),
      aircraftInsideView: this.aircraftInsideView,
      zoneState: this.zone.state,
      zoneTimer: Math.max(0, this.zone.timer),
      zonePhase: this.zone.phaseIndex + 1,
      outsideZone: this.zone.isOutside(this.player.position.x, this.player.position.z),
      weaponSlots: inv.slots.map((s, idx) =>
        s
          ? {
              id: s.id,
              shortName: WEAPONS[s.id].shortName,
              mag: s.mag,
              magSize: this.player.inventory.getEffectiveMagSize(s),
              reserve: inv.ammo[WEAPONS[s.id].ammoType] || 0,
              active: idx === inv.activeSlot,
              color: WEAPONS[s.id].color,
              fireMode: s.fireMode.toUpperCase(),
              scope: SCOPE_CONFIG[s.attachments.scope]?.label ?? 'IRON',
              suppressor: s.attachments.suppressor,
              extMag: s.attachments.extendedMag,
            }
          : null
      ),
      activeWeaponShort: activeDef ? activeDef.shortName : 'EMPTY HANDS',
      activeWeaponId: activeInst?.id ?? null,
      activeAttachments: activeInst ? { ...activeInst.attachments } : null,
      activeEffectiveStats: activeInst ? computeEffectiveWeaponStats(activeInst.id, activeInst.attachments) : null,
      activeWeaponMag: activeInst?.mag ?? 0,
      activeWeaponReserve: activeDef ? (inv.ammo[activeDef.ammoType] || 0) : 0,
      activeFireMode: activeInst?.fireMode.toUpperCase() ?? 'AUTO',
      activeScope: activeInst?.attachments.scope ?? 'iron',
      activeSuppressor: activeInst?.attachments.suppressor ?? false,
      activeExtMag: activeInst?.attachments.extendedMag ?? false,
      spareScopes: [...inv.spareScopes],
      spareSuppressors: inv.spareSuppressors,
      spareExtMags: inv.spareExtMags,
      ammoPool: { ...inv.ammo },
      backpackLevel: inv.backpackLevel,
      backpackUsed: this.player.inventory.getUsedWeight(),
      backpackCap: this.player.inventory.getCapacity(),
      grenades: inv.grenades,
      smokes: inv.smokes,
      medkits: inv.medkits,
      firstAids: inv.firstAids,
      bandages: inv.bandages,
      energyDrinks: inv.energyDrinks,
      painkillers: inv.painkillers,
      syringes: inv.syringes ?? 0,
      boostStage: this.player.boost <= 0 ? 'NONE' : this.player.boost <= 25 ? 'LOW' : this.player.boost <= 60 ? 'MED' : 'FULL',
      lowHealthWarning: this.player.alive && this.player.health > 0 && this.player.health < 25,
      reloadProgress:
        this.player.reloadTimer > 0 && this.player.reloadDuration > 0
          ? 1 - this.player.reloadTimer / this.player.reloadDuration
          : 0,
      healProgress:
        this.player.healTimer > 0 && this.player.healKind
          ? 1 - this.player.healTimer / (this.player.healKind === 'syringe' ? 4.0 : this.player.healKind === 'medkit' ? 3.5 : this.player.healKind === 'firstaid' ? 2.4 : this.player.healKind === 'painkiller' ? 2.2 : this.player.healKind === 'energydrink' ? 1.5 : 1.6)
          : 0,
      healLabel:
        this.player.healKind === 'syringe'
          ? 'INJECTING ADRENALINE...'
          : this.player.healKind === 'medkit'
          ? 'USING MEDKIT...'
          : this.player.healKind === 'firstaid'
          ? 'USING FIRST AID...'
          : this.player.healKind === 'energydrink'
          ? 'DRINKING ENERGY DRINK...'
          : this.player.healKind === 'painkiller'
          ? 'TAKING PAINKILLERS...'
          : 'APPLYING BANDAGE...',
      isAiming: this.player.isAiming && !!activeDef,
      hasScope: activeDef?.hasScope ?? false,
      scopeZoomLabel: activeInst ? SCOPE_CONFIG[activeInst.attachments.scope].label : '',
      isScopedSniper: this.player.isAiming && (activeInst ? this.player.inventory.getEffectiveAdsFov(activeInst) : 60) <= 32 && !this.player.currentVehicle,
      isDropping: this.player.isDropping,
      hasParachute: this.player.hasParachute,
      altitude: Math.max(0, Math.round(this.player.position.y - groundY)),
      stance: this.player.stance,
      perspective: this.player.perspective,
      yaw: this.player.yaw,
      playerX: this.player.position.x,
      playerZ: this.player.position.z,
      inVehicle: !!this.player.currentVehicle,
      vehicleName: this.player.currentVehicle?.spec.name ?? '',
      vehicleSpeedKmh: Math.round(Math.abs((this.player.currentVehicle?.speed ?? 0) * 3.6)),
      vehicleHealthPct: this.player.currentVehicle
        ? Math.round((this.player.currentVehicle.health / this.player.currentVehicle.spec.maxHealth) * 100)
        : 0,
      vehicleFuelPct: this.player.currentVehicle
        ? Math.round((this.player.currentVehicle.fuel / this.player.currentVehicle.spec.maxFuel) * 100)
        : 0,
      vehicleGear: this.player.currentVehicle?.gear ?? 'N',
      vehicleEngineOn: this.player.currentVehicle?.engineOn ?? false,
      vehicleEnginePct: this.player.currentVehicle ? Math.round(this.player.currentVehicle.engineHealth) : 100,
      vehicleFlatTires: this.player.currentVehicle?.flatTires ?? 0,
      vehicleSeatLabel: this.player.currentVehicle?.seatIndex === 1 ? 'PASSENGER' : 'DRIVER',
      damageFlash: this.player.damageFlash,
      hitMarkerTimer: this.player.hitMarkerTimer,
      hitMarkerHeadshot: this.player.hitMarkerHeadshot,
      prompt: this.getPrompt(),
      toast: this.toastMsg,
      killFeed: [...this.state.killFeed],
      zoneCenterX: this.zone.currentCenter.x,
      zoneCenterZ: this.zone.currentCenter.y,
      zoneRadius: this.zone.currentRadius,
      nextZoneCenterX: this.zone.nextCenter.x,
      nextZoneCenterZ: this.zone.nextCenter.y,
      nextZoneRadius: this.zone.nextRadius,
      minimapEntities,
      stats: { ...this.state.stats },
      mapOpen: this.mapOpen,
      inventoryOpen: this.inventoryOpen,
      pointerLocked: this.input.pointerLocked,
      settings: { ...this.settings },
      modelsLoaded: this.modelsLoaded,
      modelsError: this.modelsError,
      netStatus: this.net.statusText,
      netConnected: this.net.connected,
      netInMatch: this.net.inOnlineMatch,
      netRoomId: this.net.roomId,
      netRoomMode: this.net.roomMode,
      netIsHost: this.net.isHost(),
      netPlayerId: this.net.playerId,
      netMaxPlayers: this.net.maxPlayers,
      netReadyCount: this.net.readyCount,
      netCountdownSec: this.net.countdownSec,
      netPingMs: this.net.pingMs,
      netPlayers: [...this.net.players],
      teammates,
      stunFlash: this.stunFlash,
      damageDirAngle: this.damageDirAngle,
      damageDirAlpha: Math.min(1, this.damageDirTimer / 1.35),
      reviveProgress: this.reviveTargetId ? Math.min(1, this.reviveTimer / this.REVIVE_DURATION) : 0,
      reviveTargetName: this.reviveTargetName,
      spectating: this.spectating,
      spectateName: this.spectateName,
      spectateTeam: this.spectateTeam,
      spectateHp: this.spectateHp,
      spectateArmor: this.spectateArmor,
      spectateKills: this.spectateKills,
      spectateWeapon: this.spectateWeapon,
      spectateIsBot: this.spectateIsBot,
      spectateTargetIdx: this.spectateIdx,
      spectateTargetCount: this.spectateTargetCount,
      spectateCamMode: this.spectateCamMode,
      spectateHudVisible: this.spectateHudVisible,
      spectateObserverSpeed: Math.round(this.observerSpeed),
      spectateTeamsAlive: this.spectateTeamsAlive,
      spectateTotalKills: this.spectateTotalKills,
      spectateMatchTime: this.spectateMatchTime,
      spectateCount: this.net.spectatorCount,
      spectateFullAccess: this.net.spectatorFullAccess,
      spectateKillFeed: this.spectateKillFeed,
      netCustomRooms: [...this.net.customRooms],
      netTournaments: [...this.net.tournaments],
      netActiveTournament: this.net.activeTournament,
      netSpectatingOnline: this.observerOnlineMode,
      profile: structuredClone(this.progression.profile),
      lobbyMode: this.lobbyMode,
      lobbyMatchType: this.lobbyMatchType,
      netMatchType: this.net.matchType,
      netLeaderboardScope: this.net.leaderboardScope,
      netLeaderboardRegion: this.net.leaderboardRegion,
      netLeaderboardRows: [...this.net.leaderboardRows],
      netSeasonInfo: this.net.seasonInfo,
      netAdminAuth: this.net.adminAuthenticated,
      netAdminOverview: this.net.adminOverview,
      liveEvents: {
        configs: this.net.liveEvents.length > 0 ? this.net.liveEvents : DEFAULT_LOCAL_EVENT_CONFIGS,
        active: [...this.worldEvents.activeEvents],
        history: this.net.completedEventHistory.length > 0 ? this.net.completedEventHistory : this.worldEvents.completedHistory,
        eventPoints: this.net.eventPoints,
        eventBadges: this.net.eventBadges,
      },
      netSecurity: {
        isAuthenticated: this.net.isAuthenticated,
        accountEmail: this.net.accountEmail,
        emailVerified: this.net.emailVerified,
        totpEnabled: this.net.totpEnabled,
        accountStatus: this.net.accountStatus,
        accountBanReason: this.net.accountBanReason,
        securityNotice: this.net.securityNotice,
        activeSessions: [...this.net.activeSessions],
        pending2FASecret: this.net.pending2FASecret,
        pending2FAUri: this.net.pending2FAUri,
        lastBackupCodes: [...this.net.lastBackupCodes],
        resetTokenPreview: this.net.resetTokenPreview,
        verifyTokenPreview: this.net.verifyTokenPreview,
        requires2FA: this.net.requires2FA,
      },
      lastMatchResult: this.lastMatchResult,
      customMarker: this.customMarker,
      selectedMapId: this.settings.selectedMapId ?? 'green_island',
      hotZone: this.hotZone,
      isTraining: this.isTraining,
      isTdm: this.isTdm,
      tdmBlueScore: this.tdmBlueScore,
      tdmRedScore: this.tdmRedScore,
      tdmTargetScore: this.tdmTargetScore,
      tdmTimeLeft: this.tdmTimeLeft,
      trainingMenuOpen: this.trainingMenuOpen,
      trainingStats: { ...this.training.stats },
      trainingConfig: { ...this.training.config },
      loadProgress: this.loadProgress,
      loadStage: this.loadStage,
      loadingActive: this.loadingActive,
      fullscreenActive: !!document.fullscreenElement,
      device: this.device,
      touchActive: this.isTouchActive(),
      isPortrait: this.device.isPortrait,
      webglError: this.webglError,
      autoRunActive: this.input.autoRunActive,
      savedReplays: this.replayRecorder.savedReplays,
      lastReplay: this.replayRecorder.lastReplay,
      replayActive: this.replayRenderer.active,
      replayIsKillCam: this.replayRenderer.isKillCam,
      replayKillCamBanner: this.replayRenderer.killCamBanner,
      replayPlaying: this.replayRenderer.playing,
      replayTime: this.replayRenderer.playTime,
      replayDuration: this.replayRenderer.currentReplay?.duration ?? 0,
      replaySpeed: this.replayRenderer.speed,
      replayCamMode: this.replayRenderer.cameraMode,
      replayActor: this.replayRenderer.selectedActor,
      replayActors: this.replayRenderer.getActorNames(),
      activeReplay: this.replayRenderer.currentReplay,
      fps: this.fps,
      frameMs: Number(this.frameMs.toFixed(1)),
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      gpuGeometries: this.renderer.info.memory.geometries,
      gpuTextures: this.renderer.info.memory.textures,
      heapMb: Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576),
      devPerfOpen: this.devPerfOpen,
      activeChunk: `${['A','B','C','D','E','F','G','H'][Math.max(0, Math.min(7, Math.floor(((this.player.position.x + 560) / 1120) * 8)))]}${Math.max(1, Math.min(8, Math.floor(((this.player.position.z + 560) / 1120) * 8) + 1))}`,
      activeBots: this.bots.bots.filter((b) => b.alive).length,
    });
  }

  public getPOIs() {
    return POIS;
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.input.dispose();
    this.postFx.dispose();
    this.sun.shadow.map?.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
  }
}

function collisionRayFast(col: CollisionWorld, origin: THREE.Vector3, dir: THREE.Vector3, range: number) {
  return col.raycastWorld(origin, dir, range);
}
