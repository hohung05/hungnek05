// Shared 3D coordinate system, dimensions, and layout helpers for MochiPoly.
// Camera sits along (+d, +y, +d) looking toward (0, 0, 0) so the square board
// reads as a 45° diamond:
//   - Screen-bottom (closest): (+1, 0, +1) -> Tile 0 (GO)
//   - Screen-left:             (-1, 0, +1) -> Tile 10 (Jail)
//   - Screen-top (farthest):   (-1, 0, -1) -> Tile 20 (Airport / Sân Bay)
//   - Screen-right:            (+1, 0, -1) -> Tile 30 (Festival / Tổ Chức Giải Đấu)

export const TILE_W = 1.0;
export const TILE_D = 1.54;
export const CORNER_SIZE = 1.54;
export const TILE_HEIGHT = 0.42;
export const TILE_GAP = 0.035;
export const TILE_STEP = TILE_W + TILE_GAP;

export const COLOR_BAR_DEPTH = 0.52;
export const COLOR_BAR_HEIGHT = 0.028;

export const BOARD_SPAN = CORNER_SIZE * 2 + TILE_W * 9 + TILE_GAP * 10; // 12.43
export const BOARD_HALF = BOARD_SPAN / 2; // 6.215
export const CORNER_COORD = BOARD_HALF - CORNER_SIZE / 2; // 5.445
export const COURTYARD_SPAN = BOARD_SPAN - CORNER_SIZE * 2 - TILE_GAP * 2; // 9.28
export const RIM_OVERHANG = 0.38;

export const OCEAN_LEVEL = -1.32;
export const OCEAN_HORIZON_HEX = '#1d9cb5';
export const OCEAN_HORIZON_COLOR = 0x1d9cb5;
export const CYBER_HORIZON_HEX = '#0d0924';
export const CYBER_HORIZON_COLOR = 0x0d0924;

export const CAMERA_DEFAULTS = {
  vFov: 44,
  overviewPitch: 0.86,
  followPitch: 0.62,
  inspectPitch: 0.56,
  followZoom: 0.56,
  rollZoom: 0.84,
} as const;

export interface Vec2XZ {
  x: number;
  z: number;
}

export type TileSide =
  | 'bottom-left'
  | 'top-left'
  | 'top-right'
  | 'bottom-right'
  | 'corner';

export interface TileLayout {
  index: number;
  x: number;
  z: number;
  /** World-space extent along the X axis. */
  width: number;
  /** World-space extent along the Z axis. */
  depth: number;
  side: TileSide;
  /** Unit vector pointing inward toward (0, 0) (color bar & building edge). */
  inward: Vec2XZ;
  /** True when the upright-to-camera tile texture places its inward bar at the bottom. */
  inwardAtBottom: boolean;
  /** Y-axis yaw (radians) where local +Z faces toward (index + 1) % 40. */
  forwardYaw: number;
  /** Anchor on the inward edge where 3D houses/hotels sit. */
  buildingAnchor: Vec2XZ;
  /** Y-axis yaw (radians) keeping upright text comfortable from (+1, +y, +1). */
  labelYaw: number;
}

/** Positions of the two 3D card decks inside the center courtyard. */
export const DECK_ANCHORS = {
  community: { x: -2.42, z: -2.42, yaw: Math.PI / 4 },
  chance: { x: 2.42, z: 2.42, yaw: Math.PI / 4 },
} as const;

/** Approximate world position of the stacked bank cash piles on the left islet. */
export const BANK_ANCHOR = { x: -7.65, y: 0.35, z: 0.85 } as const;

const FIRST_SIDE_OFFSET = CORNER_COORD - CORNER_SIZE / 2 - TILE_GAP - TILE_W / 2;
const BUILDING_INWARD_OFFSET = TILE_D / 2 - COLOR_BAR_DEPTH / 2; // 0.53
const INV_SQRT2 = Math.SQRT1_2;

