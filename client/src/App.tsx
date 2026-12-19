import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeftRight,
  Bot,
  Briefcase,
  Grid2x2,
  Monitor,
  ScrollText,
  Share2,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import type {
  AvatarConfig,
  ChatMessage,
  EmoteEvent,
  GameAction,
  GameEvent,
  GameRules,
  GameState,
  MapId,
  RoomState,
  TileGroup,
} from '@shared/types';
import {
  COLOR_GROUPS,
  GROUP_COLORS,
  GROUP_TILES,
  TILES,
} from '@shared/boardData.js';
import { DEFAULT_AVATAR, getRingColor, sanitizeAvatar } from '@shared/cosmetics.js';
import { getNetWorth } from '@shared/engine.js';
import {
  createTransport,
  detectBackend,
  type ConnectionStatus,
  type GameTransport,
  type TransportMode,
} from './transport';
import { soundEngine } from './audio/soundEngine';
import { AudioControls } from './components/AudioControls';
import { MascotAvatar } from './components/MascotAvatar';
import { WardrobeModal } from './components/WardrobeModal';
import { HomeScreen, type LayoutMode } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { RoomShareModal } from './components/RoomShareModal';
import { PortfolioSheet } from './components/PortfolioSheet';
import { TradeSheet } from './components/TradeSheet';
import { SaleOfferModal } from './components/SaleOfferModal';
import { LogAndRulesSheet } from './components/LogAndRulesSheet';
import { GameBoard } from './components/GameBoard';
import { ActionDock } from './components/ActionDock';
import { TitleDeedModal } from './components/TitleDeedModal';
import { CardRevealModal } from './components/CardRevealModal';
import { VictoryModal } from './components/VictoryModal';

const PROFILE_KEY = 'mochipoly_profile_v1';
const PID_KEY = 'mochipoly_pid_v1';
const SESSION_KEY = 'mochipoly_session_v1';
const MAP_KEY = 'mochipoly_map_v1';
const LAYOUT_KEY = 'mochipoly_layout_v1';

interface PlayerProfile {
  name: string;
  avatar: AvatarConfig;
}

interface SavedSession {
  code: string;
  mode: 'socket' | 'peer';
}

interface ToastItem {
  id: string;
  text: string;
  tone: 'info' | 'error' | 'turn';
}

interface FloatingTextItem {
  id: string;
  playerId: string;
  text: string;
  tone: 'good' | 'bad' | 'info';
}

interface ActiveEmoteItem {
  id: string;
  playerId: string;
  emote: string;
}

type SheetTab = 'board' | 'portfolio' | 'trade' | 'log';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function loadPlayerId(): string {
  try {
    const existing = window.sessionStorage.getItem(PID_KEY);
    if (existing && existing.length >= 6) return existing;
    const created = makeId('p');
    window.sessionStorage.setItem(PID_KEY, created);
    return created;
  } catch {
    return makeId('p');
  }
}

function loadProfile(): PlayerProfile {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { name?: unknown; avatar?: unknown };
      const name =
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim().slice(0, 14)
          : 'Bé Mochi';
      return { name, avatar: sanitizeAvatar(parsed.avatar) };
    }
  } catch {
    // Ignore storage parse error
  }
  return { name: 'Bé Mochi', avatar: sanitizeAvatar(DEFAULT_AVATAR) };
}

function saveProfile(profile: PlayerProfile): void {
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore quota errors
  }
}

function loadPreferredMap(): MapId {
  try {
    const raw = window.localStorage.getItem(MAP_KEY);
    return raw === 'cyberpunk' ? 'cyberpunk' : 'tropical';
  } catch {
    return 'tropical';
  }
}

function savePreferredMap(mapId: MapId): void {
  try {
    window.localStorage.setItem(MAP_KEY, mapId);
  } catch {
    // Ignore
  }
}

function loadLayoutMode(): LayoutMode {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    return raw === 'landscape' ? 'landscape' : 'portrait';
  } catch {
    return 'portrait';
  }
}

function saveLayoutMode(mode: LayoutMode): void {
  try {
    window.localStorage.setItem(LAYOUT_KEY, mode);
  } catch {
    // Ignore
  }
}

function loadSavedSession(): SavedSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { code?: unknown; mode?: unknown };
    if (
      typeof parsed.code === 'string' &&
      parsed.code.length >= 4 &&
      (parsed.mode === 'socket' || parsed.mode === 'peer')
    ) {
      return { code: parsed.code.toUpperCase(), mode: parsed.mode };
    }
  } catch {
    // Ignore
  }
  return null;
}

function saveSession(session: SavedSession | null): void {
  try {
    if (!session) {
      window.sessionStorage.removeItem(SESSION_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore
  }
}

function readRoomFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('room') ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
    return code.length >= 4 ? code : null;
  } catch {
    return null;
  }
}

