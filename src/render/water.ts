import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export interface ReflectingWaterHandle {
  readonly group: THREE.Group;
  update(elapsed: number): void;
  dispose(): void;
}

export interface ReflectingWaterOptions {
  readonly geometry: THREE.BufferGeometry;
  readonly position: readonly [number, number, number];
  readonly mirrorTint: number;
  readonly deepColor: number;
  readonly shallowColor: number;
  readonly sunColor?: number;
  readonly sunDir?: readonly [number, number, number];
  readonly opacity?: number;
  readonly waveSpeed?: number;
  readonly waveScale?: number;
  readonly foamStrength?: number;
  readonly textureSize?: number;
}

const WATER_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Animated multi-octave FBM wave surface with analytic normals, Schlick Fresnel,
// soft shoreline foam, and restrained specular sun glints that stay crisp below bloom threshold.
const WATER_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uWaveSpeed;
  uniform float uWaveScale;
  uniform float uOpacity;
  uniform float uFoamStrength;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float waveHeight(vec2 p, float t) {
    vec2 p1 = p * 1.1 + vec2(t * 0.42, t * 0.24);
    vec2 p2 = p * 2.15 + vec2(-t * 0.31, t * 0.48);
    vec2 p3 = p * 4.2 + vec2(t * 0.56, -t * 0.39);
    return vnoise(p1) * 0.52 + vnoise(p2) * 0.31 + vnoise(p3) * 0.17;
  }

  void main() {
    float t = uTime * uWaveSpeed;
    vec2 wp = vWorldPos.xz * uWaveScale;

    float eps = 0.06;
    float hC = waveHeight(wp, t);
    float hX = waveHeight(wp + vec2(eps, 0.0), t);
    float hZ = waveHeight(wp + vec2(0.0, eps), t);
    vec3 N = normalize(vec3((hC - hX) * 0.85, 1.0, (hC - hZ) * 0.85));

    vec3 V = normalize(cameraPosition - vWorldPos);
    float NdotV = max(dot(N, V), 0.0);

    // Schlick Fresnel (F0 = 0.04 for water -> glancing angles reveal planar reflections beneath)
    float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 4.2);

    // Subtle shallow-to-deep tint driven by animated caustic-like wave ridges
    float ridge = smoothstep(0.42, 0.78, hC);
    vec3 waterCol = mix(uDeepColor, uShallowColor, ridge * 0.55 + fresnel * 0.28);

    // Delicate shoreline / border foam using UV proximity to ring or rectangle edges
    float edgeU = min(vUv.x, 1.0 - vUv.x);
    float edgeV = min(vUv.y, 1.0 - vUv.y);
    float edgeDist = min(edgeU, edgeV);
    float radialDist = length(vUv - 0.5);
    float edgeMask = 1.0 - smoothstep(0.015, 0.095, edgeDist);
    float foamNoise = vnoise(wp * 3.8 + vec2(t * 0.35, -t * 0.28));
    float foam = (edgeMask * 0.62 + smoothstep(0.68, 0.84, ridge) * 0.18) *
      smoothstep(0.32, 0.78, foamNoise) * uFoamStrength;
    // Also brighten very outer edge softly if geometry is a disc/ring
    foam = max(foam, smoothstep(0.44, 0.5, radialDist) * foamNoise * 0.22 * uFoamStrength);

    waterCol = mix(waterCol, vec3(0.92, 0.95, 0.96), clamp(foam, 0.0, 0.65));

    // Restrained crisp sun specular glints (kept safely below bloom threshold)
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 96.0) * 0.42;
    waterCol += uSunColor * spec;

    // Lower alpha at grazing angles lets the underlying real-time planar Reflector shine cleanly
    float alpha = clamp(uOpacity * (1.0 - fresnel * 0.52) + foam * 0.24, 0.18, 0.78);
    gl_FragColor = vec4(waterCol, alpha);
  }
`;

export function createReflectingWaterPool(opts: ReflectingWaterOptions): ReflectingWaterHandle {
  const group = new THREE.Group();
  group.position.set(opts.position[0], opts.position[1], opts.position[2]);

  const texSize = opts.textureSize ?? 512;
  const reflector = new Reflector(opts.geometry, {
    clipBias: 0.003,
    textureWidth: texSize,
    textureHeight: texSize,
    color: opts.mirrorTint,
  });
  reflector.rotation.x = -Math.PI * 0.5;
  reflector.position.y = -0.008;
  group.add(reflector);

  const uTime: THREE.IUniform<number> = { value: 0 };
  const sunDir = opts.sunDir ?? [-0.4, 0.72, 0.56];

  const surfaceMat = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uTime,
      uWaveSpeed: { value: opts.waveSpeed ?? 0.65 },
      uWaveScale: { value: opts.waveScale ?? 0.85 },
      uOpacity: { value: opts.opacity ?? 0.58 },
      uFoamStrength: { value: opts.foamStrength ?? 0.42 },
      uDeepColor: { value: new THREE.Color(opts.deepColor) },
      uShallowColor: { value: new THREE.Color(opts.shallowColor) },
      uSunColor: { value: new THREE.Color(opts.sunColor ?? 0xfff0d0) },
      uSunDir: { value: new THREE.Vector3(sunDir[0], sunDir[1], sunDir[2]).normalize() },
    },
  });

  const surfaceMesh = new THREE.Mesh(opts.geometry, surfaceMat);
  surfaceMesh.rotation.x = -Math.PI * 0.5;
  surfaceMesh.position.y = 0;
  group.add(surfaceMesh);

  return {
    group,
    update(elapsed: number): void {
      uTime.value = elapsed;
    },
    dispose(): void {
      reflector.dispose();
      opts.geometry.dispose();
      surfaceMat.dispose();
    },
  };
}
