export type ResourceKey = 'wood' | 'stone' | 'iron' | 'grain' | 'bread' | 'tools' | 'coins' | 'science'
  // Refined materials: only the duel's evolved buildings make them.
  | 'planks' | 'glass' | 'steel' | 'chemicals';
export type TerrainKey = 'coast' | 'meadow' | 'forest' | 'mountain' | 'iron_vein' | 'fertile' | 'canal';
export type BuildingType = 'lighthouse' | 'cottage' | 'woodcutter' | 'quarry' | 'iron_mine' | 'wheat_farm' | 'windmill' | 'bakery' | 'smithy' | 'harbor' | 'library' | 'alchemy_tower' | 'bridge'
  // Only the duel has weapons to shield against.
  | 'mirror_shield';
export type TechKey =
  | 'beacon_masonry'
  | 'iron_smelting'
  | 'border_expedition'
  | 'coastal_navigation'
  | 'archiving'
  | 'deep_veins'
  | 'oil_lamps'
  | 'crystal_optics'
  | 'grand_beacon';

export type ResourceAmounts = Partial<Record<ResourceKey, number>>;

export interface BuildingDefinition {
  name: string;
  description: string;
  terrains: TerrainKey[];
  maxLevel?: number;
  cost: ResourceAmounts;
  produces?: ResourceAmounts;
  consumes?: ResourceAmounts;
  requiresTech?: TechKey;
  veinBonus?: ResourceAmounts;
  veinMultiplier?: number;
}

/** What damaged a building, and for an attack the seat behind it. 'mirror' is a beam that bounced back on its own sender. */
export interface DamageSource {
  cause: 'storm' | 'laser' | 'bomb' | 'mirror';
  by?: 'player' | 'cpu' | 'cpu2' | 'cpu3';
}

export interface BuildingInstance {
  type: BuildingType;
  level: number;
  /** Duel mode: storm-damaged buildings produce half until repaired. */
  damaged?: boolean;
  /** Duel mode: what the latest damage came from. Only says something while the building is damaged. */
  damagedBy?: DamageSource;
  /** Duel mode: a bridge tile that is not the head of its span. Only the head earns the toll. */
  bridgeTail?: boolean;
  /** Duel mode: laser shots a mirror shield has stopped since dawn. */
  spent?: number;
  /** Duel mode: bombs the net over a harbour can still stop. */
  net?: number;
  /** Duel mode: hearts a lighthouse has lost. When all are gone it falls and its keeper is out. */
  wounds?: number;
  /** Duel mode: how many of those hearts doomsday weather took. They cannot be mended. */
  weathered?: number;
  /** Duel mode: the dygn it was last shot at. It burns until dawn and cannot be repaired before that. */
  burningTurn?: number;
}

export interface IslandTile {
  row: number;
  column: number;
  terrain: TerrainKey;
  building: BuildingInstance | null;
}

export interface GameCard {
  id: string;
  buildingType: BuildingType;
}

export interface ShipOrder {
  id: number;
  name: string;
  request: ResourceAmounts;
  reward: ResourceAmounts;
  secondsLeft: number;
}

export interface GameState {
  day: number;
  stars: number;
  elapsedSeconds: number;
  weatherIndex: number;
  weatherTimer: number;
  techs: Partial<Record<TechKey, boolean>>;
  goalIndex: number;
  shipsFulfilled: number;
  resources: Record<ResourceKey, number>;
  grid: IslandTile[][];
  hand: GameCard[];
  ships: ShipOrder[];
}

export interface GameGoal {
  title: string;
  description: string;
  achieved: (state: GameState) => boolean;
}

export interface WeatherDefinition {
  id: 'sun' | 'wind' | 'storm';
  label: string;
  productionMultiplier: number;
  lighthouseRequired: number;
}

export interface PlacementResourceRate {
  key: ResourceKey;
  name: string;
  color: string;
  rate: number;
}

export interface PlacementBonusEffect {
  label: string;
  tone: 'synergy' | 'trade' | 'vein';
}

export interface PlacementEffectSummary {
  produces: PlacementResourceRate[];
  consumes: PlacementResourceRate[];
  bonuses: PlacementBonusEffect[];
  synergyTiles: { row: number; column: number }[];
  primaryColor: string;
}

