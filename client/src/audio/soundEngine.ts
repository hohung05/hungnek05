export type BgmTrack = 'island' | 'sunny' | 'starlight' | 'cyberpunk';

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
  | 'diceBounce'
  | 'diceLand'
  | 'diceReveal'
  | 'doubles'
  | 'hop'
  | 'passGo'
  | 'buy'
  | 'coin'
  | 'coinStream'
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
  | 'zoomWhoosh'
  | 'tileTap'
  | 'jailSlam'
  | 'airportFly'
  | 'festivalHost'
  | 'upgrade'
  | 'saleOffer'
  | 'timerTick'
  | 'autoPlay'
  | 'error';

export interface SfxOptions {
  step?: number;
  pitch?: number;
  volume?: number;
  isDouble?: boolean;
  count?: number;
}

export type AudioListener = (settings: AudioSettings) => void;

const STORAGE_KEY = 'mochipoly_audio_v1';

const DEFAULT_SETTINGS: AudioSettings = {
  bgmEnabled: true,
  sfxEnabled: true,
  bgmVolume: 0.34,
  sfxVolume: 0.68,
  track: 'island',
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

function isValidTrack(val: unknown): val is BgmTrack {
  return (
    val === 'island' ||
    val === 'sunny' ||
    val === 'starlight' ||
    val === 'cyberpunk'
  );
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
      track: isValidTrack(parsed.track) ? parsed.track : DEFAULT_SETTINGS.track,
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
// Track 0 (Default): "Đảo Tỉ Phú" — 114 BPM, 4/4, G Major, 8-bar (128 steps)
// Upbeat joyful tropical-arcade marimba/xylophone + bouncy ukulele chords +
// warm walking bass + snappy woodblock & crisp shaker.
// ============================================================================
const ISLAND_BPM = 114;
const ISLAND_STEP_SEC = 60 / ISLAND_BPM / 4; // 16th note
const ISLAND_TOTAL_STEPS = 128;

const ISLAND_CHORDS: string[][] = [
  ['G4', 'B4', 'D5', 'E5'], // Bar 0: G6
  ['E4', 'G4', 'B4', 'D5'], // Bar 1: Em7
  ['A4', 'C5', 'E5', 'G5'], // Bar 2: Am7
  ['D4', 'F#4', 'A4', 'C5'], // Bar 3: D7
  ['B4', 'D5', 'F#5', 'A5'], // Bar 4: Bm7
  ['E4', 'G#4', 'B4', 'D5'], // Bar 5: E7 (bright sunny lift!)
  ['A4', 'C5', 'E5', 'G5'], // Bar 6: Am7
  ['D4', 'G4', 'A4', 'C5'], // Bar 7: D7sus4 -> D7 on beat 3
];

const ISLAND_BASS: Array<[string, string, string, string]> = [
  ['G2', 'B2', 'D3', 'E3'],
  ['E2', 'G2', 'B2', 'D3'],
  ['A2', 'C3', 'E3', 'G3'],
  ['D3', 'A2', 'F#2', 'A2'],
  ['B2', 'D3', 'F#3', 'D3'],
  ['E2', 'G#2', 'B2', 'D3'],
  ['A2', 'E3', 'C3', 'A2'],
  ['D3', 'C3', 'B2', 'A2'],
];

const ISLAND_MELODY: Record<number, MelodyEvent> = {
  // Bar 0 (G6) — bright playful bounce
  0: { note: 'B5', dur: 2, vel: 0.94 },
  2: { note: 'D6', dur: 2, vel: 0.82 },
  4: { note: 'G6', dur: 2, vel: 1.0 },
  6: { note: 'E6', dur: 2, vel: 0.86 },
  8: { note: 'D6', dur: 2, vel: 0.92 },
  10: { note: 'B5', dur: 2, vel: 0.8 },
  12: { note: 'D6', dur: 2, vel: 0.88 },
  14: { note: 'E6', dur: 2, vel: 0.78 },
  // Bar 1 (Em7)
  16: { note: 'D6', dur: 2, vel: 0.9 },
  18: { note: 'B5', dur: 2, vel: 0.84 },
  20: { note: 'G5', dur: 2, vel: 0.94 },
  22: { note: 'B5', dur: 2, vel: 0.82 },
  24: { note: 'D6', dur: 3, vel: 0.96 },
  28: { note: 'B5', dur: 2, vel: 0.82 },
  // Bar 2 (Am7)
  32: { note: 'C6', dur: 2, vel: 0.92 },
  34: { note: 'E6', dur: 2, vel: 0.86 },
  36: { note: 'G6', dur: 2, vel: 0.98 },
  38: { note: 'E6', dur: 2, vel: 0.84 },
  40: { note: 'C6', dur: 2, vel: 0.88 },
  42: { note: 'A5', dur: 2, vel: 0.78 },
  44: { note: 'C6', dur: 2, vel: 0.86 },
  46: { note: 'E6', dur: 2, vel: 0.82 },
  // Bar 3 (D7)
  48: { note: 'D6', dur: 3, vel: 0.96 },
  52: { note: 'F#5', dur: 2, vel: 0.8 },
  54: { note: 'A5', dur: 2, vel: 0.86 },
  56: { note: 'C6', dur: 2, vel: 0.92 },
  58: { note: 'B5', dur: 2, vel: 0.82 },
  60: { note: 'A5', dur: 2, vel: 0.84 },
  // Bar 4 (Bm7) — sparkling lift
  64: { note: 'D6', dur: 2, vel: 0.94 },
  66: { note: 'F#6', dur: 2, vel: 0.86 },
  68: { note: 'A6', dur: 2, vel: 0.96 },
  70: { note: 'F#6', dur: 2, vel: 0.84 },
  72: { note: 'D6', dur: 2, vel: 0.9 },
  74: { note: 'B5', dur: 2, vel: 0.78 },
  76: { note: 'D6', dur: 3, vel: 0.88 },
  // Bar 5 (E7)
  80: { note: 'G#6', dur: 2, vel: 0.92 },
  82: { note: 'E6', dur: 2, vel: 0.82 },
  84: { note: 'B6', dur: 2, vel: 0.96 },
  86: { note: 'G#6', dur: 2, vel: 0.82 },
  88: { note: 'E6', dur: 3, vel: 0.9 },
  92: { note: 'D6', dur: 2, vel: 0.8 },
  // Bar 6 (Am7)
  96: { note: 'E6', dur: 2, vel: 0.94 },
  98: { note: 'C6', dur: 2, vel: 0.84 },
  100: { note: 'G6', dur: 2, vel: 0.98 },
  102: { note: 'E6', dur: 2, vel: 0.86 },
  104: { note: 'C6', dur: 2, vel: 0.88 },
  106: { note: 'E6', dur: 2, vel: 0.82 },
  108: { note: 'D6', dur: 2, vel: 0.88 },
  110: { note: 'C6', dur: 2, vel: 0.8 },
  // Bar 7 (D7sus4 -> D7 turnaround)
  112: { note: 'D6', dur: 2, vel: 0.92 },
  114: { note: 'C6', dur: 2, vel: 0.82 },
  116: { note: 'A5', dur: 2, vel: 0.86 },
  118: { note: 'F#5', dur: 2, vel: 0.78 },
  120: { note: 'A5', dur: 2, vel: 0.9 },
  122: { note: 'C6', dur: 2, vel: 0.88 },
  124: { note: 'D6', dur: 2, vel: 0.94 },
};

// ============================================================================
// Track 3: "Thành Phố Neon" — 118 BPM, 4/4, A Minor Synthwave, 8-bar (128 steps)
// Retro-futuristic driving synth bass + sparkling neon arpeggio + lush synth pads
// + soft crisp electronic kick/snare/hi-hat groove.
// ============================================================================
const CYBER_BPM = 118;
const CYBER_STEP_SEC = 60 / CYBER_BPM / 4; // 16th note
const CYBER_TOTAL_STEPS = 128;

const CYBER_BASS_ROOTS = ['A1', 'F1', 'C2', 'G1', 'A1', 'F1', 'D2', 'E2'] as const;
const CYBER_BASS_OCT = ['A2', 'F2', 'C3', 'G2', 'A2', 'F2', 'D3', 'E3'] as const;

const CYBER_CHORDS: string[][] = [
  ['A3', 'C4', 'E4', 'G4'], // Bar 0: Am7
  ['F3', 'A3', 'C4', 'E4'], // Bar 1: Fmaj7
  ['C4', 'E4', 'G4', 'B4'], // Bar 2: Cmaj7
  ['G3', 'B3', 'D4', 'F#4'], // Bar 3: Gmaj7
  ['A3', 'C4', 'E4', 'B4'], // Bar 4: Am9
  ['F3', 'A3', 'C4', 'G4'], // Bar 5: Fmaj9
  ['D4', 'F4', 'A4', 'C5'], // Bar 6: Dm7
  ['E3', 'G#3', 'B3', 'D4'], // Bar 7: E7 (dramatic cyber turnaround)
];

const CYBER_ARP_NOTES: string[][] = [
  ['A4', 'C5', 'E5', 'G5'],
  ['F4', 'A4', 'C5', 'E5'],
  ['C5', 'E5', 'G5', 'B5'],
  ['G4', 'B4', 'D5', 'G5'],
  ['A4', 'E5', 'B5', 'C6'],
  ['F4', 'C5', 'G5', 'A5'],
  ['D5', 'F5', 'A5', 'C6'],
  ['E5', 'G#5', 'B5', 'E6'],
];

const CYBER_LEAD: Record<number, MelodyEvent> = {
  // Bar 0 (Am7)
  0: { note: 'E5', dur: 3, vel: 0.92 },
  4: { note: 'A5', dur: 2, vel: 0.95 },
  6: { note: 'G5', dur: 2, vel: 0.84 },
  8: { note: 'E5', dur: 3, vel: 0.9 },
  12: { note: 'C5', dur: 2, vel: 0.82 },
  14: { note: 'D5', dur: 2, vel: 0.85 },
  // Bar 1 (Fmaj7)
  16: { note: 'E5', dur: 4, vel: 0.94 },
  22: { note: 'C5', dur: 2, vel: 0.82 },
  24: { note: 'A4', dur: 4, vel: 0.88 },
  // Bar 2 (Cmaj7)
  32: { note: 'G5', dur: 3, vel: 0.96 },
  36: { note: 'E5', dur: 2, vel: 0.86 },
  38: { note: 'D5', dur: 2, vel: 0.82 },
  40: { note: 'C5', dur: 3, vel: 0.9 },
  44: { note: 'E5', dur: 2, vel: 0.86 },
  46: { note: 'G5', dur: 2, vel: 0.92 },
  // Bar 3 (Gmaj7)
  48: { note: 'B5', dur: 4, vel: 0.98 },
  54: { note: 'G5', dur: 2, vel: 0.86 },
  56: { note: 'D5', dur: 4, vel: 0.88 },
  // Bar 4 (Am9) — electric synth climb
  64: { note: 'A5', dur: 2, vel: 0.96 },
  66: { note: 'B5', dur: 2, vel: 0.9 },
  68: { note: 'C6', dur: 3, vel: 1.0 },
  72: { note: 'B5', dur: 2, vel: 0.88 },
  74: { note: 'A5', dur: 2, vel: 0.86 },
  76: { note: 'E5', dur: 3, vel: 0.9 },
  // Bar 5 (Fmaj9)
  80: { note: 'G5', dur: 3, vel: 0.94 },
  84: { note: 'A5', dur: 2, vel: 0.92 },
  86: { note: 'G5', dur: 2, vel: 0.84 },
  88: { note: 'E5', dur: 4, vel: 0.88 },
  // Bar 6 (Dm7)
  96: { note: 'F5', dur: 2, vel: 0.94 },
  98: { note: 'A5', dur: 2, vel: 0.9 },
  100: { note: 'C6', dur: 3, vel: 0.98 },
  104: { note: 'A5', dur: 2, vel: 0.88 },
  106: { note: 'F5', dur: 2, vel: 0.84 },
  108: { note: 'D5', dur: 3, vel: 0.86 },
  // Bar 7 (E7 turnaround)
  112: { note: 'E5', dur: 2, vel: 0.92 },
  114: { note: 'G#5', dur: 2, vel: 0.9 },
  116: { note: 'B5', dur: 3, vel: 0.98 },
  120: { note: 'E6', dur: 3, vel: 1.0 },
  124: { note: 'B5', dur: 2, vel: 0.86 },
  126: { note: 'G#5', dur: 2, vel: 0.84 },
};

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
  'C5', 'D5', 'E5', 'G5', 'A5', 'C6', 'D6', 'E6', 'G6', 'A6', 'C7', 'D7',
];

const COIN_STREAM_NOTES = ['B5', 'D#6', 'E6', 'F#6', 'G#6', 'B6', 'E7'];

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
      compressor.threshold.setValueAtTime(-15, ctx.currentTime);
      compressor.knee.setValueAtTime(12, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.002, ctx.currentTime);
      compressor.release.setValueAtTime(0.14, ctx.currentTime);

      const masterTrim = ctx.createGain();
      masterTrim.gain.setValueAtTime(0.9, ctx.currentTime);
      compressor.connect(masterTrim);
      masterTrim.connect(ctx.destination);

      const bgmFilter = ctx.createBiquadFilter();
      bgmFilter.type = 'lowpass';
      bgmFilter.frequency.setValueAtTime(5200, ctx.currentTime);
      bgmFilter.Q.setValueAtTime(0.45, ctx.currentTime);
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

      // Shared white-noise buffer (1.2s) for shakers, dice rattles, card flips, jet swooshes
      const sampleCount = Math.floor(ctx.sampleRate * 1.2);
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
    if (this.schedulerTimer !== null && typeof window === 'undefined') {
      this.schedulerTimer = null;
      return;
    }
    if (this.schedulerTimer !== null) {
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
      if (this.settings.track === 'island') {
        this.scheduleIslandStep(this.currentStep, this.nextNoteTime);
        this.nextNoteTime += ISLAND_STEP_SEC;
        this.currentStep = (this.currentStep + 1) % ISLAND_TOTAL_STEPS;
      } else if (this.settings.track === 'sunny') {
        this.scheduleSunnyStep(this.currentStep, this.nextNoteTime);
        this.nextNoteTime += SUNNY_STEP_SEC;
        this.currentStep = (this.currentStep + 1) % SUNNY_TOTAL_STEPS;
      } else if (this.settings.track === 'cyberpunk') {
        this.scheduleCyberpunkStep(this.currentStep, this.nextNoteTime);
        this.nextNoteTime += CYBER_STEP_SEC;
        this.currentStep = (this.currentStep + 1) % CYBER_TOTAL_STEPS;
      } else {
        this.scheduleStarlightStep(this.currentStep, this.nextNoteTime);
        this.nextNoteTime += STAR_STEP_SEC;
        this.currentStep = (this.currentStep + 1) % STAR_TOTAL_STEPS;
      }
    }
  }

  private scheduleIslandStep(step: number, time: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const bar = Math.floor(step / 16);
    const inBar = step % 16;

    // Lively crisp tropical swing
    const swing = inBar % 2 === 1 ? ISLAND_STEP_SEC * 0.1 : 0;
    const t = time + swing;

    // Bright playful marimba/xylophone lead
    const mel = ISLAND_MELODY[step];
    if (mel) {
      this.playXylophone(
        this.bgmGain,
        n(mel.note),
        t,
        mel.dur * ISLAND_STEP_SEC,
        (mel.vel ?? 0.88) * 0.19,
        (bar % 2 === 0 ? -0.14 : 0.14),
      );
    }

    // Crisp bouncy ukulele off-beat strums (island board-game groove)
    if (inBar === 2 || inBar === 6 || inBar === 10 || inBar === 14 || inBar === 0) {
      const chord =
        bar === 7 && inBar >= 8 ? ['D4', 'F#4', 'A4', 'C5'] : ISLAND_CHORDS[bar];
      const isDownbeat = inBar === 0;
      const gain = isDownbeat ? 0.036 : inBar % 8 === 2 ? 0.044 : 0.038;
      const dur = isDownbeat ? ISLAND_STEP_SEC * 2.1 : ISLAND_STEP_SEC * 1.65;
      this.playUkuleleChord(this.bgmGain, chord, t, dur, gain, isDownbeat ? 1 : -1);
    }

    // Warm bouncy walking bass
    const [b0, b1, b2, b3] = ISLAND_BASS[bar];
    if (inBar === 0) this.playSoftBass(this.bgmGain, n(b0), t, ISLAND_STEP_SEC * 2.8, 0.18);
    if (inBar === 4) this.playSoftBass(this.bgmGain, n(b1), t, ISLAND_STEP_SEC * 2.5, 0.14);
    if (inBar === 8) this.playSoftBass(this.bgmGain, n(b2), t, ISLAND_STEP_SEC * 2.7, 0.17);
    if (inBar === 12) this.playSoftBass(this.bgmGain, n(b3), t, ISLAND_STEP_SEC * 2.4, 0.14);
    if (inBar === 14) this.playSoftBass(this.bgmGain, n(b2), t, ISLAND_STEP_SEC * 1.3, 0.08);

    // Gentle buoyant low conga/pop pulse
    if (inBar === 0 || inBar === 8) {
      this.playTone(this.bgmGain, 'sine', 148, 68, t, 0.085, 0.12, 0.002);
    } else if (inBar === 6) {
      this.playTone(this.bgmGain, 'sine', 210, 140, t, 0.055, 0.05, 0.002);
    }

    // Snappy soft woodblock rhythm
    if (inBar === 4 || inBar === 12) {
      this.playTone(this.bgmGain, 'sine', 960, 740, t, 0.04, 0.042, 0.001);
      this.playTone(this.bgmGain, 'triangle', 1440, 1120, t, 0.02, 0.016, 0.001);
    } else if (inBar === 10) {
      this.playTone(this.bgmGain, 'sine', 1180, 920, t, 0.032, 0.024, 0.001);
    }

    // Crisp airy shaker on 8ths with playful 16th ghost
    if (inBar % 2 === 0) {
      const accent = inBar % 4 === 2 ? 0.034 : 0.018;
      this.playNoiseBurst(this.bgmGain, t, 0.024, 7200, 2.0, accent, 'bandpass');
    } else if (inBar === 7 || inBar === 15) {
      this.playNoiseBurst(this.bgmGain, t, 0.016, 8200, 2.4, 0.013, 'bandpass');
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

  private scheduleCyberpunkStep(step: number, time: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const bar = Math.floor(step / 16);
    const inBar = step % 16;

    // 1. Driving 8th-note synthwave octave bassline (low-pass filtered sawtooth)
    if (inBar % 2 === 0) {
      const useOct = inBar % 4 === 2;
      const bassNote = useOct ? CYBER_BASS_OCT[bar] : CYBER_BASS_ROOTS[bar];
      this.playCyberBass(
        this.bgmGain,
        n(bassNote),
        time,
        CYBER_STEP_SEC * 1.75,
        useOct ? 0.13 : 0.18
      );
    }

    // 2. Shimmering 16th-note neon synth arpeggio (gentle stereo shimmer)
    const arpPool = CYBER_ARP_NOTES[bar];
    const arpNote = arpPool[(inBar % 4 + (inBar >= 8 ? 1 : 0)) % arpPool.length];
    if (inBar % 2 === 1 || inBar === 0 || inBar === 8) {
      this.playTone(
        this.bgmGain,
        'triangle',
        n(arpNote),
        n(arpNote),
        time,
        CYBER_STEP_SEC * 1.4,
        0.055,
        0.004,
        inBar % 4 < 2 ? -0.22 : 0.22
      );
    }

    // 3. Lush retro-neon pad chord swell on bar downbeat & beat 3
    if (inBar === 0 || inBar === 8) {
      const chord = CYBER_CHORDS[bar];
      const dur = CYBER_STEP_SEC * 7.6;
      const gain = inBar === 0 ? 0.036 : 0.026;
      chord.forEach((noteName) => {
        this.playTone(
          this.bgmGain!,
          'sine',
          n(noteName),
          n(noteName),
          time,
          dur,
          gain,
          0.08
        );
      });
    }

    // 4. Bright neon cyber lead melody
    const mel = CYBER_LEAD[step];
    if (mel) {
      const freq = n(mel.note);
      const dur = mel.dur * CYBER_STEP_SEC * 1.08;
      const peak = (mel.vel ?? 0.9) * 0.125;
      const pan = bar % 2 === 0 ? 0.12 : -0.12;
      this.playTone(this.bgmGain, 'sawtooth', freq, freq, time, dur, peak * 0.42, 0.01, pan);
      this.playTone(this.bgmGain, 'triangle', freq * 1.003, freq * 1.003, time, dur, peak * 0.72, 0.008, -pan);
    }

    // 5. Four-on-the-floor electronic kick + retro gated snare + crisp hi-hat
    if (inBar === 0 || inBar === 4 || inBar === 8 || inBar === 12) {
      this.playTone(this.bgmGain, 'sine', 132, 42, time, 0.11, 0.19, 0.002);
    }
    if (inBar === 4 || inBar === 12) {
      this.playNoiseBurst(this.bgmGain, time, 0.085, 2400, 0.9, 0.055, 'bandpass');
      this.playTone(this.bgmGain, 'triangle', 210, 115, time, 0.06, 0.055, 0.002);
    }
    if (inBar % 2 === 0) {
      const accent = inBar % 4 === 2 ? 0.032 : 0.016;
      this.playNoiseBurst(this.bgmGain, time, 0.022, 8600, 2.2, accent, 'highpass');
    }
  }

  private playCyberBass(
    dest: AudioNode,
    freq: number,
    time: number,
    dur: number,
    peak: number
  ): void {
    if (!this.ctx || peak <= 0.0001) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(Math.max(28, freq), time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(780, time);
    filter.frequency.exponentialRampToValueAtTime(220, time + Math.max(0.04, dur));
    filter.Q.setValueAtTime(2.2, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(0.04, dur));

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  // ---------- Instrument Primitives ----------

  private routePan(dest: AudioNode, pan?: number): AudioNode {
    if (!this.ctx || pan === undefined || Math.abs(pan) < 0.01 || typeof this.ctx.createStereoPanner !== 'function') {
      return dest;
    }
    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), this.ctx.currentTime);
    panner.connect(dest);
    return panner;
  }

  private playTone(
    dest: AudioNode,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    time: number,
    dur: number,
    peak: number,
    attack = 0.006,
    pan?: number,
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
    const safeAttack = Math.max(0.0018, Math.min(attack, dur * 0.4));
    gain.gain.linearRampToValueAtTime(peak, time + safeAttack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(safeAttack + 0.006, dur));

    osc.connect(gain);
    gain.connect(this.routePan(dest, pan));
    osc.start(time);
    osc.stop(time + Math.max(safeAttack + 0.006, dur) + 0.025);
  }

  private playWarmBrass(
    dest: AudioNode,
    freq: number,
    time: number,
    dur: number,
    peak: number,
    pan?: number,
  ): void {
    if (!this.ctx || peak <= 0.0001) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(Math.max(40, freq), time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(550, freq * 1.4), time);
    filter.frequency.exponentialRampToValueAtTime(Math.min(2800, freq * 5.2), time + Math.min(0.06, dur * 0.35));
    filter.frequency.exponentialRampToValueAtTime(Math.min(1700, freq * 3.1), time + dur);
    filter.Q.setValueAtTime(1.1, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + Math.min(0.024, dur * 0.25));
    gain.gain.setValueAtTime(peak * 0.85, time + Math.max(0.03, dur * 0.72));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.routePan(dest, pan));
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  private playMarimba(dest: AudioNode, freq: number, time: number, dur: number, peak: number, pan?: number): void {
    const out = this.routePan(dest, pan);
    this.playTone(out, 'sine', freq, freq, time, Math.max(0.18, dur * 1.15), peak, 0.004);
    this.playTone(out, 'triangle', freq * 2, freq * 2, time, 0.09, peak * 0.24, 0.002);
    this.playTone(out, 'sine', freq * 4, freq * 4, time, 0.032, peak * 0.12, 0.001);
  }

  private playXylophone(dest: AudioNode, freq: number, time: number, dur: number, peak: number, pan?: number): void {
    const out = this.routePan(dest, pan);
    this.playTone(out, 'sine', freq, freq, time, Math.max(0.14, dur * 1.05), peak, 0.002);
    this.playTone(out, 'triangle', freq * 2, freq * 2, time, 0.075, peak * 0.28, 0.001);
    this.playTone(out, 'sine', freq * 3, freq * 3, time, 0.045, peak * 0.16, 0.001);
    this.playTone(out, 'sine', freq * 4, freq * 4, time, 0.022, peak * 0.09, 0.001);
  }

  private playUkuleleChord(
    dest: AudioNode,
    notes: string[],
    time: number,
    dur: number,
    peakPerNote: number,
    direction: 1 | -1,
  ): void {
    const ordered = direction === 1 ? notes : [...notes].reverse();
    ordered.forEach((noteName, i) => {
      const f = n(noteName);
      const offset = i * 0.009;
      this.playTone(dest, 'triangle', f, f, time + offset, dur, peakPerNote, 0.003, 0.22);
      this.playTone(dest, 'sine', f * 2, f * 2, time + offset, Math.min(0.065, dur * 0.45), peakPerNote * 0.28, 0.002, 0.22);
    });
  }

  private playMusicBox(dest: AudioNode, freq: number, time: number, dur: number, peak: number, pan?: number): void {
    const out = this.routePan(dest, pan);
    this.playTone(out, 'sine', freq, freq, time, Math.max(0.32, dur), peak, 0.0025);
    this.playTone(out, 'sine', freq * 2, freq * 2, time, Math.max(0.16, dur * 0.45), peak * 0.28, 0.002);
    this.playTone(out, 'sine', freq * 3, freq * 3, time, 0.065, peak * 0.1, 0.001);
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
    this.playTone(dest, 'sine', freq, freq, time, dur, peak, 0.008);
    this.playTone(dest, 'triangle', freq, freq, time, dur * 0.65, peak * 0.36, 0.006);
  }

  private playNoiseBurst(
    dest: AudioNode,
    time: number,
    dur: number,
    filterFreq: number,
    q: number,
    peak: number,
    filterType: BiquadFilterType = 'bandpass',
    endFilterFreq?: number,
    attack?: number,
  ): void {
    if (!this.ctx || !this.noiseBuffer || peak <= 0.0001) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    if (dur > this.noiseBuffer.duration) {
      src.loop = true;
    }

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, filterFreq), time);
    if (endFilterFreq !== undefined && endFilterFreq !== filterFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFilterFreq), time + dur);
    }
    filter.Q.setValueAtTime(q, time);

    const gain = this.ctx.createGain();
    const atk = Math.max(0.002, attack ?? Math.min(0.005, dur * 0.3));
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + atk);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(atk + 0.006, dur));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(time);
    src.stop(time + Math.max(atk + 0.006, dur) + 0.025);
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
        this.playTone(out, 'sine', 640, 960, t, 0.05, 0.19 * v, 0.0015);
        this.playTone(out, 'triangle', 1320, 1020, t, 0.026, 0.075 * v, 0.001);
        this.playNoiseBurst(out, t, 0.012, 3600, 2.6, 0.04 * v);
        break;
      }

      case 'tileTap': {
        // Crisp gentle ceramic/lacquer pop when tapping a 3D board tile
        this.playTone(out, 'sine', 760, 1180, t, 0.052, 0.16 * v, 0.0015);
        this.playTone(out, 'sine', 2160, 1680, t, 0.028, 0.07 * v, 0.001);
        this.playNoiseBurst(out, t, 0.014, 4200, 3.2, 0.045 * v);
        break;
      }

      case 'diceShake': {
        const offsets = [0, 0.05, 0.105, 0.155, 0.21, 0.27];
        offsets.forEach((off, i) => {
          const base = 540 + (i % 3) * 150 + Math.random() * 65;
          const pan = i % 2 === 0 ? -0.22 : 0.22;
          this.playTone(out, 'triangle', base, base * 0.7, t + off, 0.036, 0.12 * v, 0.001, pan);
          this.playNoiseBurst(out, t + off, 0.024, 2700 + i * 260, 3.1, 0.09 * v);
        });
        break;
      }

      case 'diceBounce': {
        // Punchy crisp tabletop wood-gem bounce; 2nd+ bounce is higher & softer
        const idx = Math.max(0, Math.floor(opts?.step ?? 0));
        const pitchMult = Math.pow(1.16, Math.min(idx, 4));
        const gainMult = Math.pow(0.74, Math.min(idx, 4));
        const pan = idx % 2 === 0 ? -0.18 : 0.18;
        this.playTone(out, 'triangle', 460 * pitchMult, 165 * pitchMult, t, 0.068, 0.23 * v * gainMult, 0.002, pan);
        this.playTone(out, 'sine', 1380 * pitchMult, 860 * pitchMult, t, 0.032, 0.11 * v * gainMult, 0.002, pan);
        this.playNoiseBurst(out, t, 0.032, 2300 * pitchMult, 2.0, 0.13 * v * gainMult);
        break;
      }

      case 'diceLand': {
        // Two crisp staggered lacquer clacks on polished courtyard
        this.playTone(out, 'triangle', 440, 170, t, 0.065, 0.22 * v, 0.002, -0.16);
        this.playNoiseBurst(out, t, 0.032, 2000, 1.9, 0.12 * v);
        this.playTone(out, 'triangle', 530, 210, t + 0.072, 0.058, 0.19 * v, 0.002, 0.16);
        this.playNoiseBurst(out, t + 0.072, 0.028, 2400, 2.1, 0.1 * v);
        this.playTone(out, 'sine', 720, 520, t + 0.13, 0.036, 0.1 * v, 0.002);
        break;
      }

      case 'diceReveal': {
        // Dazzling bright arcade sparkle-chime burst when the total pops up
        this.playTone(out, 'sine', 340, 680, t, 0.09, 0.15 * v, 0.003);
        const notes = opts?.isDouble
          ? ['G5', 'B5', 'D6', 'G6', 'B6', 'D7']
          : ['G5', 'B5', 'D6', 'G6'];
        notes.forEach((note, i) => {
          const pan = ((i % 2 === 0 ? -1 : 1) * 0.25);
          this.playMusicBox(out, n(note), t + i * 0.038, 0.34, 0.16 * v, pan);
        });
        break;
      }

      case 'doubles': {
        const notes = ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'];
        notes.forEach((note, i) => {
          const pan = (i - 2.5) * 0.14;
          this.playXylophone(out, n(note), t + i * 0.048, 0.32, 0.15 * v, pan);
          this.playMusicBox(out, n(note), t + i * 0.048 + 0.008, 0.36, 0.12 * v, -pan);
        });
        break;
      }

      case 'hop': {
        const rawStep = Math.max(0, Math.floor(opts?.step ?? 0));
        const idx = Math.min(rawStep, HOP_PENTATONIC.length - 1);
        const f = n(HOP_PENTATONIC[idx]);
        this.playTone(out, 'sine', f * 0.84, f * 1.14, t, 0.082, 0.22 * v, 0.0025);
        this.playTone(out, 'triangle', f * 2, f * 2.08, t + 0.006, 0.042, 0.075 * v, 0.0015);
        this.playTone(out, 'sine', f * 0.5, f * 0.42, t, 0.04, 0.09 * v, 0.002);
        break;
      }

      case 'passGo': {
        const notes = ['C5', 'E5', 'G5', 'B5', 'C6', 'E6'];
        notes.forEach((note, i) => {
          this.playXylophone(out, n(note), t + i * 0.052, 0.3, 0.22 * v, (i - 2.5) * 0.12);
        });
        this.playMusicBox(out, n('G6'), t + 0.3, 0.52, 0.18 * v);
        break;
      }

      case 'buy': {
        // Juicy deluxe ka-ching!
        this.playNoiseBurst(out, t, 0.03, 3800, 2.2, 0.12 * v);
        this.playTone(out, 'triangle', 580, 340, t, 0.042, 0.18 * v, 0.001);
        this.playMusicBox(out, n('B5'), t + 0.04, 0.24, 0.16 * v, -0.18);
        this.playMusicBox(out, n('E6'), t + 0.08, 0.38, 0.24 * v, 0.18);
        this.playMusicBox(out, n('B6'), t + 0.135, 0.48, 0.22 * v, 0);
        break;
      }

      case 'coin': {
        this.playMusicBox(out, n('B5'), t, 0.18, 0.21 * v, -0.12);
        this.playMusicBox(out, n('E6'), t + 0.06, 0.34, 0.24 * v, 0.12);
        this.playTone(out, 'sine', n('E6') * 2.5, n('E6') * 2.5, t + 0.06, 0.045, 0.07 * v, 0.001);
        break;
      }

      case 'coinStream': {
        // Rapid cascading bright metallic gold-coin clinks (5–7 micro-clinks)
        const count = Math.max(4, Math.min(8, Math.floor(opts?.count ?? 6)));
        for (let i = 0; i < count; i++) {
          const off = i * 0.048 + (i % 2) * 0.006;
          const note = COIN_STREAM_NOTES[Math.min(i, COIN_STREAM_NOTES.length - 1)];
          const f = n(note);
          const pan = -0.35 + (i / Math.max(1, count - 1)) * 0.7;
          const amp = (0.14 + (i / count) * 0.06) * v;
          this.playMusicBox(out, f, t + off, 0.2, amp, pan);
          this.playTone(out, 'sine', f * 2.75, f * 2.6, t + off, 0.028, amp * 0.32, 0.001, pan);
        }
        break;
      }

      case 'pay': {
        const notes = ['E5', 'C5', 'A4'];
        notes.forEach((note, i) => {
          this.playMarimba(out, n(note), t + i * 0.052, 0.17, 0.19 * v);
        });
        break;
      }

      case 'cardFlip': {
        this.playNoiseBurst(out, t, 0.12, 1600, 1.2, 0.16 * v, 'bandpass', 3600, 0.015);
        this.playTone(out, 'sine', 400, 820, t + 0.04, 0.085, 0.14 * v, 0.004);
        this.playMusicBox(out, n('G6'), t + 0.095, 0.22, 0.11 * v);
        break;
      }

      case 'zoomWhoosh': {
        // Subtle airy glossy whoosh on camera zoom/swoop
        const zoomOut = opts?.step === -1;
        this.playNoiseBurst(
          out,
          t,
          0.24,
          zoomOut ? 1900 : 480,
          1.4,
          0.11 * v,
          'bandpass',
          zoomOut ? 420 : 2100,
          0.07,
        );
        this.playTone(
          out,
          'sine',
          zoomOut ? 420 : 240,
          zoomOut ? 210 : 480,
          t + 0.01,
          0.2,
          0.045 * v,
          0.06,
        );
        break;
      }

      case 'build': {
        // Two crisp toy hammer knocks + bright rising house-up triad
        this.playTone(out, 'triangle', 320, 155, t, 0.05, 0.24 * v, 0.001);
        this.playNoiseBurst(out, t, 0.02, 2400, 2.2, 0.08 * v);
        this.playTone(out, 'triangle', 390, 190, t + 0.082, 0.05, 0.24 * v, 0.001);
        this.playNoiseBurst(out, t + 0.082, 0.02, 2800, 2.2, 0.08 * v);
        ['G5', 'B5', 'D6', 'G6'].forEach((note, i) => {
          this.playXylophone(out, n(note), t + 0.155 + i * 0.042, 0.26, 0.19 * v);
        });
        break;
      }

      case 'sell': {
        this.playMarimba(out, n('D5'), t, 0.12, 0.18 * v);
        this.playMarimba(out, n('A4'), t + 0.058, 0.14, 0.16 * v);
        this.playMusicBox(out, n('E6'), t + 0.12, 0.28, 0.18 * v);
        break;
      }

      case 'jail': {
        // Playful crisp iron-bar "clang-boop" descending
        this.playTone(out, 'triangle', 380, 290, t, 0.16, 0.22 * v, 0.002);
        this.playTone(out, 'sine', 620, 480, t, 0.24, 0.14 * v, 0.002);
        this.playTone(out, 'sine', 310, 170, t + 0.14, 0.28, 0.23 * v, 0.006);
        this.playNoiseBurst(out, t, 0.065, 2100, 4.2, 0.11 * v);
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
        this.playXylophone(out, n('G5') * mult, t, 0.16, 0.23 * v);
        this.playTone(out, 'triangle', 420 * mult, 260 * mult, t, 0.04, 0.13 * v, 0.001);
        break;
      }

      case 'auctionWin': {
        // Gavel double tap + cheerful fanfare
        this.playTone(out, 'triangle', 340, 145, t, 0.055, 0.22 * v, 0.002);
        this.playTone(out, 'triangle', 360, 155, t + 0.098, 0.055, 0.22 * v, 0.002);
        ['C5', 'E5', 'G5', 'C6', 'E6'].forEach((note, i) => {
          this.playMusicBox(out, n(note), t + 0.185 + i * 0.055, 0.38, 0.17 * v);
        });
        break;
      }

      case 'tradeOffer': {
        ['F5', 'A5', 'C6', 'F6'].forEach((note, i) => {
          this.playMarimba(out, n(note), t + i * 0.068, 0.24, 0.19 * v);
        });
        break;
      }

      case 'tradeAccept': {
        ['C5', 'E5', 'G5', 'A5', 'C6', 'E6'].forEach((note, i) => {
          this.playMusicBox(out, n(note), t + i * 0.05, 0.38, 0.2 * v);
        });
        break;
      }

      case 'outfit': {
        // Cute sparkle pop-twinkle!
        this.playTone(out, 'sine', 460, 880, t, 0.068, 0.17 * v, 0.002);
        this.playMusicBox(out, n('C6'), t + 0.028, 0.22, 0.16 * v, -0.2);
        this.playMusicBox(out, n('E6'), t + 0.072, 0.24, 0.18 * v, 0.2);
        this.playMusicBox(out, n('A6'), t + 0.115, 0.32, 0.17 * v, 0);
        break;
      }

      case 'emote': {
        this.playTone(out, 'sine', 480, 800, t, 0.078, 0.18 * v, 0.0025);
        this.playTone(out, 'sine', 800, 640, t + 0.058, 0.06, 0.11 * v, 0.002);
        break;
      }

      case 'turnStart': {
        ['G5', 'C6', 'E6', 'G6'].forEach((note, i) => {
          this.playMusicBox(out, n(note), t + i * 0.058, 0.32, 0.18 * v, (i - 1.5) * 0.14);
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
            isLast ? f * 0.86 : f * 0.98,
            t + i * 0.175,
            isLast ? 0.56 : 0.17,
            0.22 * v,
            0.014,
          );
          this.playTone(
            out,
            'sine',
            f * 0.5,
            isLast ? f * 0.43 : f * 0.49,
            t + i * 0.175,
            isLast ? 0.56 : 0.17,
            0.12 * v,
            0.014,
          );
        });
        break;
      }

      case 'victory': {
        const seq: Array<[string, number, number]> = [
          ['C5', 0.0, 0.14],
          ['E5', 0.095, 0.14],
          ['G5', 0.19, 0.14],
          ['C6', 0.295, 0.26],
          ['G5', 0.47, 0.14],
          ['C6', 0.585, 0.78],
        ];
        seq.forEach(([note, off, dur]) => {
          this.playXylophone(out, n(note), t + off, dur + 0.12, 0.2 * v);
          this.playMusicBox(out, n(note) * 2, t + off + 0.01, dur + 0.22, 0.09 * v);
        });
        ['E5', 'G5', 'B5', 'E6', 'G6', 'C7'].forEach((note, i) => {
          this.playMusicBox(out, n(note), t + 0.6 + i * 0.042, 0.76, 0.11 * v, (i - 2.5) * 0.14);
        });
        break;
      }

      case 'jailSlam': {
        // Dramatic heavy metallic iron gate clang + brief comical 2-tone police siren (wee-woo!)
        this.playTone(out, 'triangle', 175, 68, t, 0.17, 0.22 * v, 0.002);
        this.playTone(out, 'triangle', 415, 340, t, 0.22, 0.14 * v, 0.002, -0.14);
        this.playTone(out, 'sine', 748, 690, t, 0.26, 0.11 * v, 0.002, 0.14);
        this.playTone(out, 'sine', 1190, 1080, t, 0.18, 0.08 * v, 0.002);
        this.playNoiseBurst(out, t, 0.095, 2550, 4.2, 0.14 * v, 'bandpass', 1400, 0.002);
        // Secondary bolt lock clack
        this.playTone(out, 'triangle', 520, 220, t + 0.095, 0.045, 0.13 * v, 0.002);
        this.playNoiseBurst(out, t + 0.095, 0.032, 3100, 3.6, 0.075 * v);
        // Comical brief 2-tone police siren ("wee-woo")
        this.playTone(out, 'sine', 690, 950, t + 0.19, 0.145, 0.13 * v, 0.014, -0.12);
        this.playTone(out, 'triangle', 690, 950, t + 0.19, 0.145, 0.045 * v, 0.014, -0.12);
        this.playTone(out, 'sine', 950, 630, t + 0.34, 0.17, 0.12 * v, 0.012, 0.12);
        this.playTone(out, 'triangle', 950, 630, t + 0.34, 0.17, 0.04 * v, 0.012, 0.12);
        this.playTone(out, 'sine', 670, 910, t + 0.515, 0.11, 0.08 * v, 0.012, -0.08);
        this.playTone(out, 'sine', 910, 600, t + 0.625, 0.14, 0.065 * v, 0.012, 0.08);
        break;
      }

      case 'airportFly': {
        // Cheerful 3-note airport boarding chime + airy jet takeoff swoosh
        const chime: Array<[string, number, number]> = [
          ['F5', 0.0, -0.18],
          ['A5', 0.11, 0.0],
          ['C6', 0.22, 0.18],
        ];
        chime.forEach(([note, off, pan]) => {
          const f = n(note);
          this.playMusicBox(out, f, t + off, 0.42, 0.16 * v, pan);
          this.playTone(out, 'sine', f, f, t + off, 0.28, 0.07 * v, 0.004, pan);
        });
        // Airy jet takeoff swoosh (rising filtered noise + gentle turbine harmonic)
        this.playNoiseBurst(out, t + 0.25, 0.72, 340, 1.45, 0.13 * v, 'bandpass', 2900, 0.16);
        this.playNoiseBurst(out, t + 0.32, 0.6, 1300, 1.8, 0.06 * v, 'bandpass', 4600, 0.14);
        this.playTone(out, 'sine', 270, 760, t + 0.28, 0.56, 0.055 * v, 0.14);
        this.playMusicBox(out, n('F6'), t + 0.56, 0.38, 0.1 * v, 0.22);
        break;
      }

      case 'festivalHost': {
        // Bright brass stadium fanfare chord + shimmering sparkle cascade
        const lead: Array<[string, number, number]> = [
          ['G4', 0.0, 0.08],
          ['C5', 0.085, 0.08],
          ['E5', 0.17, 0.08],
        ];
        lead.forEach(([note, off, dur]) => {
          this.playWarmBrass(out, n(note), t + off, dur + 0.04, 0.11 * v);
        });
        // Grand stadium brass chord
        const chord: Array<[string, number]> = [
          ['C5', -0.26],
          ['E5', -0.09],
          ['G5', 0.09],
          ['C6', 0.26],
        ];
        chord.forEach(([note, pan]) => {
          this.playWarmBrass(out, n(note), t + 0.255, 0.48, 0.085 * v, pan);
          this.playXylophone(out, n(note), t + 0.255, 0.24, 0.08 * v, pan);
        });
        // Shimmering sparkle cascade
        ['G5', 'C6', 'D6', 'E6', 'G6', 'B6', 'C7'].forEach((note, i) => {
          const pan = -0.36 + (i / 6) * 0.72;
          this.playMusicBox(out, n(note), t + 0.34 + i * 0.042, 0.44, 0.115 * v, pan);
        });
        break;
      }

      case 'upgrade': {
        // Punchy double wooden-hammer knock + joyful ascending level-up chime
        this.playTone(out, 'triangle', 330, 145, t, 0.05, 0.21 * v, 0.002, -0.1);
        this.playNoiseBurst(out, t, 0.022, 2200, 2.3, 0.085 * v);
        this.playTone(out, 'triangle', 405, 185, t + 0.088, 0.05, 0.22 * v, 0.002, 0.1);
        this.playNoiseBurst(out, t + 0.088, 0.022, 2650, 2.3, 0.085 * v);
        // Joyful ascending level-up chime
        ['C5', 'E5', 'G5', 'B5', 'C6', 'E6'].forEach((note, i) => {
          const pan = (i - 2.5) * 0.12;
          this.playXylophone(out, n(note), t + 0.165 + i * 0.042, 0.26, 0.15 * v, pan);
          if (i >= 3) {
            this.playMusicBox(out, n(note), t + 0.175 + i * 0.042, 0.34, 0.11 * v, -pan);
          }
        });
        break;
      }

      case 'saleOffer': {
        // Crisp cash/shop bell "ting-ting!"
        const hits: Array<[string, number, number, number]> = [
          ['E6', 0.0, 0.32, -0.14],
          ['G#6', 0.115, 0.44, 0.14],
        ];
        hits.forEach(([note, off, dur, pan]) => {
          const f = n(note);
          this.playNoiseBurst(out, t + off, 0.012, 5200, 3.0, 0.05 * v);
          this.playTone(out, 'sine', f, f, t + off, dur, 0.17 * v, 0.002, pan);
          this.playTone(out, 'sine', f * 2, f * 2, t + off, dur * 0.55, 0.075 * v, 0.002, pan);
          this.playTone(out, 'sine', f * 2.756, f * 2.74, t + off, dur * 0.28, 0.045 * v, 0.002, pan);
        });
        break;
      }

      case 'timerTick': {
        // Subtle clean crisp clock tick (alternates slight tick/tock pitch via opts.step)
        const isTock = (opts?.step ?? 0) % 2 === 1;
        const mult = isTock ? 0.88 : 1;
        this.playTone(out, 'sine', 1640 * mult, 1100 * mult, t, 0.024, 0.11 * v, 0.002);
        this.playNoiseBurst(out, t, 0.011, 4100 * mult, 3.8, 0.055 * v);
        break;
      }

      case 'autoPlay': {
        // Friendly soft robot 2-note chime
        const f1 = n('E5');
        const f2 = n('A5');
        this.playTone(out, 'triangle', f1 * 0.94, f1, t, 0.11, 0.15 * v, 0.004, -0.12);
        this.playTone(out, 'sine', f1 * 2, f1 * 2, t, 0.07, 0.055 * v, 0.003, -0.12);
        this.playTone(out, 'triangle', f2 * 0.96, f2, t + 0.095, 0.18, 0.16 * v, 0.004, 0.12);
        this.playMusicBox(out, f2, t + 0.1, 0.24, 0.1 * v, 0.12);
        break;
      }

      case 'error': {
        this.playTone(out, 'triangle', 340, 275, t, 0.088, 0.18 * v, 0.0025);
        this.playTone(out, 'triangle', 275, 215, t + 0.092, 0.125, 0.18 * v, 0.0025);
        break;
      }
    }
  }
}

export const soundEngine = new SoundEngine();
export default soundEngine;
