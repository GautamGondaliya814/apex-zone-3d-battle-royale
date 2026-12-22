import * as THREE from 'three';
import { WORLD_HALF, ZONE_PHASES } from './constants';

export class SafeZoneManager {
  public group = new THREE.Group();
  public currentCenter = new THREE.Vector2(0, 0);
  public currentRadius = 390;
  public nextCenter = new THREE.Vector2(0, 0);
  public nextRadius = ZONE_PHASES[0].radius;
  public startCenter = new THREE.Vector2(0, 0);
  public startRadius = 390;

  public phaseIndex = 0;
  public state: 'waiting' | 'shrinking' = 'waiting';
  public timer = ZONE_PHASES[0].wait;
  public dps = ZONE_PHASES[0].dps;

  private blueWall: THREE.Mesh;

  constructor() {
    const geo = new THREE.CylinderGeometry(1, 1, 320, 56, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x2563eb,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.blueWall = new THREE.Mesh(geo, mat);
    this.blueWall.position.y = 135;
    this.group.add(this.blueWall);
  }

  public reset(): void {
    this.phaseIndex = 0;
    this.state = 'waiting';
    this.currentCenter.set(0, 0);
    this.currentRadius = WORLD_HALF * 1.12;
    this.startCenter.copy(this.currentCenter);
    this.startRadius = this.currentRadius;
    this.dps = ZONE_PHASES[0].dps;
    this.timer = ZONE_PHASES[0].wait;
    this.pickNextCircle();
    this.syncVisual();
  }

  private pickNextCircle(): void {
    const p = ZONE_PHASES[this.phaseIndex];
    this.nextRadius = p.radius;
    const maxShift = Math.max(0, (this.currentRadius - this.nextRadius) * 0.6);
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * maxShift;
    const nx = THREE.MathUtils.clamp(this.currentCenter.x + Math.cos(angle) * dist, -WORLD_HALF * 0.62, WORLD_HALF * 0.62);
    const nz = THREE.MathUtils.clamp(this.currentCenter.y + Math.sin(angle) * dist, -WORLD_HALF * 0.62, WORLD_HALF * 0.62);
    this.nextCenter.set(nx, nz);
  }

  public update(dt: number): void {
    const phase = ZONE_PHASES[this.phaseIndex];
    if (!phase) return;

    this.timer -= dt;
    if (this.state === 'waiting') {
      if (this.timer <= 0) {
        this.state = 'shrinking';
        this.timer = phase.shrink;
        this.startCenter.copy(this.currentCenter);
        this.startRadius = this.currentRadius;
      }
    } else {
      const progress = THREE.MathUtils.clamp(1 - this.timer / Math.max(0.1, phase.shrink), 0, 1);
      this.currentCenter.lerpVectors(this.startCenter, this.nextCenter, progress);
      this.currentRadius = THREE.MathUtils.lerp(this.startRadius, this.nextRadius, progress);
      if (this.timer <= 0) {
        this.currentCenter.copy(this.nextCenter);
        this.currentRadius = this.nextRadius;
        if (this.phaseIndex < ZONE_PHASES.length - 1) {
          this.phaseIndex++;
          this.state = 'waiting';
          this.timer = ZONE_PHASES[this.phaseIndex].wait;
          this.dps = ZONE_PHASES[this.phaseIndex].dps;
          this.pickNextCircle();
        } else {
          this.timer = 0;
        }
      }
    }

    this.syncVisual();
  }

  private syncVisual(): void {
    const r = Math.max(0.5, this.currentRadius);
    this.blueWall.position.set(this.currentCenter.x, 135, this.currentCenter.y);
    this.blueWall.scale.set(r, 1, r);
  }

  public isOutside(x: number, z: number): boolean {
    return Math.hypot(x - this.currentCenter.x, z - this.currentCenter.y) > this.currentRadius;
  }

  public distanceToNextCenter(x: number, z: number): number {
    return Math.hypot(x - this.nextCenter.x, z - this.nextCenter.y);
  }
}
