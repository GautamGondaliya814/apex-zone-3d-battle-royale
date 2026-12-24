import { BACKPACK_CAPACITY, SCOPE_CONFIG, WEAPONS } from './constants';
import { computeEffectiveWeaponStats, isAttachmentCompatible } from './attachments';
import {
  AccessoryType,
  AmmoType,
  FireMode,
  GripType,
  InventoryState,
  MagType,
  MuzzleType,
  ScopeType,
  StockType,
  WeaponId,
  WeaponInstance,
} from './types';

function makeWeaponInstance(id: WeaponId): WeaponInstance {
  const def = WEAPONS[id];
  return {
    id,
    mag: def.magSize,
    fireMode: def.supportedModes[0],
    attachments: {
      scope: id === 'kar98k' ? '6x' : def.hasScope ? 'reddot' : 'iron',
      suppressor: false,
      extendedMag: false,
    },
  };
}

export class InventoryManager {
  public state: InventoryState;

  constructor() {
    this.state = this.createInitial();
  }

  public createInitial(): InventoryState {
    // True PUBG-style drop: player starts completely empty-handed with zero weapons & zero ammo!
    return {
      slots: [null, null, null],
      activeSlot: 0,
      ammo: {
        '5.56mm': 0,
        '7.62mm': 0,
        '12g': 0,
        '9mm': 0,
        frag: 0,
        smoke: 0,
      },
      grenades: 0,
      smokes: 0,
      medkits: 0,
      firstAids: 0,
      bandages: 0,
      energyDrinks: 0,
      painkillers: 0,
      syringes: 0,
      armor: 0,
      armorLevel: 0,
      helmet: 0,
      helmetLevel: 0,
      backpackLevel: 1,
      spareScopes: [],
      spareSuppressors: 0,
      spareExtMags: 0,
    };
  }

  public isUnarmed(): boolean {
    return this.getActiveWeapon() === null;
  }

  public dropSlot(slot: 0 | 1 | 2): WeaponId | null {
    const inst = this.state.slots[slot];
    if (!inst) return null;
    this.state.slots[slot] = null;
    // Switch to another available weapon slot if any
    for (const s of [0, 1, 2] as const) {
      if (this.state.slots[s]) {
        this.state.activeSlot = s;
        break;
      }
    }
    return inst.id;
  }

  public dropAmmo(type: AmmoType, amount: number): number {
    const have = this.state.ammo[type] || 0;
    const dropped = Math.min(have, Math.max(0, Math.floor(amount)));
    if (dropped <= 0) return 0;
    this.state.ammo[type] = have - dropped;
    if (type === 'frag') this.state.grenades = Math.max(0, this.state.grenades - dropped);
    if (type === 'smoke') this.state.smokes = Math.max(0, this.state.smokes - dropped);
    return dropped;
  }

  public reset(): void {
    this.state = this.createInitial();
  }

  public getCapacity(): number {
    return BACKPACK_CAPACITY[this.state.backpackLevel];
  }

  public getUsedWeight(): number {
    const s = this.state;
    return Math.round(
      s.ammo['5.56mm'] * 0.3 +
      s.ammo['7.62mm'] * 0.45 +
      s.ammo['12g'] * 0.7 +
      s.ammo['9mm'] * 0.25 +
      s.grenades * 12 +
      s.smokes * 10 +
      s.medkits * 18 +
      s.firstAids * 10 +
      s.bandages * 2 +
      s.energyDrinks * 4 +
      s.painkillers * 6 +
      (s.syringes ?? 0) * 8
    );
  }

  public getEffectiveMagSize(inst: WeaponInstance): number {
    return computeEffectiveWeaponStats(inst.id, inst.attachments).magSize;
  }

  public getEffectiveReloadTime(inst: WeaponInstance): number {
    return computeEffectiveWeaponStats(inst.id, inst.attachments).reloadTime;
  }

