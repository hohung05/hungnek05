import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GROUP_COLORS, TILES } from '@shared/boardData.js';
import type { MapId } from '@shared/types';
import {
  BOARD_HALF,
  BOARD_SPAN,
  COLOR_BAR_DEPTH,
  COLOR_BAR_HEIGHT,
  CORNER_SIZE,
  COURTYARD_SPAN,
  CYBER_HORIZON_COLOR,
  DECK_ANCHORS,
  OCEAN_HORIZON_COLOR,
  OCEAN_LEVEL,
  RIM_OVERHANG,
  TILE_D,
  TILE_HEIGHT,
  TILE_LAYOUTS,
  TILE_W,
  normalizeTileIndex,
} from './constants';
import type { TileLayout } from './constants';
import {
  createBeamGradientTexture,
  createCardBackTexture,
  createCenterPlazaTexture,
  createHazardStripeTexture,
  createPropertyBarTexture,
  createRingTexture,
  createSoftGlowTexture,
  createStarTexture,
  createTileTexture,
} from './textures';
import { disposeObject3D } from './buildings';

export {
  CYBER_HORIZON_COLOR,
  CYBER_HORIZON_HEX,
  OCEAN_HORIZON_COLOR,
  OCEAN_HORIZON_HEX,
} from './constants';

export type TileHighlightMode = 'none' | 'active' | 'selected' | 'target';
export type PriceDisplayMode = 'smart' | 'all';

export interface TileMeshHandle {
  index: number;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
}

export interface WorldEnvironment {
  group: THREE.Group;
  tiles: TileMeshHandle[];
  decks: {
    chance: THREE.Group;
    community: THREE.Group;
  };
  update(dt: number, t: number): void;
  setTileOwner(
    index: number,
    ringHex: string | null,
    rentOrMortgaged?: string | boolean,
    festivalMult?: number
  ): void;
  setTileHighlight(index: number, mode: TileHighlightMode): void;
  setTileSelectHighlight(indices: number[], colorHex?: string): void;
  setPriceDisplayMode(mode: PriceDisplayMode): void;
  getPriceDisplayMode(): PriceDisplayMode;
  setJailOccupied(occupied: boolean): void;
  triggerTileDip(index: number, strength?: number): void;
  pulseDeck(deck: 'chance' | 'community'): void;
  dispose(): void;
}

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  const rad = Math.min(r, hw, hh);
  s.moveTo(-hw + rad, -hh);
  s.lineTo(hw - rad, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rad);
  s.lineTo(hw, hh - rad);
  s.quadraticCurveTo(hw, hh, hw - rad, hh);
  s.lineTo(-hw + rad, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rad);
  s.lineTo(-hw, -hh + rad);
  s.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);
  return s;
}

// --- Custom Animated Tropical Ocean Shader (GLSL ES compatible, SwiftShader-safe) ---

const OCEAN_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying float vViewDist;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 mv = viewMatrix * wp;
    vViewDist = length(mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uDeepColor;
  uniform vec3 uMidColor;
  uniform vec3 uShallowColor;
  uniform vec3 uCausticColor;
  uniform vec3 uHorizonColor;

  varying vec3 vWorldPos;
  varying float vViewDist;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  float wavePattern(vec2 p, float t) {
    float w1 = sin(p.x * 0.42 + p.y * 0.28 + t * 1.15);
    float w2 = sin(p.x * -0.31 + p.y * 0.51 - t * 0.92);
    float w3 = sin((p.x + p.y) * 0.62 + t * 0.78);
    float w4 = cos((p.x * 0.25 - p.y * 0.68) + t * 1.35);
    return (w1 + w2 + w3 * 0.65 + w4 * 0.55) * 0.3125;
  }

  float causticLayer(vec2 p, float t) {
    vec2 a = p * 0.52 + vec2(t * 0.32, -t * 0.24);
    vec2 b = p * 0.44 + vec2(-t * 0.26, t * 0.35);
    float c1 = abs(sin(a.x + sin(a.y * 1.3 + t * 0.5)) + cos(a.y + cos(a.x * 1.2 - t * 0.4)));
    float c2 = abs(sin(b.x * 1.1 - cos(b.y * 1.15 + t * 0.6)) + cos(b.y * 1.05 + sin(b.x * 1.25)));
    float ridge1 = 1.0 - smoothstep(0.0, 0.34, c1);
    float ridge2 = 1.0 - smoothstep(0.0, 0.34, c2);
    return clamp(ridge1 * 0.58 + ridge2 * 0.52, 0.0, 1.0);
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float t = uTime;

    // Distance to floating island + 4 scenic side rock islets
    float dMain = sdRoundedBox(p, vec2(7.05, 7.05), 1.35);
    float dUL = length(p - vec2(-8.05, 0.25)) - 2.35;
    float dUR = length(p - vec2(-0.35, -8.05)) - 2.3;
    float dLL = length(p - vec2(0.35, 8.05)) - 1.95;
    float dLR = length(p - vec2(8.05, -0.25)) - 2.05;
    float dCoast = min(dMain, min(min(dUL, dUR), min(dLL, dLR)));

    float w = wavePattern(p, t);
    float caustics = causticLayer(p + vec2(w * 0.55, -w * 0.45), t);

    // Rich radial turquoise-emerald gradient from sunlit shallows out to tropical lagoon
    float radial = smoothstep(10.0, 52.0, length(p));
    vec3 col = mix(uMidColor, uDeepColor, radial);

    // Subtle lush turquoise shallow-water lagoon glow around the island & islets
    float shallow = 1.0 - smoothstep(0.0, 4.8, dCoast + w * 0.28);
    col = mix(col, uShallowColor, shallow * 0.72);

    // Dancing bright aqua-gold caustics & gentle wave shading
    col += uCausticColor * caustics * (0.16 + shallow * 0.14) * (1.0 - radial * 0.55);
    col += vec3(0.04, 0.14, 0.16) * smoothstep(0.22, 0.78, w);

    // Crisp animated white tropical shoreline foam rings
    float foamEdge = 1.0 - smoothstep(-0.08, 0.55, dCoast + w * 0.18);
    float ripplePhase = sin(dCoast * 3.8 - t * 2.1 + w * 2.0);
    float foamRipple = smoothstep(0.76, 0.96, ripplePhase) * (1.0 - smoothstep(0.3, 2.4, dCoast));
    float foam = clamp(foamEdge * 0.85 + foamRipple * 0.48, 0.0, 1.0);
    col = mix(col, vec3(0.92, 0.99, 1.0), foam * 0.82);

    // Soft ambient-occlusion shadow directly tucked beneath the island cliffs
    float ao = 1.0 - smoothstep(-0.2, 1.45, dCoast);
    col = mix(col, vec3(0.03, 0.26, 0.34), ao * 0.36);

    // Twinkling sunlit water glints
    float glintWave = sin(p.x * 1.9 + p.y * 1.3 + t * 2.4) * cos(p.x * -1.4 + p.y * 2.1 - t * 1.9);
    float glint = smoothstep(0.94, 0.998, glintWave) * (1.0 - radial * 0.75);
    col += vec3(0.88, 1.0, 0.98) * glint * 0.55;

    // Seamless blend into the horizon aqua color far away (keeps portrait d~52 vivid!)
    float horizonFade = smoothstep(82.0, 188.0, vViewDist);
    float outerFade = smoothstep(68.0, 175.0, length(p));
    col = mix(col, uHorizonColor, clamp(max(horizonFade, outerFade), 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

// --- Custom Animated Synthwave Cyberpunk Neon Grid Void Shader (SwiftShader-safe) ---

const CYBER_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uHorizonColor;

  varying vec3 vWorldPos;
  varying float vViewDist;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  float gridLine(vec2 p, float spacing, float thickness) {
    vec2 cell = abs(fract(p / spacing - 0.5) - 0.5) * spacing;
    float d = min(cell.x, cell.y);
    return 1.0 - smoothstep(0.0, thickness, d);
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float t = uTime;

    // Distance to floating cyber deck + 4 cyber islets
    float dMain = sdRoundedBox(p, vec2(7.05, 7.05), 1.35);
    float dUL = length(p - vec2(-8.05, 0.25)) - 2.35;
    float dUR = length(p - vec2(-0.35, -8.05)) - 2.3;
    float dLL = length(p - vec2(0.35, 8.05)) - 1.95;
    float dLR = length(p - vec2(8.05, -0.25)) - 2.05;
    float dCoast = min(dMain, min(min(dUL, dUR), min(dLL, dLR)));

    float r = length(p);
    float radial = smoothstep(10.0, 58.0, r);

    // Deep midnight cyber-violet & synthwave indigo void gradient
    vec3 coreBg = vec3(0.055, 0.045, 0.165);
    vec3 deepBg = vec3(0.032, 0.024, 0.105);
    vec3 col = mix(coreBg, deepBg, radial);

    // Crisp neon cyan primary synthwave grid (rotated 45 deg to echo the diamond!)
    float c45 = 0.70710678;
    vec2 pRot = vec2(p.x * c45 - p.y * c45, p.x * c45 + p.y * c45);
    float majorG = gridLine(pRot, 3.6, 0.11);
    float minorG = gridLine(pRot, 1.8, 0.055);
    float gridFade = 1.0 - smoothstep(18.0, 96.0, r);

    // Traveling radial synthwave energy scan pulse
    float scanWave = 0.5 + 0.5 * sin(r * 0.58 - t * 2.2);
    float scanBand = smoothstep(0.84, 0.995, scanWave);

    vec3 neonCyan = vec3(0.0, 0.94, 1.0);
    vec3 neonPink = vec3(1.0, 0.165, 0.52);

    col += neonCyan * majorG * (0.38 + scanBand * 0.35) * gridFade;
    col += neonPink * minorG * 0.18 * gridFade;
    col += mix(neonCyan, neonPink, 0.45) * scanBand * 0.12 * gridFade;

    // Electric neon plasma halo ring hugging the floating board & 4 cyber islets
    float underGlow = 1.0 - smoothstep(-0.2, 4.4, dCoast);
    float rimPulse = 0.78 + 0.22 * sin(t * 2.6 + dCoast * 1.4);
    col += mix(neonCyan, neonPink, 0.35 + 0.25 * sin(t + p.x * 0.15)) * underGlow * 0.46 * rimPulse;

    // Razor bright neon plasma shock-ring right beneath edges
    float edgeRing = 1.0 - smoothstep(-0.08, 0.55, abs(dCoast - 0.15));
    col += neonCyan * edgeRing * 0.55;

    // Subtle twinkling cyber data star-glints across the void
    float glint = smoothstep(0.955, 0.998, sin(p.x * 2.1 + t * 1.9) * cos(p.y * 2.3 - t * 1.7));
    col += vec3(0.65, 0.95, 1.0) * glint * 0.5 * gridFade;

    // Smooth atmospheric blend into the deep cyber-violet horizon
    float horizonFade = smoothstep(82.0, 188.0, vViewDist);
    float outerFade = smoothstep(68.0, 175.0, r);
    col = mix(col, uHorizonColor, clamp(max(horizonFade, outerFade), 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

// --- Shared Stylized Material Factory for the World ---

interface WorldMaterials {
  gold: THREE.MeshStandardMaterial;
  goldBright: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  ivory: THREE.MeshStandardMaterial;
  grassTop: THREE.MeshStandardMaterial;
  grassSide: THREE.MeshStandardMaterial;
  rock: THREE.MeshStandardMaterial;
  rockDark: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  woodLight: THREE.MeshStandardMaterial;
  trunk: THREE.MeshStandardMaterial;
  leafA: THREE.MeshStandardMaterial;
  leafB: THREE.MeshStandardMaterial;
  bushA: THREE.MeshStandardMaterial;
  bushB: THREE.MeshStandardMaterial;
  cashGreen: THREE.MeshStandardMaterial;
  cashBand: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshStandardMaterial;
  slate: THREE.MeshStandardMaterial;
  crimson: THREE.MeshStandardMaterial;
  sapphire: THREE.MeshStandardMaterial;
  teal: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  lampGlow: THREE.MeshStandardMaterial;
  cloud: THREE.MeshStandardMaterial;
  blossomGold: THREE.MeshStandardMaterial;
  blossomPink: THREE.MeshStandardMaterial;
  parchment: THREE.MeshStandardMaterial;
  hitMat: THREE.MeshBasicMaterial;
  cyberMetal: THREE.MeshStandardMaterial;
  cyberDark: THREE.MeshStandardMaterial;
  cyberTile: THREE.MeshStandardMaterial;
  cyberCyan: THREE.MeshStandardMaterial;
  cyberPink: THREE.MeshStandardMaterial;
  cyberGold: THREE.MeshStandardMaterial;
}

function createWorldMaterials(): WorldMaterials {
  return {
    gold: new THREE.MeshStandardMaterial({
      color: 0xe6b447,
      roughness: 0.28,
      metalness: 0.78,
      emissive: 0x5c3900,
      emissiveIntensity: 0.14,
    }),
    goldBright: new THREE.MeshStandardMaterial({
      color: 0xffe07d,
      roughness: 0.2,
      metalness: 0.82,
      emissive: 0x996500,
      emissiveIntensity: 0.28,
    }),
    bronze: new THREE.MeshStandardMaterial({
      color: 0x6b451c,
      roughness: 0.42,
      metalness: 0.48,
    }),
    ivory: new THREE.MeshStandardMaterial({
      color: 0xfcfbf7,
      roughness: 0.44,
      metalness: 0.03,
    }),
    grassTop: new THREE.MeshStandardMaterial({
      color: 0x4bc44d,
      roughness: 0.68,
      metalness: 0.02,
    }),
    grassSide: new THREE.MeshStandardMaterial({
      color: 0x329c3a,
      roughness: 0.76,
      metalness: 0.02,
    }),
    rock: new THREE.MeshStandardMaterial({
      color: 0x76857d,
      roughness: 0.86,
      metalness: 0.04,
      flatShading: true,
    }),
    rockDark: new THREE.MeshStandardMaterial({
      color: 0x52615c,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    }),
    wood: new THREE.MeshStandardMaterial({
      color: 0x8a5429,
      roughness: 0.72,
      metalness: 0.03,
    }),
    woodLight: new THREE.MeshStandardMaterial({
      color: 0xc28748,
      roughness: 0.65,
      metalness: 0.02,
    }),
    trunk: new THREE.MeshStandardMaterial({
      color: 0x9c6638,
      roughness: 0.78,
      metalness: 0.02,
    }),
    leafA: new THREE.MeshStandardMaterial({
      color: 0x2fb344,
      roughness: 0.48,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
    leafB: new THREE.MeshStandardMaterial({
      color: 0x51cf66,
      roughness: 0.46,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
    bushA: new THREE.MeshStandardMaterial({
      color: 0x2b9e3f,
      roughness: 0.58,
      metalness: 0.02,
    }),
    bushB: new THREE.MeshStandardMaterial({
      color: 0x47c454,
      roughness: 0.54,
      metalness: 0.02,
    }),
    cashGreen: new THREE.MeshStandardMaterial({
      color: 0x27b562,
      roughness: 0.42,
      metalness: 0.06,
      emissive: 0x0c4a24,
      emissiveIntensity: 0.14,
    }),
    cashBand: new THREE.MeshStandardMaterial({
      color: 0xffe066,
      roughness: 0.3,
      metalness: 0.55,
    }),
    iron: new THREE.MeshStandardMaterial({
      color: 0x364152,
      roughness: 0.34,
      metalness: 0.78,
    }),
    terracotta: new THREE.MeshStandardMaterial({
      color: 0xe66a2c,
      roughness: 0.55,
      metalness: 0.04,
    }),
    slate: new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.62,
      metalness: 0.16,
    }),
    crimson: new THREE.MeshStandardMaterial({
      color: 0xe03131,
      roughness: 0.24,
      metalness: 0.16,
    }),
    sapphire: new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.26,
      metalness: 0.24,
      emissive: 0x0c2461,
      emissiveIntensity: 0.25,
    }),
    teal: new THREE.MeshStandardMaterial({
      color: 0x12b886,
      roughness: 0.3,
      metalness: 0.1,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0xa5f3fc,
      roughness: 0.12,
      metalness: 0.35,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.28,
    }),
    lampGlow: new THREE.MeshStandardMaterial({
      color: 0xfff3bf,
      roughness: 0.15,
      emissive: 0xffc024,
      emissiveIntensity: 1.15,
    }),
    cloud: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.0,
      emissive: 0xe6f8ff,
      emissiveIntensity: 0.68,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
    blossomGold: new THREE.MeshStandardMaterial({
      color: 0xffd43b,
      roughness: 0.38,
      emissive: 0xf59f00,
      emissiveIntensity: 0.35,
    }),
    blossomPink: new THREE.MeshStandardMaterial({
      color: 0xff7aa2,
      roughness: 0.42,
      emissive: 0xe64980,
      emissiveIntensity: 0.22,
    }),
    parchment: new THREE.MeshStandardMaterial({
      color: 0xfff6e0,
      roughness: 0.55,
      metalness: 0.02,
    }),
    hitMat: new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
    }),
    cyberMetal: new THREE.MeshStandardMaterial({
      color: 0x1a2340,
      roughness: 0.28,
      metalness: 0.72,
      emissive: 0x070d20,
      emissiveIntensity: 0.35,
    }),
    cyberDark: new THREE.MeshStandardMaterial({
      color: 0x0b1022,
      roughness: 0.38,
      metalness: 0.65,
    }),
    cyberTile: new THREE.MeshStandardMaterial({
      color: 0x131a34,
      roughness: 0.32,
      metalness: 0.45,
      emissive: 0x050918,
      emissiveIntensity: 0.2,
    }),
    cyberCyan: new THREE.MeshStandardMaterial({
      color: 0x38f6ff,
      roughness: 0.14,
      metalness: 0.35,
      emissive: 0x00e5ff,
      emissiveIntensity: 1.45,
    }),
    cyberPink: new THREE.MeshStandardMaterial({
      color: 0xff5fa8,
      roughness: 0.16,
      metalness: 0.32,
      emissive: 0xff1e7a,
      emissiveIntensity: 1.4,
    }),
    cyberGold: new THREE.MeshStandardMaterial({
      color: 0xffe066,
      roughness: 0.18,
      metalness: 0.65,
      emissive: 0xffb703,
      emissiveIntensity: 0.85,
    }),
  };
}

// --- Cyberpunk World Props (Skyscrapers, Neon Holo-Palms, Crypto Vault, Floating Tech Pads) ---

function createCyberIsletBase(
  mats: WorldMaterials,
  radius: number,
  topY: number
): THREE.Group {
  const g = new THREE.Group();
  const h = topY - (OCEAN_LEVEL - 0.35);

  const hull = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.96, radius * 0.72, h, 8),
    mats.cyberDark
  );
  hull.position.y = OCEAN_LEVEL - 0.35 + h / 2;
  hull.castShadow = true;
  hull.receiveShadow = true;
  g.add(hull);

  const deck = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.94, radius * 0.98, 0.22, 8),
    mats.cyberMetal
  );
  deck.position.y = topY - 0.11;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // Glowing electric-cyan perimeter hover rim + hot-magenta thruster ring underneath
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.96, 0.048, 8, 24), mats.cyberCyan);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = topY - 0.02;
  g.add(rim);

  const thruster = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.74, 0.042, 8, 20),
    mats.cyberPink
  );
  thruster.rotation.x = Math.PI / 2;
  thruster.position.y = topY - 0.42;
  g.add(thruster);

  return g;
}

