import type { GameState, PlayerState } from '@shared/types';
import MascotAvatar from './MascotAvatar';
import '../styles/board.css';

export interface CardRevealModalProps {
  pendingCard: GameState['pendingCard'];
  players: PlayerState[];
  canAck: boolean;
  onAck: () => void;
}

function formatDollarAmounts(text: string): string {
  return text.replace(/\$(\d{4,})/g, (_, digits: string) => {
    const n = Number(digits);
    return Number.isFinite(n) ? `$${n.toLocaleString('en-US')}` : `$${digits}`;
  });
}

function ChestEmblem() {
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
      <rect
        x="5"
        y="13"
        width="26"
        height="17"
        rx="4"
        fill="#FFD166"
        stroke="#4B2B14"
        strokeWidth="2.4"
      />
      <path
        d="M5 16 C5 9 10 6 18 6 C26 6 31 9 31 16 Z"
        fill="#F4A261"
        stroke="#4B2B14"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <line x1="5" y1="16" x2="31" y2="16" stroke="#4B2B14" strokeWidth="2.4" />
      <rect
        x="14.5"
        y="13.5"
        width="7"
        height="7"
        rx="2"
        fill="#FFFDF7"
        stroke="#4B2B14"
        strokeWidth="2.1"
      />
      <circle cx="18" cy="17" r="1.4" fill="#4B2B14" />
    </svg>
  );
}

function JailBarsEmblem() {
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
      <rect x="4" y="6" width="28" height="24" rx="4" fill="#1E293B" stroke="#E2E8F0" strokeWidth="2" />
      <line x1="11" y1="6" x2="11" y2="30" stroke="#CBD5E1" strokeWidth="2.8" />
      <line x1="18" y1="6" x2="18" y2="30" stroke="#CBD5E1" strokeWidth="2.8" />
      <line x1="25" y1="6" x2="25" y2="30" stroke="#CBD5E1" strokeWidth="2.8" />
      <line x1="4" y1="13" x2="32" y2="13" stroke="#94A3B8" strokeWidth="2" />
      <line x1="4" y1="23" x2="32" y2="23" stroke="#94A3B8" strokeWidth="2" />
      <circle cx="10" cy="4.5" r="2.5" fill="#FF3B5C" />
      <circle cx="26" cy="4.5" r="2.5" fill="#3B82F6" />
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
  const isGoToJail = card.effect.type === 'goToJail';
  const isJailFree = card.effect.type === 'jailFree';
  const drawer = players.find((p) => p.id === pendingCard.playerId) ?? null;

  const viText = formatDollarAmounts(card.text);
  const enText = card.enText ? formatDollarAmounts(card.enText) : '';

  return (
    <div
      className="mpb-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isChance ? 'Thẻ Cơ Hội' : 'Thẻ Khí Vận'}
    >
      <div className="mpb-modal-stage">
        <div
          className={`mpb-modal-sunburst ${
            isGoToJail
              ? 'mpb-modal-sunburst--jail'
              : isChance
                ? 'mpb-modal-sunburst--gold'
                : 'mpb-modal-sunburst--sky'
          }`}
          aria-hidden="true"
        />

        <div
          className={`mpb-card-modal ${
            isChance ? 'mpb-card-modal--chance' : 'mpb-card-modal--community'
          } ${isGoToJail ? 'mpb-card-modal--jail' : ''}`}
        >
          <div className="mpb-card-ribbon">
            {isGoToJail
              ? '🚔 LỆNH BẮT GIAM • VÀO TÙ!'
              : isChance
                ? 'CƠ HỘI • CHANCE'
                : 'KHÍ VẬN • COMMUNITY'}
          </div>

          <div className="mpb-card-inner">
            <div
              className={`mpb-card-emblem ${
                isGoToJail
                  ? 'mpb-card-emblem--jail'
                  : isChance
                    ? 'mpb-card-emblem--chance'
                    : 'mpb-card-emblem--community'
              }`}
            >
              {isGoToJail ? <JailBarsEmblem /> : isChance ? '?' : <ChestEmblem />}
            </div>

            {isGoToJail && (
              <div className="mpb-card-jail-badge">
                🚔 ĐI THẲNG VÀO NHÀ TÙ (#10)
              </div>
            )}

            {isJailFree && (
              <div className="mpb-card-free-badge">
                🎫 THẺ QUÝ • GIỮ ĐỂ RA TÙ MIỄN PHÍ
              </div>
            )}

            {drawer && (
              <div className="mpb-card-drawer">
                <MascotAvatar
                  avatar={drawer.avatar}
                  size={24}
                  showRing
                  mood={isGoToJail ? 'jail' : 'happy'}
                />
                <span>{drawer.name} rút được</span>
              </div>
            )}

            {card.title && card.title !== card.text && (
              <div className="mpb-card-title">{card.title}</div>
            )}

            <div className="mpb-card-vi">{viText}</div>

            {enText && <div className="mpb-card-en">&ldquo;{enText}&rdquo;</div>}

            {canAck ? (
              <button
                type="button"
                className={`mpb-jbtn mpb-jbtn--lg ${
                  isGoToJail
                    ? 'mpb-jbtn--coral'
                    : isChance
                      ? 'mpb-jbtn--gold'
                      : 'mpb-jbtn--sky'
                }`}
                style={{ width: '100%', marginTop: 6 }}
                onClick={onAck}
              >
                {isGoToJail ? 'Chấp nhận vào tù 🚔' : 'Tiếp tục ✨'}
              </button>
            ) : (
              <div className="mpb-card-wait">
                Đang chờ {drawer?.name ?? 'người chơi'} xác nhận...
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default CardRevealModal;
