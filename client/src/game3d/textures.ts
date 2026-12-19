import * as THREE from 'three';
import { GROUP_COLORS } from '@shared/boardData.js';
import type { MapId, TileDef } from '@shared/types';
import { COLOR_BAR_DEPTH, TILE_D } from './constants';

const BOARD_BAR_LABELS: Record<number, string> = {
  1: 'MEDIT',
  3: 'BALTIC',
  4: 'THUẾ',
  5: 'READ RR',
  6: 'ORIENT',
  8: 'VERM',
  9: 'CONN',
  11: 'ST.CH',
  12: 'ELECTR',
  13: 'STATES',
  14: 'VIRG',
  15: 'PENN RR',
  16: 'ST.JAM',
  18: 'TENN',
  19: 'NY',
  21: 'KENT',
  23: 'IND',
  24: 'ILLIN',
  25: 'B&O RR',
  26: 'ATLAN',
  27: 'VENTN',
  28: 'WATER',
  29: 'MARV',
  31: 'PACIF',
  32: 'N.CAR',
  34: 'PENN',
  35: 'SHORT',
  37: 'PARK',
  38: 'XA XỈ',
  39: 'BOARDW',
};

function getBoardBarLabel(tile: TileDef): string {
  return BOARD_BAR_LABELS[tile.index] ?? tile.shortName.toUpperCase();
}

export interface TileTextureOptions {
  /** Place the inward color bar at the bottom of the canvas (sides 11..29) so text stays upright. */
  inwardAtBottom?: boolean;
  maxAnisotropy?: number;
  mapId?: MapId;
}

export type DieFaceValue = 1 | 2 | 3 | 4 | 5 | 6;
export type DieFaceStyle = 'ruby' | 'ivory' | 'cyber';

export interface PriceBadgeOptions {
  /** Formatted monetary value, e.g. "$400", "$50" */
  price: string;
  /** Optional short header label, e.g. "THUÊ", "GIÁ", or street shortName */
  label?: string;
  /** Accent hex color (owner ring hex or gold '#ffd43b') */
  accentHex?: string;
  /** Owned tiles style with vivid owner-colored trim & dark badge contrast */
  isOwned?: boolean;
  /** Active Festival multiplier (>1) adds gleaming golden crown glow & ×N tag */
  festivalMult?: number;
  maxAnisotropy?: number;
}

export interface SpotlightPlaqueOptions {
  title: string;
  valueText: string;
  accentHex?: string;
  subText?: string;
}

const FONT_DISPLAY = "'Baloo 2', 'Nunito', 'Segoe UI', system-ui, sans-serif";
const FONT_BODY = "'Nunito', 'Baloo 2', 'Segoe UI', system-ui, sans-serif";

interface CachedEntry {
  texture: THREE.CanvasTexture;
  redraw?: () => void;
}

const textureCache = new Map<string, CachedEntry>();
const dynamicCache = new Map<string, CachedEntry>();
const MAX_DYNAMIC_CACHE = 180;
let fontRefreshScheduled = false;

function scheduleFontRefresh(): void {
  if (fontRefreshScheduled) return;
  if (typeof document === 'undefined' || !document.fonts) return;
  if (document.fonts.status === 'loaded') return;
  fontRefreshScheduled = true;
  document.fonts.ready
    .then(() => {
      for (const entry of textureCache.values()) {
        if (entry.redraw) {
          entry.redraw();
          entry.texture.needsUpdate = true;
        }
      }
      for (const entry of dynamicCache.values()) {
        if (entry.redraw) {
          entry.redraw();
          entry.texture.needsUpdate = true;
        }
      }
    })
    .catch(() => {
      // Ignore font load errors; fallback fonts already rendered cleanly.
    });
}

function getOrCreateTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: {
    srgb?: boolean;
    maxAnisotropy?: number;
    hasText?: boolean;
    generateMipmaps?: boolean;
  } = {}
): THREE.CanvasTexture {
  const existing = textureCache.get(key);
  if (existing) {
    if (opts.maxAnisotropy && existing.texture.anisotropy < opts.maxAnisotropy) {
      existing.texture.anisotropy = opts.maxAnisotropy;
      existing.texture.needsUpdate = true;
    }
    return existing.texture;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, width, height);
  }

  const texture = new THREE.CanvasTexture(canvas);
  if (opts.srgb !== false) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.anisotropy = Math.max(1, Math.min(16, opts.maxAnisotropy ?? 4));
  if (opts.generateMipmaps === false) {
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
  } else {
    texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const entry: CachedEntry = {
    texture,
    redraw:
      opts.hasText && ctx
        ? () => {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, width, height);
            draw(ctx, width, height);
          }
        : undefined,
  };
  textureCache.set(key, entry);

  if (opts.hasText) {
    scheduleFontRefresh();
  }
  return texture;
}

function getOrCreateDynamicTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: {
    maxAnisotropy?: number;
    hasText?: boolean;
  } = {}
): THREE.CanvasTexture {
  const existing = dynamicCache.get(key);
  if (existing) {
    // Refresh LRU position
    dynamicCache.delete(key);
    dynamicCache.set(key, existing);
    return existing.texture;
  }

  if (dynamicCache.size >= MAX_DYNAMIC_CACHE) {
    const oldestKey = dynamicCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = dynamicCache.get(oldestKey);
      oldest?.texture.dispose();
      dynamicCache.delete(oldestKey);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, width, height);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.max(1, Math.min(8, opts.maxAnisotropy ?? 4));
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const entry: CachedEntry = {
    texture,
    redraw:
      opts.hasText && ctx
        ? () => {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, width, height);
            draw(ctx, width, height);
          }
        : undefined,
  };
  dynamicCache.set(key, entry);

  if (opts.hasText) {
    scheduleFontRefresh();
  }
  return texture;
}

export function disposeTextureCache(): void {
  for (const entry of textureCache.values()) {
    entry.texture.dispose();
  }
  textureCache.clear();
  for (const entry of dynamicCache.values()) {
    entry.texture.dispose();
  }
  dynamicCache.clear();
  fontRefreshScheduled = false;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}

function isLightHex(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62;
}

function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  baseSize: number,
  minSize: number,
  fontFamily: string,
  weight = '800',
  fillStyle = '#2B1810',
  strokeStyle = 'rgba(255,255,255,0.92)',
  lineWidth = 6
): void {
  let size = baseSize;
  ctx.font = `${weight} ${size}px ${fontFamily}`;
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 2;
    ctx.font = `${weight} ${size}px ${fontFamily}`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  if (strokeStyle && lineWidth > 0) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.strokeText(text, x, y, maxWidth + 4);
  }
  ctx.fillStyle = fillStyle;
  ctx.fillText(text, x, y, maxWidth + 4);
}

function drawPricePill(
  ctx: CanvasRenderingContext2D,
  label: string,
  cx: number,
  cy: number,
  bgTop = '#2A1B2E',
  bgBot = '#120A15',
  border = '#0E0710',
  textColor = '#FFF7D1',
  opts: {
    w?: number;
    h?: number;
    fontSize?: number;
    minFontSize?: number;
    borderWidth?: number;
    innerRim?: string;
    glossAlpha?: number;
    textStroke?: string;
    textStrokeWidth?: number;
  } = {}
): void {
  const w = opts.w ?? 454;
  const h = opts.h ?? 248;
  const rad = Math.min(h / 2, 62);
  const x = cx - w / 2;
  const y = cy - h / 2;
  const borderWidth = opts.borderWidth ?? 12;

  ctx.save();
  ctx.shadowColor = 'rgba(18, 10, 20, 0.36)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 8;

  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(0.52, '#1D1220');
  grad.addColorStop(1, bgBot);
  roundRectPath(ctx, x, y, w, h, rad);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  ctx.save();
  // Subtle upper gloss reflection (kept low so dark-espresso pill stays > 14:1 contrast!)
  const glossAlpha = opts.glossAlpha ?? 0.11;
  if (glossAlpha > 0) {
    roundRectPath(ctx, x + 12, y + 10, w - 24, h * 0.36, rad * 0.68);
    ctx.fillStyle = `rgba(255,255,255,${glossAlpha})`;
    ctx.fill();
  }

  // Crisp metallic gold inner highlight rim
  roundRectPath(ctx, x + 8, y + 8, w - 16, h - 16, Math.max(8, rad - 6));
  ctx.lineWidth = 6;
  ctx.strokeStyle = opts.innerRim ?? '#F5C443';
  ctx.stroke();

  // Bold outer contour
  roundRectPath(ctx, x, y, w, h, rad);
  ctx.lineWidth = borderWidth;
  ctx.strokeStyle = border;
  ctx.stroke();

  drawFittedText(
    ctx,
    label,
    cx,
    cy + 5,
    w - 34,
    opts.fontSize ?? 148,
    opts.minFontSize ?? 104,
    FONT_DISPLAY,
    '900',
    textColor,
    opts.textStroke ?? '#0D0610',
    opts.textStrokeWidth ?? 12
  );
  ctx.restore();
}

function drawPropertyColorBar(
  ctx: CanvasRenderingContext2D,
  w: number,
  barH: number,
  by: number,
  groupHex: string,
  shortName: string,
  inwardAtBottom: boolean,
  drawSeparator = true,
  isCyber = false
): void {
  const bandGrad = ctx.createLinearGradient(0, by, 0, by + barH);
  if (isCyber) {
    bandGrad.addColorStop(0, mixHex(groupHex, '#FFFFFF', 0.24));
    bandGrad.addColorStop(0.45, groupHex);
    bandGrad.addColorStop(1, mixHex(groupHex, '#050816', 0.34));
  } else {
    bandGrad.addColorStop(0, mixHex(groupHex, '#FFFFFF', 0.12));
    bandGrad.addColorStop(0.45, groupHex);
    bandGrad.addColorStop(1, mixHex(groupHex, '#000000', 0.2));
  }
  ctx.fillStyle = bandGrad;
  ctx.fillRect(0, by, w, barH);

  // Clean subtle top highlight strip
  ctx.fillStyle = isCyber ? 'rgba(0, 245, 255, 0.24)' : 'rgba(255,255,255,0.22)';
  roundRectPath(ctx, 14, by + 10, w - 28, Math.max(18, barH * 0.16), 14);
  ctx.fill();

  // Subtle dark inner vignette at bottom of bar for jewel depth
  ctx.fillStyle = isCyber ? 'rgba(5, 8, 22, 0.32)' : 'rgba(20, 10, 5, 0.16)';
  ctx.fillRect(0, by + barH - 16, w, 16);

  if (drawSeparator) {
    const sepY = inwardAtBottom ? by : by + barH;
    ctx.fillStyle = isCyber ? '#050816' : '#1A0F08';
    ctx.fillRect(0, sepY - 8, w, 16);
    ctx.fillStyle = isCyber ? '#00F0FF' : '#F2C14E';
    ctx.fillRect(0, sepY - 4, w, 8);
  }

  // Ultra-legible high-contrast bold street short-label printed directly on the raised bar
  const lightBar = isLightHex(groupHex);
  const fill = lightBar ? '#101528' : '#FFFFFF';
  const stroke = lightBar ? '#FFFFFF' : '#090D1E';
  const baseFontSize = barH >= 220 ? 116 : 94;
  const minFontSize = barH >= 220 ? 74 : 58;
  ctx.save();
  ctx.shadowColor = lightBar ? 'rgba(255,255,255,0.4)' : 'rgba(5, 8, 20, 0.72)';
  ctx.shadowBlur = isCyber ? 12 : 8;
  ctx.shadowOffsetY = 4;
  drawFittedText(
    ctx,
    shortName.toUpperCase(),
    w / 2,
    by + barH / 2 + 4,
    w - 28,
    baseFontSize,
    minFontSize,
    FONT_DISPLAY,
    '900',
    fill,
    stroke,
    18
  );
  ctx.restore();
}

function drawTrainIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Steam puffs
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.strokeStyle = '#6B728E';
  ctx.lineWidth = 2.5;
  for (const [px, py, pr] of [
    [-26, -34, 10],
    [-12, -44, 13],
    [8, -48, 15],
  ] as const) {
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Smokestack
  roundRectPath(ctx, -40, -28, 16, 26, 4);
  ctx.fillStyle = '#2E344E';
  ctx.fill();
  ctx.fillStyle = '#F7C948';
  ctx.fillRect(-43, -32, 22, 6);

  // Boiler body
  const bGrad = ctx.createLinearGradient(0, -12, 0, 26);
  bGrad.addColorStop(0, '#4E587E');
  bGrad.addColorStop(1, '#22273C');
  roundRectPath(ctx, -48, -8, 66, 36, 12);
  ctx.fillStyle = bGrad;
  ctx.fill();
  ctx.strokeStyle = '#191D2E';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Golden boiler bands
  ctx.fillStyle = '#F7C948';
  ctx.fillRect(-24, -8, 6, 36);
  ctx.fillRect(-2, -8, 6, 36);

  // Cab
  roundRectPath(ctx, 10, -26, 38, 54, 6);
  ctx.fillStyle = '#C83E4D';
  ctx.fill();
  ctx.strokeStyle = '#6E1A24';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Cab roof
  roundRectPath(ctx, 6, -32, 46, 10, 4);
  ctx.fillStyle = '#F7C948';
  ctx.fill();

  // Cab window
  roundRectPath(ctx, 18, -16, 22, 18, 4);
  ctx.fillStyle = '#BEEBFF';
  ctx.fill();
  ctx.strokeStyle = '#FFE08A';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Cowcatcher
  ctx.beginPath();
  ctx.moveTo(-46, 16);
  ctx.lineTo(-62, 34);
  ctx.lineTo(-42, 34);
  ctx.closePath();
  ctx.fillStyle = '#E09F24';
  ctx.fill();

  // Headlight glow
  ctx.beginPath();
  ctx.arc(-48, 4, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#FFF3A1';
  ctx.fill();
  ctx.strokeStyle = '#D98E16';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Wheels
  for (const [wx, wr] of [
    [-30, 12],
    [-4, 12],
    [28, 16],
  ] as const) {
    ctx.beginPath();
    ctx.arc(wx, 34, wr, 0, Math.PI * 2);
    ctx.fillStyle = '#D93B48';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#22273C';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(wx, 34, wr * 0.35, 0, Math.PI * 2);
    ctx.fillStyle = '#FFE08A';
    ctx.fill();
  }

  ctx.restore();
}

function drawBulbIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Soft radiant glow
  const glow = ctx.createRadialGradient(0, -10, 6, 0, -10, 58);
  glow.addColorStop(0, 'rgba(255, 224, 90, 0.72)');
  glow.addColorStop(1, 'rgba(255, 224, 90, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, -10, 58, 0, Math.PI * 2);
  ctx.fill();

  // Rays
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 38, -10 + Math.sin(a) * 38);
    ctx.lineTo(Math.cos(a) * 49, -10 + Math.sin(a) * 49);
    ctx.stroke();
  }

  // Glass bulb
  const g = ctx.createRadialGradient(-8, -22, 4, 0, -10, 32);
  g.addColorStop(0, '#FFFDF0');
  g.addColorStop(0.55, '#FFE066');
  g.addColorStop(1, '#F59F00');
  ctx.beginPath();
  ctx.arc(0, -10, 30, 0.28 * Math.PI, 0.72 * Math.PI, true);
  ctx.quadraticCurveTo(-18, 22, -14, 28);
  ctx.lineTo(14, 28);
  ctx.quadraticCurveTo(18, 22, Math.cos(0.28 * Math.PI) * 30, -10 + Math.sin(0.28 * Math.PI) * 30);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#9C5700';
  ctx.stroke();

  // Lightning bolt filament
  ctx.beginPath();
  ctx.moveTo(4, -26);
  ctx.lineTo(-9, -6);
  ctx.lineTo(1, -6);
  ctx.lineTo(-5, 14);
  ctx.lineTo(10, -10);
  ctx.lineTo(0, -10);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  // Screw base
  roundRectPath(ctx, -14, 28, 28, 18, 6);
  ctx.fillStyle = '#8E9AAF';
  ctx.fill();
  ctx.strokeStyle = '#3D4859';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-12, 34);
  ctx.lineTo(12, 34);
  ctx.moveTo(-12, 40);
  ctx.lineTo(12, 40);
  ctx.stroke();

  ctx.restore();
}

function drawWaterIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Soft aqua glow
  const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, 56);
  glow.addColorStop(0, 'rgba(56, 189, 248, 0.5)');
  glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.fill();

  // Pipe & faucet
  ctx.fillStyle = '#E2E8F0';
  ctx.strokeStyle = '#2B5B73';
  ctx.lineWidth = 3.5;
  roundRectPath(ctx, -46, -16, 60, 20, 6);
  ctx.fill();
  ctx.stroke();
  roundRectPath(ctx, 2, -16, 22, 34, 8);
  ctx.fill();
  ctx.stroke();

  // Valve handle (gold)
  roundRectPath(ctx, -18, -32, 12, 18, 4);
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();
  ctx.stroke();
  roundRectPath(ctx, -36, -40, 48, 12, 6);
  ctx.fillStyle = '#F5B82E';
  ctx.fill();
  ctx.strokeStyle = '#8A5408';
  ctx.stroke();

  // Glossy droplet
  const dGrad = ctx.createRadialGradient(8, 30, 2, 13, 34, 18);
  dGrad.addColorStop(0, '#E0F7FF');
  dGrad.addColorStop(0.45, '#38BDF8');
  dGrad.addColorStop(1, '#0284C7');
  ctx.beginPath();
  ctx.moveTo(13, 18);
  ctx.quadraticCurveTo(28, 34, 24, 44);
  ctx.arc(13, 41, 11.5, 0.2, Math.PI - 0.2);
  ctx.quadraticCurveTo(-2, 34, 13, 18);
  ctx.closePath();
  ctx.fillStyle = dGrad;
  ctx.fill();
  ctx.strokeStyle = '#0369A1';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.restore();
}

function drawChestIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  const glow = ctx.createRadialGradient(0, -4, 6, 0, -4, 58);
  glow.addColorStop(0, 'rgba(255, 221, 87, 0.65)');
  glow.addColorStop(1, 'rgba(255, 221, 87, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, -4, 58, 0, Math.PI * 2);
  ctx.fill();

  // Open lid
  roundRectPath(ctx, -44, -40, 88, 34, 14);
  ctx.fillStyle = '#2563EB';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#F7C948';
  ctx.stroke();

  // Overflowing coins
  for (const [gx, gy] of [
    [-26, -8],
    [-12, -16],
    [0, -18],
    [14, -15],
    [26, -8],
    [-18, -4],
    [6, -6],
    [20, -4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(gx, gy, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#FFD43B';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#B4690E';
    ctx.stroke();
  }

  // Chest body
  const bGrad = ctx.createLinearGradient(0, -4, 0, 40);
  bGrad.addColorStop(0, '#1D4ED8');
  bGrad.addColorStop(1, '#1E3A8A');
  roundRectPath(ctx, -46, -4, 92, 46, 10);
  ctx.fillStyle = bGrad;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#F7C948';
  ctx.stroke();

  // Gold vertical straps & clasp
  ctx.fillStyle = '#F7C948';
  ctx.fillRect(-30, -4, 10, 46);
  ctx.fillRect(20, -4, 10, 46);
  roundRectPath(ctx, -11, -10, 22, 24, 6);
  ctx.fillStyle = '#FFE066';
  ctx.fill();
  ctx.strokeStyle = '#9C5700';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.restore();
}

function drawQuestionIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, 62);
  glow.addColorStop(0, 'rgba(255, 196, 61, 0.7)');
  glow.addColorStop(1, 'rgba(255, 120, 40, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `900 118px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(120, 26, 8, 0.35)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 5;
  ctx.strokeStyle = '#FFFDF5';
  ctx.lineWidth = 14;
  ctx.strokeText('?', 0, 6);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#8F240C';
  ctx.lineWidth = 6;
  ctx.strokeText('?', 0, 6);
  const g = ctx.createLinearGradient(0, -52, 0, 52);
  g.addColorStop(0, '#FFE066');
  g.addColorStop(0.5, '#FF7A2F');
  g.addColorStop(1, '#E03131');
  ctx.fillStyle = g;
  ctx.fillText('?', 0, 6);

  ctx.restore();
}

function drawTaxIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  isLuxury: boolean
): void {
  ctx.save();
  ctx.translate(cx, cy);

  if (isLuxury) {
    // Gold ring band
    ctx.beginPath();
    ctx.arc(0, 14, 24, 0, Math.PI * 2);
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#F5B82E';
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#8C5208';
    ctx.stroke();

    // Faceted diamond
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-26, -24);
    ctx.lineTo(-14, -40);
    ctx.lineTo(14, -40);
    ctx.lineTo(26, -24);
    ctx.closePath();
    const dg = ctx.createLinearGradient(-20, -40, 20, 0);
    dg.addColorStop(0, '#FFFFFF');
    dg.addColorStop(0.45, '#7DD3FC');
    dg.addColorStop(1, '#2563EB');
    ctx.fillStyle = dg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#1E3A8A';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-26, -24);
    ctx.lineTo(26, -24);
    ctx.moveTo(-14, -40);
    ctx.lineTo(0, 0);
    ctx.lineTo(14, -40);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    // Income tax gold medallion coin stack
    for (let i = 2; i >= 0; i--) {
      const oy = 20 - i * 10;
      ctx.beginPath();
      ctx.ellipse(0, oy, 34, 15, 0, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? '#FFE066' : '#E59F1A';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#8C5208';
      ctx.stroke();
    }
    drawFittedText(
      ctx,
      '$',
      0,
      -4,
      60,
      46,
      36,
      FONT_DISPLAY,
      '900',
      '#B42318',
      '#FFF8D6',
      5
    );
  }

  ctx.restore();
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  innerR: number,
  fill: string
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i / 8) * Math.PI * 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

function drawSideTile(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tile: TileDef,
  inwardAtBottom: boolean,
  mapId: MapId = 'tropical'
): void {
  const isCyber = mapId === 'cyberpunk';
  const barH = Math.round(h * (COLOR_BAR_DEPTH / TILE_D)); // ~259px on 512×768 (matches COLOR_BAR_DEPTH=0.52)
  const groupHex = tile.group ? GROUP_COLORS[tile.group] : undefined;
  const barLabel = getBoardBarLabel(tile);

  if (isCyber) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    if (tile.type === 'chance') {
      bg.addColorStop(0, '#27103B');
      bg.addColorStop(1, '#12071F');
    } else if (tile.type === 'community') {
      bg.addColorStop(0, '#0C2447');
      bg.addColorStop(1, '#071126');
    } else {
      bg.addColorStop(0, '#18213E');
      bg.addColorStop(1, '#0D1329');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle glowing cyber PCB gridlines
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.1)';
    ctx.lineWidth = 3;
    for (let gx = 64; gx < w; gx += 64) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 64; gy < h; gy += 64) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }
  } else if (tile.type === 'chance') {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#FFFFFF');
    bg.addColorStop(1, '#FFF3DF');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  } else if (tile.type === 'community') {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#FFFFFF');
    bg.addColorStop(1, '#E8F4FF');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
  }

  if (tile.type === 'property' && groupHex) {
    const by = inwardAtBottom ? h - barH : 0;
    drawPropertyColorBar(ctx, w, barH, by, groupHex, barLabel, inwardAtBottom, true, isCyber);

    // Unobstructed price zone clear of both 259px color bar & 80px outer owner strip
    const bodyCenterY = inwardAtBottom ? 290 : 478;

    if (typeof tile.price === 'number') {
      drawPricePill(
        ctx,
        `$${tile.price.toLocaleString('en-US')}`,
        w / 2,
        bodyCenterY,
        isCyber ? '#0D1733' : '#291A2E',
        isCyber ? '#060A18' : '#140C18',
        isCyber ? '#00F0FF' : '#0C0610',
        isCyber ? '#FFF4B8' : '#FFF7D1',
        {
          w: 458,
          h: 252,
          fontSize: 150,
          minFontSize: 112,
          borderWidth: 12,
          innerRim: isCyber ? '#FF2A85' : '#F5C443',
          glossAlpha: 0.1,
          textStroke: '#050814',
          textStrokeWidth: 12,
        }
      );
    }
  } else if (tile.type === 'railroad') {
    const hdrH = 166;
    const by = inwardAtBottom ? h - hdrH : 0;
    drawPropertyColorBar(
      ctx,
      w,
      hdrH,
      by,
      isCyber ? '#1E293B' : '#252D48',
      barLabel,
      inwardAtBottom,
      true,
      isCyber
    );

    const iconY = inwardAtBottom ? 454 : 314;
    const priceY = inwardAtBottom ? 214 : 554;

    ctx.save();
    ctx.translate(w / 2, iconY);
    ctx.scale(2.04, 2.04);
    drawTrainIcon(ctx, 0, 0);
    ctx.restore();

    drawPricePill(
      ctx,
      `$${tile.price ?? 200}`,
      w / 2,
      priceY,
      isCyber ? '#0D1733' : '#291A2E',
      isCyber ? '#060A18' : '#140C18',
      isCyber ? '#00F0FF' : '#0C0610',
      isCyber ? '#E0FBFF' : '#FFF7D1',
      {
        w: 448,
        h: 196,
        fontSize: 142,
        minFontSize: 104,
        borderWidth: 11,
        innerRim: isCyber ? '#00F0FF' : '#F5C443',
        glossAlpha: 0.1,
        textStroke: '#050814',
        textStrokeWidth: 11,
      }
    );
  } else if (tile.type === 'utility') {
    const isElectric = tile.index === 12;
    const hdrH = 166;
    const by = inwardAtBottom ? h - hdrH : 0;
    drawPropertyColorBar(
      ctx,
      w,
      hdrH,
      by,
      isElectric ? '#F59F00' : '#0284C7',
      barLabel,
      inwardAtBottom,
      true,
      isCyber
    );

    const iconY = inwardAtBottom ? 454 : 314;
    const priceY = inwardAtBottom ? 214 : 554;

    ctx.save();
    ctx.translate(w / 2, iconY);
    ctx.scale(2.04, 2.04);
    if (isElectric) drawBulbIcon(ctx, 0, 0);
    else drawWaterIcon(ctx, 0, 0);
    ctx.restore();

    drawPricePill(
      ctx,
      `$${tile.price ?? 150}`,
      w / 2,
      priceY,
      isCyber ? '#0D1733' : '#291A2E',
      isCyber ? '#060A18' : '#140C18',
      isCyber ? (isElectric ? '#FFD43B' : '#00F0FF') : '#0C0610',
      '#FFF7D1',
      {
        w: 448,
        h: 196,
        fontSize: 142,
        minFontSize: 104,
        borderWidth: 11,
        innerRim: isElectric ? '#FFD43B' : '#00F0FF',
        glossAlpha: 0.1,
        textStroke: '#050814',
        textStrokeWidth: 11,
      }
    );
  } else if (tile.type === 'chance') {
    roundRectPath(ctx, 30, 36, w - 60, 130, 34);
    const hg = ctx.createLinearGradient(0, 36, 0, 166);
    if (isCyber) {
      hg.addColorStop(0, '#FF2A85');
      hg.addColorStop(1, '#9D174D');
    } else {
      hg.addColorStop(0, '#FF8C2E');
      hg.addColorStop(1, '#D94312');
    }
    ctx.fillStyle = hg;
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.strokeStyle = isCyber ? '#FFE066' : '#4A1004';
    ctx.stroke();

    drawFittedText(
      ctx,
      'CƠ HỘI',
      w / 2,
      104,
      w - 86,
      86,
      58,
      FONT_DISPLAY,
      '900',
      '#FFFFFF',
      isCyber ? '#2B041B' : '#3A0B02',
      14
    );

    ctx.save();
    ctx.translate(w / 2, 408);
    ctx.scale(2.5, 2.5);
    drawQuestionIcon(ctx, 0, 0);
    ctx.restore();

    drawFourPointStar(ctx, 90, 280, 30, 10, isCyber ? '#FF2A85' : '#FFB703');
    drawFourPointStar(ctx, 418, 506, 26, 9, isCyber ? '#00F0FF' : '#FF7A2F');

    drawPricePill(
      ctx,
      'CHANCE',
      w / 2,
      650,
      isCyber ? '#1D092E' : '#291A2E',
      isCyber ? '#0D0417' : '#140C18',
      isCyber ? '#FF2A85' : '#0C0610',
      '#FFE484',
      {
        w: 410,
        h: 126,
        fontSize: 74,
        minFontSize: 54,
        borderWidth: 9,
        innerRim: isCyber ? '#FF2A85' : '#FF922B',
        glossAlpha: 0.1,
        textStroke: '#0B050F',
        textStrokeWidth: 8,
      }
    );
  } else if (tile.type === 'community') {
    roundRectPath(ctx, 30, 36, w - 60, 130, 34);
    const hg = ctx.createLinearGradient(0, 36, 0, 166);
    if (isCyber) {
      hg.addColorStop(0, '#00D4FF');
      hg.addColorStop(1, '#0369A1');
    } else {
      hg.addColorStop(0, '#3B82F6');
      hg.addColorStop(1, '#1D4ED8');
    }
    ctx.fillStyle = hg;
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.strokeStyle = isCyber ? '#B8FBFF' : '#0F255E';
    ctx.stroke();

    drawFittedText(
      ctx,
      'KHÍ VẬN',
      w / 2,
      104,
      w - 86,
      84,
      56,
      FONT_DISPLAY,
      '900',
      '#FFFFFF',
      '#0A1A45',
      14
    );

    ctx.save();
    ctx.translate(w / 2, 408);
    ctx.scale(2.35, 2.35);
    drawChestIcon(ctx, 0, 0);
    ctx.restore();

    drawFourPointStar(ctx, 90, 278, 28, 9.5, isCyber ? '#00F0FF' : '#F59F00');
    drawFourPointStar(ctx, 420, 276, 24, 8, isCyber ? '#FF2A85' : '#38BDF8');

    drawPricePill(
      ctx,
      'CHEST',
      w / 2,
      650,
      isCyber ? '#0A1E3D' : '#291A2E',
      isCyber ? '#050C1C' : '#140C18',
      isCyber ? '#00F0FF' : '#0C0610',
      '#BAE6FD',
      {
        w: 410,
        h: 126,
        fontSize: 74,
        minFontSize: 54,
        borderWidth: 9,
        innerRim: isCyber ? '#00F0FF' : '#60A5FA',
        glossAlpha: 0.1,
        textStroke: '#0B050F',
        textStrokeWidth: 8,
      }
    );
  } else if (tile.type === 'tax') {
    const isLuxury = tile.index === 38;
    const hdrH = 166;
    const by = inwardAtBottom ? h - hdrH : 0;
    drawPropertyColorBar(
      ctx,
      w,
      hdrH,
      by,
      isLuxury ? '#9333EA' : '#E11D48',
      barLabel,
      inwardAtBottom,
      true,
      isCyber
    );

    const iconY = inwardAtBottom ? 454 : 314;
    const priceY = inwardAtBottom ? 214 : 554;

    ctx.save();
    ctx.translate(w / 2, iconY);
    ctx.scale(2.25, 2.25);
    drawTaxIcon(ctx, 0, 0, isLuxury);
    ctx.restore();

    drawPricePill(
      ctx,
      `-$${tile.taxAmount ?? (isLuxury ? 100 : 200)}`,
      w / 2,
      priceY,
      '#2B1220',
      '#160811',
      isCyber ? '#FF2A85' : '#0C040A',
      '#FFF5C2',
      {
        w: 448,
        h: 202,
        fontSize: 138,
        minFontSize: 100,
        borderWidth: 11,
        innerRim: isLuxury ? '#C084FC' : '#FF2A85',
        glossAlpha: 0.1,
        textStroke: '#0B0409',
        textStrokeWidth: 11,
      }
    );
  }

  // Outer tile border
  if (isCyber) {
    ctx.strokeStyle = 'rgba(255, 42, 133, 0.42)';
    ctx.lineWidth = 6;
    ctx.strokeRect(17, 17, w - 34, h - 34);
    ctx.strokeStyle = '#00E5FF';
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, w - 12, h - 12);
  } else {
    ctx.strokeStyle = 'rgba(26, 15, 8, 0.22)';
    ctx.lineWidth = 6;
    ctx.strokeRect(15, 15, w - 30, h - 30);
    ctx.strokeStyle = '#B88435';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, w - 14, h - 14);
  }
}

