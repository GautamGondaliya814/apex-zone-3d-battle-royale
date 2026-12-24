import { SCOPE_CONFIG, WEAPONS } from './constants';
import {
  AccessoryType,
  GripType,
  MagType,
  MuzzleType,
  ScopeType,
  StockType,
  WeaponAttachments,
  WeaponId,
} from './types';

export type AttachmentRarity = 'common' | 'rare' | 'epic';

export interface AttachmentMeta {
  id: string;
  slot: 'scope' | 'muzzle' | 'grip' | 'mag' | 'stock' | 'accessory';
  label: string;
  rarity: AttachmentRarity;
  effectSummary: string;
  recoilVMult?: number;
  recoilHMult?: number;
  hipSpreadMult?: number;
  adsSpreadMult?: number;
  reloadMult?: number;
  magMult?: number;
  suppressed?: boolean;
  flashHidden?: boolean;
}

export const ATTACHMENT_CATALOG: Record<string, AttachmentMeta> = {
  // Scopes
  iron:   { id: 'iron',   slot: 'scope', label: 'Iron Sights',  rarity: 'common', effectSummary: 'Default sights' },
  reddot: { id: 'reddot', slot: 'scope', label: 'Red Dot',      rarity: 'common', effectSummary: '1.2x • -28% ADS spread', adsSpreadMult: 0.72 },
  holo:   { id: 'holo',   slot: 'scope', label: 'Holo Sight',   rarity: 'common', effectSummary: '1.3x • -30% ADS spread', adsSpreadMult: 0.7 },
  '2x':   { id: '2x',     slot: 'scope', label: '2x Scope',     rarity: 'common', effectSummary: '2x Zoom • -44% ADS spread', adsSpreadMult: 0.56 },
  '3x':   { id: '3x',     slot: 'scope', label: '3x Scope',     rarity: 'rare',   effectSummary: '3x Zoom • -55% ADS spread', adsSpreadMult: 0.45 },
  '4x':   { id: '4x',     slot: 'scope', label: '4x Scope',     rarity: 'rare',   effectSummary: '4x Zoom • -66% ADS spread', adsSpreadMult: 0.34 },
  '6x':   { id: '6x',     slot: 'scope', label: '6x Scope',     rarity: 'epic',   effectSummary: '6x Zoom • -76% ADS spread', adsSpreadMult: 0.24 },
  '8x':   { id: '8x',     slot: 'scope', label: '8x Scope',     rarity: 'epic',   effectSummary: '8x Zoom • -82% ADS spread', adsSpreadMult: 0.18 },

  // Muzzles
  suppressor:  { id: 'suppressor',  slot: 'muzzle', label: 'Suppressor',  rarity: 'epic',   effectSummary: '-Noise • -Flash • -10% Recoil', recoilVMult: 0.9, recoilHMult: 0.92, suppressed: true, flashHidden: true },
  compensator: { id: 'compensator', slot: 'muzzle', label: 'Compensator', rarity: 'rare',   effectSummary: '-28% V-Recoil • -24% H-Recoil', recoilVMult: 0.72, recoilHMult: 0.76 },
  flash_hider: { id: 'flash_hider', slot: 'muzzle', label: 'Flash Hider', rarity: 'common', effectSummary: '-Muzzle Flash • -12% Recoil', recoilVMult: 0.88, recoilHMult: 0.9, flashHidden: true },

  // Grips
  vertical:    { id: 'vertical',    slot: 'grip', label: 'Vertical Grip',    rarity: 'rare',   effectSummary: '-24% V-Recoil', recoilVMult: 0.76 },
  angled:      { id: 'angled',      slot: 'grip', label: 'Angled Grip',      rarity: 'rare',   effectSummary: '-24% H-Recoil', recoilHMult: 0.76 },
  lightweight: { id: 'lightweight', slot: 'grip', label: 'Lightweight Grip', rarity: 'common', effectSummary: '-12% V-Recoil • -10% Hip Spread', recoilVMult: 0.88, hipSpreadMult: 0.9 },

  // Magazines
  ext:       { id: 'ext',       slot: 'mag', label: 'Extended Mag',     rarity: 'common', effectSummary: '+40% Magazine Cap', magMult: 1.4 },
  quickdraw: { id: 'quickdraw', slot: 'mag', label: 'Quickdraw Mag',    rarity: 'rare',   effectSummary: '-32% Reload Time', reloadMult: 0.68 },
  ext_quick: { id: 'ext_quick', slot: 'mag', label: 'Ext. Quickdraw',   rarity: 'epic',   effectSummary: '+40% Cap • -32% Reload', magMult: 1.4, reloadMult: 0.68 },

  // Stocks
  tactical:   { id: 'tactical',   slot: 'stock', label: 'Tactical Stock',   rarity: 'rare',   effectSummary: '-14% V-Recoil • -10% H-Recoil', recoilVMult: 0.86, recoilHMult: 0.9 },
  adjustable: { id: 'adjustable', slot: 'stock', label: 'Adjustable Stock', rarity: 'common', effectSummary: '-16% H-Recoil • -12% Hip Spread', recoilHMult: 0.84, hipSpreadMult: 0.88 },

  // Accessories
  laser:          { id: 'laser',          slot: 'accessory', label: 'Laser Sight',    rarity: 'rare',   effectSummary: '-34% Hip-Fire Spread', hipSpreadMult: 0.66 },
  tactical_light: { id: 'tactical_light', slot: 'accessory', label: 'Tactical Light', rarity: 'common', effectSummary: '-14% Hip Spread • Low-light Aid', hipSpreadMult: 0.86 },
};

