// Pure Monopoly Classic (Hasbro Gaming C1009) game engine
// Browser- and Node-compatible ESM (zero Node-only imports).

import {
  AIRPORT_INDEX,
  BANK_HOTELS,
  BANK_HOUSES,
  BOARD_SIZE,
  FESTIVAL_INDEX,
  GO_SALARY,
  GROUP_NAMES,
  GROUP_TILES,
  JAIL_FINE,
  JAIL_INDEX,
  MAX_JAIL_TURNS,
  RAILROAD_RENTS,
  STARTING_CASH,
  TILES,
  UTILITY_MULTIPLIERS,
  getGroupTiles,
  isOwnable,
} from './boardData.js';
import { CARDS_BY_ID, CHANCE_CARDS, COMMUNITY_CARDS } from './cardsData.js';
import { sanitizeAvatar } from './cosmetics.js';

/** @type {import('./types.d.ts').GameRules} */
export const DEFAULT_RULES = {
  freeBuild: true,
  fastStart: false,
  auctionSeconds: 12,
  turnSeconds: 25,
  mapId: 'tropical',
};

const MAX_RECENT_EVENTS = 30;
const MAX_LOGS = 80;
const MAX_OUTGOING_TRADES = 5;

const BOT_GROUP_PRIORITY = {
  orange: 1.35,
  red: 1.28,
  yellow: 1.18,
  pink: 1.16,
  lightblue: 1.12,
  green: 1.1,
  darkblue: 1.08,
  brown: 0.95,
  railroad: 1.15,
  utility: 0.85,
};

function cloneState(state) {
  return structuredClone(state);
}

function shuffle(items, rng = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function rollDice(opts = {}) {
  if (
    Array.isArray(opts.dice) &&
    opts.dice.length === 2 &&
    Number.isInteger(opts.dice[0]) &&
    Number.isInteger(opts.dice[1]) &&
    opts.dice[0] >= 1 &&
    opts.dice[0] <= 6 &&
    opts.dice[1] >= 1 &&
    opts.dice[1] <= 6
  ) {
    return /** @type {[number, number]} */ ([opts.dice[0], opts.dice[1]]);
  }
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  return /** @type {[number, number]} */ ([
    Math.floor(rng() * 6) + 1,
    Math.floor(rng() * 6) + 1,
  ]);
}

function getNow(opts = {}) {
  return typeof opts.now === 'number' ? opts.now : Date.now();
}

function sanitizeRules(partial) {
  const src = partial && typeof partial === 'object' ? partial : {};
  const rawSec = Number(src.auctionSeconds);
  const auctionSeconds =
    Number.isFinite(rawSec) && rawSec >= 3 && rawSec <= 60
      ? Math.round(rawSec)
      : DEFAULT_RULES.auctionSeconds;
  const rawTurnSec = Number(src.turnSeconds);
  const turnSeconds =
    Number.isFinite(rawTurnSec) && rawTurnSec >= 10 && rawTurnSec <= 60
      ? Math.round(rawTurnSec)
      : DEFAULT_RULES.turnSeconds;
  const mapId = src.mapId === 'cyberpunk' ? 'cyberpunk' : 'tropical';
  return {
    freeBuild:
      src.freeBuild !== undefined
        ? Boolean(src.freeBuild)
        : DEFAULT_RULES.freeBuild,
    fastStart: Boolean(src.fastStart),
    auctionSeconds,
    turnSeconds,
    mapId,
  };
}

function getPlayer(state, playerId) {
  return state.players.find((p) => p.id === playerId) ?? null;
}

function getCurrentPlayer(state) {
  return state.players[state.currentPlayerIndex] ?? null;
}

function getActivePlayers(state) {
  return state.players.filter((p) => !p.bankrupt);
}

function findNextActiveIndex(state, fromIndex) {
  const n = state.players.length;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (fromIndex + offset) % n;
    if (!state.players[idx].bankrupt) return idx;
  }
  return -1;
}

function getOwnedTileIndices(state, playerId) {
  const result = [];
  for (const tile of TILES) {
    if (!isOwnable(tile)) continue;
    if (state.properties[tile.index]?.ownerId === playerId) {
      result.push(tile.index);
    }
  }
  return result;
}

function getActionActorId(state) {
  if (!state || state.phase === 'finished' || state.phase === 'auction') {
    return null;
  }
  if (state.phase === 'debt') {
    return state.pendingDebt?.playerId ?? null;
  }
  if (state.phase === 'card_reveal') {
    return state.pendingCard?.playerId ?? getCurrentPlayer(state)?.id ?? null;
  }
  if (state.phase === 'utility_roll') {
    return state.pendingUtility?.playerId ?? getCurrentPlayer(state)?.id ?? null;
  }
  return getCurrentPlayer(state)?.id ?? null;
}

/**
 * Refresh the active turn/action countdown timer for the current actor.
 * Only active non-bot, non-autoPlay humans get a countdown deadline.
 * @param {import('./types.d.ts').GameState} state
 * @param {number} [now]
 * @param {number} [extraGraceMs]
 */
export function refreshActionTimer(state, now = Date.now(), extraGraceMs = 0) {
  const actorId = getActionActorId(state);
  const actor = actorId ? getPlayer(state, actorId) : null;
  if (
    actor &&
    !actor.bankrupt &&
    !actor.isBot &&
    !actor.autoPlay &&
    state.phase !== 'finished' &&
    state.phase !== 'auction'
  ) {
    const durationMs =
      (state.rules?.turnSeconds || DEFAULT_RULES.turnSeconds) * 1000;
    state.actionActorId = actor.id;
    state.actionDurationMs = durationMs;
    state.actionDeadline = now + durationMs + extraGraceMs;
  } else {
    state.actionActorId = actor ? actor.id : null;
    state.actionDeadline = null;
    state.actionDurationMs = null;
  }
}

function purgeTileOffersAndTrades(state, tileIndices) {
  const tileSet = new Set(tileIndices);
  if (tileSet.size === 0) return;
  if (Array.isArray(state.saleOffers)) {
    state.saleOffers = state.saleOffers.filter((o) => !tileSet.has(o.tileIndex));
  }
  if (Array.isArray(state.trades)) {
    state.trades = state.trades.filter(
      (t) =>
        !t.offerTiles.some((idx) => tileSet.has(idx)) &&
        !t.requestTiles.some((idx) => tileSet.has(idx))
    );
  }
}

function syncSaleOffersForTile(state, tileIndex) {
  if (!Array.isArray(state.saleOffers)) return;
  const houses = state.properties[tileIndex]?.houses ?? 0;
  for (const offer of state.saleOffers) {
    if (offer.tileIndex === tileIndex) {
      offer.houses = houses;
    }
  }
}

function pruneOrphanedSaleOffers(state) {
  if (!Array.isArray(state.saleOffers)) return;
  const activeIds = new Set(getActivePlayers(state).map((p) => p.id));
  state.saleOffers = state.saleOffers.filter((offer) => {
    if (!activeIds.has(offer.sellerId)) return false;
    if (state.properties[offer.tileIndex]?.ownerId !== offer.sellerId) return false;
    if (offer.buyerId === 'all') {
      const otherActives = Array.from(activeIds).filter(
        (id) => id !== offer.sellerId
      );
      if (otherActives.length === 0) return false;
      offer.declinedBy = offer.declinedBy.filter((id) => activeIds.has(id));
      return otherActives.some((id) => !offer.declinedBy.includes(id));
    }
    return activeIds.has(offer.buyerId);
  });
}

function isPropertyActionAllowed(state, playerId, allowDebtNonTurn = false) {
  const player = getPlayer(state, playerId);
  if (!player) return { ok: false, reason: 'Không tìm thấy người chơi.' };
  if (player.bankrupt) return { ok: false, reason: 'Bạn đã phá sản.' };
  if (state.phase === 'finished') {
    return { ok: false, reason: 'Trận đấu đã kết thúc.' };
  }
  if (state.phase === 'auction') {
    return { ok: false, reason: 'Không thể thao tác khi đang đấu giá.' };
  }
  if (
    allowDebtNonTurn &&
    state.phase === 'debt' &&
    state.pendingDebt?.playerId === playerId
  ) {
    return { ok: true };
  }
  const current = getCurrentPlayer(state);
  if (!current || current.id !== playerId) {
    return { ok: false, reason: 'Chưa đến lượt của bạn.' };
  }
  if (
    state.phase !== 'pre_roll' &&
    state.phase !== 'airport_select' &&
    state.phase !== 'post_roll' &&
    state.phase !== 'buy_or_auction' &&
    state.phase !== 'debt'
  ) {
    return { ok: false, reason: 'Hãy hoàn thành hành động hiện tại trước.' };
  }
  return { ok: true };
}

function pushEvent(state, kind, text, extra = {}, now = Date.now()) {
  state.eventSeq += 1;
  const event = {
    seq: state.eventSeq,
    kind,
    text,
    time: now,
    ...extra,
  };
  state.recentEvents.push(event);
  if (state.recentEvents.length > MAX_RECENT_EVENTS) {
    state.recentEvents.splice(0, state.recentEvents.length - MAX_RECENT_EVENTS);
  }
  state.logs.push({
    id: state.eventSeq,
    turn: state.turnNumber,
    kind,
    text,
    playerId: extra.playerId,
    time: now,
  });
  if (state.logs.length > MAX_LOGS) {
    state.logs.splice(0, state.logs.length - MAX_LOGS);
  }
}

function formatMoney(amount) {
  return `$${Number(amount).toLocaleString('en-US')}`;
}

function checkForWinner(state, now) {
  const active = getActivePlayers(state);
  if (active.length === 1) {
    const winner = active[0];
    state.winnerId = winner.id;
    state.phase = 'finished';
    state.auction = null;
    state.auctionQueue = null;
    state.pendingBuyTile = null;
    state.boughtTileThisTurn = null;
    state.pendingUpgradeTile = null;
    state.pendingCard = null;
    state.pendingUtility = null;
    state.pendingDebt = null;
    state.saleOffers = [];
    state.actionDeadline = null;
    state.actionDurationMs = null;
    state.actionActorId = null;
    state.canRollAgain = false;
    pushEvent(
      state,
      'win',
      `${winner.name} trở thành Tỉ Phú cuối cùng và giành chiến thắng!`,
      { playerId: winner.id },
      now
    );
    return true;
  }
  return false;
}

function advanceTurn(state, now) {
  if (checkForWinner(state, now)) return;
  const nextIdx = findNextActiveIndex(state, state.currentPlayerIndex);
  if (nextIdx === -1) return;
  state.currentPlayerIndex = nextIdx;
  state.turnNumber += 1;
  state.doublesCount = 0;
  state.canRollAgain = false;
  state.pendingBuyTile = null;
  state.boughtTileThisTurn = null;
  state.pendingUpgradeTile = null;
  state.pendingCard = null;
  state.pendingUtility = null;
  const nextPlayer = state.players[nextIdx];
  if (nextPlayer.atAirport && !nextPlayer.inJail) {
    state.phase = 'airport_select';
    pushEvent(
      state,
      'turn',
      `Đến lượt của ${nextPlayer.name} — ✈️ sẵn sàng cất cánh từ Sân Bay!`,
      { playerId: nextPlayer.id },
      now
    );
  } else {
    state.phase = 'pre_roll';
    pushEvent(
      state,
      'turn',
      `Đến lượt của ${nextPlayer.name}.`,
      { playerId: nextPlayer.id },
      now
    );
  }
}

function sendToJail(state, player, reasonText, now) {
  const from = player.position;
  player.position = JAIL_INDEX;
  player.inJail = true;
  player.jailTurns = 0;
  player.atAirport = false;
  state.doublesCount = 0;
  state.canRollAgain = false;
  state.boughtTileThisTurn = null;
  state.pendingUpgradeTile = null;
  state.nextMoveId += 1;
  state.lastMove = {
    id: state.nextMoveId,
    playerId: player.id,
    from,
    to: JAIL_INDEX,
    steps: [JAIL_INDEX],
    passedGo: false,
    reason: 'jail',
  };
  state.phase = 'post_roll';
  pushEvent(
    state,
    'jail',
    reasonText,
    { playerId: player.id, tileIndex: JAIL_INDEX },
    now
  );
}

function recordForwardMove(state, player, to, collectGo, reason, now) {
  const from = player.position;
  const distance = (to - from + BOARD_SIZE) % BOARD_SIZE || (to === from && collectGo ? BOARD_SIZE : 0);
  const steps = [];
  for (let i = 1; i <= distance; i++) {
    steps.push((from + i) % BOARD_SIZE);
  }
  const passedGo = Boolean(collectGo && to <= from && (distance > 0 || to === 0));
  player.position = to;
  state.nextMoveId += 1;
  state.lastMove = {
    id: state.nextMoveId,
    playerId: player.id,
    from,
    to,
    steps,
    passedGo,
    reason,
  };
  if (passedGo) {
    player.laps = (player.laps ?? 0) + 1;
    player.cash += GO_SALARY;
    pushEvent(
      state,
      'pass_go',
      `${player.name} đi qua ô GO và nhận ${formatMoney(GO_SALARY)}!`,
      { playerId: player.id, tileIndex: 0, amount: GO_SALARY },
      now
    );
  }
  return { from, to, passedGo };
}

function returnBuildingsToBank(state, prop) {
  if (prop.houses === 5) {
    state.bankHotels += 1;
  } else if (prop.houses > 0) {
    state.bankHouses += prop.houses;
  }
  prop.houses = 0;
}

