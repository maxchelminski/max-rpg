import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  type ActiveStatus,
  type EnemyId,
  type MeshSpec,
  assertNever,
} from '../types/game';
import { addContactShadow, enhanceMaterialSssFresnel, getPbrMaterialTextures } from './materials';
import { createStatusIndicators, statusToColor } from './sprites';

export type UnitRigAnim = 'idle' | 'attack' | 'cast' | 'hurt' | 'ko' | 'phase_shift';

export type ModelMeshSpec = Extract<MeshSpec, { readonly kind: 'model' }>;

export interface ModelRig {
  readonly kind: 'model';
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

type IdleStyle =
  | 'heavy'
  | 'float_rings'
  | 'slime'
  | 'hover_spin'
  | 'imp'
  | 'animatronic'
  | 'owl_perch'
  | 'boxer';

interface ArticulatedParts {
  readonly body: THREE.Group;
  readonly head: THREE.Group;
  readonly leftArm: THREE.Group;
  readonly rightArm: THREE.Group;
  readonly rings: readonly THREE.Object3D[];
  readonly satellites: readonly THREE.Object3D[];
  readonly coreMaterials: readonly THREE.MeshStandardMaterial[];
  readonly bodyMaterials: readonly THREE.MeshStandardMaterial[];
  readonly headHeight: number;
  readonly centerHeight: number;
  readonly idleStyle: IdleStyle;
}

interface GlbEntry {
  status: 'loading' | 'ready' | 'missing';
  template: THREE.Group | null;
  waiters: Array<(template: THREE.Group) => void>;
}

const gltfLoader = new GLTFLoader();
const glbCache = new Map<string, GlbEntry>();
let cachedBrickTexture: THREE.CanvasTexture | null = null;
let cachedIronTexture: THREE.CanvasTexture | null = null;
let cachedReceiptTexture: THREE.CanvasTexture | null = null;
let cachedFeedTexture: THREE.CanvasTexture | null = null;
let cachedOwlPlumageTexture: THREE.CanvasTexture | null = null;
let cachedCatFurTexture: THREE.CanvasTexture | null = null;
let cachedN95Texture: THREE.CanvasTexture | null = null;
let cachedSpeedrunPlaqueTexture: THREE.CanvasTexture | null = null;
let cachedJobstTieTexture: THREE.CanvasTexture | null = null;

function getBrickTexture(): THREE.CanvasTexture {
  if (cachedBrickTexture !== null) {
    return cachedBrickTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#3b1d14';
    ctx.fillRect(0, 0, 256, 256);
    const rows = 8;
    const cols = 4;
    const rowH = 256 / rows;
    const colW = 256 / cols;
    for (let r = 0; r < rows; r += 1) {
      const offset = r % 2 === 0 ? 0 : colW * 0.5;
      for (let c = -1; c <= cols; c += 1) {
        const x = c * colW + offset;
        const y = r * rowH;
        const shade = ((r * 17 + c * 31) & 15) - 7;
        const red = Math.min(230, Math.max(150, 196 + shade * 3));
        const green = Math.min(130, Math.max(68, 92 + shade * 2));
        const blue = Math.min(95, Math.max(45, 64 + shade));
        ctx.fillStyle = `rgb(${String(red)},${String(green)},${String(blue)})`;
        ctx.fillRect(x + 3, y + 3, colW - 6, rowH - 6);
        ctx.fillStyle = 'rgba(255,210,175,0.22)';
        ctx.fillRect(x + 3, y + 3, colW - 6, 3);
        ctx.fillStyle = 'rgba(35,12,6,0.28)';
        ctx.fillRect(x + 3, y + rowH - 6, colW - 6, 3);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedBrickTexture = tex;
  return tex;
}

function getIronTexture(): THREE.CanvasTexture {
  if (cachedIronTexture !== null) {
    return cachedIronTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#c4cdd9';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#5a6370';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 120, 120);
    // Industrial brushed scratches
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 18; i += 1) {
      const y = (i * 19) % 128;
      ctx.beginPath();
      ctx.moveTo(8, y);
      ctx.lineTo(120, (y + 7) % 128);
      ctx.stroke();
    }
    ctx.fillStyle = '#eef2f7';
    const rivets = [14, 64, 114];
    for (const rx of rivets) {
      for (const ry of rivets) {
        if (rx === 64 && ry === 64) continue;
        ctx.beginPath();
        ctx.arc(rx, ry, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedIronTexture = tex;
  return tex;
}

function getReceiptTexture(): THREE.CanvasTexture {
  if (cachedReceiptTexture !== null) {
    return cachedReceiptTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#f5f3eb';
    ctx.fillRect(0, 0, 128, 256);
    ctx.fillStyle = '#d91e2a';
    ctx.fillRect(10, 10, 108, 22);
    ctx.fillStyle = '#1f2328';
    for (let y = 42; y < 175; y += 10) {
      const w = 45 + ((y * 19) % 52);
      ctx.fillRect(12, y, w, 4);
      ctx.fillRect(96, y, 20, 4);
    }
    for (let x = 14; x < 114; x += 4) {
      const barW = (x * 7) % 3 === 0 ? 3 : 1;
      ctx.fillRect(x, 190, barW, 48);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedReceiptTexture = tex;
  return tex;
}

function getFeedTexture(): THREE.CanvasTexture {
  if (cachedFeedTexture !== null) {
    return cachedFeedTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#0d091a';
    ctx.fillRect(0, 0, 128, 256);
    const colors = ['#a855f7', '#ec4899', '#22d3ee', '#6366f1'];
    for (let i = 0; i < 6; i += 1) {
      const c = colors[i % colors.length] ?? '#a855f7';
      ctx.fillStyle = c;
      ctx.fillRect(12, 14 + i * 40, 104, 26);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(18, 20 + i * 40, 62, 5);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(18, 29 + i * 40, 84, 4);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedFeedTexture = tex;
  return tex;
}

function getOwlPlumageTexture(): THREE.CanvasTexture {
  if (cachedOwlPlumageTexture !== null) {
    return cachedOwlPlumageTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#f5ead6');
    grad.addColorStop(0.55, '#ebd8b7');
    grad.addColorStop(1, '#d8be94');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Barn owl scalloped cream/brown feather chevrons & speckles
    for (let row = 0; row < 14; row += 1) {
      const y = row * 19 + 8;
      for (let col = 0; col < 10; col += 1) {
        const x = col * 26 + (row % 2 === 0 ? 6 : 19);
        ctx.strokeStyle = 'rgba(115, 72, 38, 0.36)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(x, y, 10, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();

        ctx.fillStyle = 'rgba(78, 46, 22, 0.55)';
        ctx.beginPath();
        ctx.arc(x, y + 6, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedOwlPlumageTexture = tex;
  return tex;
}

function getCatFurTexture(): THREE.CanvasTexture {
  if (cachedCatFurTexture !== null) {
    return cachedCatFurTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#c8a882';
    ctx.fillRect(0, 0, 256, 256);
    // Soft cream muzzle/cheek gradient + subtle tabby forehead M-stripes
    const cheek = ctx.createRadialGradient(128, 152, 16, 128, 140, 118);
    cheek.addColorStop(0, '#f7efe2');
    cheek.addColorStop(0.55, '#dfc4a0');
    cheek.addColorStop(1, '#9c734b');
    ctx.fillStyle = cheek;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = 'rgba(78, 49, 26, 0.45)';
    ctx.lineWidth = 5;
    for (let i = -2; i <= 2; i += 1) {
      ctx.beginPath();
      ctx.moveTo(128 + i * 16, 24);
      ctx.quadraticCurveTo(128 + i * 22, 62, 128 + i * 13, 92);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedCatFurTexture = tex;
  return tex;
}

function getN95Texture(): THREE.CanvasTexture {
  if (cachedN95Texture !== null) {
    return cachedN95Texture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 256, 256);

    // Molded cup ribs & central vertical weld seam
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(128, 18);
    ctx.lineTo(128, 238);
    ctx.stroke();

    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 24, 216, 208);
    ctx.setLineDash([]);

    // Honeywell N95 red/slate stamp markings on front cup
    ctx.fillStyle = '#dc2626';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('H910', 42, 126);
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('N95', 152, 126);
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('NIOSH TC-84A', 76, 156);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedN95Texture = tex;
  return tex;
}

function createFivePointStarGeometry(
  outerRadius: number,
  innerRadius: number,
  depth: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i / (points * 2)) * Math.PI * 2 + Math.PI * 0.5;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) {
      shape.moveTo(x, y);
    } else {
      shape.lineTo(x, y);
    }
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.22,
    bevelSize: outerRadius * 0.06,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

function getSpeedrunPlaqueTexture(): THREE.CanvasTexture {
  if (cachedSpeedrunPlaqueTexture !== null) {
    return cachedSpeedrunPlaqueTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 144;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, 256, 144);
    const bg = ctx.createLinearGradient(0, 0, 256, 144);
    bg.addColorStop(0, 'rgba(8, 20, 38, 0.94)');
    bg.addColorStop(1, 'rgba(15, 36, 62, 0.94)');
    ctx.fillStyle = bg;
    ctx.fillRect(6, 6, 244, 132);

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 5;
    ctx.strokeRect(8, 8, 240, 128);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.strokeRect(15, 15, 226, 114);

    ctx.fillStyle = '#7dd3fc';
    ctx.font = '800 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('DAM AGENT · WR SPLIT', 128, 36);

    ctx.fillStyle = '#fde047';
    ctx.font = '900 44px monospace';
    ctx.fillText('0:53', 128, 82);

    ctx.fillStyle = '#34d399';
    ctx.font = '900 24px sans-serif';
    ctx.fillText('LEGEND', 128, 116);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedSpeedrunPlaqueTexture = tex;
  return tex;
}

function getJobstTieTexture(): THREE.CanvasTexture {
  if (cachedJobstTieTexture !== null) {
    return cachedJobstTieTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, 64, 128);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 12;
    for (let y = -32; y < 160; y += 28) {
      ctx.beginPath();
      ctx.moveTo(-8, y);
      ctx.lineTo(72, y + 36);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.75)';
    ctx.lineWidth = 2;
    for (let y = -18; y < 160; y += 28) {
      ctx.beginPath();
      ctx.moveTo(-8, y);
      ctx.lineTo(72, y + 36);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedJobstTieTexture = tex;
  return tex;
}

async function fetchOptionalGlb(glbPath: string, entry: GlbEntry): Promise<void> {
  try {
    const res = await fetch(glbPath);
    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok || contentType.includes('text/html')) {
      entry.status = 'missing';
      entry.waiters.length = 0;
      return;
    }
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength < 20) {
      entry.status = 'missing';
      entry.waiters.length = 0;
      return;
    }
    const header = new DataView(buffer).getUint32(0, true);
    const firstByte = new Uint8Array(buffer)[0] ?? 0;
    // 0x46546c67 === 'glTF' binary magic, 0x7b === '{' JSON glTF
    if (header !== 0x46546c67 && firstByte !== 0x7b) {
      entry.status = 'missing';
      entry.waiters.length = 0;
      return;
    }
    gltfLoader.parse(
      buffer,
      '',
      (gltf) => {
        entry.status = 'ready';
        entry.template = gltf.scene;
        const waiters = entry.waiters.splice(0, entry.waiters.length);
        for (const notify of waiters) {
          notify(gltf.scene);
        }
      },
      () => {
        entry.status = 'missing';
        entry.waiters.length = 0;
      },
    );
  } catch {
    entry.status = 'missing';
    entry.waiters.length = 0;
  }
}

function requestOptionalGlb(glbPath: string, onReady: (template: THREE.Group) => void): void {
  if (glbPath.length === 0) return;
  const existing = glbCache.get(glbPath);
  if (existing !== undefined) {
    if (existing.status === 'ready' && existing.template !== null) {
      onReady(existing.template);
    } else if (existing.status === 'loading') {
      existing.waiters.push(onReady);
    }
    return;
  }
  const entry: GlbEntry = { status: 'loading', template: null, waiters: [onReady] };
  glbCache.set(glbPath, entry);
  void fetchOptionalGlb(glbPath, entry);
}

class ResourceTracker {
  public readonly geometries: THREE.BufferGeometry[] = [];
  public readonly materials: THREE.Material[] = [];

  public geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  public mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  public dispose(): void {
    for (const g of this.geometries) {
      g.dispose();
    }
    for (const m of this.materials) {
      m.dispose();
    }
    this.geometries.length = 0;
    this.materials.length = 0;
  }
}

function buildBrickGolem(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const terracottaPbr = getPbrMaterialTextures('terracotta_brick');
  const masonryPbr = getPbrMaterialTextures('sandstone_masonry');

  const brickMat = res.mat(
    new THREE.MeshStandardMaterial({
      map: getBrickTexture(),
      normalMap: terracottaPbr.normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: terracottaPbr.roughnessMap,
      roughness: 0.84,
      metalness: 0.08,
      envMapIntensity: 1.22,
    }),
  );
  const darkMortarMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x2a140d,
      normalMap: masonryPbr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: masonryPbr.roughnessMap,
      roughness: 0.92,
      envMapIntensity: 0.88,
    }),
  );
  const glowMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xff7a26,
      emissive: 0xff4500,
      emissiveIntensity: 2.65,
      roughness: 0.22,
    }),
  );

  // Chunky brick feet & cylindrical brick legs (inspired by inspiration5.png)
  for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.68, 0.34, 0.88)), brickMat);
    foot.position.set(side * 0.56, 0.17, 0.04);
    foot.castShadow = true;
    foot.receiveShadow = true;
    body.add(foot);

    const leg = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.32, 0.36, 0.82, 12)), brickMat);
    leg.position.set(side * 0.54, 0.72, 0);
    leg.castShadow = true;
    body.add(leg);
  }

  const pelvis = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.42, 0.36, 0.82)), brickMat);
  pelvis.position.set(0, 1.18, 0);
  pelvis.castShadow = true;
  body.add(pelvis);

  // Furnace crack seam between waist and massive rectangular brick chest
  const coreSeam = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.25, 0.12, 0.74)), glowMat);
  coreSeam.position.set(0, 1.38, 0.02);
  body.add(coreSeam);

  // Broad rectangular brick wall chest (signature DQ Golem silhouette!)
  const chest = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.92, 1.28, 1.04)), brickMat);
  chest.position.set(0, 2.04, 0.04);
  chest.rotation.x = 0.08;
  chest.castShadow = true;
  chest.receiveShadow = true;
  body.add(chest);

  // Cylindrical brick head nestled forward on top of chest
  head.position.set(0, 2.58, 0.34);
  const skull = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.42, 0.44, 0.62, 14)), brickMat);
  skull.rotation.x = 0.16;
  skull.castShadow = true;
  head.add(skull);

  const visorRecess = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.56, 0.13, 0.18)), darkMortarMat);
  visorRecess.position.set(0, 0.04, 0.36);
  head.add(visorRecess);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.14, 0.07, 0.06)), glowMat);
    eye.position.set(side * 0.14, 0.04, 0.44);
    head.add(eye);
  }
  body.add(head);

  // Massive articulated brick arms & oversized fists
  const buildArm = (armGroup: THREE.Group, side: number): void => {
    armGroup.position.set(side * 1.16, 2.28, 0.1);
    const shoulder = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.32, 0.34, 0.56, 12)), brickMat);
    shoulder.rotation.z = side * -0.35;
    shoulder.position.set(side * 0.12, -0.18, 0.05);
    shoulder.castShadow = true;
    armGroup.add(shoulder);

    const forearm = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.36, 0.4, 0.75, 12)), brickMat);
    forearm.position.set(side * 0.24, -0.72, 0.26);
    forearm.rotation.x = -0.38;
    forearm.castShadow = true;
    armGroup.add(forearm);

    const fist = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.76, 0.74, 0.82)), brickMat);
    fist.position.set(side * 0.24, -1.25, 0.5);
    fist.rotation.x = -0.25;
    fist.castShadow = true;
    armGroup.add(fist);
  };
  buildArm(leftArm, -1);
  buildArm(rightArm, 1);
  body.add(leftArm, rightArm);

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [],
    satellites: [],
    coreMaterials: [glowMat],
    bodyMaterials: [brickMat, darkMortarMat],
    headHeight: 3.05 * scale,
    centerHeight: 1.65 * scale,
    idleStyle: 'heavy',
  };
}

