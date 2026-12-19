import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  AIRPORT_INDEX,
  BANK_HOTELS,
  BANK_HOUSES,
  BOARD_SIZE,
  FESTIVAL_INDEX,
  GO_SALARY,
  INCOME_TAX,
  JAIL_FINE,
  JAIL_INDEX,
  LUXURY_TAX,
  STARTING_CASH,
  TILES,
  isOwnable,
} from '../shared/boardData.js';
import { CHANCE_CARDS, COMMUNITY_CARDS } from '../shared/cardsData.js';
import {
  ACCESSORIES,
  BOT_NAMES,
  DEFAULT_AVATAR,
  EMOTES,
  EXPRESSIONS,
  HATS,
  OUTFITS,
  PALETTES,
  PRESETS,
  RING_COLORS,
  SPECIES,
  sanitizeAvatar,
} from '../shared/cosmetics.js';
import {
  DEFAULT_RULES,
  applyAction,
  calculateRent,
  canBuildOn,
  canMortgage,
  canSellOn,
  canSellPropertyToBank,
  canUnmortgage,
  chooseBotAction,
  createInitialGameState,
  getEffectiveRent,
  getMaxLiquidationValue,
  getNetWorth,
  getPropertyBankSellValue,
  hasFullGroup,
  tickAuction,
  tickTurnTimer,
} from '../shared/engine.js';
import {
  createRoomController,
  generateRoomCode,
} from '../shared/roomController.js';

function makePlayers(count = 2, allBots = false) {
  const names = ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khoa'];
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: names[i],
    avatar: { ...DEFAULT_AVATAR, ringColor: RING_COLORS[i % RING_COLORS.length].id },
    isBot: allBots,
    connected: true,
  }));
}

function makeSeededRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function mustApply(state, playerId, action, opts = {}) {
  const res = applyAction(state, playerId, action, { now: 1000, ...opts });
  assert.equal(
    res.ok,
    true,
    `Expected action ${action.type} by ${playerId} to succeed, got: ${res.ok ? '' : res.error}`
  );
  return res.state;
}

describe('Board data — Hasbro Gaming Monopoly Classic C1009 + Airport & Festival corners', () => {
  it('has 40 indexed spaces, exact official constants, and Airport/Festival corners', () => {
    assert.equal(TILES.length, BOARD_SIZE);
    assert.equal(BOARD_SIZE, 40);
    assert.equal(STARTING_CASH, 1500);
    assert.equal(GO_SALARY, 200);
    assert.equal(JAIL_INDEX, 10);
    assert.equal(AIRPORT_INDEX, 20);
    assert.equal(FESTIVAL_INDEX, 30);
    assert.equal(JAIL_FINE, 50);
    assert.equal(INCOME_TAX, 200);
    assert.equal(LUXURY_TAX, 100);
    assert.equal(BANK_HOUSES, 32);
    assert.equal(BANK_HOTELS, 12);

    TILES.forEach((tile, idx) => {
      assert.equal(tile.index, idx);
    });
    const ownables = TILES.filter(isOwnable);
    assert.equal(ownables.length, 28); // 22 streets + 4 RR + 2 utilities

    // Corner upgrades
    assert.equal(TILES[20].type, 'airport');
    assert.equal(TILES[20].name, 'Sân Bay');
    assert.equal(TILES[20].shortName, 'SÂN BAY');

    assert.equal(TILES[30].type, 'festival');
    assert.equal(TILES[30].name, 'Tổ Chức Giải Đấu');
    assert.equal(TILES[30].shortName, 'GIẢI ĐẤU');
  });

  it('preserves 100% exact Hasbro Classic C1009 prices, house costs, rents, and taxes', () => {
    assert.equal(TILES[1].name, 'Mediterranean Avenue');
    assert.equal(TILES[1].price, 60);
    assert.equal(TILES[1].houseCost, 50);
    assert.deepEqual(TILES[1].rents, [2, 10, 30, 90, 160, 250]);

    assert.equal(TILES[3].name, 'Baltic Avenue');
    assert.equal(TILES[3].price, 60);
    assert.deepEqual(TILES[3].rents, [4, 20, 60, 180, 320, 450]);

    assert.equal(TILES[4].taxAmount, 200);
    assert.equal(TILES[38].taxAmount, 100);

    // Connecticut 2H = $100
    assert.equal(TILES[9].price, 120);
    assert.equal(TILES[9].houseCost, 50);
    assert.equal(TILES[9].rents[2], 100);

    assert.equal(TILES[11].name, 'St. Charles Place');
    assert.equal(TILES[11].price, 140);
    assert.equal(TILES[11].houseCost, 100);
    assert.deepEqual(TILES[11].rents, [10, 50, 150, 450, 625, 750]);

    assert.equal(TILES[24].name, 'Illinois Avenue');
    assert.equal(TILES[24].price, 240);
    assert.equal(TILES[24].houseCost, 150);
    assert.deepEqual(TILES[24].rents, [20, 100, 300, 750, 925, 1100]);

    // Park Place $350, houseCost $200
    assert.equal(TILES[37].price, 350);
    assert.equal(TILES[37].houseCost, 200);

    // Boardwalk $400, hotel $2000
    assert.equal(TILES[39].price, 400);
    assert.equal(TILES[39].houseCost, 200);
    assert.equal(TILES[39].rents[5], 2000);

    // Railroads $200, Utilities $150
    for (const rr of [5, 15, 25, 35]) assert.equal(TILES[rr].price, 200);
    for (const ut of [12, 28]) assert.equal(TILES[ut].price, 150);
  });
});

describe('Cards & Cosmetics catalogs', () => {
  it('has 16 Chance (2 nearest RR) and 16 Community Chest (School fees $50)', () => {
    assert.equal(CHANCE_CARDS.length, 16);
    assert.equal(COMMUNITY_CARDS.length, 16);

    const nearestRR = CHANCE_CARDS.filter(
      (c) => c.effect.type === 'advanceNearest' && c.effect.targetType === 'railroad'
    );
    assert.equal(nearestRR.length, 2);

    const school = COMMUNITY_CARDS.find((c) => c.id === 'community_school');
    assert.ok(school);
    assert.equal(school.effect.amount, -50);
  });

  it('has expected cosmetic catalog sizes and sanitizes untrusted avatars', () => {
    assert.equal(SPECIES.length, 6);
    assert.equal(PALETTES.length, 8);
    assert.equal(EXPRESSIONS.length, 6);
    assert.equal(HATS.length, 10);
    assert.equal(OUTFITS.length, 10);
    assert.equal(ACCESSORIES.length, 8);
    assert.equal(RING_COLORS.length, 6);
    assert.equal(PRESETS.length, 4);
    assert.equal(EMOTES.length, 8);
    assert.equal(BOT_NAMES.length, 8);

    const clean = sanitizeAvatar({ species: 'dragon', hat: 'crown', ringColor: 'bad' });
    assert.equal(clean.species, DEFAULT_AVATAR.species);
    assert.equal(clean.hat, 'crown');
    assert.equal(clean.ringColor, DEFAULT_AVATAR.ringColor);
  });
});

