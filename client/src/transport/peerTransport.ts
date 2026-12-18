import { Peer, type DataConnection } from 'peerjs';
import { createRoomController, generateRoomCode } from '@shared/roomController.js';
import type {
  AvatarConfig,
  ChatMessage,
  EmoteEvent,
  GameAction,
  GameRules,
  RoomState,
} from '@shared/types';
import type { GameTransport, TransportHandlers, TransportPlayer } from './types';

type Controller = ReturnType<typeof createRoomController>;

const PEER_PREFIX = 'mochipoly-room-';
const CONNECT_TIMEOUT_MS = 8000;
const MAX_HOST_RETRIES = 3;

type GuestToHostMessage =
  | { type: 'join'; player: TransportPlayer }
  | { type: 'updateProfile'; profile: { name: string; avatar: AvatarConfig } }
  | { type: 'action'; action: GameAction }
  | { type: 'chat'; text: string }
  | { type: 'emote'; emote: string }
  | { type: 'leave' };

type HostToGuestMessage =
  | { type: 'joinResult'; ok: true; state: RoomState }
  | { type: 'joinResult'; ok: false; error: string }
  | { type: 'state'; state: RoomState }
  | { type: 'chat'; msg: ChatMessage }
  | { type: 'emote'; ev: EmoteEvent }
  | { type: 'kicked'; reason: string }
  | { type: 'error'; message: string };

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '');
}

function peerIdForCode(code: string): string {
  return `${PEER_PREFIX}${normalizeCode(code)}`;
}

function extractError(result: unknown): string | null {
  if (result && typeof result === 'object' && 'ok' in result) {
    const rec = result as { ok?: unknown; error?: unknown };
    if (rec.ok === false) {
      return typeof rec.error === 'string' && rec.error ? rec.error : 'Thao tác không hợp lệ.';
    }
  }
  return null;
}

function mapPeerError(errType: string | undefined, isHost: boolean): string {
  switch (errType) {
    case 'unavailable-id':
      return 'Mã phòng P2P đang được sử dụng. Vui lòng thử lại.';
    case 'peer-unavailable':
      return 'Không tìm thấy phòng P2P này. Hãy kiểm tra mã phòng hoặc hỏi chủ phòng còn mở trang không.';
    case 'browser-incompatible':
      return 'Trình duyệt hiện tại không hỗ trợ WebRTC P2P.';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
    case 'disconnected':
      return 'Không thể kết nối máy chủ tín hiệu P2P. Hãy kiểm tra mạng hoặc dùng chế độ Online Server.';
    case 'webrtc':
      return 'Kết nối WebRTC bị chặn bởi mạng hiện tại.';
    default:
      return isHost
        ? 'Không thể khởi tạo phòng P2P. Vui lòng thử lại.'
        : 'Không thể kết nối tới chủ phòng (lỗi P2P).';
  }
}

function sendSafe(conn: DataConnection | null | undefined, message: object): void {
  if (!conn || !conn.open) return;
  try {
    conn.send(message);
  } catch {
    // Ignore transient send errors on closing connections
  }
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function openHostPeer(): Promise<{ peer: Peer; code: string }> {
  const attempt = (triesLeft: number): Promise<{ peer: Peer; code: string }> => {
    const code = generateRoomCode();
    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new Peer(peerIdForCode(code), { debug: 0 });

      const cleanupListeners = () => {
        peer.off('open', onOpen);
        peer.off('error', onError);
      };

      const onOpen = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        cleanupListeners();
        resolve({ peer, code });
      };

      const onError = (err: { type?: string }) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        cleanupListeners();
        try {
          peer.destroy();
        } catch {
          // Ignore destroy errors
        }
        if (err?.type === 'unavailable-id' && triesLeft > 1) {
          void attempt(triesLeft - 1).then(resolve, reject);
          return;
        }
        reject(new Error(mapPeerError(err?.type, true)));
      };

      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanupListeners();
        try {
          peer.destroy();
        } catch {
          // Ignore destroy errors
        }
        reject(new Error('Hết thời gian khởi tạo phòng P2P (8s). Vui lòng thử lại.'));
      }, CONNECT_TIMEOUT_MS);

      peer.once('open', onOpen);
      peer.once('error', onError);
    });
  };

  return attempt(MAX_HOST_RETRIES);
}

