import { useMemo, useRef, useEffect, useState, type FormEvent } from 'react';
import { BookOpen, MessageCircle, Search, Send, Table2, X } from 'lucide-react';
import type { ChatMessage, GameState, TileDef, TileGroup } from '@shared/types';
import {
  GROUP_COLORS,
  GROUP_NAMES,
  TILES,
  getUnmortgageCost,
  isOwnable,
} from '@shared/boardData.js';
import { EMOTES } from '@shared/cosmetics.js';
import { soundEngine } from '../audio/soundEngine';

export interface LogAndRulesSheetProps {
  open: boolean;
  game: GameState;
  myPlayerId: string;
  chats: ChatMessage[];
  onClose: () => void;
  onSelectTile: (tileIndex: number) => void;
  onSendChat: (text: string) => void;
  onSendEmote: (emote: string) => void;
}

type TabKey = 'feed' | 'prices' | 'rules';

type FilterGroup = 'all' | 'ownable' | TileGroup | 'special';

interface FeedEntry {
  key: string;
  kind: 'log' | 'chat';
  time: number;
  order: number;
  text: string;
  tone?: 'good' | 'bad' | 'card' | 'trade' | 'neutral';
  senderId?: string;
  senderName?: string;
}

const FILTER_OPTIONS: Array<{ id: FilterGroup; label: string }> = [
  { id: 'all', label: 'Tất cả (40)' },
  { id: 'ownable', label: 'Có thể mua (28)' },
  { id: 'brown', label: 'Nâu' },
  { id: 'lightblue', label: 'Xanh Nhạt' },
  { id: 'pink', label: 'Hồng' },
  { id: 'orange', label: 'Cam' },
  { id: 'red', label: 'Đỏ' },
  { id: 'yellow', label: 'Vàng' },
  { id: 'green', label: 'Xanh Lá' },
  { id: 'darkblue', label: 'Xanh Đậm' },
  { id: 'railroad', label: 'Nhà Ga' },
  { id: 'utility', label: 'Tiện Ích' },
  { id: 'special', label: 'Đặc biệt' },
];

function classifyLogTone(type?: string, text?: string): FeedEntry['tone'] {
  const t = (type ?? '').toLowerCase();
  if (
    t === 'buy' ||
    t === 'pass_go' ||
    t === 'cash_gain' ||
    t === 'build' ||
    t === 'win' ||
    t === 'auction_win' ||
    t === 'jail_free' ||
    t === 'good'
  ) {
    return 'good';
  }
  if (
    t === 'rent' ||
    t === 'tax' ||
    t === 'cash_loss' ||
    t === 'jail' ||
    t === 'bankrupt' ||
    t === 'mortgage' ||
    t === 'bad'
  ) {
    return 'bad';
  }
  if (t === 'card' || t === 'doubles' || t === 'auction_start' || t === 'bid') return 'card';
  if (t === 'trade' || t === 'trade_offer' || t === 'trade_accept') return 'trade';
  if (text && (text.includes('+$') || text.includes('nhận $'))) return 'good';
  if (text && (text.includes('-$') || text.includes('phá sản') || text.includes('vào tù'))) return 'bad';
  return 'neutral';
}

function fmt(amount: number | null | undefined): string {
  return (amount ?? 0).toLocaleString('en-US');
}

function getSpecialNote(tile: TileDef): string {
  switch (tile.type) {
    case 'go':
      return 'Đi qua / dừng: +$200';
    case 'community':
      return 'Rút thẻ Khí Vận';
    case 'chance':
      return 'Rút thẻ Cơ Hội';
    case 'tax':
      return `Nộp thuế $${fmt(tile.taxAmount)}`;
    case 'jail':
      return 'Ở tù / Thăm tù';
    case 'freeparking':
      return 'Đỗ xe miễn phí';
    case 'gotojail':
      return 'Vào thẳng tù (không +$200)';
    default:
      return '';
  }
}

