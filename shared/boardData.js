// Official Hasbro Gaming Monopoly Classic (C1009, US standard 40 spaces)
// Browser- and Node-compatible ESM (zero Node-only imports).

export const BOARD_SIZE = 40;
export const STARTING_CASH = 1500;
export const GO_SALARY = 200;
export const JAIL_INDEX = 10;
export const AIRPORT_INDEX = 20;
export const FESTIVAL_INDEX = 30;
export const JAIL_FINE = 50;
export const MAX_JAIL_TURNS = 3;
export const INCOME_TAX = 200;
export const LUXURY_TAX = 100;
export const BANK_HOUSES = 32;
export const BANK_HOTELS = 12;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export const RAILROAD_RENTS = [25, 50, 100, 200];
export const UTILITY_MULTIPLIERS = [4, 10];

/** @type {import('./types.d.ts').ColorGroup[]} */
export const COLOR_GROUPS = [
  'brown',
  'lightblue',
  'pink',
  'orange',
  'red',
  'yellow',
  'green',
  'darkblue',
];

/** @type {Record<import('./types.d.ts').TileGroup, string>} */
export const GROUP_COLORS = {
  brown: '#955436',
  lightblue: '#8FD3F4',
  pink: '#D93A96',
  orange: '#F7941D',
  red: '#ED1B24',
  yellow: '#F7D917',
  green: '#1FB25A',
  darkblue: '#0072BB',
  railroad: '#4A4E69',
  utility: '#5C9EAD',
};

/** @type {Record<import('./types.d.ts').TileGroup, string>} */
export const GROUP_NAMES = {
  brown: 'Nâu',
  lightblue: 'Xanh Nhạt',
  pink: 'Hồng',
  orange: 'Cam',
  red: 'Đỏ',
  yellow: 'Vàng',
  green: 'Xanh Lá',
  darkblue: 'Xanh Đậm',
  railroad: 'Nhà Ga',
  utility: 'Tiện Ích',
};

/** @type {Record<import('./types.d.ts').TileGroup, number[]>} */
export const GROUP_TILES = {
  brown: [1, 3],
  lightblue: [6, 8, 9],
  pink: [11, 13, 14],
  orange: [16, 18, 19],
  red: [21, 23, 24],
  yellow: [26, 27, 29],
  green: [31, 32, 34],
  darkblue: [37, 39],
  railroad: [5, 15, 25, 35],
  utility: [12, 28],
};

