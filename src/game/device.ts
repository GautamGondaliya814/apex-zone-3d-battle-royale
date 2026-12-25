// APEX ZONE — Cross-Platform Browser Device Detection, Auto Quality & WebGL Capability Checks
// Pure TypeScript (safe to test directly in Node.js without DOM/Three.js!)

export type DeviceKind = 'desktop' | 'tablet' | 'mobile';
export type RecommendedQuality = 'very_low' | 'low' | 'medium' | 'high' | 'ultra';

export interface DeviceEnvInput {
  userAgent: string;
  screenWidth: number;
  screenHeight: number;
  maxTouchPoints: number;
  devicePixelRatio: number;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  hasDeviceOrientation?: boolean;
}

export interface DeviceProfile {
  kind: DeviceKind;
  hasTouch: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isSafari: boolean;
  isPortrait: boolean;
  screenWidth: number;
  screenHeight: number;
  pixelRatio: number;
  hardwareConcurrency: number;
  deviceMemoryGb: number;
  supportsGyro: boolean;
  recommendedQuality: RecommendedQuality;
  recommendedScale: number;
  recommendedButtonSize: number;
}

export function classifyDevice(env: DeviceEnvInput): DeviceProfile {
  const ua = String(env.userAgent || '').toLowerCase();
  const w = Math.max(1, Number(env.screenWidth) || 1280);
  const h = Math.max(1, Number(env.screenHeight) || 720);
  const minDim = Math.min(w, h);
  const maxDim = Math.max(w, h);
  const hasTouch = (env.maxTouchPoints || 0) > 0 || /mobi|android|iphone|ipad|ipod|touch/.test(ua);
  const isIOS = /iphone|ipad|ipod/.test(ua) || (ua.includes('macintosh') && (env.maxTouchPoints || 0) > 1);
  const isAndroid = ua.includes('android');
  const isSafari = ua.includes('safari') && !ua.includes('chrome') && !ua.includes('crios') && !ua.includes('android');

  let kind: DeviceKind = 'desktop';
  if (/ipad|tablet/.test(ua) || (isIOS && minDim >= 680) || (hasTouch && minDim >= 600 && maxDim <= 1400)) {
    kind = 'tablet';
  } else if (/iphone|ipod|mobi/.test(ua) || (isAndroid && minDim < 680) || (hasTouch && maxDim < 920)) {
    kind = 'mobile';
  }

  const cores = Math.max(1, env.hardwareConcurrency || (kind === 'desktop' ? 8 : 4));
  const mem = Math.max(1, env.deviceMemoryGb || (kind === 'desktop' ? 8 : kind === 'tablet' ? 4 : 3));

  // Hardware-aware Auto Quality (NEVER forces Ultra on low-powered phones!)
  let recommendedQuality: RecommendedQuality = 'high';
  let recommendedScale = 1.0;
  if (kind === 'mobile') {
    if (cores <= 4 && mem <= 2) {
      recommendedQuality = 'very_low';
      recommendedScale = 0.7;
    } else if (cores <= 6 || mem <= 4) {
      recommendedQuality = 'low';
      recommendedScale = 0.85;
    } else {
      recommendedQuality = 'medium';
      recommendedScale = 0.9;
    }
  } else if (kind === 'tablet') {
    recommendedQuality = cores >= 6 && mem >= 4 ? 'medium' : 'low';
    recommendedScale = 0.9;
  } else {
    recommendedQuality = cores >= 8 && mem >= 8 ? 'high' : 'medium';
    recommendedScale = 1.0;
  }

  return {
    kind,
    hasTouch,
    isIOS,
    isAndroid,
    isSafari,
    isPortrait: h > w,
    screenWidth: w,
    screenHeight: h,
    pixelRatio: Math.max(1, Math.min(3, env.devicePixelRatio || 1)),
    hardwareConcurrency: cores,
    deviceMemoryGb: mem,
    supportsGyro: !!env.hasDeviceOrientation && hasTouch,
    recommendedQuality,
    recommendedScale,
    recommendedButtonSize: kind === 'mobile' ? 0.95 : kind === 'tablet' ? 1.05 : 1.0,
  };
}

export function detectBrowserDevice(): DeviceProfile {
  const nav = typeof navigator !== 'undefined' ? navigator : ({} as Navigator & { deviceMemory?: number });
  const win = typeof window !== 'undefined' ? window : ({ innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 } as Window);
  return classifyDevice({
    userAgent: nav.userAgent || '',
    screenWidth: win.innerWidth || 1280,
    screenHeight: win.innerHeight || 720,
    maxTouchPoints: nav.maxTouchPoints || 0,
    devicePixelRatio: win.devicePixelRatio || 1,
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemoryGb: (nav as { deviceMemory?: number }).deviceMemory,
    hasDeviceOrientation: typeof window !== 'undefined' && 'DeviceOrientationEvent' in window,
  });
}

export interface WebGLCapability {
  supported: boolean;
  version: 0 | 1 | 2;
  message: string;
}

export function checkWebGLSupport(): WebGLCapability {
  if (typeof document === 'undefined') {
    return { supported: true, version: 2, message: 'ok' };
  }
  try {
    const c = document.createElement('canvas');
    if (c.getContext('webgl2')) {
      return { supported: true, version: 2, message: 'WebGL 2 supported' };
    }
    if (c.getContext('webgl') || c.getContext('experimental-webgl')) {
      return { supported: true, version: 1, message: 'WebGL 1 fallback active' };
    }
    return {
      supported: false,
      version: 0,
      message: 'Your browser or device does not support WebGL 3D graphics. Please enable hardware acceleration or use a modern Chrome, Edge, Firefox, or Safari browser.',
    };
  } catch {
    return { supported: false, version: 0, message: 'WebGL context initialization failed.' };
  }
}

