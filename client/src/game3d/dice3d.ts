import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createDieFaceTexture, createSoftGlowTexture } from './textures';
import type { DieFaceStyle, DieFaceValue } from './textures';

export interface DiceRollOptions {
  onBounce?: (index: number, pos: THREE.Vector3) => void;
  onComplete?: (values: [number, number]) => void;
}

export interface DicePair {
  group: THREE.Group;
  roll(target: [number, number], opts?: DiceRollOptions): void;
  setIdleValues(values: [number, number] | null): void;
  isRolling(): boolean;
  update(dt: number, t: number): void;
  dispose(): void;
}

/**
 * Exact BoxGeometry / RoundedBoxGeometry material index order:
 *   0: +X, 1: -X, 2: +Y, 3: -Y, 4: +Z, 5: -Z
 * Opposite faces always sum to 7 (3+4, 1+6, 2+5).
 */
export const DIE_FACE_ORDER: readonly DieFaceValue[] = [3, 4, 1, 6, 2, 5];

export const DIE_SIZE = 1.02;
const DIE_REST_Y = DIE_SIZE / 2;
const ROLL_DURATION = 0.92;
const BOUNCE_1_U = 0.44;
const BOUNCE_2_U = 0.72;

const WORLD_UP = new THREE.Vector3(0, 1, 0);

// Base Euler rotation bringing each face value's local normal strictly onto +Y (0, 1, 0).
const FACE_TOP_EULERS: Record<DieFaceValue, readonly [number, number, number]> = {
  1: [0, 0, 0], // +Y -> +Y
  6: [Math.PI, 0, 0], // -Y -> +Y
  2: [-Math.PI / 2, 0, 0], // +Z -> +Y
  5: [Math.PI / 2, 0, 0], // -Z -> +Y
  3: [0, 0, Math.PI / 2], // +X -> +Y
  4: [0, 0, -Math.PI / 2], // -X -> +Y
};

function clampDieValue(v: number): DieFaceValue {
  const n = Math.max(1, Math.min(6, Math.round(Number(v) || 1)));
  return n as DieFaceValue;
}

/**
 * Returns a quaternion that puts `value` strictly facing world +Y, then spins around world +Y by `yaw`.
 */
export function getDieTopQuaternion(
  value: DieFaceValue,
  yaw = Math.PI / 4
): THREE.Quaternion {
  const [ex, ey, ez] = FACE_TOP_EULERS[clampDieValue(value)];
  const qFace = new THREE.Quaternion().setFromEuler(new THREE.Euler(ex, ey, ez, 'XYZ'));
  const qYaw = new THREE.Quaternion().setFromAxisAngle(WORLD_UP, yaw);
  return qYaw.multiply(qFace);
}

interface SingleDieState {
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
  aura: THREE.Mesh;
  auraMat: THREE.MeshBasicMaterial;
  startPos: THREE.Vector3;
  midPos: THREE.Vector3;
  endPos: THREE.Vector3;
  finalQuat: THREE.Quaternion;
  spinTotal: THREE.Vector3;
  restYaw: number;
  bounce1Done: boolean;
  bounce2Done: boolean;
  delay: number;
}

// Side-by-side along screen-right R = (+1, 0, -1)/sqrt(2), well clear of corner-to-corner contact.
const REST_POSITIONS: readonly [THREE.Vector3, THREE.Vector3] = [
  new THREE.Vector3(-0.62, DIE_REST_Y, 0.62),
  new THREE.Vector3(0.62, DIE_REST_Y, -0.62),
];

const REST_YAWS: readonly [number, number] = [
  Math.PI / 4 + 0.16,
  Math.PI / 4 - 0.18,
];

