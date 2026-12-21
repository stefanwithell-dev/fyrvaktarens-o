import { BuildingType, GameCard, IslandTile, ResourceAmounts, ResourceKey, ShipOrder, TechKey } from './game.models';

/** The computer seats, in turn order. A duel only uses 'cpu'. */
export type DuelCpuId = 'cpu' | 'cpu2' | 'cpu3';
export type DuelPlayerId = 'player' | DuelCpuId;
/** Every seat's state. The human and the first CPU always play; the others only in larger matches. */
export type DuelPlayers = Record<'player' | 'cpu', DuelPlayer> & Partial<Record<'cpu2' | 'cpu3', DuelPlayer>>;
/** A duel splits the board in halves. The round island has wedges ('land'), canal arms and open sea. */
export type DuelTileZone = 'player_half' | 'canal' | 'cpu_half' | 'land' | 'sea';
/** 'duel': the 10 × 10 board for two. 'ring': the round island split into 3 or 4 wedges. */
export type DuelLayout = 'duel' | 'ring';
export type DuelCycleStep = 1 | 2 | 3 | 4 | 5 | 6;
export type DuelResources = Record<ResourceKey, number>;
export type DuelDifficulty = 'easy' | 'normal' | 'hard';

export interface DuelTile extends IslandTile {
  zone: DuelTileZone;
  isBorderEdge: boolean;
  owner: DuelPlayerId | null;
  /** Whose half or wedge the land belongs to. Unset on canal and sea tiles. */
  home?: DuelPlayerId;
}

export interface DuelPlayer {
  resources: DuelResources;
  techs: Partial<Record<TechKey, boolean>>;
  hand: GameCard[];
  ships: ShipOrder[];
  shipsFulfilled: number;
  goalIndex: number;
  actionsRemaining: number;
}

/** A royal contract both players race for. The first to deliver takes the reward. */
export interface RoyalContract {
  id: number;
  name: string;
  request: ResourceAmounts;
  reward: ResourceAmounts;
  /** The dygn it was posted. It leaves when that dygn ends. */
  postedTurn: number;
}

/** A contested islet in the canal. It pays its holder every round until the rival takes it. */
export interface CanalIslet {
  /** Centre of the islet in tile coordinates. It may sit between tiles (a duel islet is at column 4.5). */
  row: number;
  /** Unset on duel saves from before the round island: the middle of the canal, 4.5. */
  column?: number;
  /** How far (in tiles, any direction) a holder's building on land may stand from the centre and still reach it. Default 1.5. */
  reach?: number;
  /** Kungsholmen in the middle of the round island. Its holder gets an extra action every round. */
  king?: boolean;
  name: string;
  owner: DuelPlayerId | null;
  /** How many times it has been claimed. Each takeover costs more. */
  claims: number;
}

export interface DuelGameState {
  cycleStep: DuelCycleStep;
  turnNumber: number;
  phase: 'player' | 'cpu' | 'ended';
  winner: DuelPlayerId | null;
  difficulty: DuelDifficulty;
  /** Which board the match is played on. Saves from before the round island have none (a duel). */
  layout?: DuelLayout;
  /** Seats in turn order: the human first, then every CPU. */
  seats: DuelPlayerId[];
  /** Seats that people play. Missing means only 'player' (a match on one phone). */
  humans?: DuelPlayerId[];
  /** Names to show for seats online. Missing on the phone, where seats are "Du" and "CPU". */
  names?: Partial<Record<DuelPlayerId, string>>;
  players: DuelPlayers;
  grid: DuelTile[][];
  lastMove: string;
  /** What the CPU did during its latest turn, in order. */
  cpuLog: string[];
  /** Where each CPU move in cpuLog happened, or null for moves without a tile. */
  cpuSpots?: ({ row: number; column: number } | null)[];
  /** Online only: how many log lines were dropped before cpuLog[0], so phones can tell what is new. */
  logStart?: number;
  /** Which CPU made each move in cpuLog. */
  cpuActors?: DuelCpuId[];
  /** Short note about the adaptive tempo the CPU played with last turn. */
  cpuTempo: string;
  /** Round summary for the player: what production, upkeep and damage did last turn. */
  roundReport: string[];
  /** The open royal contract, or null between contracts. */
  contract: RoyalContract | null;
  contractsWon: Partial<Record<DuelPlayerId, number>>;
  islets: CanalIslet[];
}

/** One resource's requirement for the next lighthouse step. */
export interface DuelRequirement {
  key: ResourceKey;
  have: number;
  need: number;
}

export interface DuelNextStep {
  level: number;
  tech: TechKey | null;
  techDone: boolean;
  techCost: DuelRequirement[];
  upgradeCost: DuelRequirement[];
}

export type DuelBuildingType = BuildingType;
