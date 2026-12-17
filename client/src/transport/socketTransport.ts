import { io, type Socket } from 'socket.io-client';
import type {
  AvatarConfig,
  ChatMessage,
  EmoteEvent,
  GameAction,
  GameRules,
  RoomState,
} from '@shared/types';
import type { GameTransport, TransportHandlers, TransportPlayer } from './types';

const CONNECT_TIMEOUT_MS = 8000;
const ACK_TIMEOUT_MS = 8000;

interface RoomAck {
  ok?: boolean;
  code?: string;
  state?: RoomState;
  error?: string;
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '');
}

export function createSocketTransport(handlers: TransportHandlers): GameTransport {
  let socket: Socket | null = null;
  let disposed = false;
  let activeCode: string | null = null;
  let activePlayer: TransportPlayer | null = null;
  let hasConnectedOnce = false;
  let rejoining = false;
  let leaveFlushSocket: Socket | null = null;
  let leaveAcked = false;
  let localPlayerSeq = 0;

  function emitWithAck<T>(sock: Socket, event: string, payload: unknown): Promise<T | null> {
    return new Promise((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, ACK_TIMEOUT_MS);

      sock.emit(event, payload, (response: T) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(response);
        }
      });
    });
  }

  function ensureSocket(): Socket {
    if (socket) {
      if (!socket.connected && !socket.active && !disposed) {
        handlers.onStatus?.(hasConnectedOnce ? 'reconnecting' : 'connecting');
        socket.connect();
      }
      return socket;
    }

    handlers.onStatus?.('connecting');
    const sock = io(window.location.origin, {
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 5000,
    });

    sock.on('connect', () => {
      if (disposed) return;
      handlers.onStatus?.('connected');

      const isReconnect = hasConnectedOnce;
      hasConnectedOnce = true;

      if (isReconnect && activeCode && activePlayer && !rejoining) {
        rejoining = true;
        const codeToJoin = activeCode;
        const playerToJoin = { ...activePlayer };
        void emitWithAck<RoomAck>(sock, 'room:join', {
          code: codeToJoin,
          ...playerToJoin,
        }).then((res) => {
          rejoining = false;
          if (disposed || activeCode !== codeToJoin) return;
          if (res?.ok && res.state) {
            activeCode = res.state.code;
            handlers.onState(res.state);
          } else if (res && res.ok === false) {
            activeCode = null;
            handlers.onState(null);
            handlers.onError(res.error || 'Phòng không còn tồn tại.');
          }
        });
      }
    });

    sock.on('disconnect', (reason) => {
      if (disposed) return;
      if (reason === 'io client disconnect') {
        handlers.onStatus?.('disconnected');
        return;
      }
      handlers.onStatus?.('reconnecting');
      if (reason === 'io server disconnect') {
        sock.connect();
      }
    });

    sock.on('connect_error', () => {
      if (disposed) return;
      handlers.onStatus?.(hasConnectedOnce ? 'reconnecting' : 'connecting');
    });

    sock.io.on('reconnect_attempt', () => {
      if (disposed) return;
      handlers.onStatus?.('reconnecting');
    });

    sock.on('room:state', (state: RoomState) => {
      if (disposed) return;
      if (state?.code) {
        activeCode = state.code;
      }
      handlers.onState(state);
    });

    sock.on('room:chat', (msg: ChatMessage) => {
      if (!disposed) handlers.onChat(msg);
    });

    sock.on('room:emote', (ev: EmoteEvent) => {
      if (!disposed) handlers.onEmote(ev);
    });

    sock.on('room:error', (payload?: { message?: string }) => {
      if (!disposed) {
        handlers.onError(payload?.message || 'Đã xảy ra lỗi kết nối phòng.');
      }
    });

    sock.on('room:kicked', (payload?: { reason?: string }) => {
      if (disposed) return;
      activeCode = null;
      handlers.onState(null);
      const reason = payload?.reason || 'Bạn đã bị chủ phòng mời khỏi phòng.';
      if (handlers.onKicked) {
        handlers.onKicked(reason);
      } else {
        handlers.onError(reason);
      }
    });

    socket = sock;
    return sock;
  }

  function waitForConnect(sock: Socket): Promise<boolean> {
    if (sock.connected) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const onConnect = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(true);
        }
      };
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          sock.off('connect', onConnect);
          resolve(false);
        }
      }, CONNECT_TIMEOUT_MS);

      sock.once('connect', onConnect);
    });
  }

  function emitIfInRoom(event: string, payload?: unknown): void {
    if (disposed || !socket || !activeCode) return;
    if (payload === undefined) {
      socket.emit(event);
    } else {
      socket.emit(event, payload);
    }
  }

  return {
    mode: 'socket',

    async createRoom(player, options) {
      if (disposed) return { ok: false, error: 'Kết nối đã đóng.' };
      activePlayer = { ...player };
      const sock = ensureSocket();
      const connected = await waitForConnect(sock);
      if (!connected || disposed) {
        return { ok: false, error: 'Không thể kết nối tới máy chủ. Vui lòng thử lại.' };
      }

      const res = await emitWithAck<RoomAck>(sock, 'room:create', {
        playerId: player.playerId,
        name: player.name,
        avatar: player.avatar,
        rules: options?.rules as Partial<GameRules> | undefined,
        passAndPlay: Boolean(options?.passAndPlay),
      });

      if (!res) {
        return { ok: false, error: 'Máy chủ phản hồi quá lâu khi tạo phòng.' };
      }
      if (!res.ok || !res.state) {
        activeCode = null;
        return { ok: false, error: res.error || 'Không thể tạo phòng.' };
      }

      activeCode = res.state.code;
      if (!disposed) handlers.onState(res.state);
      return { ok: true, code: res.state.code };
    },

    async joinRoom(code, player) {
      if (disposed) return { ok: false, error: 'Kết nối đã đóng.' };
      const normalized = normalizeCode(code);
      if (!normalized) {
        return { ok: false, error: 'Vui lòng nhập mã phòng.' };
      }

      activePlayer = { ...player };
      const sock = ensureSocket();
      const connected = await waitForConnect(sock);
      if (!connected || disposed) {
        return { ok: false, error: 'Không thể kết nối tới máy chủ. Vui lòng thử lại.' };
      }

      const res = await emitWithAck<RoomAck>(sock, 'room:join', {
        code: normalized,
        playerId: player.playerId,
        name: player.name,
        avatar: player.avatar,
      });

      if (!res) {
        return { ok: false, error: 'Máy chủ phản hồi quá lâu khi vào phòng.' };
      }
      if (!res.ok || !res.state) {
        return { ok: false, error: res.error || 'Không thể vào phòng.' };
      }

      activeCode = res.state.code;
      if (!disposed) handlers.onState(res.state);
      return { ok: true };
    },

    updateProfile(profile: { name: string; avatar: AvatarConfig }) {
      if (activePlayer) {
        activePlayer = { ...activePlayer, name: profile.name, avatar: profile.avatar };
      }
      emitIfInRoom('room:updateProfile', profile);
    },

    updateRules(partial: Partial<GameRules>) {
      emitIfInRoom('room:updateRules', partial);
    },

    setPassAndPlay(enabled: boolean) {
      emitIfInRoom('room:setPassAndPlay', { enabled });
    },

    addBot() {
      emitIfInRoom('room:addBot');
    },

    addLocalPlayer(player: { name: string; avatar: AvatarConfig }) {
      const playerId = `local_${Date.now().toString(36)}_${++localPlayerSeq}`;
      emitIfInRoom('room:addLocalPlayer', {
        playerId,
        name: player.name,
        avatar: player.avatar,
      });
    },

    removeBot(botId: string) {
      emitIfInRoom('room:removeBot', { botId });
    },

    kickPlayer(targetId: string) {
      emitIfInRoom('room:kickPlayer', { targetId });
    },

    startGame() {
      emitIfInRoom('room:startGame');
    },

    restartGame() {
      emitIfInRoom('room:restartGame');
    },

    sendAction(action: GameAction, actingPlayerId?: string) {
      emitIfInRoom('room:action', actingPlayerId ? { action, actingPlayerId } : { action });
    },

    sendChat(text: string) {
      emitIfInRoom('room:chat', { text });
    },

    sendEmote(emote: string) {
      emitIfInRoom('room:emote', { emote });
    },

    leaveRoom() {
      if (socket && activeCode) {
        const sock = socket;
        leaveFlushSocket = sock;
        leaveAcked = false;
        sock.emit('room:leave', () => {
          leaveAcked = true;
          if (leaveFlushSocket === sock) {
            leaveFlushSocket = null;
          }
          if (disposed || socket !== sock) {
            sock.disconnect();
          }
        });
      }
      activeCode = null;
      if (!disposed) handlers.onState(null);
    },

    dispose() {
      disposed = true;
      activeCode = null;
      activePlayer = null;
      if (socket) {
        const sock = socket;
        socket = null;
        sock.removeAllListeners();
        sock.io.removeAllListeners();
        if (leaveFlushSocket === sock && !leaveAcked && sock.connected) {
          // Give room:leave ack a brief moment to flush before closing the socket
          window.setTimeout(() => {
            if (leaveFlushSocket === sock) leaveFlushSocket = null;
            sock.disconnect();
          }, 250);
        } else {
          // Disconnect without emitting room:leave so refreshing preserves the player's seat
          sock.disconnect();
        }
      }
    },
  };
}
