import * as THREE from 'three';
import { GRAVITY, WEAPONS } from './constants';
import { WeaponId } from './types';
import { getWalkableGroundHeight } from './terrain';
import { CollisionWorld } from './collision';
import { EffectsManager } from './effects';
import { AudioManager } from './audio';

interface GrenadeProj {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fuse: number;
  fromPlayer: boolean;
}

export class GrenadeSystem {
  public group = new THREE.Group();
  private grenades: GrenadeProj[] = [];
  private geo = new THREE.SphereGeometry(0.14, 8, 8);
  private mat = new THREE.MeshStandardMaterial({ color: 0x3b5234, roughness: 0.6 });

  public throwGrenade(origin: THREE.Vector3, dir: THREE.Vector3, fromPlayer: boolean): void {
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.position.copy(origin);
    this.group.add(mesh);
    const vel = dir.clone().normalize().multiplyScalar(22);
    vel.y += 6.5;
    this.grenades.push({ mesh, pos: origin.clone(), vel, fuse: 2.35, fromPlayer });
  }

  public update(
    dt: number,
    collision: CollisionWorld,
    effects: EffectsManager,
    audio: AudioManager,
    listenerPos: THREE.Vector3,
    onDetonate: (pos: THREE.Vector3, fromPlayer: boolean) => void
  ): void {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      g.vel.y -= GRAVITY * 0.72 * dt;
      const nextPos = g.pos.clone().addScaledVector(g.vel, dt);

      // Bounce off terrain
      const gy = getWalkableGroundHeight(nextPos.x, nextPos.z) + 0.14;
      if (nextPos.y < gy) {
        nextPos.y = gy;
        g.vel.y = Math.abs(g.vel.y) * 0.42;
        g.vel.x *= 0.68;
        g.vel.z *= 0.68;
      }

      // Bounce off walls
      const col = collision.resolveCharacter(nextPos, 0.16, 0.3, gy - 0.14, 0.2);
      if (col.collided) {
        g.vel.x *= -0.45;
        g.vel.z *= -0.45;
      }

      g.pos.copy(nextPos);
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += dt * 7;

      if (g.fuse <= 0) {
        this.group.remove(g.mesh);
        effects.spawnExplosion(g.pos);
        audio.playExplosion(g.pos.distanceTo(listenerPos));
        onDetonate(g.pos, g.fromPlayer);
        this.grenades.splice(i, 1);
      }
    }
  }

  public clear(): void {
    this.grenades.forEach((g) => this.group.remove(g.mesh));
    this.grenades.length = 0;
  }
}

// Helper: ray-vs-capsule/cylinder check for accurate torso & headshot detection
export function rayHitCharacter(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  targetPos: THREE.Vector3,
  targetHeight: number,
  radius = 0.5
): { hit: boolean; distance: number; headshot: boolean; point: THREE.Vector3 } {
  const ox = origin.x - targetPos.x;
  const oz = origin.z - targetPos.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  if (a < 1e-6) return { hit: false, distance: maxDist, headshot: false, point: origin.clone() };
  const b = 2 * (ox * dir.x + oz * dir.z);
  const c = ox * ox + oz * oz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return { hit: false, distance: maxDist, headshot: false, point: origin.clone() };
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0.25 || t > maxDist) return { hit: false, distance: maxDist, headshot: false, point: origin.clone() };

  const hitY = origin.y + dir.y * t;
  if (hitY < targetPos.y + 0.05 || hitY > targetPos.y + targetHeight + 0.16) {
    return { hit: false, distance: maxDist, headshot: false, point: origin.clone() };
  }

  const headshot = hitY >= targetPos.y + targetHeight - 0.34;
  return {
    hit: true,
    distance: t,
    headshot,
    point: new THREE.Vector3(
      origin.x + dir.x * t,
      hitY,
      origin.z + dir.z * t
    ),
  };
}

export function applySpread(dir: THREE.Vector3, spread: number): THREE.Vector3 {
  const out = dir.clone();
  out.x += (Math.random() - 0.5) * spread * 2;
  out.y += (Math.random() - 0.5) * spread * 2;
  out.z += (Math.random() - 0.5) * spread * 2;
  return out.normalize();
}

export function getWeaponDamageWithFalloff(weaponId: WeaponId, dist: number, isHeadshot: boolean): number {
  const def = WEAPONS[weaponId];
  let dmg = def.damage * (isHeadshot ? def.headshotMult : 1);
  if (def.category === 'shotgun') {
    dmg *= Math.max(0.28, 1 - dist / def.range);
  } else if (def.category === 'smg' && dist > 45) {
    dmg *= Math.max(0.45, 1 - (dist - 45) / 110);
  }
  return dmg;
}
