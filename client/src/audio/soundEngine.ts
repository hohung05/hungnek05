export type BgmTrack = 'sunny' | 'starlight';

export interface AudioSettings {
  bgmEnabled: boolean;
  sfxEnabled: boolean;
  bgmVolume: number;
  sfxVolume: number;
  track: BgmTrack;
}

export type SfxName =
  | 'click'
  | 'diceShake'
  | 'diceLand'
  | 'doubles'
  | 'hop'
  | 'passGo'
  | 'buy'
  | 'coin'
  | 'pay'
  | 'cardFlip'
  | 'build'
  | 'sell'
  | 'jail'
  | 'bid'
  | 'auctionWin'
  | 'tradeOffer'
  | 'tradeAccept'
  | 'outfit'
  | 'emote'
  | 'turnStart'
  | 'bankrupt'
  | 'victory'
  | 'error';

export interface SfxOptions {
  step?: number;
  pitch?: number;
  volume?: number;
}

export type AudioListener = (settings: AudioSettings) => void;

const STORAGE_KEY = 'mochipoly_audio_v1';

const DEFAULT_SETTINGS: AudioSettings = {
  bgmEnabled: true,
  sfxEnabled: true,
  bgmVolume: 0.32,
  sfxVolume: 0.65,
  track: 'sunny',
};

const NOTE_SEMITONES: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

const freqCache = new Map<string, number>();