export function LogAndRulesSheet({
  open,
  game,
  myPlayerId,
  chats,
  onClose,
  onSelectTile,
  onSendChat,
  onSendEmote,
}: LogAndRulesSheetProps) {
  const [tab, setTab] = useState<TabKey>('feed');
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<FilterGroup>('all');
  const [chatText, setChatText] = useState('');
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  const feed = useMemo<FeedEntry[]>(() => {
    const items: FeedEntry[] = [];
    const logs = Array.isArray(game.logs) ? game.logs : [];
    logs.forEach((entry, idx) => {
      items.push({
        key: `log-${entry.id ?? idx}`,
        kind: 'log',
        time: typeof entry.time === 'number' ? entry.time : idx,
        order: idx,
        text: entry.text,
        tone: classifyLogTone(entry.kind, entry.text),
      });
    });
    chats.forEach((c, idx) => {
      items.push({
        key: `chat-${c.id ?? idx}`,
        kind: 'chat',
        time: typeof c.time === 'number' ? c.time : Date.now(),
        order: logs.length + idx,
        text: c.text,
        senderId: c.playerId,
        senderName: c.name,
      });
    });
    items.sort((a, b) => (a.time !== b.time ? a.time - b.time : a.order - b.order));
    return items.slice(-120);
  }, [game.logs, chats]);

  useEffect(() => {
    if (open && tab === 'feed') {
      feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, tab, feed.length]);

  const filteredTiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TILES.filter((tile) => {
      if (groupFilter === 'ownable' && !isOwnable(tile)) return false;
      if (groupFilter === 'special' && isOwnable(tile)) return false;
      if (
        groupFilter !== 'all' &&
        groupFilter !== 'ownable' &&
        groupFilter !== 'special' &&
        tile.group !== groupFilter
      ) {
        return false;
      }
      if (!q) return true;
      const gName = tile.group ? GROUP_NAMES[tile.group].toLowerCase() : '';
      return (
        tile.name.toLowerCase().includes(q) ||
        (tile.viLabel ?? '').toLowerCase().includes(q) ||
        gName.includes(q) ||
        String(tile.index) === q
      );
    });
  }, [query, groupFilter]);

  if (!open) return null;

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;
    soundEngine.play('click');
    onSendChat(trimmed);
    setChatText('');
  };

  return (
    <div className="mp-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div className="mp-sheet mp-sheet--tall" onClick={(e) => e.stopPropagation()}>
        <div className="mp-sheet-handle" />
        <div className="mp-sheet-head">
          <h3 className="mp-sheet-title">Nhật ký &amp; Luật chơi</h3>
          <button type="button" className="mp-close-btn" onClick={onClose} aria-label="Đóng">
            <X size={16} strokeWidth={2.8} />
          </button>
        </div>

        <div className="mp-tabs">
          <button
            type="button"
            className={`mp-tab ${tab === 'feed' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.play('click');
              setTab('feed');
            }}
          >
            <MessageCircle size={13} />
            Nhật ký &amp; Chat
          </button>
          <button
            type="button"
            className={`mp-tab ${tab === 'prices' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.play('click');
              setTab('prices');
            }}
          >
            <Table2 size={13} />
            Bảng giá chuẩn
          </button>
          <button
            type="button"
            className={`mp-tab ${tab === 'rules' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.play('click');
              setTab('rules');
            }}
          >
            <BookOpen size={13} />
            Luật chơi
          </button>
        </div>

        {tab === 'feed' && (
          <div className="mp-feed-wrap">
            <div className="mp-feed-list">
              {feed.length === 0 ? (
                <div className="mp-empty">Chưa có diễn biến nào. Bắt đầu tung xúc xắc thôi!</div>
              ) : (
                feed.map((item) =>
                  item.kind === 'chat' ? (
                    <div
                      key={item.key}
                      className={`mp-chat-bubble ${
                        item.senderId === myPlayerId ? 'mp-chat-bubble--me' : ''
                      }`}
                    >
                      <div className="mp-chat-bubble__who">{item.senderName}</div>
                      <div>{item.text}</div>
                    </div>
                  ) : (
                    <div
                      key={item.key}
                      className={`mp-log-item ${
                        item.tone && item.tone !== 'neutral' ? `mp-log-item--${item.tone}` : ''
                      }`}
                    >
                      {item.text}
                    </div>
                  )
                )
              )}
              <div ref={feedEndRef} />
            </div>

            <div className="mp-chat-bar">
              <div className="mp-emote-row no-scrollbar">
                {EMOTES.map((em) => (
                  <button
                    key={em}
                    type="button"
                    className="mp-emote-btn"
                    onClick={() => {
                      onSendEmote(em);
                    }}
                    aria-label={`Gửi cảm xúc ${em}`}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <form style={{ display: 'flex', gap: 6 }} onSubmit={handleSend}>
                <input
                  type="text"
                  className="mp-text-input"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Nhắn tin cho cả phòng..."
                  maxLength={160}
                />
                <button
                  type="submit"
                  className="btn btn-sky"
                  style={{ padding: '8px 12px', display: 'inline-flex', alignItems: 'center' }}
                  disabled={!chatText.trim()}
                  aria-label="Gửi tin nhắn"
                >
                  <Send size={15} />
                </button>
              </form>
            </div>
          </div>
        )}

        {tab === 'prices' && (
          <div className="mp-sheet-body">
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                <Search
                  size={14}
                  style={{
                    position: 'absolute',
                    left: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--mp-soft-ink)',
                  }}
                />
                <input
                  type="text"
                  className="mp-text-input"
                  style={{ width: '100%', paddingLeft: 30, fontSize: 12.5 }}
                  placeholder="Tìm tên ô, nhóm màu, số ô..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>

            <div className="mp-player-pills no-scrollbar">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`mp-ppill ${groupFilter === opt.id ? 'is-active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: 11 }}
                  onClick={() => {
                    soundEngine.play('click');
                    setGroupFilter(opt.id);
                  }}
                >
                  {opt.id !== 'all' &&
                    opt.id !== 'ownable' &&
                    opt.id !== 'special' && (
                      <span
                        className="mp-swatch"
                        style={{
                          width: 10,
                          height: 10,
                          background: GROUP_COLORS[opt.id],
                        }}
                      />
                    )}
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="mp-rule-row__desc">
              Chạm vào bất kỳ dòng nào để xem Giấy chứng nhận chi tiết (chuẩn Hasbro C1009).
            </div>

            <div className="mp-table-wrap">
              <table className="mp-price-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Tên ô</th>
                    <th>Mua</th>
                    <th>Gốc</th>
                    <th>2×</th>
                    <th>1H</th>
                    <th>2H</th>
                    <th>3H</th>
                    <th>4H</th>
                    <th>KS</th>
                    <th>Nhà</th>
                    <th>Cầm</th>
                    <th>Chuộc</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTiles.map((tile) => {
                    const color = tile.group ? GROUP_COLORS[tile.group] : '#d9cbb8';
                    const rents = tile.rents;
                    const unmort = tile.mortgage ? getUnmortgageCost(tile) : null;
                    return (
                      <tr
                        key={tile.index}
                        onClick={() => {
                          soundEngine.play('click');
                          onSelectTile(tile.index);
                        }}
                      >
                        <td style={{ color: 'var(--mp-muted)' }}>{tile.index}</td>
                        <td>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <span
                              className="mp-swatch"
                              style={{ width: 10, height: 10, background: color }}
                            />
                            <span style={{ fontWeight: 900 }}>{tile.name}</span>
                          </span>
                        </td>
                        {tile.type === 'property' && rents ? (
                          <>
                            <td>${fmt(tile.price)}</td>
                            <td>${fmt(rents[0])}</td>
                            <td>${fmt(rents[0] * 2)}</td>
                            <td>${fmt(rents[1])}</td>
                            <td>${fmt(rents[2])}</td>
                            <td>${fmt(rents[3])}</td>
                            <td>${fmt(rents[4])}</td>
                            <td>${fmt(rents[5])}</td>
                            <td>${fmt(tile.houseCost)}</td>
                            <td>${fmt(tile.mortgage)}</td>
                            <td>${fmt(unmort)}</td>
                          </>
                        ) : tile.type === 'railroad' ? (
                          <>
                            <td>${fmt(tile.price)}</td>
                            <td colSpan={7} style={{ textAlign: 'center', color: 'var(--mp-muted)' }}>
                              1–4 ga: $25 / $50 / $100 / $200
                            </td>
                            <td>—</td>
                            <td>${fmt(tile.mortgage)}</td>
                            <td>${fmt(unmort)}</td>
                          </>
                        ) : tile.type === 'utility' ? (
                          <>
                            <td>${fmt(tile.price)}</td>
                            <td colSpan={7} style={{ textAlign: 'center', color: 'var(--mp-muted)' }}>
                              1 tiện ích: 4× • 2 tiện ích: 10× xúc xắc
                            </td>
                            <td>—</td>
                            <td>${fmt(tile.mortgage)}</td>
                            <td>${fmt(unmort)}</td>
                          </>
                        ) : (
                          <td colSpan={11} style={{ textAlign: 'left', color: 'var(--mp-muted)' }}>
                            {getSpecialNote(tile)}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'rules' && (
          <div className="mp-sheet-body">
            <div className="mp-rule-doc-card">
              <h4>🎯 Chuẩn Hasbro Gaming Monopoly Classic (C1009)</h4>
              <ul>
                <li>
                  Mỗi người chơi khởi đầu với <strong>$1,500</strong> và xuất phát tại ô{' '}
                  <strong>GO</strong>.
                </li>
                <li>
                  Mỗi lần đi qua hoặc dừng tại <strong>GO</strong> nhận ngay{' '}
                  <strong>+$200</strong> từ ngân hàng.
                </li>
                <li>
                  <strong>Thuế Thu Nhập (Income Tax):</strong> nộp cố định <strong>$200</strong>.{' '}
                  <strong>Thuế Xa Xỉ (Luxury Tax):</strong> nộp <strong>$100</strong>.
                </li>
              </ul>
            </div>

            <div className="mp-rule-doc-card">
              <h4>🎲 Di chuyển &amp; Vào Tù (Jail)</h4>
              <ul>
                <li>
                  Tung ra <strong>ĐÔI</strong> được đi tiếp; tung <strong>3 đôi liên tiếp</strong>{' '}
                  phải vào tù ngay (không nhận $200).
                </li>
                <li>
                  Ra tù bằng 3 cách: nộp phạt <strong>$50</strong>, dùng thẻ{' '}
                  <strong>Miễn Tù</strong>, hoặc tung ra <strong>ĐÔI</strong> (tối đa 3 lượt; nếu
                  hỏng lượt 3 bắt buộc nộp $50 và đi theo xúc xắc). Thoát tù bằng đôi{' '}
                  <strong>không</strong> được tung thêm lượt.
                </li>
              </ul>
            </div>

            <div className="mp-rule-doc-card">
              <h4>🏷️ Mua đất &amp; Đấu giá</h4>
              <ul>
                <li>
                  Dừng vào ô chưa có chủ: mua theo giá niêm yết hoặc từ chối để{' '}
                  <strong>đấu giá công khai</strong> (giá khởi điểm $1, mọi người đều có thể trả
                  giá kể cả người vừa từ chối).
                </li>
                <li>
                  Sở hữu <strong>trọn bộ màu</strong> (chưa xây nhà): tiền thuê gốc tăng{' '}
                  <strong>gấp đôi (2×)</strong> cho các ô chưa thế chấp trong bộ.
                </li>
              </ul>
            </div>

            <div className="mp-rule-doc-card">
              <h4>🏠 Xây nhà &amp; Khách sạn</h4>
              <ul>
                <li>
                  Ngân hàng có giới hạn đúng <strong>32 nhà xanh</strong> và{' '}
                  <strong>12 khách sạn đỏ</strong> (khi hết phải chờ người khác bán).
                </li>
                <li>
                  Phải sở hữu trọn bộ màu, không ô nào đang thế chấp, và tuân thủ{' '}
                  <strong>luật xây đều / bán đều</strong> (chênh lệch tối đa 1 nhà giữa các ô cùng
                  màu). Bán nhà hoàn lại <strong>50%</strong> giá xây.
                </li>
              </ul>
            </div>

            <div className="mp-rule-doc-card">
              <h4>🏦 Thế chấp, Giao dịch &amp; Phá sản</h4>
              <ul>
                <li>
                  Chỉ thế chấp được khi cả nhóm màu không có nhà. Khi chuộc lại phải trả{' '}
                  <strong>tiền thế chấp + 10% lãi</strong> (làm tròn lên, VD: Park Place $175 →
                  $193).
                </li>
                <li>
                  Chỉ giao dịch được các ô thuộc nhóm màu chưa xây nhà. Nhận ô đang thế chấp trong
                  giao dịch phải đóng ngay <strong>10% lãi thế chấp</strong>.
                </li>
                <li>
                  Không đủ tiền trả nợ sau khi bán nhà &amp; thế chấp hết tài sản sẽ{' '}
                  <strong>phá sản</strong>. Người trụ lại cuối cùng là tỉ phú chiến thắng!
                </li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