function buildTileLayouts(): TileLayout[] {
  const raw: Omit<TileLayout, 'forwardYaw'>[] = [];
  const c = CORNER_COORD;

  for (let i = 0; i < 40; i++) {
    if (i === 0) {
      raw.push({
        index: 0,
        x: c,
        z: c,
        width: CORNER_SIZE,
        depth: CORNER_SIZE,
        side: 'corner',
        inward: { x: -INV_SQRT2, z: -INV_SQRT2 },
        inwardAtBottom: false,
        buildingAnchor: { x: c - 0.45, z: c - 0.45 },
        labelYaw: Math.PI / 4,
      });
    } else if (i < 10) {
      const k = i - 1;
      const x = FIRST_SIDE_OFFSET - k * TILE_STEP;
      const z = c;
      raw.push({
        index: i,
        x,
        z,
        width: TILE_W,
        depth: TILE_D,
        side: 'bottom-left',
        inward: { x: 0, z: -1 },
        inwardAtBottom: false,
        buildingAnchor: { x, z: z - BUILDING_INWARD_OFFSET },
        labelYaw: 0,
      });
    } else if (i === 10) {
      raw.push({
        index: 10,
        x: -c,
        z: c,
        width: CORNER_SIZE,
        depth: CORNER_SIZE,
        side: 'corner',
        inward: { x: INV_SQRT2, z: -INV_SQRT2 },
        inwardAtBottom: false,
        buildingAnchor: { x: -c + 0.24, z: c - 0.24 },
        labelYaw: Math.PI / 4,
      });
    } else if (i < 20) {
      const k = i - 11;
      const x = -c;
      const z = FIRST_SIDE_OFFSET - k * TILE_STEP;
      raw.push({
        index: i,
        x,
        z,
        width: TILE_D,
        depth: TILE_W,
        side: 'top-left',
        inward: { x: 1, z: 0 },
        inwardAtBottom: true,
        buildingAnchor: { x: x + BUILDING_INWARD_OFFSET, z },
        labelYaw: Math.PI / 2,
      });
    } else if (i === 20) {
      raw.push({
        index: 20,
        x: -c,
        z: -c,
        width: CORNER_SIZE,
        depth: CORNER_SIZE,
        side: 'corner',
        inward: { x: INV_SQRT2, z: INV_SQRT2 },
        inwardAtBottom: false,
        buildingAnchor: { x: -c - 0.34, z: -c - 0.34 },
        labelYaw: Math.PI / 4,
      });
    } else if (i < 30) {
      const k = i - 21;
      const x = -FIRST_SIDE_OFFSET + k * TILE_STEP;
      const z = -c;
      raw.push({
        index: i,
        x,
        z,
        width: TILE_W,
        depth: TILE_D,
        side: 'top-right',
        inward: { x: 0, z: 1 },
        inwardAtBottom: true,
        buildingAnchor: { x, z: z + BUILDING_INWARD_OFFSET },
        labelYaw: 0,
      });
    } else if (i === 30) {
      raw.push({
        index: 30,
        x: c,
        z: -c,
        width: CORNER_SIZE,
        depth: CORNER_SIZE,
        side: 'corner',
        inward: { x: -INV_SQRT2, z: INV_SQRT2 },
        inwardAtBottom: false,
        buildingAnchor: { x: c + 0.34, z: -c - 0.34 },
        labelYaw: Math.PI / 4,
      });
    } else {
      const k = i - 31;
      const x = c;
      const z = -FIRST_SIDE_OFFSET + k * TILE_STEP;
      raw.push({
        index: i,
        x,
        z,
        width: TILE_D,
        depth: TILE_W,
        side: 'bottom-right',
        inward: { x: -1, z: 0 },
        inwardAtBottom: false,
        buildingAnchor: { x: x - BUILDING_INWARD_OFFSET, z },
        labelYaw: Math.PI / 2,
      });
    }
  }

  return raw.map((tile, idx) => {
    const next = raw[(idx + 1) % 40];
    return {
      ...tile,
      forwardYaw: Math.atan2(next.x - tile.x, next.z - tile.z),
    };
  });
}

export const TILE_LAYOUTS: readonly TileLayout[] = buildTileLayouts();

export function normalizeTileIndex(index: number): number {
  return ((Math.trunc(index) % 40) + 40) % 40;
}

export function getTileLayout(index: number): TileLayout {
  return TILE_LAYOUTS[normalizeTileIndex(index)];
}

// Local-offset grids (tangent, outward) for 1..6 mascots on side tiles.
// Keeps mascots cleanly on the outer walkable zone away from inward buildings.
const SIDE_SLOTS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  1: [[0, 0.22]],
  2: [
    [-0.24, 0.22],
    [0.24, 0.22],
  ],
  3: [
    [0, 0.04],
    [-0.25, 0.38],
    [0.25, 0.38],
  ],
  4: [
    [-0.24, 0.02],
    [0.24, 0.02],
    [-0.24, 0.40],
    [0.24, 0.40],
  ],
  5: [
    [-0.26, -0.02],
    [0.26, -0.02],
    [-0.30, 0.34],
    [0.0, 0.44],
    [0.30, 0.34],
  ],
  6: [
    [-0.30, 0.0],
    [0.0, 0.0],
    [0.30, 0.0],
    [-0.30, 0.40],
    [0.0, 0.40],
    [0.30, 0.40],
  ],
};

// Tile 10 (Jail): outer front-left "Just Visiting" L-lane offsets (dx, dz).
const JAIL_VISITING_SLOTS: ReadonlyArray<readonly [number, number]> = [
  [-0.44, 0.42],
  [-0.02, 0.48],
  [-0.48, 0.0],
  [0.38, 0.46],
  [-0.46, -0.38],
  [-0.24, 0.46],
];

