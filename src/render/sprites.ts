import * as THREE from 'three';
import { type ActiveStatus, type MeshSpec, type StatusKind, assertNever } from '../types/game';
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

interface SpritePoseSet {
  readonly idle1: THREE.Texture;
  readonly idle2?: THREE.Texture;
  readonly attack?: THREE.Texture;
  readonly hurt?: THREE.Texture;
}

const portraitTextureCache = new Map<string, THREE.CanvasTexture>();
const spriteSetCache = new Map<string, 'checking' | 'missing' | SpritePoseSet>();
const spriteSetWaiters = new Map<string, Array<(set: SpritePoseSet) => void>>();

function statusToColor(status: StatusKind): number {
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

  // Portrait plane
  const portraitTex = getOrLoadPortraitCardTexture(spec.fallbackPortrait);
  const portraitMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: portraitTex,
      transparent: true,
      alphaTest: 0.08,
      roughness: 0.42,
      metalness: 0.06,
      side: THREE.DoubleSide,
    }),
  );
  const portraitPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(cardW, cardH)), portraitMat);
  portraitPlane.castShadow = true;
  cardRig.add(portraitPlane);

  // Stylized 3D golden / crimson fantasy hero frame (hidden automatically if full cutout sprite drops in!)
  const frameGroup = new THREE.Group();
  const primaryTrimColor = team === 'party' ? 0xf5c451 : 0xe11d48;
  const backingColor = team === 'party' ? 0x1e1b2e : 0x281019;

  const frameTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: primaryTrimColor,
      emissive: team === 'party' ? 0x5c3d08 : 0x59081b,
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.86,
    }),
  );
  const backingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: backingColor,
      roughness: 0.65,
      metalness: 0.35,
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

  // Subtle ground contact shadow + team pedestal ring + status aura ring
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x050508,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
  );
  const shadowDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.88 * scale, 24)), shadowMat);
  shadowDisc.rotation.x = -Math.PI * 0.5;
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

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
    trackGeo(new THREE.RingGeometry(0.92 * scale, 1.16 * scale, 36)),
    statusMat,
  );
  statusRing.rotation.x = -Math.PI * 0.5;
  statusRing.position.y = 0.032;
  root.add(statusRing);

  // Status vertical glow backplane
  const auraGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const auraGlowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(cardW * 1.38, cardH * 1.24)),
    auraGlowMat,
  );
  auraGlowPlane.position.z = -0.1;
  cardRig.add(auraGlowPlane);

  const homePos = new THREE.Vector3();
  let homeFacing = 0;
  let alive = true;
  let phase: 1 | 2 = 1;
  let activeAnim: UnitRigAnim = 'idle';
  let animTimer = 0;
  let animDuration = 0.42;
  const lungeTarget = new THREE.Vector3();
  let hasStatus = false;
  const bobPhase = Math.random() * Math.PI * 2;
  let baseLiftY = pedestalLift + cardH * 0.5;
  let headHeightVal = pedestalLift + cardH + 0.22;

  let disposed = false;
  let poseSet: SpritePoseSet | null = null;
  let currentTex: THREE.Texture = portraitTex;

  const setDisplayedTex = (nextTex: THREE.Texture): void => {
    if (currentTex !== nextTex) {
      currentTex = nextTex;
      portraitMat.map = nextTex;
      portraitMat.needsUpdate = true;

      if (nextTex !== portraitTex) {
        const dims = getTextureDimensions(nextTex);
        const w = dims !== null ? dims.w : cardW;
        const h = dims !== null ? dims.h : cardH;
        const spriteH = 2.42 * scale;
        const spriteW = Math.min(spriteH * 1.45, Math.max(spriteH * 0.35, spriteH * (w / h)));
        const sx = (spriteW / cardW) * (team === 'enemy' ? -1 : 1);
        const sy = spriteH / cardH;
        portraitPlane.scale.set(sx, sy, 1);
        baseLiftY = 0.04 + spriteH * 0.5;
        headHeightVal = 0.04 + spriteH + 0.16;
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
      const first = statuses[0];
      if (first !== undefined) {
        hasStatus = true;
        const c = statusToColor(first.kind);
        statusMat.color.setHex(c);
        auraGlowMat.color.setHex(c);
      } else {
        hasStatus = false;
        statusMat.opacity = 0;
        auraGlowMat.opacity = 0;
      }
    },

    setAlive(nextAlive: boolean): void {
      alive = nextAlive;
      if (!alive && activeAnim !== 'ko') {
        activeAnim = 'ko';
        animTimer = 0.45;
        animDuration = 0.45;
      } else if (alive && activeAnim === 'ko') {
        activeAnim = 'idle';
        cardRig.rotation.set(0, 0, 0);
        cardRig.scale.set(1, 1, 1);
        portraitMat.opacity = 1;
        portraitMat.color.setHex(0xffffff);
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
      const breathe = Math.sin(t * 2.5);
      let hitFlash = 0;

      if (alive && activeAnim === 'idle') {
        root.position.lerp(homePos, Math.min(1, dt * 10));
        cardRig.position.y = baseLiftY + Math.abs(breathe) * 0.055;
        cardRig.scale.set(1 - breathe * 0.014, 1 + breathe * 0.018, 1);
        cardRig.rotation.set(0, 0, Math.sin(t * 1.4) * 0.02);
        portraitMat.opacity = 1;
        portraitMat.color.setHex(0xffffff);
        shadowMat.opacity = 0.38;
        pedestalMat.opacity = 0.48;
      }

      if (hasStatus && alive) {
        const pulse = 0.48 + Math.sin(t * 5.2) * 0.22;
        statusMat.opacity = pulse;
        auraGlowMat.opacity = pulse * 0.36;
        statusRing.rotation.z += dt * 1.6;
      } else if (phase === 2 && alive) {
        auraGlowMat.color.setHex(0xe11d48);
        auraGlowMat.opacity = 0.26 + Math.sin(t * 4.5) * 0.12;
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
            portraitMat.color.setRGB(1 - fall * 0.55, 1 - fall * 0.6, 1 - fall * 0.55);
            shadowMat.opacity = 0.38 * (1 - fall * 0.7);
            pedestalMat.opacity = 0.12;
            statusMat.opacity = 0;
            auraGlowMat.opacity = 0;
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
