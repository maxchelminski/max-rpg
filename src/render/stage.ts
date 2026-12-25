import * as THREE from 'three';
import {
  type ActiveStatus,
  type ArenaTheme,
  type BattleEvent,
  type BattleState,
  type Combatant,
  type ElementType,
  type EnemyId,
  type MeshSpec,
  type MoveDef,
  type UnitId,
  assertNever,
} from '../types/game';
import {
  type PbrKind,
  addContactShadow,
  buildArenaHdri,
  enhanceMaterialSssFresnel,
  getPbrMaterialTextures,
} from './materials';
import { type ModelRig, createModelRig } from './models';
import { AaaPipeline } from './pipeline';
import { type SpriteRig, createSpriteRig } from './sprites';
import { VfxSystem } from './vfx';
import { type ReflectingWaterHandle, createReflectingWaterPool } from './water';

type UnitRig = ModelRig | SpriteRig;
type CameraMode = 'title' | 'map' | 'overview' | 'victory' | 'gallery' | 'model_closeup';

interface AnimatedBrazier {
  readonly light: THREE.PointLight;
  readonly baseIntensity: number;
  readonly flameUniformTime: THREE.IUniform<number>;
  readonly phase: number;
}

interface RotatingProp {
  readonly object: THREE.Object3D;
  readonly speedX: number;
  readonly speedY: number;
  readonly speedZ: number;
}

interface CloudBand {
  readonly group: THREE.Group;
  readonly speedY: number;
  readonly bobAmp: number;
  readonly baseY: number;
  readonly phase: number;
}

interface RisingBubble {
  readonly mesh: THREE.Mesh;
  readonly baseY: number;
  readonly spanY: number;
  readonly speed: number;
  readonly phase: number;
}

interface AmbientParticleField {
  readonly geometry: THREE.BufferGeometry;
  readonly count: number;
  readonly seeds: Float32Array;
  readonly mode: 'embers' | 'dusk_motes' | 'ginkgo_leaves' | 'rain_spores' | 'summit_embers';
}

interface BuiltArena {
  readonly theme: ArenaTheme;
  readonly group: THREE.Group;
  readonly envMap: THREE.Texture;
  readonly skyUniformTime: THREE.IUniform<number>;
  readonly godRayUniformTime: THREE.IUniform<number>;
  readonly braziers: readonly AnimatedBrazier[];
  readonly floatingProps: readonly THREE.Object3D[];
  readonly rotatingProps: readonly RotatingProp[];
  readonly cloudBands: readonly CloudBand[];
  readonly risingBubbles: readonly RisingBubble[];
  readonly ambientParticles: AmbientParticleField;
  readonly waters: readonly ReflectingWaterHandle[];
  readonly geometries: readonly THREE.BufferGeometry[];
  readonly materials: readonly THREE.Material[];
  readonly textures: readonly THREE.Texture[];
}

interface ArenaPalette {
  readonly skyTop: number;
  readonly skyMid: number;
  readonly skyHorizon: number;
  readonly cloudColor: number;
  readonly cloudAmount: number;
  readonly fogColor: number;
  readonly fogDensity: number;
  readonly hemiSky: number;
  readonly hemiGround: number;
  readonly sunColor: number;
  readonly sunIntensity: number;
  readonly flameCore: number;
  readonly flameOuter: number;
}

const MAX_DPR = 1.5;

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Multi-stop sky dome with drifting cumulus / sea-of-clouds horizon band (inspired by inspiration1-5.png!)
const SKY_FRAG = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uCloudColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uCloudAmount;
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 4; i++) {
      v += amp * noise(p);
      p *= 2.04;
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    float h = clamp(vWorldDir.y, -0.25, 1.0);
    vec3 sky = mix(uHorizonColor, uMidColor, smoothstep(-0.04, 0.28, h));
    sky = mix(sky, uTopColor, smoothstep(0.24, 0.85, h));

    if (uCloudAmount > 0.01 && h > -0.08) {
      vec2 uv = vWorldDir.xz / max(0.13, h + 0.24);
      float c1 = fbm(uv * 1.45 + vec2(uTime * 0.022, uTime * 0.011));
      float c2 = fbm(uv * 2.9 - vec2(uTime * 0.016, 0.0));
      float puff = smoothstep(0.4, 0.78, c1 * 0.7 + c2 * 0.35);
      float horizonSea = smoothstep(0.24, 0.0, abs(h - 0.05)) * 0.52;
      float cloudMask = clamp((puff + horizonSea) * uCloudAmount * smoothstep(-0.06, 0.07, h), 0.0, 0.94);
      sky = mix(sky, uCloudColor, cloudMask);
    }

    // HDR Mie solar corona & crisp blazing sun disc aligned with arena directional lighting
    vec3 dir = normalize(vWorldDir);
    float cosSun = max(0.0, dot(dir, normalize(uSunDir)));
    float mieGlow = pow(cosSun, 14.0) * 0.55 + pow(cosSun, 64.0) * 1.15;
    float sunDisc = smoothstep(0.9965, 0.9992, cosSun) * 3.2;
    sky += uSunColor * (mieGlow + sunDisc);

    gl_FragColor = vec4(sky, 1.0);
  }
`;

const GOD_RAY_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Soft additive volumetric crepuscular sun god-ray shafts with zero hard quad borders
const GOD_RAY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uRayColor;
  uniform float uIntensity;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    float across = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
    float edgeSoft = pow(max(0.0, across), 2.35);

    // Fade smoothly near ground (vUv.y -> 0) and high sky origin (vUv.y -> 1)
    float verticalFade = smoothstep(0.02, 0.34, vUv.y) * pow(1.0 - smoothstep(0.24, 0.98, vUv.y), 1.35);

    // Animated multi-band atmospheric dust shafts
    float streakA = 0.5 + 0.5 * sin(vUv.x * 13.0 + uTime * 0.32 + vUv.y * 2.4);
    float streakB = 0.5 + 0.5 * cos(vUv.x * 23.0 - uTime * 0.24 - vUv.y * 1.8);
    float shafts = mix(0.52, 1.28, streakA * 0.62 + streakB * 0.38);

    // Fade out cleanly if camera orbits nearly edge-on to shaft ribbon
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float facing = smoothstep(0.08, 0.42, abs(dot(normalize(vWorldNormal), viewDir)));

    float alpha = edgeSoft * verticalFade * shafts * facing * uIntensity;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(uRayColor * (0.95 + vUv.y * 0.45), alpha);
  }
`;

const FLAME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCoreColor;
  uniform vec3 uOuterColor;
  varying vec2 vUv;

  void main() {
    float x = (vUv.x - 0.5) * 2.0;
    float y = vUv.y;
    float sway = sin(y * 7.0 - uTime * 11.0) * 0.18 * y + sin(y * 15.0 - uTime * 17.0) * 0.08;
    float width = (1.0 - y * 0.82) * 0.78;
    float dist = abs(x + sway) / max(0.08, width);
    float mask = (1.0 - smoothstep(0.35, 1.0, dist)) * smoothstep(0.0, 0.14, y) * (1.0 - smoothstep(0.68, 1.0, y));
    if (mask < 0.02) discard;
    vec3 col = mix(uOuterColor, uCoreColor, (1.0 - dist * 0.75) * (1.0 - y * 0.45)) * 1.42;
    gl_FragColor = vec4(col, mask * 0.92);
  }
