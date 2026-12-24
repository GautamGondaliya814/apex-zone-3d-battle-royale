import * as THREE from 'three';
import { WEAPONS } from './constants';
import { WeaponAttachments, WeaponId } from './types';
import { WEAPON_SKINS, WeaponSkinId } from './progression';
import {
  WeaponAssetLibrary,
  WeaponModelKey,
  getWeaponAssets,
  onWeaponAssetsReady,
} from './weaponLibrary';

export interface WeaponVisual {
  group: THREE.Group;
  muzzlePoint: THREE.Object3D;
  muzzleFlash: THREE.Group;
  attachGroup: THREE.Group;
  gripOffset: THREE.Vector3;
  foregripOffset: THREE.Vector3;
  setAttachments: (att: WeaponAttachments) => void;
  setSkin: (skinId: WeaponSkinId) => void;
  updateAnimation: (recoilKick: number, reloadProgress: number) => void;
  isSuppressed: boolean;
}

interface WeaponModelSpec {
  key: WeaponModelKey;
  scale: number;
  offsetY: number;
  muzzleZ: number;
  muzzleY: number;
  opticY: number;
  opticZ: number;
  magY: number;
  magZ: number;
  gripRailY: number;
  gripRailZ: number;
  gripHand: [number, number, number];
  foregripHand: [number, number, number];
  flashScale: number;
  allowOptics: boolean;
  allowMuzzle: boolean;
  allowGrip: boolean;
  allowExtMag: boolean;
  tint?: Partial<Record<string, number>>;
}

