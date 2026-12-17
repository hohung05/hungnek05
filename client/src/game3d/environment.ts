import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GROUP_COLORS, TILES } from '@shared/boardData.js';
import {
  BOARD_HALF,
  BOARD_SPAN,
  COLOR_BAR_DEPTH,
  COLOR_BAR_HEIGHT,
  CORNER_SIZE,
  COURTYARD_SPAN,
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
  createCardBackTexture,
  createCenterPlazaTexture,
  createMortgagedTexture,
  createRingTexture,
  createSoftGlowTexture,
  createStarTexture,
  createTileTexture,
} from './textures';
import { disposeObject3D } from './buildings';

export { OCEAN_HORIZON_COLOR, OCEAN_HORIZON_HEX } from './constants';

export type TileHighlightMode = 'none' | 'active' | 'selected' | 'target';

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
  setTileOwner(index: number, ringHex: string | null, mortgaged: boolean): void;
  setTileHighlight(index: number, mode: TileHighlightMode): void;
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
      color: 0xf6ebd4,
      roughness: 0.36,
      metalness: 0.04,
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
  };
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
  spinners: THREE.Object3D[]
): THREE.Group {
  const g = new THREE.Group();

  // Radiant low beveled golden ring pad
  const pad = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.032, 8, 28),
    mats.goldBright
  );
  pad.rotation.x = Math.PI / 2;
  pad.scale.set(1, 1, 0.45);
  pad.position.set(0.08, 0.016, 0.08);
  g.add(pad);

  // Twin slender golden archway pillars tucked cleanly along the inner-back edge
  const pillarCoords: ReadonlyArray<readonly [number, number]> = [
    [-0.64, 0.08],
    [0.08, -0.64],
  ];
  const baseGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.14, 8);
  const shaftGeo = new THREE.CylinderGeometry(0.068, 0.082, 1.02, 10);
  const capGeo = new THREE.CylinderGeometry(0.11, 0.08, 0.09, 8);

  for (const [px, pz] of pillarCoords) {
    const base = new THREE.Mesh(baseGeo, mats.gold);
    base.position.set(px, 0.07, pz);
    base.castShadow = true;
    g.add(base);

    const shaft = new THREE.Mesh(shaftGeo, mats.ivory);
    shaft.position.set(px, 0.62, pz);
    shaft.castShadow = true;
    g.add(shaft);

    const cap = new THREE.Mesh(capGeo, mats.goldBright);
    cap.position.set(px, 1.15, pz);
    g.add(cap);
  }

  // Sweeping golden archway spanning between the two pillars (rotated -45° along screen-X)
  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(0.51, 0.048, 8, 24, Math.PI),
    mats.goldBright
  );
  arch.position.set(-0.28, 1.14, -0.28);
  arch.rotation.y = Math.PI / 4;
  arch.castShadow = true;
  g.add(arch);

  // Radiant spinning golden star emblem crowning the GO arch
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), mats.lampGlow);
  gem.position.set(-0.28, 1.72, -0.28);
  gem.scale.set(0.8, 1.15, 0.8);
  g.add(gem);
  spinners.push(gem);

  return g;
}

