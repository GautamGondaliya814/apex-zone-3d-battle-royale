import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

export type BaseAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'jump'
  | 'fall'
  | 'land'
  | 'crouch'
  | 'crouch_walk'
  | 'prone'
  | 'crawl'
  | 'parachute'
  | 'vault'
  | 'climb'
  | 'vehicle'
  | 'death';

export type UpperAnimState =
  | 'none'
  | 'unarmed_idle'
  | 'aim'
  | 'shoot'
  | 'reload'
  | 'pickup'
  | 'switch'
  | 'grenade_throw'
  | 'healing'
  | 'hit_reaction';

export interface RpmAssetLibrary {
  maleModel: THREE.Group;
  femaleModel: THREE.Group;
  clips: {
    idle: THREE.AnimationClip;
    walk: THREE.AnimationClip;
    walkBack: THREE.AnimationClip;
    run: THREE.AnimationClip;
    runBack: THREE.AnimationClip;
    sprint: THREE.AnimationClip;
    jump: THREE.AnimationClip;
    fall: THREE.AnimationClip;
    crouchWalk: THREE.AnimationClip;
    crouchBack: THREE.AnimationClip;
    crouchStrafeLeft: THREE.AnimationClip;
    crouchStrafeRight: THREE.AnimationClip;
    strafeLeft: THREE.AnimationClip;
    strafeRight: THREE.AnimationClip;
    jogStrafeLeft: THREE.AnimationClip;
    jogStrafeRight: THREE.AnimationClip;
  };
  loaded: boolean;
}

let cachedRpm: RpmAssetLibrary | null = null;
let loadPromise: Promise<RpmAssetLibrary> | null = null;
const listeners: Array<(lib: RpmAssetLibrary) => void> = [];

export function getRpmAssets(): RpmAssetLibrary | null {
  return cachedRpm;
}

export function onRpmAssetsReady(cb: (lib: RpmAssetLibrary) => void): void {
  if (cachedRpm) {
    cb(cachedRpm);
    return;
  }
  listeners.push(cb);
}

// Strip horizontal root drift (X/Z) & center Hips at X=0, Z=0 so physics drives exact world position (zero offset/sliding!)
function sanitizeRpmClip(clip: THREE.AnimationClip, name: string): THREE.AnimationClip {
  const c = clip.clone();
  c.name = name;
  c.tracks = c.tracks.filter((tr) => {
    // Keep all bone quaternions + only Hips vertical position bob
    if (tr.name.endsWith('.scale')) return false;
    if (tr.name.endsWith('.position') && tr.name !== 'Hips.position') return false;
    return true;
  });
  for (const tr of c.tracks) {
    if (tr.name === 'Hips.position') {
      const vals = tr.values;
      for (let i = 0; i < vals.length; i += 3) {
        vals[i] = 0;
        vals[i + 2] = 0;
      }
    }
  }
  return c;
}

function tuneRpmMaterials(root: THREE.Object3D): void {
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
      const m = o as THREE.SkinnedMesh;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      const lowerName = (m.name || '').toLowerCase();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mat) => {
        if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = mat as THREE.MeshStandardMaterial;
          const mName = (sm.name || '').toLowerCase();
          const tag = `${lowerName} ${mName}`;
          if (tag.includes('eye') || tag.includes('cornea')) {
            sm.roughness = 0.06;
            sm.metalness = 0.05;
            sm.envMapIntensity = 1.85;
          } else if (tag.includes('head') || tag.includes('skin') || tag.includes('body') || tag.includes('hand')) {
            sm.roughness = 0.48;
            sm.metalness = 0.0;
            sm.envMapIntensity = 0.72;
          } else if (tag.includes('hair') || tag.includes('beard')) {
            sm.roughness = 0.76;
            sm.metalness = 0.06;
            sm.envMapIntensity = 0.85;
          } else if (tag.includes('footwear') || tag.includes('shoe') || tag.includes('boot')) {
            sm.roughness = 0.56;
            sm.metalness = 0.14;
            sm.envMapIntensity = 1.05;
          } else {
            sm.roughness = 0.86;
            sm.metalness = 0.02;
            sm.envMapIntensity = 0.82;
          }
          if (sm.map) sm.map.anisotropy = 4;
        }
      });
    }
  });
}

