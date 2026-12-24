import * as THREE from 'three';
import { CHARACTER_PRESETS } from './constants';
import { CharacterRig } from './characterMesh';
import { Stance, WeaponId } from './types';

export type ReplayEventKind =
  | 'match_start'
  | 'shot'
  | 'reload'
  | 'weapon_switch'
  | 'impact'
  | 'damage'
  | 'kill'
  | 'grenade_throw'
  | 'explosion'
  | 'loot'
  | 'zone_phase'
  | 'match_end';

export interface ReplayEvent {
  t: number; // match time in seconds
  kind: ReplayEventKind;
  actor?: string;
  target?: string;
  weapon?: string;
  x?: number;
  y?: number;
  z?: number;
  tx?: number;
  ty?: number;
  tz?: number;
  value?: number;
  headshot?: boolean;
  note?: string;
}

// Compact tuple: [name, charIdx, x, y, z, yaw, pitch, stanceCode, moveSpd, hp, flags, weaponId]
// flags bitmask: 1=alive, 2=aiming, 4=dropping, 8=parachute, 16=inVehicle, 32=unarmed
export type ActorTuple = [
  string, number, number, number, number, number, number, number, number, number, number, string
];

// Compact zone tuple: [cx, cz, radius, nextCx, nextCz, nextRadius]
export type ZoneTuple = [number, number, number, number, number, number];

// Compact vehicle tuple: [idx, x, y, z, yaw, hp]
export type VehicleTuple = [number, number, number, number, number, number];

export interface ReplayFrame {
  t: number;
  actors: ActorTuple[];
  zone: ZoneTuple;
  vehicles: VehicleTuple[];
}

export type HighlightType =
  | 'elimination'
  | 'headshot'
  | 'multi_kill'
  | 'long_distance'
  | 'squad_wipe'
  | 'victory'
  | 'clutch_survival';

export interface ReplayHighlight {
  id: string;
  type: HighlightType;
  label: string;
  t: number;
  startSec: number;
  endSec: number;
  actor: string;
  weapon?: string;
  distance?: number;
}

export interface ReplayStatsSummary {
  totalKills: number;
  damageDealt: number;
  survivalTime: number;
  placement: number;
  totalPlayers: number;
  weaponUsage: Record<string, number>;
  eliminationPoints: Array<{ x: number; z: number; killer: string; victim: string; weapon: string; headshot: boolean }>;
  playerPath: Array<[number, number]>; // [x, z] sampled polyline
}

export interface ReplayRecord {
  version: 1;
  id: string;
  matchId: string;
  dateIso: string;
  playerName: string;
  duration: number;
  snapshotHz: number;
  frames: ReplayFrame[];
  events: ReplayEvent[];
  highlights: ReplayHighlight[];
  stats: ReplayStatsSummary;
  checksum: string;
  tampered?: boolean;
}

export type ReplayCameraMode = 'tpp' | 'fpp' | 'follow' | 'free' | 'cinematic' | 'overhead';

const STORAGE_KEY = 'apex_zone_replays_v1';
const MAX_SAVED_REPLAYS = 5;
const MAX_DURATION_SEC = 20 * 60; // 20 min configurable cap
const MAX_EVENTS = 3600;
const MAX_FRAMES = 2800; // ~11+ min @ 4Hz or pruned cleanly

function r1(n: number): number { return Math.round(n * 10) / 10; }
function r2(n: number): number { return Math.round(n * 100) / 100; }

export function stanceToCode(s: Stance | string): number {
  return s === 'prone' ? 2 : s === 'crouch' ? 1 : 0;
}
export function codeToStance(c: number): Stance {
  return c === 2 ? 'prone' : c === 1 ? 'crouch' : 'stand';
}

