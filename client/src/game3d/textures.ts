import * as THREE from 'three';
import { GROUP_COLORS } from '@shared/boardData.js';
import type { TileDef } from '@shared/types';

export interface TileTextureOptions {
  /** Place the inward color bar at the bottom of the canvas (sides 11..29) so text stays upright. */
  inwardAtBottom?: boolean;
  maxAnisotropy?: number;
}

export type DieFaceValue = 1 | 2 | 3 | 4 | 5 | 6;
export type DieFaceStyle = 'ruby' | 'ivory';

const FONT_DISPLAY = "'Baloo 2', 'Nunito', 'Segoe UI', system-ui, sans-serif";
const FONT_BODY = "'Nunito', 'Baloo 2', 'Segoe UI', system-ui, sans-serif";

interface CachedEntry {
  texture: THREE.CanvasTexture;
  redraw?: () => void;
}

const textureCache = new Map<string, CachedEntry>();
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

export function disposeTextureCache(): void {
  for (const entry of textureCache.values()) {
    entry.texture.dispose();
  }
  textureCache.clear();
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
  bgTop = '#FFE38A',
  bgBot = '#F2B233',
  border = '#9E6312',
  textColor = '#3A1E08'
): void {
  const w = 152;
  const h = 48;
  const x = cx - w / 2;
  const y = cy - h / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(58, 30, 8, 0.25)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;

  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBot);
  roundRectPath(ctx, x, y, w, h, 24);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, x + 3, y + 3, w - 6, h * 0.44, 18);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fill();

  roundRectPath(ctx, x, y, w, h, 24);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = border;
  ctx.stroke();

  drawFittedText(
    ctx,
    label,
    cx,
    cy + 1,
    w - 18,
    30,
    22,
    FONT_DISPLAY,
    '800',
    textColor,
    'rgba(255,255,255,0.55)',
    3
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
  inwardAtBottom: boolean
): void {
  const barH = 104;
  const groupHex = tile.group ? GROUP_COLORS[tile.group] : undefined;

  // Base ceramic gradient
  let topCol = '#FFFDF7';
  let botCol = '#F2E5CC';
  if (tile.type === 'property' && groupHex) {
    topCol = mixHex('#FFFDF8', groupHex, 0.05);
    botCol = mixHex('#F3E6CE', groupHex, 0.11);
  } else if (tile.type === 'chance') {
    topCol = '#FFF4DF';
    botCol = '#FCD9A4';
  } else if (tile.type === 'community') {
    topCol = '#ECF7FF';
    botCol = '#C6E5FF';
  } else if (tile.type === 'railroad') {
    topCol = '#F7F8FC';
    botCol = '#DDE2F0';
  } else if (tile.type === 'utility') {
    topCol = tile.index === 12 ? '#FFFBE6' : '#EBFBFF';
    botCol = tile.index === 12 ? '#FCEBBE' : '#C6EEFA';
  } else if (tile.type === 'tax') {
    topCol = tile.index === 38 ? '#FBF0FF' : '#FFF1EE';
    botCol = tile.index === 38 ? '#EED2FA' : '#FAD6CE';
  }

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, topCol);
  bg.addColorStop(1, botCol);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal ceramic sheen
  const sheen = ctx.createLinearGradient(0, 0, w, h * 0.65);
  sheen.addColorStop(0, 'rgba(255,255,255,0.42)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  sheen.addColorStop(1, 'rgba(130, 90, 40, 0.06)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Color header band for properties (sits directly underneath the extruded 3D bar)
  if (tile.type === 'property' && groupHex) {
    const by = inwardAtBottom ? h - barH : 0;
    const bandGrad = ctx.createLinearGradient(0, by, 0, by + barH);
    bandGrad.addColorStop(0, mixHex(groupHex, '#FFFFFF', 0.18));
    bandGrad.addColorStop(1, mixHex(groupHex, '#000000', 0.16));
    ctx.fillStyle = bandGrad;
    ctx.fillRect(0, by, w, barH);

    // Glossy white highlight strip inside band
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(8, by + 6, w - 16, 16);

    // Crisp gold-bronze separator line between bar & cream body
    const sepY = inwardAtBottom ? by : by + barH;
    ctx.fillStyle = '#C9963B';
    ctx.fillRect(0, sepY - 3, w, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(0, inwardAtBottom ? sepY - 5 : sepY + 3, w, 2);

    // Subtle decorative diamond watermark in body
    const bodyMidY = inwardAtBottom ? (h - barH) / 2 : barH + (h - barH) / 2;
    ctx.save();
    ctx.translate(w / 2, bodyMidY);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = mixHex('#FFFFFF', groupHex, 0.18);
    ctx.globalAlpha = 0.25;
    ctx.fillRect(-44, -44, 88, 88);
    ctx.restore();

    const nameY = inwardAtBottom ? 104 : 206;
    const priceY = inwardAtBottom ? 196 : 310;

    drawFittedText(
      ctx,
      tile.shortName.toUpperCase(),
      w / 2,
      nameY,
      w - 28,
      36,
      23,
      FONT_DISPLAY,
      '800',
      '#2B1710',
      'rgba(255,255,255,0.95)',
      7
    );

    if (typeof tile.price === 'number') {
      drawPricePill(ctx, `$${tile.price.toLocaleString('en-US')}`, w / 2, priceY);
    }
  } else if (tile.type === 'railroad') {
    const accentY = inwardAtBottom ? h - 34 : 0;
    ctx.fillStyle = '#3B4261';
    ctx.fillRect(0, accentY, w, 34);
    ctx.fillStyle = '#E5B44B';
    ctx.fillRect(0, inwardAtBottom ? accentY : 30, w, 5);

    const shift = inwardAtBottom ? -12 : 14;
    drawFittedText(
      ctx,
      tile.shortName.toUpperCase(),
      w / 2,
      78 + shift,
      w - 28,
      32,
      22,
      FONT_DISPLAY,
      '800',
      '#1F2438',
      'rgba(255,255,255,0.95)',
      6
    );
    drawTrainIcon(ctx, w / 2, 192 + shift);
    drawPricePill(ctx, `$${tile.price ?? 200}`, w / 2, 308 + shift);
  } else if (tile.type === 'utility') {
    const isElectric = tile.index === 12;
    const accentY = inwardAtBottom ? h - 30 : 0;
    ctx.fillStyle = isElectric ? '#F59F00' : '#0EA5E9';
    ctx.fillRect(0, accentY, w, 30);
    ctx.fillStyle = '#FFF3BF';
    ctx.fillRect(0, inwardAtBottom ? accentY : 26, w, 4);

    const shift = inwardAtBottom ? -10 : 12;
    drawFittedText(
      ctx,
      tile.shortName.toUpperCase(),
      w / 2,
      78 + shift,
      w - 28,
      34,
      24,
      FONT_DISPLAY,
      '800',
      isElectric ? '#5C3400' : '#0B4A6F',
      'rgba(255,255,255,0.95)',
      6
    );
    if (isElectric) drawBulbIcon(ctx, w / 2, 192 + shift);
    else drawWaterIcon(ctx, w / 2, 192 + shift);
    drawPricePill(ctx, `$${tile.price ?? 150}`, w / 2, 308 + shift);
  } else if (tile.type === 'chance') {
    drawFittedText(
      ctx,
      'CƠ HỘI',
      w / 2,
      78,
      w - 28,
      36,
      26,
      FONT_DISPLAY,
      '800',
      '#A6260C',
      'rgba(255,255,255,0.95)',
      7
    );
    drawQuestionIcon(ctx, w / 2, 206);
    drawFourPointStar(ctx, 56, 150, 14, 5, '#FFE066');
    drawFourPointStar(ctx, 202, 250, 12, 4, '#FF922B');
    drawFittedText(
      ctx,
      'CHANCE',
      w / 2,
      318,
      w - 36,
      22,
      18,
      FONT_BODY,
      '900',
      '#9C3612',
      'rgba(255,255,255,0.85)',
      4
    );
  } else if (tile.type === 'community') {
    drawFittedText(
      ctx,
      'KHÍ VẬN',
      w / 2,
      78,
      w - 28,
      35,
      26,
      FONT_DISPLAY,
      '800',
      '#0F3F8C',
      'rgba(255,255,255,0.95)',
      7
    );
    drawChestIcon(ctx, w / 2, 204);
    drawFourPointStar(ctx, 52, 152, 13, 4.5, '#FFE066');
    drawFourPointStar(ctx, 204, 148, 11, 4, '#74C0FC');
    drawFittedText(
      ctx,
      'CHEST',
      w / 2,
      318,
      w - 36,
      22,
      18,
      FONT_BODY,
      '900',
      '#1D4ED8',
      'rgba(255,255,255,0.85)',
      4
    );
  } else if (tile.type === 'tax') {
    const isLuxury = tile.index === 38;
    const shift = inwardAtBottom ? -8 : 8;
    drawFittedText(
      ctx,
      tile.shortName.toUpperCase(),
      w / 2,
      80 + shift,
      w - 26,
      32,
      22,
      FONT_DISPLAY,
      '800',
      isLuxury ? '#5B1A7A' : '#8C1D18',
      'rgba(255,255,255,0.95)',
      6
    );
    drawTaxIcon(ctx, w / 2, 196 + shift, isLuxury);
    drawPricePill(
      ctx,
      `-$${tile.taxAmount ?? (isLuxury ? 100 : 200)}`,
      w / 2,
      310 + shift,
      '#FF9E9E',
      '#E03131',
      '#7A1212',
      '#FFFFFF'
    );
  }

  // Outer golden-bronze hairline & inner ivory highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.72)';
  ctx.lineWidth = 6;
  ctx.strokeRect(7, 7, w - 14, h - 14);
  ctx.strokeStyle = '#B88435';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, w - 8, h - 8);
}