export function loadRpmAssets(): Promise<RpmAssetLibrary> {
  if (cachedRpm) return Promise.resolve(cachedRpm);
  if (loadPromise) return loadPromise;

  const loader = new GLTFLoader();
  loadPromise = Promise.all([
    loader.loadAsync('./models/rpm_male.glb'),
    loader.loadAsync('./models/rpm_female.glb'),
    loader.loadAsync('./animations/rpm/M_Standing_Idle_001.glb'),
    loader.loadAsync('./animations/rpm/M_Walk_001.glb'),
    loader.loadAsync('./animations/rpm/M_Walk_Backwards_001.glb'),
    loader.loadAsync('./animations/rpm/M_Jog_001.glb'),
    loader.loadAsync('./animations/rpm/M_Jog_Backwards_001.glb'),
    loader.loadAsync('./animations/rpm/M_Run_001.glb'),
    loader.loadAsync('./animations/rpm/M_Jog_Jump_001.glb'),
    loader.loadAsync('./animations/rpm/M_Falling_Idle_002.glb'),
    loader.loadAsync('./animations/rpm/M_Crouch_Walk_003.glb'),
    loader.loadAsync('./animations/rpm/M_CrouchedWalk_Backwards_002.glb'),
    loader.loadAsync('./animations/rpm/M_Crouch_Strafe_Left_002.glb'),
    loader.loadAsync('./animations/rpm/M_Crouch_Strafe_Right_002.glb'),
    loader.loadAsync('./animations/rpm/M_Walk_Strafe_Left_002.glb'),
    loader.loadAsync('./animations/rpm/M_Walk_Strafe_Right_002.glb'),
    loader.loadAsync('./animations/rpm/M_Jog_Strafe_Left_001.glb'),
    loader.loadAsync('./animations/rpm/M_Jog_Strafe_Right_001.glb'),
  ]).then(
    ([
      maleGltf,
      femaleGltf,
      idleG,
      walkG,
      walkBackG,
      jogG,
      jogBackG,
      runG,
      jumpG,
      fallG,
      crouchG,
      crouchBackG,
      crouchSLG,
      crouchSRG,
      strafeLG,
      strafeRG,
      jogSLG,
      jogSRG,
    ]) => {
      tuneRpmMaterials(maleGltf.scene);
      tuneRpmMaterials(femaleGltf.scene);

      cachedRpm = {
        maleModel: maleGltf.scene,
        femaleModel: femaleGltf.scene,
        clips: {
          idle: sanitizeRpmClip(idleG.animations[0], 'idle'),
          walk: sanitizeRpmClip(walkG.animations[0], 'walk'),
          walkBack: sanitizeRpmClip(walkBackG.animations[0], 'walk_back'),
          run: sanitizeRpmClip(jogG.animations[0], 'run'),
          runBack: sanitizeRpmClip(jogBackG.animations[0], 'run_back'),
          sprint: sanitizeRpmClip(runG.animations[0], 'sprint'),
          jump: sanitizeRpmClip(jumpG.animations[0], 'jump'),
          fall: sanitizeRpmClip(fallG.animations[0], 'fall'),
          crouchWalk: sanitizeRpmClip(crouchG.animations[0], 'crouch_walk'),
          crouchBack: sanitizeRpmClip(crouchBackG.animations[0], 'crouch_back'),
          crouchStrafeLeft: sanitizeRpmClip(crouchSLG.animations[0], 'crouch_strafe_left'),
          crouchStrafeRight: sanitizeRpmClip(crouchSRG.animations[0], 'crouch_strafe_right'),
          strafeLeft: sanitizeRpmClip(strafeLG.animations[0], 'strafe_left'),
          strafeRight: sanitizeRpmClip(strafeRG.animations[0], 'strafe_right'),
          jogStrafeLeft: sanitizeRpmClip(jogSLG.animations[0], 'jog_strafe_left'),
          jogStrafeRight: sanitizeRpmClip(jogSRG.animations[0], 'jog_strafe_right'),
        },
        loaded: true,
      };

      listeners.forEach((cb) => cb(cachedRpm!));
      listeners.length = 0;
      return cachedRpm;
    }
  );

  return loadPromise;
}

// Keep compatibility hook for engine startup
export function preloadMocapAnimations(): Promise<RpmAssetLibrary> {
  return loadRpmAssets();
}

// Drop-in helper for additional licensed Mixamo / Rokoko FBX or GLB packs
export async function loadExternalAnimationFile(url: string): Promise<THREE.AnimationClip[]> {
  if (url.toLowerCase().endsWith('.fbx')) {
    const fbxLoader = new FBXLoader();
    const obj = await fbxLoader.loadAsync(url);
    return obj.animations || [];
  }
  const gltfLoader = new GLTFLoader();
  const gltf = await gltfLoader.loadAsync(url);
  return gltf.animations || [];
}

export function clearAnimationCache(): void {
  cachedRpm = null;
  loadPromise = null;
}
