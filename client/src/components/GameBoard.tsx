import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Focus, Maximize2 } from 'lucide-react';
import {
  GROUP_COLORS,
  GROUP_TILES,
  TILES,
  UTILITY_MULTIPLIERS,
  isOwnable,
} from '@shared/boardData.js';
import { getRingColor } from '@shared/cosmetics.js';
import { getEffectiveRent } from '@shared/engine.js';
import type { GameAction, GameState } from '@shared/types';
import {
  BoardScene,
  type DiceRevealInfo,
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
}

interface BurstState extends DiceRevealInfo {
  key: number;
}

interface JailAlertState {
  key: number;
  playerId: string;
  reason: string;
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
}: GameBoardProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<BoardScene | null>(null);
  const anchorRefs = useRef<Map<string, HTMLDivElement>>(new Map());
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

  const [webglError, setWebglError] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [camAuto, setCamAuto] = useState(true);
  const [showAllPrices, setShowAllPrices] = useState(false);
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

  // Mount Three.js BoardScene once
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let controller: BoardScene | null = null;
    try {
      controller = new BoardScene({
        container,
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
      controller.setInteractionContext(effectiveIsMyTurn, myPlayerId);
      controller.syncGame(latestGameRef.current, {
        isMyTurn: effectiveIsMyTurn,
        myPlayerId,
      });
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
  }, [triggerJailOverlay]);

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

  const handleTogglePriceLabels = useCallback(() => {
    const next = sceneRef.current?.togglePriceLabels();
    if (next) {
      setShowAllPrices(next === 'all');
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
      const ownedCount = GROUP_TILES.utility.filter(
        (idx) => game.properties[idx]?.ownerId === spotlightOwner.id
      ).length;
      const mult =
        (UTILITY_MULTIPLIERS[Math.max(0, Math.min(1, ownedCount - 1))] ?? 4) *
        spotlightFestMult;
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

        {/* Subtle upper-right floating camera & illuminated 3D price gem controls */}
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
            <button
              type="button"
              className={`mpb-cam-btn mpb-cam-btn--price ${showAllPrices ? 'is-active' : ''}`}
              onClick={handleTogglePriceLabels}
              title={
                showAllPrices
                  ? 'Đang hiện giá 3D tất cả ô (Chạm về chế độ thông minh)'
                  : 'Hiện giá 3D trên tất cả ô đất'
              }
              aria-label="Hiện giá 3D"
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