function createExtrudedHammerHeadGeometry(scale: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  // Authentic Soviet machinist hammer head: flat striking face + sloped wedge peen
  shape.moveTo(-0.14 * scale, -0.055 * scale);
  shape.lineTo(0.06 * scale, -0.055 * scale);
  shape.lineTo(0.14 * scale, -0.03 * scale);
  shape.lineTo(0.14 * scale, 0.03 * scale);
  shape.lineTo(0.06 * scale, 0.055 * scale);
  shape.lineTo(-0.14 * scale, 0.055 * scale);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.055 * scale,
    bevelEnabled: true,
    bevelThickness: 0.01 * scale,
    bevelSize: 0.008 * scale,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function createExtrudedSickleBladeGeometry(scale: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  // Crisp sweeping crescent sickle blade tapering to a sharp tip + bolster heel
  shape.moveTo(-0.18 * scale, 0.14 * scale);
  shape.bezierCurveTo(
    -0.02 * scale,
    0.29 * scale,
    0.24 * scale,
    0.24 * scale,
    0.22 * scale,
    0.0 * scale,
  );
  shape.bezierCurveTo(
    0.21 * scale,
    -0.1 * scale,
    0.11 * scale,
    -0.17 * scale,
    0.01 * scale,
    -0.16 * scale,
  );
  shape.lineTo(-0.02 * scale, -0.1 * scale);
  shape.bezierCurveTo(
    0.08 * scale,
    -0.11 * scale,
    0.14 * scale,
    -0.04 * scale,
    0.13 * scale,
    0.05 * scale,
  );
  shape.bezierCurveTo(
    0.12 * scale,
    0.17 * scale,
    -0.02 * scale,
    0.21 * scale,
    -0.18 * scale,
    0.14 * scale,
  );
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.04 * scale,
    bevelEnabled: true,
    bevelThickness: 0.008 * scale,
    bevelSize: 0.006 * scale,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function buildIronIvan(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const metalPbr = getPbrMaterialTextures('brushed_metal');
  const slatePbr = getPbrMaterialTextures('wet_slate_steel');

  const gunmetalMat = res.mat(
    new THREE.MeshStandardMaterial({
      map: getIronTexture(),
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: metalPbr.roughnessMap,
      aoMap: metalPbr.aoMap,
      aoMapIntensity: 0.45,
      color: 0x7c8a9c,
      roughness: 0.42,
      metalness: 0.58,
      envMapIntensity: 1.45,
    }),
  );
  const darkIronMat = res.mat(
    new THREE.MeshStandardMaterial({
      normalMap: slatePbr.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: slatePbr.roughnessMap,
      aoMap: slatePbr.aoMap,
      aoMapIntensity: 0.45,
      color: 0x3b4452,
      roughness: 0.52,
      metalness: 0.52,
      envMapIntensity: 1.32,
    }),
  );
  const crimsonArmorMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      map: getIronTexture(),
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: metalPbr.roughnessMap,
      aoMap: metalPbr.aoMap,
      aoMapIntensity: 0.35,
      color: 0xcc2834,
      roughness: 0.4,
      metalness: 0.34,
      clearcoat: 0.46,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.42,
    }),
  );
  enhanceMaterialSssFresnel(crimsonArmorMat, {
    fresnelColor: 0xffd0c0,
    fresnelStrength: 0.24,
    fresnelPower: 3.6,
  });
  const enamelShieldMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x6b0c14,
      roughness: 0.42,
      metalness: 0.25,
      envMapIntensity: 0.65,
    }),
  );
  const pistonChromeMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      color: 0xd8e2ed,
      roughness: 0.16,
      metalness: 0.96,
      clearcoat: 0.48,
      envMapIntensity: 1.25,
    }),
  );
  const redStarMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xe62424,
      emissive: 0x991b1b,
      emissiveIntensity: 1.15,
      roughness: 0.28,
      metalness: 0.4,
    }),
  );
  const goldEmblemMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xf6c93b,
      emissive: 0x926006,
      emissiveIntensity: 0.48,
      roughness: 0.2,
      metalness: 0.94,
      envMapIntensity: 1.35,
    }),
  );
  const furnaceGlowMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xff6224,
      emissive: 0xb91c1c,
      emissiveIntensity: 1.25,
      roughness: 0.3,
    }),
  );
  const woodHandleMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x5c361d,
      roughness: 0.78,
      metalness: 0.05,
    }),
  );

  const starGeoLarge = res.geo(createFivePointStarGeometry(0.24, 0.1, 0.07));
  const starGeoSmall = res.geo(createFivePointStarGeometry(0.14, 0.058, 0.05));

  // Heavy Soviet industrial boots, crimson greaves & twin back diesel smokestacks
  for (const side of [-1, 1]) {
    const boot = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.66, 0.36, 0.88)), darkIronMat);
    boot.position.set(side * 0.54, 0.18, 0.07);
    boot.castShadow = true;
    boot.receiveShadow = true;
    body.add(boot);

    const toeCap = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.62, 0.22, 0.34)), crimsonArmorMat);
    toeCap.position.set(side * 0.54, 0.15, 0.38);
    toeCap.castShadow = true;
    body.add(toeCap);

    const shin = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.3, 0.35, 0.84, 12)), gunmetalMat);
    shin.position.set(side * 0.54, 0.74, 0);
    shin.castShadow = true;
    body.add(shin);

    const kneeGuard = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.44, 0.42, 0.24)), crimsonArmorMat);
    kneeGuard.position.set(side * 0.54, 0.88, 0.26);
    kneeGuard.rotation.x = -0.14;
    kneeGuard.castShadow = true;
    body.add(kneeGuard);

    // Twin heavy rear diesel exhaust stacks with glowing ember throats
    const stack = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.12, 0.16, 0.82, 10)), darkIronMat);
    stack.position.set(side * 0.62, 2.66, -0.44);
    stack.rotation.x = -0.18;
    stack.castShadow = true;
    body.add(stack);

    const stackRim = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.12, 0.025, 8, 16)), furnaceGlowMat);
    stackRim.position.set(side * 0.62, 3.04, -0.51);
    stackRim.rotation.x = Math.PI * 0.5 - 0.18;
    body.add(stackRim);
  }

  // Armored Soviet belt & crimson waist plates
  const waistChassis = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.76, 0.68, 0.36, 12)), darkIronMat);
  waistChassis.position.set(0, 1.22, 0);
  waistChassis.castShadow = true;
  body.add(waistChassis);

  const beltBuckle = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.44, 0.28, 0.14)), crimsonArmorMat);
  beltBuckle.position.set(0, 1.24, 0.69);
  body.add(beltBuckle);
  const beltStar = new THREE.Mesh(starGeoSmall, goldEmblemMat);
  beltStar.position.set(0, 1.24, 0.77);
  beltStar.scale.setScalar(0.72);
  body.add(beltStar);

  // Heavy layered crimson-and-gunmetal Soviet industrial torso
  const innerHull = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.96, 0.78, 1.34, 14)), gunmetalMat);
  innerHull.position.set(0, 1.94, 0);
  innerHull.castShadow = true;
  body.add(innerHull);

  // Left & right angled crimson breastplate glacis panels + rear dorsal armor
  for (const side of [-1, 1]) {
    const breastPlate = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.56, 1.18, 0.92)),
      crimsonArmorMat,
    );
    breastPlate.position.set(side * 0.66, 1.98, 0.08);
    breastPlate.rotation.z = side * -0.14;
    breastPlate.rotation.y = side * 0.18;
    breastPlate.castShadow = true;
    body.add(breastPlate);
  }
  const backArmor = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.42, 1.2, 0.42)), crimsonArmorMat);
  backArmor.position.set(0, 1.98, -0.62);
  backArmor.castShadow = true;
  body.add(backArmor);

  // Recessed Dark-Crimson Enamel Chest Emblem with Beveled 3D Golden Hammer & Sickle!
  const furnaceFrame = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.96, 0.9, 0.22)), darkIronMat);
  furnaceFrame.position.set(0, 1.96, 0.74);
  furnaceFrame.castShadow = true;
  body.add(furnaceFrame);

  const furnaceRim = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.86, 0.8, 0.14)), goldEmblemMat);
  furnaceRim.position.set(0, 1.96, 0.79);
  body.add(furnaceRim);

  const furnaceBed = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.76, 0.7, 0.12)), enamelShieldMat);
  furnaceBed.position.set(0, 1.96, 0.82);
  body.add(furnaceBed);

  const emblemGroup = new THREE.Group();
  emblemGroup.position.set(0, 1.96, 0.91);

  // Subtle recessed Red Star behind the crisp gold emblem
  const coreStar = new THREE.Mesh(starGeoLarge, redStarMat);
  coreStar.scale.set(1.05, 1.05, 0.45);
  coreStar.position.z = -0.025;
  emblemGroup.add(coreStar);

  // Beveled Extruded 3D Golden Hammer (diagonal shaft + tapered machinist head)
  const hammerGroup = new THREE.Group();
  hammerGroup.rotation.z = 0.72;
  const hammerShaft = new THREE.Mesh(
    res.geo(new THREE.CylinderGeometry(0.028, 0.032, 0.52, 8)),
    goldEmblemMat,
  );
  hammerShaft.position.y = -0.04;
  const hammerHead = new THREE.Mesh(
    res.geo(createExtrudedHammerHeadGeometry(1.08)),
    goldEmblemMat,
  );
  hammerHead.position.set(0, 0.19, 0.01);
  hammerGroup.add(hammerShaft, hammerHead);
  emblemGroup.add(hammerGroup);

  // Beveled Extruded 3D Golden Sickle (sweeping tapered crescent blade + bolster + grip)
  const sickleGroup = new THREE.Group();
  const sickleBlade = new THREE.Mesh(
    res.geo(createExtrudedSickleBladeGeometry(1.18)),
    goldEmblemMat,
  );
  sickleBlade.position.set(-0.02, 0.04, 0.025);
  sickleBlade.rotation.z = -0.18;
  const sickleGrip = new THREE.Mesh(
    res.geo(new THREE.CylinderGeometry(0.032, 0.04, 0.2, 8)),
    goldEmblemMat,
  );
  sickleGrip.position.set(-0.08, -0.17, 0.025);
  sickleGrip.rotation.z = -0.68;
  sickleGroup.add(sickleBlade, sickleGrip);
  emblemGroup.add(sickleGroup);

  body.add(emblemGroup);

  // Riveted Iron Ushanka-Style Helmet!
  head.position.set(0, 2.74, 0.1);
  const helmCore = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.39, 0.43, 0.52, 12)), gunmetalMat);
  helmCore.castShadow = true;
  head.add(helmCore);

  // Boxy-domed riveted iron ushanka crown
  const ushankaCrown = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.84, 0.34, 0.84)), darkIronMat);
  ushankaCrown.position.set(0, 0.26, -0.02);
  ushankaCrown.castShadow = true;
  head.add(ushankaCrown);

  // Upturned heavy iron-fur front ushanka brim flap + glowing Red Star badge
  const frontFlap = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.82, 0.34, 0.18)), crimsonArmorMat);
  frontFlap.position.set(0, 0.25, 0.41);
  frontFlap.rotation.x = -0.1;
  frontFlap.castShadow = true;
  head.add(frontFlap);

  const helmBadgeRing = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.145, 0.022, 8, 20)), goldEmblemMat);
  helmBadgeRing.position.set(0, 0.26, 0.51);
  head.add(helmBadgeRing);

  const helmStar = new THREE.Mesh(starGeoSmall, redStarMat);
  helmStar.position.set(0, 0.26, 0.52);
  head.add(helmStar);

  // Hanging riveted iron ushanka ear-flaps on left & right sides
  for (const side of [-1, 1]) {
    const earFlap = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.17, 0.62, 0.46)), darkIronMat);
    earFlap.position.set(side * 0.47, -0.02, 0.02);
    earFlap.rotation.z = side * -0.12;
    earFlap.castShadow = true;
    head.add(earFlap);

    const earTrim = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.05, 0.48, 0.34)), crimsonArmorMat);
    earTrim.position.set(side * 0.55, -0.02, 0.02);
    earTrim.rotation.z = side * -0.12;
    head.add(earTrim);
  }

  // Blazing furnace visor slit under the ushanka brim
  const visorFrame = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.62, 0.16, 0.16)), darkIronMat);
  visorFrame.position.set(0, -0.03, 0.37);
  head.add(visorFrame);

  const visorSlit = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.52, 0.085, 0.08)), goldEmblemMat);
  visorSlit.position.set(0, -0.03, 0.43);
  head.add(visorSlit);
  body.add(head);

  // Bright Red Star Shoulder Pauldrons & Heavy Dual-Piston Siege Arms
  const buildSovietPistonArm = (armGroup: THREE.Group, side: number): void => {
    armGroup.position.set(side * 1.15, 2.34, 0.04);

    // Massive crimson & gunmetal layered shoulder pauldron
    const pauldron = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.48, 14, 12)), crimsonArmorMat);
    pauldron.scale.set(1.08, 0.92, 1.05);
    pauldron.castShadow = true;
    armGroup.add(pauldron);

    const pauldronRim = new THREE.Mesh(
      res.geo(new THREE.TorusGeometry(0.45, 0.055, 8, 22)),
      gunmetalMat,
    );
    pauldronRim.rotation.x = Math.PI * 0.5;
    pauldronRim.rotation.y = side * 0.32;
    pauldronRim.position.y = -0.08;
    armGroup.add(pauldronRim);

    // Bright Red Star + gold ring mounted prominently on outer shoulder pauldron
    const shoulderStarHolder = new THREE.Group();
    shoulderStarHolder.position.set(side * 0.49, 0.06, 0.12);
    shoulderStarHolder.rotation.y = side * Math.PI * 0.44;
    shoulderStarHolder.rotation.x = -0.15;

    const shoulderRing = new THREE.Mesh(
      res.geo(new THREE.TorusGeometry(0.24, 0.025, 8, 20)),
      goldEmblemMat,
    );
    const shoulderStar = new THREE.Mesh(starGeoLarge, redStarMat);
    shoulderStar.position.z = 0.02;
    shoulderStarHolder.add(shoulderRing, shoulderStar);
    armGroup.add(shoulderStarHolder);

    // Twin hydraulic chrome piston rods + upper cylinder housing
    const housing = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(0.24, 0.26, 0.42, 10)),
      darkIronMat,
    );
    housing.position.set(side * 0.14, -0.38, 0.08);
    housing.castShadow = true;
    armGroup.add(housing);

    for (const pOffset of [-0.09, 0.09]) {
      const pistonRod = new THREE.Mesh(
        res.geo(new THREE.CylinderGeometry(0.065, 0.065, 0.58, 8)),
        pistonChromeMat,
      );
      pistonRod.position.set(side * 0.16 + pOffset, -0.72, 0.16);
      pistonRod.rotation.x = -0.22;
      armGroup.add(pistonRod);
    }

    // Massive riveted industrial anvil-hammer fist
    const forearmCuff = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.56, 0.44, 0.58)),
      crimsonArmorMat,
    );
    forearmCuff.position.set(side * 0.2, -0.98, 0.28);
    forearmCuff.rotation.x = -0.26;
    forearmCuff.castShadow = true;
    armGroup.add(forearmCuff);

    const anvilFist = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(0.42, 0.44, 0.78, 8)),
      gunmetalMat,
    );
    anvilFist.position.set(side * 0.22, -1.36, 0.44);
    anvilFist.rotation.z = Math.PI * 0.5;
    anvilFist.rotation.y = side * -0.15;
    anvilFist.castShadow = true;
    armGroup.add(anvilFist);
  };

  buildSovietPistonArm(leftArm, -1);
  buildSovietPistonArm(rightArm, 1);

  // Equip RIGHT hand with a massive forged Soviet Sledgehammer!
  const heldHammer = new THREE.Group();
  heldHammer.position.set(0.24, -1.25, 0.55);
  heldHammer.rotation.set(0.45, -0.18, -0.16);
  const hShaft = new THREE.Mesh(
    res.geo(new THREE.CylinderGeometry(0.055, 0.065, 1.95, 10)),
    woodHandleMat,
  );
  hShaft.position.y = 0.72;
  hShaft.castShadow = true;
  const hCollar = new THREE.Mesh(
    res.geo(new THREE.CylinderGeometry(0.095, 0.095, 0.16, 10)),
    goldEmblemMat,
  );
  hCollar.position.y = 1.48;
  const hHead = new THREE.Mesh(
    res.geo(createExtrudedHammerHeadGeometry(3.6)),
    gunmetalMat,
  );
  hHead.position.set(0, 1.66, 0);
  hHead.castShadow = true;
  const hBand = new THREE.Mesh(
    res.geo(new THREE.BoxGeometry(0.16, 0.42, 0.24)),
    crimsonArmorMat,
  );
  hBand.position.set(0, 1.66, 0);
  heldHammer.add(hShaft, hCollar, hHead, hBand);
  rightArm.add(heldHammer);

  // Equip LEFT hand with a fierce forged Crescent Industrial Sickle!
  const heldSickle = new THREE.Group();
  heldSickle.position.set(-0.24, -1.22, 0.52);
  heldSickle.rotation.set(0.32, 0.28, 0.28);
  const sGrip = new THREE.Mesh(
    res.geo(new THREE.CylinderGeometry(0.06, 0.072, 0.72, 10)),
    woodHandleMat,
  );
  sGrip.position.y = 0.2;
  const sBolster = new THREE.Mesh(
    res.geo(new THREE.CylinderGeometry(0.088, 0.088, 0.14, 10)),
    goldEmblemMat,
  );
  sBolster.position.y = 0.56;
  const sBlade = new THREE.Mesh(
    res.geo(createExtrudedSickleBladeGeometry(3.4)),
    pistonChromeMat,
  );
  sBlade.position.set(0.18, 1.05, 0);
  sBlade.rotation.z = -0.32;
  sBlade.castShadow = true;
  heldSickle.add(sGrip, sBolster, sBlade);
  leftArm.add(heldSickle);

  body.add(leftArm, rightArm);

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [],
    satellites: [],
    coreMaterials: [goldEmblemMat, redStarMat, furnaceGlowMat],
    bodyMaterials: [gunmetalMat, darkIronMat, crimsonArmorMat],
    headHeight: 3.24 * scale,
    centerHeight: 1.78 * scale,
    idleStyle: 'heavy',
  };
}

