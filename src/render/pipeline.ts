import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { type ArenaTheme, assertNever } from '../types/game';

interface ArenaGradeProfile {
  readonly exposure: number;
  readonly contrast: number;
  readonly saturation: number;
  readonly shadowTint: readonly [number, number, number];
  readonly midTint: readonly [number, number, number];
  readonly highlightTint: readonly [number, number, number];
  readonly hazeColor: readonly [number, number, number];
  readonly hazeStart: number;
  readonly hazeDensity: number;
  readonly hazeMax: number;
}

function halton(index: number, base: number): number {
  let result = 0;
  let f = 1 / base;
  let i = index;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

const HALTON_COUNT = 16;
const HALTON_JITTER: ReadonlyArray<readonly [number, number]> = Array.from(
  { length: HALTON_COUNT },
  (_, idx) => [halton(idx + 1, 2) - 0.5, halton(idx + 1, 3) - 0.5],
);

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Combined Temporal Anti-Aliasing (TAA) + Depth-Reprojected 6-Tap Clamped Velocity Motion Blur
const TAA_VELOCITY_FRAG = /* glsl */ `
  uniform sampler2D uCurrentColor;
  uniform sampler2D uHistoryColor;
  uniform sampler2D uDepthTex;
  uniform vec2 uTexelSize;
  uniform mat4 uInvCurrJitteredVP;
  uniform mat4 uCurrUnjitteredVP;
  uniform mat4 uPrevUnjitteredVP;
  uniform float uHasHistory;
  uniform float uHasDepth;
  uniform float uMotionBlurScale;
  varying vec2 vUv;

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  // Brian Karis perceptual HDR weighting prevents specular firefly flicker during TAA resolve
  vec3 hdrWeightEncode(vec3 c) {
    return c / (1.0 + max(0.0, luma(c)));
  }

  vec3 hdrWeightDecode(vec3 c) {
    return c / max(0.0001, 1.0 - min(0.9995, luma(c)));
  }

  vec3 rgbToYCoCg(vec3 c) {
    float y = 0.25 * c.r + 0.5 * c.g + 0.25 * c.b;
    float co = 0.5 * c.r - 0.5 * c.b;
    float cg = -0.25 * c.r + 0.5 * c.g - 0.25 * c.b;
    return vec3(y, co, cg);
  }

  vec3 yCoCgToRgb(vec3 ycc) {
    float tmp = ycc.x - ycc.z;
    return vec3(tmp + ycc.y, ycc.x + ycc.z, tmp - ycc.y);
  }

  vec2 computeScreenVelocity(vec2 uv) {
    if (uHasDepth < 0.5) {
      return vec2(0.0);
    }
    float depth = texture2D(uDepthTex, uv).r;
    vec4 ndcJittered = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 worldPos = uInvCurrJitteredVP * ndcJittered;
    worldPos /= max(1e-6, worldPos.w);

    vec4 currClip = uCurrUnjitteredVP * worldPos;
    vec4 prevClip = uPrevUnjitteredVP * worldPos;
    if (currClip.w <= 1e-5 || prevClip.w <= 1e-5) {
      return vec2(0.0);
    }
    vec2 currUv = (currClip.xy / currClip.w) * 0.5 + 0.5;
    vec2 prevUv = (prevClip.xy / prevClip.w) * 0.5 + 0.5;
    return currUv - prevUv;
  }

  void main() {
    vec2 velocity = computeScreenVelocity(vUv);
    float rawSpeed = length(velocity);

    // 1. 6-Tap Clamped Directional Velocity Motion Blur (deadzoned so idle sway stays razor-crisp!)
    vec3 centerSample = max(vec3(0.0), texture2D(uCurrentColor, vUv).rgb);
    vec3 blurredCurrent = centerSample;

    float blurActivate = smoothstep(0.0022, 0.0075, rawSpeed) * uMotionBlurScale;
    if (blurActivate > 0.005 && uHasHistory > 0.5) {
      float clampedSpeed = min(rawSpeed, 0.024);
      vec2 blurVec = (velocity / max(1e-6, rawSpeed)) * clampedSpeed * blurActivate;

      vec3 accum = centerSample * 0.24;
      float wSum = 0.24;

      // 6 directional taps centered symmetrically around vUv
      for (int t = 0; t < 6; t++) {
        float frac = (float(t) + 0.5) / 6.0 - 0.5;
        vec2 tapUv = clamp(vUv + blurVec * frac, uTexelSize * 0.5, 1.0 - uTexelSize * 0.5);
        float w = 1.0 - abs(frac) * 0.75;
        accum += max(vec3(0.0), texture2D(uCurrentColor, tapUv).rgb) * w;
        wSum += w;
      }
      blurredCurrent = accum / wSum;
    }

    if (uHasHistory < 0.5) {
      gl_FragColor = vec4(blurredCurrent, 1.0);
      return;
    }

    // 2. TAA 3x3 Neighborhood YCoCg Min/Max + Variance Color Clamping
    vec2 historyUv = vUv - velocity;
    bool inBounds =
      historyUv.x >= 0.0 && historyUv.x <= 1.0 &&
      historyUv.y >= 0.0 && historyUv.y <= 1.0;

    if (!inBounds) {
      gl_FragColor = vec4(blurredCurrent, 1.0);
      return;
    }

    vec3 nMin = vec3(1e9);
    vec3 nMax = vec3(-1e9);
    vec3 m1 = vec3(0.0);
    vec3 m2 = vec3(0.0);

    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        vec2 sUv = vUv + vec2(float(dx), float(dy)) * uTexelSize;
        vec3 sRgb = (dx == 0 && dy == 0)
          ? blurredCurrent
          : max(vec3(0.0), texture2D(uCurrentColor, sUv).rgb);
        vec3 sYcc = rgbToYCoCg(hdrWeightEncode(sRgb));
        nMin = min(nMin, sYcc);
        nMax = max(nMax, sYcc);
        m1 += sYcc;
        m2 += sYcc * sYcc;
      }
    }

    vec3 mean = m1 / 9.0;
    vec3 stddev = sqrt(max(vec3(0.0), m2 / 9.0 - mean * mean));
    vec3 boxMin = max(nMin, mean - stddev * 1.32);
    vec3 boxMax = min(nMax, mean + stddev * 1.32);

    vec3 rawHistory = max(vec3(0.0), texture2D(uHistoryColor, historyUv).rgb);
    vec3 histYcc = rgbToYCoCg(hdrWeightEncode(rawHistory));
    vec3 clampedHistYcc = clamp(histYcc, boxMin, boxMax);
    vec3 currEnc = hdrWeightEncode(blurredCurrent);
    vec3 histEnc = yCoCgToRgb(clampedHistYcc);

    // Higher current-frame responsiveness under rapid motion; silky 89% history convergence when still
    float motionPenalty = smoothstep(0.001, 0.018, rawSpeed);
    float historyWeight = mix(0.89, 0.64, motionPenalty);
    vec3 resolvedHdr = max(vec3(0.0), hdrWeightDecode(mix(currEnc, histEnc, historyWeight)));

    gl_FragColor = vec4(resolvedHdr, 1.0);
  }
`;

// Cinematic Finishing Pass: SSAO, Distant Volumetric Fog, Micro-CA, Per-Arena Grade, Stephen Hill ACES Filmic, sRGB, Vignette & Grain
const CINEMATIC_FINISH_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D uDepthTex;
  uniform vec2 uTexelSize;
  uniform mat4 uInvUnjitteredVP;
  uniform vec3 uCameraPos;
  uniform vec3 uSunDir;
  uniform float uHasDepth;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uExposure;
  uniform float uContrast;
  uniform float uSaturation;
  uniform vec3 uShadowTint;
  uniform vec3 uMidTint;
  uniform vec3 uHighlightTint;
  uniform vec3 uHazeColor;
  uniform float uHazeStart;
  uniform float uHazeDensity;
  uniform float uHazeMax;
  uniform float uFogBaseHeight;
  uniform float uFogHeightFalloff;
  uniform float uChromaticAberration;
  uniform float uGrainAmount;
  uniform float uTime;
  varying vec2 vUv;

  // Academy ACES Filmic Tone Mapping (Stephen Hill RRT + ODT fit)
  vec3 acesInputMat(vec3 c) {
    return vec3(
      0.59719 * c.r + 0.35458 * c.g + 0.04823 * c.b,
      0.07600 * c.r + 0.90834 * c.g + 0.01566 * c.b,
      0.02840 * c.r + 0.13383 * c.g + 0.83777 * c.b
    );
  }

  vec3 acesOutputMat(vec3 c) {
    return vec3(
       1.60475 * c.r - 0.53108 * c.g - 0.07367 * c.b,
      -0.10208 * c.r + 1.10813 * c.g - 0.00605 * c.b,
      -0.00327 * c.r - 0.07276 * c.g + 1.07602 * c.b
    );
  }

  vec3 rrtAndOdtFit(vec3 v) {
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return a / b;
  }

  vec3 acesFilmic(vec3 color) {
    vec3 c = acesInputMat(max(vec3(0.0), color) / 0.6);
    c = rrtAndOdtFit(c);
    return clamp(acesOutputMat(c), 0.0, 1.0);
  }

  vec3 linearToSrgb(vec3 linearCol) {
    vec3 c = clamp(linearCol, 0.0, 1.0);
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  float filmHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float fogNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = filmHash(i);
    float b = filmHash(i + vec2(1.0, 0.0));
    float c = filmHash(i + vec2(0.0, 1.0));
    float d = filmHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float linearizeDepth(float rawDepth) {
    float zNdc = rawDepth * 2.0 - 1.0;
    return (2.0 * uCameraNear * uCameraFar) /
      max(0.0001, uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear));
  }

  void main() {
    // 1. Subtle outer-lens micro-chromatic aberration
    vec2 centered = vUv - 0.5;
    float r2 = dot(centered, centered);
    vec2 caShift = centered * (r2 * 2.2) * uChromaticAberration;

    float rChan = texture2D(tDiffuse, clamp(vUv + caShift, 0.0005, 0.9995)).r;
    vec2 gbSample = texture2D(tDiffuse, vUv).gb;
    float bChan = texture2D(tDiffuse, clamp(vUv - caShift, 0.0005, 0.9995)).b;
    vec3 hdr = max(vec3(0.0), vec3(rChan, gbSample.x, bChan));

    // 2. Depth-Based Screen-Space Ambient Occlusion (SSAO) & Distant Volumetric Fog
    if (uHasDepth > 0.5) {
      float rawDepth = texture2D(uDepthTex, vUv).r;
      if (rawDepth < 0.9994) {
        float linearDepth = linearizeDepth(rawDepth);

        // 8-tap rotated depth AO with smooth rangeCheck (crisp crevices, zero silhouette halos)
        if (linearDepth < 28.0) {
          float radiusPx = clamp(54.0 / max(3.0, linearDepth), 2.0, 9.0);
          float angle0 = filmHash(gl_FragCoord.xy) * 6.2831853;
          float occ = 0.0;
          for (int i = 0; i < 8; i++) {
            float ang = angle0 + float(i) * 0.78539816;
            float rad = radiusPx * (0.52 + 0.48 * float(i & 1));
            vec2 offUv = clamp(vUv + vec2(cos(ang), sin(ang)) * uTexelSize * rad, 0.001, 0.999);
            float sDepth = linearizeDepth(texture2D(uDepthTex, offUv).r);
            float delta = linearDepth - sDepth;
            float rangeCheck = smoothstep(1.35, 0.08, abs(delta));
            occ += step(0.045, delta) * rangeCheck;
          }
          float ao = occ * 0.125;
          float aoFade = 1.0 - smoothstep(16.0, 28.0, linearDepth);
          hdr *= mix(1.0, 1.0 - ao * 0.34, aoFade);
        }

        // Distant Volumetric Fog: starts well past the battle dais so fighters stay crystal clear
        if (linearDepth > uHazeStart && linearDepth < 130.0) {
          vec4 ndc = vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
          vec4 worldPos = uInvUnjitteredVP * ndc;
          worldPos /= max(1e-5, worldPos.w);

          float distPastStart = max(0.0, linearDepth - uHazeStart);
          float heightDensity = exp(-max(0.0, worldPos.y - uFogBaseHeight) * uFogHeightFalloff);
          vec2 driftUv = worldPos.xz * 0.065 + vec2(uTime * 0.018, -uTime * 0.011);
          float mistMod = 0.72 + 0.52 * fogNoise(driftUv);
          float fogFactor = clamp(1.0 - exp(-distPastStart * uHazeDensity * heightDensity * mistMod), 0.0, 1.0) * uHazeMax;

          vec3 viewDir = normalize(worldPos.xyz - uCameraPos);
          float mie = pow(max(0.0, dot(viewDir, normalize(uSunDir))), 5.0);
          vec3 fogCol = mix(uHazeColor, uHazeColor * 1.32 + vec3(0.08, 0.06, 0.03), mie * 0.55);
          hdr = mix(hdr, fogCol, fogFactor);
        }
      }
    }

    // 3. Linear HDR Exposure & Calm Per-Arena Split-Toned Color Grading
    hdr *= uExposure;
    float lum = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
    float shadowMask = 1.0 - smoothstep(0.0, 0.36, lum);
    float highlightMask = smoothstep(0.32, 1.25, lum);
    float midMask = clamp(1.0 - shadowMask * 0.75 - highlightMask * 0.75, 0.0, 1.0);

    vec3 gradeTint =
      uShadowTint * shadowMask +
      uMidTint * midMask +
      uHighlightTint * highlightMask +
      vec3(1.0) * max(0.0, 1.0 - (shadowMask + midMask + highlightMask));
    hdr *= gradeTint;

    // 4. ACES Filmic Tone Mapping
    vec3 ldr = acesFilmic(hdr);

    // 5. Calm Cinematic Contrast & Natural Saturation
    ldr = clamp((ldr - 0.5) * uContrast + 0.5, 0.0, 1.0);
    float ldrLum = dot(ldr, vec3(0.2126, 0.7152, 0.0722));
    ldr = clamp(mix(vec3(ldrLum), ldr, uSaturation), 0.0, 1.0);

    // 6. Linear -> sRGB Gamma Encoding
    vec3 srgb = linearToSrgb(ldr);

    // 7. Gentle Optical Lens Vignette
    float vig = 1.0 - smoothstep(0.2, 0.86, r2) * 0.15;
    srgb *= vig;

    // 8. Very subtle film grain
    float grainSeed = fract(uTime * 0.731);
    float n = filmHash(gl_FragCoord.xy + vec2(grainSeed * 417.0, grainSeed * 913.0)) - 0.5;
    float grainMask = 1.0 - smoothstep(0.75, 1.0, ldrLum) * 0.6;
    srgb = clamp(srgb + vec3(n * uGrainAmount * grainMask), 0.0, 1.0);

    gl_FragColor = vec4(srgb, 1.0);
  }
`;

function getGradeProfile(theme: ArenaTheme): ArenaGradeProfile {
  switch (theme) {
    case 'bronze_ruins':
      return {
        exposure: 0.84,
        contrast: 1.05,
        saturation: 1.06,
        shadowTint: [0.97, 0.96, 1.04],
        midTint: [1.02, 1.0, 0.97],
        highlightTint: [1.03, 1.0, 0.96],
        hazeColor: [0.68, 0.5, 0.28],
        hazeStart: 18.5,
        hazeDensity: 0.024,
        hazeMax: 0.26,
      };

    case 'agrarian_turnpike':
      return {
        exposure: 0.86,
        contrast: 1.05,
        saturation: 1.05,
        shadowTint: [0.98, 0.95, 1.05],
        midTint: [1.03, 0.99, 0.95],
        highlightTint: [1.04, 0.98, 0.93],
        hazeColor: [0.62, 0.36, 0.2],
        hazeStart: 18.0,
        hazeDensity: 0.028,
        hazeMax: 0.28,
      };

    case 'neon_tribunal':
      return {
        exposure: 0.8,
        contrast: 1.05,
        saturation: 1.06,
        shadowTint: [0.97, 0.97, 1.03],
        midTint: [1.02, 1.0, 0.97],
        highlightTint: [1.03, 1.01, 0.97],
        hazeColor: [0.7, 0.54, 0.32],
        hazeStart: 19.5,
        hazeDensity: 0.022,
        hazeMax: 0.24,
      };

    case 'bio_spire':
      return {
        exposure: 0.88,
        contrast: 1.06,
        saturation: 1.06,
        shadowTint: [0.93, 1.01, 1.04],
        midTint: [0.97, 1.02, 1.01],
        highlightTint: [0.99, 1.04, 1.03],
        hazeColor: [0.06, 0.22, 0.24],
        hazeStart: 18.0,
        hazeDensity: 0.03,
        hazeMax: 0.3,
      };

    case 'chelminski_summit':
      return {
        exposure: 0.78,
        contrast: 1.06,
        saturation: 1.08,
        shadowTint: [0.97, 0.95, 1.06],
        midTint: [1.02, 1.0, 0.99],
        highlightTint: [1.04, 1.01, 0.96],
        hazeColor: [0.64, 0.48, 0.34],
        hazeStart: 19.0,
        hazeDensity: 0.024,
        hazeMax: 0.26,
      };

    default:
      return assertNever(theme);
  }
}

// Lightweight pass that blits the clean pre-bloom linear HDR TAA output into the write history buffer
class HistoryBlitPass extends Pass {
  private readonly copyMat: THREE.ShaderMaterial;
  private readonly uSource: THREE.IUniform<THREE.Texture | null> = { value: null };
  private readonly quadScene: THREE.Scene;
  private readonly quadCam: THREE.OrthographicCamera;
  private readonly quadMesh: THREE.Mesh;
  private targetGetter: () => THREE.WebGLRenderTarget;
  private onAfterBlit: () => void;

  public constructor(
    targetGetter: () => THREE.WebGLRenderTarget,
    onAfterBlit: () => void,
  ) {
    super();
    this.needsSwap = false;
    this.targetGetter = targetGetter;
    this.onAfterBlit = onAfterBlit;

    this.copyMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D uSource;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(uSource, vUv);
        }
      `,
      uniforms: {
        uSource: this.uSource,
      },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene = new THREE.Scene();
    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.copyMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.uSource.value = readBuffer.texture;
    const historyWrite = this.targetGetter();
    renderer.setRenderTarget(historyWrite);
    renderer.render(this.quadScene, this.quadCam);
    this.onAfterBlit();
  }

  public override dispose(): void {
    this.quadMesh.geometry.dispose();
    this.copyMat.dispose();
  }
}

