import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  Dices,
  Gavel,
  KeyRound,
  ShoppingBag,
  Skull,
  Wallet,
} from 'lucide-react';
import { GROUP_COLORS, JAIL_FINE, TILES } from '@shared/boardData.js';
import type { GameAction, GameState, PlayerState } from '@shared/types';
import MascotAvatar from './MascotAvatar';
import '../styles/board.css';

export interface ActionDockProps {
  game: GameState;
  myPlayerId: string;
  isMyTurn: boolean;
  passAndPlay: boolean;
  diceRolling: boolean;
  onAction: (action: GameAction, actingPlayerId?: string) => void;
  onInspectTile: (tileIndex: number) => void;
  onOpenPortfolio: () => void;
  onOpenTrade: () => void;
  onSendEmote: (emote: string) => void;
}

const QUICK_EMOTES = ['😂', '😭', '🔥', '💸', '🎉', '😈'];

function getWaitingMessage(game: GameState, current: PlayerState | undefined): string {
  const tile = current ? TILES[current.position] : undefined;
  switch (game.phase) {
    case 'pre_roll':
      return current?.inJail ? 'Đang tìm cách ra tù...' : 'Đang chuẩn bị tung xúc xắc...';
    case 'buy_or_auction':
      return tile ? `Đang cân nhắc mua ${tile.name}...` : 'Đang chọn mua hoặc đấu giá...';
    case 'utility_roll':
      return 'Đang tung xúc xắc tính tiền thuê 10×...';
    case 'card_reveal': {
      const deck = game.pendingCard?.card.deck;
      return deck === 'chance'
        ? 'Đang xem thẻ Cơ Hội...'
        : deck === 'community'
          ? 'Đang xem thẻ Khí Vận...'
          : 'Đang xem thẻ...';
    }
    case 'post_roll':
      return game.canRollAgain
        ? 'Vừa tung đôi! Sắp tung tiếp...'
        : 'Đang suy nghĩ nước đi tiếp theo...';
    case 'finished':
      return 'Trận đấu đã kết thúc!';
    default:
      return 'Đang thực hiện lượt...';
  }
}