export interface WeaponCompat {
  scope: ScopeType[];
  muzzle: MuzzleType[];
  grip: GripType[];
  mag: MagType[];
  stock: StockType[];
  accessory: AccessoryType[];
}

const FULL_SCOPES: ScopeType[] = ['iron', 'reddot', 'holo', '2x', '3x', '4x', '6x', '8x'];
const CQB_SCOPES: ScopeType[] = ['iron', 'reddot', 'holo', '2x', '3x', '4x'];

export const WEAPON_COMPAT: Record<WeaponId, WeaponCompat> = {
  m416:     { scope: FULL_SCOPES, muzzle: ['none', 'suppressor', 'compensator', 'flash_hider'], grip: ['none', 'vertical', 'angled', 'lightweight'], mag: ['none', 'ext', 'quickdraw', 'ext_quick'], stock: ['none', 'tactical', 'adjustable'], accessory: ['none', 'laser', 'tactical_light'] },
  akm:      { scope: FULL_SCOPES, muzzle: ['none', 'suppressor', 'compensator', 'flash_hider'], grip: ['none', 'vertical', 'angled'], mag: ['none', 'ext', 'quickdraw', 'ext_quick'], stock: ['none', 'tactical'], accessory: ['none', 'laser', 'tactical_light'] },
  m249:     { scope: CQB_SCOPES,  muzzle: ['none', 'compensator', 'flash_hider'], grip: ['none', 'vertical', 'lightweight'], mag: ['none', 'ext', 'quickdraw'], stock: ['none', 'tactical'], accessory: ['none', 'laser'] },
  kar98k:   { scope: FULL_SCOPES, muzzle: ['none', 'suppressor', 'flash_hider'], grip: ['none'], mag: ['none', 'quickdraw'], stock: ['none', 'tactical', 'adjustable'], accessory: ['none'] },
  sks:      { scope: FULL_SCOPES, muzzle: ['none', 'suppressor', 'compensator', 'flash_hider'], grip: ['none', 'vertical', 'angled', 'lightweight'], mag: ['none', 'ext', 'quickdraw', 'ext_quick'], stock: ['none', 'tactical', 'adjustable'], accessory: ['none', 'laser'] },
  ump45:    { scope: CQB_SCOPES,  muzzle: ['none', 'suppressor', 'compensator', 'flash_hider'], grip: ['none', 'vertical', 'angled', 'lightweight'], mag: ['none', 'ext', 'quickdraw', 'ext_quick'], stock: ['none', 'tactical', 'adjustable'], accessory: ['none', 'laser', 'tactical_light'] },
  s12k:     { scope: ['iron', 'reddot', 'holo', '2x'], muzzle: ['none', 'suppressor', 'compensator'], grip: ['none'], mag: ['none', 'ext', 'quickdraw', 'ext_quick'], stock: ['none'], accessory: ['none', 'laser', 'tactical_light'] },
  p92:      { scope: ['iron', 'reddot', 'holo'], muzzle: ['none', 'suppressor'], grip: ['none'], mag: ['none', 'ext', 'quickdraw', 'ext_quick'], stock: ['none'], accessory: ['none', 'laser', 'tactical_light'] },
  revolver: { scope: ['iron', 'reddot'], muzzle: ['none'], grip: ['none'], mag: ['none'], stock: ['none'], accessory: ['none', 'laser'] },
  knife:    { scope: ['iron'], muzzle: ['none'], grip: ['none'], mag: ['none'], stock: ['none'], accessory: ['none'] },
  grenade:  { scope: ['iron'], muzzle: ['none'], grip: ['none'], mag: ['none'], stock: ['none'], accessory: ['none'] },
  smoke:    { scope: ['iron'], muzzle: ['none'], grip: ['none'], mag: ['none'], stock: ['none'], accessory: ['none'] },
};

