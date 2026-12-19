import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { Focus, Maximize2, ZoomIn } from 'lucide-react';
import {
  GROUP_COLORS,
  GROUP_TILES,
  TILES,
  UTILITY_MULTIPLIERS,
  isOwnable,
} from '@shared/boardData.js';
import { getRingColor } from '@shared/cosmetics.js';
import { getEffectiveRent } from '@shared/engine.js';
import type { GameAction, GameState, MapId, TileDef } from '@shared/types';
import { getTileLayout } from '../game3d/constants';
import {
  BoardScene,
  type DiceRevealInfo,
  type FrameProjectionHelpers,
  type SpecialSfxKind,
} from '../game3d/BoardScene';
import MascotAvatar from './MascotAvatar';
import '../styles/board.css';

export interface ActiveEmote {
  id: string;
  playerId: string;
  emote: string;
}

export interface FloatingText {
  id: string;
  playerId: string;
  text: string;
  tone: 'good' | 'bad' | 'info';
}

export interface GameBoardProps {
  game: GameState;
  myPlayerId: string;
  selectedTile: number | null;
  onSelectTile: (tileIndex: number) => void;
  diceRolling: boolean;
  activeEmotes: Array<{ id: string; playerId: string; emote: string }>;
  floatingTexts: Array<{
    id: string;
    playerId: string;
    text: string;
    tone: 'good' | 'bad' | 'info';
  }>;
  onHopStep?: (step: number) => void;
  onDiceBounce?: (bounceIndex: number) => void;
  onDiceSettled?: (info: { dice: [number, number]; total: number; isDouble: boolean }) => void;
  onCameraModeChange?: (mode: 'auto' | 'manual') => void;
  onAnimatingChange?: (animating: boolean) => void;
  isMyTurn?: boolean;
  onAction?: (action: GameAction, actingPlayerId?: string) => void;
  onSpecialSfx?: (kind: SpecialSfxKind) => void;
  mapId?: MapId;
  layoutMode?: 'portrait' | 'landscape';
  rotated90?: boolean;
}

interface BurstState extends DiceRevealInfo {
  key: number;
}

interface JailAlertState {
  key: number;
  playerId: string;
  reason: string;
}

interface TileLabelDatum {
  tileIndex: number;
  compactName: string;
  zoomName: string;
  groupColor: string;
  isTax: boolean;
  isOwned: boolean;
  ownerHex: string | null;
  ownerDarkText: boolean;
  valueText: string;
}

interface SpotlightCardDatum {
  tileIndex: number;
  title: string;
  dotColor: string;
  accentHex: string;
  mainText: string;
  isFestival: boolean;
  ownerName?: string;
  ownerHex?: string;
  tierText?: string;
  subText?: string;
}

const LABELABLE_TILES: readonly TileDef[] = TILES.filter(
  (t) => isOwnable(t) || t.type === 'tax'
);

type PillMode = 'compact' | 'all' | 'local';

interface LabelBox {
  tileIdx: number;
  el: HTMLDivElement;
  mode: PillMode;
  ax: number;
  ay: number;
  ix: number;
  iy: number;
  x: number;
  y: number;
  hw: number;
  hh: number;
}

interface FixedRect {
  x: number;
  y: number;
  hw: number;
  hh: number;
  pushLeft?: boolean;
}

const EDGE_LANE_MAP = new Map<number, 0 | 1>();
(() => {
  const edges: Array<{ list: number[]; startLane: 0 | 1 }> = [
    { list: LABELABLE_TILES.filter((t) => t.index > 0 && t.index < 10).map((t) => t.index), startLane: 0 },
    { list: LABELABLE_TILES.filter((t) => t.index > 10 && t.index < 20).map((t) => t.index), startLane: 0 },
    { list: LABELABLE_TILES.filter((t) => t.index > 20 && t.index < 30).map((t) => t.index), startLane: 1 },
    { list: LABELABLE_TILES.filter((t) => t.index > 30 && t.index < 40).map((t) => t.index), startLane: 0 },
  ];
  for (const edge of edges) {
    edge.list.sort((a, b) => a - b);
    edge.list.forEach((tileIdx, k) => {
      EDGE_LANE_MAP.set(tileIdx, ((k + edge.startLane) % 2) as 0 | 1);
    });
  }
})();

function getEdgeOutwardScreen(tileIndex: number): [number, number] {
  if (tileIndex > 0 && tileIndex < 10) return [-0.64, 0.77];
  if (tileIndex > 10 && tileIndex < 20) return [-0.59, -0.81];
  if (tileIndex > 20 && tileIndex < 30) return [0.59, -0.81];
  if (tileIndex > 30 && tileIndex < 40) return [0.64, 0.77];
  return [0, 0];
}

function getFallbackPillSize(mode: PillMode): { hw: number; hh: number } {
  if (mode === 'all') return { hw: 20, hh: 10.5 };
  if (mode === 'local') return { hw: 26, hh: 12.5 };
  return { hw: 18, hh: 8.5 };
}

function clampBoxToViewport(
  b: LabelBox,
  vw: number,
  topSafe: number,
  botSafe: number,
  leftSafe = 5,
  rightSafe = 5
): void {
  const minX = leftSafe + b.hw;
  const maxX = Math.max(minX, vw - b.hw - rightSafe);
  const minY = topSafe + b.hh;
  const maxY = Math.max(minY, botSafe - b.hh);
  b.x = Math.max(minX, Math.min(maxX, b.x));
  b.y = Math.max(minY, Math.min(maxY, b.y));
}

function resolveLabelOverlaps(
  boxes: LabelBox[],
  obstacles: FixedRect[],
  vw: number,
  topSafe: number,
  botSafe: number,
  leftSafe = 5,
  rightSafe = 5
): void {
  const gapX = 3;
  const gapY = 2.5;
  const iters = 14;

  for (let it = 0; it < iters; it++) {
    // Gentle spring toward ideal staggered position during early passes
    if (it < 8) {
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        b.x += (b.ix - b.x) * 0.08;
        b.y += (b.iy - b.y) * 0.08;
      }
    }

    // Separate movable pills from fixed UI obstacles (camera buttons, festival badge, spotlight card)
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      for (let k = 0; k < obstacles.length; k++) {
        const o = obstacles[k];
        const dx = a.x - o.x;
        const dy = a.y - o.y;
        const ox = a.hw + o.hw + gapX - Math.abs(dx);
        const oy = a.hh + o.hh + gapY - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          if (o.pushLeft) {
            if (o.y + o.hh - a.y < 14 && oy < ox * 0.85) {
              a.y += oy;
            } else {
              a.x -= ox;
            }
          } else if (oy * 0.88 < ox) {
            a.y += dy >= 0 ? oy : -oy;
          } else {
            a.x += dx >= 0 ? ox : -ox;
          }
        }
      }
    }

    // Separate overlapping movable pills symmetrically
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const ox = a.hw + b.hw + gapX - Math.abs(dx);
        const oy = a.hh + b.hh + gapY - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          if (oy * 0.88 < ox) {
            const sign = dy === 0 ? (a.iy >= b.iy ? 1 : -1) : dy > 0 ? 1 : -1;
            const push = oy * 0.52;
            a.y += sign * push;
            b.y -= sign * push;
          } else {
            const sign = dx === 0 ? (a.ix >= b.ix ? 1 : -1) : dx > 0 ? 1 : -1;
            const push = ox * 0.52;
            a.x += sign * push;
            b.x -= sign * push;
          }
        }
      }
    }

    // Strictly clamp every pill inside viewport & HUD safe bounds
    for (let i = 0; i < boxes.length; i++) {
      clampBoxToViewport(boxes[i], vw, topSafe, botSafe, leftSafe, rightSafe);
    }
  }
}