function syncRoomUrl(code: string | null): void {
  try {
    const url = new URL(window.location.href);
    if (code) {
      url.searchParams.set('room', code.toUpperCase());
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore
  }
}

const ALL_GROUP_KEYS: TileGroup[] = [...(COLOR_GROUPS as TileGroup[]), 'railroad', 'utility'];

function fmtMoney(amount: number): string {
  return amount.toLocaleString('en-US');
}

function getHousesLabelShort(houses: number): string {
  if (houses === 5) return '1 KS';
  if (houses > 0) return `${houses} Nhà`;
  return 'Đất nền';
}

function getPlayerGroupDots(game: GameState, playerId: string): Array<{ group: TileGroup; full: boolean }> {
  const dots: Array<{ group: TileGroup; full: boolean }> = [];
  for (const g of ALL_GROUP_KEYS) {
    const indices = GROUP_TILES[g];
    let owned = 0;
    for (const idx of indices) {
      if (game.properties[idx]?.ownerId === playerId) owned++;
    }
    if (owned > 0) {
      dots.push({ group: g, full: owned === indices.length });
    }
  }
  return dots;
}

export function App() {
  const [myPlayerId] = useState<string>(() => loadPlayerId());
  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const [preferredMap, setPreferredMap] = useState<MapId>(() => loadPreferredMap());
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() => loadLayoutMode());
  const [windowSize, setWindowSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));
  const [inviteCode, setInviteCode] = useState<string | null>(() => readRoomFromUrl());

  const [backendAvailable, setBackendAvailable] = useState(false);
  const [backendChecked, setBackendChecked] = useState(false);
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [onlineMode, setOnlineMode] = useState<'socket' | 'peer'>('socket');

  const [room, setRoom] = useState<RoomState | null>(null);
  const [activeMode, setActiveMode] = useState<TransportMode>('socket');
  const [connStatus, setConnStatus] = useState<ConnectionStatus>('disconnected');
  const [busy, setBusy] = useState(false);
  const [homeError, setHomeError] = useState<string | null>(null);

  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<SheetTab>('board');
  const [portfolioTargetId, setPortfolioTargetId] = useState<string | null>(null);
  const [selectedTile, setSelectedTile] = useState<number | null>(null);
  const [saleOfferOpen, setSaleOfferOpen] = useState(false);
  const [saleOfferTile, setSaleOfferTile] = useState<number | null>(null);

  const [chats, setChats] = useState<ChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeEmotes, setActiveEmotes] = useState<ActiveEmoteItem[]>([]);
  const [floatingTexts, setFloatingTexts] = useState<FloatingTextItem[]>([]);
  const [diceRolling, setDiceRolling] = useState(false);
  const [boardAnimating, setBoardAnimating] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const transportRef = useRef<GameTransport | null>(null);
  const activeTabRef = useRef<SheetTab>('board');
  const lastEventSeqRef = useRef<number | null>(null);
  const lastMoveIdRef = useRef<string | number | null>(null);
  const diceTimerRef = useRef<number | null>(null);
  const lastPassTurnIdRef = useRef<string | null>(null);
  const roomRef = useRef<RoomState | null>(null);
  const lastSpecialSfxAtRef = useRef<Record<string, number>>({});
  const lastTickSecondRef = useRef<number | null>(null);

  activeTabRef.current = activeTab;
  roomRef.current = room;

  const pushToast = useCallback((text: string, tone: ToastItem['tone'] = 'info', ms = 2600) => {
    const id = makeId('t');
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, ms);
  }, []);

  const pushFloatingText = useCallback(
    (playerId: string, text: string, tone: FloatingTextItem['tone']) => {
      if (!playerId || !text) return;
      const id = makeId('ft');
      setFloatingTexts((prev) => [...prev.slice(-8), { id, playerId, text, tone }]);
      window.setTimeout(() => {
        setFloatingTexts((prev) => prev.filter((item) => item.id !== id));
      }, 1600);
    },
    []
  );

  const clearAnimState = useCallback(() => {
    if (diceTimerRef.current !== null) {
      window.clearTimeout(diceTimerRef.current);
      diceTimerRef.current = null;
    }
    setDiceRolling(false);
    setBoardAnimating(false);
  }, []);

  const playSpecialSfx = useCallback(
    (kind: 'airportFly' | 'festivalHost' | 'jailSlam' | 'upgrade') => {
      const now = Date.now();
      const prev = lastSpecialSfxAtRef.current[kind] ?? 0;
      if (now - prev < 650) return;
      lastSpecialSfxAtRef.current[kind] = now;
      soundEngine.play(kind);
    },
    []
  );

  const armAnimSafetyTimer = useCallback(() => {
    if (diceTimerRef.current !== null) {
      window.clearTimeout(diceTimerRef.current);
    }
    // 8000ms safety fallback so slow software GPUs never pop up modals mid-hop
    diceTimerRef.current = window.setTimeout(() => {
      setDiceRolling(false);
      setBoardAnimating(false);
      diceTimerRef.current = null;
    }, 8000);
  }, []);

  const triggerDiceRollAnim = useCallback(() => {
    setDiceRolling(true);
    soundEngine.play('diceShake');
    armAnimSafetyTimer();
  }, [armAnimSafetyTimer]);

  const disposeTransport = useCallback(() => {
    if (transportRef.current) {
      transportRef.current.dispose();
      transportRef.current = null;
    }
  }, []);

  const mountTransport = useCallback(
    (mode: TransportMode): GameTransport => {
      disposeTransport();
      setActiveMode(mode);
      const t = createTransport(mode, {
        onState: (nextState) => {
          const hadRoom = roomRef.current !== null;
          roomRef.current = nextState;
          if (nextState?.game && lastEventSeqRef.current !== null) {
            const prevSeq = lastEventSeqRef.current;
            const nextSeq = nextState.game.eventSeq ?? prevSeq;
            const hasRollEv =
              nextSeq > prevSeq &&
              (nextState.game.recentEvents ?? []).some(
                (ev) => ev.seq > prevSeq && (ev.kind === 'roll' || ev.kind === 'doubles')
              );
            const hasRollMove = Boolean(
              nextSeq >= prevSeq &&
                nextState.game.lastMove &&
                nextState.game.lastMove.id !== lastMoveIdRef.current &&
                nextState.game.lastMove.reason === 'roll'
            );
            const hasAirportMove = Boolean(
              nextSeq >= prevSeq &&
                nextState.game.lastMove &&
                nextState.game.lastMove.id !== lastMoveIdRef.current &&
                nextState.game.lastMove.reason === 'airport'
            );
            if (hasRollEv || hasRollMove) {
              // Batch with setRoom to avoid a 1-frame popup flash before effects run
              setDiceRolling(true);
            } else if (hasAirportMove) {
              setBoardAnimating(true);
            }
          }
          setRoom(nextState);
          if (!nextState) {
            if (hadRoom) {
              saveSession(null);
              syncRoomUrl(null);
            }
            setChats([]);
            setUnreadChat(false);
            setActiveTab('board');
            setSelectedTile(null);
            setSaleOfferOpen(false);
            setSaleOfferTile(null);
            setShareOpen(false);
            clearAnimState();
            lastEventSeqRef.current = null;
            lastMoveIdRef.current = null;
            lastPassTurnIdRef.current = null;
          }
        },
        onChat: (msg) => {
          setChats((prev) => [...prev.slice(-99), msg]);
          if (msg.playerId !== myPlayerId && activeTabRef.current !== 'log') {
            setUnreadChat(true);
            pushToast(`💬 ${msg.name}: ${msg.text.slice(0, 48)}`, 'info', 2600);
          }
        },
        onEmote: (ev: EmoteEvent) => {
          const id = makeId('em');
          setActiveEmotes((prev) => [
            ...prev.filter((item) => item.playerId !== ev.playerId).slice(-5),
            { id, playerId: ev.playerId, emote: ev.emote },
          ]);
          soundEngine.play('emote');
          window.setTimeout(() => {
            setActiveEmotes((prev) => prev.filter((item) => item.id !== id));
          }, 2600);
        },
        onError: (message) => {
          soundEngine.play('error');
          if (roomRef.current) {
            pushToast(message, 'error', 3000);
          } else {
            setHomeError(message);
          }
        },
        onStatus: (status) => {
          setConnStatus(status);
        },
        onKicked: (reason) => {
          soundEngine.play('error');
          saveSession(null);
          syncRoomUrl(null);
          disposeTransport();
          setRoom(null);
          setHomeError(reason || 'Bạn đã bị mời khỏi phòng.');
        },
      });
      transportRef.current = t;
      return t;
    },
    [clearAnimState, disposeTransport, myPlayerId, pushToast]
  );

  // Track viewport size for automatic 90° software landscape rotation on portrait-locked phones
  useEffect(() => {
    const onResize = () => {
      setWindowSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const activeMapId: MapId =
    room?.game?.rules.mapId === 'cyberpunk' || room?.rules.mapId === 'cyberpunk'
      ? 'cyberpunk'
      : room
        ? 'tropical'
        : preferredMap;

  const rotated90 = layoutMode === 'landscape' && windowSize.w < windowSize.h;

  // Gently pair default map BGM (island <-> cyberpunk) without overriding custom tracks (sunny/starlight)
  useEffect(() => {
    const curTrack = soundEngine.getSettings().track;
    if (activeMapId === 'cyberpunk' && curTrack === 'island') {
      soundEngine.setTrack('cyberpunk');
    } else if (activeMapId === 'tropical' && curTrack === 'cyberpunk') {
      soundEngine.setTrack('island');
    }
  }, [activeMapId]);

  const handleSelectPreferredMap = useCallback((nextMap: MapId) => {
    setPreferredMap(nextMap);
    savePreferredMap(nextMap);
  }, []);

  const handleToggleLayoutMode = useCallback(() => {
    setLayoutMode((prev) => {
      const next: LayoutMode = prev === 'landscape' ? 'portrait' : 'landscape';
      saveLayoutMode(next);
      try {
        const orient = window.screen?.orientation as
          | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
          | undefined;
        if (orient && typeof orient.lock === 'function') {
          void orient.lock(next === 'landscape' ? 'landscape' : 'portrait').catch(() => {
            // Silently fall back to CSS rotated90 landscape stage when lock is unsupported
          });
        }
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  // Unlock Web Audio on first user gesture
  useEffect(() => {
    const unlock = () => {
      soundEngine.unlock();
    };
    window.addEventListener('pointerdown', unlock, { passive: true, once: true });
    window.addEventListener('keydown', unlock, { passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Detect backend on mount & auto-reconnect if matching saved session exists
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const info = await detectBackend();
      if (cancelled) return;
      setBackendAvailable(info.available);
      setLanUrls(info.lanUrls);
      const preferred: 'socket' | 'peer' = info.available ? 'socket' : 'peer';
      setOnlineMode(preferred);
      setBackendChecked(true);

      const saved = loadSavedSession();
      const urlRoom = readRoomFromUrl();
      if (saved && (!urlRoom || urlRoom === saved.code)) {
        if (saved.mode === 'socket' && !info.available) {
          saveSession(null);
          return;
        }
        setBusy(true);
        const t = mountTransport(saved.mode);
        const res = await t.joinRoom(saved.code, {
          playerId: myPlayerId,
          name: profile.name,
          avatar: profile.avatar,
        });
        if (cancelled) return;
        setBusy(false);
        if (res.ok) {
          syncRoomUrl(saved.code);
          setInviteCode(null);
        } else {
          saveSession(null);
          t.dispose();
          if (transportRef.current === t) transportRef.current = null;
        }
      }
    })();
    return () => {
      cancelled = true;
      disposeTransport();
      if (diceTimerRef.current !== null) window.clearTimeout(diceTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sound & floating text watcher driven by room.game.eventSeq
  const game = room?.game ?? null;
  const passAndPlay = Boolean(room?.passAndPlay);

  useEffect(() => {
    if (!game) {
      lastEventSeqRef.current = null;
      lastMoveIdRef.current = null;
      clearAnimState();
      return;
    }

    // First snapshot on join/reconnect: baseline without replaying old sounds
    if (lastEventSeqRef.current === null) {
      lastEventSeqRef.current = game.eventSeq ?? 0;
      lastMoveIdRef.current = game.lastMove?.id ?? null;
      return;
    }

    const prevSeq = lastEventSeqRef.current;
    const nextSeq = game.eventSeq ?? prevSeq;
    if (nextSeq < prevSeq) {
      // Fresh rematch started in the same room
      lastEventSeqRef.current = nextSeq;
      lastMoveIdRef.current = game.lastMove?.id ?? null;
      lastPassTurnIdRef.current = null;
      clearAnimState();
      return;
    }

    let shouldRollAnim = false;
    let shouldFlightAnim = false;
    if (game.lastMove && game.lastMove.id !== lastMoveIdRef.current) {
      lastMoveIdRef.current = game.lastMove.id;
      if (game.lastMove.reason === 'roll') {
        shouldRollAnim = true;
      } else if (game.lastMove.reason === 'airport') {
        shouldFlightAnim = true;
      }
    }

    const events: GameEvent[] =
      nextSeq > prevSeq ? (game.recentEvents ?? []).filter((ev) => ev.seq > prevSeq) : [];
    if (nextSeq > prevSeq) {
      lastEventSeqRef.current = nextSeq;
    }
    if (events.some((ev) => ev.kind === 'roll' || ev.kind === 'doubles')) {
      shouldRollAnim = true;
    }
    if (shouldRollAnim) {
      triggerDiceRollAnim();
    } else if (shouldFlightAnim) {
      setBoardAnimating(true);
      armAnimSafetyTimer();
    }
    if (events.length === 0) return;

    for (const ev of events) {
      const pid = ev.playerId ?? '';
      const amt = typeof ev.amount === 'number' ? ev.amount : 0;
      switch (ev.kind) {
        case 'roll':
          // Synced bounce & reveal SFX are emitted by GameBoard's 3D dice callbacks
          break;
        case 'doubles':
          // Doubles chime plays in onDiceSettled to avoid double-playing
          if (pid) pushFloatingText(pid, 'ĐÔI!', 'info');
          break;
        case 'pass_go':
          soundEngine.play('passGo');
          soundEngine.play('coinStream', { count: 5, volume: 0.65 });
          if (pid) pushFloatingText(pid, `+$${fmtMoney(amt || 200)}`, 'good');
          break;
        case 'buy':
          soundEngine.play('buy');
          if (pid && amt > 0) pushFloatingText(pid, `-$${fmtMoney(amt)}`, 'bad');
          break;
        case 'cash_gain':
          soundEngine.play('coin');
          if (pid && amt > 0) pushFloatingText(pid, `+$${fmtMoney(amt)}`, 'good');
          break;
        case 'rent':
          soundEngine.play('pay');
          soundEngine.play('coinStream', { count: 6, volume: 0.85 });
          if (pid && amt > 0) pushFloatingText(pid, `-$${fmtMoney(amt)}`, 'bad');
          if (ev.targetPlayerId && amt > 0) pushFloatingText(ev.targetPlayerId, `+$${fmtMoney(amt)}`, 'good');
          break;
        case 'tax':
          soundEngine.play('pay');
          soundEngine.play('coinStream', { count: 5, volume: 0.7 });
          if (pid && amt > 0) pushFloatingText(pid, `-$${fmtMoney(amt)}`, 'bad');
          break;
        case 'cash_loss':
          soundEngine.play('pay');
          if (pid && amt > 0) pushFloatingText(pid, `-$${fmtMoney(amt)}`, 'bad');
          break;
        case 'card':
          soundEngine.play('cardFlip');
          break;
        case 'build':
          playSpecialSfx('upgrade');
          if (pid && amt > 0) pushFloatingText(pid, `-$${fmtMoney(amt)}`, 'info');
          break;
        case 'sell':
          soundEngine.play('sell');
          if (pid && amt > 0) pushFloatingText(pid, `+$${fmtMoney(amt)}`, 'good');
          break;
        case 'airport_ready':
          soundEngine.play('coin');
          if (pid) pushFloatingText(pid, '✈️ SÂN BAY!', 'info');
          break;
        case 'airport_fly':
          playSpecialSfx('airportFly');
          if (pid) pushFloatingText(pid, '✈️ CẤT CÁNH!', 'info');
          break;
        case 'festival':
          playSpecialSfx('festivalHost');
          if (pid) pushFloatingText(pid, `🏆 ×${amt || 2}!`, 'good');
          break;
        case 'sale_offer':
          soundEngine.play('saleOffer');
          break;
        case 'sale_accept':
          soundEngine.play('tradeAccept');
          if (pid && amt > 0) pushFloatingText(pid, `-$${fmtMoney(amt)}`, 'bad');
          if (ev.targetPlayerId && amt > 0) pushFloatingText(ev.targetPlayerId, `+$${fmtMoney(amt)}`, 'good');
          break;
        case 'autoplay':
          soundEngine.play('autoPlay');
          break;
        case 'jail':
          playSpecialSfx('jailSlam');
          if (pid) pushFloatingText(pid, '🚔 VÀO TÙ!', 'bad');
          break;
        case 'jail_card_gain':
          soundEngine.play('coin');
          soundEngine.play('cardFlip');
          if (pid) pushFloatingText(pid, '🎟️ +1 THẺ MIỄN TÙ!', 'good');
          if (ev.text) pushToast(ev.text, 'info', 2800);
          break;
        case 'jail_free':
          soundEngine.play('coin');
          if (ev.cardUsed) {
            if (pid) pushFloatingText(pid, '🎟️ -1 THẺ MIỄN TÙ • RA TÙ!', 'good');
            if (ev.text) pushToast(ev.text, 'info', 2800);
          } else if (pid) {
            pushFloatingText(pid, 'RA TÙ!', 'good');
          }
          break;
        case 'bid':
          soundEngine.play('bid');
          break;
        case 'auction_win':
          soundEngine.play('auctionWin');
          if (pid && amt > 0) pushFloatingText(pid, `-$${fmtMoney(amt)}`, 'info');
          break;
        case 'trade_offer':
          soundEngine.play('tradeOffer');
          break;
        case 'trade_accept':
          soundEngine.play('tradeAccept');
          break;
        case 'bankrupt':
          soundEngine.play('bankrupt');
          if (pid) pushFloatingText(pid, 'PHÁ SẢN', 'bad');
          break;
        case 'win':
          soundEngine.play('victory');
          break;
        case 'turn':
          if (pid === myPlayerId || passAndPlay) {
            soundEngine.play('turnStart');
          }
          break;
        default:
          break;
      }
    }
  }, [
    armAnimSafetyTimer,
    clearAnimState,
    game,
    myPlayerId,
    passAndPlay,
    playSpecialSfx,
    pushFloatingText,
    pushToast,
    triggerDiceRollAnim,
  ]);

  // Determine current turn & effective player for Pass & Play
  const currentTurnPlayer = useMemo(() => {
    if (!game) return null;
    return game.players[game.currentPlayerIndex] ?? null;
  }, [game]);

  const effectivePlayerId = useMemo(() => {
    if (!game) return myPlayerId;
    if (!passAndPlay) return myPlayerId;
    if (game.phase === 'debt' && game.pendingDebt?.playerId) {
      const debtor = game.players.find((p) => p.id === game.pendingDebt?.playerId);
      if (debtor && !debtor.isBot) return debtor.id;
    }
    if (currentTurnPlayer && !currentTurnPlayer.isBot) {
      return currentTurnPlayer.id;
    }
    return myPlayerId;
  }, [game, passAndPlay, currentTurnPlayer, myPlayerId]);

  // Pass & Play turn toast banner
  useEffect(() => {
    if (!game || !passAndPlay || game.phase === 'finished') return;
    if (lastPassTurnIdRef.current === effectivePlayerId) return;
    lastPassTurnIdRef.current = effectivePlayerId;
    const activeP = game.players.find((p) => p.id === effectivePlayerId);
    if (activeP && !activeP.isBot) {
      pushToast(`🎲 Đến lượt ${activeP.name}!`, 'turn', 2200);
    }
  }, [game, passAndPlay, effectivePlayerId, pushToast]);

  const handleSaveProfile = (nextName: string, nextAvatar: AvatarConfig) => {
    const clean: PlayerProfile = {
      name: nextName.trim().slice(0, 14) || 'Bé Mochi',
      avatar: sanitizeAvatar(nextAvatar),
    };
    setProfile(clean);
    saveProfile(clean);
    if (transportRef.current && roomRef.current) {
      transportRef.current.updateProfile(clean);
    }
    setWardrobeOpen(false);
  };

  const handleCreateOnline = async () => {
    setHomeError(null);
    setBusy(true);
    const mode = backendAvailable ? onlineMode : 'peer';
    const t = mountTransport(mode);
    const res = await t.createRoom(
      {
        playerId: myPlayerId,
        name: profile.name,
        avatar: profile.avatar,
      },
      { rules: { mapId: preferredMap } }
    );
    setBusy(false);
    if (res.ok && res.code) {
      saveSession({ code: res.code, mode });
      syncRoomUrl(res.code);
      setInviteCode(null);
    } else {
      t.dispose();
      if (transportRef.current === t) transportRef.current = null;
      setHomeError(res.error || 'Không thể tạo phòng. Vui lòng thử lại.');
    }
  };

  const handleJoinOnline = async (code: string) => {
    const clean = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
    if (clean.length < 4) return;
    setHomeError(null);
    setBusy(true);
    const mode = backendAvailable ? onlineMode : 'peer';
    const t = mountTransport(mode);
    const res = await t.joinRoom(clean, {
      playerId: myPlayerId,
      name: profile.name,
      avatar: profile.avatar,
    });
    setBusy(false);
    if (res.ok) {
      saveSession({ code: clean, mode });
      syncRoomUrl(clean);
      setInviteCode(null);
    } else {
      t.dispose();
      if (transportRef.current === t) transportRef.current = null;
      setHomeError(res.error || 'Không thể tham gia phòng. Kiểm tra lại mã phòng.');
    }
  };

  const handleStartVsBot = async () => {
    setHomeError(null);
    setBusy(true);
    const t = mountTransport('local');
    const res = await t.createRoom(
      { playerId: myPlayerId, name: profile.name, avatar: profile.avatar },
      { passAndPlay: false, rules: { mapId: preferredMap } }
    );
    setBusy(false);
    if (res.ok) {
      t.addBot();
      t.addBot();
      saveSession(null);
      setInviteCode(null);
    } else {
      t.dispose();
      if (transportRef.current === t) transportRef.current = null;
      setHomeError(res.error || 'Không thể khởi tạo phòng chơi với Bot.');
    }
  };

  const handleStartPassAndPlay = async () => {
    setHomeError(null);
    setBusy(true);
    const t = mountTransport('local');
    const res = await t.createRoom(
      { playerId: myPlayerId, name: profile.name, avatar: profile.avatar },
      { passAndPlay: true, rules: { mapId: preferredMap } }
    );
    setBusy(false);
    if (res.ok) {
      saveSession(null);
      setInviteCode(null);
    } else {
      t.dispose();
      if (transportRef.current === t) transportRef.current = null;
      setHomeError(res.error || 'Không thể khởi tạo phòng Chuyền máy.');
    }
  };

  const handleLeaveRoom = () => {
    saveSession(null);
    syncRoomUrl(null);
    if (transportRef.current) {
      transportRef.current.leaveRoom();
      transportRef.current.dispose();
      transportRef.current = null;
    }
    setRoom(null);
    setChats([]);
    setUnreadChat(false);
    setActiveTab('board');
    setSelectedTile(null);
    setSaleOfferOpen(false);
    setSaleOfferTile(null);
    setShareOpen(false);
    setHomeError(null);
    clearAnimState();
  };

  const handleAction = useCallback(
    (action: GameAction, actingPlayerId?: string) => {
      transportRef.current?.sendAction(action, actingPlayerId ?? effectivePlayerId);
    },
    [effectivePlayerId]
  );

  const handleSendChat = useCallback((text: string) => {
    transportRef.current?.sendChat(text);
  }, []);

  const handleSendEmote = useCallback((emote: string) => {
    transportRef.current?.sendEmote(emote);
  }, []);

  const handleHopStep = useCallback((step: number) => {
    soundEngine.play('hop', { step });
  }, []);

  const handleDiceBounce = useCallback((idx: number) => {
    soundEngine.play('diceBounce', { step: idx });
  }, []);

  const handleDiceSettled = useCallback(
    ({ isDouble }: { dice: [number, number]; total: number; isDouble: boolean }) => {
      setDiceRolling(false);
      soundEngine.play('diceReveal', { isDouble });
      if (isDouble) {
        soundEngine.play('doubles');
      }
    },
    []
  );

  const handleAnimatingChange = useCallback(
    (animating: boolean) => {
      setBoardAnimating(animating);
      if (!animating) {
        if (diceTimerRef.current !== null) {
          window.clearTimeout(diceTimerRef.current);
          diceTimerRef.current = null;
        }
        setDiceRolling(false);
      } else {
        armAnimSafetyTimer();
      }
    },
    [armAnimSafetyTimer]
  );

  const handleOpenSellOffer = useCallback((tileIndex?: number) => {
    setSelectedTile(null);
    setSaleOfferTile(typeof tileIndex === 'number' ? tileIndex : null);
    setSaleOfferOpen(true);
  }, []);

  const isHost = Boolean(room && (room.hostId === myPlayerId || activeMode === 'local'));
  const isMyTurn = Boolean(
    game &&
      currentTurnPlayer &&
      currentTurnPlayer.id === effectivePlayerId &&
      !currentTurnPlayer.isBot
  );
  const effectivePlayer = useMemo(() => {
    if (!game) return null;
    return game.players.find((p) => p.id === effectivePlayerId) ?? null;
  }, [game, effectivePlayerId]);

  // Live 250ms tick while an action deadline is active
  const actionDeadline = game?.actionDeadline ?? null;
  const actionDurationMs = game?.actionDurationMs ?? null;
  const actionActorId = game?.actionActorId ?? currentTurnPlayer?.id ?? null;

  useEffect(() => {
    if (!actionDeadline || game?.phase === 'finished') {
      lastTickSecondRef.current = null;
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(id);
  }, [actionDeadline, game?.phase]);

  // Subtle crisp clock tick once per second when <= 5s and it is MY turn
  const liveNowMs = Math.max(nowMs, Date.now() - 250);
  const maxTurnDurationMs = Math.max(
    1000,
    actionDurationMs ?? (game?.rules.turnSeconds || 25) * 1000
  );
  const maxTurnSec = Math.ceil(maxTurnDurationMs / 1000);
  const actionRemainingMs =
    actionDeadline !== null && game?.phase !== 'finished'
      ? Math.max(0, actionDeadline - liveNowMs)
      : null;
  const actionRemainingSec =
    actionRemainingMs !== null ? Math.min(maxTurnSec, Math.ceil(actionRemainingMs / 1000)) : null;
  const isMyActionTimer = Boolean(
    actionDeadline && actionActorId === effectivePlayerId && !effectivePlayer?.isBot
  );

  useEffect(() => {
    if (
      !isMyActionTimer ||
      actionRemainingSec === null ||
      actionRemainingSec <= 0 ||
      actionRemainingSec > 5 ||
      diceRolling ||
      boardAnimating
    ) {
      if (actionRemainingSec === null || actionRemainingSec > 5) {
        lastTickSecondRef.current = null;
      }
      return;
    }
    if (lastTickSecondRef.current !== actionRemainingSec) {
      lastTickSecondRef.current = actionRemainingSec;
      soundEngine.play('timerTick', { step: actionRemainingSec });
    }
  }, [isMyActionTimer, actionRemainingSec, diceRolling, boardAnimating]);

  const incomingTrades = useMemo(() => {
    if (!game) return [];
    return (game.trades ?? []).filter((t) => t.toId === effectivePlayerId);
  }, [game, effectivePlayerId]);

  const incomingSaleOffers = useMemo(() => {
    if (!game || effectivePlayer?.bankrupt) return [];
    return (game.saleOffers ?? []).filter(
      (o) =>
        o.sellerId !== effectivePlayerId &&
        (o.buyerId === 'all' || o.buyerId === effectivePlayerId) &&
        !(o.declinedBy ?? []).includes(effectivePlayerId)
    );
  }, [game, effectivePlayerId, effectivePlayer?.bankrupt]);

  const tradeBadgeCount = incomingTrades.length + incomingSaleOffers.length;
  const topIncomingSale = incomingSaleOffers[0] ?? null;

  const canAckCard = Boolean(
    game?.pendingCard &&
      (game.pendingCard.playerId === effectivePlayerId ||
        (passAndPlay && !game.players.find((p) => p.id === game.pendingCard?.playerId)?.isBot))
  );

  const hudDotClass =
    connStatus === 'connected'
      ? activeMode === 'socket'
        ? 'mp-dot--online'
        : activeMode === 'peer'
          ? 'mp-dot--peer'
          : 'mp-dot--local'
      : 'mp-dot--warn';

  return (
    <div
      className="app-backdrop"
      data-layout={layoutMode}
      data-rotated={rotated90 ? 'true' : 'false'}
      data-map={activeMapId}
    >
      <div
        className="phone-shell"
        data-layout={layoutMode}
        data-rotated={rotated90 ? 'true' : 'false'}
        data-map={activeMapId}
      >
        {!room ? (
          <HomeScreen
            name={profile.name}
            avatar={profile.avatar}
            mapId={preferredMap}
            layoutMode={layoutMode}
            onlineMode={onlineMode}
            backendAvailable={backendAvailable}
            backendChecked={backendChecked}
            inviteCode={inviteCode}
            busy={busy}
            error={homeError}
            hidePreview={wardrobeOpen}
            onSelectMap={handleSelectPreferredMap}
            onToggleLayoutMode={handleToggleLayoutMode}
            onClearError={() => setHomeError(null)}
            onToggleOnlineMode={() =>
              setOnlineMode((m) => (m === 'socket' ? 'peer' : 'socket'))
            }
            onOpenWardrobe={() => setWardrobeOpen(true)}
            onCreateOnline={handleCreateOnline}
            onJoinOnline={handleJoinOnline}
            onStartVsBot={handleStartVsBot}
            onStartPassAndPlay={handleStartPassAndPlay}
            onDismissInvite={() => {
              setInviteCode(null);
              syncRoomUrl(null);
            }}
          />
        ) : room.status === 'lobby' || !game ? (
          <LobbyScreen
            room={room}
            myPlayerId={myPlayerId}
            mode={activeMode}
            lanUrls={lanUrls}
            layoutMode={layoutMode}
            onToggleLayoutMode={handleToggleLayoutMode}
            onOpenWardrobe={() => setWardrobeOpen(true)}
            onAddBot={() => transportRef.current?.addBot()}
            onAddLocalPlayer={
              transportRef.current?.addLocalPlayer
                ? (player) => transportRef.current?.addLocalPlayer?.(player)
                : undefined
            }
            onRemovePlayer={(targetId, isBot) => {
              if (isBot) transportRef.current?.removeBot(targetId);
              else transportRef.current?.kickPlayer(targetId);
            }}
            onUpdateRules={(partial: Partial<GameRules>) =>
              transportRef.current?.updateRules(partial)
            }
            onStartGame={() => transportRef.current?.startGame()}
            onLeaveRoom={handleLeaveRoom}
          />
        ) : (
          <div className="mp-game">
            {/* Full-bleed 3D WebGL GameBoard (z-index: 1) */}
            <main className="mp-board-stage">
              <GameBoard
                game={game}
                myPlayerId={effectivePlayerId}
                isMyTurn={isMyTurn}
                selectedTile={selectedTile}
                mapId={activeMapId}
                layoutMode={layoutMode}
                rotated90={rotated90}
                onSelectTile={(idx) => {
                  if (TILES[idx]) {
                    soundEngine.play('tileTap');
                    setSelectedTile(idx);
                  }
                }}
                onAction={handleAction}
                onSpecialSfx={playSpecialSfx}
                diceRolling={diceRolling}
                activeEmotes={activeEmotes}
                floatingTexts={floatingTexts}
                onHopStep={handleHopStep}
                onDiceBounce={handleDiceBounce}
                onDiceSettled={handleDiceSettled}
                onAnimatingChange={handleAnimatingChange}
              />
            </main>

            {/* Floating Top HUD (z-index: 20; 60 when audio popover open) */}
            <div className="mp-top-hud">
              <header className="mp-hud-top">
                <button
                  type="button"
                  className="mp-hud-room-pill"
                  onClick={() => {
                    soundEngine.play('click');
                    setShareOpen(true);
                  }}
                  aria-label="Mở thông tin và chia sẻ phòng"
                >
                  <span className={`mp-dot ${hudDotClass}`} />
                  <span>{room.code}</span>
                  <Share2 size={12} strokeWidth={2.6} />
                </button>

                <div
                  className="mp-hud-supply mp-num"
                  title="Lượt hiện tại • Nhà xanh và khách sạn đỏ còn lại của Ngân hàng"
                >
                  <span className="mp-hud-turn">Lượt {game.turnNumber}</span>
                  <span className="mp-hud-sep" aria-hidden="true" />
                  <span>🏠{game.bankHouses}</span>
                  <span>🏨{game.bankHotels}</span>
                </div>

                <div className="mp-hud-right">
                  <button
                    type="button"
                    className={`mp-hud-auto-btn mp-hud-orient-btn ${
                      layoutMode === 'landscape' ? 'is-active' : ''
                    }`}
                    onClick={() => {
                      soundEngine.play('click');
                      handleToggleLayoutMode();
                    }}
                    title={
                      layoutMode === 'landscape'
                        ? 'Đang ở chế độ Ngang — Chạm để xoay Dọc'
                        : 'Đang ở chế độ Dọc — Chạm để xoay Ngang'
                    }
                    aria-label={
                      layoutMode === 'landscape'
                        ? 'Chuyển sang màn hình dọc'
                        : 'Chuyển sang màn hình ngang'
                    }
                    aria-pressed={layoutMode === 'landscape'}
                  >
                    {layoutMode === 'landscape' ? (
                      <Monitor size={14} strokeWidth={2.5} />
                    ) : (
                      <Smartphone size={14} strokeWidth={2.5} />
                    )}
                  </button>
                  {effectivePlayer && !effectivePlayer.isBot && !effectivePlayer.bankrupt && (
                    <button
                      type="button"
                      className={`mp-hud-auto-btn ${effectivePlayer.autoPlay ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.play('click');
                        handleAction(
                          { type: 'SET_AUTOPLAY', enabled: !effectivePlayer.autoPlay },
                          effectivePlayerId
                        );
                      }}
                      title={
                        effectivePlayer.autoPlay
                          ? 'Đang bật Tự Động Chơi — Chạm để tắt'
                          : 'Bật Tự Động Chơi (AI sẽ đi thay bạn)'
                      }
                      aria-label={
                        effectivePlayer.autoPlay ? 'Tắt Tự Động Chơi' : 'Bật Tự Động Chơi'
                      }
                      aria-pressed={Boolean(effectivePlayer.autoPlay)}
                    >
                      <Bot size={15} strokeWidth={2.5} />
                    </button>
                  )}
                  <AudioControls compact />
                </div>
              </header>

              {/* Glossy ZingPlay-style Player Cards */}
              <section
                className={`mp-player-strip no-scrollbar ${
                  game.players.length === 2
                    ? 'mp-player-strip--duo'
                    : game.players.length === 3
                      ? 'mp-player-strip--trio'
                      : ''
                }`}
                aria-label="Danh sách người chơi"
              >
                {game.players.map((p, idx) => {
                  const isTurn = currentTurnPlayer?.id === p.id && game.phase !== 'finished';
                  const dots = getPlayerGroupDots(game, p.id);
                  const mood = p.bankrupt
                    ? 'sad'
                    : p.inJail
                      ? 'jail'
                      : isTurn
                        ? 'happy'
                        : 'idle';
                  const isMe = p.id === effectivePlayerId;
                  const ring = getRingColor(p.avatar.ringColor);
                  const netWorth = getNetWorth(game, p.id);

                  const showTimer = Boolean(
                    actionDeadline !== null &&
                      actionRemainingMs !== null &&
                      actionRemainingSec !== null &&
                      actionActorId === p.id &&
                      !diceRolling &&
                      !boardAnimating &&
                      !p.bankrupt &&
                      !p.isBot &&
                      !p.autoPlay &&
                      game.phase !== 'finished'
                  );
                  const timerPct =
                    showTimer && actionRemainingMs !== null
                      ? Math.max(0, Math.min(100, (actionRemainingMs / maxTurnDurationMs) * 100))
                      : 0;
                  const timerUrgent = showTimer && (actionRemainingSec ?? 99) <= 5;
                  const timerWarn = !timerUrgent && showTimer && (actionRemainingSec ?? 99) <= 10;

                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`mp-pcard ${isTurn ? 'mp-pcard--turn' : ''} ${
                        p.bankrupt ? 'mp-pcard--bankrupt' : ''
                      } ${showTimer ? 'mp-pcard--has-timer' : ''}`}
                      style={{ '--p-ring': ring.hex } as CSSProperties}
                      onClick={() => {
                        soundEngine.play('click');
                        setPortfolioTargetId(p.id);
                        setActiveTab('portfolio');
                      }}
                    >
                      <div className="mp-pcard__avatar">
                        <span className="mp-pcard__rank mp-num" aria-hidden="true">
                          {idx + 1}
                        </span>
                        <MascotAvatar
                          avatar={p.avatar}
                          size={38}
                          showRing
                          active={isTurn}
                          mood={mood}
                        />
                      </div>
                      <div className="mp-pcard__info">
                        <div className="mp-pcard__name">
                          <span className="mp-truncate">
                            {p.name}
                            {isMe ? ' •' : ''}
                          </span>
                        </div>
                        <div
                          className={`mp-pcard__cash mp-num ${
                            p.cash < 100 && !p.bankrupt ? 'mp-pcard__cash--low' : ''
                          }`}
                        >
                          ${fmtMoney(p.cash)}
                        </div>
                        <div className="mp-pcard__nw mp-num">
                          TS: ${fmtMoney(netWorth)}
                        </div>
                        <div className="mp-pcard__groups">
                          {dots.slice(0, 7).map((d) => (
                            <span
                              key={d.group}
                              className={`mp-gdot ${d.full ? 'mp-gdot--full' : ''}`}
                              style={{ background: GROUP_COLORS[d.group] }}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="mp-pcard__flags">
                        {(p.jailCards?.length ?? 0) > 0 && !p.bankrupt && (
                          <span
                            className="mp-pcard__flag mp-pcard__flag--jailcard mp-num"
                            title={`Đang giữ ${p.jailCards.length} Thẻ Miễn Tù`}
                          >
                            🎟️ {p.jailCards.length}
                          </span>
                        )}
                        {p.atAirport && !p.bankrupt && !p.inJail && (
                          <span
                            className="mp-pcard__flag mp-pcard__flag--airport"
                            title="Đang ở Sân Bay — lượt sau được bay!"
                          >
                            ✈️
                          </span>
                        )}
                        {p.autoPlay && !p.isBot && !p.bankrupt && (
                          <span className="mp-pcard__flag mp-pcard__flag--auto">🤖 AUTO</span>
                        )}
                        {showTimer && actionRemainingSec !== null && (
                          <span
                            className={`mp-pcard__flag mp-pcard__flag--timer ${
                              timerUrgent
                                ? 'mp-pcard__flag--timer-urgent'
                                : timerWarn
                                  ? 'mp-pcard__flag--timer-warn'
                                  : ''
                            }`}
                          >
                            ⏱ {actionRemainingSec}s
                          </span>
                        )}
                        {p.bankrupt ? (
                          <span className="mp-pcard__flag">PHÁ SẢN</span>
                        ) : p.inJail ? (
                          <span className="mp-pcard__flag mp-pcard__flag--jail">TÙ</span>
                        ) : !p.connected && !p.isBot ? (
                          <span className="mp-pcard__flag mp-pcard__flag--off">OFF</span>
                        ) : null}
                      </div>

                      {showTimer && (
                        <div className="mp-pcard__timer-track" aria-hidden="true">
                          <div
                            className={`mp-pcard__timer-fill ${
                              timerUrgent
                                ? 'mp-pcard__timer-fill--urgent'
                                : timerWarn
                                  ? 'mp-pcard__timer-fill--warn'
                                  : ''
                            }`}
                            style={{ width: `${timerPct}%` }}
                          />
                        </div>
                      )}
                    </button>
                  );
                })}
              </section>

              {activeMode !== 'local' && connStatus !== 'connected' && (
                <div className="mp-reconn-banner" role="status" aria-live="polite">
                  <WifiOff size={13} strokeWidth={2.8} />
                  <span>Đang chờ kết nối...</span>
                </div>
              )}
            </div>

            {/* Floating Bottom HUD (z-index: 20) */}
            <div className="mp-bottom-hud">
              {/* Floating Incoming Direct Sale Offer Banner */}
              {topIncomingSale &&
                activeTab !== 'trade' &&
                game.phase !== 'finished' &&
                (() => {
                  const seller = game.players.find((p) => p.id === topIncomingSale.sellerId);
                  const saleTile = TILES[topIncomingSale.tileIndex];
                  const propHouses =
                    game.properties[topIncomingSale.tileIndex]?.houses ??
                    topIncomingSale.houses ??
                    0;
                  const canAffordSale = (effectivePlayer?.cash ?? 0) >= topIncomingSale.price;
                  const saleBlocked = game.phase === 'auction';
                  if (!saleTile) return null;
                  return (
                    <div className="mp-sale-banner" role="region" aria-label="Tin rao bán tài sản">
                      <div className="mp-sale-banner__info">
                        <div className="mp-sale-banner__title">
                          <span
                            className="mp-gdot"
                            style={{
                              background: saleTile.group ? GROUP_COLORS[saleTile.group] : '#aaa',
                            }}
                          />
                          <span className="mp-truncate">
                            🏷️ {seller?.name ?? 'Đối thủ'} bán {saleTile.name}
                          </span>
                        </div>
                        <div className="mp-sale-banner__sub">
                          <span>{getHousesLabelShort(propHouses)}</span>
                          <span className="mp-sale-banner__price mp-num">
                            ${fmtMoney(topIncomingSale.price)}
                          </span>
                          {incomingSaleOffers.length > 1 && (
                            <span className="mp-sale-banner__more">
                              +{incomingSaleOffers.length - 1} khác
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="mp-sale-banner__actions">
                        <button
                          type="button"
                          className="mp-sale-banner__buy mp-num"
                          disabled={!canAffordSale || saleBlocked}
                          title={
                            !canAffordSale
                              ? `Cần $${fmtMoney(topIncomingSale.price)} (bạn có $${fmtMoney(effectivePlayer?.cash ?? 0)})`
                              : `Mua ngay ${saleTile.name} giá $${fmtMoney(topIncomingSale.price)}`
                          }
                          onClick={() => {
                            handleAction(
                              { type: 'BUY_SALE_OFFER', offerId: topIncomingSale.id },
                              effectivePlayerId
                            );
                          }}
                        >
                          MUA ${fmtMoney(topIncomingSale.price)}
                        </button>
                        <button
                          type="button"
                          className="mp-sale-banner__skip"
                          onClick={() => {
                            soundEngine.play('click');
                            handleAction(
                              { type: 'DECLINE_SALE_OFFER', offerId: topIncomingSale.id },
                              effectivePlayerId
                            );
                          }}
                        >
                          Bỏ qua
                        </button>
                      </div>
                    </div>
                  );
                })()}

              {/* Pulsing Incoming Trade banner */}
              {incomingTrades.length > 0 && activeTab !== 'trade' && (
                <button
                  type="button"
                  className="mp-trade-alert"
                  onClick={() => {
                    soundEngine.play('click');
                    setActiveTab('trade');
                  }}
                >
                  <span>
                    🤝 Bạn có {incomingTrades.length} lời mời giao dịch đang chờ!
                  </span>
                  <span style={{ textDecoration: 'underline', flexShrink: 0 }}>Xem ngay</span>
                </button>
              )}

              {/* Floating ActionDock */}
              <div className="mp-dock-wrap">
                <ActionDock
                  game={game}
                  myPlayerId={effectivePlayerId}
                  isMyTurn={isMyTurn}
                  passAndPlay={passAndPlay}
                  diceRolling={diceRolling}
                  diceAnimating={diceRolling || boardAnimating}
                  nowMs={nowMs}
                  onAction={handleAction}
                  onInspectTile={(idx) => {
                    soundEngine.play('tileTap');
                    setSelectedTile(idx);
                  }}
                  onOpenPortfolio={() => {
                    soundEngine.play('click');
                    setPortfolioTargetId(effectivePlayerId);
                    setActiveTab('portfolio');
                  }}
                  onOpenTrade={() => {
                    soundEngine.play('click');
                    setActiveTab('trade');
                  }}
                  onOpenSellOffer={handleOpenSellOffer}
                  onSendEmote={handleSendEmote}
                />
              </div>

              {/* Curved Frosted Deep-Teal/Gold 4-Tab Nav */}
              <nav className="mp-bottom-nav" aria-label="Điều hướng chính">
                <button
                  type="button"
                  className={`mp-nav-btn ${activeTab === 'board' ? 'is-active' : ''}`}
                  onClick={() => {
                    soundEngine.play('click');
                    setActiveTab('board');
                  }}
                >
                  <Grid2x2 size={19} strokeWidth={2.4} />
                  <span>Bàn cờ</span>
                </button>
                <button
                  type="button"
                  className={`mp-nav-btn ${activeTab === 'portfolio' ? 'is-active' : ''}`}
                  onClick={() => {
                    soundEngine.play('click');
                    setPortfolioTargetId(effectivePlayerId);
                    setActiveTab('portfolio');
                  }}
                >
                  <Briefcase size={19} strokeWidth={2.4} />
                  <span>Tài sản</span>
                </button>
                <button
                  type="button"
                  className={`mp-nav-btn ${activeTab === 'trade' ? 'is-active' : ''}`}
                  onClick={() => {
                    soundEngine.play('click');
                    setActiveTab('trade');
                  }}
                >
                  <ArrowLeftRight size={19} strokeWidth={2.4} />
                  <span>Giao dịch</span>
                  {tradeBadgeCount > 0 && (
                    <span className="mp-nav-badge mp-num">{tradeBadgeCount}</span>
                  )}
                </button>
                <button
                  type="button"
                  className={`mp-nav-btn ${activeTab === 'log' ? 'is-active' : ''}`}
                  onClick={() => {
                    soundEngine.play('click');
                    setUnreadChat(false);
                    setActiveTab('log');
                  }}
                >
                  <ScrollText size={19} strokeWidth={2.4} />
                  <span>Nhật ký</span>
                  {unreadChat && <span className="mp-nav-dot" aria-label="Có tin nhắn mới" />}
                </button>
              </nav>
            </div>

            {/* Sheets & Modals */}
            <PortfolioSheet
              open={activeTab === 'portfolio'}
              game={game}
              myPlayerId={effectivePlayerId}
              initialPlayerId={portfolioTargetId}
              onClose={() => setActiveTab('board')}
              onSelectTile={(idx) => setSelectedTile(idx)}
              onOpenSellOffer={handleOpenSellOffer}
              onAction={handleAction}
            />

            <TradeSheet
              open={activeTab === 'trade'}
              game={game}
              myPlayerId={effectivePlayerId}
              onClose={() => setActiveTab('board')}
              onOpenSellOffer={handleOpenSellOffer}
              onAction={handleAction}
            />

            <SaleOfferModal
              open={saleOfferOpen}
              game={game}
              sellerId={effectivePlayerId}
              initialTileIndex={saleOfferTile}
              onSubmit={({ tileIndex, buyerId, price }) => {
                handleAction(
                  { type: 'CREATE_SALE_OFFER', tileIndex, buyerId, price },
                  effectivePlayerId
                );
              }}
              onClose={() => {
                setSaleOfferOpen(false);
                setSaleOfferTile(null);
              }}
            />

            <LogAndRulesSheet
              open={activeTab === 'log'}
              game={game}
              myPlayerId={myPlayerId}
              chats={chats}
              onClose={() => setActiveTab('board')}
              onSelectTile={(idx) => setSelectedTile(idx)}
              onSendChat={handleSendChat}
              onSendEmote={handleSendEmote}
            />

            <TitleDeedModal
              tileIndex={selectedTile}
              game={game}
              myPlayerId={effectivePlayerId}
              isMyTurn={isMyTurn}
              onClose={() => setSelectedTile(null)}
              onOpenSellOffer={handleOpenSellOffer}
              onAction={(action) => handleAction(action, effectivePlayerId)}
            />

            <CardRevealModal
              pendingCard={diceRolling || boardAnimating ? null : game.pendingCard}
              players={game.players}
              canAck={canAckCard}
              onAck={() =>
                handleAction(
                  { type: 'ACK_CARD' },
                  game.pendingCard?.playerId || effectivePlayerId
                )
              }
            />

            <RoomShareModal
              open={shareOpen}
              code={room.code}
              mode={activeMode}
              passAndPlay={passAndPlay}
              lanUrls={lanUrls}
              onClose={() => setShareOpen(false)}
              onLeave={handleLeaveRoom}
            />

            {game.phase === 'finished' && (
              <VictoryModal
                game={game}
                isHost={isHost}
                onRestart={() => transportRef.current?.restartGame()}
                onLeave={handleLeaveRoom}
              />
            )}
          </div>
        )}

        {/* Global Wardrobe Modal */}
        <WardrobeModal
          open={wardrobeOpen}
          name={profile.name}
          avatar={profile.avatar}
          onSave={handleSaveProfile}
          onClose={() => setWardrobeOpen(false)}
          showNameInput
        />

        {/* Subtle Toast Stack */}
        {toasts.length > 0 && (
          <div className="mp-toast-stack" aria-live="polite">
            {toasts.map((t) => (
              <div key={t.id} className={`mp-toast mp-toast--${t.tone}`}>
                {t.text}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
