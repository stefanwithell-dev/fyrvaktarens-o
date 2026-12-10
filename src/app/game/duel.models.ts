import { BuildingType, GameCard, IslandTile, ResourceKey, ShipOrder, TechKey } from './game.models';

export type DuelPlayerId = 'player' | 'cpu';
export type DuelTileZone = 'player_half' | 'center_contested' | 'cpu_half';
export type DuelCycleStep = 1 | 2 | 3 | 4 | 5 | 6;
export type DuelResources = Record<ResourceKey, number>;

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
  handRedrawUsed: boolean;
}

export interface DuelGameState {
  cycleStep: DuelCycleStep;
  turnNumber: number;
  phase: 'player' | 'cpu' | 'ended';
  winner: DuelPlayerId | null;
  players: Record<DuelPlayerId, DuelPlayer>;
  grid: DuelTile[][];
  lastMove: string;
}

export type DuelBuildingType = BuildingType;