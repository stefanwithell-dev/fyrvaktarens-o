import { BuildingType, GameCard, IslandTile, ResourceKey, ShipOrder, TechKey } from './game.models';

export type DuelPlayerId = 'player' | 'cpu';
export type DuelTileZone = 'player_half' | 'canal' | 'cpu_half';
export type DuelCycleStep = 1 | 2 | 3 | 4 | 5 | 6;
export type DuelResources = Record<ResourceKey, number>;
export type DuelDifficulty = 'easy' | 'normal' | 'hard';

export interface DuelTile extends IslandTile {
  zone: DuelTileZone;
  isBorderEdge: boolean;
  owner: DuelPlayerId | null;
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

export interface DuelGameState {
  cycleStep: DuelCycleStep;
  turnNumber: number;
  phase: 'player' | 'cpu' | 'ended';
  winner: DuelPlayerId | null;
  difficulty: DuelDifficulty;
  players: Record<DuelPlayerId, DuelPlayer>;
  grid: DuelTile[][];
  lastMove: string;
  /** What the CPU did during its latest turn, in order. */
  cpuLog: string[];
  /** Where each CPU move in cpuLog happened, or null for moves without a tile. */
  cpuSpots?: ({ row: number; column: number } | null)[];
  /** Short note about the adaptive tempo the CPU played with last turn. */
  cpuTempo: string;
  /** Round summary for the player: what production, upkeep and damage did last turn. */
  roundReport: string[];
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