function drawCornerTile(
  ctx: CanvasRenderingContext2D,
  s: number,
  tile: TileDef,
  mapId: MapId = 'tropical'
): void {
  const isCyber = mapId === 'cyberpunk';
  const cx = s / 2;
  const cy = s / 2;

  if (tile.type === 'go' || tile.index === 0) {
    const g = ctx.createRadialGradient(cx, cy, 36, cx, cy, s * 0.72);
    if (isCyber) {
      g.addColorStop(0, '#1B2D52');
      g.addColorStop(0.55, '#0F1836');
      g.addColorStop(1, '#070A1A');
    } else {
      g.addColorStop(0, '#FFFDF0');
      g.addColorStop(0.55, '#FFE89B');
      g.addColorStop(1, '#EDA936');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);

    // Sunburst / Cyber laser rays
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 16; i++) {
      ctx.rotate(Math.PI / 8);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-26, -s);
      ctx.lineTo(26, -s);
      ctx.closePath();
      ctx.fillStyle = isCyber ? 'rgba(0, 240, 255, 0.14)' : 'rgba(255,255,255,0.24)';
      ctx.fill();
    }
    ctx.restore();

    // Directional arrow pointing toward tile 1 (-X = canvas left)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(52, s - 92);
    ctx.lineTo(176, s - 156);
    ctx.lineTo(176, s - 118);
    ctx.lineTo(466, s - 118);
    ctx.lineTo(466, s - 66);
    ctx.lineTo(176, s - 66);
    ctx.lineTo(176, s - 28);
    ctx.closePath();
    ctx.fillStyle = isCyber ? '#FF2A85' : '#E03131';
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = isCyber ? '#00F0FF' : '#FFF5D6';
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy - 14);
    ctx.rotate(-Math.PI / 4);
    drawFittedText(
      ctx,
      'XUẤT PHÁT',
      0,
      -148,
      460,
      56,
      38,
      FONT_BODY,
      '900',
      isCyber ? '#00F0FF' : '#6B3104',
      isCyber ? '#070A1A' : '#FFFDF5',
      14
    );
    ctx.font = `900 206px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = isCyber ? '#00F0FF' : '#FFFDF5';
    ctx.lineWidth = 30;
    ctx.strokeText('GO', 0, 2);
    ctx.strokeStyle = isCyber ? '#080C1F' : '#6B120C';
    ctx.lineWidth = 14;
    ctx.strokeText('GO', 0, 2);
    const tg = ctx.createLinearGradient(0, -96, 0, 96);
    if (isCyber) {
      tg.addColorStop(0, '#FFE066');
      tg.addColorStop(1, '#FF2A85');
    } else {
      tg.addColorStop(0, '#FF6B4A');
      tg.addColorStop(1, '#C92A2A');
    }
    ctx.fillStyle = tg;
    ctx.fillText('GO', 0, 2);

    // Giant +$200 ribbon pill
    roundRectPath(ctx, -172, 110, 344, 102, 51);
    const pg = ctx.createLinearGradient(0, 110, 0, 212);
    if (isCyber) {
      pg.addColorStop(0, '#00F5D4');
      pg.addColorStop(1, '#0284C7');
    } else {
      pg.addColorStop(0, '#2ECC71');
      pg.addColorStop(1, '#128543');
    }
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = isCyber ? '#FFFFFF' : '#FFF8D6';
    ctx.stroke();
    drawFittedText(ctx, '+$200', 0, 164, 296, 72, 52, FONT_DISPLAY, '900', '#FFFFFF', '#06283D', 10);
    ctx.restore();
  } else if (tile.type === 'jail' || tile.index === 10) {
    const bg = ctx.createLinearGradient(0, s, s, 0);
    if (isCyber) {
      bg.addColorStop(0, '#101830');
      bg.addColorStop(1, '#1A2444');
    } else {
      bg.addColorStop(0, '#F3E3C8');
      bg.addColorStop(1, '#FFF9EE');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, s, s);

    ctx.strokeStyle = isCyber ? 'rgba(0, 240, 255, 0.16)' : 'rgba(148, 108, 62, 0.2)';
    ctx.lineWidth = 6;
    for (let k = 110; k < s; k += 110) {
      ctx.beginPath();
      ctx.moveTo(k, 0);
      ctx.lineTo(k, s);
      ctx.moveTo(0, k);
      ctx.lineTo(s, k);
      ctx.stroke();
    }

    const jx = 304;
    const jy = 34;
    const jSize = 430;
    ctx.save();
    roundRectPath(ctx, jx, jy, jSize, jSize, 24);
    ctx.clip();
    ctx.fillStyle = isCyber ? '#FF2A85' : '#FACC15';
    ctx.fillRect(jx, jy, jSize, jSize);
    ctx.strokeStyle = isCyber ? '#0A0F24' : '#1E293B';
    ctx.lineWidth = 28;
    for (let p = -jSize; p < jSize * 2; p += 58) {
      ctx.beginPath();
      ctx.moveTo(jx + p, jy);
      ctx.lineTo(jx + p - jSize, jy + jSize);
      ctx.stroke();
    }
    ctx.restore();

    roundRectPath(ctx, jx + 34, jy + 34, jSize - 68, jSize - 68, 16);
    ctx.fillStyle = isCyber ? '#0D1326' : '#334155';
    ctx.fill();

    ctx.strokeStyle = isCyber ? 'rgba(0, 240, 255, 0.45)' : 'rgba(15, 23, 42, 0.62)';
    ctx.lineWidth = isCyber ? 10 : 16;
    for (let bx = jx + 82; bx < jx + jSize - 46; bx += 62) {
      ctx.beginPath();
      ctx.moveTo(bx, jy + 42);
      ctx.lineTo(bx, jy + jSize - 42);
      ctx.stroke();
    }

    roundRectPath(ctx, jx, jy, jSize, jSize, 24);
    ctx.lineWidth = 12;
    ctx.strokeStyle = isCyber ? '#00F0FF' : '#1E293B';
    ctx.stroke();

    ctx.save();
    ctx.translate(jx + jSize / 2, jy + jSize / 2);
    ctx.rotate(-Math.PI / 4);
    drawFittedText(
      ctx,
      'NHÀ TÙ',
      0,
      0,
      320,
      68,
      48,
      FONT_DISPLAY,
      '900',
      isCyber ? '#FFE066' : '#FDE047',
      '#080C1F',
      13
    );
    ctx.restore();

    ctx.save();
    ctx.translate(216, 566);
    ctx.rotate(-Math.PI / 4);
    roundRectPath(ctx, -180, -48, 360, 96, 44);
    ctx.fillStyle = isCyber ? 'rgba(12, 18, 40, 0.94)' : 'rgba(255, 251, 240, 0.94)';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = isCyber ? '#00F0FF' : '#7C2D12';
    ctx.stroke();
    drawFittedText(
      ctx,
      'THĂM TÙ',
      0,
      3,
      320,
      56,
      40,
      FONT_DISPLAY,
      '900',
      isCyber ? '#00F0FF' : '#5C290E',
      isCyber ? '#060916' : '#FFFDF7',
      9
    );
    ctx.restore();
  } else if (tile.type === 'airport' || tile.index === 20) {
    const g = ctx.createRadialGradient(cx, cy, 30, cx, cy, s * 0.74);
    if (isCyber) {
      g.addColorStop(0, '#0C2D57');
      g.addColorStop(0.55, '#091836');
      g.addColorStop(1, '#050817');
    } else {
      g.addColorStop(0, '#E0F7FF');
      g.addColorStop(0.52, '#7DD3FC');
      g.addColorStop(1, '#0284C7');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);

    ctx.save();
    ctx.translate(cx - 54, cy - 54);
    ctx.rotate(-Math.PI / 4);
    roundRectPath(ctx, -360, -110, 720, 220, 30);
    ctx.fillStyle = isCyber ? '#080E21' : '#1E293B';
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = isCyber ? '#00F0FF' : '#38BDF8';
    ctx.stroke();

    ctx.strokeStyle = isCyber ? '#00F0FF' : '#F8FAFC';
    ctx.lineWidth = 14;
    ctx.setLineDash([48, 34]);
    ctx.beginPath();
    ctx.moveTo(-310, 0);
    ctx.lineTo(310, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = isCyber ? '#FF2A85' : '#FACC15';
    for (let dx = -280; dx <= 280; dx += 112) {
      ctx.beginPath();
      ctx.arc(dx, -86, 10, 0, Math.PI * 2);
      ctx.arc(dx, 86, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(cx + 104, cy + 104);
    ctx.rotate(-Math.PI / 4);
    roundRectPath(ctx, -230, -76, 460, 152, 54);
    const pg = ctx.createLinearGradient(0, -76, 0, 76);
    if (isCyber) {
      pg.addColorStop(0, '#101B3A');
      pg.addColorStop(1, '#070C1E');
    } else {
      pg.addColorStop(0, '#FFFFFF');
      pg.addColorStop(1, '#E0F2FE');
    }
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = isCyber ? '#00F0FF' : '#0369A1';
    ctx.stroke();
    drawFittedText(
      ctx,
      'SÂN BAY',
      0,
      -20,
      400,
      74,
      52,
      FONT_DISPLAY,
      '900',
      isCyber ? '#FFFFFF' : '#0C4A6E',
      isCyber ? '#061229' : '#FFFFFF',
      10
    );
    drawFittedText(
      ctx,
      isCyber ? '✈ HYPER-JET' : '✈ BAY TỰ DO',
      0,
      40,
      380,
      38,
      28,
      FONT_BODY,
      '900',
      isCyber ? '#00F0FF' : '#0284C7',
      isCyber ? '#050A18' : '#FFFFFF',
      6
    );
    ctx.restore();
  } else {
    const g = ctx.createRadialGradient(cx, cy, 30, cx, cy, s * 0.74);
    if (isCyber) {
      g.addColorStop(0, '#4A0E4E');
      g.addColorStop(0.5, '#25073B');
      g.addColorStop(1, '#0A061C');
    } else {
      g.addColorStop(0, '#FFF8D6');
      g.addColorStop(0.45, '#F59E0B');
      g.addColorStop(1, '#9F1239');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);

    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 16; i++) {
      ctx.rotate(Math.PI / 8);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-24, -s);
      ctx.lineTo(24, -s);
      ctx.closePath();
      ctx.fillStyle = isCyber ? 'rgba(255, 42, 133, 0.22)' : 'rgba(255, 245, 190, 0.24)';
      ctx.fill();
    }
    ctx.restore();

    for (const [r, alpha, lw] of [
      [272, 0.55, 14],
      [212, 0.8, 12],
      [148, 0.9, 8],
    ] as const) {
      ctx.beginPath();
      ctx.arc(cx - 26, cy + 26, r, 0, Math.PI * 2);
      ctx.strokeStyle = isCyber
        ? `rgba(0, 240, 255, ${alpha})`
        : `rgba(255, 232, 130, ${alpha})`;
      ctx.lineWidth = lw;
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(cx - 72, cy + 72);
    ctx.rotate(-Math.PI / 4);
    roundRectPath(ctx, -228, -76, 456, 152, 54);
    const pg = ctx.createLinearGradient(0, -76, 0, 76);
    if (isCyber) {
      pg.addColorStop(0, '#2D073D');
      pg.addColorStop(1, '#10041E');
    } else {
      pg.addColorStop(0, '#881337');
      pg.addColorStop(1, '#4C0519');
    }
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = isCyber ? '#FF2A85' : '#FFE066';
    ctx.stroke();
    drawFittedText(
      ctx,
      'GIẢI ĐẤU',
      0,
      -20,
      400,
      72,
      50,
      FONT_DISPLAY,
      '900',
      isCyber ? '#FFE066' : '#FFE066',
      '#1C0429',
      12
    );
    drawFittedText(
      ctx,
      '🏆 ×2 → ×5',
      0,
      40,
      380,
      40,
      30,
      FONT_DISPLAY,
      '900',
      isCyber ? '#00F0FF' : '#FFFFFF',
      '#1C0429',
      8
    );
    ctx.restore();
  }

  // Ornate beveled square corner frame
  if (isCyber) {
    ctx.strokeStyle = 'rgba(255, 42, 133, 0.72)';
    ctx.lineWidth = 10;
    ctx.strokeRect(26, 26, s - 52, s - 52);
    ctx.strokeStyle = '#00F0FF';
    ctx.lineWidth = 16;
    ctx.strokeRect(10, 10, s - 20, s - 20);
  } else {
    ctx.strokeStyle = 'rgba(255, 250, 224, 0.88)';
    ctx.lineWidth = 14;
    ctx.strokeRect(26, 26, s - 52, s - 52);
    ctx.strokeStyle = '#C9922E';
    ctx.lineWidth = 20;
    ctx.strokeRect(10, 10, s - 20, s - 20);
  }
}

export function createTileTexture(
  tile: TileDef,
  opts: TileTextureOptions = {}
): THREE.CanvasTexture {
  const isCorner =
    tile.index === 0 ||
    tile.index === 10 ||
    tile.index === 20 ||
    tile.index === 30 ||
    tile.type === 'go' ||
    tile.type === 'jail' ||
    tile.type === 'airport' ||
    tile.type === 'festival';
  const inwardAtBottom = Boolean(opts.inwardAtBottom);
  const mapId: MapId = opts.mapId === 'cyberpunk' ? 'cyberpunk' : 'tropical';
  const suffix = mapId === 'cyberpunk' ? ':cyber' : '';
  const key = `tile:${tile.index}:${inwardAtBottom ? 'b' : 't'}:v3${suffix}`;

  if (isCorner) {
    return getOrCreateTexture(
      key,
      768,
      768,
      (ctx, w) => drawCornerTile(ctx, w, tile, mapId),
      { maxAnisotropy: opts.maxAnisotropy, hasText: true }
    );
  }
  return getOrCreateTexture(
    key,
    512,
    768,
    (ctx, w, h) => drawSideTile(ctx, w, h, tile, inwardAtBottom, mapId),
    { maxAnisotropy: opts.maxAnisotropy, hasText: true }
  );
}

/**
 * Crisp 512×240 glossy Hasbro color-bar banner texture with bold high-contrast street name,
 * placed directly atop the raised 3D color bar mesh so text stays sharp and unobstructed.
 */
export function createPropertyBarTexture(
  tile: TileDef,
  maxAnisotropy = 4,
  mapId: MapId = 'tropical'
): THREE.CanvasTexture {
  const isCyber = mapId === 'cyberpunk';
  const groupHex = tile.group ? GROUP_COLORS[tile.group] : '#D49B38';
  const barLabel = getBoardBarLabel(tile);
  const suffix = isCyber ? ':cyber' : '';
  return getOrCreateTexture(
    `propbar:${tile.index}:v3${suffix}`,
    512,
    260,
    (ctx, w, h) => {
      drawPropertyColorBar(ctx, w, h, 0, groupHex, barLabel, false, false, isCyber);
      ctx.strokeStyle = isCyber ? 'rgba(0, 240, 255, 0.72)' : 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, w - 8, h - 8);
    },
    { maxAnisotropy, hasText: true }
  );
}

function drawArcText(
  ctx: CanvasRenderingContext2D,
  text: string,
  radius: number,
  centerAngle: number,
  stepAngle: number,
  bottomSide: boolean
): void {
  const chars = [...text];
  const total = (chars.length - 1) * stepAngle;
  for (let i = 0; i < chars.length; i++) {
    const offset = -total / 2 + i * stepAngle;
    const angle = bottomSide ? centerAngle - offset : centerAngle + offset;
    ctx.save();
    ctx.rotate(angle);
    ctx.translate(0, bottomSide ? radius : -radius);
    ctx.strokeText(chars[i], 0, 0);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
  }
}

export function createCenterPlazaTexture(
  maxAnisotropy = 4,
  mapId: MapId = 'tropical'
): THREE.CanvasTexture {
  const isCyber = mapId === 'cyberpunk';
  return getOrCreateTexture(
    isCyber ? 'center:plaza:cyber' : 'center:plaza',
    1024,
    1024,
    (ctx, s) => {
      const cx = s / 2;
      const cy = s / 2;

      const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, s * 0.72);
      if (isCyber) {
        bg.addColorStop(0, '#1B1142');
        bg.addColorStop(0.45, '#100C2D');
        bg.addColorStop(0.8, '#09091E');
        bg.addColorStop(1, '#050614');
      } else {
        bg.addColorStop(0, '#7B3153');
        bg.addColorStop(0.42, '#58203B');
        bg.addColorStop(0.78, '#3B1328');
        bg.addColorStop(1, '#260B1A');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, s, s);

      // Subtle radiant sunburst / cyber holo wedges
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < 32; i++) {
        ctx.rotate((Math.PI * 2) / 32);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-26, -s);
        ctx.lineTo(26, -s);
        ctx.closePath();
        ctx.fillStyle = isCyber
          ? i % 2 === 0
            ? 'rgba(0, 240, 255, 0.055)'
            : 'rgba(255, 42, 133, 0.035)'
          : i % 2 === 0
            ? 'rgba(255, 210, 150, 0.045)'
            : 'rgba(15, 4, 12, 0.07)';
        ctx.fill();
      }
      ctx.restore();

      // Inlaid diamond tile grid / glowing cyan PCB circuit grid
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = isCyber ? 'rgba(0, 240, 255, 0.14)' : 'rgba(245, 200, 120, 0.075)';
      ctx.lineWidth = isCyber ? 2.5 : 2;
      for (let p = -s; p <= s; p += 96) {
        ctx.beginPath();
        ctx.moveTo(p, -s);
        ctx.lineTo(p, s);
        ctx.moveTo(-s, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }
      ctx.restore();

      // Perimeter square border
      const borderGrad = ctx.createLinearGradient(0, 0, s, s);
      if (isCyber) {
        borderGrad.addColorStop(0, '#00F0FF');
        borderGrad.addColorStop(0.5, '#FF2A85');
        borderGrad.addColorStop(1, '#00F0FF');
      } else {
        borderGrad.addColorStop(0, '#FFE499');
        borderGrad.addColorStop(0.35, '#D49B38');
        borderGrad.addColorStop(0.65, '#FFF0B8');
        borderGrad.addColorStop(1, '#9E6A1C');
      }

      ctx.strokeStyle = borderGrad;
      ctx.lineWidth = 18;
      ctx.strokeRect(20, 20, s - 40, s - 40);
      ctx.strokeStyle = isCyber ? 'rgba(0, 240, 255, 0.5)' : 'rgba(255, 240, 184, 0.45)';
      ctx.lineWidth = 4;
      ctx.strokeRect(42, 42, s - 84, s - 84);

      for (const [rx, ry] of [
        [72, 72],
        [s - 72, 72],
        [72, s - 72],
        [s - 72, s - 72],
      ] as const) {
        drawFourPointStar(ctx, rx, ry, 28, 10, isCyber ? '#00F0FF' : '#E8B852');
        drawFourPointStar(ctx, rx, ry, 14, 5, isCyber ? '#FF2A85' : '#FFF2C2');
      }

      // Rotate -45° so all emblems, trays, and arc text align upright to (+1,+y,+1) camera
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-Math.PI / 4);

      for (const dir of [-1, 1] as const) {
        const fx = dir * 415;
        drawFourPointStar(
          ctx,
          fx,
          0,
          34,
          11,
          isCyber ? 'rgba(0, 240, 255, 0.72)' : 'rgba(245, 204, 106, 0.55)'
        );
        ctx.beginPath();
        ctx.arc(fx, 0, 48, 0, Math.PI * 2);
        ctx.strokeStyle = isCyber ? 'rgba(255, 42, 133, 0.58)' : 'rgba(245, 204, 106, 0.35)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      for (const deck of isCyber
        ? ([
            { y: -378, label: 'KHÍ VẬN', accent: '#00F0FF', fill: 'rgba(0, 90, 140, 0.44)' },
            { y: 378, label: 'CƠ HỘI', accent: '#FF2A85', fill: 'rgba(140, 18, 80, 0.44)' },
          ] as const)
        : ([
            { y: -378, label: 'KHÍ VẬN', accent: '#60A5FA', fill: 'rgba(20, 62, 130, 0.38)' },
            { y: 378, label: 'CƠ HỘI', accent: '#FDBA74', fill: 'rgba(145, 48, 18, 0.38)' },
          ] as const)) {
        ctx.save();
        roundRectPath(ctx, -96, deck.y - 68, 192, 136, 18);
        ctx.fillStyle = deck.fill;
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = deck.accent;
        ctx.stroke();
        ctx.setLineDash([12, 8]);
        roundRectPath(ctx, -84, deck.y - 56, 168, 112, 12);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = isCyber ? 'rgba(255, 255, 255, 0.75)' : 'rgba(255, 240, 184, 0.72)';
        ctx.stroke();
        ctx.setLineDash([]);
        drawFittedText(
          ctx,
          deck.label,
          0,
          deck.y,
          150,
          26,
          20,
          FONT_DISPLAY,
          '800',
          isCyber ? 'rgba(220, 252, 255, 0.75)' : 'rgba(255, 243, 204, 0.55)',
          '',
          0
        );
        ctx.restore();
      }

      // Outer medallion glow
      const outerGlow = ctx.createRadialGradient(0, 0, 195, 0, 0, 316);
      if (isCyber) {
        outerGlow.addColorStop(0, 'rgba(0, 240, 255, 0.34)');
        outerGlow.addColorStop(0.7, 'rgba(255, 42, 133, 0.18)');
        outerGlow.addColorStop(1, 'rgba(255, 42, 133, 0)');
      } else {
        outerGlow.addColorStop(0, 'rgba(255, 209, 102, 0.25)');
        outerGlow.addColorStop(0.7, 'rgba(255, 190, 72, 0.14)');
        outerGlow.addColorStop(1, 'rgba(255, 190, 72, 0)');
      }
      ctx.fillStyle = outerGlow;
      ctx.beginPath();
      ctx.arc(0, 0, 316, 0, Math.PI * 2);
      ctx.fill();

      // Main medallion circular band (r = 212..276)
      ctx.beginPath();
      ctx.arc(0, 0, 276, 0, Math.PI * 2);
      ctx.fillStyle = isCyber ? '#0A0D24' : '#2E0F20';
      ctx.fill();

      const ringGrad = ctx.createLinearGradient(-260, -260, 260, 260);
      if (isCyber) {
        ringGrad.addColorStop(0, '#00F0FF');
        ringGrad.addColorStop(0.45, '#FF2A85');
        ringGrad.addColorStop(0.8, '#00F0FF');
        ringGrad.addColorStop(1, '#FFE066');
      } else {
        ringGrad.addColorStop(0, '#FFF1B8');
        ringGrad.addColorStop(0.3, '#D99E36');
        ringGrad.addColorStop(0.55, '#FFE899');
        ringGrad.addColorStop(0.85, '#B67B20');
        ringGrad.addColorStop(1, '#F7D272');
      }

      ctx.beginPath();
      ctx.arc(0, 0, 276, 0, Math.PI * 2);
      ctx.lineWidth = 10;
      ctx.strokeStyle = ringGrad;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 210, 0, Math.PI * 2);
      ctx.lineWidth = 8;
      ctx.strokeStyle = ringGrad;
      ctx.stroke();

      ctx.strokeStyle = isCyber ? 'rgba(0, 240, 255, 0.65)' : 'rgba(255, 224, 130, 0.5)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const deg = ((a * 180) / Math.PI) % 360;
        const nearSide = (deg > 60 && deg < 120) || (deg > 240 && deg < 300);
        if (!nearSide) continue;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 226, Math.sin(a) * 226);
        ctx.lineTo(Math.cos(a) * 260, Math.sin(a) * 260);
        ctx.stroke();
      }

      // Embossed curved lettering
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.font = `900 44px ${FONT_DISPLAY}`;
      ctx.strokeStyle = isCyber ? '#06081A' : '#381224';
      ctx.lineWidth = 8;
      ctx.fillStyle = isCyber ? '#00F0FF' : '#FFE499';
      drawArcText(ctx, 'MOCHIPOLY', 243, 0, 0.145, true);

      ctx.font = `800 28px ${FONT_DISPLAY}`;
      ctx.strokeStyle = isCyber ? '#06081A' : '#381224';
      ctx.lineWidth = 6;
      ctx.fillStyle = isCyber ? '#FFE066' : '#F5CC70';
      drawArcText(
        ctx,
        isCyber ? '★ CYBERPUNK 2099 ★' : '★ HASBRO CLASSIC ★',
        243,
        0,
        0.082,
        false
      );

      // Inner recessed dice arena
      const arenaGrad = ctx.createRadialGradient(0, -18, 12, 0, 0, 206);
      if (isCyber) {
        arenaGrad.addColorStop(0, '#1D144D');
        arenaGrad.addColorStop(0.55, '#0F0B2E');
        arenaGrad.addColorStop(1, '#060618');
      } else {
        arenaGrad.addColorStop(0, '#6B2446');
        arenaGrad.addColorStop(0.55, '#42132B');
        arenaGrad.addColorStop(1, '#240816');
      }
      ctx.beginPath();
      ctx.arc(0, 0, 205, 0, Math.PI * 2);
      ctx.fillStyle = arenaGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, 174, 0, Math.PI * 2);
      ctx.setLineDash([8, 12]);
      ctx.lineWidth = 4;
      ctx.strokeStyle = isCyber ? 'rgba(0, 240, 255, 0.7)' : 'rgba(255, 224, 130, 0.52)';
      ctx.stroke();
      ctx.setLineDash([]);

      // 8-point compass star inside the dice landing zone
      ctx.save();
      ctx.globalAlpha = isCyber ? 0.45 : 0.34;
      drawFourPointStar(ctx, 0, 0, 146, 26, isCyber ? '#00F0FF' : '#FFD166');
      ctx.rotate(Math.PI / 4);
      drawFourPointStar(ctx, 0, 0, 108, 20, isCyber ? '#FF2A85' : '#FFE8A3');
      ctx.restore();

      const jewel = ctx.createRadialGradient(-4, -4, 2, 0, 0, 24);
      if (isCyber) {
        jewel.addColorStop(0, '#FFFFFF');
        jewel.addColorStop(0.5, '#00F0FF');
        jewel.addColorStop(1, '#FF2A85');
      } else {
        jewel.addColorStop(0, '#FFF8D6');
        jewel.addColorStop(0.5, '#F5B82E');
        jewel.addColorStop(1, '#9E6210');
      }
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.fillStyle = jewel;
      ctx.fill();

      ctx.restore();
    },
    { maxAnisotropy, hasText: true }
  );
}

export function createCardBackTexture(
  deck: 'chance' | 'community',
  maxAnisotropy = 4,
  mapId: MapId = 'tropical'
): THREE.CanvasTexture {
  const isCyber = mapId === 'cyberpunk';
  return getOrCreateTexture(
    isCyber ? `cardback:${deck}:cyber` : `cardback:${deck}`,
    384,
    256,
    (ctx, w, h) => {
      const isChance = deck === 'chance';
      const bg = ctx.createLinearGradient(0, 0, w, h);
      if (isCyber) {
        if (isChance) {
          bg.addColorStop(0, '#58124B');
          bg.addColorStop(0.5, '#2A0833');
          bg.addColorStop(1, '#11041B');
        } else {
          bg.addColorStop(0, '#0D3A61');
          bg.addColorStop(0.5, '#091E3C');
          bg.addColorStop(1, '#050D1E');
        }
      } else if (isChance) {
        bg.addColorStop(0, '#FF922B');
        bg.addColorStop(0.5, '#F05624');
        bg.addColorStop(1, '#A62314');
      } else {
        bg.addColorStop(0, '#3B82F6');
        bg.addColorStop(0.5, '#1D4ED8');
        bg.addColorStop(1, '#0F296B');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = isCyber ? 'rgba(0, 240, 255, 0.08)' : 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w * 0.65, 0);
      ctx.lineTo(w * 0.25, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();

      roundRectPath(ctx, 10, 10, w - 20, h - 20, 18);
      ctx.lineWidth = 10;
      ctx.strokeStyle = isCyber ? (isChance ? '#FF2A85' : '#00F0FF') : '#FFE082';
      ctx.stroke();

      roundRectPath(ctx, 24, 24, w - 48, h - 48, 12);
      ctx.lineWidth = 3;
      ctx.strokeStyle = isCyber ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 248, 220, 0.8)';
      ctx.stroke();

      for (const [sx, sy] of [
        [44, 44],
        [w - 44, 44],
        [44, h - 44],
        [w - 44, h - 44],
      ] as const) {
        drawFourPointStar(
          ctx,
          sx,
          sy,
          14,
          5,
          isCyber ? (isChance ? '#FFE066' : '#00F0FF') : '#FFF3BF'
        );
      }

      if (isChance) {
        ctx.save();
        ctx.translate(116, h / 2);
        ctx.scale(0.86, 0.86);
        drawQuestionIcon(ctx, 0, 0);
        ctx.restore();
        drawFittedText(
          ctx,
          'CƠ HỘI',
          252,
          h / 2 - 12,
          190,
          48,
          34,
          FONT_DISPLAY,
          '900',
          '#FFF8DC',
          isCyber ? '#2D041E' : '#6E1409',
          8
        );
        drawFittedText(
          ctx,
          'CHANCE',
          252,
          h / 2 + 34,
          170,
          22,
          16,
          FONT_BODY,
          '900',
          isCyber ? '#FF6DB3' : '#FFE082',
          isCyber ? '#2D041E' : '#6E1409',
          4
        );
      } else {
        ctx.save();
        ctx.translate(116, h / 2 + 4);
        ctx.scale(0.86, 0.86);
        drawChestIcon(ctx, 0, 0);
        ctx.restore();
        drawFittedText(
          ctx,
          'KHÍ VẬN',
          252,
          h / 2 - 12,
          190,
          44,
          32,
          FONT_DISPLAY,
          '900',
          '#FFF8DC',
          '#0A1E52',
          8
        );
        drawFittedText(
          ctx,
          'COMMUNITY',
          252,
          h / 2 + 34,
          170,
          20,
          14,
          FONT_BODY,
          '900',
          isCyber ? '#7DF9FF' : '#FFE082',
          '#0A1E52',
          4
        );
      }
    },
    { maxAnisotropy, hasText: true }
  );
}

const PIP_LAYOUTS: Record<DieFaceValue, ReadonlyArray<readonly [number, number]>> = {
  1: [[0.5, 0.5]],
  2: [
    [0.27, 0.27],
    [0.73, 0.73],
  ],
  3: [
    [0.26, 0.26],
    [0.5, 0.5],
    [0.74, 0.74],
  ],
  4: [
    [0.28, 0.28],
    [0.72, 0.28],
    [0.28, 0.72],
    [0.72, 0.72],
  ],
  5: [
    [0.26, 0.26],
    [0.74, 0.26],
    [0.5, 0.5],
    [0.26, 0.74],
    [0.74, 0.74],
  ],
  6: [
    [0.29, 0.24],
    [0.71, 0.24],
    [0.29, 0.5],
    [0.71, 0.5],
    [0.29, 0.76],
    [0.71, 0.76],
  ],
};

export function createDieFaceTexture(
  value: DieFaceValue,
  style: DieFaceStyle = 'ruby',
  maxAnisotropy = 4
): THREE.CanvasTexture {
  return getOrCreateTexture(
    `die:${style}:${value}`,
    256,
    256,
    (ctx, s) => {
      const isRuby = style === 'ruby';
      const isCyber = style === 'cyber';

      if (isCyber) {
        // Metallic dark-obsidian cyber face with neon-cyan & hot-magenta bevel frame
        const bg = ctx.createRadialGradient(s * 0.44, s * 0.4, 14, s * 0.5, s * 0.5, s * 0.78);
        bg.addColorStop(0, '#1D274C');
        bg.addColorStop(0.58, '#10152E');
        bg.addColorStop(1, '#060916');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, s, s);

        roundRectPath(ctx, 14, 14, s - 28, s - 28, 34);
        ctx.lineWidth = 8;
        ctx.strokeStyle = '#00F0FF';
        ctx.stroke();

        roundRectPath(ctx, 25, 25, s - 50, s - 50, 24);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255, 42, 133, 0.65)';
        ctx.stroke();

        const sheen = ctx.createLinearGradient(0, 12, 0, s * 0.48);
        sheen.addColorStop(0, 'rgba(0, 240, 255, 0.22)');
        sheen.addColorStop(1, 'rgba(0, 240, 255, 0)');
        roundRectPath(ctx, 22, 22, s - 44, s * 0.44, 28);
        ctx.fillStyle = sheen;
        ctx.fill();
      } else if (isRuby) {
        // Glossy deep ruby-crimson jewel face with glowing inner warmth
        const bg = ctx.createRadialGradient(s * 0.44, s * 0.4, 14, s * 0.5, s * 0.5, s * 0.76);
        bg.addColorStop(0, '#E11D38');
        bg.addColorStop(0.55, '#9A0C22');
        bg.addColorStop(1, '#4C0310');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, s, s);

        // Glowing golden inlay bezel frame
        roundRectPath(ctx, 16, 16, s - 32, s - 32, 34);
        ctx.lineWidth = 7;
        ctx.strokeStyle = 'rgba(255, 210, 96, 0.85)';
        ctx.stroke();

        roundRectPath(ctx, 25, 25, s - 50, s - 50, 26);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(255, 245, 200, 0.45)';
        ctx.stroke();

        // Top glossy lacquer sheen
        const sheen = ctx.createLinearGradient(0, 12, 0, s * 0.48);
        sheen.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
        sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
        roundRectPath(ctx, 22, 22, s - 44, s * 0.44, 28);
        ctx.fillStyle = sheen;
        ctx.fill();
      } else {
        const bg = ctx.createRadialGradient(s * 0.42, s * 0.36, 14, s * 0.5, s * 0.5, s * 0.78);
        bg.addColorStop(0, '#FFFFFF');
        bg.addColorStop(0.65, '#F9F0DD');
        bg.addColorStop(1, '#E2CFAF');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, s, s);

        roundRectPath(ctx, 16, 16, s - 32, s - 32, 34);
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(198, 148, 66, 0.55)';
        ctx.stroke();
      }

      const pips = PIP_LAYOUTS[value];
      for (const [px, py] of pips) {
        const x = px * s;
        const y = py * s;
        const r = value === 1 ? 34 : 23;

        if (isCyber) {
          const isHotOne = value === 1;
          const halo = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 1.8);
          halo.addColorStop(0, isHotOne ? 'rgba(255, 42, 133, 0.85)' : 'rgba(0, 240, 255, 0.85)');
          halo.addColorStop(1, isHotOne ? 'rgba(255, 42, 133, 0)' : 'rgba(0, 240, 255, 0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(x, y, r * 1.8, 0, Math.PI * 2);
          ctx.fill();

          ctx.beginPath();
          ctx.arc(x, y, r + 3, 0, Math.PI * 2);
          ctx.fillStyle = '#040712';
          ctx.fill();

          const pg = ctx.createRadialGradient(x - r * 0.22, y - r * 0.22, 2, x, y, r);
          pg.addColorStop(0, '#FFFFFF');
          pg.addColorStop(0.55, isHotOne ? '#FF79B8' : '#8CFBFF');
          pg.addColorStop(1, isHotOne ? '#FF2A85' : '#00C4FF');
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = pg;
          ctx.fill();
        } else if (isRuby) {
          // Warm golden halo glow
          const halo = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 1.65);
          halo.addColorStop(0, 'rgba(255, 228, 130, 0.58)');
          halo.addColorStop(1, 'rgba(255, 160, 40, 0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(x, y, r * 1.65, 0, Math.PI * 2);
          ctx.fill();

          // Dark recessed socket rim
          ctx.beginPath();
          ctx.arc(x, y, r + 3, 0, Math.PI * 2);
          ctx.fillStyle = '#38020A';
          ctx.fill();

          // Luminous cream-gold concave pip
          const pg = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, 2, x, y, r);
          pg.addColorStop(0, '#FFFFFF');
          pg.addColorStop(0.55, '#FFF0A8');
          pg.addColorStop(1, '#F5A623');
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = pg;
          ctx.fill();
        } else {
          const isRedOne = value === 1 || value === 4;
          const pg = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, 2, x, y, r);
          if (isRedOne) {
            pg.addColorStop(0, '#FF6B6B');
            pg.addColorStop(1, '#B41A1A');
          } else {
            pg.addColorStop(0, '#5C3D2E');
            pg.addColorStop(1, '#24140D');
          }
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = pg;
          ctx.fill();
        }
      }
    },
    { maxAnisotropy }
  );
}

export function createSoftGlowTexture(colorHex = '#ffffff'): THREE.CanvasTexture {
  const key = `glow:${colorHex.toLowerCase()}`;
  return getOrCreateTexture(
    key,
    128,
    128,
    (ctx, s) => {
      const [r, g, b] = hexToRgb(colorHex);
      const half = s / 2;
      const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`);
      grad.addColorStop(0.32, `rgba(${r}, ${g}, ${b}, 0.62)`);
      grad.addColorStop(0.68, `rgba(${r}, ${g}, ${b}, 0.16)`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
    },
    { srgb: true, generateMipmaps: false, maxAnisotropy: 1 }
  );
}

