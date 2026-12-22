import * as THREE from 'three';
import {
  BOT_NAMES,
  CHARACTER_PRESETS,
  DIFFICULTY_CONFIG,
  DROP_ALTITUDE,
  POIS,
  WATER_LEVEL,
  WEAPONS,
  WORLD_HALF,
} from './constants';
import { Difficulty, Stance, WeaponId } from './types';
import { CharacterRig } from './characterMesh';
import { CollisionWorld } from './collision';
import { getWalkableGroundHeight } from './terrain';
import { SafeZoneManager } from './safeZone';
import { EffectsManager } from './effects';
import { AudioManager } from './audio';
import { applySpread, getWeaponDamageWithFalloff, rayHitCharacter } from './weapons';

export interface BotEntity {
  id: number;
  name: string;
  position: THREE.Vector3;
  yaw: number;
  health: number;
  armor: number;
  alive: boolean;
  weaponId: WeaponId;
  stance: Stance;
  isDropping: boolean;
  hasParachute: boolean;
  state: 'loot' | 'roam' | 'zone' | 'combat' | 'cover';
  targetPos: THREE.Vector3;
  stateTimer: number;
  fireCooldown: number;
  reactionTimer: number;
  strafeDir: number;
  strafeTimer: number;
  alertPos: THREE.Vector3 | null;
  alertTimer: number;
  rig: CharacterRig | null;
  visibleActive: boolean;
  simAccum: number;
  recoilKick: number;
  hitFlinch: number;
  deathTimer: number;
}

const MAX_ACTIVE_RIGS = 16;

export class BotManager {
  public group = new THREE.Group();
  public bots: BotEntity[] = [];
  private rigPool: CharacterRig[] = [];

  constructor() {
    // Lazily allocate pooled rigs when a match starts (keeps main menu instant & smooth!)
  }

  private ensureRigPool(): void {
    if (this.rigPool.length >= MAX_ACTIVE_RIGS) return;
    while (this.rigPool.length < MAX_ACTIVE_RIGS) {
      const i = this.rigPool.length;
      const preset = CHARACTER_PRESETS[i % CHARACTER_PRESETS.length];
      const rig = new CharacterRig(preset);
      rig.root.visible = false;
      this.group.add(rig.root);
      this.rigPool.push(rig);
    }
  }

  public clear(): void {
    this.bots.forEach((b) => {
      if (b.rig) {
        b.rig.root.visible = false;
        b.rig = null;
      }
    });
    this.bots.length = 0;
  }

  public spawnBots(count: number): void {
    this.clear();
    this.ensureRigPool();
    const wepPool: WeaponId[] = ['m416', 'akm', 'ump45', 's12k', 'kar98k', 'p92'];

    for (let i = 0; i < count; i++) {
      const poi = POIS[Math.floor(Math.random() * POIS.length)];
      const angle = Math.random() * Math.PI * 2;
      const dist = i < count * 0.65 ? Math.random() * 68 : 40 + Math.random() * 240;
      const sx = THREE.MathUtils.clamp(
        (i < count * 0.65 ? poi.x : 0) + Math.cos(angle) * dist,
        -WORLD_HALF + 32,
        WORLD_HALF - 32
      );
      const sz = THREE.MathUtils.clamp(
        (i < count * 0.65 ? poi.z : 0) + Math.sin(angle) * dist,
        -WORLD_HALF + 32,
        WORLD_HALF - 32
      );

      const startHigh = Math.random() < 0.45;
      const gy = Math.max(WATER_LEVEL + 0.5, getWalkableGroundHeight(sx, sz));
      const pos = new THREE.Vector3(sx, startHigh ? DROP_ALTITUDE - Math.random() * 55 : gy, sz);

      const name = `${BOT_NAMES[i % BOT_NAMES.length]}${i >= BOT_NAMES.length ? i : ''}`;
      this.bots.push({
        id: i + 1,
        name,
        position: pos,
        yaw: Math.random() * Math.PI * 2,
        health: 100,
        armor: Math.random() > 0.45 ? 45 : 0,
        alive: true,
        weaponId: wepPool[Math.floor(Math.random() * wepPool.length)],
        stance: 'stand',
        isDropping: startHigh,
        hasParachute: startHigh,
        state: 'roam',
        targetPos: new THREE.Vector3(poi.x + (Math.random() - 0.5) * 45, gy, poi.z + (Math.random() - 0.5) * 45),
        stateTimer: 2 + Math.random() * 5,
        fireCooldown: 0.4 + Math.random() * 0.5,
        reactionTimer: 0,
        strafeDir: Math.random() > 0.5 ? 1 : -1,
        strafeTimer: 1.5 + Math.random() * 2,
        alertPos: null,
        alertTimer: 0,
        rig: null,
        visibleActive: false,
        simAccum: 0,
        recoilKick: 0,
        hitFlinch: 0,
        deathTimer: 0,
      });
    }
  }

