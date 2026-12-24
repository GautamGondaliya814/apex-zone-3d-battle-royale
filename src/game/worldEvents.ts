import * as THREE from 'three';
import { getWalkableGroundHeight } from './terrain';
import { LootManager } from './loot';
import { VehicleManager } from './vehicles';
import { EffectsManager } from './effects';
import { VehicleType, WeaponId } from './types';

export type WorldEventType =
  | 'supply_drop'
  | 'special_loot_zone'
  | 'military_convoy'
  | 'treasure_cache'
  | 'high_risk_zone'
  | 'emergency_supply'
  | 'vehicle_spawn';

export interface LiveEventConfig {
  id: string;
  name: string;
  category: 'seasonal' | 'scheduled' | 'special';
  type: WorldEventType;
  seasonTheme: 'none' | 'winter' | 'summer' | 'monsoon' | 'festival';
  weatherOverride: string;
  mapIds: string[];
  description: string;
  enabled: boolean;
  startAt: number;
  endAt: number;
  location: { x: number; z: number } | null;
  reward: { xp: number; eventPoints: number; bp: number; badge: string; cosmeticId: string };
  objectives: Array<{ id: string; label: string; goal: number; kind: string }>;
  updatedAt?: number;
}

export interface ActiveWorldEvent {
  instanceId: string;
  configId?: string;
  type: WorldEventType;
  title: string;
  description: string;
  objective: string;
  color: string;
  seasonTheme: string;
  x: number;
  z: number;
  radius: number;
  startedAt: number;
  expiresAt: number;
  durationSec: number;
  state: 'active' | 'claimed' | 'expired';
  claimedBy: string[];
  reward: { xp: number; eventPoints: number; bp: number; badge: string; cosmeticId: string };
}

export interface EventCompletedRecord {
  instanceId: string;
  title: string;
  type: WorldEventType;
  completedAt: number;
  rewardXp: number;
  rewardPoints: number;
  rewardBp: number;
}

interface EventVisual {
  group: THREE.Group;
  ring: THREE.Mesh;
  beam: THREE.Mesh;
  hazardTimer: number;
  visited: boolean;
  spawnedProps: boolean;
}

export const DEFAULT_LOCAL_EVENT_CONFIGS: LiveEventConfig[] = [
  {
    id: 'evt_winter_frost',
    name: 'WINTER FROST OPERATION',
    category: 'seasonal',
    type: 'supply_drop',
    seasonTheme: 'winter',
    weatherOverride: 'snow',
    mapIds: ['snow_valley', 'green_island'],
    description: 'Blizzard supply drops descend with arctic tactical gear and double survival bonuses.',
    enabled: true,
    startAt: 0,
    endAt: 0,
    location: null,
    reward: { xp: 200, eventPoints: 80, bp: 150, badge: 'FROST RUNNER', cosmeticId: 'chute_stealth' },
    objectives: [
      { id: 'obj_winter_visit', label: 'Visit a marked event zone', goal: 1, kind: 'visit_zone' },
      { id: 'obj_winter_drop', label: 'Secure a Special Supply Drop', goal: 1, kind: 'supply_drop' },
    ],
  },
  {
    id: 'evt_summer_heat',
    name: 'DESERT HEATWAVE',
    category: 'seasonal',
    type: 'military_convoy',
    seasonTheme: 'summer',
    weatherOverride: 'clear',
    mapIds: ['desert_frontier'],
    description: 'Scorching sands expose stranded military convoys and high-speed vehicle caches.',
    enabled: true,
    startAt: 0,
    endAt: 0,
    location: null,
    reward: { xp: 180, eventPoints: 70, bp: 130, badge: 'DUNE RAIDER', cosmeticId: 'title_scout' },
    objectives: [{ id: 'obj_summer_convoy', label: 'Reach a Military Convoy', goal: 1, kind: 'visit_zone' }],
  },
  {
    id: 'evt_monsoon_storm',
    name: 'MONSOON RUSH',
    category: 'seasonal',
    type: 'high_risk_zone',
    seasonTheme: 'monsoon',
    weatherOverride: 'heavy_rain',
    mapIds: ['tropical_jungle', 'green_island'],
    description: 'Torrential storms blanket the island while emergency drops & danger zones intensify.',
    enabled: true,
    startAt: 0,
    endAt: 0,
    location: null,
    reward: { xp: 210, eventPoints: 85, bp: 160, badge: 'STORM SURVIVOR', cosmeticId: 'frame_amber' },
    objectives: [{ id: 'obj_monsoon_survive', label: 'Survive inside a High-Risk Zone', goal: 1, kind: 'survive_zone' }],
  },
  {
    id: 'evt_festival_lights',
    name: 'APEX LANTERN FESTIVAL',
    category: 'seasonal',
    type: 'treasure_cache',
    seasonTheme: 'festival',
    weatherOverride: 'sunset',
    mapIds: ['green_island', 'desert_frontier', 'tropical_jungle', 'snow_valley'],
    description: 'Golden sunset lantern beacons reveal hidden Treasure Caches across all battlegrounds.',
    enabled: true,
    startAt: 0,
    endAt: 0,
    location: null,
    reward: { xp: 250, eventPoints: 100, bp: 220, badge: 'FESTIVAL CHAMPION', cosmeticId: 'chute_solar' },
    objectives: [{ id: 'obj_fest_cache', label: 'Open a Treasure Cache', goal: 1, kind: 'collect_loot' }],
  },
];