export function isAttachmentCompatible(weaponId: WeaponId, slot: keyof WeaponCompat, value: string): boolean {
  const list = WEAPON_COMPAT[weaponId]?.[slot] as string[] | undefined;
  return !!list && list.includes(value);
}

export interface EffectiveWeaponStats {
  magSize: number;
  reloadTime: number;
  recoilVMult: number;
  recoilHMult: number;
  hipSpreadMult: number;
  adsSpreadMult: number;
  adsFov: number;
  suppressed: boolean;
  flashHidden: boolean;
}

export function computeEffectiveWeaponStats(weaponId: WeaponId, att: WeaponAttachments): EffectiveWeaponStats {
  const def = WEAPONS[weaponId];
  let recoilVMult = 1.0;
  let recoilHMult = 1.0;
  let hipSpreadMult = 1.0;
  let adsSpreadMult = SCOPE_CONFIG[att.scope]?.spreadMult ?? 1.0;
  let reloadMult = 1.0;
  let magMult = 1.0;
  let suppressed = !!att.suppressor;
  let flashHidden = false;

  const muzzleKey = att.muzzle ?? (att.suppressor ? 'suppressor' : att.compensator ? 'compensator' : 'none');
  const magKey = att.mag ?? (att.extendedMag ? 'ext' : 'none');
  const gripKey = att.grip ?? 'none';
  const stockKey = att.stock ?? 'none';
  const accKey = att.accessory ?? 'none';

  for (const key of [muzzleKey, magKey, gripKey, stockKey, accKey]) {
    if (!key || key === 'none') continue;
    const m = ATTACHMENT_CATALOG[key];
    if (!m) continue;
    if (m.recoilVMult) recoilVMult *= m.recoilVMult;
    if (m.recoilHMult) recoilHMult *= m.recoilHMult;
    if (m.hipSpreadMult) hipSpreadMult *= m.hipSpreadMult;
    if (m.adsSpreadMult) adsSpreadMult *= m.adsSpreadMult;
    if (m.reloadMult) reloadMult *= m.reloadMult;
    if (m.magMult) magMult *= m.magMult;
    if (m.suppressed) suppressed = true;
    if (m.flashHidden) flashHidden = true;
  }

  return {
    magSize: Math.ceil(def.magSize * magMult),
    reloadTime: Number((def.reloadTime * reloadMult).toFixed(2)),
    recoilVMult: Number(recoilVMult.toFixed(2)),
    recoilHMult: Number(recoilHMult.toFixed(2)),
    hipSpreadMult: Number(hipSpreadMult.toFixed(2)),
    adsSpreadMult: Number(adsSpreadMult.toFixed(2)),
    adsFov: SCOPE_CONFIG[att.scope]?.fov ?? def.adsFov,
    suppressed,
    flashHidden,
  };
}