export function computeReplayChecksum(rec: Omit<ReplayRecord, 'checksum' | 'tampered'>): string {
  const sig = `${rec.id}|${rec.matchId}|${rec.playerName}|${rec.duration}|${rec.frames.length}|${rec.events.length}|${rec.stats.totalKills}|${rec.stats.placement}`;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < sig.length; i++) {
    h ^= sig.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function extractHighlights(events: ReplayEvent[], playerName: string, duration: number, won: boolean): ReplayHighlight[] {
  const out: ReplayHighlight[] = [];
  const killTimesByActor = new Map<string, number[]>();
  let lowHpFlagged = false;
  let idx = 0;

  for (const ev of events) {
    if (ev.kind === 'kill') {
      const killer = ev.actor || 'UNKNOWN';
      const start = Math.max(0, ev.t - 4.5);
      const end = Math.min(duration, ev.t + 2.5);
      const dist = ev.value ? Math.round(ev.value) : 0;

      if (killer === playerName || ev.target === playerName) {
        out.push({
          id: `hl_${++idx}`,
          type: ev.headshot ? 'headshot' : 'elimination',
          label: ev.headshot ? `HEADSHOT: ${killer} → ${ev.target}` : `KO: ${killer} → ${ev.target}`,
          t: ev.t, startSec: start, endSec: end, actor: killer, weapon: ev.weapon, distance: dist,
        });
      }
      if (dist >= 80 && killer === playerName) {
        out.push({
          id: `hl_${++idx}`,
          type: 'long_distance',
          label: `LONG SHOT (${dist}m): ${killer}`,
          t: ev.t, startSec: start, endSec: end, actor: killer, weapon: ev.weapon, distance: dist,
        });
      }
      const list = killTimesByActor.get(killer) || [];
      list.push(ev.t);
      killTimesByActor.set(killer, list);
      const recent = list.filter((x) => ev.t - x <= 12);
      if (recent.length >= 2 && killer === playerName) {
        out.push({
          id: `hl_${++idx}`,
          type: recent.length >= 4 ? 'squad_wipe' : 'multi_kill',
          label: `${recent.length >= 4 ? 'SQUAD WIPE' : `MULTI-KILL (${recent.length}x)`}: ${killer}`,
          t: ev.t, startSec: Math.max(0, recent[0] - 2.5), endSec: end, actor: killer, weapon: ev.weapon,
        });
      }
    } else if (ev.kind === 'damage' && ev.target === playerName && typeof ev.value === 'number' && ev.value > 0 && ev.value <= 25 && !lowHpFlagged) {
      lowHpFlagged = true;
      out.push({
        id: `hl_${++idx}`,
        type: 'clutch_survival',
        label: `CLUTCH SURVIVAL (${Math.round(ev.value)} HP)`,
        t: ev.t, startSec: Math.max(0, ev.t - 3.5), endSec: Math.min(duration, ev.t + 4.0), actor: playerName,
      });
    }
  }

  if (won) {
    out.push({
      id: `hl_${++idx}`,
      type: 'victory',
      label: 'CHICKEN DINNER VICTORY!',
      t: duration, startSec: Math.max(0, duration - 7.5), endSec: duration, actor: playerName,
    });
  }
  return out;
}

export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export interface InterpolatedActor {
  name: string;
  charIdx: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  stance: Stance;
  moveSpeed: number;
  hp: number;
  alive: boolean;
  aiming: boolean;
  dropping: boolean;
  parachute: boolean;
  inVehicle: boolean;
  unarmed: boolean;
  weaponId: string;
}

export function interpolateReplayAt(rec: ReplayRecord, timeSec: number): {
  actors: InterpolatedActor[];
  zone: ZoneTuple;
  vehicles: VehicleTuple[];
} {
  const frames = rec.frames;
  if (frames.length === 0) {
    return { actors: [], zone: [0, 0, 520, 0, 0, 340], vehicles: [] };
  }
  const t = Math.max(0, Math.min(rec.duration, timeSec));
  let i = 0;
  let lo = 0, hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  i = lo;
  const fA = frames[i];
  const fB = frames[Math.min(frames.length - 1, i + 1)];
  const span = fB.t - fA.t;
  const alpha = span > 0.001 ? Math.max(0, Math.min(1, (t - fA.t) / span)) : 0;

  const mapB = new Map<string, ActorTuple>();
  for (const b of fB.actors) mapB.set(b[0], b);

  const actors: InterpolatedActor[] = fA.actors.map((a) => {
    const b = mapB.get(a[0]) ?? a;
    const flags = a[10];
    return {
      name: a[0],
      charIdx: a[1],
      x: a[2] + (b[2] - a[2]) * alpha,
      y: a[3] + (b[3] - a[3]) * alpha,
      z: a[4] + (b[4] - a[4]) * alpha,
      yaw: lerpAngle(a[5], b[5], alpha),
      pitch: a[6] + (b[6] - a[6]) * alpha,
      stance: codeToStance(a[7]),
      moveSpeed: a[8] + (b[8] - a[8]) * alpha,
      hp: a[9] + (b[9] - a[9]) * alpha,
      alive: (flags & 1) !== 0,
      aiming: (flags & 2) !== 0,
      dropping: (flags & 4) !== 0,
      parachute: (flags & 8) !== 0,
      inVehicle: (flags & 16) !== 0,
      unarmed: (flags & 32) !== 0,
      weaponId: a[11],
    };
  });

  const zone: ZoneTuple = [
    fA.zone[0] + (fB.zone[0] - fA.zone[0]) * alpha,
    fA.zone[1] + (fB.zone[1] - fA.zone[1]) * alpha,
    fA.zone[2] + (fB.zone[2] - fA.zone[2]) * alpha,
    fA.zone[3], fA.zone[4], fA.zone[5],
  ];

  const vehB = new Map<number, VehicleTuple>();
  for (const v of fB.vehicles) vehB.set(v[0], v);
  const vehicles: VehicleTuple[] = fA.vehicles.map((va) => {
    const vb = vehB.get(va[0]) ?? va;
    return [
      va[0],
      va[1] + (vb[1] - va[1]) * alpha,
      va[2] + (vb[2] - va[2]) * alpha,
      va[3] + (vb[3] - va[3]) * alpha,
      lerpAngle(va[4], vb[4], alpha),
      va[5],
    ];
  });

  return { actors, zone, vehicles };
}

export class ReplayRecorder {
  public recording = false;
  public matchId = '';
  public playerName = 'PLAYER';
  public totalPlayers = 20;
  public snapshotInterval = 0.25; // 4 Hz periodic snapshots
  private snapAccum = 0;
  private frames: ReplayFrame[] = [];
  private events: ReplayEvent[] = [];
  private weaponUsage: Record<string, number> = {};
  private playerPath: Array<[number, number]> = [];
  private lastPathTime = -10;
  private lastElapsed = 0;
  public lastReplay: ReplayRecord | null = null;
  public savedReplays: ReplayRecord[] = [];

  constructor() {
    this.savedReplays = this.loadSaved();
  }

  private loadSaved(): ReplayRecord[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw) as ReplayRecord[];
      if (!Array.isArray(arr)) return [];
      return arr.map((r) => {
        const expected = computeReplayChecksum(r);
        return { ...r, tampered: r.checksum !== expected };
      });
    } catch {
      return [];
    }
  }

  private persistSaved(): void {
    try {
      while (this.savedReplays.length > MAX_SAVED_REPLAYS) {
        this.savedReplays.pop();
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.savedReplays));
    } catch {
      // Storage full: drop oldest replay and retry once
      if (this.savedReplays.length > 1) {
        this.savedReplays.pop();
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.savedReplays));
        } catch { /* ignore */ }
      }
    }
  }

  public deleteReplay(id: string): void {
    this.savedReplays = this.savedReplays.filter((r) => r.id !== id);
    this.persistSaved();
  }

  public getReplayById(id: string): ReplayRecord | undefined {
    return this.savedReplays.find((r) => r.id === id) ?? (this.lastReplay?.id === id ? this.lastReplay : undefined);
  }

  public start(matchId: string, totalPlayers: number, playerName: string): void {
    this.recording = true;
    this.matchId = matchId;
    this.totalPlayers = totalPlayers;
    this.playerName = playerName;
    this.snapAccum = 0;
    this.frames = [];
    this.events = [{ t: 0, kind: 'match_start', note: `${totalPlayers} players` }];
    this.weaponUsage = {};
    this.playerPath = [];
    this.lastPathTime = -10;
    this.lastElapsed = 0;
  }

  public logEvent(ev: ReplayEvent): void {
    if (!this.recording || ev.t > MAX_DURATION_SEC || this.events.length >= MAX_EVENTS) return;
    this.events.push({
      ...ev,
      t: r2(ev.t),
      x: ev.x !== undefined ? r1(ev.x) : undefined,
      y: ev.y !== undefined ? r1(ev.y) : undefined,
      z: ev.z !== undefined ? r1(ev.z) : undefined,
      tx: ev.tx !== undefined ? r1(ev.tx) : undefined,
      ty: ev.ty !== undefined ? r1(ev.ty) : undefined,
      tz: ev.tz !== undefined ? r1(ev.tz) : undefined,
    });
    if (ev.kind === 'shot' && ev.actor === this.playerName && ev.weapon) {
      this.weaponUsage[ev.weapon] = (this.weaponUsage[ev.weapon] || 0) + 1;
    }
  }

  public sampleFrame(
    t: number,
    dt: number,
    actors: ActorTuple[],
    zone: ZoneTuple,
    vehicles: VehicleTuple[],
    playerX: number,
    playerZ: number
  ): void {
    if (!this.recording || t > MAX_DURATION_SEC) return;
    this.lastElapsed = t;
    this.snapAccum += dt;
    if (this.snapAccum < this.snapshotInterval && this.frames.length > 0) return;
    this.snapAccum = 0;

    if (this.frames.length >= MAX_FRAMES) {
      // Downsample older half to stay within strict memory ceiling
      this.frames = this.frames.filter((_, idx) => idx % 2 === 0);
    }

    const compactActors: ActorTuple[] = actors.map((a) => [
      a[0], a[1], r1(a[2]), r1(a[3]), r1(a[4]), r2(a[5]), r2(a[6]), a[7], r1(a[8]), Math.round(a[9]), a[10], a[11],
    ]);
    const compactVeh: VehicleTuple[] = vehicles.map((v) => [
      v[0], r1(v[1]), r1(v[2]), r1(v[3]), r2(v[4]), Math.round(v[5]),
    ]);
    const compactZone: ZoneTuple = [r1(zone[0]), r1(zone[1]), r1(zone[2]), r1(zone[3]), r1(zone[4]), r1(zone[5])];

    this.frames.push({ t: r2(t), actors: compactActors, zone: compactZone, vehicles: compactVeh });

    if (t - this.lastPathTime >= 2.0) {
      this.lastPathTime = t;
      this.playerPath.push([r1(playerX), r1(playerZ)]);
      if (this.playerPath.length > 350) this.playerPath.shift();
    }
  }

  public finalize(placement: number, kills: number, damageDealt: number, won: boolean): ReplayRecord | null {
    if (!this.recording) return null;
    this.recording = false;
    const duration = Math.max(1, r2(this.lastElapsed));
    this.events.push({ t: duration, kind: 'match_end', actor: this.playerName, value: placement });

    const eliminationPoints = this.events
      .filter((e) => e.kind === 'kill')
      .map((e) => ({
        x: e.x ?? 0,
        z: e.z ?? 0,
        killer: e.actor || 'UNKNOWN',
        victim: e.target || 'UNKNOWN',
        weapon: e.weapon || 'UNKNOWN',
        headshot: !!e.headshot,
      }));

    const highlights = extractHighlights(this.events, this.playerName, duration, won);
    const base: Omit<ReplayRecord, 'checksum' | 'tampered'> = {
      version: 1,
      id: `rep_${Date.now().toString(36)}`,
      matchId: this.matchId,
      dateIso: new Date().toISOString().slice(0, 16).replace('T', ' '),
      playerName: this.playerName,
      duration,
      snapshotHz: Math.round(1 / this.snapshotInterval),
      frames: this.frames,
      events: this.events,
      highlights,
      stats: {
        totalKills: kills,
        damageDealt: Math.round(damageDealt),
        survivalTime: Math.round(duration),
        placement,
        totalPlayers: this.totalPlayers,
        weaponUsage: { ...this.weaponUsage },
        eliminationPoints,
        playerPath: [...this.playerPath],
      },
    };
    const rec: ReplayRecord = { ...base, checksum: computeReplayChecksum(base), tampered: false };
    this.lastReplay = rec;
    this.savedReplays.unshift(rec);
    this.persistSaved();
    return rec;
  }
}