// Calibrated directly from vertex-level CC BY 4.0 GLB bounds (rotated Y=PI so muzzle faces -Z!)
const MODEL_SPECS: Record<WeaponId, WeaponModelSpec> = {
  m416: {
    key: 'assault-rifle',
    scale: 1.0,
    offsetY: -0.17,
    muzzleZ: -0.468,
    muzzleY: 0.065,
    opticY: 0.088,
    opticZ: -0.02,
    magY: -0.165,
    magZ: -0.042,
    gripRailY: 0.036,
    gripRailZ: -0.22,
    gripHand: [0, -0.06, 0.14],
    foregripHand: [0, -0.01, -0.2],
    flashScale: 1.0,
    allowOptics: true,
    allowMuzzle: true,
    allowGrip: true,
    allowExtMag: true,
    tint: { Polymer_Tan: 0x333942, Anodized_Black: 0x1e2228 },
  },
  akm: {
    key: 'assault-rifle',
    scale: 1.04,
    offsetY: -0.17,
    muzzleZ: -0.487,
    muzzleY: 0.068,
    opticY: 0.091,
    opticZ: -0.015,
    magY: -0.172,
    magZ: -0.044,
    gripRailY: 0.037,
    gripRailZ: -0.23,
    gripHand: [0, -0.065, 0.15],
    foregripHand: [0, -0.01, -0.21],
    flashScale: 1.25,
    allowOptics: true,
    allowMuzzle: true,
    allowGrip: true,
    allowExtMag: true,
    tint: { Polymer_Tan: 0x7c4824, Polymer_Black: 0x5f3518, Anodized_Black: 0x252a30 },
  },
  m249: {
    key: 'assault-rifle',
    scale: 1.16,
    offsetY: -0.175,
    muzzleZ: -0.542,
    muzzleY: 0.07,
    opticY: 0.098,
    opticZ: -0.02,
    magY: -0.195,
    magZ: -0.048,
    gripRailY: 0.035,
    gripRailZ: -0.26,
    gripHand: [0, -0.075, 0.16],
    foregripHand: [0, -0.015, -0.25],
    flashScale: 1.38,
    allowOptics: true,
    allowMuzzle: true,
    allowGrip: true,
    allowExtMag: true,
    tint: { Polymer_Tan: 0x45523b, Polymer_Black: 0x272d28, Anodized_Black: 0x2c333b },
  },
  kar98k: {
    key: 'sniper-rifle',
    scale: 0.94,
    offsetY: -0.13,
    muzzleZ: -0.642,
    muzzleY: 0.052,
    opticY: 0.076,
    opticZ: 0.02,
    magY: -0.05,
    magZ: -0.04,
    gripRailY: -0.02,
    gripRailZ: -0.22,
    gripHand: [0, -0.05, 0.2],
    foregripHand: [0, -0.025, -0.19],
    flashScale: 1.55,
    allowOptics: true,
    allowMuzzle: true,
    allowGrip: false,
    allowExtMag: false,
    tint: { Polymer_Tan: 0x734728 },
  },
  sks: {
    key: 'sniper-rifle',
    scale: 0.86,
    offsetY: -0.125,
    muzzleZ: -0.588,
    muzzleY: 0.048,
    opticY: 0.07,
    opticZ: 0.015,
    magY: -0.06,
    magZ: -0.05,
    gripRailY: -0.018,
    gripRailZ: -0.2,
    gripHand: [0, -0.048, 0.18],
    foregripHand: [0, -0.022, -0.18],
    flashScale: 1.25,
    allowOptics: true,
    allowMuzzle: true,
    allowGrip: false,
    allowExtMag: false,
    tint: { Polymer_Tan: 0x5c3e26, Gun_Steel: 0x2f353d },
  },
  s12k: {
    key: 'pump-shotgun',
    scale: 0.96,
    offsetY: -0.085,
    muzzleZ: -0.498,
    muzzleY: 0.052,
    opticY: 0.062,
    opticZ: 0.06,
    magY: -0.07,
    magZ: -0.05,
    gripRailY: -0.02,
    gripRailZ: -0.18,
    gripHand: [0, -0.045, 0.16],
    foregripHand: [0, -0.02, -0.16],
    flashScale: 1.75,
    allowOptics: true,
    allowMuzzle: true,
    allowGrip: false,
    allowExtMag: false,
  },
  ump45: {
    key: 'submachine-gun',
    scale: 0.96,
    offsetY: -0.145,
    muzzleZ: -0.342,
    muzzleY: 0.034,
    opticY: 0.085,
    opticZ: 0.02,
    magY: -0.135,
    magZ: -0.052,
    gripRailY: 0.01,
    gripRailZ: -0.14,
    gripHand: [0, -0.055, 0.08],
    foregripHand: [0, -0.02, -0.14],
    flashScale: 0.8,
    allowOptics: true,
    allowMuzzle: false,
    allowGrip: false,
    allowExtMag: true,
  },
  p92: {
    key: 'pistol',
    scale: 1.24,
    offsetY: -0.085,
    muzzleZ: -0.125,
    muzzleY: 0.044,
    opticY: 0.074,
    opticZ: 0.01,
    magY: -0.095,
    magZ: 0.08,
    gripRailY: -0.01,
    gripRailZ: -0.04,
    gripHand: [0, -0.05, 0.05],
    foregripHand: [0, -0.05, 0.04],
    flashScale: 0.65,
    allowOptics: true,
    allowMuzzle: true,
    allowGrip: false,
    allowExtMag: false,
  },
  revolver: {
    key: 'revolver',
    scale: 1.18,
    offsetY: -0.085,
    muzzleZ: -0.165,
    muzzleY: 0.05,
    opticY: 0.09,
    opticZ: -0.02,
    magY: -0.06,
    magZ: 0.04,
    gripRailY: 0,
    gripRailZ: 0,
    gripHand: [0, -0.055, 0.06],
    foregripHand: [0, -0.055, 0.04],
    flashScale: 0.85,
    allowOptics: false,
    allowMuzzle: false,
    allowGrip: false,
    allowExtMag: false,
  },
  knife: {
    key: 'combat-knife',
    scale: 1.25,
    offsetY: -0.02,
    muzzleZ: -0.22,
    muzzleY: 0.0,
    opticY: 0,
    opticZ: 0,
    magY: 0,
    magZ: 0,
    gripRailY: 0,
    gripRailZ: 0,
    gripHand: [0, 0, 0.1],
    foregripHand: [0, 0, 0.1],
    flashScale: 0,
    allowOptics: false,
    allowMuzzle: false,
    allowGrip: false,
    allowExtMag: false,
  },
  grenade: {
    key: 'hand-grenade',
    scale: 1.55,
    offsetY: -0.05,
    muzzleZ: -0.1,
    muzzleY: 0.0,
    opticY: 0,
    opticZ: 0,
    magY: 0,
    magZ: 0,
    gripRailY: 0,
    gripRailZ: 0,
    gripHand: [0, 0, 0.02],
    foregripHand: [0, 0, 0.02],
    flashScale: 0,
    allowOptics: false,
    allowMuzzle: false,
    allowGrip: false,
    allowExtMag: false,
  },
  smoke: {
    key: 'hand-grenade',
    scale: 1.55,
    offsetY: -0.05,
    muzzleZ: -0.1,
    muzzleY: 0.0,
    opticY: 0,
    opticZ: 0,
    magY: 0,
    magZ: 0,
    gripRailY: 0,
    gripRailZ: 0,
    gripHand: [0, 0, 0.02],
    foregripHand: [0, 0, 0.02],
    flashScale: 0,
    allowOptics: false,
    allowMuzzle: false,
    allowGrip: false,
    allowExtMag: false,
    tint: { Olive_Paint: 0x64748b, Gun_Dark: 0x0ea5e9 },
  },
};