describe('Movement, GO, Doubles, and Jail rules', () => {
  it('moves token, increments laps, and pays $200 when passing GO', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000, shuffleDecks: false });
    assert.equal(state.players[0].laps, 0);
    // Starting at 0 and rolling 5 does NOT pass GO -> laps stays 0
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 3] });
    assert.equal(state.players[0].position, 5);
    assert.equal(state.players[0].laps, 0);
    assert.equal(state.players[0].cash, 1500);

    // Passing GO from 38 -> 3 increments laps to 1 and pays +$200
    state.phase = 'pre_roll';
    state.pendingBuyTile = null;
    state.players[0].position = 38;
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 3] });
    assert.equal(state.players[0].position, 3);
    assert.equal(state.players[0].laps, 1);
    assert.equal(state.players[0].cash, 1700);
    assert.equal(state.phase, 'buy_or_auction');
    assert.equal(state.pendingBuyTile, 3);
  });

  it('sends player to Jail on 3 consecutive doubles without moving', () => {
    let state = createInitialGameState(
      makePlayers(2),
      { freeBuild: false },
      { now: 1000, shuffleDecks: false }
    );
    // Own 6 and 12 (not full set) so landing goes straight to post_roll
    state.properties[6].ownerId = 'p1';
    state.properties[12].ownerId = 'p1';

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [3, 3] });
    assert.equal(state.players[0].position, 6);
    assert.equal(state.canRollAgain, true);
    assert.equal(state.doublesCount, 1);

    // Cannot end turn while canRollAgain is true
    const badEnd = applyAction(state, 'p1', { type: 'END_TURN' });
    assert.equal(badEnd.ok, false);

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [3, 3] });
    assert.equal(state.players[0].position, 12);
    assert.equal(state.canRollAgain, true);
    assert.equal(state.doublesCount, 2);

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 2] });
    assert.equal(state.players[0].position, JAIL_INDEX);
    assert.equal(state.players[0].inJail, true);
    assert.equal(state.canRollAgain, false);
    assert.equal(state.phase, 'post_roll');
  });

  it('escaping Jail on doubles ends extra roll entitlement', () => {
    let state = createInitialGameState(makePlayers(2), { freeBuild: false }, { now: 1000 });
    state.players[0].position = JAIL_INDEX;
    state.players[0].inJail = true;
    state.properties[16].ownerId = 'p1';

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [3, 3] });
    assert.equal(state.players[0].inJail, false);
    assert.equal(state.players[0].position, 16);
    assert.equal(state.canRollAgain, false);
    assert.equal(state.phase, 'post_roll');
  });

  it('forces $50 fine and moves on 3rd failed Jail roll', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    state.players[0].position = JAIL_INDEX;
    state.players[0].inJail = true;
    state.players[0].jailTurns = 2;
    state.properties[15].ownerId = 'p1';

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 3] });
    assert.equal(state.players[0].inJail, false);
    assert.equal(state.players[0].cash, 1450);
    assert.equal(state.players[0].position, 15);
  });

  it('enters debt on 3rd failed Jail roll if cash < $50, sells property to bank, then moves', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    state.players[0].position = JAIL_INDEX;
    state.players[0].inJail = true;
    state.players[0].jailTurns = 2;
    state.players[0].cash = 20;
    state.properties[1].ownerId = 'p1'; // Bank sell value = $30
    state.properties[15].ownerId = 'p1';

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 3] });
    assert.equal(state.phase, 'debt');
    assert.equal(state.pendingDebt.amount, 50);

    state = mustApply(state, 'p1', { type: 'SELL_PROPERTY_BANK', tileIndex: 1 });
    assert.equal(state.players[0].cash, 50);
    assert.equal(state.properties[1].ownerId, null);

    state = mustApply(state, 'p1', { type: 'PAY_DEBT' });
    assert.equal(state.players[0].inJail, false);
    assert.equal(state.players[0].cash, 0);
    assert.equal(state.players[0].position, 15);
    assert.equal(state.phase, 'post_roll');
  });

  it('allows paying $50 fine and handles full Thẻ Miễn Tù lifecycle (draw -> use -> 3rd-roll auto-consume)', () => {
    let state = createInitialGameState(makePlayers(2), { turnSeconds: 25 }, { now: 1000 });
    state.players[0].position = JAIL_INDEX;
    state.players[0].inJail = true;

    state = mustApply(state, 'p1', { type: 'PAY_JAIL_FINE' }, { now: 2000 });
    assert.equal(state.players[0].inJail, false);
    assert.equal(state.players[0].cash, 1450);
    assert.equal(state.phase, 'pre_roll');

    // 1. Drawing Thẻ Miễn Tù emits jail_card_gain (NOT jail_free!) and stores card
    state.players[0].position = 5;
    state.chanceDeck = ['chance_jail_free', ...state.chanceDeck.filter((id) => id !== 'chance_jail_free')];
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 1], now: 3000 }); // tile 7 Chance
    assert.equal(state.phase, 'card_reveal');
    state = mustApply(state, 'p1', { type: 'ACK_CARD' }, { now: 3500 });
    assert.deepEqual(state.players[0].jailCards, ['chance']);
    const gainEv = state.recentEvents[state.recentEvents.length - 1];
    assert.equal(gainEv.kind, 'jail_card_gain');
    assert.ok(gainEv.text.includes('Thẻ Miễn Tù'));
    assert.ok(!state.chanceDeck.includes('chance_jail_free'));

    // 2. Entering Jail while holding a card still puts player inJail, then USE_JAIL_CARD consumes 1 card, returns to deck, refreshes timer
    state.players[0].inJail = true;
    state.players[0].position = JAIL_INDEX;
    state.players[0].jailTurns = 0;
    state.phase = 'pre_roll';
    state = mustApply(state, 'p1', { type: 'USE_JAIL_CARD' }, { now: 5000 });
    assert.equal(state.players[0].inJail, false);
    assert.equal(state.players[0].jailTurns, 0);
    assert.equal(state.players[0].jailCards.length, 0);
    assert.equal(state.chanceDeck[state.chanceDeck.length - 1], 'chance_jail_free');
    assert.equal(state.actionDeadline, 5000 + 25_000);
    const useEv = state.recentEvents[state.recentEvents.length - 1];
    assert.equal(useEv.kind, 'jail_free');
    assert.equal(useEv.cardUsed, true);
    assert.equal(useEv.amount, 1);
    assert.ok(useEv.text.includes('còn 0 thẻ'));

    // 3. On 3rd failed jail roll while holding a card (even with $0 cash), auto-consumes 1 card instead of $50 fine/debt
    state.players[0].position = JAIL_INDEX;
    state.players[0].inJail = true;
    state.players[0].jailTurns = 2;
    state.players[0].cash = 0;
    state.communityDeck = state.communityDeck.filter((id) => id !== 'community_jail_free');
    state.players[0].jailCards.push('community');
    state.properties[15].ownerId = 'p1';

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 3], now: 8000 });
    assert.equal(state.players[0].inJail, false);
    assert.equal(state.players[0].jailTurns, 0);
    assert.equal(state.players[0].jailCards.length, 0);
    assert.equal(state.players[0].cash, 0); // No $50 charge, no debt!
    assert.equal(state.players[0].position, 15);
    assert.equal(state.phase, 'post_roll');
    assert.equal(state.communityDeck[state.communityDeck.length - 1], 'community_jail_free');
    const autoUseEv = state.recentEvents.find(
      (e) => e.kind === 'jail_free' && e.cardUsed === true && e.time === 8000
    );
    assert.ok(autoUseEv);
  });
});