export function shouldFrameRun(nowMs: number, lastRenderMs: number, fpsLimit: number): boolean {
  if (!fpsLimit || fpsLimit <= 0) return true;
  const minInterval = 1000 / fpsLimit;
  return nowMs - lastRenderMs >= minInterval - 0.5;
}

export type PerformanceModePreset = 'battery' | 'performance' | 'balanced' | 'quality';

export interface GpuInfo {
  maxTextureSize: number;
  maxRenderbufferSize: number;
  rendererName: string;
  tier: 'low' | 'medium' | 'high';
}

/**
 * Safely query real WebGL GPU limits and estimate hardware tier (works across Chrome, Safari & Firefox).
 */
export function probeGpuCapabilities(gl: WebGLRenderingContext | WebGL2RenderingContext | null): GpuInfo {
  if (!gl) {
    return { maxTextureSize: 2048, maxRenderbufferSize: 2048, rendererName: 'unknown', tier: 'low' };
  }
  const maxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048);
  const maxRb = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 2048);
  let rendererName = 'generic-webgl';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      rendererName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || 'generic-webgl');
    }
  } catch {
    // Privacy-hardened browsers (e.g., Safari/Firefox) may block debug renderer info
  }
  const lowMatch = /swiftshader|llvmpipe|software|adreno\s*[345]|adreno\s*61|mali-[gt]?[345]|powervr/i.test(rendererName);
  const highMatch = /rtx|radeon\s*rx|apple\s*m[1-9]|adreno\s*7|mali-g7[6-9]|geforce\s*gtx\s*1[06]/i.test(rendererName);
  const tier: 'low' | 'medium' | 'high' =
    maxTex < 4096 || lowMatch ? 'low' : highMatch || maxTex >= 16384 ? 'high' : 'medium';

  return { maxTextureSize: maxTex, maxRenderbufferSize: maxRb, rendererName: rendererName.slice(0, 64), tier };
}

/**
 * Map a friendly performance mode button directly into concrete rendering parameters.
 */
export function getPerformanceModePatch(mode: PerformanceModePreset): {
  quality: RecommendedQuality;
  fpsLimit: 30 | 60 | 0;
  resolutionScale: number;
  vegetationDensity: number;
  effectsQuality: 'low' | 'medium' | 'high';
  reflectionQuality: 'low' | 'medium' | 'high';
  postProcessing: boolean;
  motionBlur: boolean;
} {
  if (mode === 'battery') {
    return { quality: 'very_low', fpsLimit: 30, resolutionScale: 0.72, vegetationDensity: 0.2, effectsQuality: 'low', reflectionQuality: 'low', postProcessing: false, motionBlur: false };
  }
  if (mode === 'performance') {
    return { quality: 'low', fpsLimit: 60, resolutionScale: 0.85, vegetationDensity: 0.45, effectsQuality: 'low', reflectionQuality: 'low', postProcessing: false, motionBlur: false };
  }
  if (mode === 'quality') {
    return { quality: 'ultra', fpsLimit: 0, resolutionScale: 1.0, vegetationDensity: 1.0, effectsQuality: 'high', reflectionQuality: 'high', postProcessing: true, motionBlur: false };
  }
  return { quality: 'medium', fpsLimit: 60, resolutionScale: 1.0, vegetationDensity: 0.7, effectsQuality: 'medium', reflectionQuality: 'medium', postProcessing: true, motionBlur: false };
}

/**
 * Lightweight zero-allocation adaptive frame-time monitor for thermal/battery protection.
 * Recommends/applies a resolution step-down ONLY after sustained slow frames (never flickers!).
 */
export class AdaptivePerfScaler {
  private accumMs = 0;
  private frames = 0;
  private lastAdjustMs = 0;
  public currentScale = 1.0;

  constructor(initialScale = 1.0) {
    this.currentScale = Math.max(0.6, Math.min(1.0, initialScale));
  }

  public sample(rawFrameMs: number, nowMs: number): { changed: boolean; nextScale: number; avgFps: number } {
    if (rawFrameMs <= 0 || rawFrameMs > 500) {
      return { changed: false, nextScale: this.currentScale, avgFps: 60 };
    }
    this.accumMs += rawFrameMs;
    this.frames++;
    if (this.accumMs < 3000 || this.frames < 18) {
      return { changed: false, nextScale: this.currentScale, avgFps: 0 };
    }
    const avgMs = this.accumMs / this.frames;
    const avgFps = 1000 / Math.max(1, avgMs);
    this.accumMs = 0;
    this.frames = 0;

    if (nowMs - this.lastAdjustMs < 6000) {
      return { changed: false, nextScale: this.currentScale, avgFps };
    }
    // Step resolution down smoothly if sustained < 26 FPS (prevents thermal throttling & jank!)
    if (avgFps < 26 && this.currentScale > 0.62) {
      this.currentScale = Math.max(0.6, Math.round((this.currentScale - 0.14) * 100) / 100);
      this.lastAdjustMs = nowMs;
      return { changed: true, nextScale: this.currentScale, avgFps };
    }
    return { changed: false, nextScale: this.currentScale, avgFps };
  }

  public reset(scale = 1.0): void {
    this.accumMs = 0;
    this.frames = 0;
    this.currentScale = Math.max(0.6, Math.min(1.0, scale));
  }
}
