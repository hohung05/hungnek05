import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { createRoomController, generateRoomCode } from '../shared/roomController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const IDLE_CLEANUP_MS = 10 * 60 * 1000; // 10 minutes
const CLIENT_DIST = path.resolve(__dirname, '../client/dist');
const CLIENT_INDEX = path.join(CLIENT_DIST, 'index.html');

/**
 * @typedef {{
 *   code: string,
 *   controller: ReturnType<typeof createRoomController>,
 *   playerSockets: Map<string, string>,
 *   localPlayerIds: Set<string>,
 *   idleTimer: ReturnType<typeof setTimeout> | null,
 * }} RoomEntry
 */

/** @type {Map<string, RoomEntry>} */
const rooms = new Map();

/** @type {Map<string, { code: string, playerId: string }>} */
const socketMeta = new Map();

let localPlayerSeq = 0;

function normalizeRoomCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

function safeAck(ack, payload) {
  if (typeof ack === 'function') {
    try {
      ack(payload);
    } catch {
      // Ignore ack callback errors from disconnected sockets
    }
  }
}

function extractError(result) {
  if (result && typeof result === 'object' && result.ok === false) {
    return typeof result.error === 'string' && result.error
      ? result.error
      : 'Thao tác không hợp lệ.';
  }
  return null;
}

function isPrivate172(ip) {
  if (!ip.startsWith('172.')) return false;
  const second = Number(ip.split('.')[1]);
  return Number.isInteger(second) && second >= 16 && second <= 31;
}

function isVirtualInterface(name) {
  return /vethernet|wsl|hyper-v|docker|vmware|virtualbox|vbox|loopback|tailscale|zerotier|hamachi/i.test(
    name
  );
}

function isPreferredInterface(name) {
  return /wi-?fi|wlan|wireless|ethernet|en0|en1/i.test(name);
}

function getLanUrls(port) {
  const interfaces = os.networkInterfaces();
  /** @type {Array<{ address: string, score: number }>} */
  const candidates = [];
  const seen = new Set();

  for (const [ifaceName, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      const isIPv4 = addr.family === 'IPv4' || addr.family === 4;
      if (!isIPv4 || addr.internal || !addr.address) continue;
      if (addr.address.startsWith('169.254.')) continue; // link-local APIPA
      if (seen.has(addr.address)) continue;
      seen.add(addr.address);

      let score = 30;
      if (addr.address.startsWith('192.168.')) score = 0;
      else if (addr.address.startsWith('10.')) score = 10;
      else if (isPrivate172(addr.address)) score = 20;

      if (isVirtualInterface(ifaceName)) score += 50;
      else if (isPreferredInterface(ifaceName)) score -= 2;

      candidates.push({ address: addr.address, score });
    }
  }

  candidates.sort((a, b) => a.score - b.score || a.address.localeCompare(b.address));
  return candidates.map((item) => `http://${item.address}:${port}`);
}

function getBoundPort(httpServer) {
  const addr = httpServer.address();
  if (addr && typeof addr === 'object' && typeof addr.port === 'number') {
    return addr.port;
  }
  return PORT;
}

function clearIdleTimer(entry) {
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
  }
}

function destroyRoom(code) {
  const entry = rooms.get(code);
  if (!entry) return;

  clearIdleTimer(entry);
  rooms.delete(code);

  for (const [sid, meta] of socketMeta.entries()) {
    if (meta.code === code) {
      socketMeta.delete(sid);
    }
  }
  entry.playerSockets.clear();
  entry.localPlayerIds.clear();

  try {
    entry.controller.destroy();
  } catch {
    // Ignore errors during cleanup
  }
}

