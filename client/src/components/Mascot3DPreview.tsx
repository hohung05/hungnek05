import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { AvatarConfig } from '@shared/types.d.ts';
import { MascotAvatar } from './MascotAvatar';
import {
  createMascotRig,
  getAvatarKey,
  type MascotMood,
  type MascotRig,
} from '../game3d/mascotMesh';

export interface Mascot3DPreviewProps {
  avatar: AvatarConfig;
  size?: number;
  mood?: MascotMood;
  interactive?: boolean;
  celebrateKey?: number;
  className?: string;
  onClick?: () => void;
  showHint?: boolean;
}

function createSparkleTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 252, 224, 1)');
  grad.addColorStop(0.35, 'rgba(255, 218, 102, 0.78)');
  grad.addColorStop(1, 'rgba(255, 200, 60, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  ctx.beginPath();
  ctx.moveTo(32, 4);
  ctx.quadraticCurveTo(32, 26, 60, 32);
  ctx.quadraticCurveTo(32, 38, 32, 60);
  ctx.quadraticCurveTo(32, 38, 4, 32);
  ctx.quadraticCurveTo(32, 26, 32, 4);
  ctx.closePath();
  ctx.fillStyle = '#FFFDF2';
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPedestalGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(64, 64, 18, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 232, 138, 0.65)');
  grad.addColorStop(0.55, 'rgba(255, 198, 72, 0.28)');
  grad.addColorStop(1, 'rgba(255, 198, 72, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface SparkleMote {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  radius: number;
  baseY: number;
  angle: number;
  speed: number;
  phase: number;
  baseScale: number;
}

export function Mascot3DPreview({
  avatar,
  size = 160,
  mood = 'idle',
  interactive = false,
  celebrateKey = 0,
  className = '',
  onClick,
  showHint = false,
}: Mascot3DPreviewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<MascotRig | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const onClickRef = useRef(onClick);
  const interactiveRef = useRef(interactive);
  const initialAvatarRef = useRef(avatar);
  const initialMoodRef = useRef(mood);
  const avatarKey = useMemo(() => getAvatarKey(avatar), [avatar]);
  const prevAvatarKeyRef = useRef(avatarKey);
  const prevCelebrateKeyRef = useRef(celebrateKey);
  const mountedRef = useRef(false);

  const [webglFailed, setWebglFailed] = useState(false);
  const [hasDragged, setHasDragged] = useState(false);

  onClickRef.current = onClick;
  interactiveRef.current = interactive;

  // Mount / unmount WebGL scene once (resizes cleanly via separate effect)
  useEffect(() => {
    const host = hostRef.current;
    if (!host || webglFailed) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'default',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.userSelect = 'none';
    host.appendChild(canvas);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();

    // Subtle soft glossy vinyl environment reflections
    let pmrem: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    let roomEnv: RoomEnvironment | null = null;
    try {
      pmrem = new THREE.PMREMGenerator(renderer);
      roomEnv = new RoomEnvironment();
      envTarget = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.42;
    } catch {
      // Optional; 3-point sunlit lighting still renders richly without PMREM
    }

    // Portrait-friendly hero framing (fits tall bunny ears / top hat + turntable + bounce)
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(0, 1.32, 4.4);
    camera.lookAt(0, 0.86, 0);

    // Warm sunlit 3-point lighting
    const hemi = new THREE.HemisphereLight('#FFFBF2', '#8CDCD4', 1.15);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#FFF5E0', 1.9);
    keyLight.position.set(3.1, 5.2, 4.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 14;
    keyLight.shadow.camera.left = -1.35;
    keyLight.shadow.camera.right = 1.35;
    keyLight.shadow.camera.top = 2.0;
    keyLight.shadow.camera.bottom = -1.0;
    keyLight.shadow.bias = -0.0008;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#D8F0FF', 0.65);
    fillLight.position.set(-3.4, 2.2, 2.6);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#FFE29E', 1.25);
    rimLight.position.set(-1.6, 3.6, -4.0);
    scene.add(rimLight);

    // Track local preview assets for strict cleanup
    const localGeos: THREE.BufferGeometry[] = [];
    const localMats: THREE.Material[] = [];
    const localTexs: THREE.Texture[] = [];

    // Sleek floating glossy pastel-gold turntable pedestal
    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    const pedPts = [
      new THREE.Vector2(0.0, -0.145),
      new THREE.Vector2(0.56, -0.145),
      new THREE.Vector2(0.64, -0.095),
      new THREE.Vector2(0.655, -0.025),
      new THREE.Vector2(0.615, 0.002),
      new THREE.Vector2(0.0, 0.002),
    ];
    const pedGeo = new THREE.LatheGeometry(pedPts, 40);
    const pedMat = new THREE.MeshStandardMaterial({
      color: '#FFCF5C',
      roughness: 0.24,
      metalness: 0.45,
      emissive: '#7A4F00',
      emissiveIntensity: 0.16,
    });
    const pedMesh = new THREE.Mesh(pedGeo, pedMat);
    pedMesh.receiveShadow = true;
    stageGroup.add(pedMesh);
    localGeos.push(pedGeo);
    localMats.push(pedMat);

    // Glossy warm cream top inlay
    const topGeo = new THREE.CylinderGeometry(0.545, 0.555, 0.012, 40);
    const topMat = new THREE.MeshStandardMaterial({
      color: '#FFFDF7',
      roughness: 0.28,
      metalness: 0.04,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.position.y = 0.0;
    topMesh.receiveShadow = true;
    stageGroup.add(topMesh);
    localGeos.push(topGeo);
    localMats.push(topMat);

    // Gleaming delicate gold bevel rim
    const rimGeo = new THREE.TorusGeometry(0.585, 0.02, 12, 42);
    const rimMat = new THREE.MeshStandardMaterial({
      color: '#FFE596',
      roughness: 0.18,
      metalness: 0.58,
      emissive: '#6E4700',
      emissiveIntensity: 0.18,
    });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.y = 0.004;
    stageGroup.add(rimMesh);
    localGeos.push(rimGeo);
    localMats.push(rimMat);

    // Soft glowing golden halo beneath turntable
    const glowTex = createPedestalGlowTexture();
    if (glowTex) {
      localTexs.push(glowTex);
      const glowGeo = new THREE.PlaneGeometry(2.15, 2.15);
      const glowMat = new THREE.MeshBasicMaterial({
        map: glowTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const glowMesh = new THREE.Mesh(glowGeo, glowMat);
      glowMesh.rotation.x = -Math.PI / 2;
      glowMesh.position.y = -0.15;
      glowMesh.renderOrder = -1;
      scene.add(glowMesh);
      localGeos.push(glowGeo);
      localMats.push(glowMat);
    }

    // Subtle orbiting golden sparkle motes
    const motes: SparkleMote[] = [];
    const sparkleTex = createSparkleTexture();
    if (sparkleTex) {
      localTexs.push(sparkleTex);
      for (let i = 0; i < 9; i++) {
        const mat = new THREE.SpriteMaterial({
          map: sparkleTex,
          color: i % 3 === 0 ? '#FFF8D6' : '#FFD666',
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        scene.add(sprite);
        localMats.push(mat);
        motes.push({
          sprite,
          mat,
          radius: 0.78 + (i % 3) * 0.14,
          baseY: 0.25 + (i / 8) * 1.45,
          angle: (i / 9) * Math.PI * 2,
          speed: 0.34 + (i % 4) * 0.11,
          phase: i * 1.37,
          baseScale: 0.12 + (i % 3) * 0.045,
        });
      }
    }

    // 3D Chibi Mascot Rig
    const rig = createMascotRig(initialAvatarRef.current, {
      scale: 1.0,
      showPedestal: false,
    });
    rig.setMood(initialMoodRef.current);
    stageGroup.add(rig.group);
    rigRef.current = rig;

    // Rotation & pointer drag state
    let userYaw = -0.16;
    let yawVel = 0;
    let idleBlend = 1;
    let idleDelay = 0;
    let isDragging = false;
    let activePointerId: number | null = null;
    let lastX = 0;
    let lastY = 0;
    let dragDist = 0;
    let lastMoveTime = 0;
    let notifiedDrag = false;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      activePointerId = e.pointerId;
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dragDist = 0;
      yawVel = 0;
      lastMoveTime = performance.now();
      if (interactiveRef.current) {
        canvas.style.cursor = 'grabbing';
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer events
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging || e.pointerId !== activePointerId) return;
      const now = performance.now();
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      dragDist += Math.hypot(dx, dy);
      if (!interactiveRef.current) return;

      const deltaYaw = dx * 0.0135;
      userYaw += deltaYaw;
      const dtMs = Math.max(8, now - lastMoveTime);
      yawVel = THREE.MathUtils.clamp((deltaYaw / dtMs) * 1000, -10, 10);
      lastMoveTime = now;
      idleBlend = 0;
      idleDelay = 2.0;

      if (!notifiedDrag && dragDist >= 10) {
        notifiedDrag = true;
        setHasDragged(true);
      }
    };

    const finishPointer = (e: PointerEvent, canceled: boolean) => {
      if (!isDragging || e.pointerId !== activePointerId) return;
      isDragging = false;
      activePointerId = null;
      canvas.style.cursor = '';
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      if (!canceled && dragDist < 6) {
        yawVel = 0;
        onClickRef.current?.();
      }
    };

    const onPointerUp = (e: PointerEvent) => finishPointer(e, false);
    const onPointerCancel = (e: PointerEvent) => finishPointer(e, true);
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('webglcontextlost', onContextLost);

    let rafId = 0;
    let prevTime = performance.now();
    let elapsed = 0;
    let swayPhase = 0;

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(Math.max((now - prevTime) / 1000, 0), 0.05);
      prevTime = now;
      elapsed += dt;

      if (!isDragging) {
        if (Math.abs(yawVel) > 0.005) {
          userYaw += yawVel * dt;
          yawVel *= Math.exp(-5.8 * dt);
        } else {
          yawVel = 0;
          if (idleDelay > 0) {
            idleDelay = Math.max(0, idleDelay - dt);
          } else {
            idleBlend = Math.min(1, idleBlend + dt * 0.65);
            swayPhase += dt * 0.9;
          }
        }
      }

      const sway = Math.sin(swayPhase) * 0.26 * idleBlend;
      stageGroup.rotation.y = userYaw + sway;
      stageGroup.position.y = Math.sin(elapsed * 1.9) * 0.03;

      rig.update(dt, elapsed);

      for (const m of motes) {
        const a = m.angle + elapsed * m.speed;
        m.sprite.position.set(
          Math.cos(a) * m.radius,
          m.baseY + Math.sin(elapsed * 2.1 + m.phase) * 0.09,
          Math.sin(a) * m.radius
        );
        const tw = 0.5 + 0.5 * Math.sin(elapsed * 3.8 + m.phase * 1.7);
        m.sprite.scale.setScalar(m.baseScale * (0.55 + tw * 0.7));
        m.mat.opacity = 0.28 + tw * 0.68;
      }

      renderer.render(scene, camera);
    };

    // Render first frame immediately so snapshots never catch a blank frame
    rig.update(0.016, 0);
    renderer.render(scene, camera);
    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('webglcontextlost', onContextLost);

      rig.dispose();
      rigRef.current = null;
      for (const g of localGeos) g.dispose();
      for (const m of localMats) m.dispose();
      for (const t of localTexs) t.dispose();
      scene.environment = null;
      envTarget?.dispose();
      roomEnv?.dispose();
      pmrem?.dispose();
      renderer.dispose();
      rendererRef.current = null;
      if (canvas.parentNode === host) host.removeChild(canvas);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webglFailed]);

  // Keep renderer dimensions synced when `size` prop changes
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size, false);
  }, [size]);

  // Sync mood without rebuilding mascot
  useEffect(() => {
    rigRef.current?.setMood(mood);
  }, [mood]);

  // Sync avatar & celebrate whenever avatar changes or celebrateKey increments
  useEffect(() => {
    const rig = rigRef.current;
    const avatarChanged = prevAvatarKeyRef.current !== avatarKey;
    const celebrateBumped = celebrateKey > prevCelebrateKeyRef.current;

    if (rig && avatarChanged) {
      rig.setAvatar(avatar);
    }
    if (mountedRef.current && rig && (avatarChanged || celebrateBumped)) {
      rig.triggerCelebrate(0.75);
    }

    prevAvatarKeyRef.current = avatarKey;
    prevCelebrateKeyRef.current = celebrateKey;
    mountedRef.current = true;
  }, [avatar, avatarKey, celebrateKey]);

  const wrapperStyle: React.CSSProperties = {
    position: 'relative',
    width: `${size}px`,
    height: `${size}px`,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    cursor: interactive ? 'grab' : onClick ? 'pointer' : 'default',
    touchAction: interactive ? 'none' : 'manipulation',
    userSelect: 'none',
    WebkitTapHighlightColor: 'transparent',
  };

  if (webglFailed) {
    return (
      <div
        className={className}
        style={wrapperStyle}
        onClick={onClick}
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        onKeyDown={
          onClick
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onClick();
                }
              }
            : undefined
        }
      >
        <MascotAvatar avatar={avatar} size={size} mood={mood} animated />
      </div>
    );
  }

  return (
    <div
      className={className}
      style={wrapperStyle}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={interactive ? 'Xem trước nhân vật 3D, kéo để xoay' : 'Nhân vật 3D'}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
      {showHint && interactive && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            bottom: 4,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '2px 9px',
            borderRadius: 999,
            background: 'rgba(14, 52, 66, 0.72)',
            border: '1px solid rgba(255, 224, 130, 0.7)',
            color: '#FFF9E6',
            fontSize: 10.5,
            fontWeight: 800,
            letterSpacing: '0.02em',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            backdropFilter: 'blur(4px)',
            boxShadow: '0 2px 6px rgba(0,0,0,0.22)',
            opacity: hasDragged ? 0 : 0.92,
            transition: 'opacity 0.35s ease',
          }}
        >
          ↻ Kéo xoay 360°
        </span>
      )}
    </div>
  );
}

export default Mascot3DPreview;
