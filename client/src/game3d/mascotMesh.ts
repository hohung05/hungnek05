import * as THREE from 'three';
import { getPalette, getRingColor, sanitizeAvatar } from '@shared/cosmetics.js';
import type {
  AccessoryId,
  AvatarConfig,
  ExpressionId,
  HatId,
  OutfitId,
  PaletteDef,
  SpeciesId,
} from '@shared/types.d.ts';

export type MascotMood = 'idle' | 'happy' | 'sad' | 'shock' | 'jail';

export interface MascotRigOptions {
  scale?: number;
  showPedestal?: boolean;
}

export interface MascotRig {
  group: THREE.Group;
  readonly avatarKey: string;
  setAvatar(avatar: AvatarConfig): void;
  setMood(mood: MascotMood): void;
  setActive(active: boolean): void;
  setInJail(inJail: boolean): void;
  setBankrupt(bankrupt: boolean): void;
  setPosition(x: number, y: number, z: number): void;
  getPosition(target: THREE.Vector3): THREE.Vector3;
  setTargetYaw(yaw: number, immediate?: boolean): void;
  getHeadWorldPosition(target: THREE.Vector3): THREE.Vector3;
  triggerHop(
    from: { x: number; z: number },
    to: { x: number; z: number },
    duration: number,
    arcHeight?: number,
    onLand?: () => void
  ): void;
  triggerCelebrate(duration?: number): void;
  triggerSad(duration?: number): void;
  update(dt: number, t: number): void;
  dispose(): void;
}

const INK = '#3A261D';
const HEAD_R = 0.46;
const HEAD_CENTER_Y = 0.38;
const HEAD_PIVOT_Y = 0.56;
const PEDESTAL_TOP_Y = 0.105;

// Curved front face-patch angular bounds (centered on +Z, phi = PI/2).
// Ratio chosen so 512x256 canvas maps ~1:1 in world arc units onto the squished chibi head.
const FACE_W = 512;
const FACE_H = 256;
const FACE_PHI_LEN = Math.PI * 0.76;
const FACE_PHI_START = Math.PI * 0.5 - FACE_PHI_LEN * 0.5;
const FACE_THETA_START = Math.PI * 0.275;
const FACE_THETA_LEN = Math.PI * 0.45;

// Canonical canvas coordinates (512x256)
const EYE_LX = 166;
const EYE_RX = 346;
const EYE_CY = 128;
const CHEEK_LX = 114;
const CHEEK_RX = 398;
const CHEEK_CY = 164;

const WIDE_HATS = new Set<HatId>(['tophat', 'witch', 'cap', 'chef', 'beret']);
const HELD_ACCESSORIES = new Set<AccessoryId>(['moneybag', 'boba', 'daisy']);
const TALL_HATS = new Set<HatId>(['tophat', 'witch', 'chef', 'crown', 'sprout']);

export function getAvatarKey(avatar: AvatarConfig): string {
  const c = sanitizeAvatar(avatar);
  return `${c.species}|${c.palette}|${c.expression}|${c.hat}|${c.outfit}|${c.accessory}|${c.ringColor}`;
}

// ---------------------------------------------------------------------------
// Resource tracking for leak-free rebuilds & disposal
// ---------------------------------------------------------------------------

class ResourceBag {
  geos = new Set<THREE.BufferGeometry>();
  mats = new Set<THREE.Material>();
  texs = new Set<THREE.Texture>();

  geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.add(g);
    return g;
  }

  mat<T extends THREE.Material>(m: T): T {
    m.userData.baseOpacity = m.opacity;
    m.userData.baseTransparent = m.transparent;
    this.mats.add(m);
    return m;
  }

  tex<T extends THREE.Texture>(t: T): T {
    this.texs.add(t);
    return t;
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const t of this.texs) t.dispose();
    this.geos.clear();
    this.mats.clear();
    this.texs.clear();
  }
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return [canvas, ctx];
}

function makeCanvasTexture(
  bag: ResourceBag,
  canvas: HTMLCanvasElement,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return bag.tex(tex);
}

// Smooth airbrushed bottom vinyl shading using vertex colors (no custom shaders).
function applyVerticalShade(
  geo: THREE.BufferGeometry,
  topHex: string,
  bottomHex: string,
  blendStart = 0.42,
  blendEnd = 0.0,
  strength = 0.85
): THREE.BufferGeometry {
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const pos = geo.getAttribute('position');
  if (!bb || !pos) return geo;

  const minY = bb.min.y;
  const span = Math.max(1e-5, bb.max.y - minY);
  const top = new THREE.Color(topHex);
  const bot = new THREE.Color(bottomHex);
  const tmp = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const ny = (pos.getY(i) - minY) / span; // 0 at bottom, 1 at top
    let t = 0;
    if (ny < blendStart) {
      t = THREE.MathUtils.clamp((blendStart - ny) / Math.max(1e-5, blendStart - blendEnd), 0, 1);
      t = t * t * (3 - 2 * t) * strength;
    }
    tmp.copy(top).lerp(bot, t);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function makeVinylMat(
  bag: ResourceBag,
  color: string | number,
  extra: THREE.MeshStandardMaterialParameters = {}
): THREE.MeshStandardMaterial {
  return bag.mat(
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.42,
      metalness: 0.04,
      ...extra,
    })
  );
}

function makeGlossMat(
  bag: ResourceBag,
  color: string | number,
  extra: THREE.MeshStandardMaterialParameters = {}
): THREE.MeshStandardMaterial {
  return bag.mat(
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.22,
      metalness: 0.08,
      ...extra,
    })
  );
}

// Slight warm emissive keeps metallic gold gleaming even without an environment map.
function makeGoldMat(
  bag: ResourceBag,
  color = '#FFC947',
  extra: THREE.MeshStandardMaterialParameters = {}
): THREE.MeshStandardMaterial {
  return bag.mat(
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.26,
      metalness: 0.56,
      emissive: '#6E4700',
      emissiveIntensity: 0.2,
      ...extra,
    })
  );
}

function makeMesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material | THREE.Material[],
  shadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow;
  m.receiveShadow = shadow;
  return m;
}

// ---------------------------------------------------------------------------
// Head geometry helpers & canonical anchors
// ---------------------------------------------------------------------------

function getHeadScale(species: SpeciesId): [number, number, number] {
  if (species === 'frog') return [1.1, 0.86, 0.98];
  if (species === 'bear') return [1.07, 0.94, 0.98];
  return [1.06, 0.94, 0.98];
}

function faceCanvasToHead(
  cx: number,
  cy: number,
  species: SpeciesId,
  extraR = 0
): THREE.Vector3 {
  const [sx, sy, sz] = getHeadScale(species);
  const u = cx / FACE_W;
  const v = cy / FACE_H;
  const phi = FACE_PHI_START + u * FACE_PHI_LEN;
  const theta = FACE_THETA_START + v * FACE_THETA_LEN;
  const r = HEAD_R + extraR;
  return new THREE.Vector3(
    -r * Math.cos(phi) * Math.sin(theta) * sx,
    HEAD_CENTER_Y + r * Math.cos(theta) * sy,
    r * Math.sin(phi) * Math.sin(theta) * sz
  );
}

function faceCanvasYaw(cx: number): number {
  const u = cx / FACE_W;
  const phi = FACE_PHI_START + u * FACE_PHI_LEN;
  // At phi = PI/2 -> 0; left (-X, phi < PI/2) -> negative yaw facing outward-left.
  return phi - Math.PI * 0.5;
}

const FROG_EYE_X = 0.25;
const FROG_EYE_Y = HEAD_CENTER_Y + 0.315;
const FROG_EYE_Z = 0.145;
const FROG_EYE_R = 0.165;

interface EyeAnchors {
  left: THREE.Vector3;
  right: THREE.Vector3;
  leftYaw: number;
  rightYaw: number;
  lensR: number;
  isFrog: boolean;
}

function getEyeAnchors(species: SpeciesId): EyeAnchors {
  if (species === 'frog') {
    const outZ = FROG_EYE_R + 0.036;
    return {
      left: new THREE.Vector3(-FROG_EYE_X - 0.014, FROG_EYE_Y + 0.008, FROG_EYE_Z + outZ),
      right: new THREE.Vector3(FROG_EYE_X + 0.014, FROG_EYE_Y + 0.008, FROG_EYE_Z + outZ),
      leftYaw: -0.1,
      rightYaw: 0.1,
      lensR: 0.122,
      isFrog: true,
    };
  }
  return {
    left: faceCanvasToHead(EYE_LX, EYE_CY, species, 0.038),
    right: faceCanvasToHead(EYE_RX, EYE_CY, species, 0.038),
    leftYaw: faceCanvasYaw(EYE_LX) * 0.82,
    rightYaw: faceCanvasYaw(EYE_RX) * 0.82,
    lensR: 0.118,
    isFrog: false,
  };
}

// ---------------------------------------------------------------------------
// 2D Canvas helpers for crisp kawaii faces, frog eyes, snouts, and outfit prints
// ---------------------------------------------------------------------------

function drawStar4(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  fill: string,
  stroke?: string,
  lw = 2
): void {
  const i = r * 0.36;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx, cy - i, cx + r, cy);
  ctx.quadraticCurveTo(cx, cy + i, cx, cy + r);
  ctx.quadraticCurveTo(cx, cy + i, cx - r, cy);
  ctx.quadraticCurveTo(cx, cy - i, cx, cy - r);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function drawTeardrop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  fill = '#7AD3FF'
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-13, 20, 10, 32, 10, 17);
  ctx.bezierCurveTo(10, 9, 5, 4, 0, 0);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.2;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(-1.5, 16, 2.5, 4.2, -0.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fill();
  ctx.restore();
}

function drawSingleEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  isLeft: boolean,
  expression: ExpressionId,
  mood: MascotMood,
  blinking: boolean
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawClosedArc = (up: boolean, thick = 0.42) => {
    ctx.strokeStyle = INK;
    ctx.lineWidth = r * thick;
    ctx.beginPath();
    if (up) {
      ctx.moveTo(x - r * 0.96, y + r * 0.24);
      ctx.quadraticCurveTo(x, y - r * 0.96, x + r * 0.96, y + r * 0.24);
    } else {
      ctx.moveTo(x - r * 0.96, y - r * 0.08);
      ctx.quadraticCurveTo(x, y + r * 0.68, x + r * 0.96, y - r * 0.08);
    }
    ctx.stroke();
  };

  if (blinking) {
    drawClosedArc(false, 0.36);
    ctx.restore();
    return;
  }

  if (mood === 'happy') {
    drawClosedArc(true, 0.44);
    ctx.restore();
    return;
  }

  if (mood === 'shock') {
    ctx.beginPath();
    ctx.arc(x, y, r * 1.04, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = r * 0.32;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x - r * 0.14, y - r * 0.14, r * 0.14, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();
    return;
  }

  if (mood === 'sad' || mood === 'jail') {
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.08, r * 0.88, r * 0.92, 0, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x - r * 0.28, y - r * 0.2, r * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + r * 0.3, y + r * 0.34, r * 0.17, 0, Math.PI * 2);
    ctx.fillStyle = mood === 'sad' ? '#A5E1FF' : '#FFFFFF';
    ctx.fill();
    // Drooping worried brow
    ctx.strokeStyle = INK;
    ctx.lineWidth = r * 0.28;
    ctx.beginPath();
    if (isLeft) {
      ctx.moveTo(x - r * 0.96, y - r * 0.96);
      ctx.quadraticCurveTo(x, y - r * 1.25, x + r * 0.78, y - r * 1.48);
    } else {
      ctx.moveTo(x - r * 0.78, y - r * 1.48);
      ctx.quadraticCurveTo(x, y - r * 1.25, x + r * 0.96, y - r * 0.96);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  switch (expression) {
    case 'happy':
      drawClosedArc(true, 0.42);
      break;

    case 'sleepy':
      drawClosedArc(false, 0.38);
      ctx.lineWidth = r * 0.22;
      ctx.beginPath();
      if (isLeft) {
        ctx.moveTo(x - r * 0.78, y + r * 0.28);
        ctx.lineTo(x - r * 1.15, y + r * 0.56);
      } else {
        ctx.moveTo(x + r * 0.78, y + r * 0.28);
        ctx.lineTo(x + r * 1.15, y + r * 0.56);
      }
      ctx.stroke();
      break;

    case 'smug': {
      ctx.beginPath();
      ctx.arc(x, y - r * 0.1, r * 0.94, 0, Math.PI);
      ctx.closePath();
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = r * 0.36;
      ctx.beginPath();
      ctx.moveTo(x - r * 1.06, y - r * 0.12);
      ctx.lineTo(x + r * 1.06, isLeft ? y + r * 0.02 : y - r * 0.24);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + r * 0.22, y + r * 0.26, r * 0.26, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      if (!isLeft) {
        ctx.lineWidth = r * 0.26;
        ctx.beginPath();
        ctx.moveTo(x - r * 0.72, y - r * 1.08);
        ctx.quadraticCurveTo(x + r * 0.15, y - r * 1.56, x + r * 0.96, y - r * 1.02);
        ctx.stroke();
      }
      break;
    }

    case 'star':
      ctx.beginPath();
      ctx.arc(x, y, r * 1.02, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      drawStar4(ctx, x, y, r * 0.84, '#FFE066');
      ctx.beginPath();
      ctx.arc(x, y, r * 0.22, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      break;

    case 'blush': {
      const ox = isLeft ? r * 0.1 : -r * 0.1;
      ctx.beginPath();
      ctx.ellipse(x + ox, y, r * 0.88, r * 0.96, 0, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + ox - r * 0.24, y - r * 0.3, r * 0.36, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + ox + r * 0.28, y + r * 0.32, r * 0.17, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      break;
    }

    case 'sparkle':
    default:
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.94, r * 1.0, 0, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      // Warm amber-cocoa lower iris glow
      ctx.save();
      ctx.globalAlpha = 0.68;
      ctx.beginPath();
      ctx.ellipse(x, y + r * 0.4, r * 0.48, r * 0.26, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#8A5C46';
      ctx.fill();
      ctx.restore();
      // Twin glossy catchlights
      ctx.beginPath();
      ctx.arc(x - r * 0.3, y - r * 0.34, r * 0.38, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + r * 0.34, y + r * 0.28, r * 0.18, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      break;
  }

  ctx.restore();
}

function drawMouthPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  species: SpeciesId,
  expression: ExpressionId,
  mood: MascotMood
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;

  if (species === 'frog') {
    if (mood === 'sad') {
      ctx.lineWidth = 7.2;
      ctx.beginPath();
      ctx.moveTo(-34, 14);
      ctx.quadraticCurveTo(0, -14, 34, 14);
      ctx.stroke();
    } else if (mood === 'jail') {
      ctx.lineWidth = 6.8;
      ctx.beginPath();
      ctx.moveTo(-26, 10);
      ctx.bezierCurveTo(-12, 2, -6, 14, 0, 8);
      ctx.bezierCurveTo(6, 2, 12, 14, 26, 6);
      ctx.stroke();
    } else if (mood === 'shock') {
      ctx.beginPath();
      ctx.ellipse(0, 6, 16, 20, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#FF7597';
      ctx.fill();
      ctx.lineWidth = 6.8;
      ctx.stroke();
    } else if (mood === 'happy') {
      ctx.beginPath();
      ctx.moveTo(-48, -6);
      ctx.quadraticCurveTo(0, 44, 48, -6);
      ctx.closePath();
      ctx.fillStyle = '#FF7597';
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.stroke();
      // Cute tongue hint
      ctx.beginPath();
      ctx.ellipse(0, 12, 20, 8, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#FFA3B9';
      ctx.fill();
    } else if (expression === 'smug') {
      ctx.lineWidth = 7.2;
      ctx.beginPath();
      ctx.moveTo(-34, 6);
      ctx.quadraticCurveTo(8, 22, 42, -8);
      ctx.stroke();
    } else {
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(-48, -2);
      ctx.quadraticCurveTo(-24, 24, 0, 4);
      ctx.quadraticCurveTo(24, 24, 48, -2);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (mood === 'sad') {
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-22, 12);
    ctx.quadraticCurveTo(0, -10, 22, 12);
    ctx.stroke();
  } else if (mood === 'jail') {
    ctx.lineWidth = 6.4;
    ctx.beginPath();
    ctx.moveTo(-20, 8);
    ctx.bezierCurveTo(-10, 0, -4, 12, 0, 6);
    ctx.bezierCurveTo(4, 0, 10, 12, 20, 4);
    ctx.stroke();
  } else if (mood === 'shock') {
    ctx.beginPath();
    ctx.ellipse(0, 6, 15, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FF7597';
    ctx.fill();
    ctx.lineWidth = 6.5;
    ctx.stroke();
  } else if (mood === 'happy') {
    ctx.beginPath();
    ctx.moveTo(-28, -4);
    ctx.quadraticCurveTo(0, 34, 28, -4);
    ctx.quadraticCurveTo(14, 4, 0, -4);
    ctx.quadraticCurveTo(-14, 4, -28, -4);
    ctx.closePath();
    ctx.fillStyle = '#FF7597';
    ctx.fill();
    ctx.lineWidth = 6.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 10, 11, 5.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFA3B9';
    ctx.fill();
  } else if (expression === 'smug') {
    ctx.lineWidth = 6.8;
    ctx.beginPath();
    ctx.moveTo(-20, 4);
    ctx.quadraticCurveTo(8, 14, 26, -8);
    ctx.stroke();
  } else if (expression === 'blush') {
    ctx.lineWidth = 6.4;
    ctx.beginPath();
    ctx.moveTo(-14, 2);
    ctx.quadraticCurveTo(0, 15, 14, 2);
    ctx.stroke();
  } else {
    // Classic adorable :3 mochi smile
    ctx.lineWidth = 6.8;
    ctx.beginPath();
    ctx.moveTo(-27, -2);
    ctx.quadraticCurveTo(-13.5, 16, 0, -2);
    ctx.quadraticCurveTo(13.5, 16, 27, -2);
    ctx.stroke();
    if (species === 'puppy' && expression === 'sparkle') {
      ctx.beginPath();
      ctx.moveTo(-10, 6);
      ctx.bezierCurveTo(-10, 22, 10, 22, 10, 6);
      ctx.closePath();
      ctx.fillStyle = '#FF7D9B';
      ctx.fill();
      ctx.lineWidth = 4.6;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawMainFace(
  ctx: CanvasRenderingContext2D,
  species: SpeciesId,
  palette: PaletteDef,
  expression: ExpressionId,
  mood: MascotMood,
  blinking: boolean
): void {
  ctx.clearRect(0, 0, FACE_W, FACE_H);

  // Subtle species markings
  if (species === 'cat') {
    ctx.save();
    ctx.strokeStyle = palette.shade;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(226, 20);
    ctx.lineTo(232, 46);
    ctx.moveTo(256, 16);
    ctx.lineTo(256, 52);
    ctx.moveTo(286, 20);
    ctx.lineTo(280, 46);
    ctx.stroke();
    ctx.restore();
  } else if (species === 'puppy') {
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = palette.shade;
    ctx.translate(EYE_RX + 4, EYE_CY - 2);
    ctx.rotate(0.22);
    ctx.beginPath();
    ctx.ellipse(0, 0, 52, 42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (species === 'frog') {
    ctx.save();
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = palette.belly;
    ctx.beginPath();
    ctx.ellipse(256, 198, 128, 48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft rosy oval cheeks
  const isBlush = expression === 'blush' && mood === 'idle';
  const cheekY = species === 'frog' ? 148 : CHEEK_CY;
  const cheekRX = isBlush ? 36 : 29;
  const cheekRY = isBlush ? 21 : 17;
  for (const cx of [CHEEK_LX, CHEEK_RX]) {
    const grad = ctx.createRadialGradient(cx, cheekY, cheekRY * 0.25, cx, cheekY, cheekRX);
    grad.addColorStop(0, palette.cheek);
    grad.addColorStop(0.7, palette.cheek);
    grad.addColorStop(1, 'rgba(255,158,181,0)');
    ctx.save();
    ctx.globalAlpha = isBlush ? 0.9 : 0.78;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(cx, cheekY, cheekRX * 1.15, cheekRY * 1.25, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (isBlush) {
      ctx.save();
      ctx.strokeStyle = '#E85A7F';
      ctx.globalAlpha = 0.68;
      ctx.lineWidth = 4.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 12, cheekY + 6);
      ctx.lineTo(cx - 5, cheekY - 6);
      ctx.moveTo(cx + 4, cheekY + 6);
      ctx.lineTo(cx + 11, cheekY - 6);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Eyes (frog draws its eyes on the two elevated 3D eye domes!)
  if (species !== 'frog') {
    const eyeR = 26;
    drawSingleEye(ctx, EYE_LX, EYE_CY, eyeR, true, expression, mood, blinking);
    drawSingleEye(ctx, EYE_RX, EYE_CY, eyeR, false, expression, mood, blinking);

    if (mood === 'sad') {
      drawTeardrop(ctx, EYE_LX - 26, EYE_CY + 16, 1.0);
    } else if (mood === 'jail') {
      drawTeardrop(ctx, EYE_RX + 42, EYE_CY - 30, 0.72, '#9BE0FF');
    } else if (mood === 'shock') {
      drawTeardrop(ctx, EYE_RX + 54, EYE_CY - 44, 0.96);
    }
  } else {
    // Frog subtle nostalgic nostrils + cheek sweat drops for shock/jail
    ctx.save();
    ctx.fillStyle = INK;
    ctx.globalAlpha = 0.58;
    ctx.beginPath();
    ctx.arc(236, 114, 5.2, 0, Math.PI * 2);
    ctx.arc(276, 114, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (mood === 'sad') {
      drawTeardrop(ctx, CHEEK_LX + 24, 96, 1.0);
    } else if (mood === 'shock') {
      drawTeardrop(ctx, CHEEK_RX + 20, 96, 0.96);
    } else if (mood === 'jail') {
      drawTeardrop(ctx, CHEEK_RX + 16, 102, 0.72, '#9BE0FF');
    }
  }

  // Nose & mouth (duck uses sculpted 3D beak; puppy/bear draw mouth on their 3D snout patch!)
  if (species === 'duck' || species === 'puppy' || species === 'bear') return;

  if (species === 'frog') {
    drawMouthPath(ctx, 256, 148, 0.96, species, expression, mood);
    return;
  }

  // Cat / Bunny nose + mouth
  drawMouthPath(ctx, 256, 168, 0.78, species, expression, mood);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(242, 146);
  ctx.quadraticCurveTo(256, 138, 270, 146);
  ctx.quadraticCurveTo(256, 161, 242, 146);
  ctx.closePath();
  ctx.fillStyle = '#FF7D9B';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.8;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawFrogEye(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isLeft: boolean,
  expression: ExpressionId,
  mood: MascotMood,
  blinking: boolean
): void {
  ctx.clearRect(0, 0, w, h);
  drawSingleEye(ctx, w * 0.5, h * 0.54, w * 0.255, isLeft, expression, mood, blinking);
}

function drawSnoutMouth(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  species: SpeciesId,
  expression: ExpressionId,
  mood: MascotMood
): void {
  ctx.clearRect(0, 0, w, h);
  // Tiny vertical philtrum stitch from 3D button nose down to mouth
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.36);
  ctx.lineTo(w * 0.5, h * 0.55);
  ctx.stroke();
  ctx.restore();
  drawMouthPath(ctx, w * 0.5, h * 0.6, 0.92, species, expression, mood);
}

// ---------------------------------------------------------------------------
// Pattern textures for outfits, moneybag, pedestal shadow & golden halo
// ---------------------------------------------------------------------------

function createSoftRadialTexture(
  bag: ResourceBag,
  size: number,
  stops: Array<[number, string]>
): THREE.CanvasTexture | null {
  const c = makeCanvas(size, size);
  if (!c) return null;
  const [canvas, ctx] = c;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [offset, color] of stops) grad.addColorStop(offset, color);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return makeCanvasTexture(bag, canvas, true);
}

function createHaloRingTexture(bag: ResourceBag): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const [canvas, ctx] = c;
  const half = 128;
  const grad = ctx.createRadialGradient(half, half, 70, half, half, 126);
  grad.addColorStop(0, 'rgba(255, 215, 74, 0)');
  grad.addColorStop(0.28, 'rgba(255, 232, 128, 0.85)');
  grad.addColorStop(0.5, 'rgba(255, 196, 42, 0.95)');
  grad.addColorStop(0.75, 'rgba(255, 178, 36, 0.35)');
  grad.addColorStop(1, 'rgba(255, 178, 36, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle dashed luminous sparkle ticks around the halo
  ctx.save();
  ctx.translate(half, half);
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    drawStar4(ctx, 0, -104, i % 2 === 0 ? 11 : 7, '#FFF7CC');
  }
  ctx.restore();
  return makeCanvasTexture(bag, canvas, true);
}

function createPajamaTexture(bag: ResourceBag): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 128);
  if (!c) return null;
  const [canvas, ctx] = c;
  ctx.fillStyle = '#A8B9FF';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle cozy lower gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.14)');
  grad.addColorStop(1, 'rgba(92,110,198,0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Golden stars & cream dots
  const stars = [
    [24, 34, 8], [62, 72, 9], [92, 36, 7], [104, 88, 6],
    [152, 86, 6], [164, 38, 8], [198, 74, 9], [234, 36, 7],
    [40, 102, 5.5], [218, 104, 5.5],
  ];
  for (const [x, y, r] of stars) {
    drawStar4(ctx, x, y, r, '#FFE27A', 'rgba(130,90,20,0.35)', 1.2);
  }
  ctx.fillStyle = '#FFFDF5';
  for (const [x, y] of [[16, 76], [82, 64], [174, 66], [240, 74], [46, 20], [210, 22]]) {
    ctx.beginPath();
    ctx.arc(x, y, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Front center button placket (u = 0.5 -> x = 128)
  ctx.strokeStyle = 'rgba(58,38,29,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(128, 14);
  ctx.lineTo(128, 122);
  ctx.stroke();
  for (const by of [54, 82, 106]) {
    ctx.beginPath();
    ctx.arc(128, by, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = 'rgba(58,38,29,0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  return makeCanvasTexture(bag, canvas, true);
}

function createKimonoTexture(bag: ResourceBag): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 128);
  if (!c) return null;
  const [canvas, ctx] = c;
  ctx.fillStyle = '#FFA3BF';
  ctx.fillRect(0, 0, 256, 128);
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(235,96,142,0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Soft 5-petal sakura blossoms
  const blossoms = [
    [28, 36, 7], [70, 92, 8], [100, 44, 6.5], [156, 46, 6.5],
    [186, 94, 8], [228, 38, 7], [46, 68, 5.5], [212, 68, 5.5],
    [106, 106, 6], [150, 106, 6], [16, 104, 6], [242, 104, 6],
  ];
  for (const [bx, by, br] of blossoms) {
    ctx.fillStyle = '#FFEAF1';
    for (let k = 0; k < 5; k++) {
      const a = (k * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(bx + Math.cos(a) * br * 0.65, by + Math.sin(a) * br * 0.65, br * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#FFD166';
    ctx.beginPath();
    ctx.arc(bx, by, br * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
  return makeCanvasTexture(bag, canvas, true);
}

function createVestTexture(bag: ResourceBag): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 128);
  if (!c) return null;
  const [canvas, ctx] = c;
  ctx.fillStyle = '#F5C047';
  ctx.fillRect(0, 0, 256, 128);

  // Preppy argyle diamonds
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 10; col++) {
      const cx = col * 28 + (row % 2 === 0 ? 14 : 0);
      const cy = row * 34 + 18;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 13);
      ctx.lineTo(cx + 11, cy);
      ctx.lineTo(cx, cy + 13);
      ctx.lineTo(cx - 11, cy);
      ctx.closePath();
      ctx.fillStyle = (row + col) % 2 === 0 ? '#FFE299' : '#24A863';
      ctx.globalAlpha = (row + col) % 2 === 0 ? 0.72 : 0.48;
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // Ribbed emerald bottom hem band
  ctx.fillStyle = '#1E8A52';
  ctx.fillRect(0, 114, 256, 14);
  return makeCanvasTexture(bag, canvas, true);
}

function createDollarBadgeTexture(bag: ResourceBag): THREE.CanvasTexture | null {
  const c = makeCanvas(128, 128);
  if (!c) return null;
  const [canvas, ctx] = c;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#FFC947';
  ctx.strokeStyle = '#6A4008';
  ctx.lineWidth = 10;
  ctx.font = '900 94px "Baloo 2", "Nunito", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeText('$', 64, 68);
  ctx.fillText('$', 64, 68);
  return makeCanvasTexture(bag, canvas, true);
}

// ---------------------------------------------------------------------------
// Reusable sculptural geometry builders
// ---------------------------------------------------------------------------

// Smooth plump pear-mochi torso silhouette spanning y = 0.09..0.60
// phiStart = PI puts u = 0.5 at +Z (front) and hides the UV seam at -Z (back).
function createTorsoLathe(bag: ResourceBag, inflate = 0, minY = 0.09, maxY = 0.6): THREE.LatheGeometry {
  const raw: Array<[number, number]> = [
    [0.0, 0.09],
    [0.14, 0.095],
    [0.245, 0.14],
    [0.305, 0.23],
    [0.312, 0.31],
    [0.288, 0.4],
    [0.245, 0.48],
    [0.205, 0.545],
    [0.135, 0.59],
    [0.0, 0.602],
  ];
  const pts: THREE.Vector2[] = [];
  for (const [r, y] of raw) {
    if (y < minY - 0.001 || y > maxY + 0.001) continue;
    pts.push(new THREE.Vector2(r === 0 ? 0 : r + inflate, y));
  }
  return bag.geo(new THREE.LatheGeometry(pts, 28, Math.PI, Math.PI * 2));
}

function createStar5Shape(outerR: number, innerR: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 + Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function createHeartShape(s: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, -1.0 * s);
  shape.bezierCurveTo(-1.45 * s, -0.1 * s, -1.75 * s, 1.05 * s, -0.78 * s, 1.28 * s);
  shape.bezierCurveTo(-0.28 * s, 1.38 * s, 0, 0.96 * s, 0, 0.68 * s);
  shape.bezierCurveTo(0, 0.96 * s, 0.28 * s, 1.38 * s, 0.78 * s, 1.28 * s);
  shape.bezierCurveTo(1.75 * s, 1.05 * s, 1.45 * s, -0.1 * s, 0, -1.0 * s);
  return shape;
}

function createLeafShape(w: number, len: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(-w, len * 0.35, -w * 0.75, len * 0.85, 0, len);
  shape.bezierCurveTo(w * 0.75, len * 0.85, w, len * 0.35, 0, 0);
  return shape;
}

function createPlumpCatEarGeo(bag: ResourceBag, r: number, h: number): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(r * 0.98, 0),
    new THREE.Vector2(r * 1.0, h * 0.14),
    new THREE.Vector2(r * 0.82, h * 0.44),
    new THREE.Vector2(r * 0.52, h * 0.74),
    new THREE.Vector2(r * 0.24, h * 0.93),
    new THREE.Vector2(r * 0.08, h * 0.99),
    new THREE.Vector2(0, h),
  ];
  return bag.geo(new THREE.LatheGeometry(pts, 20));
}

// ---------------------------------------------------------------------------
// Outfit builder
// ---------------------------------------------------------------------------

interface OutfitStyle {
  sleeveHex: string | null;
  cuffHex?: string;
  capePivot?: THREE.Group;
  backTailBlocked?: boolean;
}

function buildOutfit(
  bag: ResourceBag,
  torsoGroup: THREE.Group,
  outfit: OutfitId,
  palette: PaletteDef
): OutfitStyle {
  const style: OutfitStyle = { sleeveHex: null };

  const addShell = (
    mat: THREE.Material,
    inflate = 0.016,
    minY = 0.09,
    maxY = 0.58
  ): THREE.Mesh => {
    const geo = createTorsoLathe(bag, inflate, minY, maxY);
    const mesh = makeMesh(geo, mat);
    mesh.scale.set(1.02, 1.0, 0.94);
    torsoGroup.add(mesh);
    return mesh;
  };

  if (outfit === 'none') {
    const bellyGeo = bag.geo(new THREE.SphereGeometry(0.18, 20, 16));
    const bellyMat = makeVinylMat(bag, palette.belly);
    const belly = makeMesh(bellyGeo, bellyMat, false);
    belly.scale.set(0.95, 0.84, 0.56);
    belly.position.set(0, 0.295, 0.22);
    torsoGroup.add(belly);
    return style;
  }

  switch (outfit) {
    case 'tuxedo': {
      style.sleeveHex = '#3B3136';
      style.cuffHex = '#FFFFFF';
      addShell(makeVinylMat(bag, '#3B3136', { roughness: 0.36 }));

      // Crisp white V-shirt front plate
      const vShape = new THREE.Shape();
      vShape.moveTo(-0.14, 0.14);
      vShape.lineTo(0.14, 0.14);
      vShape.lineTo(0, -0.17);
      vShape.closePath();
      const vGeo = bag.geo(
        new THREE.ExtrudeGeometry(vShape, { depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 })
      );
      const vShirt = makeMesh(vGeo, makeVinylMat(bag, '#FFFFFF'));
      vShirt.position.set(0, 0.38, 0.268);
      vShirt.rotation.x = -0.22;
      torsoGroup.add(vShirt);

      // Twin lapels
      const lapelMat = makeVinylMat(bag, '#54474E');
      for (const side of [-1, 1]) {
        const lShape = new THREE.Shape();
        lShape.moveTo(0, 0.13);
        lShape.lineTo(side * 0.085, 0.01);
        lShape.lineTo(side * 0.03, -0.02);
        lShape.lineTo(-side * 0.055, 0.06);
        lShape.closePath();
        const lGeo = bag.geo(
          new THREE.ExtrudeGeometry(lShape, { depth: 0.018, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2 })
        );
        const lapel = makeMesh(lGeo, lapelMat);
        lapel.position.set(side * 0.1, 0.39, 0.282);
        lapel.rotation.set(-0.22, side * 0.32, 0);
        torsoGroup.add(lapel);
      }

      // Red bowtie
      const bowMat = makeGlossMat(bag, '#FF4D6D');
      const bowGroup = new THREE.Group();
      bowGroup.position.set(0, 0.485, 0.278);
      bowGroup.rotation.x = -0.24;
      const wingGeo = bag.geo(new THREE.ConeGeometry(0.052, 0.1, 12));
      for (const side of [-1, 1]) {
        const w = makeMesh(wingGeo, bowMat);
        w.rotation.z = side * Math.PI * 0.5;
        w.scale.set(1.0, 1.0, 0.55);
        w.position.x = side * 0.055;
        bowGroup.add(w);
      }
      const knot = makeMesh(bag.geo(new THREE.SphereGeometry(0.032, 12, 10)), makeGlossMat(bag, '#FF7D96'));
      knot.scale.set(1.0, 1.0, 0.72);
      bowGroup.add(knot);
      torsoGroup.add(bowGroup);

      // Tiny gold buttons (seated proudly in front of the angled white V-shirt)
      const goldMat = makeGoldMat(bag);
      const btnGeo = bag.geo(new THREE.SphereGeometry(0.021, 10, 8));
      for (const [by, bz] of [[0.325, 0.332], [0.255, 0.342]]) {
        const btn = makeMesh(btnGeo, goldMat);
        btn.position.set(0, by, bz);
        torsoGroup.add(btn);
      }
      break;
    }

    case 'hoodie': {
      style.sleeveHex = '#6EC1FF';
      style.cuffHex = '#489FF0';
      const skyGeo = createTorsoLathe(bag, 0.018);
      applyVerticalShade(skyGeo, '#78C7FF', '#4DA8FF', 0.38, 0.0, 0.9);
      const body = makeMesh(skyGeo, makeVinylMat(bag, '#FFFFFF', { vertexColors: true }));
      body.scale.set(1.02, 1.0, 0.94);
      torsoGroup.add(body);

      // Ribbed bottom hem
      const trimMat = makeVinylMat(bag, '#489FF0');
      const hem = makeMesh(bag.geo(new THREE.TorusGeometry(0.275, 0.03, 10, 28)), trimMat);
      hem.rotation.x = Math.PI / 2;
      hem.scale.set(1.02, 0.94, 1.0);
      hem.position.y = 0.16;
      torsoGroup.add(hem);

      // Front kangaroo pouch pocket
      const pShape = new THREE.Shape();
      pShape.moveTo(-0.14, 0.055);
      pShape.lineTo(0.14, 0.055);
      pShape.lineTo(0.17, -0.045);
      pShape.quadraticCurveTo(0, -0.08, -0.17, -0.045);
      pShape.closePath();
      const pGeo = bag.geo(
        new THREE.ExtrudeGeometry(pShape, { depth: 0.032, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3 })
      );
      const pocket = makeMesh(pGeo, trimMat);
      pocket.position.set(0, 0.255, 0.285);
      torsoGroup.add(pocket);

      // Cozy puffy hood roll around neck/back
      const hoodRoll = makeMesh(bag.geo(new THREE.TorusGeometry(0.245, 0.068, 12, 26)), trimMat);
      hoodRoll.rotation.set(Math.PI / 2 + 0.18, 0, 0);
      hoodRoll.scale.set(1.06, 1.18, 0.85);
      hoodRoll.position.set(0, 0.495, -0.045);
      torsoGroup.add(hoodRoll);

      // Twin white drawstrings with gold beads
      const cordMat = makeVinylMat(bag, '#FFFDF7');
      const goldMat = makeGoldMat(bag);
      for (const side of [-1, 1]) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.062, 0.495, 0.25),
          new THREE.Vector3(side * 0.072, 0.43, 0.292),
          new THREE.Vector3(side * 0.068, 0.365, 0.312),
        ]);
        const cord = makeMesh(bag.geo(new THREE.TubeGeometry(curve, 10, 0.013, 8, false)), cordMat);
        torsoGroup.add(cord);
        const bead = makeMesh(bag.geo(new THREE.SphereGeometry(0.022, 10, 8)), goldMat);
        bead.position.set(side * 0.068, 0.355, 0.314);
        torsoGroup.add(bead);
      }
      break;
    }

    case 'princess': {
      style.sleeveHex = '#FF9AC0';
      style.cuffHex = '#FFFFFF';
      const pinkMat = makeVinylMat(bag, '#FF8FB8', { roughness: 0.34 });
      addShell(pinkMat, 0.017, 0.18, 0.57);

      // Cream front stomacher bodice panel (proud of the pink bodice shell)
      const panelShape = new THREE.Shape();
      panelShape.moveTo(-0.088, 0.095);
      panelShape.lineTo(0.088, 0.095);
      panelShape.lineTo(0.068, -0.09);
      panelShape.lineTo(-0.068, -0.09);
      panelShape.closePath();
      const panelGeo = bag.geo(
        new THREE.ExtrudeGeometry(panelShape, {
          depth: 0.024,
          bevelEnabled: true,
          bevelSize: 0.008,
          bevelThickness: 0.008,
          bevelSegments: 2,
        })
      );
      const panel = makeMesh(panelGeo, makeVinylMat(bag, '#FFF2F7'));
      panel.position.set(0, 0.425, 0.272);
      panel.rotation.x = -0.22;
      torsoGroup.add(panel);

      // Flared tiered ruffled skirt (keeps cute feet visible underneath!)
      const skirtPts = [
        new THREE.Vector2(0.295, 0.355),
        new THREE.Vector2(0.345, 0.29),
        new THREE.Vector2(0.415, 0.195),
        new THREE.Vector2(0.445, 0.135),
        new THREE.Vector2(0.42, 0.12),
      ];
      const skirtGeo = bag.geo(new THREE.LatheGeometry(skirtPts, 32));
      applyVerticalShade(skirtGeo, '#FF9FC2', '#FF6FA3', 0.45, 0.0, 0.75);
      const skirt = makeMesh(skirtGeo, makeVinylMat(bag, '#FFFFFF', { vertexColors: true, roughness: 0.32, side: THREE.DoubleSide }));
      skirt.scale.set(1.02, 1.0, 0.96);
      torsoGroup.add(skirt);

      // Soft scalloped white lace hem puffs
      const laceMat = makeVinylMat(bag, '#FFFFFF');
      const puffGeo = bag.geo(new THREE.SphereGeometry(0.052, 12, 10));
      const puffCount = 16;
      for (let i = 0; i < puffCount; i++) {
        const a = (i / puffCount) * Math.PI * 2;
        const p = makeMesh(puffGeo, laceMat);
        p.position.set(Math.cos(a) * 0.425 * 1.02, 0.13, Math.sin(a) * 0.425 * 0.96);
        p.scale.set(1.08, 0.72, 1.08);
        torsoGroup.add(p);
      }

      // Upper subtle pink overskirt ruffle tier
      const tierGeo = bag.geo(new THREE.TorusGeometry(0.345, 0.036, 10, 28));
      const tier = makeMesh(tierGeo, makeVinylMat(bag, '#FFB3D0'));
      tier.rotation.x = Math.PI / 2;
      tier.scale.set(1.02, 0.96, 0.75);
      tier.position.y = 0.255;
      torsoGroup.add(tier);

      // Gleaming golden waist sash
      const goldMat = makeGoldMat(bag);
      const sash = makeMesh(bag.geo(new THREE.TorusGeometry(0.305, 0.034, 12, 28)), goldMat);
      sash.rotation.x = Math.PI / 2;
      sash.scale.set(1.02, 0.95, 0.85);
      sash.position.y = 0.345;
      torsoGroup.add(sash);

      // Sapphire-and-gold chest brooch
      const bezel = makeMesh(bag.geo(new THREE.SphereGeometry(0.044, 14, 12)), goldMat);
      bezel.scale.set(1.0, 1.12, 0.55);
      bezel.position.set(0, 0.455, 0.302);
      torsoGroup.add(bezel);
      const gem = makeMesh(bag.geo(new THREE.SphereGeometry(0.03, 12, 10)), makeGlossMat(bag, '#3FA2FF', { emissive: '#0B4A9E', emissiveIntensity: 0.25 }));
      gem.scale.set(1.0, 1.12, 0.62);
      gem.position.set(0, 0.455, 0.316);
      torsoGroup.add(gem);
      break;
    }

    case 'sailor': {
      style.sleeveHex = '#FFFFFF';
      style.cuffHex = '#2E66B8';
      addShell(makeVinylMat(bag, '#FFFFFF', { roughness: 0.36 }));

      const navyMat = makeVinylMat(bag, '#2E66B8', { roughness: 0.36 });
      const whiteMat = makeVinylMat(bag, '#FFFFFF');

      // Navy bottom hem band
      const hem = makeMesh(bag.geo(new THREE.TorusGeometry(0.285, 0.028, 10, 28)), navyMat);
      hem.rotation.x = Math.PI / 2;
      hem.scale.set(1.02, 0.94, 0.85);
      hem.position.y = 0.17;
      torsoGroup.add(hem);

      // Iconic back square navy sailor flap
      const backFlap = makeMesh(bag.geo(new THREE.BoxGeometry(0.36, 0.17, 0.038)), navyMat);
      backFlap.position.set(0, 0.435, -0.278);
      backFlap.rotation.x = 0.26;
      torsoGroup.add(backFlap);
      const backStripe = makeMesh(bag.geo(new THREE.BoxGeometry(0.32, 0.022, 0.044)), whiteMat);
      backStripe.position.set(0, 0.382, -0.294);
      backStripe.rotation.x = 0.26;
      torsoGroup.add(backStripe);

      // Front sculpted navy V-collar flaps
      for (const side of [-1, 1]) {
        const flap = makeMesh(bag.geo(new THREE.BoxGeometry(0.18, 0.125, 0.036)), navyMat);
        flap.position.set(side * 0.125, 0.465, 0.22);
        flap.rotation.set(-0.24, side * 0.48, -side * 0.42);
        torsoGroup.add(flap);

        const stripe = makeMesh(bag.geo(new THREE.BoxGeometry(0.155, 0.018, 0.042)), whiteMat);
        stripe.position.set(side * 0.128, 0.428, 0.232);
        stripe.rotation.set(-0.24, side * 0.48, -side * 0.42);
        torsoGroup.add(stripe);
      }

      // Red neckerchief bow + knot
      const redMat = makeGlossMat(bag, '#FF4D6D');
      const tieKnot = makeMesh(bag.geo(new THREE.SphereGeometry(0.038, 12, 10)), redMat);
      tieKnot.position.set(0, 0.43, 0.292);
      torsoGroup.add(tieKnot);
      for (const side of [-1, 1]) {
        const tail = makeMesh(bag.geo(new THREE.BoxGeometry(0.044, 0.105, 0.02)), redMat);
        tail.position.set(side * 0.036, 0.365, 0.305);
        tail.rotation.set(-0.18, side * 0.12, side * 0.34);
        torsoGroup.add(tail);
      }
      break;
    }

    case 'cape': {
      style.backTailBlocked = true;
      // Cream inner tunic + soft belly
      addShell(makeVinylMat(bag, '#FFF8E8'));
      const belly = makeMesh(bag.geo(new THREE.SphereGeometry(0.16, 16, 14)), makeVinylMat(bag, palette.belly), false);
      belly.scale.set(0.92, 0.8, 0.52);
      belly.position.set(0, 0.285, 0.245);
      torsoGroup.add(belly);

      const crimsonMat = makeGlossMat(bag, '#E5355B', { roughness: 0.28, side: THREE.DoubleSide });
      // Shoulder mantle torus
      const mantle = makeMesh(bag.geo(new THREE.TorusGeometry(0.245, 0.058, 12, 26)), crimsonMat);
      mantle.rotation.set(Math.PI / 2 - 0.1, 0, 0);
      mantle.scale.set(1.12, 1.0, 0.78);
      mantle.position.set(0, 0.495, -0.01);
      torsoGroup.add(mantle);

      // Flowing pleated cape draped behind the back
      const capePivot = new THREE.Group();
      capePivot.position.set(0, 0.49, -0.18);
      const capePts = [
        new THREE.Vector2(0.23, 0.0),
        new THREE.Vector2(0.3, -0.12),
        new THREE.Vector2(0.39, -0.26),
        new THREE.Vector2(0.46, -0.39),
      ];
      const capeGeo = bag.geo(new THREE.LatheGeometry(capePts, 24, Math.PI * 0.54, Math.PI * 0.92));
      const pos = capeGeo.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const ny = THREE.MathUtils.clamp(-y / 0.39, 0, 1);
        const angle = Math.atan2(x, -z);
        const pleat = Math.cos(angle * 5) * 0.032 * ny;
        const flare = 0.075 * ny * ny;
        pos.setZ(i, z - pleat - flare + 0.12);
      }
      capeGeo.computeVertexNormals();
      const capeMesh = makeMesh(capeGeo, crimsonMat);
      capePivot.add(capeMesh);
      torsoGroup.add(capePivot);
      style.capePivot = capePivot;

      // Golden 5-point star clasp at throat
      const starGeo = bag.geo(
        new THREE.ExtrudeGeometry(createStar5Shape(0.068, 0.034), {
          depth: 0.022,
          bevelEnabled: true,
          bevelSize: 0.008,
          bevelThickness: 0.008,
          bevelSegments: 2,
        })
      );
      const clasp = makeMesh(starGeo, makeGoldMat(bag));
      clasp.position.set(0, 0.475, 0.278);
      clasp.rotation.x = -0.22;
      torsoGroup.add(clasp);
      break;
    }

    case 'overalls': {
      style.sleeveHex = '#FFF0B8';
      // Warm butter tee underneath
      addShell(makeVinylMat(bag, '#FFF0B8'), 0.015);

      const denimMat = makeVinylMat(bag, '#4E8FE0', { roughness: 0.48 });
      const denimDark = makeVinylMat(bag, '#3A76C4', { roughness: 0.5 });

      // Lower denim overalls body
      addShell(denimMat, 0.028, 0.09, 0.33);

      // Front denim bib
      const bibShape = new THREE.Shape();
      bibShape.moveTo(-0.145, 0.11);
      bibShape.lineTo(0.145, 0.11);
      bibShape.lineTo(0.165, -0.055);
      bibShape.lineTo(-0.165, -0.055);
      bibShape.closePath();
      const bibGeo = bag.geo(
        new THREE.ExtrudeGeometry(bibShape, { depth: 0.034, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 })
      );
      const bib = makeMesh(bibGeo, denimMat);
      bib.position.set(0, 0.335, 0.284);
      bib.rotation.x = -0.18;
      torsoGroup.add(bib);

      // Bib pocket
      const pkt = makeMesh(bag.geo(new THREE.BoxGeometry(0.145, 0.085, 0.022)), denimDark);
      pkt.position.set(0, 0.325, 0.324);
      pkt.rotation.x = -0.18;
      torsoGroup.add(pkt);

      // Twin straps & brass buttons
      const goldMat = makeGoldMat(bag);
      for (const side of [-1, 1]) {
        const strapCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.115, 0.43, 0.265),
          new THREE.Vector3(side * 0.135, 0.535, 0.08),
          new THREE.Vector3(side * 0.125, 0.50, -0.16),
          new THREE.Vector3(side * 0.115, 0.33, -0.275),
        ]);
        const strap = makeMesh(bag.geo(new THREE.TubeGeometry(strapCurve, 16, 0.024, 8, false)), denimMat);
        torsoGroup.add(strap);

        const btn = makeMesh(bag.geo(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 12)), goldMat);
        btn.rotation.x = Math.PI / 2 - 0.2;
        btn.position.set(side * 0.112, 0.425, 0.304);
        torsoGroup.add(btn);
      }
      break;
    }

    case 'kimono': {
      style.sleeveHex = '#FFA3BF';
      style.cuffHex = '#FFEAF1';
      const tex = createKimonoTexture(bag);
      const robeMat = makeVinylMat(bag, tex ? '#FFFFFF' : '#FFA3BF', {
        ...(tex ? { map: tex } : {}),
        roughness: 0.4,
      });
      addShell(robeMat, 0.019, 0.09, 0.57);

      // White inner juban collar & crossover deep-pink lapels (left-over-right)
      const whiteMat = makeVinylMat(bag, '#FFFFFF');
      const lapelMat = makeVinylMat(bag, '#FF6894');
      for (const side of [-1, 1]) {
        const inner = makeMesh(bag.geo(new THREE.BoxGeometry(0.04, 0.19, 0.032)), whiteMat);
        inner.position.set(side * 0.06, 0.46, 0.258);
        inner.rotation.set(-0.24, side * 0.26, side * 0.56);
        torsoGroup.add(inner);

        const outer = makeMesh(bag.geo(new THREE.BoxGeometry(0.048, 0.24, 0.034)), lapelMat);
        outer.position.set(side * 0.088, 0.435, side === -1 ? 0.272 : 0.266);
        outer.rotation.set(-0.22, side * 0.3, side * 0.58);
        torsoGroup.add(outer);
      }

      // Bright coral obi sash + golden obijime cord
      const obiMat = makeGlossMat(bag, '#FF5476', { roughness: 0.3 });
      const obiGeo = bag.geo(new THREE.CylinderGeometry(0.322, 0.335, 0.125, 28, 1, true));
      const obi = makeMesh(obiGeo, obiMat);
      obi.scale.set(1.02, 1.0, 0.95);
      obi.position.y = 0.285;
      torsoGroup.add(obi);

      const cord = makeMesh(bag.geo(new THREE.TorusGeometry(0.326, 0.014, 8, 28)), makeGoldMat(bag));
      cord.rotation.x = Math.PI / 2;
      cord.scale.set(1.02, 0.95, 1.0);
      cord.position.y = 0.285;
      torsoGroup.add(cord);

      // Plump 3D coral obi bow + hanging tails on the back
      const bowGroup = new THREE.Group();
      bowGroup.position.set(0, 0.3, -0.325);
      const loopGeo = bag.geo(new THREE.BoxGeometry(0.14, 0.095, 0.068));
      for (const side of [-1, 1]) {
        const loop = makeMesh(loopGeo, obiMat);
        loop.position.set(side * 0.095, 0.015, -0.02);
        loop.rotation.set(0.12, -side * 0.28, -side * 0.2);
        bowGroup.add(loop);

        const tail = makeMesh(bag.geo(new THREE.BoxGeometry(0.068, 0.15, 0.028)), obiMat);
        tail.position.set(side * 0.055, -0.1, -0.028);
        tail.rotation.set(0.22, -side * 0.1, side * 0.2);
        bowGroup.add(tail);
      }
      const knot = makeMesh(bag.geo(new THREE.BoxGeometry(0.072, 0.088, 0.082)), obiMat);
      bowGroup.add(knot);
      torsoGroup.add(bowGroup);
      break;
    }

    case 'vest': {
      style.sleeveHex = '#FFFFFF';
      const tex = createVestTexture(bag);
      const vestMat = makeVinylMat(bag, tex ? '#FFFFFF' : '#F5C047', {
        ...(tex ? { map: tex } : {}),
        roughness: 0.48,
      });
      addShell(vestMat, 0.018);

      // White shirt V-collar
      const whiteMat = makeVinylMat(bag, '#FFFFFF');
      const vShape = new THREE.Shape();
      vShape.moveTo(-0.12, 0.1);
      vShape.lineTo(0.12, 0.1);
      vShape.lineTo(0, -0.09);
      vShape.closePath();
      const vShirt = makeMesh(
        bag.geo(new THREE.ExtrudeGeometry(vShape, { depth: 0.028, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 })),
        whiteMat
      );
      vShirt.position.set(0, 0.44, 0.258);
      vShirt.rotation.x = -0.26;
      torsoGroup.add(vShirt);

      // Preppy collar ring
      const collar = makeMesh(bag.geo(new THREE.TorusGeometry(0.22, 0.032, 10, 24)), whiteMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, 0.505, 0.01);
      torsoGroup.add(collar);

      // Cute mini emerald necktie
      const tieMat = makeGlossMat(bag, '#22A861');
      const tieKnot = makeMesh(bag.geo(new THREE.SphereGeometry(0.032, 10, 8)), tieMat);
      tieKnot.position.set(0, 0.475, 0.285);
      torsoGroup.add(tieKnot);
      const tieBlade = makeMesh(bag.geo(new THREE.ConeGeometry(0.038, 0.145, 4)), tieMat);
      tieBlade.rotation.set(Math.PI - 0.18, Math.PI / 4, 0);
      tieBlade.scale.set(1.0, 1.0, 0.35);
      tieBlade.position.set(0, 0.39, 0.304);
      torsoGroup.add(tieBlade);
      break;
    }

    case 'pajama': {
      style.sleeveHex = '#A8B9FF';
      style.cuffHex = '#FFFFFF';
      const tex = createPajamaTexture(bag);
      const pjMat = makeVinylMat(bag, tex ? '#FFFFFF' : '#A8B9FF', {
        ...(tex ? { map: tex } : {}),
        roughness: 0.45,
      });
      addShell(pjMat, 0.018);

      // Cute rounded white Peter-Pan twin collar flaps
      const whiteMat = makeVinylMat(bag, '#FFFFFF');
      const flapGeo = bag.geo(new THREE.SphereGeometry(0.11, 16, 12));
      for (const side of [-1, 1]) {
        const f = makeMesh(flapGeo, whiteMat);
        f.scale.set(1.18, 0.28, 0.85);
        f.position.set(side * 0.115, 0.505, 0.185);
        f.rotation.set(0.32, side * 0.45, -side * 0.25);
        torsoGroup.add(f);
      }
      break;
    }
  }

  return style;
}

// ---------------------------------------------------------------------------
// Hat builder (with species-specific accurate anchoring!)
// ---------------------------------------------------------------------------

function getHatAnchor(species: SpeciesId, hat: HatId): { y: number; z: number; scale: number } {
  const isWide = WIDE_HATS.has(hat);
  switch (species) {
    case 'bunny':
      return isWide
        ? { y: 0.81, z: 0.055, scale: 0.74 }
        : { y: 0.79, z: 0.045, scale: 0.78 };
    case 'frog':
      return isWide
        ? { y: 0.772, z: -0.095, scale: 0.72 }
        : { y: 0.768, z: 0.015, scale: 0.74 };
    case 'cat':
      return isWide
        ? { y: 0.808, z: 0.02, scale: 0.84 }
        : { y: 0.79, z: 0.01, scale: 0.92 };
    case 'bear':
      return isWide
        ? { y: 0.802, z: 0.015, scale: 0.84 }
        : { y: 0.79, z: 0.01, scale: 0.9 };
    case 'duck':
      return { y: 0.792, z: 0.01, scale: 0.96 };
    case 'puppy':
    default:
      return { y: 0.79, z: 0.01, scale: 0.98 };
  }
}

function buildHat(
  bag: ResourceBag,
  headPivot: THREE.Group,
  hat: HatId,
  species: SpeciesId
): { sproutPivot?: THREE.Group } {
  if (hat === 'none') return {};

  // Headphones wrap naturally around the sides of the head
  if (hat === 'headphones') {
    const isFrog = species === 'frog';
    const [sx, sy] = getHeadScale(species);
    const cupX = HEAD_R * sx + 0.025;
    const cupY = HEAD_CENTER_Y + (isFrog ? -0.04 : 0.01);
    const archTop = HEAD_CENTER_Y + HEAD_R * sy + (isFrog ? 0.16 : 0.11);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-cupX, cupY + 0.04, 0),
      new THREE.Vector3(-cupX * 0.98, archTop * 0.78, 0),
      new THREE.Vector3(-cupX * 0.56, archTop, 0),
      new THREE.Vector3(0, archTop + 0.035, 0),
      new THREE.Vector3(cupX * 0.56, archTop, 0),
      new THREE.Vector3(cupX * 0.98, archTop * 0.78, 0),
      new THREE.Vector3(cupX, cupY + 0.04, 0),
    ]);
    const bandMat = makeGlossMat(bag, '#FF7592', { roughness: 0.28 });
    const band = makeMesh(bag.geo(new THREE.TubeGeometry(curve, 28, 0.044, 12, false)), bandMat);
    headPivot.add(band);

    // Cream cushioned top headband pad
    const padMat = makeVinylMat(bag, '#FFF8EE');
    const glowMat = bag.mat(
      new THREE.MeshStandardMaterial({
        color: '#FFF0A8',
        emissive: '#FFD04D',
        emissiveIntensity: 0.85,
        roughness: 0.2,
      })
    );
    const cupGeo = bag.geo(new THREE.CylinderGeometry(0.145, 0.132, 0.115, 22));
    const cushionGeo = bag.geo(new THREE.TorusGeometry(0.122, 0.042, 10, 22));
    const ringGeo = bag.geo(new THREE.TorusGeometry(0.1, 0.016, 8, 22));

    for (const side of [-1, 1]) {
      const cup = makeMesh(cupGeo, bandMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(side * (cupX + 0.04), cupY, 0.01);
      headPivot.add(cup);

      const cushion = makeMesh(cushionGeo, padMat);
      cushion.rotation.y = Math.PI / 2;
      cushion.position.set(side * (cupX - 0.002), cupY, 0.01);
      headPivot.add(cushion);

      const glow = makeMesh(ringGeo, glowMat, false);
      glow.rotation.y = Math.PI / 2;
      glow.position.set(side * (cupX + 0.098), cupY, 0.01);
      headPivot.add(glow);
    }
    return {};
  }

  const anchor = getHatAnchor(species, hat);
  const root = new THREE.Group();
  root.position.set(0, anchor.y, anchor.z);
  root.scale.setScalar(anchor.scale);
  headPivot.add(root);

  switch (hat) {
    case 'crown': {
      const goldMat = makeGoldMat(bag, '#FFD04D');
      const pearlMat = makeGoldMat(bag, '#FFF1B8', { metalness: 0.35 });
      const velvetMat = makeVinylMat(bag, '#D9385A', { roughness: 0.55 });
      root.rotation.z = 0.06;

      // Flared beveled base band
      const bandPts = [
        new THREE.Vector2(0.165, -0.02),
        new THREE.Vector2(0.185, 0.0),
        new THREE.Vector2(0.205, 0.095),
        new THREE.Vector2(0.185, 0.105),
        new THREE.Vector2(0.16, 0.02),
      ];
      root.add(makeMesh(bag.geo(new THREE.LatheGeometry(bandPts, 24)), goldMat));

      // Subtle crimson velvet cushion inside
      const cushion = makeMesh(bag.geo(new THREE.SphereGeometry(0.155, 16, 12)), velvetMat);
      cushion.scale.set(1.0, 0.52, 1.0);
      cushion.position.y = 0.045;
      root.add(cushion);

      // 5 pointed gold spikes + pearl tips + ruby/sapphire/emerald gems
      const spikeGeo = bag.geo(new THREE.ConeGeometry(0.056, 0.155, 12));
      const pearlGeo = bag.geo(new THREE.SphereGeometry(0.028, 10, 8));
      const gemGeo = bag.geo(new THREE.OctahedronGeometry(0.03, 1));
      const gemColors = ['#FF3D68', '#339BFF', '#24C76E', '#339BFF', '#FF3D68'];

      for (let i = 0; i < 5; i++) {
        // i = 0 directly faces +Z (front center!)
        const a = (i / 5) * Math.PI * 2;
        const sx = Math.sin(a) * 0.185;
        const sz = Math.cos(a) * 0.185;
        const spike = makeMesh(spikeGeo, goldMat);
        spike.position.set(sx * 1.06, 0.145, sz * 1.06);
        spike.rotation.set(Math.cos(a) * 0.18, 0, -Math.sin(a) * 0.18);
        root.add(spike);

        const pearl = makeMesh(pearlGeo, pearlMat);
        pearl.position.set(sx * 1.15, 0.228, sz * 1.15);
        root.add(pearl);

        const gem = makeMesh(
          gemGeo,
          makeGlossMat(bag, gemColors[i], {
            emissive: gemColors[i],
            emissiveIntensity: 0.25,
            roughness: 0.12,
          })
        );
        gem.scale.set(1.0, 1.1, 0.58);
        gem.position.set(Math.sin(a) * 0.198, 0.048, Math.cos(a) * 0.198);
        gem.lookAt(Math.sin(a) * 2, 0.048, Math.cos(a) * 2);
        root.add(gem);
      }
      break;
    }

    case 'tophat': {
      root.rotation.set(-0.04, 0, 0.1);
      const silkMat = makeGlossMat(bag, '#352B31', { roughness: 0.26, metalness: 0.08 });
      const ribbonMat = makeGlossMat(bag, '#FF4268', { roughness: 0.24 });
      const goldMat = makeGoldMat(bag);

      // Wide curved brim
      const brimPts = [
        new THREE.Vector2(0.0, -0.015),
        new THREE.Vector2(0.28, -0.01),
        new THREE.Vector2(0.325, 0.016),
        new THREE.Vector2(0.31, 0.032),
        new THREE.Vector2(0.2, 0.022),
      ];
      root.add(makeMesh(bag.geo(new THREE.LatheGeometry(brimPts, 28)), silkMat));

      // Tall slightly flared silk crown
      const crownPts = [
        new THREE.Vector2(0.19, 0.015),
        new THREE.Vector2(0.198, 0.1),
        new THREE.Vector2(0.228, 0.34),
        new THREE.Vector2(0.212, 0.365),
        new THREE.Vector2(0.0, 0.37),
      ];
      root.add(makeMesh(bag.geo(new THREE.LatheGeometry(crownPts, 28)), silkMat));

      // Crimson ribbon band
      const ribbon = makeMesh(bag.geo(new THREE.CylinderGeometry(0.205, 0.197, 0.075, 28)), ribbonMat);
      ribbon.position.y = 0.068;
      root.add(ribbon);

      // Gold front buckle
      const buckle = makeMesh(bag.geo(new THREE.BoxGeometry(0.088, 0.078, 0.028)), goldMat);
      buckle.position.set(0, 0.068, 0.196);
      root.add(buckle);
      const inner = makeMesh(bag.geo(new THREE.BoxGeometry(0.044, 0.038, 0.034)), silkMat);
      inner.position.set(0, 0.068, 0.198);
      root.add(inner);
      break;
    }

    case 'beret': {
      root.rotation.set(-0.08, 0, 0.18);
      root.position.y -= 0.018;
      const pinkMat = makeVinylMat(bag, '#FF688A', { roughness: 0.38 });
      const pts = [
        new THREE.Vector2(0.21, -0.015),
        new THREE.Vector2(0.285, 0.035),
        new THREE.Vector2(0.32, 0.095),
        new THREE.Vector2(0.28, 0.16),
        new THREE.Vector2(0.16, 0.195),
        new THREE.Vector2(0.0, 0.2),
      ];
      const cap = makeMesh(bag.geo(new THREE.LatheGeometry(pts, 28)), pinkMat);
      cap.scale.set(1.06, 0.96, 1.0);
      root.add(cap);

      // Tiny dark-cocoa curved stem on top
      const stemCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.185, 0),
        new THREE.Vector3(0.012, 0.235, 0),
        new THREE.Vector3(0.028, 0.265, -0.008),
      ]);
      root.add(makeMesh(bag.geo(new THREE.TubeGeometry(stemCurve, 8, 0.016, 8, false)), makeVinylMat(bag, INK)));
      break;
    }

    case 'bow': {
      root.position.y += 0.025;
      root.position.z += 0.02;
      const pinkMat = makeGlossMat(bag, '#FF6F94', { roughness: 0.22 });
      const pearlMat = makeGlossMat(bag, '#FFF2F6', { roughness: 0.14, metalness: 0.08 });

      const loopGeo = bag.geo(new THREE.SphereGeometry(0.135, 20, 16));
      for (const side of [-1, 1]) {
        const loop = makeMesh(loopGeo, pinkMat);
        loop.scale.set(1.38, 0.92, 0.62);
        loop.position.set(side * 0.165, 0.055, 0);
        loop.rotation.set(0.08, -side * 0.24, side * 0.22);
        root.add(loop);

        // Cute tiny glossy cream highlight dot on each loop
        const dot = makeMesh(bag.geo(new THREE.SphereGeometry(0.026, 10, 8)), pearlMat);
        dot.position.set(side * 0.185, 0.075, 0.075);
        root.add(dot);
      }
      // Glossy pearl-pink center knot
      const knot = makeMesh(bag.geo(new THREE.SphereGeometry(0.078, 16, 14)), pearlMat);
      knot.scale.set(0.95, 1.0, 0.88);
      knot.position.set(0, 0.045, 0.025);
      root.add(knot);
      break;
    }

    case 'witch': {
      root.rotation.set(-0.04, 0, 0.08);
      const plumMat = makeVinylMat(bag, '#6B5A9E', { roughness: 0.36 });
      const goldMat = makeGoldMat(bag);

      // Wavy wide brim
      const brimGeo = bag.geo(new THREE.CylinderGeometry(0.36, 0.38, 0.028, 30));
      const bPos = brimGeo.getAttribute('position');
      for (let i = 0; i < bPos.count; i++) {
        const x = bPos.getX(i);
        const z = bPos.getZ(i);
        const r = Math.hypot(x, z);
        if (r > 0.16) {
          const a = Math.atan2(z, x);
          bPos.setY(i, bPos.getY(i) + Math.cos(a * 3) * 0.02 * ((r - 0.16) / 0.22));
        }
      }
      brimGeo.computeVertexNormals();
      const brim = makeMesh(brimGeo, plumMat);
      brim.position.y = 0.008;
      root.add(brim);

      // Crooked bent pointed cone
      const coneGeo = bag.geo(new THREE.ConeGeometry(0.215, 0.42, 22, 10));
      coneGeo.translate(0, 0.21, 0);
      const cPos = coneGeo.getAttribute('position');
      for (let i = 0; i < cPos.count; i++) {
        const y = cPos.getY(i);
        const ny = y / 0.42;
        const bend = ny * ny * 0.15;
        cPos.setX(i, cPos.getX(i) + bend);
        cPos.setZ(i, cPos.getZ(i) - ny * ny * 0.04);
      }
      coneGeo.computeVertexNormals();
      root.add(makeMesh(coneGeo, plumMat));

      // Golden band + buckle
      const band = makeMesh(bag.geo(new THREE.TorusGeometry(0.205, 0.028, 10, 26)), goldMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.048;
      root.add(band);

      const buckle = makeMesh(bag.geo(new THREE.BoxGeometry(0.088, 0.072, 0.032)), goldMat);
      buckle.position.set(0, 0.048, 0.212);
      root.add(buckle);

      // Tiny golden star charm near the crooked tip
      const starGeo = bag.geo(
        new THREE.ExtrudeGeometry(createStar5Shape(0.052, 0.024), {
          depth: 0.015,
          bevelEnabled: true,
          bevelSize: 0.004,
          bevelThickness: 0.004,
          bevelSegments: 2,
        })
      );
      const star = makeMesh(starGeo, makeGoldMat(bag, '#FFE47A'));
      star.position.set(0.155, 0.41, -0.02);
      star.rotation.z = -0.35;
      root.add(star);
      break;
    }

    case 'cap': {
      root.position.y -= 0.04;
      const blueMat = makeVinylMat(bag, '#4DA8FF', { roughness: 0.36 });
      const creamMat = makeVinylMat(bag, '#FFF8EA', { roughness: 0.36 });
      const goldMat = makeGoldMat(bag);

      // Cap dome
      const dome = makeMesh(
        bag.geo(new THREE.SphereGeometry(0.285, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.54)),
        blueMat
      );
      dome.scale.set(1.04, 0.88, 1.04);
      root.add(dome);

      // Cream top button
      const btn = makeMesh(bag.geo(new THREE.SphereGeometry(0.036, 12, 10)), goldMat);
      btn.position.y = 0.258;
      root.add(btn);

      // Cream front badge & golden star emblem on cap
      const badge = makeMesh(bag.geo(new THREE.CylinderGeometry(0.068, 0.068, 0.016, 18)), creamMat);
      badge.rotation.x = Math.PI / 2 - 0.32;
      badge.position.set(0, 0.125, 0.266);
      root.add(badge);
      const starGeo = bag.geo(
        new THREE.ExtrudeGeometry(createStar5Shape(0.042, 0.02), {
          depth: 0.012,
          bevelEnabled: false,
        })
      );
      const star = makeMesh(starGeo, goldMat);
      star.position.set(0, 0.128, 0.278);
      star.rotation.x = -0.32;
      root.add(star);

      // Curved forward cream visor
      const visor = makeMesh(bag.geo(new THREE.CylinderGeometry(0.255, 0.275, 0.028, 22, 1, false, -0.85, 1.7)), creamMat);
      visor.scale.set(1.02, 1.0, 1.38);
      visor.position.set(0, 0.008, 0.14);
      visor.rotation.x = 0.16;
      root.add(visor);
      break;
    }

    case 'sprout': {
      const sproutPivot = new THREE.Group();
      root.add(sproutPivot);
      const stemCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.02, 0),
        new THREE.Vector3(0.005, 0.09, 0),
        new THREE.Vector3(0.02, 0.19, 0.005),
      ]);
      sproutPivot.add(
        makeMesh(bag.geo(new THREE.TubeGeometry(stemCurve, 12, 0.022, 10, false)), makeVinylMat(bag, '#1F944F'))
      );

      const leafGeo = bag.geo(
        new THREE.ExtrudeGeometry(createLeafShape(0.11, 0.22), {
          depth: 0.022,
          bevelEnabled: true,
          bevelSize: 0.012,
          bevelThickness: 0.012,
          bevelSegments: 3,
        })
      );
      const leftLeaf = makeMesh(leafGeo, makeGlossMat(bag, '#3CD079', { roughness: 0.28 }));
      leftLeaf.position.set(0.015, 0.175, 0);
      leftLeaf.rotation.set(0.18, 0.22, 1.02);
      sproutPivot.add(leftLeaf);

      const rightLeaf = makeMesh(leafGeo, makeGlossMat(bag, '#6AE699', { roughness: 0.28 }));
      rightLeaf.position.set(0.02, 0.185, 0);
      rightLeaf.rotation.set(-0.12, -0.2, -0.82);
      rightLeaf.scale.setScalar(1.06);
      sproutPivot.add(rightLeaf);
      return { sproutPivot };
    }

    case 'chef': {
      const whiteMat = makeVinylMat(bag, '#FFFFFF', { roughness: 0.42 });
      const band = makeMesh(bag.geo(new THREE.CylinderGeometry(0.225, 0.215, 0.115, 24)), makeVinylMat(bag, '#FFFBF4'));
      band.position.y = 0.05;
      root.add(band);

      // Cute coral accent ribbon around toque band
      const stripe = makeMesh(bag.geo(new THREE.TorusGeometry(0.222, 0.012, 8, 24)), makeGlossMat(bag, '#FF5E7E'));
      stripe.rotation.x = Math.PI / 2;
      stripe.position.y = 0.045;
      root.add(stripe);

      // Puffy pleated cloud crown
      const puffGeo = bag.geo(new THREE.SphereGeometry(0.135, 16, 14));
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const p = makeMesh(puffGeo, whiteMat);
        p.position.set(Math.cos(a) * 0.175, 0.195, Math.sin(a) * 0.175);
        p.scale.set(1.0, 0.92, 1.0);
        root.add(p);
      }
      const topPuff = makeMesh(bag.geo(new THREE.SphereGeometry(0.185, 18, 16)), whiteMat);
      topPuff.scale.set(1.12, 0.9, 1.12);
      topPuff.position.y = 0.265;
      root.add(topPuff);
      break;
    }
  }

  return {};
}

// ---------------------------------------------------------------------------
// Accessory builder (eyewear, cheek hearts, and held paw props)
// ---------------------------------------------------------------------------

function buildHeadAccessory(
  bag: ResourceBag,
  headPivot: THREE.Group,
  accessory: AccessoryId,
  species: SpeciesId
): void {
  if (accessory === 'none' || HELD_ACCESSORIES.has(accessory)) return;

  const eyes = getEyeAnchors(species);

  if (accessory === 'glasses') {
    const goldMat = makeGoldMat(bag, '#F7C443');
    const lensMat = bag.mat(
      new THREE.MeshStandardMaterial({
        color: '#E6F6FF',
        transparent: true,
        opacity: 0.22,
        roughness: 0.08,
        metalness: 0.1,
        depthWrite: false,
      })
    );
    const rimGeo = bag.geo(new THREE.TorusGeometry(eyes.lensR, 0.014, 10, 26));
    const lensGeo = bag.geo(new THREE.CircleGeometry(eyes.lensR - 0.008, 22));

    for (const [pos, yaw, side] of [
      [eyes.left, eyes.leftYaw, -1],
      [eyes.right, eyes.rightYaw, 1],
    ] as const) {
      const g = new THREE.Group();
      g.position.copy(pos);
      g.rotation.y = yaw;
      g.add(makeMesh(rimGeo, goldMat));
      g.add(makeMesh(lensGeo, lensMat, false));

      if (!eyes.isFrog) {
        const arm = makeMesh(bag.geo(new THREE.BoxGeometry(0.018, 0.018, 0.18)), goldMat);
        arm.rotation.y = side * 0.22;
        arm.position.set(side * (eyes.lensR + 0.008), 0.008, -0.095);
        g.add(arm);
      }
      headPivot.add(g);
    }

    // Arched golden nose bridge
    const bridgeL = eyes.left.clone().add(new THREE.Vector3(eyes.lensR * 0.88, 0.012, 0.012));
    const bridgeR = eyes.right.clone().add(new THREE.Vector3(-eyes.lensR * 0.88, 0.012, 0.012));
    const mid = bridgeL.clone().add(bridgeR).multiplyScalar(0.5);
    mid.y += 0.032;
    mid.z += 0.018;
    const bridgeCurve = new THREE.CatmullRomCurve3([bridgeL, mid, bridgeR]);
    headPivot.add(makeMesh(bag.geo(new THREE.TubeGeometry(bridgeCurve, 12, 0.012, 8, false)), goldMat));
    return;
  }

  if (accessory === 'starshades') {
    const goldMat = makeGoldMat(bag, '#FFC947');
    const lensMat = makeGlossMat(bag, '#482B54', { roughness: 0.12, metalness: 0.18 });
    const glintMat = makeGlossMat(bag, '#FFFFFF', { roughness: 0.1 });

    const outerGeo = bag.geo(
      new THREE.ExtrudeGeometry(createStar5Shape(eyes.lensR * 1.38, eyes.lensR * 0.68), {
        depth: 0.022,
        bevelEnabled: true,
        bevelSize: 0.008,
        bevelThickness: 0.008,
        bevelSegments: 2,
      })
    );
    const innerGeo = bag.geo(
      new THREE.ExtrudeGeometry(createStar5Shape(eyes.lensR * 1.0, eyes.lensR * 0.48), {
        depth: 0.028,
        bevelEnabled: false,
      })
    );

    for (const [pos, yaw, side] of [
      [eyes.left, eyes.leftYaw, -1],
      [eyes.right, eyes.rightYaw, 1],
    ] as const) {
      const g = new THREE.Group();
      g.position.copy(pos);
      g.position.z += 0.012;
      g.rotation.y = yaw;
      g.add(makeMesh(outerGeo, goldMat));
      const lens = makeMesh(innerGeo, lensMat);
      lens.position.z = 0.004;
      g.add(lens);
      const glint = makeMesh(bag.geo(new THREE.BoxGeometry(0.018, 0.068, 0.01)), glintMat, false);
      glint.position.set(-0.028, 0.015, 0.032);
      glint.rotation.z = -0.62;
      g.add(glint);

      if (!eyes.isFrog) {
        const arm = makeMesh(bag.geo(new THREE.BoxGeometry(0.02, 0.024, 0.18)), goldMat);
        arm.position.set(side * (eyes.lensR * 1.05), 0.015, -0.09);
        arm.rotation.y = side * 0.22;
        g.add(arm);
      }
      headPivot.add(g);
    }

    const bridgeL = eyes.left.clone().add(new THREE.Vector3(eyes.lensR * 0.72, 0.015, 0.025));
    const bridgeR = eyes.right.clone().add(new THREE.Vector3(-eyes.lensR * 0.72, 0.015, 0.025));
    const mid = bridgeL.clone().add(bridgeR).multiplyScalar(0.5);
    mid.z += 0.025;
    headPivot.add(
      makeMesh(bag.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([bridgeL, mid, bridgeR]), 10, 0.018, 8, false)), goldMat)
    );
    return;
  }

  if (accessory === 'monocle') {
    const goldMat = makeGoldMat(bag, '#FFC947');
    const lensMat = bag.mat(
      new THREE.MeshStandardMaterial({
        color: '#D8F2FF',
        transparent: true,
        opacity: 0.28,
        roughness: 0.06,
        metalness: 0.12,
        depthWrite: false,
      })
    );
    const g = new THREE.Group();
    g.position.copy(eyes.right);
    g.rotation.y = eyes.rightYaw;
    g.add(makeMesh(bag.geo(new THREE.TorusGeometry(eyes.lensR, 0.02, 12, 26)), goldMat));
    g.add(makeMesh(bag.geo(new THREE.TorusGeometry(eyes.lensR + 0.018, 0.008, 8, 26)), goldMat));
    g.add(makeMesh(bag.geo(new THREE.CircleGeometry(eyes.lensR - 0.01, 22)), lensMat, false));
    headPivot.add(g);

    // Delicate hanging gold chain curving down-right
    const start = eyes.right.clone().add(new THREE.Vector3(eyes.lensR * 0.9, -0.02, -0.02));
    const chainCurve = new THREE.CatmullRomCurve3([
      start,
      start.clone().add(new THREE.Vector3(0.095, -0.11, -0.015)),
      start.clone().add(new THREE.Vector3(0.085, -0.24, -0.055)),
      start.clone().add(new THREE.Vector3(-0.02, -0.34, -0.075)),
    ]);
    headPivot.add(makeMesh(bag.geo(new THREE.TubeGeometry(chainCurve, 18, 0.009, 8, false)), goldMat));
    return;
  }

  if (accessory === 'hearts') {
    const heartMat = makeGlossMat(bag, '#FF4F78', { roughness: 0.16 });
    const heartGeo = bag.geo(
      new THREE.ExtrudeGeometry(createHeartShape(0.042), {
        depth: 0.016,
        bevelEnabled: true,
        bevelSize: 0.008,
        bevelThickness: 0.008,
        bevelSegments: 2,
      })
    );
    const cy = species === 'frog' ? 148 : CHEEK_CY;
    for (const [cx, side] of [
      [CHEEK_LX, -1],
      [CHEEK_RX, 1],
    ] as const) {
      const h = makeMesh(heartGeo, heartMat);
      h.position.copy(faceCanvasToHead(cx, cy, species, 0.018));
      h.rotation.set(0.14, faceCanvasYaw(cx), side * -0.24);
      headPivot.add(h);
    }
  }
}