function refreshRoomIdle(entry, { immediateIfNoHumans = false } = {}) {
  if (!rooms.has(entry.code)) return;

  const state = entry.controller.getState();
  const lobbyPlayers = Array.isArray(state?.lobbyPlayers) ? state.lobbyPlayers : [];
  const humans = lobbyPlayers.filter((p) => !p.isBot);

  if (humans.length === 0 && immediateIfNoHumans) {
    destroyRoom(entry.code);
    return;
  }

  // Only count humans that have an active remote connection (local pass-and-play seats ride on host)
  const anyConnectedHuman = humans.some(
    (p) => p.connected && (!entry.localPlayerIds.has(p.id) || entry.playerSockets.size > 0)
  );

  if (entry.playerSockets.size === 0 || !anyConnectedHuman) {
    if (!entry.idleTimer) {
      entry.idleTimer = setTimeout(() => {
        destroyRoom(entry.code);
      }, IDLE_CLEANUP_MS);
      if (typeof entry.idleTimer.unref === 'function') {
        entry.idleTimer.unref();
      }
    }
  } else {
    clearIdleTimer(entry);
  }
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  pingInterval: 20000,
  pingTimeout: 20000,
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    mode: 'socket',
    rooms: rooms.size,
    uptime: Math.floor(process.uptime()),
  });
});

app.get('/api/info', (_req, res) => {
  const port = getBoundPort(server);
  res.json({
    port,
    lanUrls: getLanUrls(port),
    rooms: rooms.size,
  });
});

if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
}

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    next();
    return;
  }
  if (fs.existsSync(CLIENT_INDEX)) {
    res.sendFile(CLIENT_INDEX);
    return;
  }
  res
    .status(404)
    .type('text/plain; charset=utf-8')
    .send('Chưa build giao diện client. Hãy chạy `npm run build` rồi khởi động lại máy chủ.');
});

function createRoomEntry(code, rules) {
  const controller = createRoomController({
    code,
    mode: 'socket',
    rules,
    onStateChange: (state) => {
      io.to(code).emit('room:state', state);
    },
    onChat: (msg) => {
      io.to(code).emit('room:chat', msg);
    },
    onEmote: (ev) => {
      io.to(code).emit('room:emote', ev);
    },
  });

  /** @type {RoomEntry} */
  const entry = {
    code,
    controller,
    playerSockets: new Map(),
    localPlayerIds: new Set(),
    idleTimer: null,
  };
  rooms.set(code, entry);
  return entry;
}

function detachSocketFromCurrentRoom(socket, { leaveSeat = false } = {}) {
  const meta = socketMeta.get(socket.id);
  if (!meta) return;
  socketMeta.delete(socket.id);

  const entry = rooms.get(meta.code);
  socket.leave(meta.code);
  if (!entry) return;

  const isCurrentSocket = entry.playerSockets.get(meta.playerId) === socket.id;
  if (isCurrentSocket) {
    entry.playerSockets.delete(meta.playerId);
  }

  try {
    if (leaveSeat) {
      const stateBefore = entry.controller.getState();
      const wasHost = stateBefore?.hostId === meta.playerId;
      entry.controller.leavePlayer(meta.playerId);
      // If the host leaves a room that has extra pass-and-play dummy seats and no other real sockets, clean them out
      if (wasHost && entry.playerSockets.size === 0 && entry.localPlayerIds.size > 0) {
        for (const localId of Array.from(entry.localPlayerIds)) {
          entry.controller.leavePlayer(localId);
        }
        entry.localPlayerIds.clear();
      }
      refreshRoomIdle(entry, { immediateIfNoHumans: true });
    } else if (isCurrentSocket) {
      entry.controller.setConnected(meta.playerId, false);
      refreshRoomIdle(entry, { immediateIfNoHumans: false });
    }
  } catch {
    refreshRoomIdle(entry, { immediateIfNoHumans: leaveSeat });
  }
}

function getSocketRoom(socket) {
  const meta = socketMeta.get(socket.id);
  if (!meta) return null;
  const entry = rooms.get(meta.code);
  if (!entry) {
    socketMeta.delete(socket.id);
    return null;
  }
  return { entry, playerId: meta.playerId };
}

