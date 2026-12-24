import * as THREE from 'three';
import { CameraPerspective, Stance } from './types';
import { CollisionWorld } from './collision';
import { getTerrainHeight } from './terrain';

export interface CameraTargetState {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  stance: Stance;
  perspective: CameraPerspective;
  isAiming: boolean;
  adsFov: number;
  isDropping: boolean;
  hasParachute: boolean;
  inVehicle: boolean;
  vehicleSpeedRatio: number;
  shake: number;
  moveSpeed?: number;
  isSprinting?: boolean;
  landingImpact?: number;
}

export class CameraController {
  public currentPos = new THREE.Vector3(0, 20, 25);
  public lookDir = new THREE.Vector3(0, 0, -1);
  private currentFov = 68;
  private menuAngle = 0;
  private menuUserYaw = 0;
  private menuAutoDrift = true;
  private bobPhase = 0;

  public rotateMenuBy(deltaRad: number): void {
    this.menuUserYaw += deltaRad;
    this.menuAutoDrift = false;
  }
  private smoothBobY = 0;
  private smoothBobX = 0;
  private smoothEyeHeight = 1.62;
  private swayTime = 0;
  public shoulderSide: 1 | -1 = 1; // +1 right shoulder, -1 left shoulder (toggle with X!)
  private smoothShoulder = 1;

  public toggleShoulder(): void {
    this.shoulderSide = this.shoulderSide === 1 ? -1 : 1;
  }

  constructor(public camera: THREE.PerspectiveCamera, private collision: CollisionWorld) {
    // Start safely above Ironworks City street so frame 0 is never underground
    this.camera.position.set(-19, 7.0, -14.5);
    this.currentPos.copy(this.camera.position);
  }

