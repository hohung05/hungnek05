import * as THREE from 'three';
import { getRingColor } from '@shared/cosmetics.js';
import type { PlayerState, PropertyState } from '@shared/types';
import { COLOR_BAR_HEIGHT, getTileLayout } from './constants';
import { createRingTexture } from './textures';

export type BuildingLevel = 1 | 2 | 3 | 4 | 5;

export interface BuildingManagerOptions {
  onPop?: (tileIndex: number, isHotel: boolean) => void;
}

export interface BuildingManager {
  group: THREE.Group;
  sync(
    properties: Record<number, PropertyState>,
    players: ReadonlyArray<PlayerState>
  ): void;
  setOnPop(cb?: (tileIndex: number, isHotel: boolean) => void): void;
  update(dt: number, t: number): void;
  dispose(): void;
}

function markShared<T extends { userData: Record<string, unknown> }>(obj: T): T {
  obj.userData.shared = true;
  return obj;
}

/**
 * Safely disposes geometries and materials inside an Object3D subtree while
 * preserving resources tagged `userData.shared === true` (e.g. pooled meshes
 * and cached CanvasTextures from `textures.ts`).
 */
export function disposeObject3D(root: THREE.Object3D): void {
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();
  root.traverse((node) => {
    const obj = node as THREE.Mesh & THREE.Line & THREE.Points & THREE.Sprite;
    if (obj.geometry && !obj.geometry.userData?.shared && !seenGeo.has(obj.geometry)) {
      seenGeo.add(obj.geometry);
      obj.geometry.dispose();
    }
    const mat = obj.material;
    if (!mat) return;
    const mats = Array.isArray(mat) ? mat : [mat];
    for (const m of mats) {
      if (m && !m.userData?.shared && !seenMat.has(m)) {
        seenMat.add(m);
        m.dispose();
      }
    }
  });
}

// --- Lazy shared geometry/material pool for crisp, low-memory 3D buildings ---

interface BuildingPool {
  unitBox: THREE.BoxGeometry;
  unitCyl: THREE.CylinderGeometry;
  roofPrism: THREE.ExtrudeGeometry;
  hotelPyramid: THREE.ConeGeometry;
  starOcta: THREE.OctahedronGeometry;
  auraPlane: THREE.PlaneGeometry;
  matCream: THREE.MeshStandardMaterial;
  matWarmWall: THREE.MeshStandardMaterial;
  matStone: THREE.MeshStandardMaterial;
  matWood: THREE.MeshStandardMaterial;
  matBrick: THREE.MeshStandardMaterial;
  matRoofEmerald: THREE.MeshStandardMaterial;
  matRoofMint: THREE.MeshStandardMaterial;
  matRoofJade: THREE.MeshStandardMaterial;
  matHotelRed: THREE.MeshStandardMaterial;
  matHotelDeep: THREE.MeshStandardMaterial;
  matGold: THREE.MeshStandardMaterial;
  matGoldStar: THREE.MeshStandardMaterial;
  matWindow: THREE.MeshStandardMaterial;
  matPole: THREE.MeshStandardMaterial;
  matAura: THREE.MeshBasicMaterial;
}

let pool: BuildingPool | null = null;

function createGableRoofGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.56, 0);
  shape.lineTo(0.56, 0);
  shape.lineTo(0, 0.42);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.12,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.56);
  geo.computeVertexNormals();
  return markShared(geo);
}