/** @type {import('./types.d.ts').TileDef[]} */
export const TILES = [
  {
    index: 0,
    type: 'go',
    name: 'GO',
    shortName: 'GO',
    viLabel: 'Xuất Phát',
  },
  {
    index: 1,
    type: 'property',
    name: 'Mediterranean Avenue',
    shortName: 'Medit.',
    group: 'brown',
    price: 60,
    houseCost: 50,
    mortgage: 30,
    rents: [2, 10, 30, 90, 160, 250],
  },
  {
    index: 2,
    type: 'community',
    name: 'Community Chest',
    shortName: 'Khí Vận',
    viLabel: 'Khí Vận',
  },
  {
    index: 3,
    type: 'property',
    name: 'Baltic Avenue',
    shortName: 'Baltic',
    group: 'brown',
    price: 60,
    houseCost: 50,
    mortgage: 30,
    rents: [4, 20, 60, 180, 320, 450],
  },
  {
    index: 4,
    type: 'tax',
    name: 'Income Tax',
    shortName: 'Thuế TN',
    viLabel: 'Thuế Thu Nhập',
    taxAmount: 200,
  },
  {
    index: 5,
    type: 'railroad',
    name: 'Reading Railroad',
    shortName: 'Reading',
    group: 'railroad',
    price: 200,
    mortgage: 100,
  },
  {
    index: 6,
    type: 'property',
    name: 'Oriental Avenue',
    shortName: 'Oriental',
    group: 'lightblue',
    price: 100,
    houseCost: 50,
    mortgage: 50,
    rents: [6, 30, 90, 270, 400, 550],
  },
  {
    index: 7,
    type: 'chance',
    name: 'Chance',
    shortName: 'Cơ Hội',
    viLabel: 'Cơ Hội',
  },
  {
    index: 8,
    type: 'property',
    name: 'Vermont Avenue',
    shortName: 'Vermont',
    group: 'lightblue',
    price: 100,
    houseCost: 50,
    mortgage: 50,
    rents: [6, 30, 90, 270, 400, 550],
  },
  {
    index: 9,
    type: 'property',
    name: 'Connecticut Avenue',
    shortName: 'Conn.',
    group: 'lightblue',
    price: 120,
    houseCost: 50,
    mortgage: 60,
    rents: [8, 40, 100, 300, 450, 600],
  },
  {
    index: 10,
    type: 'jail',
    name: 'Jail / Just Visiting',
    shortName: 'Tù',
    viLabel: 'Nhà Tù / Thăm Tù',
  },
  {
    index: 11,
    type: 'property',
    name: 'St. Charles Place',
    shortName: 'St.Charles',
    group: 'pink',
    price: 140,
    houseCost: 100,
    mortgage: 70,
    rents: [10, 50, 150, 450, 625, 750],
  },
  {
    index: 12,
    type: 'utility',
    name: 'Electric Company',
    shortName: 'Electric',
    viLabel: 'Công Ty Điện',
    group: 'utility',
    price: 150,
    mortgage: 75,
  },
  {
    index: 13,
    type: 'property',
    name: 'States Avenue',
    shortName: 'States',
    group: 'pink',
    price: 140,
    houseCost: 100,
    mortgage: 70,
    rents: [10, 50, 150, 450, 625, 750],
  },
  {
    index: 14,
    type: 'property',
    name: 'Virginia Avenue',
    shortName: 'Virginia',
    group: 'pink',
    price: 160,
    houseCost: 100,
    mortgage: 80,
    rents: [12, 60, 180, 500, 700, 900],
  },
  {
    index: 15,
    type: 'railroad',
    name: 'Pennsylvania Railroad',
    shortName: 'Penn RR',
    group: 'railroad',
    price: 200,
    mortgage: 100,
  },
  {
    index: 16,
    type: 'property',
    name: 'St. James Place',
    shortName: 'St.James',
    group: 'orange',
    price: 180,
    houseCost: 100,
    mortgage: 90,
    rents: [14, 70, 200, 550, 750, 950],
  },
  {
    index: 17,
    type: 'community',
    name: 'Community Chest',
    shortName: 'Khí Vận',
    viLabel: 'Khí Vận',
  },
  {
    index: 18,
    type: 'property',
    name: 'Tennessee Avenue',
    shortName: 'Tenn.',
    group: 'orange',
    price: 180,
    houseCost: 100,
    mortgage: 90,
    rents: [14, 70, 200, 550, 750, 950],
  },
  {
    index: 19,
    type: 'property',
    name: 'New York Avenue',
    shortName: 'New York',
    group: 'orange',
    price: 200,
    houseCost: 100,
    mortgage: 100,
    rents: [16, 80, 220, 600, 800, 1000],
  },
  {
    index: 20,
    type: 'airport',
    name: 'Sân Bay',
    shortName: 'SÂN BAY',
    viLabel: 'Bay bất kỳ ô nào lượt sau',
  },
  {
    index: 21,
    type: 'property',
    name: 'Kentucky Avenue',
    shortName: 'Kentucky',
    group: 'red',
    price: 220,
    houseCost: 150,
    mortgage: 110,
    rents: [18, 90, 250, 700, 875, 1050],
  },
  {
    index: 22,
    type: 'chance',
    name: 'Chance',
    shortName: 'Cơ Hội',
    viLabel: 'Cơ Hội',
  },
  {
    index: 23,
    type: 'property',
    name: 'Indiana Avenue',
    shortName: 'Indiana',
    group: 'red',
    price: 220,
    houseCost: 150,
    mortgage: 110,
    rents: [18, 90, 250, 700, 875, 1050],
  },
  {
    index: 24,
    type: 'property',
    name: 'Illinois Avenue',
    shortName: 'Illinois',
    group: 'red',
    price: 240,
    houseCost: 150,
    mortgage: 120,
    rents: [20, 100, 300, 750, 925, 1100],
  },
  {
    index: 25,
    type: 'railroad',
    name: 'B&O Railroad',
    shortName: 'B&O RR',
    group: 'railroad',
    price: 200,
    mortgage: 100,
  },
  {
    index: 26,
    type: 'property',
    name: 'Atlantic Avenue',
    shortName: 'Atlantic',
    group: 'yellow',
    price: 260,
    houseCost: 150,
    mortgage: 130,
    rents: [22, 110, 330, 800, 975, 1150],
  },
  {
    index: 27,
    type: 'property',
    name: 'Ventnor Avenue',
    shortName: 'Ventnor',
    group: 'yellow',
    price: 260,
    houseCost: 150,
    mortgage: 130,
    rents: [22, 110, 330, 800, 975, 1150],
  },
  {
    index: 28,
    type: 'utility',
    name: 'Water Works',
    shortName: 'Water',
    viLabel: 'Nhà Máy Nước',
    group: 'utility',
    price: 150,
    mortgage: 75,
  },
  {
    index: 29,
    type: 'property',
    name: 'Marvin Gardens',
    shortName: 'Marvin',
    group: 'yellow',
    price: 280,
    houseCost: 150,
    mortgage: 140,
    rents: [24, 120, 360, 850, 1025, 1200],
  },
  {
    index: 30,
    type: 'festival',
    name: 'Tổ Chức Giải Đấu',
    shortName: 'GIẢI ĐẤU',
    viLabel: 'Tăng giá trị ô đất (×2→×5)',
  },
  {
    index: 31,
    type: 'property',
    name: 'Pacific Avenue',
    shortName: 'Pacific',
    group: 'green',
    price: 300,
    houseCost: 200,
    mortgage: 150,
    rents: [26, 130, 390, 900, 1100, 1275],
  },
  {
    index: 32,
    type: 'property',
    name: 'North Carolina Avenue',
    shortName: 'N.Carolina',
    group: 'green',
    price: 300,
    houseCost: 200,
    mortgage: 150,
    rents: [26, 130, 390, 900, 1100, 1275],
  },
  {
    index: 33,
    type: 'community',
    name: 'Community Chest',
    shortName: 'Khí Vận',
    viLabel: 'Khí Vận',
  },
  {
    index: 34,
    type: 'property',
    name: 'Pennsylvania Avenue',
    shortName: 'Penn Ave',
    group: 'green',
    price: 320,
    houseCost: 200,
    mortgage: 160,
    rents: [28, 150, 450, 1000, 1200, 1400],
  },
  {
    index: 35,
    type: 'railroad',
    name: 'Short Line',
    shortName: 'Short Line',
    group: 'railroad',
    price: 200,
    mortgage: 100,
  },
  {
    index: 36,
    type: 'chance',
    name: 'Chance',
    shortName: 'Cơ Hội',
    viLabel: 'Cơ Hội',
  },
  {
    index: 37,
    type: 'property',
    name: 'Park Place',
    shortName: 'Park Pl.',
    group: 'darkblue',
    price: 350,
    houseCost: 200,
    mortgage: 175,
    rents: [35, 175, 500, 1100, 1300, 1500],
  },
  {
    index: 38,
    type: 'tax',
    name: 'Luxury Tax',
    shortName: 'Thuế XX',
    viLabel: 'Thuế Xa Xỉ',
    taxAmount: 100,
  },
  {
    index: 39,
    type: 'property',
    name: 'Boardwalk',
    shortName: 'Boardwalk',
    group: 'darkblue',
    price: 400,
    houseCost: 200,
    mortgage: 200,
    rents: [50, 200, 600, 1400, 1700, 2000],
  },
];

