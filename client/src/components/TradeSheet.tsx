import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { AlertTriangle, ArrowLeftRight, Check, Inbox, Plus, Send, Tag, X } from 'lucide-react';
import type { GameAction, GameState, PlayerState } from '@shared/types';
import { GROUP_COLORS, GROUP_TILES, TILES } from '@shared/boardData.js';
import { getRingColor } from '@shared/cosmetics.js';
import { MascotAvatar } from './MascotAvatar';
import { soundEngine } from '../audio/soundEngine';

export interface TradeSheetProps {
  open: boolean;
  game: GameState;
  myPlayerId: string;
  onClose: () => void;
  onOpenSellOffer: (tileIndex?: number) => void;
  onAction: (action: GameAction, actingPlayerId?: string) => void;
}

function fmt(amount: number): string {
  return Math.round(amount).toLocaleString('en-US');
}

function getHousesLabel(houses: number): string {
  if (houses === 5) return '1 Khách sạn';
  if (houses > 0) return `${houses} Nhà`;
  return 'Đất nền';
}

function getTradableTiles(game: GameState, playerId: string): number[] {
  const result: number[] = [];
  for (let i = 0; i < TILES.length; i++) {
    const prop = game.properties[i];
    if (!prop || prop.ownerId !== playerId) continue;
    const tile = TILES[i];
    if (tile.group && tile.type === 'property') {
      const groupIndices = GROUP_TILES[tile.group];
      const hasBuildings = groupIndices.some((gi) => (game.properties[gi]?.houses ?? 0) > 0);
      if (hasBuildings) continue;
    }
    result.push(i);
  }
  return result;
}

