import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BANK_HOTELS,
  BANK_HOUSES,
  BOARD_SIZE,
  GO_SALARY,
  INCOME_TAX,
  JAIL_FINE,
  JAIL_INDEX,
  LUXURY_TAX,
  STARTING_CASH,
  TILES,
  getMortgageInterest,
  getUnmortgageCost,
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
  applyAction,
  calculateRent,
  canBuildOn,
  canMortgage,
  canSellOn,
  chooseBotAction,
  createInitialGameState,
  getMaxLiquidationValue,
  getNetWorth,
  hasFullGroup,
  tickAuction,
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

describe('Board data — Hasbro Gaming Monopoly Classic C1009', () => {
  it('has 40 indexed spaces and exact official constants', () => {
    assert.equal(TILES.length, BOARD_SIZE);
    assert.equal(BOARD_SIZE, 40);
    assert.equal(STARTING_CASH, 1500);
    assert.equal(GO_SALARY, 200);
    assert.equal(JAIL_INDEX, 10);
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
  });

  it('matches official key prices, rents, taxes, and +10% unmortgage costs', () => {
    assert.equal(TILES[1].name, 'Mediterranean Avenue');
    assert.equal(TILES[1].price, 60);
    assert.deepEqual(TILES[1].rents, [2, 10, 30, 90, 160, 250]);

    assert.equal(TILES[3].name, 'Baltic Avenue');
    assert.equal(TILES[3].price, 60);
    assert.deepEqual(TILES[3].rents, [4, 20, 60, 180, 320, 450]);

    assert.equal(TILES[4].taxAmount, 200);
    assert.equal(TILES[38].taxAmount, 100);

    // Connecticut 2H = $100
    assert.equal(TILES[9].price, 120);
    assert.equal(TILES[9].rents[2], 100);

    assert.equal(TILES[11].name, 'St. Charles Place');
    assert.equal(TILES[11].price, 140);
    assert.deepEqual(TILES[11].rents, [10, 50, 150, 450, 625, 750]);

    assert.equal(TILES[24].name, 'Illinois Avenue');
    assert.equal(TILES[24].price, 240);
    assert.deepEqual(TILES[24].rents, [20, 100, 300, 750, 925, 1100]);

    // Park Place $350, mortgage $175 -> interest $18, unmortgage $193
    assert.equal(TILES[37].price, 350);
    assert.equal(getMortgageInterest(TILES[37]), 18);
    assert.equal(getUnmortgageCost(TILES[37]), 193);

    // Electric & Water $150, mortgage $75 -> interest $8, unmortgage $83
    assert.equal(getMortgageInterest(TILES[12]), 8);
    assert.equal(getUnmortgageCost(TILES[12]), 83);
    assert.equal(getUnmortgageCost(TILES[28]), 83);

    // Boardwalk $400, hotel $2000
    assert.equal(TILES[39].price, 400);
    assert.equal(TILES[39].rents[5], 2000);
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
  it('moves token and pays $200 when passing GO', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000, shuffleDecks: false });
    state.players[0].position = 38;
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 3] });
    assert.equal(state.players[0].position, 3);
    assert.equal(state.players[0].cash, 1700);
    assert.equal(state.phase, 'buy_or_auction');
    assert.equal(state.pendingBuyTile, 3);
  });

  it('sends player to Jail on 3 consecutive doubles without moving', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000, shuffleDecks: false });
    // Put properties on 6, 12 owned by p1 to go straight to post_roll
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
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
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

  it('enters debt on 3rd failed Jail roll if cash < $50, then moves when paid', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    state.players[0].position = JAIL_INDEX;
    state.players[0].inJail = true;
    state.players[0].jailTurns = 2;
    state.players[0].cash = 20;
    state.properties[1].ownerId = 'p1'; // mortgage = $30
    state.properties[15].ownerId = 'p1';

    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [2, 3] });
    assert.equal(state.phase, 'debt');
    assert.equal(state.pendingDebt.amount, 50);

    state = mustApply(state, 'p1', { type: 'MORTGAGE', tileIndex: 1 });
    assert.equal(state.players[0].cash, 50);
    state = mustApply(state, 'p1', { type: 'PAY_DEBT' });
    assert.equal(state.players[0].inJail, false);
    assert.equal(state.players[0].cash, 0);
    assert.equal(state.players[0].position, 15);
    assert.equal(state.phase, 'post_roll');
  });

  it('allows paying $50 fine and using Get Out of Jail Free (returning card to deck)', () => {
    let state = createInitialGameState(makePlayers(2), {}, { now: 1000 });
    state.players[0].position = JAIL_INDEX;
    state.players[0].inJail = true;

    state = mustApply(state, 'p1', { type: 'PAY_JAIL_FINE' });
    assert.equal(state.players[0].inJail, false);
    assert.equal(state.players[0].cash, 1450);
    assert.equal(state.phase, 'pre_roll');

    // Test jail card return to bottom of chanceDeck
    state.players[0].inJail = true;
    state.chanceDeck = state.chanceDeck.filter((id) => id !== 'chance_jail_free');
    state.players[0].jailCards.push('chance');
    state = mustApply(state, 'p1', { type: 'USE_JAIL_CARD' });
    assert.equal(state.players[0].inJail, false);
    assert.equal(state.players[0].jailCards.length, 0);
    assert.equal(state.chanceDeck[state.chanceDeck.length - 1], 'chance_jail_free');
  });
});