export function createDicePair(
  style: DieFaceStyle = 'ruby',
  maxAnisotropy = 4
): DicePair {
  const group = new THREE.Group();
  group.name = 'dice-pair';
  group.visible = false;

  const dieGeo = new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 4, 0.13);
  const discGeo = new THREE.PlaneGeometry(1, 1);

  const faceMats: THREE.MeshStandardMaterial[] = DIE_FACE_ORDER.map((val) => {
    const tex = createDieFaceTexture(val, style, maxAnisotropy);
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: style === 'cyber' ? 0.16 : style === 'ruby' ? 0.2 : 0.26,
      metalness: style === 'cyber' ? 0.42 : style === 'ruby' ? 0.16 : 0.06,
      emissive: new THREE.Color(
        style === 'cyber' ? 0x06354d : style === 'ruby' ? 0x6b0b18 : 0x2a2015
      ),
      emissiveIntensity: style === 'cyber' ? 0.42 : style === 'ruby' ? 0.34 : 0.08,
    });
  });

  const shadowTex = createSoftGlowTexture('#0a0408');
  const auraTex = createSoftGlowTexture(style === 'cyber' ? '#00f0ff' : '#ffcf56');

  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    color: 0x0a0308,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });

  const dice: SingleDieState[] = [0, 1].map((idx) => {
    const mesh = new THREE.Mesh(dieGeo, faceMats);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.renderOrder = 4;
    mesh.position.copy(REST_POSITIONS[idx]);
    mesh.quaternion.copy(getDieTopQuaternion((idx + 1) as DieFaceValue, REST_YAWS[idx]));
    group.add(mesh);

    const shadow = new THREE.Mesh(discGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(REST_POSITIONS[idx].x, 0.02, REST_POSITIONS[idx].z);
    shadow.scale.setScalar(1.65);
    shadow.renderOrder = 3;
    group.add(shadow);

    const auraMat = new THREE.MeshBasicMaterial({
      map: auraTex,
      color: style === 'cyber' ? 0x00f0ff : style === 'ruby' ? 0xffd166 : 0xfff3bf,
      transparent: true,
      opacity: style === 'cyber' ? 0.62 : 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const aura = new THREE.Mesh(discGeo, auraMat);
    aura.rotation.x = -Math.PI / 2;
    aura.position.set(REST_POSITIONS[idx].x, 0.026, REST_POSITIONS[idx].z);
    aura.scale.setScalar(2.35);
    aura.renderOrder = 3;
    group.add(aura);

    return {
      mesh,
      shadow,
      aura,
      auraMat,
      startPos: new THREE.Vector3(),
      midPos: new THREE.Vector3(),
      endPos: REST_POSITIONS[idx].clone(),
      finalQuat: mesh.quaternion.clone(),
      spinTotal: new THREE.Vector3(),
      restYaw: REST_YAWS[idx],
      bounce1Done: false,
      bounce2Done: false,
      delay: idx === 0 ? 0 : 0.04,
    };
  });

  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpSpinQuat = new THREE.Quaternion();
  const tmpBouncePos = new THREE.Vector3();

  let rolling = false;
  let elapsed = 0;
  let currentValues: [DieFaceValue, DieFaceValue] = [1, 2];
  let activeOpts: DiceRollOptions | undefined;
  let settleFlash = 0;
  let bounceCounter = 0;

  function roll(target: [number, number], opts?: DiceRollOptions): void {
    const v0 = clampDieValue(target[0]);
    const v1 = clampDieValue(target[1]);
    currentValues = [v0, v1];
    activeOpts = opts;
    rolling = true;
    elapsed = 0;
    bounceCounter = 0;
    settleFlash = 0;
    group.visible = true;

    const vals: [DieFaceValue, DieFaceValue] = [v0, v1];
    for (let i = 0; i < 2; i++) {
      const d = dice[i];
      const jitterYaw = (Math.random() - 0.5) * 0.28;
      d.restYaw = REST_YAWS[i] + jitterYaw;
      d.finalQuat.copy(getDieTopQuaternion(vals[i], d.restYaw));

      // Slight natural variation in landing spot while keeping safe separation
      const dir = i === 0 ? -1 : 1;
      const spread = 0.62 + (Math.random() - 0.5) * 0.08;
      const perp = (Math.random() - 0.5) * 0.26;
      d.endPos.set(dir * spread + perp, DIE_REST_Y, -dir * spread + perp);

      // Launch high from the upper courtyard flanks curving toward the center arena
      d.startPos.set(
        dir * 2.15 + (Math.random() - 0.5) * 0.5,
        4.2 + i * 0.45,
        -dir * 1.45 - 1.55 + (Math.random() - 0.5) * 0.4
      );
      d.midPos.lerpVectors(d.startPos, d.endPos, 0.72);
      d.midPos.y = DIE_REST_Y;

      const sx = (i === 0 ? 1 : -1) * (3 + Math.floor(Math.random() * 2)) * Math.PI * 2;
      const sy = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.floor(Math.random() * 2)) * Math.PI * 2;
      const sz = (i === 0 ? -1 : 1) * (2 + Math.floor(Math.random() * 2)) * Math.PI * 2;
      d.spinTotal.set(sx * 0.85, sy * 0.65, sz * 0.75);

      d.bounce1Done = false;
      d.bounce2Done = false;
      d.mesh.position.copy(d.startPos);
      d.mesh.visible = true;
    }
  }

  function setIdleValues(values: [number, number] | null): void {
    rolling = false;
    activeOpts = undefined;
    if (!values) {
      group.visible = false;
      return;
    }
    const v0 = clampDieValue(values[0]);
    const v1 = clampDieValue(values[1]);
    currentValues = [v0, v1];
    group.visible = true;
    const vals: [DieFaceValue, DieFaceValue] = [v0, v1];
    for (let i = 0; i < 2; i++) {
      const d = dice[i];
      d.endPos.copy(REST_POSITIONS[i]);
      d.restYaw = REST_YAWS[i];
      d.finalQuat.copy(getDieTopQuaternion(vals[i], d.restYaw));
      d.mesh.position.copy(d.endPos);
      d.mesh.quaternion.copy(d.finalQuat);
      d.shadow.position.set(d.endPos.x, 0.02, d.endPos.z);
      d.shadow.scale.setScalar(1.65);
      d.aura.position.set(d.endPos.x, 0.026, d.endPos.z);
      d.aura.scale.setScalar(2.35);
      d.auraMat.opacity = 0.45;
    }
  }

  function update(dt: number, t: number): void {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    if (!group.visible) return;

    if (rolling) {
      elapsed += safeDt;
      let allDone = true;

      for (let i = 0; i < 2; i++) {
        const d = dice[i];
        const localT = Math.max(0, elapsed - d.delay);
        const u = Math.min(1, localT / ROLL_DURATION);
        if (u < 1) allDone = false;

        // Horizontal ease-out trajectory
        const hEase = 1 - Math.pow(1 - u, 2.35);
        const px = THREE.MathUtils.lerp(d.startPos.x, d.endPos.x, hEase);
        const pz = THREE.MathUtils.lerp(d.startPos.z, d.endPos.z, hEase);

        // Two crisp juicy parabolic bounces + gentle micro-settle hop
        let py = DIE_REST_Y;
        if (u < BOUNCE_1_U) {
          const p = u / BOUNCE_1_U;
          // Drop from startPos.y with slight upward toss apex
          const linear = THREE.MathUtils.lerp(d.startPos.y, DIE_REST_Y, p * p);
          const toss = Math.sin(p * Math.PI) * 0.9;
          py = linear + toss;
        } else if (u < BOUNCE_2_U) {
          if (!d.bounce1Done) {
            d.bounce1Done = true;
            tmpBouncePos.set(px, 0.08, pz);
            activeOpts?.onBounce?.(bounceCounter++, tmpBouncePos.clone());
          }
          const p = (u - BOUNCE_1_U) / (BOUNCE_2_U - BOUNCE_1_U);
          py = DIE_REST_Y + Math.sin(p * Math.PI) * 1.12;
        } else {
          if (!d.bounce2Done) {
            d.bounce2Done = true;
            tmpBouncePos.set(px, 0.08, pz);
            activeOpts?.onBounce?.(bounceCounter++, tmpBouncePos.clone());
          }
          const p = (u - BOUNCE_2_U) / (1 - BOUNCE_2_U);
          py = DIE_REST_Y + Math.sin(p * Math.PI) * 0.24;
        }

        d.mesh.position.set(px, py, pz);

        // Smooth decaying multi-axis tumble converging cleanly to exact finalQuat at u = 1
        if (u >= 1) {
          d.mesh.quaternion.copy(d.finalQuat);
        } else {
          const rem = Math.pow(1 - u, 1.95);
          tmpEuler.set(d.spinTotal.x * rem, d.spinTotal.y * rem, d.spinTotal.z * rem);
          tmpSpinQuat.setFromEuler(tmpEuler);
          d.mesh.quaternion.copy(tmpSpinQuat).multiply(d.finalQuat);
        }

        // Grounded contact shadow & warm glowing aura
        const height = Math.max(0, py - DIE_REST_Y);
        const sFactor = Math.max(0.55, 1.65 - height * 0.2);
        d.shadow.position.set(px, 0.02, pz);
        d.shadow.scale.setScalar(sFactor);

        d.aura.position.set(px, 0.026, pz);
        d.aura.scale.setScalar(1.9 + (1 - Math.min(1, height / 3)) * 0.65);
        d.auraMat.opacity = 0.22 + (1 - Math.min(1, height / 3)) * 0.5;
      }

      if (allDone) {
        rolling = false;
        settleFlash = 1.0;
        const cb = activeOpts?.onComplete;
        activeOpts = undefined;
        cb?.([currentValues[0], currentValues[1]]);
      }
    } else {
      // Gentle radiant breathing aura while resting
      settleFlash = Math.max(0, settleFlash - safeDt * 1.9);
      const breath = 0.5 + Math.sin(t * 3.1) * 0.5;
      for (let i = 0; i < 2; i++) {
        const d = dice[i];
        const scale = 2.25 + breath * 0.24 + settleFlash * 0.65;
        d.aura.scale.setScalar(scale);
        d.auraMat.opacity = 0.36 + breath * 0.2 + settleFlash * 0.42;
      }
    }

    const baseEmissive = style === 'ruby' ? 0.36 : 0.08;
    const emissiveBoost = rolling ? 0.16 : settleFlash * 0.55;
    for (let i = 0; i < faceMats.length; i++) {
      faceMats[i].emissiveIntensity = baseEmissive + emissiveBoost;
    }
  }

  function dispose(): void {
    dieGeo.dispose();
    discGeo.dispose();
    shadowMat.dispose();
    for (const m of faceMats) {
      m.dispose();
    }
    for (const d of dice) {
      d.auraMat.dispose();
    }
  }

  return {
    group,
    roll,
    setIdleValues,
    isRolling: () => rolling,
    update,
    dispose,
  };
}
