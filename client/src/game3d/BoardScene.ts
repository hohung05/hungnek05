import * as THREE from 'three';
import {
  AIRPORT_INDEX,
  GROUP_COLORS,
  GROUP_TILES,
  JAIL_INDEX,
  TILES,
  UTILITY_MULTIPLIERS,
  isOwnable,
} from '@shared/boardData.js';
import { CARDS_BY_ID } from '@shared/cardsData.js';
import { getRingColor } from '@shared/cosmetics.js';
import { getEffectiveRent } from '@shared/engine.js';
import type {
  CardDeck,
  GameEvent,
  GameState,
  MapId,
  MoveRecord,
  PlayerState,
} from '@shared/types';
import {
  BANK_ANCHOR,
  CAMERA_DEFAULTS,
  CYBER_HORIZON_COLOR,
  OCEAN_HORIZON_COLOR,
  getOverviewCameraDistance,
  getTileLayout,
  getTokenSlotPosition,
} from './constants';
import { disposeTextureCache } from './textures';
import {
  createWorldEnvironment,
  type PriceDisplayMode,
  type TileHighlightMode,
  type WorldEnvironment,
} from './environment';
import { createBuildingManager, type BuildingManager } from './buildings';
import { createDicePair, type DicePair } from './dice3d';
import {
  createEffectsManager,
  type EffectsManager,
  type SpotlightInfo,
} from './effects';
import {
  createMascotRig,
  getAvatarKey,
  type MascotMood,
  type MascotRig,
} from './mascotMesh';

export interface DiceRevealInfo {
  dice: [number, number];
  total: number;
  isDouble: boolean;
}

export type SpecialSfxKind = 'airportFly' | 'festivalHost' | 'jailSlam' | 'upgrade';

export type BoardAudioEvent =
  | 'build'
  | 'diceBounce'
  | 'hop'
  | SpecialSfxKind;

export interface JailSlamInfo {
  playerId: string;
  reason: string;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export type TileAnchorMode = 'outer' | 'center' | 'beam';

export interface ProjectedAnchor {
  x: number;
  y: number;
  visible: boolean;
}

export interface FrameProjectionHelpers {
  projectPlayer: (playerId: string) => ScreenPoint | null;
  projectTileAnchor: (
    tileIndex: number,
    mode: TileAnchorMode
  ) => ProjectedAnchor | null;
  zoomRatio: number;
  viewportWidth: number;
  viewportHeight: number;
  focusX: number;
  focusZ: number;
}

export interface BoardSceneOptions {
  container: HTMLElement;
  mapId?: MapId;
  rotated90?: boolean;
  onSelectTile?: (tileIndex: number) => void;
  onQuickSelectTile?: (tileIndex: number) => void;
  onDiceBounce?: (bounceIndex: number) => void;
  onDiceReveal?: (info: DiceRevealInfo) => void;
  onHopStep?: (step: number, tileIndex: number) => void;
  onAudioEvent?: (
    event: BoardAudioEvent,
    payload?: { step?: number; isHotel?: boolean }
  ) => void;
  onSpecialSfx?: (kind: SpecialSfxKind) => void;
  onJailSlam?: (info: JailSlamInfo) => void;
  onCameraModeChange?: (mode: 'auto' | 'manual') => void;
  onZoomChange?: (zoomed: boolean, zoomRatio: number) => void;
  onSpotlightTileChange?: (tileIndex: number | null) => void;
  onAnimatingChange?: (animating: boolean) => void;
  onFrameProject?: (
    projectPlayer: (playerId: string) => ScreenPoint | null,
    helpers: FrameProjectionHelpers
  ) => void;
  onDisplayTileChange?: (tileIndex: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
  onContextLost?: () => void;
}

type CameraMode = 'intro' | 'overview' | 'roll' | 'follow' | 'buy' | 'manual';

interface PointerTrack {
  x: number;
  y: number;
  startX: number;
  startY: number;
}

const AZIMUTH = Math.PI / 4; // Camera along (+1, +y, +1) -> 45° diamond
const COS_AZ = Math.cos(AZIMUTH);
const SIN_AZ = Math.sin(AZIMUTH);
// Screen-right and screen-up-along-ground unit vectors for AZIMUTH = 45°
const CAM_RIGHT_X = Math.SQRT1_2;
const CAM_RIGHT_Z = -Math.SQRT1_2;
const CAM_FWD_X = -Math.SQRT1_2;
const CAM_FWD_Z = -Math.SQRT1_2;

const IDLE_FACE_YAW = Math.PI / 4; // Face mascots toward camera while standing idle
const OVERVIEW_MARGIN_PORTRAIT = 0.94;
const OVERVIEW_MARGIN_WIDE = 1.02;
const INTRO_DURATION = 1.1;
const TAP_MOVE_PX = 7;
const DOUBLE_TAP_MS = 290;
const DOUBLE_TAP_PX = 30;
const PAN_CLAMP_RADIUS = 7.6;
const MASCOT_BASE_SCALE = 0.84;

// Cinematic pacing constants
const DICE_SETTLE_DELAY_MS = 480;
const HOP_STEP_SEC = 0.185;
const MAX_LONG_JUMP_SEC = 2.2;
const LAND_SETTLE_DELAY_MS = 460;
const AIRPORT_FLIGHT_SEC = 1.15;
const AIRPORT_ARC_HEIGHT = 4.8;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

function resolveDeckFromEvent(ev: GameEvent, game: GameState | null): CardDeck {
  if (ev.cardId) {
    const def = CARDS_BY_ID[ev.cardId];
    if (def?.deck === 'chance' || def?.deck === 'community') return def.deck;
    if (ev.cardId.startsWith('chance')) return 'chance';
    if (ev.cardId.startsWith('community')) return 'community';
  }
  if (game?.pendingCard?.card.deck) return game.pendingCard.card.deck;
  if (ev.tileIndex === 7 || ev.tileIndex === 22 || ev.tileIndex === 36) return 'chance';
  return 'community';
}

function getTileAccentHex(tileIndex: number): string {
  const tile = TILES[tileIndex];
  if (!tile) return '#ffd43b';
  if (tile.group && GROUP_COLORS[tile.group]) return GROUP_COLORS[tile.group];
  switch (tile.type) {
    case 'go':
      return '#ef4444';
    case 'jail':
      return '#64748b';
    case 'airport':
      return '#38bdf8';
    case 'festival':
      return '#f59e0b';
    case 'chance':
      return '#f7941d';
    case 'community':
      return '#38a3f1';
    case 'tax':
      return '#e11d48';
    default:
      return '#ffd43b';
  }
}

function getUtilityFactor(game: GameState, ownerId: string): number {
  const ownedCount = GROUP_TILES.utility.filter(
    (idx) => game.properties[idx]?.ownerId === ownerId
  ).length;
  return UTILITY_MULTIPLIERS[Math.max(0, Math.min(1, ownedCount - 1))] ?? 4;
}

function buildSpotlightInfo(game: GameState, tileIndex: number): SpotlightInfo | undefined {
  const tile = TILES[tileIndex];
  if (!tile) return undefined;

  const prop = game.properties[tileIndex];
  const festival = game.festival;
  const isFest = Boolean(festival && festival.tileIndex === tileIndex);
  const festMult = isFest && festival ? festival.multiplier : 1;
  let accentHex = getTileAccentHex(tileIndex);

  if (isOwnable(tile)) {
    if (prop?.ownerId) {
      const owner = game.players.find((p) => p.id === prop.ownerId);
      if (owner) {
        accentHex = getRingColor(owner.avatar.ringColor).hex;
      }
      const valueText =
        tile.type === 'utility'
          ? `THUÊ ${getUtilityFactor(game, prop.ownerId) * festMult}× 🎲`
          : `THUÊ $${getEffectiveRent(game, tileIndex).toLocaleString('en-US')}`;
      const tierTag =
        prop.houses === 5
          ? '🏨 KS'
          : prop.houses > 0
            ? `🏠 ${prop.houses} NHÀ`
            : '';
      const subParts: string[] = [];
      if (isFest) subParts.push(`🏆 ×${festMult} GIẢI ĐẤU`);
      if (tierTag) subParts.push(tierTag);
      if (owner?.name) subParts.push(owner.name);
      return {
        title: tile.name.toUpperCase(),
        valueText,
        accentHex: isFest ? '#ffd43b' : accentHex,
        subText: subParts.join(' • '),
      };
    }

    return {
      title: tile.name.toUpperCase(),
      valueText: `$${(tile.price ?? 0).toLocaleString('en-US')}`,
      accentHex,
      subText:
        typeof tile.houseCost === 'number'
          ? `MUA ĐẤT • XÂY $${tile.houseCost}`
          : 'CHƯA CÓ CHỦ',
    };
  }

  switch (tile.type) {
    case 'go':
      return {
        title: 'XUẤT PHÁT • GO',
        valueText: '+$200',
        accentHex: '#ef4444',
        subText: 'THƯỞNG KHI ĐI QUA',
      };
    case 'tax':
      return {
        title: (tile.viLabel ?? tile.name).toUpperCase(),
        valueText: `-$${(tile.taxAmount ?? 0).toLocaleString('en-US')}`,
        accentHex: '#e11d48',
        subText: 'NỘP NGÂN HÀNG',
      };
    case 'airport':
      return {
        title: '✈️ SÂN BAY QUỐC TẾ',
        valueText: 'BAY TỰ DO',
        accentHex: '#38bdf8',
        subText: 'CHỌN MỌI Ô LƯỢT SAU',
      };
    case 'festival':
      return {
        title: '🏆 TỔ CHỨC GIẢI ĐẤU',
        valueText: `×${Math.min(5, (game.festivalHostCount ?? 0) + 2)} TIỀN THUÊ`,
        accentHex: '#f59e0b',
        subText: 'CHỌN 1 Ô ĐẤT CỦA BẠN',
      };
    case 'jail':
      return {
        title: '🚔 TRẠI GIAM #10',
        valueText: 'BẢO LÃNH $50',
        accentHex: '#64748b',
        subText: 'GHÉ THĂM / TÙ',
      };
    case 'chance':
      return {
        title: 'CƠ HỘI • CHANCE',
        valueText: 'RÚT THẺ ?',
        accentHex: '#f7941d',
        subText: '16 THẺ HASBRO',
      };
    case 'community':
      return {
        title: 'KHÍ VẬN • CHEST',
        valueText: 'RÚT THẺ',
        accentHex: '#38a3f1',
        subText: '16 THẺ HASBRO',
      };
    default:
      return undefined;
  }
}

function extractJailReason(events: GameEvent[]): string {
  const jailEv = events.find((e) => e.kind === 'jail');
  if (jailEv?.text) {
    const lower = jailEv.text.toLowerCase();
    if (lower.includes('đôi') || lower.includes('3 lần')) {
      return 'Tung xúc xắc đôi 3 lần liên tiếp!';
    }
    if (lower.includes('thẻ')) {
      return 'Rút phải thẻ Đi Vào Tù!';
    }
    return jailEv.text;
  }
  return 'Bị đưa thẳng vào Trại Giam!';
}

export class BoardScene {
  private readonly container: HTMLElement;
  private readonly opts: BoardSceneOptions;
  private readonly mapId: MapId;
  private rotated90 = false;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly env: WorldEnvironment;
  private readonly buildings: BuildingManager;
  private readonly dicePair: DicePair;
  private readonly effects: EffectsManager;
  private readonly mascotGroup: THREE.Group;
  private readonly hitMeshes: THREE.Mesh[];
  private readonly resizeObserver: ResizeObserver;