function createCyberSkyscraper(
  mats: WorldMaterials,
  w: number,
  h: number,
  d: number,
  accentMat: THREE.MeshStandardMaterial,
  withSpire = false
): THREE.Group {
  const g = new THREE.Group();

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.cyberMetal);
  body.position.y = h / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Dark roof bezel + glowing neon penthouse rim
  const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.09, d * 0.9), mats.cyberDark);
  cap.position.y = h + 0.045;
  g.add(cap);

  const rim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.055, d + 0.04), accentMat);
  rim.position.y = h - 0.06;
  g.add(rim);

  // Vertical glowing neon corner light strips
  for (const sx of [-w / 2 - 0.01, w / 2 + 0.01] as const) {
    for (const sz of [-d / 2 - 0.01, d / 2 + 0.01] as const) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.032, h, 0.032), accentMat);
      strip.position.set(sx, h / 2, sz);
      g.add(strip);
    }
  }

  // Horizontal glowing window light bands
  const floors = Math.max(2, Math.floor(h / 0.36));
  const winMat = accentMat === mats.cyberCyan ? mats.cyberPink : mats.cyberCyan;
  for (let f = 0; f < floors; f++) {
    const wy = 0.24 + f * 0.34;
    if (wy > h - 0.18) break;
    const bandZ = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 0.068, d + 0.025), winMat);
    bandZ.position.y = wy;
    g.add(bandZ);
    const bandX = new THREE.Mesh(new THREE.BoxGeometry(w + 0.025, 0.068, d * 0.78), winMat);
    bandX.position.y = wy;
    g.add(bandX);
  }

  if (withSpire) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.04, 0.85, 6), mats.cyberDark);
    mast.position.y = h + 0.5;
    g.add(mast);
    const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), accentMat);
    tip.position.y = h + 0.96;
    g.add(tip);
  }

  return g;
}

function createCyberCryptoVault(mats: WorldMaterials, spinners: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();

  // Dark chrome energy vault plinth
  const pad = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.14, 1.68), mats.cyberDark);
  pad.position.y = 0.07;
  pad.castShadow = true;
  pad.receiveShadow = true;
  g.add(pad);

  const neonTrim = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.045, 1.74), mats.cyberCyan);
  neonTrim.position.y = 0.14;
  g.add(neonTrim);

  // Stacked glowing neon gold & cyan crypto-credit blocks
  const blockGeo = new THREE.BoxGeometry(0.36, 0.14, 0.24);
  const stacks: ReadonlyArray<readonly [number, number, number, boolean]> = [
    [-0.44, -0.36, 4, true],
    [0.04, -0.38, 5, false],
    [0.48, -0.34, 3, true],
    [-0.38, 0.08, 3, false],
    [0.08, 0.08, 4, true],
    [0.48, 0.1, 3, false],
    [-0.24, 0.46, 2, true],
  ];
  for (const [sx, sz, count, isGold] of stacks) {
    for (let k = 0; k < count; k++) {
      const m = new THREE.Mesh(
        blockGeo,
        k === count - 1 ? (isGold ? mats.cyberGold : mats.cyberCyan) : mats.cyberMetal
      );
      m.position.set(sx, 0.22 + k * 0.145, sz);
      m.castShadow = true;
      g.add(m);
    }
  }

  // Floating spinning golden-cyan holo-diamond above the crypto vault
  const holoGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), mats.cyberGold);
  holoGem.position.set(0.05, 1.48, 0.05);
  holoGem.scale.set(0.85, 1.25, 0.85);
  g.add(holoGem);
  spinners.push(holoGem);

  return g;
}

function createNeonHoloPalm(
  mats: WorldMaterials,
  height: number,
  leanX: number,
  leanZ: number,
  crownList: THREE.Object3D[]
): THREE.Group {
  const g = new THREE.Group();
  const segs = 6;
  const segH = height / segs;

  for (let i = 0; i < segs; i++) {
    const u = (i + 0.5) / segs;
    const rBot = THREE.MathUtils.lerp(0.15, 0.075, i / segs);
    const rTop = THREE.MathUtils.lerp(0.15, 0.07, (i + 1) / segs);
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, segH * 1.1, 6),
      i % 2 === 0 ? mats.cyberMetal : mats.cyberCyan
    );
    const curve = u * u;
    seg.position.set(leanX * curve, u * height, leanZ * curve);
    seg.rotation.z = -leanX * u * 0.4;
    seg.rotation.x = leanZ * u * 0.4;
    g.add(seg);
  }

  const crown = new THREE.Group();
  crown.position.set(leanX, height + 0.04, leanZ);
  crown.userData.swayPhase = Math.random() * Math.PI * 2;
  g.add(crown);
  crownList.push(crown);

  const frondGeo = new THREE.ConeGeometry(0.14, 1.15, 4);
  frondGeo.translate(0, 0.58, 0);
  frondGeo.rotateX(Math.PI * 0.44);
  for (let i = 0; i < 6; i++) {
    const f = new THREE.Mesh(frondGeo, i % 2 === 0 ? mats.cyberPink : mats.cyberCyan);
    f.rotation.y = (i / 6) * Math.PI * 2;
    f.scale.setScalar(0.82 * Math.max(0.65, height / 2.2));
    crown.add(f);
  }
  return g;
}

// --- Stylized Foliage & Props ---

function createPalmTree(
  mats: WorldMaterials,
  height: number,
  leanX: number,
  leanZ: number,
  crownList: THREE.Object3D[]
): THREE.Group {
  const g = new THREE.Group();
  const segs = 6;
  const segH = height / segs;

  let cx = 0;
  let cz = 0;
  for (let i = 0; i < segs; i++) {
    const u = (i + 0.5) / segs;
    const rBot = THREE.MathUtils.lerp(0.18, 0.085, i / segs);
    const rTop = THREE.MathUtils.lerp(0.18, 0.08, (i + 1) / segs);
    const segGeo = new THREE.CylinderGeometry(rTop, rBot, segH * 1.12, 7);
    const seg = new THREE.Mesh(segGeo, i % 2 === 0 ? mats.trunk : mats.woodLight);
    const curve = u * u;
    cx = leanX * curve;
    cz = leanZ * curve;
    seg.position.set(cx, u * height, cz);
    seg.rotation.z = -leanX * u * 0.42;
    seg.rotation.x = leanZ * u * 0.42;
    seg.castShadow = true;
    g.add(seg);
  }

  const crown = new THREE.Group();
  crown.position.set(leanX, height + 0.02, leanZ);
  crown.userData.swayPhase = Math.random() * Math.PI * 2;
  g.add(crown);
  crownList.push(crown);

  // Cute coconuts nestled under the fronds
  const nutGeo = new THREE.SphereGeometry(0.1, 8, 6);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4;
    const nut = new THREE.Mesh(nutGeo, mats.wood);
    nut.position.set(Math.cos(a) * 0.12, -0.06, Math.sin(a) * 0.12);
    crown.add(nut);
  }

  // Arched stylized tropical palm fronds (7 outer + 4 inner perkier fronds)
  const frondShape = new THREE.Shape();
  frondShape.moveTo(0, 0);
  frondShape.quadraticCurveTo(0.24, 0.48, 0, 1.28);
  frondShape.quadraticCurveTo(-0.24, 0.48, 0, 0);
  const frondGeo = new THREE.ShapeGeometry(frondShape, 5);
  // Bend the frond downward smoothly along its length (+Y)
  const pos = frondGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    const frac = py / 1.28;
    const arch = Math.sin(frac * Math.PI * 0.78) * 0.28 - frac * frac * 0.54;
    // rotateX(+PI/2) maps (x, y, z) -> (x, -z, y), so store -arch for graceful upward arch.
    pos.setZ(i, -arch);
  }
  frondGeo.rotateX(Math.PI / 2);
  frondGeo.computeVertexNormals();

  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const frond = new THREE.Mesh(frondGeo, i % 2 === 0 ? mats.leafA : mats.leafB);
    frond.rotation.y = a;
    frond.rotation.x = 0.22 + (i % 2) * 0.08;
    const sc = (0.78 + (i % 3) * 0.08) * Math.max(0.65, height / 2.35);
    frond.scale.setScalar(sc);
    frond.castShadow = true;
    crown.add(frond);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.45;
    const frond = new THREE.Mesh(frondGeo, mats.leafB);
    frond.rotation.y = a;
    frond.rotation.x = -0.32;
    const sc = 0.56 * Math.max(0.65, height / 2.35);
    frond.scale.setScalar(sc);
    crown.add(frond);
  }

  return g;
}

