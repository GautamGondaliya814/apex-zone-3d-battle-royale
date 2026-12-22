import { WEAPONS } from './constants';
import { AmmoType, InventoryState, WeaponId, WeaponInstance } from './types';

export class InventoryManager {
  public state: InventoryState;

  constructor() {
    this.state = this.createInitial();
  }

  public createInitial(): InventoryState {
    return {
      slots: [
        { id: 'm416', mag: WEAPONS.m416.magSize },
        { id: 'kar98k', mag: WEAPONS.kar98k.magSize },
        { id: 'p92', mag: WEAPONS.p92.magSize },
      ],
      activeSlot: 0,
      ammo: {
        '5.56mm': 90,
        '7.62mm': 25,
        '12g': 16,
        '9mm': 60,
        frag: 2,
      },
      grenades: 2,
      medkits: 1,
      bandages: 3,
      armor: 50,
      armorLevel: 1,
      helmet: 50,
      helmetLevel: 1,
    };
  }

  public reset(): void {
    this.state = this.createInitial();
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

  public cycleSlot(delta: number): boolean {
    const start = this.state.activeSlot;
    for (let i = 1; i <= 3; i++) {
      const next = (((start + i * Math.sign(delta)) % 3) + 3) % 3 as 0 | 1 | 2;
      if (this.state.slots[next]) {
        this.state.activeSlot = next;
        return true;
      }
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

    this.state.slots[targetSlot] = { id, mag: def.magSize };
    this.state.activeSlot = targetSlot;
    // Bonus starter reserve ammo
    this.addAmmo(def.ammoType, def.magSize);
    return def.shortName;
  }

  public addAmmo(type: AmmoType, amount: number): void {
    this.state.ammo[type] = Math.min(360, (this.state.ammo[type] || 0) + amount);
    if (type === 'frag') {
      this.state.grenades = Math.min(8, this.state.grenades + amount);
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

  public reloadActive(): boolean {
    const inst = this.getActiveWeapon();
    if (!inst) return false;
    const def = WEAPONS[inst.id];
    const needed = def.magSize - inst.mag;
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
    return inst.mag < def.magSize && (this.state.ammo[def.ammoType] || 0) > 0;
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
