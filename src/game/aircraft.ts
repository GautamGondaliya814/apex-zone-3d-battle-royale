import * as THREE from 'three';
import { DROP_ALTITUDE, WORLD_HALF } from './constants';

export class TransportAircraft {
  public group = new THREE.Group();
  public start = new THREE.Vector3();
  public end = new THREE.Vector3();
  public position = new THREE.Vector3();
  public dir = new THREE.Vector3(1, 0, 0);
  public yaw = 0;
  public progress = 0; // 0..1 across island
  public active = false;
  public speed = 38; // m/s across sky
  public windX = 1.6;
  public windZ = -0.9;

  private props: THREE.Object3D[] = [];
  private navBlinkTimer = 0;
  private navLightR: THREE.Mesh;
  private navLightG: THREE.Mesh;

  constructor() {
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.48, metalness: 0.55 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.55, metalness: 0.45 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.1, metalness: 0.9 });
    const propMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6, metalness: 0.5 });

    // Fuselage body
    const body = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 24, 16), hullMat);
    body.rotation.x = Math.PI / 2;
    this.group.add(body);

    // Nose cone & cockpit glass
    const nose = new THREE.Mesh(new THREE.ConeGeometry(2.8, 5.5, 16), hullMat);
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -14.7;
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.3, 2.4), glassMat);
    cockpit.position.set(0, 1.65, -12.6);
    cockpit.rotation.x = 0.25;
    this.group.add(nose, cockpit);

    // Tail ramp & tall vertical stabilizer
    const tail = new THREE.Mesh(new THREE.ConeGeometry(2.8, 7.5, 16), bellyMat);
    tail.rotation.x = Math.PI / 2;
    tail.position.z = 15.7;
    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.65, 7.2, 4.8), hullMat);
    vFin.position.set(0, 4.2, 13.8);
    const hFin = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.5, 3.4), hullMat);
    hFin.position.set(0, 2.0, 14.5);
    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.2, 4.8), stripeMat);
    accent.position.set(0, 6.2, 13.8);
    this.group.add(tail, vFin, hFin, accent);

    // High main wings
    const wing = new THREE.Mesh(new THREE.BoxGeometry(34, 0.65, 4.8), hullMat);
    wing.position.set(0, 2.15, -1.5);
    const wingStripeL = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.72, 4.9), stripeMat);
    wingStripeL.position.set(-12.5, 2.15, -1.5);
    const wingStripeR = wingStripeL.clone();
    wingStripeR.position.x = 12.5;
    this.group.add(wing, wingStripeL, wingStripeR);

    // 4 wing-mounted turboprop engines + spinning blades
    for (const ex of [-10.5, -5.5, 5.5, 10.5]) {
      const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.65, 4.4, 12), bellyMat);
      nacelle.rotation.x = Math.PI / 2;
      nacelle.position.set(ex, 1.55, -2.5);
      this.group.add(nacelle);

      const propGroup = new THREE.Group();
      propGroup.position.set(ex, 1.55, -4.85);
      const blade1 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.8, 0.1), propMat);
      const blade2 = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.22, 0.1), propMat);
      propGroup.add(blade1, blade2);
      this.props.push(propGroup);
      this.group.add(propGroup);
    }

    // Navigation wingtip lights
    this.navLightR = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    this.navLightR.position.set(-17.1, 2.2, -1.5);
    this.navLightG = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), new THREE.MeshBasicMaterial({ color: 0x22c55e }));
    this.navLightG.position.set(17.1, 2.2, -1.5);
    this.group.add(this.navLightR, this.navLightG);

    this.group.visible = false;
  }

  public startFlight(seed?: number): void {
    // Deterministic seeded PRNG when seed provided so ALL multiplayer clients share exact flight route!
    let s = (seed ?? Math.floor(Math.random() * 1_000_000_000)) >>> 0;
    const rng = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const angle = rng() * Math.PI * 2;
    const offsetAngle = angle + Math.PI / 2;
    const offsetDist = (rng() - 0.5) * 140;
    const ox = Math.cos(offsetAngle) * offsetDist;
    const oz = Math.sin(offsetAngle) * offsetDist;
    const halfSpan = WORLD_HALF * 0.92;
    this.windX = (rng() - 0.5) * 3.8;
    this.windZ = (rng() - 0.5) * 3.8;

    this.start.set(ox - Math.cos(angle) * halfSpan, DROP_ALTITUDE + 12, oz - Math.sin(angle) * halfSpan);
    this.end.set(ox + Math.cos(angle) * halfSpan, DROP_ALTITUDE + 12, oz + Math.sin(angle) * halfSpan);
    this.dir.subVectors(this.end, this.start).normalize();
    this.yaw = Math.atan2(-this.dir.x, -this.dir.z);
    this.progress = 0;
    this.position.copy(this.start);
    this.active = true;
    this.group.visible = true;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;
  }

  public update(dt: number): boolean {
    if (!this.active) return false;
    const totalLen = this.start.distanceTo(this.end);
    this.progress += (this.speed * dt) / Math.max(1, totalLen);
    if (this.progress >= 1) {
      this.progress = 1;
      this.active = false;
      this.group.visible = false;
      return true; // finished flight corridor
    }

    this.position.lerpVectors(this.start, this.end, this.progress);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    // Spin propellers
    for (let i = 0; i < this.props.length; i++) {
      this.props[i].rotation.z += dt * (28 + (i % 2) * 3);
    }

    // Blink nav beacons
    this.navBlinkTimer += dt;
    const blink = Math.sin(this.navBlinkTimer * 6.5) > 0;
    this.navLightR.visible = blink;
    this.navLightG.visible = blink;

    return false;
  }
}
