import * as THREE from 'three';
import { getTileLayout } from './constants';
import {
  createRingTexture,
  createSoftGlowTexture,
  createStarTexture,
} from './textures';

export interface Point3Like {
  x: number;
  y?: number;
  z: number;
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
  setDimOverlay(opacity: number): void;
  spawnJailBars(x: number, z: number, duration?: number): void;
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
  age: number;
  duration: number;
}

export function createEffectsManager(): EffectsManager {
  const group = new THREE.Group();
  group.name = 'effects';

  // Shared lightweight geometries owned by this manager (disposed on dispose())
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const coinGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.048, 14);
  const barGeo = new THREE.CylinderGeometry(0.026, 0.026, 1.85, 8);
  const collarGeo = new THREE.TorusGeometry(0.48, 0.03, 8, 24);
  const beamGeo = new THREE.CylinderGeometry(0.62, 0.48, 2.8, 20, 1, true);
  beamGeo.translate(0, 1.4, 0);

  const ringTex = createRingTexture('#ffffff');
  const glowTex = createSoftGlowTexture('#ffffff');
  const starTex = createStarTexture();

  const coinMat = new THREE.MeshStandardMaterial({
    color: 0xffd43b,
    metalness: 0.82,
    roughness: 0.2,
    emissive: 0xd98200,
    emissiveIntensity: 0.42,
  });

  // Subtle board dim overlay (sits just above tiles so 3D dice, beacon & mascots pop!)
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

  // Target landing tile beacon (glowing vertical light shaft + pulsing ring)
  const beaconGroup = new THREE.Group();
  beaconGroup.visible = false;
  const beaconBeamMat = new THREE.MeshBasicMaterial({
    color: 0xffe066,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beaconBeam = new THREE.Mesh(beamGeo, beaconBeamMat);
  beaconBeam.renderOrder = 6;
  beaconGroup.add(beaconBeam);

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

  const shockwaves: ShockwaveItem[] = [];
  const sparkles: SparkleItem[] = [];
  const coins: CoinItem[] = [];
  const jailBarsList: JailBarsItem[] = [];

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
    const total = Math.max(1, Math.min(48, Math.trunc(count)));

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
        age: 0,
        duration: 0.48 + Math.random() * 0.38,
        baseScale,
        spin: (Math.random() - 0.5) * 6,
      });
    }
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
    beaconRingMat.color.copy(col);
    beaconGlowMat.color.copy(col).lerp(new THREE.Color(0xffffff), 0.35);

    const sx = layout.side === 'corner' ? 1.38 : Math.min(layout.width, layout.depth) * 1.1;
    beaconGroup.position.set(layout.x, 0, layout.z);
    beaconBeam.scale.set(sx * 0.72, 1, sx * 0.72);
    beaconRing.scale.setScalar(sx * 1.45);
    beaconGlow.scale.setScalar(sx * 1.75);
    beaconActive = true;
    beaconGroup.visible = true;
  }

  function setDimOverlay(opacity: number): void {
    targetDim = Math.max(0, Math.min(0.75, opacity || 0));
  }

  function spawnJailBars(x: number, z: number, duration = 1.15): void {
    const g = new THREE.Group();
    g.position.set(x, 3.4, z);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x3b4252,
      metalness: 0.78,
      roughness: 0.28,
      transparent: true,
      opacity: 1,
    });

    const barCount = 8;
    const radius = 0.48;
    for (let i = 0; i < barCount; i++) {
      const a = (i / barCount) * Math.PI * 2;
      const bar = new THREE.Mesh(barGeo, mat);
      bar.position.set(Math.cos(a) * radius, 0.925, Math.sin(a) * radius);
      bar.castShadow = true;
      bar.renderOrder = 9;
      g.add(bar);
    }

    for (const cy of [0.16, 1.76] as const) {
      const collar = new THREE.Mesh(collarGeo, mat);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = cy;
      collar.renderOrder = 9;
      g.add(collar);
    }

    group.add(g);
    jailBarsList.push({
      group: g,
      mat,
      age: 0,
      duration: Math.max(0.45, duration),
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

    // Target beacon pulse & fade
    const targetAlpha = beaconActive ? 1 : 0;
    beaconAlpha += (targetAlpha - beaconAlpha) * Math.min(1, safeDt * 9);
    if (beaconAlpha > 0.005) {
      const pulse = 0.86 + Math.sin(t * 5.2) * 0.14;
      beaconGroup.visible = true;
      beaconBeamMat.opacity = 0.18 * beaconAlpha * pulse;
      beaconRingMat.opacity = 0.88 * beaconAlpha * pulse;
      beaconGlowMat.opacity = 0.42 * beaconAlpha;
      beaconRing.rotation.z = t * 1.4;
      beaconBeam.rotation.y = -t * 0.8;
    } else {
      beaconGroup.visible = false;
    }

    // Shockwaves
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

    // Sparkles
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
      sp.vel.y -= 5.8 * safeDt;
      sp.sprite.position.addScaledVector(sp.vel, safeDt);
      sp.mat.rotation += sp.spin * safeDt;
      const twinkle = 0.72 + Math.sin(t * 24 + i * 1.7) * 0.28;
      const fade = u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8;
      sp.sprite.scale.setScalar(sp.baseScale * (0.4 + 0.6 * fade) * twinkle);
      sp.mat.opacity = Math.max(0, fade);
    }

    // Arcing coin streams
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

    // Slamming jail bars
    for (let i = jailBarsList.length - 1; i >= 0; i--) {
      const jb = jailBarsList[i];
      jb.age += safeDt;
      const u = jb.age / jb.duration;
      if (u >= 1) {
        group.remove(jb.group);
        jb.mat.dispose();
        jailBarsList.splice(i, 1);
        continue;
      }
      if (u < 0.18) {
        const drop = u / 0.18;
        jb.group.position.y = 3.4 * (1 - drop * drop * drop);
        jb.mat.opacity = 1;
      } else if (u < 0.34) {
        const bounce = Math.sin(((u - 0.18) / 0.16) * Math.PI);
        jb.group.position.y = bounce * 0.22;
        jb.group.rotation.z = Math.sin(u * 90) * 0.05 * (1 - (u - 0.18) / 0.16);
      } else {
        jb.group.position.y = 0;
        jb.group.rotation.z = 0;
        const fadeU = u > 0.7 ? (u - 0.7) / 0.3 : 0;
        jb.mat.opacity = 1 - fadeU;
      }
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
    }
    jailBarsList.length = 0;

    planeGeo.dispose();
    coinGeo.dispose();
    barGeo.dispose();
    collarGeo.dispose();
    beamGeo.dispose();
    coinMat.dispose();
    dimMat.dispose();
    beaconBeamMat.dispose();
    beaconRingMat.dispose();
    beaconGlowMat.dispose();
  }

  return {
    group,
    spawnShockwave,
    spawnSparkles,
    spawnCoinStream,
    setTargetBeacon,
    setDimOverlay,
    spawnJailBars,
    update,
    dispose,
  };
}
