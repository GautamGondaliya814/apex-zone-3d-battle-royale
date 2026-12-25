import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CharacterPreset, Stance, WeaponAttachments, WeaponId } from './types';
import { createWeaponMesh, WeaponVisual } from './weaponMesh';
import { WeaponSkinId } from './progression';
import {
  BaseAnimState,
  RpmAssetLibrary,
  UpperAnimState,
  getRpmAssets,
  onRpmAssetsReady,
} from './animationLibrary';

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
  forwardRatio?: number;
  landingImpact?: number;
  unarmed?: boolean;
  verticalVel?: number;
  isHealing?: boolean;
  vaultTimer?: number;
}

interface RpmBones {
  hips?: THREE.Object3D;
  spine?: THREE.Object3D;
  spine1?: THREE.Object3D;
  spine2?: THREE.Object3D;
  neck?: THREE.Object3D;
  head?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  leftForeArm?: THREE.Object3D;
  leftHand?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  rightForeArm?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  leftUpLeg?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  leftFoot?: THREE.Object3D;
  rightUpLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  rightFoot?: THREE.Object3D;
}

type RpmClipKey =
  | 'idle'
  | 'walk'
  | 'walkBack'
  | 'strafeLeft'
  | 'strafeRight'
  | 'run'
  | 'runBack'
  | 'jogStrafeLeft'
  | 'jogStrafeRight'
  | 'sprint'
  | 'jump'
  | 'fall'
  | 'crouchWalk'
  | 'crouchBack'
  | 'crouchStrafeLeft'
  | 'crouchStrafeRight';

// Scratch objects (zero GC overhead across all 20 simultaneous characters)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _vE = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vElbow = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vTmp = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _qC = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

function rotateBoneWorldAxis(bone: THREE.Object3D, axisWorld: THREE.Vector3, angle: number): void {
  if (Math.abs(angle) < 0.0005) return;
  _qA.setFromAxisAngle(axisWorld, angle);
  bone.getWorldQuaternion(_qC);
  _qC.premultiply(_qA);
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_qParentInv).invert();
    bone.quaternion.copy(_qParentInv.multiply(_qC));
  } else {
    bone.quaternion.copy(_qC);
  }
  bone.updateMatrixWorld(true);
}

function aimBoneSegmentWorld(
  bone: THREE.Object3D,
  childBone: THREE.Object3D,
  targetDirWorld: THREE.Vector3,
  weight = 1.0
): void {
  if (weight <= 0.001) return;
  bone.getWorldPosition(_vA);
  childBone.getWorldPosition(_vB);
  const currentDir = _vC.subVectors(_vB, _vA);
  if (currentDir.lengthSq() < 1e-6) return;
  currentDir.normalize();
  const tgt = _vD.copy(targetDirWorld).normalize();
  _qA.setFromUnitVectors(currentDir, tgt);
  if (weight < 0.999) {
    _qB.identity();
    _qA.slerp(_qB, 1 - weight);
  }
  bone.getWorldQuaternion(_qC);
  _qC.premultiply(_qA);
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_qParentInv).invert();
    bone.quaternion.copy(_qParentInv.multiply(_qC));
  } else {
    bone.quaternion.copy(_qC);
  }
  bone.updateMatrixWorld(true);
}

// Analytical 2-bone arm IK solver so BOTH 5-finger hands grip the weapon cleanly!
function solveTwoBoneArmIK(
  upperBone: THREE.Object3D,
  foreBone: THREE.Object3D,
  handBone: THREE.Object3D,
  targetWorldPos: THREE.Vector3,
  poleWorldPos: THREE.Vector3,
  weight = 1.0
): void {
  if (weight <= 0.01) return;
  upperBone.getWorldPosition(_vA);
  foreBone.getWorldPosition(_vB);
  handBone.getWorldPosition(_vC);
  const len1 = _vA.distanceTo(_vB);
  const len2 = _vB.distanceTo(_vC);
  if (len1 < 0.01 || len2 < 0.01) return;

  const toTarget = _vD.subVectors(targetWorldPos, _vA);
  const maxReach = (len1 + len2) * 0.985;
  const minReach = Math.abs(len1 - len2) + 0.02;
  const dist = THREE.MathUtils.clamp(toTarget.length(), minReach, maxReach);
  _vDir.copy(toTarget).normalize();

  const cosAngle = THREE.MathUtils.clamp((len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist), -1, 1);
  const alongDist = len1 * cosAngle;
  const perpDist = Math.sqrt(Math.max(0, len1 * len1 - alongDist * alongDist));

  // Separate scratch vectors so desiredElbow NEVER overwrites bendDir!
  _vPole.subVectors(poleWorldPos, _vA);
  const proj = _vPole.dot(_vDir);
  _vBend.copy(_vPole).addScaledVector(_vDir, -proj);
  if (_vBend.lengthSq() < 1e-5) _vBend.set(0, -1, 0);
  else _vBend.normalize();

  _vElbow.copy(_vA).addScaledVector(_vDir, alongDist).addScaledVector(_vBend, perpDist);
  const upperDir = _vTmp.subVectors(_vElbow, _vA).normalize();
  const shoulderOriginSaved = _vE.copy(_vA);
  aimBoneSegmentWorld(upperBone, foreBone, upperDir, weight);
  foreBone.getWorldPosition(_vB);
  const foreDir = _vTmp.subVectors(targetWorldPos, _vB).normalize();
  aimBoneSegmentWorld(foreBone, handBone, foreDir, weight);
  void shoulderOriginSaved;
}