export function ActionDock({
  game,
  myPlayerId,
  isMyTurn,
  passAndPlay,
  diceRolling,
  onAction,
  onInspectTile,
  onOpenPortfolio,
  onOpenTrade,
  onSendEmote,
}: ActionDockProps) {
  const [confirmBankrupt, setConfirmBankrupt] = useState(false);
  const [selectedBidderId, setSelectedBidderId] = useState<string>(myPlayerId);
  const [now, setNow] = useState(() => Date.now());

  const currentPlayer = game.players[game.currentPlayerIndex];
  const me = game.players.find((p) => p.id === myPlayerId);
  const auction = game.auction;
  const pendingDebt = game.pendingDebt;

  useEffect(() => {
    setConfirmBankrupt(false);
  }, [game.phase, pendingDebt?.playerId, pendingDebt?.amount]);

  useEffect(() => {
    if (game.phase !== 'auction' || !auction) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [game.phase, auction?.tileIndex, auction?.endsAt]);

  useEffect(() => {
    if (!passAndPlay || game.phase !== 'auction' || !auction) return;
    const passed = new Set(auction.passedIds);
    const eligible = game.players.filter(
      (p) => !p.bankrupt && !p.isBot && !passed.has(p.id),
    );
    const currentValid = eligible.some((p) => p.id === selectedBidderId);
    if (!currentValid || selectedBidderId === auction.highestBidderId) {
      const next =
        eligible.find((p) => p.id !== auction.highestBidderId) ?? eligible[0];
      if (next) setSelectedBidderId(next.id);
    }
  }, [
    passAndPlay,
    game.phase,
    auction?.highestBidderId,
    auction?.passedIds?.length,
    auction?.tileIndex,
    game.players,
    selectedBidderId,
  ]);

  const renderEmoteStrip = () => (
    <div className="mpb-emote-strip" role="group" aria-label="Biểu cảm nhanh">
      {QUICK_EMOTES.map((emote) => (
        <button
          key={emote}
          type="button"
          className="mpb-emote-btn"
          onClick={() => onSendEmote(emote)}
          aria-label={`Gửi biểu cảm ${emote}`}
        >
          {emote}
        </button>
      ))}
    </div>
  );

  // 1. AUCTION — open to ALL non-bankrupt players
  if (game.phase === 'auction' && auction) {
    const tile = TILES[auction.tileIndex];
    const swatch = tile?.group ? GROUP_COLORS[tile.group] : '#4A4E69';
    const totalMs = Math.max(
      1000,
      auction.durationMs || (game.rules.auctionSeconds || 12) * 1000,
    );
    const remainingMs = Math.max(0, auction.endsAt - now);
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
    const highestBidder = auction.highestBidderId
      ? game.players.find((p) => p.id === auction.highestBidderId) ?? null
      : null;
    const passedSet = new Set(auction.passedIds);

    const humanBidders = game.players.filter((p) => !p.bankrupt && !p.isBot);
    const actingPlayer = passAndPlay
      ? humanBidders.find((p) => p.id === selectedBidderId) ?? humanBidders[0]
      : me;
    const actingId = actingPlayer?.id;
    const isPassed = actingId ? passedSet.has(actingId) : true;
    const isLeader = Boolean(actingId && actingId === auction.highestBidderId);
    const canAct = Boolean(actingPlayer && !actingPlayer.bankrupt && !actingPlayer.isBot);

    const baseBid = auction.highestBid;
    const bid1 = Math.max(1, baseBid + 1);
    const bid10 = baseBid === 0 ? 10 : baseBid + 10;
    const bid50 = baseBid === 0 ? 50 : baseBid + 50;
    const cash = actingPlayer?.cash ?? 0;

    return (
      <div className="mpb-dock mpb-dock--auction">
        <div className="mpb-dock-header">
          <button
            type="button"
            className="mpb-mini-deed"
            style={{ padding: '4px 7px' }}
            onClick={() => tile && onInspectTile(tile.index)}
          >
            <span className="mpb-mini-deed-swatch" style={{ background: swatch, height: 22 }} />
            <div className="mpb-mini-deed-info">
              <span className="mpb-mini-deed-name">
                <Gavel size={12} style={{ display: 'inline', marginRight: 4, verticalAlign: '-1px' }} />
                Đấu giá: {tile?.name}
              </span>
            </div>
            <span className="mpb-dock-badge">{Math.ceil(remainingMs / 1000)}s</span>
          </button>
        </div>

        <div className="mpb-auction-bar-track" aria-hidden="true">
          <div className="mpb-auction-bar-fill" style={{ width: `${pct}%` }} />
        </div>

        <div className="mpb-auction-status">
          <div className="mpb-auction-bidder">
            {highestBidder ? (
              <>
                <MascotAvatar avatar={highestBidder.avatar} size={22} showRing />
                <span>{highestBidder.name}</span>
              </>
            ) : (
              <span className="mpb-dock-sub">Chưa có ai trả giá (tối thiểu $1)</span>
            )}
          </div>
          <span className="mpb-auction-amount">${auction.highestBid}</span>
        </div>

        {passAndPlay && humanBidders.length > 0 && (
          <div className="mpb-bidder-picker no-scrollbar" aria-label="Chọn người trả giá">
            {humanBidders.map((p) => {
              const pPassed = passedSet.has(p.id);
              const selected = p.id === actingId;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={pPassed}
                  className={`mpb-bidder-chip ${selected ? 'is-selected' : ''}`}
                  onClick={() => setSelectedBidderId(p.id)}
                >
                  <MascotAvatar avatar={p.avatar} size={18} showRing />
                  <span>
                    {p.name} (${p.cash})
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!canAct ? (
          <div className="mpb-auction-banner mpb-auction-banner--muted">
            Đang theo dõi phiên đấu giá...
          </div>
        ) : isPassed ? (
          <div className="mpb-auction-banner mpb-auction-banner--muted">
            Bạn đã bỏ lượt đấu giá này
          </div>
        ) : isLeader ? (
          <div className="mpb-auction-banner mpb-auction-banner--lead">
            {passAndPlay
              ? `${actingPlayer?.name} đang dẫn đầu ($${auction.highestBid})!`
              : `Bạn đang dẫn đầu ($${auction.highestBid})!`}
          </div>
        ) : (
          <div className="mpb-dock-row">
            <button
              type="button"
              className="mpb-btn mpb-btn--sm mpb-btn-mint mpb-bid-btn"
              disabled={cash < bid1}
              onClick={() =>
                onAction({ type: 'PLACE_BID', amount: bid1 }, passAndPlay ? actingId : undefined)
              }
            >
              <span>+$1</span>
              <span className="mpb-bid-btn-sub">${bid1}</span>
            </button>
            <button
              type="button"
              className="mpb-btn mpb-btn--sm mpb-btn-mint mpb-bid-btn"
              disabled={cash < bid10}
              onClick={() =>
                onAction({ type: 'PLACE_BID', amount: bid10 }, passAndPlay ? actingId : undefined)
              }
            >
              <span>+$10</span>
              <span className="mpb-bid-btn-sub">${bid10}</span>
            </button>
            <button
              type="button"
              className="mpb-btn mpb-btn--sm mpb-btn-gold mpb-bid-btn"
              disabled={cash < bid50}
              onClick={() =>
                onAction({ type: 'PLACE_BID', amount: bid50 }, passAndPlay ? actingId : undefined)
              }
            >
              <span>+$50</span>
              <span className="mpb-bid-btn-sub">${bid50}</span>
            </button>
            <button
              type="button"
              className="mpb-btn mpb-btn--sm mpb-btn-danger mpb-bid-btn"
              style={{ flex: 0.95 }}
              onClick={() =>
                onAction({ type: 'PASS_AUCTION' }, passAndPlay ? actingId : undefined)
              }
            >
              <span>BỎ LƯỢT</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  // 2. DEBT — urgent resolution
  if (game.phase === 'debt' && pendingDebt) {
    const debtor = game.players.find((p) => p.id === pendingDebt.playerId);
    const isDebtor = Boolean(
      debtor && (debtor.id === myPlayerId || (passAndPlay && !debtor.isBot)),
    );

    if (isDebtor && debtor) {
      const shortfall = Math.max(0, pendingDebt.amount - debtor.cash);
      const canPay = debtor.cash >= pendingDebt.amount;
      return (
        <div className="mpb-dock mpb-dock--debt">
          <div className="mpb-dock-header">
            <span className="mpb-dock-title" style={{ color: '#a61b34' }}>
              <AlertTriangle size={16} strokeWidth={2.6} />
              Cần trả ${pendingDebt.amount.toLocaleString()}
            </span>
            {shortfall > 0 ? (
              <span className="mpb-dock-badge mpb-dock-badge--coral">
                Thiếu ${shortfall.toLocaleString()}
              </span>
            ) : (
              <span className="mpb-dock-badge mpb-dock-badge--mint">Đủ tiền!</span>
            )}
          </div>
          {pendingDebt.reason && (
            <div className="mpb-dock-sub">
              {passAndPlay ? `${debtor.name}: ` : ''}
              {pendingDebt.reason}
            </div>
          )}

          {confirmBankrupt ? (
            <div className="mpb-dock-row">
              <button
                type="button"
                className="mpb-btn mpb-btn--sm mpb-btn-cream"
                onClick={() => setConfirmBankrupt(false)}
              >
                Quay lại
              </button>
              <button
                type="button"
                className="mpb-btn mpb-btn--sm mpb-btn-danger"
                style={{ flex: 1.5 }}
                onClick={() =>
                  onAction(
                    { type: 'DECLARE_BANKRUPTCY' },
                    passAndPlay ? debtor.id : undefined,
                  )
                }
              >
                <Skull size={14} />
                Chắc chắn phá sản?
              </button>
            </div>
          ) : (
            <div className="mpb-dock-row">
              <button
                type="button"
                className="mpb-btn mpb-btn--sm mpb-btn-gold"
                onClick={onOpenPortfolio}
              >
                <Wallet size={14} />
                Tài sản (Bán/Cầm)
              </button>
              <button
                type="button"
                className="mpb-btn mpb-btn--sm mpb-btn-mint"
                disabled={!canPay}
                onClick={() =>
                  onAction({ type: 'PAY_DEBT' }, passAndPlay ? debtor.id : undefined)
                }
              >
                Trả ${pendingDebt.amount}
              </button>
              <button
                type="button"
                className="mpb-btn mpb-btn--sm mpb-btn-danger"
                style={{ flex: 0.78 }}
                onClick={() => setConfirmBankrupt(true)}
              >
                Phá sản
              </button>
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="mpb-dock">
        <div className="mpb-wait-row">
          {debtor && <MascotAvatar avatar={debtor.avatar} size={32} showRing mood="sad" />}
          <div className="mpb-wait-text">
            <div className="mpb-wait-name">{debtor?.name ?? 'Người chơi'}</div>
            <div className="mpb-wait-status">
              Đang xoay xở tài sản để trả ${pendingDebt.amount.toLocaleString()}...
            </div>
          </div>
        </div>
        {renderEmoteStrip()}
      </div>
    );
  }

  // 3. PRE-ROLL (my turn)
  if (game.phase === 'pre_roll' && isMyTurn && currentPlayer && !currentPlayer.isBot) {
    if (currentPlayer.inJail) {
      const hasJailCard = (currentPlayer.jailCards?.length ?? 0) > 0;
      const canPayFine = currentPlayer.cash >= JAIL_FINE;
      return (
        <div className="mpb-dock">
          <div className="mpb-dock-header">
            <span className="mpb-dock-title">
              Đang ở tù (lượt {Math.min(3, (currentPlayer.jailTurns ?? 0) + 1)}/3)
            </span>
            <span className="mpb-dock-badge">Chọn cách thoát</span>
          </div>
          <div className="mpb-dock-row">
            <button
              type="button"
              className="mpb-btn mpb-btn-primary"
              disabled={diceRolling}
              onClick={() => onAction({ type: 'ROLL_DICE' })}
            >
              <Dices size={17} strokeWidth={2.5} />
              Tung đôi
            </button>
            <button
              type="button"
              className="mpb-btn mpb-btn-gold"
              disabled={!canPayFine || diceRolling}
              onClick={() => onAction({ type: 'PAY_JAIL_FINE' })}
            >
              Nộp ${JAIL_FINE}
            </button>
            {hasJailCard && (
              <button
                type="button"
                className="mpb-btn mpb-btn-mint"
                disabled={diceRolling}
                onClick={() => onAction({ type: 'USE_JAIL_CARD' })}
              >
                <KeyRound size={15} strokeWidth={2.5} />
                Dùng thẻ
              </button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="mpb-dock">
        <button
          type="button"
          className="mpb-btn mpb-btn--lg mpb-btn-primary"
          disabled={diceRolling}
          onClick={() => onAction({ type: 'ROLL_DICE' })}
        >
          <Dices size={21} strokeWidth={2.5} />
          {diceRolling ? 'ĐANG TUNG...' : 'TUNG XÚC XẮC'}
          {game.doublesCount > 0 && (
            <span className="mpb-dock-badge" style={{ marginLeft: 4 }}>
              ĐÔI ×{game.doublesCount}
            </span>
          )}
        </button>
      </div>
    );
  }

  // 4. BUY OR AUCTION (my turn)
  if (
    game.phase === 'buy_or_auction' &&
    isMyTurn &&
    currentPlayer &&
    !currentPlayer.isBot
  ) {
    const tile = TILES[game.pendingBuyTile ?? currentPlayer.position];
    if (tile) {
      const price = tile.price ?? 0;
      const swatch = tile.group ? GROUP_COLORS[tile.group] : '#4A4E69';
      const canAfford = currentPlayer.cash >= price;
      const rentLabel =
        tile.type === 'property' && tile.rents
          ? `Thuê gốc $${tile.rents[0]} • Chạm xem sổ đỏ`
          : tile.type === 'railroad'
            ? 'Thuê $25–$200 • Chạm xem sổ đỏ'
            : 'Thuê 4×/10× xúc xắc • Chạm xem sổ đỏ';

      return (
        <div className="mpb-dock">
          <button
            type="button"
            className="mpb-mini-deed"
            onClick={() => onInspectTile(tile.index)}
          >
            <span className="mpb-mini-deed-swatch" style={{ background: swatch }} />
            <div className="mpb-mini-deed-info">
              <span className="mpb-mini-deed-name">{tile.name}</span>
              <span className="mpb-mini-deed-meta">{rentLabel}</span>
            </div>
            <span className="mpb-mini-deed-price">${price}</span>
          </button>
          <div className="mpb-dock-row">
            <button
              type="button"
              className="mpb-btn mpb-btn-mint"
              disabled={!canAfford}
              onClick={() => onAction({ type: 'BUY_PROPERTY' })}
            >
              <ShoppingBag size={16} strokeWidth={2.5} />
              MUA ${price}
            </button>
            <button
              type="button"
              className="mpb-btn mpb-btn-gold"
              onClick={() => onAction({ type: 'DECLINE_PROPERTY' })}
            >
              <Gavel size={16} strokeWidth={2.5} />
              ĐẤU GIÁ
            </button>
          </div>
          {!canAfford && (
            <div className="mpb-hint-inline">
              Thiếu ${price - currentPlayer.cash} để mua — hãy bán/cầm đồ hoặc đưa ra đấu giá!
            </div>
          )}
        </div>
      );
    }
  }

  // 5. UTILITY ROLL (my turn)
  if (
    game.phase === 'utility_roll' &&
    isMyTurn &&
    currentPlayer &&
    !currentPlayer.isBot
  ) {
    return (
      <div className="mpb-dock">
        <div className="mpb-dock-header" style={{ justifyContent: 'center' }}>
          <span className="mpb-dock-title">Tung xúc xắc để tính tiền thuê 10×!</span>
        </div>
        <button
          type="button"
          className="mpb-btn mpb-btn--lg mpb-btn-primary"
          disabled={diceRolling}
          onClick={() => onAction({ type: 'ROLL_UTILITY' })}
        >
          <Dices size={20} strokeWidth={2.5} />
          {diceRolling ? 'ĐANG TUNG...' : 'TUNG 10×'}
        </button>
      </div>
    );
  }

  // 6. POST-ROLL (my turn)
  if (game.phase === 'post_roll' && isMyTurn && currentPlayer && !currentPlayer.isBot) {
    const canAgain = Boolean(game.canRollAgain);
    const tile = TILES[game.pendingBuyTile ?? currentPlayer.position];
    return (
      <div className="mpb-dock">
        <div className="mpb-dock-header">
          <span className="mpb-dock-sub">
            {canAgain
              ? 'Tuyệt vời! Bạn vừa tung đôi — được tung thêm 1 lượt.'
              : tile
                ? `Đang ở ${tile.name}. Bạn có thể xây nhà hoặc giao dịch.`
                : 'Chọn hành động tiếp theo.'}
          </span>
        </div>
        <div className="mpb-dock-row">
          <button
            type="button"
            className="mpb-btn mpb-btn--sm mpb-btn-cream"
            style={{ flex: 0.72 }}
            onClick={onOpenPortfolio}
          >
            <Building2 size={14} strokeWidth={2.5} />
            Xây nhà
          </button>
          <button
            type="button"
            className="mpb-btn mpb-btn--sm mpb-btn-cream"
            style={{ flex: 0.72 }}
            onClick={onOpenTrade}
          >
            <ArrowLeftRight size={14} strokeWidth={2.5} />
            Giao dịch
          </button>
          {canAgain ? (
            <button
              type="button"
              className="mpb-btn mpb-btn-gold"
              style={{ flex: 1.5 }}
              disabled={diceRolling}
              onClick={() => onAction({ type: 'ROLL_DICE' })}
            >
              <Dices size={17} strokeWidth={2.5} />
              TUNG TIẾP (ĐÔI!)
            </button>
          ) : (
            <button
              type="button"
              className="mpb-btn mpb-btn-mint"
              style={{ flex: 1.5 }}
              onClick={() => onAction({ type: 'END_TURN' })}
            >
              <CheckCircle2 size={17} strokeWidth={2.5} />
              KẾT THÚC LƯỢT
            </button>
          )}
        </div>
      </div>
    );
  }

  // 7. WAITING / CARD REVEAL / BOT TURN
  return (
    <div className="mpb-dock">
      <div className="mpb-wait-row">
        {currentPlayer && (
          <MascotAvatar
            avatar={currentPlayer.avatar}
            size={34}
            showRing
            active
            mood={currentPlayer.inJail ? 'jail' : 'idle'}
          />
        )}
        <div className="mpb-wait-text">
          <div className="mpb-wait-name">
            {currentPlayer?.name ?? 'Người chơi'}
            {currentPlayer?.isBot ? ' (BOT)' : ''}
          </div>
          <div className="mpb-wait-status">{getWaitingMessage(game, currentPlayer)}</div>
        </div>
      </div>
      {renderEmoteStrip()}
    </div>
  );
}

export default ActionDock;
