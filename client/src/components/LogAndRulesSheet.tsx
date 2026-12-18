import { useMemo, useRef, useEffect, useState, type FormEvent } from 'react';
import { BookOpen, MessageCircle, Search, Send, Table2, X } from 'lucide-react';
import type { ChatMessage, GameState, TileDef, TileGroup } from '@shared/types';
import {
  GROUP_COLORS,
  GROUP_NAMES,
  TILES,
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
    t === 'festival' ||
    t === 'win' ||
    t === 'auction_win' ||
    t === 'jail_card_gain' ||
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
    t === 'bad'
  ) {
    return 'bad';
  }
  if (
    t === 'card' ||
    t === 'doubles' ||
    t === 'auction_start' ||
    t === 'bid' ||
    t === 'airport_ready' ||
    t === 'airport_fly' ||
    t === 'autoplay'
  ) {
    return 'card';
  }
  if (
    t === 'trade' ||
    t === 'trade_offer' ||
    t === 'trade_accept' ||
    t === 'sale_offer' ||
    t === 'sale_accept' ||
    t === 'sell'
  ) {
    return 'trade';
  }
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
      return 'Rút thẻ Khí Vận (16 lá chuẩn Hasbro)';
    case 'chance':
      return 'Rút thẻ Cơ Hội (16 lá chuẩn Hasbro)';
    case 'tax':
      return `Nộp thuế $${fmt(tile.taxAmount)}`;
    case 'jail':
      return 'Nhà Tù / Thăm tù';
    case 'airport':
      return 'Bay bất kỳ ô nào lượt sau (qua GO +$200)';
    case 'festival':
      return 'Nhân tiền thuê 1 ô đất của bạn ×2→×5';
    default:
      return tile.viLabel ?? '';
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
                    <th>Xây</th>
                    <th>Bán NH (50%)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTiles.map((tile) => {
                    const color = tile.group ? GROUP_COLORS[tile.group] : '#d9cbb8';
                    const rents = tile.rents;
                    const bankSell = tile.price ? Math.floor(tile.price / 2) : null;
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
                            <td>${fmt(bankSell)}</td>
                          </>
                        ) : tile.type === 'railroad' ? (
                          <>
                            <td>${fmt(tile.price)}</td>
                            <td colSpan={7} style={{ textAlign: 'center', color: 'var(--mp-muted)' }}>
                              1–4 ga: $25 / $50 / $100 / $200
                            </td>
                            <td>—</td>
                            <td>${fmt(bankSell)}</td>
                          </>
                        ) : tile.type === 'utility' ? (
                          <>
                            <td>${fmt(tile.price)}</td>
                            <td colSpan={7} style={{ textAlign: 'center', color: 'var(--mp-muted)' }}>
                              1 tiện ích: 4× • 2 tiện ích: 10× xúc xắc
                            </td>
                            <td>—</td>
                            <td>${fmt(bankSell)}</td>
                          </>
                        ) : (
                          <td colSpan={10} style={{ textAlign: 'left', color: 'var(--mp-muted)' }}>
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
                  <strong>GO</strong>; mỗi lần đi qua hoặc dừng tại GO nhận ngay{' '}
                  <strong>+$200</strong>.
                </li>
                <li>
                  Giá đất, bảng tiền thuê và giá xây nhà giữ đúng chuẩn{' '}
                  <strong>Hasbro C1009</strong> với giới hạn Ngân hàng <strong>32 nhà</strong> và{' '}
                  <strong>12 khách sạn</strong> (hiển thị theo <strong>màu chủ sở hữu</strong>).
                </li>
                <li>
                  <strong>Thuế Thu Nhập:</strong> nộp <strong>$200</strong>.{' '}
                  <strong>Thuế Xa Xỉ:</strong> nộp <strong>$100</strong>. Bộ bài gồm{' '}
                  <strong>16 thẻ Cơ Hội</strong> và <strong>16 thẻ Khí Vận</strong> chuẩn.
                </li>
              </ul>
            </div>

            <div className="mp-rule-doc-card">
              <h4>🏠 Mua đất, Đấu giá &amp; Nâng cấp nhà</h4>
              <ul>
                <li>
                  Dừng vào ô chưa có chủ: mua theo giá niêm yết hoặc từ chối để{' '}
                  <strong>đấu giá công khai</strong> (khởi điểm $1, mọi người đều có thể tham gia).
                </li>
                <li>
                  <strong>Nâng cấp nhà:</strong> bạn phải đi qua{' '}
                  <strong>vòng đầu tiên (qua ô GO)</strong> và{' '}
                  <strong>dừng chân đúng tại ô đất của mình</strong> mới được nâng cấp nhà / khách
                  sạn (không thể nâng cấp ngay ở lượt vừa mua ô đất); mỗi căn nhà/khách sạn mang{' '}
                  <strong>màu của chủ sở hữu</strong>.
                </li>
                <li>
                  Sở hữu <strong>trọn bộ màu</strong> (chưa xây nhà) giúp nhân đôi{' '}
                  <strong>2× tiền thuê gốc</strong>.
                </li>
              </ul>
            </div>

            <div className="mp-rule-doc-card">
              <h4>✈️ Sân Bay (#20) &amp; 🏆 Tổ Chức Giải Đấu (#30)</h4>
              <ul>
                <li>
                  <strong>Sân Bay (#20):</strong> dừng tại Sân Bay sẽ được chọn bay tới{' '}
                  <strong>bất kỳ ô nào</strong> trên bàn cờ ở lượt kế tiếp (bay qua hoặc dừng tại GO
                  vẫn nhận <strong>+$200</strong>).
                </li>
                <li>
                  <strong>Tổ Chức Giải Đấu (#30):</strong> chọn 1 ô đất bạn đang sở hữu để tổ chức
                  Giải Đấu, nhân tiền thuê lên <strong>×2 → ×3 → ×4 → ×5</strong> (tăng dần theo số
                  lần tổ chức trong trận) cho tới khi có người khác tổ chức ở ô mới.
                </li>
              </ul>
            </div>

            <div className="mp-rule-doc-card">
              <h4>🏷️ Bán nhà &amp; Rao bán (Không thế chấp)</h4>
              <ul>
                <li>
                  Chế độ này <strong>không dùng thế chấp</strong>: khi cần tiền hoặc trả nợ, bạn bán
                  lại nhà (<strong>50% giá xây</strong>) hoặc bán ô đất cùng nhà cho Ngân hàng (
                  <strong>50% tổng giá trị</strong>).
                </li>
                <li>
                  Hoặc <strong>rao bán trực tiếp cho người chơi khác với giá tự chọn</strong> (giữ
                  nguyên toàn bộ nhà/khách sạn đã xây và hiệu ứng Giải Đấu) cho tất cả mọi người
                  hoặc một đối thủ cụ thể!
                </li>
                <li>
                  Không đủ tiền trả nợ sau khi bán hết tài sản sẽ <strong>phá sản</strong>. Người
                  trụ lại cuối cùng là tỉ phú chiến thắng!
                </li>
              </ul>
            </div>

            <div className="mp-rule-doc-card">
              <h4>⏱️ Đếm ngược, Tự động chơi &amp; 🚔 Vào Tù (#10)</h4>
              <ul>
                <li>
                  <strong>Đếm ngược &amp; Tự động chơi:</strong> mỗi hành động có thời gian giới hạn
                  (mặc định <strong>25s</strong>); nếu hết giờ, nhân vật sẽ chuyển sang{' '}
                  <strong>Tự Động Chơi (🤖 AUTO)</strong> cho tới khi bạn chạm để lấy lại quyền
                  điều khiển.
                </li>
                <li>
                  <strong>Vào Tù (#10):</strong> bị đưa vào tù khi tung <strong>3 đôi liên tiếp</strong>{' '}
                  hoặc rút thẻ <strong>Vào Tù</strong>. Ra tù bằng cách nộp bảo lãnh{' '}
                  <strong>$50</strong>, dùng <strong>Thẻ Miễn Tù</strong>, hoặc tung{' '}
                  <strong>ĐÔI</strong> (tối đa 3 lượt).
                </li>
                <li>
                  <strong>Thẻ Miễn Tù:</strong> rút từ <strong>Cơ Hội / Khí Vận</strong>; khi vào tù
                  và dùng để ra tù (hoặc tự động dùng ở lượt tù thứ 3 thay vì đóng $50) sẽ{' '}
                  <strong>trừ 1 Thẻ Miễn Tù</strong> và trả thẻ về bộ bài.
                </li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