describe('Corner Tile 20 — Airport (Sân Bay)', () => {
  it('sets atAirport on landing (even on doubles), enters airport_select next turn, and pays +$200 when flying past GO', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    state.players[0].position = 12;

    // Roll doubles [4, 4] -> Tile 20 (Airport): flight saved for NEXT turn, canRollAgain = false
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [4, 4], now: 2000 });
    assert.equal(state.players[0].position, AIRPORT_INDEX);
    assert.equal(state.players[0].atAirport, true);
    assert.equal(state.canRollAgain, false);
    assert.equal(state.phase, 'post_roll');
    assert.ok(state.recentEvents.some((e) => e.kind === 'airport_ready'));

    // End p1's turn, run p2's turn -> back to p1
    state = mustApply(state, 'p1', { type: 'END_TURN' }, { now: 3000 });
    state.properties[5].ownerId = 'p2';
    state = mustApply(state, 'p2', { type: 'ROLL_DICE' }, { dice: [2, 3], now: 4000 });
    state = mustApply(state, 'p2', { type: 'END_TURN' }, { now: 5000 });

    // p1's turn starts directly in airport_select!
    assert.equal(state.currentPlayerIndex, 0);
    assert.equal(state.phase, 'airport_select');

    // Cannot fly to Airport tile itself
    assert.equal(applyAction(state, 'p1', { type: 'FLY_TO_TILE', tileIndex: 20 }).ok, false);

    // Fly to Reading Railroad (#5 < 20) -> passes GO (+$200, laps +1) and pays rent ($25) to p2!
    const cashBefore = state.players[0].cash;
    assert.equal(state.players[0].laps, 0);
    state = mustApply(state, 'p1', { type: 'FLY_TO_TILE', tileIndex: 5 }, { now: 6000 });
    assert.equal(state.players[0].atAirport, false);
    assert.equal(state.players[0].position, 5);
    assert.equal(state.players[0].laps, 1);
    assert.equal(state.lastMove.reason, 'airport');
    assert.equal(state.lastMove.passedGo, true);
    assert.equal(state.players[0].cash, cashBefore + 200 - 25);
    assert.ok(state.recentEvents.some((e) => e.kind === 'airport_fly'));
    assert.ok(state.recentEvents.some((e) => e.kind === 'pass_go'));
    assert.equal(state.phase, 'post_roll');
  });

  it('does not award GO salary or lap when flying to tile > 20, and allows normal ROLL_DICE in airport_select', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    state.players[0].position = AIRPORT_INDEX;
    state.players[0].atAirport = true;
    state.phase = 'airport_select';

    // Branch A: Fly to Boardwalk (39 > 20) -> no +$200, laps stays 0, enters buy_or_auction
    const flew = mustApply(state, 'p1', { type: 'FLY_TO_TILE', tileIndex: 39 });
    assert.equal(flew.players[0].position, 39);
    assert.equal(flew.players[0].laps, 0);
    assert.equal(flew.players[0].cash, 1500);
    assert.equal(flew.lastMove.passedGo, false);
    assert.equal(flew.phase, 'buy_or_auction');

    // Branch B: Choose to ROLL_DICE instead of flying
    const rolled = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 3] });
    assert.equal(rolled.players[0].atAirport, false);
    assert.equal(rolled.players[0].position, 24);
    assert.equal(rolled.phase, 'buy_or_auction');
  });
});

describe('Corner Tile 30 — Tổ Chức Giải Đấu (Festival)', () => {
  it('goes to post_roll when landing with 0 properties', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    state.players[0].position = 25;
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 3] }); // tile 30
    assert.equal(state.players[0].position, FESTIVAL_INDEX);
    assert.equal(state.phase, 'post_roll');
    assert.equal(state.festival, null);
  });

  it('escalates multiplier ×2 -> ×3 -> ×4 -> ×5 across hosts and multiplies rent until relocated or sold to bank', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    state.properties[39].ownerId = 'p1'; // Boardwalk base rent $50
    state.properties[5].ownerId = 'p2'; // Reading RR base rent $25

    // 1st host (p1) -> ×2
    state.players[0].position = 25;
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 3] }); // 30
    assert.equal(state.phase, 'festival_select');
    // Cannot pick tile owned by p2
    assert.equal(applyAction(state, 'p1', { type: 'SELECT_FESTIVAL_TILE', tileIndex: 5 }).ok, false);

    state = mustApply(state, 'p1', { type: 'SELECT_FESTIVAL_TILE', tileIndex: 39 });
    assert.equal(state.phase, 'post_roll');
    assert.deepEqual(state.festival, {
      tileIndex: 39,
      hostPlayerId: 'p1',
      multiplier: 2,
      hostCount: 1,
    });
    assert.equal(calculateRent(state, 39, 0, 1), 100); // $50 * 2
    assert.equal(getEffectiveRent(state, 39), 100);

    // 2nd host (p2) -> moves festival to RR #5 with ×3!
    state = mustApply(state, 'p1', { type: 'END_TURN' });
    state.players[1].position = 26;
    state = mustApply(state, 'p2', { type: 'ROLL_DICE' }, { dice: [1, 3] }); // 30
    state = mustApply(state, 'p2', { type: 'SELECT_FESTIVAL_TILE', tileIndex: 5 });
    assert.equal(state.festival.tileIndex, 5);
    assert.equal(state.festival.multiplier, 3);
    assert.equal(calculateRent(state, 39, 0, 1), 50); // Boardwalk back to normal
    assert.equal(calculateRent(state, 5, 0, 1), 75); // $25 * 3

    // 3rd host -> ×4, 4th host -> ×5, 5th host -> stays capped at ×5
    state.phase = 'festival_select';
    state = mustApply(state, 'p2', { type: 'SELECT_FESTIVAL_TILE', tileIndex: 5 });
    assert.equal(state.festival.multiplier, 4);
    state.phase = 'festival_select';
    state = mustApply(state, 'p2', { type: 'SELECT_FESTIVAL_TILE', tileIndex: 5 });
    assert.equal(state.festival.multiplier, 5);
    state.phase = 'festival_select';
    state = mustApply(state, 'p2', { type: 'SELECT_FESTIVAL_TILE', tileIndex: 5 });
    assert.equal(state.festival.multiplier, 5);
    assert.equal(getEffectiveRent(state, 5), 125); // $25 * 5

    // Selling festival tile to Bank clears festival
    state = mustApply(state, 'p2', { type: 'SELL_PROPERTY_BANK', tileIndex: 5 });
    assert.equal(state.festival, null);
  });
});