export function createPeerTransport(handlers: TransportHandlers): GameTransport {
  let peer: Peer | null = null;
  let role: 'host' | 'guest' | null = null;
  let controller: Controller | null = null;
  let selfPlayerId: string | null = null;
  let hostConn: DataConnection | null = null;
  let disposed = false;
  let kicked = false;
  let localPlayerSeq = 0;

  // Host-side connection maps
  const connToPlayer = new Map<DataConnection, string>();
  const playerToConn = new Map<string, DataConnection>();

  function broadcast(message: HostToGuestMessage): void {
    for (const conn of playerToConn.values()) {
      sendSafe(conn, message);
    }
  }

  function cleanupSession(notifyPeers: boolean): void {
    const prevRole = role;
    role = null;
    selfPlayerId = null;

    const connsToClose: DataConnection[] = [];
    let sentGoodbye = false;

    if (prevRole === 'host') {
      for (const conn of new Set([...connToPlayer.keys(), ...playerToConn.values()])) {
        if (notifyPeers && conn.open) {
          sendSafe(conn, { type: 'error', message: 'Chủ phòng đã đóng phòng.' });
          sentGoodbye = true;
        }
        try {
          conn.removeAllListeners();
        } catch {
          // Ignore listener cleanup errors
        }
        connsToClose.push(conn);
      }
      connToPlayer.clear();
      playerToConn.clear();

      if (controller) {
        try {
          controller.destroy();
        } catch {
          // Ignore destroy errors
        }
        controller = null;
      }
    }

    if (prevRole === 'guest' && hostConn) {
      const conn = hostConn;
      hostConn = null;
      if (notifyPeers && conn.open) {
        sendSafe(conn, { type: 'leave' });
        sentGoodbye = true;
      }
      try {
        conn.removeAllListeners();
      } catch {
        // Ignore listener cleanup errors
      }
      connsToClose.push(conn);
    }

    const peerToDestroy = peer;
    peer = null;
    if (peerToDestroy) {
      try {
        peerToDestroy.removeAllListeners();
      } catch {
        // Ignore listener cleanup errors
      }
    }

    const finalizeClose = () => {
      for (const conn of connsToClose) {
        try {
          conn.close();
        } catch {
          // Ignore close errors
        }
      }
      if (peerToDestroy) {
        try {
          peerToDestroy.destroy();
        } catch {
          // Ignore destroy errors
        }
      }
    };

    if (sentGoodbye) {
      // Allow the leave / room-closed frame to flush before tearing down WebRTC
      window.setTimeout(finalizeClose, 120);
    } else {
      finalizeClose();
    }
  }

  function detachGuestConnection(conn: DataConnection, leaveSeat: boolean): void {
    const pid = connToPlayer.get(conn);
    connToPlayer.delete(conn);
    if (!pid) return;

    if (playerToConn.get(pid) === conn) {
      playerToConn.delete(pid);
      if (controller && role === 'host') {
        try {
          if (leaveSeat) {
            controller.leavePlayer(pid);
          } else {
            controller.setConnected(pid, false);
          }
        } catch {
          // Ignore controller cleanup errors
        }
      }
    }
  }

  function handleGuestMessage(conn: DataConnection, raw: unknown): void {
    if (disposed || role !== 'host' || !controller) return;
    if (!isObjectRecord(raw) || typeof raw.type !== 'string') return;

    const msg = raw as unknown as GuestToHostMessage;

    if (msg.type === 'join') {
      const player = msg.player;
      if (!player || typeof player.playerId !== 'string' || !player.playerId.trim()) {
        sendSafe(conn, { type: 'joinResult', ok: false, error: 'Thiếu mã người chơi.' });
        return;
      }

      const cleanId = player.playerId.trim();
      const stateBefore = controller.getState();
      if (stateBefore?.lobbyPlayers?.some((p) => p.id === cleanId && p.isBot)) {
        sendSafe(conn, { type: 'joinResult', ok: false, error: 'Mã người chơi không hợp lệ.' });
        return;
      }

      const err = extractError(
        controller.joinPlayer({
          playerId: cleanId,
          name: player.name,
          avatar: player.avatar,
        })
      );

      if (err) {
        sendSafe(conn, { type: 'joinResult', ok: false, error: err });
        return;
      }

      const prevConn = playerToConn.get(cleanId);
      if (prevConn && prevConn !== conn) {
        connToPlayer.delete(prevConn);
        try {
          prevConn.close();
        } catch {
          // Ignore stale close error
        }
      }

      connToPlayer.set(conn, cleanId);
      playerToConn.set(cleanId, conn);

      const latestState = controller.getState();
      sendSafe(conn, { type: 'joinResult', ok: true, state: latestState });
      return;
    }

    const pid = connToPlayer.get(conn);
    if (!pid) {
      sendSafe(conn, { type: 'error', message: 'Bạn chưa tham gia phòng.' });
      return;
    }

    try {
      let result: unknown;
      switch (msg.type) {
        case 'updateProfile':
          result = controller.updateProfile(pid, msg.profile);
          break;
        case 'action': {
          const guestGamePlayer = controller
            .getState()
            .game?.players.find((p) => p.id === pid);
          if (guestGamePlayer?.isBot) {
            result = { ok: false, error: 'Không thể gửi hành động thay cho Bot.' };
          } else {
            result = controller.dispatchAction(pid, msg.action);
          }
          break;
        }
        case 'chat':
          result = controller.sendChat(pid, msg.text);
          break;
        case 'emote':
          result = controller.sendEmote(pid, msg.emote);
          break;
        case 'leave':
          detachGuestConnection(conn, true);
          try {
            conn.close();
          } catch {
            // Ignore close error
          }
          return;
        default:
          return;
      }

      const err = extractError(result);
      if (err) {
        sendSafe(conn, { type: 'error', message: err });
      }
    } catch (error) {
      const message =
        error instanceof Error && error.message ? error.message : 'Thao tác không hợp lệ.';
      sendSafe(conn, { type: 'error', message });
    }
  }

  function handleIncomingConnection(conn: DataConnection): void {
    if (disposed || role !== 'host') {
      try {
        conn.close();
      } catch {
        // Ignore
      }
      return;
    }

    conn.on('data', (raw) => handleGuestMessage(conn, raw));
    conn.on('close', () => detachGuestConnection(conn, false));
    conn.on('error', () => detachGuestConnection(conn, false));
  }

  function runHost(fn: (ctrl: Controller, pid: string) => unknown): boolean {
    if (disposed || role !== 'host' || !controller || !selfPlayerId) return false;
    try {
      const err = extractError(fn(controller, selfPlayerId));
      if (err) {
        handlers.onError(err);
        return false;
      }
      return true;
    } catch (error) {
      handlers.onError(
        error instanceof Error && error.message ? error.message : 'Thao tác không hợp lệ.'
      );
      return false;
    }
  }

  function requireHost(): boolean {
    if (role === 'guest') {
      handlers.onError('Chỉ chủ phòng mới thực hiện được thao tác này.');
      return false;
    }
    return role === 'host';
  }

  return {
    mode: 'peer',

    async createRoom(player, options) {
      if (disposed) return { ok: false, error: 'Kết nối đã đóng.' };
      cleanupSession(false);
      kicked = false;
      handlers.onStatus?.('connecting');

      let opened: { peer: Peer; code: string };
      try {
        opened = await openHostPeer();
      } catch (error) {
        handlers.onStatus?.('disconnected');
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Không thể tạo phòng P2P.',
        };
      }

      if (disposed) {
        try {
          opened.peer.destroy();
        } catch {
          // Ignore
        }
        return { ok: false, error: 'Kết nối đã đóng.' };
      }

      peer = opened.peer;
      role = 'host';
      selfPlayerId = player.playerId;

      const ctrl = createRoomController({
        code: opened.code,
        mode: 'peer',
        rules: options?.rules,
        onStateChange: (state: RoomState) => {
          if (disposed || role !== 'host') return;
          handlers.onState(state);
          broadcast({ type: 'state', state });
        },
        onChat: (msg: ChatMessage) => {
          if (disposed || role !== 'host') return;
          handlers.onChat(msg);
          broadcast({ type: 'chat', msg });
        },
        onEmote: (ev: EmoteEvent) => {
          if (disposed || role !== 'host') return;
          handlers.onEmote(ev);
          broadcast({ type: 'emote', ev });
        },
      });

      const joinErr = extractError(
        ctrl.joinPlayer({
          playerId: player.playerId,
          name: player.name,
          avatar: player.avatar,
        })
      );
      if (joinErr) {
        ctrl.destroy();
        cleanupSession(false);
        handlers.onStatus?.('disconnected');
        return { ok: false, error: joinErr };
      }

      controller = ctrl;

      if (options?.passAndPlay) {
        ctrl.setPassAndPlay(player.playerId, true);
      }

      peer.on('connection', handleIncomingConnection);
      peer.on('disconnected', () => {
        if (disposed || role !== 'host' || !peer) return;
        handlers.onStatus?.('reconnecting');
        try {
          peer.reconnect();
        } catch {
          // Ignore reconnect errors
        }
      });
      peer.on('error', (err) => {
        if (disposed || role !== 'host') return;
        if (err?.type === 'disconnected' || err?.type === 'network') {
          handlers.onStatus?.('reconnecting');
        }
      });
      peer.on('close', () => {
        if (!disposed && role === 'host') {
          handlers.onStatus?.('disconnected');
        }
      });

      handlers.onStatus?.('connected');
      handlers.onState(ctrl.getState());
      return { ok: true, code: opened.code };
    },

    async joinRoom(code, player) {
      if (disposed) return { ok: false, error: 'Kết nối đã đóng.' };
      const normalized = normalizeCode(code);
      if (!normalized) {
        return { ok: false, error: 'Vui lòng nhập mã phòng.' };
      }

      cleanupSession(false);
      kicked = false;
      handlers.onStatus?.('connecting');

      return new Promise((resolve) => {
        let settled = false;
        let receivedHostError = false;
        let lastHostErrorAt = 0;
        const guestPeer = new Peer({ debug: 0 });
        peer = guestPeer;
        role = 'guest';
        selfPlayerId = player.playerId;

        const failJoin = (errorMessage: string) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          cleanupSession(false);
          if (!disposed) {
            handlers.onStatus?.('disconnected');
          }
          resolve({ ok: false, error: errorMessage });
        };

        const succeedJoin = (state: RoomState) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          if (!disposed) {
            handlers.onStatus?.('connected');
            handlers.onState(state);
          }
          resolve({ ok: true });
        };

        const timer = window.setTimeout(() => {
          failJoin('Hết thời gian kết nối tới chủ phòng (8s). Có thể mạng đang chặn WebRTC.');
        }, CONNECT_TIMEOUT_MS);

        const handleHostData = (raw: unknown) => {
          if (disposed || role !== 'guest') return;
          if (!isObjectRecord(raw) || typeof raw.type !== 'string') return;

          const msg = raw as unknown as HostToGuestMessage;
          switch (msg.type) {
            case 'joinResult':
              if (msg.ok) {
                succeedJoin(msg.state);
              } else {
                receivedHostError = true;
                failJoin(msg.error || 'Không thể vào phòng.');
              }
              break;
            case 'state':
              if (!settled) {
                succeedJoin(msg.state);
              } else {
                handlers.onState(msg.state);
              }
              break;
            case 'chat':
              handlers.onChat(msg.msg);
              break;
            case 'emote':
              handlers.onEmote(msg.ev);
              break;
            case 'kicked': {
              kicked = true;
              const reason = msg.reason || 'Bạn đã bị chủ phòng mời khỏi phòng.';
              cleanupSession(false);
              handlers.onState(null);
              handlers.onStatus?.('disconnected');
              if (handlers.onKicked) {
                handlers.onKicked(reason);
              } else {
                handlers.onError(reason);
              }
              break;
            }
            case 'error':
              if (!settled) {
                receivedHostError = true;
                failJoin(msg.message || 'Không thể vào phòng.');
              } else {
                lastHostErrorAt = Date.now();
                handlers.onError(msg.message || 'Đã xảy ra lỗi.');
              }
              break;
          }
        };

        guestPeer.once('open', () => {
          if (settled || disposed || peer !== guestPeer) return;
          const conn = guestPeer.connect(peerIdForCode(normalized), {
            reliable: true,
            serialization: 'json',
          });
          hostConn = conn;

          conn.once('open', () => {
            if (settled || disposed || hostConn !== conn) return;
            sendSafe(conn, { type: 'join', player });
          });

          conn.on('data', handleHostData);

          conn.on('close', () => {
            if (!settled) {
              if (!receivedHostError) {
                failJoin('Chủ phòng đã đóng kết nối.');
              }
              return;
            }
            if (disposed || role !== 'guest' || hostConn !== conn) return;
            hostConn = null;
            handlers.onStatus?.('disconnected');
            if (!kicked && Date.now() - lastHostErrorAt > 1000) {
              handlers.onError('Mất kết nối với chủ phòng.');
            }
          });

          conn.on('error', () => {
            if (!settled) {
              failJoin('Không thể mở kênh dữ liệu tới chủ phòng.');
            }
          });
        });

        guestPeer.on('error', (err) => {
          if (disposed || peer !== guestPeer) return;
          if (!settled) {
            failJoin(mapPeerError(err?.type, false));
          } else if (err?.type === 'disconnected' || err?.type === 'network') {
            handlers.onStatus?.('reconnecting');
          }
        });
      });
    },

    updateProfile(profile: { name: string; avatar: AvatarConfig }) {
      if (role === 'host') {
        runHost((ctrl, pid) => ctrl.updateProfile(pid, profile));
      } else if (role === 'guest') {
        sendSafe(hostConn, { type: 'updateProfile', profile });
      }
    },

    updateRules(partial: Partial<GameRules>) {
      if (!requireHost()) return;
      runHost((ctrl, pid) => ctrl.updateRules(pid, partial));
    },

    setPassAndPlay(enabled: boolean) {
      if (!requireHost()) return;
      runHost((ctrl, pid) => ctrl.setPassAndPlay(pid, enabled));
    },

    addBot() {
      if (!requireHost()) return;
      runHost((ctrl, pid) => ctrl.addBot(pid));
    },

    addLocalPlayer(player: { name: string; avatar: AvatarConfig }) {
      if (!requireHost()) return;
      const localId = `local_${Date.now().toString(36)}_${++localPlayerSeq}`;
      runHost((ctrl) =>
        ctrl.joinPlayer({
          playerId: localId,
          name: player.name,
          avatar: player.avatar,
        })
      );
    },

    removeBot(botId: string) {
      if (!requireHost()) return;
      runHost((ctrl, pid) => ctrl.removeBot(pid, botId));
    },

    kickPlayer(targetId: string) {
      if (!requireHost()) return;
      const targetConn = playerToConn.get(targetId);
      const ok = runHost((ctrl, pid) => ctrl.kickPlayer(pid, targetId));
      if (ok && targetConn) {
        playerToConn.delete(targetId);
        connToPlayer.delete(targetConn);
        sendSafe(targetConn, {
          type: 'kicked',
          reason: 'Bạn đã bị chủ phòng mời khỏi phòng.',
        });
        window.setTimeout(() => {
          try {
            targetConn.close();
          } catch {
            // Ignore close errors
          }
        }, 120);
      }
    },

    startGame() {
      if (!requireHost()) return;
      runHost((ctrl, pid) => ctrl.startGame(pid));
    },

    restartGame() {
      if (!requireHost()) return;
      runHost((ctrl, pid) => ctrl.restartGame(pid));
    },

    sendAction(action: GameAction, actingPlayerId?: string) {
      if (role === 'host') {
        runHost((ctrl, pid) => {
          const st = ctrl.getState();
          let actorId = pid;
          if (actingPlayerId && actingPlayerId !== pid) {
            const targetLobby = st.lobbyPlayers.find((p) => p.id === actingPlayerId);
            const targetGame = st.game?.players.find((p) => p.id === actingPlayerId);
            const targetIsBot = Boolean(targetLobby?.isBot || targetGame?.isBot);
            const targetIsRemote = playerToConn.has(actingPlayerId);
            if (st.passAndPlay && !targetIsBot && !targetIsRemote) {
              actorId = actingPlayerId;
            }
          }
          return ctrl.dispatchAction(actorId, action);
        });
      } else if (role === 'guest') {
        sendSafe(hostConn, { type: 'action', action });
      }
    },

    sendChat(text: string) {
      if (role === 'host') {
        runHost((ctrl, pid) => ctrl.sendChat(pid, text));
      } else if (role === 'guest') {
        sendSafe(hostConn, { type: 'chat', text });
      }
    },

    sendEmote(emote: string) {
      if (role === 'host') {
        runHost((ctrl, pid) => ctrl.sendEmote(pid, emote));
      } else if (role === 'guest') {
        sendSafe(hostConn, { type: 'emote', emote });
      }
    },

    leaveRoom() {
      cleanupSession(true);
      if (!disposed) {
        handlers.onState(null);
        handlers.onStatus?.('disconnected');
      }
    },

    dispose() {
      disposed = true;
      // Close without sending explicit leave so host keeps guest seat if guest only refreshed
      cleanupSession(false);
    },
  };
}