function buildJailDiorama(
  mats: WorldMaterials,
  crownList: THREE.Object3D[]
): THREE.Group {
  const g = new THREE.Group();

  // Cute mini mossy island mound + tiny tropical palm on the outer-back corner
  const mound = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), mats.grassTop);
  mound.scale.set(1.2, 0.48, 1.2);
  mound.position.set(-0.62, 0.05, -0.62);
  mound.castShadow = true;
  g.add(mound);

  const miniPalm = createPalmTree(mats, 1.05, -0.26, -0.22, crownList);
  miniPalm.position.set(-0.64, 0.12, -0.64);
  miniPalm.scale.setScalar(0.62);
  g.add(miniPalm);

  // Cute open wooden/iron jailhouse cell frame centered at inner-back (+0.22, -0.22)
  const cell = new THREE.Group();
  cell.position.set(0.22, 0, -0.22);
  g.add(cell);

  const half = 0.41;
  const h = 0.78;
  const postGeo = new THREE.BoxGeometry(0.085, h, 0.085);
  for (const sx of [-half, half] as const) {
    for (const sz of [-half, half] as const) {
      const post = new THREE.Mesh(postGeo, mats.terracotta);
      post.position.set(sx, h / 2, sz);
      post.castShadow = true;
      cell.add(post);
    }
  }

  // Top iron perimeter lintel beams (leave center ceiling open so inmate head peeks cleanly!)
  const beamGeo = new THREE.BoxGeometry(half * 2 + 0.1, 0.07, 0.08);
  for (const sz of [-half, half] as const) {
    const b = new THREE.Mesh(beamGeo, mats.iron);
    b.position.set(0, h + 0.02, sz);
    cell.add(b);
  }
  for (const sx of [-half, half] as const) {
    const b = new THREE.Mesh(beamGeo, mats.iron);
    b.rotation.y = Math.PI / 2;
    b.position.set(sx, h + 0.02, 0);
    cell.add(b);
  }

  // Slim spaced iron bars on 3 outer/side faces (front-right facing camera stays extra crisp & airy)
  const barGeo = new THREE.CylinderGeometry(0.015, 0.015, h, 6);
  for (const off of [-0.22, 0, 0.22] as const) {
    // Back (-Z) and Left (-X)
    const b1 = new THREE.Mesh(barGeo, mats.iron);
    b1.position.set(off, h / 2, -half);
    cell.add(b1);

    const b2 = new THREE.Mesh(barGeo, mats.iron);
    b2.position.set(-half, h / 2, off);
    cell.add(b2);
  }
  // Low cute front knee-bars on +Z and +X so inmates remain unmistakably adorable & visible
  const lowBarGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.36, 6);
  for (const off of [-0.2, 0, 0.2] as const) {
    const f1 = new THREE.Mesh(lowBarGeo, mats.iron);
    f1.position.set(off, 0.18, half);
    cell.add(f1);
    const f2 = new THREE.Mesh(lowBarGeo, mats.iron);
    f2.position.set(half, 0.18, off);
    cell.add(f2);
  }

  // Small decorative golden padlock badge on top-front corner post
  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.05), mats.goldBright);
  badge.position.set(0.28, h + 0.02, half + 0.04);
  cell.add(badge);

  return g;
}

