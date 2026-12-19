import * as THREE from 'three';
import { getRingColor } from '@shared/cosmetics.js';
import type { MapId, PlayerState, PropertyState } from '@shared/types';
import { COLOR_BAR_HEIGHT, getTileLayout } from './constants';
import { createRingTexture } from './textures';

export type BuildingLevel = 1 | 2 | 3 | 4 | 5;

export interface BuildingManagerOptions {
  mapId?: MapId;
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
  auraRingTex: THREE.CanvasTexture;
  matCream: THREE.MeshStandardMaterial;
  matWarmWall: THREE.MeshStandardMaterial;
  matStone: THREE.MeshStandardMaterial;
  matGold: THREE.MeshStandardMaterial;
  matGoldStar: THREE.MeshStandardMaterial;
  matWindow: THREE.MeshStandardMaterial;
  matPole: THREE.MeshStandardMaterial;
  matCyberWall: THREE.MeshStandardMaterial;
  matCyberDark: THREE.MeshStandardMaterial;
  matCyberWindow: THREE.MeshStandardMaterial;
  matCyberCyan: THREE.MeshStandardMaterial;
}

interface OwnerBuildingMaterials {
  roofMain: THREE.MeshStandardMaterial;
  roofHighlight: THREE.MeshStandardMaterial;
  roofDeep: THREE.MeshStandardMaterial;
  hotelFacade: THREE.MeshStandardMaterial;
  hotelAura: THREE.MeshBasicMaterial;
}

let pool: BuildingPool | null = null;

function createGableRoofGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.56, 0);
  shape.lineTo(0.56, 0);
  shape.lineTo(0, 0.44);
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
    hotelPyramid: markShared(new THREE.ConeGeometry(0.72, 0.54, 4)),
    starOcta: markShared(new THREE.OctahedronGeometry(0.088, 0)),
    auraPlane: markShared(new THREE.PlaneGeometry(0.98, 0.98)),
    auraRingTex: createRingTexture('#ffffff'),
    matCream: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xfff9ee,
        roughness: 0.34,
        metalness: 0.03,
        emissive: 0xfff5e0,
        emissiveIntensity: 0.06,
      })
    ),
    matWarmWall: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xfaf0dd,
        roughness: 0.38,
        metalness: 0.03,
        emissive: 0xf5e5c4,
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
    matGold: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xffd659,
        roughness: 0.18,
        metalness: 0.82,
        emissive: 0x8a5400,
        emissiveIntensity: 0.26,
      })
    ),
    matGoldStar: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xfff5bd,
        roughness: 0.14,
        metalness: 0.6,
        emissive: 0xffc824,
        emissiveIntensity: 1.1,
      })
    ),
    matWindow: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xfff6bf,
        roughness: 0.15,
        metalness: 0.1,
        emissive: 0xffc436,
        emissiveIntensity: 1.28,
      })
    ),
    matPole: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xf4d58d,
        roughness: 0.28,
        metalness: 0.78,
      })
    ),
    matCyberWall: markShared(
      new THREE.MeshStandardMaterial({
        color: 0x1e2742,
        roughness: 0.28,
        metalness: 0.58,
        emissive: 0x0b1228,
        emissiveIntensity: 0.25,
      })
    ),
    matCyberDark: markShared(
      new THREE.MeshStandardMaterial({
        color: 0x0f1528,
        roughness: 0.34,
        metalness: 0.72,
      })
    ),
    matCyberWindow: markShared(
      new THREE.MeshStandardMaterial({
        color: 0xb8fbff,
        roughness: 0.12,
        metalness: 0.2,
        emissive: 0x00e5ff,
        emissiveIntensity: 1.45,
      })
    ),
    matCyberCyan: markShared(
      new THREE.MeshStandardMaterial({
        color: 0x4df5ff,
        roughness: 0.16,
        metalness: 0.4,
        emissive: 0x00d9ff,
        emissiveIntensity: 1.35,
      })
    ),
  };
  return pool;
}

