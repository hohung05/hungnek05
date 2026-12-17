import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent } from 'react';
import { Crosshair, ZoomIn, ZoomOut } from 'lucide-react';
import { GO_SALARY, GROUP_COLORS, JAIL_INDEX, TILES } from '@shared/boardData.js';
import { getRingColor } from '@shared/cosmetics.js';
import type { GameState, PlayerState, TileDef } from '@shared/types';
import Dice3D from './Dice3D';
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
  activeEmotes: ActiveEmote[];
  floatingTexts: FloatingText[];
  onHopStep?: (step: number) => void;
}

type TileSide = 'corner' | 'bottom' | 'left' | 'top' | 'right';

const CORNER_RATIO = 1.52;
const TOTAL_UNITS = CORNER_RATIO * 2 + 9; // 12.04
const ZOOM_SCALE = 2.0;
const MAX_PAN_PCT = ((ZOOM_SCALE - 1) * 100) / 2; // 50%
const HOP_INTERVAL_MS = 135;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getTilePlacement(index: number): { col: number; row: number; side: TileSide } {
  if (index === 0) return { col: 11, row: 11, side: 'corner' };
  if (index >= 1 && index <= 9) return { col: 11 - index, row: 11, side: 'bottom' };
  if (index === 10) return { col: 1, row: 11, side: 'corner' };
  if (index >= 11 && index <= 19) {
    return { col: 1, row: 11 - (index - 10), side: 'left' };
  }
  if (index === 20) return { col: 1, row: 1, side: 'corner' };
  if (index >= 21 && index <= 29) {
    return { col: 1 + (index - 20), row: 1, side: 'top' };
  }
  if (index === 30) return { col: 11, row: 1, side: 'corner' };
  return { col: 11, row: 1 + (index - 30), side: 'right' };
}

function trackCenterPct(gridIndex: number): number {
  if (gridIndex === 1) return (CORNER_RATIO * 0.5 * 100) / TOTAL_UNITS;
  if (gridIndex === 11) return ((CORNER_RATIO + 9 + CORNER_RATIO * 0.5) * 100) / TOTAL_UNITS;
  return ((CORNER_RATIO + (gridIndex - 2) + 0.5) * 100) / TOTAL_UNITS;
}

function getTileCenterPct(index: number): { x: number; y: number } {
  const { col, row } = getTilePlacement(index);
  return { x: trackCenterPct(col), y: trackCenterPct(row) };
}

const SHARED_OFFSETS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-1.45, -1.15],
    [1.45, 1.15],
  ],
  3: [
    [0, -1.55],
    [-1.6, 1.25],
    [1.6, 1.25],
  ],
  4: [
    [-1.55, -1.35],
    [1.55, -1.35],
    [-1.55, 1.35],
    [1.55, 1.35],
  ],
  5: [
    [-1.8, -1.45],
    [1.8, -1.45],
    [0, 0],
    [-1.8, 1.45],
    [1.8, 1.45],
  ],
  6: [
    [-1.95, -1.4],
    [0, -1.6],
    [1.95, -1.4],
    [-1.95, 1.4],
    [0, 1.6],
    [1.95, 1.4],
  ],
};

// Tile 10 (Jail) spans x: [0%, 12.62%], y: [87.38%, 100%].
// Orange top-right inner cell spans roughly x: [4.4%, 12.6%], y: [87.4%, 95.6%].
const JAIL_CELL_SLOTS: Array<[number, number]> = [
  [8.6, 91.4],
  [6.6, 90.0],
  [10.4, 92.8],
  [10.4, 89.8],
  [6.6, 93.0],
  [8.6, 93.6],
];

// Bottom-left "Just Visiting" L-lane outside the orange box.
const JAIL_VISIT_SLOTS: Array<[number, number]> = [
  [2.5, 97.1],
  [6.8, 97.3],
  [2.4, 92.2],
  [10.5, 97.3],
  [2.4, 89.1],
  [4.8, 96.2],
];

