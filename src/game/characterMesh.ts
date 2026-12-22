import * as THREE from 'three';
import { CharacterPreset, Stance, WeaponId } from './types';
import { createWeaponMesh, WeaponVisual } from './weaponMesh';

export interface AnimState {
  moveSpeed: number;
  maxSpeed: number;
  stance: Stance;
  isGrounded: boolean;
  isAiming: boolean;
  isDropping: boolean;
  hasParachute: boolean;
  inVehicle: boolean;
  reloadProgress: number;
  recoilKick: number;
  dead: boolean;
  aimPitch: number;
  hitFlinch?: number;
  grenadeThrowProgress?: number;
  isSprinting?: boolean;
  turnRate?: number;
  strafeRatio?: number;
  landingImpact?: number;
}

// Generate crisp diagonal two-tone split hoodie texture (gray right + orange left) like the reference image!
function createTwoToneHoodieTexture(grayHex: number, orangeHex: number, hoodColorHex: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const gray = '#' + grayHex.toString(16).padStart(6, '0');
  const orange = '#' + orangeHex.toString(16).padStart(6, '0');
  const hood = '#' + hoodColorHex.toString(16).padStart(6, '0');

  // Fill neutral gray base
  ctx.fillStyle = gray;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle fabric weave noise
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.03)';
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  // Diagonal orange color-block connecting cleanly across the front-left torso to the orange left sleeve!
  // On Three.js CylinderGeometry, rotation.y = 0 maps theta=0 (+Z back) to u=0, theta=PI (-Z front) to u=0.5,
  // and character LEFT (-X) spans u=0.5..0.75..1.0.
  ctx.fillStyle = orange;
  ctx.beginPath();
  ctx.moveTo(252, 0);
  ctx.lineTo(512, 0);
  ctx.lineTo(512, 512);
  ctx.lineTo(310, 512);
  ctx.quadraticCurveTo(255, 290, 252, 0);
  ctx.closePath();
  ctx.fill();

  // Subtle ribbed gray collar shadow
  ctx.fillStyle = hood;
  ctx.fillRect(0, 0, 512, 42);

  // Soft shading under chest fold
  const grad = ctx.createLinearGradient(0, 380, 0, 512);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 380, 512, 132);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Sculpted stylized hair/beard texture with subtle directional strands
