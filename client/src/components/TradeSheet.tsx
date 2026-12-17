import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, Check, Inbox, Send, X } from 'lucide-react';
import type { GameAction, GameState, PlayerState } from '@shared/types';
import {
  GROUP_COLORS,
  GROUP_TILES,
  TILES,
  getMortgageInterest,
} from '@shared/boardData.js';
import { MascotAvatar } from './MascotAvatar';
import { soundEngine } from '../audio/soundEngine';

export interface TradeSheetProps {
  open: boolean;
  game: GameState;
  myPlayerId: string;
  onClose: () => void;
  onAction: (action: GameAction, actingPlayerId?: string) => void;
}

function fmt(amount: number): string {
  return amount.toLocaleString('en-US');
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
  onAction,
}: TradeSheetProps) {
  const me = game.players.find((p) => p.id === myPlayerId) ?? null;
  const targets = useMemo(
    () => game.players.filter((p) => p.id !== myPlayerId && !p.bankrupt),
    [game.players, myPlayerId]
  );
  const pendingTrades = useMemo(() => game.trades ?? [], [game.trades]);
  const incomingCount = useMemo(
    () => pendingTrades.filter((t) => t.toId === myPlayerId).length,
    [pendingTrades, myPlayerId]
  );

  const [tab, setTab] = useState<'create' | 'pending'>('create');
  const [targetId, setTargetId] = useState<string>('');
  const [offerCash, setOfferCash] = useState(0);
  const [requestCash, setRequestCash] = useState(0);
  const [offerProps, setOfferProps] = useState<number[]>([]);
  const [requestProps, setRequestProps] = useState<number[]>([]);
  const [offerJail, setOfferJail] = useState(0);
  const [requestJail, setRequestJail] = useState(0);

  useEffect(() => {
    if (!open) return;
    if (incomingCount > 0) setTab('pending');
    if (targets.length > 0 && !targets.some((t) => t.id === targetId)) {
      setTargetId(targets[0].id);
      setRequestProps([]);
      setRequestCash(0);
      setRequestJail(0);
    }
  }, [open, incomingCount, targets, targetId]);

  const target: PlayerState | null = targets.find((t) => t.id === targetId) ?? targets[0] ?? null;

  const myTiles = useMemo(
    () => (me ? getTradableTiles(game, me.id) : []),
    [game, me]
  );
  const targetTiles = useMemo(
    () => (target ? getTradableTiles(game, target.id) : []),
    [game, target]
  );

  if (!open) return null;

  const toggleItem = (list: number[], val: number, setter: (next: number[]) => void) => {
    soundEngine.play('click');
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const offerMortInterest = offerProps.reduce(
    (sum, idx) => sum + (game.properties[idx]?.mortgaged ? getMortgageInterest(TILES[idx]) : 0),
    0
  );
  const requestMortInterest = requestProps.reduce(
    (sum, idx) => sum + (game.properties[idx]?.mortgaged ? getMortgageInterest(TILES[idx]) : 0),
    0
  );

  const myJailMax = me?.jailCards?.length ?? 0;
  const targetJailMax = target?.jailCards?.length ?? 0;
  const clampedOfferCash = Math.max(0, Math.min(me?.cash ?? 0, Math.floor(offerCash || 0)));
  const clampedRequestCash = Math.max(0, Math.min(target?.cash ?? 0, Math.floor(requestCash || 0)));

  const hasOffer = offerProps.length > 0 || clampedOfferCash > 0 || offerJail > 0;
  const hasRequest = requestProps.length > 0 || clampedRequestCash > 0 || requestJail > 0;
  const tradeBlockedPhase = game.phase === 'auction' || game.phase === 'finished';
  const canSubmit = Boolean(me && !me.bankrupt && target && !tradeBlockedPhase && (hasOffer || hasRequest));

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

  return (
    <div className="mp-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div className="mp-sheet mp-sheet--tall" onClick={(e) => e.stopPropagation()}>
        <div className="mp-sheet-handle" />
        <div className="mp-sheet-head">
          <h3 className="mp-sheet-title">Giao dịch tài sản</h3>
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
            Tạo đề nghị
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
                        Không có ô đất nào (chưa xây nhà) để trao đổi.
                      </span>
                    ) : (
                      myTiles.map((idx) => {
                        const tile = TILES[idx];
                        const mort = Boolean(game.properties[idx]?.mortgaged);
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
                            {tile.shortName}
                            {mort && <span style={{ color: 'var(--mp-danger-dark)' }}>(M)</span>}
                          </button>
                        );
                      })
                    )}
                  </div>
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
                          {target.name} chưa có ô đất nào (chưa xây nhà).
                        </span>
                      ) : (
                        targetTiles.map((idx) => {
                          const tile = TILES[idx];
                          const mort = Boolean(game.properties[idx]?.mortgaged);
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
                              {tile.shortName}
                              {mort && <span style={{ color: 'var(--mp-danger-dark)' }}>(M)</span>}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </section>
                )}

                {(offerMortInterest > 0 || requestMortInterest > 0) && (
                  <div className="mp-warn-box">
                    <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                    <span>
                      Có ô đang thế chấp (+10% lãi thế chấp ngay khi nhận):{' '}
                      {requestMortInterest > 0 ? `bạn trả $${fmt(requestMortInterest)}` : ''}
                      {requestMortInterest > 0 && offerMortInterest > 0 ? ', ' : ''}
                      {offerMortInterest > 0 ? `${target?.name} trả $${fmt(offerMortInterest)}` : ''}.
                    </span>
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
          ) : pendingTrades.length === 0 ? (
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
                        <span key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <span
                            className="mp-gdot"
                            style={{
                              background: TILES[idx]?.group ? GROUP_COLORS[TILES[idx].group!] : '#aaa',
                            }}
                          />
                          {TILES[idx]?.shortName}
                          {game.properties[idx]?.mortgaged ? ' (M)' : ''}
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
                        <span key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <span
                            className="mp-gdot"
                            style={{
                              background: TILES[idx]?.group ? GROUP_COLORS[TILES[idx].group!] : '#aaa',
                            }}
                          />
                          {TILES[idx]?.shortName}
                          {game.properties[idx]?.mortgaged ? ' (M)' : ''}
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
          )}
        </div>
      </div>
    </div>
  );
}
