import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Banknote,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  Dices,
  Droplets,
  Gavel,
  Hammer,
  Home,
  Info,
  KeyRound,
  Plane,
  Skull,
  Sparkles,
  TrainFront,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  AIRPORT_INDEX,
  FESTIVAL_INDEX,
  GROUP_COLORS,
  GROUP_NAMES,
  JAIL_FINE,
  RAILROAD_RENTS,
  TILES,
  UTILITY_MULTIPLIERS,
  isOwnable,
} from '@shared/boardData.js';
import { canBuildOn, getEffectiveRent } from '@shared/engine.js';
import { getRingColor } from '@shared/cosmetics.js';
import type { GameAction, GameState, PlayerState, TileDef } from '@shared/types';
import MascotAvatar from './MascotAvatar';
import '../styles/board.css';

export interface ActionDockProps {
  game: GameState;
  myPlayerId: string;
  isMyTurn: boolean;
  passAndPlay: boolean;
  diceRolling: boolean;
  diceAnimating?: boolean;
  onAction: (action: GameAction, actingPlayerId?: string) => void;
  onInspectTile: (tileIndex: number) => void;
  onOpenPortfolio: () => void;
  onOpenTrade: () => void;
  onSendEmote: (emote: string) => void;
  onOpenSellOffer?: (tileIndex?: number) => void;
  nowMs?: number;
}

const QUICK_EMOTES = ['😂', '😭', '🔥', '💸', '🎉', '😈'];
const LIGHT_HEADER_GROUPS = new Set(['lightblue', 'yellow']);

type AirportFilter = 'unowned' | 'mine' | 'all';

function fmt(amount: number | undefined): string {
  return `$${Math.round(amount ?? 0).toLocaleString('en-US')}`;
}

function getTierLabel(houses: number): string {
  if (houses <= 0) return 'Đất nền';
  if (houses >= 5) return 'Khách sạn 🏨';
  return `${houses} Nhà 🏠`;
}