export function createRingTexture(colorHex = '#ffffff'): THREE.CanvasTexture {
  const key = `ring:${colorHex.toLowerCase()}`;
  return getOrCreateTexture(
    key,
    256,
    256,
    (ctx, s) => {
      const [r, g, b] = hexToRgb(colorHex);
      const half = s / 2;
      const grad = ctx.createRadialGradient(half, half, half * 0.45, half, half, half);
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
      grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, 0.12)`);
      grad.addColorStop(0.76, `rgba(${r}, ${g}, ${b}, 0.95)`);
      grad.addColorStop(0.88, `rgba(${r}, ${g}, ${b}, 1)`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
    },
    { srgb: true, generateMipmaps: false, maxAnisotropy: 1 }
  );
}

export function createStarTexture(): THREE.CanvasTexture {
  return getOrCreateTexture(
    'vfx:star',
    128,
    128,
    (ctx, s) => {
      const c = s / 2;
      const glow = ctx.createRadialGradient(c, c, 2, c, c, c);
      glow.addColorStop(0, 'rgba(255,255,255,1)');
      glow.addColorStop(0.3, 'rgba(255,248,210,0.65)');
      glow.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, s, s);

      drawFourPointStar(ctx, c, c, c * 0.92, c * 0.16, '#FFFFFF');
      drawFourPointStar(ctx, c, c, c * 0.56, c * 0.1, '#FFF9DB');
    },
    { srgb: true, generateMipmaps: false, maxAnisotropy: 1 }
  );
}

/**
 * Crisp illuminated floating 3D pill badge for tile prices / live rents / Festival boost.
 */
export function createPriceBadgeTexture(opts: PriceBadgeOptions): THREE.CanvasTexture {
  const price = opts.price || '';
  const label = opts.label?.trim() || '';
  const isOwned = Boolean(opts.isOwned);
  const festivalMult = opts.festivalMult && opts.festivalMult > 1 ? Math.trunc(opts.festivalMult) : 0;
  const accent = festivalMult > 1 ? '#FFD43B' : opts.accentHex || (isOwned ? '#38BDF8' : '#FFD43B');
  const key = `badge:${price}|${label}|${accent.toLowerCase()}|${isOwned ? 1 : 0}|${festivalMult}`;

  return getOrCreateDynamicTexture(
    key,
    320,
    176,
    (ctx, w, h) => {
      const [ar, ag, ab] = hexToRgb(accent);

      // Soft outer luminous halo glow
      const halo = ctx.createRadialGradient(w / 2, h / 2, 24, w / 2, h / 2, w * 0.48);
      halo.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, 0.56)`);
      halo.addColorStop(0.65, `rgba(${ar}, ${ag}, ${ab}, 0.16)`);
      halo.addColorStop(1, `rgba(${ar}, ${ag}, ${ab}, 0)`);
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, h);

      const hasTopTag = Boolean(label || festivalMult > 1);
      const px = 22;
      const py = hasTopTag ? 36 : 28;
      const pw = w - 44;
      const ph = hasTopTag ? 116 : 118;
      const rad = 40;

      // Main high-contrast glass-enamel pill body
      ctx.save();
      ctx.shadowColor = `rgba(${ar}, ${ag}, ${ab}, 0.55)`;
      ctx.shadowBlur = 18;
      const bg = ctx.createLinearGradient(0, py, 0, py + ph);
      if (festivalMult > 1) {
        bg.addColorStop(0, '#78102C');
        bg.addColorStop(0.55, '#4A071A');
        bg.addColorStop(1, '#2B0410');
      } else if (isOwned) {
        bg.addColorStop(0, '#1D2944');
        bg.addColorStop(1, '#0E172A');
      } else {
        bg.addColorStop(0, '#FFF8D6');
        bg.addColorStop(0.55, '#FFE07D');
        bg.addColorStop(1, '#F2AE24');
      }
      roundRectPath(ctx, px, py, pw, ph, rad);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.restore();

      // Glossy top sheen inside pill
      roundRectPath(ctx, px + 8, py + 7, pw - 16, ph * 0.38, rad * 0.72);
      ctx.fillStyle = isOwned || festivalMult > 1 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.52)';
      ctx.fill();

      // Vibrant glowing border ring
      roundRectPath(ctx, px, py, pw, ph, rad);
      ctx.lineWidth = festivalMult > 1 ? 9 : 8;
      ctx.strokeStyle = isOwned || festivalMult > 1 ? accent : '#2A1A12';
      ctx.stroke();

      roundRectPath(ctx, px + 6, py + 6, pw - 12, ph - 12, Math.max(8, rad - 5));
      ctx.lineWidth = 3;
      ctx.strokeStyle =
        isOwned || festivalMult > 1 ? 'rgba(255,255,255,0.48)' : 'rgba(255,255,255,0.85)';
      ctx.stroke();

      // Optional top micro header pill (e.g. "🏆 ×2" or "THUÊ" or street shortName)
      if (hasTopTag) {
        const topText = festivalMult > 1 ? `🏆 ×${festivalMult}` : label.toUpperCase();
        const tw = Math.min(pw - 36, Math.max(136, topText.length * 22 + 34));
        const th = 42;
        const tx = w / 2 - tw / 2;
        const ty = 12;
        roundRectPath(ctx, tx, ty, tw, th, 21);
        ctx.fillStyle = festivalMult > 1 ? '#FFD43B' : isOwned ? accent : '#2A1A12';
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = festivalMult > 1 ? '#5E1308' : '#FFFFFF';
        ctx.stroke();

        const lightChip = festivalMult > 1 || (isOwned && isLightHex(accent));
        drawFittedText(
          ctx,
          topText,
          w / 2,
          ty + th / 2 + 1,
          tw - 16,
          26,
          18,
          FONT_DISPLAY,
          '900',
          lightChip ? '#241108' : '#FFFFFF',
          lightChip ? 'rgba(255,255,255,0.65)' : 'rgba(12,18,32,0.85)',
          4
        );
      }

      // Main huge gleaming price value
      const textY = hasTopTag ? py + ph * 0.58 : py + ph * 0.52;
      const fill = festivalMult > 1 ? '#FFE47A' : isOwned ? '#FFFFFF' : '#2A1A12';
      const stroke = festivalMult > 1 ? '#3B0512' : isOwned ? '#091124' : 'rgba(255,252,235,0.9)';
      drawFittedText(
        ctx,
        price,
        w / 2,
        textY,
        pw - 32,
        hasTopTag ? 72 : 82,
        48,
        FONT_DISPLAY,
        '900',
        fill,
        stroke,
        10
      );

      // Tiny downward pointer triangle anchored to tile below
      ctx.beginPath();
      ctx.moveTo(w / 2 - 16, py + ph - 2);
      ctx.lineTo(w / 2 + 16, py + ph - 2);
      ctx.lineTo(w / 2, py + ph + 18);
      ctx.closePath();
      ctx.fillStyle = isOwned || festivalMult > 1 ? accent : '#2A1A12';
      ctx.fill();
    },
    { maxAnisotropy: opts.maxAnisotropy ?? 4, hasText: true }
  );
}

