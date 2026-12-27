import { BuildingDefinition, BuildingType, GameCard, IslandTile, ResourceAmounts, ResourceKey, ShipOrder, TechKey } from './game.models';

/** The computer seats, in turn order. A duel only uses 'cpu'. */
export type DuelCpuId = 'cpu' | 'cpu2' | 'cpu3';
export type DuelPlayerId = 'player' | DuelCpuId;
/** Every seat's state. The human and the first CPU always play; the others only in larger matches. */
export type DuelPlayers = Record<'player' | 'cpu', DuelPlayer> & Partial<Record<'cpu2' | 'cpu3', DuelPlayer>>;
/** Research in a duel: the shared keys plus the steps only the duel's chain has. */
export type DuelTechKey = TechKey | 'storm_catcher' | 'coffee_machine'
  | 'mirror_shield' | 'bomb_net' | 'beacon_laser' | 'bomb_ship' | 'shield_dome' | 'laser_overload' | 'chain_bomb';
export type DuelTechs = Partial<Record<DuelTechKey, boolean>>;
/** The three acts of the research chain: lighthouse keeper, inventor, mad scientist. */
export type ResearchAct = 1 | 2 | 3;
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
  techs: DuelTechs;
  /** The round (see roundStamp in duel-rules) of the latest research. The first one each round costs no action. */
  researchedAt?: number;
  hand: GameCard[];
  ships: ShipOrder[];
  shipsFulfilled: number;
  /** Purchases on the black market. Each one raises the price of the next. */
  marketBuys?: number;
  goalIndex: number;
  actionsRemaining: number;
  /** The round of the latest laser shot: the beam needs a round to charge. */
  laserAt?: number;
  /** The bomb ship at sea. It arrives when its owner's next turn begins. */
  bombShip?: BombShip | null;
  /** The latest dygn someone let fog out over this seat's lighthouse. The next fog has to wait (see FOG_EVERY). */
  foggedTurn?: number;
  /** The first round (see roundStamp) when that fog is gone and the laser works again. */
  foggedUntil?: number;
  /** How many attacks this seat has taken in a round, so three rivals cannot flatten one island at once. */
  hits?: { round: number; count: number };
  /** Shots and ships sent in a dygn. The easy computer holds back. */
  attacks?: { turn: number; count: number };
  /** True once the lighthouse has fallen: the island is gone and the seat plays no more turns. */
  out?: boolean;
}

/** The fog harms nothing: it only puts out a rival's laser for a couple of rounds. */
export type DuelWeapon = 'laser' | 'bomb' | 'fog';

/**
 * One attack as the board shows it: a laser shot, a bomb ship setting out, a bomb landing, or a flask of fog.
 * The rules have already settled it, so this only says what to draw.
 */
export interface AttackShot {
  /** Counts up through the match, so a phone knows which shots it has shown. */
  id: number;
  by: DuelPlayerId;
  kind: 'laser' | 'launch' | 'landing' | 'fog';
  outcome: 'damaged' | 'destroyed' | 'shield' | 'net' | 'mine' | 'miss' | 'sent';
  /** The islet station that took part: the mirror the beam went by, or the mines the ship ran into. */
  via?: BoardSpot;
  /** What was aimed at. */
  at: BoardSpot;
  /** The shield that answered. When the beam bounced, hits holds where it went. */
  shield?: BoardSpot;
  /** Every tile that took damage. A bridge lies on several. */
  hits: BoardSpot[];
  /** When a lighthouse fell: every other tile of the island that went with it. */
  razed?: BoardSpot[];
  /** When a bridge fell: the buildings it cut off, and who has them now. */
  handed?: HandedSpot[];
}

export interface BoardSpot { row: number; column: number }

/** A building that changed hands, and the seat that got it. */
export interface HandedSpot extends BoardSpot { to: DuelPlayerId }

export interface BombShip { row: number; column: number; target: DuelPlayerId; launchedAt: number }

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
  /** What its holder has built on it. Whoever takes the islet takes the station too. */
  station?: IsletStation;
  /** True when the station has done its work this dygn. It is ready again at dawn. */
  spent?: boolean;
}

/** One station for each act: salvage from wrecks, mines against bomb ships, a mirror that aims the laser past shields. */
export type IsletStation = 'salvage' | 'mines' | 'relay';

/** What lightning at dawn did to one lighthouse. */
export interface DoomHit extends BoardSpot {
  seat: DuelPlayerId;
  /** Hearts it took. */
  loss: number;
}

/** Where one seat stood when the match stopped at one of its limits. */
export interface VerdictRow {
  seat: DuelPlayerId;
  hearts: number;
  most: number;
  gone: number;
  /** Lighthouse level. */
  level: number;
  /** Buildings that are not damaged. */
  buildings: number;
}

/** What stopped a match that nobody had won: so many rounds, or so many hours. */
export interface MatchLimit { unit: 'rounds' | 'hours'; count: number }

/** How a match that ran out of rounds or time was decided. */
export interface Verdict {
  limit: MatchLimit;
  /** The first thing that told the winner and the runner-up apart. 'order' means they were equal in everything. */
  by: 'hearts' | 'level' | 'buildings' | 'order';
  /** Every seat, best first. Seats without a lighthouse have most 0. */
  standings: VerdictRow[];
}

export interface DuelGameState {
  /** The latest lightning at dawn, so it can be shown. */
  doom?: { turn: number; hits: DoomHit[] };
  cycleStep: DuelCycleStep;
  turnNumber: number;
  phase: 'player' | 'cpu' | 'ended';
  winner: DuelPlayerId | null;
  /** Set when the match stopped at a limit instead of with one lighthouse left. */
  verdict?: Verdict;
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
  /** The attack behind each line in cpuLog, or null for other moves. */
  cpuShots?: (AttackShot | null)[];
  /** The latest attack by anyone. */
  lastShot?: AttackShot;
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
  /** True when the research that unlocks this level is done. */
  techDone: boolean;
  /** Research steps left before this level opens, the next one included. */
  techsLeft: number;
  upgradeCost: DuelRequirement[];
}

/** The next step of the research chain. */
export interface DuelResearchStep {
  key: DuelTechKey;
  cost: DuelRequirement[];
  /** True when it costs no action: the first research of the round. */
  free: boolean;
}

export type DuelBuildingType = BuildingType;

/** What a building is at one level: an upgrade turns it into a new kind of building. */
export interface BuildingForm {
  name: string;
  description: string;
  produces: ResourceAmounts;
  consumes?: ResourceAmounts;
}

export interface DuelBuildingDefinition extends Omit<BuildingDefinition, 'requiresTech'> {
  requiresTech?: DuelTechKey;
  /** What it becomes at level 2, 3 and so on. Buildings without forms only grow. */
  forms?: BuildingForm[];
}