function getPool(): BuildingPool {
  if (pool) return pool;
  pool = {
    unitBox: markShared(new THREE.BoxGeometry(1, 1, 1)),
    unitCyl: markShared(new THREE.CylinderGeometry(1, 1, 1, 10)),
    roofPrism: createGableRoofGeometry(),
    hotelPyramid: markShared(new THREE.ConeGeometry(0.72, 0.52, 4)),
    starOcta: markShared(new THREE.OctahedronGeometry(0.085, 0)),
    auraPlane: markShared(new THREE.PlaneGeometry(0.96, 0.96)),
    matCream: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xfffdf5,
        roughness: 0.34,
        metalness: 0.03,
        emissive: 0xfff8e6,
        emissiveIntensity: 0.05,
      })
    ),
    matWarmWall: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xfbf0da,
        roughness: 0.38,
        metalness: 0.03,
        emissive: 0xf5e2bc,
        emissiveIntensity: 0.04,
      })
    ),
    matStone: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xd9cdb8,
        roughness: 0.65,
        metalness: 0.05,
      })
    ),
    matWood: markShared(
      new THREE.MeshStandardMaterial({
        color: 0x7c4a27,
        roughness: 0.58,
        metalness: 0.04,
      })
    ),
    matBrick: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xc2543a,
        roughness: 0.64,
        metalness: 0.02,
      })
    ),
    matRoofEmerald: markShared(
      new THREE.MeshStandardMaterial({
        color: 0x16c762,
        roughness: 0.24,
        metalness: 0.1,
        emissive: 0x0a592b,
        emissiveIntensity: 0.16,
      })
    ),
    matRoofMint: markShared(
      new THREE.MeshStandardMaterial({
        color: 0x24de75,
        roughness: 0.24,
        metalness: 0.1,
        emissive: 0x0e6e38,
        emissiveIntensity: 0.15,
      })
    ),
    matRoofJade: markShared(
      new THREE.MeshStandardMaterial({
        color: 0x10a651,
        roughness: 0.26,
        metalness: 0.12,
        emissive: 0x084a24,
        emissiveIntensity: 0.15,
      })
    ),
    matHotelRed: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xe61c34,
        roughness: 0.22,
        metalness: 0.16,
        emissive: 0x5c0814,
        emissiveIntensity: 0.2,
      })
    ),
    matHotelDeep: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xa81022,
        roughness: 0.26,
        metalness: 0.18,
        emissive: 0x3b040c,
        emissiveIntensity: 0.16,
      })
    ),
    matGold: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xffd659,
        roughness: 0.2,
        metalness: 0.8,
        emissive: 0x855200,
        emissiveIntensity: 0.24,
      })
    ),
    matGoldStar: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xfff5bd,
        roughness: 0.15,
        metalness: 0.6,
        emissive: 0xffc824,
        emissiveIntensity: 1.05,
      })
    ),
    matWindow: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xfff6bf,
        roughness: 0.15,
        metalness: 0.1,
        emissive: 0xffc436,
        emissiveIntensity: 1.25,
      })
    ),
    matPole: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xf4d58d,
        roughness: 0.3,
        metalness: 0.75,
      })
    ),
    matAura: markShared(
      new THREE.MeshBasicMaterial({
        map: createRingTexture('#ffd166'),
        color: 0xffe066,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    ),
  };
  return pool;
}