/**
 * Razor-sharp 512×256 illuminated 3D hologram billboard plaque projected inside the vertical spotlight beam.
 */
export function createSpotlightPlaqueTexture(opts: SpotlightPlaqueOptions): THREE.CanvasTexture {
  const title = (opts.title || '').trim();
  const valueText = (opts.valueText || '').trim();
  const subText = (opts.subText || '').trim();
  const accent = opts.accentHex || '#FFD43B';
  const key = `spot:${title}|${valueText}|${subText}|${accent.toLowerCase()}`;

  return getOrCreateDynamicTexture(
    key,
    512,
    256,
    (ctx, w, h) => {
      const [ar, ag, ab] = hexToRgb(accent);

      // Radiant backdrop bloom
      const glow = ctx.createRadialGradient(w / 2, h / 2, 24, w / 2, h / 2, w * 0.48);
      glow.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, 0.45)`);
      glow.addColorStop(0.65, `rgba(${ar}, ${ag}, ${ab}, 0.14)`);
      glow.addColorStop(1, `rgba(${ar}, ${ag}, ${ab}, 0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      const x = 24;
      const y = 18;
      const pw = w - 48;
      const ph = h - 54;
      const rad = 36;

      // Dark royal-obsidian holographic glass card
      ctx.save();
      ctx.shadowColor = `rgba(${ar}, ${ag}, ${ab}, 0.65)`;
      ctx.shadowBlur = 22;
      const bg = ctx.createLinearGradient(0, y, 0, y + ph);
      bg.addColorStop(0, 'rgba(26, 36, 62, 0.94)');
      bg.addColorStop(0.55, 'rgba(15, 23, 42, 0.96)');
      bg.addColorStop(1, 'rgba(9, 14, 28, 0.97)');
      roundRectPath(ctx, x, y, pw, ph, rad);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.restore();

      // Subtle top hologram shine strip
      roundRectPath(ctx, x + 10, y + 8, pw - 20, ph * 0.34, rad * 0.72);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.fill();

      // Colored accent header strip
      roundRectPath(ctx, x + 8, y + 8, pw - 16, 56, 26);
      ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, 0.24)`;
      ctx.fill();

      // Luminous outer accent border + thin white inner highlight
      roundRectPath(ctx, x, y, pw, ph, rad);
      ctx.lineWidth = 8;
      ctx.strokeStyle = accent;
      ctx.stroke();

      roundRectPath(ctx, x + 6, y + 6, pw - 12, ph - 12, rad - 5);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.stroke();

      // Title line
      drawFittedText(
        ctx,
        title.toUpperCase(),
        w / 2,
        y + 38,
        pw - 44,
        36,
        24,
        FONT_DISPLAY,
        '900',
        '#FFFFFF',
        '#090E1C',
        7
      );

      // Giant gleaming gold value text
      const valY = subText ? y + 114 : y + 128;
      ctx.save();
      ctx.shadowColor = 'rgba(255, 200, 40, 0.55)';
      ctx.shadowBlur = 14;
      drawFittedText(
        ctx,
        valueText,
        w / 2,
        valY,
        pw - 42,
        subText ? 76 : 86,
        46,
        FONT_DISPLAY,
        '900',
        '#FFE47A',
        '#361A04',
        12
      );
      ctx.restore();

      // Optional subText badge at bottom
      if (subText) {
        const sw = Math.min(pw - 56, Math.max(190, subText.length * 18 + 44));
        const sh = 38;
        const sx = w / 2 - sw / 2;
        const sy = y + ph - 46;
        roundRectPath(ctx, sx, sy, sw, sh, 19);
        ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, 0.92)`;
        ctx.fill();
        const lightSub = isLightHex(accent);
        drawFittedText(
          ctx,
          subText,
          w / 2,
          sy + sh / 2 + 1,
          sw - 20,
          25,
          17,
          FONT_DISPLAY,
          '900',
          lightSub ? '#211008' : '#FFFFFF',
          lightSub ? 'rgba(255,255,255,0.45)' : 'rgba(10,16,30,0.75)',
          4
        );
      }

      // Luminous downward beam pointer chevron
      ctx.beginPath();
      ctx.moveTo(w / 2 - 22, y + ph + 2);
      ctx.lineTo(w / 2 + 22, y + ph + 2);
      ctx.lineTo(w / 2, y + ph + 28);
      ctx.closePath();
      ctx.fillStyle = accent;
      ctx.fill();
    },
    { maxAnisotropy: 4, hasText: true }
  );
}