export function TradeSheet({
  open,
  game,
  myPlayerId,
  onClose,
  onOpenSellOffer,
  onAction,
}: TradeSheetProps) {
  const me = game.players.find((p) => p.id === myPlayerId) ?? null;
  const targets = useMemo(
    () => game.players.filter((p) => p.id !== myPlayerId && !p.bankrupt),
    [game.players, myPlayerId]
  );
  const pendingTrades = useMemo(() => game.trades ?? [], [game.trades]);
  const saleOffers = useMemo(() => game.saleOffers ?? [], [game.saleOffers]);

  const incomingTradesCount = useMemo(
    () => pendingTrades.filter((t) => t.toId === myPlayerId).length,
    [pendingTrades, myPlayerId]
  );
  const incomingSalesCount = useMemo(
    () =>
      saleOffers.filter(
        (o) =>
          o.sellerId !== myPlayerId &&
          (o.buyerId === 'all' || o.buyerId === myPlayerId) &&
          !(o.declinedBy ?? []).includes(myPlayerId)
      ).length,
    [saleOffers, myPlayerId]
  );

  const hasOwnedTile = useMemo(() => {
    if (!me) return false;
    return Object.values(game.properties).some((prop) => prop?.ownerId === me.id);
  }, [game.properties, me]);

  const [tab, setTab] = useState<'create' | 'pending' | 'sales'>('create');
  const [targetId, setTargetId] = useState<string>('');
  const [offerCash, setOfferCash] = useState(0);
  const [requestCash, setRequestCash] = useState(0);
  const [offerProps, setOfferProps] = useState<number[]>([]);
  const [requestProps, setRequestProps] = useState<number[]>([]);
  const [offerJail, setOfferJail] = useState(0);
  const [requestJail, setRequestJail] = useState(0);

  useEffect(() => {
    if (!open) return;
    if (incomingSalesCount > 0 && incomingTradesCount === 0) {
      setTab('sales');
    } else if (incomingTradesCount > 0) {
      setTab('pending');
    }
    if (targets.length > 0 && !targets.some((t) => t.id === targetId)) {
      setTargetId(targets[0].id);
      setRequestProps([]);
      setRequestCash(0);
      setRequestJail(0);
    }
  }, [open, incomingTradesCount, incomingSalesCount, targets, targetId]);

  const target: PlayerState | null = targets.find((t) => t.id === targetId) ?? targets[0] ?? null;

  const myTiles = useMemo(() => (me ? getTradableTiles(game, me.id) : []), [game, me]);
  const myOwnedCount = useMemo(() => {
    if (!me) return 0;
    let count = 0;
    for (let i = 0; i < TILES.length; i++) {
      if (game.properties[i]?.ownerId === me.id) count += 1;
    }
    return count;
  }, [game.properties, me]);
  const myBuiltExcludedCount = Math.max(0, myOwnedCount - myTiles.length);
  const targetTiles = useMemo(
    () => (target ? getTradableTiles(game, target.id) : []),
    [game, target]
  );

  const sortedSaleOffers = useMemo(() => {
    return [...saleOffers].sort((a, b) => {
      const aInc =
        a.sellerId !== myPlayerId &&
        (a.buyerId === 'all' || a.buyerId === myPlayerId) &&
        !(a.declinedBy ?? []).includes(myPlayerId)
          ? 0
          : a.sellerId === myPlayerId
            ? 1
            : 2;
      const bInc =
        b.sellerId !== myPlayerId &&
        (b.buyerId === 'all' || b.buyerId === myPlayerId) &&
        !(b.declinedBy ?? []).includes(myPlayerId)
          ? 0
          : b.sellerId === myPlayerId
            ? 1
            : 2;
      if (aInc !== bInc) return aInc - bInc;
      return b.createdAt - a.createdAt;
    });
  }, [saleOffers, myPlayerId]);

  if (!open) return null;

  const toggleItem = (list: number[], val: number, setter: (next: number[]) => void) => {
    soundEngine.play('click');
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const myJailMax = me?.jailCards?.length ?? 0;
  const targetJailMax = target?.jailCards?.length ?? 0;
  const clampedOfferCash = Math.max(0, Math.min(me?.cash ?? 0, Math.floor(offerCash || 0)));
  const clampedRequestCash = Math.max(0, Math.min(target?.cash ?? 0, Math.floor(requestCash || 0)));

  const hasOffer = offerProps.length > 0 || clampedOfferCash > 0 || offerJail > 0;
  const hasRequest = requestProps.length > 0 || clampedRequestCash > 0 || requestJail > 0;
  const tradeBlockedPhase = game.phase === 'auction' || game.phase === 'finished';
  const canSubmit = Boolean(
    me && !me.bankrupt && target && !tradeBlockedPhase && (hasOffer || hasRequest)
  );

  const resetDraft = () => {
    setOfferCash(0);
    setRequestCash(0);
    setOfferProps([]);
    setRequestProps([]);
    setOfferJail(0);
    setRequestJail(0);
  };

  const handleSubmit = () => {
    if (!canSubmit || !target) return;
    onAction(
      {
        type: 'PROPOSE_TRADE',
        toId: target.id,
        offerCash: clampedOfferCash,
        requestCash: clampedRequestCash,
        offerTiles: offerProps,
        requestTiles: requestProps,
        offerJailCards: offerJail,
        requestJailCards: requestJail,
      },
      myPlayerId
    );
    resetDraft();
    setTab('pending');
  };

  const getPlayer = (id: string) => game.players.find((p) => p.id === id);

  const formatSideSummary = (cash: number, jail: number, tiles: number[]): string => {
    const parts: string[] = [];
    if (cash > 0) parts.push(`$${fmt(cash)}`);
    if (jail > 0) parts.push(`🎟️ ${jail} thẻ`);
    for (const idx of tiles) {
      const t = TILES[idx];
      if (t) parts.push(t.shortName);
    }
    return parts.length > 0 ? parts.join(' + ') : 'Không có';
  };

  return (
    <div className="mp-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div className="mp-sheet mp-sheet--tall" onClick={(e) => e.stopPropagation()}>
        <div className="mp-sheet-handle" />
        <div className="mp-sheet-head">
          <h3 className="mp-sheet-title">Giao dịch &amp; Rao bán</h3>
          <button type="button" className="mp-close-btn" onClick={onClose} aria-label="Đóng">
            <X size={16} strokeWidth={2.8} />
          </button>
        </div>

        <div className="mp-tabs">
          <button
            type="button"
            className={`mp-tab ${tab === 'create' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.play('click');
              setTab('create');
            }}
          >
            <ArrowLeftRight size={13} />
            Trao đổi
          </button>
          <button
            type="button"
            className={`mp-tab ${tab === 'pending' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.play('click');
              setTab('pending');
            }}
          >
            <Inbox size={13} />
            Đang chờ ({pendingTrades.length})
          </button>
          <button
            type="button"
            className={`mp-tab ${tab === 'sales' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.play('click');
              setTab('sales');
            }}
          >
            <Tag size={13} />
            Rao bán ({saleOffers.length})
          </button>
        </div>

        <div className="mp-sheet-body">
          {tab === 'create' ? (
            !me || me.bankrupt ? (
              <div className="mp-empty">Bạn đã phá sản nên không thể tạo giao dịch.</div>
            ) : targets.length === 0 ? (
              <div className="mp-empty">Không còn người chơi nào khác để giao dịch.</div>
            ) : (
              <>
                {tradeBlockedPhase && (
                  <div className="mp-warn-box">
                    <AlertTriangle size={15} />
                    Tạm khóa giao dịch trong lúc đấu giá hoặc khi trận đã kết thúc.
                  </div>
                )}

                <div>
                  <div className="mp-rule-row__desc" style={{ marginBottom: 5 }}>
                    Chọn người muốn trao đổi:
                  </div>
                  <div className="mp-player-pills no-scrollbar">
                    {targets.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`mp-ppill ${target?.id === p.id ? 'is-active' : ''}`}
                        onClick={() => {
                          soundEngine.play('click');
                          setTargetId(p.id);
                          setRequestProps([]);
                          setRequestCash(0);
                          setRequestJail(0);
                        }}
                      >
                        <MascotAvatar avatar={p.avatar} size={22} showRing />
                        <span>{p.name}</span>
                        <span className="mp-num" style={{ color: '#0F6B38', fontSize: 11 }}>
                          ${fmt(p.cash)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Offer */}
                <section className="mp-trade-box">
                  <div className="mp-trade-box__head">
                    <span>Bạn đưa ({me.name})</span>
                    <span className="mp-num" style={{ color: '#0F6B38' }}>
                      Có ${fmt(me.cash)}
                    </span>
                  </div>
                  <div className="mp-cash-row">
                    <span style={{ fontWeight: 900 }}>$</span>
                    <input
                      type="number"
                      min={0}
                      max={me.cash}
                      className="mp-cash-input mp-num"
                      value={offerCash === 0 ? '' : offerCash}
                      placeholder="0"
                      onChange={(e) =>
                        setOfferCash(Math.max(0, Math.min(me.cash, Number(e.target.value) || 0)))
                      }
                    />
                    <button
                      type="button"
                      className="mp-mini-btn"
                      onClick={() => setOfferCash((v) => Math.min(me.cash, v + 50))}
                    >
                      +$50
                    </button>
                    <button
                      type="button"
                      className="mp-mini-btn"
                      onClick={() => setOfferCash((v) => Math.min(me.cash, v + 100))}
                    >
                      +$100
                    </button>
                    <button
                      type="button"
                      className="mp-mini-btn"
                      onClick={() => setOfferCash((v) => Math.min(me.cash, v + 200))}
                    >
                      +$200
                    </button>
                    {offerCash > 0 && (
                      <button type="button" className="mp-mini-btn" onClick={() => setOfferCash(0)}>
                        0
                      </button>
                    )}
                  </div>
                  {myJailMax > 0 && (
                    <button
                      type="button"
                      className={`mp-prop-chip ${offerJail > 0 ? 'is-picked' : ''}`}
                      style={{ alignSelf: 'flex-start' }}
                      onClick={() => setOfferJail((v) => (v + 1) % (myJailMax + 1))}
                    >
                      🎟️ Thẻ Miễn Tù ({offerJail}/{myJailMax})
                    </button>
                  )}
                  <div className="mp-chip-list">
                    {myTiles.length === 0 ? (
                      <span className="mp-rule-row__desc">
                        Không có ô đất chưa xây nhà để trao đổi.
                      </span>
                    ) : (
                      myTiles.map((idx) => {
                        const tile = TILES[idx];
                        return (
                          <button
                            key={idx}
                            type="button"
                            className={`mp-prop-chip ${offerProps.includes(idx) ? 'is-picked' : ''}`}
                            onClick={() => toggleItem(offerProps, idx, setOfferProps)}
                          >
                            <span
                              className="mp-gdot"
                              style={{ background: tile.group ? GROUP_COLORS[tile.group] : '#aaa' }}
                            />
                            <span>{tile.shortName}</span>
                            {typeof tile.price === 'number' && (
                              <span className="mp-prop-chip__price mp-num">
                                ${fmt(tile.price)}
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                  {myBuiltExcludedCount > 0 && (
                    <button
                      type="button"
                      className="mp-trade-built-hint"
                      onClick={() => {
                        soundEngine.play('click');
                        setTab('sales');
                      }}
                    >
                      <Tag size={12} strokeWidth={2.7} />
                      <span>Có {myBuiltExcludedCount} ô đã xây nhà → Sang tab Rao bán</span>
                    </button>
                  )}
                </section>

                {/* Request */}
                {target && (
                  <section className="mp-trade-box mp-trade-box--want">
                    <div className="mp-trade-box__head">
                      <span>Bạn muốn ({target.name})</span>
                      <span className="mp-num" style={{ color: '#0F6B38' }}>
                        Có ${fmt(target.cash)}
                      </span>
                    </div>
                    <div className="mp-cash-row">
                      <span style={{ fontWeight: 900 }}>$</span>
                      <input
                        type="number"
                        min={0}
                        max={target.cash}
                        className="mp-cash-input mp-num"
                        value={requestCash === 0 ? '' : requestCash}
                        placeholder="0"
                        onChange={(e) =>
                          setRequestCash(
                            Math.max(0, Math.min(target.cash, Number(e.target.value) || 0))
                          )
                        }
                      />
                      <button
                        type="button"
                        className="mp-mini-btn"
                        onClick={() => setRequestCash((v) => Math.min(target.cash, v + 50))}
                      >
                        +$50
                      </button>
                      <button
                        type="button"
                        className="mp-mini-btn"
                        onClick={() => setRequestCash((v) => Math.min(target.cash, v + 100))}
                      >
                        +$100
                      </button>
                      <button
                        type="button"
                        className="mp-mini-btn"
                        onClick={() => setRequestCash((v) => Math.min(target.cash, v + 200))}
                      >
                        +$200
                      </button>
                      {requestCash > 0 && (
                        <button
                          type="button"
                          className="mp-mini-btn"
                          onClick={() => setRequestCash(0)}
                        >
                          0
                        </button>
                      )}
                    </div>
                    {targetJailMax > 0 && (
                      <button
                        type="button"
                        className={`mp-prop-chip mp-prop-chip--want ${requestJail > 0 ? 'is-picked' : ''}`}
                        style={{ alignSelf: 'flex-start' }}
                        onClick={() => setRequestJail((v) => (v + 1) % (targetJailMax + 1))}
                      >
                        🎟️ Thẻ Miễn Tù ({requestJail}/{targetJailMax})
                      </button>
                    )}
                    <div className="mp-chip-list">
                      {targetTiles.length === 0 ? (
                        <span className="mp-rule-row__desc">
                          {target.name} chưa có ô đất chưa xây nhà nào.
                        </span>
                      ) : (
                        targetTiles.map((idx) => {
                          const tile = TILES[idx];
                          return (
                            <button
                              key={idx}
                              type="button"
                              className={`mp-prop-chip mp-prop-chip--want ${
                                requestProps.includes(idx) ? 'is-picked' : ''
                              }`}
                              onClick={() => toggleItem(requestProps, idx, setRequestProps)}
                            >
                              <span
                                className="mp-gdot"
                                style={{
                                  background: tile.group ? GROUP_COLORS[tile.group] : '#aaa',
                                }}
                              />
                              <span>{tile.shortName}</span>
                              {typeof tile.price === 'number' && (
                                <span className="mp-prop-chip__price mp-num">
                                  ${fmt(tile.price)}
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </section>
                )}

                {(hasOffer || hasRequest) && target && (
                  <div className="mp-trade-preview" role="region" aria-label="Tóm tắt trao đổi">
                    <div className="mp-trade-preview__title">
                      <span>Tóm tắt trao đổi</span>
                      <span>với {target.name}</span>
                    </div>
                    <div className="mp-trade-preview__grid">
                      <div className="mp-trade-preview__side">
                        <div className="mp-trade-preview__label">Bạn đưa:</div>
                        <div className="mp-num">
                          {formatSideSummary(clampedOfferCash, offerJail, offerProps)}
                        </div>
                      </div>
                      <span className="mp-trade-preview__swap" aria-hidden="true">
                        <ArrowLeftRight size={12} strokeWidth={2.8} />
                      </span>
                      <div className="mp-trade-preview__side">
                        <div className="mp-trade-preview__label">Bạn nhận:</div>
                        <div className="mp-num">
                          {formatSideSummary(clampedRequestCash, requestJail, requestProps)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className="btn btn-primary mp-btn-lg"
                  disabled={!canSubmit}
                  onClick={handleSubmit}
                >
                  <Send size={16} />
                  Gửi lời mời giao dịch
                </button>
              </>
            )
          ) : tab === 'pending' ? (
            pendingTrades.length === 0 ? (
              <div className="mp-empty">Hiện không có lời mời giao dịch nào đang chờ.</div>
            ) : (
              pendingTrades.map((trade) => {
                const fromP = getPlayer(trade.fromId);
                const toP = getPlayer(trade.toId);
                const isIncoming = trade.toId === myPlayerId;
                const isOutgoing = trade.fromId === myPlayerId;
                return (
                  <article key={trade.id} className="mp-trade-card">
                    <div className="mp-trade-box__head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        {fromP && <MascotAvatar avatar={fromP.avatar} size={22} showRing />}
                        {fromP?.name ?? 'Người chơi'} → {toP?.name ?? 'Người chơi'}
                      </span>
                      <span className="mp-badge mp-badge--host">
                        {isIncoming ? 'Gửi cho bạn' : isOutgoing ? 'Bạn đã gửi' : 'Đang chờ'}
                      </span>
                    </div>

                    <div className="mp-trade-cols">
                      <div className="mp-trade-col">
                        <div className="mp-trade-col__title">{fromP?.name} đưa:</div>
                        {trade.offerCash > 0 && (
                          <strong className="mp-num" style={{ color: '#0F6B38' }}>
                            💵 ${fmt(trade.offerCash)}
                          </strong>
                        )}
                        {trade.offerJailCards > 0 && (
                          <span>🎟️ {trade.offerJailCards} thẻ Miễn Tù</span>
                        )}
                        {trade.offerTiles.map((idx) => (
                          <span
                            key={idx}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <span
                              className="mp-gdot"
                              style={{
                                background: TILES[idx]?.group
                                  ? GROUP_COLORS[TILES[idx].group!]
                                  : '#aaa',
                              }}
                            />
                            {TILES[idx]?.shortName}
                          </span>
                        ))}
                        {trade.offerCash === 0 &&
                          trade.offerJailCards === 0 &&
                          trade.offerTiles.length === 0 && <span>—</span>}
                      </div>

                      <div className="mp-trade-col">
                        <div className="mp-trade-col__title">{toP?.name} đưa:</div>
                        {trade.requestCash > 0 && (
                          <strong className="mp-num" style={{ color: '#0F6B38' }}>
                            💵 ${fmt(trade.requestCash)}
                          </strong>
                        )}
                        {trade.requestJailCards > 0 && (
                          <span>🎟️ {trade.requestJailCards} thẻ Miễn Tù</span>
                        )}
                        {trade.requestTiles.map((idx) => (
                          <span
                            key={idx}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <span
                              className="mp-gdot"
                              style={{
                                background: TILES[idx]?.group
                                  ? GROUP_COLORS[TILES[idx].group!]
                                  : '#aaa',
                              }}
                            />
                            {TILES[idx]?.shortName}
                          </span>
                        ))}
                        {trade.requestCash === 0 &&
                          trade.requestJailCards === 0 &&
                          trade.requestTiles.length === 0 && <span>—</span>}
                      </div>
                    </div>

                    {isIncoming && (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-cream"
                          style={{ flex: 1, padding: '8px', fontSize: 13 }}
                          onClick={() => {
                            soundEngine.play('click');
                            onAction(
                              { type: 'RESPOND_TRADE', tradeId: trade.id, accept: false },
                              myPlayerId
                            );
                          }}
                        >
                          Từ chối
                        </button>
                        <button
                          type="button"
                          className="btn btn-mint"
                          style={{
                            flex: 1,
                            padding: '8px',
                            fontSize: 13,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 4,
                          }}
                          onClick={() => {
                            onAction(
                              { type: 'RESPOND_TRADE', tradeId: trade.id, accept: true },
                              myPlayerId
                            );
                          }}
                        >
                          <Check size={14} strokeWidth={3} />
                          Chấp nhận
                        </button>
                      </div>
                    )}

                    {isOutgoing && (
                      <button
                        type="button"
                        className="btn btn-cream"
                        style={{ width: '100%', padding: '7px', fontSize: 12.5 }}
                        onClick={() => {
                          soundEngine.play('click');
                          onAction({ type: 'CANCEL_TRADE', tradeId: trade.id }, myPlayerId);
                        }}
                      >
                        Hủy đề nghị
                      </button>
                    )}
                  </article>
                );
              })
            )
          ) : (
            /* 3rd Tab: Direct Property Sale Offers (Rao bán) */
            <>
              {me && !me.bankrupt && hasOwnedTile && !tradeBlockedPhase && (
                <button
                  type="button"
                  className="btn btn-gold"
                  style={{ width: '100%', padding: '9px 14px', fontSize: 13.5 }}
                  onClick={() => {
                    soundEngine.play('click');
                    onOpenSellOffer();
                  }}
                >
                  <Plus size={15} strokeWidth={2.8} />
                  Rao bán tài sản
                </button>
              )}

              {sortedSaleOffers.length === 0 ? (
                <div className="mp-empty">
                  Chưa có tin rao bán tài sản nào. Bạn có thể rao bán bất kỳ ô đất nào (kể cả đã xây
                  nhà/khách sạn) với giá tự chọn!
                </div>
              ) : (
                sortedSaleOffers.map((offer) => {
                  const seller = getPlayer(offer.sellerId);
                  const sellerHex = seller ? getRingColor(seller.avatar.ringColor).hex : '#21bf60';
                  const targetBuyer =
                    offer.buyerId === 'all' ? null : getPlayer(offer.buyerId) ?? null;
                  const tile = TILES[offer.tileIndex];
                  const prop = game.properties[offer.tileIndex];
                  const houses = prop?.houses ?? offer.houses ?? 0;
                  const isFestival = game.festival?.tileIndex === offer.tileIndex;
                  const isOutgoing = offer.sellerId === myPlayerId;
                  const isDeclined = (offer.declinedBy ?? []).includes(myPlayerId);
                  const isIncoming =
                    !isOutgoing &&
                    !isDeclined &&
                    !me?.bankrupt &&
                    (offer.buyerId === 'all' || offer.buyerId === myPlayerId);
                  const canAfford = (me?.cash ?? 0) >= offer.price;
                  const totalValue =
                    (tile?.price ?? 0) + (tile?.houseCost ? houses * tile.houseCost : 0);

                  return (
                    <article key={offer.id} className="mp-trade-card">
                      <div className="mp-trade-box__head">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          {seller && <MascotAvatar avatar={seller.avatar} size={24} showRing />}
                          <span className="mp-truncate">
                            {seller?.name ?? 'Người chơi'} →{' '}
                            {offer.buyerId === 'all'
                              ? 'Tất cả'
                              : targetBuyer?.name ?? 'Người chơi'}
                          </span>
                        </span>
                        <span className="mp-badge mp-badge--host">
                          {isIncoming
                            ? 'Rao cho bạn'
                            : isOutgoing
                              ? 'Bạn đang rao'
                              : isDeclined
                                ? 'Đã bỏ qua'
                                : 'Đang rao'}
                        </span>
                      </div>

                      {tile && (
                        <div className="mp-sale-summary-card">
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 5,
                                fontSize: 13,
                                fontWeight: 900,
                                color: 'var(--mp-ink)',
                              }}
                            >
                              <span
                                className="mp-swatch"
                                style={{
                                  width: 11,
                                  height: 11,
                                  background: tile.group ? GROUP_COLORS[tile.group] : '#aaa',
                                }}
                              />
                              <span className="mp-truncate">{tile.name}</span>
                              {isFestival && (
                                <span className="mp-fest-tag mp-num">
                                  🏆 ×{game.festival?.multiplier}
                                </span>
                              )}
                            </div>
                            <div
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                color: 'var(--mp-muted)',
                                marginTop: 3,
                                display: 'flex',
                                alignItems: 'center',
                                gap: 5,
                                flexWrap: 'wrap',
                              }}
                            >
                              {houses > 0 && (
                                <span
                                  className="mp-houses-mini"
                                  style={{ '--owner-color': sellerHex } as CSSProperties}
                                  aria-label={getHousesLabel(houses)}
                                >
                                  {houses === 5 ? (
                                    <span className="mp-h-pip mp-h-pip--hotel" />
                                  ) : (
                                    Array.from({ length: houses }).map((_, k) => (
                                      <span key={k} className="mp-h-pip" />
                                    ))
                                  )}
                                </span>
                              )}
                              <span>
                                {getHousesLabel(houses)} • Giá trị gốc: ${fmt(totalValue)}
                              </span>
                            </div>
                          </div>
                          <div
                            className="mp-num"
                            style={{
                              fontFamily: 'var(--mp-font-display)',
                              fontSize: 18,
                              fontWeight: 800,
                              color: '#0F6B38',
                              flexShrink: 0,
                            }}
                          >
                            ${fmt(offer.price)}
                          </div>
                        </div>
                      )}

                      {isIncoming && (
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className="btn btn-cream"
                            style={{ flex: 0.85, padding: '8px', fontSize: 13 }}
                            onClick={() => {
                              soundEngine.play('click');
                              onAction(
                                { type: 'DECLINE_SALE_OFFER', offerId: offer.id },
                                myPlayerId
                              );
                            }}
                          >
                            Từ chối
                          </button>
                          <button
                            type="button"
                            className="btn btn-mint mp-num"
                            style={{ flex: 1.25, padding: '8px', fontSize: 13 }}
                            disabled={!canAfford || tradeBlockedPhase}
                            title={
                              !canAfford
                                ? `Bạn còn thiếu $${fmt(offer.price - (me?.cash ?? 0))}`
                                : `Mua ngay ${tile?.name} với giá $${fmt(offer.price)}`
                            }
                            onClick={() => {
                              onAction(
                                { type: 'BUY_SALE_OFFER', offerId: offer.id },
                                myPlayerId
                              );
                            }}
                          >
                            <Check size={14} strokeWidth={3} />
                            MUA ${fmt(offer.price)}
                          </button>
                        </div>
                      )}

                      {isOutgoing && (
                        <button
                          type="button"
                          className="btn btn-cream"
                          style={{ width: '100%', padding: '7px', fontSize: 12.5 }}
                          onClick={() => {
                            soundEngine.play('click');
                            onAction(
                              { type: 'CANCEL_SALE_OFFER', offerId: offer.id },
                              myPlayerId
                            );
                          }}
                        >
                          Hủy rao bán
                        </button>
                      )}
                    </article>
                  );
                })
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