describe('Upgrade Rules — Lap 1 Gate, On-Tile-Only, boughtTileThisTurn, and Bank Shortage', () => {
  it('blocks BUILD_HOUSE and skips upgrade_prompt on Lap 1 (laps === 0), then unlocks after passing GO (roll, Chance, Airport)', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    assert.equal(state.rules.freeBuild, true);
    assert.equal(DEFAULT_RULES.freeBuild, true);
    assert.equal(state.players[0].laps, 0);
    state.properties[3].ownerId = 'p1'; // Baltic ($60, houseCost $50)

    // Landing on own tile during Lap 1 does NOT open upgrade_prompt
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2] }); // tile 3
    assert.equal(state.players[0].position, 3);
    assert.equal(state.players[0].laps, 0);
    assert.equal(state.phase, 'post_roll');
    assert.equal(state.pendingUpgradeTile, null);
    assert.ok(
      state.recentEvents[state.recentEvents.length - 1].text.includes('cần qua vòng 1')
    );

    const lapBlocked = canBuildOn(state, 'p1', 3);
    assert.equal(lapBlocked.ok, false);
    assert.ok(lapBlocked.reason.includes('vòng đầu tiên'));
    assert.equal(applyAction(state, 'p1', { type: 'BUILD_HOUSE', tileIndex: 3 }).ok, false);

    // Moving backwards (Chance -3) and Go To Jail do NOT increment laps
    state.players[0].position = 34;
    state.phase = 'pre_roll';
    state.chanceDeck = ['chance_back_3', ...state.chanceDeck.filter((id) => id !== 'chance_back_3')];
    state.communityDeck = ['community_bank_error', ...state.communityDeck.filter((id) => id !== 'community_bank_error')];
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 1] }); // 36 Chance
    state = mustApply(state, 'p1', { type: 'ACK_CARD' }); // back to 33
    assert.equal(state.players[0].laps, 0);
    state = mustApply(state, 'p1', { type: 'ACK_CARD' }); // bank error
    assert.equal(state.players[0].laps, 0);

    // Passing GO via normal roll (38 -> 3) sets laps = 1 and opens upgrade_prompt on Baltic!
    state.players[0].position = 38;
    state.phase = 'pre_roll';
    state.canRollAgain = false;
    state.doublesCount = 0;
    const cashBeforePass = state.players[0].cash;
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 3] }); // 38 + 5 = 3
    assert.equal(state.players[0].laps, 1);
    assert.equal(state.players[0].position, 3);
    assert.equal(state.phase, 'upgrade_prompt');
    assert.equal(state.pendingUpgradeTile, 3);
    assert.equal(canBuildOn(state, 'p1', 3).ok, true);

    state = mustApply(state, 'p1', { type: 'UPGRADE_PROPERTY' });
    assert.equal(state.phase, 'post_roll');
    assert.equal(state.pendingUpgradeTile, null);
    assert.equal(state.properties[3].houses, 1);
    assert.equal(state.players[0].cash, cashBeforePass + GO_SALARY - 50);
    assert.equal(state.bankHouses, 31);
    assert.equal(getEffectiveRent(state, 3), 20); // Baltic 1H rent = $20

    // Test SKIP_UPGRADE on later landing
    state.players[0].position = 0;
    state.phase = 'pre_roll';
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2] });
    assert.equal(state.phase, 'upgrade_prompt');
    state = mustApply(state, 'p1', { type: 'SKIP_UPGRADE' });
    assert.equal(state.phase, 'post_roll');
    assert.equal(state.pendingUpgradeTile, null);

    // Passing GO via Chance Advance to Illinois (36 -> 24) increments laps
    state.players[0].position = 33;
    state.phase = 'pre_roll';
    state.chanceDeck = ['chance_illinois', ...state.chanceDeck.filter((id) => id !== 'chance_illinois')];
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2] }); // 36
    state = mustApply(state, 'p1', { type: 'ACK_CARD' }); // -> 24 passing GO
    assert.equal(state.players[0].position, 24);
    assert.equal(state.players[0].laps, 2);

    // Passing GO via Airport flight (20 -> 3) from laps=0 increments laps to 1 and opens upgrade_prompt!
    let airState = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    airState.properties[3].ownerId = 'p1';
    airState.players[0].position = AIRPORT_INDEX;
    airState.players[0].atAirport = true;
    airState.phase = 'airport_select';
    airState = mustApply(airState, 'p1', { type: 'FLY_TO_TILE', tileIndex: 3 });
    assert.equal(airState.players[0].laps, 1);
    assert.equal(airState.phase, 'upgrade_prompt');
    assert.equal(airState.pendingUpgradeTile, 3);
  });

  it('rejects remote building and same-turn newly bought tiles (boughtTileThisTurn), allows upgrade on later visit without full set', () => {
    let state = createInitialGameState(makePlayers(2), { freeBuild: false }, { now: 1000 });
    state.players[0].laps = 1;
    state.players[0].position = 1;
    state.properties[1].ownerId = 'p1';
    state.properties[3].ownerId = 'p1';
    assert.equal(hasFullGroup(state, 'p1', 'brown'), true);
    assert.equal(calculateRent(state, 1, 0, 1), 4); // 2x unimproved full set still applies

    // Remote tile (position 1 !== tileIndex 3) is REJECTED
    const remoteCheck = canBuildOn(state, 'p1', 3);
    assert.equal(remoteCheck.ok, false);
    assert.ok(remoteCheck.reason.includes('đúng ô đất'));
    assert.equal(applyAction(state, 'p1', { type: 'BUILD_HOUSE', tileIndex: 3 }).ok, false);

    // Standing on tile 1 with laps >= 1 succeeds (even with freeBuild=false and uneven houses!)
    state = mustApply(state, 'p1', { type: 'BUILD_HOUSE', tileIndex: 1 });
    state = mustApply(state, 'p1', { type: 'BUILD_HOUSE', tileIndex: 1 });
    assert.equal(state.properties[1].houses, 2);
    assert.equal(state.properties[3].houses, 0);
    assert.equal(state.bankHouses, 30);

    // Selling from tile 1 works cleanly
    assert.equal(canSellOn(state, 'p1', 1).ok, true);
    state = mustApply(state, 'p1', { type: 'SELL_HOUSE', tileIndex: 1 });
    assert.equal(state.properties[1].houses, 1);
    assert.equal(state.players[0].cash, 1500 - 100 + 25);

    // Debt phase blocks building even when standing on own tile
    state.phase = 'debt';
    state.pendingDebt = {
      playerId: 'p1',
      creditorId: null,
      amount: 100,
      reason: 'test',
      resumePhase: 'post_roll',
      afterPay: null,
      toPot: false,
      eventKind: 'tax',
    };
    assert.equal(canBuildOn(state, 'p1', 1).ok, false);

    // Same-turn bought tile (boughtTileThisTurn) blocks upgrading on that landing, then allows later visit!
    let buyState = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    buyState.players[0].laps = 1;
    buyState.players[0].position = 3;
    buyState = mustApply(buyState, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2] }); // tile 6 Oriental Ave
    assert.equal(buyState.phase, 'buy_or_auction');
    buyState = mustApply(buyState, 'p1', { type: 'BUY_PROPERTY' });
    assert.equal(buyState.boughtTileThisTurn, 6);
    assert.equal(buyState.phase, 'post_roll');

    const sameTurnCheck = canBuildOn(buyState, 'p1', 6);
    assert.equal(sameTurnCheck.ok, false);
    assert.ok(sameTurnCheck.reason.includes('vừa mua ô này'));
    assert.equal(applyAction(buyState, 'p1', { type: 'BUILD_HOUSE', tileIndex: 6 }).ok, false);

    // Next turn clears boughtTileThisTurn; landing on tile 6 again opens upgrade_prompt and upgrades!
    buyState = mustApply(buyState, 'p1', { type: 'END_TURN' });
    assert.equal(buyState.boughtTileThisTurn, null);
    buyState.properties[5].ownerId = 'p2';
    buyState = mustApply(buyState, 'p2', { type: 'ROLL_DICE' }, { dice: [2, 3] });
    buyState = mustApply(buyState, 'p2', { type: 'END_TURN' });

    // p1 rolls around and lands on tile 6 again
    buyState.players[0].position = 3;
    buyState = mustApply(buyState, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2] }); // tile 6
    assert.equal(buyState.phase, 'upgrade_prompt');
    assert.equal(buyState.pendingUpgradeTile, 6);
    assert.equal(canBuildOn(buyState, 'p1', 6).ok, true);
    buyState = mustApply(buyState, 'p1', { type: 'UPGRADE_PROPERTY' });
    assert.equal(buyState.properties[6].houses, 1);
  });

  it('enforces 32 houses and 12 hotels bank shortage and exact return on upgrade', () => {
    let state = createInitialGameState(makePlayers(2));
    state.players[0].laps = 1;
    state.players[0].cash = 5000;
    state.properties[37].ownerId = 'p1';
    state.properties[39].ownerId = 'p1';
    state.properties[37].houses = 4;
    state.properties[39].houses = 4;
    state.bankHouses = 0;

    state.properties[1].ownerId = 'p1';
    state.players[0].position = 1;
    assert.equal(canBuildOn(state, 'p1', 1).ok, false);

    // Upgrading 4 -> hotel while standing on tile 37 returns 4 houses to bank
    state.players[0].position = 37;
    state = mustApply(state, 'p1', { type: 'BUILD_HOUSE', tileIndex: 37 });
    assert.equal(state.properties[37].houses, 5);
    assert.equal(state.bankHotels, 11);
    assert.equal(state.bankHouses, 4);

    // Hotel shortage blocks upgrading when bankHotels === 0
    state.bankHotels = 0;
    state.players[0].position = 39;
    assert.equal(canBuildOn(state, 'p1', 39).ok, false);

    // Selling hotel back down requires >= 4 bank houses
    state.bankHouses = 3;
    assert.equal(canSellOn(state, 'p1', 37).ok, false);
    state.bankHouses = 4;
    state = mustApply(state, 'p1', { type: 'SELL_HOUSE', tileIndex: 37 });
    assert.equal(state.properties[37].houses, 4);
    assert.equal(state.bankHotels, 1);
    assert.equal(state.bankHouses, 0);
  });
});