function runControllerCall(socket, fn, ack) {
  const ctx = getSocketRoom(socket);
  if (!ctx) {
    const message = 'Bạn chưa ở trong phòng nào.';
    socket.emit('room:error', { message });
    safeAck(ack, { ok: false, error: message });
    return null;
  }

  try {
    const result = fn(ctx);
    const err = extractError(result);
    if (err) {
      socket.emit('room:error', { message: err });
      safeAck(ack, { ok: false, error: err });
      return null;
    }
    safeAck(ack, { ok: true, result });
    return { ctx, result };
  } catch (error) {
    const message =
      error instanceof Error && error.message ? error.message : 'Đã xảy ra lỗi trên máy chủ.';
    socket.emit('room:error', { message });
    safeAck(ack, { ok: false, error: message });
    return null;
  }
}

function bindPlayerSocket(entry, playerId, socket) {
  const prevSocketId = entry.playerSockets.get(playerId);
  if (prevSocketId && prevSocketId !== socket.id) {
    socketMeta.delete(prevSocketId);
    const prevSocket = io.sockets.sockets.get(prevSocketId);
    if (prevSocket) {
      prevSocket.leave(entry.code);
    }
  }
  entry.playerSockets.set(playerId, socket.id);
  socketMeta.set(socket.id, { code: entry.code, playerId });
  socket.join(entry.code);
}

