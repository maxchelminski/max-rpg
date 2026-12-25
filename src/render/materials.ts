import * as THREE from 'three';
import { type ArenaTheme, assertNever } from '../types/game';

export type PbrKind =
  | 'sandstone_masonry'
  | 'desert_terrain'
  | 'weathered_asphalt'
  | 'red_brick'
  | 'akamon_lacquer'
  | 'wet_slate_steel'
  | 'imperial_marble'
  | 'brushed_metal'
  | 'dark_wood'
  | 'ginkgo_foliage'
  | 'terracotta_brick'
  | 'obsidian_gold';

export interface PbrTextureSet {
  readonly map: THREE.DataTexture;
  readonly normalMap: THREE.DataTexture;
  readonly roughnessMap: THREE.DataTexture;
  readonly aoMap: THREE.DataTexture;
}

export interface SssFresnelOptions {
  readonly sssColor?: number;
  readonly sssStrength?: number;
  readonly sssPower?: number;
  readonly fresnelColor?: number;
  readonly fresnelStrength?: number;
  readonly fresnelPower?: number;
  readonly sunDir?: readonly [number, number, number];
}

interface HdriSkyProfile {
  readonly zenith: readonly [number, number, number];
  readonly midSky: readonly [number, number, number];
  readonly horizon: readonly [number, number, number];
  readonly groundNadir: readonly [number, number, number];
  readonly groundBounce: readonly [number, number, number];
  readonly sunDir: readonly [number, number, number];
  readonly sunRadiance: readonly [number, number, number];
  readonly sunCoreCos: number;
  readonly coronaPower: number;
  readonly coronaScale: number;
  readonly cloudColor: readonly [number, number, number];
  readonly cloudStrength: number;
  readonly rimDir: readonly [number, number, number];
  readonly rimRadiance: readonly [number, number, number];
  readonly rimPower: number;
}

const PBR_SIZE = 256;
const PBR_MASK = PBR_SIZE - 1;
const HDRI_W = 256;
const HDRI_H = 128;

const pbrCache = new Map<PbrKind, PbrTextureSet>();
let cachedContactShadowTex: THREE.CanvasTexture | null = null;
let cachedContactShadowGeo: THREE.PlaneGeometry | null = null;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  const rounded = Math.round(v);
  return rounded < 0 ? 0 : rounded > 255 ? 255 : rounded;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// Periodic integer lattice hash so all procedural 256x256 PBR maps tile with zero seams
function hashPeriodic(ix: number, iy: number, periodX: number, periodY: number, seed: number): number {
  const wx = ((ix % periodX) + periodX) % periodX;
  const wy = ((iy % periodY) + periodY) % periodY;
  let h = (wx * 374761393 + wy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function valueNoisePeriodic(u: number, v: number, freqX: number, freqY: number, seed: number): number {
  const x = u * freqX;
  const y = v * freqY;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = hashPeriodic(ix, iy, freqX, freqY, seed);
  const n10 = hashPeriodic(ix + 1, iy, freqX, freqY, seed);
  const n01 = hashPeriodic(ix, iy + 1, freqX, freqY, seed);
  const n11 = hashPeriodic(ix + 1, iy + 1, freqX, freqY, seed);

  return lerp(lerp(n00, n10, sx), lerp(n01, n11, sx), sy);
}

function fbmPeriodic(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * valueNoisePeriodic(u, v, freq, freq, seed + i * 97);
    norm += amp;
    freq *= 2;
    amp *= 0.5;
  }
  return sum / Math.max(1e-6, norm);
}

function worleyPeriodic(u: number, v: number, cells: number, seed: number): {
  readonly f1: number;
  readonly edge: number;
  readonly cellId: number;
} {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);

  let d1 = 99;
  let d2 = 99;
  let winningId = 0;

  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const cx = ix + dx;
      const cy = iy + dy;
      const jx = hashPeriodic(cx, cy, cells, cells, seed);
      const jy = hashPeriodic(cx, cy, cells, cells, seed + 419);
      const px = cx + 0.15 + jx * 0.7;
      const py = cy + 0.15 + jy * 0.7;
      const dist = Math.hypot(x - px, y - py);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        winningId = hashPeriodic(cx, cy, cells, cells, seed + 911);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }

  return {
    f1: clamp01(d1),
    edge: clamp01(d2 - d1),
    cellId: winningId,
  };
}