export class CharacterRig {
  public root: THREE.Group;
  public bodyPivot: THREE.Group;
  public modelGroup: THREE.Group;
  public weaponAnchor: THREE.Group;
  public parachute: THREE.Group;

  public vestMesh: THREE.Object3D = new THREE.Object3D();
  public helmetMesh: THREE.Object3D = new THREE.Object3D();

  public currentWeaponId: WeaponId = 'm416';
  public weaponVisual: WeaponVisual;

  private preset: CharacterPreset;
  private isFemale: boolean;
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<RpmClipKey, THREE.AnimationAction>> = {};
  private currentClip: RpmClipKey = 'idle';
  private bones: RpmBones = {};
  private modelReady = false;

  // One-shot upper-body action state
  private upperAction: UpperAnimState = 'none';
  private upperActionTimer = 0;
  private upperActionDuration = 0.35;

  private flashTimer = 0;
  private smoothBodyY = 0;
  private smoothBodyRotX = 0;
  private smoothPitch = 0;
  private smoothLand = 0;
  private deathTimer = 0;
  private deathFallDir = 1;
  private hasVest = false;
  private hasHelmet = false;

  // Casual backpack + sunglasses + sleek vest overlay synced cleanly to skeleton bones
  private backpackGroup: THREE.Group | null = null;
  private glassesGroup: THREE.Group | null = null;
  private vestBadge: THREE.Group | null = null;
  private helmetGroup: THREE.Group | null = null;
  private breathTime = Math.random() * 6.28;