// Shared attachment materials (zero redundant allocations across 20 weapons!)
const attMetal = new THREE.MeshStandardMaterial({ color: 0x1d2128, roughness: 0.36, metalness: 0.78 });
const attMatte = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.68, metalness: 0.25 });
const attPolymer = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.62, metalness: 0.15 });
const attGlassBlue = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.08, metalness: 0.88, transparent: true, opacity: 0.55 });
const attGlassRed = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 1.6, roughness: 0.15, transparent: true, opacity: 0.75 });
const attReticleGreen = new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide });

function buildOpticMesh(scope: WeaponAttachments['scope']): THREE.Group {
  const g = new THREE.Group();
  if (scope === 'iron') return g;

  // Picatinny rail riser mount
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.016, 0.055), attMetal);
  g.add(base);

  if (scope === 'reddot') {
    const hoodL = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.034, 0.036), attMetal);
    hoodL.position.set(-0.016, 0.024, 0);
    const hoodR = hoodL.clone();
    hoodR.position.x = 0.016;
    const hoodT = new THREE.Mesh(new THREE.BoxGeometry(0.037, 0.005, 0.036), attMetal);
    hoodT.position.set(0, 0.04, 0);
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.027, 0.026), attGlassBlue);
    lens.position.set(0, 0.024, -0.005);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 6, 6), attGlassRed);
    dot.position.set(0, 0.024, -0.004);
    g.add(hoodL, hoodR, hoodT, lens, dot);
  } else if (scope === 'holo') {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, 0.056), attMatte);
    frame.position.set(0, 0.028, 0);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.032, 0.028), attGlassBlue);
    front.position.set(0, 0.028, 0.029);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.006, 0.0085, 14), attReticleGreen);
    ring.position.set(0, 0.028, 0.03);
    g.add(frame, front, ring);
  } else if (scope === '2x' || scope === '3x' || scope === '4x') {
    const len = scope === '2x' ? 0.095 : scope === '3x' ? 0.12 : 0.145;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, len, 14), attMetal);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.03, 0);
    const frontBell = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.019, 0.036, 14), attMatte);
    frontBell.rotation.x = Math.PI / 2;
    frontBell.position.set(0, 0.03, -len / 2 - 0.012);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.021, 14), attGlassBlue);
    lens.position.set(0, 0.03, -len / 2 - 0.031);
    lens.rotation.y = Math.PI;
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.014, 10), attMatte);
    turret.position.set(0, 0.052, 0.01);
    g.add(tube, frontBell, lens, turret);
  } else {
    // 6x / 8x Precision Sniper Scope
    const len = scope === '8x' ? 0.25 : 0.21;
    const ring1 = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.024, 0.016), attMetal);
    ring1.position.set(0, 0.018, -0.045);
    const ring2 = ring1.clone();
    ring2.position.z = 0.045;
    const mainTube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, len, 16), attMetal);
    mainTube.rotation.x = Math.PI / 2;
    mainTube.position.set(0, 0.036, 0);
    const objBell = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.018, 0.068, 16), attMatte);
    objBell.rotation.x = Math.PI / 2;
    objBell.position.set(0, 0.036, -len / 2 - 0.015);
    const eyeBell = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.018, 0.05, 16), attMatte);
    eyeBell.rotation.x = Math.PI / 2;
    eyeBell.position.set(0, 0.036, len / 2 + 0.015);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.025, 16), attGlassBlue);
    lens.position.set(0, 0.036, -len / 2 - 0.05);
    lens.rotation.y = Math.PI;
    const tTop = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.022, 10), attMatte);
    tTop.position.set(0, 0.058, 0);
    const tSide = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.022, 10), attMatte);
    tSide.rotation.z = Math.PI / 2;
    tSide.position.set(0.024, 0.036, 0);
    g.add(ring1, ring2, mainTube, objBell, eyeBell, lens, tTop, tSide);
  }
  return g;
}