  private readonly rigs = new Map<string, MascotRig>();
  private readonly displayTileByPlayer = new Map<string, number>();
  private readonly targetScaleByPlayer = new Map<string, number>();
  private readonly hoppingPlayers = new Set<string>();
  private readonly waitingForDicePlayers = new Set<string>();
  private readonly settlingPlayers = new Set<string>();
  private readonly moveTokenByPlayer = new Map<string, number>();
  private readonly tileOwnerCache = new Array<string>(40).fill('');
  private readonly tileHighlightCache = new Array<TileHighlightMode>(40).fill('none');
  private readonly selectableTileSet = new Set<number>();
  private readonly poppedThisSync = new Set<number>();
  private readonly timers = new Set<number>();

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly projVec = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();

  private readonly pointers = new Map<number, PointerTrack>();
  private primaryPointerId: number | null = null;
  private isDragging = false;
  private wasMultiTouch = false;
  private pinchStartDist = 0;
  private pinchStartCamDist = 30;
  private lastTap: { time: number; x: number; y: number } | null = null;

  private width = 390;
  private height = 844;
  private overviewDist = 52;
  private mode: CameraMode = 'intro';
  private lastReportedCamMode: 'auto' | 'manual' = 'auto';
  private lastReportedAnimating = false;
  private autoFollow = true;
  private introElapsed = 0;
  private followPlayerId: string | null = null;
  private followReturnTimer: number | null = null;
  private dimClearTimer: number | null = null;

  private readonly curTarget = new THREE.Vector3(0, -0.3, 0);
  private readonly goalTarget = new THREE.Vector3(0, -0.3, 0);
  private curDist = 68;
  private goalDist = 52;
  private curPitch = 1.08;
  private goalPitch: number = CAMERA_DEFAULTS.overviewPitch;
  private shakeIntensity = 0;
  private zoomPulse = 0;

  private latestGame: GameState | null = null;
  private interactiveTurn = false;
  private myPlayerId: string | null = null;
  private initialized = false;
  private lastEventSeq = 0;
  private lastMoveId: number | null = null;
  private lastRollSeq = -1;
  private activeRollToken = 0;
  private selectedTile: number | null = null;
  private targetTileIndex: number | null = null;
  private lastReportedDisplayTile: number | null = null;
  private lastJailOccupied = false;
  private lastFestivalKey = '';
  private lastSelectHighlightKey = '';
  private lastSpotlightKey = '';
  private activeSpotlightTile: number | null = null;
  private lastReportedZoomed = false;
  private readonly frameHelpers: FrameProjectionHelpers;

  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private disposed = false;

  constructor(options: BoardSceneOptions) {
    this.opts = options;
    this.mapId = options.mapId === 'cyberpunk' ? 'cyberpunk' : 'tropical';
    this.rotated90 = Boolean(options.rotated90);
    const isCyber = this.mapId === 'cyberpunk';
    this.container = options.container;
    this.width = Math.max(1, this.container.clientWidth || 390);
    this.height = Math.max(1, this.container.clientHeight || 844);

    // 1. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = isCyber ? 1.14 : 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.width, this.height, false);
    this.container.appendChild(this.renderer.domElement);

    const maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);

    // 2. Scene & horizon fog (tropical turquoise vs cyberpunk midnight-violet)
    this.scene = new THREE.Scene();
    const horizonColor = isCyber ? CYBER_HORIZON_COLOR : OCEAN_HORIZON_COLOR;
    this.scene.background = new THREE.Color(horizonColor);
    this.scene.fog = new THREE.FogExp2(horizonColor, isCyber ? 0.0036 : 0.004);

    // 3. Camera
    const aspect = this.width / this.height;
    const initPitch = this.getOverviewPitch();
    this.camera = new THREE.PerspectiveCamera(CAMERA_DEFAULTS.vFov, aspect, 0.5, 260);
    this.overviewDist = getOverviewCameraDistance(
      aspect,
      CAMERA_DEFAULTS.vFov,
      this.getOverviewMargin(),
      initPitch
    );
    const introTarget = this.getOverviewTarget();
    this.curTarget.copy(introTarget);
    this.goalTarget.copy(introTarget);
    this.curDist = this.overviewDist * 1.3;
    this.goalDist = this.overviewDist;
    this.curPitch = 1.08;
    this.goalPitch = initPitch;

    // 4. 3-point lighting (Sunlit Tropical vs Luminous Neon Cyberpunk)
    const hemi = isCyber
      ? new THREE.HemisphereLight(0xb3f2ff, 0x3b1263, 1.08)
      : new THREE.HemisphereLight(0xe8f9ff, 0x2b9eb3, 0.95);
    hemi.position.set(0, 30, 0);
    this.scene.add(hemi);

    const isMobile =
      this.width < 500 || (typeof window !== 'undefined' && window.innerWidth < 500);
    const shadowSize = isMobile ? 1024 : 2048;

    const sun = new THREE.DirectionalLight(isCyber ? 0xe0f6ff : 0xfff4dc, isCyber ? 1.72 : 1.85);
    sun.position.set(16, 28, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 76;
    sun.shadow.camera.left = -14;
    sun.shadow.camera.right = 14;
    sun.shadow.camera.top = 14;
    sun.shadow.camera.bottom = -14;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);

    // Soft gold rim light (Tropical) or electric hot-magenta neon rim light (Cyberpunk)
    const rim = new THREE.DirectionalLight(isCyber ? 0xff4fa6 : 0xffe9b5, isCyber ? 1.08 : 0.72);
    rim.position.set(-16, 14, -10);
    this.scene.add(rim);

    // 5. World modules
    this.env = createWorldEnvironment(maxAnisotropy, this.mapId);
    this.scene.add(this.env.group);
    this.hitMeshes = this.env.tiles.map((t) => t.hitMesh);

    this.buildings = createBuildingManager({
      mapId: this.mapId,
      onPop: (tileIndex, isHotel) => this.handleBuildingPop(tileIndex, isHotel),
    });
    this.scene.add(this.buildings.group);

    this.dicePair = createDicePair(isCyber ? 'cyber' : 'ruby', maxAnisotropy);
    this.scene.add(this.dicePair.group);

    this.effects = createEffectsManager();
    this.scene.add(this.effects.group);

    this.mascotGroup = new THREE.Group();
    this.mascotGroup.name = 'mascots';
    this.scene.add(this.mascotGroup);

    // 6. Resize & input listeners
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('pointercancel', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    dom.addEventListener('webglcontextlost', this.handleContextLost, false);

    // Apply initial camera transform & start loop
    this.frameHelpers = {
      projectPlayer: this.getPlayerScreenPos,
      projectTileAnchor: this.projectTileAnchor,
      zoomRatio: 1,
      viewportWidth: this.width,
      viewportHeight: this.height,
      focusX: 0,
      focusZ: 0,
    };
    this.applyCameraTransform();
    this.lastFrameMs = performance.now();
    this.rafId = window.requestAnimationFrame(this.animate);
  }

  // ---- Public API ----

  public setRotated90(rotated: boolean): void {
    this.rotated90 = Boolean(rotated);
  }

  public setInteractionContext(isMyTurn: boolean, myPlayerId: string): void {
    const changed =
      this.interactiveTurn !== isMyTurn || this.myPlayerId !== myPlayerId;
    this.interactiveTurn = isMyTurn;
    this.myPlayerId = myPlayerId;
    if (changed && this.latestGame) {
      this.refreshSelectableTiles(this.latestGame);
      this.refreshActiveSpotlight(this.latestGame);
    }
  }

  public setPriceDisplayMode(mode: PriceDisplayMode): void {
    this.env.setPriceDisplayMode(mode);
  }

  public togglePriceLabels(): PriceDisplayMode {
    const next: PriceDisplayMode =
      this.env.getPriceDisplayMode() === 'all' ? 'smart' : 'all';
    this.env.setPriceDisplayMode(next);
    return next;
  }

  public getPriceDisplayMode(): PriceDisplayMode {
    return this.env.getPriceDisplayMode();
  }

