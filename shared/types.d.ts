// TypeScript definitions for MochiPoly shared modules

// --- Cosmetics ---

export type SpeciesId = 'cat' | 'bunny' | 'puppy' | 'frog' | 'bear' | 'duck';
export type PaletteId =
  | 'cream'
  | 'peach'
  | 'mint'
  | 'honey'
  | 'taro'
  | 'sky'
  | 'latte'
  | 'berry';
export type ExpressionId =
  | 'sparkle'
  | 'happy'
  | 'sleepy'
  | 'smug'
  | 'star'
  | 'blush';
export type HatId =
  | 'none'
  | 'crown'
  | 'tophat'
  | 'beret'
  | 'bow'
  | 'headphones'
  | 'witch'
  | 'cap'
  | 'sprout'
  | 'chef';
export type OutfitId =
  | 'none'
  | 'tuxedo'
  | 'hoodie'
  | 'princess'
  | 'sailor'
  | 'cape'
  | 'overalls'
  | 'kimono'
  | 'vest'
  | 'pajama';
export type AccessoryId =
  | 'none'
  | 'glasses'
  | 'starshades'
  | 'monocle'
  | 'hearts'
  | 'moneybag'
  | 'boba'
  | 'daisy';
export type RingColorId =
  | 'coral'
  | 'ocean'
  | 'sun'
  | 'grape'
  | 'leaf'
  | 'tangerine';

export interface CosmeticItem<T extends string = string> {
  id: T;
  name: string;
}

export interface PaletteDef extends CosmeticItem<PaletteId> {
  base: string;
  shade: string;
  ear: string;
  cheek: string;
  belly: string;
}

export interface RingColorDef extends CosmeticItem<RingColorId> {
  hex: string;
  soft: string;
}

export interface AvatarConfig {
  species: SpeciesId;
  palette: PaletteId;
  expression: ExpressionId;
  hat: HatId;
  outfit: OutfitId;
  accessory: AccessoryId;
  ringColor: RingColorId;
}

export interface AvatarPreset {
  id: string;
  name: string;
  avatar: AvatarConfig;
}

// --- Board Data ---

export type TileType =
  | 'go'
  | 'property'
  | 'railroad'
  | 'utility'
  | 'tax'
  | 'chance'
  | 'community'
  | 'jail'
  | 'airport'
  | 'festival';

export type ColorGroup =
  | 'brown'
  | 'lightblue'
  | 'pink'
  | 'orange'
  | 'red'
  | 'yellow'
  | 'green'
  | 'darkblue';

export type TileGroup = ColorGroup | 'railroad' | 'utility';

export interface TileDef {
  index: number;
  type: TileType;
  name: string;
  shortName: string;
  viLabel?: string;
  group?: TileGroup;
  price?: number;
  houseCost?: number;
  mortgage?: number;
  /** [base, 1H, 2H, 3H, 4H, hotel] */
  rents?: [number, number, number, number, number, number];
  taxAmount?: number;
}

// --- Cards ---

export type CardDeck = 'chance' | 'community';

export type CardEffect =
  | { type: 'advanceTo'; target: number; collectGo: boolean }
  | {
      type: 'advanceNearest';
      targetType: 'railroad' | 'utility';
      multiplier: number;
    }
  | { type: 'moveRelative'; delta: number }
  | { type: 'cash'; amount: number }
  | { type: 'jailFree' }
  | { type: 'goToJail' }
  | { type: 'repairs'; perHouse: number; perHotel: number }
  | { type: 'payEach'; amount: number }
  | { type: 'collectEach'; amount: number };

export interface CardDef {
  id: string;
  deck: CardDeck;
  title: string;
  text: string;
  enText: string;
  effect: CardEffect;
}

// --- Game Engine ---

export type MapId = 'tropical' | 'cyberpunk';

export interface GameRules {
  freeBuild: boolean;
  fastStart: boolean;
  auctionSeconds: number;
  turnSeconds: number;
  mapId: MapId;
  /** @deprecated Kept optional for backwards compatibility; ignored by engine. */
  freeParkingPot?: boolean;
}

export type GamePhase =
  | 'pre_roll'
  | 'airport_select'
  | 'festival_select'
  | 'buy_or_auction'
  | 'upgrade_prompt'
  | 'auction'
  | 'card_reveal'
  | 'utility_roll'
  | 'debt'
  | 'post_roll'
  | 'finished';

export type EventKind =
  | 'roll'
  | 'doubles'
  | 'move'
  | 'pass_go'
  | 'buy'
  | 'rent'
  | 'tax'
  | 'cash_gain'
  | 'cash_loss'
  | 'card'
  | 'build'
  | 'sell'
  | 'jail'
  | 'jail_card_gain'
  | 'jail_free'
  | 'airport_ready'
  | 'airport_fly'
  | 'festival'
  | 'sale_offer'
  | 'sale_accept'
  | 'autoplay'
  | 'auction_start'
  | 'bid'
  | 'auction_win'
  | 'trade_offer'
  | 'trade_accept'
  | 'bankrupt'
  | 'turn'
  | 'win';

