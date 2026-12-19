import { useState, type FormEvent } from 'react';
import { Bot, Monitor, PlusCircle, RotateCw, Smartphone, Sparkles, X } from 'lucide-react';
import type { AvatarConfig, MapId } from '@shared/types';
import type { TransportMode } from '../transport/types';
import { AudioControls } from './AudioControls';
import { Mascot3DPreview } from './Mascot3DPreview';
import { soundEngine } from '../audio/soundEngine';

export type LayoutMode = 'portrait' | 'landscape';

export interface HomeScreenProps {
  name: string;
  avatar: AvatarConfig;
  mapId: MapId;
  layoutMode: LayoutMode;
  onlineMode: 'socket' | 'peer';
  backendAvailable: boolean;
  backendChecked: boolean;
  inviteCode: string | null;
  busy: boolean;
  error: string | null;
  hidePreview?: boolean;
  onSelectMap: (mapId: MapId) => void;
  onToggleLayoutMode: () => void;
  onClearError: () => void;
  onToggleOnlineMode: () => void;
  onOpenWardrobe: () => void;
  onCreateOnline: () => void;
  onJoinOnline: (code: string) => void;
  onStartVsBot: () => void;
  onStartPassAndPlay: () => void;
  onDismissInvite: () => void;
}

function getConnMeta(mode: TransportMode, available: boolean, checked: boolean) {
  if (!checked) return { label: 'Đang kiểm tra...', dot: 'mp-dot--warn', sub: '' };
  if (mode === 'socket' && available) {
    return { label: 'Online Server', dot: 'mp-dot--online', sub: 'Đổi' };
  }
  return {
    label: 'P2P WebRTC',
    dot: 'mp-dot--peer',
    sub: available ? 'Đổi' : 'Static',
  };
}