describe('No Mortgage, Direct Bank Sell, and Direct Player Sale Offers', () => {
  it('rejects MORTGAGE and UNMORTGAGE cleanly', () => {
    const state = createInitialGameState(makePlayers(2));
    state.properties[1].ownerId = 'p1';
    assert.equal(canMortgage().ok, false);
    assert.equal(canUnmortgage().ok, false);
    assert.equal(applyAction(state, 'p1', { type: 'MORTGAGE', tileIndex: 1 }).ok, false);
    assert.equal(applyAction(state, 'p1', { type: 'UNMORTGAGE', tileIndex: 1 }).ok, false);
  });

  it('sells property + houses back to Bank at 50% and returns buildings', () => {
    let state = createInitialGameState(makePlayers(2));
    state.properties[39].ownerId = 'p1'; // Boardwalk $400, houseCost $200
    state.properties[39].houses = 2; // 2 * $200 = $400 -> 50% = $200 + land $200 = $400
    state.bankHouses = 30;

    assert.equal(getPropertyBankSellValue(state, 39), 400);
    assert.equal(canSellPropertyToBank(state, 'p1', 39).ok, true);

    state = mustApply(state, 'p1', { type: 'SELL_PROPERTY_BANK', tileIndex: 39 });
    assert.equal(state.properties[39].ownerId, null);
    assert.equal(state.properties[39].houses, 0);
    assert.equal(state.bankHouses, 32);
    assert.equal(state.players[0].cash, 1900);
  });

  it('handles CREATE_SALE_OFFER -> BUY_SALE_OFFER with built houses & active festival intact, plus bot evaluation', () => {
    let state = createInitialGameState(makePlayers(3), {}, { now: 1000 });
    state.properties[24].ownerId = 'p1'; // Illinois ($240, houseCost $150)
    state.properties[24].houses = 2;
    state.festival = { tileIndex: 24, hostPlayerId: 'p1', multiplier: 2, hostCount: 1 };

    // Create open sale offer to 'all' for $450 (below fair value ~ $240*1.28 + 2*150*0.9 + 240*0.35 = $661)
    state = mustApply(state, 'p1', {
      type: 'CREATE_SALE_OFFER',
      tileIndex: 24,
      buyerId: 'all',
      price: 450,
    });
    assert.equal(state.saleOffers.length, 1);
    assert.equal(state.saleOffers[0].houses, 2);
    assert.ok(state.recentEvents.some((e) => e.kind === 'sale_offer'));

    // Bot p2 evaluates fair offer -> chooses BUY_SALE_OFFER!
    const botBuy = chooseBotAction(state, 'p2');
    assert.equal(botBuy?.type, 'BUY_SALE_OFFER');

    state = mustApply(state, 'p2', botBuy);
    assert.equal(state.saleOffers.length, 0);
    assert.equal(state.properties[24].ownerId, 'p2');
    assert.equal(state.properties[24].houses, 2); // Houses stay intact!
    assert.equal(state.festival?.hostPlayerId, 'p2'); // Festival stays intact & updates host!
    assert.equal(state.players[0].cash, 1950);
    assert.equal(state.players[1].cash, 1050);
    assert.ok(state.recentEvents.some((e) => e.kind === 'sale_accept'));

    // Overpriced offer ($1300 for $60 Mediterranean) -> bot declines!
    state.properties[1].ownerId = 'p1';
    state = mustApply(state, 'p1', {
      type: 'CREATE_SALE_OFFER',
      tileIndex: 1,
      buyerId: 'all',
      price: 1300,
    });
    const offerId = state.saleOffers[0].id;
    const botDecline = chooseBotAction(state, 'p2');
    assert.deepEqual(botDecline, { type: 'DECLINE_SALE_OFFER', offerId });
    state = mustApply(state, 'p2', botDecline);
    assert.equal(state.saleOffers.length, 1);
    assert.deepEqual(state.saleOffers[0].declinedBy, ['p2']);

    // Once p3 also declines, open offer is removed
    state = mustApply(state, 'p3', { type: 'DECLINE_SALE_OFFER', offerId });
    assert.equal(state.saleOffers.length, 0);

    // Test CANCEL_SALE_OFFER
    state = mustApply(state, 'p1', {
      type: 'CREATE_SALE_OFFER',
      tileIndex: 1,
      buyerId: 'p2',
      price: 80,
    });
    const cancelId = state.saleOffers[0].id;
    state = mustApply(state, 'p1', { type: 'CANCEL_SALE_OFFER', offerId: cancelId });
    assert.equal(state.saleOffers.length, 0);
  });
});