export interface LobbyPlayer {
  id: string;
  name: string;
  avatar: AvatarConfig;
  isBot: boolean;
  connected: boolean;
}

export interface PlayerState extends LobbyPlayer {
  cash: number;
  position: number;
  laps: number;
  inJail: boolean;
  jailTurns: number;
  jailCards: CardDeck[];
  bankrupt: boolean;
  atAirport: boolean;
  autoPlay: boolean;
}

export interface PropertyState {
  ownerId: string | null;
  /** 0..4 houses, 5 = hotel */
  houses: number;
  /** Always false in current ruleset (no mortgage). */
  mortgaged: boolean;
}

export interface MoveRecord {
  id: number;
  playerId: string;
  from: number;
  to: number;
  steps: number[];
  passedGo: boolean;
  reason: 'roll' | 'card' | 'jail' | 'back' | 'airport';
}

export interface FestivalState {
  tileIndex: number;
  hostPlayerId: string;
  multiplier: number;
  hostCount: number;
}

export interface SaleOffer {
  id: string;
  sellerId: string;
  buyerId: string | 'all';
  tileIndex: number;
  price: number;
  houses: number;
  declinedBy: string[];
  createdAt: number;
}

export interface PendingCard {
  playerId: string;
  card: CardDef;
}

export interface PendingUtility {
  playerId: string;
  tileIndex: number;
  ownerId: string;
  multiplier: 10;
}

export interface AuctionState {
  tileIndex: number;
  highestBid: number;
  highestBidderId: string | null;
  passedIds: string[];
  startedAt: number;
  endsAt: number;
  durationMs: number;
}

export interface AuctionQueueState {
  tileIndices: number[];
  resumePhase: 'pre_roll' | 'post_roll';
  resumePlayerIndex: number;
  resumeCanRollAgain: boolean;
}

export type DebtAfterPay =
  | { type: 'move_from_jail'; dice: [number, number] }
  | { type: 'pay_each'; targets: string[]; perPlayer: number }
  | { type: 'advance_turn' };

export interface PendingDebt {
  playerId: string;
  creditorId: string | null;
  amount: number;
  reason: string;
  resumePhase: 'pre_roll' | 'post_roll' | 'buy_or_auction';
  afterPay: DebtAfterPay | null;
  toPot: boolean;
  eventKind: EventKind;
  tileIndex?: number;
}

export interface TradeOffer {
  id: string;
  fromId: string;
  toId: string;
  offerCash: number;
  offerTiles: number[];
  offerJailCards: number;
  requestCash: number;
  requestTiles: number[];
  requestJailCards: number;
  createdAt: number;
}

export interface LogEntry {
  id: number;
  turn: number;
  kind: EventKind;
  text: string;
  playerId?: string;
  time: number;
}

export interface GameEvent {
  seq: number;
  kind: EventKind;
  text: string;
  time: number;
  playerId?: string;
  targetPlayerId?: string;
  tileIndex?: number;
  amount?: number;
  dice?: [number, number];
  isDouble?: boolean;
  cardId?: string;
  cardUsed?: boolean;
}

export interface GameState {
  phase: GamePhase;
  turnNumber: number;
  currentPlayerIndex: number;
  rules: GameRules;
  players: PlayerState[];
  properties: Record<number, PropertyState>;
  bankHouses: number;
  bankHotels: number;
  freeParkingPot: number;
  chanceDeck: string[];
  communityDeck: string[];
  dice: [number, number] | null;
  doublesCount: number;
  canRollAgain: boolean;
  lastMove: MoveRecord | null;
  pendingBuyTile: number | null;
  boughtTileThisTurn: number | null;
  pendingUpgradeTile: number | null;
  pendingCard: PendingCard | null;
  pendingUtility: PendingUtility | null;
  festival: FestivalState | null;
  festivalHostCount: number;
  auction: AuctionState | null;
  auctionQueue: AuctionQueueState | null;
  pendingDebt: PendingDebt | null;
  trades: TradeOffer[];
  nextTradeId: number;
  saleOffers: SaleOffer[];
  nextSaleOfferId: number;
  nextMoveId: number;
  actionDeadline: number | null;
  actionDurationMs: number | null;
  actionActorId: string | null;
  winnerId: string | null;
  eliminationOrder: string[];
  logs: LogEntry[];
  recentEvents: GameEvent[];
  eventSeq: number;
}

