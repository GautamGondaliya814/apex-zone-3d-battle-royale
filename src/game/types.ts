import * as THREE from 'three';

export type GamePhase = 'menu' | 'countdown' | 'aircraft' | 'dropping' | 'playing' | 'paused' | 'victory' | 'defeat';

export type WeaponId =
  | 'm416'
  | 'akm'
  | 'kar98k'
  | 'sks'
  | 's12k'
  | 'ump45'
  | 'm249'
  | 'p92'
  | 'revolver'
  | 'knife'
  | 'grenade'
  | 'smoke';

export type WeaponCategory = 'ar' | 'sniper' | 'dmr' | 'shotgun' | 'smg' | 'lmg' | 'pistol' | 'melee' | 'grenade';

export type FireMode = 'auto' | 'burst' | 'single';

export type ScopeType = 'iron' | 'reddot' | 'holo' | '2x' | '3x' | '4x' | '6x' | '8x';

export type AmmoType = '5.56mm' | '7.62mm' | '12g' | '9mm' | 'frag' | 'smoke';

export type Stance = 'stand' | 'crouch' | 'prone';

export type Difficulty = 'easy' | 'normal' | 'hard';

export type GraphicsQuality = 'auto' | 'very_low' | 'low' | 'medium' | 'high' | 'ultra' | 'custom';

export type WeatherMode =
  | 'clear'
  | 'overcast'
  | 'light_rain'
  | 'storm'
  | 'fog'
  | 'mist'
  | 'windy'
  | 'snow'
  | 'sandstorm'
  | 'sunset'
  | 'night'
  | 'cycle'
  | 'dynamic';

export type CameraPerspective = 'tpp' | 'fpp';

export type VehicleType = 'car' | 'jeep' | 'pickup' | 'motorcycle' | 'buggy' | 'boat';

export type TeamMode = 'solo' | 'duo' | 'squad';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  shortName: string;
  category: WeaponCategory;
  ammoType: AmmoType;
  damage: number;
  headshotMult: number;
  fireRate: number; // shots per second
  reloadTime: number; // seconds
  magSize: number;
  range: number;
  bulletSpeed: number; // visual tracer speed
  pellets: number; // >1 for shotgun
  spreadHip: number; // radians
  spreadAds: number; // radians
  spreadMoveMult: number;
  recoilPitch: number; // radians per shot
  recoilYaw: number; // max random radians
  adsFov: number;
  hasScope: boolean;
  scopeZoomLabel?: string;
  automatic: boolean;
  supportedModes: FireMode[];
  bulletDrop: number; // m/s^2 gravity drop factor for long-range shots
  color: string;
}

export interface CharacterPreset {
  id: string;
  name: string;
  role: string;
  description: string;
  modelType: 'casual_male' | 'casual_female';
  hairStyle: 'short' | 'spiky' | 'ponytail' | 'bob' | 'beanie';
  accessory: 'cap' | 'sunglasses' | 'headband' | 'none';
  topColor: number;
  secondaryColor: number;
  accentColor: number;
  skinColor: number;
  hairColor: number;
  pantsColor: number;
  shoeColor: number;
  swatch: string;
}

export interface KeyBindings {
  forward: string;
  backward: string;
  left: string;
  right: string;
  sprint: string;
  jump: string;
  crouch: string;
  prone: string;
  reload: string;
  interact: string;
  map: string;
  inventory: string;
  shoulder: string;
  fireMode: string;
  cameraToggle: string;
}

export interface MapMarker {
  x: number;
  z: number;
  label: string;
  color: string;
}

export interface GameSettings {
  difficulty: Difficulty;
  quality: GraphicsQuality;
  weather: WeatherMode;
  matchSize: number; // total players including human (20)
  sensitivity: number; // 0.3 - 2.5
  adsSensitivity?: number; // 0.3 - 2.0
  scopeSensitivity?: number; // 0.2 - 1.8
  fov?: number; // 55 - 95
  cameraShake?: boolean;
  headBob?: boolean;
  preferredShoulder?: 'right' | 'left';
  controlMode?: 'auto' | 'pc' | 'touch';
  joystickSensitivity?: number; // 0.5 - 2.0
  buttonSize?: number; // 0.75 - 1.4
  buttonOpacity?: number; // 0.35 - 1.0
  autoRun?: boolean;
  aimMode?: 'hold' | 'toggle';
  gyroEnabled?: boolean;
  fpsLimit?: 0 | 30 | 60 | 90 | 120;
  volume: number; // 0 - 1 (master)
  muted?: boolean;
  footstepsVolume?: number;
  weaponsVolume?: number;
  environmentVolume?: number;
  vehiclesVolume?: number;
  musicVolume?: number;
  voiceVolume?: number;
  invertY: boolean;
  cameraMode: CameraPerspective;
  selectedCharacterId: string;
  playerName: string;
  showControlsHint: boolean;
  resolutionScale?: number;
  viewDistance?: number; // 500 - 1400
  textureQuality?: 'low' | 'medium' | 'high';
  vegetationDensity?: number; // 0.25 - 1.0
  effectsQuality?: 'low' | 'medium' | 'high';
  reflectionQuality?: 'low' | 'medium' | 'high';
  postProcessing?: boolean;
  motionBlur?: boolean;
  antialias?: boolean;
  vsync?: boolean;
  fullscreen?: boolean;
  showFps?: boolean;
  uiScale?: number; // 0.8 - 1.25
  selectedMapId?: import('./maps').MapId;
  keybinds?: KeyBindings;
}

