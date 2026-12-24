import * as THREE from 'three';
import { GRAVITY } from './constants';
import { CollisionWorld } from './collision';
import { getTerrainHeight } from './terrain';

export interface TrainingTarget {
  id: number;
  group: THREE.Group;
  bodyMesh: THREE.Mesh;
  headMesh: THREE.Mesh;
  basePos: THREE.Vector3;
  pos: THREE.Vector3;
  hp: number;
  maxHp: number;
  distanceLabel: string;
  rangeMeters: number;
  moving: boolean;
  moveAmp: number;
  moveSpeed: number;
  phase: number;
  hitFlash: number;
  downTimer: number;
  spawnedAtMs: number;
  firstHitRecorded: boolean;
}

export interface TrainingStats {
  shotsFired: number;
  shotsHit: number;
  headshots: number;
  totalDamage: number;
  lastTargetDist: number;
  lastReloadSec: number;
  lastReactionMs: number;
  avgReactionMs: number;
  reactionSamples: number;
  targetsDown: number;
  lastHitLabel: string;
}

export interface TrainingTargetConfig {
  movingEnabled: boolean;
  speedMult: number;
  showTrajectory: boolean;
}

function makeSignTexture(text: string, bg = '#0f172a', fg = '#fbbf24'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 56);
  ctx.fillStyle = fg;
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class TrainingGroundManager {
  public group = new THREE.Group();
  public active = false;
  public origin = new THREE.Vector3(-360, 12, -20);
  public spawnPoint = new THREE.Vector3(-360, 12, 48);
  public vehicleSpawns: { pos: THREE.Vector3; yaw: number; type: 'car' | 'jeep' | 'pickup' | 'motorcycle' | 'buggy' }[] = [];
  public targets: TrainingTarget[] = [];
  public config: TrainingTargetConfig = {
    movingEnabled: true,
    speedMult: 1.0,
    showTrajectory: true,
  };
  public stats: TrainingStats = this.freshStats();

  private impactDots: THREE.Mesh[] = [];
  private impactCursor = 0;
  private readonly MAX_IMPACT_DOTS = 140;
  private dotGeo = new THREE.SphereGeometry(0.06, 6, 6);
  private dotMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  private arcLine: THREE.Line;
  private arcGeo: THREE.BufferGeometry;
  private radiusRing: THREE.Mesh;
  private built = false;
  private savedAABBs: number = -1;
  private bodyMatBase = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.25 });
  private headMatBase = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.55, metalness: 0.2 });

  constructor() {
    this.group.visible = false;
    this.arcGeo = new THREE.BufferGeometry();
    const arcMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 });
    this.arcLine = new THREE.Line(this.arcGeo, arcMat);
    this.arcLine.frustumCulled = false;
    this.arcLine.visible = false;
    this.group.add(this.arcLine);

    const ringGeo = new THREE.RingGeometry(5.6, 6.0, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.radiusRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
    );
    this.radiusRing.visible = false;
    this.group.add(this.radiusRing);
  }

  private freshStats(): TrainingStats {
    return {
      shotsFired: 0,
      shotsHit: 0,
      headshots: 0,
      totalDamage: 0,
      lastTargetDist: 0,
      lastReloadSec: 0,
      lastReactionMs: 0,
      avgReactionMs: 0,
      reactionSamples: 0,
      targetsDown: 0,
      lastHitLabel: '',
    };
  }

  public resetStats(): void {
    this.stats = this.freshStats();
    for (const d of this.impactDots) d.visible = false;
    this.impactCursor = 0;
  }

  public resetTargets(): void {
    const now = performance.now();
    for (const t of this.targets) {
      t.hp = t.maxHp;
      t.downTimer = 0;
      t.hitFlash = 0;
      t.group.rotation.x = 0;
      t.spawnedAtMs = now;
      t.firstHitRecorded = false;
    }
  }

  public buildIfNeeded(collision: CollisionWorld): void {
    if (this.built) return;
    this.built = true;

    const ox = this.origin.x;
    const oz = this.origin.z;
    // Choose a flat elevation comfortably above surrounding terrain so grass never clips through concrete
    let maxH = 6.0;
    for (let dx = -70; dx <= 70; dx += 35) {
      for (let dz = -100; dz <= 80; dz += 45) {
        maxH = Math.max(maxH, getTerrainHeight(ox + dx, oz + dz));
      }
    }
    const baseY = Math.min(24, maxH + 1.4);
    this.origin.y = baseY;
    this.spawnPoint.set(ox, baseY, oz + 46.5);

    const concMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92 });
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x2f3640, roughness: 0.95 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x85583a, roughness: 0.85 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.65 });

    // Main shooting range deck (150m x 195m)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(150, 4.0, 195), concMat);
    deck.position.set(ox, baseY - 2.0, oz - 10);
    deck.receiveShadow = true;
    this.group.add(deck);

    // Track lane overlay (West side — Vehicle Practice & Obstacle Course)
    const track = new THREE.Mesh(new THREE.BoxGeometry(44, 0.08, 165), asphaltMat);
    track.position.set(ox - 48, baseY + 0.02, oz - 10);
    track.receiveShadow = true;
    this.group.add(track);

    // Slalom cones on vehicle course
    const coneGeo = new THREE.ConeGeometry(0.4, 1.0, 8);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 });
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Mesh(coneGeo, coneMat);
      c.position.set(ox - 48 + (i % 2 === 0 ? -7 : 7), baseY + 0.5, oz - 65 + i * 16);
      c.castShadow = true;
      this.group.add(c);
    }

    // Firing line pavilion / weapon testing building (open-sky shelter pushed behind spawn!)
    const pavilionBackY = baseY + 2.2;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(56, 0.45, 9), wallMat);
    roof.position.set(ox, baseY + 5.6, oz + 58.5);
    roof.castShadow = true;
    this.group.add(roof);
    for (const i of [-24, -12, 12, 24]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 5.6, 0.55), accentMat);
      pillar.position.set(ox + i, baseY + 2.8, oz + 54.5);
      this.group.add(pillar);
    }
    // Firing benches
    for (let i = -18; i <= 18; i += 9) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.95, 1.2), woodMat);
      bench.position.set(ox + i, baseY + 0.48, oz + 44.5);
      bench.castShadow = true;
      this.group.add(bench);
    }

    // Recoil & Spray-Pattern Wall (15m right of firing line — records bullet impact dots!)
    const sprayWall = new THREE.Mesh(new THREE.BoxGeometry(10, 4.2, 0.6), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.9 }));
    sprayWall.position.set(ox + 28, pavilionBackY, oz + 28);
    sprayWall.castShadow = true;
    sprayWall.receiveShadow = true;
    this.group.add(sprayWall);
    const spraySign = new THREE.Mesh(
      new THREE.PlaneGeometry(5.0, 1.1),
      new THREE.MeshBasicMaterial({ map: makeSignTexture('SPRAY WALL 15M') })
    );
    spraySign.position.set(ox + 28, baseY + 4.8, oz + 28.4);
    this.group.add(spraySign);

    // Grenade Practice Pit (East zone with concentric painted distance rings)
    const gCenter = new THREE.Vector3(ox + 48, baseY + 0.05, oz + 12);
    for (const [r, col] of [[3, 0xef4444], [6.5, 0xf59e0b], [11, 0x38bdf8]] as const) {
      const rg = new THREE.RingGeometry(r - 0.3, r, 32);
      rg.rotateX(-Math.PI / 2);
      const rm = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
      rm.position.copy(gCenter);
      this.group.add(rm);
    }
    const gSign = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 1.2),
      new THREE.MeshBasicMaterial({ map: makeSignTexture('GRENADE PIT', '#1e293b', '#f97316') })
    );
    gSign.position.set(ox + 48, baseY + 3.0, oz - 1);
    this.group.add(gSign);

    // Distance lane markers & backstop berm wall at 150m
    const laneZ: [number, string][] = [
      [oz + 28, '15M'],
      [oz + 18, '25M'],
      [oz - 7,  '50M'],
      [oz - 32, '75M'],
      [oz - 57, '100M'],
      [oz - 96, '150M'],
    ];
    for (const [lz, lbl] of laneZ) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(50, 0.05, 0.45), accentMat);
      stripe.position.set(ox, baseY + 0.03, lz);
      this.group.add(stripe);
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 0.8),
        new THREE.MeshBasicMaterial({ map: makeSignTexture(lbl) })
      );
      sign.position.set(ox - 24, baseY + 1.5, lz);
      this.group.add(sign);
    }
    const backstop = new THREE.Mesh(new THREE.BoxGeometry(66, 8.0, 2.0), wallMat);
    backstop.position.set(ox, baseY + 4.0, oz - 103);
    backstop.receiveShadow = true;
    this.group.add(backstop);

    // Spawn 11 realistic shooting practice targets across Close / Medium / Long lanes!
    const defs: Array<{ x: number; z: number; label: string; range: number; moving: boolean; amp: number; speed: number; hp: number }> = [
      // Close-range static & strafe
      { x: ox - 12, z: oz + 28, label: '15M', range: 15, moving: false, amp: 0, speed: 0, hp: 100 },
      { x: ox - 4,  z: oz + 28, label: '15M', range: 15, moving: false, amp: 0, speed: 0, hp: 100 },
      { x: ox + 4,  z: oz + 18, label: '25M', range: 25, moving: true,  amp: 5.5, speed: 1.6, hp: 100 },
      { x: ox + 12, z: oz + 18, label: '25M', range: 25, moving: false, amp: 0, speed: 0, hp: 100 },
      // Medium-range static & moving rails
      { x: ox - 14, z: oz - 7,  label: '50M', range: 50, moving: false, amp: 0, speed: 0, hp: 100 },
      { x: ox,      z: oz - 7,  label: '50M', range: 50, moving: true,  amp: 8.5, speed: 1.45, hp: 100 },
      { x: ox + 14, z: oz - 7,  label: '50M', range: 50, moving: true,  amp: 6.5, speed: 1.9, hp: 100 },
      { x: ox - 8,  z: oz - 32, label: '75M', range: 75, moving: true,  amp: 9.0, speed: 1.2, hp: 100 },
      { x: ox + 10, z: oz - 32, label: '75M', range: 75, moving: false, amp: 0, speed: 0, hp: 100 },
      // Long-range Sniper & Headshot plates
      { x: ox - 10, z: oz - 57, label: '100M', range: 100, moving: true, amp: 10.0, speed: 0.9, hp: 100 },
      { x: ox + 6,  z: oz - 96, label: '150M', range: 150, moving: false, amp: 0, speed: 0, hp: 100 },
    ];

    defs.forEach((d, idx) => {
      const g = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.0, 0.16), wallMat);
      post.position.y = 0.5;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.15, 0.12), this.bodyMatBase.clone());
      body.position.y = 1.15;
      body.castShadow = true;
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.14, 16), this.headMatBase.clone());
      head.rotation.x = Math.PI / 2;
      head.position.y = 1.98;
      head.castShadow = true;
      g.add(post, body, head);
      g.position.set(d.x, baseY, d.z);
      this.group.add(g);

      this.targets.push({
        id: idx,
        group: g,
        bodyMesh: body,
        headMesh: head,
        basePos: new THREE.Vector3(d.x, baseY, d.z),
        pos: new THREE.Vector3(d.x, baseY, d.z),
        hp: d.hp,
        maxHp: d.hp,
        distanceLabel: d.label,
        rangeMeters: d.range,
        moving: d.moving,
        moveAmp: d.amp,
        moveSpeed: d.speed,
        phase: idx * 1.1,
        hitFlash: 0,
        downTimer: 0,
        spawnedAtMs: performance.now(),
        firstHitRecorded: false,
      });
    });

    // Pool of persistent bullet-impact dots for spray pattern visualization
    for (let i = 0; i < this.MAX_IMPACT_DOTS; i++) {
      const dot = new THREE.Mesh(this.dotGeo, this.dotMat);
      dot.visible = false;
      this.group.add(dot);
      this.impactDots.push(dot);
    }

    // Vehicle practice spawn lineup
    this.vehicleSpawns = [
      { pos: new THREE.Vector3(ox - 36, baseY, oz + 36), yaw: Math.PI, type: 'car' },
      { pos: new THREE.Vector3(ox - 44, baseY, oz + 36), yaw: Math.PI, type: 'jeep' },
      { pos: new THREE.Vector3(ox - 52, baseY, oz + 36), yaw: Math.PI, type: 'pickup' },
      { pos: new THREE.Vector3(ox - 60, baseY, oz + 36), yaw: Math.PI, type: 'motorcycle' },
      { pos: new THREE.Vector3(ox - 40, baseY, oz + 46), yaw: Math.PI, type: 'buggy' },
    ];

    // Add real collision AABBs once (walkable deck + spray wall + backstop)
    if (this.savedAABBs < 0) {
      collision.addAABB({
        minX: ox - 75, maxX: ox + 75,
        minY: baseY - 4.0, maxY: baseY,
        minZ: oz - 107.5, maxZ: oz + 87.5,
        walkable: true,
        tag: 'floor',
      });
      collision.addAABB({
        minX: ox + 23, maxX: ox + 33,
        minY: baseY, maxY: baseY + 4.3,
        minZ: oz + 27.6, maxZ: oz + 28.4,
        walkable: false,
        tag: 'wall',
      });
      collision.addAABB({
        minX: ox - 33, maxX: ox + 33,
        minY: baseY, maxY: baseY + 8.0,
        minZ: oz - 104, maxZ: oz - 102,
        walkable: false,
        tag: 'wall',
      });
      this.savedAABBs = 1;
    }
  }

  public setActive(on: boolean, collision: CollisionWorld): void {
    if (on) {
      this.buildIfNeeded(collision);
      this.resetStats();
      this.resetTargets();
    }
    this.active = on;
    this.group.visible = on;
    if (!on) {
      this.arcLine.visible = false;
      this.radiusRing.visible = false;
    }
  }

  public recordImpact(point: THREE.Vector3): void {
    if (!this.active || this.impactDots.length === 0) return;
    const dot = this.impactDots[this.impactCursor % this.MAX_IMPACT_DOTS];
    this.impactCursor++;
    dot.position.copy(point);
    dot.visible = true;
  }

  public updateTrajectoryArc(origin: THREE.Vector3, dir: THREE.Vector3, show: boolean, kind: 'frag' | 'smoke' | 'stun' = 'frag'): void {
    if (!this.active || !show || !this.config.showTrajectory) {
      this.arcLine.visible = false;
      this.radiusRing.visible = false;
      return;
    }
    const pts: THREE.Vector3[] = [];
    const vel = dir.clone().normalize().multiplyScalar(kind === 'smoke' ? 20 : 23);
    vel.y += 6.2;
    const p = origin.clone();
    const dt = 0.06;
    const groundY = this.origin.y + 0.08;
    for (let i = 0; i < 48; i++) {
      pts.push(p.clone());
      vel.y -= GRAVITY * 0.72 * dt;
      p.addScaledVector(vel, dt);
      if (p.y <= groundY) {
        p.y = groundY;
        pts.push(p.clone());
        break;
      }
    }
    this.arcGeo.setFromPoints(pts);
    this.arcLine.visible = pts.length > 1;
    const end = pts[pts.length - 1];
    this.radiusRing.position.set(end.x, groundY + 0.03, end.z);
    const scale = kind === 'smoke' ? 1.25 : 1.0;
    this.radiusRing.scale.setScalar(scale);
    (this.radiusRing.material as THREE.MeshBasicMaterial).color.setHex(
      kind === 'smoke' ? 0x38bdf8 : kind === 'stun' ? 0xfacc15 : 0xf97316
    );
    this.radiusRing.visible = true;
  }

  public raycastTarget(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number
  ): { hit: boolean; distance: number; target: TrainingTarget | null; headshot: boolean; point: THREE.Vector3 } {
    let bestDist = maxDist;
    let bestTarget: TrainingTarget | null = null;
    let bestHead = false;
    const bestPt = new THREE.Vector3();

    for (const t of this.targets) {
      if (t.downTimer > 0) continue;
      // Check headshot cylinder/sphere centered at (pos.x, pos.y + 1.98, pos.z)
      const headCenter = new THREE.Vector3(t.pos.x, t.pos.y + 1.98, t.pos.z);
      const ocH = headCenter.clone().sub(origin);
      const tProjH = ocH.dot(dir);
      if (tProjH > 0 && tProjH < bestDist) {
        const perpSq = ocH.lengthSq() - tProjH * tProjH;
        if (perpSq <= 0.30 * 0.30) {
          bestDist = tProjH;
          bestTarget = t;
          bestHead = true;
          bestPt.copy(origin).addScaledVector(dir, tProjH);
          continue;
        }
      }
      // Check torso box approximation centered at (pos.x, pos.y + 1.15, pos.z)
      const bodyCenter = new THREE.Vector3(t.pos.x, t.pos.y + 1.15, t.pos.z);
      const ocB = bodyCenter.clone().sub(origin);
      const tProjB = ocB.dot(dir);
      if (tProjB > 0 && tProjB < bestDist) {
        const hitPt = origin.clone().addScaledVector(dir, tProjB);
        if (
          Math.abs(hitPt.x - bodyCenter.x) <= 0.44 &&
          Math.abs(hitPt.y - bodyCenter.y) <= 0.62 &&
          Math.abs(hitPt.z - bodyCenter.z) <= 0.25
        ) {
          bestDist = tProjB;
          bestTarget = t;
          bestHead = false;
          bestPt.copy(hitPt);
        }
      }
    }

    return { hit: !!bestTarget, distance: bestDist, target: bestTarget, headshot: bestHead, point: bestPt };
  }

  public applyHit(target: TrainingTarget, damage: number, headshot: boolean, distance: number): { downed: boolean; reactionMs: number } {
    target.hitFlash = 0.22;
    target.hp = Math.max(0, target.hp - damage);
    this.stats.shotsHit++;
    if (headshot) this.stats.headshots++;
    this.stats.totalDamage += Math.round(damage);
    this.stats.lastTargetDist = Math.round(distance);
    this.stats.lastHitLabel = `${Math.round(damage)} DMG${headshot ? ' (HEADSHOT)' : ''} • ${Math.round(distance)}M`;

    let reactionMs = 0;
    if (!target.firstHitRecorded) {
      target.firstHitRecorded = true;
      reactionMs = Math.max(40, Math.round(performance.now() - target.spawnedAtMs));
      this.stats.lastReactionMs = reactionMs;
      this.stats.reactionSamples++;
      this.stats.avgReactionMs = Math.round(
        ((this.stats.avgReactionMs * (this.stats.reactionSamples - 1)) + reactionMs) / this.stats.reactionSamples
      );
    }

    let downed = false;
    if (target.hp <= 0) {
      downed = true;
      target.downTimer = 2.6;
      this.stats.targetsDown++;
    }
    return { downed, reactionMs };
  }

  public update(dt: number, elapsed: number): void {
    if (!this.active) return;
    for (const t of this.targets) {
      if (t.moving && this.config.movingEnabled && t.downTimer <= 0) {
        t.pos.x = t.basePos.x + Math.sin(elapsed * t.moveSpeed * this.config.speedMult + t.phase) * t.moveAmp;
        t.group.position.x = t.pos.x;
      }
      if (t.hitFlash > 0) {
        t.hitFlash = Math.max(0, t.hitFlash - dt);
        (t.bodyMesh.material as THREE.MeshStandardMaterial).emissive.setHex(t.hitFlash > 0 ? 0xf97316 : 0x000000);
        (t.bodyMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = t.hitFlash > 0 ? 0.9 : 0;
      }
      if (t.downTimer > 0) {
        t.downTimer -= dt;
        t.group.rotation.x = THREE.MathUtils.lerp(t.group.rotation.x, -Math.PI / 2, Math.min(1, dt * 12));
        if (t.downTimer <= 0) {
          t.hp = t.maxHp;
          t.firstHitRecorded = false;
          t.spawnedAtMs = performance.now();
        }
      } else {
        t.group.rotation.x = THREE.MathUtils.lerp(t.group.rotation.x, 0, Math.min(1, dt * 8));
      }
    }
  }
}