  public syncGame(
    game: GameState,
    ctx?: { isMyTurn?: boolean; myPlayerId?: string }
  ): void {
    if (this.disposed) return;
    this.latestGame = game;
    if (ctx) {
      if (typeof ctx.isMyTurn === 'boolean') this.interactiveTurn = ctx.isMyTurn;
      if (typeof ctx.myPlayerId === 'string') this.myPlayerId = ctx.myPlayerId;
    }

    // 1. Ensure mascot rigs exist & update avatars / metadata
    this.syncMascotRigs(game);

    // 2. Sync tile ownership, live effective rents & festival multiplier pills
    this.syncTileOwners(game);

    // 3. Sync 3D Prison patrol beacon state & persistent hosted Festival 3D aura
    this.syncJailAndFestival(game);

    // 4. Sync 3D houses & hotels (track pops in this sync pass to avoid double VFX)
    this.poppedThisSync.clear();
    this.buildings.sync(game.properties, game.players);

    const nextSeq = game.eventSeq ?? 0;

    // 5. Initial mount baseline (no replay of historical events/rolls)
    if (!this.initialized) {
      this.initialized = true;
      this.lastEventSeq = nextSeq;
      this.lastMoveId = game.lastMove?.id ?? null;
      for (const p of game.players) {
        this.displayTileByPlayer.set(p.id, p.position);
      }
      this.placeAllStaticMascots(game, true);
      if (game.dice) {
        this.dicePair.setIdleValues(game.dice);
      }
      this.refreshTileHighlights(game);
      this.refreshSelectableTiles(game);
      this.refreshActiveSpotlight(game);
      this.reportDisplayTile(game);
      return;
    }

    // 6. Rematch reset detection
    if (nextSeq < this.lastEventSeq) {
      this.resetTransientAnimations();
      this.lastEventSeq = nextSeq;
      this.lastMoveId = game.lastMove?.id ?? null;
      this.lastRollSeq = -1;
      for (const p of game.players) {
        this.displayTileByPlayer.set(p.id, p.position);
        const rig = this.rigs.get(p.id);
        rig?.setInJail(p.inJail);
        rig?.setMood(p.bankrupt ? 'sad' : p.inJail ? 'jail' : 'idle');
      }
      this.placeAllStaticMascots(game, true);
      this.dicePair.setIdleValues(game.dice ?? null);
      this.updateAnimatingState();
      if (this.autoFollow) {
        this.setCameraMode('overview');
      }
      this.refreshTileHighlights(game);
      this.refreshSelectableTiles(game);
      this.refreshActiveSpotlight(game);
      this.reportDisplayTile(game);
      return;
    }

    // 7. Collect new events
    const newEvents: GameEvent[] =
      nextSeq > this.lastEventSeq
        ? (game.recentEvents ?? [])
            .filter((ev) => ev.seq > this.lastEventSeq)
            .sort((a, b) => a.seq - b.seq)
        : [];
    if (nextSeq > this.lastEventSeq) {
      this.lastEventSeq = nextSeq;
    }

    // Detect any fresh dice roll
    const rollEvent = [...newEvents]
      .reverse()
      .find(
        (ev) =>
          (ev.kind === 'roll' || ev.kind === 'doubles') &&
          Array.isArray(ev.dice) &&
          ev.dice.length === 2 &&
          ev.seq !== this.lastRollSeq
      );

    // Detect fresh movement
    let newMove: MoveRecord | null = null;
    if (game.lastMove && game.lastMove.id !== this.lastMoveId) {
      newMove = game.lastMove;
      this.lastMoveId = game.lastMove.id;
    }

    // Split events into immediate vs deferred-until-arrival
    const immediateEvents: GameEvent[] = [];
    const deferredEvents: GameEvent[] = [];
    const hasArrivalAnimation = Boolean(rollEvent || newMove);

    for (const ev of newEvents) {
      if (
        ev.kind === 'buy' ||
        ev.kind === 'auction_win' ||
        ev.kind === 'build' ||
        ev.kind === 'festival' ||
        !hasArrivalAnimation
      ) {
        immediateEvents.push(ev);
      } else {
        deferredEvents.push(ev);
      }
    }

    if (immediateEvents.length > 0) {
      this.playEventEffects(immediateEvents);
    }

    // 8. Sequence roll -> 480ms settle beat -> hop/jail -> 460ms settle beat
    if (rollEvent && rollEvent.dice) {
      this.lastRollSeq = rollEvent.seq;
      const dice: [number, number] = [rollEvent.dice[0], rollEvent.dice[1]];
      const rollToken = ++this.activeRollToken;
      this.clearTimer(this.followReturnTimer);
      this.followReturnTimer = null;

      this.waitingForDicePlayers.clear();

      // Hold the moving mascot at its starting tile while 3D dice toss
      const heldPlayerId = newMove?.playerId ?? rollEvent.playerId ?? null;
      if (heldPlayerId && newMove) {
        this.cancelPlayerMove(heldPlayerId);
        this.waitingForDicePlayers.add(heldPlayerId);
        if (!this.displayTileByPlayer.has(heldPlayerId)) {
          this.displayTileByPlayer.set(heldPlayerId, newMove.from);
        }
      }

      if (this.autoFollow) {
        this.setCameraMode('roll');
      }

      this.dicePair.roll(dice, {
        onBounce: (idx, pos) => {
          if (this.disposed) return;
          this.addShake(idx === 0 ? 0.14 : 0.08);
          this.effects.spawnShockwave(pos.x, 0.04, pos.z, '#ffd666', 1.65, 0.42);
          this.opts.onDiceBounce?.(idx);
          this.opts.onAudioEvent?.('diceBounce', { step: idx });
        },
        onComplete: (values) => {
          if (this.disposed || rollToken !== this.activeRollToken) return;
          const total = values[0] + values[1];
          const isDouble = values[0] === values[1];

          this.opts.onDiceReveal?.({ dice: values, total, isDouble });

          // Brief dramatic ZingPlay dim + radiant center sparkles
          this.effects.setDimOverlay(0.32);
          this.clearTimer(this.dimClearTimer);
          this.dimClearTimer = this.scheduleTimer(() => {
            this.effects.setDimOverlay(0);
            this.dimClearTimer = null;
          }, 700);

          this.effects.spawnSparkles(
            0,
            0.7,
            0,
            isDouble ? '#ffd43b' : '#fff3b8',
            isDouble ? 30 : 18,
            isDouble ? 3.2 : 2.1
          );
          if (isDouble) {
            this.effects.spawnShockwave(0, 0.06, 0, '#ffe066', 4.6, 0.72);
          }

          if (newMove) {
            // Hold a crisp 480ms beat while giant dice total bursts & destination spotlight beam pulses
            this.waitingForDicePlayers.add(newMove.playerId);
            this.setTargetTile(
              newMove.to,
              newMove.reason === 'jail' ? '#ff5c77' : '#ffe066'
            );
            this.updateAnimatingState();
            this.scheduleTimer(() => {
              if (this.disposed || rollToken !== this.activeRollToken) return;
              this.waitingForDicePlayers.delete(newMove!.playerId);
              this.startMoveSequence(newMove!, deferredEvents);
            }, DICE_SETTLE_DELAY_MS);
          } else {
            // No movement (e.g. failed jail roll or utility roll): hold a short settle beat before releasing modals
            if (heldPlayerId) {
              this.waitingForDicePlayers.delete(heldPlayerId);
              this.settlingPlayers.add(heldPlayerId);
            }
            this.playEventEffects(deferredEvents);
            if (this.latestGame) {
              this.placeAllStaticMascots(this.latestGame, false);
              this.refreshTileHighlights(this.latestGame);
              this.refreshSelectableTiles(this.latestGame);
              this.refreshActiveSpotlight(this.latestGame);
            }
            this.updateAnimatingState();
            this.scheduleTimer(() => {
              if (this.disposed || rollToken !== this.activeRollToken) return;
              if (heldPlayerId) this.settlingPlayers.delete(heldPlayerId);
              this.updateAnimatingState();
              this.scheduleReturnToOverview(750);
            }, LAND_SETTLE_DELAY_MS);
          }
        },
      });
      this.updateAnimatingState();
    } else if (newMove) {
      // Airport flight, card move, backward move, or direct jail move without dice
      if (newMove.reason === 'card' || newMove.reason === 'back') {
        const fromTile = newMove.from;
        const deck: CardDeck =
          fromTile === 7 || fromTile === 22 || fromTile === 36 ? 'chance' : 'community';
        this.env.pulseDeck(deck);
      }
      const beaconColor =
        newMove.reason === 'jail'
          ? '#ff5c77'
          : newMove.reason === 'airport'
            ? '#38bdf8'
            : '#6ce5ff';
      this.setTargetTile(newMove.to, beaconColor);
      this.startMoveSequence(newMove, deferredEvents);
    } else {
      // Static update: keep mascots snapped & handle buy/upgrade framing transitions
      this.placeAllStaticMascots(game, false);
      const isIdle =
        this.hoppingPlayers.size === 0 &&
        this.waitingForDicePlayers.size === 0 &&
        this.settlingPlayers.size === 0 &&
        !this.dicePair.isRolling();
      const focusTile = this.getPromptFocusTile(game);
      if (focusTile !== null && isIdle) {
        this.setTargetTile(focusTile, '#ffe066');
        if (this.autoFollow && this.mode !== 'manual' && this.mode !== 'intro') {
          this.setCameraMode('buy');
        }
      } else if (isIdle) {
        if (this.targetTileIndex !== null) {
          this.setTargetTile(null);
        }
        if (this.mode === 'buy' && this.autoFollow) {
          this.setCameraMode('overview');
        }
      }
      if (!this.dicePair.isRolling() && game.dice) {
        this.dicePair.setIdleValues(game.dice);
      }
    }

    this.refreshTileHighlights(game);
    this.refreshSelectableTiles(game);
    this.refreshActiveSpotlight(game);
    this.reportDisplayTile(game);
    this.updateAnimatingState();
  }

