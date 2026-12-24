import * as THREE from 'three';

// Deterministic pseudo-random helper for crisp procedural Canvas textures
function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1, isColor = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  return tex;
}

export interface ProceduralTextures {
  grass: THREE.CanvasTexture;
  concrete: THREE.CanvasTexture;
  brick: THREE.CanvasTexture;
  plaster: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  metal: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  crate: THREE.CanvasTexture;
  roofTile: THREE.CanvasTexture;
  camouflage: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  foliage: THREE.CanvasTexture;
  pineNeedles: THREE.CanvasTexture;
}

let cached: ProceduralTextures | null = null;

export function getTextures(): ProceduralTextures {
  if (cached) return cached;

  // Rich sunlit Erangel-style grass micro-detail
  const [grassC, gCtx] = makeCanvas(256);
  gCtx.fillStyle = '#c8d6a8';
  gCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const x = hash(i, 1) * 256;
    const y = hash(i, 2) * 256;
    const v = 165 + Math.floor(hash(i, 3) * 78);
    const g = Math.min(255, v + 14);
    gCtx.fillStyle = i % 5 === 0 ? `rgb(${v + 12},${v + 2},${v - 34})` : `rgb(${v - 18},${g},${v - 28})`;
    gCtx.fillRect(x, y, 2, 2 + hash(i, 4) * 4);
  }

  // Concrete panels
  const [concC, cCtx] = makeCanvas(256);
  cCtx.fillStyle = '#9aa0a6';
  cCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = hash(i, 7) * 256;
    const y = hash(i, 8) * 256;
    const v = 128 + Math.floor(hash(i, 9) * 50);
    cCtx.fillStyle = `rgba(${v},${v},${v + 2},0.35)`;
    cCtx.fillRect(x, y, 3, 3);
  }
  cCtx.strokeStyle = 'rgba(55,60,65,0.45)';
  cCtx.lineWidth = 2;
  cCtx.strokeRect(1, 1, 254, 126);
  cCtx.strokeRect(1, 129, 254, 126);
  cCtx.beginPath();
  cCtx.moveTo(128, 0);
  cCtx.lineTo(128, 128);
  cCtx.stroke();

  // Brick
  const [brickC, bCtx] = makeCanvas(256);
  bCtx.fillStyle = '#6c665f';
  bCtx.fillRect(0, 0, 256, 256);
  const rows = 8;
  const cols = 4;
  const bh = 256 / rows;
  const bw = 256 / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const shade = Math.floor(hash(r * 13 + c, 15) * 36);
      bCtx.fillStyle = `rgb(${132 + shade},${76 + Math.floor(shade * 0.6)},${62 + Math.floor(shade * 0.5)})`;
      bCtx.fillRect(c * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
    }
  }

  // Plaster / painted wall
  const [plastC, pCtx] = makeCanvas(256);
  pCtx.fillStyle = '#cfc7b8';
  pCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const x = hash(i, 21) * 256;
    const y = hash(i, 22) * 256;
    const a = 0.08 + hash(i, 23) * 0.1;
    pCtx.fillStyle = hash(i, 24) > 0.5 ? `rgba(110,100,88,${a})` : `rgba(240,235,222,${a})`;
    pCtx.fillRect(x, y, 4, 3);
  }
  pCtx.fillStyle = 'rgba(70,65,58,0.18)';
  pCtx.fillRect(0, 220, 256, 36);

  // Wood planks
  const [woodC, wCtx] = makeCanvas(256);
  wCtx.fillStyle = '#7c5636';
  wCtx.fillRect(0, 0, 256, 256);
  for (let p = 0; p < 8; p++) {
    const py = p * 32;
    const shift = Math.floor(hash(p, 30) * 24) - 12;
    wCtx.fillStyle = `rgb(${124 + shift},${84 + shift},${52 + Math.floor(shift * 0.7)})`;
    wCtx.fillRect(0, py + 1, 256, 30);
    wCtx.fillStyle = 'rgba(40,24,12,0.5)';
    wCtx.fillRect(0, py, 256, 2);
    for (let g = 0; g < 14; g++) {
      wCtx.fillStyle = `rgba(55,33,18,${0.08 + hash(p * 20 + g, 31) * 0.12})`;
      wCtx.fillRect(0, py + hash(p * 20 + g, 32) * 28, 256, 1.5);
    }
  }

  // Corrugated metal
  const [metalC, mCtx] = makeCanvas(256);
  for (let x = 0; x < 256; x++) {
    const s = Math.sin((x / 256) * Math.PI * 32) * 0.5 + 0.5;
    const v = 90 + Math.floor(s * 54);
    mCtx.fillStyle = `rgb(${v},${v + 4},${v + 9})`;
    mCtx.fillRect(x, 0, 1, 256);
  }
  for (let i = 0; i < 600; i++) {
    const x = hash(i, 41) * 256;
    const y = hash(i, 42) * 256;
    mCtx.fillStyle = `rgba(112,72,44,${0.12 * hash(i, 43)})`;
    mCtx.fillRect(x, y, 5, 5);
  }

  // Asphalt road
  const [aspC, aCtx] = makeCanvas(256);
  aCtx.fillStyle = '#33373d';
  aCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3600; i++) {
    const x = hash(i, 51) * 256;
    const y = hash(i, 52) * 256;
    const v = 42 + Math.floor(hash(i, 53) * 34);
    aCtx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    aCtx.fillRect(x, y, 2, 2);
  }
  // Dashed yellow centerline
  aCtx.fillStyle = '#d4a63a';
  aCtx.fillRect(123, 18, 10, 88);
  aCtx.fillRect(123, 148, 10, 88);
  // White shoulder stripes
  aCtx.fillStyle = 'rgba(220,225,230,0.65)';
  aCtx.fillRect(10, 0, 5, 256);
  aCtx.fillRect(241, 0, 5, 256);

  // Military Crate
  const [crateC, crCtx] = makeCanvas(128);
  crCtx.fillStyle = '#6f5c3e';
  crCtx.fillRect(0, 0, 128, 128);
  crCtx.strokeStyle = '#3d301e';
  crCtx.lineWidth = 10;
  crCtx.strokeRect(5, 5, 118, 118);
  crCtx.beginPath();
  crCtx.moveTo(10, 10);
  crCtx.lineTo(118, 118);
  crCtx.moveTo(118, 10);
  crCtx.lineTo(10, 118);
  crCtx.stroke();
  crCtx.fillStyle = '#e5a93c';
  crCtx.fillRect(46, 56, 36, 16);

  // Roof tile
  const [roofC, rCtx] = makeCanvas(256);
  rCtx.fillStyle = '#5e3428';
  rCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 24) {
    for (let x = 0; x < 256; x += 32) {
      const sh = Math.floor(hash(x, y) * 24);
      rCtx.fillStyle = `rgb(${112 + sh},${54 + Math.floor(sh * 0.5)},${42 + Math.floor(sh * 0.4)})`;
      rCtx.fillRect(x + 1, y + 1, 30, 21);
    }
  }

  // Camouflage
  const [camoC, cmCtx] = makeCanvas(256);
  cmCtx.fillStyle = '#4e593e';
  cmCtx.fillRect(0, 0, 256, 256);
  const palette = ['#353d2a', '#696649', '#2b2d22', '#7a7054'];
  for (let i = 0; i < 42; i++) {
    cmCtx.fillStyle = palette[i % palette.length];
    cmCtx.beginPath();
    cmCtx.ellipse(
      hash(i, 71) * 256,
      hash(i, 72) * 256,
      14 + hash(i, 73) * 26,
      10 + hash(i, 74) * 22,
      hash(i, 75) * Math.PI,
      0,
      Math.PI * 2
    );
    cmCtx.fill();
  }

  // Realistic grooved tree bark
  const [barkC, bkCtx] = makeCanvas(256);
  bkCtx.fillStyle = '#4e3b2a';
  bkCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    const x = hash(i, 81) * 256;
    const y = hash(i, 82) * 256;
    const h = 18 + hash(i, 83) * 44;
    const shade = Math.floor(hash(i, 84) * 34);
    bkCtx.fillStyle = i % 3 === 0 ? `rgb(${54 + shade},${40 + shade},${28 + Math.floor(shade * 0.7)})` : `rgb(${84 + shade},${62 + shade},${42 + Math.floor(shade * 0.7)})`;
    bkCtx.fillRect(x, y, 2 + hash(i, 85) * 4, h);
  }

  // Realistic broadleaf foliage texture (layered leaf clusters)
  const [folC, fCtx] = makeCanvas(256);
  fCtx.fillStyle = '#2f5226';
  fCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = hash(i, 91) * 256;
    const y = hash(i, 92) * 256;
    const r = 4 + hash(i, 93) * 8;
    const sh = Math.floor(hash(i, 94) * 48);
    fCtx.fillStyle = `rgb(${38 + sh},${78 + Math.floor(sh * 1.15)},${28 + Math.floor(sh * 0.5)})`;
    fCtx.beginPath();
    fCtx.ellipse(x, y, r, r * 0.65, hash(i, 95) * Math.PI, 0, Math.PI * 2);
    fCtx.fill();
  }

  // Realistic pine needles texture
  const [pineC, pnCtx] = makeCanvas(256);
  pnCtx.fillStyle = '#1f3b24';
  pnCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const x = hash(i, 101) * 256;
    const y = hash(i, 102) * 256;
    const a = hash(i, 103) * Math.PI * 2;
    const sh = Math.floor(hash(i, 104) * 40);
    pnCtx.strokeStyle = `rgb(${26 + sh},${58 + sh},${34 + Math.floor(sh * 0.6)})`;
    pnCtx.lineWidth = 2;
    pnCtx.beginPath();
    pnCtx.moveTo(x, y);
    pnCtx.lineTo(x + Math.cos(a) * 11, y + Math.sin(a) * 11);
    pnCtx.stroke();
  }

  cached = {
    grass: toTexture(grassC, 40, 40),
    concrete: toTexture(concC, 2, 2),
    brick: toTexture(brickC, 2, 2),
    plaster: toTexture(plastC, 2, 2),
    wood: toTexture(woodC, 2, 2),
    metal: toTexture(metalC, 2, 2),
    asphalt: toTexture(aspC, 1, 4),
    crate: toTexture(crateC, 1, 1),
    roofTile: toTexture(roofC, 3, 2),
    camouflage: toTexture(camoC, 1, 1),
    bark: toTexture(barkC, 2, 3),
    foliage: toTexture(folC, 2, 2),
    pineNeedles: toTexture(pineC, 2, 2),
  };

  return cached;
}
