import { X, Plus, Minus, Lock, Unlock } from 'lucide-react';
import {
  GO_SALARY,
  GROUP_COLORS,
  GROUP_NAMES,
  GROUP_TILES,
  JAIL_FINE,
  RAILROAD_RENTS,
  TILES,
  UTILITY_MULTIPLIERS,
  getMortgageInterest,
  getUnmortgageCost,
  isOwnable,
} from '@shared/boardData.js';
import {
  canBuildOn,
  canMortgage,
  canSellOn,
  canUnmortgage,
  hasFullGroup,
} from '@shared/engine.js';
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
      return { bg: '#F3761D', light: false };
    case 'freeparking':
      return { bg: '#FF9F43', light: true };
    case 'gotojail':
      return { bg: '#2B6CB0', light: false };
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
  return 'Ô ĐẶC BIỆT • HASBRO CLASSIC';
}

export function TitleDeedModal({
  tileIndex,
  game,
  myPlayerId,
  isMyTurn,
  onClose,
  onAction,
}: TitleDeedModalProps) {
  if (tileIndex === null || tileIndex < 0 || tileIndex >= TILES.length) return null;

  const tile = TILES[tileIndex];
  if (!tile) return null;

  const ownable = isOwnable(tile);
  const prop = game.properties[tile.index];
  const owner = prop?.ownerId
    ? game.players.find((p) => p.id === prop.ownerId) ?? null
    : null;
  const ownedByMe = Boolean(owner && owner.id === myPlayerId);
  const houses = prop?.houses ?? 0;
  const mortgaged = Boolean(prop?.mortgaged);
  const { bg, light } = getHeaderBg(tile);

  const fullSet =
    tile.type === 'property' && owner && tile.group
      ? hasFullGroup(game, owner.id, tile.group)
      : false;

  const rrOwnedCount =
    tile.type === 'railroad' && owner
      ? GROUP_TILES.railroad.filter(
          (idx) => game.properties[idx]?.ownerId === owner.id,
        ).length
      : 0;

  const utilOwnedCount =
    tile.type === 'utility' && owner
      ? GROUP_TILES.utility.filter(
          (idx) => game.properties[idx]?.ownerId === owner.id,
        ).length
      : 0;

  const buildCheck: RuleCheck = ownedByMe
    ? canBuildOn(game, myPlayerId, tile.index)
    : FAIL_CHECK;
  const sellCheck: RuleCheck = ownedByMe
    ? canSellOn(game, myPlayerId, tile.index)
    : FAIL_CHECK;
  const mortgageCheck: RuleCheck = ownedByMe
    ? canMortgage(game, myPlayerId, tile.index)
    : FAIL_CHECK;
  const unmortgageCheck: RuleCheck = ownedByMe
    ? canUnmortgage(game, myPlayerId, tile.index)
    : FAIL_CHECK;

  const inDebt = game.pendingDebt?.playerId === myPlayerId;
  const unmortgageCost = getUnmortgageCost(tile);
  const mortgageInterest = getMortgageInterest(tile);

  const disabledHint = (() => {
    if (!ownedByMe) return null;
    if (!isMyTurn && !inDebt) return 'Chỉ quản lý tài sản trong lượt của bạn.';
    const reasons = [
      !buildCheck.ok && tile.type === 'property' && !mortgaged ? buildCheck.reason : null,
      !sellCheck.ok && houses > 0 ? sellCheck.reason : null,
      !mortgageCheck.ok && !mortgaged ? mortgageCheck.reason : null,
      !unmortgageCheck.ok && mortgaged ? unmortgageCheck.reason : null,
    ].filter(Boolean);
    return reasons[0] ?? null;
  })();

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
            {game.rules.freeParkingPot && (
              <span> (Phòng này đang bật gom thuế vào Quỹ Đỗ Xe Miễn Phí.)</span>
            )}
          </div>
        );
      case 'jail':
        return (
          <div className="mpb-deed-rule-note">
            Nếu đi ngang dừng lại, bạn chỉ đang <strong>ghé thăm</strong> (không bị
            phạt). Nếu bị giam trong <strong>Nhà Tù</strong>, bạn có 3 cách thoát:
            <ul>
              <li>
                Tung được <strong>xúc xắc đôi</strong> (tối đa 3 lượt; lần thứ 3 vẫn
                trượt sẽ bắt buộc nộp {fmt(JAIL_FINE)} và đi tiếp).
              </li>
              <li>
                Nộp tiền bảo lãnh <strong>{fmt(JAIL_FINE)}</strong> trước khi tung.
              </li>
              <li>
                Dùng thẻ <strong>Miễn Phí Ra Tù</strong> (Cơ Hội / Khí Vận).
              </li>
            </ul>
            Khi ở tù bạn vẫn được thu tiền thuê, xây nhà, giao dịch và đấu giá.
          </div>
        );
      case 'gotojail':
        return (
          <div className="mpb-deed-rule-note">
            Đi thẳng vào <strong>Nhà Tù (ô #10)</strong>, kết thúc lượt ngay lập tức và{' '}
            <strong>không</strong> nhận {fmt(GO_SALARY)} khi đi qua GO.
          </div>
        );
      case 'freeparking':
        return (
          <div className="mpb-deed-rule-note">
            {game.rules.freeParkingPot ? (
              <>
                Ô nghỉ ngơi an toàn! Phòng này bật <strong>Quỹ Đỗ Xe Miễn Phí</strong>{' '}
                — hiện đang có <strong>{fmt(game.freeParkingPot)}</strong> cho người dừng
                lại.
              </>
            ) : (
              <>
                Ô nghỉ ngơi hoàn toàn an toàn theo chuẩn Hasbro Classic: không mất tiền
                và cũng không nhận thêm tiền thưởng.
              </>
            )}
          </div>
        );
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
            style={{ '--mpb-swatch': bg } as React.CSSProperties}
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
                    {mortgaged ? (
                      <span className="mpb-badge mpb-badge--danger">Đang thế chấp</span>
                    ) : houses === 5 ? (
                      <span className="mpb-badge mpb-badge--danger">1 Khách sạn</span>
                    ) : houses > 0 ? (
                      <span className="mpb-badge mpb-badge--mint">{houses} Nhà</span>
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

            {tile.type === 'property' && tile.rents && (
              <>
                <div className="mpb-rent-table">
                  <div
                    className={`mpb-rent-row ${
                      owner && !mortgaged && houses === 0 && !fullSet ? 'is-active' : ''
                    }`}
                  >
                    <span>Tiền thuê gốc</span>
                    <span className="mpb-rent-row-val mp-num">{fmt(tile.rents[0])}</span>
                  </div>
                  <div
                    className={`mpb-rent-row ${
                      owner && !mortgaged && houses === 0 && fullSet ? 'is-active' : ''
                    }`}
                  >
                    <span>Trọn bộ màu (2×)</span>
                    <span className="mpb-rent-row-val mp-num">{fmt(tile.rents[0] * 2)}</span>
                  </div>
                  <div className="mpb-rent-divider" />
                  {[1, 2, 3, 4].map((count) => (
                    <div
                      key={count}
                      className={`mpb-rent-row ${
                        owner && !mortgaged && houses === count ? 'is-active' : ''
                      }`}
                    >
                      <span>Với {count} Nhà</span>
                      <span className="mpb-rent-row-val mp-num">{fmt(tile.rents![count])}</span>
                    </div>
                  ))}
                  <div
                    className={`mpb-rent-row ${
                      owner && !mortgaged && houses === 5 ? 'is-active' : ''
                    }`}
                  >
                    <span>Với Khách sạn</span>
                    <span className="mpb-rent-row-val mp-num">{fmt(tile.rents[5])}</span>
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
                    <span className="mpb-deed-cost-lbl">Thế chấp</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(tile.mortgage)}</span>
                  </div>
                  <div className="mpb-deed-cost-box">
                    <span className="mpb-deed-cost-lbl">Chuộc (+{fmt(mortgageInterest)})</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(unmortgageCost)}</span>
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
                          owner && !mortgaged && rrOwnedCount === count ? 'is-active' : ''
                        }`}
                      >
                        <span>Sở hữu {count} Nhà Ga</span>
                        <span className="mpb-rent-row-val mp-num">{fmt(rent)}</span>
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
                    <span className="mpb-deed-cost-lbl">Thế chấp</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(tile.mortgage)}</span>
                  </div>
                  <div className="mpb-deed-cost-box" style={{ gridColumn: 'span 2' }}>
                    <span className="mpb-deed-cost-lbl">
                      Giá chuộc (+10% = +{fmt(mortgageInterest)})
                    </span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(unmortgageCost)}</span>
                  </div>
                </div>
              </>
            )}

            {tile.type === 'utility' && (
              <>
                <div className="mpb-rent-table">
                  {UTILITY_MULTIPLIERS.map((mult, idx) => {
                    const count = idx + 1;
                    return (
                      <div
                        key={mult}
                        className={`mpb-rent-row ${
                          owner && !mortgaged && utilOwnedCount === count ? 'is-active' : ''
                        }`}
                      >
                        <span>Sở hữu {count} Tiện Ích</span>
                        <span className="mpb-rent-row-val">{mult}× xúc xắc</span>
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
                    <span className="mpb-deed-cost-lbl">Thế chấp</span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(tile.mortgage)}</span>
                  </div>
                  <div className="mpb-deed-cost-box" style={{ gridColumn: 'span 2' }}>
                    <span className="mpb-deed-cost-lbl">
                      Giá chuộc (+10% làm tròn lên = +{fmt(mortgageInterest)})
                    </span>
                    <span className="mpb-deed-cost-val mp-num">{fmt(unmortgageCost)}</span>
                  </div>
                </div>
              </>
            )}

            {!ownable && renderSpecialRule()}

            {ownedByMe && (
              <>
                <div className="mpb-deed-actions">
                  {tile.type === 'property' && (
                    <>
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
                        {houses === 4 ? 'Xây KS' : 'Xây nhà'} ({fmt(tile.houseCost)})
                      </button>
                      <button
                        type="button"
                        className="mpb-jbtn mpb-jbtn--gold mpb-jbtn--sm"
                        disabled={!sellCheck.ok}
                        title={sellCheck.reason}
                        onClick={() =>
                          onAction({ type: 'SELL_HOUSE', tileIndex: tile.index })
                        }
                      >
                        <Minus size={14} strokeWidth={2.9} />
                        {houses === 5 ? 'Bán KS' : 'Bán nhà'} (+
                        {fmt(Math.floor((tile.houseCost ?? 0) / 2))})
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="mpb-jbtn mpb-jbtn--coral mpb-jbtn--sm"
                    disabled={!mortgageCheck.ok}
                    title={mortgageCheck.reason}
                    onClick={() => onAction({ type: 'MORTGAGE', tileIndex: tile.index })}
                  >
                    <Lock size={13} strokeWidth={2.6} />
                    Thế chấp (+{fmt(tile.mortgage)})
                  </button>
                  <button
                    type="button"
                    className="mpb-jbtn mpb-jbtn--sky mpb-jbtn--sm"
                    disabled={!unmortgageCheck.ok}
                    title={unmortgageCheck.reason}
                    onClick={() =>
                      onAction({ type: 'UNMORTGAGE', tileIndex: tile.index })
                    }
                  >
                    <Unlock size={13} strokeWidth={2.6} />
                    Chuộc (-{fmt(unmortgageCost)})
                  </button>
                </div>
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
