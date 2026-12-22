import { WeaponId } from './types';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private volume = 0.65;
  private unlocked = false;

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
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);

      // Shared white noise buffer
      const sr = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, sr * 2, sr);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      this.setupAmbientWind();
      this.setupEngineLoop();
      this.unlocked = true;
    } catch {
      // Audio unavailable
    }
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  private setupAmbientWind(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.8;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.045;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();
    this.ambientGain = gain;
  }

  private setupEngineLoop(): void {
    if (!this.ctx || !this.masterGain) return;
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

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start();
    sub.start();

    this.engineOsc = osc;
    this.engineSubOsc = sub;
    this.engineGain = gain;
  }

  public updateEngine(active: boolean, speedRatio: number, isMoto: boolean): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.engineSubOsc) return;
    const t = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    const base = isMoto ? 82 : 48;
    const freq = base + Math.abs(speedRatio) * (isMoto ? 145 : 78);
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.06);
    this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, t, 0.06);
    this.engineGain.gain.setTargetAtTime(0.08 + Math.abs(speedRatio) * 0.09, t, 0.08);
  }

  public updateWindIntensity(intensity: number): void {
    if (!this.ctx || !this.ambientGain) return;
    this.ambientGain.gain.setTargetAtTime(0.035 + intensity * 0.14, this.ctx.currentTime, 0.25);
  }

  public playGunshot(weaponId: WeaponId, distance = 0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const atten = distance <= 2 ? 1 : Math.max(0.04, 1 / (1 + distance * 0.042));
    if (atten < 0.05) return;

    // Noise burst (crack/muzzle blast)
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const dur =
      weaponId === 'kar98k'
        ? 0.42
        : weaponId === 's12k'
        ? 0.32
        : weaponId === 'akm'
        ? 0.2
        : weaponId === 'p92'
        ? 0.14
        : 0.17;

    filter.frequency.value =
      weaponId === 'kar98k'
        ? 950
        : weaponId === 's12k'
        ? 680
        : weaponId === 'ump45'
        ? 1650
        : weaponId === 'p92'
        ? 1800
        : 1200;
    filter.frequency.exponentialRampToValueAtTime(220, t + dur);
    filter.Q.value = weaponId === 's12k' ? 0.6 : 0.9;

    const g = this.ctx.createGain();
    const vol = (weaponId === 'kar98k' ? 0.65 : weaponId === 's12k' ? 0.6 : 0.42) * atten;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    noise.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    noise.start(t);
    noise.stop(t + dur + 0.02);

    // Low punch oscillator
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const fStart = weaponId === 'kar98k' ? 185 : weaponId === 's12k' ? 140 : 165;
    osc.frequency.setValueAtTime(fStart, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);

    const og = this.ctx.createGain();
    og.gain.setValueAtTime(vol * 0.65, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);

    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  public playReload(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const clicks = [0, 0.28, 0.55];
    clicks.forEach((off, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i === 2 ? 780 : 420 + i * 110, t + off);
      osc.frequency.exponentialRampToValueAtTime(190, t + off + 0.045);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.09, t + off);
      g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.05);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t + off);
      osc.stop(t + off + 0.06);
    });
  }

  public playFootstep(sprinting: boolean, inWater = false): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = inWater ? 620 : 280 + Math.random() * 140;
    filter.Q.value = inWater ? 1.5 : 2.1;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sprinting ? 0.11 : 0.065, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (inWater ? 0.14 : 0.075));

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.16);
  }

  public playExplosion(distance = 0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const atten = distance <= 5 ? 1 : Math.max(0.08, 1 / (1 + distance * 0.02));

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, t);
    filter.frequency.exponentialRampToValueAtTime(65, t + 1.15);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.95 * atten, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(t);
    src.stop(t + 1.25);

    const boom = this.ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(92, t);
    boom.frequency.exponentialRampToValueAtTime(22, t + 0.65);

    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.8 * atten, t);
    bg.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    boom.connect(bg);
    bg.connect(this.masterGain);
    boom.start(t);
    boom.stop(t + 0.72);
  }

  public playHitMarker(headshot = false): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = headshot ? 'triangle' : 'square';
    osc.frequency.setValueAtTime(headshot ? 1480 : 960, t);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 2200 : 620, t + 0.055);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(headshot ? 0.2 : 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.08);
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
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t + i * 0.07);
      osc.stop(t + i * 0.07 + 0.24);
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
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.11);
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
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.16);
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
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t + i * 0.06);
      osc.stop(t + i * 0.06 + 0.26);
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
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.05);
  }
}
