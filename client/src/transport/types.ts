import type {
  AvatarConfig,
  ChatMessage,
  EmoteEvent,
  GameAction,
  GameRules,
  RoomState,
} from '@shared/types';

export type TransportMode = 'socket' | 'peer' | 'local';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface TransportPlayer {
  playerId: string;
  name: string;
  avatar: AvatarConfig;
}

export interface TransportHandlers {
  onState: (state: RoomState | null) => void;
  onChat: (msg: ChatMessage) => void;
  onEmote: (ev: EmoteEvent) => void;
  onError: (message: string) => void;
  onStatus?: (status: ConnectionStatus) => void;
  onKicked?: (reason: string) => void;
}

export interface GameTransport {
  mode: TransportMode;
  createRoom(
    player: { playerId: string; name: string; avatar: AvatarConfig },
    options?: { rules?: Partial<GameRules>; passAndPlay?: boolean }
  ): Promise<{ ok: boolean; code?: string; error?: string }>;
  joinRoom(
    code: string,
    player: { playerId: string; name: string; avatar: AvatarConfig }
  ): Promise<{ ok: boolean; error?: string }>;
  updateProfile(profile: { name: string; avatar: AvatarConfig }): void;
  updateRules(partial: Partial<GameRules>): void;
  setPassAndPlay(enabled: boolean): void;
  addBot(): void;
  addLocalPlayer?(player: { name: string; avatar: AvatarConfig }): void;
  removeBot(botId: string): void;
  kickPlayer(targetId: string): void;
  startGame(): void;
  restartGame(): void;
  sendAction(action: GameAction, actingPlayerId?: string): void;
  sendChat(text: string): void;
  sendEmote(emote: string): void;
  leaveRoom(): void;
  dispose(): void;
}

export interface BackendInfo {
  available: boolean;
  lanUrls: string[];
  port?: number;
  rooms?: number;
}