function buildFandomAmalgam(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  // FNAF animatronic brown/tan suit casings + dark endoskeleton joints
  const woodPbr = getPbrMaterialTextures('dark_wood');
  const metalPbr = getPbrMaterialTextures('brushed_metal');
  const masonryPbr = getPbrMaterialTextures('sandstone_masonry');

  const bearBrownMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x6f4124,
      normalMap: woodPbr.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: woodPbr.roughnessMap,
      roughness: 0.66,
      metalness: 0.08,
      envMapIntensity: 1.16,
    }),
  );
  const bearTanMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xc99764,
      normalMap: woodPbr.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughnessMap: woodPbr.roughnessMap,
      roughness: 0.7,
      metalness: 0.05,
      envMapIntensity: 1.12,
    }),
  );
  const endoMetalMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x262c38,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.3,
      metalness: 0.92,
      envMapIntensity: 1.72,
    }),
  );
  const blackAccessoryMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x11131a,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughness: 0.2,
      metalness: 0.35,
      clearcoat: 0.86,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.52,
    }),
  );
  const hatRibbonMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      roughness: 0.34,
      metalness: 0.15,
      clearcoat: 0.62,
      envMapIntensity: 1.3,
    }),
  );
  // Glossy cobalt-blue Sonic back quills!
  const sonicCobaltMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1d4ed8,
      emissive: 0x1e3a8a,
      emissiveIntensity: 0.42,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.14,
      metalness: 0.28,
      clearcoat: 0.96,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.78,
    }),
  );
  // Pitch-black eye sockets + blazing neon-cyan Undertale Sans left eye!
  const voidSocketMat = res.mat(
    new THREE.MeshBasicMaterial({
      color: 0x030407,
    }),
  );
  const sansCyanMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x06b6d4,
      emissiveIntensity: 3.65,
      roughness: 0.1,
    }),
  );
  // Strapped white Honeywell N95 respirator mask + aluminum clip + elastic straps!
  const n95MaskMat = res.mat(
    new THREE.MeshStandardMaterial({
      map: getN95Texture(),
      normalMap: masonryPbr.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      color: 0xffffff,
      roughness: 0.76,
      metalness: 0.02,
      envMapIntensity: 0.95,
    }),
  );
  const strapMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      roughness: 0.62,
    }),
  );
  const chromeClipMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.14,
      metalness: 0.96,
      envMapIntensity: 1.85,
    }),
  );

  // Articulated 3D FNAF-style animatronic bear legs & segmented endoskeleton knees
  for (const side of [-1, 1]) {
    const footBase = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.46, 0.22, 0.64)), bearBrownMat);
    footBase.position.set(side * 0.42, 0.11, 0.08);
    footBase.castShadow = true;
    footBase.receiveShadow = true;
    body.add(footBase);

    // 3 animatronic bear toes per foot
    for (let t = -1; t <= 1; t += 1) {
      const toe = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.085, 8, 8)), bearTanMat);
      toe.scale.set(0.9, 0.75, 1.3);
      toe.position.set(side * 0.42 + t * 0.13, 0.08, 0.41);
      body.add(toe);
    }

    const ankleJoint = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 10)), endoMetalMat);
    ankleJoint.position.set(side * 0.42, 0.25, 0);
    body.add(ankleJoint);

    const shinShell = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.21, 0.19, 0.46, 12)), bearBrownMat);
    shinShell.position.set(side * 0.42, 0.52, 0);
    shinShell.castShadow = true;
    body.add(shinShell);

    const kneeBall = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.16, 10, 10)), endoMetalMat);
    kneeBall.position.set(side * 0.42, 0.8, 0.02);
    body.add(kneeBall);

    const thighShell = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.24, 0.21, 0.44, 12)), bearBrownMat);
    thighShell.position.set(side * 0.42, 1.07, 0);
    thighShell.castShadow = true;
    body.add(thighShell);
  }

  // Segmented animatronic pelvis + exposed waist endoskeleton spine ring
  const pelvis = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.56, 0.48, 0.28, 14)), bearBrownMat);
  pelvis.position.set(0, 1.34, 0);
  pelvis.castShadow = true;
  body.add(pelvis);

  const waistSpine = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.32, 0.32, 0.18, 12)), endoMetalMat);
  waistSpine.position.set(0, 1.52, 0);
  body.add(waistSpine);

  // Plump boxy-rounded animatronic bear torso + caramel belly plate
  const torso = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.62, 0.58, 0.96, 16)), bearBrownMat);
  torso.position.set(0, 2.04, 0);
  torso.scale.set(1.06, 1, 0.92);
  torso.castShadow = true;
  torso.receiveShadow = true;
  body.add(torso);

  const bellyPatch = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.46, 14, 12)), bearTanMat);
  bellyPatch.position.set(0, 1.98, 0.38);
  bellyPatch.scale.set(0.95, 1.08, 0.45);
  body.add(bellyPatch);

  // Classic FNAF glossy black bow tie at collar!
  const bowTieGroup = new THREE.Group();
  bowTieGroup.position.set(0, 2.44, 0.54);
  const bowKnot = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.075, 10, 10)), blackAccessoryMat);
  bowTieGroup.add(bowKnot);
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.14, 0.26, 6)), blackAccessoryMat);
    wing.rotation.z = side * Math.PI * 0.5;
    wing.scale.set(1, 1, 0.45);
    wing.position.x = side * 0.15;
    bowTieGroup.add(wing);
  }
  body.add(bowTieGroup);

  // Glossy Cobalt-Blue Sonic Back Quills erupting from the spine!
  const spineQuillSpecs: readonly [number, number, number, number][] = [
    [0, 2.26, -0.52, 0.88],
    [-0.26, 2.08, -0.48, 0.76],
    [0.26, 2.08, -0.48, 0.76],
    [0, 1.78, -0.46, 0.68],
  ];
  for (const [qx, qy, qz, qLen] of spineQuillSpecs) {
    const quill = new THREE.Mesh(
      res.geo(new THREE.ConeGeometry(0.21 * qLen + 0.05, qLen, 14)),
      sonicCobaltMat,
    );
    quill.position.set(qx, qy, qz - qLen * 0.34);
    quill.rotation.x = -Math.PI * 0.58;
    quill.rotation.z = qx * -0.42;
    quill.scale.set(0.85, 1, 1.15);
    quill.castShadow = true;
    body.add(quill);
  }

  // Articulated Animatronic Bear Head + Top Hat + Sans Eye + Honeywell N95 Mask + Head Quills!
  const neckPost = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.18, 0.22, 0.22, 10)), endoMetalMat);
  neckPost.position.set(0, 2.58, 0.02);
  body.add(neckPost);

  head.position.set(0, 2.94, 0.06);

  const cranium = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.86, 0.72, 0.76)), bearBrownMat);
  cranium.castShadow = true;
  head.add(cranium);

  // Rounded FNAF animatronic cheek jowls
  for (const side of [-1, 1]) {
    const jowl = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.26, 12, 10)), bearBrownMat);
    jowl.position.set(side * 0.34, -0.14, 0.14);
    jowl.scale.set(0.95, 0.82, 0.95);
    jowl.castShadow = true;
    head.add(jowl);

    // Jointed round bear ears on metal stalks
    const earPin = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.04, 0.04, 0.16, 8)), endoMetalMat);
    earPin.position.set(side * 0.42, 0.4, 0);
    earPin.rotation.z = side * -0.45;
    head.add(earPin);

    const earOuter = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.19, 0.19, 0.09, 16)), bearBrownMat);
    earOuter.rotation.x = Math.PI * 0.5;
    earOuter.rotation.y = side * -0.2;
    earOuter.position.set(side * 0.52, 0.52, 0);
    earOuter.castShadow = true;
    head.add(earOuter);

    const earInner = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 14)), bearTanMat);
    earInner.rotation.x = Math.PI * 0.5;
    earInner.rotation.y = side * -0.2;
    earInner.position.set(side * 0.52, 0.52, 0.01);
    head.add(earInner);
  }

  // Glossy Black Top Hat with crimson band!
  const hatBrim = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.38, 0.38, 0.055, 20)), blackAccessoryMat);
  hatBrim.position.set(0, 0.39, 0.02);
  hatBrim.castShadow = true;
  head.add(hatBrim);

  const hatCrown = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.25, 0.23, 0.42, 18)), blackAccessoryMat);
  hatCrown.position.set(0, 0.61, 0.02);
  hatCrown.castShadow = true;
  head.add(hatCrown);

  const hatRibbon = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.242, 0.236, 0.08, 18)), hatRibbonMat);
  hatRibbon.position.set(0, 0.45, 0.02);
  head.add(hatRibbon);

  // 3 Giant Swept-Back Glossy Cobalt-Blue Sonic Head Quills!
  const headQuillSpecs: readonly [number, number, number, number][] = [
    [0, 0.18, -0.34, 1.02],
    [-0.28, 0.04, -0.3, 0.88],
    [0.28, 0.04, -0.3, 0.88],
  ];
  for (const [hx, hy, hz, hLen] of headQuillSpecs) {
    const hQuill = new THREE.Mesh(
      res.geo(new THREE.ConeGeometry(0.23, hLen, 14)),
      sonicCobaltMat,
    );
    hQuill.position.set(hx, hy - 0.08, hz - hLen * 0.38);
    hQuill.rotation.x = -Math.PI * 0.56;
    hQuill.rotation.z = hx * -0.5;
    hQuill.castShadow = true;
    head.add(hQuill);
  }

  // Eye Sockets: Hollow pitch-black right socket (-X) & Blazing Neon-Cyan Undertale Sans Left Eye (+X)!
  for (const side of [-1, 1]) {
    const socket = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.135, 0.135, 0.08, 16)), voidSocketMat);
    socket.rotation.x = Math.PI * 0.5;
    socket.position.set(side * 0.19, 0.11, 0.36);
    head.add(socket);

    // Heavy animatronic eyebrow plate
    const brow = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.26, 0.06, 0.1)), blackAccessoryMat);
    brow.position.set(side * 0.19, 0.26, 0.4);
    brow.rotation.z = side === 1 ? 0.14 : -0.08;
    head.add(brow);
  }

  // Sans Glowing Left Eye (+X is anatomical left side of the bear!)
  const sansIrisRing = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.078, 0.028, 10, 20)), sansCyanMat);
  sansIrisRing.position.set(0.19, 0.11, 0.41);
  head.add(sansIrisRing);

  const sansCore = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.042, 10, 10)), chromeClipMat);
  sansCore.position.set(0.19, 0.11, 0.43);
  head.add(sansCore);

  // Iconic curling neon-cyan Sans magic flame wisp rising from the left eye!
  const sansFlameA = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.065, 0.26, 8)), sansCyanMat);
  sansFlameA.position.set(0.29, 0.22, 0.43);
  sansFlameA.rotation.z = -0.62;
  const sansFlameB = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.045, 0.2, 8)), sansCyanMat);
  sansFlameB.position.set(0.37, 0.35, 0.42);
  sansFlameB.rotation.z = -0.22;
  head.add(sansFlameA, sansFlameB);

  // Bear Snout beneath Strapped White Honeywell N95 Mask!
  const snoutBase = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.46, 0.28, 0.26)), bearTanMat);
  snoutBase.position.set(0, -0.12, 0.42);
  head.add(snoutBase);

  // Molded white cup-style Honeywell N95 mask fitted snugly over the snout
  const n95Cup = new THREE.Mesh(
    res.geo(new THREE.SphereGeometry(0.29, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)),
    n95MaskMat,
  );
  n95Cup.rotation.x = Math.PI * 0.5;
  n95Cup.scale.set(1.06, 1.05, 0.88);
  n95Cup.position.set(0, -0.13, 0.43);
  n95Cup.castShadow = true;
  head.add(n95Cup);

  // Crimped silver aluminum nose-bridge pinch bar at top of N95 mask
  const noseClip = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.24, 0.045, 0.08)), chromeClipMat);
  noseClip.position.set(0, 0.02, 0.56);
  noseClip.rotation.x = -0.28;
  head.add(noseClip);

  // Twin yellow elastic N95 head-straps wrapping tightly around the bear's head!
  for (const strapY of [-0.03, -0.22]) {
    const strapBand = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.91, 0.036, 0.82)), strapMat);
    strapBand.position.set(0, strapY, 0.05);
    head.add(strapBand);
  }

  body.add(head);

  // Articulated FNAF animatronic arms (with stage microphone in right paw)
  const buildAnimatronicArm = (armGroup: THREE.Group, side: number): void => {
    armGroup.position.set(side * 0.78, 2.34, 0.04);

    const shoulderBall = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.17, 10, 10)), endoMetalMat);
    armGroup.add(shoulderBall);

    const upperCasing = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(0.18, 0.16, 0.46, 12)),
      bearBrownMat,
    );
    upperCasing.position.set(side * 0.12, -0.26, 0.04);
    upperCasing.rotation.z = side * -0.22;
    upperCasing.castShadow = true;
    armGroup.add(upperCasing);

    const elbowBall = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.14, 10, 10)), endoMetalMat);
    elbowBall.position.set(side * 0.18, -0.52, 0.08);
    armGroup.add(elbowBall);

    const forearmCasing = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(0.17, 0.15, 0.44, 12)),
      bearBrownMat,
    );
    forearmCasing.position.set(side * 0.2, -0.76, 0.24);
    forearmCasing.rotation.x = -0.52;
    forearmCasing.castShadow = true;
    armGroup.add(forearmCasing);

    const paw = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.19, 12, 10)), bearBrownMat);
    paw.position.set(side * 0.2, -0.96, 0.42);
    paw.castShadow = true;
    armGroup.add(paw);

    // Classic animatronic stage microphone in right hand (-1)
    if (side === -1) {
      const micHandle = new THREE.Mesh(
        res.geo(new THREE.CylinderGeometry(0.035, 0.03, 0.36, 8)),
        blackAccessoryMat,
      );
      micHandle.position.set(-0.2, -0.88, 0.56);
      micHandle.rotation.x = 0.65;
      const micMesh = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.085, 10, 10)), chromeClipMat);
      micMesh.position.set(-0.2, -0.74, 0.68);
      armGroup.add(micHandle, micMesh);
    }
  };

  buildAnimatronicArm(leftArm, -1);
  buildAnimatronicArm(rightArm, 1);
  body.add(leftArm, rightArm);

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [sansIrisRing],
    satellites: [],
    coreMaterials: [sansCyanMat],
    bodyMaterials: [bearBrownMat, bearTanMat, endoMetalMat, n95MaskMat],
    headHeight: 3.78 * scale,
    centerHeight: 1.92 * scale,
    idleStyle: 'animatronic',
  };
}

