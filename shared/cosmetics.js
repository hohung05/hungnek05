// MochiPoly kawaii mascot cosmetics catalog
// Browser- and Node-compatible ESM (zero Node-only imports).

/** @type {import('./types.d.ts').CosmeticItem<import('./types.d.ts').SpeciesId>[]} */
export const SPECIES = [
  { id: 'cat', name: 'Mochi Mèo' },
  { id: 'bunny', name: 'Boba Thỏ' },
  { id: 'puppy', name: 'Pudding Cún' },
  { id: 'frog', name: 'Matcha Ếch' },
  { id: 'bear', name: 'Taro Gấu' },
  { id: 'duck', name: 'Yuzu Vịt' },
];

/** @type {import('./types.d.ts').PaletteDef[]} */
export const PALETTES = [
  {
    id: 'cream',
    name: 'Kem Sữa',
    base: '#FFF6E8',
    shade: '#F0DEC4',
    ear: '#FFB6C6',
    cheek: '#FF9EB5',
    belly: '#FFFFFF',
  },
  {
    id: 'peach',
    name: 'Đào Ngọt',
    base: '#FFD3C0',
    shade: '#F2B298',
    ear: '#FF8FA8',
    cheek: '#FF7D99',
    belly: '#FFF2EB',
  },
  {
    id: 'mint',
    name: 'Bạc Hà',
    base: '#BEEFD4',
    shade: '#92D8B2',
    ear: '#FFABC0',
    cheek: '#FF9CB4',
    belly: '#EEFCF4',
  },
  {
    id: 'honey',
    name: 'Mật Ong',
    base: '#FFE08A',
    shade: '#F2C14E',
    ear: '#FFA987',
    cheek: '#FF917A',
    belly: '#FFF8DF',
  },
  {
    id: 'taro',
    name: 'Khoai Môn',
    base: '#D9C7F7',
    shade: '#B99EEB',
    ear: '#FFB3CF',
    cheek: '#FF9CC2',
    belly: '#F5F0FF',
  },
  {
    id: 'sky',
    name: 'Mây Xanh',
    base: '#BFE4FF',
    shade: '#91C8F5',
    ear: '#FFB2C9',
    cheek: '#FF99B8',
    belly: '#EFF8FF',
  },
  {
    id: 'latte',
    name: 'Cà Phê Sữa',
    base: '#E2C09F',
    shade: '#C59B74',
    ear: '#F4A6A6',
    cheek: '#F28E8E',
    belly: '#FAF0E4',
  },
  {
    id: 'berry',
    name: 'Dâu Tây',
    base: '#FFB8CE',
    shade: '#EC8FAA',
    ear: '#FF7A9E',
    cheek: '#FF6B93',
    belly: '#FFEFF4',
  },
];

/** @type {import('./types.d.ts').CosmeticItem<import('./types.d.ts').ExpressionId>[]} */
export const EXPRESSIONS = [
  { id: 'sparkle', name: 'Long Lanh' },
  { id: 'happy', name: 'Cười Tít' },
  { id: 'sleepy', name: 'Ngái Ngủ' },
  { id: 'smug', name: 'Tự Tin' },
  { id: 'star', name: 'Mắt Sao' },
  { id: 'blush', name: 'Ngại Ngùng' },
];

/** @type {import('./types.d.ts').CosmeticItem<import('./types.d.ts').HatId>[]} */
export const HATS = [
  { id: 'none', name: 'Không Mũ' },
  { id: 'crown', name: 'Vương Miện' },
  { id: 'tophat', name: 'Mũ Tỉ Phú' },
  { id: 'beret', name: 'Mũ Nồi' },
  { id: 'bow', name: 'Nơ Xinh' },
  { id: 'headphones', name: 'Tai Nghe' },
  { id: 'witch', name: 'Phù Thủy' },
  { id: 'cap', name: 'Mũ Lưỡi Trai' },
  { id: 'sprout', name: 'Mầm Xanh' },
  { id: 'chef', name: 'Đầu Bếp' },
];

/** @type {import('./types.d.ts').CosmeticItem<import('./types.d.ts').OutfitId>[]} */
export const OUTFITS = [
  { id: 'none', name: 'Cơ Bản' },
  { id: 'tuxedo', name: 'Vest Tuxedo' },
  { id: 'hoodie', name: 'Áo Hoodie' },
  { id: 'princess', name: 'Váy Công Chúa' },
  { id: 'sailor', name: 'Thủy Thủ' },
  { id: 'cape', name: 'Áo Choàng' },
  { id: 'overalls', name: 'Quần Yếm' },
  { id: 'kimono', name: 'Kimono' },
  { id: 'vest', name: 'Gile Len' },
  { id: 'pajama', name: 'Pijama Sao' },
];

/** @type {import('./types.d.ts').CosmeticItem<import('./types.d.ts').AccessoryId>[]} */
export const ACCESSORIES = [
  { id: 'none', name: 'Trống' },
  { id: 'glasses', name: 'Kính Tròn' },
  { id: 'starshades', name: 'Kính Sao' },
  { id: 'monocle', name: 'Kính Một Mắt' },
  { id: 'hearts', name: 'Tim Má' },
  { id: 'moneybag', name: 'Túi Tiền' },
  { id: 'boba', name: 'Trà Sữa' },
  { id: 'daisy', name: 'Hoa Cúc' },
];