function startAuction(state, tileIndex, now, queueCtx = null) {
  const tile = TILES[tileIndex];
  const durationMs = (state.rules.auctionSeconds || 12) * 1000;
  state.pendingBuyTile = null;
  state.phase = 'auction';
  state.auction = {
    tileIndex,
    highestBid: 0,
    highestBidderId: null,
    passedIds: [],
    startedAt: now,
    endsAt: now + durationMs,
    durationMs,
  };
  if (queueCtx !== undefined && queueCtx !== null) {
    state.auctionQueue = queueCtx;
  }
  pushEvent(
    state,
    'auction_start',
    `Bắt đầu đấu giá ${tile.name} (khởi điểm $1, ${state.rules.auctionSeconds}s)!`,
    { tileIndex },
    now
  );
}

function settleAuction(state, now) {
  const auction = state.auction;
  if (!auction) return;
  const tile = TILES[auction.tileIndex];
  state.auction = null;

  if (auction.highestBidderId && auction.highestBid > 0) {
    const winner = getPlayer(state, auction.highestBidderId);
    if (winner && !winner.bankrupt) {
      const paid = Math.min(winner.cash, auction.highestBid);
      winner.cash -= paid;
      state.properties[auction.tileIndex] = {
        ownerId: winner.id,
        houses: 0,
        mortgaged: false,
      };
      if (
        !state.auctionQueue &&
        winner.id === getCurrentPlayer(state)?.id &&
        winner.position === auction.tileIndex
      ) {
        state.boughtTileThisTurn = auction.tileIndex;
      }
      pushEvent(
        state,
        'auction_win',
        `${winner.name} thắng đấu giá ${tile.name} với giá ${formatMoney(paid)}!`,
        { playerId: winner.id, tileIndex: auction.tileIndex, amount: paid },
        now
      );
    }
  } else {
    state.properties[auction.tileIndex] = {
      ownerId: null,
      houses: 0,
      mortgaged: false,
    };
    pushEvent(
      state,
      'move',
      `Không ai đặt giá cho ${tile.name}. Ngân hàng giữ lại ô này.`,
      { tileIndex: auction.tileIndex },
      now
    );
  }

  if (state.auctionQueue) {
    if (checkForWinner(state, now)) return;
    if (state.auctionQueue.tileIndices.length > 0) {
      const [nextTile, ...rest] = state.auctionQueue.tileIndices;
      state.auctionQueue.tileIndices = rest;
      startAuction(state, nextTile, now);
      return;
    }
    const { resumePhase, resumePlayerIndex, resumeCanRollAgain } =
      state.auctionQueue;
    state.auctionQueue = null;
    state.currentPlayerIndex = resumePlayerIndex;
    state.canRollAgain = resumeCanRollAgain;
    if (resumePhase === 'pre_roll') {
      state.doublesCount = 0;
      state.boughtTileThisTurn = null;
      state.turnNumber += 1;
      const nextP = state.players[resumePlayerIndex];
      if (nextP && nextP.atAirport && !nextP.inJail) {
        state.phase = 'airport_select';
        pushEvent(
          state,
          'turn',
          `Đến lượt của ${nextP.name} — ✈️ sẵn sàng cất cánh từ Sân Bay!`,
          { playerId: nextP.id },
          now
        );
      } else {
        state.phase = 'pre_roll';
        if (nextP) {
          pushEvent(
            state,
            'turn',
            `Đến lượt của ${nextP.name}.`,
            { playerId: nextP.id },
            now
          );
        }
      }
    } else {
      state.phase = resumePhase;
    }
  } else {
    state.phase = 'post_roll';
  }
  refreshActionTimer(state, now, 0);
}

function chargePlayer(state, player, amount, creditorId, reason, options = {}) {
  const {
    now = Date.now(),
    toPot = false,
    eventKind = null,
    tileIndex = undefined,
    resumePhase = 'post_roll',
    afterPay = null,
  } = options;

  if (amount <= 0) {
    state.phase = resumePhase;
    return false;
  }

  if (player.cash >= amount) {
    player.cash -= amount;
    if (creditorId) {
      const creditor = getPlayer(state, creditorId);
      if (creditor && !creditor.bankrupt) {
        creditor.cash += amount;
      }
      pushEvent(
        state,
        eventKind || 'rent',
        `${player.name} trả ${formatMoney(amount)} cho ${creditor?.name ?? 'chủ đất'} (${reason}).`,
        {
          playerId: player.id,
          targetPlayerId: creditorId,
          amount,
          ...(tileIndex !== undefined ? { tileIndex } : {}),
        },
        now
      );
    } else {
      pushEvent(
        state,
        eventKind || 'cash_loss',
        `${player.name} nộp ${formatMoney(amount)} (${reason}).`,
        {
          playerId: player.id,
          amount,
          ...(tileIndex !== undefined ? { tileIndex } : {}),
        },
        now
      );
    }
    if (afterPay?.type === 'advance_turn') {
      advanceTurn(state, now);
    } else {
      state.phase = resumePhase;
    }
    return false;
  }

  state.pendingDebt = {
    playerId: player.id,
    creditorId: creditorId ?? null,
    amount,
    reason,
    resumePhase,
    afterPay,
    toPot: Boolean(toPot),
    eventKind: eventKind || (creditorId ? 'rent' : 'cash_loss'),
    tileIndex,
  };
  state.phase = 'debt';
  pushEvent(
    state,
    'cash_loss',
    `${player.name} cần xoay thêm ${formatMoney(amount - player.cash)} để trả ${formatMoney(amount)} (${reason}).`,
    { playerId: player.id, targetPlayerId: creditorId ?? undefined, amount },
    now
  );
  return true;
}

function drawCard(state, player, deck, now) {
  const deckArr = deck === 'chance' ? state.chanceDeck : state.communityDeck;
  if (deckArr.length === 0) {
    state.phase = 'post_roll';
    return;
  }
  const cardId = deckArr.shift();
  const card = CARDS_BY_ID[cardId];
  if (!card) {
    state.phase = 'post_roll';
    return;
  }
  // Keep Get Out of Jail Free removed from the deck while held by a player
  if (card.effect.type !== 'jailFree') {
    deckArr.push(cardId);
  }
  state.pendingCard = {
    playerId: player.id,
    card,
  };
  state.phase = 'card_reveal';
  const deckLabel = deck === 'chance' ? 'Cơ Hội' : 'Khí Vận';
  pushEvent(
    state,
    'card',
    `${player.name} rút thẻ ${deckLabel}: "${card.title}".`,
    { playerId: player.id, cardId: card.id, tileIndex: player.position },
    now
  );
}

function resolveLanding(state, player, tileIndex, opts = {}) {
  const now = opts.now ?? Date.now();
  const tile = TILES[tileIndex];
  const diceTotal =
    typeof opts.diceTotal === 'number'
      ? opts.diceTotal
      : state.dice
        ? state.dice[0] + state.dice[1]
        : 0;
  const rentMultiplier = opts.rentMultiplier ?? 1;
  const cardUtilityRoll = Boolean(opts.cardUtilityRoll);

  switch (tile.type) {
    case 'go':
      pushEvent(
        state,
        'move',
        `${player.name} dừng tại ô GO.`,
        { playerId: player.id, tileIndex },
        now
      );
      state.phase = 'post_roll';
      return;

    case 'jail':
      pushEvent(
        state,
        'move',
        `${player.name} ghé thăm Nhà Tù.`,
        { playerId: player.id, tileIndex },
        now
      );
      state.phase = 'post_roll';
      return;

    case 'airport':
      player.atAirport = true;
      state.canRollAgain = false;
      state.doublesCount = 0;
      pushEvent(
        state,
        'airport_ready',
        `${player.name} đã đến Sân Bay! Lượt sau được bay tới bất kỳ đâu!`,
        { playerId: player.id, tileIndex },
        now
      );
      state.phase = 'post_roll';
      return;

    case 'festival': {
      const owned = getOwnedTileIndices(state, player.id);
      if (owned.length > 0) {
        state.phase = 'festival_select';
        pushEvent(
          state,
          'move',
          `${player.name} đến Tổ Chức Giải Đấu! Hãy chọn 1 ô đất để nhân tiền thuê.`,
          { playerId: player.id, tileIndex },
          now
        );
      } else {
        pushEvent(
          state,
          'move',
          `${player.name} đến Tổ Chức Giải Đấu nhưng chưa có ô đất nào!`,
          { playerId: player.id, tileIndex },
          now
        );
        state.phase = 'post_roll';
      }
      return;
    }

    case 'tax':
      chargePlayer(
        state,
        player,
        tile.taxAmount ?? 0,
        null,
        tile.viLabel || tile.name,
        {
          now,
          toPot: false,
          eventKind: 'tax',
          tileIndex,
          resumePhase: 'post_roll',
        }
      );
      return;

    case 'chance':
      drawCard(state, player, 'chance', now);
      return;

    case 'community':
      drawCard(state, player, 'community', now);
      return;

    case 'property':
    case 'railroad':
    case 'utility': {
      const prop = state.properties[tileIndex];
      if (!prop || !prop.ownerId) {
        state.pendingBuyTile = tileIndex;
        state.phase = 'buy_or_auction';
        pushEvent(
          state,
          'move',
          `${player.name} đến ${tile.name} (chưa có chủ, giá ${formatMoney(tile.price)}).`,
          { playerId: player.id, tileIndex },
          now
        );
        return;
      }
      if (prop.ownerId === player.id) {
        if (tile.type === 'property' && prop.houses < 5) {
          if ((player.laps ?? 0) >= 1) {
            state.pendingUpgradeTile = tileIndex;
            state.phase = 'upgrade_prompt';
            pushEvent(
              state,
              'move',
              `${player.name} ghé thăm ${tile.name} — có thể nâng cấp nhà ngay!`,
              { playerId: player.id, tileIndex },
              now
            );
            return;
          }
          pushEvent(
            state,
            'move',
            `${player.name} ghé ${tile.name} (cần qua vòng 1 qua ô GO mới được nâng cấp nhà).`,
            { playerId: player.id, tileIndex },
            now
          );
          state.phase = 'post_roll';
          return;
        }
        pushEvent(
          state,
          'move',
          `${player.name} ghé thăm tài sản của mình: ${tile.name}.`,
          { playerId: player.id, tileIndex },
          now
        );
        state.phase = 'post_roll';
        return;
      }
      const owner = getPlayer(state, prop.ownerId);
      if (!owner || owner.bankrupt) {
        state.phase = 'post_roll';
        return;
      }
      if (tile.type === 'utility' && cardUtilityRoll) {
        state.pendingUtility = {
          playerId: player.id,
          tileIndex,
          ownerId: owner.id,
          multiplier: 10,
        };
        state.phase = 'utility_roll';
        pushEvent(
          state,
          'move',
          `${player.name} đến ${tile.name} của ${owner.name}. Tung xúc xắc để trả 10× tổng điểm!`,
          { playerId: player.id, tileIndex },
          now
        );
        return;
      }
      const effectiveDice =
        tile.type === 'utility' ? (diceTotal > 0 ? diceTotal : 7) : diceTotal;
      const rent = calculateRent(state, tileIndex, effectiveDice, rentMultiplier);
      const festivalMult =
        state.festival?.tileIndex === tileIndex ? state.festival.multiplier : 1;
      const label =
        festivalMult > 1 && rentMultiplier > 1
          ? `thuê ${tile.name} (×${rentMultiplier} • 🏆×${festivalMult})`
          : festivalMult > 1
            ? `thuê ${tile.name} (🏆 Giải Đấu ×${festivalMult})`
            : rentMultiplier > 1
              ? `thuê ${tile.name} (×${rentMultiplier})`
              : `thuê ${tile.name}`;
      chargePlayer(state, player, rent, owner.id, label, {
        now,
        eventKind: 'rent',
        tileIndex,
        resumePhase: 'post_roll',
      });
      return;
    }

    default:
      state.phase = 'post_roll';
  }
}

function findNearestOfType(from, targetType) {
  for (let step = 1; step <= BOARD_SIZE; step++) {
    const idx = (from + step) % BOARD_SIZE;
    if (TILES[idx].type === targetType) return idx;
  }
  return from;
}

