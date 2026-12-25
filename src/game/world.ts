import * as THREE from 'three';
import {
  POIS,
  TERRAIN_SEGMENTS,
  WATER_LEVEL,
  WORLD_HALF,
  WORLD_SIZE,
} from './constants';
import {
  getBridgeHeight,
  getRiverCenterX,
  getRiverHalfWidth,
  getRoadFactor,
  getTerrainHeight,
} from './terrain';
import { getTextures } from './textures';
import { CollisionWorld } from './collision';
import { WeatherMode } from './types';
import { MapId, getMapDef } from './maps';
import { PbrBinding, applyPbrBindings, extractFirstMesh, loadEnvProps } from './envAssets';

export interface LootSpawnPoint {
  position: THREE.Vector3;
  tier: 'high' | 'medium' | 'normal';
}

export interface DestructibleHitResult {
  id: string;
  kind: 'window' | 'crate' | 'barrel';
  destroyed: boolean;
  exploded: boolean;
  pos: THREE.Vector3;
}

export interface WorldBuildResult {
  group: THREE.Group;
  waterMesh: THREE.Mesh;
  lootSpawns: LootSpawnPoint[];
  vehicleSpawns: { pos: THREE.Vector3; yaw: number; type: 'car' | 'jeep' | 'pickup' | 'motorcycle' | 'buggy' | 'boat' }[];
  weatherParticles: THREE.Points;
  skyMesh: THREE.Mesh;
  setWeatherVisuals: (mode: WeatherMode, scene: THREE.Scene, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight) => void;
  applyMapTheme: (mapId: MapId, scene: THREE.Scene, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight) => void;
  setVegetationDensity: (density: number) => void;
  setReflectionQuality: (q: 'low' | 'medium' | 'high', scene?: THREE.Scene) => void;
  setTextureAnisotropy: (aniso: number) => void;
  shatterWindowNear: (point: THREE.Vector3, radius?: number) => boolean;
  shatterWindowsInRadius: (point: THREE.Vector3, radius?: number) => DestructibleHitResult[];
  damageDestructibleNear: (point: THREE.Vector3, dmg: number, radius?: number) => DestructibleHitResult[];
  destroyEnvById: (id: string) => void;
  resetDestruction: () => void;
  update: (time: number, dt: number, playerPos: THREE.Vector3, weather: WeatherMode, scene?: THREE.Scene, sun?: THREE.DirectionalLight, hemi?: THREE.HemisphereLight) => void;
}