function computePanForPoint(x: number, y: number): { x: number; y: number } {
  return {
    x: clamp((50 - x) * ZOOM_SCALE, -MAX_PAN_PCT, MAX_PAN_PCT),
    y: clamp((50 - y) * ZOOM_SCALE, -MAX_PAN_PCT, MAX_PAN_PCT),
  };
}

function getLatestWhisper(game: GameState): string | null {
  if (game.recentEvents && game.recentEvents.length > 0) {
    for (let i = game.recentEvents.length - 1; i >= 0; i -= 1) {
      const ev = game.recentEvents[i];
      if (ev?.text) return ev.text;
    }
  }
  if (game.logs && game.logs.length > 0) {
    return game.logs[game.logs.length - 1]?.text ?? null;
  }
  return null;
}

/* ---- Crisp miniature cute SVG icons for special tiles ---- */

function MiniChestIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="9" width="18" height="11" rx="2.5" fill="#FFD166" stroke="#3A261D" strokeWidth="2" />
      <path d="M3 11 C3 6.5 6.8 4.5 12 4.5 C17.2 4.5 21 6.5 21 11 Z" fill="#4DA8FF" stroke="#3A261D" strokeWidth="2" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1.2" fill="#FFFDF7" stroke="#3A261D" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="1" fill="#3A261D" />
    </svg>
  );
}