function buildMuzzleFlash(scale: number): THREE.Group {
  const g = new THREE.Group();
  g.visible = false;
  if (scale <= 0) return g;

  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xfffbe6,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0xff9b26,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Tapered forward ballistic flame jet
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.052 * scale, 0.36 * scale, 7), outerMat);
  cone.rotation.x = -Math.PI / 2;
  cone.position.z = -0.17 * scale;
  g.add(cone);

  const inner = new THREE.Mesh(new THREE.ConeGeometry(0.026 * scale, 0.19 * scale, 6), coreMat);
  inner.rotation.x = -Math.PI / 2;
  inner.position.z = -0.08 * scale;
  g.add(inner);

  // White-hot barrel exit spark bulb
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.028 * scale, 6, 5), coreMat);
  bulb.position.z = -0.02 * scale;
  g.add(bulb);

  // 6-petal asymmetric muzzle brake gas vents
  const petalGeo = new THREE.ConeGeometry(0.018 * scale, 0.15 * scale, 5);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const p = new THREE.Mesh(petalGeo, i % 2 === 0 ? outerMat : coreMat);
    p.rotation.z = -a;
    const rad = (i % 2 === 0 ? 0.068 : 0.048) * scale;
    p.position.set(Math.sin(a) * rad, Math.cos(a) * rad, -0.018 * scale);
    p.scale.y = i % 2 === 0 ? 1.15 : 0.78;
    g.add(p);
  }
  return g;
}

function buildWeaponGlbInstance(
  lib: WeaponAssetLibrary,
  id: WeaponId,
  spec: WeaponModelSpec
): {
  modelRoot: THREE.Group;
  magNode: THREE.Object3D | null;
  actionNode: THREE.Object3D | null;
  builtinScope: THREE.Object3D | null;
  baseMagPos: THREE.Vector3;
  baseActionPos: THREE.Vector3;
  actionKind: 'slide' | 'bolt' | 'pump' | 'charging' | 'none';
} {
  const src = lib[spec.key];
  const cloned = src.clone(true);
  // Rotate so muzzle faces -Z forward (matching player/weaponAnchor convention)
  cloned.rotation.y = Math.PI;
  cloned.scale.setScalar(spec.scale);
  cloned.position.y = spec.offsetY * spec.scale;

  // Apply realistic material variants per weapon ID without sharing mutated material references
  if (spec.tint) {
    cloned.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        const mapMat = (m: THREE.Material) => {
          const tintHex = spec.tint![m.name];
          if (tintHex !== undefined && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const copy = (m as THREE.MeshStandardMaterial).clone();
            copy.color.setHex(tintHex);
            return copy;
          }
          return m;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(mapMat) : mapMat(mesh.material);
      }
    });
  }

  let magNode: THREE.Object3D | null = null;
  let actionNode: THREE.Object3D | null = null;
  let builtinScope: THREE.Object3D | null = null;
  let actionKind: 'slide' | 'bolt' | 'pump' | 'charging' | 'none' = 'none';

  cloned.traverse((o) => {
    if (o.name === 'Magazine') magNode = o;
    else if (o.name === 'Scope') builtinScope = o;
    else if (o.name === 'Slide') { actionNode = o; actionKind = 'slide'; }
    else if (o.name === 'Bolt') { actionNode = o; actionKind = 'bolt'; }
    else if (o.name === 'Pump') { actionNode = o; actionKind = 'pump'; }
    else if (o.name === 'Charging_Handle') { actionNode = o; actionKind = 'charging'; }
  });

  // Hide built-in sniper scope if we mount dynamic scopes per inventory attachments
  const baseMagPos = magNode ? (magNode as THREE.Object3D).position.clone() : new THREE.Vector3();
  const baseActionPos = actionNode ? (actionNode as THREE.Object3D).position.clone() : new THREE.Vector3();
  void id;

  return { modelRoot: cloned, magNode, actionNode, builtinScope, baseMagPos, baseActionPos, actionKind };
}