// Deterministic seeded RNG so world layout is consistent & navigable
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildWorld(collision: CollisionWorld): WorldBuildResult {
  const group = new THREE.Group();
  const tex = getTextures();
  const rng = createRng(42069);
  const lootSpawns: LootSpawnPoint[] = [];
  const vehicleSpawns: { pos: THREE.Vector3; yaw: number; type: 'car' | 'jeep' | 'pickup' | 'motorcycle' | 'buggy' | 'boat' }[] = [];

  // 1. RICH ERANGEL-STYLE SKY DOME + DRIFTING CUMULUS CLOUDS
  const skyGeo = new THREE.SphereGeometry(880, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x1f62b8) },
      bottomColor: { value: new THREE.Color(0xdcebf7) },
      sunDir: { value: new THREE.Vector3(0.55, 0.45, -0.4).normalize() },
      sunColor: { value: new THREE.Color(0xfff4cf) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      varying vec3 vWorldPos;
      void main() {
        vec3 d = normalize(vWorldPos);
        float h = pow(max(d.y, 0.0), 0.48);
        vec3 col = mix(bottomColor, topColor, h);
        // Warm golden horizon scattering
        float horizon = pow(1.0 - abs(d.y), 6.0);
        col = mix(col, bottomColor * vec3(1.06, 1.02, 0.94), horizon * 0.45);
        float sunAmt = max(dot(d, sunDir), 0.0);
        col += sunColor * pow(sunAmt, 16.0) * 0.36;
        col += sunColor * pow(sunAmt, 160.0) * 0.9;
        col += sunColor * smoothstep(0.997, 0.9994, sunAmt) * 1.4;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyMesh);

  // Soft volumetric cumulus cloud clusters (varied rounded puffs instead of flat pill slabs!)
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.98,
    metalness: 0.0,
    transparent: true,
    opacity: 0.72,
    emissive: 0xfff3dc,
    emissiveIntensity: 0.22,
  });
  const cloudGeo = new THREE.SphereGeometry(1, 10, 8);
  for (let i = 0; i < 28; i++) {
    const cg = new THREE.Group();
    const cx = (rng() - 0.5) * 1150;
    const cz = (rng() - 0.5) * 1150;
    const cy = 225 + rng() * 75;
    cg.position.set(cx, cy, cz);
    const puffs = 4 + Math.floor(rng() * 3);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(cloudGeo, cloudMat);
      const isCore = p === 1 || p === 2;
      m.position.set((p - puffs * 0.45) * (10 + rng() * 6), (isCore ? 5 : 0) + rng() * 4, (rng() - 0.5) * 12);
      m.scale.set(11 + rng() * 9, (isCore ? 10 : 6.5) + rng() * 5, 10 + rng() * 8);
      cg.add(m);
    }
    cloudGroup.add(cg);
  }
  group.add(cloudGroup);

  // 2. TERRAIN MESH with biome vertex colors
  const terrainGeo = new THREE.PlaneGeometry(WORLD_SIZE + 80, WORLD_SIZE + 80, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const h = getTerrainHeight(x, z);
    posAttr.setY(i, h);

    const road = getRoadFactor(x, z);
    const rx = getRiverCenterX(z);
    const rw = getRiverHalfWidth(z);
    const distRiver = Math.abs(x - rx);

    if (h < WATER_LEVEL + 0.5 || distRiver < rw + 3) {
      // Warm sandy riverbank / coastal bed
      cTmp.setHex(h < WATER_LEVEL - 1 ? 0x45493a : 0xc2ab7c);
    } else if (road > 0.25 && distRiver > rw + 2) {
      // Crisp dark asphalt highway contrast
      cTmp.setHex(0x2e3238).lerp(new THREE.Color(0x5c6848), Math.max(0, 1 - road * 1.2));
    } else if (h > 26) {
      // Dramatic granite mountain peak
      cTmp.setHex(0x616562).lerp(new THREE.Color(0x888378), Math.min(1, (h - 26) / 18));
    } else if (h > 14) {
      // Sunlit hillside olive & rock
      cTmp.setHex(0x566e3d).lerp(new THREE.Color(0x706c59), (h - 14) / 12);
    } else {
      // Rich Erangel meadow greens + warm golden dry grass patches
      const patch = Math.sin(x * 0.028) * Math.cos(z * 0.026) * 0.5 + 0.5;
      const goldPatch = Math.sin(x * 0.015 + 1.4) * Math.sin(z * 0.017 - 0.8);
      cTmp.setHex(0x4b7430).lerp(new THREE.Color(0x6f8c3e), patch * 0.72);
      if (goldPatch > 0.35) {
        cTmp.lerp(new THREE.Color(0x9a8f46), (goldPatch - 0.35) * 0.85);
      }
    }

    // Subtle dirt around POIs
    for (let p = 0; p < POIS.length; p++) {
      const poi = POIS[p];
      const d = Math.hypot(x - poi.x, z - poi.z);
      if (d < poi.radius * 0.85) {
        const tint = poi.type === 'military' || poi.type === 'warehouse' ? 0x7c7b72 : 0x867c63;
        cTmp.lerp(new THREE.Color(tint), (1 - d / (poi.radius * 0.85)) * 0.58);
      }
    }

    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: tex.grass,
    bumpMap: tex.grass,
    bumpScale: 0.08,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 3. WATER SURFACE (river + coastal ocean) with subdivided GPU wave motion, dual normal ripples & HDRI Fresnel reflections!
  const waterNormalCanvas = document.createElement('canvas');
  waterNormalCanvas.width = 256;
  waterNormalCanvas.height = 256;
  const wnCtx = waterNormalCanvas.getContext('2d')!;
  const wnImg = wnCtx.createImageData(256, 256);
  const waveH = (px: number, py: number) =>
    Math.sin(px * 0.083 + py * 0.037 + Math.cos(py * 0.05) * 1.4) * 0.35 +
    Math.cos(px * 0.059 - py * 0.113 + Math.sin(px * 0.04) * 1.1) * 0.3 +
    Math.sin((px * 0.17 - py * 0.13)) * 0.18 +
    Math.cos((px * 0.29 + py * 0.23)) * 0.12;
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const dx = (waveH(x + 1, y) - waveH(x - 1, y)) * 2.2;
      const dy = (waveH(x, y + 1) - waveH(x, y - 1)) * 2.2;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * 256 + x) * 4;
      wnImg.data[idx] = Math.floor((-dx * invLen * 0.5 + 0.5) * 255);
      wnImg.data[idx + 1] = Math.floor((-dy * invLen * 0.5 + 0.5) * 255);
      wnImg.data[idx + 2] = Math.floor((invLen * 0.5 + 0.5) * 255);
      wnImg.data[idx + 3] = 255;
    }
  }
  wnCtx.putImageData(wnImg, 0, 0);
  const waterRippleTex = new THREE.CanvasTexture(waterNormalCanvas);
  waterRippleTex.wrapS = THREE.RepeatWrapping;
  waterRippleTex.wrapT = THREE.RepeatWrapping;
  waterRippleTex.repeat.set(52, 52);

  const waterWaveUniforms = { uTime: { value: 0 } };
  const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE + 600, WORLD_SIZE + 600, 64, 64);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x0c4261,
    normalMap: waterRippleTex,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.08,
    metalness: 0.72,
    envMapIntensity: 1.45,
    transparent: true,
    opacity: 0.86,
  });
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterWaveUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float waveA = sin(position.x * 0.045 + uTime * 1.45) * 0.14;
        float waveB = cos(position.z * 0.055 - uTime * 1.15) * 0.11;
        transformed.y += waveA + waveB;`
      );
  };
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_LEVEL;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // Track prop anchors so real CC0 Poly Haven GLTF models populate houses, yards & nature cleanly
  const propGroup = new THREE.Group();
  group.add(propGroup);
  const tableAnchors: { x: number; y: number; z: number; rot: number }[] = [];
  const bedAnchors: { x: number; y: number; z: number; rot: number }[] = [];
  const chairAnchors: { x: number; y: number; z: number; rot: number }[] = [];
  const barrelAnchors: { x: number; y: number; z: number; rot: number }[] = [];
  const crateAnchors: { x: number; y: number; z: number; rot: number; s: number }[] = [];

  // Shared building materials (upgraded seamlessly in-place to real Poly Haven CC0 1K PBR normal+roughness maps!)
  const matConcrete = new THREE.MeshStandardMaterial({ map: tex.concrete, color: 0xd8dce0, bumpMap: tex.concrete, bumpScale: 0.04, roughness: 0.86, metalness: 0.04 });
  const matBrick = new THREE.MeshStandardMaterial({ map: tex.brick, bumpMap: tex.brick, bumpScale: 0.06, roughness: 0.88, metalness: 0.04 });
  const matPlaster = new THREE.MeshStandardMaterial({ map: tex.plaster, bumpMap: tex.plaster, bumpScale: 0.025, roughness: 0.88 });
  const matPlasterWarm = new THREE.MeshStandardMaterial({ map: tex.plaster, bumpMap: tex.plaster, bumpScale: 0.025, color: 0xe6d6bc, roughness: 0.88 });
  const matPlasterBlue = new THREE.MeshStandardMaterial({ map: tex.plaster, bumpMap: tex.plaster, bumpScale: 0.025, color: 0xc8d4e0, roughness: 0.88 });
  const matWood = new THREE.MeshStandardMaterial({ map: tex.wood, bumpMap: tex.wood, bumpScale: 0.05, roughness: 0.85 });
  const matMetal = new THREE.MeshStandardMaterial({ map: tex.metal, bumpMap: tex.metal, bumpScale: 0.045, roughness: 0.45, metalness: 0.6 });
  const matRoof = new THREE.MeshStandardMaterial({ map: tex.roofTile, bumpMap: tex.roofTile, bumpScale: 0.06, roughness: 0.82 });
  const matCrate = new THREE.MeshStandardMaterial({ map: tex.crate, bumpMap: tex.crate, bumpScale: 0.04, roughness: 0.84 });
  const matDarkMetal = new THREE.MeshStandardMaterial({ color: 0x2f353c, roughness: 0.4, metalness: 0.72 });
  const matAsphaltRoad = new THREE.MeshStandardMaterial({ map: tex.asphalt, color: 0x5c626a, roughness: 0.9, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -1 });
  const matGlass = new THREE.MeshStandardMaterial({
    color: 0x89b4cf,
    roughness: 0.12,
    metalness: 0.78,
    transparent: true,
    opacity: 0.48,
    emissive: new THREE.Color(0xffc97a),
    emissiveIntensity: 0.0,
  });

  // Nighttime starfield dome
  const starCount = 1100;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.12 + Math.random() * 0.88);
    const r = 560;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xe6f0ff, size: 1.8, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const starPoints = new THREE.Points(starGeo, starMat);
  group.add(starPoints);

  // Helper: add a box mesh and register AABB collision
  const addSolidBox = (
    w: number, h: number, d: number,
    x: number, y: number, z: number,
    mat: THREE.Material,
    walkable = true,
    tag: 'building' | 'wall' | 'floor' | 'roof' | 'crate' | 'bridge' = 'wall',
    castShadow = true
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    collision.addAABB({
      minX: x - w / 2,
      maxX: x + w / 2,
      minY: y - h / 2,
      maxY: y + h / 2,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      walkable,
      tag,
    });
    return mesh;
  };

  // Shared trim & architectural detail materials
  const matWhiteTrim = new THREE.MeshStandardMaterial({ color: 0xebeef2, roughness: 0.7 });
  const matShutter = new THREE.MeshStandardMaterial({ color: 0x3b4e5e, roughness: 0.78 });
  const matStonePlinth = new THREE.MeshStandardMaterial({ map: tex.concrete, color: 0xc2c6ca, bumpMap: tex.concrete, bumpScale: 0.06, roughness: 0.9 });
  const matWarmLamp = new THREE.MeshStandardMaterial({ color: 0xfff0c2, emissive: 0xffc864, emissiveIntensity: 0.85, roughness: 0.2 });
  const matTowerConcrete = new THREE.MeshStandardMaterial({ map: tex.concrete, color: 0xd0d5db, bumpMap: tex.concrete, bumpScale: 0.04, roughness: 0.86, metalness: 0.04 });
  const matTowerPlasterBlue = new THREE.MeshStandardMaterial({ map: tex.plaster, color: 0xc0cedb, bumpMap: tex.plaster, bumpScale: 0.03, roughness: 0.86 });
  const matTowerPlasterWarm = new THREE.MeshStandardMaterial({ map: tex.plaster, color: 0xe2cfb4, bumpMap: tex.plaster, bumpScale: 0.03, roughness: 0.86 });
  const matTowerBrick = new THREE.MeshStandardMaterial({ map: tex.brick, color: 0xd8c8be, bumpMap: tex.brick, bumpScale: 0.05, roughness: 0.88 });
  const matSidewalk = new THREE.MeshStandardMaterial({ map: tex.concrete, color: 0xc7ccd1, roughness: 0.92 });
  const matRugHigh = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.96 });

  const makeShopSignTex = (title: string, bg: string, fg: string): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.fillStyle = fg;
    ctx.font = 'bold 46px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 256, 66);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const SHOP_SIGNS = [
    { label: 'IRONWORKS MARKET', bg: '#1e3a5f', fg: '#fde68a', awning: 0xb91c1c },
    { label: 'APEX PHARMACY',    bg: '#065f46', fg: '#f0fdf4', awning: 0x059669 },
    { label: 'METRO CAFE',       bg: '#3f2e21', fg: '#fed7aa', awning: 0xd97706 },
    { label: 'TACTICAL GEAR',    bg: '#1f2937', fg: '#38bdf8', awning: 0x334155 },
  ];
  let shopSignIdx = 0;
  const matRugMed = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.96 });
  const matRugNorm = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.96 });

  // Track breakable glass window panes with persistent IDs + pooled flying glass shards!
  const breakableWindows: { id: string; mesh: THREE.Mesh; pos: THREE.Vector3; broken: boolean }[] = [];
  const destructibleProps: { id: string; kind: 'crate' | 'barrel'; mesh: THREE.Mesh; pos: THREE.Vector3; hp: number; maxHp: number; broken: boolean }[] = [];
  const shardGeo = new THREE.BoxGeometry(0.18, 0.14, 0.03);
  const shardMat = new THREE.MeshStandardMaterial({ color: 0xcbe8f6, transparent: true, opacity: 0.78, roughness: 0.12, metalness: 0.65 });
  const shards: { mesh: THREE.Mesh; vel: THREE.Vector3; rotVel: THREE.Vector3; life: number }[] = [];
  for (let s = 0; s < 96; s++) {
    const sm = new THREE.Mesh(shardGeo, shardMat);
    sm.visible = false;
    group.add(sm);
    shards.push({ mesh: sm, vel: new THREE.Vector3(), rotVel: new THREE.Vector3(), life: 0 });
  }
  let shardCursor = 0;
  const spawnGlassShards = (origin: THREE.Vector3, count = 10) => {
    for (let i = 0; i < count; i++) {
      const sh = shards[shardCursor % shards.length];
      shardCursor++;
      sh.mesh.position.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.4));
      sh.vel.set((Math.random() - 0.5) * 8.5, 1.5 + Math.random() * 4.5, (Math.random() - 0.5) * 8.5);
      sh.rotVel.set(Math.random() * 10, Math.random() * 10, Math.random() * 10);
      sh.life = 0.7 + Math.random() * 0.45;
      sh.mesh.visible = true;
    }
  };

  let lightningTimer = 6.5;
  let lightningFlash = 0;

  // Helper: detailed framed window with white sill, cross mullions & shutters
  const addWindowDetail = (x: number, y: number, z: number, rotY: number) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    wg.rotation.y = rotY;
    const pane = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.25, 0.08), matGlass);
    breakableWindows.push({ id: `win_${breakableWindows.length}`, mesh: pane, pos: new THREE.Vector3(x, y, z), broken: false });
    const frameT = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.12, 0.16), matWhiteTrim);
    frameT.position.y = 0.66;
    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.14, 0.24), matWhiteTrim);
    sill.position.y = -0.66;
    const mullV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.25, 0.13), matWhiteTrim);
    const mullH = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.08, 0.13), matWhiteTrim);
    const shutL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.32, 0.09), matShutter);
    shutL.position.x = -1.16;
    const shutR = shutL.clone();
    shutR.position.x = 1.16;
    wg.add(pane, frameT, sill, mullV, mullH, shutL, shutR);
    group.add(wg);
  };

  // Helper: Enterable house with realistic foundation, corner pilasters, framed shuttered windows, door awning & chimney roof
  const buildHouse = (
    cx: number, cz: number, w: number, d: number, h: number,
    wallMat: THREE.Material, doorSide: 'south' | 'north' | 'east' | 'west', tier: 'normal' | 'medium' | 'high'
  ) => {
    const baseY = getTerrainHeight(cx, cz);
    const t = 0.35;
    const doorW = 2.6;
    const doorH = 2.55;

    // Stone foundation plinth
    addSolidBox(w + 0.7, 0.55, d + 0.7, cx, baseY + 0.15, cz, matStonePlinth, true, 'floor', false);
    const floorY = baseY + 0.42;

    // Corner architectural pilasters / quoins
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(0.46, h + 0.15, 0.46), matWhiteTrim);
        pil.position.set(cx + sx * (w / 2 + 0.02), floorY + h / 2, cz + sz * (d / 2 + 0.02));
        pil.castShadow = true;
        pil.receiveShadow = true;
        group.add(pil);
      }
    }

    // Walls (with doorway opening + detailed windows & door trim)
    const makeWallWithDoor = (side: 'north' | 'south' | 'east' | 'west', hasDoor: boolean) => {
      if (side === 'south' || side === 'north') {
        const wz = side === 'south' ? cz + d / 2 : cz - d / 2;
        const nDir = side === 'south' ? 1 : -1;
        if (!hasDoor) {
          addSolidBox(w, h, t, cx, floorY + h / 2, wz, wallMat, false, 'wall');
          if (w >= 11) {
            addWindowDetail(cx - w * 0.24, floorY + 1.95, wz + nDir * 0.21, side === 'south' ? 0 : Math.PI);
            addWindowDetail(cx + w * 0.24, floorY + 1.95, wz + nDir * 0.21, side === 'south' ? 0 : Math.PI);
          } else {
            addWindowDetail(cx, floorY + 1.95, wz + nDir * 0.21, side === 'south' ? 0 : Math.PI);
          }
        } else {
          const segW = (w - doorW) / 2;
          addSolidBox(segW, h, t, cx - (doorW + segW) / 2, floorY + h / 2, wz, wallMat, false, 'wall');
          addSolidBox(segW, h, t, cx + (doorW + segW) / 2, floorY + h / 2, wz, wallMat, false, 'wall');
          addSolidBox(doorW, h - doorH, t, cx, floorY + doorH + (h - doorH) / 2, wz, wallMat, false, 'wall');
          // Door frame + wooden awning + porch lamp
          const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.16, doorH, 0.44), matWhiteTrim);
          frameL.position.set(cx - doorW / 2, floorY + doorH / 2, wz);
          const frameR = frameL.clone();
          frameR.position.x = cx + doorW / 2;
          const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.34, 0.2, 0.46), matWhiteTrim);
          lintel.position.set(cx, floorY + doorH + 0.04, wz);
          const awning = new THREE.Mesh(new THREE.BoxGeometry(doorW + 1.2, 0.14, 1.2), matRoof);
          awning.position.set(cx, floorY + doorH + 0.38, wz + nDir * 0.65);
          awning.rotation.x = nDir * 0.25;
          awning.castShadow = true;
          const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), matWarmLamp);
          lamp.position.set(cx + doorW / 2 + 0.35, floorY + doorH - 0.15, wz + nDir * 0.34);
          group.add(frameL, frameR, lintel, awning, lamp);
        }
      } else {
        const wx = side === 'east' ? cx + w / 2 : cx - w / 2;
        const nDir = side === 'east' ? 1 : -1;
        if (!hasDoor) {
          addSolidBox(t, h, d, wx, floorY + h / 2, cz, wallMat, false, 'wall');
          addWindowDetail(wx + nDir * 0.21, floorY + 1.95, cz, side === 'east' ? Math.PI / 2 : -Math.PI / 2);
        } else {
          const segD = (d - doorW) / 2;
          addSolidBox(t, h, segD, wx, floorY + h / 2, cz - (doorW + segD) / 2, wallMat, false, 'wall');
          addSolidBox(t, h, segD, wx, floorY + h / 2, cz + (doorW + segD) / 2, wallMat, false, 'wall');
          addSolidBox(t, h - doorH, doorW, wx, floorY + doorH + (h - doorH) / 2, cz, wallMat, false, 'wall');
          const awning = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, doorW + 1.2), matRoof);
          awning.position.set(wx + nDir * 0.65, floorY + doorH + 0.38, cz);
          awning.rotation.z = nDir * -0.25;
          awning.castShadow = true;
          const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), matWarmLamp);
          lamp.position.set(wx + nDir * 0.34, floorY + doorH - 0.15, cz + doorW / 2 + 0.35);
          group.add(awning, lamp);
        }
      }
    };

    makeWallWithDoor('south', doorSide === 'south');
    makeWallWithDoor('north', doorSide === 'north');
    makeWallWithDoor('east', doorSide === 'east');
    makeWallWithDoor('west', doorSide === 'west');

    // Overhanging roof eaves & fascia trim
    addSolidBox(w + 1.25, 0.34, d + 1.25, cx, floorY + h + 0.17, cz, matWhiteTrim, true, 'roof');

    // Pitched hipped/gabled tiled roof + ridge beam + brick chimney on houses
    if (tier !== 'high' || rng() > 0.35) {
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 2.75, 4), matRoof);
      roof.position.set(cx, floorY + h + 1.68, cz);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set((w + 1.1) / Math.max(w, d), 1, (d + 1.1) / Math.max(w, d));
      roof.castShadow = true;
      roof.receiveShadow = true;
      group.add(roof);

      // Brick chimney with cap
      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.1, 0.95), matBrick);
      chim.position.set(cx + w * 0.24, floorY + h + 2.25, cz - d * 0.2);
      chim.castShadow = true;
      const chimCap = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.2, 1.2), matStonePlinth);
      chimCap.position.set(cx + w * 0.24, floorY + h + 3.35, cz - d * 0.2);
      group.add(chim, chimCap);
    }

    // Small ramp step at entrance so entering is effortless
    const stepX = doorSide === 'east' ? cx + w / 2 + 0.6 : doorSide === 'west' ? cx - w / 2 - 0.6 : cx;
    const stepZ = doorSide === 'south' ? cz + d / 2 + 0.6 : doorSide === 'north' ? cz - d / 2 - 0.6 : cz;
    addSolidBox(doorSide === 'east' || doorSide === 'west' ? 1.2 : 3.0, 0.28, doorSide === 'south' || doorSide === 'north' ? 1.2 : 3.0, stepX, baseY + 0.14, stepZ, matStonePlinth, true, 'floor', false);

    // Detailed interior: hardwood floor, woven living-room rug, pendant ceiling light, kitchen counter & shelf
    const woodFloorMesh = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.5, d - 0.5), matWood);
    woodFloorMesh.rotation.x = -Math.PI / 2;
    woodFloorMesh.position.set(cx, floorY + 0.025, cz);
    woodFloorMesh.receiveShadow = true;
    const rugMat = tier === 'high' ? matRugHigh : tier === 'medium' ? matRugMed : matRugNorm;
    const rugMesh = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(4.2, w * 0.42), Math.min(3.0, d * 0.36)), rugMat);
    rugMesh.rotation.x = -Math.PI / 2;
    rugMesh.position.set(cx, floorY + 0.035, cz + 0.3);
    rugMesh.receiveShadow = true;
    // Hanging warm ceiling pendant lamp
    const lampCord = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6), matMetal);
    lampCord.position.set(cx, floorY + h - 0.36, cz);
    const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.24, 10, 1, true), matMetal);
    lampShade.position.set(cx, floorY + h - 0.76, cz);
    const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), matWarmLamp);
    lampBulb.position.set(cx, floorY + h - 0.86, cz);
    // Exterior rain downspouts on two corners for crisp architectural silhouette
    const pipeGeo = new THREE.CylinderGeometry(0.065, 0.065, h + 0.1, 8);
    const pipe1 = new THREE.Mesh(pipeGeo, matMetal);
    pipe1.position.set(cx - w / 2 - 0.28, floorY + h / 2, cz + d / 2 + 0.28);
    const pipe2 = new THREE.Mesh(pipeGeo, matMetal);
    pipe2.position.set(cx + w / 2 + 0.28, floorY + h / 2, cz - d / 2 - 0.28);
    group.add(woodFloorMesh, rugMesh, lampCord, lampShade, lampBulb, pipe1, pipe2);

    // Subtle kitchen counter along wall opposite the doorway
    const counterW = Math.min(3.4, w * 0.34);
    const counterZ = doorSide === 'south' ? cz - d / 2 + 0.7 : cz + d / 2 - 0.7;
    const counterMesh = new THREE.Mesh(new THREE.BoxGeometry(counterW, 0.88, 0.72), matStonePlinth);
    counterMesh.position.set(cx + w * 0.2, floorY + 0.44, counterZ);
    counterMesh.castShadow = true;
    counterMesh.receiveShadow = true;
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(counterW + 0.08, 0.08, 0.78), matWhiteTrim);
    counterTop.position.set(cx + w * 0.2, floorY + 0.9, counterZ);
    group.add(counterMesh, counterTop);

    // Record interior CC0 GLTF furniture anchors (real dining table, chair & bed!) + loot spawns
    const tblX = cx - w * 0.22;
    const tblZ = cz - d * 0.2;
    tableAnchors.push({ x: tblX, y: floorY, z: tblZ, rot: 0 });
    chairAnchors.push({ x: tblX, y: floorY, z: tblZ + 0.95, rot: Math.PI });
    if (w >= 10 && d >= 9) {
      bedAnchors.push({ x: cx + w * 0.26, y: floorY, z: cz - d * 0.24, rot: Math.PI / 2 });
    }
    // Lightweight solid collision box for the table (hidden once real GLTF table mounts, keeps loot elevated cleanly!)
    collision.addAABB({
      minX: tblX - 1.0, maxX: tblX + 1.0,
      minY: floorY, maxY: floorY + 0.82,
      minZ: tblZ - 0.55, maxZ: tblZ + 0.55,
      walkable: true, tag: 'crate',
    });
    const crateX = cx + (rng() - 0.5) * (w - 4.2);
    const crateZ = cz + (rng() - 0.5) * (d - 4.2);
    if (Math.hypot(crateX - cx, crateZ - cz) > 1.8) {
      crateAnchors.push({ x: crateX, y: floorY, z: crateZ, rot: rng() * Math.PI, s: 1.55 });
      collision.addAABB({
        minX: crateX - 0.65, maxX: crateX + 0.65,
        minY: floorY, maxY: floorY + 0.8,
        minZ: crateZ - 0.65, maxZ: crateZ + 0.65,
        walkable: true, tag: 'crate',
      });
    }

    // Interior loot spawns: one RIGHT ON TOP of the wooden table, plus floor rooms!
    lootSpawns.push({ position: new THREE.Vector3(tblX, floorY + 1.15, tblZ), tier: 'high' });
    lootSpawns.push({ position: new THREE.Vector3(cx + w * 0.22, floorY + 0.55, cz + d * 0.18), tier });
    lootSpawns.push({ position: new THREE.Vector3(cx + w * 0.12, floorY + 0.55, cz - d * 0.24), tier });
  };

  // Helper: Large enterable Warehouse / Military Hangar (open on both ends)
  const buildWarehouse = (cx: number, cz: number, w: number, d: number, h: number, tier: 'high' | 'medium', isHangar = false) => {
    const baseY = getTerrainHeight(cx, cz);
    const floorY = baseY + 0.3;
    const t = 0.4;
    addSolidBox(w + 0.8, 0.4, d + 0.8, cx, baseY + 0.1, cz, matConcrete, true, 'floor', false);
    const wallMat = isHangar ? matMetal : matBrick;

    // Long side walls
    addSolidBox(t, h, d, cx - w / 2, floorY + h / 2, cz, wallMat, false, 'wall');
    addSolidBox(t, h, d, cx + w / 2, floorY + h / 2, cz, wallMat, false, 'wall');

    // Partial front/back walls leaving wide drive-through / doorway
    const doorW = Math.min(7.5, w * 0.5);
    const segW = (w - doorW) / 2;
    for (const s of [-1, 1]) {
      const wz = cz + s * (d / 2);
      addSolidBox(segW, h, t, cx - (doorW + segW) / 2, floorY + h / 2, wz, wallMat, false, 'wall');
      addSolidBox(segW, h, t, cx + (doorW + segW) / 2, floorY + h / 2, wz, wallMat, false, 'wall');
      addSolidBox(doorW, 1.8, t, cx, floorY + h - 0.9, wz, wallMat, false, 'wall');
    }

    // Roof + overhead steel truss beams & industrial strip lights
    addSolidBox(w + 0.8, 0.4, d + 0.8, cx, floorY + h + 0.2, cz, matMetal, true, 'roof');
    const trussCount = Math.max(2, Math.floor(d / 6.5));
    for (let ti = 0; ti < trussCount; ti++) {
      const tz = cz - d * 0.35 + (ti / Math.max(1, trussCount - 1)) * (d * 0.7);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 0.28, 0.32), matMetal);
      beam.position.set(cx, floorY + h - 0.3, tz);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(Math.min(4.2, w * 0.36), 0.1, 0.24), matWarmLamp);
      strip.position.set(cx, floorY + h - 0.46, tz);
      group.add(beam, strip);
    }

    // Interior tactical cover crates + industrial barrels (real GLTF models!)
    addSolidBox(1.8, 1.5, 1.8, cx - w * 0.25, floorY + 0.75, cz - d * 0.18, matCrate, true, 'crate');
    addSolidBox(1.8, 1.5, 1.8, cx + w * 0.25, floorY + 0.75, cz + d * 0.18, matCrate, true, 'crate');
    addSolidBox(2.4, 1.3, 1.2, cx, floorY + 0.65, cz, matCrate, true, 'crate');
    barrelAnchors.push({ x: cx - w * 0.36, y: floorY, z: cz + d * 0.32, rot: rng() * Math.PI * 2 });
    barrelAnchors.push({ x: cx - w * 0.36 + 0.78, y: floorY, z: cz + d * 0.32 + 0.25, rot: rng() * Math.PI * 2 });
    barrelAnchors.push({ x: cx + w * 0.36, y: floorY, z: cz - d * 0.32, rot: rng() * Math.PI * 2 });

    // High-value loot inside
    lootSpawns.push({ position: new THREE.Vector3(cx - w * 0.28, floorY + 0.55, cz + d * 0.24), tier });
    lootSpawns.push({ position: new THREE.Vector3(cx + w * 0.26, floorY + 0.55, cz - d * 0.22), tier });
    lootSpawns.push({ position: new THREE.Vector3(cx, floorY + 0.55, cz - d * 0.35), tier });
  };

  // Helper: Tall City Apartment / Commercial Building with properly-tiled PBR facades, pilasters,
  // ground-floor market storefront + signage, protruding balconies, parapet, HVAC & rooftop water tank
  const buildCityTower = (cx: number, cz: number, w: number, d: number, floors: number) => {
    const baseY = getTerrainHeight(cx, cz);
    const groundH = 4.2;
    const upperH = (floors - 1) * 3.4;
    const floorY = baseY + 0.35;
    const faceSouth = rng() > 0.45;

    // Enterable ground-floor shop / lobby
    buildHouse(cx, cz, w, d, groundH, matConcrete, faceSouth ? 'south' : 'east', 'high');

    // Ground-floor market storefront awning + crisp canvas signage board
    const signDef = SHOP_SIGNS[shopSignIdx % SHOP_SIGNS.length];
    shopSignIdx++;
    const awMat = new THREE.MeshStandardMaterial({ color: signDef.awning, roughness: 0.72 });
    const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 0.16, 1.9), awMat);
    const signMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(7.2, w * 0.62), 1.45),
      new THREE.MeshStandardMaterial({ map: makeShopSignTex(signDef.label, signDef.bg, signDef.fg), roughness: 0.35, emissive: new THREE.Color(signDef.bg), emissiveIntensity: 0.25 })
    );
    if (faceSouth) {
      awning.position.set(cx, floorY + 3.05, cz + d / 2 + 0.9);
      awning.rotation.x = 0.22;
      signMesh.position.set(cx, floorY + 4.02, cz + d / 2 + 0.32);
    } else {
      awning.position.set(cx + w / 2 + 0.9, floorY + 3.05, cz);
      awning.rotation.y = Math.PI / 2;
      awning.rotation.z = -0.22;
      signMesh.position.set(cx + w / 2 + 0.32, floorY + 4.02, cz);
      signMesh.rotation.y = Math.PI / 2;
    }
    awning.castShadow = true;
    group.add(awning, signMesh);

    if (upperH > 0) {
      const towerMats = [matTowerConcrete, matTowerPlasterBlue, matTowerPlasterWarm, matTowerBrick];
      const mat = towerMats[shopSignIdx % towerMats.length];
      const topY = floorY + groundH + upperH + 0.35;
      addSolidBox(w, upperH, d, cx, floorY + groundH + upperH / 2 + 0.35, cz, mat, true, 'building');

      // Architectural corner pilasters for sharp realistic silhouettes
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const pil = new THREE.Mesh(new THREE.BoxGeometry(0.65, upperH + 0.4, 0.65), matStonePlinth);
          pil.position.set(cx + sx * (w / 2 - 0.12), floorY + groundH + upperH / 2 + 0.35, cz + sz * (d / 2 - 0.12));
          pil.castShadow = true;
          group.add(pil);
        }
      }

      // Recessed architectural floor bands, windows & protruding steel-railed balconies
      for (let f = 0; f < floors - 1; f++) {
        const wy = floorY + groundH + 2.0 + f * 3.4;
        const ledge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.48, 0.24, d + 0.48), matStonePlinth);
        ledge.position.set(cx, wy - 0.95, cz);
        group.add(ledge);
        for (const ox of [-w * 0.28, 0, w * 0.28]) {
          addWindowDetail(cx + ox, wy, cz + d / 2 + 0.08, 0);
          addWindowDetail(cx + ox, wy, cz - d / 2 - 0.08, Math.PI);
        }
        for (const oz of [-d * 0.26, d * 0.26]) {
          addWindowDetail(cx + w / 2 + 0.08, wy, cz + oz, Math.PI / 2);
          addWindowDetail(cx - w / 2 - 0.08, wy, cz + oz, -Math.PI / 2);
        }
        // Protruding front balcony with slab + steel handrail on alternate floors
        if (f % 2 === 0) {
          const balSlab = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.18, 1.35), matStonePlinth);
          const balRail = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.92, 0.08), matDarkMetal);
          balSlab.castShadow = true;
          if (faceSouth) {
            balSlab.position.set(cx + (f === 0 ? -w * 0.22 : w * 0.22), wy - 0.85, cz + d / 2 + 0.68);
            balRail.position.set(balSlab.position.x, wy - 0.35, cz + d / 2 + 1.32);
          } else {
            balSlab.position.set(cx + w / 2 + 0.68, wy - 0.85, cz);
            balSlab.rotation.y = Math.PI / 2;
            balRail.position.set(cx + w / 2 + 1.32, wy - 0.35, cz);
            balRail.rotation.y = Math.PI / 2;
          }
          group.add(balSlab, balRail);
        }
      }

      // Rooftop parapet trim + HVAC unit + rooftop water tank + antenna
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.62, 0.72, d + 0.62), matStonePlinth);
      parapet.position.set(cx, topY + 0.28, cz);
      const hvac = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.35, 2.0), matMetal);
      hvac.position.set(cx - w * 0.22, topY + 1.15, cz - d * 0.18);
      hvac.castShadow = true;
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.1, 12), matDarkMetal);
      tank.position.set(cx + w * 0.22, topY + 2.2, cz - d * 0.18);
      tank.castShadow = true;
      const tankBase = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.9, 1.9), matDarkMetal);
      tankBase.position.set(cx + w * 0.22, topY + 0.75, cz - d * 0.18);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 5.2, 6), matDarkMetal);
      ant.position.set(cx + w * 0.28, topY + 2.95, cz + d * 0.22);
      group.add(parapet, hvac, tankBase, tank, ant);
    }
  };

  // Helper: Military Watchtower with ladder-free stairs deck
  const buildWatchtower = (cx: number, cz: number) => {
    const baseY = getTerrainHeight(cx, cz);
    const postH = 6.2;
    const off = 1.9;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addSolidBox(0.35, postH, 0.35, cx + sx * off, baseY + postH / 2, cz + sz * off, matDarkMetal, false, 'wall');
      }
    }
    // Platform & roof
    addSolidBox(4.6, 0.3, 4.6, cx, baseY + postH, cz, matWood, true, 'floor');
    addSolidBox(4.6, 1.0, 0.25, cx, baseY + postH + 0.65, cz + 2.2, matMetal, false, 'wall');
    addSolidBox(4.6, 1.0, 0.25, cx, baseY + postH + 0.65, cz - 2.2, matMetal, false, 'wall');
    addSolidBox(5.2, 0.25, 5.2, cx, baseY + postH + 3.0, cz, matDarkMetal, true, 'roof');
    // Cover sandbag base around tower
    addSolidBox(3.4, 1.1, 0.8, cx, baseY + 0.55, cz + 3.8, matCrate, true, 'crate');
    lootSpawns.push({ position: new THREE.Vector3(cx, baseY + 0.55, cz), tier: 'high' });
  };

  // 4. BRIDGES across the river (4 highway bridges matching terrain.ts!)
  const bridgeZs = [-225, 2, 145, 265];
  const bridgeY = getBridgeHeight();
  bridgeZs.forEach((bz) => {
    const rx = getRiverCenterX(bz);
    const rw = getRiverHalfWidth(bz);
    const spanW = (rw + 13) * 2;
    // Deck
    addSolidBox(spanW, 0.7, 12.6, rx, bridgeY - 0.35, bz, matConcrete, true, 'bridge', true);
    // Asphalt lane stripe running along the bridge (X-axis travel direction)
    const bridgeAsphalt = tex.asphalt.clone();
    bridgeAsphalt.needsUpdate = true;
    bridgeAsphalt.center.set(0.5, 0.5);
    bridgeAsphalt.rotation = Math.PI / 2;
    bridgeAsphalt.repeat.set(1, 3);
    const lane = new THREE.Mesh(
      new THREE.PlaneGeometry(spanW, 9.6),
      new THREE.MeshStandardMaterial({ map: bridgeAsphalt, roughness: 0.9 })
    );
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(rx, bridgeY + 0.03, bz);
    lane.receiveShadow = true;
    group.add(lane);
    // Guardrails
    addSolidBox(spanW, 1.1, 0.4, rx, bridgeY + 0.55, bz - 6.1, matDarkMetal, false, 'wall');
    addSolidBox(spanW, 1.1, 0.4, rx, bridgeY + 0.55, bz + 6.1, matDarkMetal, false, 'wall');
    // Bridge pillars & overhead steel truss
    for (let px = -spanW / 2 + 6; px <= spanW / 2 - 6; px += 12) {
      addSolidBox(1.2, 8.5, 1.2, rx + px, bridgeY - 4.5, bz - 5.2, matConcrete, false, 'wall', false);
      addSolidBox(1.2, 8.5, 1.2, rx + px, bridgeY - 4.5, bz + 5.2, matConcrete, false, 'wall', false);
      // Arch post
      addSolidBox(0.55, 5.2, 0.55, rx + px, bridgeY + 2.6, bz - 6.0, matDarkMetal, false, 'wall');
      addSolidBox(0.55, 5.2, 0.55, rx + px, bridgeY + 2.6, bz + 6.0, matDarkMetal, false, 'wall');
    }
    // Crossbeams
    for (let px = -spanW / 2 + 12; px <= spanW / 2 - 12; px += 12) {
      addSolidBox(0.45, 0.45, 12.2, rx + px, bridgeY + 5.1, bz, matDarkMetal, false, 'wall', false);
    }
    // Approach ramps down to bank
    for (const side of [-1, 1]) {
      const rampX = rx + side * (spanW / 2 + 3.2);
      const bankY = getTerrainHeight(rampX + side * 4, bz);
      const rampLen = 7.5;
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(rampLen, 0.6, 12.4), matConcrete);
      ramp.position.set(rampX, (bridgeY + bankY) * 0.5 - 0.2, bz);
      ramp.rotation.z = side * Math.atan2(bankY - bridgeY, rampLen);
      ramp.receiveShadow = true;
      group.add(ramp);
      // Smooth collision steps on approach
      for (let s = 0; s < 3; s++) {
        const t = (s + 0.5) / 3;
        const sx = rx + side * (spanW / 2 + t * rampLen);
        const sy = bridgeY * (1 - t) + bankY * t;
        collision.addAABB({
          minX: sx - rampLen / 6 - 0.5,
          maxX: sx + rampLen / 6 + 0.5,
          minY: sy - 2,
          maxY: sy + 0.05,
          minZ: bz - 6.2,
          maxZ: bz + 6.2,
          walkable: true,
          tag: 'bridge',
        });
      }
    }
  });

  // 5. POPULATE ALL POIs
  // IRONWORKS CITY (center)
  buildCityTower(-34, -36, 14, 12, 4);
  buildCityTower(-3, -38, 13, 13, 5);
  buildCityTower(-44, -6, 14, 12, 3);
  buildHouse(10, -14, 11, 10, 4.0, matPlasterWarm, 'west', 'high');
  buildHouse(-24, 18, 12, 9, 4.0, matBrick, 'north', 'high');
  buildHouse(2, 22, 11, 9, 4.0, matPlaster, 'north', 'medium');
  buildWarehouse(-56, -42, 16, 12, 6.2, 'high');
  // City street cover crates
  addSolidBox(2.2, 1.2, 1.1, -18, getTerrainHeight(-18, -16) + 0.6, -16, matCrate, true, 'crate');
  addSolidBox(2.2, 1.2, 1.1, -10, getTerrainHeight(-10, -24) + 0.6, -24, matCrate, true, 'crate');

  // --- IRONWORKS CITY STREETSCAPE: Sidewalks, Crosswalks, Street Lights & Market Stalls ---
  const streetLampGeo = new THREE.CylinderGeometry(0.11, 0.15, 6.2, 6);
  const lampHeadGeo = new THREE.BoxGeometry(1.1, 0.18, 0.42);
  const addStreetLight = (lx: number, lz: number, armDirX: number) => {
    const ly = getTerrainHeight(lx, lz);
    const pole = new THREE.Mesh(streetLampGeo, matDarkMetal);
    pole.position.set(lx, ly + 3.1, lz);
    pole.castShadow = true;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 0.12), matDarkMetal);
    arm.position.set(lx + armDirX * 0.8, ly + 6.1, lz);
    const bulb = new THREE.Mesh(lampHeadGeo, matWarmLamp);
    bulb.position.set(lx + armDirX * 1.45, ly + 5.95, lz);
    group.add(pole, arm, bulb);
  };
  for (const lz of [-30, -14, 14, 30]) {
    addStreetLight(-7.2, lz, 1);
    addStreetLight(7.2, lz, -1);
  }
  // Raised concrete sidewalks flanking the central city avenue
  for (const sx of [-7.5, 7.5]) {
    for (const sz of [-20, 20]) {
      const sy = getTerrainHeight(sx, sz);
      const curb = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.24, 24), matSidewalk);
      curb.position.set(sx, sy + 0.1, sz);
      curb.receiveShadow = true;
      group.add(curb);
    }
  }
  // Painted zebra crosswalk stripes at main city intersection
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe5e7eb, polygonOffset: true, polygonOffsetFactor: -2 });
  for (let i = -3; i <= 3; i++) {
    const stripeZ = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 3.2), stripeMat);
    stripeZ.rotation.x = -Math.PI / 2;
    stripeZ.position.set(i * 1.35, getTerrainHeight(i * 1.35, -8.5) + 0.08, -8.5);
    group.add(stripeZ);
    const stripeZ2 = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 3.2), stripeMat);
    stripeZ2.rotation.x = -Math.PI / 2;
    stripeZ2.position.set(i * 1.35, getTerrainHeight(i * 1.35, 8.5) + 0.08, 8.5);
    group.add(stripeZ2);
  }
  // Open-Air Market Square Stalls (canopy + wooden counter + cargo crate!)
  const stallDefs = [
    { x: -16, z: 10, color: 0xdc2626, rot: 0 },
    { x: -10, z: 10, color: 0x0284c7, rot: 0 },
    { x: 14,  z: -24, color: 0xd97706, rot: Math.PI / 2 },
    { x: 14,  z: -18, color: 0x16a34a, rot: Math.PI / 2 },
  ];
  for (const st of stallDefs) {
    const sy = getTerrainHeight(st.x, st.z);
    const sg = new THREE.Group();
    sg.position.set(st.x, sy, st.z);
    sg.rotation.y = st.rot;
    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.95, 1.35), matWood);
    counter.position.y = 0.48;
    counter.castShadow = true;
    counter.receiveShadow = true;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.16, 2.3), new THREE.MeshStandardMaterial({ color: st.color, roughness: 0.78 }));
    roof.position.y = 2.65;
    roof.rotation.x = 0.12;
    roof.castShadow = true;
    for (const px of [-1.85, 1.85]) {
      for (const pz of [-0.95, 0.95]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.6, 0.12), matDarkMetal);
        post.position.set(px, 1.3, pz);
        sg.add(post);
      }
    }
    sg.add(counter, roof);
    group.add(sg);
    collision.addAABB({
      minX: st.x - 1.9, maxX: st.x + 1.9,
      minY: sy, maxY: sy + 1.0,
      minZ: st.z - 0.85, maxZ: st.z + 0.85,
      walkable: false, tag: 'crate',
    });
    lootSpawns.push({ position: new THREE.Vector3(st.x, sy + 1.15, st.z), tier: 'medium' });
  }
  vehicleSpawns.push({ pos: new THREE.Vector3(-18, getTerrainHeight(-18, -2) + 0.5, -2), yaw: 0, type: 'car' });
  vehicleSpawns.push({ pos: new THREE.Vector3(16, getTerrainHeight(16, 2) + 0.5, 2), yaw: Math.PI / 2, type: 'motorcycle' });

  // ALPHA BASE (Military NE)
  buildWarehouse(230, -240, 18, 28, 7.6, 'high', true);
  buildWarehouse(268, -240, 18, 28, 7.6, 'high', true);
  buildHouse(245, -196, 14, 10, 4.2, matConcrete, 'north', 'high');
  buildWatchtower(208, -210);
  buildWatchtower(286, -210);
  const mbY = getTerrainHeight(245, -225);
  addSolidBox(44, 2.8, 0.7, 224, mbY + 1.4, -264, matConcrete, false, 'wall');
  addSolidBox(44, 2.8, 0.7, 276, mbY + 1.4, -264, matConcrete, false, 'wall');
  addSolidBox(0.7, 2.8, 48, 202, mbY + 1.4, -230, matConcrete, false, 'wall');
  addSolidBox(0.7, 2.8, 48, 294, mbY + 1.4, -230, matConcrete, false, 'wall');
  addSolidBox(2.2, 1.5, 2.2, 248, mbY + 0.75, -225, matCrate, true, 'crate');
  addSolidBox(2.2, 1.5, 2.2, 248, mbY + 0.75, -238, matCrate, true, 'crate');
  vehicleSpawns.push({ pos: new THREE.Vector3(245, mbY + 0.5, -212), yaw: Math.PI, type: 'jeep' });
  vehicleSpawns.push({ pos: new THREE.Vector3(218, mbY + 0.5, -196), yaw: -Math.PI / 2, type: 'pickup' });

  // OAKRIDGE SCHOOL (Central hall, twin classroom wings, walkable exterior stairs to roof!)
  const scY = getTerrainHeight(-185, -15);
  buildHouse(-185, -15, 22, 12, 4.4, matBrick, 'south', 'high');
  buildHouse(-206, -15, 14, 22, 4.4, matPlasterWarm, 'east', 'high');
  buildHouse(-164, -15, 14, 22, 4.4, matPlasterWarm, 'west', 'high');
  // Exterior staircase steps up to the school wing roof (multi-floor access!)
  for (let st = 0; st < 8; st++) {
    const sy = scY + 0.5 + st * 0.56;
    const sz = -1 + st * 1.1;
    addSolidBox(2.4, 0.56, 1.2, -185, sy, sz - 12, matStonePlinth, true, 'floor', true);
  }
  lootSpawns.push({ position: new THREE.Vector3(-185, scY + 5.4, -15), tier: 'high' });
  vehicleSpawns.push({ pos: new THREE.Vector3(-185, scY + 0.5, 16), yaw: Math.PI / 2, type: 'car' });

  // STEEL FACTORY (Huge industrial hall + twin tall smokestacks + loading bay)
  const faY = getTerrainHeight(225, 35);
  buildWarehouse(214, 35, 22, 32, 8.2, 'high', true);
  buildWarehouse(248, 42, 16, 24, 6.8, 'high', false);
  for (const sx of [200, 208]) {
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.2, 24, 12), matBrick);
    stack.position.set(sx, faY + 12, 18);
    stack.castShadow = true;
    group.add(stack);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1.6, 12), matWhiteTrim);
    band.position.set(sx, faY + 21, 18);
    group.add(band);
  }
  vehicleSpawns.push({ pos: new THREE.Vector3(236, faY + 0.5, 12), yaw: 0, type: 'pickup' });

  // SUNSET FARM (Red barn, grain silo, hay bales & cozy farmhouse)
  const fmY = getTerrainHeight(-245, -235);
  buildWarehouse(-252, -242, 16, 22, 6.6, 'medium', false);
  buildHouse(-224, -226, 12, 10, 3.8, matPlasterWarm, 'south', 'high');
  const silo = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 13, 16), matMetal);
  silo.position.set(-266, fmY + 6.5, -235);
  silo.castShadow = true;
  const siloDome = new THREE.Mesh(new THREE.SphereGeometry(3.2, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), matMetal);
  siloDome.position.set(-266, fmY + 13, -235);
  group.add(silo, siloDome);
  const hayMat = new THREE.MeshStandardMaterial({ color: 0xc9a24b, roughness: 0.95 });
  for (let h = 0; h < 6; h++) {
    addSolidBox(2.2, 1.4, 1.6, -235 + (h % 3) * 2.8, fmY + 0.7, -252 + Math.floor(h / 3) * 2.4, hayMat, true, 'crate');
  }
  vehicleSpawns.push({ pos: new THREE.Vector3(-232, fmY + 0.5, -214), yaw: Math.PI / 2, type: 'pickup' });

  // PINEWOOD VILLAGE (North village)
  buildHouse(-48, -280, 11, 9, 3.8, matPlasterWarm, 'south', 'medium');
  buildHouse(-18, -278, 10, 9, 3.8, matWood, 'south', 'normal');
  buildHouse(-46, -250, 12, 9, 3.8, matBrick, 'east', 'medium');
  buildHouse(-14, -248, 11, 10, 3.8, matPlaster, 'west', 'normal');
  buildHouse(-32, -264, 9, 8, 3.7, matPlasterBlue, 'north', 'normal');
  vehicleSpawns.push({ pos: new THREE.Vector3(-32, getTerrainHeight(-32, -288) + 0.5, -288), yaw: Math.PI / 2, type: 'car' });

  // PORT DEPOT (SE Warehouses)
  buildWarehouse(220, 224, 18, 24, 6.8, 'high', false);
  buildWarehouse(252, 242, 16, 22, 6.5, 'medium', false);
  buildHouse(220, 256, 10, 9, 3.8, matConcrete, 'north', 'medium');
  const pdY = getTerrainHeight(235, 235);
  addSolidBox(3.0, 2.7, 9.5, 240, pdY + 1.35, 214, new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.65 }), true, 'crate');
  addSolidBox(3.0, 2.7, 9.5, 245, pdY + 1.35, 214, new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.65 }), true, 'crate');
  addSolidBox(3.0, 2.7, 9.5, 238, pdY + 1.35, 258, new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.65 }), true, 'crate');
  vehicleSpawns.push({ pos: new THREE.Vector3(204, pdY + 0.5, 235), yaw: Math.PI / 2, type: 'jeep' });
  vehicleSpawns.push({ pos: new THREE.Vector3(252, pdY + 0.5, 214), yaw: 0, type: 'motorcycle' });

  // RIVERBEND (SW Village)
  buildHouse(-248, 256, 11, 9, 3.8, matPlasterWarm, 'east', 'medium');
  buildHouse(-220, 254, 10, 10, 3.8, matBrick, 'south', 'normal');
  buildHouse(-246, 280, 12, 9, 3.8, matWood, 'north', 'normal');
  buildHouse(-218, 280, 10, 8, 3.8, matPlaster, 'west', 'medium');
  vehicleSpawns.push({ pos: new THREE.Vector3(-235, getTerrainHeight(-235, 266) + 0.5, 266), yaw: Math.PI / 2, type: 'car' });

  // RADAR OUTPOST (North Hill)
  const roY = getTerrainHeight(15, -385);
  buildHouse(3, -382, 10, 9, 3.9, matConcrete, 'east', 'high');
  buildWatchtower(29, -385);
  addSolidBox(3.2, 9.5, 3.2, 15, roY + 4.75, -396, matDarkMetal, false, 'wall');
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(5.2, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.4),
    new THREE.MeshStandardMaterial({ color: 0xdde3ea, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide })
  );
  dish.position.set(15, roY + 12.2, -394);
  dish.rotation.x = Math.PI * 0.68;
  dish.castShadow = true;
  group.add(dish);
  lootSpawns.push({ position: new THREE.Vector3(15, roY + 0.55, -382), tier: 'high' });
  vehicleSpawns.push({ pos: new THREE.Vector3(15, roY + 0.5, -366), yaw: 0, type: 'motorcycle' });

  // SOUTH MILL
  buildWarehouse(-15, 345, 17, 22, 6.5, 'medium', false);
  buildHouse(10, 348, 10, 9, 3.8, matBrick, 'west', 'normal');
  vehicleSpawns.push({ pos: new THREE.Vector3(-30, getTerrainHeight(-30, 345) + 0.5, 345), yaw: Math.PI / 2, type: 'pickup' });

  // MERCY HOSPITAL (Detailed PBR medical complex with red cross on both visible facades, canopy, parapet & HVAC!)
  const hpY = getTerrainHeight(-155, 135);
  buildHouse(-155, 135, 18, 14, 5.2, matTowerConcrete, 'east', 'high');
  // Architectural parapet + rooftop medical penthouse + HVAC
  const hpParapet = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.75, 15.0), matStonePlinth);
  hpParapet.position.set(-155, hpY + 5.95, 135);
  const hpPent = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.2, 6.2), matTowerPlasterBlue);
  hpPent.position.set(-158, hpY + 7.1, 133);
  hpPent.castShadow = true;
  const hpHvac = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.3, 2.2), matMetal);
  hpHvac.position.set(-150, hpY + 6.65, 138);
  // South & East facade medical stripe bands + entrance canopy
  const medBandMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.55 });
  const hpBandS = new THREE.Mesh(new THREE.BoxGeometry(18.6, 0.55, 0.18), medBandMat);
  hpBandS.position.set(-155, hpY + 4.4, 142.22);
  const hpBandE = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.55, 14.6), medBandMat);
  hpBandE.position.set(-145.78, hpY + 4.4, 135);
  const hpCanopy = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.25, 5.8), medBandMat);
  hpCanopy.position.set(-144.3, hpY + 3.25, 135);
  hpCanopy.castShadow = true;
  // Visible framed windows on the wide South wall facing Riverbend!
  for (const wx of [-160.5, -155, -149.5]) {
    addWindowDetail(wx, hpY + 2.4, 142.28, 0);
  }
  // Red Cross emblems on both East AND South facades so landmark pops clearly!
  const redCrossMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.4, 0.16), redCrossMat);
  crossV.position.set(-145.6, hpY + 4.35, 135);
  crossV.rotation.y = Math.PI / 2;
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.65, 0.16), redCrossMat);
  crossH.position.set(-145.6, hpY + 4.35, 135);
  crossH.rotation.y = Math.PI / 2;
  const crossVS = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.4, 0.16), redCrossMat);
  crossVS.position.set(-155, hpY + 4.35, 142.34);
  const crossHS = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.65, 0.16), redCrossMat);
  crossHS.position.set(-155, hpY + 4.35, 142.34);
  group.add(hpParapet, hpPent, hpHvac, hpBandS, hpBandE, hpCanopy, crossV, crossH, crossVS, crossHS);
  lootSpawns.push({ position: new THREE.Vector3(-155, hpY + 0.9, 135), tier: 'high' });
  lootSpawns.push({ position: new THREE.Vector3(-151, hpY + 0.9, 138), tier: 'high' });
  vehicleSpawns.push({ pos: new THREE.Vector3(-139, hpY + 0.5, 135), yaw: Math.PI / 2, type: 'pickup' });

  // FUEL STATION at (-18, 145) (Drive close to auto-refuel!)
  const fsY = getTerrainHeight(-18, 145);
  addSolidBox(18, 0.35, 14, -18, fsY + 0.15, 145, matStonePlinth, true, 'floor', false);
  for (const sx of [-7, 7]) {
    for (const sz of [-5, 5]) {
      addSolidBox(0.45, 5.2, 0.45, -18 + sx, fsY + 2.7, 145 + sz, matDarkMetal, false, 'wall');
    }
  }
  addSolidBox(16, 0.65, 12, -18, fsY + 5.5, 145, new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45 }), true, 'roof');
  addSolidBox(0.85, 1.8, 0.65, -21, fsY + 1.0, 145, new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 }), false, 'crate');
  addSolidBox(0.85, 1.8, 0.65, -15, fsY + 1.0, 145, new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 }), false, 'crate');
  buildHouse(-32, 145, 9, 8, 3.6, matPlaster, 'east', 'medium');
  vehicleSpawns.push({ pos: new THREE.Vector3(-18, fsY + 0.5, 156), yaw: 0, type: 'pickup' });

  // Speedboats docked cleanly in the winding river across the expanded map!
  for (const bz of [-160, 62, 200, 340]) {
    const rx = getRiverCenterX(bz);
    vehicleSpawns.push({ pos: new THREE.Vector3(rx, WATER_LEVEL, bz), yaw: 0.15, type: 'boat' });
  }

  // Fuel Station barrels & Mercy Hospital beds (adds rich storytelling detail!)
  barrelAnchors.push({ x: -12.5, y: fsY + 0.32, z: 141, rot: 0.4 });
  barrelAnchors.push({ x: -11.7, y: fsY + 0.32, z: 141.6, rot: 1.5 });
  barrelAnchors.push({ x: -24.0, y: fsY + 0.32, z: 148, rot: 2.1 });
  bedAnchors.push({ x: -159, y: hpY + 0.42, z: 132, rot: 0 });
  bedAnchors.push({ x: -159, y: hpY + 0.42, z: 138, rot: 0 });
  chairAnchors.push({ x: -152, y: hpY + 0.42, z: 138, rot: Math.PI });

  // Crisp elevated asphalt road network overlay segments (matching terrain.ts highways!)
  const addRoadStrip = (x0: number, z0: number, x1: number, z1: number, width = 9.2) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const steps = Math.max(8, Math.floor(len / 14));
    const dirAngle = Math.atan2(dx, dz);
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const mx = x0 + dx * ((t0 + t1) * 0.5);
      const mz = z0 + dz * ((t0 + t1) * 0.5);
      const rx = getRiverCenterX(mz);
      const rw = getRiverHalfWidth(mz);
      if (Math.abs(mx - rx) < rw + 10) continue; // bridges handle water crossings!
      const h0 = getTerrainHeight(x0 + dx * t0, z0 + dz * t0);
      const h1 = getTerrainHeight(x0 + dx * t1, z0 + dz * t1);
      if (h0 < WATER_LEVEL + 0.3 || h1 < WATER_LEVEL + 0.3) continue;
      const segLen = len / steps + 0.35;
      const slope = Math.atan2(h1 - h0, len / steps);
      const seg = new THREE.Mesh(new THREE.PlaneGeometry(width, segLen), matAsphaltRoad);
      seg.position.set(mx, (h0 + h1) * 0.5 + 0.14, mz);
      seg.rotation.order = 'YXZ';
      seg.rotation.y = dirAngle;
      seg.rotation.x = -Math.PI / 2 - slope;
      seg.receiveShadow = true;
      group.add(seg);
    }
  };
  addRoadStrip(-420, 2, 420, 2);
  addRoadStrip(-18, -410, -18, 410);
  addRoadStrip(-280, -225, 280, -225);
  addRoadStrip(-240, 145, 260, 145);
  addRoadStrip(-265, 265, 265, 265);
  addRoadStrip(-215, -260, -215, 280);

  // Roadside wooden utility poles / streetlights along main north-south highway
  const poleMat = new THREE.MeshStandardMaterial({ map: tex.wood, color: 0x5c4632, roughness: 0.9 });
  for (let pz = -300; pz <= 300; pz += 42) {
    const py = getTerrainHeight(-11.2, pz);
    if (py < WATER_LEVEL + 0.5) continue;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 7.6, 6), poleMat);
    pole.position.set(-11.2, py + 3.8, pz);
    pole.castShadow = true;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 0.14), matDarkMetal);
    arm.position.set(-12.0, py + 7.4, pz);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), matWarmLamp);
    bulb.position.set(-12.75, py + 7.22, pz);
    group.add(pole, arm, bulb);
  }

  // Extra scenic roadside & field vehicles
  const roadExtras: Array<[number, number, number, 'car' | 'jeep' | 'pickup' | 'motorcycle' | 'buggy']> = [
    [-115, 2, Math.PI / 2, 'car'],
    [155, 2, -Math.PI / 2, 'pickup'],
    [-18, -145, 0, 'jeep'],
    [-18, 210, Math.PI, 'motorcycle'],
    [325, -40, 0.4, 'buggy'],
    [-325, 55, -0.5, 'buggy'],
  ];
  roadExtras.forEach(([vx, vz, vyaw, vtype]) => {
    vehicleSpawns.push({ pos: new THREE.Vector3(vx, getTerrainHeight(vx, vz) + 0.5, vz), yaw: vyaw, type: vtype });
  });

  // Extra scattered outdoor tactical loot spots + destructible wooden crates & explosive fuel barrels!
  const dCrateGeo = new THREE.BoxGeometry(1.2, 1.1, 1.2);
  const dCrateMat = new THREE.MeshStandardMaterial({ color: 0x8b5e34, roughness: 0.9 });
  const dBarrelGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.25, 12);
  const dBarrelMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.35 });
  for (let pIdx = 0; pIdx < POIS.length; pIdx++) {
    const poi = POIS[pIdx];
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + pIdx * 0.5;
      const rad = 14 + (k % 2) * 8;
      const px = poi.x + Math.cos(ang) * rad;
      const pz = poi.z + Math.sin(ang) * rad;
      const py = getTerrainHeight(px, pz);
      if (py < WATER_LEVEL + 0.6) continue;
      const isBarrel = k % 2 === 1;
      const m = new THREE.Mesh(isBarrel ? dBarrelGeo : dCrateGeo, isBarrel ? dBarrelMat : dCrateMat);
      m.position.set(px, py + (isBarrel ? 0.625 : 0.55), pz);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      destructibleProps.push({
        id: `prop_${destructibleProps.length}`,
        kind: isBarrel ? 'barrel' : 'crate',
        mesh: m,
        pos: m.position.clone(),
        hp: isBarrel ? 45 : 65,
        maxHp: isBarrel ? 45 : 65,
        broken: false,
      });
    }
  }
  for (let i = 0; i < 65; i++) {
    const lx = (rng() - 0.5) * 760;
    const lz = (rng() - 0.5) * 760;
    const lh = getTerrainHeight(lx, lz);
    if (lh < WATER_LEVEL + 0.8) continue;
    lootSpawns.push({ position: new THREE.Vector3(lx, lh + 0.55, lz), tier: 'normal' });
  }

  // 6. INSTANCED TREES (Pine & Broadleaf) + ROCKS + GRASS TUFTS
  const isClearOfPOIsAndRoads = (x: number, z: number, minPad = 2): boolean => {
    if (getRoadFactor(x, z) > 0.05) return false;
    const rx = getRiverCenterX(z);
    const rw = getRiverHalfWidth(z);
    if (Math.abs(x - rx) < rw + 4) return false;
    for (let i = 0; i < POIS.length; i++) {
      const p = POIS[i];
      if (Math.hypot(x - p.x, z - p.z) < p.radius * 0.78 + minPad) return false;
    }
    return true;
  };

  // Trunks + Canopy instanced across expanded 1120m island
  const treePositions: { x: number; y: number; z: number; s: number; rot: number; pine: boolean }[] = [];
  for (let i = 0; i < 720; i++) {
    const x = (rng() - 0.5) * (WORLD_SIZE - 56);
    const z = (rng() - 0.5) * (WORLD_SIZE - 56);
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.8 || y > 29) continue;
    if (!isClearOfPOIsAndRoads(x, z, 3)) continue;
    treePositions.push({
      x, y, z,
      s: 0.78 + rng() * 0.72,
      rot: rng() * Math.PI * 2,
      pine: y > 10 || rng() > 0.45,
    });
  }

  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.42, 4.6, 8);
  const trunkMat = new THREE.MeshStandardMaterial({ map: tex.bark, bumpMap: tex.bark, bumpScale: 0.08, roughness: 0.96 });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;

  const pineCount = treePositions.filter((t) => t.pine).length;
  const oakCount = treePositions.length - pineCount;

  // Realistic 4-tier textured pine/spruce boughs (dark lower -> sunlit crown)
  const pineTier1Geo = new THREE.ConeGeometry(3.05, 3.3, 9);
  const pineTier1Mat = new THREE.MeshStandardMaterial({ map: tex.pineNeedles, bumpMap: tex.pineNeedles, bumpScale: 0.06, color: 0x264429, roughness: 0.92 });
  const pineTier1Inst = new THREE.InstancedMesh(pineTier1Geo, pineTier1Mat, Math.max(1, pineCount));
  pineTier1Inst.castShadow = true;
  pineTier1Inst.receiveShadow = true;

  const pineTier2Geo = new THREE.ConeGeometry(2.55, 3.2, 9);
  const pineTier2Mat = new THREE.MeshStandardMaterial({ map: tex.pineNeedles, bumpMap: tex.pineNeedles, bumpScale: 0.06, color: 0x2e5430, roughness: 0.92 });
  const pineTier2Inst = new THREE.InstancedMesh(pineTier2Geo, pineTier2Mat, Math.max(1, pineCount));
  pineTier2Inst.castShadow = true;

  const pineTier3Geo = new THREE.ConeGeometry(1.95, 3.0, 9);
  const pineTier3Mat = new THREE.MeshStandardMaterial({ map: tex.pineNeedles, bumpMap: tex.pineNeedles, bumpScale: 0.06, color: 0x396839, roughness: 0.9 });
  const pineTier3Inst = new THREE.InstancedMesh(pineTier3Geo, pineTier3Mat, Math.max(1, pineCount));
  pineTier3Inst.castShadow = true;

  const pineTier4Geo = new THREE.ConeGeometry(1.25, 2.7, 8);
  const pineTier4Mat = new THREE.MeshStandardMaterial({ map: tex.pineNeedles, color: 0x467c42, roughness: 0.9 });
  const pineTier4Inst = new THREE.InstancedMesh(pineTier4Geo, pineTier4Mat, Math.max(1, pineCount));

  // Shared GPU wind-sway hook for forest canopies (anchored lightly so trees breathe with weather!)
  const canopyWindUniforms = { uTime: { value: 0 }, uWind: { value: 0.06 } };
  const attachCanopyWind = (mat: THREE.MeshStandardMaterial, strength = 1.0) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = canopyWindUniforms.uTime;
      shader.uniforms.uWind = canopyWindUniforms.uWind;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float cPhase = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
          #else
            float cPhase = 0.0;
          #endif
          transformed.x += sin(uTime * 1.35 + cPhase) * uWind * ${strength.toFixed(2)};
          transformed.z += cos(uTime * 1.05 + cPhase * 0.8) * uWind * ${(strength * 0.65).toFixed(2)};`
        );
    };
  };
  attachCanopyWind(pineTier1Mat, 0.55);
  attachCanopyWind(pineTier2Mat, 0.78);
  attachCanopyWind(pineTier3Mat, 1.0);
  attachCanopyWind(pineTier4Mat, 1.25);

  // Realistic multi-lobe broadleaf oak/maple canopies (3 overlapping textured clusters per tree!)
  const oakGeo = new THREE.IcosahedronGeometry(2.25, 1);
  const oakMatA = new THREE.MeshStandardMaterial({ map: tex.foliage, bumpMap: tex.foliage, bumpScale: 0.08, color: 0x3e692c, roughness: 0.92 });
  const oakMatB = new THREE.MeshStandardMaterial({ map: tex.foliage, bumpMap: tex.foliage, bumpScale: 0.08, color: 0x4f7e34, roughness: 0.9 });
  const oakMatC = new THREE.MeshStandardMaterial({ map: tex.foliage, color: 0x628f3d, roughness: 0.88 });
  attachCanopyWind(oakMatA, 0.85);
  attachCanopyWind(oakMatB, 1.05);
  attachCanopyWind(oakMatC, 1.2);
  const oakInstA = new THREE.InstancedMesh(oakGeo, oakMatA, Math.max(1, oakCount));
  const oakInstB = new THREE.InstancedMesh(oakGeo, oakMatB, Math.max(1, oakCount));
  const oakInstC = new THREE.InstancedMesh(oakGeo, oakMatC, Math.max(1, oakCount));
  oakInstA.castShadow = true;
  oakInstA.receiveShadow = true;
  oakInstB.castShadow = true;
  oakInstC.castShadow = true;

  const dummy = new THREE.Object3D();
  const varColor = new THREE.Color();
  let pIdx = 0;
  let oIdx = 0;
  treePositions.forEach((t, i) => {
    dummy.position.set(t.x, t.y + 2.1 * t.s, t.z);
    dummy.rotation.set(0, t.rot, 0);
    dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    collision.addCylinder({
      x: t.x, z: t.z,
      yMin: t.y, yMax: t.y + 4.4 * t.s,
      radius: 0.36 * t.s,
      tag: 'tree',
    });

    if (t.pine) {
      const shade = 0.84 + rng() * 0.32;
      varColor.setRGB(shade, shade * (0.96 + rng() * 0.08), shade * 0.92);
      pineTier1Inst.setColorAt(pIdx, varColor);
      pineTier2Inst.setColorAt(pIdx, varColor);
      pineTier3Inst.setColorAt(pIdx, varColor);
      pineTier4Inst.setColorAt(pIdx, varColor);
      dummy.scale.setScalar(t.s);
      dummy.position.set(t.x, t.y + 3.8 * t.s, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.updateMatrix();
      pineTier1Inst.setMatrixAt(pIdx, dummy.matrix);

      dummy.position.set(t.x, t.y + 5.6 * t.s, t.z);
      dummy.rotation.set(0, t.rot + 0.65, 0);
      dummy.updateMatrix();
      pineTier2Inst.setMatrixAt(pIdx, dummy.matrix);

      dummy.position.set(t.x, t.y + 7.2 * t.s, t.z);
      dummy.rotation.set(0, t.rot + 1.3, 0);
      dummy.updateMatrix();
      pineTier3Inst.setMatrixAt(pIdx, dummy.matrix);

      dummy.position.set(t.x, t.y + 8.7 * t.s, t.z);
      dummy.rotation.set(0, t.rot + 2.1, 0);
      dummy.updateMatrix();
      pineTier4Inst.setMatrixAt(pIdx, dummy.matrix);
      pIdx++;
    } else {
      const shade = 0.82 + rng() * 0.36;
      const warmTint = rng() > 0.72 ? 1.18 : 1.0; // subtle autumn/sunlit crowns
      varColor.setRGB(shade * warmTint, shade, shade * 0.88);
      oakInstA.setColorAt(oIdx, varColor);
      oakInstB.setColorAt(oIdx, varColor);
      oakInstC.setColorAt(oIdx, varColor);
      const ca = Math.cos(t.rot);
      const sa = Math.sin(t.rot);
      dummy.rotation.set(0.1, t.rot, 0.08);
      dummy.position.set(t.x, t.y + 5.3 * t.s, t.z);
      dummy.scale.set(t.s * 1.15, t.s * 0.85, t.s * 1.1);
      dummy.updateMatrix();
      oakInstA.setMatrixAt(oIdx, dummy.matrix);

      dummy.position.set(t.x + ca * 1.35 * t.s, t.y + 4.8 * t.s, t.z + sa * 1.35 * t.s);
      dummy.scale.set(t.s * 0.82, t.s * 0.72, t.s * 0.82);
      dummy.updateMatrix();
      oakInstB.setMatrixAt(oIdx, dummy.matrix);

      dummy.position.set(t.x - ca * 1.15 * t.s, t.y + 5.95 * t.s, t.z - sa * 1.1 * t.s);
      dummy.scale.set(t.s * 0.76, t.s * 0.68, t.s * 0.76);
      dummy.updateMatrix();
      oakInstC.setMatrixAt(oIdx, dummy.matrix);
      oIdx++;
    }
  });
  group.add(trunkInst, pineTier1Inst, pineTier2Inst, pineTier3Inst, pineTier4Inst, oakInstA, oakInstB, oakInstC);

  // Dead / weathered leafless trees with splayed branches along ridges and dry slopes
  const deadMat = new THREE.MeshStandardMaterial({ color: 0x5c5146, map: tex.bark, roughness: 0.98 });
  const deadTrunkGeo = new THREE.CylinderGeometry(0.11, 0.34, 5.2, 6);
  const deadBranchGeo = new THREE.CylinderGeometry(0.05, 0.12, 2.4, 5);
  const deadCount = 34;
  const deadTrunks = new THREE.InstancedMesh(deadTrunkGeo, deadMat, deadCount);
  const deadBranches = new THREE.InstancedMesh(deadBranchGeo, deadMat, deadCount * 2);
  deadTrunks.castShadow = true;
  let dPlaced = 0;
  for (let i = 0; i < 200 && dPlaced < deadCount; i++) {
    const dx = (rng() - 0.5) * (WORLD_SIZE - 80);
    const dz = (rng() - 0.5) * (WORLD_SIZE - 80);
    const dy = getTerrainHeight(dx, dz);
    if (dy < 8.5 || !isClearOfPOIsAndRoads(dx, dz, 3)) continue;
    const ds = 0.85 + rng() * 0.55;
    const dr = rng() * Math.PI * 2;
    dummy.position.set(dx, dy + 2.2 * ds, dz);
    dummy.rotation.set((rng() - 0.5) * 0.14, dr, (rng() - 0.5) * 0.14);
    dummy.scale.setScalar(ds);
    dummy.updateMatrix();
    deadTrunks.setMatrixAt(dPlaced, dummy.matrix);

    for (let b = 0; b < 2; b++) {
      dummy.position.set(dx + Math.cos(dr + b * 2.2) * 0.45 * ds, dy + (3.1 + b * 0.85) * ds, dz + Math.sin(dr + b * 2.2) * 0.45 * ds);
      dummy.rotation.set(0.72 * (b === 0 ? 1 : -1), dr + b * 1.9, 0.55);
      dummy.scale.setScalar(ds * 0.9);
      dummy.updateMatrix();
      deadBranches.setMatrixAt(dPlaced * 2 + b, dummy.matrix);
    }
    collision.addCylinder({ x: dx, z: dz, yMin: dy, yMax: dy + 4.4 * ds, radius: 0.28 * ds, tag: 'tree' });
    dPlaced++;
  }
  deadTrunks.count = dPlaced;
  deadBranches.count = dPlaced * 2;
  group.add(deadTrunks, deadBranches);

  // Rocks (instanced)
  const rockPositions: { x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number }[] = [];
  for (let i = 0; i < 160; i++) {
    const x = (rng() - 0.5) * (WORLD_SIZE - 50);
    const z = (rng() - 0.5) * (WORLD_SIZE - 50);
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.3) continue;
    if (!isClearOfPOIsAndRoads(x, z, 2)) continue;
    const base = 1.0 + rng() * 2.2;
    rockPositions.push({
      x, y, z,
      sx: base * (0.9 + rng() * 0.5),
      sy: base * (0.55 + rng() * 0.45),
      sz: base * (0.9 + rng() * 0.5),
      rot: rng() * Math.PI * 2,
    });
  }
  // Natural shoreline boulders lining the riverbanks!
  for (let i = 0; i < 95; i++) {
    const rz = (rng() - 0.5) * (WORLD_SIZE - 120);
    const side = rng() > 0.5 ? 1 : -1;
    const rcx = getRiverCenterX(rz);
    const rw = getRiverHalfWidth(rz);
    const rx = rcx + side * (rw + (rng() - 0.3) * 4.0);
    const ry = getTerrainHeight(rx, rz);
    if (ry < WATER_LEVEL - 0.6 || ry > WATER_LEVEL + 2.2) continue;
    if (getRoadFactor(rx, rz) > 0.15) continue;
    const bs = 0.7 + rng() * 1.45;
    rockPositions.push({ x: rx, y: ry, z: rz, sx: bs * 1.3, sy: bs * 0.5, sz: bs * 1.15, rot: rng() * Math.PI * 2 });
  }
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f7370, roughness: 0.96, flatShading: true });
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockPositions.length);
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;
  rockPositions.forEach((r, i) => {
    dummy.position.set(r.x, r.y + r.sy * 0.35, r.z);
    dummy.rotation.set(r.rot * 0.3, r.rot, r.rot * 0.2);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
    if (r.sx > 1.35) {
      collision.addAABB({
        minX: r.x - r.sx * 0.65,
        maxX: r.x + r.sx * 0.65,
        minY: r.y - 0.5,
        maxY: r.y + r.sy * 1.15,
        minZ: r.z - r.sz * 0.65,
        maxZ: r.z + r.sz * 0.65,
        walkable: true,
        tag: 'rock',
      });
    }
  });
  group.add(rockInst);

  // Grass tufts (natural crossed-blade alpha cards with per-tuft GPU wind sway — zero sharp cone spikes!)
  const grassCount = 2200;
  const tuftCanvas = document.createElement('canvas');
  tuftCanvas.width = 128;
  tuftCanvas.height = 128;
  const tCtx = tuftCanvas.getContext('2d')!;
  tCtx.clearRect(0, 0, 128, 128);
  for (let b = 0; b < 11; b++) {
    const bx = 22 + b * 8.2 + (b % 2) * 3;
    const h = 58 + ((b * 29) % 54);
    const lean = ((b - 5) * 4.2);
    const grd = tCtx.createLinearGradient(bx, 128, bx + lean, 128 - h);
    grd.addColorStop(0, '#364d21');
    grd.addColorStop(0.55, '#597a32');
    grd.addColorStop(1, '#84a34a');
    tCtx.fillStyle = grd;
    tCtx.beginPath();
    tCtx.moveTo(bx - 5.5, 128);
    tCtx.quadraticCurveTo(bx + lean * 0.4, 128 - h * 0.55, bx + lean, 128 - h);
    tCtx.quadraticCurveTo(bx + lean * 0.5 + 3, 128 - h * 0.45, bx + 5.5, 128);
    tCtx.closePath();
    tCtx.fill();
  }
  const tuftTex = new THREE.CanvasTexture(tuftCanvas);
  tuftTex.colorSpace = THREE.SRGBColorSpace;
  const bladeGeo = new THREE.PlaneGeometry(0.95, 0.56);
  const bladeWindUniforms = {
    uTime: { value: 0 },
    uWind: { value: 0.045 },
  };
  const bladeMat = new THREE.MeshStandardMaterial({
    map: tuftTex,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.92,
  });
  bladeMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = bladeWindUniforms.uTime;
    shader.uniforms.uWind = bladeWindUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float bladeTip = clamp(position.y + 0.36, 0.0, 1.0);
        #ifdef USE_INSTANCING
          float bladePhase = instanceMatrix[3].x * 0.27 + instanceMatrix[3].z * 0.19;
        #else
          float bladePhase = 0.0;
        #endif
        transformed.x += sin(uTime * 2.2 + bladePhase) * uWind * bladeTip * bladeTip;
        transformed.z += cos(uTime * 1.65 + bladePhase * 0.75) * uWind * 0.55 * bladeTip * bladeTip;`
      );
  };
  const grassInst = new THREE.InstancedMesh(bladeGeo, bladeMat, grassCount);
  let placedGrass = 0;
  for (let i = 0; i < grassCount * 2 && placedGrass < grassCount; i++) {
    const x = (rng() - 0.5) * 520;
    const z = (rng() - 0.5) * 520;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.6 || y > 17 || getRoadFactor(x, z) > 0.2) continue;
    dummy.position.set(x, y + 0.28, z);
    dummy.rotation.set((rng() - 0.5) * 0.22, rng() * Math.PI * 2, (rng() - 0.5) * 0.22);
    dummy.scale.set(1 + rng() * 1.15, 0.72 + rng() * 0.95, 1);
    dummy.updateMatrix();
    grassInst.setMatrixAt(placedGrass++, dummy.matrix);
    const gShade = 0.78 + rng() * 0.42;
    varColor.setRGB(gShade * (rng() > 0.75 ? 1.2 : 0.96), gShade, gShade * 0.85);
    grassInst.setColorAt(placedGrass - 1, varColor);
  }
  grassInst.count = placedGrass;
  group.add(grassInst);

  // Instanced wildflowers scattered across sunny meadows
  const flowerCount = 480;
  const flowerGeo = new THREE.DodecahedronGeometry(0.14, 0);
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
  const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  const flowerPalette = [0xfef08a, 0xf8fafc, 0xc4b5fd, 0xfbcfe8, 0xfdba74];
  let placedFlowers = 0;
  for (let i = 0; i < flowerCount * 2 && placedFlowers < flowerCount; i++) {
    const fx = (rng() - 0.5) * 460;
    const fz = (rng() - 0.5) * 460;
    const fy = getTerrainHeight(fx, fz);
    if (fy < WATER_LEVEL + 0.8 || fy > 15 || getRoadFactor(fx, fz) > 0.2) continue;
    dummy.position.set(fx, fy + 0.34, fz);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(0.8 + rng() * 0.8, 0.7 + rng() * 0.5, 0.8 + rng() * 0.8);
    dummy.updateMatrix();
    flowerInst.setMatrixAt(placedFlowers, dummy.matrix);
    varColor.setHex(flowerPalette[Math.floor(rng() * flowerPalette.length)]);
    flowerInst.setColorAt(placedFlowers, varColor);
    placedFlowers++;
  }
  flowerInst.count = placedFlowers;
  group.add(flowerInst);

  // Lightweight ambient drifting leaves / pollen / desert dust motes
  const leafCount = 180;
  const leafPos = new Float32Array(leafCount * 3);
  for (let i = 0; i < leafCount; i++) {
    leafPos[i * 3] = (rng() - 0.5) * 84;
    leafPos[i * 3 + 1] = rng() * 24;
    leafPos[i * 3 + 2] = (rng() - 0.5) * 84;
  }
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.BufferAttribute(leafPos, 3));
  const leafMat = new THREE.PointsMaterial({ color: 0xbfdb82, size: 0.26, transparent: true, opacity: 0.72, depthWrite: false });
  const ambientLeaves = new THREE.Points(leafGeo, leafMat);
  group.add(ambientLeaves);

  // Collect forest fern & flowering bush transforms for real CC0 Poly Haven GLTF instancing!
  const fernTransforms: THREE.Matrix4[] = [];
  for (let i = 0; i < 200; i++) {
    const fx = (rng() - 0.5) * 680;
    const fz = (rng() - 0.5) * 680;
    const fy = getTerrainHeight(fx, fz);
    if (fy < WATER_LEVEL + 0.55 || fy > 22 || !isClearOfPOIsAndRoads(fx, fz, 1)) continue;
    dummy.position.set(fx, fy - 0.04, fz);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.setScalar(1.3 + rng() * 1.15);
    dummy.updateMatrix();
    fernTransforms.push(dummy.matrix.clone());
  }
  const shrubTransforms: THREE.Matrix4[] = [];
  for (let i = 0; i < 160; i++) {
    const sx = (rng() - 0.5) * 640;
    const sz = (rng() - 0.5) * 640;
    const sy = getTerrainHeight(sx, sz);
    if (sy < WATER_LEVEL + 0.6 || sy > 20 || !isClearOfPOIsAndRoads(sx, sz, 1)) continue;
    dummy.position.set(sx, sy - 0.02, sz);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.setScalar(13 + rng() * 9);
    dummy.updateMatrix();
    shrubTransforms.push(dummy.matrix.clone());
  }

  // Upgrade all world materials asynchronously to real Poly Haven CC0 1K PBR sets (Albedo + Normal + Roughness!)
  const pbrBindings: PbrBinding[] = [
    { material: terrainMat, textureName: 'aerial_grass_rock', repeatX: 64, repeatY: 64, normalScale: 1.15, keepColor: true, roughnessOverride: 0.96 },
    { material: matConcrete, textureName: 'concrete_wall_003', repeatX: 2, repeatY: 2, normalScale: 1.05 },
    { material: matTowerConcrete, textureName: 'concrete_wall_003', repeatX: 4, repeatY: 5, normalScale: 1.15 },
    { material: matTowerPlasterBlue, textureName: 'plastered_wall_02', repeatX: 4, repeatY: 5, normalScale: 1.0 },
    { material: matTowerPlasterWarm, textureName: 'plastered_wall_02', repeatX: 4, repeatY: 5, normalScale: 1.0 },
    { material: matTowerBrick, textureName: 'red_brick', repeatX: 4, repeatY: 5, normalScale: 1.35 },
    { material: matSidewalk, textureName: 'concrete_wall_003', repeatX: 2, repeatY: 6, normalScale: 0.9 },
    { material: matStonePlinth, textureName: 'concrete_wall_003', repeatX: 2, repeatY: 1, normalScale: 1.15 },
    { material: matBrick, textureName: 'red_brick', repeatX: 2, repeatY: 2, normalScale: 1.3 },
    { material: matPlaster, textureName: 'plastered_wall_02', repeatX: 2, repeatY: 2, normalScale: 0.95 },
    { material: matPlasterWarm, textureName: 'plastered_wall_02', repeatX: 2, repeatY: 2, normalScale: 0.95 },
    { material: matPlasterBlue, textureName: 'plastered_wall_02', repeatX: 2, repeatY: 2, normalScale: 0.95 },
    { material: matWood, textureName: 'oak_wood_planks', repeatX: 2, repeatY: 2, normalScale: 1.1 },
    { material: matMetal, textureName: 'corrugated_iron_02', repeatX: 2, repeatY: 2, normalScale: 1.15, roughnessOverride: 0.55 },
    { material: matRoof, textureName: 'clay_roof_tiles_02', repeatX: 2, repeatY: 2, normalScale: 1.3 },
    { material: trunkMat, textureName: 'bark_brown_02', repeatX: 2, repeatY: 3, normalScale: 1.4 },
    { material: rockMat, textureName: 'rock_05', repeatX: 2, repeatY: 2, normalScale: 1.45 },
    { material: matAsphaltRoad, textureName: 'asphalt_02', repeatX: 1, repeatY: 2, normalScale: 0.95 },
  ];
  applyPbrBindings(pbrBindings);

  // Mount real CC0 Poly Haven GLTF models cleanly once downloaded (interiors, barrels, crates, rocks, ferns, shrubs!)
  loadEnvProps().then((lib) => {
    // 1. Interior wooden tables
    if (lib.wooden_table_02) {
      for (const a of tableAnchors) {
        const m = lib.wooden_table_02.clone(true);
        m.position.set(a.x, a.y, a.z);
        m.rotation.y = a.rot;
        m.scale.set(1.45, 1.0, 1.35);
        propGroup.add(m);
      }
    }
    // 2. Interior beds
    if (lib.vintage_day_bed) {
      for (const a of bedAnchors) {
        const m = lib.vintage_day_bed.clone(true);
        m.position.set(a.x, a.y, a.z);
        m.rotation.y = a.rot;
        m.scale.setScalar(1.0);
        propGroup.add(m);
      }
    }
    // 3. Chairs
    if (lib.plastic_monobloc_chair_01) {
      for (const a of chairAnchors) {
        const m = lib.plastic_monobloc_chair_01.clone(true);
        m.position.set(a.x, a.y, a.z);
        m.rotation.y = a.rot;
        propGroup.add(m);
      }
    }
    // 4. Industrial wooden crates
    if (lib.wooden_crate_02) {
      for (const a of crateAnchors) {
        const m = lib.wooden_crate_02.clone(true);
        m.position.set(a.x, a.y, a.z);
        m.rotation.y = a.rot;
        m.scale.setScalar(a.s);
        propGroup.add(m);
      }
    }
    // 5. Instanced steel oil/fuel drums around warehouses & fuel station
    if (lib.barrel_03 && barrelAnchors.length > 0) {
      const part = extractFirstMesh(lib.barrel_03);
      if (part) {
        const bInst = new THREE.InstancedMesh(part.geometry, part.material, barrelAnchors.length);
        bInst.castShadow = true;
        bInst.receiveShadow = true;
        barrelAnchors.forEach((a, i) => {
          dummy.position.set(a.x, a.y, a.z);
          dummy.rotation.set(0, a.rot, 0);
          dummy.scale.setScalar(1.05);
          dummy.updateMatrix();
          bInst.setMatrixAt(i, dummy.matrix);
        });
        propGroup.add(bInst);
      }
    }
    // 6. Replace flat dodecahedron rocks with real sculpted GLTF boulders (InstancedMesh!)
    if (lib.moon_rock_02 && rockPositions.length > 0) {
      const part = extractFirstMesh(lib.moon_rock_02);
      if (part) {
        const rInst = new THREE.InstancedMesh(part.geometry, rockMat, rockPositions.length);
        rInst.castShadow = true;
        rInst.receiveShadow = true;
        rockPositions.forEach((r, i) => {
          dummy.position.set(r.x, r.y - 0.15, r.z);
          dummy.rotation.set(0, r.rot, 0);
          dummy.scale.set(r.sx * 6.8, r.sy * 6.8, r.sz * 6.8);
          dummy.updateMatrix();
          rInst.setMatrixAt(i, dummy.matrix);
        });
        rockInst.visible = false;
        propGroup.add(rInst);
      }
    }
    // 7. Instanced real forest ferns
    if (lib.fern_02 && fernTransforms.length > 0) {
      const part = extractFirstMesh(lib.fern_02);
      if (part) {
        const fInst = new THREE.InstancedMesh(part.geometry, part.material, fernTransforms.length);
        fInst.receiveShadow = true;
        fernTransforms.forEach((mat, i) => fInst.setMatrixAt(i, mat));
        propGroup.add(fInst);
      }
    }
    // 8. Instanced real flowering wild shrubs
    if (lib.shrub_sorrel_01 && shrubTransforms.length > 0) {
      const part = extractFirstMesh(lib.shrub_sorrel_01);
      if (part) {
        const sInst = new THREE.InstancedMesh(part.geometry, part.material, shrubTransforms.length);
        sInst.receiveShadow = true;
        shrubTransforms.forEach((mat, i) => sInst.setMatrixAt(i, mat));
        propGroup.add(sInst);
      }
    }
  });

  // 7. WEATHER PARTICLES (rain/dust streaks)
  const particleCount = 1200;
  const pPos = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 90;
    pPos[i * 3 + 1] = Math.random() * 45;
    pPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pMat = new THREE.PointsMaterial({
    color: 0xcbe4f5,
    size: 0.22,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const weatherParticles = new THREE.Points(pGeo, pMat);
  group.add(weatherParticles);

  const setWeatherVisuals = (
    mode: WeatherMode,
    scene: THREE.Scene,
    sun: THREE.DirectionalLight,
    hemi: THREE.HemisphereLight
  ) => {
    const uniforms = skyMat.uniforms;
    if (mode === 'clear') {
      uniforms.topColor.value.setHex(0x1b5ca8);
      uniforms.bottomColor.value.setHex(0xd2e7f7);
      uniforms.sunColor.value.setHex(0xfff4d6);
      sun.color.setHex(0xfff6e3);
      sun.intensity = 2.75;
      sun.position.set(180, 165, -130);
      uniforms.sunDir.value.copy(sun.position).normalize();
      hemi.color.setHex(0xb3d8fb);
      hemi.groundColor.setHex(0x5e5842);
      hemi.intensity = 0.98;
      scene.fog = new THREE.FogExp2(0xc9e0f2, 0.00072);
      pMat.opacity = 0;
    } else if (mode === 'sunset') {
      uniforms.topColor.value.setHex(0x28365c);
      uniforms.bottomColor.value.setHex(0xe8905e);
      uniforms.sunColor.value.setHex(0xffc985);
      sun.color.setHex(0xffaa63);
      sun.intensity = 2.15;
      sun.position.set(-220, 62, -160);
      uniforms.sunDir.value.copy(sun.position).normalize();
      hemi.color.setHex(0xf4a87f);
      hemi.groundColor.setHex(0x3a2d29);
      hemi.intensity = 0.72;
      scene.fog = new THREE.FogExp2(0xd9926c, 0.0022);
      pMat.opacity = 0.14;
      pMat.color.setHex(0xffd2a6);
      pMat.size = 0.25;
    } else if (mode === 'overcast') {
      uniforms.topColor.value.setHex(0x637385);
      uniforms.bottomColor.value.setHex(0xbac4ce);
      uniforms.sunColor.value.setHex(0xe8eef5);
      sun.color.setHex(0xe6edf5);
      sun.intensity = 1.65;
      hemi.color.setHex(0xc8d3de);
      hemi.groundColor.setHex(0x545950);
      hemi.intensity = 1.02;
      scene.fog = new THREE.FogExp2(0xb2bcc6, 0.0015);
      pMat.opacity = 0;
    } else if (mode === 'fog') {
      uniforms.topColor.value.setHex(0x7d8a96);
      uniforms.bottomColor.value.setHex(0xc8cfd4);
      uniforms.sunColor.value.setHex(0xe9edf0);
      sun.color.setHex(0xe2e8ed);
      sun.intensity = 1.1;
      hemi.color.setHex(0xcbd3d8);
      hemi.groundColor.setHex(0x595d57);
      hemi.intensity = 0.95;
      scene.fog = new THREE.FogExp2(0xbcc4ca, 0.0072);
      pMat.opacity = 0.1;
      pMat.color.setHex(0xe2e8ec);
      pMat.size = 0.35;
    } else if (mode === 'light_rain') {
      uniforms.topColor.value.setHex(0x415163);
      uniforms.bottomColor.value.setHex(0x8fa0ad);
      uniforms.sunColor.value.setHex(0xcbd5e1);
      sun.color.setHex(0xcad5e0);
      sun.intensity = 1.25;
      hemi.color.setHex(0x94a8bd);
      hemi.groundColor.setHex(0x3a403a);
      hemi.intensity = 0.82;
      scene.fog = new THREE.FogExp2(0x7c8e9e, 0.003);
      pMat.opacity = 0.36;
      pMat.color.setHex(0xd4e9ff);
      pMat.size = 0.18;
      matRoof.roughness = 0.35;
      matAsphaltRoad.roughness = 0.25;
    } else if (mode === 'mist') {
      uniforms.topColor.value.setHex(0x6b84a0);
      uniforms.bottomColor.value.setHex(0xdbe7ee);
      uniforms.sunColor.value.setHex(0xfff4de);
      sun.color.setHex(0xffedd2);
      sun.intensity = 1.55;
      hemi.color.setHex(0xd3e1eb);
      hemi.groundColor.setHex(0x5b6156);
      hemi.intensity = 0.96;
      scene.fog = new THREE.FogExp2(0xcfdce5, 0.0052);
      pMat.opacity = 0.12;
      pMat.color.setHex(0xeaf2f7);
      pMat.size = 0.38;
    } else if (mode === 'windy') {
      uniforms.topColor.value.setHex(0x3069a6);
      uniforms.bottomColor.value.setHex(0xc8dae8);
      uniforms.sunColor.value.setHex(0xfff4dc);
      sun.color.setHex(0xfff2d6);
      sun.intensity = 2.1;
      hemi.color.setHex(0xa8cde8);
      hemi.groundColor.setHex(0x4f4d3f);
      hemi.intensity = 0.88;
      scene.fog = new THREE.FogExp2(0xbfd0df, 0.0021);
      pMat.opacity = 0.2;
      pMat.color.setHex(0xd6d3c4);
      pMat.size = 0.16;
    } else if (mode === 'snow') {
      uniforms.topColor.value.setHex(0x6f8ca8);
      uniforms.bottomColor.value.setHex(0xe2edf5);
      uniforms.sunColor.value.setHex(0xf1f5f9);
      sun.color.setHex(0xe6f0fa);
      sun.intensity = 1.5;
      hemi.color.setHex(0xdbe7f2);
      hemi.groundColor.setHex(0x8fa1b2);
      hemi.intensity = 1.05;
      scene.fog = new THREE.FogExp2(0xd2e0ec, 0.0046);
      pMat.opacity = 0.78;
      pMat.color.setHex(0xffffff);
      pMat.size = 0.34;
    } else if (mode === 'sandstorm') {
      uniforms.topColor.value.setHex(0x8a6239);
      uniforms.bottomColor.value.setHex(0xd6a66a);
      uniforms.sunColor.value.setHex(0xffd291);
      sun.color.setHex(0xe6aa68);
      sun.intensity = 1.15;
      hemi.color.setHex(0xd4a46a);
      hemi.groundColor.setHex(0x6e4e2d);
      hemi.intensity = 0.85;
      scene.fog = new THREE.FogExp2(0xc99659, 0.0082);
      pMat.opacity = 0.56;
      pMat.color.setHex(0xe5b87a);
      pMat.size = 0.42;
    } else if (mode === 'storm') {
      uniforms.topColor.value.setHex(0x1e2833);
      uniforms.bottomColor.value.setHex(0x4f5f6d);
      uniforms.sunColor.value.setHex(0x9fb8cf);
      sun.color.setHex(0xaec4d9);
      sun.intensity = 0.9;
      hemi.color.setHex(0x6d8296);
      hemi.groundColor.setHex(0x2d322e);
      hemi.intensity = 0.7;
      scene.fog = new THREE.FogExp2(0x4d5c69, 0.0044);
      pMat.opacity = 0.65;
      pMat.color.setHex(0xd4e9ff);
      pMat.size = 0.24;
      starMat.opacity = 0;
      matGlass.emissiveIntensity = 0.2;
      matRoof.roughness = 0.24;
      matAsphaltRoad.roughness = 0.18;
    } else if (mode === 'night') {
      uniforms.topColor.value.setHex(0x050a14);
      uniforms.bottomColor.value.setHex(0x16243d);
      uniforms.sunColor.value.setHex(0xcbe0ff);
      sun.color.setHex(0x9dbef0);
      sun.intensity = 0.85;
      sun.position.set(-140, 140, 120);
      uniforms.sunDir.value.copy(sun.position).normalize();
      hemi.color.setHex(0x2a4068);
      hemi.groundColor.setHex(0x10151c);
      hemi.intensity = 0.58;
      scene.fog = new THREE.FogExp2(0x0d1524, 0.0028);
      pMat.opacity = 0;
      starMat.opacity = 0.92;
      matGlass.emissiveIntensity = 0.78;
    }
    if (mode !== 'night' && mode !== 'storm') {
      starMat.opacity = 0;
      matGlass.emissiveIntensity = mode === 'sunset' ? 0.28 : 0.0;
    }
    if (mode !== 'storm' && mode !== 'light_rain') {
      matRoof.roughness = 0.85;
      matAsphaltRoad.roughness = 0.92;
    }
  };

  const update = (
    time: number,
    dt: number,
    playerPos: THREE.Vector3,
    weather: WeatherMode,
    scene?: THREE.Scene,
    sun?: THREE.DirectionalLight,
    hemi?: THREE.HemisphereLight
  ) => {
    // Gentle shimmering GPU wave motion + scrolling normal ripples + slowly drifting sunlit clouds
    waterWaveUniforms.uTime.value = time;
    waterRippleTex.offset.x = (time * 0.022) % 1;
    waterRippleTex.offset.y = (time * 0.028) % 1;
    skyMesh.position.copy(playerPos);
    starPoints.position.copy(playerPos);
    cloudGroup.position.x = ((time * 2.2) % 420) - 210;

    // Dynamic Day/Night cycle when weather === 'cycle'
    if (weather === 'cycle' && scene && sun && hemi) {
      const cyclePos = (time * 0.022) % (Math.PI * 2); // ~4.7 min full day-night loop
      const sunH = Math.sin(cyclePos); // -1 midnight .. +1 noon
      const isNight = sunH < -0.05;
      const daylight = THREE.MathUtils.clamp((sunH + 0.25) / 1.1, 0, 1);

      sun.position.set(playerPos.x + Math.cos(cyclePos) * 190, Math.max(22, sunH * 170 + 30), playerPos.z - 120);
      sun.intensity = 0.65 + daylight * 1.85;
      sun.color.setHex(sunH > 0.35 ? 0xfff5e0 : sunH > -0.05 ? 0xffa863 : 0x9dbef0);
      hemi.intensity = 0.45 + daylight * 0.5;
      hemi.color.setHex(isNight ? 0x223659 : 0xa8d1f7);
      const uniforms = skyMat.uniforms;
      uniforms.topColor.value.setHex(isNight ? 0x050a14 : sunH > 0.3 ? 0x2864a8 : 0x2b3b63);
      uniforms.bottomColor.value.setHex(isNight ? 0x16243d : sunH > 0.3 ? 0xcbe2f2 : 0xe8905e);
      uniforms.sunDir.value.copy(sun.position).sub(playerPos).normalize();
      starMat.opacity = isNight ? Math.min(0.95, -sunH * 1.8) : 0;
      matGlass.emissiveIntensity = isNight ? 0.8 : sunH < 0.2 ? 0.32 : 0;
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(isNight ? 0x0d1524 : sunH > 0.3 ? 0xbed5e8 : 0xd9926c);
        scene.fog.density = isNight ? 0.0028 : 0.0016;
      }
    }

    // Per-tuft GPU wind sway + forest canopy sway scaled by weather intensity!
    const windSpeedMult = weather === 'storm' || weather === 'sandstorm' ? 2.6 : weather === 'windy' ? 2.2 : weather === 'light_rain' || weather === 'overcast' ? 1.35 : 1.0;
    const windAmp = weather === 'storm' || weather === 'sandstorm' ? 0.21 : weather === 'windy' ? 0.17 : weather === 'light_rain' ? 0.11 : weather === 'overcast' ? 0.085 : weather === 'fog' || weather === 'mist' ? 0.035 : 0.05;
    bladeWindUniforms.uTime.value = time * windSpeedMult;
    bladeWindUniforms.uWind.value = windAmp;
    canopyWindUniforms.uTime.value = time * windSpeedMult * 0.75;
    canopyWindUniforms.uWind.value = windAmp * 0.9;

    // Gentle drifting ambient leaves / pollen / dust motes around camera
    ambientLeaves.position.set(playerPos.x, Math.max(0, playerPos.y - 4), playerPos.z);
    const lAttr = leafGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < leafCount; i++) {
      let lx = lAttr.getX(i) + (0.9 + windAmp * 14) * dt;
      let ly = lAttr.getY(i) - (0.65 + Math.sin(time + i) * 0.2) * dt;
      if (ly < 0.2) ly = 22 + Math.random() * 4;
      if (lx > 42) lx = -42;
      lAttr.setXY(i, lx, ly);
    }
    lAttr.needsUpdate = true;

    // Storm lightning flashes illuminating sky, fog, and sun intensity briefly
    if (weather === 'storm' && scene && sun && hemi) {
      lightningTimer -= dt;
      if (lightningTimer <= 0) {
        lightningTimer = 7 + Math.random() * 11;
        lightningFlash = 1.0;
      }
      if (lightningFlash > 0) {
        lightningFlash = Math.max(0, lightningFlash - dt * 3.8);
        sun.intensity = 0.9 + lightningFlash * 4.8;
        hemi.intensity = 0.7 + lightningFlash * 1.4;
        skyMat.uniforms.bottomColor.value.setHex(lightningFlash > 0.3 ? 0xcce0ff : 0x4f5f6d);
      }
    }

    if (weather === 'storm' || weather === 'light_rain') {
      weatherParticles.position.set(playerPos.x, Math.max(0, playerPos.y - 6), playerPos.z);
      const fallSpd = weather === 'storm' ? 36 : 24;
      const attr = pGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        let py = attr.getY(i) - dt * fallSpd;
        if (py < 0) py = 45;
        attr.setY(i, py);
      }
      attr.needsUpdate = true;
    } else if (weather === 'snow') {
      weatherParticles.position.set(playerPos.x, Math.max(0, playerPos.y - 4), playerPos.z);
      const attr = pGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        let py = attr.getY(i) - dt * 5.2;
        let px = attr.getX(i) + Math.sin(time * 0.9 + i) * dt * 1.4;
        if (py < 0) py = 44;
        if (px > 45) px = -45;
        attr.setY(i, py);
        attr.setX(i, px);
      }
      attr.needsUpdate = true;
    } else if (weather === 'sandstorm' || weather === 'windy') {
      weatherParticles.position.set(playerPos.x, Math.max(0, playerPos.y - 4), playerPos.z);
      const driftSpd = weather === 'sandstorm' ? 22 : 12;
      const attr = pGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        let px = attr.getX(i) + dt * driftSpd;
        if (px > 45) px = -45;
        attr.setX(i, px);
      }
      attr.needsUpdate = true;
    } else if (weather === 'sunset' || weather === 'fog' || weather === 'mist') {
      weatherParticles.position.set(playerPos.x, Math.max(0, playerPos.y - 4), playerPos.z);
      const attr = pGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i += 2) {
        let px = attr.getX(i) + dt * 1.8;
        if (px > 45) px = -45;
        attr.setX(i, px);
      }
      attr.needsUpdate = true;
    }

    // Update pooled flying glass shards
    for (let s = 0; s < shards.length; s++) {
      const sh = shards[s];
      if (sh.life <= 0) continue;
      sh.life -= dt;
      sh.vel.y -= 18 * dt;
      sh.mesh.position.addScaledVector(sh.vel, dt);
      sh.mesh.rotation.x += sh.rotVel.x * dt;
      sh.mesh.rotation.y += sh.rotVel.y * dt;
      if (sh.life <= 0) sh.mesh.visible = false;
    }
  };

  const shatterWindowsInRadius = (point: THREE.Vector3, radius = 2.6): DestructibleHitResult[] => {
    const out: DestructibleHitResult[] = [];
    for (const w of breakableWindows) {
      if (!w.broken && w.pos.distanceTo(point) <= radius) {
        w.broken = true;
        w.mesh.visible = false;
        spawnGlassShards(w.pos, 10);
        out.push({ id: w.id, kind: 'window', destroyed: true, exploded: false, pos: w.pos.clone() });
      }
    }
    return out;
  };

  const shatterWindowNear = (point: THREE.Vector3, radius = 2.6): boolean => {
    return shatterWindowsInRadius(point, radius).length > 0;
  };

  const damageDestructibleNear = (point: THREE.Vector3, dmg: number, radius = 3.2): DestructibleHitResult[] => {
    const out: DestructibleHitResult[] = [];
    for (const pr of destructibleProps) {
      if (pr.broken) continue;
      if (pr.pos.distanceTo(point) <= radius) {
        pr.hp -= dmg;
        if (pr.hp <= 0) {
          pr.broken = true;
          pr.mesh.visible = false;
          spawnGlassShards(pr.pos, pr.kind === 'barrel' ? 12 : 8);
          out.push({
            id: pr.id,
            kind: pr.kind,
            destroyed: true,
            exploded: pr.kind === 'barrel',
            pos: pr.pos.clone(),
          });
        }
      }
    }
    return out;
  };

  const destroyEnvById = (id: string): void => {
    const w = breakableWindows.find((x) => x.id === id);
    if (w && !w.broken) {
      w.broken = true;
      w.mesh.visible = false;
      spawnGlassShards(w.pos, 8);
      return;
    }
    const pr = destructibleProps.find((x) => x.id === id);
    if (pr && !pr.broken) {
      pr.broken = true;
      pr.mesh.visible = false;
      spawnGlassShards(pr.pos, 8);
    }
  };

  const resetDestruction = (): void => {
    for (const w of breakableWindows) {
      w.broken = false;
      w.mesh.visible = true;
    }
    for (const pr of destructibleProps) {
      pr.broken = false;
      pr.hp = pr.maxHp;
      pr.mesh.visible = true;
    }
    for (const sh of shards) {
      sh.life = 0;
      sh.mesh.visible = false;
    }
  };

  const applyMapTheme = (mapId: MapId, scene: THREE.Scene, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight) => {
    const pal = getMapDef(mapId).palette;
    const cArr = terrainGeo.attributes.color.array as Float32Array;
    const cT = new THREE.Color();
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const h = posAttr.getY(i);
      const road = getRoadFactor(x, z);
      const rx = getRiverCenterX(z);
      const rw = getRiverHalfWidth(z);
      const distRiver = Math.abs(x - rx);

      if (h < WATER_LEVEL + 0.5 || distRiver < rw + 3) {
        cT.setHex(h < WATER_LEVEL - 1 ? pal.bedColor : pal.bankColor);
      } else if (road > 0.25 && distRiver > rw + 2) {
        cT.setHex(pal.roadColor).lerp(new THREE.Color(pal.lowlandA), Math.max(0, 1 - road * 1.2));
      } else if (h > 26) {
        cT.setHex(pal.peakA).lerp(new THREE.Color(pal.peakB), Math.min(1, (h - 26) / 18));
      } else if (h > 14) {
        cT.setHex(pal.hillColor).lerp(new THREE.Color(pal.peakA), (h - 14) / 12);
      } else {
        const patch = Math.sin(x * 0.028) * Math.cos(z * 0.026) * 0.5 + 0.5;
        const goldPatch = Math.sin(x * 0.015 + 1.4) * Math.sin(z * 0.017 - 0.8);
        cT.setHex(pal.lowlandA).lerp(new THREE.Color(pal.lowlandB), patch * 0.72);
        if (goldPatch > 0.35) cT.lerp(new THREE.Color(pal.patchColor), (goldPatch - 0.35) * 0.85);
      }
      for (let p = 0; p < POIS.length; p++) {
        const poi = POIS[p];
        const d = Math.hypot(x - poi.x, z - poi.z);
        if (d < poi.radius * 0.85) {
          const tint = poi.type === 'military' || poi.type === 'warehouse' ? pal.poiMil : pal.poiDirt;
          cT.lerp(new THREE.Color(tint), (1 - d / (poi.radius * 0.85)) * 0.58);
        }
      }
      cArr[i * 3] = cT.r;
      cArr[i * 3 + 1] = cT.g;
      cArr[i * 3 + 2] = cT.b;
    }
    terrainGeo.attributes.color.needsUpdate = true;

    // Update water/ice/dry riverbed appearance
    waterMat.color.setHex(pal.waterColor);
    waterMat.roughness = pal.waterRoughness;
    waterMat.metalness = pal.waterMetalness;
    waterMat.opacity = pal.waterOpacity;
    waterMat.bumpScale = pal.waterBump;
    waterMat.needsUpdate = true;

    // Update vegetation, grass, bark & rocks cleanly
    pineTier1Mat.color.setHex(pal.pineColors[0]);
    pineTier2Mat.color.setHex(pal.pineColors[1]);
    pineTier3Mat.color.setHex(pal.pineColors[2]);
    pineTier4Mat.color.setHex(pal.pineColors[3]);
    oakMatA.color.setHex(pal.oakColors[0]);
    oakMatB.color.setHex(pal.oakColors[1]);
    oakMatC.color.setHex(pal.oakColors[2]);
    bladeMat.color.setHex(pal.grassColor);
    rockMat.color.setHex(pal.rockColor);
    trunkMat.color.setHex(pal.barkColor);
    flowerInst.visible = mapId !== 'snow_valley';
    leafMat.color.setHex(mapId === 'desert_frontier' ? 0xd9a86c : mapId === 'snow_valley' ? 0xf1f5f9 : mapId === 'tropical_jungle' ? 0x86efac : 0xbfdb82);

    // Update atmosphere, sky dome & lighting
    skyMat.uniforms.topColor.value.setHex(pal.skyTop);
    skyMat.uniforms.bottomColor.value.setHex(pal.skyBottom);
    skyMat.uniforms.sunColor.value.setHex(pal.sunColor);
    sun.color.setHex(pal.sunColor);
    sun.intensity = pal.sunIntensity;
    hemi.color.setHex(pal.hemiSky);
    hemi.groundColor.setHex(pal.hemiGround);
    hemi.intensity = pal.hemiIntensity;
    scene.fog = new THREE.FogExp2(pal.fogColor, pal.fogDensity);
  };

  const setVegetationDensity = (density: number) => {
    const clamped = Math.max(0.15, Math.min(1.0, density));
    grassInst.count = Math.round(placedGrass * clamped);
    flowerInst.count = Math.round(placedFlowers * clamped);
  };

  const setReflectionQuality = (q: 'low' | 'medium' | 'high', sceneRef?: THREE.Scene) => {
    if (q === 'low') {
      waterMat.envMapIntensity = 0.65;
      waterMat.normalScale.set(0.25, 0.25);
      if (sceneRef) sceneRef.environmentIntensity = 0.65;
    } else if (q === 'medium') {
      waterMat.envMapIntensity = 1.2;
      waterMat.normalScale.set(0.45, 0.45);
      if (sceneRef) sceneRef.environmentIntensity = 0.92;
    } else {
      waterMat.envMapIntensity = 1.75;
      waterMat.normalScale.set(0.68, 0.68);
      if (sceneRef) sceneRef.environmentIntensity = 1.15;
    }
    waterMat.needsUpdate = true;
  };

  const setTextureAnisotropy = (aniso: number) => {
    const safe = Math.max(1, Math.min(16, Math.round(aniso)));
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mats = Array.isArray((obj as THREE.Mesh).material)
          ? ((obj as THREE.Mesh).material as THREE.Material[])
          : [(obj as THREE.Mesh).material as THREE.Material];
        for (const m of mats) {
          const sm = m as THREE.MeshStandardMaterial;
          if (!sm) continue;
          const maps = [sm.map, sm.normalMap, sm.roughnessMap, sm.bumpMap, sm.aoMap];
          for (const t of maps) {
            if (t && t.anisotropy !== safe) {
              t.anisotropy = safe;
              t.needsUpdate = true;
            }
          }
        }
      }
    });
  };

  return {
    group,
    waterMesh,
    lootSpawns,
    vehicleSpawns,
    weatherParticles,
    skyMesh,
    setWeatherVisuals,
    applyMapTheme,
    setVegetationDensity,
    setReflectionQuality,
    setTextureAnisotropy,
    shatterWindowNear,
    shatterWindowsInRadius,
    damageDestructibleNear,
    destroyEnvById,
    resetDestruction,
    update,
  };
}
