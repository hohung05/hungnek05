import type { GameState, PlayerState } from '@shared/types';
import MascotAvatar from './MascotAvatar';
import '../styles/board.css';

export interface CardRevealModalProps {
  pendingCard: GameState['pendingCard'];
  players: PlayerState[];
  canAck: boolean;
  onAck: () => void;
}

function ChestEmblem() {
  return (
    <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
      <rect
        x="5"
        y="13"
        width="26"
        height="17"
        rx="4"
        fill="#FFD166"
        stroke="#3A261D"
        strokeWidth="2.5"
      />
      <path
        d="M5 16 C5 9 10 6 18 6 C26 6 31 9 31 16 Z"
        fill="#F4A261"
        stroke="#3A261D"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <line x1="5" y1="16" x2="31" y2="16" stroke="#3A261D" strokeWidth="2.5" />
      <rect
        x="14.5"
        y="13.5"
        width="7"
        height="7"
        rx="2"
        fill="#FFFDF7"
        stroke="#3A261D"
        strokeWidth="2.2"
      />
      <circle cx="18" cy="17" r="1.4" fill="#3A261D" />
    </svg>
  );
}

export function CardRevealModal({
  pendingCard,
  players,
  canAck,
  onAck,
}: CardRevealModalProps) {
  if (!pendingCard) return null;

  const card = pendingCard.card;
  const isChance = card.deck === 'chance';
  const drawer = players.find((p) => p.id === pendingCard.playerId) ?? null;

  return (
    <div
      className="mpb-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isChance ? 'Thẻ Cơ Hội' : 'Thẻ Khí Vận'}
    >
      <div
        className={`mpb-card-modal ${
          isChance ? 'mpb-card-modal--chance' : 'mpb-card-modal--community'
        }`}
      >
        <div className="mpb-card-inner">
          <div
            className={`mpb-card-emblem ${
              isChance ? 'mpb-card-emblem--chance' : 'mpb-card-emblem--community'
            }`}
          >
            {isChance ? '?' : <ChestEmblem />}
          </div>

          <div className="mpb-card-deck-tag">
            {isChance ? 'CƠ HỘI • CHANCE' : 'KHÍ VẬN • COMMUNITY CHEST'}
          </div>

          {drawer && (
            <div className="mpb-card-drawer">
              <MascotAvatar avatar={drawer.avatar} size={24} showRing mood="happy" />
              <span>{drawer.name} rút được</span>
            </div>
          )}

          {card.title && card.title !== card.text && (
            <div style={{ fontSize: 13, fontWeight: 900, color: 'var(--mpb-ink-soft)' }}>
              {card.title}
            </div>
          )}

          <div className="mpb-card-vi">{card.text}</div>

          {card.enText && <div className="mpb-card-en">&ldquo;{card.enText}&rdquo;</div>}

          {canAck ? (
            <button
              type="button"
              className={`mpb-btn mpb-btn--lg ${
                isChance ? 'mpb-btn-gold' : 'mpb-btn-sky'
              }`}
              style={{ width: '100%', marginTop: 4 }}
              onClick={onAck}
            >
              Tiếp tục ✨
            </button>
          ) : (
            <div className="mpb-card-wait">
              Đang chờ {drawer?.name ?? 'người chơi'} xác nhận...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default CardRevealModal;
