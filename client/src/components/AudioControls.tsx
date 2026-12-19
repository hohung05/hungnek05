import { useEffect, useId, useRef, useState } from 'react';
import { Music, SlidersHorizontal, Volume2, VolumeX, X } from 'lucide-react';
import {
  soundEngine,
  type AudioSettings,
  type BgmTrack,
} from '../audio/soundEngine';

export interface AudioControlsProps {
  compact?: boolean;
}

const TRACKS: Array<{ id: BgmTrack; emoji: string; name: string; sub: string }> = [
  { id: 'island', emoji: '🏝️', name: 'Đảo Tỉ Phú', sub: 'Sôi động • 114 BPM' },
  { id: 'cyberpunk', emoji: '🌆', name: 'Thành Phố Neon', sub: 'Synthwave • 118 BPM' },
  { id: 'sunny', emoji: '☀️', name: 'Thị Trấn Mochi', sub: 'Vui tươi • 106 BPM' },
  { id: 'starlight', emoji: '✨', name: 'Quán Cà Phê Sao', sub: 'Êm dịu • Waltz 3/4' },
];

export function AudioControls({ compact = false }: AudioControlsProps) {
  const [settings, setSettings] = useState<AudioSettings>(() => soundEngine.getSettings());
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const uid = useId();
  const bgmInputId = `${uid}-bgm`;
  const sfxInputId = `${uid}-sfx`;

  useEffect(() => soundEngine.subscribe(setSettings), []);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const iconSize = compact ? 15 : 16;

  const handleToggleBgm = () => {
    soundEngine.unlock();
    soundEngine.toggleBgm();
    soundEngine.play('click');
  };

  const handleToggleSfx = () => {
    const next = !settings.sfxEnabled;
    soundEngine.unlock();
    soundEngine.setSfxEnabled(next);
    if (next) {
      soundEngine.play('click');
    }
  };

  const handleTogglePopover = () => {
    soundEngine.unlock();
    soundEngine.play('click');
    setOpen((prev) => !prev);
  };

  const handleSelectTrack = (track: BgmTrack) => {
    soundEngine.unlock();
    soundEngine.setTrack(track);
    if (!settings.bgmEnabled) {
      soundEngine.setBgmEnabled(true);
    }
    soundEngine.play('click');
  };

  return (
    <div
      ref={rootRef}
      className={`mp-audio${compact ? ' mp-audio-compact' : ''}`}
    >
      <button
        type="button"
        className={`mp-audio-btn ${settings.bgmEnabled ? 'mp-audio-btn-on' : 'mp-audio-btn-off'}`}
        onClick={handleToggleBgm}
        aria-label={settings.bgmEnabled ? 'Tắt nhạc nền' : 'Bật nhạc nền'}
        aria-pressed={settings.bgmEnabled}
        title={settings.bgmEnabled ? 'Tắt nhạc nền' : 'Bật nhạc nền'}
      >
        <Music size={iconSize} strokeWidth={2.5} />
        {!settings.bgmEnabled && <span className="mp-audio-slash" aria-hidden="true" />}
      </button>

      <button
        type="button"
        className={`mp-audio-btn ${settings.sfxEnabled ? 'mp-audio-btn-sfx-on' : 'mp-audio-btn-off'}`}
        onClick={handleToggleSfx}
        aria-label={settings.sfxEnabled ? 'Tắt hiệu ứng' : 'Bật hiệu ứng'}
        aria-pressed={settings.sfxEnabled}
        title={settings.sfxEnabled ? 'Tắt hiệu ứng' : 'Bật hiệu ứng'}
      >
        {settings.sfxEnabled ? (
          <Volume2 size={iconSize} strokeWidth={2.5} />
        ) : (
          <VolumeX size={iconSize} strokeWidth={2.5} />
        )}
      </button>

      <button
        type="button"
        className="mp-audio-btn"
        onClick={handleTogglePopover}
        aria-label="Cài đặt âm thanh"
        aria-expanded={open}
        title="Cài đặt âm thanh"
      >
        <SlidersHorizontal size={iconSize - 1} strokeWidth={2.5} />
      </button>

      {open && (
        <div className="mp-audio-popover" role="dialog" aria-label="Cài đặt âm thanh">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-sm">🎵 Âm thanh</span>
            <button
              type="button"
              className="btn btn-ghost btn-icon-sm"
              onClick={() => setOpen(false)}
              aria-label="Đóng"
            >
              <X size={15} strokeWidth={2.8} />
            </button>
          </div>

          <div className="mp-audio-row">
            <div className="mp-audio-row-head">
              <label htmlFor={bgmInputId}>Nhạc nền</label>
              <span className="text-soft tabular-nums">
                {settings.bgmEnabled ? `${Math.round(settings.bgmVolume * 100)}%` : 'Tắt'}
              </span>
            </div>
            <input
              id={bgmInputId}
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.bgmVolume * 100)}
              className="mp-slider"
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                soundEngine.unlock();
                soundEngine.setBgmVolume(v);
                if (v > 0 && !settings.bgmEnabled) {
                  soundEngine.setBgmEnabled(true);
                }
              }}
            />
          </div>

          <div className="mp-audio-row">
            <div className="mp-audio-row-head">
              <label htmlFor={sfxInputId}>Hiệu ứng (SFX)</label>
              <span className="text-soft tabular-nums">
                {settings.sfxEnabled ? `${Math.round(settings.sfxVolume * 100)}%` : 'Tắt'}
              </span>
            </div>
            <input
              id={sfxInputId}
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.sfxVolume * 100)}
              className="mp-slider"
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                soundEngine.unlock();
                soundEngine.setSfxVolume(v);
                if (v > 0 && !settings.sfxEnabled) {
                  soundEngine.setSfxEnabled(true);
                }
              }}
              onPointerUp={() => soundEngine.play('coin')}
            />
          </div>

          <div className="mp-audio-row">
            <div className="mp-audio-row-head">
              <span>Chọn bản nhạc</span>
            </div>
            <div className="mp-track-grid">
              {TRACKS.map((t) => {
                const active = settings.track === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`mp-track-btn${active ? ' mp-track-btn-active' : ''}`}
                    onClick={() => handleSelectTrack(t.id)}
                    aria-pressed={active}
                  >
                    <span className="mp-track-name">
                      {t.emoji} {t.name}
                    </span>
                    <span className="mp-track-sub">{t.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AudioControls;