export type MuzzleType = 'none' | 'suppressor' | 'compensator' | 'flash_hider';
export type GripType = 'none' | 'vertical' | 'angled' | 'lightweight';
export type MagType = 'none' | 'ext' | 'quickdraw' | 'ext_quick';
export type StockType = 'none' | 'tactical' | 'adjustable';
export type AccessoryType = 'none' | 'laser' | 'tactical_light';

export interface WeaponAttachments {
  scope: ScopeType;
  suppressor: boolean;
  extendedMag: boolean;
  compensator?: boolean;
  muzzle?: MuzzleType;
  grip?: GripType;
  mag?: MagType;
  stock?: StockType;
  accessory?: AccessoryType;
}

export interface WeaponInstance {
  id: WeaponId;
  mag: number;
  fireMode: FireMode;
  attachments: WeaponAttachments;
}

export interface InventoryState {
  slots: [WeaponInstance | null, WeaponInstance | null, WeaponInstance | null]; // 1: Primary, 2: Secondary, 3: Sidearm
  activeSlot: 0 | 1 | 2;
  ammo: Record<AmmoType, number>;
  grenades: number;
  smokes: number;
  medkits: number;
  firstAids: number;
  bandages: number;
  energyDrinks: number;
  painkillers: number;
  syringes?: number;
  armor: number; // 0 - 100
  armorLevel: 0 | 1 | 2 | 3;
  helmet: number; // 0 - 100
  helmetLevel: 0 | 1 | 2 | 3;
  backpackLevel: 1 | 2 | 3;
  spareScopes: ScopeType[];
  spareSuppressors: number;
  spareExtMags: number;
}

export type LootKind =
  | 'weapon'
  | 'ammo'
  | 'medkit'
  | 'firstaid'
  | 'bandage'
  | 'energydrink'
  | 'painkiller'
  | 'armor'
  | 'helmet'
  | 'backpack'
  | 'scope'
  | 'suppressor'
  | 'extmag'
  | 'grenade'
  | 'smoke'
  | 'deathbox';

export interface LootItem {
  id: number;
  kind: LootKind;
  weaponId?: WeaponId;
  ammoType?: AmmoType;
  scopeType?: ScopeType;
  amount: number;
  level?: 1 | 2 | 3;
  position: THREE.Vector3;
  label: string;
  sublabel: string;
  color: string;
  collected: boolean;
  mesh?: THREE.Group;
  phase: number;
  isAirdrop?: boolean;
}

export interface POIDef {
  name: string;
  type: 'military' | 'city' | 'village' | 'warehouse' | 'compound' | 'hospital' | 'gasstation';
  x: number;
  z: number;
  radius: number;
  flattenHeight: number;
}

export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  tag?: 'building' | 'wall' | 'floor' | 'roof' | 'rock' | 'crate' | 'bridge' | 'vehicle';
  walkable?: boolean;
}

export interface CylinderCollider {
  x: number;
  z: number;
  yMin: number;
  yMax: number;
  radius: number;
  tag?: 'tree' | 'pole';
}

export interface VehicleSpec {
  type: VehicleType;
  name: string;
  maxSpeed: number; // m/s
  reverseSpeed: number;
  accel: number;
  brake: number;
  turnRate: number;
  maxHealth: number;
  maxFuel: number;
  fuelBurnRate: number; // per second at full throttle
  isBoat?: boolean;
  halfWidth: number;
  halfLength: number;
  height: number;
  seatOffset: THREE.Vector3;
  exitOffset: THREE.Vector3;
  colorOptions: number[];
}

export interface KillFeedEntry {
  id: number;
  killer: string;
  victim: string;
  weapon: string;
  isHeadshot: boolean;
  isPlayerInvolved: boolean;
  time: number;
}

export interface MatchStats {
  alive: number;
  total: number;
  kills: number;
  damageDealt: number;
  matchTime: number;
  distanceTraveled: number;
  shotsFired: number;
  shotsHit: number;
  placement: number;
  causeOfDeath: string;
}

export interface NetworkPlayerSnapshot {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  stance: Stance;
  health: number;
  armor: number;
  weaponId: WeaponId;
  alive: boolean;
  inVehicleId: number | null;
}

export interface NetworkWorldSnapshot {
  tick: number;
  phase: GamePhase;
  zoneCenterX: number;
  zoneCenterZ: number;
  zoneRadius: number;
  nextZoneCenterX: number;
  nextZoneCenterZ: number;
  nextZoneRadius: number;
  players: NetworkPlayerSnapshot[];
}

export interface InteractionPrompt {
  key: string;
  label: string;
  sublabel?: string;
}

export interface MinimapEntity {
  x: number;
  z: number;
  yaw?: number;
  type: 'player' | 'bot' | 'teammate' | 'vehicle' | 'airdrop' | 'gunshot';
  color?: string;
}
