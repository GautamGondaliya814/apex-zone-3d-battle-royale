import * as THREE from 'three';
import { CameraPerspective, Stance } from './types';
import { CollisionWorld } from './collision';
import { getTerrainHeight } from './terrain';
import { expDamp, expDampFactor } from './physics';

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
  baseFov?: number;
  headBobEnabled?: boolean;
  cameraShakeEnabled?: boolean;
}

export class CameraController {
  public currentPos = new THREE.Vector3(0, 20, 25);
  public lookDir = new THREE.Vector3(0, 0, -1);
  public shoulderSide: 1 | -1 = 1; // +1 right shoulder, -1 left shoulder (toggle with X!)

  private currentFov = 66;
  private menuAngle = 0;
  private menuUserYaw = 0;
  private menuAutoDrift = true;
  private bobPhase = 0;
  private smoothBobY = 0;
  private smoothBobX = 0;
  private smoothEyeHeight = 1.6;
  private smoothVehicleBlend = 0; // smooth enter/exit vehicle camera transition [0..1]
  private swayTime = 0;
  private smoothShoulder = 1;

  // Preallocated scratch vectors (zero per-frame GC allocation!)
  private readonly _pivot = new THREE.Vector3();
  private readonly _forward = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _desiredPos = new THREE.Vector3();
  private readonly _armDir = new THREE.Vector3();
  private readonly _lookTarget = new THREE.Vector3();
  private readonly _menuDesired = new THREE.Vector3();

  public rotateMenuBy(deltaRad: number): void {
    this.menuUserYaw += deltaRad;
    this.menuAutoDrift = false;
  }

  public toggleShoulder(): void {
    this.shoulderSide = this.shoulderSide === 1 ? -1 : 1;
  }