function buildFreeParkingDiorama(mats: WorldMaterials): THREE.Group {
  const g = new THREE.Group();

  // Elevated festive stage perched at outer-top (-0.34, -0.34)
  const stage = new THREE.Group();
  stage.position.set(-0.34, 0, -0.34);
  stage.rotation.y = Math.PI / 4;
  g.add(stage);

  const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.62, 0.14, 14), mats.ivory);
  deck.position.y = 0.07;
  deck.castShadow = true;
  deck.receiveShadow = true;
  stage.add(deck);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.032, 8, 24), mats.goldBright);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.14;
  stage.add(rim);

  // Two slender golden rear poles supporting a cheerful striped festival canopy
  const poleGeo = new THREE.CylinderGeometry(0.028, 0.034, 1.02, 8);
  for (const sx of [-0.36, 0.36] as const) {
    const pole = new THREE.Mesh(poleGeo, mats.goldBright);
    pole.position.set(sx, 0.62, -0.22);
    pole.castShadow = true;
    stage.add(pole);
  }

  // Alternating colored striped canopy awning dome
  const canopyGroup = new THREE.Group();
  canopyGroup.position.set(0, 1.12, -0.08);
  stage.add(canopyGroup);
  const segCount = 8;
  const canopyMats = [mats.crimson, mats.ivory, mats.teal, mats.goldBright];
  for (let i = 0; i < segCount; i++) {
    const segGeo = new THREE.ConeGeometry(
      0.56,
      0.34,
      2,
      1,
      false,
      (i / segCount) * Math.PI * 2,
      (Math.PI * 2) / segCount
    );
    const seg = new THREE.Mesh(segGeo, canopyMats[i % canopyMats.length]);
    seg.castShadow = true;
    canopyGroup.add(seg);
  }
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), mats.goldBright);
  finial.position.y = 0.22;
  canopyGroup.add(finial);

  // Cute glossy miniature 3D toy car parked proudly on the stage!
  const car = new THREE.Group();
  car.position.set(0, 0.14, 0.06);
  car.rotation.y = 0.18;
  stage.add(car);

  const chassis = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.16, 0.32, 2, 0.05), mats.crimson);
  chassis.position.y = 0.13;
  chassis.castShadow = true;
  car.add(chassis);

  const cabin = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.15, 0.26, 2, 0.05), mats.ivory);
  cabin.position.set(-0.02, 0.26, 0);
  cabin.castShadow = true;
  car.add(cabin);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.09, 0.27), mats.glass);
  windshield.position.set(-0.02, 0.255, 0);
  car.add(windshield);

  // Bumpers & glowing headlights
  for (const sx of [-0.29, 0.29] as const) {
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.3), mats.goldBright);
    bumper.position.set(sx, 0.09, 0);
    car.add(bumper);
  }
  const lightGeo = new THREE.SphereGeometry(0.036, 8, 6);
  for (const sz of [-0.09, 0.09] as const) {
    const hl = new THREE.Mesh(lightGeo, mats.lampGlow);
    hl.position.set(0.28, 0.15, sz);
    car.add(hl);
  }

  // 4 cute chunky wheels with golden hubcaps
  const wheelGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.06, 12);
  const hubGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.066, 10);
  for (const sx of [-0.16, 0.16] as const) {
    for (const sz of [-0.16, 0.16] as const) {
      const w = new THREE.Mesh(wheelGeo, mats.iron);
      w.rotation.x = Math.PI / 2;
      w.position.set(sx, 0.075, sz);
      car.add(w);
      const h = new THREE.Mesh(hubGeo, mats.goldBright);
      h.rotation.x = Math.PI / 2;
      h.position.set(sx, 0.075, sz);
      car.add(h);
    }
  }

  return g;
}

function buildGoToJailDiorama(
  mats: WorldMaterials,
  spinners: THREE.Object3D[]
): THREE.Group {
  const g = new THREE.Group();

  // Glowing rotating portal ring on the front-inner pad (-0.14, +0.14)
  const portalMat = new THREE.MeshBasicMaterial({
    map: createRingTexture('#7dd3fc'),
    color: 0xffe066,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const portal = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 1.08), portalMat);
  portal.rotation.x = -Math.PI / 2;
  portal.position.set(-0.14, 0.022, 0.14);
  portal.renderOrder = 3;
  portal.userData.spinZ = true;
  g.add(portal);
  spinners.push(portal);

  // Dramatic gleaming blue-gold constable archway on outer-right-top (+0.28, -0.28)
  const archGroup = new THREE.Group();
  archGroup.position.set(0.28, 0, -0.28);
  archGroup.rotation.y = Math.PI / 4;
  g.add(archGroup);

  const pGeo = new THREE.CylinderGeometry(0.068, 0.088, 0.96, 8);
  for (const sx of [-0.42, 0.42] as const) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.12, 8), mats.gold);
    base.position.set(sx, 0.06, 0);
    archGroup.add(base);

    const col = new THREE.Mesh(pGeo, mats.sapphire);
    col.position.set(sx, 0.56, 0);
    col.castShadow = true;
    archGroup.add(col);
  }

  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.052, 8, 22, Math.PI),
    mats.goldBright
  );
  arch.position.y = 1.04;
  arch.castShadow = true;
  archGroup.add(arch);

  const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), mats.sapphire);
  crest.position.set(0, 1.54, 0);
  crest.scale.set(0.9, 1.2, 0.9);
  archGroup.add(crest);
  spinners.push(crest);

  // Tiny charming vintage lamppost at (+0.58, +0.30)
  const lamp = new THREE.Group();
  lamp.position.set(0.58, 0, 0.34);
  g.add(lamp);
  const lPost = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.04, 0.86, 8), mats.iron);
  lPost.position.y = 0.43;
  lamp.add(lPost);
  const lGlobe = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), mats.lampGlow);
  lGlobe.position.y = 0.9;
  lamp.add(lGlobe);
  const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.08, 8), mats.iron);
  lCap.position.y = 0.99;
  lamp.add(lCap);

  return g;
}

