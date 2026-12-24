import * as THREE from 'three';
import { AABB, CylinderCollider } from './types';
import { getTerrainHeight } from './terrain';

const CELL_SIZE = 24;

export class CollisionWorld {
  public aabbs: AABB[] = [];
  public cylinders: CylinderCollider[] = [];
  private aabbGrid = new Map<string, AABB[]>();
  private cylGrid = new Map<string, CylinderCollider[]>();

  public clear(): void {
    this.aabbs.length = 0;
    this.cylinders.length = 0;
    this.aabbGrid.clear();
    this.cylGrid.clear();
  }

  private key(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  public addAABB(box: AABB): void {
    this.aabbs.push(box);
    const minCX = Math.floor(box.minX / CELL_SIZE);
    const maxCX = Math.floor(box.maxX / CELL_SIZE);
    const minCZ = Math.floor(box.minZ / CELL_SIZE);
    const maxCZ = Math.floor(box.maxZ / CELL_SIZE);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const k = this.key(cx, cz);
        let arr = this.aabbGrid.get(k);
        if (!arr) {
          arr = [];
          this.aabbGrid.set(k, arr);
        }
        arr.push(box);
      }
    }
  }

  public addCylinder(cyl: CylinderCollider): void {
    this.cylinders.push(cyl);
    const minCX = Math.floor((cyl.x - cyl.radius) / CELL_SIZE);
    const maxCX = Math.floor((cyl.x + cyl.radius) / CELL_SIZE);
    const minCZ = Math.floor((cyl.z - cyl.radius) / CELL_SIZE);
    const maxCZ = Math.floor((cyl.z + cyl.radius) / CELL_SIZE);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const k = this.key(cx, cz);
        let arr = this.cylGrid.get(k);
        if (!arr) {
          arr = [];
          this.cylGrid.set(k, arr);
        }
        arr.push(cyl);
      }
    }
  }

  public queryAABBs(x: number, z: number, radius: number): AABB[] {
    const out: AABB[] = [];
    const seen = new Set<AABB>();
    const minCX = Math.floor((x - radius) / CELL_SIZE);
    const maxCX = Math.floor((x + radius) / CELL_SIZE);
    const minCZ = Math.floor((z - radius) / CELL_SIZE);
    const maxCZ = Math.floor((z + radius) / CELL_SIZE);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const arr = this.aabbGrid.get(this.key(cx, cz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const b = arr[i];
          if (!seen.has(b)) {
            seen.add(b);
            out.push(b);
          }
        }
      }
    }
    return out;
  }

  public queryCylinders(x: number, z: number, radius: number): CylinderCollider[] {
    const out: CylinderCollider[] = [];
    const minCX = Math.floor((x - radius) / CELL_SIZE);
    const maxCX = Math.floor((x + radius) / CELL_SIZE);
    const minCZ = Math.floor((z - radius) / CELL_SIZE);
    const maxCZ = Math.floor((z + radius) / CELL_SIZE);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const arr = this.cylGrid.get(this.key(cx, cz));
        if (arr) {
          for (let i = 0; i < arr.length; i++) out.push(arr[i]);
        }
      }
    }
    return out;
  }

  // Push a vertical cylinder (player/bot) out of solid AABBs and tree trunks,
  // and return the highest walkable support surface underneath feet.
  public resolveCharacter(
    pos: THREE.Vector3,
    radius: number,
    height: number,
    baseGroundY: number,
    stepHeight = 0.65
  ): { groundY: number; collided: boolean } {
    let groundY = baseGroundY;
    let collided = false;

    const boxes = this.queryAABBs(pos.x, pos.z, radius + 1.5);
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (pos.x + radius < b.minX || pos.x - radius > b.maxX || pos.z + radius < b.minZ || pos.z - radius > b.maxZ) {
        continue;
      }

      // Walkable floor / roof / bridge deck support
      if (b.walkable && b.maxY <= pos.y + stepHeight && b.maxY >= groundY - 0.1) {
        if (pos.x >= b.minX - radius * 0.4 && pos.x <= b.maxX + radius * 0.4 &&
            pos.z >= b.minZ - radius * 0.4 && pos.z <= b.maxZ + radius * 0.4) {
          if (b.maxY > groundY) groundY = b.maxY;
        }
      }

      // Solid horizontal collision (ignore if clearly above or below)
      if (pos.y + 0.35 >= b.maxY || pos.y + height <= b.minY + 0.05) continue;

      const penLeft = pos.x + radius - b.minX;
      const penRight = b.maxX - (pos.x - radius);
      const penBack = pos.z + radius - b.minZ;
      const penFront = b.maxZ - (pos.z - radius);
      const minPen = Math.min(penLeft, penRight, penBack, penFront);
      if (minPen > 0) {
        collided = true;
        if (minPen === penLeft) pos.x -= penLeft;
        else if (minPen === penRight) pos.x += penRight;
        else if (minPen === penBack) pos.z -= penBack;
        else pos.z += penFront;
      }
    }

    const cyls = this.queryCylinders(pos.x, pos.z, radius + 1.2);
    for (let i = 0; i < cyls.length; i++) {
      const c = cyls[i];
      if (pos.y >= c.yMax || pos.y + height <= c.yMin) continue;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const dist = Math.hypot(dx, dz);
      const minDist = radius + c.radius;
      if (dist < minDist) {
        collided = true;
        if (dist > 0.0001) {
          const push = minDist - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          pos.x += minDist;
        }
      }
    }

    return { groundY, collided };
  }

  // Fast ray vs AABB slab intersection
  private rayAABB(
    ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number,
    b: AABB,
    maxDist: number
  ): { t: number; nx: number; ny: number; nz: number } | null {
    let tmin = 0;
    let tmax = maxDist;
    let nx = 0, ny = 0, nz = 0;

    if (Math.abs(dx) < 1e-6) {
      if (ox < b.minX || ox > b.maxX) return null;
    } else {
      const inv = 1 / dx;
      let t1 = (b.minX - ox) * inv;
      let t2 = (b.maxX - ox) * inv;
      let nSign = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; nSign = 1; }
      if (t1 > tmin) { tmin = t1; nx = nSign; ny = 0; nz = 0; }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    if (Math.abs(dy) < 1e-6) {
      if (oy < b.minY || oy > b.maxY) return null;
    } else {
      const inv = 1 / dy;
      let t1 = (b.minY - oy) * inv;
      let t2 = (b.maxY - oy) * inv;
      let nSign = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; nSign = 1; }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = nSign; nz = 0; }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    if (Math.abs(dz) < 1e-6) {
      if (oz < b.minZ || oz > b.maxZ) return null;
    } else {
      const inv = 1 / dz;
      let t1 = (b.minZ - oz) * inv;
      let t2 = (b.maxZ - oz) * inv;
      let nSign = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; nSign = 1; }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = nSign; }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    if (tmin >= 0 && tmin <= maxDist) {
      return { t: tmin, nx, ny, nz };
    }
    return null;
  }

  // World raycast against solid AABBs + sampled terrain surface (returns exact face normal & material tag!)
  public raycastWorld(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    skipTerrain = false
  ): {
    hit: boolean;
    distance: number;
    point: THREE.Vector3;
    normal: THREE.Vector3;
    surface: 'wall' | 'terrain' | 'none';
    tag?: AABB['tag'];
    thickness: number;
  } {
    let bestT = maxDist;
    let hit = false;
    let surface: 'wall' | 'terrain' | 'none' = 'none';
    let bestTag: AABB['tag'] | undefined;
    let bestThickness = 1.0;
    const bestNormal = new THREE.Vector3(0, 1, 0);

    // Step along grid cells covered by ray
    const checked = new Set<AABB>();
    const steps = Math.min(48, Math.ceil(maxDist / 16));
    const stepLen = maxDist / Math.max(1, steps);
    for (let s = 0; s <= steps; s++) {
      const px = origin.x + dir.x * (s * stepLen);
      const pz = origin.z + dir.z * (s * stepLen);
      const cx = Math.floor(px / CELL_SIZE);
      const cz = Math.floor(pz / CELL_SIZE);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const arr = this.aabbGrid.get(this.key(cx + ox, cz + oz));
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) {
            const b = arr[i];
            if (checked.has(b)) continue;
            checked.add(b);
            const res = this.rayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, b, bestT);
            if (res && res.t >= 0 && res.t < bestT) {
              bestT = res.t;
              hit = true;
              surface = 'wall';
              bestTag = b.tag;
              bestNormal.set(res.nx, res.ny, res.nz);
              if (Math.abs(res.nx) > 0.5) bestThickness = b.maxX - b.minX;
              else if (Math.abs(res.ny) > 0.5) bestThickness = b.maxY - b.minY;
              else bestThickness = b.maxZ - b.minZ;
            }
          }
        }
      }
      if (s * stepLen > bestT) break;
    }

    // Coarse-to-fine terrain intersection
    if (!skipTerrain) {
      const tStep = bestT > 120 ? 3.5 : 2.0;
      let prevT = 0;
      for (let t = tStep; t <= bestT; t += tStep) {
        const px = origin.x + dir.x * t;
        const py = origin.y + dir.y * t;
        const pz = origin.z + dir.z * t;
        const gh = getTerrainHeight(px, pz);
        if (py <= gh) {
          let lo = prevT;
          let hi = t;
          for (let k = 0; k < 5; k++) {
            const mid = (lo + hi) * 0.5;
            const my = origin.y + dir.y * mid;
            const mgh = getTerrainHeight(origin.x + dir.x * mid, origin.z + dir.z * mid);
            if (my <= mgh) hi = mid;
            else lo = mid;
          }
          bestT = hi;
          hit = true;
          surface = 'terrain';
          bestTag = undefined;
          bestNormal.set(0, 1, 0);
          bestThickness = 10;
          break;
        }
        prevT = t;
      }
    }

    return {
      hit,
      distance: bestT,
      point: new THREE.Vector3(
        origin.x + dir.x * bestT,
        origin.y + dir.y * bestT,
        origin.z + dir.z * bestT
      ),
      normal: bestNormal,
      surface,
      tag: bestTag,
      thickness: bestThickness,
    };
  }

  public hasLineOfSight(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const dir = new THREE.Vector3().subVectors(b, a);
    const dist = dir.length();
    if (dist < 0.5) return true;
    dir.divideScalar(dist);
    const res = this.raycastWorld(a, dir, dist - 0.35);
    return !res.hit;
  }
}