  public setSelectedTile(index: number | null): void {
    if (this.selectedTile === index) return;
    this.selectedTile = index;
    if (this.latestGame) {
      this.refreshTileHighlights(this.latestGame);
      this.refreshActiveSpotlight(this.latestGame);
    }
  }

  public addShake(intensity: number): void {
    this.shakeIntensity = Math.min(0.65, Math.max(this.shakeIntensity, intensity));
  }

  public resetCamera(): void {
    this.clearTimer(this.followReturnTimer);
    this.followReturnTimer = null;
    this.autoFollow = true;
    this.followPlayerId = null;
    this.setCameraMode('overview');
  }

  public toggleAutoFollow(): boolean {
    this.autoFollow = !this.autoFollow;
    if (this.autoFollow) {
      if (this.mode === 'manual') {
        this.setCameraMode('overview');
      } else {
        this.emitCameraMode('auto');
      }
    } else {
      this.clearTimer(this.followReturnTimer);
      this.followReturnTimer = null;
      this.emitCameraMode('manual');
    }
    return this.autoFollow;
  }

  public isAutoFollow(): boolean {
    return this.autoFollow;
  }

  public getZoomRatio(): number {
    const dist = Math.max(10, this.curDist - this.zoomPulse);
    return dist > 0 ? this.overviewDist / dist : 1;
  }

  public isZoomedIn(): boolean {
    return this.getZoomRatio() >= 1.32;
  }

  public getActiveSpotlightTile(): number | null {
    return this.activeSpotlightTile;
  }

  public toggleQuickZoom(): boolean {
    this.clearTimer(this.followReturnTimer);
    this.followReturnTimer = null;
    const currentlyZoomed =
      this.getZoomRatio() >= 1.24 ||
      (this.mode === 'manual' && this.goalDist < this.overviewDist * 0.84);
    if (currentlyZoomed) {
      this.resetCamera();
      return false;
    }

    const current = this.latestGame?.players[this.latestGame.currentPlayerIndex];
    const focusTile =
      this.selectedTile ??
      (current && !current.bankrupt
        ? (this.displayTileByPlayer.get(current.id) ?? current.position)
        : 0);
    const l = getTileLayout(focusTile);
    this.goalTarget.set(l.x * 0.78, 0.12, l.z * 0.78);
    this.clampGoalTarget();
    this.applyManualZoom(this.overviewDist / 1.65, true);
    return true;
  }

  public getPlayerScreenPos = (playerId: string): ScreenPoint | null => {
    const rig = this.rigs.get(playerId);
    if (!rig || !rig.group.visible) return null;
    rig.getHeadWorldPosition(this.projVec);
    this.projVec.project(this.camera);
    if (this.projVec.z < -1 || this.projVec.z > 1) return null;
    return {
      x: (this.projVec.x * 0.5 + 0.5) * this.width,
      y: (-this.projVec.y * 0.5 + 0.5) * this.height,
    };
  };

  public projectTileAnchor = (
    tileIndex: number,
    mode: TileAnchorMode
  ): ProjectedAnchor | null => {
    const layout = getTileLayout(tileIndex);
    if (mode === 'outer') {
      const outX = -layout.inward.x;
      const outZ = -layout.inward.z;
      this.projVec.set(layout.x + outX * 0.56, 0.28, layout.z + outZ * 0.56);
    } else if (mode === 'center') {
      this.projVec.set(layout.x, 1.05, layout.z);
    } else {
      this.projVec.set(layout.x, 2.45, layout.z);
    }
    this.projVec.project(this.camera);
    if (this.projVec.z < -1 || this.projVec.z > 1) return null;
    const x = (this.projVec.x * 0.5 + 0.5) * this.width;
    const y = (-this.projVec.y * 0.5 + 0.5) * this.height;
    const visible =
      x >= -24 &&
      x <= this.width + 24 &&
      y >= -24 &&
      y <= this.height + 24;
    return { x, y, visible };
  };