function drawCornerTile(ctx: CanvasRenderingContext2D, s: number, tile: TileDef): void {
  const cx = s / 2;
  const cy = s / 2;

  if (tile.type === 'go') {
    const g = ctx.createRadialGradient(cx, cy, 24, cx, cy, s * 0.72);
    g.addColorStop(0, '#FFFDF0');
    g.addColorStop(0.55, '#FFEBA8');
    g.addColorStop(1, '#F2B84B');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);

    // Sunburst rays
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 16; i++) {
      ctx.rotate(Math.PI / 8);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-18, -s);
      ctx.lineTo(18, -s);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fill();
    }
    ctx.restore();

    // Sleek red-gold directional arrow pointing toward tile 1 (-X = canvas left)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(36, s - 64);
    ctx.lineTo(116, s - 108);
    ctx.lineTo(116, s - 82);
    ctx.lineTo(310, s - 82);
    ctx.lineTo(310, s - 46);
    ctx.lineTo(116, s - 46);
    ctx.lineTo(116, s - 20);
    ctx.closePath();
    ctx.fillStyle = '#E03131';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#FFF5D6';
    ctx.stroke();
    ctx.restore();

    // Upright rotated emblem (-45° maps to horizontal on screen from (+1,+y,+1))
    ctx.save();
    ctx.translate(cx, cy - 10);
    ctx.rotate(-Math.PI / 4);
    drawFittedText(ctx, 'XUẤT PHÁT', 0, -96, 300, 34, 24, FONT_BODY, '900', '#7C3E06', '#FFFDF5', 8);
    ctx.font = `900 132px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#FFFDF5';
    ctx.lineWidth = 20;
    ctx.strokeText('GO', 0, 2);
    ctx.strokeStyle = '#7A1610';
    ctx.lineWidth = 9;
    ctx.strokeText('GO', 0, 2);
    const tg = ctx.createLinearGradient(0, -64, 0, 64);
    tg.addColorStop(0, '#FF6B4A');
    tg.addColorStop(1, '#C92A2A');
    ctx.fillStyle = tg;
    ctx.fillText('GO', 0, 2);

    // +$200 emerald ribbon pill
    roundRectPath(ctx, -108, 74, 216, 62, 31);
    const pg = ctx.createLinearGradient(0, 74, 0, 136);
    pg.addColorStop(0, '#2ECC71');
    pg.addColorStop(1, '#148F4B');
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#FFF6D1';
    ctx.stroke();
    drawFittedText(ctx, '+$200', 0, 106, 180, 42, 30, FONT_DISPLAY, '900', '#FFFFFF', '#0B532B', 5);
    ctx.restore();
  } else if (tile.type === 'jail') {
    // Outer warm cream-sandstone "Just Visiting" lane
    const bg = ctx.createLinearGradient(0, s, s, 0);
    bg.addColorStop(0, '#F5E7CE');
    bg.addColorStop(1, '#FFF9ED');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, s, s);

    // Subtle stepping-stone paving lines
    ctx.strokeStyle = 'rgba(160, 120, 70, 0.18)';
    ctx.lineWidth = 4;
    for (let k = 80; k < s; k += 80) {
      ctx.beginPath();
      ctx.moveTo(k, 0);
      ctx.lineTo(k, s);
      ctx.moveTo(0, k);
      ctx.lineTo(s, k);
      ctx.stroke();
    }

    // Inner-back Jail cell quadrant (world +dx, -dz => canvas right-top)
    const jx = 206;
    const jy = 24;
    const jSize = 282;
    const jg = ctx.createLinearGradient(jx, jy, jx + jSize, jy + jSize);
    jg.addColorStop(0, '#FF9E3D');
    jg.addColorStop(1, '#E05A1E');
    roundRectPath(ctx, jx, jy, jSize, jSize, 16);
    ctx.fillStyle = jg;
    ctx.fill();

    // Inner slate cell floor pad
    roundRectPath(ctx, jx + 24, jy + 24, jSize - 48, jSize - 48, 12);
    ctx.fillStyle = '#475569';
    ctx.fill();

    // Bar shadows across cell floor
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 10;
    for (let bx = jx + 56; bx < jx + jSize - 32; bx += 42) {
      ctx.beginPath();
      ctx.moveTo(bx, jy + 28);
      ctx.lineTo(bx, jy + jSize - 28);
      ctx.stroke();
    }

    roundRectPath(ctx, jx, jy, jSize, jSize, 16);
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#7C2D12';
    ctx.stroke();

    // Upright labels
    ctx.save();
    ctx.translate(148, 376);
    ctx.rotate(-Math.PI / 4);
    drawFittedText(ctx, 'THĂM TÙ', 0, 0, 240, 38, 28, FONT_DISPLAY, '800', '#5C3414', '#FFFDF7', 9);
    ctx.restore();
  } else if (tile.type === 'freeparking') {
    const g = ctx.createRadialGradient(cx, cy, 20, cx, cy, s * 0.72);
    g.addColorStop(0, '#E6FCF5');
    g.addColorStop(0.58, '#96F2D7');
    g.addColorStop(1, '#20C997');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);

    // Decorative circular golden plaza ring
    ctx.beginPath();
    ctx.arc(cx, cy, 185, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 251, 235, 0.65)';
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#F5B82E';
    ctx.stroke();

    // Banner on the front-inner half (offset toward +x, +y = screen-bottom)
    ctx.save();
    ctx.translate(cx + 68, cy + 68);
    ctx.rotate(-Math.PI / 4);
    roundRectPath(ctx, -144, -46, 288, 92, 40);
    ctx.fillStyle = 'rgba(255, 253, 245, 0.92)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#E03131';
    ctx.stroke();
    drawFittedText(ctx, 'ĐỖ XE', 0, -14, 240, 46, 32, FONT_DISPLAY, '900', '#C92A2A', '#FFFFFF', 6);
    drawFittedText(ctx, 'FREE PARKING', 0, 24, 240, 22, 16, FONT_BODY, '900', '#0B7285', '#FFFFFF', 3);
    ctx.restore();
  } else {
    // Go To Jail (tile 30)
    const g = ctx.createRadialGradient(cx, cy, 20, cx, cy, s * 0.74);
    g.addColorStop(0, '#DBEAFE');
    g.addColorStop(0.5, '#3B82F6');
    g.addColorStop(1, '#1E3A8A');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);

    // Glowing portal rings
    for (const [r, alpha, lw] of [
      [182, 0.5, 10],
      [138, 0.75, 8],
      [90, 0.85, 6],
    ] as const) {
      ctx.beginPath();
      ctx.arc(cx - 28, cy + 28, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 224, 102, ${alpha})`;
      ctx.lineWidth = lw;
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(cx - 34, cy + 34);
    ctx.rotate(-Math.PI / 4);
    drawFittedText(ctx, 'VÀO TÙ!', 0, -14, 270, 56, 38, FONT_DISPLAY, '900', '#FFE066', '#102A5C', 11);
    drawFittedText(ctx, 'GO TO JAIL', 0, 38, 240, 26, 18, FONT_BODY, '900', '#FFFFFF', '#102A5C', 6);
    ctx.restore();
  }

  // Ornate beveled square gold frame
  ctx.strokeStyle = 'rgba(255, 250, 224, 0.85)';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, s - 36, s - 36);
  ctx.strokeStyle = '#C9922E';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, s - 14, s - 14);
}