export class ReplayRenderer {
  public group = new THREE.Group();
  private rigs = new Map<string, CharacterRig>();
  private lastWeapon = new Map<string, string>();
  public active = false;
  public currentReplay: ReplayRecord | null = null;
  public playTime = 0;
  public playing = true;
  public speed = 1;
  public cameraMode: ReplayCameraMode = 'tpp';
  public selectedActor = '';
  public isKillCam = false;
  public killCamEnd = 0;
  public killCamBanner = '';
  public freeCamPos = new THREE.Vector3(0, 18, 25);
  public freeCamYaw = 0;
  public freeCamPitch = -0.25;
  public orbitYaw = 0;
  public orbitDist = 5.2;
  private lastEventIdx = 0;

  constructor() {
    this.group.visible = false;
  }

  public open(rec: ReplayRecord, startSec = 0, isKillCam = false, focusActor = '', banner = ''): void {
    this.clearRigs();
    this.currentReplay = rec;
    this.active = true;
    this.group.visible = true;
    this.playTime = Math.max(0, Math.min(rec.duration, startSec));
    this.playing = true;
    this.speed = isKillCam ? 0.75 : 1;
    this.isKillCam = isKillCam;
    this.killCamEnd = isKillCam ? Math.min(rec.duration, this.playTime + 7.0) : rec.duration;
    this.killCamBanner = banner;
    this.cameraMode = isKillCam ? 'tpp' : 'tpp';
    this.selectedActor = focusActor || rec.playerName;
    this.lastEventIdx = this.findEventIdx(this.playTime);

    const state = interpolateReplayAt(rec, this.playTime);
    const focus = state.actors.find((a) => a.name === this.selectedActor) || state.actors[0];
    if (focus) {
      this.freeCamPos.set(focus.x, focus.y + 8, focus.z + 10);
      this.freeCamYaw = focus.yaw;
    }
  }