function executeCardEffect(state, player, card, now) {
  const { effect } = card;
  switch (effect.type) {
    case 'cash':
      if (effect.amount >= 0) {
        player.cash += effect.amount;
        pushEvent(
          state,
          'cash_gain',
          `${player.name} nhận ${formatMoney(effect.amount)} (${card.title}).`,
          { playerId: player.id, amount: effect.amount },
          now
        );
        state.phase = 'post_roll';
      } else {
        chargePlayer(state, player, -effect.amount, null, card.title, {
          now,
          toPot: true,
          eventKind: 'cash_loss',
          resumePhase: 'post_roll',
        });
      }
      return;

    case 'jailFree':
      player.jailCards.push(card.deck);
      pushEvent(
        state,
        'jail_card_gain',
        `🎟️ ${player.name} nhận 1 Thẻ Miễn Tù (đang có ${player.jailCards.length} thẻ)!`,
        { playerId: player.id, amount: 1 },
        now
      );
      state.phase = 'post_roll';
      return;

    case 'goToJail':
      sendToJail(
        state,
        player,
        `${player.name} rút thẻ Đi Vào Tù và bị đưa thẳng vào Tù!`,
        now
      );
      return;

    case 'advanceTo':
      recordForwardMove(
        state,
        player,
        effect.target,
        Boolean(effect.collectGo),
        'card',
        now
      );
      resolveLanding(state, player, effect.target, { now });
      return;

    case 'moveRelative': {
      const from = player.position;
      const count = Math.abs(effect.delta);
      const dir = effect.delta < 0 ? -1 : 1;
      const steps = [];
      for (let i = 1; i <= count; i++) {
        steps.push((from + dir * i + BOARD_SIZE) % BOARD_SIZE);
      }
      const to = steps[steps.length - 1] ?? from;
      player.position = to;
      state.nextMoveId += 1;
      state.lastMove = {
        id: state.nextMoveId,
        playerId: player.id,
        from,
        to,
        steps,
        passedGo: false,
        reason: dir < 0 ? 'back' : 'card',
      };
      resolveLanding(state, player, to, { now });
      return;
    }

    case 'advanceNearest': {
      const target = findNearestOfType(player.position, effect.targetType);
      recordForwardMove(state, player, target, true, 'card', now);
      if (effect.targetType === 'railroad') {
        resolveLanding(state, player, target, {
          now,
          rentMultiplier: effect.multiplier ?? 2,
        });
      } else if (effect.targetType === 'utility') {
        resolveLanding(state, player, target, {
          now,
          cardUtilityRoll: true,
        });
      } else {
        resolveLanding(state, player, target, { now });
      }
      return;
    }

    case 'repairs': {
      let houses = 0;
      let hotels = 0;
      for (const idx of getOwnedTileIndices(state, player.id)) {
        const h = state.properties[idx]?.houses ?? 0;
        if (h === 5) hotels += 1;
        else if (h > 0) houses += h;
      }
      const total = houses * effect.perHouse + hotels * effect.perHotel;
      if (total === 0) {
        pushEvent(
          state,
          'move',
          `${player.name} chưa có nhà hay khách sạn nên không tốn phí sửa chữa.`,
          { playerId: player.id },
          now
        );
        state.phase = 'post_roll';
        return;
      }
      chargePlayer(
        state,
        player,
        total,
        null,
        `${card.title} (${houses} nhà, ${hotels} KS)`,
        { now, toPot: true, eventKind: 'cash_loss', resumePhase: 'post_roll' }
      );
      return;
    }

    case 'payEach': {
      const others = getActivePlayers(state).filter((p) => p.id !== player.id);
      const total = others.length * effect.amount;
      if (total === 0) {
        state.phase = 'post_roll';
        return;
      }
      if (player.cash >= total) {
        player.cash -= total;
        for (const other of others) {
          other.cash += effect.amount;
          pushEvent(
            state,
            'cash_gain',
            `${other.name} nhận ${formatMoney(effect.amount)} từ ${player.name} (${card.title}).`,
            {
              playerId: other.id,
              targetPlayerId: player.id,
              amount: effect.amount,
            },
            now
          );
        }
        pushEvent(
          state,
          'cash_loss',
          `${player.name} chia tổng cộng ${formatMoney(total)} cho ${others.length} người chơi.`,
          { playerId: player.id, amount: total },
          now
        );
        state.phase = 'post_roll';
      } else {
        state.pendingDebt = {
          playerId: player.id,
          creditorId: null,
          amount: total,
          reason: `${card.title} (${formatMoney(effect.amount)} × ${others.length})`,
          resumePhase: 'post_roll',
          afterPay: {
            type: 'pay_each',
            targets: others.map((o) => o.id),
            perPlayer: effect.amount,
          },
          toPot: false,
          eventKind: 'cash_loss',
        };
        state.phase = 'debt';
        pushEvent(
          state,
          'cash_loss',
          `${player.name} cần xoay thêm ${formatMoney(total - player.cash)} để trả ${formatMoney(total)} (${card.title}).`,
          { playerId: player.id, amount: total },
          now
        );
      }
      return;
    }

    case 'collectEach': {
      const others = getActivePlayers(state).filter((p) => p.id !== player.id);
      let collected = 0;
      for (const other of others) {
        const paid = Math.min(other.cash, effect.amount);
        if (paid > 0) {
          other.cash -= paid;
          player.cash += paid;
          collected += paid;
          pushEvent(
            state,
            'cash_loss',
            `${other.name} mừng ${player.name} ${formatMoney(paid)} (${card.title}).`,
            { playerId: other.id, targetPlayerId: player.id, amount: paid },
            now
          );
        }
      }
      pushEvent(
        state,
        'cash_gain',
        `${player.name} nhận tổng cộng ${formatMoney(collected)} (${card.title}).`,
        { playerId: player.id, amount: collected },
        now
      );
      state.phase = 'post_roll';
      return;
    }

    default:
      state.phase = 'post_roll';
  }
}

function validateTradeTerms(state, fromId, toId, terms) {
  const from = getPlayer(state, fromId);
  const to = getPlayer(state, toId);
  if (!from || !to) return { ok: false, error: 'Người chơi không tồn tại.' };
  if (from.bankrupt || to.bankrupt) {
    return { ok: false, error: 'Không thể giao dịch với người chơi đã phá sản.' };
  }
  if (fromId === toId) {
    return { ok: false, error: 'Không thể tự giao dịch với chính mình.' };
  }

  const offerCash = Math.floor(Number(terms.offerCash) || 0);
  const requestCash = Math.floor(Number(terms.requestCash) || 0);
  const offerJailCards = Math.floor(Number(terms.offerJailCards) || 0);
  const requestJailCards = Math.floor(Number(terms.requestJailCards) || 0);
  const offerTiles = Array.from(
    new Set((Array.isArray(terms.offerTiles) ? terms.offerTiles : []).map(Number))
  );
  const requestTiles = Array.from(
    new Set(
      (Array.isArray(terms.requestTiles) ? terms.requestTiles : []).map(Number)
    )
  );

  if (
    offerCash < 0 ||
    requestCash < 0 ||
    offerJailCards < 0 ||
    requestJailCards < 0
  ) {
    return { ok: false, error: 'Giá trị giao dịch không hợp lệ.' };
  }
  if (
    offerCash === 0 &&
    requestCash === 0 &&
    offerTiles.length === 0 &&
    requestTiles.length === 0 &&
    offerJailCards === 0 &&
    requestJailCards === 0
  ) {
    return { ok: false, error: 'Vui lòng chọn ít nhất một tài sản hoặc số tiền.' };
  }
  if (offerCash > from.cash) {
    return { ok: false, error: `${from.name} không đủ tiền mặt để giao dịch.` };
  }
  if (requestCash > to.cash) {
    return { ok: false, error: `${to.name} không đủ tiền mặt để giao dịch.` };
  }
  if (offerJailCards > from.jailCards.length) {
    return { ok: false, error: `${from.name} không đủ thẻ Ra Tù Miễn Phí.` };
  }
  if (requestJailCards > to.jailCards.length) {
    return { ok: false, error: `${to.name} không đủ thẻ Ra Tù Miễn Phí.` };
  }

  for (const idx of offerTiles) {
    const tile = TILES[idx];
    const prop = state.properties[idx];
    if (!tile || !isOwnable(tile) || prop?.ownerId !== fromId) {
      return { ok: false, error: `${from.name} không sở hữu ô này.` };
    }
    if (tile.type === 'property' && (prop.houses ?? 0) > 0) {
      return {
        ok: false,
        error: `Ô ${tile.name} đang có nhà — hãy bán nhà hoặc dùng tính năng Rao bán cho người chơi khác.`,
      };
    }
  }
  for (const idx of requestTiles) {
    const tile = TILES[idx];
    const prop = state.properties[idx];
    if (!tile || !isOwnable(tile) || prop?.ownerId !== toId) {
      return { ok: false, error: `${to.name} không sở hữu ô này.` };
    }
    if (tile.type === 'property' && (prop.houses ?? 0) > 0) {
      return {
        ok: false,
        error: `Ô ${tile.name} đang có nhà — hãy bán nhà hoặc dùng tính năng Rao bán cho người chơi khác.`,
      };
    }
  }

  return {
    ok: true,
    normalized: {
      offerCash,
      offerTiles,
      offerJailCards,
      requestCash,
      requestTiles,
      requestJailCards,
    },
  };
}

function handleBankruptcy(state, player, debt, now) {
  const creditor = debt.creditorId ? getPlayer(state, debt.creditorId) : null;
  const wasCurrentPlayer =
    getCurrentPlayer(state)?.id === player.id ||
    debt.afterPay?.type === 'advance_turn';

  player.bankrupt = true;
  player.atAirport = false;
  player.autoPlay = false;
  state.eliminationOrder.push(player.id);
  state.pendingDebt = null;
  state.pendingUpgradeTile = null;
  state.trades = state.trades.filter(
    (t) => t.fromId !== player.id && t.toId !== player.id
  );

  const ownedIndices = getOwnedTileIndices(state, player.id);
  purgeTileOffersAndTrades(state, ownedIndices);

  if (creditor && !creditor.bankrupt) {
    // Sell all houses/hotels back to the bank at 50% first
    let buildingProceeds = 0;
    for (const idx of ownedIndices) {
      const prop = state.properties[idx];
      const tile = TILES[idx];
      if (prop.houses > 0 && tile.houseCost) {
        buildingProceeds += Math.floor((prop.houses * tile.houseCost) / 2);
        returnBuildingsToBank(state, prop);
      }
    }
    const transferredCash = player.cash + buildingProceeds;
    player.cash = 0;
    creditor.cash += transferredCash;

    const transferredJailCards = player.jailCards.length;
    if (transferredJailCards > 0) {
      creditor.jailCards.push(...player.jailCards);
      player.jailCards = [];
    }

    for (const idx of ownedIndices) {
      const prop = state.properties[idx];
      prop.ownerId = creditor.id;
      prop.mortgaged = false;
      if (state.festival && state.festival.tileIndex === idx) {
        state.festival.hostPlayerId = creditor.id;
      }
    }
    pruneOrphanedSaleOffers(state);

    pushEvent(
      state,
      'bankrupt',
      `${player.name} phá sản trước ${creditor.name}! Chuyển ${formatMoney(transferredCash)} và ${ownedIndices.length} tài sản.`,
      {
        playerId: player.id,
        targetPlayerId: creditor.id,
        amount: transferredCash,
      },
      now
    );

    if (checkForWinner(state, now)) return;

    if (wasCurrentPlayer) {
      advanceTurn(state, now);
    } else {
      state.phase = 'post_roll';
    }
    return;
  }

  // Bankrupt to Bank
  for (const deck of player.jailCards) {
    const deckArr = deck === 'chance' ? state.chanceDeck : state.communityDeck;
    deckArr.push(deck === 'chance' ? 'chance_jail_free' : 'community_jail_free');
  }
  player.jailCards = [];
  player.cash = 0;

  for (const idx of ownedIndices) {
    const prop = state.properties[idx];
    returnBuildingsToBank(state, prop);
    prop.ownerId = null;
    prop.mortgaged = false;
    if (state.festival && state.festival.tileIndex === idx) {
      state.festival = null;
    }
  }
  pruneOrphanedSaleOffers(state);

  pushEvent(
    state,
    'bankrupt',
    `${player.name} tuyên bố phá sản trước Ngân hàng!`,
    { playerId: player.id },
    now
  );

  if (checkForWinner(state, now)) return;

  const nextIdx = findNextActiveIndex(state, state.currentPlayerIndex);
  if (ownedIndices.length > 0) {
    const [firstTile, ...restTiles] = ownedIndices;
    startAuction(state, firstTile, now, {
      tileIndices: restTiles,
      resumePhase: wasCurrentPlayer ? 'pre_roll' : 'post_roll',
      resumePlayerIndex: wasCurrentPlayer ? nextIdx : state.currentPlayerIndex,
      resumeCanRollAgain: wasCurrentPlayer ? false : state.canRollAgain,
    });
  } else if (wasCurrentPlayer) {
    advanceTurn(state, now);
  } else {
    state.phase = 'post_roll';
  }
}

/**
 * Create a brand-new Monopoly Classic C1009 game state from lobby players.
 * @param {import('./types.d.ts').LobbyPlayer[]} lobbyPlayers
 * @param {Partial<import('./types.d.ts').GameRules>} [rules]
 * @param {{ rng?: () => number; now?: number; shuffleDecks?: boolean }} [opts]
 * @returns {import('./types.d.ts').GameState}
 */
