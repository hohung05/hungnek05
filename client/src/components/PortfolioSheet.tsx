import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, Tag, X } from 'lucide-react';
import type { GameAction, GameState, RuleCheck, TileGroup } from '@shared/types';
import {
  GROUP_COLORS,
  GROUP_NAMES,
  GROUP_TILES,
  TILES,
} from '@shared/boardData.js';
import {
  canBuildOn,
  canSellOn,
  canSellPropertyToBank,
  getEffectiveRent,
  getNetWorth,
  getPropertyBankSellValue,
} from '@shared/engine.js';
import { MascotAvatar } from './MascotAvatar';
import { soundEngine } from '../audio/soundEngine';

export interface PortfolioSheetProps {
  open: boolean;
  game: GameState;
  myPlayerId: string;
  initialPlayerId?: string | null;
  onClose: () => void;
  onSelectTile: (tileIndex: number) => void;
  onOpenSellOffer: (tileIndex: number) => void;
  onAction: (action: GameAction, actingPlayerId?: string) => void;
}

const GROUP_ORDER: TileGroup[] = [
  'brown',
  'lightblue',
  'pink',
  'orange',
  'red',
  'yellow',
  'green',
  'darkblue',
  'railroad',
  'utility',
];

function checkRule(res: RuleCheck): RuleCheck {
  return res;
}

function fmt(amount: number | undefined): string {
  return Math.round(amount ?? 0).toLocaleString('en-US');
}