function n(note: string): number {
  const cached = freqCache.get(note);
  if (cached !== undefined) return cached;
  const match = /^([A-G][#b]?)(-?\d)$/.exec(note);
  if (!match) return 440;
  const semi = NOTE_SEMITONES[match[1]];
  const octave = Number(match[2]);
  const midi = (octave + 1) * 12 + semi;
  const hz = 440 * Math.pow(2, (midi - 69) / 12);
  freqCache.set(note, hz);
  return hz;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function loadSettings(): AudioSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      bgmEnabled: typeof parsed.bgmEnabled === 'boolean' ? parsed.bgmEnabled : DEFAULT_SETTINGS.bgmEnabled,
      sfxEnabled: typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : DEFAULT_SETTINGS.sfxEnabled,
      bgmVolume: typeof parsed.bgmVolume === 'number' ? clamp01(parsed.bgmVolume) : DEFAULT_SETTINGS.bgmVolume,
      sfxVolume: typeof parsed.sfxVolume === 'number' ? clamp01(parsed.sfxVolume) : DEFAULT_SETTINGS.sfxVolume,
      track: parsed.track === 'sunny' || parsed.track === 'starlight' ? parsed.track : DEFAULT_SETTINGS.track,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings: AudioSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

interface MelodyEvent {
  note: string;
  dur: number; // in steps
  vel?: number;
}

// ============================================================================
// Track 1: "Thị Trấn Mochi" — 106 BPM, 4/4, C Major, 8-bar (128 sixteenth steps)
// Cozy sunlit marimba/bell melody + warm Rhodes chords + bouncy bass + soft shaker
// ============================================================================
const SUNNY_BPM = 106;
const SUNNY_STEP_SEC = 60 / SUNNY_BPM / 4; // 16th note
const SUNNY_TOTAL_STEPS = 128;

const SUNNY_CHORDS: string[][] = [
  ['C4', 'E4', 'G4', 'B4'], // Bar 0: Cmaj7
  ['A3', 'C4', 'E4', 'G4'], // Bar 1: Am7
  ['D4', 'F4', 'A4', 'C5'], // Bar 2: Dm7
  ['G3', 'B3', 'D4', 'F4'], // Bar 3: G7
  ['E4', 'G4', 'B4', 'D5'], // Bar 4: Em7
  ['A3', 'C#4', 'E4', 'G4'], // Bar 5: A7 (sunny sparkle lift)
  ['D4', 'F4', 'A4', 'C5'], // Bar 6: Dm7
  ['G3', 'C4', 'D4', 'F4'], // Bar 7: G7sus4 -> resolved on beat 3
];

const SUNNY_BASS: Array<[string, string, string]> = [
  ['C3', 'G3', 'E3'],
  ['A2', 'E3', 'C3'],
  ['D3', 'A3', 'F3'],
  ['G2', 'D3', 'B2'],
  ['E3', 'B3', 'G3'],
  ['A2', 'E3', 'G2'],
  ['D3', 'A3', 'C3'],
  ['G2', 'D3', 'F2'],
];

const SUNNY_MELODY: Record<number, MelodyEvent> = {
  // Bar 0 (Cmaj7)
  0: { note: 'E5', dur: 2, vel: 0.9 },
  2: { note: 'G5', dur: 2, vel: 0.78 },
  4: { note: 'C6', dur: 3, vel: 1.0 },
  8: { note: 'B5', dur: 2, vel: 0.85 },
  10: { note: 'G5', dur: 2, vel: 0.78 },
  12: { note: 'E5', dur: 3, vel: 0.86 },
  // Bar 1 (Am7)
  16: { note: 'C5', dur: 2, vel: 0.85 },
  18: { note: 'E5', dur: 2, vel: 0.8 },
  20: { note: 'A5', dur: 3, vel: 0.96 },
  24: { note: 'G5', dur: 2, vel: 0.85 },
  26: { note: 'E5', dur: 4, vel: 0.82 },
  // Bar 2 (Dm7)
  32: { note: 'F5', dur: 2, vel: 0.9 },
  34: { note: 'A5', dur: 2, vel: 0.84 },
  36: { note: 'C6', dur: 2, vel: 0.96 },
  38: { note: 'B5', dur: 2, vel: 0.78 },
  40: { note: 'A5', dur: 3, vel: 0.9 },
  44: { note: 'F5', dur: 2, vel: 0.8 },
  46: { note: 'E5', dur: 2, vel: 0.72 },
  // Bar 3 (G7)
  48: { note: 'D5', dur: 3, vel: 0.9 },
  52: { note: 'G5', dur: 2, vel: 0.85 },
  54: { note: 'A5', dur: 2, vel: 0.82 },
  56: { note: 'G5', dur: 4, vel: 0.88 },
  62: { note: 'E5', dur: 2, vel: 0.68 },
  // Bar 4 (Em7)
  64: { note: 'G5', dur: 2, vel: 0.92 },
  66: { note: 'B5', dur: 2, vel: 0.82 },
  68: { note: 'D6', dur: 3, vel: 1.0 },
  72: { note: 'B5', dur: 2, vel: 0.84 },
  74: { note: 'G5', dur: 2, vel: 0.78 },
  76: { note: 'B5', dur: 3, vel: 0.86 },
  // Bar 5 (A7)
  80: { note: 'C#6', dur: 2, vel: 0.92 },
  82: { note: 'A5', dur: 2, vel: 0.78 },
  84: { note: 'E6', dur: 3, vel: 0.96 },
  88: { note: 'C#6', dur: 2, vel: 0.82 },
  90: { note: 'A5', dur: 4, vel: 0.8 },
  // Bar 6 (Dm7)
  96: { note: 'A5', dur: 2, vel: 0.92 },
  98: { note: 'F5', dur: 2, vel: 0.8 },
  100: { note: 'D6', dur: 2, vel: 0.98 },
  102: { note: 'C6', dur: 2, vel: 0.88 },
  104: { note: 'A5', dur: 2, vel: 0.84 },
  106: { note: 'F5', dur: 2, vel: 0.78 },
  108: { note: 'G5', dur: 3, vel: 0.86 },
  // Bar 7 (G7)
  112: { note: 'A5', dur: 2, vel: 0.88 },
  114: { note: 'G5', dur: 2, vel: 0.82 },
  116: { note: 'F5', dur: 2, vel: 0.84 },
  118: { note: 'D5', dur: 2, vel: 0.78 },
  120: { note: 'G5', dur: 4, vel: 0.86 },
  126: { note: 'D5', dur: 2, vel: 0.65 },
};

// ============================================================================
// Track 2: "Quán Cà Phê Sao" — 92 BPM, 3/4, F Major, 8-bar (48 eighth steps)
// Dreamy music-box / kalimba waltz
// ============================================================================
const STAR_BPM = 92;
const STAR_STEP_SEC = 60 / STAR_BPM / 2; // 8th note (6 steps per 3/4 bar)
const STAR_TOTAL_STEPS = 48;

const STAR_BARS: Array<{ root: string; chord: string[] }> = [
  { root: 'F3', chord: ['A3', 'C4', 'E4'] }, // Fmaj7
  { root: 'A3', chord: ['C4', 'E4', 'G4'] }, // Am7
  { root: 'Bb2', chord: ['F3', 'A3', 'D4'] }, // Bbmaj7
  { root: 'C3', chord: ['G3', 'Bb3', 'E4'] }, // C7
  { root: 'D3', chord: ['A3', 'C4', 'F4'] }, // Dm7
  { root: 'Bb2', chord: ['F3', 'A3', 'D4'] }, // Bbmaj7
  { root: 'G2', chord: ['D3', 'F3', 'Bb3'] }, // Gm7
  { root: 'C3', chord: ['G3', 'Bb3', 'D4'] }, // C9sus
];

const STAR_MELODY: Record<number, MelodyEvent> = {
  // Bar 0 (Fmaj7)
  0: { note: 'C6', dur: 3, vel: 0.92 },
  3: { note: 'A5', dur: 1, vel: 0.75 },
  4: { note: 'F5', dur: 2, vel: 0.84 },
  // Bar 1 (Am7)
  6: { note: 'G5', dur: 2, vel: 0.88 },
  8: { note: 'C6', dur: 2, vel: 0.92 },
  10: { note: 'E6', dur: 2, vel: 0.82 },
  // Bar 2 (Bbmaj7)
  12: { note: 'D6', dur: 3, vel: 0.94 },
  15: { note: 'C6', dur: 1, vel: 0.74 },
  16: { note: 'A5', dur: 2, vel: 0.84 },
  // Bar 3 (C7)
  18: { note: 'G5', dur: 4, vel: 0.86 },
  22: { note: 'A5', dur: 1, vel: 0.68 },
  23: { note: 'Bb5', dur: 1, vel: 0.72 },
  // Bar 4 (Dm7)
  24: { note: 'C6', dur: 2, vel: 0.94 },
  26: { note: 'F6', dur: 2, vel: 0.9 },
  28: { note: 'E6', dur: 2, vel: 0.84 },
  // Bar 5 (Bbmaj7)
  30: { note: 'D6', dur: 2, vel: 0.9 },
  32: { note: 'C6', dur: 2, vel: 0.82 },
  34: { note: 'A5', dur: 2, vel: 0.78 },
  // Bar 6 (Gm7)
  36: { note: 'Bb5', dur: 3, vel: 0.88 },
  39: { note: 'A5', dur: 1, vel: 0.72 },
  40: { note: 'G5', dur: 2, vel: 0.82 },
  // Bar 7 (C9sus)
  42: { note: 'A5', dur: 2, vel: 0.84 },
  44: { note: 'G5', dur: 3, vel: 0.78 },
};

const HOP_PENTATONIC = [
  'C5', 'D5', 'E5', 'G5', 'A5', 'C6', 'D6', 'E6', 'G6', 'A6', 'C7',
];

class SoundEngine {
  private settings: AudioSettings = loadSettings();
  private listeners = new Set<AudioListener>();

  private ctx: AudioContext | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private unlocked = false;
  private schedulerTimer: number | null = null;
  private nextNoteTime = 0;
  private currentStep = 0;
  private lastBidAt = 0;
  private bidStreak = 0;

  private readonly lookaheadMs = 35;
  private readonly scheduleAheadSec = 0.14;

  constructor() {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const handleGesture = () => {
        this.unlock();
        if (this.unlocked && this.ctx && this.ctx.state === 'running') {
          window.removeEventListener('pointerdown', handleGesture);
          window.removeEventListener('keydown', handleGesture);
          window.removeEventListener('touchstart', handleGesture);
        }
      };
      window.addEventListener('pointerdown', handleGesture, { passive: true });
      window.addEventListener('keydown', handleGesture, { passive: true });
      window.addEventListener('touchstart', handleGesture, { passive: true });

      document.addEventListener('visibilitychange', () => {
        this.handleVisibilityChange();
      });
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      const ctx = new AudioCtx();

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(3.5, ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, ctx.currentTime);
      compressor.release.setValueAtTime(0.18, ctx.currentTime);
      compressor.connect(ctx.destination);

      const bgmFilter = ctx.createBiquadFilter();
      bgmFilter.type = 'lowpass';
      bgmFilter.frequency.setValueAtTime(3900, ctx.currentTime);
      bgmFilter.Q.setValueAtTime(0.4, ctx.currentTime);
      bgmFilter.connect(compressor);

      const bgmGain = ctx.createGain();
      bgmGain.gain.setValueAtTime(
        this.settings.bgmEnabled ? this.settings.bgmVolume : 0,
        ctx.currentTime,
      );
      bgmGain.connect(bgmFilter);

      const sfxGain = ctx.createGain();
      sfxGain.gain.setValueAtTime(
        this.settings.sfxEnabled ? this.settings.sfxVolume : 0,
        ctx.currentTime,
      );
      sfxGain.connect(compressor);

      // Soft shared noise buffer (0.3s) for shakers, dice rattles, card flip
      const sampleCount = Math.floor(ctx.sampleRate * 0.3);
      const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      this.ctx = ctx;
      this.bgmGain = bgmGain;
      this.sfxGain = sfxGain;
      this.noiseBuffer = buffer;
      return ctx;
    } catch {
      return null;
    }
  }

  private handleVisibilityChange(): void {
    if (!this.ctx || typeof document === 'undefined') return;
    if (document.hidden) {
      this.stopScheduler();
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (this.unlocked) {
      if (this.ctx.state === 'suspended') {
        void this.ctx
          .resume()
          .then(() => {
            if (this.settings.bgmEnabled && !document.hidden) {
              this.startScheduler(false);
            }
          })
          .catch(() => {});
      } else if (this.settings.bgmEnabled) {
        this.startScheduler(false);
      }
    }
  }

  private emit(): void {
    saveSettings(this.settings);
    const snapshot = this.getSettings();
    this.listeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch {
        // Ignore subscriber error
      }
    });
  }

  private syncGains(): void {
    if (!this.ctx || !this.bgmGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const targetBgm = this.settings.bgmEnabled ? this.settings.bgmVolume : 0;
    const targetSfx = this.settings.sfxEnabled ? this.settings.sfxVolume : 0;
    this.bgmGain.gain.cancelScheduledValues(now);
    this.bgmGain.gain.setTargetAtTime(targetBgm, now, 0.04);
    this.sfxGain.gain.cancelScheduledValues(now);
    this.sfxGain.gain.setTargetAtTime(targetSfx, now, 0.02);
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.unlocked = true;

    const onRunning = () => {
      this.syncGains();
      if (this.settings.bgmEnabled && (typeof document === 'undefined' || !document.hidden)) {
        this.startScheduler(false);
      }
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(onRunning).catch(() => {});
    } else if (ctx.state === 'running') {
      onRunning();
    }
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public subscribe(fn: AudioListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  public setBgmEnabled(enabled: boolean): void {
    if (this.settings.bgmEnabled === enabled) return;
    this.settings = { ...this.settings, bgmEnabled: enabled };
    if (enabled) {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') {
        this.startScheduler(false);
      }
    } else {
      this.stopScheduler();
    }
    this.syncGains();
    this.emit();
  }

  public setSfxEnabled(enabled: boolean): void {
    if (this.settings.sfxEnabled === enabled) return;
    this.settings = { ...this.settings, sfxEnabled: enabled };
    this.syncGains();
    this.emit();
  }

  public setBgmVolume(volume: number): void {
    const next = clamp01(volume);
    if (this.settings.bgmVolume === next) return;
    this.settings = { ...this.settings, bgmVolume: next };
    this.syncGains();
    this.emit();
  }

  public setSfxVolume(volume: number): void {
    const next = clamp01(volume);
    if (this.settings.sfxVolume === next) return;
    this.settings = { ...this.settings, sfxVolume: next };
    this.syncGains();
    this.emit();
  }

  public setTrack(track: BgmTrack): void {
    if (this.settings.track === track) return;
    this.settings = { ...this.settings, track };
    this.currentStep = 0;
    if (this.settings.bgmEnabled && this.ctx && this.ctx.state === 'running') {
      this.stopScheduler();
      this.startScheduler(true);
    }
    this.emit();
  }

  public toggleBgm(): void {
    this.setBgmEnabled(!this.settings.bgmEnabled);
  }

  public toggleSfx(): void {
    this.setSfxEnabled(!this.settings.sfxEnabled);
  }

  // ---------- Lookahead BGM Scheduler ----------

  private startScheduler(resetStep: boolean): void {
    if (!this.ctx || typeof window === 'undefined') return;
    if (this.schedulerTimer !== null) return;
    if (resetStep) {
      this.currentStep = 0;
    }
    this.nextNoteTime = this.ctx.currentTime + 0.06;
    this.schedulerTimer = window.setInterval(() => {
      this.schedulerTick();
    }, this.lookaheadMs);
  }

  private stopScheduler(): void {
    if (this.schedulerTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private schedulerTick(): void {
    if (
      !this.ctx ||
      !this.bgmGain ||
      !this.settings.bgmEnabled ||
      this.ctx.state !== 'running' ||
      (typeof document !== 'undefined' && document.hidden)
    ) {
      return;
    }

    // If tab lagged badly, resync gracefully without bursting backlog
    if (this.nextNoteTime < this.ctx.currentTime - 0.25) {
      this.nextNoteTime = this.ctx.currentTime + 0.05;
    }

    const horizon = this.ctx.currentTime + this.scheduleAheadSec;
    while (this.nextNoteTime < horizon) {
      if (this.settings.track === 'sunny') {
        this.scheduleSunnyStep(this.currentStep, this.nextNoteTime);
        this.nextNoteTime += SUNNY_STEP_SEC;
        this.currentStep = (this.currentStep + 1) % SUNNY_TOTAL_STEPS;
      } else {
        this.scheduleStarlightStep(this.currentStep, this.nextNoteTime);
        this.nextNoteTime += STAR_STEP_SEC;
        this.currentStep = (this.currentStep + 1) % STAR_TOTAL_STEPS;
      }
    }
  }

  private scheduleSunnyStep(step: number, time: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const bar = Math.floor(step / 16);
    const inBar = step % 16;

    // Gentle sunny swing on even/odd 16ths
    const swing = inBar % 2 === 1 ? SUNNY_STEP_SEC * 0.14 : 0;
    const t = time + swing;

    // Marimba / bell melody
    const mel = SUNNY_MELODY[step];
    if (mel) {
      this.playMarimba(this.bgmGain, n(mel.note), t, mel.dur * SUNNY_STEP_SEC, (mel.vel ?? 0.85) * 0.21);
    }

    // Warm Rhodes-like triangle chords (bar 7 switches sus4 -> G7 at beat 3)
    if (inBar === 0 || inBar === 6 || inBar === 12) {
      const chord =
        bar === 7 && inBar >= 8 ? ['G3', 'B3', 'D4', 'F4'] : SUNNY_CHORDS[bar];
      const dur = inBar === 0 ? SUNNY_STEP_SEC * 5.2 : SUNNY_STEP_SEC * 3.8;
      const gain = inBar === 0 ? 0.055 : 0.036;
      this.playRhodesChord(this.bgmGain, chord, t, dur, gain);
    }

    // Gentle bouncy bass
    const [root, fifth, third] = SUNNY_BASS[bar];
    if (inBar === 0) this.playSoftBass(this.bgmGain, n(root), t, SUNNY_STEP_SEC * 3.2, 0.19);
    if (inBar === 6) this.playSoftBass(this.bgmGain, n(third), t, SUNNY_STEP_SEC * 1.8, 0.12);
    if (inBar === 8) this.playSoftBass(this.bgmGain, n(fifth), t, SUNNY_STEP_SEC * 2.8, 0.16);
    if (inBar === 14) this.playSoftBass(this.bgmGain, n(third), t, SUNNY_STEP_SEC * 1.8, 0.11);

    // Super-soft filtered noise shaker on 8ths
    if (inBar % 2 === 0) {
      const accent = inBar % 4 === 2 ? 0.028 : 0.015;
      this.playNoiseBurst(this.bgmGain, t, 0.028, 6800, 2.2, accent, 'bandpass');
    }
    // Delicate cozy woodblock pulse on beats 2 & 4
    if (inBar === 4 || inBar === 12) {
      this.playTone(this.bgmGain, 'sine', 780, 620, t, 0.045, 0.024, 0.002);
    }
  }

  private scheduleStarlightStep(step: number, time: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const bar = Math.floor(step / 6);
    const inBar = step % 6;
    const spec = STAR_BARS[bar];

    // Waltz oom-pah-pah accompaniment
    if (inBar === 0) {
      this.playSoftBass(this.bgmGain, n(spec.root), time, STAR_STEP_SEC * 2.4, 0.16);
    } else if (inBar === 2 || inBar === 4) {
      const gain = inBar === 2 ? 0.042 : 0.032;
      spec.chord.forEach((noteName, idx) => {
        this.playTone(
          this.bgmGain!,
          'triangle',
          n(noteName),
          n(noteName),
          time + idx * 0.016,
          STAR_STEP_SEC * 1.9,
          gain,
          0.012,
        );
      });
    }

    // Dreamy music-box / kalimba melody
    const mel = STAR_MELODY[step];
    if (mel) {
      this.playMusicBox(this.bgmGain, n(mel.note), time, mel.dur * STAR_STEP_SEC + 0.18, (mel.vel ?? 0.85) * 0.18);
    }
  }

  // ---------- Instrument Primitives ----------

  private playTone(
    dest: AudioNode,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    time: number,
    dur: number,
    peak: number,
    attack = 0.006,
  ): void {
    if (!this.ctx || peak <= 0.0001) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), time);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), time + Math.max(0.01, dur));
    }

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + Math.min(attack, dur * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private playMarimba(dest: AudioNode, freq: number, time: number, dur: number, peak: number): void {
    // Cozy sine body + gentle fast-decaying 4th harmonic mallet ping
    this.playTone(dest, 'sine', freq, freq, time, Math.max(0.18, dur * 1.15), peak, 0.004);
    this.playTone(dest, 'triangle', freq * 2, freq * 2, time, 0.09, peak * 0.22, 0.002);
    this.playTone(dest, 'sine', freq * 4, freq * 4, time, 0.032, peak * 0.1, 0.001);
  }

  private playMusicBox(dest: AudioNode, freq: number, time: number, dur: number, peak: number): void {
    this.playTone(dest, 'sine', freq, freq, time, Math.max(0.32, dur), peak, 0.003);
    this.playTone(dest, 'sine', freq * 2, freq * 2, time, Math.max(0.16, dur * 0.45), peak * 0.26, 0.002);
    this.playTone(dest, 'sine', freq * 3, freq * 3, time, 0.06, peak * 0.08, 0.001);
  }

  private playRhodesChord(
    dest: AudioNode,
    notes: string[],
    time: number,
    dur: number,
    peakPerNote: number,
  ): void {
    notes.forEach((noteName, i) => {
      const f = n(noteName);
      this.playTone(dest, 'triangle', f, f, time + i * 0.008, dur, peakPerNote, 0.018);
      this.playTone(dest, 'sine', f * 2, f * 2, time + i * 0.008, 0.11, peakPerNote * 0.18, 0.006);
    });
  }

  private playSoftBass(dest: AudioNode, freq: number, time: number, dur: number, peak: number): void {
    this.playTone(dest, 'sine', freq, freq, time, dur, peak, 0.01);
    this.playTone(dest, 'triangle', freq, freq, time, dur * 0.65, peak * 0.35, 0.008);
  }

  private playNoiseBurst(
    dest: AudioNode,
    time: number,
    dur: number,
    filterFreq: number,
    q: number,
    peak: number,
    filterType: BiquadFilterType = 'bandpass',
  ): void {
    if (!this.ctx || !this.noiseBuffer || peak <= 0.0001) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, time);
    filter.Q.setValueAtTime(q, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + Math.min(0.004, dur * 0.3));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(time);
    src.stop(time + dur + 0.02);
  }

  // ---------- SFX Player ----------

  public play(sfx: SfxName, opts?: SfxOptions): void {
    if (!this.settings.sfxEnabled || this.settings.sfxVolume <= 0.001) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') return;

    const t = ctx.currentTime + 0.004;
    const v = opts?.volume !== undefined ? clamp01(opts.volume) : 1;
    const out = this.sfxGain;

    switch (sfx) {
      case 'click': {
        this.playTone(out, 'sine', 620, 880, t, 0.055, 0.18 * v, 0.002);
        this.playTone(out, 'triangle', 1240, 960, t, 0.03, 0.06 * v, 0.001);
        break;
      }

      case 'diceShake': {
        const offsets = [0, 0.055, 0.115, 0.17, 0.23, 0.295];
        offsets.forEach((off, i) => {
          const base = 520 + (i % 3) * 145 + Math.random() * 70;
          this.playTone(out, 'triangle', base, base * 0.72, t + off, 0.038, 0.11 * v, 0.001);
          this.playNoiseBurst(out, t + off, 0.026, 2600 + i * 240, 3.0, 0.08 * v);
        });
        break;
      }

      case 'diceLand': {
        // Two crisp staggered ivory clacks on soft board felt
        this.playTone(out, 'triangle', 420, 175, t, 0.065, 0.26 * v, 0.001);
        this.playNoiseBurst(out, t, 0.035, 1900, 1.8, 0.14 * v);
        this.playTone(out, 'triangle', 510, 210, t + 0.075, 0.06, 0.22 * v, 0.001);
        this.playNoiseBurst(out, t + 0.075, 0.03, 2200, 2.0, 0.11 * v);
        this.playTone(out, 'sine', 660, 480, t + 0.135, 0.035, 0.1 * v, 0.001);
        break;
      }

      case 'doubles': {
        const notes = ['C5', 'E5', 'G5', 'C6', 'E6'];
        notes.forEach((note, i) => {
          this.playMusicBox(out, n(note), t + i * 0.055, 0.34, 0.2 * v);
        });
        break;
      }

      case 'hop': {
        const rawStep = Math.max(0, Math.floor(opts?.step ?? 0));
        const idx = Math.min(rawStep, HOP_PENTATONIC.length - 1);
        const f = n(HOP_PENTATONIC[idx]);
        this.playTone(out, 'sine', f * 0.86, f * 1.12, t, 0.078, 0.2 * v, 0.003);
        this.playTone(out, 'triangle', f * 2, f * 2.05, t + 0.008, 0.04, 0.05 * v, 0.002);
        break;
      }

      case 'passGo': {
        const notes = ['C5', 'E5', 'G5', 'B5', 'C6'];
        notes.forEach((note, i) => {
          this.playMarimba(out, n(note), t + i * 0.06, 0.32, 0.22 * v);
        });
        this.playMusicBox(out, n('G6'), t + 0.3, 0.5, 0.14 * v);
        break;
      }

      case 'buy': {
        // Cozy ka-ching!
        this.playNoiseBurst(out, t, 0.032, 3400, 2.2, 0.11 * v);
        this.playTone(out, 'triangle', 540, 320, t, 0.04, 0.16 * v, 0.001);
        this.playMusicBox(out, n('E6'), t + 0.055, 0.38, 0.22 * v);
        this.playMusicBox(out, n('B6'), t + 0.115, 0.46, 0.19 * v);
        break;
      }

      case 'coin': {
        this.playMusicBox(out, n('B5'), t, 0.18, 0.2 * v);
        this.playMusicBox(out, n('E6'), t + 0.065, 0.32, 0.22 * v);
        break;
      }

      case 'pay': {
        const notes = ['E5', 'C5', 'A4'];
        notes.forEach((note, i) => {
          this.playMarimba(out, n(note), t + i * 0.055, 0.16, 0.18 * v);
        });
        break;
      }

      case 'cardFlip': {
        this.playNoiseBurst(out, t, 0.11, 2200, 1.1, 0.14 * v, 'bandpass');
        this.playTone(out, 'sine', 380, 740, t + 0.045, 0.075, 0.12 * v, 0.004);
        break;
      }

      case 'build': {
        // Two cute toy hammer knocks + bright house-up triad
        this.playTone(out, 'triangle', 310, 160, t, 0.05, 0.22 * v, 0.001);
        this.playTone(out, 'triangle', 370, 190, t + 0.085, 0.05, 0.22 * v, 0.001);
        ['G5', 'B5', 'D6'].forEach((note, i) => {
          this.playMarimba(out, n(note), t + 0.16 + i * 0.045, 0.26, 0.18 * v);
        });
        break;
      }

      case 'sell': {
        this.playMarimba(out, n('D5'), t, 0.12, 0.18 * v);
        this.playMarimba(out, n('A4'), t + 0.06, 0.14, 0.16 * v);
        this.playMusicBox(out, n('E6'), t + 0.125, 0.26, 0.16 * v);
        break;
      }

      case 'jail': {
        // Playful soft "clang-boop" descending
        this.playTone(out, 'triangle', 360, 290, t, 0.16, 0.2 * v, 0.002);
        this.playTone(out, 'sine', 540, 440, t, 0.22, 0.12 * v, 0.002);
        this.playTone(out, 'sine', 310, 175, t + 0.14, 0.26, 0.22 * v, 0.006);
        this.playNoiseBurst(out, t, 0.06, 1800, 4.0, 0.09 * v);
        break;
      }

      case 'bid': {
        const nowMs = Date.now();
        if (nowMs - this.lastBidAt < 4500) {
          this.bidStreak = Math.min(this.bidStreak + 1, 10);
        } else {
          this.bidStreak = 0;
        }
        this.lastBidAt = nowMs;

        let mult = Math.pow(2, this.bidStreak / 12);
        if (opts?.pitch !== undefined && Number.isFinite(opts.pitch)) {
          mult =
            opts.pitch >= 0.4 && opts.pitch <= 3
              ? opts.pitch
              : Math.pow(2, Math.max(-6, Math.min(14, opts.pitch)) / 12);
        } else if (opts?.step !== undefined && Number.isFinite(opts.step)) {
          mult = Math.pow(2, Math.max(0, Math.min(14, opts.step)) / 12);
        }
        this.playMarimba(out, n('G5') * mult, t, 0.16, 0.22 * v);
        this.playTone(out, 'triangle', 420 * mult, 260 * mult, t, 0.04, 0.12 * v, 0.001);
        break;
      }

      case 'auctionWin': {
        // Gavel double tap + cheerful fanfare
        this.playTone(out, 'triangle', 340, 150, t, 0.055, 0.25 * v, 0.001);
        this.playTone(out, 'triangle', 340, 150, t + 0.1, 0.055, 0.25 * v, 0.001);
        ['C5', 'E5', 'G5', 'C6'].forEach((note, i) => {
          this.playMusicBox(out, n(note), t + 0.19 + i * 0.06, 0.38, 0.2 * v);
        });
        break;
      }

      case 'tradeOffer': {
        ['F5', 'A5', 'C6'].forEach((note, i) => {
          this.playMarimba(out, n(note), t + i * 0.075, 0.24, 0.18 * v);
        });
        break;
      }

      case 'tradeAccept': {
        ['C5', 'E5', 'G5', 'A5', 'C6'].forEach((note, i) => {
          this.playMusicBox(out, n(note), t + i * 0.055, 0.36, 0.19 * v);
        });
        break;
      }

      case 'outfit': {
        // Cute sparkle pop-twinkle!
        this.playTone(out, 'sine', 440, 820, t, 0.07, 0.16 * v, 0.002);
        this.playMusicBox(out, n('C6'), t + 0.03, 0.22, 0.15 * v);
        this.playMusicBox(out, n('E6'), t + 0.075, 0.24, 0.16 * v);
        this.playMusicBox(out, n('A6'), t + 0.12, 0.3, 0.15 * v);
        break;
      }

      case 'emote': {
        this.playTone(out, 'sine', 460, 760, t, 0.08, 0.17 * v, 0.003);
        this.playTone(out, 'sine', 760, 620, t + 0.06, 0.06, 0.1 * v, 0.002);
        break;
      }

      case 'turnStart': {
        ['G5', 'C6', 'E6'].forEach((note, i) => {
          this.playMusicBox(out, n(note), t + i * 0.065, 0.32, 0.18 * v);
        });
        break;
      }

      case 'bankrupt': {
        const notes = ['G4', 'F#4', 'F4', 'E4'];
        notes.forEach((note, i) => {
          const isLast = i === notes.length - 1;
          const f = n(note);
          this.playTone(
            out,
            'triangle',
            f,
            isLast ? f * 0.88 : f * 0.98,
            t + i * 0.18,
            isLast ? 0.55 : 0.17,
            0.2 * v,
            0.015,
          );
        });
        break;
      }

      case 'victory': {
        const seq: Array<[string, number, number]> = [
          ['C5', 0.0, 0.14],
          ['E5', 0.1, 0.14],
          ['G5', 0.2, 0.14],
          ['C6', 0.31, 0.26],
          ['G5', 0.49, 0.14],
          ['C6', 0.61, 0.72],
        ];
        seq.forEach(([note, off, dur]) => {
          this.playMarimba(out, n(note), t + off, dur + 0.12, 0.24 * v);
          this.playMusicBox(out, n(note) * 2, t + off + 0.01, dur + 0.2, 0.09 * v);
        });
        ['E5', 'G5', 'B5', 'E6', 'G6'].forEach((note, i) => {
          this.playMusicBox(out, n(note), t + 0.62 + i * 0.045, 0.75, 0.13 * v);
        });
        break;
      }

      case 'error': {
        this.playTone(out, 'triangle', 330, 275, t, 0.09, 0.18 * v, 0.003);
        this.playTone(out, 'triangle', 275, 220, t + 0.095, 0.12, 0.18 * v, 0.003);
        break;
      }
    }
  }
}

export const soundEngine = new SoundEngine();
export default soundEngine;
