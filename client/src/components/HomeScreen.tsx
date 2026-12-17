import { useState, type FormEvent } from 'react';
import { Bot, Pencil, PlusCircle, Smartphone, Sparkles, X } from 'lucide-react';
import type { AvatarConfig } from '@shared/types';
import type { TransportMode } from '../transport/types';
import { AudioControls } from './AudioControls';
import { MascotAvatar } from './MascotAvatar';
import { soundEngine } from '../audio/soundEngine';

export interface HomeScreenProps {
  name: string;
  avatar: AvatarConfig;
  onlineMode: 'socket' | 'peer';
  backendAvailable: boolean;
  backendChecked: boolean;
  inviteCode: string | null;
  busy: boolean;
  error: string | null;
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

export function HomeScreen({
  name,
  avatar,
  onlineMode,
  backendAvailable,
  backendChecked,
  inviteCode,
  busy,
  error,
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
    <div className="mp-screen-scroll mp-home">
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
        <AudioControls compact />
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
                className="btn btn-mint"
                style={{ padding: '8px 12px', fontSize: 13 }}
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
                  background: 'rgba(255,255,255,0.7)',
                  border: '1.5px solid var(--mp-ink)',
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

        <section className="mp-hero">
          <div className="mp-hero-badge">
            <h1 className="mp-hero-title">MOCHIPOLY</h1>
          </div>
          <p className="mp-hero-sub">Cờ Tỉ Phú Chuẩn Hasbro Classic</p>
        </section>

        <section className="mp-showcase">
          <button
            type="button"
            className="mp-cushion"
            onClick={() => {
              soundEngine.play('click');
              onOpenWardrobe();
            }}
            aria-label="Mở tủ đồ và tùy chỉnh nhân vật"
          >
            <MascotAvatar avatar={avatar} size={124} animated mood="happy" />
            <span className="mp-cushion__edit" aria-hidden="true">
              <Pencil size={14} strokeWidth={2.6} />
            </span>
          </button>
          <div className="mp-showcase__name mp-truncate">{name}</div>
          <button
            type="button"
            className="btn btn-gold mp-showcase__btn"
            onClick={() => {
              soundEngine.play('click');
              onOpenWardrobe();
            }}
          >
            <Sparkles size={15} />
            Tủ đồ &amp; Nhân vật ✨
          </button>
        </section>

        {error && (
          <div className="mp-inline-error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={onClearError} aria-label="Đóng thông báo lỗi">
              <X size={15} />
            </button>
          </div>
        )}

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
      </main>

      <footer className="mp-home-footer">
        40 ô chuẩn Hasbro Gaming • C1009 • $1,500
      </footer>
    </div>
  );
}
