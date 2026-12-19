import { useState, type CSSProperties, type FormEvent } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  LogOut,
  Map as MapIcon,
  Monitor,
  Play,
  QrCode,
  Settings2,
  Share2,
  Shirt,
  Smartphone,
  UserPlus,
  Wifi,
  X,
} from 'lucide-react';
import type { AvatarConfig, GameRules, MapId, RoomState } from '@shared/types';
import { createRandomAvatar, getRingColor } from '@shared/cosmetics.js';
import type { TransportMode } from '../transport/types';
import { AudioControls } from './AudioControls';
import type { LayoutMode } from './HomeScreen';
import { MascotAvatar } from './MascotAvatar';
import { QrCodeBox } from './QrCodeBox';
import { copyTextSafe } from './RoomShareModal';
import { soundEngine } from '../audio/soundEngine';

export interface LobbyScreenProps {
  room: RoomState;
  myPlayerId: string;
  mode: TransportMode;
  lanUrls: string[];
  layoutMode: LayoutMode;
  onToggleLayoutMode: () => void;
  onOpenWardrobe: () => void;
  onAddBot: () => void;
  onAddLocalPlayer?: (player: { name: string; avatar: AvatarConfig }) => void;
  onRemovePlayer: (targetId: string, isBot: boolean) => void;
  onUpdateRules: (partial: Partial<GameRules>) => void;
  onStartGame: () => void;
  onLeaveRoom: () => void;
}

function formatCode(code: string): string {
  const clean = code.toUpperCase().trim();
  return clean.length === 6 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean;
}

function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

const AUCTION_OPTIONS = [10, 12, 15] as const;
const TURN_OPTIONS = [20, 25, 30, 45] as const;