function addBox(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  castShadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function buildCottage(
  p: BuildingPool,
  w: number,
  h: number,
  d: number,
  wallMat: THREE.Material,
  roofMat: THREE.Material,
  ownerMat: THREE.Material,
  options: { stories?: number; withFlag?: boolean; withChimney?: boolean } = {}
): THREE.Group {
  const g = new THREE.Group();
  const stories = options.stories ?? 1;

  // Stone base plinth
  const plinthH = 0.032;
  addBox(g, p.unitBox, p.matStone, w + 0.025, plinthH, d + 0.025, 0, plinthH / 2, 0, true);

  // Main stucco walls
  const bodyY = plinthH + h / 2;
  addBox(g, p.unitBox, wallMat, w, h, d, 0, bodyY, 0, true);

  // Crisp owner-colored trim awning band at base + bright white roof fascia trim
  addBox(g, p.unitBox, ownerMat, w + 0.016, 0.028, d + 0.016, 0, plinthH + 0.02, 0, false);
  addBox(g, p.unitBox, p.matCream, w + 0.028, 0.022, d + 0.028, 0, plinthH + h - 0.004, 0, false);

  // Pitched gable roof
  const roof = new THREE.Mesh(p.roofPrism, roofMat);
  roof.scale.set(w * 1.04, Math.max(0.26, w * 0.98), d * 1.04);
  roof.position.set(0, plinthH + h, 0);
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  // Little brick chimney
  if (options.withChimney !== false) {
    addBox(
      g,
      p.unitBox,
      p.matBrick,
      w * 0.18,
      Math.max(0.08, w * 0.28),
      w * 0.18,
      w * 0.24,
      plinthH + h + w * 0.22,
      -d * 0.18,
      true
    );
  }

  // Front & back glowing windows + wooden door so every board side reads cleanly
  for (const side of [-1, 1] as const) {
    const zFace = side * (d / 2 + 0.004);
    const doorW = w * 0.24;
    const doorH = Math.min(0.09, h * (stories === 1 ? 0.56 : 0.34));
    addBox(g, p.unitBox, p.matWood, doorW, doorH, 0.01, 0, plinthH + doorH / 2 + 0.01, zFace, false);

    const winW = w * 0.2;
    const winH = Math.min(0.062, h * (stories === 1 ? 0.32 : 0.2));
    for (let s = 0; s < stories; s++) {
      const wy =
        stories === 1
          ? plinthH + h * 0.62
          : plinthH + h * (0.28 + s * (0.5 / Math.max(1, stories - 1)));
      addBox(g, p.unitBox, p.matWindow, winW, winH, 0.01, -w * 0.28, wy, zFace, false);
      addBox(g, p.unitBox, p.matWindow, winW, winH, 0.01, w * 0.28, wy, zFace, false);
      if (s > 0) {
        addBox(g, p.unitBox, p.matWindow, winW, winH, 0.01, 0, wy, zFace, false);
      }
    }
  }

  // Tiny owner-colored pennant flag on top ridge
  if (options.withFlag) {
    const ridgeY = plinthH + h + Math.max(0.24, w * 0.92) * 0.42;
    const poleH = 0.14;
    const pole = new THREE.Mesh(p.unitCyl, p.matPole);
    pole.scale.set(0.009, poleH, 0.009);
    pole.position.set(0, ridgeY + poleH / 2 - 0.01, 0);
    g.add(pole);
    addBox(g, p.unitBox, ownerMat, 0.095, 0.052, 0.012, 0.048, ridgeY + poleH - 0.032, 0, false);
  }

  return g;
}

function buildHotel(p: BuildingPool, ownerMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();

  // Rotating golden aura ring resting cleanly on the color bar
  const aura = new THREE.Mesh(p.auraPlane, p.matAura);
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = 0.014;
  aura.userData.spinAura = true;
  aura.userData.spinZ = true;
  aura.renderOrder = 3;
  g.add(aura);

  // Inner spinning diamond accent ring
  const auraInner = new THREE.Mesh(p.unitBox, p.matGold);
  auraInner.scale.set(0.46, 0.012, 0.46);
  auraInner.rotation.y = Math.PI / 4;
  auraInner.position.y = 0.01;
  auraInner.userData.spinAura = true;
  g.add(auraInner);

  // Stepped marble + owner-colored luxury plinth
  addBox(g, p.unitBox, p.matCream, 0.78, 0.05, 0.36, 0, 0.025, 0, true);
  addBox(g, p.unitBox, ownerMat, 0.74, 0.028, 0.34, 0, 0.064, 0, true);

  // Wide crimson lower wings
  addBox(g, p.unitBox, p.matHotelRed, 0.72, 0.28, 0.31, 0, 0.215, 0, true);
  addBox(g, p.unitBox, p.matGold, 0.745, 0.028, 0.335, 0, 0.365, 0, true);

  // Side parapet trims
  addBox(g, p.unitBox, p.matHotelDeep, 0.7, 0.032, 0.28, 0, 0.39, 0, true);

  // Tall central luxury tower
  addBox(g, p.unitBox, p.matHotelRed, 0.4, 0.28, 0.28, 0, 0.535, 0, true);
  addBox(g, p.unitBox, p.matGold, 0.43, 0.028, 0.31, 0, 0.685, 0, true);

  // Four gleaming golden corner pilasters on central tower
  for (const sx of [-0.195, 0.195] as const) {
    for (const sz of [-0.135, 0.135] as const) {
      addBox(g, p.unitBox, p.matGold, 0.028, 0.28, 0.028, sx, 0.535, sz, false);
    }
  }

  // Glowing golden window grids (front & back so both near & far sides shine)
  for (const side of [-1, 1] as const) {
    const zWing = side * 0.159;
    // Lower wing windows (2 rows × 6 cols)
    for (const rowY of [0.16, 0.27] as const) {
      for (const colX of [-0.28, -0.17, 0.17, 0.28] as const) {
        addBox(g, p.unitBox, p.matWindow, 0.062, 0.058, 0.01, colX, rowY, zWing, false);
      }
    }
    // Grand entrance awning & glowing lobby arch
    addBox(g, p.unitBox, p.matWindow, 0.14, 0.11, 0.012, 0, 0.135, zWing + side * 0.002, false);
    addBox(g, p.unitBox, p.matGold, 0.19, 0.024, 0.055, 0, 0.2, zWing + side * 0.022, false);
    addBox(g, p.unitBox, p.matWindow, 0.12, 0.06, 0.01, 0, 0.28, zWing, false);

    // Upper tower windows (2 rows × 3 cols)
    const zTower = side * 0.144;
    for (const rowY of [0.48, 0.59] as const) {
      for (const colX of [-0.11, 0, 0.11] as const) {
        addBox(g, p.unitBox, p.matWindow, 0.058, 0.06, 0.01, colX, rowY, zTower, false);
      }
    }
  }

  // Stepped mansard/pyramid royal roof
  const roof = new THREE.Mesh(p.hotelPyramid, p.matHotelDeep);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(0.42, 0.34, 0.31);
  roof.position.y = 0.785;
  roof.castShadow = true;
  g.add(roof);

  // Golden crown cap & radiant star spire
  const cap = new THREE.Mesh(p.unitCyl, p.matGold);
  cap.scale.set(0.055, 0.036, 0.055);
  cap.position.y = 0.875;
  g.add(cap);

  const spire = new THREE.Mesh(p.unitCyl, p.matGold);
  spire.scale.set(0.014, 0.11, 0.014);
  spire.position.y = 0.94;
  g.add(spire);

  const star = new THREE.Mesh(p.starOcta, p.matGoldStar);
  star.position.y = 1.04;
  star.scale.set(0.95, 1.38, 0.95);
  star.userData.spinAura = true;
  g.add(star);

  return g;
}

/**
 * Builds a stylized 3D house cluster (1–4) or luxury hotel (5) centered at (0,0,0).
 */
export function createBuildingGroup(
  level: BuildingLevel,
  ownerHex: string
): THREE.Group {
  const p = getPool();
  const root = new THREE.Group();
  root.userData.buildingLevel = level;

  const ownerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(ownerHex || '#ffb703'),
    roughness: 0.3,
    metalness: 0.18,
    emissive: new THREE.Color(ownerHex || '#ffb703'),
    emissiveIntensity: 0.16,
  });

  if (level === 1) {
    const c = buildCottage(p, 0.34, 0.24, 0.29, p.matCream, p.matRoofEmerald, ownerMat, {
      stories: 1,
      withFlag: true,
    });
    root.add(c);
  } else if (level === 2) {
    const c1 = buildCottage(p, 0.28, 0.23, 0.26, p.matCream, p.matRoofEmerald, ownerMat, {
      stories: 1,
      withFlag: true,
    });
    c1.position.x = -0.2;
    const c2 = buildCottage(p, 0.28, 0.27, 0.26, p.matWarmWall, p.matRoofMint, ownerMat, {
      stories: 1,
      withFlag: false,
    });
    c2.position.x = 0.2;
    root.add(c1, c2);
  } else if (level === 3) {
    const c1 = buildCottage(p, 0.235, 0.23, 0.25, p.matCream, p.matRoofJade, ownerMat, {
      stories: 1,
      withChimney: false,
    });
    c1.position.x = -0.28;
    const c2 = buildCottage(p, 0.27, 0.34, 0.28, p.matCream, p.matRoofEmerald, ownerMat, {
      stories: 2,
      withFlag: true,
    });
    c2.position.x = 0;
    const c3 = buildCottage(p, 0.235, 0.25, 0.25, p.matWarmWall, p.matRoofMint, ownerMat, {
      stories: 1,
      withChimney: false,
    });
    c3.position.x = 0.28;
    root.add(c1, c2, c3);
  } else if (level === 4) {
    const specs = [
      { x: -0.33, h: 0.26, stories: 1, roof: p.matRoofJade, wall: p.matWarmWall, flag: false },
      { x: -0.11, h: 0.37, stories: 2, roof: p.matRoofEmerald, wall: p.matCream, flag: true },
      { x: 0.11, h: 0.33, stories: 2, roof: p.matRoofMint, wall: p.matCream, flag: false },
      { x: 0.33, h: 0.24, stories: 1, roof: p.matRoofJade, wall: p.matWarmWall, flag: false },
    ] as const;
    for (const s of specs) {
      const c = buildCottage(p, 0.205, s.h, 0.26, s.wall, s.roof, ownerMat, {
        stories: s.stories,
        withFlag: s.flag,
        withChimney: s.stories === 2,
      });
      c.position.x = s.x;
      root.add(c);
    }
  } else {
    const hotel = buildHotel(p, ownerMat);
    hotel.scale.setScalar(1.06);
    root.add(hotel);
  }

  return root;
}