function buildMoralVector(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const obsPbr = getPbrMaterialTextures('obsidian_gold');

  const obsidianMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x121622,
      normalMap: obsPbr.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: obsPbr.roughnessMap,
      roughness: 0.16,
      metalness: 0.88,
      clearcoat: 0.94,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.9,
    }),
  );
  const goldMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xfbbf24,
      emissive: 0x78350f,
      emissiveIntensity: 0.62,
      normalMap: obsPbr.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: obsPbr.roughnessMap,
      roughness: 0.18,
      metalness: 0.95,
      clearcoat: 0.72,
      envMapIntensity: 2.0,
    }),
  );
  const cyanEyeMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x06b6d4,
      emissiveIntensity: 3.15,
      roughness: 0.12,
    }),
  );

  // Floating monolithic judgment obelisk base & crown
  const centerY = 1.95;
  const lowerSpire = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.55, 1.35, 4)), obsidianMat);
  lowerSpire.rotation.x = Math.PI;
  lowerSpire.position.set(0, centerY - 0.78, 0);
  lowerSpire.castShadow = true;
  body.add(lowerSpire);

  const upperSpire = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.55, 1.35, 4)), obsidianMat);
  upperSpire.position.set(0, centerY + 0.78, 0);
  upperSpire.castShadow = true;
  body.add(upperSpire);

  // Central glowing judgment eye prism
  head.position.set(0, centerY, 0);
  const eyePrism = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.46, 0)), cyanEyeMat);
  head.add(eyePrism);
  const pupilFrame = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.54, 0.05, 8, 4)), goldMat);
  pupilFrame.rotation.z = Math.PI * 0.25;
  head.add(pupilFrame);
  body.add(head);

  // Three rotating gold & cyan gimbal judgment rings
  const ring1 = new THREE.Mesh(res.geo(new THREE.TorusGeometry(1.18, 0.055, 10, 48)), goldMat);
  ring1.position.set(0, centerY, 0);
  const ring2 = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.94, 0.04, 10, 40)), cyanEyeMat);
  ring2.position.set(0, centerY, 0);
  ring2.rotation.x = Math.PI * 0.35;
  const ring3 = new THREE.Mesh(res.geo(new THREE.TorusGeometry(1.42, 0.045, 8, 6)), goldMat);
  ring3.position.set(0, centerY, 0);
  ring3.rotation.y = Math.PI * 0.25;
  body.add(ring1, ring2, ring3);

  // Floating judgment blade wings
  const buildWing = (wingGroup: THREE.Group, side: number): void => {
    wingGroup.position.set(side * 1.45, centerY, 0);
    const blade = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.32, 0)), obsidianMat);
    blade.scale.set(0.65, 2.3, 0.65);
    blade.castShadow = true;
    wingGroup.add(blade);
    const trim = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.1, 0.9, 0.28)), goldMat);
    trim.position.x = side * 0.14;
    wingGroup.add(trim);
  };
  buildWing(leftArm, -1);
  buildWing(rightArm, 1);
  body.add(leftArm, rightArm);

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [ring1, ring2, ring3],
    satellites: [],
    coreMaterials: [cyanEyeMat],
    bodyMaterials: [obsidianMat, goldMat],
    headHeight: 3.45 * scale,
    centerHeight: centerY * scale,
    idleStyle: 'float_rings',
  };
}