function createHairTexture(hex: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const base = new THREE.Color(hex);
  ctx.fillStyle = '#' + base.getHexString();
  ctx.fillRect(0, 0, 256, 256);

  const dark = base.clone().multiplyScalar(0.68);
  const light = base.clone().lerp(new THREE.Color(0xffffff), 0.16);
  for (let i = 0; i < 180; i++) {
    const x = (i / 180) * 256;
    ctx.strokeStyle = i % 3 === 0 ? '#' + light.getHexString() : '#' + dark.getHexString();
    ctx.lineWidth = 1.5 + Math.random() * 2;
    ctx.globalAlpha = 0.25 + Math.random() * 0.25;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 8, 85, x - 8, 170, x, 256);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class CharacterRig {
  public root: THREE.Group;
  public bodyPivot: THREE.Group;
  public torso: THREE.Group;
  public head: THREE.Group;
  public leftArm: THREE.Group;
  public leftForeArm: THREE.Group;
  public rightArm: THREE.Group;
  public rightForeArm: THREE.Group;
  public leftLeg: THREE.Group;
  public leftShin: THREE.Group;
  public rightLeg: THREE.Group;
  public rightShin: THREE.Group;
  public weaponAnchor: THREE.Group;
  public parachute: THREE.Group;

  public vestMesh: THREE.Object3D = new THREE.Object3D();
  public helmetMesh: THREE.Object3D = new THREE.Object3D();

  public currentWeaponId: WeaponId = 'm416';
  public weaponVisual: WeaponVisual;

  private preset: CharacterPreset;
  private isFemale: boolean;
  private eyeL: THREE.Group;
  private eyeR: THREE.Group;
  private ponytailPivot: THREE.Group | null = null;
  private watchMesh: THREE.Object3D | null = null;

  private animTime = Math.random() * 10;
  private blinkTimer = 2.0 + Math.random() * 2.5;
  private flashTimer = 0;
  private smoothBodyY = 0;
  private smoothBodyRotX = 0;
  private smoothPitch = 0;
  private smoothHit = 0;
  private smoothLand = 0;
  private deathTimer = 0;
  private deathFallDir = 1;

  constructor(preset: CharacterPreset) {
    this.preset = preset;
    this.isFemale = preset.modelType === 'casual_female';

    this.root = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.root.add(this.bodyPivot);

    // Match the exact soft matte Pixar/3D-avatar palette from the uploaded reference image!
    const isHeroMax = preset.id === 'max';
    const hoodBlueHex = isHeroMax ? 0x3b6584 : preset.pantsColor;
    const grayHex = isHeroMax ? 0x878d95 : preset.secondaryColor;
    const orangeHex = isHeroMax ? 0xf27d32 : preset.topColor;
    const shortsHex = isHeroMax ? 0x4b7493 : preset.pantsColor;
    const shoeOrangeHex = isHeroMax ? 0xf07a2f : preset.shoeColor;
    const skinHex = isHeroMax ? 0xebc2a6 : preset.skinColor;
    const hairHex = isHeroMax ? 0x4b2f21 : preset.hairColor;

    const hoodieTex = createTwoToneHoodieTexture(grayHex, orangeHex, hoodBlueHex);
    const hairTex = createHairTexture(hairHex);

    const torsoMat = new THREE.MeshStandardMaterial({ map: hoodieTex, roughness: 0.86, metalness: 0.02 });
    const grayMat = new THREE.MeshStandardMaterial({ color: grayHex, roughness: 0.86, metalness: 0.02 });
    const orangeMat = new THREE.MeshStandardMaterial({ color: orangeHex, roughness: 0.8, metalness: 0.04 });
    const hoodMat = new THREE.MeshStandardMaterial({ color: hoodBlueHex, roughness: 0.88, metalness: 0.02 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: shortsHex, roughness: 0.82, metalness: 0.03 });
    const leggingsMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(shortsHex).multiplyScalar(0.92), roughness: 0.78, metalness: 0.04 });
    const skinMat = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.62, metalness: 0.0 });
    const hairMat = new THREE.MeshStandardMaterial({ map: hairTex, roughness: 0.78, metalness: 0.04 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.35, metalness: 0.25 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
    const shoeOrangeMat = new THREE.MeshStandardMaterial({ color: shoeOrangeHex, roughness: 0.56, metalness: 0.06 });

    // Slim athletic stylized proportions matching reference (slightly longer legs, trim waist, sculpted calves, expressive head)
    const hipX = this.isFemale ? 0.095 : 0.105;
    const shoulderX = this.isFemale ? 0.21 : 0.235;

    // ---- 1. ATHLETIC SHORTS + COMPRESSION LEGGINGS + SCULPTED CALVES + RUNNING SNEAKERS ----
    const buildLeg = (side: -1 | 1): [THREE.Group, THREE.Group] => {
      const hip = new THREE.Group();
      hip.position.set(side * hipX, 0.92, 0);

      // Athletic shorts leg (tapered upper thigh)
      const shortsLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.078, 0.34, 16), shortsMat);
      shortsLeg.position.y = -0.17;
      hip.add(shortsLeg);

      // Diagonal bright orange pocket trim on outer side of shorts!
      const pocketTrim = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.145, 0.022), orangeMat);
      pocketTrim.position.set(side * 0.084, -0.09, -0.028);
      pocketTrim.rotation.x = 0.28;
      pocketTrim.rotation.z = side * -0.14;
      hip.add(pocketTrim);

      // Compression thigh knee band
      const thighTight = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.1, 8, 14), leggingsMat);
      thighTight.position.y = -0.35;
      hip.add(thighTight);

      const knee = new THREE.Group();
      knee.position.set(0, -0.42, 0);

      // Knee cap crease seam
      const kneeBand = new THREE.Mesh(new THREE.TorusGeometry(0.054, 0.008, 6, 16), hoodMat);
      kneeBand.rotation.x = Math.PI / 2;
      kneeBand.position.y = 0.0;
      knee.add(kneeBand);

      // Sculpted calf muscle (tapers to slim ankle, just like reference!)
      const calfUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.14, 8, 14), leggingsMat);
      calfUpper.scale.set(0.95, 1.0, 1.08);
      calfUpper.position.set(0, -0.14, 0.01);
      const ankle = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.036, 0.24, 14), leggingsMat);
      ankle.position.y = -0.3;
      knee.add(calfUpper, ankle);

      // Chunky sporty orange & slate-blue running sneaker with white laces & sculpted sole!
      const shoe = new THREE.Group();
      shoe.position.set(0, -0.435, -0.04);

      // Upper orange shell
      const shoeBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.135, 8, 14), shoeOrangeMat);
      shoeBody.rotation.x = Math.PI / 2;
      shoeBody.scale.set(1.06, 1.0, 0.88);
      shoeBody.position.set(0, 0.01, -0.01);
      shoe.add(shoeBody);

      // Tongue + rear pull loop
      const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.068, 0.03), shoeOrangeMat);
      tongue.position.set(0, 0.048, -0.01);
      tongue.rotation.x = -0.38;
      const pullTab = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.058, 0.024), hoodMat);
      pullTab.position.set(0, 0.06, 0.088);
      shoe.add(tongue, pullTab);

      // White crisp diagonal mesh patch + white laces!
      const sideMeshL = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.034, 0.068), whiteMat);
      sideMeshL.position.set(side * 0.058, 0.002, -0.015);
      shoe.add(sideMeshL);
      for (let i = 0; i < 4; i++) {
        const lace = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.009, 0.011), whiteMat);
        lace.position.set(0, 0.05 - i * 0.006, -0.018 - i * 0.022);
        shoe.add(lace);
      }

      // Thick white contoured midsole + slate-blue outsole grip & heel wedge
      const midsole = new THREE.Mesh(new THREE.BoxGeometry(0.128, 0.034, 0.255), whiteMat);
      midsole.position.set(0, -0.028, -0.005);
      const heelWedge = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.042, 0.09), hoodMat);
      heelWedge.position.set(0, -0.026, 0.078);
      const outsole = new THREE.Mesh(new THREE.BoxGeometry(0.126, 0.014, 0.262), hoodMat);
      outsole.position.set(0, -0.048, -0.005);
      shoe.add(midsole, heelWedge, outsole);

      knee.add(shoe);
      hip.add(knee);
      return [hip, knee];
    };

    [this.leftLeg, this.leftShin] = buildLeg(-1);
    [this.rightLeg, this.rightShin] = buildLeg(1);
    this.bodyPivot.add(this.leftLeg, this.rightLeg);

    // ---- 2. SHORTS PELVIS + TWO-TONE HOODIE TORSO + WAISTBAND + ORANGE DRAWSTRINGS ----
    this.torso = new THREE.Group();
    this.torso.position.set(0, 0.92, 0);

    // Pelvis shorts block
    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.165, 0.16, 18), shortsMat);
    pelvis.scale.set(1.12, 1.0, 0.78);
    pelvis.position.y = -0.02;
    this.torso.add(pelvis);

    // Two long orange waist drawstrings with crisp white aglet tips!
    for (const s of [-1, 1]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.24, 6), orangeMat);
      cord.position.set(s * 0.024, -0.04, -0.145);
      cord.rotation.z = s * 0.06;
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.028, 6), whiteMat);
      tip.position.set(s * 0.031, -0.165, -0.145);
      this.torso.add(cord, tip);
    }

    // Orange stripe + ribbed gray hoodie waistband hem
    const orangeStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.162, 0.158, 0.022, 20), orangeMat);
    orangeStripe.scale.set(1.1, 1.0, 0.78);
    orangeStripe.position.y = 0.068;
    const waistband = new THREE.Mesh(new THREE.CylinderGeometry(0.164, 0.162, 0.078, 20), grayMat);
    waistband.scale.set(1.1, 1.0, 0.78);
    waistband.position.y = 0.115;
    this.torso.add(orangeStripe, waistband);

    // Sculpted athletic two-tone hoodie torso (diagonal gray + orange split via CanvasTexture!)
    const chestGeo = new THREE.CylinderGeometry(0.198, 0.158, 0.42, 24);
    const chest = new THREE.Mesh(chestGeo, torsoMat);
    chest.scale.set(1.06, 1.0, 0.78);
    chest.position.y = 0.35;
    // CylinderGeometry seam sits at +Z; rotation.y = 0 places u=0.5..0.75 directly on the front (-Z) matching the orange left sleeve!
    chest.rotation.y = 0;
    this.torso.add(chest);

    // Rounded shoulder bridge for natural upper torso silhouette
    const shouldersCap = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.18, 8, 16), grayMat);
    shouldersCap.rotation.z = Math.PI / 2;
    shouldersCap.scale.set(0.82, 1.0, 0.78);
    shouldersCap.position.y = 0.51;
    this.torso.add(shouldersCap);

    // Slate-blue folded hood collar resting behind neck + tiny chest orange drawstrings!
    const hoodRing = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.044, 10, 22), hoodMat);
    hoodRing.rotation.x = Math.PI / 2 + 0.18;
    hoodRing.position.set(0, 0.555, 0.025);
    const hoodBack = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 10), hoodMat);
    hoodBack.scale.set(1.1, 0.65, 0.88);
    hoodBack.position.set(0, 0.52, 0.115);
    this.torso.add(hoodRing, hoodBack);

    for (const s of [-1, 1]) {
      const hCord = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.09, 6), whiteMat);
      hCord.position.set(s * 0.032, 0.495, -0.145);
      hCord.rotation.z = s * -0.12;
      this.torso.add(hCord);
    }

    // Female variant adds cute compact casual backpack; male hero keeps clean silhouette like reference!
    if (this.isFemale) {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.12), orangeMat);
      pack.position.set(0, 0.34, 0.18);
      this.torso.add(pack);
    }

    // ---- 3. NECK, SCULPTED HEAD, SWEPT WAVY QUIFF HAIR, BEARD & GLASSES ----
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.068, 0.12, 14), skinMat);
    neck.position.set(0, 0.59, -0.005);
    this.torso.add(neck);

    this.head = new THREE.Group();
    this.head.position.set(0, 0.635, 0);

    // Expressive slightly elongated stylized head (matches reference proportions cleanly!)
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.185, 22, 20), skinMat);
    skull.scale.set(0.86, 1.12, 0.94);
    skull.position.y = 0.21;
    this.head.add(skull);

    // Cute sculpted protruding ears
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), skinMat);
      ear.scale.set(0.45, 0.98, 0.78);
      ear.position.set(s * 0.165, 0.19, 0.005);
      ear.rotation.z = s * -0.18;
      this.head.add(ear);
    }

    // Sculpted cute stylized nose
    const nose = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.044, 6, 10), skinMat);
    nose.position.set(0, 0.175, -0.178);
    nose.rotation.x = 0.28;
    const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), skinMat);
    noseTip.position.set(0, 0.155, -0.188);
    this.head.add(nose, noseTip);

    // Warm friendly expressive eyes
    const buildEye = (side: -1 | 1) => {
      const eg = new THREE.Group();
      eg.position.set(side * 0.064, 0.222, -0.156);
      const sclera = new THREE.Mesh(
        new THREE.SphereGeometry(0.036, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      sclera.scale.set(0.95, 1.05, 0.42);
      const iris = new THREE.Mesh(
        new THREE.SphereGeometry(0.023, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0x3b2416 })
      );
      iris.position.set(0, -0.001, -0.011);
      const pupil = new THREE.Mesh(
        new THREE.SphereGeometry(0.012, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0x111111 })
      );
      pupil.position.set(0, -0.001, -0.02);
      const shine = new THREE.Mesh(
        new THREE.SphereGeometry(0.008, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      shine.position.set(0.008, 0.009, -0.029);
      eg.add(sclera, iris, pupil, shine);
      return eg;
    };
    this.eyeL = buildEye(-1);
    this.eyeR = buildEye(1);
    this.head.add(this.eyeL, this.eyeR);

    // Expressive sculpted eyebrows
    for (const s of [-1, 1]) {
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.056, 6, 8), hairMat);
      brow.rotation.z = Math.PI / 2 + s * 0.14;
      brow.position.set(s * 0.066, 0.285, -0.154);
      this.head.add(brow);
    }

    // Subtle friendly smirk
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.007, 6, 12, Math.PI * 0.78), darkMat);
    mouth.rotation.z = Math.PI * 1.1;
    mouth.position.set(0, 0.108, -0.165);
    this.head.add(mouth);

    // --- SIGNATURE LOOK FROM REFERENCE IMAGE: FULL TRIMMED BEARD + MUSTACHE (for male presets except leo/optional!) ---
    if (!this.isFemale) {
      // Main sculpted jawline beard hugging the chin & lower cheeks
      const jawBeard = new THREE.Mesh(new THREE.SphereGeometry(0.166, 20, 14, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52), hairMat);
      jawBeard.scale.set(0.95, 1.06, 0.96);
      jawBeard.position.set(0, 0.16, -0.008);
      this.head.add(jawBeard);

      // Rounded fuller chin volume
      const chin = new THREE.Mesh(new THREE.SphereGeometry(0.108, 16, 12), hairMat);
      chin.scale.set(1.08, 0.82, 0.92);
      chin.position.set(0, 0.055, -0.088);
      this.head.add(chin);

      // Sideburns neatly connecting beard to hairline
      for (const s of [-1, 1]) {
        const burn = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.12, 6, 8), hairMat);
        burn.position.set(s * 0.142, 0.165, -0.042);
        burn.rotation.x = 0.14;
        this.head.add(burn);
      }

      // Sculpted mustache above smile
      for (const s of [-1, 1]) {
        const stache = new THREE.Mesh(new THREE.CapsuleGeometry(0.019, 0.044, 6, 8), hairMat);
        stache.rotation.z = Math.PI / 2 - s * 0.24;
        stache.position.set(s * 0.032, 0.122, -0.172);
        this.head.add(stache);
      }
    }

    // --- SIGNATURE SWEPT-UP WAVY QUIFF / POMPADOUR HAIR ---
    // Neat faded sides & back
    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.174, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    hairBack.scale.set(0.93, 1.05, 0.98);
    hairBack.position.set(0, 0.25, 0.022);
    this.head.add(hairBack);

    if (preset.hairStyle === 'ponytail') {
      this.ponytailPivot = new THREE.Group();
      this.ponytailPivot.position.set(0, 0.3, 0.17);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 6, 12), orangeMat);
      const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.22, 8, 12), hairMat);
      tail.position.set(0, -0.12, 0.08);
      tail.rotation.x = 0.45;
      this.ponytailPivot.add(band, tail);
      this.head.add(this.ponytailPivot);
    } else if (preset.hairStyle === 'bob') {
      for (const s of [-1, 1]) {
        const sideLock = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.22, 6, 12), hairMat);
        sideLock.position.set(s * 0.15, 0.17, 0.025);
        this.head.add(sideLock);
      }
    } else {
      // Iconic voluminous swept-up wavy quiff / pompadour (matches uploaded photo!)
      const quiffBase = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.19, 10, 16), hairMat);
      quiffBase.rotation.z = Math.PI / 2 - 0.18;
      quiffBase.rotation.y = 0.16;
      quiffBase.scale.set(1.18, 1.0, 1.05);
      quiffBase.position.set(0.025, 0.388, -0.048);
      this.head.add(quiffBase);

      // Swept forward-right wave curl peak
      const wavePeak = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 12), hairMat);
      wavePeak.scale.set(1.15, 0.88, 1.25);
      wavePeak.position.set(0.088, 0.432, -0.082);
      wavePeak.rotation.set(-0.28, -0.22, -0.35);
      this.head.add(wavePeak);

      // Secondary combed side ridges for rich sculpted hair silhouette
      const ridge1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.16, 8, 12), hairMat);
      ridge1.rotation.z = Math.PI / 2 - 0.1;
      ridge1.position.set(-0.02, 0.402, 0.035);
      const ridge2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.14, 8, 12), hairMat);
      ridge2.rotation.z = Math.PI / 2 - 0.25;
      ridge2.position.set(0.06, 0.425, -0.015);
      this.head.add(ridge1, ridge2);
    }

    // --- SIGNATURE ROUNDED BLACK-FRAME EYEGLASSES WITH WHITE TEMPLES ---
    if (!this.isFemale || preset.accessory !== 'none') {
      const glasses = new THREE.Group();
      const rimMat = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.28, metalness: 0.35 });
      const lensMat = new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        roughness: 0.08,
        metalness: 0.2,
        transparent: true,
        opacity: 0.22,
      });

      for (const s of [-1, 1]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.049, 0.008, 8, 22), rimMat);
        rim.position.set(s * 0.065, 0.222, -0.184);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.045, 18), lensMat);
        lens.rotation.y = Math.PI;
        lens.position.set(s * 0.065, 0.222, -0.183);
        // White temple arm connecting glasses to ear (exact match to photo!)
        const temple = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.016, 0.175), whiteMat);
        temple.position.set(s * 0.125, 0.226, -0.092);
        temple.rotation.y = s * -0.18;
        glasses.add(rim, lens, temple);
      }
      // Center nose bridge
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.012, 0.012), rimMat);
      bridge.position.set(0, 0.232, -0.186);
      glasses.add(bridge);
      this.head.add(glasses);
      this.helmetMesh = glasses;
    }

    this.torso.add(this.head);

    // ---- 4. SHORT-SLEEVE ARMS (GRAY RIGHT / ORANGE LEFT) + BARE FOREARMS + SMARTWATCH ----
    const buildArm = (side: -1 | 1): [THREE.Group, THREE.Group] => {
      const shoulder = new THREE.Group();
      shoulder.rotation.order = 'YXZ';
      shoulder.position.set(side * shoulderX, 0.48, 0);

      // Right arm (side=+1 in local? In -Z forward, local +X is character's RIGHT!) gets GRAY short sleeve;
      // Left arm (local -X) gets ORANGE short sleeve — matching the uploaded image 100%!
      const sleeveMat = side === 1 ? grayMat : orangeMat;

      const sJoint = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), sleeveMat);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.056, 0.185, 14), sleeveMat);
      sleeve.position.y = -0.09;
      shoulder.add(sJoint, sleeve);

      // Bare athletic upper bicep peeking out from short sleeve
      const bicep = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.12, 6, 12), skinMat);
      bicep.position.y = -0.22;
      shoulder.add(bicep);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.29, 0);

      const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.21, 8, 12), skinMat);
      forearm.position.y = -0.12;
      elbow.add(forearm);

      // Dark smartwatch / fitness band on right wrist!
      if (side === 1) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.011, 6, 16), darkMat);
        band.rotation.x = Math.PI / 2;
        band.position.y = -0.21;
        elbow.add(band);
        this.watchMesh = band;
      }

      // Stylized hand
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), skinMat);
      hand.scale.set(0.95, 1.15, 0.8);
      hand.position.y = -0.265;
      elbow.add(hand);

      shoulder.add(elbow);
      return [shoulder, elbow];
    };

    [this.leftArm, this.leftForeArm] = buildArm(-1);
    [this.rightArm, this.rightForeArm] = buildArm(1);
    this.torso.add(this.leftArm, this.rightArm);
    this.bodyPivot.add(this.torso);

    // Weapon anchor attached cleanly at torso level
    this.weaponAnchor = new THREE.Group();
    this.root.add(this.weaponAnchor);
    this.weaponVisual = createWeaponMesh(this.currentWeaponId);
    this.weaponAnchor.add(this.weaponVisual.group);

    // Matching vibrant orange & slate parachute wing
    this.parachute = new THREE.Group();
    this.parachute.visible = false;
    const canopyMat = new THREE.MeshStandardMaterial({ color: orangeHex, roughness: 0.65, side: THREE.DoubleSide });
    const stripeMat = new THREE.MeshStandardMaterial({ color: hoodBlueHex, roughness: 0.65, side: THREE.DoubleSide });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.45, 2.4), canopyMat);
    canopy.position.set(0, 4.55, 0);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.48, 2.44), stripeMat);
    stripe.position.set(0, 4.55, 0);
    const lineMat = new THREE.LineBasicMaterial({ color: 0xf8fafc });
    for (const sx of [-2.3, -1.0, 1.0, 2.3]) {
      for (const sz of [-0.9, 0.9]) {
        const lg = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(sx > 0 ? 0.2 : -0.2, 1.4, sz > 0 ? 0.12 : -0.12),
          new THREE.Vector3(sx, 4.32, sz),
        ]);
        this.parachute.add(new THREE.Line(lg, lineMat));
      }
    }
    this.parachute.add(canopy, stripe);
    this.root.add(this.parachute);

    this.bodyPivot.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    void this.watchMesh;
  }

  public setWeapon(id: WeaponId): void {
    if (id === this.currentWeaponId) return;
    this.currentWeaponId = id;
    this.weaponAnchor.remove(this.weaponVisual.group);
    this.weaponVisual = createWeaponMesh(id);
    this.weaponAnchor.add(this.weaponVisual.group);
  }

  public setArmorVisibility(_hasVest: boolean, _hasHelmet: boolean): void {
    // Keep clean signature hoodie look unobstructed!
  }

  public triggerMuzzleFlash(): void {
    this.flashTimer = 0.055;
    this.weaponVisual.muzzleFlash.visible = true;
    this.weaponVisual.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    this.weaponVisual.muzzleFlash.scale.setScalar(0.9 + Math.random() * 0.45);
  }

  public getMuzzleWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.weaponVisual.muzzlePoint.getWorldPosition(target);
  }

  public update(dt: number, state: AnimState): void {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.weaponVisual.muzzleFlash.visible = false;
    }

    // Natural eye blinking
    this.blinkTimer -= dt;
    const isBlinking = this.blinkTimer <= 0.11;
    if (this.blinkTimer <= 0) this.blinkTimer = 2.6 + Math.random() * 3.0;
    const eyeScaleY = isBlinking ? 0.12 : 1.0;
    this.eyeL.scale.y = THREE.MathUtils.lerp(this.eyeL.scale.y, eyeScaleY, Math.min(1, dt * 28));
    this.eyeR.scale.y = THREE.MathUtils.lerp(this.eyeR.scale.y, eyeScaleY, Math.min(1, dt * 28));

    if (state.dead) {
      if (this.deathTimer === 0) this.deathFallDir = Math.random() > 0.5 ? 1 : -1;
      this.deathTimer += dt;
      const t = Math.min(1, this.deathTimer * 2.8);
      const ease = 1 - Math.pow(1 - t, 3);
      this.parachute.visible = false;
      this.weaponAnchor.visible = false;
      this.bodyPivot.rotation.x = THREE.MathUtils.lerp(0, -Math.PI * 0.5 * this.deathFallDir, ease);
      this.bodyPivot.rotation.z = THREE.MathUtils.lerp(0, 0.22 * this.deathFallDir, ease);
      this.bodyPivot.position.y = THREE.MathUtils.lerp(0, 0.2, ease);
      return;
    } else if (this.deathTimer > 0) {
      this.deathTimer = 0;
      this.bodyPivot.rotation.set(0, 0, 0);
      this.bodyPivot.position.set(0, 0, 0);
    }

    this.parachute.visible = state.hasParachute;
    const spd = state.moveSpeed;
    const spdRatio = Math.min(1.35, spd / Math.max(1, state.maxSpeed));
    this.animTime += dt * (spd > 0.25 ? 6.2 + spdRatio * 7.8 : 2.1);

    this.smoothPitch = THREE.MathUtils.lerp(this.smoothPitch, THREE.MathUtils.clamp(state.aimPitch, -0.75, 0.75), Math.min(1, dt * 14));
    this.smoothHit = THREE.MathUtils.lerp(this.smoothHit, state.hitFlinch ?? 0, Math.min(1, dt * 16));
    this.smoothLand = THREE.MathUtils.lerp(this.smoothLand, state.landingImpact ?? 0, Math.min(1, dt * 14));

    let targetBodyY = 0;
    let targetBodyRotX = 0;
    let targetTorsoRotX = 0;

    if (state.inVehicle) {
      this.weaponAnchor.visible = false;
      targetBodyY = -0.32;
      this.leftLeg.rotation.x = 1.38;
      this.leftShin.rotation.x = -1.28;
      this.rightLeg.rotation.x = 1.38;
      this.rightShin.rotation.x = -1.28;
      this.leftArm.rotation.set(1.05, -0.2, 0);
      this.leftForeArm.rotation.x = 0.35;
      this.rightArm.rotation.set(1.05, 0.2, 0);
      this.rightForeArm.rotation.x = 0.35;
    } else if (state.isDropping) {
      this.weaponAnchor.visible = false;
      targetBodyRotX = state.hasParachute ? 0.12 : 1.15;
      targetBodyY = state.hasParachute ? 0 : 0.6;
      const flutter = Math.sin(this.animTime * 2.2) * 0.2;
      this.leftLeg.rotation.x = state.hasParachute ? 0.15 : -0.25 + flutter;
      this.rightLeg.rotation.x = state.hasParachute ? -0.1 : -0.25 - flutter;
      this.leftShin.rotation.x = -0.35;
      this.rightShin.rotation.x = -0.35;
      this.leftArm.rotation.set(state.hasParachute ? 2.55 : -0.5, 0, state.hasParachute ? -0.45 : -0.8);
      this.rightArm.rotation.set(state.hasParachute ? 2.55 : -0.5, 0, state.hasParachute ? 0.45 : 0.8);
      this.leftForeArm.rotation.x = 0.2;
      this.rightForeArm.rotation.x = 0.2;
    } else {
      this.weaponAnchor.visible = true;
      const isMoving = spd > 0.3 && state.isGrounded;
      const swing = isMoving ? Math.sin(this.animTime) * (state.isSprinting ? 0.85 : 0.62) * Math.min(1.1, spdRatio + 0.15) : 0;
      const bounce = isMoving ? Math.abs(Math.sin(this.animTime)) * (state.isSprinting ? 0.08 : 0.045) : Math.sin(this.animTime) * 0.012;

      const squash = this.smoothLand * 0.12;
      this.bodyPivot.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5);

      if (state.stance === 'crouch') {
        targetBodyY = -0.28 + bounce * 0.5;
        targetTorsoRotX = -0.22;
        this.leftLeg.rotation.x = 0.62 + swing * 0.45;
        this.leftShin.rotation.x = -0.95;
        this.rightLeg.rotation.x = 0.52 - swing * 0.45;
        this.rightShin.rotation.x = -0.95;
      } else if (state.stance === 'prone') {
        targetBodyY = -0.62;
        targetBodyRotX = -1.32;
        targetTorsoRotX = 0.42;
        this.leftLeg.rotation.x = swing * 0.22;
        this.rightLeg.rotation.x = -swing * 0.22;
        this.leftShin.rotation.x = -0.15;
        this.rightShin.rotation.x = -0.15;
      } else {
        targetBodyY = bounce - this.smoothLand * 0.16;
        targetTorsoRotX = (state.isSprinting ? -0.16 : isMoving ? -0.06 : 0) + this.smoothHit * 0.24;
        if (!state.isGrounded) {
          this.leftLeg.rotation.x = 0.48;
          this.leftShin.rotation.x = -0.78;
          this.rightLeg.rotation.x = -0.18;
          this.rightShin.rotation.x = -0.45;
        } else {
          this.leftLeg.rotation.x = swing;
          this.rightLeg.rotation.x = -swing;
          this.leftShin.rotation.x = -Math.max(0, -swing * 0.9) - (isMoving ? 0.1 : 0);
          this.rightShin.rotation.x = -Math.max(0, swing * 0.9) - (isMoving ? 0.1 : 0);
        }
      }

      if (this.ponytailPivot) {
        this.ponytailPivot.rotation.z = Math.sin(this.animTime) * (isMoving ? 0.28 : 0.05);
        this.ponytailPivot.rotation.x = isMoving ? 0.35 : 0.08;
      }

      this.head.rotation.x = this.smoothPitch * 0.52;
      this.head.rotation.y = THREE.MathUtils.clamp((state.turnRate ?? 0) * 0.14, -0.32, 0.32);

      // Two-handed rifle grip cleanly cradled at chest level (YXZ prevents outward flare)
      const recoil = state.recoilKick * 0.13;
      const reloadDip = state.reloadProgress > 0 ? Math.sin(state.reloadProgress * Math.PI) : 0;
      const throwArc = (state.grenadeThrowProgress ?? 0) > 0 ? Math.sin(state.grenadeThrowProgress! * Math.PI) : 0;

      const wepY = (state.stance === 'crouch' ? 0.96 : state.stance === 'prone' ? 0.52 : 1.18) + (state.isAiming ? 0.1 : 0) - reloadDip * 0.1 + bounce * 0.5;
      const wepZ = state.isAiming ? -0.39 : -0.35;
      this.weaponAnchor.position.set(state.isAiming ? 0.13 : 0.17, wepY, wepZ + recoil * 0.45);
      this.weaponAnchor.rotation.set(
        this.smoothPitch + recoil - reloadDip * 0.45,
        state.isAiming ? -0.02 : -0.04,
        reloadDip * 0.35
      );

      this.rightArm.rotation.set(1.12 + this.smoothPitch * 0.72 + recoil - throwArc * 1.1, 0.16, 0.03);
      this.rightForeArm.rotation.set(0.48 - reloadDip * 0.25, 0, 0);

      this.leftArm.rotation.set(1.14 + this.smoothPitch * 0.72 + recoil * 0.6 - reloadDip * 0.5, -0.62, -0.05);
      this.leftForeArm.rotation.set(0.54 - reloadDip * 0.35, 0, 0);
    }

    const damp = Math.min(1, dt * 13);
    this.smoothBodyY = THREE.MathUtils.lerp(this.smoothBodyY, targetBodyY, damp);
    this.smoothBodyRotX = THREE.MathUtils.lerp(this.smoothBodyRotX, targetBodyRotX, damp);
    this.bodyPivot.position.y = this.smoothBodyY;
    this.bodyPivot.rotation.x = this.smoothBodyRotX;
    this.torso.rotation.x = THREE.MathUtils.lerp(this.torso.rotation.x, targetTorsoRotX, damp);
  }
}
