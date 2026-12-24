import * as THREE from 'three';

export type ImpactMaterialKind = 'concrete' | 'brick' | 'wood' | 'metal' | 'glass' | 'vehicle' | 'dirt' | 'blood' | 'spark';

interface Tracer {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  dir: THREE.Vector3;
  totalLen: number;
  streakLen: number;
  life: number;
  maxLife: number;
}

interface ShellCasing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  groundY: number;
  life: number;
  bounced: boolean;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  grow: number;
  shared: boolean;
}

interface Shockwave {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

export class EffectsManager {
  public group = new THREE.Group();
  private tracers: Tracer[] = [];
  private shells: ShellCasing[] = [];
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private bulletHoles: THREE.Mesh[] = [];
  private holeCursor = 0;
  private readonly MAX_BULLET_HOLES = 96;

  // Shared GPU geometries & materials (ZERO per-bullet material allocation leaks!)
  private sphereGeo = new THREE.SphereGeometry(0.11, 6, 5);
  private chipGeo = new THREE.BoxGeometry(0.055, 0.04, 0.02);
  private tracerGeo = new THREE.CylinderGeometry(0.0042, 0.0095, 1.0, 5, 1, true);
  private shellGeo = new THREE.CylinderGeometry(0.0075, 0.0075, 0.042, 6);
  private shellMat = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.24, metalness: 0.94 });
  private ringGeo = new THREE.RingGeometry(0.5, 0.95, 24);
  private holeGeo = new THREE.CircleGeometry(0.055, 10);

  private holeMats = {
    concrete: new THREE.MeshBasicMaterial({ color: 0x26282b, transparent: true, opacity: 0.78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    brick: new THREE.MeshBasicMaterial({ color: 0x3b221b, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    wood: new THREE.MeshBasicMaterial({ color: 0x2e1f12, transparent: true, opacity: 0.84, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    metal: new THREE.MeshBasicMaterial({ color: 0x15181c, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
  };

  private matBlood = new THREE.MeshBasicMaterial({ color: 0xb91c1c, transparent: true, opacity: 0.9 });
  private matSpark = new THREE.MeshBasicMaterial({ color: 0xffd56a, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false });
  private matDirt = new THREE.MeshBasicMaterial({ color: 0x7c6e58, transparent: true, opacity: 0.88 });
  private matConcreteDust = new THREE.MeshBasicMaterial({ color: 0xb8bcc2, transparent: true, opacity: 0.5, depthWrite: false });
  private matBrickChip = new THREE.MeshBasicMaterial({ color: 0x9c4c3a, transparent: true, opacity: 0.9 });
  private matWoodChip = new THREE.MeshBasicMaterial({ color: 0x8b5a2b, transparent: true, opacity: 0.92 });
  private matGlassShard = new THREE.MeshBasicMaterial({ color: 0xd0eefc, transparent: true, opacity: 0.75 });
  private matSmoke = new THREE.MeshBasicMaterial({ color: 0xd1d5db, transparent: true, opacity: 0.28, depthWrite: false });
  private tracerMats = new Map<number, THREE.MeshBasicMaterial>();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  public spawnBulletHole(pos: THREE.Vector3, outNormal: THREE.Vector3, matKind: ImpactMaterialKind = 'concrete'): void {
    // Glass shatters cleanly instead of holding a black bullet hole decal
    if (matKind === 'glass') return;
    if (this.bulletHoles.length < this.MAX_BULLET_HOLES) {
      const m = new THREE.Mesh(this.holeGeo, this.holeMats.concrete);
      this.group.add(m);
      this.bulletHoles.push(m);
    }
    const hole = this.bulletHoles[this.holeCursor % this.bulletHoles.length];
    this.holeCursor++;
    hole.material =
      matKind === 'wood' ? this.holeMats.wood :
      matKind === 'brick' ? this.holeMats.brick :
      matKind === 'metal' || matKind === 'vehicle' ? this.holeMats.metal :
      this.holeMats.concrete;
    const n = outNormal.clone().normalize();
    hole.position.copy(pos).addScaledVector(n, 0.025);
    hole.lookAt(hole.position.clone().add(n));
    hole.scale.setScalar(matKind === 'metal' ? 0.65 + Math.random() * 0.28 : 0.8 + Math.random() * 0.42);
    hole.rotation.z = Math.random() * Math.PI * 2;
    hole.visible = true;
  }

  /**
   * Realistic thin, tapered additive ballistic tracer streak traveling straight from barrel muzzle toward impact.
   */
  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3, color = 0xffe099): void {
    const delta = new THREE.Vector3().subVectors(end, start);
    const totalLen = delta.length();
    if (totalLen < 0.35) return;
    const dir = delta.divideScalar(totalLen);

    let mat = this.tracerMats.get(color);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.tracerMats.set(color, mat);
    }

    const streakLen = Math.min(totalLen, 5.8);
    const mesh = new THREE.Mesh(this.tracerGeo, mat);
    mesh.scale.set(1, streakLen, 1);
    mesh.quaternion.setFromUnitVectors(this.upVec, dir);
    mesh.position.copy(start).addScaledVector(dir, streakLen * 0.5);
    this.group.add(mesh);

    const speed = 280; // crisp high-velocity ballistic streak (~280 m/s visual)
    const maxLife = Math.max(0.055, Math.min(0.26, totalLen / speed));
    this.tracers.push({
      mesh,
      start: start.clone(),
      end: end.clone(),
      dir,
      totalLen,
      streakLen,
      life: maxLife,
      maxLife,
    });
  }

  public spawnShellCasing(origin: THREE.Vector3, rightDir: THREE.Vector3, groundY: number): void {
    const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    mesh.position.copy(origin);
    this.group.add(mesh);
    const vel = rightDir
      .clone()
      .multiplyScalar(2.4 + Math.random() * 1.4)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.7, 1.9 + Math.random() * 0.9, (Math.random() - 0.5) * 0.7));
    this.shells.push({
      mesh,
      vel,
      spin: new THREE.Vector3(16 + Math.random() * 12, 9 + Math.random() * 10, 12),
      groundY: groundY + 0.02,
      life: 1.8,
      bounced: false,
    });
    if (this.shells.length > 40) {
      const old = this.shells.shift()!;
      this.group.remove(old.mesh);
    }
  }

  public spawnImpact(pos: THREE.Vector3, kind: 'blood' | 'spark' | 'dirt'): void {
    this.spawnImpactByMaterial(pos, new THREE.Vector3(0, 1, 0), kind);
  }

  /**
   * Surface-accurate impact bursts: dust clouds, wood splinters, brick chips, icy glass shards, and metallic ricochet sparks.
   */
  public spawnImpactByMaterial(pos: THREE.Vector3, normal: THREE.Vector3, kind: ImpactMaterialKind): void {
    const n = normal.lengthSq() > 0.01 ? normal.clone().normalize() : new THREE.Vector3(0, 1, 0);

    if (kind === 'blood') {
      for (let i = 0; i < 6; i++) {
        const mesh = new THREE.Mesh(this.sphereGeo, this.matBlood);
        mesh.position.copy(pos);
        mesh.scale.setScalar(0.55 + Math.random() * 0.55);
        const vel = new THREE.Vector3((Math.random() - 0.5) * 6, 1.8 + Math.random() * 3.5, (Math.random() - 0.5) * 6);
        this.group.add(mesh);
        this.particles.push({ mesh, vel, life: 0.3 + Math.random() * 0.2, maxLife: 0.45, gravity: 14, grow: -0.5, shared: true });
      }
      return;
    }

    if (kind === 'metal' || kind === 'vehicle' || kind === 'spark') {
      // Bright fast directional ricochet sparks
      for (let i = 0; i < 7; i++) {
        const mesh = new THREE.Mesh(this.chipGeo, this.matSpark);
        mesh.position.copy(pos);
        mesh.scale.set(0.45, 0.45, 1.8);
        const vel = n.clone().multiplyScalar(3.5 + Math.random() * 5.5).add(
          new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 3.2, (Math.random() - 0.5) * 6)
        );
        this.group.add(mesh);
        this.particles.push({ mesh, vel, life: 0.16 + Math.random() * 0.14, maxLife: 0.28, gravity: 14, grow: -0.8, shared: true });
      }
      return;
    }

    if (kind === 'glass') {
      for (let i = 0; i < 8; i++) {
        const mesh = new THREE.Mesh(this.chipGeo, this.matGlassShard);
        mesh.position.copy(pos);
        mesh.scale.set(0.9 + Math.random() * 0.8, 0.9 + Math.random() * 0.6, 0.3);
        const vel = n.clone().multiplyScalar(2.0 + Math.random() * 3.5).add(
          new THREE.Vector3((Math.random() - 0.5) * 5, 1 + Math.random() * 3, (Math.random() - 0.5) * 5)
        );
        this.group.add(mesh);
        this.particles.push({ mesh, vel, life: 0.4 + Math.random() * 0.25, maxLife: 0.6, gravity: 16, grow: 0, shared: true });
      }
      return;
    }

    if (kind === 'wood') {
      for (let i = 0; i < 6; i++) {
        const mesh = new THREE.Mesh(this.chipGeo, this.matWoodChip);
        mesh.position.copy(pos);
        mesh.scale.set(0.6, 0.4, 1.7 + Math.random());
        const vel = n.clone().multiplyScalar(2.2 + Math.random() * 3.5).add(
          new THREE.Vector3((Math.random() - 0.5) * 5, 1.5 + Math.random() * 3, (Math.random() - 0.5) * 5)
        );
        this.group.add(mesh);
        this.particles.push({ mesh, vel, life: 0.35 + Math.random() * 0.22, maxLife: 0.5, gravity: 16, grow: -0.2, shared: true });
      }
      return;
    }

    // Concrete, Brick, or Dirt: dust puff + directional masonry/soil chips
    const chipMat = kind === 'brick' ? this.matBrickChip : this.matDirt;
    for (let i = 0; i < 5; i++) {
      const mesh = new THREE.Mesh(this.chipGeo, chipMat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(0.75 + Math.random() * 0.65);
      const vel = n.clone().multiplyScalar(1.8 + Math.random() * 3.2).add(
        new THREE.Vector3((Math.random() - 0.5) * 4.5, 1.8 + Math.random() * 3.2, (Math.random() - 0.5) * 4.5)
      );
      this.group.add(mesh);
      this.particles.push({ mesh, vel, life: 0.34 + Math.random() * 0.2, maxLife: 0.5, gravity: 16, grow: -0.3, shared: true });
    }
    const dust = new THREE.Mesh(this.sphereGeo, this.matConcreteDust);
    dust.position.copy(pos).addScaledVector(n, 0.08);
    dust.scale.setScalar(1.1);
    this.group.add(dust);
    this.particles.push({
      mesh: dust,
      vel: n.clone().multiplyScalar(1.2).add(new THREE.Vector3(0, 0.9, 0)),
      life: 0.38,
      maxLife: 0.38,
      gravity: -0.4,
      grow: 2.6,
      shared: true,
    });
  }

  public spawnExplosion(pos: THREE.Vector3): void {
    const fireColors = [0xffea8a, 0xff8c24, 0xd93611, 0x3b3733];
    for (let i = 0; i < 28; i++) {
      const isSmoke = i >= 16;
      const mat = new THREE.MeshBasicMaterial({
        color: isSmoke ? fireColors[3] : fireColors[i % 3],
        transparent: true,
        opacity: isSmoke ? 0.68 : 0.95,
      });
      const mesh = new THREE.Mesh(this.sphereGeo, mat);
      mesh.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.5, (Math.random() - 0.5) * 1.4));
      const baseScale = isSmoke ? 2.8 + Math.random() * 2.5 : 2.0 + Math.random() * 2.4;
      mesh.scale.setScalar(baseScale);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * (isSmoke ? 9 : 18),
        (isSmoke ? 5 : 9) + Math.random() * 11,
        (Math.random() - 0.5) * (isSmoke ? 9 : 18)
      );
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vel,
        life: isSmoke ? 1.5 + Math.random() * 0.9 : 0.55 + Math.random() * 0.35,
        maxLife: isSmoke ? 2.2 : 0.8,
        gravity: isSmoke ? -1.8 : 10,
        grow: isSmoke ? 2.6 : 1.5,
        shared: false,
      });
    }

    const rMat = new THREE.MeshBasicMaterial({
      color: 0xffc86b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, rMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, pos.y + 0.2, pos.z);
    this.group.add(ring);
    this.shockwaves.push({ mesh: ring, life: 0.45, maxLife: 0.45, maxScale: 13 });
  }

  public spawnSmokePuff(pos: THREE.Vector3): void {
    const mesh = new THREE.Mesh(this.sphereGeo, this.matSmoke);
    mesh.position.copy(pos);
    mesh.scale.setScalar(0.45);
    this.group.add(mesh);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.9, 1.35, (Math.random() - 0.5) * 0.9),
      life: 0.38,
      maxLife: 0.38,
      gravity: -0.5,
      grow: 2.0,
      shared: true,
    });
  }

  public update(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.group.remove(tr.mesh);
        this.tracers.splice(i, 1);
      } else {
        // Animate streak flying smoothly from barrel muzzle toward impact point!
        const t = 1 - tr.life / tr.maxLife;
        const travelDist = Math.max(0, tr.totalLen - tr.streakLen);
        const curOffset = tr.streakLen * 0.5 + travelDist * t;
        tr.mesh.position.copy(tr.start).addScaledVector(tr.dir, curOffset);
      }
    }

    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.life -= dt;
      if (sh.life <= 0) {
        this.group.remove(sh.mesh);
        this.shells.splice(i, 1);
        continue;
      }
      sh.vel.y -= 18 * dt;
      sh.mesh.position.addScaledVector(sh.vel, dt);
      if (sh.mesh.position.y < sh.groundY) {
        sh.mesh.position.y = sh.groundY;
        sh.vel.y = sh.bounced ? 0 : Math.abs(sh.vel.y) * 0.38;
        sh.vel.x *= 0.52;
        sh.vel.z *= 0.52;
        sh.spin.multiplyScalar(0.35);
        sh.bounced = true;
      }
      sh.mesh.rotation.x += sh.spin.x * dt;
      sh.mesh.rotation.y += sh.spin.y * dt;
      sh.mesh.rotation.z += sh.spin.z * dt;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        if (!p.shared) (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        const s = Math.max(0.05, p.mesh.scale.x + p.grow * dt);
        p.mesh.scale.setScalar(s);
        if (!p.shared) {
          (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (p.life / p.maxLife) * 0.9);
        }
      }
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.group.remove(sw.mesh);
        (sw.mesh.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
      } else {
        const t = 1 - sw.life / sw.maxLife;
        sw.mesh.scale.setScalar(1 + t * sw.maxScale);
        (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
      }
    }
  }

  public clear(): void {
    this.tracers.forEach((t) => this.group.remove(t.mesh));
    this.shells.forEach((sh) => this.group.remove(sh.mesh));
    this.particles.forEach((p) => {
      this.group.remove(p.mesh);
      if (!p.shared) (p.mesh.material as THREE.Material).dispose();
    });
    this.shockwaves.forEach((s) => {
      this.group.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
    });
    this.bulletHoles.forEach((h) => { h.visible = false; });
    this.holeCursor = 0;
    this.tracers.length = 0;
    this.shells.length = 0;
    this.particles.length = 0;
    this.shockwaves.length = 0;
  }
}
