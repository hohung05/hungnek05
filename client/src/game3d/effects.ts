import * as THREE from 'three';
import { getTileLayout } from './constants';
import {
  createBeamGradientTexture,
  createFestivalBadgeTexture,
  createRingTexture,
  createSoftGlowTexture,
  createSpotlightPlaqueTexture,
  createStarTexture,
} from './textures';

export interface Point3Like {
  x: number;
  y?: number;
  z: number;
}

export interface SpotlightInfo {
  title: string;
  valueText: string;
  accentHex?: string;
  subText?: string;
}

export interface EffectsManager {
  group: THREE.Group;
  spawnShockwave(
    x: number,
    y: number,
    z: number,
    colorHex?: string,
    maxScale?: number,
    duration?: number
  ): void;
  spawnSparkles(
    x: number,
    y: number,
    z: number,
    colorHex?: string,
    count?: number,
    spread?: number
  ): void;
  spawnCoinStream(from: Point3Like, to: Point3Like, count?: number): void;
  setTargetBeacon(index: number | null, colorHex?: string): void;
  setActiveSpotlight(index: number | null, info?: SpotlightInfo): void;
  setDimOverlay(opacity: number): void;
  spawnJailBars(x: number, z: number, duration?: number): void;
  spawnAirportFlightTrail(from: Point3Like, to: Point3Like, duration?: number): void;
  setFestivalTile(index: number | null, multiplier?: number): void;
  spawnFestivalBurst(x: number, y: number, z: number): void;
  spawnUpgradeBurst(x: number, y: number, z: number, isHotel?: boolean): void;
  update(dt: number, t: number): void;
  dispose(): void;
}

interface ShockwaveItem {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  maxScale: number;
}

interface SparkleItem {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vel: THREE.Vector3;
  gravity: number;
  age: number;
  duration: number;
  baseScale: number;
  spin: number;
}

interface CoinItem {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  arcHeight: number;
  delay: number;
  age: number;
  duration: number;
  spinVel: THREE.Vector3;
}

interface JailBarsItem {
  group: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  redStrobe: THREE.Sprite;
  blueStrobe: THREE.Sprite;
  redMat: THREE.SpriteMaterial;
  blueMat: THREE.SpriteMaterial;
  x: number;
  z: number;
  impactFired: boolean;
  age: number;
  duration: number;
}

interface FlightTrailItem {
  jetGroup: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  arcHeight: number;
  age: number;
  duration: number;
  contrailAccum: number;
}

interface UpgradeHammerItem {
  group: THREE.Group;
  originY: number;
  age: number;
  duration: number;
}

function buildMiniTrophyMesh(
  goldMat: THREE.Material,
  darkBaseMat: THREE.Material,
  starMat: THREE.Material
): { root: THREE.Group; star: THREE.Mesh } {
  const root = new THREE.Group();

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 0.09, 12), darkBaseMat);
  base.position.y = 0.045;
  root.add(base);

  const cupPts = [
    new THREE.Vector2(0.08, 0.0),
    new THREE.Vector2(0.036, 0.055),
    new THREE.Vector2(0.034, 0.14),
    new THREE.Vector2(0.115, 0.23),
    new THREE.Vector2(0.17, 0.36),
    new THREE.Vector2(0.185, 0.45),
    new THREE.Vector2(0.155, 0.45),
    new THREE.Vector2(0.125, 0.31),
    new THREE.Vector2(0.0, 0.24),
  ];
  const cup = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 16), goldMat);
  cup.position.y = 0.09;
  root.add(cup);

  const handleGeo = new THREE.TorusGeometry(0.075, 0.016, 6, 12, Math.PI * 1.12);
  for (const dir of [-1, 1] as const) {
    const h = new THREE.Mesh(handleGeo, goldMat);
    h.position.set(dir * 0.16, 0.4, 0);
    h.rotation.z = dir === 1 ? -Math.PI / 2 : Math.PI / 2;
    root.add(h);
  }

  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), starMat);
  star.position.y = 0.68;
  star.scale.set(0.85, 1.2, 0.85);
  root.add(star);

  return { root, star };
}

function buildSoaringJetMesh(
  bodyMat: THREE.Material,
  cyanMat: THREE.Material,
  glowMat: THREE.Material
): THREE.Group {
  // Local +Z points forward along flight velocity so lookAt works naturally!
  const g = new THREE.Group();

  const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.44, 8, 14), bodyMat);
  fuselage.rotation.x = Math.PI / 2;
  g.add(fuselage);

  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.078, 10, 8), cyanMat);
  cockpit.scale.set(0.85, 0.65, 1.3);
  cockpit.position.set(0, 0.048, 0.15);
  g.add(cockpit);

  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.1);
  wingShape.lineTo(0.42, -0.1);
  wingShape.lineTo(0.38, -0.2);
  wingShape.lineTo(0, -0.1);
  wingShape.lineTo(-0.38, -0.2);
  wingShape.lineTo(-0.42, -0.1);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.026, bevelEnabled: false });
  wingGeo.rotateX(Math.PI / 2);
  const wings = new THREE.Mesh(wingGeo, bodyMat);
  wings.position.set(0, 0.01, 0.02);
  g.add(wings);

  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.22, 0.16), cyanMat);
  fin.position.set(0, 0.13, -0.22);
  fin.rotation.x = -0.35;
  g.add(fin);

  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, 0.09), bodyMat);
  tail.position.set(0, 0.02, -0.24);
  g.add(tail);

  const thruster = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), glowMat);
  thruster.position.set(0, 0, -0.32);
  g.add(thruster);

  return g;
}