  public getCenterScreenPos(): ScreenPoint {
    this.projVec.set(0, 0.85, 0).project(this.camera);
    return {
      x: (this.projVec.x * 0.5 + 0.5) * this.width,
      y: (-this.projVec.y * 0.5 + 0.5) * this.height,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.activeRollToken += 1;

    window.cancelAnimationFrame(this.rafId);
    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers.clear();

    this.resizeObserver.disconnect();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('pointercancel', this.handlePointerUp);
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('webglcontextlost', this.handleContextLost, false);

    for (const rig of this.rigs.values()) {
      this.mascotGroup.remove(rig.group);
      rig.dispose();
    }
    this.rigs.clear();

    this.env.dispose();
    this.buildings.dispose();
    this.dicePair.dispose();
    this.effects.dispose();
    disposeTextureCache();

    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }

  // ---- Internal: Mascots & Board Sync ----

  private getPromptFocusTile(game: GameState): number | null {
    if (game.phase === 'buy_or_auction' && game.pendingBuyTile !== null) {
      return game.pendingBuyTile;
    }
    if (game.phase === 'upgrade_prompt' && game.pendingUpgradeTile !== null) {
      return game.pendingUpgradeTile;
    }
    return null;
  }

  private syncMascotRigs(game: GameState): void {
    const activeIds = new Set<string>();
    const currentId = game.players[game.currentPlayerIndex]?.id ?? null;

    for (const p of game.players) {
      activeIds.add(p.id);
      let rig = this.rigs.get(p.id);
      if (!rig) {
        rig = createMascotRig(p.avatar, {
          scale: MASCOT_BASE_SCALE,
          showPedestal: true,
        });
        const pos = getTokenSlotPosition(p.position, 0, 1, p.inJail);
        rig.setPosition(pos.x, 0, pos.z);
        rig.setTargetYaw(IDLE_FACE_YAW, true);
        this.rigs.set(p.id, rig);
        this.mascotGroup.add(rig.group);
        this.displayTileByPlayer.set(p.id, p.position);
        this.targetScaleByPlayer.set(p.id, 1);
      } else if (rig.avatarKey !== getAvatarKey(p.avatar)) {
        rig.setAvatar(p.avatar);
      }

      const isMoving =
        this.hoppingPlayers.has(p.id) || this.waitingForDicePlayers.has(p.id);
      rig.setActive(p.id === currentId && game.phase !== 'finished' && !p.bankrupt);
      rig.setBankrupt(p.bankrupt);
      if (!isMoving) {
        rig.setInJail(p.inJail);
        const mood: MascotMood = p.bankrupt
          ? 'sad'
          : p.inJail
            ? 'jail'
            : p.id === currentId && game.phase !== 'finished'
              ? 'happy'
              : 'idle';
        rig.setMood(mood);
      }
    }

    for (const [id, rig] of this.rigs.entries()) {
      if (!activeIds.has(id)) {
        this.mascotGroup.remove(rig.group);
        rig.dispose();
        this.rigs.delete(id);
        this.displayTileByPlayer.delete(id);
        this.targetScaleByPlayer.delete(id);
        this.hoppingPlayers.delete(id);
        this.waitingForDicePlayers.delete(id);
        this.settlingPlayers.delete(id);
      }
    }
  }

  private placeAllStaticMascots(game: GameState, immediate: boolean): void {
    const buckets = new Map<string, PlayerState[]>();

    for (const p of game.players) {
      if (p.bankrupt) continue;
      const isAnimated =
        this.hoppingPlayers.has(p.id) || this.waitingForDicePlayers.has(p.id);
      const tileIdx = isAnimated
        ? (this.displayTileByPlayer.get(p.id) ?? p.position)
        : p.position;
      if (!isAnimated) {
        this.displayTileByPlayer.set(p.id, p.position);
      }
      const inJailBucket = tileIdx === JAIL_INDEX && p.inJail && !isAnimated;
      const key = inJailBucket ? 'jail-in' : `t-${tileIdx}`;
      const list = buckets.get(key);
      if (list) list.push(p);
      else buckets.set(key, [p]);
    }

    for (const [key, list] of buckets.entries()) {
      const inJail = key === 'jail-in';
      const tileIdx = inJail ? JAIL_INDEX : Number(key.slice(2));
      const count = list.length;
      const crowdScale = inJail
        ? count >= 2
          ? 0.72
          : 0.88
        : count >= 4
          ? 0.72
          : count >= 2
            ? 0.84
            : 1.0;

      list.forEach((p, slot) => {
        this.targetScaleByPlayer.set(p.id, crowdScale);
        if (this.hoppingPlayers.has(p.id) || this.waitingForDicePlayers.has(p.id)) {
          return;
        }
        const rig = this.rigs.get(p.id);
        if (!rig) return;
        const dest = getTokenSlotPosition(tileIdx, slot, count, inJail);
        rig.getPosition(this.tmpVec);
        const dist = Math.hypot(dest.x - this.tmpVec.x, dest.z - this.tmpVec.z);
        if (immediate || dist > 0.015) {
          rig.setPosition(dest.x, 0, dest.z);
        }
        if (immediate) {
          rig.group.scale.setScalar(crowdScale);
          rig.setTargetYaw(IDLE_FACE_YAW, true);
        }
      });
    }
  }

  private getDestinationSlot(
    playerId: string,
    tileIndex: number,
    inJail: boolean
  ): { x: number; z: number } {
    const game = this.latestGame;
    if (!game) return getTokenSlotPosition(tileIndex, 0, 1, inJail);
    const peers = game.players.filter((p) => {
      if (p.bankrupt) return false;
      const t =
        p.id === playerId
          ? tileIndex
          : (this.displayTileByPlayer.get(p.id) ?? p.position);
      if (t !== tileIndex) return false;
      if (tileIndex === JAIL_INDEX) {
        const peerJail = p.id === playerId ? inJail : p.inJail;
        return peerJail === inJail;
      }
      return true;
    });
    const idx = Math.max(
      0,
      peers.findIndex((p) => p.id === playerId)
    );
    return getTokenSlotPosition(tileIndex, idx, Math.max(1, peers.length), inJail);
  }

  private syncTileOwners(game: GameState): void {
    const colorByPlayer = new Map<string, string>();
    for (const p of game.players) {
      colorByPlayer.set(p.id, getRingColor(p.avatar.ringColor).hex);
    }

    for (let i = 0; i < 40; i++) {
      const tile = TILES[i];
      const prop = game.properties[i];
      const ownerId = prop?.ownerId ?? null;
      const hex = ownerId ? (colorByPlayer.get(ownerId) ?? null) : null;
      const festivalMult =
        game.festival && game.festival.tileIndex === i ? game.festival.multiplier : 1;

      let rentText = '';
      if (ownerId && tile && isOwnable(tile)) {
        if (tile.type === 'utility') {
          rentText = `${getUtilityFactor(game, ownerId) * festivalMult}×🎲`;
        } else {
          const rent = getEffectiveRent(game, i);
          rentText = `$${rent.toLocaleString('en-US')}`;
        }
      }

      const cacheKey = `${hex ?? ''}|${rentText}|${festivalMult}`;
      if (this.tileOwnerCache[i] !== cacheKey) {
        this.tileOwnerCache[i] = cacheKey;
        this.env.setTileOwner(i, hex, rentText || undefined, festivalMult);
      }
    }
  }

  private syncJailAndFestival(game: GameState): void {
    const anyInJail = game.players.some((p) => !p.bankrupt && p.inJail);
    if (anyInJail !== this.lastJailOccupied) {
      this.lastJailOccupied = anyInJail;
      this.env.setJailOccupied(anyInJail);
    }

    const festIdx = game.festival?.tileIndex ?? null;
    const festMult = game.festival?.multiplier ?? 2;
    const festKey = festIdx === null ? 'none' : `${festIdx}|${festMult}`;
    if (festKey !== this.lastFestivalKey) {
      this.lastFestivalKey = festKey;
      this.effects.setFestivalTile(festIdx, festMult);
    }
  }

  private refreshTileHighlights(game: GameState): void {
    const current = game.players[game.currentPlayerIndex];
    const activeTile =
      current && !current.bankrupt
        ? (this.displayTileByPlayer.get(current.id) ?? current.position)
        : null;

    for (let i = 0; i < 40; i++) {
      let next: TileHighlightMode = 'none';
      if (this.selectedTile === i) {
        next = 'selected';
      } else if (this.targetTileIndex === i) {
        next = 'target';
      } else if (activeTile === i) {
        next = 'active';
      }
      if (this.tileHighlightCache[i] !== next) {
        this.tileHighlightCache[i] = next;
        this.env.setTileHighlight(i, next);
      }
    }
  }

  private refreshSelectableTiles(game: GameState): void {
    const isBusy =
      this.dicePair.isRolling() ||
      this.waitingForDicePlayers.size > 0 ||
      this.hoppingPlayers.size > 0 ||
      this.settlingPlayers.size > 0;

    let indices: number[] = [];
    let colorHex = '#38bdf8';

    if (this.interactiveTurn && !isBusy) {
      if (game.phase === 'airport_select') {
        colorHex = '#38bdf8';
        for (let i = 0; i < 40; i++) {
          if (i !== AIRPORT_INDEX) indices.push(i);
        }
      } else if (game.phase === 'festival_select') {
        const current = game.players[game.currentPlayerIndex];
        colorHex = '#ffd43b';
        if (current) {
          for (const tile of TILES) {
            if (isOwnable(tile) && game.properties[tile.index]?.ownerId === current.id) {
              indices.push(tile.index);
            }
          }
        }
      }
    }

    const key = `${colorHex}|${indices.join(',')}`;
    if (key === this.lastSelectHighlightKey) return;
    this.lastSelectHighlightKey = key;

    this.selectableTileSet.clear();
    for (const idx of indices) {
      this.selectableTileSet.add(idx);
    }
    this.env.setTileSelectHighlight(indices, colorHex);
  }

  private refreshActiveSpotlight(game: GameState): void {
    let spotIdx: number | null = null;

    if (this.selectedTile !== null) {
      spotIdx = this.selectedTile;
    } else if (this.targetTileIndex !== null) {
      spotIdx = this.targetTileIndex;
    } else if (game.phase === 'buy_or_auction' && game.pendingBuyTile !== null) {
      spotIdx = game.pendingBuyTile;
    } else if (game.phase === 'upgrade_prompt' && game.pendingUpgradeTile !== null) {
      spotIdx = game.pendingUpgradeTile;
    } else if (
      game.phase !== 'finished' &&
      game.phase !== 'airport_select' &&
      game.phase !== 'festival_select'
    ) {
      const current = game.players[game.currentPlayerIndex];
      if (current && !current.bankrupt) {
        const curIdx = this.displayTileByPlayer.get(current.id) ?? current.position;
        if (
          this.hoppingPlayers.size === 0 &&
          this.waitingForDicePlayers.size === 0 &&
          !this.dicePair.isRolling()
        ) {
          spotIdx = curIdx;
        }
      }
    }

    if (spotIdx !== this.activeSpotlightTile) {
      this.activeSpotlightTile = spotIdx;
      this.opts.onSpotlightTileChange?.(spotIdx);
    }

    if (spotIdx === null) {
      if (this.lastSpotlightKey !== 'none') {
        this.lastSpotlightKey = 'none';
        this.effects.setActiveSpotlight(null);
      }
      return;
    }

    const info = buildSpotlightInfo(game, spotIdx);
    const key = info
      ? `${spotIdx}|${info.title}|${info.valueText}|${info.accentHex ?? ''}|${info.subText ?? ''}`
      : `${spotIdx}|none`;

    if (key !== this.lastSpotlightKey) {
      this.lastSpotlightKey = key;
      this.effects.setActiveSpotlight(spotIdx, info);
    }
  }

  private setTargetTile(index: number | null, colorHex = '#ffe066'): void {
    this.targetTileIndex = index;
    this.effects.setTargetBeacon(index, colorHex);
    if (this.latestGame) {
      this.refreshTileHighlights(this.latestGame);
      this.refreshActiveSpotlight(this.latestGame);
    }
  }

  private reportDisplayTile(game: GameState): void {
    const current = game.players[game.currentPlayerIndex];
    if (!current) return;
    const tileIdx = this.displayTileByPlayer.get(current.id) ?? current.position;
    if (tileIdx !== this.lastReportedDisplayTile) {
      this.lastReportedDisplayTile = tileIdx;
      this.opts.onDisplayTileChange?.(tileIdx);
    }
  }

  // ---- Internal: Move & Event FX ----

  private cancelPlayerMove(playerId: string): void {
    this.moveTokenByPlayer.set(playerId, (this.moveTokenByPlayer.get(playerId) ?? 0) + 1);
    this.hoppingPlayers.delete(playerId);
    this.waitingForDicePlayers.delete(playerId);
    this.settlingPlayers.delete(playerId);
  }

  private resetTransientAnimations(): void {
    this.activeRollToken += 1;
    for (const pid of this.rigs.keys()) {
      this.cancelPlayerMove(pid);
    }
    this.clearTimer(this.followReturnTimer);
    this.followReturnTimer = null;
    this.clearTimer(this.dimClearTimer);
    this.dimClearTimer = null;
    this.effects.setDimOverlay(0);
    this.setTargetTile(null);
    this.followPlayerId = null;
    this.updateAnimatingState();
  }

  private updateAnimatingState(): void {
    const next =
      this.dicePair.isRolling() ||
      this.waitingForDicePlayers.size > 0 ||
      this.hoppingPlayers.size > 0 ||
      this.settlingPlayers.size > 0;
    if (next !== this.lastReportedAnimating) {
      this.lastReportedAnimating = next;
      this.opts.onAnimatingChange?.(next);
    }
    if (this.latestGame) {
      this.refreshSelectableTiles(this.latestGame);
    }
  }

  private startMoveSequence(move: MoveRecord, deferredEvents: GameEvent[]): void {
    const pid = move.playerId;
    const rig = this.rigs.get(pid);
    if (!rig) {
      this.playEventEffects(deferredEvents);
      this.updateAnimatingState();
      return;
    }

    const token = (this.moveTokenByPlayer.get(pid) ?? 0) + 1;
    this.moveTokenByPlayer.set(pid, token);
    this.hoppingPlayers.add(pid);
    this.settlingPlayers.delete(pid);
    this.targetScaleByPlayer.set(pid, 1.0);
    rig.setInJail(false);
    this.updateAnimatingState();

    if (this.autoFollow) {
      this.followPlayerId = pid;
      this.setCameraMode('follow');
    }

    // Plays landing visual feedback, then holds a 460ms cinematic settle beat before releasing modals
    const finishMoveWithSettle = () => {
      if (this.disposed || this.moveTokenByPlayer.get(pid) !== token) return;
      this.hoppingPlayers.delete(pid);
      this.settlingPlayers.add(pid);
      this.displayTileByPlayer.set(pid, move.to);

      const game = this.latestGame;
      const player = game?.players.find((p) => p.id === pid);
      if (player) {
        rig.setInJail(player.inJail);
      }
      rig.setTargetYaw(IDLE_FACE_YAW);

      if (game) {
        this.placeAllStaticMascots(game, false);
        this.reportDisplayTile(game);
      }

      if (deferredEvents.length > 0) {
        this.playEventEffects(deferredEvents);
      }

      const focusTile = game ? this.getPromptFocusTile(game) : null;
      if (focusTile === move.to) {
        this.setTargetTile(move.to, '#ffe066');
        if (this.autoFollow && this.mode !== 'manual') {
          this.setCameraMode('buy');
        }
      } else {
        this.setTargetTile(move.to, move.reason === 'airport' ? '#38bdf8' : '#ffe066');
      }

      if (game) {
        this.refreshTileHighlights(game);
        this.refreshActiveSpotlight(game);
      }
      this.updateAnimatingState();

      // Hold a crisp 460ms settle beat so player sees landing bounce, spotlight beam, coin stream & sparkles
      this.scheduleTimer(() => {
        if (this.disposed || this.moveTokenByPlayer.get(pid) !== token) return;
        this.settlingPlayers.delete(pid);
        const latest = this.latestGame;
        const latestFocus = latest ? this.getPromptFocusTile(latest) : null;
        if (latestFocus !== null) {
          this.setTargetTile(latestFocus, '#ffe066');
          if (this.autoFollow && this.mode !== 'manual') {
            this.setCameraMode('buy');
          }
        } else {
          this.setTargetTile(null);
          this.scheduleReturnToOverview(750);
        }
        if (latest) {
          this.refreshTileHighlights(latest);
          this.refreshSelectableTiles(latest);
          this.refreshActiveSpotlight(latest);
        }
        this.updateAnimatingState();
      }, LAND_SETTLE_DELAY_MS);
    };

    // 1. 3D Airport Sweeping Flight Arc (Tile 20 -> destination)
    if (move.reason === 'airport') {
      rig.getPosition(this.tmpVec);
      const from = { x: this.tmpVec.x, z: this.tmpVec.z };
      const dest = this.getDestinationSlot(pid, move.to, false);
      rig.setMood('happy');

      this.effects.spawnAirportFlightTrail(
        { x: from.x, y: 0.45, z: from.z },
        { x: dest.x, y: 0.45, z: dest.z },
        AIRPORT_FLIGHT_SEC
      );
      this.effects.spawnShockwave(from.x, 0.06, from.z, '#38bdf8', 2.4, 0.55);
      this.opts.onAudioEvent?.('airportFly');
      this.opts.onSpecialSfx?.('airportFly');

      rig.triggerHop(from, dest, AIRPORT_FLIGHT_SEC, AIRPORT_ARC_HEIGHT, () => {
        if (this.disposed || this.moveTokenByPlayer.get(pid) !== token) return;
        this.displayTileByPlayer.set(pid, move.to);
        this.env.triggerTileDip(move.to, 1.3);
        this.effects.spawnShockwave(dest.x, 0.06, dest.z, '#38bdf8', 2.9, 0.65);
        this.effects.spawnSparkles(dest.x, 0.85, dest.z, '#7dd3fc', 26, 2.2);
        if (move.passedGo) {
          this.effects.spawnSparkles(dest.x, 1.1, dest.z, '#ffd43b', 20, 2.1);
        }
        this.addShake(0.16);
        this.opts.onHopStep?.(0, move.to);
        finishMoveWithSettle();
      });
      return;
    }

    // 2. Dramatic glide straight into realistic 3D Prison cell
    if (move.reason === 'jail') {
      rig.getPosition(this.tmpVec);
      const from = { x: this.tmpVec.x, z: this.tmpVec.z };
      const dest = this.getDestinationSlot(pid, JAIL_INDEX, true);
      rig.setMood('shock');
      rig.triggerHop(from, dest, 0.52, 2.8, () => {
        if (this.disposed || this.moveTokenByPlayer.get(pid) !== token) return;
        this.env.triggerTileDip(JAIL_INDEX, 1.3);
        this.effects.spawnJailBars(dest.x, dest.z, 1.4);
        this.effects.spawnShockwave(dest.x, 0.06, dest.z, '#ff3b5c', 2.5, 0.62);
        rig.setInJail(true);
        rig.triggerSad(1.25);
        this.addShake(0.32);
        this.opts.onHopStep?.(0, JAIL_INDEX);
        this.opts.onAudioEvent?.('jailSlam');
        this.opts.onSpecialSfx?.('jailSlam');
        this.opts.onJailSlam?.({
          playerId: pid,
          reason: extractJailReason(deferredEvents),
        });
        finishMoveWithSettle();
      });
      return;
    }

    // 3. Step-by-step mascot hops (185ms per hop, capped smoothly at ~2.2s for long jumps)
    const steps = move.steps && move.steps.length > 0 ? move.steps : [move.to];
    const stepSec =
      steps.length > 12
        ? Math.max(0.075, Math.min(HOP_STEP_SEC, MAX_LONG_JUMP_SEC / steps.length))
        : HOP_STEP_SEC;
    const arcHeight = stepSec < 0.11 ? 0.62 : 0.92;

    const runStep = (idx: number) => {
      if (this.disposed || this.moveTokenByPlayer.get(pid) !== token) return;
      const tileIdx = steps[idx];
      const isFinal = idx === steps.length - 1;
      rig.getPosition(this.tmpVec);
      const from = { x: this.tmpVec.x, z: this.tmpVec.z };
      const dest = isFinal
        ? this.getDestinationSlot(pid, tileIdx, false)
        : getTokenSlotPosition(tileIdx, 0, 1, false);

      rig.triggerHop(from, dest, stepSec, arcHeight, () => {
        if (this.disposed || this.moveTokenByPlayer.get(pid) !== token) return;
        this.displayTileByPlayer.set(pid, tileIdx);
        this.env.triggerTileDip(tileIdx, isFinal ? 1.1 : 0.8);
        this.effects.spawnShockwave(dest.x, 0.04, dest.z, '#fff7dc', 1.25, 0.34);
        this.opts.onHopStep?.(idx, tileIdx);
        this.opts.onAudioEvent?.('hop', { step: idx });

        if (tileIdx === 0 && move.passedGo) {
          this.effects.spawnSparkles(dest.x, 0.78, dest.z, '#ffd43b', 20, 2.0);
        }

        if (this.latestGame) {
          this.refreshTileHighlights(this.latestGame);
          this.reportDisplayTile(this.latestGame);
        }

        if (isFinal) {
          finishMoveWithSettle();
        } else {
          runStep(idx + 1);
        }
      });
    };

    runStep(0);
  }

  private getPlayerAnchor(playerId: string | undefined): { x: number; y: number; z: number } {
    if (playerId) {
      const rig = this.rigs.get(playerId);
      if (rig) {
        rig.getPosition(this.tmpVec);
        return { x: this.tmpVec.x, y: 0.75, z: this.tmpVec.z };
      }
      const p = this.latestGame?.players.find((pl) => pl.id === playerId);
      if (p) {
        const l = getTileLayout(p.position);
        return { x: l.x, y: 0.75, z: l.z };
      }
    }
    return { x: BANK_ANCHOR.x, y: BANK_ANCHOR.y + 0.4, z: BANK_ANCHOR.z };
  }

  private playEventEffects(events: GameEvent[]): void {
    const game = this.latestGame;
    for (const ev of events) {
      const rig = ev.playerId ? this.rigs.get(ev.playerId) : undefined;
      switch (ev.kind) {
        case 'buy':
        case 'auction_win': {
          const pos = this.getPlayerAnchor(ev.playerId);
          rig?.triggerCelebrate(0.9);
          this.effects.spawnSparkles(pos.x, 0.9, pos.z, '#ffd43b', 22, 2.0);
          if (typeof ev.tileIndex === 'number') {
            const tl = getTileLayout(ev.tileIndex);
            this.effects.spawnShockwave(tl.x, 0.05, tl.z, '#52e38f', 2.2, 0.52);
          }
          this.effects.spawnCoinStream(pos, BANK_ANCHOR, 10);
          break;
        }
        case 'build': {
          if (typeof ev.tileIndex === 'number' && !this.poppedThisSync.has(ev.tileIndex)) {
            const isHotel = (game?.properties[ev.tileIndex]?.houses ?? 0) >= 5;
            this.triggerUpgradeVisuals(ev.tileIndex, isHotel);
          }
          rig?.triggerCelebrate(0.75);
          break;
        }
        case 'festival': {
          if (typeof ev.tileIndex === 'number') {
            const tl = getTileLayout(ev.tileIndex);
            this.effects.spawnFestivalBurst(tl.x, 0.38, tl.z);
            this.effects.spawnShockwave(tl.x, 0.06, tl.z, '#ffd43b', 3.1, 0.7);
            this.env.triggerTileDip(ev.tileIndex, 1.2);
          }
          rig?.triggerCelebrate(1.1);
          this.addShake(0.18);
          this.zoomPulse = Math.max(this.zoomPulse, 2.1);
          this.opts.onAudioEvent?.('festivalHost');
          this.opts.onSpecialSfx?.('festivalHost');
          break;
        }
        case 'pass_go':
        case 'cash_gain': {
          const pos = this.getPlayerAnchor(ev.playerId);
          rig?.triggerCelebrate(0.75);
          this.effects.spawnSparkles(pos.x, 0.95, pos.z, '#ffe066', 18, 1.8);
          this.effects.spawnCoinStream(BANK_ANCHOR, pos, 10);
          break;
        }
        case 'sale_accept': {
          const buyerPos = this.getPlayerAnchor(ev.playerId);
          const sellerPos = ev.targetPlayerId
            ? this.getPlayerAnchor(ev.targetPlayerId)
            : BANK_ANCHOR;
          rig?.triggerCelebrate(0.85);
          if (ev.targetPlayerId) {
            this.rigs.get(ev.targetPlayerId)?.triggerCelebrate(0.75);
          }
          this.effects.spawnCoinStream(buyerPos, sellerPos, 10);
          if (typeof ev.tileIndex === 'number') {
            const tl = getTileLayout(ev.tileIndex);
            this.effects.spawnSparkles(tl.x, 0.85, tl.z, '#ffd43b', 20, 1.9);
          }
          break;
        }
        case 'rent': {
          const fromPos = this.getPlayerAnchor(ev.playerId);
          const toPos = ev.targetPlayerId
            ? this.getPlayerAnchor(ev.targetPlayerId)
            : BANK_ANCHOR;
          rig?.triggerSad(0.85);
          const receiverRig = ev.targetPlayerId
            ? this.rigs.get(ev.targetPlayerId)
            : undefined;
          receiverRig?.triggerCelebrate(0.75);
          const amt = ev.amount ?? 50;
          const count = clamp(Math.round(amt / 30) + 5, 6, 18);
          this.effects.spawnCoinStream(fromPos, toPos, count);
          if (amt >= 200) {
            this.addShake(0.28);
          } else if (amt >= 80) {
            this.addShake(0.14);
          }
          break;
        }
        case 'tax':
        case 'cash_loss': {
          const fromPos = this.getPlayerAnchor(ev.playerId);
          const toPos = ev.targetPlayerId
            ? this.getPlayerAnchor(ev.targetPlayerId)
            : BANK_ANCHOR;
          rig?.triggerSad(0.75);
          this.effects.spawnCoinStream(fromPos, toPos, 8);
          if ((ev.amount ?? 0) >= 150) {
            this.addShake(0.16);
          }
          break;
        }
        case 'card': {
          const deck = resolveDeckFromEvent(ev, game);
          this.env.pulseDeck(deck);
          break;
        }
        default:
          break;
      }
    }
  }

  private triggerUpgradeVisuals(tileIndex: number, isHotel: boolean): void {
    const layout = getTileLayout(tileIndex);
    this.effects.spawnUpgradeBurst(
      layout.buildingAnchor.x,
      isHotel ? 0.65 : 0.4,
      layout.buildingAnchor.z,
      isHotel
    );
    this.env.triggerTileDip(tileIndex, isHotel ? 1.15 : 0.85);
    this.addShake(isHotel ? 0.14 : 0.09);
    this.zoomPulse = Math.max(this.zoomPulse, isHotel ? 2.6 : 1.5);
    this.opts.onAudioEvent?.('upgrade', { isHotel });
    this.opts.onSpecialSfx?.('upgrade');
  }

  private handleBuildingPop(tileIndex: number, isHotel: boolean): void {
    this.poppedThisSync.add(tileIndex);
    this.triggerUpgradeVisuals(tileIndex, isHotel);
  }

  // ---- Internal: Camera Controller ----

  private getOverviewMargin(): number {
    const aspect = this.width / Math.max(1, this.height);
    return aspect < 0.78 ? OVERVIEW_MARGIN_PORTRAIT : OVERVIEW_MARGIN_WIDE;
  }

  private getOverviewPitch(): number {
    const aspect = this.width / Math.max(1, this.height);
    if (aspect < 0.78) return CAMERA_DEFAULTS.overviewPitch;
    return 0.82;
  }

  private getOverviewTarget(): THREE.Vector3 {
    const aspect = this.width / Math.max(1, this.height);
    // Slight forward-down shift on portrait centers the diamond neatly between top HUD & bottom dock
    if (aspect < 0.78) {
      return new THREE.Vector3(0.45, -0.35, 0.45);
    }
    // In widescreen landscape, shift target slightly screen-left (-CAM_RIGHT) & screen-up (+CAM_FWD)
    // so the 3D diamond visually centers cleanly between the left player rail and bottom-right dock
    if (aspect > 1.15) {
      const rightShift = -0.68;
      const fwdShift = 0.16;
      return new THREE.Vector3(
        rightShift * CAM_RIGHT_X + fwdShift * CAM_FWD_X,
        -0.25,
        rightShift * CAM_RIGHT_Z + fwdShift * CAM_FWD_Z
      );
    }
    return new THREE.Vector3(0, -0.25, 0);
  }

  private setCameraMode(next: CameraMode): void {
    this.mode = next;
    this.emitCameraMode(next === 'manual' ? 'manual' : this.autoFollow ? 'auto' : 'manual');
  }

  private emitCameraMode(mode: 'auto' | 'manual'): void {
    if (this.lastReportedCamMode === mode) return;
    this.lastReportedCamMode = mode;
    this.opts.onCameraModeChange?.(mode);
  }

  private scheduleReturnToOverview(delayMs: number): void {
    this.clearTimer(this.followReturnTimer);
    this.followReturnTimer = this.scheduleTimer(() => {
      this.followReturnTimer = null;
      if (this.disposed || !this.autoFollow) return;
      if (
        this.hoppingPlayers.size > 0 ||
        this.settlingPlayers.size > 0 ||
        this.dicePair.isRolling()
      ) {
        return;
      }
      if (this.latestGame && this.getPromptFocusTile(this.latestGame) !== null) {
        if (this.mode !== 'manual') this.setCameraMode('buy');
        return;
      }
      if (this.mode !== 'manual') {
        this.followPlayerId = null;
        this.setCameraMode('overview');
      }
    }, delayMs);
  }

  private clampGoalTarget(): void {
    const len = Math.hypot(this.goalTarget.x, this.goalTarget.z);
    if (len > PAN_CLAMP_RADIUS) {
      const s = PAN_CLAMP_RADIUS / len;
      this.goalTarget.x *= s;
      this.goalTarget.z *= s;
    }
  }

  private updateCamera(dt: number): void {
    const overviewPitch = this.getOverviewPitch();
    if (this.mode === 'intro') {
      this.introElapsed += dt;
      const t = this.getOverviewTarget();
      this.goalTarget.copy(t);
      this.goalDist = this.overviewDist;
      this.goalPitch = overviewPitch;
      if (this.introElapsed >= INTRO_DURATION) {
        this.mode = 'overview';
      }
    } else if (this.mode === 'overview') {
      this.goalTarget.copy(this.getOverviewTarget());
      this.goalDist = this.overviewDist;
      this.goalPitch = overviewPitch;
    } else if (this.mode === 'roll') {
      this.goalTarget.set(0, 0.2, 0);
      this.goalDist = this.overviewDist * 0.8;
      this.goalPitch = 0.74;
    } else if (this.mode === 'follow') {
      const pid =
        this.followPlayerId ??
        this.latestGame?.players[this.latestGame.currentPlayerIndex]?.id ??
        null;
      const rig = pid ? this.rigs.get(pid) : undefined;
      if (rig) {
        rig.getPosition(this.tmpVec);
        this.goalTarget.set(this.tmpVec.x, 0.3, this.tmpVec.z);
        this.clampGoalTarget();
      }
      const isAirportFlight = this.latestGame?.lastMove?.reason === 'airport';
      this.goalDist = this.overviewDist * (isAirportFlight ? 0.72 : 0.56);
      this.goalPitch = isAirportFlight ? 0.66 : 0.6;
    } else if (this.mode === 'buy') {
      const tileIdx =
        (this.latestGame ? this.getPromptFocusTile(this.latestGame) : null) ??
        this.targetTileIndex;
      if (typeof tileIdx === 'number') {
        const l = getTileLayout(tileIdx);
        const aspect = this.width / Math.max(1, this.height);
        if (aspect < 0.78) {
          // Bias target toward (+X, +Z) on portrait so the landing tile sits cleanly above the glossy card
          this.goalTarget.set(l.x + 1.55, 0.15, l.z + 1.55);
        } else if (aspect > 1.15) {
          // Bias target slightly right on landscape so the landing tile sits visibly beside the right card
          this.goalTarget.set(
            l.x + 1.15 * CAM_RIGHT_X,
            0.15,
            l.z + 1.15 * CAM_RIGHT_Z
          );
        } else {
          this.goalTarget.set(l.x + 0.4, 0.15, l.z + 0.4);
        }
        this.clampGoalTarget();
      }
      this.goalDist = this.overviewDist * 0.62;
      this.goalPitch = 0.62;
    }

    const posLambda = this.mode === 'intro' ? 3.8 : this.mode === 'manual' ? 14 : 5.4;
    const distLambda = this.mode === 'intro' ? 3.6 : this.mode === 'manual' ? 14 : 4.8;

    this.curTarget.x = damp(this.curTarget.x, this.goalTarget.x, posLambda, dt);
    this.curTarget.y = damp(this.curTarget.y, this.goalTarget.y, posLambda, dt);
    this.curTarget.z = damp(this.curTarget.z, this.goalTarget.z, posLambda, dt);
    this.curDist = damp(this.curDist, this.goalDist, distLambda, dt);
    this.curPitch = damp(this.curPitch, this.goalPitch, distLambda, dt);

    // Decay micro screen-shake & build zoom pulse
    if (this.shakeIntensity > 0.001) {
      this.shakeIntensity *= Math.exp(-dt * 9.5);
    } else {
      this.shakeIntensity = 0;
    }
    if (this.zoomPulse > 0.005) {
      this.zoomPulse *= Math.exp(-dt * 6.0);
    } else {
      this.zoomPulse = 0;
    }

    this.applyCameraTransform();
  }

  private applyCameraTransform(): void {
    const dist = Math.max(10, this.curDist - this.zoomPulse);
    const cosP = Math.cos(this.curPitch);
    const sinP = Math.sin(this.curPitch);
    const horiz = dist * cosP;

    let sx = 0;
    let sy = 0;
    let sz = 0;
    if (this.shakeIntensity > 0) {
      const mag = this.shakeIntensity * (0.4 + dist * 0.012);
      sx = (Math.sin(this.elapsedSec * 67.3) + Math.cos(this.elapsedSec * 41.7)) * 0.5 * mag;
      sy = Math.sin(this.elapsedSec * 53.9) * mag * 0.7;
      sz = Math.cos(this.elapsedSec * 61.1) * mag * 0.5;
    }

    this.camera.position.set(
      this.curTarget.x + horiz * COS_AZ + sx,
      this.curTarget.y + dist * sinP + sy,
      this.curTarget.z + horiz * SIN_AZ + sz
    );
    this.camera.lookAt(
      this.curTarget.x + sx * 0.25,
      this.curTarget.y + sy * 0.25,
      this.curTarget.z + sz * 0.25
    );
  }

  // ---- Internal: Pointer / Pinch / Wheel / Raycast ----

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);