export type GameAction =
  | { type: 'ROLL_DICE' }
  | { type: 'PAY_JAIL_FINE' }
  | { type: 'USE_JAIL_CARD' }
  | { type: 'BUY_PROPERTY' }
  | { type: 'DECLINE_PROPERTY' }
  | { type: 'UPGRADE_PROPERTY' }
  | { type: 'SKIP_UPGRADE' }
  | { type: 'FLY_TO_TILE'; tileIndex: number }
  | { type: 'SELECT_FESTIVAL_TILE'; tileIndex: number }
  | { type: 'SKIP_FESTIVAL' }
  | { type: 'PLACE_BID'; amount: number }
  | { type: 'PASS_AUCTION' }
  | { type: 'ACK_CARD' }
  | { type: 'ROLL_UTILITY' }
  | { type: 'BUILD_HOUSE'; tileIndex: number }
  | { type: 'SELL_HOUSE'; tileIndex: number; stripGroup?: boolean }
  | { type: 'SELL_PROPERTY_BANK'; tileIndex: number }
  | {
      type: 'CREATE_SALE_OFFER';
      tileIndex: number;
      buyerId: string | 'all';
      price: number;
    }
  | { type: 'BUY_SALE_OFFER'; offerId: string }
  | { type: 'DECLINE_SALE_OFFER'; offerId: string }
  | { type: 'CANCEL_SALE_OFFER'; offerId: string }
  | { type: 'SET_AUTOPLAY'; enabled: boolean }
  | {
      type: 'PROPOSE_TRADE';
      toId: string;
      offerCash: number;
      offerTiles: number[];
      offerJailCards: number;
      requestCash: number;
      requestTiles: number[];
      requestJailCards: number;
    }
  | { type: 'RESPOND_TRADE'; tradeId: string; accept: boolean }
  | { type: 'CANCEL_TRADE'; tradeId: string }
  | { type: 'PAY_DEBT' }
  | { type: 'DECLARE_BANKRUPTCY' }
  | { type: 'END_TURN' };

export interface RuleCheck {
  ok: boolean;
  reason?: string;
  cost?: number;
  refund?: number;
  value?: number;
}

export type ActionResult =
  | { ok: true; state: GameState }
  | { ok: false; error: string; state: GameState };

export interface TickAuctionResult {
  changed: boolean;
  state: GameState;
}

export interface TickTurnTimerResult {
  changed: boolean;
  state: GameState;
}

export interface ActionOptions {
  now?: number;
  rng?: () => number;
  dice?: [number, number];
  isAutoPlay?: boolean;
}

export interface CreateGameOptions {
  rng?: () => number;
  now?: number;
  shuffleDecks?: boolean;
}

// --- Room Controller ---

export type RoomMode = 'socket' | 'peer' | 'local';
export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface RoomState {
  code: string;
  mode: RoomMode;
  status: RoomStatus;
  hostId: string | null;
  rules: GameRules;
  lobbyPlayers: LobbyPlayer[];
  game: GameState | null;
  passAndPlay: boolean;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  name: string;
  avatar: AvatarConfig;
  text: string;
  time: number;
}

export interface EmoteEvent {
  id: string;
  playerId: string;
  name: string;
  emote: string;
  time: number;
}

export type RoomResult =
  | { ok: true; state: RoomState }
  | { ok: false; error: string; state: RoomState };

export interface RoomControllerOptions {
  code?: string;
  mode?: RoomMode;
  rules?: Partial<GameRules>;
  onStateChange?: (state: RoomState) => void;
  onChat?: (msg: ChatMessage) => void;
  onEmote?: (ev: EmoteEvent) => void;
  now?: () => number;
}

export interface RoomController {
  getState(): RoomState;
  joinPlayer(player: {
    playerId: string;
    name: string;
    avatar: AvatarConfig;
  }): RoomResult;
  setConnected(playerId: string, connected: boolean): RoomResult;
  updateProfile(
    playerId: string,
    profile: { name?: string; avatar?: AvatarConfig }
  ): RoomResult;
  updateRules(playerId: string, partial: Partial<GameRules>): RoomResult;
  setPassAndPlay(playerId: string, enabled: boolean): RoomResult;
  addBot(playerId: string): RoomResult;
  removeBot(playerId: string, botId: string): RoomResult;
  kickPlayer(playerId: string, targetId: string): RoomResult;
  leavePlayer(playerId: string): RoomResult;
  startGame(playerId: string): RoomResult;
  restartGame(playerId: string): RoomResult;
  dispatchAction(playerId: string, action: GameAction): RoomResult;
  sendChat(
    playerId: string,
    text: string
  ): { ok: true; message: ChatMessage } | { ok: false; error: string; state: RoomState };
  sendEmote(
    playerId: string,
    emote: string
  ): { ok: true; event: EmoteEvent } | { ok: false; error: string; state: RoomState };
  destroy(): void;
}