// Rebuilt bio_homunculus -> Viral MEOWL creature perched on a gnarled branch atop a bio-lab pedestal!
function buildBioHomunculus(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const slatePbr = getPbrMaterialTextures('wet_slate_steel');
  const metalPbr = getPbrMaterialTextures('brushed_metal');
  const woodPbr = getPbrMaterialTextures('dark_wood');
  const foliagePbr = getPbrMaterialTextures('ginkgo_foliage');

  const labSlateMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1e293b,
      normalMap: slatePbr.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: slatePbr.roughnessMap,
      roughness: 0.26,
      metalness: 0.86,
      clearcoat: 0.65,
      envMapIntensity: 1.65,
    }),
  );
  const brassMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xd9a84a,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.22,
      metalness: 0.92,
      clearcoat: 0.55,
      envMapIntensity: 1.85,
    }),
  );
  const bioEmeraldMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 2.45,
      roughness: 0.18,
    }),
  );
  const barkMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x4a3120,
      normalMap: woodPbr.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: woodPbr.roughnessMap,
      roughness: 0.9,
      metalness: 0.04,
      envMapIntensity: 0.92,
    }),
  );
  const talonMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xd9a05b,
      roughness: 0.44,
      metalness: 0.18,
      envMapIntensity: 1.25,
    }),
  );
  const owlBreastMat = res.mat(
    new THREE.MeshStandardMaterial({
      map: getOwlPlumageTexture(),
      normalMap: foliagePbr.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: foliagePbr.roughnessMap,
      roughness: 0.8,
      metalness: 0.02,
      envMapIntensity: 1.08,
    }),
  );
  const owlBrownMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x784826,
      normalMap: foliagePbr.normalMap,
      normalScale: new THREE.Vector2(0.52, 0.52),
      roughnessMap: foliagePbr.roughnessMap,
      roughness: 0.82,
      metalness: 0.03,
      envMapIntensity: 1.05,
    }),
  );
  const owlWingTipMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x4e2d16,
      normalMap: foliagePbr.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.85,
      envMapIntensity: 1.0,
    }),
  );
  const catFurMat = res.mat(
    new THREE.MeshStandardMaterial({
      map: getCatFurTexture(),
      normalMap: woodPbr.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.78,
      metalness: 0.02,
      envMapIntensity: 1.08,
    }),
  );
  const earPinkMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xdba39a,
      roughness: 0.68,
    }),
  );
  const catEyeMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xd9f99d,
      emissive: 0xa3e635,
      emissiveIntensity: 1.35,
      roughness: 0.06,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.9,
    }),
  );
  const pupilDarkMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x090b10,
      roughness: 0.15,
    }),
  );
  const catchlightMat = res.mat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
    }),
  );

  // 1. Bio-Lab Specimen Pedestal Base
  const pedestalBase = new THREE.Mesh(
    res.geo(new THREE.CylinderGeometry(0.72, 0.84, 0.22, 22)),
    labSlateMat,
  );
  pedestalBase.position.y = 0.11;
  pedestalBase.castShadow = true;
  pedestalBase.receiveShadow = true;
  body.add(pedestalBase);

  const pedestalUpper = new THREE.Mesh(
    res.geo(new THREE.CylinderGeometry(0.56, 0.66, 0.14, 20)),
    brassMat,
  );
  pedestalUpper.position.y = 0.28;
  pedestalUpper.castShadow = true;
  body.add(pedestalUpper);

  const bioRing = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.68, 0.028, 8, 28)), bioEmeraldMat);
  bioRing.rotation.x = Math.PI * 0.5;
  bioRing.position.y = 0.23;
  body.add(bioRing);

  // Specimen brass nameplate on front of lab pedestal
  const plaque = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.46, 0.11, 0.06)), brassMat);
  plaque.position.set(0, 0.14, 0.78);
  plaque.rotation.x = -0.22;
  body.add(plaque);

  // 2. Sculpted Gnarled Tree Branch Perch atop the Lab Pedestal
  const trunkStub = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.13, 0.21, 0.44, 9)), barkMat);
  trunkStub.position.set(-0.24, 0.5, -0.05);
  trunkStub.rotation.z = -0.35;
  trunkStub.castShadow = true;
  body.add(trunkStub);

  const mainPerch = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.105, 0.135, 1.56, 10)), barkMat);
  mainPerch.rotation.z = Math.PI * 0.5 - 0.08;
  mainPerch.rotation.y = 0.12;
  mainPerch.position.set(0.04, 0.68, 0.02);
  mainPerch.castShadow = true;
  body.add(mainPerch);

  const gnarlTwigL = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.075, 0.42, 7)), barkMat);
  gnarlTwigL.position.set(-0.78, 0.76, 0.08);
  gnarlTwigL.rotation.z = 1.15;
  gnarlTwigL.rotation.x = 0.25;
  body.add(gnarlTwigL);

  const gnarlTwigR = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.07, 0.46, 7)), barkMat);
  gnarlTwigR.position.set(0.84, 0.84, -0.04);
  gnarlTwigR.rotation.z = -0.95;
  body.add(gnarlTwigR);

  // Two tiny glowing bio-engineered leaves sprouting from the gnarled branch
  for (const [lx, ly, lz, lRot] of [
    [-0.86, 0.85, 0.14, 0.6],
    [0.92, 0.96, -0.05, -0.7],
  ] satisfies readonly [number, number, number, number][]) {
    const leaf = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.09, 0)), bioEmeraldMat);
    leaf.position.set(lx, ly, lz);
    leaf.scale.set(1.4, 0.45, 0.75);
    leaf.rotation.z = lRot;
    body.add(leaf);
  }

  // Owl talons gripping the gnarled perch branch
  for (const footSide of [-1, 1]) {
    for (let t = -1; t <= 1; t += 1) {
      const talon = new THREE.Mesh(
        res.geo(new THREE.TorusGeometry(0.115, 0.026, 7, 12, Math.PI * 1.15)),
        talonMat,
      );
      talon.position.set(footSide * 0.24 + t * 0.055, 0.7, 0.04);
      talon.rotation.y = Math.PI * 0.5;
      talon.rotation.x = 0.35;
      body.add(talon);
    }
  }

  // 3. Plump Feathered Brown-and-Cream Barn Owl Body!
  const owlTorsoGroup = new THREE.Group();
  owlTorsoGroup.position.set(0, 1.38, 0.02);
  owlTorsoGroup.rotation.x = 0.14;

  // Plump cream speckled barn-owl breast
  const breast = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.62, 20, 18)), owlBreastMat);
  breast.scale.set(0.92, 1.18, 0.84);
  breast.position.set(0, 0, 0.06);
  breast.castShadow = true;
  breast.receiveShadow = true;
  owlTorsoGroup.add(breast);

  // Warm brown feathered dorsal back mantle
  const backMantle = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.61, 18, 16)), owlBrownMat);
  backMantle.scale.set(0.94, 1.16, 0.78);
  backMantle.position.set(0, 0.03, -0.09);
  backMantle.castShadow = true;
  owlTorsoGroup.add(backMantle);

  // Layered brown owl tail feathers projecting down behind the branch
  for (let tf = -1; tf <= 1; tf += 1) {
    const tailFeather = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.22, 0.68, 0.07)),
      tf === 0 ? owlBrownMat : owlWingTipMat,
    );
    tailFeather.position.set(tf * 0.15, -0.68, -0.34);
    tailFeather.rotation.x = 0.42;
    tailFeather.rotation.z = tf * -0.1;
    tailFeather.castShadow = true;
    owlTorsoGroup.add(tailFeather);
  }

  // Seamless feathered neck ruff blending owl body into the domestic cat head!
  const neckRuff = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.41, 0.5, 0.28, 18)), owlBreastMat);
  neckRuff.position.set(0, 0.62, 0.02);
  owlTorsoGroup.add(neckRuff);

  body.add(owlTorsoGroup);

  // Folded Barn-Owl Wings (attached to leftArm & rightArm for subtle ruffle & cast flap!)
  const buildFoldedOwlWing = (wingGroup: THREE.Group, side: number): void => {
    wingGroup.position.set(side * 0.54, 1.62, -0.02);

    const upperCovert = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.36, 14, 12)), owlBrownMat);
    upperCovert.scale.set(0.46, 1.38, 0.92);
    upperCovert.position.set(side * 0.05, -0.22, -0.02);
    upperCovert.rotation.z = side * -0.14;
    upperCovert.rotation.x = 0.18;
    upperCovert.castShadow = true;
    wingGroup.add(upperCovert);

    const midFeathers = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.3, 12, 10)), owlBreastMat);
    midFeathers.scale.set(0.38, 1.25, 0.78);
    midFeathers.position.set(side * 0.08, -0.38, 0.04);
    midFeathers.rotation.z = side * -0.12;
    midFeathers.rotation.x = 0.22;
    wingGroup.add(midFeathers);

    const primaryTip = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.18, 0.64, 8)), owlWingTipMat);
    primaryTip.scale.set(0.55, 1, 1.15);
    primaryTip.rotation.x = Math.PI - 0.36;
    primaryTip.rotation.z = side * 0.16;
    primaryTip.position.set(side * 0.02, -0.72, -0.18);
    primaryTip.castShadow = true;
    wingGroup.add(primaryTip);
  };
  buildFoldedOwlWing(leftArm, -1);
  buildFoldedOwlWing(rightArm, 1);
  body.add(leftArm, rightArm);

  // 4. Uncanny Round Wide-Eyed Domestic Cat Head with Small Folded Ears & Piercing Deadpan Stare!
  head.position.set(0, 2.18, 0.12);

  const catCranium = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.47, 22, 20)), catFurMat);
  catCranium.scale.set(1.12, 0.96, 0.98);
  catCranium.castShadow = true;
  head.add(catCranium);

  // Chubby uncanny cat cheek jowls & deadpan muzzle pads
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.22, 12, 10)), catFurMat);
    cheek.position.set(side * 0.26, -0.11, 0.22);
    cheek.scale.set(1.1, 0.85, 0.85);
    head.add(cheek);

    const muzzlePad = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.115, 10, 10)), owlBreastMat);
    muzzlePad.position.set(side * 0.088, -0.13, 0.42);
    muzzlePad.scale.set(1.05, 0.82, 0.68);
    head.add(muzzlePad);

    // Small folded/flattened uncanny triangular cat ears!
    const earGroup = new THREE.Group();
    earGroup.position.set(side * 0.36, 0.33, -0.02);
    earGroup.rotation.z = side * -0.68;
    earGroup.rotation.x = 0.26;

    const outerEar = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.16, 0.28, 4)), owlBrownMat);
    outerEar.rotation.y = Math.PI * 0.25;
    outerEar.scale.set(1, 1, 0.58);
    outerEar.castShadow = true;
    earGroup.add(outerEar);

    const innerEar = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.1, 0.2, 4)), earPinkMat);
    innerEar.rotation.y = Math.PI * 0.25;
    innerEar.scale.set(1, 1, 0.4);
    innerEar.position.set(0, -0.02, 0.045);
    earGroup.add(innerEar);

    head.add(earGroup);

    // Oversized wide-open deadpan cat eyes!
    const eyeRim = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.135, 0.02, 8, 22)), pupilDarkMat);
    eyeRim.position.set(side * 0.195, 0.05, 0.41);
    eyeRim.rotation.y = side * 0.22;
    head.add(eyeRim);

    const iris = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.132, 16, 14)), catEyeMat);
    iris.position.set(side * 0.195, 0.05, 0.39);
    iris.scale.set(1, 1.04, 0.58);
    iris.rotation.y = side * 0.22;
    head.add(iris);

    const slitPupil = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.036, 0.17, 0.04)), pupilDarkMat);
    slitPupil.position.set(side * 0.198, 0.05, 0.455);
    slitPupil.rotation.y = side * 0.22;
    head.add(slitPupil);

    const catchlight = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.024, 8, 8)), catchlightMat);
    catchlight.position.set(side * 0.195 - 0.04, 0.1, 0.47);
    head.add(catchlight);

    // Flat deadpan half-lidded upper brow crease for extra uncanny stare
    const deadpanLid = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.27, 0.038, 0.09)), owlBrownMat);
    deadpanLid.position.set(side * 0.195, 0.185, 0.42);
    deadpanLid.rotation.y = side * 0.22;
    head.add(deadpanLid);

    // 3 fine cat whiskers per side
    for (let w = -1; w <= 1; w += 1) {
      const whisker = new THREE.Mesh(
        res.geo(new THREE.CylinderGeometry(0.006, 0.004, 0.34, 5)),
        catchlightMat,
      );
      whisker.rotation.z = side * (Math.PI * 0.5 + w * 0.14);
      whisker.rotation.y = side * -0.22;
      whisker.position.set(side * 0.31, -0.12 + w * 0.035, 0.4);
      head.add(whisker);
    }
  }

  // Tiny muted-pink triangular cat nose & flat deadpan chin line
  const catNose = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.055, 0.065, 3)), earPinkMat);
  catNose.rotation.x = Math.PI;
  catNose.rotation.y = Math.PI;
  catNose.position.set(0, -0.065, 0.475);
  head.add(catNose);

  const deadpanMouth = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.14, 0.018, 0.03)), pupilDarkMat);
  deadpanMouth.position.set(0, -0.19, 0.445);
  head.add(deadpanMouth);

  body.add(head);

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [bioRing],
    satellites: [],
    coreMaterials: [bioEmeraldMat, catEyeMat],
    bodyMaterials: [owlBreastMat, owlBrownMat, catFurMat, barkMat, labSlateMat],
    headHeight: 2.78 * scale,
    centerHeight: 1.48 * scale,
    idleStyle: 'owl_perch',
  };
}

function buildCvsConstruct(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const metalPbr = getPbrMaterialTextures('brushed_metal');
  const masonryPbr = getPbrMaterialTextures('sandstone_masonry');

  const receiptMat = res.mat(
    new THREE.MeshStandardMaterial({
      map: getReceiptTexture(),
      normalMap: masonryPbr.normalMap,
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughnessMap: masonryPbr.roughnessMap,
      roughness: 0.72,
      metalness: 0.05,
      envMapIntensity: 1.0,
      side: THREE.DoubleSide,
    }),
  );
  const kioskMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x282d36,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.3,
      metalness: 0.82,
      clearcoat: 0.55,
      envMapIntensity: 1.6,
    }),
  );
  const laserMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xff1e38,
      emissive: 0xff0022,
      emissiveIntensity: 3.05,
      roughness: 0.12,
    }),
  );

  // Tall absurd floating barcode / receipt pillar monolith
  const pillar = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.76, 2.15, 0.42)), receiptMat);
  pillar.position.set(0, 1.42, 0);
  pillar.castShadow = true;
  body.add(pillar);

  const dispenserBase = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.94, 0.28, 0.58)), kioskMat);
  dispenserBase.position.set(0, 0.38, 0);
  dispenserBase.castShadow = true;
  body.add(dispenserBase);

  // Retail scanner turret head with blinking red barcode laser
  head.position.set(0, 2.66, 0.05);
  const scannerHousing = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.88, 0.46, 0.56)), kioskMat);
  scannerHousing.castShadow = true;
  head.add(scannerHousing);

  const laserBar = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.74, 0.11, 0.08)), laserMat);
  laserBar.position.set(0, 0, 0.28);
  head.add(laserBar);
  body.add(head);

  // Spiralling thermal-receipt scroll ribbons flanking the construct
  const buildReceiptRibbon = (armGroup: THREE.Group, side: number): void => {
    armGroup.position.set(side * 0.62, 2.1, 0.08);
    for (let seg = 0; seg < 3; seg += 1) {
      const strip = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.46, 0.62, 0.04)), receiptMat);
      strip.position.set(side * (0.22 + seg * 0.12), -seg * 0.54, seg * 0.12);
      strip.rotation.z = side * (-0.22 + seg * 0.14);
      strip.rotation.y = side * 0.28;
      strip.castShadow = true;
      armGroup.add(strip);
    }
  };
  buildReceiptRibbon(leftArm, -1);
  buildReceiptRibbon(rightArm, 1);
  body.add(leftArm, rightArm);

  const scanRing = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.82, 0.025, 8, 32)), laserMat);
  scanRing.rotation.x = Math.PI * 0.5;
  scanRing.position.y = 1.4;
  body.add(scanRing);

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [scanRing],
    satellites: [],
    coreMaterials: [laserMat],
    bodyMaterials: [receiptMat, kioskMat],
    headHeight: 3.05 * scale,
    centerHeight: 1.55 * scale,
    idleStyle: 'hover_spin',
  };
}