export function createInitialGameState(lobbyPlayers, rules = {}, opts = {}) {
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const now = getNow(opts);
  const shuffleDecks = opts.shuffleDecks !== false;
  const cleanRules = sanitizeRules(rules);

  const players = lobbyPlayers.map((lp) => ({
    id: lp.id,
    name: lp.name,
    avatar: sanitizeAvatar(lp.avatar),
    isBot: Boolean(lp.isBot),
    connected: lp.connected !== false,
    cash: STARTING_CASH,
    position: 0,
    laps: 0,
    inJail: false,
    jailTurns: 0,
    jailCards: [],
    bankrupt: false,
    atAirport: false,
    autoPlay: false,
  }));

  /** @type {Record<number, import('./types.d.ts').PropertyState>} */
  const properties = {};
  for (const tile of TILES) {
    if (isOwnable(tile)) {
      properties[tile.index] = {
        ownerId: null,
        houses: 0,
        mortgaged: false,
      };
    }
  }

  const chanceIds = CHANCE_CARDS.map((c) => c.id);
  const communityIds = COMMUNITY_CARDS.map((c) => c.id);

  /** @type {import('./types.d.ts').GameState} */
  const state = {
    phase: 'pre_roll',
    turnNumber: 1,
    currentPlayerIndex: 0,
    rules: cleanRules,
    players,
    properties,
    bankHouses: BANK_HOUSES,
    bankHotels: BANK_HOTELS,
    freeParkingPot: 0,
    chanceDeck: shuffleDecks ? shuffle(chanceIds, rng) : chanceIds,
    communityDeck: shuffleDecks ? shuffle(communityIds, rng) : communityIds,
    dice: null,
    doublesCount: 0,
    canRollAgain: false,
    lastMove: null,
    pendingBuyTile: null,
    boughtTileThisTurn: null,
    pendingUpgradeTile: null,
    pendingCard: null,
    pendingUtility: null,
    festival: null,
    festivalHostCount: 0,
    auction: null,
    auctionQueue: null,
    pendingDebt: null,
    trades: [],
    nextTradeId: 1,
    saleOffers: [],
    nextSaleOfferId: 1,
    nextMoveId: 1,
    actionDeadline: null,
    actionDurationMs: null,
    actionActorId: null,
    winnerId: null,
    eliminationOrder: [],
    logs: [],
    recentEvents: [],
    eventSeq: 0,
  };

  if (cleanRules.fastStart) {
    const pool = shuffle(
      TILES.filter((t) => isOwnable(t)).map((t) => t.index),
      rng
    );
    for (let round = 0; round < 2; round++) {
      for (const player of state.players) {
        let pickIdx = pool.findIndex((tileIdx) => {
          const tile = TILES[tileIdx];
          if (!tile.group) return true;
          const group = getGroupTiles(tile.group);
          const alreadyOwned = group.filter(
            (gIdx) => state.properties[gIdx].ownerId === player.id
          ).length;
          return alreadyOwned < group.length - 1;
        });
        if (pickIdx === -1) pickIdx = 0;
        if (pool.length === 0) break;
        const [tileIdx] = pool.splice(pickIdx, 1);
        state.properties[tileIdx].ownerId = player.id;
      }
    }
    pushEvent(
      state,
      'move',
      'Khởi đầu nhanh: mỗi người chơi được tặng 2 ô ngẫu nhiên!',
      {},
      now
    );
  }

  if (players[0]) {
    pushEvent(
      state,
      'turn',
      `Trận đấu bắt đầu! Đến lượt của ${players[0].name}.`,
      { playerId: players[0].id },
      now
    );
  }

  refreshActionTimer(state, now, 0);
  return state;
}

/**
 * Check whether a player owns every tile in a group.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} group
 * @returns {boolean}
 */
export function hasFullGroup(state, playerId, group) {
  const tiles = getGroupTiles(group);
  if (tiles.length === 0) return false;
  return tiles.every((idx) => state.properties[idx]?.ownerId === playerId);
}

/**
 * Calculate official Hasbro rent for an owned tile (including full-set 2× & active Festival multiplier).
 * @param {import('./types.d.ts').GameState} state
 * @param {number} tileIndex
 * @param {number} [diceTotal]
 * @param {number} [multiplier]
 * @returns {number}
 */
export function calculateRent(state, tileIndex, diceTotal = 0, multiplier = 1) {
  const tile = TILES[tileIndex];
  const prop = state.properties[tileIndex];
  if (!tile || !prop || !prop.ownerId) return 0;

  const festivalMult =
    state.festival && state.festival.tileIndex === tileIndex
      ? state.festival.multiplier
      : 1;

  if (tile.type === 'railroad') {
    const ownedCount = GROUP_TILES.railroad.filter(
      (idx) => state.properties[idx]?.ownerId === prop.ownerId
    ).length;
    const base = RAILROAD_RENTS[Math.max(0, Math.min(3, ownedCount - 1))] ?? 0;
    return base * multiplier * festivalMult;
  }

  if (tile.type === 'utility') {
    if (multiplier === 10) {
      return diceTotal * 10 * festivalMult;
    }
    const ownedCount = GROUP_TILES.utility.filter(
      (idx) => state.properties[idx]?.ownerId === prop.ownerId
    ).length;
    const factor =
      UTILITY_MULTIPLIERS[Math.max(0, Math.min(1, ownedCount - 1))] ?? 4;
    return diceTotal * factor * multiplier * festivalMult;
  }

  if (tile.type === 'property' && Array.isArray(tile.rents)) {
    if (prop.houses > 0) {
      return (tile.rents[Math.min(5, prop.houses)] ?? 0) * multiplier * festivalMult;
    }
    const base = tile.rents[0] ?? 0;
    const doubled = hasFullGroup(state, prop.ownerId, tile.group) ? base * 2 : base;
    return doubled * multiplier * festivalMult;
  }

  return 0;
}

/**
 * Current effective live rent for UI & 3D badges (includes full-set 2× and active Festival multiplier).
 * For utilities, defaults to average dice roll (7) when diceTotal is omitted.
 * @param {import('./types.d.ts').GameState} state
 * @param {number} tileIndex
 * @param {number} [diceTotal]
 * @returns {number}
 */
export function getEffectiveRent(state, tileIndex, diceTotal = 7) {
  return calculateRent(state, tileIndex, diceTotal, 1);
}

/**
 * Check whether a player may build one house (or upgrade to hotel) on a tile.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {number} tileIndex
 * @returns {import('./types.d.ts').RuleCheck}
 */
export function canBuildOn(state, playerId, tileIndex) {
  if (state.phase === 'debt') {
    return {
      ok: false,
      reason: 'Hãy thanh toán khoản nợ trước khi nâng cấp nhà.',
    };
  }
  const isUpgradePromptMatch =
    state.phase === 'upgrade_prompt' &&
    state.pendingUpgradeTile === tileIndex &&
    getCurrentPlayer(state)?.id === playerId;
  if (!isUpgradePromptMatch) {
    const gate = isPropertyActionAllowed(state, playerId, false);
    if (!gate.ok) return gate;
  }

  const tile = TILES[tileIndex];
  const prop = state.properties[tileIndex];
  const player = getPlayer(state, playerId);
  if (!tile || tile.type !== 'property' || !prop || !player) {
    return { ok: false, reason: 'Ô này không thể xây nhà.' };
  }
  if (prop.ownerId !== playerId) {
    return { ok: false, reason: 'Bạn không sở hữu ô này.' };
  }
  if (prop.houses >= 5) {
    return { ok: false, reason: 'Ô này đã đạt tối đa (1 khách sạn).' };
  }
  if ((player.laps ?? 0) < 1) {
    return {
      ok: false,
      reason: 'Cần đi qua vòng đầu tiên (qua ô GO) mới được nâng cấp nhà.',
    };
  }
  if (player.position !== tileIndex) {
    return {
      ok: false,
      reason: 'Phải đi vào đúng ô đất này mới được nâng cấp nhà.',
    };
  }
  if (state.boughtTileThisTurn === tileIndex) {
    return {
      ok: false,
      reason: 'Bạn vừa mua ô này — hãy quay lại ở lượt sau để nâng cấp nhà.',
    };
  }
  const isHotel = prop.houses === 4;
  if (isHotel) {
    if (state.bankHotels < 1) {
      return { ok: false, reason: 'Ngân hàng đã hết khách sạn (tối đa 12).' };
    }
  } else if (state.bankHouses < 1) {
    return { ok: false, reason: 'Ngân hàng đã hết nhà (tối đa 32).' };
  }
  const cost = tile.houseCost ?? 0;
  if (player.cash < cost) {
    return { ok: false, reason: `Cần ${formatMoney(cost)} để xây.` };
  }
  return {
    ok: true,
    cost,
  };
}

/**
 * Check whether a player may sell one house (or downgrade hotel) on a tile.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {number} tileIndex
 * @returns {import('./types.d.ts').RuleCheck}
 */
export function canSellOn(state, playerId, tileIndex) {
  const gate = isPropertyActionAllowed(state, playerId, true);
  if (!gate.ok) return gate;

  const tile = TILES[tileIndex];
  const prop = state.properties[tileIndex];
  if (!tile || tile.type !== 'property' || !prop) {
    return { ok: false, reason: 'Ô này không có nhà để bán.' };
  }
  if (prop.ownerId !== playerId) {
    return { ok: false, reason: 'Bạn không sở hữu ô này.' };
  }
  if (prop.houses <= 0) {
    return { ok: false, reason: 'Ô này chưa có nhà nào.' };
  }
  if (prop.houses === 5 && state.bankHouses < 4) {
    return {
      ok: false,
      reason: 'Ngân hàng không đủ 4 nhà để đổi từ khách sạn.',
    };
  }
  const refund = Math.floor((tile.houseCost ?? 0) / 2);
  return { ok: true, refund };
}

/**
 * Cash received when selling a property (and any built houses/hotel on it) back to the Bank (50%).
 * @param {import('./types.d.ts').GameState} state
 * @param {number} tileIndex
 * @returns {number}
 */
export function getPropertyBankSellValue(state, tileIndex) {
  const tile = TILES[tileIndex];
  const prop = state.properties[tileIndex];
  if (!tile || !isOwnable(tile) || !prop) return 0;
  const landRefund = Math.floor((tile.price || 0) / 2);
  const buildRefund =
    prop.houses > 0 && tile.houseCost
      ? Math.floor((prop.houses * tile.houseCost) / 2)
      : 0;
  return landRefund + buildRefund;
}

/**
 * Check whether a player may sell a property (plus its houses/hotel) directly back to the Bank.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {number} tileIndex
 * @returns {import('./types.d.ts').RuleCheck}
 */
export function canSellPropertyToBank(state, playerId, tileIndex) {
  const gate = isPropertyActionAllowed(state, playerId, true);
  if (!gate.ok) return gate;

  const tile = TILES[tileIndex];
  const prop = state.properties[tileIndex];
  if (!tile || !isOwnable(tile) || !prop) {
    return { ok: false, reason: 'Ô này không thể bán cho Ngân hàng.' };
  }
  if (prop.ownerId !== playerId) {
    return { ok: false, reason: 'Bạn không sở hữu ô này.' };
  }
  const refund = getPropertyBankSellValue(state, tileIndex);
  return { ok: true, refund };
}

/**
 * @deprecated Mortgage is disabled in this ruleset.
 * @returns {import('./types.d.ts').RuleCheck}
 */
export function canMortgage() {
  return {
    ok: false,
    reason: 'Chế độ này không dùng thế chấp — hãy bán nhà hoặc rao bán cho người chơi khác.',
  };
}

/**
 * @deprecated Mortgage is disabled in this ruleset.
 * @returns {import('./types.d.ts').RuleCheck}
 */
export function canUnmortgage() {
  return {
    ok: false,
    reason: 'Chế độ này không dùng thế chấp — hãy bán nhà hoặc rao bán cho người chơi khác.',
  };
}

/**
 * Total net worth (cash + printed price of owned tiles + building cost).
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @returns {number}
 */
export function getNetWorth(state, playerId) {
  const player = getPlayer(state, playerId);
  if (!player || player.bankrupt) return 0;
  let total = player.cash;
  for (const idx of getOwnedTileIndices(state, playerId)) {
    const tile = TILES[idx];
    const prop = state.properties[idx];
    total += tile.price ?? 0;
    if (prop.houses > 0 && tile.houseCost) {
      total += prop.houses * tile.houseCost;
    }
  }
  return total;
}

/**
 * Maximum cash a player could raise by selling all properties and buildings to the Bank (50%).
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @returns {number}
 */
export function getMaxLiquidationValue(state, playerId) {
  const player = getPlayer(state, playerId);
  if (!player || player.bankrupt) return 0;
  let total = player.cash;
  for (const idx of getOwnedTileIndices(state, playerId)) {
    total += getPropertyBankSellValue(state, idx);
  }
  return total;
}

/**
 * Check if an active auction timer has expired and settle it.
 * @param {import('./types.d.ts').GameState} state
 * @param {number} [now]
 * @returns {{ changed: boolean; state: import('./types.d.ts').GameState }}
 */
export function tickAuction(state, now = Date.now()) {
  if (state.phase !== 'auction' || !state.auction) {
    return { changed: false, state };
  }
  if (now < state.auction.endsAt) {
    return { changed: false, state };
  }
  const next = cloneState(state);
  settleAuction(next, now);
  return { changed: true, state: next };
}

/**
 * Check if the current human turn/action countdown expired; if so, switch actor to autoPlay and take 1 step.
 * @param {import('./types.d.ts').GameState} state
 * @param {number} [now]
 * @returns {{ changed: boolean; state: import('./types.d.ts').GameState }}
 */
export function tickTurnTimer(state, now = Date.now()) {
  if (
    state.phase === 'finished' ||
    state.phase === 'auction' ||
    !state.actionDeadline ||
    now < state.actionDeadline
  ) {
    return { changed: false, state };
  }
  const next = cloneState(state);
  const actorId = next.actionActorId || getActionActorId(next);
  const actor = actorId ? getPlayer(next, actorId) : null;
  if (!actor || actor.bankrupt || actor.isBot) {
    next.actionDeadline = null;
    next.actionDurationMs = null;
    return { changed: true, state: next };
  }

  actor.autoPlay = true;
  next.actionDeadline = null;
  next.actionDurationMs = null;
  pushEvent(
    next,
    'autoplay',
    `⏱ Hết giờ! ${actor.name} chuyển sang Tự Động Chơi 🤖`,
    { playerId: actor.id },
    now
  );

  const autoAction = chooseBotAction(next, actor.id);
  if (autoAction) {
    const res = applyAction(next, actor.id, autoAction, {
      now,
      isAutoPlay: true,
    });
    if (res.ok) {
      return { changed: true, state: res.state };
    }
  }
  return { changed: true, state: next };
}

