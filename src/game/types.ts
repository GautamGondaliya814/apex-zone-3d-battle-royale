import * as THREE from 'three';

export type GamePhase = 'menu' | 'dropping' | 'playing' | 'paused' | 'victory' | 'defeat';

export type WeaponId =
  | 'm416'
  | 'akm'
  | 'kar98k'
  | 's12k'
  | 'ump45'
  | 'p92'
  | 'grenade';

export type WeaponCategory = 'ar' | 'sniper' | 'shotgun' | 'smg' | 'pistol' | 'grenade';

export type AmmoType = '5.56mm' | '7.62mm' | '12g' | '9mm' | 'frag';

export type Stance = 'stand' | 'crouch' | 'prone';

export type Difficulty = 'easy' | 'normal' | 'hard';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type WeatherMode = 'clear' | 'overcast' | 'sunset' | 'fog' | 'storm' | 'night';

export type CameraPerspective = 'tpp' | 'fpp';

export type VehicleType = 'car' | 'jeep' | 'motorcycle';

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

export interface GameSettings {
  difficulty: Difficulty;
  quality: GraphicsQuality;
  weather: WeatherMode;
  matchSize: number; // total players including human (24 / 50 / 100)
  sensitivity: number; // 0.3 - 2.5
  volume: number; // 0 - 1
  invertY: boolean;
  cameraMode: CameraPerspective;
  selectedCharacterId: string;
  playerName: string;
  showControlsHint: boolean;
}

export interface WeaponInstance {
  id: WeaponId;
  mag: number;
}

export interface InventoryState {
  slots: [WeaponInstance | null, WeaponInstance | null, WeaponInstance | null]; // 1: Primary, 2: Secondary, 3: Sidearm
  activeSlot: 0 | 1 | 2;
  ammo: Record<AmmoType, number>;
  grenades: number;
  medkits: number;
  bandages: number;
  armor: number; // 0 - 100
  armorLevel: 0 | 1 | 2 | 3;
  helmet: number; // 0 - 100
  helmetLevel: 0 | 1 | 2 | 3;
}

export type LootKind =
  | 'weapon'
  | 'ammo'
  | 'medkit'
  | 'bandage'
  | 'armor'
  | 'helmet'
  | 'grenade';

export interface LootItem {
  id: number;
  kind: LootKind;
  weaponId?: WeaponId;
  ammoType?: AmmoType;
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
  type: 'military' | 'city' | 'village' | 'warehouse' | 'compound';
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
  type: 'player' | 'bot' | 'vehicle' | 'airdrop' | 'gunshot';
  color?: string;
}
