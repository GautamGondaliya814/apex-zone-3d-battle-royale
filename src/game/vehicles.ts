import * as THREE from 'three';
import { VEHICLE_SPECS, WATER_LEVEL, WORLD_HALF } from './constants';
import { VehicleSpec, VehicleType } from './types';
import { createVehicleMesh, VehicleVisual } from './vehicleMesh';
import { getTerrainSlopeNormal, getWalkableGroundHeight } from './terrain';
import { CollisionWorld } from './collision';
import { EffectsManager } from './effects';

export interface Vehicle {
  id: number;
  type: VehicleType;
  spec: VehicleSpec;
  position: THREE.Vector3;
  yaw: number;
  speed: number;
  health: number;
  destroyed: boolean;
  driverIsPlayer: boolean;
  visual: VehicleVisual;
  smokeTimer: number;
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

  public spawnAll(spawns: { pos: THREE.Vector3; yaw: number; type: VehicleType }[]): void {
    this.clear();
    spawns.forEach((s, idx) => {
      const spec = VEHICLE_SPECS[s.type];
      const color = spec.colorOptions[idx % spec.colorOptions.length];
      const visual = createVehicleMesh(s.type, color);
      const y = getWalkableGroundHeight(s.pos.x, s.pos.z);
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
        destroyed: false,
        driverIsPlayer: false,
        visual,
        smokeTimer: 0,
      });
    });
  }

  public findNearest(pos: THREE.Vector3, maxDist = 5.2): Vehicle | null {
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

  public damageVehicle(v: Vehicle, dmg: number, effects: EffectsManager, onExplode?: (pos: THREE.Vector3) => void): void {
    if (v.destroyed) return;
    v.health -= dmg;
    if (v.health <= 0) {
      v.health = 0;
      v.destroyed = true;
      v.speed = 0;
      v.driverIsPlayer = false;
      v.visual.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
          if (m && m.color) {
            m.color.setHex(0x27272a);
          }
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
    effects: EffectsManager
  ): void {
    for (const v of this.vehicles) {
      if (v === activeVehicle && !v.destroyed) {
        // Accelerate / brake / reverse
        if (throttle > 0) {
          v.speed += v.spec.accel * throttle * dt;
        } else if (throttle < 0) {
          if (v.speed > 1.2) {
            v.speed -= v.spec.brake * dt;
          } else {
            v.speed += v.spec.accel * 0.65 * throttle * dt;
          }
        } else {
          // Natural rolling friction
          v.speed *= Math.max(0, 1 - dt * 1.45);
        }

        if (handbrake) {
          v.speed *= Math.max(0, 1 - dt * 5.2);
        }

        v.speed = THREE.MathUtils.clamp(v.speed, -v.spec.reverseSpeed, v.spec.maxSpeed);

        // Steering scales smoothly with forward velocity
        const speedFactor = Math.min(1, Math.abs(v.speed) / 4.5);
        const dirSign = v.speed >= 0 ? 1 : -1;
        v.yaw += steer * v.spec.turnRate * speedFactor * dirSign * dt;

        // Forward movement (-Z local)
        const moveX = -Math.sin(v.yaw) * v.speed * dt;
        const moveZ = -Math.cos(v.yaw) * v.speed * dt;
        const nextPos = new THREE.Vector3(v.position.x + moveX, v.position.y + 0.3, v.position.z + moveZ);

        // World bounds
        nextPos.x = THREE.MathUtils.clamp(nextPos.x, -WORLD_HALF + 8, WORLD_HALF - 8);
        nextPos.z = THREE.MathUtils.clamp(nextPos.z, -WORLD_HALF + 8, WORLD_HALF - 8);

        // Check building/rock/tree collisions
        const res = collision.resolveCharacter(nextPos, v.spec.halfWidth + 0.35, v.spec.height, getWalkableGroundHeight(nextPos.x, nextPos.z), 1.4);
        if (res.collided) {
          if (Math.abs(v.speed) > 11) {
            effects.spawnImpact(nextPos, 'spark');
          }
          v.speed *= -0.32;
        }

        // Slow down in deep water
        const groundY = getWalkableGroundHeight(nextPos.x, nextPos.z);
        if (groundY < WATER_LEVEL - 0.5) {
          v.speed *= Math.max(0, 1 - dt * 4.5);
        }

        v.position.set(nextPos.x, Math.max(groundY, WATER_LEVEL - 0.4), nextPos.z);

        // Rotate wheels
        const wheelSpin = (v.speed * dt) / 0.4;
        for (const w of v.visual.wheels) {
          w.rotation.x -= wheelSpin;
        }

        // Subtle slope alignment
        const norm = getTerrainSlopeNormal(v.position.x, v.position.z);
        const pitch = THREE.MathUtils.clamp((norm.nz * Math.cos(v.yaw) + norm.nx * Math.sin(v.yaw)) * 0.55, -0.35, 0.35);
        const roll = THREE.MathUtils.clamp((-norm.nx * Math.cos(v.yaw) + norm.nz * Math.sin(v.yaw)) * 0.45, -0.3, 0.3);
        v.visual.group.rotation.order = 'YXZ';
        v.visual.group.rotation.y = v.yaw;
        v.visual.group.rotation.x = THREE.MathUtils.lerp(v.visual.group.rotation.x, pitch, dt * 8);
        v.visual.group.rotation.z = THREE.MathUtils.lerp(v.visual.group.rotation.z, roll + (v.type === 'motorcycle' ? steer * speedFactor * 0.25 : 0), dt * 8);

        // Exhaust smoke when accelerating
        if (Math.abs(throttle) > 0.2 && Math.random() < 0.22) {
          const tail = v.position.clone().add(new THREE.Vector3(Math.sin(v.yaw) * 2.1, 0.4, Math.cos(v.yaw) * 2.1));
          effects.spawnSmokePuff(tail);
        }
      } else {
        // Coasting empty vehicle to stop
        v.speed *= Math.max(0, 1 - dt * 3.0);
        const gY = getWalkableGroundHeight(v.position.x, v.position.z);
        v.position.y = Math.max(gY, WATER_LEVEL - 0.4);
      }

      // Damaged vehicle emits dark smoke
      if (v.health < v.spec.maxHealth * 0.45 || v.destroyed) {
        v.smokeTimer -= dt;
        if (v.smokeTimer <= 0) {
          v.smokeTimer = 0.25;
          effects.spawnSmokePuff(v.position.clone().add(new THREE.Vector3(0, 1.35, 0)));
        }
      }

      v.visual.group.position.copy(v.position);
      if (v !== activeVehicle) {
        v.visual.group.rotation.y = v.yaw;
      }
    }
  }
}
