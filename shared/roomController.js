// Shared room lifecycle controller (lobby, bots, auction timer, chat, emotes)
// Browser- and Node-compatible ESM (zero Node-only imports).

import { MAX_PLAYERS, MIN_PLAYERS } from './boardData.js';
import {
  BOT_NAMES,
  EMOTES,
  RING_COLORS,
  createRandomAvatar,
  sanitizeAvatar,
} from './cosmetics.js';
import {
  DEFAULT_RULES,
  applyAction,
  chooseBotAction,
  createInitialGameState,
  refreshActionTimer,
  tickAuction,
  tickTurnTimer,
} from './engine.js';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const TICK_MS = 400;
const BOT_ACTION_DELAY_MS = 1350;
const BOT_AUCTION_DELAY_MS = 1150;
const MAX_NAME_LENGTH = 16;
const MAX_CHAT_LENGTH = 200;

function hasCode(existingCodes, code) {
  if (!existingCodes) return false;
  if (typeof existingCodes.has === 'function') return existingCodes.has(code);
  if (Array.isArray(existingCodes)) return existingCodes.includes(code);
  return false;
}

/**
 * Generate a 6-character uppercase room code without ambiguous characters (0/O/1/I/L).
 * @param {Set<string> | Map<string, any> | string[]} [existingCodes]
 * @returns {string}
 */
export function generateRoomCode(existingCodes) {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!hasCode(existingCodes, code)) return code;
  }
  return Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, 'M');
}

function sanitizeName(raw, fallback = 'Người chơi') {
  const trimmed = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return fallback;
  return trimmed.slice(0, MAX_NAME_LENGTH);
}

function sanitizeRules(partial, current = DEFAULT_RULES) {
  const src = partial && typeof partial === 'object' ? partial : {};
  const rawSec =
    src.auctionSeconds !== undefined
      ? Number(src.auctionSeconds)
      : current.auctionSeconds;
  const auctionSeconds =
    Number.isFinite(rawSec) && rawSec >= 3 && rawSec <= 60
      ? Math.round(rawSec)
      : current.auctionSeconds;
  const rawTurnSec =
    src.turnSeconds !== undefined
      ? Number(src.turnSeconds)
      : current.turnSeconds;
  const turnSeconds =
    Number.isFinite(rawTurnSec) && rawTurnSec >= 10 && rawTurnSec <= 60
      ? Math.round(rawTurnSec)
      : current.turnSeconds ?? DEFAULT_RULES.turnSeconds;
  const rawMapId = src.mapId !== undefined ? src.mapId : current.mapId;
  const mapId = rawMapId === 'cyberpunk' ? 'cyberpunk' : 'tropical';
  return {
    freeBuild:
      src.freeBuild !== undefined
        ? Boolean(src.freeBuild)
        : current.freeBuild ?? DEFAULT_RULES.freeBuild,
    fastStart:
      src.fastStart !== undefined ? Boolean(src.fastStart) : current.fastStart,
    auctionSeconds,
    turnSeconds,
    mapId,
  };
}

/**
 * Create a room controller usable on both the Socket.IO server and the browser (Local/P2P).
 * @param {{
 *   code?: string;
 *   mode?: 'socket' | 'peer' | 'local';
 *   rules?: Partial<import('./types.d.ts').GameRules>;
 *   onStateChange?: (state: import('./types.d.ts').RoomState) => void;
 *   onChat?: (msg: import('./types.d.ts').ChatMessage) => void;
 *   onEmote?: (ev: import('./types.d.ts').EmoteEvent) => void;
 *   now?: () => number;
 * }} [options]
 * @returns {import('./types.d.ts').RoomController}
 */
