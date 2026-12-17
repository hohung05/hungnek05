import { useMemo } from 'react';
import { Crown, Home, RotateCcw, Sparkles } from 'lucide-react';
import { getNetWorth } from '@shared/engine.js';
import type { GameState } from '@shared/types';
import MascotAvatar from './MascotAvatar';
import '../styles/board.css';

export interface VictoryModalProps {
  game: GameState;
  isHost: boolean;
  onRestart: () => void;
  onLeave: () => void;
}

const CONFETTI_COLORS = [
  '#FF5E7E',
  '#FFC947',
  '#2CC36B',
  '#4DA8FF',
  '#A78BFA',
  '#FF9F43',
];

const CONFETTI_PIECES = Array.from({ length: 28 }, (_, i) => ({
  id: i,
  left: ((i * 37) % 98) + 1,
  width: 7 + (i % 4) * 2.5,
  height: 10 + ((i + 1) % 3) * 4,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  duration: 2.6 + (i % 5) * 0.55,
  delay: -((i * 0.31) % 3.2),
}));

export function VictoryModal({
  game,
  isHost,
  onRestart,
  onLeave,
}: VictoryModalProps) {
  const ranked = useMemo(() => {
    return [...game.players]
      .map((player) => ({
        player,
        netWorth: player.bankrupt ? 0 : getNetWorth(game, player.id),
      }))
      .sort((a, b) => {
        if (a.player.id === game.winnerId) return -1;
        if (b.player.id === game.winnerId) return 1;
        if (a.player.bankrupt !== b.player.bankrupt) {
          return a.player.bankrupt ? 1 : -1;
        }
        if (a.player.bankrupt && b.player.bankrupt) {
          const order = game.eliminationOrder ?? [];
          return order.indexOf(b.player.id) - order.indexOf(a.player.id);
        }
        return b.netWorth - a.netWorth;
      });
  }, [game]);

  if (game.phase !== 'finished') return null;

  const winner =
    game.players.find((p) => p.id === game.winnerId) ?? ranked[0]?.player;
  if (!winner) return null;

  return (
    <div
      className="mpb-modal-backdrop mpb-victory-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Kết quả trận đấu"
    >
      <div className="mpb-confetti-layer" aria-hidden="true">
        {CONFETTI_PIECES.map((c) => (
          <span
            key={c.id}
            className="mpb-confetti-piece"
            style={{
              left: `${c.left}%`,
              width: c.width,
              height: c.height,
              background: c.color,
              animationDuration: `${c.duration}s`,
              animationDelay: `${c.delay}s`,
            }}
          />
        ))}
      </div>

      <div className="mpb-victory-card">
        <div className="mpb-victory-kicker">
          <Sparkles size={13} strokeWidth={2.5} />
          TỈ PHÚ MỚI CỦA THỊ TRẤN!
          <Sparkles size={13} strokeWidth={2.5} />
        </div>

        <div className="mpb-victory-hero">
          <div className="mpb-victory-glow" aria-hidden="true" />
          <svg
            width="162"
            height="148"
            viewBox="0 0 162 148"
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 1 }}
            aria-hidden="true"
          >
            <path
              d="M34 116 C12 92 12 52 34 28"
              fill="none"
              stroke="#E59F00"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray="1 10"
            />
            <path
              d="M128 116 C150 92 150 52 128 28"
              fill="none"
              stroke="#E59F00"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray="1 10"
            />
            <path
              d="M38 118 C18 94 18 54 38 30"
              fill="none"
              stroke="#FFD166"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M124 118 C144 94 144 54 124 30"
              fill="none"
              stroke="#FFD166"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
          <Crown className="mpb-victory-crown" size={34} fill="#FFD166" strokeWidth={2.4} />
          <div className="mpb-victory-mascot">
            <MascotAvatar
              avatar={winner.avatar}
              size={136}
              mood="happy"
              showRing
              active
              animated
            />
          </div>
        </div>

        <div className="mpb-victory-name">{winner.name}</div>

        <div className="mpb-rank-list">
          {ranked.map(({ player, netWorth }, idx) => (
            <div
              key={player.id}
              className={`mpb-rank-row ${idx === 0 ? 'is-first' : ''} ${
                player.bankrupt ? 'is-bankrupt' : ''
              }`}
            >
              <div className="mpb-rank-num">{idx === 0 ? '👑' : idx + 1}</div>
              <MascotAvatar
                avatar={player.avatar}
                size={34}
                showRing
                mood={player.bankrupt ? 'sad' : idx === 0 ? 'happy' : 'idle'}
              />
              <div className="mpb-rank-info">
                <div className="mpb-rank-name">{player.name}</div>
                <div className="mpb-rank-sub">
                  {player.bankrupt
                    ? 'Đã phá sản'
                    : `Tiền mặt $${player.cash.toLocaleString()}`}
                </div>
              </div>
              <div className="mpb-rank-worth">
                {player.bankrupt ? '$0' : `$${netWorth.toLocaleString()}`}
              </div>
            </div>
          ))}
        </div>

        <div className="mpb-victory-actions">
          {isHost ? (
            <button
              type="button"
              className="mpb-btn mpb-btn--lg mpb-btn-mint"
              onClick={onRestart}
            >
              <RotateCcw size={17} strokeWidth={2.6} />
              Chơi lại cùng phòng
            </button>
          ) : (
            <div className="mpb-victory-wait">
              Đang chờ chủ phòng bắt đầu ván mới...
            </div>
          )}
          <button
            type="button"
            className="mpb-btn mpb-btn-cream"
            onClick={onLeave}
          >
            <Home size={16} strokeWidth={2.5} />
            Về trang chủ
          </button>
        </div>
      </div>
    </div>
  );
}

export default VictoryModal;