function createBushCluster(
  mats: WorldMaterials,
  scale = 1,
  withBlossoms = false
): THREE.Group {
  const g = new THREE.Group();
  const sphereGeo = new THREE.IcosahedronGeometry(0.32, 1);
  const puffs: ReadonlyArray<readonly [number, number, number, number]> = [
    [0, 0.24, 0, 1.05],
    [-0.28, 0.16, 0.12, 0.78],
    [0.26, 0.18, -0.08, 0.82],
    [0.06, 0.15, 0.26, 0.72],
    [-0.14, 0.18, -0.24, 0.7],
  ];
  for (let i = 0; i < puffs.length; i++) {
    const [x, y, z, r] = puffs[i];
    const m = new THREE.Mesh(sphereGeo, i % 2 === 0 ? mats.bushA : mats.bushB);
    m.position.set(x, y, z);
    m.scale.set(r, r * 0.86, r);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  if (withBlossoms) {
    const bGeo = new THREE.SphereGeometry(0.068, 6, 5);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const b = new THREE.Mesh(bGeo, i % 2 === 0 ? mats.blossomGold : mats.blossomPink);
      b.position.set(Math.cos(a) * 0.3, 0.28 + (i % 2) * 0.14, Math.sin(a) * 0.3);
      g.add(b);
    }
  }
  g.scale.setScalar(scale);
  return g;
}

function createCashStackPiles(mats: WorldMaterials): THREE.Group {
  const g = new THREE.Group();

  // Crisp wooden bank pallet base
  const pallet = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.12, 1.65), mats.wood);
  pallet.position.y = 0.06;
  pallet.castShadow = true;
  pallet.receiveShadow = true;
  g.add(pallet);

  const billGeo = new THREE.BoxGeometry(0.42, 0.11, 0.24);
  const bandGeo = new THREE.BoxGeometry(0.11, 0.118, 0.252);

  const addBundle = (x: number, y: number, z: number, ry = 0) => {
    const bg = new THREE.Group();
    const bill = new THREE.Mesh(billGeo, mats.cashGreen);
    bill.castShadow = true;
    bill.receiveShadow = true;
    const band = new THREE.Mesh(bandGeo, mats.cashBand);
    bg.add(bill, band);
    bg.position.set(x, y, z);
    bg.rotation.y = ry;
    g.add(bg);
  };

  // Lush tiered pyramid of crisp green cash bundles (inspired by ZingPlay's left bank islet!)
  const stacks: ReadonlyArray<readonly [number, number, number, number]> = [
    [-0.46, -0.4, 5, 0.05],
    [0.02, -0.42, 6, -0.04],
    [0.48, -0.38, 4, 0.06],
    [-0.42, 0.02, 4, -0.03],
    [0.05, 0.04, 5, 0.04],
    [0.48, 0.05, 3, -0.06],
    [-0.36, 0.44, 3, 0.08],
    [0.12, 0.44, 3, -0.05],
  ];
  for (const [sx, sz, count, ry] of stacks) {
    for (let k = 0; k < count; k++) {
      addBundle(sx + (k % 2) * 0.015, 0.175 + k * 0.112, sz, ry + (k % 3 - 1) * 0.025);
    }
  }

  // Gleaming stacks of golden coins beside the cash bundles
  const coinGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.05, 14);
  const coinStacks: ReadonlyArray<readonly [number, number, number]> = [
    [0.54, 0.42, 6],
    [0.82, 0.28, 4],
    [0.74, 0.58, 3],
    [0.36, 0.68, 2],
  ];
  for (const [cx, cz, count] of coinStacks) {
    for (let k = 0; k < count; k++) {
      const c = new THREE.Mesh(coinGeo, mats.goldBright);
      c.position.set(cx, 0.14 + k * 0.052, cz);
      c.castShadow = true;
      g.add(c);
    }
  }

  return g;
}

function createIsletBase(
  mats: WorldMaterials,
  radius: number,
  topY: number
): THREE.Group {
  const g = new THREE.Group();
  const h = topY - (OCEAN_LEVEL - 0.5);
  const rockGeo = new THREE.CylinderGeometry(radius * 0.96, radius * 1.18, h, 9);
  const rock = new THREE.Mesh(rockGeo, mats.rock);
  rock.position.y = OCEAN_LEVEL - 0.5 + h / 2 - 0.1;
  rock.receiveShadow = true;
  rock.castShadow = true;
  g.add(rock);

  const grassGeo = new THREE.CylinderGeometry(radius * 0.9, radius * 0.98, 0.22, 9);
  const grass = new THREE.Mesh(grassGeo, mats.grassTop);
  grass.position.y = topY - 0.11;
  grass.receiveShadow = true;
  grass.castShadow = true;
  g.add(grass);

  // Accent coastal boulders tucked along the rim
  const boulderGeo = new THREE.DodecahedronGeometry(0.32, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.5;
    const b = new THREE.Mesh(boulderGeo, i % 2 === 0 ? mats.rock : mats.rockDark);
    b.position.set(
      Math.cos(a) * (radius * 0.88),
      topY - 0.36,
      Math.sin(a) * (radius * 0.88)
    );
    b.scale.set(0.9 + (i % 2) * 0.35, 0.65, 0.85);
    b.rotation.set(i * 0.5, i * 1.1, i * 0.3);
    g.add(b);
  }

  return g;
}

// --- 4 Bespoke Corner Dioramas (never blocking token slots!) ---

function buildGoDiorama(
  mats: WorldMaterials,
  spinners: THREE.Object3D[],
  isCyber = false
): THREE.Group {
  const g = new THREE.Group();

  // Radiant low beveled golden / cyber-cyan ring pad
  const pad = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.032, 8, 28),
    isCyber ? mats.cyberCyan : mats.goldBright
  );
  pad.rotation.x = Math.PI / 2;
  pad.scale.set(1, 1, 0.45);
  pad.position.set(0.08, 0.016, 0.08);
  g.add(pad);

  // Twin slender archway pillars tucked cleanly along the inner-back edge
  const pillarCoords: ReadonlyArray<readonly [number, number]> = [
    [-0.64, 0.08],
    [0.08, -0.64],
  ];
  const baseGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.14, 8);
  const shaftGeo = new THREE.CylinderGeometry(0.068, 0.082, 1.02, 10);
  const capGeo = new THREE.CylinderGeometry(0.11, 0.08, 0.09, 8);

  for (const [px, pz] of pillarCoords) {
    const base = new THREE.Mesh(baseGeo, isCyber ? mats.cyberDark : mats.gold);
    base.position.set(px, 0.07, pz);
    base.castShadow = true;
    g.add(base);

    const shaft = new THREE.Mesh(shaftGeo, isCyber ? mats.cyberMetal : mats.ivory);
    shaft.position.set(px, 0.62, pz);
    shaft.castShadow = true;
    g.add(shaft);

    const cap = new THREE.Mesh(capGeo, isCyber ? mats.cyberCyan : mats.goldBright);
    cap.position.set(px, 1.15, pz);
    g.add(cap);
  }

  // Sweeping golden / neon-cyan archway spanning between the two pillars
  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(0.51, 0.048, 8, 24, Math.PI),
    isCyber ? mats.cyberPink : mats.goldBright
  );
  arch.position.set(-0.28, 1.14, -0.28);
  arch.rotation.y = Math.PI / 4;
  arch.castShadow = true;
  g.add(arch);

  // Radiant spinning star emblem crowning the GO arch
  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.14, 0),
    isCyber ? mats.cyberCyan : mats.lampGlow
  );
  gem.position.set(-0.28, 1.72, -0.28);
  gem.scale.set(0.8, 1.15, 0.8);
  g.add(gem);
  spinners.push(gem);

  return g;
}

interface JailBeaconRig {
  redMat: THREE.MeshStandardMaterial;
  blueMat: THREE.MeshStandardMaterial;
  redHalo: THREE.Sprite;
  blueHalo: THREE.Sprite;
  redCone: THREE.Mesh;
  blueCone: THREE.Mesh;
  beaconMount: THREE.Group;
}

interface AirportAnimRig {
  ledMats: THREE.MeshStandardMaterial[];
  jetGroup: THREE.Group;
  radarDish: THREE.Object3D;
  warningMat: THREE.MeshStandardMaterial;
}

interface FestivalAnimRig {
  trophyGroup: THREE.Group;
  starGem: THREE.Object3D;
  floodCones: THREE.MeshBasicMaterial[];
}

