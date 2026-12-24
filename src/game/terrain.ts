import { POIS, WATER_LEVEL, WORLD_HALF } from './constants';

// Smooth value noise for organic mountains, ridges, and valleys
function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function smoothNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += smoothNoise(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

// River center X as a function of Z
export function getRiverCenterX(z: number): number {
  return 68 + Math.sin(z * 0.0115) * 34 + Math.cos(z * 0.0052) * 18;
}

export function getRiverHalfWidth(z: number): number {
  return 16 + Math.sin(z * 0.02 + 1.2) * 3.5;
}

export function isBridgeDeckAt(x: number, z: number): boolean {
  // Four main highway bridges crossing the river
  const bridgeZs = [-225, 2, 145, 265];
  for (const bz of bridgeZs) {
    if (Math.abs(z - bz) <= 6.8) {
      const rx = getRiverCenterX(bz);
      const rw = getRiverHalfWidth(bz);
      if (Math.abs(x - rx) <= rw + 14) {
        return true;
      }
    }
  }
  return false;
}

export function getBridgeHeight(): number {
  return 4.6;
}

export function getRoadFactor(x: number, z: number): number {
  // Main highway cross-network connecting all 12 POIs
  const d1 = Math.abs(z - 2);
  const d2 = Math.abs(x + 18);
  const d3 = Math.abs(z + 225);
  const d4 = Math.abs(z - 145);
  const d5 = Math.abs(z - 265);
  const d6 = Math.abs(x + 215);
  let minD = Math.min(d1, d2);
  if (x > -280 && x < 280) minD = Math.min(minD, d3);
  if (x > -240 && x < 260) minD = Math.min(minD, d4);
  if (x > -265 && x < 265) minD = Math.min(minD, d5);
  if (z > -260 && z < 280) minD = Math.min(minD, d6);
  if (minD < 6.0) return 1;
  if (minD < 10.5) return 1 - (minD - 6.0) / 4.5;
  return 0;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Fast exact terrain height query
export function getTerrainHeight(x: number, z: number): number {
  // Base rolling hills
  const n1 = fbm(x * 0.0055 + 11.3, z * 0.0055 - 4.7, 4);
  const n2 = fbm(x * 0.018 - 3.1, z * 0.018 + 7.2, 3);
  let h = (n1 - 0.36) * 20 + (n2 - 0.5) * 4.5;

  // Scenic mountain ridges along outer ring (scaled for 1120m island!)
  const distFromCenter = Math.hypot(x, z);
  const rim = smoothstep(375, 535, distFromCenter);
  const peakNoise = fbm(x * 0.009 + 2.5, z * 0.009 + 6.4, 3);
  h += rim * (16 + peakNoise * 44);

  // Island edge drops gently to coastal water past WORLD_HALF
  const islandEdge = Math.max(Math.abs(x), Math.abs(z));
  if (islandEdge > WORLD_HALF - 34) {
    const t = smoothstep(WORLD_HALF - 34, WORLD_HALF + 28, islandEdge);
    h = h * (1 - t) + (WATER_LEVEL - 4.8) * t;
  }

  // Distinct northern mountain ridge behind Radar Outpost
  const northRidge = Math.exp(-((z + 435) ** 2) / 4200 - ((x + 140) ** 2) / 14000);
  h += northRidge * 32;

  // Flatten POIs smoothly so buildings sit firmly on level ground
  for (let i = 0; i < POIS.length; i++) {
    const poi = POIS[i];
    const d = Math.hypot(x - poi.x, z - poi.z);
    if (d < poi.radius + 22) {
      const blend = 1 - smoothstep(poi.radius - 6, poi.radius + 22, d);
      h = h * (1 - blend) + poi.flattenHeight * blend;
    }
  }

  // Carve winding river channel
  const rx = getRiverCenterX(z);
  const rw = getRiverHalfWidth(z);
  const distToRiver = Math.abs(x - rx);
  if (distToRiver < rw + 18) {
    const bankBlend = 1 - smoothstep(rw - 2, rw + 18, distToRiver);
    const bedDepth = distToRiver < rw - 3 ? WATER_LEVEL - 3.6 : WATER_LEVEL + 0.6;
    h = h * (1 - bankBlend) + bedDepth * bankBlend;
  }

  return h;
}

// Height including bridge deck where player/vehicles cross the river
export function getWalkableGroundHeight(x: number, z: number): number {
  const th = getTerrainHeight(x, z);
  if (isBridgeDeckAt(x, z)) {
    return Math.max(th, getBridgeHeight());
  }
  return th;
}

export function isInWater(x: number, z: number, y: number): boolean {
  if (isBridgeDeckAt(x, z) && y >= getBridgeHeight() - 0.8) return false;
  return y < WATER_LEVEL + 0.15;
}

export function getTerrainSlopeNormal(x: number, z: number): { nx: number; ny: number; nz: number } {
  const e = 0.8;
  const hL = getTerrainHeight(x - e, z);
  const hR = getTerrainHeight(x + e, z);
  const hD = getTerrainHeight(x, z - e);
  const hU = getTerrainHeight(x, z + e);
  const nx = hL - hR;
  const ny = 2 * e;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { nx: nx / len, ny: ny / len, nz: nz / len };
}