export function createEffectsManager(): EffectsManager {
  const group = new THREE.Group();
  group.name = 'effects';

  // Shared lightweight geometries owned by this manager (disposed on dispose())
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const coinGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.048, 14);
  const barGeo = new THREE.CylinderGeometry(0.028, 0.028, 1.9, 8);
  const collarGeo = new THREE.TorusGeometry(0.49, 0.032, 8, 24);
  const beamOuterGeo = new THREE.CylinderGeometry(0.76, 0.46, 3.1, 22, 1, true);
  beamOuterGeo.translate(0, 1.55, 0);
  const beamInnerGeo = new THREE.CylinderGeometry(0.36, 0.24, 2.85, 18, 1, true);
  beamInnerGeo.translate(0, 1.425, 0);

  const ringTex = createRingTexture('#ffffff');
  const glowTex = createSoftGlowTexture('#ffffff');
  const starTex = createStarTexture();
  const beamTex = createBeamGradientTexture();

  const coinMat = new THREE.MeshStandardMaterial({
    color: 0xffd43b,
    metalness: 0.82,
    roughness: 0.2,
    emissive: 0xd98200,
    emissiveIntensity: 0.42,
  });

  const goldHeroMat = new THREE.MeshStandardMaterial({
    color: 0xffe066,
    metalness: 0.84,
    roughness: 0.18,
    emissive: 0xb86e00,
    emissiveIntensity: 0.36,
  });
  const darkBronzeMat = new THREE.MeshStandardMaterial({
    color: 0x5c3614,
    metalness: 0.55,
    roughness: 0.38,
  });
  const brightStarMat = new THREE.MeshStandardMaterial({
    color: 0xfff8cc,
    metalness: 0.5,
    roughness: 0.15,
    emissive: 0xffc824,
    emissiveIntensity: 1.05,
  });
  const jetWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.18,
    metalness: 0.14,
    emissive: 0xe0f2fe,
    emissiveIntensity: 0.2,
  });
  const jetCyanMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    roughness: 0.2,
    metalness: 0.22,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.65,
  });
  const jetGlowMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const woodHandleMat = new THREE.MeshStandardMaterial({
    color: 0xa15a24,
    roughness: 0.58,
    metalness: 0.05,
  });

  // Subtle board dim overlay (sits just above tiles so 3D dice, beams & mascots pop!)
  const dimMat = new THREE.MeshBasicMaterial({
    color: 0x0b1629,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const dimMesh = new THREE.Mesh(planeGeo, dimMat);
  dimMesh.rotation.x = -Math.PI / 2;
  dimMesh.scale.set(140, 140, 1);
  dimMesh.position.y = 0.055;
  dimMesh.renderOrder = 2;
  dimMesh.visible = false;
  group.add(dimMesh);
  let targetDim = 0;
  let currentDim = 0;

  // --- 1. Target Landing Tile Beacon (upgraded multi-layer volumetric light shaft!) ---
  const beaconGroup = new THREE.Group();
  beaconGroup.visible = false;

  const beaconBeamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xffd43b,
    transparent: true,
    opacity: 0,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beaconBeam = new THREE.Mesh(beamOuterGeo, beaconBeamMat);
  beaconBeam.renderOrder = 6;
  beaconGroup.add(beaconBeam);

  const beaconCoreMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xffe899,
    transparent: true,
    opacity: 0,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beaconCore = new THREE.Mesh(beamInnerGeo, beaconCoreMat);
  beaconCore.renderOrder = 6;
  beaconGroup.add(beaconCore);

  const beaconRingMat = new THREE.MeshBasicMaterial({
    map: ringTex,
    color: 0xffe066,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beaconRing = new THREE.Mesh(planeGeo, beaconRingMat);
  beaconRing.rotation.x = -Math.PI / 2;
  beaconRing.position.y = 0.07;
  beaconRing.renderOrder = 6;
  beaconGroup.add(beaconRing);

  const beaconGlowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xfff3bf,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beaconGlow = new THREE.Mesh(planeGeo, beaconGlowMat);
  beaconGlow.rotation.x = -Math.PI / 2;
  beaconGlow.position.y = 0.068;
  beaconGlow.renderOrder = 6;
  beaconGroup.add(beaconGlow);
  group.add(beaconGroup);

  let beaconActive = false;
  let beaconAlpha = 0;

  // --- 2. Illuminated Active Spotlight Beam + Razor-Sharp Floating Price/Rent Plaque ---
  const spotGroup = new THREE.Group();
  spotGroup.visible = false;

  const spotOuterMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xffc824,
    transparent: true,
    opacity: 0,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const spotOuterBeam = new THREE.Mesh(beamOuterGeo, spotOuterMat);
  spotOuterBeam.renderOrder = 7;
  spotGroup.add(spotOuterBeam);

  const spotInnerMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xffe899,
    transparent: true,
    opacity: 0,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const spotInnerBeam = new THREE.Mesh(beamInnerGeo, spotInnerMat);
  spotInnerBeam.renderOrder = 7;
  spotGroup.add(spotInnerBeam);

  const spotRingMat = new THREE.MeshBasicMaterial({
    map: ringTex,
    color: 0xffd43b,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const spotRing = new THREE.Mesh(planeGeo, spotRingMat);
  spotRing.rotation.x = -Math.PI / 2;
  spotRing.position.y = 0.072;
  spotRing.renderOrder = 7;
  spotGroup.add(spotRing);

  const spotFloorMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xffe899,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const spotFloor = new THREE.Mesh(planeGeo, spotFloorMat);
  spotFloor.rotation.x = -Math.PI / 2;
  spotFloor.position.y = 0.069;
  spotFloor.renderOrder = 7;
  spotGroup.add(spotFloor);

  // Rising sparkling light motes spiraling up inside the active spotlight beam
  const spotMoteCount = 10;
  const spotMotes: THREE.Sprite[] = [];
  const spotMoteMat = new THREE.SpriteMaterial({
    map: starTex,
    color: 0xfff3bf,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < spotMoteCount; i++) {
    const sm = new THREE.Sprite(spotMoteMat);
    sm.scale.setScalar(0.22 + (i % 3) * 0.08);
    sm.renderOrder = 8;
    spotGroup.add(sm);
    spotMotes.push(sm);
  }

  // Razor-sharp illuminated 3D billboard plaque hovering above the light beam
  const spotPlaqueMat = new THREE.SpriteMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: false,
  });
  const spotPlaque = new THREE.Sprite(spotPlaqueMat);
  spotPlaque.position.set(0, 2.38, 0);
  spotPlaque.scale.set(2.05, 1.02, 1);
  spotPlaque.renderOrder = 12;
  spotGroup.add(spotPlaque);
  group.add(spotGroup);

  let spotActive = false;
  let spotAlpha = 0;
  let spotHasPlaque = false;
  let spotPlaqueKey = '';
  let spotPlaqueBaseY = 2.38;

  // --- 3. Persistent Hosted Festival Tile 3D Aura (Golden Pillar + Spinning Trophy + 🏆 ×N) ---
  const festGroup = new THREE.Group();
  festGroup.visible = false;

  const festOuterMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.17,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const festOuterBeam = new THREE.Mesh(beamOuterGeo, festOuterMat);
  festOuterBeam.scale.set(0.88, 1.08, 0.88);
  festOuterBeam.renderOrder = 6;
  festGroup.add(festOuterBeam);

  const festInnerMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xffd43b,
    transparent: true,
    opacity: 0.11,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const festInnerBeam = new THREE.Mesh(beamInnerGeo, festInnerMat);
  festInnerBeam.scale.set(0.76, 1.02, 0.76);
  festInnerBeam.renderOrder = 6;
  festGroup.add(festInnerBeam);

  const festRingMat = new THREE.MeshBasicMaterial({
    map: ringTex,
    color: 0xffc824,
    transparent: true,
    opacity: 0.66,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const festRing = new THREE.Mesh(planeGeo, festRingMat);
  festRing.rotation.x = -Math.PI / 2;
  festRing.position.y = 0.075;
  festRing.scale.setScalar(1.68);
  festRing.renderOrder = 6;
  festGroup.add(festRing);

  const festTrophyBuilt = buildMiniTrophyMesh(goldHeroMat, darkBronzeMat, brightStarMat);
  festTrophyBuilt.root.position.set(0, 1.48, 0);
  festTrophyBuilt.root.scale.setScalar(0.88);
  festGroup.add(festTrophyBuilt.root);

  const festMoteCount = 12;
  const festMotes: THREE.Sprite[] = [];
  const festMoteMat = new THREE.SpriteMaterial({
    map: starTex,
    color: 0xffe066,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < festMoteCount; i++) {
    const fm = new THREE.Sprite(festMoteMat);
    fm.scale.setScalar(0.24 + (i % 3) * 0.08);
    fm.renderOrder = 8;
    festGroup.add(fm);
    festMotes.push(fm);
  }

  const festBadgeMat = new THREE.SpriteMaterial({
    map: createFestivalBadgeTexture(2),
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
    depthTest: false,
  });
  const festBadge = new THREE.Sprite(festBadgeMat);
  festBadge.position.set(0, 2.58, 0);
  festBadge.scale.set(1.56, 0.78, 1);
  festBadge.renderOrder = 11;
  festGroup.add(festBadge);
  group.add(festGroup);

  let festActive = false;
  let festMultCurrent = 2;

  // --- Dynamic Transient Effect Pools ---
  const shockwaves: ShockwaveItem[] = [];
  const sparkles: SparkleItem[] = [];
  const coins: CoinItem[] = [];
  const jailBarsList: JailBarsItem[] = [];
  const flights: FlightTrailItem[] = [];
  const upgradeHammers: UpgradeHammerItem[] = [];

  const tmpPosA = new THREE.Vector3();
  const tmpPosB = new THREE.Vector3();

  function spawnShockwave(
    x: number,
    y: number,
    z: number,
    colorHex = '#ffe066',
    maxScale = 2.2,
    duration = 0.52
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      map: ringTex,
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(planeGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, Math.max(0.07, y), z);
    mesh.scale.setScalar(0.2);
    mesh.renderOrder = 7;
    group.add(mesh);

    shockwaves.push({
      mesh,
      mat,
      age: 0,
      duration: Math.max(0.15, duration),
      maxScale: Math.max(0.4, maxScale),
    });
  }

  function spawnSparkles(
    x: number,
    y: number,
    z: number,
    colorHex = '#ffe066',
    count = 16,
    spread = 1.4
  ): void {
    const baseColor = new THREE.Color(colorHex);
    const white = new THREE.Color(0xffffff);
    const total = Math.max(1, Math.min(54, Math.trunc(count)));

    for (let i = 0; i < total; i++) {
      const tint = baseColor.clone().lerp(white, (i % 3) * 0.28);
      const mat = new THREE.SpriteMaterial({
        map: i % 4 === 0 ? glowTex : starTex,
        color: tint,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      const angle = (i / total) * Math.PI * 2 + (Math.random() - 0.5) * 0.6;
      const speed = (0.55 + Math.random() * 0.95) * spread * 1.65;
      const vy = 1.6 + Math.random() * 2.4;
      sprite.position.set(
        x + (Math.random() - 0.5) * 0.24 * spread,
        y + Math.random() * 0.25,
        z + (Math.random() - 0.5) * 0.24 * spread
      );
      const baseScale = 0.24 + Math.random() * 0.34;
      sprite.scale.setScalar(baseScale);
      sprite.renderOrder = 8;
      group.add(sprite);

      sparkles.push({
        sprite,
        mat,
        vel: new THREE.Vector3(Math.cos(angle) * speed, vy, Math.sin(angle) * speed),
        gravity: 5.8,
        age: 0,
        duration: 0.48 + Math.random() * 0.38,
        baseScale,
        spin: (Math.random() - 0.5) * 6,
      });
    }
  }

  function spawnContrailPuff(pos: THREE.Vector3): void {
    const isStar = Math.random() < 0.35;
    const mat = new THREE.SpriteMaterial({
      map: isStar ? starTex : glowTex,
      color: isStar ? 0xfff8dc : 0x7dd3fc,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(
      pos.x + (Math.random() - 0.5) * 0.16,
      pos.y + (Math.random() - 0.5) * 0.14,
      pos.z + (Math.random() - 0.5) * 0.16
    );
    const baseScale = isStar ? 0.38 : 0.48;
    sprite.scale.setScalar(baseScale);
    sprite.renderOrder = 8;
    group.add(sprite);

    sparkles.push({
      sprite,
      mat,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 0.35,
        0.15 + Math.random() * 0.25,
        (Math.random() - 0.5) * 0.35
      ),
      gravity: 0.4,
      age: 0,
      duration: 0.44 + Math.random() * 0.22,
      baseScale,
      spin: (Math.random() - 0.5) * 4,
    });
  }

  function spawnCoinStream(from: Point3Like, to: Point3Like, count = 10): void {
    const start = new THREE.Vector3(from.x, from.y ?? 0.65, from.z);
    const end = new THREE.Vector3(to.x, to.y ?? 0.65, to.z);
    const dist = start.distanceTo(end);
    const total = Math.max(1, Math.min(28, Math.trunc(count)));
    const arcBase = Math.max(1.8, Math.min(4.0, 1.4 + dist * 0.24));

    for (let i = 0; i < total; i++) {
      const mesh = new THREE.Mesh(coinGeo, coinMat);
      mesh.visible = false;
      mesh.renderOrder = 8;
      group.add(mesh);

      const jitterStart = start.clone().add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.3,
          (Math.random() - 0.5) * 0.2,
          (Math.random() - 0.5) * 0.3
        )
      );
      const jitterEnd = end.clone().add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.25,
          (Math.random() - 0.5) * 0.15,
          (Math.random() - 0.5) * 0.25
        )
      );

      coins.push({
        mesh,
        from: jitterStart,
        to: jitterEnd,
        arcHeight: arcBase + (Math.random() - 0.5) * 0.75,
        delay: i * 0.042,
        age: 0,
        duration: 0.52 + Math.min(0.28, dist * 0.022),
        spinVel: new THREE.Vector3(
          8 + Math.random() * 8,
          6 + Math.random() * 6,
          4 + Math.random() * 6
        ),
      });
    }
  }

  function setTargetBeacon(index: number | null, colorHex = '#ffe066'): void {
    if (index === null || index === undefined || Number.isNaN(index)) {
      beaconActive = false;
      return;
    }
    const layout = getTileLayout(index);
    const col = new THREE.Color(colorHex);
    beaconBeamMat.color.copy(col);
    beaconCoreMat.color.copy(col).lerp(new THREE.Color(0xffffff), 0.22);
    beaconRingMat.color.copy(col);
    beaconGlowMat.color.copy(col).lerp(new THREE.Color(0xffffff), 0.16);

    const sx = layout.side === 'corner' ? 1.38 : Math.min(layout.width, layout.depth) * 1.08;
    beaconGroup.position.set(layout.x, 0, layout.z);
    beaconBeam.scale.set(sx * 0.76, 0.98, sx * 0.76);
    beaconCore.scale.set(sx * 0.68, 0.92, sx * 0.68);
    beaconRing.scale.setScalar(sx * 1.46);
    beaconGlow.scale.setScalar(sx * 1.65);
    beaconActive = true;
    beaconGroup.visible = true;
  }

  function setActiveSpotlight(index: number | null, info?: SpotlightInfo): void {
    if (index === null || index === undefined || Number.isNaN(index)) {
      spotActive = false;
      return;
    }
    const layout = getTileLayout(index);
    const accentHex = info?.accentHex || '#ffd43b';
    const col = new THREE.Color(accentHex);

    spotOuterMat.color.copy(col);
    spotInnerMat.color.copy(col).lerp(new THREE.Color(0xffffff), 0.24);
    spotRingMat.color.copy(col);
    spotFloorMat.color.copy(col).lerp(new THREE.Color(0xffffff), 0.14);
    spotMoteMat.color.copy(col).lerp(new THREE.Color(0xffffff), 0.35);

    const sx = layout.side === 'corner' ? 1.38 : Math.min(layout.width, layout.depth) * 1.08;
    spotGroup.position.set(layout.x, 0, layout.z);
    spotOuterBeam.scale.set(sx * 0.82, 0.98, sx * 0.82);
    spotInnerBeam.scale.set(sx * 0.68, 0.92, sx * 0.68);
    spotRing.scale.setScalar(sx * 1.52);
    spotFloor.scale.setScalar(sx * 1.75);

    // Pull billboard plaque gently inward on outer left/right diamond corners (#10, #30 & neighbors)
    // so it never clips off 375px / 390px portrait viewport edges!
    const screenX = (layout.x - layout.z) * Math.SQRT1_2;
    const absSX = Math.abs(screenX);
    const pull = absSX > 4.4 ? -Math.sign(screenX) * Math.min(1.42, (absSX - 4.4) * 0.44) : 0;
    const isOuterCorner = layout.index === 10 || layout.index === 30;
    const plaqueW = isOuterCorner ? 1.84 : absSX > 5.4 ? 1.94 : 2.08;
    spotPlaque.scale.set(plaqueW, plaqueW * 0.5, 1);
    spotPlaque.position.x = pull * Math.SQRT1_2;
    spotPlaque.position.z = -pull * Math.SQRT1_2;
    spotPlaqueBaseY = layout.index === 20 ? 2.12 : 2.38;
    spotPlaque.position.y = spotPlaqueBaseY;

    if (info && (info.title || info.valueText)) {
      const key = `${info.title}|${info.valueText}|${accentHex}|${info.subText ?? ''}`;
      if (spotPlaqueKey !== key) {
        spotPlaqueKey = key;
        spotPlaqueMat.map = createSpotlightPlaqueTexture({
          title: info.title,
          valueText: info.valueText,
          accentHex,
          subText: info.subText,
        });
        spotPlaqueMat.needsUpdate = true;
      }
      spotHasPlaque = true;
      spotPlaque.visible = true;
    } else {
      spotHasPlaque = false;
      spotPlaque.visible = false;
    }

    spotActive = true;
    spotGroup.visible = true;
  }

  function setDimOverlay(opacity: number): void {
    targetDim = Math.max(0, Math.min(0.75, opacity || 0));
  }

  function spawnJailBars(x: number, z: number, duration = 1.35): void {
    const g = new THREE.Group();
    g.position.set(x, 3.8, z);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x263142,
      metalness: 0.84,
      roughness: 0.24,
      transparent: true,
      opacity: 1,
    });

    const barCount = 8;
    const radius = 0.49;
    for (let i = 0; i < barCount; i++) {
      const a = (i / barCount) * Math.PI * 2;
      const bar = new THREE.Mesh(barGeo, mat);
      bar.position.set(Math.cos(a) * radius, 0.95, Math.sin(a) * radius);
      bar.castShadow = true;
      bar.renderOrder = 9;
      g.add(bar);
    }

    for (const cy of [0.14, 0.96, 1.82] as const) {
      const collar = new THREE.Mesh(collarGeo, mat);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = cy;
      collar.renderOrder = 9;
      g.add(collar);
    }

    // Twin flashing red & blue police strobe sprites crowning the slamming cage
    const redMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xff2a3b,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const redStrobe = new THREE.Sprite(redMat);
    redStrobe.position.set(-0.28, 1.98, 0);
    redStrobe.scale.setScalar(0.95);
    redStrobe.renderOrder = 10;
    g.add(redStrobe);

    const blueMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const blueStrobe = new THREE.Sprite(blueMat);
    blueStrobe.position.set(0.28, 1.98, 0);
    blueStrobe.scale.setScalar(0.95);
    blueStrobe.renderOrder = 10;
    g.add(blueStrobe);

    group.add(g);
    jailBarsList.push({
      group: g,
      mat,
      redStrobe,
      blueStrobe,
      redMat,
      blueMat,
      x,
      z,
      impactFired: false,
      age: 0,
      duration: Math.max(0.55, duration),
    });
  }

  function spawnAirportFlightTrail(
    from: Point3Like,
    to: Point3Like,
    duration = 1.15
  ): void {
    const start = new THREE.Vector3(from.x, (from.y ?? 0.35) + 0.55, from.z);
    const end = new THREE.Vector3(to.x, (to.y ?? 0.35) + 0.55, to.z);
    const dist = start.distanceTo(end);
    const arcHeight = Math.max(3.6, Math.min(5.8, 3.2 + dist * 0.14));

    const jetGroup = buildSoaringJetMesh(jetWhiteMat, jetCyanMat, jetGlowMat);
    jetGroup.position.copy(start);
    jetGroup.scale.setScalar(1.35);
    jetGroup.renderOrder = 9;
    group.add(jetGroup);

    // Takeoff cyan burst
    spawnShockwave(start.x, 0.08, start.z, '#38bdf8', 2.6, 0.55);
    spawnSparkles(start.x, 0.6, start.z, '#7dd3fc', 16, 1.6);

    flights.push({
      jetGroup,
      from: start,
      to: end,
      arcHeight,
      age: 0,
      duration: Math.max(0.45, duration),
      contrailAccum: 0,
    });
  }

  function setFestivalTile(index: number | null, multiplier = 2): void {
    if (index === null || index === undefined || Number.isNaN(index)) {
      festActive = false;
      festGroup.visible = false;
      return;
    }
    const layout = getTileLayout(index);
    const mult = Math.max(2, Math.min(5, Math.trunc(multiplier || 2)));
    festGroup.position.set(layout.x, 0, layout.z);

    // Keep floating 🏆 ×N hologram badge cleanly inside 390px viewport even on outer-edge tiles
    const screenX = (layout.x - layout.z) * Math.SQRT1_2;
    const absSX = Math.abs(screenX);
    const pull = absSX > 4.8 ? -Math.sign(screenX) * Math.min(0.95, (absSX - 4.8) * 0.36) : 0;
    festBadge.position.x = pull * Math.SQRT1_2;
    festBadge.position.z = -pull * Math.SQRT1_2;

    if (festMultCurrent !== mult) {
      festMultCurrent = mult;
      festBadgeMat.map = createFestivalBadgeTexture(mult);
      festBadgeMat.needsUpdate = true;
    }
    festActive = true;
    festGroup.visible = true;
  }

  function spawnFestivalBurst(x: number, y: number, z: number): void {
    const baseY = Math.max(0.08, y);
    spawnShockwave(x, baseY, z, '#ffd43b', 3.4, 0.72);
    spawnShockwave(x, baseY + 0.04, z, '#ff5c93', 2.7, 0.62);
    spawnShockwave(x, baseY + 0.08, z, '#38bdf8', 2.1, 0.52);

    const palette = ['#ffd43b', '#ff6b6b', '#38bdf8', '#34d399', '#c084fc'];
    for (let k = 0; k < palette.length; k++) {
      spawnSparkles(x, baseY + 0.75 + k * 0.14, z, palette[k], 10, 2.3);
    }
  }

  function spawnUpgradeBurst(x: number, y: number, z: number, isHotel = false): void {
    const baseY = Math.max(0.08, y);
    spawnShockwave(x, baseY, z, isHotel ? '#ff4d6d' : '#22c55e', isHotel ? 3.1 : 2.35, 0.62);
    spawnShockwave(x, baseY + 0.04, z, '#ffd43b', isHotel ? 2.4 : 1.85, 0.52);
    spawnSparkles(
      x,
      baseY + (isHotel ? 0.95 : 0.65),
      z,
      '#ffd43b',
      isHotel ? 24 : 16,
      isHotel ? 2.4 : 1.75
    );
    spawnSparkles(
      x,
      baseY + 0.7,
      z,
      isHotel ? '#ff5c77' : '#52e38f',
      isHotel ? 14 : 10,
      isHotel ? 2.0 : 1.4
    );

    // Stylized floating golden hammer-star crest popping & knocking above the upgraded tile!
    const hg = new THREE.Group();
    const originY = baseY + (isHotel ? 1.15 : 0.85);
    hg.position.set(x, originY, z);

    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.038, 0.46, 8),
      woodHandleMat
    );
    handle.position.y = -0.05;
    hg.add(handle);

    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.15, 0.15),
      isHotel ? brightStarMat : goldHeroMat
    );
    head.position.y = 0.2;
    hg.add(head);

    const starCrest = new THREE.Mesh(
      new THREE.OctahedronGeometry(isHotel ? 0.17 : 0.12, 0),
      brightStarMat
    );
    starCrest.position.set(0, 0.42, 0);
    hg.add(starCrest);

    group.add(hg);
    upgradeHammers.push({
      group: hg,
      originY,
      age: 0,
      duration: isHotel ? 0.95 : 0.78,
    });
  }

  function update(dt: number, t: number): void {
    const safeDt = Math.min(0.1, Math.max(0, dt));

    // Smooth dim overlay
    if (Math.abs(currentDim - targetDim) > 0.002) {
      currentDim += (targetDim - currentDim) * Math.min(1, safeDt * 10);
    } else {
      currentDim = targetDim;
    }
    dimMat.opacity = currentDim;
    dimMesh.visible = currentDim > 0.003;

    // 1. Target beacon pulse & fade (soft translucent golden/accent glow)
    const targetAlpha = beaconActive ? 1 : 0;
    beaconAlpha += (targetAlpha - beaconAlpha) * Math.min(1, safeDt * 9);
    if (beaconAlpha > 0.005) {
      const pulse = 0.86 + Math.sin(t * 5.2) * 0.14;
      beaconGroup.visible = true;
      beaconBeamMat.opacity = 0.16 * beaconAlpha * pulse;
      beaconCoreMat.opacity = 0.1 * beaconAlpha * pulse;
      beaconRingMat.opacity = 0.62 * beaconAlpha * pulse;
      beaconGlowMat.opacity = 0.2 * beaconAlpha;
      beaconRing.rotation.z = t * 1.4;
      beaconBeam.rotation.y = -t * 0.85;
      beaconCore.rotation.y = t * 1.2;
    } else {
      beaconGroup.visible = false;
    }

    // 2. Active illuminated vertical spotlight beam + floating billboard plaque
    const spotTarget = spotActive ? 1 : 0;
    spotAlpha += (spotTarget - spotAlpha) * Math.min(1, safeDt * 10);
    if (spotAlpha > 0.005) {
      const pulse = 0.88 + Math.sin(t * 4.4) * 0.12;
      spotGroup.visible = true;
      spotOuterMat.opacity = 0.17 * spotAlpha * pulse;
      spotInnerMat.opacity = 0.11 * spotAlpha * pulse;
      spotRingMat.opacity = 0.64 * spotAlpha * pulse;
      spotFloorMat.opacity = 0.2 * spotAlpha;
      spotMoteMat.opacity = 0.64 * spotAlpha;
      spotPlaqueMat.opacity = spotHasPlaque ? spotAlpha : 0;

      spotOuterBeam.rotation.y = t * 0.72;
      spotInnerBeam.rotation.y = -t * 1.15;
      spotRing.rotation.z = -t * 1.35;
      spotPlaque.position.y = spotPlaqueBaseY + Math.sin(t * 2.8) * 0.08;

      for (let i = 0; i < spotMoteCount; i++) {
        const phase = ((t * 0.62 + i / spotMoteCount) % 1 + 1) % 1;
        const a = t * 1.9 + i * 1.35;
        const r = 0.34 + (1 - phase) * 0.22;
        spotMotes[i].position.set(Math.cos(a) * r, 0.2 + phase * 2.1, Math.sin(a) * r);
      }
    } else {
      spotGroup.visible = false;
    }

    // 3. Persistent Hosted Festival Tile 3D Aura (soft golden translucent rim + spinning trophy)
    if (festActive) {
      const pulse = 0.86 + Math.sin(t * 3.8) * 0.14;
      festOuterMat.opacity = 0.17 * pulse;
      festInnerMat.opacity = 0.11 * pulse;
      festRingMat.opacity = 0.66 * pulse;
      festMoteMat.opacity = 0.72;
      festOuterBeam.rotation.y = t * 0.65;
      festInnerBeam.rotation.y = -t * 1.05;
      festRing.rotation.z = t * 1.15;

      festTrophyBuilt.root.rotation.y = t * 1.55;
      festTrophyBuilt.root.position.y = 1.46 + Math.sin(t * 2.6) * 0.09;
      festTrophyBuilt.star.rotation.y = -t * 2.8;
      festBadge.position.y = 2.52 + Math.sin(t * 2.6 + 0.8) * 0.07;

      for (let i = 0; i < festMoteCount; i++) {
        const phase = ((t * 0.55 + i / festMoteCount) % 1 + 1) % 1;
        const a = t * 2.1 + i * 1.1;
        const r = 0.42 + Math.sin(phase * Math.PI) * 0.22;
        festMotes[i].position.set(Math.cos(a) * r, 0.2 + phase * 2.3, Math.sin(a) * r);
      }
    }

    // 4. Shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.age += safeDt;
      const u = sw.age / sw.duration;
      if (u >= 1) {
        group.remove(sw.mesh);
        sw.mat.dispose();
        shockwaves.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - u, 3);
      sw.mesh.scale.setScalar(0.2 + (sw.maxScale - 0.2) * ease);
      sw.mat.opacity = Math.pow(1 - u, 1.5) * 0.92;
    }

    // 5. Sparkles & contrails
    for (let i = sparkles.length - 1; i >= 0; i--) {
      const sp = sparkles[i];
      sp.age += safeDt;
      const u = sp.age / sp.duration;
      if (u >= 1) {
        group.remove(sp.sprite);
        sp.mat.dispose();
        sparkles.splice(i, 1);
        continue;
      }
      sp.vel.y -= sp.gravity * safeDt;
      sp.sprite.position.addScaledVector(sp.vel, safeDt);
      sp.mat.rotation += sp.spin * safeDt;
      const twinkle = 0.72 + Math.sin(t * 24 + i * 1.7) * 0.28;
      const fade = u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8;
      sp.sprite.scale.setScalar(sp.baseScale * (0.4 + 0.6 * fade) * twinkle);
      sp.mat.opacity = Math.max(0, fade);
    }

    // 6. Arcing coin streams
    for (let i = coins.length - 1; i >= 0; i--) {
      const c = coins[i];
      c.age += safeDt;
      if (c.age < c.delay) continue;
      const u = (c.age - c.delay) / c.duration;
      if (u >= 1) {
        group.remove(c.mesh);
        coins.splice(i, 1);
        continue;
      }
      c.mesh.visible = true;
      c.mesh.position.lerpVectors(c.from, c.to, u);
      c.mesh.position.y += 4 * c.arcHeight * u * (1 - u);
      c.mesh.rotation.x += c.spinVel.x * safeDt;
      c.mesh.rotation.y += c.spinVel.y * safeDt;
      c.mesh.rotation.z += c.spinVel.z * safeDt;
      const scale = u < 0.12 ? u / 0.12 : u > 0.85 ? (1 - u) / 0.15 : 1;
      c.mesh.scale.setScalar(Math.max(0.05, scale));
    }

    // 7. Slamming heavy iron Jail cage with spark impact & police strobe burst
    for (let i = jailBarsList.length - 1; i >= 0; i--) {
      const jb = jailBarsList[i];
      jb.age += safeDt;
      const u = jb.age / jb.duration;
      if (u >= 1) {
        group.remove(jb.group);
        jb.mat.dispose();
        jb.redMat.dispose();
        jb.blueMat.dispose();
        jailBarsList.splice(i, 1);
        continue;
      }

      if (u < 0.18) {
        const drop = u / 0.18;
        jb.group.position.y = 3.8 * (1 - drop * drop * drop);
        jb.mat.opacity = 1;
      } else {
        if (!jb.impactFired) {
          jb.impactFired = true;
          spawnShockwave(jb.x, 0.08, jb.z, '#ff2a3b', 2.6, 0.48);
          spawnShockwave(jb.x, 0.1, jb.z, '#38bdf8', 2.0, 0.42);
          spawnSparkles(jb.x, 0.35, jb.z, '#ffd43b', 18, 1.45);
        }
        if (u < 0.34) {
          const bounce = Math.sin(((u - 0.18) / 0.16) * Math.PI);
          jb.group.position.y = bounce * 0.24;
          jb.group.rotation.z = Math.sin(u * 95) * 0.055 * (1 - (u - 0.18) / 0.16);
        } else {
          jb.group.position.y = 0;
          jb.group.rotation.z = 0;
          const fadeU = u > 0.72 ? (u - 0.72) / 0.28 : 0;
          jb.mat.opacity = 1 - fadeU;
        }
      }

      // Alternating flashing RED/BLUE siren strobe burst
      const fadeEnv = u > 0.72 ? 1 - (u - 0.72) / 0.28 : 1;
      const strobe = Math.sin(jb.age * 28);
      jb.redMat.opacity = Math.max(0, strobe) * 0.92 * fadeEnv;
      jb.blueMat.opacity = Math.max(0, -strobe) * 0.92 * fadeEnv;
    }

    // 8. Soaring 3D Airport Jet Airplane + glowing contrail sparkle trail
    for (let i = flights.length - 1; i >= 0; i--) {
      const fl = flights[i];
      fl.age += safeDt;
      const u = Math.min(1, fl.age / fl.duration);

      tmpPosA.lerpVectors(fl.from, fl.to, u);
      tmpPosA.y += 4 * fl.arcHeight * u * (1 - u);
      fl.jetGroup.position.copy(tmpPosA);

      // Look slightly ahead along the parabolic flight curve so nose pitches up on takeoff & down on landing!
      const uNext = Math.min(1, u + 0.04);
      tmpPosB.lerpVectors(fl.from, fl.to, uNext);
      tmpPosB.y += 4 * fl.arcHeight * uNext * (1 - uNext);
      if (tmpPosB.distanceToSquared(tmpPosA) > 1e-6) {
        fl.jetGroup.lookAt(tmpPosB);
        fl.jetGroup.rotateZ(Math.sin(u * Math.PI) * 0.24);
      }

      // Smooth takeoff/landing scale curve
      const sc = u < 0.1 ? 0.5 + (u / 0.1) * 0.85 : u > 0.88 ? 1.35 * ((1 - u) / 0.12) : 1.35;
      fl.jetGroup.scale.setScalar(Math.max(0.05, sc));

      fl.contrailAccum += safeDt;
      if (fl.contrailAccum >= 0.028 && u < 0.94) {
        fl.contrailAccum = 0;
        spawnContrailPuff(tmpPosA);
      }

      if (u >= 1) {
        spawnShockwave(fl.to.x, 0.08, fl.to.z, '#38bdf8', 2.8, 0.55);
        spawnSparkles(fl.to.x, 0.7, fl.to.z, '#7dd3fc', 20, 1.8);
        group.remove(fl.jetGroup);
        // Dispose per-flight geometries while preserving shared materials
        fl.jetGroup.traverse((n) => {
          const m = n as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
        });
        flights.splice(i, 1);
      }
    }

    // 9. Popping Golden Upgrade Hammer-Star Crest
    for (let i = upgradeHammers.length - 1; i >= 0; i--) {
      const uh = upgradeHammers[i];
      uh.age += safeDt;
      const u = uh.age / uh.duration;
      if (u >= 1) {
        group.remove(uh.group);
        uh.group.traverse((n) => {
          const m = n as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
        });
        upgradeHammers.splice(i, 1);
        continue;
      }
      // Double celebratory hammer swing + rise + pop-out
      uh.group.position.y = uh.originY + Math.sin(u * Math.PI * 0.85) * 0.95;
      uh.group.rotation.y = u * Math.PI * 2.5;
      uh.group.rotation.z = Math.sin(u * Math.PI * 4) * 0.45 * (1 - u);
      const sc = u < 0.18 ? u / 0.18 : u > 0.72 ? (1 - u) / 0.28 : 1.05;
      uh.group.scale.setScalar(Math.max(0.05, sc));
    }
  }

  function dispose(): void {
    for (const sw of shockwaves) {
      group.remove(sw.mesh);
      sw.mat.dispose();
    }
    shockwaves.length = 0;

    for (const sp of sparkles) {
      group.remove(sp.sprite);
      sp.mat.dispose();
    }
    sparkles.length = 0;

    for (const c of coins) {
      group.remove(c.mesh);
    }
    coins.length = 0;

    for (const jb of jailBarsList) {
      group.remove(jb.group);
      jb.mat.dispose();
      jb.redMat.dispose();
      jb.blueMat.dispose();
    }
    jailBarsList.length = 0;

    for (const fl of flights) {
      group.remove(fl.jetGroup);
      fl.jetGroup.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    }
    flights.length = 0;

    for (const uh of upgradeHammers) {
      group.remove(uh.group);
      uh.group.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    }
    upgradeHammers.length = 0;

    // Dispose fest trophy geometries cleanly (shared materials disposed right below)
    festTrophyBuilt.root.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });

    planeGeo.dispose();
    coinGeo.dispose();
    barGeo.dispose();
    collarGeo.dispose();
    beamOuterGeo.dispose();
    beamInnerGeo.dispose();

    coinMat.dispose();
    goldHeroMat.dispose();
    darkBronzeMat.dispose();
    brightStarMat.dispose();
    jetWhiteMat.dispose();
    jetCyanMat.dispose();
    jetGlowMat.dispose();
    woodHandleMat.dispose();
    dimMat.dispose();

    beaconBeamMat.dispose();
    beaconCoreMat.dispose();
    beaconRingMat.dispose();
    beaconGlowMat.dispose();

    spotOuterMat.dispose();
    spotInnerMat.dispose();
    spotRingMat.dispose();
    spotFloorMat.dispose();
    spotMoteMat.dispose();
    spotPlaqueMat.dispose();

    festOuterMat.dispose();
    festInnerMat.dispose();
    festRingMat.dispose();
    festMoteMat.dispose();
    festBadgeMat.dispose();
  }

  return {
    group,
    spawnShockwave,
    spawnSparkles,
    spawnCoinStream,
    setTargetBeacon,
    setActiveSpotlight,
    setDimOverlay,
    spawnJailBars,
    spawnAirportFlightTrail,
    setFestivalTile,
    spawnFestivalBurst,
    spawnUpgradeBurst,
    update,
    dispose,
  };
}
