import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  DEFAULT_SETTINGS,
  POIS,
  WEAPONS,
  WORLD_HALF,
} from './constants';
import {
  GameSettings,
  GraphicsQuality,
  InteractionPrompt,
  MinimapEntity,
  WeatherMode,
} from './types';
import { AudioManager } from './audio';
import { CollisionWorld } from './collision';
import { buildWorld, WorldBuildResult } from './world';
import { EffectsManager } from './effects';
import { SafeZoneManager } from './safeZone';
import { LootManager } from './loot';
import { VehicleManager } from './vehicles';
import { PlayerController } from './player';
import { CameraController } from './camera';
import { InputManager } from './input';
import { BotManager } from './ai';
import { GrenadeSystem, applySpread, getWeaponDamageWithFalloff, rayHitCharacter } from './weapons';
import { GameStateManager } from './gameState';
import { getWalkableGroundHeight } from './terrain';

export interface HudSnapshot {
  phase: GameStateManager['phase'];
  health: number;
  armor: number;
  armorLevel: number;
  helmet: number;
  helmetLevel: number;
  stamina: number;
  alive: number;
  total: number;
  kills: number;
  matchTime: number;
  zoneState: 'waiting' | 'shrinking';
  zoneTimer: number;
  zonePhase: number;
  outsideZone: boolean;
  weaponSlots: Array<{ id: string; shortName: string; mag: number; magSize: number; reserve: number; active: boolean; color: string } | null>;
  activeWeaponShort: string;
  activeWeaponMag: number;
  activeWeaponReserve: number;
  grenades: number;
  medkits: number;
  bandages: number;
  reloadProgress: number;
  healProgress: number;
  healLabel: string;
  isAiming: boolean;
  hasScope: boolean;
  scopeZoomLabel: string;
  isScopedSniper: boolean;
  isDropping: boolean;
  hasParachute: boolean;
  altitude: number;
  stance: string;
  perspective: string;
  yaw: number;
  playerX: number;
  playerZ: number;
  inVehicle: boolean;
  vehicleName: string;
  vehicleSpeedKmh: number;
  vehicleHealthPct: number;
  damageFlash: number;
  hitMarkerTimer: number;
  hitMarkerHeadshot: boolean;
  prompt: InteractionPrompt | null;
  toast: string | null;
  killFeed: GameStateManager['killFeed'];
  zoneCenterX: number;
  zoneCenterZ: number;
  zoneRadius: number;
  nextZoneCenterX: number;
  nextZoneCenterZ: number;
  nextZoneRadius: number;
  minimapEntities: MinimapEntity[];
  stats: GameStateManager['stats'];
  mapOpen: boolean;
  pointerLocked: boolean;
  settings: GameSettings;
  modelsLoaded: boolean;
  modelsError: string | null;
}

