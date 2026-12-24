import * as THREE from 'three';
import { WeaponId } from './types';

export type SurfaceType = 'grass' | 'concrete' | 'wood' | 'sand' | 'dirt' | 'metal' | 'water';

export interface AudioBusSettings {
  master: number;
  muted: boolean;
  footsteps: number;
  weapons: number;
  environment: number;
  vehicles: number;
  music: number;
  voice: number;
}

interface WeaponAudioProfile {
  dur: number;
  bpFreq: number;
  bpEnd: number;
  q: number;
  punchFreq: number;
  vol: number;
  echoAmt: number;
}

// Unique acoustic signature for every weapon ID
const WEAPON_AUDIO: Record<WeaponId, WeaponAudioProfile> = {
  m416:     { dur: 0.16, bpFreq: 1380, bpEnd: 240, q: 0.85, punchFreq: 175, vol: 0.44, echoAmt: 0.28 },
  akm:      { dur: 0.22, bpFreq: 980,  bpEnd: 185, q: 0.72, punchFreq: 148, vol: 0.52, echoAmt: 0.36 },
  kar98k:   { dur: 0.46, bpFreq: 860,  bpEnd: 120, q: 0.65, punchFreq: 195, vol: 0.72, echoAmt: 0.58 },
  sks:      { dur: 0.32, bpFreq: 1080, bpEnd: 165, q: 0.75, punchFreq: 170, vol: 0.58, echoAmt: 0.44 },
  s12k:     { dur: 0.34, bpFreq: 620,  bpEnd: 95,  q: 0.55, punchFreq: 125, vol: 0.68, echoAmt: 0.48 },
  ump45:    { dur: 0.13, bpFreq: 1720, bpEnd: 340, q: 1.0,  punchFreq: 162, vol: 0.36, echoAmt: 0.18 },
  m249:     { dur: 0.19, bpFreq: 1120, bpEnd: 205, q: 0.7,  punchFreq: 155, vol: 0.50, echoAmt: 0.38 },
  p92:      { dur: 0.12, bpFreq: 1880, bpEnd: 410, q: 1.1,  punchFreq: 210, vol: 0.34, echoAmt: 0.14 },
  revolver: { dur: 0.26, bpFreq: 1180, bpEnd: 210, q: 0.78, punchFreq: 168, vol: 0.56, echoAmt: 0.40 },
  knife:    { dur: 0.09, bpFreq: 2200, bpEnd: 800, q: 1.6,  punchFreq: 120, vol: 0.16, echoAmt: 0.0 },
  grenade:  { dur: 0.12, bpFreq: 900,  bpEnd: 300, q: 1.0,  punchFreq: 140, vol: 0.2,  echoAmt: 0.0 },
  smoke:    { dur: 0.12, bpFreq: 1200, bpEnd: 400, q: 1.0,  punchFreq: 140, vol: 0.18, echoAmt: 0.0 },
};

export class AudioManager {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Separate mix buses wired to Audio Settings UI
  private masterGain: GainNode | null = null;
  private footstepsGain: GainNode | null = null;
  private weaponsGain: GainNode | null = null;
  private environmentGain: GainNode | null = null;
  private vehiclesGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  public voiceGain: GainNode | null = null;

  // Continuous ambience nodes
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private waterGain: GainNode | null = null;
  private menuPadGain: GainNode | null = null;

  // Continuous player vehicle loop nodes
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private tireGain: GainNode | null = null;
  private wasVehicleActive = false;
  private prevGear = 1;

  // Timers for organic ambience & rate-limiting duplicate sounds
  private birdTimer = 3.5;
  private thunderTimer = 11;
  private lastShellAt = 0;