const SIDE_CHANNEL_ACTIONS = new Set([
  'PROPOSE_TRADE',
  'RESPOND_TRADE',
  'CANCEL_TRADE',
  'CREATE_SALE_OFFER',
  'BUY_SALE_OFFER',
  'DECLINE_SALE_OFFER',
  'CANCEL_SALE_OFFER',
  'SET_AUTOPLAY',
]);

/**
 * Pure state transition for all Monopoly Classic player actions.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {import('./types.d.ts').GameAction} action
 * @param {import('./types.d.ts').ActionOptions} [opts]
 * @returns {import('./types.d.ts').ActionResult}
 */
export function applyAction(state, playerId, action, opts = {}) {
  if (!action || typeof action.type !== 'string') {
    return { ok: false, error: 'Hành động không hợp lệ.', state };
  }
  if (state.phase === 'finished') {
    return { ok: false, error: 'Trận đấu đã kết thúc.', state };
  }

  const now = getNow(opts);
  const next = cloneState(state);
  const player = getPlayer(next, playerId);
  if (!player) {
    return { ok: false, error: 'Không tìm thấy người chơi.', state };
  }
  if (player.bankrupt) {
    return { ok: false, error: 'Người chơi đã phá sản.', state };
  }

  const prevMoveId = next.lastMove?.id ?? 0;
  const prevPhase = next.phase;
  const prevActorId = next.actionActorId ?? getActionActorId(next);

  const tookBackControl =
    !opts.isAutoPlay &&
    !player.isBot &&
    player.autoPlay &&
    action.type !== 'SET_AUTOPLAY';
  if (tookBackControl) {
    player.autoPlay = false;
    pushEvent(
      next,
      'autoplay',
      `🎮 ${player.name} đã lấy lại quyền điều khiển.`,
      { playerId: player.id },
      now
    );
  }

  const outcome = executeActionBody(next, player, playerId, action, opts, now);
  if (!outcome.ok) {
    return { ok: false, error: outcome.error, state };
  }

  const moved = (next.lastMove?.id ?? 0) > prevMoveId;
  const newActorId = getActionActorId(next);
  if (action.type === 'SET_AUTOPLAY') {
    if (newActorId === playerId) {
      refreshActionTimer(next, now, 0);
    }
  } else if (SIDE_CHANNEL_ACTIONS.has(action.type)) {
    if (
      (action.type === 'CREATE_SALE_OFFER' && newActorId === playerId) ||
      newActorId !== prevActorId ||
      next.phase !== prevPhase ||
      (tookBackControl && newActorId === playerId)
    ) {
      refreshActionTimer(next, now, moved ? 2400 : 0);
    }
  } else {
    refreshActionTimer(next, now, moved ? 2400 : 0);
  }

  return { ok: true, state: next };
}