// --- Main World Builder ---

interface InternalTileState {
  handle: TileMeshHandle;
  layout: TileLayout;
  colorBarMat?: THREE.MeshStandardMaterial;
  baseBarColor?: THREE.Color;
  ownerBar?: THREE.Mesh;
  ownerBarMat?: THREE.MeshStandardMaterial;
  mortgageMesh?: THREE.Mesh;
  highlightMesh: THREE.Mesh;
  highlightMat: THREE.MeshBasicMaterial;
  highlightMode: TileHighlightMode;
  dipOffset: number;
  dipVel: number;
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

export function createWorldEnvironment(maxAnisotropy = 4): WorldEnvironment {
  const group = new THREE.Group();
  group.name = 'world-environment';

  const mats = createWorldMaterials();
  const palmCrowns: THREE.Object3D[] = [];
  const spinners: THREE.Object3D[] = [];
  const clouds: CloudItem[] = [];

  // 1. Animated lush turquoise-teal tropical ocean
  const oceanGeo = new THREE.CircleGeometry(210, 64);
  const oceanMat = new THREE.ShaderMaterial({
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

  // 2. Floating thick beveled gold-trimmed board frame & grassy rocky island base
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
  const goldFrame = new THREE.Mesh(goldFrameGeo, mats.gold);
  // Top face including 0.08 bevel sits cleanly at y = -0.02, flush beneath tiles & courtyard.
  goldFrame.position.y = -0.1;
  goldFrame.castShadow = true;
  goldFrame.receiveShadow = true;
  islandGroup.add(goldFrame);

  // Dark bronze-mahogany apron skirt beneath gold rim
  const skirtShape = createRoundedRectShape(frameSize - 0.14, frameSize - 0.14, 0.5);
  const skirtGeo = new THREE.ExtrudeGeometry(skirtShape, {
    depth: 0.24,
    bevelEnabled: false,
  });
  skirtGeo.rotateX(Math.PI / 2);
  const skirt = new THREE.Mesh(skirtGeo, mats.bronze);
  skirt.position.y = -0.4;
  skirt.castShadow = true;
  skirt.receiveShadow = true;
  islandGroup.add(skirt);

  // Lush vibrant grassy terrace collar
  const grassShape = createRoundedRectShape(frameSize + 1.05, frameSize + 1.05, 1.15);
  const grassGeo = new THREE.ExtrudeGeometry(grassShape, {
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  grassGeo.rotateX(Math.PI / 2);
  const grassTerrace = new THREE.Mesh(grassGeo, [mats.grassTop, mats.grassSide]);
  grassTerrace.position.y = -0.58;
  grassTerrace.castShadow = true;
  grassTerrace.receiveShadow = true;
  islandGroup.add(grassTerrace);

  // Thick tapered rocky island cliff underside plunging below the ocean waterline
  const cliffShape = createRoundedRectShape(frameSize + 0.72, frameSize + 0.72, 1.25);
  const cliffGeo = new THREE.ExtrudeGeometry(cliffShape, {
    depth: 1.05,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.14,
    bevelSegments: 1,
  });
  cliffGeo.rotateX(Math.PI / 2);
  const cliff = new THREE.Mesh(cliffGeo, mats.rock);
  cliff.position.y = -0.82;
  cliff.castShadow = true;
  cliff.receiveShadow = true;
  islandGroup.add(cliff);

  // 4 gleaming corner gold bumper plates hugging the outer corners of the diamond
  const bumperGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.16, 12);
  const bOff = BOARD_HALF + 0.28;
  for (const [bx, bz] of [
    [bOff, bOff],
    [-bOff, bOff],
    [-bOff, -bOff],
    [bOff, -bOff],
  ] as const) {
    const bumper = new THREE.Mesh(bumperGeo, mats.goldBright);
    bumper.position.set(bx, -0.11, bz);
    bumper.castShadow = true;
    islandGroup.add(bumper);
  }

  // Cute decorative perimeter grass bushes & boulders hugging the island corners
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
  for (const [dx, dz, sc, bloom] of decoSpots) {
    const bush = createBushCluster(mats, sc, bloom);
    bush.position.set(dx, -0.58, dz);
    islandGroup.add(bush);
  }

  // 3. 4 Scenic Side Rock Islets (positioned in the 4 portrait-friendly diamond pockets!)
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

  // 4. Center Courtyard Plaza (ornate plum-mahogany & brushed gold mosaic)
  const courtyardGroup = new THREE.Group();
  group.add(courtyardGroup);

  const plazaTex = createCenterPlazaTexture(maxAnisotropy);
  const plazaGeo = new THREE.PlaneGeometry(COURTYARD_SPAN, COURTYARD_SPAN);
  const plazaMat = new THREE.MeshStandardMaterial({
    map: plazaTex,
    roughness: 0.84,
    metalness: 0.03,
  });
  const plaza = new THREE.Mesh(plazaGeo, plazaMat);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = -0.004;
  plaza.receiveShadow = true;
  courtyardGroup.add(plaza);

  // Raised physical 3D brushed-gold medallion rings around the center dice arena
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.5, 0.058, 10, 56),
    mats.goldBright
  );
  outerRing.rotation.x = Math.PI / 2;
  outerRing.scale.set(1, 1, 0.42);
  outerRing.position.y = 0.018;
  outerRing.receiveShadow = true;
  courtyardGroup.add(outerRing);

  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.9, 0.044, 10, 48),
    mats.gold
  );
  innerRing.rotation.x = Math.PI / 2;
  innerRing.scale.set(1, 1, 0.42);
  innerRing.position.y = 0.016;
  innerRing.receiveShadow = true;
  courtyardGroup.add(innerRing);