  public close(): void {
    this.active = false;
    this.group.visible = false;
    this.currentReplay = null;
    this.isKillCam = false;
    this.clearRigs();
  }

  private clearRigs(): void {
    for (const r of this.rigs.values()) {
      this.group.remove(r.root);
    }
    this.rigs.clear();
    this.lastWeapon.clear();
  }

  private findEventIdx(t: number): number {
    if (!this.currentReplay) return 0;
    const evs = this.currentReplay.events;
    let i = 0;
    while (i < evs.length && evs[i].t < t) i++;
    return i;
  }

  public seek(t: number): void {
    if (!this.currentReplay) return;
    this.playTime = Math.max(0, Math.min(this.currentReplay.duration, t));
    this.lastEventIdx = this.findEventIdx(this.playTime);
  }

  public getActorNames(): string[] {
    if (!this.currentReplay || this.currentReplay.frames.length === 0) return [];
    return this.currentReplay.frames[0].actors.map((a) => a[0]);
  }

  public step(
    dt: number,
    onShot?: (x: number, y: number, z: number, tx: number, ty: number, tz: number, weapon: string) => void,
    onExplosion?: (x: number, y: number, z: number) => void
  ): { actors: InterpolatedActor[]; zone: ZoneTuple; done: boolean } {
    if (!this.active || !this.currentReplay) {
      return { actors: [], zone: [0, 0, 520, 0, 0, 340], done: true };
    }
    if (this.playing) {
      this.playTime = Math.min(this.currentReplay.duration, this.playTime + dt * this.speed);
    }

    // Fire visual combat events that passed during this tick
    const evs = this.currentReplay.events;
    while (this.lastEventIdx < evs.length && evs[this.lastEventIdx].t <= this.playTime) {
      const ev = evs[this.lastEventIdx++];
      if (ev.kind === 'shot' && ev.x !== undefined && ev.tx !== undefined) {
        onShot?.(ev.x, ev.y ?? 1.4, ev.z ?? 0, ev.tx, ev.ty ?? 1.4, ev.tz ?? 0, ev.weapon || 'm416');
      } else if (ev.kind === 'explosion' && ev.x !== undefined) {
        onExplosion?.(ev.x, ev.y ?? 1, ev.z ?? 0);
      }
    }

    const snap = interpolateReplayAt(this.currentReplay, this.playTime);
    const seen = new Set<string>();
    for (const a of snap.actors) {
      seen.add(a.name);
      let rig = this.rigs.get(a.name);
      if (!rig) {
        const preset = CHARACTER_PRESETS[a.charIdx % CHARACTER_PRESETS.length] ?? CHARACTER_PRESETS[0];
        rig = new CharacterRig(preset);
        this.rigs.set(a.name, rig);
        this.group.add(rig.root);
      }
      if (a.weaponId && this.lastWeapon.get(a.name) !== a.weaponId) {
        rig.setWeapon(a.weaponId as WeaponId);
        this.lastWeapon.set(a.name, a.weaponId);
      }
      rig.root.visible = !a.inVehicle;
      rig.root.position.set(a.x, a.y, a.z);
      rig.root.rotation.y = a.yaw;
      rig.update(dt, {
        moveSpeed: a.moveSpeed,
        maxSpeed: 6.5,
        stance: a.stance,
        isGrounded: !a.dropping,
        isAiming: a.aiming,
        isDropping: a.dropping,
        hasParachute: a.parachute,
        inVehicle: a.inVehicle,
        unarmed: a.unarmed,
        reloadProgress: 0,
        recoilKick: 0,
        dead: !a.alive,
        aimPitch: a.pitch,
      });
    }
    for (const [name, rig] of this.rigs) {
      if (!seen.has(name)) rig.root.visible = false;
    }

    const done = this.isKillCam && this.playTime >= this.killCamEnd;
    return { actors: snap.actors, zone: snap.zone, done };
  }
}