function buildHeldProp(bag: ResourceBag, accessory: AccessoryId): THREE.Group | null {
  const g = new THREE.Group();

  if (accessory === 'boba') {
    // Warm milk-tea liquid inside
    const tea = makeMesh(
      bag.geo(new THREE.CylinderGeometry(0.102, 0.074, 0.175, 20)),
      makeGlossMat(bag, '#E2B07E', { roughness: 0.24 })
    );
    tea.position.y = -0.012;
    g.add(tea);

    // Glossy dark-brown tapioca pearls tucked around the bottom edge
    const pearlMat = makeGlossMat(bag, '#2D1A11', { roughness: 0.14 });
    const pearlGeo = bag.geo(new THREE.SphereGeometry(0.023, 10, 8));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const p = makeMesh(pearlGeo, pearlMat, false);
      const r = i % 2 === 0 ? 0.062 : 0.066;
      p.position.set(Math.cos(a) * r, i % 2 === 0 ? -0.08 : -0.056, Math.sin(a) * r);
      g.add(p);
    }

    // Translucent clear cup wall
    const cupMat = bag.mat(
      new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        transparent: true,
        opacity: 0.36,
        roughness: 0.08,
        metalness: 0.05,
        depthWrite: false,
      })
    );
    const cup = makeMesh(bag.geo(new THREE.CylinderGeometry(0.114, 0.084, 0.225, 20)), cupMat, false);
    cup.renderOrder = 3;
    g.add(cup);

    // Cream dome lid + crisp rim
    const lidMat = makeGlossMat(bag, '#FFF2F6', { roughness: 0.18 });
    const lid = makeMesh(
      bag.geo(new THREE.SphereGeometry(0.114, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)),
      lidMat
    );
    lid.scale.set(1.0, 0.62, 1.0);
    lid.position.y = 0.112;
    g.add(lid);

    const rim = makeMesh(bag.geo(new THREE.TorusGeometry(0.114, 0.015, 8, 22)), makeGlossMat(bag, '#FFFFFF'));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.112;
    g.add(rim);

    // Wide pink boba straw
    const straw = makeMesh(bag.geo(new THREE.CylinderGeometry(0.022, 0.022, 0.19, 12)), makeGlossMat(bag, '#FF6B8A'));
    straw.position.set(0.012, 0.215, 0);
    straw.rotation.z = -0.14;
    g.add(straw);
    return g;
  }

  if (accessory === 'moneybag') {
    const sackMat = makeVinylMat(bag, '#F2D29A', { roughness: 0.56 });
    const pts = [
      new THREE.Vector2(0.0, -0.13),
      new THREE.Vector2(0.105, -0.12),
      new THREE.Vector2(0.155, -0.04),
      new THREE.Vector2(0.14, 0.045),
      new THREE.Vector2(0.068, 0.105),
      new THREE.Vector2(0.056, 0.125),
      new THREE.Vector2(0.098, 0.175),
      new THREE.Vector2(0.075, 0.19),
      new THREE.Vector2(0.0, 0.16),
    ];
    g.add(makeMesh(bag.geo(new THREE.LatheGeometry(pts, 22)), sackMat));

    // Red cord tie
    const cordMat = makeGlossMat(bag, '#FF4769');
    const tie = makeMesh(bag.geo(new THREE.TorusGeometry(0.062, 0.018, 8, 18)), cordMat);
    tie.rotation.x = Math.PI / 2;
    tie.position.y = 0.12;
    g.add(tie);
    for (const side of [-1, 1]) {
      const end = makeMesh(bag.geo(new THREE.CapsuleGeometry(0.011, 0.036, 6, 8)), cordMat);
      end.position.set(side * 0.028, 0.088, 0.064);
      end.rotation.set(-0.3, 0, side * 0.45);
      g.add(end);
    }

    // Golden '$' emblem on front (and subtle back)
    const tex = createDollarBadgeTexture(bag);
    if (tex) {
      const badgeMat = bag.mat(
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
      );
      const badgeGeo = bag.geo(new THREE.PlaneGeometry(0.18, 0.18));
      const front = makeMesh(badgeGeo, badgeMat, false);
      front.position.set(0, -0.015, 0.152);
      front.renderOrder = 3;
      g.add(front);
    }
    return g;
  }

  if (accessory === 'daisy') {
    const greenMat = makeVinylMat(bag, '#2CC36B', { roughness: 0.36 });
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.02, -0.15, 0),
      new THREE.Vector3(0.0, 0.0, 0),
      new THREE.Vector3(0.015, 0.16, 0.01),
    ]);
    g.add(makeMesh(bag.geo(new THREE.TubeGeometry(stemCurve, 12, 0.018, 8, false)), greenMat));

    const leaf = makeMesh(
      bag.geo(new THREE.ExtrudeGeometry(createLeafShape(0.048, 0.11), { depth: 0.01, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2 })),
      greenMat
    );
    leaf.position.set(0.006, 0.02, 0);
    leaf.rotation.set(0.15, 0.2, -0.92);
    g.add(leaf);

    const head = new THREE.Group();
    head.position.set(0.018, 0.175, 0.015);
    head.rotation.x = 0.22;
    const petalMat = makeGlossMat(bag, '#FFFFFF', { roughness: 0.26 });
    const petalGeo = bag.geo(new THREE.SphereGeometry(0.042, 12, 10));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const p = makeMesh(petalGeo, petalMat);
      p.scale.set(0.76, 1.38, 0.45);
      p.position.set(Math.cos(a) * 0.072, Math.sin(a) * 0.072, 0);
      p.rotation.z = a - Math.PI / 2;
      head.add(p);
    }
    const center = makeMesh(bag.geo(new THREE.SphereGeometry(0.056, 14, 12)), makeGlossMat(bag, '#FFC947'));
    center.scale.set(1.0, 1.0, 0.62);
    head.add(center);
    g.add(head);
    return g;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Main MascotRig factory