const RETINA_SHORT_NAMES: Record<number, string> = {
  1: 'Medit',
  3: 'Baltic',
  4: 'Thuế',
  5: 'Read',
  6: 'Orient',
  8: 'Verm',
  9: 'Conn',
  11: 'St.Ch',
  12: 'Điện',
  13: 'States',
  14: 'Virg',
  15: 'Penn',
  16: 'St.Jam',
  18: 'Tenn',
  19: 'NY',
  21: 'Kent',
  23: 'Ind',
  24: 'Illin',
  25: 'B&O',
  26: 'Atlan',
  27: 'Ventn',
  28: 'Nước',
  29: 'Marv',
  31: 'Pacif',
  32: 'N.Car',
  34: 'Penn',
  35: 'Short',
  37: 'Park',
  38: 'Xa Xỉ',
  39: 'Boardw',
};

function isBrightHex(hex: string | null | undefined): boolean {
  if (!hex) return false;
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return false;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.64;
}

function getUtilityFactor(game: GameState, ownerId: string): number {
  const ownedCount = GROUP_TILES.utility.filter(
    (idx) => game.properties[idx]?.ownerId === ownerId
  ).length;
  return UTILITY_MULTIPLIERS[Math.max(0, Math.min(1, ownedCount - 1))] ?? 4;
}

function getLatestWhisper(game: GameState): { key: string; text: string } | null {
  if (game.recentEvents && game.recentEvents.length > 0) {
    for (let i = game.recentEvents.length - 1; i >= 0; i -= 1) {
      const ev = game.recentEvents[i];
      if (ev?.text) return { key: `ev-${ev.seq}`, text: ev.text };
    }
  }
  if (game.logs && game.logs.length > 0) {
    const last = game.logs[game.logs.length - 1];
    if (last?.text) return { key: `log-${last.id}`, text: last.text };
  }
  return null;
}

function getTileDotColor(tileIndex: number): string {
  const tile = TILES[tileIndex];
  if (!tile) return '#c9a66b';
  if (tile.group && GROUP_COLORS[tile.group]) return GROUP_COLORS[tile.group];
  switch (tile.type) {
    case 'go':
      return '#E63946';
    case 'chance':
      return '#F7941D';
    case 'community':
      return '#38A3F1';
    case 'jail':
      return '#475569';
    case 'airport':
      return '#0EA5E9';
    case 'festival':
      return '#F59E0B';
    case 'tax':
      return '#D6456B';
    default:
      return '#C9A66B';
  }
}

function buildSpotlightCardDatum(
  game: GameState,
  tileIndex: number
): SpotlightCardDatum | null {
  const tile = TILES[tileIndex];
  if (!tile) return null;

  const prop = game.properties[tileIndex];
  const dotColor = getTileDotColor(tileIndex);
  const isFestival = Boolean(game.festival && game.festival.tileIndex === tileIndex);
  const festMult = isFestival && game.festival ? game.festival.multiplier : 1;

  if (isOwnable(tile)) {
    if (prop?.ownerId) {
      const owner = game.players.find((p) => p.id === prop.ownerId);
      const ownerHex = owner ? getRingColor(owner.avatar.ringColor).hex : '#ffd43b';
      const rentStr =
        tile.type === 'utility'
          ? `${getUtilityFactor(game, prop.ownerId) * festMult}×🎲`
          : `$${getEffectiveRent(game, tileIndex).toLocaleString('en-US')}`;
      const mainText = isFestival ? `🏆 ×${festMult} THUÊ ${rentStr}` : `THUÊ ${rentStr}`;
      const tierText =
        prop.houses === 5
          ? '🏨 KS'
          : prop.houses > 0
            ? `🏠 ${prop.houses}`
            : undefined;
      return {
        tileIndex,
        title: tile.name,
        dotColor,
        accentHex: isFestival ? '#ffd43b' : ownerHex,
        mainText,
        isFestival,
        ownerName: owner?.name,
        ownerHex,
        tierText,
      };
    }

    return {
      tileIndex,
      title: tile.name,
      dotColor,
      accentHex: dotColor,
      mainText: `MUA $${(tile.price ?? 0).toLocaleString('en-US')}`,
      isFestival: false,
      subText:
        typeof tile.houseCost === 'number'
          ? `Xây nhà $${tile.houseCost}`
          : 'Chưa có chủ',
    };
  }

  switch (tile.type) {
    case 'go':
      return {
        tileIndex,
        title: 'Xuất Phát • GO',
        dotColor,
        accentHex: '#ef4444',
        mainText: '+$200',
        isFestival: false,
        subText: 'Thưởng khi đi qua',
      };
    case 'tax':
      return {
        tileIndex,
        title: tile.viLabel ?? tile.name,
        dotColor,
        accentHex: '#e11d48',
        mainText: `-$${(tile.taxAmount ?? 0).toLocaleString('en-US')}`,
        isFestival: false,
        subText: 'Nộp Ngân Hàng',
      };
    case 'airport':
      return {
        tileIndex,
        title: 'Sân Bay Quốc Tế',
        dotColor,
        accentHex: '#38bdf8',
        mainText: '✈️ BAY TỰ DO',
        isFestival: false,
        subText: 'Chọn mọi ô lượt sau',
      };
    case 'festival':
      return {
        tileIndex,
        title: 'Tổ Chức Giải Đấu',
        dotColor,
        accentHex: '#f59e0b',
        mainText: `🏆 ×${Math.min(5, (game.festivalHostCount ?? 0) + 2)} TIỀN THUÊ`,
        isFestival: true,
        subText: 'Chọn 1 ô đất của bạn',
      };
    case 'jail':
      return {
        tileIndex,
        title: 'Trại Giam #10',
        dotColor,
        accentHex: '#94a3b8',
        mainText: '🚔 BẢO LÃNH $50',
        isFestival: false,
        subText: 'Ghé thăm / Tù',
      };
    case 'chance':
      return {
        tileIndex,
        title: 'Cơ Hội • Chance',
        dotColor,
        accentHex: '#f7941d',
        mainText: '❓ RÚT THẺ CƠ HỘI',
        isFestival: false,
      };
    case 'community':
      return {
        tileIndex,
        title: 'Khí Vận • Chest',
        dotColor,
        accentHex: '#38a3f1',
        mainText: '💎 RÚT THẺ KHÍ VẬN',
        isFestival: false,
      };
    default:
      return null;
  }
}

