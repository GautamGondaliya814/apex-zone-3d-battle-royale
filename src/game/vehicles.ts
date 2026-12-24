import * as THREE from 'three';
import { VEHICLE_SPECS, WATER_LEVEL, WORLD_HALF } from './constants';
import { VehicleSpec, VehicleType } from './types';
import { createVehicleMesh, VehicleVisual } from './vehicleMesh';
import { getRoadFactor, getTerrainSlopeNormal, getWalkableGroundHeight } from './terrain';
import { CollisionWorld } from './collision';
import { EffectsManager } from './effects';
import { expDampFactor, expDecay } from './physics';

export interface Vehicle {
  id: number;
  type: VehicleType;
  spec: VehicleSpec;
  position: THREE.Vector3;
  yaw: number;
  speed: number;
  health: number;
  engineHealth: number; // 0..100 — impacts acceleration & top speed
  flatTires: number; // 0..4 — impacts grip, wobble & steering pull
  engineOn: boolean;
  gear: string; // 'R' | 'N' | '1' | '2' | '3' | '4' | '5'
  fuel: number;
  destroyed: boolean;
  driverIsPlayer: boolean;
  aiDriverBotId: number | null;
  seatIndex: 0 | 1; // 0 = driver, 1 = passenger
  visual: VehicleVisual;
  smokeTimer: number;
  bouncePhase: number;
  lastImpactAt: number;
}

export function computeGear(speed: number, maxSpeed: number): string {
  if (speed < -0.6) return 'R';
  const r = Math.abs(speed) / Math.max(1, maxSpeed);
  if (r < 0.04) return 'N';
  if (r < 0.22) return '1';
  if (r < 0.42) return '2';
  if (r < 0.64) return '3';
  if (r < 0.84) return '4';
  return '5';
}

export class VehicleManager {
  public group = new THREE.Group();
  public vehicles: Vehicle[] = [];
  private nextId = 1;

  public clear(): void {
    this.vehicles.forEach((v) => this.group.remove(v.visual.group));
    this.vehicles.length = 0;
    this.nextId = 1;
  }

  public spawnSingleVehicle(pos: THREE.Vector3, yaw: number, type: VehicleType): Vehicle | null {
    const spec = VEHICLE_SPECS[type];
    if (!spec) return null;
    const color = spec.colorOptions[this.nextId % spec.colorOptions.length];
    const visual = createVehicleMesh(type, color);
    const y = spec.isBoat ? WATER_LEVEL - 0.12 : getWalkableGroundHeight(pos.x, pos.z);
    const p = new THREE.Vector3(pos.x, y, pos.z);
    visual.group.position.copy(p);
    visual.group.rotation.y = yaw;
    this.group.add(visual.group);
    const v: Vehicle = {
      id: this.nextId++,
      type,
      spec,
      position: p,
      yaw,
      speed: 0,
      health: spec.maxHealth,
      engineHealth: 100,
      flatTires: 0,
      engineOn: true,
      gear: 'N',
      fuel: spec.maxFuel * 0.9,
      destroyed: false,
      driverIsPlayer: false,
      aiDriverBotId: null,
      seatIndex: 0,
      visual,
      smokeTimer: 0,
      bouncePhase: Math.random() * Math.PI * 2,
      lastImpactAt: 0,
    };
    this.vehicles.push(v);
    return v;
  }

