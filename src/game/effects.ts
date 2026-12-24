import * as THREE from 'three';

interface Tracer {
  mesh: THREE.Mesh;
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
  private readonly MAX_BULLET_HOLES = 64;
  private sphereGeo = new THREE.SphereGeometry(0.14, 6, 5);
  private tracerGeo = new THREE.CylinderGeometry(0.014, 0.014, 1.0, 5);
  private shellGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.042, 6);
  private shellMat = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.28, metalness: 0.92 });
  private ringGeo = new THREE.RingGeometry(0.5, 0.95, 24);
  private holeGeo = new THREE.CircleGeometry(0.06, 8);
  private holeMat = new THREE.MeshBasicMaterial({
    color: 0x111214,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  private matBlood = new THREE.MeshBasicMaterial({ color: 0xc22020, transparent: true, opacity: 0.92 });
  private matSpark = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.95 });
  private matDirt = new THREE.MeshBasicMaterial({ color: 0x7c6e58, transparent: true, opacity: 0.9 });
  private matSmoke = new THREE.MeshBasicMaterial({ color: 0xd1d5db, transparent: true, opacity: 0.34, depthWrite: false });
  private tracerMats = new Map<number, THREE.MeshBasicMaterial>();

  public spawnBulletHole(pos: THREE.Vector3, outNormal: THREE.Vector3): void {
    if (this.bulletHoles.length < this.MAX_BULLET_HOLES) {
      const m = new THREE.Mesh(this.holeGeo, this.holeMat);
      this.group.add(m);
      this.bulletHoles.push(m);
    }
    const hole = this.bulletHoles[this.holeCursor % this.bulletHoles.length];
    this.holeCursor++;
    const n = outNormal.clone().normalize();
    hole.position.copy(pos).addScaledVector(n, 0.028);
    hole.lookAt(hole.position.clone().add(n));
    hole.scale.setScalar(0.85 + Math.random() * 0.45);
    hole.rotation.z = Math.random() * Math.PI * 2;
    hole.visible = true;
  }

  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3, color = 0xffe099): void {
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    if (len < 0.2) return;
    let baseMat = this.tracerMats.get(color);
    if (!baseMat) {
      baseMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.88, depthWrite: false });
      this.tracerMats.set(color, baseMat);
    }
    const mesh = new THREE.Mesh(this.tracerGeo, baseMat.clone());
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.scale.set(1, Math.min(len, 22), 1);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    this.group.add(mesh);
    this.tracers.push({ mesh, life: 0.085, maxLife: 0.085 });
  }

  public spawnShellCasing(origin: THREE.Vector3, rightDir: THREE.Vector3, groundY: number): void {
    const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    mesh.position.copy(origin);
    this.group.add(mesh);
    const vel = rightDir
      .clone()
      .multiplyScalar(2.4 + Math.random() * 1.4)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 1.8 + Math.random() * 1.0, (Math.random() - 0.5) * 0.8));
    this.shells.push({
      mesh,
      vel,
      spin: new THREE.Vector3(14 + Math.random() * 12, 8 + Math.random() * 10, 10),
      groundY: groundY + 0.02,
      life: 1.6,
      bounced: false,
    });
    if (this.shells.length > 36) {
      const old = this.shells.shift()!;
      this.group.remove(old.mesh);
    }
  }

  public spawnImpact(pos: THREE.Vector3, kind: 'blood' | 'spark' | 'dirt'): void {
    const sharedMat = kind === 'blood' ? this.matBlood : kind === 'spark' ? this.matSpark : this.matDirt;
    const count = kind === 'blood' ? 6 : 5;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sphereGeo, sharedMat);
      mesh.position.copy(pos);
      const scale = kind === 'blood' ? 0.65 + Math.random() * 0.6 : 0.45 + Math.random() * 0.5;
      mesh.scale.setScalar(scale);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 7,
        2.2 + Math.random() * 4.5,
        (Math.random() - 0.5) * 7
      );
      this.group.add(mesh);
      this.particles.push({ mesh, vel, life: 0.35 + Math.random() * 0.25, maxLife: 0.55, gravity: 15, grow: -0.4 });
    }
  }

  public spawnExplosion(pos: THREE.Vector3): void {
    // Fireball burst
    const fireColors = [0xffea8a, 0xff8c24, 0xd93611, 0x3b3733];
    for (let i = 0; i < 28; i++) {
      const isSmoke = i >= 16;
      const mat = new THREE.MeshBasicMaterial({
        color: isSmoke ? fireColors[3] : fireColors[i % 3],
        transparent: true,
        opacity: isSmoke ? 0.7 : 0.95,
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
      });
    }

    // Ground shockwave ring
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xffc86b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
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
    mesh.scale.setScalar(0.8);
    this.group.add(mesh);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.4, 2.2, (Math.random() - 0.5) * 1.4),
      life: 0.55,
      maxLife: 0.55,
      gravity: -0.6,
      grow: 2.2,
    });
  }

  public update(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.group.remove(tr.mesh);
        (tr.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (tr.mesh.material as THREE.MeshBasicMaterial).opacity = (tr.life / tr.maxLife) * 0.88;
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
        sh.vel.y = sh.bounced ? 0 : Math.abs(sh.vel.y) * 0.36;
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
        if (p.mesh.material !== this.matBlood && p.mesh.material !== this.matSpark && p.mesh.material !== this.matDirt && p.mesh.material !== this.matSmoke) {
          (p.mesh.material as THREE.Material).dispose();
        }
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        const s = Math.max(0.05, p.mesh.scale.x + p.grow * dt);
        p.mesh.scale.setScalar(s);
        if (p.mesh.material !== this.matBlood && p.mesh.material !== this.matSpark && p.mesh.material !== this.matDirt && p.mesh.material !== this.matSmoke) {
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
    this.tracers.forEach((t) => {
      this.group.remove(t.mesh);
      (t.mesh.material as THREE.Material).dispose();
    });
    this.shells.forEach((sh) => this.group.remove(sh.mesh));
    this.particles.forEach((p) => this.group.remove(p.mesh));
    this.shockwaves.forEach((s) => this.group.remove(s.mesh));
    this.bulletHoles.forEach((h) => { h.visible = false; });
    this.holeCursor = 0;
    this.tracers.length = 0;
    this.shells.length = 0;
    this.particles.length = 0;
    this.shockwaves.length = 0;
  }
}