export class AaaPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly rtType: THREE.TextureDataType;
  private readonly sceneTarget: THREE.WebGLRenderTarget;
  private readonly depthTexture: THREE.DepthTexture | null;
  private historyRead: THREE.WebGLRenderTarget;
  private historyWrite: THREE.WebGLRenderTarget;

  private readonly composer: EffectComposer;
  private readonly taaPass: ShaderPass;
  private readonly historyBlitPass: HistoryBlitPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly finishPass: ShaderPass;

  // Strongly-typed shader uniforms (zero `any` or unsafe dictionary indexing)
  private readonly uCurrentColor: THREE.IUniform<THREE.Texture | null>;
  private readonly uHistoryColor: THREE.IUniform<THREE.Texture | null>;
  private readonly uTaaDepthTex: THREE.IUniform<THREE.Texture | null>;
  private readonly uTexelSize: THREE.IUniform<THREE.Vector2>;
  private readonly uInvCurrJitteredVP: THREE.IUniform<THREE.Matrix4>;
  private readonly uCurrUnjitteredVP: THREE.IUniform<THREE.Matrix4>;
  private readonly uPrevUnjitteredVP: THREE.IUniform<THREE.Matrix4>;
  private readonly uHasHistory: THREE.IUniform<number>;
  private readonly uTaaHasDepth: THREE.IUniform<number>;
  private readonly uMotionBlurScale: THREE.IUniform<number>;

  private readonly uFinishDepthTex: THREE.IUniform<THREE.Texture | null>;
  private readonly uFinishHasDepth: THREE.IUniform<number>;
  private readonly uFinishInvVP: THREE.IUniform<THREE.Matrix4>;
  private readonly uFinishCameraPos: THREE.IUniform<THREE.Vector3>;
  private readonly uFinishSunDir: THREE.IUniform<THREE.Vector3>;
  private readonly uFogBaseHeight: THREE.IUniform<number>;
  private readonly uFogHeightFalloff: THREE.IUniform<number>;
  private readonly uCameraNear: THREE.IUniform<number>;
  private readonly uCameraFar: THREE.IUniform<number>;
  private readonly uExposure: THREE.IUniform<number>;
  private readonly uContrast: THREE.IUniform<number>;
  private readonly uSaturation: THREE.IUniform<number>;
  private readonly uShadowTint: THREE.IUniform<THREE.Vector3>;
  private readonly uMidTint: THREE.IUniform<THREE.Vector3>;
  private readonly uHighlightTint: THREE.IUniform<THREE.Vector3>;
  private readonly uHazeColor: THREE.IUniform<THREE.Vector3>;
  private readonly uHazeStart: THREE.IUniform<number>;
  private readonly uHazeDensity: THREE.IUniform<number>;
  private readonly uHazeMax: THREE.IUniform<number>;
  private readonly uChromaticAberration: THREE.IUniform<number>;
  private readonly uGrainAmount: THREE.IUniform<number>;
  private readonly uFinishTime: THREE.IUniform<number>;

  private readonly savedUnjitteredProj = new THREE.Matrix4();
  private readonly savedUnjitteredProjInv = new THREE.Matrix4();
  private readonly currUnjitteredVP = new THREE.Matrix4();
  private readonly currJitteredVP = new THREE.Matrix4();
  private readonly prevUnjitteredVP = new THREE.Matrix4();

  private pixelWidth = 1;
  private pixelHeight = 1;
  private frameIndex = 0;
  private historyValid = false;
  private elapsedTime = 0;

  public constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;

    const isWebGL2 = renderer.capabilities.isWebGL2;
    const canHalfFloat =
      isWebGL2 ||
      (renderer.extensions.has('OES_texture_half_float') &&
        renderer.extensions.has('OES_texture_half_float_linear'));
    this.rtType = canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    const canDepthTex = isWebGL2 || renderer.extensions.has('WEBGL_depth_texture');
    this.depthTexture = canDepthTex
      ? new THREE.DepthTexture(2, 2, isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType)
      : null;
    if (this.depthTexture !== null) {
      this.depthTexture.minFilter = THREE.NearestFilter;
      this.depthTexture.magFilter = THREE.NearestFilter;
    }

    this.sceneTarget = new THREE.WebGLRenderTarget(2, 2, {
      type: this.rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.sceneTarget.texture.generateMipmaps = false;
    if (this.depthTexture !== null) {
      this.sceneTarget.depthTexture = this.depthTexture;
    }

    this.historyRead = this.createColorTarget(2, 2);
    this.historyWrite = this.createColorTarget(2, 2);

    const composerTarget = this.createColorTarget(2, 2);
    this.composer = new EffectComposer(renderer, composerTarget);

    // 1. TAA + Depth-Reprojected Velocity Motion Blur ShaderPass
    this.uCurrentColor = { value: this.sceneTarget.texture };
    this.uHistoryColor = { value: this.historyRead.texture };
    this.uTaaDepthTex = { value: this.depthTexture };
    this.uTexelSize = { value: new THREE.Vector2(0.5, 0.5) };
    this.uInvCurrJitteredVP = { value: new THREE.Matrix4() };
    this.uCurrUnjitteredVP = { value: new THREE.Matrix4() };
    this.uPrevUnjitteredVP = { value: new THREE.Matrix4() };
    this.uHasHistory = { value: 0 };
    this.uTaaHasDepth = { value: this.depthTexture !== null ? 1 : 0 };
    this.uMotionBlurScale = { value: 1 };

    const taaMaterial = new THREE.ShaderMaterial({
      name: 'AaaTaaVelocityShader',
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: TAA_VELOCITY_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uCurrentColor: this.uCurrentColor,
        uHistoryColor: this.uHistoryColor,
        uDepthTex: this.uTaaDepthTex,
        uTexelSize: this.uTexelSize,
        uInvCurrJitteredVP: this.uInvCurrJitteredVP,
        uCurrUnjitteredVP: this.uCurrUnjitteredVP,
        uPrevUnjitteredVP: this.uPrevUnjitteredVP,
        uHasHistory: this.uHasHistory,
        uHasDepth: this.uTaaHasDepth,
        uMotionBlurScale: this.uMotionBlurScale,
      },
      depthTest: false,
      depthWrite: false,
    });
    this.taaPass = new ShaderPass(taaMaterial);
    this.composer.addPass(this.taaPass);

    // 2. Ping-pong TAA linear HDR history capture (pre-bloom so bloom never accumulates across frames!)
    this.historyBlitPass = new HistoryBlitPass(
      () => this.historyWrite,
      () => {
        const prevRead = this.historyRead;
        this.historyRead = this.historyWrite;
        this.historyWrite = prevRead;
      },
    );
    this.composer.addPass(this.historyBlitPass);

    // 3. Restrained Physically Based HDR Bloom (2.55 threshold so floors/bricks/faces have ZERO bloom haze!)
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.075, 0.22, 2.55);
    this.composer.addPass(this.bloomPass);

    // 4. Cinematic ACES Filmic, SSAO & Distant Volumetric Fog Finishing Pass
    this.uFinishDepthTex = { value: this.depthTexture };
    this.uFinishHasDepth = { value: this.depthTexture !== null ? 1 : 0 };
    this.uFinishInvVP = { value: new THREE.Matrix4() };
    this.uFinishCameraPos = { value: new THREE.Vector3() };
    this.uFinishSunDir = { value: new THREE.Vector3(-0.4, 0.72, 0.56).normalize() };
    this.uFogBaseHeight = { value: -0.2 };
    this.uFogHeightFalloff = { value: 0.14 };
    this.uCameraNear = { value: 0.1 };
    this.uCameraFar = { value: 260 };
    this.uExposure = { value: 0.84 };
    this.uContrast = { value: 1.05 };
    this.uSaturation = { value: 1.06 };
    this.uShadowTint = { value: new THREE.Vector3(1, 1, 1) };
    this.uMidTint = { value: new THREE.Vector3(1, 1, 1) };
    this.uHighlightTint = { value: new THREE.Vector3(1, 1, 1) };
    this.uHazeColor = { value: new THREE.Vector3(0.68, 0.5, 0.28) };
    this.uHazeStart = { value: 18.5 };
    this.uHazeDensity = { value: 0.024 };
    this.uHazeMax = { value: 0.26 };
    this.uChromaticAberration = { value: 0.00028 };
    this.uGrainAmount = { value: 0.006 };
    this.uFinishTime = { value: 0 };

    const finishMaterial = new THREE.ShaderMaterial({
      name: 'AaaCinematicFinishShader',
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: CINEMATIC_FINISH_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uDepthTex: this.uFinishDepthTex,
        uTexelSize: this.uTexelSize,
        uInvUnjitteredVP: this.uFinishInvVP,
        uCameraPos: this.uFinishCameraPos,
        uSunDir: this.uFinishSunDir,
        uHasDepth: this.uFinishHasDepth,
        uCameraNear: this.uCameraNear,
        uCameraFar: this.uCameraFar,
        uExposure: this.uExposure,
        uContrast: this.uContrast,
        uSaturation: this.uSaturation,
        uShadowTint: this.uShadowTint,
        uMidTint: this.uMidTint,
        uHighlightTint: this.uHighlightTint,
        uHazeColor: this.uHazeColor,
        uHazeStart: this.uHazeStart,
        uHazeDensity: this.uHazeDensity,
        uHazeMax: this.uHazeMax,
        uFogBaseHeight: this.uFogBaseHeight,
        uFogHeightFalloff: this.uFogHeightFalloff,
        uChromaticAberration: this.uChromaticAberration,
        uGrainAmount: this.uGrainAmount,
        uTime: this.uFinishTime,
      },
      depthTest: false,
      depthWrite: false,
    });
    this.finishPass = new ShaderPass(finishMaterial);
    this.composer.addPass(this.finishPass);

    this.setArenaGrade('bronze_ruins');
  }

  public setArenaGrade(theme: ArenaTheme): void {
    const g = getGradeProfile(theme);
    this.uExposure.value = g.exposure;
    this.uContrast.value = g.contrast;
    this.uSaturation.value = g.saturation;
    this.uShadowTint.value.set(g.shadowTint[0], g.shadowTint[1], g.shadowTint[2]);
    this.uMidTint.value.set(g.midTint[0], g.midTint[1], g.midTint[2]);
    this.uHighlightTint.value.set(g.highlightTint[0], g.highlightTint[1], g.highlightTint[2]);
    this.uHazeColor.value.set(g.hazeColor[0], g.hazeColor[1], g.hazeColor[2]);
    this.uHazeStart.value = g.hazeStart;
    this.uHazeDensity.value = g.hazeDensity;
    this.uHazeMax.value = g.hazeMax;
  }

  public setSize(w: number, h: number, dpr: number): void {
    const safeW = Math.max(1, Math.round(w));
    const safeH = Math.max(1, Math.round(h));
    const pw = Math.max(2, Math.round(safeW * dpr));
    const ph = Math.max(2, Math.round(safeH * dpr));

    if (pw === this.pixelWidth && ph === this.pixelHeight) {
      return;
    }
    this.pixelWidth = pw;
    this.pixelHeight = ph;

    this.sceneTarget.setSize(pw, ph);
    this.historyRead.setSize(pw, ph);
    this.historyWrite.setSize(pw, ph);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(safeW, safeH);
    this.bloomPass.setSize(pw, ph);
    this.uTexelSize.value.set(1 / pw, 1 / ph);
    this.resetHistory();
  }

  public resetHistory(): void {
    this.historyValid = false;
    this.frameIndex = 0;
  }

  public render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): void {
    this.elapsedTime += dt;
    this.uFinishTime.value = this.elapsedTime;
    this.uCameraNear.value = camera.near;
    this.uCameraFar.value = camera.far;

    // 1. Capture exact unjittered View-Projection matrices
    camera.updateMatrixWorld();
    this.savedUnjitteredProj.copy(camera.projectionMatrix);
    this.savedUnjitteredProjInv.copy(camera.projectionMatrixInverse);
    this.currUnjitteredVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    if (!this.historyValid) {
      this.prevUnjitteredVP.copy(this.currUnjitteredVP);
    }

    // 2. Apply Halton (2,3) sub-pixel camera jitter ONLY during scene render
    const jitterPair = HALTON_JITTER[this.frameIndex % HALTON_COUNT] ?? [0, 0];
    const jitterScale = 0.88;
    const jitterNdcX = (jitterPair[0] * 2 * jitterScale) / Math.max(2, this.pixelWidth);
    const jitterNdcY = (jitterPair[1] * 2 * jitterScale) / Math.max(2, this.pixelHeight);

    camera.projectionMatrix.elements[8] = this.savedUnjitteredProj.elements[8] + jitterNdcX;
    camera.projectionMatrix.elements[9] = this.savedUnjitteredProj.elements[9] + jitterNdcY;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    this.currJitteredVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    // 3. Render linear HDR scene + hardware depth into dedicated sceneTarget
    this.renderer.setRenderTarget(this.sceneTarget);
    this.renderer.clear(true, true, false);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);

    // 4. Immediately restore unjittered camera projection so getUnitScreenAnchor UI never wobbles!
    camera.projectionMatrix.copy(this.savedUnjitteredProj);
    camera.projectionMatrixInverse.copy(this.savedUnjitteredProjInv);

    // 5. Bind TAA + Motion Blur uniforms & run EffectComposer post-processing stack
    this.uCurrentColor.value = this.sceneTarget.texture;
    this.uHistoryColor.value = this.historyRead.texture;
    this.uInvCurrJitteredVP.value.copy(this.currJitteredVP).invert();
    this.uCurrUnjitteredVP.value.copy(this.currUnjitteredVP);
    this.uPrevUnjitteredVP.value.copy(this.prevUnjitteredVP);
    this.uFinishInvVP.value.copy(this.currUnjitteredVP).invert();
    this.uFinishCameraPos.value.copy(camera.position);
    this.uHasHistory.value = this.historyValid ? 1 : 0;

    // Normalize motion blur scale slightly toward 60Hz reference frame time
    const frameScale = dt > 0.0005 ? Math.min(1.6, Math.max(0.5, 0.01667 / dt)) : 1.0;
    this.uMotionBlurScale.value = frameScale;

    this.composer.render(dt);

    // 6. Advance temporal frame state
    this.prevUnjitteredVP.copy(this.currUnjitteredVP);
    this.historyValid = true;
    this.frameIndex = (this.frameIndex + 1) % HALTON_COUNT;
  }

  public dispose(): void {
    this.taaPass.dispose();
    this.historyBlitPass.dispose();
    this.bloomPass.dispose();
    this.finishPass.dispose();
    this.composer.dispose();
    this.sceneTarget.dispose();
    if (this.depthTexture !== null) {
      this.depthTexture.dispose();
    }
    this.historyRead.dispose();
    this.historyWrite.dispose();
  }

  private createColorTarget(w: number, h: number): THREE.WebGLRenderTarget {
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: this.rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    rt.texture.generateMipmaps = false;
    return rt;
  }
}