  public setAttachmentOnActive(
    slot: 'scope' | 'muzzle' | 'grip' | 'mag' | 'stock' | 'accessory',
    value: string
  ): boolean {
    const inst = this.getActiveWeapon();
    if (!inst) return false;
    if (!isAttachmentCompatible(inst.id, slot, value)) return false;

    if (slot === 'scope') {
      inst.attachments.scope = value as ScopeType;
    } else if (slot === 'muzzle') {
      inst.attachments.muzzle = value as MuzzleType;
      inst.attachments.suppressor = value === 'suppressor';
      inst.attachments.compensator = value === 'compensator';
    } else if (slot === 'grip') {
      inst.attachments.grip = value as GripType;
    } else if (slot === 'mag') {
      inst.attachments.mag = value as MagType;
      inst.attachments.extendedMag = value === 'ext' || value === 'ext_quick';
      const cap = this.getEffectiveMagSize(inst);
      inst.mag = Math.min(inst.mag, cap);
    } else if (slot === 'stock') {
      inst.attachments.stock = value as StockType;
    } else if (slot === 'accessory') {
      inst.attachments.accessory = value as AccessoryType;
    }
    return true;
  }

  public getEffectiveAdsFov(inst: WeaponInstance): number {
    return SCOPE_CONFIG[inst.attachments.scope]?.fov ?? WEAPONS[inst.id].adsFov;
  }

  public getActiveWeapon(): WeaponInstance | null {
    return this.state.slots[this.state.activeSlot];
  }

  public getActiveWeaponId(): WeaponId {
    return this.getActiveWeapon()?.id ?? 'p92';
  }

  public switchSlot(slot: 0 | 1 | 2): boolean {
    if (slot === this.state.activeSlot) return false;
    if (!this.state.slots[slot]) return false;
    this.state.activeSlot = slot;
    return true;
  }

  public cycleFireMode(): FireMode | null {
    const inst = this.getActiveWeapon();
    if (!inst) return null;
    const modes = WEAPONS[inst.id].supportedModes;
    if (modes.length <= 1) return inst.fireMode;
    const idx = modes.indexOf(inst.fireMode);
    inst.fireMode = modes[(idx + 1) % modes.length];
    return inst.fireMode;
  }

  public cycleSlot(delta: number): boolean {
    const start = this.state.activeSlot;
    for (let i = 1; i <= 3; i++) {
      const next = ((((start + i * Math.sign(delta)) % 3) + 3) % 3) as 0 | 1 | 2;
      if (this.state.slots[next]) {
        this.state.activeSlot = next;
        return true;
      }
    }
    return false;
  }

  public swapWeaponSlots(a: 0 | 1 | 2, b: 0 | 1 | 2): void {
    const tmp = this.state.slots[a];
    this.state.slots[a] = this.state.slots[b];
    this.state.slots[b] = tmp;
    if (this.state.activeSlot === a) this.state.activeSlot = b;
    else if (this.state.activeSlot === b) this.state.activeSlot = a;
  }

  public equipScopeOnActive(scope: ScopeType): boolean {
    const inst = this.getActiveWeapon();
    if (!inst || !WEAPONS[inst.id].hasScope) return false;
    const prev = inst.attachments.scope;
    const idx = this.state.spareScopes.indexOf(scope);
    if (idx !== -1) this.state.spareScopes.splice(idx, 1);
    if (prev !== 'iron' && !this.state.spareScopes.includes(prev)) {
      this.state.spareScopes.push(prev);
    }
    inst.attachments.scope = scope;
    return true;
  }

  public toggleSuppressorOnActive(): boolean {
    const inst = this.getActiveWeapon();
    if (!inst) return false;
    if (inst.attachments.suppressor) {
      inst.attachments.suppressor = false;
      this.state.spareSuppressors++;
      return true;
    }
    if (this.state.spareSuppressors > 0) {
      this.state.spareSuppressors--;
      inst.attachments.suppressor = true;
      return true;
    }
    return false;
  }