export function GameBoard({
  game,
  myPlayerId,
  selectedTile,
  onSelectTile,
  diceRolling,
  activeEmotes,
  floatingTexts,
  onHopStep,
  onDiceBounce,
  onDiceSettled,
  onCameraModeChange,
  onAnimatingChange,
  isMyTurn,
  onAction,
  onSpecialSfx,
  mapId = 'tropical',
  layoutMode = 'portrait',
  rotated90 = false,
}: GameBoardProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<BoardScene | null>(null);
  const anchorRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const tileLabelRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const tileLeaderRefs = useRef<
    Map<number, { group: SVGGElement; line: SVGLineElement; dot: SVGCircleElement }>
  >(new Map());
  const tileSizeCacheRef = useRef<Map<number, { hw: number; hh: number }>>(new Map());
  const tileLocalFlagRef = useRef<Set<number>>(new Set());
  const festPillRef = useRef<HTMLDivElement | null>(null);
  const spotCardRef = useRef<HTMLDivElement | null>(null);

  const burstTimerRef = useRef<number | null>(null);
  const whisperTimerRef = useRef<number | null>(null);
  const jailTimerRef = useRef<number | null>(null);
  const burstSeqRef = useRef(0);
  const jailAlertKeyRef = useRef(0);
  const lastJailEventSeqRef = useRef<number>(game.eventSeq ?? 0);

  const onSelectTileRef = useRef(onSelectTile);
  const onActionRef = useRef(onAction);
  const onSpecialSfxRef = useRef(onSpecialSfx);
  const onHopStepRef = useRef(onHopStep);
  const onDiceBounceRef = useRef(onDiceBounce);
  const onDiceSettledRef = useRef(onDiceSettled);
  const onCameraModeChangeRef = useRef(onCameraModeChange);
  const onAnimatingChangeRef = useRef(onAnimatingChange);
  const latestGameRef = useRef(game);
  const latestSelectedRef = useRef(selectedTile);
  const boardAnimatingRef = useRef(false);

  const [webglError, setWebglError] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [camAuto, setCamAuto] = useState(true);
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomDetail, setZoomDetail] = useState(false);
  const [showAllPrices, setShowAllPrices] = useState(false);
  const [activeSpotlightTile, setActiveSpotlightTile] = useState<number | null>(null);
  const [boardAnimating, setBoardAnimating] = useState(false);
  const [diceBurst, setDiceBurst] = useState<BurstState | null>(null);
  const [jailAlert, setJailAlert] = useState<JailAlertState | null>(null);
  const [displayTile, setDisplayTile] = useState<number>(
    () => game.players[game.currentPlayerIndex]?.position ?? 0
  );
  const [visibleWhisper, setVisibleWhisper] = useState<{ key: string; text: string } | null>(
    null
  );
  const lastWhisperKeyRef = useRef<string | null>(null);

  const showAllPricesRef = useRef(showAllPrices);
  const zoomDetailRef = useRef(zoomDetail);
  const activeSpotlightRef = useRef<number | null>(activeSpotlightTile);
  const festivalTileRef = useRef<number | null>(game.festival?.tileIndex ?? null);
  const layoutModeRef = useRef(layoutMode);
  const rotated90Ref = useRef(rotated90);

  onSelectTileRef.current = onSelectTile;
  onActionRef.current = onAction;
  onSpecialSfxRef.current = onSpecialSfx;
  onHopStepRef.current = onHopStep;
  onDiceBounceRef.current = onDiceBounce;
  onDiceSettledRef.current = onDiceSettled;
  onCameraModeChangeRef.current = onCameraModeChange;
  onAnimatingChangeRef.current = onAnimatingChange;
  latestGameRef.current = game;
  latestSelectedRef.current = selectedTile;
  showAllPricesRef.current = showAllPrices;
  activeSpotlightRef.current = activeSpotlightTile;
  festivalTileRef.current = game.festival?.tileIndex ?? null;
  layoutModeRef.current = layoutMode;
  rotated90Ref.current = rotated90;

  const currentPlayer = game.players[game.currentPlayerIndex];
  const effectiveIsMyTurn =
    typeof isMyTurn === 'boolean'
      ? isMyTurn
      : Boolean(currentPlayer && currentPlayer.id === myPlayerId && !currentPlayer.isBot);

  const triggerJailOverlay = useCallback((playerId: string, reason: string) => {
    jailAlertKeyRef.current += 1;
    setJailAlert({ key: jailAlertKeyRef.current, playerId, reason });
    if (jailTimerRef.current !== null) {
      window.clearTimeout(jailTimerRef.current);
    }
    jailTimerRef.current = window.setTimeout(() => {
      setJailAlert(null);
      jailTimerRef.current = null;
    }, 1850);
  }, []);

  const dismissJailOverlay = useCallback(() => {
    if (jailTimerRef.current !== null) {
      window.clearTimeout(jailTimerRef.current);
      jailTimerRef.current = null;
    }
    setJailAlert(null);
  }, []);

  // Mount Three.js BoardScene (rebuilds cleanly when mapId switches Tropical <-> Cyberpunk)
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let controller: BoardScene | null = null;
    try {
      controller = new BoardScene({
        container,
        mapId,
        rotated90: rotated90Ref.current,
        onSelectTile: (tileIndex) => onSelectTileRef.current(tileIndex),
        onQuickSelectTile: (tileIndex) => {
          const phase = latestGameRef.current.phase;
          if (phase === 'airport_select' && onActionRef.current) {
            onActionRef.current({ type: 'FLY_TO_TILE', tileIndex });
          } else if (phase === 'festival_select' && onActionRef.current) {
            onActionRef.current({ type: 'SELECT_FESTIVAL_TILE', tileIndex });
          } else {
            onSelectTileRef.current(tileIndex);
          }
        },
        onHopStep: (step) => onHopStepRef.current?.(step),
        onDiceBounce: (idx) => onDiceBounceRef.current?.(idx),
        onSpecialSfx: (kind) => onSpecialSfxRef.current?.(kind),
        onJailSlam: ({ playerId, reason }) => {
          lastJailEventSeqRef.current = latestGameRef.current.eventSeq ?? lastJailEventSeqRef.current;
          triggerJailOverlay(playerId, reason);
        },
        onDiceReveal: (info) => {
          onDiceSettledRef.current?.(info);
          burstSeqRef.current += 1;
          setDiceBurst({ ...info, key: burstSeqRef.current });
          if (burstTimerRef.current !== null) {
            window.clearTimeout(burstTimerRef.current);
          }
          burstTimerRef.current = window.setTimeout(() => {
            setDiceBurst(null);
            burstTimerRef.current = null;
          }, 1400);
        },
        onCameraModeChange: (mode) => {
          setCamAuto(mode === 'auto');
          onCameraModeChangeRef.current?.(mode);
        },
        onZoomChange: (zoomed) => {
          setIsZoomed(zoomed);
        },
        onSpotlightTileChange: (tileIndex) => {
          activeSpotlightRef.current = tileIndex;
          setActiveSpotlightTile(tileIndex);
        },
        onAnimatingChange: (animating) => {
          boardAnimatingRef.current = animating;
          setBoardAnimating(animating);
          onAnimatingChangeRef.current?.(animating);
        },
        onDisplayTileChange: (tileIndex) => {
          setDisplayTile(tileIndex);
        },
        onDraggingChange: (dragging) => {
          setIsDragging(dragging);
        },
        onContextLost: () => {
          setWebglError(true);
        },
        onFrameProject: (projectPlayer, helpers: FrameProjectionHelpers) => {
          const vw = helpers.viewportWidth;
          const vh = helpers.viewportHeight;
          const zr = helpers.zoomRatio;

          // 1. Update auto-zoom street detail flag ONLY when crossing hysteresis threshold (0 re-renders per frame)
          const nextDetail = zoomDetailRef.current ? zr > 1.24 : zr >= 1.32;
          if (nextDetail !== zoomDetailRef.current) {
            zoomDetailRef.current = nextDetail;
            setZoomDetail(nextDetail);
          }

          const allMode = showAllPricesRef.current;
          const isZoomDetail = zoomDetailRef.current;
          const spotIdx = activeSpotlightRef.current;
          const isLandscape = layoutModeRef.current === 'landscape' || vw > vh * 1.15;
          const leftSafe = isLandscape ? 156 : 5;
          const rightSafe = isLandscape ? 12 : 5;
          const topSafe = isLandscape ? 64 : vh < 700 ? 148 : 164;
          const botSafe = isLandscape ? vh - 24 : vh < 700 ? vh - 148 : vh - 196;

          // Right-side floating camera controls safe obstacle box (+ bottom-right ĐỔ orb in landscape)
          const camW = isLandscape ? 48 : vh < 700 ? 48 : 54;
          const camTop = isLandscape ? 46 : vh < 700 ? 142 : 160;
          const camBot = isLandscape ? 168 : vh < 700 ? 270 : 306;
          const obstacles: FixedRect[] = [
            {
              x: vw - camW * 0.5,
              y: (camTop + camBot) * 0.5,
              hw: camW * 0.5,
              hh: (camBot - camTop) * 0.5,
              pushLeft: true,
            },
          ];
          if (isLandscape) {
            // Keep Retina labels clear of bottom-right landscape ĐỔ orb / dock area
            obstacles.push({
              x: vw - 66,
              y: vh - 68,
              hw: 66,
              hh: 68,
              pushLeft: true,
            });
          }

          // 2. Project player mascot head anchors (floating texts & emotes)
          const map = anchorRefs.current;
          if (map.size > 0) {
            for (const [playerId, el] of map.entries()) {
              const pt = projectPlayer(playerId);
              if (!pt) {
                el.style.transform = 'translate3d(-9999px, -9999px, 0)';
              } else {
                el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0)`;
              }
            }
          }

          // 3. Project Festival 🏆 ×N Retina crown pill above the spinning 3D trophy
          const festEl = festPillRef.current;
          const festIdx = festivalTileRef.current;
          if (festEl) {
            const hideFest = festIdx === null || (!allMode && festIdx === spotIdx);
            if (hideFest) {
              festEl.style.transform = 'translate3d(-9999px, -9999px, 0)';
            } else {
              const pt = helpers.projectTileAnchor(festIdx, 'center');
              if (!pt || !pt.visible) {
                festEl.style.transform = 'translate3d(-9999px, -9999px, 0)';
              } else {
                const festBtn = festEl.firstElementChild as HTMLElement | null;
                const fhw = Math.max(24, (festBtn?.offsetWidth || 54) * 0.5);
                const fhh = Math.max(10, (festBtn?.offsetHeight || 22) * 0.5);
                const tx = Math.max(leftSafe + fhw + 4, Math.min(vw - rightSafe - fhw - 4, pt.x));
                const ty = Math.max(topSafe + fhh * 2 + 22, Math.min(botSafe, pt.y));
                festEl.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
                obstacles.push({
                  x: tx,
                  y: ty - 22 - fhh,
                  hw: fhw,
                  hh: fhh,
                });
              }
            }
          }

          // 4. Project Illuminated Glass-Gold Active Spotlight Card (hidden in $ All-Prices mode so all 30 labels breathe!)
          const spotEl = spotCardRef.current;
          if (spotEl) {
            if (allMode || spotIdx === null) {
              spotEl.style.transform = 'translate3d(-9999px, -9999px, 0)';
            } else {
              const pt = helpers.projectTileAnchor(spotIdx, 'beam');
              if (!pt) {
                spotEl.style.transform = 'translate3d(-9999px, -9999px, 0)';
              } else {
                const spotBtn = spotEl.firstElementChild as HTMLElement | null;
                const spotHalfW = Math.max(62, Math.min(108, (spotBtn?.offsetWidth || 164) * 0.5));
                const spotH = Math.max(44, Math.min(82, spotBtn?.offsetHeight || 62));
                const tx = Math.max(
                  leftSafe + spotHalfW + 8,
                  Math.min(vw - rightSafe - spotHalfW - 8, pt.x)
                );
                const minSpotY = (isLandscape ? 54 : vh < 700 ? 156 : 172) + spotH;
                const maxSpotY = vh - (isLandscape ? 26 : vh < 700 ? 116 : 128);
                const ty = Math.max(minSpotY, Math.min(maxSpotY, pt.y));
                spotEl.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
                obstacles.push({
                  x: tx,
                  y: ty - spotH * 0.5,
                  hw: spotHalfW,
                  hh: spotH * 0.5,
                });
              }
            }
          }

          // 5. Collect visible Retina tile labels, apply per-tile mode classes & 2-lane staggered ideal positions
          const tileMap = tileLabelRefs.current;
          const leaderMap = tileLeaderRefs.current;
          const sizeCache = tileSizeCacheRef.current;
          const localSet = tileLocalFlagRef.current;
          const boxes: LabelBox[] = [];
          const zoomPushScale = allMode
            ? Math.max(0.76, Math.min(1.0, 1.0 - Math.max(0, zr - 1.1) * 0.32))
            : 1.0;

          if (tileMap.size > 0) {
            for (const [tileIdx, el] of tileMap.entries()) {
              const isOwned = el.dataset.owned === '1';
              const leader = leaderMap.get(tileIdx);

              let shouldShow = false;
              let mode: PillMode = 'compact';

              if (allMode) {
                shouldShow = true;
                mode = 'all';
                localSet.delete(tileIdx);
              } else if (isZoomDetail) {
                if (tileIdx === spotIdx) {
                  shouldShow = false;
                  localSet.delete(tileIdx);
                } else {
                  const layout = getTileLayout(tileIdx);
                  const wDist = Math.hypot(
                    layout.x - helpers.focusX,
                    layout.z - helpers.focusZ
                  );
                  const threshold = localSet.has(tileIdx) ? 6.0 : 5.6;
                  const isNear = wDist <= threshold;
                  if (isNear) {
                    shouldShow = true;
                    mode = 'local';
                    localSet.add(tileIdx);
                  } else {
                    localSet.delete(tileIdx);
                    if (isOwned) {
                      shouldShow = true;
                      mode = 'compact';
                    }
                  }
                }
              } else {
                localSet.delete(tileIdx);
                if (isOwned && tileIdx !== spotIdx) {
                  shouldShow = true;
                  mode = 'compact';
                }
              }

              if (!shouldShow) {
                el.style.transform = 'translate3d(-9999px, -9999px, 0)';
                if (leader) leader.group.style.display = 'none';
                continue;
              }

              const pt = helpers.projectTileAnchor(tileIdx, 'outer');
              if (
                !pt ||
                !pt.visible ||
                pt.x < -36 ||
                pt.x > vw + 36 ||
                pt.y < topSafe - 26 ||
                pt.y > botSafe + 26
              ) {
                el.style.transform = 'translate3d(-9999px, -9999px, 0)';
                if (leader) leader.group.style.display = 'none';
                continue;
              }

              // Toggle per-tile CSS classes directly on wrapper (zero React re-renders per frame!)
              const isSpot = allMode && tileIdx === spotIdx;
              const needAll = mode === 'all';
              const needLocal = mode === 'local';
              if (el.classList.contains('is-all') !== needAll) {
                el.classList.toggle('is-all', needAll);
              }
              if (el.classList.contains('is-zoom-local') !== needLocal) {
                el.classList.toggle('is-zoom-local', needLocal);
              }
              if (el.classList.contains('is-spotlight') !== isSpot) {
                el.classList.toggle('is-spotlight', isSpot);
              }

              const cacheKey = tileIdx * 4 + (needAll ? 2 : needLocal ? 1 : 0);
              let dims = sizeCache.get(cacheKey);
              if (!dims) {
                const btn = el.firstElementChild as HTMLElement | null;
                if (btn && btn.offsetWidth > 0 && btn.offsetHeight > 0) {
                  dims = { hw: btn.offsetWidth * 0.5, hh: btn.offsetHeight * 0.5 };
                  sizeCache.set(cacheKey, dims);
                } else {
                  dims = getFallbackPillSize(mode);
                }
              }

              const lane = EDGE_LANE_MAP.get(tileIdx) ?? 0;
              const [ox, oy] = getEdgeOutwardScreen(tileIdx);
              const pushDist =
                mode === 'all'
                  ? (lane === 1 ? 45 : 13) * zoomPushScale
                  : mode === 'local'
                    ? lane === 1
                      ? 41
                      : 15
                    : 1;
              const ix = pt.x + ox * pushDist;
              const iy = pt.y + oy * pushDist;

              const box: LabelBox = {
                tileIdx,
                el,
                mode,
                ax: pt.x,
                ay: pt.y,
                ix,
                iy,
                x: ix,
                y: iy,
                hw: dims.hw,
                hh: dims.hh,
              };
              clampBoxToViewport(box, vw, topSafe, botSafe, leftSafe, rightSafe);
              boxes.push(box);
            }
          }

          // 6. Run deterministic 2D AABB repulsion so ZERO pills overlap or clip off-screen
          if (boxes.length > 0) {
            resolveLabelOverlaps(boxes, obstacles, vw, topSafe, botSafe, leftSafe, rightSafe);
            for (let i = 0; i < boxes.length; i++) {
              const b = boxes[i];
              b.el.style.transform = `translate3d(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px, 0)`;

              const leader = leaderMap.get(b.tileIdx);
              if (leader) {
                const dist = Math.hypot(b.x - b.ax, b.y - b.ay);
                if (dist >= 9) {
                  leader.group.style.display = '';
                  leader.line.setAttribute('x1', b.ax.toFixed(1));
                  leader.line.setAttribute('y1', b.ay.toFixed(1));
                  leader.line.setAttribute('x2', b.x.toFixed(1));
                  leader.line.setAttribute('y2', b.y.toFixed(1));
                  leader.dot.setAttribute('cx', b.ax.toFixed(1));
                  leader.dot.setAttribute('cy', b.ay.toFixed(1));
                } else {
                  leader.group.style.display = 'none';
                }
              }
            }
          }
        },
      });
      sceneRef.current = controller;
      controller.setSelectedTile(latestSelectedRef.current);
      controller.setInteractionContext(effectiveIsMyTurn, myPlayerId);
      controller.syncGame(latestGameRef.current, {
        isMyTurn: effectiveIsMyTurn,
        myPlayerId,
      });
      setActiveSpotlightTile(controller.getActiveSpotlightTile());
      setWebglError(false);
    } catch {
      setWebglError(true);
    }

    return () => {
      if (burstTimerRef.current !== null) {
        window.clearTimeout(burstTimerRef.current);
        burstTimerRef.current = null;
      }
      if (whisperTimerRef.current !== null) {
        window.clearTimeout(whisperTimerRef.current);
        whisperTimerRef.current = null;
      }
      if (jailTimerRef.current !== null) {
        window.clearTimeout(jailTimerRef.current);
        jailTimerRef.current = null;
      }
      controller?.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerJailOverlay, mapId]);

  useEffect(() => {
    sceneRef.current?.setRotated90(rotated90);
  }, [rotated90]);

  // Push GameState & turn context synchronously before paint so animating gates fire without a 1-frame popup flash
  useLayoutEffect(() => {
    sceneRef.current?.syncGame(game, {
      isMyTurn: effectiveIsMyTurn,
      myPlayerId,
    });
  }, [game, effectiveIsMyTurn, myPlayerId]);

  // Fallback Jail Slam alert watcher when WebGL is unavailable or a jail event arrives without a 3D jail hop
  useEffect(() => {
    const seq = game.eventSeq ?? 0;
    if (seq < lastJailEventSeqRef.current) {
      lastJailEventSeqRef.current = seq;
      return;
    }
    if (!webglError && game.lastMove?.reason === 'jail') {
      // BoardScene's onJailSlam callback fires in exact sync with the 3D iron bars slam
      return;
    }
    if (seq <= lastJailEventSeqRef.current) return;
    const jailEv = (game.recentEvents ?? []).find(
      (ev) => ev.seq > lastJailEventSeqRef.current && ev.kind === 'jail'
    );
    lastJailEventSeqRef.current = seq;
    if (jailEv && jailEv.playerId) {
      const lower = (jailEv.text ?? '').toLowerCase();
      const reason =
        lower.includes('đôi') || lower.includes('3 lần')
          ? 'Tung xúc xắc đôi 3 lần liên tiếp!'
          : lower.includes('thẻ')
            ? 'Rút phải thẻ Đi Vào Tù!'
            : jailEv.text || 'Bị đưa thẳng vào Trại Giam!';
      onSpecialSfxRef.current?.('jailSlam');
      triggerJailOverlay(jailEv.playerId, reason);
    }
  }, [game.eventSeq, game.recentEvents, game.lastMove?.reason, webglError, triggerJailOverlay]);

  // Sync selected tile highlight
  useEffect(() => {
    sceneRef.current?.setSelectedTile(selectedTile);
  }, [selectedTile]);

  // Hold short 1-line event whisper while dice roll / hop animations are active to avoid spoilers
  const latestWhisper = useMemo(() => getLatestWhisper(game), [game.recentEvents, game.logs]);
  useLayoutEffect(() => {
    if (!latestWhisper) return;
    if (boardAnimatingRef.current || boardAnimating || diceRolling) {
      if (latestWhisper.key !== lastWhisperKeyRef.current) {
        if (whisperTimerRef.current !== null) {
          window.clearTimeout(whisperTimerRef.current);
          whisperTimerRef.current = null;
        }
        setVisibleWhisper(null);
      }
      return;
    }
    if (latestWhisper.key === lastWhisperKeyRef.current) return;
    lastWhisperKeyRef.current = latestWhisper.key;
    setVisibleWhisper(latestWhisper);
    if (whisperTimerRef.current !== null) {
      window.clearTimeout(whisperTimerRef.current);
    }
    whisperTimerRef.current = window.setTimeout(() => {
      setVisibleWhisper(null);
      whisperTimerRef.current = null;
    }, 4200);
  }, [latestWhisper, boardAnimating, diceRolling]);

  // Group active emotes & floating texts by playerId for zero-re-render projected DOM anchors
  const projectedPlayers = useMemo(() => {
    const ids = new Set<string>();
    for (const e of activeEmotes) ids.add(e.playerId);
    for (const f of floatingTexts) ids.add(f.playerId);
    return Array.from(ids);
  }, [activeEmotes, floatingTexts]);

  // Precompute crisp Retina tile label data (only re-runs when properties/players/festival change)
  const tileLabels = useMemo<TileLabelDatum[]>(() => {
    const colorByPlayer = new Map<string, string>();
    for (const p of game.players) {
      colorByPlayer.set(p.id, getRingColor(p.avatar.ringColor).hex);
    }
    const festIdx = game.festival?.tileIndex ?? null;
    const festMult = game.festival?.multiplier ?? 1;

    return LABELABLE_TILES.map((tile) => {
      const idx = tile.index;
      const isTax = tile.type === 'tax';
      const prop = game.properties[idx];
      const ownerId = !isTax ? (prop?.ownerId ?? null) : null;
      const ownerHex = ownerId ? (colorByPlayer.get(ownerId) ?? null) : null;
      const isOwned = Boolean(ownerId && ownerHex);
      const mult = festIdx === idx ? festMult : 1;

      let valueText = '';
      if (isOwned && ownerId) {
        if (tile.type === 'utility') {
          valueText = `${getUtilityFactor(game, ownerId) * mult}×🎲`;
        } else {
          valueText = `$${getEffectiveRent(game, idx).toLocaleString('en-US')}`;
        }
      } else if (isTax) {
        valueText = `-$${(tile.taxAmount ?? 0).toLocaleString('en-US')}`;
      } else {
        valueText = `$${(tile.price ?? 0).toLocaleString('en-US')}`;
      }

      return {
        tileIndex: idx,
        compactName: RETINA_SHORT_NAMES[idx] ?? tile.shortName,
        zoomName: tile.shortName,
        groupColor: getTileDotColor(idx),
        isTax,
        isOwned,
        ownerHex,
        ownerDarkText: isBrightHex(ownerHex),
        valueText,
      };
    });
  }, [game]);

  const spotlightCard = useMemo<SpotlightCardDatum | null>(() => {
    if (webglError || activeSpotlightTile === null) return null;
    return buildSpotlightCardDatum(game, activeSpotlightTile);
  }, [game, activeSpotlightTile, webglError]);

  // Invalidate cached pill pixel dimensions whenever tile text or mode flips (zero layout thrash in rAF)
  useLayoutEffect(() => {
    tileSizeCacheRef.current.clear();
  }, [tileLabels, showAllPrices, zoomDetail]);

  const setAnchorRef = useCallback((playerId: string, el: HTMLDivElement | null) => {
    if (el) {
      anchorRefs.current.set(playerId, el);
    } else {
      anchorRefs.current.delete(playerId);
    }
  }, []);

  const setTileLabelRef = useCallback((tileIndex: number, el: HTMLDivElement | null) => {
    if (el) {
      tileLabelRefs.current.set(tileIndex, el);
    } else {
      tileLabelRefs.current.delete(tileIndex);
    }
  }, []);

  const setTileLeaderRef = useCallback((tileIndex: number, el: SVGGElement | null) => {
    if (el) {
      const line = el.querySelector('line');
      const dot = el.querySelector('circle');
      if (line && dot) {
        tileLeaderRefs.current.set(tileIndex, { group: el, line, dot });
      }
    } else {
      tileLeaderRefs.current.delete(tileIndex);
    }
  }, []);

  const handleToggleQuickZoom = useCallback(() => {
    const zoomed = sceneRef.current?.toggleQuickZoom();
    if (typeof zoomed === 'boolean') {
      setIsZoomed(zoomed);
      if (!zoomed) {
        setCamAuto(true);
      }
    }
  }, []);

  const handleToggleAutoFollow = useCallback(() => {
    const next = sceneRef.current?.toggleAutoFollow();
    if (typeof next === 'boolean') {
      setCamAuto(next);
    }
  }, []);

  const handleTogglePriceLabels = useCallback(() => {
    const next = sceneRef.current?.togglePriceLabels();
    if (next) {
      const isAll = next === 'all';
      showAllPricesRef.current = isAll;
      setShowAllPrices(isAll);
    }
  }, []);

  const spotlightTile = TILES[displayTile] ?? TILES[0];
  const spotlightProp = game.properties[spotlightTile.index];
  const spotlightOwner = spotlightProp?.ownerId
    ? game.players.find((p) => p.id === spotlightProp.ownerId) ?? null
    : null;
  const spotlightOwnerColor = spotlightOwner
    ? getRingColor(spotlightOwner.avatar.ringColor).hex
    : null;
  const spotlightIsFestival = Boolean(
    game.festival && game.festival.tileIndex === spotlightTile.index
  );
  const spotlightFestMult =
    spotlightIsFestival && game.festival ? game.festival.multiplier : 1;

  const spotlightRentLabel = useMemo(() => {
    if (!spotlightOwner || !isOwnable(spotlightTile)) return null;
    if (spotlightTile.type === 'utility') {
      const mult = getUtilityFactor(game, spotlightOwner.id) * spotlightFestMult;
      return `Thuê ${mult}×🎲`;
    }
    const rent = getEffectiveRent(game, spotlightTile.index);
    return `Thuê $${rent.toLocaleString('en-US')}`;
  }, [game, spotlightOwner, spotlightTile, spotlightFestMult]);

  const jailedPlayer = jailAlert
    ? game.players.find((p) => p.id === jailAlert.playerId) ?? null
    : null;

  return (
    <div className="mpb-viewport">
      <div
        ref={hostRef}
        className={`mpb-canvas-host ${isDragging ? 'is-dragging' : ''}`}
        aria-label="Bàn cờ 3D MochiPoly"
      />

      {webglError && (
        <div className="mpb-webgl-fallback" role="status">
          <div className="mpb-webgl-fallback-card">
            <div className="mpb-webgl-fallback-title">Bàn cờ 3D tạm không khả dụng</div>
            <div className="mpb-webgl-fallback-msg">
              Trình duyệt của bạn chưa bật WebGL hoặc ngữ cảnh đồ họa vừa bị reset. Bạn vẫn
              có thể tiếp tục chơi bằng bảng điều khiển bên dưới!
            </div>
            <div className="mpb-webgl-fallback-tiles">
              {game.players
                .filter((p) => !p.bankrupt)
                .map((p) => {
                  const t = TILES[p.position];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="mpb-webgl-fallback-chip"
                      onClick={() => onSelectTile(p.position)}
                    >
                      {p.name}: {t?.shortName ?? `#${p.position}`}
                    </button>
                  );
                })}
            </div>
            {currentPlayer && (
              <div className="mpb-webgl-fallback-msg" style={{ marginTop: 4 }}>
                Lượt {game.turnNumber} • {currentPlayer.name}
              </div>
            )}
          </div>
        </div>
      )}

      {/* DOM VFX & Razor-Sharp Retina Projected Labels Overlay */}
      <div className="mpb-overlay">
        {/* A. Crisp 60fps Retina Outer-Rim Owned Rent Chips + $ All-Prices / Auto-Zoom Micro-Tags */}
        {!webglError && (
          <div className="mpb-retina-layer" aria-label="Nhãn giá và tiền thuê trên bàn cờ">
            {/* Subtle hairline SVG leader connectors from tile outer rim to staggered pills */}
            <svg className="mpb-leader-svg" aria-hidden="true">
              {tileLabels.map((item) => {
                const strokeColor = item.isOwned && item.ownerHex
                  ? item.ownerHex
                  : item.isTax
                    ? '#ff8fa3'
                    : '#ffe066';
                return (
                  <g
                    key={item.tileIndex}
                    ref={(el) => setTileLeaderRef(item.tileIndex, el)}
                    style={{ display: 'none' }}
                  >
                    <line
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="0"
                      stroke={strokeColor}
                      strokeWidth="1.2"
                      strokeOpacity="0.82"
                      strokeLinecap="round"
                    />
                    <circle
                      cx="0"
                      cy="0"
                      r="2.1"
                      fill={strokeColor}
                      stroke="#0e1324"
                      strokeWidth="0.7"
                    />
                  </g>
                );
              })}
            </svg>

            {tileLabels.map((item) => {
              const pillStyle: CSSProperties | undefined = item.isOwned && item.ownerHex
                ? ({
                    '--mpb-owner': item.ownerHex,
                  } as CSSProperties)
                : undefined;

              return (
                <div
                  key={item.tileIndex}
                  ref={(el) => setTileLabelRef(item.tileIndex, el)}
                  data-owned={item.isOwned ? '1' : '0'}
                  className="mpb-tile-anchor"
                >
                  <button
                    type="button"
                    onClick={() => onSelectTile(item.tileIndex)}
                    style={pillStyle}
                    className={[
                      'mpb-tile-pill',
                      item.isOwned
                        ? 'mpb-tile-pill--owned'
                        : item.isTax
                          ? 'mpb-tile-pill--tax'
                          : 'mpb-tile-pill--price',
                      item.ownerDarkText ? 'is-dark-ink' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    aria-label={`${TILES[item.tileIndex]?.name ?? ''} ${item.valueText}`}
                  >
                    <span className="mpb-tile-pill-top">
                      {!item.isOwned && (
                        <span
                          className="mpb-tile-pill-dot"
                          style={{ background: item.groupColor }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="mpb-tile-pill-name">
                        {showAllPrices ? item.compactName : item.zoomName}
                      </span>
                    </span>
                    <span className="mpb-tile-pill-val mp-num">{item.valueText}</span>
                  </button>
                </div>
              );
            })}

            {/* Festival 🏆 ×N Retina Crown Pill above spinning 3D golden trophy */}
            {game.festival && (
              <div ref={festPillRef} className="mpb-fest-anchor">
                <button
                  type="button"
                  className="mpb-fest-pill-badge mp-num"
                  onClick={() => onSelectTile(game.festival!.tileIndex)}
                  aria-label={`Lễ hội nhân ${game.festival.multiplier} tiền thuê`}
                >
                  🏆 ×{game.festival.multiplier}
                </button>
              </div>
            )}

            {/* B. Crisp Retina Illuminated Glass-Gold Active Spotlight Card */}
            {spotlightCard && (
              <div ref={spotCardRef} className="mpb-spot-anchor">
                <button
                  type="button"
                  className={`mpb-spot-card ${spotlightCard.isFestival ? 'is-festival' : ''}`}
                  style={
                    {
                      '--mpb-spot-accent': spotlightCard.accentHex,
                    } as CSSProperties
                  }
                  onClick={() => onSelectTile(spotlightCard.tileIndex)}
                  aria-label={`Chi tiết ô ${spotlightCard.title}`}
                >
                  <span className="mpb-spot-bar" aria-hidden="true" />
                  <span className="mpb-spot-head">
                    <span
                      className="mpb-spot-dot"
                      style={{ background: spotlightCard.dotColor }}
                      aria-hidden="true"
                    />
                    <span className="mpb-spot-name">{spotlightCard.title}</span>
                  </span>
                  <span className="mpb-spot-val mp-num">{spotlightCard.mainText}</span>
                  {(spotlightCard.ownerName || spotlightCard.tierText || spotlightCard.subText) && (
                    <span className="mpb-spot-meta">
                      {spotlightCard.ownerHex && (
                        <span
                          className="mpb-spot-owner-dot"
                          style={{ background: spotlightCard.ownerHex }}
                          aria-hidden="true"
                        />
                      )}
                      {spotlightCard.tierText && (
                        <span className="mpb-spot-tier">{spotlightCard.tierText}</span>
                      )}
                      {spotlightCard.ownerName ? (
                        <span className="mpb-spot-owner-name">{spotlightCard.ownerName}</span>
                      ) : spotlightCard.subText ? (
                        <span className="mpb-spot-sub">{spotlightCard.subText}</span>
                      ) : null}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Top-center compact glossy info plaque */}
        <div className="mpb-info-plaque">
          <button
            type="button"
            className="mpb-plaque-pill"
            onClick={() => onSelectTile(spotlightTile.index)}
            aria-label={`Xem thông tin ô ${spotlightTile.name}`}
          >
            <span
              className="mpb-plaque-dot"
              style={{ background: getTileDotColor(spotlightTile.index) }}
              aria-hidden="true"
            />
            <span className="mpb-plaque-tile">{spotlightTile.name}</span>
            {spotlightOwnerColor ? (
              <>
                <span
                  className="mpb-plaque-owner"
                  style={{ background: spotlightOwnerColor }}
                  title={`Chủ sở hữu: ${spotlightOwner?.name ?? ''}`}
                />
                {spotlightRentLabel && (
                  <span className="mpb-plaque-price mp-num">{spotlightRentLabel}</span>
                )}
              </>
            ) : isOwnable(spotlightTile) && typeof spotlightTile.price === 'number' ? (
              <span className="mpb-plaque-price mp-num">
                • ${spotlightTile.price.toLocaleString('en-US')}
              </span>
            ) : spotlightTile.type === 'airport' ? (
              <span className="mpb-plaque-price">✈️ Bay tự do</span>
            ) : spotlightTile.type === 'festival' ? (
              <span className="mpb-plaque-price">🏆 ×2→×5</span>
            ) : spotlightTile.type === 'tax' && spotlightTile.taxAmount ? (
              <span className="mpb-plaque-price mp-num">
                -${spotlightTile.taxAmount.toLocaleString('en-US')}
              </span>
            ) : null}
            {spotlightIsFestival && (
              <span className="mpb-plaque-fest mp-num">
                🏆 ×{spotlightFestMult}
              </span>
            )}
          </button>

          {visibleWhisper && (
            <div key={visibleWhisper.key} className="mpb-whisper">
              {visibleWhisper.text}
            </div>
          )}
        </div>

        {/* Subtle upper-right floating camera & Retina name/price gem controls */}
        {!webglError && (
          <div className="mpb-cam-controls">
            <button
              type="button"
              className={`mpb-cam-btn ${isZoomed ? 'is-active' : ''}`}
              onClick={handleToggleQuickZoom}
              title={
                isZoomed
                  ? 'Thu về góc nhìn toàn cảnh 1×'
                  : 'Phóng to xem rõ tên & giá ô đất'
              }
              aria-label={isZoomed ? 'Reset góc nhìn toàn cảnh' : 'Phóng to xem tên và giá'}
              aria-pressed={isZoomed}
            >
              {isZoomed ? (
                <Maximize2 size={15} strokeWidth={2.5} />
              ) : (
                <ZoomIn size={16} strokeWidth={2.5} />
              )}
            </button>
            <button
              type="button"
              className={`mpb-cam-btn ${camAuto ? 'is-active' : ''}`}
              onClick={handleToggleAutoFollow}
              title={camAuto ? 'Đang tự động theo dõi' : 'Bật tự động theo dõi'}
              aria-label={camAuto ? 'Tắt tự động theo dõi' : 'Bật tự động theo dõi'}
              aria-pressed={camAuto}
            >
              <Focus size={16} strokeWidth={2.5} />
            </button>
            <button
              type="button"
              className={`mpb-cam-btn mpb-cam-btn--price ${showAllPrices ? 'is-active' : ''}`}
              onClick={handleTogglePriceLabels}
              title={
                showAllPrices
                  ? 'Đang hiện tên & giá tất cả ô (Chạm để thu gọn)'
                  : 'Hiện tên & giá tất cả ô'
              }
              aria-label="Hiện tên & giá tất cả ô"
              aria-pressed={showAllPrices}
            >
              <span className="mpb-cam-dollar">$</span>
            </button>
          </div>
        )}

        {/* Projected 3D-to-2D floating texts & speech-bubble emotes */}
        {projectedPlayers.map((playerId) => {
          const emotes = activeEmotes.filter((e) => e.playerId === playerId).slice(-2);
          const texts = floatingTexts.filter((f) => f.playerId === playerId).slice(-3);
          return (
            <div
              key={playerId}
              ref={(el) => setAnchorRef(playerId, el)}
              className="mpb-proj-anchor"
            >
              <div className="mpb-proj-stack">
                {emotes.map((em) => (
                  <div key={em.id} className="mpb-emote-bubble">
                    {em.emote}
                  </div>
                ))}
                {texts.map((ft) => (
                  <div key={ft.id} className={`mpb-float-pop mpb-float-pop--${ft.tone}`}>
                    {ft.text}
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {/* Giant radiant dice total burst */}
        {diceBurst && (
          <div className="mpb-dice-burst-anchor" aria-live="polite">
            <div
              key={diceBurst.key}
              className={`mpb-dice-burst ${diceBurst.isDouble ? 'is-double' : ''}`}
            >
              <div className="mpb-dice-sunburst" aria-hidden="true" />
              <div className="mpb-dice-ring" aria-hidden="true" />
              <div className="mpb-dice-total mp-num">{diceBurst.total}</div>
              <div
                className={`mpb-dice-ribbon ${diceBurst.isDouble ? 'is-double' : ''}`}
              >
                {diceBurst.isDouble
                  ? '✨ ĐÔI! THÊM LƯỢT! ✨'
                  : `${diceBurst.dice[0]} + ${diceBurst.dice[1]} • ĐỔ XÚC XẮC`}
              </div>
            </div>
          </div>
        )}

        {/* Realistic 1.8s Jail Slam Alert Overlay */}
        {jailAlert && (
          <div
            key={jailAlert.key}
            className="mpb-jail-slam-overlay"
            role="alert"
            onClick={dismissJailOverlay}
          >
            <div className="mpb-jail-siren-glow" aria-hidden="true" />
            <div className="mpb-jail-bars-curtain" aria-hidden="true">
              <div className="mpb-jail-crossbar mpb-jail-crossbar--top" />
              <div className="mpb-jail-bars-grid">
                <span className="mpb-iron-bar" />
                <span className="mpb-iron-bar" />
                <span className="mpb-iron-bar" />
                <span className="mpb-iron-bar" />
                <span className="mpb-iron-bar" />
                <span className="mpb-iron-bar" />
              </div>
              <div className="mpb-jail-crossbar mpb-jail-crossbar--bot" />
            </div>

            <div className="mpb-jail-slam-card">
              <div className="mpb-jail-tape-banner">
                <span>🚔 VÀO TÙ RỒI!</span>
              </div>
              <div className="mpb-jail-slam-mugshot">
                {jailedPlayer && (
                  <MascotAvatar
                    avatar={jailedPlayer.avatar}
                    size={68}
                    showRing
                    mood="jail"
                  />
                )}
                <div className="mpb-mugshot-bars mpb-mugshot-bars--lg" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
              </div>
              {jailedPlayer && (
                <div className="mpb-jail-slam-name">{jailedPlayer.name}</div>
              )}
              <div className="mpb-jail-slam-reason">{jailAlert.reason}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default GameBoard;