function executeActionBody(next, player, playerId, action, opts, now) {
  const current = getCurrentPlayer(next);
  const isCurrent = Boolean(current && current.id === playerId);

  switch (action.type) {
    case 'SET_AUTOPLAY': {
      if (player.isBot) {
        return { ok: false, error: 'Bot luôn tự động chơi.' };
      }
      const enabled = Boolean(action.enabled);
      if (player.autoPlay !== enabled) {
        player.autoPlay = enabled;
        pushEvent(
          next,
          'autoplay',
          enabled
            ? `🤖 ${player.name} bật chế độ Tự Động Chơi.`
            : `🎮 ${player.name} đã tắt Tự Động Chơi và điều khiển lại.`,
          { playerId: player.id },
          now
        );
      }
      return { ok: true };
    }

    case 'PAY_JAIL_FINE': {
      if (!isCurrent || next.phase !== 'pre_roll') {
        return { ok: false, error: 'Chỉ có thể nộp phạt trước khi tung xúc xắc.' };
      }
      if (!player.inJail) {
        return { ok: false, error: 'Bạn không ở trong Tù.' };
      }
      if (player.cash < JAIL_FINE) {
        return {
          ok: false,
          error: `Cần ${formatMoney(JAIL_FINE)} để nộp phạt ra tù.`,
        };
      }
      player.cash -= JAIL_FINE;
      player.inJail = false;
      player.jailTurns = 0;
      pushEvent(
        next,
        'jail_free',
        `${player.name} nộp phạt ${formatMoney(JAIL_FINE)} để ra tù!`,
        { playerId: player.id, amount: JAIL_FINE },
        now
      );
      return { ok: true };
    }

    case 'USE_JAIL_CARD': {
      if (!isCurrent || next.phase !== 'pre_roll') {
        return { ok: false, error: 'Chỉ có thể dùng thẻ trước khi tung xúc xắc.' };
      }
      if (!player.inJail) {
        return { ok: false, error: 'Bạn không ở trong Tù.' };
      }
      if (player.jailCards.length === 0) {
        return { ok: false, error: 'Bạn không có Thẻ Miễn Tù.' };
      }
      const deck = player.jailCards.pop();
      if (deck === 'chance') {
        next.chanceDeck.push('chance_jail_free');
      } else {
        next.communityDeck.push('community_jail_free');
      }
      player.inJail = false;
      player.jailTurns = 0;
      pushEvent(
        next,
        'jail_free',
        `🎟️ ${player.name} dùng 1 Thẻ Miễn Tù để ra khỏi Tù (còn ${player.jailCards.length} thẻ)!`,
        { playerId: player.id, cardUsed: true, amount: 1 },
        now
      );
      return { ok: true };
    }

    case 'FLY_TO_TILE': {
      if (!isCurrent || next.phase !== 'airport_select') {
        return { ok: false, error: 'Hiện không ở lượt chọn chuyến bay tại Sân Bay.' };
      }
      const tileIndex = Number(action.tileIndex);
      if (
        !Number.isInteger(tileIndex) ||
        tileIndex < 0 ||
        tileIndex >= BOARD_SIZE ||
        tileIndex === AIRPORT_INDEX
      ) {
        return { ok: false, error: 'Điểm đến chuyến bay không hợp lệ.' };
      }
      const from = player.position;
      const tile = TILES[tileIndex];
      const passedGo = tileIndex < from;
      player.atAirport = false;
      next.doublesCount = 0;
      next.canRollAgain = false;
      next.boughtTileThisTurn = null;
      player.position = tileIndex;
      next.nextMoveId += 1;
      next.lastMove = {
        id: next.nextMoveId,
        playerId: player.id,
        from,
        to: tileIndex,
        steps: [tileIndex],
        passedGo,
        reason: 'airport',
      };
      pushEvent(
        next,
        'airport_fly',
        `${player.name} cất cánh từ Sân Bay tới ${tile.name}!`,
        { playerId: player.id, tileIndex },
        now
      );
      if (passedGo) {
        player.laps = (player.laps ?? 0) + 1;
        player.cash += GO_SALARY;
        pushEvent(
          next,
          'pass_go',
          `${player.name} bay qua ô GO và nhận ${formatMoney(GO_SALARY)}!`,
          { playerId: player.id, tileIndex: 0, amount: GO_SALARY },
          now
        );
      }
      resolveLanding(next, player, tileIndex, { now });
      return { ok: true };
    }

    case 'ROLL_DICE': {
      const canRollPre = isCurrent && next.phase === 'pre_roll';
      const canRollAirport = isCurrent && next.phase === 'airport_select';
      const canRollAgain =
        isCurrent && next.phase === 'post_roll' && next.canRollAgain;
      if (!canRollPre && !canRollAirport && !canRollAgain) {
        return { ok: false, error: 'Hiện chưa thể tung xúc xắc.' };
      }
      if (canRollAirport) {
        player.atAirport = false;
      }

      const [d1, d2] = rollDice(opts);
      const total = d1 + d2;
      const isDouble = d1 === d2;
      next.dice = [d1, d2];
      next.canRollAgain = false;
      next.boughtTileThisTurn = null;

      if (player.inJail) {
        if (isDouble) {
          player.inJail = false;
          player.jailTurns = 0;
          next.doublesCount = 0;
          next.canRollAgain = false; // Official rule: doubles out of jail does NOT grant an extra roll
          pushEvent(
            next,
            'doubles',
            `${player.name} tung được đôi ${d1}–${d2} và thoát khỏi Tù!`,
            { playerId: player.id, dice: [d1, d2], isDouble: true },
            now
          );
          const target = (player.position + total) % BOARD_SIZE;
          recordForwardMove(next, player, target, true, 'roll', now);
          resolveLanding(next, player, target, { now, diceTotal: total });
          return { ok: true };
        }

        player.jailTurns += 1;
        pushEvent(
          next,
          'roll',
          `${player.name} tung được ${d1}–${d2} (${total}) — chưa ra khỏi Tù (lần ${player.jailTurns}/${MAX_JAIL_TURNS}).`,
          { playerId: player.id, dice: [d1, d2], isDouble: false },
          now
        );

        if (player.jailTurns >= MAX_JAIL_TURNS) {
          if (player.jailCards.length > 0) {
            const deck = player.jailCards.pop();
            if (deck === 'chance') {
              next.chanceDeck.push('chance_jail_free');
            } else {
              next.communityDeck.push('community_jail_free');
            }
            player.inJail = false;
            player.jailTurns = 0;
            pushEvent(
              next,
              'jail_free',
              `🎟️ ${player.name} hết 3 lượt tù — tự dùng 1 Thẻ Miễn Tù để ra tù (còn ${player.jailCards.length} thẻ) và đi ${total} ô!`,
              { playerId: player.id, cardUsed: true, amount: 1 },
              now
            );
            const target = (player.position + total) % BOARD_SIZE;
            recordForwardMove(next, player, target, true, 'roll', now);
            resolveLanding(next, player, target, { now, diceTotal: total });
          } else if (player.cash >= JAIL_FINE) {
            player.cash -= JAIL_FINE;
            player.inJail = false;
            player.jailTurns = 0;
            pushEvent(
              next,
              'jail_free',
              `${player.name} đóng phạt bắt buộc ${formatMoney(JAIL_FINE)} sau 3 lượt và di chuyển ${total} ô.`,
              { playerId: player.id, amount: JAIL_FINE },
              now
            );
            const target = (player.position + total) % BOARD_SIZE;
            recordForwardMove(next, player, target, true, 'roll', now);
            resolveLanding(next, player, target, { now, diceTotal: total });
          } else {
            next.pendingDebt = {
              playerId: player.id,
              creditorId: null,
              amount: JAIL_FINE,
              reason: `Phạt ${formatMoney(JAIL_FINE)} ra tù (lượt thứ 3)`,
              resumePhase: 'post_roll',
              afterPay: { type: 'move_from_jail', dice: [d1, d2] },
              toPot: false,
              eventKind: 'cash_loss',
            };
            next.phase = 'debt';
            pushEvent(
              next,
              'cash_loss',
              `${player.name} thiếu ${formatMoney(JAIL_FINE - player.cash)} để đóng phạt ra tù lượt thứ 3.`,
              { playerId: player.id, amount: JAIL_FINE },
              now
            );
          }
          return { ok: true };
        }

        next.phase = 'post_roll';
        return { ok: true };
      }

      // Normal roll
      if (isDouble) {
        next.doublesCount += 1;
        if (next.doublesCount >= 3) {
          pushEvent(
            next,
            'doubles',
            `${player.name} tung đôi ${d1}–${d2} lần thứ 3 liên tiếp!`,
            { playerId: player.id, dice: [d1, d2], isDouble: true },
            now
          );
          sendToJail(
            next,
            player,
            `${player.name} bị đưa vào Tù vì tung đôi 3 lần liên tiếp!`,
            now
          );
          return { ok: true };
        }
        next.canRollAgain = true;
        pushEvent(
          next,
          'doubles',
          `${player.name} tung được ĐÔI ${d1}–${d2} (${total})! Được tung thêm lượt.`,
          { playerId: player.id, dice: [d1, d2], isDouble: true },
          now
        );
      } else {
        next.doublesCount = 0;
        next.canRollAgain = false;
        pushEvent(
          next,
          'roll',
          `${player.name} tung được ${d1}–${d2} (tổng ${total}).`,
          { playerId: player.id, dice: [d1, d2], isDouble: false },
          now
        );
      }

      const target = (player.position + total) % BOARD_SIZE;
      recordForwardMove(next, player, target, true, 'roll', now);
      resolveLanding(next, player, target, { now, diceTotal: total });
      return { ok: true };
    }

    case 'BUY_PROPERTY': {
      if (!isCurrent || next.phase !== 'buy_or_auction' || next.pendingBuyTile === null) {
        return { ok: false, error: 'Không có bất động sản nào đang chờ mua.' };
      }
      const tileIndex = next.pendingBuyTile;
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];
      if (!tile || !isOwnable(tile) || !prop || prop.ownerId) {
        return { ok: false, error: 'Ô này đã có chủ.' };
      }
      const price = tile.price ?? 0;
      if (player.cash < price) {
        return {
          ok: false,
          error: `Cần ${formatMoney(price)} để mua ${tile.name}.`,
        };
      }
      player.cash -= price;
      prop.ownerId = player.id;
      prop.houses = 0;
      prop.mortgaged = false;
      next.pendingBuyTile = null;
      next.boughtTileThisTurn = tileIndex;
      next.phase = 'post_roll';
      pushEvent(
        next,
        'buy',
        `${player.name} mua ${tile.name} với giá ${formatMoney(price)}!`,
        { playerId: player.id, tileIndex, amount: price },
        now
      );
      return { ok: true };
    }

    case 'DECLINE_PROPERTY': {
      if (!isCurrent || next.phase !== 'buy_or_auction' || next.pendingBuyTile === null) {
        return { ok: false, error: 'Không có bất động sản nào đang chờ quyết định.' };
      }
      const tileIndex = next.pendingBuyTile;
      startAuction(next, tileIndex, now, null);
      return { ok: true };
    }

    case 'UPGRADE_PROPERTY': {
      if (
        !isCurrent ||
        next.phase !== 'upgrade_prompt' ||
        next.pendingUpgradeTile === null
      ) {
        return { ok: false, error: 'Không có ô đất nào đang chờ nâng cấp.' };
      }
      const tileIndex = next.pendingUpgradeTile;
      const check = canBuildOn(next, playerId, tileIndex);
      if (!check.ok) {
        return { ok: false, error: check.reason || 'Không thể nâng cấp nhà.' };
      }
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];
      const cost = tile.houseCost ?? 0;
      const isHotel = prop.houses === 4;
      player.cash -= cost;
      if (isHotel) {
        prop.houses = 5;
        next.bankHotels -= 1;
        next.bankHouses += 4;
      } else {
        prop.houses += 1;
        next.bankHouses -= 1;
      }
      syncSaleOffersForTile(next, tileIndex);
      next.pendingUpgradeTile = null;
      next.phase = 'post_roll';
      pushEvent(
        next,
        'build',
        isHotel
          ? `${player.name} nâng cấp Khách Sạn tại ${tile.name} (${formatMoney(cost)})!`
          : `${player.name} nâng cấp nhà thứ ${prop.houses} tại ${tile.name} (${formatMoney(cost)}).`,
        { playerId: player.id, tileIndex, amount: cost },
        now
      );
      return { ok: true };
    }

    case 'SKIP_UPGRADE': {
      if (!isCurrent || next.phase !== 'upgrade_prompt') {
        return { ok: false, error: 'Không có bảng nâng cấp nào đang mở.' };
      }
      next.pendingUpgradeTile = null;
      next.phase = 'post_roll';
      return { ok: true };
    }

    case 'SELECT_FESTIVAL_TILE': {
      if (!isCurrent || next.phase !== 'festival_select') {
        return { ok: false, error: 'Hiện không ở lượt chọn ô Tổ Chức Giải Đấu.' };
      }
      const tileIndex = Number(action.tileIndex);
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];
      if (!tile || !isOwnable(tile) || !prop || prop.ownerId !== playerId) {
        return { ok: false, error: 'Bạn chỉ có thể tổ chức Giải Đấu tại ô đất mình sở hữu.' };
      }
      next.festivalHostCount += 1;
      const multiplier = Math.min(5, next.festivalHostCount + 1);
      next.festival = {
        tileIndex,
        hostPlayerId: playerId,
        multiplier,
        hostCount: next.festivalHostCount,
      };
      next.phase = 'post_roll';
      pushEvent(
        next,
        'festival',
        `🏆 ${player.name} tổ chức Giải Đấu tại ${tile.name} — Tiền thuê ×${multiplier}!`,
        { playerId: player.id, tileIndex, amount: multiplier },
        now
      );
      return { ok: true };
    }

    case 'SKIP_FESTIVAL': {
      if (!isCurrent || next.phase !== 'festival_select') {
        return { ok: false, error: 'Hiện không ở lượt chọn ô Tổ Chức Giải Đấu.' };
      }
      next.phase = 'post_roll';
      return { ok: true };
    }

    case 'PLACE_BID': {
      if (next.phase !== 'auction' || !next.auction) {
        return { ok: false, error: 'Hiện không có phiên đấu giá nào.' };
      }
      const auction = next.auction;
      if (auction.passedIds.includes(playerId)) {
        return { ok: false, error: 'Bạn đã bỏ lượt phiên đấu giá này.' };
      }
      if (auction.highestBidderId === playerId) {
        return { ok: false, error: 'Bạn đang là người trả giá cao nhất.' };
      }
      const amount = Math.floor(Number(action.amount));
      const minBid = Math.max(1, auction.highestBid + 1);
      if (!Number.isFinite(amount) || amount < minBid) {
        return {
          ok: false,
          error: `Giá đặt tối thiểu là ${formatMoney(minBid)}.`,
        };
      }
      if (amount > player.cash) {
        return { ok: false, error: 'Bạn không đủ tiền mặt cho mức giá này.' };
      }
      auction.highestBid = amount;
      auction.highestBidderId = playerId;
      auction.endsAt = now + auction.durationMs;
      const tile = TILES[auction.tileIndex];
      pushEvent(
        next,
        'bid',
        `${player.name} đặt giá ${formatMoney(amount)} cho ${tile.name}!`,
        { playerId: player.id, tileIndex: auction.tileIndex, amount },
        now
      );

      const remaining = getActivePlayers(next).filter(
        (p) => p.id !== playerId && !auction.passedIds.includes(p.id)
      );
      if (remaining.length === 0) {
        settleAuction(next, now);
      }
      return { ok: true };
    }

    case 'PASS_AUCTION': {
      if (next.phase !== 'auction' || !next.auction) {
        return { ok: false, error: 'Hiện không có phiên đấu giá nào.' };
      }
      const auction = next.auction;
      if (auction.highestBidderId === playerId) {
        return {
          ok: false,
          error: 'Bạn đang dẫn đầu đấu giá nên không thể bỏ lượt.',
        };
      }
      if (auction.passedIds.includes(playerId)) {
        return { ok: false, error: 'Bạn đã bỏ lượt rồi.' };
      }
      auction.passedIds.push(playerId);

      const active = getActivePlayers(next);
      if (
        auction.highestBidderId === null &&
        active.every((p) => auction.passedIds.includes(p.id))
      ) {
        settleAuction(next, now);
      } else if (
        auction.highestBidderId !== null &&
        active.every(
          (p) =>
            p.id === auction.highestBidderId || auction.passedIds.includes(p.id)
        )
      ) {
        settleAuction(next, now);
      }
      return { ok: true };
    }

    case 'ACK_CARD': {
      if (next.phase !== 'card_reveal' || !next.pendingCard) {
        return { ok: false, error: 'Không có thẻ nào đang chờ xác nhận.' };
      }
      if (next.pendingCard.playerId !== playerId) {
        return { ok: false, error: 'Chỉ người rút thẻ mới có thể tiếp tục.' };
      }
      const { card } = next.pendingCard;
      next.pendingCard = null;
      executeCardEffect(next, player, card, now);
      return { ok: true };
    }

    case 'ROLL_UTILITY': {
      if (next.phase !== 'utility_roll' || !next.pendingUtility) {
        return { ok: false, error: 'Không cần tung xúc xắc tiện ích lúc này.' };
      }
      if (next.pendingUtility.playerId !== playerId) {
        return { ok: false, error: 'Chưa đến lượt bạn tung xúc xắc.' };
      }
      const { tileIndex, ownerId, multiplier } = next.pendingUtility;
      next.pendingUtility = null;
      const [d1, d2] = rollDice(opts);
      const total = d1 + d2;
      next.dice = [d1, d2];
      const rent = calculateRent(next, tileIndex, total, multiplier);
      const festivalMult =
        next.festival?.tileIndex === tileIndex ? next.festival.multiplier : 1;
      const tile = TILES[tileIndex];
      const multNote =
        festivalMult > 1
          ? `×${multiplier} • 🏆×${festivalMult}`
          : `×${multiplier}`;
      pushEvent(
        next,
        'roll',
        `${player.name} tung ${d1}–${d2} (${total}) → tiền thuê ${tile.name} là ${formatMoney(rent)} (${multNote})!`,
        { playerId: player.id, dice: [d1, d2], isDouble: d1 === d2 },
        now
      );
      chargePlayer(next, player, rent, ownerId, `thuê ${tile.name} (${multNote})`, {
        now,
        eventKind: 'rent',
        tileIndex,
        resumePhase: 'post_roll',
      });
      return { ok: true };
    }

    case 'BUILD_HOUSE': {
      const tileIndex = Number(action.tileIndex);
      const check = canBuildOn(next, playerId, tileIndex);
      if (!check.ok) {
        return { ok: false, error: check.reason || 'Không thể xây nhà.' };
      }
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];
      const cost = tile.houseCost ?? 0;
      const isHotel = prop.houses === 4;
      player.cash -= cost;
      if (isHotel) {
        prop.houses = 5;
        next.bankHotels -= 1;
        next.bankHouses += 4;
      } else {
        prop.houses += 1;
        next.bankHouses -= 1;
      }
      syncSaleOffersForTile(next, tileIndex);
      if (next.phase === 'upgrade_prompt' && next.pendingUpgradeTile === tileIndex) {
        next.pendingUpgradeTile = null;
        next.phase = 'post_roll';
      }
      pushEvent(
        next,
        'build',
        isHotel
          ? `${player.name} nâng cấp Khách Sạn tại ${tile.name} (${formatMoney(cost)})!`
          : `${player.name} xây nhà thứ ${prop.houses} tại ${tile.name} (${formatMoney(cost)}).`,
        { playerId: player.id, tileIndex, amount: cost },
        now
      );
      return { ok: true };
    }

    case 'SELL_HOUSE': {
      const tileIndex = Number(action.tileIndex);
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];

      // Emergency group strip when breaking a hotel during a bank house shortage (< 4 houses left)
      if (action.stripGroup && tile?.type === 'property' && prop?.ownerId === playerId) {
        const gate = isPropertyActionAllowed(next, playerId, true);
        if (!gate.ok) {
          return { ok: false, error: gate.reason || 'Không thể bán nhà.' };
        }
        const groupIndices = getGroupTiles(tile.group);
        let refund = 0;
        let removed = 0;
        for (const gIdx of groupIndices) {
          const gp = next.properties[gIdx];
          if (gp && gp.ownerId === playerId && gp.houses > 0) {
            refund += Math.floor((gp.houses * (TILES[gIdx].houseCost ?? 0)) / 2);
            removed += gp.houses;
            returnBuildingsToBank(next, gp);
            syncSaleOffersForTile(next, gIdx);
          }
        }
        if (removed === 0) {
          return { ok: false, error: 'Nhóm màu này không có nhà để bán.' };
        }
        player.cash += refund;
        pushEvent(
          next,
          'sell',
          `${player.name} bán toàn bộ công trình nhóm ${GROUP_NAMES[tile.group] ?? tile.group}, thu về ${formatMoney(refund)}.`,
          { playerId: player.id, tileIndex, amount: refund },
          now
        );
        return { ok: true };
      }

      const check = canSellOn(next, playerId, tileIndex);
      if (!check.ok) {
        return { ok: false, error: check.reason || 'Không thể bán nhà.' };
      }
      const refund = Math.floor((tile.houseCost ?? 0) / 2);
      const wasHotel = prop.houses === 5;
      if (wasHotel) {
        prop.houses = 4;
        next.bankHotels += 1;
        next.bankHouses -= 4;
      } else {
        prop.houses -= 1;
        next.bankHouses += 1;
      }
      syncSaleOffersForTile(next, tileIndex);
      player.cash += refund;
      pushEvent(
        next,
        'sell',
        wasHotel
          ? `${player.name} bán Khách Sạn tại ${tile.name}, thu về ${formatMoney(refund)}.`
          : `${player.name} bán 1 nhà tại ${tile.name}, thu về ${formatMoney(refund)}.`,
        { playerId: player.id, tileIndex, amount: refund },
        now
      );
      return { ok: true };
    }

    case 'SELL_PROPERTY_BANK': {
      const tileIndex = Number(action.tileIndex);
      const check = canSellPropertyToBank(next, playerId, tileIndex);
      if (!check.ok) {
        return { ok: false, error: check.reason || 'Không thể bán tài sản cho Ngân hàng.' };
      }
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];
      const refund = check.refund ?? getPropertyBankSellValue(next, tileIndex);
      returnBuildingsToBank(next, prop);
      prop.ownerId = null;
      prop.mortgaged = false;
      player.cash += refund;
      if (next.festival && next.festival.tileIndex === tileIndex) {
        next.festival = null;
      }
      purgeTileOffersAndTrades(next, [tileIndex]);
      pushEvent(
        next,
        'sell',
        `${player.name} bán ${tile.name} cho Ngân hàng thu về ${formatMoney(refund)}.`,
        { playerId: player.id, tileIndex, amount: refund },
        now
      );
      return { ok: true };
    }

    case 'CREATE_SALE_OFFER': {
      if (next.phase === 'auction') {
        return { ok: false, error: 'Không thể rao bán khi đang đấu giá.' };
      }
      const tileIndex = Number(action.tileIndex);
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];
      if (!tile || !isOwnable(tile) || !prop || prop.ownerId !== playerId) {
        return { ok: false, error: 'Bạn không sở hữu ô đất này.' };
      }
      const price = Math.floor(Number(action.price));
      if (!Number.isFinite(price) || price < 1) {
        return { ok: false, error: 'Giá bán phải là số nguyên dương (tối thiểu $1).' };
      }
      const buyerId = action.buyerId === 'all' ? 'all' : String(action.buyerId ?? '');
      if (buyerId === 'all') {
        const others = getActivePlayers(next).filter((p) => p.id !== playerId);
        if (others.length === 0) {
          return { ok: false, error: 'Không còn người chơi nào khác để rao bán.' };
        }
      } else {
        const buyer = getPlayer(next, buyerId);
        if (!buyer || buyer.bankrupt || buyer.id === playerId) {
          return { ok: false, error: 'Người mua không hợp lệ.' };
        }
      }
      // Replace any previous active sale offer for the same tile
      next.saleOffers = next.saleOffers.filter((o) => o.tileIndex !== tileIndex);
      const houses = prop.houses ?? 0;
      const offer = {
        id: `sale_${next.nextSaleOfferId++}`,
        sellerId: player.id,
        buyerId,
        tileIndex,
        price,
        houses,
        declinedBy: [],
        createdAt: now,
      };
      next.saleOffers.push(offer);
      const housesText =
        houses === 5 ? ' (Khách Sạn)' : houses > 0 ? ` (${houses} nhà)` : '';
      pushEvent(
        next,
        'sale_offer',
        `🏷️ ${player.name} rao bán ${tile.name}${housesText} với giá ${formatMoney(price)}!`,
        {
          playerId: player.id,
          ...(buyerId !== 'all' ? { targetPlayerId: buyerId } : {}),
          tileIndex,
          amount: price,
        },
        now
      );
      return { ok: true };
    }

    case 'BUY_SALE_OFFER': {
      if (next.phase === 'auction') {
        return { ok: false, error: 'Không thể mua lại khi đang đấu giá.' };
      }
      const idx = next.saleOffers.findIndex((o) => o.id === action.offerId);
      if (idx === -1) {
        return { ok: false, error: 'Tin rao bán này không còn hiệu lực.' };
      }
      const offer = next.saleOffers[idx];
      if (offer.sellerId === playerId) {
        return { ok: false, error: 'Không thể tự mua tài sản của chính mình.' };
      }
      if (offer.buyerId !== 'all' && offer.buyerId !== playerId) {
        return { ok: false, error: 'Tin rao bán này dành cho người chơi khác.' };
      }
      const seller = getPlayer(next, offer.sellerId);
      const tile = TILES[offer.tileIndex];
      const prop = next.properties[offer.tileIndex];
      if (!seller || seller.bankrupt || !tile || !prop || prop.ownerId !== seller.id) {
        return { ok: false, error: 'Tài sản này không còn thuộc về người bán.' };
      }
      if (player.cash < offer.price) {
        return {
          ok: false,
          error: `Cần ${formatMoney(offer.price)} để mua ${tile.name}.`,
        };
      }
      player.cash -= offer.price;
      seller.cash += offer.price;
      prop.ownerId = player.id;
      if (next.festival && next.festival.tileIndex === offer.tileIndex) {
        next.festival.hostPlayerId = player.id;
      }
      purgeTileOffersAndTrades(next, [offer.tileIndex]);
      pushEvent(
        next,
        'sale_accept',
        `🤝 ${player.name} mua lại ${tile.name} của ${seller.name} với giá ${formatMoney(offer.price)}!`,
        {
          playerId: player.id,
          targetPlayerId: seller.id,
          tileIndex: offer.tileIndex,
          amount: offer.price,
        },
        now
      );
      return { ok: true };
    }

    case 'DECLINE_SALE_OFFER': {
      if (next.phase === 'auction') {
        return { ok: false, error: 'Không thể từ chối tin rao bán khi đang đấu giá.' };
      }
      const idx = next.saleOffers.findIndex((o) => o.id === action.offerId);
      if (idx === -1) {
        return { ok: false, error: 'Tin rao bán không còn tồn tại.' };
      }
      const offer = next.saleOffers[idx];
      if (offer.sellerId === playerId) {
        return { ok: false, error: 'Hãy dùng hủy rao bán cho tin của bạn.' };
      }
      if (offer.buyerId !== 'all' && offer.buyerId !== playerId) {
        return { ok: false, error: 'Tin rao bán này không gửi tới bạn.' };
      }
      if (offer.buyerId === playerId) {
        next.saleOffers.splice(idx, 1);
      } else {
        if (!offer.declinedBy.includes(playerId)) {
          offer.declinedBy.push(playerId);
        }
        const otherActives = getActivePlayers(next).filter(
          (p) => p.id !== offer.sellerId
        );
        if (otherActives.every((p) => offer.declinedBy.includes(p.id))) {
          next.saleOffers.splice(idx, 1);
        }
      }
      return { ok: true };
    }

    case 'CANCEL_SALE_OFFER': {
      if (next.phase === 'auction') {
        return { ok: false, error: 'Không thể hủy rao bán khi đang đấu giá.' };
      }
      const idx = next.saleOffers.findIndex((o) => o.id === action.offerId);
      if (idx === -1) {
        return { ok: false, error: 'Tin rao bán không tồn tại.' };
      }
      if (next.saleOffers[idx].sellerId !== playerId) {
        return { ok: false, error: 'Chỉ người đăng mới có thể hủy tin rao bán.' };
      }
      next.saleOffers.splice(idx, 1);
      return { ok: true };
    }

    case 'MORTGAGE':
    case 'UNMORTGAGE': {
      return {
        ok: false,
        error: 'Chế độ này không dùng thế chấp — hãy bán nhà hoặc rao bán cho người chơi khác.',
      };
    }

    case 'PROPOSE_TRADE': {
      if (next.phase === 'auction') {
        return { ok: false, error: 'Không thể tạo giao dịch khi đang đấu giá.' };
      }
      const outgoingCount = next.trades.filter((t) => t.fromId === playerId).length;
      if (outgoingCount >= MAX_OUTGOING_TRADES) {
        return {
          ok: false,
          error: 'Bạn đã gửi tối đa 5 lời mời giao dịch đang chờ.',
        };
      }
      const check = validateTradeTerms(next, playerId, action.toId, action);
      if (!check.ok) {
        return { ok: false, error: check.error };
      }
      const target = getPlayer(next, action.toId);
      const trade = {
        id: `trade_${next.nextTradeId++}`,
        fromId: playerId,
        toId: action.toId,
        ...check.normalized,
        createdAt: now,
      };
      next.trades.push(trade);
      pushEvent(
        next,
        'trade_offer',
        `${player.name} gửi lời mời giao dịch tới ${target.name}.`,
        { playerId: player.id, targetPlayerId: target.id },
        now
      );
      return { ok: true };
    }

    case 'CANCEL_TRADE': {
      if (next.phase === 'auction') {
        return { ok: false, error: 'Không thể hủy giao dịch khi đang đấu giá.' };
      }
      const idx = next.trades.findIndex((t) => t.id === action.tradeId);
      if (idx === -1) {
        return { ok: false, error: 'Lời mời giao dịch không tồn tại.' };
      }
      if (next.trades[idx].fromId !== playerId) {
        return { ok: false, error: 'Chỉ người gửi mới có thể hủy lời mời.' };
      }
      next.trades.splice(idx, 1);
      return { ok: true };
    }

    case 'RESPOND_TRADE': {
      if (next.phase === 'auction') {
        return { ok: false, error: 'Không thể phản hồi giao dịch khi đang đấu giá.' };
      }
      const idx = next.trades.findIndex((t) => t.id === action.tradeId);
      if (idx === -1) {
        return { ok: false, error: 'Lời mời giao dịch không còn tồn tại.' };
      }
      const trade = next.trades[idx];
      if (trade.toId !== playerId) {
        return { ok: false, error: 'Bạn không phải người nhận lời mời này.' };
      }
      if (!action.accept) {
        const sender = getPlayer(next, trade.fromId);
        next.trades.splice(idx, 1);
        pushEvent(
          next,
          'move',
          `${player.name} từ chối lời mời giao dịch của ${sender?.name ?? 'người chơi'}.`,
          { playerId: player.id, targetPlayerId: trade.fromId },
          now
        );
        return { ok: true };
      }

      const check = validateTradeTerms(next, trade.fromId, trade.toId, trade);
      if (!check.ok) {
        return { ok: false, error: check.error };
      }

      const sender = getPlayer(next, trade.fromId);
      const receiver = player;

      // Execute swap (no mortgage interest in this ruleset)
      sender.cash = sender.cash - trade.offerCash + trade.requestCash;
      receiver.cash = receiver.cash + trade.offerCash - trade.requestCash;

      for (const tIdx of trade.offerTiles) {
        next.properties[tIdx].ownerId = receiver.id;
        if (next.festival && next.festival.tileIndex === tIdx) {
          next.festival.hostPlayerId = receiver.id;
        }
      }
      for (const tIdx of trade.requestTiles) {
        next.properties[tIdx].ownerId = sender.id;
        if (next.festival && next.festival.tileIndex === tIdx) {
          next.festival.hostPlayerId = sender.id;
        }
      }
      for (let i = 0; i < trade.offerJailCards; i++) {
        const card = sender.jailCards.pop();
        if (card) receiver.jailCards.push(card);
      }
      for (let i = 0; i < trade.requestJailCards; i++) {
        const card = receiver.jailCards.pop();
        if (card) sender.jailCards.push(card);
      }

      next.trades.splice(idx, 1);
      const movedTiles = [...trade.offerTiles, ...trade.requestTiles];
      purgeTileOffersAndTrades(next, movedTiles);

      pushEvent(
        next,
        'trade_accept',
        `${sender.name} và ${receiver.name} giao dịch thành công!`,
        { playerId: receiver.id, targetPlayerId: sender.id },
        now
      );
      return { ok: true };
    }

    case 'PAY_DEBT': {
      if (next.phase !== 'debt' || !next.pendingDebt) {
        return { ok: false, error: 'Bạn không có khoản nợ nào cần trả.' };
      }
      const debt = next.pendingDebt;
      if (debt.playerId !== playerId) {
        return { ok: false, error: 'Khoản nợ này thuộc về người chơi khác.' };
      }
      if (player.cash < debt.amount) {
        return {
          ok: false,
          error: `Còn thiếu ${formatMoney(debt.amount - player.cash)}. Hãy bán nhà, bán đất cho Ngân hàng hoặc rao bán cho người chơi khác.`,
        };
      }

      player.cash -= debt.amount;
      next.pendingDebt = null;

      if (debt.afterPay?.type === 'pay_each') {
        for (const tId of debt.afterPay.targets) {
          const target = getPlayer(next, tId);
          if (target && !target.bankrupt) {
            target.cash += debt.afterPay.perPlayer;
          }
        }
        pushEvent(
          next,
          'cash_loss',
          `${player.name} đã thanh toán ${formatMoney(debt.amount)} (${debt.reason}).`,
          { playerId: player.id, amount: debt.amount },
          now
        );
        next.phase = debt.resumePhase || 'post_roll';
        return { ok: true };
      }

      if (debt.creditorId) {
        const creditor = getPlayer(next, debt.creditorId);
        if (creditor && !creditor.bankrupt) {
          creditor.cash += debt.amount;
        }
        pushEvent(
          next,
          debt.eventKind || 'rent',
          `${player.name} đã trả đủ ${formatMoney(debt.amount)} cho ${creditor?.name ?? 'chủ đất'} (${debt.reason}).`,
          {
            playerId: player.id,
            targetPlayerId: debt.creditorId,
            amount: debt.amount,
            ...(debt.tileIndex !== undefined ? { tileIndex: debt.tileIndex } : {}),
          },
          now
        );
      } else {
        pushEvent(
          next,
          debt.eventKind || 'cash_loss',
          `${player.name} đã thanh toán ${formatMoney(debt.amount)} (${debt.reason}).`,
          {
            playerId: player.id,
            amount: debt.amount,
            ...(debt.tileIndex !== undefined ? { tileIndex: debt.tileIndex } : {}),
          },
          now
        );
      }

      if (debt.afterPay?.type === 'move_from_jail') {
        const [d1, d2] = debt.afterPay.dice;
        const total = d1 + d2;
        player.inJail = false;
        player.jailTurns = 0;
        next.canRollAgain = false;
        const target = (player.position + total) % BOARD_SIZE;
        recordForwardMove(next, player, target, true, 'roll', now);
        resolveLanding(next, player, target, { now, diceTotal: total });
      } else if (debt.afterPay?.type === 'advance_turn') {
        advanceTurn(next, now);
      } else {
        next.phase = debt.resumePhase || 'post_roll';
      }
      return { ok: true };
    }

    case 'DECLARE_BANKRUPTCY': {
      if (next.phase !== 'debt' || !next.pendingDebt) {
        return { ok: false, error: 'Chỉ có thể tuyên bố phá sản khi đang nợ.' };
      }
      const debt = next.pendingDebt;
      if (debt.playerId !== playerId) {
        return { ok: false, error: 'Khoản nợ này thuộc về người chơi khác.' };
      }
      handleBankruptcy(next, player, debt, now);
      return { ok: true };
    }

    case 'END_TURN': {
      if (!isCurrent || next.phase !== 'post_roll') {
        return { ok: false, error: 'Chưa thể kết thúc lượt lúc này.' };
      }
      if (next.canRollAgain) {
        return { ok: false, error: 'Bạn vừa tung được đôi, hãy tung tiếp!' };
      }
      advanceTurn(next, now);
      return { ok: true };
    }

    default:
      return { ok: false, error: `Hành động không hỗ trợ: ${action.type}.` };
  }
}