export function PortfolioSheet({
  open,
  game,
  myPlayerId,
  initialPlayerId,
  onClose,
  onSelectTile,
  onOpenSellOffer,
  onAction,
}: PortfolioSheetProps) {
  const [viewingId, setViewingId] = useState<string>(initialPlayerId || myPlayerId);
  const [confirmBankTile, setConfirmBankTile] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      setViewingId(initialPlayerId || myPlayerId);
      setConfirmBankTile(null);
    }
  }, [open, initialPlayerId, myPlayerId]);

  useEffect(() => {
    setConfirmBankTile(null);
  }, [viewingId]);

  const player = useMemo(
    () => game.players.find((p) => p.id === viewingId) ?? game.players[0],
    [game.players, viewingId]
  );

  const ownedGroups = useMemo(() => {
    if (!player) return [];
    const result: Array<{
      group: TileGroup;
      total: number;
      ownedIndices: number[];
    }> = [];
    for (const group of GROUP_ORDER) {
      const indices = GROUP_TILES[group];
      const owned = indices.filter((idx) => game.properties[idx]?.ownerId === player.id);
      if (owned.length > 0) {
        result.push({ group, total: indices.length, ownedIndices: owned });
      }
    }
    return result;
  }, [game.properties, player]);

  if (!open || !player) return null;

  const isOwnerMe = player.id === myPlayerId && !player.bankrupt;
  const netWorth = getNetWorth(game, player.id);
  const jailCount = player.jailCards?.length ?? 0;
  const canCreateSale = isOwnerMe && game.phase !== 'auction' && game.phase !== 'finished';
  const saleOffers = game.saleOffers ?? [];

  return (
    <div className="mp-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div className="mp-sheet mp-sheet--tall" onClick={(e) => e.stopPropagation()}>
        <div className="mp-sheet-handle" />
        <div className="mp-sheet-head">
          <h3 className="mp-sheet-title">Tài sản &amp; Xây dựng</h3>
          <button type="button" className="mp-close-btn" onClick={onClose} aria-label="Đóng">
            <X size={16} strokeWidth={2.8} />
          </button>
        </div>

        <div className="mp-sheet-body">
          <div className="mp-player-pills no-scrollbar">
            {game.players.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`mp-ppill ${p.id === player.id ? 'is-active' : ''}`}
                style={p.bankrupt ? { opacity: 0.5 } : undefined}
                onClick={() => {
                  soundEngine.play('click');
                  setViewingId(p.id);
                }}
              >
                <MascotAvatar avatar={p.avatar} size={22} showRing />
                <span className="mp-truncate" style={{ maxWidth: 88 }}>
                  {p.name}
                  {p.id === myPlayerId ? ' (Bạn)' : ''}
                </span>
              </button>
            ))}
          </div>

          <div className="mp-summary-grid">
            <div className="mp-stat-box">
              <div className="mp-stat-box__label">Tiền mặt</div>
              <div className="mp-stat-box__val mp-num" style={{ color: '#157340' }}>
                ${player.cash.toLocaleString('en-US')}
              </div>
            </div>
            <div className="mp-stat-box">
              <div className="mp-stat-box__label">Tổng tài sản</div>
              <div className="mp-stat-box__val mp-num">
                ${netWorth.toLocaleString('en-US')}
              </div>
            </div>
            <div className="mp-stat-box">
              <div className="mp-stat-box__label">Thẻ Miễn Tù</div>
              <div className="mp-stat-box__val mp-num">{jailCount}</div>
            </div>
          </div>

          {ownedGroups.length === 0 ? (
            <div className="mp-empty">
              {isOwnerMe
                ? 'Bạn chưa sở hữu ô đất nào. Hãy mua đất hoặc tham gia đấu giá nhé!'
                : `${player.name} chưa sở hữu ô đất nào.`}
            </div>
          ) : (
            ownedGroups.map(({ group, total, ownedIndices }) => {
              const isFull = ownedIndices.length === total;
              const isStreetGroup = group !== 'railroad' && group !== 'utility';
              return (
                <section key={group} className="mp-group-card">
                  <div className="mp-group-head">
                    <div className="mp-group-head__left">
                      <span
                        className="mp-swatch"
                        style={{ background: GROUP_COLORS[group] }}
                      />
                      <span>{GROUP_NAMES[group]}</span>
                    </div>
                    <span className={`mp-group-prog ${isFull ? 'mp-group-prog--full' : ''}`}>
                      {isFull ? 'TRỌN BỘ ✓' : `${ownedIndices.length}/${total}`}
                    </span>
                  </div>

                  {ownedIndices.map((idx) => {
                    const tile = TILES[idx];
                    const prop = game.properties[idx];
                    const houses = prop?.houses ?? 0;
                    const isFestival = game.festival?.tileIndex === idx;
                    const festivalMult = isFestival ? (game.festival?.multiplier ?? 2) : 1;

                    const effectiveRent = getEffectiveRent(game, idx);
                    const rentLabel =
                      tile.type === 'utility'
                        ? `Thuê: ${(isFull ? 10 : 4) * festivalMult}×🎲`
                        : `Thuê: $${fmt(effectiveRent)}`;

                    const bankSellValue = getPropertyBankSellValue(game, idx);
                    const buildRes = isOwnerMe
                      ? checkRule(canBuildOn(game, myPlayerId, idx))
                      : { ok: false };
                    const sellRes = isOwnerMe
                      ? checkRule(canSellOn(game, myPlayerId, idx))
                      : { ok: false };
                    const sellBankRes = isOwnerMe
                      ? checkRule(canSellPropertyToBank(game, myPlayerId, idx))
                      : { ok: false };

                    const activeOffer = saleOffers.find(
                      (o) => o.tileIndex === idx && o.sellerId === player.id
                    );
                    const offerTargetName = activeOffer
                      ? activeOffer.buyerId === 'all'
                        ? 'Tất cả'
                        : game.players.find((p) => p.id === activeOffer.buyerId)?.name ?? 'Đối thủ'
                      : '';
                    const isConfirmingBank = confirmBankTile === idx;

                    return (
                      <div
                        key={idx}
                        className={`mp-prop-row ${isFestival ? 'mp-prop-row--festival' : ''}`}
                      >
                        <div className="mp-prop-top">
                          <button
                            type="button"
                            className="mp-prop-name-btn"
                            onClick={() => {
                              soundEngine.play('click');
                              onSelectTile(idx);
                            }}
                          >
                            <span className="mp-prop-name">
                              <span
                                className="mp-gdot"
                                style={{ background: GROUP_COLORS[group] }}
                              />
                              <span className="mp-truncate">{tile.name}</span>
                              {isFestival && (
                                <span className="mp-fest-tag mp-num">🏆 ×{festivalMult}</span>
                              )}
                            </span>
                            <span className="mp-prop-sub mp-num">
                              {houses > 0 && (
                                <span
                                  className="mp-houses-mini"
                                  aria-label={houses === 5 ? '1 khách sạn' : `${houses} nhà`}
                                >
                                  {houses === 5 ? (
                                    <span className="mp-h-pip mp-h-pip--hotel" />
                                  ) : (
                                    Array.from({ length: houses }).map((_, i) => (
                                      <span key={i} className="mp-h-pip" />
                                    ))
                                  )}
                                </span>
                              )}
                              {tile.houseCost ? (
                                <span>Xây ${fmt(tile.houseCost)}</span>
                              ) : (
                                <span>Giá ${fmt(tile.price)}</span>
                              )}
                            </span>
                          </button>

                          <span
                            className={`mp-rent-pill mp-num ${isFestival ? 'mp-rent-pill--fest' : ''}`}
                          >
                            {rentLabel}
                          </span>
                        </div>

                        {activeOffer && (
                          <div className="mp-prop-sale-row">
                            <span className="mp-truncate mp-num">
                              🏷️ Đang rao bán ${fmt(activeOffer.price)} ({offerTargetName})
                            </span>
                            {isOwnerMe && (
                              <button
                                type="button"
                                className="mp-mini-btn"
                                style={{ height: 22, fontSize: 10.5, padding: '0 7px' }}
                                onClick={() => {
                                  soundEngine.play('click');
                                  onAction(
                                    { type: 'CANCEL_SALE_OFFER', offerId: activeOffer.id },
                                    myPlayerId
                                  );
                                }}
                              >
                                Hủy rao
                              </button>
                            )}
                          </div>
                        )}

                        {isOwnerMe && (
                          <div className="mp-prop-btns">
                            {isStreetGroup && (
                              <>
                                <button
                                  type="button"
                                  className="mp-mini-btn mp-mini-btn--plus"
                                  disabled={!buildRes.ok}
                                  title={
                                    buildRes.reason ||
                                    (houses === 4
                                      ? `Xây khách sạn ($${fmt(tile.houseCost)})`
                                      : `Xây nhà ($${fmt(tile.houseCost)})`)
                                  }
                                  aria-label={`Xây nhà trên ${tile.name}`}
                                  onClick={() => {
                                    setConfirmBankTile(null);
                                    onAction({ type: 'BUILD_HOUSE', tileIndex: idx }, myPlayerId);
                                  }}
                                >
                                  <Plus size={13} strokeWidth={3} />
                                </button>
                                <button
                                  type="button"
                                  className="mp-mini-btn mp-mini-btn--minus"
                                  disabled={!sellRes.ok || houses <= 0}
                                  title={sellRes.reason || 'Bán 1 nhà (+50% giá xây)'}
                                  aria-label={`Bán nhà trên ${tile.name}`}
                                  onClick={() => {
                                    setConfirmBankTile(null);
                                    onAction({ type: 'SELL_HOUSE', tileIndex: idx }, myPlayerId);
                                  }}
                                >
                                  <Minus size={13} strokeWidth={3} />
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              className="mp-mini-btn mp-mini-btn--sell"
                              disabled={!canCreateSale}
                              title="Rao bán tài sản này cho người chơi khác với giá tự chọn"
                              onClick={() => {
                                soundEngine.play('click');
                                setConfirmBankTile(null);
                                onOpenSellOffer(idx);
                              }}
                            >
                              <Tag size={11} strokeWidth={2.8} />
                              Rao bán
                            </button>

                            {isConfirmingBank ? (
                              <>
                                <button
                                  type="button"
                                  className="mp-mini-btn mp-mini-btn--bank-confirm mp-num"
                                  disabled={!sellBankRes.ok}
                                  onClick={() => {
                                    setConfirmBankTile(null);
                                    onAction(
                                      { type: 'SELL_PROPERTY_BANK', tileIndex: idx },
                                      myPlayerId
                                    );
                                  }}
                                >
                                  ✓ Bán +${fmt(bankSellValue)}
                                </button>
                                <button
                                  type="button"
                                  className="mp-mini-btn"
                                  onClick={() => {
                                    soundEngine.play('click');
                                    setConfirmBankTile(null);
                                  }}
                                >
                                  Hủy
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="mp-mini-btn mp-mini-btn--bank mp-num"
                                disabled={!sellBankRes.ok}
                                title={
                                  sellBankRes.reason ||
                                  `Bán đất & nhà cho Ngân hàng thu về $${fmt(bankSellValue)} (50%)`
                                }
                                onClick={() => {
                                  soundEngine.play('click');
                                  setConfirmBankTile(idx);
                                }}
                              >
                                🏦 Bán NH +${fmt(bankSellValue)}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </section>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
