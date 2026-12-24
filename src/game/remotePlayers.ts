import * as THREE from 'three';
import { CHARACTER_PRESETS } from './constants';
import { CharacterRig } from './characterMesh';
import { OnlinePlayerInfo } from './netClient';
import { rayHitCharacter } from './weapons';

interface RemoteEntity {
  id: string;
  info: OnlinePlayerInfo;
  rig: CharacterRig;
  labelSprite: THREE.Sprite;
  labelCanvas: HTMLCanvasElement;
  labelTex: THREE.CanvasTexture;
  curPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  curYaw: number;
  targetYaw: number;
  curPitch: number;
  targetPitch: number;
  recoilKick: number;
  lastHp: number;
  lastLabelKey: string;
}

export class RemotePlayerManager {
  public group = new THREE.Group();
  private entities = new Map<string, RemoteEntity>();

  private drawLabel(e: RemoteEntity, isTeammate: boolean): void {
    const key = `${e.info.name}|${e.info.hp}|${e.info.team}|${e.info.knocked}|${e.info.disconnected}|${isTeammate}`;
    if (key === e.lastLabelKey) return;
    e.lastLabelKey = key;

    const c = e.labelCanvas;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);

    ctx.fillStyle = isTeammate ? 'rgba(6, 78, 59, 0.85)' : 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(8, 6, c.width - 16, 44);
    ctx.strokeStyle = isTeammate ? '#22c55e' : '#f97316';
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 6, c.width - 16, 44);

    ctx.font = 'bold 20px Rajdhani, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = e.info.knocked ? '#fbbf24' : '#f8fafc';
    const tag = e.info.disconnected ? ' [DC]' : e.info.knocked ? ' [DOWN]' : isTeammate ? ` [T${e.info.team}]` : '';
    ctx.fillText(`${e.info.name}${tag}`, c.width / 2, 29);

    // Mini HP bar
    const hpRatio = Math.max(0, Math.min(1, e.info.hp / 100));
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(20, 36, c.width - 40, 8);
    ctx.fillStyle = isTeammate ? '#22c55e' : '#ef4444';
    ctx.fillRect(20, 36, (c.width - 40) * hpRatio, 8);

    e.labelTex.needsUpdate = true;
  }

  public syncPlayers(players: OnlinePlayerInfo[], localId: string, localTeam: number, isSolo: boolean): void {
    const aliveIds = new Set<string>();
    for (const p of players) {
      if (p.id === localId) continue;
      aliveIds.add(p.id);
      const isMate = !isSolo && p.team === localTeam;

      let e = this.entities.get(p.id);
      if (!e) {
        const preset = CHARACTER_PRESETS.find((c) => c.id === p.characterId) ?? CHARACTER_PRESETS[0];
        const rig = new CharacterRig(preset);
        rig.setWeapon(p.weaponId || 'p92');
        rig.root.position.set(p.x, p.y, p.z);
        this.group.add(rig.root);

        const labelCanvas = document.createElement('canvas');
        labelCanvas.width = 256;
        labelCanvas.height = 60;
        const labelTex = new THREE.CanvasTexture(labelCanvas);
        const labelSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false }));
        labelSprite.scale.set(2.1, 0.5, 1);
        labelSprite.position.set(0, 2.18, 0);
        rig.root.add(labelSprite);

        e = {
          id: p.id,
          info: { ...p },
          rig,
          labelSprite,
          labelCanvas,
          labelTex,
          curPos: new THREE.Vector3(p.x, p.y, p.z),
          targetPos: new THREE.Vector3(p.x, p.y, p.z),
          curYaw: p.yaw,
          targetYaw: p.yaw,
          curPitch: p.pitch,
          targetPitch: p.pitch,
          recoilKick: 0,
          lastHp: p.hp,
          lastLabelKey: '',
        };
        this.entities.set(p.id, e);
      } else {
        if (p.hp < e.lastHp) {
          e.rig.playAction('hit_reaction');
        }
        e.lastHp = p.hp;
        e.info = { ...p };
        e.targetPos.set(p.x, p.y, p.z);
        e.targetYaw = p.yaw;
        e.targetPitch = p.pitch;
        if (p.weaponId && p.weaponId !== e.rig.currentWeaponId) {
          e.rig.setWeapon(p.weaponId);
        }
      }

      e.rig.setArmorVisibility(p.armor > 0, false);
      e.labelSprite.visible = p.alive;
      this.drawLabel(e, isMate);
    }

    for (const [id, e] of this.entities) {
      if (!aliveIds.has(id)) {
        this.group.remove(e.rig.root);
        e.rig.dispose();
        e.labelTex.dispose();
        this.entities.delete(id);
      }
    }
  }

  public triggerShot(attackerId: string): THREE.Vector3 | null {
    const e = this.entities.get(attackerId);
    if (!e) return null;
    e.recoilKick = 1.0;
    e.rig.triggerMuzzleFlash();
    e.rig.playAction('shoot');
    return e.rig.getMuzzleWorldPosition(new THREE.Vector3());
  }

  public getAliveCount(): number {
    let n = 0;
    for (const e of this.entities.values()) if (e.info.alive) n++;
    return n;
  }

  public getTeammates(localTeam: number, isSolo: boolean): OnlinePlayerInfo[] {
    if (isSolo) return [];
    const out: OnlinePlayerInfo[] = [];
    for (const e of this.entities.values()) {
      if (e.info.team === localTeam) out.push(e.info);
    }
    return out;
  }

  public findKnockedTeammateNear(pos: THREE.Vector3, localTeam: number, isSolo: boolean, maxDist = 4.0): OnlinePlayerInfo | null {
    if (isSolo) return null;
    let best: OnlinePlayerInfo | null = null;
    let bestD = maxDist;
    for (const e of this.entities.values()) {
      if (!e.info.alive || !e.info.knocked || e.info.team !== localTeam) continue;
      const d = e.curPos.distanceTo(pos);
      if (d < bestD) { bestD = d; best = e.info; }
    }
    return best;
  }

  public raycastShot(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    localTeam: number,
    isSolo: boolean
  ): { hit: boolean; distance: number; id: string; headshot: boolean; limb: boolean; point: THREE.Vector3 } | null {
    let best: { hit: boolean; distance: number; id: string; headshot: boolean; limb: boolean; point: THREE.Vector3 } | null = null;
    let bestD = maxDist;
    for (const e of this.entities.values()) {
      if (!e.info.alive) continue;
      if (!isSolo && e.info.team === localTeam) continue;
      const h = e.info.stance === 'prone' || e.info.knocked ? 0.65 : e.info.stance === 'crouch' ? 1.28 : 1.82;
      const res = rayHitCharacter(origin, dir, bestD, e.curPos, h, 0.58);
      if (res.hit && res.distance < bestD) {
        bestD = res.distance;
        best = { ...res, id: e.id };
      }
    }
    return best;
  }

  public update(dt: number): void {
    const smooth = Math.min(1, dt * 12);
    for (const e of this.entities.values()) {
      // Snap on large teleports (e.g. spawn/aircraft jump), smoothly interpolate otherwise
      if (e.curPos.distanceTo(e.targetPos) > 25) {
        e.curPos.copy(e.targetPos);
      } else {
        e.curPos.lerp(e.targetPos, smooth);
      }
      // Shortest-angle yaw interpolation
      let dy = e.targetYaw - e.curYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      e.curYaw += dy * smooth;
      e.curPitch = THREE.MathUtils.lerp(e.curPitch, e.targetPitch, smooth);
      e.recoilKick = Math.max(0, e.recoilKick - dt * 8);

      e.rig.root.position.copy(e.curPos);
      e.rig.root.rotation.y = e.curYaw;
      e.rig.root.visible = !e.info.inVehicle;
      e.rig.update(dt, {
        moveSpeed: e.info.moveSpeed,
        maxSpeed: 9.8,
        stance: e.info.knocked ? 'prone' : e.info.stance,
        isGrounded: !e.info.isDropping,
        isAiming: e.info.isAiming,
        isDropping: e.info.isDropping,
        hasParachute: e.info.hasParachute,
        inVehicle: e.info.inVehicle,
        reloadProgress: 0,
        recoilKick: e.recoilKick,
        dead: !e.info.alive,
        aimPitch: e.curPitch,
        unarmed: e.info.unarmed || e.info.knocked,
        forwardRatio: e.info.forwardRatio,
        strafeRatio: e.info.strafeRatio,
      });
    }
  }

  public getMinimapEntries(localTeam: number, isSolo: boolean): { x: number; z: number; type: 'player'; color: string }[] {
    if (isSolo) return [];
    const out: { x: number; z: number; type: 'player'; color: string }[] = [];
    for (const e of this.entities.values()) {
      if (!e.info.alive || e.info.team !== localTeam) continue;
      out.push({ x: e.curPos.x, z: e.curPos.z, type: 'player', color: e.info.knocked ? '#f59e0b' : '#22c55e' });
    }
    return out;
  }

  public clear(): void {
    for (const e of this.entities.values()) {
      this.group.remove(e.rig.root);
      e.rig.dispose();
      e.labelTex.dispose();
    }
    this.entities.clear();
  }
}