  public notifyGunshot(pos: THREE.Vector3, radius = 95): void {
    for (const b of this.bots) {
      if (!b.alive || b.isDropping) continue;
      if (b.position.distanceToSquared(pos) < radius * radius) {
        b.alertPos = pos.clone();
        b.alertTimer = 5.5;
      }
    }
  }

  public getAliveCount(): number {
    let n = 0;
    for (let i = 0; i < this.bots.length; i++) {
      if (this.bots[i].alive) n++;
    }
    return n;
  }

  public damageBot(
    bot: BotEntity,
    rawDamage: number,
    isHeadshot: boolean,
    attackerName: string,
    weaponName: string,
    onKill: (killer: string, victim: string, weapon: string, headshot: boolean) => void
  ): { killed: boolean; dealt: number } {
    if (!bot.alive) return { killed: false, dealt: 0 };
    const armorMult = bot.armor > 0 ? 0.72 : 1.0;
    if (bot.armor > 0) bot.armor = Math.max(0, bot.armor - rawDamage * 0.4);
    const dmg = rawDamage * armorMult;
    bot.health -= dmg;
    bot.alertTimer = 6.0;
    bot.hitFlinch = 1.0;
    if (bot.health <= 0) {
      bot.health = 0;
      bot.alive = false;
      bot.deathTimer = 2.6;
      onKill(attackerName, bot.name, weaponName, isHeadshot);
      return { killed: true, dealt: dmg };
    }
    return { killed: false, dealt: dmg };
  }