describe('Rent, Building, Shortage, and Mortgage rules', () => {
  it('doubles unimproved base rent for full set even when sibling is mortgaged', () => {
    const state = createInitialGameState(makePlayers(2));
    state.properties[1].ownerId = 'p1';
    state.properties[3].ownerId = 'p1';
    state.properties[3].mortgaged = true;

    assert.equal(hasFullGroup(state, 'p1', 'brown'), true);
    assert.equal(calculateRent(state, 1, 0, 1), 4); // 2 * 2
    assert.equal(calculateRent(state, 3, 0, 1), 0); // mortgaged tile pays $0

    // Cannot build while sibling is mortgaged
    assert.equal(canBuildOn(state, 'p1', 1).ok, false);
  });

  it('enforces even building/selling and cannot mortgage group with houses', () => {
    let state = createInitialGameState(makePlayers(2));
    state.properties[1].ownerId = 'p1';
    state.properties[3].ownerId = 'p1';

    state = mustApply(state, 'p1', { type: 'BUILD_HOUSE', tileIndex: 1 });
    assert.equal(state.properties[1].houses, 1);
    assert.equal(state.bankHouses, 31);

    // Cannot build second house on tile 1 before tile 3 has 1
    assert.equal(canBuildOn(state, 'p1', 1).ok, false);
    // Cannot mortgage tile 3 while tile 1 has a house
    assert.equal(canMortgage(state, 'p1', 3).ok, false);

    state = mustApply(state, 'p1', { type: 'BUILD_HOUSE', tileIndex: 3 });
    assert.equal(state.properties[3].houses, 1);
    state = mustApply(state, 'p1', { type: 'BUILD_HOUSE', tileIndex: 1 });
    assert.equal(state.properties[1].houses, 2);

    // Must sell from tile 1 first (2 houses > 1 house)
    assert.equal(canSellOn(state, 'p1', 3).ok, false);
    assert.equal(canSellOn(state, 'p1', 1).ok, true);
    state = mustApply(state, 'p1', { type: 'SELL_HOUSE', tileIndex: 1 });
    assert.equal(state.properties[1].houses, 1);
    assert.equal(state.players[0].cash, 1500 - 150 + 25);
  });

  it('enforces 32 houses and 12 hotels bank shortage and exact return on upgrade', () => {
    let state = createInitialGameState(makePlayers(2));
    state.players[0].cash = 5000;
    state.properties[37].ownerId = 'p1';
    state.properties[39].ownerId = 'p1';
    state.properties[37].houses = 4;
    state.properties[39].houses = 4;
    state.bankHouses = 0;

    // House shortage blocks building a house on another group
    state.properties[1].ownerId = 'p1';
    state.properties[3].ownerId = 'p1';
    assert.equal(canBuildOn(state, 'p1', 1).ok, false);

    // Upgrading 4 -> hotel succeeds when bankHotels >= 1 and returns 4 houses
    state = mustApply(state, 'p1', { type: 'BUILD_HOUSE', tileIndex: 37 });
    assert.equal(state.properties[37].houses, 5);
    assert.equal(state.bankHotels, 11);
    assert.equal(state.bankHouses, 4);

    // Hotel shortage blocks upgrading when bankHotels === 0
    state.bankHotels = 0;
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
    // +$200 GO, -$100 (2x $50 RR rent)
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
  it('swaps cash, properties, and jail card, charging 10% interest on mortgaged tiles', () => {
    let state = createInitialGameState(makePlayers(2));
    state.properties[37].ownerId = 'p1'; // Park Place, mortgage $175 -> 10% = $18
    state.properties[37].mortgaged = true;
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
    assert.equal(state.players[1].cash, 1500 + 100 - 18); // $1,582
  });

  it('blocks trading any property in a color group with houses', () => {
    const state = createInitialGameState(makePlayers(2));
    state.properties[1].ownerId = 'p1';
    state.properties[3].ownerId = 'p1';
    state.properties[1].houses = 1;

    const res = applyAction(state, 'p1', {
      type: 'PROPOSE_TRADE',
      toId: 'p2',
      offerCash: 0,
      offerTiles: [3],
      offerJailCards: 0,
      requestCash: 100,
      requestTiles: [],
      requestJailCards: 0,
    });
    assert.equal(res.ok, false);
  });
});

describe('Debt, Bankruptcy, and Win Detection', () => {
  it('handles bankruptcy to player (sells houses at 50%, transfers tiles/cash/jail cards, charges 10% interest)', () => {
    let state = createInitialGameState(makePlayers(3));
    state.players[0].cash = 10;
    state.players[0].jailCards.push('community');
    state.properties[1].ownerId = 'p1';
    state.properties[3].ownerId = 'p1';
    state.properties[1].houses = 1; // houseCost $50 -> sells for $25
    state.bankHouses = 31;
    state.properties[12].ownerId = 'p1';
    state.properties[12].mortgaged = true; // interest = $8

    assert.equal(getMaxLiquidationValue(state, 'p1'), 10 + 25 + 30 + 30);
    assert.equal(getNetWorth(state, 'p1'), 10 + 60 + 60 + 50 + 75);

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
    // p2 gained $10 cash + $25 house proceeds - $8 mortgage interest
    assert.equal(state.players[1].cash, 1500 + 10 + 25 - 8);
    assert.equal(state.phase, 'pre_roll');
    assert.equal(state.currentPlayerIndex, 1);
  });

  it('handles bankruptcy to bank: clears mortgages, queues auctions, detects winner when 1 left', () => {
    let state = createInitialGameState(makePlayers(3));
    state.players[0].cash = 5;
    state.properties[1].ownerId = 'p1';
    state.properties[1].mortgaged = true;
    state.properties[3].ownerId = 'p1';
    state.players[0].position = 1;

    // Land on Income Tax (4) -> $200 debt to bank
    state = mustApply(state, 'p1', { type: 'ROLL_DICE' }, { dice: [1, 2] });
    assert.equal(state.phase, 'debt');
    state = mustApply(state, 'p1', { type: 'DECLARE_BANKRUPTCY' });

    assert.equal(state.players[0].bankrupt, true);
    assert.equal(state.properties[1].ownerId, null);
    assert.equal(state.properties[1].mortgaged, false);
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
  it('runs 150 steps with 3 bots without throwing or getting stuck', () => {
    const rng = makeSeededRng(2026);
    let now = 10_000;
    let state = createInitialGameState(makePlayers(3, true), { fastStart: true }, { rng, now });

    for (let step = 0; step < 150; step++) {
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
          const res = applyAction(state, p.id, action, { rng, now });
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

  it('manages room lifecycle, distinct ring colors, and host transfer', () => {
    const code = generateRoomCode(new Set(['ABCDEF']));
    assert.equal(code.length, 6);

    const ctrl = createRoomController({ code, mode: 'local' });
    ctrl.joinPlayer({ playerId: 'h1', name: 'Host', avatar: DEFAULT_AVATAR });
    ctrl.joinPlayer({ playerId: 'h2', name: 'Guest', avatar: DEFAULT_AVATAR });
    ctrl.addBot('h1');

    const s1 = ctrl.getState();
    assert.equal(s1.hostId, 'h1');
    assert.equal(s1.lobbyPlayers.length, 3);
    const rings = new Set(s1.lobbyPlayers.map((p) => p.avatar.ringColor));
    assert.equal(rings.size, 3);

    ctrl.leavePlayer('h1');
    assert.equal(ctrl.getState().hostId, 'h2');

    ctrl.destroy();
  });
});