`;

function getPalette(theme: ArenaTheme): ArenaPalette {
  switch (theme) {
    case 'bronze_ruins':
      return {
        skyTop: 0x1e5fd4,
        skyMid: 0x5699ee,
        skyHorizon: 0xf5dfb6,
        cloudColor: 0xf5f7fa,
        cloudAmount: 0.78,
        fogColor: 0xdcb97e,
        fogDensity: 0.0075,
        hemiSky: 0x93c5fd,
        hemiGround: 0xc9923a,
        sunColor: 0xfff0cc,
        sunIntensity: 1.42,
        flameCore: 0xfff3b0,
        flameOuter: 0xff5e00,
      };
    case 'agrarian_turnpike':
      return {
        skyTop: 0x241942,
        skyMid: 0xb65432,
        skyHorizon: 0xf0b56e,
        cloudColor: 0xf4dbb4,
        cloudAmount: 0.65,
        fogColor: 0xca844a,
        fogDensity: 0.0095,
        hemiSky: 0xfdba74,
        hemiGround: 0x7a5429,
        sunColor: 0xffbe76,
        sunIntensity: 1.38,
        flameCore: 0xffe89e,
        flameOuter: 0xf97316,
      };
    case 'neon_tribunal':
      return {
        skyTop: 0x2a69ac,
        skyMid: 0x6ca9e8,
        skyHorizon: 0xf5daa2,
        cloudColor: 0xf8f3e8,
        cloudAmount: 0.7,
        fogColor: 0xdec089,
        fogDensity: 0.0068,
        hemiSky: 0xf6ebd4,
        hemiGround: 0xa47b49,
        sunColor: 0xffe4ad,
        sunIntensity: 1.4,
        flameCore: 0xfff3b0,
        flameOuter: 0xf59e0b,
      };
    case 'bio_spire':
      return {
        skyTop: 0x06141a,
        skyMid: 0x0f353e,
        skyHorizon: 0x24625e,
        cloudColor: 0x5eead4,
        cloudAmount: 0.42,
        fogColor: 0x0e2a30,
        fogDensity: 0.011,
        hemiSky: 0x5eead4,
        hemiGround: 0x0f292e,
        sunColor: 0xc2f5eb,
        sunIntensity: 1.28,
        flameCore: 0xd1fae5,
        flameOuter: 0x10b981,
      };
    case 'chelminski_summit':
      return {
        skyTop: 0x1b1954,
        skyMid: 0x543884,
        skyHorizon: 0xf4d88c,
        cloudColor: 0xf8f1dc,
        cloudAmount: 0.9,
        fogColor: 0xc79c68,
        fogDensity: 0.0072,
        hemiSky: 0xe2d4f5,
        hemiGround: 0xa6773a,
        sunColor: 0xffe7be,
        sunIntensity: 1.48,
        flameCore: 0xfef08a,
        flameOuter: 0x9333ea,
      };
    default:
      return assertNever(theme);
  }
}

function createAmbientSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.65)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGinkgoLeafTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 64, 64);
    const grad = ctx.createLinearGradient(12, 8, 52, 54);
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.55, '#facc15');
    grad.addColorStop(1, '#d97706');
    ctx.fillStyle = grad;

    // Fan-shaped notched golden ginkgo biloba leaf + petiole stem
    ctx.beginPath();
    ctx.moveTo(32, 46);
    ctx.quadraticCurveTo(10, 38, 10, 20);
    ctx.quadraticCurveTo(20, 10, 29, 18);
    ctx.lineTo(32, 25);
    ctx.lineTo(35, 18);
    ctx.quadraticCurveTo(44, 10, 54, 20);
    ctx.quadraticCurveTo(54, 38, 32, 46);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(32, 45);
    ctx.lineTo(35, 58);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTodaiBrickTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#68271d';
    ctx.fillRect(0, 0, 256, 256);
    const rows = 12;
    const cols = 6;
    const rh = 256 / rows;
    const cw = 256 / cols;
    for (let r = 0; r < rows; r += 1) {
      const shift = r % 2 === 0 ? 0 : cw * 0.5;
      for (let c = -1; c <= cols; c += 1) {
        const shade = ((r * 19 + c * 31) & 15) - 7;
        const red = Math.min(188, Math.max(128, 158 + shade * 3));
        const green = Math.min(82, Math.max(48, 63 + shade * 2));
        const blue = Math.min(68, Math.max(38, 50 + shade));
        ctx.fillStyle = `rgb(${String(red)},${String(green)},${String(blue)})`;
        ctx.fillRect(c * cw + shift + 2, r * rh + 2, cw - 4, rh - 4);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createYasudaClockTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 256, 256);
    const dial = ctx.createRadialGradient(128, 128, 10, 128, 128, 118);
    dial.addColorStop(0, '#fffbeb');
    dial.addColorStop(0.82, '#fef3c7');
    dial.addColorStop(1, '#d97706');
    ctx.fillStyle = dial;
    ctx.beginPath();
    ctx.arc(128, 128, 118, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(128, 128, 110, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(128, 128, 92, 0, Math.PI * 2);
    ctx.stroke();

    // 12 hour markers
    for (let h = 0; h < 12; h += 1) {
      const a = (h / 12) * Math.PI * 2 - Math.PI * 0.5;
      ctx.lineWidth = h % 3 === 0 ? 6 : 3.5;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a) * 76, 128 + Math.sin(a) * 76);
      ctx.lineTo(128 + Math.cos(a) * 98, 128 + Math.sin(a) * 98);
      ctx.stroke();
    }

    // Late-afternoon hands (~4:12)
    ctx.strokeStyle = '#292524';
    ctx.lineCap = 'round';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + Math.cos(0.72) * 56, 128 + Math.sin(0.72) * 56);
    ctx.stroke();

    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + Math.cos(-0.88) * 82, 128 + Math.sin(-0.88) * 82);
    ctx.stroke();

    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.arc(128, 128, 9, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Non-repeating centered emblem/surface texture for the elevated central battle dais!
function createDaisTexture(theme: ArenaTheme): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx !== null) {
    switch (theme) {
      case 'bronze_ruins': {
        const grad = ctx.createRadialGradient(256, 256, 24, 256, 256, 256);
        grad.addColorStop(0, '#e5b35a');
        grad.addColorStop(0.75, '#cfa85b');
        grad.addColorStop(1, '#a97732');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 512);

        // Carved radial sandstone amphitheater slab joints & bronze sun-compass rings
        ctx.strokeStyle = 'rgba(92, 56, 18, 0.42)';
        ctx.lineWidth = 3;
        for (const rad of [74, 148, 212, 244]) {
          ctx.beginPath();
          ctx.arc(256, 256, rad, 0, Math.PI * 2);
          ctx.stroke();
        }
        for (let s = 0; s < 16; s += 1) {
          const a = (s / 16) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(256 + Math.cos(a) * 74, 256 + Math.sin(a) * 74);
          ctx.lineTo(256 + Math.cos(a) * 246, 256 + Math.sin(a) * 246);
          ctx.stroke();
        }
        // Weathered sandstone cracks
        ctx.strokeStyle = 'rgba(72, 42, 12, 0.35)';
        ctx.lineWidth = 2;
        for (let c = 0; c < 26; c += 1) {
          let cx = (c * 83) % 512;
          let cy = (c * 149) % 512;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          for (let k = 0; k < 4; k += 1) {
            cx += ((c * 19 + k * 31) % 48) - 24;
            cy += ((c * 29 + k * 17) % 48) - 24;
            ctx.lineTo(cx, cy);
          }
          ctx.stroke();
        }
        break;
      }

      case 'agrarian_turnpike': {
        // Concrete & weathered highway asphalt overpass deck with faded yellow highway markings
        ctx.fillStyle = '#3f4248';
        ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 600; i += 1) {
          const x = (i * 79) % 512;
          const y = (i * 131) % 512;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(20,20,24,0.12)';
          ctx.fillRect(x, y, 6, 6);
        }
        // Concrete bridge expansion joints
        ctx.strokeStyle = 'rgba(18, 20, 24, 0.65)';
        ctx.lineWidth = 4;
        for (let x = 64; x < 512; x += 128) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, 512);
          ctx.stroke();
        }
        // White highway shoulder lines + double dashed yellow turnpike centerline
        ctx.fillStyle = 'rgba(241, 245, 249, 0.55)';
        ctx.fillRect(0, 74, 512, 8);
        ctx.fillRect(0, 430, 512, 8);

        ctx.fillStyle = '#eab308';
        for (let x = 16; x < 512; x += 64) {
          ctx.fillRect(x, 247, 38, 6);
          ctx.fillRect(x, 259, 38, 6);
        }
        break;
      }

      case 'neon_tribunal': {
        // Sunlit University of Tokyo (Todai) Hongo Campus brick-and-granite courtyard dais with inlaid stone medallion ring!
        const grad = ctx.createRadialGradient(256, 256, 16, 256, 256, 256);
        grad.addColorStop(0, '#e3dcd0');
        grad.addColorStop(0.42, '#cfc6b8');
        grad.addColorStop(0.44, '#a64b38');
        grad.addColorStop(0.82, '#8f3b2b');
        grad.addColorStop(0.84, '#c7bfb2');
        grad.addColorStop(1, '#afa698');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 512);

        // Radial brick-and-granite courtyard paving courses & expansion joints
        ctx.strokeStyle = 'rgba(72, 38, 28, 0.34)';
        ctx.lineWidth = 2;
        for (let r = 116; r <= 210; r += 16) {
          ctx.beginPath();
          ctx.arc(256, 256, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        for (let s = 0; s < 32; s += 1) {
          const a = (s / 32) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(256 + Math.cos(a) * 112, 256 + Math.sin(a) * 112);
          ctx.lineTo(256 + Math.cos(a) * 214, 256 + Math.sin(a) * 214);
          ctx.stroke();
        }

        // Carved Mikage granite outer & inner medallion rings
        ctx.strokeStyle = '#ebe5da';
        ctx.lineWidth = 8;
        for (const rad of [214, 110]) {
          ctx.beginPath();
          ctx.arc(256, 256, rad, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.strokeStyle = '#b4823c';
        ctx.lineWidth = 4;
        for (const rad of [222, 102, 74]) {
          ctx.beginPath();
          ctx.arc(256, 256, rad, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Inlaid Todai twin ginkgo-leaf stone & bronze medallion crest at center!
        for (const flip of [-1, 1]) {
          ctx.save();
          ctx.translate(256, 256);
          ctx.rotate(flip > 0 ? -0.35 : Math.PI - 0.35);
          ctx.fillStyle = flip > 0 ? '#d9a441' : '#b88635';
          ctx.beginPath();
          ctx.moveTo(0, 8);
          ctx.quadraticCurveTo(-48, -12, -44, -48);
          ctx.quadraticCurveTo(-18, -62, -4, -42);
          ctx.lineTo(0, -32);
          ctx.lineTo(4, -42);
          ctx.quadraticCurveTo(18, -62, 44, -48);
          ctx.quadraticCurveTo(48, -12, 0, 8);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        // Scattered golden autumn ginkgo leaves across the courtyard paving
        for (let i = 0; i < 34; i += 1) {
          const ang = i * 2.399;
          const rad = 45 + ((i * 37) % 192);
          ctx.fillStyle = i % 2 === 0 ? 'rgba(250, 204, 21, 0.72)' : 'rgba(234, 179, 8, 0.65)';
          ctx.beginPath();
          ctx.arc(256 + Math.cos(ang) * rad, 256 + Math.sin(ang) * rad, 4.5, 0, Math.PI * 1.35);
          ctx.fill();
        }
        break;
      }

      case 'bio_spire': {
        // Rain-slicked slate/steel lab rooftop deck with emerald conduits & hazard trim
        ctx.fillStyle = '#111d24';
        ctx.fillRect(0, 0, 512, 512);

        // Metallic decking plates
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = 2;
        for (let g = 0; g <= 512; g += 64) {
          ctx.beginPath();
          ctx.moveTo(g, 0);
          ctx.lineTo(g, 512);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, g);
          ctx.lineTo(512, g);
          ctx.stroke();
        }

        // Glowing cyan/emerald bio-circuit rings
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.55)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(256, 256, 188, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(34, 211, 238, 0.48)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(256, 256, 112, 0, Math.PI * 2);
        ctx.stroke();

        // Yellow/black industrial hazard ring along outer perimeter
        for (let s = 0; s < 36; s += 1) {
          const a0 = (s / 36) * Math.PI * 2;
          const a1 = ((s + 0.65) / 36) * Math.PI * 2;
          ctx.strokeStyle = s % 2 === 0 ? 'rgba(234, 179, 8, 0.68)' : 'rgba(15, 23, 42, 0.9)';
          ctx.lineWidth = 14;
          ctx.beginPath();
          ctx.arc(256, 256, 236, a0, a1);
          ctx.stroke();
        }
        break;
      }

      case 'chelminski_summit': {
        // High-altitude golden-stone imperial summit plateau slabs with HRE gold inlay
        const grad = ctx.createRadialGradient(256, 256, 18, 256, 256, 256);
        grad.addColorStop(0, '#deb268');
        grad.addColorStop(0.72, '#c89548');
        grad.addColorStop(1, '#9e6f2d');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 512);

        // Imperial ashlar stone blocks & golden octagonal seal
        ctx.strokeStyle = 'rgba(255, 243, 196, 0.48)';
        ctx.lineWidth = 3;
        for (let y = 0; y < 512; y += 64) {
          const shift = (y / 64) % 2 === 0 ? 0 : 48;
          for (let x = -48; x < 512; x += 96) {
            ctx.strokeRect(x + shift + 3, y + 3, 90, 58);
          }
        }
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(256, 256, 214, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(256, 256, 134, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }

      default:
        assertNever(theme);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTerrainTexture(theme: ArenaTheme): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx !== null) {
    switch (theme) {
      case 'bronze_ruins': {
        ctx.fillStyle = '#cf9640';
        ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 240; i += 1) {
          ctx.fillStyle = i % 2 === 0 ? 'rgba(245,202,118,0.24)' : 'rgba(150,96,26,0.24)';
          ctx.beginPath();
          ctx.arc((i * 73) % 256, (i * 139) % 256, 6 + (i % 18), 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'agrarian_turnpike': {
        // Golden-hour rolling wheat field waves
        ctx.fillStyle = '#c4882b';
        ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 360; i += 1) {
          const x = (i * 53) % 256;
          const y = (i * 97) % 256;
          ctx.fillStyle = i % 3 === 0 ? '#eab308' : i % 3 === 1 ? '#a16207' : '#f59e0b';
          ctx.fillRect(x, y, 4, 14);
        }
        break;
      }
      case 'neon_tribunal': {
        // Todai Hongo Campus granite & warm red-brick promenade scattered with golden ginkgo leaves
        ctx.fillStyle = '#a89f92';
        ctx.fillRect(0, 0, 256, 256);
        ctx.fillStyle = '#8f3f2f';
        for (let y = 0; y < 256; y += 64) {
          ctx.fillRect(0, y + 12, 256, 24);
        }
        ctx.strokeStyle = 'rgba(72, 58, 46, 0.32)';
        ctx.lineWidth = 2;
        for (let g = 0; g <= 256; g += 32) {
          ctx.strokeRect(g, 0, 32, 256);
          ctx.strokeRect(0, g, 256, 32);
        }
        for (let i = 0; i < 90; i += 1) {
          ctx.fillStyle = i % 2 === 0 ? 'rgba(250, 204, 21, 0.75)' : 'rgba(217, 119, 6, 0.62)';
          ctx.beginPath();
          ctx.arc((i * 71) % 256, (i * 137) % 256, 3 + (i % 4), 0, Math.PI * 1.4);
          ctx.fill();
        }
        break;
      }
      case 'bio_spire': {
        ctx.fillStyle = '#0d1e24';
        ctx.fillRect(0, 0, 256, 256);
        ctx.strokeStyle = 'rgba(16,185,129,0.26)';
        ctx.lineWidth = 2;
        for (let g = 0; g <= 256; g += 32) {
          ctx.beginPath();
          ctx.moveTo(0, g);
          ctx.lineTo(256, g);
          ctx.stroke();
        }
        break;
      }
      case 'chelminski_summit': {
        ctx.fillStyle = '#b07e3c';
        ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 200; i += 1) {
          ctx.fillStyle = i % 2 === 0 ? 'rgba(232,188,114,0.22)' : 'rgba(112,74,28,0.26)';
          ctx.fillRect((i * 67) % 256, (i * 113) % 256, 14, 10);
        }
        break;
      }
      default:
        assertNever(theme);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSculptedTerrainGeometry(theme: ArenaTheme): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(7.3, 46, 72, 20);
  geo.rotateX(-Math.PI * 0.5);
  const uv = geo.getAttribute('uv');
  if (uv instanceof THREE.BufferAttribute) {
    for (let i = 0; i < uv.count; i += 1) {
      uv.setXY(i, uv.getX(i) * 9, uv.getY(i) * 9);
    }
    uv.needsUpdate = true;
  }
  const pos = geo.getAttribute('position');
  if (pos instanceof THREE.BufferAttribute) {
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const r = Math.hypot(x, z);
      const blend = Math.min(1, Math.max(0, (r - 7.5) / 5.5));

      let h = -0.45;
      switch (theme) {
        case 'bronze_ruins': {
          // Sculpted desert sand dunes & rocky ridge swells rising in the background
          const dune1 = Math.sin(x * 0.16 + z * 0.11) * 1.15;
          const dune2 = Math.cos(x * 0.09 - z * 0.19) * 0.85;
          const backRise = z < -6 ? Math.min(3.4, (-z - 6) * 0.11) : 0;
          h = -0.42 + blend * (dune1 + dune2 + backRise + 0.55);
          break;
        }
        case 'agrarian_turnpike': {
          // Rolling golden-hour wheat mounds dipping under the concrete overpass & rising beyond
          const underpassDip = Math.abs(z) < 5.5 ? -1.4 : 0;
          const mound =
            Math.sin(x * 0.14) * 1.25 +
            Math.cos(z * 0.16 + x * 0.07) * 0.95 +
            (z < -8 ? Math.min(2.8, (-z - 8) * 0.09) : 0);
          h = -0.5 + blend * (mound + underpassDip + 0.35);
          break;
        }
        case 'neon_tribunal': {
          // Sunlit Todai Hongo Campus terraced courtyard promenade & gentle ginkgo lawn berms
          const lawnSwell = Math.sin(x * 0.14) * 0.28 + Math.cos(z * 0.15) * 0.22;
          const backSteps = z < -7 ? Math.min(1.4, (-z - 7) * 0.065) : -0.18;
          h = -0.34 + blend * (lawnSwell + backSteps);
          break;
        }
        case 'bio_spire': {
          // Multi-tier industrial rooftop decks dropping off around the central spire tower
          const step = Math.floor((r - 7.2) / 5.0);
          h = -0.48 - blend * Math.min(3.6, step * 0.62);
          break;
        }
        case 'chelminski_summit': {
          // High-altitude rocky plateau edge dropping steeply into the sweeping 3D cloud sea!
          const crag = Math.sin(x * 0.28) * Math.cos(z * 0.24) * 0.75;
          const cliffDrop = -Math.min(5.2, Math.pow(Math.max(0, r - 8.2) * 0.16, 1.35));
          h = -0.35 + blend * (cliffDrop + crag);
          break;
        }
        default:
          assertNever(theme);
      }
      pos.setY(i, h);
    }
    pos.needsUpdate = true;
  }
  geo.computeVertexNormals();
  return geo;
}

function createFivePointStarShape(outerR: number, innerR: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i / 10) * Math.PI * 2 + Math.PI * 0.5;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) {
      shape.moveTo(x, y);
    } else {
      shape.lineTo(x, y);
    }
  }
  shape.closePath();
  return shape;
}

function getPartySlotPosition(index: number, total: number): THREE.Vector3 {
  if (total <= 1) {
    return new THREE.Vector3(-2.35, 0, 1.55);
  }
  if (index === 0) {
    return new THREE.Vector3(-3.15, 0, 1.05);
  }
  if (index === 1) {
    return new THREE.Vector3(-1.55, 0, 1.95);
  }
  return new THREE.Vector3(-0.1 + (index - 2) * 1.3, 0, 2.35);
}

function getEnemySlotPosition(index: number, total: number): THREE.Vector3 {
  if (total <= 1) {
    return new THREE.Vector3(2.2, 0, -1.8);
  }
  if (total === 2) {
    return index === 0
      ? new THREE.Vector3(1.85, 0, -2.35)
      : new THREE.Vector3(3.45, 0, -0.95);
  }
  if (index === 0) return new THREE.Vector3(1.25, 0, -2.75);
  if (index === 1) return new THREE.Vector3(2.55, 0, -1.7);
  return new THREE.Vector3(3.75, 0, -0.55 + (index - 2) * 1.1);
}

function isCasterOriginVfx(vfx: MoveDef['vfx']): boolean {
  switch (vfx) {
    case 'aura':
    case 'november_rain':
    case 'tea_sip':
    case 'monster_can':
    case 'pistachio_rush':
    case 'stanley_doors':
    case 'mute_vanish':
    case 'gene_helix':
      return true;
    case 'slash':
    case 'vacuum':
    case 'bolt':
    case 'heal':
    case 'debuff':
    case 'burst':
    case 'prius_charge':
    case 'forklift':
    case 'crispr':
    case 'boof':
    case 'bar_fail':
    case 'sat_beam':
    case 'jumpscare':
    case 'gaster_beam':
    case 'h100_overdrive':
    case 'empathy':
    case 'contract_seal':
    case 'coin_blitz':
    case 'invoice_beam':
    case 'terminal_hack':
    case 'cat_claws':
    case 'bubbles':
    case 'defib_shock':
    case 'chat_barrage':
    case 'spin_dash':
    case 'magelight':
    case 'queue_pop':
    case 'leather_shield':
    case 'rollback_clock':
    case 'doomer_cloud':
    case 'surreal_text':
    case 'cinema_reel':
    case 'hyundai_drift':
    case 'wrench_throw':
    case 'leaf_vortex':
    case 'med_cross':
    case 'ems_triage':
    case 'fuji_slash':
    case 'halberd_cleave':
    case 'soviet_anvil':
    case 'wheat_aura':
    case 'nord_cleave':
    case 'gavel_slam':
    case 'bio_plume':
    case 'gaslight_wiki':
    case 'poop_sling':
      return false;
    default:
      return assertNever(vfx);
  }
}

function isSignatureVfx(vfx: MoveDef['vfx']): boolean {
  switch (vfx) {
    case 'prius_charge':
    case 'forklift':
    case 'crispr':
    case 'boof':
    case 'bar_fail':
    case 'sat_beam':
    case 'jumpscare':
    case 'gaster_beam':
    case 'november_rain':
    case 'h100_overdrive':
    case 'empathy':
    case 'tea_sip':
    case 'contract_seal':
    case 'coin_blitz':
    case 'invoice_beam':
    case 'terminal_hack':
    case 'cat_claws':
    case 'bubbles':
    case 'defib_shock':
    case 'chat_barrage':
    case 'spin_dash':
    case 'magelight':
    case 'queue_pop':
    case 'leather_shield':
    case 'rollback_clock':
    case 'doomer_cloud':
    case 'surreal_text':
    case 'monster_can':
    case 'cinema_reel':
    case 'hyundai_drift':
    case 'pistachio_rush':
    case 'wrench_throw':
    case 'leaf_vortex':
    case 'stanley_doors':
    case 'med_cross':
    case 'ems_triage':
    case 'mute_vanish':
    case 'fuji_slash':
    case 'halberd_cleave':
    case 'soviet_anvil':
    case 'wheat_aura':
    case 'nord_cleave':
    case 'gavel_slam':
    case 'gene_helix':
    case 'bio_plume':
    case 'gaslight_wiki':
    case 'poop_sling':
      return true;
    case 'slash':
    case 'vacuum':
    case 'aura':
    case 'bolt':
    case 'heal':
    case 'debuff':
    case 'burst':
      return false;
    default:
      return assertNever(vfx);
  }
}

function isPhysicalLungeVfx(vfx: MoveDef['vfx']): boolean {
  switch (vfx) {
    case 'slash':
    case 'burst':
    case 'prius_charge':
    case 'jumpscare':
    case 'cat_claws':
    case 'defib_shock':
    case 'spin_dash':
    case 'hyundai_drift':
    case 'fuji_slash':
    case 'halberd_cleave':
    case 'nord_cleave':
      return true;
    case 'vacuum':
    case 'aura':
    case 'bolt':
    case 'heal':
    case 'debuff':
    case 'forklift':
    case 'crispr':
    case 'boof':
    case 'bar_fail':
    case 'sat_beam':
    case 'gaster_beam':
    case 'november_rain':
    case 'h100_overdrive':
    case 'empathy':
    case 'tea_sip':
    case 'contract_seal':
    case 'coin_blitz':
    case 'invoice_beam':
    case 'terminal_hack':
    case 'bubbles':
    case 'chat_barrage':
    case 'magelight':
    case 'queue_pop':
    case 'leather_shield':
    case 'rollback_clock':
    case 'doomer_cloud':
    case 'surreal_text':
    case 'monster_can':
    case 'cinema_reel':
    case 'pistachio_rush':
    case 'wrench_throw':
    case 'leaf_vortex':
    case 'stanley_doors':
    case 'med_cross':
    case 'ems_triage':
    case 'mute_vanish':
    case 'soviet_anvil':
    case 'wheat_aura':
    case 'gavel_slam':
    case 'gene_helix':
    case 'bio_plume':
    case 'gaslight_wiki':
    case 'poop_sling':
      return false;
    default:
      return assertNever(vfx);
  }
}

function isMultiHitCapableVfx(vfx: MoveDef['vfx']): boolean {
  switch (vfx) {
    case 'bar_fail':
    case 'coin_blitz':
    case 'cat_claws':
    case 'bubbles':
    case 'chat_barrage':
    case 'surreal_text':
    case 'gaslight_wiki':
      return true;
    case 'poop_sling':
      return false;
    case 'slash':
    case 'vacuum':
    case 'aura':
    case 'bolt':
    case 'heal':
    case 'debuff':
    case 'burst':
    case 'prius_charge':
    case 'forklift':
    case 'crispr':
    case 'boof':
    case 'sat_beam':
    case 'jumpscare':
    case 'gaster_beam':
    case 'november_rain':
    case 'h100_overdrive':
    case 'empathy':
    case 'tea_sip':
    case 'contract_seal':
    case 'invoice_beam':
    case 'terminal_hack':
    case 'defib_shock':
    case 'spin_dash':
    case 'magelight':
    case 'queue_pop':
    case 'leather_shield':
    case 'rollback_clock':
    case 'doomer_cloud':
    case 'monster_can':
    case 'cinema_reel':
    case 'hyundai_drift':
    case 'pistachio_rush':
    case 'wrench_throw':
    case 'leaf_vortex':
    case 'stanley_doors':
    case 'med_cross':
    case 'ems_triage':
    case 'mute_vanish':
    case 'fuji_slash':
    case 'halberd_cleave':
    case 'soviet_anvil':
    case 'wheat_aura':
    case 'nord_cleave':
    case 'gavel_slam':
    case 'gene_helix':
    case 'bio_plume':
      return false;
    default:
      return assertNever(vfx);
  }
}

export class StageRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly pipeline: AaaPipeline;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly arenaRoot = new THREE.Group();
  private readonly unitsRoot = new THREE.Group();
  private readonly vfx = new VfxSystem();

  private currentArena: BuiltArena | null = null;
  private readonly units = new Map<UnitId, UnitRig>();
  private readonly unitStatuses = new Map<UnitId, ActiveStatus[]>();

  private cameraMode: CameraMode = 'overview';
  // Raised & slightly tilted overview camera framing so foreground party standees sit cleanly above bottom HUD deck!
  private readonly camPos = new THREE.Vector3(-5.35, 3.88, 10.45);
  private readonly camLook = new THREE.Vector3(0.15, 0.22, -0.55);
  private readonly camTargetPos = new THREE.Vector3(-5.35, 3.88, 10.45);
  private readonly camTargetLook = new THREE.Vector3(0.15, 0.22, -0.55);
  private readonly actionFocusBias = new THREE.Vector3(0, 0, 0);

  private rafId: number | null = null;
  private lastTimeMs = 0;
  private elapsedSec = 0;
  private playbackSpeed: 1 | 2 = 1;
  private disposed = false;
  private isWindowFocused = true;
  private isContextLost = false;

  private readonly resizeObserver: ResizeObserver;
  private readonly onWindowResize: () => void;
  private readonly onVisibilityChange: () => void;
  private readonly onWindowBlur: () => void;
  private readonly onWindowFocus: () => void;
  private readonly onContextLost: (ev: Event) => void;
  private readonly onContextRestored: () => void;

  public constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Raw WebGLRenderer stays linear/unmapped; ACES Filmic + linear->sRGB happen once in AaaPipeline!
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.environmentIntensity = 0.48;
    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 260);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0xc9923a, 0.56);
    this.sunLight = new THREE.DirectionalLight(0xfff0cc, 1.42);
    this.sunLight.position.set(-7, 13, 8);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 42;
    this.sunLight.shadow.camera.left = -12.5;
    this.sunLight.shadow.camera.right = 12.5;
    this.sunLight.shadow.camera.top = 12.5;
    this.sunLight.shadow.camera.bottom = -12.5;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.radius = 3.5;

    this.rimLight = new THREE.DirectionalLight(0xc4b5fd, 0.42);
    this.rimLight.position.set(8, 5, -9);

    this.scene.add(this.hemiLight, this.sunLight, this.rimLight);
    this.scene.add(this.arenaRoot, this.unitsRoot, this.vfx.root);

    this.pipeline = new AaaPipeline(this.renderer);
    this.setArena('bronze_ruins');
    this.syncViewportSize();

    this.onWindowResize = (): void => {
      this.syncViewportSize();
      this.renderSingleFrameIfPaused();
    };
    this.onVisibilityChange = (): void => {
      this.syncLoopState();
    };
    this.onWindowBlur = (): void => {
      this.isWindowFocused = false;
      this.stopLoop();
    };
    this.onWindowFocus = (): void => {
      this.isWindowFocused = true;
      this.syncLoopState();
    };
    this.onContextLost = (ev: Event): void => {
      ev.preventDefault();
      this.isContextLost = true;
      this.stopLoop();
    };
    this.onContextRestored = (): void => {
      this.isContextLost = false;
      if (this.currentArena !== null) {
        const activeTheme = this.currentArena.theme;
        this.disposeArena(this.currentArena);
        this.currentArena = null;
        this.setArena(activeTheme);
      }
      this.syncViewportSize();
      this.pipeline.resetHistory();
      this.syncLoopState();
    };

    window.addEventListener('resize', this.onWindowResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('focus', this.onWindowFocus);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);

    this.resizeObserver = new ResizeObserver(() => {
      this.syncViewportSize();
      this.renderSingleFrameIfPaused();
    });
    this.resizeObserver.observe(this.canvas);

    this.lastTimeMs = performance.now();
    this.pipeline.render(this.scene, this.camera, 0.016);
    this.syncLoopState();
  }

  public setArena(theme: ArenaTheme): void {
    if (this.currentArena !== null && this.currentArena.theme === theme) {
      return;
    }
    if (this.currentArena !== null) {
      this.disposeArena(this.currentArena);
      this.currentArena = null;
    }

    const pal = getPalette(theme);
    this.scene.fog = new THREE.FogExp2(pal.fogColor, pal.fogDensity);
    this.hemiLight.color.setHex(pal.hemiSky);
    this.hemiLight.groundColor.setHex(pal.hemiGround);
    this.sunLight.color.setHex(pal.sunColor);
    this.sunLight.intensity = pal.sunIntensity;

    const built = this.buildArenaGeometry(theme, pal);
    this.scene.environment = built.envMap;
    this.scene.environmentIntensity = 0.48;
    this.arenaRoot.add(built.group);
    this.currentArena = built;
    this.pipeline.setArenaGrade(theme);
    this.pipeline.resetHistory();
    this.renderSingleFrameIfPaused();
  }

  public showModelGallery(modelIds: readonly string[], closeup = false): void {
    this.setArena('neon_tribunal');

    for (const [, rig] of this.units.entries()) {
      this.unitsRoot.remove(rig.root);
      rig.dispose();
    }
    this.units.clear();
    this.unitStatuses.clear();

    const modelMap = new Map<string, EnemyId>([
      ['iron_ivan', 'iron_ivan'],
      ['fandom_amalgam', 'fandom_amalgam'],
      ['debate_chimera', 'debate_chimera'],
      ['bio_homunculus', 'bio_homunculus'],
      ['moral_vector', 'moral_vector'],
      ['brick_golem', 'brick_golem'],
      ['cvs_construct', 'cvs_construct'],
      ['tribunal_drone', 'tribunal_drone'],
      ['bronze_slime', 'bronze_slime'],
      ['doomscroll_wisp', 'doomscroll_wisp'],
      ['spite_imp', 'spite_imp'],
    ]);

    const validIds: EnemyId[] = [];
    for (const rawId of modelIds) {
      const mapped = modelMap.get(rawId);
      if (mapped !== undefined) {
        validIds.push(mapped);
      }
    }

    const count = Math.max(1, validIds.length);
    for (let i = 0; i < validIds.length; i += 1) {
      const modelId = validIds[i];
      if (modelId === undefined) continue;
      const spec: Extract<MeshSpec, { readonly kind: 'model' }> = {
        kind: 'model',
        modelId,
        glbPath: '',
        color: 0xffffff,
      };
      const rig = createModelRig(spec, closeup);
      const x = closeup ? 0 : (i - (count - 1) * 0.5) * 2.25;
      const z = closeup ? 0 : Math.abs(i - (count - 1) * 0.5) * 0.35 - 0.3;
      const pos = new THREE.Vector3(x, 0, z);
      rig.setHome(pos, closeup ? 0.35 : Math.atan2(-x * 0.14, 1));
      rig.setAlive(true);
      this.unitsRoot.add(rig.root);
      this.units.set(modelId, rig);
    }

    this.cameraMode = closeup ? 'model_closeup' : 'gallery';
    if (closeup) {
      this.camPos.set(0.65, 2.65, 8.6);
      this.camLook.set(0, 1.95, 0);
      this.camTargetPos.copy(this.camPos);
      this.camTargetLook.copy(this.camLook);
    } else {
      this.camPos.set(0, 3.25, 13.0);
      this.camLook.set(0, 1.5, -0.3);
      this.camTargetPos.copy(this.camPos);
      this.camTargetLook.copy(this.camLook);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.pipeline.resetHistory();
    this.renderSingleFrameIfPaused();
  }

  public syncBattle(state: BattleState): void {
    this.setArena(state.encounter.arena);

    const activeIds = new Set<UnitId>();
    for (const c of state.activeParty) {
      activeIds.add(c.id);
    }
    for (const c of state.enemies) {
      activeIds.add(c.id);
    }

    // Remove swapped-out or departed combatants
    for (const [id, rig] of this.units.entries()) {
      if (!activeIds.has(id)) {
        this.unitsRoot.remove(rig.root);
        rig.dispose();
        this.units.delete(id);
        this.unitStatuses.delete(id);
      }
    }

    // Sync party slots (facing toward midground-right enemies)
    const partyFacing = Math.atan2(1, -0.75);
    for (let i = 0; i < state.activeParty.length; i += 1) {
      const combatant = state.activeParty[i];
      if (combatant !== undefined) {
        const pos = getPartySlotPosition(i, state.activeParty.length);
        this.upsertCombatantRig(combatant, pos, partyFacing);
      }
    }

    // Sync enemy slots (facing toward foreground-left party)
    const enemyFacing = Math.atan2(-1, 0.75);
    for (let i = 0; i < state.enemies.length; i += 1) {
      const combatant = state.enemies[i];
      if (combatant !== undefined) {
        const pos = getEnemySlotPosition(i, state.enemies.length);
        this.upsertCombatantRig(combatant, pos, enemyFacing);
      }
    }
    this.renderSingleFrameIfPaused();
  }

  public setPlaybackSpeed(mult: 1 | 2): void {
    this.playbackSpeed = mult;
  }

  public getPlaybackSpeed(): 1 | 2 {
    return this.playbackSpeed;
  }

  public async playEvents(
    events: readonly BattleEvent[],
    stateAfter: BattleState,
    onEvent?: (ev: BattleEvent) => void,
  ): Promise<void> {
    let currentCast: {
      actorId: UnitId;
      vfx: MoveDef['vfx'];
      element: ElementType;
      hits: number;
      targetHitCounts: Map<UnitId, number>;
      spawnedCount: number;
      damagedTargets: Set<UnitId>;
      signatureTargets: Set<UnitId>;
      damagePhaseClosed: boolean;
    } | null = null;
    let needsMoveGap = false;

    for (let i = 0; i < events.length; i += 1) {
      if (this.isDisposed()) return;
      const ev = events[i];
      if (ev === undefined) continue;
      const prevEv = i > 0 ? events[i - 1] : undefined;

      switch (ev.kind) {
        case 'log': {
          // Skip redundant engine text-log echoes immediately after cast or identical KO banner
          if (prevEv?.kind === 'cast') {
            break;
          }
          if (prevEv?.kind === 'ko' && ev.text.endsWith('was knocked out!')) {
            break;
          }
          if (!ev.text.endsWith('buffs were dispelled!')) {
            currentCast = null;
          }
          onEvent?.(ev);
          await this.waitMs(880);
          break;
        }

        case 'cast': {
          if (needsMoveGap) {
            this.actionFocusBias.set(0, 0, 0);
            await this.waitMs(550);
            if (this.isDisposed()) return;
          }
          needsMoveGap = true;

          currentCast = {
            actorId: ev.actorId,
            vfx: ev.vfx,
            element: ev.element,
            hits: 0,
            targetHitCounts: new Map<UnitId, number>(),
            spawnedCount: 0,
            damagedTargets: new Set<UnitId>(),
            signatureTargets: new Set<UnitId>(),
            damagePhaseClosed: false,
          };

          const actorRig = this.units.get(ev.actorId);
          const upcomingTargetId = this.peekUpcomingTarget(events, i + 1);
          const targetRig =
            upcomingTargetId !== null ? this.units.get(upcomingTargetId) : undefined;

          // Announce move ("X used Move Name!") and hold 850ms for unhurried Pokémon-style readability
          onEvent?.(ev);
          if (actorRig !== undefined) {
            this.nudgeCameraTowards(actorRig.root.position, 0.28);
          }
          await this.waitMs(850);
          if (this.isDisposed()) return;

          if (actorRig !== undefined) {
            const isPhysicalLunge =
              isPhysicalLungeVfx(ev.vfx) &&
              targetRig !== undefined &&
              upcomingTargetId !== ev.actorId;

            if (isPhysicalLunge) {
              actorRig.triggerAction('attack', targetRig.root.position);
            } else {
              actorRig.triggerAction('cast', targetRig?.root.position);
            }

            if (isCasterOriginVfx(ev.vfx) || upcomingTargetId === null) {
              const origin = new THREE.Vector3(
                actorRig.root.position.x,
                actorRig.centerHeight,
                actorRig.root.position.z,
              );
              this.vfx.spawn(ev.vfx, origin, {
                element: ev.element,
                actorPos: actorRig.root.position,
              });
              currentCast.spawnedCount += 1;
              currentCast.signatureTargets.add(ev.actorId);
              await this.waitMs(1100);
            } else {
              await this.waitMs(420);
            }
          } else {
            await this.waitMs(420);
          }
          break;
        }

        case 'damage': {
          // Guard against end-of-round poison ticks re-using a finished move's VFX
          if (
            currentCast !== null &&
            (currentCast.damagePhaseClosed ||
              ev.targetId === currentCast.actorId ||
              (!isMultiHitCapableVfx(currentCast.vfx) &&
                currentCast.damagedTargets.has(ev.targetId)))
          ) {
            currentCast = null;
          }

          const targetRig = this.units.get(ev.targetId);
          const vfxKind: MoveDef['vfx'] = currentCast !== null ? currentCast.vfx : 'debuff';
          const element = currentCast?.element;
          const actorRig =
            currentCast !== null ? this.units.get(currentCast.actorId) : undefined;
          let targetHitsNow = 1;
          if (currentCast !== null) {
            currentCast.hits += 1;
            targetHitsNow = (currentCast.targetHitCounts.get(ev.targetId) ?? 0) + 1;
            currentCast.targetHitCounts.set(ev.targetId, targetHitsNow);
            currentCast.damagedTargets.add(ev.targetId);
            currentCast.signatureTargets.add(ev.targetId);
          }

          const bigHit = ev.effective === 'weak' || ev.charged;
          if (targetRig !== undefined) {
            const center = new THREE.Vector3(
              targetRig.root.position.x,
              targetRig.centerHeight,
              targetRig.root.position.z,
            );
            if (!isCasterOriginVfx(vfxKind)) {
              this.vfx.spawn(vfxKind, center, {
                element,
                scale: bigHit ? 1.22 : 1.0,
                actorPos: actorRig?.root.position,
              });
              if (currentCast !== null) {
                currentCast.spawnedCount += 1;
              }
            } else {
              this.vfx.spawn('slash', center, {
                element,
                scale: bigHit ? 1.12 : 0.92,
                actorPos: actorRig?.root.position,
              });
            }
            if (vfxKind !== 'burst') {
              this.vfx.spawn('burst', center, {
                element,
                scale: bigHit ? 1.1 : 0.8,
              });
            }

            targetRig.triggerAction('hurt');
            this.nudgeCameraTowards(targetRig.root.position, 0.3);
            this.vfx.triggerHitStop(bigHit ? 0.065 : 0.032);
            this.vfx.triggerScreenShake(bigHit ? 0.28 : 0.14, bigHit ? 0.34 : 0.22);
          }

          onEvent?.(ev);
          needsMoveGap = true;

          const nextEv = events[i + 1];
          const hasNextMultiHitOnSameTarget =
            currentCast !== null &&
            isMultiHitCapableVfx(currentCast.vfx) &&
            nextEv?.kind === 'damage' &&
            nextEv.targetId === ev.targetId;
          const hitDelay = hasNextMultiHitOnSameTarget
            ? 450
            : targetHitsNow > 1
              ? 850
              : 1050;
          await this.waitMs(hitDelay);
          break;
        }

        case 'heal': {
          if (currentCast !== null) {
            currentCast.damagePhaseClosed = true;
          }
          const targetRig = this.units.get(ev.targetId);
          let spawnedSignatureHeal = false;
          if (targetRig !== undefined) {
            if (ev.resource === 'hp' && ev.amount > 0) {
              targetRig.setAlive(true);
            }
            const origin = new THREE.Vector3(
              targetRig.root.position.x,
              targetRig.centerHeight,
              targetRig.root.position.z,
            );
            if (currentCast !== null && currentCast.vfx === 'empathy') {
              this.vfx.spawn('empathy', origin, { element: currentCast.element });
              currentCast.spawnedCount += 1;
              currentCast.signatureTargets.add(ev.targetId);
              spawnedSignatureHeal = true;
            } else if (
              currentCast !== null &&
              !currentCast.signatureTargets.has(ev.targetId) &&
              isSignatureVfx(currentCast.vfx) &&
              !isCasterOriginVfx(currentCast.vfx)
            ) {
              const actorRig = this.units.get(currentCast.actorId);
              this.vfx.spawn(currentCast.vfx, origin, {
                element: currentCast.element,
                actorPos: actorRig?.root.position,
              });
              currentCast.spawnedCount += 1;
              currentCast.signatureTargets.add(ev.targetId);
              spawnedSignatureHeal = true;
            } else {
              this.vfx.spawn('heal', origin, {
                tintHex: ev.resource === 'mp' ? 0x38bdf8 : 0x34d399,
              });
            }
            this.nudgeCameraTowards(targetRig.root.position, 0.18);
          }
          onEvent?.(ev);
          needsMoveGap = true;
          await this.waitMs(spawnedSignatureHeal ? 1050 : 940);
          break;
        }

        case 'status_add': {
          if (currentCast !== null) {
            currentCast.damagePhaseClosed = true;
          }
          const targetRig = this.units.get(ev.targetId);
          let spawnedSignatureStatus = false;
          if (targetRig !== undefined) {
            const list = this.unitStatuses.get(ev.targetId) ?? [];
            const addedStatus: ActiveStatus =
              ev.stacks !== undefined
                ? { kind: ev.status, turns: 2, stacks: ev.stacks }
                : { kind: ev.status, turns: 2 };
            const nextList: ActiveStatus[] = [
              ...list.filter((s) => s.kind !== ev.status),
              addedStatus,
            ];
            this.unitStatuses.set(ev.targetId, nextList);
            targetRig.setStatuses(nextList);

            const isBuff =
              ev.status === 'charged' || ev.status === 'atk_up' || ev.status === 'guard';
            const origin = new THREE.Vector3(
              targetRig.root.position.x,
              targetRig.centerHeight,
              targetRig.root.position.z,
            );
            if (
              currentCast !== null &&
              !currentCast.signatureTargets.has(ev.targetId) &&
              isSignatureVfx(currentCast.vfx) &&
              !isCasterOriginVfx(currentCast.vfx)
            ) {
              const actorRig = this.units.get(currentCast.actorId);
              this.vfx.spawn(currentCast.vfx, origin, {
                element: currentCast.element,
                actorPos: actorRig?.root.position,
              });
              currentCast.spawnedCount += 1;
              currentCast.signatureTargets.add(ev.targetId);
              spawnedSignatureStatus = true;
            } else if (isBuff) {
              const tintHex =
                ev.status === 'charged'
                  ? 0xc084fc
                  : ev.status === 'atk_up'
                    ? 0xfbbf24
                    : 0x22d3ee;
              this.vfx.spawn('aura', origin, { tintHex, scale: 0.85 });
            } else {
              this.vfx.spawn('debuff', origin);
            }
            this.nudgeCameraTowards(targetRig.root.position, 0.16);
          }
          onEvent?.(ev);
          needsMoveGap = true;
          await this.waitMs(spawnedSignatureStatus ? 1050 : 880);
          break;
        }

        case 'status_remove': {
          if (currentCast !== null && currentCast.hits > 0) {
            currentCast.damagePhaseClosed = true;
          }
          const targetRig = this.units.get(ev.targetId);
          if (targetRig !== undefined) {
            const list = this.unitStatuses.get(ev.targetId) ?? [];
            const filtered = list.filter((s) => s.kind !== ev.status);
            this.unitStatuses.set(ev.targetId, filtered);
            targetRig.setStatuses(filtered);
          }
          onEvent?.(ev);
          await this.waitMs(880);
          break;
        }

        case 'swap': {
          currentCast = null;
          needsMoveGap = true;
          onEvent?.(ev);
          const outRig = this.units.get(ev.outId);
          const slotPos =
            outRig !== undefined
              ? outRig.root.position.clone()
              : getPartySlotPosition(0, stateAfter.activeParty.length);
          this.nudgeCameraTowards(slotPos, 0.2);
          this.vfx.spawn(
            'vacuum',
            new THREE.Vector3(slotPos.x, 1.1, slotPos.z),
            { scale: 0.85 },
          );
          await this.waitMs(380);
          if (this.isDisposed()) return;

          const incoming = stateAfter.activeParty.find((c) => c.id === ev.inId);
          if (incoming !== undefined) {
            if (outRig !== undefined) {
              this.unitsRoot.remove(outRig.root);
              outRig.dispose();
              this.units.delete(ev.outId);
            }
            this.upsertCombatantRig(incoming, slotPos, Math.atan2(1, -0.75));
            this.vfx.spawn(
              'aura',
              new THREE.Vector3(slotPos.x, 1.1, slotPos.z),
              { tintHex: 0x38bdf8, scale: 0.85 },
            );
          }
          await this.waitMs(620);
          break;
        }

        case 'ko': {
          const unitRig = this.units.get(ev.unitId);
          if (unitRig !== undefined) {
            const center = new THREE.Vector3(
              unitRig.root.position.x,
              unitRig.centerHeight,
              unitRig.root.position.z,
            );
            this.nudgeCameraTowards(unitRig.root.position, 0.26);
            this.vfx.spawn('burst', center, { scale: 1.35 });
            this.vfx.triggerScreenShake(0.26, 0.34);
            unitRig.triggerAction('ko');
          }
          onEvent?.(ev);
          await this.waitMs(1050);
          break;
        }

        case 'phase_shift': {
          currentCast = null;
          needsMoveGap = true;
          const unitRig = this.units.get(ev.unitId);
          if (unitRig !== undefined) {
            unitRig.setPhase(2);
            unitRig.triggerAction('phase_shift');
            const center = new THREE.Vector3(
              unitRig.root.position.x,
              unitRig.centerHeight,
              unitRig.root.position.z,
            );
            this.nudgeCameraTowards(unitRig.root.position, 0.52);
            this.vfx.spawn('november_rain', center, { tintHex: 0xf43f5e, scale: 1.35 });
            this.vfx.spawn('bolt', center, { element: 'entropy', scale: 1.3 });
            this.vfx.spawn('burst', center, { element: 'entropy', scale: 1.45 });
            this.vfx.triggerScreenShake(0.4, 0.56);
          }
          onEvent?.(ev);
          await this.waitMs(1750);
          break;
        }

        default:
          assertNever(ev);
      }
    }

    this.actionFocusBias.set(0, 0, 0);
    if (!this.isDisposed()) {
      this.syncBattle(stateAfter);
    }
  }

  public setCameraMode(mode: CameraMode): void {
    if (this.cameraMode !== mode) {
      this.pipeline.resetHistory();
    }
    this.cameraMode = mode;
    if (mode !== 'overview') {
      this.actionFocusBias.set(0, 0, 0);
    }
  }

  public getUnitScreenAnchor(unitId: UnitId): { x: number; y: number } | null {
    const rig = this.units.get(unitId);
    if (rig === undefined) {
      return null;
    }

    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }

    this.camera.updateMatrixWorld();
    const worldHead = new THREE.Vector3(
      rig.root.position.x,
      rig.root.position.y + rig.headHeight,
      rig.root.position.z,
    );
    worldHead.project(this.camera);

    if (worldHead.z > 1) {
      return null;
    }

    const x = (worldHead.x * 0.5 + 0.5) * rect.width;
    const y = (-worldHead.y * 0.5 + 0.5) * rect.height;
    return { x, y };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.stopLoop();
    window.removeEventListener('resize', this.onWindowResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('focus', this.onWindowFocus);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.resizeObserver.disconnect();

    for (const rig of this.units.values()) {
      this.unitsRoot.remove(rig.root);
      rig.dispose();
    }
    this.units.clear();
    this.unitStatuses.clear();

    if (this.currentArena !== null) {
      this.disposeArena(this.currentArena);
      this.currentArena = null;
    }
    this.scene.environment = null;

    this.vfx.dispose();
    this.pipeline.dispose();
    this.renderer.dispose();
  }

  private isDisposed(): boolean {
    return this.disposed;
  }

  private shouldRunLoop(): boolean {
    return !this.disposed && !this.isContextLost && !document.hidden && this.isWindowFocused;
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private syncLoopState(): void {
    if (this.shouldRunLoop()) {
      if (this.rafId === null) {
        this.lastTimeMs = performance.now();
        this.startLoop();
      }
    } else {
      this.stopLoop();
    }
  }

  private renderSingleFrameIfPaused(): void {
    if (!this.disposed && !this.isContextLost && this.rafId === null && !document.hidden) {
      this.pipeline.render(this.scene, this.camera, 0.016);
    }
  }

  private startLoop(): void {
    const step = (nowMs: number): void => {
      if (!this.shouldRunLoop()) {
        this.rafId = null;
        return;
      }
      this.rafId = requestAnimationFrame(step);

      const rawDt = Math.min(0.05, Math.max(0.0001, (nowMs - this.lastTimeMs) * 0.001));
      this.lastTimeMs = nowMs;
      this.elapsedSec += rawDt;

      const { scaledDt, shakeOffset } = this.vfx.stepTiming(rawDt, this.elapsedSec);
      const combatDt = scaledDt * this.playbackSpeed;
      this.updateCamera(rawDt, this.elapsedSec, shakeOffset);
      this.updateArena(scaledDt, this.elapsedSec);

      for (const rig of this.units.values()) {
        rig.tick(combatDt, this.elapsedSec, this.camera);
      }

      this.vfx.tick(combatDt, this.elapsedSec, this.camera);
      this.pipeline.render(this.scene, this.camera, rawDt);
    };

    this.rafId = requestAnimationFrame(step);
  }

  private upsertCombatantRig(
    combatant: Combatant,
    slotPos: THREE.Vector3,
    facingY: number,
  ): void {
    let rig = this.units.get(combatant.id);
    if (rig === undefined) {
      rig =
        combatant.mesh.kind === 'sprite'
          ? createSpriteRig(combatant.mesh, combatant.team, combatant.isBoss)
          : createModelRig(combatant.mesh, combatant.isBoss);
      rig.root.position.copy(slotPos);
      this.unitsRoot.add(rig.root);
      this.units.set(combatant.id, rig);
    }

    rig.setHome(slotPos, facingY);
    rig.setAlive(combatant.alive);
    rig.setPhase(combatant.phase);
    rig.setStatuses(combatant.statuses);
    this.unitStatuses.set(combatant.id, [...combatant.statuses]);
  }

  private peekUpcomingTarget(
    events: readonly BattleEvent[],
    startIdx: number,
  ): UnitId | null {
    for (let i = startIdx; i < events.length; i += 1) {
      const e = events[i];
      if (e === undefined) continue;
      if (e.kind === 'cast' || e.kind === 'swap' || e.kind === 'phase_shift') return null;
      if (e.kind === 'damage' || e.kind === 'heal' || e.kind === 'status_add') {
        return e.targetId;
      }
    }
    return null;
  }

  private nudgeCameraTowards(worldPos: THREE.Vector3, weight: number): void {
    this.actionFocusBias.set(
      worldPos.x * weight,
      worldPos.y * weight * 0.4,
      worldPos.z * weight,
    );
  }

  private waitMs(ms: number): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const scaledMs = Math.max(16, Math.round(ms / this.playbackSpeed));
    return new Promise((resolve) => {
      window.setTimeout(() => {
        resolve();
      }, scaledMs);
    });
  }

  private syncViewportSize(): void {
    if (this.disposed || this.isContextLost) return;
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.pipeline.setSize(width, height, dpr);
  }

  private updateCamera(dt: number, t: number, shake: THREE.Vector3): void {
    switch (this.cameraMode) {
      case 'title': {
        const angle = t * 0.16;
        this.camTargetPos.set(
          Math.sin(angle) * 10.6,
          3.35 + Math.sin(t * 0.5) * 0.25,
          Math.cos(angle) * 10.6,
        );
        this.camTargetLook.set(0, 1.5, -1.6);
        break;
      }
      case 'map': {
        this.camTargetPos.set(Math.sin(t * 0.2) * 1.4, 10.2, 11.8);
        this.camTargetLook.set(0, 0.5, -1.4);
        break;
      }
      case 'overview': {
        const swayX = Math.sin(t * 0.65) * 0.12;
        const swayY = Math.cos(t * 0.52) * 0.06;
        this.camTargetPos.set(
          -5.35 + swayX + this.actionFocusBias.x * 0.3,
          3.88 + swayY,
          10.45 + this.actionFocusBias.z * 0.25,
        );
        this.camTargetLook.set(
          0.15 + this.actionFocusBias.x * 0.58,
          0.22 + this.actionFocusBias.y,
          -0.55 + this.actionFocusBias.z * 0.58,
        );
        this.actionFocusBias.lerp(new THREE.Vector3(0, 0, 0), Math.min(1, dt * 2.2));
        break;
      }
      case 'victory': {
        const sway = Math.sin(t * 0.55) * 0.42;
        this.camTargetPos.set(-0.25 + sway, 2.25, 6.15);
        this.camTargetLook.set(-2.35, 1.15, 1.55);
        break;
      }
      case 'gallery': {
        this.camTargetPos.set(Math.sin(t * 0.25) * 0.6, 3.25, 13.0);
        this.camTargetLook.set(0, 1.5, -0.3);
        break;
      }
      case 'model_closeup': {
        this.camTargetPos.set(Math.sin(t * 0.35) * 1.4, 2.65, 8.6);
        this.camTargetLook.set(0, 1.95, 0);
        break;
      }
      default:
        assertNever(this.cameraMode);
    }

    const damp = 1 - Math.exp(-dt * 4.8);
    this.camPos.lerp(this.camTargetPos, damp);
    this.camLook.lerp(this.camTargetLook, damp);

    this.camera.position.set(
      this.camPos.x + shake.x,
      this.camPos.y + shake.y,
      this.camPos.z + shake.z,
    );
    this.camera.lookAt(
      this.camLook.x + shake.x * 0.4,
      this.camLook.y + shake.y * 0.4,
      this.camLook.z,
    );
  }

  private updateArena(dt: number, elapsed: number): void {
    const arena = this.currentArena;
    if (arena === null) return;

    arena.skyUniformTime.value = elapsed;
    arena.godRayUniformTime.value = elapsed;

    for (const brazier of arena.braziers) {
      brazier.flameUniformTime.value = elapsed + brazier.phase;
      const flicker =
        Math.sin((elapsed + brazier.phase) * 11.0) * 0.18 +
        Math.cos((elapsed + brazier.phase) * 19.0) * 0.1;
      brazier.light.intensity = brazier.baseIntensity + flicker;
    }

    for (let i = 0; i < arena.floatingProps.length; i += 1) {
      const prop = arena.floatingProps[i];
      if (prop !== undefined) {
        prop.position.y += Math.sin(elapsed * 1.5 + i) * dt * 0.18;
      }
    }

    for (const rot of arena.rotatingProps) {
      rot.object.rotation.x += rot.speedX * dt;
      rot.object.rotation.y += rot.speedY * dt;
      rot.object.rotation.z += rot.speedZ * dt;
    }

    for (const band of arena.cloudBands) {
      band.group.rotation.y += band.speedY * dt;
      band.group.position.y = band.baseY + Math.sin(elapsed * 0.65 + band.phase) * band.bobAmp;
    }

    for (const bub of arena.risingBubbles) {
      const cycle = ((elapsed * bub.speed + bub.phase) % 1.0 + 1.0) % 1.0;
      bub.mesh.position.y = bub.baseY + cycle * bub.spanY;
      const popScale = Math.sin(cycle * Math.PI);
      bub.mesh.scale.setScalar(0.55 + popScale * 0.65);
    }

    for (const water of arena.waters) {
      water.update(elapsed);
    }

    this.updateAmbientParticles(arena.ambientParticles, elapsed);
  }

  private updateAmbientParticles(field: AmbientParticleField, elapsed: number): void {
    const posAttr = field.geometry.getAttribute('position');
    if (!(posAttr instanceof THREE.BufferAttribute)) return;

    const { count, seeds, mode } = field;
    for (let i = 0; i < count; i += 1) {
      const sx = seeds[i * 4] ?? 0;
      const sy = seeds[i * 4 + 1] ?? 0;
      const sz = seeds[i * 4 + 2] ?? 0;
      const sp = seeds[i * 4 + 3] ?? 0.5;

      switch (mode) {
        case 'embers':
        case 'summit_embers': {
          const cycle = ((sy + elapsed * (0.16 + sp * 0.22)) % 1.0 + 1.0) % 1.0;
          const x = sx + Math.sin(elapsed * 1.1 + sp * 9.0) * 0.55;
          const y = 0.15 + cycle * 6.4;
          const z = sz + Math.cos(elapsed * 0.9 + sp * 7.0) * 0.45;
          posAttr.setXYZ(i, x, y, z);
          break;
        }
        case 'dusk_motes': {
          const x = sx + Math.sin(elapsed * 0.45 + sp * 12.0) * 1.4;
          const y = 0.35 + sy * 4.2 + Math.sin(elapsed * 0.8 + sp * 6.0) * 0.35;
          const z = sz + Math.cos(elapsed * 0.35 + sp * 10.0) * 0.9;
          posAttr.setXYZ(i, x, y, z);
          break;
        }
        case 'ginkgo_leaves': {
          // Gently falling & fluttering golden autumn ginkgo leaves across Todai Hongo Campus
          const cycle = ((sy + elapsed * (0.075 + sp * 0.06)) % 1.0 + 1.0) % 1.0;
          const x = sx + Math.sin(elapsed * 0.85 + sp * 11.0 + cycle * 4.5) * 0.95;
          const y = (1 - cycle) * 7.8 + 0.08;
          const z = sz + Math.cos(elapsed * 0.65 + sp * 9.0) * 0.65;
          posAttr.setXYZ(i, x, y, z);
          break;
        }
        case 'rain_spores': {
          if (i % 3 !== 0) {
            // Slanting rain droplets
            const cycle = ((sy + elapsed * (1.25 + sp * 0.65)) % 1.0 + 1.0) % 1.0;
            const y = (1 - cycle) * 7.8;
            const x = sx + (cycle - 0.5) * 1.4;
            posAttr.setXYZ(i, x, y, sz);
          } else {
            // Rising glowing emerald bio-spores
            const cycle = ((sy + elapsed * (0.14 + sp * 0.14)) % 1.0 + 1.0) % 1.0;
            const x = sx + Math.sin(elapsed * 1.2 + sp * 10.0) * 0.4;
            const y = 0.2 + cycle * 5.2;
            posAttr.setXYZ(i, x, y, sz);
          }
          break;
        }
        default:
          assertNever(mode);
      }
    }
    posAttr.needsUpdate = true;
  }

  private disposeArena(arena: BuiltArena): void {
    if (this.scene.environment === arena.envMap) {
      this.scene.environment = null;
    }
    this.arenaRoot.remove(arena.group);
    for (const water of arena.waters) {
      water.dispose();
    }
    for (const g of arena.geometries) {
      g.dispose();
    }
    for (const m of arena.materials) {
      m.dispose();
    }
    for (const tex of arena.textures) {
      tex.dispose();
    }
  }

  private buildArenaGeometry(theme: ArenaTheme, pal: ArenaPalette): BuiltArena {
    const group = new THREE.Group();
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];
    const braziers: AnimatedBrazier[] = [];
    const floatingProps: THREE.Object3D[] = [];
    const rotatingProps: RotatingProp[] = [];
    const cloudBands: CloudBand[] = [];
    const risingBubbles: RisingBubble[] = [];
    const waters: ReflectingWaterHandle[] = [];

    const addWater = (water: ReflectingWaterHandle): void => {
      waters.push(water);
      group.add(water.group);
    };

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      textures.push(t);
      return t;
    };

    // 0. Per-Arena Linear Floating-Point PMREM HDRI Sky & Sun Reflection Environment
    const envMap = trackTex(buildArenaHdri(theme, this.renderer));
    const godRayUniformTime: THREE.IUniform<number> = { value: 0 };

    // 1. Gradient + Cloud + HDR Sun Corona Sky Dome
    const skyUniformTime: THREE.IUniform<number> = { value: 0 };
    const skyMat = trackMat(
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTopColor: { value: new THREE.Color(pal.skyTop) },
          uMidColor: { value: new THREE.Color(pal.skyMid) },
          uHorizonColor: { value: new THREE.Color(pal.skyHorizon) },
          uCloudColor: { value: new THREE.Color(pal.cloudColor) },
          uSunColor: { value: new THREE.Color(pal.sunColor) },
          uSunDir: { value: new THREE.Vector3(-0.39, 0.56, -0.73).normalize() },
          uCloudAmount: { value: pal.cloudAmount },
          uTime: skyUniformTime,
        },
      }),
    );
    const skyDome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(140, 32, 20)), skyMat);
    group.add(skyDome);

    // 2. Elevated Carved Battle Dais + Multi-Tier Plinth + Sculpted Surrounding Terrain (PBR Normal + Roughness + Clearcoat!)
    const daisPbrByTheme: Readonly<Record<ArenaTheme, PbrKind>> = {
      bronze_ruins: 'sandstone_masonry',
      agrarian_turnpike: 'weathered_asphalt',
      neon_tribunal: 'red_brick',
      bio_spire: 'wet_slate_steel',
      chelminski_summit: 'imperial_marble',
    };
    const terrainPbrByTheme: Readonly<Record<ArenaTheme, PbrKind>> = {
      bronze_ruins: 'desert_terrain',
      agrarian_turnpike: 'desert_terrain',
      neon_tribunal: 'sandstone_masonry',
      bio_spire: 'wet_slate_steel',
      chelminski_summit: 'sandstone_masonry',
    };

    const daisPbr = getPbrMaterialTextures(daisPbrByTheme[theme]);
    const terrainPbr = getPbrMaterialTextures(terrainPbrByTheme[theme]);
    const brushedMetalPbr = getPbrMaterialTextures('brushed_metal');

    const daisTex = trackTex(createDaisTexture(theme));
    const daisFloorMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        map: daisTex,
        normalMap: daisPbr.normalMap,
        normalScale: new THREE.Vector2(0.88, 0.88),
        roughnessMap: daisPbr.roughnessMap,
        aoMap: daisPbr.aoMap,
        aoMapIntensity: 0.72,
        roughness: theme === 'bio_spire' ? 0.34 : theme === 'chelminski_summit' ? 0.46 : 0.82,
        metalness: theme === 'bio_spire' ? 0.65 : 0.06,
        clearcoat: theme === 'bio_spire' ? 0.65 : theme === 'chelminski_summit' ? 0.38 : 0.08,
        clearcoatRoughness: theme === 'bio_spire' ? 0.14 : 0.32,
        envMapIntensity: 0.78,
      }),
    );
    const daisFloor = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(6.8, 56)), daisFloorMat);
    daisFloor.rotation.x = -Math.PI * 0.5;
    daisFloor.receiveShadow = true;
    group.add(daisFloor);

    const plinthColorByTheme: Readonly<Record<ArenaTheme, number>> = {
      bronze_ruins: 0xa6763b,
      agrarian_turnpike: 0x6b7280,
      neon_tribunal: 0xb5aba0,
      bio_spire: 0x1e293b,
      chelminski_summit: 0xb5884a,
    };
    const trimColorByTheme: Readonly<Record<ArenaTheme, number>> = {
      bronze_ruins: 0xcd7f32,
      agrarian_turnpike: 0x92400e,
      neon_tribunal: 0xc59348,
      bio_spire: 0x10b981,
      chelminski_summit: 0xf59e0b,
    };

    const plinthMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: plinthColorByTheme[theme],
        normalMap: daisPbr.normalMap,
        normalScale: new THREE.Vector2(1.08, 1.08),
        roughnessMap: daisPbr.roughnessMap,
        aoMap: daisPbr.aoMap,
        aoMapIntensity: 0.72,
        roughness: theme === 'bio_spire' ? 0.36 : 0.86,
        metalness: theme === 'bio_spire' ? 0.68 : 0.06,
        clearcoat: theme === 'bio_spire' ? 0.55 : 0.08,
        envMapIntensity: 0.75,
      }),
    );
    const daisTrimMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: trimColorByTheme[theme],
        emissive: theme === 'bio_spire' ? 0x059669 : 0x000000,
        emissiveIntensity: theme === 'bio_spire' ? 1.55 : 0.0,
        normalMap: brushedMetalPbr.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: brushedMetalPbr.roughnessMap,
        roughness: 0.22,
        metalness: 0.88,
        clearcoat: 0.78,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.85,
      }),
    );

    const upperDrum = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(7.02, 7.36, 0.28, 48)),
      plinthMat,
    );
    upperDrum.position.y = -0.15;
    upperDrum.receiveShadow = true;
    const lowerDrum = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(7.65, 8.2, 0.38, 48)),
      plinthMat,
    );
    lowerDrum.position.y = -0.44;
    lowerDrum.receiveShadow = true;

    const rimTorus = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(6.85, 0.11, 10, 56)),
      daisTrimMat,
    );
    rimTorus.rotation.x = Math.PI * 0.5;
    rimTorus.position.y = -0.01;
    group.add(upperDrum, lowerDrum, rimTorus);

    // Carved perimeter buttress blocks around the dais ring
    const buttressGeo = trackGeo(new THREE.BoxGeometry(0.75, 0.36, 0.92));
    for (let b = 0; b < 12; b += 1) {
      const ang = (b / 12) * Math.PI * 2;
      const buttress = new THREE.Mesh(buttressGeo, plinthMat);
      buttress.position.set(Math.cos(ang) * 7.22, -0.14, Math.sin(ang) * 7.22);
      buttress.rotation.y = -ang;
      buttress.castShadow = true;
      buttress.receiveShadow = true;
      group.add(buttress);
    }

    // Vertex-Displaced Sculpted Surrounding Terrain with Tangent-Space Normal & Roughness Maps
    const terrainTex = trackTex(createTerrainTexture(theme));
    const terrainMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        map: terrainTex,
        normalMap: terrainPbr.normalMap,
        normalScale: new THREE.Vector2(1.12, 1.12),
        roughnessMap: terrainPbr.roughnessMap,
        aoMap: terrainPbr.aoMap,
        aoMapIntensity: 0.72,
        roughness: theme === 'bio_spire' ? 0.38 : 0.9,
        metalness: theme === 'bio_spire' ? 0.55 : 0.03,
        clearcoat: theme === 'bio_spire' ? 0.52 : 0.0,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.72,
      }),
    );
    const sculptedTerrain = new THREE.Mesh(
      trackGeo(createSculptedTerrainGeometry(theme)),
      terrainMat,
    );
    sculptedTerrain.receiveShadow = true;
    group.add(sculptedTerrain);

    // Helper for X-legged tripod flaming braziers (inspired by inspiration1-5.png!)
    const standMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2a2723,
        normalMap: brushedMetalPbr.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: brushedMetalPbr.roughnessMap,
        roughness: 0.36,
        metalness: 0.84,
        envMapIntensity: 1.55,
      }),
    );
    const emberMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.flameCore,
        emissive: pal.flameOuter,
        emissiveIntensity: 2.65,
        roughness: 0.3,
      }),
    );
    const legGeo = trackGeo(new THREE.CylinderGeometry(0.038, 0.044, 1.42, 6));
    const bowlGeo = trackGeo(new THREE.ConeGeometry(0.48, 0.34, 12));
    const coalGeo = trackGeo(new THREE.SphereGeometry(0.33, 10, 8));
    const flamePlaneGeo = trackGeo(new THREE.PlaneGeometry(0.92, 1.38));

    const addBrazier = (x: number, z: number, scale = 1.0, baseY = 0): void => {
      const bGroup = new THREE.Group();
      bGroup.position.set(x, baseY, z);
      bGroup.scale.setScalar(scale);

      addContactShadow(bGroup, 0, 0, 0.78, 0.72, trackMat, 0.02);

      for (let l = 0; l < 3; l += 1) {
        const leg = new THREE.Mesh(legGeo, standMat);
        const a = (l / 3) * Math.PI * 2;
        leg.position.set(Math.cos(a) * 0.2, 0.64, Math.sin(a) * 0.2);
        leg.rotation.z = Math.cos(a) * 0.32;
        leg.rotation.x = -Math.sin(a) * 0.32;
        leg.castShadow = true;
        bGroup.add(leg);
      }

      const bowl = new THREE.Mesh(bowlGeo, standMat);
      bowl.rotation.x = Math.PI;
      bowl.position.y = 1.26;
      bowl.castShadow = true;
      bGroup.add(bowl);

      const coals = new THREE.Mesh(coalGeo, emberMat);
      coals.position.y = 1.34;
      coals.scale.set(1, 0.42, 1);
      bGroup.add(coals);

      const flameTime = { value: 0 };
      const flameMat = trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FLAME_VERT,
          fragmentShader: FLAME_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: {
            uTime: flameTime,
            uCoreColor: { value: new THREE.Color(pal.flameCore) },
            uOuterColor: { value: new THREE.Color(pal.flameOuter) },
          },
        }),
      );

      for (let p = 0; p < 2; p += 1) {
        const fMesh = new THREE.Mesh(flamePlaneGeo, flameMat);
        fMesh.position.y = 1.92;
        fMesh.rotation.y = p * Math.PI * 0.5;
        bGroup.add(fMesh);
      }

      const light = new THREE.PointLight(pal.flameOuter, 2.3 * scale, 12 * scale);
      light.position.set(x, baseY + 2.15 * scale, z);
      group.add(bGroup, light);

      braziers.push({
        light,
        baseIntensity: 2.3 * scale,
        flameUniformTime: flameTime,
        phase: Math.random() * 10,
      });
    };

    // Helper for Drifting 3D Volumetric-Style Cloud / Haze Bands
    const addCloudRing = (
      radius: number,
      baseY: number,
      clusterCount: number,
      puffScale: number,
      colorHex: number,
      opacity: number,
      speedY: number,
    ): void => {
      const bandGroup = new THREE.Group();
      bandGroup.position.y = baseY;
      const cloudMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: colorHex,
          roughness: 0.92,
          metalness: 0.0,
          transparent: true,
          opacity,
          depthWrite: false,
          envMapIntensity: 0.45,
        }),
      );
      enhanceMaterialSssFresnel(cloudMat, {
        sssColor: colorHex,
        sssStrength: 0.28,
        sssPower: 2.6,
        fresnelColor: 0xffffff,
        fresnelStrength: 0.14,
        fresnelPower: 3.4,
      });
      const puffGeo = trackGeo(new THREE.DodecahedronGeometry(1.0, 1));

      for (let c = 0; c < clusterCount; c += 1) {
        const ang = (c / clusterCount) * Math.PI * 2 + (c % 3) * 0.11;
        const r = radius + ((c * 17) % 7) - 3;
        const cluster = new THREE.Group();
        cluster.position.set(Math.cos(ang) * r, ((c * 13) % 5) * 0.22, Math.sin(ang) * r);
        cluster.rotation.y = -ang;

        for (let p = -1; p <= 1; p += 1) {
          const puff = new THREE.Mesh(puffGeo, cloudMat);
          const s = puffScale * (p === 0 ? 1.28 : 0.88);
          puff.scale.set(s * 1.65, s * 0.68, s * 1.05);
          puff.position.set(p * puffScale * 1.1, p === 0 ? 0.18 * puffScale : 0, (p % 2) * 0.3);
          cluster.add(puff);
        }
        bandGroup.add(cluster);
      }

      group.add(bandGroup);
      cloudBands.push({
        group: bandGroup,
        speedY,
        bobAmp: 0.22,
        baseY,
        phase: radius * 0.3,
      });
    };

    // Helper for Soft Additive Volumetric Sun God-Ray Shafts sweeping diagonally across the arena background
    const godRayPlaneGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
    const addGodRayShafts = (
      colorHex: number,
      intensity: number,
      shaftSpecs: readonly [number, number, number, number, number, number][],
    ): void => {
      const rayMat = trackMat(
        new THREE.ShaderMaterial({
          vertexShader: GOD_RAY_VERT,
          fragmentShader: GOD_RAY_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: {
            uTime: godRayUniformTime,
            uRayColor: { value: new THREE.Color(colorHex) },
            uIntensity: { value: intensity },
          },
        }),
      );

      for (const [rx, ry, rz, rw, rh, rotY] of shaftSpecs) {
        const beamGroup = new THREE.Group();
        beamGroup.position.set(rx, ry, rz);
        // Diagonal golden-hour sun slant from upper-left (-X/+Y) down toward lower-right (+X)
        beamGroup.rotation.z = -0.44;
        beamGroup.rotation.x = 0.14;
        beamGroup.rotation.y = rotY;

        for (const crossAngle of [0, 0.52]) {
          const ribbon = new THREE.Mesh(godRayPlaneGeo, rayMat);
          ribbon.scale.set(rw, rh, 1);
          ribbon.rotation.y = crossAngle;
          beamGroup.add(ribbon);
        }
        group.add(beamGroup);
      }
    };

    // 3. Bespoke Multi-Layered Dioramas per Arena Theme
    let particleMode: AmbientParticleField['mode'] = 'embers';
    let particleColor = 0xfef08a;
    let particleSize = 0.22;

    switch (theme) {
      case 'bronze_ruins': {
        particleMode = 'embers';
        particleColor = 0xffb74d;
        particleSize = 0.22;

        const masonryPbr = getPbrMaterialTextures('sandstone_masonry');
        const desertPbr = getPbrMaterialTextures('desert_terrain');

        const sandstoneMat = trackMat(
          new THREE.MeshStandardMaterial({
            map: masonryPbr.map,
            color: 0xe6bc82,
            normalMap: masonryPbr.normalMap,
            normalScale: new THREE.Vector2(1.28, 1.28),
            roughnessMap: masonryPbr.roughnessMap,
            roughness: 0.84,
            metalness: 0.05,
            envMapIntensity: 1.2,
          }),
        );
        const darkStoneMat = trackMat(
          new THREE.MeshStandardMaterial({
            map: masonryPbr.map,
            color: 0xb6844b,
            normalMap: masonryPbr.normalMap,
            normalScale: new THREE.Vector2(1.35, 1.35),
            roughnessMap: masonryPbr.roughnessMap,
            roughness: 0.88,
            metalness: 0.06,
            envMapIntensity: 1.12,
          }),
        );
        const bronzeInlayMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0xd98836,
            normalMap: brushedMetalPbr.normalMap,
            normalScale: new THREE.Vector2(0.55, 0.55),
            roughnessMap: brushedMetalPbr.roughnessMap,
            roughness: 0.2,
            metalness: 0.92,
            clearcoat: 0.78,
            clearcoatRoughness: 0.14,
            envMapIntensity: 1.95,
          }),
        );
        const mesaMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xb56d36,
            normalMap: desertPbr.normalMap,
            normalScale: new THREE.Vector2(1.15, 1.15),
            roughnessMap: desertPbr.roughnessMap,
            roughness: 0.92,
            metalness: 0.02,
            envMapIntensity: 0.95,
          }),
        );

        // Inlaid gleaming bronze rings on the sandstone amphitheater dais + curved stone seating tiers
        const innerBronzeRing = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(4.85, 0.065, 8, 56)),
          bronzeInlayMat,
        );
        innerBronzeRing.rotation.x = Math.PI * 0.5;
        innerBronzeRing.position.y = 0.015;
        group.add(innerBronzeRing);

        const stepBenchGeo = trackGeo(new THREE.BoxGeometry(2.35, 0.42, 0.72));
        for (let s = 0; s < 7; s += 1) {
          const ang = -Math.PI * 0.85 + (s / 6) * Math.PI * 0.7;
          const tier1 = new THREE.Mesh(stepBenchGeo, sandstoneMat);
          tier1.position.set(Math.cos(ang) * 7.6, 0.2, Math.sin(ang) * 7.6);
          tier1.lookAt(0, 0.2, 0);
          tier1.castShadow = true;
          tier1.receiveShadow = true;
          const tier2 = new THREE.Mesh(stepBenchGeo, darkStoneMat);
          tier2.position.set(Math.cos(ang) * 8.35, 0.56, Math.sin(ang) * 8.35);
          tier2.lookAt(0, 0.56, 0);
          tier2.castShadow = true;
          group.add(tier1, tier2);
          addContactShadow(
            group,
            Math.cos(ang) * 7.85,
            Math.sin(ang) * 7.85,
            1.45,
            0.55,
            trackMat,
            0.02,
          );
        }

        // Weathered Multi-Block Ruined Aqueduct Arches curving across background!
        const aqueductGroup = new THREE.Group();
        aqueductGroup.position.set(-0.6, -0.35, -11.4);
        aqueductGroup.rotation.y = 0.08;

        const pierGeo = trackGeo(new THREE.BoxGeometry(1.18, 5.2, 1.32));
        const capSlabGeo = trackGeo(new THREE.BoxGeometry(1.52, 0.34, 1.56));
        const voussoirGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.62, 1.24));
        const deckBlockGeo = trackGeo(new THREE.BoxGeometry(4.2, 0.62, 1.38));

        const pierXs: readonly number[] = [-8.4, -4.2, 0.0, 4.2, 8.4];
        for (let p = 0; p < pierXs.length; p += 1) {
          const px = pierXs[p] ?? 0;
          // Rightmost pier partially collapsed!
          const pierHScale = p === 4 ? 0.58 : 1.0;
          const pier = new THREE.Mesh(pierGeo, p % 2 === 0 ? sandstoneMat : darkStoneMat);
          pier.scale.y = pierHScale;
          pier.position.set(px, 2.6 * pierHScale, 0);
          pier.castShadow = true;
          aqueductGroup.add(pier);
          addContactShadow(aqueductGroup, px, 0, 1.55, 0.72, trackMat, 0.04);

          if (p < 4) {
            const cap = new THREE.Mesh(capSlabGeo, darkStoneMat);
            cap.position.set(px, 5.28, 0);
            aqueductGroup.add(cap);
          }
        }

        // Multi-block stone arch spans (spans 0, 1, 2 intact; span 3 shattered mid-arch!)
        for (let span = 0; span < 4; span += 1) {
          const centerX = -6.3 + span * 4.2;
          const maxSeg = span === 3 ? 3 : 7;
          for (let v = 0; v < maxSeg; v += 1) {
            const frac = (v + 0.5) / 7;
            const archAng = Math.PI * (1 - frac);
            const vx = centerX + Math.cos(archAng) * 1.68;
            const vy = 4.95 + Math.sin(archAng) * 1.48;
            const voussoir = new THREE.Mesh(
              voussoirGeo,
              (v + span) % 2 === 0 ? sandstoneMat : darkStoneMat,
            );
            voussoir.position.set(vx, vy, 0);
            voussoir.rotation.z = archAng - Math.PI * 0.5;
            voussoir.castShadow = true;
            aqueductGroup.add(voussoir);
          }
          if (span < 3) {
            const topWaterChannel = new THREE.Mesh(deckBlockGeo, sandstoneMat);
            topWaterChannel.position.set(centerX, 6.72, 0);
            topWaterChannel.castShadow = true;
            aqueductGroup.add(topWaterChannel);
          }
        }
        group.add(aqueductGroup);

        // Fallen Broken Column Rubble & Cracked Drums around the ruins!
        const drumGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.48, 1.45, 14));
        const rubbleSpecs: readonly [number, number, number, number, number][] = [
          [-5.4, 0.36, -5.2, 1.48, 0.52],
          [-4.2, 0.32, -5.8, 1.62, -0.35],
          [5.6, 0.38, -5.4, 1.52, 0.85],
          [6.9, 0.48, -7.8, 0.18, 0.0],
        ];
        for (const [rx, ry, rz, rotZ, rotY] of rubbleSpecs) {
          const drum = new THREE.Mesh(drumGeo, sandstoneMat);
          drum.position.set(rx, ry, rz);
          drum.rotation.z = rotZ;
          drum.rotation.y = rotY;
          drum.castShadow = true;
          drum.receiveShadow = true;
          group.add(drum);
          addContactShadow(group, rx, rz, 1.15, 0.68, trackMat, 0.02);
        }

        // Desert Rock Outcrops + Distant Stepped Desert Mesas
        const rockGeo = trackGeo(new THREE.DodecahedronGeometry(0.65, 0));
        for (const [ox, oz, os] of [
          [-6.4, -3.6, 1.25],
          [6.6, -3.2, 1.1],
          [-7.5, 1.8, 0.95],
          [7.4, 1.6, 1.05],
          [1.8, -9.2, 1.45],
        ] satisfies readonly [number, number, number][]) {
          const rock = new THREE.Mesh(rockGeo, darkStoneMat);
          rock.position.set(ox, 0.22 * os, oz);
          rock.scale.set(os * 1.3, os * 0.85, os);
          rock.rotation.y = ox;
          rock.castShadow = true;
          group.add(rock);
          addContactShadow(group, ox, oz, 1.12 * os, 0.68, trackMat, 0.02);
        }

        const mesaBaseGeo = trackGeo(new THREE.CylinderGeometry(3.4, 5.8, 6.2, 9));
        const mesaCapGeo = trackGeo(new THREE.CylinderGeometry(2.6, 3.3, 2.4, 9));
        for (const [mx, mz, ms] of [
          [-18, -28, 1.25],
          [4, -34, 1.55],
          [21, -26, 1.3],
        ] satisfies readonly [number, number, number][]) {
          const mGroup = new THREE.Group();
          mGroup.position.set(mx, -0.5, mz);
          mGroup.scale.setScalar(ms);
          const mBase = new THREE.Mesh(mesaBaseGeo, mesaMat);
          mBase.position.y = 3.1;
          const mCap = new THREE.Mesh(mesaCapGeo, darkStoneMat);
          mCap.position.y = 7.2;
          mGroup.add(mBase, mCap);
          group.add(mGroup);
        }

        addWater(
          createReflectingWaterPool({
            geometry: new THREE.RingGeometry(6.8, 9.6, 48),
            position: [0, -0.22, 0],
            mirrorTint: 0x6ea8b0,
            deepColor: 0x155e63,
            shallowColor: 0x3ba39e,
            opacity: 0.56,
            waveSpeed: 0.55,
            waveScale: 0.75,
            foamStrength: 0.38,
          }),
        );

        addCloudRing(38, 11.5, 12, 2.4, 0xfff7ed, 0.45, 0.014);
        addGodRayShafts(0xffdca0, 0.09, [
          [-5.6, 6.2, -9.4, 4.6, 15.5, 0.12],
          [-1.2, 6.6, -10.2, 5.2, 16.5, -0.06],
          [3.6, 5.8, -9.6, 4.2, 14.8, -0.18],
        ]);
        addBrazier(-4.6, -6.1, 1.08);
        addBrazier(4.8, -6.1, 1.08);
        addBrazier(-6.2, -1.8, 0.95);
        break;
      }

      case 'agrarian_turnpike': {
        particleMode = 'dusk_motes';
        particleColor = 0xfde68a;
        particleSize = 0.2;

        const asphaltPbr = getPbrMaterialTextures('weathered_asphalt');
        const darkWoodPbr = getPbrMaterialTextures('dark_wood');
        const foliagePbr = getPbrMaterialTextures('ginkgo_foliage');

        const concreteMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x7c8492,
            normalMap: asphaltPbr.normalMap,
            normalScale: new THREE.Vector2(1.15, 1.15),
            roughnessMap: asphaltPbr.roughnessMap,
            roughness: 0.84,
            metalness: 0.08,
            envMapIntensity: 1.12,
          }),
        );
        const rustedSteelMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x7a422b,
            normalMap: brushedMetalPbr.normalMap,
            normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap: brushedMetalPbr.roughnessMap,
            roughness: 0.48,
            metalness: 0.82,
            envMapIntensity: 1.5,
          }),
        );
        const timberMat = trackMat(
          new THREE.MeshStandardMaterial({
            map: darkWoodPbr.map,
            color: 0x9c724b,
            normalMap: darkWoodPbr.normalMap,
            normalScale: new THREE.Vector2(1.2, 1.2),
            roughnessMap: darkWoodPbr.roughnessMap,
            roughness: 0.86,
            envMapIntensity: 0.95,
          }),
        );
        const sodiumBulbMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xffe49e,
            emissive: 0xffb703,
            emissiveIntensity: 2.85,
            roughness: 0.15,
          }),
        );
        const sodiumConeMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xf59e0b,
            transparent: true,
            opacity: 0.18,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        const barnRedMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x882020,
            normalMap: darkWoodPbr.normalMap,
            normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap: darkWoodPbr.roughnessMap,
            roughness: 0.78,
            envMapIntensity: 1.05,
          }),
        );
        const siloMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0xa0aec0,
            normalMap: brushedMetalPbr.normalMap,
            normalScale: new THREE.Vector2(0.65, 0.65),
            roughnessMap: brushedMetalPbr.roughnessMap,
            roughness: 0.34,
            metalness: 0.68,
            clearcoat: 0.48,
            envMapIntensity: 1.6,
          }),
        );
        const redStarBeaconMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xff2a2a,
            emissive: 0xdc2626,
            emissiveIntensity: 3.1,
            roughness: 0.18,
          }),
        );
        const wheatStalkMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xeab308,
            normalMap: foliagePbr.normalMap,
            normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap: foliagePbr.roughnessMap,
            roughness: 0.78,
            envMapIntensity: 1.08,
          }),
        );

        // Concrete Overpass Bridge Deck Wings + Rusted Steel I-Beam Girders & Support Piers!
        const wingDeckGeo = trackGeo(new THREE.BoxGeometry(16, 0.52, 9.2));
        const girderGeo = trackGeo(new THREE.BoxGeometry(40, 0.68, 0.34));
        const pierColGeo = trackGeo(new THREE.CylinderGeometry(0.62, 0.72, 3.6, 12));
        const curbGeo = trackGeo(new THREE.BoxGeometry(38, 0.34, 0.42));

        for (const side of [-1, 1]) {
          const deckWing = new THREE.Mesh(wingDeckGeo, concreteMat);
          deckWing.position.set(side * 13.8, -0.27, -0.4);
          deckWing.receiveShadow = true;
          group.add(deckWing);

          // Rusted steel girders running beneath the overpass span
          const girder = new THREE.Mesh(girderGeo, rustedSteelMat);
          girder.position.set(0, -0.86, -0.4 + side * 4.1);
          group.add(girder);
        }

        // Concrete overpass bridge piers beneath the deck
        for (const px of [-11.5, 11.5]) {
          for (const pz of [-3.6, 2.8]) {
            const pier = new THREE.Mesh(pierColGeo, concreteMat);
            pier.position.set(px, -2.3, pz);
            group.add(pier);
          }
        }

        const backCurb = new THREE.Mesh(curbGeo, concreteMat);
        backCurb.position.set(0, 0.16, -5.2);
        backCurb.castShadow = true;
        backCurb.receiveShadow = true;
        group.add(backCurb);

        // Wooden Guardrails lining the turnpike overpass edge!
        const postGeo = trackGeo(new THREE.BoxGeometry(0.2, 1.18, 0.2));
        const plankGeo = trackGeo(new THREE.BoxGeometry(3.3, 0.18, 0.08));
        for (let seg = -4; seg <= 3; seg += 1) {
          const gx = seg * 3.2;
          const post = new THREE.Mesh(postGeo, timberMat);
          post.position.set(gx, 0.58, -5.55);
          post.castShadow = true;
          group.add(post);
          addContactShadow(group, gx, -5.45, 0.58, 0.56, trackMat, 0.02);

          for (const py of [0.52, 0.92]) {
            const plank = new THREE.Mesh(plankGeo, timberMat);
            plank.position.set(gx + 1.6, py, -5.45);
            plank.castShadow = true;
            group.add(plank);
          }
        }

        // Glowing Warm Sodium Highway Lamps along the overpass!
        const lampPoleGeo = trackGeo(new THREE.CylinderGeometry(0.1, 0.15, 5.4, 10));
        const lampArmGeo = trackGeo(new THREE.CylinderGeometry(0.07, 0.09, 2.1, 8));
        const cobraHeadGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.18, 0.78));
        const lightConeGeo = trackGeo(new THREE.ConeGeometry(2.1, 4.9, 18, 1, true));

        for (const lx of [-7.4, 0.2, 7.8]) {
          const lampGroup = new THREE.Group();
          lampGroup.position.set(lx, 0, -5.65);

          const pole = new THREE.Mesh(lampPoleGeo, rustedSteelMat);
          pole.position.y = 2.7;
          pole.castShadow = true;

          const arm = new THREE.Mesh(lampArmGeo, rustedSteelMat);
          arm.position.set(0, 5.35, 0.88);
          arm.rotation.x = Math.PI * 0.42;

          const fixture = new THREE.Mesh(cobraHeadGeo, rustedSteelMat);
          fixture.position.set(0, 5.52, 1.85);

          const bulb = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(0.32, 0.08, 0.52)),
            sodiumBulbMat,
          );
          bulb.position.set(0, 5.42, 1.85);

          const haloCone = new THREE.Mesh(lightConeGeo, sodiumConeMat);
          haloCone.position.set(0, 2.95, 1.85);

          lampGroup.add(pole, arm, fixture, bulb, haloCone);
          addContactShadow(lampGroup, 0, 0.2, 0.88, 0.68, trackMat, 0.02);
          group.add(lampGroup);

          if (lx === 0.2) {
            const sodiumLight = new THREE.PointLight(0xffb74d, 2.1, 14);
            sodiumLight.position.set(lx, 5.1, -3.8);
            group.add(sodiumLight);
          }
        }

        // Golden Wheat Sheaf Clusters along the rolling roadside hills
        const wheatConeGeo = trackGeo(new THREE.ConeGeometry(0.32, 1.25, 6));
        for (let w = 0; w < 22; w += 1) {
          const wx = -14 + ((w * 37) % 29);
          const wz = -7.6 - ((w * 19) % 11);
          const sheaf = new THREE.Mesh(wheatConeGeo, wheatStalkMat);
          sheaf.position.set(wx, 0.3, wz);
          sheaf.rotation.z = ((w % 5) - 2) * 0.08;
          group.add(sheaf);
        }

        // Red-Star Soviet-Style Collective Barn & Twin Grain Silo Silhouette in the Distance!
        const kolkhozGroup = new THREE.Group();
        kolkhozGroup.position.set(7.2, 0.65, -22.5);
        kolkhozGroup.rotation.y = -0.24;

        const barnHall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 3.6, 4.4)), barnRedMat);
        barnHall.position.y = 1.8;
        const barnRoof = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(2.6, 2.6, 7.0, 3)),
          rustedSteelMat,
        );
        barnRoof.rotation.z = Math.PI * 0.5;
        barnRoof.rotation.x = Math.PI;
        barnRoof.position.y = 4.35;
        kolkhozGroup.add(barnHall, barnRoof);

        // Twin tall grain silos with domes flanking the Soviet barn
        const siloCylGeo = trackGeo(new THREE.CylinderGeometry(1.15, 1.2, 6.8, 16));
        const siloDomeGeo = trackGeo(
          new THREE.SphereGeometry(1.16, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
        );
        for (const sx of [-4.6, -6.9]) {
          const silo = new THREE.Mesh(siloCylGeo, siloMat);
          silo.position.set(sx, 3.4, 0.4);
          const dome = new THREE.Mesh(siloDomeGeo, rustedSteelMat);
          dome.position.set(sx, 6.8, 0.4);
          kolkhozGroup.add(silo, dome);
        }

        // Glowing Soviet Red Star Beacon atop the tall silo spire!
        const starMast = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 1.6, 6)),
          rustedSteelMat,
        );
        starMast.position.set(-4.6, 8.4, 0.4);
        const starGeo = trackGeo(
          new THREE.ExtrudeGeometry(createFivePointStarShape(0.82, 0.34), {
            depth: 0.22,
            bevelEnabled: false,
          }),
        );
        starGeo.center();
        const redStar = new THREE.Mesh(starGeo, redStarBeaconMat);
        redStar.position.set(-4.6, 9.4, 0.4);
        kolkhozGroup.add(starMast, redStar);
        group.add(kolkhozGroup);

        addWater(
          createReflectingWaterPool({
            geometry: new THREE.PlaneGeometry(5.6, 3.2),
            position: [-9.2, -0.01, -1.6],
            mirrorTint: 0x8f8272,
            deepColor: 0x262930,
            shallowColor: 0x5c5346,
            opacity: 0.44,
            waveSpeed: 0.45,
            waveScale: 1.1,
            foamStrength: 0.16,
          }),
        );
        addWater(
          createReflectingWaterPool({
            geometry: new THREE.PlaneGeometry(5.2, 2.8),
            position: [9.2, -0.01, -1.2],
            mirrorTint: 0x8f8272,
            deepColor: 0x262930,
            shallowColor: 0x5c5346,
            opacity: 0.44,
            waveSpeed: 0.42,
            waveScale: 1.15,
            foamStrength: 0.16,
          }),
        );

        // Drifting golden-hour dusk haze bands + Sunset Volumetric God-Ray Shafts
        addCloudRing(24, 1.6, 14, 1.9, 0xfcd39b, 0.24, 0.018);
        addCloudRing(38, 8.5, 10, 2.5, 0xfdba74, 0.32, -0.012);
        addGodRayShafts(0xffb563, 0.1, [
          [-6.4, 5.8, -8.8, 5.0, 15.8, 0.14],
          [-0.8, 6.2, -11.4, 5.6, 16.8, -0.04],
          [5.2, 5.6, -13.2, 4.8, 15.4, -0.16],
        ]);
        break;
      }

      case 'neon_tribunal': {
        // Act 3: Sunlit Late-Afternoon University of Tokyo (Todai) Hongo Campus Courtyard!
        particleMode = 'ginkgo_leaves';
        particleColor = 0xffffff;
        particleSize = 0.34;

        const todaiBrickTex = trackTex(createTodaiBrickTexture());
        const yasudaClockTex = trackTex(createYasudaClockTexture());
        const redBrickPbr = getPbrMaterialTextures('red_brick');
        const marblePbr = getPbrMaterialTextures('imperial_marble');
        const lacquerPbr = getPbrMaterialTextures('akamon_lacquer');
        const slatePbr = getPbrMaterialTextures('wet_slate_steel');
        const woodPbr = getPbrMaterialTextures('dark_wood');
        const obsGoldPbr = getPbrMaterialTextures('obsidian_gold');
        const foliagePbr = getPbrMaterialTextures('ginkgo_foliage');

        const redBrickMat = trackMat(
          new THREE.MeshStandardMaterial({
            map: todaiBrickTex,
            normalMap: redBrickPbr.normalMap,
            normalScale: new THREE.Vector2(1.32, 1.32),
            roughnessMap: redBrickPbr.roughnessMap,
            roughness: 0.78,
            metalness: 0.06,
            envMapIntensity: 1.2,
          }),
        );
        const limestoneMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0xe7dfd3,
            normalMap: marblePbr.normalMap,
            normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap: marblePbr.roughnessMap,
            roughness: 0.48,
            metalness: 0.06,
            clearcoat: 0.35,
            clearcoatRoughness: 0.28,
            envMapIntensity: 1.35,
          }),
        );
        const graniteStepMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0xc8bfb3,
            normalMap: marblePbr.normalMap,
            normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap: marblePbr.roughnessMap,
            roughness: 0.54,
            metalness: 0.08,
            clearcoat: 0.32,
            envMapIntensity: 1.3,
          }),
        );
        const archedWindowMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0x3b2f2a,
            emissive: 0xd97706,
            emissiveIntensity: 0.88,
            roughness: 0.12,
            metalness: 0.65,
            clearcoat: 0.95,
            clearcoatRoughness: 0.06,
            envMapIntensity: 1.95,
          }),
        );
        const clockFaceMat = trackMat(
          new THREE.MeshStandardMaterial({
            map: yasudaClockTex,
            emissive: 0xfde68a,
            emissiveMap: yasudaClockTex,
            emissiveIntensity: 1.48,
            roughness: 0.2,
          }),
        );
        const akamonCrimsonMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            map: lacquerPbr.map,
            color: 0xd92626,
            emissive: 0x3b0606,
            emissiveIntensity: 0.22,
            normalMap: lacquerPbr.normalMap,
            normalScale: new THREE.Vector2(0.75, 0.75),
            roughnessMap: lacquerPbr.roughnessMap,
            roughness: 0.2,
            metalness: 0.16,
            clearcoat: 0.92,
            clearcoatRoughness: 0.09,
            envMapIntensity: 1.8,
          }),
        );
        const kawaraTileMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0x222831,
            normalMap: slatePbr.normalMap,
            normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap: slatePbr.roughnessMap,
            roughness: 0.34,
            metalness: 0.38,
            clearcoat: 0.62,
            clearcoatRoughness: 0.18,
            envMapIntensity: 1.6,
          }),
        );
        const darkTimberMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x3b261a,
            normalMap: woodPbr.normalMap,
            normalScale: new THREE.Vector2(1.15, 1.15),
            roughnessMap: woodPbr.roughnessMap,
            roughness: 0.82,
            envMapIntensity: 0.95,
          }),
        );
        const shikkuiPlasterMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xf5f0e6,
            normalMap: marblePbr.normalMap,
            normalScale: new THREE.Vector2(0.35, 0.35),
            roughness: 0.74,
            envMapIntensity: 1.05,
          }),
        );
        const goldHardwareMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0xf59e0b,
            emissive: 0x78350f,
            emissiveIntensity: 0.45,
            normalMap: obsGoldPbr.normalMap,
            normalScale: new THREE.Vector2(0.65, 0.65),
            roughnessMap: obsGoldPbr.roughnessMap,
            roughness: 0.18,
            metalness: 0.94,
            clearcoat: 0.82,
            envMapIntensity: 2.05,
          }),
        );
        const ginkgoBarkMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x423024,
            normalMap: woodPbr.normalMap,
            normalScale: new THREE.Vector2(1.25, 1.25),
            roughnessMap: woodPbr.roughnessMap,
            roughness: 0.88,
            envMapIntensity: 0.9,
          }),
        );
        const ginkgoGoldBrightMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xeab308,
            emissive: 0x713f12,
            emissiveIntensity: 0.14,
            normalMap: foliagePbr.normalMap,
            normalScale: new THREE.Vector2(1.15, 1.15),
            roughnessMap: foliagePbr.roughnessMap,
            roughness: 0.72,
            envMapIntensity: 0.85,
          }),
        );
        enhanceMaterialSssFresnel(ginkgoGoldBrightMat, {
          sssColor: 0xfde047,
          sssStrength: 0.34,
          sssPower: 2.8,
          fresnelColor: 0xfef08a,
          fresnelStrength: 0.16,
          fresnelPower: 3.6,
        });
        const ginkgoGoldDeepMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xca8a04,
            emissive: 0x713f12,
            emissiveIntensity: 0.1,
            normalMap: foliagePbr.normalMap,
            normalScale: new THREE.Vector2(1.15, 1.15),
            roughnessMap: foliagePbr.roughnessMap,
            roughness: 0.76,
            envMapIntensity: 0.8,
          }),
        );
        enhanceMaterialSssFresnel(ginkgoGoldDeepMat, {
          sssColor: 0xf59e0b,
          sssStrength: 0.28,
          sssPower: 2.8,
          fresnelColor: 0xfde68a,
          fresnelStrength: 0.12,
          fresnelPower: 3.8,
        });
        const castIronMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0x232a31,
            normalMap: brushedMetalPbr.normalMap,
            normalScale: new THREE.Vector2(0.8, 0.8),
            roughnessMap: brushedMetalPbr.roughnessMap,
            roughness: 0.36,
            metalness: 0.84,
            clearcoat: 0.48,
            envMapIntensity: 1.6,
          }),
        );
        const warmGlobeMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xfffbeb,
            emissive: 0xf59e0b,
            emissiveIntensity: 2.35,
            roughness: 0.16,
          }),
        );

        // 1. Yasuda Auditorium–inspired Historic Red-Brick & Limestone Gothic-Revival Clocktower Facade (center-back)
        const yasudaGroup = new THREE.Group();
        yasudaGroup.position.set(1.1, -0.18, -13.6);
        yasudaGroup.rotation.y = -0.05;

        // Wide curved/stepped auditorium red-brick wings + limestone coping
        const mainAuditorium = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(10.8, 5.4, 3.6)),
          redBrickMat,
        );
        mainAuditorium.position.set(0, 2.7, -0.6);
        mainAuditorium.castShadow = true;
        mainAuditorium.receiveShadow = true;
        yasudaGroup.add(mainAuditorium);

        const auditoriumParapet = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(11.1, 0.34, 3.84)),
          limestoneMat,
        );
        auditoriumParapet.position.set(0, 5.52, -0.6);
        yasudaGroup.add(auditoriumParapet);

        for (const side of [-1, 1]) {
          const curvedWing = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(3.8, 4.5, 3.2)),
            redBrickMat,
          );
          curvedWing.position.set(side * 6.6, 2.25, -0.1);
          curvedWing.rotation.y = side * -0.22;
          curvedWing.castShadow = true;
          yasudaGroup.add(curvedWing);

          const wingCoping = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(4.0, 0.28, 3.4)),
            limestoneMat,
          );
          wingCoping.position.set(side * 6.6, 4.62, -0.1);
          wingCoping.rotation.y = side * -0.22;
          yasudaGroup.add(wingCoping);
        }

        // Vertical Gothic-Revival limestone buttress piers & tall arched auditorium windows
        const buttressPierGeo = trackGeo(new THREE.BoxGeometry(0.36, 5.6, 0.54));
        const tallWindowGeo = trackGeo(new THREE.BoxGeometry(0.74, 2.65, 0.14));
        const windowArchCapGeo = trackGeo(
          new THREE.CylinderGeometry(0.37, 0.37, 0.16, 14, 1, false, 0, Math.PI),
        );
        for (const bx of [-4.6, -3.1, -1.8, 1.8, 3.1, 4.6]) {
          const pier = new THREE.Mesh(buttressPierGeo, limestoneMat);
          pier.position.set(bx, 2.8, 1.22);
          pier.castShadow = true;
          yasudaGroup.add(pier);
        }
        for (const wx of [-3.85, -2.45, 2.45, 3.85]) {
          const winPane = new THREE.Mesh(tallWindowGeo, archedWindowMat);
          winPane.position.set(wx, 2.95, 1.21);
          const winCap = new THREE.Mesh(windowArchCapGeo, archedWindowMat);
          winCap.rotation.x = Math.PI * 0.5;
          winCap.rotation.y = Math.PI * 0.5;
          winCap.position.set(wx, 4.28, 1.21);
          yasudaGroup.add(winPane, winCap);
        }

        // Grand 3-Arch Entrance Portico Arcade + Granite Steps
        const porticoBox = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(5.2, 2.85, 1.85)),
          redBrickMat,
        );
        porticoBox.position.set(0, 1.42, 1.55);
        porticoBox.castShadow = true;
        yasudaGroup.add(porticoBox);

        const porticoCornice = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(5.48, 0.32, 2.06)),
          limestoneMat,
        );
        porticoCornice.position.set(0, 2.98, 1.55);
        yasudaGroup.add(porticoCornice);

        const porticoArchGeo = trackGeo(new THREE.TorusGeometry(0.58, 0.13, 8, 18, Math.PI));
        const archwayRecessGeo = trackGeo(new THREE.BoxGeometry(1.06, 1.95, 0.22));
        for (const ax of [-1.55, 0, 1.55]) {
          const recess = new THREE.Mesh(archwayRecessGeo, archedWindowMat);
          recess.position.set(ax, 1.02, 2.44);
          const stoneArch = new THREE.Mesh(porticoArchGeo, limestoneMat);
          stoneArch.position.set(ax, 1.72, 2.48);
          yasudaGroup.add(recess, stoneArch);
        }

        for (let st = 0; st < 3; st += 1) {
          const stair = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(5.8 + st * 0.5, 0.18, 0.55)),
            graniteStepMat,
          );
          stair.position.set(0, 0.09 + (2 - st) * 0.14, 2.68 + st * 0.44);
          stair.receiveShadow = true;
          yasudaGroup.add(stair);
        }

        // Towering Central Yasuda Gothic-Revival Clocktower + Glowing Clock Face!
        const towerShaft = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(3.35, 10.4, 3.15)),
          redBrickMat,
        );
        towerShaft.position.set(0, 5.2, -0.2);
        towerShaft.castShadow = true;
        yasudaGroup.add(towerShaft);

        // Corner limestone Gothic pilasters & crenellated crown spires
        const cornerPilasterGeo = trackGeo(new THREE.BoxGeometry(0.38, 10.7, 0.38));
        const spireConeGeo = trackGeo(new THREE.ConeGeometry(0.28, 1.15, 6));
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const pilaster = new THREE.Mesh(cornerPilasterGeo, limestoneMat);
            pilaster.position.set(sx * 1.66, 5.35, -0.2 + sz * 1.56);
            yasudaGroup.add(pilaster);

            const pinnacle = new THREE.Mesh(spireConeGeo, limestoneMat);
            pinnacle.position.set(sx * 1.66, 11.25, -0.2 + sz * 1.56);
            yasudaGroup.add(pinnacle);
          }
        }

        // Twin vertical Gothic lancet windows below the clock face
        const lancetGeo = trackGeo(new THREE.BoxGeometry(0.48, 2.4, 0.14));
        for (const lx of [-0.58, 0.58]) {
          const lancet = new THREE.Mesh(lancetGeo, archedWindowMat);
          lancet.position.set(lx, 5.3, 1.4);
          yasudaGroup.add(lancet);
        }

        // Upper octagonal/stepped belfry lantern crown
        const belfryBelt = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(3.72, 0.36, 3.52)),
          limestoneMat,
        );
        belfryBelt.position.set(0, 10.45, -0.2);
        const belfryCrown = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(1.38, 1.56, 1.55, 8)),
          redBrickMat,
        );
        belfryCrown.position.set(0, 11.35, -0.2);
        const belfryCap = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(1.08, 1.48, 0.45, 8)),
          limestoneMat,
        );
        belfryCap.position.set(0, 12.28, -0.2);
        yasudaGroup.add(belfryBelt, belfryCrown, belfryCap);

        // Glowing Yasuda Clock Face + Carved Limestone Bezel Ring!
        const clockBezel = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(0.96, 0.12, 10, 32)),
          limestoneMat,
        );
        clockBezel.position.set(0, 8.35, 1.42);
        const clockDial = new THREE.Mesh(
          trackGeo(new THREE.CircleGeometry(0.92, 32)),
          clockFaceMat,
        );
        clockDial.position.set(0, 8.35, 1.46);
        yasudaGroup.add(clockBezel, clockDial);
        addContactShadow(yasudaGroup, 0, 2.2, 4.4, 0.65, trackMat, 0.04, 1.85);

        group.add(yasudaGroup);

        // 2. Traditional Lacquer-Crimson Akamon (Red Gate) + Dark Tiled Curved Roof & Side Guardhouses (left-rear)
        const akamonGroup = new THREE.Group();
        akamonGroup.position.set(-7.15, -0.06, -6.85);
        akamonGroup.rotation.y = 0.56;

        // Main Edo-period Yakuimon crimson timber pillars & flanking secondary posts
        const mainPillarGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.26, 3.85, 14));
        const subPillarGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.18, 3.45, 12));
        const foundationStoneGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 0.24, 12));

        for (const px of [-1.85, 1.85]) {
          const plinthStone = new THREE.Mesh(foundationStoneGeo, graniteStepMat);
          plinthStone.position.set(px, 0.12, 0);
          const pillar = new THREE.Mesh(mainPillarGeo, akamonCrimsonMat);
          pillar.position.set(px, 2.04, 0);
          pillar.castShadow = true;
          akamonGroup.add(plinthStone, pillar);
          addContactShadow(akamonGroup, px, 0, 0.95, 0.72, trackMat, 0.03);

          for (const fz of [-0.62, 0.62]) {
            const subPost = new THREE.Mesh(subPillarGeo, akamonCrimsonMat);
            subPost.position.set(px, 1.84, fz);
            subPost.castShadow = true;
            akamonGroup.add(subPost);
          }
        }

        // Heavy lacquer-crimson kabukimon lintel tie-beams & bracket frieze
        const upperBeam = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(4.85, 0.34, 0.38)),
          akamonCrimsonMat,
        );
        upperBeam.position.set(0, 3.42, 0);
        upperBeam.castShadow = true;
        const lowerLintel = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(4.4, 0.26, 0.3)),
          akamonCrimsonMat,
        );
        lowerLintel.position.set(0, 2.88, 0);
        const crossTieGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.24, 1.65));
        for (const px of [-1.85, 1.85]) {
          const crossTie = new THREE.Mesh(crossTieGeo, akamonCrimsonMat);
          crossTie.position.set(px, 3.22, 0);
          akamonGroup.add(crossTie);
        }
        akamonGroup.add(upperBeam, lowerLintel);

        // Double lacquer-crimson wooden gate doors (angled slightly open into courtyard) + golden studs
        const doorLeafGeo = trackGeo(new THREE.BoxGeometry(1.56, 2.68, 0.14));
        const studBarGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.09, 0.17));
        for (const side of [-1, 1]) {
          const doorPivot = new THREE.Group();
          doorPivot.position.set(side * 1.64, 1.42, 0);
          doorPivot.rotation.y = side * 0.38;

          const leaf = new THREE.Mesh(doorLeafGeo, akamonCrimsonMat);
          leaf.position.x = -side * 0.78;
          leaf.castShadow = true;
          doorPivot.add(leaf);

          for (const sy of [-0.82, 0, 0.82]) {
            const studStrip = new THREE.Mesh(studBarGeo, goldHardwareMat);
            studStrip.position.set(-side * 0.78, sy, 0);
            doorPivot.add(studStrip);
          }
          akamonGroup.add(doorPivot);
        }

        // Dark Kawara-Tiled Curved Gable Roof + Upturned Eaves + Onigawara Ridge Ends!
        const roofSlopeGeo = trackGeo(new THREE.BoxGeometry(5.9, 0.22, 1.58));
        for (const fz of [-1, 1]) {
          const slope = new THREE.Mesh(roofSlopeGeo, kawaraTileMat);
          slope.position.set(0, 4.18, fz * 0.66);
          slope.rotation.x = fz * 0.44;
          slope.castShadow = true;
          akamonGroup.add(slope);
        }
        // Upturned curved eave wingtips
        const eaveTipGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.18, 2.75));
        for (const side of [-1, 1]) {
          const eaveTip = new THREE.Mesh(eaveTipGeo, kawaraTileMat);
          eaveTip.position.set(side * 3.12, 4.12, 0);
          eaveTip.rotation.z = side * 0.24;
          akamonGroup.add(eaveTip);
        }
        const mainRidge = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 6.15, 10)),
          kawaraTileMat,
        );
        mainRidge.rotation.z = Math.PI * 0.5;
        mainRidge.position.set(0, 4.62, 0);
        akamonGroup.add(mainRidge);

        for (const side of [-1, 1]) {
          const onigawara = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(0.24, 0.52, 0.36)),
            kawaraTileMat,
          );
          onigawara.position.set(side * 3.08, 4.76, 0);
          const goldCrest = new THREE.Mesh(
            trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 0.26, 10)),
            goldHardwareMat,
          );
          goldCrest.rotation.z = Math.PI * 0.5;
          goldCrest.position.set(side * 3.12, 4.82, 0);
          akamonGroup.add(onigawara, goldCrest);
        }

        // Twin Wooden Side Guardhouses (Bansho) with Crimson/Timber Walls, White Plaster Lattice Windows & Tiled Roofs!
        const guardhouseWallGeo = trackGeo(new THREE.BoxGeometry(2.35, 2.45, 1.85));
        const guardhousePlasterGeo = trackGeo(new THREE.BoxGeometry(1.95, 1.05, 1.9));
        const latticeWindowGeo = trackGeo(new THREE.BoxGeometry(1.18, 0.68, 1.96));
        const guardhouseRoofGeo = trackGeo(new THREE.ConeGeometry(1.88, 1.05, 4));

        for (const side of [-1, 1]) {
          const bansho = new THREE.Group();
          bansho.position.set(side * 3.45, 0, -0.1);

          const lowerTimber = new THREE.Mesh(guardhouseWallGeo, darkTimberMat);
          lowerTimber.position.y = 1.22;
          lowerTimber.castShadow = true;

          const crimsonTrimBand = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(2.42, 0.22, 1.92)),
            akamonCrimsonMat,
          );
          crimsonTrimBand.position.y = 2.38;

          const upperPlaster = new THREE.Mesh(guardhousePlasterGeo, shikkuiPlasterMat);
          upperPlaster.position.y = 1.72;

          const latticeBay = new THREE.Mesh(latticeWindowGeo, darkTimberMat);
          latticeBay.position.y = 1.72;

          const hipRoof = new THREE.Mesh(guardhouseRoofGeo, kawaraTileMat);
          hipRoof.position.y = 2.98;
          hipRoof.rotation.y = Math.PI * 0.25;
          hipRoof.scale.set(1.15, 1, 0.92);
          hipRoof.castShadow = true;

          bansho.add(lowerTimber, upperPlaster, latticeBay, crimsonTrimBand, hipRoof);
          addContactShadow(bansho, 0, 0, 1.65, 0.68, trackMat, 0.03);
          akamonGroup.add(bansho);
        }

        group.add(akamonGroup);

        // 3. Lush Golden Autumn Ginkgo Trees (multi-cluster layered golden canopies + dark trunks)
        const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.42, 2.9, 10));
        const limbGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.19, 1.85, 8));
        const canopyClusterGeo = trackGeo(new THREE.DodecahedronGeometry(1.25, 1));
        const leafCarpetGeo = trackGeo(new THREE.CircleGeometry(1.65, 18));

        const addGinkgoTree = (tx: number, tz: number, ts: number, baseY = -0.15): void => {
          const tree = new THREE.Group();
          tree.position.set(tx, baseY, tz);
          tree.scale.setScalar(ts);

          const trunk = new THREE.Mesh(trunkGeo, ginkgoBarkMat);
          trunk.position.y = 1.45;
          trunk.castShadow = true;
          tree.add(trunk);

          for (let b = 0; b < 3; b += 1) {
            const ba = (b / 3) * Math.PI * 2 + tx * 0.3;
            const limb = new THREE.Mesh(limbGeo, ginkgoBarkMat);
            limb.position.set(Math.cos(ba) * 0.42, 2.85, Math.sin(ba) * 0.42);
            limb.rotation.z = -Math.cos(ba) * 0.48;
            limb.rotation.x = Math.sin(ba) * 0.48;
            limb.castShadow = true;
            tree.add(limb);
          }

          const clusterOffsets: readonly [number, number, number, number, boolean][] = [
            [0, 4.45, 0, 1.26, true],
            [-0.95, 3.72, 0.42, 0.96, false],
            [0.98, 3.78, -0.35, 0.98, true],
            [0.25, 3.85, 0.92, 0.92, true],
            [-0.35, 3.68, -0.88, 0.94, false],
            [-0.52, 4.92, -0.24, 0.88, true],
            [0.58, 4.86, 0.28, 0.86, false],
          ];
          for (const [cx, cy, cz, cs, bright] of clusterOffsets) {
            const puff = new THREE.Mesh(
              canopyClusterGeo,
              bright ? ginkgoGoldBrightMat : ginkgoGoldDeepMat,
            );
            puff.position.set(cx, cy, cz);
            puff.scale.set(cs * 1.14, cs * 0.92, cs * 1.08);
            puff.rotation.set(cx * 0.4, cy * 0.5, cz * 0.3);
            puff.castShadow = true;
            tree.add(puff);
          }

          const fallenCarpet = new THREE.Mesh(leafCarpetGeo, ginkgoGoldBrightMat);
          fallenCarpet.rotation.x = -Math.PI * 0.5;
          fallenCarpet.position.y = 0.04;
          tree.add(fallenCarpet);
          addContactShadow(tree, 0, 0, 2.15, 0.64, trackMat, 0.055);

          group.add(tree);
        };

        addGinkgoTree(-9.1, -1.6, 1.16, -0.18);
        addGinkgoTree(7.4, -6.4, 1.22, -0.12);
        addGinkgoTree(9.1, -1.5, 1.12, -0.2);
        addGinkgoTree(-11.2, -10.8, 1.32, 0.05);
        addGinkgoTree(10.6, -10.4, 1.28, 0.05);

        // 4. Carved Mikage Granite Courtyard Curbs & Warm Cast-Iron Campus Globe Lanterns
        const benchBlockGeo = trackGeo(new THREE.BoxGeometry(2.1, 0.44, 0.62));
        for (const [bx, bz, rotY] of [
          [-2.9, -7.55, 0.34],
          [4.8, -7.25, -0.45],
        ] satisfies readonly [number, number, number][]) {
          const bench = new THREE.Mesh(benchBlockGeo, graniteStepMat);
          bench.position.set(bx, 0.2, bz);
          bench.rotation.y = rotY;
          bench.castShadow = true;
          bench.receiveShadow = true;
          group.add(bench);
          addContactShadow(group, bx, bz, 1.35, 0.62, trackMat, 0.02, 0.68);
        }

        const lanternPostGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.14, 3.35, 10));
        const lanternGlobeGeo = trackGeo(new THREE.SphereGeometry(0.28, 14, 12));
        for (const [lx, lz] of [
          [-4.2, -6.9],
          [5.6, -5.8],
        ] satisfies readonly [number, number][]) {
          const post = new THREE.Mesh(lanternPostGeo, castIronMat);
          post.position.set(lx, 1.68, lz);
          post.castShadow = true;
          const globe = new THREE.Mesh(lanternGlobeGeo, warmGlobeMat);
          globe.position.set(lx, 3.52, lz);
          group.add(post, globe);
          addContactShadow(group, lx, lz, 0.72, 0.7, trackMat, 0.02);

          const warmLampLight = new THREE.PointLight(0xffcf70, 1.85, 12);
          warmLampLight.position.set(lx, 3.6, lz);
          group.add(warmLampLight);
        }

        // Sanshiro Pond reflecting water edge beside the golden ginkgo trees
        addWater(
          createReflectingWaterPool({
            geometry: new THREE.CircleGeometry(4.4, 36),
            position: [8.4, -0.14, -4.6],
            mirrorTint: 0x6a9a86,
            deepColor: 0x164236,
            shallowColor: 0x3f7a61,
            opacity: 0.52,
            waveSpeed: 0.48,
            waveScale: 0.9,
            foamStrength: 0.24,
          }),
        );

        addCloudRing(36, 11.4, 12, 2.5, 0xfff8eb, 0.46, 0.012);
        addGodRayShafts(0xffe4a3, 0.095, [
          [-5.4, 5.8, -8.2, 4.4, 15.2, 0.16],
          [-0.4, 6.5, -10.6, 5.0, 16.4, -0.05],
          [4.8, 5.9, -8.8, 4.2, 14.8, -0.18],
        ]);
        break;
      }

      case 'bio_spire': {
        particleMode = 'rain_spores';
        particleColor = 0x6ee7b7;
        particleSize = 0.18;

        const wetSlatePbr = getPbrMaterialTextures('wet_slate_steel');

        const slateSteelMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0x243247,
            normalMap: wetSlatePbr.normalMap,
            normalScale: new THREE.Vector2(1.15, 1.15),
            roughnessMap: wetSlatePbr.roughnessMap,
            roughness: 0.24,
            metalness: 0.88,
            clearcoat: 0.88,
            clearcoatRoughness: 0.09,
            envMapIntensity: 1.85,
          }),
        );
        const darkTrussMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0x111a2e,
            normalMap: brushedMetalPbr.normalMap,
            normalScale: new THREE.Vector2(0.9, 0.9),
            roughnessMap: brushedMetalPbr.roughnessMap,
            roughness: 0.34,
            metalness: 0.88,
            clearcoat: 0.65,
            envMapIntensity: 1.65,
          }),
        );
        const emeraldBioMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x34d399,
            emissive: 0x10b981,
            emissiveIntensity: 1.55,
            roughness: 0.2,
          }),
        );
        enhanceMaterialSssFresnel(emeraldBioMat, {
          sssColor: 0x6ee7b7,
          sssStrength: 0.35,
          sssPower: 2.2,
          fresnelColor: 0xa7f3d0,
          fresnelStrength: 0.24,
          fresnelPower: 3.0,
        });
        const cyanHoloMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x06b6d4,
            emissiveIntensity: 2.65,
            roughness: 0.15,
          }),
        );
        const tankGlassMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0x6ee7b7,
            transparent: true,
            opacity: 0.34,
            roughness: 0.06,
            metalness: 0.1,
            clearcoat: 1.0,
            clearcoatRoughness: 0.04,
            envMapIntensity: 2.1,
            depthWrite: false,
          }),
        );

        // Stepped Lab Rooftop Catwalk Safety Railings
        const railPostGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 1.15, 8));
        const railPipeGeo = trackGeo(new THREE.BoxGeometry(2.4, 0.06, 0.06));
        for (let r = 0; r < 8; r += 1) {
          const ang = -Math.PI * 0.86 + (r / 7) * Math.PI * 0.72;
          const rx = Math.cos(ang) * 7.25;
          const rz = Math.sin(ang) * 7.25;
          const post = new THREE.Mesh(railPostGeo, slateSteelMat);
          post.position.set(rx, 0.58, rz);
          group.add(post);

          if (r < 7) {
            const nextAng = -Math.PI * 0.86 + ((r + 1) / 7) * Math.PI * 0.72;
            const mx = (rx + Math.cos(nextAng) * 7.25) * 0.5;
            const mz = (rz + Math.sin(nextAng) * 7.25) * 0.5;
            const bar = new THREE.Mesh(railPipeGeo, slateSteelMat);
            bar.position.set(mx, 1.05, mz);
            bar.lookAt(0, 1.05, 0);
            group.add(bar);
          }
        }

        // Giant Slowly Rotating Glowing Cyan/Emerald Double-Helix DNA Hologram Centerpiece!
        const dnaBasePedestal = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(1.75, 2.15, 0.65, 24)),
          slateSteelMat,
        );
        dnaBasePedestal.position.set(0.2, 0.25, -9.6);
        const dnaEmitterRing = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(1.65, 0.08, 10, 36)),
          cyanHoloMat,
        );
        dnaEmitterRing.rotation.x = Math.PI * 0.5;
        dnaEmitterRing.position.set(0.2, 0.62, -9.6);
        group.add(dnaBasePedestal, dnaEmitterRing);
        addContactShadow(group, 0.2, -9.6, 2.65, 0.76, trackMat, 0.02);

        const dnaHelixGroup = new THREE.Group();
        dnaHelixGroup.position.set(0.2, 4.35, -9.6);
        const dnaSphereGeo = trackGeo(new THREE.SphereGeometry(0.18, 12, 10));
        const dnaBondGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 2.25, 8));
        const dnaRungs = 22;
        const dnaHeight = 6.8;

        for (let i = 0; i < dnaRungs; i += 1) {
          const frac = i / (dnaRungs - 1);
          const y = (frac - 0.5) * dnaHeight;
          const twist = frac * Math.PI * 3.6;

          const rung = new THREE.Group();
          rung.position.y = y;
          rung.rotation.y = twist;

          const nodeA = new THREE.Mesh(dnaSphereGeo, cyanHoloMat);
          nodeA.position.x = -1.15;
          const nodeB = new THREE.Mesh(dnaSphereGeo, emeraldBioMat);
          nodeB.position.x = 1.15;
          const bond = new THREE.Mesh(dnaBondGeo, i % 2 === 0 ? emeraldBioMat : cyanHoloMat);
          bond.rotation.z = Math.PI * 0.5;

          rung.add(nodeA, nodeB, bond);
          dnaHelixGroup.add(rung);
        }
        group.add(dnaHelixGroup);
        rotatingProps.push({ object: dnaHelixGroup, speedX: 0, speedY: 0.68, speedZ: 0 });

        // 4 Glass Bioreactor Tubes with Animated Rising Emerald Bubble Particles!
        const capGeo = trackGeo(new THREE.CylinderGeometry(0.92, 0.98, 0.44, 18));
        const coreRodGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.26, 4.1, 14));
        const glassTubeGeo = trackGeo(new THREE.CylinderGeometry(0.82, 0.82, 4.2, 20));
        const bubbleGeo = trackGeo(new THREE.SphereGeometry(0.11, 8, 8));

        const tankCoords: readonly [number, number][] = [
          [-6.1, -6.0],
          [-3.1, -8.6],
          [3.5, -8.6],
          [6.4, -6.0],
        ];
        for (let tIdx = 0; tIdx < tankCoords.length; tIdx += 1) {
          const pair = tankCoords[tIdx];
          if (pair === undefined) continue;
          const [tx, tz] = pair;

          const pod = new THREE.Group();
          pod.position.set(tx, 0, tz);

          const base = new THREE.Mesh(capGeo, slateSteelMat);
          base.position.y = 0.22;
          const top = new THREE.Mesh(capGeo, slateSteelMat);
          top.position.y = 4.54;
          const core = new THREE.Mesh(coreRodGeo, emeraldBioMat);
          core.position.y = 2.38;

          // Rising emerald bubbles inside the bioreactor glass tube
          for (let b = 0; b < 5; b += 1) {
            const ang = (b / 5) * Math.PI * 2 + tIdx;
            const bub = new THREE.Mesh(bubbleGeo, emeraldBioMat);
            bub.position.set(Math.cos(ang) * 0.46, 0.6, Math.sin(ang) * 0.46);
            pod.add(bub);
            risingBubbles.push({
              mesh: bub,
              baseY: 0.55,
              spanY: 3.65,
              speed: 0.28 + (b % 3) * 0.09,
              phase: b * 0.21 + tIdx * 0.31,
            });
          }

          const glass = new THREE.Mesh(glassTubeGeo, tankGlassMat);
          glass.position.y = 2.38;
          pod.add(base, top, core, glass);
          addContactShadow(pod, 0, 0, 1.42, 0.74, trackMat, 0.02);
          group.add(pod);
        }

        // Overhead Steel Gantry Trusses spanning high across the rooftop lab!
        const gantryGroup = new THREE.Group();
        gantryGroup.position.set(0, 6.85, -7.8);
        const mainBeamGeo = trackGeo(new THREE.BoxGeometry(19.5, 0.32, 0.36));
        const strutGeo = trackGeo(new THREE.BoxGeometry(0.16, 1.15, 0.16));
        const towerLegGeo = trackGeo(new THREE.BoxGeometry(0.55, 7.6, 0.55));

        const lowerBeam = new THREE.Mesh(mainBeamGeo, darkTrussMat);
        const upperBeam = new THREE.Mesh(mainBeamGeo, darkTrussMat);
        upperBeam.position.y = 0.92;
        gantryGroup.add(lowerBeam, upperBeam);

        for (let s = -8; s <= 8; s += 2) {
          const diag = new THREE.Mesh(strutGeo, slateSteelMat);
          diag.position.set(s, 0.46, 0);
          diag.rotation.z = s % 4 === 0 ? 0.58 : -0.58;
          gantryGroup.add(diag);
        }
        for (const side of [-1, 1]) {
          const tower = new THREE.Mesh(towerLegGeo, darkTrussMat);
          tower.position.set(side * 9.4, -3.1, 0);
          gantryGroup.add(tower);
        }
        group.add(gantryGroup);

        addWater(
          createReflectingWaterPool({
            geometry: new THREE.PlaneGeometry(4.4, 3.0),
            position: [-8.2, -0.12, -3.2],
            mirrorTint: 0x5ea89e,
            deepColor: 0x0a2e30,
            shallowColor: 0x1b6661,
            opacity: 0.56,
            waveSpeed: 0.72,
            waveScale: 1.05,
            foamStrength: 0.26,
          }),
        );
        addWater(
          createReflectingWaterPool({
            geometry: new THREE.PlaneGeometry(4.4, 3.0),
            position: [8.4, -0.12, -3.2],
            mirrorTint: 0x5ea89e,
            deepColor: 0x0a2e30,
            shallowColor: 0x1b6661,
            opacity: 0.56,
            waveSpeed: 0.68,
            waveScale: 1.08,
            foamStrength: 0.26,
          }),
        );

        addCloudRing(28, -1.1, 14, 2.2, 0x34d399, 0.18, -0.016);
        addBrazier(-4.2, -5.2, 1.0);
        addBrazier(4.6, -5.2, 1.0);
        break;
      }

      case 'chelminski_summit': {
        particleMode = 'summit_embers';
        particleColor = 0xe9d5ff;
        particleSize = 0.22;

        const marblePbr = getPbrMaterialTextures('imperial_marble');
        const obsGoldPbr = getPbrMaterialTextures('obsidian_gold');
        const masonryPbr = getPbrMaterialTextures('sandstone_masonry');
        const woodPbr = getPbrMaterialTextures('dark_wood');

        const marbleMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            map: marblePbr.map,
            color: 0xf4eee4,
            normalMap: marblePbr.normalMap,
            normalScale: new THREE.Vector2(1.05, 1.05),
            roughnessMap: marblePbr.roughnessMap,
            roughness: 0.24,
            metalness: 0.12,
            clearcoat: 0.84,
            clearcoatRoughness: 0.12,
            envMapIntensity: 1.8,
          }),
        );
        const darkGraniteMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0x332d3b,
            normalMap: obsGoldPbr.normalMap,
            normalScale: new THREE.Vector2(0.88, 0.88),
            roughnessMap: obsGoldPbr.roughnessMap,
            roughness: 0.34,
            metalness: 0.42,
            clearcoat: 0.7,
            envMapIntensity: 1.65,
          }),
        );
        const goldImperialMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0xfbbf24,
            emissive: 0x78350f,
            emissiveIntensity: 0.65,
            normalMap: obsGoldPbr.normalMap,
            normalScale: new THREE.Vector2(0.65, 0.65),
            roughnessMap: obsGoldPbr.roughnessMap,
            roughness: 0.16,
            metalness: 0.95,
            clearcoat: 0.86,
            clearcoatRoughness: 0.1,
            envMapIntensity: 2.1,
          }),
        );
        const imperialBannerMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x881337,
            normalMap: woodPbr.normalMap,
            normalScale: new THREE.Vector2(0.45, 0.45),
            roughnessMap: woodPbr.roughnessMap,
            roughness: 0.62,
            envMapIntensity: 1.08,
            side: THREE.DoubleSide,
          }),
        );
        const summitRockMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xa47949,
            normalMap: masonryPbr.normalMap,
            normalScale: new THREE.Vector2(1.38, 1.38),
            roughnessMap: masonryPbr.roughnessMap,
            roughness: 0.88,
            envMapIntensity: 1.12,
          }),
        );

        // Monumental HRE Imperial Double-Arch with Golden Crest Emblem!
        const doubleArch = new THREE.Group();
        doubleArch.position.set(0.2, 0, -9.2);

        const colGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.54, 5.4, 18));
        const plinthColGeo = trackGeo(new THREE.BoxGeometry(1.32, 0.52, 1.32));
        const capColGeo = trackGeo(new THREE.BoxGeometry(1.28, 0.38, 1.28));

        // 3 monumental column piers forming the Twin Imperial Bays (-4.2, 0, +4.2)
        for (const cx of [-4.2, 0, 4.2]) {
          const base = new THREE.Mesh(plinthColGeo, darkGraniteMat);
          base.position.set(cx, 0.26, 0);
          const col = new THREE.Mesh(colGeo, marbleMat);
          col.position.set(cx, 3.2, 0);
          col.castShadow = true;
          const cap = new THREE.Mesh(capColGeo, goldImperialMat);
          cap.position.set(cx, 6.02, 0);
          doubleArch.add(base, col, cap);
          addContactShadow(doubleArch, cx, 0, 1.68, 0.78, trackMat, 0.02);
        }

        // Twin semicircular golden-trimmed vault arches + grand entablature beam
        const vaultGeo = trackGeo(new THREE.TorusGeometry(1.82, 0.26, 10, 24, Math.PI));
        for (const bayX of [-2.1, 2.1]) {
          const vault = new THREE.Mesh(vaultGeo, marbleMat);
          vault.position.set(bayX, 4.25, 0);
          vault.castShadow = true;
          const keystone = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(0.44, 0.62, 0.72)),
            goldImperialMat,
          );
          keystone.position.set(bayX, 6.08, 0);

          // Imperial crimson & gold hanging banners inside each arch bay
          const banner = new THREE.Mesh(
            trackGeo(new THREE.PlaneGeometry(0.95, 2.85)),
            imperialBannerMat,
          );
          banner.position.set(bayX, 4.1, -0.15);
          doubleArch.add(vault, keystone, banner);
        }

        const entablature = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(10.2, 0.78, 1.48)),
          marbleMat,
        );
        entablature.position.y = 6.58;
        entablature.castShadow = true;

        const corniceTrim = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(10.6, 0.2, 1.66)),
          goldImperialMat,
        );
        corniceTrim.position.y = 7.05;

        // Towering HRE Golden Imperial Crest Emblem (central diamond crown + swept golden eagle wings + halo!)
        const crestGroup = new THREE.Group();
        crestGroup.position.set(0, 8.05, 0.1);
        const crestHalo = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(1.05, 0.085, 10, 32)),
          goldImperialMat,
        );
        const crestShield = new THREE.Mesh(
          trackGeo(new THREE.OctahedronGeometry(0.62, 0)),
          goldImperialMat,
        );
        crestShield.scale.set(1, 1.25, 0.45);
        for (const side of [-1, 1]) {
          for (let f = 0; f < 3; f += 1) {
            const wingBlade = new THREE.Mesh(
              trackGeo(new THREE.BoxGeometry(1.25 - f * 0.22, 0.2, 0.16)),
              goldImperialMat,
            );
            wingBlade.position.set(side * (0.95 + f * 0.14), 0.24 - f * 0.24, 0);
            wingBlade.rotation.z = side * (0.28 - f * 0.14);
            crestGroup.add(wingBlade);
          }
        }
        crestGroup.add(crestHalo, crestShield);
        doubleArch.add(entablature, corniceTrim, crestGroup);
        group.add(doubleArch);

        // Jagged Crag Monoliths flanking the rocky plateau (inspired directly by inspiration3-4.png!)
        const cragGeo = trackGeo(new THREE.ConeGeometry(2.35, 6.9, 7));
        const boulderGeo = trackGeo(new THREE.DodecahedronGeometry(0.75, 0));
        for (const [sx, sz, sc, rotY] of [
          [8.3, -6.8, 1.18, 0.45],
          [-8.5, -7.8, 1.1, -0.35],
          [-4.8, -14.2, 1.4, 0.8],
          [5.6, -14.8, 1.45, -0.6],
        ] satisfies readonly [number, number, number, number][]) {
          const crag = new THREE.Mesh(cragGeo, summitRockMat);
          crag.position.set(sx, 2.75 * sc, sz);
          crag.scale.set(sc, sc * 1.08, sc * 0.9);
          crag.rotation.y = rotY;
          crag.castShadow = true;
          group.add(crag);
        }
        for (const [bx, bz, bs] of [
          [-5.2, -5.8, 0.85],
          [5.5, -5.6, 0.9],
          [7.0, -2.2, 0.75],
        ] satisfies readonly [number, number, number][]) {
          const boulder = new THREE.Mesh(boulderGeo, summitRockMat);
          boulder.position.set(bx, 0.35 * bs, bz);
          boulder.scale.set(bs * 1.25, bs * 0.95, bs);
          boulder.castShadow = true;
          group.add(boulder);
          addContactShadow(group, bx, bz, 1.2 * bs, 0.7, trackMat, 0.02);
        }

        // Imperial sky-mirror reflecting moat ring encircling the marble dais
        addWater(
          createReflectingWaterPool({
            geometry: new THREE.RingGeometry(6.8, 10.2, 56),
            position: [0, -0.18, 0],
            mirrorTint: 0x9aa8d0,
            deepColor: 0x1e2b58,
            shallowColor: 0x4b64a0,
            opacity: 0.48,
            waveSpeed: 0.42,
            waveScale: 0.65,
            foamStrength: 0.28,
          }),
        );

        // Sweeping Multi-Layered 3D Cloud Sea + High-Altitude Imperial Volumetric God-Ray Shafts!
        addCloudRing(15.5, -0.95, 22, 1.85, 0xfff8e7, 0.78, 0.022);
        addCloudRing(24.5, -0.55, 24, 2.65, 0xfef3c7, 0.72, -0.015);
        addCloudRing(36.0, 0.25, 20, 3.6, 0xf3e8ff, 0.62, 0.01);
        addGodRayShafts(0xffe9a8, 0.11, [
          [-2.2, 5.8, -8.8, 3.8, 15.8, 0.1],
          [2.1, 6.1, -8.8, 3.8, 16.2, -0.08],
          [6.2, 5.6, -10.8, 4.6, 15.4, -0.2],
        ]);

        // 4 Blazing Purple-Gold Braziers
        addBrazier(-5.8, -5.6, 1.15);
        addBrazier(-2.2, -7.2, 1.1);
        addBrazier(2.6, -7.2, 1.1);
        addBrazier(6.1, -5.6, 1.15);
        break;
      }

      default:
        assertNever(theme);
    }

    // 4. Ambient Floating Particle Field (Embers, Dust Motes, Falling Golden Ginkgo Leaves, Rain, or Spores)
    const pCount = particleMode === 'ginkgo_leaves' ? 140 : 110;
    const pPositions = new Float32Array(pCount * 3);
    const pSeeds = new Float32Array(pCount * 4);
    for (let i = 0; i < pCount; i += 1) {
      const ang = (i / pCount) * Math.PI * 2 + Math.random() * 0.5;
      const rad = 1.2 + Math.random() * 10.5;
      pSeeds[i * 4] = Math.cos(ang) * rad;
      pSeeds[i * 4 + 1] = Math.random();
      pSeeds[i * 4 + 2] = Math.sin(ang) * rad - 1.5;
      pSeeds[i * 4 + 3] = Math.random();
    }
    const pGeo = trackGeo(new THREE.BufferGeometry());
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));

    const spriteTex = trackTex(
      particleMode === 'ginkgo_leaves'
        ? createGinkgoLeafTexture()
        : createAmbientSpriteTexture(),
    );
    const pMat = trackMat(
      new THREE.PointsMaterial({
        color: particleColor,
        map: spriteTex,
        size: particleSize,
        transparent: true,
        opacity: particleMode === 'ginkgo_leaves' ? 0.92 : 0.78,
        depthWrite: false,
        blending:
          particleMode === 'ginkgo_leaves'
            ? THREE.NormalBlending
            : THREE.AdditiveBlending,
      }),
    );
    const ambientPoints = new THREE.Points(pGeo, pMat);
    group.add(ambientPoints);

    const ambientParticles: AmbientParticleField = {
      geometry: pGeo,
      count: pCount,
      seeds: pSeeds,
      mode: particleMode,
    };
    this.updateAmbientParticles(ambientParticles, 0);

    return {
      theme,
      group,
      envMap,
      skyUniformTime,
      godRayUniformTime,
      braziers,
      floatingProps,
      rotatingProps,
      cloudBands,
      risingBubbles,
      ambientParticles,
      waters,
      geometries,
      materials,
      textures,
    };
  }
}