io.on('connection', (socket) => {
  socket.on('room:create', (payload, ack) => {
    const { playerId, name, avatar, rules, passAndPlay } = payload || {};
    if (typeof playerId !== 'string' || !playerId.trim()) {
      safeAck(ack, { ok: false, error: 'Thiếu mã người chơi.' });
      return;
    }
    const cleanPlayerId = playerId.trim();

    detachSocketFromCurrentRoom(socket, { leaveSeat: true });

    let entry = null;
    try {
      const code = generateRoomCode(new Set(rooms.keys()));
      entry = createRoomEntry(code, rules);

      const joinRes = entry.controller.joinPlayer({
        playerId: cleanPlayerId,
        name,
        avatar,
      });
      const joinErr = extractError(joinRes);
      if (joinErr) {
        destroyRoom(code);
        safeAck(ack, { ok: false, error: joinErr });
        return;
      }

      if (passAndPlay === true) {
        entry.controller.setPassAndPlay(cleanPlayerId, true);
      }

      bindPlayerSocket(entry, cleanPlayerId, socket);
      refreshRoomIdle(entry);

      const state = entry.controller.getState();
      safeAck(ack, { ok: true, code, state });
    } catch (error) {
      if (entry) destroyRoom(entry.code);
      const message =
        error instanceof Error && error.message ? error.message : 'Không thể tạo phòng.';
      safeAck(ack, { ok: false, error: message });
    }
  });

  socket.on('room:join', (payload, ack) => {
    const { code: rawCode, playerId, name, avatar } = payload || {};
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      safeAck(ack, { ok: false, error: 'Vui lòng nhập mã phòng.' });
      return;
    }
    if (typeof playerId !== 'string' || !playerId.trim()) {
      safeAck(ack, { ok: false, error: 'Thiếu mã người chơi.' });
      return;
    }
    const cleanPlayerId = playerId.trim();

    const entry = rooms.get(code);
    if (!entry) {
      safeAck(ack, { ok: false, error: 'Không tìm thấy phòng với mã này.' });
      return;
    }

    const currentMeta = socketMeta.get(socket.id);
    if (currentMeta && (currentMeta.code !== code || currentMeta.playerId !== cleanPlayerId)) {
      detachSocketFromCurrentRoom(socket, { leaveSeat: currentMeta.code !== code });
    }

    try {
      const existingState = entry.controller.getState();
      const lobbyList = Array.isArray(existingState?.lobbyPlayers)
        ? existingState.lobbyPlayers
        : [];
      if (lobbyList.some((p) => p.id === cleanPlayerId && p.isBot)) {
        safeAck(ack, { ok: false, error: 'Mã người chơi không hợp lệ.' });
        return;
      }

      const joinRes = entry.controller.joinPlayer({
        playerId: cleanPlayerId,
        name,
        avatar,
      });
      const joinErr = extractError(joinRes);

      if (joinErr) {
        safeAck(ack, { ok: false, error: joinErr });
        return;
      }

      bindPlayerSocket(entry, cleanPlayerId, socket);
      refreshRoomIdle(entry);

      const state = entry.controller.getState();
      safeAck(ack, { ok: true, code, state });
    } catch (error) {
      const message =
        error instanceof Error && error.message ? error.message : 'Không thể vào phòng.';
      safeAck(ack, { ok: false, error: message });
    }
  });

  socket.on('room:updateProfile', (payload, ack) => {
    const { name, avatar } = payload || {};
    runControllerCall(
      socket,
      ({ entry, playerId }) => entry.controller.updateProfile(playerId, { name, avatar }),
      ack
    );
  });

  socket.on('room:updateRules', (payload, ack) => {
    const partial =
      payload && typeof payload === 'object' && payload.rules && typeof payload.rules === 'object'
        ? payload.rules
        : payload || {};
    runControllerCall(
      socket,
      ({ entry, playerId }) => entry.controller.updateRules(playerId, partial),
      ack
    );
  });

  socket.on('room:setPassAndPlay', (payload, ack) => {
    const enabled = typeof payload === 'boolean' ? payload : Boolean(payload?.enabled);
    runControllerCall(
      socket,
      ({ entry, playerId }) => entry.controller.setPassAndPlay(playerId, enabled),
      ack
    );
  });

  socket.on('room:addBot', (ackOrPayload, maybeAck) => {
    const ack = typeof ackOrPayload === 'function' ? ackOrPayload : maybeAck;
    runControllerCall(socket, ({ entry, playerId }) => entry.controller.addBot(playerId), ack);
  });

  socket.on('room:addLocalPlayer', (payload, ack) => {
    runControllerCall(
      socket,
      ({ entry, playerId }) => {
        const state = entry.controller.getState();
        if (!state?.passAndPlay) {
          return { ok: false, error: 'Chỉ có thể thêm người chơi tại chỗ khi bật chế độ Chuyền máy.' };
        }
        if (state.hostId !== playerId) {
          return { ok: false, error: 'Chỉ chủ phòng mới có thể thêm người chơi.' };
        }
        const localId =
          typeof payload?.playerId === 'string' && payload.playerId.trim()
            ? payload.playerId.trim()
            : `local_${Date.now().toString(36)}_${++localPlayerSeq}`;
        const res = entry.controller.joinPlayer({
          playerId: localId,
          name: payload?.name,
          avatar: payload?.avatar,
        });
        if (!extractError(res)) {
          entry.localPlayerIds.add(localId);
        }
        return res;
      },
      ack
    );
  });

  socket.on('room:removeBot', (payload, ack) => {
    const botId = typeof payload === 'string' ? payload : payload?.botId;
    runControllerCall(
      socket,
      ({ entry, playerId }) => entry.controller.removeBot(playerId, botId),
      ack
    );
  });

  socket.on('room:kickPlayer', (payload, ack) => {
    const targetId = typeof payload === 'string' ? payload : payload?.targetId;
    const outcome = runControllerCall(
      socket,
      ({ entry, playerId }) => entry.controller.kickPlayer(playerId, targetId),
      ack
    );
    if (!outcome || !targetId) return;

    const { entry } = outcome.ctx;
    entry.localPlayerIds.delete(targetId);

    const targetSocketId = entry.playerSockets.get(targetId);
    if (targetSocketId) {
      entry.playerSockets.delete(targetId);
      socketMeta.delete(targetSocketId);
      const targetSocket = io.sockets.sockets.get(targetSocketId);
      if (targetSocket) {
        targetSocket.emit('room:kicked', { reason: 'Bạn đã bị chủ phòng mời khỏi phòng.' });
        targetSocket.leave(entry.code);
      }
    }
    refreshRoomIdle(entry, { immediateIfNoHumans: true });
  });

  socket.on('room:startGame', (ackOrPayload, maybeAck) => {
    const ack = typeof ackOrPayload === 'function' ? ackOrPayload : maybeAck;
    runControllerCall(socket, ({ entry, playerId }) => entry.controller.startGame(playerId), ack);
  });

  socket.on('room:restartGame', (ackOrPayload, maybeAck) => {
    const ack = typeof ackOrPayload === 'function' ? ackOrPayload : maybeAck;
    runControllerCall(
      socket,
      ({ entry, playerId }) => entry.controller.restartGame(playerId),
      ack
    );
  });

  socket.on('room:action', (payload, ack) => {
    const hasWrapper = payload && typeof payload === 'object' && 'action' in payload;
    const action = hasWrapper ? payload.action : payload;
    const actingPlayerId =
      hasWrapper && typeof payload.actingPlayerId === 'string' ? payload.actingPlayerId : undefined;

    runControllerCall(
      socket,
      ({ entry, playerId }) => {
        const state = entry.controller.getState();
        let actorId = playerId;
        if (actingPlayerId && actingPlayerId !== playerId) {
          const isHost = state?.hostId === playerId;
          const targetLobby = state?.lobbyPlayers?.find((p) => p.id === actingPlayerId);
          const targetGame = state?.game?.players?.find((p) => p.id === actingPlayerId);
          const targetIsBot = Boolean(targetLobby?.isBot || targetGame?.isBot);
          const targetIsLocal =
            entry.localPlayerIds.has(actingPlayerId) || !entry.playerSockets.has(actingPlayerId);
          if (state?.passAndPlay && isHost && targetIsLocal && !targetIsBot) {
            actorId = actingPlayerId;
          }
        }
        // Reject spoofing a true bot seat, while always allowing human players (even in autoPlay!)
        const actorGame = state?.game?.players?.find((p) => p.id === actorId);
        if (actorGame?.isBot) {
          return { ok: false, error: 'Không thể gửi hành động thay cho Bot.' };
        }
        return entry.controller.dispatchAction(actorId, action);
      },
      ack
    );
  });

  socket.on('room:chat', (payload, ack) => {
    const text = typeof payload === 'string' ? payload : payload?.text;
    runControllerCall(
      socket,
      ({ entry, playerId }) => entry.controller.sendChat(playerId, text),
      ack
    );
  });

  socket.on('room:emote', (payload, ack) => {
    const emote = typeof payload === 'string' ? payload : payload?.emote;
    runControllerCall(
      socket,
      ({ entry, playerId }) => entry.controller.sendEmote(playerId, emote),
      ack
    );
  });

  socket.on('room:leave', (ackOrPayload, maybeAck) => {
    const ack = typeof ackOrPayload === 'function' ? ackOrPayload : maybeAck;
    detachSocketFromCurrentRoom(socket, { leaveSeat: true });
    safeAck(ack, { ok: true });
  });

  socket.on('disconnect', () => {
    // Keep seat intact so refreshing or switching apps on mobile reconnects seamlessly
    detachSocketFromCurrentRoom(socket, { leaveSeat: false });
  });
});

function printBanner(port) {
  const lanUrls = getLanUrls(port);
  const hasBuild = fs.existsSync(CLIENT_INDEX);

  console.log('');
  console.log('======================================================');
  console.log('  MochiPoly - Co Ti Phu Chuan Hasbro Classic (C1009)');
  console.log('======================================================');
  console.log(`  Local:  http://localhost:${port}`);
  if (lanUrls.length > 0) {
    lanUrls.forEach((url, idx) => {
      const label = idx === 0 ? 'Wi-Fi:  ' : '        ';
      console.log(`  ${label}${url}`);
    });
  } else {
    console.log('  Wi-Fi:  (Khong tim thay dia chi IPv4 mang LAN)');
  }
  if (!hasBuild) {
    console.log('  Luu y:  Chua co client/dist - chay `npm run build` de build UI.');
  }
  console.log(`  4G/Net: Chay \`ngrok http ${port}\` de choi cung ban be khac mang.`);
  console.log('======================================================');
  console.log('');
}

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const code of Array.from(rooms.keys())) {
    destroyRoom(code);
  }
  io.close(() => {
    server.close(() => {
      process.exit(0);
    });
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  printBanner(getBoundPort(server));
});