function buildJailDiorama(
  mats: WorldMaterials,
  glowTex: THREE.Texture,
  beamTex: THREE.Texture,
  isCyber = false
): { group: THREE.Group; beacons: JailBeaconRig } {
  const g = new THREE.Group();

  // Miniature corner security bollard on outer-back (-0.58, -0.58), clear of Just Visiting lane
  const bollard = new THREE.Group();
  bollard.position.set(-0.58, 0, -0.58);
  const bBase = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.08, 8), mats.iron);
  bBase.position.y = 0.04;
  bollard.add(bBase);
  const bPost = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.34, 8), mats.slate);
  bPost.position.y = 0.24;
  bPost.castShadow = true;
  bollard.add(bPost);
  const bCap = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 6), mats.goldBright);
  bCap.position.y = 0.42;
  bollard.add(bCap);
  g.add(bollard);

  // Realistic 3D Prison Cell centered on inner-back (+0.22, -0.22)
  const cell = new THREE.Group();
  cell.position.set(0.22, 0, -0.22);
  g.add(cell);

  const half = 0.43;
  const wallH = 0.84;

  // Raised dark-stone concrete slab base
  const slabMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.84,
    metalness: 0.08,
  });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 0.08, 0.068, half * 2 + 0.08), slabMat);
  slab.position.y = 0.034;
  slab.receiveShadow = true;
  slab.castShadow = true;
  cell.add(slab);

  // Yellow-and-black hazard stripe trim along front (+Z & +X) cell thresholds!
  const hazardTex = createHazardStripeTexture();
  const hazardMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.45,
    metalness: 0.1,
  });
  const trimFrontZ = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 0.12, 0.05, 0.055), hazardMat);
  trimFrontZ.position.set(0, 0.045, half + 0.045);
  cell.add(trimFrontZ);

  const trimFrontX = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.05, half * 2 + 0.12), hazardMat);
  trimFrontX.position.set(half + 0.045, 0.045, 0);
  cell.add(trimFrontX);

  // Concrete back corner guard-walls (-Z and -X) with recessed barred prison windows!
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.86,
    metalness: 0.06,
  });
  const darkRecessMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.9,
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.3,
    metalness: 0.85,
  });

  // Back -Z concrete guard wall + small barred cell window
  const backWallZ = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 0.06, wallH, 0.078), concreteMat);
  backWallZ.position.set(0, wallH / 2 + 0.05, -half);
  backWallZ.castShadow = true;
  backWallZ.receiveShadow = true;
  cell.add(backWallZ);

  const backWallX = new THREE.Mesh(new THREE.BoxGeometry(0.078, wallH, half * 2 + 0.06), concreteMat);
  backWallX.position.set(-half, wallH / 2 + 0.05, 0);
  backWallX.castShadow = true;
  backWallX.receiveShadow = true;
  cell.add(backWallX);

  // Guard wall top coping stone ledges
  const copingZ = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 0.12, 0.055, 0.12), slabMat);
  copingZ.position.set(0, wallH + 0.07, -half);
  cell.add(copingZ);
  const copingX = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, half * 2 + 0.12), slabMat);
  copingX.position.set(-half, wallH + 0.07, 0);
  cell.add(copingX);

  // Recessed barred windows on both back walls
  const winBarGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.22, 6);
  for (const wallSide of ['z', 'x'] as const) {
    const wg = new THREE.Group();
    if (wallSide === 'z') {
      wg.position.set(0.02, 0.58, -half + 0.041);
    } else {
      wg.position.set(-half + 0.041, 0.58, 0.02);
      wg.rotation.y = Math.PI / 2;
    }
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.025), darkIronMat);
    wg.add(frame);
    const hole = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.03), darkRecessMat);
    wg.add(hole);
    for (const bx of [-0.07, 0, 0.07] as const) {
      const wb = new THREE.Mesh(winBarGeo, mats.iron);
      wb.position.set(bx, 0, 0.012);
      wg.add(wb);
    }
    cell.add(wg);
  }

  // Heavy welded charcoal-iron corner posts on front corners (+X,+Z), (+X,-Z), (-X,+Z)
  const postGeo = new THREE.BoxGeometry(0.078, wallH + 0.06, 0.078);
  for (const [sx, sz] of [
    [half, half],
    [half, -half],
    [-half, half],
  ] as const) {
    const post = new THREE.Mesh(postGeo, darkIronMat);
    post.position.set(sx, (wallH + 0.06) / 2 + 0.04, sz);
    post.castShadow = true;
    cell.add(post);
  }

  // Front top iron lintel beams + horizontal mid-crossbeams
  const lintelGeo = new THREE.BoxGeometry(half * 2 + 0.1, 0.075, 0.075);
  const crossGeo = new THREE.BoxGeometry(half * 2 + 0.04, 0.038, 0.038);

  const topBeamZ = new THREE.Mesh(lintelGeo, darkIronMat);
  topBeamZ.position.set(0, wallH + 0.06, half);
  cell.add(topBeamZ);

  const topBeamX = new THREE.Mesh(lintelGeo, darkIronMat);
  topBeamX.rotation.y = Math.PI / 2;
  topBeamX.position.set(half, wallH + 0.06, 0);
  cell.add(topBeamX);

  const midBeamZ = new THREE.Mesh(crossGeo, darkIronMat);
  midBeamZ.position.set(0, 0.44, half);
  cell.add(midBeamZ);

  const midBeamX = new THREE.Mesh(crossGeo, darkIronMat);
  midBeamX.rotation.y = Math.PI / 2;
  midBeamX.position.set(half, 0.44, 0);
  cell.add(midBeamX);

  // Thick vertical bars on front +Z and +X faces (glowing cyber laser-bars in Cyberpunk!)
  const fullBarGeo = new THREE.CylinderGeometry(0.018, 0.018, wallH, 8);
  const barMat = isCyber ? mats.cyberCyan : darkIronMat;
  for (const off of [-0.26, -0.09, 0.09, 0.26] as const) {
    const bz = new THREE.Mesh(fullBarGeo, barMat);
    bz.position.set(off, wallH / 2 + 0.05, half);
    bz.castShadow = true;
    cell.add(bz);

    const bx = new THREE.Mesh(fullBarGeo, barMat);
    bx.position.set(half, wallH / 2 + 0.05, off);
    bx.castShadow = true;
    cell.add(bx);
  }

  // Arched iron top gate frame crowning the front diagonal facing camera (+X, +Z)
  const archFrame = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.034, 8, 22, Math.PI),
    darkIronMat
  );
  archFrame.position.set(0.14, wallH + 0.08, 0.14);
  archFrame.rotation.y = Math.PI / 4;
  cell.add(archFrame);

  // Shiny brass padlock on the front gate junction (+0.26, 0.44, half+0.04)
  const lockGroup = new THREE.Group();
  lockGroup.position.set(0.24, 0.44, half + 0.042);
  const lockBody = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.12, 0.05, 1, 0.015), mats.goldBright);
  lockGroup.add(lockBody);
  const lockShackle = new THREE.Mesh(
    new THREE.TorusGeometry(0.042, 0.013, 6, 14, Math.PI),
    mats.iron
  );
  lockShackle.position.y = 0.06;
  lockGroup.add(lockShackle);
  const keyhole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.056, 8), darkIronMat);
  keyhole.rotation.x = Math.PI / 2;
  lockGroup.add(keyhole);
  cell.add(lockGroup);

  // Twin Flashing RED & BLUE Police Patrol Beacon Lights mounted atop the iron roof frame!
  const beaconMount = new THREE.Group();
  beaconMount.position.set(-0.08, wallH + 0.11, -0.08);
  beaconMount.rotation.y = Math.PI / 4;
  cell.add(beaconMount);

  const barBase = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.055, 0.14), darkIronMat);
  beaconMount.add(barBase);

  const redMat = new THREE.MeshStandardMaterial({
    color: 0xff2a3b,
    roughness: 0.16,
    metalness: 0.12,
    emissive: 0xff1e2d,
    emissiveIntensity: 1.6,
  });
  const blueMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.16,
    metalness: 0.12,
    emissive: 0x1d7dfa,
    emissiveIntensity: 1.6,
  });

  const domeGeo = new THREE.CylinderGeometry(0.062, 0.072, 0.11, 10);
  const redDome = new THREE.Mesh(domeGeo, redMat);
  redDome.position.set(-0.18, 0.075, 0);
  beaconMount.add(redDome);

  const blueDome = new THREE.Mesh(domeGeo, blueMat);
  blueDome.position.set(0.18, 0.075, 0);
  beaconMount.add(blueDome);

  const redHaloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xff2a3b,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const redHalo = new THREE.Sprite(redHaloMat);
  redHalo.position.set(-0.18, 0.1, 0);
  redHalo.scale.setScalar(0.56);
  redHalo.renderOrder = 6;
  beaconMount.add(redHalo);

  const blueHaloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const blueHalo = new THREE.Sprite(blueHaloMat);
  blueHalo.position.set(0.18, 0.1, 0);
  blueHalo.scale.setScalar(0.56);
  blueHalo.renderOrder = 6;
  beaconMount.add(blueHalo);

  // Angled rotating patrol light cones
  const patrolConeGeo = new THREE.ConeGeometry(0.28, 0.85, 14, 1, true);
  patrolConeGeo.translate(0, 0.425, 0);
  const redConeMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xff2a3b,
    transparent: true,
    opacity: 0.25,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const redCone = new THREE.Mesh(patrolConeGeo, redConeMat);
  redCone.position.set(-0.18, 0.09, 0);
  redCone.rotation.z = 0.55;
  redCone.renderOrder = 5;
  beaconMount.add(redCone);

  const blueConeMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.25,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const blueCone = new THREE.Mesh(patrolConeGeo, blueConeMat);
  blueCone.position.set(0.18, 0.09, 0);
  blueCone.rotation.z = -0.55;
  blueCone.renderOrder = 5;
  beaconMount.add(blueCone);

  return {
    group: g,
    beacons: {
      redMat,
      blueMat,
      redHalo,
      blueHalo,
      redCone,
      blueCone,
      beaconMount,
    },
  };
}

function buildAirportDiorama(
  mats: WorldMaterials,
  spinners: THREE.Object3D[],
  isCyber = false
): { group: THREE.Group; anim: AirportAnimRig } {
  const g = new THREE.Group();

  // Dark-slate beveled runway deck across outer-top (-0.22, -0.22), keeping front-inner (+0.24, +0.24) open!
  const runway = new THREE.Group();
  runway.position.set(-0.22, 0, -0.22);
  runway.rotation.y = Math.PI / 4;
  g.add(runway);

  const tarmacMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.72,
    metalness: 0.14,
  });
  const deck = new THREE.Mesh(new RoundedBoxGeometry(1.36, 0.075, 0.48, 1, 0.018), tarmacMat);
  deck.position.y = 0.038;
  deck.castShadow = true;
  deck.receiveShadow = true;
  runway.add(deck);

  // Crisp white dashed centerline stripes
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.35,
    emissive: 0xe2e8f0,
    emissiveIntensity: 0.12,
  });
  const dashGeo = new THREE.BoxGeometry(0.14, 0.008, 0.036);
  for (const dx of [-0.46, -0.23, 0, 0.23, 0.46] as const) {
    const dash = new THREE.Mesh(dashGeo, stripeMat);
    dash.position.set(dx, 0.078, 0);
    runway.add(dash);
  }

  // Pulsing cyan-gold runway edge LED studs (sequential wave in update!)
  const ledGeo = new THREE.SphereGeometry(0.026, 8, 6);
  const ledMats: THREE.MeshStandardMaterial[] = [];
  const ledPositions = [-0.54, -0.27, 0, 0.27, 0.54];
  for (let idx = 0; idx < ledPositions.length; idx++) {
    const isCyan = idx % 2 === 0;
    const lMat = new THREE.MeshStandardMaterial({
      color: isCyan ? 0x38bdf8 : 0xfde047,
      emissive: isCyan ? 0x0ea5e9 : 0xf59e0b,
      emissiveIntensity: 1.2,
      roughness: 0.15,
    });
    ledMats.push(lMat);
    for (const sz of [-0.21, 0.21] as const) {
      const led = new THREE.Mesh(ledGeo, lMat);
      led.position.set(ledPositions[idx], 0.086, sz);
      runway.add(led);
    }
  }

  // Miniature Air Traffic Control Tower perched at outer-back (-0.48, 0, -0.48)
  const tower = new THREE.Group();
  tower.position.set(-0.48, 0, -0.48);
  g.add(tower);

  const whiteTowerMat = new THREE.MeshStandardMaterial({
    color: isCyber ? 0x1a2442 : 0xf8fafc,
    roughness: isCyber ? 0.24 : 0.32,
    metalness: isCyber ? 0.65 : 0.08,
  });
  const cyanAccentMat = new THREE.MeshStandardMaterial({
    color: isCyber ? 0x00f0ff : 0x0ea5e9,
    roughness: 0.18,
    metalness: 0.3,
    emissive: isCyber ? 0x00d9ff : 0x0284c7,
    emissiveIntensity: isCyber ? 1.25 : 0.32,
  });
  const towerGlassMat = new THREE.MeshStandardMaterial({
    color: isCyber ? 0xff4fa6 : 0x7dd3fc,
    roughness: 0.08,
    metalness: 0.3,
    emissive: isCyber ? 0xff1e7a : 0x38bdf8,
    emissiveIntensity: isCyber ? 1.2 : 0.65,
  });

  const tBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.14, 8), mats.slate);
  tBase.position.y = 0.07;
  tBase.castShadow = true;
  tower.add(tBase);

  const tShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.155, 0.72, 8), whiteTowerMat);
  tShaft.position.y = 0.48;
  tShaft.castShadow = true;
  tower.add(tShaft);

  const tCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.11, 0.1, 8), cyanAccentMat);
  tCollar.position.y = 0.87;
  tower.add(tCollar);

  // Glowing cyan observation cab
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.175, 0.19, 8), towerGlassMat);
  cab.position.y = 1.01;
  cab.castShadow = true;
  tower.add(cab);

  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.08, 8), mats.slate);
  roof.position.y = 1.14;
  tower.add(roof);

  // Slowly spinning roof radar dish + red aviation warning beacon
  const radarDish = new THREE.Group();
  radarDish.position.y = 1.24;
  const rMast = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.12, 6), mats.iron);
  radarDish.add(rMast);
  const rBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.025), whiteTowerMat);
  rBar.position.y = 0.06;
  radarDish.add(rBar);
  const rTrim = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.018, 0.03), cyanAccentMat);
  rTrim.position.y = 0.06;
  radarDish.add(rTrim);
  tower.add(radarDish);
  spinners.push(radarDish);

  const warningMat = new THREE.MeshStandardMaterial({
    color: 0xff3b3b,
    emissive: 0xff1e1e,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const warningBulb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), warningMat);
  warningBulb.position.y = 1.35;
  tower.add(warningBulb);

  // Cute glossy stylized 3D Jet Airplane parked on the runway ready for takeoff!
  const jetGroup = new THREE.Group();
  jetGroup.position.set(0.06, 0.18, 0.02);
  jetGroup.rotation.y = 0.22;
  jetGroup.rotation.z = 0.07; // slight confident nose-up tilt!
  runway.add(jetGroup);

  const fuselageMat = new THREE.MeshStandardMaterial({
    color: isCyber ? 0x161f3b : 0xffffff,
    roughness: 0.18,
    metalness: isCyber ? 0.68 : 0.14,
  });
  const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.36, 8, 14), fuselageMat);
  fuselage.rotation.z = Math.PI / 2;
  fuselage.castShadow = true;
  jetGroup.add(fuselage);

  // Cyan racing stripe along fuselage
  const fuseBand = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.24, 12), cyanAccentMat);
  fuseBand.rotation.z = Math.PI / 2;
  fuseBand.scale.set(1, 1, 0.35);
  jetGroup.add(fuseBand);

  // Glossy dark-cyan cockpit windshield
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), towerGlassMat);
  cockpit.scale.set(1.15, 0.62, 0.85);
  cockpit.position.set(0.14, 0.042, 0);
  jetGroup.add(cockpit);

  // Swept main wings + twin mini engine pods
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0.08, 0);
  wingShape.lineTo(-0.08, 0.34);
  wingShape.lineTo(-0.18, 0.32);
  wingShape.lineTo(-0.1, 0);
  wingShape.lineTo(-0.18, -0.32);
  wingShape.lineTo(-0.08, -0.34);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  wingGeo.rotateX(Math.PI / 2);
  const wings = new THREE.Mesh(wingGeo, fuselageMat);
  wings.position.set(0.02, 0.005, 0);
  wings.castShadow = true;
  jetGroup.add(wings);

  const engineGeo = new THREE.CylinderGeometry(0.028, 0.024, 0.12, 8);
  for (const sz of [-0.15, 0.15] as const) {
    const eng = new THREE.Mesh(engineGeo, cyanAccentMat);
    eng.rotation.z = Math.PI / 2;
    eng.position.set(-0.02, -0.032, sz);
    jetGroup.add(eng);
  }

  // Swept upright cyan tailfin + rear horizontal stabilizers
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.08, 0);
  finShape.lineTo(-0.24, 0);
  finShape.lineTo(-0.28, 0.19);
  finShape.lineTo(-0.18, 0.19);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.024, bevelEnabled: false });
  finGeo.translate(0, 0, -0.012);
  const tailFin = new THREE.Mesh(finGeo, cyanAccentMat);
  tailFin.position.set(0, 0.04, 0);
  tailFin.castShadow = true;
  jetGroup.add(tailFin);

  const tailStab = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.018, 0.24), fuselageMat);
  tailStab.position.set(-0.21, 0.025, 0);
  jetGroup.add(tailStab);

  return {
    group: g,
    anim: {
      ledMats,
      jetGroup,
      radarDish,
      warningMat,
    },
  };
}