// Tile 10 (Jail): inner-back cell cage offsets (dx, dz).
const JAIL_INMATE_SLOTS: ReadonlyArray<readonly [number, number]> = [
  [0.22, -0.22],
  [0.04, -0.28],
  [0.38, -0.14],
  [0.28, -0.40],
  [0.10, -0.06],
  [0.40, -0.34],
];

function radialOffsets(
  slot: number,
  count: number,
  radius: number,
  baseAngle = Math.PI / 4
): readonly [number, number] {
  if (count <= 1) return [0, 0];
  const angle = baseAngle + (slot / count) * Math.PI * 2;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
}

/**
 * Computes a clean non-overlapping world XZ position for a player token on a tile.
 * - Side tiles: outer walkable area away from the inward color bar & 3D buildings.
 * - Tile 10: `inJail` stands inside the inner-back jailhouse; `!inJail` on the outer rim.
 * - Corners 0 / 20 / 30: placed on the open platform clear of corner dioramas.
 */
export function getTokenSlotPosition(
  index: number,
  slot: number,
  total: number,
  inJail = false
): Vec2XZ {
  const tile = getTileLayout(index);
  const count = Math.max(1, Math.min(6, Math.trunc(total || 1)));
  const idx = ((Math.trunc(slot || 0) % count) + count) % count;

  if (tile.index === 10) {
    const list = inJail ? JAIL_INMATE_SLOTS : JAIL_VISITING_SLOTS;
    const [dx, dz] = list[idx % list.length];
    return { x: tile.x + dx, z: tile.z + dz };
  }

  if (tile.side === 'corner') {
    let cx = tile.x;
    let cz = tile.z;
    if (tile.index === 0) {
      // Slightly forward-center inside the golden GO arch
      cx += 0.14;
      cz += 0.14;
    } else if (tile.index === 20) {
      // Forward-inner boarding apron in front of the 3D Airport runway, tower & jet
      cx += 0.24;
      cz += 0.24;
    } else if (tile.index === 30) {
      // Front-inner festival plaza clear of the 3D Tournament Trophy Stage
      cx -= 0.16;
      cz += 0.16;
    }
    const radius = count <= 2 ? 0.26 : count <= 4 ? 0.32 : 0.36;
    const [ox, oz] = radialOffsets(idx, count, radius, -Math.PI / 4);
    return { x: cx + ox, z: cz + oz };
  }

  const grid = SIDE_SLOTS[count] ?? SIDE_SLOTS[6];
  const [tangentOff, outwardOff] = grid[idx % grid.length];
  const ix = tile.inward.x;
  const iz = tile.inward.z;
  const tx = -iz;
  const tz = ix;
  return {
    x: tile.x + tx * tangentOff - ix * outwardOff,
    z: tile.z + tz * tangentOff - iz * outwardOff,
  };
}

/**
 * Computes exact camera distance so the entire 45° beveled diamond board
 * fills ~96–98% of portrait width (e.g. 390×844, 375×667) and fits cleanly on landscape.
 */
export function getOverviewCameraDistance(
  aspect: number,
  vFovDeg: number,
  marginFactor = 0.94,
  pitchRad: number = CAMERA_DEFAULTS.overviewPitch
): number {
  const safeAspect = Math.max(0.32, Math.min(2.6, aspect || 0.5));
  const halfFovRad = (Math.max(20, Math.min(80, vFovDeg || CAMERA_DEFAULTS.vFov)) * Math.PI) / 360;
  const tanV = Math.tan(halfFovRad);
  const tanH = tanV * safeAspect;

  // Frame the 40-tile 3D diamond to fill ~98% of portrait width with zero corner clipping
  const effectiveHalf = BOARD_HALF + RIM_OVERHANG * 1.32;
  const diagHalf = effectiveHalf * Math.SQRT2;
  const margin = Math.max(0.86, marginFactor);

  // Horizontal fit against the left/right diamond corners (which sit on the focal depth plane).
  const distH = (diagHalf * margin) / tanH;

  // Vertical fit against the near (GO) and far (Airport tower + diorama) corners.
  const sinP = Math.sin(pitchRad);
  const cosP = Math.cos(pitchRad);
  const nearDelta = diagHalf * cosP;
  const nearDrop = diagHalf * sinP + 0.35 * cosP;
  const farRise = diagHalf * sinP + 1.45 * cosP;

  const distNear = nearDelta + (nearDrop * margin * 1.04) / tanV;
  const distFar = (farRise * margin * 1.08) / tanV - nearDelta;

  // In widescreen landscape (aspect > 1.15), add clean vertical breathing room so the top bar
  // and bottom edge never clip the near (GO) or far (Airport tower) diamond corners.
  const landscapePad = safeAspect > 1.15 ? 1.16 : 1.0;
  return Math.max(distH, distNear * landscapePad, distFar * landscapePad);
}