export function createWeaponMesh(id: WeaponId): WeaponVisual {
  const spec = MODEL_SPECS[id] ?? MODEL_SPECS.m416;
  const group = new THREE.Group();
  const modelSlot = new THREE.Group();
  const attachGroup = new THREE.Group();
  group.add(modelSlot, attachGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, spec.muzzleY, spec.muzzleZ);
  group.add(muzzlePoint);

  const muzzleFlash = buildMuzzleFlash(spec.flashScale);
  muzzleFlash.position.set(0, spec.muzzleY, spec.muzzleZ);
  group.add(muzzleFlash);

  let magNode: THREE.Object3D | null = null;
  let actionNode: THREE.Object3D | null = null;
  let builtinScope: THREE.Object3D | null = null;
  let baseMagPos = new THREE.Vector3();
  let baseActionPos = new THREE.Vector3();
  let actionKind: 'slide' | 'bolt' | 'pump' | 'charging' | 'none' = 'none';
  let currentAtt: WeaponAttachments = {
    scope: id === 'kar98k' ? '6x' : id === 'sks' ? '4x' : 'iron',
    suppressor: false,
    extendedMag: false,
    compensator: false,
    grip: id === 'ump45' ? 'vertical' : 'none',
  };

  let currentSkin: WeaponSkinId = 'default';
  const applySkin = (skinId: WeaponSkinId) => {
    currentSkin = skinId;
    const def = WEAPON_SKINS.find((s) => s.id === skinId);
    if (!def) return;
    modelSlot.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        const applyMat = (m: THREE.Material) => {
          if (!(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return m;
          const copy = (m as THREE.MeshStandardMaterial).clone();
          if (skinId !== 'default') {
            copy.color.setHex(def.hex);
            copy.metalness = def.metalness;
            copy.roughness = def.roughness;
          }
          return copy;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(applyMat) : applyMat(mesh.material);
      }
    });
  };

  const visual: WeaponVisual = {
    group,
    muzzlePoint,
    muzzleFlash,
    attachGroup,
    gripOffset: new THREE.Vector3(...spec.gripHand),
    foregripOffset: new THREE.Vector3(...spec.foregripHand),
    isSuppressed: false,
    setSkin(skinId: WeaponSkinId) {
      applySkin(skinId);
    },
    setAttachments(att: WeaponAttachments) {
      currentAtt = { ...att };
      visual.isSuppressed = !!att.suppressor;

      // Clear previous attachment meshes
      while (attachGroup.children.length > 0) {
        attachGroup.remove(attachGroup.children[0]);
      }

      // Toggle built-in scope on sniper-rifle GLB when using iron or custom optic
      if (builtinScope) {
        builtinScope.visible = att.scope === '6x' || att.scope === '8x';
      }

      // Mount 3D optic sight cleanly on top rail (skip duplicate if built-in scope is shown)
      if (spec.allowOptics && att.scope !== 'iron' && !(builtinScope && builtinScope.visible)) {
        const optic = buildOpticMesh(att.scope);
        optic.position.set(0, spec.opticY, spec.opticZ);
        attachGroup.add(optic);
      }

      // Mount 3D Suppressor or Compensator directly onto exact barrel tip (overlapping threads cleanly!)
      let muzzleTipZ = spec.muzzleZ;
      if (spec.allowMuzzle && att.suppressor) {
        const suppLen = id === 'p92' ? 0.135 : 0.19;
        const suppRad = id === 's12k' ? 0.023 : 0.0175;
        const can = new THREE.Mesh(new THREE.CylinderGeometry(suppRad, suppRad, suppLen, 14), attMatte);
        can.rotation.x = Math.PI / 2;
        can.position.set(0, spec.muzzleY, spec.muzzleZ - suppLen / 2 + 0.028);
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(suppRad * 1.16, suppRad * 1.16, 0.028, 12), attMetal);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, spec.muzzleY, spec.muzzleZ + 0.018);
        attachGroup.add(can, collar);
        muzzleTipZ = spec.muzzleZ - suppLen + 0.028;
      } else if (spec.allowMuzzle && att.compensator) {
        const comp = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.024, 0.052), attMetal);
        comp.position.set(0, spec.muzzleY, spec.muzzleZ - 0.01);
        attachGroup.add(comp);
        muzzleTipZ = spec.muzzleZ - 0.036;
      }

      muzzlePoint.position.set(0, spec.muzzleY, muzzleTipZ);
      muzzleFlash.position.set(0, spec.muzzleY, muzzleTipZ);
      muzzleFlash.scale.setScalar(att.suppressor ? 0.35 : 1.0);

      // Extended magazine sleeve parented directly onto the real Magazine node so it moves during reload!
      if (magNode) {
        const prevExt = magNode.getObjectByName('__ext_mag__');
        if (prevExt) magNode.remove(prevExt);
        if (spec.allowExtMag && att.extendedMag) {
          const ext = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.088, 0.058), attPolymer);
          ext.name = '__ext_mag__';
          // In raw GLB Magazine local space, bottom tip is y = -0.19 (AR) or -0.15 (SMG)
          ext.position.set(0, id === 'ump45' ? -0.18 : -0.215, 0.02);
          ext.rotation.x = -0.26;
          magNode.add(ext);
        }
      }

      // Tactical vertical / angled grip snapped directly onto lower handguard rail
      if (spec.allowGrip && att.grip && att.grip !== 'none') {
        if (att.grip === 'vertical') {
          const mount = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.014, 0.034), attMetal);
          mount.position.set(0, spec.gripRailY, spec.gripRailZ);
          const vg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.013, 0.095, 10), attPolymer);
          vg.position.set(0, spec.gripRailY - 0.048, spec.gripRailZ);
          attachGroup.add(mount, vg);
        } else {
          const ag = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.032, 0.082), attPolymer);
          ag.position.set(0, spec.gripRailY - 0.012, spec.gripRailZ);
          ag.rotation.x = 0.42;
          attachGroup.add(ag);
        }
      }
    },
    updateAnimation(recoilKick: number, reloadProgress: number) {
      // Real detachable magazine drop/insert during reload
      if (magNode) {
        if (reloadProgress > 0) {
          const drop = Math.sin(reloadProgress * Math.PI);
          magNode.position.set(baseMagPos.x, baseMagPos.y - drop * 0.19, baseMagPos.z + drop * 0.02);
        } else {
          magNode.position.copy(baseMagPos);
        }
      }
      // Real bolt / slide / pump / charging handle blowback on shot + rack on reload
      if (actionNode) {
        const rack = reloadProgress > 0.72 ? Math.sin(((reloadProgress - 0.72) / 0.28) * Math.PI) : 0;
        const kick = Math.max(recoilKick, rack);
        const travel = actionKind === 'pump' ? 0.11 : actionKind === 'bolt' ? 0.08 : 0.055;
        // Note: inside the GLB rotated Y=PI, rearward away from muzzle is -Z in local GLB space!
        actionNode.position.set(baseActionPos.x, baseActionPos.y, baseActionPos.z - kick * travel);
      }
    },
  };

  const mountFromLib = (lib: WeaponAssetLibrary) => {
    const inst = buildWeaponGlbInstance(lib, id, spec);
    modelSlot.clear();
    modelSlot.add(inst.modelRoot);
    magNode = inst.magNode;
    actionNode = inst.actionNode;
    builtinScope = inst.builtinScope;
    baseMagPos = inst.baseMagPos;
    baseActionPos = inst.baseActionPos;
    actionKind = inst.actionKind;
    visual.setAttachments(currentAtt);
    if (currentSkin !== 'default') applySkin(currentSkin);
  };

  const cached = getWeaponAssets();
  if (cached) {
    mountFromLib(cached);
  } else {
    onWeaponAssetsReady((lib) => {
      mountFromLib(lib);
    });
  }

  return visual;
}

// Detailed 3D ground weapon model used inside houses, on tables, and on floors (zero boxy placeholders!)
export function createGroundWeaponMesh(id: WeaponId): THREE.Group {
  const g = new THREE.Group();
  const def = WEAPONS[id];
  const spec = MODEL_SPECS[id] ?? MODEL_SPECS.m416;
  const holder = new THREE.Group();
  g.add(holder);

  const mount = (lib: WeaponAssetLibrary) => {
    const inst = buildWeaponGlbInstance(lib, id, spec);
    // Lay naturally flat on its side slightly tilted up so the silhouette reads cleanly from overhead & eye level
    inst.modelRoot.rotation.z = id === 'grenade' || id === 'smoke' ? 0 : Math.PI * 0.44;
    inst.modelRoot.position.y = id === 'grenade' || id === 'smoke' ? -0.02 : 0.08;
    const lootScale = def.category === 'pistol' || def.category === 'grenade' || def.category === 'melee' ? 1.45 : 1.18;
    holder.scale.setScalar(lootScale);
    holder.clear();
    holder.add(inst.modelRoot);
  };

  const cached = getWeaponAssets();
  if (cached) {
    mount(cached);
  } else {
    onWeaponAssetsReady(mount);
  }
  return g;
}