const LOCAL_EVENT_POOL: Array<{ type: WorldEventType; title: string; desc: string; color: string; radius: number; dur: number; xp: number; pts: number; bp: number }> = [
  { type: 'supply_drop',       title: 'SPECIAL SUPPLY DROP',   desc: 'Rare weapon + Lv.3 armor crate descending!',    color: '#ef4444', radius: 18, dur: 95,  xp: 140, pts: 50, bp: 90 },
  { type: 'special_loot_zone', title: 'SPECIAL LOOT ZONE',     desc: 'High-tier weapons & optics spawned in zone.',   color: '#38bdf8', radius: 34, dur: 110, xp: 120, pts: 40, bp: 75 },
  { type: 'military_convoy',   title: 'MILITARY CONVOY',       desc: 'Stranded convoy trucks & ammo crates detected!', color: '#f59e0b', radius: 28, dur: 120, xp: 160, pts: 60, bp: 110 },
  { type: 'treasure_cache',    title: 'TREASURE CACHE',        desc: 'Golden cache unlocked — high BP & XP reward!',   color: '#fbbf24', radius: 16, dur: 100, xp: 180, pts: 75, bp: 150 },
  { type: 'high_risk_zone',    title: 'HIGH-RISK COMBAT ZONE', desc: 'Artillery strikes incoming! Stay sharp.',        color: '#dc2626', radius: 44, dur: 75,  xp: 150, pts: 65, bp: 100 },
  { type: 'emergency_supply',  title: 'EMERGENCY SUPPLY',      desc: 'Medical kits & armor dropped urgently.',         color: '#22c55e', radius: 18, dur: 80,  xp: 100, pts: 35, bp: 60 },
  { type: 'vehicle_spawn',     title: 'VEHICLE SUPPLY DROP',   desc: 'Fresh fueled vehicles deployed to depot!',       color: '#a855f7', radius: 22, dur: 120, xp: 90,  pts: 30, bp: 55 },
];

export class WorldEventsManager {
  public group = new THREE.Group();
  public activeEvents: ActiveWorldEvent[] = [];
  public completedHistory: EventCompletedRecord[] = [];
  private visuals = new Map<string, EventVisual>();
  private elapsed = 0;
  private localSeq = 0;
  private nextLocalSpawnAt = 24; // seconds into local match

  public clear(): void {
    for (const vis of this.visuals.values()) {
      this.disposeVisual(vis);
    }
    this.visuals.clear();
    this.activeEvents = [];
    this.localSeq = 0;
    this.nextLocalSpawnAt = 24;
    this.elapsed = 0;
  }

