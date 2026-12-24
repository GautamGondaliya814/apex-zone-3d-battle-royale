import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

export type PbrTextureName =
  | 'aerial_grass_rock'
  | 'red_brick'
  | 'concrete_wall_003'
  | 'plastered_wall_02'
  | 'oak_wood_planks'
  | 'clay_roof_tiles_02'
  | 'corrugated_iron_02'
  | 'asphalt_02'
  | 'bark_brown_02'
  | 'rock_05';

export type EnvPropName =
  | 'barrel_03'
  | 'wooden_crate_02'
  | 'wooden_table_02'
  | 'dining_table'
  | 'vintage_day_bed'
  | 'plastic_monobloc_chair_01'
  | 'shrub_sorrel_01'
  | 'fern_02'
  | 'moon_rock_02';

export interface PbrBinding {
  material: THREE.MeshStandardMaterial;
  textureName: PbrTextureName;
  repeatX: number;
  repeatY: number;
  normalScale?: number;
  keepColor?: boolean;
  roughnessOverride?: number;
}

const texLoader = new THREE.TextureLoader();

function loadPbrTex(url: string, rx: number, ry: number, isColor: boolean): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    texLoader.load(
      url,
      (t) => {
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(rx, ry);
        t.anisotropy = 4;
        if (isColor) t.colorSpace = THREE.SRGBColorSpace;
        resolve(t);
      },
      undefined,
      reject
    );
  });
}

// Cache raw loaded base textures per PBR set so repeat variants share GPU image sources
const rawPbrCache = new Map<PbrTextureName, Promise<[THREE.Texture, THREE.Texture, THREE.Texture]>>();

function getRawPbrSet(name: PbrTextureName): Promise<[THREE.Texture, THREE.Texture, THREE.Texture]> {
  let p = rawPbrCache.get(name);
  if (!p) {
    const base = `./textures/pbr/${name}`;
    p = Promise.all([
      loadPbrTex(`${base}/diff.jpg`, 1, 1, true),
      loadPbrTex(`${base}/nor.jpg`, 1, 1, false),
      loadPbrTex(`${base}/rough.jpg`, 1, 1, false),
    ]);
    rawPbrCache.set(name, p);
  }
  return p;
}

function cloneWithRepeat(baseTex: THREE.Texture, rx: number, ry: number): THREE.Texture {
  if (rx === 1 && ry === 1) return baseTex;
  const c = baseTex.clone();
  c.wrapS = THREE.RepeatWrapping;
  c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(rx, ry);
  c.colorSpace = baseTex.colorSpace;
  c.anisotropy = 4;
  c.needsUpdate = true;
  return c;
}

// Upgrades existing MeshStandardMaterials in-place from procedural fallbacks to real Poly Haven CC0 PBR maps
export async function applyPbrBindings(bindings: PbrBinding[]): Promise<void> {
  await Promise.allSettled(
    bindings.map(async (b) => {
      try {
        const [diff, nor, rough] = await getRawPbrSet(b.textureName);
        if (!b.keepColor) {
          b.material.map = cloneWithRepeat(diff, b.repeatX, b.repeatY);
        }
        b.material.normalMap = cloneWithRepeat(nor, b.repeatX, b.repeatY);
        const ns = b.normalScale ?? 1.0;
        b.material.normalScale.set(ns, ns);
        b.material.roughnessMap = cloneWithRepeat(rough, b.repeatX, b.repeatY);
        b.material.roughness = b.roughnessOverride ?? 1.0;
        b.material.bumpMap = null;
        b.material.needsUpdate = true;
      } catch (e) {
        console.warn(`PBR texture fallback kept for ${b.textureName}:`, e);
      }
    })
  );
}

// Loads real CC0 Poly Haven 1K HDRI sky and installs it as scene.environment for photographic reflections
export async function applyOutdoorHDRI(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer
): Promise<void> {
  try {
    const loader = new HDRLoader();
    const hdrTex = await loader.loadAsync('./env/sky_day_1k.hdr');
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envRT = pmrem.fromEquirectangular(hdrTex);
    if (scene.environment && scene.environment !== envRT.texture) {
      scene.environment.dispose();
    }
    scene.environment = envRT.texture;
    hdrTex.dispose();
    pmrem.dispose();
  } catch (e) {
    console.warn('HDRI sky load skipped, keeping fallback IBL:', e);
  }
}

export type EnvPropLibrary = Partial<Record<EnvPropName, THREE.Group>>;
let cachedProps: EnvPropLibrary | null = null;
let propPromise: Promise<EnvPropLibrary> | null = null;

const PROP_NAMES: EnvPropName[] = [
  'barrel_03',
  'wooden_crate_02',
  'wooden_table_02',
  'dining_table',
  'vintage_day_bed',
  'plastic_monobloc_chair_01',
  'shrub_sorrel_01',
  'fern_02',
  'moon_rock_02',
];

function tunePropMaterials(root: THREE.Object3D): void {
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mat) => {
        if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = mat as THREE.MeshStandardMaterial;
          sm.envMapIntensity = 1.05;
          if (sm.map) sm.map.anisotropy = 4;
          if (sm.alphaTest > 0 || (sm.transparent && sm.map)) {
            sm.alphaTest = Math.max(sm.alphaTest, 0.35);
            sm.side = THREE.DoubleSide;
          }
        }
      });
    }
  });
}

export function loadEnvProps(): Promise<EnvPropLibrary> {
  if (cachedProps) return Promise.resolve(cachedProps);
  if (propPromise) return propPromise;

  const loader = new GLTFLoader();
  propPromise = Promise.allSettled(
    PROP_NAMES.map(async (name) => {
      const gltf = await loader.loadAsync(`./models/env/${name}/${name}.gltf`);
      tunePropMaterials(gltf.scene);
      return [name, gltf.scene] as const;
    })
  ).then((results) => {
    const lib: EnvPropLibrary = {};
    for (const r of results) {
      if (r.status === 'fulfilled') {
        lib[r.value[0]] = r.value[1];
      } else {
        console.warn('Env prop load failed:', r.reason);
      }
    }
    cachedProps = lib;
    return lib;
  });
  return propPromise;
}

// Helper: extract first Mesh geometry + material from a GLTF scene for blazing-fast GPU InstancedMesh!
export function extractFirstMesh(scene: THREE.Group): { geometry: THREE.BufferGeometry; material: THREE.Material } | null {
  let found: { geometry: THREE.BufferGeometry; material: THREE.Material } | null = null;
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!found && (o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      found = {
        geometry: m.geometry,
        material: Array.isArray(m.material) ? m.material[0] : m.material,
      };
    }
  });
  return found;
}
