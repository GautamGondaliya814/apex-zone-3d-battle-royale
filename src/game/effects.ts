import * as THREE from 'three';

interface Tracer {
  line: THREE.Line;
  life: number;
  maxLife: number;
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
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private sphereGeo = new THREE.SphereGeometry(0.14, 6, 5);
  private ringGeo = new THREE.RingGeometry(0.5, 0.95, 24);

  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3, color = 0xffe099): void {
    const geo = new THREE.BufferGeometry().setFromPoints([start.clone(), end.clone()]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
    const line = new THREE.Line(geo, mat);
    this.group.add(line);
    this.tracers.push({ line, life: 0.09, maxLife: 0.09 });
  }

  public spawnImpact(pos: THREE.Vector3, kind: 'blood' | 'spark' | 'dirt'): void {
    const color = kind === 'blood' ? 0xc22020 : kind === 'spark' ? 0xffcb66 : 0x7c6e58;
    const count = kind === 'blood' ? 6 : 5;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
      const mesh = new THREE.Mesh(this.sphereGeo, mat);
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
    const mat = new THREE.MeshBasicMaterial({ color: 0xd1d5db, transparent: true, opacity: 0.35 });
    const mesh = new THREE.Mesh(this.sphereGeo, mat);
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
        this.group.remove(tr.line);
        tr.line.geometry.dispose();
        (tr.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (tr.line.material as THREE.LineBasicMaterial).opacity = (tr.life / tr.maxLife) * 0.85;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        const s = Math.max(0.05, p.mesh.scale.x + p.grow * dt);
        p.mesh.scale.setScalar(s);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (p.life / p.maxLife) * 0.9);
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
      this.group.remove(t.line);
      t.line.geometry.dispose();
    });
    this.particles.forEach((p) => this.group.remove(p.mesh));
    this.shockwaves.forEach((s) => this.group.remove(s.mesh));
    this.tracers.length = 0;
    this.particles.length = 0;
    this.shockwaves.length = 0;
  }
}
