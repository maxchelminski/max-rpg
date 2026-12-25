import * as THREE from 'three';
import { type ActiveStatus, type MeshSpec, type StatusKind, assertNever } from '../types/game';
import { addContactShadow, getPbrMaterialTextures } from './materials';
import { type UnitRigAnim } from './models';

export type SpriteMeshSpec = Extract<MeshSpec, { readonly kind: 'sprite' }>;

export interface SpriteRig {
  readonly kind: 'sprite';
  readonly root: THREE.Group;
  readonly headHeight: number;
  readonly centerHeight: number;
  setHome(position: THREE.Vector3, facingY: number): void;
  setStatuses(statuses: readonly ActiveStatus[]): void;
  setAlive(alive: boolean): void;
  setPhase(phase: 1 | 2): void;
  triggerAction(anim: UnitRigAnim, targetPos?: THREE.Vector3): void;
  tick(dt: number, elapsed: number, camera: THREE.PerspectiveCamera): void;
  dispose(): void;
}

export interface StatusIndicatorsRig {
  readonly group: THREE.Group;
  setStatuses(statuses: readonly ActiveStatus[]): void;
  setVisible(visible: boolean): void;
  updateDimensions(centerY: number, headY: number): void;
  tick(dt: number, elapsed: number, localForwardAngleY: number): void;
  dispose(): void;
}

interface SpritePoseSet {
  readonly idle1: THREE.Texture;
  readonly idle2?: THREE.Texture;
  readonly attack?: THREE.Texture;
  readonly hurt?: THREE.Texture;
}

const portraitTextureCache = new Map<string, THREE.CanvasTexture>();
const spriteSetCache = new Map<string, 'checking' | 'missing' | SpritePoseSet>();
const spriteSetWaiters = new Map<string, Array<(set: SpritePoseSet) => void>>();

let cachedChargedRuneTex: THREE.CanvasTexture | null = null;
let cachedHexShieldTex: THREE.CanvasTexture | null = null;

const SOFT_AURA_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Soft-feathered radial/flame aura back-glow whose alpha falls smoothly to 0.0 well inside quad borders
const SOFT_AURA_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColorInner;
  uniform vec3 uColorOuter;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(vec2(p.x * 1.24, p.y * 1.12));

    // Radial falloff hits 0.0 at r = 0.74 (well before quad edges at |p| = 1.0)
    float radial = 1.0 - smoothstep(0.14, 0.74, r);
    radial = radial * radial;

    float angle = atan(p.y, p.x);
    float wispA = 0.5 + 0.5 * sin(p.x * 9.0 - uTime * 4.8 + sin(p.y * 6.5 - uTime * 3.6));
    float wispB = 0.5 + 0.5 * cos(angle * 5.0 - uTime * 3.1 + r * 7.0);
    float flame = mix(0.68, 1.18, wispA * 0.58 + wispB * 0.42);

    // Extra smooth border safety margin so quad edges never appear under any blending
    float borderSafe = 1.0 - smoothstep(0.64, 0.82, max(abs(p.x), abs(p.y)));
    float alpha = radial * flame * borderSafe * uOpacity;
    if (alpha < 0.004) discard;

    vec3 col = mix(uColorOuter, uColorInner, clamp(radial * 1.35, 0.0, 1.0));
    col += vec3(0.28, 0.24, 0.32) * pow(radial, 2.2);
    gl_FragColor = vec4(col, alpha);
  }
`;

// Subtle directional warm-sun / cool-sky silhouette rim glow grounding 2D standees inside the 3D HDR arena
const SPRITE_RIM_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    float centerA = texture2D(uMap, vUv).a;
    vec2 stepUv = vec2(0.019, 0.014);
    float neighborA = max(
      max(texture2D(uMap, clamp(vUv + vec2(stepUv.x, 0.0), 0.0, 1.0)).a,
          texture2D(uMap, clamp(vUv - vec2(stepUv.x, 0.0), 0.0, 1.0)).a),
      max(texture2D(uMap, clamp(vUv + vec2(0.0, stepUv.y), 0.0, 1.0)).a,
          texture2D(uMap, clamp(vUv - vec2(0.0, stepUv.y), 0.0, 1.0)).a)
    );

    // Rim hugs only the outer silhouette contour, never washing across faces inside the sprite
    float rimMask = smoothstep(0.08, 0.75, neighborA) * (1.0 - smoothstep(0.18, 0.92, centerA));
    float borderFade = (1.0 - smoothstep(0.86, 0.99, abs(vUv.x * 2.0 - 1.0))) *
                       (1.0 - smoothstep(0.88, 0.99, abs(vUv.y * 2.0 - 1.0)));
    float alpha = rimMask * borderFade * uOpacity;
    if (alpha < 0.008) discard;

    // Sunlit warm amber rim on upper-left (-X/+Y) vs cool sky-cerulean fill rim on lower-right
    float sunAlign = clamp((1.0 - vUv.x) * 0.65 + vUv.y * 0.45, 0.0, 1.0);
    vec3 coolRim = vec3(0.20, 0.31, 0.53);
    vec3 warmRim = vec3(0.56, 0.42, 0.20);
    vec3 rimCol = mix(coolRim, warmRim, smoothstep(0.25, 0.82, sunAlign));
    gl_FragColor = vec4(rimCol, alpha);
  }
`;

export function statusToColor(status: StatusKind): number {
  switch (status) {
    case 'charged':
      return 0xa855f7;
    case 'atk_up':
      return 0xf59e0b;
    case 'guard':
      return 0x22d3ee;
    case 'poison':
      return 0x4ade80;
    case 'stun':
      return 0xfacc15;
    case 'def_down':
      return 0xef4444;
    default:
      return assertNever(status);
  }
}

function statusToSecondaryColor(status: StatusKind): number {
  switch (status) {
    case 'charged':
      return 0xfacc15;
    case 'atk_up':
      return 0xfef08a;
    case 'guard':
      return 0x38bdf8;
    case 'poison':
      return 0xa855f7;
    case 'stun':
      return 0xfef08a;
    case 'def_down':
      return 0x991b1b;
    default:
      return assertNever(status);
  }
}

