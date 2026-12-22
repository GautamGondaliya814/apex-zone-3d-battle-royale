import * as THREE from 'three';
import { VehicleType } from './types';

export interface VehicleVisual {
  group: THREE.Group;
  wheels: THREE.Object3D[];
}

export function createVehicleMesh(type: VehicleType, bodyColor: number): VehicleVisual {
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.24, metalness: 0.58 });
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x1b1f25, roughness: 0.62, metalness: 0.25 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.16, metalness: 0.92 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x263847, roughness: 0.08, metalness: 0.88, transparent: true, opacity: 0.78 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.92, metalness: 0.04 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xbec5cf, roughness: 0.28, metalness: 0.82 });
  const brakeMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.4 });
  const headlightMat = new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xfff2b2, emissiveIntensity: 0.9, roughness: 0.1 });
  const amberMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.45, roughness: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0xb91c1c, emissiveIntensity: 0.75, roughness: 0.18 });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 });

  // Detailed multi-spoke wheel with tire sidewall, alloy rim, 5 spokes, hubcap & brake caliper
  const makeWheel = (r: number, w: number, x: number, y: number, z: number, offroad = false) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);

    const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 20), tireMat);
    tire.rotation.z = Math.PI / 2;
    wg.add(tire);

    // Sidewall tread ring
    const tread = new THREE.Mesh(new THREE.TorusGeometry(r * 0.94, w * 0.18, 6, 18), tireMat);
    tread.rotation.y = Math.PI / 2;
    wg.add(tread);

    // Recessed rim lip
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.025, 16), rimMat);
    rim.rotation.z = Math.PI / 2;
    wg.add(rim);

    // Brake disc visible behind spokes
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.48, r * 0.48, w * 0.6, 14), darkTrimMat);
    disc.rotation.z = Math.PI / 2;
    wg.add(disc);

    // Alloy spokes
    const spokeCount = offroad ? 6 : 5;
    for (let s = 0; s < spokeCount; s++) {
      const a = (s / spokeCount) * Math.PI * 2;
      const sp = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, r * 0.54, r * 0.11), offroad ? darkTrimMat : chromeMat);
      sp.rotation.x = a;
      sp.position.y = Math.cos(a) * r * 0.24;
      sp.position.z = Math.sin(a) * r * 0.24;
      wg.add(sp);
    }

    // Center hub + caliper accent
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.18, r * 0.18, w + 0.06, 10), chromeMat);
    hub.rotation.z = Math.PI / 2;
    const cal = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, r * 0.25, r * 0.18), brakeMat);
    cal.position.set(x < 0 ? -0.02 : 0.02, r * 0.15, -r * 0.22);
    wg.add(hub, cal);

    wheels.push(wg);
    group.add(wg);
  };

  if (type === 'car') {
    // Lower skirt & rocker trim
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.2, 4.46), darkTrimMat);
    skirt.position.set(0, 0.34, 0);

    // Main sculpted lower body
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.52, 4.38), bodyMat);
    lowerBody.position.set(0, 0.66, 0);

    // Sloped front hood & rear trunk deck
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.18, 1.38), bodyMat);
    hood.position.set(0, 0.91, -1.42);
    hood.rotation.x = 0.09;

    const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.18, 0.96), bodyMat);
    trunk.position.set(0, 0.9, 1.68);
    trunk.rotation.x = -0.06;

    // Rounded greenhouse cabin with pillars
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.5, 1.95), glassMat);
    cabin.position.set(0, 1.22, 0.12);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.12, 1.88), bodyMat);
    roof.position.set(0, 1.49, 0.16);
    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.04, 1.92), darkTrimMat);
    roofTrim.position.set(0, 1.43, 0.16);

    // Slanted front windshield & rear glass
    const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.52, 0.08), glassMat);
    frontGlass.position.set(0, 1.22, -0.92);
    frontGlass.rotation.x = -0.58;
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.48, 0.08), glassMat);
    rearGlass.position.set(0, 1.21, 1.15);
    rearGlass.rotation.x = 0.52;

    // A / B / C window pillars
    for (const s of [-1, 1]) {
      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.11), darkTrimMat);
      bPillar.position.set(s * 0.83, 1.22, 0.12);
      // Side mirrors
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.14), bodyMat);
      mirror.position.set(s * 1.03, 0.99, -0.78);
      // Chrome door handles
      const handleF = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.18), chromeMat);
      handleF.position.set(s * 0.99, 0.82, -0.18);
      const handleR = handleF.clone();
      handleR.position.z = 0.72;
      // Flared wheel fender arches
      const archF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.92), bodyMat);
      archF.position.set(s * 0.97, 0.62, -1.35);
      const archR = archF.clone();
      archR.position.z = 1.35;
      group.add(bPillar, mirror, handleF, handleR, archF, archR);
    }

    // Front bumper, chrome grille, recessed headlights & amber turn signals
    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.28, 0.28), darkTrimMat);
    bumperF.position.set(0, 0.44, -2.22);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.22, 0.08), darkTrimMat);
    grille.position.set(0, 0.68, -2.21);
    const grilleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.26, 0.05), chromeMat);
    grilleFrame.position.set(0, 0.68, -2.19);
    const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.04), plateMat);
    plateF.position.set(0, 0.42, -2.37);

    // Rear bumper, taillights, license plate & dual exhaust tips
    const bumperR = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.26, 0.24), darkTrimMat);
    bumperR.position.set(0, 0.44, 2.21);
    const plateR = plateF.clone();
    plateR.position.z = 2.34;
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.15, 0.08), headlightMat);
      hl.position.set(s * 0.72, 0.74, -2.21);
      const blink = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.15, 0.08), amberMat);
      blink.position.set(s * 0.93, 0.74, -2.19);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.08), tailMat);
      tl.position.set(s * 0.72, 0.74, 2.2);
      const exh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.2, 10), chromeMat);
      exh.rotation.x = Math.PI / 2;
      exh.position.set(s * 0.56, 0.3, 2.26);
      group.add(hl, blink, tl, exh);
    }

    group.add(skirt, lowerBody, hood, trunk, cabin, roof, roofTrim, frontGlass, rearGlass, bumperF, grille, grilleFrame, plateF, bumperR, plateR);
    makeWheel(0.38, 0.26, -0.96, 0.38, -1.35);
    makeWheel(0.38, 0.26, 0.96, 0.38, -1.35);
    makeWheel(0.38, 0.26, -0.96, 0.38, 1.35);
    makeWheel(0.38, 0.26, 0.96, 0.38, 1.35);
  } else if (type === 'jeep') {
    // Rugged 4x4 chassis & rock sliders
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.72, 4.55), bodyMat);
    chassis.position.set(0, 0.88, 0);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.2, 1.32), bodyMat);
    hood.position.set(0, 1.24, -1.52);
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.36), darkTrimMat);
    vent.position.set(0, 1.35, -1.45);

    // Tall boxy offroad cabin
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.86, 3.05), bodyMat);
    cabin.position.set(0, 1.66, 0.45);
    const windows = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.52, 2.65), glassMat);
    windows.position.set(0, 1.72, 0.48);
    const ws = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.62, 0.09), glassMat);
    ws.position.set(0, 1.66, -1.04);
    ws.rotation.x = -0.22;

    // Steel roof rack with lightbar & mounted spare gear crate
    const rack = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.1, 2.65), darkTrimMat);
    rack.position.set(0, 2.13, 0.48);
    const lightbar = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.11, 0.14), headlightMat);
    lightbar.position.set(0, 2.16, -0.82);
    const jerryCan = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.28, 0.22), brakeMat);
    jerryCan.position.set(-0.55, 2.28, 0.72);
    const roofBox = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.24, 1.05), darkTrimMat);
    roofBox.position.set(0.35, 2.26, 0.68);

    // Heavy front steel bullbar bumper + tow hooks + fog lights
    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.28, 0.34), darkTrimMat);
    bumperF.position.set(0, 0.58, -2.35);
    const bullbar = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.38, 0.08), darkTrimMat);
    bullbar.position.set(0, 0.9, -2.42);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 0.09), darkTrimMat);
    grille.position.set(0, 0.96, -2.28);

    // Flared rugged fender arches + side step bars
    for (const s of [-1, 1]) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 1.9), darkTrimMat);
      step.position.set(s * 1.14, 0.48, 0.0);
      const flareF = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 1.1), darkTrimMat);
      flareF.position.set(s * 1.1, 0.88, -1.45);
      const flareR = flareF.clone();
      flareR.position.z = 1.45;
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.12), darkTrimMat);
      mirror.position.set(s * 1.12, 1.48, -0.82);
      const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 14), headlightMat);
      hl.rotation.x = Math.PI / 2;
      hl.position.set(s * 0.78, 0.98, -2.29);
      const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 12), amberMat);
      fog.rotation.x = Math.PI / 2;
      fog.position.set(s * 0.56, 0.6, -2.51);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.08), tailMat);
      tl.position.set(s * 0.84, 0.98, 2.28);
      group.add(step, flareF, flareR, mirror, hl, fog, tl);
    }

    // Rear swing-out spare tire
    const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.3, 18), tireMat);
    spare.rotation.x = Math.PI / 2;
    spare.position.set(0, 1.24, 2.42);
    const spareRim = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.33, 12), rimMat);
    spareRim.rotation.x = Math.PI / 2;
    spareRim.position.set(0, 1.24, 2.42);

    group.add(chassis, hood, vent, cabin, windows, ws, rack, lightbar, jerryCan, roofBox, bumperF, bullbar, grille, spare, spareRim);
    makeWheel(0.48, 0.34, -1.06, 0.48, -1.45, true);
    makeWheel(0.48, 0.34, 1.06, 0.48, -1.45, true);
    makeWheel(0.48, 0.34, -1.06, 0.48, 1.45, true);
    makeWheel(0.48, 0.34, 1.06, 0.48, 1.45, true);
  } else {
    // Detailed Sport/Cross Motorcycle
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.46, 1.48), darkTrimMat);
    frame.position.set(0, 0.68, 0);
    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 0.48), chromeMat);
    engine.position.set(0, 0.56, -0.05);
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.4, 8, 14), bodyMat);
    tank.rotation.x = Math.PI / 2;
    tank.scale.set(0.95, 1.0, 0.85);
    tank.position.set(0, 1.02, -0.25);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.82), darkTrimMat);
    seat.position.set(0, 0.94, 0.28);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.44), bodyMat);
    tail.position.set(0, 0.98, 0.78);
    tail.rotation.x = 0.24;

    // Dual fork tubes, front fender, handlebar grips & mirrors
    for (const s of [-1, 1]) {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.76, 8), chromeMat);
      fork.position.set(s * 0.13, 0.74, -0.78);
      fork.rotation.x = 0.34;
      const exh = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 0.82, 10), chromeMat);
      exh.rotation.x = Math.PI / 2 + 0.1;
      exh.position.set(s * 0.22, 0.54, 0.56);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.18, 8), darkTrimMat);
      grip.rotation.z = Math.PI / 2;
      grip.position.set(s * 0.4, 1.18, -0.58);
      group.add(fork, exh, grip);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.84, 8), chromeMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 1.18, -0.58);
    const fenderF = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.48), bodyMat);
    fenderF.position.set(0, 0.76, -0.92);
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 14), headlightMat);
    hl.rotation.x = Math.PI / 2;
    hl.position.set(0, 1.0, -0.78);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.06), tailMat);
    tl.position.set(0, 0.96, 1.0);

    group.add(frame, engine, tank, seat, tail, bar, fenderF, hl, tl);
    makeWheel(0.36, 0.16, 0, 0.36, -0.94);
    makeWheel(0.36, 0.18, 0, 0.36, 0.88);
  }

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return { group, wheels };
}
