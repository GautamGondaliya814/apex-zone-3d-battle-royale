import * as THREE from 'three';
import {
  CHARACTER_PRESETS,
  DROP_ALTITUDE,
  GRAVITY,
  PLAYER_RADIUS,
  WATER_LEVEL,
  WEAPONS,
  WORLD_HALF,
} from './constants';
import { CameraPerspective, CharacterPreset, Stance, WeaponId } from './types';
import { CharacterRig } from './characterMesh';
import { CollisionWorld } from './collision';
import { getRiverCenterX, getRiverHalfWidth, getRoadFactor, getTerrainHeight, getWalkableGroundHeight, isBridgeDeckAt, isInWater } from './terrain';
import { POIS } from './constants';
import { SurfaceType } from './audio';
import { InputManager } from './input';
import { InventoryManager } from './inventory';
import { AudioManager } from './audio';
import { Vehicle } from './vehicles';
import { computeExplosionKnockback, expDampFactor, getWeaponMobilityMult } from './physics';

export class PlayerController {
  public position = new THREE.Vector3(0, 10, 0);
  public velocity = new THREE.Vector3();
  public yaw = 0;
  public pitch = 0;
  public stance: Stance = 'stand';
  public perspective: CameraPerspective = 'tpp';
  public health = 100;
  public maxHealth = 100;
  public stamina = 100;
  public boost = 0; // 0..100 energy drink / painkiller boost
  public alive = true;
  public isGrounded = false;
  public isSprinting = false;
  public isAiming = false;
  public isDropping = false;
  public hasParachute = false;
  public currentVehicle: Vehicle | null = null;
  public distanceTraveled = 0;

  // Shooting / reload state
  public fireCooldown = 0;
  public reloadTimer = 0;
  public reloadDuration = 0;
  public recoilKick = 0;
  public screenShake = 0;
  public damageFlash = 0;
  public hitFlinch = 0;
  public landingImpact = 0;
  public grenadeThrowTimer = 0;
  public vaultTimer = 0;
  public turnRate = 0;
  public healTimer = 0;
  public healKind: 'medkit' | 'firstaid' | 'bandage' | 'energydrink' | 'painkiller' | 'syringe' | null = null;
  public hitMarkerTimer = 0;
  public hitMarkerHeadshot = false;
  public burstRemaining = 0;
  public burstTimer = 0;
  private wasGrounded = false;
  private prevYaw = 0;

  public rig: CharacterRig;
  public inventory = new InventoryManager();
  private preset: CharacterPreset;
  private stepTimer = 0;
  private prevPos = new THREE.Vector3();

  constructor(presetId: string) {
    this.preset = CHARACTER_PRESETS.find((c) => c.id === presetId) ?? CHARACTER_PRESETS[0];
    this.rig = new CharacterRig(this.preset);
  }

  public setCharacter(presetId: string, sceneParent: THREE.Object3D): void {
    const preset = CHARACTER_PRESETS.find((c) => c.id === presetId) ?? CHARACTER_PRESETS[0];
    if (preset.id === this.preset.id) return;
    this.preset = preset;
    const oldPos = this.rig.root.position.clone();
    const oldRot = this.rig.root.rotation.clone();
    const oldWep = this.rig.currentWeaponId;
    sceneParent.remove(this.rig.root);
    this.rig = new CharacterRig(preset);
    this.rig.setWeapon(oldWep);
    this.rig.root.position.copy(oldPos);
    this.rig.root.rotation.copy(oldRot);
    sceneParent.add(this.rig.root);
  }

  public spawnForDrop(x: number, z: number): void {
    this.alive = true;
    this.health = 100;
    this.stamina = 100;
    this.boost = 0;
    this.stance = 'stand';
    this.isDropping = true;
    this.hasParachute = false;
    this.currentVehicle = null;
    this.velocity.set(0, -14, 0);
    this.position.set(x, DROP_ALTITUDE, z);
    this.prevPos.copy(this.position);
    this.yaw = Math.atan2(x, z);
    this.pitch = -0.35;
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.burstRemaining = 0;
    this.recoilKick = 0;
    this.screenShake = 0;
    this.damageFlash = 0;
    this.healTimer = 0;
    this.healKind = null;
    this.distanceTraveled = 0;
    this.inventory.reset();
    this.rig.setWeapon(this.inventory.getActiveWeaponId());
    this.rig.bodyPivot.rotation.x = 0;
    this.rig.bodyPivot.position.y = 0;
    this.rig.root.visible = true;
    this.rig.root.position.copy(this.position);
  }

