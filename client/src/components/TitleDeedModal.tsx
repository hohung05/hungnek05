import { useEffect, useState, type CSSProperties } from 'react';
import { Landmark, Minus, Plus, Tag, Trophy, X } from 'lucide-react';
import {
  GO_SALARY,
  GROUP_COLORS,
  GROUP_NAMES,
  GROUP_TILES,
  JAIL_FINE,
  RAILROAD_RENTS,
  TILES,
  UTILITY_MULTIPLIERS,
  isOwnable,
} from '@shared/boardData.js';
import {
  canBuildOn,
  canSellOn,
  canSellPropertyToBank,
  getEffectiveRent,
  getPropertyBankSellValue,
  hasFullGroup,
} from '@shared/engine.js';
import { getRingColor } from '@shared/cosmetics.js';
import type { GameAction, GameState, RuleCheck, TileDef } from '@shared/types';
import MascotAvatar from './MascotAvatar';
import '../styles/board.css';

export interface TitleDeedModalProps {
  tileIndex: number | null;
  game: GameState;
  myPlayerId: string;
  isMyTurn: boolean;
  onClose: () => void;
  onAction: (action: GameAction) => void;
  onOpenSellOffer?: (tileIndex: number) => void;
}

const LIGHT_HEADER_GROUPS = new Set(['lightblue', 'yellow']);
const FAIL_CHECK: RuleCheck = { ok: false };

function fmt(amount: number | undefined): string {
  return `$${Math.round(amount ?? 0).toLocaleString('en-US')}`;
}

function getHeaderBg(tile: TileDef): { bg: string; light: boolean } {
  if (tile.group && GROUP_COLORS[tile.group]) {
    return {
      bg: GROUP_COLORS[tile.group],
      light: LIGHT_HEADER_GROUPS.has(tile.group),
    };
  }
  switch (tile.type) {
    case 'go':
      return { bg: '#E63946', light: false };
    case 'jail':
      return { bg: '#334155', light: false };
    case 'airport':
      return { bg: '#0EA5E9', light: false };
    case 'festival':
      return { bg: '#D97706', light: false };
    case 'chance':
      return { bg: '#F7941D', light: false };
    case 'community':
      return { bg: '#2E86DE', light: false };
    case 'tax':
      return { bg: '#B5485D', light: false };
    default:
      return { bg: '#6C4F41', light: false };
  }
}

function getKicker(tile: TileDef): string {
  if (tile.type === 'property' || tile.type === 'railroad' || tile.type === 'utility') {
    return 'GIẤY CHỨNG NHẬN QUYỀN SỞ HỮU';
  }
  if (tile.type === 'airport') return 'SÂN BAY QUỐC TẾ • CHUYẾN BAY ĐẶC BIỆT';
  if (tile.type === 'festival') return 'GIẢI ĐẤU THẾ GIỚI • NHÂN TIỀN THUÊ';
  return 'Ô ĐẶC BIỆT • HASBRO CLASSIC';
}