  public setPreferredShoulder(side: 'right' | 'left'): void {
    this.shoulderSide = side === 'left' ? -1 : 1;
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
    this._menuDesired.set(cx, cy, cz);
    this.camera.position.lerp(this._menuDesired, expDampFactor(7, dt));
    this.camera.lookAt(focus.x + 0.65, focus.y + 1.02, focus.z);
    if (Math.abs(this.camera.fov - 42) > 0.08) {
      this.camera.fov = expDamp(this.camera.fov, 42, 4.5, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  public updateCharacterPreview(dt: number, focus: THREE.Vector3): void {
    const totalAngle = this.menuUserYaw;
    const dist = 3.35;
    const cx = focus.x + Math.sin(totalAngle) * dist - 0.55;
    const cz = focus.z - Math.cos(totalAngle) * dist;
    const cy = Math.max(focus.y + 1.3, getTerrainHeight(cx, cz) + 0.9);
    this._menuDesired.set(cx, cy, cz);
    this.camera.position.lerp(this._menuDesired, expDampFactor(8, dt));
    this.camera.lookAt(focus.x - 0.55, focus.y + 1.0, focus.z);
    if (Math.abs(this.camera.fov - 40) > 0.08) {
      this.camera.fov = expDamp(this.camera.fov, 40, 4.5, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  public update(dt: number, target: CameraTargetState): void {
    this.swayTime += dt;
    const headBobOn = target.headBobEnabled !== false;
    const shakeOn = target.cameraShakeEnabled !== false;
    const baseFov = Math.max(55, Math.min(95, target.baseFov ?? 66));

    // Smooth stance eye-height transition (FPS-independent exponential damping)
    const targetEyeHeight =
      target.stance === 'prone' ? 0.52 : target.stance === 'crouch' ? 1.1 : 1.6;
    this.smoothEyeHeight = expDamp(this.smoothEyeHeight, targetEyeHeight, 10.5, dt);

    // Smooth vehicle enter/exit blend
    this.smoothVehicleBlend = expDamp(this.smoothVehicleBlend, target.inVehicle ? 1 : 0, 7.5, dt);

    // Realistic locomotion head-bob & subtle breathing sway (respects PC Head Bob setting!)
    const spd = target.moveSpeed ?? 0;
    const isMoving = spd > 0.4 && !target.inVehicle && !target.isDropping;
    if (isMoving && headBobOn) {
      this.bobPhase += dt * (target.isSprinting ? 11.2 : 7.6);
    }
    const bobAmp = headBobOn && isMoving ? (target.isAiming ? 0.01 : target.isSprinting ? 0.056 : 0.03) : 0;
    const breatheY = headBobOn && !target.inVehicle && !target.isDropping
      ? Math.sin(this.swayTime * 1.9) * (target.isAiming ? 0.003 : 0.01)
      : 0;
    const landDip = (target.landingImpact ?? 0) * 0.2;

    this.smoothBobY = expDamp(this.smoothBobY, Math.sin(this.bobPhase * 2) * bobAmp + breatheY - landDip, 12, dt);
    this.smoothBobX = expDamp(this.smoothBobX, Math.cos(this.bobPhase) * bobAmp * 0.52, 10, dt);

    this._pivot.set(
      target.position.x,
      target.position.y + this.smoothEyeHeight + this.smoothBobY,
      target.position.z
    );

    // Compute look direction from yaw & pitch
    const cosP = Math.cos(target.pitch);
    this._forward.set(
      -Math.sin(target.yaw) * cosP,
      Math.sin(target.pitch),
      -Math.cos(target.yaw) * cosP
    ).normalize();
    this._right.set(Math.cos(target.yaw), 0, -Math.sin(target.yaw));
    this._pivot.addScaledVector(this._right, this.smoothBobX);
    this.lookDir.copy(this._forward);

    // Target FOV (respects user baseFov + subtle sprint/vehicle speed boost + crisp ADS zoom!)
    let desiredFov = target.inVehicle
      ? baseFov + 4 + Math.abs(target.vehicleSpeedRatio) * 14
      : target.isDropping
      ? Math.min(96, baseFov + 12)
      : target.isSprinting
      ? Math.min(94, baseFov + 6.5)
      : baseFov;
    if (target.isAiming && !target.inVehicle && !target.isDropping) {
      desiredFov = target.adsFov;
    }
    this.currentFov = expDamp(this.currentFov, desiredFov, target.isAiming ? 15 : 10, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    if (target.perspective === 'fpp' && !target.inVehicle && !target.isDropping) {
      // First-person camera with forward wall anti-clipping probe
      const fppOffset = 0.14;
      const probe = this.collision.raycastWorld(this._pivot, this._forward, 0.42, true);
      const safeOff = probe.hit ? Math.max(0.0, probe.distance - 0.28) : fppOffset;
      this._desiredPos.copy(this._pivot).addScaledVector(this._forward, safeOff);
    } else if (target.inVehicle) {
      const dist = 7.4 + Math.abs(target.vehicleSpeedRatio) * 1.8;
      const height = 1.75 + Math.abs(target.vehicleSpeedRatio) * 0.25;
      this._desiredPos.copy(this._pivot);
      this._desiredPos.y += height;
      this._desiredPos.addScaledVector(this._forward, -dist);
    } else if (target.isDropping) {
      const dist = target.hasParachute ? 9.5 : 6.8;
      this._desiredPos.copy(this._pivot);
      this._desiredPos.y += 2.2;
      this._desiredPos.addScaledVector(this._forward, -dist);
    } else if (target.isAiming && target.adsFov <= 30) {
      // Sniper scope snaps into clean optic perspective with wall guard
      const probe = this.collision.raycastWorld(this._pivot, this._forward, 0.55, true);
      const safeOff = probe.hit ? Math.max(0.05, probe.distance - 0.24) : 0.34;
      this._desiredPos.copy(this._pivot).addScaledVector(this._forward, safeOff);
    } else {
      // Cinematic over-the-shoulder tactical camera with smooth shoulder swap (X key!)
      this.smoothShoulder = expDamp(this.smoothShoulder, this.shoulderSide, 11.5, dt);
      const stanceBackScale = target.stance === 'prone' ? 0.72 : target.stance === 'crouch' ? 0.88 : 1.0;
      const backDist = (target.isAiming ? 1.92 : target.isSprinting ? 3.92 : 3.62) * stanceBackScale;
      const shoulderMag = (target.isAiming ? 0.56 : 0.72) * (target.stance === 'prone' ? 0.52 : 1.0);
      const shoulderOffset = shoulderMag * this.smoothShoulder;
      const heightBoost = target.stance === 'prone' ? 0.22 : target.isAiming ? 0.14 : 0.32;
      this._desiredPos.copy(this._pivot);
      this._desiredPos.addScaledVector(this._right, shoulderOffset);
      this._desiredPos.y += heightBoost;
      this._desiredPos.addScaledVector(this._forward, -backDist);
    }

    // Spring-arm wall, building & terrain collision check (zero clipping inside walls/ceilings/roads!)
    const armLen = this._desiredPos.distanceTo(this._pivot);
    if (armLen > 0.45) {
      this._armDir.subVectors(this._desiredPos, this._pivot).divideScalar(armLen);
      const hit = this.collision.raycastWorld(this._pivot, this._armDir, armLen, true);
      if (hit.hit && hit.distance < armLen) {
        this._desiredPos.copy(this._pivot).addScaledVector(this._armDir, Math.max(0.38, hit.distance - 0.36));
      }
      const gh = getTerrainHeight(this._desiredPos.x, this._desiredPos.z);
      if (this._desiredPos.y < gh + 0.48) {
        this._desiredPos.y = gh + 0.48;
      }
    }

    // Subtle controlled camera shake (respects PC Camera Shake ON/OFF setting!)
    if (shakeOn && target.shake > 0.001) {
      const amp = Math.min(0.22, target.shake * 0.19);
      this._desiredPos.x += (Math.random() - 0.5) * amp;
      this._desiredPos.y += (Math.random() - 0.5) * amp;
    }

    const followLambda = target.perspective === 'fpp' || (target.isAiming && target.adsFov <= 30)
      ? 45
      : this.smoothVehicleBlend > 0.05 && this.smoothVehicleBlend < 0.95
      ? 10 // Extra silky enter/exit vehicle transition
      : 16;
    this.currentPos.lerp(this._desiredPos, expDampFactor(followLambda, dt));
    this.camera.position.copy(this.currentPos);

    // Look point far along forward ray for crisp crosshair alignment
    this._lookTarget.copy(this._pivot).addScaledVector(this._forward, 65);
    this.camera.lookAt(this._lookTarget);
  }
}