  public spawnAll(spawns: { pos: THREE.Vector3; yaw: number; type: VehicleType }[]): void {
    this.clear();
    spawns.forEach((s, idx) => {
      const spec = VEHICLE_SPECS[s.type];
      if (!spec) return;
      const color = spec.colorOptions[idx % spec.colorOptions.length];
      const visual = createVehicleMesh(s.type, color);
      const y = spec.isBoat ? WATER_LEVEL - 0.12 : getWalkableGroundHeight(s.pos.x, s.pos.z);
      const pos = new THREE.Vector3(s.pos.x, y, s.pos.z);
      visual.group.position.copy(pos);
      visual.group.rotation.y = s.yaw;
      this.group.add(visual.group);

      this.vehicles.push({
        id: this.nextId++,
        type: s.type,
        spec,
        position: pos,
        yaw: s.yaw,
        speed: 0,
        health: spec.maxHealth,
        engineHealth: 100,
        flatTires: 0,
        engineOn: true,
        gear: 'N',
        fuel: spec.maxFuel * (0.55 + Math.random() * 0.45),
        destroyed: false,
        driverIsPlayer: false,
        aiDriverBotId: null,
        seatIndex: 0,
        visual,
        smokeTimer: 0,
        bouncePhase: Math.random() * Math.PI * 2,
        lastImpactAt: 0,
      });
    });
  }