export function createTileTexture(
  tile: TileDef,
  opts: TileTextureOptions = {}
): THREE.CanvasTexture {
  const isCorner =
    tile.type === 'go' ||
    tile.type === 'jail' ||
    tile.type === 'freeparking' ||
    tile.type === 'gotojail';
  const inwardAtBottom = Boolean(opts.inwardAtBottom);
  const key = `tile:${tile.index}:${inwardAtBottom ? 'b' : 't'}`;

  if (isCorner) {
    return getOrCreateTexture(
      key,
      512,
      512,
      (ctx, w) => drawCornerTile(ctx, w, tile),
      { maxAnisotropy: opts.maxAnisotropy, hasText: true }
    );
  }
  return getOrCreateTexture(
    key,
    256,
    384,
    (ctx, w, h) => drawSideTile(ctx, w, h, tile, inwardAtBottom),
    { maxAnisotropy: opts.maxAnisotropy, hasText: true }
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

export function createCenterPlazaTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  return getOrCreateTexture(
    'center:plaza',
    1024,
    1024,
    (ctx, s) => {
      const cx = s / 2;
      const cy = s / 2;

      // Rich polished plum-mahogany mosaic base (inspired by ZingPlay center!)
      const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, s * 0.72);
      bg.addColorStop(0, '#7B3153');
      bg.addColorStop(0.42, '#58203B');
      bg.addColorStop(0.78, '#3B1328');
      bg.addColorStop(1, '#260B1A');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, s, s);

      // Subtle radiant parquet/marble sunburst wedges
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < 32; i++) {
        ctx.rotate((Math.PI * 2) / 32);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-26, -s);
        ctx.lineTo(26, -s);
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 210, 150, 0.045)' : 'rgba(15, 4, 12, 0.07)';
        ctx.fill();
      }
      ctx.restore();

      // Subtle inlaid diamond tile grid lines
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = 'rgba(245, 200, 120, 0.075)';
      ctx.lineWidth = 2;
      for (let p = -s; p <= s; p += 96) {
        ctx.beginPath();
        ctx.moveTo(p, -s);
        ctx.lineTo(p, s);
        ctx.moveTo(-s, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }
      ctx.restore();

      // Ornate double brushed-gold square perimeter border
      const goldGrad = ctx.createLinearGradient(0, 0, s, s);
      goldGrad.addColorStop(0, '#FFE499');
      goldGrad.addColorStop(0.35, '#D49B38');
      goldGrad.addColorStop(0.65, '#FFF0B8');
      goldGrad.addColorStop(1, '#9E6A1C');

      ctx.strokeStyle = goldGrad;
      ctx.lineWidth = 18;
      ctx.strokeRect(20, 20, s - 40, s - 40);
      ctx.strokeStyle = 'rgba(255, 240, 184, 0.45)';
      ctx.lineWidth = 4;
      ctx.strokeRect(42, 42, s - 84, s - 84);

      // Decorative corner gold rosettes
      for (const [rx, ry] of [
        [72, 72],
        [s - 72, 72],
        [72, s - 72],
        [s - 72, s - 72],
      ] as const) {
        drawFourPointStar(ctx, rx, ry, 28, 10, '#E8B852');
        drawFourPointStar(ctx, rx, ry, 14, 5, '#FFF2C2');
      }

      // Rotate -45° so all emblems, trays, and arc text align upright to (+1,+y,+1) camera
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-Math.PI / 4);

      // Left & right ornamental golden filigree side flourishes (empty left/right diamond corners)
      for (const dir of [-1, 1] as const) {
        const fx = dir * 415;
        drawFourPointStar(ctx, fx, 0, 34, 11, 'rgba(245, 204, 106, 0.55)');
        ctx.beginPath();
        ctx.arc(fx, 0, 48, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(245, 204, 106, 0.35)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      // Recessed card deck tray frames matching DECK_ANCHORS (±2.42 on 9.28 courtyard => dist ~377px)
      for (const deck of [
        { y: -378, label: 'KHÍ VẬN', accent: '#60A5FA', fill: 'rgba(20, 62, 130, 0.38)' },
        { y: 378, label: 'CƠ HỘI', accent: '#FDBA74', fill: 'rgba(145, 48, 18, 0.38)' },
      ] as const) {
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
        ctx.strokeStyle = 'rgba(255, 240, 184, 0.72)';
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
          'rgba(255, 243, 204, 0.55)',
          '',
          0
        );
        ctx.restore();
      }

      // Outer golden medallion glow
      const outerGlow = ctx.createRadialGradient(0, 0, 195, 0, 0, 316);
      outerGlow.addColorStop(0, 'rgba(255, 209, 102, 0.25)');
      outerGlow.addColorStop(0.7, 'rgba(255, 190, 72, 0.14)');
      outerGlow.addColorStop(1, 'rgba(255, 190, 72, 0)');
      ctx.fillStyle = outerGlow;
      ctx.beginPath();
      ctx.arc(0, 0, 316, 0, Math.PI * 2);
      ctx.fill();

      // Main embossed gold circular band (r = 212..276)
      ctx.beginPath();
      ctx.arc(0, 0, 276, 0, Math.PI * 2);
      ctx.fillStyle = '#2E0F20';
      ctx.fill();

      const ringGrad = ctx.createLinearGradient(-260, -260, 260, 260);
      ringGrad.addColorStop(0, '#FFF1B8');
      ringGrad.addColorStop(0.3, '#D99E36');
      ringGrad.addColorStop(0.55, '#FFE899');
      ringGrad.addColorStop(0.85, '#B67B20');
      ringGrad.addColorStop(1, '#F7D272');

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

      // Subtle tick marks on left & right of medallion band
      ctx.strokeStyle = 'rgba(255, 224, 130, 0.5)';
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

      // Embossed curved lettering: MOCHIPOLY on bottom arc, CLASSIC on top arc
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.font = `900 44px ${FONT_DISPLAY}`;
      ctx.strokeStyle = '#381224';
      ctx.lineWidth = 8;
      ctx.fillStyle = '#FFE499';
      drawArcText(ctx, 'MOCHIPOLY', 243, 0, 0.145, true);

      ctx.font = `800 28px ${FONT_DISPLAY}`;
      ctx.strokeStyle = '#381224';
      ctx.lineWidth = 6;
      ctx.fillStyle = '#F5CC70';
      drawArcText(ctx, '★ HASBRO CLASSIC ★', 243, 0, 0.082, false);

      // Inner recessed velvet dice arena
      const arenaGrad = ctx.createRadialGradient(0, -18, 12, 0, 0, 206);
      arenaGrad.addColorStop(0, '#6B2446');
      arenaGrad.addColorStop(0.55, '#42132B');
      arenaGrad.addColorStop(1, '#240816');
      ctx.beginPath();
      ctx.arc(0, 0, 205, 0, Math.PI * 2);
      ctx.fillStyle = arenaGrad;
      ctx.fill();

      // Delicate glowing concentric inner dotted ring
      ctx.beginPath();
      ctx.arc(0, 0, 174, 0, Math.PI * 2);
      ctx.setLineDash([8, 12]);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255, 224, 130, 0.52)';
      ctx.stroke();
      ctx.setLineDash([]);

      // 8-point golden compass star inside the dice landing zone
      ctx.save();
      ctx.globalAlpha = 0.34;
      drawFourPointStar(ctx, 0, 0, 146, 26, '#FFD166');
      ctx.rotate(Math.PI / 4);
      drawFourPointStar(ctx, 0, 0, 108, 20, '#FFE8A3');
      ctx.restore();

      // Center jewel dot
      const jewel = ctx.createRadialGradient(-4, -4, 2, 0, 0, 24);
      jewel.addColorStop(0, '#FFF8D6');
      jewel.addColorStop(0.5, '#F5B82E');
      jewel.addColorStop(1, '#9E6210');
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
  maxAnisotropy = 4
): THREE.CanvasTexture {
  return getOrCreateTexture(
    `cardback:${deck}`,
    384,
    256,
    (ctx, w, h) => {
      const isChance = deck === 'chance';
      const bg = ctx.createLinearGradient(0, 0, w, h);
      if (isChance) {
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

      // Subtle diagonal sparkle rays
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w * 0.65, 0);
      ctx.lineTo(w * 0.25, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();

      // Ornate gold double frame
      roundRectPath(ctx, 10, 10, w - 20, h - 20, 18);
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#FFE082';
      ctx.stroke();

      roundRectPath(ctx, 24, 24, w - 48, h - 48, 12);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 248, 220, 0.8)';
      ctx.stroke();

      for (const [sx, sy] of [
        [44, 44],
        [w - 44, 44],
        [44, h - 44],
        [w - 44, h - 44],
      ] as const) {
        drawFourPointStar(ctx, sx, sy, 14, 5, '#FFF3BF');
      }

      if (isChance) {
        ctx.save();
        ctx.translate(116, h / 2);
        ctx.scale(0.86, 0.86);
        drawQuestionIcon(ctx, 0, 0);
        ctx.restore();
        drawFittedText(ctx, 'CƠ HỘI', 252, h / 2 - 12, 190, 48, 34, FONT_DISPLAY, '900', '#FFF8DC', '#6E1409', 8);
        drawFittedText(ctx, 'CHANCE', 252, h / 2 + 34, 170, 22, 16, FONT_BODY, '900', '#FFE082', '#6E1409', 4);
      } else {
        ctx.save();
        ctx.translate(116, h / 2 + 4);
        ctx.scale(0.86, 0.86);
        drawChestIcon(ctx, 0, 0);
        ctx.restore();
        drawFittedText(ctx, 'KHÍ VẬN', 252, h / 2 - 12, 190, 44, 32, FONT_DISPLAY, '900', '#FFF8DC', '#0A1E52', 8);
        drawFittedText(ctx, 'COMMUNITY', 252, h / 2 + 34, 170, 20, 14, FONT_BODY, '900', '#FFE082', '#0A1E52', 4);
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

      if (isRuby) {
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

        if (isRuby) {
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

export function createMortgagedTexture(maxAnisotropy = 2): THREE.CanvasTexture {
  return getOrCreateTexture(
    'overlay:mortgaged',
    256,
    384,
    (ctx, w, h) => {
      ctx.fillStyle = 'rgba(28, 33, 48, 0.52)';
      ctx.fillRect(0, 0, w, h);

      // Diagonal crimson-slate stripes
      ctx.save();
      ctx.strokeStyle = 'rgba(224, 49, 49, 0.34)';
      ctx.lineWidth = 18;
      for (let p = -h; p < w + h; p += 52) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p + h, h);
        ctx.stroke();
      }
      ctx.restore();

      // Rotated stamp badge
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-0.34);
      roundRectPath(ctx, -108, -32, 216, 64, 14);
      ctx.fillStyle = 'rgba(180, 28, 28, 0.92)';
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#FFE8CC';
      ctx.stroke();
      drawFittedText(ctx, 'THẾ CHẤP', 0, 2, 192, 32, 24, FONT_DISPLAY, '900', '#FFF9DB', '#4A0B0B', 4);
      ctx.restore();
    },
    { maxAnisotropy, hasText: true }
  );
}