function createOwnerMaterials(
  p: BuildingPool,
  ownerHex: string,
  cyber = false
): OwnerBuildingMaterials {
  const base = new THREE.Color(ownerHex || '#ffb703');
  const white = new THREE.Color(0xffffff);
  const highlight = base.clone().lerp(white, cyber ? 0.22 : 0.12);
  const deep = base.clone().multiplyScalar(cyber ? 0.65 : 0.72);
  const auraCol = base.clone().lerp(white, 0.16);

  return {
    roofMain: new THREE.MeshStandardMaterial({
      color: base.clone(),
      roughness: cyber ? 0.16 : 0.22,
      metalness: cyber ? 0.28 : 0.1,
      emissive: base.clone().multiplyScalar(cyber ? 0.85 : 0.24),
      emissiveIntensity: 1,
    }),
    roofHighlight: new THREE.MeshStandardMaterial({
      color: highlight,
      roughness: cyber ? 0.14 : 0.22,
      metalness: cyber ? 0.25 : 0.1,
      emissive: base.clone().multiplyScalar(cyber ? 0.95 : 0.22),
      emissiveIntensity: 1,
    }),
    roofDeep: new THREE.MeshStandardMaterial({
      color: deep,
      roughness: cyber ? 0.24 : 0.26,
      metalness: cyber ? 0.42 : 0.14,
      emissive: base.clone().multiplyScalar(cyber ? 0.42 : 0.14),
      emissiveIntensity: 1,
    }),
    hotelFacade: new THREE.MeshStandardMaterial({
      color: base.clone(),
      roughness: cyber ? 0.18 : 0.2,
      metalness: cyber ? 0.38 : 0.16,
      emissive: base.clone().multiplyScalar(cyber ? 0.56 : 0.22),
      emissiveIntensity: 1,
    }),
    hotelAura: new THREE.MeshBasicMaterial({
      map: p.auraRingTex,
      color: auraCol,
      transparent: true,
      opacity: cyber ? 0.92 : 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  };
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
  eaveMat: THREE.Material,
  accentMat: THREE.Material,
  options: { stories?: number; withFlag?: boolean; withChimney?: boolean } = {}
): THREE.Group {
  const g = new THREE.Group();
  const stories = options.stories ?? 1;

  // Stone base plinth
  const plinthH = 0.032;
  addBox(g, p.unitBox, p.matStone, w + 0.025, plinthH, d + 0.025, 0, plinthH / 2, 0, true);

  // Clean warm cream-ivory walls
  const bodyY = plinthH + h / 2;
  addBox(g, p.unitBox, wallMat, w, h, d, 0, bodyY, 0, true);

  // Vivid owner-colored base skirting + darker owner-colored gable eaves/fascia trim
  addBox(g, p.unitBox, accentMat, w + 0.018, 0.028, d + 0.018, 0, plinthH + 0.018, 0, false);
  addBox(g, p.unitBox, eaveMat, w + 0.044, 0.028, d + 0.044, 0, plinthH + h - 0.002, 0, false);

  // Vivid saturated owner-colored pitched gable roof
  const roofH = Math.max(0.28, w * 1.02);
  const roof = new THREE.Mesh(p.roofPrism, roofMat);
  roof.scale.set(w * 1.08, roofH, d * 1.08);
  roof.position.set(0, plinthH + h + 0.006, 0);
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  // Cute owner-trimmed chimney
  if (options.withChimney !== false) {
    addBox(
      g,
      p.unitBox,
      eaveMat,
      w * 0.18,
      Math.max(0.085, w * 0.29),
      w * 0.18,
      w * 0.24,
      plinthH + h + w * 0.24,
      -d * 0.18,
      true
    );
  }

  // Front & back glowing warm amber windows + owner-colored doors & awnings
  for (const side of [-1, 1] as const) {
    const zFace = side * (d / 2 + 0.004);
    const doorW = w * 0.25;
    const doorH = Math.min(0.092, h * (stories === 1 ? 0.54 : 0.34));
    addBox(g, p.unitBox, eaveMat, doorW, doorH, 0.012, 0, plinthH + doorH / 2 + 0.012, zFace, false);
    // Cute owner-colored door awning canopy
    addBox(
      g,
      p.unitBox,
      accentMat,
      doorW + 0.048,
      0.022,
      0.042,
      0,
      plinthH + doorH + 0.02,
      zFace + side * 0.016,
      false
    );

    const winW = w * 0.2;
    const winH = Math.min(0.064, h * (stories === 1 ? 0.32 : 0.2));
    for (let s = 0; s < stories; s++) {
      const wy =
        stories === 1
          ? plinthH + h * 0.62
          : plinthH + h * (0.28 + s * (0.5 / Math.max(1, stories - 1)));
      addBox(g, p.unitBox, p.matWindow, winW, winH, 0.01, -w * 0.29, wy, zFace, false);
      addBox(g, p.unitBox, p.matWindow, winW, winH, 0.01, w * 0.29, wy, zFace, false);
      if (s > 0) {
        addBox(g, p.unitBox, p.matWindow, winW, winH, 0.01, 0, wy, zFace, false);
      }
    }
  }

  // Owner-colored pennant flag on top ridge
  if (options.withFlag) {
    const ridgeY = plinthH + h + roofH * 0.44;
    const poleH = 0.145;
    const pole = new THREE.Mesh(p.unitCyl, p.matPole);
    pole.scale.set(0.01, poleH, 0.01);
    pole.position.set(0, ridgeY + poleH / 2 - 0.01, 0);
    g.add(pole);
    addBox(g, p.unitBox, accentMat, 0.105, 0.056, 0.014, 0.052, ridgeY + poleH - 0.032, 0, false);
  }

  return g;
}

function buildHotel(p: BuildingPool, ownerMats: OwnerBuildingMaterials): THREE.Group {
  const g = new THREE.Group();

  // Rotating glowing owner-colored base aura ring
  const aura = new THREE.Mesh(p.auraPlane, ownerMats.hotelAura);
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = 0.014;
  aura.userData.spinAura = true;
  aura.userData.spinZ = true;
  aura.renderOrder = 3;
  g.add(aura);

  // Inner spinning golden diamond accent ring
  const auraInner = new THREE.Mesh(p.unitBox, p.matGold);
  auraInner.scale.set(0.46, 0.012, 0.46);
  auraInner.rotation.y = Math.PI / 4;
  auraInner.position.y = 0.01;
  auraInner.userData.spinAura = true;
  g.add(auraInner);

  // Stepped marble + owner-colored luxury plinth
  addBox(g, p.unitBox, p.matCream, 0.78, 0.048, 0.36, 0, 0.024, 0, true);
  addBox(g, p.unitBox, ownerMats.roofDeep, 0.74, 0.03, 0.34, 0, 0.063, 0, true);

  // Wide owner-colored lower wings with gleaming metallic gold balconies/cornices
  addBox(g, p.unitBox, ownerMats.hotelFacade, 0.72, 0.28, 0.31, 0, 0.215, 0, true);
  addBox(g, p.unitBox, p.matGold, 0.755, 0.03, 0.345, 0, 0.365, 0, true);

  // Darker owner-colored parapet trims
  addBox(g, p.unitBox, ownerMats.roofDeep, 0.7, 0.034, 0.28, 0, 0.392, 0, true);

  // Tall central owner-colored luxury tower
  addBox(g, p.unitBox, ownerMats.hotelFacade, 0.4, 0.29, 0.28, 0, 0.54, 0, true);
  addBox(g, p.unitBox, p.matGold, 0.44, 0.032, 0.32, 0, 0.695, 0, true);

  // Four gleaming metallic golden corner columns/pilasters on central tower
  for (const sx of [-0.198, 0.198] as const) {
    for (const sz of [-0.138, 0.138] as const) {
      addBox(g, p.unitBox, p.matGold, 0.032, 0.29, 0.032, sx, 0.54, sz, false);
    }
  }

  // Front & back glowing golden window grids + owner-colored entrance canopy with gold columns & trim
  for (const side of [-1, 1] as const) {
    const zWing = side * 0.159;
    // Lower wing windows
    for (const rowY of [0.16, 0.27] as const) {
      for (const colX of [-0.28, -0.17, 0.17, 0.28] as const) {
        addBox(g, p.unitBox, p.matWindow, 0.062, 0.058, 0.01, colX, rowY, zWing, false);
      }
    }
    // Grand entrance lobby arch, twin golden columns & owner-colored canopy trimmed in gold
    addBox(g, p.unitBox, p.matWindow, 0.14, 0.11, 0.012, 0, 0.135, zWing + side * 0.002, false);
    addBox(g, p.unitBox, p.matGold, 0.022, 0.12, 0.022, -0.085, 0.135, zWing + side * 0.038, false);
    addBox(g, p.unitBox, p.matGold, 0.022, 0.12, 0.022, 0.085, 0.135, zWing + side * 0.038, false);
    addBox(g, p.unitBox, ownerMats.roofDeep, 0.21, 0.026, 0.072, 0, 0.205, zWing + side * 0.028, false);
    addBox(g, p.unitBox, p.matGold, 0.22, 0.014, 0.078, 0, 0.222, zWing + side * 0.028, false);
    addBox(g, p.unitBox, p.matWindow, 0.12, 0.06, 0.01, 0, 0.285, zWing, false);

    // Metallic gold mid-wing balcony ledges
    addBox(g, p.unitBox, p.matGold, 0.21, 0.018, 0.032, -0.225, 0.225, zWing + side * 0.014, false);
    addBox(g, p.unitBox, p.matGold, 0.21, 0.018, 0.032, 0.225, 0.225, zWing + side * 0.014, false);

    // Upper tower windows & gold balcony ledge
    const zTower = side * 0.144;
    addBox(g, p.unitBox, p.matGold, 0.34, 0.018, 0.032, 0, 0.54, zTower + side * 0.014, false);
    for (const rowY of [0.48, 0.6] as const) {
      for (const colX of [-0.11, 0, 0.11] as const) {
        addBox(g, p.unitBox, p.matWindow, 0.058, 0.06, 0.01, colX, rowY, zTower, false);
      }
    }
  }

  // Stepped mansard/pyramid owner-colored royal roof crown
  const roof = new THREE.Mesh(p.hotelPyramid, ownerMats.roofDeep);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(0.44, 0.36, 0.32);
  roof.position.y = 0.8;
  roof.castShadow = true;
  g.add(roof);

  // Gleaming golden crown cap & spinning golden star spire
  const cap = new THREE.Mesh(p.unitCyl, p.matGold);
  cap.scale.set(0.058, 0.038, 0.058);
  cap.position.y = 0.895;
  g.add(cap);

  const spire = new THREE.Mesh(p.unitCyl, p.matGold);
  spire.scale.set(0.015, 0.115, 0.015);
  spire.position.y = 0.96;
  g.add(spire);

  const star = new THREE.Mesh(p.starOcta, p.matGoldStar);
  star.position.y = 1.06;
  star.scale.set(0.98, 1.42, 0.98);
  star.userData.spinAura = true;
  g.add(star);

  return g;
}

function buildCyberPod(
  p: BuildingPool,
  w: number,
  h: number,
  d: number,
  ownerMats: OwnerBuildingMaterials,
  options: { stories?: number; withAntenna?: boolean } = {}
): THREE.Group {
  const g = new THREE.Group();
  const stories = options.stories ?? 1;

  // Dark metallic cyber plinth + luminous owner-colored under-glow ring
  const plinthH = 0.032;
  addBox(g, p.unitBox, p.matCyberDark, w + 0.032, plinthH, d + 0.032, 0, plinthH / 2, 0, true);
  addBox(g, p.unitBox, ownerMats.roofMain, w + 0.04, 0.018, d + 0.04, 0, plinthH + 0.01, 0, false);

  // Sleek dark-titanium main tower body
  const bodyY = plinthH + h / 2;
  addBox(g, p.unitBox, p.matCyberWall, w, h, d, 0, bodyY, 0, true);

  // Vivid glowing owner-colored vertical corner light ribs (instantly shows who owns it!)
  for (const sx of [-w / 2 - 0.004, w / 2 + 0.004] as const) {
    for (const sz of [-d / 2 - 0.004, d / 2 + 0.004] as const) {
      addBox(g, p.unitBox, ownerMats.roofHighlight, 0.022, h + 0.016, 0.022, sx, bodyY, sz, false);
    }
  }

  // Luminous stepped owner-colored futuristic roof crown
  const capY = plinthH + h;
  addBox(g, p.unitBox, p.matCyberDark, w + 0.036, 0.03, d + 0.036, 0, capY + 0.015, 0, true);
  addBox(g, p.unitBox, ownerMats.roofMain, w * 0.94, 0.044, d * 0.92, 0, capY + 0.052, 0, true);
  addBox(g, p.unitBox, ownerMats.roofHighlight, w * 0.62, 0.032, d * 0.62, 0, capY + 0.088, 0, false);

  // Panoramic neon cyan window strips + glowing owner-colored entrance neon arch
  for (const side of [-1, 1] as const) {
    const zFace = side * (d / 2 + 0.005);
    addBox(g, p.unitBox, ownerMats.roofHighlight, w * 0.28, 0.068, 0.012, 0, plinthH + 0.042, zFace, false);
    const bandCount = stories + 1;
    for (let s = 0; s < bandCount; s++) {
      const wy = plinthH + h * (0.28 + (s / Math.max(1, bandCount)) * 0.62);
      addBox(g, p.unitBox, p.matCyberWindow, w * 0.72, 0.026, 0.01, 0, wy, zFace, false);
    }
  }

  // Sleek neon holo-antenna with glowing tip
  if (options.withAntenna) {
    const antH = 0.16;
    const pole = new THREE.Mesh(p.unitCyl, p.matCyberDark);
    pole.scale.set(0.01, antH, 0.01);
    pole.position.set(0, capY + 0.1 + antH / 2, 0);
    g.add(pole);
    addBox(g, p.unitBox, ownerMats.roofHighlight, 0.042, 0.042, 0.042, 0, capY + 0.1 + antH, 0, false);
  }

  return g;
}

function buildCyberHotel(p: BuildingPool, ownerMats: OwnerBuildingMaterials): THREE.Group {
  const g = new THREE.Group();

  // Rotating glowing owner-colored holographic base ring
  const aura = new THREE.Mesh(p.auraPlane, ownerMats.hotelAura);
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = 0.014;
  aura.userData.spinAura = true;
  aura.userData.spinZ = true;
  aura.renderOrder = 3;
  g.add(aura);

  // Inner spinning neon-cyan diamond pad
  const auraInner = new THREE.Mesh(p.unitBox, p.matCyberCyan);
  auraInner.scale.set(0.48, 0.012, 0.48);
  auraInner.rotation.y = Math.PI / 4;
  auraInner.position.y = 0.01;
  auraInner.userData.spinAura = true;
  g.add(auraInner);

  // Dark titanium base deck + neon owner-colored energy trim
  addBox(g, p.unitBox, p.matCyberDark, 0.8, 0.052, 0.38, 0, 0.026, 0, true);
  addBox(g, p.unitBox, ownerMats.roofHighlight, 0.82, 0.024, 0.4, 0, 0.062, 0, false);

  // Wide lower dark-titanium cyber arcology wings with glowing owner-colored neon framing
  addBox(g, p.unitBox, p.matCyberWall, 0.72, 0.28, 0.31, 0, 0.214, 0, true);
  addBox(g, p.unitBox, ownerMats.roofMain, 0.76, 0.028, 0.34, 0, 0.365, 0, false);

  // Tall glowing central owner-colored cyber megatower core
  addBox(g, p.unitBox, p.matCyberWall, 0.4, 0.36, 0.28, 0, 0.56, 0, true);
  addBox(g, p.unitBox, ownerMats.hotelFacade, 0.43, 0.04, 0.31, 0, 0.755, 0, true);

  // Four blazing vertical owner-colored neon light strips running up the megatower
  for (const sx of [-0.205, 0.205] as const) {
    for (const sz of [-0.145, 0.145] as const) {
      addBox(g, p.unitBox, ownerMats.roofHighlight, 0.03, 0.39, 0.03, sx, 0.565, sz, false);
    }
  }

  // Front & back panoramic cyber-cyan window bands + neon entrance holo-gate
  for (const side of [-1, 1] as const) {
    const zWing = side * 0.16;
    for (const rowY of [0.16, 0.27] as const) {
      addBox(g, p.unitBox, p.matCyberWindow, 0.22, 0.032, 0.01, -0.22, rowY, zWing, false);
      addBox(g, p.unitBox, p.matCyberWindow, 0.22, 0.032, 0.01, 0.22, rowY, zWing, false);
    }
    addBox(g, p.unitBox, ownerMats.roofHighlight, 0.18, 0.12, 0.014, 0, 0.135, zWing + side * 0.004, false);
    addBox(g, p.unitBox, p.matCyberWindow, 0.12, 0.08, 0.016, 0, 0.125, zWing + side * 0.008, false);

    const zTower = side * 0.145;
    for (const rowY of [0.45, 0.55, 0.65] as const) {
      addBox(g, p.unitBox, p.matCyberWindow, 0.3, 0.034, 0.01, 0, rowY, zTower, false);
    }
  }

  // Angular stepped cyber prism spire + glowing owner-colored holo-crystal crown
  const roof = new THREE.Mesh(p.hotelPyramid, ownerMats.roofMain);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(0.42, 0.36, 0.3);
  roof.position.y = 0.855;
  roof.castShadow = true;
  g.add(roof);

  const spire = new THREE.Mesh(p.unitCyl, p.matCyberCyan);
  spire.scale.set(0.016, 0.15, 0.016);
  spire.position.y = 1.01;
  g.add(spire);

  const star = new THREE.Mesh(p.starOcta, ownerMats.roofHighlight);
  star.position.y = 1.12;
  star.scale.set(1.05, 1.5, 1.05);
  star.userData.spinAura = true;
  g.add(star);

  return g;
}

/**
 * Builds a stylized owner-colored 3D house cluster (1–4) or luxury hotel (5) centered at (0,0,0).
 */
export function createBuildingGroup(
  level: BuildingLevel,
  ownerHex: string,
  mapId: MapId = 'tropical'
): THREE.Group {
  const p = getPool();
  const root = new THREE.Group();
  const isCyber = mapId === 'cyberpunk';
  root.userData.buildingLevel = level;
  root.userData.ownerHex = ownerHex || '#ffb703';
  root.userData.mapId = mapId;

  const ownerMats = createOwnerMaterials(p, ownerHex || '#ffb703', isCyber);

  if (isCyber) {
    if (level === 1) {
      root.add(buildCyberPod(p, 0.34, 0.28, 0.28, ownerMats, { stories: 1, withAntenna: true }));
    } else if (level === 2) {
      const c1 = buildCyberPod(p, 0.28, 0.26, 0.26, ownerMats, { stories: 1, withAntenna: true });
      c1.position.x = -0.2;
      const c2 = buildCyberPod(p, 0.28, 0.34, 0.26, ownerMats, { stories: 2, withAntenna: false });
      c2.position.x = 0.2;
      root.add(c1, c2);
    } else if (level === 3) {
      const c1 = buildCyberPod(p, 0.23, 0.27, 0.25, ownerMats, { stories: 1 });
      c1.position.x = -0.28;
      const c2 = buildCyberPod(p, 0.26, 0.42, 0.27, ownerMats, { stories: 2, withAntenna: true });
      c2.position.x = 0;
      const c3 = buildCyberPod(p, 0.23, 0.31, 0.25, ownerMats, { stories: 1 });
      c3.position.x = 0.28;
      root.add(c1, c2, c3);
    } else if (level === 4) {
      const specs = [
        { x: -0.33, h: 0.28, stories: 1, ant: false },
        { x: -0.11, h: 0.44, stories: 2, ant: true },
        { x: 0.11, h: 0.38, stories: 2, ant: false },
        { x: 0.33, h: 0.3, stories: 1, ant: false },
      ] as const;
      for (const s of specs) {
        const c = buildCyberPod(p, 0.2, s.h, 0.25, ownerMats, {
          stories: s.stories,
          withAntenna: s.ant,
        });
        c.position.x = s.x;
        root.add(c);
      }
    } else {
      const hotel = buildCyberHotel(p, ownerMats);
      hotel.scale.setScalar(1.06);
      root.add(hotel);
    }
    return root;
  }

  if (level === 1) {
    const c = buildCottage(
      p,
      0.35,
      0.24,
      0.29,
      p.matCream,
      ownerMats.roofMain,
      ownerMats.roofDeep,
      ownerMats.roofMain,
      {
        stories: 1,
        withFlag: true,
      }
    );
    root.add(c);
  } else if (level === 2) {
    const c1 = buildCottage(
      p,
      0.285,
      0.23,
      0.26,
      p.matCream,
      ownerMats.roofMain,
      ownerMats.roofDeep,
      ownerMats.roofMain,
      {
        stories: 1,
        withFlag: true,
      }
    );
    c1.position.x = -0.2;
    const c2 = buildCottage(
      p,
      0.285,
      0.27,
      0.26,
      p.matWarmWall,
      ownerMats.roofHighlight,
      ownerMats.roofDeep,
      ownerMats.roofMain,
      {
        stories: 1,
        withFlag: false,
      }
    );
    c2.position.x = 0.2;
    root.add(c1, c2);
  } else if (level === 3) {
    const c1 = buildCottage(
      p,
      0.238,
      0.23,
      0.25,
      p.matCream,
      ownerMats.roofHighlight,
      ownerMats.roofDeep,
      ownerMats.roofMain,
      {
        stories: 1,
        withChimney: false,
      }
    );
    c1.position.x = -0.28;
    const c2 = buildCottage(
      p,
      0.272,
      0.34,
      0.28,
      p.matCream,
      ownerMats.roofMain,
      ownerMats.roofDeep,
      ownerMats.roofMain,
      {
        stories: 2,
        withFlag: true,
      }
    );
    c2.position.x = 0;
    const c3 = buildCottage(
      p,
      0.238,
      0.25,
      0.25,
      p.matWarmWall,
      ownerMats.roofHighlight,
      ownerMats.roofDeep,
      ownerMats.roofMain,
      {
        stories: 1,
        withChimney: false,
      }
    );
    c3.position.x = 0.28;
    root.add(c1, c2, c3);
  } else if (level === 4) {
    const specs = [
      { x: -0.33, h: 0.26, stories: 1, roof: ownerMats.roofHighlight, wall: p.matWarmWall, flag: false },
      { x: -0.11, h: 0.37, stories: 2, roof: ownerMats.roofMain, wall: p.matCream, flag: true },
      { x: 0.11, h: 0.33, stories: 2, roof: ownerMats.roofHighlight, wall: p.matCream, flag: false },
      { x: 0.33, h: 0.24, stories: 1, roof: ownerMats.roofMain, wall: p.matWarmWall, flag: false },
    ] as const;
    for (const s of specs) {
      const c = buildCottage(
        p,
        0.208,
        s.h,
        0.26,
        s.wall,
        s.roof,
        ownerMats.roofDeep,
        ownerMats.roofMain,
        {
          stories: s.stories,
          withFlag: s.flag,
          withChimney: s.stories === 2,
        }
      );
      c.position.x = s.x;
      root.add(c);
    }
  } else {
    const hotel = buildHotel(p, ownerMats);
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
  const mapId: MapId = opts.mapId === 'cyberpunk' ? 'cyberpunk' : 'tropical';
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
      const mesh = createBuildingGroup(level, ownerHex, mapId);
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