function easeOutBack(u: number): number {
  const c1 = 2.05;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
}

interface BuildingSlot {
  tileIndex: number;
  level: BuildingLevel;
  ownerHex: string;
  mesh: THREE.Group;
  popAge: number;
  popDuration: number;
  spinners: THREE.Object3D[];
}

export function createBuildingManager(
  opts: BuildingManagerOptions = {}
): BuildingManager {
  const group = new THREE.Group();
  group.name = 'buildings';

  const slots = new Map<number, BuildingSlot>();
  let onPop = opts.onPop;
  let initialized = false;

  function removeSlot(tileIndex: number): void {
    const existing = slots.get(tileIndex);
    if (!existing) return;
    group.remove(existing.mesh);
    disposeObject3D(existing.mesh);
    slots.delete(tileIndex);
  }

  function sync(
    properties: Record<number, PropertyState>,
    players: ReadonlyArray<PlayerState>
  ): void {
    const colorByPlayer = new Map<string, string>();
    for (const player of players) {
      colorByPlayer.set(player.id, getRingColor(player.avatar?.ringColor).hex);
    }

    const activeIndices = new Set<number>();

    for (let i = 0; i < 40; i++) {
      const prop = properties[i];
      if (!prop || !prop.ownerId || prop.houses <= 0) continue;

      const level = Math.max(1, Math.min(5, Math.trunc(prop.houses))) as BuildingLevel;
      const ownerHex = colorByPlayer.get(prop.ownerId) ?? '#ffb703';
      activeIndices.add(i);

      const prev = slots.get(i);
      if (prev && prev.level === level && prev.ownerHex === ownerHex) {
        continue;
      }

      const prevLevel = prev?.level ?? 0;
      removeSlot(i);

      const layout = getTileLayout(i);
      const mesh = createBuildingGroup(level, ownerHex);
      mesh.position.set(layout.buildingAnchor.x, COLOR_BAR_HEIGHT, layout.buildingAnchor.z);
      // Local +Z faces outward from center so width (+X) aligns along tile edge.
      mesh.rotation.y = Math.atan2(-layout.inward.x, -layout.inward.z);

      const shouldPop = initialized && level > prevLevel;
      if (shouldPop) {
        mesh.scale.setScalar(0.01);
      }

      const spinners: THREE.Object3D[] = [];
      mesh.traverse((child) => {
        if (child.userData.spinAura) spinners.push(child);
      });

      group.add(mesh);
      slots.set(i, {
        tileIndex: i,
        level,
        ownerHex,
        mesh,
        popAge: shouldPop ? 0 : 1,
        popDuration: level === 5 ? 0.52 : 0.4,
        spinners,
      });

      if (shouldPop) {
        onPop?.(i, level === 5);
      }
    }

    for (const tileIndex of Array.from(slots.keys())) {
      if (!activeIndices.has(tileIndex)) {
        removeSlot(tileIndex);
      }
    }

    initialized = true;
  }

  function update(dt: number, t: number): void {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    for (const slot of slots.values()) {
      if (slot.popAge < slot.popDuration) {
        slot.popAge = Math.min(slot.popDuration, slot.popAge + safeDt);
        const u = slot.popAge / slot.popDuration;
        const s = Math.max(0.01, easeOutBack(u));
        const squashX = u < 0.7 ? 1 + (1 - u) * 0.14 : 1;
        slot.mesh.scale.set(s * squashX, s, s * squashX);
      } else if (slot.mesh.scale.y !== 1) {
        slot.mesh.scale.set(1, 1, 1);
      }

      if (slot.spinners.length > 0) {
        for (let k = 0; k < slot.spinners.length; k++) {
          const sp = slot.spinners[k];
          if (sp.userData.spinZ) {
            sp.rotation.z = t * 1.1;
          } else {
            sp.rotation.y = t * (k === 1 ? -0.9 : 2.2);
          }
        }
      }
    }
  }

  function dispose(): void {
    for (const tileIndex of Array.from(slots.keys())) {
      removeSlot(tileIndex);
    }
  }

  return {
    group,
    sync,
    setOnPop(cb) {
      onPop = cb;
    },
    update,
    dispose,
  };
}