  public update(
    dt: number,
    difficulty: Difficulty,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    playerStance: Stance,
    zone: SafeZoneManager,
    collision: CollisionWorld,
    effects: EffectsManager,
    audio: AudioManager,
    onShootPlayer: (rawDmg: number, isHeadshot: boolean, botName: string, weaponName: string) => void,
    onKillFeed: (killer: string, victim: string, weapon: string, headshot: boolean) => void
  ): void {
    const diff = DIFFICULTY_CONFIG[difficulty];
    const aliveBots = this.bots.filter((b) => b.alive);

    // Assign pooled 3D character rigs to closest active bots
    const sorted = aliveBots
      .slice()
      .sort((a, b) => a.position.distanceToSquared(playerPos) - b.position.distanceToSquared(playerPos));

    const wantedSet = new Set<BotEntity>();
    for (let i = 0; i < Math.min(MAX_ACTIVE_RIGS, sorted.length); i++) {
      if (sorted[i].position.distanceToSquared(playerPos) < 210 * 210) {
        wantedSet.add(sorted[i]);
      }
    }

    // Free rigs no longer needed (keep dying bots briefly so death collapse animates!)
    const freeRigs: CharacterRig[] = [];
    for (const rig of this.rigPool) {
      const owner = this.bots.find((b) => b.rig === rig);
      if (!owner || (!owner.alive && owner.deathTimer <= 0) || (owner.alive && !wantedSet.has(owner))) {
        if (owner) owner.rig = null;
        rig.root.visible = false;
        freeRigs.push(rig);
      }
    }
    // Attach rigs to newly close bots
    for (const bot of wantedSet) {
      if (!bot.rig && freeRigs.length > 0) {
        const rig = freeRigs.pop()!;
        bot.rig = rig;
        rig.setWeapon(bot.weaponId);
        rig.bodyPivot.rotation.set(0, 0, 0);
        rig.bodyPivot.position.set(0, 0, 0);
        rig.root.visible = true;
      }
    }

    // Simulate bots
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      if (!b.alive) {
        if (b.deathTimer > 0) {
          b.deathTimer -= dt;
          if (b.rig) {
            b.rig.update(dt, {
              moveSpeed: 0, maxSpeed: 6, stance: 'stand', isGrounded: true,
              isAiming: false, isDropping: false, hasParachute: false, inVehicle: false,
              reloadProgress: 0, recoilKick: 0, dead: true, aimPitch: 0,
            });
          }
        }
        continue;
      }

      const distToPlayer = b.position.distanceTo(playerPos);
      // LOD simulation rate for distant bots
      const isClose = distToPlayer < 125;
      b.simAccum += dt;
      const stepDt = isClose ? dt : 0.25;
      if (!isClose && b.simAccum < stepDt) continue;
      const ldt = isClose ? dt : b.simAccum;
      b.simAccum = 0;

      b.fireCooldown = Math.max(0, b.fireCooldown - ldt);
      b.recoilKick = Math.max(0, b.recoilKick - ldt * 4);
      b.hitFlinch = Math.max(0, b.hitFlinch - ldt * 4.5);
      b.alertTimer = Math.max(0, b.alertTimer - ldt);
      b.stateTimer -= ldt;
      b.strafeTimer -= ldt;
      if (b.strafeTimer <= 0) {
        b.strafeDir *= -1;
        b.strafeTimer = 1.2 + Math.random() * 2.2;
      }

      // Parachute drop phase
      if (b.isDropping) {
        const gy = Math.max(WATER_LEVEL + 0.5, getWalkableGroundHeight(b.position.x, b.position.z));
        b.position.y -= 9.5 * ldt;
        b.position.x += (b.targetPos.x - b.position.x) * 0.2 * ldt;
        b.position.z += (b.targetPos.z - b.position.z) * 0.2 * ldt;
        if (b.position.y <= gy) {
          b.position.y = gy;
          b.isDropping = false;
          b.hasParachute = false;
        }
        if (b.rig) {
          b.rig.root.position.copy(b.position);
          b.rig.root.rotation.y = b.yaw;
          b.rig.update(ldt, {
            moveSpeed: 5, maxSpeed: 8, stance: 'stand', isGrounded: false,
            isAiming: false, isDropping: true, hasParachute: true, inVehicle: false,
            reloadProgress: 0, recoilKick: 0, dead: false, aimPitch: 0,
          });
        }
        continue;
      }

      // Safe zone damage
      if (zone.isOutside(b.position.x, b.position.z)) {
        b.health -= zone.dps * 0.85 * ldt;
        if (b.health <= 0) {
          b.alive = false;
          onKillFeed('BLUE ZONE', b.name, 'ZONE', false);
          continue;
        }
      }

      // Check target acquisition (player or nearby bot)
      let engagePlayer = false;
      let targetBot: BotEntity | null = null;
      let targetDist = diff.detectRange;
      const bEye = new THREE.Vector3(b.position.x, b.position.y + 1.5, b.position.z);

      if (playerAlive && distToPlayer < diff.detectRange) {
        const pH = playerStance === 'prone' ? 0.5 : playerStance === 'crouch' ? 1.05 : 1.45;
        const pEye = new THREE.Vector3(playerPos.x, playerPos.y + pH, playerPos.z);
        if (distToPlayer < 18 || collision.hasLineOfSight(bEye, pEye)) {
          engagePlayer = true;
          targetDist = distToPlayer;
        }
      }

      // Bot-vs-bot encounter (keeps match alive & exciting like real Battle Royale!)
      if (!engagePlayer && Math.random() < (isClose ? 0.25 : 0.08)) {
        for (let k = 0; k < 6; k++) {
          const other = aliveBots[Math.floor(Math.random() * aliveBots.length)];
          if (!other || other === b || other.isDropping) continue;
          const od = b.position.distanceTo(other.position);
          if (od < 72 && od < targetDist) {
            if (!isClose || collision.hasLineOfSight(bEye, new THREE.Vector3(other.position.x, other.position.y + 1.4, other.position.z))) {
              targetBot = other;
              targetDist = od;
              break;
            }
          }
        }
      }

      let moveSpeed = 4.6;
      const moveVec = new THREE.Vector3();
      let isAiming = false;
      b.stance = 'stand';

      if (engagePlayer) {
        b.state = 'combat';
        isAiming = true;
        b.reactionTimer += ldt;
        const dx = playerPos.x - b.position.x;
        const dz = playerPos.z - b.position.z;
        b.yaw = Math.atan2(-dx, -dz);

        // Tactical strafe & crouch at mid-range
        const strafe = new THREE.Vector3(-dz, 0, dx).normalize().multiplyScalar(b.strafeDir * diff.strafeSkill);
        moveVec.add(strafe);
        if (targetDist > 42) {
          moveVec.add(new THREE.Vector3(dx, 0, dz).normalize().multiplyScalar(0.5));
        } else if (targetDist < 12) {
          moveVec.add(new THREE.Vector3(-dx, 0, -dz).normalize().multiplyScalar(0.4));
        }
        if (b.health < 45) b.stance = 'crouch';
        moveSpeed = b.stance === 'crouch' ? 2.8 : 4.2;

        // Shoot at player
        if (b.reactionTimer >= diff.reactionTime && b.fireCooldown <= 0) {
          const w = WEAPONS[b.weaponId];
          b.fireCooldown = Math.max(0.22, (1 / (w.fireRate * diff.fireRateMult)) * (1.2 + Math.random() * 0.7));
          b.recoilKick = 1.0;

          const pEye = new THREE.Vector3(playerPos.x, playerPos.y + 1.25, playerPos.z);
          const dir = new THREE.Vector3().subVectors(pEye, bEye).normalize();
          const spread = (w.spreadAds * 2.2 + 0.025) * diff.accuracy;
          const shotDir = applySpread(dir, spread);

          const muzzle = b.rig ? b.rig.getMuzzleWorldPosition(new THREE.Vector3()) : bEye;
          if (b.rig) b.rig.triggerMuzzleFlash();
          audio.playGunshot(b.weaponId, distToPlayer);

          const pHit = rayHitCharacter(bEye, shotDir, w.range, playerPos, 1.75, 0.55);
          if (pHit.hit) {
            effects.spawnTracer(muzzle, pHit.point, 0xffb366);
            effects.spawnImpact(pHit.point, 'blood');
            const dmg = getWeaponDamageWithFalloff(b.weaponId, pHit.distance, pHit.headshot) * diff.damageMult;
            onShootPlayer(dmg, pHit.headshot, b.name, w.shortName);
          } else {
            const worldHit = collision.raycastWorld(bEye, shotDir, Math.min(w.range, 160));
            effects.spawnTracer(muzzle, worldHit.point, 0xffc878);
            if (worldHit.hit) effects.spawnImpact(worldHit.point, worldHit.surface === 'wall' ? 'spark' : 'dirt');
          }
        }
      } else if (targetBot) {
        const w = WEAPONS[b.weaponId];
        const dx = targetBot.position.x - b.position.x;
        const dz = targetBot.position.z - b.position.z;
        b.yaw = Math.atan2(-dx, -dz);
        if (b.fireCooldown <= 0) {
          b.fireCooldown = 0.75 + Math.random() * 0.9;
          b.recoilKick = 1.0;
          const muzzle = b.rig ? b.rig.getMuzzleWorldPosition(new THREE.Vector3()) : bEye;
          if (b.rig) b.rig.triggerMuzzleFlash();
          if (isClose) {
            audio.playGunshot(b.weaponId, distToPlayer);
            effects.spawnTracer(muzzle, targetBot.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xffcf88);
          }
          if (Math.random() < 0.42) {
            const dmg = (14 + Math.random() * 18) * (w.category === 'sniper' ? 1.5 : 1);
            this.damageBot(targetBot, dmg, Math.random() < 0.2, b.name, w.shortName, onKillFeed);
          }
        }
      } else {
        b.reactionTimer = 0;
        const outsideZone = zone.distanceToNextCenter(b.position.x, b.position.z) > Math.max(12, zone.nextRadius * 0.85);
        if (outsideZone) {
          b.state = 'zone';
          b.targetPos.set(
            zone.nextCenter.x + (Math.random() - 0.5) * zone.nextRadius * 0.6,
            b.position.y,
            zone.nextCenter.y + (Math.random() - 0.5) * zone.nextRadius * 0.6
          );
          moveSpeed = 6.2;
        } else if (b.alertPos && b.alertTimer > 0) {
          b.targetPos.copy(b.alertPos);
          moveSpeed = 5.4;
        } else if (b.stateTimer <= 0 || Math.hypot(b.targetPos.x - b.position.x, b.targetPos.z - b.position.z) < 6) {
          const poi = POIS[Math.floor(Math.random() * POIS.length)];
          b.targetPos.set(
            THREE.MathUtils.clamp(zone.nextCenter.x * 0.6 + poi.x * 0.4 + (Math.random() - 0.5) * 85, -WORLD_HALF + 25, WORLD_HALF - 25),
            0,
            THREE.MathUtils.clamp(zone.nextCenter.y * 0.6 + poi.z * 0.4 + (Math.random() - 0.5) * 85, -WORLD_HALF + 25, WORLD_HALF - 25)
          );
          b.stateTimer = 5 + Math.random() * 7;
        }

        const dx = b.targetPos.x - b.position.x;
        const dz = b.targetPos.z - b.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 1) {
          moveVec.set(dx / d, 0, dz / d);
          b.yaw = Math.atan2(-dx, -dz);
        }
      }