function getHdriSkyProfile(theme: ArenaTheme): HdriSkyProfile {
  switch (theme) {
    case 'bronze_ruins':
      return {
        zenith: [0.045, 0.19, 0.62],
        midSky: [0.22, 0.48, 0.88],
        horizon: [1.14, 0.78, 0.4],
        groundNadir: [0.22, 0.14, 0.06],
        groundBounce: [0.54, 0.34, 0.14],
        sunDir: [-0.39, 0.72, 0.57],
        sunRadiance: [8.4, 6.9, 4.6],
        sunCoreCos: 0.9962,
        coronaPower: 18.0,
        coronaScale: 1.35,
        cloudColor: [1.12, 1.0, 0.82],
        cloudStrength: 0.56,
        rimDir: [0.58, 0.36, -0.73],
        rimRadiance: [0.95, 0.72, 1.18],
        rimPower: 6.0,
      };

    case 'agrarian_turnpike':
      return {
        zenith: [0.06, 0.04, 0.18],
        midSky: [0.52, 0.2, 0.15],
        horizon: [1.24, 0.6, 0.22],
        groundNadir: [0.14, 0.09, 0.05],
        groundBounce: [0.42, 0.26, 0.1],
        sunDir: [-0.46, 0.52, 0.72],
        sunRadiance: [8.2, 5.0, 2.4],
        sunCoreCos: 0.9958,
        coronaPower: 14.0,
        coronaScale: 1.45,
        cloudColor: [1.16, 0.76, 0.44],
        cloudStrength: 0.5,
        rimDir: [0.62, 0.34, -0.71],
        rimRadiance: [0.78, 0.54, 0.96],
        rimPower: 5.5,
      };

    case 'neon_tribunal':
      return {
        zenith: [0.065, 0.24, 0.58],
        midSky: [0.26, 0.54, 0.9],
        horizon: [1.12, 0.86, 0.48],
        groundNadir: [0.18, 0.12, 0.08],
        groundBounce: [0.48, 0.33, 0.18],
        sunDir: [-0.41, 0.7, 0.58],
        sunRadiance: [8.3, 7.2, 5.2],
        sunCoreCos: 0.9964,
        coronaPower: 19.0,
        coronaScale: 1.3,
        cloudColor: [1.12, 1.04, 0.86],
        cloudStrength: 0.52,
        rimDir: [0.56, 0.4, -0.72],
        rimRadiance: [0.9, 0.74, 1.08],
        rimPower: 6.0,
      };

    case 'bio_spire':
      return {
        zenith: [0.02, 0.08, 0.11],
        midSky: [0.055, 0.22, 0.27],
        horizon: [0.22, 0.58, 0.54],
        groundNadir: [0.02, 0.055, 0.07],
        groundBounce: [0.12, 0.34, 0.31],
        sunDir: [-0.38, 0.74, 0.55],
        sunRadiance: [5.0, 6.8, 6.6],
        sunCoreCos: 0.992,
        coronaPower: 10.0,
        coronaScale: 1.1,
        cloudColor: [0.32, 0.74, 0.66],
        cloudStrength: 0.44,
        rimDir: [0.58, 0.42, -0.69],
        rimRadiance: [2.1, 2.9, 3.2],
        rimPower: 9.0,
      };

    case 'chelminski_summit':
      return {
        zenith: [0.05, 0.05, 0.28],
        midSky: [0.24, 0.16, 0.48],
        horizon: [1.26, 0.92, 0.46],
        groundNadir: [0.18, 0.14, 0.28],
        groundBounce: [0.58, 0.44, 0.34],
        sunDir: [-0.38, 0.73, 0.57],
        sunRadiance: [8.7, 7.4, 5.4],
        sunCoreCos: 0.9964,
        coronaPower: 18.0,
        coronaScale: 1.48,
        cloudColor: [1.18, 1.06, 0.84],
        cloudStrength: 0.65,
        rimDir: [0.6, 0.35, -0.72],
        rimRadiance: [1.18, 0.84, 1.56],
        rimPower: 6.5,
      };

    default:
      return assertNever(theme);
  }
}

function normalize3(v: readonly [number, number, number]): readonly [number, number, number] {
  const len = Math.max(1e-6, Math.hypot(v[0], v[1], v[2]));
  return [v[0] / len, v[1] / len, v[2] / len];
}