// ---------------------------------------------------------------------------

interface AnimatedRefs {
  headPivot: THREE.Group;
  headTopMarker: THREE.Object3D;
  torsoGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  rightArmBaseEuler: THREE.Euler;
  leftFoot: THREE.Group;
  rightFoot: THREE.Group;
  tailPivot?: THREE.Group;
  leftEarPivot?: THREE.Group;
  rightEarPivot?: THREE.Group;
  capePivot?: THREE.Group;
  sproutPivot?: THREE.Group;
  duckLowerBeak?: THREE.Group;
  redrawFace: (mood: MascotMood, blinking: boolean) => void;
  holdingItem: boolean;
}

interface HopState {
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  duration: number;
  arcHeight: number;
  elapsed: number;
  onLand?: () => void;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

export function createMascotRig(
  avatar: AvatarConfig,
  opts: MascotRigOptions = {}
): MascotRig {
  const baseScale = opts.scale ?? 1;
  const showPedestal = opts.showPedestal ?? true;
  const feetBaseY = showPedestal ? PEDESTAL_TOP_Y : 0;

  const rigBag = new ResourceBag();
  let bodyBag = new ResourceBag();

  const group = new THREE.Group();
  const visualRoot = new THREE.Group();
  visualRoot.scale.setScalar(baseScale);
  group.add(visualRoot);

  // --- Soft contact shadow disc ---
  const shadowTex = createSoftRadialTexture(rigBag, 128, [
    [0, 'rgba(18, 52, 64, 0.42)'],
    [0.52, 'rgba(18, 52, 64, 0.22)'],
    [1, 'rgba(18, 52, 64, 0)'],
  ]);
  const shadowMat = rigBag.mat(
    new THREE.MeshBasicMaterial({
      ...(shadowTex ? { map: shadowTex } : {}),
      color: shadowTex ? '#FFFFFF' : '#163844',
      transparent: true,
      opacity: shadowTex ? 0.9 : 0.25,
      depthWrite: false,
    })
  );
  const shadowMesh = makeMesh(rigBag.geo(new THREE.PlaneGeometry(1.18, 1.18)), shadowMat, false);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = showPedestal ? 0.005 : 0.004;
  shadowMesh.renderOrder = 0;
  visualRoot.add(shadowMesh);

  // --- 3D Glowing Token Pedestal ---
  let pedestalRingMat: THREE.MeshStandardMaterial | null = null;
  let pedestalInlayMat: THREE.MeshStandardMaterial | null = null;
  let haloMesh: THREE.Mesh | null = null;
  let haloMat: THREE.MeshBasicMaterial | null = null;

  if (showPedestal) {
    const pedGroup = new THREE.Group();
    pedestalRingMat = makeGlossMat(rigBag, '#FF5A79', { roughness: 0.24, metalness: 0.14 });
    pedestalInlayMat = makeGlossMat(rigBag, '#FFFDF8', { roughness: 0.3, metalness: 0.04 });

    const basePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.455, 0.0),
      new THREE.Vector2(0.468, 0.03),
      new THREE.Vector2(0.448, 0.088),
      new THREE.Vector2(0.415, 0.104),
      new THREE.Vector2(0.0, 0.104),
    ];
    pedGroup.add(makeMesh(rigBag.geo(new THREE.LatheGeometry(basePts, 32)), pedestalRingMat));