// --- Bot AI ---

function hashFactor(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return (h % 21) / 100 - 0.1; // -0.10 .. +0.10
}

function wouldCompleteGroup(state, playerId, tileIndex) {
  const tile = TILES[tileIndex];
  if (!tile || tile.type !== 'property' || !tile.group) return false;
  const group = getGroupTiles(tile.group);
  return group.every(
    (idx) => idx === tileIndex || state.properties[idx]?.ownerId === playerId
  );
}

function wouldBlockOpponent(state, playerId, tileIndex) {
  const tile = TILES[tileIndex];
  if (!tile || tile.type !== 'property' || !tile.group) return false;
  const group = getGroupTiles(tile.group);
  const others = group.filter((idx) => idx !== tileIndex);
  const firstOwner = state.properties[others[0]]?.ownerId;
  if (!firstOwner || firstOwner === playerId) return false;
  return others.every((idx) => state.properties[idx]?.ownerId === firstOwner);
}

function estimateTileValue(state, viewerId, tileIndex, receiving = true) {
  const tile = TILES[tileIndex];
  if (!tile || !isOwnable(tile)) return 0;
  const base = tile.price ?? 0;
  const mult =
    /** @type {Record<string, number>} */ (BOT_GROUP_PRIORITY)[tile.group] ?? 1;
  let val = base * mult;
  if (receiving && wouldCompleteGroup(state, viewerId, tileIndex)) {
    val *= 1.6;
  }
  return val;
}