export function TitleDeedModal({
  tileIndex,
  game,
  myPlayerId,
  isMyTurn,
  onClose,
  onAction,
  onOpenSellOffer,
}: TitleDeedModalProps) {
  const [confirmBankSell, setConfirmBankSell] = useState(false);

  useEffect(() => {
    setConfirmBankSell(false);
  }, [tileIndex]);

  if (tileIndex === null || tileIndex < 0 || tileIndex >= TILES.length) return null;

  const tile = TILES[tileIndex];
  if (!tile) return null;

  const ownable = isOwnable(tile);
  const prop = game.properties[tile.index];
  const owner = prop?.ownerId
    ? game.players.find((p) => p.id === prop.ownerId) ?? null
    : null;
  const me = game.players.find((p) => p.id === myPlayerId) ?? null;
  const ownedByMe = Boolean(owner && owner.id === myPlayerId);
  const ownerHex = owner ? getRingColor(owner.avatar.ringColor).hex : '#21bf60';
  const houses = prop?.houses ?? 0;
  const { bg, light } = getHeaderBg(tile);

  const isFestival = Boolean(game.festival && game.festival.tileIndex === tile.index);
  const festivalMult = isFestival && game.festival ? game.festival.multiplier : 1;

  const fullSet =
    tile.type === 'property' && owner && tile.group
      ? hasFullGroup(game, owner.id, tile.group)
      : false;

  const rrOwnedCount =
    tile.type === 'railroad' && owner
      ? GROUP_TILES.railroad.filter(
          (idx) => game.properties[idx]?.ownerId === owner.id
        ).length
      : 0;

  const utilOwnedCount =
    tile.type === 'utility' && owner
      ? GROUP_TILES.utility.filter(
          (idx) => game.properties[idx]?.ownerId === owner.id
        ).length
      : 0;

  const buildCheck: RuleCheck = ownedByMe
    ? canBuildOn(game, myPlayerId, tile.index)
    : FAIL_CHECK;
  const sellHouseCheck: RuleCheck = ownedByMe
    ? canSellOn(game, myPlayerId, tile.index)
    : FAIL_CHECK;
  const sellBankCheck: RuleCheck = ownedByMe
    ? canSellPropertyToBank(game, myPlayerId, tile.index)
    : FAIL_CHECK;

  const inDebt = game.pendingDebt?.playerId === myPlayerId;
  const bankSellValue = owner
    ? getPropertyBankSellValue(game, tile.index)
    : Math.floor((tile.price ?? 0) / 2);
  const liveRent = owner ? getEffectiveRent(game, tile.index) : tile.rents?.[0] ?? 0;

  const canOfferToPlayers = Boolean(
    ownedByMe &&
      me &&
      !me.bankrupt &&
      game.phase !== 'finished' &&
      game.phase !== 'auction'
  );

  const activeOfferOnTile = (game.saleOffers ?? []).find(
    (o) => o.tileIndex === tile.index && o.sellerId === myPlayerId
  );

  const disabledHint = (() => {
    if (!ownedByMe) return null;
    if (tile.type === 'property' && !buildCheck.ok && buildCheck.reason) {
      if (isMyTurn || inDebt) {
        return buildCheck.reason;
      }
      if ((me?.laps ?? 0) < 1) {
        return 'Cần đi qua vòng đầu tiên (qua ô GO) và vào đúng ô đất trong lượt của bạn mới được nâng cấp nhà.';
      }
      return buildCheck.reason;
    }
    if (!isMyTurn && !inDebt) {
      return 'Nâng cấp & bán cho Ngân hàng chỉ mở trong lượt của bạn (hoặc khi trả nợ). Bạn vẫn có thể rao bán cho người chơi khác!';
    }
    const reasons = [
      !sellHouseCheck.ok && houses > 0 ? sellHouseCheck.reason : null,
      !sellBankCheck.ok ? sellBankCheck.reason : null,
    ].filter(Boolean);
    return reasons[0] ?? null;
  })();

  const renderRentValue = (baseAmount: number) => {
    if (festivalMult > 1) {
      return (
        <span className="mpb-rent-row-boost">
          <span className="mpb-rent-base-strike mp-num">{fmt(baseAmount)}</span>
          <span className="mpb-rent-row-val mpb-rent-row-val--fest mp-num">
            {fmt(baseAmount * festivalMult)}
          </span>
        </span>
      );
    }
    return <span className="mpb-rent-row-val mp-num">{fmt(baseAmount)}</span>;
  };

  const renderSpecialRule = () => {
    switch (tile.type) {
      case 'go':
        return (
          <div className="mpb-deed-rule-note">
            Mỗi khi đi qua hoặc dừng lại ô <strong>GO (Xuất Phát)</strong>, bạn được
            Ngân hàng thưởng ngay <strong>+{fmt(GO_SALARY)}</strong>!
          </div>
        );
      case 'tax':
        return (
          <div className="mpb-deed-rule-note">
            Dừng tại <strong>{tile.viLabel ?? tile.name}</strong>, bạn phải nộp{' '}
            <strong>{fmt(tile.taxAmount)}</strong> cho Ngân hàng theo chuẩn Hasbro Classic
            C1009.
          </div>
        );
      case 'jail':
        return (
          <div className="mpb-deed-rule-note">
            Nếu đi ngang dừng lại, bạn chỉ đang <strong>ghé thăm</strong> (không bị phạt).
            Bạn sẽ bị đưa vào <strong>Trại Giam (#10)</strong> nếu tung đôi 3 lần liên tiếp
            hoặc rút phải thẻ <em>Đi Vào Tù</em>. Khi ở tù, bạn có 3 cách thoát:
            <ul>
              <li>
                <strong>Tung xúc xắc đôi</strong> (tối đa 3 lượt; lượt thứ 3 vẫn trượt sẽ
                bắt buộc đóng bảo lãnh {fmt(JAIL_FINE)} và đi theo số điểm vừa tung).
              </li>
              <li>
                Đóng tiền bảo lãnh <strong>{fmt(JAIL_FINE)}</strong> trước khi tung.
              </li>
              <li>
                Dùng thẻ <strong>Miễn Phí Ra Tù</strong> (từ Cơ Hội / Khí Vận).
              </li>
            </ul>
            Khi ở tù bạn vẫn được thu tiền thuê, xây nhà, rao bán và tham gia đấu giá.
          </div>
        );
      case 'airport':
        return (
          <div className="mpb-deed-rule-note">
            <strong>✈️ Chuyến Bay Toàn Bản Đồ!</strong> Khi dừng tại{' '}
            <strong>Sân Bay (#20)</strong>, bạn sẽ cất cánh vào{' '}
            <strong>lượt tiếp theo</strong>:
            <ul>
              <li>
                Chọn bay thẳng tới <strong>bất kỳ ô nào</strong> trên bàn cờ (chạm trực tiếp
                trên bàn 3D hoặc chọn nhanh từ thẻ lên máy bay).
              </li>
              <li>
                Đường bay theo chiều kim đồng hồ: bay tới ô từ <strong>#0 đến #19</strong>{' '}
                (qua hoặc dừng tại GO) vẫn nhận ngay <strong>+{fmt(GO_SALARY)}</strong>!
              </li>
              <li>
                Bạn cũng có thể chọn tung xúc xắc bình thường nếu không muốn bay.
              </li>
            </ul>
          </div>
        );
      case 'festival': {
        const hostedTile =
          game.festival && TILES[game.festival.tileIndex]
            ? TILES[game.festival.tileIndex]
            : null;
        const nextMult = Math.min(5, (game.festivalHostCount ?? 0) + 2);
        return (
          <div className="mpb-deed-rule-note">
            <strong>🏆 Đấu Trường Giải Đấu Thế Giới!</strong> Khi dừng tại đây:
            <ul>
              <li>
                Chọn <strong>1 ô đất bạn đang sở hữu</strong> để tổ chức Giải Đấu và nhân
                tiền thuê lên gấp bội!
              </li>
              <li>
                Hệ số tăng dần sau mỗi lần tổ chức trong trận:{' '}
                <strong>×2 → ×3 → ×4 → ×5</strong> (tối đa ×5). Lần kế tiếp sẽ là{' '}
                <strong>×{nextMult}</strong>!
              </li>
              <li>
                Hiệu lực kéo dài cho tới khi có người chơi khác dừng tại #30 và chuyển Giải
                Đấu sang ô mới.
              </li>
            </ul>
            {hostedTile && game.festival && (
              <div className="mpb-deed-festival-now">
                <Trophy size={14} strokeWidth={2.6} />
                <span>
                  Đang tổ chức tại: <strong>{hostedTile.name}</strong> (×
                  {game.festival.multiplier})
                </span>
              </div>
            )}
          </div>
        );
      }
      case 'chance':
        return (
          <div className="mpb-deed-rule-note">
            Rút lá trên cùng của bộ <strong>16 thẻ Cơ Hội (Chance)</strong> chuẩn
            Hasbro Classic và thực hiện theo hướng dẫn trên thẻ.
          </div>
        );
      case 'community':
        return (
          <div className="mpb-deed-rule-note">
            Rút lá trên cùng của bộ <strong>16 thẻ Khí Vận (Community Chest)</strong>{' '}
            chuẩn Hasbro Classic và thực hiện theo hướng dẫn trên thẻ.
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div
      className="mpb-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Thông tin ô ${tile.name}`}
      onClick={onClose}
    >
      <div className="mpb-deed-card" onClick={(e) => e.stopPropagation()}>
        <div className="mpb-deed-inner">
          <div
            className={`mpb-deed-header ${light ? 'is-light' : ''}`}
            style={{ '--mpb-swatch': bg } as CSSProperties}
          >
            <button
              type="button"
              className="mpb-modal-close"
              onClick={onClose}
              aria-label="Đóng"
            >
              <X size={16} strokeWidth={3} />
            </button>
            <div className="mpb-deed-kicker">{getKicker(tile)}</div>
            <div className="mpb-deed-name">{tile.name}</div>
            <div className="mpb-deed-group">
              #{tile.index}
              {tile.group && GROUP_NAMES[tile.group]
                ? ` • Nhóm ${GROUP_NAMES[tile.group]}`
                : tile.viLabel
                  ? ` • ${tile.viLabel}`
                  : ''}
            </div>
          </div>

          <div className="mpb-deed-body">
            {isFestival && (
              <div className="mpb-deed-festival-banner">
                <Trophy size={15} strokeWidth={2.7} />
                <span>
                  ĐANG TỔ CHỨC GIẢI ĐẤU (TIỀN THUÊ ×{festivalMult})
                </span>
              </div>
            )}

            {ownable && (
              <div className="mpb-deed-owner">
                {owner ? (
                  <>
                    <div className="mpb-deed-owner-left">
                      <MascotAvatar avatar={owner.avatar} size={28} showRing />
                      <span className="mpb-deed-owner-name">
                        {owner.name}
                        {ownedByMe ? ' (Bạn)' : ''}
                      </span>
                    </div>
                    {houses === 5 ? (
                      <span
                        className="mp-deed-house-badge"
                        style={{ '--owner-color': ownerHex } as CSSProperties}
                      >
                        <span className="mp-houses-mini" aria-hidden="true">
                          <span className="mp-h-pip mp-h-pip--hotel" />
                        </span>
                        <span>1 Khách sạn</span>
                      </span>
                    ) : houses > 0 ? (
                      <span
                        className="mp-deed-house-badge"
                        style={{ '--owner-color': ownerHex } as CSSProperties}
                      >
                        <span className="mp-houses-mini" aria-hidden="true">
                          {Array.from({ length: houses }).map((_, i) => (
                            <span key={i} className="mp-h-pip" />
                          ))}
                        </span>
                        <span>{houses} Nhà</span>
                      </span>
                    ) : fullSet ? (
                      <span className="mpb-badge mpb-badge--mint">Trọn bộ ×2</span>
                    ) : (
                      <span className="mpb-badge mpb-badge--gold">Đã sở hữu</span>
                    )}
                  </>
                ) : (
                  <div
                    className="mpb-deed-owner-left"
                    style={{ width: '100%', justifyContent: 'space-between' }}
                  >
                    <span>Chưa có chủ sở hữu</span>
                    <span className="mpb-badge mpb-badge--mint mp-num">
                      Giá {fmt(tile.price)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {activeOfferOnTile && (
              <div className="mpb-deed-offer-pill">
                <span>
                  🏷️ Đang rao bán giá{' '}
                  <strong className="mp-num">{fmt(activeOfferOnTile.price)}</strong>
                </span>
                <button
                  type="button"
                  className="mpb-deed-offer-cancel"
                  onClick={() =>
                    onAction({ type: 'CANCEL_SALE_OFFER', offerId: activeOfferOnTile.id })
                  }
                >
                  Hủy rao
                </button>
              </div>
            )}

            {tile.type === 'property' && tile.rents && (
              <>
                <div className="mpb-rent-table">
                  <div
                    className={`mpb-rent-row ${
                      owner && houses === 0 && !fullSet ? 'is-active' : ''
                    }`}
                  >
                    <span>Tiền thuê gốc</span>
                    {renderRentValue(tile.rents[0])}
                  </div>
                  <div
                    className={`mpb-rent-row ${
                      owner && houses === 0 && fullSet ? 'is-active' : ''
                    }`}
                  >
                    <span>Trọn bộ màu (2×)</span>
                    {renderRentValue(tile.rents[0] * 2)}
                  </div>
                  <div className="mpb-rent-divider" />
                  {[1, 2, 3, 4].map((count) => (
                    <div
                      key={count}
                      className={`mpb-rent-row ${
                        owner && houses === count ? 'is-active' : ''
                      }`}
                    >
                      <span>Với {count} Nhà</span>
                      {renderRentValue(tile.rents![count])}
                    </div>
                  ))}
                  <div
                    className={`mpb-rent-row ${owner && houses === 5 ? 'is-active' : ''}`}
                  >
                    <span>Với Khách sạn</span>
                    {renderRentValue(tile.rents[5])}
                  </div>
                </div>

                <div className="mpb-deed-costs">
                  <div className="mpb-deed-cost-box">
                    <span className="mpb-deed-cost-lbl">Giá mua</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(tile.price)}</span>
                  </div>
                  <div className="mpb-deed-cost-box">
                    <span className="mpb-deed-cost-lbl">Xây nhà / KS</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(tile.houseCost)}</span>
                  </div>
                  <div className="mpb-deed-cost-box">
                    <span className="mpb-deed-cost-lbl">Bán Ngân hàng (50%)</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(bankSellValue)}</span>
                  </div>
                  <div className="mpb-deed-cost-box">
                    <span className="mpb-deed-cost-lbl">
                      {owner ? 'Tiền thuê hiện tại' : 'Thuê khởi điểm'}
                    </span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(liveRent)}</span>
                  </div>
                </div>
              </>
            )}

            {tile.type === 'railroad' && (
              <>
                <div className="mpb-rent-table">
                  {RAILROAD_RENTS.map((rent, idx) => {
                    const count = idx + 1;
                    return (
                      <div
                        key={count}
                        className={`mpb-rent-row ${
                          owner && rrOwnedCount === count ? 'is-active' : ''
                        }`}
                      >
                        <span>Sở hữu {count} Nhà Ga</span>
                        {renderRentValue(rent)}
                      </div>
                    );
                  })}
                </div>
                <div className="mpb-deed-costs">
                  <div className="mpb-deed-cost-box">
                    <span className="mpb-deed-cost-lbl">Giá mua</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(tile.price)}</span>
                  </div>
                  <div className="mpb-deed-cost-box">
                    <span className="mpb-deed-cost-lbl">Bán Ngân hàng (50%)</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(bankSellValue)}</span>
                  </div>
                </div>
              </>
            )}

            {tile.type === 'utility' && (
              <>
                <div className="mpb-rent-table">
                  {UTILITY_MULTIPLIERS.map((mult, idx) => {
                    const count = idx + 1;
                    const boosted = mult * festivalMult;
                    return (
                      <div
                        key={mult}
                        className={`mpb-rent-row ${
                          owner && utilOwnedCount === count ? 'is-active' : ''
                        }`}
                      >
                        <span>Sở hữu {count} Tiện Ích</span>
                        {festivalMult > 1 ? (
                          <span className="mpb-rent-row-boost">
                            <span className="mpb-rent-base-strike">{mult}×</span>
                            <span className="mpb-rent-row-val mpb-rent-row-val--fest">
                              {boosted}× xúc xắc
                            </span>
                          </span>
                        ) : (
                          <span className="mpb-rent-row-val">{mult}× xúc xắc</span>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="mpb-deed-costs">
                  <div className="mpb-deed-cost-box">
                    <span className="mpb-deed-cost-lbl">Giá mua</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(tile.price)}</span>
                  </div>
                  <div className="mpb-deed-cost-box">
                    <span className="mpb-deed-cost-lbl">Bán Ngân hàng (50%)</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(bankSellValue)}</span>
                  </div>
                </div>
              </>
            )}

            {!ownable && renderSpecialRule()}

            {ownedByMe && (
              <>
                {confirmBankSell ? (
                  <div className="mpb-deed-confirm-box">
                    <div className="mpb-deed-confirm-msg">
                      Bán <strong>{tile.name}</strong>
                      {houses > 0
                        ? houses === 5
                          ? ' (gồm 1 Khách sạn)'
                          : ` (gồm ${houses} Nhà)`
                        : ''}{' '}
                      cho Ngân hàng lấy{' '}
                      <strong className="mp-num">+{fmt(bankSellValue)}</strong>?
                    </div>
                    <div className="mpb-btn-row">
                      <button
                        type="button"
                        className="mpb-jbtn mpb-jbtn--cream mpb-jbtn--sm"
                        onClick={() => setConfirmBankSell(false)}
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        className="mpb-jbtn mpb-jbtn--coral mpb-jbtn--sm"
                        style={{ flex: 1.5 }}
                        disabled={!sellBankCheck.ok}
                        onClick={() => {
                          onAction({ type: 'SELL_PROPERTY_BANK', tileIndex: tile.index });
                          setConfirmBankSell(false);
                          onClose();
                        }}
                      >
                        <Landmark size={13} strokeWidth={2.6} />
                        Xác nhận bán (+{fmt(bankSellValue)})
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mpb-deed-actions">
                    {tile.type === 'property' && (
                      <button
                        type="button"
                        className="mpb-jbtn mpb-jbtn--mint mpb-jbtn--sm"
                        disabled={!buildCheck.ok}
                        title={buildCheck.reason}
                        onClick={() =>
                          onAction({ type: 'BUILD_HOUSE', tileIndex: tile.index })
                        }
                      >
                        <Plus size={14} strokeWidth={2.9} />
                        {houses === 4 ? 'Nâng KS' : 'Nâng cấp'} ({fmt(tile.houseCost)})
                      </button>
                    )}

                    {tile.type === 'property' && houses > 0 && (
                      <button
                        type="button"
                        className="mpb-jbtn mpb-jbtn--gold mpb-jbtn--sm"
                        disabled={!sellHouseCheck.ok}
                        title={sellHouseCheck.reason}
                        onClick={() =>
                          onAction({ type: 'SELL_HOUSE', tileIndex: tile.index })
                        }
                      >
                        <Minus size={14} strokeWidth={2.9} />
                        {houses === 5 ? 'Bán KS' : 'Bán 1 nhà'} (+
                        {fmt(Math.floor((tile.houseCost ?? 0) / 2))})
                      </button>
                    )}

                    <button
                      type="button"
                      className="mpb-jbtn mpb-jbtn--coral mpb-jbtn--sm"
                      disabled={!sellBankCheck.ok}
                      title={sellBankCheck.reason}
                      onClick={() => setConfirmBankSell(true)}
                    >
                      <Landmark size={13} strokeWidth={2.6} />
                      Bán NH (+{fmt(bankSellValue)})
                    </button>

                    <button
                      type="button"
                      className="mpb-jbtn mpb-jbtn--sky mpb-jbtn--sm"
                      disabled={!canOfferToPlayers}
                      onClick={() => {
                        onOpenSellOffer?.(tile.index);
                        onClose();
                      }}
                    >
                      <Tag size={13} strokeWidth={2.6} />
                      Bán cho người chơi
                    </button>
                  </div>
                )}

                {disabledHint && <div className="mpb-deed-hint">{disabledHint}</div>}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default TitleDeedModal;