/**
 * Gleaming floating golden 🏆 ×N hologram badge for the active Tournament / Festival tile.
 */
export function createFestivalBadgeTexture(multiplier: number): THREE.CanvasTexture {
  const m = Math.max(2, Math.min(5, Math.trunc(multiplier || 2)));
  return getOrCreateTexture(
    `festival:badge:${m}`,
    320,
    160,
    (ctx, w, h) => {
      const glow = ctx.createRadialGradient(w / 2, h / 2, 16, w / 2, h / 2, w * 0.48);
      glow.addColorStop(0, 'rgba(255, 212, 59, 0.72)');
      glow.addColorStop(0.65, 'rgba(255, 169, 40, 0.22)');
      glow.addColorStop(1, 'rgba(255, 169, 40, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      roundRectPath(ctx, 26, 24, w - 52, h - 48, 52);
      const bg = ctx.createLinearGradient(0, 24, 0, h - 24);
      bg.addColorStop(0, '#9F1239');
      bg.addColorStop(0.5, '#6B0724');
      bg.addColorStop(1, '#3B0414');
      ctx.fillStyle = bg;
      ctx.fill();

      roundRectPath(ctx, 34, 30, w - 68, (h - 60) * 0.42, 42);
      ctx.fillStyle = 'rgba(255, 240, 180, 0.18)';
      ctx.fill();

      roundRectPath(ctx, 26, 24, w - 52, h - 48, 52);
      ctx.lineWidth = 9;
      ctx.strokeStyle = '#FFE066';
      ctx.stroke();

      drawFittedText(
        ctx,
        `🏆 ×${m}`,
        w / 2,
        h / 2 + 4,
        w - 86,
        74,
        52,
        FONT_DISPLAY,
        '900',
        '#FFE47A',
        '#360410',
        11
      );
    },
    { maxAnisotropy: 4, hasText: true, generateMipmaps: false }
  );
}

/**
 * Smooth vertical volumetric light-beam texture (bright radiant base fading seamlessly to 0 at top)
 * with subtle shimmering light shafts.
 */
export function createBeamGradientTexture(): THREE.CanvasTexture {
  return getOrCreateTexture(
    'vfx:beam-grad',
    128,
    256,
    (ctx, w, h) => {
      // Base vertical falloff (canvas y=0 is cylinder TOP, y=h is cylinder BOTTOM)
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.25, 'rgba(255,255,255,0.16)');
      grad.addColorStop(0.62, 'rgba(255,255,255,0.52)');
      grad.addColorStop(0.88, 'rgba(255,255,255,0.92)');
      grad.addColorStop(1.0, 'rgba(255,255,255,0.45)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Subtle vertical volumetric light-shaft streaks
      ctx.globalCompositeOperation = 'lighter';
      for (const [sx, sw, alpha] of [
        [18, 12, 0.25],
        [48, 18, 0.32],
        [86, 14, 0.28],
        [110, 10, 0.2],
      ] as const) {
        const sg = ctx.createLinearGradient(0, 0, 0, h);
        sg.addColorStop(0, 'rgba(255,255,255,0)');
        sg.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
        sg.addColorStop(0.9, `rgba(255,255,255,${alpha * 1.4})`);
        sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(sx, 0, sw, h);
      }
    },
    { srgb: true, generateMipmaps: false, maxAnisotropy: 1 }
  );
}

/**
 * Crisp diagonal yellow-and-charcoal hazard warning stripe texture for the 3D Prison threshold.
 */
export function createHazardStripeTexture(): THREE.CanvasTexture {
  const tex = getOrCreateTexture(
    'world:hazard-stripes',
    256,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1E293B';
      const step = 32;
      for (let x = -h; x < w + h; x += step * 2) {
        ctx.beginPath();
        ctx.moveTo(x, h);
        ctx.lineTo(x + step, h);
        ctx.lineTo(x + step + h, 0);
        ctx.lineTo(x + h, 0);
        ctx.closePath();
        ctx.fill();
      }
    },
    { srgb: true, maxAnisotropy: 4 }
  );
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