function getChargedRuneTexture(): THREE.CanvasTexture {
  if (cachedChargedRuneTex !== null) {
    return cachedChargedRuneTex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 256, 256);

    const glow = ctx.createRadialGradient(128, 128, 18, 128, 128, 120);
    glow.addColorStop(0, 'rgba(168, 85, 247, 0.12)');
    glow.addColorStop(0.65, 'rgba(192, 132, 252, 0.38)');
    glow.addColorStop(0.86, 'rgba(250, 204, 21, 0.32)');
    glow.addColorStop(1, 'rgba(168, 85, 247, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(128, 128, 102, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(216, 180, 254, 0.92)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(128, 128, 82, 0, Math.PI * 2);
    ctx.stroke();

    // Inscribed 8-point arcane octagram runes
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.82)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 8; i += 1) {
      const a0 = (i / 8) * Math.PI * 2;
      const a1 = ((i + 3) / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a0) * 82, 128 + Math.sin(a0) * 82);
      ctx.lineTo(128 + Math.cos(a1) * 82, 128 + Math.sin(a1) * 82);
      ctx.stroke();
    }

    // Rune tick marks between outer and inner rings
    ctx.strokeStyle = 'rgba(233, 213, 255, 0.85)';
    ctx.lineWidth = 2.5;
    for (let t = 0; t < 16; t += 1) {
      const a = (t / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a) * 86, 128 + Math.sin(a) * 86);
      ctx.lineTo(128 + Math.cos(a) * 99, 128 + Math.sin(a) * 99);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedChargedRuneTex = tex;
  return tex;
}

function getHexShieldTexture(): THREE.CanvasTexture {
  if (cachedHexShieldTex !== null) {
    return cachedHexShieldTex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 256, 256);

    const bg = ctx.createLinearGradient(0, 0, 0, 256);
    bg.addColorStop(0, 'rgba(34, 211, 238, 0.04)');
    bg.addColorStop(0.2, 'rgba(34, 211, 238, 0.24)');
    bg.addColorStop(0.5, 'rgba(103, 232, 249, 0.34)');
    bg.addColorStop(0.8, 'rgba(34, 211, 238, 0.24)');
    bg.addColorStop(1, 'rgba(34, 211, 238, 0.04)');
    ctx.fillStyle = bg;
    ctx.fillRect(8, 8, 240, 240);

    // Honeycomb hexagonal lattice
    const hexR = 20;
    const hexW = Math.sqrt(3) * hexR;
    const hexH = 1.5 * hexR;
    ctx.strokeStyle = 'rgba(165, 243, 252, 0.88)';
    ctx.lineWidth = 2.2;

    for (let row = -1; row < 11; row += 1) {
      for (let col = -1; col < 10; col += 1) {
        const cx = col * hexW + (row % 2 === 0 ? 0 : hexW * 0.5);
        const cy = row * hexH;
        ctx.beginPath();
        for (let k = 0; k < 6; k += 1) {
          const ang = (k / 6) * Math.PI * 2 + Math.PI / 6;
          const vx = cx + Math.cos(ang) * (hexR - 1.5);
          const vy = cy + Math.sin(ang) * (hexR - 1.5);
          if (k === 0) {
            ctx.moveTo(vx, vy);
          } else {
            ctx.lineTo(vx, vy);
          }
        }
        ctx.closePath();
        ctx.stroke();
      }
    }

    // Soft side fade so curved arc ends blend cleanly
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(128, 128, 36, 128, 128, 126);
    mask.addColorStop(0, 'rgba(255,255,255,1)');
    mask.addColorStop(0.76, 'rgba(255,255,255,0.92)');
    mask.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, 256, 256);
    ctx.globalCompositeOperation = 'source-over';
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedHexShieldTex = tex;
  return tex;
}

function createChevronGeometry(scale: number): THREE.ExtrudeGeometry {
  const s = scale;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.14 * s);
  shape.lineTo(0.13 * s, -0.02 * s);
  shape.lineTo(0.085 * s, -0.065 * s);
  shape.lineTo(0, 0.04 * s);
  shape.lineTo(-0.085 * s, -0.065 * s);
  shape.lineTo(-0.13 * s, -0.02 * s);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.032 * s,
    bevelEnabled: false,
  });
  geo.center();
  return geo;
}

