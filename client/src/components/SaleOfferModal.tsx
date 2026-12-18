import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Globe, Tag, X } from 'lucide-react';
import type { GameState } from '@shared/types';
import { GROUP_COLORS, TILES } from '@shared/boardData.js';
import { getRingColor } from '@shared/cosmetics.js';
import { getPropertyBankSellValue } from '@shared/engine.js';
import { MascotAvatar } from './MascotAvatar';
import { soundEngine } from '../audio/soundEngine';

export interface SaleOfferModalProps {
  open: boolean;
  game: GameState;
  sellerId: string;
  initialTileIndex: number | null;
  onSubmit: (payload: { tileIndex: number; buyerId: string | 'all'; price: number }) => void;
  onClose: () => void;
}

const PRESET_PCTS = [0.6, 0.8, 1.0, 1.2] as const;

function fmt(amount: number): string {
  return Math.max(0, Math.round(amount)).toLocaleString('en-US');
}

function getHousesLabel(houses: number): string {
  if (houses === 5) return '1 Khách sạn';
  if (houses > 0) return `${houses} Nhà`;
  return 'Chưa xây nhà';
}

function computeTotalValue(tileIndex: number, houses: number): number {
  const tile = TILES[tileIndex];
  if (!tile) return 0;
  return (tile.price ?? 0) + (tile.houseCost ? houses * tile.houseCost : 0);
}