  private disposeVisual(vis: EventVisual): void {
    vis.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((mm) => mm.dispose());
        else mat?.dispose();
      }
    });
    this.group.remove(vis.group);
  }

  public addOrSyncEvent(ev: ActiveWorldEvent, loot: LootManager, vehicles: VehicleManager): void {
    const existingIdx = this.activeEvents.findIndex((e) => e.instanceId === ev.instanceId);
    if (existingIdx >= 0) {
      this.activeEvents[existingIdx] = ev;
      if (ev.state !== 'active') {
        this.removeEventVisual(ev.instanceId);
      }
      return;
    }
    if (ev.state !== 'active') return;
    this.activeEvents.push(ev);
    this.spawnEventAssets(ev, loot, vehicles);
  }

  public endEvent(instanceId: string, state: 'claimed' | 'expired'): ActiveWorldEvent | null {
    const idx = this.activeEvents.findIndex((e) => e.instanceId === instanceId);
    if (idx < 0) return null;
    const ev = this.activeEvents[idx];
    ev.state = state;
    this.completedHistory.unshift({
      instanceId: ev.instanceId,
      title: ev.title,
      type: ev.type,
      completedAt: Date.now(),
      rewardXp: ev.reward.xp,
      rewardPoints: ev.reward.eventPoints,
      rewardBp: ev.reward.bp,
    });
    if (this.completedHistory.length > 25) this.completedHistory.length = 25;
    this.activeEvents.splice(idx, 1);
    this.removeEventVisual(instanceId);
    return ev;
  }

  private removeEventVisual(instanceId: string): void {
    const vis = this.visuals.get(instanceId);
    if (!vis) return;
    this.disposeVisual(vis);
    this.visuals.delete(instanceId);
  }

  private spawnEventAssets(ev: ActiveWorldEvent, loot: LootManager, vehicles: VehicleManager): void {
    const g = new THREE.Group();
    const y = getWalkableGroundHeight(ev.x, ev.z);
    const col = new THREE.Color(ev.color || '#fbbf24');

    // Pulsing ground zone ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(2, ev.radius - 1.4), ev.radius, 48),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(ev.x, y + 0.18, ev.z);
    g.add(ring);

    // Tall vertical tactical beacon beam
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 1.35, 95, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: ev.type === 'high_risk_zone' ? 0.12 : 0.22, side: THREE.DoubleSide, depthWrite: false })
    );
    beam.position.set(ev.x, y + 47.5, ev.z);
    g.add(beam);

    // Festival golden floating lanterns around treasure cache / festival theme
    if (ev.seasonTheme === 'festival' || ev.type === 'treasure_cache') {
      const lGeo = new THREE.SphereGeometry(0.48, 8, 8);
      const lMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const lm = new THREE.Mesh(lGeo, lMat);
        lm.position.set(ev.x + Math.cos(ang) * 7, y + 3.4 + (i % 2) * 1.2, ev.z + Math.sin(ang) * 7);
        g.add(lm);
      }
    }

    this.group.add(g);
    this.visuals.set(ev.instanceId, {
      group: g,
      ring,
      beam,
      hazardTimer: 2.8,
      visited: false,
      spawnedProps: true,
    });

    // Spawn REAL playable world interactions (crates, rare weapons, drivable vehicles!)
    if (ev.type === 'supply_drop') {
      loot.spawnSpecialCrate(ev.x, ev.z, 'm249', 'SPECIAL SUPPLY DROP', 'M249 + LV.3 ARMOR + 8X + MEDS', '#ef4444', true);
    } else if (ev.type === 'emergency_supply') {
      loot.spawnSpecialCrate(ev.x, ev.z, 'sks', 'EMERGENCY SUPPLY', 'MED KIT + FIRST AID + LV.2 ARMOR', '#22c55e', true);
    } else if (ev.type === 'treasure_cache') {
      loot.spawnSpecialCrate(ev.x, ev.z, 'kar98k', 'TREASURE CACHE', 'KAR98K + GOLD REWARD (+150 BP)', '#fbbf24', false);
    } else if (ev.type === 'special_loot_zone') {
      const pool: WeaponId[] = ['m416', 'akm', 'kar98k', 'ump45', 'sks'];
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const px = ev.x + Math.cos(a) * 6;
        const pz = ev.z + Math.sin(a) * 6;
        loot.spawnWeaponDrop(new THREE.Vector3(px, getWalkableGroundHeight(px, pz), pz), pool[i % pool.length]);
      }
    } else if (ev.type === 'military_convoy') {
      const vTypes: VehicleType[] = ['jeep', 'pickup'];
      for (let i = 0; i < 2; i++) {
        const vx = ev.x + (i === 0 ? -7 : 7);
        const vz = ev.z + (i === 0 ? -3 : 4);
        vehicles.spawnSingleVehicle(new THREE.Vector3(vx, getWalkableGroundHeight(vx, vz), vz), 0.35 + i * 0.4, vTypes[i]);
      }
      loot.spawnWeaponDrop(new THREE.Vector3(ev.x, y, ev.z), 'akm');
    } else if (ev.type === 'vehicle_spawn') {
      vehicles.spawnSingleVehicle(new THREE.Vector3(ev.x - 5, y, ev.z), 0, 'buggy');
      vehicles.spawnSingleVehicle(new THREE.Vector3(ev.x + 5, y, ev.z), Math.PI * 0.25, 'car');
    }
  }

  public update({
    dt,
    matchTimeSec,
    isOnline,
    zoneCx,
    zoneCz,
    zoneRadius,
    playerPos,
    loot,
    vehicles,
    effects,
    onEventStarted,
    onEventVisited,
    onEventEnded,
    onHazardDamage,
  }: {
    dt: number;
    matchTimeSec: number;
    isOnline: boolean;
    zoneCx: number;
    zoneCz: number;
    zoneRadius: number;
    playerPos: THREE.Vector3;
    loot: LootManager;
    vehicles: VehicleManager;
    effects: EffectsManager;
    onEventStarted: (ev: ActiveWorldEvent) => void;
    onEventVisited: (ev: ActiveWorldEvent) => void;
    onEventEnded: (ev: ActiveWorldEvent) => void;
    onHazardDamage: (dmg: number, label: string) => void;
  }): void {
    this.elapsed += dt;
    const now = Date.now();

    // Local/offline dynamic world event rotation (online uses authoritative server broadcasts)
    if (!isOnline && this.activeEvents.length < 2 && matchTimeSec >= this.nextLocalSpawnAt) {
      this.nextLocalSpawnAt = matchTimeSec + 52;
      this.localSeq++;
      const tpl = LOCAL_EVENT_POOL[(this.localSeq - 1) % LOCAL_EVENT_POOL.length];
      const ang = Math.random() * Math.PI * 2;
      const d = 35 + Math.random() * Math.min(135, Math.max(40, zoneRadius * 0.48));
      const ex = Math.round(zoneCx + Math.cos(ang) * d);
      const ez = Math.round(zoneCz + Math.sin(ang) * d);
      const ev: ActiveWorldEvent = {
        instanceId: `loc_evt_${this.localSeq}`,
        type: tpl.type,
        title: tpl.title,
        description: tpl.desc,
        objective: tpl.desc,
        color: tpl.color,
        seasonTheme: tpl.type === 'treasure_cache' ? 'festival' : 'none',
        x: ex,
        z: ez,
        radius: tpl.radius,
        startedAt: now,
        expiresAt: now + tpl.dur * 1000,
        durationSec: tpl.dur,
        state: 'active',
        claimedBy: [],
        reward: { xp: tpl.xp, eventPoints: tpl.pts, bp: tpl.bp, badge: '', cosmeticId: '' },
      };
      this.addOrSyncEvent(ev, loot, vehicles);
      onEventStarted(ev);
    }

    for (let i = this.activeEvents.length - 1; i >= 0; i--) {
      const ev = this.activeEvents[i];
      if (!isOnline && now >= ev.expiresAt) {
        const ended = this.endEvent(ev.instanceId, 'expired');
        if (ended) onEventEnded(ended);
        continue;
      }
      const vis = this.visuals.get(ev.instanceId);
      if (!vis) continue;

      // Subtle breathing pulse on ring + beam
      const pulse = 0.28 + Math.sin(this.elapsed * 3.2 + i) * 0.16;
      (vis.ring.material as THREE.MeshBasicMaterial).opacity = pulse;
      (vis.beam.material as THREE.MeshBasicMaterial).opacity = (ev.type === 'high_risk_zone' ? 0.08 : 0.16) + Math.sin(this.elapsed * 2.5) * 0.05;

      // Player entered event zone objective detection
      const dist = Math.hypot(playerPos.x - ev.x, playerPos.z - ev.z);
      if (!vis.visited && dist <= ev.radius) {
        vis.visited = true;
        onEventVisited(ev);
      }

      // Live artillery hazard pulses inside High-Risk Combat Zone!
      if (ev.type === 'high_risk_zone') {
        vis.hazardTimer -= dt;
        if (vis.hazardTimer <= 0) {
          vis.hazardTimer = 3.2 + Math.random() * 2.2;
          const ha = Math.random() * Math.PI * 2;
          const hd = Math.sqrt(Math.random()) * (ev.radius - 4);
          const hx = ev.x + Math.cos(ha) * hd;
          const hz = ev.z + Math.sin(ha) * hd;
          const hy = getWalkableGroundHeight(hx, hz) + 0.5;
          effects.spawnExplosion(new THREE.Vector3(hx, hy, hz));
          const pDist = Math.hypot(playerPos.x - hx, playerPos.z - hz);
          if (pDist < 9.5) {
            const dmg = Math.round((1 - pDist / 9.5) * 28);
            if (dmg > 2) onHazardDamage(dmg, 'RED ZONE BLAST');
          }
        }
      }
    }
  }
}
