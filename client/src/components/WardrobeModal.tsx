import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import {
  Cat,
  Check,
  CircleDot,
  Crown,
  Dices,
  Glasses,
  Palette,
  Pencil,
  Shirt,
  Smile,
  X,
} from 'lucide-react';
import {
  ACCESSORIES,
  createRandomAvatar,
  EXPRESSIONS,
  HATS,
  OUTFITS,
  PALETTES,
  PRESETS,
  RING_COLORS,
  sanitizeAvatar,
  SPECIES,
} from '@shared/cosmetics.js';
import type { AvatarConfig } from '@shared/types.d.ts';
import { soundEngine } from '../audio/soundEngine';
import { MascotAvatar } from './MascotAvatar';

export interface WardrobeModalProps {
  open: boolean;
  name: string;
  avatar: AvatarConfig;
  onSave: (name: string, avatar: AvatarConfig) => void;
  onClose: () => void;
  title?: string;
  showNameInput?: boolean;
}

type WardrobeTab =
  | 'species'
  | 'palette'
  | 'expression'
  | 'hat'
  | 'outfit'
  | 'accessory'
  | 'ringColor';

const TABS: Array<{ id: WardrobeTab; label: string; Icon: typeof Cat }> = [
  { id: 'species', label: 'Nhân vật', Icon: Cat },
  { id: 'palette', label: 'Màu', Icon: Palette },
  { id: 'expression', label: 'Mặt', Icon: Smile },
  { id: 'hat', label: 'Mũ', Icon: Crown },
  { id: 'outfit', label: 'Đồ', Icon: Shirt },
  { id: 'accessory', label: 'Phụ kiện', Icon: Glasses },
  { id: 'ringColor', label: 'Viền', Icon: CircleDot },
];

const SPARKLE_VECTORS: Array<{ x: string; y: string; color: string; size: number; delay: string }> = [
  { x: '-64px', y: '-48px', color: '#FFC947', size: 16, delay: '0ms' },
  { x: '66px', y: '-44px', color: '#FF5E7E', size: 15, delay: '30ms' },
  { x: '-72px', y: '8px', color: '#4DA8FF', size: 12, delay: '50ms' },
  { x: '74px', y: '10px', color: '#2CC36B', size: 13, delay: '20ms' },
  { x: '-36px', y: '-68px', color: '#FF8FA3', size: 11, delay: '60ms' },
  { x: '38px', y: '-66px', color: '#FFE066', size: 12, delay: '40ms' },
];

