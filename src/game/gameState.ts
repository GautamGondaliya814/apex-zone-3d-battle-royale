import {
  GamePhase,
  KillFeedEntry,
  MatchStats,
  NetworkWorldSnapshot,
  WeaponId,
} from './types';

// Central match state manager structured so online multiplayer sync can plug straight in
export class GameStateManager {
  public phase: GamePhase = 'menu';
  public killFeed: KillFeedEntry[] = [];
  public stats: MatchStats = this.createEmptyStats(100);
  public tick = 0;
  private nextKillId = 1;

  public createEmptyStats(totalPlayers: number): MatchStats {
    return {
      alive: totalPlayers,
      total: totalPlayers,
      kills: 0,
      damageDealt: 0,
      matchTime: 0,
      distanceTraveled: 0,
      shotsFired: 0,
      shotsHit: 0,
      placement: totalPlayers,
      causeOfDeath: '',
    };
  }

  public startMatch(totalPlayers: number): void {
    this.phase = 'dropping';
    this.killFeed = [];
    this.stats = this.createEmptyStats(totalPlayers);
    this.tick = 0;
  }

  public pushKill(killer: string, victim: string, weapon: string, isHeadshot: boolean, playerName: string): void {
    const entry: KillFeedEntry = {
      id: this.nextKillId++,
      killer,
      victim,
      weapon,
      isHeadshot,
      isPlayerInvolved: killer === playerName || victim === playerName,
      time: 6.5,
    };
    this.killFeed.unshift(entry);
    if (this.killFeed.length > 5) this.killFeed.pop();
  }

  public updateKillFeed(dt: number): void {
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].time -= dt;
      if (this.killFeed[i].time <= 0) this.killFeed.splice(i, 1);
    }
  }

  // Networking hook: produces a compact world snapshot for future WebSocket/WebRTC multiplayer
  public buildSnapshot(
    player: { name: string; x: number; y: number; z: number; yaw: number; pitch: number; stance: 'stand' | 'crouch' | 'prone'; health: number; armor: number; weaponId: WeaponId; alive: boolean; inVehicleId: number | null },
    zone: { cx: number; cz: number; r: number; ncx: number; ncz: number; nr: number }
  ): NetworkWorldSnapshot {
    this.tick++;
    return {
      tick: this.tick,
      phase: this.phase,
      zoneCenterX: zone.cx,
      zoneCenterZ: zone.cz,
      zoneRadius: zone.r,
      nextZoneCenterX: zone.ncx,
      nextZoneCenterZ: zone.ncz,
      nextZoneRadius: zone.nr,
      players: [{ id: 'local', ...player }],
    };
  }
}