function buildFestivalDiorama(
  mats: WorldMaterials,
  spinners: THREE.Object3D[],
  beamTex: THREE.Texture,
  isCyber = false
): { group: THREE.Group; anim: FestivalAnimRig } {
  const g = new THREE.Group();

  // Glowing championship floor ring on front-inner pad (-0.16, +0.16), clear for mascots!
  const plazaRingMat = new THREE.MeshBasicMaterial({
    map: createRingTexture(isCyber ? '#00f0ff' : '#ffd43b'),
    color: isCyber ? 0x00f0ff : 0xffe066,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const plazaRing = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 1.06), plazaRingMat);
  plazaRing.rotation.x = -Math.PI / 2;
  plazaRing.position.set(-0.16, 0.022, 0.16);
  plazaRing.renderOrder = 3;
  plazaRing.userData.spinZ = true;
  g.add(plazaRing);
  spinners.push(plazaRing);

  // Gleaming 3D Festival / World Championship Stage at outer-right-top (+0.26, 0, -0.26)
  const stage = new THREE.Group();
  stage.position.set(0.26, 0, -0.26);
  stage.rotation.y = Math.PI / 4;
  g.add(stage);

  // Tiered podium
  const tier1 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.52, 0.12, 18),
    isCyber ? mats.cyberMetal : mats.ivory
  );
  tier1.position.y = 0.06;
  tier1.castShadow = true;
  tier1.receiveShadow = true;
  stage.add(tier1);

  const carpet1 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.43, 0.45, 0.03, 18),
    isCyber ? mats.cyberPink : mats.crimson
  );
  carpet1.position.y = 0.13;
  stage.add(carpet1);

  const rim1 = new THREE.Mesh(
    new THREE.TorusGeometry(0.465, 0.024, 8, 28),
    isCyber ? mats.cyberCyan : mats.goldBright
  );
  rim1.rotation.x = Math.PI / 2;
  rim1.position.y = 0.125;
  stage.add(rim1);

  const tier2 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.36, 0.12, 16),
    isCyber ? mats.cyberDark : mats.ivory
  );
  tier2.position.y = 0.2;
  tier2.castShadow = true;
  stage.add(tier2);

  const carpet2 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.29, 0.31, 0.026, 16),
    isCyber ? mats.cyberPink : mats.crimson
  );
  carpet2.position.y = 0.268;
  stage.add(carpet2);

  const rim2 = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.02, 8, 24),
    isCyber ? mats.cyberCyan : mats.goldBright
  );
  rim2.rotation.x = Math.PI / 2;
  rim2.position.y = 0.265;
  stage.add(rim2);

  // Giant gleaming metallic 3D Golden Trophy Cup (slowly spins & bobs!)
  const trophyGroup = new THREE.Group();
  trophyGroup.position.set(0, 0.32, 0);
  stage.add(trophyGroup);

  const trophyBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.1, 12), mats.bronze);
  trophyBase.position.y = 0.05;
  trophyGroup.add(trophyBase);

  const trophyPlaque = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.16), mats.goldBright);
  trophyPlaque.position.y = 0.05;
  trophyGroup.add(trophyPlaque);

  // Chalice silhouette using LatheGeometry
  const cupPts = [
    new THREE.Vector2(0.085, 0.0),
    new THREE.Vector2(0.04, 0.06),
    new THREE.Vector2(0.036, 0.15),
    new THREE.Vector2(0.12, 0.24),
    new THREE.Vector2(0.175, 0.38),
    new THREE.Vector2(0.195, 0.48),
    new THREE.Vector2(0.165, 0.48),
    new THREE.Vector2(0.135, 0.34),
    new THREE.Vector2(0.0, 0.26),
  ];
  const cupGeo = new THREE.LatheGeometry(cupPts, 18);
  const cup = new THREE.Mesh(cupGeo, mats.goldBright);
  cup.position.y = 0.1;
  cup.castShadow = true;
  trophyGroup.add(cup);

  // Twin curved trophy handles
  const handleGeo = new THREE.TorusGeometry(0.082, 0.017, 7, 14, Math.PI * 1.15);
  for (const dir of [-1, 1] as const) {
    const h = new THREE.Mesh(handleGeo, mats.goldBright);
    h.position.set(dir * 0.17, 0.44, 0);
    h.rotation.z = dir === 1 ? -Math.PI / 2 : Math.PI / 2;
    trophyGroup.add(h);
  }

  // Radiant floating star gem crowning the chalice
  const starGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), mats.lampGlow);
  starGem.position.y = 0.72;
  starGem.scale.set(0.85, 1.2, 0.85);
  trophyGroup.add(starGem);

  // Festive colorful pennant banner arch behind the trophy stage
  const archR = 0.52;
  const archY = 0.68;
  const archTube = new THREE.Mesh(
    new THREE.TorusGeometry(archR, 0.022, 8, 24, Math.PI),
    mats.goldBright
  );
  archTube.position.set(0, archY, -0.14);
  stage.add(archTube);

  const pennantGeo = new THREE.ConeGeometry(0.062, 0.12, 3);
  const pennantMats = [mats.crimson, mats.sapphire, mats.goldBright, mats.teal, mats.blossomPink];
  for (let k = 0; k < 7; k++) {
    const a = 0.22 + (k / 6) * (Math.PI - 0.44);
    const pen = new THREE.Mesh(pennantGeo, pennantMats[k % pennantMats.length]);
    pen.position.set(Math.cos(a) * archR, archY + Math.sin(a) * archR - 0.06, -0.14);
    pen.rotation.x = Math.PI;
    stage.add(pen);
  }

  // Twin angled stadium floodlights projecting faint golden upward light cones!
  const floodCones: THREE.MeshBasicMaterial[] = [];
  const mastGeo = new THREE.CylinderGeometry(0.022, 0.032, 0.88, 8);
  const coneGeo = new THREE.ConeGeometry(0.28, 1.25, 14, 1, true);
  coneGeo.translate(0, 0.625, 0);

  for (const sx of [-0.52, 0.52] as const) {
    const mast = new THREE.Mesh(mastGeo, mats.iron);
    mast.position.set(sx, 0.44, -0.14);
    mast.castShadow = true;
    stage.add(mast);

    const lampHead = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.09), mats.lampGlow);
    lampHead.position.set(sx, 0.9, -0.14);
    lampHead.rotation.z = sx < 0 ? -0.35 : 0.35;
    stage.add(lampHead);

    const fMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      color: isCyber ? (sx < 0 ? 0x00f0ff : 0xff2a85) : 0xffe066,
      transparent: true,
      opacity: isCyber ? 0.34 : 0.22,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    floodCones.push(fMat);
    const fCone = new THREE.Mesh(coneGeo, fMat);
    fCone.position.set(sx, 0.92, -0.14);
    fCone.rotation.z = sx < 0 ? -0.38 : 0.38;
    fCone.renderOrder = 5;
    stage.add(fCone);
  }

  return {
    group: g,
    anim: {
      trophyGroup,
      starGem,
      floodCones,
    },
  };
}

// --- Main World Builder ---

interface InternalTileState {
  handle: TileMeshHandle;
  layout: TileLayout;
  isOwnable: boolean;
  defaultPriceText: string;
  defaultBaseRentText: string;
  shortName: string;
  colorBarMat?: THREE.MeshStandardMaterial;
  baseBarColor?: THREE.Color;
  ownerBar?: THREE.Mesh;
  ownerBarMat?: THREE.MeshStandardMaterial;
  ownerHex: string | null;
  rentText: string | null;
  festivalMult: number;
  highlightMesh: THREE.Mesh;
  highlightMat: THREE.MeshBasicMaterial;
  highlightMode: TileHighlightMode;
  selectMesh: THREE.Mesh;
  isSelectHighlighted: boolean;
  dipOffset: number;
  dipVel: number;
}

function createSelectFrameTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich translucent colored interior tint + thick crisp high-contrast glowing neon rim
    // (designed for NormalBlending so sky-blue / bright-gold pops unmistakably on bright ivory tiles!)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.fillRect(6, 6, 244, 244);

    // Subtle dark outer edge stroke for razor-sharp contrast against bright ceramic tiles
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 248);

    // Bold opaque glowing outer frame (tinted vividly by selectMat.color)
    ctx.strokeStyle = 'rgba(255, 255, 255, 1.0)';
    ctx.lineWidth = 26;
    ctx.strokeRect(19, 19, 218, 218);

    // Crisp bright corner brackets to visually invite tapping at portrait overview distance
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 10;
    const arm = 48;
    const m = 38;
    for (const [cx, cy, dx, dy] of [
      [m, m, 1, 1],
      [256 - m, m, -1, 1],
      [m, 256 - m, 1, -1],
      [256 - m, 256 - m, -1, -1],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * arm, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * arm);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface DeckAnimState {
  group: THREE.Group;
  haloMat: THREE.MeshBasicMaterial;
  topMat: THREE.MeshStandardMaterial;
  baseY: number;
  pulse: number;
}

interface CloudItem {
  group: THREE.Group;
  baseX: number;
  baseZ: number;
  speed: number;
  amp: number;
  phase: number;
}

export function createWorldEnvironment(
  maxAnisotropy = 4,
  mapId: MapId = 'tropical'
): WorldEnvironment {
  const isCyber = mapId === 'cyberpunk';
  const group = new THREE.Group();
  group.name = 'world-environment';

  const mats = createWorldMaterials();
  const palmCrowns: THREE.Object3D[] = [];
  const spinners: THREE.Object3D[] = [];
  const clouds: CloudItem[] = [];
  const ownedTextures: THREE.Texture[] = [];

  const sharedGlowTex = createSoftGlowTexture('#ffffff');
  const sharedBeamTex = createBeamGradientTexture();
  let jailBeacons: JailBeaconRig | null = null;
  let jailOccupied = false;
  let airportAnim: AirportAnimRig | null = null;
  let festivalAnim: FestivalAnimRig | null = null;
  let priceDisplayMode: PriceDisplayMode = 'smart';

  // 1. Animated Tropical Ocean OR Synthwave Cyberpunk Neon Grid Void
  const oceanGeo = new THREE.CircleGeometry(210, 64);
  const oceanMat = isCyber
    ? new THREE.ShaderMaterial({
        vertexShader: OCEAN_VERTEX_SHADER,
        fragmentShader: CYBER_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uHorizonColor: { value: new THREE.Color(CYBER_HORIZON_COLOR) },
        },
        fog: false,
      })
    : new THREE.ShaderMaterial({
        vertexShader: OCEAN_VERTEX_SHADER,
        fragmentShader: OCEAN_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uDeepColor: { value: new THREE.Color(0x0b7b94) },
          uMidColor: { value: new THREE.Color(0x129ea3) },
          uShallowColor: { value: new THREE.Color(0x3ad9c8) },
          uCausticColor: { value: new THREE.Color(0x9ff7f0) },
          uHorizonColor: { value: new THREE.Color(OCEAN_HORIZON_COLOR) },
        },
        fog: false,
      });
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.y = OCEAN_LEVEL;
  ocean.receiveShadow = false;
  group.add(ocean);

  // 2. Floating board frame & island / cyber-platform base
  const islandGroup = new THREE.Group();
  group.add(islandGroup);

  const frameSize = BOARD_SPAN + RIM_OVERHANG * 2; // 13.19
  const goldShape = createRoundedRectShape(frameSize, frameSize, 0.52);
  const goldFrameGeo = new THREE.ExtrudeGeometry(goldShape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  goldFrameGeo.rotateX(Math.PI / 2);
  const goldFrame = new THREE.Mesh(goldFrameGeo, isCyber ? mats.cyberMetal : mats.gold);
  // Top face including 0.08 bevel sits cleanly at y = -0.02, flush beneath tiles & courtyard.
  goldFrame.position.y = -0.1;
  goldFrame.castShadow = true;
  goldFrame.receiveShadow = true;
  islandGroup.add(goldFrame);

  // Apron skirt beneath rim (glowing neon-cyan strip in Cyberpunk!)
  const skirtShape = createRoundedRectShape(
    isCyber ? frameSize + 0.12 : frameSize - 0.14,
    isCyber ? frameSize + 0.12 : frameSize - 0.14,
    0.52
  );
  const skirtGeo = new THREE.ExtrudeGeometry(skirtShape, {
    depth: isCyber ? 0.14 : 0.24,
    bevelEnabled: false,
  });
  skirtGeo.rotateX(Math.PI / 2);
  const skirt = new THREE.Mesh(skirtGeo, isCyber ? mats.cyberCyan : mats.bronze);
  skirt.position.y = isCyber ? -0.34 : -0.4;
  skirt.castShadow = true;
  skirt.receiveShadow = true;
  islandGroup.add(skirt);

  // Terrace collar (vibrant grassy collar in Tropical / sleek dark titanium hover-deck with magenta neon trim in Cyberpunk)
  const grassShape = createRoundedRectShape(frameSize + 1.05, frameSize + 1.05, 1.15);
  const grassGeo = new THREE.ExtrudeGeometry(grassShape, {
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  grassGeo.rotateX(Math.PI / 2);
  const grassTerrace = new THREE.Mesh(
    grassGeo,
    isCyber ? [mats.cyberDark, mats.cyberPink] : [mats.grassTop, mats.grassSide]
  );
  grassTerrace.position.y = -0.58;
  grassTerrace.castShadow = true;
  grassTerrace.receiveShadow = true;
  islandGroup.add(grassTerrace);

  // Tapered underside cliff / dark-chrome floating hull
  const cliffShape = createRoundedRectShape(frameSize + 0.72, frameSize + 0.72, 1.25);
  const cliffGeo = new THREE.ExtrudeGeometry(cliffShape, {
    depth: 1.05,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.14,
    bevelSegments: 1,
  });
  cliffGeo.rotateX(Math.PI / 2);
  const cliff = new THREE.Mesh(cliffGeo, isCyber ? mats.cyberDark : mats.rock);
  cliff.position.y = -0.82;
  cliff.castShadow = true;
  cliff.receiveShadow = true;
  islandGroup.add(cliff);

  // 4 gleaming corner bumpers / glowing cyber hover thrusters
  const bumperGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.16, isCyber ? 8 : 12);
  const bOff = BOARD_HALF + 0.28;
  for (const [bx, bz] of [
    [bOff, bOff],
    [-bOff, bOff],
    [-bOff, -bOff],
    [bOff, -bOff],
  ] as const) {
    const bumper = new THREE.Mesh(bumperGeo, isCyber ? mats.cyberCyan : mats.goldBright);
    bumper.position.set(bx, -0.11, bz);
    bumper.castShadow = true;
    islandGroup.add(bumper);
  }

  // Decorative perimeter props hugging the deck corners
  const decoSpots: ReadonlyArray<readonly [number, number, number, boolean]> = [
    [-6.85, 4.9, 0.52, true],
    [-6.85, -4.8, 0.55, false],
    [-4.9, -6.85, 0.5, true],
    [4.8, -6.85, 0.52, false],
    [6.85, -4.8, 0.5, true],
    [6.85, 4.8, 0.5, false],
    [4.8, 6.85, 0.5, true],
    [-4.8, 6.85, 0.52, false],
  ];
  if (isCyber) {
    const pylonGeo = new THREE.CylinderGeometry(0.08, 0.12, 0.42, 6);
    const bulbGeo = new THREE.OctahedronGeometry(0.11, 0);
    for (let idx = 0; idx < decoSpots.length; idx++) {
      const [dx, dz, , isPink] = decoSpots[idx];
      const pylon = new THREE.Mesh(pylonGeo, mats.cyberMetal);
      pylon.position.set(dx, -0.37, dz);
      islandGroup.add(pylon);
      const bulb = new THREE.Mesh(bulbGeo, isPink ? mats.cyberPink : mats.cyberCyan);
      bulb.position.set(dx, -0.1, dz);
      islandGroup.add(bulb);
    }
  } else {
    for (const [dx, dz, sc, bloom] of decoSpots) {
      const bush = createBushCluster(mats, sc, bloom);
      bush.position.set(dx, -0.58, dz);
      islandGroup.add(bush);
    }
  }

  // 3. 4 Scenic Side Islets (Tropical Rock Islets vs Floating Cyberpunk Skyline Districts!)
  if (isCyber) {
    // 3a. Upper-Left: Crypto-Vault Bank Hub + glowing laser bridge + mini neon spire
    const isletUL = new THREE.Group();
    isletUL.position.set(-8.05, 0, 0.25);
    isletUL.add(createCyberIsletBase(mats, 2.15, -0.42));
    const vault = createCyberCryptoVault(mats, spinners);
    vault.position.set(0.18, -0.42, 0.15);
    vault.rotation.y = Math.PI / 4;
    isletUL.add(vault);
    const towerUL = createCyberSkyscraper(mats, 0.72, 2.35, 0.72, mats.cyberPink, true);
    towerUL.position.set(-0.98, -0.42, -0.82);
    isletUL.add(towerUL);
    const cyberBridge = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.82), mats.cyberDark);
    cyberBridge.position.set(1.2, -0.44, 0.1);
    isletUL.add(cyberBridge);
    const bridgeRail = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.04, 0.9), mats.cyberCyan);
    bridgeRail.position.set(1.2, -0.4, 0.1);
    isletUL.add(bridgeRail);
    islandGroup.add(isletUL);

    // 3b. Upper-Right: Neon Cyberpunk Megacity Skyline Cluster
    const isletUR = new THREE.Group();
    isletUR.position.set(-0.35, 0, -8.05);
    isletUR.add(createCyberIsletBase(mats, 2.08, -0.42));
    const towerUR1 = createCyberSkyscraper(mats, 0.82, 2.85, 0.82, mats.cyberCyan, true);
    towerUR1.position.set(-0.42, -0.42, -0.25);
    isletUR.add(towerUR1);
    const towerUR2 = createCyberSkyscraper(mats, 0.68, 2.05, 0.68, mats.cyberPink, false);
    towerUR2.position.set(0.55, -0.42, -0.42);
    isletUR.add(towerUR2);
    const towerUR3 = createCyberSkyscraper(mats, 0.56, 1.35, 0.56, mats.cyberGold, false);
    towerUR3.position.set(0.35, -0.42, 0.58);
    isletUR.add(towerUR3);
    islandGroup.add(isletUR);

    // 3c. Lower-Left: Neon Holo-Palm & Cyber Relay Tower
    const isletLL = new THREE.Group();
    isletLL.position.set(0.35, 0, 8.05);
    isletLL.add(createCyberIsletBase(mats, 1.72, -0.48));
    const holoPalmLL = createNeonHoloPalm(mats, 2.1, -0.45, 0.48, palmCrowns);
    holoPalmLL.position.set(-0.42, -0.48, 0.35);
    isletLL.add(holoPalmLL);
    const towerLL = createCyberSkyscraper(mats, 0.62, 1.45, 0.62, mats.cyberCyan, true);
    towerLL.position.set(0.45, -0.48, 0.12);
    isletLL.add(towerLL);
    islandGroup.add(isletLL);

    // 3d. Lower-Right: Cyber Sky-Dock & Neon Tower
    const isletLR = new THREE.Group();
    isletLR.position.set(8.05, 0, -0.25);
    isletLR.add(createCyberIsletBase(mats, 1.82, -0.46));
    const towerLR = createCyberSkyscraper(mats, 0.72, 1.95, 0.72, mats.cyberPink, true);
    towerLR.position.set(0.28, -0.46, -0.42);
    isletLR.add(towerLR);
    const holoPalmLR = createNeonHoloPalm(mats, 1.85, 0.45, -0.28, palmCrowns);
    holoPalmLR.position.set(-0.42, -0.46, 0.38);
    isletLR.add(holoPalmLR);
    const dockPier = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.72), mats.cyberDark);
    dockPier.position.set(0.85, -0.68, 0.68);
    dockPier.rotation.y = -0.35;
    isletLR.add(dockPier);
    const dockGlow = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.03, 0.76), mats.cyberCyan);
    dockGlow.position.set(0.85, -0.63, 0.68);
    dockGlow.rotation.y = -0.35;
    isletLR.add(dockGlow);
    islandGroup.add(isletLR);
  } else {
    // 3a. Upper-Left Islet: iconic Bank Cash Pile & golden coins + palm tree
    const isletUL = new THREE.Group();
    isletUL.position.set(-8.05, 0, 0.25);
    isletUL.add(createIsletBase(mats, 2.15, -0.42));
    const cashPiles = createCashStackPiles(mats);
    cashPiles.position.set(0.2, -0.42, 0.15);
    cashPiles.rotation.y = Math.PI / 4;
    isletUL.add(cashPiles);
    const palmUL = createPalmTree(mats, 2.5, -0.68, -0.42, palmCrowns);
    palmUL.position.set(-0.98, -0.42, -0.82);
    isletUL.add(palmUL);
    const bushUL = createBushCluster(mats, 0.92, true);
    bushUL.position.set(-0.92, -0.42, 0.62);
    isletUL.add(bushUL);
    // Tiny wooden bridge linking islet to main island near Reading/Penn RR
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.92), mats.wood);
    bridge.position.set(1.2, -0.44, 0.1);
    bridge.castShadow = true;
    bridge.receiveShadow = true;
    isletUL.add(bridge);
    islandGroup.add(isletUL);

    // 3b. Upper-Right Islet: lush tropical palm grove & golden blossoms
    const isletUR = new THREE.Group();
    isletUR.position.set(-0.35, 0, -8.05);
    isletUR.add(createIsletBase(mats, 2.08, -0.42));
    const palmUR1 = createPalmTree(mats, 2.65, 0.55, -0.58, palmCrowns);
    palmUR1.position.set(-0.45, -0.42, -0.22);
    isletUR.add(palmUR1);
    const palmUR2 = createPalmTree(mats, 1.95, 0.72, 0.25, palmCrowns);
    palmUR2.position.set(0.58, -0.42, -0.45);
    isletUR.add(palmUR2);
    const bushUR1 = createBushCluster(mats, 1.0, true);
    bushUR1.position.set(-0.85, -0.42, 0.45);
    isletUR.add(bushUR1);
    const bushUR2 = createBushCluster(mats, 0.82, true);
    bushUR2.position.set(0.72, -0.42, 0.48);
    isletUR.add(bushUR2);
    islandGroup.add(isletUR);

    // 3c. Lower-Left Islet: cozy palm, bushes & tiny gold coin stash
    const isletLL = new THREE.Group();
    isletLL.position.set(0.35, 0, 8.05);
    isletLL.add(createIsletBase(mats, 1.72, -0.48));
    const palmLL = createPalmTree(mats, 2.1, -0.52, 0.58, palmCrowns);
    palmLL.position.set(-0.42, -0.48, 0.35);
    isletLL.add(palmLL);
    const bushLL = createBushCluster(mats, 0.85, true);
    bushLL.position.set(0.45, -0.48, 0.18);
    isletLL.add(bushLL);
    islandGroup.add(isletLL);

    // 3d. Lower-Right Islet: coastal pier, palm & lush bushes
    const isletLR = new THREE.Group();
    isletLR.position.set(8.05, 0, -0.25);
    isletLR.add(createIsletBase(mats, 1.82, -0.46));
    const palmLR = createPalmTree(mats, 2.2, 0.62, -0.35, palmCrowns);
    palmLR.position.set(0.38, -0.46, -0.42);
    isletLR.add(palmLR);
    const bushLR = createBushCluster(mats, 0.88, true);
    bushLR.position.set(-0.18, -0.46, 0.52);
    isletLR.add(bushLR);
    // Cute wooden coastal pier pilings
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.09, 0.68), mats.woodLight);
    pier.position.set(0.85, -0.78, 0.68);
    pier.rotation.y = -0.35;
    pier.castShadow = true;
    isletLR.add(pier);
    const pilingGeo = new THREE.CylinderGeometry(0.065, 0.075, 0.85, 7);
    for (const [px, pz] of [
      [1.22, 0.52],
      [1.0, 1.05],
    ] as const) {
      const pil = new THREE.Mesh(pilingGeo, mats.wood);
      pil.position.set(px, -0.95, pz);
      isletLR.add(pil);
    }
    islandGroup.add(isletLR);
  }

  // 4. Center Courtyard Plaza
  const courtyardGroup = new THREE.Group();
  group.add(courtyardGroup);

  const plazaTex = createCenterPlazaTexture(maxAnisotropy, mapId);
  const plazaGeo = new THREE.PlaneGeometry(COURTYARD_SPAN, COURTYARD_SPAN);
  const plazaMat = new THREE.MeshStandardMaterial({
    map: plazaTex,
    roughness: isCyber ? 0.55 : 0.84,
    metalness: isCyber ? 0.22 : 0.03,
  });
  const plaza = new THREE.Mesh(plazaGeo, plazaMat);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = -0.004;
  plaza.receiveShadow = true;
  courtyardGroup.add(plaza);

  // Raised physical 3D medallion rings around the center dice arena
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.5, 0.058, 10, 56),
    isCyber ? mats.cyberCyan : mats.goldBright
  );
  outerRing.rotation.x = Math.PI / 2;
  outerRing.scale.set(1, 1, 0.42);
  outerRing.position.y = 0.018;
  outerRing.receiveShadow = true;
  courtyardGroup.add(outerRing);

  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.9, 0.044, 10, 48),
    isCyber ? mats.cyberPink : mats.gold
  );
  innerRing.rotation.x = Math.PI / 2;
  innerRing.scale.set(1, 1, 0.42);
  innerRing.position.y = 0.016;
  innerRing.receiveShadow = true;
  courtyardGroup.add(innerRing);

  // Subtle glowing pulsing concentric halo inside the dice landing arena
  const arenaGlowMat = new THREE.MeshBasicMaterial({
    map: createRingTexture(isCyber ? '#00f0ff' : '#ffd166'),
    color: isCyber ? 0x00f0ff : 0xffe066,
    transparent: true,
    opacity: isCyber ? 0.52 : 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const arenaGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.48, 3.48), arenaGlowMat);
  arenaGlow.rotation.x = -Math.PI / 2;
  arenaGlow.position.y = 0.012;
  arenaGlow.renderOrder = 1;
  courtyardGroup.add(arenaGlow);

  // Inset perimeter molding lining the 4 courtyard walls
  const moldLen = COURTYARD_SPAN + 0.08;
  const moldGeo = new THREE.BoxGeometry(moldLen, 0.048, 0.09);
  const moldOff = COURTYARD_SPAN / 2;
  for (const [mx, mz, ry] of [
    [0, -moldOff, 0],
    [0, moldOff, 0],
    [-moldOff, 0, Math.PI / 2],
    [moldOff, 0, Math.PI / 2],
  ] as const) {
    const m = new THREE.Mesh(moldGeo, isCyber ? mats.cyberCyan : mats.gold);
    m.position.set(mx, 0.012, mz);
    m.rotation.y = ry;
    courtyardGroup.add(m);
  }

  // Two physical 3D stacked card decks (KHÍ VẬN & CƠ HỘI)
  const deckGeo = new RoundedBoxGeometry(1.48, 0.24, 0.98, 2, 0.035);
  const deckHaloGeo = new THREE.PlaneGeometry(2.15, 1.55);
  const deckGlowTex = createSoftGlowTexture('#ffffff');

  function createDeckStack(
    kind: 'chance' | 'community',
    anchor: { x: number; z: number; yaw: number }
  ): DeckAnimState {
    const dg = new THREE.Group();
    dg.position.set(anchor.x, 0, anchor.z);
    dg.rotation.y = anchor.yaw;

    const haloMat = new THREE.MeshBasicMaterial({
      map: deckGlowTex,
      color: isCyber
        ? kind === 'chance'
          ? 0xff2a85
          : 0x00f0ff
        : kind === 'chance'
          ? 0xff922b
          : 0x3b82f6,
      transparent: true,
      opacity: isCyber ? 0.56 : 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(deckHaloGeo, haloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.01;
    halo.renderOrder = 1;
    dg.add(halo);

    // Lower stack body
    const stack = new THREE.Mesh(deckGeo, isCyber ? mats.cyberDark : mats.parchment);
    stack.position.y = 0.12;
    stack.castShadow = true;
    stack.receiveShadow = true;
    dg.add(stack);

    // Trim stripe around the deck stack
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.035, 1.0),
      isCyber ? (kind === 'chance' ? mats.cyberPink : mats.cyberCyan) : mats.gold
    );
    stripe.position.y = 0.12;
    dg.add(stripe);

    // Glossy top card face
    const topMat = new THREE.MeshStandardMaterial({
      map: createCardBackTexture(kind, maxAnisotropy, mapId),
      roughness: 0.26,
      metalness: isCyber ? 0.24 : 0.12,
      emissive: new THREE.Color(
        isCyber
          ? kind === 'chance'
            ? 0xff2a85
            : 0x00d4ff
          : kind === 'chance'
            ? 0xff7a2f
            : 0x2563eb
      ),
      emissiveIntensity: isCyber ? 0.24 : 0.14,
    });
    const topCard = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.92), topMat);
    topCard.rotation.x = -Math.PI / 2;
    topCard.position.y = 0.244;
    topCard.receiveShadow = true;
    dg.add(topCard);

    courtyardGroup.add(dg);
    return {
      group: dg,
      haloMat,
      topMat,
      baseY: 0,
      pulse: 0,
    };
  }

  const communityDeck = createDeckStack('community', DECK_ANCHORS.community);
  const chanceDeck = createDeckStack('chance', DECK_ANCHORS.chance);

  // 5. 40 Extruded Glossy 3D Tiles
  const tilesRoot = new THREE.Group();
  tilesRoot.name = 'tiles';
  group.add(tilesRoot);

  const sideBlockGeo = new RoundedBoxGeometry(TILE_W, TILE_HEIGHT, TILE_D, 2, 0.038);
  const cornerBlockGeo = new RoundedBoxGeometry(CORNER_SIZE, TILE_HEIGHT, CORNER_SIZE, 2, 0.045);
  const colorBarGeo = new RoundedBoxGeometry(
    TILE_W - 0.05,
    COLOR_BAR_HEIGHT,
    COLOR_BAR_DEPTH - 0.03,
    1,
    0.01
  );
  const colorBarTopGeo = new THREE.PlaneGeometry(TILE_W - 0.06, COLOR_BAR_DEPTH - 0.04);
  const ownerBarGeo = new RoundedBoxGeometry(TILE_W - 0.04, 0.048, 0.16, 1, 0.014);
  const sideTopGeo = new THREE.PlaneGeometry(TILE_W - 0.025, TILE_D - 0.025);
  const cornerTopGeo = new THREE.PlaneGeometry(CORNER_SIZE - 0.025, CORNER_SIZE - 0.025);
  const sideHitGeo = new THREE.BoxGeometry(TILE_W + 0.02, 0.12, TILE_D + 0.02);
  const cornerHitGeo = new THREE.BoxGeometry(CORNER_SIZE + 0.04, 0.12, CORNER_SIZE + 0.04);

  // Shared pulsing vivid frame material for selectable tiles (airport_select / festival_select)
  // Uses NormalBlending so sky-blue (#38bdf8) & bright gold (#ffd43b) stand out clearly on bright ivory tiles!
  const selectFrameTex = createSelectFrameTexture();
  ownedTextures.push(selectFrameTex);
  const selectMat = new THREE.MeshBasicMaterial({
    map: selectFrameTex,
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0,
    blending: THREE.NormalBlending,
    depthWrite: false,
  });
  const selectBaseColor = new THREE.Color(0x0ea5e9);
  const selectPulseColor = new THREE.Color(0x7dd3fc);
  let selectHighlightCount = 0;

  const tileStates: InternalTileState[] = [];
  const tileHandles: TileMeshHandle[] = [];

  for (let i = 0; i < 40; i++) {
    const def = TILES[i];
    const layout = TILE_LAYOUTS[i];
    const isCorner = layout.side === 'corner';
    const isSideRotated = layout.side === 'top-left' || layout.side === 'bottom-right';
    const isOwnable =
      def.type === 'property' || def.type === 'railroad' || def.type === 'utility';

    const tg = new THREE.Group();
    tg.position.set(layout.x, 0, layout.z);
    tg.userData.tileIndex = i;
    tilesRoot.add(tg);

    // Extruded beveled ceramic / cyber-obsidian tile block (top surface at y = 0)
    const block = new THREE.Mesh(
      isCorner ? cornerBlockGeo : sideBlockGeo,
      isCyber ? mats.cyberTile : mats.ivory
    );
    block.position.y = -TILE_HEIGHT / 2;
    if (!isCorner && isSideRotated) {
      block.rotation.y = Math.PI / 2;
    }
    block.castShadow = true;
    block.receiveShadow = true;
    tg.add(block);

    // High-DPI textured top face (oriented upright & readable from (+1, +y, +1))
    const topTex = createTileTexture(def, {
      inwardAtBottom: layout.inwardAtBottom,
      maxAnisotropy,
      mapId,
    });
    const topMat = new THREE.MeshStandardMaterial({
      map: topTex,
      roughness: isCyber ? 0.36 : 0.58,
      metalness: isCyber ? 0.14 : 0.02,
      emissive: isCyber ? new THREE.Color(0x0b1530) : new THREE.Color(0x000000),
      emissiveIntensity: isCyber ? 0.28 : 0,
    });
    const topPlane = new THREE.Mesh(isCorner ? cornerTopGeo : sideTopGeo, topMat);
    topPlane.rotation.order = 'YXZ';
    topPlane.rotation.set(-Math.PI / 2, isCorner ? 0 : layout.labelYaw, 0);
    topPlane.position.y = 0.004;
    topPlane.receiveShadow = true;
    tg.add(topPlane);

    // Vivid glossy extruded Hasbro color bar + crisp bold street name banner atop the bar!
    let colorBarMat: THREE.MeshStandardMaterial | undefined;
    let baseBarColor: THREE.Color | undefined;
    if (def.type === 'property' && def.group) {
      baseBarColor = new THREE.Color(GROUP_COLORS[def.group]);
      colorBarMat = new THREE.MeshStandardMaterial({
        color: baseBarColor.clone(),
        roughness: isCyber ? 0.18 : 0.24,
        metalness: isCyber ? 0.2 : 0.1,
        emissive: baseBarColor.clone().multiplyScalar(isCyber ? 0.32 : 0.1),
      });
      const bar = new THREE.Mesh(colorBarGeo, colorBarMat);
      const off = TILE_D / 2 - COLOR_BAR_DEPTH / 2 - 0.01;
      bar.position.set(layout.inward.x * off, COLOR_BAR_HEIGHT / 2, layout.inward.z * off);
      if (isSideRotated) {
        bar.rotation.y = Math.PI / 2;
      }
      bar.castShadow = true;
      bar.receiveShadow = true;
      tg.add(bar);

      // Crisp high-contrast street name banner printed flush atop the raised 3D color bar
      const barTopTex = createPropertyBarTexture(def, maxAnisotropy, mapId);
      const barTopMat = new THREE.MeshStandardMaterial({
        map: barTopTex,
        roughness: isCyber ? 0.3 : 0.48,
        metalness: isCyber ? 0.1 : 0.02,
        emissive: isCyber ? baseBarColor.clone().multiplyScalar(0.18) : new THREE.Color(0x000000),
      });
      const barTop = new THREE.Mesh(colorBarTopGeo, barTopMat);
      barTop.rotation.order = 'YXZ';
      barTop.rotation.set(-Math.PI / 2, layout.labelYaw, 0);
      barTop.position.set(layout.inward.x * off, COLOR_BAR_HEIGHT + 0.003, layout.inward.z * off);
      barTop.receiveShadow = true;
      tg.add(barTop);
    }

    // Crisp physical 3D ownership ribbon bar along the outer rim (price/rent labels now render as Retina DOM overlays)
    let ownerBar: THREE.Mesh | undefined;
    let ownerBarMat: THREE.MeshStandardMaterial | undefined;
    const defaultPriceText =
      typeof def.price === 'number' ? `$${def.price.toLocaleString('en-US')}` : '';
    const defaultBaseRentText =
      def.type === 'property' && def.rents
        ? `$${def.rents[0]}`
        : def.type === 'railroad'
          ? '$25'
          : def.type === 'utility'
            ? '4×🎲'
            : defaultPriceText;

    if (isOwnable) {
      ownerBarMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.24,
        metalness: 0.2,
        emissive: 0x000000,
        emissiveIntensity: 0.36,
      });
      ownerBar = new THREE.Mesh(ownerBarGeo, ownerBarMat);
      const outOff = TILE_D / 2 - 0.085;
      ownerBar.position.set(-layout.inward.x * outOff, 0.026, -layout.inward.z * outOff);
      if (isSideRotated) {
        ownerBar.rotation.y = Math.PI / 2;
      }
      ownerBar.castShadow = true;
      ownerBar.visible = false;
      tg.add(ownerBar);
    }

    // Luminous tile highlight plate (active / selected / target)
    const highlightMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const highlightMesh = new THREE.Mesh(isCorner ? cornerTopGeo : sideTopGeo, highlightMat);
    highlightMesh.rotation.order = 'YXZ';
    highlightMesh.rotation.set(-Math.PI / 2, isCorner ? 0 : layout.labelYaw, 0);
    highlightMesh.position.y = 0.036;
    highlightMesh.visible = false;
    highlightMesh.renderOrder = 2;
    tg.add(highlightMesh);

    // Interactive selectable tile highlight frame (airport_select / festival_select)
    // Sits cleanly at y=0.056 above color bar & owner bar so every selectable tile pops at overview zoom
    const selectMesh = new THREE.Mesh(isCorner ? cornerTopGeo : sideTopGeo, selectMat);
    selectMesh.rotation.order = 'YXZ';
    selectMesh.rotation.set(-Math.PI / 2, isCorner ? 0 : layout.labelYaw, 0);
    selectMesh.position.y = 0.056;
    selectMesh.visible = false;
    selectMesh.renderOrder = 4;
    tg.add(selectMesh);

    // Attach 4 bespoke corner dioramas (GO, Prison, Airport, Festival Arena)
    if (i === 0) {
      tg.add(buildGoDiorama(mats, spinners, isCyber));
    } else if (i === 10) {
      const jailBuilt = buildJailDiorama(mats, sharedGlowTex, sharedBeamTex, isCyber);
      tg.add(jailBuilt.group);
      jailBeacons = jailBuilt.beacons;
    } else if (i === 20) {
      const airBuilt = buildAirportDiorama(mats, spinners, isCyber);
      tg.add(airBuilt.group);
      airportAnim = airBuilt.anim;
    } else if (i === 30) {
      const festBuilt = buildFestivalDiorama(mats, spinners, sharedBeamTex, isCyber);
      tg.add(festBuilt.group);
      festivalAnim = festBuilt.anim;
    }

    // Invisible raycastable hit mesh for crisp tile tapping
    const hitMesh = new THREE.Mesh(isCorner ? cornerHitGeo : sideHitGeo, mats.hitMat);
    hitMesh.position.y = 0.02;
    if (!isCorner && isSideRotated) {
      hitMesh.rotation.y = Math.PI / 2;
    }
    hitMesh.userData.tileIndex = i;
    tg.add(hitMesh);

    const handle: TileMeshHandle = { index: i, group: tg, hitMesh };
    tileHandles.push(handle);
    tileStates.push({
      handle,
      layout,
      isOwnable,
      defaultPriceText,
      defaultBaseRentText,
      shortName: def.shortName,
      colorBarMat,
      baseBarColor,
      ownerBar,
      ownerBarMat,
      ownerHex: null,
      rentText: null,
      festivalMult: 1,
      highlightMesh,
      highlightMat,
      highlightMode: 'none',
      selectMesh,
      isSelectHighlighted: false,
      dipOffset: 0,
      dipVel: 0,
    });
  }

  // 6. Distant Horizon Decor: Tropical clouds OR Distant Cyberpunk Neon Monolith Silhouettes
  if (isCyber) {
    const monoSpecs: ReadonlyArray<readonly [number, number, number, number, boolean]> = [
      [-28, -1.6, 12, 4.8, false],
      [17, -1.6, -27, 5.2, false],
      [27, -1.6, -11, 5.4, true],
      [-15, -1.6, 25, 4.6, true],
    ];
    for (const [mx, my, mz, mh, isCyan] of monoSpecs) {
      const tower = createCyberSkyscraper(
        mats,
        2.1,
        mh,
        2.1,
        isCyan ? mats.cyberCyan : mats.cyberPink,
        true
      );
      tower.position.set(mx, my, mz);
      tower.rotation.y = Math.PI / 4;
      group.add(tower);
    }
  } else {
    const cloudSphereGeo = new THREE.IcosahedronGeometry(1.0, 2);
    const cloudSpecs: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [-27, 0.5, -3, 1.75, 0.14],
      [-23, 0.3, 6, 1.5, 0.13],
      [-1, 0.8, -26, 1.9, 0.14],
      [14, 0.5, -20, 1.65, 0.16],
      [23, 0.2, -7, 1.45, 0.14],
      [-12, -0.1, 21, 1.5, 0.12],
    ];
    for (let i = 0; i < cloudSpecs.length; i++) {
      const [cx, cy, cz, sc, speed] = cloudSpecs[i];
      const cg = new THREE.Group();
      cg.position.set(cx, cy, cz);
      cg.rotation.y = Math.PI / 4;
      for (const [px, py, pz, pr] of [
        [0, 0.12, 0, 1.05],
        [-0.95, -0.08, 0.08, 0.78],
        [0.95, -0.05, -0.06, 0.82],
        [0.35, 0.38, -0.1, 0.68],
        [-0.4, 0.32, 0.12, 0.62],
      ] as const) {
        const puff = new THREE.Mesh(cloudSphereGeo, mats.cloud);
        puff.position.set(px, py, pz);
        puff.scale.set(pr * 1.15, pr * 0.62, pr * 0.85);
        cg.add(puff);
      }
      cg.scale.setScalar(sc);
      group.add(cg);
      clouds.push({
        group: cg,
        baseX: cx,
        baseZ: cz,
        speed,
        amp: 1.6 + (i % 3) * 0.6,
        phase: i * 1.25,
      });
    }
  }

  // 7. Ambient twinkling golden sparkle motes OR neon cyber data motes
  const moteCount = 60;
  const motePositions = new Float32Array(moteCount * 3);
  const moteBase = new Float32Array(moteCount * 3);
  const motePhases = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    const angle = (i / moteCount) * Math.PI * 2 + Math.random() * 0.5;
    const isCenter = i < 16;
    const radius = isCenter ? 0.6 + Math.random() * 3.1 : 6.4 + Math.random() * 5.8;
    const bx = Math.cos(angle) * radius;
    const by = 0.25 + Math.random() * 2.6;
    const bz = Math.sin(angle) * radius;
    moteBase[i * 3] = bx;
    moteBase[i * 3 + 1] = by;
    moteBase[i * 3 + 2] = bz;
    motePositions[i * 3] = bx;
    motePositions[i * 3 + 1] = by;
    motePositions[i * 3 + 2] = bz;
    motePhases[i] = Math.random() * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  const moteAttr = new THREE.BufferAttribute(motePositions, 3);
  moteGeo.setAttribute('position', moteAttr);
  const moteMat = new THREE.PointsMaterial({
    map: createStarTexture(),
    color: isCyber ? 0x38f6ff : 0xffe899,
    size: isCyber ? 0.48 : 0.42,
    sizeAttenuation: true,
    transparent: true,
    opacity: isCyber ? 0.85 : 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.renderOrder = 3;
  group.add(motes);

  // --- Public Control Methods ---

  function setTileOwner(
    index: number,
    ringHex: string | null,
    rentOrMortgaged?: string | boolean,
    festivalMult = 1
  ): void {
    const st = tileStates[normalizeTileIndex(index)];
    if (!st) return;

    st.ownerHex = ringHex || null;
    st.rentText =
      typeof rentOrMortgaged === 'string' && rentOrMortgaged.trim().length > 0
        ? rentOrMortgaged.trim()
        : null;
    st.festivalMult =
      typeof festivalMult === 'number' && festivalMult > 1
        ? Math.trunc(festivalMult)
        : 1;

    if (st.ownerBar && st.ownerBarMat) {
      if (ringHex) {
        const col = new THREE.Color(ringHex);
        st.ownerBarMat.color.copy(col);
        st.ownerBarMat.emissive.copy(col);
        st.ownerBarMat.emissiveIntensity = isCyber ? 0.72 : 0.38;
        st.ownerBar.visible = true;
      } else {
        st.ownerBar.visible = false;
      }
    }

    if (st.colorBarMat && st.baseBarColor) {
      st.colorBarMat.color.copy(st.baseBarColor);
      st.colorBarMat.emissive.copy(st.baseBarColor).multiplyScalar(isCyber ? 0.32 : 0.1);
    }
  }

  function setTileHighlight(index: number, mode: TileHighlightMode): void {
    const st = tileStates[normalizeTileIndex(index)];
    if (!st) return;
    st.highlightMode = mode;
    if (mode === 'none') {
      st.highlightMesh.visible = false;
      st.highlightMat.opacity = 0;
    } else {
      st.highlightMesh.visible = true;
      if (mode === 'active') {
        st.highlightMat.color.setHex(0xffe066);
      } else if (mode === 'selected') {
        st.highlightMat.color.setHex(0x74f2ff);
      } else {
        st.highlightMat.color.setHex(0xffb703);
      }
    }
  }

  function setTileSelectHighlight(indices: number[], colorHex = '#38bdf8'): void {
    const activeSet = new Set<number>();
    for (let k = 0; k < indices.length; k++) {
      activeSet.add(normalizeTileIndex(indices[k]));
    }
    selectHighlightCount = activeSet.size;
    if (selectHighlightCount > 0) {
      selectBaseColor.set(colorHex);
      selectPulseColor.copy(selectBaseColor).lerp(new THREE.Color(0xffffff), 0.35);
      selectMat.color.copy(selectBaseColor);
    }
    for (let i = 0; i < tileStates.length; i++) {
      const st = tileStates[i];
      const on = activeSet.has(i);
      st.isSelectHighlighted = on;
      st.selectMesh.visible = on;
    }
  }

  function setPriceDisplayMode(mode: PriceDisplayMode): void {
    priceDisplayMode = mode === 'all' ? 'all' : 'smart';
  }

  function getPriceDisplayMode(): PriceDisplayMode {
    return priceDisplayMode;
  }

  function setJailOccupied(occupied: boolean): void {
    jailOccupied = Boolean(occupied);
  }

  function triggerTileDip(index: number, strength = 1): void {
    const st = tileStates[normalizeTileIndex(index)];
    if (!st) return;
    const clamped = Math.max(0.2, Math.min(2, strength));
    st.dipVel = Math.min(st.dipVel, -1.35 * clamped);
  }

  function pulseDeck(deck: 'chance' | 'community'): void {
    const target = deck === 'chance' ? chanceDeck : communityDeck;
    target.pulse = 1.0;
  }

  function updateDeck(deck: DeckAnimState, safeDt: number, t: number, offset: number): void {
    deck.pulse = Math.max(0, deck.pulse - safeDt * 1.65);
    const idle = 0.5 + Math.sin(t * 2.4 + offset) * 0.5;
    const lift = Math.sin(deck.pulse * Math.PI) * 0.34;
    deck.group.position.y = deck.baseY + lift;
    const sc = 1 + Math.sin(deck.pulse * Math.PI) * 0.08;
    deck.group.scale.setScalar(sc);
    deck.topMat.emissiveIntensity = 0.14 + idle * 0.08 + deck.pulse * 0.65;
    deck.haloMat.opacity = 0.32 + idle * 0.18 + deck.pulse * 0.48;
  }

  function update(dt: number, t: number): void {
    const safeDt = Math.min(0.1, Math.max(0, dt));

    oceanMat.uniforms.uTime.value = t;

    // Gentle tropical breeze swaying palm crowns
    for (let i = 0; i < palmCrowns.length; i++) {
      const crown = palmCrowns[i];
      const ph = (crown.userData.swayPhase as number) || 0;
      crown.rotation.z = Math.sin(t * 1.35 + ph) * 0.065;
      crown.rotation.x = Math.cos(t * 1.05 + ph * 1.3) * 0.05;
    }

    // Corner diorama gems, radar dish & festival floor ring
    for (let i = 0; i < spinners.length; i++) {
      const sp = spinners[i];
      if (sp.userData.spinZ) {
        sp.rotation.z = -t * 1.25;
      } else {
        sp.rotation.y = t * 1.65;
      }
    }

    // Tile 10 Prison: alternating RED & BLUE police patrol beacon lights (faster & brighter when occupied!)
    if (jailBeacons) {
      const freq = jailOccupied ? 7.8 : 2.6;
      const phase = Math.sin(t * freq);
      const redAmt = Math.max(0, phase);
      const blueAmt = Math.max(0, -phase);
      const baseInt = jailOccupied ? 0.5 : 0.2;
      const peakInt = jailOccupied ? 3.2 : 1.35;

      jailBeacons.redMat.emissiveIntensity = baseInt + redAmt * peakInt;
      jailBeacons.blueMat.emissiveIntensity = baseInt + blueAmt * peakInt;

      const rHaloMat = jailBeacons.redHalo.material as THREE.SpriteMaterial;
      const bHaloMat = jailBeacons.blueHalo.material as THREE.SpriteMaterial;
      rHaloMat.opacity = (jailOccupied ? 0.25 : 0.12) + redAmt * (jailOccupied ? 0.72 : 0.38);
      bHaloMat.opacity = (jailOccupied ? 0.25 : 0.12) + blueAmt * (jailOccupied ? 0.72 : 0.38);
      const hScale = jailOccupied ? 0.72 : 0.48;
      jailBeacons.redHalo.scale.setScalar(hScale * (0.75 + redAmt * 0.45));
      jailBeacons.blueHalo.scale.setScalar(hScale * (0.75 + blueAmt * 0.45));

      const rConeMat = jailBeacons.redCone.material as THREE.MeshBasicMaterial;
      const bConeMat = jailBeacons.blueCone.material as THREE.MeshBasicMaterial;
      rConeMat.opacity = redAmt * (jailOccupied ? 0.42 : 0.16);
      bConeMat.opacity = blueAmt * (jailOccupied ? 0.42 : 0.16);
      jailBeacons.redCone.rotation.y = t * (jailOccupied ? 4.8 : 1.6);
      jailBeacons.blueCone.rotation.y = -t * (jailOccupied ? 4.8 : 1.6);
    }

    // Tile 20 Airport: sequential runway landing LEDs, subtle jet idle bob & warning strobe
    if (airportAnim) {
      for (let k = 0; k < airportAnim.ledMats.length; k++) {
        const wave = 0.5 + 0.5 * Math.sin(t * 4.5 - k * 1.05);
        airportAnim.ledMats[k].emissiveIntensity = 0.35 + wave * 1.65;
      }
      airportAnim.jetGroup.position.y = 0.18 + Math.sin(t * 2.8) * 0.015;
      airportAnim.warningMat.emissiveIntensity = Math.sin(t * 5.2) > 0.2 ? 2.2 : 0.25;
    }

    // Tile 30 Festival Arena: spinning/bobbing golden Trophy Cup & shimmering stadium floodlights
    if (festivalAnim) {
      festivalAnim.trophyGroup.rotation.y = t * 1.15;
      festivalAnim.trophyGroup.position.y = 0.32 + Math.sin(t * 2.4) * 0.045;
      festivalAnim.starGem.rotation.y = -t * 2.6;
      for (let k = 0; k < festivalAnim.floodCones.length; k++) {
        festivalAnim.floodCones[k].opacity = 0.16 + Math.sin(t * 2.2 + k * 1.4) * 0.07;
      }
    }

    // Bold pulsing selectable tiles frame overlay (airport_select sky-blue / festival_select gold)
    if (selectHighlightCount > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 5.2);
      selectMat.opacity = 0.68 + pulse * 0.28;
      selectMat.color.copy(selectBaseColor).lerp(selectPulseColor, pulse * 0.6);
    }

    // Subtle pulsing arena ring & card deck halos
    arenaGlowMat.opacity = 0.24 + Math.sin(t * 2.8) * 0.1;
    arenaGlow.rotation.z = t * 0.18;
    updateDeck(communityDeck, safeDt, t, 0);
    updateDeck(chanceDeck, safeDt, t, Math.PI);

    // Tile spring dips, highlight pulses & floating price badge bobbing
    const stiffness = 190;
    const damping = 18;
    for (let i = 0; i < tileStates.length; i++) {
      const st = tileStates[i];
      if (Math.abs(st.dipOffset) > 0.0004 || Math.abs(st.dipVel) > 0.001) {
        const accel = -st.dipOffset * stiffness - st.dipVel * damping;
        st.dipVel += accel * safeDt;
        st.dipOffset = Math.max(-0.14, Math.min(0.04, st.dipOffset + st.dipVel * safeDt));
        st.handle.group.position.y = st.dipOffset;
      } else if (st.handle.group.position.y !== 0) {
        st.dipOffset = 0;
        st.dipVel = 0;
        st.handle.group.position.y = 0;
      }

      if (st.highlightMode !== 'none') {
        const wave = 0.5 + Math.sin(t * 5.2 + i * 0.3) * 0.5;
        if (st.highlightMode === 'selected') {
          st.highlightMat.opacity = 0.34 + wave * 0.18;
        } else if (st.highlightMode === 'target') {
          st.highlightMat.opacity = 0.32 + wave * 0.26;
        } else {
          st.highlightMat.opacity = 0.18 + wave * 0.14;
        }
      }
    }

    // Lazy distant cloud drift
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.group.position.x = c.baseX + Math.sin(t * c.speed + c.phase) * c.amp;
      c.group.position.z = c.baseZ - Math.sin(t * c.speed + c.phase) * c.amp * 0.55;
    }

    // Ambient floating golden sparkle motes
    for (let i = 0; i < moteCount; i++) {
      const ph = motePhases[i];
      motePositions[i * 3] = moteBase[i * 3] + Math.sin(t * 0.7 + ph) * 0.28;
      motePositions[i * 3 + 1] = moteBase[i * 3 + 1] + Math.sin(t * 1.15 + ph * 1.7) * 0.38;
      motePositions[i * 3 + 2] = moteBase[i * 3 + 2] + Math.cos(t * 0.65 + ph * 1.2) * 0.28;
    }
    moteAttr.needsUpdate = true;
    moteMat.opacity = 0.56 + Math.sin(t * 2.2) * 0.18;
  }

  function dispose(): void {
    disposeObject3D(group);
    for (let i = 0; i < ownedTextures.length; i++) {
      ownedTextures[i].dispose();
    }
    ownedTextures.length = 0;
  }

  return {
    group,
    tiles: tileHandles,
    decks: {
      chance: chanceDeck.group,
      community: communityDeck.group,
    },
    update,
    setTileOwner,
    setTileHighlight,
    setTileSelectHighlight,
    setPriceDisplayMode,
    getPriceDisplayMode,
    setJailOccupied,
    triggerTileDip,
    pulseDeck,
    dispose,
  };
}