  public findNearest(pos: THREE.Vector3, maxDist = 5.4): Vehicle | null {
    let best: Vehicle | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      const d = pos.distanceTo(v.position);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  public toggleEngine(v: Vehicle): boolean {
    if (v.destroyed || v.fuel <= 0.1) {
      v.engineOn = false;
      return false;
    }
    v.engineOn = !v.engineOn;
    return v.engineOn;
  }

  public refuelVehicle(v: Vehicle, pct = 50): number {
    if (v.destroyed) return 0;
    const add = (v.spec.maxFuel * pct) / 100;
    const before = v.fuel;
    v.fuel = Math.min(v.spec.maxFuel, v.fuel + add);
    if (v.fuel > 0.5) v.engineOn = true;
    return Math.round(v.fuel - before);
  }

  /**
   * Tests left, right, rear, and roof offsets so players never exit inside solid geometry.
   */
  public findSafeExitPosition(v: Vehicle, collision: CollisionWorld): THREE.Vector3 {
    const candidates = [
      new THREE.Vector3(-v.spec.halfWidth - 1.15, 0.3, 0),
      new THREE.Vector3(v.spec.halfWidth + 1.15, 0.3, 0),
      new THREE.Vector3(0, 0.3, v.spec.halfLength + 1.25),
      new THREE.Vector3(0, v.spec.height + 0.35, 0),
    ];
    for (const off of candidates) {
      const world = off.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), v.yaw).add(v.position);
      const gy = getWalkableGroundHeight(world.x, world.z);
      world.y = Math.max(gy + 0.05, world.y);
      const test = collision.resolveCharacter(world.clone(), 0.42, 1.75, gy, 0.7);
      if (!test.collided) {
        return new THREE.Vector3(world.x, Math.max(gy, WATER_LEVEL - 0.1), world.z);
      }
    }
    return new THREE.Vector3(v.position.x, v.position.y + v.spec.height + 0.4, v.position.z);
  }

  public raycastVehicles(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number
  ): { vehicle: Vehicle; distance: number; point: THREE.Vector3; part: 'body' | 'engine' | 'tire' | 'glass' } | null {
    let best: { vehicle: Vehicle; distance: number; point: THREE.Vector3; part: 'body' | 'engine' | 'tire' | 'glass' } | null = null;
    for (const v of this.vehicles) {
      const r = Math.max(v.spec.halfWidth, v.spec.halfLength) + 0.3;
      const center = v.position.clone().add(new THREE.Vector3(0, v.spec.height * 0.5, 0));
      const oc = center.sub(origin);
      const proj = oc.dot(dir);
      if (proj < 0 || proj > maxDist) continue;
      const perpSq = oc.lengthSq() - proj * proj;
      if (perpSq > r * r) continue;
      if (best && proj >= best.distance) continue;
      const pt = origin.clone().addScaledVector(dir, proj);
      const relY = pt.y - v.position.y;
      const localZ = (pt.z - v.position.z) * Math.cos(-v.yaw) - (pt.x - v.position.x) * Math.sin(-v.yaw);
      let part: 'body' | 'engine' | 'tire' | 'glass' = 'body';
      if (relY < 0.52 && !v.spec.isBoat) part = 'tire';
      else if (relY > v.spec.height * 0.62) part = 'glass';
      else if (localZ < -v.spec.halfLength * 0.45) part = 'engine';
      best = { vehicle: v, distance: proj, point: pt, part };
    }
    return best;
  }

  public damageVehicle(
    v: Vehicle,
    dmg: number,
    effects: EffectsManager,
    onExplode?: (pos: THREE.Vector3) => void,
    kind: 'bullet' | 'collision' = 'bullet'
  ): void {
    if (v.destroyed) return;
    v.health -= dmg;
    if (kind === 'collision' || dmg >= 14) {
      v.engineHealth = Math.max(18, v.engineHealth - dmg * 0.22);
    }
    if (kind === 'bullet' && v.flatTires < 2 && Math.random() < 0.2) {
      v.flatTires++;
    }
    if (v.health <= 0) {
      v.health = 0;
      v.engineHealth = 0;
      v.engineOn = false;
      v.destroyed = true;
      v.speed = 0;
      v.gear = 'N';
      v.driverIsPlayer = false;
      v.aiDriverBotId = null;
      v.visual.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
          if (m && m.color) m.color.setHex(0x27272a);
        }
      });
      effects.spawnExplosion(v.position);
      onExplode?.(v.position);
    }
  }

  public update(
    dt: number,
    activeVehicle: Vehicle | null,
    throttle: number,
    steer: number,
    handbrake: boolean,
    collision: CollisionWorld,
    effects: EffectsManager,
    onCollisionImpact?: (speed: number, pos: THREE.Vector3) => void,
    wetTraction = 1.0
  ): void {
    const now = performance.now();

    for (const v of this.vehicles) {
      if (v === activeVehicle && !v.destroyed && v.seatIndex === 0) {
        const hasFuel = v.fuel > 0.1;
        if (!hasFuel) v.engineOn = false;

        // Engine & tyre damage directly affect actual driving performance!
        const engineMult = 0.48 + (v.engineHealth / 100) * 0.52;
        const tireMult = Math.max(0.58, 1 - v.flatTires * 0.14);
        const effMax = v.spec.maxSpeed * engineMult * tireMult;
        const effAccel = v.spec.accel * engineMult;
        const effThrottle = hasFuel && v.engineOn ? throttle : 0;

        if (effThrottle > 0) {
          v.speed += effAccel * effThrottle * dt;
          v.fuel = Math.max(0, v.fuel - v.spec.fuelBurnRate * (1 + Math.abs(v.speed) / 45) * dt);
        } else if (effThrottle < 0) {
          if (v.speed > 1.2) v.speed -= v.spec.brake * wetTraction * dt;
          else v.speed += effAccel * 0.65 * effThrottle * dt;
          v.fuel = Math.max(0, v.fuel - v.spec.fuelBurnRate * 0.6 * dt);
        } else {
          // Off-road vs asphalt rolling resistance (FPS-independent exponential coasting decay)
          const offRoadDrag = v.spec.isBoat ? 1.1 : (getRoadFactor(v.position.x, v.position.z) > 0.35 ? 1.35 : 1.78);
          v.speed *= expDecay(offRoadDrag * wetTraction, dt);
        }

        if (handbrake) {
          v.speed *= expDecay(5.0 * wetTraction, dt);
          if (Math.abs(v.speed) > 8 && Math.random() < 0.45 && !v.spec.isBoat) {
            effects.spawnSmokePuff(v.position.clone().add(new THREE.Vector3(Math.sin(v.yaw) * 1.4, 0.18, Math.cos(v.yaw) * 1.4)));
          }
        }
        v.speed = THREE.MathUtils.clamp(v.speed, -v.spec.reverseSpeed, effMax);
        v.gear = computeGear(v.speed, v.spec.maxSpeed);

        const speedFactor = Math.min(1, Math.abs(v.speed) / 4.5);
        const dirSign = v.speed >= 0 ? 1 : -1;
        const driftBoost = (handbrake ? 1.38 : 1.0) * (wetTraction < 0.9 ? 1.22 : 1.0);
        const tirePull = v.flatTires > 0 ? Math.sin(now * 0.008) * 0.08 * v.flatTires : 0;
        v.yaw += (steer + tirePull) * v.spec.turnRate * driftBoost * speedFactor * dirSign * dt;

        const moveX = -Math.sin(v.yaw) * v.speed * dt;
        const moveZ = -Math.cos(v.yaw) * v.speed * dt;
        const nextPos = new THREE.Vector3(v.position.x + moveX, v.position.y + 0.3, v.position.z + moveZ);

        nextPos.x = THREE.MathUtils.clamp(nextPos.x, -WORLD_HALF + 8, WORLD_HALF - 8);
        nextPos.z = THREE.MathUtils.clamp(nextPos.z, -WORLD_HALF + 8, WORLD_HALF - 8);

        const groundY = getWalkableGroundHeight(nextPos.x, nextPos.z);

        if (v.spec.isBoat) {
          if (groundY > WATER_LEVEL + 0.15) {
            v.speed *= -0.25;
            nextPos.x = v.position.x;
            nextPos.z = v.position.z;
          }
          v.position.set(nextPos.x, WATER_LEVEL - 0.12 + Math.sin(now * 0.004) * 0.06, nextPos.z);
          if (Math.abs(v.speed) > 4 && Math.random() < 0.35) {
            effects.spawnSmokePuff(v.position.clone().add(new THREE.Vector3(Math.sin(v.yaw) * 2.8, 0.05, Math.cos(v.yaw) * 2.8)));
          }
        } else {
          // Resolve solid world obstacle collisions + mutual collision damage!
          const res = collision.resolveCharacter(nextPos, v.spec.halfWidth + 0.35, v.spec.height, groundY, 1.4);
          if (res.collided && Math.abs(v.speed) > 3.5) {
            const impactSpd = Math.abs(v.speed);
            if (impactSpd > 10 && now - v.lastImpactAt > 350) {
              v.lastImpactAt = now;
              effects.spawnImpact(nextPos, 'spark');
              this.damageVehicle(v, (impactSpd - 8) * 1.45, effects, undefined, 'collision');
              onCollisionImpact?.(impactSpd, nextPos);
            }
            v.speed *= -0.32;
          }

          // Vehicle-vs-Vehicle collision response!
          for (const other of this.vehicles) {
            if (other === v || other.spec.isBoat) continue;
            const minD = v.spec.halfWidth + other.spec.halfWidth + 0.7;
            const d = Math.hypot(nextPos.x - other.position.x, nextPos.z - other.position.z);
            if (d > 0.01 && d < minD) {
              const push = (minD - d) * 0.5;
              const nx = (nextPos.x - other.position.x) / d;
              const nz = (nextPos.z - other.position.z) / d;
              nextPos.x += nx * push;
              nextPos.z += nz * push;
              if (Math.abs(v.speed) > 9 && now - v.lastImpactAt > 400) {
                v.lastImpactAt = now;
                this.damageVehicle(v, Math.abs(v.speed) * 0.9, effects, undefined, 'collision');
                this.damageVehicle(other, Math.abs(v.speed) * 0.9, effects, undefined, 'collision');
                onCollisionImpact?.(Math.abs(v.speed), nextPos);
              }
              v.speed *= -0.22;
            }
          }

          // Shallow water splash & drag (FPS-independent exponential decay)
          if (groundY < WATER_LEVEL - 0.35) {
            v.speed *= expDecay(4.2, dt);
            if (Math.abs(v.speed) > 3 && Math.random() < 0.35) {
              effects.spawnSmokePuff(v.position.clone().add(new THREE.Vector3(0, 0.25, 0)));
            }
          }
          // Off-road dirt dust kicked up by rear tires at speed
          if (groundY >= WATER_LEVEL - 0.2 && Math.abs(v.speed) > 10 && getRoadFactor(v.position.x, v.position.z) < 0.35 && Math.random() < 0.32) {
            const dustPos = v.position.clone().add(new THREE.Vector3(Math.sin(v.yaw) * 1.7, 0.14, Math.cos(v.yaw) * 1.7));
            effects.spawnImpactByMaterial(dustPos, new THREE.Vector3(0, 1, 0), 'dirt');
          }
          v.position.set(nextPos.x, Math.max(groundY, WATER_LEVEL - 0.4), nextPos.z);

          const wheelSpin = (v.speed * dt) / 0.4;
          for (const w of v.visual.wheels) w.rotation.x -= wheelSpin;

          // Terrain slope pitch/roll + suspension bounce + throttle squat/brake dive!
          v.bouncePhase += Math.abs(v.speed) * dt * 1.1;
          const suspBounce = Math.sin(v.bouncePhase) * Math.min(0.035, Math.abs(v.speed) * 0.0012);
          const norm = getTerrainSlopeNormal(v.position.x, v.position.z);
          const slopePitch = THREE.MathUtils.clamp((norm.nz * Math.cos(v.yaw) + norm.nx * Math.sin(v.yaw)) * 0.55, -0.35, 0.35);
          const accelDive = effThrottle < 0 && v.speed > 1 ? 0.062 : -effThrottle * 0.048;
          const roll = THREE.MathUtils.clamp((-norm.nx * Math.cos(v.yaw) + norm.nz * Math.sin(v.yaw)) * 0.45, -0.3, 0.3);
          const suspBlend = expDampFactor(8.5, dt);
          v.visual.group.rotation.order = 'YXZ';
          v.visual.group.rotation.y = v.yaw;
          v.visual.group.rotation.x = THREE.MathUtils.lerp(v.visual.group.rotation.x, slopePitch + accelDive, suspBlend);
          v.visual.group.rotation.z = THREE.MathUtils.lerp(
            v.visual.group.rotation.z,
            roll + (v.type === 'motorcycle' ? steer * speedFactor * 0.25 : steer * speedFactor * -0.065) + suspBounce,
            suspBlend
          );

          if (Math.abs(effThrottle) > 0.2 && Math.random() < 0.24) {
            const tail = v.position.clone().add(new THREE.Vector3(Math.sin(v.yaw) * 2.1, 0.35, Math.cos(v.yaw) * 2.1));
            effects.spawnSmokePuff(tail);
          }
        }
      } else {
        v.speed *= expDecay(3.0, dt);
        v.gear = 'N';
        const gY = getWalkableGroundHeight(v.position.x, v.position.z);
        v.position.y = v.spec.isBoat
          ? WATER_LEVEL - 0.12 + Math.sin(now * 0.003 + v.id) * 0.05
          : Math.max(gY, WATER_LEVEL - 0.4);
      }

      // Critical health smoke & fiery puffs!
      if (v.health < v.spec.maxHealth * 0.45 || v.destroyed) {
        v.smokeTimer -= dt;
        if (v.smokeTimer <= 0) {
          v.smokeTimer = v.health < v.spec.maxHealth * 0.2 ? 0.12 : 0.26;
          effects.spawnSmokePuff(v.position.clone().add(new THREE.Vector3(0, 1.35, 0)));
          if (v.health < v.spec.maxHealth * 0.2 && !v.destroyed) {
            effects.spawnImpact(v.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 1.25, (Math.random() - 0.5) * 0.8)), 'spark');
          }
        }
      }

      v.visual.group.position.copy(v.position);
      if (v !== activeVehicle || v.spec.isBoat) {
        v.visual.group.rotation.y = v.yaw;
      }
    }
  }
}