  constructor(preset: CharacterPreset) {
    this.preset = preset;
    this.isFemale = preset.modelType === 'casual_female';

    this.root = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.modelGroup = new THREE.Group();
    this.bodyPivot.add(this.modelGroup);
    this.root.add(this.bodyPivot);

    // Soft ground-conforming contact shadow decal so characters stay grounded even on Low/Medium shadows!
    const csCanvas = document.createElement('canvas');
    csCanvas.width = 64;
    csCanvas.height = 64;
    const csCtx = csCanvas.getContext('2d');
    if (csCtx) {
      const grad = csCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
      grad.addColorStop(0, 'rgba(0,0,0,0.62)');
      grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
      grad.addColorStop(1, 'rgba(0,0,0,0.0)');
      csCtx.fillStyle = grad;
      csCtx.fillRect(0, 0, 64, 64);
    }
    const csTex = new THREE.CanvasTexture(csCanvas);
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      new THREE.MeshBasicMaterial({ map: csTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.03;
    this.root.add(contactShadow);

    this.weaponAnchor = new THREE.Group();
    this.weaponAnchor.visible = false;
    this.root.add(this.weaponAnchor);
    this.weaponVisual = createWeaponMesh(this.currentWeaponId);
    this.weaponAnchor.add(this.weaponVisual.group);

    this.parachute = this.buildParachute(preset.accentColor);
    this.root.add(this.parachute);

    const existing = getRpmAssets();
    if (existing) {
      this.mountModel(existing);
    } else {
      onRpmAssetsReady((lib) => {
        if (!this.modelReady) this.mountModel(lib);
      });
    }
  }

  private buildParachute(accentColor: number): THREE.Group {
    const g = new THREE.Group();
    g.visible = false;
    const canopyMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.68, side: THREE.DoubleSide });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.68, side: THREE.DoubleSide });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.48, 2.45), canopyMat);
    canopy.position.set(0, 4.65, 0);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 2.48), stripeMat);
    stripe.position.set(0, 4.65, 0);
    const lineMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0 });
    for (const sx of [-2.4, -1.0, 1.0, 2.4]) {
      for (const sz of [-0.95, 0.95]) {
        const lg = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(sx > 0 ? 0.2 : -0.2, 1.4, sz > 0 ? 0.12 : -0.12),
          new THREE.Vector3(sx, 4.4, sz),
        ]);
        g.add(new THREE.Line(lg, lineMat));
      }
    }
    g.add(canopy, stripe);
    return g;
  }

  private buildAccessories(): void {
    // Ready Player Me bone local +Z faces FORWARD (same side as eyes/chest); -Z faces the BACK!
    // Compact, snug casual backpack synced to Spine2 (mounted low on -Z back side, zero protruding horns)
    const pg = new THREE.Group();
    const packMat = new THREE.MeshStandardMaterial({ color: this.preset.accentColor, roughness: 0.72, metalness: 0.04 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.62, metalness: 0.08 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.27, 0.085), packMat);
    body.position.set(0, -0.075, -0.145);
    const topFlap = new THREE.Mesh(new THREE.BoxGeometry(0.215, 0.055, 0.092), trimMat);
    topFlap.position.set(0, 0.045, -0.145);
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.105, 0.028), trimMat);
    pocket.position.set(0, -0.135, -0.194);
    for (const s of [-1, 1]) {
      // Flat straps hugging the back/shoulders without sticking up past the collarbone
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.022, 0.18), trimMat);
      strap.position.set(s * 0.072, 0.068, -0.06);
      pg.add(strap);
    }
    // Side utility pouches on backpack
    for (const s of [-1, 1]) {
      const sidePouch = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.13, 0.068), trimMat);
      sidePouch.position.set(s * 0.118, -0.11, -0.145);
      pg.add(sidePouch);
    }
    pg.add(body, topFlap, pocket);
    pg.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.backpackGroup = pg;
    this.root.add(pg);

    // Optional stylish glasses synced to Head (mounted cleanly in front of eyes on +Z face side)
    if (this.preset.accessory === 'sunglasses' || this.preset.id === 'max') {
      const gg = new THREE.Group();
      const rimMat = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.28, metalness: 0.4 });
      const lensMat = new THREE.MeshStandardMaterial({
        color: this.preset.accessory === 'sunglasses' ? 0x0f172a : 0xdbeafe,
        roughness: 0.1,
        metalness: this.preset.accessory === 'sunglasses' ? 0.85 : 0.12,
        transparent: true,
        opacity: this.preset.accessory === 'sunglasses' ? 0.88 : 0.16,
      });
      const eyeY = this.isFemale ? 0.07 : 0.074;
      const eyeZ = this.isFemale ? 0.122 : 0.132;
      for (const s of [-1, 1]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0215, 0.0032, 6, 18), rimMat);
        rim.position.set(s * 0.032, eyeY, eyeZ);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.02, 16), lensMat);
        lens.position.set(s * 0.032, eyeY, eyeZ + 0.0005);
        const temple = new THREE.Mesh(new THREE.BoxGeometry(0.0035, 0.004, 0.11), rimMat);
        temple.position.set(s * 0.056, eyeY + 0.002, eyeZ - 0.054);
        gg.add(rim, lens, temple);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.004, 0.004), rimMat);
      bridge.position.set(0, eyeY + 0.004, eyeZ + 0.0005);
      gg.add(bridge);
      this.glassesGroup = gg;
      this.root.add(gg);
    }

    // Slim, contoured tactical carrier overlay when player equips armor (seated cleanly outside torso, zero clipping)
    const vg = new THREE.Group();
    const vestMat = new THREE.MeshStandardMaterial({ color: 0x2a313a, roughness: 0.78, metalness: 0.1 });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0x181d24, roughness: 0.65, metalness: 0.18 });
    const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.024), vestMat);
    frontPlate.position.set(0, -0.055, 0.128);
    const frontInsert = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.115, 0.014), plateMat);
    frontInsert.position.set(0, -0.035, 0.144);
    const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.022), vestMat);
    backPlate.position.set(0, -0.055, -0.118);
    vg.add(frontPlate, frontInsert, backPlate);
    for (const s of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.016, 0.22), vestMat);
      sh.position.set(s * 0.088, 0.068, 0.004);
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.095, 0.22), plateMat);
      side.position.set(s * 0.132, -0.09, 0.005);
      vg.add(sh, side);
    }
    // 3 front tactical rifle magazine pouches on plate carrier
    for (let mi = -1; mi <= 1; mi++) {
      const magPouch = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.095, 0.032), plateMat);
      magPouch.position.set(mi * 0.068, -0.115, 0.152);
      vg.add(magPouch);
    }
    vg.visible = false;
    this.vestBadge = vg;
    this.root.add(vg);
    this.vestMesh = vg;

    // Realistic ballistic tactical helmet (dome + nape flange + front NVG bracket + ARC rails) synced to Head bone!
    const hg = new THREE.Group();
    const helmMat = new THREE.MeshStandardMaterial({ color: 0x2f362d, roughness: 0.56, metalness: 0.18 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.45, metalness: 0.35 });
    const hY = this.isFemale ? 0.125 : 0.135;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.118, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), helmMat);
    dome.position.set(0, hY - 0.012, -0.008);
    dome.scale.set(0.96, 0.96, 1.08);
    const rimBand = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.01, 6, 18), railMat);
    rimBand.rotation.x = Math.PI / 2;
    rimBand.position.set(0, hY - 0.025, -0.008);
    const nvgMount = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, 0.024), railMat);
    nvgMount.position.set(0, hY + 0.02, 0.118);
    hg.add(dome, rimBand, nvgMount);
    for (const s of [-1, 1]) {
      const arcRail = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.022, 0.11), railMat);
      arcRail.position.set(s * 0.114, hY - 0.01, 0.0);
      hg.add(arcRail);
    }
    hg.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    hg.visible = false;
    this.helmetGroup = hg;
    this.root.add(hg);
    this.helmetMesh = hg;
  }

  private mountModel(lib: RpmAssetLibrary): void {
    const src = this.isFemale ? lib.femaleModel : lib.maleModel;
    const cloned = SkeletonUtils.clone(src) as THREE.Group;

    // Ready Player Me models face +Z -> rotate 180° around Y to match our -Z forward convention!
    cloned.rotation.y = Math.PI;
    cloned.scale.setScalar(this.isFemale ? 1.02 : 1.0);

    // Preserve natural human skin, wet glossy eyes, hair & distinct per-character clothing tint!
    const outfitTint = new THREE.Color(this.preset.topColor).lerp(new THREE.Color(0xffffff), 0.72);
    cloned.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = o as THREE.SkinnedMesh;
        sm.castShadow = true;
        sm.receiveShadow = true;
        sm.frustumCulled = false;
        const lowerMesh = (sm.name || '').toLowerCase();
        const cloneMat = (mat: THREE.Material) => {
          if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return mat;
          const m = (mat as THREE.MeshStandardMaterial).clone();
          const tag = `${lowerMesh} ${(m.name || '').toLowerCase()}`;
          if (tag.includes('eye') || tag.includes('cornea')) {
            m.roughness = 0.06;
            m.metalness = 0.05;
            m.envMapIntensity = 1.85;
          } else if (tag.includes('head') || tag.includes('skin') || tag.includes('body') || tag.includes('hand') || tag.includes('teeth')) {
            // Never tint human skin or teeth with outfit colors!
            m.roughness = 0.48;
            m.metalness = 0.0;
            m.envMapIntensity = 0.72;
          } else if (tag.includes('hair') || tag.includes('beard')) {
            m.roughness = 0.76;
            m.metalness = 0.06;
            m.envMapIntensity = 0.85;
          } else if (tag.includes('footwear') || tag.includes('shoe') || tag.includes('boot')) {
            m.roughness = 0.54;
            m.metalness = 0.14;
            m.envMapIntensity = 1.05;
          } else {
            m.color.multiply(outfitTint);
            // Prevent black shirts/pants from crushing into flat featureless silhouettes in daylight
            if (m.color.r + m.color.g + m.color.b < 0.28) {
              m.color.lerp(new THREE.Color(0x4a5568), 0.35);
            }
            m.roughness = 0.78;
            m.metalness = 0.04;
            m.envMapIntensity = 1.15;
          }
          return m;
        };
        sm.material = Array.isArray(sm.material) ? sm.material.map(cloneMat) : cloneMat(sm.material);
      }
    });

    this.modelGroup.add(cloned);
    this.modelGroup.updateMatrixWorld(true);

    // Map native RPM skeleton bones
    this.bones = {};
    cloned.traverse((o) => {
      switch (o.name) {
        case 'Hips': this.bones.hips = o; break;
        case 'Spine': this.bones.spine = o; break;
        case 'Spine1': this.bones.spine1 = o; break;
        case 'Spine2': this.bones.spine2 = o; break;
        case 'Neck': this.bones.neck = o; break;
        case 'Head': this.bones.head = o; break;
        case 'LeftArm': this.bones.leftArm = o; break;
        case 'LeftForeArm': this.bones.leftForeArm = o; break;
        case 'LeftHand': this.bones.leftHand = o; break;
        case 'RightArm': this.bones.rightArm = o; break;
        case 'RightForeArm': this.bones.rightForeArm = o; break;
        case 'RightHand': this.bones.rightHand = o; break;
        case 'LeftUpLeg': this.bones.leftUpLeg = o; break;
        case 'LeftLeg': this.bones.leftLeg = o; break;
        case 'LeftFoot': this.bones.leftFoot = o; break;
        case 'RightUpLeg': this.bones.rightUpLeg = o; break;
        case 'RightLeg': this.bones.rightLeg = o; break;
        case 'RightFoot': this.bones.rightFoot = o; break;
      }
    });

    this.buildAccessories();

    // Attach all 16 real motion-captured Ready Player Me directional AnimationMixer clips!
    this.mixer = new THREE.AnimationMixer(cloned);
    this.actions.idle = this.mixer.clipAction(lib.clips.idle);
    this.actions.walk = this.mixer.clipAction(lib.clips.walk);
    this.actions.walkBack = this.mixer.clipAction(lib.clips.walkBack);
    this.actions.strafeLeft = this.mixer.clipAction(lib.clips.strafeLeft);
    this.actions.strafeRight = this.mixer.clipAction(lib.clips.strafeRight);
    this.actions.run = this.mixer.clipAction(lib.clips.run);
    this.actions.runBack = this.mixer.clipAction(lib.clips.runBack);
    this.actions.jogStrafeLeft = this.mixer.clipAction(lib.clips.jogStrafeLeft);
    this.actions.jogStrafeRight = this.mixer.clipAction(lib.clips.jogStrafeRight);
    this.actions.sprint = this.mixer.clipAction(lib.clips.sprint);
    this.actions.jump = this.mixer.clipAction(lib.clips.jump);
    this.actions.fall = this.mixer.clipAction(lib.clips.fall);
    this.actions.crouchWalk = this.mixer.clipAction(lib.clips.crouchWalk);
    this.actions.crouchBack = this.mixer.clipAction(lib.clips.crouchBack);
    this.actions.crouchStrafeLeft = this.mixer.clipAction(lib.clips.crouchStrafeLeft);
    this.actions.crouchStrafeRight = this.mixer.clipAction(lib.clips.crouchStrafeRight);

    if (this.actions.jump) {
      this.actions.jump.loop = THREE.LoopOnce;
      this.actions.jump.clampWhenFinished = true;
    }

    this.actions.idle?.play();
    this.currentClip = 'idle';
    this.modelReady = true;
  }

  public setWeapon(id: WeaponId): void {
    if (id === this.currentWeaponId) return;
    this.currentWeaponId = id;
    this.weaponAnchor.remove(this.weaponVisual.group);
    this.weaponVisual = createWeaponMesh(id);
    this.weaponAnchor.add(this.weaponVisual.group);
  }

  public setWeaponAttachments(att: WeaponAttachments): void {
    this.weaponVisual.setAttachments(att);
  }

  public setWeaponSkin(skinId: WeaponSkinId): void {
    this.weaponVisual.setSkin(skinId);
  }

  public setArmorVisibility(hasVest: boolean, hasHelmet: boolean): void {
    this.hasVest = hasVest;
    this.hasHelmet = hasHelmet;
  }

  public triggerMuzzleFlash(): void {
    if (this.currentWeaponId === 'knife' || this.currentWeaponId === 'grenade' || this.currentWeaponId === 'smoke') return;
    this.flashTimer = 0.055;
    this.weaponVisual.muzzleFlash.visible = true;
    this.weaponVisual.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    const base = this.weaponVisual.isSuppressed ? 0.35 : 1.0;
    this.weaponVisual.muzzleFlash.scale.setScalar(base * (0.88 + Math.random() * 0.45));
  }

  public playAction(action: Exclude<UpperAnimState, 'none'>): void {
    this.upperAction = action;
    this.upperActionDuration =
      action === 'shoot'
        ? 0.14
        : action === 'hit_reaction'
        ? 0.25
        : action === 'switch'
        ? 0.36
        : action === 'pickup'
        ? 0.48
        : action === 'grenade_throw'
        ? 0.55
        : 0.4;
    this.upperActionTimer = this.upperActionDuration;
  }

  public playBaseAction(_action: BaseAnimState): void {
    // Handled automatically by live state machine transitions
  }

  public getMuzzleWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.weaponVisual.muzzlePoint.getWorldPosition(target);
  }

  private switchClip(next: RpmClipKey, fade = 0.18, timeScale = 1.0): void {
    const nextAction = this.actions[next];
    if (!nextAction) return;
    nextAction.timeScale = timeScale;
    if (next === this.currentClip) return;
    const prev = this.actions[this.currentClip];
    nextAction.reset();
    nextAction.setEffectiveWeight(1);
    nextAction.play();
    if (prev && prev !== nextAction) prev.crossFadeTo(nextAction, fade, true);
    this.currentClip = next;
  }

  private syncAccessories(): void {
    if (this.bones.spine2 && (this.backpackGroup || this.vestBadge)) {
      this.bones.spine2.getWorldPosition(_vA);
      this.bones.spine2.getWorldQuaternion(_qA);
      this.root.worldToLocal(_vA);
      this.root.getWorldQuaternion(_qB).invert();
      _qC.copy(_qB).multiply(_qA);
      if (this.backpackGroup) {
        this.backpackGroup.position.copy(_vA);
        this.backpackGroup.quaternion.copy(_qC);
        this.backpackGroup.visible = !this.parachute.visible;
      }
      if (this.vestBadge) {
        this.vestBadge.position.copy(_vA);
        this.vestBadge.quaternion.copy(_qC);
        this.vestBadge.visible = this.hasVest && !this.parachute.visible;
      }
    }
    if (this.bones.head && (this.glassesGroup || this.helmetGroup)) {
      this.bones.head.getWorldPosition(_vA);
      this.bones.head.getWorldQuaternion(_qA);
      this.root.worldToLocal(_vA);
      this.root.getWorldQuaternion(_qB).invert();
      _qC.copy(_qB).multiply(_qA);
      if (this.glassesGroup) {
        this.glassesGroup.position.copy(_vA);
        this.glassesGroup.quaternion.copy(_qC);
        this.glassesGroup.visible = true;
      }
      if (this.helmetGroup) {
        this.helmetGroup.position.copy(_vA);
        this.helmetGroup.quaternion.copy(_qC);
        this.helmetGroup.visible = this.hasHelmet && !this.parachute.visible;
      }
    }
  }

  public update(dt: number, state: AnimState): void {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.weaponVisual.muzzleFlash.visible = false;
    }
    if (this.upperActionTimer > 0) {
      this.upperActionTimer = Math.max(0, this.upperActionTimer - dt);
      if (this.upperActionTimer <= 0) this.upperAction = 'none';
    }

    if (!this.modelReady || !this.mixer) return;

    this.breathTime += dt;
    this.smoothPitch = THREE.MathUtils.lerp(this.smoothPitch, THREE.MathUtils.clamp(state.aimPitch, -0.78, 0.78), Math.min(1, dt * 14));
    this.smoothLand = THREE.MathUtils.lerp(this.smoothLand, state.landingImpact ?? 0, Math.min(1, dt * 14));
    // Subtle natural chest breathing overlay on Spine2 during calm stances
    if (this.bones.spine2 && !state.dead) {
      const breathAmp = state.moveSpeed > 2 ? 0.018 : 0.011;
      const bScale = 1 + Math.sin(this.breathTime * (state.moveSpeed > 2 ? 3.4 : 1.9)) * breathAmp;
      this.bones.spine2.scale.set(bScale, 1, bScale);
    }

    // ---- 1. DEATH COLLAPSE ----
    if (state.dead) {
      if (this.deathTimer === 0) this.deathFallDir = Math.random() > 0.5 ? 1 : -1;
      this.deathTimer += dt;
      const t = Math.min(1, this.deathTimer * 2.2);
      const ease = 1 - Math.pow(1 - t, 3);
      this.parachute.visible = false;
      this.weaponAnchor.visible = false;
      this.bodyPivot.rotation.x = THREE.MathUtils.lerp(0, -Math.PI * 0.48 * this.deathFallDir, ease);
      this.bodyPivot.rotation.z = THREE.MathUtils.lerp(0, 0.2 * this.deathFallDir, ease);
      this.bodyPivot.position.y = THREE.MathUtils.lerp(0, 0.2, ease);
      this.syncAccessories();
      return;
    } else if (this.deathTimer > 0) {
      this.deathTimer = 0;
      this.bodyPivot.rotation.set(0, 0, 0);
      this.bodyPivot.position.set(0, 0, 0);
    }

    this.parachute.visible = state.hasParachute;
    const spd = state.moveSpeed;
    const isMoving = spd > 0.25 && state.isGrounded && !state.inVehicle && !state.isDropping;

    // ---- 2. SELECT REAL 360° MOTION-CAPTURED RPM LOCOMOTION CLIP ----
    const fwdRatio = state.forwardRatio ?? 1;
    const strRatio = state.strafeRatio ?? 0;
    const absStr = Math.abs(strRatio);
    const absFwd = Math.abs(fwdRatio);

    if (state.inVehicle) {
      this.switchClip('idle', 0.2, 1.0);
    } else if (state.isDropping) {
      this.switchClip('fall', 0.22, state.hasParachute ? 0.65 : 1.0);
    } else if (!state.isGrounded && (state.vaultTimer ?? 0) <= 0) {
      this.switchClip((state.verticalVel ?? 0) > 0.5 ? 'jump' : 'fall', 0.14, 1.0);
    } else if (state.stance === 'crouch' && isMoving) {
      const rate = THREE.MathUtils.clamp(spd / 3.4, 0.65, 1.45);
      if (absStr > absFwd + 0.18) {
        this.switchClip(strRatio > 0 ? 'crouchStrafeRight' : 'crouchStrafeLeft', 0.16, rate);
      } else if (fwdRatio < -0.25) {
        this.switchClip('crouchBack', 0.16, rate);
      } else {
        this.switchClip('crouchWalk', 0.18, rate);
      }
    } else if (isMoving && state.stance === 'stand') {
      if (state.isSprinting && fwdRatio >= -0.1) {
        this.switchClip('sprint', 0.16, THREE.MathUtils.clamp(spd / 8.8, 0.78, 1.3));
      } else if (spd > 4.6) {
        const rate = THREE.MathUtils.clamp(spd / 6.0, 0.72, 1.35);
        if (absStr > absFwd + 0.22) {
          this.switchClip(strRatio > 0 ? 'jogStrafeRight' : 'jogStrafeLeft', 0.16, rate);
        } else if (fwdRatio < -0.25) {
          this.switchClip('runBack', 0.16, rate);
        } else {
          this.switchClip('run', 0.18, rate);
        }
      } else {
        const rate = THREE.MathUtils.clamp(spd / 2.2, 0.65, 1.5);
        if (absStr > absFwd + 0.22) {
          this.switchClip(strRatio > 0 ? 'strafeRight' : 'strafeLeft', 0.16, rate);
        } else if (fwdRatio < -0.25) {
          this.switchClip('walkBack', 0.16, rate);
        } else {
          this.switchClip('walk', 0.2, rate);
        }
      }
    } else {
      this.switchClip('idle', 0.22, 1.0);
    }

    this.mixer.update(dt);

    // ---- 3. POSTURE TRANSITIONS (CROUCH / PRONE / VEHICLE / SKYDIVE / LANDING) ----
    let targetBodyY = 0;
    let targetBodyRotX = 0;

    if (state.inVehicle) {
      targetBodyY = -0.34;
      this.weaponAnchor.visible = false;
    } else if (state.isDropping) {
      targetBodyY = state.hasParachute ? -0.1 : 0.45;
      targetBodyRotX = state.hasParachute ? 0.08 : 1.05;
      this.weaponAnchor.visible = false;
    } else if (state.stance === 'prone') {
      targetBodyY = 0.16;
      targetBodyRotX = -Math.PI * 0.46;
      this.weaponAnchor.visible = !state.unarmed;
    } else if (state.stance === 'crouch' && !isMoving) {
      targetBodyY = -0.28 - this.smoothLand * 0.12;
      this.weaponAnchor.visible = !state.unarmed;
    } else {
      targetBodyY = -this.smoothLand * 0.18;
      this.weaponAnchor.visible = !state.unarmed;
    }

    const damp = Math.min(1, dt * 11);
    this.smoothBodyY = THREE.MathUtils.lerp(this.smoothBodyY, targetBodyY, damp);
    this.smoothBodyRotX = THREE.MathUtils.lerp(this.smoothBodyRotX, targetBodyRotX, damp);
    this.bodyPivot.position.y = this.smoothBodyY;
    this.bodyPivot.rotation.x = this.smoothBodyRotX;
    this.root.updateMatrixWorld(true);

    const rootQuat = this.root.getWorldQuaternion(_qA).clone();
    const fwdWorld = new THREE.Vector3(0, 0, -1).applyQuaternion(rootQuat);
    const rightWorld = new THREE.Vector3(1, 0, 0).applyQuaternion(rootQuat);
    const upWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(rootQuat);

    if (state.inVehicle) {
      if (this.bones.leftUpLeg && this.bones.leftLeg) {
        rotateBoneWorldAxis(this.bones.leftUpLeg, rightWorld, 1.35);
        rotateBoneWorldAxis(this.bones.leftLeg, rightWorld, -1.25);
      }
      if (this.bones.rightUpLeg && this.bones.rightLeg) {
        rotateBoneWorldAxis(this.bones.rightUpLeg, rightWorld, 1.35);
        rotateBoneWorldAxis(this.bones.rightLeg, rightWorld, -1.25);
      }
      this.syncAccessories();
      return;
    }

    if (state.isDropping && state.hasParachute) {
      if (this.bones.leftArm && this.bones.leftForeArm) {
        aimBoneSegmentWorld(this.bones.leftArm, this.bones.leftForeArm, upWorld.clone().addScaledVector(rightWorld, -0.3), 0.92);
      }
      if (this.bones.rightArm && this.bones.rightForeArm) {
        aimBoneSegmentWorld(this.bones.rightArm, this.bones.rightForeArm, upWorld.clone().addScaledVector(rightWorld, 0.3), 0.92);
      }
      this.syncAccessories();
      return;
    }

    // Idle crouch knee bend
    if (state.stance === 'crouch' && !isMoving) {
      if (this.bones.leftUpLeg && this.bones.leftLeg) {
        rotateBoneWorldAxis(this.bones.leftUpLeg, rightWorld, 0.55);
        rotateBoneWorldAxis(this.bones.leftLeg, rightWorld, -0.85);
      }
      if (this.bones.rightUpLeg && this.bones.rightLeg) {
        rotateBoneWorldAxis(this.bones.rightUpLeg, rightWorld, 0.45);
        rotateBoneWorldAxis(this.bones.rightLeg, rightWorld, -0.8);
      }
    }

    // ---- 4. HEAD TRACKING, HIT REACTION & UPPER-BODY ACTION LAYERS ----
    const actionProg = this.upperActionTimer > 0 ? 1 - this.upperActionTimer / this.upperActionDuration : 0;
    const hitArc = this.upperAction === 'hit_reaction' ? Math.sin(actionProg * Math.PI) : 0;
    const pickupArc = this.upperAction === 'pickup' ? Math.sin(actionProg * Math.PI) : 0;
    const recoilPitch = state.recoilKick * 0.12;

    if (this.bones.spine1) rotateBoneWorldAxis(this.bones.spine1, rightWorld, this.smoothPitch * 0.22 + recoilPitch * 0.4 + hitArc * 0.28 - pickupArc * 0.42);
    if (this.bones.spine2) rotateBoneWorldAxis(this.bones.spine2, rightWorld, this.smoothPitch * 0.26 + recoilPitch * 0.45);
    if (this.bones.head) rotateBoneWorldAxis(this.bones.head, rightWorld, this.smoothPitch * 0.42);
    if (this.bones.neck) rotateBoneWorldAxis(this.bones.neck, upWorld, THREE.MathUtils.clamp((state.turnRate ?? 0) * 0.14, -0.32, 0.32));

    // ---- 5. TWO-HANDED WEAPON GRIP IK (ONLY WHEN ARMED!) ----
    if (!state.unarmed) {
      const shoulderOrigin = new THREE.Vector3();
      if (this.bones.spine2) this.bones.spine2.getWorldPosition(shoulderOrigin);
      else shoulderOrigin.copy(this.root.position).add(new THREE.Vector3(0, 1.38, 0));

      const reloadDip = state.reloadProgress > 0 ? Math.sin(state.reloadProgress * Math.PI) : 0;
      const healBob = state.isHealing ? Math.sin(performance.now() * 0.008) * 0.04 : 0;
      const recoilBack = state.recoilKick * 0.07;

      // Animate real articulated weapon parts (magazine drop on reload, bolt/slide/pump blowback on shot!)
      this.weaponVisual.updateAnimation(state.recoilKick, state.reloadProgress);

      const isMelee = this.currentWeaponId === 'knife';
      const swingArc = isMelee && this.upperAction === 'shoot' ? Math.sin(actionProg * Math.PI) : 0;

      const rightPocket = shoulderOrigin
        .clone()
        .addScaledVector(rightWorld, state.isAiming ? 0.12 : 0.15 + swingArc * -0.18)
        .addScaledVector(upWorld, (state.isAiming ? 0.08 : -0.02) - reloadDip * 0.09 + healBob)
        .addScaledVector(fwdWorld, (state.isAiming ? 0.42 : 0.44) - recoilBack + swingArc * 0.2);

      this.weaponAnchor.position.copy(this.root.worldToLocal(rightPocket.clone()));
      _euler.set(
        this.smoothPitch + recoilPitch - reloadDip * 0.42 - swingArc * 0.65,
        state.isAiming ? -0.015 : -0.045 + swingArc * 0.9,
        reloadDip * 0.3
      );
      this.weaponAnchor.quaternion.setFromEuler(_euler);
      this.weaponAnchor.updateMatrixWorld(true);

      const gripWorld = this.weaponVisual.gripOffset.clone();
      const foregripWorld = this.weaponVisual.foregripOffset.clone();
      this.weaponAnchor.localToWorld(gripWorld);
      this.weaponAnchor.localToWorld(foregripWorld);

      if (reloadDip > 0.02) {
        const pouch = shoulderOrigin.clone().addScaledVector(rightWorld, -0.06).addScaledVector(upWorld, -0.14).addScaledVector(fwdWorld, 0.22);
        foregripWorld.lerp(pouch, reloadDip);
      }

      if (this.upperAction === 'grenade_throw') {
        const arc = Math.sin(actionProg * Math.PI);
        gripWorld.addScaledVector(upWorld, arc * 0.44).addScaledVector(fwdWorld, (actionProg - 0.35) * 0.42);
      }

      // Natural outward-and-downward elbow pole hints so arms hang anatomically below shoulders
      const rightPole = shoulderOrigin.clone().addScaledVector(rightWorld, 0.42).addScaledVector(upWorld, -0.58).addScaledVector(fwdWorld, 0.08);
      const leftPole = shoulderOrigin.clone().addScaledVector(rightWorld, -0.34).addScaledVector(upWorld, -0.6).addScaledVector(fwdWorld, 0.16);

      if (this.bones.rightArm && this.bones.rightForeArm && this.bones.rightHand) {
        solveTwoBoneArmIK(this.bones.rightArm, this.bones.rightForeArm, this.bones.rightHand, gripWorld, rightPole, 0.96);
      }
      if (this.bones.leftArm && this.bones.leftForeArm && this.bones.leftHand) {
        const isOneHand =
          this.currentWeaponId === 'p92' ||
          this.currentWeaponId === 'revolver' ||
          this.currentWeaponId === 'knife' ||
          this.currentWeaponId === 'grenade' ||
          this.currentWeaponId === 'smoke';
        solveTwoBoneArmIK(this.bones.leftArm, this.bones.leftForeArm, this.bones.leftHand, foregripWorld, leftPole, isOneHand && reloadDip < 0.05 ? 0.52 : 0.95);
      }
    }

    this.syncAccessories();
  }

  public dispose(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.modelGroup);
    }
  }
}
