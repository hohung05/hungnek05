import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import type { GameAction, GameState, RuleCheck, TileGroup } from '@shared/types';
import {
  GROUP_COLORS,
  GROUP_NAMES,
  GROUP_TILES,
  TILES,
  getUnmortgageCost,
} from '@shared/boardData.js';
import {
  canBuildOn,
  canMortgage,
  canSellOn,
  canUnmortgage,
  getNetWorth,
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
  return (amount ?? 0).toLocaleString('en-US');
}

export function PortfolioSheet({
  open,
  game,
  myPlayerId,
  initialPlayerId,
  onClose,
  onSelectTile,
  onAction,
}: PortfolioSheetProps) {
  const [viewingId, setViewingId] = useState<string>(initialPlayerId || myPlayerId);

  useEffect(() => {
    if (open) {
      setViewingId(initialPlayerId || myPlayerId);
    }
  }, [open, initialPlayerId, myPlayerId]);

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
                    const mortgaged = Boolean(prop?.mortgaged);
                    const unmortCost = getUnmortgageCost(tile);
                    const buildRes = isOwnerMe
                      ? checkRule(canBuildOn(game, myPlayerId, idx))
                      : { ok: false };
                    const sellRes = isOwnerMe
                      ? checkRule(canSellOn(game, myPlayerId, idx))
                      : { ok: false };
                    const mortRes = isOwnerMe
                      ? checkRule(canMortgage(game, myPlayerId, idx))
                      : { ok: false };
                    const unmortRes = isOwnerMe
                      ? checkRule(canUnmortgage(game, myPlayerId, idx))
                      : { ok: false };

                    return (
                      <div
                        key={idx}
                        className={`mp-prop-row ${mortgaged ? 'mp-prop-row--mort' : ''}`}
                      >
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
                          </span>
                          <span className="mp-prop-sub mp-num">
                            {mortgaged && <span className="mp-mort-tag">THẾ CHẤP</span>}
                            {houses > 0 && (
                              <span className="mp-houses-mini" aria-label={houses === 5 ? '1 khách sạn' : `${houses} nhà`}>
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

                        {isOwnerMe && (
                          <div className="mp-prop-btns">
                            {isStreetGroup && (
                              <>
                                <button
                                  type="button"
                                  className="mp-mini-btn mp-mini-btn--minus"
                                  disabled={!sellRes.ok}
                                  title={sellRes.reason || 'Bán nhà (+50% giá xây)'}
                                  aria-label={`Bán nhà trên ${tile.name}`}
                                  onClick={() => {
                                    onAction({ type: 'SELL_HOUSE', tileIndex: idx }, myPlayerId);
                                  }}
                                >
                                  <Minus size={13} strokeWidth={3} />
                                </button>
                                <button
                                  type="button"
                                  className="mp-mini-btn mp-mini-btn--plus"
                                  disabled={!buildRes.ok}
                                  title={
                                    buildRes.reason ||
                                    (houses === 4 ? 'Xây khách sạn' : `Xây nhà ($${fmt(tile.houseCost)})`)
                                  }
                                  aria-label={`Xây nhà trên ${tile.name}`}
                                  onClick={() => {
                                    onAction({ type: 'BUILD_HOUSE', tileIndex: idx }, myPlayerId);
                                  }}
                                >
                                  <Plus size={13} strokeWidth={3} />
                                </button>
                              </>
                            )}
                            {mortgaged ? (
                              <button
                                type="button"
                                className="mp-mini-btn mp-mini-btn--unmort mp-num"
                                disabled={!unmortRes.ok}
                                title={unmortRes.reason || `Chuộc lại $${fmt(unmortCost)}`}
                                onClick={() => {
                                  onAction({ type: 'UNMORTGAGE', tileIndex: idx }, myPlayerId);
                                }}
                              >
                                Chuộc ${fmt(unmortCost)}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="mp-mini-btn mp-mini-btn--mort mp-num"
                                disabled={!mortRes.ok}
                                title={mortRes.reason || `Thế chấp nhận $${fmt(tile.mortgage)}`}
                                onClick={() => {
                                  onAction({ type: 'MORTGAGE', tileIndex: idx }, myPlayerId);
                                }}
                              >
                                Cầm +${fmt(tile.mortgage)}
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