  public getCurrentWeaponId(): WeaponId {
    return this.inventory.getActiveWeaponId();
  }

  public startReload(audio: AudioManager): void {
    if (this.reloadTimer > 0 || this.isDropping || this.currentVehicle) return;
    if (!this.inventory.canReloadActive()) return;
    const active = this.inventory.getActiveWeapon();
    const reloadSec = active ? this.inventory.getEffectiveReloadTime(active) : WEAPONS[this.getCurrentWeaponId()].reloadTime;
    this.reloadDuration = reloadSec;
    this.reloadTimer = reloadSec;
    this.healTimer = 0;
    this.healKind = null;
    audio.playReload();
  }

  public startHeal(
    kind: 'medkit' | 'firstaid' | 'bandage' | 'energydrink' | 'painkiller' | 'syringe',
    audio: AudioManager
  ): boolean {
    if (this.isDropping || this.currentVehicle || this.healTimer > 0) return false;
    const inv = this.inventory.state;
    if (kind === 'medkit' && (inv.medkits <= 0 || this.health >= 100)) return false;
    if (kind === 'firstaid' && (inv.firstAids <= 0 || this.health >= 75)) return false;
    if (kind === 'bandage' && (inv.bandages <= 0 || this.health >= 75)) return false;
    if (kind === 'energydrink' && inv.energyDrinks <= 0) return false;
    if (kind === 'painkiller' && inv.painkillers <= 0) return false;
    if (kind === 'syringe' && (inv.syringes ?? 0) <= 0) return false;
    this.healKind = kind;
    this.healTimer =
      kind === 'syringe' ? 4.0 : kind === 'medkit' ? 3.5 : kind === 'firstaid' ? 2.4 : kind === 'painkiller' ? 2.2 : kind === 'energydrink' ? 1.5 : 1.6;
    audio.playUI();
    return true;
  }

  public startBestBoost(audio: AudioManager): boolean {
    const inv = this.inventory.state;
    if ((inv.syringes ?? 0) > 0 && this.boost < 85) return this.startHeal('syringe', audio);
    if (inv.painkillers > 0) return this.startHeal('painkiller', audio);
    if (inv.energyDrinks > 0) return this.startHeal('energydrink', audio);
    return false;
  }

  public takeDamage(rawDamage: number, isHeadshot: boolean, audio: AudioManager): number {
    if (!this.alive) return 0;
    const dmg = this.inventory.absorbDamage(rawDamage, isHeadshot);
    this.health = Math.max(0, this.health - dmg);
    this.damageFlash = Math.min(1, this.damageFlash + 0.65);
    this.hitFlinch = 1.0;
    this.screenShake = Math.min(1.1, this.screenShake + 0.45);
    this.rig.playAction('hit_reaction');
    audio.playHurt();
    if (this.health <= 0) {
      this.alive = false;
    }
    return dmg;
  }

  public applyExplosionKnockback(ox: number, oy: number, oz: number, radius = 12, maxForce = 14): number {
    if (!this.alive || this.currentVehicle) return 0;
    const imp = computeExplosionKnockback(ox, oy, oz, this.position.x, this.position.y + 0.9, this.position.z, radius, maxForce);
    if (imp.strength <= 0) return 0;
    this.velocity.x += imp.vx;
    this.velocity.y = Math.max(this.velocity.y, imp.vy);
    this.velocity.z += imp.vz;
    this.isGrounded = false;
    this.screenShake = Math.min(1.2, this.screenShake + imp.strength * 0.75);
    return imp.strength;
  }

  public update(
    dt: number,
    input: InputManager,
    collision: CollisionWorld,
    audio: AudioManager,
    onLanded?: () => void,
    dropWind?: { x: number; z: number }
  ): void {
    // Decay FX timers
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.recoilKick = Math.max(0, this.recoilKick - dt * 5.2);
    this.screenShake = Math.max(0, this.screenShake - dt * 4.5);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
    this.hitFlinch = Math.max(0, this.hitFlinch - dt * 4.8);
    this.landingImpact = Math.max(0, this.landingImpact - dt * 4.2);
    this.grenadeThrowTimer = Math.max(0, this.grenadeThrowTimer - dt);
    this.vaultTimer = Math.max(0, this.vaultTimer - dt);
    this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);