function createStarGeometry(scale: number): THREE.ExtrudeGeometry {
  const outerR = 0.135 * scale;
  const innerR = 0.058 * scale;
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = (i / 10) * Math.PI * 2 + Math.PI * 0.5;
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r;
    if (i === 0) {
      shape.moveTo(x, y);
    } else {
      shape.lineTo(x, y);
    }
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.038 * scale,
    bevelEnabled: true,
    bevelThickness: 0.01 * scale,
    bevelSize: 0.008 * scale,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

export function createStatusIndicators(
  scale: number,
  initialCenterY: number,
  initialHeadY: number,
): StatusIndicatorsRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const group = new THREE.Group();
  let centerY = initialCenterY;
  let headY = initialHeadY;

  let hasCharged = false;
  let atkUpStacks = 0;
  let defDownStacks = 0;
  let hasGuard = false;
  let hasPoison = false;
  let hasStun = false;

  // 1. CHARGED: Rising violet-gold flame wisps + glowing rune floor ring
  const chargedGroup = new THREE.Group();
  chargedGroup.visible = false;
  group.add(chargedGroup);

  const chargedRuneMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: getChargedRuneTexture(),
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const chargedRuneDisc = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(1.18 * scale, 36)),
    chargedRuneMat,
  );
  chargedRuneDisc.rotation.x = -Math.PI * 0.5;
  chargedRuneDisc.position.y = 0.036;
  chargedGroup.add(chargedRuneDisc);

  const chargedGoldRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const chargedGoldRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.92 * scale, 0.022 * scale, 8, 36)),
    chargedGoldRingMat,
  );
  chargedGoldRing.rotation.x = Math.PI * 0.5;
  chargedGoldRing.position.y = 0.045;
  chargedGroup.add(chargedGoldRing);

  const wispConeGeo = trackGeo(new THREE.ConeGeometry(0.088 * scale, 0.42 * scale, 6));
  const chargedWisps: Array<{
    readonly mesh: THREE.Mesh;
    readonly mat: THREE.MeshBasicMaterial;
    readonly phase: number;
    readonly angleOffset: number;
  }> = [];
  for (let i = 0; i < 8; i += 1) {
    const isGold = i % 2 === 1;
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: isGold ? 0xfde047 : 0xc084fc,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const mesh = new THREE.Mesh(wispConeGeo, mat);
    chargedGroup.add(mesh);
    chargedWisps.push({
      mesh,
      mat,
      phase: i / 8,
      angleOffset: (i / 8) * Math.PI * 2,
    });
  }

  // 2. ATK_UP: Upward-rising amber chevron/diamond particles (scales gently with stacks ?? 1)
  const atkUpGroup = new THREE.Group();
  atkUpGroup.visible = false;
  group.add(atkUpGroup);

  const chevronGeo = trackGeo(createChevronGeometry(scale));
  const diamondGeo = trackGeo(new THREE.OctahedronGeometry(0.082 * scale, 0));
  const atkParticles: Array<{
    readonly mesh: THREE.Mesh;
    readonly mat: THREE.MeshBasicMaterial;
    readonly phase: number;
    readonly angle: number;
    readonly radius: number;
    readonly isDiamond: boolean;
  }> = [];
  for (let i = 0; i < 9; i += 1) {
    const isDiamond = i % 3 === 2;
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: isDiamond ? 0xfef08a : 0xf59e0b,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const mesh = new THREE.Mesh(isDiamond ? diamondGeo : chevronGeo, mat);
    atkUpGroup.add(mesh);
    atkParticles.push({
      mesh,
      mat,
      phase: i / 9,
      angle: (i / 9) * Math.PI * 2 + (i % 2) * 0.35,
      radius: (0.58 + (i % 3) * 0.12) * scale,
      isDiamond,
    });
  }

  // 3. DEF_DOWN: Downward-drifting crimson fractured ring segments
  const defDownGroup = new THREE.Group();
  defDownGroup.visible = false;
  group.add(defDownGroup);

  const fracturedArcGeo = trackGeo(
    new THREE.TorusGeometry(0.76 * scale, 0.034 * scale, 6, 12, Math.PI * 0.32),
  );
  const defShards: Array<{
    readonly holder: THREE.Group;
    readonly mat: THREE.MeshBasicMaterial;
    readonly wave: number;
    readonly baseAngle: number;
  }> = [];
  for (let w = 0; w < 2; w += 1) {
    for (let s = 0; s < 4; s += 1) {
      const mat = trackMat(
        new THREE.MeshBasicMaterial({
          color: (w + s) % 2 === 0 ? 0xef4444 : 0xf87171,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      const holder = new THREE.Group();
      const segMesh = new THREE.Mesh(fracturedArcGeo, mat);
      segMesh.rotation.x = Math.PI * 0.5 + (s % 2 === 0 ? 0.12 : -0.12);
      holder.add(segMesh);
      defDownGroup.add(holder);
      defShards.push({
        holder,
        mat,
        wave: w * 0.5 + s * 0.06,
        baseAngle: (s / 4) * Math.PI * 2 + w * 0.4,
      });
    }
  }

  // 4. GUARD: Curved translucent cyan hexagonal energy shield arc in front of the unit
  const guardGroup = new THREE.Group();
  guardGroup.visible = false;
  group.add(guardGroup);

  const guardShieldHolder = new THREE.Group();
  guardGroup.add(guardShieldHolder);

  const guardArcSpan = Math.PI * 0.68;
  const guardRadius = 0.88 * scale;
  const guardHeight = 1.44 * scale;
  const guardHexMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: getHexShieldTexture(),
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const guardWallMesh = new THREE.Mesh(
    trackGeo(
      new THREE.CylinderGeometry(
        guardRadius,
        guardRadius,
        guardHeight,
        24,
        1,
        true,
        -guardArcSpan * 0.5,
        guardArcSpan,
      ),
    ),
    guardHexMat,
  );
  guardShieldHolder.add(guardWallMesh);

  const guardRimMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  // TorusGeometry sweeps in XY starting at +X; rotateX(PI/2) puts it in XZ, then rotateZ centers it on +Z
  const guardRimGeo = trackGeo(
    new THREE.TorusGeometry(guardRadius, 0.024 * scale, 8, 24, guardArcSpan),
  );
  for (const vSide of [-1, 1]) {
    const rim = new THREE.Mesh(guardRimGeo, guardRimMat);
    rim.rotation.x = Math.PI * 0.5;
    rim.rotation.z = Math.PI * 0.5 - guardArcSpan * 0.5;
    rim.position.y = vSide * guardHeight * 0.5;
    guardShieldHolder.add(rim);
  }

  // 5. POISON: Rising bubbling emerald-purple toxic spheres
  const poisonGroup = new THREE.Group();
  poisonGroup.visible = false;
  group.add(poisonGroup);

  const poisonBubbleGeo = trackGeo(new THREE.SphereGeometry(0.105 * scale, 12, 10));
  const poisonBubbles: Array<{
    readonly mesh: THREE.Mesh;
    readonly mat: THREE.MeshStandardMaterial;
    readonly phase: number;
    readonly angle: number;
    readonly radius: number;
  }> = [];
  for (let i = 0; i < 9; i += 1) {
    const isPurple = i % 2 === 1;
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        color: isPurple ? 0xa855f7 : 0x4ade80,
        emissive: isPurple ? 0x7e22ce : 0x16a34a,
        emissiveIntensity: 1.35,
        roughness: 0.18,
        metalness: 0.1,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      }),
    );
    const mesh = new THREE.Mesh(poisonBubbleGeo, mat);
    poisonGroup.add(mesh);
    poisonBubbles.push({
      mesh,
      mat,
      phase: i / 9,
      angle: (i / 9) * Math.PI * 2,
      radius: (0.44 + (i % 3) * 0.15) * scale,
    });
  }

  // 6. STUN: 3 orbiting golden stars circling above the unit's head
  const stunGroup = new THREE.Group();
  stunGroup.visible = false;
  group.add(stunGroup);

  const stunHaloPivot = new THREE.Group();
  stunHaloPivot.rotation.x = 0.16;
  stunHaloPivot.rotation.z = 0.1;
  stunGroup.add(stunHaloPivot);

  const stunTrackMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const stunTrackRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.5 * scale, 0.014 * scale, 6, 32)),
    stunTrackMat,
  );
  stunTrackRing.rotation.x = Math.PI * 0.5;
  stunHaloPivot.add(stunTrackRing);

  const stunStarGeo = trackGeo(createStarGeometry(scale));
  const stunStarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.85,
      roughness: 0.2,
      metalness: 0.78,
    }),
  );
  const stunStars: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i += 1) {
    const star = new THREE.Mesh(stunStarGeo, stunStarMat);
    stunHaloPivot.add(star);
    stunStars.push(star);
  }

  return {
    group,

    setStatuses(statuses: readonly ActiveStatus[]): void {
      hasCharged = false;
      atkUpStacks = 0;
      defDownStacks = 0;
      hasGuard = false;
      hasPoison = false;
      hasStun = false;

      for (const st of statuses) {
        switch (st.kind) {
          case 'charged':
            hasCharged = true;
            break;
          case 'atk_up':
            atkUpStacks = Math.min(3, Math.max(1, st.stacks ?? 1));
            break;
          case 'def_down':
            defDownStacks = Math.min(3, Math.max(1, st.stacks ?? 1));
            break;
          case 'guard':
            hasGuard = true;
            break;
          case 'poison':
            hasPoison = true;
            break;
          case 'stun':
            hasStun = true;
            break;
          default:
            assertNever(st.kind);
        }
      }

      chargedGroup.visible = hasCharged;
      atkUpGroup.visible = atkUpStacks > 0;
      defDownGroup.visible = defDownStacks > 0;
      guardGroup.visible = hasGuard;
      poisonGroup.visible = hasPoison;
      stunGroup.visible = hasStun;
    },

    setVisible(visible: boolean): void {
      group.visible = visible;
    },

    updateDimensions(nextCenterY: number, nextHeadY: number): void {
      centerY = nextCenterY;
      headY = nextHeadY;
    },

    tick(dt: number, elapsed: number, localForwardAngleY: number): void {
      if (!group.visible) return;

      if (hasCharged) {
        chargedRuneDisc.rotation.z += dt * 0.85;
        chargedGoldRing.rotation.z -= dt * 1.35;
        const runePulse = 0.72 + Math.sin(elapsed * 4.8) * 0.2;
        chargedRuneMat.opacity = runePulse;
        chargedGoldRingMat.opacity = runePulse * 0.9;

        const maxRise = Math.max(1.2, headY * 0.94);
        for (const wisp of chargedWisps) {
          const cycle = ((elapsed * 0.82 + wisp.phase) % 1.0 + 1.0) % 1.0;
          const spiral = wisp.angleOffset + cycle * 2.4 + elapsed * 1.1;
          const rad = (0.64 - cycle * 0.16) * scale;
          wisp.mesh.position.set(
            Math.cos(spiral) * rad,
            0.14 + cycle * maxRise,
            Math.sin(spiral) * rad,
          );
          const env = Math.sin(cycle * Math.PI);
          wisp.mesh.scale.set(0.75 + env * 0.45, 0.7 + env * 0.75, 0.75 + env * 0.45);
          wisp.mesh.rotation.z = Math.sin(elapsed * 6.0 + wisp.phase * 9.0) * 0.18;
          wisp.mat.opacity = env * 0.9;
        }
      }

      if (atkUpStacks > 0) {
        const activeCount = Math.min(atkParticles.length, 3 + atkUpStacks * 2);
        const speed = 0.68 + (atkUpStacks - 1) * 0.18;
        const scaleMult = 0.92 + (atkUpStacks - 1) * 0.15;
        const alphaMult = 0.74 + (atkUpStacks - 1) * 0.12;
        const maxRise = Math.max(1.25, headY * 0.96);

        for (let i = 0; i < atkParticles.length; i += 1) {
          const p = atkParticles[i];
          if (p === undefined) continue;
          if (i >= activeCount) {
            p.mesh.visible = false;
            continue;
          }
          p.mesh.visible = true;
          const cycle = ((elapsed * speed + p.phase) % 1.0 + 1.0) % 1.0;
          const ang = p.angle + elapsed * 0.75;
          p.mesh.position.set(
            Math.cos(ang) * p.radius,
            0.2 + cycle * maxRise,
            Math.sin(ang) * p.radius,
          );
          p.mesh.rotation.y = elapsed * (p.isDiamond ? 3.2 : 2.1) + p.phase * 6.0;
          const env = Math.sin(cycle * Math.PI);
          p.mesh.scale.setScalar(scaleMult * (0.72 + env * 0.42));
          p.mat.opacity = env * alphaMult;
        }
      }

      if (defDownStacks > 0) {
        const topY = Math.max(1.2, headY * 0.82);
        const speed = 0.58 + (defDownStacks - 1) * 0.14;
        const alphaBoost = 0.76 + (defDownStacks - 1) * 0.11;
        for (const shard of defShards) {
          const cycle = ((elapsed * speed + shard.wave) % 1.0 + 1.0) % 1.0;
          const y = topY * (1 - cycle * 0.86) + 0.08;
          const expand = 0.92 + cycle * 0.28;
          shard.holder.position.y = y;
          shard.holder.rotation.y = shard.baseAngle + cycle * 0.9 + elapsed * 0.55;
          shard.holder.scale.setScalar(expand);
          shard.mat.opacity = Math.sin(cycle * Math.PI) * alphaBoost;
        }
      }

      if (hasGuard) {
        guardGroup.rotation.y = localForwardAngleY;
        const bob = Math.sin(elapsed * 3.1) * 0.045;
        guardShieldHolder.position.set(0, Math.max(0.85, centerY * 0.96) + bob, 0.08 * scale);
        const shimmer = 0.62 + Math.sin(elapsed * 4.6) * 0.16;
        guardHexMat.opacity = shimmer;
        guardRimMat.opacity = Math.min(1, shimmer + 0.22);
      }

      if (hasPoison) {
        const maxRise = Math.max(1.25, headY * 0.95);
        for (const bub of poisonBubbles) {
          const cycle = ((elapsed * 0.64 + bub.phase) % 1.0 + 1.0) % 1.0;
          const wobble = Math.sin(elapsed * 3.8 + bub.phase * 12.0) * 0.11 * scale;
          const ang = bub.angle + elapsed * 0.5;
          bub.mesh.position.set(
            Math.cos(ang) * (bub.radius + wobble),
            0.16 + cycle * maxRise,
            Math.sin(ang) * (bub.radius + wobble),
          );
          const env = Math.sin(cycle * Math.PI);
          bub.mesh.scale.setScalar(0.45 + env * 0.92);
          bub.mat.opacity = env * 0.88;
        }
      }

      if (hasStun) {
        stunGroup.position.y = headY + 0.16 * scale + Math.sin(elapsed * 3.4) * 0.04;
        const orbitRadius = 0.5 * scale;
        for (let i = 0; i < stunStars.length; i += 1) {
          const star = stunStars[i];
          if (star === undefined) continue;
          const ang = elapsed * 3.6 + (i / 3) * Math.PI * 2;
          star.position.set(
            Math.cos(ang) * orbitRadius,
            Math.sin(elapsed * 6.0 + i * 2.1) * 0.045 * scale,
            Math.sin(ang) * orbitRadius,
          );
          star.rotation.y = -ang + elapsed * 2.4;
          star.rotation.z = Math.sin(elapsed * 4.5 + i) * 0.22;
        }
      }
    },

    dispose(): void {
      for (const g of geometries) {
        g.dispose();
      }
      for (const m of materials) {
        m.dispose();
      }
      geometries.length = 0;
      materials.length = 0;
    },
  };
}

function drawRoundedCardPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function getOrLoadPortraitCardTexture(portraitUrl: string): THREE.CanvasTexture {
  const cached = portraitTextureCache.get(portraitUrl);
  if (cached !== undefined) {
    return cached;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Crisp initial placeholder before image finishes decoding
  if (ctx !== null) {
    drawRoundedCardPath(ctx, 8, 8, 368, 496, 26);
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#2b2348');
    grad.addColorStop(1, '#12101f');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.fillStyle = 'rgba(255,215,130,0.22)';
    ctx.beginPath();
    ctx.arc(192, 188, 68, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(192, 390, 125, Math.PI, 0);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  portraitTextureCache.set(portraitUrl, tex);

  if (portraitUrl.length > 0) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (ctx === null) return;
      const cw = canvas.width;
      const ch = canvas.height;
      ctx.clearRect(0, 0, cw, ch);

      ctx.save();
      drawRoundedCardPath(ctx, 6, 6, cw - 12, ch - 12, 24);
      ctx.clip();

      // Cover-crop biased slightly upward so faces/heads stay hero-framed
      const iw = Math.max(1, img.naturalWidth);
      const ih = Math.max(1, img.naturalHeight);
      const targetAspect = cw / ch;
      const srcAspect = iw / ih;
      let sx = 0;
      let sy = 0;
      let sw = iw;
      let sh = ih;
      if (srcAspect > targetAspect) {
        sw = ih * targetAspect;
        sx = (iw - sw) * 0.5;
      } else {
        sh = iw / targetAspect;
        sy = (ih - sh) * 0.22;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);

      // Subtle heroic bottom vignette & warm rim highlight
      const vig = ctx.createLinearGradient(0, ch * 0.65, 0, ch);
      vig.addColorStop(0, 'rgba(10,8,20,0)');
      vig.addColorStop(1, 'rgba(10,8,20,0.48)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, cw, ch);

      ctx.strokeStyle = 'rgba(255,236,179,0.55)';
      ctx.lineWidth = 6;
      drawRoundedCardPath(ctx, 9, 9, cw - 18, ch - 18, 22);
      ctx.stroke();
      ctx.restore();

      tex.needsUpdate = true;
    };
    img.src = portraitUrl;
  }

  return tex;
}

function getTextureDimensions(
  tex: THREE.Texture,
): { readonly w: number; readonly h: number } | null {
  const img: unknown = tex.image;
  if (img instanceof HTMLImageElement) {
    const w = img.naturalWidth > 0 ? img.naturalWidth : img.width;
    const h = img.naturalHeight > 0 ? img.naturalHeight : img.height;
    return w > 0 && h > 0 ? { w, h } : null;
  }
  if (img instanceof HTMLCanvasElement || img instanceof ImageBitmap) {
    return img.width > 0 && img.height > 0 ? { w: img.width, h: img.height } : null;
  }
  return null;
}

async function loadOptionalImageTexture(url: string): Promise<THREE.Texture | null> {
  try {
    const res = await fetch(url);
    const ct = res.headers.get('content-type') ?? '';
    if (!res.ok || !ct.startsWith('image/')) {
      return null;
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    return await new Promise<THREE.Texture | null>((resolve) => {
      const loader = new THREE.TextureLoader();
      loader.load(
        objectUrl,
        (loadedTex) => {
          URL.revokeObjectURL(objectUrl);
          loadedTex.colorSpace = THREE.SRGBColorSpace;
          resolve(loadedTex);
        },
        undefined,
        () => {
          URL.revokeObjectURL(objectUrl);
          resolve(null);
        },
      );
    });
  } catch {
    return null;
  }
}

async function probeOptionalFullSprite(spriteId: string): Promise<void> {
  const base = `/sprites/${spriteId}`;
  const idle1 =
    (await loadOptionalImageTexture(`${base}/idle1.png`)) ??
    (await loadOptionalImageTexture(`${base}/idle.png`));

  if (idle1 === null) {
    spriteSetCache.set(spriteId, 'missing');
    spriteSetWaiters.delete(spriteId);
    return;
  }

  const [idle2, attack, hurt] = await Promise.all([
    loadOptionalImageTexture(`${base}/idle2.png`),
    loadOptionalImageTexture(`${base}/attack.png`),
    loadOptionalImageTexture(`${base}/hurt.png`),
  ]);

  const set: SpritePoseSet = {
    idle1,
    ...(idle2 !== null ? { idle2 } : {}),
    ...(attack !== null ? { attack } : {}),
    ...(hurt !== null ? { hurt } : {}),
  };

  spriteSetCache.set(spriteId, set);
  const waiters = spriteSetWaiters.get(spriteId);
  spriteSetWaiters.delete(spriteId);
  if (waiters !== undefined) {
    for (const w of waiters) {
      w(set);
    }
  }
}

function checkOptionalFullSprite(spriteId: string, onFound: (set: SpritePoseSet) => void): void {
  const state = spriteSetCache.get(spriteId);
  if (state !== undefined) {
    if (state === 'checking') {
      const list = spriteSetWaiters.get(spriteId);
      if (list !== undefined) {
        list.push(onFound);
      }
    } else if (state !== 'missing') {
      onFound(state);
    }
    return;
  }
  spriteSetCache.set(spriteId, 'checking');
  spriteSetWaiters.set(spriteId, [onFound]);
  void probeOptionalFullSprite(spriteId);
}

export function createSpriteRig(
  spec: SpriteMeshSpec,
  team: 'party' | 'enemy',
  isBoss: boolean,
): SpriteRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const scale = isBoss ? 1.24 : 1.0;
  const cardW = 1.48 * scale;
  const cardH = 1.98 * scale;
  const pedestalLift = 0.16 * scale;

  const root = new THREE.Group();
  const billboard = new THREE.Group();
  const cardRig = new THREE.Group();
  cardRig.position.y = pedestalLift + cardH * 0.5;
  billboard.add(cardRig);
  root.add(billboard);

  // Portrait plane (toneMapped + restrained base tint so real human faces look naturally lit and NEVER bloom!)
  const PORTRAIT_BASE_TINT = 0xf5f2ee;
  const portraitTex = getOrLoadPortraitCardTexture(spec.fallbackPortrait);
  const portraitMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: portraitTex,
      color: PORTRAIT_BASE_TINT,
      transparent: true,
      alphaTest: 0.08,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.2,
      toneMapped: true,
      side: THREE.DoubleSide,
    }),
  );
  const portraitPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(cardW, cardH)), portraitMat);
  portraitPlane.castShadow = true;
  cardRig.add(portraitPlane);

  // Subtle warm/cool environmental rim contour matching the arena sun/sky direction
  const uRimMap: THREE.IUniform<THREE.Texture> = { value: portraitTex };
  const uRimOpacity: THREE.IUniform<number> = { value: 0.16 };
  const rimMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: SOFT_AURA_VERT,
      fragmentShader: SPRITE_RIM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uMap: uRimMap,
        uOpacity: uRimOpacity,
      },
    }),
  );
  const rimPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(cardW * 1.045, cardH * 1.035)),
    rimMat,
  );
  rimPlane.position.set(-0.022 * scale, 0.014 * scale, -0.018);
  cardRig.add(rimPlane);

  // Stylized 3D golden / crimson fantasy hero frame (hidden automatically if full cutout sprite drops in!)
  const frameGroup = new THREE.Group();
  const primaryTrimColor = team === 'party' ? 0xf5c451 : 0xe11d48;
  const backingColor = team === 'party' ? 0x1e1b2e : 0x281019;
  const metalPbr = getPbrMaterialTextures('brushed_metal');

  const frameTrimMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: primaryTrimColor,
      emissive: team === 'party' ? 0x5c3d08 : 0x59081b,
      emissiveIntensity: 0.45,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.22,
      metalness: 0.9,
      clearcoat: 0.72,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.7,
    }),
  );
  const backingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: backingColor,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.52,
      metalness: 0.48,
      envMapIntensity: 1.15,
    }),
  );

  const backingPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(cardW + 0.1, cardH + 0.1, 0.07)),
    backingMat,
  );
  backingPlate.position.z = -0.045;
  backingPlate.castShadow = true;
  frameGroup.add(backingPlate);

  const barThickness = 0.075 * scale;
  const barDepth = 0.1 * scale;
  const topBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(cardW + barThickness * 2, barThickness, barDepth)),
    frameTrimMat,
  );
  topBar.position.y = cardH * 0.5 + barThickness * 0.35;
  frameGroup.add(topBar);

  const bottomBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(cardW + barThickness * 2, barThickness, barDepth)),
    frameTrimMat,
  );
  bottomBar.position.y = -cardH * 0.5 - barThickness * 0.35;
  frameGroup.add(bottomBar);

  for (const side of [-1, 1]) {
    const sideBar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(barThickness, cardH + barThickness, barDepth)),
      frameTrimMat,
    );
    sideBar.position.x = side * (cardW * 0.5 + barThickness * 0.35);
    frameGroup.add(sideBar);

    for (const vSide of [-1, 1]) {
      const cornerGem = new THREE.Mesh(
        trackGeo(new THREE.OctahedronGeometry(0.085 * scale, 0)),
        frameTrimMat,
      );
      cornerGem.position.set(
        side * (cardW * 0.5 + barThickness * 0.35),
        vSide * (cardH * 0.5 + barThickness * 0.35),
        0.04,
      );
      frameGroup.add(cornerGem);
    }
  }

  // Hero crown diamond at top of card
  const crest = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.13 * scale, 0)), frameTrimMat);
  crest.position.set(0, cardH * 0.5 + barThickness * 1.15, 0.02);
  crest.scale.set(1.25, 1.35, 0.55);
  frameGroup.add(crest);
  cardRig.add(frameGroup);

  // Dual-layer grounded contact shadows (tight dark shoe umbra + wide soft ambient occlusion penumbra)
  const umbraDisc = addContactShadow(
    root,
    0,
    0.02,
    0.66 * scale,
    0.82,
    trackMat,
    0.017,
    0.48 * scale,
  );
  const penumbraDisc = addContactShadow(
    root,
    0.05 * scale,
    -0.03 * scale,
    1.34 * scale,
    0.48,
    trackMat,
    0.012,
    1.04 * scale,
  );
  const umbraMat =
    umbraDisc.material instanceof THREE.MeshBasicMaterial
      ? umbraDisc.material
      : trackMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.82 }));
  const penumbraMat =
    penumbraDisc.material instanceof THREE.MeshBasicMaterial
      ? penumbraDisc.material
      : trackMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.48 }));

  const pedestalMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: team === 'party' ? 0xfbbf24 : 0xf43f5e,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const pedestalRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.74 * scale, 0.86 * scale, 32)),
    pedestalMat,
  );
  pedestalRing.rotation.x = -Math.PI * 0.5;
  pedestalRing.position.y = 0.024;
  root.add(pedestalRing);

  const statusMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const statusRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.92 * scale, 1.08 * scale, 36)),
    statusMat,
  );
  statusRing.rotation.x = -Math.PI * 0.5;
  statusRing.position.y = 0.032;
  root.add(statusRing);

  // Soft-feathered radial/flame GLSL aura shader (zero visible quad/square borders ever!)
  const uAuraTime: THREE.IUniform<number> = { value: 0 };
  const uAuraOpacity: THREE.IUniform<number> = { value: 0 };
  const uAuraInner: THREE.IUniform<THREE.Color> = { value: new THREE.Color(0xfacc15) };
  const uAuraOuter: THREE.IUniform<THREE.Color> = { value: new THREE.Color(0xa855f7) };

  const softAuraMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: SOFT_AURA_VERT,
      fragmentShader: SOFT_AURA_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: uAuraTime,
        uOpacity: uAuraOpacity,
        uColorInner: uAuraInner,
        uColorOuter: uAuraOuter,
      },
    }),
  );
  const softAuraHalo = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(cardW * 2.25, cardH * 1.95)),
    softAuraMat,
  );
  softAuraHalo.position.z = -0.12;
  cardRig.add(softAuraHalo);

  const homePos = new THREE.Vector3();
  let homeFacing = 0;
  let alive = true;
  let phase: 1 | 2 = 1;
  let activeAnim: UnitRigAnim = 'idle';
  let animTimer = 0;
  let animDuration = 0.42;
  const lungeTarget = new THREE.Vector3();
  let hasStatus = false;
  let primaryStatusInner = 0xfacc15;
  let primaryStatusOuter = 0xa855f7;
  const bobPhase = Math.random() * Math.PI * 2;
  let baseLiftY = pedestalLift + cardH * 0.5;
  let headHeightVal = pedestalLift + cardH + 0.22;

  // Distinct animated 3D status indicators rig
  const statusIndicators = createStatusIndicators(scale, baseLiftY, headHeightVal);
  root.add(statusIndicators.group);

  let disposed = false;
  let poseSet: SpritePoseSet | null = null;
  let currentTex: THREE.Texture = portraitTex;

  const setDisplayedTex = (nextTex: THREE.Texture): void => {
    if (currentTex !== nextTex) {
      currentTex = nextTex;
      portraitMat.map = nextTex;
      portraitMat.needsUpdate = true;
      uRimMap.value = nextTex;

      if (nextTex !== portraitTex) {
        const dims = getTextureDimensions(nextTex);
        const w = dims !== null ? dims.w : cardW;
        const h = dims !== null ? dims.h : cardH;
        const isMounted = spec.spriteId === 'ayako';
        const spriteH = (isMounted ? 2.76 : 2.42) * scale;
        const maxAspect = isMounted ? 1.85 : 1.45;
        const spriteW = Math.min(spriteH * maxAspect, Math.max(spriteH * 0.35, spriteH * (w / h)));
        const sx = (spriteW / cardW) * (team === 'enemy' ? -1 : 1);
        const sy = spriteH / cardH;
        portraitPlane.scale.set(sx, sy, 1);
        rimPlane.scale.set(sx, sy, 1);
        baseLiftY = 0.04 + spriteH * 0.5;
        headHeightVal = 0.04 + spriteH + 0.16;
        statusIndicators.updateDimensions(baseLiftY, headHeightVal);
        frameGroup.visible = false;
      }
    }
  };

  // Silently check for Phase 2 animated cutout sprites (/sprites/<spriteId>/{idle1,idle2,attack,hurt}.png)
  checkOptionalFullSprite(spec.spriteId, (foundSet) => {
    if (disposed) return;
    poseSet = foundSet;
    frameGroup.visible = false;
    setDisplayedTex(foundSet.idle1);
    cardRig.position.y = baseLiftY;
  });

  return {
    kind: 'sprite',
    root,
    get headHeight(): number {
      return headHeightVal;
    },
    get centerHeight(): number {
      return baseLiftY;
    },

    setHome(position: THREE.Vector3, facingY: number): void {
      homePos.copy(position);
      homeFacing = facingY;
      if (activeAnim === 'idle') {
        root.position.copy(position);
      }
    },

    setStatuses(statuses: readonly ActiveStatus[]): void {
      statusIndicators.setStatuses(statuses);
      const first = statuses[0];
      if (first !== undefined) {
        hasStatus = true;
        primaryStatusOuter = statusToColor(first.kind);
        primaryStatusInner = statusToSecondaryColor(first.kind);
        statusMat.color.setHex(primaryStatusOuter);
        uAuraOuter.value.setHex(primaryStatusOuter);
        uAuraInner.value.setHex(primaryStatusInner);
      } else {
        hasStatus = false;
        statusMat.opacity = 0;
        if (phase === 1) {
          uAuraOpacity.value = 0;
        }
      }
    },

    setAlive(nextAlive: boolean): void {
      alive = nextAlive;
      statusIndicators.setVisible(nextAlive);
      if (!alive && activeAnim !== 'ko') {
        activeAnim = 'ko';
        animTimer = 0.45;
        animDuration = 0.45;
      } else if (alive && activeAnim === 'ko') {
        activeAnim = 'idle';
        cardRig.rotation.set(0, 0, 0);
        cardRig.scale.set(1, 1, 1);
        portraitMat.opacity = 1;
        portraitMat.color.setHex(PORTRAIT_BASE_TINT);
        uRimOpacity.value = 0.52;
      }
    },

    setPhase(nextPhase: 1 | 2): void {
      phase = nextPhase;
    },

    triggerAction(anim: UnitRigAnim, targetPos?: THREE.Vector3): void {
      activeAnim = anim;
      animTimer = 0;
      if (targetPos !== undefined) {
        lungeTarget.copy(targetPos);
      } else {
        lungeTarget.copy(homePos);
      }
      switch (anim) {
        case 'idle':
          animDuration = 0.01;
          break;
        case 'attack':
          animDuration = 0.42;
          break;
        case 'cast':
          animDuration = 0.4;
          break;
        case 'hurt':
          animDuration = 0.34;
          break;
        case 'ko':
          animDuration = 0.48;
          alive = false;
          statusIndicators.setVisible(false);
          break;
        case 'phase_shift':
          animDuration = 0.54;
          break;
        default:
          assertNever(anim);
      }
    },

    tick(dt: number, elapsed: number, camera: THREE.PerspectiveCamera): void {
      // Cylindrical camera-facing billboard so portrait stays grounded & upright in 3D
      const dx = camera.position.x - root.position.x;
      const dz = camera.position.z - root.position.z;
      billboard.rotation.y = Math.atan2(dx, dz);

      const t = elapsed + bobPhase;
      uAuraTime.value = t;
      const breathe = Math.sin(t * 2.5);
      let hitFlash = 0;

      if (alive && activeAnim === 'idle') {
        root.position.lerp(homePos, Math.min(1, dt * 10));
        const lift = Math.abs(breathe) * 0.055;
        cardRig.position.y = baseLiftY + lift;
        cardRig.scale.set(1 - breathe * 0.014, 1 + breathe * 0.018, 1);
        cardRig.rotation.set(0, 0, Math.sin(t * 1.4) * 0.02);
        portraitMat.opacity = 1;
        portraitMat.color.setHex(PORTRAIT_BASE_TINT);
        uRimOpacity.value = 0.52;
        const shadowTighten = 1 - lift * 0.9;
        umbraMat.opacity = 0.82 * shadowTighten;
        penumbraMat.opacity = 0.48 * shadowTighten;
        pedestalMat.opacity = 0.48;
      }

      if (alive) {
        statusIndicators.setVisible(true);
        statusIndicators.tick(dt, t, homeFacing);
      } else {
        statusIndicators.setVisible(false);
      }

      if (hasStatus && alive) {
        const pulse = 0.44 + Math.sin(t * 4.8) * 0.16;
        statusMat.opacity = pulse;
        uAuraOuter.value.setHex(primaryStatusOuter);
        uAuraInner.value.setHex(primaryStatusInner);
        uAuraOpacity.value = 0.36 + Math.sin(t * 4.2) * 0.11;
        statusRing.rotation.z += dt * 1.6;
      } else if (phase === 2 && alive) {
        statusMat.opacity = 0;
        uAuraOuter.value.setHex(0xe11d48);
        uAuraInner.value.setHex(0xfde047);
        uAuraOpacity.value = 0.34 + Math.sin(t * 4.5) * 0.12;
      } else {
        statusMat.opacity = 0;
        uAuraOpacity.value = 0;
      }

      if (activeAnim !== 'idle') {
        animTimer += dt;
        const p = Math.min(1, animTimer / animDuration);

        switch (activeAnim) {
          case 'attack': {
            const arc = Math.sin(p * Math.PI);
            root.position.lerpVectors(homePos, lungeTarget, arc * 0.46);
            cardRig.position.y = baseLiftY + arc * 0.18;
            cardRig.rotation.x = arc * 0.18;
            cardRig.scale.setScalar(1 + arc * 0.08);
            if (p >= 1) {
              activeAnim = 'idle';
              root.position.copy(homePos);
              cardRig.rotation.set(0, 0, 0);
              cardRig.scale.set(1, 1, 1);
            }
            break;
          }
          case 'cast': {
            const lift = Math.sin(p * Math.PI);
            cardRig.position.y = baseLiftY + lift * 0.28;
            cardRig.scale.setScalar(1 + lift * 0.11);
            if (p >= 1) {
              activeAnim = 'idle';
              cardRig.scale.set(1, 1, 1);
            }
            break;
          }
          case 'hurt': {
            const recoil = Math.sin(p * Math.PI);
            const jitter = Math.sin(p * Math.PI * 9) * (1 - p) * 0.18;
            const backX = -Math.sin(homeFacing) * recoil * 0.36;
            const backZ = -Math.cos(homeFacing) * recoil * 0.36;
            root.position.set(homePos.x + backX + jitter, homePos.y, homePos.z + backZ);
            cardRig.rotation.z = jitter * 0.8;
            cardRig.rotation.x = -recoil * 0.22;
            hitFlash = 1 - p;
            if (p >= 1) {
              activeAnim = alive ? 'idle' : 'ko';
              root.position.copy(homePos);
              cardRig.rotation.set(0, 0, 0);
            }
            break;
          }
          case 'ko': {
            const fall = Math.min(1, p);
            cardRig.rotation.z = fall * 0.72;
            cardRig.rotation.x = -fall * 0.35;
            cardRig.position.y = baseLiftY * (1 - fall * 0.55);
            portraitMat.opacity = Math.max(0.28, 1 - fall * 0.65);
            portraitMat.color.setRGB(0.93 - fall * 0.52, 0.91 - fall * 0.56, 0.88 - fall * 0.52);
            umbraMat.opacity = 0.82 * (1 - fall * 0.72);
            penumbraMat.opacity = 0.48 * (1 - fall * 0.72);
            uRimOpacity.value = 0.52 * (1 - fall);
            pedestalMat.opacity = 0.12;
            statusMat.opacity = 0;
            uAuraOpacity.value = 0;
            break;
          }
          case 'phase_shift': {
            const surge = Math.sin(p * Math.PI);
            cardRig.position.y = baseLiftY + surge * 0.36;
            cardRig.scale.setScalar(1 + surge * 0.2);
            hitFlash = surge * 0.65;
            if (p >= 1) {
              activeAnim = 'idle';
              cardRig.scale.set(1, 1, 1);
            }
            break;
          }
          default:
            assertNever(activeAnim);
        }
      }

      if (poseSet !== null) {
        if (!alive || activeAnim === 'hurt' || activeAnim === 'ko') {
          setDisplayedTex(poseSet.hurt ?? poseSet.idle1);
        } else if (activeAnim === 'attack' || activeAnim === 'cast' || activeAnim === 'phase_shift') {
          setDisplayedTex(poseSet.attack ?? poseSet.idle1);
        } else if (poseSet.idle2 !== undefined) {
          // True 2-frame JRPG idle animation ping-ponging every ~420ms
          const useFrame2 = Math.floor(t / 0.42) % 2 === 1;
          setDisplayedTex(useFrame2 ? poseSet.idle2 : poseSet.idle1);
        } else {
          setDisplayedTex(poseSet.idle1);
        }
      }

      if (hitFlash > 0.01) {
        portraitMat.emissive.setRGB(hitFlash * 0.95, hitFlash * 0.12, hitFlash * 0.12);
        portraitMat.emissiveIntensity = 1.6;
      } else {
        portraitMat.emissive.setRGB(0, 0, 0);
      }
    },

    dispose(): void {
      disposed = true;
      statusIndicators.dispose();
      for (const g of geometries) {
        g.dispose();
      }
      for (const m of materials) {
        m.dispose();
      }
      geometries.length = 0;
      materials.length = 0;
    },
  };
}