export class GameEngine {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private camera: THREE.PerspectiveCamera;
  private world: WorldBuildResult;
  private collision = new CollisionWorld();
  private effects = new EffectsManager();
  private zone = new SafeZoneManager();
  private loot = new LootManager();
  private vehicles = new VehicleManager();
  private bots = new BotManager();
  private grenades = new GrenadeSystem();
  private audio = new AudioManager();
  private input: InputManager;
  private player: PlayerController;
  private camCtrl: CameraController;
  private state = new GameStateManager();
  private settings: GameSettings;

  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private mapOpen = false;
  private previewingCharacter = false;
  private toastMsg: string | null = null;
  private toastTimer = 0;
  private airdropSpawned = false;
  private airdropPos: THREE.Vector3 | null = null;
  private modelsLoaded = true;
  private modelsError: string | null = null;
  private gunshotBlips: { x: number; z: number; time: number }[] = [];
  private onHudUpdate: (snap: HudSnapshot) => void;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snap: HudSnapshot) => void) {
    this.onHudUpdate = onHudUpdate;
    this.settings = this.loadSettings();

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.settings.quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = this.settings.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9ec5e6);

    // PBR Image-Based Lighting (PMREM) so armor, visors, weapons & vehicles reflect realistic sky/ground shading
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environment = envTex;
      pmrem.dispose();
    } catch {
      // Fallback if PMREM unavailable
    }

    this.camera = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.15, 780);
    this.camCtrl = new CameraController(this.camera, this.collision);

    this.hemi = new THREE.HemisphereLight(0xa8d1f7, 0x524c3a, 0.85);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff5e0, 2.3);
    this.sun.position.set(180, 165, -130);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 520;
    const d = 145;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Build open world
    this.world = buildWorld(this.collision);
    this.scene.add(this.world.group);
    this.scene.add(this.effects.group);
    this.scene.add(this.zone.group);
    this.scene.add(this.loot.group);
    this.scene.add(this.vehicles.group);
    this.scene.add(this.bots.group);
    this.scene.add(this.grenades.group);

    this.player = new PlayerController(this.settings.selectedCharacterId);
    this.player.perspective = this.settings.cameraMode;
    this.player.position.set(-18, getWalkableGroundHeight(-18, -10), -10);
    this.player.rig.root.position.copy(this.player.position);
    this.camera.position.set(-17.05, this.player.position.y + 1.38, -13.75);
    this.scene.add(this.player.rig.root);

    this.input = new InputManager(canvas);
    this.applyQuality(this.settings.quality);
    this.applyWeather(this.settings.weather);
    this.input.setSettings(this.settings.sensitivity, this.settings.invertY);
    this.audio.setVolume(this.settings.volume);

    // Spawn world entities for lively live background menu
    this.zone.reset();
    this.vehicles.spawnAll(this.world.vehicleSpawns);
    this.loot.spawnFromPoints(this.world.lootSpawns);

    window.addEventListener('resize', this.onResize);
    canvas.addEventListener('click', () => {
      this.audio.unlock();
      if ((this.state.phase === 'playing' || this.state.phase === 'dropping') && !this.mapOpen) {
        this.input.requestLock();
      }
    });

    // Kick off first frame cleanly after constructor finishes
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private loadSettings(): GameSettings {
    try {
      const raw = localStorage.getItem('apex_zone_settings');
      if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      // ignore
    }
    return { ...DEFAULT_SETTINGS };
  }

  public getSettings(): GameSettings {
    return { ...this.settings };
  }

  public updateSettings(patch: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...patch };
    try {
      localStorage.setItem('apex_zone_settings', JSON.stringify(this.settings));
    } catch {
      // ignore
    }
    if (patch.quality) this.applyQuality(patch.quality);
    if (patch.weather) this.applyWeather(patch.weather);
    if (patch.sensitivity !== undefined || patch.invertY !== undefined) {
      this.input.setSettings(this.settings.sensitivity, this.settings.invertY);
    }
    if (patch.volume !== undefined) this.audio.setVolume(patch.volume);
    if (patch.cameraMode) this.player.perspective = patch.cameraMode;
    if (patch.selectedCharacterId) {
      this.player.setCharacter(patch.selectedCharacterId, this.scene as unknown as THREE.Group);
    }
    this.emitHud();
  }

  public setCharacterPreview(enabled: boolean): void {
    this.previewingCharacter = enabled;
  }

  private applyQuality(q: GraphicsQuality): void {
    if (q === 'low') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1));
      this.renderer.shadowMap.enabled = false;
      this.camera.far = 520;
    } else if (q === 'medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.sun.shadow.mapSize.set(1024, 1024);
      this.camera.far = 680;
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
      this.sun.shadow.mapSize.set(2048, 2048);
      this.camera.far = 820;
    }
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.camera.updateProjectionMatrix();
  }

  private applyWeather(mode: WeatherMode): void {
    this.world.setWeatherVisuals(mode, this.scene, this.sun, this.hemi);
    this.audio.updateWindIntensity(mode === 'storm' ? 0.95 : mode === 'overcast' ? 0.35 : 0.15);
  }

  public startMatch(): void {
    this.audio.unlock();
    this.audio.playUI();
    this.previewingCharacter = false;
    this.mapOpen = false;
    this.effects.clear();
    this.grenades.clear();
    this.gunshotBlips.length = 0;
    this.airdropSpawned = false;
    this.airdropPos = null;

    this.zone.reset();
    this.vehicles.spawnAll(this.world.vehicleSpawns);
    this.loot.spawnFromPoints(this.world.lootSpawns);

    // Spawn player above a random scenic drop corridor overlooking Ironworks/POIs
    const dropAngle = Math.random() * Math.PI * 2;
    const dropDist = 55 + Math.random() * 85;
    this.player.perspective = this.settings.cameraMode;
    this.player.setCharacter(this.settings.selectedCharacterId, this.scene);
    this.player.spawnForDrop(Math.cos(dropAngle) * dropDist, Math.sin(dropAngle) * dropDist);

    const botCount = Math.max(1, this.settings.matchSize - 1);
    this.bots.spawnBots(botCount);
    this.state.startMatch(this.settings.matchSize);
    this.showToast('PARACHUTE DEPLOYED — STEER WITH WASD', 4.5);
    this.input.requestLock();
    this.emitHud();
  }

  public resumeMatch(): void {
    if (this.state.phase !== 'paused') return;
    this.state.phase = this.player.isDropping ? 'dropping' : 'playing';
    this.mapOpen = false;
    this.input.requestLock();
    this.audio.playUI();
    this.emitHud();
  }

  public pauseMatch(): void {
    if (this.state.phase !== 'playing' && this.state.phase !== 'dropping') return;
    this.state.phase = 'paused';
    this.mapOpen = false;
    this.audio.updateEngine(false, 0, false);
    this.input.releaseLock();
    this.emitHud();
  }

  public returnToMenu(): void {
    this.state.phase = 'menu';
    this.mapOpen = false;
    this.player.currentVehicle = null;
    this.player.isDropping = false;
    this.player.rig.root.visible = true;
    this.player.position.set(-18, getWalkableGroundHeight(-18, -10), -10);
    this.player.rig.root.position.copy(this.player.position);
    this.camera.position.set(-17.05, this.player.position.y + 1.38, -13.75);
    this.audio.updateEngine(false, 0, false);
    this.input.releaseLock();
    this.emitHud();
  }

  public toggleMap(): void {
    if (this.state.phase !== 'playing' && this.state.phase !== 'dropping') return;
    this.mapOpen = !this.mapOpen;
    if (this.mapOpen) this.input.releaseLock();
    else this.input.requestLock();
    this.audio.playUI();
    this.emitHud();
  }

  private showToast(msg: string, duration = 2.6): void {
    this.toastMsg = msg;
    this.toastTimer = duration;
  }

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastMsg = null;
    }

    // Handle Esc pause toggle
    if (this.input.consumePress('Escape')) {
      if (this.mapOpen) {
        this.toggleMap();
      } else if (this.state.phase === 'playing' || this.state.phase === 'dropping') {
        this.pauseMatch();
      } else if (this.state.phase === 'paused') {
        this.resumeMatch();
      }
    }

    // Handle M map toggle
    if (this.input.consumePress('KeyM')) {
      this.toggleMap();
    }

    if (this.state.phase === 'menu') {
      this.world.update(this.elapsed, dt, this.player.position, this.settings.weather);
      this.player.rig.root.visible = true;
      this.player.rig.root.position.copy(this.player.position);
      this.player.rig.root.rotation.y = this.previewingCharacter ? 0.15 : -0.25;
      this.player.rig.update(dt, {
        moveSpeed: 0, maxSpeed: 6, stance: 'stand', isGrounded: true,
        isAiming: false, isDropping: false, hasParachute: false, inVehicle: false,
        reloadProgress: 0, recoilKick: 0, dead: false, aimPitch: 0,
      });
      if (this.previewingCharacter) {
        this.camCtrl.updateCharacterPreview(dt, this.player.position);
      } else {
        this.camCtrl.updateMenuOrbit(dt, this.player.position);
      }
      this.renderer.render(this.scene, this.camera);
      this.input.endFrame();
      return;
    }

    if (this.state.phase === 'paused') {
      this.renderer.render(this.scene, this.camera);
      this.input.endFrame();
      return;
    }

    if (this.state.phase === 'victory' || this.state.phase === 'defeat') {
      this.effects.update(dt);
      this.world.update(this.elapsed, dt, this.player.position, this.settings.weather);
      this.camCtrl.updateMenuOrbit(dt * 1.4, this.player.position);
      this.audio.updateEngine(false, 0, false);
      this.renderer.render(this.scene, this.camera);
      this.input.endFrame();
      return;
    }

    // --- ACTIVE MATCH SIMULATION ---
    this.state.stats.matchTime += dt;
    this.state.updateKillFeed(dt);

    // Decay gunshot blips
    for (let i = this.gunshotBlips.length - 1; i >= 0; i--) {
      this.gunshotBlips[i].time -= dt;
      if (this.gunshotBlips[i].time <= 0) this.gunshotBlips.splice(i, 1);
    }

    // Periodic Airdrop crate inside next safe zone
    if (!this.airdropSpawned && this.state.stats.matchTime > 48) {
      this.airdropSpawned = true;
      const ax = this.zone.nextCenter.x + (Math.random() - 0.5) * Math.min(45, this.zone.nextRadius * 0.5);
      const az = this.zone.nextCenter.y + (Math.random() - 0.5) * Math.min(45, this.zone.nextRadius * 0.5);
      const crate = this.loot.spawnAirdrop(ax, az);
      this.airdropPos = crate.position.clone();
      this.showToast('SUPPLY AIRDROP MARKED ON MAP!', 4.5);
    }

    // Update shadow camera to track player cleanly
    this.sun.target.position.set(this.player.position.x, 0, this.player.position.z);
    this.sun.position.set(
      this.player.position.x + (this.settings.weather === 'sunset' ? -150 : 120),
      this.settings.weather === 'sunset' ? 75 : 145,
      this.player.position.z - 110
    );

    // Vehicle controls if driving
    let throttle = 0;
    let steer = 0;
    let handbrake = false;
    if (this.player.currentVehicle) {
      if (this.input.isDown('KeyW') || this.input.isDown('ArrowUp')) throttle = 1;
      if (this.input.isDown('KeyS') || this.input.isDown('ArrowDown')) throttle = -1;
      if (this.input.isDown('KeyA') || this.input.isDown('ArrowLeft')) steer = 1;
      if (this.input.isDown('KeyD') || this.input.isDown('ArrowRight')) steer = -1;
      handbrake = this.input.isDown('Space');

      this.audio.updateEngine(
        true,
        this.player.currentVehicle.speed / this.player.currentVehicle.spec.maxSpeed,
        this.player.currentVehicle.type === 'motorcycle'
      );

      // Ram bots with fast vehicle!
      if (Math.abs(this.player.currentVehicle.speed) > 9) {
        const vp = this.player.currentVehicle.position;
        for (const b of this.bots.bots) {
          if (!b.alive || b.isDropping) continue;
          if (Math.hypot(b.position.x - vp.x, b.position.z - vp.z) < 2.6) {
            this.bots.damageBot(b, 120, false, this.settings.playerName, this.player.currentVehicle.spec.name, this.handleKill);
          }
        }
      }
    } else {
      this.audio.updateEngine(false, 0, false);
    }

    // Update Player
    this.player.update(dt, this.input, this.collision, this.audio, () => {
      this.state.phase = 'playing';
      this.showToast('LANDED — PRESS E TO LOOT & ENTER VEHICLES', 3.5);
    });

    // Update Vehicles
    this.vehicles.update(dt, this.player.currentVehicle, throttle, steer, handbrake, this.collision, this.effects);

    // Interact (E): Exit vehicle / Enter vehicle / Loot item
    if (this.input.consumePress('KeyE') && !this.player.isDropping) {
      this.handleInteract();
    }

    // Grenade throw (G)
    if (this.input.consumePress('KeyG') && !this.player.isDropping && !this.player.currentVehicle) {
      if (this.player.inventory.state.grenades > 0) {
        this.player.inventory.state.grenades--;
        this.player.inventory.state.ammo.frag = this.player.inventory.state.grenades;
        this.player.grenadeThrowTimer = 0.45;
        const origin = new THREE.Vector3(this.player.position.x, this.player.position.y + 1.5, this.player.position.z);
        this.grenades.throwGrenade(origin, this.camCtrl.lookDir, true);
        this.showToast('FRAG OUT!', 1.2);
      } else {
        this.showToast('NO GRENADES LEFT', 1.4);
      }
    }

    // Update Camera
    const activeWep = WEAPONS[this.player.getCurrentWeaponId()];
    this.camCtrl.update(dt, {
      position: this.player.position,
      yaw: this.player.yaw,
      pitch: this.player.pitch,
      stance: this.player.stance,
      perspective: this.player.perspective,
      isAiming: this.player.isAiming,
      adsFov: activeWep.adsFov,
      isDropping: this.player.isDropping,
      hasParachute: this.player.hasParachute,
      inVehicle: !!this.player.currentVehicle,
      vehicleSpeedRatio: this.player.currentVehicle
        ? this.player.currentVehicle.speed / this.player.currentVehicle.spec.maxSpeed
        : 0,
      shake: this.player.screenShake,
      moveSpeed: Math.hypot(this.player.velocity.x, this.player.velocity.z),
      isSprinting: this.player.isSprinting,
      landingImpact: this.player.landingImpact,
    });

    // Player Shooting (Left Mouse)
    if (!this.player.isDropping && !this.player.currentVehicle && this.input.pointerLocked && !this.mapOpen) {
      const wantsFire = activeWep.automatic ? this.input.mouseDownLeft : this.input.consumeLeftClick();
      if (wantsFire && this.player.fireCooldown <= 0 && this.player.reloadTimer <= 0) {
        this.firePlayerWeapon();
      }
    }

    // Update Safe Zone
    this.zone.update(dt);
    if (this.player.alive && !this.player.isDropping && this.zone.isOutside(this.player.position.x, this.player.position.z)) {
      this.player.health = Math.max(0, this.player.health - this.zone.dps * dt);
      this.player.damageFlash = Math.max(this.player.damageFlash, 0.25);
      if (this.player.health <= 0) {
        this.player.alive = false;
        this.state.stats.causeOfDeath = 'BLUE ZONE';
      }
    }

    // Update Loot, Bots, Grenades, Effects, World
    this.loot.update(dt, this.player.position);
    this.grenades.update(dt, this.collision, this.effects, this.audio, this.player.position, (pos, fromPlayer) => {
      const blastRadius = 11.5;
      // Damage bots
      for (const b of this.bots.bots) {
        if (!b.alive) continue;
        const d = b.position.distanceTo(pos);
        if (d < blastRadius) {
          const dmg = 135 * (1 - d / blastRadius);
          this.bots.damageBot(b, dmg, false, fromPlayer ? this.settings.playerName : 'GRENADE', 'FRAG', this.handleKill);
        }
      }
      // Damage player if too close
      const pd = this.player.position.distanceTo(pos);
      if (pd < blastRadius && this.player.alive) {
        const dmg = 95 * (1 - pd / blastRadius);
        this.player.takeDamage(dmg, false, this.audio);
        if (!this.player.alive) this.state.stats.causeOfDeath = 'FRAG GRENADE';
      }
    });

    this.bots.update(
      dt,
      this.settings.difficulty,
      this.player.position,
      this.player.alive,
      this.player.stance,
      this.zone,
      this.collision,
      this.effects,
      this.audio,
      (rawDmg, isHeadshot, botName, weaponName) => {
        if (this.player.currentVehicle) {
          this.vehicles.damageVehicle(this.player.currentVehicle, rawDmg * 0.9, this.effects, (pos) => {
            this.audio.playExplosion(pos.distanceTo(this.player.position));
            this.player.takeDamage(65, false, this.audio);
            this.player.currentVehicle = null;
          });
          return;
        }
        this.player.takeDamage(rawDmg, isHeadshot, this.audio);
        if (!this.player.alive) {
          this.state.stats.causeOfDeath = `${botName} (${weaponName})`;
          this.handleKill(botName, this.settings.playerName, weaponName, isHeadshot);
        }
      },
      this.handleKill
    );

    this.effects.update(dt);
    this.world.update(this.elapsed, dt, this.player.position, this.settings.weather);

    // Check match end conditions
    const botsAlive = this.bots.getAliveCount();
    this.state.stats.alive = botsAlive + (this.player.alive ? 1 : 0);
    this.state.stats.distanceTraveled = this.player.distanceTraveled;

    if (!this.player.alive) {
      this.state.stats.placement = botsAlive + 1;
      this.state.phase = 'defeat';
      this.input.releaseLock();
      this.audio.updateEngine(false, 0, false);
      this.emitHud();
    } else if (botsAlive === 0) {
      this.state.stats.placement = 1;
      this.state.phase = 'victory';
      this.audio.playKillChime();
      this.input.releaseLock();
      this.audio.updateEngine(false, 0, false);
      this.emitHud();
    }

    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();

    // Throttle HUD DOM updates (~20Hz) for ultra-smooth FPS
    this.hudTimer += dt;
    if (this.hudTimer >= 0.05) {
      this.hudTimer = 0;
      this.emitHud();
    }
  };

  private handleKill = (killer: string, victim: string, weapon: string, headshot: boolean): void => {
    this.state.pushKill(killer, victim, weapon, headshot, this.settings.playerName);
    if (killer === this.settings.playerName && victim !== this.settings.playerName) {
      this.state.stats.kills++;
      this.audio.playKillChime();
      this.showToast(`ELIMINATED ${victim}${headshot ? ' • HEADSHOT' : ''}`, 2.4);
    }
  };

  private handleInteract(): void {
    // Exit vehicle
    if (this.player.currentVehicle) {
      const v = this.player.currentVehicle;
      v.driverIsPlayer = false;
      const off = v.spec.exitOffset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), v.yaw);
      const ex = THREE.MathUtils.clamp(v.position.x + off.x, -WORLD_HALF + 6, WORLD_HALF - 6);
      const ez = THREE.MathUtils.clamp(v.position.z + off.z, -WORLD_HALF + 6, WORLD_HALF - 6);
      this.player.position.set(ex, getWalkableGroundHeight(ex, ez) + 0.1, ez);
      this.player.currentVehicle = null;
      this.audio.playUI();
      this.showToast(`EXITED ${v.spec.name.toUpperCase()}`, 1.4);
      return;
    }

    // Loot first if very close
    const nearLoot = this.loot.findNearest(this.player.position, 3.2);
    if (nearLoot) {
      this.collectLoot(nearLoot);
      return;
    }

    // Enter nearest vehicle
    const nearVeh = this.vehicles.findNearest(this.player.position, 5.2);
    if (nearVeh) {
      this.player.currentVehicle = nearVeh;
      nearVeh.driverIsPlayer = true;
      this.audio.playUI();
      this.showToast(`DRIVING ${nearVeh.spec.name.toUpperCase()} • E TO EXIT`, 2.2);
    }
  }

  private collectLoot(item: NonNullable<ReturnType<LootManager['findNearest']>>): void {
    if (item.isAirdrop) {
      this.player.inventory.pickupWeapon('kar98k');
      this.player.inventory.addAmmo('7.62mm', 40);
      this.player.inventory.equipArmor(3);
      this.player.inventory.equipHelmet(3);
      this.player.inventory.state.medkits += 2;
      this.player.rig.setWeapon(this.player.getCurrentWeaponId());
      this.showToast('AIRDROP COLLECTED: LV.3 ARMOR + KAR98K + MEDKITS', 3.4);
      this.airdropPos = null;
    } else if (item.kind === 'weapon' && item.weaponId) {
      const name = this.player.inventory.pickupWeapon(item.weaponId);
      this.player.rig.setWeapon(this.player.getCurrentWeaponId());
      this.showToast(`EQUIPPED ${name}`, 1.8);
    } else if (item.kind === 'ammo' && item.ammoType) {
      this.player.inventory.addAmmo(item.ammoType, item.amount);
      this.showToast(`+${item.amount} ${item.ammoType}`, 1.5);
    } else if (item.kind === 'medkit') {
      this.player.inventory.state.medkits += item.amount;
      this.showToast(`+1 MEDKIT`, 1.5);
    } else if (item.kind === 'bandage') {
      this.player.inventory.state.bandages += item.amount;
      this.showToast(`+${item.amount} BANDAGES`, 1.5);
    } else if (item.kind === 'armor' && item.level) {
      this.player.inventory.equipArmor(item.level);
      this.showToast(`EQUIPPED VEST LV.${item.level}`, 1.6);
    } else if (item.kind === 'helmet' && item.level) {
      this.player.inventory.equipHelmet(item.level);
      this.showToast(`EQUIPPED HELMET LV.${item.level}`, 1.6);
    } else if (item.kind === 'grenade') {
      this.player.inventory.addAmmo('frag', item.amount);
      this.showToast(`+1 FRAG GRENADE`, 1.5);
    }
    this.loot.collect(item);
    this.audio.playPickup();
  }

  private firePlayerWeapon(): void {
    const inst = this.player.inventory.getActiveWeapon();
    if (!inst) return;
    const def = WEAPONS[inst.id];
    if (inst.mag <= 0) {
      this.player.startReload(this.audio);
      return;
    }

    inst.mag--;
    this.player.fireCooldown = 1 / def.fireRate;
    this.player.recoilKick = 1.0;
    this.player.screenShake = Math.min(0.65, this.player.screenShake + (def.category === 'sniper' || def.category === 'shotgun' ? 0.42 : 0.14));
    this.player.healTimer = 0;
    this.player.healKind = null;
    this.state.stats.shotsFired++;

    // Muzzle flash & audio
    this.player.rig.triggerMuzzleFlash();
    this.audio.playGunshot(def.id, 0);
    this.bots.notifyGunshot(this.player.position, 110);
    this.gunshotBlips.push({ x: this.player.position.x, z: this.player.position.z, time: 1.5 });

    // Compute exact ray through screen center crosshair
    const rayOrigin = this.camera.position.clone();
    const baseDir = this.camCtrl.lookDir.clone();
    const muzzle = this.player.perspective === 'tpp'
      ? this.player.rig.getMuzzleWorldPosition(new THREE.Vector3())
      : rayOrigin.clone().addScaledVector(baseDir, 0.5).add(new THREE.Vector3(0, -0.15, 0));

    const moving = Math.hypot(this.player.velocity.x, this.player.velocity.z) > 1.2;
    const spread = (this.player.isAiming ? def.spreadAds : def.spreadHip) * (moving ? def.spreadMoveMult : 1);

    let hitAny = false;
    let headshotAny = false;

    for (let p = 0; p < def.pellets; p++) {
      const dir = applySpread(baseDir, spread);
      const worldHit = collisionRayFast(this.collision, rayOrigin, dir, def.range);
      let bestDist = worldHit.distance;
      let hitBot: typeof this.bots.bots[number] | null = null;
      let hitPoint = worldHit.point;
      let isHeadshot = false;

      // Test against all live bots
      for (const b of this.bots.bots) {
        if (!b.alive) continue;
        const bH = b.stance === 'prone' ? 0.65 : b.stance === 'crouch' ? 1.28 : 1.82;
        const res = rayHitCharacter(rayOrigin, dir, bestDist, b.position, bH, 0.58);
        if (res.hit && res.distance < bestDist) {
          bestDist = res.distance;
          hitBot = b;
          hitPoint = res.point;
          isHeadshot = res.headshot;
        }
      }

      this.effects.spawnTracer(muzzle, hitPoint, 0xffe9a6);

      if (hitBot) {
        hitAny = true;
        if (isHeadshot) headshotAny = true;
        const dmg = getWeaponDamageWithFalloff(def.id, bestDist, isHeadshot);
        const res = this.bots.damageBot(hitBot, dmg, isHeadshot, this.settings.playerName, def.shortName, this.handleKill);
        this.state.stats.damageDealt += Math.round(res.dealt);
        this.effects.spawnImpact(hitPoint, 'blood');
      } else if (worldHit.hit) {
        this.effects.spawnImpact(hitPoint, worldHit.surface === 'wall' ? 'spark' : 'dirt');
      }
    }

    if (hitAny) {
      this.state.stats.shotsHit++;
      this.player.hitMarkerTimer = 0.22;
      this.player.hitMarkerHeadshot = headshotAny;
      this.audio.playHitMarker(headshotAny);
    }

    // Apply physical recoil climb
    this.player.pitch = THREE.MathUtils.clamp(
      this.player.pitch + def.recoilPitch * (this.player.isAiming ? 0.72 : 1.0),
      -1.25,
      1.15
    );
    this.player.yaw += (Math.random() - 0.5) * def.recoilYaw;

    // Auto-reload when mag runs dry
    if (inst.mag === 0 && this.player.inventory.canReloadActive()) {
      this.player.startReload(this.audio);
    }
  }

  private getPrompt(): InteractionPrompt | null {
    if (this.player.isDropping) return null;
    if (this.player.currentVehicle) {
      return { key: 'E', label: `EXIT ${this.player.currentVehicle.spec.name.toUpperCase()}` };
    }
    const loot = this.loot.findNearest(this.player.position, 3.2);
    if (loot) {
      return { key: 'E', label: loot.label, sublabel: loot.sublabel };
    }
    const veh = this.vehicles.findNearest(this.player.position, 5.2);
    if (veh) {
      return { key: 'E', label: `DRIVE ${veh.spec.name.toUpperCase()}` };
    }
    return null;
  }

  private emitHud(): void {
    const inv = this.player.inventory.state;
    const activeInst = this.player.inventory.getActiveWeapon();
    const activeDef = activeInst ? WEAPONS[activeInst.id] : WEAPONS.p92;
    const groundY = getWalkableGroundHeight(this.player.position.x, this.player.position.z);

    const minimapEntities: MinimapEntity[] = [
      { x: this.player.position.x, z: this.player.position.z, yaw: this.player.yaw, type: 'player' },
    ];
    for (const v of this.vehicles.vehicles) {
      if (!v.destroyed && v.position.distanceTo(this.player.position) < 260) {
        minimapEntities.push({ x: v.position.x, z: v.position.z, type: 'vehicle' });
      }
    }
    if (this.airdropPos) {
      minimapEntities.push({ x: this.airdropPos.x, z: this.airdropPos.z, type: 'airdrop' });
    }
    for (const b of this.bots.bots) {
      if (b.alive && b.alertTimer > 3.5 && b.position.distanceTo(this.player.position) < 110) {
        minimapEntities.push({ x: b.position.x, z: b.position.z, type: 'gunshot' });
      }
    }

    this.onHudUpdate({
      phase: this.state.phase,
      health: this.player.health,
      armor: inv.armor,
      armorLevel: inv.armorLevel,
      helmet: inv.helmet,
      helmetLevel: inv.helmetLevel,
      stamina: this.player.stamina,
      alive: this.state.stats.alive,
      total: this.state.stats.total,
      kills: this.state.stats.kills,
      matchTime: this.state.stats.matchTime,
      zoneState: this.zone.state,
      zoneTimer: Math.max(0, this.zone.timer),
      zonePhase: this.zone.phaseIndex + 1,
      outsideZone: this.zone.isOutside(this.player.position.x, this.player.position.z),
      weaponSlots: inv.slots.map((s, idx) =>
        s
          ? {
              id: s.id,
              shortName: WEAPONS[s.id].shortName,
              mag: s.mag,
              magSize: WEAPONS[s.id].magSize,
              reserve: inv.ammo[WEAPONS[s.id].ammoType] || 0,
              active: idx === inv.activeSlot,
              color: WEAPONS[s.id].color,
            }
          : null
      ),
      activeWeaponShort: activeDef.shortName,
      activeWeaponMag: activeInst?.mag ?? 0,
      activeWeaponReserve: inv.ammo[activeDef.ammoType] || 0,
      grenades: inv.grenades,
      medkits: inv.medkits,
      bandages: inv.bandages,
      reloadProgress:
        this.player.reloadTimer > 0 && this.player.reloadDuration > 0
          ? 1 - this.player.reloadTimer / this.player.reloadDuration
          : 0,
      healProgress:
        this.player.healTimer > 0 && this.player.healKind
          ? 1 - this.player.healTimer / (this.player.healKind === 'medkit' ? 3.2 : 1.6)
          : 0,
      healLabel: this.player.healKind === 'medkit' ? 'USING MEDKIT...' : 'APPLYING BANDAGE...',
      isAiming: this.player.isAiming,
      hasScope: activeDef.hasScope,
      scopeZoomLabel: activeDef.scopeZoomLabel ?? '',
      isScopedSniper: this.player.isAiming && activeDef.adsFov <= 30 && !this.player.currentVehicle,
      isDropping: this.player.isDropping,
      hasParachute: this.player.hasParachute,
      altitude: Math.max(0, Math.round(this.player.position.y - groundY)),
      stance: this.player.stance,
      perspective: this.player.perspective,
      yaw: this.player.yaw,
      playerX: this.player.position.x,
      playerZ: this.player.position.z,
      inVehicle: !!this.player.currentVehicle,
      vehicleName: this.player.currentVehicle?.spec.name ?? '',
      vehicleSpeedKmh: Math.round(Math.abs((this.player.currentVehicle?.speed ?? 0) * 3.6)),
      vehicleHealthPct: this.player.currentVehicle
        ? Math.round((this.player.currentVehicle.health / this.player.currentVehicle.spec.maxHealth) * 100)
        : 0,
      damageFlash: this.player.damageFlash,
      hitMarkerTimer: this.player.hitMarkerTimer,
      hitMarkerHeadshot: this.player.hitMarkerHeadshot,
      prompt: this.getPrompt(),
      toast: this.toastMsg,
      killFeed: [...this.state.killFeed],
      zoneCenterX: this.zone.currentCenter.x,
      zoneCenterZ: this.zone.currentCenter.y,
      zoneRadius: this.zone.currentRadius,
      nextZoneCenterX: this.zone.nextCenter.x,
      nextZoneCenterZ: this.zone.nextCenter.y,
      nextZoneRadius: this.zone.nextRadius,
      minimapEntities,
      stats: { ...this.state.stats },
      mapOpen: this.mapOpen,
      pointerLocked: this.input.pointerLocked,
      settings: { ...this.settings },
      modelsLoaded: this.modelsLoaded,
      modelsError: this.modelsError,
    });
  }

  public getPOIs() {
    return POIS;
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    this.input.dispose();
    this.renderer.dispose();
  }
}

function collisionRayFast(col: CollisionWorld, origin: THREE.Vector3, dir: THREE.Vector3, range: number) {
  return col.raycastWorld(origin, dir, range);
}