  // Subtle glowing pulsing concentric halo inside the dice landing arena
  const arenaGlowMat = new THREE.MeshBasicMaterial({
    map: createRingTexture('#ffd166'),
    color: 0xffe066,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const arenaGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.48, 3.48), arenaGlowMat);
  arenaGlow.rotation.x = -Math.PI / 2;
  arenaGlow.position.y = 0.012;
  arenaGlow.renderOrder = 1;
  courtyardGroup.add(arenaGlow);

  // Brushed-gold inset perimeter molding lining the 4 courtyard walls
  const moldLen = COURTYARD_SPAN + 0.08;
  const moldGeo = new THREE.BoxGeometry(moldLen, 0.048, 0.09);
  const moldOff = COURTYARD_SPAN / 2;
  for (const [mx, mz, ry] of [
    [0, -moldOff, 0],
    [0, moldOff, 0],
    [-moldOff, 0, Math.PI / 2],
    [moldOff, 0, Math.PI / 2],
  ] as const) {
    const m = new THREE.Mesh(moldGeo, mats.gold);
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
      color: kind === 'chance' ? 0xff922b : 0x3b82f6,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(deckHaloGeo, haloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.01;
    halo.renderOrder = 1;
    dg.add(halo);

    // Lower stack body
    const stack = new THREE.Mesh(deckGeo, mats.parchment);
    stack.position.y = 0.12;
    stack.castShadow = true;
    stack.receiveShadow = true;
    dg.add(stack);

    // Gold-edge trim stripe around the deck stack
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.035, 1.0), mats.gold);
    stripe.position.y = 0.12;
    dg.add(stripe);