/**
 * 10% mortgage interest rounded up (Park Place $175 -> $18; Utilities $75 -> $8).
 * @param {import('./types.d.ts').TileDef | undefined | null} tile
 * @returns {number}
 */
export function getMortgageInterest(tile) {
  if (!tile || typeof tile.mortgage !== 'number') return 0;
  return Math.ceil(tile.mortgage * 0.1);
}

/**
 * Full unmortgage cost = mortgage value + 10% interest.
 * @param {import('./types.d.ts').TileDef | undefined | null} tile
 * @returns {number}
 */
export function getUnmortgageCost(tile) {
  if (!tile || typeof tile.mortgage !== 'number') return 0;
  return tile.mortgage + getMortgageInterest(tile);
}

/**
 * Tile indices belonging to a group.
 * @param {import('./types.d.ts').TileGroup | string} group
 * @returns {number[]}
 */
export function getGroupTiles(group) {
  return /** @type {Record<string, number[]>} */ (GROUP_TILES)[group] ?? [];
}

/**
 * Whether a tile can be purchased/owned.
 * @param {import('./types.d.ts').TileDef | undefined | null} tile
 * @returns {boolean}
 */
export function isOwnable(tile) {
  return Boolean(
    tile &&
      (tile.type === 'property' ||
        tile.type === 'railroad' ||
        tile.type === 'utility')
  );
}