  public toggleExtMagOnActive(): boolean {
    const inst = this.getActiveWeapon();
    if (!inst) return false;
    if (inst.attachments.extendedMag) {
      inst.attachments.extendedMag = false;
      inst.mag = Math.min(inst.mag, WEAPONS[inst.id].magSize);
      this.state.spareExtMags++;
      return true;
    }
    if (this.state.spareExtMags > 0) {
      this.state.spareExtMags--;
      inst.attachments.extendedMag = true;
      return true;
    }
    return false;
  }

  public pickupWeapon(id: WeaponId): string {
    const def = WEAPONS[id];
    const targetSlot: 0 | 1 | 2 =
      def.category === 'pistol'
        ? 2
        : !this.state.slots[0]
        ? 0
        : !this.state.slots[1]
        ? 1
        : this.state.activeSlot === 2
        ? 0
        : this.state.activeSlot;

    this.state.slots[targetSlot] = makeWeaponInstance(id);
    this.state.activeSlot = targetSlot;
    this.addAmmo(def.ammoType, def.magSize);
    return def.shortName;
  }

  public addAmmo(type: AmmoType, amount: number): void {
    const cap = this.state.backpackLevel === 3 ? 420 : this.state.backpackLevel === 2 ? 320 : 220;
    this.state.ammo[type] = Math.min(cap, (this.state.ammo[type] || 0) + amount);
    if (type === 'frag') {
      this.state.grenades = Math.min(8, this.state.grenades + amount);
    } else if (type === 'smoke') {
      this.state.smokes = Math.min(8, this.state.smokes + amount);
    }
  }

  public equipArmor(level: 1 | 2 | 3): boolean {
    if (level < this.state.armorLevel && this.state.armor >= 85) return false;
    this.state.armorLevel = Math.max(this.state.armorLevel, level) as 0 | 1 | 2 | 3;
    this.state.armor = level === 3 ? 100 : level === 2 ? 80 : 55;
    return true;
  }

  public equipHelmet(level: 1 | 2 | 3): boolean {
    if (level < this.state.helmetLevel && this.state.helmet >= 85) return false;
    this.state.helmetLevel = Math.max(this.state.helmetLevel, level) as 0 | 1 | 2 | 3;
    this.state.helmet = level === 3 ? 100 : level === 2 ? 80 : 55;
    return true;
  }

  public equipBackpack(level: 1 | 2 | 3): boolean {
    if (level <= this.state.backpackLevel) return false;
    this.state.backpackLevel = level;
    return true;
  }

  public reloadActive(): boolean {
    const inst = this.getActiveWeapon();
    if (!inst) return false;
    const def = WEAPONS[inst.id];
    const magCap = this.getEffectiveMagSize(inst);
    const needed = magCap - inst.mag;
    if (needed <= 0) return false;
    const avail = this.state.ammo[def.ammoType] || 0;
    if (avail <= 0) return false;
    const take = Math.min(needed, avail);
    inst.mag += take;
    this.state.ammo[def.ammoType] -= take;
    return true;
  }

  public canReloadActive(): boolean {
    const inst = this.getActiveWeapon();
    if (!inst) return false;
    const def = WEAPONS[inst.id];
    return inst.mag < this.getEffectiveMagSize(inst) && (this.state.ammo[def.ammoType] || 0) > 0;
  }

  public absorbDamage(rawDamage: number, isHeadshot: boolean): number {
    if (isHeadshot && this.state.helmet > 0) {
      const mult = this.state.helmetLevel === 3 ? 0.45 : this.state.helmetLevel === 2 ? 0.6 : 0.72;
      this.state.helmet = Math.max(0, this.state.helmet - rawDamage * 0.42);
      if (this.state.helmet <= 0) this.state.helmetLevel = 0;
      return rawDamage * mult;
    }
    if (!isHeadshot && this.state.armor > 0) {
      const mult = this.state.armorLevel === 3 ? 0.48 : this.state.armorLevel === 2 ? 0.62 : 0.75;
      this.state.armor = Math.max(0, this.state.armor - rawDamage * 0.45);
      if (this.state.armor <= 0) this.state.armorLevel = 0;
      return rawDamage * mult;
    }
    return rawDamage;
  }
}
