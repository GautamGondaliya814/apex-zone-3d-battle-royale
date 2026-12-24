import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type WeaponModelKey =
  | 'assault-rifle'
  | 'sniper-rifle'
  | 'pump-shotgun'
  | 'submachine-gun'
  | 'pistol'
  | 'revolver'
  | 'hand-grenade'
  | 'combat-knife'
  | 'rocket-launcher';

export type WeaponAssetLibrary = Record<WeaponModelKey, THREE.Group>;

const MODEL_FILES: WeaponModelKey[] = [
  'assault-rifle',
  'sniper-rifle',
  'pump-shotgun',
  'submachine-gun',
  'pistol',
  'revolver',
  'hand-grenade',
  'combat-knife',
  'rocket-launcher',
];

let cachedWeapons: WeaponAssetLibrary | null = null;
let loadPromise: Promise<WeaponAssetLibrary> | null = null;
const readyListeners: Array<(lib: WeaponAssetLibrary) => void> = [];

export function getWeaponAssets(): WeaponAssetLibrary | null {
  return cachedWeapons;
}

export function onWeaponAssetsReady(cb: (lib: WeaponAssetLibrary) => void): void {
  if (cachedWeapons) {
    cb(cachedWeapons);
    return;
  }
  readyListeners.push(cb);
}

// Optimize PBR metallic/roughness response for crisp reflections under RoomEnvironment + sunlight
function tuneWeaponMaterials(root: THREE.Object3D): void {
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mat) => {
        if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = mat as THREE.MeshStandardMaterial;
          sm.envMapIntensity = 1.48;
          if (sm.metalness > 0.45) {
            sm.roughness = Math.min(sm.roughness, 0.36);
          }
          if (sm.map) {
            sm.map.anisotropy = 8;
          }
          if (sm.normalMap) {
            sm.normalMap.anisotropy = 8;
          }
        }
      });
    }
  });
}

export function preloadWeaponAssets(): Promise<WeaponAssetLibrary> {
  if (cachedWeapons) return Promise.resolve(cachedWeapons);
  if (loadPromise) return loadPromise;

  const loader = new GLTFLoader();
  loadPromise = Promise.all(
    MODEL_FILES.map((key) =>
      loader.loadAsync(`./models/weapons/${key}.glb`).then((gltf) => {
        const scene = gltf.scene;
        tuneWeaponMaterials(scene);
        return [key, scene] as const;
      })
    )
  ).then((entries) => {
    const lib = {} as WeaponAssetLibrary;
    for (const [key, scene] of entries) {
      lib[key] = scene;
    }
    cachedWeapons = lib;
    readyListeners.forEach((cb) => cb(lib));
    readyListeners.length = 0;
    return lib;
  });

  return loadPromise;
}

export function clearWeaponCache(): void {
  cachedWeapons = null;
  loadPromise = null;
}
