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

let cachedSoftMoteTexture: THREE.CanvasTexture | null = null;
let cachedFailStampTexture: THREE.CanvasTexture | null = null;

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
      duration: 0.56,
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
      duration: 0.62,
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
      duration: 0.36,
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
      duration: 0.44,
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
      duration: 0.58,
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
      duration: 0.5,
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
      duration: 0.4,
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
      duration: 0.58,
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
      duration: 0.7,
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
      duration: 0.74,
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
      duration: 0.84,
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
      duration: 0.82,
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
      duration: 0.76,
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
      duration: 0.6,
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
      duration: 0.74,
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

    // Blazing DQ-style rising purple-violet Psyche-Up flame columns (directly inspired by inspiration4.png!)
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
        uColorA: { value: new THREE.Color(0xf3e8ff) },
        uColorB: { value: new THREE.Color(0x9333ea) },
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
        uColorA: { value: new THREE.Color(0xc084fc) },
        uColorB: { value: new THREE.Color(0x581c87) },
      },
    });
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const violetRainMat = new THREE.MeshBasicMaterial({
      color: 0xc4b5fd,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const groundRingMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(purpleFlameMat, deepVioletMat, rainMat, violetRainMat, groundRingMat);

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

    this.root.add(group);
    this.active.push({
      group,
      duration: 0.86,
      elapsed: 0,
      faceCameraMeshes: [flameSheet],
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

        const maxH = 4.6 * scale;
        for (const st of streaks) {
          const cycle = (st.phase + p * st.speed) % 1.0;
          const y = (1 - cycle) * maxH + 0.25 * scale;
          const driftX = (cycle - 0.5) * Math.tan(slantAngle) * maxH * 0.45;
          st.mesh.position.set(st.baseX + driftX, y, st.baseZ);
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
      duration: 0.82,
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
      duration: 0.84,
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
}