export function SaleOfferModal({
  open,
  game,
  sellerId,
  initialTileIndex,
  onSubmit,
  onClose,
}: SaleOfferModalProps) {
  const ownedTiles = useMemo(() => {
    const list: number[] = [];
    for (let i = 0; i < TILES.length; i++) {
      if (game.properties[i]?.ownerId === sellerId) {
        list.push(i);
      }
    }
    return list;
  }, [game.properties, sellerId]);

  const opponents = useMemo(
    () => game.players.filter((p) => p.id !== sellerId && !p.bankrupt),
    [game.players, sellerId]
  );

  const [selectedTile, setSelectedTile] = useState<number | null>(null);
  const [buyerId, setBuyerId] = useState<string | 'all'>('all');
  const [price, setPrice] = useState<number>(100);

  // Initialize selection when modal opens
  useEffect(() => {
    if (!open) return;
    const validInit =
      initialTileIndex !== null && ownedTiles.includes(initialTileIndex)
        ? initialTileIndex
        : (ownedTiles[0] ?? null);
    setSelectedTile(validInit);
    setBuyerId('all');
    if (validInit !== null) {
      const houses = game.properties[validInit]?.houses ?? 0;
      const totalVal = computeTotalValue(validInit, houses);
      setPrice(Math.max(1, Math.round(totalVal * 0.8)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTileIndex, sellerId]);

  // If selected tile is no longer owned (e.g. sold while modal open), fallback
  useEffect(() => {
    if (!open) return;
    if (selectedTile !== null && !ownedTiles.includes(selectedTile)) {
      const fallback = ownedTiles[0] ?? null;
      setSelectedTile(fallback);
      if (fallback !== null) {
        const houses = game.properties[fallback]?.houses ?? 0;
        const totalVal = computeTotalValue(fallback, houses);
        setPrice(Math.max(1, Math.round(totalVal * 0.8)));
      }
    }
  }, [open, ownedTiles, selectedTile, game.properties]);

  const existingOffer = useMemo(
    () =>
      selectedTile !== null
        ? (game.saleOffers ?? []).find(
            (o) => o.tileIndex === selectedTile && o.sellerId === sellerId
          ) ?? null
        : null,
    [game.saleOffers, selectedTile, sellerId]
  );

  if (!open) return null;

  const seller = game.players.find((p) => p.id === sellerId) ?? null;
  const ownerHex = seller ? getRingColor(seller.avatar.ringColor).hex : '#21bf60';
  const tile = selectedTile !== null ? TILES[selectedTile] : null;
  const prop = selectedTile !== null ? game.properties[selectedTile] : null;
  const houses = prop?.houses ?? 0;
  const totalValue = selectedTile !== null ? computeTotalValue(selectedTile, houses) : 0;
  const bankSellValue = selectedTile !== null ? getPropertyBankSellValue(game, selectedTile) : 0;
  const cleanPrice = Math.max(1, Math.floor(Number.isFinite(price) ? price : 1));
  const diffVsBank = cleanPrice - bankSellValue;

  const selectedOpponent =
    buyerId !== 'all' ? opponents.find((p) => p.id === buyerId) ?? null : null;
  const blockedPhase = game.phase === 'auction' || game.phase === 'finished';
  const canSubmit = Boolean(
    !blockedPhase &&
      selectedTile !== null &&
      tile &&
      opponents.length > 0 &&
      cleanPrice >= 1
  );

  const handleSelectTile = (idx: number) => {
    soundEngine.play('click');
    setSelectedTile(idx);
    const h = game.properties[idx]?.houses ?? 0;
    const val = computeTotalValue(idx, h);
    setPrice(Math.max(1, Math.round(val * 0.8)));
  };

  const handleSubmit = () => {
    if (!canSubmit || selectedTile === null) return;
    soundEngine.play('click');
    onSubmit({
      tileIndex: selectedTile,
      buyerId,
      price: cleanPrice,
    });
    onClose();
  };

  return (
    <div
      className="mp-overlay mp-overlay--center mp-sale-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Rao bán tài sản cho người chơi khác"
    >
      <div className="mp-sale-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mp-modal-head">
          <h3 className="mp-sheet-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Tag size={17} strokeWidth={2.7} />
            Rao bán tài sản
          </h3>
          <button
            type="button"
            className="mp-close-btn"
            onClick={() => {
              soundEngine.play('click');
              onClose();
            }}
            aria-label="Đóng"
          >
            <X size={16} strokeWidth={2.8} />
          </button>
        </div>

        <div className="mp-sale-modal__body">
          {ownedTiles.length === 0 ? (
            <div className="mp-empty">Bạn chưa sở hữu ô đất nào để rao bán.</div>
          ) : opponents.length === 0 ? (
            <div className="mp-empty">Không còn người chơi nào khác để rao bán.</div>
          ) : (
            <>
              {blockedPhase && (
                <div className="mp-warn-box">
                  Tạm khóa rao bán trong lúc đấu giá hoặc khi trận đấu đã kết thúc.
                </div>
              )}

              {/* 1. Property Selector */}
              <div className="mp-sale-section">
                <div className="mp-sale-label">1. Chọn tài sản rao bán (gồm cả nhà/KS)</div>
                <div className="mp-sale-prop-grid no-scrollbar">
                  {ownedTiles.map((idx) => {
                    const t = TILES[idx];
                    const h = game.properties[idx]?.houses ?? 0;
                    const val = computeTotalValue(idx, h);
                    const active = idx === selectedTile;
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`mp-sale-prop-pill ${active ? 'is-active' : ''}`}
                        onClick={() => handleSelectTile(idx)}
                      >
                        <span
                          className="mp-gdot"
                          style={{ background: t.group ? GROUP_COLORS[t.group] : '#aaa' }}
                        />
                        <span>{t.name}</span>
                        {h > 0 && (
                          <span
                            className="mp-houses-mini"
                            style={{ '--owner-color': ownerHex } as CSSProperties}
                            aria-label={getHousesLabel(h)}
                          >
                            {h === 5 ? (
                              <span className="mp-h-pip mp-h-pip--hotel" />
                            ) : (
                              Array.from({ length: h }).map((_, k) => (
                                <span key={k} className="mp-h-pip" />
                              ))
                            )}
                          </span>
                        )}
                        <span className="mp-num" style={{ color: '#0F6B38', fontSize: 10.5 }}>
                          ${fmt(val)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {tile && (
                  <div className="mp-sale-summary-card">
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 900,
                          color: 'var(--mp-ink)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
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
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: 'var(--mp-muted)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          flexWrap: 'wrap',
                          marginTop: 2,
                        }}
                      >
                        {houses > 0 && (
                          <span
                            className="mp-houses-mini"
                            style={{ '--owner-color': ownerHex } as CSSProperties}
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
                          {getHousesLabel(houses)} • Giá trị gốc + xây:{' '}
                          <strong className="mp-num" style={{ color: 'var(--mp-ink)' }}>
                            ${fmt(totalValue)}
                          </strong>
                        </span>
                      </div>
                    </div>
                    <span className="mp-badge mp-badge--host mp-num">
                      Bán NH: ${fmt(bankSellValue)}
                    </span>
                  </div>
                )}
              </div>

              {/* 2. Buyer Selector */}
              <div className="mp-sale-section">
                <div className="mp-sale-label">2. Chọn người mua</div>
                <div className="mp-sale-buyer-grid">
                  <button
                    type="button"
                    className={`mp-sale-buyer-all ${buyerId === 'all' ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.play('click');
                      setBuyerId('all');
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Globe size={15} strokeWidth={2.5} color="#0E6E84" />
                      <span>Tất cả người chơi — Ai mua trước được trước</span>
                    </span>
                    {buyerId === 'all' && <span className="mp-badge mp-badge--host">✓</span>}
                  </button>

                  <div className="mp-sale-buyer-list">
                    {opponents.map((p) => {
                      const active = buyerId === p.id;
                      const canAfford = p.cash >= cleanPrice;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`mp-sale-buyer-btn ${active ? 'is-active' : ''}`}
                          onClick={() => {
                            soundEngine.play('click');
                            setBuyerId(p.id);
                          }}
                        >
                          <MascotAvatar avatar={p.avatar} size={26} showRing />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="mp-truncate" style={{ fontSize: 12, fontWeight: 900 }}>
                              {p.name}
                            </div>
                            <div
                              className="mp-num"
                              style={{
                                fontSize: 10.5,
                                fontWeight: 800,
                                color: canAfford ? '#0F6B38' : '#B5183F',
                              }}
                            >
                              ${fmt(p.cash)}
                              {!canAfford ? ' (thiếu)' : ''}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 3. Asking Price */}
              <div className="mp-sale-section">
                <div className="mp-sale-label">3. Giá mong muốn ($)</div>
                <div className="mp-sale-price-row">
                  <button
                    type="button"
                    className="mp-mini-btn mp-mini-btn--minus mp-num"
                    style={{ height: 40, padding: '0 10px', fontSize: 12.5 }}
                    onClick={() => {
                      soundEngine.play('click');
                      setPrice((v) => Math.max(1, Math.floor(v) - 50));
                    }}
                  >
                    -$50
                  </button>
                  <div className="mp-sale-price-input-wrap">
                    <span>$</span>
                    <input
                      type="number"
                      min={1}
                      max={99999}
                      className="mp-sale-price-input mp-num"
                      value={price === 0 ? '' : price}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setPrice(Number.isFinite(val) ? Math.max(0, Math.min(99999, Math.floor(val))) : 0);
                      }}
                      aria-label="Nhập giá rao bán"
                    />
                  </div>
                  <button
                    type="button"
                    className="mp-mini-btn mp-mini-btn--plus mp-num"
                    style={{ height: 40, padding: '0 10px', fontSize: 12.5 }}
                    onClick={() => {
                      soundEngine.play('click');
                      setPrice((v) => Math.min(99999, Math.max(0, Math.floor(v)) + 50));
                    }}
                  >
                    +$50
                  </button>
                </div>

                <div className="mp-sale-presets">
                  {PRESET_PCTS.map((pct) => {
                    const val = Math.max(1, Math.round(totalValue * pct));
                    const isPicked = cleanPrice === val;
                    return (
                      <button
                        key={pct}
                        type="button"
                        className={`mp-sale-preset ${isPicked ? 'is-active' : ''}`}
                        onClick={() => {
                          soundEngine.play('click');
                          setPrice(val);
                        }}
                      >
                        <span>{Math.round(pct * 100)}%</span>
                        <span className="mp-num" style={{ color: '#0F6B38', fontSize: 10.5 }}>
                          ${fmt(val)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div
                  className={`mp-sale-compare ${
                    diffVsBank >= 0 ? 'mp-sale-compare--good' : 'mp-sale-compare--warn'
                  }`}
                >
                  <span>
                    Bán Ngân hàng chỉ được <strong className="mp-num">${fmt(bankSellValue)}</strong>
                  </span>
                  <strong className="mp-num">
                    {diffVsBank > 0
                      ? `Lời hơn +$${fmt(diffVsBank)}`
                      : diffVsBank === 0
                        ? 'Bằng giá NH'
                        : `Thấp hơn $${fmt(Math.abs(diffVsBank))}`}
                  </strong>
                </div>

                {existingOffer && (
                  <div className="mp-rule-row__desc" style={{ color: '#8A4A04' }}>
                    Ô này đang có tin rao ${fmt(existingOffer.price)} — đăng giá mới sẽ thay thế tin
                    cũ.
                  </div>
                )}

                {selectedOpponent && selectedOpponent.cash < cleanPrice && (
                  <div className="mp-rule-row__desc" style={{ color: '#9B0F2D' }}>
                    Lưu ý: {selectedOpponent.name} hiện chỉ có ${fmt(selectedOpponent.cash)} — họ sẽ
                    cần gom thêm tiền trước khi mua.
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="mp-sale-modal__foot">
          <button
            type="button"
            className="btn btn-cream"
            style={{ padding: '9px 14px', fontSize: 13.5 }}
            onClick={() => {
              soundEngine.play('click');
              onClose();
            }}
          >
            Hủy
          </button>
          <button
            type="button"
            className="btn btn-gold"
            style={{ flex: 1, padding: '10px 14px', fontSize: 14.5 }}
            disabled={!canSubmit}
            onClick={handleSubmit}
          >
            🏷️ Đăng rao bán ${fmt(cleanPrice)}
          </button>
        </div>
      </div>
    </div>
  );
}

export default SaleOfferModal;