    // Glossy top card face (slightly playfully tilted)
    const topMat = new THREE.MeshStandardMaterial({
      map: createCardBackTexture(kind, maxAnisotropy),
      roughness: 0.26,
      metalness: 0.12,
      emissive: new THREE.Color(kind === 'chance' ? 0xff7a2f : 0x2563eb),
      emissiveIntensity: 0.14,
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
  const ownerBarGeo = new RoundedBoxGeometry(TILE_W - 0.04, 0.048, 0.16, 1, 0.014);
  const sideTopGeo = new THREE.PlaneGeometry(TILE_W - 0.025, TILE_D - 0.025);
  const cornerTopGeo = new THREE.PlaneGeometry(CORNER_SIZE - 0.025, CORNER_SIZE - 0.025);
  const sideHitGeo = new THREE.BoxGeometry(TILE_W + 0.02, 0.12, TILE_D + 0.02);
  const cornerHitGeo = new THREE.BoxGeometry(CORNER_SIZE + 0.04, 0.12, CORNER_SIZE + 0.04);

  const mortgagedTex = createMortgagedTexture(Math.min(4, maxAnisotropy));
  const mortgagedMat = new THREE.MeshBasicMaterial({
    map: mortgagedTex,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });

  const tileStates: InternalTileState[] = [];
  const tileHandles: TileMeshHandle[] = [];

  for (let i = 0; i < 40; i++) {
    const def = TILES[i];
    const layout = TILE_LAYOUTS[i];
    const isCorner = layout.side === 'corner';
    const isSideRotated = layout.side === 'top-left' || layout.side === 'bottom-right';

    const tg = new THREE.Group();
    tg.position.set(layout.x, 0, layout.z);
    tg.userData.tileIndex = i;
    tilesRoot.add(tg);

    // Extruded beveled ceramic tile block (top surface at y = 0)
    const block = new THREE.Mesh(isCorner ? cornerBlockGeo : sideBlockGeo, mats.ivory);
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
    });
    const topMat = new THREE.MeshStandardMaterial({
      map: topTex,
      roughness: 0.3,
      metalness: 0.04,
    });
    const topPlane = new THREE.Mesh(isCorner ? cornerTopGeo : sideTopGeo, topMat);
    topPlane.rotation.order = 'YXZ';
    topPlane.rotation.set(-Math.PI / 2, isCorner ? 0 : layout.labelYaw, 0);
    topPlane.position.y = 0.004;
    topPlane.receiveShadow = true;
    tg.add(topPlane);

    // Vivid glossy extruded Hasbro color stripe on the inward edge (properties)
    let colorBarMat: THREE.MeshStandardMaterial | undefined;
    let baseBarColor: THREE.Color | undefined;
    if (def.type === 'property' && def.group) {
      baseBarColor = new THREE.Color(GROUP_COLORS[def.group]);
      colorBarMat = new THREE.MeshStandardMaterial({
        color: baseBarColor.clone(),
        roughness: 0.24,
        metalness: 0.1,
        emissive: baseBarColor.clone().multiplyScalar(0.1),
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
    }

    // Crisp ownership ribbon bar along the outer edge + subtle mortgaged overlay (ownable tiles)
    let ownerBar: THREE.Mesh | undefined;
    let ownerBarMat: THREE.MeshStandardMaterial | undefined;
    let mortgageMesh: THREE.Mesh | undefined;
    if (def.type === 'property' || def.type === 'railroad' || def.type === 'utility') {
      ownerBarMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.22,
        metalness: 0.22,
        emissive: 0x000000,
        emissiveIntensity: 0.35,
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

      mortgageMesh = new THREE.Mesh(sideTopGeo, mortgagedMat);
      mortgageMesh.rotation.order = 'YXZ';
      mortgageMesh.rotation.set(-Math.PI / 2, layout.labelYaw, 0);
      mortgageMesh.position.y = 0.032;
      mortgageMesh.visible = false;
      mortgageMesh.renderOrder = 2;
      tg.add(mortgageMesh);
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

    // Attach 4 bespoke corner dioramas
    if (i === 0) {
      tg.add(buildGoDiorama(mats, spinners));
    } else if (i === 10) {
      tg.add(buildJailDiorama(mats, palmCrowns));
    } else if (i === 20) {
      tg.add(buildFreeParkingDiorama(mats));
    } else if (i === 30) {
      tg.add(buildGoToJailDiorama(mats, spinners));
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
      colorBarMat,
      baseBarColor,
      ownerBar,
      ownerBarMat,
      mortgageMesh,
      highlightMesh,
      highlightMat,
      highlightMode: 'none',
      dipOffset: 0,
      dipVel: 0,
    });
  }

  // 6. Gentle floating stylized clouds around the distant horizon (clear of +X/+Z camera ray and -X/-Z center plaque corridor)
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

  // 7. Ambient twinkling golden sparkle motes drifting lazily around the island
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
    color: 0xffe899,
    size: 0.42,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.72,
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
    mortgaged: boolean
  ): void {
    const st = tileStates[normalizeTileIndex(index)];
    if (!st) return;

    if (st.ownerBar && st.ownerBarMat) {
      if (ringHex) {
        const col = new THREE.Color(ringHex);
        st.ownerBarMat.color.copy(col);
        st.ownerBarMat.emissive.copy(col);
        st.ownerBarMat.emissiveIntensity = mortgaged ? 0.08 : 0.36;
        st.ownerBar.visible = true;
      } else {
        st.ownerBar.visible = false;
      }
    }

    if (st.mortgageMesh) {
      st.mortgageMesh.visible = Boolean(mortgaged && ringHex);
    }

    if (st.colorBarMat && st.baseBarColor) {
      if (mortgaged) {
        st.colorBarMat.color.copy(st.baseBarColor).multiplyScalar(0.5);
        st.colorBarMat.emissive.setHex(0x000000);
      } else {
        st.colorBarMat.color.copy(st.baseBarColor);
        st.colorBarMat.emissive.copy(st.baseBarColor).multiplyScalar(0.1);
      }
    }
  }

  function setTileHighlight(index: number, mode: TileHighlightMode): void {
    const st = tileStates[normalizeTileIndex(index)];
    if (!st) return;
    st.highlightMode = mode;
    if (mode === 'none') {
      st.highlightMesh.visible = false;
      st.highlightMat.opacity = 0;
      return;
    }
    st.highlightMesh.visible = true;
    if (mode === 'active') {
      st.highlightMat.color.setHex(0xffe066);
    } else if (mode === 'selected') {
      st.highlightMat.color.setHex(0x74f2ff);
    } else {
      st.highlightMat.color.setHex(0xffb703);
    }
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

    // Corner diorama gems & portal ring
    for (let i = 0; i < spinners.length; i++) {
      const sp = spinners[i];
      if (sp.userData.spinZ) {
        sp.rotation.z = -t * 1.25;
      } else {
        sp.rotation.y = t * 1.85;
      }
    }

    // Subtle pulsing arena ring & card deck halos
    arenaGlowMat.opacity = 0.24 + Math.sin(t * 2.8) * 0.1;
    arenaGlow.rotation.z = t * 0.18;
    updateDeck(communityDeck, safeDt, t, 0);
    updateDeck(chanceDeck, safeDt, t, Math.PI);

    // Tile spring dips & highlight pulses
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
    triggerTileDip,
    pulseDeck,
    dispose,
  };
}
