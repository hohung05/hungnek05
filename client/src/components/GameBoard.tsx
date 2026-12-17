import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Focus, Maximize2 } from 'lucide-react';
import { GROUP_COLORS, TILES, isOwnable } from '@shared/boardData.js';
import { getRingColor } from '@shared/cosmetics.js';
import type { GameState } from '@shared/types';
import { BoardScene, type DiceRevealInfo } from '../game3d/BoardScene';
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
}

interface BurstState extends DiceRevealInfo {
  key: number;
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
      return '#F3761D';
    case 'gotojail':
      return '#2B6CB0';
    case 'freeparking':
      return '#FFC947';
    case 'tax':
      return '#D6456B';
    default:
      return '#C9A66B';
  }
}

export function GameBoard({
  game,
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
}: GameBoardProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<BoardScene | null>(null);
  const anchorRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const burstTimerRef = useRef<number | null>(null);
  const whisperTimerRef = useRef<number | null>(null);
  const burstSeqRef = useRef(0);

  const onSelectTileRef = useRef(onSelectTile);
  const onHopStepRef = useRef(onHopStep);
  const onDiceBounceRef = useRef(onDiceBounce);
  const onDiceSettledRef = useRef(onDiceSettled);
  const onCameraModeChangeRef = useRef(onCameraModeChange);
  const onAnimatingChangeRef = useRef(onAnimatingChange);
  const latestGameRef = useRef(game);
  const latestSelectedRef = useRef(selectedTile);
  const boardAnimatingRef = useRef(false);

  onSelectTileRef.current = onSelectTile;
  onHopStepRef.current = onHopStep;
  onDiceBounceRef.current = onDiceBounce;
  onDiceSettledRef.current = onDiceSettled;
  onCameraModeChangeRef.current = onCameraModeChange;
  onAnimatingChangeRef.current = onAnimatingChange;
  latestGameRef.current = game;
  latestSelectedRef.current = selectedTile;

  const [webglError, setWebglError] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [camAuto, setCamAuto] = useState(true);
  const [boardAnimating, setBoardAnimating] = useState(false);
  const [diceBurst, setDiceBurst] = useState<BurstState | null>(null);
  const [displayTile, setDisplayTile] = useState<number>(
    () => game.players[game.currentPlayerIndex]?.position ?? 0
  );
  const [visibleWhisper, setVisibleWhisper] = useState<{ key: string; text: string } | null>(
    null
  );
  const lastWhisperKeyRef = useRef<string | null>(null);

  // Mount Three.js BoardScene once
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let controller: BoardScene | null = null;
    try {
      controller = new BoardScene({
        container,
        onSelectTile: (tileIndex) => onSelectTileRef.current(tileIndex),
        onHopStep: (step) => onHopStepRef.current?.(step),
        onDiceBounce: (idx) => onDiceBounceRef.current?.(idx),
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
        onFrameProject: (projectPlayer) => {
          const map = anchorRefs.current;
          if (map.size === 0) return;
          for (const [playerId, el] of map.entries()) {
            const pt = projectPlayer(playerId);
            if (!pt) {
              el.style.transform = 'translate3d(-9999px, -9999px, 0)';
            } else {
              el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0)`;
            }
          }
        },
      });
      sceneRef.current = controller;
      controller.setSelectedTile(latestSelectedRef.current);
      controller.syncGame(latestGameRef.current);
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
      controller?.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Push GameState updates synchronously before paint so animating gates fire without a 1-frame popup flash
  useLayoutEffect(() => {
    sceneRef.current?.syncGame(game);
  }, [game]);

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

  const setAnchorRef = useCallback((playerId: string, el: HTMLDivElement | null) => {
    if (el) {
      anchorRefs.current.set(playerId, el);
    } else {
      anchorRefs.current.delete(playerId);
    }
  }, []);

  const handleResetCamera = useCallback(() => {
    sceneRef.current?.resetCamera();
    setCamAuto(true);
  }, []);

  const handleToggleAutoFollow = useCallback(() => {
    const next = sceneRef.current?.toggleAutoFollow();
    if (typeof next === 'boolean') {
      setCamAuto(next);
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
  const showPot = Boolean(game.rules.freeParkingPot && game.freeParkingPot > 0);
  const currentPlayer = game.players[game.currentPlayerIndex];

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

      {/* DOM VFX Overlay (pointer-events: none) */}
      <div className="mpb-overlay">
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
              <span
                className="mpb-plaque-owner"
                style={{ background: spotlightOwnerColor }}
                title={`Chủ sở hữu: ${spotlightOwner?.name ?? ''}`}
              />
            ) : isOwnable(spotlightTile) && typeof spotlightTile.price === 'number' ? (
              <span className="mpb-plaque-price mp-num">
                • ${spotlightTile.price.toLocaleString('en-US')}
              </span>
            ) : null}
            {showPot && (
              <span className="mpb-plaque-pot mp-num">
                Quỹ ${game.freeParkingPot.toLocaleString('en-US')}
              </span>
            )}
          </button>

          {visibleWhisper && (
            <div key={visibleWhisper.key} className="mpb-whisper">
              {visibleWhisper.text}
            </div>
          )}
        </div>

        {/* Subtle middle-right floating camera gem controls */}
        {!webglError && (
          <div className="mpb-cam-controls">
            <button
              type="button"
              className="mpb-cam-btn"
              onClick={handleResetCamera}
              title="Reset góc nhìn toàn cảnh"
              aria-label="Reset góc nhìn toàn cảnh"
            >
              <Maximize2 size={15} strokeWidth={2.5} />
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
          </div>
        )}

        {/* Projected 3D-to-2D floating texts & speech-bubble emotes */}
        {projectedPlayers.map((playerId) => {
          const emotes = activeEmotes.filter((e) => e.playerId === playerId);
          const texts = floatingTexts.filter((f) => f.playerId === playerId);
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
      </div>
    </div>
  );
}

export default GameBoard;