function buildTribunalDrone(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const metalPbr = getPbrMaterialTextures('brushed_metal');
  const slatePbr = getPbrMaterialTextures('wet_slate_steel');

  const brassMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xd9a93c,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.2,
      metalness: 0.92,
      clearcoat: 0.62,
      envMapIntensity: 1.9,
    }),
  );
  const darkSlateMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1e2330,
      normalMap: slatePbr.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: slatePbr.roughnessMap,
      roughness: 0.28,
      metalness: 0.86,
      clearcoat: 0.58,
      envMapIntensity: 1.65,
    }),
  );
  const opticMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xff2e4c,
      emissive: 0xe11d48,
      emissiveIntensity: 2.85,
      roughness: 0.12,
    }),
  );

  // Floating brass sentinel chassis
  const hull = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.56, 16, 14)), darkSlateMat);
  hull.position.y = 1.58;
  hull.scale.set(1.1, 0.92, 0.95);
  hull.castShadow = true;
  body.add(hull);

  const crestBar = new THREE.Mesh(res.geo(new THREE.BoxGeometry(1.75, 0.11, 0.14)), brassMat);
  crestBar.position.y = 1.98;
  crestBar.castShadow = true;
  body.add(crestBar);

  // Glowing crimson cyclops optic
  head.position.set(0, 1.58, 0.46);
  const bezel = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.24, 0.05, 10, 24)), brassMat);
  head.add(bezel);
  const lens = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.19, 12, 12)), opticMat);
  head.add(lens);
  body.add(head);

  // Left arm: golden scale pan
  leftArm.position.set(-0.84, 1.95, 0.08);
  const chain = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.025, 0.025, 0.65, 6)), brassMat);
  chain.position.y = -0.32;
  leftArm.add(chain);
  const scalePan = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.32, 0.18, 0.12, 14)), brassMat);
  scalePan.position.y = -0.66;
  scalePan.castShadow = true;
  leftArm.add(scalePan);

  // Right arm: ceremonial judge's gavel
  rightArm.position.set(0.84, 1.72, 0.15);
  const gavelHandle = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.05, 0.05, 0.78, 8)), brassMat);
  gavelHandle.position.set(0.12, -0.25, 0.18);
  gavelHandle.rotation.x = 0.45;
  rightArm.add(gavelHandle);
  const gavelHead = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.18, 0.18, 0.52, 12)), darkSlateMat);
  gavelHead.rotation.z = Math.PI * 0.5;
  gavelHead.position.set(0.12, -0.56, 0.36);
  gavelHead.castShadow = true;
  rightArm.add(gavelHead);

  body.add(leftArm, rightArm);

  const halo = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.42, 0.035, 8, 28)), brassMat);
  halo.rotation.x = Math.PI * 0.5;
  halo.position.y = 2.28;
  body.add(halo);

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [halo],
    satellites: [],
    coreMaterials: [opticMat],
    bodyMaterials: [brassMat, darkSlateMat],
    headHeight: 2.52 * scale,
    centerHeight: 1.58 * scale,
    idleStyle: 'hover_spin',
  };
}

function buildBronzeSlime(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  // Iconic DQ teardrop silhouette via LatheGeometry
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.56, 0.02),
    new THREE.Vector2(0.76, 0.24),
    new THREE.Vector2(0.74, 0.54),
    new THREE.Vector2(0.52, 0.84),
    new THREE.Vector2(0.24, 1.12),
    new THREE.Vector2(0.09, 1.42),
    new THREE.Vector2(0.0, 1.58),
  ];
  const metalPbr = getPbrMaterialTextures('brushed_metal');
  const bronzeMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xd68536,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.2, 0.2),
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.14,
      metalness: 0.92,
      clearcoat: 0.95,
      clearcoatRoughness: 0.06,
      envMapIntensity: 2.05,
    }),
  );
  enhanceMaterialSssFresnel(bronzeMat, {
    sssColor: 0xf5b864,
    sssStrength: 0.34,
    sssPower: 2.8,
    fresnelColor: 0xffe6b3,
    fresnelStrength: 0.22,
    fresnelPower: 3.4,
  });
  const eyeWhiteMat = res.mat(
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.14, clearcoat: 0.9 }),
  );
  const pupilMat = res.mat(
    new THREE.MeshPhysicalMaterial({ color: 0x141418, roughness: 0.14, clearcoat: 0.9 }),
  );
  const smileMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xff5a36,
      emissive: 0x991b1b,
      emissiveIntensity: 1.35,
      roughness: 0.3,
    }),
  );

  const droplet = new THREE.Mesh(res.geo(new THREE.LatheGeometry(points, 28)), bronzeMat);
  droplet.castShadow = true;
  droplet.receiveShadow = true;
  head.add(droplet);

  for (const side of [-1, 1]) {
    const sclera = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.145, 14, 12)), eyeWhiteMat);
    sclera.position.set(side * 0.23, 0.56, 0.64);
    sclera.scale.set(1, 1.08, 0.55);
    head.add(sclera);

    const pupil = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.07, 10, 10)), pupilMat);
    pupil.position.set(side * 0.22, 0.56, 0.72);
    head.add(pupil);
  }

  const smile = new THREE.Mesh(
    res.geo(new THREE.TorusGeometry(0.2, 0.032, 8, 18, Math.PI * 0.85)),
    smileMat,
  );
  smile.position.set(0, 0.42, 0.68);
  smile.rotation.z = Math.PI * 1.075;
  head.add(smile);

  body.add(head, leftArm, rightArm);
  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [],
    satellites: [],
    coreMaterials: [smileMat],
    bodyMaterials: [bronzeMat],
    headHeight: 1.72 * scale,
    centerHeight: 0.68 * scale,
    idleStyle: 'slime',
  };
}

function buildDoomscrollWisp(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const obsPbr = getPbrMaterialTextures('obsidian_gold');

  const chassisMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x161426,
      normalMap: obsPbr.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: obsPbr.roughnessMap,
      roughness: 0.16,
      metalness: 0.9,
      clearcoat: 0.94,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.85,
    }),
  );
  const screenMat = res.mat(
    new THREE.MeshStandardMaterial({
      map: getFeedTexture(),
      emissive: 0x7c3aed,
      emissiveMap: getFeedTexture(),
      emissiveIntensity: 1.95,
      roughness: 0.12,
    }),
  );
  const badgeMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xe11d48,
      emissiveIntensity: 2.55,
      roughness: 0.22,
    }),
  );

  // Floating glowing phone-shard monolith + spectral wisp tail
  head.position.set(0, 1.56, 0);
  const phoneSlab = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.76, 1.38, 0.12)), chassisMat);
  phoneSlab.rotation.z = -0.08;
  phoneSlab.castShadow = true;
  head.add(phoneSlab);

  const screenPlane = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(0.66, 1.24)), screenMat);
  screenPlane.position.z = 0.065;
  screenPlane.rotation.z = -0.08;
  head.add(screenPlane);

  const tailCone = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.28, 0.72, 8)), badgeMat);
  tailCone.rotation.x = Math.PI;
  tailCone.position.y = -0.96;
  head.add(tailCone);
  body.add(head, leftArm, rightArm);

  // Orbiting notification cubes
  const satellites: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i += 1) {
    const cube = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.2, 0.2, 0.2)), badgeMat);
    const a = (i / 4) * Math.PI * 2;
    cube.position.set(Math.cos(a) * 0.92, 1.5 + (i % 2 === 0 ? 0.22 : -0.22), Math.sin(a) * 0.92);
    cube.castShadow = true;
    body.add(cube);
    satellites.push(cube);
  }

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [],
    satellites,
    coreMaterials: [badgeMat, screenMat],
    bodyMaterials: [chassisMat],
    headHeight: 2.45 * scale,
    centerHeight: 1.52 * scale,
    idleStyle: 'hover_spin',
  };
}

function buildSpiteImp(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const obsPbr = getPbrMaterialTextures('obsidian_gold');

  const crimsonMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x8f153b,
      normalMap: obsPbr.normalMap,
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughnessMap: obsPbr.roughnessMap,
      roughness: 0.36,
      metalness: 0.48,
      clearcoat: 0.65,
      clearcoatRoughness: 0.2,
      envMapIntensity: 1.5,
    }),
  );
  const hornMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xfb7185,
      emissive: 0xff2a00,
      emissiveIntensity: 2.75,
      roughness: 0.18,
    }),
  );

  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.16, 0.56, 6)), crimsonMat);
    leg.rotation.x = Math.PI;
    leg.position.set(side * 0.26, 0.28, 0);
    leg.castShadow = true;
    body.add(leg);
  }

  const torso = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.46, 0)), crimsonMat);
  torso.position.y = 0.86;
  torso.scale.set(1.05, 1.2, 0.85);
  torso.castShadow = true;
  body.add(torso);

  // Back spikes
  for (let i = 0; i < 3; i += 1) {
    const spike = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.09, 0.34, 5)), hornMat);
    spike.rotation.x = -0.9;
    spike.position.set(0, 0.72 + i * 0.22, -0.36);
    body.add(spike);
  }

  head.position.set(0, 1.44, 0.08);
  const skull = new THREE.Mesh(res.geo(new THREE.DodecahedronGeometry(0.34, 0)), crimsonMat);
  skull.castShadow = true;
  head.add(skull);

  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.11, 0.52, 6)), hornMat);
    horn.position.set(side * 0.25, 0.36, 0);
    horn.rotation.z = side * -0.45;
    horn.rotation.x = 0.2;
    head.add(horn);

    const eye = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.12, 0.055, 0.06)), hornMat);
    eye.position.set(side * 0.13, 0.04, 0.31);
    eye.rotation.z = side * -0.26;
    head.add(eye);
  }
  body.add(head);

  const buildImpArm = (armGroup: THREE.Group, side: number): void => {
    armGroup.position.set(side * 0.52, 1.05, 0.08);
    const clawArm = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.14, 0.62, 5)), crimsonMat);
    clawArm.rotation.z = side * 0.65;
    clawArm.rotation.x = 1.1;
    clawArm.position.set(side * 0.18, -0.14, 0.2);
    clawArm.castShadow = true;
    armGroup.add(clawArm);

    const talon = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.08, 0.26, 4)), hornMat);
    talon.rotation.x = 1.4;
    talon.position.set(side * 0.28, -0.24, 0.46);
    armGroup.add(talon);
  };
  buildImpArm(leftArm, -1);
  buildImpArm(rightArm, 1);
  body.add(leftArm, rightArm);

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [],
    satellites: [],
    coreMaterials: [hornMat],
    bodyMaterials: [crimsonMat],
    headHeight: 2.02 * scale,
    centerHeight: 1.02 * scale,
    idleStyle: 'imp',
  };
}

