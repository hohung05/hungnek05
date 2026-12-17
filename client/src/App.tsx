import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Briefcase, Grid2x2, ScrollText, Share2 } from 'lucide-react';
import type {
  AvatarConfig,
  ChatMessage,
  EmoteEvent,
  GameAction,
  GameEvent,
  GameRules,
  GameState,
  RoomState,
  TileGroup,
} from '@shared/types';
import {
  COLOR_GROUPS,
  GROUP_COLORS,
  GROUP_TILES,
  TILES,
} from '@shared/boardData.js';
import { DEFAULT_AVATAR, sanitizeAvatar } from '@shared/cosmetics.js';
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
import { HomeScreen } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { RoomShareModal } from './components/RoomShareModal';
import { PortfolioSheet } from './components/PortfolioSheet';
import { TradeSheet } from './components/TradeSheet';
import { LogAndRulesSheet } from './components/LogAndRulesSheet';
import { GameBoard } from './components/GameBoard';
import { ActionDock } from './components/ActionDock';
import { TitleDeedModal } from './components/TitleDeedModal';
import { CardRevealModal } from './components/CardRevealModal';
import { VictoryModal } from './components/VictoryModal';

const PROFILE_KEY = 'mochipoly_profile_v1';
const PID_KEY = 'mochipoly_pid_v1';
const SESSION_KEY = 'mochipoly_session_v1';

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

  const [chats, setChats] = useState<ChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeEmotes, setActiveEmotes] = useState<ActiveEmoteItem[]>([]);
  const [floatingTexts, setFloatingTexts] = useState<FloatingTextItem[]>([]);
  const [diceRolling, setDiceRolling] = useState(false);

  const transportRef = useRef<GameTransport | null>(null);
  const activeTabRef = useRef<SheetTab>('board');
  const lastEventSeqRef = useRef<number | null>(null);
  const lastMoveIdRef = useRef<string | number | null>(null);
  const diceTimerRef = useRef<number | null>(null);
  const lastPassTurnIdRef = useRef<string | null>(null);
  const roomRef = useRef<RoomState | null>(null);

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

  const triggerDiceRollAnim = useCallback(() => {
    setDiceRolling(true);
    soundEngine.play('diceShake');
    if (diceTimerRef.current !== null) {
      window.clearTimeout(diceTimerRef.current);
    }
    diceTimerRef.current = window.setTimeout(() => {
      setDiceRolling(false);
      diceTimerRef.current = null;
    }, 520);
  }, []);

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
            setShareOpen(false);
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
    [disposeTransport, myPlayerId, pushToast]
  );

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
      return;
    }

    let shouldRollAnim = false;
    if (game.lastMove && game.lastMove.id !== lastMoveIdRef.current) {
      lastMoveIdRef.current = game.lastMove.id;
      if (game.lastMove.reason === 'roll') {
        shouldRollAnim = true;
      }
    }

    const events: GameEvent[] =
      nextSeq > prevSeq ? (game.recentEvents ?? []).filter((ev) => ev.seq > prevSeq) : [];
    if (nextSeq > prevSeq) {
      lastEventSeqRef.current = nextSeq;
    }
    if (events.some((ev) => ev.kind === 'roll')) {
      shouldRollAnim = true;
    }
    if (shouldRollAnim) {
      triggerDiceRollAnim();
    }
    if (events.length === 0) return;

    for (const ev of events) {
      const pid = ev.playerId ?? '';
      const amt = typeof ev.amount === 'number' ? ev.amount : 0;
      switch (ev.kind) {
        case 'roll':
          window.setTimeout(() => soundEngine.play('diceLand'), 380);
          break;
        case 'doubles':
          soundEngine.play('doubles');
          if (pid) pushFloatingText(pid, 'ĐÔI!', 'info');
          break;
        case 'pass_go':
          soundEngine.play('passGo');
          if (pid) pushFloatingText(pid, `+$${amt || 200}`, 'good');
          break;
        case 'buy':
          soundEngine.play('buy');
          if (pid && amt > 0) pushFloatingText(pid, `-$${amt}`, 'bad');
          break;
        case 'cash_gain':
          soundEngine.play('coin');
          if (pid && amt > 0) pushFloatingText(pid, `+$${amt}`, 'good');
          break;
        case 'rent':
          soundEngine.play('pay');
          if (pid && amt > 0) pushFloatingText(pid, `-$${amt}`, 'bad');
          if (ev.targetPlayerId && amt > 0) pushFloatingText(ev.targetPlayerId, `+$${amt}`, 'good');
          break;
        case 'tax':
        case 'cash_loss':
          soundEngine.play('pay');
          if (pid && amt > 0) pushFloatingText(pid, `-$${amt}`, 'bad');
          break;
        case 'card':
          soundEngine.play('cardFlip');
          break;
        case 'build':
          soundEngine.play('build');
          if (pid && amt > 0) pushFloatingText(pid, `-$${amt}`, 'info');
          break;
        case 'sell':
          soundEngine.play('sell');
          if (pid && amt > 0) pushFloatingText(pid, `+$${amt}`, 'good');
          break;
        case 'mortgage':
          soundEngine.play('coin');
          if (pid && amt > 0) pushFloatingText(pid, `+$${amt}`, 'good');
          break;
        case 'unmortgage':
          soundEngine.play('pay');
          if (pid && amt > 0) pushFloatingText(pid, `-$${amt}`, 'bad');
          break;
        case 'jail':
          soundEngine.play('jail');
          if (pid) pushFloatingText(pid, 'VÀO TÙ!', 'bad');
          break;
        case 'jail_free':
          soundEngine.play('coin');
          if (pid) pushFloatingText(pid, 'RA TÙ!', 'good');
          break;
        case 'bid':
          soundEngine.play('bid');
          break;
        case 'auction_win':
          soundEngine.play('auctionWin');
          if (pid && amt > 0) pushFloatingText(pid, `-$${amt}`, 'info');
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
  }, [game, myPlayerId, passAndPlay, pushFloatingText, triggerDiceRollAnim]);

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
    const res = await t.createRoom({
      playerId: myPlayerId,
      name: profile.name,
      avatar: profile.avatar,
    });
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
      { passAndPlay: false }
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
      { passAndPlay: true }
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
    setShareOpen(false);
    setHomeError(null);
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

  const isHost = Boolean(room && (room.hostId === myPlayerId || activeMode === 'local'));
  const isMyTurn = Boolean(
    game &&
      currentTurnPlayer &&
      currentTurnPlayer.id === effectivePlayerId &&
      !currentTurnPlayer.isBot
  );

  const incomingTrades = useMemo(() => {
    if (!game) return [];
    return (game.trades ?? []).filter((t) => t.toId === effectivePlayerId);
  }, [game, effectivePlayerId]);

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
    <div className="app-backdrop">
      <div className="phone-shell">
        {!room ? (
          <HomeScreen
            name={profile.name}
            avatar={profile.avatar}
            onlineMode={onlineMode}
            backendAvailable={backendAvailable}
            backendChecked={backendChecked}
            inviteCode={inviteCode}
            busy={busy}
            error={homeError}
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
          <div className="mp-game-shell">
            {/* 1. Compact utility header */}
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

              <div className="mp-hud-supply mp-num" title="Nhà xanh và khách sạn đỏ còn lại của Ngân hàng">
                <span>🏠 {game.bankHouses}</span>
                <span>🏨 {game.bankHotels}</span>
              </div>

              <AudioControls compact />
            </header>

            {/* 2. Compact horizontal Player Strip */}
            <section className="mp-player-strip no-scrollbar" aria-label="Danh sách người chơi">
              {game.players.map((p) => {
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
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`mp-pcard ${isTurn ? 'mp-pcard--turn' : ''} ${
                      p.bankrupt ? 'mp-pcard--bankrupt' : ''
                    }`}
                    onClick={() => {
                      soundEngine.play('click');
                      setPortfolioTargetId(p.id);
                      setActiveTab('portfolio');
                    }}
                  >
                    <MascotAvatar
                      avatar={p.avatar}
                      size={34}
                      showRing
                      active={isTurn}
                      mood={mood}
                    />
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
                        ${p.cash.toLocaleString('en-US')}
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
                    {p.bankrupt ? (
                      <span className="mp-pcard__flag">PHÁ SẢN</span>
                    ) : p.inJail ? (
                      <span className="mp-pcard__flag mp-pcard__flag--jail">TÙ</span>
                    ) : !p.connected && !p.isBot ? (
                      <span className="mp-pcard__flag mp-pcard__flag--off">OFF</span>
                    ) : null}
                  </button>
                );
              })}
            </section>

            {/* 3. Flexible center GameBoard */}
            <main className="mp-board-stage">
              <GameBoard
                game={game}
                myPlayerId={effectivePlayerId}
                selectedTile={selectedTile}
                onSelectTile={(idx) => {
                  if (TILES[idx]) {
                    soundEngine.play('click');
                    setSelectedTile(idx);
                  }
                }}
                diceRolling={diceRolling}
                activeEmotes={activeEmotes}
                floatingTexts={floatingTexts}
                onHopStep={handleHopStep}
              />
            </main>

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
                <span style={{ textDecoration: 'underline' }}>Xem ngay</span>
              </button>
            )}

            {/* 4. ActionDock */}
            <div className="mp-dock-wrap">
              <ActionDock
                game={game}
                myPlayerId={effectivePlayerId}
                isMyTurn={isMyTurn}
                passAndPlay={passAndPlay}
                diceRolling={diceRolling}
                onAction={handleAction}
                onInspectTile={(idx) => {
                  soundEngine.play('click');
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
                onSendEmote={handleSendEmote}
              />
            </div>

            {/* 5. Bottom 4-Tab Nav */}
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
                {incomingTrades.length > 0 && (
                  <span className="mp-nav-badge mp-num">{incomingTrades.length}</span>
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

            {/* Sheets & Modals */}
            <PortfolioSheet
              open={activeTab === 'portfolio'}
              game={game}
              myPlayerId={effectivePlayerId}
              initialPlayerId={portfolioTargetId}
              onClose={() => setActiveTab('board')}
              onSelectTile={(idx) => setSelectedTile(idx)}
              onAction={handleAction}
            />

            <TradeSheet
              open={activeTab === 'trade'}
              game={game}
              myPlayerId={effectivePlayerId}
              onClose={() => setActiveTab('board')}
              onAction={handleAction}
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
              onAction={(action) => handleAction(action, effectivePlayerId)}
            />

            <CardRevealModal
              pendingCard={game.pendingCard}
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