    const prevOverview = this.overviewDist;
    const nextPitch = this.getOverviewPitch();
    this.overviewDist = getOverviewCameraDistance(
      aspect,
      CAMERA_DEFAULTS.vFov,
      this.getOverviewMargin(),
      nextPitch
    );
    if (this.mode === 'manual' && prevOverview > 0) {
      const ratio = clamp(this.goalDist / prevOverview, 0.34, 1.25);
      this.goalDist = this.overviewDist * ratio;
    } else if (this.mode === 'overview') {
      this.goalDist = this.overviewDist;
      this.curDist = this.overviewDist;
      this.goalPitch = nextPitch;
      this.curPitch = nextPitch;
      this.goalTarget.copy(this.getOverviewTarget());
      this.curTarget.copy(this.goalTarget);
    }
  }

  private getPinchDistance(): number {
    const vals = Array.from(this.pointers.values());
    if (vals.length < 2) return 0;
    return Math.hypot(vals[0].x - vals[1].x, vals[0].y - vals[1].y);
  }

  /**
   * Maps viewport clientX/clientY into the canvas's logical (width × height) coordinates,
   * automatically inverting the clockwise 90° CSS rotation used when landscape mode runs
   * on a portrait-locked mobile viewport.
   */
  private clientToLocal(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const u = (clientX - rect.left) / rect.width;
    const v = (clientY - rect.top) / rect.height;
    const isRot90 =
      this.rotated90 ||
      ((rect.height > rect.width) !== (this.height > this.width) &&
        Math.abs(rect.width - rect.height) > 20);
    if (isRot90) {
      return {
        x: v * this.width,
        y: (1 - u) * this.height,
      };
    }
    return {
      x: u * this.width,
      y: v * this.height,
    };
  }

