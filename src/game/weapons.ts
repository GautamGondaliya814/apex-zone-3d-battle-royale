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
  kind: 'frag' | 'smoke' | 'stun';
}

interface SmokeCloud {
  group: THREE.Group;
  pos: THREE.Vector3;
  radius: number;
  life: number;
  maxLife: number;
}

export class GrenadeSystem {
  public group = new THREE.Group();
  private grenades: GrenadeProj[] = [];
  public smokeClouds: SmokeCloud[] = [];
  private geo = new THREE.SphereGeometry(0.14, 8, 8);
  private fragMat = new THREE.MeshStandardMaterial({ color: 0x3b5234, roughness: 0.6 });
  private smokeMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45 });
  private stunMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.35, roughness: 0.35 });
  private cloudGeo = new THREE.SphereGeometry(1.0, 10, 8);

  public throwGrenade(origin: THREE.Vector3, dir: THREE.Vector3, fromPlayer: boolean, kind: 'frag' | 'smoke' | 'stun' = 'frag'): void {
    const mat = kind === 'smoke' ? this.smokeMat : kind === 'stun' ? this.stunMat : this.fragMat;
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.position.copy(origin);
    this.group.add(mesh);
    const vel = dir.clone().normalize().multiplyScalar(kind === 'smoke' ? 20 : 23);
    vel.y += 6.2;
    this.grenades.push({ mesh, pos: origin.clone(), vel, fuse: kind === 'frag' ? 2.35 : 1.7, fromPlayer, kind });
  }

  private spawnSmokeCloud(pos: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(pos);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      roughness: 0.98,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(this.cloudGeo, mat);
      const a = (i / 8) * Math.PI * 2;
      m.position.set(Math.cos(a) * (1.2 + Math.random() * 1.4), 1.4 + Math.random() * 1.4, Math.sin(a) * (1.2 + Math.random() * 1.4));
      m.scale.setScalar(2.4 + Math.random() * 1.6);
      g.add(m);
    }
    this.group.add(g);
    this.smokeClouds.push({ group: g, pos: pos.clone(), radius: 7.5, life: 13.0, maxLife: 13.0 });
  }

  public isPointObscuredBySmoke(a: THREE.Vector3, b: THREE.Vector3): boolean {
    if (this.smokeClouds.length === 0) return false;
    const ab = new THREE.Vector3().subVectors(b, a);
    const lenSq = ab.lengthSq();
    if (lenSq < 1e-4) return false;
    for (const sc of this.smokeClouds) {
      const t = Math.max(0, Math.min(1, new THREE.Vector3().subVectors(sc.pos, a).dot(ab) / lenSq));
      const closest = a.clone().addScaledVector(ab, t);
      if (closest.distanceTo(sc.pos) < sc.radius) return true;
    }
    return false;
  }

  public update(
    dt: number,
    collision: CollisionWorld,
    effects: EffectsManager,
    audio: AudioManager,
    listenerPos: THREE.Vector3,
    onDetonate: (pos: THREE.Vector3, fromPlayer: boolean, kind: 'frag' | 'stun') => void
  ): void {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      g.vel.y -= GRAVITY * 0.72 * dt;
      const nextPos = g.pos.clone().addScaledVector(g.vel, dt);

      const gy = getWalkableGroundHeight(nextPos.x, nextPos.z) + 0.14;
      if (nextPos.y < gy) {
        nextPos.y = gy;
        g.vel.y = Math.abs(g.vel.y) * 0.42;
        g.vel.x *= 0.68;
        g.vel.z *= 0.68;
      }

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
        if (g.kind === 'smoke') {
          this.spawnSmokeCloud(g.pos);
          audio.playSmokeHiss?.(g.pos.distanceTo(listenerPos), g.pos);
        } else if (g.kind === 'stun') {
          effects.spawnSmokePuff(g.pos);
          audio.playExplosion(g.pos.distanceTo(listenerPos) * 1.4, g.pos);
          onDetonate(g.pos, g.fromPlayer, 'stun');
        } else {
          effects.spawnExplosion(g.pos);
          audio.playExplosion(g.pos.distanceTo(listenerPos), g.pos);
          onDetonate(g.pos, g.fromPlayer, 'frag');
        }
        this.grenades.splice(i, 1);
      }
    }

    // Update active smoke clouds
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      const sc = this.smokeClouds[i];
      sc.life -= dt;
      if (sc.life <= 0) {
        this.group.remove(sc.group);
        this.smokeClouds.splice(i, 1);
        continue;
      }
      const expand = Math.min(1, (sc.maxLife - sc.life) / 1.4);
      sc.group.scale.setScalar(0.35 + expand * 0.85);
      sc.group.rotation.y += dt * 0.12;
      const fade = Math.min(1, sc.life / 2.5);
      sc.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = 0.72 * fade;
        }
      });
    }
  }

  public clear(): void {
    this.grenades.forEach((g) => this.group.remove(g.mesh));
    this.smokeClouds.forEach((s) => this.group.remove(s.group));
    this.grenades.length = 0;
    this.smokeClouds.length = 0;
  }
}

export function rayHitCharacter(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  targetPos: THREE.Vector3,
  targetHeight: number,
  radius = 0.52
): { hit: boolean; distance: number; headshot: boolean; limb: boolean; point: THREE.Vector3 } {
  const ox = origin.x - targetPos.x;
  const oz = origin.z - targetPos.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  if (a < 1e-6) return { hit: false, distance: maxDist, headshot: false, limb: false, point: origin.clone() };
  const b = 2 * (ox * dir.x + oz * dir.z);
  const c = ox * ox + oz * oz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return { hit: false, distance: maxDist, headshot: false, limb: false, point: origin.clone() };
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0.25 || t > maxDist) return { hit: false, distance: maxDist, headshot: false, limb: false, point: origin.clone() };

  const hitY = origin.y + dir.y * t;
  if (hitY < targetPos.y + 0.05 || hitY > targetPos.y + targetHeight + 0.16) {
    return { hit: false, distance: maxDist, headshot: false, limb: false, point: origin.clone() };
  }

  const headshot = hitY >= targetPos.y + targetHeight - 0.34;
  const limb = hitY < targetPos.y + targetHeight * 0.44;
  return {
    hit: true,
    distance: t,
    headshot,
    limb,
    point: new THREE.Vector3(origin.x + dir.x * t, hitY, origin.z + dir.z * t),
  };
}

export function applySpread(dir: THREE.Vector3, spread: number): THREE.Vector3 {
  const out = dir.clone();
  out.x += (Math.random() - 0.5) * spread * 2;
  out.y += (Math.random() - 0.5) * spread * 2;
  out.z += (Math.random() - 0.5) * spread * 2;
  return out.normalize();
}

export function getWeaponDamageWithFalloff(
  weaponId: WeaponId,
  dist: number,
  isHeadshot: boolean,
  isLimb = false
): number {
  const def = WEAPONS[weaponId];
  let dmg = def.damage * (isHeadshot ? def.headshotMult : isLimb ? 0.72 : 1.0);
  if (def.category === 'shotgun') {
    dmg *= Math.max(0.28, 1 - dist / def.range);
  } else if (def.category === 'smg' && dist > 45) {
    dmg *= Math.max(0.45, 1 - (dist - 45) / 110);
  } else if (dist > 140) {
    dmg *= Math.max(0.68, 1 - (dist - 140) / 360);
  }
  return dmg;
}