export function WardrobeModal({
  open,
  name,
  avatar,
  onSave,
  onClose,
  title = 'Tủ đồ & Nhân vật',
  showNameInput = true,
}: WardrobeModalProps) {
  const [draftName, setDraftName] = useState(name);
  const [draft, setDraft] = useState<AvatarConfig>(() => sanitizeAvatar(avatar));
  const [activeTab, setActiveTab] = useState<WardrobeTab>('species');
  const [celebrating, setCelebrating] = useState(false);
  const [sparkleKey, setSparkleKey] = useState(0);
  const timerRef = useRef<number | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDraftName(name);
      setDraft(sanitizeAvatar(avatar));
      setCelebrating(false);
      setSparkleKey(0);
    }
    wasOpenRef.current = open;
  }, [open, name, avatar]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        soundEngine.play('click');
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const triggerOutfitSparkle = () => {
    soundEngine.unlock();
    soundEngine.play('outfit');
    setSparkleKey((k) => k + 1);
    setCelebrating(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCelebrating(false);
    }, 650);
  };

  const updateField = <K extends keyof AvatarConfig>(key: K, value: AvatarConfig[K]) => {
    setDraft((prev) => {
      if (prev[key] === value) return prev;
      return { ...prev, [key]: value };
    });
    triggerOutfitSparkle();
  };

  const handleRandomize = () => {
    setDraft(sanitizeAvatar(createRandomAvatar(draft.ringColor)));
    triggerOutfitSparkle();
  };

  const handleApplyPreset = (presetAvatar: AvatarConfig) => {
    setDraft(sanitizeAvatar(presetAvatar));
    triggerOutfitSparkle();
  };

  const handleSave = () => {
    soundEngine.unlock();
    soundEngine.play('coin');
    const trimmed = draftName.trim().slice(0, 14);
    const fallback = name.trim().slice(0, 14) || 'Bé Mochi';
    onSave(showNameInput ? trimmed || fallback : fallback, sanitizeAvatar(draft));
  };

  const currentItems = useMemo(() => {
    switch (activeTab) {
      case 'species':
        return SPECIES;
      case 'palette':
        return PALETTES;
      case 'expression':
        return EXPRESSIONS;
      case 'hat':
        return HATS;
      case 'outfit':
        return OUTFITS;
      case 'accessory':
        return ACCESSORIES;
      case 'ringColor':
        return RING_COLORS;
    }
  }, [activeTab]);

  if (!open) return null;

  return (
    <div
      className="mp-wardrobe-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          soundEngine.play('click');
          onClose();
        }
      }}
    >
      <div className="mp-wardrobe-sheet">
        {/* Top Sunny Showcase Stage */}
        <div className="mp-wardrobe-stage">
          <div className="mp-wardrobe-topbar">
            <h2 className="font-display text-lg truncate">{title}</h2>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                className="btn btn-gold btn-sm"
                onClick={handleRandomize}
              >
                <Dices size={15} strokeWidth={2.6} />
                Ngẫu nhiên
              </button>
              <button
                type="button"
                className="btn btn-cream btn-icon-sm"
                onClick={() => {
                  soundEngine.play('click');
                  onClose();
                }}
                aria-label="Đóng tủ đồ"
              >
                <X size={16} strokeWidth={2.8} />
              </button>
            </div>
          </div>

          {/* Pedestal + Animated Big Mascot */}
          <div className="mp-wardrobe-pedestal-wrap">
            {activeTab !== 'ringColor' && <div className="mp-wardrobe-pedestal" />}

            {sparkleKey > 0 && (
              <div key={sparkleKey} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
                {SPARKLE_VECTORS.map((sp, i) => (
                  <svg
                    key={i}
                    width={sp.size}
                    height={sp.size}
                    viewBox="0 0 24 24"
                    className="mp-wardrobe-sparkle"
                    style={
                      {
                        marginLeft: `-${sp.size / 2}px`,
                        marginTop: `-${sp.size / 2}px`,
                        animationDelay: sp.delay,
                        '--sx': sp.x,
                        '--sy': sp.y,
                      } as CSSProperties
                    }
                    aria-hidden="true"
                  >
                    <path
                      d="M12 1 Q12 9 23 12 Q12 15 12 23 Q12 15 1 12 Q12 9 12 1 Z"
                      fill={sp.color}
                      stroke="#3A261D"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    />
                  </svg>
                ))}
              </div>
            )}

            <div style={{ position: 'relative', zIndex: 1, marginTop: activeTab === 'ringColor' ? '2px' : '-4px' }}>
              <MascotAvatar
                avatar={draft}
                size={156}
                mood={celebrating ? 'happy' : 'idle'}
                showRing={activeTab === 'ringColor'}
                active={activeTab === 'ringColor'}
                animated
              />
            </div>
          </div>

          {/* 1-Tap Combo Presets */}
          <div className="mp-wardrobe-presets no-scrollbar" aria-label="Combo gợi ý">
            <span className="text-xs font-black text-soft shrink-0" style={{ paddingRight: '2px' }}>
              Combo gợi ý:
            </span>
            {PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="mp-preset-pill"
                onClick={() => handleApplyPreset(preset.avatar as AvatarConfig)}
              >
                <MascotAvatar avatar={preset.avatar as AvatarConfig} size={22} />
                <span>{preset.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Optional Player Name Input */}
        {showNameInput && (
          <div
            className="flex items-center gap-2 shrink-0"
            style={{
              padding: '9px 14px',
              background: '#FFFDF7',
              borderBottom: '1.5px solid var(--cream-border)',
            }}
          >
            <span className="text-xs font-black text-soft shrink-0 inline-flex items-center gap-1">
              <Pencil size={13} strokeWidth={2.6} />
              Tên:
            </span>
            <input
              type="text"
              className="input-cozy"
              style={{ minHeight: '35px', padding: '5px 12px', fontSize: '0.88rem' }}
              value={draftName}
              maxLength={14}
              placeholder="Nhập tên của bạn..."
              onChange={(e) => setDraftName(e.target.value)}
            />
            <span className="text-xs text-muted tabular-nums shrink-0">
              {draftName.length}/14
            </span>
          </div>
        )}

        {/* Scrollable Category Tabs */}
        <div className="mp-wardrobe-tabs no-scrollbar" role="tablist" aria-label="Danh mục trang phục">
          {TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`mp-wardrobe-tab${active ? ' mp-wardrobe-tab-active' : ''}`}
                onClick={() => {
                  soundEngine.play('click');
                  setActiveTab(id);
                }}
              >
                <Icon size={14} strokeWidth={2.6} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* 4-Column Visual Preview Grid */}
        <div className="mp-wardrobe-grid no-scrollbar" role="tabpanel">
          {currentItems.map((item) => {
            const isSelected = draft[activeTab] === item.id;

            let preview: ReactElement;
            if (activeTab === 'palette') {
              const p = item as (typeof PALETTES)[number];
              preview = (
                <div
                  className="mp-wardrobe-swatch"
                  style={{
                    background: `linear-gradient(155deg, ${p.base} 0%, ${p.base} 60%, ${p.shade} 100%)`,
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      bottom: '6px',
                      left: '8px',
                      width: '10px',
                      height: '10px',
                      borderRadius: '50%',
                      background: p.cheek,
                      border: '1.5px solid #3A261D',
                    }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      top: '7px',
                      right: '7px',
                      width: '9px',
                      height: '9px',
                      borderRadius: '50%',
                      background: p.ear,
                      border: '1.5px solid #3A261D',
                    }}
                  />
                </div>
              );
            } else if (activeTab === 'ringColor') {
              const rc = item as (typeof RING_COLORS)[number];
              const ringPreview = sanitizeAvatar({ ...draft, ringColor: rc.id });
              preview = <MascotAvatar avatar={ringPreview} size={54} showRing />;
            } else if (activeTab === 'species') {
              const spPreview = sanitizeAvatar({
                ...draft,
                species: item.id,
                hat: 'none',
                outfit: 'none',
                accessory: 'none',
              });
              preview = <MascotAvatar avatar={spPreview} size={54} />;
            } else if (activeTab === 'expression') {
              const exPreview = sanitizeAvatar({
                ...draft,
                expression: item.id,
                hat: 'none',
                accessory: 'none',
              });
              preview = (
                <div style={{ width: 54, height: 54, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <div style={{ transform: 'scale(1.26) translateY(3px)' }}>
                    <MascotAvatar avatar={exPreview} size={52} />
                  </div>
                </div>
              );
            } else if (activeTab === 'hat') {
              const hatPreview = sanitizeAvatar({
                ...draft,
                hat: item.id,
                outfit: 'none',
                accessory: 'none',
              });
              preview = (
                <div style={{ width: 54, height: 54, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <div style={{ transform: 'scale(1.08) translateY(7px)' }}>
                    <MascotAvatar avatar={hatPreview} size={52} />
                  </div>
                </div>
              );
            } else if (activeTab === 'outfit') {
              const outPreview = sanitizeAvatar({
                ...draft,
                outfit: item.id,
                hat: 'none',
                accessory: 'none',
              });
              preview = (
                <div style={{ width: 54, height: 54, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <div style={{ transform: 'scale(1.16) translateY(-9px)' }}>
                    <MascotAvatar avatar={outPreview} size={52} />
                  </div>
                </div>
              );
            } else {
              const accPreview = sanitizeAvatar({
                ...draft,
                accessory: item.id,
                hat: 'none',
              });
              preview = <MascotAvatar avatar={accPreview} size={54} />;
            }

            return (
              <button
                key={item.id}
                type="button"
                className={`mp-wardrobe-tile${isSelected ? ' mp-wardrobe-tile-active' : ''}`}
                aria-pressed={isSelected}
                onClick={() =>
                  updateField(
                    activeTab,
                    item.id as AvatarConfig[typeof activeTab],
                  )
                }
              >
                {isSelected && (
                  <span className="mp-wardrobe-check" aria-hidden="true">
                    <Check size={11} strokeWidth={3.4} />
                  </span>
                )}
                {preview}
                <span className="mp-wardrobe-tile-label">{item.name}</span>
              </button>
            );
          })}
        </div>

        {/* Sticky Bottom Save Bar */}
        <div className="mp-wardrobe-footer">
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            onClick={handleSave}
          >
            <Check size={19} strokeWidth={3} />
            Lưu trang phục ✨
          </button>
        </div>
      </div>
    </div>
  );
}

export default WardrobeModal;