function CloudSvg({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 120 52" fill="none" aria-hidden="true">
      <path
        d="M24 46h72c11 0 19-7.5 19-16.8 0-8.6-7-15.6-16.2-16.5C95.4 5.5 87.5 1 78.2 1c-9.8 0-18.1 5.6-21 13.7-2.2-1-4.7-1.6-7.4-1.6-9.1 0-16.6 6.2-17.8 14.2C21.3 27.6 13 31.6 13 37.4 13 42.3 17.8 46 24 46Z"
        fill="url(#mpCloudGrad)"
      />
      <defs>
        <linearGradient id="mpCloudGrad" x1="60" y1="1" x2="60" y2="46" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="1" stopColor="#DDF9FC" stopOpacity="0.72" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function CoinMotif({ className, size = 24 }: { className: string; size?: number }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="12" fill="url(#mpCoinG)" stroke="#7A4204" strokeWidth="2" />
      <circle cx="14" cy="14" r="8.2" stroke="#FFF4B8" strokeWidth="1.4" strokeOpacity="0.85" />
      <text
        x="14"
        y="18.2"
        textAnchor="middle"
        fill="#7A4204"
        fontSize="12.5"
        fontWeight="900"
        fontFamily="Baloo 2, Nunito, sans-serif"
      >
        $
      </text>
      <defs>
        <linearGradient id="mpCoinG" x1="6" y1="3" x2="22" y2="25" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFF4B0" />
          <stop offset="0.52" stopColor="#FFC836" />
          <stop offset="1" stopColor="#D98206" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function SparkleMotif({ className, size = 18 }: { className: string; size?: number }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 1 Q12 9.5 23 12 Q12 14.5 12 23 Q12 14.5 1 12 Q12 9.5 12 1 Z"
        fill="#FFF7C8"
        stroke="#E69D14"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HomeScreen({
  name,
  avatar,
  mapId,
  layoutMode,
  onlineMode,
  backendAvailable,
  backendChecked,
  inviteCode,
  busy,
  error,
  hidePreview = false,
  onSelectMap,
  onToggleLayoutMode,
  onClearError,
  onToggleOnlineMode,
  onOpenWardrobe,
  onCreateOnline,
  onJoinOnline,
  onStartVsBot,
  onStartPassAndPlay,
  onDismissInvite,
}: HomeScreenProps) {
  const [codeInput, setCodeInput] = useState(inviteCode ?? '');
  const conn = getConnMeta(onlineMode, backendAvailable, backendChecked);

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = codeInput.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
    if (!clean) return;
    soundEngine.play('click');
    onJoinOnline(clean);
  };

  return (
    <div className="mp-screen-scroll mp-home no-scrollbar">
      {/* Sunlit tropical decorative layer */}
      <div className="mp-home-decor" aria-hidden="true">
        <div className="mp-home-sunbeams" />
        <CloudSvg className="mp-home-cloud mp-home-cloud--a" />
        <CloudSvg className="mp-home-cloud mp-home-cloud--b" />
        <div className="mp-home-wave" />
        <CoinMotif className="mp-home-motif mp-home-motif--1" size={26} />
        <SparkleMotif className="mp-home-motif mp-home-motif--2" size={20} />
        <SparkleMotif className="mp-home-motif mp-home-motif--3" size={16} />
        <CoinMotif className="mp-home-motif mp-home-motif--4" size={22} />
      </div>

      <header className="mp-home-top">
        <button
          type="button"
          className={`mp-conn-pill ${!backendAvailable ? 'mp-conn-pill--static' : ''}`}
          onClick={() => {
            if (!backendAvailable) return;
            soundEngine.play('click');
            onToggleOnlineMode();
          }}
          title={
            backendAvailable
              ? 'Chạm để chuyển giữa Online Server và P2P WebRTC'
              : 'Đang chạy bản tĩnh — dùng kết nối P2P WebRTC trực tiếp'
          }
        >
          <span className={`mp-dot ${conn.dot}`} />
          <span className="mp-truncate">{conn.label}</span>
          {conn.sub && <span className="mp-conn-pill__sub">{conn.sub}</span>}
        </button>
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
                ? 'Đang ở chế độ Màn hình Ngang — Chạm để xoay Dọc'
                : 'Đang ở chế độ Màn hình Dọc — Chạm để xoay Ngang'
            }
            aria-label={
              layoutMode === 'landscape' ? 'Chuyển sang màn hình dọc' : 'Chuyển sang màn hình ngang'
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

      <main className="mp-home-main">
        {inviteCode && (
          <div className="mp-invite-banner">
            <div className="mp-invite-banner__info">
              <div className="mp-invite-banner__label">Lời mời vào phòng</div>
              <div className="mp-invite-banner__code">
                {inviteCode.slice(0, 3)} {inviteCode.slice(3)}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="btn btn-mint btn-sm"
                disabled={busy}
                onClick={() => {
                  soundEngine.play('click');
                  onJoinOnline(inviteCode);
                }}
              >
                {busy ? 'Đang vào...' : 'Tham gia ngay!'}
              </button>
              <button
                type="button"
                aria-label="Ẩn lời mời"
                onClick={onDismissInvite}
                style={{
                  background: 'rgba(255,255,255,0.82)',
                  border: '1.5px solid var(--mp-bronze)',
                  borderRadius: 999,
                  width: 26,
                  height: 26,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: 'var(--mp-ink)',
                }}
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        <div className="mp-home-col mp-home-col--left">
          <section className="mp-hero">
            <div className="mp-hero-emblem">
              <div className="mp-hero-badge">
                <h1 className="mp-hero-title">MOCHIPOLY</h1>
              </div>
            </div>
            <p className="mp-hero-sub">
              {mapId === 'cyberpunk'
                ? 'Cyberpunk 2099 • Chuẩn Hasbro C1009'
                : 'Cờ Tỉ Phú 3D • Sân Bay • Giải Đấu'}
            </p>
          </section>

          <section className="mp-showcase">
            <div className="mp-showcase__stage">
              <div className="mp-showcase__halo" aria-hidden="true" />
              <div className="mp-showcase__pedestal" aria-hidden="true" />
              <div className="mp-showcase__preview">
                {!hidePreview ? (
                  <Mascot3DPreview
                    avatar={avatar}
                    size={layoutMode === 'landscape' ? 142 : 168}
                    mood="happy"
                    interactive
                    showHint
                    onClick={() => {
                      soundEngine.play('click');
                      onOpenWardrobe();
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: layoutMode === 'landscape' ? 142 : 168,
                      height: layoutMode === 'landscape' ? 142 : 168,
                    }}
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>
            <div className="mp-showcase__name mp-truncate">{name}</div>
            <button
              type="button"
              className="btn btn-gold mp-showcase__btn"
              onClick={() => {
                soundEngine.play('click');
                onOpenWardrobe();
              }}
            >
              <Sparkles size={15} strokeWidth={2.6} />
              Tủ đồ &amp; Nhân vật
            </button>
          </section>
        </div>

        <div className="mp-home-col mp-home-col--right">
          {error && (
            <div className="mp-inline-error" role="alert">
              <span>{error}</span>
              <button type="button" onClick={onClearError} aria-label="Đóng thông báo lỗi">
                <X size={15} />
              </button>
            </div>
          )}

          {/* Dedicated Map & Screen Mode Selector */}
          <section className="mp-mode-selector" aria-label="Chọn bản đồ và chế độ màn hình">
            <div className="mp-map-pills">
              <button
                type="button"
                className={`mp-map-pill mp-map-pill--tropical ${mapId === 'tropical' ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.play('click');
                  onSelectMap('tropical');
                }}
                aria-pressed={mapId === 'tropical'}
              >
                <span className="mp-map-pill__icon">🏝️</span>
                <span className="mp-map-pill__meta">
                  <span className="mp-map-pill__title">Đảo Nhiệt Đới</span>
                  <span className="mp-map-pill__sub">Kinh điển</span>
                </span>
              </button>
              <button
                type="button"
                className={`mp-map-pill mp-map-pill--cyber ${mapId === 'cyberpunk' ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.play('click');
                  onSelectMap('cyberpunk');
                }}
                aria-pressed={mapId === 'cyberpunk'}
              >
                <span className="mp-map-pill__icon">🌆</span>
                <span className="mp-map-pill__meta">
                  <span className="mp-map-pill__title">Cyberpunk 2099</span>
                  <span className="mp-map-pill__sub">Neon 3D</span>
                </span>
              </button>
            </div>

            <button
              type="button"
              className={`mp-screen-mode-bar ${layoutMode === 'landscape' ? 'is-landscape' : ''}`}
              onClick={() => {
                soundEngine.play('click');
                onToggleLayoutMode();
              }}
              aria-pressed={layoutMode === 'landscape'}
            >
              <span className="mp-screen-mode-bar__left">
                <RotateCw size={14} strokeWidth={2.7} />
                <span>Chế độ màn hình</span>
              </span>
              <span className="mp-screen-mode-bar__seg">
                <span className={layoutMode === 'portrait' ? 'is-on' : ''}>📱 Dọc</span>
                <span className={layoutMode === 'landscape' ? 'is-on' : ''}>🖥️ Ngang</span>
              </span>
            </button>
          </section>

          <section className="mp-action-card">
            <button
              type="button"
              className="btn btn-primary mp-btn-lg"
              disabled={busy}
              onClick={() => {
                soundEngine.play('click');
                onCreateOnline();
              }}
            >
              <PlusCircle size={19} strokeWidth={2.6} />
              {busy ? 'Đang kết nối...' : 'Tạo phòng chơi với bạn'}
            </button>

            <form className="mp-join-row" onSubmit={handleJoinSubmit}>
              <input
                type="text"
                className="mp-code-input"
                value={codeInput}
                onChange={(e) =>
                  setCodeInput(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6))
                }
                placeholder="Nhập mã phòng (6 ký tự)"
                maxLength={6}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Nhập mã phòng 6 ký tự"
              />
              <button
                type="submit"
                className="btn btn-sky mp-join-btn"
                disabled={busy || codeInput.trim().length < 4}
              >
                Vào
              </button>
            </form>
          </section>

          <div className="mp-offline-row">
            <button
              type="button"
              className="btn btn-mint mp-offline-btn"
              disabled={busy}
              onClick={() => {
                soundEngine.play('click');
                onStartVsBot();
              }}
            >
              <Bot size={17} strokeWidth={2.5} />
              Đấu với Bot
            </button>
            <button
              type="button"
              className="btn btn-cream mp-offline-btn"
              disabled={busy}
              onClick={() => {
                soundEngine.play('click');
                onStartPassAndPlay();
              }}
            >
              <Smartphone size={17} strokeWidth={2.5} />
              Chuyền máy
            </button>
          </div>
        </div>
      </main>

      <footer className="mp-home-footer">
        40 ô chuẩn Hasbro C1009 • Sân Bay • Giải Đấu
      </footer>
    </div>
  );
}