  public updateMenuOrbit(dt: number, focus: THREE.Vector3): void {
    if (this.menuAutoDrift) this.menuAngle += dt * 0.14;
    const totalAngle = this.menuUserYaw + Math.sin(this.menuAngle) * 0.25;
    const dist = 3.75;
    const cx = focus.x + Math.sin(totalAngle) * dist + 0.65;
    const cz = focus.z - Math.cos(totalAngle) * dist;
    const cy = Math.max(focus.y + 1.38, getTerrainHeight(cx, cz) + 0.95);
    this.camera.position.lerp(new THREE.Vector3(cx, cy, cz), Math.min(1, dt * 7));
    this.camera.lookAt(focus.x + 0.65, focus.y + 1.02, focus.z);
    if (Math.abs(this.camera.fov - 42) > 0.1) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 42, dt * 4);
      this.camera.updateProjectionMatrix();
    }
  }

  public updateCharacterPreview(dt: number, focus: THREE.Vector3): void {
    const totalAngle = this.menuUserYaw;
    const dist = 3.35;
    const cx = focus.x + Math.sin(totalAngle) * dist - 0.55;
    const cz = focus.z - Math.cos(totalAngle) * dist;
    const cy = Math.max(focus.y + 1.3, getTerrainHeight(cx, cz) + 0.9);
    this.camera.position.lerp(new THREE.Vector3(cx, cy, cz), Math.min(1, dt * 8));
    this.camera.lookAt(focus.x - 0.55, focus.y + 1.0, focus.z);
    if (Math.abs(this.camera.fov - 40) > 0.1) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 40, dt * 4);
      this.camera.updateProjectionMatrix();
    }
  }

  public update(dt: number, target: CameraTargetState): void {
    this.swayTime += dt;
    const targetEyeHeight =
      target.stance === 'prone' ? 0.52 : target.stance === 'crouch' ? 1.1 : 1.6;
    this.smoothEyeHeight = THREE.MathUtils.lerp(this.smoothEyeHeight, targetEyeHeight, Math.min(1, dt * 10));

    // Realistic locomotion head-bob & subtle breathing sway
    const spd = target.moveSpeed ?? 0;
    const isMoving = spd > 0.4 && !target.inVehicle && !target.isDropping;
    if (isMoving) {
      this.bobPhase += dt * (target.isSprinting ? 11.5 : 7.8);
    }
    const bobAmp = isMoving ? (target.isAiming ? 0.012 : target.isSprinting ? 0.068 : 0.036) : 0;
    const breatheY = !target.inVehicle && !target.isDropping ? Math.sin(this.swayTime * 1.9) * (target.isAiming ? 0.004 : 0.012) : 0;
    const landDip = (target.landingImpact ?? 0) * 0.22;

    this.smoothBobY = THREE.MathUtils.lerp(this.smoothBobY, Math.sin(this.bobPhase * 2) * bobAmp + breatheY - landDip, Math.min(1, dt * 12));
    this.smoothBobX = THREE.MathUtils.lerp(this.smoothBobX, Math.cos(this.bobPhase) * bobAmp * 0.55, Math.min(1, dt * 10));

    const pivot = new THREE.Vector3(
      target.position.x,
      target.position.y + this.smoothEyeHeight + this.smoothBobY,
      target.position.z
    );

    // Compute look direction from yaw & pitch
    const cosP = Math.cos(target.pitch);
    const forward = new THREE.Vector3(
      -Math.sin(target.yaw) * cosP,
      Math.sin(target.pitch),
      -Math.cos(target.yaw) * cosP
    ).normalize();
    const right = new THREE.Vector3(Math.cos(target.yaw), 0, -Math.sin(target.yaw));
    pivot.addScaledVector(right, this.smoothBobX);
    this.lookDir.copy(forward);

    // Target FOV (subtle sprint FOV boost for athletic feel!)
    let desiredFov = target.inVehicle
      ? 70 + Math.abs(target.vehicleSpeedRatio) * 14
      : target.isDropping
      ? 78
      : target.isSprinting
      ? 72
      : 64;
    if (target.isAiming && !target.inVehicle && !target.isDropping) {
      desiredFov = target.adsFov;
    }
    this.currentFov = THREE.MathUtils.lerp(this.currentFov, desiredFov, Math.min(1, dt * 12));
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();

    let desiredPos: THREE.Vector3;

    if (target.perspective === 'fpp' && !target.inVehicle && !target.isDropping) {
      desiredPos = pivot.clone().addScaledVector(forward, 0.14);
    } else if (target.inVehicle) {
      const dist = 7.6 + Math.abs(target.vehicleSpeedRatio) * 1.6;
      desiredPos = pivot
        .clone()
        .add(new THREE.Vector3(0, 1.85, 0))
        .addScaledVector(forward, -dist);
    } else if (target.isDropping) {
      const dist = target.hasParachute ? 9.5 : 6.8;
      desiredPos = pivot
        .clone()
        .add(new THREE.Vector3(0, 2.2, 0))
        .addScaledVector(forward, -dist);
    } else if (target.isAiming && target.adsFov <= 30) {
      // Sniper scope snaps into clean optic perspective
      desiredPos = pivot.clone().addScaledVector(forward, 0.35);
    } else {
      // Cinematic PUBG-style over-the-shoulder tactical camera with smooth shoulder swap (X key!)
      this.smoothShoulder = THREE.MathUtils.lerp(this.smoothShoulder, this.shoulderSide, Math.min(1, dt * 11));
      const stanceBackScale = target.stance === 'prone' ? 0.72 : target.stance === 'crouch' ? 0.88 : 1.0;
      const backDist = (target.isAiming ? 1.95 : target.isSprinting ? 3.9 : 3.65) * stanceBackScale;
      const shoulderMag = (target.isAiming ? 0.56 : 0.72) * (target.stance === 'prone' ? 0.52 : 1.0);
      const shoulderOffset = shoulderMag * this.smoothShoulder;
      const heightBoost = target.stance === 'prone' ? 0.22 : target.isAiming ? 0.15 : 0.32;
      desiredPos = pivot
        .clone()
        .addScaledVector(right, shoulderOffset)
        .add(new THREE.Vector3(0, heightBoost, 0))
        .addScaledVector(forward, -backDist);
    }

    // Spring-arm wall, building & terrain collision check (zero clipping inside walls/ceilings!)
    if (desiredPos.distanceTo(pivot) > 0.6) {
      const armDir = new THREE.Vector3().subVectors(desiredPos, pivot);
      const armDist = armDir.length();
      armDir.divideScalar(armDist);
      const hit = this.collision.raycastWorld(pivot, armDir, armDist, true);
      if (hit.hit && hit.distance < armDist) {
        desiredPos.copy(pivot).addScaledVector(armDir, Math.max(0.42, hit.distance - 0.36));
      }
      const gh = getTerrainHeight(desiredPos.x, desiredPos.z);
      if (desiredPos.y < gh + 0.45) {
        desiredPos.y = gh + 0.45;
      }
    }

    // Camera shake
    if (target.shake > 0.001) {
      desiredPos.x += (Math.random() - 0.5) * target.shake * 0.25;
      desiredPos.y += (Math.random() - 0.5) * target.shake * 0.25;
    }

    const lerpRate = target.perspective === 'fpp' || (target.isAiming && target.adsFov <= 30) ? 1 : Math.min(1, dt * 16);
    this.currentPos.lerp(desiredPos, lerpRate);
    this.camera.position.copy(this.currentPos);

    // Look point far along forward ray for crisp crosshair alignment
    const lookTarget = pivot.clone().addScaledVector(forward, 65);
    this.camera.lookAt(lookTarget);
  }
}
