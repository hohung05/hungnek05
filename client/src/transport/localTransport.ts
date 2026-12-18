import { createRoomController, generateRoomCode } from '@shared/roomController.js';
import type {
  AvatarConfig,
  ChatMessage,
  EmoteEvent,
  GameAction,
  GameRules,
  RoomState,
} from '@shared/types';
import type { GameTransport, TransportHandlers } from './types';

type Controller = ReturnType<typeof createRoomController>;

function extractError(result: unknown): string | null {
  if (result && typeof result === 'object' && 'ok' in result) {
    const rec = result as { ok?: unknown; error?: unknown };
    if (rec.ok === false) {
      return typeof rec.error === 'string' && rec.error ? rec.error : 'Thao tác không hợp lệ.';
    }
  }
  return null;
}

export function createLocalTransport(handlers: TransportHandlers): GameTransport {
  let controller: Controller | null = null;
  let selfPlayerId: string | null = null;
  let disposed = false;
  let localPlayerSeq = 0;

  function teardownController(): void {
    if (controller) {
      try {
        controller.destroy();
      } catch {
        // Ignore cleanup errors
      }
      controller = null;
    }
    selfPlayerId = null;
  }

  function runSafe(fn: (ctrl: Controller, playerId: string) => unknown): void {
    if (disposed || !controller || !selfPlayerId) return;
    try {
      const err = extractError(fn(controller, selfPlayerId));
      if (err) handlers.onError(err);
    } catch (error) {
      handlers.onError(
        error instanceof Error && error.message ? error.message : 'Thao tác không hợp lệ.'
      );
    }
  }

  return {
    mode: 'local',

    async createRoom(player, options) {
      if (disposed) return { ok: false, error: 'Phiên chơi đã đóng.' };
      teardownController();

      const code = generateRoomCode();
      const ctrl = createRoomController({
        code,
        mode: 'local',
        rules: options?.rules,
        onStateChange: (state: RoomState) => {
          if (!disposed) handlers.onState(state);
        },
        onChat: (msg: ChatMessage) => {
          if (!disposed) handlers.onChat(msg);
        },
        onEmote: (ev: EmoteEvent) => {
          if (!disposed) handlers.onEmote(ev);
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
        return { ok: false, error: joinErr };
      }

      controller = ctrl;
      selfPlayerId = player.playerId;

      if (options?.passAndPlay) {
        ctrl.setPassAndPlay(player.playerId, true);
      }

      handlers.onStatus?.('connected');
      handlers.onState(ctrl.getState());
      return { ok: true, code };
    },

    async joinRoom() {
      return {
        ok: false,
        error: 'Chế độ Offline không hỗ trợ vào phòng bằng mã. Hãy chuyển sang Online hoặc P2P.',
      };
    },

    updateProfile(profile: { name: string; avatar: AvatarConfig }) {
      runSafe((ctrl, pid) => ctrl.updateProfile(pid, profile));
    },

    updateRules(partial: Partial<GameRules>) {
      runSafe((ctrl, pid) => ctrl.updateRules(pid, partial));
    },

    setPassAndPlay(enabled: boolean) {
      runSafe((ctrl, pid) => ctrl.setPassAndPlay(pid, enabled));
    },

    addBot() {
      runSafe((ctrl, pid) => ctrl.addBot(pid));
    },

    addLocalPlayer(player: { name: string; avatar: AvatarConfig }) {
      const localId = `local_${Date.now().toString(36)}_${++localPlayerSeq}`;
      runSafe((ctrl) =>
        ctrl.joinPlayer({
          playerId: localId,
          name: player.name,
          avatar: player.avatar,
        })
      );
    },

    removeBot(botId: string) {
      runSafe((ctrl, pid) => ctrl.removeBot(pid, botId));
    },

    kickPlayer(targetId: string) {
      runSafe((ctrl, pid) => ctrl.kickPlayer(pid, targetId));
    },

    startGame() {
      runSafe((ctrl, pid) => ctrl.startGame(pid));
    },

    restartGame() {
      runSafe((ctrl, pid) => ctrl.restartGame(pid));
    },

    sendAction(action: GameAction, actingPlayerId?: string) {
      runSafe((ctrl, pid) => {
        const st = ctrl.getState();
        let actorId = pid;
        if (actingPlayerId && actingPlayerId !== pid) {
          const targetLobby = st.lobbyPlayers.find((p) => p.id === actingPlayerId);
          const targetGame = st.game?.players.find((p) => p.id === actingPlayerId);
          const targetIsBot = Boolean(targetLobby?.isBot || targetGame?.isBot);
          if (st.passAndPlay && !targetIsBot) {
            actorId = actingPlayerId;
          }
        }
        return ctrl.dispatchAction(actorId, action);
      });
    },

    sendChat(text: string) {
      runSafe((ctrl, pid) => ctrl.sendChat(pid, text));
    },

    sendEmote(emote: string) {
      runSafe((ctrl, pid) => ctrl.sendEmote(pid, emote));
    },

    leaveRoom() {
      teardownController();
      if (!disposed) {
        handlers.onState(null);
        handlers.onStatus?.('disconnected');
      }
    },

    dispose() {
      disposed = true;
      teardownController();
    },
  };
}