/** @type {import('./types.d.ts').RingColorDef[]} */
export const RING_COLORS = [
  { id: 'coral', name: 'San Hô', hex: '#FF5A79', soft: '#FFE0E7' },
  { id: 'ocean', name: 'Đại Dương', hex: '#2B90FF', soft: '#DCECFF' },
  { id: 'sun', name: 'Nắng Vàng', hex: '#FFB703', soft: '#FFF1C7' },
  { id: 'grape', name: 'Nho Tím', hex: '#8E5CFF', soft: '#EAE0FF' },
  { id: 'leaf', name: 'Lá Xanh', hex: '#22B573', soft: '#D8F6E8' },
  { id: 'tangerine', name: 'Cam Quýt', hex: '#FF7A2F', soft: '#FFE4D4' },
];

/** @type {import('./types.d.ts').AvatarConfig} */
export const DEFAULT_AVATAR = {
  species: 'cat',
  palette: 'cream',
  expression: 'sparkle',
  hat: 'beret',
  outfit: 'sailor',
  accessory: 'boba',
  ringColor: 'coral',
};

/** @type {import('./types.d.ts').AvatarPreset[]} */
export const PRESETS = [
  {
    id: 'tycoon_cat',
    name: 'Mèo Tỉ Phú',
    avatar: {
      species: 'cat',
      palette: 'cream',
      expression: 'smug',
      hat: 'tophat',
      outfit: 'tuxedo',
      accessory: 'moneybag',
      ringColor: 'sun',
    },
  },
  {
    id: 'boba_bunny',
    name: 'Thỏ Trà Sữa',
    avatar: {
      species: 'bunny',
      palette: 'berry',
      expression: 'sparkle',
      hat: 'bow',
      outfit: 'princess',
      accessory: 'boba',
      ringColor: 'coral',
    },
  },
  {
    id: 'matcha_frog',
    name: 'Ếch Matcha',
    avatar: {
      species: 'frog',
      palette: 'mint',
      expression: 'happy',
      hat: 'sprout',
      outfit: 'overalls',
      accessory: 'daisy',
      ringColor: 'leaf',
    },
  },
  {
    id: 'star_bear',
    name: 'Gấu Quán Sao',
    avatar: {
      species: 'bear',
      palette: 'taro',
      expression: 'star',
      hat: 'headphones',
      outfit: 'hoodie',
      accessory: 'starshades',
      ringColor: 'grape',
    },
  },
];

export const EMOTES = ['😂', '😭', '🔥', '💸', '🎉', '😈', '😍', '🙏'];

export const BOT_NAMES = [
  'Bánh Mochi',
  'Bé Trà Sữa',
  'Cún Pudding',
  'Mèo Matcha',
  'Gấu Taro',
  'Vịt Yuzu',
  'Thỏ Dâu',
  'Bánh Flan',
];

const SPECIES_IDS = new Set(SPECIES.map((x) => x.id));
const PALETTE_IDS = new Set(PALETTES.map((x) => x.id));
const EXPRESSION_IDS = new Set(EXPRESSIONS.map((x) => x.id));
const HAT_IDS = new Set(HATS.map((x) => x.id));
const OUTFIT_IDS = new Set(OUTFITS.map((x) => x.id));
const ACCESSORY_IDS = new Set(ACCESSORIES.map((x) => x.id));
const RING_COLOR_IDS = new Set(RING_COLORS.map((x) => x.id));

function pick(list, rng = Math.random) {
  return list[Math.floor(rng() * list.length)];
}

/**
 * Look up a palette object by id (defaults to cream).
 * @param {string | undefined | null} id
 * @returns {import('./types.d.ts').PaletteDef}
 */
export function getPalette(id) {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0];
}

/**
 * Look up a ring color object by id (defaults to coral).
 * @param {string | undefined | null} id
 * @returns {import('./types.d.ts').RingColorDef}
 */
export function getRingColor(id) {
  return RING_COLORS.find((r) => r.id === id) ?? RING_COLORS[0];
}

/**
 * Create a playful random mascot avatar.
 * @param {string} [ringColor]
 * @param {() => number} [rng]
 * @returns {import('./types.d.ts').AvatarConfig}
 */
export function createRandomAvatar(ringColor, rng = Math.random) {
  const validRing =
    ringColor && RING_COLOR_IDS.has(ringColor)
      ? ringColor
      : pick(RING_COLORS, rng).id;
  return {
    species: pick(SPECIES, rng).id,
    palette: pick(PALETTES, rng).id,
    expression: pick(EXPRESSIONS, rng).id,
    hat: pick(HATS, rng).id,
    outfit: pick(OUTFITS, rng).id,
    accessory: pick(ACCESSORIES, rng).id,
    ringColor: validRing,
  };
}

/**
 * Sanitize untrusted avatar input to valid catalog IDs.
 * @param {any} raw
 * @returns {import('./types.d.ts').AvatarConfig}
 */
export function sanitizeAvatar(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    species: SPECIES_IDS.has(src.species) ? src.species : DEFAULT_AVATAR.species,
    palette: PALETTE_IDS.has(src.palette) ? src.palette : DEFAULT_AVATAR.palette,
    expression: EXPRESSION_IDS.has(src.expression)
      ? src.expression
      : DEFAULT_AVATAR.expression,
    hat: HAT_IDS.has(src.hat) ? src.hat : DEFAULT_AVATAR.hat,
    outfit: OUTFIT_IDS.has(src.outfit) ? src.outfit : DEFAULT_AVATAR.outfit,
    accessory: ACCESSORY_IDS.has(src.accessory)
      ? src.accessory
      : DEFAULT_AVATAR.accessory,
    ringColor: RING_COLOR_IDS.has(src.ringColor)
      ? src.ringColor
      : DEFAULT_AVATAR.ringColor,
  };
}