export function LobbyScreen({
  room,
  myPlayerId,
  mode,
  lanUrls,
  layoutMode,
  onToggleLayoutMode,
  onOpenWardrobe,
  onAddBot,
  onAddLocalPlayer,
  onRemovePlayer,
  onUpdateRules,
  onStartGame,
  onLeaveRoom,
}: LobbyScreenProps) {
  const [showQr, setShowQr] = useState(mode !== 'local');
  const [useLan, setUseLan] = useState(false);
  const [copied, setCopied] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [addingLocal, setAddingLocal] = useState(false);
  const [localName, setLocalName] = useState('');

  const isHost = room.hostId === myPlayerId || mode === 'local';
  const players = room.lobbyPlayers;
  const canStart = isHost && players.length >= 2;
  const currentMap: MapId = room.rules.mapId === 'cyberpunk' ? 'cyberpunk' : 'tropical';
  const turnSeconds = room.rules.turnSeconds ?? 25;
  const isDefaultRules =
    !room.rules.fastStart && turnSeconds === 25 && room.rules.auctionSeconds === 12;

  const showLanOption =
    mode === 'socket' && isLocalHostname(window.location.hostname) && lanUrls.length > 0;
  const baseOrigin =
    showLanOption && useLan ? lanUrls[0].replace(/\/$/, '') : window.location.origin;
  const shareUrl = `${baseOrigin}/?room=${encodeURIComponent(room.code.toUpperCase())}`;

  const modeLabel =
    mode === 'socket'
      ? 'Online'
      : mode === 'peer'
        ? 'P2P'
        : room.passAndPlay
          ? 'Chuyền máy'
          : 'Đấu Bot';

  const handleCopy = async () => {
    soundEngine.play('click');
    const ok = await copyTextSafe(shareUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleShare = async () => {
    soundEngine.play('click');
    if (navigator.share) {
      try {
        await navigator.share({
          title: `MochiPoly — Phòng ${room.code.toUpperCase()}`,
          text: `Vào chơi Cờ Tỉ Phú MochiPoly cùng mình! Mã phòng: ${room.code.toUpperCase()}`,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopy();
  };

  const handleSubmitLocal = (e: FormEvent) => {
    e.preventDefault();
    if (!onAddLocalPlayer) return;
    const trimmed = localName.trim().slice(0, 14) || `Bạn ${players.length + 1}`;
    soundEngine.play('outfit');
    onAddLocalPlayer({ name: trimmed, avatar: createRandomAvatar() });
    setLocalName('');
    setAddingLocal(false);
  };

  const emptySlots = Math.max(0, 6 - players.length);

  return (
    <div className="mp-lobby-wrap">
      <div className="mp-lobby-body">
        <header className="mp-lobby-head">
          <h2 className="mp-lobby-title">
            Phòng chờ
            <span className="mp-mode-tag">{modeLabel}</span>
          </h2>
          <div className="mp-top-tools">
            <button
              type="button"
              className={`mp-orient-pill ${layoutMode === 'landscape' ? 'is-landscape' : ''}`}
              onClick={() => {
                soundEngine.play('click');
                onToggleLayoutMode();
              }}
              title={
                layoutMode === 'landscape'
                  ? 'Chuyển sang màn hình Dọc'
                  : 'Chuyển sang màn hình Ngang'
              }
            >
              {layoutMode === 'landscape' ? (
                <Monitor size={13} strokeWidth={2.6} />
              ) : (
                <Smartphone size={13} strokeWidth={2.6} />
              )}
              <span>{layoutMode === 'landscape' ? 'Ngang' : 'Dọc'}</span>
            </button>
            <AudioControls compact />
          </div>
        </header>

        <div className="mp-lobby-grid">
          <div className="mp-lobby-col mp-lobby-col--left">
            <section className="mp-room-card">
          <div className="mp-room-card__top">
            <div className="mp-room-code-block">
              <div className="mp-room-code-label">Mã phòng</div>
              <div className="mp-room-code-val">{formatCode(room.code)}</div>
            </div>
            {mode !== 'local' && (
              <button
                type="button"
                className="mp-qr-toggle-btn"
                onClick={() => {
                  soundEngine.play('click');
                  setShowQr((v) => !v);
                }}
              >
                <QrCode size={15} />
                QR
                {showQr ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            )}
          </div>

          {mode !== 'local' ? (
            <>
              <div className="mp-room-btns">
                <button type="button" className="btn btn-cream" onClick={handleCopy}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Đã chép!' : 'Sao chép link'}
                </button>
                <button type="button" className="btn btn-sky" onClick={handleShare}>
                  <Share2 size={14} />
                  Chia sẻ
                </button>
              </div>

              {showQr && (
                <div className="mp-qr-panel">
                  <QrCodeBox value={shareUrl} size={124} />
                  {showLanOption && (
                    <button
                      type="button"
                      className={`mp-lan-pill ${useLan ? 'mp-lan-pill--active' : ''}`}
                      onClick={() => {
                        soundEngine.play('click');
                        setUseLan((v) => !v);
                      }}
                    >
                      <Wifi size={13} />
                      <span className="mp-truncate">
                        {useLan
                          ? `Đang dùng Wi-Fi LAN (${lanUrls[0]})`
                          : `Dùng link Wi-Fi LAN (${lanUrls[0]})`}
                      </span>
                    </button>
                  )}
                  <div className="mp-share-url">{shareUrl}</div>
                </div>
              )}
            </>
          ) : (
            <div className="mp-rule-row__desc">
              {room.passAndPlay
                ? 'Chế độ chuyền tay 1 điện thoại (2–6 người chơi). Thêm bạn bè ở bên dưới rồi bắt đầu!'
                : 'Chế độ đấu Offline với AI Bot. Bạn có thể thêm hoặc bớt Bot trước khi bắt đầu.'}
            </div>
          )}
            </section>

            {/* Map Selector Card in Lobby (Host switches live, Guests see synced badge) */}
            <section className="mp-lobby-map-card" aria-label="Chọn bản đồ trận đấu">
              <div className="mp-lobby-map-head">
                <span className="mp-lobby-map-title">
                  <MapIcon size={15} strokeWidth={2.6} />
                  Bản đồ 3D
                </span>
                <span className="mp-lobby-map-note">
                  {isHost ? 'Chủ phòng chọn' : 'Đồng bộ từ chủ phòng'}
                </span>
              </div>
              <div className="mp-map-pills">
                <button
                  type="button"
                  className={`mp-map-pill mp-map-pill--tropical ${
                    currentMap === 'tropical' ? 'is-active' : ''
                  }`}
                  disabled={!isHost}
                  onClick={() => {
                    if (!isHost || currentMap === 'tropical') return;
                    soundEngine.play('click');
                    onUpdateRules({ mapId: 'tropical' });
                  }}
                  aria-pressed={currentMap === 'tropical'}
                >
                  <span className="mp-map-pill__icon">🏝️</span>
                  <span className="mp-map-pill__meta">
                    <span className="mp-map-pill__title">Đảo Nhiệt Đới</span>
                    <span className="mp-map-pill__sub">Biển xanh • Nắng vàng</span>
                  </span>
                </button>
                <button
                  type="button"
                  className={`mp-map-pill mp-map-pill--cyber ${
                    currentMap === 'cyberpunk' ? 'is-active' : ''
                  }`}
                  disabled={!isHost}
                  onClick={() => {
                    if (!isHost || currentMap === 'cyberpunk') return;
                    soundEngine.play('click');
                    onUpdateRules({ mapId: 'cyberpunk' });
                  }}
                  aria-pressed={currentMap === 'cyberpunk'}
                >
                  <span className="mp-map-pill__icon">🌆</span>
                  <span className="mp-map-pill__meta">
                    <span className="mp-map-pill__title">Cyberpunk 2099</span>
                    <span className="mp-map-pill__sub">Thành phố Neon 3D</span>
                  </span>
                </button>
              </div>
            </section>
          </div>

          <div className="mp-lobby-col mp-lobby-col--right">
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="mp-section-head">
            <h3 className="mp-section-title">Danh sách người chơi</h3>
            <span className="mp-count-pill mp-num">{players.length}/6</span>
          </div>

          <div className="mp-player-grid">
            {players.map((p) => {
              const isMe = p.id === myPlayerId;
              const isPBot = p.isBot;
              const isPHost = p.id === room.hostId;
              const canRemove = isHost && !isMe && (isPBot || !isPHost);
              const ring = getRingColor(p.avatar.ringColor);
              return (
                <div
                  key={p.id}
                  className={`mp-lobby-player ${isMe ? 'mp-lobby-player--me' : ''} ${
                    !p.connected && !isPBot ? 'mp-lobby-player--offline' : ''
                  }`}
                  style={{ '--p-ring': ring.hex } as CSSProperties}
                >
                  <MascotAvatar avatar={p.avatar} size={46} showRing active={isPHost} />
                  <div className="mp-lobby-player__meta">
                    <div className="mp-lobby-player__name mp-truncate">{p.name}</div>
                    <div className="mp-badges">
                      {isPHost && (
                        <span className="mp-badge mp-badge--host">
                          <Crown size={9} strokeWidth={2.8} />
                          Chủ
                        </span>
                      )}
                      {isMe && <span className="mp-badge mp-badge--me">BẠN</span>}
                      {isPBot && <span className="mp-badge mp-badge--bot">BOT</span>}
                      {!p.connected && !isPBot && (
                        <span className="mp-badge mp-badge--off">Mất kết nối</span>
                      )}
                    </div>
                  </div>
                  {canRemove && (
                    <button
                      type="button"
                      className="mp-kick-btn"
                      onClick={() => {
                        soundEngine.play('click');
                        onRemovePlayer(p.id, isPBot);
                      }}
                      aria-label={`Xóa ${p.name}`}
                      title={`Xóa ${p.name}`}
                    >
                      <X size={12} strokeWidth={3} />
                    </button>
                  )}
                </div>
              );
            })}
            {Array.from({ length: Math.min(emptySlots, 2) }).map((_, i) => (
              <div key={`empty-${i}`} className="mp-lobby-player mp-lobby-player--empty">
                Đang chờ người chơi...
              </div>
            ))}
          </div>

          <div className="mp-lobby-actions">
            <button
              type="button"
              className="btn btn-gold"
              onClick={() => {
                soundEngine.play('click');
                onOpenWardrobe();
              }}
            >
              <Shirt size={15} />
              Đổi trang phục
            </button>
            {isHost && players.length < 6 && (
              <button
                type="button"
                className="btn btn-sky"
                onClick={() => {
                  soundEngine.play('click');
                  onAddBot();
                }}
              >
                <Bot size={15} />+ Thêm Bot
              </button>
            )}
            {room.passAndPlay && onAddLocalPlayer && players.length < 6 && (
              <button
                type="button"
                className="btn btn-mint"
                onClick={() => {
                  soundEngine.play('click');
                  setAddingLocal((v) => !v);
                }}
              >
                <UserPlus size={15} />+ Thêm người
              </button>
            )}
          </div>

          {addingLocal && room.passAndPlay && onAddLocalPlayer && (
            <form className="mp-add-local-row" onSubmit={handleSubmitLocal}>
              <input
                type="text"
                className="mp-text-input"
                placeholder={`Tên người chơi (VD: Bạn ${players.length + 1})`}
                value={localName}
                onChange={(e) => setLocalName(e.target.value)}
                maxLength={14}
                autoFocus
              />
              <button type="submit" className="btn btn-mint" style={{ padding: '8px 14px', fontSize: 13 }}>
                Thêm
              </button>
            </form>
          )}
        </section>

        <section className="mp-rules-card">
          <button
            type="button"
            className="mp-rules-toggle"
            onClick={() => {
              soundEngine.play('click');
              setRulesOpen((v) => !v);
            }}
          >
            <div className="mp-rules-toggle__left">
              <Settings2 size={16} />
              <span style={{ fontSize: 13.5, fontWeight: 900 }}>Cài đặt luật chơi</span>
              <span className="mp-hasbro-pill">
                {isDefaultRules ? 'Chuẩn Hasbro C1009 ✓' : 'Tùy chỉnh'}
              </span>
            </div>
            {rulesOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {rulesOpen && (
            <div className="mp-rules-body">
              <div className="mp-rule-summary-chip">
                🏠 Luật nâng cấp: Qua vòng 1 (GO) &amp; vào đúng ô đất • Không thế chấp
              </div>

              <div className="mp-rule-row">
                <div>
                  <div className="mp-rule-row__title">Khởi đầu nhanh</div>
                  <div className="mp-rule-row__desc">
                    Tặng sẵn 2 ô đất ngẫu nhiên lúc bắt đầu trận đấu
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={room.rules.fastStart}
                  className={`mp-switch ${room.rules.fastStart ? 'mp-switch--on' : ''}`}
                  disabled={!isHost}
                  onClick={() => {
                    soundEngine.play('click');
                    onUpdateRules({ fastStart: !room.rules.fastStart });
                  }}
                >
                  <span className="mp-switch__knob" />
                </button>
              </div>

              <div className="mp-rule-row">
                <div>
                  <div className="mp-rule-row__title">Thời gian mỗi lượt</div>
                  <div className="mp-rule-row__desc">Hết giờ tự động chuyển sang Tự Động Chơi</div>
                </div>
                <div className="mp-seg" style={{ flexShrink: 0 }}>
                  {TURN_OPTIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      className={turnSeconds === sec ? 'is-active' : ''}
                      disabled={!isHost}
                      onClick={() => {
                        soundEngine.play('click');
                        onUpdateRules({ turnSeconds: sec });
                      }}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              <div className="mp-rule-row">
                <div>
                  <div className="mp-rule-row__title">Thời gian đấu giá</div>
                  <div className="mp-rule-row__desc">Đếm ngược sau mỗi lượt trả giá</div>
                </div>
                <div className="mp-seg" style={{ flexShrink: 0 }}>
                  {AUCTION_OPTIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      className={room.rules.auctionSeconds === sec ? 'is-active' : ''}
                      disabled={!isHost}
                      onClick={() => {
                        soundEngine.play('click');
                        onUpdateRules({ auctionSeconds: sec });
                      }}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
              {!isHost && (
                <div className="mp-rule-row__desc" style={{ textAlign: 'center' }}>
                  Chỉ chủ phòng mới có thể thay đổi cài đặt luật.
                </div>
              )}
            </div>
          )}
        </section>
          </div>
        </div>
      </div>

      <footer className="mp-lobby-foot">
        <button
          type="button"
          className="btn btn-cream mp-lobby-foot__leave"
          onClick={() => {
            soundEngine.play('click');
            onLeaveRoom();
          }}
        >
          <LogOut size={15} />
          Rời phòng
        </button>

        {isHost ? (
          <button
            type="button"
            className="btn btn-primary mp-lobby-foot__start"
            disabled={!canStart}
            onClick={() => {
              soundEngine.play('click');
              onStartGame();
            }}
          >
            <Play size={18} fill="currentColor" />
            {players.length < 2 ? 'Cần ít nhất 2 người' : 'BẮT ĐẦU TRẬN ĐẤU!'}
          </button>
        ) : (
          <div className="mp-lobby-wait">Đang chờ chủ phòng bắt đầu...</div>
        )}
      </footer>
    </div>
  );
}