  private unlocked = false;
  private buses: AudioBusSettings = {
    master: 0.65,
    muted: false,
    footsteps: 0.85,
    weapons: 0.9,
    environment: 0.7,
    vehicles: 0.8,
    music: 0.45,
    voice: 0.8,
  };

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);

      this.footstepsGain = this.ctx.createGain();
      this.weaponsGain = this.ctx.createGain();
      this.environmentGain = this.ctx.createGain();
      this.vehiclesGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.voiceGain = this.ctx.createGain();

      this.footstepsGain.connect(this.masterGain);
      this.weaponsGain.connect(this.masterGain);
      this.environmentGain.connect(this.masterGain);
      this.vehiclesGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.voiceGain.connect(this.masterGain);

      this.applyBusVolumes();

      // Shared 2-second white noise buffer
      const sr = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, sr * 2, sr);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      this.setupAmbience();
      this.setupEngineLoop();
      this.setupMenuPad();
      this.unlocked = true;
    } catch {
      // Web Audio unavailable
    }
  }

  public setVolume(v: number): void {
    this.buses.master = Math.max(0, Math.min(1, v));
    this.applyBusVolumes();
  }

  public setBusSettings(patch: Partial<AudioBusSettings>): void {
    Object.assign(this.buses, patch);
    this.applyBusVolumes();
  }

  private applyBusVolumes(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.buses.muted ? 0 : this.buses.master, t, 0.04);
    this.footstepsGain?.gain.setTargetAtTime(this.buses.footsteps, t, 0.04);
    this.weaponsGain?.gain.setTargetAtTime(this.buses.weapons, t, 0.04);
    this.environmentGain?.gain.setTargetAtTime(this.buses.environment, t, 0.04);
    this.vehiclesGain?.gain.setTargetAtTime(this.buses.vehicles, t, 0.04);
    this.musicGain?.gain.setTargetAtTime(this.buses.music, t, 0.08);
    this.voiceGain?.gain.setTargetAtTime(this.buses.voice, t, 0.04);
  }

  // Update Web Audio API 3D HRTF Listener orientation every frame (true L/R/Front/Back audio!)
  public updateListener(pos: THREE.Vector3, forward: THREE.Vector3, up: THREE.Vector3): void {
    if (!this.ctx || !this.unlocked) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x;
      l.positionY.value = pos.y;
      l.positionZ.value = pos.z;
      l.forwardX.value = forward.x;
      l.forwardY.value = forward.y;
      l.forwardZ.value = forward.z;
      l.upX.value = up.x;
      l.upY.value = up.y;
      l.upZ.value = up.z;
    } else if (l.setPosition && l.setOrientation) {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  // Helper: route a sound through HRTF 3D spatial panner + optional wall occlusion muffler
  private connectSpatial(
    source: AudioNode,
    dest: AudioNode,
    worldPos?: THREE.Vector3,
    refDist = 6,
    maxDist = 260,
    occluded = false
  ): void {
    if (!this.ctx || !worldPos) {
      source.connect(dest);
      return;
    }
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDist;
    panner.maxDistance = maxDist;
    panner.rolloffFactor = 1.05;
    panner.positionX.value = worldPos.x;
    panner.positionY.value = worldPos.y;
    panner.positionZ.value = worldPos.z;

    if (occluded) {
      const muffle = this.ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = 680;
      const atten = this.ctx.createGain();
      atten.gain.value = 0.62;
      source.connect(muffle);
      muffle.connect(atten);
      atten.connect(panner);
    } else {
      source.connect(panner);
    }
    panner.connect(dest);
  }

  private setupAmbience(): void {
    if (!this.ctx || !this.environmentGain || !this.noiseBuffer) return;

    // 1. Wind layer
    const wSrc = this.ctx.createBufferSource();
    wSrc.buffer = this.noiseBuffer;
    wSrc.loop = true;
    const wf = this.ctx.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = 360;
    wf.Q.value = 0.8;
    const wg = this.ctx.createGain();
    wg.gain.value = 0.04;
    wSrc.connect(wf); wf.connect(wg); wg.connect(this.environmentGain);
    wSrc.start();
    this.windFilter = wf;
    this.windGain = wg;

    // 2. Rain layer (activated during storm)
    const rSrc = this.ctx.createBufferSource();
    rSrc.buffer = this.noiseBuffer;
    rSrc.loop = true;
    const rf = this.ctx.createBiquadFilter();
    rf.type = 'bandpass';
    rf.frequency.value = 2400;
    rf.Q.value = 0.55;
    const rg = this.ctx.createGain();
    rg.gain.value = 0;
    rSrc.connect(rf); rf.connect(rg); rg.connect(this.environmentGain);
    rSrc.start();
    this.rainGain = rg;

    // 3. Flowing river/shoreline water loop
    const waSrc = this.ctx.createBufferSource();
    waSrc.buffer = this.noiseBuffer;
    waSrc.loop = true;
    const waf = this.ctx.createBiquadFilter();
    waf.type = 'bandpass';
    waf.frequency.value = 520;
    waf.Q.value = 0.9;
    const wag = this.ctx.createGain();
    wag.gain.value = 0;
    waSrc.connect(waf); waf.connect(wag); wag.connect(this.environmentGain);
    waSrc.start();
    this.waterGain = wag;
  }

  private setupMenuPad(): void {
    if (!this.ctx || !this.musicGain) return;
    // Subtle dark tactical atmospheric pad (only audible in menu/lobby)
    const o1 = this.ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.value = 73.42; // D2
    const o2 = this.ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = 110.0; // A2
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 260;
    const g = this.ctx.createGain();
    g.gain.value = 0.04;
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(this.musicGain);
    o1.start(); o2.start();
    this.menuPadGain = g;
  }

  public setMenuMusicActive(active: boolean): void {
    if (!this.ctx || !this.menuPadGain) return;
    this.menuPadGain.gain.setTargetAtTime(active ? 0.045 : 0.0, this.ctx.currentTime, 0.6);
  }

  public updateWindIntensity(intensity: number): void {
    if (!this.ctx || !this.windGain) return;
    this.windGain.gain.setTargetAtTime(0.03 + intensity * 0.13, this.ctx.currentTime, 0.25);
  }

  public updateEnvironment(
    dt: number,
    opts: { weather: string; nearRiverRatio: number; indoors: boolean }
  ): void {
    if (!this.ctx || !this.environmentGain) return;
    const t = this.ctx.currentTime;
    const isStorm = opts.weather === 'storm';
    const muffleFactor = opts.indoors ? 0.45 : 1.0;

    // Indoor/outdoor wind muffling
    this.windFilter?.frequency.setTargetAtTime(opts.indoors ? 185 : isStorm ? 640 : 360, t, 0.2);
    this.rainGain?.gain.setTargetAtTime(isStorm ? 0.16 * muffleFactor : 0, t, 0.35);
    this.waterGain?.gain.setTargetAtTime(opts.nearRiverRatio * 0.13 * muffleFactor, t, 0.25);

    // Forest birdsong chirps in daylight outdoors
    if (!isStorm && opts.weather !== 'night' && !opts.indoors) {
      this.birdTimer -= dt;
      if (this.birdTimer <= 0) {
        this.birdTimer = 3.2 + Math.random() * 6.5;
        this.playBirdChirp();
      }
    }

    // Distant rolling thunder during storm
    if (isStorm) {
      this.thunderTimer -= dt;
      if (this.thunderTimer <= 0) {
        this.thunderTimer = 9 + Math.random() * 14;
        this.playThunder();
      }
    }
  }

  private playBirdChirp(): void {
    if (!this.ctx || !this.environmentGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const base = 2400 + Math.random() * 900;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 1.28, t + 0.06);
    osc.frequency.exponentialRampToValueAtTime(base * 0.92, t + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.022, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g); g.connect(this.environmentGain);
    osc.start(t); osc.stop(t + 0.18);
  }

  private playThunder(): void {
    if (!this.ctx || !this.environmentGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(220, t);
    f.frequency.exponentialRampToValueAtTime(48, t + 2.8);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.45, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + 3.0);
    src.connect(f); f.connect(g); g.connect(this.environmentGain);
    src.start(t); src.stop(t + 3.1);
  }

  // ---- VEHICLES ----
  private setupEngineLoop(): void {
    if (!this.ctx || !this.vehiclesGain || !this.noiseBuffer) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    const sub = this.ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.value = 28;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    osc.connect(filter); sub.connect(filter); filter.connect(gain); gain.connect(this.vehiclesGain);
    osc.start(); sub.start();

    const tireSrc = this.ctx.createBufferSource();
    tireSrc.buffer = this.noiseBuffer;
    tireSrc.loop = true;
    const tf = this.ctx.createBiquadFilter();
    tf.type = 'bandpass';
    tf.frequency.value = 1400;
    tf.Q.value = 4.2;
    const tg = this.ctx.createGain();
    tg.gain.value = 0;
    tireSrc.connect(tf); tf.connect(tg); tg.connect(this.vehiclesGain);
    tireSrc.start();

    this.engineOsc = osc;
    this.engineSubOsc = sub;
    this.engineFilter = filter;
    this.engineGain = gain;
    this.tireGain = tg;
  }

  public updateEngine(active: boolean, speedRatio: number, isMoto: boolean, braking = false): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.engineSubOsc) return;
    const t = this.ctx.currentTime;
    if (active && !this.wasVehicleActive) {
      this.playEngineStart();
    } else if (!active && this.wasVehicleActive) {
      this.playEngineStop();
    }
    this.wasVehicleActive = active;

    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.08);
      this.tireGain?.gain.setTargetAtTime(0, t, 0.06);
      return;
    }

    // Realistic 4-gear RPM curve
    const abs = Math.min(1, Math.abs(speedRatio));
    const gear = abs < 0.25 ? 1 : abs < 0.5 ? 2 : abs < 0.78 ? 3 : 4;
    if (gear !== this.prevGear && abs > 0.2) {
      this.prevGear = gear;
    }
    const gearFrac = (abs * 4) % 1;
    const base = isMoto ? 82 : 46;
    const freq = base + (gear * 14) + gearFrac * (isMoto ? 92 : 54);

    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, t, 0.05);
    this.engineFilter?.frequency.setTargetAtTime(190 + abs * 360, t, 0.06);
    this.engineGain.gain.setTargetAtTime(0.075 + abs * 0.095, t, 0.08);
    this.tireGain?.gain.setTargetAtTime(braking && abs > 0.25 ? 0.09 : 0, t, 0.04);
  }

  public playEngineStart(): void {
    if (!this.ctx || !this.vehiclesGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(38, t);
    osc.frequency.exponentialRampToValueAtTime(115, t + 0.28);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.5);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    osc.connect(g); g.connect(this.vehiclesGain);
    osc.start(t); osc.stop(t + 0.58);
  }

  public playEngineStop(): void {
    if (!this.ctx || !this.vehiclesGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(62, t);
    osc.frequency.exponentialRampToValueAtTime(22, t + 0.3);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(g); g.connect(this.vehiclesGain);
    osc.start(t); osc.stop(t + 0.34);
  }

  public playHorn(): void {
    if (!this.ctx || !this.vehiclesGain) return;
    const t = this.ctx.currentTime;
    [350, 440].forEach((freq) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const f = this.ctx!.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = freq * 2;
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(f); f.connect(g); g.connect(this.vehiclesGain!);
      osc.start(t); osc.stop(t + 0.4);
    });
  }

  public playVehicleCrash(intensity = 0.8): void {
    if (!this.ctx || !this.vehiclesGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 420;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28 * intensity, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    src.connect(f); f.connect(g); g.connect(this.vehiclesGain);
    src.start(t); src.stop(t + 0.28);
  }

  // ---- WEAPONS (3D HRTF SPATIALIZED + OCCLUSION + DISTANT ECHO!) ----
  public playGunshot(
    weaponId: WeaponId,
    distance = 0,
    suppressed = false,
    worldPos?: THREE.Vector3,
    occluded = false
  ): void {
    if (!this.ctx || !this.weaponsGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const p = WEAPON_AUDIO[weaponId] ?? WEAPON_AUDIO.m416;
    const atten = distance <= 2 ? 1 : Math.max(0.04, 1 / (1 + distance * (suppressed ? 0.085 : 0.036)));
    if (atten < 0.045) return;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = suppressed ? 'lowpass' : 'bandpass';
    const distantShift = distance > 45 ? 0.68 : 1.0;
    filter.frequency.value = (suppressed ? 640 : p.bpFreq) * distantShift;
    filter.frequency.exponentialRampToValueAtTime(suppressed ? 140 : p.bpEnd, t + p.dur);
    filter.Q.value = p.q;

    const g = this.ctx.createGain();
    const vol = (suppressed ? p.vol * 0.42 : p.vol) * (worldPos ? 1 : atten);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (suppressed ? 0.095 : p.dur));

    noise.connect(filter);
    filter.connect(g);
    this.connectSpatial(g, this.weaponsGain, worldPos, 7, suppressed ? 75 : 290, occluded);
    noise.start(t);
    noise.stop(t + p.dur + 0.03);

    // Low punch kick
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(p.punchFreq, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.11);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(vol * 0.62, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(og);
    this.connectSpatial(og, this.weaponsGain, worldPos, 7, 160, occluded);
    osc.start(t); osc.stop(t + 0.13);

    // Subtle distant canyon/field tail echo for unsuppressed high-power shots
    if (!suppressed && p.echoAmt > 0.15 && distance < 220) {
      const eSrc = this.ctx.createBufferSource();
      eSrc.buffer = this.noiseBuffer;
      const ef = this.ctx.createBiquadFilter();
      ef.type = 'lowpass'; ef.frequency.value = 460;
      const eg = this.ctx.createGain();
      const delay = 0.08 + Math.min(0.28, distance * 0.002);
      eg.gain.setValueAtTime(0.001, t + delay);
      eg.gain.linearRampToValueAtTime(vol * p.echoAmt * 0.35, t + delay + 0.03);
      eg.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.42);
      eSrc.connect(ef); ef.connect(eg); eg.connect(this.weaponsGain);
      eSrc.start(t + delay); eSrc.stop(t + delay + 0.45);
    }
  }

  public playShellBounce(surface: SurfaceType = 'concrete'): void {
    if (!this.ctx || !this.weaponsGain) return;
    const now = performance.now();
    if (now - this.lastShellAt < 90) return; // avoid stacking
    this.lastShellAt = now;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const base = surface === 'metal' ? 4200 : surface === 'wood' ? 2100 : 3400;
    osc.frequency.setValueAtTime(base + Math.random() * 600, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.025, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    osc.connect(g); g.connect(this.weaponsGain);
    osc.start(t); osc.stop(t + 0.045);
  }

  public playEmptyClick(): void {
    if (!this.ctx || !this.weaponsGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1150, t);
    osc.frequency.exponentialRampToValueAtTime(320, t + 0.022);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    osc.connect(g); g.connect(this.weaponsGain);
    osc.start(t); osc.stop(t + 0.035);
  }

  public playImpact(kind: 'blood' | 'spark' | 'dirt', worldPos?: THREE.Vector3): void {
    if (!this.ctx || !this.weaponsGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = kind === 'spark' ? 3200 : kind === 'blood' ? 320 : 880;
    f.Q.value = kind === 'spark' ? 3.5 : 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(kind === 'spark' ? 0.09 : 0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    src.connect(f); f.connect(g);
    this.connectSpatial(g, this.weaponsGain, worldPos, 4, 80, false);
    src.start(t); src.stop(t + 0.09);
  }

  public playReload(): void {
    if (!this.ctx || !this.weaponsGain) return;
    const t = this.ctx.currentTime;
    const steps: [number, number, number][] = [
      [0, 420, 0.08],    // mag out
      [0.32, 540, 0.09], // mag in
      [0.64, 840, 0.11], // bolt rack
    ];
    steps.forEach(([off, freq, vol]) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, t + off);
      osc.frequency.exponentialRampToValueAtTime(190, t + off + 0.045);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(vol, t + off);
      g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.055);
      osc.connect(g); g.connect(this.weaponsGain!);
      osc.start(t + off); osc.stop(t + off + 0.06);
    });
  }

  // ---- 7-SURFACE FOOTSTEP AUDIO (grass, concrete, wood, sand, dirt, metal, water) ----
  public playFootstep(
    sprinting: boolean,
    inWater = false,
    surface?: SurfaceType,
    crouching = false
  ): void {
    if (!this.ctx || !this.footstepsGain || !this.noiseBuffer) return;
    const surf: SurfaceType = inWater ? 'water' : surface || 'grass';
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    let dur = 0.075;
    let baseVol = sprinting ? 0.13 : crouching ? 0.032 : 0.072;

    switch (surf) {
      case 'water':
        filter.type = 'bandpass'; filter.frequency.value = 640 + Math.random() * 180; filter.Q.value = 1.4; dur = 0.15; break;
      case 'metal':
        filter.type = 'highpass'; filter.frequency.value = 1800 + Math.random() * 350; filter.Q.value = 2.8; dur = 0.09; baseVol *= 1.15; break;
      case 'concrete':
        filter.type = 'bandpass'; filter.frequency.value = 720 + Math.random() * 200; filter.Q.value = 1.8; dur = 0.065; break;
      case 'wood':
        filter.type = 'bandpass'; filter.frequency.value = 420 + Math.random() * 110; filter.Q.value = 2.4; dur = 0.085; break;
      case 'sand':
        filter.type = 'highpass'; filter.frequency.value = 1400 + Math.random() * 300; filter.Q.value = 0.8; dur = 0.1; baseVol *= 0.85; break;
      case 'dirt':
        filter.type = 'bandpass'; filter.frequency.value = 340 + Math.random() * 120; filter.Q.value = 1.5; dur = 0.078; break;
      default: // grass
        filter.type = 'bandpass'; filter.frequency.value = 290 + Math.random() * 140; filter.Q.value = 2.0; dur = 0.08; break;
    }

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(baseVol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter); filter.connect(g); g.connect(this.footstepsGain);
    src.start(t); src.stop(t + dur + 0.03);
  }

  public playExplosion(distance = 0, worldPos?: THREE.Vector3): void {
    if (!this.ctx || !this.weaponsGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const atten = distance <= 5 ? 1 : Math.max(0.08, 1 / (1 + distance * 0.018));

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, t);
    filter.frequency.exponentialRampToValueAtTime(58, t + 1.2);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.95 * (worldPos ? 1 : atten), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.25);
    src.connect(filter); filter.connect(g);
    this.connectSpatial(g, this.weaponsGain, worldPos, 12, 380, false);
    src.start(t); src.stop(t + 1.3);

    const boom = this.ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(92, t);
    boom.frequency.exponentialRampToValueAtTime(22, t + 0.65);
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.8 * (worldPos ? 1 : atten), t);
    bg.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    boom.connect(bg);
    this.connectSpatial(bg, this.weaponsGain, worldPos, 12, 380, false);
    boom.start(t); boom.stop(t + 0.72);
  }

  public playHitMarker(headshot = false): void {
    if (!this.ctx || !this.weaponsGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = headshot ? 'triangle' : 'square';
    osc.frequency.setValueAtTime(headshot ? 1480 : 960, t);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 2200 : 620, t + 0.055);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(headshot ? 0.2 : 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    osc.connect(g); g.connect(this.weaponsGain);
    osc.start(t); osc.stop(t + 0.08);
  }

  public playKillChime(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    [660, 990].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.07);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.18, t + i * 0.07);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.07 + 0.22);
      osc.connect(g); g.connect(this.masterGain!);
      osc.start(t + i * 0.07); osc.stop(t + i * 0.07 + 0.24);
    });
  }

  public playPickup(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(840, t + 0.08);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(g); g.connect(this.masterGain);
    osc.start(t); osc.stop(t + 0.11);
  }

  public playHurt(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(58, t + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    osc.connect(g); g.connect(this.masterGain);
    osc.start(t); osc.stop(t + 0.16);
  }

  public playHeal(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    [440, 554, 659].forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t + i * 0.06);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.09, t + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.06 + 0.25);
      osc.connect(g); g.connect(this.masterGain!);
      osc.start(t + i * 0.06); osc.stop(t + i * 0.06 + 0.26);
    });
  }

  public playUI(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.07, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    osc.connect(g); g.connect(this.masterGain);
    osc.start(t); osc.stop(t + 0.05);
  }

  public playCountdownBeep(final = false): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(final ? 1040 : 520, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (final ? 0.35 : 0.14));
    osc.connect(g); g.connect(this.masterGain);
    osc.start(t); osc.stop(t + (final ? 0.38 : 0.16));
  }

  public playSmokeHiss(distance = 0, worldPos?: THREE.Vector3): void {
    if (!this.ctx || !this.weaponsGain || !this.noiseBuffer) return;
    const atten = distance <= 3 ? 1 : Math.max(0.06, 1 / (1 + distance * 0.05));
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18 * (worldPos ? 1 : atten), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
    src.connect(f); f.connect(g);
    this.connectSpatial(g, this.weaponsGain, worldPos, 6, 95, false);
    src.start(t); src.stop(t + 1.85);
  }

  public playZoneWarning(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    [420, 320].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t + i * 0.16);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.08, t + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.16 + 0.14);
      osc.connect(g); g.connect(this.masterGain!);
      osc.start(t + i * 0.16); osc.stop(t + i * 0.16 + 0.16);
    });
  }

  public playFlashRing(intensity = 1.0): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 3950;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.16 * intensity, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.6);
    osc.connect(g); g.connect(this.masterGain);
    osc.start(t); osc.stop(t + 2.7);
  }
}