function buildDebateChimera(res: ResourceTracker, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const woodPbr = getPbrMaterialTextures('dark_wood');
  const metalPbr = getPbrMaterialTextures('brushed_metal');

  const tracksuitMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x172033,
      normalMap: woodPbr.normalMap,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: woodPbr.roughnessMap,
      roughness: 0.6,
      metalness: 0.14,
      envMapIntensity: 1.15,
    }),
  );
  const stripeWhiteMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.34,
      metalness: 0.08,
      envMapIntensity: 1.1,
    }),
  );
  const tieMat = res.mat(
    new THREE.MeshStandardMaterial({
      map: getJobstTieTexture(),
      roughness: 0.38,
      metalness: 0.14,
      envMapIntensity: 1.2,
    }),
  );
  const skinMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xf1c5a4,
      roughness: 0.52,
      metalness: 0.04,
      envMapIntensity: 0.88,
    }),
  );
  const brownHairMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x4a2e1b,
      normalMap: woodPbr.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.65,
    }),
  );
  const blueHairMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.55,
      roughness: 0.38,
      envMapIntensity: 1.25,
    }),
  );
  const beardMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x241710,
      roughness: 0.78,
    }),
  );
  const headsetMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x111318,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.28,
      metalness: 0.82,
      envMapIntensity: 1.6,
    }),
  );
  const headsetLedMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x06b6d4,
      emissiveIntensity: 2.45,
      roughness: 0.18,
    }),
  );
  const boxingGloveMat = res.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      emissive: 0x450a0a,
      emissiveIntensity: 0.38,
      normalMap: woodPbr.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: 0.15,
      metalness: 0.12,
      clearcoat: 0.96,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.75,
    }),
  );
  const goldTrimMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 1.05,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.2,
      metalness: 0.9,
      envMapIntensity: 1.85,
    }),
  );
  const eyeWhiteMat = res.mat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 }));
  const pupilMat = res.mat(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.2 }));
  const plaqueTex = getSpeedrunPlaqueTexture();
  const plaqueMat = res.mat(
    new THREE.MeshStandardMaterial({
      map: plaqueTex,
      emissive: 0x38bdf8,
      emissiveMap: plaqueTex,
      emissiveIntensity: 1.85,
      transparent: true,
      opacity: 0.95,
      roughness: 0.15,
      side: THREE.DoubleSide,
    }),
  );

  // Pint-sized Hasbulla athletic sneakers & compact tracksuit legs with white side stripes
  for (const side of [-1, 1]) {
    const sneakerSole = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.28, 0.1, 0.44)),
      stripeWhiteMat,
    );
    sneakerSole.position.set(side * 0.25, 0.05, 0.06);
    sneakerSole.castShadow = true;
    body.add(sneakerSole);

    const sneakerUpper = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.26, 0.14, 0.38)),
      headsetMat,
    );
    sneakerUpper.position.set(side * 0.25, 0.15, 0.04);
    sneakerUpper.castShadow = true;
    body.add(sneakerUpper);

    const leg = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(0.14, 0.13, 0.46, 12)),
      tracksuitMat,
    );
    leg.position.set(side * 0.25, 0.41, 0);
    leg.rotation.z = side * -0.05;
    leg.castShadow = true;
    body.add(leg);

    const legStripe = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.035, 0.44, 0.07)),
      stripeWhiteMat,
    );
    legStripe.position.set(side * 0.38, 0.41, 0);
    body.add(legStripe);
  }

  // Compact pint-sized Hasbulla tracksuit waist & jacket torso
  const hips = new THREE.Mesh(
    res.geo(new THREE.CylinderGeometry(0.37, 0.34, 0.22, 14)),
    tracksuitMat,
  );
  hips.position.set(0, 0.68, 0);
  hips.castShadow = true;
  body.add(hips);

  const torso = new THREE.Mesh(
    res.geo(new THREE.CylinderGeometry(0.41, 0.37, 0.62, 16)),
    tracksuitMat,
  );
  torso.position.set(0, 1.04, 0.01);
  torso.scale.set(1.06, 1, 0.88);
  torso.castShadow = true;
  body.add(torso);

  // Tracksuit chest side zipper lapels
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.12, 0.48, 0.08)),
      tracksuitMat,
    );
    lapel.position.set(side * 0.18, 1.08, 0.33);
    lapel.rotation.z = side * -0.22;
    body.add(lapel);

    const shoulderStripe = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.16, 0.045, 0.12)),
      stripeWhiteMat,
    );
    shoulderStripe.position.set(side * 0.36, 1.33, 0.02);
    body.add(shoulderStripe);
  }

  // Karl Jobst's crisp white collared dress shirt + navy/red striped tie peeking out!
  const shirtBib = new THREE.Mesh(
    res.geo(new THREE.BoxGeometry(0.28, 0.44, 0.07)),
    stripeWhiteMat,
  );
  shirtBib.position.set(0, 1.12, 0.34);
  body.add(shirtBib);

  for (const side of [-1, 1]) {
    const shirtCollar = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.14, 0.1, 0.08)),
      stripeWhiteMat,
    );
    shirtCollar.position.set(side * 0.09, 1.34, 0.36);
    shirtCollar.rotation.z = side * -0.42;
    body.add(shirtCollar);
  }

  const tieKnot = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.085, 0.085, 0.075)), tieMat);
  tieKnot.position.set(0, 1.29, 0.39);
  body.add(tieKnot);

  const tieBlade = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.105, 0.34, 0.065)), tieMat);
  tieBlade.position.set(0, 1.1, 0.39);
  body.add(tieBlade);

  const tieTip = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.074, 0.09, 4)), tieMat);
  tieTip.rotation.x = Math.PI;
  tieTip.rotation.y = Math.PI * 0.25;
  tieTip.position.set(0, 0.9, 0.39);
  body.add(tieTip);

  // Proportionally larger expressive head: Destiny hair/blue streaks + goatee + gaming headset
  head.position.set(0, 1.66, 0.05);

  const neck = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.14, 0.16, 0.16, 12)), skinMat);
  neck.position.y = -0.26;
  head.add(neck);

  const cranium = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.35, 20, 18)), skinMat);
  cranium.scale.set(1.02, 1.06, 0.98);
  cranium.castShadow = true;
  head.add(cranium);

  for (const side of [-1, 1]) {
    // Expressive intense debate eyes & angled brows
    const sclera = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.062, 12, 10)), eyeWhiteMat);
    sclera.position.set(side * 0.125, 0.04, 0.31);
    sclera.scale.set(1.1, 0.95, 0.55);
    head.add(sclera);

    const pupil = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.032, 10, 10)), pupilMat);
    pupil.position.set(side * 0.12, 0.04, 0.345);
    head.add(pupil);

    const brow = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.125, 0.032, 0.045)), beardMat);
    brow.position.set(side * 0.13, 0.125, 0.32);
    brow.rotation.z = side * (side < 0 ? 0.22 : -0.14);
    head.add(brow);
  }

  const nose = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.042, 0.11, 8)), skinMat);
  nose.rotation.x = Math.PI * 0.45;
  nose.position.set(0, -0.01, 0.36);
  head.add(nose);

  // Destiny's neat dark goatee (mustache + side connectors + chin beard + debate smirk)
  const mustache = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.21, 0.046, 0.065)), beardMat);
  mustache.position.set(0, -0.095, 0.325);
  head.add(mustache);

  const chinBeard = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.2, 0.11, 0.09)), beardMat);
  chinBeard.position.set(0, -0.22, 0.295);
  head.add(chinBeard);

  for (const side of [-1, 1]) {
    const beardSide = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.042, 0.13, 0.065)), beardMat);
    beardSide.position.set(side * 0.092, -0.155, 0.315);
    head.add(beardSide);
  }

  const smirkMouth = new THREE.Mesh(
    res.geo(new THREE.BoxGeometry(0.11, 0.035, 0.04)),
    stripeWhiteMat,
  );
  smirkMouth.position.set(0.01, -0.145, 0.332);
  smirkMouth.rotation.z = 0.08;
  head.add(smirkMouth);

  // Destiny's swept brown hair base + electric blue-streaked hair tufts!
  const hairCap = new THREE.Mesh(
    res.geo(new THREE.SphereGeometry(0.368, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    brownHairMat,
  );
  hairCap.position.set(0, 0.03, -0.02);
  hairCap.rotation.x = -0.16;
  hairCap.castShadow = true;
  head.add(hairCap);

  const brownTuft = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.14, 0.36, 8)), brownHairMat);
  brownTuft.position.set(-0.08, 0.36, 0.14);
  brownTuft.rotation.z = -0.78;
  brownTuft.rotation.x = 0.32;
  head.add(brownTuft);

  const blueStreakMain = new THREE.Mesh(
    res.geo(new THREE.ConeGeometry(0.125, 0.42, 8)),
    blueHairMat,
  );
  blueStreakMain.position.set(0.09, 0.38, 0.18);
  blueStreakMain.rotation.z = -0.92;
  blueStreakMain.rotation.x = 0.42;
  head.add(blueStreakMain);

  const blueStreakSide = new THREE.Mesh(
    res.geo(new THREE.ConeGeometry(0.095, 0.32, 8)),
    blueHairMat,
  );
  blueStreakSide.position.set(0.2, 0.31, 0.12);
  blueStreakSide.rotation.z = -1.12;
  blueStreakSide.rotation.x = 0.35;
  head.add(blueStreakSide);

  // Black pro-streamer gaming headset + glowing LED ring + curved boom mic!
  const headband = new THREE.Mesh(
    res.geo(new THREE.TorusGeometry(0.385, 0.036, 10, 24, Math.PI * 1.05)),
    headsetMat,
  );
  headband.rotation.z = -0.025 * Math.PI;
  headband.position.set(0, 0.03, -0.01);
  head.add(headband);

  for (const side of [-1, 1]) {
    const earcup = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(0.145, 0.145, 0.11, 16)),
      headsetMat,
    );
    earcup.rotation.z = Math.PI * 0.5;
    earcup.position.set(side * 0.38, 0.01, -0.01);
    earcup.castShadow = true;
    head.add(earcup);

    const earLed = new THREE.Mesh(
      res.geo(new THREE.TorusGeometry(0.115, 0.016, 8, 20)),
      headsetLedMat,
    );
    earLed.rotation.y = Math.PI * 0.5;
    earLed.position.set(side * 0.436, 0.01, -0.01);
    head.add(earLed);
  }

  // Boom microphone arm sweeping from left earcup to front of mouth
  const boomArm = new THREE.Mesh(
    res.geo(new THREE.TorusGeometry(0.33, 0.016, 8, 16, Math.PI * 0.52)),
    headsetMat,
  );
  boomArm.rotation.x = Math.PI * 0.5 + 0.25;
  boomArm.rotation.z = Math.PI * 0.96;
  boomArm.position.set(-0.07, -0.1, 0.04);
  head.add(boomArm);

  const micFoam = new THREE.Mesh(
    res.geo(new THREE.SphereGeometry(0.046, 10, 10)),
    headsetMat,
  );
  micFoam.scale.set(1.35, 0.95, 0.95);
  micFoam.position.set(-0.07, -0.16, 0.37);
  head.add(micFoam);

  body.add(head);

  // Oversized glossy Red Boxing Gloves on compact tracksuit arms!
  const buildBoxerArm = (armGroup: THREE.Group, side: number, isLead: boolean): void => {
    armGroup.position.set(side * 0.46, 1.24, 0.06);

    const upperSleeve = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(0.115, 0.105, 0.34, 12)),
      tracksuitMat,
    );
    upperSleeve.position.set(side * 0.06, -0.14, 0.08);
    upperSleeve.rotation.x = -0.45;
    upperSleeve.rotation.z = side * -0.22;
    upperSleeve.castShadow = true;
    armGroup.add(upperSleeve);

    const forearmSleeve = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(0.105, 0.11, 0.3, 12)),
      tracksuitMat,
    );
    forearmSleeve.position.set(side * 0.02, -0.22, 0.26);
    forearmSleeve.rotation.x = -1.25;
    forearmSleeve.rotation.y = side * -0.24;
    forearmSleeve.castShadow = true;
    armGroup.add(forearmSleeve);

    const wristCuff = new THREE.Mesh(
      res.geo(new THREE.CylinderGeometry(0.145, 0.135, 0.14, 14)),
      stripeWhiteMat,
    );
    wristCuff.position.set(-side * 0.03, -0.14, isLead ? 0.44 : 0.38);
    wristCuff.rotation.x = -1.18;
    wristCuff.castShadow = true;
    armGroup.add(wristCuff);

    const cuffPatch = new THREE.Mesh(
      res.geo(new THREE.BoxGeometry(0.11, 0.05, 0.04)),
      goldTrimMat,
    );
    cuffPatch.position.set(-side * 0.03, -0.09, isLead ? 0.48 : 0.42);
    armGroup.add(cuffPatch);

    // Comically oversized red boxing glove dome + tucked thumb bolster!
    const gloveMain = new THREE.Mesh(
      res.geo(new THREE.SphereGeometry(0.285, 18, 16)),
      boxingGloveMat,
    );
    gloveMain.scale.set(0.96, 1.04, 1.18);
    gloveMain.position.set(-side * 0.06, -0.04, isLead ? 0.64 : 0.56);
    gloveMain.castShadow = true;
    armGroup.add(gloveMain);

    const gloveThumb = new THREE.Mesh(
      res.geo(new THREE.SphereGeometry(0.125, 12, 10)),
      boxingGloveMat,
    );
    gloveThumb.scale.set(0.85, 1.25, 0.95);
    gloveThumb.position.set(-side * 0.22, 0.02, isLead ? 0.58 : 0.5);
    gloveThumb.castShadow = true;
    armGroup.add(gloveThumb);
  };
  buildBoxerArm(leftArm, -1, true);
  buildBoxerArm(rightArm, 1, false);
  body.add(leftArm, rightArm);

  // Karl Jobst's floating glowing holographic "0:53 LEGEND" speedrun split-timer plaque!
  const plaqueGroup = new THREE.Group();
  plaqueGroup.position.set(0.92, 1.64, 0.22);
  plaqueGroup.rotation.y = -0.26;

  const plaquePlane = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(0.86, 0.48)), plaqueMat);
  plaqueGroup.add(plaquePlane);

  const plaqueBorder = new THREE.Mesh(
    res.geo(new THREE.BoxGeometry(0.9, 0.52, 0.025)),
    headsetLedMat,
  );
  plaqueBorder.position.z = -0.018;
  plaqueGroup.add(plaqueBorder);

  body.add(plaqueGroup);

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [plaqueGroup],
    satellites: [],
    coreMaterials: [headsetLedMat, plaqueMat],
    bodyMaterials: [tracksuitMat, boxingGloveMat, skinMat],
    headHeight: 2.22 * scale,
    centerHeight: 1.12 * scale,
    idleStyle: 'boxer',
  };
}

function buildHumanoidSentinel(res: ResourceTracker, color: number, scale: number): ArticulatedParts {
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const metalPbr = getPbrMaterialTextures('brushed_metal');
  const armorMat = res.mat(
    new THREE.MeshStandardMaterial({
      color,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.28,
      metalness: 0.82,
      envMapIntensity: 1.65,
    }),
  );
  const visorMat = res.mat(
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: color,
      emissiveIntensity: 2.25,
      roughness: 0.18,
    }),
  );

  const torso = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.45, 0.34, 1.2, 8)), armorMat);
  torso.position.y = 1.2;
  torso.castShadow = true;
  body.add(torso);

  head.position.set(0, 2.05, 0);
  const helm = new THREE.Mesh(res.geo(new THREE.OctahedronGeometry(0.32, 1)), armorMat);
  head.add(helm);
  const visor = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.38, 0.09, 0.12)), visorMat);
  visor.position.z = 0.26;
  head.add(visor);
  body.add(head, leftArm, rightArm);

  body.scale.setScalar(scale);
  return {
    body,
    head,
    leftArm,
    rightArm,
    rings: [],
    satellites: [],
    coreMaterials: [visorMat],
    bodyMaterials: [armorMat],
    headHeight: 2.5 * scale,
    centerHeight: 1.3 * scale,
    idleStyle: 'heavy',
  };
}

function buildProceduralParts(
  modelId: EnemyId,
  color: number,
  isBoss: boolean,
  res: ResourceTracker,
): ArticulatedParts {
  const bossScale = isBoss ? 1.22 : 1.0;
  switch (modelId) {
    case 'brick_golem':
      return buildBrickGolem(res, bossScale);
    case 'iron_ivan':
      return buildIronIvan(res, bossScale);
    case 'fandom_amalgam':
      return buildFandomAmalgam(res, bossScale);
    case 'debate_chimera':
      return buildDebateChimera(res, bossScale);
    case 'moral_vector':
      return buildMoralVector(res, isBoss ? 1.18 : 1.0);
    case 'bio_homunculus':
      return buildBioHomunculus(res, bossScale);
    case 'cvs_construct':
      return buildCvsConstruct(res, bossScale);
    case 'tribunal_drone':
      return buildTribunalDrone(res, bossScale);
    case 'bronze_slime':
      return buildBronzeSlime(res, bossScale);
    case 'doomscroll_wisp':
      return buildDoomscrollWisp(res, bossScale);
    case 'spite_imp':
      return buildSpiteImp(res, bossScale);
    case 'zach':
    case 'ben':
    case 'tom':
    case 'josh':
    case 'izzy':
    case 'noah':
    case 'alex':
    case 'kent':
    case 'siegel':
    case 'ethan_major':
    case 'ethan_maione':
    case 'steven':
    case 'ayako':
    case 'max':
      return buildHumanoidSentinel(res, color, bossScale);
    default:
      return assertNever(modelId);
  }
}

