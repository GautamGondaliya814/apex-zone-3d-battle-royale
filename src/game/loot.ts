import * as THREE from 'three';
import { SCOPE_CONFIG, WEAPONS } from './constants';
import { AmmoType, LootItem, ScopeType, WeaponId } from './types';
import { LootSpawnPoint } from './world';
import { getWalkableGroundHeight } from './terrain';
import { createGroundWeaponMesh } from './weaponMesh';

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
        new THREE.BoxGeometry(1.75, 1.55, 1.75),
        new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.55 })
      );
      const tarp = new THREE.Mesh(
        new THREE.BoxGeometry(1.82, 0.45, 1.82),
        new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.6 })
      );
      tarp.position.y = 0.58;
      // Red smoke beacon beam + animated red smoke plume puffs
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.34, 48, 8),
        new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.25, depthWrite: false })
      );
      beam.position.y = 24;
      beam.name = '__airdrop_smoke__';
      const smokeGroup = new THREE.Group();
      smokeGroup.name = '__airdrop_plume__';
      const smokeMat = new THREE.MeshBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0.52, depthWrite: false });
      const puffGeo = new THREE.SphereGeometry(0.65, 8, 6);
      for (let i = 0; i < 6; i++) {
        const pf = new THREE.Mesh(puffGeo, smokeMat);
        pf.position.set((Math.random() - 0.5) * 0.8, 1.2 + i * 1.4, (Math.random() - 0.5) * 0.8);
        pf.scale.setScalar(0.8 + i * 0.22);
        smokeGroup.add(pf);
      }
      // White/red striped parachute canopy (hidden automatically once landed!)
      const chute = new THREE.Group();
      chute.name = '__airdrop_chute__';
      const cWhite = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.5, 5.6), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.72 }));
      cWhite.position.y = 7.2;
      const cRed = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.54, 5.66), new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.72 }));
      cRed.position.y = 7.22;
      const lineMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0 });
      for (const sx of [-2.4, 2.4]) {
        for (const sz of [-2.4, 2.4]) {
          chute.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(sx * 0.3, 0.85, sz * 0.3),
            new THREE.Vector3(sx, 7.0, sz),
          ]), lineMat));
        }
      }
      chute.add(cWhite, cRed);
      g.add(box, tarp, beam, smokeGroup, chute);
      return g;
    }

    if (item.kind === 'deathbox') {
      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.52, 0.66),
        new THREE.MeshStandardMaterial({ color: 0x6b4f32, roughness: 0.78 })
      );
      const lid = new THREE.Mesh(
        new THREE.BoxGeometry(0.99, 0.08, 0.7),
        new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.55 })
      );
      lid.position.y = 0.28;
      const wisp = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.14, 2.2, 6),
        new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.22, depthWrite: false })
      );
      wisp.position.y = 1.2;
      g.add(crate, lid, wisp);
      return g;
    }

    const glowRing = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.46, 16),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
    );
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = -0.38;
    g.add(glowRing);

    if (item.kind === 'medkit' || item.kind === 'firstaid' || item.kind === 'bandage') {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(item.kind === 'medkit' ? 0.58 : 0.48, 0.3, 0.42),
        new THREE.MeshStandardMaterial({ color: item.kind === 'firstaid' ? 0xef4444 : 0xf8fafc, roughness: 0.45 })
      );
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.07, 0.09),
        new THREE.MeshBasicMaterial({ color: item.kind === 'firstaid' ? 0xffffff : 0xef4444 })
      );
      cross.position.y = 0.17;
      g.add(box, cross);
    } else if (item.kind === 'energydrink' || item.kind === 'painkiller') {
      const can = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.42, 10),
        new THREE.MeshStandardMaterial({ color: item.kind === 'energydrink' ? 0x38bdf8 : 0xf59e0b, roughness: 0.32, metalness: 0.5 })
      );
      g.add(can);
    } else if (item.kind === 'armor' || item.kind === 'helmet' || item.kind === 'backpack') {
      const geom =
        item.kind === 'armor'
          ? new THREE.BoxGeometry(0.52, 0.55, 0.32)
          : item.kind === 'backpack'
          ? new THREE.BoxGeometry(0.46, 0.54, 0.28)
          : new THREE.SphereGeometry(0.3, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65);
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.32 });
      g.add(new THREE.Mesh(geom, mat));
    } else if (item.kind === 'weapon' && item.weaponId) {
      // Actual detailed CC BY 4.0 3D GLB weapon model resting naturally on floors/tables!
      const wepMesh = createGroundWeaponMesh(item.weaponId);
      wepMesh.position.y = -0.18;
      g.add(wepMesh);
    } else if (item.kind === 'grenade' || item.kind === 'smoke') {
      const nadeMesh = createGroundWeaponMesh(item.kind);
      nadeMesh.position.y = -0.22;
      g.add(nadeMesh);
    } else {
      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.28, 0.38),
        new THREE.MeshStandardMaterial({ color, roughness: 0.55 })
      );
      g.add(crate);
    }

    return g;
  }

  public spawnFromPoints(points: LootSpawnPoint[]): void {
    this.clear();
    const weaponPoolHigh: WeaponId[] = ['m416', 'akm', 'kar98k', 'sks', 'm249', 's12k', 'ump45'];
    const weaponPoolNormal: WeaponId[] = ['ump45', 's12k', 'm416', 'akm', 'sks', 'p92', 'revolver', 'knife'];
    const scopePool: ScopeType[] = ['reddot', 'holo', '2x', '3x', '4x', '6x', '8x'];

    for (const pt of points) {
      const r = Math.random();
      let item: LootItem;

      if (r < (pt.tier === 'high' ? 0.5 : 0.4)) {
        const pool = pt.tier === 'high' ? weaponPoolHigh : weaponPoolNormal;
        const wid = pool[Math.floor(Math.random() * pool.length)];
        const w = WEAPONS[wid];
        item = {
          id: this.nextId++,
          kind: 'weapon',
          weaponId: wid,
          amount: 1,
          position: pt.position.clone(),
          label: `${w.shortName} – Press E to Pick Up`,
          sublabel: w.ammoType,
          color: w.color,
          collected: false,
          phase: Math.random() * Math.PI * 2,
        };
      } else if (r < 0.62) {
        const ammos: AmmoType[] = ['5.56mm', '7.62mm', '12g', '9mm'];
        const at = ammos[Math.floor(Math.random() * ammos.length)];
        const amt = at === '12g' ? 14 : 30;
        item = {
          id: this.nextId++,
          kind: 'ammo',
          ammoType: at,
          amount: amt,
          position: pt.position.clone(),
          label: `${amt} Rounds (${at}) – Press E to Pick Up`,
          sublabel: 'AMMO',
          color: '#eab308',
          collected: false,
          phase: Math.random() * Math.PI * 2,
        };
      } else if (r < 0.62) {
        const hr = Math.random();
        if (hr < 0.28) {
          item = { id: this.nextId++, kind: 'medkit', amount: 1, position: pt.position.clone(), label: 'MEDKIT', sublabel: '+100 HP', color: '#22c55e', collected: false, phase: Math.random() * Math.PI * 2 };
        } else if (hr < 0.56) {
          item = { id: this.nextId++, kind: 'firstaid', amount: 1, position: pt.position.clone(), label: 'FIRST AID KIT', sublabel: '+75 HP', color: '#ef4444', collected: false, phase: Math.random() * Math.PI * 2 };
        } else {
          item = { id: this.nextId++, kind: 'bandage', amount: 3, position: pt.position.clone(), label: 'BANDAGE x3', sublabel: '+25 HP EACH', color: '#e2e8f0', collected: false, phase: Math.random() * Math.PI * 2 };
        }
      } else if (r < 0.72) {
        const isDrink = Math.random() > 0.45;
        item = {
          id: this.nextId++,
          kind: isDrink ? 'energydrink' : 'painkiller',
          amount: 1,
          position: pt.position.clone(),
          label: isDrink ? 'ENERGY DRINK' : 'PAINKILLERS',
          sublabel: isDrink ? '+40 BOOST' : '+60 BOOST',
          color: isDrink ? '#38bdf8' : '#f59e0b',
          collected: false,
          phase: Math.random() * Math.PI * 2,
        };
      } else if (r < 0.84) {
        const gr = Math.random();
        const kind = gr < 0.36 ? 'armor' : gr < 0.72 ? 'helmet' : 'backpack';
        const lvl: 1 | 2 | 3 = pt.tier === 'high' ? (Math.random() > 0.45 ? 3 : 2) : Math.random() > 0.5 ? 2 : 1;
        item = {
          id: this.nextId++,
          kind,
          amount: 1,
          level: lvl,
          position: pt.position.clone(),
          label: `${kind === 'armor' ? 'VEST' : kind === 'helmet' ? 'HELMET' : 'BACKPACK'} LV.${lvl}`,
          sublabel: kind === 'backpack' ? 'MORE CAPACITY' : 'PROTECTION',
          color: lvl === 3 ? '#38bdf8' : lvl === 2 ? '#a855f7' : '#94a3b8',
          collected: false,
          phase: Math.random() * Math.PI * 2,
        };
      } else if (r < 0.94) {
        const ar = Math.random();
        if (ar < 0.48) {
          const sc = scopePool[Math.floor(Math.random() * (pt.tier === 'high' ? scopePool.length : 5))];
          item = {
            id: this.nextId++,
            kind: 'scope',
            scopeType: sc,
            amount: 1,
            position: pt.position.clone(),
            label: SCOPE_CONFIG[sc].label,
            sublabel: 'OPTIC ATTACHMENT',
            color: '#06b6d4',
            collected: false,
            phase: Math.random() * Math.PI * 2,
          };
        } else if (ar < 0.74) {
          item = {
            id: this.nextId++,
            kind: 'suppressor',
            amount: 1,
            position: pt.position.clone(),
            label: 'SUPPRESSOR',
            sublabel: 'STEALTH MUZZLE',
            color: '#64748b',
            collected: false,
            phase: Math.random() * Math.PI * 2,
          };
        } else {
          item = {
            id: this.nextId++,
            kind: 'extmag',
            amount: 1,
            position: pt.position.clone(),
            label: 'EXTENDED MAG',
            sublabel: '+40% MAG CAPACITY',
            color: '#f97316',
            collected: false,
            phase: Math.random() * Math.PI * 2,
          };
        }
      } else {
        const isSmoke = Math.random() > 0.55;
        item = {
          id: this.nextId++,
          kind: isSmoke ? 'smoke' : 'grenade',
          ammoType: isSmoke ? 'smoke' : 'frag',
          amount: 1,
          position: pt.position.clone(),
          label: isSmoke ? 'SMOKE GRENADE' : 'FRAG GRENADE',
          sublabel: isSmoke ? 'TACTICAL COVER (Q)' : 'EXPLOSIVE (G)',
          color: isSmoke ? '#94a3b8' : '#f97316',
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

  public spawnWeaponDrop(pos: THREE.Vector3, weaponId: WeaponId): void {
    const w = WEAPONS[weaponId];
    const y = getWalkableGroundHeight(pos.x, pos.z) + 0.42;
    const item: LootItem = {
      id: this.nextId++,
      kind: 'weapon',
      weaponId,
      amount: 1,
      position: new THREE.Vector3(pos.x, y, pos.z),
      label: `${w.shortName} – Press E to Pick Up`,
      sublabel: w.ammoType,
      color: w.color,
      collected: false,
      phase: 0,
    };
    item.mesh = this.createLootMesh(item);
    item.mesh.position.copy(item.position);
    this.group.add(item.mesh);
    this.items.push(item);
  }

  public spawnDeathBox(pos: THREE.Vector3, victimName: string, weaponId: WeaponId): void {
    const y = getWalkableGroundHeight(pos.x, pos.z) + 0.28;
    const item: LootItem = {
      id: this.nextId++,
      kind: 'deathbox',
      weaponId,
      amount: 1,
      position: new THREE.Vector3(pos.x, y, pos.z),
      label: `${victimName}'S CRATE`,
      sublabel: `${WEAPONS[weaponId].shortName} + AMMO + MEDS`,
      color: '#22c55e',
      collected: false,
      phase: 0,
    };
    item.mesh = this.createLootMesh(item);
    item.mesh.position.copy(item.position);
    this.group.add(item.mesh);
    this.items.push(item);
  }

  public spawnAirdrop(x: number, z: number): LootItem {
    return this.spawnSpecialCrate(x, z, 'm249', 'SUPPLY AIRDROP', 'M249 + 8X SCOPE + LV.3 GEAR + MEDS', '#ef4444', true);
  }

  public spawnSpecialCrate(
    x: number,
    z: number,
    weaponId: WeaponId,
    label: string,
    sublabel: string,
    color: string,
    parachute: boolean
  ): LootItem {
    const landY = getWalkableGroundHeight(x, z) + 0.78;
    const item: LootItem = {
      id: this.nextId++,
      kind: 'weapon',
      weaponId,
      amount: 1,
      level: 3,
      position: new THREE.Vector3(x, parachute ? landY + 55 : landY, z),
      label,
      sublabel,
      color,
      collected: false,
      phase: landY,
      isAirdrop: true,
    };
    item.mesh = this.createLootMesh(item);
    item.mesh.position.copy(item.position);
    this.group.add(item.mesh);
    this.items.push(item);
    return item;
  }

  public findNearest(pos: THREE.Vector3, maxDist = 3.4): LootItem | null {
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

  public collectById(id: number): void {
    const it = this.items.find((x) => x.id === id);
    if (it && !it.collected) this.collect(it);
  }

  public update(dt: number, playerPos: THREE.Vector3): void {
    this.elapsed += dt;
    for (const it of this.items) {
      if (it.collected || !it.mesh) continue;
      if (it.isAirdrop) {
        const landY = it.phase;
        const chute = it.mesh.getObjectByName('__airdrop_chute__');
        const plume = it.mesh.getObjectByName('__airdrop_plume__');
        if (it.position.y > landY) {
          it.position.y = Math.max(landY, it.position.y - dt * 11.5);
          it.mesh.position.copy(it.position);
          if (chute) chute.visible = true;
          it.mesh.rotation.y = Math.sin(this.elapsed * 0.9) * 0.14;
        } else {
          if (chute) chute.visible = false;
          it.mesh.rotation.y = 0;
        }
        if (plume) {
          plume.children.forEach((pf, idx) => {
            pf.position.y = ((this.elapsed * 2.2 + idx * 1.4) % 9.0) + 0.8;
            pf.position.x = Math.sin(this.elapsed * 1.5 + idx) * (0.4 + pf.position.y * 0.14);
          });
        }
        it.mesh.visible = (it.position.x - playerPos.x) ** 2 + (it.position.z - playerPos.z) ** 2 < 420 * 420;
        continue;
      }
      if (it.kind === 'deathbox') {
        it.mesh.visible = (it.position.x - playerPos.x) ** 2 + (it.position.z - playerPos.z) ** 2 < 240 * 240;
        continue;
      }
      const distSq = (it.position.x - playerPos.x) ** 2 + (it.position.z - playerPos.z) ** 2;
      it.mesh.visible = distSq < 88 * 88;
      if (it.mesh.visible) {
        it.mesh.rotation.y = this.elapsed * 1.4 + it.phase;
        it.mesh.position.y = it.position.y + Math.sin(this.elapsed * 2.5 + it.phase) * 0.09;
      }
    }
  }
}