describe('Turn Countdown Timer & Auto-Play', () => {
  it('sets actionDeadline with grace after moves, triggers autoPlay on timeout, and restores manual control seamlessly', () => {
    let state = createInitialGameState(
      makePlayers(2),
      { turnSeconds: 20 },
      { now: 10_000 }
    );
    assert.equal(state.actionActorId, 'p1');
    assert.equal(state.actionDurationMs, 20_000);
    assert.equal(state.actionDeadline, 30_000);

    // Before expiry: no change
    assert.equal(tickTurnTimer(state, 29_999).changed, false);

    // At expiry: p1 switches to autoPlay = true and immediately takes 1 action (ROLL_DICE)
    const expired = tickTurnTimer(state, 30_000);
    assert.equal(expired.changed, true);
    assert.equal(expired.state.players[0].autoPlay, true);
    assert.equal(expired.state.actionDeadline, null);
    assert.ok(expired.state.recentEvents.some((e) => e.kind === 'autoplay'));
    assert.notEqual(expired.state.phase, 'pre_roll'); // Bot rolled dice!

    // Sending ANY manual action turns autoPlay back off and refreshes timer!
    let nextState = expired.state;
    nextState.phase = 'pre_roll';
    nextState = mustApply(nextState, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2], now: 40_000 });
    assert.equal(nextState.players[0].autoPlay, false);
    // Moved -> 20_000 + 2_400 grace = 22_400
    assert.equal(nextState.actionDeadline, 62_400);

    // Manual SET_AUTOPLAY on & off
    nextState = mustApply(nextState, 'p1', { type: 'SET_AUTOPLAY', enabled: true }, { now: 45_000 });
    assert.equal(nextState.players[0].autoPlay, true);
    assert.equal(nextState.actionDeadline, null);

    nextState = mustApply(nextState, 'p1', { type: 'SET_AUTOPLAY', enabled: false }, { now: 46_000 });
    assert.equal(nextState.players[0].autoPlay, false);
    assert.equal(nextState.actionDeadline, 66_000);
  });
});

describe('Auctions', () => {
  it('handles bidding, timer reset, timer expiry, and passing', () => {
    let state = createInitialGameState(makePlayers(3), { auctionSeconds: 10 }, { now: 1000 });
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2], now: 1000 }); // tile 3
    assert.equal(state.phase, 'buy_or_auction');

    state = mustApply(state, 'p1', { type: 'DECLINE_PROPERTY' }, { now: 2000 });
    assert.equal(state.phase, 'auction');
    assert.equal(state.auction.endsAt, 12000);

    state = mustApply(state, 'p2', { type: 'PLACE_BID', amount: 15 }, { now: 5000 });
    assert.equal(state.auction.highestBid, 15);
    assert.equal(state.auction.highestBidderId, 'p2');
    assert.equal(state.auction.endsAt, 15000);

    // Cannot bid <= highestBid
    assert.equal(
      applyAction(state, 'p3', { type: 'PLACE_BID', amount: 15 }, { now: 6000 }).ok,
      false
    );

    // Tick before expiry does nothing
    assert.equal(tickAuction(state, 14999).changed, false);

    // Tick at expiry awards property to p2
    const expired = tickAuction(state, 15000);
    assert.equal(expired.changed, true);
    assert.equal(expired.state.phase, 'post_roll');
    assert.equal(expired.state.properties[3].ownerId, 'p2');
    assert.equal(expired.state.players[1].cash, 1485);
  });

  it('settles zero-bid pass leaving property unowned', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2] });
    state = mustApply(state, 'p1', { type: 'DECLINE_PROPERTY' });
    state = mustApply(state, 'p1', { type: 'PASS_AUCTION' });
    state = mustApply(state, 'p2', { type: 'PASS_AUCTION' });
    assert.equal(state.phase, 'post_roll');
    assert.equal(state.properties[3].ownerId, null);
  });
});

