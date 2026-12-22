import { CHARACTER_PRESETS, POIS, WORLD_HALF, WORLD_SIZE } from './constants';
import { GameEngine, HudSnapshot } from './engine';
import { getRiverCenterX, getRiverHalfWidth, getTerrainHeight } from './terrain';

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export class GameUI {
  private modal: 'none' | 'settings' | 'characters' | 'controls' = 'none';
  private lastSnap: HudSnapshot | null = null;
  private mapBgCanvas: HTMLCanvasElement;

  constructor(private root: HTMLElement, private engine: GameEngine) {
    this.mapBgCanvas = this.bakeMapBackground();
    // Delegate lock-resume clicks so fast HUD updates never drop the click
    this.root.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('#lock-resume')) {
        document.querySelector<HTMLCanvasElement>('#game-canvas')?.click();
      }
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

    // Draw main roads
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
    ctx.lineWidth = 4;
    const toPx = (wx: number) => ((wx + WORLD_HALF) / WORLD_SIZE) * size;
    ctx.beginPath();
    ctx.moveTo(0, toPx(2)); ctx.lineTo(size, toPx(2));
    ctx.moveTo(toPx(-18), 0); ctx.lineTo(toPx(-18), size);
    ctx.moveTo(toPx(-180), toPx(-140)); ctx.lineTo(toPx(185), toPx(-140));
    ctx.moveTo(toPx(-165), toPx(145)); ctx.lineTo(toPx(175), toPx(145));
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
      this.root.innerHTML = `
        <div class="char-panel">
          <div class="modal-header" style="margin-bottom:8px;">
            <div class="modal-title" style="font-size:32px;">CHARACTER</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">BACK</button>
          </div>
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
          <button class="btn btn-primary" style="width:100%;" id="btn-play-now">DEPLOY AS ${activeChar.name}</button>
        </div>
      `;
      this.root.querySelectorAll('.char-card').forEach((el) => {
        el.addEventListener('click', () => {
          this.engine.updateSettings({ selectedCharacterId: (el as HTMLElement).dataset.char! });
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

    this.root.innerHTML = `
      <div class="menu-screen">
        <div class="brand-block">
          <div class="brand-kicker">● FUN 3D BATTLE ROYALE</div>
          <div class="brand-title">APEX <span>ZONE</span></div>
          <div class="brand-sub">Drop In • Loot Up • Outlast ${s.matchSize} Combatants</div>

          <div class="menu-actions">
            <button class="btn btn-primary" id="btn-play">▶ PLAY MATCH</button>
            <button class="btn" id="btn-chars">CHARACTERS (${activeChar.name})</button>
            <button class="btn" id="btn-settings">SETTINGS</button>
            <button class="btn" id="btn-controls">CONTROLS GUIDE</button>
          </div>
        </div>

        <div class="menu-footer">
          <div class="menu-pills">
            <div class="pill">STYLE <b>CARTOON 3D</b></div>
            <div class="pill">PLAYERS <b>${s.matchSize}</b></div>
            <div class="pill">DIFFICULTY <b>${s.difficulty.toUpperCase()}</b></div>
            <div class="pill">WEATHER <b>${s.weather.toUpperCase()}</b></div>
            <div class="pill">QUALITY <b>${s.quality.toUpperCase()}</b></div>
            <div class="pill">VIEW <b>${s.cameraMode.toUpperCase()}</b></div>
          </div>
          <div class="pill">WASD MOVE • LMB SHOOT • RMB SCOPE • E LOOT/DRIVE • M MAP</div>
        </div>
      </div>
      ${this.modal === 'settings' ? this.settingsModalHtml(s) : ''}
      ${this.modal === 'controls' ? this.controlsModalHtml() : ''}
    `;

    this.root.querySelector('#btn-play')?.addEventListener('click', () => this.engine.startMatch());
    this.root.querySelector('#btn-chars')?.addEventListener('click', () => {
      this.modal = 'characters';
      this.engine.setCharacterPreview(true);
      this.renderMenu(this.lastSnap!);
    });
    this.root.querySelector('#btn-settings')?.addEventListener('click', () => {
      this.modal = 'settings';
      this.renderMenu(this.lastSnap!);
    });
    this.root.querySelector('#btn-controls')?.addEventListener('click', () => {
      this.modal = 'controls';
      this.renderMenu(this.lastSnap!);
    });
    this.bindModalEvents();
  }

  private settingsModalHtml(s: HudSnapshot['settings']): string {
    return `
      <div class="modal-backdrop">
        <div class="modal-card">
          <div class="modal-header">
            <div class="modal-title">SETTINGS</div>
            <button class="btn" style="padding:6px 14px;font-size:14px;" id="btn-close-modal">CLOSE</button>
          </div>
          <div class="settings-grid">
            <div class="field">
              <label>Callsign</label>
              <input type="text" id="set-name" maxlength="14" value="${s.playerName}" />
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
              <label>Match Size</label>
              <select id="set-size">
                <option value="100" ${s.matchSize === 100 ? 'selected' : ''}>100 Players (1 vs 99 AI)</option>
                <option value="50" ${s.matchSize === 50 ? 'selected' : ''}>50 Players (1 vs 49 AI)</option>
                <option value="24" ${s.matchSize === 24 ? 'selected' : ''}>24 Players (Fast Match)</option>
              </select>
            </div>
            <div class="field">
              <label>Graphics Quality</label>
              <select id="set-qual">
                <option value="low" ${s.quality === 'low' ? 'selected' : ''}>Low (Max FPS)</option>
                <option value="medium" ${s.quality === 'medium' ? 'selected' : ''}>Medium (Balanced)</option>
                <option value="high" ${s.quality === 'high' ? 'selected' : ''}>High (Ultra Shadows)</option>
              </select>
            </div>
            <div class="field">
              <label>Weather</label>
              <select id="set-weather">
                <option value="clear" ${s.weather === 'clear' ? 'selected' : ''}>Clear Day</option>
                <option value="sunset" ${s.weather === 'sunset' ? 'selected' : ''}>Golden Sunset</option>
                <option value="night" ${s.weather === 'night' ? 'selected' : ''}>Starry Night</option>
                <option value="overcast" ${s.weather === 'overcast' ? 'selected' : ''}>Overcast</option>
                <option value="fog" ${s.weather === 'fog' ? 'selected' : ''}>Dense Fog</option>
                <option value="storm" ${s.weather === 'storm' ? 'selected' : ''}>Rain Storm</option>
              </select>
            </div>
            <div class="field">
              <label>Default Camera View</label>
              <select id="set-cam">
                <option value="tpp" ${s.cameraMode === 'tpp' ? 'selected' : ''}>Third-Person (TPP)</option>
                <option value="fpp" ${s.cameraMode === 'fpp' ? 'selected' : ''}>First-Person (FPP)</option>
              </select>
            </div>
            <div class="field">
              <label id="lbl-sens">Mouse Sensitivity (${s.sensitivity.toFixed(1)}x)</label>
              <input type="range" id="set-sens" min="0.3" max="2.5" step="0.1" value="${s.sensitivity}" />
            </div>
            <div class="field">
              <label id="lbl-vol">Master Volume (${Math.round(s.volume * 100)}%)</label>
              <input type="range" id="set-vol" min="0" max="1" step="0.05" value="${s.volume}" />
            </div>
          </div>
          <div style="margin-top:18px;display:flex;gap:18px;font-size:15px;">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
              <input type="checkbox" id="set-invert" ${s.invertY ? 'checked' : ''} /> Invert Mouse Y
            </label>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
              <input type="checkbox" id="set-hint" ${s.showControlsHint ? 'checked' : ''} /> Show Controls Hint
            </label>
          </div>
        </div>
      </div>
    `;
  }

  private controlsModalHtml(): string {
    const rows = [
      ['W A S D', 'Move / Steer Vehicle / Guide Parachute'],
      ['SHIFT', 'Sprint'],
      ['SPACE', 'Jump / Handbrake / Deploy Parachute'],
      ['C / Z', 'Crouch / Prone'],
      ['MOUSE', 'Aim / Look Around'],
      ['LMB', 'Fire Weapon'],
      ['RMB', 'ADS / Sniper Scope Zoom'],
      ['R', 'Reload'],
      ['1 / 2 / 3', 'Switch Weapons (or Mouse Wheel)'],
      ['G', 'Throw Frag Grenade'],
      ['4 / 5', 'Use Medkit / Bandage'],
      ['E', 'Pick Up Loot / Enter or Exit Vehicle'],
      ['V', 'Toggle Third-Person / First-Person'],
      ['M', 'Open Full Tactical Map'],
      ['ESC', 'Pause Menu'],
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

  private bindModalEvents(): void {
    this.root.querySelector('#btn-close-modal')?.addEventListener('click', () => {
      this.modal = 'none';
      if (this.lastSnap?.phase === 'menu') this.renderMenu(this.lastSnap);
      else if (this.lastSnap?.phase === 'paused') this.renderPause(this.lastSnap);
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
    this.root.querySelector('#set-vol')?.addEventListener('change', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      this.engine.updateSettings({ volume: v });
    });
    this.root.querySelector('#set-vol')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      const lbl = this.root.querySelector('#lbl-vol');
      if (lbl) lbl.textContent = `Master Volume (${Math.round(v * 100)}%)`;
    });
    this.root.querySelector('#set-invert')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ invertY: (e.target as HTMLInputElement).checked });
    });
    this.root.querySelector('#set-hint')?.addEventListener('change', (e) => {
      this.engine.updateSettings({ showControlsHint: (e.target as HTMLInputElement).checked });
    });
  }

  private renderPause(snap: HudSnapshot): void {
    this.root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-card" style="width:min(420px,90vw);text-align:center;">
          <div class="modal-title" style="margin-bottom:14px;">PAUSED</div>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <button class="btn btn-primary" id="btn-resume">RESUME</button>
            <button class="btn" id="btn-settings">SETTINGS</button>
            <button class="btn" id="btn-controls">CONTROLS</button>
            <button class="btn" id="btn-restart">RESTART MATCH</button>
            <button class="btn btn-danger" id="btn-menu">MAIN MENU</button>
          </div>
        </div>
      </div>
      ${this.modal === 'settings' ? this.settingsModalHtml(snap.settings) : ''}
      ${this.modal === 'controls' ? this.controlsModalHtml() : ''}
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
    this.root.querySelector('#btn-restart')?.addEventListener('click', () => {
      this.modal = 'none';
      this.engine.startMatch();
    });
    this.root.querySelector('#btn-menu')?.addEventListener('click', () => {
      this.modal = 'none';
      this.engine.returnToMenu();
    });
    this.bindModalEvents();
  }

  private renderResult(snap: HudSnapshot): void {
    const win = snap.phase === 'victory';
    const acc = snap.stats.shotsFired > 0 ? Math.round((snap.stats.shotsHit / snap.stats.shotsFired) * 100) : 0;
    this.root.innerHTML = `
      <div class="result-screen">
        <div class="result-card ${win ? '' : 'defeat'}">
          <div style="font-size:13px;letter-spacing:0.24em;color:${win ? '#fbbf24' : '#f87171'};font-weight:700;">
            RANK #${snap.stats.placement} / ${snap.stats.total}
          </div>
          <div class="result-title ${win ? 'win' : 'loss'}">
            ${win ? 'VICTORY ROYALE' : 'ELIMINATED'}
          </div>
          <div style="color:#cbd5e1;font-size:15px;letter-spacing:0.06em;">
            ${win ? 'Winner Winner — Last Combatant Standing!' : `Eliminated by ${snap.stats.causeOfDeath || 'COMBAT'}`}
          </div>
          <div class="result-stats">
            <div class="r-stat"><b>${snap.stats.kills}</b><span>Kills</span></div>
            <div class="r-stat"><b>${snap.stats.damageDealt}</b><span>Damage</span></div>
            <div class="r-stat"><b>${formatTime(snap.stats.matchTime)}</b><span>Survived</span></div>
            <div class="r-stat"><b>${acc}%</b><span>Accuracy</span></div>
            <div class="r-stat"><b>${Math.round(snap.stats.distanceTraveled)}m</b><span>Distance</span></div>
            <div class="r-stat"><b>#${snap.stats.placement}</b><span>Placement</span></div>
          </div>
          <div style="display:flex;gap:12px;justify-content:center;">
            <button class="btn btn-primary" id="btn-again">PLAY AGAIN</button>
            <button class="btn" id="btn-menu">MAIN MENU</button>
          </div>
        </div>
      </div>
    `;
    this.root.querySelector('#btn-again')?.addEventListener('click', () => this.engine.startMatch());
    this.root.querySelector('#btn-menu')?.addEventListener('click', () => this.engine.returnToMenu());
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
        ${snap.outsideZone ? `<div class="zone-vignette"></div>` : ''}

        <div class="hud-top">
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
            <div class="stat-box"><div class="stat-val" style="color:${snap.outsideZone ? '#ef4444' : '#38bdf8'};">${formatTime(snap.zoneTimer)}</div><div class="stat-lbl">Zone ${snap.zonePhase}</div></div>
          </div>
        </div>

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

        ${snap.isDropping ? `
          <div class="toast-banner" style="top:${snap.toast ? 156 : 112}px;">
            ALTITUDE: ${snap.altitude}M • ${snap.hasParachute ? 'PARACHUTE OPEN — STEER WITH WASD' : 'FREEFALL — SPACE TO OPEN CHUTE'}
          </div>
        ` : ''}

        ${snap.toast ? `<div class="toast-banner">${snap.toast}</div>` : ''}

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
          <div class="vehicle-dash">
            <div>
              <div style="font-size:11px;letter-spacing:0.14em;color:#94a3b8;">${snap.vehicleName.toUpperCase()}</div>
              <div class="speed-num">${snap.vehicleSpeedKmh} <span style="font-size:20px;color:#cbd5e1;">KM/H</span></div>
            </div>
            <div style="width:90px;">
              <div style="font-size:10px;color:#cbd5e1;margin-bottom:3px;">HULL ${snap.vehicleHealthPct}%</div>
              <div class="bar-bg"><div class="bar-fill" style="width:${snap.vehicleHealthPct}%;background:#f59e0b;"></div></div>
            </div>
          </div>
        ` : ''}

        ${snap.settings.showControlsHint ? `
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
              <div style="width:32px;"></div>
            </div>
            <div class="gear-row">
              <span class="gear-badge">[4] MED: ${snap.medkits}</span>
              <span class="gear-badge">[5] BND: ${snap.bandages}</span>
              <span class="gear-badge">[G] FRAG: ${snap.grenades}</span>
            </div>
          </div>

          <div class="weapons-panel">
            ${snap.weaponSlots
              .map((slot, i) =>
                slot
                  ? `
                <div class="wep-slot ${slot.active ? 'active' : ''}">
                  <div class="wep-name" style="color:${slot.active ? '#fbbf24' : '#cbd5e1'};">[${i + 1}] ${slot.shortName}</div>
                  <div class="wep-ammo">${slot.mag} <span>/ ${slot.reserve}</span></div>
                </div>
              `
                  : `<div class="wep-slot"><div class="wep-name">[${i + 1}] EMPTY</div></div>`
              )
              .join('')}
          </div>
        </div>

        ${snap.mapOpen ? `
          <div class="fullmap-overlay">
            <div style="font-family:'Teko',sans-serif;font-size:32px;letter-spacing:0.1em;color:#fbbf24;">TACTICAL MAP (PRESS M OR ESC TO CLOSE)</div>
            <canvas id="hud-fullmap" class="fullmap-canvas" width="600" height="600"></canvas>
          </div>
        ` : !snap.pointerLocked ? `
          <div class="lock-banner" id="lock-resume">
            <div class="lock-card">CLICK TO LOCK MOUSE &amp; PLAY</div>
          </div>
        ` : ''}
      </div>
    `;

    // Draw live minimap & optional full tactical map
    const mini = this.root.querySelector('#hud-minimap') as HTMLCanvasElement | null;
    if (mini) this.drawMap(mini, snap, true);

    const full = this.root.querySelector('#hud-fullmap') as HTMLCanvasElement | null;
    if (full) this.drawMap(full, snap, false);

    this.root.querySelector('#lock-resume')?.addEventListener('click', () => {
      document.querySelector<HTMLCanvasElement>('#game-canvas')?.click();
    });
  }

  private drawMap(canvas: HTMLCanvasElement, snap: HudSnapshot, zoomed: boolean): void {
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const bgSize = this.mapBgCanvas.width;
    const worldToBg = (v: number) => ((v + WORLD_HALF) / WORLD_SIZE) * bgSize;

    let sx = 0, sy = 0, sSize = bgSize;
    if (zoomed) {
      sSize = 180;
      sx = Math.max(0, Math.min(bgSize - sSize, worldToBg(snap.playerX) - sSize / 2));
      sy = Math.max(0, Math.min(bgSize - sSize, worldToBg(snap.playerZ) - sSize / 2));
    }

    ctx.drawImage(this.mapBgCanvas, sx, sy, sSize, sSize, 0, 0, w, h);

    const toCanvas = (wx: number, wz: number): [number, number] => [
      ((worldToBg(wx) - sx) / sSize) * w,
      ((worldToBg(wz) - sy) / sSize) * h,
    ];
    const scaleR = (wr: number) => ((wr / WORLD_SIZE) * bgSize / sSize) * w;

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
  }
}