function buildHdrRadianceBuffer(theme: ArenaTheme): Float32Array {
  const profile = getHdriSkyProfile(theme);
  const sunDir = normalize3(profile.sunDir);
  const rimDir = normalize3(profile.rimDir);
  const pixels = new Float32Array(HDRI_W * HDRI_H * 4);

  for (let y = 0; y < HDRI_H; y += 1) {
    // Matches Three.js equirectUv(): v = asin(dir.y) / PI + 0.5 -> v=0 is nadir (-Y), v=1 is zenith (+Y)
    const v = (y + 0.5) / HDRI_H;
    const lat = (v - 0.5) * Math.PI;
    const dirY = Math.sin(lat);
    const cosLat = Math.cos(lat);

    for (let x = 0; x < HDRI_W; x += 1) {
      const u = (x + 0.5) / HDRI_W;
      const phi = (u - 0.5) * Math.PI * 2;
      const dirX = cosLat * Math.cos(phi);
      const dirZ = cosLat * Math.sin(phi);

      let r = 0;
      let g = 0;
      let b = 0;

      if (dirY >= 0) {
        // Upper sky hemisphere: Rayleigh horizon-to-zenith gradient
        const tMid = smoothstep(0.0, 0.34, dirY);
        const tTop = smoothstep(0.26, 0.92, dirY);
        r = lerp(lerp(profile.horizon[0], profile.midSky[0], tMid), profile.zenith[0], tTop);
        g = lerp(lerp(profile.horizon[1], profile.midSky[1], tMid), profile.zenith[1], tTop);
        b = lerp(lerp(profile.horizon[2], profile.midSky[2], tMid), profile.zenith[2], tTop);

        // Luminous Rayleigh horizon band
        const horizonGlow = Math.pow(1 - dirY, 4.5) * 0.42;
        r += profile.horizon[0] * horizonGlow;
        g += profile.horizon[1] * horizonGlow;
        b += profile.horizon[2] * horizonGlow;

        // Procedural sunlit cloud deck reflection bounce
        const cloudN = fbmPeriodic(u, v * 0.5, 6, 3, 17);
        const cloudBand = smoothstep(0.42, 0.78, cloudN) * smoothstep(0.02, 0.22, dirY) * (1 - smoothstep(0.48, 0.88, dirY));
        const cm = cloudBand * profile.cloudStrength;
        r = lerp(r, profile.cloudColor[0], cm);
        g = lerp(g, profile.cloudColor[1], cm);
        b = lerp(b, profile.cloudColor[2], cm);
      } else {
        // Lower ground hemisphere: warm/cool ground irradiance + horizon seam bounce
        const down = -dirY;
        const tNadir = smoothstep(0.05, 0.75, down);
        const horizonEdge = Math.pow(1 - down, 3.2);
        r = lerp(profile.groundBounce[0], profile.groundNadir[0], tNadir) + profile.horizon[0] * horizonEdge * 0.38;
        g = lerp(profile.groundBounce[1], profile.groundNadir[1], tNadir) + profile.horizon[1] * horizonEdge * 0.38;
        b = lerp(profile.groundBounce[2], profile.groundNadir[2], tNadir) + profile.horizon[2] * horizonEdge * 0.38;
      }

      // Blazing HDR Sun Disc + Mie Scattering Solar Corona
      const cosSun = Math.max(0, dirX * sunDir[0] + dirY * sunDir[1] + dirZ * sunDir[2]);
      const corona = Math.pow(cosSun, profile.coronaPower) * profile.coronaScale;
      r += profile.horizon[0] * corona * 0.65 + profile.sunRadiance[0] * corona * 0.14;
      g += profile.horizon[1] * corona * 0.65 + profile.sunRadiance[1] * corona * 0.14;
      b += profile.horizon[2] * corona * 0.65 + profile.sunRadiance[2] * corona * 0.14;

      if (cosSun > profile.sunCoreCos - 0.008) {
        const discMask = smoothstep(profile.sunCoreCos - 0.008, profile.sunCoreCos + 0.0015, cosSun);
        r += profile.sunRadiance[0] * discMask;
        g += profile.sunRadiance[1] * discMask;
        b += profile.sunRadiance[2] * discMask;
      }

      // Secondary architectural / rim reflection lobe for 360-degree metallic & clearcoat definition
      const cosRim = Math.max(0, dirX * rimDir[0] + dirY * rimDir[1] + dirZ * rimDir[2]);
      const rimLobe = Math.pow(cosRim, profile.rimPower);
      r += profile.rimRadiance[0] * rimLobe;
      g += profile.rimRadiance[1] * rimLobe;
      b += profile.rimRadiance[2] * rimLobe;

      const idx = (y * HDRI_W + x) * 4;
      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
      pixels[idx + 3] = 1.0;
    }
  }

  return pixels;
}

