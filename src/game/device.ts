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