    // Crisp ivory inner inlay disk
    const inlay = makeMesh(rigBag.geo(new THREE.CylinderGeometry(0.355, 0.365, 0.014, 30)), pedestalInlayMat);
    inlay.position.y = 0.101;
    pedGroup.add(inlay);

    // Gleaming ivory-gold beveled inner rim ring
    const rim = makeMesh(rigBag.geo(new THREE.TorusGeometry(0.388, 0.018, 10, 32)), makeGlossMat(rigBag, '#FFFDF7', { roughness: 0.2 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.1;
    pedGroup.add(rim);

    // Pulsing golden outer halo ring (visible when active)
    const haloTex = createHaloRingTexture(rigBag);
    haloMat = rigBag.mat(
      new THREE.MeshBasicMaterial({
        ...(haloTex ? { map: haloTex } : {}),
        color: '#FFD452',
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      })
    );
    haloMesh = makeMesh(rigBag.geo(new THREE.PlaneGeometry(1.36, 1.36)), haloMat, false);
    haloMesh.rotation.x = -Math.PI / 2;
    haloMesh.position.y = 0.012;
    haloMesh.visible = false;
    haloMesh.renderOrder = 1;
    pedGroup.add(haloMesh);

    visualRoot.add(pedGroup);
  }

  // --- Expressive In-Jail Look: Striped Prison Bandana + Ball-and-Chain + Orbiting Dizzy Stars ---
  const jailGroup = new THREE.Group();
  const barMat = rigBag.mat(
    new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.3,
      metalness: 0.68,
      emissive: '#1e293b',
      emissiveIntensity: 0.15,
    })
  );

