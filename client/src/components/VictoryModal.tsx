import { useMemo, useState } from 'react';
import { Crown, Home, RotateCcw, Sparkles } from 'lucide-react';
import { getNetWorth } from '@shared/engine.js';
import type { GameState } from '@shared/types';
import MascotAvatar from './MascotAvatar';
import { Mascot3DPreview } from './Mascot3DPreview';
import '../styles/board.css';

export interface VictoryModalProps {
  game: GameState;
  isHost: boolean;
  onRestart: () => void;
  onLeave: () => void;
}

const CONFETTI_COLORS = [
  '#FFD447',
  '#FF5E7E',
  '#2CC36B',
  '#4DA8FF',
  '#FFF3B0',
  '#FF9F43',
];

const CONFETTI_PIECES = Array.from({ length: 34 }, (_, i) => ({
  id: i,
  left: ((i * 31) % 98) + 1,
  width: 7 + (i % 4) * 2.5,
  height: 10 + ((i + 1) % 3) * 4,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  duration: 2.5 + (i % 5) * 0.52,
  delay: -((i * 0.29) % 3.2),
}));

function fmt(amount: number): string {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

export function VictoryModal({
  game,
  isHost,
  onRestart,
  onLeave,
}: VictoryModalProps) {
  const [celebrateKey, setCelebrateKey] = useState(1);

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

      <div className="mpb-modal-stage">
        <div className="mpb-modal-sunburst mpb-modal-sunburst--gold" aria-hidden="true" />

        <div className="mpb-victory-card">
          <div className="mpb-victory-kicker">
            <Sparkles size={13} strokeWidth={2.6} />
            TỈ PHÚ VÔ ĐỊCH!
            <Sparkles size={13} strokeWidth={2.6} />
          </div>

          <div className="mpb-victory-hero">
            <div className="mpb-victory-glow" aria-hidden="true" />
            <Crown className="mpb-victory-crown" size={34} fill="#FFD666" strokeWidth={2.4} />
            <div className="mpb-victory-mascot">
              <Mascot3DPreview
                avatar={winner.avatar}
                size={156}
                mood="happy"
                interactive
                celebrateKey={celebrateKey}
                onClick={() => setCelebrateKey((k) => k + 1)}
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
                      : `Tiền mặt ${fmt(player.cash)}`}
                  </div>
                </div>
                <div className="mpb-rank-worth mp-num">
                  {player.bankrupt ? '$0' : fmt(netWorth)}
                </div>
              </div>
            ))}
          </div>

          <div className="mpb-victory-actions">
            {isHost ? (
              <button
                type="button"
                className="mpb-jbtn mpb-jbtn--gold mpb-jbtn--lg"
                onClick={onRestart}
              >
                <RotateCcw size={17} strokeWidth={2.7} />
                Chơi lại cùng phòng
              </button>
            ) : (
              <div className="mpb-victory-wait">
                Đang chờ chủ phòng bắt đầu ván mới...
              </div>
            )}
            <button
              type="button"
              className="mpb-jbtn mpb-jbtn--cream mpb-jbtn--sm"
              onClick={onLeave}
            >
              <Home size={16} strokeWidth={2.5} />
              Về trang chủ
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default VictoryModal;
