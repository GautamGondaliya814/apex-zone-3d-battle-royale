import { CHARACTER_PRESETS, DEFAULT_SETTINGS, POIS, SCOPE_CONFIG, WEAPONS, WORLD_HALF, WORLD_SIZE } from './constants';
import { KeyBindings, ScopeType, WeaponId } from './types';
import { GameEngine, HudSnapshot } from './engine';
import {
  ACHIEVEMENT_DEFS,
  COSMETICS_CATALOG,
  DAILY_LOGIN_REWARDS,
  RANK_TIERS,
  RegionCode,
  WEAPON_SKINS,
  WeaponSkinId,
  getRankDivision,
  getRankForRp,
  xpForNextLevel,
  xpForNextSeasonLevel,
} from './progression';
import { LeaderboardScope, MatchType } from './netClient';
import { ReplayCameraMode, ReplayRecord } from './replaySystem';
import { MAP_DEFS, MapId, getMapDef } from './maps';
import { ATTACHMENT_CATALOG, WEAPON_COMPAT } from './attachments';
import { LiveEventConfig } from './worldEvents';
import { getRiverCenterX, getRiverHalfWidth, getTerrainHeight } from './terrain';

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export class GameUI {
  private modal: 'none' | 'settings' | 'characters' | 'controls' | 'lobby' | 'missions' | 'profile' | 'friends' | 'leaderboard' | 'season' | 'report' | 'admin' | 'security' | 'events' | 'confirm_leave' | 'replays' | 'maps' | 'custom_match' | 'tournaments' = 'none';
  private securityTab: 'account' | 'sessions' | '2fa' | 'recovery' | 'appeal' = 'account';
  private adminTab: 'overview' | 'logs' | 'sessions' | 'appeals' | 'backups' | 'events' = 'overview';
  private eventsTab: 'active' | 'seasonal' | 'history' = 'active';
  private tournamentTab: 'browse' | 'create' | 'detail' = 'browse';
  private rewardsTab: 'missions' | 'daily' | 'cosmetics' = 'missions';
  private serverUrlDraft = 'ws://localhost:8081';
  private obsDragging = false;
  private obsLastX = 0;
  private obsLastY = 0;
  private replayDrawer: 'none' | 'highlights' | 'stats' = 'none';
  private settingsTab: 'graphics' | 'audio' | 'controls' = 'graphics';
  private bindingAction: keyof KeyBindings | null = null;
  private mapZoom = 1.0;
  private mapPanX = 0; // world offset
  private mapPanZ = 0;
  private mapDragging = false;
  private mapLastX = 0;
  private mapLastY = 0;
  private lobbyDragging = false;
  private lobbyLastX = 0;
  private lobbyReady = false;
  private dragSlotFrom: number | null = null;
  private minimapRotate = false;
  private activeMarkerType: 'LOCATION' | 'ATTACK' | 'DEFEND' | 'LOOT' | 'DANGER' = 'LOCATION';
  private readonly MARKER_COLORS: Record<'LOCATION' | 'ATTACK' | 'DEFEND' | 'LOOT' | 'DANGER', string> = {
    LOCATION: '#fbbf24',
    ATTACK: '#ef4444',
    DEFEND: '#38bdf8',
    LOOT: '#22c55e',
    DANGER: '#f97316',
  };
  private tipIndex = Math.floor(Math.random() * 6);
  private readonly TIPS = [
    'Use X to switch Third-Person shoulder view for safer corner peeking.',
    'Press B to toggle AUTO / BURST / SINGLE fire modes mid-fight.',
    'Right-click or double-click on the Tactical Map (M) to place a waypoint marker.',
    'In the 3D Lobby, drag with your mouse to inspect your operator from every angle.',
    'Training Ground gives you a full arsenal immediately to dial in ADS and Scope sensitivity.',
    'Pausing during an online match opens local menus only — the server match stays live.',
  ];
  private reportTargetId = '';
  private reportTargetName = '';
  private lastSnap: HudSnapshot | null = null;
  private mapBgCanvas: HTMLCanvasElement;

  constructor(private root: HTMLElement, private engine: GameEngine) {
    this.mapBgCanvas = this.bakeMapBackground();
    // Delegate lock-resume clicks so fast HUD updates never drop the click
    this.root.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('#lock-resume')) {
        document.querySelector<HTMLCanvasElement>('#game-canvas')?.click();
        return;
      }
      // 3D Lobby mouse-drag rotation or Observer Free-Cam mouse drag
      if (
        this.lastSnap?.spectating &&
        this.lastSnap.spectateCamMode === 'free' &&
        target &&
        !target.closest('button, input, select, .modal-card')
      ) {
        this.obsDragging = true;
        this.obsLastX = e.clientX;
        this.obsLastY = e.clientY;
        return;
      }
      if (
        this.lastSnap?.phase === 'menu' &&
        (this.modal === 'none' || this.modal === 'characters') &&
        target &&
        !target.closest('button, input, select, .modal-card, .char-panel')
      ) {
        this.lobbyDragging = true;
        this.lobbyLastX = e.clientX;
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (this.obsDragging && this.lastSnap?.spectating) {
        const dx = e.clientX - this.obsLastX;
        const dy = e.clientY - this.obsLastY;
        this.obsLastX = e.clientX;
        this.obsLastY = e.clientY;
        this.engine.rotateObserverCamera(dx, dy);
      }
      if (this.lobbyDragging && this.lastSnap?.phase === 'menu') {
        const dx = e.clientX - this.lobbyLastX;
        this.lobbyLastX = e.clientX;
        this.engine.rotateLobbyCharacter(dx);
      }
      if (this.mapDragging && this.lastSnap?.mapOpen) {
        const dx = e.clientX - this.mapLastX;
        const dy = e.clientY - this.mapLastY;
        this.mapLastX = e.clientX;
        this.mapLastY = e.clientY;
        const worldPerPx = WORLD_SIZE / (600 * this.mapZoom);
        this.mapPanX = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, this.mapPanX - dx * worldPerPx));
        this.mapPanZ = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, this.mapPanZ - dy * worldPerPx));
        const full = this.root.querySelector('#hud-fullmap') as HTMLCanvasElement | null;
        if (full && this.lastSnap) this.drawMap(full, this.lastSnap, false);
      }
    });
    window.addEventListener('pointerup', () => {
      this.lobbyDragging = false;
      this.mapDragging = false;
      this.obsDragging = false;
    });
  }

  // Pre-render the real island terrain, river, roads, and POIs onto an offscreen canvas for super fast 2D minimap/map drawing
  private bakeMapBackground(): HTMLCanvasElement {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);

    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const wx = (px / size) * WORLD_SIZE - WORLD_HALF;
        const wz = (py / size) * WORLD_SIZE - WORLD_HALF;
        const h = getTerrainHeight(wx, wz);
        const rx = getRiverCenterX(wz);
        const rw = getRiverHalfWidth(wz);
        const idx = (py * size + px) * 4;

        let r = 56, g = 88, b = 46;
        if (Math.abs(wx - rx) < rw || h < -1.1) {
          r = 34; g = 104; b = 136;
        } else if (h > 25) {
          r = 126; g = 128; b = 120;
        } else if (h > 14) {
          r = 96; g = 106; b = 74;
        } else if (h < 0.2) {
          r = 148; g = 136; b = 98;
        } else {
          const shade = Math.max(-18, Math.min(24, h * 1.4));
          r = 68 + shade; g = 98 + shade; b = 52 + shade * 0.7;
        }
        img.data[idx] = r;
        img.data[idx + 1] = g;
        img.data[idx + 2] = b;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Draw main highway network matching terrain.ts on 1120m island
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.58)';
    ctx.lineWidth = 4;
    const toPx = (wx: number) => ((wx + WORLD_HALF) / WORLD_SIZE) * size;
    ctx.beginPath();
    ctx.moveTo(0, toPx(2)); ctx.lineTo(size, toPx(2));
    ctx.moveTo(toPx(-18), 0); ctx.lineTo(toPx(-18), size);
    ctx.moveTo(toPx(-280), toPx(-225)); ctx.lineTo(toPx(280), toPx(-225));
    ctx.moveTo(toPx(-240), toPx(145)); ctx.lineTo(toPx(260), toPx(145));
    ctx.moveTo(toPx(-265), toPx(265)); ctx.lineTo(toPx(265), toPx(265));
    ctx.moveTo(toPx(-215), toPx(-260)); ctx.lineTo(toPx(-215), toPx(280));
    ctx.stroke();

    // Draw POI labels
    ctx.font = 'bold 11px Rajdhani, sans-serif';
    ctx.textAlign = 'center';
    for (const poi of POIS) {
      const px = toPx(poi.x);
      const py = toPx(poi.z);
      ctx.fillStyle = 'rgba(15, 23, 34, 0.65)';
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.fillText(poi.name, px, py - 8);
    }

    return c;
  }

  public render(snap: HudSnapshot): void {
    this.lastSnap = snap;
    if (snap.loadingActive) {
      this.root.innerHTML = `
        <div class="loading-screen">
          <div class="loading-card">
            <div class="brand-kicker">● APEX ZONE — PC EDITION</div>
            <div class="brand-title" style="font-size:64px;margin-bottom:8px;">APEX <span>ZONE</span></div>
            <div style="font-size:13px;letter-spacing:0.14em;color:#cbd5e1;margin-bottom:14px;">${snap.loadStage}</div>
            <div class="loading-bar"><div class="loading-fill" style="width:${Math.max(6, Math.min(100, snap.loadProgress))}%;"></div></div>
            <div style="display:flex;justify-content:space-between;font-size:11px;color:#94a3b8;margin-top:6px;">
              <span>LOADING 3D ASSETS</span><b>${snap.loadProgress}%</b>
            </div>
            <div class="loading-tip"><b>TIP:</b> ${this.TIPS[this.tipIndex % this.TIPS.length]}</div>
            ${snap.modelsError ? `<div style="margin-top:12px;color:#f87171;font-size:12px;">Error: ${snap.modelsError} <button class="btn" style="padding:4px 10px;font-size:11px;margin-left:8px;" onclick="location.reload()">RELOAD</button></div>` : ''}
          </div>
        </div>
      `;
      return;
    }
    if (snap.replayActive) {
      this.renderReplayOverlay(snap);
      return;
    }
    if (snap.spectating && snap.netSpectatingOnline) {
      this.renderSpectatorHud(snap);
      return;
    }
    if (snap.phase === 'menu') {
      this.renderMenu(snap);
    } else if (snap.phase === 'paused') {
      this.renderPause(snap);
    } else if (snap.phase === 'victory' || snap.phase === 'defeat') {
      this.renderResult(snap);
    } else {
      this.renderHud(snap);
    }
  }

  private renderMenu(snap: HudSnapshot): void {
    const s = snap.settings;
    const activeChar = CHARACTER_PRESETS.find((c) => c.id === s.selectedCharacterId) ?? CHARACTER_PRESETS[0];

    if (this.modal === 'characters') {
      const pf = snap.profile;
      this.root.innerHTML = `
        <div class="char-panel" style="max-height:92vh;overflow-y:auto;">
          <div class="modal-header" style="margin-bottom:8px;">
            <div class="modal-title" style="font-size:30px;">LOADOUT &amp; SKINS</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">BACK</button>
          </div>
          <div style="font-size:11px;letter-spacing:0.14em;color:#fbbf24;font-weight:700;margin-bottom:6px;">CHARACTER APPEARANCE</div>
          <div class="char-grid">
            ${CHARACTER_PRESETS.map(
              (c) => `
              <div class="char-card ${c.id === s.selectedCharacterId ? 'selected' : ''}" data-char="${c.id}">
                <div class="char-swatch" style="background:${c.swatch};"></div>
                <div>
                  <div class="char-name">${c.name}</div>
                  <div class="char-role">${c.role}</div>
                  <div class="char-desc">${c.description}</div>
                </div>
              </div>
            `
            ).join('')}
          </div>
          <div style="font-size:11px;letter-spacing:0.14em;color:#38bdf8;font-weight:700;margin:12px 0 6px;">WEAPON FINISH SKINS &nbsp;•&nbsp; BP: ${pf.bp}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:12px;">
            ${WEAPON_SKINS.map((sk) => {
              const unlocked = pf.unlockedSkins.includes(sk.id);
              const equipped = pf.equippedSkin === sk.id;
              return `
                <button class="btn" data-skin="${sk.id}" style="padding:7px 9px;font-size:12px;display:flex;align-items:center;gap:8px;justify-content:space-between;border-color:${equipped ? '#f59e0b' : 'rgba(255,255,255,0.12)'};">
                  <span style="display:flex;align-items:center;gap:6px;"><span style="width:12px;height:12px;background:${sk.swatch};display:inline-block;border:1px solid #fff3;"></span>${sk.name}</span>
                  <span style="font-size:10px;color:${equipped ? '#fbbf24' : unlocked ? '#22c55e' : '#94a3b8'};">${equipped ? 'ON' : unlocked ? 'EQUIP' : `${sk.bpCost} BP`}</span>
                </button>
              `;
            }).join('')}
          </div>
          <button class="btn btn-primary" style="width:100%;" id="btn-play-now">DEPLOY AS ${activeChar.name}</button>
        </div>
      `;
      this.root.querySelectorAll('.char-card').forEach((el) => {
        el.addEventListener('click', () => {
          this.engine.updateSettings({ selectedCharacterId: (el as HTMLElement).dataset.char! });
        });
      });
      this.root.querySelectorAll('[data-skin]').forEach((el) => {
        el.addEventListener('click', () => {
          this.engine.selectWeaponSkin((el as HTMLElement).dataset.skin as WeaponSkinId);
        });
      });
      this.root.querySelectorAll('[data-mappick]').forEach((el) => {
      el.addEventListener('click', () => {
        this.engine.setMap((el as HTMLElement).dataset.mappick as MapId);
        this.modal = 'none';
        if (this.lastSnap) this.renderMenu(this.lastSnap);
      });
    });
    this.root.querySelectorAll('[data-repwatch]').forEach((el) => {
      el.addEventListener('click', () => {
        this.modal = 'none';
        this.engine.openReplay((el as HTMLElement).dataset.repwatch!);
      });
    });
    this.root.querySelectorAll('[data-repdel]').forEach((el) => {
      el.addEventListener('click', () => {
        this.engine.deleteReplay((el as HTMLElement).dataset.repdel!);
      });
    });
    this.root.querySelector('#btn-close-modal')?.addEventListener('click', () => {
        this.modal = 'none';
        this.engine.setCharacterPreview(false);
        this.renderMenu(this.lastSnap!);
      });
      this.root.querySelector('#btn-play-now')?.addEventListener('click', () => {
        this.modal = 'none';
        this.engine.startMatch();
      });
      return;
    }

    const pf = snap.profile;
    const xpNeed = xpForNextLevel(pf.level);
    const xpPct = Math.min(100, Math.round((pf.xp / xpNeed) * 100));
    const claimableCount = pf.missions.filter((m) => !m.claimed && m.progress >= m.goal).length;

    this.root.innerHTML = `
      <div class="menu-screen">
        <div class="brand-block">
          <div class="menu-brand-col">
            <div style="display:flex;align-items:center;gap:12px;background:rgba(15,23,42,0.82);border-left:3px solid #f59e0b;padding:8px 14px;margin-bottom:14px;max-width:340px;">
              <div style="width:38px;height:38px;border-radius:4px;background:linear-gradient(135deg,#f59e0b,#b45309);display:flex;align-items:center;justify-content:center;font-family:'Teko',sans-serif;font-size:22px;font-weight:700;color:#0f172a;">L${pf.level}</div>
              <div style="flex:1;">
                <div style="display:flex;justify-content:space-between;font-size:13px;"><b>${s.playerName}</b><span style="color:#fbbf24;">${pf.bp} BP</span></div>
                <div style="font-size:10px;color:#94a3b8;">${pf.playerId} • XP ${pf.xp}/${xpNeed}</div>
                <div style="height:4px;background:rgba(255,255,255,0.14);margin-top:3px;"><div style="height:100%;width:${xpPct}%;background:#f59e0b;"></div></div>
              </div>
            </div>

            <div class="brand-kicker">● REALISTIC 3D BATTLE ROYALE • <span style="color:${getRankForRp(pf.rp).color};">${getRankForRp(pf.rp).name.toUpperCase()} (${pf.rp} RP)</span></div>
            <div class="brand-title">APEX <span>ZONE</span></div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 12px;">
              ${(['solo', 'duo', 'squad'] as const).map((m) => `<button class="btn" data-lmode="${m}" style="padding:4px 12px;font-size:12px;background:${snap.lobbyMode === m ? 'rgba(245,158,11,0.28)' : 'rgba(15,23,42,0.75)'};border-color:${snap.lobbyMode === m ? '#f59e0b' : 'rgba(255,255,255,0.15)'};">${m.toUpperCase()}</button>`).join('')}
              <span style="width:10px;"></span>
              ${(['casual', 'ranked'] as const).map((mt) => `<button class="btn" data-mtype="${mt}" style="padding:4px 12px;font-size:12px;background:${snap.lobbyMatchType === mt ? (mt === 'ranked' ? 'rgba(244,63,94,0.3)' : 'rgba(56,189,248,0.25)') : 'rgba(15,23,42,0.75)'};border-color:${snap.lobbyMatchType === mt ? (mt === 'ranked' ? '#f43f5e' : '#38bdf8') : 'rgba(255,255,255,0.15)'};">${mt.toUpperCase()}</button>`).join('')}
            </div>
          </div>

          <div class="menu-actions" style="max-width:320px;gap:7px;margin-top:14px;">
            <button class="btn btn-primary" id="btn-play" style="padding:12px 22px;font-size:21px;">▶ PLAY (${snap.lobbyMatchType.toUpperCase()} • ${snap.lobbyMode.toUpperCase()})</button>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
              <button class="btn" id="btn-ranked-go" style="padding:8px 10px;font-size:13px;border-color:#f43f5e;">RANKED MATCH</button>
              <button class="btn" id="btn-casual-go" style="padding:8px 10px;font-size:13px;border-color:#38bdf8;">CASUAL MATCH</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
              <button class="btn" id="btn-tdm" style="padding:8px 10px;font-size:12px;border-color:#0ea5e9;">TEAM DEATHMATCH</button>
              <button class="btn" id="btn-training" style="padding:8px 10px;font-size:12px;border-color:#22c55e;">TRAINING GROUND</button>
            </div>
            <button class="btn" id="btn-maps" style="padding:8px 12px;font-size:13px;border-color:${getMapDef(snap.selectedMapId).accentColor};">MAP: ${getMapDef(snap.selectedMapId).name}</button>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
              <button class="btn" id="btn-chars" style="padding:8px 10px;font-size:13px;">INVENTORY (${activeChar.name})</button>
              <button class="btn" id="btn-profile" style="padding:8px 10px;font-size:13px;">PROFILE</button>
              <button class="btn" id="btn-leaderboard" style="padding:8px 10px;font-size:13px;">LEADERBOARD</button>
              <button class="btn" id="btn-season" style="padding:8px 10px;font-size:13px;">SEASON</button>
              <button class="btn" id="btn-missions" style="padding:8px 10px;font-size:13px;">MISSIONS ${claimableCount > 0 ? `<b style="color:#22c55e;">(${claimableCount})</b>` : ''}</button>
              <button class="btn" id="btn-friends" style="padding:8px 10px;font-size:13px;">FRIENDS</button>
              <button class="btn" id="btn-lobby" style="padding:8px 10px;font-size:13px;">ONLINE LOBBY</button>
              <button class="btn" id="btn-custom-match" style="padding:8px 10px;font-size:13px;border-color:#a855f7;">CUSTOM MATCH</button>
              <button class="btn" id="btn-tournaments" style="padding:8px 10px;font-size:13px;border-color:#fbbf24;">TOURNAMENTS</button>
              <button class="btn" id="btn-events" style="padding:8px 10px;font-size:13px;border-color:#22c55e;">EVENTS ${snap.liveEvents.active.length > 0 ? `<b style="color:#4ade80;">(${snap.liveEvents.active.length})</b>` : ''}</button>
              <button class="btn" id="btn-replays" style="padding:8px 10px;font-size:13px;">REPLAYS (${snap.savedReplays.length})</button>
              <button class="btn" id="btn-settings" style="padding:8px 10px;font-size:13px;">SETTINGS</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
              <button class="btn" id="btn-fullscreen" style="padding:7px 10px;font-size:12px;">${snap.fullscreenActive ? 'EXIT FULLSCREEN' : 'FULLSCREEN'}</button>
              <button class="btn btn-danger" id="btn-logout" style="padding:7px 10px;font-size:12px;">EXIT / LOGOUT</button>
            </div>
          </div>
        </div>

        <div class="menu-footer">
          <div class="menu-pills">
            <div class="pill">CHARACTERS <b>${snap.modelsError ? 'LOAD ERROR' : snap.modelsLoaded ? 'HD HUMAN' : 'LOADING...'}</b></div>
            <div class="pill">PLAYERS <b>${s.matchSize}</b></div>
            <div class="pill">QUALITY <b>${s.quality.toUpperCase()}</b></div>
            <div class="pill">WEATHER <b>${s.weather.toUpperCase()}</b></div>
            <div class="pill">VIEW <b>${s.cameraMode.toUpperCase()}</b></div>
          </div>
          <div class="pill">DRAG SCREEN TO ROTATE 3D CHARACTER • ${snap.netConnected ? `ONLINE: ${snap.netRoomId}` : 'SINGLEPLAYER READY'}</div>
        </div>
      </div>
      ${this.modal === 'settings' ? this.settingsModalHtml(s) : ''}
      ${this.modal === 'controls' ? this.controlsModalHtml() : ''}
      ${this.modal === 'lobby' ? this.lobbyModalHtml(snap) : ''}
      ${this.modal === 'missions' ? this.missionsModalHtml(snap) : ''}
      ${this.modal === 'profile' ? this.profileModalHtml(snap) : ''}
      ${this.modal === 'friends' ? this.friendsModalHtml(snap) : ''}
      ${this.modal === 'leaderboard' ? this.leaderboardModalHtml(snap) : ''}
      ${this.modal === 'season' ? this.seasonModalHtml(snap) : ''}
      ${this.modal === 'report' ? this.reportModalHtml(snap) : ''}
      ${this.modal === 'admin' ? this.adminModalHtml(snap) : ''}
      ${this.modal === 'security' ? this.securityModalHtml(snap) : ''}
      ${this.modal === 'events' ? this.eventsModalHtml(snap) : ''}
      ${this.modal === 'replays' ? this.replaysModalHtml(snap) : ''}
      ${this.modal === 'maps' ? this.mapsModalHtml(snap) : ''}
      ${this.modal === 'custom_match' ? this.customMatchModalHtml(snap) : ''}
      ${this.modal === 'tournaments' ? this.tournamentsModalHtml(snap) : ''}
    `;

    this.root.querySelectorAll('[data-lmode]').forEach((el) => {
      el.addEventListener('click', () => this.engine.setLobbyMode((el as HTMLElement).dataset.lmode as 'solo' | 'duo' | 'squad'));
    });
    this.root.querySelectorAll('[data-mtype]').forEach((el) => {
      el.addEventListener('click', () => this.engine.setLobbyMatchType((el as HTMLElement).dataset.mtype as MatchType));
    });
    this.root.querySelector('#btn-play')?.addEventListener('click', () => this.engine.startMatch());
    this.root.querySelector('#btn-ranked-go')?.addEventListener('click', () => {
      this.engine.setLobbyMatchType('ranked');
      this.modal = 'lobby';
      this.renderMenu(this.lastSnap!);
    });
    this.root.querySelector('#btn-casual-go')?.addEventListener('click', () => {
      this.engine.setLobbyMatchType('casual');
      this.engine.startMatch();
    });
    this.root.querySelector('#btn-tdm')?.addEventListener('click', () => this.engine.startTeamDeathmatch());
    this.root.querySelector('#btn-training')?.addEventListener('click', () => this.engine.startTrainingGround());
    this.root.querySelector('#btn-maps')?.addEventListener('click', () => { this.modal = 'maps'; this.renderMenu(this.lastSnap!); });
    this.root.querySelector('#btn-fullscreen')?.addEventListener('click', () => this.engine.toggleFullscreen());
    this.root.querySelector('#btn-logout')?.addEventListener('click', () => this.engine.logoutOrExit());
    this.root.querySelector('#btn-chars')?.addEventListener('click', () => {
      this.modal = 'characters';
      this.engine.setCharacterPreview(true);
      this.renderMenu(this.lastSnap!);
    });
    this.root.querySelector('#btn-leaderboard')?.addEventListener('click', () => {
      this.modal = 'leaderboard';
      this.engine.requestLeaderboard(snap.netLeaderboardScope, snap.profile.region);
      this.renderMenu(this.lastSnap!);
    });
    this.root.querySelector('#btn-season')?.addEventListener('click', () => {
      this.modal = 'season';
      this.engine.requestSeasonInfo();
      this.renderMenu(this.lastSnap!);
    });
    this.root.querySelector('#btn-missions')?.addEventListener('click', () => { this.modal = 'missions'; this.renderMenu(this.lastSnap!); });
    this.root.querySelector('#btn-profile')?.addEventListener('click', () => { this.modal = 'profile'; this.renderMenu(this.lastSnap!); });
    this.root.querySelector('#btn-friends')?.addEventListener('click', () => { this.modal = 'friends'; this.renderMenu(this.lastSnap!); });
    this.root.querySelector('#btn-lobby')?.addEventListener('click', () => { this.modal = 'lobby'; this.renderMenu(this.lastSnap!); });
    this.root.querySelector('#btn-custom-match')?.addEventListener('click', () => {
      this.modal = 'custom_match';
      this.engine.refreshCustomRooms(this.serverUrlDraft);
      this.renderMenu(this.lastSnap!);
    });
    this.root.querySelector('#btn-tournaments')?.addEventListener('click', () => {
      this.modal = 'tournaments';
      this.tournamentTab = 'browse';
      this.engine.refreshTournaments(this.serverUrlDraft);
      this.renderMenu(this.lastSnap!);
    });
    this.root.querySelector('#btn-replays')?.addEventListener('click', () => { this.modal = 'replays'; this.renderMenu(this.lastSnap!); });
    this.root.querySelector('#btn-settings')?.addEventListener('click', () => { this.modal = 'settings'; this.renderMenu(this.lastSnap!); });
    this.root.querySelector('#btn-controls')?.addEventListener('click', () => { this.modal = 'controls'; this.renderMenu(this.lastSnap!); });
    this.bindModalEvents();
  }

  private missionsModalHtml(snap: HudSnapshot): string {
    const pf = snap.profile;
    const dl = pf.dailyLogin || { streak: 0, lastClaimDay: '' };
    const todayIso = new Date().toISOString().slice(0, 10);
    const yestIso = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const claimedToday = dl.lastClaimDay === todayIso;
    const activeStreak = dl.lastClaimDay === todayIso || dl.lastClaimDay === yestIso ? dl.streak : 0;
    const activeDay = claimedToday ? ((activeStreak - 1) % 7) + 1 : (activeStreak % 7) + 1;

    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(760px,95vw);max-height:88vh;overflow-y:auto;">
          <div class="modal-header">
            <div class="modal-title">PROGRESSION &amp; REWARDS</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
            <button class="btn ${this.rewardsTab === 'missions' ? 'btn-primary' : ''}" data-rewtab="missions" style="padding:6px 14px;font-size:12px;">MISSIONS</button>
            <button class="btn ${this.rewardsTab === 'daily' ? 'btn-primary' : ''}" data-rewtab="daily" style="padding:6px 14px;font-size:12px;">7-DAY LOGIN ${!claimedToday ? '<b style="color:#22c55e;">●</b>' : ''}</button>
            <button class="btn ${this.rewardsTab === 'cosmetics' ? 'btn-primary' : ''}" data-rewtab="cosmetics" style="padding:6px 14px;font-size:12px;">ACHIEVEMENTS &amp; COSMETICS</button>
          </div>

          ${this.rewardsTab === 'missions' ? `
            <div style="font-size:11px;color:#94a3b8;margin-bottom:8px;">Daily &amp; weekly missions reset automatically on UTC server time. Duplicate claims are blocked.</div>
            ${pf.missions.map((m) => {
              const pct = Math.min(100, Math.round((m.progress / m.goal) * 100));
              const ready = !m.claimed && m.progress >= m.goal;
              return `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;background:rgba(30,41,59,0.68);border-left:3px solid ${m.claimed ? '#64748b' : ready ? '#22c55e' : '#f59e0b'};margin-bottom:8px;">
                  <div style="flex:1;">
                    <div style="font-size:10px;letter-spacing:0.14em;color:#94a3b8;">${m.kind.toUpperCase()} • +${m.rewardXp} XP • +${m.rewardBp} BP</div>
                    <div style="font-size:15px;font-weight:700;">${m.title} (${m.progress}/${m.goal})</div>
                    <div style="height:5px;background:rgba(255,255,255,0.12);margin-top:4px;"><div style="height:100%;width:${pct}%;background:${ready ? '#22c55e' : '#f59e0b'};"></div></div>
                  </div>
                  <button class="btn ${ready ? 'btn-primary' : ''}" data-claim="${m.id}" ${!ready ? 'disabled' : ''} style="padding:6px 12px;font-size:12px;opacity:${m.claimed ? 0.5 : 1};">${m.claimed ? 'CLAIMED' : ready ? 'CLAIM' : `${pct}%`}</button>
                </div>
              `;
            }).join('')}
          ` : this.rewardsTab === 'daily' ? `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:rgba(15,23,42,0.75);border-left:3px solid #fbbf24;margin-bottom:12px;font-size:13px;">
              <span>Current Streak: <b style="color:#fbbf24;">${activeStreak} Day${activeStreak === 1 ? '' : 's'}</b></span>
              <button class="btn ${!claimedToday ? 'btn-primary' : ''}" id="btn-claim-daily" ${claimedToday ? 'disabled' : ''} style="padding:6px 16px;font-size:12px;">
                ${claimedToday ? 'CLAIMED TODAY' : `CLAIM DAY ${activeDay}`}
              </button>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(135px,1fr));gap:8px;">
              ${DAILY_LOGIN_REWARDS.map((r) => {
                const isDone = claimedToday ? r.day <= activeDay : r.day < activeDay;
                const isToday = !claimedToday && r.day === activeDay;
                const cosName = r.cosmeticId ? COSMETICS_CATALOG.find((c) => c.id === r.cosmeticId)?.name || '' : '';
                return `
                  <div style="padding:10px;background:${isToday ? 'rgba(245,158,11,0.22)' : 'rgba(30,41,59,0.68)'};border:1px solid ${isToday ? '#fbbf24' : isDone ? '#22c55e' : 'rgba(255,255,255,0.12)'};text-align:center;font-size:12px;">
                    <b style="color:${isToday ? '#fbbf24' : isDone ? '#22c55e' : '#cbd5e1'};">${r.label}</b>
                    <div style="margin:6px 0;font-size:11px;">+${r.bp} BP<br/>+${r.xp} XP</div>
                    ${cosName ? `<div style="font-size:10px;color:#38bdf8;font-weight:700;">★ ${cosName}</div>` : ''}
                    <div style="font-size:10px;margin-top:4px;color:${isDone ? '#22c55e' : isToday ? '#fbbf24' : '#64748b'};">${isDone ? '✓ CLAIMED' : isToday ? 'AVAILABLE' : 'LOCKED'}</div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <div style="font-size:12px;color:#fbbf24;font-weight:700;letter-spacing:0.12em;margin-bottom:6px;">ACHIEVEMENT GALLERY (${pf.achievements.length}/${ACHIEVEMENT_DEFS.length})</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:6px;margin-bottom:14px;">
              ${ACHIEVEMENT_DEFS.map((a) => {
                const got = pf.achievements.includes(a.id);
                return `
                  <div style="padding:8px 10px;background:${got ? 'rgba(245,158,11,0.16)' : 'rgba(15,23,42,0.58)'};border-left:3px solid ${got ? '#fbbf24' : '#475569'};font-size:11px;">
                    <b style="color:${got ? '#fde68a' : '#94a3b8'};">${got ? '★ ' : '○ '}${a.id}</b>
                    <div style="color:#cbd5e1;font-size:10px;">${a.desc}</div>
                  </div>
                `;
              }).join('')}
            </div>
            <div style="font-size:12px;color:#38bdf8;font-weight:700;letter-spacing:0.12em;margin-bottom:6px;">TITLES, FRAMES, PARACHUTES, EMOTES &amp; VICTORY ANIMS (${pf.bp} BP)</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:6px;">
              ${COSMETICS_CATALOG.map((c) => {
                const unlocked = pf.unlockedCosmetics.includes(c.id);
                const equipped = [pf.equippedTitle, pf.equippedFrame, pf.equippedParachute, pf.equippedEmote, pf.equippedVictoryAnim].includes(c.id);
                return `
                  <div style="padding:8px;background:rgba(30,41,59,0.68);border-top:2px solid ${c.accent};font-size:11px;display:flex;flex-direction:column;gap:4px;">
                    <div style="display:flex;justify-content:space-between;"><b>${c.name}</b><span style="color:#94a3b8;font-size:10px;">${c.kind.toUpperCase()}</span></div>
                    <button class="btn ${equipped ? 'btn-primary' : ''}" data-cosmetic="${c.id}" style="padding:4px 8px;font-size:10px;">
                      ${equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : `${c.bpCost} BP / LV.${c.unlockLevel}`}
                    </button>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      </div>
    `;
  }

  private profileModalHtml(snap: HudSnapshot): string {
    const pf = snap.profile;
    const winRate = pf.matches > 0 ? Math.round((pf.wins / pf.matches) * 100) : 0;
    const avgDmg = pf.matches > 0 ? Math.round(pf.totalDamage / pf.matches) : 0;
    const avgPlace = pf.matches > 0 ? (pf.placementSum / pf.matches).toFixed(1) : '—';
    const xpNeed = xpForNextLevel(pf.level);
    const sNeed = xpForNextSeasonLevel(pf.seasonLevel || 1);
    const titleObj = COSMETICS_CATALOG.find((c) => c.id === pf.equippedTitle);
    const frameObj = COSMETICS_CATALOG.find((c) => c.id === pf.equippedFrame);
    const favEntries = Object.entries(pf.weaponKills || {}).sort((a, b) => b[1] - a[1]);
    const favWep = favEntries.length > 0 ? `${favEntries[0][0].toUpperCase()} (${favEntries[0][1]}K)` : '—';
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(720px,95vw);max-height:88vh;overflow-y:auto;border-color:${frameObj?.accent || '#f59e0b'};">
          <div class="modal-header">
            <div>
              <div class="modal-title">${snap.settings.playerName}</div>
              <div style="font-size:11px;color:${titleObj?.accent || '#fbbf24'};letter-spacing:0.14em;font-weight:700;">${(titleObj?.name || 'SURVIVOR').toUpperCase()} • ${pf.playerId} • ${pf.region}</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;">
              <button class="btn" style="padding:6px 12px;font-size:12px;border-color:#38bdf8;color:#7dd3fc;" id="btn-open-security">SECURITY</button>
              <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px;">
            <div style="padding:8px 10px;background:rgba(15,23,42,0.72);border-left:3px solid #f59e0b;">
              <div style="display:flex;justify-content:space-between;font-size:11px;"><b>LEVEL ${pf.level}/100</b><span>${pf.xp}/${xpNeed} XP</span></div>
              <div style="height:5px;background:rgba(255,255,255,0.12);margin-top:4px;"><div style="height:100%;width:${Math.min(100, Math.round((pf.xp / xpNeed) * 100))}%;background:#f59e0b;"></div></div>
            </div>
            <div style="padding:8px 10px;background:rgba(15,23,42,0.72);border-left:3px solid #38bdf8;">
              <div style="display:flex;justify-content:space-between;font-size:11px;"><b>SEASON LV.${pf.seasonLevel || 1}/50</b><span>${pf.seasonXp || 0}/${sNeed} XP</span></div>
              <div style="height:5px;background:rgba(255,255,255,0.12);margin-top:4px;"><div style="height:100%;width:${Math.min(100, Math.round(((pf.seasonXp || 0) / sNeed) * 100))}%;background:#38bdf8;"></div></div>
            </div>
          </div>
          <div class="result-stats" style="margin:0 0 14px;grid-template-columns:repeat(4,1fr);">
            <div class="r-stat"><b>${pf.matches}</b><span>Matches</span></div>
            <div class="r-stat"><b>${pf.wins}</b><span>Wins</span></div>
            <div class="r-stat"><b>${winRate}%</b><span>Win Rate</span></div>
            <div class="r-stat"><b>#${avgPlace}</b><span>Avg Place</span></div>
            <div class="r-stat"><b>${pf.kills}</b><span>Kills</span></div>
            <div class="r-stat"><b>${pf.assists || 0}</b><span>Assists</span></div>
            <div class="r-stat"><b>${pf.deaths || 0}</b><span>Deaths</span></div>
            <div class="r-stat"><b>${pf.headshots || 0}</b><span>Headshots</span></div>
            <div class="r-stat"><b>${avgDmg}</b><span>Avg DMG</span></div>
            <div class="r-stat"><b>${formatTime(pf.totalSurvivedSec || 0)}</b><span>Survived</span></div>
            <div class="r-stat"><b>${pf.bp}</b><span>BP</span></div>
            <div class="r-stat"><b style="font-size:20px;">${favWep}</b><span>Fav Weapon</span></div>
            <div class="r-stat"><b>${((pf.kills || 0) / Math.max(1, pf.deaths || 0)).toFixed(2)}</b><span>K/D Ratio</span></div>
            <div class="r-stat"><b>${pf.kills > 0 ? Math.round(((pf.headshots || 0) / pf.kills) * 100) : 0}%</b><span>Headshot %</span></div>
            <div class="r-stat"><b>${formatTime(pf.matches > 0 ? (pf.totalSurvivedSec || 0) / pf.matches : 0)}</b><span>Avg Survive</span></div>
            <div class="r-stat"><b style="font-size:16px;color:${getRankDivision(pf.peakRp).tier.color};">${getRankDivision(pf.peakRp).label}</b><span>Peak Division</span></div>
          </div>
          <div style="font-size:12px;color:#38bdf8;font-weight:700;letter-spacing:0.12em;margin-bottom:6px;">RECENT MATCH HISTORY</div>
          ${pf.matchHistory.length > 0 ? pf.matchHistory.map((h) => `
            <div style="display:flex;justify-content:space-between;padding:6px 10px;background:rgba(30,41,59,0.55);margin-bottom:4px;font-size:12px;">
              <span><b>#${h.placement}/${h.total}</b> • ${h.date}</span>
              <span>${h.kills} K • ${h.damage} DMG • ${formatTime(h.survivedSec)} • <b style="color:#fbbf24;">+${h.xpEarned} XP</b></span>
            </div>
          `).join('') : '<div style="color:#94a3b8;font-size:13px;">No matches played yet.</div>'}
        </div>
      </div>
    `;
  }

  private friendsModalHtml(snap: HudSnapshot): string {
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(540px,94vw);">
          <div class="modal-header">
            <div class="modal-title">FRIENDS &amp; SQUAD INVITES</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="padding:10px 12px;background:rgba(30,41,59,0.75);border-left:3px solid ${snap.netConnected ? '#22c55e' : '#f59e0b'};font-size:13px;margin-bottom:12px;">
            ${snap.netConnected ? `Connected to room <b>${snap.netRoomId}</b> — share this code with friends to join your squad!` : 'Offline: Start <code>cd server && npm install && npm start</code> and connect in <b>ONLINE LOBBY</b> to search friends, send requests, and invite players to rooms.'}
          </div>
          <div class="field">
            <label>Your Shareable Player ID</label>
            <input type="text" readonly value="${snap.profile.playerId} (${snap.settings.playerName})" />
          </div>
          <div class="field" style="margin-top:8px;">
            <label>Add Friend by Player ID (Server-Verified)</label>
            <div style="display:flex;gap:6px;">
              <input type="text" id="inp-add-friend" placeholder="AZ-123456" />
              <button class="btn btn-primary" style="padding:6px 14px;" id="btn-add-friend">ADD</button>
            </div>
          </div>
          ${snap.netConnected && snap.netRoomId ? `
            <div style="margin-top:12px;padding:10px;background:rgba(15,23,42,0.7);font-size:13px;">
              <b>Players Currently in Your Room (${snap.netPlayers.length}):</b>
              ${snap.netPlayers.map((p) => `<div style="padding:4px 0;">• ${p.name} [${p.rank ?? 'Bronze'}] (Team ${p.team}) ${p.isHost ? '<span style="color:#f59e0b;">[HOST]</span>' : ''}</div>`).join('')}
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  private leaderboardModalHtml(snap: HudSnapshot): string {
    const scopes: LeaderboardScope[] = ['global', 'regional', 'friends', 'weekly', 'seasonal'];
    const regions: RegionCode[] = ['NA', 'EU', 'APAC', 'SA', 'ME'];
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(720px,95vw);max-height:88vh;overflow-y:auto;">
          <div class="modal-header">
            <div class="modal-title">COMPETITIVE LEADERBOARD</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;align-items:center;">
            ${scopes.map((sc) => `<button class="btn ${snap.netLeaderboardScope === sc ? 'btn-primary' : ''}" data-lbscope="${sc}" style="padding:5px 11px;font-size:12px;">${sc.toUpperCase()}</button>`).join('')}
            <select id="lb-region" style="margin-left:auto;background:#0f172a;color:#f8fafc;border:1px solid #475569;padding:4px 8px;">
              ${regions.map((rg) => `<option value="${rg}" ${snap.netLeaderboardRegion === rg ? 'selected' : ''}>${rg}</option>`).join('')}
            </select>
          </div>
          ${snap.netLeaderboardRows.length === 0 ? `
            <div style="padding:20px;text-align:center;color:#94a3b8;font-size:13px;background:rgba(15,23,42,0.55);">
              No verified entries yet for <b>${snap.netLeaderboardScope.toUpperCase()}</b>.<br/>
              Run <code>cd server && npm install && npm start</code> and finish Ranked matches to populate the server leaderboard.
            </div>
          ` : `
            <div style="display:grid;grid-template-columns:46px 1fr 100px 80px 60px 60px;gap:6px;padding:6px 8px;font-size:11px;color:#94a3b8;border-bottom:1px solid rgba(255,255,255,0.12);">
              <span>#</span><span>PLAYER</span><span>RANK</span><span>POINTS</span><span>WINS</span><span>KILLS</span>
            </div>
            ${snap.netLeaderboardRows.map((r) => `
              <div style="display:grid;grid-template-columns:46px 1fr 100px 80px 60px 60px;gap:6px;padding:7px 8px;font-size:13px;background:rgba(30,41,59,0.55);margin-top:4px;align-items:center;">
                <b style="color:#fbbf24;">#${r.position}</b>
                <span><b>${r.name}</b> <span style="font-size:11px;color:#64748b;">(${r.region})</span></span>
                <span style="color:${r.rankColor};font-weight:700;">${r.rank}</span>
                <b>${r.points}</b>
                <span>${r.wins}</span>
                <span>${r.kills}</span>
              </div>
            `).join('')}
          `}
        </div>
      </div>
    `;
  }

  private seasonModalHtml(snap: HudSnapshot): string {
    const info = snap.netSeasonInfo;
    const peakTier = getRankForRp(snap.profile.peakRp);
    const curDiv = getRankDivision(snap.profile.rp);
    const curTier = curDiv.tier;
    const rankOrder = RANK_TIERS.map((r) => r.id);
    const daysLeft = info ? Math.max(0, Math.ceil((info.season.endsAt - Date.now()) / 86400000)) : 30;
    const startStr = info ? new Date(info.season.startedAt).toISOString().slice(0, 10) : '—';
    const endStr = info ? new Date(info.season.endsAt).toISOString().slice(0, 10) : '—';
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(720px,95vw);max-height:88vh;overflow-y:auto;">
          <div class="modal-header">
            <div class="modal-title">${info ? info.season.name : 'SEASON 1: IRON HORIZON'}</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="padding:10px 12px;background:rgba(15,23,42,0.78);border-left:3px solid ${curTier.color};margin-bottom:12px;font-size:13px;">
            <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
              <span>Current: <b style="color:${curTier.color};">${curDiv.label.toUpperCase()} (${snap.profile.rp} RP)</b> • Peak: <b>${getRankDivision(snap.profile.peakRp).label}</b></span>
              <span style="color:#fbbf24;">${daysLeft} DAYS LEFT (${startStr} → ${endStr})</span>
            </div>
            <div style="height:6px;background:rgba(255,255,255,0.12);margin-top:6px;"><div style="height:100%;width:${curDiv.pct}%;background:${curTier.color};"></div></div>
            <div style="font-size:11px;color:#94a3b8;margin-top:3px;">${curDiv.rpToNext > 0 ? `${curDiv.rpToNext} RP to ${curDiv.nextLabel}` : 'Top Competitive Division Reached!'}</div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;">
            ${RANK_TIERS.map((r) => {
              const reached = rankOrder.indexOf(r.id) <= rankOrder.indexOf(peakTier.id);
              const claimed = !!info && info.claimedRewards.includes(`${info.season.id}:${r.id}`);
              const rew = info?.season.rewards?.[r.id] || { bp: 0, xp: 0, badge: '' };
              return `
                <div style="padding:9px;background:rgba(30,41,59,0.65);border-top:3px solid ${r.color};font-size:12px;">
                  <b style="color:${r.color};">${r.name.toUpperCase()}</b>
                  <div style="font-size:10px;color:#94a3b8;">${r.minRp}+ RP</div>
                  <div style="margin:5px 0;font-size:11px;">+${rew.bp} BP • +${rew.xp} XP</div>
                  <button class="btn ${reached && !claimed && snap.netConnected ? 'btn-primary' : ''}" data-sclaim="${r.id}" ${!reached || claimed || !snap.netConnected ? 'disabled' : ''} style="width:100%;padding:4px;font-size:11px;">
                    ${claimed ? 'CLAIMED' : reached ? (snap.netConnected ? 'CLAIM' : 'ONLINE ONLY') : 'LOCKED'}
                  </button>
                </div>
              `;
            }).join('')}
          </div>
          ${info && info.history.length > 0 ? `
            <div style="margin-top:14px;font-size:12px;color:#38bdf8;font-weight:700;">PREVIOUS SEASONS</div>
            ${info.history.map((h) => `<div style="font-size:12px;padding:6px 8px;background:rgba(15,23,42,0.55);margin-top:4px;"><b>${h.name}</b> — Top: ${h.standings?.[0]?.name || '—'} (${h.standings?.[0]?.finalRp ?? 0} RP)</div>`).join('')}
          ` : ''}
        </div>
      </div>
    `;
  }

  private reportModalHtml(snap: HudSnapshot): string {
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(480px,94vw);">
          <div class="modal-header">
            <div class="modal-title">REPORT PLAYER</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div class="field">
            <label>Target Player ID</label>
            <input type="text" id="rep-target-id" value="${this.reportTargetId}" placeholder="AZ-123456" />
          </div>
          <div class="field" style="margin-top:8px;">
            <label>Target Name</label>
            <input type="text" id="rep-target-name" value="${this.reportTargetName}" placeholder="Callsign" />
          </div>
          <div class="field" style="margin-top:8px;">
            <label>Reason</label>
            <select id="rep-reason">
              <option value="cheating">Cheating / Suspicious Play</option>
              <option value="speedhack">Speedhack / Teleport</option>
              <option value="aimbot">Aimbot / Impossible Hits</option>
              <option value="exploit">Ammo / Weapon / Loot Exploit</option>
              <option value="teaming">Unfair Teaming</option>
              <option value="harassment">Harassment</option>
            </select>
          </div>
          <div class="field" style="margin-top:8px;">
            <label>Details (optional)</label>
            <input type="text" id="rep-notes" maxlength="200" placeholder="Describe what happened..." />
          </div>
          <div style="font-size:11px;color:#94a3b8;margin-top:8px;">Reports are logged server-side for review. No player is permanently banned from a single report. ${snap.netConnected ? '' : '<b>(Requires online server connection)</b>'}</div>
          <button class="btn btn-danger" style="width:100%;margin-top:12px;" id="btn-submit-report">SUBMIT REPORT</button>
        </div>
      </div>
    `;
  }

  private securityModalHtml(snap: HudSnapshot): string {
    const sec = snap.netSecurity;
    const tabs: Array<['account' | 'sessions' | '2fa' | 'recovery' | 'appeal', string]> = [
      ['account', 'ACCOUNT'],
      ['sessions', `SESSIONS (${sec.activeSessions.length})`],
      ['2fa', sec.totpEnabled ? '2FA (ON)' : '2FA'],
      ['recovery', 'RECOVERY'],
      ['appeal', 'APPEAL'],
    ];
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(760px,96vw);max-height:90vh;overflow-y:auto;">
          <div class="modal-header">
            <div>
              <div class="modal-title">ACCOUNT SECURITY</div>
              <div style="font-size:11px;color:#94a3b8;letter-spacing:0.1em;">
                ${sec.isAuthenticated ? `<span style="color:#4ade80;">● SIGNED IN</span> • ${sec.accountEmail || snap.profile.playerId} • ${sec.emailVerified ? '<span style="color:#4ade80;">VERIFIED</span>' : '<span style="color:#fbbf24;">UNVERIFIED</span>'}` : 'GUEST SESSION • REGISTER OR SIGN IN FOR PROTECTED ACCOUNT'}
                • STATUS: <b style="color:${sec.accountStatus === 'banned' ? '#f87171' : sec.accountStatus === 'suspended' ? '#fbbf24' : '#4ade80'};">${sec.accountStatus.toUpperCase()}</b>
              </div>
            </div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          ${sec.accountBanReason ? `<div style="padding:8px 10px;background:rgba(127,29,29,0.5);border:1px solid #f87171;font-size:12px;margin-bottom:10px;"><b>Restriction Notice:</b> ${sec.accountBanReason}</div>` : ''}
          ${sec.securityNotice ? `<div style="padding:8px 10px;background:rgba(15,23,42,0.85);border-left:3px solid #38bdf8;font-size:12px;margin-bottom:10px;">${sec.securityNotice}</div>` : ''}
          ${!snap.netConnected ? `<div style="padding:8px 10px;background:rgba(120,53,15,0.45);border:1px solid #f59e0b;font-size:12px;margin-bottom:10px;">Server offline. Run <code>cd server &amp;&amp; npm install &amp;&amp; npm start</code> for live authentication &amp; security.</div>` : ''}
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
            ${tabs.map(([id, label]) => `<button class="btn ${this.securityTab === id ? 'btn-primary' : ''}" data-sectab="${id}" style="padding:5px 12px;font-size:11px;">${label}</button>`).join('')}
          </div>
          ${this.securityTab === 'account' ? (sec.isAuthenticated ? `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <div style="padding:10px;background:rgba(15,23,42,0.7);border:1px solid rgba(148,163,184,0.2);">
                <div style="font-size:12px;font-weight:700;color:#38bdf8;margin-bottom:8px;">CHANGE PASSWORD</div>
                <div class="field"><label>Current Password</label><input type="password" id="sec-pw-cur" autocomplete="current-password" /></div>
                <div class="field" style="margin-top:6px;"><label>New Password (8+ chars, letter + number)</label><input type="password" id="sec-pw-new" autocomplete="new-password" /></div>
                <button class="btn btn-primary" style="width:100%;margin-top:8px;" id="btn-sec-chpw">UPDATE PASSWORD</button>
              </div>
              <div style="padding:10px;background:rgba(15,23,42,0.7);border:1px solid rgba(148,163,184,0.2);">
                <div style="font-size:12px;font-weight:700;color:#fbbf24;margin-bottom:8px;">EMAIL VERIFICATION</div>
                <div style="font-size:12px;margin-bottom:8px;">Status: <b style="color:${sec.emailVerified ? '#4ade80' : '#fbbf24'};">${sec.emailVerified ? 'VERIFIED ✓' : 'NOT VERIFIED'}</b></div>
                ${!sec.emailVerified ? `
                  <button class="btn" style="width:100%;margin-bottom:6px;" id="btn-sec-evreq">SEND VERIFICATION TOKEN</button>
                  ${sec.verifyTokenPreview ? `<div style="font-size:10px;color:#94a3b8;word-break:break-all;margin-bottom:4px;">Dev preview token: <code>${sec.verifyTokenPreview}</code></div>` : ''}
                  <input type="text" id="sec-ev-token" placeholder="Paste verification token" style="width:100%;background:#0f172a;color:#fff;border:1px solid #475569;padding:6px 8px;" />
                  <button class="btn btn-primary" style="width:100%;margin-top:6px;" id="btn-sec-evconf">VERIFY EMAIL</button>
                ` : '<div style="font-size:12px;color:#94a3b8;">Your email is confirmed and eligible for secure recovery.</div>'}
                <div style="display:flex;gap:6px;margin-top:12px;">
                  <button class="btn" style="flex:1;" id="btn-sec-logout">SIGN OUT</button>
                  <button class="btn btn-danger" style="flex:1;" id="btn-sec-logout-all">LOGOUT ALL</button>
                </div>
              </div>
            </div>
          ` : `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <div style="padding:10px;background:rgba(15,23,42,0.7);border:1px solid rgba(56,189,248,0.28);">
                <div style="font-size:12px;font-weight:700;color:#38bdf8;margin-bottom:8px;">SIGN IN</div>
                <div class="field"><label>Email</label><input type="email" id="sec-login-email" placeholder="player@example.com" /></div>
                <div class="field" style="margin-top:6px;"><label>Password</label><input type="password" id="sec-login-pw" autocomplete="current-password" /></div>
                ${sec.requires2FA ? `<div class="field" style="margin-top:6px;"><label>2FA Code or Backup Code</label><input type="text" id="sec-login-2fa" placeholder="123456 or XXXX-XXXX" /></div>` : ''}
                <button class="btn btn-primary" style="width:100%;margin-top:8px;" id="btn-sec-login">SIGN IN</button>
              </div>
              <div style="padding:10px;background:rgba(15,23,42,0.7);border:1px solid rgba(251,191,36,0.28);">
                <div style="font-size:12px;font-weight:700;color:#fbbf24;margin-bottom:8px;">REGISTER ACCOUNT</div>
                <div class="field"><label>Email</label><input type="email" id="sec-reg-email" placeholder="player@example.com" /></div>
                <div class="field" style="margin-top:6px;"><label>Callsign</label><input type="text" id="sec-reg-name" maxlength="14" value="${snap.settings.playerName}" /></div>
                <div class="field" style="margin-top:6px;"><label>Password (8+ chars, letter + number)</label><input type="password" id="sec-reg-pw" autocomplete="new-password" /></div>
                <button class="btn btn-primary" style="width:100%;margin-top:8px;" id="btn-sec-register">CREATE SECURE ACCOUNT</button>
              </div>
            </div>
          `) : ''}
          ${this.securityTab === 'sessions' ? `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
              <span style="font-size:12px;color:#38bdf8;font-weight:700;">ACTIVE SESSIONS (${sec.activeSessions.length})</span>
              <span style="display:flex;gap:6px;">
                <button class="btn" style="padding:4px 10px;font-size:11px;" id="btn-sec-sess-refresh">REFRESH</button>
                <button class="btn" style="padding:4px 10px;font-size:11px;" id="btn-sec-revoke-others">REVOKE OTHERS</button>
                <button class="btn btn-danger" style="padding:4px 10px;font-size:11px;" id="btn-sec-logout-all">LOGOUT ALL</button>
              </span>
            </div>
            ${sec.activeSessions.map((s) => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:rgba(15,23,42,0.72);margin-bottom:4px;font-size:11px;">
                <span><b>${s.label}</b> ${s.isCurrent ? '<span style="color:#4ade80;">[THIS DEVICE]</span>' : ''} • IP: ${s.ip || 'local'} • Last seen: ${new Date(s.lastSeenAt).toLocaleString()}</span>
                ${!s.isCurrent ? `<button class="btn btn-danger" style="padding:2px 8px;font-size:10px;" data-revsess="${s.sessionId}">REVOKE</button>` : ''}
              </div>
            `).join('') || '<div style="font-size:12px;color:#94a3b8;">Sign in to view and manage active sessions.</div>'}
          ` : ''}
          ${this.securityTab === '2fa' ? `
            <div style="padding:10px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.2);">
              <div style="font-size:12px;font-weight:700;margin-bottom:6px;">TWO-FACTOR AUTHENTICATION (RFC 6238 TOTP): <span style="color:${sec.totpEnabled ? '#4ade80' : '#fbbf24'};">${sec.totpEnabled ? 'ENABLED' : 'DISABLED'}</span></div>
              ${!sec.totpEnabled ? `
                <button class="btn btn-primary" id="btn-sec-2fa-setup">GENERATE 2FA SECRET</button>
                ${sec.pending2FASecret ? `
                  <div style="margin-top:8px;font-size:11px;color:#cbd5e1;word-break:break-all;">
                    Secret Key: <b><code>${sec.pending2FASecret}</code></b><br/>
                    URI: <code style="color:#94a3b8;">${sec.pending2FAUri}</code>
                  </div>
                  <div style="display:flex;gap:8px;margin-top:8px;">
                    <input type="text" id="sec-2fa-code" maxlength="6" placeholder="6-digit code" style="flex:1;background:#0f172a;color:#fff;border:1px solid #475569;padding:6px 8px;" />
                    <button class="btn btn-primary" id="btn-sec-2fa-enable">ENABLE 2FA</button>
                  </div>
                ` : ''}
              ` : `
                ${sec.lastBackupCodes.length > 0 ? `<div style="margin:6px 0;padding:8px;background:rgba(30,41,59,0.8);font-size:11px;"><b>Save these single-use backup codes:</b><br/><code>${sec.lastBackupCodes.join('  •  ')}</code></div>` : ''}
                <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
                  <input type="password" id="sec-2fa-dis-pw" placeholder="Current password" style="flex:1;background:#0f172a;color:#fff;border:1px solid #475569;padding:6px 8px;" />
                  <input type="text" id="sec-2fa-dis-code" placeholder="6-digit code (optional)" style="flex:1;background:#0f172a;color:#fff;border:1px solid #475569;padding:6px 8px;" />
                  <button class="btn btn-danger" id="btn-sec-2fa-disable">DISABLE 2FA</button>
                </div>
              `}
            </div>
          ` : ''}
          ${this.securityTab === 'recovery' ? `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <div style="padding:10px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.2);">
                <div style="font-size:12px;font-weight:700;color:#38bdf8;margin-bottom:6px;">FORGOTTEN PASSWORD</div>
                <div class="field"><label>Account Email</label><input type="email" id="sec-fgt-email" placeholder="player@example.com" /></div>
                <button class="btn btn-primary" style="width:100%;margin-top:8px;" id="btn-sec-forgot">REQUEST RESET LINK</button>
                ${sec.resetTokenPreview ? `<div style="margin-top:6px;font-size:10px;color:#94a3b8;word-break:break-all;">Dev reset token (15m TTL, single-use): <code>${sec.resetTokenPreview}</code></div>` : ''}
              </div>
              <div style="padding:10px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.2);">
                <div style="font-size:12px;font-weight:700;color:#fbbf24;margin-bottom:6px;">RESET WITH TOKEN</div>
                <div class="field"><label>Single-Use Token</label><input type="text" id="sec-rst-token" placeholder="Paste recovery token" /></div>
                <div class="field" style="margin-top:6px;"><label>New Password</label><input type="password" id="sec-rst-pw" autocomplete="new-password" /></div>
                <button class="btn btn-primary" style="width:100%;margin-top:8px;" id="btn-sec-reset">RESET PASSWORD</button>
              </div>
            </div>
          ` : ''}
          ${this.securityTab === 'appeal' ? `
            <div style="padding:10px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.2);">
              <div style="font-size:12px;font-weight:700;color:#fbbf24;margin-bottom:6px;">ACCOUNT RESTRICTION APPEAL</div>
              <div class="field"><label>Reason</label><select id="sec-apl-reason"><option value="false_positive">False-positive anti-cheat flag</option><option value="compromised_account">Compromised account</option><option value="ban_appeal">Suspension / Ban review</option></select></div>
              <div class="field" style="margin-top:6px;"><label>Explanation (min 10 characters)</label><input type="text" id="sec-apl-msg" maxlength="400" placeholder="Explain why your account should be reviewed..." /></div>
              <button class="btn btn-primary" style="margin-top:8px;width:100%;" id="btn-sec-appeal">SUBMIT APPEAL FOR REVIEW</button>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  private eventsModalHtml(snap: HudSnapshot): string {
    const le = snap.liveEvents;
    const now = Date.now();
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(780px,96vw);max-height:90vh;overflow-y:auto;">
          <div class="modal-header">
            <div>
              <div class="modal-title">LIVE &amp; WORLD EVENTS</div>
              <div style="font-size:11px;color:#94a3b8;letter-spacing:0.1em;">
                EVENT POINTS: <b style="color:#fbbf24;">${le.eventPoints}</b>
                ${le.eventBadges.length > 0 ? ` • BADGES: <b style="color:#4ade80;">${le.eventBadges.join(', ')}</b>` : ''}
              </div>
            </div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap;">
            <button class="btn ${this.eventsTab === 'active' ? 'btn-primary' : ''}" data-evtab="active" style="padding:5px 12px;font-size:11px;">ACTIVE (${le.active.length})</button>
            <button class="btn ${this.eventsTab === 'seasonal' ? 'btn-primary' : ''}" data-evtab="seasonal" style="padding:5px 12px;font-size:11px;">SEASONAL &amp; SCHEDULE (${le.configs.length})</button>
            <button class="btn ${this.eventsTab === 'history' ? 'btn-primary' : ''}" data-evtab="history" style="padding:5px 12px;font-size:11px;">HISTORY (${le.history.length})</button>
            <button class="btn" id="btn-ev-refresh" style="padding:5px 10px;font-size:11px;">REFRESH</button>
          </div>
          ${this.eventsTab === 'active' ? `
            ${le.active.map((ev) => {
              const remSec = Math.max(0, Math.round((ev.expiresAt - now) / 1000));
              return `
                <div style="padding:10px;background:rgba(15,23,42,0.82);border-left:4px solid ${ev.color};margin-bottom:8px;font-size:12px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                    <b style="color:${ev.color};">${ev.title}</b>
                    <span style="font-size:11px;color:#fde68a;">⏱ ${remSec}s LEFT • (${ev.x}, ${ev.z})</span>
                  </div>
                  <div style="color:#cbd5e1;margin-top:4px;">${ev.description}</div>
                  <div style="font-size:11px;color:#94a3b8;margin-top:4px;">
                    Objective: <b>${ev.objective}</b> • Reward: <b style="color:#fbbf24;">+${ev.reward.xp} XP • +${ev.reward.eventPoints} EP • +${ev.reward.bp} BP</b>
                  </div>
                </div>
              `;
            }).join('') || '<div style="padding:14px;background:rgba(15,23,42,0.65);font-size:12px;color:#94a3b8;">No active in-match events right now. Dynamic events spawn automatically during Battle Royale matches (~24–28s after drop).</div>'}
          ` : ''}
          ${this.eventsTab === 'seasonal' ? `
            ${le.configs.map((cfg) => `
              <div style="padding:10px;background:rgba(15,23,42,0.78);border:1px solid ${cfg.enabled ? 'rgba(56,189,248,0.35)' : 'rgba(148,163,184,0.2)'};margin-bottom:8px;font-size:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                  <b>${cfg.name} <span style="font-size:10px;color:#94a3b8;">[${cfg.seasonTheme.toUpperCase()} • ${cfg.type.toUpperCase()}]</span></b>
                  <span style="font-size:10px;padding:2px 6px;background:${cfg.enabled ? 'rgba(34,197,94,0.22)' : 'rgba(239,68,68,0.22)'};color:${cfg.enabled ? '#4ade80' : '#f87171'};">${cfg.enabled ? 'ACTIVE' : 'DISABLED'}</span>
                </div>
                <div style="color:#cbd5e1;margin-top:4px;">${cfg.description}</div>
                <div style="font-size:11px;color:#94a3b8;margin-top:4px;">
                  Maps: ${cfg.mapIds.join(', ')} • Reward: <b style="color:#fbbf24;">+${cfg.reward.xp} XP • +${cfg.reward.eventPoints} EP • +${cfg.reward.bp} BP</b> ${cfg.reward.badge ? `• Badge: <b>${cfg.reward.badge}</b>` : ''}
                </div>
              </div>
            `).join('')}
          ` : ''}
          ${this.eventsTab === 'history' ? `
            ${le.history.map((h) => `
              <div style="display:flex;justify-content:space-between;padding:6px 10px;background:rgba(15,23,42,0.7);margin-bottom:4px;font-size:12px;">
                <span><b>${h.title}</b> <span style="color:#64748b;">(${h.type})</span></span>
                <span style="color:#fbbf24;">+${h.rewardXp} XP • +${h.rewardPoints} EP • +${h.rewardBp} BP</span>
              </div>
            `).join('') || '<div style="font-size:12px;color:#94a3b8;">No completed events recorded yet.</div>'}
          ` : ''}
        </div>
      </div>
    `;
  }

  private adminModalHtml(snap: HudSnapshot): string {
    const ov = snap.netAdminOverview;
    const tabs: Array<['overview' | 'logs' | 'sessions' | 'appeals' | 'backups' | 'events', string]> = [
      ['overview', 'OVERVIEW & ROOMS'],
      ['events', `EVENTS (${ov?.liveEvents?.length ?? 0})`],
      ['logs', `SECURITY LOGS (${ov?.securityLogs?.length ?? 0})`],
      ['sessions', `SESSIONS (${ov?.activeSessions?.length ?? 0})`],
      ['appeals', `APPEALS (${ov?.appeals?.length ?? 0})`],
      ['backups', `BACKUPS (${ov?.backups?.length ?? 0})`],
    ];
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(840px,96vw);max-height:90vh;overflow-y:auto;">
          <div class="modal-header">
            <div class="modal-title">ADMIN SECURITY DASHBOARD</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          ${!snap.netAdminAuth ? `
            <div class="field">
              <label>Server ADMIN_KEY</label>
              <input type="password" id="adm-key" placeholder="Enter ADMIN_KEY printed on server boot" />
            </div>
            <button class="btn btn-primary" style="margin-top:10px;width:100%;" id="btn-adm-login">AUTHENTICATE</button>
          ` : `
            <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;align-items:center;">
              <button class="btn" id="btn-adm-refresh">REFRESH</button>
              ${tabs.map(([id, lbl]) => `<button class="btn ${this.adminTab === id ? 'btn-primary' : ''}" data-admtab="${id}" style="padding:5px 10px;font-size:11px;">${lbl}</button>`).join('')}
            </div>
            ${this.adminTab === 'overview' ? `
              <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
                <input type="text" id="adm-season-name" placeholder="Next Season Name" style="background:#0f172a;color:#fff;border:1px solid #475569;padding:5px 8px;" />
                <button class="btn btn-danger" id="btn-adm-reset-season">RESET SEASON</button>
              </div>
              <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px;font-size:11px;">
                <div style="padding:6px;background:rgba(15,23,42,0.8);border-left:3px solid #38bdf8;"><b>${ov?.activeSessions?.length ?? 0}</b> Active Sessions</div>
                <div style="padding:6px;background:rgba(15,23,42,0.8);border-left:3px solid #fbbf24;"><b>${ov?.loginFailures?.length ?? 0}</b> Login Failures</div>
                <div style="padding:6px;background:rgba(15,23,42,0.8);border-left:3px solid #f87171;"><b>${ov?.validationFailures?.length ?? 0}</b> Validation Fails</div>
                <div style="padding:6px;background:rgba(15,23,42,0.8);border-left:3px solid #a855f7;"><b>${ov?.appeals?.filter((a) => a.status === 'pending').length ?? 0}</b> Open Appeals</div>
              </div>
              <div style="font-size:12px;color:#38bdf8;font-weight:700;margin-top:8px;">LIVE MATCH ADMINISTRATION (${ov?.rooms?.length ?? 0})</div>
              ${(ov?.rooms || []).map((r) => `
                <div style="padding:8px;background:rgba(15,23,42,0.78);border:1px solid rgba(56,189,248,0.28);margin-top:6px;font-size:12px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span><b>${r.name}</b> (${r.roomId}) • ${r.state.toUpperCase()} • ${r.mapId} • ${r.mode.toUpperCase()} • ${r.playerCount}/${r.maxPlayers} players • ${r.spectatorCount} obs</span>
                    <span style="display:flex;gap:4px;">
                      ${r.state === 'lobby' ? `<button class="btn btn-primary" style="padding:3px 7px;font-size:11px;" data-admroom="start:${r.roomId}">START</button>` : ''}
                      ${r.state !== 'ended' ? `<button class="btn btn-danger" style="padding:3px 7px;font-size:11px;" data-admroom="end:${r.roomId}">END</button>` : ''}
                    </span>
                  </div>
                  ${(r.players || []).map((p) => `
                    <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 6px;margin-top:3px;background:rgba(30,41,59,0.55);font-size:11px;">
                      <span>${p.name} (T${p.team}) • ${p.hp} HP • ${p.kills} K ${p.alive ? '' : '[OUT]'}</span>
                      <span style="display:flex;gap:4px;">
                        <button class="btn" style="padding:2px 6px;font-size:10px;" data-admmove="${r.roomId}:${p.id}:${(p.team % 5) + 1}">TEAM→${(p.team % 5) + 1}</button>
                        <button class="btn btn-danger" style="padding:2px 6px;font-size:10px;" data-admkick="${r.roomId}:${p.id}">KICK</button>
                      </span>
                    </div>
                  `).join('')}
                </div>
              `).join('') || '<div style="font-size:12px;color:#94a3b8;">No active rooms</div>'}
              <div style="font-size:12px;color:#fbbf24;font-weight:700;margin-top:12px;">FLAGGED &amp; RESTRICTED ACCOUNTS (${ov?.flaggedAccounts.length ?? 0})</div>
              ${(ov?.flaggedAccounts || []).map((a) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:rgba(30,41,59,0.65);margin-top:4px;font-size:12px;gap:6px;flex-wrap:wrap;">
                  <span><b>${a.name}</b> (${a.playerId}) • ${a.rank} ${a.rp} • Score: <b>${a.suspicionScore}</b> • [${a.status.toUpperCase()}] ${a.banReason ? `— ${a.banReason}` : ''}</span>
                  <span style="display:flex;gap:4px;">
                    <button class="btn" style="padding:3px 7px;font-size:11px;" data-admacc="${a.playerId}:clear">CLEAR</button>
                    <button class="btn" style="padding:3px 7px;font-size:11px;" data-admacc="${a.playerId}:suspend">SUSPEND</button>
                    <button class="btn btn-danger" style="padding:3px 7px;font-size:11px;" data-admacc="${a.playerId}:ban">BAN</button>
                  </span>
                </div>
              `).join('') || '<div style="font-size:12px;color:#94a3b8;">None</div>'}
              <div style="font-size:12px;color:#f87171;font-weight:700;margin-top:12px;">PLAYER REPORTS (${ov?.reports.length ?? 0})</div>
              ${(ov?.reports || []).slice(0, 20).map((r) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:rgba(30,41,59,0.65);margin-top:4px;font-size:12px;">
                  <span><b>${r.targetName}</b> (${r.targetId}) — ${r.reason} by ${r.reporterName} [${r.status}]</span>
                  <span style="display:flex;gap:4px;">
                    <button class="btn" style="padding:3px 7px;font-size:11px;" data-admrep="${r.id}:dismissed">DISMISS</button>
                    <button class="btn btn-danger" style="padding:3px 7px;font-size:11px;" data-admrep="${r.id}:actioned">ACTION</button>
                  </span>
                </div>
              `).join('') || '<div style="font-size:12px;color:#94a3b8;">None</div>'}
            ` : ''}
            ${this.adminTab === 'logs' ? `
              <div style="font-size:12px;color:#38bdf8;font-weight:700;margin-bottom:6px;">SECURITY, AUTH &amp; VALIDATION EVENT HISTORY</div>
              ${(ov?.securityLogs || []).slice(0, 80).map((l) => `
                <div style="padding:4px 8px;background:rgba(15,23,42,0.72);margin-top:3px;font-size:11px;border-left:3px solid ${l.severity === 'critical' ? '#ef4444' : l.severity === 'high' ? '#f97316' : l.severity === 'warn' ? '#fbbf24' : '#38bdf8'};">
                  <span style="color:#94a3b8;">${new Date(l.ts).toLocaleTimeString()}</span> <b>[${l.code}]</b> ${l.playerName || l.playerId || 'SYSTEM'} — ${l.details} <span style="color:#64748b;">(${l.category}${l.ip ? ` • ${l.ip}` : ''})</span>
                </div>
              `).join('') || '<div style="font-size:12px;color:#94a3b8;">No security events recorded.</div>'}
            ` : ''}
            ${this.adminTab === 'sessions' ? `
              <div style="font-size:12px;color:#38bdf8;font-weight:700;margin-bottom:6px;">ACTIVE AUTHENTICATED SESSIONS (${ov?.activeSessions?.length ?? 0})</div>
              ${(ov?.activeSessions || []).map((s) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 8px;background:rgba(15,23,42,0.72);margin-top:4px;font-size:11px;">
                  <span><b>${s.playerName}</b> (${s.playerId}) • ${s.label} • IP: ${s.ip || 'local'} • ${new Date(s.lastSeenAt).toLocaleString()}</span>
                  <button class="btn btn-danger" style="padding:2px 8px;font-size:10px;" data-admrevsess="${s.playerId}">REVOKE ALL</button>
                </div>
              `).join('') || '<div style="font-size:12px;color:#94a3b8;">No active authenticated sessions.</div>'}
            ` : ''}
            ${this.adminTab === 'appeals' ? `
              <div style="font-size:12px;color:#fbbf24;font-weight:700;margin-bottom:6px;">PLAYER APPEALS (${ov?.appeals?.length ?? 0})</div>
              ${(ov?.appeals || []).map((a) => `
                <div style="padding:7px 8px;background:rgba(15,23,42,0.75);margin-top:4px;font-size:11px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span><b>${a.playerName}</b> (${a.playerId}) • ${a.reason} • [${a.status.toUpperCase()}]</span>
                    ${a.status === 'pending' ? `<span style="display:flex;gap:4px;">
                      <button class="btn btn-primary" style="padding:2px 8px;font-size:10px;" data-admapl="${a.id}:approved">APPROVE</button>
                      <button class="btn btn-danger" style="padding:2px 8px;font-size:10px;" data-admapl="${a.id}:denied">DENY</button>
                    </span>` : ''}
                  </div>
                  <div style="color:#cbd5e1;margin-top:3px;">${a.message}</div>
                </div>
              `).join('') || '<div style="font-size:12px;color:#94a3b8;">No appeals submitted.</div>'}
            ` : ''}
            ${this.adminTab === 'events' ? `
              <div style="padding:8px;background:rgba(15,23,42,0.82);border:1px solid rgba(56,189,248,0.28);margin-bottom:10px;font-size:11px;">
                <div style="color:#38bdf8;font-weight:700;margin-bottom:6px;">CREATE / SCHEDULE LIVE EVENT</div>
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
                  <input type="text" id="adm-ev-name" placeholder="Event Name" style="background:#0f172a;color:#fff;border:1px solid #475569;padding:5px 7px;" />
                  <select id="adm-ev-type" style="background:#0f172a;color:#fff;border:1px solid #475569;padding:5px 7px;">
                    <option value="supply_drop">Supply Drop</option>
                    <option value="special_loot_zone">Special Loot Zone</option>
                    <option value="military_convoy">Military Convoy</option>
                    <option value="treasure_cache">Treasure Cache</option>
                    <option value="high_risk_zone">High-Risk Combat Zone</option>
                    <option value="emergency_supply">Emergency Supply</option>
                    <option value="vehicle_spawn">Vehicle Supply Drop</option>
                  </select>
                  <button class="btn btn-primary" id="btn-adm-ev-create">SAVE EVENT</button>
                </div>
              </div>
              ${(ov?.liveEvents || []).map((ev) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:rgba(15,23,42,0.74);margin-top:4px;font-size:11px;gap:6px;flex-wrap:wrap;">
                  <span><b>${ev.name}</b> • ${ev.type} • [${ev.enabled ? 'ON' : 'OFF'}] • +${ev.reward.xp}XP/+${ev.reward.eventPoints}EP</span>
                  <span style="display:flex;gap:4px;">
                    <button class="btn btn-primary" style="padding:2px 7px;font-size:10px;" data-admevtrig="${ev.id}:${ev.type}">TRIGGER LIVE</button>
                    <button class="btn" style="padding:2px 7px;font-size:10px;" data-admevtog="${ev.id}:${ev.enabled ? '0' : '1'}">${ev.enabled ? 'DISABLE' : 'ENABLE'}</button>
                    <button class="btn btn-danger" style="padding:2px 7px;font-size:10px;" data-admevdel="${ev.id}">DEL</button>
                  </span>
                </div>
              `).join('') || '<div style="font-size:12px;color:#94a3b8;">No events configured.</div>'}
            ` : ''}
            ${this.adminTab === 'backups' ? `
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <span style="font-size:12px;color:#38bdf8;font-weight:700;">VERIFIED ATOMIC DATABASE BACKUPS (0600 • SHA-256)</span>
                <button class="btn btn-primary" id="btn-adm-backup">CREATE BACKUP</button>
              </div>
              ${(ov?.backups || []).map((b) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:rgba(15,23,42,0.75);margin-top:4px;font-size:11px;gap:6px;flex-wrap:wrap;">
                  <span><b>${b.id}</b> • ${b.accountsCount} acc • ${Math.round(b.bytes / 1024)} KB • SHA: <code>${b.sha256.slice(0, 12)}…</code></span>
                  <button class="btn btn-danger" style="padding:2px 8px;font-size:10px;" data-admrestore="${b.id}">RESTORE</button>
                </div>
              `).join('') || '<div style="font-size:12px;color:#94a3b8;">No backups yet. Click CREATE BACKUP.</div>'}
            ` : ''}
          `}
        </div>
      </div>
    `;
  }

  private settingsModalHtml(s: HudSnapshot['settings']): string {
    const kb = s.keybinds ?? DEFAULT_SETTINGS.keybinds!;
    const kbActions: Array<[keyof KeyBindings, string]> = [
      ['forward', 'Move Forward'], ['backward', 'Move Backward'],
      ['left', 'Move Left'], ['right', 'Move Right'],
      ['sprint', 'Sprint'], ['jump', 'Jump / Handbrake'],
      ['crouch', 'Crouch'], ['prone', 'Prone'],
      ['reload', 'Reload'], ['interact', 'Interact / Loot / Vehicle'],
      ['map', 'World Map'], ['inventory', 'Inventory'],
      ['shoulder', 'Shoulder Switch'], ['fireMode', 'Fire Mode'],
      ['cameraToggle', 'TPP / FPP Toggle'],
    ];
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(760px,95vw);max-height:88vh;overflow-y:auto;">
          <div class="modal-header">
            <div class="modal-title">SETTINGS</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="display:flex;gap:8px;margin-bottom:16px;">
            ${(['graphics', 'audio', 'controls'] as const).map((t) => `<button class="btn ${this.settingsTab === t ? 'btn-primary' : ''}" data-stab="${t}" style="padding:6px 16px;font-size:13px;">${t.toUpperCase()}</button>`).join('')}
          </div>
          ${this.settingsTab === 'graphics' ? `
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
              <span style="font-size:11px;color:#94a3b8;align-self:center;margin-right:4px;font-weight:700;">QUICK MODE:</span>
              <button class="btn" style="padding:4px 10px;font-size:11px;" data-perfmode="battery">BATTERY SAVER</button>
              <button class="btn" style="padding:4px 10px;font-size:11px;" data-perfmode="performance">PERFORMANCE</button>
              <button class="btn" style="padding:4px 10px;font-size:11px;" data-perfmode="balanced">BALANCED</button>
              <button class="btn" style="padding:4px 10px;font-size:11px;" data-perfmode="quality">QUALITY</button>
            </div>
            <div class="settings-grid">
              <div class="field">
                <label>Callsign</label>
                <input type="text" id="set-name" maxlength="14" value="${s.playerName}" />
              </div>
              <div class="field">
                <label>Graphics Preset</label>
                <select id="set-qual">
                  <option value="auto" ${s.quality === 'auto' ? 'selected' : ''}>Auto (Recommended)</option>
                  <option value="very_low" ${s.quality === 'very_low' ? 'selected' : ''}>Very Low (Mobile Battery)</option>
                  <option value="low" ${s.quality === 'low' ? 'selected' : ''}>Low (Max FPS)</option>
                  <option value="medium" ${s.quality === 'medium' ? 'selected' : ''}>Medium (Balanced)</option>
                  <option value="high" ${s.quality === 'high' ? 'selected' : ''}>High (2K Shadows)</option>
                  <option value="ultra" ${s.quality === 'ultra' ? 'selected' : ''}>Ultra (4K Shadows)</option>
                  <option value="custom" ${s.quality === 'custom' ? 'selected' : ''}>Custom</option>
                </select>
              </div>
              <div class="field">
                <label>Frame-Rate Limit</label>
                <select id="set-fpscap">
                  <option value="0" ${(s.fpsLimit ?? 0) === 0 ? 'selected' : ''}>Unlimited (V-Sync)</option>
                  <option value="30" ${s.fpsLimit === 30 ? 'selected' : ''}>30 FPS (Battery Saver)</option>
                  <option value="60" ${s.fpsLimit === 60 ? 'selected' : ''}>60 FPS</option>
                  <option value="90" ${s.fpsLimit === 90 ? 'selected' : ''}>90 FPS</option>
                  <option value="120" ${s.fpsLimit === 120 ? 'selected' : ''}>120 FPS</option>
                </select>
              </div>
              <div class="field">
                <label id="lbl-res">Resolution Scale (${Math.round((s.resolutionScale ?? 1.0) * 100)}%)</label>
                <input type="range" id="set-res" min="0.6" max="1.5" step="0.1" value="${s.resolutionScale ?? 1.0}" />
              </div>
              <div class="field">
                <label id="lbl-uiscale">Interface Scale (${Math.round((s.uiScale ?? 1.0) * 100)}%)</label>
                <input type="range" id="set-uiscale" min="0.8" max="1.25" step="0.05" value="${s.uiScale ?? 1.0}" />
              </div>
              <div class="field">
                <label id="lbl-vdist">View Distance (${s.viewDistance ?? 1000}m)</label>
                <input type="range" id="set-vdist" min="500" max="1400" step="100" value="${s.viewDistance ?? 1000}" />
              </div>
              <div class="field">
                <label>Texture Quality</label>
                <select id="set-texq">
                  <option value="low" ${s.textureQuality === 'low' ? 'selected' : ''}>Low (1x Aniso)</option>
                  <option value="medium" ${s.textureQuality === 'medium' ? 'selected' : ''}>Medium (4x Aniso)</option>
                  <option value="high" ${(s.textureQuality ?? 'high') === 'high' ? 'selected' : ''}>High PBR (8x Aniso)</option>
                </select>
              </div>
              <div class="field">
                <label id="lbl-veg">Vegetation Density (${Math.round((s.vegetationDensity ?? 0.85) * 100)}%)</label>
                <input type="range" id="set-veg" min="0.25" max="1.0" step="0.05" value="${s.vegetationDensity ?? 0.85}" />
              </div>
              <div class="field">
                <label>Effects Quality</label>
                <select id="set-fxq">
                  <option value="low" ${s.effectsQuality === 'low' ? 'selected' : ''}>Low (Bloom Off)</option>
                  <option value="medium" ${s.effectsQuality === 'medium' ? 'selected' : ''}>Medium</option>
                  <option value="high" ${(s.effectsQuality ?? 'high') === 'high' ? 'selected' : ''}>High (Selective Bloom)</option>
                </select>
              </div>
              <div class="field">
                <label>Reflection Quality</label>
                <select id="set-reflq">
                  <option value="low" ${s.reflectionQuality === 'low' ? 'selected' : ''}>Low (Fast Water)</option>
                  <option value="medium" ${s.reflectionQuality === 'medium' ? 'selected' : ''}>Medium (HDRI Sheen)</option>
                  <option value="high" ${(s.reflectionQuality ?? 'high') === 'high' ? 'selected' : ''}>High (Full IBL &amp; Waves)</option>
                </select>
              </div>
              <div class="field">
                <label>Weather</label>
                <select id="set-weather">
                  <option value="dynamic" ${s.weather === 'dynamic' ? 'selected' : ''}>Dynamic (Changes In Match)</option>
                  <option value="clear" ${s.weather === 'clear' ? 'selected' : ''}>Clear Sunny</option>
                  <option value="overcast" ${s.weather === 'overcast' ? 'selected' : ''}>Cloudy / Overcast</option>
                  <option value="light_rain" ${s.weather === 'light_rain' ? 'selected' : ''}>Light Rain</option>
                  <option value="storm" ${s.weather === 'storm' ? 'selected' : ''}>Heavy Rain / Thunderstorm</option>
                  <option value="fog" ${s.weather === 'fog' ? 'selected' : ''}>Dense Fog</option>
                  <option value="mist" ${s.weather === 'mist' ? 'selected' : ''}>Morning Mist</option>
                  <option value="windy" ${s.weather === 'windy' ? 'selected' : ''}>Windy</option>
                  <option value="snow" ${s.weather === 'snow' ? 'selected' : ''}>Snowfall</option>
                  <option value="sandstorm" ${s.weather === 'sandstorm' ? 'selected' : ''}>Sandstorm</option>
                  <option value="sunset" ${s.weather === 'sunset' ? 'selected' : ''}>Golden Sunset</option>
                  <option value="night" ${s.weather === 'night' ? 'selected' : ''}>Starry Night</option>
                  <option value="cycle" ${s.weather === 'cycle' ? 'selected' : ''}>Day / Night Cycle</option>
                </select>
              </div>
              <div class="field">
                <label>Bot Difficulty</label>
                <select id="set-diff">
                  <option value="easy" ${s.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
                  <option value="normal" ${s.difficulty === 'normal' ? 'selected' : ''}>Normal</option>
                  <option value="hard" ${s.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
                </select>
              </div>
              <div class="field">
                <label>Default Camera View</label>
                <select id="set-cam">
                  <option value="tpp" ${s.cameraMode === 'tpp' ? 'selected' : ''}>Third-Person (TPP)</option>
                  <option value="fpp" ${s.cameraMode === 'fpp' ? 'selected' : ''}>First-Person (FPP)</option>
                </select>
              </div>
            </div>
            <div style="margin-top:16px;display:flex;flex-wrap:wrap;gap:18px;font-size:14px;">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="set-fs" ${document.fullscreenElement ? 'checked' : ''} /> Fullscreen Mode
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="set-postfx" ${(s.postProcessing ?? true) ? 'checked' : ''} /> Post-Processing (Bloom / Grade / Lobby DOF)
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="set-mblur" ${s.motionBlur ? 'checked' : ''} /> Motion Blur
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="set-aa" ${(s.antialias ?? true) ? 'checked' : ''} /> Anti-Aliasing (FXAA Live)
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="set-fps" ${s.showFps ? 'checked' : ''} /> Show FPS / Draw Calls
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="set-hint" ${s.showControlsHint ? 'checked' : ''} /> Show Controls Hint
              </label>
            </div>
            <div style="font-size:11px;color:#94a3b8;margin-top:10px;">V-Sync is synchronized automatically by the browser compositor (<code>requestAnimationFrame</code>). Anti-aliasing applies after reload.</div>
          ` : this.settingsTab === 'audio' ? `
            <div class="settings-grid">
              <div class="field">
                <label id="lbl-vol">Master Volume (${Math.round(s.volume * 100)}%)</label>
                <input type="range" id="set-vol" min="0" max="1" step="0.05" value="${s.volume}" />
              </div>
              <div class="field">
                <label id="lbl-vol-foot">Footsteps (${Math.round((s.footstepsVolume ?? 0.85) * 100)}%)</label>
                <input type="range" id="set-vol-foot" min="0" max="1" step="0.05" value="${s.footstepsVolume ?? 0.85}" />
              </div>
              <div class="field">
                <label id="lbl-vol-wep">Weapons (${Math.round((s.weaponsVolume ?? 0.9) * 100)}%)</label>
                <input type="range" id="set-vol-wep" min="0" max="1" step="0.05" value="${s.weaponsVolume ?? 0.9}" />
              </div>
              <div class="field">
                <label id="lbl-vol-env">Environment (${Math.round((s.environmentVolume ?? 0.7) * 100)}%)</label>
                <input type="range" id="set-vol-env" min="0" max="1" step="0.05" value="${s.environmentVolume ?? 0.7}" />
              </div>
              <div class="field">
                <label id="lbl-vol-veh">Vehicles (${Math.round((s.vehiclesVolume ?? 0.8) * 100)}%)</label>
                <input type="range" id="set-vol-veh" min="0" max="1" step="0.05" value="${s.vehiclesVolume ?? 0.8}" />
              </div>
              <div class="field">
                <label id="lbl-vol-mus">Music (${Math.round((s.musicVolume ?? 0.45) * 100)}%)</label>
                <input type="range" id="set-vol-mus" min="0" max="1" step="0.05" value="${s.musicVolume ?? 0.45}" />
              </div>
              <div class="field">
                <label id="lbl-vol-voi">Voice Chat (${Math.round((s.voiceVolume ?? 0.8) * 100)}%)</label>
                <input type="range" id="set-vol-voi" min="0" max="1" step="0.05" value="${s.voiceVolume ?? 0.8}" />
              </div>
            </div>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-top:16px;font-size:15px;">
              <input type="checkbox" id="set-muted" ${s.muted ? 'checked' : ''} /> Mute All Audio
            </label>
          ` : `
            <div class="settings-grid">
              <div class="field">
                <label id="lbl-sens">Mouse Sensitivity (${s.sensitivity.toFixed(1)}x)</label>
                <input type="range" id="set-sens" min="0.3" max="2.5" step="0.1" value="${s.sensitivity}" />
              </div>
              <div class="field">
                <label id="lbl-ads-sens">ADS Sensitivity (${(s.adsSensitivity ?? 0.78).toFixed(2)}x)</label>
                <input type="range" id="set-ads-sens" min="0.3" max="2.0" step="0.05" value="${s.adsSensitivity ?? 0.78}" />
              </div>
              <div class="field">
                <label id="lbl-sc-sens">Scope Sensitivity (${(s.scopeSensitivity ?? 0.55).toFixed(2)}x)</label>
                <input type="range" id="set-sc-sens" min="0.2" max="1.8" step="0.05" value="${s.scopeSensitivity ?? 0.55}" />
              </div>
              <div class="field">
                <label id="lbl-fov">Field of View (${Math.round(s.fov ?? 66)}°)</label>
                <input type="range" id="set-fov" min="55" max="95" step="1" value="${Math.round(s.fov ?? 66)}" />
              </div>
              <div class="field">
                <label>TPP Shoulder Side</label>
                <select id="set-shoulder">
                  <option value="right" ${(s.preferredShoulder ?? 'right') === 'right' ? 'selected' : ''}>Right Shoulder</option>
                  <option value="left" ${s.preferredShoulder === 'left' ? 'selected' : ''}>Left Shoulder</option>
                </select>
              </div>
              <div class="field">
                <label>Control Scheme</label>
                <select id="set-ctrlmode">
                  <option value="auto" ${(s.controlMode ?? 'auto') === 'auto' ? 'selected' : ''}>Auto (Detect Device)</option>
                  <option value="pc" ${s.controlMode === 'pc' ? 'selected' : ''}>PC (Keyboard &amp; Mouse)</option>
                  <option value="touch" ${s.controlMode === 'touch' ? 'selected' : ''}>Mobile / Touch Controls</option>
                </select>
              </div>
              <div class="field">
                <label id="lbl-joysens">Joystick Sensitivity (${(s.joystickSensitivity ?? 1.0).toFixed(1)}x)</label>
                <input type="range" id="set-joysens" min="0.5" max="2.0" step="0.1" value="${s.joystickSensitivity ?? 1.0}" />
              </div>
              <div class="field">
                <label id="lbl-btnsz">Touch Button Size (${Math.round((s.buttonSize ?? 1.0) * 100)}%)</label>
                <input type="range" id="set-btnsz" min="0.75" max="1.4" step="0.05" value="${s.buttonSize ?? 1.0}" />
              </div>
              <div class="field">
                <label id="lbl-btnop">Touch Button Opacity (${Math.round((s.buttonOpacity ?? 0.78) * 100)}%)</label>
                <input type="range" id="set-btnop" min="0.35" max="1.0" step="0.05" value="${s.buttonOpacity ?? 0.78}" />
              </div>
              <div class="field">
                <label>Touch Aim Behavior</label>
                <select id="set-aimmode">
                  <option value="hold" ${(s.aimMode ?? 'hold') === 'hold' ? 'selected' : ''}>Hold to ADS</option>
                  <option value="toggle" ${s.aimMode === 'toggle' ? 'selected' : ''}>Tap to Toggle ADS</option>
                </select>
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:18px;margin:12px 0;font-size:14px;align-items:center;">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="set-invert" ${s.invertY ? 'checked' : ''} /> Invert Mouse Y
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="set-shake" ${(s.cameraShake ?? true) ? 'checked' : ''} /> Camera Shake
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="set-headbob" ${(s.headBob ?? true) ? 'checked' : ''} /> Head Bob
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="set-gyro" ${s.gyroEnabled ? 'checked' : ''} /> Gyroscope Aim (Mobile)
              </label>
              <button class="btn btn-danger" style="padding:4px 10px;font-size:11px;margin-left:auto;" id="btn-reset-all-settings">RESET ALL SETTINGS</button>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin:10px 0 6px;">
              <b style="font-size:12px;color:#fbbf24;letter-spacing:0.12em;">CUSTOM KEY BINDINGS (CLICK TO REBIND)</b>
              <button class="btn" id="btn-reset-kb" style="padding:3px 10px;font-size:11px;">RESET DEFAULTS</button>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:6px;">
              ${kbActions.map(([act, label]) => `
                <button class="btn" data-rebind="${act}" style="padding:6px 10px;font-size:12px;justify-content:space-between;">
                  <span style="color:#cbd5e1;">${label}</span>
                  <b style="color:${this.bindingAction === act ? '#22c55e' : '#fbbf24'};">${this.bindingAction === act ? 'PRESS KEY...' : kb[act].replace('Key', '').replace('ShiftLeft', 'SHIFT')}</b>
                </button>
              `).join('')}
            </div>
          `}
        </div>
      </div>
    `;
  }

  private lobbyModalHtml(snap: HudSnapshot): string {
    const teamCap = snap.netRoomMode === 'solo' ? 1 : snap.netRoomMode === 'duo' ? 2 : 4;
    const maxTeams = snap.netRoomMode === 'solo' ? 1 : 5;
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(620px,94vw);">
          <div class="modal-header">
            <div class="modal-title">ONLINE MULTIPLAYER LOBBY</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="margin-bottom:14px;padding:10px 14px;background:rgba(30,41,59,0.75);border-left:3px solid ${snap.netConnected ? '#22c55e' : '#f59e0b'};font-size:14px;">
            STATUS: <b>${snap.netStatus}</b> ${snap.netConnected ? ` • PING: ${snap.netPingMs}ms` : ''}
          </div>
          <div class="settings-grid">
            <div class="field">
              <label>Server WebSocket URL</label>
              <input type="text" id="lobby-url" value="ws://localhost:8081" />
            </div>
            <div class="field">
              <label>Room Code</label>
              <input type="text" id="lobby-room" value="${snap.netRoomId || 'ALPHA'}" maxlength="8" />
            </div>
            <div class="field">
              <label>Mode (up to 20 Players)</label>
              <select id="lobby-mode">
                <option value="solo" ${snap.netRoomMode === 'solo' ? 'selected' : ''}>Solo (1 / team)</option>
                <option value="duo" ${snap.netRoomMode === 'duo' ? 'selected' : ''}>Duo (2 / team)</option>
                <option value="squad" ${snap.netRoomMode === 'squad' ? 'selected' : ''}>Squad (4 / team)</option>
              </select>
            </div>
            <div class="field">
              <label>Queue Type</label>
              <select id="lobby-mtype">
                <option value="casual" ${snap.lobbyMatchType === 'casual' ? 'selected' : ''}>Casual (Unranked)</option>
                <option value="ranked" ${snap.lobbyMatchType === 'ranked' ? 'selected' : ''}>Ranked (SBMM • RP)</option>
              </select>
            </div>
            <div class="field">
              <label>Region</label>
              <select id="lobby-region">
                ${(['NA', 'EU', 'APAC', 'SA', 'ME'] as const).map((rg) => `<option value="${rg}" ${snap.profile.region === rg ? 'selected' : ''}>${rg}</option>`).join('')}
              </select>
            </div>
          </div>
          <div style="margin-top:14px;display:flex;flex-wrap:wrap;gap:8px;">
            <button class="btn btn-primary" id="btn-lobby-quick">QUICK MATCH</button>
            <button class="btn" id="btn-lobby-create">CREATE ROOM</button>
            <button class="btn" id="btn-lobby-join">JOIN BY CODE</button>
            <button class="btn" id="btn-open-report">REPORT</button>
            <button class="btn" style="border-color:#38bdf8;color:#7dd3fc;" id="btn-open-security">SECURITY</button>
            <button class="btn" id="btn-open-admin">ADMIN</button>
            ${snap.netConnected ? `<button class="btn" style="background:rgba(185,28,28,0.6);" id="btn-lobby-leave">LEAVE</button>` : ''}
          </div>
          ${snap.netConnected && snap.netPlayers.length > 0 ? `
            <div style="margin-top:14px;padding:10px;background:rgba(15,23,42,0.7);border:1px solid rgba(148,163,184,0.2);">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
                <span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <b>ROOM ${snap.netRoomId} — WAITING (${snap.netPlayers.length}/${snap.netMaxPlayers})</b>
                  <span style="font-size:11px;color:#22c55e;">READY: <b>${snap.netReadyCount}/${snap.netPlayers.length}</b></span>
                  ${snap.netCountdownSec > 0 ? `<span style="padding:2px 8px;background:rgba(245,158,11,0.28);border:1px solid #fbbf24;color:#fde68a;font-size:11px;font-weight:700;animation:statusPulse 0.9s infinite;">DEPLOYING IN ${snap.netCountdownSec}s</span>` : ''}
                  <span style="font-size:11px;color:#38bdf8;">${getMapDef(snap.selectedMapId).name} • ${snap.netRoomMode.toUpperCase()}</span>
                </span>
                <span style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button class="btn" style="padding:5px 10px;font-size:11px;" id="btn-copy-room">COPY CODE</button>
                  <button class="btn ${this.lobbyReady ? 'btn-primary' : ''}" style="padding:5px 12px;font-size:11px;border-color:${this.lobbyReady ? '#22c55e' : '#94a3b8'};" id="btn-lobby-ready">${this.lobbyReady ? '● READY' : '○ NOT READY'}</button>
                  ${snap.netIsHost ? `<button class="btn btn-primary" style="padding:6px 14px;font-size:13px;" id="btn-lobby-start">START MATCH (+${Math.max(0, 20 - snap.netPlayers.length)} AI)</button>` : `<span style="font-size:12px;color:#94a3b8;align-self:center;">Waiting for host...</span>`}
                </span>
              </div>
              ${snap.netRoomMode !== 'solo' ? `
                <div style="margin-bottom:8px;display:flex;gap:6px;align-items:center;font-size:12px;">
                  <span>SWITCH TEAM (max ${teamCap}):</span>
                  ${Array.from({ length: maxTeams }, (_, i) => i + 1).map((t) => `<button class="btn btn-team-pick" data-team="${t}" style="padding:3px 9px;font-size:12px;">T${t}</button>`).join('')}
                </div>
              ` : ''}
              ${snap.netPlayers.map((p) => `
                <div style="display:flex;justify-content:space-between;padding:5px 8px;background:rgba(30,41,59,0.65);margin-top:4px;font-size:13px;">
                  <span><b>${p.name}</b> ${p.isHost ? '<span style="color:#f59e0b;">[HOST]</span>' : ''} ${p.id === snap.netPlayerId ? '<span style="color:#38bdf8;">(YOU)</span>' : ''} ${p.disconnected ? '<span style="color:#ef4444;">[DC]</span>' : ''}</span>
                  <span style="display:flex;gap:10px;align-items:center;">
                    <span style="font-size:11px;color:${p.ready ? '#22c55e' : '#94a3b8'};">${p.ready ? '● READY' : '○ WAITING'}</span>
                    <span style="color:#22c55e;">TEAM ${p.team}</span>
                  </span>
                </div>
              `).join('')}
            </div>
          ` : `
            <div style="margin-top:14px;font-size:12px;color:#cbd5e1;line-height:1.5;">
              <b>Real Server Required:</b> Run <code>cd server && npm install && npm start</code> to host live rooms on <code>ws://localhost:8081</code>. Empty slots up to 20 are filled with AI bots when the host starts. Single-player <b>PLAY MATCH</b> works offline.
            </div>
          `}
        </div>
      </div>
    `;
  }

  private mapsModalHtml(snap: HudSnapshot): string {
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(820px,96vw);max-height:90vh;overflow-y:auto;">
          <div class="modal-header">
            <div class="modal-title">SELECT BATTLEGROUNDS MAP</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px;">
            ${MAP_DEFS.map((m) => {
              const active = snap.selectedMapId === m.id;
              return `
                <button class="btn" data-mappick="${m.id}" style="padding:0;overflow:hidden;flex-direction:column;align-items:stretch;text-align:left;border:2px solid ${active ? m.accentColor : 'rgba(255,255,255,0.14)'};">
                  <div style="height:110px;background:${m.previewGradient};display:flex;align-items:flex-end;justify-content:space-between;padding:10px 14px;">
                    <span style="font-family:'Teko',sans-serif;font-size:32px;line-height:1;text-shadow:0 2px 8px rgba(0,0,0,0.8);">${m.name}</span>
                    <span style="background:rgba(15,23,42,0.82);padding:2px 8px;font-size:11px;color:${active ? m.accentColor : '#f8fafc'};">${active ? 'SELECTED' : m.sizeLabel}</span>
                  </div>
                  <div style="padding:10px 14px;background:rgba(12,18,28,0.92);">
                    <div style="font-size:11px;color:${m.accentColor};font-weight:700;letter-spacing:0.12em;">${m.biome.toUpperCase()} • ${m.lootFocus}</div>
                    <div style="font-size:12px;color:#cbd5e1;margin-top:3px;text-transform:none;letter-spacing:0;font-weight:500;">${m.description}</div>
                  </div>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  private replaysModalHtml(snap: HudSnapshot): string {
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(700px,95vw);max-height:88vh;overflow-y:auto;">
          <div class="modal-header">
            <div class="modal-title">MATCH REPLAYS &amp; HIGHLIGHTS</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          ${snap.savedReplays.length === 0 ? `
            <div style="padding:22px;text-align:center;color:#94a3b8;font-size:13px;">No saved replays yet. Complete a Battle Royale match to automatically record snapshots, combat events, and highlights!</div>
          ` : snap.savedReplays.map((r) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;background:rgba(30,41,59,0.68);border-left:3px solid ${r.tampered ? '#ef4444' : r.stats.placement === 1 ? '#fbbf24' : '#38bdf8'};margin-bottom:8px;font-size:13px;">
              <div>
                <b>#${r.stats.placement}/${r.stats.totalPlayers}</b> • ${r.dateIso} • <b>${r.stats.totalKills} K</b> • ${formatTime(r.duration)} • <span style="color:#fbbf24;">${r.highlights.length} Highlights</span>
                <div style="font-size:10px;color:#94a3b8;">${r.frames.length} frames @ ${r.snapshotHz}Hz • ${r.events.length} events • ${r.tampered ? '<b style="color:#ef4444;">CHECKSUM MISMATCH</b>' : `<span style="color:#22c55e;">Verified (${r.checksum})</span>`}</div>
              </div>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-primary" data-repwatch="${r.id}" style="padding:5px 11px;font-size:12px;">WATCH</button>
                <button class="btn btn-danger" data-repdel="${r.id}" style="padding:5px 9px;font-size:12px;">DEL</button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  private renderReplayOverlay(snap: HudSnapshot): void {
    const rec = snap.activeReplay;
    if (!rec) return;
    if (snap.replayIsKillCam) {
      this.root.innerHTML = `
        <div style="position:fixed;top:24px;left:50%;transform:translateX(-50%);background:rgba(153,27,27,0.9);border:1px solid #f87171;padding:8px 22px;text-align:center;pointer-events:auto;">
          <div style="font-size:10px;letter-spacing:0.22em;color:#fecaca;font-weight:700;">● KILL CAM — REPLAYED DATA</div>
          <div style="font-size:19px;font-weight:700;">${snap.replayKillCamBanner}</div>
        </div>
        <div style="position:fixed;bottom:28px;left:50%;transform:translateX(-50%);display:flex;gap:12px;align-items:center;background:rgba(12,18,28,0.88);padding:10px 18px;border:1px solid rgba(255,255,255,0.18);pointer-events:auto;">
          <span style="font-size:13px;color:#cbd5e1;">${formatTime(snap.replayTime)} / ${formatTime(snap.replayDuration)}</span>
          <button class="btn btn-primary" id="btn-rep-exit" style="padding:6px 14px;font-size:13px;">SKIP KILL CAM (ESC)</button>
        </div>
      `;
      this.root.querySelector('#btn-rep-exit')?.addEventListener('click', () => this.engine.exitReplay());
      return;
    }

    const pct = snap.replayDuration > 0 ? Math.max(0, Math.min(100, (snap.replayTime / snap.replayDuration) * 100)) : 0;
    this.root.innerHTML = `
      <div style="position:fixed;top:16px;left:16px;display:flex;gap:8px;align-items:center;background:rgba(12,18,28,0.86);padding:8px 14px;border-left:3px solid #fbbf24;pointer-events:auto;font-size:12px;">
        <b style="color:#fbbf24;">REPLAY THEATER</b> • ${rec.dateIso} • ${rec.stats.totalKills} Kills • #${rec.stats.placement}/${rec.stats.totalPlayers}
        <button class="btn" id="btn-rep-hl" style="padding:4px 9px;font-size:11px;">HIGHLIGHTS (${rec.highlights.length})</button>
        <button class="btn" id="btn-rep-st" style="padding:4px 9px;font-size:11px;">STATS &amp; MAP</button>
        <button class="btn btn-danger" id="btn-rep-exit" style="padding:4px 10px;font-size:11px;">EXIT (ESC)</button>
      </div>

      ${this.replayDrawer === 'highlights' ? `
        <div style="position:fixed;top:64px;left:16px;width:300px;max-height:60vh;overflow-y:auto;background:rgba(12,18,28,0.92);border:1px solid rgba(245,158,11,0.4);padding:10px;pointer-events:auto;">
          <b style="font-size:12px;color:#fbbf24;">AUTO-DETECTED HIGHLIGHTS</b>
          ${rec.highlights.length === 0 ? `<div style="font-size:12px;color:#94a3b8;margin-top:6px;">No highlights recorded.</div>` : rec.highlights.map((h) => `
            <button class="btn" data-rephl="${h.id}" style="width:100%;margin-top:5px;padding:6px 8px;font-size:11px;justify-content:space-between;">
              <span style="text-align:left;">${h.label}</span>
              <span style="color:#fbbf24;">${formatTime(h.t)}</span>
            </button>
          `).join('')}
        </div>
      ` : this.replayDrawer === 'stats' ? this.replayStatsDrawerHtml(rec) : ''}

      <div style="position:fixed;bottom:16px;left:50%;transform:translateX(-50%);width:min(900px,95vw);background:rgba(12,18,28,0.9);border:1px solid rgba(255,255,255,0.16);padding:10px 14px;pointer-events:auto;">
        <div style="position:relative;margin-bottom:8px;">
          <input type="range" id="rep-scrub" min="0" max="${snap.replayDuration.toFixed(1)}" step="0.1" value="${snap.replayTime.toFixed(1)}" style="width:100%;accent-color:#f59e0b;" />
          <div style="position:relative;height:6px;margin-top:-2px;">
            ${rec.highlights.map((h) => `<span title="${h.label}" style="position:absolute;left:${((h.t / Math.max(1, snap.replayDuration)) * 100).toFixed(1)}%;width:6px;height:6px;border-radius:50%;background:${h.type === 'victory' ? '#22c55e' : h.type === 'headshot' ? '#f43f5e' : '#fbbf24'};transform:translateX(-50%);"></span>`).join('')}
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;font-size:12px;">
          <div style="display:flex;gap:5px;align-items:center;">
            <button class="btn" id="btn-rep-restart" style="padding:4px 8px;font-size:11px;">↺</button>
            <button class="btn" id="btn-rep-rw" style="padding:4px 8px;font-size:11px;">-5s</button>
            <button class="btn btn-primary" id="btn-rep-play" style="padding:4px 12px;font-size:12px;">${snap.replayPlaying ? 'PAUSE' : 'PLAY'}</button>
            <button class="btn" id="btn-rep-ff" style="padding:4px 8px;font-size:11px;">+5s</button>
            <span style="margin-left:6px;color:#cbd5e1;">${formatTime(snap.replayTime)} / ${formatTime(snap.replayDuration)} (${Math.round(pct)}%)</span>
          </div>
          <div style="display:flex;gap:4px;align-items:center;">
            ${[0.5, 1, 2, 4].map((sp) => `<button class="btn ${snap.replaySpeed === sp ? 'btn-primary' : ''}" data-repspd="${sp}" style="padding:3px 7px;font-size:11px;">${sp}x</button>`).join('')}
          </div>
          <div style="display:flex;gap:4px;align-items:center;">
            <select id="rep-actor" style="background:#0f172a;color:#fff;border:1px solid #475569;padding:3px 6px;font-size:11px;">
              ${snap.replayActors.map((n) => `<option value="${n}" ${n === snap.replayActor ? 'selected' : ''}>${n}</option>`).join('')}
            </select>
            ${(['tpp', 'fpp', 'follow', 'cinematic', 'overhead', 'free'] as ReplayCameraMode[]).map((cm) => `<button class="btn ${snap.replayCamMode === cm ? 'btn-primary' : ''}" data-repcm="${cm}" style="padding:3px 7px;font-size:11px;">${cm === 'cinematic' ? 'CINE' : cm === 'overhead' ? 'TOP' : cm.toUpperCase()}</button>`).join('')}
          </div>
        </div>
        ${snap.replayCamMode === 'free' ? `<div style="font-size:10px;color:#94a3b8;margin-top:4px;">FREE CAM: WASD Move • Q/E Down/Up • Shift Boost</div>` : ''}
      </div>
    `;

    const statsCanvas = this.root.querySelector('#rep-stats-map') as HTMLCanvasElement | null;
    if (statsCanvas) this.drawReplayStatsMap(statsCanvas, rec);

    this.root.querySelector('#btn-rep-exit')?.addEventListener('click', () => { this.replayDrawer = 'none'; this.engine.exitReplay(); });
    this.root.querySelector('#btn-rep-play')?.addEventListener('click', () => this.engine.replayTogglePlay());
    this.root.querySelector('#btn-rep-restart')?.addEventListener('click', () => this.engine.replaySeek(0));
    this.root.querySelector('#btn-rep-rw')?.addEventListener('click', () => this.engine.replaySeek(snap.replayTime - 5));
    this.root.querySelector('#btn-rep-ff')?.addEventListener('click', () => this.engine.replaySeek(snap.replayTime + 5));
    this.root.querySelector('#btn-rep-hl')?.addEventListener('click', () => {
      this.replayDrawer = this.replayDrawer === 'highlights' ? 'none' : 'highlights';
      this.renderReplayOverlay(this.lastSnap!);
    });
    this.root.querySelector('#btn-rep-st')?.addEventListener('click', () => {
      this.replayDrawer = this.replayDrawer === 'stats' ? 'none' : 'stats';
      this.renderReplayOverlay(this.lastSnap!);
    });
    this.root.querySelector('#rep-scrub')?.addEventListener('input', (e) => {
      this.engine.replaySeek(parseFloat((e.target as HTMLInputElement).value));
    });
    this.root.querySelector('#rep-actor')?.addEventListener('change', (e) => {
      this.engine.replaySelectActor((e.target as HTMLSelectElement).value);
    });
    this.root.querySelectorAll('[data-repspd]').forEach((el) => {
      el.addEventListener('click', () => this.engine.replaySetSpeed(parseFloat((el as HTMLElement).dataset.repspd!)));
    });
    this.root.querySelectorAll('[data-repcm]').forEach((el) => {
      el.addEventListener('click', () => this.engine.replaySetCamMode((el as HTMLElement).dataset.repcm as ReplayCameraMode));
    });
    this.root.querySelectorAll('[data-rephl]').forEach((el) => {
      el.addEventListener('click', () => this.engine.replayJumpHighlight((el as HTMLElement).dataset.rephl!));
    });
  }

  private replayStatsDrawerHtml(rec: ReplayRecord): string {
    const weps = Object.entries(rec.stats.weaponUsage).sort((a, b) => b[1] - a[1]);
    return `
      <div style="position:fixed;top:64px;left:16px;width:360px;max-height:70vh;overflow-y:auto;background:rgba(12,18,28,0.94);border:1px solid rgba(56,189,248,0.45);padding:12px;pointer-events:auto;font-size:12px;">
        <b style="color:#38bdf8;">REPLAY STATS &amp; MOVEMENT PATH</b>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin:8px 0;">
          <span>Rank: <b>#${rec.stats.placement}/${rec.stats.totalPlayers}</b></span>
          <span>Kills: <b>${rec.stats.totalKills}</b></span>
          <span>Damage: <b>${rec.stats.damageDealt}</b></span>
          <span>Survival: <b>${formatTime(rec.stats.survivalTime)}</b></span>
        </div>
        <canvas id="rep-stats-map" width="320" height="320" style="width:100%;border:1px solid rgba(255,255,255,0.16);"></canvas>
        <div style="font-size:10px;color:#94a3b8;margin:4px 0 8px;">Yellow line = player path • Red dot = elimination</div>
        <b style="color:#fbbf24;">WEAPON SHOTS FIRED</b>
        ${weps.length > 0 ? weps.map(([w, c]) => `<div style="display:flex;justify-content:space-between;padding:2px 0;"><span>${w}</span><b>${c}</b></div>`).join('') : '<div style="color:#94a3b8;">No weapon shots logged</div>'}
      </div>
    `;
  }

  private drawReplayStatsMap(canvas: HTMLCanvasElement, rec: ReplayRecord): void {
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(this.mapBgCanvas, 0, 0, canvas.width, canvas.height);
    const toC = (wx: number, wz: number): [number, number] => [
      ((wx + WORLD_HALF) / WORLD_SIZE) * canvas.width,
      ((wz + WORLD_HALF) / WORLD_SIZE) * canvas.height,
    ];
    if (rec.stats.playerPath.length > 1) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      rec.stats.playerPath.forEach(([x, z], i) => {
        const [cx, cy] = toC(x, z);
        if (i === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.stroke();
    }
    for (const ep of rec.stats.eliminationPoints) {
      const [cx, cy] = toC(ep.x, ep.z);
      ctx.fillStyle = ep.headshot ? '#f43f5e' : '#ef4444';
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private controlsModalHtml(): string {
    const rows = [
      ['W A S D', 'Move / Steer Vehicle / Guide Parachute'],
      ['SHIFT', 'Sprint'],
      ['SPACE / F', 'Jump / Handbrake / Jump from Aircraft'],
      ['C / Z', 'Crouch / Prone'],
      ['MOUSE', 'Aim / Look Around'],
      ['LMB / RMB', 'Fire Weapon / ADS Scope Zoom'],
      ['B', 'Switch Fire Mode (AUTO / BURST / SINGLE)'],
      ['R', 'Reload Weapon'],
      ['1 / 2 / 3', 'Switch Weapons (or Mouse Wheel)'],
      ['G / Q / T', 'Frag / Smoke / Stun Flashbang'],
      ['4 / 5 / 6', 'Medkit / Bandage / First Aid Kit'],
      ['7 / 8', 'Energy Drink / Painkillers (Boost)'],
      ['E / H', 'Loot/Vehicle / Honk Horn'],
      ['TAB / I', 'Inventory & Attachments Panel'],
      ['V / X', 'TPP/FPP View / Swap Shoulder Peek'],
      ['M / ESC', 'Tactical Map / Pause'],
    ];
    return `
      <div class="modal-backdrop">
        <div class="modal-card">
          <div class="modal-header">
            <div class="modal-title">CONTROLS GUIDE</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            ${rows
              .map(
                ([k, d]) => `
              <div style="display:flex;align-items:center;gap:10px;background:rgba(30,41,59,0.55);padding:7px 10px;font-size:13px;">
                <span class="key-cap">${k}</span>
                <span>${d}</span>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  private rerenderCurrent(): void {
    if (!this.lastSnap) return;
    if (this.lastSnap.phase === 'menu') this.renderMenu(this.lastSnap);
    else if (this.lastSnap.phase === 'paused') this.renderPause(this.lastSnap);
    else if (this.lastSnap.phase === 'victory' || this.lastSnap.phase === 'defeat') this.renderResult(this.lastSnap);
  }

  private bindModalEvents(): void {
    this.root.querySelectorAll('[data-stab]').forEach((el) => {
      el.addEventListener('click', () => {
        this.settingsTab = (el as HTMLElement).dataset.stab as 'graphics' | 'audio' | 'controls';
        this.bindingAction = null;
        this.rerenderCurrent();
      });
    });
    this.root.querySelector('#set-vdist')?.addEventListener('input', (e) => {
      const v = parseInt((e.target as HTMLInputElement).value, 10);
      const lbl = this.root.querySelector('#lbl-vdist');
      if (lbl) lbl.textContent = `View Distance (${v}m)`;
    });
    this.root.querySelector('#set-vdist')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ viewDistance: parseInt((e.target as HTMLInputElement).value, 10) });
    });
    this.root.querySelector('#set-texq')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ textureQuality: (e.target as HTMLSelectElement).value as 'low' | 'medium' | 'high' });
    });
    this.root.querySelector('#set-fs')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ fullscreen: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#set-aa')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ antialias: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#set-ads-sens')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-ads-sens');
      if (lbl) lbl.textContent = `ADS Sensitivity (${v.toFixed(2)}x)`;
    });
    this.root.querySelector('#set-ads-sens')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ adsSensitivity: parseFloat((e.target as HTMLInputElement).value) });
    });
    this.root.querySelector('#set-sc-sens')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-sc-sens');
      if (lbl) lbl.textContent = `Scope Sensitivity (${v.toFixed(2)}x)`;
    });
    this.root.querySelector('#set-sc-sens')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ scopeSensitivity: parseFloat((e.target as HTMLInputElement).value) });
    });
    this.root.querySelector('#btn-reset-kb')?.addEventListener('click', () => {
      this.bindingAction = null;
      this.engine.updateSettings({ keybinds: { ...DEFAULT_SETTINGS.keybinds! } });
    });
    this.root.querySelectorAll('[data-rebind]').forEach((el) => {
      el.addEventListener('click', () => {
        const act = (el as HTMLElement).dataset.rebind as keyof KeyBindings;
        this.bindingAction = act;
        this.rerenderCurrent();
        const capture = (ev: KeyboardEvent) => {
          ev.preventDefault();
          ev.stopPropagation();
          window.removeEventListener('keydown', capture, true);
          if (ev.code === 'Escape') {
            this.bindingAction = null;
            this.rerenderCurrent();
            return;
          }
          const cur = { ...(this.lastSnap?.settings.keybinds ?? DEFAULT_SETTINGS.keybinds!) };
          cur[act] = ev.code;
          this.bindingAction = null;
          this.engine.updateSettings({ keybinds: cur });
        };
        window.addEventListener('keydown', capture, true);
      });
    });
    this.root.querySelectorAll('[data-mappick]').forEach((el) => {
      el.addEventListener('click', () => {
        this.engine.setMap((el as HTMLElement).dataset.mappick as MapId);
        this.modal = 'none';
        if (this.lastSnap) this.renderMenu(this.lastSnap);
      });
    });
    this.root.querySelectorAll('[data-repwatch]').forEach((el) => {
      el.addEventListener('click', () => {
        this.modal = 'none';
        this.engine.openReplay((el as HTMLElement).dataset.repwatch!);
      });
    });
    this.root.querySelectorAll('[data-repdel]').forEach((el) => {
      el.addEventListener('click', () => {
        this.engine.deleteReplay((el as HTMLElement).dataset.repdel!);
      });
    });
    this.root.querySelector('#btn-close-modal')?.addEventListener('click', () => {
      this.modal = 'none';
      this.bindingAction = null;
      this.rerenderCurrent();
    });
    this.root.querySelector('#set-name')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLInputElement).value.trim().toUpperCase() || 'PLAYER';
      this.engine.updateSettings({ playerName: val });
    });
    this.root.querySelector('#set-diff')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ difficulty: (e.target as HTMLSelectElement).value as HudSnapshot['settings']['difficulty'] });
    });
    this.root.querySelector('#set-size')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ matchSize: parseInt((e.target as HTMLSelectElement).value, 10) });
    });
    this.root.querySelector('#set-qual')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ quality: (e.target as HTMLSelectElement).value as HudSnapshot['settings']['quality'] });
    });
    this.root.querySelectorAll('[data-perfmode]').forEach((el) => {
      el.addEventListener('click', () => {
        const mode = (el as HTMLElement).dataset.perfmode as 'battery' | 'performance' | 'balanced' | 'quality';
        this.engine.applyPerformanceMode(mode);
        if (this.lastSnap) this.renderMenu(this.lastSnap);
      });
    });
    this.root.querySelector('#set-fpscap')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ fpsLimit: parseInt((e.target as HTMLSelectElement).value, 10) as 0 | 30 | 60 | 90 | 120 });
    });
    this.root.querySelector('#set-ctrlmode')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ controlMode: (e.target as HTMLSelectElement).value as 'auto' | 'pc' | 'touch' });
    });
    this.root.querySelector('#set-aimmode')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ aimMode: (e.target as HTMLSelectElement).value as 'hold' | 'toggle' });
    });
    this.root.querySelector('#set-joysens')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-joysens');
      if (lbl) lbl.textContent = `Joystick Sensitivity (${v.toFixed(1)}x)`;
      this.engine.updateSettings({ joystickSensitivity: v });
    });
    this.root.querySelector('#set-btnsz')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-btnsz');
      if (lbl) lbl.textContent = `Touch Button Size (${Math.round(v * 100)}%)`;
      this.engine.updateSettings({ buttonSize: v });
    });
    this.root.querySelector('#set-btnop')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-btnop');
      if (lbl) lbl.textContent = `Touch Button Opacity (${Math.round(v * 100)}%)`;
      this.engine.updateSettings({ buttonOpacity: v });
    });
    this.root.querySelector('#set-gyro')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ gyroEnabled: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#btn-reset-all-settings')?.addEventListener('click', () => {
      this.engine.resetSettingsToDefault();
      if (this.lastSnap) this.renderMenu(this.lastSnap);
    });
    this.root.querySelector('#set-res')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-res');
      if (lbl) lbl.textContent = `Resolution Scale (${Math.round(v * 100)}%)`;
    });
    this.root.querySelector('#set-res')?.addEventListener('change', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      this.engine.updateSettings({ resolutionScale: v });
    });
    this.root.querySelector('#set-weather')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ weather: (e.target as HTMLSelectElement).value as HudSnapshot['settings']['weather'] });
    });
    this.root.querySelector('#set-cam')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ cameraMode: (e.target as HTMLSelectElement).value as HudSnapshot['settings']['cameraMode'] });
    });
    this.root.querySelector('#set-sens')?.addEventListener('change', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      this.engine.updateSettings({ sensitivity: v });
    });
    this.root.querySelector('#set-sens')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-sens');
      if (lbl) lbl.textContent = `Mouse Sensitivity (${v.toFixed(1)}x)`;
    });
    this.root.querySelector('#set-fov')?.addEventListener('input', (e) => {
      const v = parseInt((e.target as HTMLInputElement).value, 10);
      const lbl = this.root.querySelector('#lbl-fov');
      if (lbl) lbl.textContent = `Field of View (${v}°)`;
      this.engine.updateSettings({ fov: v });
    });
    this.root.querySelector('#set-shoulder')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ preferredShoulder: (e.target as HTMLSelectElement).value as 'right' | 'left' });
    });
    this.root.querySelector('#set-shake')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ cameraShake: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#set-headbob')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ headBob: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#set-vol')?.addEventListener('change', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      this.engine.updateSettings({ volume: v });
    });
    this.root.querySelector('#set-vol')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-vol');
      if (lbl) lbl.textContent = `Master Volume (${Math.round(v * 100)}%)`;
    });
    const bindBus = (id: string, lblId: string, label: string, key: keyof HudSnapshot['settings']) => {
      this.root.querySelector(id)?.addEventListener('input', (e) => {
        const v = parseFloat((e.target as HTMLInputElement).value);
        const lbl = this.root.querySelector(lblId);
        if (lbl) lbl.textContent = `${label} (${Math.round(v * 100)}%)`;
      });
      this.root.querySelector(id)?.addEventListener('change', (e) => {
        const v = parseFloat((e.target as HTMLInputElement).value);
        this.engine.updateSettings({ [key]: v });
      });
    };
    bindBus('#set-vol-foot', '#lbl-vol-foot', 'Footsteps', 'footstepsVolume');
    bindBus('#set-vol-wep', '#lbl-vol-wep', 'Weapons', 'weaponsVolume');
    bindBus('#set-vol-env', '#lbl-vol-env', 'Environment', 'environmentVolume');
    bindBus('#set-vol-veh', '#lbl-vol-veh', 'Vehicles', 'vehiclesVolume');
    bindBus('#set-vol-mus', '#lbl-vol-mus', 'Music', 'musicVolume');
    bindBus('#set-vol-voi', '#lbl-vol-voi', 'Voice Chat', 'voiceVolume');
    this.root.querySelector('#set-muted')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ muted: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#set-invert')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ invertY: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#set-hint')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ showControlsHint: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#set-uiscale')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-uiscale');
      if (lbl) lbl.textContent = `Interface Scale (${Math.round(v * 100)}%)`;
    });
    this.root.querySelector('#set-uiscale')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ uiScale: parseFloat((e.target as HTMLInputElement).value) });
    });
    this.root.querySelector('#btn-copy-room')?.addEventListener('click', () => {
      const code = this.lastSnap?.netRoomId || '';
      if (code && navigator.clipboard) {
        navigator.clipboard.writeText(code).catch(() => {});
        const btn = this.root.querySelector('#btn-copy-room');
        if (btn) btn.textContent = `COPIED ${code}!`;
      }
    });
    this.root.querySelector('#btn-lobby-ready')?.addEventListener('click', () => {
      this.lobbyReady = !this.lobbyReady;
      this.engine.setLobbyReady(this.lobbyReady);
      this.rerenderCurrent();
    });
    this.root.querySelector('#set-fps')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ showFps: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#set-veg')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-veg');
      if (lbl) lbl.textContent = `Vegetation Density (${Math.round(v * 100)}%)`;
    });
    this.root.querySelector('#set-veg')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ vegetationDensity: parseFloat((e.target as HTMLInputElement).value) });
    });
    this.root.querySelector('#set-fxq')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ effectsQuality: (e.target as HTMLSelectElement).value as 'low' | 'medium' | 'high' });
    });
    this.root.querySelector('#set-reflq')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ reflectionQuality: (e.target as HTMLSelectElement).value as 'low' | 'medium' | 'high' });
    });
    this.root.querySelector('#set-postfx')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ postProcessing: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#set-mblur')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ motionBlur: (e.target as HTMLInputElement).checked });
    });
    const getLobbyVals = () => ({
      url: (this.root.querySelector('#lobby-url') as HTMLInputElement)?.value || 'ws://localhost:8081',
      room: (this.root.querySelector('#lobby-room') as HTMLInputElement)?.value || 'ALPHA',
      mode: ((this.root.querySelector('#lobby-mode') as HTMLSelectElement)?.value || 'squad') as 'solo' | 'duo' | 'squad',
      matchType: ((this.root.querySelector('#lobby-mtype') as HTMLSelectElement)?.value || 'casual') as MatchType,
    });
    this.root.querySelector('#lobby-region')?.addEventListener('change', (e) => {
      this.engine.setRegion((e.target as HTMLSelectElement).value as RegionCode);
    });
    this.root.querySelector('#btn-lobby-quick')?.addEventListener('click', () => {
      const v = getLobbyVals();
      this.engine.connectMultiplayer(v.url, 'quick_match', '', v.mode, v.matchType);
    });
    this.root.querySelector('#btn-lobby-create')?.addEventListener('click', () => {
      const v = getLobbyVals();
      this.engine.connectMultiplayer(v.url, 'create_room', v.room, v.mode, v.matchType);
    });
    this.root.querySelector('#btn-lobby-join')?.addEventListener('click', () => {
      const v = getLobbyVals();
      this.engine.connectMultiplayer(v.url, 'join_room', v.room, v.mode, v.matchType);
    });
    this.root.querySelector('#btn-open-report')?.addEventListener('click', () => {
      this.modal = 'report';
      if (this.lastSnap) this.renderMenu(this.lastSnap);
    });
    this.root.querySelector('#btn-open-admin')?.addEventListener('click', () => {
      this.modal = 'admin';
      if (this.lastSnap) this.renderMenu(this.lastSnap);
    });
    this.root.querySelector('#btn-events')?.addEventListener('click', () => {
      this.modal = 'events';
      this.engine.requestLiveEvents();
      if (this.lastSnap) this.renderMenu(this.lastSnap);
    });
    this.root.querySelector('#btn-ev-refresh')?.addEventListener('click', () => this.engine.requestLiveEvents());
    this.root.querySelectorAll('[data-evtab]').forEach((el) => {
      el.addEventListener('click', () => {
        this.eventsTab = (el as HTMLElement).dataset.evtab as typeof this.eventsTab;
        if (this.lastSnap) this.renderMenu(this.lastSnap);
      });
    });
    this.root.querySelector('#btn-adm-ev-create')?.addEventListener('click', () => {
      const name = (this.root.querySelector('#adm-ev-name') as HTMLInputElement)?.value.trim() || 'SPECIAL LIVE EVENT';
      const type = (this.root.querySelector('#adm-ev-type') as HTMLSelectElement)?.value || 'supply_drop';
      this.engine.adminUpsertEvent({ name, type: type as LiveEventConfig['type'], enabled: true });
    });
    this.root.querySelectorAll('[data-admevtrig]').forEach((el) => {
      el.addEventListener('click', () => {
        const [id, evType] = (el as HTMLElement).dataset.admevtrig!.split(':');
        this.engine.adminTriggerEvent(id, evType);
      });
    });
    this.root.querySelectorAll('[data-admevtog]').forEach((el) => {
      el.addEventListener('click', () => {
        const [id, en] = (el as HTMLElement).dataset.admevtog!.split(':');
        this.engine.adminToggleEvent(id, en === '1');
      });
    });
    this.root.querySelectorAll('[data-admevdel]').forEach((el) => {
      el.addEventListener('click', () => this.engine.adminDeleteEvent((el as HTMLElement).dataset.admevdel!));
    });
    this.root.querySelectorAll('#btn-open-security').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.modal = 'security';
        this.engine.securityEnsureConnected();
        if (this.lastSnap) this.renderMenu(this.lastSnap);
      });
    });
    this.root.querySelectorAll('[data-sectab]').forEach((el) => {
      el.addEventListener('click', () => {
        this.securityTab = (el as HTMLElement).dataset.sectab as typeof this.securityTab;
        if (this.securityTab === 'sessions') this.engine.securityGetSessions();
        if (this.lastSnap) this.renderMenu(this.lastSnap);
      });
    });
    this.root.querySelectorAll('[data-admtab]').forEach((el) => {
      el.addEventListener('click', () => {
        this.adminTab = (el as HTMLElement).dataset.admtab as typeof this.adminTab;
        if (this.lastSnap) this.renderMenu(this.lastSnap);
      });
    });
    this.root.querySelector('#btn-sec-login')?.addEventListener('click', () => {
      const email = (this.root.querySelector('#sec-login-email') as HTMLInputElement)?.value || '';
      const pw = (this.root.querySelector('#sec-login-pw') as HTMLInputElement)?.value || '';
      const code = (this.root.querySelector('#sec-login-2fa') as HTMLInputElement)?.value || '';
      this.engine.authLogin(email, pw, code.includes('-') ? '' : code, code.includes('-') ? code : '');
    });
    this.root.querySelector('#btn-sec-register')?.addEventListener('click', () => {
      const email = (this.root.querySelector('#sec-reg-email') as HTMLInputElement)?.value || '';
      const name = (this.root.querySelector('#sec-reg-name') as HTMLInputElement)?.value || 'PLAYER';
      const pw = (this.root.querySelector('#sec-reg-pw') as HTMLInputElement)?.value || '';
      this.engine.authRegister(email, pw, name, this.lastSnap?.profile.region || 'NA');
    });
    this.root.querySelector('#btn-sec-chpw')?.addEventListener('click', () => {
      const cur = (this.root.querySelector('#sec-pw-cur') as HTMLInputElement)?.value || '';
      const nxt = (this.root.querySelector('#sec-pw-new') as HTMLInputElement)?.value || '';
      this.engine.authChangePassword(cur, nxt);
    });
    this.root.querySelector('#btn-sec-evreq')?.addEventListener('click', () => this.engine.authRequestEmailVerify());
    this.root.querySelector('#btn-sec-evconf')?.addEventListener('click', () => {
      const tok = (this.root.querySelector('#sec-ev-token') as HTMLInputElement)?.value || '';
      this.engine.authConfirmEmailVerify(tok);
    });
    this.root.querySelector('#btn-sec-logout')?.addEventListener('click', () => this.engine.authLogout());
    this.root.querySelectorAll('#btn-sec-logout-all').forEach((b) => b.addEventListener('click', () => this.engine.authLogoutAll()));
    this.root.querySelector('#btn-sec-sess-refresh')?.addEventListener('click', () => this.engine.securityGetSessions());
    this.root.querySelector('#btn-sec-revoke-others')?.addEventListener('click', () => this.engine.securityRevokeOtherSessions());
    this.root.querySelectorAll('[data-revsess]').forEach((el) => {
      el.addEventListener('click', () => this.engine.securityRevokeSession((el as HTMLElement).dataset.revsess!));
    });
    this.root.querySelector('#btn-sec-2fa-setup')?.addEventListener('click', () => this.engine.securitySetup2FA());
    this.root.querySelector('#btn-sec-2fa-enable')?.addEventListener('click', () => {
      const code = (this.root.querySelector('#sec-2fa-code') as HTMLInputElement)?.value || '';
      this.engine.securityEnable2FA(code);
    });
    this.root.querySelector('#btn-sec-2fa-disable')?.addEventListener('click', () => {
      const pw = (this.root.querySelector('#sec-2fa-dis-pw') as HTMLInputElement)?.value || '';
      const code = (this.root.querySelector('#sec-2fa-dis-code') as HTMLInputElement)?.value || '';
      this.engine.securityDisable2FA(pw, code);
    });
    this.root.querySelector('#btn-sec-forgot')?.addEventListener('click', () => {
      const email = (this.root.querySelector('#sec-fgt-email') as HTMLInputElement)?.value || '';
      this.engine.authForgotPassword(email);
    });
    this.root.querySelector('#btn-sec-reset')?.addEventListener('click', () => {
      const tok = (this.root.querySelector('#sec-rst-token') as HTMLInputElement)?.value || '';
      const pw = (this.root.querySelector('#sec-rst-pw') as HTMLInputElement)?.value || '';
      this.engine.authResetPassword(tok, pw);
    });
    this.root.querySelector('#btn-sec-appeal')?.addEventListener('click', () => {
      const reason = (this.root.querySelector('#sec-apl-reason') as HTMLSelectElement)?.value || 'ban_appeal';
      const msg = (this.root.querySelector('#sec-apl-msg') as HTMLInputElement)?.value || '';
      this.engine.submitAppeal(reason, msg);
    });
    this.root.querySelectorAll('[data-admrevsess]').forEach((el) => {
      el.addEventListener('click', () => this.engine.adminRevokeUserSessions((el as HTMLElement).dataset.admrevsess!));
    });
    this.root.querySelectorAll('[data-admapl]').forEach((el) => {
      el.addEventListener('click', () => {
        const [id, decision] = (el as HTMLElement).dataset.admapl!.split(':');
        this.engine.adminReviewAppeal(id, decision as 'approved' | 'denied');
      });
    });
    this.root.querySelector('#btn-adm-backup')?.addEventListener('click', () => this.engine.adminCreateBackup());
    this.root.querySelectorAll('[data-admrestore]').forEach((el) => {
      el.addEventListener('click', () => this.engine.adminRestoreBackup((el as HTMLElement).dataset.admrestore!));
    });
    this.root.querySelector('#btn-add-friend')?.addEventListener('click', () => {
      const pid = (this.root.querySelector('#inp-add-friend') as HTMLInputElement)?.value?.trim();
      if (pid) this.engine.addFriend(pid);
    });
    this.root.querySelectorAll('[data-lbscope]').forEach((el) => {
      el.addEventListener('click', () => {
        const sc = (el as HTMLElement).dataset.lbscope as LeaderboardScope;
        this.engine.requestLeaderboard(sc, this.lastSnap?.netLeaderboardRegion || 'NA');
      });
    });
    this.root.querySelector('#lb-region')?.addEventListener('change', (e) => {
      const rg = (e.target as HTMLSelectElement).value as RegionCode;
      this.engine.requestLeaderboard(this.lastSnap?.netLeaderboardScope || 'regional', rg);
    });
    this.root.querySelectorAll('[data-sclaim]').forEach((el) => {
      el.addEventListener('click', () => {
        const tid = (el as HTMLElement).dataset.sclaim!;
        const sid = this.lastSnap?.netSeasonInfo?.season.id || 'S1';
        this.engine.claimSeasonReward(sid, tid);
      });
    });
    this.root.querySelector('#btn-submit-report')?.addEventListener('click', () => {
      const tid = (this.root.querySelector('#rep-target-id') as HTMLInputElement)?.value.trim() || '';
      const tname = (this.root.querySelector('#rep-target-name') as HTMLInputElement)?.value.trim() || 'UNKNOWN';
      const reason = (this.root.querySelector('#rep-reason') as HTMLSelectElement)?.value || 'cheating';
      const notes = (this.root.querySelector('#rep-notes') as HTMLInputElement)?.value || '';
      this.engine.reportPlayer(tid, tname, reason, notes);
      this.modal = 'none';
      this.rerenderCurrent();
    });
    this.root.querySelector('#btn-adm-login')?.addEventListener('click', () => {
      const key = (this.root.querySelector('#adm-key') as HTMLInputElement)?.value || '';
      this.engine.adminLogin(key);
    });
    this.root.querySelector('#btn-adm-refresh')?.addEventListener('click', () => this.engine.adminRefresh());
    this.root.querySelector('#btn-adm-reset-season')?.addEventListener('click', () => {
      const sname = (this.root.querySelector('#adm-season-name') as HTMLInputElement)?.value || '';
      this.engine.adminResetSeason(sname);
    });
    this.root.querySelectorAll('[data-admacc]').forEach((el) => {
      el.addEventListener('click', () => {
        const [pid, action] = (el as HTMLElement).dataset.admacc!.split(':');
        this.engine.adminReviewAccount(pid, action as 'clear' | 'suspend' | 'ban');
      });
    });
    this.root.querySelectorAll('[data-admrep]').forEach((el) => {
      el.addEventListener('click', () => {
        const [rid, status] = (el as HTMLElement).dataset.admrep!.split(':');
        this.engine.adminReviewReport(rid, status as 'dismissed' | 'actioned');
      });
    });
    this.root.querySelectorAll('[data-admroom]').forEach((el) => {
      el.addEventListener('click', () => {
        const [act, roomId] = (el as HTMLElement).dataset.admroom!.split(':');
        if (act === 'start') this.engine.adminStartRoom(roomId);
        else if (act === 'end') this.engine.adminEndRoom(roomId);
      });
    });
    this.root.querySelectorAll('[data-admkick]').forEach((el) => {
      el.addEventListener('click', () => {
        const [roomId, pid] = (el as HTMLElement).dataset.admkick!.split(':');
        this.engine.adminKickPlayer(roomId, pid);
      });
    });
    this.root.querySelectorAll('[data-admmove]').forEach((el) => {
      el.addEventListener('click', () => {
        const [roomId, pid, team] = (el as HTMLElement).dataset.admmove!.split(':');
        this.engine.adminMoveTeam(roomId, pid, parseInt(team, 10) || 1);
      });
    });
    // Custom Match modal bindings
    this.root.querySelector('#btn-cm-refresh')?.addEventListener('click', () => {
      const url = (this.root.querySelector('#cm-url') as HTMLInputElement)?.value || this.serverUrlDraft;
      this.serverUrlDraft = url;
      this.engine.refreshCustomRooms(url);
    });
    this.root.querySelector('#btn-cm-create')?.addEventListener('click', () => {
      const url = (this.root.querySelector('#cm-url') as HTMLInputElement)?.value || this.serverUrlDraft;
      this.serverUrlDraft = url;
      const roomCode = ((this.root.querySelector('#cm-code') as HTMLInputElement)?.value || '').toUpperCase().trim();
      const name = (this.root.querySelector('#cm-name') as HTMLInputElement)?.value || 'Custom Match';
      const mapId = ((this.root.querySelector('#cm-map') as HTMLSelectElement)?.value || 'green_island') as MapId;
      const mode = ((this.root.querySelector('#cm-mode') as HTMLSelectElement)?.value || 'squad') as 'solo' | 'duo' | 'squad';
      const maxPlayers = parseInt((this.root.querySelector('#cm-max') as HTMLInputElement)?.value || '20', 10);
      const password = (this.root.querySelector('#cm-pass') as HTMLInputElement)?.value || '';
      const botFill = (this.root.querySelector('#cm-bots') as HTMLInputElement)?.checked ?? true;
      const isPrivate = (this.root.querySelector('#cm-priv') as HTMLInputElement)?.checked ?? true;
      const allowSpectators = (this.root.querySelector('#cm-spec') as HTMLInputElement)?.checked ?? true;
      const durationMinutes = parseInt((this.root.querySelector('#cm-dur') as HTMLInputElement)?.value || '20', 10);
      const zoneSpeedMult = parseFloat((this.root.querySelector('#cm-zone') as HTMLSelectElement)?.value || '1.0');
      const lootLevel = ((this.root.querySelector('#cm-loot') as HTMLSelectElement)?.value || 'normal') as 'low' | 'normal' | 'high' | 'ultra';
      const startCondition = ((this.root.querySelector('#cm-start') as HTMLSelectElement)?.value || 'host') as 'host' | 'full' | 'min_players';
      const minPlayersToStart = parseInt((this.root.querySelector('#cm-minp') as HTMLInputElement)?.value || '2', 10);
      this.engine.createCustomMatch(url, roomCode, {
        name, mapId, mode, maxPlayers, password, isPrivate, botFill, allowSpectators,
        durationMinutes, zoneSpeedMult, lootLevel, startCondition, minPlayersToStart,
      });
      this.modal = 'lobby';
      if (this.lastSnap) this.renderMenu(this.lastSnap);
    });
    this.root.querySelectorAll('[data-cmjoin]').forEach((el) => {
      el.addEventListener('click', () => {
        const [roomId, locked] = (el as HTMLElement).dataset.cmjoin!.split(':');
        const pw = locked === '1' ? (window.prompt(`Enter password for private room ${roomId}:`) || '') : '';
        this.engine.joinCustomMatch(this.serverUrlDraft, roomId, pw);
        this.modal = 'lobby';
        if (this.lastSnap) this.renderMenu(this.lastSnap);
      });
    });
    this.root.querySelectorAll('[data-cmspec]').forEach((el) => {
      el.addEventListener('click', () => {
        const [roomId, locked] = (el as HTMLElement).dataset.cmspec!.split(':');
        const pw = locked === '1' ? (window.prompt(`Observer password for room ${roomId}:`) || '') : '';
        this.modal = 'none';
        this.engine.spectateOnlineRoom(this.serverUrlDraft, roomId, pw);
      });
    });
    // Tournament modal bindings
    this.root.querySelectorAll('[data-trntab]').forEach((el) => {
      el.addEventListener('click', () => {
        this.tournamentTab = (el as HTMLElement).dataset.trntab as 'browse' | 'create' | 'detail';
        if (this.tournamentTab === 'browse') this.engine.refreshTournaments(this.serverUrlDraft);
        if (this.lastSnap) this.renderMenu(this.lastSnap);
      });
    });
    this.root.querySelector('#btn-trn-refresh')?.addEventListener('click', () => this.engine.refreshTournaments(this.serverUrlDraft));
    this.root.querySelector('#btn-trn-create')?.addEventListener('click', () => {
      const name = (this.root.querySelector('#trn-name') as HTMLInputElement)?.value || 'APEX Cup';
      const mapId = ((this.root.querySelector('#trn-map') as HTMLSelectElement)?.value || 'green_island') as MapId;
      const mode = ((this.root.querySelector('#trn-mode') as HTMLSelectElement)?.value || 'squad') as 'solo' | 'duo' | 'squad';
      const maxTeams = parseInt((this.root.querySelector('#trn-maxt') as HTMLInputElement)?.value || '8', 10);
      const teamSize = parseInt((this.root.querySelector('#trn-tsize') as HTMLInputElement)?.value || '4', 10);
      const rounds = parseInt((this.root.querySelector('#trn-rounds') as HTMLInputElement)?.value || '3', 10);
      const lootLevel = ((this.root.querySelector('#trn-loot') as HTMLSelectElement)?.value || 'normal') as 'low' | 'normal' | 'high' | 'ultra';
      const winPoints = parseInt((this.root.querySelector('#trn-winp') as HTMLInputElement)?.value || '10', 10);
      const killPoints = parseInt((this.root.querySelector('#trn-killp') as HTMLInputElement)?.value || '1', 10);
      const scheduledAt = (this.root.querySelector('#trn-sched') as HTMLInputElement)?.value || new Date(Date.now() + 3600_000).toISOString();
      this.engine.createTournament(this.serverUrlDraft, {
        name, mapId, mode, maxTeams, teamSize, rounds, scheduledAt,
        rules: { lootLevel, winPoints, killPoints },
      });
      this.tournamentTab = 'detail';
      if (this.lastSnap) this.renderMenu(this.lastSnap);
    });
    this.root.querySelectorAll('[data-trnopen]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = (el as HTMLElement).dataset.trnopen!;
        this.engine.openTournament(id, this.serverUrlDraft);
        this.tournamentTab = 'detail';
        if (this.lastSnap) this.renderMenu(this.lastSnap);
      });
    });
    this.root.querySelector('#btn-trn-reg')?.addEventListener('click', () => {
      const tid = this.lastSnap?.netActiveTournament?.id;
      const tname = (this.root.querySelector('#trn-reg-name') as HTMLInputElement)?.value.trim() || '';
      if (tid && tname) this.engine.registerTournamentTeam(this.serverUrlDraft, tid, tname);
    });
    this.root.querySelectorAll('[data-trnwd]').forEach((el) => {
      el.addEventListener('click', () => {
        const [tid, teamId] = (el as HTMLElement).dataset.trnwd!.split(':');
        this.engine.withdrawTournamentTeam(tid, teamId);
      });
    });
    this.root.querySelector('#btn-trn-bracket')?.addEventListener('click', () => {
      const tid = this.lastSnap?.netActiveTournament?.id;
      if (tid) this.engine.generateTournamentBracket(tid);
    });
    this.root.querySelectorAll('[data-trnwin]').forEach((el) => {
      el.addEventListener('click', () => {
        const [tid, rIdx, mid, wId] = (el as HTMLElement).dataset.trnwin!.split(':');
        this.engine.recordTournamentResult(tid, parseInt(rIdx, 10), mid, wId, 6, 3);
      });
    });
    this.root.querySelector('#btn-trn-host')?.addEventListener('click', () => {
      const t = this.lastSnap?.netActiveTournament;
      if (!t) return;
      this.engine.createCustomMatch(this.serverUrlDraft, '', {
        name: `${t.name} Match`,
        mapId: t.mapId,
        mode: t.mode,
        maxPlayers: Math.min(20, Math.max(2, t.playerLimit)),
        isPrivate: true,
        botFill: t.rules.botFill,
        durationMinutes: t.rules.durationMinutes,
        zoneSpeedMult: t.rules.zoneSpeedMult,
        lootLevel: t.rules.lootLevel,
        startCondition: 'host',
        minPlayersToStart: 2,
        allowSpectators: true,
        tournamentId: t.id,
      });
      this.modal = 'lobby';
      if (this.lastSnap) this.renderMenu(this.lastSnap);
    });
    this.root.querySelector('#btn-lobby-leave')?.addEventListener('click', () => {
      this.engine.leaveMultiplayer();
    });
    this.root.querySelector('#btn-lobby-start')?.addEventListener('click', () => {
      this.modal = 'none';
      this.engine.startOnlineMatch();
    });
    this.root.querySelectorAll('[data-claim]').forEach((el) => {
      el.addEventListener('click', () => {
        this.engine.claimMission((el as HTMLElement).dataset.claim!);
      });
    });
    this.root.querySelectorAll('[data-rewtab]').forEach((el) => {
      el.addEventListener('click', () => {
        this.rewardsTab = (el as HTMLElement).dataset.rewtab as 'missions' | 'daily' | 'cosmetics';
        this.rerenderCurrent();
      });
    });
    this.root.querySelector('#btn-claim-daily')?.addEventListener('click', () => {
      this.engine.claimDailyLogin();
    });
    this.root.querySelectorAll('[data-cosmetic]').forEach((el) => {
      el.addEventListener('click', () => {
        this.engine.equipCosmetic((el as HTMLElement).dataset.cosmetic!);
      });
    });
    this.root.querySelectorAll('.btn-team-pick').forEach((el) => {
      el.addEventListener('click', () => {
        const t = parseInt((el as HTMLElement).dataset.team || '1', 10);
        this.engine.setOnlineTeam(t);
      });
    });
  }

  private renderPause(snap: HudSnapshot): void {
    this.root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(440px,92vw);text-align:center;">
          <div class="modal-title" style="margin-bottom:6px;">${snap.isTraining ? 'TRAINING PAUSED' : 'PAUSED'}</div>
          ${snap.netInMatch ? `<div style="font-size:12px;color:#fbbf24;margin-bottom:10px;padding:6px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);">Online Match Active — Local menu paused only; server match continues live.</div>` : ''}
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button class="btn btn-primary" id="btn-resume">RESUME</button>
            <button class="btn" id="btn-settings">SETTINGS</button>
            <button class="btn" id="btn-controls">CONTROLS</button>
            <button class="btn" id="btn-pause-report">REPORT PLAYER</button>
            <button class="btn" id="btn-restart">${snap.isTraining ? 'RESET TRAINING' : 'RESTART MATCH'}</button>
            <button class="btn btn-danger" id="btn-ask-leave">${snap.isTraining ? 'RETURN TO LOBBY' : 'LEAVE MATCH'}</button>
          </div>
        </div>
      </div>
      ${this.modal === 'confirm_leave' ? `
        <div class="modal-backdrop" style="z-index:60;">
          <div class="modal-card" style="width:min(380px,90vw);text-align:center;">
            <div class="modal-title" style="font-size:32px;margin-bottom:8px;">LEAVE MATCH?</div>
            <p style="font-size:14px;color:#cbd5e1;margin-bottom:16px;">Your current match progress will be abandoned and you will return to the main lobby.</p>
            <div style="display:flex;gap:10px;justify-content:center;">
              <button class="btn" id="btn-cancel-leave">STAY</button>
              <button class="btn btn-danger" id="btn-confirm-leave">LEAVE</button>
            </div>
          </div>
        </div>
      ` : ''}
      ${this.modal === 'settings' ? this.settingsModalHtml(snap.settings) : ''}
      ${this.modal === 'controls' ? this.controlsModalHtml() : ''}
      ${this.modal === 'report' ? this.reportModalHtml(snap) : ''}
    `;
    this.root.querySelector('#btn-resume')?.addEventListener('click', () => {
      this.modal = 'none';
      this.engine.resumeMatch();
    });
    this.root.querySelector('#btn-settings')?.addEventListener('click', () => {
      this.modal = 'settings';
      this.renderPause(this.lastSnap!);
    });
    this.root.querySelector('#btn-controls')?.addEventListener('click', () => {
      this.modal = 'controls';
      this.renderPause(this.lastSnap!);
    });
    this.root.querySelector('#btn-pause-report')?.addEventListener('click', () => {
      this.modal = 'report';
      this.renderPause(this.lastSnap!);
    });
    this.root.querySelector('#btn-restart')?.addEventListener('click', () => {
      this.modal = 'none';
      if (snap.isTraining) this.engine.startTrainingGround();
      else this.engine.startMatch();
    });
    this.root.querySelector('#btn-ask-leave')?.addEventListener('click', () => {
      if (snap.isTraining) {
        this.modal = 'none';
        this.engine.returnToMenu();
      } else {
        this.modal = 'confirm_leave';
        this.renderPause(this.lastSnap!);
      }
    });
    this.root.querySelector('#btn-cancel-leave')?.addEventListener('click', () => {
      this.modal = 'none';
      this.renderPause(this.lastSnap!);
    });
    this.root.querySelector('#btn-confirm-leave')?.addEventListener('click', () => {
      this.modal = 'none';
      this.engine.returnToMenu();
    });
    this.bindModalEvents();
  }

  private renderSpectatorHud(snap: HudSnapshot): void {
    if (!snap.spectateHudVisible) {
      this.root.innerHTML = `
        <button class="btn" id="btn-spec-showhud" style="position:fixed;top:14px;right:14px;padding:5px 12px;font-size:11px;opacity:0.78;pointer-events:auto;">SHOW HUD (H)</button>
      `;
      this.root.querySelector('#btn-spec-showhud')?.addEventListener('click', () => this.engine.toggleSpectateHud());
      return;
    }

    const hpPct = Math.max(0, Math.min(100, snap.spectateHp));
    const camBadge = snap.spectateCamMode === 'free'
      ? `FREE CAM • ${snap.spectateObserverSpeed} m/s`
      : snap.spectateCamMode.toUpperCase();
    const zoneLabel = `ZONE P${snap.zonePhase} • ${snap.zoneState.toUpperCase()} ${formatTime(snap.zoneTimer)}`;
    this.root.innerHTML = `
      <div style="position:fixed;top:14px;left:50%;transform:translateX(-50%);display:flex;flex-wrap:wrap;align-items:center;gap:10px;background:rgba(12,18,28,0.88);border:1px solid rgba(245,158,11,0.45);padding:7px 16px;font-family:'Rajdhani',sans-serif;color:#f8fafc;z-index:42;pointer-events:auto;font-size:12px;">
        <b style="color:#fbbf24;letter-spacing:0.14em;">● ${snap.netSpectatingOnline ? 'LIVE OBSERVER' : 'SPECTATING'}</b>
        <span>ALIVE: <b>${snap.spectateTargetCount || snap.alive}</b></span>
        <span>TEAMS: <b>${snap.spectateTeamsAlive}</b></span>
        <span>ELIMS: <b>${snap.spectateTotalKills}</b></span>
        <span style="color:#38bdf8;">${zoneLabel}</span>
        <span>TIME: <b>${formatTime(snap.spectateMatchTime)}</b></span>
        <span style="padding:2px 7px;background:rgba(168,85,247,0.28);border:1px solid #a855f7;">${camBadge}</span>
        ${snap.netSpectatingOnline ? `<span style="color:#94a3b8;">${snap.spectateCount} watching${snap.spectateFullAccess ? ' • FULL ACCESS' : ''}</span>` : ''}
      </div>

      ${snap.spectateKillFeed.length > 0 ? `
        <div style="position:fixed;top:60px;right:14px;width:270px;display:flex;flex-direction:column;gap:4px;pointer-events:none;z-index:41;">
          ${snap.spectateKillFeed.slice(0, 5).map((k) => `
            <div style="background:rgba(12,18,28,0.8);border-right:3px solid ${k.headshot ? '#f43f5e' : '#f59e0b'};padding:4px 9px;font-size:11px;display:flex;justify-content:space-between;gap:6px;">
              <span><b>${k.killer}</b> <span style="color:#94a3b8;">[${k.weapon}${k.headshot ? ' HS' : ''}]</span> ${k.victim}</span>
              <span style="color:#64748b;">${formatTime(k.time)}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div style="position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:rgba(12,18,28,0.92);border:1px solid rgba(245,158,11,0.55);padding:12px 18px;display:flex;flex-direction:column;gap:8px;min-width:min(680px,95vw);font-family:'Rajdhani',sans-serif;color:#f8fafc;z-index:42;pointer-events:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;">
          <div>
            <div style="font-size:10px;letter-spacing:0.18em;color:#fbbf24;">
              ${snap.spectateCamMode === 'free' ? 'OBSERVER FREE CAMERA — DRAG OR LOCK TO LOOK • WASD FLY • SPACE/CTRL UP/DOWN • WHEEL SPEED' : `TARGET ${(snap.spectateTargetCount > 0 ? (snap.spectateTargetIdx % snap.spectateTargetCount) + 1 : 0)}/${snap.spectateTargetCount} • ${snap.spectateIsBot ? 'AI BOT' : 'PLAYER'} • TEAM ${snap.spectateTeam}`}
            </div>
            ${snap.spectateCamMode !== 'free' ? `
              <div style="display:flex;align-items:center;gap:10px;margin-top:2px;">
                <span style="font-size:21px;font-weight:700;">${snap.spectateName || 'WAITING...'}</span>
                <span style="font-size:12px;color:#22c55e;"><b>${hpPct}</b> HP</span>
                <span style="font-size:12px;color:#38bdf8;">ARMOR <b>${snap.spectateArmor}</b></span>
                <span style="font-size:12px;color:#f87171;">KILLS <b>${snap.spectateKills}</b></span>
                <span style="font-size:12px;color:#cbd5e1;">${snap.spectateWeapon}</span>
              </div>
              <div style="width:240px;height:5px;background:rgba(255,255,255,0.14);margin-top:4px;">
                <div style="height:100%;width:${hpPct}%;background:${hpPct > 50 ? '#22c55e' : hpPct > 25 ? '#f59e0b' : '#ef4444'};"></div>
              </div>
            ` : ''}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <button class="btn" style="padding:5px 10px;font-size:11px;" id="btn-spec-prev">◀ PREV (Q)</button>
            <button class="btn" style="padding:5px 10px;font-size:11px;" id="btn-spec-next">NEXT (E) ▶</button>
            <button class="btn ${snap.spectateCamMode === 'tpp' ? 'btn-primary' : ''}" style="padding:5px 9px;font-size:11px;" data-speccm="tpp">TPP</button>
            <button class="btn ${snap.spectateCamMode === 'fpp' ? 'btn-primary' : ''}" style="padding:5px 9px;font-size:11px;" data-speccm="fpp">FPP</button>
            <button class="btn ${snap.spectateCamMode === 'cinematic' ? 'btn-primary' : ''}" style="padding:5px 9px;font-size:11px;" data-speccm="cinematic">CINE</button>
            <button class="btn ${snap.spectateCamMode === 'overhead' ? 'btn-primary' : ''}" style="padding:5px 9px;font-size:11px;" data-speccm="overhead">TOP</button>
            <button class="btn ${snap.spectateCamMode === 'free' ? 'btn-primary' : ''}" style="padding:5px 9px;font-size:11px;" data-speccm="free">FREE (F)</button>
            <button class="btn" style="padding:5px 9px;font-size:11px;" id="btn-spec-hidehud">HIDE (H)</button>
            <button class="btn btn-danger" style="padding:5px 10px;font-size:11px;" id="btn-spec-exit">${snap.netSpectatingOnline ? 'LEAVE (ESC)' : 'RESULTS (ESC)'}</button>
          </div>
        </div>
      </div>
    `;
    this.root.querySelector('#btn-spec-prev')?.addEventListener('click', () => this.engine.cycleSpectate(-1));
    this.root.querySelector('#btn-spec-next')?.addEventListener('click', () => this.engine.cycleSpectate(1));
    this.root.querySelectorAll('[data-speccm]').forEach((el) => {
      el.addEventListener('click', () => this.engine.setSpectateCamMode((el as HTMLElement).dataset.speccm as 'tpp' | 'fpp' | 'free' | 'cinematic' | 'overhead'));
    });
    this.root.querySelector('#btn-spec-hidehud')?.addEventListener('click', () => this.engine.toggleSpectateHud());
    this.root.querySelector('#btn-spec-exit')?.addEventListener('click', () => this.engine.stopSpectate());
  }

  private customMatchModalHtml(snap: HudSnapshot): string {
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(860px,96vw);max-height:90vh;overflow-y:auto;">
          <div class="modal-header">
            <div class="modal-title">CUSTOM &amp; PRIVATE MATCHES</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin-bottom:10px;">
            <div class="field"><label>Server URL</label><input type="text" id="cm-url" value="${this.serverUrlDraft}" /></div>
            <div class="field"><label>Match Name</label><input type="text" id="cm-name" value="${snap.settings.playerName}'s Scrim" maxlength="36" /></div>
            <div class="field"><label>Room Code (optional)</label><input type="text" id="cm-code" placeholder="AUTO" maxlength="8" /></div>
            <div class="field"><label>Password (hashed server-side)</label><input type="password" id="cm-pass" placeholder="Leave blank for open" /></div>
            <div class="field"><label>Map</label><select id="cm-map">${MAP_DEFS.map((m) => `<option value="${m.id}" ${snap.selectedMapId === m.id ? 'selected' : ''}>${m.name}</option>`).join('')}</select></div>
            <div class="field"><label>Mode</label><select id="cm-mode"><option value="solo">Solo</option><option value="duo">Duo</option><option value="squad" selected>Squad</option></select></div>
            <div class="field"><label>Max Players (2–20)</label><input type="number" id="cm-max" min="2" max="20" value="20" /></div>
            <div class="field"><label>Duration (min)</label><input type="number" id="cm-dur" min="5" max="45" value="20" /></div>
            <div class="field"><label>Safe-Zone Speed</label><select id="cm-zone"><option value="0.75">Slow (0.75x)</option><option value="1.0" selected>Standard (1.0x)</option><option value="1.5">Fast (1.5x)</option><option value="2.0">Turbo (2.0x)</option></select></div>
            <div class="field"><label>Loot Density</label><select id="cm-loot"><option value="low">Low</option><option value="normal" selected>Normal</option><option value="high">High</option><option value="ultra">Ultra</option></select></div>
            <div class="field"><label>Start Condition</label><select id="cm-start"><option value="host" selected>Host Starts</option><option value="full">Auto when Full</option><option value="min_players">Auto at Min Players</option></select></div>
            <div class="field"><label>Min Players (if auto)</label><input type="number" id="cm-minp" min="2" max="20" value="2" /></div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin-bottom:12px;font-size:12px;">
            <label><input type="checkbox" id="cm-priv" checked /> Private Match</label>
            <label><input type="checkbox" id="cm-bots" checked /> Fill Empty Slots with AI Bots</label>
            <label><input type="checkbox" id="cm-spec" checked /> Allow Spectators</label>
            <button class="btn btn-primary" id="btn-cm-create" style="margin-left:auto;">CREATE CUSTOM MATCH</button>
            <button class="btn" id="btn-cm-refresh">REFRESH ROOMS</button>
          </div>
          <div style="font-size:12px;color:#fbbf24;font-weight:700;margin-bottom:6px;">LIVE ROOMS (${snap.netCustomRooms.length})</div>
          ${snap.netCustomRooms.length === 0 ? `<div style="font-size:12px;color:#94a3b8;padding:12px;background:rgba(15,23,42,0.55);">No active rooms found. Ensure the Node server is running on <code>${this.serverUrlDraft}</code>.</div>` : snap.netCustomRooms.map((r) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;background:rgba(30,41,59,0.7);border-left:3px solid ${r.state === 'playing' ? '#22c55e' : '#38bdf8'};margin-top:5px;font-size:12px;flex-wrap:wrap;">
              <div>
                <b>${r.hasPassword ? '🔒 ' : ''}${r.name}</b> (${r.roomId}) • ${r.state.toUpperCase()} • ${getMapDef(r.mapId).name} • ${r.mode.toUpperCase()}
                <div style="font-size:11px;color:#94a3b8;">${r.playerCount}/${r.maxPlayers} players • ${r.aliveCount} alive • ${r.spectatorCount} watching ${r.customConfig ? `• Loot: ${r.customConfig.lootLevel.toUpperCase()} • Zone: ${r.customConfig.zoneSpeedMult}x` : ''}</div>
              </div>
              <div style="display:flex;gap:6px;">
                <button class="btn" style="padding:4px 10px;font-size:11px;" data-cmjoin="${r.roomId}:${r.hasPassword ? '1' : '0'}">JOIN</button>
                ${r.allowSpectators ? `<button class="btn btn-primary" style="padding:4px 10px;font-size:11px;" data-cmspec="${r.roomId}:${r.hasPassword ? '1' : '0'}">SPECTATE</button>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  private tournamentsModalHtml(snap: HudSnapshot): string {
    const active = snap.netActiveTournament;
    return `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(900px,96vw);max-height:90vh;overflow-y:auto;">
          <div class="modal-header">
            <div class="modal-title">TOURNAMENTS &amp; BRACKETS</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
            <button class="btn ${this.tournamentTab === 'browse' ? 'btn-primary' : ''}" data-trntab="browse" style="padding:6px 12px;font-size:12px;">BROWSE (${snap.netTournaments.length})</button>
            <button class="btn ${this.tournamentTab === 'create' ? 'btn-primary' : ''}" data-trntab="create" style="padding:6px 12px;font-size:12px;">CREATE TOURNAMENT</button>
            ${active ? `<button class="btn ${this.tournamentTab === 'detail' ? 'btn-primary' : ''}" data-trntab="detail" style="padding:6px 12px;font-size:12px;">ACTIVE: ${active.name}</button>` : ''}
            <button class="btn" id="btn-trn-refresh" style="padding:6px 12px;font-size:12px;margin-left:auto;">REFRESH</button>
          </div>

          ${this.tournamentTab === 'browse' ? `
            ${snap.netTournaments.length === 0 ? `<div style="font-size:13px;color:#94a3b8;padding:18px;text-align:center;">No tournaments yet. Click <b>CREATE TOURNAMENT</b> to launch a multi-round bracket!</div>` : snap.netTournaments.map((t) => `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;background:rgba(30,41,59,0.72);border-left:3px solid ${t.status === 'completed' ? '#fbbf24' : t.status === 'in_progress' ? '#22c55e' : '#38bdf8'};margin-bottom:7px;font-size:12px;flex-wrap:wrap;">
                <div>
                  <b style="font-size:15px;">${t.name}</b> • <span style="color:#fbbf24;">${t.status.toUpperCase()}</span>
                  <div style="color:#94a3b8;">${getMapDef(t.mapId).name} • ${t.mode.toUpperCase()} • ${t.teamCount}/${t.maxTeams} Teams (${t.teamSize}/team, limit ${t.playerLimit}) • Host: ${t.organizerName}</div>
                  ${t.announcement ? `<div style="color:#fbbf24;margin-top:2px;"><b>${t.announcement}</b></div>` : ''}
                </div>
                <button class="btn btn-primary" data-trnopen="${t.id}" style="padding:5px 12px;font-size:12px;">OPEN</button>
              </div>
            `).join('')}
          ` : this.tournamentTab === 'create' ? `
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;">
              <div class="field"><label>Tournament Name</label><input type="text" id="trn-name" value="APEX Championship" maxlength="48" /></div>
              <div class="field"><label>Map</label><select id="trn-map">${MAP_DEFS.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}</select></div>
              <div class="field"><label>Mode</label><select id="trn-mode"><option value="solo">Solo</option><option value="duo">Duo</option><option value="squad" selected>Squad</option></select></div>
              <div class="field"><label>Max Teams (2–16)</label><input type="number" id="trn-maxt" min="2" max="16" value="8" /></div>
              <div class="field"><label>Team Size (1–4)</label><input type="number" id="trn-tsize" min="1" max="4" value="4" /></div>
              <div class="field"><label>Rounds (1–4)</label><input type="number" id="trn-rounds" min="1" max="4" value="3" /></div>
              <div class="field"><label>Loot Rules</label><select id="trn-loot"><option value="low">Low</option><option value="normal" selected>Normal</option><option value="high">High</option><option value="ultra">Ultra</option></select></div>
              <div class="field"><label>Win Points</label><input type="number" id="trn-winp" min="1" max="50" value="10" /></div>
              <div class="field"><label>Kill Points</label><input type="number" id="trn-killp" min="0" max="10" value="1" /></div>
              <div class="field"><label>Schedule (ISO)</label><input type="text" id="trn-sched" value="${new Date(Date.now() + 3600_000).toISOString()}" /></div>
            </div>
            <button class="btn btn-primary" id="btn-trn-create" style="margin-top:12px;width:100%;">CREATE TOURNAMENT</button>
          ` : active ? `
            ${active.announcement ? `<div style="background:rgba(245,158,11,0.2);border:1px solid #fbbf24;padding:10px 14px;margin-bottom:10px;font-size:15px;font-weight:700;color:#fde68a;text-align:center;">${active.announcement}</div>` : ''}
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;font-size:12px;">
              <span><b>${active.name}</b> • ${getMapDef(active.mapId).name} • ${active.mode.toUpperCase()} • ${active.teams.length}/${active.maxTeams} Teams • ${active.status.toUpperCase()}</span>
              <span style="display:flex;gap:6px;flex-wrap:wrap;">
                ${active.status === 'registration' && active.teams.length >= 2 ? `<button class="btn btn-primary" id="btn-trn-bracket" style="padding:4px 10px;font-size:11px;">GENERATE BRACKET</button>` : ''}
                <button class="btn" id="btn-trn-host" style="padding:4px 10px;font-size:11px;">HOST MATCH ROOM</button>
              </span>
            </div>
            ${active.status === 'registration' ? `
              <div style="display:flex;gap:8px;margin-bottom:12px;">
                <input type="text" id="trn-reg-name" placeholder="Your Team Name" maxlength="28" style="flex:1;background:#0f172a;color:#fff;border:1px solid #475569;padding:6px 10px;" />
                <button class="btn btn-primary" id="btn-trn-reg" style="padding:6px 14px;font-size:12px;">REGISTER TEAM</button>
              </div>
            ` : ''}

            <div style="font-size:12px;color:#38bdf8;font-weight:700;margin-top:8px;">TOURNAMENT LEADERBOARD</div>
            <div style="margin-top:4px;font-size:12px;">
              ${(active.leaderboard || []).map((row) => `
                <div style="display:flex;justify-content:space-between;padding:5px 8px;background:rgba(30,41,59,0.65);margin-top:3px;">
                  <span><b>#${row.rank} ${row.name}</b> <span style="color:#94a3b8;">(${row.captainName})</span></span>
                  <span>${row.wins}W / ${row.losses}L • ${row.kills}K • <b style="color:#fbbf24;">${row.points} PTS</b></span>
                </div>
              `).join('') || '<div style="color:#94a3b8;font-size:12px;">No teams registered yet.</div>'}
            </div>

            ${active.teams.length > 0 && active.status === 'registration' ? `
              <div style="font-size:11px;color:#94a3b8;margin-top:10px;">
                Registered: ${active.teams.map((tm) => `<span style="margin-right:8px;">${tm.name} <button class="btn btn-danger" data-trnwd="${active.id}:${tm.id}" style="padding:1px 5px;font-size:10px;">✕</button></span>`).join('')}
              </div>
            ` : ''}

            ${active.brackets.length > 0 ? `
              <div style="font-size:12px;color:#fbbf24;font-weight:700;margin-top:14px;">MULTI-ROUND BRACKET</div>
              <div style="display:grid;grid-template-columns:repeat(${active.brackets.length},minmax(190px,1fr));gap:10px;overflow-x:auto;margin-top:6px;">
                ${active.brackets.map((round, rIdx) => `
                  <div style="display:flex;flex-direction:column;gap:8px;">
                    <div style="font-size:11px;color:#94a3b8;font-weight:700;">ROUND ${rIdx + 1}</div>
                    ${round.map((m) => {
                      const tA = active.teams.find((x) => x.id === m.teamAId);
                      const tB = active.teams.find((x) => x.id === m.teamBId);
                      const canScore = m.status !== 'completed' && tA && tB;
                      return `
                        <div style="padding:7px;background:rgba(15,23,42,0.82);border:1px solid ${m.status === 'completed' ? '#22c55e' : 'rgba(148,163,184,0.28)'};font-size:11px;">
                          <div style="color:#fbbf24;font-size:10px;margin-bottom:3px;">${m.label} • ${m.status.toUpperCase()}</div>
                          <div style="display:flex;justify-content:space-between;">
                            <span style="color:${m.winnerTeamId === m.teamAId ? '#22c55e' : '#f8fafc'};">${tA?.name || 'TBD'}</span>
                            <b>${m.scoreA}</b>
                          </div>
                          <div style="display:flex;justify-content:space-between;">
                            <span style="color:${m.winnerTeamId === m.teamBId ? '#22c55e' : '#f8fafc'};">${tB?.name || (m.teamAId ? 'BYE' : 'TBD')}</span>
                            <b>${m.scoreB}</b>
                          </div>
                          ${canScore ? `
                            <div style="display:flex;gap:4px;margin-top:5px;">
                              <button class="btn" style="flex:1;padding:2px 4px;font-size:10px;" data-trnwin="${active.id}:${rIdx}:${m.id}:${tA.id}">WIN A</button>
                              <button class="btn" style="flex:1;padding:2px 4px;font-size:10px;" data-trnwin="${active.id}:${rIdx}:${m.id}:${tB.id}">WIN B</button>
                            </div>
                          ` : ''}
                        </div>
                      `;
                    }).join('')}
                  </div>
                `).join('')}
              </div>
            ` : ''}
          ` : `<div style="color:#94a3b8;font-size:13px;">Select a tournament from Browse.</div>`}
        </div>
      </div>
    `;
  }

  private renderResult(snap: HudSnapshot): void {
    if (snap.spectating) {
      this.renderSpectatorHud(snap);
      return;
    }

    const win = snap.phase === 'victory';
    const acc = snap.stats.shotsFired > 0 ? Math.round((snap.stats.shotsHit / snap.stats.shotsFired) * 100) : 0;
    const placeBonus = win ? 400 : Math.max(20, (snap.stats.total - snap.stats.placement) * 18);
    const sr = snap.lastMatchResult;
    const xp = sr ? sr.xpEarned : placeBonus + snap.stats.kills * 120 + Math.round(snap.stats.damageDealt * 0.4) + Math.round(snap.stats.matchTime * 1.2);
    const bp = sr ? sr.bpEarned : Math.round(xp * 0.55);
    const tierObj = getRankForRp(sr ? sr.newRp : snap.profile.rp);
    const tier = sr ? `${sr.newRank.toUpperCase()} (${sr.rpDelta >= 0 ? '+' : ''}${sr.rpDelta} RP)` : `${tierObj.name.toUpperCase()} (LOCAL)`;
    this.root.innerHTML = `
      <div class="result-screen">
        <div class="result-card ${win ? '' : 'defeat'}">
          <div style="font-size:13px;letter-spacing:0.24em;color:${win ? '#fbbf24' : '#f87171'};font-weight:700;">
            RANK #${snap.stats.placement} / ${snap.stats.total} &nbsp;•&nbsp; TIER: ${tier}
          </div>
          <div class="result-title ${win ? 'win' : 'loss'}">
            ${win ? 'CHICKEN DINNER!' : 'ELIMINATED'}
          </div>
          <div style="color:#cbd5e1;font-size:15px;letter-spacing:0.06em;">
            ${win ? 'Winner Winner Chicken Dinner — Last Survivor Standing!' : `Eliminated by ${snap.stats.causeOfDeath || 'COMBAT'}`}
          </div>
          <div class="result-stats">
            <div class="r-stat"><b>${snap.stats.kills}</b><span>Kills</span></div>
            <div class="r-stat"><b>${snap.stats.damageDealt}</b><span>Damage</span></div>
            <div class="r-stat"><b>${formatTime(snap.stats.matchTime)}</b><span>Survived</span></div>
            <div class="r-stat"><b>${acc}%</b><span>Accuracy</span></div>
            <div class="r-stat"><b>+${xp} XP</b><span>Experience</span></div>
            <div class="r-stat"><b>+${bp} BP</b><span>Rewards</span></div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:12px;justify-content:center;">
            ${!win && snap.lastReplay ? `<button class="btn" id="btn-killcam" style="border-color:#f87171;">KILL CAM</button>` : ''}
            ${snap.lastReplay ? `<button class="btn" id="btn-full-replay" style="border-color:#38bdf8;">FULL REPLAY</button>` : ''}
            ${!win && snap.alive > 1 ? `<button class="btn" id="btn-spectate">SPECTATE MATCH</button>` : ''}
            <button class="btn" id="btn-res-report">REPORT</button>
            <button class="btn btn-primary" id="btn-again">PLAY AGAIN</button>
            <button class="btn" id="btn-menu">MAIN MENU</button>
          </div>
        </div>
      </div>
      ${this.modal === 'report' ? this.reportModalHtml(snap) : ''}
    `;
    this.root.querySelector('#btn-killcam')?.addEventListener('click', () => this.engine.watchKillCam());
    this.root.querySelector('#btn-full-replay')?.addEventListener('click', () => this.engine.watchLastReplay());
    this.root.querySelector('#btn-spectate')?.addEventListener('click', () => this.engine.startSpectate());
    this.root.querySelector('#btn-res-report')?.addEventListener('click', () => {
      this.modal = 'report';
      this.renderResult(this.lastSnap!);
    });
    this.root.querySelector('#btn-again')?.addEventListener('click', () => this.engine.startMatch());
    this.root.querySelector('#btn-menu')?.addEventListener('click', () => this.engine.returnToMenu());
    if (this.modal === 'report') this.bindModalEvents();
  }

  private renderHud(snap: HudSnapshot): void {
    // Compute compass heading string
    const deg = (((-snap.yaw * 180) / Math.PI) % 360 + 360) % 360;
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const headingLabel = `${dirs[Math.round(deg / 45) % 8]} ${String(Math.round(deg)).padStart(3, '0')}°`;

    const hpColor = snap.health > 60 ? '#22c55e' : snap.health > 30 ? '#f59e0b' : '#ef4444';

    this.root.innerHTML = `
      <div class="hud-layer">
        ${snap.damageFlash > 0.02 ? `<div class="damage-vignette" style="opacity:${snap.damageFlash.toFixed(2)};"></div>` : ''}
        ${snap.stunFlash > 0.02 ? `<div style="position:fixed;inset:0;background:#ffffff;opacity:${Math.min(0.95, snap.stunFlash).toFixed(2)};pointer-events:none;z-index:60;"></div>` : ''}
        ${snap.damageDirAlpha > 0.03 ? `<div style="position:fixed;top:50%;left:50%;width:180px;height:180px;margin:-90px 0 0 -90px;pointer-events:none;opacity:${snap.damageDirAlpha.toFixed(2)};transform:rotate(${Math.round((-snap.damageDirAngle * 180) / Math.PI)}deg);"><div style="position:absolute;top:0;left:50%;transform:translateX(-50%);width:64px;height:10px;background:radial-gradient(ellipse at center,#ef4444,transparent 75%);border-radius:50%;"></div></div>` : ''}
        ${snap.reviveProgress > 0 ? `<div style="position:fixed;bottom:145px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.88);border:1px solid #22c55e;padding:8px 18px;width:240px;text-align:center;font-size:13px;"><div style="color:#4ade80;font-weight:700;">REVIVING ${snap.reviveTargetName} (${Math.round(snap.reviveProgress * 100)}%)</div><div style="height:6px;background:rgba(255,255,255,0.15);margin-top:5px;"><div style="height:100%;width:${Math.round(snap.reviveProgress * 100)}%;background:#22c55e;"></div></div></div>` : ''}
        ${snap.lowHealthWarning ? `<div style="position:fixed;inset:0;box-shadow:inset 0 0 90px rgba(220,38,38,0.65);pointer-events:none;z-index:20;"></div><div style="position:fixed;bottom:168px;left:50%;transform:translateX(-50%);color:#fca5a5;background:rgba(127,29,29,0.85);padding:4px 14px;font-size:12px;font-weight:700;letter-spacing:0.14em;pointer-events:none;">LOW HEALTH — HEAL [7/8/9]</div>` : ''}
        ${snap.outsideZone ? `<div class="zone-vignette"></div>` : ''}

        <div class="hud-top">
          ${snap.isTdm ? `
            <div style="position:fixed;top:14px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:14px;background:rgba(12,18,28,0.9);border:1px solid rgba(56,189,248,0.55);padding:6px 18px;font-family:'Teko',sans-serif;font-size:28px;line-height:1;z-index:20;">
              <span style="color:#38bdf8;">BLUE ${snap.tdmBlueScore}</span>
              <span style="font-size:18px;color:#fbbf24;font-family:'JetBrains Mono',monospace;">${formatTime(snap.tdmTimeLeft)}</span>
              <span style="color:#f43f5e;">${snap.tdmRedScore} RED</span>
              <span style="font-size:10px;color:#94a3b8;font-family:'Rajdhani',sans-serif;letter-spacing:0.12em;">FIRST TO ${snap.tdmTargetScore}</span>
            </div>
          ` : ''}
          <div class="stat-cluster">
            <div class="stat-box"><div class="stat-val accent">${snap.alive}</div><div class="stat-lbl">Alive</div></div>
            <div class="stat-box"><div class="stat-val">${snap.kills}</div><div class="stat-lbl">Kills</div></div>
            <div class="stat-box"><div class="stat-val">${formatTime(snap.matchTime)}</div><div class="stat-lbl">Time</div></div>
          </div>

          <div class="compass-bar">
            <div class="compass-caret"></div>
            ${headingLabel} &nbsp;•&nbsp; ${snap.perspective.toUpperCase()} &nbsp;•&nbsp; ${snap.stance.toUpperCase()}
          </div>

          <div class="stat-cluster">
            ${snap.settings.showFps || snap.devPerfOpen ? `<div class="stat-box" style="min-width:142px;text-align:left;padding:6px 9px;"><div class="stat-val" style="color:${snap.fps >= 45 ? '#22c55e' : snap.fps >= 25 ? '#f59e0b' : '#ef4444'};font-size:19px;">${snap.fps} FPS <span style="font-size:10px;color:#94a3b8;">[F3]</span></div><div class="stat-lbl">${snap.frameMs}ms · ${snap.drawCalls}DC · ${Math.round(snap.triangles / 1000)}kT</div>${snap.devPerfOpen ? `<div class="stat-lbl" style="font-size:9px;color:#38bdf8;">${snap.gpuGeometries}G · ${snap.gpuTextures}TX · SEC ${snap.activeChunk}</div><div class="stat-lbl" style="font-size:9px;color:#cbd5e1;">BOTS ${snap.activeBots}${snap.heapMb > 0 ? ` · ${snap.heapMb}MB` : ''}${snap.netConnected ? ` · ${snap.netPingMs}ms` : ''}</div>` : ''}</div>` : ''}
            <div class="stat-box"><div class="stat-val" style="color:${snap.outsideZone ? '#ef4444' : '#38bdf8'};">${formatTime(snap.zoneTimer)}</div><div class="stat-lbl">Zone ${snap.zonePhase}</div></div>
          </div>
        </div>

        ${snap.teammates.length > 0 ? `
          <div style="position:absolute;top:76px;left:16px;display:flex;flex-direction:column;gap:5px;min-width:170px;">
            ${snap.teammates.map((m) => `
              <div style="background:rgba(15,23,42,0.78);border-left:3px solid ${m.knocked ? '#f59e0b' : m.alive ? '#22c55e' : '#64748b'};padding:4px 8px;font-size:12px;">
                <div style="display:flex;justify-content:space-between;">
                  <b>${m.name}</b>
                  <span>${!m.alive ? 'DEAD' : m.knocked ? 'DOWN' : `${m.hp}%`}</span>
                </div>
                <div style="height:4px;background:rgba(255,255,255,0.12);margin-top:3px;">
                  <div style="height:100%;width:${m.alive ? Math.max(0, Math.min(100, m.hp)) : 0}%;background:${m.knocked ? '#f59e0b' : '#22c55e'};"></div>
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}

        <div class="kill-feed">
          ${snap.killFeed
            .map(
              (k) => `
            <div class="kill-item ${k.isPlayerInvolved ? 'highlight' : ''}">
              <span>${k.killer}</span>
              <span class="wep">[${k.weapon}${k.isHeadshot ? ' HS' : ''}]</span>
              <span>${k.victim}</span>
            </div>
          `
            )
            .join('')}
        </div>

        <div class="minimap-wrap">
          <canvas id="hud-minimap" class="minimap-canvas" width="176" height="176"></canvas>
          <div class="zone-banner ${snap.outsideZone ? 'danger' : ''}">
            <span>${snap.outsideZone ? 'OUTSIDE ZONE!' : snap.zoneState === 'shrinking' ? 'ZONE CLOSING' : 'SAFE ZONE'}</span>
            <span>${formatTime(snap.zoneTimer)}</span>
          </div>
        </div>

        ${snap.phase === 'countdown' ? `
          <div class="toast-banner" style="top:38%;font-size:48px;font-family:'Teko',sans-serif;padding:12px 42px;border-width:2px;">
            MATCH STARTS IN ${snap.countdownSec}
          </div>
        ` : snap.inAircraft ? `
          <div class="toast-banner interactive" style="top:138px;display:flex;align-items:center;gap:12px;">
            <span>AIRCRAFT (${snap.planeProgress}%) • ${snap.aircraftInsideView ? 'CARGO VIEW' : 'CHASE VIEW'}</span>
            <button class="btn" id="btn-ac-view" style="padding:4px 10px;font-size:12px;">[V] VIEW</button>
            <button class="btn btn-primary" id="btn-ac-jump" style="padding:5px 14px;font-size:13px;">JUMP [F/SPACE]</button>
          </div>
        ` : snap.isDropping ? `
          <div class="toast-banner interactive" style="top:${snap.toast ? 156 : 112}px;display:flex;align-items:center;gap:12px;">
            <span>ALT: ${snap.altitude}M • ${snap.descentSpeedMs} M/S • WIND: ${snap.windSpeedMs} M/S</span>
            ${!snap.hasParachute ? `<button class="btn btn-primary" id="btn-open-chute" style="padding:4px 12px;font-size:12px;">OPEN CHUTE [SPACE]</button>` : `<span style="color:#22c55e;">CHUTE OPEN</span>`}
          </div>
        ` : ''}

        ${snap.toast ? `<div class="toast-banner" ${snap.isTraining ? 'style="top:72px;left:58%;max-width:44vw;font-size:12px;"' : ''}>${snap.toast}</div>` : ''}

        ${snap.isScopedSniper ? `
          <div class="scope-overlay">
            <div class="scope-h"></div>
            <div class="scope-v"></div>
            <div class="scope-tag">${snap.scopeZoomLabel}</div>
          </div>
        ` : !snap.isDropping && !snap.inVehicle ? `
          <div class="crosshair" style="transform:translate(-50%,-50%) scale(${snap.isAiming ? 0.72 : 1});">
            <div class="ch-line ch-top"></div>
            <div class="ch-line ch-bot"></div>
            <div class="ch-line ch-left"></div>
            <div class="ch-line ch-right"></div>
            <div class="ch-line ch-dot"></div>
          </div>
        ` : ''}

        ${snap.hitMarkerTimer > 0 ? `
          <div class="hit-marker ${snap.hitMarkerHeadshot ? 'head' : ''}">
            <span></span><span></span><span></span><span></span>
          </div>
        ` : ''}

        ${snap.reloadProgress > 0 ? `
          <div class="action-progress">
            RELOADING...
            <div class="progress-track"><div class="progress-fill" style="width:${Math.round(snap.reloadProgress * 100)}%;"></div></div>
          </div>
        ` : snap.healProgress > 0 ? `
          <div class="action-progress">
            ${snap.healLabel}
            <div class="progress-track"><div class="progress-fill" style="width:${Math.round(snap.healProgress * 100)}%;background:#22c55e;"></div></div>
          </div>
        ` : ''}

        ${snap.prompt ? `
          <div class="prompt-pill">
            <span class="key-cap">${snap.prompt.key}</span>
            <span>${snap.prompt.label}</span>
            ${snap.prompt.sublabel ? `<span style="color:#94a3b8;font-size:12px;">${snap.prompt.sublabel}</span>` : ''}
          </div>
        ` : ''}

        ${snap.inVehicle ? `
          <div class="vehicle-dash" style="min-width:290px;">
            <div>
              <div style="font-size:11px;letter-spacing:0.14em;color:#94a3b8;">${snap.vehicleName.toUpperCase()} • ${snap.vehicleSeatLabel}</div>
              <div style="display:flex;align-items:baseline;gap:10px;">
                <div class="speed-num">${snap.vehicleSpeedKmh} <span style="font-size:18px;color:#cbd5e1;">KM/H</span></div>
                <span style="padding:2px 8px;background:rgba(245,158,11,0.2);border:1px solid #f59e0b;color:#fbbf24;font-weight:700;font-size:14px;">G:${snap.vehicleGear}</span>
              </div>
              <div style="font-size:10px;margin-top:3px;color:${snap.vehicleEngineOn ? '#22c55e' : '#ef4444'};font-weight:700;">
                ENG: ${snap.vehicleEngineOn ? 'ON' : 'OFF'} (${snap.vehicleEnginePct}%) ${snap.vehicleFlatTires > 0 ? `<span style="color:#f97316;">• ${snap.vehicleFlatTires} FLAT</span>` : ''}
              </div>
              <div style="font-size:9px;color:#94a3b8;margin-top:2px;">F Engine • H Horn • SPACE Drift • E Exit</div>
            </div>
            <div style="width:92px;">
              <div style="font-size:10px;color:#cbd5e1;margin-bottom:2px;">HULL ${snap.vehicleHealthPct}%</div>
              <div class="bar-bg thin"><div class="bar-fill" style="width:${snap.vehicleHealthPct}%;background:${snap.vehicleHealthPct < 30 ? '#ef4444' : '#f59e0b'};"></div></div>
              <div style="font-size:10px;color:#cbd5e1;margin:5px 0 2px;">FUEL ${snap.vehicleFuelPct}%</div>
              <div class="bar-bg thin"><div class="bar-fill" style="width:${snap.vehicleFuelPct}%;background:${snap.vehicleFuelPct < 20 ? '#ef4444' : '#22c55e'};"></div></div>
            </div>
          </div>
        ` : ''}

        ${snap.settings.showControlsHint && !snap.touchActive ? `
          <div class="controls-mini">
            <b>WASD</b> Move &nbsp; <b>SHIFT</b> Sprint<br/>
            <b>LMB/RMB</b> Shoot/Aim &nbsp; <b>R</b> Reload<br/>
            <b>C/Z</b> Crouch/Prone &nbsp; <b>V</b> TPP/FPP<br/>
            <b>E</b> Loot/Car &nbsp; <b>G</b> Grenade &nbsp; <b>4/5</b> Heal<br/>
            <b>M</b> Map &nbsp; <b>ESC</b> Pause
          </div>
        ` : ''}

        <div class="hud-bottom">
          <div class="vitals-panel">
            <div class="bar-row">
              <div class="bar-lbl">HP</div>
              <div class="bar-bg"><div class="bar-fill" style="width:${Math.round(snap.health)}%;background:${hpColor};"></div></div>
              <div style="width:32px;text-align:right;font-family:'JetBrains Mono',monospace;font-size:12px;">${Math.round(snap.health)}</div>
            </div>
            <div class="bar-row">
              <div class="bar-lbl">VEST</div>
              <div class="bar-bg thin"><div class="bar-fill" style="width:${Math.round(snap.armor)}%;background:#38bdf8;"></div></div>
              <div style="width:32px;text-align:right;font-size:11px;color:#38bdf8;">L${snap.armorLevel}</div>
            </div>
            <div class="bar-row">
              <div class="bar-lbl">HELM</div>
              <div class="bar-bg thin"><div class="bar-fill" style="width:${Math.round(snap.helmet)}%;background:#a855f7;"></div></div>
              <div style="width:32px;text-align:right;font-size:11px;color:#c084fc;">L${snap.helmetLevel}</div>
            </div>
            <div class="bar-row">
              <div class="bar-lbl">STM</div>
              <div class="bar-bg thin"><div class="bar-fill" style="width:${Math.round(snap.stamina)}%;background:#f59e0b;"></div></div>
              <div style="width:32px;text-align:right;font-size:10px;color:#94a3b8;">B${snap.backpackLevel}</div>
            </div>
            <div class="bar-row">
              <div class="bar-lbl">BOOST</div>
              <div class="bar-bg thin"><div class="bar-fill" style="width:${Math.round(snap.boost)}%;background:${snap.boostStage === 'FULL' ? '#f59e0b' : '#38bdf8'};"></div></div>
              <div style="width:32px;text-align:right;font-size:9px;color:${snap.boostStage === 'FULL' ? '#fbbf24' : '#94a3b8'};">${snap.boostStage}</div>
            </div>
            <div class="gear-row" style="flex-wrap:wrap;gap:4px;">
              <span class="gear-badge">[7] BND:${snap.bandages}</span>
              <span class="gear-badge">[8] AID:${snap.firstAids}</span>
              <span class="gear-badge">[9] MED:${snap.medkits}</span>
              <span class="gear-badge">[0] BOOST:${snap.energyDrinks + snap.painkillers + snap.syringes}</span>
              <span class="gear-badge">[G] FRAG:${snap.grenades}</span>
              <span class="gear-badge">[Q] SMK:${snap.smokes}</span>
              <span class="gear-badge">[T] STUN</span>
            </div>
          </div>

          <div class="weapons-panel">
            ${snap.weaponSlots
              .map((slot, i) =>
                slot
                  ? `
                <div class="wep-slot ${slot.active ? 'active' : ''}">
                  <div class="wep-name" style="color:${slot.active ? '#fbbf24' : '#cbd5e1'};">[${i + 1}] ${slot.shortName}</div>
                  <div style="font-size:10px;color:#94a3b8;letter-spacing:0.06em;">${slot.fireMode} • ${slot.scope}${slot.suppressor ? ' • SUP' : ''}${slot.extMag ? ' • EXT' : ''}</div>
                  <div class="wep-ammo">${slot.mag} <span>/ ${slot.reserve}</span></div>
                </div>
              `
                  : `<div class="wep-slot"><div class="wep-name">[${i + 1}] EMPTY</div></div>`
              )
              .join('')}
          </div>
        </div>

        ${snap.isTraining ? (() => {
          const ts = snap.trainingStats;
          const acc = ts.shotsFired > 0 ? Math.round((ts.shotsHit / ts.shotsFired) * 100) : 0;
          const avgDmg = ts.shotsHit > 0 ? Math.round(ts.totalDamage / ts.shotsHit) : 0;
          return `
            <div style="position:fixed;${snap.touchActive ? 'top:50px;left:8px;padding:5px 8px;font-size:9px;min-width:142px;' : 'top:76px;left:16px;padding:9px 12px;font-size:11px;min-width:205px;'}background:rgba(12,18,28,0.86);border-left:3px solid #22c55e;backdrop-filter:blur(6px);">
              <div style="color:#22c55e;font-weight:700;letter-spacing:0.1em;margin-bottom:3px;">${snap.touchActive ? 'TRAINING RANGE' : 'TRAINING RANGE • [U] MENU'}</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 8px;color:#e2e8f0;">
                <span>Shots: <b>${ts.shotsFired}</b></span><span>Hits: <b>${ts.shotsHit}</b></span>
                <span>Acc: <b style="color:#fbbf24;">${acc}%</b></span><span>HS: <b style="color:#f43f5e;">${ts.headshots}</b></span>
                ${snap.touchActive ? '' : `<span>Avg DMG: <b>${avgDmg}</b></span><span>Dist: <b>${ts.lastTargetDist}m</b></span><span>Reload: <b>${ts.lastReloadSec.toFixed(1)}s</b></span><span>React: <b>${ts.avgReactionMs}ms</b></span>`}
              </div>
              <div style="margin-top:4px;display:flex;gap:4px;">
                <button class="btn interactive" id="btn-tr-open" style="padding:2px 7px;font-size:9.5px;">${snap.touchActive ? 'MENU' : '[U] MENU'}</button>
                <button class="btn interactive" id="btn-tr-reset-hud" style="padding:2px 7px;font-size:9.5px;">RESET</button>
              </div>
            </div>
          `;
        })() : ''}

        ${snap.trainingMenuOpen ? `
          <div class="modal-backdrop interactive">
            <div class="modal-card" style="width:min(800px,96vw);max-height:90vh;overflow-y:auto;">
              <div class="modal-header">
                <div class="modal-title" style="font-size:34px;">TRAINING GROUND MENU</div>
                <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-tr-close">RESUME (U)</button>
              </div>
              <div style="font-size:12px;color:#fbbf24;font-weight:700;letter-spacing:0.12em;margin-bottom:6px;">WEAPONS (ALL CATEGORIES)</div>
              <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(125px,1fr));gap:6px;margin-bottom:12px;">
                ${(Object.keys(WEAPONS) as WeaponId[]).map((wid) => {
                  const wd = WEAPONS[wid];
                  return `<button class="btn" data-trwep="${wid}" style="padding:6px 8px;font-size:11px;flex-direction:column;gap:2px;"><b>${wd.shortName}</b><span style="font-size:9px;color:#94a3b8;">${wd.category.toUpperCase()}</span></button>`;
                }).join('')}
              </div>
              <div style="font-size:12px;color:#38bdf8;font-weight:700;letter-spacing:0.12em;margin-bottom:6px;">ATTACHMENTS (ACTIVE WEAPON)</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
                ${(['iron', 'reddot', 'holo', '2x', '3x', '4x', '6x', '8x'] as ScopeType[]).map((sc) => `<button class="btn" data-trscope="${sc}" style="padding:4px 9px;font-size:11px;">${SCOPE_CONFIG[sc].label}</button>`).join('')}
                <button class="btn" id="btn-tr-sup" style="padding:4px 9px;font-size:11px;border-color:#22c55e;">SUPPRESSOR</button>
                <button class="btn" id="btn-tr-ext" style="padding:4px 9px;font-size:11px;border-color:#22c55e;">EXT MAG</button>
              </div>
              <div style="font-size:12px;color:#f97316;font-weight:700;letter-spacing:0.12em;margin-bottom:6px;">GRENADE TRAJECTORY PREVIEW</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
                <button class="btn" data-trgren="frag" style="padding:5px 10px;font-size:11px;">FRAG ARC [G]</button>
                <button class="btn" data-trgren="smoke" style="padding:5px 10px;font-size:11px;">SMOKE ARC [Q]</button>
                <button class="btn" data-trgren="stun" style="padding:5px 10px;font-size:11px;">STUN ARC [T]</button>
                <label style="display:flex;align-items:center;gap:6px;font-size:12px;margin-left:8px;cursor:pointer;">
                  <input type="checkbox" id="chk-tr-arc" ${snap.trainingConfig.showTrajectory ? 'checked' : ''} /> Show Arc
                </label>
              </div>
              <div style="font-size:12px;color:#22c55e;font-weight:700;letter-spacing:0.12em;margin-bottom:6px;">TARGET SETTINGS</div>
              <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-bottom:14px;font-size:13px;">
                <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                  <input type="checkbox" id="chk-tr-moving" ${snap.trainingConfig.movingEnabled ? 'checked' : ''} /> Moving Targets
                </label>
                <label style="display:flex;align-items:center;gap:8px;">
                  Speed (${snap.trainingConfig.speedMult.toFixed(1)}x)
                  <input type="range" id="rng-tr-speed" min="0.5" max="2.0" step="0.1" value="${snap.trainingConfig.speedMult}" />
                </label>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                <button class="btn btn-primary" id="btn-tr-reset-all">RESET TARGETS &amp; STATS</button>
                <button class="btn btn-danger" id="btn-tr-lobby">RETURN TO LOBBY</button>
              </div>
            </div>
          </div>
        ` : snap.inventoryOpen ? `
          <div class="modal-backdrop" id="inv-backdrop">
            <div class="modal-card" style="width:min(740px,94vw);">
              <div class="modal-header">
                <div class="modal-title" style="font-size:34px;">INVENTORY • BACKPACK LV.${snap.backpackLevel} (${snap.backpackUsed}/${snap.backpackCap})</div>
                <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-inv">CLOSE (TAB)</button>
              </div>
              <div class="settings-grid">
                <div>
                  <div style="font-size:12px;color:#fbbf24;font-weight:700;letter-spacing:0.12em;margin-bottom:8px;">WEAPONS &amp; ATTACHMENTS <span style="font-size:10px;color:#94a3b8;font-weight:500;">(DRAG SLOTS TO SWAP)</span></div>
                  ${snap.weaponSlots.map((slot, i) => slot ? `
                    <div class="inv-slot" draggable="true" data-invslot="${i}" style="padding:9px 11px;background:rgba(30,41,59,0.74);border:1px solid ${slot.active ? '#f59e0b' : 'rgba(255,255,255,0.14)'};margin-bottom:8px;font-size:13px;display:flex;justify-content:space-between;align-items:center;">
                      <div>
                        <b>[${i + 1}] ${slot.shortName}</b> <span style="color:#fbbf24;font-size:11px;">(${slot.fireMode})</span> — ${slot.mag}/${slot.magSize}<br/>
                        <span style="color:#94a3b8;font-size:11px;">Scope: ${slot.scope} | Sup: ${slot.suppressor ? 'ON' : 'OFF'} | Ext: ${slot.extMag ? 'ON' : 'OFF'}</span>
                      </div>
                      <button class="btn btn-danger" style="padding:4px 9px;font-size:11px;" data-drop="${i}">DROP</button>
                    </div>
                  ` : `<div class="inv-slot" data-invslot="${i}" style="padding:9px 11px;background:rgba(30,41,59,0.35);border:1px dashed rgba(148,163,184,0.22);margin-bottom:8px;font-size:12px;color:#64748b;">[${i + 1}] EMPTY SLOT — DROP OR LOOT WEAPON</div>`).join('')}
                  ${snap.weaponSlots[0] && snap.weaponSlots[1] ? (() => {
                    const w1 = WEAPONS[snap.weaponSlots[0]!.id as WeaponId];
                    const w2 = WEAPONS[snap.weaponSlots[1]!.id as WeaponId];
                    const row = (lbl: string, a: number, b: number, max: number) => `
                      <div style="display:grid;grid-template-columns:46px 1fr 1fr;gap:6px;align-items:center;font-size:10px;margin-top:3px;">
                        <span style="color:#94a3b8;">${lbl}</span>
                        <div style="display:flex;align-items:center;gap:4px;"><div class="cmp-bar"><span style="width:${Math.min(100, (a / max) * 100)}%;background:${a >= b ? '#22c55e' : '#64748b'};"></span></div><b>${a}</b></div>
                        <div style="display:flex;align-items:center;gap:4px;"><div class="cmp-bar"><span style="width:${Math.min(100, (b / max) * 100)}%;background:${b >= a ? '#38bdf8' : '#64748b'};"></span></div><b>${b}</b></div>
                      </div>`;
                    return `
                      <div style="padding:8px 10px;background:rgba(15,23,42,0.75);border:1px solid rgba(255,255,255,0.1);margin:8px 0;">
                        <div style="display:grid;grid-template-columns:46px 1fr 1fr;gap:6px;font-size:10px;font-weight:700;">
                          <span style="color:#64748b;">VS</span><span style="color:#22c55e;">[1] ${w1.shortName}</span><span style="color:#38bdf8;">[2] ${w2.shortName}</span>
                        </div>
                        ${row('DMG', w1.damage, w2.damage, 100)}
                        ${row('RATE', Number(w1.fireRate.toFixed(1)), Number(w2.fireRate.toFixed(1)), 15)}
                        ${row('RNG', w1.range, w2.range, 450)}
                        ${row('MAG', w1.magSize, w2.magSize, 100)}
                      </div>
                    `;
                  })() : ''}
                  <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
                    <button class="btn" style="padding:6px 10px;font-size:12px;" id="btn-swap-12">SWAP 1⇄2</button>
                    <button class="btn" style="padding:6px 10px;font-size:12px;" id="btn-tog-sup">SUPPRESSOR (${snap.spareSuppressors})</button>
                    <button class="btn" style="padding:6px 10px;font-size:12px;" id="btn-tog-ext">EXT MAG (${snap.spareExtMags})</button>
                  </div>
                  <div style="margin-top:10px;font-size:11px;color:#cbd5e1;">
                    ${snap.activeWeaponId && snap.activeEffectiveStats ? (() => {
                      const wid = snap.activeWeaponId as WeaponId;
                      const compat = WEAPON_COMPAT[wid];
                      const es = snap.activeEffectiveStats;
                      const base = WEAPONS[wid];
                      const renderSlot = (slot: 'scope' | 'muzzle' | 'grip' | 'mag' | 'stock' | 'accessory', label: string) => {
                        const opts = compat[slot] as string[];
                        if (opts.length <= 1) return '';
                        return `
                          <div style="margin-top:6px;">
                            <span style="color:#94a3b8;font-weight:700;">${label}:</span>
                            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:2px;">
                              ${opts.map((v) => {
                                const meta = ATTACHMENT_CATALOG[v];
                                const cur = snap.activeAttachments?.[slot] ?? (slot === 'scope' ? 'iron' : 'none');
                                const active = cur === v;
                                const rCol = meta?.rarity === 'epic' ? '#a855f7' : meta?.rarity === 'rare' ? '#38bdf8' : '#94a3b8';
                                return `<button class="btn ${active ? 'btn-primary' : ''}" data-modslot="${slot}:${v}" title="${meta?.effectSummary || 'Standard'}" style="padding:3px 7px;font-size:10px;border-color:${active ? '#f59e0b' : rCol};">${v === 'none' ? 'NONE' : (meta?.label ?? v.toUpperCase())}</button>`;
                              }).join('')}
                            </div>
                          </div>
                        `;
                      };
                      return `
                        <div style="padding:8px;background:rgba(15,23,42,0.72);border-left:3px solid #f59e0b;margin-bottom:6px;">
                          <b style="color:#fbbf24;">${base.shortName} STATS (BEFORE → AFTER)</b>
                          <div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 8px;font-size:11px;margin-top:4px;">
                            <span>Mag: ${base.magSize} → <b style="color:#22c55e;">${es.magSize}</b></span>
                            <span>Reload: ${base.reloadTime}s → <b style="color:#22c55e;">${es.reloadTime}s</b></span>
                            <span>V-Recoil: 100% → <b style="color:#38bdf8;">${Math.round(es.recoilVMult * 100)}%</b></span>
                            <span>H-Recoil: 100% → <b style="color:#38bdf8;">${Math.round(es.recoilHMult * 100)}%</b></span>
                            <span>Hip Spread: 100% → <b style="color:#fbbf24;">${Math.round(es.hipSpreadMult * 100)}%</b></span>
                            <span>Muzzle: <b>${es.suppressed ? 'SUPPRESSED' : es.flashHidden ? 'NO FLASH' : 'STD'}</b></span>
                          </div>
                        </div>
                        ${renderSlot('scope', 'SCOPE')}
                        ${renderSlot('muzzle', 'MUZZLE')}
                        ${renderSlot('grip', 'GRIP')}
                        ${renderSlot('mag', 'MAGAZINE')}
                        ${renderSlot('stock', 'STOCK')}
                        ${renderSlot('accessory', 'ACCESSORY')}
                      `;
                    })() : '<span style="color:#64748b;">Equip a weapon to customize attachments.</span>'}
                  </div>
                </div>
                <div>
                  <div style="font-size:12px;color:#38bdf8;font-weight:700;letter-spacing:0.12em;margin-bottom:6px;">EQUIPPED GEAR &amp; BACKPACK</div>
                  ${(() => {
                    const capPct = Math.min(100, Math.round((snap.backpackUsed / Math.max(1, snap.backpackCap)) * 100));
                    const capCol = capPct > 85 ? '#ef4444' : capPct > 60 ? '#f59e0b' : '#22c55e';
                    return `
                      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:10px;font-size:11px;">
                        <div style="padding:7px;background:rgba(15,23,42,0.78);border-top:2px solid ${snap.helmetLevel > 0 ? '#38bdf8' : '#475569'};">
                          <b>HELMET LV.${snap.helmetLevel}</b>
                          <div style="color:#94a3b8;font-size:10px;">${Math.round(snap.helmet)}% DUR</div>
                        </div>
                        <div style="padding:7px;background:rgba(15,23,42,0.78);border-top:2px solid ${snap.armorLevel > 0 ? '#22c55e' : '#475569'};">
                          <b>ARMOR LV.${snap.armorLevel}</b>
                          <div style="color:#94a3b8;font-size:10px;">${Math.round(snap.armor)}% DUR</div>
                        </div>
                        <div style="padding:7px;background:rgba(15,23,42,0.78);border-top:2px solid ${capCol};">
                          <b>PACK LV.${snap.backpackLevel}</b>
                          <div style="height:4px;background:rgba(255,255,255,0.12);margin-top:3px;"><div style="height:100%;width:${capPct}%;background:${capCol};"></div></div>
                          <div style="color:#94a3b8;font-size:9px;">${snap.backpackUsed}/${snap.backpackCap} (${capPct}%)</div>
                        </div>
                      </div>
                    `;
                  })()}
                  <div style="font-size:12px;color:#22c55e;font-weight:700;letter-spacing:0.12em;margin-bottom:6px;">MEDS &amp; BOOSTS (CLICK TO USE)</div>
                  <div style="display:flex;flex-direction:column;gap:5px;margin-bottom:10px;">
                    <button class="btn" style="padding:6px 10px;font-size:12px;" data-use="medkit">MEDKIT (+100 HP) — x${snap.medkits}</button>
                    <button class="btn" style="padding:6px 10px;font-size:12px;" data-use="firstaid">FIRST AID (+75 HP) — x${snap.firstAids}</button>
                    <button class="btn" style="padding:6px 10px;font-size:12px;" data-use="bandage">BANDAGE (+25 HP) — x${snap.bandages}</button>
                    <button class="btn" style="padding:6px 10px;font-size:12px;" data-use="energydrink">ENERGY DRINK (+40 BOOST) — x${snap.energyDrinks}</button>
                    <button class="btn" style="padding:6px 10px;font-size:12px;" data-use="painkiller">PAINKILLERS (+60 BOOST) — x${snap.painkillers}</button>
                    <button class="btn" style="padding:6px 10px;font-size:12px;border-color:#f59e0b;" data-use="syringe">ADRENALINE SYRINGE (FULL BOOST) — x${snap.syringes}</button>
                  </div>
                  <div style="font-size:12px;color:#fbbf24;font-weight:700;letter-spacing:0.12em;margin-bottom:5px;">AMMUNITION &amp; THROWABLES</div>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:11px;">
                    ${(['5.56mm', '7.62mm', '12g', '9mm', 'frag', 'smoke'] as const).map((at) => {
                      const amt = snap.ammoPool?.[at] ?? 0;
                      const used = snap.weaponSlots.some((sl) => sl && WEAPONS[sl.id as WeaponId]?.ammoType === at);
                      const dropStep = at === 'frag' || at === 'smoke' ? 1 : 15;
                      return `
                        <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 7px;background:rgba(15,23,42,0.72);border-left:2px solid ${used ? '#22c55e' : '#475569'};">
                          <span>${used ? '● ' : ''}${at.toUpperCase()}: <b>${amt}</b></span>
                          ${amt > 0 ? `<button class="btn btn-danger" data-dropammo="${at}:${dropStep}" style="padding:1px 5px;font-size:9px;">-${dropStep}</button>` : ''}
                        </div>
                      `;
                    }).join('')}
                  </div>
                  <div style="font-size:10px;color:#64748b;margin-top:6px;">Tip: Drag a weapon outside this panel or right-click to discard.</div>
                </div>
              </div>
            </div>
          </div>
        ` : snap.mapOpen ? (() => {
          const zDist = Math.round(Math.max(0, Math.hypot(snap.playerX - snap.zoneCenterX, snap.playerZ - snap.zoneCenterZ) - snap.zoneRadius));
          const mDist = snap.customMarker ? Math.round(Math.hypot(snap.customMarker.x - snap.playerX, snap.customMarker.z - snap.playerZ)) : 0;
          const mBearing = snap.customMarker ? (() => {
            const ang = (Math.atan2(snap.customMarker.x - snap.playerX, -(snap.customMarker.z - snap.playerZ)) * 180 / Math.PI + 360) % 360;
            return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(ang / 45) % 8];
          })() : '';
          return `
            <div class="fullmap-overlay interactive">
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;justify-content:center;font-size:11px;">
                <div style="font-family:'Teko',sans-serif;font-size:30px;letter-spacing:0.1em;color:#fbbf24;margin-right:6px;">TACTICAL MAP • ${this.mapZoom.toFixed(1)}x</div>
                ${(['LOCATION', 'ATTACK', 'DEFEND', 'LOOT', 'DANGER'] as const).map((mt) => `
                  <button class="btn ${this.activeMarkerType === mt ? 'btn-primary' : ''}" data-mtypepick="${mt}" style="padding:4px 8px;font-size:10px;border-color:${this.MARKER_COLORS[mt]};">${mt}</button>
                `).join('')}
                <button class="btn" style="padding:4px 9px;font-size:10px;" id="btn-map-rot">${this.minimapRotate ? 'MINIMAP: ROTATE' : 'MINIMAP: NORTH-UP'}</button>
                <button class="btn" style="padding:4px 9px;font-size:10px;" id="btn-map-reset">RESET</button>
                ${snap.customMarker ? `<button class="btn btn-danger" style="padding:4px 9px;font-size:10px;" id="btn-map-clear-m">CLEAR (${mDist}m ${mBearing})</button>` : ''}
              </div>
              <div style="display:flex;gap:14px;font-size:11px;color:#cbd5e1;margin-bottom:4px;flex-wrap:wrap;justify-content:center;">
                <span style="color:${zDist > 0 ? '#f87171' : '#22c55e'};font-weight:700;">${zDist > 0 ? `⚠ ${zDist}m TO SAFE ZONE` : '✓ INSIDE SAFE ZONE'}</span>
                <span>Zone P${snap.zonePhase} (${snap.zoneState.toUpperCase()} ${formatTime(snap.zoneTimer)})</span>
                <span>Scroll Zoom • Drag Pan • Right-Click / Dbl-Click Place ${this.activeMarkerType}</span>
              </div>
              <canvas id="hud-fullmap" class="fullmap-canvas" width="600" height="600" style="cursor:grab;"></canvas>
            </div>
          `;
        })() : snap.touchActive && snap.isPortrait && (snap.phase === 'playing' || snap.phase === 'dropping' || snap.phase === 'aircraft') ? `
          <div class="rotate-overlay">
            <div style="font-size:48px;">📱↻</div>
            <b>ROTATE TO LANDSCAPE</b>
            <div style="font-size:14px;color:#cbd5e1;max-width:300px;">Turn your phone or tablet sideways for the best Battle Royale view and touch controls.</div>
          </div>
        ` : snap.touchActive && (snap.phase === 'playing' || snap.phase === 'dropping') && !snap.mapOpen && !snap.inventoryOpen ? `
          <div class="touch-hud" style="--touch-scale:${snap.settings.buttonSize ?? snap.device.recommendedButtonSize};--touch-opacity:${snap.settings.buttonOpacity ?? 0.78};">
            <div class="touch-look-zone" id="touch-look"></div>
            <div class="touch-joystick" id="touch-joy"><div class="touch-joy-knob" id="touch-joy-knob"></div></div>
            ${snap.inVehicle ? `
              <button class="touch-btn" id="tb-left" style="left:calc(28px + env(safe-area-inset-left));bottom:calc(32px + env(safe-area-inset-bottom));">◀</button>
              <button class="touch-btn" id="tb-right" style="left:calc(94px + env(safe-area-inset-left));bottom:calc(32px + env(safe-area-inset-bottom));">▶</button>
              <button class="touch-btn fire" id="tb-gas" style="right:calc(26px + env(safe-area-inset-right));bottom:calc(34px + env(safe-area-inset-bottom));background:rgba(22,163,74,0.78);">GAS</button>
              <button class="touch-btn" id="tb-brake" style="right:calc(112px + env(safe-area-inset-right));bottom:calc(34px + env(safe-area-inset-bottom));">BRK</button>
              <button class="touch-btn pill" id="tb-interact" style="right:calc(26px + env(safe-area-inset-right));bottom:calc(126px + env(safe-area-inset-bottom));">EXIT</button>
            ` : `
              <button class="touch-btn fire" id="tb-fire" style="right:calc(16px + env(safe-area-inset-right));bottom:calc(18px + env(safe-area-inset-bottom));">FIRE</button>
              <button class="touch-btn" id="tb-ads" style="right:calc(90px + env(safe-area-inset-right));bottom:calc(28px + env(safe-area-inset-bottom));">ADS</button>
              <button class="touch-btn" id="tb-jump" style="right:calc(20px + env(safe-area-inset-right));bottom:calc(92px + env(safe-area-inset-bottom));">JUMP</button>
              <button class="touch-btn" id="tb-crouch" style="right:calc(74px + env(safe-area-inset-right));bottom:calc(84px + env(safe-area-inset-bottom));">CRCH</button>
              <button class="touch-btn" id="tb-prone" style="right:calc(126px + env(safe-area-inset-right));bottom:calc(84px + env(safe-area-inset-bottom));">PRNE</button>
              <button class="touch-btn" id="tb-reload" style="right:calc(142px + env(safe-area-inset-right));bottom:calc(24px + env(safe-area-inset-bottom));">RLD</button>
              <button class="touch-btn pill" id="tb-interact" style="right:calc(16px + env(safe-area-inset-right));bottom:calc(144px + env(safe-area-inset-bottom));border-color:#fbbf24;color:#fde68a;">USE / E</button>
              <button class="touch-btn pill ${snap.autoRunActive ? 'active' : ''}" id="tb-autorun" style="left:calc(22px + env(safe-area-inset-left));bottom:calc(122px + env(safe-area-inset-bottom));">RUN</button>
              <button class="touch-btn pill" id="tb-grenade" style="left:calc(126px + env(safe-area-inset-left));bottom:calc(22px + env(safe-area-inset-bottom));">GRN</button>
              <button class="touch-btn pill" id="tb-heal" style="left:calc(126px + env(safe-area-inset-left));bottom:calc(62px + env(safe-area-inset-bottom));">HEAL</button>
            `}
            <button class="touch-btn pill" id="tb-map" style="top:calc(8px + env(safe-area-inset-top));right:calc(76px + env(safe-area-inset-right));">MAP</button>
            <button class="touch-btn pill" id="tb-inv" style="top:calc(8px + env(safe-area-inset-top));right:calc(126px + env(safe-area-inset-right));">BAG</button>
          </div>
        ` : !snap.pointerLocked && !snap.touchActive && snap.phase !== 'countdown' ? `
          <div class="lock-banner" id="lock-resume">
            <div class="lock-card">CLICK TO LOCK MOUSE &amp; PLAY</div>
          </div>
        ` : ''}
      </div>
    `;

    // Draw live minimap & optional full tactical map
    const mini = this.root.querySelector('#hud-minimap') as HTMLCanvasElement | null;
    if (mini) this.drawMap(mini, snap, true);

    // Wire multi-touch joystick, camera look zone & action buttons (isolated pointer IDs for zero conflict!)
    if (snap.touchActive) {
      this.bindTouchControls();
    }

    const full = this.root.querySelector('#hud-fullmap') as HTMLCanvasElement | null;
    if (full) {
      this.drawMap(full, snap, false);
      const pixelToWorld = (ev: MouseEvent): [number, number] => {
        const rect = full.getBoundingClientRect();
        const nx = (ev.clientX - rect.left) / rect.width;
        const ny = (ev.clientY - rect.top) / rect.height;
        const span = WORLD_SIZE / this.mapZoom;
        const wx = this.mapPanX + (nx - 0.5) * span;
        const wz = this.mapPanZ + (ny - 0.5) * span;
        return [wx, wz];
      };
      full.addEventListener('wheel', (e) => {
        e.preventDefault();
        this.mapZoom = Math.max(1.0, Math.min(5.0, this.mapZoom * (e.deltaY < 0 ? 1.2 : 0.84)));
        if (this.mapZoom <= 1.05) { this.mapPanX = 0; this.mapPanZ = 0; }
        this.drawMap(full, snap, false);
      }, { passive: false });
      full.addEventListener('pointerdown', (e) => {
        if (e.button === 0) {
          this.mapDragging = true;
          this.mapLastX = e.clientX;
          this.mapLastY = e.clientY;
        }
      });
      full.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const [wx, wz] = pixelToWorld(e);
        this.engine.setCustomMarker(wx, wz, this.activeMarkerType, this.MARKER_COLORS[this.activeMarkerType]);
      });
      full.addEventListener('dblclick', (e) => {
        const [wx, wz] = pixelToWorld(e);
        this.engine.setCustomMarker(wx, wz, this.activeMarkerType, this.MARKER_COLORS[this.activeMarkerType]);
      });
    }
    this.root.querySelectorAll('[data-mtypepick]').forEach((el) => {
      el.addEventListener('click', () => {
        this.activeMarkerType = (el as HTMLElement).dataset.mtypepick as 'LOCATION' | 'ATTACK' | 'DEFEND' | 'LOOT' | 'DANGER';
        if (this.lastSnap) this.renderHud(this.lastSnap);
      });
    });
    this.root.querySelector('#btn-map-rot')?.addEventListener('click', () => {
      this.minimapRotate = !this.minimapRotate;
      if (this.lastSnap) this.renderHud(this.lastSnap);
    });
    this.root.querySelector('#btn-map-reset')?.addEventListener('click', () => {
      this.mapZoom = 1.0;
      this.mapPanX = 0;
      this.mapPanZ = 0;
      if (this.lastSnap) this.renderHud(this.lastSnap);
    });
    this.root.querySelector('#btn-map-clear-m')?.addEventListener('click', () => {
      this.engine.clearCustomMarker();
    });

    this.root.querySelector('#lock-resume')?.addEventListener('click', () => {
      document.querySelector<HTMLCanvasElement>('#game-canvas')?.click();
    });
    this.root.querySelector('#btn-ac-jump')?.addEventListener('click', () => this.engine.jumpFromAircraft());
    this.root.querySelector('#btn-ac-view')?.addEventListener('click', () => this.engine.toggleAircraftView());
    this.root.querySelector('#btn-open-chute')?.addEventListener('click', () => this.engine.deployParachute());
    this.root.querySelector('#btn-tr-open')?.addEventListener('click', () => this.engine.toggleTrainingMenu());
    this.root.querySelector('#btn-tr-close')?.addEventListener('click', () => this.engine.toggleTrainingMenu());
    this.root.querySelector('#btn-tr-reset-hud')?.addEventListener('click', () => this.engine.resetTrainingPractice());
    this.root.querySelector('#btn-tr-reset-all')?.addEventListener('click', () => this.engine.resetTrainingPractice());
    this.root.querySelector('#btn-tr-lobby')?.addEventListener('click', () => this.engine.returnToMenu());
    this.root.querySelector('#btn-tr-sup')?.addEventListener('click', () => this.engine.applyTrainingAttachment('suppressor'));
    this.root.querySelector('#btn-tr-ext')?.addEventListener('click', () => this.engine.applyTrainingAttachment('extmag'));
    this.root.querySelectorAll('[data-trwep]').forEach((el) => {
      el.addEventListener('click', () => this.engine.equipTrainingWeapon((el as HTMLElement).dataset.trwep as WeaponId));
    });
    this.root.querySelectorAll('[data-trscope]').forEach((el) => {
      el.addEventListener('click', () => this.engine.applyTrainingAttachment('scope', (el as HTMLElement).dataset.trscope as ScopeType));
    });
    this.root.querySelectorAll('[data-trgren]').forEach((el) => {
      el.addEventListener('click', () => this.engine.setTrainingGrenadePreview((el as HTMLElement).dataset.trgren as 'frag' | 'smoke' | 'stun'));
    });
    this.root.querySelector('#chk-tr-arc')?.addEventListener('change', (e) => {
      this.engine.setTrainingTargetConfig({ showTrajectory: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#chk-tr-moving')?.addEventListener('change', (e) => {
      this.engine.setTrainingTargetConfig({ movingEnabled: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#rng-tr-speed')?.addEventListener('change', (e) => {
      this.engine.setTrainingTargetConfig({ speedMult: parseFloat((e.target as HTMLInputElement).value) });
    });
    this.root.querySelector('#btn-close-inv')?.addEventListener('click', () => this.engine.toggleInventory());
    this.root.querySelector('#btn-swap-12')?.addEventListener('click', () => this.engine.swapSlots(0, 1));
    this.root.querySelector('#btn-tog-sup')?.addEventListener('click', () => this.engine.toggleSuppressor());
    this.root.querySelector('#btn-tog-ext')?.addEventListener('click', () => this.engine.toggleExtMag());
    this.root.querySelectorAll('[data-modslot]').forEach((el) => {
      el.addEventListener('click', () => {
        const [slot, val] = (el as HTMLElement).dataset.modslot!.split(':');
        this.engine.setActiveAttachment(slot as 'scope' | 'muzzle' | 'grip' | 'mag' | 'stock' | 'accessory', val);
      });
    });
    this.root.querySelectorAll('[data-scope]').forEach((el) => {
      el.addEventListener('click', () => this.engine.equipScope((el as HTMLElement).dataset.scope as HudSnapshot['activeScope']));
    });
    this.root.querySelectorAll('[data-use]').forEach((el) => {
      el.addEventListener('click', () => this.engine.useConsumable((el as HTMLElement).dataset.use as 'medkit' | 'firstaid' | 'bandage' | 'energydrink' | 'painkiller' | 'syringe'));
    });
    this.root.querySelectorAll('[data-drop]').forEach((el) => {
      el.addEventListener('click', () => this.engine.dropWeaponSlot(parseInt((el as HTMLElement).dataset.drop!, 10) as 0 | 1 | 2));
    });
    this.root.querySelectorAll('[data-dropammo]').forEach((el) => {
      el.addEventListener('click', () => {
        const [atype, amt] = (el as HTMLElement).dataset.dropammo!.split(':');
        this.engine.dropAmmo(atype as '5.56mm' | '7.62mm' | '12g' | '9mm' | 'frag' | 'smoke', parseInt(amt, 10) || 15);
      });
    });
    // Drag weapon outside inventory card onto backdrop to discard!
    const invBack = this.root.querySelector('#inv-backdrop') as HTMLElement | null;
    if (invBack) {
      invBack.addEventListener('dragover', (ev) => {
        if ((ev.target as HTMLElement)?.id === 'inv-backdrop') ev.preventDefault();
      });
      invBack.addEventListener('drop', (ev) => {
        if ((ev.target as HTMLElement)?.id !== 'inv-backdrop') return;
        ev.preventDefault();
        const from = this.dragSlotFrom;
        this.dragSlotFrom = null;
        if (from !== null && from >= 0 && from <= 2) {
          this.engine.dropWeaponSlot(from as 0 | 1 | 2);
        }
      });
    }
    // Real HTML5 drag-and-drop weapon slot swapping + right-click quick-drop
    this.root.querySelectorAll('[data-invslot]').forEach((el) => {
      const node = el as HTMLElement;
      const idx = parseInt(node.dataset.invslot || '0', 10) as 0 | 1 | 2;
      node.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        this.engine.dropWeaponSlot(idx);
      });
      node.addEventListener('dragstart', (ev) => {
        this.dragSlotFrom = idx;
        ev.dataTransfer?.setData('text/plain', String(idx));
      });
      node.addEventListener('dragover', (ev) => {
        ev.preventDefault();
        node.classList.add('drag-over');
      });
      node.addEventListener('dragleave', () => node.classList.remove('drag-over'));
      node.addEventListener('drop', (ev) => {
        ev.preventDefault();
        node.classList.remove('drag-over');
        const from = this.dragSlotFrom ?? parseInt(ev.dataTransfer?.getData('text/plain') || '-1', 10);
        this.dragSlotFrom = null;
        if (from >= 0 && from <= 2 && from !== idx) {
          this.engine.swapSlots(from as 0 | 1 | 2, idx);
        }
      });
    });
  }

  private drawMap(canvas: HTMLCanvasElement, snap: HudSnapshot, zoomed: boolean): void {
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Optional player-heading minimap rotation (fixed north when toggled off)
    if (zoomed && this.minimapRotate) {
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(snap.yaw);
      ctx.translate(-w / 2, -h / 2);
    }

    const bgSize = this.mapBgCanvas.width;
    const worldToBg = (v: number) => ((v + WORLD_HALF) / WORLD_SIZE) * bgSize;

    let sx = 0, sy = 0, sSize = bgSize;
    if (zoomed) {
      sSize = 180;
      sx = Math.max(0, Math.min(bgSize - sSize, worldToBg(snap.playerX) - sSize / 2));
      sy = Math.max(0, Math.min(bgSize - sSize, worldToBg(snap.playerZ) - sSize / 2));
    } else if (this.mapZoom > 1.01) {
      sSize = bgSize / this.mapZoom;
      sx = Math.max(0, Math.min(bgSize - sSize, worldToBg(this.mapPanX) - sSize / 2));
      sy = Math.max(0, Math.min(bgSize - sSize, worldToBg(this.mapPanZ) - sSize / 2));
    }

    ctx.drawImage(this.mapBgCanvas, sx, sy, sSize, sSize, 0, 0, w, h);

    const toCanvas = (wx: number, wz: number): [number, number] => [
      ((worldToBg(wx) - sx) / sSize) * w,
      ((worldToBg(wz) - sy) / sSize) * h,
    ];
    const scaleR = (wr: number) => ((wr / WORLD_SIZE) * bgSize / sSize) * w;

    // Tactical A1–H8 grid overlay on full map for squad callouts
    if (!zoomed) {
      const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1;
      ctx.font = 'bold 10px JetBrains Mono, monospace';
      ctx.fillStyle = 'rgba(226,232,240,0.55)';
      ctx.textAlign = 'left';
      for (let g = 0; g < 8; g++) {
        const gx = -WORLD_HALF + (g / 8) * WORLD_SIZE;
        const gz = -WORLD_HALF + (g / 8) * WORLD_SIZE;
        const [gxPx] = toCanvas(gx, 0);
        const [, gzPx] = toCanvas(0, gz);
        ctx.beginPath(); ctx.moveTo(gxPx, 0); ctx.lineTo(gxPx, h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, gzPx); ctx.lineTo(w, gzPx); ctx.stroke();
        if (gxPx >= 2 && gxPx < w - 16) ctx.fillText(cols[g], gxPx + 4, 13);
        if (gzPx >= 10 && gzPx < h - 4) ctx.fillText(String(g + 1), 4, gzPx + 12);
      }
    }

    // Hot Zone (High-Tier Rare Loot Area)
    if (snap.hotZone) {
      const [hx, hy] = toCanvas(snap.hotZone.x, snap.hotZone.z);
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
      ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
      ctx.lineWidth = zoomed ? 1.5 : 2.2;
      ctx.beginPath();
      ctx.arc(hx, hy, Math.max(4, scaleR(snap.hotZone.radius)), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (!zoomed) {
        ctx.font = 'bold 10px Rajdhani, sans-serif';
        ctx.fillStyle = '#fda4af';
        ctx.textAlign = 'center';
        ctx.fillText('HOT ZONE', hx, hy + 4);
      }
    }

    // Blue Zone circle
    const [bx, by] = toCanvas(snap.zoneCenterX, snap.zoneCenterZ);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = zoomed ? 2 : 3;
    ctx.beginPath();
    ctx.arc(bx, by, Math.max(1, scaleR(snap.zoneRadius)), 0, Math.PI * 2);
    ctx.stroke();

    // Next White Safe Zone circle
    const [nx, ny] = toCanvas(snap.nextZoneCenterX, snap.nextZoneCenterZ);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(nx, ny, Math.max(1, scaleR(snap.nextZoneRadius)), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Aircraft flight path line during countdown / aircraft / drop
    if (snap.phase === 'countdown' || snap.inAircraft || snap.isDropping) {
      const [fsx, fsy] = toCanvas(snap.planeStartX, snap.planeStartZ);
      const [fex, fey] = toCanvas(snap.planeEndX, snap.planeEndZ);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = zoomed ? 1.5 : 2.2;
      ctx.beginPath();
      ctx.moveTo(fsx, fsy);
      ctx.lineTo(fex, fey);
      ctx.stroke();
      ctx.setLineDash([]);
      if (snap.inAircraft) {
        const [plx, ply] = toCanvas(snap.planeX, snap.planeZ);
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(plx, ply, zoomed ? 4 : 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Active Dynamic World Event zone rings & markers on map
    for (const ev of snap.liveEvents.active) {
      const [ex, ey] = toCanvas(ev.x, ev.z);
      const rPx = Math.max(6, (ev.radius / (WORLD_HALF * 2)) * w * (zoomed ? 2.4 : 1));
      ctx.save();
      ctx.strokeStyle = ev.color;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(ex, ey, rPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ev.color;
      ctx.globalAlpha = 0.22;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (!zoomed) {
        ctx.font = 'bold 10px sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(ev.type === 'high_risk_zone' ? 'RED ZONE' : ev.title.split(' ')[0], ex - 18, ey - rPx - 4);
      }
      ctx.restore();
    }

    // Vehicles, Airdrop & Gunshot pings
    for (const ent of snap.minimapEntities) {
      const [ex, ey] = toCanvas(ent.x, ent.z);
      if (ent.type === 'vehicle') {
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(ex - 2.5, ey - 2.5, 5, 5);
      } else if (ent.type === 'airdrop') {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(ex, ey, zoomed ? 4 : 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (ent.type === 'gunshot') {
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(ex, ey, 4.5, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ent.type === 'teammate') {
        ctx.fillStyle = '#22c55e';
        ctx.beginPath();
        ctx.arc(ex, ey, zoomed ? 4 : 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // Custom Waypoint Marker placed on the interactive World Map
    if (snap.customMarker) {
      const [mx, my] = toCanvas(snap.customMarker.x, snap.customMarker.z);
      ctx.fillStyle = snap.customMarker.color;
      ctx.beginPath();
      ctx.arc(mx, my, zoomed ? 4.5 : 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0b0f14';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      if (!zoomed) {
        ctx.font = 'bold 11px Rajdhani, sans-serif';
        ctx.fillStyle = '#fde68a';
        ctx.textAlign = 'center';
        ctx.fillText(snap.customMarker.label, mx, my - 10);
      }
    }

    // Player directional arrow
    const [px, py] = toCanvas(snap.playerX, snap.playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-snap.yaw);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0b0f14';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    if (zoomed && this.minimapRotate) {
      ctx.restore();
    }
  }

  private bindTouchControls(): void {
    // 1. Left Virtual Thumb Joystick (isolated pointerId)
    const joy = this.root.querySelector('#touch-joy') as HTMLElement | null;
    const knob = this.root.querySelector('#touch-joy-knob') as HTMLElement | null;
    if (joy && knob && !joy.dataset.bound) {
      joy.dataset.bound = '1';
      let joyPid: number | null = null;
      const updateJoy = (ev: PointerEvent) => {
        const rect = joy.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const maxR = rect.width * 0.4;
        let dx = ev.clientX - cx;
        let dy = ev.clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.engine.setVirtualMove(dx / maxR, -dy / maxR);
      };
      joy.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        joyPid = ev.pointerId;
        joy.setPointerCapture?.(ev.pointerId);
        updateJoy(ev);
      });
      joy.addEventListener('pointermove', (ev) => {
        if (ev.pointerId !== joyPid) return;
        ev.preventDefault();
        updateJoy(ev);
      });
      const resetJoy = (ev: PointerEvent) => {
        if (ev.pointerId !== joyPid) return;
        joyPid = null;
        knob.style.transform = 'translate(0px, 0px)';
        this.engine.setVirtualMove(0, 0);
      };
      joy.addEventListener('pointerup', resetJoy);
      joy.addEventListener('pointercancel', resetJoy);
    }

    // 2. Right Camera Look Zone (isolated pointerId for simultaneous aim + move + shoot!)
    const look = this.root.querySelector('#touch-look') as HTMLElement | null;
    if (look && !look.dataset.bound) {
      look.dataset.bound = '1';
      let lookPid: number | null = null;
      let lastX = 0;
      let lastY = 0;
      look.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        if (lookPid !== null) return;
        lookPid = ev.pointerId;
        lastX = ev.clientX;
        lastY = ev.clientY;
        look.setPointerCapture?.(ev.pointerId);
      });
      look.addEventListener('pointermove', (ev) => {
        if (ev.pointerId !== lookPid) return;
        ev.preventDefault();
        this.engine.addVirtualLook(ev.clientX - lastX, ev.clientY - lastY);
        lastX = ev.clientX;
        lastY = ev.clientY;
      });
      const endLook = (ev: PointerEvent) => {
        if (ev.pointerId !== lookPid) return;
        lookPid = null;
      };
      look.addEventListener('pointerup', endLook);
      look.addEventListener('pointercancel', endLook);
    }

    const bindHold = (sel: string, fn: (down: boolean) => void) => {
      const el = this.root.querySelector(sel) as HTMLElement | null;
      if (!el || el.dataset.bound) return;
      el.dataset.bound = '1';
      el.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        el.classList.add('active');
        fn(true);
      });
      const up = (ev: PointerEvent) => {
        ev.preventDefault();
        el.classList.remove('active');
        fn(false);
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
    };

    const bindTap = (sel: string, fn: () => void) => {
      const el = this.root.querySelector(sel) as HTMLElement | null;
      if (!el || el.dataset.bound) return;
      el.dataset.bound = '1';
      el.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        fn();
      });
    };

    // Foot + Vehicle bindings
    bindHold('#tb-fire', (d) => this.engine.setVirtualFire(d));
    bindHold('#tb-ads', (d) => this.engine.setVirtualAim(d));
    bindHold('#tb-gas', (d) => this.engine.setVirtualKey('KeyW', d));
    bindHold('#tb-brake', (d) => this.engine.setVirtualKey('KeyS', d));
    bindHold('#tb-left', (d) => this.engine.setVirtualKey('KeyA', d));
    bindHold('#tb-right', (d) => this.engine.setVirtualKey('KeyD', d));

    bindTap('#tb-jump', () => this.engine.triggerVirtualPress('Space'));
    bindTap('#tb-crouch', () => this.engine.triggerVirtualPress('KeyC'));
    bindTap('#tb-prone', () => this.engine.triggerVirtualPress('KeyZ'));
    bindTap('#tb-reload', () => this.engine.triggerVirtualPress('KeyR'));
    bindTap('#tb-interact', () => this.engine.triggerVirtualPress('KeyE'));
    bindTap('#tb-grenade', () => this.engine.triggerVirtualPress('KeyG'));
    bindTap('#tb-heal', () => this.engine.triggerVirtualPress('Digit8'));
    bindTap('#tb-w1', () => this.engine.triggerVirtualPress('Digit1'));
    bindTap('#tb-w2', () => this.engine.triggerVirtualPress('Digit2'));
    bindTap('#tb-w3', () => this.engine.triggerVirtualPress('Digit3'));
    bindTap('#tb-map', () => this.engine.triggerVirtualPress('KeyM'));
    bindTap('#tb-inv', () => this.engine.triggerVirtualPress('Tab'));
    bindTap('#tb-autorun', () => this.engine.toggleAutoRun());
  }
}