      // Apply movement & collision
      if (moveVec.lengthSq() > 0.01) {
        moveVec.normalize();
        b.position.x += moveVec.x * moveSpeed * ldt;
        b.position.z += moveVec.z * moveSpeed * ldt;
      }

      b.position.x = THREE.MathUtils.clamp(b.position.x, -WORLD_HALF + 10, WORLD_HALF - 10);
      b.position.z = THREE.MathUtils.clamp(b.position.z, -WORLD_HALF + 10, WORLD_HALF - 10);
      const baseY = Math.max(WATER_LEVEL - 0.3, getWalkableGroundHeight(b.position.x, b.position.z));

      if (isClose) {
        const col = collision.resolveCharacter(b.position, 0.45, 1.75, baseY, 0.7);
        b.position.y = col.groundY;
        if (col.collided) {
          // Sidestep obstacle
          b.targetPos.x += (Math.random() - 0.5) * 18;
          b.targetPos.z += (Math.random() - 0.5) * 18;
        }
      } else {
        b.position.y = baseY;
      }

      if (b.rig) {
        b.rig.root.position.copy(b.position);
        b.rig.root.rotation.y = b.yaw;
        b.rig.update(ldt, {
          moveSpeed: moveVec.lengthSq() > 0.01 ? moveSpeed : 0,
          maxSpeed: 6.2,
          stance: b.stance,
          isGrounded: true,
          isAiming,
          isDropping: false,
          hasParachute: false,
          inVehicle: false,
          reloadProgress: 0,
          recoilKick: b.recoilKick,
          dead: false,
          aimPitch: 0,
          hitFlinch: b.hitFlinch,
          isSprinting: moveSpeed > 5.3,
        });
      }
    }
  }
}