  // Cute black-and-white striped prison bandana & inmate number tag wrapped around neck
  const stripeBundle = makeCanvas(256, 96);
  let stripeTex: THREE.CanvasTexture | null = null;
  if (stripeBundle) {
    const [sc, sctx] = stripeBundle;
    sctx.fillStyle = '#F8FAFC';
    sctx.fillRect(0, 0, sc.width, sc.height);
    sctx.fillStyle = '#1E293B';
    for (let sy = 0; sy < sc.height; sy += 24) {
      sctx.fillRect(0, sy, sc.width, 12);
    }
    // Crisp golden inmate tag on front center
    sctx.fillStyle = '#FACC15';
    sctx.fillRect(92, 22, 72, 52);
    sctx.strokeStyle = '#1E293B';
    sctx.lineWidth = 5;
    sctx.strokeRect(92, 22, 72, 52);
    sctx.fillStyle = '#1E293B';
    sctx.font = '900 28px sans-serif';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText('#01', 128, 49);
    stripeTex = makeCanvasTexture(rigBag, sc, true);
  }

  const bandanaMat = rigBag.mat(
    new THREE.MeshStandardMaterial({
      ...(stripeTex ? { map: stripeTex } : { color: '#1E293B' }),
      roughness: 0.52,
      metalness: 0.04,
    })
  );
  const bandanaCollar = makeMesh(
    rigBag.geo(new THREE.CylinderGeometry(0.32, 0.355, 0.16, 22, 1, true)),
    bandanaMat
  );
  bandanaCollar.position.set(0, feetBaseY + 0.51, 0.01);
  // Rotate so canvas center (u=0.5) faces +Z front
  bandanaCollar.rotation.y = Math.PI;
  jailGroup.add(bandanaCollar);

  // Cute chunky iron ball-and-chain resting beside left foot on pedestal
  const shackleBall = makeMesh(rigBag.geo(new THREE.SphereGeometry(0.11, 14, 12)), barMat);
  shackleBall.position.set(-0.34, feetBaseY + 0.11, 0.22);
  jailGroup.add(shackleBall);
  const chainGeo = rigBag.geo(new THREE.TorusGeometry(0.032, 0.01, 6, 10));
  for (let k = 0; k < 3; k++) {
    const link = makeMesh(chainGeo, barMat, false);
    link.position.set(-0.27 + k * 0.045, feetBaseY + 0.08 + k * 0.015, 0.18 - k * 0.035);
    link.rotation.set(k * 0.8, 0.4, k * 0.6);
    jailGroup.add(link);
  }

  // Orbiting gleaming 3D golden dizzy stars above the mascot's head!
  const dizzyOrbit = new THREE.Group();
  dizzyOrbit.position.set(0, feetBaseY + 1.48, 0);
  const dizzyStarMat = rigBag.mat(
    new THREE.MeshStandardMaterial({
      color: '#FFE066',
      roughness: 0.16,
      metalness: 0.45,
      emissive: '#FFB703',
      emissiveIntensity: 1.05,
    })
  );
  const dizzyRingMat = rigBag.mat(
    new THREE.MeshBasicMaterial({
      color: '#FFF3BF',
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    })
  );
  const dizzyRing = makeMesh(rigBag.geo(new THREE.TorusGeometry(0.34, 0.012, 6, 28)), dizzyRingMat, false);
  dizzyRing.rotation.x = Math.PI / 2;
  dizzyOrbit.add(dizzyRing);

  const dizzyStarGeo = rigBag.geo(new THREE.OctahedronGeometry(0.072, 0));
  const dizzyStars: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const star = makeMesh(dizzyStarGeo, dizzyStarMat, false);
    star.position.set(Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
    star.scale.set(1.0, 1.35, 0.72);
    dizzyOrbit.add(star);
    dizzyStars.push(star);
  }
  jailGroup.add(dizzyOrbit);

