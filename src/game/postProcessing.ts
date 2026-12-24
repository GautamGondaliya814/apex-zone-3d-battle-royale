import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export interface PostFxConfig {
  enabled: boolean;
  bloomEnabled: boolean;
  bloomStrength: number;
  fxaaEnabled: boolean;
  vignetteStrength: number;
  contrast: number;
  saturation: number;
  menuDofAmount: number;
  motionBlurAmount: number;
  sharpness: number;
}

const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.08 },
    uVignette: { value: 0.2 },
    uWarmth: { value: 0.015 },
    uSharpness: { value: 0.14 },
    uSunGlow: { value: 0.06 },
    uMenuDof: { value: 0.0 },
    uBlurDir: { value: new THREE.Vector2(0, 0) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform float uWarmth;
    uniform float uSharpness;
    uniform float uSunGlow;
    uniform float uMenuDof;
    uniform vec2 uBlurDir;
    varying vec2 vUv;

    void main() {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;

      // Lightweight directional camera motion blur when turning quickly
      float blurLen = length(uBlurDir);
      if (blurLen > 0.0002) {
        vec3 acc = col * 0.4;
        acc += texture2D(tDiffuse, vUv + uBlurDir * 0.5).rgb * 0.2;
        acc += texture2D(tDiffuse, vUv - uBlurDir * 0.5).rgb * 0.2;
        acc += texture2D(tDiffuse, vUv + uBlurDir).rgb * 0.1;
        acc += texture2D(tDiffuse, vUv - uBlurDir).rgb * 0.1;
        col = acc;
      }

      // Subtle radial edge depth-of-field for lobby & character showcase views
      if (uMenuDof > 0.001) {
        float dist = length((vUv - 0.5) * vec2(1.15, 1.0));
        float blurAmt = smoothstep(0.28, 0.78, dist) * uMenuDof;
        if (blurAmt > 0.01) {
          vec2 off = texel * (2.5 * blurAmt);
          vec3 blurCol = (
            texture2D(tDiffuse, vUv + vec2(off.x, 0.0)).rgb +
            texture2D(tDiffuse, vUv - vec2(off.x, 0.0)).rgb +
            texture2D(tDiffuse, vUv + vec2(0.0, off.y)).rgb +
            texture2D(tDiffuse, vUv - vec2(0.0, off.y)).rgb
          ) * 0.25;
          col = mix(col, blurCol, clamp(blurAmt * 0.85, 0.0, 0.85));
        }
      }

      // Subtle edge-aware unsharp mask for crisp PC textures (no haloing)
      if (uSharpness > 0.001 && blurLen < 0.0005 && uMenuDof < 0.05) {
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
        vec3 lap = col - 0.25 * (n + s + e + w);
        col += lap * uSharpness;
      }

      // Balanced daylight color grade (warm sunlit highs, crisp shadows, natural saturation)
      col = (col - 0.5) * uContrast + 0.5;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col.r += uWarmth * 0.65;
      col.b -= uWarmth * 0.45;

      // Subtle golden atmospheric sun scatter glow near upper horizon
      if (uSunGlow > 0.001) {
        float sunD = length((vUv - vec2(0.76, 0.82)) * vec2(1.0, 1.25));
        float rays = pow(max(0.0, 1.0 - sunD * 0.92), 2.8) * uSunGlow;
        col += vec3(1.0, 0.9, 0.72) * rays;
      }

      // Subtle lens vignette
      if (uVignette > 0.001) {
        float d = length((vUv - 0.5) * vec2(1.05, 1.0));
        float vig = 1.0 - smoothstep(0.45, 0.92, d) * uVignette;
        col *= vig;
      }

      gl_FragColor = vec4(max(col, vec3(0.0)), base.a);
    }
  `,
};

export class PostProcessingPipeline {
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private gradePass: ShaderPass;
  private fxaaPass: FXAAPass;
  private outputPass: OutputPass;
  private renderTarget: THREE.WebGLRenderTarget;
  private config: PostFxConfig = {
    enabled: false,
    bloomEnabled: true,
    bloomStrength: 0.2,
    fxaaEnabled: true,
    vignetteStrength: 0.16,
    contrast: 1.05,
    saturation: 1.08,
    menuDofAmount: 0,
    motionBlurAmount: 0,
    sharpness: 0.14,
  };

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) {
    this.renderTarget = new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
      type: THREE.HalfFloatType,
      colorSpace: THREE.LinearSRGBColorSpace,
    });
    this.composer = new EffectComposer(renderer, this.renderTarget);
    this.composer.addPass(new RenderPass(scene, camera));

    // High threshold keeps gameplay crisp — only flashes, sun glints, explosions & flames bloom
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(Math.max(1, width), Math.max(1, height)), 0.2, 0.35, 1.05);
    this.composer.addPass(this.bloomPass);

    this.gradePass = new ShaderPass(CinematicGradeShader);
    this.composer.addPass(this.gradePass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.fxaaPass = new FXAAPass();
    this.composer.addPass(this.fxaaPass);

    this.resize(width, height, renderer.getPixelRatio());
  }

  public setConfig(patch: Partial<PostFxConfig>): void {
    Object.assign(this.config, patch);
    this.bloomPass.enabled = this.config.bloomEnabled && this.config.bloomStrength > 0.01;
    this.bloomPass.strength = this.config.bloomStrength;
    this.fxaaPass.enabled = this.config.fxaaEnabled;
    this.gradePass.uniforms.uContrast.value = this.config.contrast;
    this.gradePass.uniforms.uSaturation.value = this.config.saturation;
    this.gradePass.uniforms.uVignette.value = this.config.vignetteStrength;
    this.gradePass.uniforms.uSharpness.value = this.config.sharpness;
    this.gradePass.uniforms.uMenuDof.value = this.config.menuDofAmount;
  }

  public setMood(weather: string): void {
    const u = this.gradePass.uniforms;
    if (weather === 'sunset') {
      u.uWarmth.value = 0.045;
      u.uSaturation.value = 1.14;
      u.uContrast.value = 1.08;
      u.uSunGlow.value = 0.14;
    } else if (weather === 'night') {
      u.uWarmth.value = -0.03;
      u.uSaturation.value = 0.92;
      u.uContrast.value = 1.07;
      u.uSunGlow.value = 0.0;
    } else if (weather === 'storm' || weather === 'light_rain' || weather === 'fog') {
      u.uWarmth.value = -0.018;
      u.uSaturation.value = 0.94;
      u.uContrast.value = 1.05;
      u.uSunGlow.value = 0.0;
    } else if (weather === 'sandstorm') {
      u.uWarmth.value = 0.05;
      u.uSaturation.value = 1.05;
      u.uContrast.value = 1.04;
      u.uSunGlow.value = 0.08;
    } else {
      u.uWarmth.value = 0.014;
      u.uSaturation.value = this.config.saturation;
      u.uContrast.value = this.config.contrast;
      u.uSunGlow.value = weather === 'overcast' || weather === 'heavy_rain' ? 0.0 : 0.055;
    }
  }

  public setMotionBlurVelocity(vx: number, vy: number): void {
    const amt = this.config.motionBlurAmount;
    const clampedX = Math.max(-0.014, Math.min(0.014, vx * amt));
    const clampedY = Math.max(-0.014, Math.min(0.014, vy * amt));
    this.gradePass.uniforms.uBlurDir.value.set(clampedX, clampedY);
  }

  public resize(width: number, height: number, pixelRatio: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    const effW = Math.max(1, Math.floor(w * pixelRatio));
    const effH = Math.max(1, Math.floor(h * pixelRatio));
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(effW, effH);
    this.gradePass.uniforms.uResolution.value.set(effW, effH);
    const fxaaRes = this.fxaaPass.material?.uniforms?.resolution;
    if (fxaaRes) fxaaRes.value.set(1 / effW, 1 / effH);
  }

  public render(isMenuPreview = false): void {
    if (!this.config.enabled) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.gradePass.uniforms.uMenuDof.value = isMenuPreview ? 0.85 : 0.0;
    this.composer.render();
  }

  public dispose(): void {
    this.bloomPass.dispose();
    this.renderTarget.dispose();
    this.composer.dispose();
  }
}