export function createRoomController(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const onStateChange =
    typeof options.onStateChange === 'function' ? options.onStateChange : null;
  const onChat = typeof options.onChat === 'function' ? options.onChat : null;
  const onEmote = typeof options.onEmote === 'function' ? options.onEmote : null;

  /** @type {import('./types.d.ts').RoomState} */
  const state = {
    code: String(options.code || generateRoomCode()).trim().toUpperCase(),
    mode: options.mode || 'local',
    status: 'lobby',
    hostId: null,
    rules: sanitizeRules(options.rules, DEFAULT_RULES),
    lobbyPlayers: [],
    game: null,
    passAndPlay: false,
    createdAt: now(),
  };

  let botSeq = 1;
  let msgSeq = 1;
  let destroyed = false;
  let lastMoveSeenId = 0;
  let nextBotActAt = 0;
  /** @type {ReturnType<typeof setInterval> | null} */
  let gameTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let botTimer = null;

  function pickDistinctRingColor(preferred) {
    const used = new Set(state.lobbyPlayers.map((p) => p.avatar.ringColor));
    if (preferred && !used.has(preferred) && RING_COLORS.some((r) => r.id === preferred)) {
      return preferred;
    }
    const unused = RING_COLORS.find((r) => !used.has(r.id));
    return unused ? unused.id : preferred || RING_COLORS[0].id;
  }

  function pickBotName() {
    const used = new Set(state.lobbyPlayers.map((p) => p.name.toLowerCase()));
    const fresh = BOT_NAMES.find((n) => !used.has(n.toLowerCase()));
    if (fresh) return fresh;
    return `Bot Mochi ${botSeq}`;
  }

  function snapshot() {
    return structuredClone(state);
  }

  function clearGameTimer() {
    if (gameTimer !== null) {
      clearInterval(gameTimer);
      gameTimer = null;
    }
  }

  function clearBotTimer() {
    if (botTimer !== null) {
      clearTimeout(botTimer);
      botTimer = null;
    }
  }

  function noteStateProgress(game, tNow, isAuctionAction = false) {
    if (!game) return;
    const move = game.lastMove;
    if (move && move.id > lastMoveSeenId) {
      lastMoveSeenId = move.id;
      const moveWait =
        move.reason === 'airport'
          ? 2900
          : Math.min(4000, 2100 + (move.steps?.length || 1) * 185);
      nextBotActAt = Math.max(nextBotActAt, tNow + moveWait);
    } else {
      const stepWait = isAuctionAction
        ? BOT_AUCTION_DELAY_MS
        : BOT_ACTION_DELAY_MS;
      nextBotActAt = Math.max(nextBotActAt, tNow + stepWait);
    }
  }

  function emitState() {
    if (destroyed || !onStateChange) return;
    onStateChange(snapshot());
  }

  function syncGameTimer() {
    if (
      destroyed ||
      state.status !== 'playing' ||
      !state.game ||
      state.game.phase === 'finished'
    ) {
      clearGameTimer();
      return;
    }
    const needsAuctionTick =
      state.game.phase === 'auction' && Boolean(state.game.auction);
    const needsTurnTick = state.game.actionDeadline !== null;
    if (!needsAuctionTick && !needsTurnTick) {
      clearGameTimer();
      return;
    }
    if (gameTimer !== null) return;
    gameTimer = setInterval(() => {
      if (destroyed || state.status !== 'playing' || !state.game) {
        clearGameTimer();
        return;
      }
      const tNow = now();
      const auctionRes = tickAuction(state.game, tNow);
      if (auctionRes.changed) {
        state.game = auctionRes.state;
        noteStateProgress(state.game, tNow, false);
        if (state.game.phase === 'finished') {
          state.status = 'finished';
        }
        emitState();
        syncGameTimer();
        scheduleBot();
        return;
      }
      const turnRes = tickTurnTimer(state.game, tNow);
      if (turnRes.changed) {
        state.game = turnRes.state;
        noteStateProgress(state.game, tNow, false);
        if (state.game.phase === 'finished') {
          state.status = 'finished';
        }
        emitState();
        syncGameTimer();
        scheduleBot();
      }
    }, TICK_MS);
  }

  function findNextBotTask() {
    const game = state.game;
    if (!game || game.phase === 'finished') return null;

    const autoActors = game.players.filter(
      (p) => (p.isBot || p.autoPlay) && !p.bankrupt
    );
    if (autoActors.length === 0) return null;

    // Prioritize debtor, then current turn actor, then any other actor (auction / saleOffers / trades)
    const ordered = [...autoActors].sort((a, b) => {
      const aDebt = game.pendingDebt?.playerId === a.id ? 2 : 0;
      const bDebt = game.pendingDebt?.playerId === b.id ? 2 : 0;
      if (aDebt !== bDebt) return bDebt - aDebt;
      const curId = game.players[game.currentPlayerIndex]?.id;
      const aCur = a.id === curId ? 1 : 0;
      const bCur = b.id === curId ? 1 : 0;
      return bCur - aCur;
    });

    for (const actor of ordered) {
      const action = chooseBotAction(game, actor.id);
      if (action) {
        return { actorId: actor.id, action };
      }
    }
    return null;
  }

  function scheduleBot() {
    clearBotTimer();
    if (destroyed || state.status !== 'playing' || !state.game) return;
    const task = findNextBotTask();
    if (!task) return;
    const tNow = now();
    const baseDelay =
      state.game.phase === 'auction'
        ? BOT_AUCTION_DELAY_MS
        : BOT_ACTION_DELAY_MS;
    const targetAt = Math.max(nextBotActAt, tNow + baseDelay);
    const delay = Math.max(50, targetAt - tNow);
    botTimer = setTimeout(() => {
      botTimer = null;
      if (destroyed || state.status !== 'playing' || !state.game) return;
      const freshNow = now();
      if (freshNow < nextBotActAt) {
        scheduleBot();
        return;
      }
      const freshTask = findNextBotTask();
      if (!freshTask) return;
      const res = applyAction(
        state.game,
        freshTask.actorId,
        freshTask.action,
        { now: freshNow, isAutoPlay: true }
      );
      if (res.ok) {
        state.game = res.state;
        const isAuctionAct =
          freshTask.action.type === 'PLACE_BID' ||
          freshTask.action.type === 'PASS_AUCTION';
        noteStateProgress(state.game, freshNow, isAuctionAct);
        if (state.game.phase === 'finished') {
          state.status = 'finished';
        }
        emitState();
        syncGameTimer();
        scheduleBot();
      }
    }, delay);
  }

  function transferHostIfNeeded(removedId) {
    if (state.hostId !== removedId) return;
    const nextHuman = state.lobbyPlayers.find((p) => !p.isBot);
    state.hostId = nextHuman ? nextHuman.id : null;
  }

  /** @returns {import('./types.d.ts').RoomResult} */
  function ok() {
    return { ok: true, state: snapshot() };
  }

  /** @returns {import('./types.d.ts').RoomResult} */
  function fail(error) {
    return { ok: false, error, state: snapshot() };
  }

  function getState() {
    return snapshot();
  }

  function joinPlayer({ playerId, name, avatar } = {}) {
    if (!playerId || typeof playerId !== 'string') {
      return fail('Mã người chơi không hợp lệ.');
    }
    const existing = state.lobbyPlayers.find((p) => p.id === playerId);
    if (existing) {
      existing.connected = true;
      if (name !== undefined && String(name).trim()) {
        existing.name = sanitizeName(name, existing.name);
      }
      if (avatar !== undefined) {
        existing.avatar = sanitizeAvatar(avatar);
      }
      if (state.game) {
        const gp = state.game.players.find((p) => p.id === playerId);
        if (gp) {
          gp.connected = true;
          gp.name = existing.name;
          gp.avatar = sanitizeAvatar(existing.avatar);
        }
      }
      if (!state.hostId && !existing.isBot) {
        state.hostId = existing.id;
      }
      emitState();
      return ok();
    }

    if (state.status !== 'lobby') {
      return fail('Trận đấu đã bắt đầu, không thể tham gia.');
    }
    if (state.lobbyPlayers.length >= MAX_PLAYERS) {
      return fail(`Phòng đã đầy (tối đa ${MAX_PLAYERS} người chơi).`);
    }

    const cleanAvatar = sanitizeAvatar(avatar);
    cleanAvatar.ringColor = pickDistinctRingColor(cleanAvatar.ringColor);

    const player = {
      id: playerId,
      name: sanitizeName(name, `Người chơi ${state.lobbyPlayers.length + 1}`),
      avatar: cleanAvatar,
      isBot: false,
      connected: true,
    };
    state.lobbyPlayers.push(player);
    if (!state.hostId) {
      state.hostId = player.id;
    }
    emitState();
    return ok();
  }

  function setConnected(playerId, connected) {
    const lp = state.lobbyPlayers.find((p) => p.id === playerId);
    let changed = false;
    if (lp && lp.connected !== Boolean(connected)) {
      lp.connected = Boolean(connected);
      changed = true;
    }
    if (state.game) {
      const gp = state.game.players.find((p) => p.id === playerId);
      if (gp && gp.connected !== Boolean(connected)) {
        gp.connected = Boolean(connected);
        changed = true;
      }
    }
    if (changed) emitState();
    return ok();
  }

  function updateProfile(playerId, { name, avatar } = {}) {
    const lp = state.lobbyPlayers.find((p) => p.id === playerId);
    if (!lp) return fail('Không tìm thấy người chơi trong phòng.');
    if (name !== undefined && String(name).trim()) {
      lp.name = sanitizeName(name, lp.name);
    }
    if (avatar !== undefined) {
      lp.avatar = sanitizeAvatar(avatar);
    }
    if (state.game) {
      const gp = state.game.players.find((p) => p.id === playerId);
      if (gp) {
        gp.name = lp.name;
        gp.avatar = sanitizeAvatar(lp.avatar);
      }
    }
    emitState();
    return ok();
  }

  function updateRules(playerId, partial) {
    if (playerId !== state.hostId) {
      return fail('Chỉ chủ phòng mới có thể đổi luật chơi.');
    }
    if (state.status !== 'lobby') {
      return fail('Chỉ có thể đổi luật chơi khi đang ở phòng chờ.');
    }
    state.rules = sanitizeRules(partial, state.rules);
    emitState();
    return ok();
  }

  function setPassAndPlay(playerId, enabled) {
    if (playerId !== state.hostId) {
      return fail('Chỉ chủ phòng mới có thể bật/tắt chế độ Chuyền máy.');
    }
    if (state.status !== 'lobby') {
      return fail('Chỉ có thể đổi chế độ khi đang ở phòng chờ.');
    }
    state.passAndPlay = Boolean(enabled);
    emitState();
    return ok();
  }

  function addBot(playerId) {
    if (playerId !== state.hostId) {
      return fail('Chỉ chủ phòng mới có thể thêm Bot.');
    }
    if (state.status !== 'lobby') {
      return fail('Chỉ có thể thêm Bot khi đang ở phòng chờ.');
    }
    if (state.lobbyPlayers.length >= MAX_PLAYERS) {
      return fail(`Phòng đã đầy (tối đa ${MAX_PLAYERS} người chơi).`);
    }
    const ringColor = pickDistinctRingColor();
    const bot = {
      id: `bot_${botSeq++}`,
      name: pickBotName(),
      avatar: createRandomAvatar(ringColor),
      isBot: true,
      connected: true,
    };
    state.lobbyPlayers.push(bot);
    emitState();
    return ok();
  }

  function removeBot(playerId, botId) {
    if (playerId !== state.hostId) {
      return fail('Chỉ chủ phòng mới có thể xóa Bot.');
    }
    if (state.status !== 'lobby') {
      return fail('Chỉ có thể xóa Bot khi đang ở phòng chờ.');
    }
    const idx = state.lobbyPlayers.findIndex((p) => p.id === botId && p.isBot);
    if (idx === -1) return fail('Không tìm thấy Bot.');
    state.lobbyPlayers.splice(idx, 1);
    emitState();
    return ok();
  }

  function kickPlayer(playerId, targetId) {
    if (playerId !== state.hostId) {
      return fail('Chỉ chủ phòng mới có thể mời người chơi ra ngoài.');
    }
    if (targetId === playerId) {
      return fail('Không thể tự mời chính mình ra ngoài.');
    }
    if (state.status !== 'lobby') {
      return fail('Chỉ có thể mời ra ngoài khi đang ở phòng chờ.');
    }
    const idx = state.lobbyPlayers.findIndex((p) => p.id === targetId);
    if (idx === -1) return fail('Không tìm thấy người chơi.');
    state.lobbyPlayers.splice(idx, 1);
    emitState();
    return ok();
  }

  function leavePlayer(playerId) {
    const idx = state.lobbyPlayers.findIndex((p) => p.id === playerId);
    if (idx === -1) return ok();
    state.lobbyPlayers.splice(idx, 1);
    transferHostIfNeeded(playerId);

    if (state.status === 'playing' && state.game) {
      const gp = state.game.players.find((p) => p.id === playerId);
      if (gp) {
        gp.connected = false;
        // Hand over abandoned seat to AI bot so the match doesn't stall
        gp.isBot = true;
        gp.autoPlay = false;
        refreshActionTimer(state.game, now(), 0);
      }
      const humansLeft = state.lobbyPlayers.some((p) => !p.isBot);
      if (!humansLeft) {
        clearBotTimer();
        clearGameTimer();
      } else {
        syncGameTimer();
        scheduleBot();
      }
    }

    emitState();
    return ok();
  }

  function startGame(playerId) {
    if (playerId !== state.hostId) {
      return fail('Chỉ chủ phòng mới có thể bắt đầu trận đấu.');
    }
    if (state.status !== 'lobby') {
      return fail('Trận đấu đã bắt đầu.');
    }
    if (state.lobbyPlayers.length < MIN_PLAYERS) {
      return fail(`Cần ít nhất ${MIN_PLAYERS} người chơi để bắt đầu.`);
    }
    const tNow = now();
    state.game = createInitialGameState(state.lobbyPlayers, state.rules, {
      now: tNow,
    });
    lastMoveSeenId = 0;
    nextBotActAt = tNow + 900;
    state.status = 'playing';
    emitState();
    syncGameTimer();
    scheduleBot();
    return ok();
  }

  function restartGame(playerId) {
    if (playerId !== state.hostId) {
      return fail('Chỉ chủ phòng mới có thể chơi lại.');
    }
    clearGameTimer();
    clearBotTimer();
    if (state.lobbyPlayers.length < MIN_PLAYERS) {
      state.game = null;
      state.status = 'lobby';
      emitState();
      return ok();
    }
    const tNow = now();
    state.game = createInitialGameState(state.lobbyPlayers, state.rules, {
      now: tNow,
    });
    lastMoveSeenId = 0;
    nextBotActAt = tNow + 900;
    state.status = 'playing';
    emitState();
    syncGameTimer();
    scheduleBot();
    return ok();
  }

  function dispatchAction(playerId, action) {
    if (state.status !== 'playing' || !state.game) {
      return fail('Trận đấu chưa bắt đầu.');
    }
    const tNow = now();
    const res = applyAction(state.game, playerId, action, { now: tNow });
    if (!res.ok) {
      return fail(res.error);
    }
    state.game = res.state;
    const isAuctionAct =
      action?.type === 'PLACE_BID' || action?.type === 'PASS_AUCTION';
    noteStateProgress(state.game, tNow, isAuctionAct);
    if (state.game.phase === 'finished') {
      state.status = 'finished';
    }
    emitState();
    syncGameTimer();
    scheduleBot();
    return ok();
  }

  function sendChat(playerId, text) {
    const clean = String(text ?? '').trim().slice(0, MAX_CHAT_LENGTH);
    if (!clean) return fail('Tin nhắn trống.');
    const sender =
      state.lobbyPlayers.find((p) => p.id === playerId) ||
      state.game?.players.find((p) => p.id === playerId);
    if (!sender) return fail('Bạn không ở trong phòng này.');
    const msg = {
      id: `chat_${msgSeq++}`,
      playerId: sender.id,
      name: sender.name,
      avatar: sanitizeAvatar(sender.avatar),
      text: clean,
      time: now(),
    };
    if (!destroyed && onChat) onChat(msg);
    return { ok: true, message: msg };
  }

  function sendEmote(playerId, emote) {
    const clean = String(emote ?? '').trim();
    if (!clean || (!EMOTES.includes(clean) && clean.length > 8)) {
      return fail('Biểu cảm không hợp lệ.');
    }
    const sender =
      state.lobbyPlayers.find((p) => p.id === playerId) ||
      state.game?.players.find((p) => p.id === playerId);
    if (!sender) return fail('Bạn không ở trong phòng này.');
    const ev = {
      id: `emote_${msgSeq++}`,
      playerId: sender.id,
      name: sender.name,
      emote: clean,
      time: now(),
    };
    if (!destroyed && onEmote) onEmote(ev);
    return { ok: true, event: ev };
  }

  function destroy() {
    destroyed = true;
    clearGameTimer();
    clearBotTimer();
  }

  return {
    getState,
    joinPlayer,
    setConnected,
    updateProfile,
    updateRules,
    setPassAndPlay,
    addBot,
    removeBot,
    kickPlayer,
    leavePlayer,
    startGame,
    restartGame,
    dispatchAction,
    sendChat,
    sendEmote,
    destroy,
  };
}