function createEquirectDataTexture(
  radiance: Float32Array,
  mode: 'float' | 'half' | 'byte',
  linearFilter: boolean,
): THREE.DataTexture {
  const filter = linearFilter ? THREE.LinearFilter : THREE.NearestFilter;

  if (mode === 'float') {
    const tex = new THREE.DataTexture(radiance, HDRI_W, HDRI_H, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = filter;
    tex.magFilter = filter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.LinearSRGBColorSpace;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  if (mode === 'half') {
    const halfData = new Uint16Array(radiance.length);
    for (let i = 0; i < radiance.length; i += 1) {
      halfData[i] = THREE.DataUtils.toHalfFloat(Math.min(65000, Math.max(0, radiance[i] ?? 0)));
    }
    const tex = new THREE.DataTexture(halfData, HDRI_W, HDRI_H, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = filter;
    tex.magFilter = filter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.LinearSRGBColorSpace;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  const byteData = new Uint8Array(radiance.length);
  for (let i = 0; i < radiance.length; i += 1) {
    if ((i & 3) === 3) {
      byteData[i] = 255;
    } else {
      const v = radiance[i] ?? 0;
      const mapped = v / (1 + v * 0.35);
      byteData[i] = clampByte(mapped * 255);
    }
  }
  const tex = new THREE.DataTexture(byteData, HDRI_W, HDRI_H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function buildArenaHdri(theme: ArenaTheme, renderer: THREE.WebGLRenderer): THREE.Texture {
  const radiance = buildHdrRadianceBuffer(theme);
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const hasFloatLinear = renderer.extensions.has('OES_texture_float_linear');
  const hasHalfFloat = isWebGL2 || renderer.extensions.has('OES_texture_half_float');
  const hasHalfFloatLinear = isWebGL2 || renderer.extensions.has('OES_texture_half_float_linear');

  let mode: 'float' | 'half' | 'byte' = 'byte';
  let linearFilter = true;
  if (isWebGL2 && hasFloatLinear) {
    mode = 'float';
    linearFilter = true;
  } else if (hasHalfFloat) {
    mode = 'half';
    linearFilter = hasHalfFloatLinear;
  } else if (renderer.extensions.has('OES_texture_float')) {
    mode = 'float';
    linearFilter = hasFloatLinear;
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  let equirect = createEquirectDataTexture(radiance, mode, linearFilter);
  try {
    const rt = pmrem.fromEquirectangular(equirect);
    equirect.dispose();
    pmrem.dispose();
    return rt.texture;
  } catch {
    equirect.dispose();
    equirect = createEquirectDataTexture(radiance, 'byte', true);
    const fallbackRt = pmrem.fromEquirectangular(equirect);
    equirect.dispose();
    pmrem.dispose();
    return fallbackRt.texture;
  }
}

function buildSobelNormalTexture(heightField: Float32Array, normalStrength: number): THREE.DataTexture {
  const data = new Uint8Array(PBR_SIZE * PBR_SIZE * 4);

  for (let y = 0; y < PBR_SIZE; y += 1) {
    const ym1 = (y - 1) & PBR_MASK;
    const yp1 = (y + 1) & PBR_MASK;

    for (let x = 0; x < PBR_SIZE; x += 1) {
      const xm1 = (x - 1) & PBR_MASK;
      const xp1 = (x + 1) & PBR_MASK;

      const tl = heightField[ym1 * PBR_SIZE + xm1] ?? 0;
      const tc = heightField[ym1 * PBR_SIZE + x] ?? 0;
      const tr = heightField[ym1 * PBR_SIZE + xp1] ?? 0;
      const ml = heightField[y * PBR_SIZE + xm1] ?? 0;
      const mr = heightField[y * PBR_SIZE + xp1] ?? 0;
      const bl = heightField[yp1 * PBR_SIZE + xm1] ?? 0;
      const bc = heightField[yp1 * PBR_SIZE + x] ?? 0;
      const br = heightField[yp1 * PBR_SIZE + xp1] ?? 0;

      const dX = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const dY = bl + 2 * bc + br - (tl + 2 * tc + tr);

      const nx = -dX * normalStrength;
      const ny = -dY * normalStrength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * PBR_SIZE + x) * 4;
      data[idx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, PBR_SIZE, PBR_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildCavityAoTexture(heightField: Float32Array): THREE.DataTexture {
  const data = new Uint8Array(PBR_SIZE * PBR_SIZE * 4);
  for (let y = 0; y < PBR_SIZE; y += 1) {
    const ym1 = (y - 1) & PBR_MASK;
    const yp1 = (y + 1) & PBR_MASK;
    for (let x = 0; x < PBR_SIZE; x += 1) {
      const xm1 = (x - 1) & PBR_MASK;
      const xp1 = (x + 1) & PBR_MASK;
      const c = heightField[y * PBR_SIZE + x] ?? 0.5;
      const avg =
        ((heightField[ym1 * PBR_SIZE + xm1] ?? c) +
          (heightField[ym1 * PBR_SIZE + x] ?? c) +
          (heightField[ym1 * PBR_SIZE + xp1] ?? c) +
          (heightField[y * PBR_SIZE + xm1] ?? c) +
          (heightField[y * PBR_SIZE + xp1] ?? c) +
          (heightField[yp1 * PBR_SIZE + xm1] ?? c) +
          (heightField[yp1 * PBR_SIZE + x] ?? c) +
          (heightField[yp1 * PBR_SIZE + xp1] ?? c)) /
        8;
      // Crevices lower than local neighborhood darken cleanly; mortar joints deepen further
      const cavity = clamp01(Math.max(0, avg - c) * 2.8);
      const heightShade = lerp(0.56, 1.0, smoothstep(0.08, 0.68, c));
      const ao = clamp01(lerp(1.0, 0.38, cavity) * heightShade);
      const b = clampByte(ao * 255);
      const idx = (y * PBR_SIZE + x) * 4;
      data[idx] = b;
      data[idx + 1] = b;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, PBR_SIZE, PBR_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.channel = 0;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function finalizePbrSet(
  albedo: Uint8Array,
  heightField: Float32Array,
  roughness: Uint8Array,
  normalStrength: number,
): PbrTextureSet {
  const map = new THREE.DataTexture(albedo, PBR_SIZE, PBR_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const normalMap = buildSobelNormalTexture(heightField, normalStrength);
  const aoMap = buildCavityAoTexture(heightField);

  const roughnessMap = new THREE.DataTexture(
    roughness,
    PBR_SIZE,
    PBR_SIZE,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.anisotropy = 4;
  roughnessMap.needsUpdate = true;

  return { map, normalMap, roughnessMap, aoMap };
}

export function enhanceMaterialSssFresnel(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  opts: SssFresnelOptions,
): void {
  const sssCol = new THREE.Color(opts.sssColor ?? 0xffe0a0);
  const sssStrength = opts.sssStrength ?? 0;
  const sssPower = opts.sssPower ?? 3.0;
  const fresnelCol = new THREE.Color(opts.fresnelColor ?? 0xcce4ff);
  const fresnelStrength = opts.fresnelStrength ?? 0;
  const fresnelPower = opts.fresnelPower ?? 4.0;
  const sd = opts.sunDir ?? [-0.4, 0.72, 0.56];
  const sunVec = new THREE.Vector3(sd[0], sd[1], sd[2]).normalize();
  const cacheKey = `sss_${sssStrength.toFixed(2)}_fr_${fresnelStrength.toFixed(2)}`;

  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms['uSssColor'] = { value: sssCol };
    shader.uniforms['uSssStrength'] = { value: sssStrength };
    shader.uniforms['uSssPower'] = { value: sssPower };
    shader.uniforms['uSssSunDir'] = { value: sunVec };
    shader.uniforms['uFresnelColor'] = { value: fresnelCol };
    shader.uniforms['uFresnelStrength'] = { value: fresnelStrength };
    shader.uniforms['uFresnelPower'] = { value: fresnelPower };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uSssColor;
uniform float uSssStrength;
uniform float uSssPower;
uniform vec3 uSssSunDir;
uniform vec3 uFresnelColor;
uniform float uFresnelStrength;
uniform float uFresnelPower;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
{
  vec3 vDir = normalize(vViewPosition);
  vec3 nDir = normalize(normal);
  if (uFresnelStrength > 0.001) {
    float rim = pow(1.0 - clamp(dot(nDir, vDir), 0.0, 1.0), uFresnelPower);
    reflectedLight.indirectSpecular += uFresnelColor * min(0.32, rim * uFresnelStrength);
  }
  if (uSssStrength > 0.001) {
    vec3 viewSun = normalize((viewMatrix * vec4(uSssSunDir, 0.0)).xyz);
    vec3 sssHalf = normalize(viewSun + nDir * 0.45);
    float sssDot = pow(clamp(dot(vDir, -sssHalf), 0.0, 1.0), uSssPower);
    float wrapDiff = clamp(dot(nDir, viewSun) * 0.5 + 0.5, 0.0, 1.0);
    reflectedLight.indirectDiffuse += uSssColor * min(0.35, (sssDot * 0.72 + wrapDiff * 0.28) * uSssStrength);
  }
}`,
      );
  };
  mat.needsUpdate = true;
}

function brickCourseMetrics(
  u: number,
  v: number,
  rows: number,
  cols: number,
  mortarU: number,
  mortarV: number,
  seed: number,
): {
  readonly faceMask: number;
  readonly bevel: number;
  readonly brickShade: number;
  readonly edgeWear: number;
} {
  const rowF = v * rows;
  const rowIdx = Math.floor(rowF);
  const localV = rowF - rowIdx;

  const stagger = (rowIdx & 1) === 1 ? 0.5 : 0.0;
  const colF = u * cols + stagger;
  const colIdx = Math.floor(colF);
  const localU = colF - colIdx;

  const distU = Math.min(localU, 1 - localU);
  const distV = Math.min(localV, 1 - localV);

  const maskU = smoothstep(mortarU * 0.45, mortarU * 1.45, distU);
  const maskV = smoothstep(mortarV * 0.45, mortarV * 1.45, distV);
  const faceMask = maskU * maskV;

  const bevelU = smoothstep(mortarU * 0.45, mortarU * 3.1, distU);
  const bevelV = smoothstep(mortarV * 0.45, mortarV * 3.1, distV);
  const bevel = bevelU * bevelV;

  const edgeWear = faceMask * (1 - bevel);
  const brickShade = hashPeriodic(colIdx, rowIdx, cols * 2, rows, seed);

  return { faceMask, bevel, brickShade, edgeWear };
}

function generatePbrTextureSet(kind: PbrKind): PbrTextureSet {
  const count = PBR_SIZE * PBR_SIZE;
  const albedo = new Uint8Array(count * 4);
  const roughness = new Uint8Array(count * 4);
  const heightField = new Float32Array(count);

  let normalStrength = 2.4;

  for (let y = 0; y < PBR_SIZE; y += 1) {
    const v = y / PBR_SIZE;
    for (let x = 0; x < PBR_SIZE; x += 1) {
      const u = x / PBR_SIZE;
      const pIdx = y * PBR_SIZE + x;
      const cIdx = pIdx * 4;

      let r = 180;
      let g = 180;
      let b = 180;
      let h = 0.5;
      let rough = 0.7;

      switch (kind) {
        case 'sandstone_masonry': {
          normalStrength = 3.1;
          const course = brickCourseMetrics(u, v, 6, 3, 0.032, 0.055, 101);
          const grain = fbmPeriodic(u, v, 12, 4, 211);
          const pitting = smoothstep(0.66, 0.88, fbmPeriodic(u, v, 24, 3, 307));
          const strata = Math.sin((v * 6 + grain * 0.55) * Math.PI * 2) * 0.5 + 0.5;

          const blockTint = (course.brickShade - 0.5) * 26;
          const stoneR = 208 + blockTint + (strata - 0.5) * 18 - pitting * 24 + course.edgeWear * 16;
          const stoneG = 162 + blockTint * 0.82 + (strata - 0.5) * 14 - pitting * 20 + course.edgeWear * 14;
          const stoneB = 102 + blockTint * 0.55 + (strata - 0.5) * 9 - pitting * 14 + course.edgeWear * 10;

          r = lerp(96, stoneR, course.faceMask);
          g = lerp(68, stoneG, course.faceMask);
          b = lerp(38, stoneB, course.faceMask);
          h = course.bevel * 0.78 + grain * 0.18 - pitting * 0.16;
          // Sun-burnished stone edges gleam gently while mortar & pits stay matte
          rough = lerp(0.96, 0.84 - course.edgeWear * 0.14 + pitting * 0.1, course.faceMask);
          break;
        }

        case 'desert_terrain': {
          normalStrength = 2.6;
          const ripplePhase = u * 9 * Math.PI * 2 + fbmPeriodic(u, v, 4, 3, 401) * 3.4 + v * 2 * Math.PI;
          const ripple = Math.pow(Math.sin(ripplePhase) * 0.5 + 0.5, 1.45);
          const fineSand = fbmPeriodic(u, v, 32, 3, 439);
          const pebbles = worleyPeriodic(u, v, 14, 463);
          const pebbleBump = smoothstep(0.22, 0.05, pebbles.f1);
          const micaSparkle = hashPeriodic(x, y, PBR_SIZE, PBR_SIZE, 499) > 0.965 ? 1 : 0;

          r = 212 + (ripple - 0.5) * 28 + (fineSand - 0.5) * 18 - pebbleBump * 24;
          g = 158 + (ripple - 0.5) * 24 + (fineSand - 0.5) * 14 - pebbleBump * 20;
          b = 82 + (ripple - 0.5) * 14 + (fineSand - 0.5) * 10 - pebbleBump * 12;
          h = ripple * 0.52 + fineSand * 0.2 + pebbleBump * 0.34;
          rough = 0.92 - ripple * 0.1 - micaSparkle * 0.26 - pebbleBump * 0.12;
          break;
        }

        case 'weathered_asphalt': {
          normalStrength = 2.75;
          const agg = fbmPeriodic(u, v, 32, 3, 521);
          const macroPatch = fbmPeriodic(u, v, 5, 3, 547);
          const crackCell = worleyPeriodic(u, v, 5, 577);
          const crackMask = 1 - smoothstep(0.015, 0.065, crackCell.edge);
          const dampTar = smoothstep(0.56, 0.76, macroPatch);

          const baseTone = 76 + (agg - 0.5) * 34 - dampTar * 18 - crackMask * 36;
          r = baseTone;
          g = baseTone + 2;
          b = baseTone + 7;
          h = agg * 0.58 + (1 - dampTar) * 0.18 - crackMask * 0.55;
          rough = lerp(0.92 - agg * 0.08, 0.42, dampTar);
          break;
        }

        case 'red_brick': {
          normalStrength = 3.25;
          const course = brickCourseMetrics(u, v, 10, 5, 0.038, 0.068, 613);
          const clayNoise = fbmPeriodic(u, v, 20, 3, 641);
          const kilnVar = (course.brickShade - 0.5) * 38;

          const brickR = 166 + kilnVar + (clayNoise - 0.5) * 22 + course.edgeWear * 14;
          const brickG = 66 + kilnVar * 0.45 + (clayNoise - 0.5) * 14 + course.edgeWear * 10;
          const brickB = 52 + kilnVar * 0.35 + (clayNoise - 0.5) * 12 + course.edgeWear * 8;

          // Historic warm lime-grey mortar joints
          r = lerp(182, brickR, course.faceMask);
          g = lerp(172, brickG, course.faceMask);
          b = lerp(158, brickB, course.faceMask);
          h = course.bevel * 0.82 + clayNoise * 0.18;
          rough = lerp(0.96, 0.82 - course.edgeWear * 0.12 + (clayNoise - 0.5) * 0.1, course.faceMask);
          break;
        }

        case 'akamon_lacquer': {
          normalStrength = 1.35;
          // Subtle vertical Japanese keyaki timber grain under high-gloss vermilion urushi lacquer
          const grainWave = Math.sin((u * 18 + fbmPeriodic(u, v * 0.25, 6, 3, 701) * 1.4) * Math.PI * 2);
          const woodPore = fbmPeriodic(u * 2, v * 0.5, 16, 3, 733);
          const sheenMod = grainWave * 0.5 + 0.5;

          r = 186 + sheenMod * 22 + (woodPore - 0.5) * 12;
          g = 26 + sheenMod * 10 + (woodPore - 0.5) * 6;
          b = 24 + sheenMod * 8;
          h = 0.5 + sheenMod * 0.22 + woodPore * 0.14;
          rough = 0.14 + (1 - sheenMod) * 0.1 + woodPore * 0.06;
          break;
        }

        case 'wet_slate_steel': {
          normalStrength = 2.55;
          // Industrial steel deck plates + subtle puddle films that reflect neon/sky HDRI
          const plateU = Math.min( (u * 4) % 1, 1 - ((u * 4) % 1) );
          const plateV = Math.min( (v * 4) % 1, 1 - ((v * 4) % 1) );
          const seam = smoothstep(0.012, 0.045, Math.min(plateU, plateV));
          const brushed = fbmPeriodic(u * 4, v * 0.5, 16, 3, 809);
          const puddleField = fbmPeriodic(u, v, 4, 3, 829);
          const puddle = smoothstep(0.53, 0.68, puddleField) * seam;

          const slateBase = 34 + brushed * 18;
          r = lerp(16, slateBase - puddle * 8, seam);
          g = lerp(22, slateBase + 10 - puddle * 6, seam);
          b = lerp(30, slateBase + 18 - puddle * 4, seam);
          h = lerp(0.08, 0.68 + brushed * 0.18, seam);
          h = lerp(h, 0.76, puddle);
          // Puddles are mirror-smooth (0.05), brushed metal deck is semi-gloss (0.34), seams matte (0.72)
          rough = lerp(0.72, lerp(0.36 + (brushed - 0.5) * 0.12, 0.05, puddle), seam);
          break;
        }

        case 'imperial_marble': {
          normalStrength = 1.65;
          const slab = brickCourseMetrics(u, v, 4, 2, 0.014, 0.024, 907);
          const warp = fbmPeriodic(u, v, 5, 4, 929);
          const veinWave = Math.abs(Math.sin((u * 2 + v * 1.5 + warp * 1.85) * Math.PI * 2));
          const darkVein = 1 - smoothstep(0.0, 0.13, veinWave);
          const goldVein = 1 - smoothstep(0.0, 0.045, Math.abs(veinWave - 0.24));

          let mr = 238 - warp * 16 - darkVein * 58;
          let mg = 230 - warp * 18 - darkVein * 56;
          let mb = 216 - warp * 16 - darkVein * 46;

          mr = lerp(mr, 234, goldVein * 0.85);
          mg = lerp(mg, 184, goldVein * 0.85);
          mb = lerp(mb, 78, goldVein * 0.85);

          r = lerp(164, mr, slab.faceMask);
          g = lerp(154, mg, slab.faceMask);
          b = lerp(142, mb, slab.faceMask);
          h = slab.bevel * 0.86 - darkVein * 0.08 + goldVein * 0.06;
          rough = lerp(0.76, 0.34 + darkVein * 0.14 - goldVein * 0.06 + warp * 0.08, slab.faceMask);
          break;
        }

        case 'brushed_metal': {
          normalStrength = 2.15;
          // Anisotropic directional horizontal brushed steel + subtle machined panel bevel
          const streakA = valueNoisePeriodic(u, v, 4, 64, 1009);
          const streakB = valueNoisePeriodic(u, v, 8, 128, 1031);
          const brush = streakA * 0.6 + streakB * 0.4;
          const borderDist = Math.min(Math.min(u, 1 - u), Math.min(v, 1 - v));
          const panelBevel = smoothstep(0.01, 0.045, borderDist);

          const metalVal = lerp(112, 188 + (brush - 0.5) * 44, panelBevel);
          r = metalVal - 4;
          g = metalVal;
          b = metalVal + 6;
          h = panelBevel * 0.72 + brush * 0.24;
          rough = lerp(0.58, 0.22 + (1 - brush) * 0.18, panelBevel);
          break;
        }

        case 'dark_wood': {
          normalStrength = 2.85;
          const knotWarp = fbmPeriodic(u, v, 4, 3, 1103);
          const rings = Math.sin((u * 14 + knotWarp * 2.4) * Math.PI * 2) * 0.5 + 0.5;
          const fibers = valueNoisePeriodic(u, v, 64, 8, 1129);
          const plankEdge = smoothstep(0.008, 0.028, Math.min((u * 4) % 1, 1 - ((u * 4) % 1)));

          r = lerp(34, 78 + rings * 30 + (fibers - 0.5) * 16, plankEdge);
          g = lerp(22, 50 + rings * 20 + (fibers - 0.5) * 11, plankEdge);
          b = lerp(14, 32 + rings * 12 + (fibers - 0.5) * 8, plankEdge);
          h = plankEdge * (0.52 + rings * 0.24 + fibers * 0.2);
          rough = lerp(0.92, 0.76 - rings * 0.22, plankEdge);
          break;
        }

        case 'ginkgo_foliage': {
          normalStrength = 2.95;
          const leafCluster = worleyPeriodic(u, v, 10, 1201);
          const subLeaf = worleyPeriodic(u + 0.17, v + 0.31, 18, 1237);
          const domeA = 1 - smoothstep(0.04, 0.52, leafCluster.f1);
          const domeB = 1 - smoothstep(0.04, 0.46, subLeaf.f1);
          const leafRelief = Math.max(domeA, domeB * 0.85);
          const shade = leafCluster.cellId;

          r = 224 + shade * 30 - (1 - leafRelief) * 34;
          g = 172 + shade * 42 - (1 - leafRelief) * 40;
          b = 18 + shade * 22;
          h = leafRelief * 0.85 + fbmPeriodic(u, v, 24, 2, 1277) * 0.12;
          // Waxy sunlit ginkgo leaf cuticles gleam softly on leaf crowns
          rough = 0.68 - leafRelief * 0.24;
          break;
        }

        case 'terracotta_brick': {
          normalStrength = 3.55;
          const course = brickCourseMetrics(u, v, 8, 4, 0.042, 0.072, 1301);
          const pitted = fbmPeriodic(u, v, 16, 4, 1327);
          const chip = smoothstep(0.68, 0.9, fbmPeriodic(u, v, 28, 2, 1361));
          const kiln = (course.brickShade - 0.5) * 34;

          const tr = 204 + kiln + (pitted - 0.5) * 24 - chip * 28 + course.edgeWear * 18;
          const tg = 98 + kiln * 0.55 + (pitted - 0.5) * 16 - chip * 18 + course.edgeWear * 12;
          const tb = 64 + kiln * 0.4 + (pitted - 0.5) * 12 - chip * 12 + course.edgeWear * 8;

          r = lerp(52, tr, course.faceMask);
          g = lerp(26, tg, course.faceMask);
          b = lerp(18, tb, course.faceMask);
          h = course.bevel * 0.84 + pitted * 0.16 - chip * 0.22;
          rough = lerp(0.96, 0.84 - course.edgeWear * 0.12 + chip * 0.1, course.faceMask);
          break;
        }

        case 'obsidian_gold': {
          normalStrength = 2.45;
          // Faceted volcanic obsidian glass with geometric golden circuit/filigree inlays
          const facet = worleyPeriodic(u, v, 6, 1409);
          const diagA = Math.abs(((u + v) * 4) % 1 - 0.5);
          const diagB = Math.abs(((u - v + 2) * 4) % 1 - 0.5);
          const filigree = 1 - smoothstep(0.014, 0.036, Math.min(diagA, diagB));
          const microGlass = fbmPeriodic(u, v, 12, 3, 1433);

          const obsR = 20 + facet.cellId * 14 + microGlass * 8;
          const obsG = 23 + facet.cellId * 14 + microGlass * 10;
          const obsB = 34 + facet.cellId * 18 + microGlass * 12;

          r = lerp(obsR, 246, filigree);
          g = lerp(obsG, 192, filigree);
          b = lerp(obsB, 68, filigree);
          h = smoothstep(0.02, 0.12, facet.edge) * 0.55 + filigree * 0.36 + microGlass * 0.08;
          rough = lerp(0.11 + (1 - smoothstep(0.02, 0.1, facet.edge)) * 0.24, 0.16, filigree);
          break;
        }

        default:
          assertNever(kind);
      }

      albedo[cIdx] = clampByte(r);
      albedo[cIdx + 1] = clampByte(g);
      albedo[cIdx + 2] = clampByte(b);
      albedo[cIdx + 3] = 255;

      heightField[pIdx] = clamp01(h);

      const roughByte = clampByte(clamp01(rough) * 255);
      roughness[cIdx] = roughByte;
      roughness[cIdx + 1] = roughByte;
      roughness[cIdx + 2] = roughByte;
      roughness[cIdx + 3] = 255;
    }
  }

  return finalizePbrSet(albedo, heightField, roughness, normalStrength);
}

export function getPbrMaterialTextures(kind: PbrKind): PbrTextureSet {
  const cached = pbrCache.get(kind);
  if (cached !== undefined) {
    return cached;
  }
  const built = generatePbrTextureSet(kind);
  pbrCache.set(kind, built);
  return built;
}

export function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTex !== null) {
    return cachedContactShadowTex;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 128, 128);
    // Tight dark umbra core fading smoothly across a wide soft penumbra to zero well inside edges
    const grad = ctx.createRadialGradient(64, 64, 3, 64, 64, 61);
    grad.addColorStop(0.0, 'rgba(4, 3, 10, 0.96)');
    grad.addColorStop(0.24, 'rgba(5, 4, 12, 0.82)');
    grad.addColorStop(0.5, 'rgba(7, 6, 16, 0.44)');
    grad.addColorStop(0.76, 'rgba(8, 7, 18, 0.14)');
    grad.addColorStop(1.0, 'rgba(8, 7, 18, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedContactShadowTex = tex;
  return tex;
}

function getSharedContactShadowGeometry(): THREE.PlaneGeometry {
  if (cachedContactShadowGeo !== null) {
    return cachedContactShadowGeo;
  }
  cachedContactShadowGeo = new THREE.PlaneGeometry(2, 2);
  return cachedContactShadowGeo;
}

export function addContactShadow(
  parent: THREE.Object3D,
  x: number,
  z: number,
  radius: number,
  opacity: number,
  trackMat?: <T extends THREE.Material>(m: T) => T,
  y = 0.018,
  radiusZ?: number,
): THREE.Mesh {
  const rawMat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mat = trackMat !== undefined ? trackMat(rawMat) : rawMat;
  const mesh = new THREE.Mesh(getSharedContactShadowGeometry(), mat);
  mesh.rotation.x = -Math.PI * 0.5;
  mesh.position.set(x, y, z);
  mesh.scale.set(radius, radiusZ ?? radius, 1);
  mesh.renderOrder = -1;
  parent.add(mesh);
  return mesh;
}