export function createModelRig(spec: ModelMeshSpec, isBoss: boolean): ModelRig {
  const res = new ResourceTracker();
  const root = new THREE.Group();
  const visualHolder = new THREE.Group();
  root.add(visualHolder);

  const parts = buildProceduralParts(spec.modelId, spec.color, isBoss, res);
  visualHolder.add(parts.body);

  // Dual-layer grounded contact shadow (tight core umbra + soft ambient occlusion penumbra) + status glow ring
  const shadowScale = isBoss ? 1.24 : 1.02;
  const umbraDisc = addContactShadow(
    root,
    0,
    0.02,
    shadowScale * 0.82,
    0.8,
    (m) => res.mat(m),
    0.017,
    shadowScale * 0.74,
  );
  const penumbraDisc = addContactShadow(
    root,
    0.06 * shadowScale,
    -0.04 * shadowScale,
    shadowScale * 1.56,
    0.5,
    (m) => res.mat(m),
    0.012,
    shadowScale * 1.38,
  );
  const umbraMat =
    umbraDisc.material instanceof THREE.MeshBasicMaterial
      ? umbraDisc.material
      : res.mat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8 }));
  const penumbraMat =
    penumbraDisc.material instanceof THREE.MeshBasicMaterial
      ? penumbraDisc.material
      : res.mat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 }));

  const statusRingMat = res.mat(
    new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const statusRing = new THREE.Mesh(res.geo(new THREE.RingGeometry(0.95, 1.18, 32)), statusRingMat);
  statusRing.rotation.x = -Math.PI * 0.5;
  statusRing.position.y = 0.03;
  root.add(statusRing);

  const statusIndicators = createStatusIndicators(
    isBoss ? 1.18 : 1.0,
    parts.centerHeight,
    parts.headHeight,
  );
  root.add(statusIndicators.group);

  const homePos = new THREE.Vector3();
  let homeFacing = 0;
  let alive = true;
  let phase: 1 | 2 = 1;
  let activeAnim: UnitRigAnim = 'idle';
  let animTimer = 0;
  let animDuration = 0.45;
  const lungeTarget = new THREE.Vector3();
  let hasStatus = false;
  const phaseOffset = Math.random() * Math.PI * 2;
  let glbVisual: THREE.Group | null = null;
  let disposed = false;

  // Attempt asynchronous optional .glb hot-swap if present
  requestOptionalGlb(spec.glbPath, (template) => {
    if (disposed) return;
    const cloned = template.clone(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    box.getSize(size);
    const height = Math.max(size.y, 0.01);
    const normScale = (parts.headHeight * 0.92) / height;
    cloned.scale.setScalar(normScale);
    const scaledBox = new THREE.Box3().setFromObject(cloned);
    cloned.position.y -= scaledBox.min.y;
    cloned.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    visualHolder.remove(parts.body);
    visualHolder.add(cloned);
    glbVisual = cloned;
  });

  const baseCoreColors = parts.coreMaterials.map((m) => m.emissive.getHex());

  const rig: ModelRig = {
    kind: 'model',
    root,
    headHeight: parts.headHeight,
    centerHeight: parts.centerHeight,

    setHome(position: THREE.Vector3, facingY: number): void {
      homePos.copy(position);
      homeFacing = facingY;
      if (activeAnim === 'idle') {
        root.position.copy(position);
        root.rotation.y = facingY;
      }
    },

    setStatuses(statuses: readonly ActiveStatus[]): void {
      statusIndicators.setStatuses(statuses);
      const first = statuses[0];
      if (first !== undefined) {
        hasStatus = true;
        statusRingMat.color.setHex(statusToColor(first.kind));
      } else {
        hasStatus = false;
        statusRingMat.opacity = 0;
      }
    },

    setAlive(nextAlive: boolean): void {
      alive = nextAlive;
      statusIndicators.setVisible(nextAlive);
      if (!alive && activeAnim !== 'ko') {
        activeAnim = 'ko';
        animTimer = 0.5;
        animDuration = 0.5;
      } else if (alive && activeAnim === 'ko') {
        activeAnim = 'idle';
        visualHolder.scale.setScalar(1);
        visualHolder.rotation.set(0, 0, 0);
        visualHolder.position.set(0, 0, 0);
      }
    },

    setPhase(nextPhase: 1 | 2): void {
      phase = nextPhase;
      for (let i = 0; i < parts.coreMaterials.length; i += 1) {
        const mat = parts.coreMaterials[i];
        if (mat !== undefined) {
          if (phase === 2) {
            mat.emissive.setHex(0xe11d48);
            mat.emissiveIntensity = 3.2;
          } else {
            mat.emissive.setHex(baseCoreColors[i] ?? 0xff4500);
            mat.emissiveIntensity = 2.2;
          }
        }
      }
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
          animDuration = 0.44;
          break;
        case 'cast':
          animDuration = 0.42;
          break;
        case 'hurt':
          animDuration = 0.34;
          break;
        case 'ko':
          animDuration = 0.55;
          alive = false;
          statusIndicators.setVisible(false);
          break;
        case 'phase_shift':
          animDuration = 0.58;
          break;
        default:
          assertNever(anim);
      }
    },

    tick(dt: number, elapsed: number): void {
      const t = elapsed + phaseOffset;

      // Idle procedural articulation
      switch (parts.idleStyle) {
        case 'heavy': {
          const breathe = Math.sin(t * 2.1);
          parts.body.position.y = Math.abs(breathe) * 0.04;
          parts.head.rotation.x = breathe * 0.05;
          parts.leftArm.rotation.x = Math.sin(t * 2.1 + 0.4) * 0.09;
          parts.rightArm.rotation.x = -Math.sin(t * 2.1 + 0.4) * 0.09;
          break;
        }
        case 'float_rings': {
          parts.body.position.y = Math.sin(t * 2.3) * 0.14;
          parts.head.rotation.y = t * 1.1;
          for (let i = 0; i < parts.rings.length; i += 1) {
            const r = parts.rings[i];
            if (r !== undefined) {
              const dir = i % 2 === 0 ? 1 : -1;
              r.rotation.x += dt * 1.1 * dir;
              r.rotation.y += dt * 1.45 * dir;
            }
          }
          for (let i = 0; i < parts.satellites.length; i += 1) {
            const s = parts.satellites[i];
            if (s !== undefined) {
              const angle = t * 1.7 + (i / Math.max(1, parts.satellites.length)) * Math.PI * 2;
              s.position.x = Math.cos(angle) * 0.38;
              s.position.z = Math.sin(angle) * 0.38;
            }
          }
          break;
        }
        case 'slime': {
          const bounce = Math.sin(t * 3.8);
          const stretch = 1 + bounce * 0.08;
          const squash = 1 - bounce * 0.055;
          parts.head.scale.set(squash, stretch, squash);
          parts.body.position.y = Math.max(0, bounce) * 0.08;
          break;
        }
        case 'hover_spin': {
          parts.body.position.y = Math.sin(t * 2.8) * 0.11;
          parts.head.rotation.y = Math.sin(t * 1.6) * 0.22;
          parts.leftArm.rotation.z = Math.sin(t * 3.1) * 0.08;
          parts.rightArm.rotation.z = -Math.sin(t * 3.1) * 0.08;
          for (const r of parts.rings) {
            r.rotation.z += dt * 2.2;
          }
          for (let i = 0; i < parts.satellites.length; i += 1) {
            const s = parts.satellites[i];
            if (s !== undefined) {
              const a = t * 2.4 + (i / Math.max(1, parts.satellites.length)) * Math.PI * 2;
              s.position.x = Math.cos(a) * 0.92;
              s.position.z = Math.sin(a) * 0.92;
              s.rotation.x += dt * 2.5;
              s.rotation.y += dt * 2.0;
            }
          }
          break;
        }
        case 'imp': {
          const hop = Math.abs(Math.sin(t * 4.4));
          parts.body.position.y = hop * 0.16;
          parts.head.rotation.z = Math.sin(t * 3.5) * 0.12;
          parts.leftArm.rotation.x = Math.sin(t * 4.4) * 0.22;
          parts.rightArm.rotation.x = -Math.sin(t * 4.4) * 0.22;
          break;
        }
        case 'animatronic': {
          // Mechanical servo bounce + occasional snappy FNAF head-tilt twitch!
          const servo = Math.abs(Math.sin(t * 3.0));
          const twitchGate = Math.sin(t * 2.7) > 0.86 ? Math.sin(t * 38.0) * 0.22 : 0;
          parts.body.position.y = servo * 0.055;
          parts.head.rotation.z = Math.sin(t * 1.8) * 0.08 + twitchGate;
          parts.head.rotation.y = Math.sin(t * 1.3) * 0.12 + twitchGate * 0.6;
          parts.leftArm.rotation.x = Math.sin(t * 3.0) * 0.14;
          parts.rightArm.rotation.x = -0.18 + Math.cos(t * 3.0) * 0.12;
          break;
        }
        case 'owl_perch': {
          // Plump owl breathing + uncanny slow deadpan cat-owl head tilt & folded-wing settle
          const puff = Math.sin(t * 2.2);
          parts.body.position.y = puff * 0.018;
          parts.head.rotation.y = Math.sin(t * 0.95) * 0.18;
          parts.head.rotation.z = Math.sin(t * 1.35 + 0.8) * 0.09;
          parts.leftArm.rotation.z = -Math.max(0, puff) * 0.05;
          parts.rightArm.rotation.z = Math.max(0, puff) * 0.05;
          break;
        }
        case 'boxer': {
          // Bouncy, feisty prizefighter footwork + alternating boxing-glove jabs + hovering 0:53 plaque!
          const hop = Math.abs(Math.sin(t * 5.8));
          const weave = Math.sin(t * 2.9);
          parts.body.position.y = hop * 0.11;
          parts.body.rotation.z = weave * 0.065;
          parts.body.rotation.y = weave * 0.11;
          parts.head.rotation.z = -weave * 0.08;
          parts.head.rotation.x = 0.06 + Math.sin(t * 5.8) * 0.055;
          parts.leftArm.rotation.x = -0.14 - Math.max(0, Math.sin(t * 5.8)) * 0.34;
          parts.rightArm.rotation.x = -0.1 - Math.max(0, -Math.sin(t * 5.8)) * 0.28;
          const plaque = parts.rings[0];
          if (plaque !== undefined) {
            plaque.position.y = 1.64 + Math.sin(t * 3.1) * 0.09;
            plaque.rotation.z = Math.sin(t * 2.2) * 0.04;
          }
          break;
        }
        default:
          assertNever(parts.idleStyle);
      }

      if (alive) {
        statusIndicators.setVisible(true);
        statusIndicators.tick(dt, t, 0);
      } else {
        statusIndicators.setVisible(false);
      }

      if (hasStatus && alive) {
        statusRingMat.opacity = 0.45 + Math.sin(t * 5.0) * 0.22;
        statusRing.rotation.z += dt * 1.4;
      }

      // Active combat state transitions
      let hitFlash = 0;
      if (activeAnim !== 'idle') {
        animTimer += dt;
        const p = Math.min(1, animTimer / animDuration);

        switch (activeAnim) {
          case 'attack': {
            const lungeCurve = Math.sin(p * Math.PI);
            root.position.lerpVectors(homePos, lungeTarget, lungeCurve * 0.42);
            visualHolder.rotation.x = lungeCurve * 0.26;
            parts.leftArm.rotation.x = -lungeCurve * 0.95;
            parts.rightArm.rotation.x = -lungeCurve * 1.15;
            if (p >= 1) {
              activeAnim = 'idle';
              root.position.copy(homePos);
              visualHolder.rotation.set(0, 0, 0);
            }
            break;
          }
          case 'cast': {
            const castArc = Math.sin(p * Math.PI);
            visualHolder.position.y = castArc * 0.24;
            const pulse = 1 + castArc * (phase === 2 ? 0.16 : 0.1);
            visualHolder.scale.setScalar(pulse);
            parts.leftArm.rotation.z = -castArc * 0.5;
            parts.rightArm.rotation.z = castArc * 0.5;
            if (p >= 1) {
              activeAnim = 'idle';
              visualHolder.position.set(0, 0, 0);
              visualHolder.scale.setScalar(1);
              parts.leftArm.rotation.z = 0;
              parts.rightArm.rotation.z = 0;
            }
            break;
          }
          case 'hurt': {
            const recoil = Math.sin(p * Math.PI);
            const shakeX = Math.sin(p * Math.PI * 8) * (1 - p) * 0.18;
            const backX = -Math.sin(homeFacing) * recoil * 0.34;
            const backZ = -Math.cos(homeFacing) * recoil * 0.34;
            root.position.set(homePos.x + backX + shakeX, homePos.y, homePos.z + backZ);
            visualHolder.rotation.x = -recoil * 0.24;
            hitFlash = 1 - p;
            if (p >= 1) {
              activeAnim = alive ? 'idle' : 'ko';
              root.position.copy(homePos);
              visualHolder.rotation.set(0, 0, 0);
            }
            break;
          }
          case 'ko': {
            const fall = Math.min(1, p);
            visualHolder.rotation.x = -fall * 0.85;
            visualHolder.position.y = -fall * 0.45;
            visualHolder.scale.setScalar(Math.max(0.01, 1 - fall * 0.85));
            umbraMat.opacity = 0.8 * (1 - fall);
            penumbraMat.opacity = 0.5 * (1 - fall);
            statusRingMat.opacity = 0;
            break;
          }
          case 'phase_shift': {
            const surge = Math.sin(p * Math.PI);
            visualHolder.position.y = surge * 0.42;
            visualHolder.scale.setScalar(1 + surge * 0.22);
            hitFlash = surge * 0.7;
            if (p >= 1) {
              activeAnim = 'idle';
              visualHolder.position.set(0, 0, 0);
              visualHolder.scale.setScalar(1);
            }
            break;
          }
          default:
            assertNever(activeAnim);
        }
      } else if (alive) {
        root.position.lerp(homePos, Math.min(1, dt * 10));
        root.rotation.y = homeFacing;
        const hoverAtten = Math.max(0.58, 1 - Math.max(0, parts.body.position.y) * 0.9);
        umbraMat.opacity = 0.8 * hoverAtten;
        penumbraMat.opacity = 0.5 * hoverAtten;
      }

      for (const mat of parts.bodyMaterials) {
        if (hitFlash > 0.01) {
          mat.emissive.setRGB(hitFlash * 0.9, hitFlash * 0.14, hitFlash * 0.1);
          mat.emissiveIntensity = 1.4;
        } else if (phase === 2 && alive) {
          const pulse = 0.22 + Math.sin(t * 4.5) * 0.12;
          mat.emissive.setRGB(pulse, 0.02, 0.08);
          mat.emissiveIntensity = 1.0;
        } else {
          mat.emissive.setRGB(0, 0, 0);
        }
      }
    },

    dispose(): void {
      disposed = true;
      statusIndicators.dispose();
      res.dispose();
      if (glbVisual !== null) {
        visualHolder.remove(glbVisual);
        glbVisual = null;
      }
    },
  };

  return rig;
}

export function tickModelRig(
  rig: ModelRig,
  dt: number,
  elapsed: number,
  camera: THREE.PerspectiveCamera,
): void {
  rig.tick(dt, elapsed, camera);
}