    // 4-Stage Boost System (NONE=0, LOW=1..25, MED=26..60, FULL=61..100)
    if (this.boost > 0 && this.alive && !this.isDropping) {
      this.boost = Math.max(0, this.boost - dt * 1.4);
      if (this.health < 100) {
        const regen = this.boost > 60 ? 4.0 : this.boost > 25 ? 2.2 : 1.0;
        this.health = Math.min(100, this.health + dt * regen);
      }
    }

    // Track turning velocity for subtle neck/head look-ahead (FPS-independent exp damping)
    const yawDiff = this.yaw - this.prevYaw;
    this.turnRate = THREE.MathUtils.lerp(this.turnRate, yawDiff / Math.max(0.001, dt), expDampFactor(10, dt));
    this.prevYaw = this.yaw;

    if (!this.alive) {
      this.rig.update(dt, {
        moveSpeed: 0, maxSpeed: 6, stance: 'stand', isGrounded: true,
        isAiming: false, isDropping: false, hasParachute: false, inVehicle: false,
        reloadProgress: 0, recoilKick: 0, dead: true, aimPitch: 0,
      });
      return;
    }

    // Mouse look
    const { dx, dy } = input.consumeMouseDelta();
    const aimSens = this.isAiming && WEAPONS[this.getCurrentWeaponId()].adsFov <= 30 ? 0.42 : 1.0;
    this.yaw -= dx * aimSens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * aimSens, -1.25, 1.15);

    // Camera mode toggle (V)
    if (input.consumePress('KeyV')) {
      this.perspective = this.perspective === 'tpp' ? 'fpp' : 'tpp';
      audio.playUI();
    }

    // Weapon slots (1, 2, 3, wheel)
    if (!this.isDropping && !this.currentVehicle) {
      if (input.consumePress('Digit1') && this.inventory.switchSlot(0)) {
        this.onWeaponSwitched(audio);
      } else if (input.consumePress('Digit2') && this.inventory.switchSlot(1)) {
        this.onWeaponSwitched(audio);
      } else if (input.consumePress('Digit3') && this.inventory.switchSlot(2)) {
        this.onWeaponSwitched(audio);
      }
      const wheel = input.consumeWheel();
      if (wheel !== 0 && this.inventory.cycleSlot(wheel)) {
        this.onWeaponSwitched(audio);
      }
      if (input.consumePress('KeyR')) {
        this.startReload(audio);
      }
      if (input.consumePress('Digit4')) {
        this.startHeal('medkit', audio);
      }
      if (input.consumePress('Digit5')) {
        this.startHeal('bandage', audio);
      }
      if (input.consumePress('Digit6')) {
        this.startHeal('firstaid', audio);
      }
      if (input.consumePress('Digit7')) {
        this.startHeal('bandage', audio);
      }
      if (input.consumePress('Digit8')) {
        this.startHeal('firstaid', audio);
      }
      if (input.consumePress('Digit9')) {
        this.startHeal('medkit', audio);
      }
      if (input.consumePress('Digit0')) {
        this.startBestBoost(audio);
      }
    }

    // Reload progress
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.inventory.reloadActive();
        this.reloadTimer = 0;
      }
    }

    // Healing / Boost item progress
    if (this.healTimer > 0 && this.healKind) {
      this.healTimer -= dt;
      if (this.healTimer <= 0) {
        const inv = this.inventory.state;
        if (this.healKind === 'medkit' && inv.medkits > 0) {
          inv.medkits--;
          this.health = 100;
        } else if (this.healKind === 'firstaid' && inv.firstAids > 0) {
          inv.firstAids--;
          this.health = Math.min(100, Math.max(this.health, 75));
        } else if (this.healKind === 'bandage' && inv.bandages > 0) {
          inv.bandages--;
          this.health = Math.min(75, this.health + 25);
        } else if (this.healKind === 'energydrink' && inv.energyDrinks > 0) {
          inv.energyDrinks--;
          this.boost = Math.min(100, this.boost + 40);
        } else if (this.healKind === 'painkiller' && inv.painkillers > 0) {
          inv.painkillers--;
          this.boost = Math.min(100, this.boost + 60);
        } else if (this.healKind === 'syringe' && (inv.syringes ?? 0) > 0) {
          inv.syringes = Math.max(0, (inv.syringes ?? 0) - 1);
          this.boost = 100;
        }
        audio.playHeal();
        this.healKind = null;
      }
    }

    // Vehicle riding mode
    if (this.currentVehicle) {
      this.position.copy(this.currentVehicle.position);
      this.rig.root.position.copy(this.position);
      this.rig.root.rotation.y = this.currentVehicle.yaw;
      this.rig.root.visible = this.currentVehicle.type === 'motorcycle';
      this.isAiming = false;
      this.rig.update(dt, {
        moveSpeed: Math.abs(this.currentVehicle.speed),
        maxSpeed: this.currentVehicle.spec.maxSpeed,
        stance: 'stand',
        isGrounded: true,
        isAiming: false,
        isDropping: false,
        hasParachute: false,
        inVehicle: true,
        reloadProgress: 0,
        recoilKick: 0,
        dead: false,
        aimPitch: 0,
      });
      return;
    }

    this.rig.root.visible = this.perspective === 'tpp' || this.isDropping;

    // Input direction (PC WASD/Arrows + Mobile Virtual Joystick + Auto-Run)
    let moveFwd = input.virtualMoveY + (input.autoRunActive ? 1 : 0);
    let moveRight = input.virtualMoveX;
    if (input.isDown('KeyW') || input.isDown('ArrowUp')) moveFwd += 1;
    if (input.isDown('KeyS') || input.isDown('ArrowDown')) moveFwd -= 1;
    if (input.isDown('KeyD') || input.isDown('ArrowRight')) moveRight += 1;
    if (input.isDown('KeyA') || input.isDown('ArrowLeft')) moveRight -= 1;

    const inputLen = Math.hypot(moveFwd, moveRight);
    if (inputLen > 1) {
      moveFwd /= inputLen;
      moveRight /= inputLen;
    }

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    // SKYDIVE / PARACHUTE PHASE (with wind drift, auto-deploy, rooftop collision & landing damage!)
    if (this.isDropping) {
      const groundY = getWalkableGroundHeight(this.position.x, this.position.z);
      const alt = this.position.y - groundY;

      if (!this.hasParachute && (alt < 42 || input.consumePress('Space') || input.consumePress('KeyF'))) {
        this.hasParachute = true;
        audio.playPickup();
      }

      const horizSpeed = this.hasParachute ? 16 : 24;
      const targetFall = this.hasParachute ? -7.2 : -29;
      const wx = this.hasParachute && dropWind ? dropWind.x : 0;
      const wz = this.hasParachute && dropWind ? dropWind.z : 0;

      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, (fwdX * moveFwd + rightX * moveRight) * horizSpeed + wx, dt * 3.5);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, (fwdZ * moveFwd + rightZ * moveRight) * horizSpeed + wz, dt * 3.5);
      this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, targetFall, dt * 4.0);

      this.position.addScaledVector(this.velocity, dt);
      this.position.x = THREE.MathUtils.clamp(this.position.x, -WORLD_HALF + 20, WORLD_HALF - 20);
      this.position.z = THREE.MathUtils.clamp(this.position.z, -WORLD_HALF + 20, WORLD_HALF - 20);

      // Check solid roof/terrain touchdown so players can land on rooftops cleanly!
      const colTouch = collision.resolveCharacter(this.position, 0.45, 1.75, groundY, 0.7);
      if (this.position.y <= colTouch.groundY + 0.15) {
        const impactVy = Math.abs(this.velocity.y);
        if (impactVy > 18) {
          this.takeDamage(Math.min(45, (impactVy - 16) * 2.8), false, audio);
        }
        this.position.y = colTouch.groundY;
        this.velocity.set(0, 0, 0);
        this.isDropping = false;
        this.hasParachute = false;
        this.isGrounded = true;
        this.landingImpact = 1.0;
        this.pitch = 0;
        audio.playFootstep(true);
        onLanded?.();
      }

      this.rig.root.position.copy(this.position);
      this.rig.root.rotation.y = this.yaw;
      this.rig.update(dt, {
        moveSpeed: Math.hypot(this.velocity.x, this.velocity.z),
        maxSpeed: 20,
        stance: 'stand',
        isGrounded: false,
        isAiming: false,
        isDropping: true,
        hasParachute: this.hasParachute,
        inVehicle: false,
        reloadProgress: 0,
        recoilKick: 0,
        dead: false,
        aimPitch: this.pitch,
      });
      return;
    }

    // Stance toggles
    if (input.consumePress('KeyC')) {
      this.stance = this.stance === 'crouch' ? 'stand' : 'crouch';
    }
    if (input.consumePress('KeyZ')) {
      this.stance = this.stance === 'prone' ? 'stand' : 'prone';
    }

    // Aiming (Right Mouse)
    this.isAiming = input.mouseDownRight && this.reloadTimer <= 0;

    // Sprint
    const wantSprint = (input.isDown('ShiftLeft') || input.isDown('ShiftRight')) && moveFwd > 0.2 && !this.isAiming;
    if (wantSprint && this.stamina > 5) {
      if (this.stance !== 'stand') this.stance = 'stand';
      this.isSprinting = true;
      this.stamina = Math.max(0, this.stamina - dt * 16);
    } else {
      this.isSprinting = false;
      this.stamina = Math.min(100, this.stamina + dt * 13);
    }

    const inWater = isInWater(this.position.x, this.position.z, this.position.y);
    let targetSpeed = 6.2;
    if (this.stance === 'crouch') targetSpeed = 3.8;
    else if (this.stance === 'prone') targetSpeed = 2.0;
    else if (this.isSprinting) targetSpeed = 9.8 * (this.boost > 50 ? 1.12 : 1.0);
    if (this.isAiming) targetSpeed *= 0.65;
    if (inWater) targetSpeed *= 0.62;
    if (this.healTimer > 0) targetSpeed *= 0.45;
    targetSpeed *= getWeaponMobilityMult(this.getCurrentWeaponId(), this.inventory.isUnarmed());
    if (this.landingImpact > 0.1) targetSpeed *= 1 - this.landingImpact * 0.32;

    const desiredVX = (fwdX * moveFwd + rightX * moveRight) * targetSpeed;
    const desiredVZ = (fwdZ * moveFwd + rightZ * moveRight) * targetSpeed;
    const isStopping = moveFwd === 0 && moveRight === 0;
    const accel = this.isGrounded ? (isStopping ? 16 : 13.5) : 3.8;
    const blend = expDampFactor(accel, dt);
    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, desiredVX, blend);
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, desiredVZ, blend);

    // Jump / Vault over low cover
    if (input.consumePress('Space') && this.isGrounded) {
      if (this.stance !== 'stand') {
        this.stance = 'stand';
      } else {
        const probe = this.position.clone().add(new THREE.Vector3(-Math.sin(this.yaw) * 0.9, 0.35, -Math.cos(this.yaw) * 0.9));
        const obs = collision.queryAABBs(probe.x, probe.z, 0.55);
        const lowCover = obs.some((b) => b.maxY > this.position.y + 0.4 && b.maxY <= this.position.y + 1.9);
        if (lowCover) {
          this.vaultTimer = 0.48;
          this.velocity.y = 9.4;
          this.rig.playBaseAction('vault');
        } else {
          this.velocity.y = 8.4;
        }
        this.isGrounded = false;
      }
    }

    // Gravity
    this.velocity.y -= GRAVITY * dt;
    this.position.addScaledVector(this.velocity, dt);

    // Clamp inside island bounds
    this.position.x = THREE.MathUtils.clamp(this.position.x, -WORLD_HALF + 6, WORLD_HALF - 6);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -WORLD_HALF + 6, WORLD_HALF - 6);

    // Terrain + collision resolution
    const baseGround = Math.max(WATER_LEVEL - 0.65, getWalkableGroundHeight(this.position.x, this.position.z));
    const charHeight = this.stance === 'prone' ? 0.6 : this.stance === 'crouch' ? 1.25 : 1.82;
    const col = collision.resolveCharacter(this.position, PLAYER_RADIUS, charHeight, baseGround, 0.72);

    if (this.position.y <= col.groundY) {
      if (!this.wasGrounded && this.velocity.y < -6.5) {
        this.landingImpact = Math.min(1, Math.abs(this.velocity.y) / 14);
        this.rig.playBaseAction('land');
        audio.playFootstep(true, inWater);
      }
      this.position.y = col.groundY;
      this.velocity.y = 0;
      this.isGrounded = true;
    } else if (this.position.y - col.groundY < 0.2 && this.velocity.y <= 0) {
      this.position.y = col.groundY;
      this.velocity.y = 0;
      this.isGrounded = true;
    } else {
      this.isGrounded = false;
    }
    this.wasGrounded = this.isGrounded;

    // Track distance & footstep audio
    const moved = Math.hypot(this.position.x - this.prevPos.x, this.position.z - this.prevPos.z);
    if (moved < 3) this.distanceTraveled += moved;
    this.prevPos.copy(this.position);

    const horizSpeedNow = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.isGrounded && horizSpeedNow > 0.7) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        let surf: SurfaceType = 'grass';
        if (inWater) surf = 'water';
        else if (isBridgeDeckAt(this.position.x, this.position.z)) surf = 'metal';
        else if (getRoadFactor(this.position.x, this.position.z) > 0.35) surf = 'concrete';
        else if (Math.abs(this.position.x - getRiverCenterX(this.position.z)) < getRiverHalfWidth(this.position.z) + 7) surf = 'sand';
        else if (this.position.y > getTerrainHeight(this.position.x, this.position.z) + 0.25) surf = 'wood';
        else {
          for (let i = 0; i < POIS.length; i++) {
            const p = POIS[i];
            if (Math.hypot(this.position.x - p.x, this.position.z - p.z) < p.radius * 0.72) {
              surf = p.type === 'city' || p.type === 'military' || p.type === 'hospital' ? 'concrete' : p.type === 'warehouse' ? 'metal' : 'dirt';
              break;
            }
          }
        }
        audio.playFootstep(this.isSprinting, inWater, surf, this.stance === 'crouch');
        this.stepTimer = this.isSprinting ? 0.29 : this.stance === 'prone' ? 0.65 : this.stance === 'crouch' ? 0.54 : 0.42;
      }
    }

    // Update rig transform & animations
    this.rig.setArmorVisibility(this.inventory.state.armor > 0, this.inventory.state.helmet > 0);
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.yaw;

    const reloadProgress =
      this.reloadTimer > 0 && this.reloadDuration > 0 ? 1 - this.reloadTimer / this.reloadDuration : 0;
    // Project horizontal velocity onto player's forward (-sin(yaw), -cos(yaw)) & right (cos(yaw), -sin(yaw)) axes for 360° directional mocap!
    const animFwdX = -Math.sin(this.yaw);
    const animFwdZ = -Math.cos(this.yaw);
    const animRgtX = Math.cos(this.yaw);
    const animRgtZ = -Math.sin(this.yaw);
    const invSpd = horizSpeedNow > 0.1 ? 1 / horizSpeedNow : 0;
    const forwardRatio = (this.velocity.x * animFwdX + this.velocity.z * animFwdZ) * invSpd;
    const strafeRatio = (this.velocity.x * animRgtX + this.velocity.z * animRgtZ) * invSpd;

    this.rig.update(dt, {
      moveSpeed: horizSpeedNow,
      maxSpeed: 9.8,
      stance: this.stance,
      isGrounded: this.isGrounded,
      isAiming: this.isAiming && !this.inventory.isUnarmed(),
      isDropping: false,
      hasParachute: false,
      inVehicle: false,
      reloadProgress,
      recoilKick: this.recoilKick,
      dead: false,
      aimPitch: this.pitch,
      hitFlinch: this.hitFlinch,
      grenadeThrowProgress: this.grenadeThrowTimer > 0 ? 1 - this.grenadeThrowTimer / 0.45 : 0,
      isSprinting: this.isSprinting,
      turnRate: this.turnRate,
      forwardRatio,
      strafeRatio,
      landingImpact: this.landingImpact,
      unarmed: this.inventory.isUnarmed(),
      verticalVel: this.velocity.y,
      isHealing: this.healTimer > 0,
      vaultTimer: this.vaultTimer,
    });
  }

  private onWeaponSwitched(audio: AudioManager): void {
    this.reloadTimer = 0;
    this.healTimer = 0;
    this.healKind = null;
    this.rig.setWeapon(this.getCurrentWeaponId());
    const inst = this.inventory.getActiveWeapon();
    if (inst) this.rig.setWeaponAttachments(inst.attachments);
    this.rig.playAction('switch');
    audio.playUI();
  }
}