describe('Chance & Community Chest special cards', () => {
  it('Chance Go Back 3 from 36 lands on Community Chest 33 and draws a card', () => {
    let state = createInitialGameState(makePlayers(2));
    state.players[0].position = 34;
    state.chanceDeck = ['chance_back_3', ...state.chanceDeck.filter((id) => id !== 'chance_back_3')];
    state.communityDeck = [
      'community_bank_error',
      ...state.communityDeck.filter((id) => id !== 'community_bank_error'),
    ];

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 1] });
    assert.equal(state.phase, 'card_reveal');
    assert.equal(state.pendingCard.card.id, 'chance_back_3');

    state = mustApply(state, 'p1', { type: 'ACK_CARD' });
    assert.equal(state.players[0].position, 33);
    assert.equal(state.phase, 'card_reveal');
    assert.equal(state.pendingCard.card.id, 'community_bank_error');

    state = mustApply(state, 'p1', { type: 'ACK_CARD' });
    assert.equal(state.players[0].cash, 1700);
    assert.equal(state.phase, 'post_roll');
  });

  it('Chance nearest Railroad charges 2x rent (and passes GO +$200 from 36)', () => {
    let state = createInitialGameState(makePlayers(2));
    state.players[0].position = 33;
    state.properties[5].ownerId = 'p2';
    state.properties[15].ownerId = 'p2'; // 2 railroads => base $50, 2x => $100
    state.chanceDeck = [
      'chance_nearest_rr_1',
      ...state.chanceDeck.filter((id) => id !== 'chance_nearest_rr_1'),
    ];

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2] }); // 36
    state = mustApply(state, 'p1', { type: 'ACK_CARD' });
    assert.equal(state.players[0].position, 5);
    assert.equal(state.players[0].cash, 1600);
    assert.equal(state.players[1].cash, 1600);
  });

  it('Chance nearest Utility enters utility_roll and charges 10x fresh dice', () => {
    let state = createInitialGameState(makePlayers(2));
    state.players[0].position = 5;
    state.properties[12].ownerId = 'p2';
    state.chanceDeck = [
      'chance_nearest_utility',
      ...state.chanceDeck.filter((id) => id !== 'chance_nearest_utility'),
    ];

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 1] }); // 7
    state = mustApply(state, 'p1', { type: 'ACK_CARD' });
    assert.equal(state.players[0].position, 12);
    assert.equal(state.phase, 'utility_roll');

    state = mustApply(state, 'p1', { type: 'ROLL_UTILITY' }, { dice: [4, 5] }); // 9 * 10 = $90
    assert.equal(state.players[0].cash, 1410);
    assert.equal(state.players[1].cash, 1590);
    assert.equal(state.phase, 'post_roll');
  });
});

describe('Trades', () => {
  it('swaps cash, properties, and jail card cleanly with zero mortgage fees', () => {
    let state = createInitialGameState(makePlayers(2));
    state.properties[37].ownerId = 'p1';
    state.properties[12].ownerId = 'p2';
    state.players[0].jailCards.push('chance');

    state = mustApply(state, 'p1', {
      type: 'PROPOSE_TRADE',
      toId: 'p2',
      offerCash: 100,
      offerTiles: [37],
      offerJailCards: 1,
      requestCash: 0,
      requestTiles: [12],
      requestJailCards: 0,
    });
    assert.equal(state.trades.length, 1);

    const tradeId = state.trades[0].id;
    state = mustApply(state, 'p2', { type: 'RESPOND_TRADE', tradeId, accept: true });
    assert.equal(state.trades.length, 0);
    assert.equal(state.properties[37].ownerId, 'p2');
    assert.equal(state.properties[12].ownerId, 'p1');
    assert.deepEqual(state.players[0].jailCards, []);
    assert.deepEqual(state.players[1].jailCards, ['chance']);
    assert.equal(state.players[0].cash, 1400);
    assert.equal(state.players[1].cash, 1600);
  });

  it('blocks multi-item trade of a built property (direct sale handles properties with houses)', () => {
    const state = createInitialGameState(makePlayers(2), { freeBuild: true });
    state.properties[1].ownerId = 'p1';
    state.properties[1].houses = 1;

    const res = applyAction(state, 'p1', {
      type: 'PROPOSE_TRADE',
      toId: 'p2',
      offerCash: 0,
      offerTiles: [1],
      offerJailCards: 0,
      requestCash: 100,
      requestTiles: [],
      requestJailCards: 0,
    });
    assert.equal(res.ok, false);
  });
});

describe('Debt, Bankruptcy, and Win Detection', () => {
  it('handles bankruptcy to player (sells houses at 50%, transfers tiles/cash/jail cards cleanly)', () => {
    let state = createInitialGameState(makePlayers(3));
    state.players[0].cash = 10;
    state.players[0].jailCards.push('community');
    state.properties[1].ownerId = 'p1';
    state.properties[3].ownerId = 'p1';
    state.properties[1].houses = 1; // houseCost $50 -> sells for $25
    state.bankHouses = 31;
    state.properties[12].ownerId = 'p1';

    assert.equal(getMaxLiquidationValue(state, 'p1'), 10 + 30 + 25 + 30 + 75);
    assert.equal(getNetWorth(state, 'p1'), 10 + 60 + 60 + 50 + 150);

    // Put p1 in debt of $2000 to p2
    state.properties[37].ownerId = 'p2';
    state.properties[39].ownerId = 'p2';
    state.properties[39].houses = 5;
    state.bankHotels = 11;
    state.players[0].position = 36;

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2] }); // 39
    assert.equal(state.phase, 'debt');
    state = mustApply(state, 'p1', { type: 'DECLARE_BANKRUPTCY' });

    assert.equal(state.players[0].bankrupt, true);
    assert.equal(state.bankHouses, 32); // p1's house returned!
    assert.equal(state.properties[1].houses, 0);
    assert.equal(state.properties[1].ownerId, 'p2');
    assert.equal(state.properties[3].ownerId, 'p2');
    assert.equal(state.properties[12].ownerId, 'p2');
    assert.deepEqual(state.players[1].jailCards, ['community']);
    // p2 gained $10 cash + $25 house proceeds (0 mortgage fee)
    assert.equal(state.players[1].cash, 1500 + 10 + 25);
    assert.equal(state.phase, 'pre_roll');
    assert.equal(state.currentPlayerIndex, 1);
  });

  it('handles bankruptcy to bank: clears festival, queues auctions, detects winner when 1 left', () => {
    let state = createInitialGameState(makePlayers(3));
    state.players[0].cash = 5;
    state.properties[1].ownerId = 'p1';
    state.properties[3].ownerId = 'p1';
    state.festival = { tileIndex: 1, hostPlayerId: 'p1', multiplier: 2, hostCount: 1 };
    state.players[0].position = 1;

    // Land on Income Tax (4) -> $200 debt to bank
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2] });
    assert.equal(state.phase, 'debt');
    state = mustApply(state, 'p1', { type: 'DECLARE_BANKRUPTCY' });

    assert.equal(state.players[0].bankrupt, true);
    assert.equal(state.properties[1].ownerId, null);
    assert.equal(state.festival, null);
    assert.equal(state.phase, 'auction');
    assert.equal(state.auction.tileIndex, 1);

    // Resolve both queued auctions
    state = mustApply(state, 'p2', { type: 'PLACE_BID', amount: 20 });
    state = mustApply(state, 'p3', { type: 'PASS_AUCTION' });
    assert.equal(state.properties[1].ownerId, 'p2');
    assert.equal(state.phase, 'auction');
    assert.equal(state.auction.tileIndex, 3);

    state = mustApply(state, 'p2', { type: 'PASS_AUCTION' });
    state = mustApply(state, 'p3', { type: 'PASS_AUCTION' });
    assert.equal(state.phase, 'pre_roll');
    assert.equal(state.currentPlayerIndex, 1);

    // Eliminate p2 to bank -> p3 wins immediately!
    state.players[1].cash = 0;
    state.players[1].position = 35;
    state = mustApply(state, 'p2', { type: 'ROLL_DICE' }, { dice: [1, 2] }); // Luxury Tax 38 ($100)
    state = mustApply(state, 'p2', { type: 'DECLARE_BANKRUPTCY' });
    assert.equal(state.phase, 'finished');
    assert.equal(state.winnerId, 'p3');
  });
});

