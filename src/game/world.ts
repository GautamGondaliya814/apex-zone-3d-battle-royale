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

export interface LootSpawnPoint {
  position: THREE.Vector3;
  tier: 'high' | 'medium' | 'normal';
}

export interface WorldBuildResult {
  group: THREE.Group;
  waterMesh: THREE.Mesh;
  lootSpawns: LootSpawnPoint[];
  vehicleSpawns: { pos: THREE.Vector3; yaw: number; type: 'car' | 'jeep' | 'motorcycle' }[];
  weatherParticles: THREE.Points;
  skyMesh: THREE.Mesh;
  setWeatherVisuals: (mode: WeatherMode, scene: THREE.Scene, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight) => void;
  update: (time: number, dt: number, playerPos: THREE.Vector3, weather: WeatherMode) => void;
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
  const vehicleSpawns: { pos: THREE.Vector3; yaw: number; type: 'car' | 'jeep' | 'motorcycle' }[] = [];

  // 1. SKY DOME (shader gradient)
  const skyGeo = new THREE.SphereGeometry(620, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2f6ba8) },
      bottomColor: { value: new THREE.Color(0xcce2f2) },
      sunDir: { value: new THREE.Vector3(0.55, 0.45, -0.4).normalize() },
      sunColor: { value: new THREE.Color(0xfff3d1) },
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
        float h = pow(max(d.y, 0.0), 0.55);
        vec3 col = mix(bottomColor, topColor, h);
        float sunAmt = max(dot(d, sunDir), 0.0);
        col += sunColor * pow(sunAmt, 24.0) * 0.42;
        col += sunColor * smoothstep(0.996, 0.999, sunAmt) * 0.95;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyMesh);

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
      // Sandy riverbank / submerged bed
      cTmp.setHex(h < WATER_LEVEL - 1 ? 0x5c5743 : 0xb3a078);
    } else if (road > 0.25 && distRiver > rw + 2) {
      // Asphalt road tint
      cTmp.setHex(0x41464d).lerp(new THREE.Color(0x6e735d), Math.max(0, 1 - road * 1.15));
    } else if (h > 25) {
      // High rocky mountain peak
      cTmp.setHex(0x6d706b).lerp(new THREE.Color(0x8c877c), Math.min(1, (h - 25) / 18));
    } else if (h > 14) {
      // Alpine ridge grass & stone
      cTmp.setHex(0x5b6b45).lerp(new THREE.Color(0x747061), (h - 14) / 11);
    } else {
      // Lush valley meadow & patches
      const patch = Math.sin(x * 0.04) * Math.cos(z * 0.035) * 0.5 + 0.5;
      cTmp.setHex(0x56733b).lerp(new THREE.Color(0x758547), patch * 0.7);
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
    roughness: 0.92,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 3. WATER SURFACE (river + coastal ocean)
  const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE + 600, WORLD_SIZE + 600, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x206a8a,
    roughness: 0.16,
    metalness: 0.48,
    transparent: true,
    opacity: 0.8,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_LEVEL;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // Shared building materials with PBR bump relief
  const matConcrete = new THREE.MeshStandardMaterial({ map: tex.concrete, bumpMap: tex.concrete, bumpScale: 0.04, roughness: 0.84, metalness: 0.05 });
  const matBrick = new THREE.MeshStandardMaterial({ map: tex.brick, bumpMap: tex.brick, bumpScale: 0.06, roughness: 0.88, metalness: 0.04 });
  const matPlaster = new THREE.MeshStandardMaterial({ map: tex.plaster, bumpMap: tex.plaster, bumpScale: 0.025, roughness: 0.86 });
  const matPlasterWarm = new THREE.MeshStandardMaterial({ map: tex.plaster, bumpMap: tex.plaster, bumpScale: 0.025, color: 0xdccbb0, roughness: 0.86 });
  const matPlasterBlue = new THREE.MeshStandardMaterial({ map: tex.plaster, bumpMap: tex.plaster, bumpScale: 0.025, color: 0xb7c4cf, roughness: 0.86 });
  const matWood = new THREE.MeshStandardMaterial({ map: tex.wood, bumpMap: tex.wood, bumpScale: 0.05, roughness: 0.84 });
  const matMetal = new THREE.MeshStandardMaterial({ map: tex.metal, bumpMap: tex.metal, bumpScale: 0.045, roughness: 0.42, metalness: 0.62 });
  const matRoof = new THREE.MeshStandardMaterial({ map: tex.roofTile, bumpMap: tex.roofTile, bumpScale: 0.06, roughness: 0.8 });
  const matCrate = new THREE.MeshStandardMaterial({ map: tex.crate, bumpMap: tex.crate, bumpScale: 0.04, roughness: 0.82 });
  const matDarkMetal = new THREE.MeshStandardMaterial({ color: 0x2f353c, roughness: 0.42, metalness: 0.68 });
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
  const matStonePlinth = new THREE.MeshStandardMaterial({ map: tex.concrete, color: 0x6f7378, bumpMap: tex.concrete, bumpScale: 0.06, roughness: 0.92 });
  const matWarmLamp = new THREE.MeshStandardMaterial({ color: 0xfff0c2, emissive: 0xffc864, emissiveIntensity: 0.85, roughness: 0.2 });

  // Helper: detailed framed window with white sill, cross mullions & shutters
  const addWindowDetail = (x: number, y: number, z: number, rotY: number) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    wg.rotation.y = rotY;
    const pane = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.25, 0.08), matGlass);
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

    // Interior cover crate
    const crateX = cx + (rng() - 0.5) * (w - 4.2);
    const crateZ = cz + (rng() - 0.5) * (d - 4.2);
    if (Math.hypot(crateX - cx, crateZ - cz) > 1.8) {
      addSolidBox(1.2, 1.0, 1.2, crateX, floorY + 0.5, crateZ, matCrate, true, 'crate');
    }

    // Interior loot spawns
    lootSpawns.push({ position: new THREE.Vector3(cx - w * 0.2, floorY + 0.55, cz - d * 0.2), tier });
    lootSpawns.push({ position: new THREE.Vector3(cx + w * 0.2, floorY + 0.55, cz + d * 0.18), tier });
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

    // Roof
    addSolidBox(w + 0.8, 0.4, d + 0.8, cx, floorY + h + 0.2, cz, matMetal, true, 'roof');

    // Interior tactical cover crates
    addSolidBox(1.8, 1.5, 1.8, cx - w * 0.25, floorY + 0.75, cz - d * 0.18, matCrate, true, 'crate');
    addSolidBox(1.8, 1.5, 1.8, cx + w * 0.25, floorY + 0.75, cz + d * 0.18, matCrate, true, 'crate');
    addSolidBox(2.4, 1.3, 1.2, cx, floorY + 0.65, cz, matCrate, true, 'crate');

    // High-value loot inside
    lootSpawns.push({ position: new THREE.Vector3(cx - w * 0.28, floorY + 0.55, cz + d * 0.24), tier });
    lootSpawns.push({ position: new THREE.Vector3(cx + w * 0.26, floorY + 0.55, cz - d * 0.22), tier });
    lootSpawns.push({ position: new THREE.Vector3(cx, floorY + 0.55, cz - d * 0.35), tier });
  };

  // Helper: Tall City Apartment Building with pilasters, recessed window grids, parapet & rooftop HVAC/water tank
  const buildCityTower = (cx: number, cz: number, w: number, d: number, floors: number) => {
    const baseY = getTerrainHeight(cx, cz);
    const groundH = 4.2;
    const upperH = (floors - 1) * 3.4;
    const floorY = baseY + 0.35;

    // Enterable ground lobby
    buildHouse(cx, cz, w, d, groundH, matConcrete, rng() > 0.5 ? 'south' : 'east', 'high');

    if (upperH > 0) {
      const mat = rng() > 0.5 ? matPlasterBlue : matConcrete;
      const topY = floorY + groundH + upperH + 0.35;
      addSolidBox(w, upperH, d, cx, floorY + groundH + upperH / 2 + 0.35, cz, mat, true, 'building');

      // Recessed architectural floor bands & individual windows with mullions
      for (let f = 0; f < floors - 1; f++) {
        const wy = floorY + groundH + 2.0 + f * 3.4;
        const ledge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.45, 0.22, d + 0.45), matStonePlinth);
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
      }

      // Rooftop parapet trim + HVAC unit + rooftop antenna
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.55, 0.65, d + 0.55), matStonePlinth);
      parapet.position.set(cx, topY + 0.25, cz);
      const hvac = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.35, 2.0), matMetal);
      hvac.position.set(cx - w * 0.22, topY + 1.15, cz - d * 0.18);
      hvac.castShadow = true;
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 4.8, 6), matDarkMetal);
      ant.position.set(cx + w * 0.28, topY + 2.75, cz + d * 0.22);
      group.add(parapet, hvac, ant);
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

  // 4. BRIDGES across the river
  const bridgeZs = [-140, 2, 145];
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
  vehicleSpawns.push({ pos: new THREE.Vector3(-18, getTerrainHeight(-18, -2) + 0.5, -2), yaw: 0, type: 'car' });
  vehicleSpawns.push({ pos: new THREE.Vector3(16, getTerrainHeight(16, 2) + 0.5, 2), yaw: Math.PI / 2, type: 'motorcycle' });

  // ALPHA BASE (Military NE)
  buildWarehouse(150, -162, 18, 28, 7.6, 'high', true);
  buildWarehouse(186, -162, 18, 28, 7.6, 'high', true);
  buildHouse(165, -120, 14, 10, 4.2, matConcrete, 'north', 'high');
  buildWatchtower(130, -135);
  buildWatchtower(204, -135);
  // Perimeter military walls with gaps
  const mbY = getTerrainHeight(165, -150);
  addSolidBox(42, 2.8, 0.7, 145, mbY + 1.4, -185, matConcrete, false, 'wall');
  addSolidBox(42, 2.8, 0.7, 198, mbY + 1.4, -185, matConcrete, false, 'wall');
  addSolidBox(0.7, 2.8, 46, 125, mbY + 1.4, -155, matConcrete, false, 'wall');
  addSolidBox(0.7, 2.8, 46, 212, mbY + 1.4, -155, matConcrete, false, 'wall');
  // Tactical crates in yard
  addSolidBox(2.2, 1.5, 2.2, 168, mbY + 0.75, -150, matCrate, true, 'crate');
  addSolidBox(2.2, 1.5, 2.2, 168, mbY + 0.75, -162, matCrate, true, 'crate');
  vehicleSpawns.push({ pos: new THREE.Vector3(165, mbY + 0.5, -136), yaw: Math.PI, type: 'jeep' });
  vehicleSpawns.push({ pos: new THREE.Vector3(138, mbY + 0.5, -124), yaw: -Math.PI / 2, type: 'jeep' });

  // PINEWOOD VILLAGE (NW)
  buildHouse(-190, -134, 11, 9, 3.8, matPlasterWarm, 'south', 'medium');
  buildHouse(-162, -132, 10, 9, 3.8, matWood, 'south', 'normal');
  buildHouse(-188, -104, 12, 9, 3.8, matBrick, 'east', 'medium');
  buildHouse(-158, -102, 11, 10, 3.8, matPlaster, 'west', 'normal');
  buildHouse(-175, -118, 9, 8, 3.7, matPlasterBlue, 'north', 'normal');
  vehicleSpawns.push({ pos: new THREE.Vector3(-175, getTerrainHeight(-175, -142) + 0.5, -142), yaw: Math.PI / 2, type: 'car' });

  // PORT DEPOT (SE Warehouses)
  buildWarehouse(142, 134, 16, 24, 6.8, 'high', false);
  buildWarehouse(172, 152, 15, 22, 6.5, 'medium', false);
  buildHouse(142, 166, 10, 9, 3.8, matConcrete, 'north', 'medium');
  // Shipping containers
  const pdY = getTerrainHeight(155, 145);
  addSolidBox(3.0, 2.7, 9.5, 160, pdY + 1.35, 126, new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.65 }), true, 'crate');
  addSolidBox(3.0, 2.7, 9.5, 165, pdY + 1.35, 126, new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.65 }), true, 'crate');
  addSolidBox(3.0, 2.7, 9.5, 158, pdY + 1.35, 168, new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.65 }), true, 'crate');
  vehicleSpawns.push({ pos: new THREE.Vector3(128, pdY + 0.5, 145), yaw: Math.PI / 2, type: 'jeep' });
  vehicleSpawns.push({ pos: new THREE.Vector3(172, pdY + 0.5, 126), yaw: 0, type: 'motorcycle' });

  // RIVERBEND (SW Village)
  buildHouse(-162, 136, 11, 9, 3.8, matPlasterWarm, 'east', 'medium');
  buildHouse(-134, 134, 10, 10, 3.8, matBrick, 'south', 'normal');
  buildHouse(-158, 160, 12, 9, 3.8, matWood, 'north', 'normal');
  buildHouse(-132, 160, 10, 8, 3.8, matPlaster, 'west', 'medium');
  vehicleSpawns.push({ pos: new THREE.Vector3(-148, getTerrainHeight(-148, 146) + 0.5, 146), yaw: Math.PI / 2, type: 'car' });

  // RADAR OUTPOST (North Hill)
  const roY = getTerrainHeight(0, -215);
  buildHouse(-12, -212, 10, 9, 3.9, matConcrete, 'east', 'high');
  buildWatchtower(14, -215);
  // Iconic radar dish tower
  addSolidBox(3.2, 9.5, 3.2, 0, roY + 4.75, -226, matDarkMetal, false, 'wall');
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(5.2, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.4),
    new THREE.MeshStandardMaterial({ color: 0xdde3ea, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide })
  );
  dish.position.set(0, roY + 12.2, -224);
  dish.rotation.x = Math.PI * 0.68;
  dish.castShadow = true;
  group.add(dish);
  lootSpawns.push({ position: new THREE.Vector3(0, roY + 0.55, -212), tier: 'high' });
  vehicleSpawns.push({ pos: new THREE.Vector3(0, roY + 0.5, -196), yaw: 0, type: 'motorcycle' });

  // SOUTH MILL
  buildWarehouse(-15, 215, 17, 22, 6.5, 'medium', false);
  buildHouse(10, 218, 10, 9, 3.8, matBrick, 'west', 'normal');
  vehicleSpawns.push({ pos: new THREE.Vector3(-30, getTerrainHeight(-30, 215) + 0.5, 215), yaw: Math.PI / 2, type: 'jeep' });

  // Extra scenic roadside & field vehicles
  const roadExtras: Array<[number, number, number, 'car' | 'jeep' | 'motorcycle']> = [
    [-85, 2, Math.PI / 2, 'car'],
    [138, 2, -Math.PI / 2, 'car'],
    [-18, -108, 0, 'jeep'],
    [-18, 105, Math.PI, 'motorcycle'],
    [225, -40, 0.4, 'jeep'],
    [-225, 35, -0.5, 'car'],
  ];
  roadExtras.forEach(([vx, vz, vyaw, vtype]) => {
    vehicleSpawns.push({ pos: new THREE.Vector3(vx, getTerrainHeight(vx, vz) + 0.5, vz), yaw: vyaw, type: vtype });
  });

  // Extra scattered outdoor tactical loot spots
  for (let i = 0; i < 40; i++) {
    const lx = (rng() - 0.5) * 480;
    const lz = (rng() - 0.5) * 480;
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

  // Trunks + Canopy instanced
  const treePositions: { x: number; y: number; z: number; s: number; rot: number; pine: boolean }[] = [];
  for (let i = 0; i < 460; i++) {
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

  // Realistic multi-lobe broadleaf oak/maple canopies (3 overlapping textured clusters per tree!)
  const oakGeo = new THREE.IcosahedronGeometry(2.25, 1);
  const oakMatA = new THREE.MeshStandardMaterial({ map: tex.foliage, bumpMap: tex.foliage, bumpScale: 0.08, color: 0x3e692c, roughness: 0.92 });
  const oakMatB = new THREE.MeshStandardMaterial({ map: tex.foliage, bumpMap: tex.foliage, bumpScale: 0.08, color: 0x4f7e34, roughness: 0.9 });
  const oakMatC = new THREE.MeshStandardMaterial({ map: tex.foliage, color: 0x628f3d, roughness: 0.88 });
  const oakInstA = new THREE.InstancedMesh(oakGeo, oakMatA, Math.max(1, oakCount));
  const oakInstB = new THREE.InstancedMesh(oakGeo, oakMatB, Math.max(1, oakCount));
  const oakInstC = new THREE.InstancedMesh(oakGeo, oakMatC, Math.max(1, oakCount));
  oakInstA.castShadow = true;
  oakInstA.receiveShadow = true;
  oakInstB.castShadow = true;
  oakInstC.castShadow = true;

  const dummy = new THREE.Object3D();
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

  // Grass tufts (instanced crossed blades)
  const grassCount = 1200;
  const bladeGeo = new THREE.ConeGeometry(0.18, 0.72, 3);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x5c7c3b, roughness: 0.95 });
  const grassInst = new THREE.InstancedMesh(bladeGeo, bladeMat, grassCount);
  let placedGrass = 0;
  for (let i = 0; i < grassCount * 2 && placedGrass < grassCount; i++) {
    const x = (rng() - 0.5) * 440;
    const z = (rng() - 0.5) * 440;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.6 || y > 16 || getRoadFactor(x, z) > 0.2) continue;
    dummy.position.set(x, y + 0.28, z);
    dummy.rotation.set((rng() - 0.5) * 0.2, rng() * Math.PI * 2, (rng() - 0.5) * 0.2);
    dummy.scale.set(1 + rng() * 1.1, 0.7 + rng() * 0.9, 1);
    dummy.updateMatrix();
    grassInst.setMatrixAt(placedGrass++, dummy.matrix);
  }
  grassInst.count = placedGrass;
  group.add(grassInst);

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
      uniforms.topColor.value.setHex(0x2864a8);
      uniforms.bottomColor.value.setHex(0xcbe2f2);
      uniforms.sunColor.value.setHex(0xfff1cf);
      sun.color.setHex(0xfff5e0);
      sun.intensity = 2.4;
      sun.position.set(180, 165, -130);
      uniforms.sunDir.value.copy(sun.position).normalize();
      hemi.color.setHex(0xa8d1f7);
      hemi.groundColor.setHex(0x524c3a);
      hemi.intensity = 0.85;
      scene.fog = new THREE.FogExp2(0xbed5e8, 0.0014);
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
      uniforms.topColor.value.setHex(0x55606e);
      uniforms.bottomColor.value.setHex(0xa6aeb5);
      uniforms.sunColor.value.setHex(0xdce2e8);
      sun.color.setHex(0xdde4ec);
      sun.intensity = 1.25;
      hemi.color.setHex(0xb8c2cc);
      hemi.groundColor.setHex(0x4a4d47);
      hemi.intensity = 0.95;
      scene.fog = new THREE.FogExp2(0x9ca4ab, 0.0026);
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
  };

  const update = (time: number, dt: number, playerPos: THREE.Vector3, weather: WeatherMode) => {
    // Gentle shimmering water motion
    waterMesh.position.y = WATER_LEVEL + Math.sin(time * 1.1) * 0.08;
    skyMesh.position.copy(playerPos);
    starPoints.position.copy(playerPos);

    if (weather === 'storm') {
      weatherParticles.position.set(playerPos.x, Math.max(0, playerPos.y - 6), playerPos.z);
      const attr = pGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        let py = attr.getY(i) - dt * 36;
        if (py < 0) py = 45;
        attr.setY(i, py);
      }
      attr.needsUpdate = true;
    } else if (weather === 'sunset' || weather === 'fog') {
      weatherParticles.position.set(playerPos.x, Math.max(0, playerPos.y - 4), playerPos.z);
      const attr = pGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i += 2) {
        let px = attr.getX(i) + dt * 1.8;
        if (px > 45) px = -45;
        attr.setX(i, px);
      }
      attr.needsUpdate = true;
    }
  };

  return {
    group,
    waterMesh,
    lootSpawns,
    vehicleSpawns,
    weatherParticles,
    skyMesh,
    setWeatherVisuals,
    update,
  };
}
