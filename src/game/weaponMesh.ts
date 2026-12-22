import * as THREE from 'three';
import { WEAPONS } from './constants';
import { WeaponId } from './types';

export interface WeaponVisual {
  group: THREE.Group;
  muzzlePoint: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
}

export function createWeaponMesh(id: WeaponId): WeaponVisual {
  const group = new THREE.Group();
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x252a30, roughness: 0.42, metalness: 0.72 });
  const gunmetal = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.48, metalness: 0.65 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.75 });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.65, metalness: 0.2 });
  const olive = new THREE.MeshStandardMaterial({ color: 0x3c5234, roughness: 0.72 });

  let muzzleZ = -0.62;
  let muzzleY = 0.04;

  if (id === 'm416') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.1, 0.44), polymer);
    body.position.set(0, 0.02, -0.05);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.36, 8), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.035, -0.44);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.18, 0.075), darkMetal);
    mag.position.set(0, -0.1, -0.11);
    mag.rotation.x = 0.22;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.095, 0.2), polymer);
    stock.position.set(0, 0.005, 0.24);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.055), polymer);
    grip.position.set(0, -0.075, 0.09);
    grip.rotation.x = -0.25;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.024, 0.22), darkMetal);
    rail.position.set(0, 0.082, -0.04);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.055), gunmetal);
    sight.position.set(0, 0.105, 0.01);
    group.add(body, barrel, mag, stock, grip, rail, sight);
    muzzleZ = -0.64;
  } else if (id === 'akm') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.105, 0.42), darkMetal);
    body.position.set(0, 0.02, -0.03);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.075, 0.22), wood);
    handguard.position.set(0, 0.025, -0.28);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.34, 8), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.035, -0.49);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.22, 0.08), darkMetal);
    mag.position.set(0, -0.11, -0.12);
    mag.rotation.x = 0.38;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.1, 0.24), wood);
    stock.position.set(0, -0.005, 0.26);
    stock.rotation.x = -0.08;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.055), wood);
    grip.position.set(0, -0.075, 0.1);
    grip.rotation.x = -0.28;
    group.add(body, handguard, barrel, mag, stock, grip);
    muzzleZ = -0.67;
  } else if (id === 'kar98k') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.085, 0.78), wood);
    stock.position.set(0, 0, 0.02);
    const butt = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.12, 0.16), wood);
    butt.position.set(0, -0.025, 0.42);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.018, 0.68, 8), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.038, -0.48);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.26, 10), gunmetal);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.105, -0.05);
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.12), darkMetal);
    mount.position.set(0, 0.07, -0.03);
    group.add(stock, butt, barrel, scope, mount);
    muzzleZ = -0.84;
  } else if (id === 's12k') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.115, 0.42), darkMetal);
    body.position.set(0, 0.02, -0.02);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.36, 8), gunmetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.035, -0.38);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.18, 0.1), darkMetal);
    mag.position.set(0, -0.1, -0.11);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.1, 0.22), polymer);
    stock.position.set(0, 0, 0.25);
    group.add(body, barrel, mag, stock);
    muzzleZ = -0.58;
  } else if (id === 'ump45') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.11, 0.34), polymer);
    body.position.set(0, 0.02, -0.04);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.016, 0.18, 8), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.032, -0.28);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.2, 0.055), polymer);
    mag.position.set(0, -0.11, -0.09);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.075, 0.2), polymer);
    stock.position.set(0, 0.02, 0.2);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.032, 0.045), darkMetal);
    sight.position.set(0, 0.095, 0);
    group.add(body, barrel, mag, stock, sight);
    muzzleZ = -0.39;
  } else if (id === 'p92') {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.062, 0.22), gunmetal);
    slide.position.set(0, 0.04, -0.08);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.11, 0.058), polymer);
    grip.position.set(0, -0.035, 0);
    grip.rotation.x = -0.18;
    group.add(slide, grip);
    muzzleZ = -0.22;
    muzzleY = 0.045;
  } else {
    // Grenade
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), olive);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.045, 8), darkMetal);
    cap.position.set(0, 0.072, 0);
    group.add(body, cap);
    muzzleZ = -0.12;
  }

  // Enable subtle shadow casting on weapon parts
  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
    }
  });

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, muzzleY, muzzleZ);
  group.add(muzzlePoint);

  const flashGeo = new THREE.ConeGeometry(0.075, 0.28, 6);
  flashGeo.rotateX(-Math.PI / 2);
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
  muzzleFlash.position.set(0, muzzleY, muzzleZ - 0.12);
  muzzleFlash.visible = false;
  group.add(muzzleFlash);

  // Scale up slightly for readable third-person silhouette
  const def = WEAPONS[id];
  const scale = def.category === 'pistol' || def.category === 'grenade' ? 1.15 : 1.05;
  group.scale.setScalar(scale);

  return { group, muzzlePoint, muzzleFlash };
}
