import { useEffect, useState } from 'react';
import { Check, Copy, LogOut, Share2, Wifi, X } from 'lucide-react';
import type { TransportMode } from '../transport/types';
import { QrCodeBox } from './QrCodeBox';
import { soundEngine } from '../audio/soundEngine';

export interface RoomShareModalProps {
  open: boolean;
  code: string;
  mode: TransportMode;
  passAndPlay: boolean;
  lanUrls: string[];
  onClose: () => void;
  onLeave: () => void;
}

function formatCode(code: string): string {
  const clean = code.toUpperCase().trim();
  return clean.length === 6 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean;
}

function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

export async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function RoomShareModal({
  open,
  code,
  mode,
  passAndPlay,
  lanUrls,
  onClose,
  onLeave,
}: RoomShareModalProps) {
  const [useLan, setUseLan] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const showLanOption =
    mode === 'socket' && isLocalHostname(window.location.hostname) && lanUrls.length > 0;
  const baseOrigin =
    showLanOption && useLan ? lanUrls[0].replace(/\/$/, '') : window.location.origin;
  const shareUrl = `${baseOrigin}/?room=${encodeURIComponent(code.toUpperCase())}`;

  useEffect(() => {
    if (!open) {
      setConfirmLeave(false);
      setCopied(false);
    }
  }, [open]);

  if (!open) return null;

  const modeLabel =
    mode === 'socket'
      ? 'Online Server'
      : mode === 'peer'
        ? 'P2P WebRTC'
        : passAndPlay
          ? 'Chuyền máy (Offline)'
          : 'Đấu Bot (Offline)';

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
          title: `MochiPoly — Phòng ${code.toUpperCase()}`,
          text: `Vào chơi Cờ Tỉ Phú MochiPoly cùng mình! Mã phòng: ${code.toUpperCase()}`,
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or unsupported — fall through
      }
    }
    await handleCopy();
  };

  return (
    <div className="mp-overlay mp-overlay--center" onClick={onClose} role="dialog" aria-modal="true">
      <div className="mp-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mp-modal-head">
          <h3 className="mp-sheet-title">Thông tin phòng</h3>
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

        <div className="mp-modal-body">

        <span className="mp-mode-tag">
          <span
            className={`mp-dot ${
              mode === 'socket' ? 'mp-dot--online' : mode === 'peer' ? 'mp-dot--peer' : 'mp-dot--local'
            }`}
            style={{ marginRight: 5 }}
          />
          {modeLabel}
        </span>

        <div style={{ textAlign: 'center' }}>
          <div className="mp-room-code-label">Mã phòng</div>
          <div className="mp-room-code-val">{formatCode(code)}</div>
        </div>

        {mode !== 'local' && (
          <>
            <QrCodeBox value={shareUrl} size={136} />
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
                  {useLan ? `Đang dùng LAN (${lanUrls[0]})` : `Dùng link Wi-Fi LAN (${lanUrls[0]})`}
                </span>
              </button>
            )}
            <div className="mp-share-url">{shareUrl}</div>
            <div className="mp-room-btns" style={{ width: '100%', justifyContent: 'center' }}>
              <button type="button" className="btn btn-cream" onClick={handleCopy}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? 'Đã chép!' : 'Sao chép link'}
              </button>
              <button type="button" className="btn btn-sky" onClick={handleShare}>
                <Share2 size={14} />
                Chia sẻ
              </button>
            </div>
          </>
        )}

        <div style={{ width: '100%', paddingTop: 6, borderTop: '1.5px dashed var(--mp-line)' }}>
          {!confirmLeave ? (
            <button
              type="button"
              className="btn btn-danger"
              style={{ width: '100%', padding: '10px 14px', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              onClick={() => setConfirmLeave(true)}
            >
              <LogOut size={15} />
              Rời phòng
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-cream"
                style={{ flex: 1, padding: '9px', fontSize: 13 }}
                onClick={() => setConfirmLeave(false)}
              >
                Ở lại
              </button>
              <button
                type="button"
                className="btn btn-danger"
                style={{ flex: 1, padding: '9px', fontSize: 13 }}
                onClick={() => {
                  onClose();
                  onLeave();
                }}
              >
                Chắc chắn rời
              </button>
            </div>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}