function getWaitingMessage(game: GameState, current: PlayerState | undefined): string {
  const tile = current ? TILES[current.position] : undefined;
  switch (game.phase) {
    case 'pre_roll':
      return current?.inJail ? 'Đang tìm cách thoát Trại Giam...' : 'Đang chuẩn bị tung xúc xắc...';
    case 'airport_select':
      return 'Đang chọn điểm đến từ Sân Bay ✈️...';
    case 'festival_select':
      return 'Đang chọn ô tổ chức Giải Đấu 🏆...';
    case 'buy_or_auction':
      return tile ? `Đang cân nhắc mua ${tile.name}...` : 'Đang chọn mua hoặc đấu giá...';
    case 'upgrade_prompt':
      return tile ? `Đang cân nhắc nâng cấp ${tile.name}...` : 'Đang cân nhắc nâng cấp nhà...';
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

/* Crisp compact SVG icons matching ZingPlay-style tier cards */
function TierHouseIcon({
  level,
  ownerHex,
}: {
  level: 0 | 1 | 2 | 3 | 4 | 5;
  ownerHex?: string;
}) {
  if (level === 0) {
    return (
      <svg width="20" height="16" viewBox="0 0 24 20" aria-hidden="true">
        <rect x="2" y="10" width="20" height="7" rx="2.5" fill="#7AD66A" stroke="#2D5A27" strokeWidth="1.8" />
        <path d="M5 10 L7.5 6.5 H16.5 L19 10 Z" fill="#A9EA9B" stroke="#2D5A27" strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx="12" cy="13.5" r="1.4" fill="#FFF7D1" />
      </svg>
    );
  }
  const hotelFill = ownerHex || '#E63946';
  const houseRoofFill = ownerHex || '#2CC36B';
  if (level === 5) {
    return (
      <svg width="20" height="18" viewBox="0 0 24 22" aria-hidden="true">
        <rect x="4" y="6" width="16" height="13" rx="2" fill={hotelFill} stroke="#4A1A0C" strokeWidth="1.8" />
        <path d="M2.5 7.5 L12 2 L21.5 7.5 Z" fill="#FFC947" stroke="#6E4400" strokeWidth="1.6" strokeLinejoin="round" />
        <rect x="7" y="10" width="3" height="2.6" rx="0.6" fill="#FFF6C2" />
        <rect x="14" y="10" width="3" height="2.6" rx="0.6" fill="#FFF6C2" />
        <rect x="10.2" y="14" width="3.6" height="5" rx="0.6" fill="#FFE082" />
      </svg>
    );
  }
  return (
    <span className="mpb-tier-houses" aria-hidden="true">
      {Array.from({ length: level }, (_, i) => (
        <svg key={i} width="12" height="13" viewBox="0 0 14 15">
          <rect x="2.2" y="6.2" width="9.6" height="7" rx="1.2" fill="#FFFDF5" stroke="#361E11" strokeWidth="1.4" />
          <path d="M1 7 L7 2 L13 7 Z" fill={houseRoofFill} stroke="#361E11" strokeWidth="1.4" strokeLinejoin="round" />
          <rect x="5.6" y="9.2" width="2.8" height="3.8" rx="0.5" fill="#F4A261" />
        </svg>
      ))}
    </span>
  );
}

function BuyPopupCard({
  tile,
  cash,
  onInspect,
  onBuy,
  onAuction,
}: {
  tile: TileDef;
  cash: number;
  onInspect: () => void;
  onBuy: () => void;
  onAuction: () => void;
}) {
  const price = tile.price ?? 0;
  const bankSell = Math.floor(price / 2);
  const swatch = tile.group ? GROUP_COLORS[tile.group] : '#4A4E69';
  const isLightHeader = Boolean(tile.group && LIGHT_HEADER_GROUPS.has(tile.group));
  const groupLabel = tile.group ? GROUP_NAMES[tile.group] : '';
  const canAfford = cash >= price;

  return (
    <div className="mpb-buy-pop">
      <button
        type="button"
        className={`mpb-buy-header ${isLightHeader ? 'is-light' : ''}`}
        style={{ '--mpb-swatch': swatch } as CSSProperties}
        onClick={onInspect}
        aria-label={`Xem chi tiết sổ đỏ ${tile.name}`}
      >
        <span className="mpb-buy-header-text">
          <span className="mpb-buy-name">{tile.name}</span>
          {groupLabel && <span className="mpb-buy-group-pill">{groupLabel}</span>}
        </span>
        <span className="mpb-buy-info-btn" aria-hidden="true">
          <Info size={14} strokeWidth={2.7} />
        </span>
      </button>

      <div className="mpb-buy-body">
        {tile.type === 'property' && tile.rents && (
          <>
            <div className="mpb-tier-grid mpb-tier-grid--6">
              {(
                [
                  { lbl: 'Gốc', val: fmt(tile.rents[0]), lvl: 0, tone: 'base' },
                  { lbl: '1 Nhà', val: fmt(tile.rents[1]), lvl: 1, tone: 'h1' },
                  { lbl: '2 Nhà', val: fmt(tile.rents[2]), lvl: 2, tone: 'h2' },
                  { lbl: '3 Nhà', val: fmt(tile.rents[3]), lvl: 3, tone: 'h3' },
                  { lbl: '4 Nhà', val: fmt(tile.rents[4]), lvl: 4, tone: 'h4' },
                  { lbl: 'KS', val: fmt(tile.rents[5]), lvl: 5, tone: 'hotel' },
                ] as const
              ).map((t) => (
                <div key={t.lbl} className={`mpb-tier-tile mpb-tier-tile--${t.tone}`}>
                  <div className="mpb-tier-head">{t.lbl}</div>
                  <div className="mpb-tier-icon">
                    <TierHouseIcon level={t.lvl} />
                  </div>
                  <div className="mpb-tier-val mp-num">{t.val}</div>
                </div>
              ))}
            </div>
            <div className="mpb-buy-meta-row">
              <span className="mpb-buy-meta-chip">
                Trọn bộ 2×: <strong className="mp-num">{fmt(tile.rents[0] * 2)}</strong>
              </span>
              <span className="mpb-buy-meta-chip">
                Xây: <strong className="mp-num">{fmt(tile.houseCost)}</strong>
              </span>
              <span className="mpb-buy-meta-chip">
                Bán NH: <strong className="mp-num">{fmt(bankSell)}</strong>
              </span>
            </div>
          </>
        )}

        {tile.type === 'railroad' && (
          <>
            <div className="mpb-tier-grid mpb-tier-grid--4">
              {RAILROAD_RENTS.map((rent, idx) => (
                <div key={idx} className="mpb-tier-tile mpb-tier-tile--rr">
                  <div className="mpb-tier-head">{idx + 1} Ga</div>
                  <div className="mpb-tier-icon">
                    <TrainFront size={15} strokeWidth={2.5} color="#3B3F5C" />
                  </div>
                  <div className="mpb-tier-val mp-num">{fmt(rent)}</div>
                </div>
              ))}
            </div>
            <div className="mpb-buy-meta-row">
              <span className="mpb-buy-meta-chip">
                Bán NH: <strong className="mp-num">{fmt(bankSell)}</strong>
              </span>
              <span className="mpb-buy-meta-chip">Giá trị chuẩn Hasbro</span>
            </div>
          </>
        )}

        {tile.type === 'utility' && (
          <>
            <div className="mpb-tier-grid mpb-tier-grid--2">
              {UTILITY_MULTIPLIERS.map((mult, idx) => (
                <div key={mult} className="mpb-tier-tile mpb-tier-tile--util">
                  <div className="mpb-tier-head">{idx + 1} Tiện ích</div>
                  <div className="mpb-tier-icon">
                    {tile.index === 12 ? (
                      <Zap size={16} strokeWidth={2.5} color="#D97706" fill="#FDE68A" />
                    ) : (
                      <Droplets size={16} strokeWidth={2.5} color="#0284C7" fill="#BAE6FD" />
                    )}
                  </div>
                  <div className="mpb-tier-val">{mult}× xúc xắc</div>
                </div>
              ))}
            </div>
            <div className="mpb-buy-meta-row">
              <span className="mpb-buy-meta-chip">
                Bán NH: <strong className="mp-num">{fmt(bankSell)}</strong>
              </span>
              <span className="mpb-buy-meta-chip">{tile.viLabel ?? 'Tiện Ích'}</span>
            </div>
          </>
        )}

        <div className="mpb-buy-actions">
          <button
            type="button"
            className="mpb-jbtn mpb-jbtn--gold mpb-jbtn--lg"
            style={{ flex: 1.35 }}
            disabled={!canAfford}
            onClick={onBuy}
          >
            <Banknote size={18} strokeWidth={2.6} />
            <span>MUA {fmt(price)}</span>
          </button>
          <button
            type="button"
            className="mpb-jbtn mpb-jbtn--coral mpb-jbtn--lg"
            style={{ flex: 0.95 }}
            onClick={onAuction}
          >
            <Gavel size={17} strokeWidth={2.6} />
            <span>ĐẤU GIÁ</span>
          </button>
        </div>

        {!canAfford && (
          <div className="mpb-hint-inline">
            Thiếu {fmt(price - cash)} — bán nhà/tài sản hoặc đưa ra đấu giá!
          </div>
        )}
      </div>
    </div>
  );
}

export function ActionDock({
  game,
  myPlayerId,
  isMyTurn,
  passAndPlay,
  diceRolling,
  diceAnimating = false,
  onAction,
  onInspectTile,
  onOpenPortfolio,
  onOpenTrade,
  onSendEmote,
  nowMs,
}: ActionDockProps) {
  const [confirmBankrupt, setConfirmBankrupt] = useState(false);
  const [selectedBidderId, setSelectedBidderId] = useState<string>(myPlayerId);
  const [airportFilter, setAirportFilter] = useState<AirportFilter>('unowned');
  const [internalNow, setInternalNow] = useState(() => Date.now());

  const currentPlayer = game.players[game.currentPlayerIndex];
  const me = game.players.find((p) => p.id === myPlayerId);
  const auction = game.auction;
  const pendingDebt = game.pendingDebt;
  const isRolling = diceRolling || diceAnimating;

  const hasLiveTimer = Boolean(
    (game.phase === 'auction' && auction) ||
      (game.actionDeadline && game.phase !== 'finished')
  );

  useEffect(() => {
    setConfirmBankrupt(false);
  }, [game.phase, pendingDebt?.playerId, pendingDebt?.amount]);

  useEffect(() => {
    if (!hasLiveTimer) return;
    setInternalNow(Date.now());
    const id = window.setInterval(() => setInternalNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [hasLiveTimer, game.actionDeadline, auction?.endsAt, auction?.tileIndex]);

  useEffect(() => {
    if (!passAndPlay || game.phase !== 'auction' || !auction) return;
    const passed = new Set(auction.passedIds);
    const eligible = game.players.filter(
      (p) => !p.bankrupt && !p.isBot && !passed.has(p.id)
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

  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? Math.max(nowMs, internalNow) : internalNow;

  // Compute sorted airport destinations & owned festival tiles
  const airportDestinations = useMemo(() => {
    if (game.phase !== 'airport_select' || !currentPlayer) return [];
    const list: Array<{
      tile: TileDef;
      passesGo: boolean;
      ownerId: string | null;
      isMine: boolean;
      isUnowned: boolean;
    }> = [];
    for (let i = 0; i < TILES.length; i++) {
      if (i === AIRPORT_INDEX) continue;
      const tile = TILES[i];
      const prop = game.properties[i];
      const ownerId = prop?.ownerId ?? null;
      const ownable = isOwnable(tile);
      const isUnowned = ownable && !ownerId;
      const isMine = ownable && ownerId === currentPlayer.id;
      if (airportFilter === 'unowned' && !isUnowned) continue;
      if (airportFilter === 'mine' && !isMine) continue;
      list.push({
        tile,
        passesGo: i < AIRPORT_INDEX,
        ownerId,
        isMine,
        isUnowned,
      });
    }
    if (airportFilter === 'unowned') {
      list.sort((a, b) => (b.tile.price ?? 0) - (a.tile.price ?? 0));
    }
    return list;
  }, [game.phase, game.properties, currentPlayer, airportFilter]);

  const festivalCandidates = useMemo(() => {
    if (game.phase !== 'festival_select' || !currentPlayer) return [];
    const nextMult = Math.min(5, (game.festivalHostCount ?? 0) + 2);
    const items: Array<{
      tile: TileDef;
      houses: number;
      baseRent: number;
      boostedRent: number;
      currentlyHosted: boolean;
    }> = [];
    for (const tile of TILES) {
      if (!isOwnable(tile)) continue;
      const prop = game.properties[tile.index];
      if (!prop || prop.ownerId !== currentPlayer.id) continue;
      const currentEff = getEffectiveRent(game, tile.index);
      const oldFestMult =
        game.festival && game.festival.tileIndex === tile.index
          ? game.festival.multiplier
          : 1;
      const baseRent = Math.max(1, Math.round(currentEff / oldFestMult));
      items.push({
        tile,
        houses: prop.houses ?? 0,
        baseRent,
        boostedRent: baseRent * nextMult,
        currentlyHosted: Boolean(game.festival && game.festival.tileIndex === tile.index),
      });
    }
    items.sort((a, b) => b.boostedRent - a.boostedRent || (b.tile.price ?? 0) - (a.tile.price ?? 0));
    return items;
  }, [game, currentPlayer]);

  // Action Countdown Bar (perched cleanly at top of dock whenever active deadline exists)
  const renderCountdownBar = () => {
    if (
      !game.actionDeadline ||
      isRolling ||
      game.phase === 'auction' ||
      game.phase === 'finished'
    ) {
      return null;
    }
    const totalMs = Math.max(
      1000,
      game.actionDurationMs || (game.rules.turnSeconds || 25) * 1000
    );
    const remainingMs = Math.max(0, game.actionDeadline - now);
    const secLeft = Math.ceil(remainingMs / 1000);
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
    const toneClass =
      secLeft <= 5 ? 'is-urgent' : secLeft <= 10 ? 'is-warn' : '';
    const actor = game.actionActorId
      ? game.players.find((p) => p.id === game.actionActorId)
      : currentPlayer;
    const isActorMe = actor?.id === myPlayerId;

    return (
      <div
        className={`mpb-turn-timer ${toneClass}`}
        role="timer"
        aria-label={`Còn ${secLeft} giây`}
      >
        <div className="mpb-turn-timer-head">
          <span className="mpb-turn-timer-label">
            <Clock size={12} strokeWidth={2.7} />
            {isActorMe ? 'Lượt của bạn' : `${actor?.name ?? 'Người chơi'}`}
          </span>
          <span className="mpb-turn-timer-sec mp-num">⏱ {secLeft}s</span>
        </div>
        <div className="mpb-turn-timer-track" aria-hidden="true">
          <div className="mpb-turn-timer-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  };

  // Auto-Play Active Banner (tap anywhere on pill to immediately take back control!)
  const renderAutoPlayBanner = () => {
    if (!me || me.isBot || !me.autoPlay || me.bankrupt || game.phase === 'finished') {
      return null;
    }
    return (
      <button
        type="button"
        className="mpb-autoplay-banner"
        onClick={() => onAction({ type: 'SET_AUTOPLAY', enabled: false }, me.id)}
      >
        <Bot size={16} strokeWidth={2.6} />
        <span>Đang tự động chơi — Chạm để điều khiển lại</span>
      </button>
    );
  };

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

  const animStatusText =
    game.lastMove?.reason === 'airport'
      ? 'Đang cất cánh ✈️...'
      : diceRolling
        ? 'Đang tung xúc xắc...'
        : 'Đang di chuyển...';

  const renderAnimatingPill = (player: PlayerState | undefined) => (
    <div className="mpb-dock mpb-dock--center">
      {renderAutoPlayBanner()}
      <div className="mpb-wait-pill">
        {player && (
          <MascotAvatar
            avatar={player.avatar}
            size={32}
            showRing
            active
            mood="happy"
          />
        )}
        <div className="mpb-wait-text">
          <div className="mpb-wait-name">{player?.name ?? 'Người chơi'}</div>
          <div className="mpb-wait-status">{animStatusText}</div>
        </div>
      </div>
    </div>
  );

  // 1. AUCTION — open to ALL non-bankrupt players
  if (game.phase === 'auction' && auction) {
    const tile = TILES[auction.tileIndex];
    const swatch = tile?.group ? GROUP_COLORS[tile.group] : '#4A4E69';
    const totalMs = Math.max(
      1000,
      auction.durationMs || (game.rules.auctionSeconds || 12) * 1000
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
      <div className="mpb-dock">
        {renderAutoPlayBanner()}
        <div className="mpb-glass-panel mpb-glass-panel--auction">
          <div className="mpb-panel-head">
            <button
              type="button"
              className="mpb-auction-title-btn"
              onClick={() => tile && onInspectTile(tile.index)}
            >
              <span className="mpb-swatch-dot" style={{ background: swatch }} />
              <Gavel size={14} strokeWidth={2.5} color="#FFD666" />
              <span className="mp-truncate">Đấu giá: {tile?.name}</span>
            </button>
            <span className={`mpb-timer-pill mp-num ${remainingMs <= 3500 ? 'is-urgent' : ''}`}>
              {Math.ceil(remainingMs / 1000)}s
            </span>
          </div>

          <div className="mpb-auction-bar-track" aria-hidden="true">
            <div
              className={`mpb-auction-bar-fill ${remainingMs <= 3500 ? 'is-urgent' : ''}`}
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="mpb-auction-status">
            <div className="mpb-auction-bidder">
              {highestBidder ? (
                <>
                  <MascotAvatar avatar={highestBidder.avatar} size={26} showRing />
                  <span className="mpb-auction-bidder-name mp-truncate">{highestBidder.name}</span>
                </>
              ) : (
                <span className="mpb-auction-empty">Chưa có ai trả giá (tối thiểu $1)</span>
              )}
            </div>
            <span className="mpb-auction-amount mp-num">{fmt(auction.highestBid)}</span>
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
                      {p.name} ({fmt(p.cash)})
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
                ? `${actingPlayer?.name} đang dẫn đầu (${fmt(auction.highestBid)})!`
                : `Bạn đang dẫn đầu (${fmt(auction.highestBid)})!`}
            </div>
          ) : (
            <div className="mpb-btn-row">
              <button
                type="button"
                className="mpb-jbtn mpb-jbtn--gold mpb-jbtn--bid"
                disabled={cash < bid1}
                onClick={() =>
                  onAction({ type: 'PLACE_BID', amount: bid1 }, passAndPlay ? actingId : undefined)
                }
              >
                <span>+$1</span>
                <span className="mpb-bid-sub mp-num">{fmt(bid1)}</span>
              </button>
              <button
                type="button"
                className="mpb-jbtn mpb-jbtn--gold mpb-jbtn--bid"
                disabled={cash < bid10}
                onClick={() =>
                  onAction({ type: 'PLACE_BID', amount: bid10 }, passAndPlay ? actingId : undefined)
                }
              >
                <span>+$10</span>
                <span className="mpb-bid-sub mp-num">{fmt(bid10)}</span>
              </button>
              <button
                type="button"
                className="mpb-jbtn mpb-jbtn--amber mpb-jbtn--bid"
                disabled={cash < bid50}
                onClick={() =>
                  onAction({ type: 'PLACE_BID', amount: bid50 }, passAndPlay ? actingId : undefined)
                }
              >
                <span>+$50</span>
                <span className="mpb-bid-sub mp-num">{fmt(bid50)}</span>
              </button>
              <button
                type="button"
                className="mpb-jbtn mpb-jbtn--coral mpb-jbtn--bid"
                style={{ flex: 0.92 }}
                onClick={() =>
                  onAction({ type: 'PASS_AUCTION' }, passAndPlay ? actingId : undefined)
                }
              >
                <span>BỎ</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 2. DEBT — urgent cash resolution (bank sell / player sale offer)
  if (game.phase === 'debt' && pendingDebt) {
    if (isRolling) {
      return renderAnimatingPill(currentPlayer);
    }
    const debtor = game.players.find((p) => p.id === pendingDebt.playerId);
    const isDebtor = Boolean(
      debtor && (debtor.id === myPlayerId || (passAndPlay && !debtor.isBot))
    );

    if (isDebtor && debtor) {
      const shortfall = Math.max(0, pendingDebt.amount - debtor.cash);
      const canPay = debtor.cash >= pendingDebt.amount;
      return (
        <div className="mpb-dock">
          {renderAutoPlayBanner()}
          {renderCountdownBar()}
          <div className="mpb-glass-panel mpb-glass-panel--debt">
            <div className="mpb-panel-head">
              <span className="mpb-debt-title">
                <AlertTriangle size={16} strokeWidth={2.7} color="#FFD166" />
                Cần trả <strong className="mp-num">{fmt(pendingDebt.amount)}</strong>
              </span>
              {shortfall > 0 ? (
                <span className="mpb-badge mpb-badge--danger mp-num">
                  Thiếu {fmt(shortfall)}
                </span>
              ) : (
                <span className="mpb-badge mpb-badge--mint">Đủ tiền!</span>
              )}
            </div>
            {pendingDebt.reason && (
              <div className="mpb-debt-reason">
                {passAndPlay ? `${debtor.name}: ` : ''}
                {pendingDebt.reason}
              </div>
            )}

            {confirmBankrupt ? (
              <div className="mpb-btn-row">
                <button
                  type="button"
                  className="mpb-jbtn mpb-jbtn--cream mpb-jbtn--sm"
                  onClick={() => setConfirmBankrupt(false)}
                >
                  Quay lại
                </button>
                <button
                  type="button"
                  className="mpb-jbtn mpb-jbtn--coral mpb-jbtn--sm"
                  style={{ flex: 1.55 }}
                  onClick={() =>
                    onAction(
                      { type: 'DECLARE_BANKRUPTCY' },
                      passAndPlay ? debtor.id : undefined
                    )
                  }
                >
                  <Skull size={14} strokeWidth={2.6} />
                  Chắc chắn phá sản?
                </button>
              </div>
            ) : (
              <div className="mpb-btn-row">
                <button
                  type="button"
                  className="mpb-jbtn mpb-jbtn--gold mpb-jbtn--sm"
                  style={{ flex: 1.15 }}
                  onClick={onOpenPortfolio}
                >
                  <Home size={14} strokeWidth={2.5} />
                  Bán nhà / Rao bán
                </button>
                <button
                  type="button"
                  className="mpb-jbtn mpb-jbtn--mint mpb-jbtn--sm"
                  style={{ flex: 1.05 }}
                  disabled={!canPay}
                  onClick={() =>
                    onAction({ type: 'PAY_DEBT' }, passAndPlay ? debtor.id : undefined)
                  }
                >
                  <Banknote size={14} strokeWidth={2.6} />
                  Trả {fmt(pendingDebt.amount)}
                </button>
                <button
                  type="button"
                  className="mpb-jbtn mpb-jbtn--coral mpb-jbtn--sm"
                  style={{ flex: 0.78 }}
                  onClick={() => setConfirmBankrupt(true)}
                >
                  Phá sản
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="mpb-dock mpb-dock--center">
        {renderAutoPlayBanner()}
        {renderCountdownBar()}
        <div className="mpb-wait-pill">
          {debtor && <MascotAvatar avatar={debtor.avatar} size={32} showRing mood="sad" />}
          <div className="mpb-wait-text">
            <div className="mpb-wait-name">{debtor?.name ?? 'Người chơi'}</div>
            <div className="mpb-wait-status">
              Đang xoay xở trả {fmt(pendingDebt.amount)}...
            </div>
          </div>
        </div>
        {renderEmoteStrip()}
      </div>
    );
  }

  // 3. AIRPORT SELECT (my turn)
  if (
    game.phase === 'airport_select' &&
    isMyTurn &&
    currentPlayer &&
    !currentPlayer.isBot
  ) {
    if (isRolling) {
      return renderAnimatingPill(currentPlayer);
    }
    return (
      <div className="mpb-dock">
        {renderAutoPlayBanner()}
        {renderCountdownBar()}
        <div className="mpb-airport-card">
          <div className="mpb-airport-head">
            <div className="mpb-airport-title">
              <Plane size={16} strokeWidth={2.7} />
              <span>SÂN BAY — Chọn điểm đến!</span>
            </div>
            <button
              type="button"
              className="mpb-airport-roll-btn"
              onClick={() => onAction({ type: 'ROLL_DICE' })}
            >
              <Dices size={13} strokeWidth={2.6} />
              Tung thường
            </button>
          </div>

          <div className="mpb-airport-hint">
            Chạm trực tiếp bất kỳ ô nào trên bàn 3D để bay tới (qua GO +$200)!
          </div>

          <div className="mpb-airport-chips no-scrollbar">
            <button
              type="button"
              className={`mpb-air-chip ${airportFilter === 'unowned' ? 'is-active' : ''}`}
              onClick={() => setAirportFilter('unowned')}
            >
              Ô chưa có chủ
            </button>
            <button
              type="button"
              className="mpb-air-chip mpb-air-chip--gold"
              onClick={() => onAction({ type: 'FLY_TO_TILE', tileIndex: FESTIVAL_INDEX })}
            >
              🏆 Giải Đấu #30
            </button>
            <button
              type="button"
              className="mpb-air-chip mpb-air-chip--mint"
              onClick={() => onAction({ type: 'FLY_TO_TILE', tileIndex: 0 })}
            >
              🏁 GO +$200
            </button>
            <button
              type="button"
              className={`mpb-air-chip ${airportFilter === 'mine' ? 'is-active' : ''}`}
              onClick={() => setAirportFilter('mine')}
            >
              Đất của tôi
            </button>
            <button
              type="button"
              className={`mpb-air-chip ${airportFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setAirportFilter('all')}
            >
              Tất cả
            </button>
          </div>

          <div className="mpb-dest-strip no-scrollbar" aria-label="Danh sách ô bay nhanh">
            {airportDestinations.length === 0 ? (
              <div className="mpb-dest-empty">
                Không có ô phù hợp bộ lọc này — chọn &ldquo;Tất cả&rdquo; hoặc chạm thẳng lên bàn 3D!
              </div>
            ) : (
              airportDestinations.map(({ tile, passesGo, isMine, isUnowned }) => {
                const dot = tile.group ? GROUP_COLORS[tile.group] : '#38BDF8';
                return (
                  <button
                    key={tile.index}
                    type="button"
                    className={`mpb-dest-pill ${isMine ? 'is-mine' : ''}`}
                    onClick={() =>
                      onAction({ type: 'FLY_TO_TILE', tileIndex: tile.index })
                    }
                  >
                    <span className="mpb-dest-top">
                      <span className="mpb-dest-dot" style={{ background: dot }} />
                      <span className="mpb-dest-name">{tile.shortName || tile.name}</span>
                      <span className="mpb-dest-idx mp-num">#{tile.index}</span>
                    </span>
                    <span className="mpb-dest-sub">
                      {isUnowned && typeof tile.price === 'number'
                        ? fmt(tile.price)
                        : isMine
                          ? 'Của bạn'
                          : tile.viLabel || tile.name}
                      {passesGo ? ' • +$200' : ''}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  // 4. FESTIVAL / TOURNAMENT SELECT (my turn)
  if (
    game.phase === 'festival_select' &&
    isMyTurn &&
    currentPlayer &&
    !currentPlayer.isBot
  ) {
    if (isRolling) {
      return renderAnimatingPill(currentPlayer);
    }
    const nextMult = Math.min(5, (game.festivalHostCount ?? 0) + 2);
    return (
      <div className="mpb-dock">
        {renderAutoPlayBanner()}
        {renderCountdownBar()}
        <div className="mpb-festival-card">
          <div className="mpb-festival-head">
            <div className="mpb-festival-title">
              <Trophy size={16} strokeWidth={2.7} />
              <span>TỔ CHỨC GIẢI ĐẤU (×{nextMult})</span>
            </div>
            <button
              type="button"
              className="mpb-festival-skip-btn"
              onClick={() => onAction({ type: 'SKIP_FESTIVAL' })}
            >
              Để sau
            </button>
          </div>

          <div className="mpb-festival-hint">
            Chọn 1 ô đất của bạn (chạm trên bàn 3D hoặc chọn nhanh) để tăng tiền thuê ×{nextMult}!
          </div>

          <div className="mpb-dest-strip no-scrollbar" aria-label="Ô đất của bạn">
            {festivalCandidates.map(({ tile, houses, baseRent, boostedRent, currentlyHosted }) => {
              const dot = tile.group ? GROUP_COLORS[tile.group] : '#F59E0B';
              return (
                <button
                  key={tile.index}
                  type="button"
                  className={`mpb-fest-pill ${currentlyHosted ? 'is-hosted' : ''}`}
                  onClick={() =>
                    onAction({ type: 'SELECT_FESTIVAL_TILE', tileIndex: tile.index })
                  }
                >
                  <span className="mpb-dest-top">
                    <span className="mpb-dest-dot" style={{ background: dot }} />
                    <span className="mpb-dest-name">{tile.shortName || tile.name}</span>
                    {houses > 0 && (
                      <span className="mpb-fest-houses">
                        {houses === 5 ? '🏨' : `🏠${houses}`}
                      </span>
                    )}
                  </span>
                  <span className="mpb-fest-jump mp-num">
                    <span>{fmt(baseRent)}</span>
                    <ArrowRight size={11} strokeWidth={3} />
                    <strong>{fmt(boostedRent)}</strong>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 5. HOUSE UPGRADE PROMPT (my turn — landed on own property!)
  if (
    game.phase === 'upgrade_prompt' &&
    isMyTurn &&
    currentPlayer &&
    !currentPlayer.isBot
  ) {
    if (isRolling) {
      return renderAnimatingPill(currentPlayer);
    }
    const tileIdx = game.pendingUpgradeTile ?? currentPlayer.position;
    const tile = TILES[tileIdx];
    const prop = tile ? game.properties[tile.index] : undefined;
    if (tile && tile.type === 'property' && prop) {
      const houses = prop.houses ?? 0;
      const nextHouses = Math.min(5, houses + 1) as 0 | 1 | 2 | 3 | 4 | 5;
      const curHouses = Math.max(0, Math.min(5, houses)) as 0 | 1 | 2 | 3 | 4 | 5;
      const houseCost = tile.houseCost ?? 0;
      const swatch = tile.group ? GROUP_COLORS[tile.group] : '#D97706';
      const isLightHeader = Boolean(tile.group && LIGHT_HEADER_GROUPS.has(tile.group));
      const festivalMult =
        game.festival && game.festival.tileIndex === tile.index
          ? game.festival.multiplier
          : 1;
      const currentRent = getEffectiveRent(game, tile.index);
      const nextRent = (tile.rents?.[nextHouses] ?? 0) * festivalMult;
      const buildCheck = canBuildOn(game, currentPlayer.id, tile.index);
      const shortfall = Math.max(0, houseCost - currentPlayer.cash);
      const ownerHex = getRingColor(currentPlayer.avatar.ringColor).hex;

      return (
        <div className="mpb-dock">
          {renderAutoPlayBanner()}
          {renderCountdownBar()}
          <div className="mpb-buy-pop mpb-upgrade-pop">
            <button
              type="button"
              className={`mpb-buy-header ${isLightHeader ? 'is-light' : ''}`}
              style={{ '--mpb-swatch': swatch } as CSSProperties}
              onClick={() => onInspectTile(tile.index)}
              aria-label={`Xem chi tiết ${tile.name}`}
            >
              <span className="mpb-buy-header-text">
                <span className="mpb-buy-name">NÂNG CẤP NHÀ • {tile.name}</span>
              </span>
              <span className="mpb-buy-info-btn" aria-hidden="true">
                <Info size={14} strokeWidth={2.7} />
              </span>
            </button>

            <div className="mpb-buy-body">
              <div className="mpb-upgrade-compare">
                <div className="mpb-upgrade-stage">
                  <div className="mpb-upgrade-stage-lbl">{getTierLabel(curHouses)}</div>
                  <div className="mpb-upgrade-stage-icon">
                    <TierHouseIcon level={curHouses} ownerHex={ownerHex} />
                  </div>
                  <div className="mpb-upgrade-stage-rent mp-num">{fmt(currentRent)}</div>
                </div>

                <div className="mpb-upgrade-arrow" aria-hidden="true">
                  <ArrowRight size={20} strokeWidth={3} />
                </div>

                <div className="mpb-upgrade-stage is-next">
                  <div className="mpb-upgrade-stage-lbl">{getTierLabel(nextHouses)}</div>
                  <div className="mpb-upgrade-stage-icon">
                    <TierHouseIcon level={nextHouses} ownerHex={ownerHex} />
                  </div>
                  <div className="mpb-upgrade-stage-rent mp-num">
                    {fmt(nextRent)}
                    {festivalMult > 1 && (
                      <span className="mpb-upgrade-fest-tag">🏆×{festivalMult}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="mpb-buy-meta-row">
                <span className="mpb-buy-meta-chip">
                  Kho NH: <strong className="mp-num">🏠{game.bankHouses} 🏨{game.bankHotels}</strong>
                </span>
                <span className="mpb-buy-meta-chip">
                  Chi phí: <strong className="mp-num">{fmt(houseCost)}</strong>
                </span>
                <span className="mpb-buy-meta-chip">
                  Tăng thêm: <strong className="mp-num">+{fmt(Math.max(0, nextRent - currentRent))}</strong>
                </span>
              </div>

              <div className="mpb-buy-actions">
                <button
                  type="button"
                  className="mpb-jbtn mpb-jbtn--gold mpb-jbtn--lg"
                  style={{ flex: 1.45 }}
                  disabled={!buildCheck.ok}
                  title={buildCheck.reason}
                  onClick={() => onAction({ type: 'UPGRADE_PROPERTY' })}
                >
                  <Hammer size={17} strokeWidth={2.7} />
                  <span>NÂNG CẤP {fmt(houseCost)}</span>
                </button>
                <button
                  type="button"
                  className="mpb-jbtn mpb-jbtn--cream mpb-jbtn--lg"
                  style={{ flex: 0.85 }}
                  onClick={() => onAction({ type: 'SKIP_UPGRADE' })}
                >
                  <span>Để sau</span>
                </button>
              </div>

              {!buildCheck.ok && (
                <div className="mpb-hint-inline">
                  {shortfall > 0
                    ? `Thiếu ${fmt(shortfall)} để nâng cấp — nhấn "Để sau" hoặc bán tài sản!`
                    : buildCheck.reason}
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }
  }

  // 6. PRE-ROLL (my turn)
  if (game.phase === 'pre_roll' && isMyTurn && currentPlayer && !currentPlayer.isBot) {
    if (currentPlayer.inJail) {
      const jailCardsCount = currentPlayer.jailCards?.length ?? 0;
      const hasJailCard = jailCardsCount > 0;
      const canPayFine = currentPlayer.cash >= JAIL_FINE;
      const jailAttempt = Math.min(3, (currentPlayer.jailTurns ?? 0) + 1);
      return (
        <div className="mpb-dock">
          {renderAutoPlayBanner()}
          {renderCountdownBar()}
          <div className="mpb-prison-card">
            <div className="mpb-prison-hazard">
              <span>🚔 TRẠI GIAM • Lượt {jailAttempt}/3</span>
              <span className="mpb-prison-siren-dots" aria-hidden="true">
                <i className="is-red" />
                <i className="is-blue" />
              </span>
            </div>

            <div className="mpb-prison-body">
              <div className="mpb-prison-mugshot">
                <MascotAvatar avatar={currentPlayer.avatar} size={46} showRing mood="jail" />
                <div className="mpb-mugshot-bars" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
              </div>

              <div className="mpb-prison-info">
                <div className="mpb-prison-name">{currentPlayer.name} đang bị giam</div>
                <div className="mpb-prison-desc">
                  {hasJailCard
                    ? `Dùng 1 Thẻ Miễn Tù để ra tù ngay (còn ${jailCardsCount} thẻ), tung đôi, hoặc bảo lãnh ${fmt(JAIL_FINE)}.`
                    : jailAttempt >= 3
                      ? `Lượt cuối! Tung đôi hoặc đóng ${fmt(JAIL_FINE)} để ra tù.`
                      : `Tung đôi để thoát miễn phí, hoặc đóng bảo lãnh ${fmt(JAIL_FINE)}.`}
                </div>
              </div>
            </div>

            <div className="mpb-prison-actions">
              <button
                type="button"
                className="mpb-jbtn mpb-jbtn--coral mpb-jbtn--sm"
                style={{ flex: hasJailCard ? 0.88 : 0.96 }}
                disabled={isRolling}
                onClick={() => onAction({ type: 'ROLL_DICE' })}
              >
                <Dices size={14} strokeWidth={2.7} />
                <span>{isRolling ? 'Tung...' : 'Tung Đôi'}</span>
              </button>

              <button
                type="button"
                className="mpb-jbtn mpb-jbtn--gold mpb-jbtn--sm"
                style={{ flex: hasJailCard ? 1.02 : 1.08 }}
                disabled={!canPayFine || isRolling}
                onClick={() => onAction({ type: 'PAY_JAIL_FINE' })}
              >
                <Banknote size={14} strokeWidth={2.6} />
                <span>Bảo lãnh {fmt(JAIL_FINE)}</span>
              </button>

              {hasJailCard && (
                <button
                  type="button"
                  className="mpb-jbtn mpb-jbtn--mint mpb-jbtn--sm"
                  style={{ flex: 1.24 }}
                  disabled={isRolling}
                  onClick={() => onAction({ type: 'USE_JAIL_CARD' })}
                >
                  <KeyRound size={13} strokeWidth={2.6} />
                  <span>
                    {jailCardsCount > 1 ? `Thẻ Miễn Tù (${jailCardsCount})` : 'Thẻ Miễn Tù (-1)'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="mpb-dock mpb-dock--center">
        {renderAutoPlayBanner()}
        {renderCountdownBar()}
        <div className="mpb-orb-wrap">
          <button
            type="button"
            className={`mpb-roll-orb mpb-roll-orb--ruby ${isRolling ? 'is-rolling' : ''}`}
            disabled={isRolling}
            onClick={() => onAction({ type: 'ROLL_DICE' })}
            aria-label="Tung xúc xắc"
          >
            <span className="mpb-roll-orb-halo" aria-hidden="true" />
            <span className="mpb-roll-orb-gloss" aria-hidden="true" />
            <span className="mpb-roll-orb-text">{isRolling ? '•••' : 'ĐỔ'}</span>
          </button>
          <span className={`mpb-orb-caption ${game.doublesCount > 0 ? 'is-gold' : ''}`}>
            {isRolling
              ? 'ĐANG TUNG...'
              : game.doublesCount > 0
                ? `ĐÔI ×${game.doublesCount}`
                : 'TUNG XÚC XẮC'}
          </span>
        </div>
      </div>
    );
  }

  // 7. BUY OR AUCTION (my turn)
  if (
    game.phase === 'buy_or_auction' &&
    isMyTurn &&
    currentPlayer &&
    !currentPlayer.isBot
  ) {
    if (isRolling) {
      return renderAnimatingPill(currentPlayer);
    }
    const tile = TILES[game.pendingBuyTile ?? currentPlayer.position];
    if (tile) {
      return (
        <div className="mpb-dock">
          {renderAutoPlayBanner()}
          {renderCountdownBar()}
          <BuyPopupCard
            tile={tile}
            cash={currentPlayer.cash}
            onInspect={() => onInspectTile(tile.index)}
            onBuy={() => onAction({ type: 'BUY_PROPERTY' })}
            onAuction={() => onAction({ type: 'DECLINE_PROPERTY' })}
          />
        </div>
      );
    }
  }

  // 8. UTILITY ROLL (my turn)
  if (
    game.phase === 'utility_roll' &&
    isMyTurn &&
    currentPlayer &&
    !currentPlayer.isBot
  ) {
    if (isRolling) {
      return renderAnimatingPill(currentPlayer);
    }
    return (
      <div className="mpb-dock mpb-dock--center">
        {renderAutoPlayBanner()}
        {renderCountdownBar()}
        <div className="mpb-status-tag mpb-status-tag--gold">
          <Zap size={12} strokeWidth={2.7} />
          TÍNH TIỀN THUÊ 10×
        </div>
        <div className="mpb-orb-wrap">
          <button
            type="button"
            className={`mpb-roll-orb mpb-roll-orb--gold ${isRolling ? 'is-rolling' : ''}`}
            disabled={isRolling}
            onClick={() => onAction({ type: 'ROLL_UTILITY' })}
            aria-label="Đổ xúc xắc nhân 10"
          >
            <span className="mpb-roll-orb-halo" aria-hidden="true" />
            <span className="mpb-roll-orb-gloss" aria-hidden="true" />
            <span className="mpb-roll-orb-text mpb-roll-orb-text--sm">
              {isRolling ? '•••' : 'ĐỔ 10×'}
            </span>
          </button>
          <span className="mpb-orb-caption is-gold">
            {isRolling ? 'ĐANG TUNG...' : 'TUNG XÚC XẮC'}
          </span>
        </div>
      </div>
    );
  }

  // 9. POST-ROLL (my turn)
  if (game.phase === 'post_roll' && isMyTurn && currentPlayer && !currentPlayer.isBot) {
    if (isRolling) {
      return renderAnimatingPill(currentPlayer);
    }
    const canAgain = Boolean(game.canRollAgain);
    return (
      <div className="mpb-dock mpb-dock--center">
        {renderAutoPlayBanner()}
        {renderCountdownBar()}
        {canAgain && (
          <div className="mpb-status-tag mpb-status-tag--gold">
            <Sparkles size={12} strokeWidth={2.7} />
            ĐÔI! THÊM LƯỢT!
          </div>
        )}
        <div className="mpb-post-row">
          <button
            type="button"
            className="mpb-jbtn mpb-jbtn--teal mpb-jbtn--gem"
            onClick={onOpenPortfolio}
          >
            <Building2 size={15} strokeWidth={2.5} />
            <span>Xây nhà</span>
          </button>

          {canAgain ? (
            <button
              type="button"
              className={`mpb-roll-orb mpb-roll-orb--gold mpb-roll-orb--again ${
                isRolling ? 'is-rolling' : ''
              }`}
              disabled={isRolling}
              onClick={() => onAction({ type: 'ROLL_DICE' })}
              aria-label="Đổ tiếp lượt đôi"
            >
              <span className="mpb-roll-orb-halo" aria-hidden="true" />
              <span className="mpb-roll-orb-gloss" aria-hidden="true" />
              <span className="mpb-roll-orb-text mpb-roll-orb-text--xs">
                {isRolling ? '•••' : 'ĐỔ TIẾP'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="mpb-jbtn mpb-jbtn--mint mpb-jbtn--end"
              onClick={() => onAction({ type: 'END_TURN' })}
            >
              <CheckCircle2 size={18} strokeWidth={2.7} />
              <span className="mpb-end-label">
                <strong>XONG LƯỢT</strong>
              </span>
            </button>
          )}

          <button
            type="button"
            className="mpb-jbtn mpb-jbtn--teal mpb-jbtn--gem"
            onClick={onOpenTrade}
          >
            <ArrowLeftRight size={15} strokeWidth={2.5} />
            <span>Giao dịch</span>
          </button>
        </div>
      </div>
    );
  }

  // 10. WAITING / CARD REVEAL / BOT TURN
  return (
    <div className="mpb-dock mpb-dock--center">
      {renderAutoPlayBanner()}
      {renderCountdownBar()}
      <div className="mpb-wait-pill">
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
            {currentPlayer?.isBot ? <span className="mpb-bot-chip">BOT</span> : null}
            {!currentPlayer?.isBot && currentPlayer?.autoPlay ? (
              <span className="mpb-bot-chip mpb-bot-chip--auto">AUTO</span>
            ) : null}
          </div>
          <div className="mpb-wait-status">
            {isRolling ? animStatusText : getWaitingMessage(game, currentPlayer)}
          </div>
        </div>
      </div>
      {renderEmoteStrip()}
    </div>
  );
}

export default ActionDock;
