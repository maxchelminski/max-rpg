import * as THREE from 'three';
import { type ElementType, type MoveDef, assertNever } from '../types/game';

export type VfxKind = MoveDef['vfx'];

export interface VfxSpawnOptions {
  readonly element?: ElementType | undefined;
  readonly scale?: number | undefined;
  readonly tintHex?: number | undefined;
  readonly actorPos?: THREE.Vector3 | undefined;
}

interface ActiveEffect {
  readonly group: THREE.Group;
  readonly duration: number;
  elapsed: number;
  readonly faceCameraMeshes: readonly THREE.Object3D[];
  readonly shaderUniforms: readonly { uProgress: THREE.IUniform<number>; uTime: THREE.IUniform<number> }[];
  readonly onUpdate: (p: number, dt: number, elapsed: number) => void;
  readonly geometries: readonly THREE.BufferGeometry[];
  readonly materials: readonly THREE.Material[];
}

const VORTEX_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Swirling wind & violet energy vortex (inspired by inspiration3.png!)
const VORTEX_FRAG = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec2 vUv;

  void main() {
    vec2 centered = (vUv - 0.5) * 2.0;
    float r = length(centered);
    float angle = atan(centered.y, centered.x);

    float spiral1 = sin(angle * 4.0 - r * 11.0 + uTime * 13.0);
    float spiral2 = cos(angle * 3.0 - r * 8.0 + uTime * 9.5);
    float bands = smoothstep(0.15, 0.95, spiral1 * 0.6 + spiral2 * 0.4);

    float ringMask = smoothstep(0.12, 0.34, r) * (1.0 - smoothstep(0.68, 1.0, r));
    float fade = sin(clamp(uProgress, 0.0, 1.0) * 3.14159265);

    vec3 col = mix(uColorB, uColorA, bands);
    col += vec3(0.45, 0.38, 0.65) * pow(bands, 3.0);
    float alpha = ringMask * (0.32 + bands * 0.68) * fade;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Rising violet flame aura columns (inspired by inspiration4.png Psyche-Up!)
const AURA_FRAG = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec2 vUv;

  void main() {
    float x = (vUv.x - 0.5) * 2.0;
    float y = vUv.y;

    float wave1 = sin(vUv.x * 18.0 + y * 9.0 - uTime * 14.0);
    float wave2 = sin(vUv.x * 31.0 - y * 13.0 + uTime * 10.0) * 0.5;
    float tongues = clamp(0.55 + (wave1 + wave2) * 0.32, 0.0, 1.0);

    float heightMask = smoothstep(0.0, 0.14, y) * (1.0 - smoothstep(0.42, 0.98, y / max(0.25, tongues)));
    float edgeMask = 1.0 - smoothstep(0.35, 1.0, abs(x));
    float env = sin(clamp(uProgress, 0.0, 1.0) * 3.14159265);

    vec3 col = mix(uColorB, uColorA, tongues);
    col += vec3(0.5, 0.35, 0.65) * smoothstep(0.65, 1.0, tongues) * (1.0 - y);
    float alpha = heightMask * edgeMask * env * 0.88;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Sweeping bright crescent slash shader
const SLASH_FRAG = /* glsl */ `
  uniform float uProgress;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float ang = atan(p.y, p.x);

    float head = mix(-2.2, 2.2, clamp(uProgress * 1.25, 0.0, 1.0));
    float trail = smoothstep(head - 2.3, head, ang) * (1.0 - smoothstep(head, head + 0.18, ang));
    float crescent = smoothstep(0.52, 0.76, r) * (1.0 - smoothstep(0.78, 0.98, r));
    float fade = 1.0 - smoothstep(0.58, 1.0, uProgress);

    vec3 col = mix(uColorB, uColorA, trail);
    col += vec3(0.85) * smoothstep(0.72, 1.0, trail);
    float alpha = crescent * trail * fade;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Comic starburst & rune ring fragment shader
const STARBURST_FRAG = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float ang = atan(p.y, p.x);

    float spikes = abs(cos(ang * 5.0 + uTime * 3.0));
    float starExtent = mix(0.28, 0.96, pow(spikes, 1.7));
    float mask = (1.0 - smoothstep(starExtent * 0.45, starExtent, r));
    float fade = 1.0 - smoothstep(0.2, 1.0, uProgress);

    vec3 col = mix(uColorB, vec3(1.0, 0.98, 0.9), smoothstep(0.35, 0.0, r));
    col = mix(uColorA, col, 0.7);
    float alpha = mask * fade;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Sweeping diagonal feline claw arc shader (pale-gold core + spectral magenta edge)
const CLAW_ARC_FRAG = /* glsl */ `
  uniform float uProgress;
  uniform vec3 uColorCore;
  uniform vec3 uColorEdge;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float s = (p.x - p.y) * 0.7071;
    float t = (p.x + p.y) * 0.7071;
    float curve = t - 0.22 * (1.0 - s * s);

    float sweepHead = mix(-1.18, 1.28, clamp(uProgress * 1.45, 0.0, 1.0));
    float sweepTail = mix(-1.48, 0.62, clamp((uProgress - 0.16) * 1.32, 0.0, 1.0));

    float alongMask = smoothstep(sweepTail, sweepTail + 0.34, s) *
                      (1.0 - smoothstep(sweepHead - 0.12, sweepHead + 0.05, s));
    float taper = max(0.001, (1.0 - pow(min(1.0, abs(s) * 0.84), 2.1)) * 0.14);
    float across = abs(curve) / taper;

    float outerGlow = 1.0 - smoothstep(0.22, 1.0, across);
    float hotCore = 1.0 - smoothstep(0.0, 0.44, across);
    float fade = 1.0 - smoothstep(0.6, 1.0, uProgress);

    vec3 col = mix(uColorEdge, uColorCore, hotCore);
    col += vec3(0.45, 0.4, 0.3) * pow(hotCore, 2.0);
    float alpha = outerGlow * alongMask * fade;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Thin-film iridescent glossy soap bubble vertex & fragment shaders
const IRIDESCENT_BUBBLE_VERT = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const IRIDESCENT_BUBBLE_FRAG = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uHueShift;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    vec3 n = normalize(vNormalView);
    vec3 v = normalize(vViewDir);
    float ndv = abs(dot(n, v));
    float fresnel = pow(1.0 - ndv, 2.05);

    float phase = ndv * 7.5 - uTime * 3.8 + uHueShift + uProgress * 3.0;
    vec3 irid = 0.6 + 0.4 * cos(phase + vec3(0.0, 2.094, 4.188));
    vec3 baseTint = mix(vec3(0.48, 0.9, 1.0), irid, 0.85);

    vec3 lightDir = normalize(vec3(-0.45, 0.74, 0.52));
    vec3 halfVec = normalize(lightDir + v);
    float spec = pow(max(0.0, dot(n, halfVec)), 36.0);
    float spec2 = pow(max(0.0, dot(n, normalize(vec3(0.5, -0.4, 0.75) + v))), 24.0) * 0.45;

    vec3 col = baseTint * (0.46 + fresnel * 1.18) + vec3(1.0) * (spec * 1.3 + spec2);
    float alpha = clamp((0.16 + fresnel * 0.82 + spec * 0.88) * uOpacity, 0.0, 1.0);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

let cachedSoftMoteTexture: THREE.CanvasTexture | null = null;
let cachedFailStampTexture: THREE.CanvasTexture | null = null;
let cachedContractRuneTexture: THREE.CanvasTexture | null = null;
let cachedWaxSealTexture: THREE.CanvasTexture | null = null;
let cachedInvoiceRibbonTexture: THREE.CanvasTexture | null = null;
let cachedMatrixGlyphTexture: THREE.CanvasTexture | null = null;
let cachedPingShardTexture: THREE.CanvasTexture | null = null;
let cachedMatchFoundTexture: THREE.CanvasTexture | null = null;
let cachedLeatherStitchTexture: THREE.CanvasTexture | null = null;
let cachedRollbackClockTexture: THREE.CanvasTexture | null = null;
let cachedSurrealGlyphTextures: readonly THREE.CanvasTexture[] | null = null;
let cachedMonsterCanTexture: THREE.CanvasTexture | null = null;
let cachedFilmstripFrameTexture: THREE.CanvasTexture | null = null;
let cachedWikiCardTexture: THREE.CanvasTexture | null = null;

function getSoftMoteTexture(): THREE.CanvasTexture {
  if (cachedSoftMoteTexture !== null) {
    return cachedSoftMoteTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.42, 'rgba(255,255,255,0.72)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedSoftMoteTexture = tex;
  return tex;
}

function getFailStampTexture(): THREE.CanvasTexture {
  if (cachedFailStampTexture !== null) {
    return cachedFailStampTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 256, 128);
    ctx.strokeStyle = '#ff2e4c';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 236, 108);
    ctx.lineWidth = 3;
    ctx.strokeRect(22, 22, 212, 84);
    ctx.fillStyle = '#ff2e4c';
    ctx.font = '900 64px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FAIL', 128, 66);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedFailStampTexture = tex;
  return tex;
}

function getContractRuneTexture(): THREE.CanvasTexture {
  if (cachedContractRuneTexture !== null) {
    return cachedContractRuneTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 256, 256);
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
    grad.addColorStop(0, 'rgba(255, 248, 220, 0.95)');
    grad.addColorStop(0.72, 'rgba(253, 230, 138, 0.85)');
    grad.addColorStop(0.95, 'rgba(217, 119, 6, 0.65)');
    grad.addColorStop(1, 'rgba(217, 119, 6, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(128, 128, 122, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 4;
    for (const rad of [112, 92, 54]) {
      ctx.beginPath();
      ctx.arc(128, 128, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Inscribed golden-brown legal clause lines & octagram runes
    ctx.strokeStyle = 'rgba(146, 64, 14, 0.72)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i += 1) {
      const a0 = (i / 8) * Math.PI * 2;
      const a1 = ((i + 3) / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a0) * 92, 128 + Math.sin(a0) * 92);
      ctx.lineTo(128 + Math.cos(a1) * 92, 128 + Math.sin(a1) * 92);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(120, 53, 15, 0.65)';
    for (let y = 76; y <= 176; y += 14) {
      ctx.fillRect(68, y, 120, 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedContractRuneTexture = tex;
  return tex;
}

function getWaxSealTexture(): THREE.CanvasTexture {
  if (cachedWaxSealTexture !== null) {
    return cachedWaxSealTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 256, 256);
    // Scalloped crimson royal wax outer rim
    ctx.fillStyle = '#be123c';
    ctx.beginPath();
    const lobes = 18;
    for (let i = 0; i <= 120; i += 1) {
      const a = (i / 120) * Math.PI * 2;
      const r = 104 + Math.sin(a * lobes) * 8;
      const x = 128 + Math.cos(a) * r;
      const y = 128 + Math.sin(a) * r;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(128, 128, 78, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.font = '900 58px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SEALED', 128, 130);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedWaxSealTexture = tex;
  return tex;
}

function getInvoiceRibbonTexture(): THREE.CanvasTexture {
  if (cachedInvoiceRibbonTexture !== null) {
    return cachedInvoiceRibbonTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#fffbeb';
    ctx.fillRect(0, 0, 256, 512);

    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(14, 14, 228, 42);
    ctx.fillStyle = '#78350f';
    ctx.font = '900 26px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('INVOICE $1419', 128, 36);

    for (let y = 74; y < 410; y += 22) {
      const w = 88 + ((y * 17) % 62);
      ctx.fillStyle = '#92400e';
      ctx.fillRect(20, y, w, 7);
      ctx.fillStyle = '#d97706';
      ctx.fillRect(186, y, 48, 7);
    }

    // Barcode footer
    ctx.fillStyle = '#451a03';
    for (let x = 22; x < 234; x += 6) {
      const bw = (x * 5) % 4 === 0 ? 4 : 2;
      ctx.fillRect(x, 432, bw, 58);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedInvoiceRibbonTexture = tex;
  return tex;
}

function getMatrixGlyphTexture(): THREE.CanvasTexture {
  if (cachedMatrixGlyphTexture !== null) {
    return cachedMatrixGlyphTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 256, 256);
    ctx.font = '700 20px monospace';
    ctx.textAlign = 'center';
    const glyphs = ['0', '1', 'rm', '-rf', '0x', 'F', '#', '>'];
    for (let col = 0; col < 8; col += 1) {
      for (let row = 0; row < 10; row += 1) {
        const g = glyphs[(col * 7 + row * 3) % glyphs.length] ?? '1';
        ctx.fillStyle = row % 4 === 0 ? '#ecfdf5' : '#10b981';
        ctx.fillText(g, 16 + col * 32, 22 + row * 25);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedMatrixGlyphTexture = tex;
  return tex;
}

function getPingShardTexture(): THREE.CanvasTexture {
  if (cachedPingShardTexture !== null) {
    return cachedPingShardTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#1f1224';
    ctx.fillRect(6, 10, 244, 108);
    ctx.strokeStyle = '#ff2e4c';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 10, 244, 108);

    // Bright crimson @ping badge
    ctx.fillStyle = '#ff1e42';
    ctx.beginPath();
    ctx.arc(46, 64, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('@', 46, 65);

    // Glowing white & crimson chat lines
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(84, 38, 142, 14);
    ctx.fillStyle = '#fda4af';
    ctx.fillRect(84, 64, 112, 11);
    ctx.fillRect(84, 84, 150, 9);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedPingShardTexture = tex;
  return tex;
}

function getMatchFoundTexture(): THREE.CanvasTexture {
  if (cachedMatchFoundTexture !== null) {
    return cachedMatchFoundTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 256, 128);
    const bg = ctx.createLinearGradient(0, 14, 0, 114);
    bg.addColorStop(0, 'rgba(7, 25, 48, 0.94)');
    bg.addColorStop(1, 'rgba(12, 42, 74, 0.94)');
    ctx.fillStyle = bg;
    ctx.fillRect(10, 16, 236, 96);

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 16, 236, 96);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(18, 24, 220, 80);

    ctx.fillStyle = '#fde047';
    ctx.font = '900 26px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MATCH FOUND!', 128, 52);

    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(58, 72, 140, 24);
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 2;
    ctx.strokeRect(58, 72, 140, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 16px sans-serif';
    ctx.fillText('ACCEPT', 128, 84);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedMatchFoundTexture = tex;
  return tex;
}

function getLeatherStitchTexture(): THREE.CanvasTexture {
  if (cachedLeatherStitchTexture !== null) {
    return cachedLeatherStitchTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#f5ebd6');
    grad.addColorStop(0.5, '#dec49a');
    grad.addColorStop(1, '#b0824e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = 'rgba(120, 68, 24, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 4]);
    for (let k = -256; k <= 512; k += 48) {
      ctx.beginPath();
      ctx.moveTo(k, 0);
      ctx.lineTo(k + 256, 256);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(k, 256);
      ctx.lineTo(k + 256, 0);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedLeatherStitchTexture = tex;
  return tex;
}

function getRollbackClockTexture(): THREE.CanvasTexture {
  if (cachedRollbackClockTexture !== null) {
    return cachedRollbackClockTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 256, 256);
    const dial = ctx.createRadialGradient(128, 128, 12, 128, 128, 120);
    dial.addColorStop(0, 'rgba(14, 116, 144, 0.25)');
    dial.addColorStop(0.75, 'rgba(34, 211, 238, 0.35)');
    dial.addColorStop(0.94, 'rgba(103, 232, 249, 0.72)');
    dial.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = dial;
    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(186, 230, 253, 0.75)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(128, 128, 82, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      ctx.strokeStyle = i % 3 === 0 ? '#ffffff' : '#67e8f9';
      ctx.lineWidth = i % 3 === 0 ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a) * 86, 128 + Math.sin(a) * 86);
      ctx.lineTo(128 + Math.cos(a) * 104, 128 + Math.sin(a) * 104);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedRollbackClockTexture = tex;
  return tex;
}

function getSurrealGlyphTextures(): readonly THREE.CanvasTexture[] {
  if (cachedSurrealGlyphTextures !== null) {
    return cachedSurrealGlyphTextures;
  }
  const specs: readonly { readonly text: string; readonly bg: string; readonly fg: string }[] = [
    { text: 'GUPLIN?', bg: '#3b0764', fg: '#f9a8d4' },
    { text: '∑ ‽ ◈', bg: '#064e3b', fg: '#6ee7b7' },
    { text: 'Æ Ø ∆', bg: '#1e1b4b', fg: '#c4b5fd' },
    { text: 'NON-SEQ', bg: '#451a03', fg: '#fef08a' },
  ];
  const out: THREE.CanvasTexture[] = [];
  for (const sp of specs) {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx !== null) {
      ctx.fillStyle = sp.bg;
      ctx.fillRect(6, 8, 180, 80);
      ctx.strokeStyle = sp.fg;
      ctx.lineWidth = 6;
      ctx.strokeRect(6, 8, 180, 80);
      ctx.fillStyle = sp.fg;
      ctx.font = '900 32px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sp.text, 96, 49);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    out.push(tex);
  }
  cachedSurrealGlyphTextures = out;
  return out;
}

function getMonsterCanTexture(): THREE.CanvasTexture {
  if (cachedMonsterCanTexture !== null) {
    return cachedMonsterCanTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#0c0f12';
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 10, 256, 18);
    ctx.fillRect(0, 228, 256, 18);

    // Iconic jagged triple neon-green energy claw marks!
    ctx.strokeStyle = '#4ade80';
    ctx.shadowColor = '#22c55e';
    ctx.shadowBlur = 12;
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    for (const cx of [86, 128, 170]) {
      ctx.beginPath();
      ctx.moveTo(cx - 10, 48);
      ctx.lineTo(cx + 6, 94);
      ctx.lineTo(cx - 4, 154);
      ctx.lineTo(cx + 3, 206);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedMonsterCanTexture = tex;
  return tex;
}

function getFilmstripFrameTexture(): THREE.CanvasTexture {
  if (cachedFilmstripFrameTexture !== null) {
    return cachedFilmstripFrameTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#291d12';
    ctx.fillRect(0, 0, 256, 128);

    // Sepia celluloid sprocket holes along top and bottom borders
    ctx.fillStyle = '#fef3c7';
    for (let x = 12; x < 248; x += 24) {
      ctx.fillRect(x, 7, 12, 10);
      ctx.fillRect(x, 111, 12, 10);
    }

    // Two vintage sepia cinema frames
    for (const fx of [14, 134]) {
      const grad = ctx.createLinearGradient(fx, 24, fx + 108, 104);
      grad.addColorStop(0, '#fde68a');
      grad.addColorStop(1, '#b45309');
      ctx.fillStyle = grad;
      ctx.fillRect(fx, 24, 108, 80);

      ctx.fillStyle = 'rgba(41, 29, 18, 0.72)';
      ctx.beginPath();
      ctx.arc(fx + 54, 58, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(fx + 28, 78, 52, 18);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedFilmstripFrameTexture = tex;
  return tex;
}

function getWikiCardTexture(): THREE.CanvasTexture {
  if (cachedWikiCardTexture !== null) {
    return cachedWikiCardTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(6, 6, 180, 228);
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 180, 228);

    // Wiki top title bar + blue infobox + hyperlinks + [citation needed]
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(18, 18, 156, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 14px serif';
    ctx.fillText('WIKI · 47 TABS', 26, 35);

    // Infobox on right
    ctx.fillStyle = '#dbeafe';
    ctx.fillRect(114, 52, 58, 88);
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2;
    ctx.strokeRect(114, 52, 58, 88);

    // Article paragraphs & blue hyperlink bars
    for (let y = 56; y < 206; y += 18) {
      const maxW = y < 145 ? 86 : 148;
      ctx.fillStyle = y % 36 === 20 ? '#2563eb' : '#475569';
      ctx.fillRect(18, y, maxW, 7);
    }

    ctx.fillStyle = '#dc2626';
    ctx.font = '700 13px monospace';
    ctx.fillText('[citation?!]', 22, 222);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedWikiCardTexture = tex;
  return tex;
}

function createVfxStarGeometry(outerR: number, innerR: number, depth: number): THREE.ExtrudeGeometry {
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
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.center();
  return geo;
}

function createVfxHeartGeometry(size: number, depth: number): THREE.ExtrudeGeometry {
  const s = size;
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.85 * s);
  shape.bezierCurveTo(1.15 * s, -0.15 * s, 1.15 * s, 0.85 * s, 0, 0.38 * s);
  shape.bezierCurveTo(-1.15 * s, 0.85 * s, -1.15 * s, -0.15 * s, 0, -0.85 * s);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.center();
  return geo;
}

function elementPalette(element: ElementType | undefined): { primary: number; secondary: number } {
  if (element === undefined) {
    return { primary: 0xfef08a, secondary: 0xf97316 };
  }
  switch (element) {
    case 'reality':
      return { primary: 0xfde047, secondary: 0xf97316 };
    case 'brainrot':
      return { primary: 0xd946ef, secondary: 0x7c3aed };
    case 'audit':
      return { primary: 0x38bdf8, secondary: 0x2563eb };
    case 'entropy':
      return { primary: 0xfb7185, secondary: 0xbe123c };
    case 'support':
      return { primary: 0x6ee7b7, secondary: 0xfbbf24 };
    default:
      return assertNever(element);
  }
}

function computeSweepAngle(origin: THREE.Vector3, actorPos: THREE.Vector3 | undefined): number {
  if (actorPos !== undefined) {
    const dx = origin.x - actorPos.x;
    const dz = origin.z - actorPos.z;
    if (dx * dx + dz * dz > 0.04) {
      return Math.atan2(dx, dz);
    }
  }
  return Math.atan2(1, -0.72);
}

export class VfxSystem {
  public readonly root = new THREE.Group();
  private readonly active: ActiveEffect[] = [];

  private shakeTimer = 0;
  private shakeDuration = 0;
  private shakeIntensity = 0;
  private readonly shakeOffset = new THREE.Vector3();
  private hitStopRemaining = 0;

  public triggerScreenShake(intensity: number, durationSec = 0.28): void {
    if (intensity >= this.shakeIntensity || this.shakeTimer >= this.shakeDuration) {
      this.shakeIntensity = intensity;
      this.shakeDuration = Math.max(0.05, durationSec);
      this.shakeTimer = 0;
    }
  }

  public triggerHitStop(durationSec: number): void {
    this.hitStopRemaining = Math.max(this.hitStopRemaining, durationSec);
  }

  public stepTiming(
    rawDt: number,
    elapsed: number,
  ): { readonly scaledDt: number; readonly shakeOffset: THREE.Vector3 } {
    let scaledDt = rawDt;
    if (this.hitStopRemaining > 0) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - rawDt);
      scaledDt = rawDt * 0.06;
    }

    if (this.shakeTimer < this.shakeDuration) {
      this.shakeTimer += rawDt;
      const decay = 1 - Math.min(1, this.shakeTimer / this.shakeDuration);
      const mag = this.shakeIntensity * decay * decay;
      this.shakeOffset.set(
        Math.sin(elapsed * 67.0) * mag,
        Math.cos(elapsed * 53.0) * mag * 0.75,
        Math.sin(elapsed * 41.0) * mag * 0.4,
      );
    } else {
      this.shakeOffset.set(0, 0, 0);
      this.shakeIntensity = 0;
    }

    return { scaledDt, shakeOffset: this.shakeOffset };
  }

  public spawn(kind: VfxKind, origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    switch (kind) {
      case 'vacuum':
        this.spawnVacuum(origin, options);
        break;
      case 'aura':
        this.spawnAura(origin, options);
        break;
      case 'slash':
        this.spawnSlash(origin, options);
        break;
      case 'bolt':
        this.spawnBolt(origin, options);
        break;
      case 'heal':
        this.spawnHeal(origin, options);
        break;
      case 'debuff':
        this.spawnDebuff(origin, options);
        break;
      case 'burst':
        this.spawnBurst(origin, options);
        break;
      case 'prius_charge':
        this.spawnPriusCharge(origin, options);
        break;
      case 'forklift':
        this.spawnForklift(origin, options);
        break;
      case 'crispr':
        this.spawnCrispr(origin, options);
        break;
      case 'boof':
        this.spawnBoof(origin, options);
        break;
      case 'bar_fail':
        this.spawnBarFail(origin, options);
        break;
      case 'sat_beam':
        this.spawnSatBeam(origin, options);
        break;
      case 'jumpscare':
        this.spawnJumpscare(origin, options);
        break;
      case 'gaster_beam':
        this.spawnGasterBeam(origin, options);
        break;
      case 'november_rain':
        this.spawnNovemberRain(origin, options);
        break;
      case 'h100_overdrive':
        this.spawnH100Overdrive(origin, options);
        break;
      case 'empathy':
        this.spawnEmpathy(origin, options);
        break;
      case 'tea_sip':
        this.spawnTeaSip(origin, options);
        break;
      case 'contract_seal':
        this.spawnContractSeal(origin, options);
        break;
      case 'coin_blitz':
        this.spawnCoinBlitz(origin, options);
        break;
      case 'invoice_beam':
        this.spawnInvoiceBeam(origin, options);
        break;
      case 'terminal_hack':
        this.spawnTerminalHack(origin, options);
        break;
      case 'cat_claws':
        this.spawnCatClaws(origin, options);
        break;
      case 'bubbles':
        this.spawnBubbles(origin, options);
        break;
      case 'defib_shock':
        this.spawnDefibShock(origin, options);
        break;
      case 'chat_barrage':
        this.spawnChatBarrage(origin, options);
        break;
      case 'spin_dash':
        this.spawnSpinDash(origin, options);
        break;
      case 'magelight':
        this.spawnMagelight(origin, options);
        break;
      case 'queue_pop':
        this.spawnQueuePop(origin, options);
        break;
      case 'leather_shield':
        this.spawnLeatherShield(origin, options);
        break;
      case 'rollback_clock':
        this.spawnRollbackClock(origin, options);
        break;
      case 'doomer_cloud':
        this.spawnDoomerCloud(origin, options);
        break;
      case 'surreal_text':
        this.spawnSurrealText(origin, options);
        break;
      case 'monster_can':
        this.spawnMonsterCan(origin, options);
        break;
      case 'cinema_reel':
        this.spawnCinemaReel(origin, options);
        break;
      case 'hyundai_drift':
        this.spawnHyundaiDrift(origin, options);
        break;
      case 'pistachio_rush':
        this.spawnPistachioRush(origin, options);
        break;
      case 'wrench_throw':
        this.spawnWrenchThrow(origin, options);
        break;
      case 'leaf_vortex':
        this.spawnLeafVortex(origin, options);
        break;
      case 'stanley_doors':
        this.spawnStanleyDoors(origin, options);
        break;
      case 'med_cross':
        this.spawnMedCross(origin, options);
        break;
      case 'ems_triage':
        this.spawnEmsTriage(origin, options);
        break;
      case 'mute_vanish':
        this.spawnMuteVanish(origin, options);
        break;
      case 'fuji_slash':
        this.spawnFujiSlash(origin, options);
        break;
      case 'halberd_cleave':
        this.spawnHalberdCleave(origin, options);
        break;
      case 'soviet_anvil':
        this.spawnSovietAnvil(origin, options);
        break;
      case 'wheat_aura':
        this.spawnWheatAura(origin, options);
        break;
      case 'nord_cleave':
        this.spawnNordCleave(origin, options);
        break;
      case 'gavel_slam':
        this.spawnGavelSlam(origin, options);
        break;
      case 'gene_helix':
        this.spawnGeneHelix(origin, options);
        break;
      case 'bio_plume':
        this.spawnBioPlume(origin, options);
        break;
      case 'gaslight_wiki':
        this.spawnGaslightWiki(origin, options);
        break;
      case 'poop_sling':
        this.spawnPoopSling(origin, options);
        break;
      default:
        assertNever(kind);
    }
  }

  public tick(dt: number, elapsed: number, camera: THREE.PerspectiveCamera): void {
    for (let i = this.active.length - 1; i >= 0; i -= 1) {
      const fx = this.active[i];
      if (fx === undefined) continue;

      fx.elapsed += dt;
      const p = Math.min(1, fx.elapsed / fx.duration);

      for (const u of fx.shaderUniforms) {
        u.uProgress.value = p;
        u.uTime.value = elapsed;
      }
      for (const obj of fx.faceCameraMeshes) {
        obj.quaternion.copy(camera.quaternion);
      }

      fx.onUpdate(p, dt, elapsed);

      if (fx.elapsed >= fx.duration) {
        this.root.remove(fx.group);
        for (const g of fx.geometries) {
          g.dispose();
        }
        for (const m of fx.materials) {
          m.dispose();
        }
        this.active.splice(i, 1);
      }
    }
  }

  public dispose(): void {
    for (const fx of this.active) {
      this.root.remove(fx.group);
      for (const g of fx.geometries) {
        g.dispose();
      }
      for (const m of fx.materials) {
        m.dispose();
      }
    }
    this.active.length = 0;
  }

  private spawnVacuum(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };
    const vortexMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: VORTEX_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(0xc4b5fd) },
        uColorB: { value: new THREE.Color(0x7c3aed) },
      },
    });
    materials.push(vortexMat);

    const dustMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: VORTEX_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(0xd6bfa2) },
        uColorB: { value: new THREE.Color(0x8b7355) },
      },
    });
    materials.push(dustMat);

    const planeGeo = new THREE.PlaneGeometry(3.4 * scale, 3.4 * scale);
    geometries.push(planeGeo);

    const innerVortex = new THREE.Mesh(planeGeo, vortexMat);
    const outerDust = new THREE.Mesh(planeGeo, dustMat);
    outerDust.scale.setScalar(1.22);
    group.add(outerDust, innerVortex);

    const count = 34;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      seeds[i * 3] = Math.random() * Math.PI * 2;
      seeds[i * 3 + 1] = 0.4 + Math.random() * 1.4;
      seeds[i * 3 + 2] = (Math.random() - 0.5) * 1.8;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xe9d5ff,
      map: getSoftMoteTexture(),
      size: 0.18 * scale,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.22,
      elapsed: 0,
      faceCameraMeshes: [innerVortex, outerDust],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p) => {
        const expand = 0.65 + p * 0.65;
        innerVortex.scale.setScalar(expand);
        outerDust.scale.setScalar(expand * 1.24);
        ptsMat.opacity = Math.sin(p * Math.PI);

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < count; i += 1) {
            const baseAng = seeds[i * 3] ?? 0;
            const radius = (seeds[i * 3 + 1] ?? 1) * (0.5 + p * 0.9) * scale;
            const height = (seeds[i * 3 + 2] ?? 0) * scale + (p - 0.5) * 0.6;
            const ang = baseAng + p * 11.0;
            posAttr.setXYZ(i, Math.cos(ang) * radius, height, Math.sin(ang) * radius * 0.65);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  private spawnAura(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const primaryHex = options?.tintHex ?? 0xd8b4fe;
    const secondaryHex = options?.tintHex ?? 0x9333ea;

    const uProgress = { value: 0 };
    const uTime = { value: 0 };
    const auraMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: AURA_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(primaryHex) },
        uColorB: { value: new THREE.Color(secondaryHex) },
      },
    });
    materials.push(auraMat);

    const cylGeo = new THREE.CylinderGeometry(0.95 * scale, 1.18 * scale, 3.1 * scale, 24, 1, true);
    const sheetGeo = new THREE.PlaneGeometry(2.45 * scale, 3.25 * scale);
    geometries.push(cylGeo, sheetGeo);

    const cyl = new THREE.Mesh(cylGeo, auraMat);
    cyl.position.y = 1.55 * scale;
    const sheet = new THREE.Mesh(sheetGeo, auraMat);
    sheet.position.y = 1.6 * scale;
    group.add(cyl, sheet);

    const ringGeo = new THREE.RingGeometry(0.75 * scale, 1.25 * scale, 32);
    geometries.push(ringGeo);
    const ringMat = new THREE.MeshBasicMaterial({
      color: primaryHex,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ringMat);
    const groundRing = new THREE.Mesh(ringGeo, ringMat);
    groundRing.rotation.x = -Math.PI * 0.5;
    groundRing.position.y = 0.03;
    group.add(groundRing);

    const count = 30;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.35 + Math.random() * 0.85;
      seeds[i * 3] = Math.cos(ang) * rad * scale;
      seeds[i * 3 + 1] = Math.random();
      seeds[i * 3 + 2] = Math.sin(ang) * rad * scale;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xf3e8ff,
      map: getSoftMoteTexture(),
      size: 0.17 * scale,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.26,
      elapsed: 0,
      faceCameraMeshes: [sheet],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        cyl.rotation.y += dt * 3.5;
        groundRing.scale.setScalar(0.85 + p * 0.55);
        ringMat.opacity = Math.sin(p * Math.PI) * 0.85;
        ptsMat.opacity = Math.sin(p * Math.PI);

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < count; i += 1) {
            const sx = seeds[i * 3] ?? 0;
            const sy = ((seeds[i * 3 + 1] ?? 0) + p * 1.4) % 1.0;
            const sz = seeds[i * 3 + 2] ?? 0;
            posAttr.setXYZ(i, sx, sy * 3.1 * scale, sz);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  private spawnSlash(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const pal = elementPalette(options?.element);
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };
    const slashMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: SLASH_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uColorA: { value: new THREE.Color(pal.primary) },
        uColorB: { value: new THREE.Color(pal.secondary) },
      },
    });
    materials.push(slashMat);

    const arcGeo = new THREE.PlaneGeometry(3.1 * scale, 3.1 * scale);
    geometries.push(arcGeo);
    const holder = new THREE.Group();
    const slashMesh = new THREE.Mesh(arcGeo, slashMat);
    slashMesh.rotation.z = -0.62;
    holder.add(slashMesh);
    group.add(holder);

    this.root.add(group);
    this.active.push({
      group,
      duration: 0.95,
      elapsed: 0,
      faceCameraMeshes: [holder],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p) => {
        slashMesh.scale.setScalar(0.85 + p * 0.35);
      },
    });
  }

  private spawnBolt(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const pal = elementPalette(options?.element ?? 'audit');
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: pal.primary,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    materials.push(coreMat, glowMat);

    const segCount = 6;
    const beamHeight = 7.5;
    const segH = beamHeight / segCount;
    const segGeo = new THREE.CylinderGeometry(0.08 * scale, 0.1 * scale, segH * 1.12, 8);
    const outerGeo = new THREE.CylinderGeometry(0.24 * scale, 0.28 * scale, segH * 1.12, 8);
    geometries.push(segGeo, outerGeo);

    let prevX = 0;
    let prevZ = 0;
    for (let s = 0; s < segCount; s += 1) {
      const nextX = s === segCount - 1 ? 0 : (Math.random() - 0.5) * 0.75;
      const nextZ = s === segCount - 1 ? 0 : (Math.random() - 0.5) * 0.75;
      const midX = (prevX + nextX) * 0.5;
      const midZ = (prevZ + nextZ) * 0.5;
      const y = beamHeight - (s + 0.5) * segH;

      const coreSeg = new THREE.Mesh(segGeo, coreMat);
      coreSeg.position.set(midX, y, midZ);
      coreSeg.rotation.z = (nextX - prevX) * 0.55;
      coreSeg.rotation.x = -(nextZ - prevZ) * 0.55;

      const glowSeg = new THREE.Mesh(outerGeo, glowMat);
      glowSeg.position.copy(coreSeg.position);
      glowSeg.rotation.copy(coreSeg.rotation);
      group.add(glowSeg, coreSeg);

      prevX = nextX;
      prevZ = nextZ;
    }

    const shockGeo = new THREE.RingGeometry(0.35 * scale, 0.85 * scale, 32);
    geometries.push(shockGeo);
    const shockRing = new THREE.Mesh(shockGeo, glowMat);
    shockRing.rotation.x = -Math.PI * 0.5;
    shockRing.position.y = 0.04;
    group.add(shockRing);

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.12,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const flicker = p < 0.55 ? (Math.sin(p * 70) > -0.3 ? 1 : 0.35) : 1 - (p - 0.55) / 0.45;
        coreMat.opacity = Math.max(0, flicker);
        glowMat.opacity = Math.max(0, flicker * 0.82);
        shockRing.scale.setScalar(0.7 + p * 2.1);
      },
    });
  }

  private spawnHeal(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const primaryColor = options?.tintHex ?? 0x34d399;
    const accentColor = 0xfde047;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.05, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const ringGeo = new THREE.TorusGeometry(0.95 * scale, 0.045 * scale, 10, 36);
    geometries.push(ringGeo);

    const rings: THREE.Mesh[] = [];
    const ringMats: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 3; i += 1) {
      const m = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? primaryColor : accentColor,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      materials.push(m);
      ringMats.push(m);
      const r = new THREE.Mesh(ringGeo, m);
      r.rotation.x = Math.PI * 0.5;
      group.add(r);
      rings.push(r);
    }

    const count = 28;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      seeds[i * 3] = Math.random() * Math.PI * 2;
      seeds[i * 3 + 1] = 0.45 + Math.random() * 0.65;
      seeds[i * 3 + 2] = Math.random() * 1.4;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xa7f3d0,
      map: getSoftMoteTexture(),
      size: 0.18 * scale,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.22,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        for (let i = 0; i < rings.length; i += 1) {
          const ring = rings[i];
          const mat = ringMats[i];
          if (ring === undefined || mat === undefined) continue;
          const localP = Math.max(0, Math.min(1, (p - i * 0.14) / 0.72));
          ring.position.y = localP * 2.4 * scale;
          ring.scale.setScalar(1.05 - localP * 0.28);
          mat.opacity = Math.sin(localP * Math.PI) * 0.9;
        }
        ptsMat.opacity = Math.sin(p * Math.PI);
        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < count; i += 1) {
            const ang = (seeds[i * 3] ?? 0) + p * 4.2;
            const rad = (seeds[i * 3 + 1] ?? 0.6) * scale;
            const y = ((seeds[i * 3 + 2] ?? 0) + p * 2.2) * scale;
            posAttr.setXYZ(i, Math.cos(ang) * rad, y, Math.sin(ang) * rad);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  private spawnDebuff(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.05, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const outerGeo = new THREE.TorusGeometry(1.22 * scale, 0.055 * scale, 8, 6);
    const innerGeo = new THREE.TorusGeometry(0.88 * scale, 0.04 * scale, 8, 24);
    geometries.push(outerGeo, innerGeo);

    const crimsonMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const darkVioletMat = new THREE.MeshBasicMaterial({
      color: 0x9333ea,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(crimsonMat, darkVioletMat);

    const hexRune = new THREE.Mesh(outerGeo, crimsonMat);
    hexRune.rotation.x = Math.PI * 0.5;
    const innerRune = new THREE.Mesh(innerGeo, darkVioletMat);
    innerRune.rotation.x = Math.PI * 0.5;
    group.add(hexRune, innerRune);

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.15,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const y = (1 - Math.min(1, p * 1.25)) * 2.35 * scale + 0.12;
        hexRune.position.y = y;
        innerRune.position.y = y * 0.85;
        hexRune.rotation.z += dt * 4.5;
        innerRune.rotation.z -= dt * 5.5;
        const squeeze = 1.25 - p * 0.42;
        hexRune.scale.setScalar(squeeze);
        innerRune.scale.setScalar(squeeze);
        const fade = Math.sin(p * Math.PI);
        crimsonMat.opacity = fade * 0.95;
        darkVioletMat.opacity = fade * 0.8;
      },
    });
  }

  private spawnBurst(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const pal = elementPalette(options?.element);
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };
    const starMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: STARBURST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(pal.primary) },
        uColorB: { value: new THREE.Color(pal.secondary) },
      },
    });
    materials.push(starMat);

    const flashGeo = new THREE.PlaneGeometry(2.6 * scale, 2.6 * scale);
    geometries.push(flashGeo);
    const starPlane = new THREE.Mesh(flashGeo, starMat);
    group.add(starPlane);

    const count = 32;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = (2.4 + Math.random() * 3.8) * scale;
      velocities[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
      velocities[i * 3 + 1] = Math.cos(phi) * speed + 1.2;
      velocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: pal.primary,
      map: getSoftMoteTexture(),
      size: 0.2 * scale,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 0.92,
      elapsed: 0,
      faceCameraMeshes: [starPlane],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p) => {
        starPlane.scale.setScalar(0.55 + p * 0.95);
        ptsMat.opacity = 1 - p * p;

        const t = p * 0.4;
        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < count; i += 1) {
            const vx = velocities[i * 3] ?? 0;
            const vy = velocities[i * 3 + 1] ?? 0;
            const vz = velocities[i * 3 + 2] ?? 0;
            posAttr.setXYZ(i, vx * t, vy * t - 4.5 * t * t, vz * t);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 1. prius_charge: Twin dazzling golden-white headlight cones + dust streak sweeping horizontally across the arena into the target!
  private spawnPriusCharge(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.03, origin.z);
    group.rotation.y = computeSweepAngle(origin, options?.actorPos);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const headlightCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beamConeMat = new THREE.MeshBasicMaterial({
      color: 0xfff0a8,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const innerConeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const hybridBadgeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dustStreakMat = new THREE.MeshBasicMaterial({
      color: 0xe6c280,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    materials.push(headlightCoreMat, beamConeMat, innerConeMat, hybridBadgeMat, dustStreakMat);

    // Sweeping Prius front headlight carriage moving along local +Z into (0, 0, 0)
    const carRig = new THREE.Group();
    const bulbGeo = new THREE.SphereGeometry(0.21 * scale, 12, 10);
    const outerConeGeo = new THREE.ConeGeometry(0.74 * scale, 4.4 * scale, 18, 1, true);
    const innerConeGeo = new THREE.ConeGeometry(0.32 * scale, 3.8 * scale, 14, 1, true);
    geometries.push(bulbGeo, outerConeGeo, innerConeGeo);

    for (const side of [-1, 1]) {
      const bulb = new THREE.Mesh(bulbGeo, headlightCoreMat);
      bulb.position.set(side * 0.52 * scale, 0.64 * scale, 0);
      carRig.add(bulb);

      // Cone tip at headlamp pointing forward (+Z)
      const outerCone = new THREE.Mesh(outerConeGeo, beamConeMat);
      outerCone.rotation.x = -Math.PI * 0.5;
      outerCone.position.set(side * 0.54 * scale, 0.58 * scale, 2.2 * scale);
      carRig.add(outerCone);

      const innerCone = new THREE.Mesh(innerConeGeo, innerConeMat);
      innerCone.rotation.x = -Math.PI * 0.5;
      innerCone.position.set(side * 0.54 * scale, 0.58 * scale, 1.9 * scale);
      carRig.add(innerCone);
    }

    // Glowing cyan hybrid front grille emblem & aerodynamic speed lines
    const grilleGeo = new THREE.BoxGeometry(0.78 * scale, 0.1 * scale, 0.14 * scale);
    const streakBarGeo = new THREE.BoxGeometry(0.05 * scale, 0.06 * scale, 2.8 * scale);
    geometries.push(grilleGeo, streakBarGeo);

    const grille = new THREE.Mesh(grilleGeo, hybridBadgeMat);
    grille.position.set(0, 0.54 * scale, 0.04);
    carRig.add(grille);

    for (const side of [-1, 1]) {
      const speedLine = new THREE.Mesh(streakBarGeo, headlightCoreMat);
      speedLine.position.set(side * 0.92 * scale, 0.72 * scale, -1.2 * scale);
      carRig.add(speedLine);
    }
    group.add(carRig);

    // Sweeping horizontal road dust streak & twin glowing tire tracks on arena floor
    const wakeGeo = new THREE.PlaneGeometry(1.95 * scale, 6.4 * scale);
    const tireGeo = new THREE.PlaneGeometry(0.14 * scale, 6.2 * scale);
    geometries.push(wakeGeo, tireGeo);

    const dustWake = new THREE.Mesh(wakeGeo, dustStreakMat);
    dustWake.rotation.x = -Math.PI * 0.5;
    dustWake.position.set(0, 0.02, -2.2 * scale);
    group.add(dustWake);

    for (const side of [-1, 1]) {
      const tireTrack = new THREE.Mesh(tireGeo, beamConeMat);
      tireTrack.rotation.x = -Math.PI * 0.5;
      tireTrack.position.set(side * 0.56 * scale, 0.03, -2.1 * scale);
      group.add(tireTrack);
    }

    // Swirling golden dust plume motes kicked up behind the sweeping headlights
    const count = 42;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      seeds[i * 3] = (Math.random() - 0.5) * 2.2 * scale;
      seeds[i * 3 + 1] = Math.random() * 1.3 * scale;
      seeds[i * 3 + 2] = -Math.random() * 5.4 * scale;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfde68a,
      map: getSoftMoteTexture(),
      size: 0.28 * scale,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.triggerScreenShake(0.24, 0.34);
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.28,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const rush = 1 - Math.pow(1 - p, 2.2);
        const zPos = (-5.2 + rush * 6.6) * scale;
        carRig.position.z = zPos;

        const fade = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;
        headlightCoreMat.opacity = fade;
        beamConeMat.opacity = fade * 0.58;
        innerConeMat.opacity = fade * 0.82;
        hybridBadgeMat.opacity = fade * 0.95;
        dustStreakMat.opacity = Math.sin(p * Math.PI) * 0.52;
        ptsMat.opacity = Math.sin(p * Math.PI) * 0.9;

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < count; i += 1) {
            const sx = (seeds[i * 3] ?? 0) * (1 + p * 0.55);
            const sy = (seeds[i * 3 + 1] ?? 0) * (0.3 + p * 1.25);
            const sz = (seeds[i * 3 + 2] ?? 0) + rush * 3.2 * scale;
            posAttr.setXYZ(i, sx, sy, sz);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 2. forklift: Giant glowing yellow hydraulic pallet forks descending swiftly from above onto the target with earth-shake impact ring!
  private spawnForklift(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    group.rotation.y = computeSweepAngle(origin, options?.actorPos);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const oshaYellowMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xeab308,
      emissiveIntensity: 1.5,
      roughness: 0.25,
      metalness: 0.65,
      transparent: true,
      opacity: 1,
    });
    const mastSteelMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x0f172a,
      roughness: 0.35,
      metalness: 0.85,
      transparent: true,
      opacity: 1,
    });
    const pistonChromeMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfef08a,
      emissiveIntensity: 0.7,
      roughness: 0.15,
      metalness: 0.95,
      transparent: true,
      opacity: 1,
    });
    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(oshaYellowMat, mastSteelMat, pistonChromeMat, shockMat);

    // Hydraulic mast + backrest carriage + giant twin glowing yellow L-shaped pallet forks
    const forkAssembly = new THREE.Group();
    const tineGeo = new THREE.BoxGeometry(0.26 * scale, 0.13 * scale, 2.15 * scale);
    const shankGeo = new THREE.BoxGeometry(0.26 * scale, 1.55 * scale, 0.16 * scale);
    const mastRailGeo = new THREE.BoxGeometry(0.16 * scale, 3.2 * scale, 0.2 * scale);
    const crossBarGeo = new THREE.BoxGeometry(1.56 * scale, 0.22 * scale, 0.14 * scale);
    const ramGeo = new THREE.CylinderGeometry(0.11 * scale, 0.13 * scale, 2.8 * scale, 12);
    geometries.push(tineGeo, shankGeo, mastRailGeo, crossBarGeo, ramGeo);

    for (const side of [-1, 1]) {
      const tine = new THREE.Mesh(tineGeo, oshaYellowMat);
      tine.position.set(side * 0.48 * scale, 0.08 * scale, 0.12 * scale);
      forkAssembly.add(tine);

      const shank = new THREE.Mesh(shankGeo, oshaYellowMat);
      shank.position.set(side * 0.48 * scale, 0.84 * scale, -0.88 * scale);
      forkAssembly.add(shank);

      const rail = new THREE.Mesh(mastRailGeo, mastSteelMat);
      rail.position.set(side * 0.72 * scale, 1.72 * scale, -1.02 * scale);
      forkAssembly.add(rail);
    }

    for (const barY of [0.46, 0.98, 1.48]) {
      const crossBar = new THREE.Mesh(crossBarGeo, barY === 0.98 ? oshaYellowMat : mastSteelMat);
      crossBar.position.set(0, barY * scale, -0.96 * scale);
      forkAssembly.add(crossBar);
    }

    const hydraulicRam = new THREE.Mesh(ramGeo, pistonChromeMat);
    hydraulicRam.position.set(0, 1.85 * scale, -1.04 * scale);
    forkAssembly.add(hydraulicRam);
    group.add(forkAssembly);

    // Concentric Earth-Shake Impact Rings
    const outerShockGeo = new THREE.RingGeometry(0.75 * scale, 1.25 * scale, 36);
    const torusShockGeo = new THREE.TorusGeometry(1.05 * scale, 0.08 * scale, 10, 36);
    geometries.push(outerShockGeo, torusShockGeo);

    const shockRing = new THREE.Mesh(outerShockGeo, shockMat);
    shockRing.rotation.x = -Math.PI * 0.5;
    shockRing.position.y = 0.04;
    const shockTorus = new THREE.Mesh(torusShockGeo, shockMat);
    shockTorus.rotation.x = Math.PI * 0.5;
    shockTorus.position.y = 0.08;
    group.add(shockRing, shockTorus);

    let slammed = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.38,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const impactAt = 0.36;
        if (p < impactAt) {
          const drop = Math.pow(p / impactAt, 2.4);
          forkAssembly.position.y = (1 - drop) * 5.6 * scale;
          shockMat.opacity = 0;
        } else {
          if (!slammed) {
            slammed = true;
            this.triggerScreenShake(0.38, 0.36);
            this.triggerHitStop(0.05);
          }
          const afterP = (p - impactAt) / (1 - impactAt);
          const bounce = Math.sin(afterP * Math.PI) * 0.14 * (1 - afterP);
          forkAssembly.position.y = bounce * scale;

          const expand = 0.8 + afterP * 2.9;
          shockRing.scale.setScalar(expand);
          shockTorus.scale.setScalar(expand * 0.88);
          shockMat.opacity = Math.max(0, (1 - afterP) * 0.95);

          const fadeOut = afterP < 0.52 ? 1 : 1 - (afterP - 0.52) / 0.48;
          oshaYellowMat.opacity = fadeOut;
          mastSteelMat.opacity = fadeOut;
          pistonChromeMat.opacity = fadeOut;
        }
      },
    });
  }

  // 3. crispr: Spinning 3D double-helix DNA strand materializing and sliced cleanly in two by flashing cyan Cas9 laser blades!
  private spawnCrispr(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const strandAMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const strandBMat = new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const rungMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cas9BladeMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cas9CoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(strandAMat, strandBMat, rungMat, cas9BladeMat, cas9CoreMat);

    const nodeGeo = new THREE.SphereGeometry(0.11 * scale, 10, 8);
    const rungGeo = new THREE.CylinderGeometry(0.032 * scale, 0.032 * scale, 1.12 * scale, 8);
    geometries.push(nodeGeo, rungGeo);

    const lowerHelix = new THREE.Group();
    const upperHelix = new THREE.Group();
    const totalRungs = 16;
    const helixRadius = 0.56 * scale;
    const totalHeight = 2.65 * scale;

    for (let i = 0; i < totalRungs; i += 1) {
      const frac = i / (totalRungs - 1);
      const y = (frac - 0.5) * totalHeight;
      const twist = frac * Math.PI * 3.2;
      const targetHalf = i < totalRungs / 2 ? lowerHelix : upperHelix;

      const rungHolder = new THREE.Group();
      rungHolder.position.y = y;
      rungHolder.rotation.y = twist;

      const nodeA = new THREE.Mesh(nodeGeo, strandAMat);
      nodeA.position.x = -helixRadius;
      const nodeB = new THREE.Mesh(nodeGeo, strandBMat);
      nodeB.position.x = helixRadius;

      const bond = new THREE.Mesh(rungGeo, rungMat);
      bond.rotation.z = Math.PI * 0.5;

      rungHolder.add(nodeA, nodeB, bond);
      targetHalf.add(rungHolder);
    }
    group.add(lowerHelix, upperHelix);

    // Flashing Cyan Cas9 Scissor Laser Blades slicing across y = 0!
    const scissorGroup = new THREE.Group();
    const bladeOuterGeo = new THREE.BoxGeometry(3.4 * scale, 0.045 * scale, 0.34 * scale);
    const bladeCoreGeo = new THREE.BoxGeometry(3.5 * scale, 0.02 * scale, 0.12 * scale);
    const cutRingGeo = new THREE.RingGeometry(0.62 * scale, 1.45 * scale, 36);
    geometries.push(bladeOuterGeo, bladeCoreGeo, cutRingGeo);

    const blade1 = new THREE.Group();
    blade1.add(
      new THREE.Mesh(bladeOuterGeo, cas9BladeMat),
      new THREE.Mesh(bladeCoreGeo, cas9CoreMat),
    );
    const blade2 = new THREE.Group();
    blade2.add(
      new THREE.Mesh(bladeOuterGeo, cas9BladeMat),
      new THREE.Mesh(bladeCoreGeo, cas9CoreMat),
    );
    const cutDisc = new THREE.Mesh(cutRingGeo, cas9BladeMat);
    cutDisc.rotation.x = -Math.PI * 0.5;
    scissorGroup.add(blade1, blade2, cutDisc);
    group.add(scissorGroup);

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.36,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        lowerHelix.rotation.y += dt * 7.6;
        upperHelix.rotation.y += dt * 7.6;

        const matIn = Math.min(1, p / 0.2);
        const fadeOut = p < 0.74 ? 1 : 1 - (p - 0.74) / 0.26;
        const helixAlpha = matIn * fadeOut;
        strandAMat.opacity = helixAlpha;
        strandBMat.opacity = helixAlpha;
        rungMat.opacity = helixAlpha * 0.88;

        // Cas9 Scissor Laser Flash at p = 0.32 .. 0.62
        if (p >= 0.3 && p <= 0.64) {
          const slashP = (p - 0.3) / 0.34;
          const flash = Math.sin(slashP * Math.PI);
          cas9BladeMat.opacity = flash * 0.95;
          cas9CoreMat.opacity = flash;
          const scissorAngle = (1 - slashP) * 0.75 + 0.12;
          blade1.rotation.y = scissorAngle;
          blade2.rotation.y = -scissorAngle;
          cutDisc.scale.setScalar(0.6 + slashP * 1.15);
        } else {
          cas9BladeMat.opacity = 0;
          cas9CoreMat.opacity = 0;
        }

        // Severed upper & lower DNA halves shear cleanly apart after slice!
        if (p > 0.42) {
          const splitP = (p - 0.42) / 0.58;
          const ease = 1 - Math.pow(1 - splitP, 2);
          upperHelix.position.set(ease * 0.72 * scale, ease * 0.52 * scale, -ease * 0.22 * scale);
          upperHelix.rotation.z = -ease * 0.48;
          lowerHelix.position.set(-ease * 0.72 * scale, -ease * 0.38 * scale, ease * 0.22 * scale);
          lowerHelix.rotation.z = ease * 0.42;
        }
      },
    });
  }

  // 4. boof: Comedic deadpan colossal emerald-gold shockwave dome & billowing smoke ring expanding outward with heavy screen shake!
  private spawnBoof(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const emeraldDomeMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const goldShellMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      wireframe: true,
    });
    const smokeMat = new THREE.MeshStandardMaterial({
      color: 0xa7f3d0,
      emissive: 0x065f46,
      emissiveIntensity: 0.55,
      roughness: 0.92,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    materials.push(emeraldDomeMat, goldShellMat, smokeMat);

    // Colossal expanding emerald-gold hemisphere shockwave dome
    const domeGeo = new THREE.SphereGeometry(1.0 * scale, 26, 16, 0, Math.PI * 2, 0, Math.PI * 0.5);
    geometries.push(domeGeo);
    const innerDome = new THREE.Mesh(domeGeo, emeraldDomeMat);
    const outerGoldDome = new THREE.Mesh(domeGeo, goldShellMat);
    group.add(innerDome, outerGoldDome);

    // Billowing 3D smoke torus + 14 rolling cloud puffs expanding radially
    const smokeRingGroup = new THREE.Group();
    const torusGeo = new THREE.TorusGeometry(1.05 * scale, 0.28 * scale, 12, 32);
    const puffGeo = new THREE.SphereGeometry(0.42 * scale, 12, 10);
    geometries.push(torusGeo, puffGeo);

    const smokeTorus = new THREE.Mesh(torusGeo, smokeMat);
    smokeTorus.rotation.x = Math.PI * 0.5;
    smokeTorus.position.y = 0.26 * scale;
    smokeRingGroup.add(smokeTorus);

    const puffs: THREE.Mesh[] = [];
    const puffCount = 14;
    for (let i = 0; i < puffCount; i += 1) {
      const puff = new THREE.Mesh(puffGeo, smokeMat);
      const ang = (i / puffCount) * Math.PI * 2;
      puff.position.set(
        Math.cos(ang) * 1.1 * scale,
        (0.25 + (i % 3) * 0.12) * scale,
        Math.sin(ang) * 1.1 * scale,
      );
      smokeRingGroup.add(puff);
      puffs.push(puff);
    }
    group.add(smokeRingGroup);

    // Heavy comedic deadpan screen shake!
    this.triggerScreenShake(0.46, 0.54);
    this.triggerHitStop(0.055);

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.48,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const ease = 1 - Math.pow(1 - p, 2.5);
        const domeScale = 0.45 + ease * 4.15;
        innerDome.scale.set(domeScale, domeScale * 0.82, domeScale);
        outerGoldDome.scale.set(domeScale * 1.12, domeScale * 0.92, domeScale * 1.12);
        outerGoldDome.rotation.y += dt * 1.8;

        const fade = Math.max(0, 1 - Math.pow(p, 1.4));
        emeraldDomeMat.opacity = fade * 0.68;
        goldShellMat.opacity = fade * 0.55;

        const ringExpand = 0.55 + ease * 3.3;
        smokeRingGroup.scale.set(ringExpand, 1 + ease * 0.55, ringExpand);
        smokeRingGroup.position.y = ease * 0.45 * scale;
        smokeRingGroup.rotation.y += dt * 0.9;
        smokeMat.opacity = Math.sin(Math.min(1, p * 1.15) * Math.PI) * 0.68 * (1 - p * 0.4);

        for (let i = 0; i < puffs.length; i += 1) {
          const puff = puffs[i];
          if (puff !== undefined) {
            const s = 0.85 + Math.sin(p * 5 + i) * 0.25 + p * 0.45;
            puff.scale.setScalar(s);
          }
        }
      },
    });
  }

  // 5. bar_fail: 4 rapid staggered glowing crimson stamp slabs slamming down sequentially onto the targets!
  private spawnBarFail(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const slabGeo = new THREE.BoxGeometry(1.14 * scale, 0.32 * scale, 0.82 * scale);
    const handleStemGeo = new THREE.CylinderGeometry(0.12 * scale, 0.16 * scale, 0.48 * scale, 10);
    const handleKnobGeo = new THREE.SphereGeometry(0.21 * scale, 12, 10);
    const sealPlaneGeo = new THREE.PlaneGeometry(1.42 * scale, 0.92 * scale);
    geometries.push(slabGeo, handleStemGeo, handleKnobGeo, sealPlaneGeo);

    const offsets: readonly [number, number, number][] = [
      [-0.46, -0.34, -0.18],
      [0.48, -0.26, 0.22],
      [-0.36, 0.38, 0.15],
      [0.44, 0.36, -0.24],
    ];

    interface StampUnit {
      readonly holder: THREE.Group;
      readonly seal: THREE.Mesh;
      readonly slabMat: THREE.MeshStandardMaterial;
      readonly glowMat: THREE.MeshBasicMaterial;
      readonly sealMat: THREE.MeshBasicMaterial;
      readonly startP: number;
      impacted: boolean;
    }

    const stamps: StampUnit[] = [];
    for (let i = 0; i < 4; i += 1) {
      const coords = offsets[i] ?? [0, 0, 0];
      const slabMat = new THREE.MeshStandardMaterial({
        color: 0x1a1019,
        emissive: 0x9f1239,
        emissiveIntensity: 0.9,
        roughness: 0.3,
        metalness: 0.78,
        transparent: true,
        opacity: 0,
      });
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xff1e42,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sealMat = new THREE.MeshBasicMaterial({
        map: getFailStampTexture(),
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      materials.push(slabMat, glowMat, sealMat);

      const holder = new THREE.Group();
      holder.position.set(coords[0] * scale, 4.4 * scale, coords[1] * scale);
      holder.rotation.y = coords[2];

      const block = new THREE.Mesh(slabGeo, slabMat);
      block.position.y = 0.18 * scale;
      const underGlow = new THREE.Mesh(slabGeo, glowMat);
      underGlow.scale.set(1.06, 0.35, 1.06);
      underGlow.position.y = 0.06 * scale;

      const stem = new THREE.Mesh(handleStemGeo, slabMat);
      stem.position.y = 0.54 * scale;
      const knob = new THREE.Mesh(handleKnobGeo, glowMat);
      knob.position.y = 0.84 * scale;

      holder.add(block, underGlow, stem, knob);
      group.add(holder);

      const seal = new THREE.Mesh(sealPlaneGeo, sealMat);
      seal.rotation.x = -Math.PI * 0.5;
      seal.rotation.z = -coords[2];
      seal.position.set(coords[0] * scale, 0.03 + i * 0.005, coords[1] * scale);
      group.add(seal);

      stamps.push({
        holder,
        seal,
        slabMat,
        glowMat,
        sealMat,
        startP: i * 0.14,
        impacted: false,
      });
    }

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.36,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const dropSpan = 0.18;
        const fadeOut = p < 0.78 ? 1 : 1 - (p - 0.78) / 0.22;

        for (const st of stamps) {
          if (p < st.startP) {
            st.slabMat.opacity = 0;
            st.glowMat.opacity = 0;
            st.sealMat.opacity = 0;
            continue;
          }
          const local = (p - st.startP) / dropSpan;
          if (local < 1) {
            const slam = local * local;
            st.holder.position.y = (1 - slam) * 4.2 * scale;
            st.slabMat.opacity = Math.min(1, local * 3) * fadeOut;
            st.glowMat.opacity = Math.min(1, local * 3) * 0.85 * fadeOut;
          } else {
            if (!st.impacted) {
              st.impacted = true;
              this.triggerScreenShake(0.18, 0.15);
            }
            const after = p - (st.startP + dropSpan);
            const rebound = Math.sin(Math.min(1, after * 5) * Math.PI) * 0.22;
            st.holder.position.y = rebound * scale;
            st.slabMat.opacity = fadeOut * 0.92;
            st.glowMat.opacity = fadeOut * 0.85;
            st.sealMat.opacity = fadeOut * 0.98;
            st.seal.scale.setScalar(1 + Math.min(0.25, after * 0.5));
          }
        }
      },
    });
  }

  // 6. sat_beam: Giant floating golden monocle lens materializing overhead and firing a piercing golden laser pillar!
  private spawnSatBeam(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const goldRimMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 1.6,
      roughness: 0.18,
      metalness: 0.92,
      transparent: true,
      opacity: 0,
    });
    const lensGlassMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const laserCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const laserOuterMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(goldRimMat, lensGlassMat, laserCoreMat, laserOuterMat);

    // Overhead Giant Floating Golden Monocle Lens Assembly
    const monocleHeight = 4.9 * scale;
    const monocleGroup = new THREE.Group();
    monocleGroup.position.y = monocleHeight;

    const rimGeo = new THREE.TorusGeometry(1.28 * scale, 0.095 * scale, 12, 42);
    const innerCalibGeo = new THREE.TorusGeometry(0.92 * scale, 0.03 * scale, 8, 32);
    const glassGeo = new THREE.CircleGeometry(1.24 * scale, 36);
    const loopGeo = new THREE.TorusGeometry(0.18 * scale, 0.04 * scale, 8, 16);
    const chainBeadGeo = new THREE.SphereGeometry(0.055 * scale, 8, 8);
    geometries.push(rimGeo, innerCalibGeo, glassGeo, loopGeo, chainBeadGeo);

    const monocleRim = new THREE.Mesh(rimGeo, goldRimMat);
    monocleRim.rotation.x = Math.PI * 0.5;
    const innerCalib = new THREE.Mesh(innerCalibGeo, laserOuterMat);
    innerCalib.rotation.x = Math.PI * 0.5;
    const monocleGlass = new THREE.Mesh(glassGeo, lensGlassMat);
    monocleGlass.rotation.x = Math.PI * 0.5;

    // Monocle side gallery lug & dangling golden chain beads!
    const galleryLoop = new THREE.Mesh(loopGeo, goldRimMat);
    galleryLoop.position.set(1.42 * scale, 0, 0);
    monocleGroup.add(monocleRim, innerCalib, monocleGlass, galleryLoop);

    for (let b = 0; b < 7; b += 1) {
      const bead = new THREE.Mesh(chainBeadGeo, goldRimMat);
      bead.position.set((1.5 + b * 0.12) * scale, -Math.pow(b * 0.36, 1.45) * 0.42 * scale, 0);
      monocleGroup.add(bead);
    }
    group.add(monocleGroup);

    // Piercing Golden Orbital Laser Pillar + Ground Solar Shockwave
    const corePillarGeo = new THREE.CylinderGeometry(0.28 * scale, 0.36 * scale, monocleHeight, 18);
    const outerPillarGeo = new THREE.CylinderGeometry(0.68 * scale, 0.88 * scale, monocleHeight, 20, 1, true);
    const groundReticleGeo = new THREE.RingGeometry(0.55 * scale, 1.15 * scale, 36);
    geometries.push(corePillarGeo, outerPillarGeo, groundReticleGeo);

    const corePillar = new THREE.Mesh(corePillarGeo, laserCoreMat);
    corePillar.position.y = monocleHeight * 0.5;
    const outerPillar = new THREE.Mesh(outerPillarGeo, laserOuterMat);
    outerPillar.position.y = monocleHeight * 0.5;

    const groundReticle = new THREE.Mesh(groundReticleGeo, laserOuterMat);
    groundReticle.rotation.x = -Math.PI * 0.5;
    groundReticle.position.y = 0.04;

    group.add(outerPillar, corePillar, groundReticle);

    let fired = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.34,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const fade = p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25;
        const lockIn = Math.min(1, p / 0.24);
        monocleGroup.scale.setScalar(0.5 + lockIn * 0.5);
        monocleGroup.rotation.y += dt * 2.2;
        goldRimMat.opacity = lockIn * fade;
        lensGlassMat.opacity = lockIn * 0.48 * fade;

        if (p < 0.24) {
          groundReticle.scale.setScalar(1.8 - lockIn * 0.9);
          laserOuterMat.opacity = lockIn * 0.65;
          laserCoreMat.opacity = 0;
        } else {
          if (!fired) {
            fired = true;
            this.triggerScreenShake(0.3, 0.34);
          }
          const fireP = (p - 0.24) / 0.76;
          const beamPulse = 0.85 + Math.sin(fireP * 38.0) * 0.15;
          corePillar.scale.set(beamPulse * fade, 1, beamPulse * fade);
          outerPillar.scale.set((1 + fireP * 0.35) * beamPulse, 1, (1 + fireP * 0.35) * beamPulse);
          laserCoreMat.opacity = fade;
          laserOuterMat.opacity = fade * 0.78;
          groundReticle.scale.setScalar(0.9 + fireP * 2.2);
        }
      },
    });
  }

  // 7. jumpscare: High-contrast crimson/white strobe burst + giant snapping metallic animatronic jaw ring clamping around the target!
  private spawnJumpscare(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const strobeMat = new THREE.MeshBasicMaterial({
      color: 0xff0033,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const jawIronMat = new THREE.MeshStandardMaterial({
      color: 0x272a33,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.75,
      roughness: 0.32,
      metalness: 0.9,
      transparent: true,
      opacity: 1,
    });
    const toothMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfecdd3,
      emissiveIntensity: 0.45,
      roughness: 0.22,
      metalness: 0.55,
      transparent: true,
      opacity: 1,
    });
    const opticPinMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(strobeMat, jawIronMat, toothMat, opticPinMat);

    // High-contrast crimson/white billboard strobe burst plane
    const strobeHolder = new THREE.Group();
    const strobeGeo = new THREE.RingGeometry(0.35 * scale, 2.55 * scale, 16);
    geometries.push(strobeGeo);
    const strobeMesh = new THREE.Mesh(strobeGeo, strobeMat);
    strobeHolder.add(strobeMesh);
    group.add(strobeHolder);

    // Giant Snapping Metallic Animatronic Upper & Lower Jaw Semicircles!
    const jawFacing = new THREE.Group();
    const jawArchGeo = new THREE.TorusGeometry(1.26 * scale, 0.14 * scale, 10, 22, Math.PI);
    const toothGeo = new THREE.ConeGeometry(0.125 * scale, 0.46 * scale, 6);
    const pinEyeGeo = new THREE.SphereGeometry(0.11 * scale, 10, 10);
    geometries.push(jawArchGeo, toothGeo, pinEyeGeo);

    const upperJaw = new THREE.Group();
    const lowerJaw = new THREE.Group();

    const upperArch = new THREE.Mesh(jawArchGeo, jawIronMat);
    upperJaw.add(upperArch);

    const lowerArch = new THREE.Mesh(jawArchGeo, jawIronMat);
    lowerArch.rotation.z = Math.PI;
    lowerJaw.add(lowerArch);

    const toothCount = 9;
    for (let i = 0; i < toothCount; i += 1) {
      const ang = (0.1 + (i / (toothCount - 1)) * 0.8) * Math.PI;
      const tx = Math.cos(ang) * 1.24 * scale;
      const ty = Math.sin(ang) * 1.24 * scale;

      const uTooth = new THREE.Mesh(toothGeo, toothMat);
      uTooth.position.set(tx, ty - 0.18 * scale, 0.06 * scale);
      uTooth.rotation.z = ang + Math.PI * 0.5;
      upperJaw.add(uTooth);

      const lTooth = new THREE.Mesh(toothGeo, toothMat);
      lTooth.position.set(tx, -ty + 0.18 * scale, -0.04 * scale);
      lTooth.rotation.z = -ang - Math.PI * 0.5;
      lowerJaw.add(lTooth);
    }

    // Creepy glowing white animatronic pinprick eyes above upper jaw
    for (const side of [-1, 1]) {
      const pinEye = new THREE.Mesh(pinEyeGeo, opticPinMat);
      pinEye.position.set(side * 0.48 * scale, 1.56 * scale, 0.12 * scale);
      upperJaw.add(pinEye);
    }

    jawFacing.add(upperJaw, lowerJaw);
    group.add(jawFacing);

    let clamped = false;
    this.triggerScreenShake(0.32, 0.32);
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.24,
      elapsed: 0,
      faceCameraMeshes: [strobeHolder, jawFacing],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, _dt, elapsed) => {
        // High-contrast crimson / stark white strobe flash
        const isWhite = Math.sin(elapsed * 95.0) > 0;
        strobeMat.color.setHex(isWhite ? 0xffffff : 0xff0033);
        const strobeFade = p < 0.48 ? 0.92 : Math.max(0, (1 - (p - 0.48) / 0.52) * 0.65);
        strobeMat.opacity = strobeFade;
        strobeMesh.scale.setScalar(0.65 + p * 0.85);
        strobeMesh.rotation.z = p * 2.4;

        // Snapping metallic jaws clamp violently at p = 0.36!
        const clampP = Math.min(1, p / 0.36);
        const snapCurve = Math.pow(clampP, 3.0);
        const openPitch = (1 - snapCurve) * 0.86;
        upperJaw.rotation.x = -openPitch;
        lowerJaw.rotation.x = openPitch;
        upperJaw.position.y = (1 - snapCurve) * 0.42 * scale;
        lowerJaw.position.y = -(1 - snapCurve) * 0.42 * scale;
        jawFacing.scale.setScalar(0.75 + Math.sin(Math.min(1, p * 1.4) * Math.PI) * 0.35);

        if (clampP >= 1 && !clamped) {
          clamped = true;
          this.triggerScreenShake(0.38, 0.25);
          this.triggerHitStop(0.055);
        }

        const fadeOut = p < 0.68 ? 1 : 1 - (p - 0.68) / 0.32;
        jawIronMat.opacity = fadeOut;
        toothMat.opacity = fadeOut;
        opticPinMat.opacity = fadeOut;
      },
    });
  }

  // 8. gaster_beam: Wide glowing cyan-white blaster beam sweeping horizontally across the target area with crackling energy rings!
  private spawnGasterBeam(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const baseYaw = computeSweepAngle(origin, options?.actorPos);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const skullWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      transparent: true,
      opacity: 1,
    });
    const beamCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beamCyanMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(skullWhiteMat, beamCoreMat, beamCyanMat);

    // Pivot placed behind/aside along baseYaw so rotating pivot sweeps the beam horizontally right across origin!
    const emitterDist = 4.2 * scale;
    const beamLength = 9.4 * scale;
    const sweepPivot = new THREE.Group();
    sweepPivot.position.set(
      -Math.sin(baseYaw) * emitterDist,
      0.15 * scale,
      -Math.cos(baseYaw) * emitterDist,
    );
    sweepPivot.rotation.y = baseYaw;

    // Stylized Angular Blaster Skull Emitter Head
    const skullTopGeo = new THREE.BoxGeometry(1.18 * scale, 0.72 * scale, 1.35 * scale);
    const snoutGeo = new THREE.ConeGeometry(0.66 * scale, 1.1 * scale, 4);
    const eyeGeo = new THREE.SphereGeometry(0.16 * scale, 10, 10);
    geometries.push(skullTopGeo, snoutGeo, eyeGeo);

    const skullTop = new THREE.Mesh(skullTopGeo, skullWhiteMat);
    skullTop.position.set(0, 0.26 * scale, 0);
    const skullMuzzle = new THREE.Mesh(snoutGeo, skullWhiteMat);
    skullMuzzle.rotation.x = Math.PI * 0.5;
    skullMuzzle.rotation.y = Math.PI * 0.25;
    skullMuzzle.position.set(0, 0.1 * scale, 0.92 * scale);
    sweepPivot.add(skullTop, skullMuzzle);

    for (const side of [-1, 1]) {
      const cyanEye = new THREE.Mesh(eyeGeo, beamCyanMat);
      cyanEye.position.set(side * 0.42 * scale, 0.34 * scale, 0.62 * scale);
      sweepPivot.add(cyanEye);
    }

    // Wide Glowing Cyan-White Blaster Beam Cylinder + 6 Crackling Energy Rings!
    const coreBeamGeo = new THREE.CylinderGeometry(0.36 * scale, 0.42 * scale, beamLength, 18);
    const outerBeamGeo = new THREE.CylinderGeometry(0.84 * scale, 0.96 * scale, beamLength, 20, 1, true);
    const energyRingGeo = new THREE.TorusGeometry(0.95 * scale, 0.065 * scale, 8, 28);
    geometries.push(coreBeamGeo, outerBeamGeo, energyRingGeo);

    const coreBeam = new THREE.Mesh(coreBeamGeo, beamCoreMat);
    coreBeam.rotation.x = Math.PI * 0.5;
    coreBeam.position.z = 1.1 * scale + beamLength * 0.5;

    const outerBeam = new THREE.Mesh(outerBeamGeo, beamCyanMat);
    outerBeam.rotation.x = Math.PI * 0.5;
    outerBeam.position.z = 1.1 * scale + beamLength * 0.5;
    sweepPivot.add(outerBeam, coreBeam);

    const rings: THREE.Mesh[] = [];
    for (let r = 0; r < 6; r += 1) {
      const ring = new THREE.Mesh(energyRingGeo, r % 2 === 0 ? beamCoreMat : beamCyanMat);
      sweepPivot.add(ring);
      rings.push(ring);
    }

    group.add(sweepPivot);

    this.triggerScreenShake(0.34, 0.42);
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.36,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const chargeIn = Math.min(1, p / 0.16);
        const fadeOut = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;

        // Horizontal sweep across the target area
        const sweepYaw = (p - 0.5) * 0.78;
        sweepPivot.rotation.y = baseYaw + sweepYaw;

        const pulse = (0.86 + Math.sin(p * 55.0) * 0.14) * chargeIn * fadeOut;
        coreBeam.scale.set(pulse, 1, pulse);
        outerBeam.scale.set(pulse * 1.12, 1, pulse * 1.12);

        skullWhiteMat.opacity = fadeOut;
        beamCoreMat.opacity = chargeIn * fadeOut;
        beamCyanMat.opacity = chargeIn * fadeOut * 0.82;

        for (let r = 0; r < rings.length; r += 1) {
          const ring = rings[r];
          if (ring !== undefined) {
            const travel = ((p * 2.4 + r / rings.length) % 1.0) * beamLength;
            ring.position.z = 1.1 * scale + travel;
            ring.rotation.z = p * 14.0 + r;
            const ringJitter = 0.85 + Math.sin(p * 42.0 + r * 2.1) * 0.22;
            ring.scale.setScalar(ringJitter);
          }
        }
      },
    });
  }

  // 9. november_rain: Slanting silver-violet freezing rain streaks falling around the caster + blazing DQ-style rising purple flame columns (inspiration4.png)!
  private spawnNovemberRain(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };

    // Freezing glacier-blue / frost-cyan chill aura + icy vapor (Naked Outing!)
    const purpleFlameMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: AURA_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(0xe0f2fe) },
        uColorB: { value: new THREE.Color(0x38bdf8) },
      },
    });
    const deepVioletMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: AURA_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(0xbae6fd) },
        uColorB: { value: new THREE.Color(0x0284c7) },
      },
    });
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const violetRainMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const groundRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const snowflakeMat = new THREE.MeshBasicMaterial({
      color: 0xf0f9ff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(
      purpleFlameMat,
      deepVioletMat,
      rainMat,
      violetRainMat,
      groundRingMat,
      snowflakeMat,
    );

    const innerCylGeo = new THREE.CylinderGeometry(0.92 * scale, 1.15 * scale, 3.45 * scale, 24, 1, true);
    const outerCylGeo = new THREE.CylinderGeometry(1.28 * scale, 1.48 * scale, 3.85 * scale, 24, 1, true);
    const flameSheetGeo = new THREE.PlaneGeometry(2.75 * scale, 3.65 * scale);
    const ringGeo = new THREE.RingGeometry(0.8 * scale, 1.42 * scale, 36);
    geometries.push(innerCylGeo, outerCylGeo, flameSheetGeo, ringGeo);

    const innerFlame = new THREE.Mesh(innerCylGeo, purpleFlameMat);
    innerFlame.position.y = 1.72 * scale;
    const outerFlame = new THREE.Mesh(outerCylGeo, deepVioletMat);
    outerFlame.position.y = 1.92 * scale;
    const flameSheet = new THREE.Mesh(flameSheetGeo, purpleFlameMat);
    flameSheet.position.y = 1.82 * scale;

    const groundRing = new THREE.Mesh(ringGeo, groundRingMat);
    groundRing.rotation.x = -Math.PI * 0.5;
    groundRing.position.y = 0.03;
    group.add(outerFlame, innerFlame, flameSheet, groundRing);

    // 30 Slanting Silver-Violet Freezing Rain Streaks falling around the caster!
    const streakGeo = new THREE.CylinderGeometry(0.018 * scale, 0.014 * scale, 1.05 * scale, 5);
    geometries.push(streakGeo);

    interface RainStreak {
      readonly mesh: THREE.Mesh;
      readonly baseX: number;
      readonly baseZ: number;
      readonly phase: number;
      readonly speed: number;
    }

    const streaks: RainStreak[] = [];
    const slantAngle = 0.28;
    for (let i = 0; i < 30; i += 1) {
      const ang = (i / 30) * Math.PI * 2 + (i % 3) * 0.21;
      const rad = (0.65 + ((i * 37) % 100) * 0.019) * scale;
      const mesh = new THREE.Mesh(streakGeo, i % 2 === 0 ? rainMat : violetRainMat);
      mesh.rotation.z = slantAngle;
      group.add(mesh);
      streaks.push({
        mesh,
        baseX: Math.cos(ang) * rad,
        baseZ: Math.sin(ang) * rad,
        phase: (i * 0.137) % 1.0,
        speed: 1.9 + (i % 4) * 0.32,
      });
    }

    // 10 crisp 6-pointed crystalline snowflake emblems drifting & spinning around the caster
    const flakeBarGeo = new THREE.BoxGeometry(0.36 * scale, 0.045 * scale, 0.02 * scale);
    geometries.push(flakeBarGeo);
    interface SnowFlake {
      readonly holder: THREE.Group;
      readonly ang: number;
      readonly rad: number;
      readonly baseY: number;
      readonly spin: number;
    }
    const flakes: SnowFlake[] = [];
    for (let f = 0; f < 10; f += 1) {
      const holder = new THREE.Group();
      for (let b = 0; b < 3; b += 1) {
        const bar = new THREE.Mesh(flakeBarGeo, snowflakeMat);
        bar.rotation.z = (b / 3) * Math.PI;
        holder.add(bar);
      }
      group.add(holder);
      flakes.push({
        holder,
        ang: (f / 10) * Math.PI * 2,
        rad: (0.95 + (f % 3) * 0.35) * scale,
        baseY: (1.2 + (f % 4) * 0.7) * scale,
        spin: (f % 2 === 0 ? 1 : -1) * (2.6 + (f % 3) * 0.7),
      });
    }

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.55,
      elapsed: 0,
      faceCameraMeshes: [flameSheet, ...flakes.map((fl) => fl.holder)],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        innerFlame.rotation.y += dt * 3.8;
        outerFlame.rotation.y -= dt * 2.6;
        const env = Math.sin(p * Math.PI);
        groundRing.scale.setScalar(0.85 + p * 0.85);
        groundRingMat.opacity = env * 0.88;
        rainMat.opacity = env * 0.92;
        violetRainMat.opacity = env * 0.88;
        snowflakeMat.opacity = env * 0.95;

        const maxH = 4.6 * scale;
        for (const st of streaks) {
          const cycle = (st.phase + p * st.speed) % 1.0;
          const y = (1 - cycle) * maxH + 0.25 * scale;
          const driftX = (cycle - 0.5) * Math.tan(slantAngle) * maxH * 0.45;
          st.mesh.position.set(st.baseX + driftX, y, st.baseZ);
        }

        for (const fl of flakes) {
          const a = fl.ang + p * 2.2;
          const y = Math.max(0.25, fl.baseY - p * 0.85 * scale);
          fl.holder.position.set(Math.cos(a) * fl.rad, y, Math.sin(a) * fl.rad);
          fl.holder.rotation.z += dt * fl.spin;
        }
      },
    });
  }

  // 10. h100_overdrive: Orbital geometric graph-matrix laser grid locking on from above and detonating in bright cyan/violet pillars!
  private spawnH100Overdrive(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const cyanGridMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const violetGridMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreWhiteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(cyanGridMat, violetGridMat, coreWhiteMat);

    // Orbital Geometric Graph-Matrix Laser Grid (overhead + ground projection)
    const skyGrid = new THREE.Group();
    skyGrid.position.y = 3.9 * scale;
    const groundGrid = new THREE.Group();
    groundGrid.position.y = 0.04;

    const lineLen = 2.6 * scale;
    const railGeo = new THREE.BoxGeometry(lineLen, 0.035 * scale, 0.045 * scale);
    const nodeGeo = new THREE.OctahedronGeometry(0.11 * scale, 0);
    const threadGeo = new THREE.CylinderGeometry(0.02 * scale, 0.02 * scale, 3.9 * scale, 6);
    geometries.push(railGeo, nodeGeo, threadGeo);

    const coords = [-0.95, 0, 0.95];
    for (let i = 0; i < coords.length; i += 1) {
      const c = (coords[i] ?? 0) * scale;
      const mat = i === 1 ? cyanGridMat : violetGridMat;

      const sRow = new THREE.Mesh(railGeo, mat);
      sRow.position.z = c;
      const sCol = new THREE.Mesh(railGeo, mat);
      sCol.rotation.y = Math.PI * 0.5;
      sCol.position.x = c;
      skyGrid.add(sRow, sCol);

      const gRow = new THREE.Mesh(railGeo, mat);
      gRow.position.z = c;
      const gCol = new THREE.Mesh(railGeo, mat);
      gCol.rotation.y = Math.PI * 0.5;
      gCol.position.x = c;
      groundGrid.add(gRow, gCol);
    }

    // Graph nodes & vertical lock-on laser threads + 5 Detonation Plasma Pillars!
    const pillarCoreGeo = new THREE.CylinderGeometry(0.18 * scale, 0.24 * scale, 5.2 * scale, 14);
    const pillarSheathGeo = new THREE.CylinderGeometry(0.44 * scale, 0.54 * scale, 5.2 * scale, 16, 1, true);
    const shockSquareGeo = new THREE.RingGeometry(1.1 * scale, 1.45 * scale, 4);
    geometries.push(pillarCoreGeo, pillarSheathGeo, shockSquareGeo);

    const pillarNodes: readonly [number, number, boolean][] = [
      [0, 0, true],
      [-0.95, -0.95, false],
      [0.95, -0.95, false],
      [-0.95, 0.95, false],
      [0.95, 0.95, false],
    ];

    const pillars: THREE.Group[] = [];
    for (const [nx, nz, isCenter] of pillarNodes) {
      const px = nx * scale;
      const pz = nz * scale;

      const node = new THREE.Mesh(nodeGeo, isCenter ? cyanGridMat : violetGridMat);
      node.position.set(px, 0, pz);
      skyGrid.add(node);

      const thread = new THREE.Mesh(threadGeo, cyanGridMat);
      thread.position.set(px, 1.95 * scale, pz);
      group.add(thread);

      const pillarHolder = new THREE.Group();
      pillarHolder.position.set(px, 2.6 * scale, pz);
      const core = new THREE.Mesh(pillarCoreGeo, coreWhiteMat);
      const sheath = new THREE.Mesh(
        pillarSheathGeo,
        isCenter ? cyanGridMat : violetGridMat,
      );
      if (isCenter) {
        pillarHolder.scale.set(1.35, 1, 1.35);
      }
      pillarHolder.add(sheath, core);
      pillarHolder.visible = false;
      group.add(pillarHolder);
      pillars.push(pillarHolder);
    }

    const shockFrame = new THREE.Mesh(shockSquareGeo, cyanGridMat);
    shockFrame.rotation.x = -Math.PI * 0.5;
    shockFrame.rotation.z = Math.PI * 0.25;
    shockFrame.position.y = 0.05;

    group.add(skyGrid, groundGrid, shockFrame);

    let detonated = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.46,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const detonateAt = 0.34;
        const fadeOut = p < 0.74 ? 1 : 1 - (p - 0.74) / 0.26;

        skyGrid.rotation.y += dt * 1.65;
        groundGrid.rotation.y = skyGrid.rotation.y;

        if (p < detonateAt) {
          const lockP = p / detonateAt;
          skyGrid.scale.setScalar(1.45 - lockP * 0.45);
          groundGrid.scale.setScalar(1.45 - lockP * 0.45);
          cyanGridMat.opacity = lockP * 0.92;
          violetGridMat.opacity = lockP * 0.85;
          shockFrame.scale.setScalar(1.6 - lockP * 0.6);
        } else {
          if (!detonated) {
            detonated = true;
            this.triggerScreenShake(0.38, 0.38);
            this.triggerHitStop(0.05);
          }
          const blastP = (p - detonateAt) / (1 - detonateAt);
          const pulse = 0.88 + Math.sin(blastP * 44.0) * 0.14;
          coreWhiteMat.opacity = fadeOut;
          cyanGridMat.opacity = fadeOut * 0.9;
          violetGridMat.opacity = fadeOut * 0.86;
          shockFrame.scale.setScalar(1 + blastP * 2.5);

          for (let i = 0; i < pillars.length; i += 1) {
            const pil = pillars[i];
            if (pil !== undefined) {
              pil.visible = true;
              const baseW = i === 0 ? 1.35 : 0.88;
              pil.scale.set(baseW * pulse * fadeOut, 1, baseW * pulse * fadeOut);
            }
          }
        }
      },
    });
  }

  // 11. empathy: Soft warm golden ascending halo rings & gentle floating light motes!
  private spawnEmpathy(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.04, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const haloColors: readonly number[] = [0xfef3c7, 0xfde68a, 0xfbbf24, 0xfffbeb];
    const haloGeo = new THREE.TorusGeometry(1.06 * scale, 0.042 * scale, 12, 42);
    const veilGeo = new THREE.CylinderGeometry(0.92 * scale, 1.08 * scale, 2.75 * scale, 24, 1, true);
    geometries.push(haloGeo, veilGeo);

    const veilMat = new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(veilMat);
    const warmVeil = new THREE.Mesh(veilGeo, veilMat);
    warmVeil.position.y = 1.38 * scale;
    group.add(warmVeil);

    const halos: THREE.Mesh[] = [];
    const haloMats: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 4; i += 1) {
      const m = new THREE.MeshBasicMaterial({
        color: haloColors[i] ?? 0xfde68a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      materials.push(m);
      haloMats.push(m);

      const h = new THREE.Mesh(haloGeo, m);
      h.rotation.x = Math.PI * 0.5;
      group.add(h);
      halos.push(h);
    }

    // 36 Gentle Floating Warm-Golden Light Motes
    const count = 36;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      seeds[i * 3] = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      seeds[i * 3 + 1] = 0.42 + Math.random() * 0.78;
      seeds[i * 3 + 2] = Math.random() * 1.65;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfff7ed,
      map: getSoftMoteTexture(),
      size: 0.22 * scale,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.42,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const envelope = Math.sin(p * Math.PI);
        veilMat.opacity = envelope * 0.24;

        for (let i = 0; i < halos.length; i += 1) {
          const halo = halos[i];
          const mat = haloMats[i];
          if (halo === undefined || mat === undefined) continue;
          const localP = Math.max(0, Math.min(1, (p - i * 0.12) / 0.64));
          const smooth = 1 - Math.pow(1 - localP, 2);
          halo.position.y = (0.12 + smooth * 2.55) * scale;
          halo.scale.setScalar(1.12 - smooth * 0.26);
          halo.rotation.y = Math.sin(p * 4.0 + i) * 0.12;
          mat.opacity = Math.sin(localP * Math.PI) * 0.92;
        }

        ptsMat.opacity = envelope * 0.95;
        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < count; i += 1) {
            const ang = (seeds[i * 3] ?? 0) + p * 2.4;
            const rad = (seeds[i * 3 + 1] ?? 0.7) * (1 - p * 0.15) * scale;
            const y = ((seeds[i * 3 + 2] ?? 0) + p * 2.15) * scale;
            posAttr.setXYZ(i, Math.cos(ang) * rad, y, Math.sin(ang) * rad);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 12. tea_sip: Steaming warm amber-gold swirling teacup vapor spirals + shimmering golden splash ring!
  private spawnTeaSip(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.04, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };

    const porcelainMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xfde68a,
      emissiveIntensity: 0.45,
      roughness: 0.18,
      metalness: 0.15,
      transparent: true,
      opacity: 1,
    });
    const goldTrimMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 1.15,
      roughness: 0.2,
      metalness: 0.9,
      transparent: true,
      opacity: 1,
    });
    const teaLiquidMat = new THREE.MeshBasicMaterial({
      color: 0xb45309,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    const vaporShaderMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: AURA_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(0xfef3c7) },
        uColorB: { value: new THREE.Color(0xd97706) },
      },
    });
    const splashRingMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dropletMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(
      porcelainMat,
      goldTrimMat,
      teaLiquidMat,
      vaporShaderMat,
      splashRingMat,
      dropletMat,
    );

    // Floating 3D Porcelain & Gold Teacup + Saucer Rig
    const cupRig = new THREE.Group();
    cupRig.position.set(0.32 * scale, 1.15 * scale, 0.42 * scale);

    const saucerGeo = new THREE.CylinderGeometry(0.56 * scale, 0.42 * scale, 0.06 * scale, 20);
    const cupBodyGeo = new THREE.CylinderGeometry(0.38 * scale, 0.24 * scale, 0.44 * scale, 20);
    const cupRimGeo = new THREE.TorusGeometry(0.38 * scale, 0.032 * scale, 10, 24);
    const handleGeo = new THREE.TorusGeometry(0.16 * scale, 0.03 * scale, 8, 16, Math.PI * 1.15);
    const liquidGeo = new THREE.CircleGeometry(0.35 * scale, 20);
    geometries.push(saucerGeo, cupBodyGeo, cupRimGeo, handleGeo, liquidGeo);

    const saucer = new THREE.Mesh(saucerGeo, porcelainMat);
    saucer.position.y = -0.24 * scale;
    const cupBody = new THREE.Mesh(cupBodyGeo, porcelainMat);
    const cupRim = new THREE.Mesh(cupRimGeo, goldTrimMat);
    cupRim.rotation.x = Math.PI * 0.5;
    cupRim.position.y = 0.22 * scale;
    const handle = new THREE.Mesh(handleGeo, goldTrimMat);
    handle.position.set(0.38 * scale, 0.02 * scale, 0);
    handle.rotation.z = -Math.PI * 0.55;
    const teaSurface = new THREE.Mesh(liquidGeo, teaLiquidMat);
    teaSurface.rotation.x = -Math.PI * 0.5;
    teaSurface.position.y = 0.19 * scale;

    cupRig.add(saucer, cupBody, cupRim, handle, teaSurface);
    group.add(cupRig);

    // Swirling Amber-Gold Vapor Spiral Cylinder + Rising Steam Wisp Rings
    const vaporCylGeo = new THREE.CylinderGeometry(0.88 * scale, 0.52 * scale, 2.85 * scale, 24, 1, true);
    const wispRingGeo = new THREE.TorusGeometry(0.68 * scale, 0.038 * scale, 10, 28);
    geometries.push(vaporCylGeo, wispRingGeo);

    const vaporCyl = new THREE.Mesh(vaporCylGeo, vaporShaderMat);
    vaporCyl.position.y = 1.62 * scale;
    group.add(vaporCyl);

    const wispRings: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i += 1) {
      const wisp = new THREE.Mesh(wispRingGeo, splashRingMat);
      wisp.rotation.x = Math.PI * 0.5;
      group.add(wisp);
      wispRings.push(wisp);
    }

    // Shimmering Golden Ground Splash Ring + Crown of 12 Leaping Tea Droplets
    const splashGeo = new THREE.RingGeometry(0.55 * scale, 1.15 * scale, 36);
    const outerSplashGeo = new THREE.TorusGeometry(1.02 * scale, 0.045 * scale, 10, 36);
    const dropGeo = new THREE.SphereGeometry(0.085 * scale, 10, 8);
    geometries.push(splashGeo, outerSplashGeo, dropGeo);

    const splashDisc = new THREE.Mesh(splashGeo, splashRingMat);
    splashDisc.rotation.x = -Math.PI * 0.5;
    splashDisc.position.y = 0.03;
    const splashTorus = new THREE.Mesh(outerSplashGeo, dropletMat);
    splashTorus.rotation.x = Math.PI * 0.5;
    splashTorus.position.y = 0.06;
    group.add(splashDisc, splashTorus);

    const droplets: THREE.Mesh[] = [];
    for (let i = 0; i < 12; i += 1) {
      const d = new THREE.Mesh(dropGeo, dropletMat);
      group.add(d);
      droplets.push(d);
    }

    // Helical Steaming Vapor Motes
    const count = 38;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      seeds[i * 3] = (i / count) * Math.PI * 4;
      seeds[i * 3 + 1] = 0.25 + (i % 5) * 0.14;
      seeds[i * 3 + 2] = (i / count) * 1.4;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfef3c7,
      map: getSoftMoteTexture(),
      size: 0.24 * scale,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.36,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const env = Math.sin(p * Math.PI);
        const fadeOut = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;

        // Gentle ceremonial tea-sip tilt & float
        cupRig.position.y = (1.1 + Math.sin(p * Math.PI) * 0.24) * scale;
        cupRig.rotation.z = Math.sin(p * Math.PI) * 0.34;
        cupRig.rotation.y += dt * 1.8;

        porcelainMat.opacity = fadeOut;
        goldTrimMat.opacity = fadeOut;
        teaLiquidMat.opacity = fadeOut * 0.92;

        vaporCyl.rotation.y += dt * 4.4;
        splashDisc.scale.setScalar(0.65 + p * 1.85);
        splashTorus.scale.setScalar(0.55 + p * 1.95);
        splashRingMat.opacity = env * 0.88;
        dropletMat.opacity = env * 0.95;

        for (let i = 0; i < wispRings.length; i += 1) {
          const wisp = wispRings[i];
          if (wisp === undefined) continue;
          const lp = Math.max(0, Math.min(1, (p - i * 0.14) / 0.72));
          wisp.position.y = (0.85 + lp * 2.15) * scale;
          wisp.scale.setScalar(0.55 + lp * 0.95);
          wisp.rotation.y = lp * 3.2 + i;
          wisp.rotation.x = Math.PI * 0.5 + Math.sin(lp * 6 + i) * 0.22;
        }

        for (let i = 0; i < droplets.length; i += 1) {
          const d = droplets[i];
          if (d === undefined) continue;
          const ang = (i / droplets.length) * Math.PI * 2 + p * 1.2;
          const rad = (0.45 + p * 1.45) * scale;
          const arcY = Math.max(0.05, Math.sin(p * Math.PI) * (0.85 + (i % 3) * 0.22)) * scale;
          d.position.set(Math.cos(ang) * rad, arcY, Math.sin(ang) * rad);
        }

        ptsMat.opacity = env * 0.92;
        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < count; i += 1) {
            const baseA = seeds[i * 3] ?? 0;
            const baseR = seeds[i * 3 + 1] ?? 0.4;
            const baseH = seeds[i * 3 + 2] ?? 0;
            const climb = ((baseH + p * 1.75) % 1.4) / 1.4;
            const ang = baseA + p * 7.2 + climb * 3.4;
            const rad = (baseR + climb * 0.52) * scale;
            posAttr.setXYZ(
              i,
              Math.cos(ang) * rad,
              (0.95 + climb * 2.35) * scale,
              Math.sin(ang) * rad,
            );
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 13. contract_seal: Glowing cream-gold unrolling parchment rune circle + slamming crimson-gold wax seal stamp burst!
  private spawnContractSeal(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const runeMat = new THREE.MeshBasicMaterial({
      map: getContractRuneTexture(),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const waxSealMat = new THREE.MeshBasicMaterial({
      map: getWaxSealTexture(),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const goldRollerMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xb45309,
      emissiveIntensity: 1.0,
      roughness: 0.22,
      metalness: 0.88,
      transparent: true,
      opacity: 1,
    });
    const crimsonBrassMat = new THREE.MeshStandardMaterial({
      color: 0x9f1239,
      emissive: 0xe11d48,
      emissiveIntensity: 0.9,
      roughness: 0.26,
      metalness: 0.75,
      transparent: true,
      opacity: 0,
    });
    const burstRingMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(runeMat, waxSealMat, goldRollerMat, crimsonBrassMat, burstRingMat);

    // Camera-facing Unrolling Parchment Scroll + Slamming Wax Seal Rig
    const scrollFacing = new THREE.Group();
    const parchmentGeo = new THREE.CircleGeometry(1.38 * scale, 40);
    const rollerGeo = new THREE.CylinderGeometry(0.08 * scale, 0.08 * scale, 2.25 * scale, 12);
    const sealGeo = new THREE.CircleGeometry(0.68 * scale, 32);
    const stampDieGeo = new THREE.CylinderGeometry(0.46 * scale, 0.54 * scale, 0.28 * scale, 20);
    const stampHandleGeo = new THREE.CylinderGeometry(0.14 * scale, 0.2 * scale, 0.65 * scale, 12);
    geometries.push(parchmentGeo, rollerGeo, sealGeo, stampDieGeo, stampHandleGeo);

    const parchmentCircle = new THREE.Mesh(parchmentGeo, runeMat);
    const leftRoller = new THREE.Mesh(rollerGeo, goldRollerMat);
    const rightRoller = new THREE.Mesh(rollerGeo, goldRollerMat);

    const waxSealMesh = new THREE.Mesh(sealGeo, waxSealMat);
    waxSealMesh.position.z = 0.04 * scale;

    const stampRig = new THREE.Group();
    const stampDie = new THREE.Mesh(stampDieGeo, crimsonBrassMat);
    stampDie.rotation.x = Math.PI * 0.5;
    const stampHandle = new THREE.Mesh(stampHandleGeo, goldRollerMat);
    stampHandle.rotation.x = Math.PI * 0.5;
    stampHandle.position.z = 0.44 * scale;
    stampRig.add(stampDie, stampHandle);

    scrollFacing.add(parchmentCircle, leftRoller, rightRoller, waxSealMesh, stampRig);
    group.add(scrollFacing);

    // Ground Golden Rune Circle + Crimson-Gold Stamp Shockwave Torus
    const groundRuneGeo = new THREE.CircleGeometry(1.55 * scale, 40);
    const shockTorusGeo = new THREE.TorusGeometry(0.95 * scale, 0.065 * scale, 10, 36);
    geometries.push(groundRuneGeo, shockTorusGeo);

    const groundRune = new THREE.Mesh(groundRuneGeo, runeMat);
    groundRune.rotation.x = -Math.PI * 0.5;
    groundRune.position.y = -origin.y + 0.04;

    const shockTorus = new THREE.Mesh(shockTorusGeo, burstRingMat);
    scrollFacing.add(shockTorus);
    group.add(groundRune);

    // Golden-Crimson Legal Spark Motes
    const count = 30;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      const sp = 1.4 + Math.random() * 2.2;
      seeds[i * 3] = Math.cos(a) * sp * scale;
      seeds[i * 3 + 1] = Math.sin(a) * sp * scale;
      seeds[i * 3 + 2] = (Math.random() - 0.5) * 1.4 * scale;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfde047,
      map: getSoftMoteTexture(),
      size: 0.22 * scale,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    scrollFacing.add(new THREE.Points(ptsGeo, ptsMat));

    let sealed = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.38,
      elapsed: 0,
      faceCameraMeshes: [scrollFacing],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;
        const unrollP = Math.min(1, p / 0.36);
        const unrollEase = 1 - Math.pow(1 - unrollP, 2.4);

        parchmentCircle.scale.set(Math.max(0.05, unrollEase), 1, 1);
        parchmentCircle.rotation.z += dt * 0.65;
        groundRune.rotation.z -= dt * 0.9;
        groundRune.scale.setScalar(0.5 + unrollEase * 0.65);

        const rollerSpread = (0.08 + unrollEase * 1.26) * scale;
        leftRoller.position.x = -rollerSpread;
        rightRoller.position.x = rollerSpread;

        runeMat.opacity = unrollEase * 0.94 * fadeOut;
        goldRollerMat.opacity = fadeOut;

        const sealAt = 0.4;
        if (p < sealAt) {
          const approach = Math.max(0, (p - 0.2) / 0.2);
          stampRig.position.z = (2.6 - approach * 2.4) * scale;
          crimsonBrassMat.opacity = approach * 0.95;
          waxSealMat.opacity = 0;
          burstRingMat.opacity = 0;
          ptsMat.opacity = 0;
        } else {
          if (!sealed) {
            sealed = true;
            this.triggerScreenShake(0.24, 0.26);
            this.triggerHitStop(0.04);
          }
          const afterP = (p - sealAt) / (1 - sealAt);
          const liftBack = Math.min(1, afterP * 2.2);
          stampRig.position.z = (0.14 + liftBack * 1.55) * scale;
          crimsonBrassMat.opacity = Math.max(0, (1 - liftBack) * 0.95);

          waxSealMat.opacity = fadeOut;
          const sealPop = 1 + Math.sin(Math.min(1, afterP * 3.0) * Math.PI) * 0.22;
          waxSealMesh.scale.setScalar(sealPop);

          shockTorus.scale.setScalar(0.65 + afterP * 2.25);
          burstRingMat.opacity = Math.max(0, (1 - afterP) * 0.92);

          ptsMat.opacity = Math.max(0, (1 - afterP) * 0.95);
          const posAttr = ptsGeo.getAttribute('position');
          if (posAttr instanceof THREE.BufferAttribute) {
            for (let i = 0; i < count; i += 1) {
              const vx = seeds[i * 3] ?? 0;
              const vy = seeds[i * 3 + 1] ?? 0;
              const vz = seeds[i * 3 + 2] ?? 0;
              posAttr.setXYZ(i, vx * afterP, vy * afterP, vz * afterP + 0.08 * scale);
            }
            posAttr.needsUpdate = true;
          }
        }
      },
    });
  }

  // 14. coin_blitz: Bursting fountain of spinning metallic gold coin discs + glittering jackpot star ring!
  private spawnCoinBlitz(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const coinGoldMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 1.35,
      roughness: 0.16,
      metalness: 0.92,
      transparent: true,
      opacity: 1,
    });
    const jackpotStarMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(coinGoldMat, jackpotStarMat, ringMat);

    const coinGeo = new THREE.CylinderGeometry(0.22 * scale, 0.22 * scale, 0.052 * scale, 16);
    const starGemGeo = new THREE.OctahedronGeometry(0.19 * scale, 0);
    const haloRingGeo = new THREE.TorusGeometry(0.92 * scale, 0.055 * scale, 10, 36);
    geometries.push(coinGeo, starGemGeo, haloRingGeo);

    interface CoinParticle {
      readonly mesh: THREE.Mesh;
      readonly vx: number;
      readonly vy: number;
      readonly vz: number;
      readonly spinX: number;
      readonly spinZ: number;
    }

    const coins: CoinParticle[] = [];
    const coinCount = 22;
    for (let i = 0; i < coinCount; i += 1) {
      const ang = (i / coinCount) * Math.PI * 2 + (i % 3) * 0.19;
      const radialSpeed = (1.35 + (i % 5) * 0.42) * scale;
      const upSpeed = (3.4 + (i % 4) * 0.72) * scale;
      const mesh = new THREE.Mesh(coinGeo, coinGoldMat);
      mesh.rotation.set(i * 0.7, ang, i * 0.4);
      group.add(mesh);
      coins.push({
        mesh,
        vx: Math.cos(ang) * radialSpeed,
        vy: upSpeed,
        vz: Math.sin(ang) * radialSpeed,
        spinX: 13.0 + (i % 4) * 3.5,
        spinZ: 9.0 + (i % 3) * 4.0,
      });
    }

    // Glittering Jackpot Star Ring
    const jackpotRing = new THREE.Group();
    const torusHalo = new THREE.Mesh(haloRingGeo, ringMat);
    torusHalo.rotation.x = Math.PI * 0.5;
    jackpotRing.add(torusHalo);

    const stars: THREE.Mesh[] = [];
    const starCount = 8;
    for (let i = 0; i < starCount; i += 1) {
      const star = new THREE.Mesh(starGemGeo, jackpotStarMat);
      star.scale.set(1.25, 0.45, 1.25);
      jackpotRing.add(star);
      stars.push(star);
    }
    group.add(jackpotRing);

    // Sparkling Golden Glitter Motes
    const moteCount = 30;
    const positions = new Float32Array(moteCount * 3);
    const seeds = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.6 + Math.random() * 1.8;
      seeds[i * 3] = Math.cos(a) * r * scale;
      seeds[i * 3 + 1] = (0.4 + Math.random() * 2.1) * scale;
      seeds[i * 3 + 2] = Math.sin(a) * r * scale;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: getSoftMoteTexture(),
      size: 0.21 * scale,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.triggerScreenShake(0.2, 0.24);
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.28,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const t = p * 0.68;
        const fade = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
        coinGoldMat.opacity = fade;
        jackpotStarMat.opacity = Math.sin(p * Math.PI);
        ringMat.opacity = Math.sin(p * Math.PI) * 0.9;
        ptsMat.opacity = fade;

        for (const c of coins) {
          c.mesh.position.set(
            c.vx * t,
            c.vy * t - 7.8 * scale * t * t,
            c.vz * t,
          );
          c.mesh.rotation.x += dt * c.spinX;
          c.mesh.rotation.z += dt * c.spinZ;
        }

        const ringExpand = 0.55 + p * 1.55;
        jackpotRing.rotation.y += dt * 4.8;
        torusHalo.scale.setScalar(ringExpand);

        for (let i = 0; i < stars.length; i += 1) {
          const st = stars[i];
          if (st === undefined) continue;
          const ang = (i / stars.length) * Math.PI * 2;
          const rad = 0.92 * scale * ringExpand;
          st.position.set(Math.cos(ang) * rad, Math.sin(p * 10 + i) * 0.15 * scale, Math.sin(ang) * rad);
          st.rotation.y += dt * 8.0;
        }

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < moteCount; i += 1) {
            const sx = seeds[i * 3] ?? 0;
            const sy = seeds[i * 3 + 1] ?? 0;
            const sz = seeds[i * 3 + 2] ?? 0;
            posAttr.setXYZ(i, sx * p, sy * Math.sin(p * Math.PI), sz * p);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 15. invoice_beam: Tall glowing golden itemized-receipt ribbon pillar shooting from sky/actor & slamming onto target!
  private spawnInvoiceBeam(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const ribbonTex = getInvoiceRibbonTexture();
    const receiptMat = new THREE.MeshBasicMaterial({
      map: ribbonTex,
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beamCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beamGoldMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(receiptMat, beamCoreMat, beamGoldMat);

    const pillarHeight = 6.8 * scale;
    const ribbonGeo = new THREE.PlaneGeometry(0.96 * scale, pillarHeight, 1, 20);
    const corePillarGeo = new THREE.CylinderGeometry(0.24 * scale, 0.34 * scale, pillarHeight, 16);
    const outerPillarGeo = new THREE.CylinderGeometry(0.68 * scale, 0.85 * scale, pillarHeight, 18, 1, true);
    const octRingGeo = new THREE.RingGeometry(0.65 * scale, 1.28 * scale, 8);
    geometries.push(ribbonGeo, corePillarGeo, outerPillarGeo, octRingGeo);

    // Wavy sculpted receipt paper strips inside the descending golden pillar
    const posAttrRibbon = ribbonGeo.getAttribute('position');
    if (posAttrRibbon instanceof THREE.BufferAttribute) {
      for (let i = 0; i < posAttrRibbon.count; i += 1) {
        const y = posAttrRibbon.getY(i);
        posAttrRibbon.setZ(i, Math.sin(y * 2.4) * 0.18 * scale);
      }
      posAttrRibbon.needsUpdate = true;
    }

    const pillarRig = new THREE.Group();
    const ribbonA = new THREE.Mesh(ribbonGeo, receiptMat);
    const ribbonB = new THREE.Mesh(ribbonGeo, receiptMat);
    ribbonB.rotation.y = Math.PI * 0.5;
    const corePillar = new THREE.Mesh(corePillarGeo, beamCoreMat);
    const outerPillar = new THREE.Mesh(outerPillarGeo, beamGoldMat);
    pillarRig.add(outerPillar, corePillar, ribbonA, ribbonB);
    group.add(pillarRig);

    // Feeder arc ribbon shooting up from actor direction into the sky pillar
    const arcLen = 4.2 * scale;
    const feederGeo = new THREE.PlaneGeometry(0.55 * scale, arcLen);
    geometries.push(feederGeo);
    const feederMesh = new THREE.Mesh(feederGeo, receiptMat);
    const actorYaw = computeSweepAngle(origin, options?.actorPos);
    feederMesh.position.set(
      -Math.sin(actorYaw) * 1.6 * scale,
      3.6 * scale,
      -Math.cos(actorYaw) * 1.6 * scale,
    );
    feederMesh.rotation.y = actorYaw;
    feederMesh.rotation.x = 0.46;
    group.add(feederMesh);

    const shockOct = new THREE.Mesh(octRingGeo, beamGoldMat);
    shockOct.rotation.x = -Math.PI * 0.5;
    shockOct.position.y = 0.04;
    group.add(shockOct);

    let slammed = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.36,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const slamAt = 0.24;
        const fadeOut = p < 0.74 ? 1 : 1 - (p - 0.74) / 0.26;
        ribbonTex.offset.y = -p * 3.5;

        if (p < slamAt) {
          const drop = Math.pow(p / slamAt, 2.1);
          pillarRig.position.y = pillarHeight * 0.5 + (1 - drop) * 5.2 * scale;
          receiptMat.opacity = Math.min(1, p * 5) * 0.95;
          beamCoreMat.opacity = drop * 0.85;
          beamGoldMat.opacity = drop * 0.65;
          feederMesh.visible = true;
        } else {
          if (!slammed) {
            slammed = true;
            this.triggerScreenShake(0.3, 0.32);
            this.triggerHitStop(0.045);
          }
          const afterP = (p - slamAt) / (1 - slamAt);
          pillarRig.position.y = pillarHeight * 0.5;
          pillarRig.rotation.y += dt * 3.2;
          feederMesh.visible = afterP < 0.45;

          const pulse = 0.88 + Math.sin(afterP * 36.0) * 0.14;
          corePillar.scale.set(pulse * fadeOut, 1, pulse * fadeOut);
          outerPillar.scale.set((1 + afterP * 0.3) * pulse, 1, (1 + afterP * 0.3) * pulse);

          receiptMat.opacity = fadeOut * 0.95;
          beamCoreMat.opacity = fadeOut * 0.92;
          beamGoldMat.opacity = fadeOut * 0.78;
          shockOct.scale.setScalar(0.8 + afterP * 2.5);
          shockOct.rotation.z = afterP * 1.4;
        }
      },
    });
  }

  // 16. terminal_hack: Cascading neon-emerald digital voxel cubes + bright green matrix laser pulse!
  private spawnTerminalHack(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const glyphTex = getMatrixGlyphTexture();
    const matrixShellMat = new THREE.MeshBasicMaterial({
      map: glyphTex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const voxelSolidMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const voxelWireMat = new THREE.MeshBasicMaterial({
      color: 0x6ee7b7,
      wireframe: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const laserCoreMat = new THREE.MeshBasicMaterial({
      color: 0xecfdf5,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(matrixShellMat, voxelSolidMat, voxelWireMat, laserCoreMat);

    const voxelGeo = new THREE.BoxGeometry(0.24 * scale, 0.24 * scale, 0.24 * scale);
    const matrixCylGeo = new THREE.CylinderGeometry(1.05 * scale, 1.05 * scale, 3.3 * scale, 16, 1, true);
    const laserPillarGeo = new THREE.CylinderGeometry(0.14 * scale, 0.2 * scale, 5.6 * scale, 12);
    const crossBeamGeo = new THREE.BoxGeometry(2.8 * scale, 0.08 * scale, 0.08 * scale);
    const squarePulseGeo = new THREE.RingGeometry(0.75 * scale, 1.12 * scale, 4);
    geometries.push(voxelGeo, matrixCylGeo, laserPillarGeo, crossBeamGeo, squarePulseGeo);

    const matrixShell = new THREE.Mesh(matrixCylGeo, matrixShellMat);
    matrixShell.position.y = 1.65 * scale;
    const laserPillar = new THREE.Mesh(laserPillarGeo, laserCoreMat);
    laserPillar.position.y = 2.8 * scale;

    const crossHair = new THREE.Group();
    crossHair.position.y = 1.2 * scale;
    const beamX = new THREE.Mesh(crossBeamGeo, laserCoreMat);
    const beamZ = new THREE.Mesh(crossBeamGeo, voxelSolidMat);
    beamZ.rotation.y = Math.PI * 0.5;
    crossHair.add(beamX, beamZ);

    const groundSquare = new THREE.Mesh(squarePulseGeo, voxelSolidMat);
    groundSquare.rotation.x = -Math.PI * 0.5;
    groundSquare.rotation.z = Math.PI * 0.25;
    groundSquare.position.y = 0.04;

    group.add(matrixShell, laserPillar, crossHair, groundSquare);

    // 26 Cascading Neon-Emerald Digital Voxel Cubes
    interface VoxelDrop {
      readonly mesh: THREE.Mesh;
      readonly x: number;
      readonly z: number;
      readonly phase: number;
      readonly speed: number;
    }
    const voxels: VoxelDrop[] = [];
    for (let i = 0; i < 26; i += 1) {
      const ang = (i / 26) * Math.PI * 2 + (i % 4) * 0.3;
      const rad = (0.3 + (i % 5) * 0.24) * scale;
      const mesh = new THREE.Mesh(voxelGeo, i % 2 === 0 ? voxelWireMat : voxelSolidMat);
      const s = 0.65 + (i % 3) * 0.32;
      mesh.scale.setScalar(s);
      group.add(mesh);
      voxels.push({
        mesh,
        x: Math.cos(ang) * rad,
        z: Math.sin(ang) * rad,
        phase: (i * 0.17) % 1.0,
        speed: 1.45 + (i % 4) * 0.28,
      });
    }

    this.triggerScreenShake(0.22, 0.26);
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.34,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const env = Math.sin(p * Math.PI);
        const fadeOut = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;
        glyphTex.offset.y = p * 2.4;

        matrixShell.rotation.y += dt * 2.4;
        matrixShellMat.opacity = env * 0.9;
        voxelSolidMat.opacity = fadeOut * 0.88;
        voxelWireMat.opacity = fadeOut * 0.96;

        const laserPulse = (0.75 + Math.sin(p * 48.0) * 0.25) * fadeOut;
        laserCoreMat.opacity = laserPulse;
        laserPillar.scale.set(laserPulse, 1, laserPulse);
        crossHair.position.y = (0.35 + (1 - p) * 2.1) * scale;
        crossHair.rotation.y += dt * 6.5;

        groundSquare.scale.setScalar(0.65 + p * 2.35);

        for (const v of voxels) {
          // Stepped digital quantized cascade for authentic terminal glitch feel
          const rawCycle = (v.phase + p * v.speed) % 1.0;
          const quantized = Math.floor(rawCycle * 14) / 14;
          v.mesh.position.set(v.x, (1 - quantized) * 3.8 * scale + 0.18 * scale, v.z);
          v.mesh.rotation.x += dt * 4.5;
          v.mesh.rotation.y += dt * 6.0;
        }
      },
    });
  }

  // 17. cat_claws: Three sweeping diagonal glowing pale-gold/magenta spectral feline claw slash arcs!
  private spawnCatClaws(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const facingHolder = new THREE.Group();
    const clawPlaneGeo = new THREE.PlaneGeometry(3.15 * scale, 3.15 * scale);
    geometries.push(clawPlaneGeo);

    interface ClawSlash {
      readonly mesh: THREE.Mesh;
      readonly uProgress: THREE.IUniform<number>;
      readonly delay: number;
    }

    const claws: ClawSlash[] = [];
    const offsets: readonly [number, number, number][] = [
      [-0.44, 0.44, -0.05],
      [0, 0, 0],
      [0.44, -0.44, 0.05],
    ];

    for (let i = 0; i < 3; i += 1) {
      const pair = offsets[i] ?? [0, 0, 0];
      const uClawProgress: THREE.IUniform<number> = { value: 0 };
      const mat = new THREE.ShaderMaterial({
        vertexShader: VORTEX_VERT,
        fragmentShader: CLAW_ARC_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uProgress: uClawProgress,
          uColorCore: { value: new THREE.Color(0xfef08a) },
          uColorEdge: { value: new THREE.Color(i === 1 ? 0xf43f5e : 0xe879f9) },
        },
      });
      materials.push(mat);

      const mesh = new THREE.Mesh(clawPlaneGeo, mat);
      mesh.position.set(pair[0] * scale, pair[1] * scale, pair[2] * scale);
      facingHolder.add(mesh);
      claws.push({ mesh, uProgress: uClawProgress, delay: i * 0.1 });
    }
    group.add(facingHolder);

    // 28 Pale-Gold & Magenta Feline Claw Spark Motes streaking diagonally
    const count = 28;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const lane = ((i % 3) - 1) * 0.44;
      const along = (Math.random() - 0.5) * 2.2;
      seeds[i * 3] = (along + lane) * scale;
      seeds[i * 3 + 1] = (-along + lane) * scale;
      seeds[i * 3 + 2] = (Math.random() - 0.5) * 0.5 * scale;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xf9a8d4,
      map: getSoftMoteTexture(),
      size: 0.2 * scale,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    facingHolder.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.12,
      elapsed: 0,
      faceCameraMeshes: [facingHolder],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        for (const cl of claws) {
          const localP = Math.max(0, Math.min(1, (p - cl.delay) / 0.78));
          cl.uProgress.value = localP;
          cl.mesh.scale.setScalar(0.88 + localP * 0.26);
        }

        ptsMat.opacity = Math.sin(p * Math.PI);
        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < count; i += 1) {
            const sx = seeds[i * 3] ?? 0;
            const sy = seeds[i * 3 + 1] ?? 0;
            const sz = seeds[i * 3 + 2] ?? 0;
            posAttr.setXYZ(i, sx + p * 0.45 * scale, sy - p * 0.45 * scale, sz);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 18. bubbles: Explosive rising cluster of glossy iridescent translucent spheres popping outward with sparkles!
  private spawnBubbles(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const bubbleGeo = new THREE.SphereGeometry(0.32 * scale, 18, 14);
    const popRingGeo = new THREE.RingGeometry(0.24 * scale, 0.36 * scale, 24);
    geometries.push(bubbleGeo, popRingGeo);

    interface BubbleUnit {
      readonly sphere: THREE.Mesh;
      readonly popRing: THREE.Mesh;
      readonly uOpacity: THREE.IUniform<number>;
      readonly uProgress: THREE.IUniform<number>;
      readonly uTime: THREE.IUniform<number>;
      readonly popMat: THREE.MeshBasicMaterial;
      readonly vx: number;
      readonly vy: number;
      readonly vz: number;
      readonly baseScale: number;
      readonly popAt: number;
    }

    const bubbles: BubbleUnit[] = [];
    const shaderList: { uProgress: THREE.IUniform<number>; uTime: THREE.IUniform<number> }[] = [];
    const faceCam: THREE.Object3D[] = [];
    const popColors: readonly number[] = [0x67e8f9, 0xf472b6, 0xfef08a, 0xc084fc];

    const bubbleCount = 18;
    for (let i = 0; i < bubbleCount; i += 1) {
      const uProgress: THREE.IUniform<number> = { value: 0 };
      const uTime: THREE.IUniform<number> = { value: 0 };
      const uOpacity: THREE.IUniform<number> = { value: 1 };
      const bMat = new THREE.ShaderMaterial({
        vertexShader: IRIDESCENT_BUBBLE_VERT,
        fragmentShader: IRIDESCENT_BUBBLE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uProgress,
          uTime,
          uOpacity,
          uHueShift: { value: i * 0.85 },
        },
      });
      const popMat = new THREE.MeshBasicMaterial({
        color: popColors[i % popColors.length] ?? 0x67e8f9,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      materials.push(bMat, popMat);
      shaderList.push({ uProgress, uTime });

      const sphere = new THREE.Mesh(bubbleGeo, bMat);
      const popRing = new THREE.Mesh(popRingGeo, popMat);
      group.add(sphere, popRing);
      faceCam.push(popRing);

      const ang = (i / bubbleCount) * Math.PI * 2 + (i % 3) * 0.25;
      const radSpd = (1.1 + (i % 4) * 0.45) * scale;
      bubbles.push({
        sphere,
        popRing,
        uOpacity,
        uProgress,
        uTime,
        popMat,
        vx: Math.cos(ang) * radSpd,
        vy: (0.85 + (i % 5) * 0.48) * scale,
        vz: Math.sin(ang) * radSpd,
        baseScale: 0.58 + (i % 4) * 0.28,
        popAt: 0.52 + (i % 5) * 0.08,
      });
    }

    // Twinkling Pastel Pop Sparkles
    const spCount = 34;
    const positions = new Float32Array(spCount * 3);
    const seeds = new Float32Array(spCount * 3);
    for (let i = 0; i < spCount; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.5 + Math.random() * 1.9;
      seeds[i * 3] = Math.cos(a) * r * scale;
      seeds[i * 3 + 1] = (Math.random() - 0.2) * 2.2 * scale;
      seeds[i * 3 + 2] = Math.sin(a) * r * scale;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfdf4ff,
      map: getSoftMoteTexture(),
      size: 0.22 * scale,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.28,
      elapsed: 0,
      faceCameraMeshes: faceCam,
      shaderUniforms: shaderList,
      geometries,
      materials,
      onUpdate: (p, _dt, elapsed) => {
        const ease = 1 - Math.pow(1 - p, 1.8);
        for (let i = 0; i < bubbles.length; i += 1) {
          const b = bubbles[i];
          if (b === undefined) continue;
          const bx = b.vx * ease + Math.sin(elapsed * 7 + i) * 0.08 * scale;
          const by = b.vy * p * 1.35 - 0.35 * scale;
          const bz = b.vz * ease;
          b.sphere.position.set(bx, by, bz);
          b.popRing.position.set(bx, by, bz);

          if (p < b.popAt) {
            const grow = Math.min(1, p / 0.18);
            const wobble = 1 + Math.sin(elapsed * 14 + i * 1.7) * 0.09;
            b.sphere.visible = true;
            b.sphere.scale.set(
              b.baseScale * grow * wobble,
              b.baseScale * grow * (2 - wobble),
              b.baseScale * grow * wobble,
            );
            b.uOpacity.value = 0.96;
            b.popMat.opacity = 0;
          } else {
            b.sphere.visible = false;
            const popP = Math.min(1, (p - b.popAt) / 0.24);
            b.popRing.scale.setScalar(b.baseScale * (0.85 + popP * 1.55));
            b.popMat.opacity = (1 - popP) * 0.95;
          }
        }

        ptsMat.opacity = Math.sin(p * Math.PI);
        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < spCount; i += 1) {
            const sx = seeds[i * 3] ?? 0;
            const sy = seeds[i * 3 + 1] ?? 0;
            const sz = seeds[i * 3 + 2] ?? 0;
            posAttr.setXYZ(i, sx * ease, sy * ease + p * 0.6 * scale, sz * ease);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 19. defib_shock: Twin converging crackling cyan-white electric arcs + radial shockwave jolt ring!
  private spawnDefibShock(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const coreWhiteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cyanArcMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const paddleMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.85,
      transparent: true,
      opacity: 1,
    });
    materials.push(coreWhiteMat, cyanArcMat, paddleMat);

    // Camera-facing Twin Defibrillator Paddles + Twin Crackling Electric Arcs + ECG Pulse
    const shockFacing = new THREE.Group();
    const paddleGeo = new THREE.BoxGeometry(0.24 * scale, 0.56 * scale, 0.34 * scale);
    const segCoreGeo = new THREE.CylinderGeometry(0.055 * scale, 0.055 * scale, 0.52 * scale, 7);
    const segGlowGeo = new THREE.CylinderGeometry(0.15 * scale, 0.15 * scale, 0.54 * scale, 7);
    const joltCoreGeo = new THREE.SphereGeometry(0.45 * scale, 16, 12);
    const joltRingGeo = new THREE.RingGeometry(0.62 * scale, 0.98 * scale, 36);
    const groundJoltGeo = new THREE.TorusGeometry(0.9 * scale, 0.065 * scale, 10, 36);
    geometries.push(paddleGeo, segCoreGeo, segGlowGeo, joltCoreGeo, joltRingGeo, groundJoltGeo);

    const leftPaddle = new THREE.Mesh(paddleGeo, paddleMat);
    const rightPaddle = new THREE.Mesh(paddleGeo, paddleMat);
    shockFacing.add(leftPaddle, rightPaddle);

    interface ArcSegmentPair {
      readonly holder: THREE.Group;
      readonly lane: number;
      readonly index: number;
    }
    const arcSegments: ArcSegmentPair[] = [];
    const segsPerArc = 6;
    for (const lane of [-1, 1]) {
      for (let s = 0; s < segsPerArc; s += 1) {
        const holder = new THREE.Group();
        const cMesh = new THREE.Mesh(segCoreGeo, coreWhiteMat);
        const gMesh = new THREE.Mesh(segGlowGeo, cyanArcMat);
        cMesh.rotation.z = Math.PI * 0.5;
        gMesh.rotation.z = Math.PI * 0.5;
        holder.add(gMesh, cMesh);
        shockFacing.add(holder);
        arcSegments.push({ holder, lane, index: s });
      }
    }

    const coreFlash = new THREE.Mesh(joltCoreGeo, coreWhiteMat);
    const radialJoltRing = new THREE.Mesh(joltRingGeo, cyanArcMat);
    shockFacing.add(coreFlash, radialJoltRing);
    group.add(shockFacing);

    const groundJolt = new THREE.Mesh(groundJoltGeo, cyanArcMat);
    groundJolt.rotation.x = Math.PI * 0.5;
    groundJolt.position.y = -origin.y + 0.05;
    group.add(groundJolt);

    let discharged = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.28,
      elapsed: 0,
      faceCameraMeshes: [shockFacing],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, _dt, elapsed) => {
        const clampP = Math.min(1, p / 0.24);
        const clampEase = 1 - Math.pow(1 - clampP, 2.6);
        const fadeOut = p < 0.68 ? 1 : 1 - (p - 0.68) / 0.32;

        const paddleX = (1.85 - clampEase * 1.18) * scale;
        leftPaddle.position.set(-paddleX, 0, 0);
        rightPaddle.position.set(paddleX, 0, 0);
        paddleMat.opacity = fadeOut;

        // Re-jitter twin converging lightning arcs every frame
        const spanX = paddleX * 2;
        const stepX = spanX / segsPerArc;
        for (const seg of arcSegments) {
          const frac = (seg.index + 0.5) / segsPerArc - 0.5;
          const x = frac * spanX;
          const archY = seg.lane * Math.cos(frac * Math.PI) * 0.42 * scale;
          const jitterY = Math.sin(elapsed * 92.0 + seg.index * 3.7 + seg.lane * 2.1) * 0.22 * scale;
          const tilt = Math.cos(elapsed * 85.0 + seg.index * 4.3 + seg.lane) * 0.62;
          seg.holder.position.set(x, archY + jitterY, 0);
          seg.holder.rotation.z = tilt;
          seg.holder.scale.set(Math.max(0.4, stepX / (0.44 * scale)), 1, 1);
        }

        const flicker = Math.sin(elapsed * 110.0) > -0.35 ? 1 : 0.42;
        coreWhiteMat.opacity = flicker * fadeOut;
        cyanArcMat.opacity = flicker * 0.88 * fadeOut;

        if (p < 0.24) {
          coreFlash.visible = false;
          radialJoltRing.visible = false;
          groundJolt.visible = false;
        } else {
          if (!discharged) {
            discharged = true;
            this.triggerScreenShake(0.34, 0.3);
            this.triggerHitStop(0.055);
          }
          const joltP = (p - 0.24) / 0.76;
          coreFlash.visible = joltP < 0.45;
          coreFlash.scale.setScalar((1 - joltP * 1.6) * 1.35);

          radialJoltRing.visible = true;
          radialJoltRing.scale.setScalar(0.55 + joltP * 2.85);

          groundJolt.visible = true;
          groundJolt.scale.setScalar(0.6 + joltP * 2.75);
        }
      },
    });
  }

  // 20. chat_barrage: Rapid volley of bright glowing crimson/white rectangular ping/message shards streaking across into target!
  private spawnChatBarrage(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    group.rotation.y = computeSweepAngle(origin, options?.actorPos);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const shardCardGeo = new THREE.PlaneGeometry(0.96 * scale, 0.48 * scale);
    const wakeStreakGeo = new THREE.BoxGeometry(0.05 * scale, 0.08 * scale, 1.55 * scale);
    const impactRectGeo = new THREE.RingGeometry(0.58 * scale, 0.86 * scale, 4);
    geometries.push(shardCardGeo, wakeStreakGeo, impactRectGeo);

    const crimsonWakeMat = new THREE.MeshBasicMaterial({
      color: 0xff1e42,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const whiteFlashMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(crimsonWakeMat, whiteFlashMat);

    interface PingShard {
      readonly rig: THREE.Group;
      readonly card: THREE.Mesh;
      readonly cardMat: THREE.MeshBasicMaterial;
      readonly laneX: number;
      readonly laneY: number;
      readonly startP: number;
    }

    const shards: PingShard[] = [];
    const faceCamCards: THREE.Object3D[] = [];
    const shardCount = 12;

    for (let i = 0; i < shardCount; i += 1) {
      const cardMat = new THREE.MeshBasicMaterial({
        map: getPingShardTexture(),
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      materials.push(cardMat);

      const rig = new THREE.Group();
      const card = new THREE.Mesh(shardCardGeo, cardMat);
      const wake = new THREE.Mesh(wakeStreakGeo, i % 2 === 0 ? crimsonWakeMat : whiteFlashMat);
      wake.position.z = -0.82 * scale;
      rig.add(card, wake);
      group.add(rig);
      faceCamCards.push(card);

      shards.push({
        rig,
        card,
        cardMat,
        laneX: (((i * 37) % 9) - 4) * 0.21 * scale,
        laneY: (((i * 53) % 7) - 3) * 0.22 * scale,
        startP: i * 0.048,
      });
    }

    const impactFrame = new THREE.Mesh(impactRectGeo, crimsonWakeMat);
    impactFrame.rotation.z = Math.PI * 0.25;
    group.add(impactFrame);
    faceCamCards.push(impactFrame);

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.22,
      elapsed: 0,
      faceCameraMeshes: faceCamCards,
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const flightSpan = 0.36;
        const fadeOut = p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25;
        crimsonWakeMat.opacity = Math.sin(p * Math.PI) * 0.9;
        whiteFlashMat.opacity = Math.sin(p * Math.PI) * 0.95;

        for (const sh of shards) {
          const local = (p - sh.startP) / flightSpan;
          if (local <= 0 || local >= 1.15) {
            sh.rig.visible = false;
            sh.cardMat.opacity = 0;
            continue;
          }
          sh.rig.visible = true;
          const clamped = Math.min(1, local);
          const rush = 1 - Math.pow(1 - clamped, 2.0);
          const z = (-4.5 + rush * 4.65) * scale;
          sh.rig.position.set(sh.laneX * (1 - rush * 0.65), sh.laneY * (1 - rush * 0.55), z);
          const alpha = local < 1 ? Math.min(1, local * 4) : Math.max(0, 1 - (local - 1) / 0.15);
          sh.cardMat.opacity = alpha * fadeOut;
        }

        impactFrame.scale.setScalar(0.65 + p * 1.9);
      },
    });
  }

  // 21. spin_dash: Rapidly spinning glossy cobalt-blue energy sphere surrounded by flying golden Sonic-style rings!
  private spawnSpinDash(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    group.rotation.y = computeSweepAngle(origin, options?.actorPos);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const cobaltSphereMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      emissive: 0x2563eb,
      emissiveIntensity: 1.65,
      roughness: 0.12,
      metalness: 0.45,
      transparent: true,
      opacity: 1,
    });
    const electricBlueMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sonicGoldRingMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xeab308,
      emissiveIntensity: 1.45,
      roughness: 0.15,
      metalness: 0.92,
      transparent: true,
      opacity: 1,
    });
    materials.push(cobaltSphereMat, electricBlueMat, sonicGoldRingMat);

    // High-speed Cobalt-Blue Spin-Ball Assembly
    const spinBallRig = new THREE.Group();
    const ballGeo = new THREE.SphereGeometry(0.66 * scale, 20, 16);
    const sawRingGeo = new THREE.TorusGeometry(0.78 * scale, 0.08 * scale, 8, 24);
    const spikeFinGeo = new THREE.ConeGeometry(0.18 * scale, 0.46 * scale, 5);
    const wakeConeGeo = new THREE.ConeGeometry(0.74 * scale, 3.1 * scale, 16, 1, true);
    const goldRingGeo = new THREE.TorusGeometry(0.28 * scale, 0.062 * scale, 10, 24);
    geometries.push(ballGeo, sawRingGeo, spikeFinGeo, wakeConeGeo, goldRingGeo);

    const coreBall = new THREE.Mesh(ballGeo, cobaltSphereMat);
    const sawA = new THREE.Mesh(sawRingGeo, electricBlueMat);
    sawA.rotation.y = Math.PI * 0.5;
    const sawB = new THREE.Mesh(sawRingGeo, electricBlueMat);
    sawB.rotation.y = Math.PI * 0.5 + 0.42;
    const sawC = new THREE.Mesh(sawRingGeo, electricBlueMat);
    sawC.rotation.y = Math.PI * 0.5 - 0.42;

    const finWheel = new THREE.Group();
    for (let f = 0; f < 8; f += 1) {
      const a = (f / 8) * Math.PI * 2;
      const fin = new THREE.Mesh(spikeFinGeo, cobaltSphereMat);
      fin.position.set(0, Math.sin(a) * 0.72 * scale, Math.cos(a) * 0.72 * scale);
      fin.rotation.x = -a + Math.PI * 0.5;
      finWheel.add(fin);
    }

    const cometWake = new THREE.Mesh(wakeConeGeo, electricBlueMat);
    cometWake.rotation.x = Math.PI * 0.5;
    cometWake.position.z = -1.55 * scale;

    spinBallRig.add(coreBall, sawA, sawB, sawC, finWheel, cometWake);
    group.add(spinBallRig);

    // 12 Flying Golden Sonic-Style Rings bursting radially on impact!
    interface SonicRing {
      readonly mesh: THREE.Mesh;
      readonly vx: number;
      readonly vy: number;
      readonly vz: number;
    }
    const rings: SonicRing[] = [];
    for (let i = 0; i < 12; i += 1) {
      const ang = (i / 12) * Math.PI * 2;
      const spd = (2.1 + (i % 3) * 0.65) * scale;
      const mesh = new THREE.Mesh(goldRingGeo, sonicGoldRingMat);
      mesh.visible = false;
      group.add(mesh);
      rings.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: (2.8 + (i % 4) * 0.55) * scale,
        vz: Math.sin(ang) * spd,
      });
    }

    let hit = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.32,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const hitAt = 0.28;
        const fadeOut = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;

        // Blistering spin rotation
        finWheel.rotation.x += dt * 38.0;
        sawA.rotation.x += dt * 32.0;
        sawB.rotation.z -= dt * 28.0;
        sawC.rotation.z += dt * 28.0;

        cobaltSphereMat.opacity = fadeOut;
        electricBlueMat.opacity = fadeOut * 0.85;
        sonicGoldRingMat.opacity = fadeOut;

        if (p < hitAt) {
          const dashP = Math.pow(p / hitAt, 2.2);
          spinBallRig.position.set(0, 0, (-4.4 + dashP * 4.4) * scale);
        } else {
          if (!hit) {
            hit = true;
            this.triggerScreenShake(0.26, 0.26);
            this.triggerHitStop(0.045);
          }
          const afterT = ((p - hitAt) / (1 - hitAt)) * 0.58;
          // Ricochet upward & through target after collision
          spinBallRig.position.set(0, afterT * 1.65 * scale, afterT * 2.4 * scale);

          for (const r of rings) {
            r.mesh.visible = true;
            r.mesh.position.set(
              r.vx * afterT,
              r.vy * afterT - 6.8 * scale * afterT * afterT,
              r.vz * afterT,
            );
            r.mesh.rotation.y += dt * 14.0;
          }
        }
      },
    });
  }

  // 22. magelight: Bright Skyrim-azure floating light orb blossoming into a radiant crystalline star burst!
  private spawnMagelight(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };

    const coreOrbMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const azureGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const crystalIceMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const flareMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: STARBURST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(0x38bdf8) },
        uColorB: { value: new THREE.Color(0xe0f2fe) },
      },
    });
    materials.push(coreOrbMat, azureGlowMat, crystalIceMat, flareMat);

    // Floating Skyrim-Azure Magelight Orb + Twin Orbiting Wisp Rings
    const orbRig = new THREE.Group();
    const coreSphereGeo = new THREE.SphereGeometry(0.32 * scale, 18, 14);
    const haloSphereGeo = new THREE.SphereGeometry(0.62 * scale, 18, 14);
    const orbitWispGeo = new THREE.TorusGeometry(0.76 * scale, 0.032 * scale, 8, 32);
    const spikeCrystalGeo = new THREE.OctahedronGeometry(0.24 * scale, 0);
    const flarePlaneGeo = new THREE.PlaneGeometry(3.3 * scale, 3.3 * scale);
    const hexRingGeo = new THREE.RingGeometry(0.75 * scale, 1.05 * scale, 6);
    geometries.push(
      coreSphereGeo,
      haloSphereGeo,
      orbitWispGeo,
      spikeCrystalGeo,
      flarePlaneGeo,
      hexRingGeo,
    );

    const coreOrb = new THREE.Mesh(coreSphereGeo, coreOrbMat);
    const outerOrb = new THREE.Mesh(haloSphereGeo, azureGlowMat);
    const wispA = new THREE.Mesh(orbitWispGeo, azureGlowMat);
    wispA.rotation.x = 0.7;
    const wispB = new THREE.Mesh(orbitWispGeo, coreOrbMat);
    wispB.rotation.y = 0.9;
    orbRig.add(outerOrb, coreOrb, wispA, wispB);
    group.add(orbRig);

    // 10-Ray 3D Crystalline Star Burst Assembly
    const crystalStar = new THREE.Group();
    const rayDirs: readonly [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
      [0.7, 0.7, 0],
      [-0.7, 0.7, 0],
      [0.7, -0.7, 0],
      [-0.7, -0.7, 0],
    ];
    for (const [dx, dy, dz] of rayDirs) {
      const spike = new THREE.Mesh(spikeCrystalGeo, crystalIceMat);
      const dir = new THREE.Vector3(dx, dy, dz).normalize();
      spike.position.copy(dir).multiplyScalar(0.55 * scale);
      spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      spike.scale.set(0.55, 2.85, 0.55);
      crystalStar.add(spike);
    }
    crystalStar.visible = false;
    group.add(crystalStar);

    const flarePlane = new THREE.Mesh(flarePlaneGeo, flareMat);
    flarePlane.visible = false;
    const hexHalo = new THREE.Mesh(hexRingGeo, azureGlowMat);
    hexHalo.visible = false;
    group.add(flarePlane, hexHalo);

    // 36 Shimmering Skyrim-Azure Frost/Starlight Motes
    const count = 36;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const theta = (i / count) * Math.PI * 2;
      const phi = Math.acos(2 * ((i * 0.618) % 1) - 1);
      const spd = (1.6 + (i % 4) * 0.55) * scale;
      seeds[i * 3] = Math.sin(phi) * Math.cos(theta) * spd;
      seeds[i * 3 + 1] = Math.cos(phi) * spd;
      seeds[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * spd;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      map: getSoftMoteTexture(),
      size: 0.22 * scale,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    let blossomed = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.38,
      elapsed: 0,
      faceCameraMeshes: [flarePlane, hexHalo],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const bloomAt = 0.36;
        const fadeOut = p < 0.74 ? 1 : 1 - (p - 0.74) / 0.26;

        wispA.rotation.z += dt * 5.2;
        wispB.rotation.x += dt * 4.6;

        if (p < bloomAt) {
          const floatP = p / bloomAt;
          const swell = 0.65 + Math.sin(floatP * Math.PI * 0.5) * 0.55;
          orbRig.position.y = floatP * 0.42 * scale;
          orbRig.scale.setScalar(swell);
          coreOrbMat.opacity = 1;
          azureGlowMat.opacity = 0.82;
        } else {
          if (!blossomed) {
            blossomed = true;
            this.triggerScreenShake(0.24, 0.26);
          }
          const burstP = (p - bloomAt) / (1 - bloomAt);
          const ease = 1 - Math.pow(1 - burstP, 2.2);

          orbRig.position.y = 0.42 * scale;
          orbRig.scale.setScalar(Math.max(0.1, 1.2 - burstP * 0.9));

          crystalStar.visible = true;
          crystalStar.position.y = 0.42 * scale;
          crystalStar.rotation.y += dt * 2.4;
          crystalStar.rotation.z += dt * 1.6;
          crystalStar.scale.setScalar(0.55 + ease * 1.45);

          flarePlane.visible = true;
          flarePlane.position.y = 0.42 * scale;
          flarePlane.scale.setScalar(0.7 + ease * 1.25);

          hexHalo.visible = true;
          hexHalo.position.y = 0.42 * scale;
          hexHalo.scale.setScalar(0.6 + ease * 2.35);
          hexHalo.rotation.z = burstP * 1.2;

          coreOrbMat.opacity = fadeOut;
          azureGlowMat.opacity = fadeOut * 0.82;
          crystalIceMat.opacity = (1 - burstP * 0.75) * fadeOut;

          ptsMat.opacity = (1 - burstP * burstP) * 0.95;
          const posAttr = ptsGeo.getAttribute('position');
          if (posAttr instanceof THREE.BufferAttribute) {
            for (let i = 0; i < count; i += 1) {
              const vx = seeds[i * 3] ?? 0;
              const vy = seeds[i * 3 + 1] ?? 0;
              const vz = seeds[i * 3 + 2] ?? 0;
              posAttr.setXYZ(i, vx * ease, 0.42 * scale + vy * ease, vz * ease);
            }
            posAttr.needsUpdate = true;
          }
        }
      },
    });
  }

  // 23. queue_pop: Giant glowing blue/gold "MATCH FOUND" ring snapping open & shattering into cyan shock shards!
  private spawnQueuePop(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const goldRingMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 1.65,
      roughness: 0.18,
      metalness: 0.9,
      transparent: true,
      opacity: 1,
    });
    const cyanGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const bannerMat = new THREE.MeshBasicMaterial({
      map: getMatchFoundTexture(),
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    materials.push(goldRingMat, cyanGlowMat, bannerMat);

    const facing = new THREE.Group();
    group.add(facing);

    const outerGoldGeo = new THREE.TorusGeometry(1.32 * scale, 0.085 * scale, 12, 42);
    const innerCyanGeo = new THREE.TorusGeometry(1.06 * scale, 0.045 * scale, 10, 36);
    const bannerGeo = new THREE.PlaneGeometry(2.1 * scale, 1.05 * scale);
    const shardGeo = new THREE.OctahedronGeometry(0.16 * scale, 0);
    const groundShockGeo = new THREE.RingGeometry(0.65 * scale, 1.12 * scale, 36);
    geometries.push(outerGoldGeo, innerCyanGeo, bannerGeo, shardGeo, groundShockGeo);

    const outerRing = new THREE.Mesh(outerGoldGeo, goldRingMat);
    const innerRing = new THREE.Mesh(innerCyanGeo, cyanGlowMat);
    const banner = new THREE.Mesh(bannerGeo, bannerMat);
    banner.position.z = 0.08 * scale;
    facing.add(outerRing, innerRing, banner);

    const shards: Array<{
      readonly mesh: THREE.Mesh;
      readonly ang: number;
      readonly speed: number;
      readonly spin: number;
    }> = [];
    for (let i = 0; i < 16; i += 1) {
      const ang = (i / 16) * Math.PI * 2;
      const shard = new THREE.Mesh(shardGeo, i % 3 === 0 ? goldRingMat : cyanGlowMat);
      shard.scale.set(0.65, 1.85, 0.45);
      shard.visible = false;
      facing.add(shard);
      shards.push({
        mesh: shard,
        ang,
        speed: (1.55 + (i % 4) * 0.45) * scale,
        spin: (i % 2 === 0 ? 1 : -1) * (8 + (i % 3) * 3),
      });
    }

    const groundShock = new THREE.Mesh(groundShockGeo, cyanGlowMat);
    groundShock.rotation.x = -Math.PI * 0.5;
    groundShock.position.y = -origin.y + 0.04;
    groundShock.visible = false;
    group.add(groundShock);

    let shattered = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.38,
      elapsed: 0,
      faceCameraMeshes: [facing],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const shatterAt = 0.44;
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;

        if (p < shatterAt) {
          const snap = 1 - Math.pow(1 - p / shatterAt, 3.0);
          outerRing.scale.setScalar(0.2 + snap * 1.12);
          innerRing.scale.setScalar(0.15 + snap * 1.15);
          innerRing.rotation.z += dt * 4.5;
          banner.scale.setScalar(0.25 + snap * 0.9);
          goldRingMat.opacity = 1;
          cyanGlowMat.opacity = 0.95;
          bannerMat.opacity = Math.min(1, snap * 1.4);
        } else {
          if (!shattered) {
            shattered = true;
            this.triggerScreenShake(0.32, 0.3);
            this.triggerHitStop(0.045);
          }
          const burstP = (p - shatterAt) / (1 - shatterAt);
          const ease = 1 - Math.pow(1 - burstP, 2.2);

          outerRing.visible = false;
          innerRing.scale.setScalar(1.3 + ease * 1.75);
          banner.scale.setScalar(1.15 + ease * 0.35);
          bannerMat.opacity = Math.max(0, 1 - burstP * 1.55);
          goldRingMat.opacity = fadeOut;
          cyanGlowMat.opacity = (1 - burstP * 0.75) * fadeOut;

          groundShock.visible = true;
          groundShock.scale.setScalar(0.8 + ease * 2.6);

          for (const sh of shards) {
            sh.mesh.visible = true;
            const r = 1.25 * scale + sh.speed * ease;
            sh.mesh.position.set(Math.cos(sh.ang) * r, Math.sin(sh.ang) * r, 0.05 * scale);
            sh.mesh.rotation.z += dt * sh.spin;
            sh.mesh.rotation.x += dt * 5.0;
          }
        }
      },
    });
  }

  // 24. leather_shield: Curved metallic bronze/cream protective dome + shimmering wax-polish sheen over target!
  private spawnLeatherShield(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const leatherDomeMat = new THREE.MeshPhysicalMaterial({
      map: getLeatherStitchTexture(),
      color: 0xf5ebd6,
      emissive: 0x78350f,
      emissiveIntensity: 0.38,
      roughness: 0.24,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const bronzeRimMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: 0x92400e,
      emissiveIntensity: 1.05,
      roughness: 0.2,
      metalness: 0.9,
      transparent: true,
      opacity: 0.95,
    });
    const waxSheenMat = new THREE.MeshBasicMaterial({
      color: 0xfffbeb,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(leatherDomeMat, bronzeRimMat, waxSheenMat);

    const domeGeo = new THREE.SphereGeometry(
      1.32 * scale,
      28,
      18,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.56,
    );
    const rimTorusGeo = new THREE.TorusGeometry(1.28 * scale, 0.055 * scale, 10, 40);
    const sheenRingGeo = new THREE.TorusGeometry(0.96 * scale, 0.038 * scale, 8, 36);
    geometries.push(domeGeo, rimTorusGeo, sheenRingGeo);

    const domeHolder = new THREE.Group();
    const domeMesh = new THREE.Mesh(domeGeo, leatherDomeMat);
    domeMesh.position.y = 0.72 * scale;
    const baseRim = new THREE.Mesh(rimTorusGeo, bronzeRimMat);
    baseRim.rotation.x = Math.PI * 0.5;
    baseRim.position.y = 0.5 * scale;
    const sheenArc = new THREE.Mesh(sheenRingGeo, waxSheenMat);
    sheenArc.rotation.x = Math.PI * 0.35;
    sheenArc.position.y = 1.35 * scale;

    domeHolder.add(domeMesh, baseRim, sheenArc);
    group.add(domeHolder);

    const moteCount = 26;
    const positions = new Float32Array(moteCount * 3);
    const seeds = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i += 1) {
      seeds[i * 3] = (i / moteCount) * Math.PI * 2;
      seeds[i * 3 + 1] = (0.75 + Math.random() * 0.65) * scale;
      seeds[i * 3 + 2] = Math.random();
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfef3c7,
      map: getSoftMoteTexture(),
      size: 0.2 * scale,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.34,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const settle = Math.min(1, p / 0.26);
        const fadeOut = p < 0.74 ? 1 : 1 - (p - 0.74) / 0.26;

        domeHolder.position.y = (1 - settle) * 0.85 * scale;
        domeHolder.scale.setScalar(0.75 + settle * 0.28);
        domeMesh.rotation.y += dt * 1.3;
        sheenArc.rotation.z += dt * 4.4;
        sheenArc.position.y = (0.75 + Math.sin(p * Math.PI) * 0.95) * scale;

        leatherDomeMat.opacity = Math.sin(p * Math.PI) * 0.66;
        bronzeRimMat.opacity = settle * fadeOut * 0.95;
        waxSheenMat.opacity = Math.sin(p * Math.PI) * 0.88;
        ptsMat.opacity = Math.sin(p * Math.PI) * 0.92;

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < moteCount; i += 1) {
            const ang = (seeds[i * 3] ?? 0) + p * 3.2;
            const rad = seeds[i * 3 + 1] ?? scale;
            const cyc = ((seeds[i * 3 + 2] ?? 0) + p * 1.3) % 1.0;
            posAttr.setXYZ(i, Math.cos(ang) * rad, cyc * 2.25 * scale, Math.sin(ang) * rad);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 25. rollback_clock: Giant floating glowing cyan clock face spinning BACKWARDS with flying tick marks!
  private spawnRollbackClock(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const dialMat = new THREE.MeshBasicMaterial({
      map: getRollbackClockTexture(),
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const bezelMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const handMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(dialMat, bezelMat, handMat);

    const clockFacing = new THREE.Group();
    group.add(clockFacing);

    const dialGeo = new THREE.CircleGeometry(1.42 * scale, 40);
    const bezelGeo = new THREE.TorusGeometry(1.38 * scale, 0.055 * scale, 10, 42);
    const minuteGeo = new THREE.BoxGeometry(0.08 * scale, 1.06 * scale, 0.04 * scale);
    const hourGeo = new THREE.BoxGeometry(0.1 * scale, 0.68 * scale, 0.04 * scale);
    const tickBlockGeo = new THREE.BoxGeometry(0.075 * scale, 0.24 * scale, 0.04 * scale);
    geometries.push(dialGeo, bezelGeo, minuteGeo, hourGeo, tickBlockGeo);

    const dialMesh = new THREE.Mesh(dialGeo, dialMat);
    const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);

    const minutePivot = new THREE.Group();
    const minuteHand = new THREE.Mesh(minuteGeo, handMat);
    minuteHand.position.y = 0.46 * scale;
    minutePivot.position.z = 0.05 * scale;
    minutePivot.add(minuteHand);

    const hourPivot = new THREE.Group();
    const hourHand = new THREE.Mesh(hourGeo, bezelMat);
    hourHand.position.y = 0.28 * scale;
    hourPivot.position.z = 0.04 * scale;
    hourPivot.add(hourHand);

    clockFacing.add(dialMesh, bezelMesh, minutePivot, hourPivot);

    const flyingTicks: Array<{
      readonly mesh: THREE.Mesh;
      readonly baseAng: number;
      readonly delay: number;
    }> = [];
    for (let i = 0; i < 12; i += 1) {
      const tick = new THREE.Mesh(tickBlockGeo, i % 2 === 0 ? handMat : bezelMat);
      clockFacing.add(tick);
      flyingTicks.push({
        mesh: tick,
        baseAng: (i / 12) * Math.PI * 2,
        delay: (i % 6) * 0.06,
      });
    }

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.42,
      elapsed: 0,
      faceCameraMeshes: [clockFacing],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const popIn = Math.min(1, p / 0.18);
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;
        clockFacing.scale.setScalar(0.55 + popIn * 0.55);

        // Positive Z rotation in camera-facing XY plane = counter-clockwise (SPINNING BACKWARDS!)
        minutePivot.rotation.z += dt * 21.0;
        hourPivot.rotation.z += dt * 4.8;
        dialMesh.rotation.z += dt * 1.4;

        dialMat.opacity = popIn * fadeOut * 0.94;
        bezelMat.opacity = popIn * fadeOut * 0.92;
        handMat.opacity = popIn * fadeOut;

        for (const tk of flyingTicks) {
          const lp = Math.max(0, (p - tk.delay) / (1 - tk.delay));
          const ang = tk.baseAng + lp * 2.4;
          const rad = (1.22 + lp * 1.45) * scale;
          tk.mesh.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad, 0.06 * scale);
          tk.mesh.rotation.z = ang - Math.PI * 0.5 + lp * 5.0;
        }
      },
    });
  }

  // 26. doomer_cloud: Dark swirling charcoal/violet storm cloud hovering & raining gloomy streaks onto foes!
  private spawnDoomerCloud(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const charcoalCloudMat = new THREE.MeshStandardMaterial({
      color: 0x1e2230,
      emissive: 0x3b0764,
      emissiveIntensity: 0.65,
      roughness: 0.88,
      transparent: true,
      opacity: 0.92,
    });
    const violetFlashMat = new THREE.MeshStandardMaterial({
      color: 0x581c87,
      emissive: 0x9333ea,
      emissiveIntensity: 1.4,
      roughness: 0.72,
      transparent: true,
      opacity: 0.88,
    });
    const rainStreakMat = new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const puddleMat = new THREE.MeshBasicMaterial({
      color: 0x7e22ce,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(charcoalCloudMat, violetFlashMat, rainStreakMat, puddleMat);

    const cloudRig = new THREE.Group();
    cloudRig.position.y = 2.65 * scale;
    const puffGeo = new THREE.DodecahedronGeometry(0.58 * scale, 1);
    const dropGeo = new THREE.CylinderGeometry(0.018 * scale, 0.014 * scale, 0.58 * scale, 5);
    const puddleGeo = new THREE.RingGeometry(0.35 * scale, 0.95 * scale, 32);
    geometries.push(puffGeo, dropGeo, puddleGeo);

    const puffSpecs: readonly [number, number, number, number, boolean][] = [
      [0, 0.14, 0, 1.32, false],
      [-0.64, 0, 0.18, 1.05, true],
      [0.66, 0.02, -0.14, 1.08, false],
      [-0.28, -0.06, -0.46, 0.96, false],
      [0.32, -0.04, 0.48, 0.98, true],
      [-0.42, 0.34, -0.08, 0.88, false],
      [0.44, 0.32, 0.12, 0.86, true],
    ];
    for (const [px, py, pz, ps, isViolet] of puffSpecs) {
      const puff = new THREE.Mesh(puffGeo, isViolet ? violetFlashMat : charcoalCloudMat);
      puff.position.set(px * scale, py * scale, pz * scale);
      puff.scale.set(ps * 1.25, ps * 0.78, ps * 1.08);
      cloudRig.add(puff);
    }
    group.add(cloudRig);

    const drops: Array<{
      readonly mesh: THREE.Mesh;
      readonly rx: number;
      readonly rz: number;
      readonly phase: number;
    }> = [];
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      const r = (0.18 + (i % 4) * 0.24) * scale;
      const drop = new THREE.Mesh(dropGeo, rainStreakMat);
      group.add(drop);
      drops.push({
        mesh: drop,
        rx: Math.cos(a) * r,
        rz: Math.sin(a) * r,
        phase: i / 24,
      });
    }

    const puddleRing = new THREE.Mesh(puddleGeo, puddleMat);
    puddleRing.rotation.x = -Math.PI * 0.5;
    puddleRing.position.y = 0.03;
    group.add(puddleRing);

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.52,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt, elapsed) => {
        const swellIn = Math.min(1, p / 0.2);
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;

        cloudRig.rotation.y += dt * 1.15;
        cloudRig.scale.setScalar(0.5 + swellIn * 0.55);
        const thunderPulse = Math.sin(elapsed * 26.0) > 0.7 ? 2.6 : 1.1;
        violetFlashMat.emissiveIntensity = thunderPulse;

        charcoalCloudMat.opacity = swellIn * fadeOut * 0.94;
        violetFlashMat.opacity = swellIn * fadeOut * 0.9;
        rainStreakMat.opacity = swellIn * fadeOut * 0.85;
        puddleMat.opacity = Math.sin(p * Math.PI) * 0.72;
        puddleRing.scale.setScalar(0.75 + p * 1.35);

        for (const d of drops) {
          const cyc = ((p * 3.1 + d.phase) % 1.0 + 1.0) % 1.0;
          d.mesh.position.set(d.rx, (1 - cyc) * 2.45 * scale + 0.15, d.rz);
        }
      },
    });
  }

  // 27. surreal_text: Floating spinning glowing geometric nonsense glyphs/blocks bursting outward in pastel chaos!
  private spawnSurrealText(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const glyphTextures = getSurrealGlyphTextures();
    const cardGeo = new THREE.PlaneGeometry(0.96 * scale, 0.48 * scale);
    const knotGeo = new THREE.TorusKnotGeometry(0.2 * scale, 0.055 * scale, 36, 8);
    const cubeGeo = new THREE.BoxGeometry(0.26 * scale, 0.26 * scale, 0.26 * scale);
    const octaGeo = new THREE.OctahedronGeometry(0.22 * scale, 0);
    geometries.push(cardGeo, knotGeo, cubeGeo, octaGeo);

    const pastelHexes: readonly number[] = [0xf9a8d4, 0x6ee7b7, 0xc4b5fd, 0xfef08a, 0x7dd3fc];
    const polyMats: THREE.MeshStandardMaterial[] = [];
    for (const hex of pastelHexes) {
      const m = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.9,
        roughness: 0.25,
        metalness: 0.3,
        transparent: true,
        opacity: 1,
      });
      materials.push(m);
      polyMats.push(m);
    }

    const faceCards: THREE.Object3D[] = [];
    const cardMats: THREE.MeshBasicMaterial[] = [];
    const items: Array<{
      readonly obj: THREE.Object3D;
      readonly ang: number;
      readonly speed: number;
      readonly lift: number;
      readonly spin: number;
    }> = [];

    for (let i = 0; i < 8; i += 1) {
      const tex = glyphTextures[i % glyphTextures.length];
      const cm = new THREE.MeshBasicMaterial({
        ...(tex !== undefined ? { map: tex } : {}),
        transparent: true,
        opacity: 1,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      materials.push(cm);
      cardMats.push(cm);

      const holder = new THREE.Group();
      const card = new THREE.Mesh(cardGeo, cm);
      holder.add(card);
      group.add(holder);
      faceCards.push(card);

      items.push({
        obj: holder,
        ang: (i / 8) * Math.PI * 2,
        speed: (1.25 + (i % 3) * 0.45) * scale,
        lift: ((i % 4) - 1.5) * 0.65 * scale,
        spin: (i % 2 === 0 ? 1 : -1) * 4.5,
      });
    }

    for (let i = 0; i < 12; i += 1) {
      const g = i % 3 === 0 ? knotGeo : i % 3 === 1 ? cubeGeo : octaGeo;
      const pm = polyMats[i % polyMats.length] ?? polyMats[0];
      if (pm === undefined) continue;
      const mesh = new THREE.Mesh(g, pm);
      group.add(mesh);
      items.push({
        obj: mesh,
        ang: (i / 12) * Math.PI * 2 + 0.25,
        speed: (1.45 + (i % 4) * 0.4) * scale,
        lift: ((i % 5) - 2) * 0.55 * scale,
        spin: 6.5 + (i % 3) * 2.5,
      });
    }

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.36,
      elapsed: 0,
      faceCameraMeshes: faceCards,
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const ease = 1 - Math.pow(1 - p, 2.2);
        const fadeOut = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;

        for (const m of polyMats) {
          m.opacity = fadeOut;
        }
        for (const cm of cardMats) {
          cm.opacity = fadeOut;
        }

        for (const it of items) {
          const swirlAng = it.ang + ease * 2.1;
          const r = (0.2 + ease * 1.15) * it.speed;
          it.obj.position.set(
            Math.cos(swirlAng) * r,
            it.lift * ease + Math.sin(p * Math.PI) * 0.35 * scale,
            Math.sin(swirlAng) * r,
          );
          it.obj.rotation.x += dt * it.spin;
          it.obj.rotation.y += dt * it.spin * 0.8;
        }
      },
    });
  }

  // 28. monster_can: Glowing metallic black/neon-green energy can popping open with crackling electric green lightning mist!
  private spawnMonsterCan(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const canBodyMat = new THREE.MeshStandardMaterial({
      map: getMonsterCanTexture(),
      emissive: 0x16a34a,
      emissiveMap: getMonsterCanTexture(),
      emissiveIntensity: 0.95,
      roughness: 0.24,
      metalness: 0.78,
      transparent: true,
      opacity: 1,
    });
    const chromeRimMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.16,
      metalness: 0.94,
      transparent: true,
      opacity: 1,
    });
    const neonBoltMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mistSphereMat = new THREE.MeshBasicMaterial({
      color: 0x84cc16,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(canBodyMat, chromeRimMat, neonBoltMat, mistSphereMat);

    const canRig = new THREE.Group();
    const bodyGeo = new THREE.CylinderGeometry(0.38 * scale, 0.38 * scale, 1.24 * scale, 24);
    const rimGeo = new THREE.TorusGeometry(0.37 * scale, 0.032 * scale, 10, 24);
    const tabGeo = new THREE.BoxGeometry(0.18 * scale, 0.035 * scale, 0.28 * scale);
    const boltSegGeo = new THREE.CylinderGeometry(0.035 * scale, 0.045 * scale, 0.75 * scale, 6);
    const mistGeo = new THREE.SphereGeometry(0.28 * scale, 12, 10);
    geometries.push(bodyGeo, rimGeo, tabGeo, boltSegGeo, mistGeo);

    const canCylinder = new THREE.Mesh(bodyGeo, canBodyMat);
    const topRim = new THREE.Mesh(rimGeo, chromeRimMat);
    topRim.rotation.x = Math.PI * 0.5;
    topRim.position.y = 0.62 * scale;
    const bottomRim = new THREE.Mesh(rimGeo, chromeRimMat);
    bottomRim.rotation.x = Math.PI * 0.5;
    bottomRim.position.y = -0.62 * scale;
    const pullTab = new THREE.Mesh(tabGeo, chromeRimMat);
    pullTab.position.set(0, 0.64 * scale, 0.06 * scale);

    canRig.add(canCylinder, topRim, bottomRim, pullTab);
    group.add(canRig);

    const bolts: THREE.Mesh[] = [];
    for (let b = 0; b < 8; b += 1) {
      const bolt = new THREE.Mesh(boltSegGeo, neonBoltMat);
      const ang = (b / 8) * Math.PI * 2;
      bolt.position.set(Math.cos(ang) * 0.45 * scale, 1.05 * scale, Math.sin(ang) * 0.45 * scale);
      bolt.rotation.z = -Math.cos(ang) * 0.55;
      bolt.rotation.x = Math.sin(ang) * 0.55;
      group.add(bolt);
      bolts.push(bolt);
    }

    const mists: Array<{ readonly mesh: THREE.Mesh; readonly ang: number; readonly phase: number }> = [];
    for (let m = 0; m < 12; m += 1) {
      const sphere = new THREE.Mesh(mistGeo, mistSphereMat);
      group.add(sphere);
      mists.push({
        mesh: sphere,
        ang: (m / 12) * Math.PI * 2,
        phase: m / 12,
      });
    }

    let popped = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.44,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt, elapsed) => {
        const popAt = 0.24;
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;

        canRig.rotation.y += dt * 3.2;
        canBodyMat.opacity = fadeOut;
        chromeRimMat.opacity = fadeOut;

        if (p < popAt) {
          const shake = Math.sin(p * 110) * 0.08;
          canRig.rotation.z = shake;
          canRig.scale.setScalar(0.65 + (p / popAt) * 0.4);
        } else {
          if (!popped) {
            popped = true;
            this.triggerScreenShake(0.22, 0.24);
          }
          const fizzP = (p - popAt) / (1 - popAt);
          pullTab.rotation.x = -0.85;
          canRig.rotation.z = 0.12;

          const flicker = Math.sin(elapsed * 85) > -0.25 ? 1 : 0.35;
          neonBoltMat.opacity = flicker * (1 - fizzP * 0.65) * fadeOut;
          mistSphereMat.opacity = Math.sin(fizzP * Math.PI) * 0.58;

          for (let b = 0; b < bolts.length; b += 1) {
            const bolt = bolts[b];
            if (bolt === undefined) continue;
            bolt.position.y = (0.85 + fizzP * 1.45 + (b % 2) * 0.25) * scale;
          }

          for (const ms of mists) {
            const cyc = ((fizzP * 1.4 + ms.phase) % 1.0 + 1.0) % 1.0;
            const rad = (0.25 + cyc * 1.15) * scale;
            ms.mesh.position.set(
              Math.cos(ms.ang + fizzP * 3) * rad,
              (0.62 + cyc * 1.95) * scale,
              Math.sin(ms.ang + fizzP * 3) * rad,
            );
            ms.mesh.scale.setScalar(0.6 + cyc * 1.25);
          }
        }
      },
    });
  }

  // 29. cinema_reel: Giant spinning brass vintage film reel casting fluttering sepia filmstrip frames!
  private spawnCinemaReel(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const brassReelMat = new THREE.MeshStandardMaterial({
      color: 0xd9a441,
      emissive: 0x92400e,
      emissiveIntensity: 0.75,
      roughness: 0.26,
      metalness: 0.88,
      transparent: true,
      opacity: 1,
    });
    const filmFrameMat = new THREE.MeshBasicMaterial({
      map: getFilmstripFrameTexture(),
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const projectorConeMat = new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(brassReelMat, filmFrameMat, projectorConeMat);

    const reelFacing = new THREE.Group();
    const reelWheel = new THREE.Group();
    reelFacing.add(reelWheel);
    group.add(reelFacing);

    const rimGeo = new THREE.TorusGeometry(1.18 * scale, 0.075 * scale, 10, 36);
    const hubGeo = new THREE.CylinderGeometry(0.32 * scale, 0.32 * scale, 0.16 * scale, 18);
    const spokeGeo = new THREE.BoxGeometry(0.11 * scale, 2.24 * scale, 0.08 * scale);
    const frameGeo = new THREE.PlaneGeometry(0.95 * scale, 0.48 * scale);
    const beamConeGeo = new THREE.ConeGeometry(1.65 * scale, 3.4 * scale, 18, 1, true);
    geometries.push(rimGeo, hubGeo, spokeGeo, frameGeo, beamConeGeo);

    const frontFlange = new THREE.Mesh(rimGeo, brassReelMat);
    frontFlange.position.z = 0.07 * scale;
    const backFlange = new THREE.Mesh(rimGeo, brassReelMat);
    backFlange.position.z = -0.07 * scale;
    const hub = new THREE.Mesh(hubGeo, brassReelMat);
    hub.rotation.x = Math.PI * 0.5;
    reelWheel.add(frontFlange, backFlange, hub);

    for (let s = 0; s < 3; s += 1) {
      const spoke = new THREE.Mesh(spokeGeo, brassReelMat);
      spoke.rotation.z = (s / 3) * Math.PI;
      reelWheel.add(spoke);
    }

    const projectorBeam = new THREE.Mesh(beamConeGeo, projectorConeMat);
    projectorBeam.position.y = 0.35 * scale;
    group.add(projectorBeam);

    const frames: Array<{ readonly mesh: THREE.Mesh; readonly ang: number; readonly lift: number }> = [];
    const faceList: THREE.Object3D[] = [reelFacing];
    for (let f = 0; f < 10; f += 1) {
      const holder = new THREE.Group();
      const card = new THREE.Mesh(frameGeo, filmFrameMat);
      holder.add(card);
      group.add(holder);
      faceList.push(card);
      frames.push({
        mesh: card,
        ang: (f / 10) * Math.PI * 2,
        lift: ((f % 5) - 2) * 0.38 * scale,
      });
      // store holder via parent on update
    }

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.48,
      elapsed: 0,
      faceCameraMeshes: faceList,
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt, elapsed) => {
        const pop = Math.min(1, p / 0.2);
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;

        reelWheel.rotation.z -= dt * 9.5;
        reelFacing.scale.setScalar(0.45 + pop * 0.6);

        const projectorFlicker = 0.18 + (Math.sin(elapsed * 48) > 0 ? 0.1 : 0.02);
        projectorConeMat.opacity = projectorFlicker * fadeOut;
        brassReelMat.opacity = pop * fadeOut;
        filmFrameMat.opacity = pop * fadeOut * 0.95;

        for (let i = 0; i < frames.length; i += 1) {
          const fr = frames[i];
          if (fr === undefined || fr.mesh.parent === null) continue;
          const swirl = fr.ang + p * 4.2;
          const rad = (0.7 + p * 1.45) * scale;
          fr.mesh.parent.position.set(
            Math.cos(swirl) * rad,
            fr.lift + Math.sin(p * 7 + i) * 0.22 * scale,
            Math.sin(swirl) * rad,
          );
        }
      },
    });
  }

  // 30. hyundai_drift: Curved tire-skid smoke ribbon arcing rapidly across the target with twin red taillight streaks!
  private spawnHyundaiDrift(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.03, origin.z);
    group.rotation.y = computeSweepAngle(origin, options?.actorPos);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x1e293b,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const taillightMat = new THREE.MeshBasicMaterial({
      color: 0xff1e42,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const smokeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x475569,
      emissiveIntensity: 0.35,
      roughness: 0.9,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    materials.push(skidMat, taillightMat, smokeMat);

    const driftRadius = 2.15 * scale;
    const driftArc = Math.PI * 0.92;
    const skidInnerGeo = new THREE.RingGeometry(
      driftRadius - 0.42 * scale,
      driftRadius - 0.26 * scale,
      32,
      1,
      0,
      driftArc,
    );
    const skidOuterGeo = new THREE.RingGeometry(
      driftRadius + 0.26 * scale,
      driftRadius + 0.42 * scale,
      32,
      1,
      0,
      driftArc,
    );
    const tailInnerGeo = new THREE.TorusGeometry(
      driftRadius - 0.32 * scale,
      0.045 * scale,
      8,
      36,
      driftArc,
    );
    const tailOuterGeo = new THREE.TorusGeometry(
      driftRadius + 0.32 * scale,
      0.045 * scale,
      8,
      36,
      driftArc,
    );
    const puffGeo = new THREE.DodecahedronGeometry(0.34 * scale, 1);
    geometries.push(skidInnerGeo, skidOuterGeo, tailInnerGeo, tailOuterGeo, puffGeo);

    // Offset curve center to (-driftRadius, 0, 0) so the drift arc sweeps directly through (0, 0, 0)!
    const arcCenter = new THREE.Group();
    arcCenter.position.set(-driftRadius, 0, 0);
    group.add(arcCenter);

    const skidA = new THREE.Mesh(skidInnerGeo, skidMat);
    skidA.rotation.x = -Math.PI * 0.5;
    skidA.rotation.z = -driftArc * 0.5;
    const skidB = new THREE.Mesh(skidOuterGeo, skidMat);
    skidB.rotation.x = -Math.PI * 0.5;
    skidB.rotation.z = -driftArc * 0.5;

    const tailA = new THREE.Mesh(tailInnerGeo, taillightMat);
    tailA.rotation.x = Math.PI * 0.5;
    tailA.rotation.z = -driftArc * 0.5;
    tailA.position.y = 0.58 * scale;

    const tailB = new THREE.Mesh(tailOuterGeo, taillightMat);
    tailB.rotation.x = Math.PI * 0.5;
    tailB.rotation.z = -driftArc * 0.5;
    tailB.position.y = 0.58 * scale;

    arcCenter.add(skidA, skidB, tailA, tailB);

    const smokePuffs: Array<{ readonly mesh: THREE.Mesh; readonly frac: number }> = [];
    for (let i = 0; i < 14; i += 1) {
      const frac = i / 13;
      const puff = new THREE.Mesh(puffGeo, smokeMat);
      arcCenter.add(puff);
      smokePuffs.push({ mesh: puff, frac });
    }

    this.triggerScreenShake(0.28, 0.34);
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.36,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const sweepP = Math.min(1, p / 0.45);
        const fadeOut = p < 0.74 ? 1 : 1 - (p - 0.74) / 0.26;

        arcCenter.rotation.y = (1 - sweepP) * -0.55;
        skidMat.opacity = sweepP * fadeOut * 0.78;
        taillightMat.opacity = Math.sin(p * Math.PI) * 0.98;
        smokeMat.opacity = Math.sin(p * Math.PI) * 0.72;

        for (const sp of smokePuffs) {
          const visible = sweepP >= sp.frac;
          sp.mesh.visible = visible;
          if (!visible) continue;
          const age = Math.max(0, p - sp.frac * 0.45);
          const ang = -driftArc * 0.5 + sp.frac * driftArc;
          sp.mesh.position.set(
            Math.cos(ang) * driftRadius,
            (0.25 + age * 0.95) * scale,
            -Math.sin(ang) * driftRadius,
          );
          sp.mesh.scale.setScalar(0.55 + age * 1.65);
        }
      },
    });
  }

  // 31. pistachio_rush: Swirl of pastel-pistachio sugar stars, pink hearts & speed motes ascending around caster!
  private spawnPistachioRush(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.03, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const pistachioMat = new THREE.MeshStandardMaterial({
      color: 0x86efac,
      emissive: 0x22c55e,
      emissiveIntensity: 1.15,
      roughness: 0.25,
      transparent: true,
      opacity: 1,
    });
    const pinkHeartMat = new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      emissive: 0xdb2777,
      emissiveIntensity: 1.25,
      roughness: 0.22,
      transparent: true,
      opacity: 1,
    });
    const creamRibbonMat = new THREE.MeshBasicMaterial({
      color: 0xbbf7d0,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(pistachioMat, pinkHeartMat, creamRibbonMat);

    const starGeo = createVfxStarGeometry(0.18 * scale, 0.08 * scale, 0.05 * scale);
    const heartGeo = createVfxHeartGeometry(0.16 * scale, 0.05 * scale);
    const ringGeo = new THREE.TorusGeometry(0.95 * scale, 0.045 * scale, 10, 36);
    geometries.push(starGeo, heartGeo, ringGeo);

    const floorRing = new THREE.Mesh(ringGeo, creamRibbonMat);
    floorRing.rotation.x = Math.PI * 0.5;
    floorRing.position.y = 0.05;
    group.add(floorRing);

    const charms: Array<{
      readonly mesh: THREE.Mesh;
      readonly baseAng: number;
      readonly phase: number;
      readonly radius: number;
    }> = [];
    for (let i = 0; i < 16; i += 1) {
      const isHeart = i % 2 === 1;
      const mesh = new THREE.Mesh(isHeart ? heartGeo : starGeo, isHeart ? pinkHeartMat : pistachioMat);
      group.add(mesh);
      charms.push({
        mesh,
        baseAng: (i / 16) * Math.PI * 2,
        phase: i / 16,
        radius: (0.68 + (i % 3) * 0.16) * scale,
      });
    }

    const moteCount = 34;
    const positions = new Float32Array(moteCount * 3);
    const seeds = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i += 1) {
      seeds[i * 3] = (i / moteCount) * Math.PI * 2;
      seeds[i * 3 + 1] = (0.45 + Math.random() * 0.75) * scale;
      seeds[i * 3 + 2] = Math.random();
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfef08a,
      map: getSoftMoteTexture(),
      size: 0.2 * scale,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.42,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const env = Math.sin(p * Math.PI);
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;

        pistachioMat.opacity = fadeOut;
        pinkHeartMat.opacity = fadeOut;
        creamRibbonMat.opacity = env * 0.88;
        ptsMat.opacity = env * 0.95;
        floorRing.scale.setScalar(0.75 + p * 0.75);

        for (const ch of charms) {
          const cyc = ((p * 1.45 + ch.phase) % 1.0 + 1.0) % 1.0;
          const ang = ch.baseAng + p * 6.4;
          ch.mesh.position.set(
            Math.cos(ang) * ch.radius,
            (0.16 + cyc * 2.75) * scale,
            Math.sin(ang) * ch.radius,
          );
          ch.mesh.rotation.y += dt * 4.8;
          ch.mesh.scale.setScalar(Math.sin(cyc * Math.PI) * 1.15);
        }

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < moteCount; i += 1) {
            const ang = (seeds[i * 3] ?? 0) + p * 8.0;
            const rad = seeds[i * 3 + 1] ?? scale;
            const cyc = ((seeds[i * 3 + 2] ?? 0) + p * 1.8) % 1.0;
            posAttr.setXYZ(i, Math.cos(ang) * rad, cyc * 2.9 * scale, Math.sin(ang) * rad);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 32. wrench_throw: Spinning metallic steel torque wrench hurtling from caster into target with metallic spark ring!
  private spawnWrenchThrow(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      emissive: 0x334155,
      emissiveIntensity: 0.45,
      roughness: 0.2,
      metalness: 0.94,
      transparent: true,
      opacity: 1,
    });
    const gripMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.45,
      metalness: 0.35,
      transparent: true,
      opacity: 1,
    });
    const sparkRingMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(steelMat, gripMat, sparkRingMat);

    // Sculpted 3D Steel Torque Wrench Rig
    const wrenchRig = new THREE.Group();
    const shaftGeo = new THREE.BoxGeometry(0.14 * scale, 1.38 * scale, 0.08 * scale);
    const gripGeo = new THREE.CylinderGeometry(0.1 * scale, 0.1 * scale, 0.56 * scale, 12);
    const jawCollarGeo = new THREE.CylinderGeometry(0.24 * scale, 0.24 * scale, 0.1 * scale, 14);
    const jawProngGeo = new THREE.BoxGeometry(0.1 * scale, 0.28 * scale, 0.1 * scale);
    const ringGeo = new THREE.TorusGeometry(0.85 * scale, 0.055 * scale, 10, 32);
    geometries.push(shaftGeo, gripGeo, jawCollarGeo, jawProngGeo, ringGeo);

    const shaft = new THREE.Mesh(shaftGeo, steelMat);
    const grip = new THREE.Mesh(gripGeo, gripMat);
    grip.position.y = -0.46 * scale;
    const collar = new THREE.Mesh(jawCollarGeo, steelMat);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.y = 0.68 * scale;

    for (const side of [-1, 1]) {
      const prong = new THREE.Mesh(jawProngGeo, steelMat);
      prong.position.set(side * 0.15 * scale, 0.88 * scale, 0);
      wrenchRig.add(prong);
    }
    wrenchRig.add(shaft, grip, collar);
    group.add(wrenchRig);

    const sparkRing = new THREE.Mesh(ringGeo, sparkRingMat);
    group.add(sparkRing);

    const startOffset = new THREE.Vector3();
    if (options?.actorPos !== undefined) {
      startOffset.set(
        options.actorPos.x - origin.x,
        0.25 * scale,
        options.actorPos.z - origin.z,
      );
    } else {
      const yaw = computeSweepAngle(origin, undefined);
      startOffset.set(-Math.sin(yaw) * 4.2 * scale, 0.25 * scale, -Math.cos(yaw) * 4.2 * scale);
    }
    wrenchRig.rotation.y = Math.atan2(startOffset.x, startOffset.z);

    const sparkCount = 24;
    const positions = new Float32Array(sparkCount * 3);
    const vels = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i += 1) {
      const a = (i / sparkCount) * Math.PI * 2;
      const spd = (1.8 + (i % 4) * 0.65) * scale;
      vels[i * 3] = Math.cos(a) * spd;
      vels[i * 3 + 1] = (1.5 + (i % 3) * 0.8) * scale;
      vels[i * 3 + 2] = Math.sin(a) * spd;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfef08a,
      map: getSoftMoteTexture(),
      size: 0.22 * scale,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    let impacted = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.24,
      elapsed: 0,
      faceCameraMeshes: [sparkRing],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const hitAt = 0.36;
        const fadeOut = p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25;

        wrenchRig.rotation.x += dt * 26.0;
        steelMat.opacity = fadeOut;
        gripMat.opacity = fadeOut;

        if (p < hitAt) {
          const fp = p / hitAt;
          const arcY = Math.sin(fp * Math.PI) * 1.15 * scale;
          wrenchRig.position.set(
            startOffset.x * (1 - fp),
            startOffset.y * (1 - fp) + arcY,
            startOffset.z * (1 - fp),
          );
        } else {
          if (!impacted) {
            impacted = true;
            this.triggerScreenShake(0.28, 0.26);
            this.triggerHitStop(0.045);
          }
          const afterP = (p - hitAt) / (1 - hitAt);
          wrenchRig.position.set(
            -startOffset.x * 0.22 * afterP,
            (1.65 * afterP - 2.2 * afterP * afterP) * scale,
            -startOffset.z * 0.22 * afterP,
          );

          sparkRing.scale.setScalar(0.45 + afterP * 2.15);
          sparkRingMat.opacity = Math.max(0, (1 - afterP) * 0.95);
          ptsMat.opacity = Math.max(0, (1 - afterP) * 0.98);

          const posAttr = ptsGeo.getAttribute('position');
          if (posAttr instanceof THREE.BufferAttribute) {
            const t = afterP * 0.65;
            for (let i = 0; i < sparkCount; i += 1) {
              const vx = vels[i * 3] ?? 0;
              const vy = vels[i * 3 + 1] ?? 0;
              const vz = vels[i * 3 + 2] ?? 0;
              posAttr.setXYZ(i, vx * t, vy * t - 5.5 * scale * t * t, vz * t);
            }
            posAttr.needsUpdate = true;
          }
        }
      },
    });
  }

  // 33. leaf_vortex: Rapid spiraling funnel of golden-autumn/olive leaves swirling fiercely through the target!
  private spawnLeafVortex(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.03, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };
    const windVortexMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: VORTEX_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(0xfacc15) },
        uColorB: { value: new THREE.Color(0x65a30d) },
      },
    });
    materials.push(windVortexMat);

    const vortexPlaneGeo = new THREE.PlaneGeometry(2.9 * scale, 2.9 * scale);
    const leafGeo = new THREE.OctahedronGeometry(0.16 * scale, 0);
    geometries.push(vortexPlaneGeo, leafGeo);

    const groundVortex = new THREE.Mesh(vortexPlaneGeo, windVortexMat);
    groundVortex.rotation.x = -Math.PI * 0.5;
    groundVortex.position.y = 0.05;
    group.add(groundVortex);

    const leafColors: readonly number[] = [0xfacc15, 0xea580c, 0x84cc16, 0xf59e0b];
    const leafMats: THREE.MeshStandardMaterial[] = [];
    for (const hex of leafColors) {
      const lm = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.45,
        roughness: 0.5,
        transparent: true,
        opacity: 1,
      });
      materials.push(lm);
      leafMats.push(lm);
    }

    const leaves: Array<{
      readonly mesh: THREE.Mesh;
      readonly baseAng: number;
      readonly phase: number;
    }> = [];
    for (let i = 0; i < 30; i += 1) {
      const lm = leafMats[i % leafMats.length] ?? leafMats[0];
      if (lm === undefined) continue;
      const leaf = new THREE.Mesh(leafGeo, lm);
      leaf.scale.set(1.35, 0.25, 0.72);
      group.add(leaf);
      leaves.push({
        mesh: leaf,
        baseAng: (i / 30) * Math.PI * 2,
        phase: i / 30,
      });
    }

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.46,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;
        for (const lm of leafMats) {
          lm.opacity = fadeOut;
        }
        groundVortex.scale.setScalar(0.8 + p * 0.65);

        for (const lf of leaves) {
          const cyc = ((p * 1.65 + lf.phase) % 1.0 + 1.0) % 1.0;
          const funnelRadius = (0.38 + cyc * 1.25) * scale;
          const ang = lf.baseAng + p * 14.5 + cyc * 4.0;
          lf.mesh.position.set(
            Math.cos(ang) * funnelRadius,
            (0.12 + cyc * 3.15) * scale,
            Math.sin(ang) * funnelRadius,
          );
          lf.mesh.rotation.x += dt * 11.0;
          lf.mesh.rotation.y += dt * 13.0;
        }
      },
    });
  }

  // 34. stanley_doors: Two glowing wooden arched doors swinging open simultaneously with golden MP sparkles pouring out!
  private spawnStanleyDoors(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    group.rotation.y = computeSweepAngle(origin, undefined);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const oakFrameMat = new THREE.MeshStandardMaterial({
      color: 0x78350f,
      emissive: 0x451a03,
      emissiveIntensity: 0.45,
      roughness: 0.62,
      transparent: true,
      opacity: 1,
    });
    const doorWoodMat = new THREE.MeshStandardMaterial({
      color: 0xb45309,
      emissive: 0x92400e,
      emissiveIntensity: 0.55,
      roughness: 0.48,
      transparent: true,
      opacity: 1,
    });
    const portalGoldMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const brassKnobMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 1.2,
      roughness: 0.2,
      metalness: 0.9,
      transparent: true,
      opacity: 1,
    });
    materials.push(oakFrameMat, doorWoodMat, portalGoldMat, brassKnobMat);

    const doorW = 0.86 * scale;
    const doorH = 1.85 * scale;
    const jambGeo = new THREE.BoxGeometry(0.11 * scale, doorH, 0.14 * scale);
    const archTransomGeo = new THREE.TorusGeometry(doorW * 0.5, 0.065 * scale, 8, 18, Math.PI);
    const panelGeo = new THREE.BoxGeometry(doorW, doorH, 0.08 * scale);
    const knobGeo = new THREE.SphereGeometry(0.065 * scale, 10, 10);
    const portalPlaneGeo = new THREE.PlaneGeometry(doorW * 0.96, doorH * 0.98);
    geometries.push(jambGeo, archTransomGeo, panelGeo, knobGeo, portalPlaneGeo);

    const doorPivots: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const doorway = new THREE.Group();
      doorway.position.set(side * 0.78 * scale, 0, 0.35 * scale);

      for (const jSide of [-1, 1]) {
        const jamb = new THREE.Mesh(jambGeo, oakFrameMat);
        jamb.position.set(jSide * doorW * 0.52, doorH * 0.5, 0);
        doorway.add(jamb);
      }
      const arch = new THREE.Mesh(archTransomGeo, oakFrameMat);
      arch.position.set(0, doorH, 0);
      doorway.add(arch);

      const portalGlow = new THREE.Mesh(portalPlaneGeo, portalGoldMat);
      portalGlow.position.set(0, doorH * 0.5, -0.04 * scale);
      doorway.add(portalGlow);

      const hingePivot = new THREE.Group();
      hingePivot.position.set(-doorW * 0.5, doorH * 0.5, 0.02 * scale);

      const leaf = new THREE.Mesh(panelGeo, doorWoodMat);
      leaf.position.x = doorW * 0.5;
      const knob = new THREE.Mesh(knobGeo, brassKnobMat);
      knob.position.set(doorW * 0.84, -0.05 * scale, 0.07 * scale);
      hingePivot.add(leaf, knob);

      doorway.add(hingePivot);
      group.add(doorway);
      doorPivots.push(hingePivot);
    }

    const sparkleCount = 42;
    const positions = new Float32Array(sparkleCount * 3);
    const seeds = new Float32Array(sparkleCount * 3);
    for (let i = 0; i < sparkleCount; i += 1) {
      const doorSide = i % 2 === 0 ? -0.78 : 0.78;
      seeds[i * 3] = (doorSide + (Math.random() - 0.5) * 0.7) * scale;
      seeds[i * 3 + 1] = (0.2 + Math.random() * 1.65) * scale;
      seeds[i * 3 + 2] = Math.random();
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfde047,
      map: getSoftMoteTexture(),
      size: 0.24 * scale,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.54,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const swingP = Math.min(1, Math.max(0, (p - 0.1) / 0.42));
        const swingEase = 1 - Math.pow(1 - swingP, 2.4);
        const fadeOut = p < 0.78 ? 1 : 1 - (p - 0.78) / 0.22;

        for (const piv of doorPivots) {
          piv.rotation.y = -swingEase * 1.95;
        }

        oakFrameMat.opacity = fadeOut;
        doorWoodMat.opacity = fadeOut;
        brassKnobMat.opacity = fadeOut;
        portalGoldMat.opacity = swingEase * fadeOut * 0.85;
        ptsMat.opacity = swingEase * fadeOut * 0.95;

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < sparkleCount; i += 1) {
            const sx = seeds[i * 3] ?? 0;
            const sy = seeds[i * 3 + 1] ?? scale;
            const flow = ((seeds[i * 3 + 2] ?? 0) + p * 1.85) % 1.0;
            posAttr.setXYZ(
              i,
              sx * (1 + flow * 0.35),
              sy + flow * 0.65 * scale,
              (0.3 + flow * 2.35) * scale,
            );
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 35. med_cross: Crisp glowing white-and-red spinning medical cross halo lifting gently above ally!
  private spawnMedCross(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const whiteShellMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xf8fafc,
      emissiveIntensity: 0.95,
      roughness: 0.2,
      transparent: true,
      opacity: 1,
    });
    const rubyCrossMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.55,
      roughness: 0.18,
      transparent: true,
      opacity: 1,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfef2f2,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(whiteShellMat, rubyCrossMat, haloMat);

    const crossRig = new THREE.Group();
    const outerBarVGeo = new THREE.BoxGeometry(0.38 * scale, 1.12 * scale, 0.16 * scale);
    const outerBarHGeo = new THREE.BoxGeometry(1.12 * scale, 0.38 * scale, 0.16 * scale);
    const innerBarVGeo = new THREE.BoxGeometry(0.26 * scale, 0.98 * scale, 0.2 * scale);
    const innerBarHGeo = new THREE.BoxGeometry(0.98 * scale, 0.26 * scale, 0.2 * scale);
    const haloRingGeo = new THREE.TorusGeometry(0.84 * scale, 0.042 * scale, 10, 36);
    geometries.push(outerBarVGeo, outerBarHGeo, innerBarVGeo, innerBarHGeo, haloRingGeo);

    crossRig.add(
      new THREE.Mesh(outerBarVGeo, whiteShellMat),
      new THREE.Mesh(outerBarHGeo, whiteShellMat),
      new THREE.Mesh(innerBarVGeo, rubyCrossMat),
      new THREE.Mesh(innerBarHGeo, rubyCrossMat),
    );
    const halo = new THREE.Mesh(haloRingGeo, haloMat);
    halo.rotation.x = Math.PI * 0.5;
    crossRig.add(halo);
    group.add(crossRig);

    const count = 24;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      seeds[i * 3] = (i / count) * Math.PI * 2;
      seeds[i * 3 + 1] = (0.55 + Math.random() * 0.5) * scale;
      seeds[i * 3 + 2] = Math.random();
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: getSoftMoteTexture(),
      size: 0.19 * scale,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.34,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const env = Math.sin(p * Math.PI);
        const fadeOut = p < 0.74 ? 1 : 1 - (p - 0.74) / 0.26;

        crossRig.position.y = (-0.15 + p * 1.35) * scale;
        crossRig.rotation.y += dt * 3.4;
        crossRig.scale.setScalar(0.65 + Math.min(1, p * 3.2) * 0.42);
        halo.scale.setScalar(0.85 + p * 0.45);

        whiteShellMat.opacity = fadeOut;
        rubyCrossMat.opacity = fadeOut;
        haloMat.opacity = env * 0.88;
        ptsMat.opacity = env * 0.92;

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < count; i += 1) {
            const ang = (seeds[i * 3] ?? 0) + p * 3.6;
            const rad = seeds[i * 3 + 1] ?? scale;
            const y = (((seeds[i * 3 + 2] ?? 0) + p * 1.4) % 1.0 - 0.3) * 2.1 * scale;
            posAttr.setXYZ(i, Math.cos(ang) * rad, y, Math.sin(ang) * rad);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 36. ems_triage: Twin glowing white/emerald ambulance pulse rings radiating cleanly across both allies with floating crosses!
  private spawnEmsTriage(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.03, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const emeraldPulseMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const whitePulseMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const crossEmeraldMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      transparent: true,
      opacity: 1,
    });
    materials.push(emeraldPulseMat, whitePulseMat, crossEmeraldMat);

    const pulseRingGeo = new THREE.RingGeometry(0.72 * scale, 1.06 * scale, 40);
    const pulseTorusGeo = new THREE.TorusGeometry(0.95 * scale, 0.048 * scale, 10, 40);
    const miniVGeo = new THREE.BoxGeometry(0.14 * scale, 0.44 * scale, 0.08 * scale);
    const miniHGeo = new THREE.BoxGeometry(0.44 * scale, 0.14 * scale, 0.08 * scale);
    geometries.push(pulseRingGeo, pulseTorusGeo, miniVGeo, miniHGeo);

    const ringWhite = new THREE.Mesh(pulseRingGeo, whitePulseMat);
    ringWhite.rotation.x = -Math.PI * 0.5;
    ringWhite.position.y = 0.04;

    const ringEmerald = new THREE.Mesh(pulseTorusGeo, emeraldPulseMat);
    ringEmerald.rotation.x = Math.PI * 0.5;
    ringEmerald.position.y = 0.24 * scale;

    group.add(ringWhite, ringEmerald);

    const miniCrosses: Array<{ readonly rig: THREE.Group; readonly ang: number; readonly phase: number }> = [];
    for (let i = 0; i < 6; i += 1) {
      const rig = new THREE.Group();
      rig.add(new THREE.Mesh(miniVGeo, crossEmeraldMat), new THREE.Mesh(miniHGeo, whitePulseMat));
      group.add(rig);
      miniCrosses.push({
        rig,
        ang: (i / 6) * Math.PI * 2,
        phase: i / 6,
      });
    }

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.42,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const env = Math.sin(p * Math.PI);
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;

        const pulseA = (p * 1.4) % 1.0;
        const pulseB = ((p * 1.4 + 0.45) % 1.0 + 1.0) % 1.0;
        ringWhite.scale.setScalar(0.55 + pulseA * 2.45);
        whitePulseMat.opacity = (1 - pulseA) * fadeOut * 0.95;

        ringEmerald.scale.setScalar(0.55 + pulseB * 2.35);
        ringEmerald.position.y = (0.14 + pulseB * 0.75) * scale;
        emeraldPulseMat.opacity = (1 - pulseB) * fadeOut * 0.92;
        crossEmeraldMat.opacity = env * fadeOut;

        for (const mc of miniCrosses) {
          const a = mc.ang + p * 2.1;
          const rad = (0.82 + p * 0.35) * scale;
          mc.rig.position.set(
            Math.cos(a) * rad,
            (0.3 + p * 1.95 + Math.sin(mc.phase * 6) * 0.25) * scale,
            Math.sin(a) * rad,
          );
          mc.rig.rotation.y += dt * 3.2;
        }
      },
    });
  }

  // 37. mute_vanish: Giant glowing red crossed-out microphone ring snapping shut + dissipating dark smoke puff!
  private spawnMuteVanish(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const muteRedMat = new THREE.MeshBasicMaterial({
      color: 0xff1e42,
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const micWhiteMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const darkSmokeMat = new THREE.MeshStandardMaterial({
      color: 0x181526,
      emissive: 0x312e81,
      emissiveIntensity: 0.38,
      roughness: 0.92,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    });
    materials.push(muteRedMat, micWhiteMat, darkSmokeMat);

    const iconFacing = new THREE.Group();
    iconFacing.position.y = 0.22 * scale;
    group.add(iconFacing);

    const circleGeo = new THREE.TorusGeometry(1.12 * scale, 0.095 * scale, 10, 36);
    const slashBarGeo = new THREE.BoxGeometry(2.24 * scale, 0.16 * scale, 0.08 * scale);
    const micCapsuleGeo = new THREE.CylinderGeometry(0.24 * scale, 0.24 * scale, 0.62 * scale, 16);
    const micCapGeo = new THREE.SphereGeometry(0.24 * scale, 14, 10);
    const cradleGeo = new THREE.TorusGeometry(0.42 * scale, 0.045 * scale, 8, 18, Math.PI);
    const stemGeo = new THREE.BoxGeometry(0.08 * scale, 0.28 * scale, 0.06 * scale);
    const smokePuffGeo = new THREE.DodecahedronGeometry(0.46 * scale, 1);
    geometries.push(
      circleGeo,
      slashBarGeo,
      micCapsuleGeo,
      micCapGeo,
      cradleGeo,
      stemGeo,
      smokePuffGeo,
    );

    const outerCircle = new THREE.Mesh(circleGeo, muteRedMat);
    const slashBar = new THREE.Mesh(slashBarGeo, muteRedMat);
    slashBar.rotation.z = -Math.PI * 0.25;
    slashBar.position.z = 0.08 * scale;

    const micBody = new THREE.Mesh(micCapsuleGeo, micWhiteMat);
    micBody.position.y = 0.16 * scale;
    const micTop = new THREE.Mesh(micCapGeo, micWhiteMat);
    micTop.position.y = 0.47 * scale;
    const micBot = new THREE.Mesh(micCapGeo, micWhiteMat);
    micBot.position.y = -0.15 * scale;
    const cradle = new THREE.Mesh(cradleGeo, micWhiteMat);
    cradle.rotation.z = Math.PI;
    cradle.position.y = 0.06 * scale;
    const micStem = new THREE.Mesh(stemGeo, micWhiteMat);
    micStem.position.y = -0.5 * scale;

    iconFacing.add(outerCircle, slashBar, micBody, micTop, micBot, cradle, micStem);

    const smokePuffs: Array<{
      readonly mesh: THREE.Mesh;
      readonly dx: number;
      readonly dy: number;
      readonly dz: number;
    }> = [];
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      const puff = new THREE.Mesh(smokePuffGeo, darkSmokeMat);
      group.add(puff);
      smokePuffs.push({
        mesh: puff,
        dx: Math.cos(a) * (0.75 + (i % 3) * 0.32) * scale,
        dy: ((i % 4) * 0.35 - 0.35) * scale,
        dz: Math.sin(a) * (0.75 + (i % 3) * 0.32) * scale,
      });
    }

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.38,
      elapsed: 0,
      faceCameraMeshes: [iconFacing],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const snapP = Math.min(1, p / 0.22);
        const fadeOut = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;

        iconFacing.scale.setScalar(1.35 - snapP * 0.35);
        slashBar.scale.set(snapP, 1, 1);
        muteRedMat.opacity = fadeOut;
        micWhiteMat.opacity = fadeOut * 0.92;

        const smokeEase = 1 - Math.pow(1 - p, 2.0);
        darkSmokeMat.opacity = Math.sin(p * Math.PI) * 0.85;
        for (const sp of smokePuffs) {
          sp.mesh.position.set(
            sp.dx * (0.25 + smokeEase * 1.35),
            sp.dy + smokeEase * 0.85 * scale,
            sp.dz * (0.25 + smokeEase * 1.35),
          );
          sp.mesh.scale.setScalar(0.55 + smokeEase * 1.25);
        }
      },
    });
  }

  // 38. fuji_slash: Razor-sharp icy white-and-indigo mountain-crescent katana slash sweeping across with drifting snow petals!
  private spawnFujiSlash(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };
    const katanaSlashMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: SLASH_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uColorA: { value: new THREE.Color(0xffffff) },
        uColorB: { value: new THREE.Color(0x4338ca) },
      },
    });
    const fujiMountainMat = new THREE.MeshBasicMaterial({
      color: 0x312e81,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const snowCapMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(katanaSlashMat, fujiMountainMat, snowCapMat);

    const facing = new THREE.Group();
    group.add(facing);

    const slashPlaneGeo = new THREE.PlaneGeometry(3.8 * scale, 3.8 * scale);
    const mountainGeo = new THREE.ConeGeometry(1.95 * scale, 1.75 * scale, 4, 1, true);
    const capGeo = new THREE.ConeGeometry(0.86 * scale, 0.76 * scale, 4, 1, true);
    const petalGeo = new THREE.OctahedronGeometry(0.085 * scale, 0);
    geometries.push(slashPlaneGeo, mountainGeo, capGeo, petalGeo);

    const mainSlash = new THREE.Mesh(slashPlaneGeo, katanaSlashMat);
    mainSlash.rotation.z = -0.46;
    const crossSlash = new THREE.Mesh(slashPlaneGeo, katanaSlashMat);
    crossSlash.rotation.z = 2.68;
    crossSlash.scale.setScalar(0.84);
    facing.add(mainSlash, crossSlash);

    // Translucent iconic Mt. Fuji silhouette rising behind the icy katana cut!
    const fujiCone = new THREE.Mesh(mountainGeo, fujiMountainMat);
    fujiCone.position.set(0, 0.28 * scale, -0.35 * scale);
    const fujiSnow = new THREE.Mesh(capGeo, snowCapMat);
    fujiSnow.position.set(0, 0.78 * scale, -0.35 * scale);
    group.add(fujiCone, fujiSnow);

    const petals: Array<{
      readonly mesh: THREE.Mesh;
      readonly sx: number;
      readonly sy: number;
      readonly sz: number;
    }> = [];
    for (let i = 0; i < 28; i += 1) {
      const petal = new THREE.Mesh(petalGeo, snowCapMat);
      petal.scale.set(1.4, 0.3, 0.85);
      group.add(petal);
      petals.push({
        mesh: petal,
        sx: ((i % 7) - 3) * 0.48 * scale,
        sy: (0.8 + (i % 5) * 0.35) * scale,
        sz: (((i * 3) % 5) - 2) * 0.36 * scale,
      });
    }

    this.triggerScreenShake(0.28, 0.28);
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.32,
      elapsed: 0,
      faceCameraMeshes: [facing],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const env = Math.sin(p * Math.PI);
        mainSlash.scale.setScalar(0.86 + p * 0.42);
        fujiMountainMat.opacity = env * 0.56;
        snowCapMat.opacity = env * 0.9;

        for (let i = 0; i < petals.length; i += 1) {
          const pt = petals[i];
          if (pt === undefined) continue;
          pt.mesh.position.set(
            pt.sx + Math.sin(p * 6 + i) * 0.35 * scale,
            pt.sy - p * 1.45 * scale,
            pt.sz,
          );
          pt.mesh.rotation.x += dt * 5.0;
          pt.mesh.rotation.z += dt * 4.2;
        }
      },
    });
  }

  // 39. halberd_cleave: Heavy gleaming steel sweeping polearm crescent blade arc with directional steel sparks!
  private spawnHalberdCleave(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    group.rotation.y = computeSweepAngle(origin, options?.actorPos);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };
    const steelArcMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: SLASH_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uColorA: { value: new THREE.Color(0xf8fafc) },
        uColorB: { value: new THREE.Color(0x94a3b8) },
      },
    });
    const bladeChromeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x64748b,
      emissiveIntensity: 0.65,
      roughness: 0.16,
      metalness: 0.94,
      transparent: true,
      opacity: 1,
    });
    const haftWoodMat = new THREE.MeshStandardMaterial({
      color: 0x7c2d12,
      roughness: 0.65,
      transparent: true,
      opacity: 1,
    });
    materials.push(steelArcMat, bladeChromeMat, haftWoodMat);

    const cleavePlaneGeo = new THREE.PlaneGeometry(3.7 * scale, 3.7 * scale);
    const haftGeo = new THREE.CylinderGeometry(0.055 * scale, 0.06 * scale, 3.2 * scale, 10);
    const axeCrescentGeo = new THREE.TorusGeometry(0.54 * scale, 0.12 * scale, 6, 16, Math.PI * 0.78);
    const spikeGeo = new THREE.ConeGeometry(0.1 * scale, 0.68 * scale, 6);
    geometries.push(cleavePlaneGeo, haftGeo, axeCrescentGeo, spikeGeo);

    const cleaveArc = new THREE.Mesh(cleavePlaneGeo, steelArcMat);
    cleaveArc.rotation.x = -Math.PI * 0.42;
    group.add(cleaveArc);

    const polearmPivot = new THREE.Group();
    const haft = new THREE.Mesh(haftGeo, haftWoodMat);
    haft.rotation.z = Math.PI * 0.5;
    haft.position.x = 0.65 * scale;
    const axeBlade = new THREE.Mesh(axeCrescentGeo, bladeChromeMat);
    axeBlade.position.set(1.85 * scale, 0, 0.18 * scale);
    axeBlade.rotation.x = Math.PI * 0.5;
    const topSpike = new THREE.Mesh(spikeGeo, bladeChromeMat);
    topSpike.rotation.z = -Math.PI * 0.5;
    topSpike.position.set(2.45 * scale, 0, 0);

    polearmPivot.add(haft, axeBlade, topSpike);
    polearmPivot.rotation.x = 0.24;
    group.add(polearmPivot);

    const sparkCount = 26;
    const positions = new Float32Array(sparkCount * 3);
    const seeds = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i += 1) {
      const a = -0.6 + (i / sparkCount) * 2.1;
      const spd = (1.8 + (i % 4) * 0.6) * scale;
      seeds[i * 3] = Math.cos(a) * spd;
      seeds[i * 3 + 1] = ((i % 5) - 1.5) * 0.45 * scale;
      seeds[i * 3 + 2] = Math.sin(a) * spd;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfde047,
      map: getSoftMoteTexture(),
      size: 0.21 * scale,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.triggerScreenShake(0.26, 0.26);
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.28,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p) => {
        const sweep = 1 - Math.pow(1 - Math.min(1, p / 0.48), 2.4);
        const fadeOut = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;

        polearmPivot.rotation.y = -1.75 + sweep * 3.35;
        cleaveArc.scale.setScalar(0.85 + sweep * 0.4);
        bladeChromeMat.opacity = fadeOut;
        haftWoodMat.opacity = fadeOut;
        ptsMat.opacity = (1 - p * p) * 0.95;

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < sparkCount; i += 1) {
            const vx = seeds[i * 3] ?? 0;
            const vy = seeds[i * 3 + 1] ?? 0;
            const vz = seeds[i * 3 + 2] ?? 0;
            posAttr.setXYZ(i, vx * p * 1.4, vy * p + 0.1 * scale, vz * p * 1.4);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 40. soviet_anvil: Giant crimson-and-iron anvil plunging downward from the sky with golden star shockwave & screen shake!
  private spawnSovietAnvil(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.38,
      metalness: 0.88,
      transparent: true,
      opacity: 1,
    });
    const crimsonPlateMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.75,
      roughness: 0.32,
      metalness: 0.65,
      transparent: true,
      opacity: 1,
    });
    const goldStarMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ironMat, crimsonPlateMat, goldStarMat);

    const anvilRig = new THREE.Group();
    const baseFootGeo = new THREE.BoxGeometry(1.48 * scale, 0.32 * scale, 0.88 * scale);
    const waistGeo = new THREE.BoxGeometry(0.96 * scale, 0.48 * scale, 0.62 * scale);
    const topDeckGeo = new THREE.BoxGeometry(1.78 * scale, 0.38 * scale, 0.82 * scale);
    const hornGeo = new THREE.ConeGeometry(0.32 * scale, 0.92 * scale, 12);
    const sideBadgeGeo = createVfxStarGeometry(0.24 * scale, 0.1 * scale, 0.06 * scale);
    const shockStarGeo = createVfxStarGeometry(1.35 * scale, 0.56 * scale, 0.05 * scale);
    const shockRingGeo = new THREE.RingGeometry(0.85 * scale, 1.32 * scale, 36);
    geometries.push(
      baseFootGeo,
      waistGeo,
      topDeckGeo,
      hornGeo,
      sideBadgeGeo,
      shockStarGeo,
      shockRingGeo,
    );

    const foot = new THREE.Mesh(baseFootGeo, ironMat);
    foot.position.y = 0.16 * scale;
    const waist = new THREE.Mesh(waistGeo, crimsonPlateMat);
    waist.position.y = 0.54 * scale;
    const topDeck = new THREE.Mesh(topDeckGeo, ironMat);
    topDeck.position.y = 0.94 * scale;
    const horn = new THREE.Mesh(hornGeo, ironMat);
    horn.rotation.z = -Math.PI * 0.5;
    horn.position.set(1.28 * scale, 0.94 * scale, 0);

    for (const side of [-1, 1]) {
      const badge = new THREE.Mesh(sideBadgeGeo, goldStarMat);
      badge.position.set(0, 0.56 * scale, side * 0.34 * scale);
      anvilRig.add(badge);
    }
    anvilRig.add(foot, waist, topDeck, horn);
    group.add(anvilRig);

    const groundStar = new THREE.Mesh(shockStarGeo, goldStarMat);
    groundStar.rotation.x = -Math.PI * 0.5;
    groundStar.position.y = 0.05;
    const groundRing = new THREE.Mesh(shockRingGeo, goldStarMat);
    groundRing.rotation.x = -Math.PI * 0.5;
    groundRing.position.y = 0.04;
    group.add(groundStar, groundRing);

    let slammed = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.48,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const impactAt = 0.32;
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;

        ironMat.opacity = fadeOut;
        crimsonPlateMat.opacity = fadeOut;

        if (p < impactAt) {
          const drop = Math.pow(p / impactAt, 2.5);
          anvilRig.position.y = (1 - drop) * 6.2 * scale;
          goldStarMat.opacity = drop * 0.85;
          groundStar.visible = false;
          groundRing.visible = false;
        } else {
          if (!slammed) {
            slammed = true;
            this.triggerScreenShake(0.42, 0.42);
            this.triggerHitStop(0.06);
          }
          const afterP = (p - impactAt) / (1 - impactAt);
          const hop = Math.sin(Math.min(1, afterP * 3.5) * Math.PI) * 0.16 * (1 - afterP);
          anvilRig.position.y = hop * scale;

          groundStar.visible = true;
          groundRing.visible = true;
          groundStar.scale.setScalar(0.65 + afterP * 2.55);
          groundRing.scale.setScalar(0.75 + afterP * 2.85);
          goldStarMat.opacity = Math.max(0, (1 - afterP * 0.85) * fadeOut);
        }
      },
    });
  }

  // 41. wheat_aura: Rising golden harvest wheat sheaves & warm amber sun-motes encircling the team!
  private spawnWheatAura(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };
    const sunbeamMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: AURA_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(0xfef08a) },
        uColorB: { value: new THREE.Color(0xd97706) },
      },
    });
    const wheatGoldMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xb45309,
      emissiveIntensity: 0.75,
      roughness: 0.45,
      transparent: true,
      opacity: 1,
    });
    materials.push(sunbeamMat, wheatGoldMat);

    const cylGeo = new THREE.CylinderGeometry(1.05 * scale, 1.25 * scale, 2.9 * scale, 24, 1, true);
    const stalkGeo = new THREE.CylinderGeometry(0.025 * scale, 0.03 * scale, 0.92 * scale, 6);
    const earGeo = new THREE.ConeGeometry(0.11 * scale, 0.48 * scale, 7);
    geometries.push(cylGeo, stalkGeo, earGeo);

    const sunbeamCyl = new THREE.Mesh(cylGeo, sunbeamMat);
    sunbeamCyl.position.y = 1.45 * scale;
    group.add(sunbeamCyl);

    const sheaves: Array<{ readonly rig: THREE.Group; readonly ang: number }> = [];
    for (let i = 0; i < 10; i += 1) {
      const ang = (i / 10) * Math.PI * 2;
      const sheaf = new THREE.Group();
      const stalk = new THREE.Mesh(stalkGeo, wheatGoldMat);
      stalk.position.y = 0.46 * scale;
      const ear = new THREE.Mesh(earGeo, wheatGoldMat);
      ear.position.y = 1.02 * scale;
      sheaf.add(stalk, ear);
      sheaf.rotation.z = -0.14;
      group.add(sheaf);
      sheaves.push({ rig: sheaf, ang });
    }

    const moteCount = 32;
    const positions = new Float32Array(moteCount * 3);
    const seeds = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i += 1) {
      seeds[i * 3] = (i / moteCount) * Math.PI * 2;
      seeds[i * 3 + 1] = (0.45 + Math.random() * 0.85) * scale;
      seeds[i * 3 + 2] = Math.random();
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xfef3c7,
      map: getSoftMoteTexture(),
      size: 0.22 * scale,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.44,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const rise = Math.min(1, p / 0.28);
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;

        sunbeamCyl.rotation.y += dt * 2.4;
        wheatGoldMat.opacity = rise * fadeOut;
        ptsMat.opacity = Math.sin(p * Math.PI) * 0.95;

        for (const sh of sheaves) {
          const a = sh.ang + p * 1.4;
          const rad = 0.98 * scale;
          sh.rig.position.set(
            Math.cos(a) * rad,
            (-0.55 + rise * 0.65) * scale,
            Math.sin(a) * rad,
          );
          sh.rig.rotation.y = -a;
        }

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < moteCount; i += 1) {
            const a = (seeds[i * 3] ?? 0) + p * 3.4;
            const r = seeds[i * 3 + 1] ?? scale;
            const cyc = ((seeds[i * 3 + 2] ?? 0) + p * 1.4) % 1.0;
            posAttr.setXYZ(i, Math.cos(a) * r, cyc * 2.85 * scale, Math.sin(a) * r);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 42. nord_cleave: Frosty steel-blue runic greatsword cleave trailing glacial mist shards!
  private spawnNordCleave(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    group.rotation.y = computeSweepAngle(origin, options?.actorPos);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };
    const frostSlashMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: SLASH_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uColorA: { value: new THREE.Color(0xe0f2fe) },
        uColorB: { value: new THREE.Color(0x0284c7) },
      },
    });
    const nordSteelMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.95,
      roughness: 0.2,
      metalness: 0.88,
      transparent: true,
      opacity: 1,
    });
    const glacialIceMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(frostSlashMat, nordSteelMat, glacialIceMat);

    const slashGeo = new THREE.PlaneGeometry(3.6 * scale, 3.6 * scale);
    const bladeGeo = new THREE.BoxGeometry(0.24 * scale, 2.35 * scale, 0.06 * scale);
    const tipGeo = new THREE.ConeGeometry(0.16 * scale, 0.48 * scale, 4);
    const guardGeo = new THREE.BoxGeometry(0.84 * scale, 0.12 * scale, 0.14 * scale);
    const gripGeo = new THREE.CylinderGeometry(0.055 * scale, 0.065 * scale, 0.56 * scale, 8);
    const iceShardGeo = new THREE.ConeGeometry(0.15 * scale, 0.65 * scale, 5);
    geometries.push(slashGeo, bladeGeo, tipGeo, guardGeo, gripGeo, iceShardGeo);

    const facingSlash = new THREE.Group();
    const slashMesh = new THREE.Mesh(slashGeo, frostSlashMat);
    slashMesh.rotation.z = -0.78;
    facingSlash.add(slashMesh);
    group.add(facingSlash);

    // Giant Nordic Runic Greatsword Pivot
    const swordPivot = new THREE.Group();
    const blade = new THREE.Mesh(bladeGeo, nordSteelMat);
    blade.position.y = 1.35 * scale;
    const tip = new THREE.Mesh(tipGeo, glacialIceMat);
    tip.position.y = 2.74 * scale;
    tip.rotation.y = Math.PI * 0.25;
    const crossguard = new THREE.Mesh(guardGeo, nordSteelMat);
    crossguard.position.y = 0.18 * scale;
    const hilt = new THREE.Mesh(gripGeo, nordSteelMat);
    hilt.position.y = -0.14 * scale;
    swordPivot.add(blade, tip, crossguard, hilt);
    swordPivot.rotation.z = 0.55;
    group.add(swordPivot);

    const iceShards: Array<{ readonly mesh: THREE.Mesh; readonly idx: number }> = [];
    for (let i = 0; i < 12; i += 1) {
      const shard = new THREE.Mesh(iceShardGeo, glacialIceMat);
      const lineX = ((i / 11) - 0.5) * 2.4 * scale;
      shard.position.set(lineX, -origin.y + 0.28 * scale, ((i % 3) - 1) * 0.35 * scale);
      shard.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.25;
      group.add(shard);
      iceShards.push({ mesh: shard, idx: i });
    }

    this.triggerScreenShake(0.28, 0.28);
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.34,
      elapsed: 0,
      faceCameraMeshes: [facingSlash],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p) => {
        const cleaveP = Math.min(1, p / 0.42);
        const ease = 1 - Math.pow(1 - cleaveP, 2.5);
        const fadeOut = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;

        swordPivot.rotation.x = -1.35 + ease * 2.65;
        nordSteelMat.opacity = fadeOut;
        glacialIceMat.opacity = Math.sin(p * Math.PI) * 0.9;

        for (const ic of iceShards) {
          const trigger = ic.idx / 12;
          const up = Math.max(0, Math.min(1, (p - trigger * 0.32) / 0.24));
          ic.mesh.scale.set(1, Math.max(0.01, up * fadeOut), 1);
        }
      },
    });
  }

  // 43. gavel_slam: Giant carved mahogany-and-brass courtroom gavel crashing straight down with golden impact ring!
  private spawnGavelSlam(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.02, origin.z);
    group.rotation.y = computeSweepAngle(origin, options?.actorPos);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const mahoganyMat = new THREE.MeshStandardMaterial({
      color: 0x5c2013,
      emissive: 0x2a0a04,
      emissiveIntensity: 0.4,
      roughness: 0.28,
      metalness: 0.18,
      transparent: true,
      opacity: 1,
    });
    const brassBandMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 1.15,
      roughness: 0.18,
      metalness: 0.92,
      transparent: true,
      opacity: 1,
    });
    const goldShockMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(mahoganyMat, brassBandMat, goldShockMat);

    const soundBlockGeo = new THREE.CylinderGeometry(0.92 * scale, 1.06 * scale, 0.24 * scale, 24);
    const headGeo = new THREE.CylinderGeometry(0.46 * scale, 0.46 * scale, 1.56 * scale, 20);
    const collarBandGeo = new THREE.TorusGeometry(0.47 * scale, 0.048 * scale, 10, 24);
    const handleGeo = new THREE.CylinderGeometry(0.1 * scale, 0.13 * scale, 2.45 * scale, 14);
    const shockRingGeo = new THREE.RingGeometry(0.85 * scale, 1.32 * scale, 40);
    geometries.push(soundBlockGeo, headGeo, collarBandGeo, handleGeo, shockRingGeo);

    const soundBlock = new THREE.Mesh(soundBlockGeo, mahoganyMat);
    soundBlock.position.y = 0.12 * scale;
    group.add(soundBlock);

    // Pivot at rear end of handle so swinging X slams the mallet head straight down onto (0, 0.65, 0)!
    const gavelPivot = new THREE.Group();
    gavelPivot.position.set(0, 0.68 * scale, -2.15 * scale);

    const handle = new THREE.Mesh(handleGeo, mahoganyMat);
    handle.rotation.x = Math.PI * 0.5;
    handle.position.z = 1.1 * scale;

    const malletHead = new THREE.Mesh(headGeo, mahoganyMat);
    malletHead.position.z = 2.15 * scale;
    gavelPivot.add(handle, malletHead);

    for (const vSide of [-1, 1]) {
      const band = new THREE.Mesh(collarBandGeo, brassBandMat);
      band.rotation.x = Math.PI * 0.5;
      band.position.set(0, vSide * 0.52 * scale, 2.15 * scale);
      gavelPivot.add(band);
    }
    group.add(gavelPivot);

    const shockInner = new THREE.Mesh(shockRingGeo, goldShockMat);
    shockInner.rotation.x = -Math.PI * 0.5;
    shockInner.position.y = 0.05;
    const shockOuter = new THREE.Mesh(shockRingGeo, goldShockMat);
    shockOuter.rotation.x = -Math.PI * 0.5;
    shockOuter.position.y = 0.06;
    group.add(shockInner, shockOuter);

    let struck = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.42,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p) => {
        const strikeAt = 0.35;
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;

        mahoganyMat.opacity = fadeOut;
        brassBandMat.opacity = fadeOut;

        if (p < strikeAt) {
          const swing = Math.pow(p / strikeAt, 2.6);
          gavelPivot.rotation.x = -(1 - swing) * 1.28;
          goldShockMat.opacity = 0;
        } else {
          if (!struck) {
            struck = true;
            this.triggerScreenShake(0.36, 0.34);
            this.triggerHitStop(0.055);
          }
          const afterP = (p - strikeAt) / (1 - strikeAt);
          const bounce = Math.sin(Math.min(1, afterP * 3.0) * Math.PI) * 0.18 * (1 - afterP);
          gavelPivot.rotation.x = -bounce;

          shockInner.scale.setScalar(0.75 + afterP * 2.45);
          shockOuter.scale.setScalar(0.95 + afterP * 3.35);
          goldShockMat.opacity = Math.max(0, (1 - afterP) * 0.95);
        }
      },
    });
  }

  // 44. gene_helix: Glowing double-helix emerald DNA ribbon coiling upward around caster with clean sparkle repair motes!
  private spawnGeneHelix(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.04, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const emeraldStrandMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cyanStrandMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const bondMat = new THREE.MeshBasicMaterial({
      color: 0xa7f3d0,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(emeraldStrandMat, cyanStrandMat, bondMat);

    const helixRig = new THREE.Group();
    group.add(helixRig);

    const nodeGeo = new THREE.SphereGeometry(0.115 * scale, 12, 10);
    const rungGeo = new THREE.CylinderGeometry(0.032 * scale, 0.032 * scale, 1.68 * scale, 8);
    geometries.push(nodeGeo, rungGeo);

    const rungCount = 22;
    const rungs: Array<{ readonly holder: THREE.Group; readonly frac: number }> = [];
    for (let i = 0; i < rungCount; i += 1) {
      const frac = i / (rungCount - 1);
      const holder = new THREE.Group();
      holder.position.y = (0.12 + frac * 2.85) * scale;
      holder.rotation.y = frac * Math.PI * 3.5;

      const nodeA = new THREE.Mesh(nodeGeo, emeraldStrandMat);
      nodeA.position.x = -0.84 * scale;
      const nodeB = new THREE.Mesh(nodeGeo, cyanStrandMat);
      nodeB.position.x = 0.84 * scale;
      const bond = new THREE.Mesh(rungGeo, bondMat);
      bond.rotation.z = Math.PI * 0.5;

      holder.add(nodeA, nodeB, bond);
      helixRig.add(holder);
      rungs.push({ holder, frac });
    }

    const moteCount = 32;
    const positions = new Float32Array(moteCount * 3);
    const seeds = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i += 1) {
      seeds[i * 3] = (i / moteCount) * Math.PI * 2;
      seeds[i * 3 + 1] = (0.55 + Math.random() * 0.65) * scale;
      seeds[i * 3 + 2] = Math.random();
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometries.push(ptsGeo);

    const ptsMat = new THREE.PointsMaterial({
      color: 0xd1fae5,
      map: getSoftMoteTexture(),
      size: 0.2 * scale,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(ptsMat);
    group.add(new THREE.Points(ptsGeo, ptsMat));

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.5,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;
        helixRig.rotation.y += dt * 3.8;

        emeraldStrandMat.opacity = fadeOut * 0.95;
        cyanStrandMat.opacity = fadeOut * 0.95;
        bondMat.opacity = fadeOut * 0.8;
        ptsMat.opacity = Math.sin(p * Math.PI) * 0.95;

        const climbFront = Math.min(1, p / 0.48);
        for (const r of rungs) {
          const vis = climbFront >= r.frac;
          r.holder.visible = vis;
          if (vis) {
            const local = Math.min(1, (climbFront - r.frac) * 5 + 0.2);
            r.holder.scale.setScalar(local);
          }
        }

        const posAttr = ptsGeo.getAttribute('position');
        if (posAttr instanceof THREE.BufferAttribute) {
          for (let i = 0; i < moteCount; i += 1) {
            const a = (seeds[i * 3] ?? 0) + p * 4.2;
            const rad = seeds[i * 3 + 1] ?? scale;
            const cyc = ((seeds[i * 3 + 2] ?? 0) + p * 1.45) % 1.0;
            posAttr.setXYZ(i, Math.cos(a) * rad, cyc * 3.0 * scale, Math.sin(a) * rad);
          }
          posAttr.needsUpdate = true;
        }
      },
    });
  }

  // 45. bio_plume: Billowing eerie emerald/purple laboratory gas spheres blooming outward over enemies!
  private spawnBioPlume(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.set(origin.x, 0.03, origin.z);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const uProgress = { value: 0 };
    const uTime = { value: 0 };
    const poolVortexMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: VORTEX_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress,
        uTime,
        uColorA: { value: new THREE.Color(0x34d399) },
        uColorB: { value: new THREE.Color(0x9333ea) },
      },
    });
    const emeraldGasMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x059669,
      emissiveIntensity: 1.15,
      roughness: 0.55,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    const purpleGasMat = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x6b21a8,
      emissiveIntensity: 1.15,
      roughness: 0.55,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    materials.push(poolVortexMat, emeraldGasMat, purpleGasMat);

    const poolGeo = new THREE.PlaneGeometry(3.1 * scale, 3.1 * scale);
    const gasSphereGeo = new THREE.SphereGeometry(0.42 * scale, 16, 12);
    geometries.push(poolGeo, gasSphereGeo);

    const groundPool = new THREE.Mesh(poolGeo, poolVortexMat);
    groundPool.rotation.x = -Math.PI * 0.5;
    groundPool.position.y = 0.04;
    group.add(groundPool);

    const plumes: Array<{
      readonly mesh: THREE.Mesh;
      readonly ang: number;
      readonly rad: number;
      readonly climb: number;
      readonly delay: number;
    }> = [];
    for (let i = 0; i < 16; i += 1) {
      const isPurple = i % 2 === 1;
      const sphere = new THREE.Mesh(gasSphereGeo, isPurple ? purpleGasMat : emeraldGasMat);
      group.add(sphere);
      plumes.push({
        mesh: sphere,
        ang: (i / 16) * Math.PI * 2,
        rad: (0.45 + (i % 4) * 0.36) * scale,
        climb: (1.15 + (i % 3) * 0.55) * scale,
        delay: (i % 5) * 0.05,
      });
    }

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.52,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [{ uProgress, uTime }],
      geometries,
      materials,
      onUpdate: (p) => {
        const env = Math.sin(p * Math.PI);
        groundPool.scale.setScalar(0.65 + p * 0.85);
        emeraldGasMat.opacity = env * 0.62;
        purpleGasMat.opacity = env * 0.62;

        for (const pl of plumes) {
          const lp = Math.max(0, Math.min(1, (p - pl.delay) / (1 - pl.delay)));
          const ease = 1 - Math.pow(1 - lp, 2.0);
          const swirl = pl.ang + ease * 1.4;
          pl.mesh.position.set(
            Math.cos(swirl) * pl.rad * ease,
            0.25 * scale + pl.climb * ease,
            Math.sin(swirl) * pl.rad * ease,
          );
          pl.mesh.scale.setScalar(0.35 + ease * 1.25);
        }
      },
    });
  }

  // 46. gaslight_wiki: Floating glowing white-and-blue wiki-page cards swirling violently around the target with glitch sparks!
  private spawnGaslightWiki(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const group = new THREE.Group();
    group.position.copy(origin);
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const wikiCardMat = new THREE.MeshBasicMaterial({
      map: getWikiCardTexture(),
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const glitchCyanMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      wireframe: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const glitchMagentaMat = new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(wikiCardMat, glitchCyanMat, glitchMagentaMat);

    const cardGeo = new THREE.PlaneGeometry(0.66 * scale, 0.84 * scale);
    const glitchCubeGeo = new THREE.BoxGeometry(0.24 * scale, 0.24 * scale, 0.24 * scale);
    const glitchBarGeo = new THREE.BoxGeometry(0.75 * scale, 0.06 * scale, 0.06 * scale);
    geometries.push(cardGeo, glitchCubeGeo, glitchBarGeo);

    const faceCards: THREE.Object3D[] = [];
    const cards: Array<{
      readonly holder: THREE.Group;
      readonly baseAng: number;
      readonly heightOff: number;
      readonly rad: number;
    }> = [];

    for (let i = 0; i < 10; i += 1) {
      const holder = new THREE.Group();
      const mesh = new THREE.Mesh(cardGeo, wikiCardMat);
      holder.add(mesh);
      group.add(holder);
      faceCards.push(mesh);
      cards.push({
        holder,
        baseAng: (i / 10) * Math.PI * 2,
        heightOff: ((i % 5) - 2) * 0.34 * scale,
        rad: (0.88 + (i % 3) * 0.22) * scale,
      });
    }

    const glitchBlocks: THREE.Mesh[] = [];
    for (let g = 0; g < 10; g += 1) {
      const mesh = new THREE.Mesh(
        g % 2 === 0 ? glitchCubeGeo : glitchBarGeo,
        g % 2 === 0 ? glitchCyanMat : glitchMagentaMat,
      );
      group.add(mesh);
      glitchBlocks.push(mesh);
    }

    this.root.add(group);
    this.active.push({
      group,
      duration: 1.44,
      elapsed: 0,
      faceCameraMeshes: faceCards,
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt, elapsed) => {
        const popIn = Math.min(1, p / 0.16);
        const fadeOut = p < 0.76 ? 1 : 1 - (p - 0.76) / 0.24;

        wikiCardMat.opacity = popIn * fadeOut * 0.96;
        glitchCyanMat.opacity = popIn * fadeOut * 0.85;
        glitchMagentaMat.opacity = popIn * fadeOut * 0.85;

        const jitterGate = Math.sin(elapsed * 52.0) > 0.72 ? 0.16 * scale : 0;
        for (let i = 0; i < cards.length; i += 1) {
          const c = cards[i];
          if (c === undefined) continue;
          const swirl = c.baseAng + p * 11.5;
          const jitter = (i % 2 === 0 ? 1 : -1) * jitterGate;
          c.holder.position.set(
            Math.cos(swirl) * c.rad + jitter,
            c.heightOff + Math.sin(p * 9 + i) * 0.22 * scale,
            Math.sin(swirl) * c.rad,
          );
          c.holder.scale.setScalar(popIn);
        }

        for (let g = 0; g < glitchBlocks.length; g += 1) {
          const blk = glitchBlocks[g];
          if (blk === undefined) continue;
          const ga = (g / glitchBlocks.length) * Math.PI * 2 - p * 9.0;
          const gr = (0.55 + (g % 3) * 0.42) * scale;
          blk.position.set(
            Math.cos(ga) * gr,
            ((g % 4) - 1.5) * 0.45 * scale,
            Math.sin(ga) * gr,
          );
          blk.rotation.x += dt * 12.0;
          blk.rotation.y += dt * 9.0;
        }
      },
    });
  }

  // Poop Sling: parabolic stacked brown swirl projectile + splat droplets + wavy olive-brown stink wisps
  private spawnPoopSling(origin: THREE.Vector3, options?: VfxSpawnOptions): void {
    const scale = options?.scale ?? 1.0;
    const startWorld = options?.actorPos
      ? new THREE.Vector3(options.actorPos.x, origin.y + 0.25 * scale, options.actorPos.z)
      : new THREE.Vector3(origin.x - 2.6 * scale, origin.y + 1.1 * scale, origin.z + 1.4 * scale);

    const group = new THREE.Group();
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const brownMat = new THREE.MeshStandardMaterial({
      color: 0x6b3e1f,
      roughness: 0.55,
      metalness: 0.08,
      transparent: true,
      opacity: 1,
    });
    const darkBrownMat = new THREE.MeshStandardMaterial({
      color: 0x452512,
      roughness: 0.65,
      transparent: true,
      opacity: 1,
    });
    const stinkMat = new THREE.MeshBasicMaterial({
      color: 0x84a93c,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const splatRingMat = new THREE.MeshBasicMaterial({
      color: 0x5c3317,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    materials.push(brownMat, darkBrownMat, stinkMat, splatRingMat);

    // Classic stacked 3-tier swirl projectile
    const projectile = new THREE.Group();
    const tier1Geo = new THREE.TorusGeometry(0.24 * scale, 0.14 * scale, 8, 16);
    const tier2Geo = new THREE.TorusGeometry(0.16 * scale, 0.11 * scale, 8, 16);
    const tipGeo = new THREE.ConeGeometry(0.14 * scale, 0.28 * scale, 10);
    geometries.push(tier1Geo, tier2Geo, tipGeo);

    const t1 = new THREE.Mesh(tier1Geo, darkBrownMat);
    t1.rotation.x = Math.PI * 0.5;
    const t2 = new THREE.Mesh(tier2Geo, brownMat);
    t2.rotation.x = Math.PI * 0.5;
    t2.position.y = 0.16 * scale;
    const tip = new THREE.Mesh(tipGeo, brownMat);
    tip.position.y = 0.34 * scale;
    projectile.add(t1, t2, tip);
    group.add(projectile);

    // Impact splat droplets & ring
    const dropGeo = new THREE.SphereGeometry(0.11 * scale, 7, 7);
    const ringGeo = new THREE.RingGeometry(0.2 * scale, 0.92 * scale, 20);
    const wispGeo = new THREE.TorusGeometry(0.22 * scale, 0.032 * scale, 6, 12, Math.PI * 1.15);
    geometries.push(dropGeo, ringGeo, wispGeo);

    const splatRing = new THREE.Mesh(ringGeo, splatRingMat);
    splatRing.position.copy(origin);
    splatRing.rotation.x = -Math.PI * 0.5;
    splatRing.position.y = 0.08;
    group.add(splatRing);

    interface DropParticle {
      readonly mesh: THREE.Mesh;
      readonly vx: number;
      readonly vy: number;
      readonly vz: number;
    }
    const drops: DropParticle[] = [];
    for (let i = 0; i < 14; i += 1) {
      const mesh = new THREE.Mesh(dropGeo, i % 2 === 0 ? brownMat : darkBrownMat);
      mesh.position.copy(origin);
      mesh.visible = false;
      const ang = (i / 14) * Math.PI * 2;
      const spd = (1.6 + (i % 3) * 0.9) * scale;
      group.add(mesh);
      drops.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: (1.5 + (i % 4) * 0.55) * scale,
        vz: Math.sin(ang) * spd,
      });
    }

    const wisps: THREE.Mesh[] = [];
    for (let w = 0; w < 4; w += 1) {
      const wisp = new THREE.Mesh(wispGeo, stinkMat);
      wisp.visible = false;
      wisp.rotation.z = Math.PI * 0.5;
      group.add(wisp);
      wisps.push(wisp);
    }

    let impacted = false;
    this.root.add(group);
    this.active.push({
      group,
      duration: 1.45,
      elapsed: 0,
      faceCameraMeshes: [],
      shaderUniforms: [],
      geometries,
      materials,
      onUpdate: (p, dt) => {
        if (p < 0.42) {
          const fly = p / 0.42;
          projectile.position.lerpVectors(startWorld, origin, fly);
          projectile.position.y += Math.sin(fly * Math.PI) * 1.95 * scale;
          projectile.rotation.x += dt * 11;
          projectile.rotation.z += dt * 8;
        } else {
          if (!impacted) {
            impacted = true;
            projectile.visible = false;
            this.triggerScreenShake(0.24, 0.28);
            this.triggerHitStop(0.05);
            for (const d of drops) {
              d.mesh.visible = true;
            }
            for (const wi of wisps) {
              wi.visible = true;
            }
          }
          const post = (p - 0.42) / 0.58;
          const fade = Math.max(0, 1 - post);
          brownMat.opacity = fade;
          darkBrownMat.opacity = fade;
          splatRingMat.opacity = Math.sin(post * Math.PI) * 0.72;
          splatRing.scale.setScalar(0.5 + post * 1.85);
          stinkMat.opacity = Math.sin(post * Math.PI) * 0.85;

          for (const d of drops) {
            d.mesh.position.set(
              origin.x + d.vx * post * 0.9,
              Math.max(0.08, origin.y + d.vy * post - 2.6 * post * post * scale),
              origin.z + d.vz * post * 0.9,
            );
            d.mesh.scale.setScalar(Math.max(0.2, fade * 1.1));
          }

          for (let w = 0; w < wisps.length; w += 1) {
            const wi = wisps[w];
            if (wi === undefined) continue;
            const xOff = (w - 1.5) * 0.42 * scale;
            wi.position.set(
              origin.x + xOff + Math.sin(post * 12 + w) * 0.14 * scale,
              origin.y + 0.35 * scale + post * 1.65 * scale,
              origin.z,
            );
          }
        }
      },
    });
  }
}