  // Airy 4-corner accent bars (keeps mascot's cute face & striped bandana 100% readable!)
  const jailR = 0.52;
  const jailH = 1.36;
  const barGeo = rigBag.geo(new THREE.CylinderGeometry(0.018, 0.018, jailH, 8));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const bar = makeMesh(barGeo, barMat);
    bar.position.set(Math.cos(a) * jailR, jailH * 0.5 + 0.04, Math.sin(a) * jailR);
    jailGroup.add(bar);
  }
  const jailRingGeo = rigBag.geo(new THREE.TorusGeometry(jailR, 0.022, 8, 24));
  const jailBot = makeMesh(jailRingGeo, barMat);
  jailBot.rotation.x = Math.PI / 2;
  jailBot.position.y = 0.06;
  jailGroup.add(jailBot);

  jailGroup.visible = false;
  visualRoot.add(jailGroup);

  // --- Figure transform hierarchy ---
  const yawPivot = new THREE.Group();
  visualRoot.add(yawPivot);

  const figurePivot = new THREE.Group();
  figurePivot.position.y = feetBaseY;
  yawPivot.add(figurePivot);

  // --- Mutable animation/state ---
  let currentConfig = sanitizeAvatar(avatar);
  let currentKey = '';
  let refs: AnimatedRefs | null = null;
  let baseMood: MascotMood = 'idle';
  let isActive = false;
  let inJail = false;
  let jailPop = 0;
  let isBankrupt = false;
  let bankruptBlend = 0;
  let targetYaw = 0;
  let currentYaw = 0;
  let hop: HopState | null = null;
  let landSquash = 0;
  let celebrateTimer = 0;
  let celebrateDuration = 0.78;
  let sadTimer = 0;
  let sadDuration = 0.88;
  let blinkCountdown = 2.8 + Math.random() * 2.0;
  let blinkTimer = 0;
  let lastFaceState = '';
  const idlePhase = Math.random() * Math.PI * 2;
  let disposed = false;

  function applyBankruptOpacity(blend: number): void {
    const fade = THREE.MathUtils.lerp(1.0, 0.4, blend);
    const applyToBag = (bag: ResourceBag) => {
      for (const m of bag.mats) {
        if (m === haloMat || m === shadowMat) continue;
        const baseOp = typeof m.userData.baseOpacity === 'number' ? m.userData.baseOpacity : 1;
        const baseTr = Boolean(m.userData.baseTransparent);
        m.opacity = baseOp * fade;
        const wantTr = baseTr || blend > 0.02;
        if (m.transparent !== wantTr) {
          m.transparent = wantTr;
          m.needsUpdate = true;
        }
      }
    };
    applyToBag(bodyBag);
    applyToBag(rigBag);
  }

  function effectiveMoodNow(): MascotMood {
    if (celebrateTimer > 0) return 'happy';
    if (sadTimer > 0) return 'sad';
    if (baseMood !== 'idle') return baseMood;
    return inJail ? 'jail' : 'idle';
  }

  function canBlinkNow(mood: MascotMood, expr: ExpressionId): boolean {
    if (mood === 'happy' || mood === 'shock' || mood === 'sad') return false;
    if (mood === 'jail') return true;
    return expr === 'sparkle' || expr === 'blush' || expr === 'star' || expr === 'smug';
  }

  function syncFace(force = false): void {
    if (!refs) return;
    const mood = effectiveMoodNow();
    const blinking = blinkTimer > 0 && canBlinkNow(mood, currentConfig.expression);
    const key = `${mood}|${blinking ? 1 : 0}`;
    if (!force && key === lastFaceState) return;
    lastFaceState = key;
    refs.redrawFace(mood, blinking);

    if (refs.duckLowerBeak) {
      const open = mood === 'happy' ? 0.34 : mood === 'shock' ? 0.42 : 0.0;
      refs.duckLowerBeak.rotation.x = open;
    }
  }

  function rebuildBody(cfg: AvatarConfig): void {
    // Clear previous inner meshes & dispose old GPU assets
    while (figurePivot.children.length > 0) {
      figurePivot.remove(figurePivot.children[0]);
    }
    bodyBag.dispose();
    bodyBag = new ResourceBag();

    const bag = bodyBag;
    const palette = getPalette(cfg.palette);
    const ring = getRingColor(cfg.ringColor);

    if (pedestalRingMat) pedestalRingMat.color.set(ring.hex);
    if (pedestalInlayMat) {
      pedestalInlayMat.color.set('#FFFFFF').lerp(new THREE.Color(ring.soft), 0.38);
    }

    const bodyMat = makeVinylMat(bag, palette.base);
    const shadeMat = makeVinylMat(bag, palette.shade);
    const earInnerMat = makeVinylMat(bag, palette.ear);
    const bellyMat = makeVinylMat(bag, palette.belly);
    const duckOrangeMat = makeGlossMat(bag, '#FF9F2E', { roughness: 0.22 });

    // --- Feet (bottom tangent at y = 0.0 inside figurePivot) ---
    const footMat = cfg.species === 'duck' ? duckOrangeMat : bodyMat;
    const footGeo = bag.geo(new THREE.SphereGeometry(0.112, 18, 14));
    const padGeo = bag.geo(new THREE.SphereGeometry(0.052, 10, 8));
    const makeFoot = (side: -1 | 1): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.145, 0.14, 0.035);
      const mesh = makeMesh(footGeo, footMat);
      mesh.scale.set(0.94, 0.62, 1.26);
      mesh.position.set(0, -0.07, 0.025);
      pivot.add(mesh);
      if (cfg.species !== 'duck') {
        const pad = makeMesh(padGeo, earInnerMat, false);
        pad.scale.set(0.9, 0.24, 1.0);
        pad.position.set(0, -0.132, 0.04);
        pivot.add(pad);
      }
      figurePivot.add(pivot);
      return pivot;
    };
    const leftFoot = makeFoot(-1);
    const rightFoot = makeFoot(1);

    // --- Plump Pear Torso ---
    const torsoGroup = new THREE.Group();
    const torsoGeo = createTorsoLathe(bag, 0);
    applyVerticalShade(torsoGeo, palette.base, palette.shade, 0.45, 0.0, 0.72);
    const torsoMesh = makeMesh(torsoGeo, makeVinylMat(bag, '#FFFFFF', { vertexColors: true }));
    torsoMesh.scale.set(1.02, 1.0, 0.94);
    torsoGroup.add(torsoMesh);
    figurePivot.add(torsoGroup);

    // --- Outfit ---
    const outfitStyle = buildOutfit(bag, torsoGroup, cfg.outfit, palette);

    // --- Stubby Rounded Arms / Duck Wings ---
    const holdingItem = HELD_ACCESSORIES.has(cfg.accessory);
    const sleeveMat = outfitStyle.sleeveHex ? makeVinylMat(bag, outfitStyle.sleeveHex) : bodyMat;
    const cuffMat = outfitStyle.cuffHex ? makeVinylMat(bag, outfitStyle.cuffHex) : null;
    const armGeo = bag.geo(new THREE.CapsuleGeometry(0.082, 0.095, 10, 16));
    const pawGeo = bag.geo(new THREE.SphereGeometry(0.068, 14, 12));
    const cuffGeo = bag.geo(new THREE.TorusGeometry(0.072, 0.016, 8, 16));

    const makeArm = (side: -1 | 1): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.265, 0.445, 0.03);
      const limb = makeMesh(armGeo, sleeveMat);
      limb.position.set(0, -0.075, 0);
      if (cfg.species === 'duck' && !outfitStyle.sleeveHex) {
        limb.scale.set(0.72, 1.06, 1.18);
      } else {
        limb.scale.set(0.96, 1.0, 0.92);
      }
      pivot.add(limb);

      if (outfitStyle.sleeveHex) {
        if (cuffMat) {
          const cuff = makeMesh(cuffGeo, cuffMat);
          cuff.rotation.x = Math.PI / 2;
          cuff.position.y = -0.115;
          pivot.add(cuff);
        }
        const paw = makeMesh(pawGeo, bodyMat);
        paw.position.y = -0.145;
        pivot.add(paw);
      }
      figurePivot.add(pivot);
      return pivot;
    };
    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);
    leftArm.rotation.set(0, 0, -0.34);

    const rightArmBaseEuler = holdingItem
      ? new THREE.Euler(-0.48, 0, 0.94)
      : new THREE.Euler(0, 0, 0.34);
    rightArm.rotation.copy(rightArmBaseEuler);

    // Attach held accessory cleanly to the right paw (viewer's right, +X)
    if (holdingItem) {
      const prop = buildHeldProp(bag, cfg.accessory);
      if (prop) {
        const socket = new THREE.Group();
        socket.position.set(0, -0.165, 0.02);
        const inv = new THREE.Quaternion().setFromEuler(rightArmBaseEuler).invert();
        const jaunty = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.06, -0.16, -0.14));
        socket.quaternion.copy(inv).multiply(jaunty);
        prop.position.set(0.095, 0.065, 0.065);
        socket.add(prop);
        rightArm.add(socket);
      }
    }

    // --- Tails (attached to torso back; skipped only if cape covers them tightly) ---
    let tailPivot: THREE.Group | undefined;
    if (!outfitStyle.backTailBlocked && cfg.outfit !== 'kimono') {
      const tz = cfg.outfit === 'princess' ? -0.38 : -0.27;
      const ty = cfg.outfit === 'princess' ? 0.2 : 0.21;
      if (cfg.species === 'cat') {
        tailPivot = new THREE.Group();
        tailPivot.position.set(0, ty, tz);
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, 0.05, -0.16),
          new THREE.Vector3(0.05, 0.2, -0.22),
          new THREE.Vector3(0.11, 0.32, -0.16),
          new THREE.Vector3(0.07, 0.36, -0.09),
        ]);
        tailPivot.add(makeMesh(bag.geo(new THREE.TubeGeometry(curve, 18, 0.044, 10, false)), bodyMat));
        const tip = makeMesh(bag.geo(new THREE.SphereGeometry(0.046, 12, 10)), shadeMat);
        tip.position.set(0.07, 0.36, -0.09);
        tailPivot.add(tip);
        torsoGroup.add(tailPivot);
      } else if (cfg.species === 'bunny') {
        tailPivot = new THREE.Group();
        tailPivot.position.set(0, ty, tz - 0.02);
        const cottonMat = makeVinylMat(bag, '#FFFDF9');
        tailPivot.add(makeMesh(bag.geo(new THREE.SphereGeometry(0.108, 16, 14)), cottonMat));
        for (const [px, py, pz] of [[0.06, 0.03, -0.03], [-0.06, 0.03, -0.03], [0, -0.045, -0.05]]) {
          const puff = makeMesh(bag.geo(new THREE.SphereGeometry(0.058, 10, 8)), cottonMat);
          puff.position.set(px, py, pz);
          tailPivot.add(puff);
        }
        torsoGroup.add(tailPivot);
      } else if (cfg.species === 'puppy') {
        tailPivot = new THREE.Group();
        tailPivot.position.set(0, ty + 0.01, tz);
        const wag = makeMesh(bag.geo(new THREE.CapsuleGeometry(0.048, 0.095, 8, 12)), shadeMat);
        wag.rotation.x = -0.78;
        wag.position.set(0, 0.06, -0.065);
        tailPivot.add(wag);
        torsoGroup.add(tailPivot);
      } else if (cfg.species === 'bear') {
        tailPivot = new THREE.Group();
        tailPivot.position.set(0, ty, tz - 0.01);
        tailPivot.add(makeMesh(bag.geo(new THREE.SphereGeometry(0.092, 14, 12)), bodyMat));
        torsoGroup.add(tailPivot);
      }
    }

    // --- Head Pivot & Squished Chibi Head ---
    const headPivot = new THREE.Group();
    headPivot.position.y = HEAD_PIVOT_Y;
    figurePivot.add(headPivot);

    const [hsx, hsy, hsz] = getHeadScale(cfg.species);
    const headGeo = bag.geo(new THREE.SphereGeometry(HEAD_R, 36, 28));
    applyVerticalShade(headGeo, palette.base, palette.shade, 0.36, 0.0, 0.68);
    const headMesh = makeMesh(headGeo, makeVinylMat(bag, '#FFFFFF', { vertexColors: true }));
    headMesh.position.y = HEAD_CENTER_Y;
    headMesh.scale.set(hsx, hsy, hsz);
    headPivot.add(headMesh);

    // --- Crisp 512x256 Curved Front Face Patch ---
    const faceBundle = makeCanvas(FACE_W, FACE_H);
    const faceTex = faceBundle ? makeCanvasTexture(bag, faceBundle[0], true) : null;
    const faceMat = bag.mat(
      new THREE.MeshStandardMaterial({
        ...(faceTex ? { map: faceTex, emissiveMap: faceTex } : {}),
        transparent: true,
        depthWrite: false,
        roughness: 0.4,
        metalness: 0.0,
        emissive: new THREE.Color('#FFFFFF'),
        emissiveIntensity: faceTex ? 0.09 : 0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const faceGeo = bag.geo(
      new THREE.SphereGeometry(
        HEAD_R + 0.0085,
        30,
        20,
        FACE_PHI_START,
        FACE_PHI_LEN,
        FACE_THETA_START,
        FACE_THETA_LEN
      )
    );
    const faceMesh = makeMesh(faceGeo, faceMat, false);
    faceMesh.renderOrder = 2;
    headMesh.add(faceMesh);

    // Optional species-specific secondary canvases (frog eye domes, puppy/bear snout)
    let frogLeftCtx: CanvasRenderingContext2D | null = null;
    let frogRightCtx: CanvasRenderingContext2D | null = null;
    let frogLeftTex: THREE.CanvasTexture | null = null;
    let frogRightTex: THREE.CanvasTexture | null = null;
    let snoutCtx: CanvasRenderingContext2D | null = null;
    let snoutTex: THREE.CanvasTexture | null = null;
    let duckLowerBeak: THREE.Group | undefined;
    let leftEarPivot: THREE.Group | undefined;
    let rightEarPivot: THREE.Group | undefined;

    // --- Species Ears, Whiskers, Snouts, Beak, Eye Domes, Tuft ---
    switch (cfg.species) {
      case 'cat': {
        const earGeo = createPlumpCatEarGeo(bag, 0.16, 0.285);
        const innerGeo = createPlumpCatEarGeo(bag, 0.092, 0.185);
        for (const side of [-1, 1] as const) {
          const ep = new THREE.Group();
          ep.position.set(side * 0.285, HEAD_CENTER_Y + 0.305, 0.01);
          ep.rotation.set(0.1, 0, -side * 0.38);
          const outer = makeMesh(earGeo, bodyMat);
          outer.scale.set(1.04, 1.0, 0.58);
          ep.add(outer);
          const inner = makeMesh(innerGeo, earInnerMat, false);
          inner.scale.set(1.0, 1.0, 0.42);
          inner.position.set(0, 0.04, 0.048);
          ep.add(inner);
          headPivot.add(ep);
          if (side === -1) leftEarPivot = ep;
          else rightEarPivot = ep;

          // Crisp 3D dark-cocoa whiskers
          const wMat = makeVinylMat(bag, INK);
          const wGeo = bag.geo(new THREE.CylinderGeometry(0.008, 0.006, 0.175, 8));
          for (const [wy, wz, rz] of [
            [HEAD_CENTER_Y - 0.055, 0.175, side * -1.42],
            [HEAD_CENTER_Y - 0.125, 0.17, side * -1.68],
          ]) {
            const w = makeMesh(wGeo, wMat);
            w.position.set(side * 0.48, wy, wz);
            w.rotation.set(0, side * 0.14, rz);
            headPivot.add(w);
          }
        }
        break;
      }

      case 'bunny': {
        // Left upright plush ear
        leftEarPivot = new THREE.Group();
        leftEarPivot.position.set(-0.225, HEAD_CENTER_Y + 0.335, -0.025);
        leftEarPivot.rotation.set(-0.04, 0.08, 0.26);
        const lOuter = makeMesh(bag.geo(new THREE.CapsuleGeometry(0.102, 0.28, 12, 18)), bodyMat);
        lOuter.scale.set(1.0, 1.0, 0.56);
        lOuter.position.y = 0.21;
        leftEarPivot.add(lOuter);
        const lInner = makeMesh(bag.geo(new THREE.CapsuleGeometry(0.055, 0.2, 8, 14)), earInnerMat, false);
        lInner.scale.set(1.0, 1.0, 0.38);
        lInner.position.set(0, 0.2, 0.042);
        leftEarPivot.add(lInner);
        headPivot.add(leftEarPivot);

        // Right softly-tipped plush ear
        rightEarPivot = new THREE.Group();
        rightEarPivot.position.set(0.225, HEAD_CENTER_Y + 0.335, -0.025);
        rightEarPivot.rotation.set(-0.04, -0.08, -0.22);
        const rBase = makeMesh(bag.geo(new THREE.CapsuleGeometry(0.102, 0.15, 10, 16)), bodyMat);
        rBase.scale.set(1.0, 1.0, 0.56);
        rBase.position.y = 0.14;
        rightEarPivot.add(rBase);
        const rInner = makeMesh(bag.geo(new THREE.CapsuleGeometry(0.054, 0.11, 8, 12)), earInnerMat, false);
        rInner.scale.set(1.0, 1.0, 0.38);
        rInner.position.set(0, 0.14, 0.042);
        rightEarPivot.add(rInner);

        const tipGroup = new THREE.Group();
        tipGroup.position.set(0.01, 0.245, 0.005);
        tipGroup.rotation.set(0.42, 0, -0.88);
        const rTip = makeMesh(bag.geo(new THREE.CapsuleGeometry(0.094, 0.125, 10, 16)), bodyMat);
        rTip.scale.set(1.0, 1.0, 0.54);
        rTip.position.y = 0.095;
        tipGroup.add(rTip);
        rightEarPivot.add(tipGroup);
        headPivot.add(rightEarPivot);
        break;
      }

      case 'puppy': {
        const earPts = [
          new THREE.Vector2(0.0, -0.34),
          new THREE.Vector2(0.085, -0.32),
          new THREE.Vector2(0.125, -0.22),
          new THREE.Vector2(0.108, -0.09),
          new THREE.Vector2(0.068, 0.0),
          new THREE.Vector2(0.0, 0.03),
        ];
        const flopGeo = bag.geo(new THREE.LatheGeometry(earPts, 20));
        for (const side of [-1, 1] as const) {
          const ep = new THREE.Group();
          ep.position.set(side * 0.435, HEAD_CENTER_Y + 0.145, 0.03);
          ep.rotation.set(0.1, side * 0.12, side * 0.24);
          const ear = makeMesh(flopGeo, shadeMat);
          ear.scale.set(0.76, 1.0, 0.6);
          ep.add(ear);
          headPivot.add(ep);
          if (side === -1) leftEarPivot = ep;
          else rightEarPivot = ep;
        }
        break;
      }

      case 'bear': {
        const earGeo = bag.geo(new THREE.SphereGeometry(0.155, 22, 18));
        const innerGeo = bag.geo(new THREE.SphereGeometry(0.088, 16, 14));
        for (const side of [-1, 1] as const) {
          const ep = new THREE.Group();
          ep.position.set(side * 0.345, HEAD_CENTER_Y + 0.31, -0.01);
          const outer = makeMesh(earGeo, bodyMat);
          outer.scale.set(1.0, 1.0, 0.6);
          ep.add(outer);
          const inner = makeMesh(innerGeo, earInnerMat, false);
          inner.scale.set(1.0, 1.0, 0.38);
          inner.position.set(0, 0, 0.068);
          ep.add(inner);
          headPivot.add(ep);
          if (side === -1) leftEarPivot = ep;
          else rightEarPivot = ep;
        }
        break;
      }

      case 'frog': {
        const domeGeo = bag.geo(new THREE.SphereGeometry(FROG_EYE_R, 24, 20));
        const eyePatchGeo = bag.geo(
          new THREE.SphereGeometry(
            FROG_EYE_R + 0.008,
            20,
            16,
            Math.PI * 0.5 - Math.PI * 0.42,
            Math.PI * 0.84,
            Math.PI * 0.18,
            Math.PI * 0.64
          )
        );
        for (const side of [-1, 1] as const) {
          const dome = makeMesh(domeGeo, bodyMat);
          dome.position.set(side * FROG_EYE_X, FROG_EYE_Y, FROG_EYE_Z);
          dome.scale.set(1.02, 1.02, 0.96);
          headPivot.add(dome);

          const eb = makeCanvas(192, 192);
          const et = eb ? makeCanvasTexture(bag, eb[0], true) : null;
          if (side === -1) {
            frogLeftCtx = eb ? eb[1] : null;
            frogLeftTex = et;
          } else {
            frogRightCtx = eb ? eb[1] : null;
            frogRightTex = et;
          }
          const eMat = bag.mat(
            new THREE.MeshStandardMaterial({
              ...(et ? { map: et, emissiveMap: et } : {}),
              transparent: true,
              depthWrite: false,
              roughness: 0.2,
              emissive: new THREE.Color('#FFFFFF'),
              emissiveIntensity: et ? 0.1 : 0,
              polygonOffset: true,
              polygonOffsetFactor: -1,
            })
          );
          const patch = makeMesh(eyePatchGeo, eMat, false);
          patch.rotation.set(-0.08, side * 0.1, 0);
          patch.renderOrder = 2;
          dome.add(patch);
        }
        break;
      }

      case 'duck': {
        // Cute 3-feather bouncy tuft (shifts slightly when wearing a wide/tall hat)
        const hasCoveringHat = cfg.hat !== 'none' && cfg.hat !== 'headphones' && cfg.hat !== 'sprout';
        const tuft = new THREE.Group();
        if (hasCoveringHat) {
          tuft.position.set(-0.09, HEAD_CENTER_Y + 0.4, 0.16);
          tuft.rotation.set(0.35, 0, 0.32);
          tuft.scale.setScalar(0.66);
        } else {
          tuft.position.set(0, HEAD_CENTER_Y + 0.425, 0.02);
        }
        const fGeo = bag.geo(new THREE.CapsuleGeometry(0.036, 0.09, 8, 12));
        for (const [fx, fy, rz, sc] of [
          [-0.048, 0.04, 0.42, 0.88],
          [0.0, 0.068, 0.04, 1.08],
          [0.052, 0.045, -0.38, 0.9],
        ]) {
          const f = makeMesh(fGeo, bodyMat);
          f.position.set(fx, fy, 0);
          f.rotation.z = rz;
          f.scale.setScalar(sc);
          tuft.add(f);
        }
        headPivot.add(tuft);

        // Plump glossy golden-orange duck beak (upper + hinged lower lip)
        const beakRoot = new THREE.Group();
        beakRoot.position.set(0, HEAD_CENTER_Y - 0.095, 0.445);
        const upper = makeMesh(bag.geo(new THREE.SphereGeometry(0.135, 22, 16)), duckOrangeMat);
        upper.scale.set(1.2, 0.46, 0.88);
        upper.position.set(0, 0.012, 0.01);
        upper.rotation.x = -0.08;
        beakRoot.add(upper);

        duckLowerBeak = new THREE.Group();
        duckLowerBeak.position.set(0, -0.018, -0.02);
        const lower = makeMesh(bag.geo(new THREE.SphereGeometry(0.112, 18, 14)), duckOrangeMat);
        lower.scale.set(1.0, 0.34, 0.78);
        lower.position.set(0, -0.016, 0.028);
        duckLowerBeak.add(lower);
        const tongue = makeMesh(bag.geo(new THREE.SphereGeometry(0.062, 12, 10)), makeGlossMat(bag, '#FF6B8A'));
        tongue.scale.set(1.0, 0.35, 0.85);
        tongue.position.set(0, 0.002, 0.032);
        duckLowerBeak.add(tongue);
        beakRoot.add(duckLowerBeak);
        headPivot.add(beakRoot);
        break;
      }
    }

    // --- Sculpted Cream Oval Snout for Puppy & Bear (with curved mouth canvas + 3D nose!) ---
    if (cfg.species === 'puppy' || cfg.species === 'bear') {
      const snoutR = 0.16;
      const snoutScale: [number, number, number] = [1.06, 0.76, 0.62];
      const snout = makeMesh(bag.geo(new THREE.SphereGeometry(snoutR, 22, 18)), bellyMat);
      snout.position.set(0, HEAD_CENTER_Y - 0.105, 0.405);
      snout.scale.set(...snoutScale);
      headPivot.add(snout);

      const sb = makeCanvas(192, 128);
      snoutCtx = sb ? sb[1] : null;
      snoutTex = sb ? makeCanvasTexture(bag, sb[0], true) : null;
      const sMat = bag.mat(
        new THREE.MeshStandardMaterial({
          ...(snoutTex ? { map: snoutTex } : {}),
          transparent: true,
          depthWrite: false,
          roughness: 0.42,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        })
      );
      const sPatch = makeMesh(
        bag.geo(
          new THREE.SphereGeometry(
            snoutR + 0.009,
            18,
            14,
            Math.PI * 0.5 - Math.PI * 0.34,
            Math.PI * 0.68,
            Math.PI * 0.22,
            Math.PI * 0.56
          )
        ),
        sMat,
        false
      );
      sPatch.renderOrder = 3;
      snout.add(sPatch);

      // Glossy dark-cocoa 3D oval button nose
      const nose = makeMesh(bag.geo(new THREE.SphereGeometry(0.048, 16, 12)), makeGlossMat(bag, INK, { roughness: 0.16 }));
      nose.scale.set(cfg.species === 'bear' ? 1.18 : 1.05, 0.72, 0.66);
      nose.position.set(0, HEAD_CENTER_Y - 0.068, 0.5);
      headPivot.add(nose);
    }

    // --- Hat & Head Accessories ---
    const { sproutPivot } = buildHat(bag, headPivot, cfg.hat, cfg.species);
    buildHeadAccessory(bag, headPivot, cfg.accessory, cfg.species);

    // --- Head Top Marker (for floating emote bubbles / badges via getHeadWorldPosition) ---
    const headTopMarker = new THREE.Object3D();
    const extraTop =
      cfg.species === 'bunny'
        ? 0.42
        : TALL_HATS.has(cfg.hat)
          ? 0.36
          : cfg.hat === 'none'
            ? 0.12
            : 0.22;
    headTopMarker.position.set(0, HEAD_CENTER_Y + HEAD_R * hsy + extraTop, 0);
    headPivot.add(headTopMarker);

    const redrawFace = (mood: MascotMood, blinking: boolean) => {
      if (faceBundle && faceTex) {
        drawMainFace(faceBundle[1], cfg.species, palette, cfg.expression, mood, blinking);
        faceTex.needsUpdate = true;
      }
      if (frogLeftCtx && frogLeftTex) {
        drawFrogEye(frogLeftCtx, 192, 192, true, cfg.expression, mood, blinking);
        frogLeftTex.needsUpdate = true;
      }
      if (frogRightCtx && frogRightTex) {
        drawFrogEye(frogRightCtx, 192, 192, false, cfg.expression, mood, blinking);
        frogRightTex.needsUpdate = true;
      }
      if (snoutCtx && snoutTex) {
        drawSnoutMouth(snoutCtx, 192, 128, cfg.species, cfg.expression, mood);
        snoutTex.needsUpdate = true;
      }
    };

    refs = {
      headPivot,
      headTopMarker,
      torsoGroup,
      leftArm,
      rightArm,
      rightArmBaseEuler,
      leftFoot,
      rightFoot,
      tailPivot,
      leftEarPivot,
      rightEarPivot,
      capePivot: outfitStyle.capePivot,
      sproutPivot,
      duckLowerBeak,
      redrawFace,
      holdingItem,
    };

    lastFaceState = '';
    syncFace(true);
    if (bankruptBlend > 0.01) applyBankruptOpacity(bankruptBlend);
  }

  // Initial build
  currentKey = getAvatarKey(currentConfig);
  rebuildBody(currentConfig);

  const rig: MascotRig = {
    group,
    get avatarKey() {
      return currentKey;
    },

    setAvatar(next: AvatarConfig) {
      if (disposed) return;
      const clean = sanitizeAvatar(next);
      const nextKey = getAvatarKey(clean);
      if (nextKey === currentKey) return;
      currentConfig = clean;
      currentKey = nextKey;
      rebuildBody(clean);
    },

    setMood(mood: MascotMood) {
      baseMood = mood;
      jailGroup.visible = inJail || baseMood === 'jail';
      syncFace();
    },

    setActive(active: boolean) {
      isActive = active;
      if (haloMesh) haloMesh.visible = active && !isBankrupt;
    },

    setInJail(flag: boolean) {
      if (flag && !inJail) jailPop = 1.0;
      inJail = flag;
      jailGroup.visible = flag || baseMood === 'jail';
      if (!flag) jailGroup.position.y = 0;
      syncFace();
    },

    setBankrupt(flag: boolean) {
      isBankrupt = flag;
      if (haloMesh) haloMesh.visible = isActive && !flag;
    },

    setPosition(x: number, y: number, z: number) {
      hop = null;
      group.position.set(x, y, z);
      figurePivot.position.y = feetBaseY;
      figurePivot.rotation.set(0, 0, 0);
    },

    getPosition(target: THREE.Vector3) {
      return target.copy(group.position);
    },

    setTargetYaw(yaw: number, immediate = false) {
      targetYaw = yaw;
      if (immediate) {
        currentYaw = yaw;
        yawPivot.rotation.y = yaw;
      }
    },

    getHeadWorldPosition(target: THREE.Vector3) {
      if (!refs) return target.copy(group.position).add(new THREE.Vector3(0, 1.55 * baseScale, 0));
      group.updateWorldMatrix(true, false);
      refs.headTopMarker.updateWorldMatrix(true, false);
      return refs.headTopMarker.getWorldPosition(target);
    },

    triggerHop(from, to, duration, arcHeight = 0.56, onLand) {
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      if (dx * dx + dz * dz > 1e-6) {
        targetYaw = Math.atan2(dx, dz);
      }
      if (duration <= 0) {
        hop = null;
        group.position.x = to.x;
        group.position.z = to.z;
        figurePivot.position.y = feetBaseY;
        landSquash = 1.0;
        onLand?.();
        return;
      }
      hop = {
        fromX: from.x,
        fromZ: from.z,
        toX: to.x,
        toZ: to.z,
        duration,
        arcHeight,
        elapsed: 0,
        onLand,
      };
      group.position.x = from.x;
      group.position.z = from.z;
    },

    triggerCelebrate(duration = 0.78) {
      celebrateDuration = Math.max(0.25, duration);
      celebrateTimer = celebrateDuration;
      sadTimer = 0;
      syncFace();
    },

    triggerSad(duration = 0.88) {
      sadDuration = Math.max(0.25, duration);
      sadTimer = sadDuration;
      celebrateTimer = 0;
      syncFace();
    },

    update(rawDt: number, t: number) {
      if (disposed || !refs) return;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      // --- Blink cycle (every 2.8 - 4.8s, 110ms closed) ---
      if (blinkTimer > 0) {
        blinkTimer = Math.max(0, blinkTimer - dt);
        if (blinkTimer === 0) syncFace();
      } else {
        blinkCountdown -= dt;
        if (blinkCountdown <= 0) {
          blinkCountdown = 2.8 + Math.random() * 2.0;
          if (canBlinkNow(effectiveMoodNow(), currentConfig.expression)) {
            blinkTimer = 0.11;
            syncFace();
          }
        }
      }

      // --- Celebrate & Sad timers ---
      let spinOffset = 0;
      let extraY = 0;
      let scaleY = 1;
      let scaleXZ = 1;
      let headWobbleZ = 0;
      let headDroopX = 0;
      let armRaise = 0;
      let leanX = 0;
      let armSwing = 0;
      let footSwing = 0;
      let airNorm = 0;

      if (celebrateTimer > 0) {
        celebrateTimer = Math.max(0, celebrateTimer - dt);
        const u = 1 - celebrateTimer / celebrateDuration;
        const bounce = Math.abs(Math.sin(u * Math.PI * 2));
        extraY += bounce * 0.42 * (1 - 0.2 * u);
        spinOffset = easeInOutCubic(u) * Math.PI * 2;
        scaleY *= 1 + (bounce - 0.35) * 0.16;
        scaleXZ *= 1 - (bounce - 0.35) * 0.09;
        armRaise = 0.78 * Math.sin(u * Math.PI);
        airNorm = Math.max(airNorm, bounce);
        if (celebrateTimer === 0) syncFace();
      }

      if (sadTimer > 0) {
        sadTimer = Math.max(0, sadTimer - dt);
        const u = 1 - sadTimer / sadDuration;
        const env = Math.sin(u * Math.PI);
        headWobbleZ = Math.sin(u * Math.PI * 6) * (1 - u) * 0.28;
        headDroopX = 0.22 * env;
        scaleY *= 1 - 0.09 * env;
        scaleXZ *= 1 + 0.055 * env;
        armRaise = -0.25 * env;
        if (sadTimer === 0) syncFace();
      }

      // --- Hop trajectory & squash-stretch ---
      if (hop) {
        hop.elapsed += dt;
        const u = Math.min(1, hop.elapsed / hop.duration);
        group.position.x = THREE.MathUtils.lerp(hop.fromX, hop.toX, u);
        group.position.z = THREE.MathUtils.lerp(hop.fromZ, hop.toZ, u);

        const arc = 4 * u * (1 - u);
        extraY += arc * hop.arcHeight;
        airNorm = Math.max(airNorm, arc);

        if (u < 0.16) {
          const k = u / 0.16;
          scaleY *= THREE.MathUtils.lerp(0.84, 1.15, k);
          scaleXZ *= THREE.MathUtils.lerp(1.1, 0.91, k);
        } else {
          scaleY *= 1 + arc * 0.12;
          scaleXZ *= 1 - arc * 0.07;
        }
        leanX = Math.sin(u * Math.PI) * 0.18;
        armSwing = Math.sin(u * Math.PI) * 0.75;
        footSwing = Math.sin(u * Math.PI) * 0.65;

        if (u >= 1) {
          const cb = hop.onLand;
          group.position.x = hop.toX;
          group.position.z = hop.toZ;
          hop = null;
          landSquash = 1.0;
          cb?.();
        }
      }

      // --- Landing springy squash decay ---
      if (landSquash > 0) {
        landSquash = Math.max(0, landSquash - dt * 5.2);
        const s = Math.sin((1 - landSquash) * Math.PI * 1.5) * landSquash;
        scaleY *= 1 - s * 0.22;
        scaleXZ *= 1 + s * 0.14;
      }

      // --- Gentle idle breathing & curious head sway ---
      const speed = isActive ? 3.5 : 2.6;
      const breath = Math.sin(t * speed + idlePhase);
      const idleAmp = isBankrupt ? 0.004 : isActive ? 0.028 : 0.018;
      if (!hop) {
        extraY += Math.max(0, breath) * idleAmp;
        scaleY *= 1 + breath * 0.018;
        scaleXZ *= 1 - breath * 0.01;
      }

      // --- Apply yaw with shortest-angle smoothing ---
      const yawLerp = 1 - Math.exp(-14 * dt);
      currentYaw += shortestAngleDiff(currentYaw, targetYaw) * yawLerp;
      yawPivot.rotation.y = currentYaw + spinOffset;

      // --- Apply figure transform ---
      figurePivot.position.y = feetBaseY + extraY;
      figurePivot.scale.set(scaleXZ, scaleY, scaleXZ);
      figurePivot.rotation.x = leanX;

      // --- Head, limbs, and secondary motion ---
      refs.headPivot.rotation.z = Math.sin(t * 1.45 + idlePhase) * 0.052 + headWobbleZ;
      refs.headPivot.rotation.x = Math.sin(t * 2.1 + idlePhase) * 0.026 + headDroopX - leanX * 0.4;

      const idleArm = Math.sin(t * 2.2 + idlePhase) * 0.08;
      refs.leftArm.rotation.set(armSwing, 0, -0.34 - armRaise - idleArm);
      if (refs.holdingItem) {
        refs.rightArm.rotation.set(
          refs.rightArmBaseEuler.x - armSwing * 0.25,
          0,
          refs.rightArmBaseEuler.z + armRaise * 0.42 + idleArm * 0.6
        );
      } else {
        refs.rightArm.rotation.set(-armSwing, 0, 0.34 + armRaise + idleArm);
      }

      refs.leftFoot.rotation.x = -footSwing;
      refs.rightFoot.rotation.x = footSwing;

      if (refs.tailPivot) {
        const wagSpeed = isActive ? 6.8 : 4.2;
        refs.tailPivot.rotation.y = Math.sin(t * wagSpeed + idlePhase) * (isActive ? 0.34 : 0.2);
      }
      if (refs.leftEarPivot && refs.rightEarPivot && currentConfig.species === 'puppy') {
        const flop = airNorm * 0.42 + Math.sin(t * 2.8 + idlePhase) * 0.04;
        refs.leftEarPivot.rotation.z = -0.24 - flop;
        refs.rightEarPivot.rotation.z = 0.24 + flop;
      }
      if (refs.capePivot) {
        refs.capePivot.rotation.x = 0.08 + airNorm * 0.38 + Math.sin(t * 4.0 + idlePhase) * 0.06;
      }
      if (refs.sproutPivot) {
        refs.sproutPivot.rotation.z = Math.sin(t * 3.4 + idlePhase) * 0.14 + headWobbleZ * 0.5;
        refs.sproutPivot.rotation.x = -leanX * 0.8 + Math.cos(t * 2.7 + idlePhase) * 0.06;
      }

      // --- Shadow scales softly during hops ---
      const shScale = showPedestal ? 1.0 - airNorm * 0.16 : 1.0 - airNorm * 0.34;
      shadowMesh.scale.setScalar(shScale);

      // --- Active pulsing golden halo ring ---
      if (haloMesh && haloMat && haloMesh.visible) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 4.4);
        haloMesh.scale.setScalar(0.98 + pulse * 0.11);
        haloMesh.rotation.z = t * 0.55;
        haloMat.opacity = 0.58 + pulse * 0.34;
      }

      // --- Jail cage drop-in bounce, front-aligned bandana & orbiting dizzy stars ---
      if (inJail || baseMood === 'jail') {
        if (jailPop > 0) {
          jailPop = Math.max(0, jailPop - dt * 4.5);
          jailGroup.position.y = jailPop * jailPop * 0.85;
        }
        bandanaCollar.rotation.y = yawPivot.rotation.y + Math.PI;
        bandanaCollar.position.y = figurePivot.position.y + 0.51;
        dizzyOrbit.rotation.y = t * 3.4;
        dizzyOrbit.rotation.z = Math.sin(t * 2.6) * 0.16;
        dizzyOrbit.position.y = figurePivot.position.y + 1.46 + Math.sin(t * 4.2) * 0.04;
        for (let k = 0; k < dizzyStars.length; k++) {
          dizzyStars[k].rotation.y = -t * 5.2 + k;
          dizzyStars[k].rotation.x = t * 3.5;
        }
      }

      // --- Bankrupt shrink & fade ---
      const targetBankrupt = isBankrupt ? 1 : 0;
      if (Math.abs(bankruptBlend - targetBankrupt) > 0.004) {
        bankruptBlend += (targetBankrupt - bankruptBlend) * (1 - Math.exp(-7 * dt));
        visualRoot.scale.setScalar(baseScale * THREE.MathUtils.lerp(1.0, 0.58, bankruptBlend));
        applyBankruptOpacity(bankruptBlend);
      }
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      hop = null;
      while (figurePivot.children.length > 0) {
        figurePivot.remove(figurePivot.children[0]);
      }
      bodyBag.dispose();
      rigBag.dispose();
      refs = null;
    },
  };

  return rig;
}
