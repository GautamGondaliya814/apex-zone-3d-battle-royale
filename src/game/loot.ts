import * as THREE from 'three';
import { WEAPONS } from './constants';
import { AmmoType, LootItem, WeaponId } from './types';
import { LootSpawnPoint } from './world';
import { getWalkableGroundHeight } from './terrain';

export class LootManager {
  public group = new THREE.Group();
  public items: LootItem[] = [];
  private nextId = 1;
  private elapsed = 0;

  public clear(): void {
    this.items.forEach((it) => {
      if (it.mesh) this.group.remove(it.mesh);
    });
    this.items.length = 0;
    this.nextId = 1;
  }

  private createLootMesh(item: LootItem): THREE.Group {
    const g = new THREE.Group();
    const color = new THREE.Color(item.color);
    if (item.isAirdrop) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(1.7, 1.5, 1.7),
        new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.55 })
      );
      const tarp = new THREE.Mesh(
        new THREE.BoxGeometry(1.76, 0.45, 1.76),
        new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.6 })
      );
      tarp.position.y = 0.55;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.16, 65, 8),
        new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.25, depthWrite: false })
      );
      beam.position.y = 33;
      g.add(box, tarp, beam);
      return g;
    }

    const glowRing = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.46, 16),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
    );
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = -0.38;
    g.add(glowRing);

    if (item.kind === 'medkit' || item.kind === 'bandage') {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.32, 0.44),
        new THREE.MeshStandardMaterial({ color: item.kind === 'medkit' ? 0xf8fafc : 0xe2e8f0, roughness: 0.5 })
      );
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.08, 0.1),
        new THREE.MeshBasicMaterial({ color: 0xef4444 })
      );
      cross.position.y = 0.18;
      g.add(box, cross);
    } else if (item.kind === 'armor' || item.kind === 'helmet') {
      const geom = item.kind === 'armor'
        ? new THREE.BoxGeometry(0.52, 0.55, 0.32)
        : new THREE.SphereGeometry(0.3, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65);
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.35 });
      g.add(new THREE.Mesh(geom, mat));
    } else if (item.kind === 'weapon') {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.22, 0.85),
        new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.45, metalness: 0.65 })
      );
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.08, 0.36),
        new THREE.MeshBasicMaterial({ color })
      );
      stripe.position.y = 0.12;
      g.add(body, stripe);
    } else {
      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.28, 0.38),
        new THREE.MeshStandardMaterial({ color, roughness: 0.6 })
      );
      g.add(crate);
    }

    return g;
  }

  public spawnFromPoints(points: LootSpawnPoint[]): void {
    this.clear();
    const weaponPoolHigh: WeaponId[] = ['m416', 'akm', 'kar98k', 's12k', 'ump45'];
    const weaponPoolNormal: WeaponId[] = ['ump45', 's12k', 'm416', 'akm', 'p92'];

    for (const pt of points) {
      const r = Math.random();
      let item: LootItem;

      if (r < (pt.tier === 'high' ? 0.48 : 0.34)) {
        const pool = pt.tier === 'high' ? weaponPoolHigh : weaponPoolNormal;
        const wid = pool[Math.floor(Math.random() * pool.length)];
        const w = WEAPONS[wid];
        item = {
          id: this.nextId++,
          kind: 'weapon',
          weaponId: wid,
          amount: 1,
          position: pt.position.clone(),
          label: w.shortName,
          sublabel: w.ammoType,
          color: w.color,
          collected: false,
          phase: Math.random() * Math.PI * 2,
        };
      } else if (r < 0.62) {
        const ammos: AmmoType[] = ['5.56mm', '7.62mm', '12g', '9mm'];
        const at = ammos[Math.floor(Math.random() * ammos.length)];
        const amt = at === '12g' ? 12 : 30;
        item = {
          id: this.nextId++,
          kind: 'ammo',
          ammoType: at,
          amount: amt,
          position: pt.position.clone(),
          label: `${at} x${amt}`,
          sublabel: 'AMMO',
          color: '#eab308',
          collected: false,
          phase: Math.random() * Math.PI * 2,
        };
      } else if (r < 0.78) {
        const isMed = pt.tier === 'high' || Math.random() > 0.55;
        item = {
          id: this.nextId++,
          kind: isMed ? 'medkit' : 'bandage',
          amount: isMed ? 1 : 2,
          position: pt.position.clone(),
          label: isMed ? 'MEDKIT' : 'BANDAGE x2',
          sublabel: isMed ? '+75 HP' : '+28 HP',
          color: '#22c55e',
          collected: false,
          phase: Math.random() * Math.PI * 2,
        };
      } else if (r < 0.92) {
        const isArmor = Math.random() > 0.45;
        const lvl: 1 | 2 | 3 = pt.tier === 'high' ? (Math.random() > 0.45 ? 3 : 2) : (Math.random() > 0.5 ? 2 : 1);
        item = {
          id: this.nextId++,
          kind: isArmor ? 'armor' : 'helmet',
          amount: 1,
          level: lvl,
          position: pt.position.clone(),
          label: `${isArmor ? 'VEST' : 'HELMET'} LV.${lvl}`,
          sublabel: 'PROTECTION',
          color: lvl === 3 ? '#38bdf8' : lvl === 2 ? '#a855f7' : '#94a3b8',
          collected: false,
          phase: Math.random() * Math.PI * 2,
        };
      } else {
        item = {
          id: this.nextId++,
          kind: 'grenade',
          ammoType: 'frag',
          amount: 1,
          position: pt.position.clone(),
          label: 'FRAG GRENADE',
          sublabel: 'EXPLOSIVE',
          color: '#f97316',
          collected: false,
          phase: Math.random() * Math.PI * 2,
        };
      }

      item.mesh = this.createLootMesh(item);
      item.mesh.position.copy(item.position);
      this.group.add(item.mesh);
      this.items.push(item);
    }
  }

  public spawnAirdrop(x: number, z: number): LootItem {
    const y = getWalkableGroundHeight(x, z) + 0.75;
    const item: LootItem = {
      id: this.nextId++,
      kind: 'weapon',
      weaponId: 'kar98k',
      amount: 1,
      level: 3,
      position: new THREE.Vector3(x, y, z),
      label: 'AIRDROP CRATE',
      sublabel: 'LV.3 GEAR + KAR98K + MEDKIT',
      color: '#ef4444',
      collected: false,
      phase: 0,
      isAirdrop: true,
    };
    item.mesh = this.createLootMesh(item);
    item.mesh.position.copy(item.position);
    this.group.add(item.mesh);
    this.items.push(item);
    return item;
  }

  public findNearest(pos: THREE.Vector3, maxDist = 3.2): LootItem | null {
    let best: LootItem | null = null;
    let bestD = maxDist;
    for (const it of this.items) {
      if (it.collected) continue;
      const d = pos.distanceTo(it.position);
      if (d < bestD) {
        bestD = d;
        best = it;
      }
    }
    return best;
  }

  public collect(item: LootItem): void {
    item.collected = true;
    if (item.mesh) {
      this.group.remove(item.mesh);
      item.mesh = undefined;
    }
  }

  public update(dt: number, playerPos: THREE.Vector3): void {
    this.elapsed += dt;
    for (const it of this.items) {
      if (it.collected || !it.mesh) continue;
      if (it.isAirdrop) continue;
      const distSq = (it.position.x - playerPos.x) ** 2 + (it.position.z - playerPos.z) ** 2;
      // Cull distant loot meshes for performance
      it.mesh.visible = distSq < 85 * 85;
      if (it.mesh.visible) {
        it.mesh.rotation.y = this.elapsed * 1.4 + it.phase;
        it.mesh.position.y = it.position.y + Math.sin(this.elapsed * 2.5 + it.phase) * 0.1;
      }
    }
  }
}