function MiniTrainIcon() {
  return (
    <svg width="100%" height="100%" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="5" y="5" width="14" height="12" rx="3" fill="#4A4E69" stroke="#3A261D" strokeWidth="1.9" />
      <rect x="7.5" y="7.8" width="9" height="4.4" rx="1.2" fill="#DDF3FF" stroke="#3A261D" strokeWidth="1.3" />
      <circle cx="8.8" cy="14.5" r="1.2" fill="#FFD166" />
      <circle cx="15.2" cy="14.5" r="1.2" fill="#FFD166" />
      <line x1="7" y1="20" x2="10" y2="17" stroke="#3A261D" strokeWidth="2" strokeLinecap="round" />
      <line x1="17" y1="20" x2="14" y2="17" stroke="#3A261D" strokeWidth="2" strokeLinecap="round" />
      <line x1="12" y1="2.5" x2="12" y2="5" stroke="#3A261D" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function MiniBulbIcon() {
  return (
    <svg width="100%" height="100%" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 3.5 A6 6 0 0 0 8.5 14.3 C9 14.8 9.4 15.6 9.5 16.5 H14.5 C14.6 15.6 15 14.8 15.5 14.3 A6 6 0 0 0 12 3.5 Z"
        fill="#FFD94A"
        stroke="#3A261D"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <rect x="9.5" y="16.5" width="5" height="3.2" rx="1" fill="#CFD8DC" stroke="#3A261D" strokeWidth="1.7" />
      <path d="M10.8 10.5 L12 8.2 L13.2 10.5" fill="none" stroke="#B45309" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MiniDropletIcon() {
  return (
    <svg width="100%" height="100%" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 3 C12 3 5.5 10.4 5.5 14.8 A6.5 6.5 0 0 0 18.5 14.8 C18.5 10.4 12 3 12 3 Z"
        fill="#56CCF2"
        stroke="#3A261D"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path d="M9.4 14.6 A2.8 2.8 0 0 0 11.4 17.3" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function MiniTaxDiamondIcon() {
  return (
    <svg width="100%" height="100%" viewBox="0 0 24 24" aria-hidden="true">
      <polygon
        points="12,3 20,10 12,21 4,10"
        fill="#FF8FA3"
        stroke="#3A261D"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <line x1="4" y1="10" x2="20" y2="10" stroke="#3A261D" strokeWidth="1.5" />
    </svg>
  );
}

function MiniRingIcon() {
  return (
    <svg width="100%" height="100%" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="14.5" r="5.5" fill="none" stroke="#F4B400" strokeWidth="3.2" />
      <circle cx="12" cy="14.5" r="5.5" fill="none" stroke="#3A261D" strokeWidth="1.1" />
      <polygon points="12,3.5 16,7.8 12,10.5 8,7.8" fill="#7AD7F0" stroke="#3A261D" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

function MiniCarIcon() {
  return (
    <svg width="56%" height="44%" viewBox="0 0 36 26" aria-hidden="true">
      <path
        d="M6 15 L10 7.5 H26 L30 15 H32.5 A1.5 1.5 0 0 1 34 16.5 V20 H2 V16.5 A1.5 1.5 0 0 1 3.5 15 Z"
        fill="#FF5E5B"
        stroke="#3A261D"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M11.8 10 H24.2 L26.5 14 H9.5 Z" fill="#E0F4FF" stroke="#3A261D" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="10" cy="20.5" r="3.4" fill="#3A261D" />
      <circle cx="10" cy="20.5" r="1.3" fill="#FFFDF7" />
      <circle cx="26" cy="20.5" r="3.4" fill="#3A261D" />
      <circle cx="26" cy="20.5" r="1.3" fill="#FFFDF7" />
      <circle cx="5" cy="5.5" r="1.5" fill="#FFC947" />
      <circle cx="31" cy="5" r="1.2" fill="#FFC947" />
    </svg>
  );
}

function MiniBadgeIcon() {
  return (
    <svg width="48%" height="46%" viewBox="0 0 28 28" aria-hidden="true">
      <path
        d="M14 3 L23 6.5 V13.5 C23 19.2 19 23.2 14 25 C9 23.2 5 19.2 5 13.5 V6.5 Z"
        fill="#4DA8FF"
        stroke="#3A261D"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <polygon
        points="14,7.8 15.7,11.3 19.6,11.8 16.8,14.5 17.5,18.4 14,16.5 10.5,18.4 11.2,14.5 8.4,11.8 12.3,11.3"
        fill="#FFD166"
        stroke="#3A261D"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GoArrowIcon() {
  return (
    <svg width="68%" height="20%" viewBox="0 0 42 12" aria-hidden="true">
      <line x1="38" y1="6" x2="7" y2="6" stroke="#E62E3D" strokeWidth="3.2" strokeLinecap="round" />
      <polyline points="14,2 6,6 14,10" fill="none" stroke="#E62E3D" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GameBoard({
  game,
  selectedTile,
  onSelectTile,
  diceRolling,
  activeEmotes,
  floatingTexts,
  onHopStep,
}: GameBoardProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const lastMoveIdRef = useRef<string | number | null>(game.lastMove?.id ?? null);
  const moveTimersRef = useRef<Map<string, number[]>>(new Map());
  const activeHoppingRef = useRef<Set<string>>(new Set());
  const onHopStepRef = useRef(onHopStep);
  onHopStepRef.current = onHopStep;

  const [displayPos, setDisplayPos] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const p of game.players) map[p.id] = p.position;
    return map;
  });
  const [hopPhase, setHopPhase] = useState<Record<string, number>>({});
  const [teleporting, setTeleporting] = useState<Record<string, boolean>>({});
  const [pulsingDeck, setPulsingDeck] = useState<'chance' | 'community' | null>(null);
  const lastCardIdRef = useRef<string | null>(null);

  // Zoom & pan state
  const [zoomed, setZoomed] = useState(false);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [manualPan, setManualPan] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const playerMap = useMemo(() => {
    const m = new Map<string, PlayerState>();
    for (const p of game.players) m.set(p.id, p);
    return m;
  }, [game.players]);

  const currentPlayer = game.players[game.currentPlayerIndex];

  // Clear timers on unmount
  useEffect(() => {
    return () => {
      for (const timers of moveTimersRef.current.values()) {
        timers.forEach((t) => window.clearTimeout(t));
      }
      moveTimersRef.current.clear();
    };
  }, []);

  // Animate hopping or teleport when game.lastMove changes
  useEffect(() => {
    const move = game.lastMove;
    if (!move) {
      lastMoveIdRef.current = null;
      return;
    }
    if (move.id === lastMoveIdRef.current) return;
    lastMoveIdRef.current = move.id;

    const pid = move.playerId;
    const prevTimers = moveTimersRef.current.get(pid);
    if (prevTimers) {
      prevTimers.forEach((t) => window.clearTimeout(t));
      moveTimersRef.current.delete(pid);
    }

    const isTeleport = move.reason === 'jail' || !move.steps || move.steps.length === 0;
    if (isTeleport) {
      activeHoppingRef.current.delete(pid);
      setTeleporting((prev) => ({ ...prev, [pid]: true }));
      setDisplayPos((prev) => ({ ...prev, [pid]: move.to }));
      const t = window.setTimeout(() => {
        setTeleporting((prev) => ({ ...prev, [pid]: false }));
      }, 420);
      moveTimersRef.current.set(pid, [t]);
      return;
    }

    // Step tile-by-tile along steps every 135ms (speed up slightly on very long card jumps)
    activeHoppingRef.current.add(pid);
    setTeleporting((prev) => ({ ...prev, [pid]: false }));
    if (typeof move.from === 'number') {
      setDisplayPos((prev) => ({ ...prev, [pid]: move.from }));
    }

    const stepMs =
      move.steps.length > 14
        ? Math.max(55, Math.floor(1900 / move.steps.length))
        : HOP_INTERVAL_MS;

    const timers: number[] = [];
    move.steps.forEach((stepTile, idx) => {
      const t = window.setTimeout(() => {
        setDisplayPos((prev) => ({ ...prev, [pid]: stepTile }));
        setHopPhase((prev) => ({ ...prev, [pid]: (prev[pid] ?? 0) + 1 }));
        onHopStepRef.current?.(idx);
      }, idx * stepMs);
      timers.push(t);
    });

    const doneTimer = window.setTimeout(() => {
      activeHoppingRef.current.delete(pid);
      setDisplayPos((prev) => ({ ...prev, [pid]: move.to }));
      moveTimersRef.current.delete(pid);
    }, move.steps.length * stepMs + 40);
    timers.push(doneTimer);

    moveTimersRef.current.set(pid, timers);
  }, [game.lastMove]);

  // Keep non-hopping players synced (reconnect, restart, initial sync)
  useEffect(() => {
    setDisplayPos((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const p of game.players) {
        if (!activeHoppingRef.current.has(p.id) && next[p.id] !== p.position) {
          next[p.id] = p.position;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [game.players]);

  // Brief deck pulse when a card is drawn
  useEffect(() => {
    const pending = game.pendingCard;
    if (!pending) return;
    const key = `${pending.playerId}:${pending.card.id}:${game.eventSeq}`;
    if (key === lastCardIdRef.current) return;
    lastCardIdRef.current = key;
    setPulsingDeck(pending.card.deck);
    const t = window.setTimeout(() => setPulsingDeck(null), 1350);
    return () => window.clearTimeout(t);
  }, [game.pendingCard, game.eventSeq]);

  const activeDisplayTile = currentPlayer
    ? (displayPos[currentPlayer.id] ?? currentPlayer.position)
    : 0;

  // Compute deterministic token coordinates for all non-bankrupt players
  const tokenLayouts = useMemo(() => {
    const activePlayers = game.players.filter((p) => !p.bankrupt);
    const buckets = new Map<string, PlayerState[]>();

    for (const p of activePlayers) {
      const pos = displayPos[p.id] ?? p.position;
      const key =
        pos === JAIL_INDEX
          ? p.inJail && !activeHoppingRef.current.has(p.id)
            ? 'jail-in'
            : 'jail-visit'
          : `t-${pos}`;
      const list = buckets.get(key);
      if (list) list.push(p);
      else buckets.set(key, [p]);
    }

    const result: Array<{
      player: PlayerState;
      x: number;
      y: number;
      crowded: boolean;
      isActive: boolean;
    }> = [];

    for (const [key, group] of buckets.entries()) {
      const count = group.length;
      if (key === 'jail-in') {
        group.forEach((player, idx) => {
          const [x, y] = JAIL_CELL_SLOTS[idx % JAIL_CELL_SLOTS.length];
          result.push({
            player,
            x,
            y,
            crowded: count >= 2,
            isActive: player.id === currentPlayer?.id,
          });
        });
      } else if (key === 'jail-visit') {
        group.forEach((player, idx) => {
          const [x, y] = JAIL_VISIT_SLOTS[idx % JAIL_VISIT_SLOTS.length];
          result.push({
            player,
            x,
            y,
            crowded: count >= 2,
            isActive: player.id === currentPlayer?.id,
          });
        });
      } else {
        const pos = Number(key.slice(2));
        const base = getTileCenterPct(pos);
        const offsets = SHARED_OFFSETS[Math.min(6, count)] ?? SHARED_OFFSETS[6];
        group.forEach((player, idx) => {
          const [dx, dy] = offsets[idx % offsets.length];
          result.push({
            player,
            x: base.x + dx,
            y: base.y + dy,
            crowded: count >= 3,
            isActive: player.id === currentPlayer?.id,
          });
        });
      }
    }

    return result;
  }, [game.players, displayPos, currentPlayer?.id]);

  // Smooth zoom-follow on active player when zoomed
  const centerOnActive = useCallback(() => {
    const pt = getTileCenterPct(activeDisplayTile);
    setPan(computePanForPoint(pt.x, pt.y));
    setManualPan(false);
  }, [activeDisplayTile]);

  useEffect(() => {
    if (!zoomed) {
      setPan({ x: 0, y: 0 });
      setManualPan(false);
      return;
    }
    if (!manualPan && !isDragging) {
      const pt = getTileCenterPct(activeDisplayTile);
      setPan(computePanForPoint(pt.x, pt.y));
    }
  }, [zoomed, activeDisplayTile, manualPan, isDragging]);

  // Auto re-follow when active player switches or starts moving
  useEffect(() => {
    if (zoomed) setManualPan(false);
  }, [currentPlayer?.id, game.lastMove?.id, zoomed]);

  const toggleZoom = useCallback(() => {
    setZoomed((prev) => {
      const next = !prev;
      if (next) {
        const pt = getTileCenterPct(activeDisplayTile);
        setPan(computePanForPoint(pt.x, pt.y));
        setManualPan(false);
      } else {
        setPan({ x: 0, y: 0 });
        setManualPan(false);
      }
      return next;
    });
  }, [activeDisplayTile]);

  // Pointer drag panning when zoomed
  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!zoomed) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('.mpb-zoom-hud') || target?.closest('.mpb-zoom-btn')) return;

    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !frameRef.current) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      drag.moved = true;
      setIsDragging(true);
      setManualPan(true);
      try {
        frameRef.current.setPointerCapture(e.pointerId);
      } catch {
        // ignore capture errors on synthetic pointers
      }
    }
    if (drag.moved) {
      const rect = frameRef.current.getBoundingClientRect();
      const size = Math.max(1, rect.width);
      const nextX = clamp(drag.startPanX + (dx / size) * 100, -MAX_PAN_PCT, MAX_PAN_PCT);
      const nextY = clamp(drag.startPanY + (dy / size) * 100, -MAX_PAN_PCT, MAX_PAN_PCT);
      setPan({ x: nextX, y: nextY });
    }
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (drag.moved) {
      suppressClickUntilRef.current = Date.now() + 260;
      try {
        frameRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    dragRef.current = null;
    setIsDragging(false);
  };

  const handleCenterClick = (e: MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressClickUntilRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;

    const nowTs = Date.now();
    const prev = lastTapRef.current;
    if (prev && nowTs - prev.time < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 32) {
      lastTapRef.current = null;
      toggleZoom();
    } else {
      lastTapRef.current = { time: nowTs, x: e.clientX, y: e.clientY };
    }
  };

  const handleTileClick = (tileIndex: number) => {
    if (Date.now() < suppressClickUntilRef.current) return;
    onSelectTile(tileIndex);
  };

  const whisper = getLatestWhisper(game);
  const spotlightTile = TILES[activeDisplayTile] ?? TILES[0];
  const spotlightProp = game.properties[spotlightTile.index];
  const spotlightOwner = spotlightProp?.ownerId
    ? playerMap.get(spotlightProp.ownerId) ?? null
    : null;
  const spotlightRing = spotlightOwner
    ? getRingColor(spotlightOwner.avatar.ringColor)
    : null;
  const spotlightDotColor = spotlightTile.group
    ? GROUP_COLORS[spotlightTile.group]
    : spotlightTile.type === 'go'
      ? '#E63946'
      : spotlightTile.type === 'chance'
        ? '#F7941D'
        : spotlightTile.type === 'community'
          ? '#4DA8FF'
          : spotlightTile.type === 'jail'
            ? '#F3761D'
            : '#A68A73';

  const isDouble = Boolean(game.dice && game.dice[0] === game.dice[1]);

  const renderTileContent = (tile: TileDef) => {
    if (tile.type === 'go') {
      return (
        <div className="mpb-corner-go">
          <span className="mpb-corner-go-sub">NHẬN</span>
          <span className="mpb-corner-go-word">GO</span>
          <GoArrowIcon />
          <span className="mpb-corner-go-bonus">+${GO_SALARY}</span>
        </div>
      );
    }

    if (tile.type === 'jail') {
      return (
        <div className="mpb-corner-jail">
          <div className="mpb-jail-visit-left">GHÉ</div>
          <div className="mpb-jail-cell">
            <div className="mpb-jail-bars" />
            <span className="mpb-jail-label">TÙ</span>
          </div>
          <div className="mpb-jail-visit-bottom">THĂM</div>
        </div>
      );
    }

    if (tile.type === 'freeparking') {
      const showPot = game.rules.freeParkingPot && game.freeParkingPot > 0;
      return (
        <div className="mpb-corner-std">
          <MiniCarIcon />
          <span className="mpb-corner-label">ĐỖ XE</span>
          {showPot && (
            <span className="mpb-pot-badge">${game.freeParkingPot.toLocaleString()}</span>
          )}
        </div>
      );
    }

    if (tile.type === 'gotojail') {
      return (
        <div className="mpb-corner-std">
          <MiniBadgeIcon />
          <span className="mpb-corner-label">VÀO TÙ</span>
        </div>
      );
    }

    if (tile.type === 'chance') {
      return (
        <div className="mpb-tile-body">
          <span className="mpb-chance-q">?</span>
          <span className="mpb-tile-name mpb-tile-name--micro">Cơ Hội</span>
        </div>
      );
    }

    if (tile.type === 'community') {
      return (
        <div className="mpb-tile-body">
          <div className="mpb-tile-icon">
            <MiniChestIcon size={14} />
          </div>
          <span className="mpb-tile-name mpb-tile-name--micro">Khí Vận</span>
        </div>
      );
    }

    if (tile.type === 'railroad') {
      return (
        <div className="mpb-tile-body">
          <span className="mpb-tile-name">{tile.shortName}</span>
          <div className="mpb-tile-icon">
            <MiniTrainIcon />
          </div>
          <span className="mpb-tile-price">${tile.price}</span>
        </div>
      );
    }

    if (tile.type === 'utility') {
      return (
        <div className="mpb-tile-body">
          <span className="mpb-tile-name">{tile.shortName}</span>
          <div className="mpb-tile-icon">
            {tile.index === 12 ? <MiniBulbIcon /> : <MiniDropletIcon />}
          </div>
          <span className="mpb-tile-price">${tile.price}</span>
        </div>
      );
    }

    if (tile.type === 'tax') {
      return (
        <div className="mpb-tile-body">
          <span className="mpb-tile-name">{tile.shortName}</span>
          <div className="mpb-tile-icon">
            {tile.index === 4 ? <MiniTaxDiamondIcon /> : <MiniRingIcon />}
          </div>
          <span className="mpb-tile-price">${tile.taxAmount}</span>
        </div>
      );
    }

    // Standard street ('property')
    const prop = game.properties[tile.index];
    const houses = prop?.houses ?? 0;
    const barColor = tile.group ? GROUP_COLORS[tile.group] : '#955436';

    return (
      <>
        <div className="mpb-tile-bar" style={{ background: barColor }}>
          {houses === 5 ? (
            <span className="mpb-hotel" aria-label="1 khách sạn" />
          ) : (
            Array.from({ length: Math.min(4, houses) }, (_, i) => (
              <span key={i} className="mpb-house" />
            ))
          )}
        </div>
        <div className="mpb-tile-body">
          <span className="mpb-tile-name">{tile.shortName}</span>
          <span className="mpb-tile-price">${tile.price}</span>
        </div>
      </>
    );
  };

  return (
    <div className="mpb-board-stage">
      <div
        ref={frameRef}
        className={`mpb-board-frame ${zoomed ? 'is-zoomed' : ''} ${
          isDragging ? 'is-dragging' : ''
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        {zoomed && (
          <div className="mpb-zoom-hud">
            {manualPan && (
              <button
                type="button"
                className="mpb-zoom-hud-btn mpb-zoom-hud-btn--gold"
                onClick={centerOnActive}
                aria-label="Quay lại vị trí lượt hiện tại"
              >
                <Crosshair size={13} strokeWidth={2.6} />
                Theo dõi
              </button>
            )}
            <button
              type="button"
              className="mpb-zoom-hud-btn"
              onClick={toggleZoom}
              aria-label="Thu nhỏ bàn cờ"
            >
              <ZoomOut size={13} strokeWidth={2.6} />
              1×
            </button>
          </div>
        )}

        <div
          className={`mpb-board-canvas ${isDragging ? 'is-dragging' : ''}`}
          style={{
            transform: zoomed
              ? `translate3d(${pan.x}%, ${pan.y}%, 0) scale(${ZOOM_SCALE})`
              : 'translate3d(0, 0, 0) scale(1)',
          }}
        >
          <div className="mpb-board-grid">
            {TILES.map((tile) => {
              const { col, row, side } = getTilePlacement(tile.index);
              const prop = game.properties[tile.index];
              const owner = prop?.ownerId ? playerMap.get(prop.ownerId) ?? null : null;
              const ring = owner ? getRingColor(owner.avatar.ringColor) : null;
              const isCurrent = Boolean(
                currentPlayer && !currentPlayer.bankrupt && activeDisplayTile === tile.index,
              );
              const isSelected = selectedTile === tile.index;
              const isMortgaged = Boolean(prop?.mortgaged);

              return (
                <button
                  key={tile.index}
                  type="button"
                  className={[
                    'mpb-tile',
                    `mpb-tile--${side}`,
                    `mpb-tile--${tile.type}`,
                    isCurrent ? 'is-current' : '',
                    isSelected ? 'is-selected' : '',
                    isMortgaged ? 'is-mortgaged' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{ gridColumn: col, gridRow: row }}
                  onClick={() => handleTileClick(tile.index)}
                  aria-label={`${tile.name}${tile.price ? ` giá $${tile.price}` : ''}`}
                >
                  {ring && (
                    <span
                      className="mpb-tile-owner-wash"
                      style={{ background: ring.soft }}
                      aria-hidden="true"
                    />
                  )}
                  {renderTileContent(tile)}
                  {ring && (
                    <span
                      className="mpb-tile-owner-strip"
                      style={{ background: ring.hex }}
                      aria-hidden="true"
                    />
                  )}
                  {isMortgaged && (
                    <span className="mpb-mortgage-stamp" aria-label="Đang thế chấp">
                      M
                    </span>
                  )}
                </button>
              );
            })}

            {/* Board Center (Mint-Sage Felt) */}
            <div className="mpb-center" onClick={handleCenterClick}>
              {whisper && (
                <div className="mpb-whisper-chip" title={whisper}>
                  {whisper}
                </div>
              )}

              {!zoomed && (
                <button
                  type="button"
                  className="mpb-zoom-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleZoom();
                  }}
                  aria-label="Phóng to bàn cờ"
                  title="Phóng to 2× (hoặc chạm đúp)"
                >
                  <ZoomIn size={14} strokeWidth={2.6} />
                </button>
              )}

              <div
                className={`mpb-deck mpb-deck--community ${
                  pulsingDeck === 'community' ? 'is-pulsing' : ''
                }`}
                aria-hidden="true"
              >
                <MiniChestIcon size={16} />
                <span className="mpb-deck-label">KHÍ VẬN</span>
              </div>

              <div
                className={`mpb-deck mpb-deck--chance ${
                  pulsingDeck === 'chance' ? 'is-pulsing' : ''
                }`}
                aria-hidden="true"
              >
                <span
                  style={{
                    fontFamily: 'var(--mpb-font-display)',
                    fontSize: 'clamp(11px, 3.6cqw, 16px)',
                    fontWeight: 800,
                    lineHeight: 0.9,
                    color: '#E85D04',
                  }}
                >
                  ?
                </span>
                <span className="mpb-deck-label">CƠ HỘI</span>
              </div>

              <div className="mpb-center-core">
                <div className="mpb-logo-wrap">
                  <div className="mpb-logo-ribbon">MOCHIPOLY</div>
                  <div className="mpb-logo-sub">CLASSIC</div>
                </div>
                <div className="mpb-dice-stage">
                  <Dice3D
                    values={game.dice}
                    rolling={diceRolling}
                    isDouble={isDouble}
                    size={40}
                  />
                </div>
              </div>

              <button
                type="button"
                className="mpb-spotlight-pill"
                onClick={(e) => {
                  e.stopPropagation();
                  handleTileClick(spotlightTile.index);
                }}
                aria-label={`Xem chi tiết ${spotlightTile.name}`}
              >
                <span
                  className="mpb-spotlight-dot"
                  style={{ background: spotlightDotColor }}
                />
                <span className="mpb-spotlight-name">{spotlightTile.name}</span>
                {spotlightOwner && spotlightRing ? (
                  <span
                    className="mpb-spotlight-owner"
                    style={{ background: spotlightRing.soft, color: '#3A261D' }}
                  >
                    Của {spotlightOwner.name}
                    {spotlightProp?.mortgaged ? ' (M)' : ''}
                  </span>
                ) : spotlightTile.price ? (
                  <span className="mpb-spotlight-meta">• ${spotlightTile.price}</span>
                ) : spotlightTile.taxAmount ? (
                  <span className="mpb-spotlight-meta">• Thuế ${spotlightTile.taxAmount}</span>
                ) : spotlightTile.viLabel ? (
                  <span className="mpb-spotlight-meta">• {spotlightTile.viLabel}</span>
                ) : null}
              </button>
            </div>
          </div>

          {/* Animated Hopping Chibi Token Overlay */}
          <div className="mpb-tokens-layer">
            {tokenLayouts.map(({ player, x, y, crowded, isActive }) => {
              const tick = hopPhase[player.id] ?? 0;
              const hopClass =
                tick === 0 ? '' : tick % 2 === 1 ? 'is-hopping-a' : 'is-hopping-b';
              const isTeleport = Boolean(teleporting[player.id]);
              const isJailedHere =
                player.inJail &&
                (displayPos[player.id] ?? player.position) === JAIL_INDEX &&
                !activeHoppingRef.current.has(player.id);

              const playerEmotes = activeEmotes.filter((em) => em.playerId === player.id);
              const playerFloats = floatingTexts.filter((ft) => ft.playerId === player.id);

              return (
                <div
                  key={player.id}
                  className={[
                    'mpb-token-anchor',
                    isActive ? 'is-active' : '',
                    crowded ? 'is-crowded' : '',
                    isTeleport ? 'is-teleport' : '',
                    y < 16 ? 'is-top-edge' : '',
                    x < 12 ? 'is-left-edge' : '',
                    x > 88 ? 'is-right-edge' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{ left: `${x}%`, top: `${y}%`, zIndex: isActive ? 25 : 16 }}
                >
                  <div className={`mpb-token-bob ${hopClass}`}>
                    <div className="mpb-token-size">
                      <MascotAvatar
                        avatar={player.avatar}
                        size={crowded ? 24 : 30}
                        mood={isJailedHere ? 'jail' : 'idle'}
                        showRing
                        active={isActive}
                      />
                    </div>
                  </div>

                  {playerEmotes.map((em) => (
                    <div key={em.id} className="mpb-emote-bubble">
                      {em.emote}
                    </div>
                  ))}

                  {playerFloats.map((ft, idx) => (
                    <div
                      key={ft.id}
                      className={`mpb-float-text mpb-float-text--${ft.tone}`}
                      style={{ marginBottom: idx * 14 }}
                    >
                      {ft.text}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default GameBoard;
