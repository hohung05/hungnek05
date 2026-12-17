// Pure Monopoly Classic (Hasbro Gaming C1009) game engine
// Browser- and Node-compatible ESM (zero Node-only imports).

import {
  BANK_HOTELS,
  BANK_HOUSES,
  BOARD_SIZE,
  COLOR_GROUPS,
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
  getMortgageInterest,
  getUnmortgageCost,
  isOwnable,
} from './boardData.js';
import { CARDS_BY_ID, CHANCE_CARDS, COMMUNITY_CARDS } from './cardsData.js';
import { sanitizeAvatar } from './cosmetics.js';

/** @type {import('./types.d.ts').GameRules} */
export const DEFAULT_RULES = {
  freeParkingPot: false,
  fastStart: false,
  auctionSeconds: 12,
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
  return {
    freeParkingPot: Boolean(src.freeParkingPot),
    fastStart: Boolean(src.fastStart),
    auctionSeconds,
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

function groupHasAnyHouses(state, group) {
  if (!group) return false;
  return getGroupTiles(group).some(
    (idx) => (state.properties[idx]?.houses ?? 0) > 0
  );
}

function groupHasAnyMortgaged(state, group) {
  if (!group) return false;
  return getGroupTiles(group).some((idx) =>
    Boolean(state.properties[idx]?.mortgaged)
  );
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
    state.pendingCard = null;
    state.pendingUtility = null;
    state.pendingDebt = null;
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
  state.phase = 'pre_roll';
  state.doublesCount = 0;
  state.canRollAgain = false;
  state.pendingBuyTile = null;
  state.pendingCard = null;
  state.pendingUtility = null;
  const nextPlayer = state.players[nextIdx];
  pushEvent(
    state,
    'turn',
    `Đến lượt của ${nextPlayer.name}.`,
    { playerId: nextPlayer.id },
    now
  );
}

function sendToJail(state, player, reasonText, now) {
  const from = player.position;
  player.position = JAIL_INDEX;
  player.inJail = true;
  player.jailTurns = 0;
  state.doublesCount = 0;
  state.canRollAgain = false;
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
      state.turnNumber += 1;
      state.phase = 'pre_roll';
      const nextP = state.players[resumePlayerIndex];
      if (nextP) {
        pushEvent(
          state,
          'turn',
          `Đến lượt của ${nextP.name}.`,
          { playerId: nextP.id },
          now
        );
      }
    } else {
      state.phase = resumePhase;
    }
  } else {
    state.phase = 'post_roll';
  }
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
      if (toPot && state.rules.freeParkingPot) {
        state.freeParkingPot += amount;
      }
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

    case 'freeparking':
      if (state.rules.freeParkingPot && state.freeParkingPot > 0) {
        const pot = state.freeParkingPot;
        state.freeParkingPot = 0;
        player.cash += pot;
        pushEvent(
          state,
          'cash_gain',
          `${player.name} nhận trọn Quỹ Đỗ Xe Miễn Phí ${formatMoney(pot)}!`,
          { playerId: player.id, tileIndex, amount: pot },
          now
        );
      } else {
        pushEvent(
          state,
          'move',
          `${player.name} nghỉ chân tại Đỗ Xe Miễn Phí.`,
          { playerId: player.id, tileIndex },
          now
        );
      }
      state.phase = 'post_roll';
      return;

    case 'gotojail':
      sendToJail(
        state,
        player,
        `${player.name} đi vào ô Đi Vào Tù và bị đưa thẳng vào Tù!`,
        now
      );
      return;

    case 'tax':
      chargePlayer(
        state,
        player,
        tile.taxAmount ?? 0,
        null,
        tile.viLabel || tile.name,
        {
          now,
          toPot: true,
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
      if (prop.mortgaged) {
        pushEvent(
          state,
          'move',
          `${player.name} đến ${tile.name} nhưng ô đang thế chấp, không phải trả tiền thuê.`,
          { playerId: player.id, tileIndex },
          now
        );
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
      const rent = calculateRent(state, tileIndex, diceTotal, rentMultiplier);
      const label =
        rentMultiplier > 1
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
        'jail_free',
        `${player.name} cất giữ Thẻ Ra Tù Miễn Phí!`,
        { playerId: player.id },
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
    if (tile.type === 'property' && groupHasAnyHouses(state, tile.group)) {
      return {
        ok: false,
        error: `Phải bán hết nhà/khách sạn trong nhóm ${GROUP_NAMES[tile.group] ?? tile.group} trước khi giao dịch ${tile.name}.`,
      };
    }
  }
  for (const idx of requestTiles) {
    const tile = TILES[idx];
    const prop = state.properties[idx];
    if (!tile || !isOwnable(tile) || prop?.ownerId !== toId) {
      return { ok: false, error: `${to.name} không sở hữu ô này.` };
    }
    if (tile.type === 'property' && groupHasAnyHouses(state, tile.group)) {
      return {
        ok: false,
        error: `Phải bán hết nhà/khách sạn trong nhóm ${GROUP_NAMES[tile.group] ?? tile.group} trước khi giao dịch ${tile.name}.`,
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

function calcMortgageInterestForTiles(state, tileIndices) {
  let total = 0;
  for (const idx of tileIndices) {
    if (state.properties[idx]?.mortgaged) {
      total += getMortgageInterest(TILES[idx]);
    }
  }
  return total;
}

function handleBankruptcy(state, player, debt, now) {
  const creditor = debt.creditorId ? getPlayer(state, debt.creditorId) : null;
  const wasCurrentPlayer =
    getCurrentPlayer(state)?.id === player.id ||
    debt.afterPay?.type === 'advance_turn';

  player.bankrupt = true;
  state.eliminationOrder.push(player.id);
  state.pendingDebt = null;
  state.trades = state.trades.filter(
    (t) => t.fromId !== player.id && t.toId !== player.id
  );

  const ownedIndices = getOwnedTileIndices(state, player.id);

  if (creditor && !creditor.bankrupt) {
    // Sell all houses/hotels back to the bank at 50% first
    let buildingProceeds = 0;
    for (const idx of ownedIndices) {
      const prop = state.properties[idx];
      const tile = TILES[idx];
      if (prop.houses > 0 && tile.houseCost) {
        buildingProceeds += prop.houses * (tile.houseCost / 2);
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

    let mortgageInterest = 0;
    for (const idx of ownedIndices) {
      const prop = state.properties[idx];
      prop.ownerId = creditor.id;
      if (prop.mortgaged) {
        mortgageInterest += getMortgageInterest(TILES[idx]);
      }
    }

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

    if (mortgageInterest > 0) {
      chargePlayer(
        state,
        creditor,
        mortgageInterest,
        null,
        '10% lãi thế chấp tài sản tiếp nhận',
        {
          now,
          eventKind: 'cash_loss',
          resumePhase: wasCurrentPlayer ? 'pre_roll' : 'post_roll',
          afterPay: wasCurrentPlayer ? { type: 'advance_turn' } : null,
        }
      );
      return;
    }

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
  }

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
    inJail: false,
    jailTurns: 0,
    jailCards: [],
    bankrupt: false,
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
    pendingCard: null,
    pendingUtility: null,
    auction: null,
    auctionQueue: null,
    pendingDebt: null,
    trades: [],
    nextTradeId: 1,
    nextMoveId: 1,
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
 * Calculate official Hasbro rent for an owned, unmortgaged tile.
 * Unimproved complete-set rent is 2x even if another tile in the set is mortgaged.
 * @param {import('./types.d.ts').GameState} state
 * @param {number} tileIndex
 * @param {number} [diceTotal]
 * @param {number} [multiplier]
 * @returns {number}
 */
export function calculateRent(state, tileIndex, diceTotal = 0, multiplier = 1) {
  const tile = TILES[tileIndex];
  const prop = state.properties[tileIndex];
  if (!tile || !prop || !prop.ownerId || prop.mortgaged) return 0;

  if (tile.type === 'railroad') {
    const ownedCount = GROUP_TILES.railroad.filter(
      (idx) => state.properties[idx]?.ownerId === prop.ownerId
    ).length;
    const base = RAILROAD_RENTS[Math.max(0, Math.min(3, ownedCount - 1))] ?? 0;
    return base * multiplier;
  }

  if (tile.type === 'utility') {
    if (multiplier === 10) {
      return diceTotal * 10;
    }
    const ownedCount = GROUP_TILES.utility.filter(
      (idx) => state.properties[idx]?.ownerId === prop.ownerId
    ).length;
    const factor =
      UTILITY_MULTIPLIERS[Math.max(0, Math.min(1, ownedCount - 1))] ?? 4;
    return diceTotal * factor * multiplier;
  }

  if (tile.type === 'property' && Array.isArray(tile.rents)) {
    if (prop.houses > 0) {
      return (tile.rents[Math.min(5, prop.houses)] ?? 0) * multiplier;
    }
    const base = tile.rents[0] ?? 0;
    const doubled = hasFullGroup(state, prop.ownerId, tile.group) ? base * 2 : base;
    return doubled * multiplier;
  }

  return 0;
}

/**
 * Check whether a player may build one house (or upgrade to hotel) on a tile.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {number} tileIndex
 * @returns {import('./types.d.ts').RuleCheck}
 */
export function canBuildOn(state, playerId, tileIndex) {
  const gate = isPropertyActionAllowed(state, playerId, false);
  if (!gate.ok) return gate;

  const tile = TILES[tileIndex];
  const prop = state.properties[tileIndex];
  const player = getPlayer(state, playerId);
  if (!tile || tile.type !== 'property' || !prop || !player) {
    return { ok: false, reason: 'Ô này không thể xây nhà.' };
  }
  if (prop.ownerId !== playerId) {
    return { ok: false, reason: 'Bạn không sở hữu ô này.' };
  }
  if (!hasFullGroup(state, playerId, tile.group)) {
    return { ok: false, reason: 'Cần sở hữu trọn bộ màu để xây nhà.' };
  }
  if (groupHasAnyMortgaged(state, tile.group)) {
    return { ok: false, reason: 'Không thể xây khi có ô trong bộ đang thế chấp.' };
  }
  if (prop.houses >= 5) {
    return { ok: false, reason: 'Ô này đã đạt tối đa (1 khách sạn).' };
  }
  const groupIndices = getGroupTiles(tile.group);
  const minHouses = Math.min(
    ...groupIndices.map((idx) => state.properties[idx]?.houses ?? 0)
  );
  if (prop.houses > minHouses) {
    return { ok: false, reason: 'Phải xây đều các ô trong cùng bộ màu.' };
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
  const groupIndices = getGroupTiles(tile.group);
  const maxHouses = Math.max(
    ...groupIndices.map((idx) => state.properties[idx]?.houses ?? 0)
  );
  if (prop.houses < maxHouses) {
    return { ok: false, reason: 'Phải bán đều từ ô nhiều nhà nhất trong bộ màu.' };
  }
  if (prop.houses === 5 && state.bankHouses < 4) {
    return {
      ok: false,
      reason: 'Ngân hàng không đủ 4 nhà để đổi từ khách sạn.',
    };
  }
  const refund = (tile.houseCost ?? 0) / 2;
  return { ok: true, refund };
}

/**
 * Check whether a player may mortgage a tile.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {number} tileIndex
 * @returns {import('./types.d.ts').RuleCheck}
 */
export function canMortgage(state, playerId, tileIndex) {
  const gate = isPropertyActionAllowed(state, playerId, true);
  if (!gate.ok) return gate;

  const tile = TILES[tileIndex];
  const prop = state.properties[tileIndex];
  if (!tile || !isOwnable(tile) || !prop) {
    return { ok: false, reason: 'Ô này không thể thế chấp.' };
  }
  if (prop.ownerId !== playerId) {
    return { ok: false, reason: 'Bạn không sở hữu ô này.' };
  }
  if (prop.mortgaged) {
    return { ok: false, reason: 'Ô này đã được thế chấp.' };
  }
  if (tile.type === 'property' && groupHasAnyHouses(state, tile.group)) {
    return {
      ok: false,
      reason: 'Phải bán hết nhà/khách sạn trong bộ màu trước khi thế chấp.',
    };
  }
  return { ok: true, value: tile.mortgage ?? 0 };
}

/**
 * Check whether a player may unmortgage a tile (pays mortgage + 10% interest).
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {number} tileIndex
 * @returns {import('./types.d.ts').RuleCheck}
 */
export function canUnmortgage(state, playerId, tileIndex) {
  const gate = isPropertyActionAllowed(state, playerId, false);
  if (!gate.ok) return gate;

  const tile = TILES[tileIndex];
  const prop = state.properties[tileIndex];
  const player = getPlayer(state, playerId);
  if (!tile || !isOwnable(tile) || !prop || !player) {
    return { ok: false, reason: 'Ô này không thể chuộc.' };
  }
  if (prop.ownerId !== playerId) {
    return { ok: false, reason: 'Bạn không sở hữu ô này.' };
  }
  if (!prop.mortgaged) {
    return { ok: false, reason: 'Ô này chưa bị thế chấp.' };
  }
  const cost = getUnmortgageCost(tile);
  if (player.cash < cost) {
    return { ok: false, reason: `Cần ${formatMoney(cost)} để chuộc lại.` };
  }
  return {
    ok: true,
    cost,
  };
}

/**
 * Total net worth (cash + printed price of unmortgaged tiles + mortgage value of mortgaged tiles + building cost).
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
    total += prop.mortgaged ? tile.mortgage ?? 0 : tile.price ?? 0;
    if (prop.houses > 0 && tile.houseCost) {
      total += prop.houses * tile.houseCost;
    }
  }
  return total;
}

/**
 * Maximum cash a player could raise by selling all buildings (50%) and mortgaging all unmortgaged tiles.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @returns {number}
 */
export function getMaxLiquidationValue(state, playerId) {
  const player = getPlayer(state, playerId);
  if (!player || player.bankrupt) return 0;
  let total = player.cash;
  for (const idx of getOwnedTileIndices(state, playerId)) {
    const tile = TILES[idx];
    const prop = state.properties[idx];
    if (prop.houses > 0 && tile.houseCost) {
      total += prop.houses * (tile.houseCost / 2);
    }
    if (!prop.mortgaged && tile.mortgage) {
      total += tile.mortgage;
    }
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
 * Pure state transition for all Monopoly Classic player actions.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {import('./types.d.ts').GameAction} action
 * @param {{ now?: number; rng?: () => number; dice?: [number, number] }} [opts]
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
  const current = getCurrentPlayer(next);
  const isCurrent = Boolean(current && current.id === playerId);

  switch (action.type) {
    case 'PAY_JAIL_FINE': {
      if (!isCurrent || next.phase !== 'pre_roll') {
        return { ok: false, error: 'Chỉ có thể nộp phạt trước khi tung xúc xắc.', state };
      }
      if (!player.inJail) {
        return { ok: false, error: 'Bạn không ở trong Tù.', state };
      }
      if (player.cash < JAIL_FINE) {
        return {
          ok: false,
          error: `Cần ${formatMoney(JAIL_FINE)} để nộp phạt ra tù.`,
          state,
        };
      }
      player.cash -= JAIL_FINE;
      if (next.rules.freeParkingPot) {
        next.freeParkingPot += JAIL_FINE;
      }
      player.inJail = false;
      player.jailTurns = 0;
      pushEvent(
        next,
        'jail_free',
        `${player.name} nộp phạt ${formatMoney(JAIL_FINE)} để ra tù!`,
        { playerId: player.id, amount: JAIL_FINE },
        now
      );
      return { ok: true, state: next };
    }

    case 'USE_JAIL_CARD': {
      if (!isCurrent || next.phase !== 'pre_roll') {
        return { ok: false, error: 'Chỉ có thể dùng thẻ trước khi tung xúc xắc.', state };
      }
      if (!player.inJail) {
        return { ok: false, error: 'Bạn không ở trong Tù.', state };
      }
      if (player.jailCards.length === 0) {
        return { ok: false, error: 'Bạn không có Thẻ Ra Tù Miễn Phí.', state };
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
        `${player.name} dùng Thẻ Ra Tù Miễn Phí và trở lại cuộc chơi!`,
        { playerId: player.id },
        now
      );
      return { ok: true, state: next };
    }

    case 'ROLL_DICE': {
      const canRollPre = isCurrent && next.phase === 'pre_roll';
      const canRollAgain =
        isCurrent && next.phase === 'post_roll' && next.canRollAgain;
      if (!canRollPre && !canRollAgain) {
        return { ok: false, error: 'Hiện chưa thể tung xúc xắc.', state };
      }

      const [d1, d2] = rollDice(opts);
      const total = d1 + d2;
      const isDouble = d1 === d2;
      next.dice = [d1, d2];
      next.canRollAgain = false;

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
          return { ok: true, state: next };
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
          if (player.cash >= JAIL_FINE) {
            player.cash -= JAIL_FINE;
            if (next.rules.freeParkingPot) {
              next.freeParkingPot += JAIL_FINE;
            }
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
              toPot: true,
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
          return { ok: true, state: next };
        }

        next.phase = 'post_roll';
        return { ok: true, state: next };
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
          return { ok: true, state: next };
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
      return { ok: true, state: next };
    }

    case 'BUY_PROPERTY': {
      if (!isCurrent || next.phase !== 'buy_or_auction' || next.pendingBuyTile === null) {
        return { ok: false, error: 'Không có bất động sản nào đang chờ mua.', state };
      }
      const tileIndex = next.pendingBuyTile;
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];
      if (!tile || !isOwnable(tile) || !prop || prop.ownerId) {
        return { ok: false, error: 'Ô này đã có chủ.', state };
      }
      const price = tile.price ?? 0;
      if (player.cash < price) {
        return {
          ok: false,
          error: `Cần ${formatMoney(price)} để mua ${tile.name}.`,
          state,
        };
      }
      player.cash -= price;
      prop.ownerId = player.id;
      prop.houses = 0;
      prop.mortgaged = false;
      next.pendingBuyTile = null;
      next.phase = 'post_roll';
      pushEvent(
        next,
        'buy',
        `${player.name} mua ${tile.name} với giá ${formatMoney(price)}!`,
        { playerId: player.id, tileIndex, amount: price },
        now
      );
      return { ok: true, state: next };
    }

    case 'DECLINE_PROPERTY': {
      if (!isCurrent || next.phase !== 'buy_or_auction' || next.pendingBuyTile === null) {
        return { ok: false, error: 'Không có bất động sản nào đang chờ quyết định.', state };
      }
      const tileIndex = next.pendingBuyTile;
      startAuction(next, tileIndex, now, null);
      return { ok: true, state: next };
    }

    case 'PLACE_BID': {
      if (next.phase !== 'auction' || !next.auction) {
        return { ok: false, error: 'Hiện không có phiên đấu giá nào.', state };
      }
      const auction = next.auction;
      if (auction.passedIds.includes(playerId)) {
        return { ok: false, error: 'Bạn đã bỏ lượt phiên đấu giá này.', state };
      }
      if (auction.highestBidderId === playerId) {
        return { ok: false, error: 'Bạn đang là người trả giá cao nhất.', state };
      }
      const amount = Math.floor(Number(action.amount));
      const minBid = Math.max(1, auction.highestBid + 1);
      if (!Number.isFinite(amount) || amount < minBid) {
        return {
          ok: false,
          error: `Giá đặt tối thiểu là ${formatMoney(minBid)}.`,
          state,
        };
      }
      if (amount > player.cash) {
        return { ok: false, error: 'Bạn không đủ tiền mặt cho mức giá này.', state };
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
      return { ok: true, state: next };
    }

    case 'PASS_AUCTION': {
      if (next.phase !== 'auction' || !next.auction) {
        return { ok: false, error: 'Hiện không có phiên đấu giá nào.', state };
      }
      const auction = next.auction;
      if (auction.highestBidderId === playerId) {
        return {
          ok: false,
          error: 'Bạn đang dẫn đầu đấu giá nên không thể bỏ lượt.',
          state,
        };
      }
      if (auction.passedIds.includes(playerId)) {
        return { ok: false, error: 'Bạn đã bỏ lượt rồi.', state };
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
      return { ok: true, state: next };
    }

    case 'ACK_CARD': {
      if (next.phase !== 'card_reveal' || !next.pendingCard) {
        return { ok: false, error: 'Không có thẻ nào đang chờ xác nhận.', state };
      }
      if (next.pendingCard.playerId !== playerId) {
        return { ok: false, error: 'Chỉ người rút thẻ mới có thể tiếp tục.', state };
      }
      const { card } = next.pendingCard;
      next.pendingCard = null;
      executeCardEffect(next, player, card, now);
      return { ok: true, state: next };
    }

    case 'ROLL_UTILITY': {
      if (next.phase !== 'utility_roll' || !next.pendingUtility) {
        return { ok: false, error: 'Không cần tung xúc xắc tiện ích lúc này.', state };
      }
      if (next.pendingUtility.playerId !== playerId) {
        return { ok: false, error: 'Chưa đến lượt bạn tung xúc xắc.', state };
      }
      const { tileIndex, ownerId, multiplier } = next.pendingUtility;
      next.pendingUtility = null;
      const [d1, d2] = rollDice(opts);
      const total = d1 + d2;
      next.dice = [d1, d2];
      const rent = total * multiplier;
      const tile = TILES[tileIndex];
      pushEvent(
        next,
        'roll',
        `${player.name} tung ${d1}–${d2} (${total}) → tiền thuê ${tile.name} là ${formatMoney(rent)} (×${multiplier})!`,
        { playerId: player.id, dice: [d1, d2], isDouble: d1 === d2 },
        now
      );
      chargePlayer(next, player, rent, ownerId, `thuê ${tile.name} (×${multiplier})`, {
        now,
        eventKind: 'rent',
        tileIndex,
        resumePhase: 'post_roll',
      });
      return { ok: true, state: next };
    }

    case 'BUILD_HOUSE': {
      const tileIndex = Number(action.tileIndex);
      const check = canBuildOn(next, playerId, tileIndex);
      if (!check.ok) {
        return { ok: false, error: check.reason || 'Không thể xây nhà.', state };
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
      pushEvent(
        next,
        'build',
        isHotel
          ? `${player.name} nâng cấp Khách Sạn tại ${tile.name} (${formatMoney(cost)})!`
          : `${player.name} xây nhà thứ ${prop.houses} tại ${tile.name} (${formatMoney(cost)}).`,
        { playerId: player.id, tileIndex, amount: cost },
        now
      );
      return { ok: true, state: next };
    }

    case 'SELL_HOUSE': {
      const tileIndex = Number(action.tileIndex);
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];

      // Emergency group strip when breaking a hotel during a bank house shortage (< 4 houses left)
      if (action.stripGroup && tile?.type === 'property' && prop?.ownerId === playerId) {
        const gate = isPropertyActionAllowed(next, playerId, true);
        if (!gate.ok) {
          return { ok: false, error: gate.reason || 'Không thể bán nhà.', state };
        }
        const groupIndices = getGroupTiles(tile.group);
        let refund = 0;
        let removed = 0;
        for (const gIdx of groupIndices) {
          const gp = next.properties[gIdx];
          if (gp && gp.ownerId === playerId && gp.houses > 0) {
            refund += gp.houses * ((TILES[gIdx].houseCost ?? 0) / 2);
            removed += gp.houses;
            returnBuildingsToBank(next, gp);
          }
        }
        if (removed === 0) {
          return { ok: false, error: 'Nhóm màu này không có nhà để bán.', state };
        }
        player.cash += refund;
        pushEvent(
          next,
          'sell',
          `${player.name} bán toàn bộ công trình nhóm ${GROUP_NAMES[tile.group] ?? tile.group}, thu về ${formatMoney(refund)}.`,
          { playerId: player.id, tileIndex, amount: refund },
          now
        );
        return { ok: true, state: next };
      }

      const check = canSellOn(next, playerId, tileIndex);
      if (!check.ok) {
        return { ok: false, error: check.reason || 'Không thể bán nhà.', state };
      }
      const refund = (tile.houseCost ?? 0) / 2;
      const wasHotel = prop.houses === 5;
      if (wasHotel) {
        prop.houses = 4;
        next.bankHotels += 1;
        next.bankHouses -= 4;
      } else {
        prop.houses -= 1;
        next.bankHouses += 1;
      }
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
      return { ok: true, state: next };
    }

    case 'MORTGAGE': {
      const tileIndex = Number(action.tileIndex);
      const check = canMortgage(next, playerId, tileIndex);
      if (!check.ok) {
        return { ok: false, error: check.reason || 'Không thể thế chấp.', state };
      }
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];
      const value = tile.mortgage ?? 0;
      prop.mortgaged = true;
      player.cash += value;
      pushEvent(
        next,
        'mortgage',
        `${player.name} thế chấp ${tile.name}, nhận ${formatMoney(value)}.`,
        { playerId: player.id, tileIndex, amount: value },
        now
      );
      return { ok: true, state: next };
    }

    case 'UNMORTGAGE': {
      const tileIndex = Number(action.tileIndex);
      const check = canUnmortgage(next, playerId, tileIndex);
      if (!check.ok) {
        return { ok: false, error: check.reason || 'Không thể chuộc tài sản.', state };
      }
      const tile = TILES[tileIndex];
      const prop = next.properties[tileIndex];
      const cost = getUnmortgageCost(tile);
      player.cash -= cost;
      prop.mortgaged = false;
      pushEvent(
        next,
        'unmortgage',
        `${player.name} chuộc lại ${tile.name} với giá ${formatMoney(cost)}.`,
        { playerId: player.id, tileIndex, amount: cost },
        now
      );
      return { ok: true, state: next };
    }

    case 'PROPOSE_TRADE': {
      if (next.phase === 'auction') {
        return { ok: false, error: 'Không thể tạo giao dịch khi đang đấu giá.', state };
      }
      const outgoingCount = next.trades.filter((t) => t.fromId === playerId).length;
      if (outgoingCount >= MAX_OUTGOING_TRADES) {
        return {
          ok: false,
          error: 'Bạn đã gửi tối đa 5 lời mời giao dịch đang chờ.',
          state,
        };
      }
      const check = validateTradeTerms(next, playerId, action.toId, action);
      if (!check.ok) {
        return { ok: false, error: check.error, state };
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
      return { ok: true, state: next };
    }

    case 'CANCEL_TRADE': {
      if (next.phase === 'auction') {
        return { ok: false, error: 'Không thể hủy giao dịch khi đang đấu giá.', state };
      }
      const idx = next.trades.findIndex((t) => t.id === action.tradeId);
      if (idx === -1) {
        return { ok: false, error: 'Lời mời giao dịch không tồn tại.', state };
      }
      if (next.trades[idx].fromId !== playerId) {
        return { ok: false, error: 'Chỉ người gửi mới có thể hủy lời mời.', state };
      }
      next.trades.splice(idx, 1);
      return { ok: true, state: next };
    }

    case 'RESPOND_TRADE': {
      if (next.phase === 'auction') {
        return { ok: false, error: 'Không thể phản hồi giao dịch khi đang đấu giá.', state };
      }
      const idx = next.trades.findIndex((t) => t.id === action.tradeId);
      if (idx === -1) {
        return { ok: false, error: 'Lời mời giao dịch không còn tồn tại.', state };
      }
      const trade = next.trades[idx];
      if (trade.toId !== playerId) {
        return { ok: false, error: 'Bạn không phải người nhận lời mời này.', state };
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
        return { ok: true, state: next };
      }

      const check = validateTradeTerms(next, trade.fromId, trade.toId, trade);
      if (!check.ok) {
        next.trades.splice(idx, 1);
        return { ok: false, error: check.error, state };
      }

      const sender = getPlayer(next, trade.fromId);
      const receiver = player;

      const receiverInterest = calcMortgageInterestForTiles(next, trade.offerTiles);
      const senderInterest = calcMortgageInterestForTiles(next, trade.requestTiles);
      const senderPostCash = sender.cash - trade.offerCash + trade.requestCash;
      const receiverPostCash = receiver.cash + trade.offerCash - trade.requestCash;

      if (receiverPostCash < receiverInterest) {
        return {
          ok: false,
          error: `${receiver.name} không đủ tiền trả 10% lãi thế chấp (${formatMoney(receiverInterest)}) khi nhận ô đang cầm cố.`,
          state,
        };
      }
      if (senderPostCash < senderInterest) {
        return {
          ok: false,
          error: `${sender.name} không đủ tiền trả 10% lãi thế chấp (${formatMoney(senderInterest)}) khi nhận ô đang cầm cố.`,
          state,
        };
      }

      // Execute swap
      sender.cash = senderPostCash - senderInterest;
      receiver.cash = receiverPostCash - receiverInterest;

      for (const tIdx of trade.offerTiles) {
        next.properties[tIdx].ownerId = receiver.id;
      }
      for (const tIdx of trade.requestTiles) {
        next.properties[tIdx].ownerId = sender.id;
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
      // Remove any remaining trades whose assets are no longer owned
      const movedTiles = new Set([...trade.offerTiles, ...trade.requestTiles]);
      next.trades = next.trades.filter(
        (other) =>
          !other.offerTiles.some((t) => movedTiles.has(t)) &&
          !other.requestTiles.some((t) => movedTiles.has(t))
      );

      let note = '';
      if (receiverInterest > 0 || senderInterest > 0) {
        const parts = [];
        if (receiverInterest > 0) {
          parts.push(`${receiver.name} trả ${formatMoney(receiverInterest)} lãi 10%`);
        }
        if (senderInterest > 0) {
          parts.push(`${sender.name} trả ${formatMoney(senderInterest)} lãi 10%`);
        }
        note = ` (${parts.join(', ')})`;
      }

      pushEvent(
        next,
        'trade_accept',
        `${sender.name} và ${receiver.name} giao dịch thành công!${note}`,
        { playerId: receiver.id, targetPlayerId: sender.id },
        now
      );
      return { ok: true, state: next };
    }

    case 'PAY_DEBT': {
      if (next.phase !== 'debt' || !next.pendingDebt) {
        return { ok: false, error: 'Bạn không có khoản nợ nào cần trả.', state };
      }
      const debt = next.pendingDebt;
      if (debt.playerId !== playerId) {
        return { ok: false, error: 'Khoản nợ này thuộc về người chơi khác.', state };
      }
      if (player.cash < debt.amount) {
        return {
          ok: false,
          error: `Còn thiếu ${formatMoney(debt.amount - player.cash)}. Hãy bán nhà, thế chấp hoặc giao dịch.`,
          state,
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
        return { ok: true, state: next };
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
        if (debt.toPot && next.rules.freeParkingPot) {
          next.freeParkingPot += debt.amount;
        }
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
      return { ok: true, state: next };
    }

    case 'DECLARE_BANKRUPTCY': {
      if (next.phase !== 'debt' || !next.pendingDebt) {
        return { ok: false, error: 'Chỉ có thể tuyên bố phá sản khi đang nợ.', state };
      }
      const debt = next.pendingDebt;
      if (debt.playerId !== playerId) {
        return { ok: false, error: 'Khoản nợ này thuộc về người chơi khác.', state };
      }
      handleBankruptcy(next, player, debt, now);
      return { ok: true, state: next };
    }

    case 'END_TURN': {
      if (!isCurrent || next.phase !== 'post_roll') {
        return { ok: false, error: 'Chưa thể kết thúc lượt lúc này.', state };
      }
      if (next.canRollAgain) {
        return { ok: false, error: 'Bạn vừa tung được đôi, hãy tung tiếp!', state };
      }
      advanceTurn(next, now);
      return { ok: true, state: next };
    }

    default:
      return { ok: false, error: `Hành động không hỗ trợ: ${action.type}.`, state };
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
  const prop = state.properties[tileIndex];
  if (!tile || !isOwnable(tile)) return 0;
  const base = prop?.mortgaged
    ? (tile.price ?? 0) * 0.5 - (receiving ? getMortgageInterest(tile) : 0)
    : tile.price ?? 0;
  const mult =
    /** @type {Record<string, number>} */ (BOT_GROUP_PRIORITY)[tile.group] ?? 1;
  let val = base * mult;
  if (receiving && wouldCompleteGroup(state, viewerId, tileIndex)) {
    val *= 1.6;
  }
  return val;
}

/**
 * Choose a single valid action for a bot player, or null if it has nothing to do.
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
    const targetVal = Math.round((tile.price ?? 0) * Math.max(0.85, Math.min(1.15, ratio + jitter)));
    const reserve = completes ? 20 : 120;
    const maxBid = Math.min(targetVal, Math.max(0, bot.cash - reserve));
    const minBid = Math.max(1, auction.highestBid + 1);
    if (minBid <= maxBid && minBid <= bot.cash) {
      const step = maxBid - minBid >= 60 ? 10 : maxBid - minBid >= 20 ? 5 : 1;
      const amount = Math.min(maxBid, bot.cash, Math.max(minBid, auction.highestBid + step));
      return { type: 'PLACE_BID', amount };
    }
    return { type: 'PASS_AUCTION' };
  }

  // 2. Debt resolution (even if not current player, e.g. creditor owing 10% mortgage interest)
  if (state.phase === 'debt' && state.pendingDebt?.playerId === botId) {
    if (bot.cash >= state.pendingDebt.amount) {
      return { type: 'PAY_DEBT' };
    }
    // Sell a house from lowest-priority owned group first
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
    // Mortgage a property (prefer singletons not in a complete set)
    const mortgageCandidates = owned
      .filter((idx) => canMortgage(state, botId, idx).ok)
      .sort((a, b) => {
        const aFull =
          TILES[a].group && hasFullGroup(state, botId, TILES[a].group) ? 1 : 0;
        const bFull =
          TILES[b].group && hasFullGroup(state, botId, TILES[b].group) ? 1 : 0;
        if (aFull !== bFull) return aFull - bFull;
        return (TILES[a].mortgage ?? 0) - (TILES[b].mortgage ?? 0);
      });
    if (mortgageCandidates.length > 0) {
      return { type: 'MORTGAGE', tileIndex: mortgageCandidates[0] };
    }
    return { type: 'DECLARE_BANKRUPTCY' };
  }

  // 3. Respond to incoming pending trades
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
    const inInterest = calcMortgageInterestForTiles(state, incomingTrade.offerTiles);
    const outInterest = calcMortgageInterestForTiles(state, incomingTrade.requestTiles);
    const sender = getPlayer(state, incomingTrade.fromId);
    const botPostCash = bot.cash + incomingTrade.offerCash - incomingTrade.requestCash;
    const senderPostCash =
      (sender?.cash ?? 0) - incomingTrade.offerCash + incomingTrade.requestCash;
    if (botPostCash < inInterest || senderPostCash < outInterest) {
      return { type: 'RESPOND_TRADE', tradeId: incomingTrade.id, accept: false };
    }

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
    const accept =
      inVal >= outVal * 1.05 && botPostCash - inInterest >= 50;
    return { type: 'RESPOND_TRADE', tradeId: incomingTrade.id, accept };
  }

  // 4. Turn-owner actions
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

  if (state.phase === 'pre_roll') {
    if (bot.inJail) {
      let opponentBuildings = 0;
      for (const tile of TILES) {
        if (!isOwnable(tile)) continue;
        const prop = state.properties[tile.index];
        if (prop?.ownerId && prop.ownerId !== botId) {
          opponentBuildings += prop.houses;
        }
      }
      const lateGame = opponentBuildings >= 6;
      if (!lateGame) {
        if (bot.jailCards.length > 0) return { type: 'USE_JAIL_CARD' };
        if (bot.cash >= 250) return { type: 'PAY_JAIL_FINE' };
      } else if (bot.jailTurns >= 2 && bot.jailCards.length > 0) {
        return { type: 'USE_JAIL_CARD' };
      }
    }
    return { type: 'ROLL_DICE' };
  }

  if (state.phase === 'post_roll') {
    const owned = getOwnedTileIndices(state, botId);

    // Unmortgage when comfortably rich
    for (const idx of owned) {
      const check = canUnmortgage(state, botId, idx);
      if (check.ok && bot.cash >= (check.cost ?? 0) + 250) {
        return { type: 'UNMORTGAGE', tileIndex: idx };
      }
    }

    // Build houses/hotels on highest-priority full groups when rich
    const sortedGroups = [...COLOR_GROUPS].sort(
      (a, b) =>
        (/** @type {Record<string, number>} */ (BOT_GROUP_PRIORITY)[b] ?? 1) -
        (/** @type {Record<string, number>} */ (BOT_GROUP_PRIORITY)[a] ?? 1)
    );
    for (const group of sortedGroups) {
      if (!hasFullGroup(state, botId, group)) continue;
      for (const idx of getGroupTiles(group)) {
        const check = canBuildOn(state, botId, idx);
        if (check.ok && bot.cash >= (check.cost ?? 0) + 220) {
          return { type: 'BUILD_HOUSE', tileIndex: idx };
        }
      }
    }

    if (state.canRollAgain) {
      return { type: 'ROLL_DICE' };
    }
    return { type: 'END_TURN' };
  }

  return null;
}