describe('Bot AI & RoomController sanity', () => {
  it('runs 250 steps with 3 bots across Airport, Festival, Upgrade Prompt, and Auctions without getting stuck', () => {
    const rng = makeSeededRng(2026);
    let now = 10_000;
    let state = createInitialGameState(
      makePlayers(3, true),
      { fastStart: true, freeBuild: true },
      { rng, now }
    );

    for (let step = 0; step < 250; step++) {
      if (state.phase === 'finished') break;
      now += 500;
      const tick = tickAuction(state, now);
      if (tick.changed) {
        state = tick.state;
        continue;
      }

      let acted = false;
      for (const p of state.players) {
        if (p.bankrupt) continue;
        const action = chooseBotAction(state, p.id);
        if (action) {
          const res = applyAction(state, p.id, action, { rng, now, isAutoPlay: true });
          assert.equal(
            res.ok,
            true,
            `Bot ${p.id} produced invalid action ${JSON.stringify(action)} in phase ${state.phase}: ${res.ok ? '' : res.error}`
          );
          state = res.state;
          acted = true;
          break;
        }
      }
      assert.equal(acted, true, `Stuck at step ${step}, phase=${state.phase}`);
    }

    assert.ok(state.turnNumber > 10 || state.phase === 'finished');
  });

  it('bots never build remotely in post_roll, upgrade smartly in upgrade_prompt, prioritize USE_JAIL_CARD, and fly smartly from Airport', () => {
    let state = createInitialGameState(makePlayers(2, true), {}, { now: 1000 });
    state.phase = 'post_roll';
    state.players[0].laps = 1;
    state.players[0].position = 0;
    state.players[0].cash = 1500;
    state.properties[1].ownerId = 'p1'; // Remote tile

    // Never attempts remote building in post_roll
    assert.deepEqual(chooseBotAction(state, 'p1'), { type: 'END_TURN' });

    // Smart upgrade_prompt decisions (buffer $150 for < 2 houses, $80 for >= 2 houses)
    state.players[0].position = 1;
    state.phase = 'upgrade_prompt';
    state.pendingUpgradeTile = 1;
    state.players[0].cash = 200; // 200 - 50 = 150 >= 150 -> upgrade!
    assert.deepEqual(chooseBotAction(state, 'p1'), { type: 'UPGRADE_PROPERTY' });

    state.players[0].cash = 190; // 190 - 50 = 140 < 150 -> skip!
    assert.deepEqual(chooseBotAction(state, 'p1'), { type: 'SKIP_UPGRADE' });

    state.properties[1].houses = 2;
    state.players[0].cash = 130; // 130 - 50 = 80 >= 80 -> upgrade!
    assert.deepEqual(chooseBotAction(state, 'p1'), { type: 'UPGRADE_PROPERTY' });

    // Prioritizes USE_JAIL_CARD whenever holding one (even in late game)
    state.phase = 'pre_roll';
    state.pendingUpgradeTile = null;
    state.players[0].inJail = true;
    state.players[0].position = JAIL_INDEX;
    state.players[0].jailCards.push('chance');
    state.properties[37].ownerId = 'p2';
    state.properties[39].ownerId = 'p2';
    state.properties[37].houses = 4;
    state.properties[39].houses = 4; // opponentBuildings >= 6 (lateGame)
    assert.deepEqual(chooseBotAction(state, 'p1'), { type: 'USE_JAIL_CARD' });

    // Airport flight considers own high-rent street when laps >= 1 and rich enough
    let airState = createInitialGameState(makePlayers(2, true), {}, { now: 1000 });
    airState.phase = 'airport_select';
    airState.players[0].position = AIRPORT_INDEX;
    airState.players[0].atAirport = true;
    airState.players[0].laps = 1;
    airState.players[0].cash = 1000;
    airState.properties[1].ownerId = 'p1';
    airState.properties[3].ownerId = 'p1';
    airState.properties[39].ownerId = 'p1'; // Boardwalk (houseCost $200, 1H rent $200)
    const airAct = chooseBotAction(airState, 'p1');
    assert.deepEqual(airAct, { type: 'FLY_TO_TILE', tileIndex: 39 });
  });

  it('manages room lifecycle, new rules, distinct ring colors, and host transfer', () => {
    const code = generateRoomCode(new Set(['ABCDEF']));
    assert.equal(code.length, 6);

    const ctrl = createRoomController({ code, mode: 'local' });
    ctrl.joinPlayer({ playerId: 'h1', name: 'Host', avatar: DEFAULT_AVATAR });
    ctrl.joinPlayer({ playerId: 'h2', name: 'Guest', avatar: DEFAULT_AVATAR });
    ctrl.addBot('h1');
    assert.equal(ctrl.getState().rules.mapId, 'tropical');
    ctrl.updateRules('h1', { freeBuild: false, turnSeconds: 30, mapId: 'cyberpunk' });

    const s1 = ctrl.getState();
    assert.equal(s1.hostId, 'h1');
    assert.equal(s1.lobbyPlayers.length, 3);
    assert.equal(s1.rules.freeBuild, false);
    assert.equal(s1.rules.turnSeconds, 30);
    assert.equal(s1.rules.mapId, 'cyberpunk');
    const rings = new Set(s1.lobbyPlayers.map((p) => p.avatar.ringColor));
    assert.equal(rings.size, 3);

    // Invalid mapId falls back cleanly to 'tropical', valid 'cyberpunk' passes through createInitialGameState
    const cyberGame = createInitialGameState(makePlayers(2), { mapId: 'cyberpunk' });
    assert.equal(cyberGame.rules.mapId, 'cyberpunk');
    const fallbackGame = createInitialGameState(makePlayers(2), /** @type {any} */ ({ mapId: 'invalid_map' }));
    assert.equal(fallbackGame.rules.mapId, 'tropical');

    ctrl.leavePlayer('h1');
    assert.equal(ctrl.getState().hostId, 'h2');

    ctrl.destroy();
  });
});