  private raycastTile(clientX: number, clientY: number): number | null {
    const local = this.clientToLocal(clientX, clientY);
    if (!local) return null;
    this.ndc.x = (local.x / Math.max(1, this.width)) * 2 - 1;
    this.ndc.y = -(local.y / Math.max(1, this.height)) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitMeshes, false);
    if (hits.length === 0) return null;
    const idx = hits[0].object.userData?.tileIndex;
    return typeof idx === 'number' && idx >= 0 && idx < 40 ? idx : null;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const local = this.clientToLocal(e.clientX, e.clientY) ?? { x: e.clientX, y: e.clientY };
    this.pointers.set(e.pointerId, {
      x: local.x,
      y: local.y,
      startX: local.x,
      startY: local.y,
    });
    try {
      this.renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture failure
    }

    if (this.pointers.size === 1) {
      this.primaryPointerId = e.pointerId;
      this.isDragging = false;
      this.wasMultiTouch = false;
    } else if (this.pointers.size === 2) {
      this.wasMultiTouch = true;
      this.isDragging = true;
      this.pinchStartDist = Math.max(1, this.getPinchDistance());
      this.pinchStartCamDist = this.goalDist;
      this.setCameraMode('manual');
      this.opts.onDraggingChange?.(true);
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const track = this.pointers.get(e.pointerId);
    if (!track) return;
    const local = this.clientToLocal(e.clientX, e.clientY) ?? { x: e.clientX, y: e.clientY };
    const dx = local.x - track.x;
    const dy = local.y - track.y;
    track.x = local.x;
    track.y = local.y;

    if (this.pointers.size >= 2) {
      const distNow = Math.max(1, this.getPinchDistance());
      const scale = this.pinchStartDist / distNow;
      this.applyManualZoom(this.pinchStartCamDist * scale);
      return;
    }

    if (e.pointerId !== this.primaryPointerId) return;
    const moved = Math.hypot(track.x - track.startX, track.y - track.startY);
    if (!this.isDragging && moved >= TAP_MOVE_PX) {
      this.isDragging = true;
      this.clearTimer(this.followReturnTimer);
      this.followReturnTimer = null;
      if (this.mode !== 'manual') {
        this.goalTarget.copy(this.curTarget);
        this.goalDist = this.curDist;
        this.goalPitch = this.curPitch;
        this.setCameraMode('manual');
      }
      this.opts.onDraggingChange?.(true);
    }

    if (this.isDragging && (dx !== 0 || dy !== 0)) {
      const tanV = Math.tan((CAMERA_DEFAULTS.vFov * Math.PI) / 360);
      const worldPerPx = (2 * this.curDist * tanV) / Math.max(1, this.height);
      const sinP = Math.max(0.35, Math.sin(this.curPitch));
      const panRight = -dx * worldPerPx;
      const panFwd = (dy * worldPerPx) / sinP;
      this.goalTarget.x += panRight * CAM_RIGHT_X + panFwd * CAM_FWD_X;
      this.goalTarget.z += panRight * CAM_RIGHT_Z + panFwd * CAM_FWD_Z;
      this.clampGoalTarget();
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const track = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    try {
      this.renderer.domElement.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const local = this.clientToLocal(e.clientX, e.clientY) ?? { x: e.clientX, y: e.clientY };
    const wasTap =
      track &&
      !this.isDragging &&
      !this.wasMultiTouch &&
      e.type === 'pointerup' &&
      Math.hypot(local.x - track.startX, local.y - track.startY) < TAP_MOVE_PX;

    if (this.pointers.size === 0) {
      if (this.isDragging) {
        this.opts.onDraggingChange?.(false);
      }
      this.isDragging = false;
      this.wasMultiTouch = false;
      this.primaryPointerId = null;
    }

    if (!wasTap) return;

    const now = performance.now();
    const prev = this.lastTap;
    const isDoubleTap =
      prev !== null &&
      now - prev.time <= DOUBLE_TAP_MS &&
      Math.hypot(local.x - prev.x, local.y - prev.y) <= DOUBLE_TAP_PX;

    const hitTile = this.raycastTile(e.clientX, e.clientY);

    // Interactive 3D tile picking for Airport / Festival overrides normal deed inspection
    if (
      hitTile !== null &&
      this.selectableTileSet.has(hitTile) &&
      this.opts.onQuickSelectTile
    ) {
      this.lastTap = null;
      this.env.triggerTileDip(hitTile, 0.9);
      this.opts.onQuickSelectTile(hitTile);
      return;
    }

    if (isDoubleTap) {
      this.lastTap = null;
      this.handleDoubleTapZoom(hitTile);
      return;
    }

    this.lastTap = { time: now, x: local.x, y: local.y };
    if (hitTile !== null) {
      this.env.triggerTileDip(hitTile, 0.55);
      this.opts.onSelectTile?.(hitTile);
    }
  };

  private handleDoubleTapZoom(tileIndex: number | null): void {
    this.clearTimer(this.followReturnTimer);
    this.followReturnTimer = null;
    if (this.curDist < this.overviewDist * 0.78) {
      this.resetCamera();
      return;
    }
    if (tileIndex !== null) {
      const l = getTileLayout(tileIndex);
      this.goalTarget.set(l.x, 0.1, l.z);
    } else {
      this.goalTarget.set(0, 0.1, 0);
    }
    this.clampGoalTarget();
    this.applyManualZoom(this.overviewDist * 0.52, true);
  }

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.clearTimer(this.followReturnTimer);
    this.followReturnTimer = null;
    const factor = Math.exp(e.deltaY * 0.0012);
    this.applyManualZoom((this.mode === 'manual' ? this.goalDist : this.curDist) * factor);
  };

  private applyManualZoom(nextDist: number, preserveGoalTarget = false): void {
    const minDist = this.overviewDist * 0.34;
    const maxDist = this.overviewDist * 1.24;
    this.goalDist = clamp(nextDist, minDist, maxDist);
    const t = (this.goalDist - minDist) / Math.max(0.01, maxDist - minDist);
    this.goalPitch = THREE.MathUtils.lerp(0.56, this.getOverviewPitch(), t);
    if (this.mode !== 'manual') {
      if (!preserveGoalTarget) {
        this.goalTarget.copy(this.curTarget);
      }
      this.setCameraMode('manual');
    }
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.opts.onContextLost?.();
  };

  // ---- Internal: Main Loop & Timers ----

  private scheduleTimer(fn: () => void, ms: number): number {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
    return id;
  }

  private clearTimer(id: number | null): void {
    if (id === null) return;
    window.clearTimeout(id);
    this.timers.delete(id);
  }

  private animate = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = window.requestAnimationFrame(this.animate);

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.elapsedSec += dt;

    this.env.update(dt, this.elapsedSec);
    this.buildings.update(dt, this.elapsedSec);
    this.dicePair.update(dt, this.elapsedSec);
    this.effects.update(dt, this.elapsedSec);

    for (const [id, rig] of this.rigs.entries()) {
      const targetS = this.targetScaleByPlayer.get(id) ?? 1;
      const curS = rig.group.scale.x;
      if (Math.abs(targetS - curS) > 0.002) {
        rig.group.scale.setScalar(damp(curS, targetS, 10, dt));
      }
      rig.update(dt, this.elapsedSec);
    }

    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);

    const zoomRatio = this.getZoomRatio();
    const nextZoomed = this.lastReportedZoomed
      ? zoomRatio > 1.16
      : zoomRatio >= 1.24;
    if (nextZoomed !== this.lastReportedZoomed) {
      this.lastReportedZoomed = nextZoomed;
      this.opts.onZoomChange?.(nextZoomed, zoomRatio);
    }

    if (this.opts.onFrameProject) {
      this.camera.updateMatrixWorld();
      this.frameHelpers.zoomRatio = zoomRatio;
      this.frameHelpers.viewportWidth = this.width;
      this.frameHelpers.viewportHeight = this.height;
      this.frameHelpers.focusX = this.curTarget.x;
      this.frameHelpers.focusZ = this.curTarget.z;
      this.opts.onFrameProject(this.getPlayerScreenPos, this.frameHelpers);
    }
  };
}