/**
 * Choose a single valid action for a bot (or auto-play human), or null if it has nothing to do.
 * Strictly guaranteed to make forward progress (never infinite-loops).
 * @param {import('./types.d.ts').GameState} state
 * @param {string} botId
 * @returns {import('./types.d.ts').GameAction | null}
 */
export function chooseBotAction(state, botId) {
  if (!state || state.phase === 'finished') return null;
  const bot = getPlayer(state, botId);
  if (!bot || bot.bankrupt) return null;

  // 1. Auction participation
  if (state.phase === 'auction' && state.auction) {
    const auction = state.auction;
    if (
      auction.passedIds.includes(botId) ||
      auction.highestBidderId === botId
    ) {
      return null;
    }
    const tile = TILES[auction.tileIndex];
    const completes = wouldCompleteGroup(state, botId, auction.tileIndex);
    const blocks = wouldBlockOpponent(state, botId, auction.tileIndex);
    const jitter = hashFactor(`${botId}:${auction.tileIndex}:${state.turnNumber}`);
    const ratio = completes ? 1.15 : blocks ? 1.05 : 0.92;
    const targetVal = Math.round(
      (tile.price ?? 0) * Math.max(0.85, Math.min(1.15, ratio + jitter))
    );
    const reserve = completes ? 20 : 120;
    const maxBid = Math.min(targetVal, Math.max(0, bot.cash - reserve));
    const minBid = Math.max(1, auction.highestBid + 1);
    if (minBid <= maxBid && minBid <= bot.cash) {
      const step = maxBid - minBid >= 60 ? 10 : maxBid - minBid >= 20 ? 5 : 1;
      const amount = Math.min(
        maxBid,
        bot.cash,
        Math.max(minBid, auction.highestBid + step)
      );
      return { type: 'PLACE_BID', amount };
    }
    return { type: 'PASS_AUCTION' };
  }

  // 2. Debt resolution (sell houses first, then sell properties to bank — NO mortgage)
  if (state.phase === 'debt' && state.pendingDebt?.playerId === botId) {
    if (bot.cash >= state.pendingDebt.amount) {
      return { type: 'PAY_DEBT' };
    }
    const owned = getOwnedTileIndices(state, botId);
    const sellCandidates = owned
      .filter((idx) => canSellOn(state, botId, idx).ok)
      .sort((a, b) => (TILES[a].price ?? 0) - (TILES[b].price ?? 0));
    if (sellCandidates.length > 0) {
      return { type: 'SELL_HOUSE', tileIndex: sellCandidates[0] };
    }
    // Handle hotel-shortage deadlock: strip a group's buildings at 50%
    const hotelTile = owned.find(
      (idx) => (state.properties[idx]?.houses ?? 0) === 5
    );
    if (hotelTile !== undefined) {
      return { type: 'SELL_HOUSE', tileIndex: hotelTile, stripGroup: true };
    }
    // Sell lowest-value property directly back to Bank (50%)
    const bankSellCandidates = owned
      .filter((idx) => canSellPropertyToBank(state, botId, idx).ok)
      .sort((a, b) => {
        const aFest = state.festival?.tileIndex === a ? 1 : 0;
        const bFest = state.festival?.tileIndex === b ? 1 : 0;
        if (aFest !== bFest) return aFest - bFest;
        const aFull =
          TILES[a].group && hasFullGroup(state, botId, TILES[a].group) ? 1 : 0;
        const bFull =
          TILES[b].group && hasFullGroup(state, botId, TILES[b].group) ? 1 : 0;
        if (aFull !== bFull) return aFull - bFull;
        return (TILES[a].price ?? 0) - (TILES[b].price ?? 0);
      });
    if (bankSellCandidates.length > 0) {
      return { type: 'SELL_PROPERTY_BANK', tileIndex: bankSellCandidates[0] };
    }
    return { type: 'DECLARE_BANKRUPTCY' };
  }

  // 3. Respond to incoming direct sale offers
  const incomingOffer = (state.saleOffers || []).find(
    (o) =>
      o.sellerId !== botId &&
      (o.buyerId === 'all' || o.buyerId === botId) &&
      !o.declinedBy.includes(botId)
  );
  if (incomingOffer) {
    const tile = TILES[incomingOffer.tileIndex];
    const prop = state.properties[incomingOffer.tileIndex];
    if (!tile || !prop || prop.ownerId !== incomingOffer.sellerId) {
      return { type: 'DECLINE_SALE_OFFER', offerId: incomingOffer.id };
    }
    const landVal = estimateTileValue(state, botId, incomingOffer.tileIndex, true);
    const housesVal = (prop.houses ?? 0) * (tile.houseCost ?? 0) * 0.9;
    const festBonus =
      state.festival?.tileIndex === incomingOffer.tileIndex
        ? (tile.price ?? 0) * 0.35
        : 0;
    const fairVal = landVal + housesVal + festBonus;
    if (incomingOffer.price <= fairVal && bot.cash - incomingOffer.price >= 120) {
      return { type: 'BUY_SALE_OFFER', offerId: incomingOffer.id };
    }
    return { type: 'DECLINE_SALE_OFFER', offerId: incomingOffer.id };
  }

  // 4. Respond to incoming pending trades
  const incomingTrade = state.trades.find((t) => t.toId === botId);
  if (incomingTrade) {
    const check = validateTradeTerms(
      state,
      incomingTrade.fromId,
      incomingTrade.toId,
      incomingTrade
    );
    if (!check.ok) {
      return { type: 'RESPOND_TRADE', tradeId: incomingTrade.id, accept: false };
    }
    const botPostCash = bot.cash + incomingTrade.offerCash - incomingTrade.requestCash;
    let inVal = incomingTrade.offerCash + incomingTrade.offerJailCards * 50;
    for (const idx of incomingTrade.offerTiles) {
      inVal += estimateTileValue(state, botId, idx, true);
    }
    let outVal = incomingTrade.requestCash + incomingTrade.requestJailCards * 50;
    for (const idx of incomingTrade.requestTiles) {
      outVal += estimateTileValue(state, botId, idx, false);
      if (wouldCompleteGroup(state, incomingTrade.fromId, idx)) {
        outVal += (TILES[idx].price ?? 0) * 0.65;
      }
    }
    const accept = inVal >= outVal * 1.05 && botPostCash >= 50;
    return { type: 'RESPOND_TRADE', tradeId: incomingTrade.id, accept };
  }

  // 5. Turn-owner actions
  const current = getCurrentPlayer(state);
  if (!current || current.id !== botId) return null;

  if (state.phase === 'card_reveal' && state.pendingCard?.playerId === botId) {
    return { type: 'ACK_CARD' };
  }

  if (state.phase === 'utility_roll' && state.pendingUtility?.playerId === botId) {
    return { type: 'ROLL_UTILITY' };
  }

  if (state.phase === 'buy_or_auction' && state.pendingBuyTile !== null) {
    const tile = TILES[state.pendingBuyTile];
    const price = tile.price ?? 0;
    const completes = wouldCompleteGroup(state, botId, tile.index);
    const reserve = completes ? 0 : 150;
    if (bot.cash >= price + reserve) {
      return { type: 'BUY_PROPERTY' };
    }
    return { type: 'DECLINE_PROPERTY' };
  }

  if (state.phase === 'upgrade_prompt' && state.pendingUpgradeTile !== null) {
    const tileIdx = state.pendingUpgradeTile;
    const check = canBuildOn(state, botId, tileIdx);
    const prop = state.properties[tileIdx];
    const cost = check.cost ?? 0;
    const buffer = (prop?.houses ?? 0) >= 2 ? 80 : 150;
    if (check.ok && bot.cash - cost >= buffer) {
      return { type: 'UPGRADE_PROPERTY' };
    }
    return { type: 'SKIP_UPGRADE' };
  }

  if (state.phase === 'festival_select') {
    const owned = getOwnedTileIndices(state, botId);
    if (owned.length === 0) {
      return { type: 'SKIP_FESTIVAL' };
    }
    const best = [...owned].sort((a, b) => {
      const aFest = state.festival?.tileIndex === a ? state.festival.multiplier : 1;
      const bFest = state.festival?.tileIndex === b ? state.festival.multiplier : 1;
      const aBaseRent = getEffectiveRent(state, a, 7) / aFest;
      const bBaseRent = getEffectiveRent(state, b, 7) / bFest;
      if (bBaseRent !== aBaseRent) return bBaseRent - aBaseRent;
      return (TILES[b].price ?? 0) - (TILES[a].price ?? 0);
    })[0];
    return { type: 'SELECT_FESTIVAL_TILE', tileIndex: best };
  }

  if (state.phase === 'airport_select') {
    const owned = getOwnedTileIndices(state, botId);
    const hasBuiltProperty = owned.some(
      (idx) => (state.properties[idx]?.houses ?? 0) >= 2
    );
    // 1. Fly to Festival (#30) if owning strong built assets and not already hosting
    if (
      (hasBuiltProperty || owned.length >= 4) &&
      owned.length > 0 &&
      state.festival?.hostPlayerId !== botId
    ) {
      return { type: 'FLY_TO_TILE', tileIndex: FESTIVAL_INDEX };
    }
    // 2. Evaluate best affordable unowned property (factoring in +$200 when passing GO!)
    let bestUnowned = -1;
    let bestScore = -1;
    for (const tile of TILES) {
      if (!isOwnable(tile)) continue;
      if (state.properties[tile.index]?.ownerId) continue;
      const bonusGo = tile.index < AIRPORT_INDEX ? GO_SALARY : 0;
      const price = tile.price ?? 0;
      if (bot.cash + bonusGo < price + 120) continue;
      let score = estimateTileValue(state, botId, tile.index, true) + bonusGo * 0.6;
      if (wouldBlockOpponent(state, botId, tile.index)) score += 90;
      if (score > bestScore) {
        bestScore = score;
        bestUnowned = tile.index;
      }
    }
    // 3. Evaluate best own upgradable street (requires laps >= 1 after flight!)
    let bestUpgrade = -1;
    let bestUpgradeRent = -1;
    for (const idx of owned) {
      const tile = TILES[idx];
      const prop = state.properties[idx];
      if (!tile || tile.type !== 'property' || !prop || prop.houses >= 5) continue;
      const willPassGo = idx < AIRPORT_INDEX;
      const lapsAfterFlight = (bot.laps ?? 0) + (willPassGo ? 1 : 0);
      if (lapsAfterFlight < 1) continue;
      const bonusGo = willPassGo ? GO_SALARY : 0;
      const cost = tile.houseCost ?? 0;
      if (bot.cash + bonusGo < cost + 160) continue;
      const nextRent = tile.rents?.[Math.min(5, prop.houses + 1)] ?? 0;
      if (nextRent > bestUpgradeRent) {
        bestUpgradeRent = nextRent;
        bestUpgrade = idx;
      }
    }
    if (
      bestUpgrade !== -1 &&
      (bot.laps ?? 0) >= 1 &&
      owned.length >= 3 &&
      bot.cash >= (TILES[bestUpgrade].houseCost ?? 0) + 300 &&
      bestUpgradeRent >= 150
    ) {
      return { type: 'FLY_TO_TILE', tileIndex: bestUpgrade };
    }
    if (bestUnowned !== -1) {
      return { type: 'FLY_TO_TILE', tileIndex: bestUnowned };
    }
    if (bestUpgrade !== -1) {
      return { type: 'FLY_TO_TILE', tileIndex: bestUpgrade };
    }
    // 4. Safe fallback: fly to GO (#0) for +$200 and +1 lap!
    return { type: 'FLY_TO_TILE', tileIndex: 0 };
  }

  if (state.phase === 'pre_roll') {
    if (bot.inJail) {
      if (bot.jailCards.length > 0) {
        return { type: 'USE_JAIL_CARD' };
      }
      let opponentBuildings = 0;
      for (const tile of TILES) {
        if (!isOwnable(tile)) continue;
        const prop = state.properties[tile.index];
        if (prop?.ownerId && prop.ownerId !== botId) {
          opponentBuildings += prop.houses;
        }
      }
      const lateGame = opponentBuildings >= 6;
      if (!lateGame && bot.cash >= 250) {
        return { type: 'PAY_JAIL_FINE' };
      }
    }
    return { type: 'ROLL_DICE' };
  }

  if (state.phase === 'post_roll') {
    // Bots do not attempt remote building; upgrades are decided cleanly in upgrade_prompt.
    if (state.canRollAgain) {
      return { type: 'ROLL_DICE' };
    }
    return { type: 'END_TURN' };
  }

  return null;
}
