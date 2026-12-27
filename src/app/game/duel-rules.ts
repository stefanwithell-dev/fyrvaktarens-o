import { RESOURCES, TERRAINS } from './game-data';
import {
  CONTRACT_START_DAY, DIFFICULTIES, DIGGERS, DUEL_BUILDINGS, DUEL_CYCLE_LABELS, DUEL_GOALS, DUEL_SAVE_KEY, DUEL_SHIP_ORDERS, DUEL_TECHS,
  BATTLE_DIE_SIDES, GOAL_REWARD, ISLET_CLAIM_COST, ISLET_INCOME, ISLET_NAMES, ISLET_ROWS, ISLET_START_DAY, ISLET_STATIONS, ISLET_WIN_FACES, HITS_PER_ROUND, LIGHTHOUSE_UPGRADE_COSTS,
  BREAD_UPKEEP, FIXTURES, FOOD_CHAIN, breadUpkeep,
  BLACK_MARKET, DOOM_DAY, MAX_ROUNDS, FOG_EVERY, FOG_ROUNDS, fogLeft, roundStamp, LIGHTHOUSE_UPGRADE_TECHS, MEND_COST, MILL_FED, NET_COST, NIGHT_FOCUS, OUTPUT_BONUS, REFINED_SOURCES, ROYAL_CONTRACTS, SALVAGE, STORM_START_DAY, TECH_CHAIN, TRUCE_ENDS_DAY, WEAPON_COSTS, buildingForm, chargesLeft, defenceStrength, lighthouseHearts, towerPoints, towerRisk, marketPrice, renovationCost, researchAct, scaleAmounts, upgradeTech,
} from './duel-data';
import { BridgeSpan, RING_SEATS, RING_SIZE, RingSeatCount, bridgeSpans, classifyRingTile, isShoreTile, isletTiles, nearestTile, ringIslets, ringStartTiles, rotatePosition, seatDirection } from './duel-board';
import {
  AttackShot, BoardSpot, CanalIslet, DoomHit, HandedSpot, DuelCpuId, DuelCycleStep, DuelDifficulty, DuelLayout, DuelGameState, DuelNextStep, DuelPlayer, DuelPlayerId, DuelRequirement, DuelResources, DuelTile,
  DuelResearchStep, DuelTechKey, DuelTechs, DuelWeapon, IsletStation, MatchLimit, RoyalContract, Verdict, VerdictRow,
} from './duel.models';
import { BuildingInstance, BuildingType, DamageSource, GameCard, ResourceAmounts, ResourceKey, ShipOrder, TerrainKey } from './game.models';

const GRID_SIZE = 10;
const HAND_SIZE = 5;
const BASE_ACTIONS = 3;
const STARTING_RESOURCES: DuelResources = {
  wood: 45, stone: 25, iron: 5, grain: 12, bread: 6, tools: 2, coins: 20, science: 12,
  planks: 0, glass: 0, steel: 0, chemicals: 0,
};
/** Research that hands over the building card it unlocks, so key buildings never hang on card luck. */
const TECH_CARDS: Partial<Record<DuelTechKey, BuildingType>> = {
  border_expedition: 'bridge', iron_smelting: 'smithy', archiving: 'library', crystal_optics: 'alchemy_tower',
  mirror_shield: 'mirror_shield',
};
const RESOURCE_KEYS = Object.keys(STARTING_RESOURCES) as ResourceKey[];
/** Duel islets sit in the middle of the canal, between columns 4 and 5. */
const DUEL_ISLET_COLUMN = 4.5;
/** How far from an islet's centre a building on the holder's own shore may stand, unless the islet says otherwise. */
const DEFAULT_ISLET_REACH = 1.5;
/** Extra value the AI puts on Kungsholmen, for the action it gives every round. */
const KING_ISLET_VALUE = 30;
/** The most mirror shields the AI builds. */
const MAX_AI_SHIELDS = 3;
/** The most attacks the easy computer makes in a dygn. */
const EASY_ATTACKS_PER_DAY = 2;
/** What the AI thinks it is worth to keep a rival's laser out for two dark rounds. */
const FOG_VALUE = 75;
const WEAPON_TECHS: Record<DuelWeapon, DuelTechKey> = { laser: 'beacon_laser', bomb: 'bomb_ship', fog: 'storm_catcher' };
/** Extra value the AI puts on getting a material the coming research needs and that it does not make yet. */
const MISSING_SOURCE_VALUE = 60;
/** How many more buildings the AI plans its bread for. */
const AI_BREAD_MARGIN = 5;
/** The AI starts on more bread when its store lasts less than twice this many rounds. */
const AI_BREAD_ROUNDS = 6;
/** What the AI thinks one more mouth to feed costs, at each step of hunger. */
const MOUTH_PENALTY = 40;
/** Computer moves an online match keeps for the phones to replay: a few rounds' worth. */
const ONLINE_LOG_LINES = 60;

const isletSpot = (islet: CanalIslet): BoardSpot => ({ row: islet.row, column: islet.column ?? DUEL_ISLET_COLUMN });
const spotOf = ({ row, column }: BoardSpot): BoardSpot => ({ row, column });

/**
 * Matches from before research became a chain could skip steps. Their owners keep the furthest one
 * and get every step before it, so nobody loses anything. Older matches also lack the newer materials.
 */
function modernize(state: DuelGameState): DuelGameState {
  for (const player of Object.values(state.players)) {
    const furthest = Math.max(...TECH_CHAIN.map((key, index) => (player.techs[key] ? index : -1)));
    for (const key of TECH_CHAIN.slice(0, furthest + 1)) player.techs[key] = true;
    for (const key of RESOURCE_KEYS) player.resources[key] ??= 0;
  }
  return state;
}

/** What a hit did. razed lists the rest of an island whose lighthouse fell, handed the buildings a fallen bridge cut off. */
interface Blow { destroyed: boolean; razed?: BoardSpot[]; handed?: HandedSpot[] }

/** How many tiles away a mirror shield protects, in any direction. */
const shieldReach = (level: number) => (level > 1 ? 3 : 2);

interface AiMove { score: number; label: string; run: () => void; at?: DuelTile }

/** A value the UI can read by calling it and change with set() or update(). Angular's signal() is one. */
export interface Cell<T> { (): T; set(value: T): void; update(change: (value: T) => T): void }

export function plainCell<T>(initial: T): Cell<T> {
  let value = initial;
  const cell = (() => value) as Cell<T>;
  cell.set = (next: T) => { value = next; };
  cell.update = (change: (value: T) => T) => { value = change(value); };
  return cell;
}

export interface DuelStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

export interface DuelRulesOptions {
  /** Makes the state, status and undo cells. Angular passes signal(). */
  cell?: <T>(initial: T) => Cell<T>;
  /** Where the match is saved. null saves nothing (the online server keeps its own copy). */
  storage?: DuelStorage | null;
  /** Dice, cards and AI choices. The online server passes a seeded generator. */
  random?: () => number;
  /** Start from this state instead of the saved match. */
  state?: DuelGameState;
}

function browserStorage(): DuelStorage | null {
  // Read through globalThis: the online server has no localStorage at all.
  try { return (globalThis as { localStorage?: DuelStorage }).localStorage ?? null; } catch { return null; }
}

/**
 * Every rule of the duel and the round island, the CPU AI included, without Angular or the DOM.
 * The phone runs it through DuelGameService; the online server runs it in a Durable Object.
 */
export class DuelRules {
  readonly state: Cell<DuelGameState>;
  readonly status: Cell<string>;
  readonly undoCount: Cell<number>;
  /** The seat the public actions play for: 'player' on the phone, the seat whose turn it is online. */
  actor: DuelPlayerId = 'player';
  /** Snapshots of the player's turn before each action, newest last. Cleared when the turn ends. */
  private readonly history: string[] = [];
  protected readonly random: () => number;
  private readonly storage: DuelStorage | null;

  constructor(options: DuelRulesOptions = {}) {
    const cell = options.cell ?? plainCell;
    this.random = options.random ?? (() => Math.random());
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.state = cell(options.state ? modernize(options.state) : this.loadState());
    this.status = cell('Din tur. Välj ett kort eller en handling.');
    this.undoCount = cell(0);
  }

  get cycleLabel(): string { return DUEL_CYCLE_LABELS[this.state().cycleStep - 1]; }
  get isNight(): boolean { return this.state().cycleStep >= 5; }
  get player(): DuelPlayer { return this.seat(this.state(), this.actor); }
  /** True when storms can damage unlit buildings at the coming/current Natt 2. */
  get stormsActive(): boolean { return this.state().turnNumber >= STORM_START_DAY; }

  terrain(key: TerrainKey) { return TERRAINS[key]; }

  /** True when the building on a tile keeps working through the night: lit by its lighthouse and with wood to burn. */
  isWorkingAtNight(row: number, column: number): boolean {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    if (!tile?.building || !tile.owner) return false;
    return this.isProtected(state, tile, tile.owner) && this.hasFunds(this.seat(state, tile.owner), this.nightWood(state, tile.owner));
  }

  isProtectedAt(row: number, column: number, owner: DuelPlayerId = this.actor): boolean {
    const tile = this.state().grid[row]?.[column];
    return !!tile && this.isProtected(this.state(), tile, owner);
  }

  formatCost(cost: ResourceAmounts): string {
    const entries = Object.entries(cost) as [ResourceKey, number][];
    return entries.length ? entries.map(([key, amount]) => `${Math.ceil(amount)} ${RESOURCES[key].name}`).join(' · ') : 'Gratis';
  }

  canAfford(cost: ResourceAmounts, owner: DuelPlayerId = this.actor): boolean {
    return this.hasFunds(this.seat(this.state(), owner), cost);
  }

  /** Bread the owner's buildings eat every round, day and night. */
  breadNeed(owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): number {
    return breadUpkeep(this.workerCount(state, owner));
  }

  /** Everything one night round asks for: the bread of every round, and wood for light and heat. */
  nightUpkeep(owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): ResourceAmounts {
    const bread = this.breadNeed(owner, state);
    return { ...(bread ? { bread } : {}), ...this.nightWood(state, owner) };
  }

  private nightWood(state: DuelGameState, owner: DuelPlayerId): ResourceAmounts {
    return { wood: 1 + Math.floor(this.workerCount(state, owner) / 5) };
  }

  /** Exact change of every resource when the player ends the turn now (production, upkeep, consumption). */
  forecast(owner: DuelPlayerId = this.actor): DuelResources {
    const copy = structuredClone(this.state());
    const before = { ...this.seat(copy, owner).resources };
    this.collectProduction(copy, owner, false);
    const after = this.seat(copy, owner).resources;
    return Object.fromEntries(RESOURCE_KEYS.map((key) => [key, after[key] - before[key]])) as DuelResources;
  }

  /** Own buildings that will be unlit when night falls (or are unlit now). */
  unlitBuildings(owner: DuelPlayerId = this.actor): DuelTile[] {
    const state = this.state();
    return state.grid.flat().filter((tile) => tile.owner === owner && tile.building
      && !FIXTURES.includes(tile.building.type) && !this.isProtected(state, tile, owner));
  }

  damagedBuildings(owner: DuelPlayerId = this.actor): DuelTile[] {
    return this.state().grid.flat().filter((tile) => tile.owner === owner && !!tile.building?.damaged);
  }

  /** What the player still needs for the next lighthouse level. */
  nextStep(owner: DuelPlayerId = this.actor): DuelNextStep | null {
    const state = this.state();
    const player = this.seat(state, owner);
    const level = this.lighthouseLevel(state, owner);
    if (level >= 6) return null;
    const tech = LIGHTHOUSE_UPGRADE_TECHS[level + 1];
    const techDone = !tech || !!player.techs[tech];
    return {
      level: level + 1,
      techDone,
      techsLeft: techDone ? 0 : TECH_CHAIN.slice(0, TECH_CHAIN.indexOf(tech!) + 1).filter((key) => !player.techs[key]).length,
      upgradeCost: this.requirements(player, LIGHTHOUSE_UPGRADE_COSTS[level + 1]),
    };
  }

  /** The step the chain has reached, or null when everything is researched. */
  nextResearch(owner: DuelPlayerId = this.actor): DuelResearchStep | null {
    const state = this.state();
    const player = this.seat(state, owner);
    const key = this.nextTech(player);
    return key && { key, cost: this.requirements(player, DUEL_TECHS[key].cost), free: this.researchIsFree(state, player) };
  }

  private requirements(player: DuelPlayer, cost: ResourceAmounts): DuelRequirement[] {
    return (Object.entries(cost) as [ResourceKey, number][]).map(([key, need]) => ({ key, need, have: player.resources[key] }));
  }

  private nextTech(player: DuelPlayer): DuelTechKey | null {
    return TECH_CHAIN.find((key) => !player.techs[key]) ?? null;
  }

  /** The first research each round costs no action. */
  private researchIsFree(state: DuelGameState, player: DuelPlayer): boolean {
    return player.researchedAt !== roundStamp(state);
  }

  /** What a building yields in one day round, with every bonus applied. */
  buildingOutput(row: number, column: number): ResourceAmounts {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    if (!tile?.building || !tile.owner || tile.building.bridgeTail) return {};
    const multiplier = this.outputMultiplier(state, tile, tile.owner, false) * (!this.isHuman(state, tile.owner) ? this.cpuProduction(state) : 1);
    return this.yieldOf(tile.building.type, tile.building.level, multiplier);
  }

  /** What the building on a tile would yield after one more renovation, or {} at max level. */
  nextLevelOutput(row: number, column: number): ResourceAmounts {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const building = tile?.building;
    if (!tile || !building || !tile.owner || building.level >= (DUEL_BUILDINGS[building.type].maxLevel ?? 3)) return {};
    const next: DuelTile = { ...tile, building: { ...building, level: building.level + 1 } };
    const multiplier = this.outputMultiplier(state, next, tile.owner, false) * (!this.isHuman(state, tile.owner) ? this.cpuProduction(state) : 1);
    return this.yieldOf(building.type, next.building!.level, multiplier);
  }

  private yieldOf(type: BuildingType, level: number, multiplier: number): ResourceAmounts {
    return Object.fromEntries((Object.entries(buildingForm(type, level).produces) as [ResourceKey, number][])
      .map(([key, amount]) => [key, Math.round(amount * multiplier * 10) / 10])) as ResourceAmounts;
  }

  /** Number of tiles where the player could build this card type now (ignores cost). */
  siteCount(type: BuildingType): number {
    const state = this.state();
    const definition = DUEL_BUILDINGS[type];
    if (definition.requiresTech && !this.seat(state, this.actor).techs[definition.requiresTech]) return 0;
    if (type === 'bridge') {
      if (!this.hasBuiltBuilding(state, this.actor, 'smithy')) return 0;
      return this.spans(state).filter((span) => this.spanOpen(state, span, this.actor)).length;
    }
    return state.grid.flat().filter((tile) => !tile.building && definition.terrains.includes(tile.terrain)
      && this.isAdjacentToBuilt(state, tile.row, tile.column, this.actor)).length;
  }

  /** What a card would yield on a tile: output per day round, night light and whether it can be built. */
  previewAt(row: number, column: number, type: BuildingType): { output: ResourceAmounts; lit: boolean; buildable: boolean; reason: string } | null {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    if (!tile) return null;
    const buildable = state.phase === 'player' && this.canBuildTypeIn(state, tile, type, this.actor);
    const copy = structuredClone(state);
    const target = copy.grid[row][column];
    if (!target.building) {
      target.building = { type, level: 1 };
      target.owner = this.actor;
    }
    const multiplier = target.building.type === type ? this.outputMultiplier(copy, target, this.actor, false) : 1;
    return {
      output: this.yieldOf(type, 1, multiplier),
      lit: this.isProtected(state, tile, this.actor),
      buildable,
      reason: buildable ? '' : this.buildFailure(state, tile, type, this.actor),
    };
  }

  lighthouseLevelOf(owner: DuelPlayerId): number { return this.lighthouseLevel(this.state(), owner); }

  canBuildAt(row: number, column: number, cardIndex: number): boolean {
    const state = this.state();
    const card = this.seat(state, this.actor).hand[cardIndex];
    const tile = state.grid[row]?.[column];
    return state.phase === 'player' && this.seat(state, this.actor).actionsRemaining > 0 && !!card && !!tile
      && this.canBuildTypeIn(state, tile, card.buildingType, this.actor);
  }

  canBuildTypeAt(row: number, column: number, type: BuildingType, owner: DuelPlayerId): boolean {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    return !!tile && this.canBuildTypeIn(state, tile, type, owner);
  }

  accessMessage(row: number, column: number): string {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    if (!tile) return 'Okänd ruta.';
    if (tile.owner && tile.owner !== this.actor) return `${this.seatName(tile.owner)}:s byggnad.`;
    if (tile.terrain === 'canal') {
      if (tile.owner === this.actor) return 'Din kanalbro över till andra sidan.';
      return 'Vattenkanal mellan halvorna. Forska Brobygge och bygg en bro från strandkanten.';
    }
    if (tile.building && tile.owner === this.actor) return tile.building.damaged ? 'Din byggnad är skadad.' : 'Din byggnad.';
    if (!this.isAdjacentToBuilt(state, row, column, this.actor)) {
      return 'Måste ansluta rakt (upp, ner, vänster, höger) till fyrtorn, stuga eller din byggnad.';
    }
    return tile.zone === 'cpu_half' ? 'Ledig mark på andra sidan kanalen.' : 'Ledig byggmark.';
  }

  buildAt(row: number, column: number, cardIndex: number): boolean {
    const before = JSON.stringify(this.state());
    const state = this.state();
    const player = this.seat(state, this.actor);
    const card = player.hand[cardIndex];
    const tile = state.grid[row]?.[column];
    if (!card || !tile) return false;
    if (!this.canBuildAt(row, column, cardIndex)) return this.fail(this.buildFailure(state, tile, card.buildingType, this.actor));
    if (!this.buildFor(state, tile, card.buildingType, this.actor)) return false;
    player.hand[cardIndex] = this.drawCard(player.techs);
    this.checkGoals(state, this.actor);
    this.status.set(`Byggde ${DUEL_BUILDINGS[card.buildingType].name} på ruta ${row + 1}, ${column + 1}.`);
    this.commit(state, before);
    return true;
  }

  upgradeCostAt(row: number, column: number): ResourceAmounts {
    const building = this.state().grid[row]?.[column]?.building;
    return building ? this.upgradeCostFor(building.type, building.level) : {};
  }

  requiredTechForUpgradeAt(row: number, column: number): DuelTechKey | null {
    const building = this.state().grid[row]?.[column]?.building;
    return building ? upgradeTech(building.type, building.level + 1) : null;
  }

  canUpgradeAt(row: number, column: number): boolean {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const building = tile?.building;
    if (state.phase !== 'player' || this.seat(state, this.actor).actionsRemaining < 1 || tile?.owner !== this.actor || !building) return false;
    if (building.level >= (DUEL_BUILDINGS[building.type].maxLevel ?? 3)) return false;
    const reqTech = this.requiredTechForUpgradeAt(row, column);
    if (reqTech && !this.seat(state, this.actor).techs[reqTech]) return false;
    return this.hasFunds(this.seat(state, this.actor), this.upgradeCostAt(row, column));
  }

  upgradeAt(row: number, column: number): boolean {
    const before = JSON.stringify(this.state());
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const building = tile?.building;
    if (state.phase !== 'player' || this.seat(state, this.actor).actionsRemaining < 1) return this.fail('Inga handlingar kvar den här rundan.');
    if (!tile || !building || tile.owner !== this.actor) return this.fail('Du kan bara uppgradera egna byggnader.');
    if (building.level >= (DUEL_BUILDINGS[building.type].maxLevel ?? 3)) return this.fail('Maxnivå uppnådd.');
    const reqTech = this.requiredTechForUpgradeAt(row, column);
    if (reqTech && !this.seat(state, this.actor).techs[reqTech]) {
      return this.fail(building.type === 'lighthouse'
        ? `Forska ${DUEL_TECHS[reqTech].name} innan du uppgraderar fyrtornet till nivå ${building.level + 1}.`
        : `Forska ${DUEL_TECHS[reqTech].name} innan du bygger om till ${buildingForm(building.type, building.level + 1).name}.`);
    }
    const cost = this.upgradeCostAt(row, column);
    if (!this.hasFunds(this.seat(state, this.actor), cost)) return this.fail(`Behöver ${this.formatCost(cost)} för att uppgradera.`);
    const oldName = buildingForm(building.type, building.level).name;
    this.upgradeFor(state, tile, this.actor);
    this.checkGoals(state, this.actor);
    this.status.set(this.upgradeText(building, oldName));
    this.commit(state, before);
    return true;
  }

  private upgradeText(building: BuildingInstance, oldName: string): string {
    const { name } = buildingForm(building.type, building.level);
    return name === oldName ? `${name} uppgraderades till nivå ${building.level}.` : `${oldName} blev ${name}.`;
  }

  repairCostAt(row: number, column: number): ResourceAmounts {
    const building = this.state().grid[row]?.[column]?.building;
    return building ? this.repairCostFor(building.type) : {};
  }

  /** Repairs a storm-damaged building. Costs resources but no action. */
  repairAt(row: number, column: number): boolean {
    const before = JSON.stringify(this.state());
    const state = this.state();
    const tile = state.grid[row]?.[column];
    if (state.phase === 'player' && tile?.owner === this.actor && tile.building?.type === 'lighthouse') {
      const blocker = this.mendBlocker();
      if (blocker) return this.fail(blocker);
      this.mendFor(state, this.actor);
      this.status.set('Fyren fick tillbaka ett hjärta.');
      this.commit(state, before);
      return true;
    }
    if (state.phase !== 'player' || !tile?.building?.damaged || tile.owner !== this.actor) return false;
    if (this.isBurning(tile, state)) return this.fail('Byggnaden brinner. Den går att laga i gryningen.');
    const cost = this.repairCostFor(tile.building.type);
    if (!this.hasFunds(this.seat(state, this.actor), cost)) return this.fail(`Reparationen kräver ${this.formatCost(cost)}.`);
    this.pay(this.seat(state, this.actor), cost);
    tile.building.damaged = false;
    this.status.set(`${buildingForm(tile.building.type, tile.building.level).name} är reparerad.`);
    this.commit(state, before);
    return true;
  }

  demolishAt(row: number, column: number): void {
    const before = JSON.stringify(this.state());
    const state = this.state();
    const tile = state.grid[row]?.[column];
    if (state.phase !== 'player' || this.seat(state, this.actor).actionsRemaining < 1) return void this.fail('Inga handlingar kvar den här rundan.');
    if (!tile?.building || tile.owner !== this.actor || tile.building.type === 'lighthouse' || tile.building.type === 'cottage') return;
    const { type, level } = tile.building;
    this.refund(this.seat(state, this.actor), type);
    const blow = this.remove(state, tile);
    // Online the others should see why buildings changed hands.
    if (state.humans && blow.handed?.length) this.logCpu(state, `Rev sin bro.${this.handedNote(state, blow)}`, tile, this.actor as DuelCpuId);
    this.seat(state, this.actor).actionsRemaining -= 1;
    this.status.set(`${buildingForm(type, level).name} revs.${this.handedNote(state, blow, this.actor)}`);
    this.commit(state, before);
  }

  unlockTech(key: DuelTechKey): boolean {
    const before = JSON.stringify(this.state());
    const state = this.state();
    const player = this.seat(state, this.actor);
    if (state.phase !== 'player') return false;
    if (player.techs[key]) return false;
    const next = this.nextTech(player);
    if (next && key !== next) return this.fail(`Forska ${DUEL_TECHS[next].name} först.`);
    if (player.actionsRemaining < 1 && !this.researchIsFree(state, player)) return this.fail('Inga handlingar kvar den här rundan.');
    const cost = DUEL_TECHS[key].cost;
    if (!this.hasFunds(player, cost)) return this.fail(`Otillräckliga resurser: ${this.formatCost(cost)}.`);
    this.researchFor(state, key, this.actor);
    this.checkGoals(state, this.actor);
    const card = TECH_CARDS[key];
    this.status.set(card ? `${DUEL_TECHS[key].name} utforskad. ${DUEL_BUILDINGS[card].name} lades i handen.` : `${DUEL_TECHS[key].name} är nu utforskad.`);
    this.commit(state, before);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Rivalry: royal contracts and canal islets
  // ---------------------------------------------------------------------------

  /** Reward for the open royal contract, or {} when there is none. */
  contractReward(): ResourceAmounts { return this.state().contract?.reward ?? {}; }

  deliverContract(): boolean {
    const before = JSON.stringify(this.state());
    const state = this.state();
    const player = this.seat(state, this.actor);
    const contract = state.contract;
    if (!contract) return this.fail('Kungen har inget uppdrag ute just nu.');
    if (state.phase !== 'player' || player.actionsRemaining < 1) return this.fail('Inga handlingar kvar den här rundan.');
    if (!this.hasFunds(player, contract.request)) return this.fail(`Saknar varor till ${contract.name}.`);
    this.contractFor(state, this.actor);
    this.status.set(`Du hann först! ${contract.name} gav ${this.formatCost(contract.reward)}.`);
    this.commit(state, before);
    return true;
  }

  isletClaimCost(index: number, state: DuelGameState = this.state()): ResourceAmounts {
    const islet = state.islets[index];
    return islet ? scaleAmounts(ISLET_CLAIM_COST, 1 + islet.claims * 0.5) : {};
  }

  /** Why the owner cannot claim an islet right now, or '' when they can. */
  isletBlocker(index: number, owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): string {
    const islet = state.islets[index];
    if (!islet) return 'Okänd holme.';
    if (islet.owner === owner) return 'Holmen är redan din.';
    if (state.turnNumber < ISLET_START_DAY) return `Holmarna kan tas från dygn ${ISLET_START_DAY}.`;
    if (!this.reachesIslet(state, islet, owner)) {
      return this.layoutOf(state) === 'duel'
        ? `Bygg något vid kanalen på rad ${islet.row}–${islet.row + 2} för att nå holmen.`
        : `Bygg något på din strand intill ${islet.name} för att nå den.`;
    }
    if (this.seat(state, owner).actionsRemaining < 1) return 'Inga handlingar kvar den här rundan.';
    const cost = this.isletClaimCost(index, state);
    if (!this.hasFunds(this.seat(state, owner), cost)) return `Kräver ${this.formatCost(cost)}.`;
    return '';
  }

  /**
   * Claims a free islet, or attacks one the rival holds. An attack rolls a six-sided die and
   * wins on the three sides with a crown; the cost and the action are spent either way. Returns the roll (null when
   * no die was needed), or false when the claim could not be made.
   */
  claimIslet(index: number): { roll: number | null; won: boolean } | false {
    const before = JSON.stringify(this.state());
    const state = this.state();
    if (state.phase !== 'player') return false;
    const blocker = this.isletBlocker(index, this.actor, state);
    if (blocker) return this.fail(blocker);
    const islet = state.islets[index];
    const defender = islet.owner;
    const result = this.isletFor(state, index, this.actor);
    if (result.roll === null) this.status.set(`${islet.name} är din. Den ger ${this.formatCost(ISLET_INCOME)} varje runda${islet.king ? ' och en extra handling' : ''}.`);
    else if (result.won) this.status.set(`Tärningen visade ♛ seger! Du tog ${islet.name}${this.stationLoot(islet)} från ${this.seatName(defender!)}.`);
    else this.status.set(`Tärningen visade ✕ förlust. Anfallet mot ${islet.name} misslyckades, kostnaden är betald.`);
    this.commit(state, before);
    // A die roll cannot be taken back.
    if (result.roll !== null) this.clearHistory();
    return result;
  }

  /** Why the owner cannot build this station on an islet right now, or '' when they can. */
  stationBlocker(index: number, station: IsletStation, owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): string {
    const islet = state.islets[index];
    const { name, tech, cost } = ISLET_STATIONS[station];
    const player = this.seat(state, owner);
    if (islet?.owner !== owner) return 'Ta holmen först.';
    if (islet.station === station) return `${name} står redan där.`;
    if (!player.techs[tech]) return `Forska ${DUEL_TECHS[tech].name} först.`;
    if (player.actionsRemaining < 1) return 'Inga handlingar kvar den här rundan.';
    if (!this.hasFunds(player, cost)) return `Kräver ${this.formatCost(cost)}.`;
    return '';
  }

  /** Builds a station on an islet you hold, in place of the one that stood there. */
  buildStation(index: number, station: IsletStation): boolean {
    const before = JSON.stringify(this.state());
    const state = this.state();
    if (state.phase !== 'player') return false;
    const blocker = this.stationBlocker(index, station, this.actor, state);
    if (blocker) return this.fail(blocker);
    this.stationFor(state, index, station, this.actor);
    this.status.set(`${ISLET_STATIONS[station].name} står klar på ${state.islets[index].name}. Tar någon holmen följer den med.`);
    this.commit(state, before);
    return true;
  }

  /** What the owner's salvage stations find each round, one station's worth. */
  salvage(owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): ResourceAmounts {
    return SALVAGE[researchAct(this.seat(state, owner).techs)];
  }

  /** True when a mirror on one of the owner's islets can take their laser past a shield. */
  hasRelay(owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): boolean {
    return !!this.readyStation(state, owner, 'relay');
  }

  // ---------------------------------------------------------------------------
  // Weapons and defences
  // ---------------------------------------------------------------------------

  /** Why the owner cannot fire a weapon at all right now, or '' when they can. */
  weaponBlocker(weapon: DuelWeapon, owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): string {
    const player = this.seat(state, owner);
    const tech = WEAPON_TECHS[weapon];
    if (!player.techs[tech]) return `Forska ${DUEL_TECHS[tech].name} först.`;
    if (weapon === 'laser' && this.isFogged(owner, state)) return `Dimman döljer din fyr. Lasern är släckt ${this.fogSpan(owner, state)}.`;
    if (weapon === 'laser' && state.cycleStep < 4 && this.lighthouseLevel(state, owner) < 6) return 'Lasern syns bara i mörker. Vänta till skymningen.';
    if (weapon === 'laser' && player.laserAt === roundStamp(state)) return 'Lasern laddar om till nästa runda.';
    if (weapon === 'bomb' && player.bombShip) return 'Bombskeppet är redan ute.';
    if (weapon === 'bomb' && !this.hasBuiltBuilding(state, owner, 'harbor')) return 'Bygg en hamn att skicka skeppet från.';
    if (player.actionsRemaining < 1) return 'Inga handlingar kvar den här rundan.';
    if (!this.hasFunds(player, WEAPON_COSTS[weapon])) return `Kräver ${this.formatCost(WEAPON_COSTS[weapon])}.`;
    return '';
  }

  /** Why this tile cannot be the target, or '' when it can. */
  targetBlocker(weapon: DuelWeapon, row: number, column: number, owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): string {
    const tile = state.grid[row]?.[column];
    if (!tile?.building || !tile.owner || tile.owner === owner) return 'Välj en motståndares byggnad.';
    if (weapon === 'fog') return this.fogBlocker(tile, state);
    if (tile.building.type === 'cottage') return 'Stugan är fredad.';
    if (weapon === 'bomb' && tile.building.type !== 'bridge' && !isShoreTile(state.grid, tile.row, tile.column)) return 'Bombskepp når bara broar och byggnader intill vatten.';
    const victim = this.seat(state, tile.owner);
    if (!victim.techs.mirror_shield && state.turnNumber < TRUCE_ENDS_DAY) return `${this.seatName(tile.owner, state)} är fredad till dygn ${TRUCE_ENDS_DAY}, eller tills Spegelsköld är forskad.`;
    if (this.hitsTaken(state, tile.owner) >= HITS_PER_ROUND) return `${this.seatName(tile.owner, state)} har redan träffats ${HITS_PER_ROUND} gånger den här rundan.`;
    return '';
  }

  /** Fog only goes over the lighthouse of someone with a laser, and never two dygn in a row. */
  private fogBlocker(tile: DuelTile, state: DuelGameState): string {
    const name = this.seatName(tile.owner!, state);
    const victim = this.seat(state, tile.owner!);
    if (tile.building!.type !== 'lighthouse') return 'Dimman ska släppas över en fyr.';
    if (!victim.techs.beacon_laser) return `${name} har ingen laser att släcka.`;
    if (this.isFogged(tile.owner!, state)) return `Dimman ligger redan över fyren hos ${name}.`;
    if (state.turnNumber - (victim.foggedTurn ?? -FOG_EVERY) < FOG_EVERY) return `Fyren hos ${name} har nyss legat i dimma. Vänta till dygn ${victim.foggedTurn! + FOG_EVERY}.`;
    return '';
  }

  /** True while fog hides the owner's lighthouse, which keeps its laser from firing. */
  isFogged(owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): boolean {
    return fogLeft(this.seat(state, owner).foggedUntil, state) > 0;
  }

  /** How long the owner's laser stays out, seen from the owner's own turn. */
  fogSpan(owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): string {
    return fogLeft(this.seat(state, owner).foggedUntil, state) > 1 ? 'den här rundan och nästa' : 'den här rundan';
  }

  /** True when fog let out now would be gone before the rival's laser can fire anyway: only level 6 fires by day. */
  isFogWasted(rival: DuelPlayerId, owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): boolean {
    if (this.lighthouseLevel(state, rival) >= 6) return false;
    const first = this.nextRoundOf(state, rival, owner);
    return Array.from({ length: FOG_ROUNDS }, (_, turn) => (first + turn - 1) % 6 + 1).every((step) => step < 4);
  }

  /** The next round a rival plays, counted from the turn of the seat that is playing now. */
  private nextRoundOf(state: DuelGameState, rival: DuelPlayerId, owner: DuelPlayerId): number {
    return roundStamp(state) + (state.seats.indexOf(rival) > state.seats.indexOf(owner) ? 0 : 1);
  }

  /** Hearts the owner's laser takes from a lighthouse now: two in the dark from level 6, otherwise one. */
  laserHearts(owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): number {
    return this.lighthouseLevel(state, owner) >= 6 && state.cycleStep >= 4 ? 2 : 1;
  }

  private lighthouseOf(state: DuelGameState, owner: DuelPlayerId): DuelTile | undefined {
    return state.grid.flat().find((tile) => tile.owner === owner && tile.building?.type === 'lighthouse');
  }

  /** How a seat's lighthouse is doing: the hearts it has left, the most its level gives, and how many the weather took for good. */
  lighthouseHealth(owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): { hearts: number; most: number; gone: number } {
    const tile = this.lighthouseOf(state, owner);
    if (!tile?.building) return { hearts: 0, most: 0, gone: 0 };
    const most = lighthouseHearts(tile.building.level);
    return { hearts: Math.max(0, most - (tile.building.wounds ?? 0)), most, gone: tile.building.weathered ?? 0 };
  }

  /** True for a building shot at this dygn. It burns until dawn, and nobody can repair it before that. */
  isBurning(tile: DuelTile, state: DuelGameState = this.state()): boolean {
    return !!tile.building?.damaged && tile.building.burningTurn === state.turnNumber;
  }

  /** Why the owner cannot mend a heart right now, or '' when they can. */
  mendBlocker(owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): string {
    const player = this.seat(state, owner);
    const { hearts, most } = this.lighthouseHealth(owner, state);
    if (hearts >= most) return 'Fyren är hel.';
    if (!this.canMendMore(state, owner)) return 'Hjärtan som blixten tog går inte att laga.';
    if (!this.hasFunds(player, MEND_COST)) return `Kräver ${this.formatCost(MEND_COST)}.`;
    return '';
  }

  /** True when the lighthouse has lost hearts that can still be won back. */
  private canMendMore(state: DuelGameState, owner: DuelPlayerId): boolean {
    const { hearts, most, gone } = this.lighthouseHealth(owner, state);
    return hearts < most - gone;
  }

  private mendFor(state: DuelGameState, owner: DuelPlayerId): void {
    const player = this.seat(state, owner);
    this.pay(player, MEND_COST);
    this.lighthouseOf(state, owner)!.building!.wounds! -= 1;
  }

  /**
   * A lighthouse has fallen: the seat is out and its island becomes free land. The last one standing wins.
   * When no person is left to play, the match ends too, and the one who struck the blow takes it.
   */
  private eliminate(state: DuelGameState, seat: DuelPlayerId, by?: DuelPlayerId): BoardSpot[] {
    const ruins = state.grid.flat().filter((tile) => tile.owner === seat);
    for (const tile of ruins) {
      tile.building = null;
      tile.owner = null;
    }
    for (const islet of state.islets) if (islet.owner === seat) Object.assign(islet, { owner: null, station: undefined, spent: false });
    Object.assign(this.seat(state, seat), { out: true, hand: [], bombShip: null, actionsRemaining: 0 });
    const standing = this.standing(state);
    const people = standing.filter((other) => this.isHuman(state, other));
    if (standing.length === 1 || !people.length) {
      state.winner = standing.length === 1 ? standing[0] : by ?? this.ranked(state)[0].seat;
      state.phase = 'ended';
    }
    return ruins.map(spotOf);
  }

  /** The seats still in the match. */
  standing(state: DuelGameState = this.state()): DuelPlayerId[] { return state.seats.filter((seat) => !this.seat(state, seat).out); }

  /** Every seat, best first: most hearts, then the highest lighthouse, then the most whole buildings, then the later turn, since going first is an advantage. */
  private ranked(state: DuelGameState): VerdictRow[] {
    const rows = state.seats.map((seat): VerdictRow => ({
      seat, ...this.lighthouseHealth(seat, state), level: this.lighthouseOf(state, seat)?.building?.level ?? 0,
      buildings: state.grid.flat().filter((tile) => tile.owner === seat && tile.building && !tile.building.damaged).length,
    }));
    const order = (row: VerdictRow) => state.seats.indexOf(row.seat);
    return rows.sort((a, b) => b.hearts - a.hearts || b.level - a.level || b.buildings - a.buildings || order(b) - order(a));
  }

  /** Ends a match that has run out of rounds or time. The best placed seat wins, and the verdict says why. */
  settle(limit: MatchLimit, state: DuelGameState = this.state()): void {
    if (state.winner) return;
    const standings = this.ranked(state);
    const [first, second] = standings;
    const by = (['hearts', 'level', 'buildings'] as const).find((key) => first[key] !== second[key]) ?? 'order';
    state.verdict = { limit, by, standings } satisfies Verdict;
    state.winner = first.seat;
    state.phase = 'ended';
  }

  /** The risk that lightning takes a heart from the owner's lighthouse at each dawn from DOOM_DAY. Only the height of its island counts, and the last heart is never taken. */
  boltRisk(owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): number {
    if (this.lighthouseHealth(owner, state).hearts <= 1) return 0;
    return towerRisk(state.grid.flat().reduce((sum, { owner: holder, building }) => sum + (building && holder === owner ? towerPoints(building.type, building.level) : 0), 0));
  }

  /** Lightning at dawn: each island is struck, or not, by its own risk, and loses a heart that cannot be mended. */
  private lightningDawn(state: DuelGameState): string {
    if (state.turnNumber < DOOM_DAY) return '';
    const struck = this.standing(state).filter((seat) => this.random() < this.boltRisk(seat, state));
    if (!struck.length) return '';
    const hits = struck.map((seat): DoomHit => {
      const tile = this.lighthouseOf(state, seat)!;
      const building = tile.building!;
      building.wounds = (building.wounds ?? 0) + 1;
      building.weathered = (building.weathered ?? 0) + 1;
      return { seat, ...spotOf(tile), loss: 1 };
    });
    state.doom = { turn: state.turnNumber, hits };
    return ` Blixten slog ner och tog ett hjärta från ${struck.map((seat) => (seat === this.actor ? 'din fyr' : `fyren hos ${this.seatName(seat, state)}`)).join(' och ')}.`;
  }

  /** True when a charged, whole mirror shield of the tile's owner reaches it. */
  isShieldedAt(row: number, column: number): boolean {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    return !!tile?.building && !!this.shieldFor(state, tile);
  }

  /** Laser shots a mirror shield can still stop before dawn. */
  shieldCharges(row: number, column: number): number {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    return tile?.building?.type === 'mirror_shield' && tile.owner ? this.chargesOf(state, tile) : 0;
  }

  /** Fires the lighthouse laser at a building. The shot cannot be undone. */
  fireLaser(row: number, column: number): boolean {
    return this.attack('laser', row, column);
  }

  /** Sends a bomb ship, which arrives when the sender's next turn begins. It cannot be called back. */
  launchBomb(row: number, column: number): boolean {
    return this.attack('bomb', row, column);
  }

  /** Lets fog out over a rival's lighthouse. Its laser cannot fire for its next two turns. */
  releaseFog(row: number, column: number): boolean {
    return this.attack('fog', row, column);
  }

  private attack(weapon: DuelWeapon, row: number, column: number): boolean {
    const state = this.state();
    if (state.phase !== 'player') return false;
    const blocker = this.weaponBlocker(weapon) || this.targetBlocker(weapon, row, column);
    if (blocker) return this.fail(blocker);
    this.status.set(this.attackFor(state, weapon, state.grid[row][column], this.actor));
    this.clearHistory();
    this.publish(state);
    return true;
  }

  /** Mounts a net over a harbour. Costs materials but no action. */
  mountNet(row: number, column: number): boolean {
    const before = JSON.stringify(this.state());
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const blocker = this.netBlocker(row, column);
    if (state.phase !== 'player' || !tile?.building) return false;
    if (blocker) return this.fail(blocker);
    this.netFor(state, tile, this.actor);
    this.status.set(`Bomnätet är på plats över ${buildingForm('harbor', tile.building.level).name}.`);
    this.commit(state, before);
    return true;
  }

  netBlocker(row: number, column: number, owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): string {
    const tile = state.grid[row]?.[column];
    const player = this.seat(state, owner);
    if (tile?.owner !== owner || tile.building?.type !== 'harbor') return 'Nät kan bara monteras på egna hamnar.';
    if (!player.techs.bomb_net) return `Forska ${DUEL_TECHS.bomb_net.name} först.`;
    if ((tile.building.net ?? 0) >= this.defenceStrength(player)) return 'Nätet är redan helt.';
    if (!this.hasFunds(player, NET_COST)) return `Nätet kräver ${this.formatCost(NET_COST)}.`;
    return '';
  }

  private netFor(state: DuelGameState, tile: DuelTile, owner: DuelPlayerId): void {
    const player = this.seat(state, owner);
    this.pay(player, NET_COST);
    tile.building!.net = this.defenceStrength(player);
  }

  /** Hits a shield or a net takes: one, or two under the dome. */
  private defenceStrength(player: DuelPlayer): number { return defenceStrength(player.techs); }

  private chargesOf(state: DuelGameState, shield: DuelTile): number {
    return chargesLeft(shield.building!, this.seat(state, shield.owner!).techs);
  }

  /** The charged shield that would stop a laser aimed at a tile. The strongest one answers first. */
  private shieldFor(state: DuelGameState, tile: DuelTile): DuelTile | null {
    return state.grid.flat()
      .filter((source) => source.owner === tile.owner && source.building?.type === 'mirror_shield' && this.chargesOf(state, source) > 0
        && Math.max(Math.abs(source.row - tile.row), Math.abs(source.column - tile.column)) <= shieldReach(source.building.level))
      .sort((a, b) => b.building!.level - a.building!.level)[0] ?? null;
  }

  private stationFor(state: DuelGameState, index: number, station: IsletStation, owner: DuelPlayerId): void {
    const player = this.seat(state, owner);
    this.pay(player, ISLET_STATIONS[station].cost);
    player.actionsRemaining -= 1;
    Object.assign(state.islets[index], { station, spent: false });
  }

  private readyStation(state: DuelGameState, owner: DuelPlayerId, station: IsletStation): CanalIslet | undefined {
    return state.islets.find((islet) => islet.owner === owner && islet.station === station && !islet.spent);
  }

  private stationLoot(islet: CanalIslet): string {
    return islet.station ? ` med ${ISLET_STATIONS[islet.station].name}` : '';
  }

  private hitsTaken(state: DuelGameState, seat: DuelPlayerId): number {
    const hits = this.seat(state, seat).hits;
    return hits?.round === roundStamp(state) ? hits.count : 0;
  }

  private countHit(state: DuelGameState, seat: DuelPlayerId): void {
    this.seat(state, seat).hits = { round: roundStamp(state), count: this.hitsTaken(state, seat) + 1 };
  }

  private attacksToday(state: DuelGameState, seat: DuelPlayerId): number {
    const attacks = this.seat(state, seat).attacks;
    return attacks?.turn === state.turnNumber ? attacks.count : 0;
  }

  /** Pays for and carries out an attack. Returns what happened, in the attacker's words. */
  private attackFor(state: DuelGameState, weapon: DuelWeapon, tile: DuelTile, owner: DuelPlayerId): string {
    const player = this.seat(state, owner);
    this.pay(player, WEAPON_COSTS[weapon]);
    player.actionsRemaining -= 1;
    if (weapon === 'fog') {
      Object.assign(this.seat(state, tile.owner!), { foggedTurn: state.turnNumber, foggedUntil: this.nextRoundOf(state, tile.owner!, owner) + FOG_ROUNDS });
      this.logAttack(state, `Dimma släckte ${this.whose(state, 'lasern', tile.owner!)} i två rundor.`, tile, owner, { kind: 'fog', outcome: 'sent', at: spotOf(tile), hits: [] });
      return `Dimman har släckt lasern hos ${this.seatName(tile.owner!, state)} i två rundor.`;
    }
    player.attacks = { turn: state.turnNumber, count: this.attacksToday(state, owner) + 1 };
    const victim = tile.owner!;
    const name = buildingForm(tile.building!.type, tile.building!.level).name;
    if (weapon === 'bomb') {
      player.bombShip = { row: tile.row, column: tile.column, target: victim, launchedAt: roundStamp(state) };
      this.logAttack(state, `Bombskepp på väg mot ${this.whose(state, name, victim)}.`, tile, owner, { kind: 'launch', outcome: 'sent', at: spotOf(tile), hits: [] });
      return `Bombskeppet är på väg mot ${name}. Det når fram när din nästa tur börjar.`;
    }
    player.laserAt = roundStamp(state);
    this.countHit(state, victim);
    const shield = this.shieldFor(state, tile);
    // A mirror on an islet sends the beam in from another side, where the shield does not reach.
    const relay = shield && this.readyStation(state, owner, 'relay');
    if (!shield || relay) {
      if (relay) relay.spent = true;
      const past = relay ? ` förbi skölden via ${relay.name}` : '';
      const hits = this.footprint(state, tile);
      const blow = this.strike(state, tile, !!player.techs.laser_overload, { cause: 'laser', by: owner }, this.laserHearts(owner, state));
      this.logAttack(state, `Fyrlasern ${blow.destroyed ? 'förstörde' : 'skadade'} ${this.whose(state, name, victim)}${past}.${this.heartNote(state, victim, tile, blow)}${this.handedNote(state, blow)}`, tile, owner, { kind: 'laser', outcome: blow.destroyed ? 'destroyed' : 'damaged', at: spotOf(tile), hits, ...this.aftermath(blow), ...(relay ? { via: isletSpot(relay) } : {}) });
      return `Fyrlasern ${blow.destroyed ? 'förstörde' : 'skadade'} ${name}${past}.${this.heartNote(state, victim, tile, blow)}${this.handedNote(state, blow, owner)}`;
    }
    // The overloaded beam drains the whole shield.
    shield.building!.spent = player.techs.laser_overload ? this.defenceStrength(this.seat(state, victim)) : (shield.building!.spent ?? 0) + 1;
    const shieldName = buildingForm('mirror_shield', shield.building!.level).name;
    const mirrored = shield.building!.level >= 3 ? this.randomTarget(state, owner) : null;
    if (!mirrored) {
      this.logAttack(state, `Fyrlasern stoppades av ${this.whose(state, shieldName, victim)}.`, shield, owner, { kind: 'laser', outcome: 'shield', at: spotOf(tile), shield: spotOf(shield), hits: [] });
      return `${shieldName} stoppade strålen.`;
    }
    const ownName = buildingForm(mirrored.building!.type, mirrored.building!.level).name;
    const hits = this.footprint(state, mirrored);
    const blow = this.strike(state, mirrored, false, { cause: 'mirror', by: victim });
    this.logAttack(state, `Strålen studsade på ${this.whose(state, shieldName, victim)} och ${blow.destroyed ? 'förstörde' : 'skadade'} ${ownName}.${this.handedNote(state, blow)}`, mirrored, owner, { kind: 'laser', outcome: blow.destroyed ? 'destroyed' : 'damaged', at: spotOf(tile), shield: spotOf(shield), hits, ...this.aftermath(blow) });
    return `Strålen studsade på ${shieldName} och ${blow.destroyed ? 'förstörde' : 'skadade'} din ${ownName}.${this.handedNote(state, blow, owner)}`;
  }

  /** A bomb ship sent last round reaches its target. Returns what happened, or '' when none arrived. */
  private landBomb(state: DuelGameState, owner: DuelPlayerId): string {
    const player = this.seat(state, owner);
    const ship = player.bombShip;
    if (!ship || ship.launchedAt === roundStamp(state) || state.winner) return '';
    // The target has taken enough for one round: the ship waits outside.
    if (this.hitsTaken(state, ship.target) >= HITS_PER_ROUND) return 'Bombskeppet väntar på fritt vatten.';
    player.bombShip = null;
    const tile = state.grid[ship.row][ship.column];
    if (!tile.building || tile.owner !== ship.target) {
      this.logAttack(state, 'Bombskeppet hittade inget kvar att spränga.', undefined, owner, { kind: 'landing', outcome: 'miss', at: spotOf(ship), hits: [] });
      return 'Bombskeppet hittade inget kvar att spränga.';
    }
    this.countHit(state, ship.target);
    const name = buildingForm(tile.building.type, tile.building.level).name;
    const mines = this.readyStation(state, ship.target, 'mines');
    if (mines) {
      mines.spent = true;
      this.logAttack(state, `Bombskeppet gick på en mina vid ${mines.name}.`, tile, owner, { kind: 'landing', outcome: 'mine', at: spotOf(tile), via: isletSpot(mines), hits: [] });
      return `Bombskeppet gick på en mina vid ${mines.name}.`;
    }
    if (tile.building.net) {
      tile.building.net -= 1;
      this.logAttack(state, `Bombskeppet fastnade i nätet vid ${this.whose(state, name, ship.target)}.`, tile, owner, { kind: 'landing', outcome: 'net', at: spotOf(tile), hits: [] });
      return `Bombskeppet fastnade i nätet vid ${name}.`;
    }
    const nearby = player.techs.chain_bomb ? this.neighbours(state, tile).filter((spot) => spot.owner === ship.target && this.canBeHit(spot) && !spot.building!.damaged) : [];
    const hits = [tile, ...nearby].flatMap((spot) => this.footprint(state, spot));
    const blow = this.strike(state, tile, false, { cause: 'bomb', by: owner });
    for (const spot of nearby) if (spot.building) this.strike(state, spot, false, { cause: 'bomb', by: owner });
    const spread = nearby.length ? ` Smällen skadade ${nearby.length} till.` : '';
    this.logAttack(state, `Bombskeppet ${blow.destroyed ? 'förstörde' : 'skadade'} ${this.whose(state, name, ship.target)}.${this.heartNote(state, ship.target, tile, blow)}${this.handedNote(state, blow)}${spread}`, tile, owner, { kind: 'landing', outcome: blow.destroyed ? 'destroyed' : 'damaged', at: spotOf(tile), hits, ...this.aftermath(blow) });
    return `Bombskeppet ${blow.destroyed ? 'förstörde' : 'skadade'} ${name}.${this.heartNote(state, ship.target, tile, blow)}${this.handedNote(state, blow, owner)}${spread}`;
  }

  /** Every tile a building stands on, as plain spots. */
  private footprint(state: DuelGameState, tile: DuelTile): BoardSpot[] {
    return (tile.building?.type === 'bridge' ? this.bridgeTiles(state, tile) : [tile]).map(spotOf);
  }

  /** The tiles far from the target that a hit changed, for the board to show. */
  private aftermath({ razed, handed }: Blow): Pick<AttackShot, 'razed' | 'handed'> {
    return { ...(razed ? { razed } : {}), ...(handed?.length ? { handed } : {}) };
  }

  /** Who got the buildings a fallen bridge cut off. With a reader it is told to that seat, otherwise it is a log line. */
  private handedNote(state: DuelGameState, blow: Blow, reader?: DuelPlayerId): string {
    const seats = [...new Set((blow.handed ?? []).map(({ to }) => to))];
    return seats.map((to) => {
      const count = blow.handed!.filter((spot) => spot.to === to).length;
      const name = !reader ? this.logName(state, to) : to === reader ? 'dig' : this.seatName(to, state);
      return ` ${count} ${count === 1 ? 'byggnad' : 'byggnader'} på andra sidan bron tillföll ${name}.`;
    }).join('');
  }

  /** What is left of a lighthouse after a hit, for the end of a log line. */
  private heartNote(state: DuelGameState, victim: DuelPlayerId, tile: DuelTile, blow: Blow): string {
    if (blow.razed) return ' Fyren föll och hela ön med den.';
    if (tile.building?.type !== 'lighthouse') return '';
    const { hearts } = this.lighthouseHealth(victim, state);
    return ` ${hearts} ${hearts === 1 ? 'hjärta' : 'hjärtan'} kvar.`;
  }

  /** The first hit damages, the next destroys. A lighthouse loses hearts instead, and takes its keeper with it when it falls. */
  private strike(state: DuelGameState, tile: DuelTile, destroy: boolean, source: DamageSource, hearts = 1): Blow {
    const building = tile.building!;
    if (building.type === 'lighthouse') {
      building.wounds = (building.wounds ?? 0) + hearts;
      if (building.wounds < lighthouseHearts(building.level)) return { destroyed: false };
      const here = spotOf(tile);
      return { destroyed: true, razed: this.eliminate(state, tile.owner!, source.by).filter((spot) => spot.row !== here.row || spot.column !== here.column) };
    }
    // A bridge is one building over several tiles, and its head keeps the damage.
    const head = building.type === 'bridge' ? this.bridgeTiles(state, tile).find((spot) => !spot.building?.bridgeTail) ?? tile : tile;
    if (!destroy && !head.building!.damaged) {
      head.building!.damaged = true;
      head.building!.burningTurn = state.turnNumber;
      head.building!.damagedBy = source;
      return { destroyed: false };
    }
    return this.remove(state, tile);
  }

  /** Takes a building off the board. What hung on a bridge goes to the keepers of the islands it stands on, whether the bridge was shot down or torn down. */
  private remove(state: DuelGameState, tile: DuelTile): Blow {
    const handed = tile.building?.type === 'bridge' ? this.cutOff(state, tile) : [];
    this.clearBuilding(state, tile);
    for (const { row, column, to } of handed) state.grid[row][column].owner = to;
    // A second bridge covers several tiles, but the note and the board count it as one building.
    return { destroyed: true, handed: handed.filter(({ row, column }) => !state.grid[row][column].building?.bridgeTail) };
  }

  /** The buildings that change hands if the bridge on a tile is blown up or torn down, one spot each. */
  bridgeStakes(row: number, column: number, state: DuelGameState = this.state()): HandedSpot[] {
    const tile = state.grid[row]?.[column];
    if (tile?.building?.type !== 'bridge') return [];
    return this.cutOff(state, tile).filter((spot) => !state.grid[spot.row][spot.column].building!.bridgeTail);
  }

  /**
   * Every tile that hangs on a bridge: its owner's buildings in a chain from it on someone else's island. When the
   * bridge falls each goes to the seat whose island it stands on. A chain that still reaches the owner's own island,
   * by land or by another bridge, stays, and so does land whose keeper is out.
   */
  private cutOff(state: DuelGameState, bridge: DuelTile): HandedSpot[] {
    const owner = bridge.owner!;
    const span = this.bridgeTiles(state, bridge);
    const seen = new Set<DuelTile>(span);
    const lost: HandedSpot[] = [];
    for (const start of span.flatMap((spot) => this.neighbours(state, spot))) {
      const chain: { tile: DuelTile; island?: DuelPlayerId }[] = [];
      let anchored = false;
      const visit = (tile: DuelTile, from?: DuelPlayerId) => {
        if (seen.has(tile) || tile.owner !== owner || !tile.building) return;
        const across = tile.building.type === 'bridge' ? this.bridgeTiles(state, tile) : null;
        const ends = across ? this.bridgeEnds(state, tile) : [];
        if (tile.home === owner || ends.includes(owner)) anchored = true;
        // Another bridge goes with the island it was reached from.
        const island = across ? from ?? ends[0] : tile.home;
        for (const spot of across ?? [tile]) {
          seen.add(spot);
          chain.push({ tile: spot, island });
        }
      };
      visit(start);
      // The chain grows while it is walked.
      for (const { tile, island } of chain) for (const next of this.neighbours(state, tile)) visit(next, island);
      if (anchored) continue;
      for (const { tile, island } of chain) if (island && !this.seat(state, island).out) lost.push({ ...spotOf(tile), to: island });
    }
    return lost;
  }

  private canBeHit(tile: DuelTile): boolean { return !!tile.building && !['lighthouse', 'cottage'].includes(tile.building.type); }

  private neighbours(state: DuelGameState, tile: DuelTile): DuelTile[] {
    return [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dr, dc]) => state.grid[tile.row + dr]?.[tile.column + dc]).filter(Boolean);
  }

  private randomTarget(state: DuelGameState, owner: DuelPlayerId): DuelTile | null {
    const targets = state.grid.flat().filter((tile) => tile.owner === owner && this.canBeHit(tile) && !tile.building!.bridgeTail);
    return targets[Math.floor(this.random() * targets.length)] ?? null;
  }

  private bridgeTiles(state: DuelGameState, tile: DuelTile): DuelTile[] {
    return this.builtSpan(state, tile)?.tiles.map((spot) => state.grid[spot.row][spot.column]) ?? [tile];
  }

  /** The two islands the bridge on a tile links. */
  private bridgeEnds(state: DuelGameState, tile: DuelTile): DuelPlayerId[] { return this.builtSpan(state, tile)?.ends ?? []; }

  private builtSpan(state: DuelGameState, tile: DuelTile): BridgeSpan | undefined {
    return this.spans(state).find((candidate) => candidate.tiles.some((spot) => spot.row === tile.row && spot.column === tile.column)
      && candidate.tiles.every((spot) => state.grid[spot.row][spot.column].building?.type === 'bridge' && state.grid[spot.row][spot.column].owner === tile.owner));
  }

  /** Leaves the tile free again. A bridge goes with all its tiles. */
  private clearBuilding(state: DuelGameState, tile: DuelTile): void {
    for (const spot of tile.building?.type === 'bridge' ? this.bridgeTiles(state, tile) : [tile]) {
      spot.building = null;
      spot.owner = null;
    }
  }

  /** A building and whose it is. The owner comes after, so the building's name keeps its form. */
  private whose(state: DuelGameState, name: string, owner: DuelPlayerId): string {
    return `${name} hos ${this.logName(state, owner)}`;
  }

  /**
   * A seat's name inside a log line. Online the same line is read from every seat, so it holds a
   * marker like {cpu2} that each phone fills in (see toLocalState).
   */
  private logName(state: DuelGameState, seat: DuelPlayerId): string {
    if (state.humans) return `{${seat}}`;
    return seat === 'player' ? 'dig' : this.seatName(seat, state);
  }

  /** Attacks by computers are replayed on the phone. Online everyone's are, since the others need to see them. */
  private logAttack(state: DuelGameState, text: string, at: DuelTile | undefined, owner: DuelPlayerId, shot: Omit<AttackShot, 'id' | 'by'>): void {
    state.lastShot = { ...shot, id: (state.lastShot?.id ?? 0) + 1, by: owner };
    if (!this.isHuman(state, owner) || state.humans) this.logCpu(state, text, at, owner as DuelCpuId, state.lastShot);
  }

  /** Index of the islet lying over a canal tile, or null. */
  isletAt(row: number, column: number): number | null {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    if (!tile) return null;
    const index = state.islets.findIndex((islet) => isletTiles(state.grid, islet.row, islet.column ?? DUEL_ISLET_COLUMN).includes(tile));
    return index < 0 ? null : index;
  }

  /** Chance that an attack on a held islet succeeds: 2 of 4 die faces. */
  readonly isletAttackOdds = ISLET_WIN_FACES.length / BATTLE_DIE_SIDES;

  /** Ships only dock where there is a trading harbour. */
  canTrade(owner: DuelPlayerId = this.actor): boolean {
    return this.hasBuiltBuilding(this.state(), owner, 'harbor');
  }

  fulfillShip(id: number): void {
    const before = JSON.stringify(this.state());
    const state = this.state();
    const player = this.seat(state, this.actor);
    if (!this.hasBuiltBuilding(state, this.actor, 'harbor')) return void this.fail('Bygg en handelshamn på en kustruta för att kunna handla med skepp.');
    if (state.phase !== 'player' || player.actionsRemaining < 1) return void this.fail('Inga handlingar kvar den här rundan.');
    const ship = player.ships.find((candidate) => candidate.id === id);
    if (!ship) return;
    if (!this.hasFunds(player, ship.request)) return void this.fail(`Saknar varor till ${ship.name}.`);
    this.shipFor(state, ship.id, this.actor);
    this.status.set(`Leveransen till ${ship.name} är klar.`);
    this.commit(state, before);
  }

  /** What one lot of a good costs the owner on the black market right now, in coins. */
  marketPrice(key: ResourceKey, owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): number {
    return marketPrice(key, this.seat(state, owner).marketBuys ?? 0);
  }

  /** Why the owner cannot buy a good right now, or '' when they can. */
  marketBlocker(key: ResourceKey, owner: DuelPlayerId = this.actor, state: DuelGameState = this.state()): string {
    if (!BLACK_MARKET[key]) return 'Varan finns inte på svarta marknaden.';
    const coins = this.marketPrice(key, owner, state);
    return this.hasFunds(this.seat(state, owner), { coins }) ? '' : `Kräver ${this.formatCost({ coins })}.`;
  }

  /** Buys one lot for coins. It takes no action and needs no harbour, but every purchase raises the price of the next. */
  buyGoods(key: ResourceKey): boolean {
    const before = JSON.stringify(this.state());
    const state = this.state();
    if (state.phase !== 'player') return false;
    const blocker = this.marketBlocker(key, this.actor, state);
    if (blocker) return this.fail(blocker);
    const price = this.marketPrice(key, this.actor, state);
    this.buyFor(state, key, this.actor);
    this.status.set(`Du köpte ${this.formatCost({ [key]: BLACK_MARKET[key]!.amount })} för ${this.formatCost({ coins: price })}. Priserna steg.`);
    this.commit(state, before);
    return true;
  }

  private buyFor(state: DuelGameState, key: ResourceKey, owner: DuelPlayerId): void {
    const player = this.seat(state, owner);
    this.pay(player, { coins: this.marketPrice(key, owner, state) });
    player.resources[key] += BLACK_MARKET[key]!.amount;
    player.marketBuys = (player.marketBuys ?? 0) + 1;
  }

  /** Reward the player would get from a ship right now, including harbour and navigation bonuses. */
  shipReward(ship: ShipOrder, owner: DuelPlayerId = this.actor): ResourceAmounts {
    return this.shipRewardIn(this.state(), ship, owner);
  }

  /** Takes back the player's latest action this turn. */
  undo(): boolean {
    const snapshot = this.history.pop();
    if (!snapshot || this.state().phase !== 'player') return false;
    this.undoCount.set(this.history.length);
    this.state.set(JSON.parse(snapshot) as DuelGameState);
    this.status.set('Senaste handlingen ångrades.');
    this.persist();
    return true;
  }

  endTurn(discardIndices: number[] = []): boolean {
    const state = this.state();
    if (state.phase !== 'player' || state.winner) return false;
    this.clearHistory();
    const player = this.seat(state, this.actor);
    const uniqueIndices = Array.from(new Set(discardIndices)).filter(
      (index) => Number.isInteger(index) && index >= 0 && index < player.hand.length,
    );
    if (uniqueIndices.length > 2) return this.fail('Du kan slänga högst två kort per runda.');
    if (uniqueIndices.length > 0) {
      const discardSet = new Set(uniqueIndices);
      player.hand = player.hand.filter((_, index) => !discardSet.has(index));
    }
    const round = (state.turnNumber - 1) * 6 + state.cycleStep;
    state.phase = 'cpu';
    state.roundReport = this.collectProduction(state, this.actor, true);
    this.checkGoals(state, this.actor);
    state.cpuLog = [];
    state.cpuSpots = [];
    state.cpuActors = [];
    state.cpuShots = [];
    if (!state.winner) this.runCpuTurn(state);
    const contractNote = state.winner ? '' : this.startNextRound(state);
    if (!state.winner) {
      const bombNote = this.landBomb(state, this.actor);
      const drawNote = uniqueIndices.length > 0 ? ` ${uniqueIndices.length} nya kort dragna.` : '';
      let message = `${this.cpuSeats(state).length > 1 ? 'Datorernas' : 'CPU:s'} tur klar. ${DUEL_CYCLE_LABELS[state.cycleStep - 1]} börjar.${drawNote}${contractNote}`;
      if (state.cycleStep === 4) message = `Skymning. Natten kräver ${this.formatCost(this.nightUpkeep(this.actor, state))} per runda.${drawNote}`;
      if (state.cycleStep === 5) message = `Natten faller. Bara upplysta byggnader arbetar.${drawNote}`;
      if (player.resources.bread < this.breadNeed(this.actor, state)) message += ' Brödet räcker inte till alla byggnader.';
      if (bombNote) state.roundReport.push(bombNote);
      if (state.cycleStep === 6 && state.turnNumber >= STORM_START_DAY && !player.techs.storm_catcher) message = `Natt 2: stormen skadar oupplysta byggnader när rundan slutar.${drawNote}`;
      this.status.set(bombNote ? `${bombNote} ${message}` : message);
    }
    if (round >= MAX_ROUNDS) this.settle({ unit: 'rounds', count: round }, state);
    // A bomb that lands as your turn begins can end the match too.
    if (state.winner) {
      state.phase = 'ended';
      if (state.verdict) this.status.set(`Runda ${round} var den sista. ${state.winner === this.actor ? 'Du vann!' : `${this.seatName(state.winner)} vann.`}`);
      else this.status.set(state.winner === this.actor ? 'Du vann! Din fyr är den enda som lyser.' : `Din fyr har fallit. ${this.seatName(state.winner!)} vann.`);
    }
    state.lastMove = this.status();
    this.publish(state);
    return true;
  }

  /**
   * Online play: ends one seat's turn. 'done' is a person pressing Klar, 'timeout' lets the AI
   * spend the person's remaining actions, 'cpu' plays a computer seat's whole turn. After the
   * last seat in the order the round closes and the next one begins.
   */
  endSeatTurn(seat: DuelPlayerId, mode: 'done' | 'timeout' | 'cpu', discardIndices: number[] = []): boolean {
    const state = this.state();
    if (state.phase !== 'player' || state.winner || !state.seats.includes(seat)) return false;
    const holder = this.seat(state, seat);
    if (holder.out) {
      // Nothing to do but close the round when this was the last seat in it.
    } else if (mode === 'done') {
      const unique = Array.from(new Set(discardIndices)).filter((index) => Number.isInteger(index) && index >= 0 && index < holder.hand.length);
      if (unique.length > 2) return this.fail('Du kan slänga högst två kort per runda.');
      const discardSet = new Set(unique);
      holder.hand = holder.hand.filter((_, index) => !discardSet.has(index));
      this.collectProduction(state, seat, true);
      holder.actionsRemaining = 0;
      this.checkGoals(state, seat);
    } else {
      this.runCpuSeat(state, seat as DuelCpuId, mode === 'timeout' ? holder.actionsRemaining : undefined);
    }
    if (state.winner) state.phase = 'ended';
    else {
      const next = state.seats.indexOf(seat) + 1;
      if (next === state.seats.length) this.startNextRound(state);
      this.landBomb(state, state.seats[next % state.seats.length]);
    }
    // Online the log keeps rolling, so each phone can replay what happened since its own turn.
    const extra = state.cpuLog.length - ONLINE_LOG_LINES;
    if (extra > 0) {
      state.cpuLog = state.cpuLog.slice(extra);
      state.cpuSpots = (state.cpuSpots ?? []).slice(extra);
      state.cpuActors = (state.cpuActors ?? []).slice(extra);
      state.cpuShots = (state.cpuShots ?? []).slice(extra);
      state.logStart = (state.logStart ?? 0) + extra;
    }
    this.publish(state);
    return true;
  }

  /** Moves the day on one step, posts a new contract at dawn and refills every hand and action. Returns a note about the contract. */
  private startNextRound(state: DuelGameState): string {
    state.cycleStep = (state.cycleStep % 6 + 1) as DuelCycleStep;
    let contractNote = '';
    let doomNote = '';
    if (state.cycleStep === 1) {
      state.turnNumber += 1;
      doomNote = this.lightningDawn(state);
      for (const tile of state.grid.flat()) if (tile.building?.spent) tile.building.spent = 0;
      for (const islet of state.islets) islet.spent = false;
      if (state.turnNumber >= CONTRACT_START_DAY) {
        const expired = state.contract;
        state.contract = this.createContract(state);
        contractNote = ` ${expired ? `${expired.name} gick ingen till del. ` : ''}Kungligt uppdrag: ${state.contract.name}.`;
      }
    }
    for (const seat of this.standing(state)) {
      const holder = this.seat(state, seat);
      while (holder.hand.length < HAND_SIZE) holder.hand.push(this.drawCard(holder.techs));
      holder.actionsRemaining = BASE_ACTIONS + this.bonusActions(state, seat);
    }
    state.phase = 'player';
    return doomNote + contractNote;
  }

  /** Starts over. seatCount 2 is a duel; 3 or 4 share the round island. */
  startNewMatch(difficulty: DuelDifficulty = this.state().difficulty, seatCount: number = this.state().seats.length): void {
    this.clearHistory();
    this.state.set(this.createFreshState(difficulty, Math.min(4, Math.max(2, seatCount))));
    this.status.set(`Ny expedition på nivå ${DIFFICULTIES[difficulty].label}. Bygg vidare från ditt fyrtorn och din stuga.`);
    this.persist();
  }

  /** The match saved on this phone, or a fresh one. */
  protected reloadSaved(): DuelGameState { return this.loadState(); }

  private loadState(): DuelGameState {
    try {
      const saved = this.storage?.getItem(DUEL_SAVE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as DuelGameState;
        const size = parsed.layout === 'ring' ? RING_SIZE : GRID_SIZE;
        if (parsed.grid?.length === size && parsed.players?.player?.hand?.length && parsed.players?.cpu && parsed.difficulty) {
          // Saves from before the rivalry rules get an empty contract slot and neutral islets.
          parsed.contract ??= null;
          parsed.contractsWon ??= { player: 0, cpu: 0 };
          parsed.seats ??= ['player', 'cpu'];
          parsed.islets ??= this.createIslets('duel', parsed.grid, 2);
          if (!parsed.layout) {
            // Duel saves from before the round island: name each half's owner and mark the east bridge halves.
            parsed.layout = 'duel';
            for (const tile of parsed.grid.flat()) {
              if (tile.zone !== 'canal') tile.home ??= tile.zone === 'player_half' ? 'player' : 'cpu';
              if (tile.building?.type === 'bridge' && tile.column === 5) tile.building.bridgeTail = true;
            }
          }
          return modernize(parsed);
        }
      }
    } catch {
      // A damaged or unavailable save starts a fresh match.
    }
    return this.createFreshState('normal');
  }

  private createFreshState(difficulty: DuelDifficulty, seatCount = 2): DuelGameState {
    const layout: DuelLayout = seatCount > 2 ? 'ring' : 'duel';
    const seats = layout === 'ring' ? RING_SEATS.slice(0, seatCount) : (['player', 'cpu'] as DuelPlayerId[]);
    const players = Object.fromEntries(seats.map((seat) => [seat, this.createPlayer()])) as DuelGameState['players'];
    const state: DuelGameState = {
      cycleStep: 1, turnNumber: 1, phase: 'player', winner: null, difficulty, layout, seats, players,
      grid: layout === 'ring' ? this.generateRingGrid(seatCount as RingSeatCount) : this.generateGrid(),
      lastMove: 'Expeditionen har börjat.',
      cpuLog: [], cpuSpots: [], cpuActors: [], cpuShots: [], cpuTempo: '', roundReport: [],
      contract: null, contractsWon: Object.fromEntries(seats.map((seat) => [seat, 0])), islets: [],
    };
    state.islets = this.createIslets(layout, state.grid, seatCount);
    return state;
  }

  /** Where the human's lighthouse stands. */
  homeTile(state: DuelGameState = this.state()): { row: number; column: number } {
    const tile = state.grid.flat().find((candidate) => candidate.owner === 'player' && candidate.building?.type === 'lighthouse');
    return tile ? { row: tile.row, column: tile.column } : { row: 5, column: 1 };
  }

  /** Every CPU seat in the match, in turn order. */
  cpuSeats(state: DuelGameState = this.state()): DuelCpuId[] {
    return state.seats.filter((seat): seat is DuelCpuId => seat !== 'player');
  }

  /** Display name of a seat. A lone computer opponent is just "CPU". */
  seatName(seat: DuelPlayerId, state: DuelGameState = this.state()): string {
    if (seat === 'player') return 'Du';
    const named = state.names?.[seat];
    if (named) return named;
    return this.cpuSeats(state).length > 1 ? `CPU ${this.cpuSeats(state).indexOf(seat) + 1}` : 'CPU';
  }

  /** True for a seat a person plays; such seats get no CPU production bonus or deliberate mistakes. */
  isHuman(state: DuelGameState, owner: DuelPlayerId): boolean {
    return (state.humans ?? ['player']).includes(owner);
  }

  private seat(state: DuelGameState, owner: DuelPlayerId): DuelPlayer {
    const player = state.players[owner];
    if (!player) throw new Error(`No seat ${owner} in this match.`);
    return player;
  }

  private rivalsOf(state: DuelGameState, owner: DuelPlayerId): DuelPlayerId[] {
    return state.seats.filter((seat) => seat !== owner && !this.seat(state, seat).out);
  }

  private createIslets(layout: DuelLayout, grid: DuelTile[][], seatCount: number): CanalIslet[] {
    if (layout === 'ring') {
      return ringIslets(grid, seatCount as RingSeatCount).map((site) => ({ ...site, owner: null, claims: 0 }));
    }
    return ISLET_ROWS.map((row, index) => ({ row, column: DUEL_ISLET_COLUMN, name: ISLET_NAMES[index], owner: null, claims: 0 }));
  }

  /** A new royal contract, scaled to how far the leader has come. */
  private createContract(state: DuelGameState): RoyalContract {
    const template = ROYAL_CONTRACTS[Math.floor(this.random() * ROYAL_CONTRACTS.length)];
    const stage = Math.max(...state.seats.map((seat) => this.seat(state, seat).goalIndex));
    const scale = 1 + stage * 0.35;
    const scaled = (amounts: ResourceAmounts) => Object.fromEntries((Object.entries(amounts) as [ResourceKey, number][])
      .map(([key, amount]) => [key, Math.round(amount * scale)])) as ResourceAmounts;
    return { id: Math.floor(this.random() * 1_000_000_000), name: template.name, request: scaled(template.request), reward: scaled(template.reward), postedTurn: state.turnNumber };
  }

  /** An islet is reached from a building on the owner's own shore close to it. */
  private reachesIslet(state: DuelGameState, islet: CanalIslet, owner: DuelPlayerId): boolean {
    const column = islet.column ?? DUEL_ISLET_COLUMN;
    const reach = islet.reach ?? DEFAULT_ISLET_REACH;
    return state.grid.flat().some((tile) => tile.owner === owner && !!tile.building && tile.home === owner
      && Math.max(Math.abs(tile.row - islet.row), Math.abs(tile.column - column)) <= reach);
  }

  /** Extra actions this round: one for holding Kungsholmen, and one from the coffee machine. */
  bonusActions(state: DuelGameState, seat: DuelPlayerId): number {
    const king = state.islets.some((islet) => islet.king && islet.owner === seat) ? 1 : 0;
    const coffee = this.seat(state, seat).techs.coffee_machine ? 1 : 0;
    return king + coffee;
  }

  private contractFor(state: DuelGameState, owner: DuelPlayerId): void {
    const contract = state.contract!;
    const player = this.seat(state, owner);
    this.pay(player, contract.request);
    for (const [key, amount] of Object.entries(contract.reward) as [ResourceKey, number][]) player.resources[key] += amount;
    state.contractsWon[owner] = (state.contractsWon[owner] ?? 0) + 1;
    state.contract = null;
    player.actionsRemaining -= 1;
  }

  private isletFor(state: DuelGameState, index: number, owner: DuelPlayerId): { roll: number | null; won: boolean } {
    const islet = state.islets[index];
    this.pay(this.seat(state, owner), this.isletClaimCost(index, state));
    this.seat(state, owner).actionsRemaining -= 1;
    const roll = islet.owner ? this.rollDie() : null;
    const won = roll === null || ISLET_WIN_FACES.includes(roll);
    if (won) {
      islet.owner = owner;
      islet.claims += 1;
    }
    return { roll, won };
  }

  /** A six-sided die, 1 to 6. */
  private rollDie(): number { return 1 + Math.floor(this.random() * BATTLE_DIE_SIDES); }

  private createPlayer(): DuelPlayer {
    const techs = {};
    return {
      resources: { ...STARTING_RESOURCES }, techs,
      // Timber and stone first: research needs their sawmill and glassworks early on.
      hand: Array.from({ length: HAND_SIZE }, (_, index) => (index < 2 ? { id: this.createId(), buildingType: index ? 'quarry' : 'woodcutter' } : this.drawCard(techs))),
      ships: [this.createShipOrder(0), this.createShipOrder(0)], shipsFulfilled: 0,
      goalIndex: 0, actionsRemaining: BASE_ACTIONS,
    };
  }

  private generateGrid(): DuelTile[][] {
    const grid = Array.from({ length: GRID_SIZE }, (_, row) => Array.from({ length: GRID_SIZE }, (_, column) => {
      const zone = column < 4 ? 'player_half' : column > 5 ? 'cpu_half' : 'canal';
      const terrain: TerrainKey = zone === 'canal' ? 'canal' : this.randomTerrain(this.isShoreline(row, column));
      return {
        row, column, zone, terrain,
        isBorderEdge: column === 3 || column === 6,
        owner: null,
        home: zone === 'canal' ? undefined : zone === 'player_half' ? 'player' : 'cpu',
        building: null,
      } as DuelTile;
    }));

    const starterTerrains: [number, number, TerrainKey][] = [
      [5, 1, 'meadow'],
      [5, 2, 'meadow'],
      [4, 1, 'forest'],
      [6, 1, 'fertile'],
      [4, 2, 'mountain'],
      [6, 2, 'iron_vein'],
      [5, 0, 'coast'],
      [5, 3, 'meadow'],
    ];
    for (const [row, column, terrain] of starterTerrains) {
      grid[row][column].terrain = terrain;
    }
    // Every island gets a few harbour sites along its shore.
    const shore = grid.flat().filter((tile) => tile.column < 4 && this.isShoreline(tile.row, tile.column)
      && !starterTerrains.some(([row, column]) => row === tile.row && column === tile.column));
    while (shore.filter((tile) => tile.terrain === 'coast').length < 4) {
      const candidates = shore.filter((tile) => tile.terrain !== 'coast');
      candidates[Math.floor(this.random() * candidates.length)].terrain = 'coast';
    }

    for (let row = 0; row < GRID_SIZE; row += 1) {
      for (let column = 0; column < 5; column += 1) {
        grid[row][GRID_SIZE - 1 - column].terrain = grid[row][column].terrain;
      }
    }

    grid[5][1].owner = 'player';
    grid[5][1].building = { type: 'lighthouse', level: 1 };
    grid[5][2].owner = 'player';
    grid[5][2].building = { type: 'cottage', level: 1 };

    grid[5][8].owner = 'cpu';
    grid[5][8].building = { type: 'lighthouse', level: 1 };
    grid[5][7].owner = 'cpu';
    grid[5][7].building = { type: 'cottage', level: 1 };

    return grid;
  }

  /**
   * The round island. The human's wedge gets random terrain; every other wedge is a copy turned
   * around the centre, so all seats start with the same land, shore and harbour sites.
   */
  private generateRingGrid(seatCount: RingSeatCount): DuelTile[][] {
    const grid: DuelTile[][] = Array.from({ length: RING_SIZE }, (_, row) => Array.from({ length: RING_SIZE }, (_, column) => {
      const cell = classifyRingTile(row, column, seatCount);
      const zone = cell === 'sea' || cell === 'canal' ? cell : 'land';
      return {
        row, column, zone, terrain: 'canal', owner: null, building: null, isBorderEdge: false,
        home: zone === 'land' ? cell as DuelPlayerId : undefined,
      } as DuelTile;
    }));
    const landOf = (seat: DuelPlayerId) => grid.flat().filter((tile) => tile.home === seat);
    const shore = (tile: DuelTile) => isShoreTile(grid, tile.row, tile.column);
    for (const tile of grid.flat()) {
      tile.isBorderEdge = tile.zone === 'land' && [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dr, dc]) => grid[tile.row + dr]?.[tile.column + dc]?.zone === 'canal');
    }

    const home = landOf('player');
    for (const tile of home) tile.terrain = this.randomTerrain(shore(tile));
    const start = ringStartTiles(grid, 'player', seatCount);
    const starters = [start.lighthouse, start.cottage];
    for (const tile of starters) tile.terrain = 'meadow';
    // Around the start: a forest, a quarry site, a field and an iron vein, with a harbour site if the shore is near.
    const around = home.filter((tile) => !starters.includes(tile)
      && starters.some((starter) => Math.abs(starter.row - tile.row) + Math.abs(starter.column - tile.column) === 1));
    const nearShore = around.find(shore);
    if (nearShore) nearShore.terrain = 'coast';
    const startKit: TerrainKey[] = ['forest', 'mountain', 'fertile', 'iron_vein', 'meadow', 'forest'];
    around.filter((tile) => tile !== nearShore).forEach((tile, index) => { tile.terrain = startKit[index % startKit.length]; });
    this.ensureCoast(home.filter((tile) => !starters.includes(tile) && !around.includes(tile)), shore);

    for (const seat of RING_SEATS.slice(1, seatCount)) {
      const turn = seatDirection(seat, seatCount) - seatDirection('player', seatCount);
      for (const tile of landOf(seat)) {
        const back = rotatePosition(tile.row, tile.column, -turn);
        const source = nearestTile(home, back.row, back.column);
        tile.terrain = source.terrain === 'coast' && !shore(tile) ? 'meadow' : source.terrain;
      }
    }
    for (const seat of RING_SEATS.slice(0, seatCount)) {
      const turn = seatDirection(seat, seatCount) - seatDirection('player', seatCount);
      const land = landOf(seat);
      const at = (tile: DuelTile) => { const spot = rotatePosition(tile.row, tile.column, turn); return nearestTile(land, spot.row, spot.column); };
      const lighthouse = seat === 'player' ? start.lighthouse : at(start.lighthouse);
      const cottageSpots = land.filter((tile) => Math.abs(tile.row - lighthouse.row) + Math.abs(tile.column - lighthouse.column) === 1);
      const target = rotatePosition(start.cottage.row, start.cottage.column, turn);
      const cottage = seat === 'player' ? start.cottage : nearestTile(cottageSpots, target.row, target.column);
      lighthouse.terrain = 'meadow';
      cottage.terrain = 'meadow';
      lighthouse.owner = seat;
      lighthouse.building = { type: 'lighthouse', level: 1 };
      cottage.owner = seat;
      cottage.building = { type: 'cottage', level: 1 };
      this.ensureCoast(land.filter((tile) => !tile.building), shore);
    }
    return grid;
  }

  /** Every island gets at least four harbour sites along its shore. */
  private ensureCoast(tiles: DuelTile[], shore: (tile: DuelTile) => boolean): void {
    const candidates = tiles.filter(shore);
    while (candidates.filter((tile) => tile.terrain === 'coast').length < Math.min(4, candidates.length)) {
      const open = candidates.filter((tile) => tile.terrain !== 'coast');
      open[Math.floor(this.random() * open.length)].terrain = 'coast';
    }
  }

  /** Coast only exists where land meets water: the outer edge of the board or the canal. */
  private isShoreline(row: number, column: number): boolean {
    return row === 0 || row === GRID_SIZE - 1 || column === 0 || column === GRID_SIZE - 1 || column === 3 || column === 6;
  }

  private randomTerrain(shoreline: boolean): TerrainKey {
    const roll = this.random();
    if (shoreline && roll < 0.24) return 'coast';
    const inland = shoreline ? (roll - 0.24) / 0.76 : roll;
    if (inland < 0.25) return 'forest';
    if (inland < 0.49) return 'fertile';
    if (inland < 0.72) return 'meadow';
    if (inland < 0.92) return 'mountain';
    return 'iron_vein';
  }

  private drawCard(techs: DuelTechs): GameCard {
    const pool: BuildingType[] = ['woodcutter', 'quarry', 'wheat_farm', 'windmill', 'bakery', 'harbor'];
    if (techs.iron_smelting) pool.push('iron_mine', 'smithy', 'iron_mine');
    if (techs.archiving) pool.push('library');
    if (techs.crystal_optics) pool.push('alchemy_tower');
    if (techs.border_expedition) pool.push('bridge');
    if (techs.mirror_shield) pool.push('mirror_shield');
    return { id: this.createId(), buildingType: pool[Math.floor(this.random() * pool.length)] };
  }

  /** Ship orders grow with the owner's stage so trade stays worth an action all game. */
  private createShipOrder(goalIndex: number): ShipOrder {
    const order = DUEL_SHIP_ORDERS[Math.floor(this.random() * DUEL_SHIP_ORDERS.length)];
    const scale = 1 + goalIndex * 0.3;
    const scaled = (amounts: ResourceAmounts) => Object.fromEntries((Object.entries(amounts) as [ResourceKey, number][])
      .map(([key, amount]) => [key, Math.round(amount * scale)])) as ResourceAmounts;
    return { ...order, request: scaled(order.request), reward: scaled(order.reward), id: Math.floor(this.random() * 1_000_000_000), secondsLeft: 0 };
  }

  private createId(): string { return `${Date.now()}-${this.random().toString(36).slice(2, 8)}`; }

  private layoutOf(state: DuelGameState): DuelLayout { return state.layout ?? 'duel'; }

  private readonly spanCache = new Map<string, BridgeSpan[]>();

  /** Every bridge site on this board. Islet rows in a duel are kept clear. */
  private spans(state: DuelGameState): BridgeSpan[] {
    const layout = this.layoutOf(state);
    const key = `${layout}:${state.seats.length}`;
    let spans = this.spanCache.get(key);
    if (!spans) {
      const blocked = new Set(state.islets.flatMap((islet) => isletTiles(state.grid, islet.row, islet.column ?? DUEL_ISLET_COLUMN))
        .map((tile) => `${tile.row}:${tile.column}`));
      spans = bridgeSpans(state.grid).filter((span) => span.tiles.every((spot) => !blocked.has(`${spot.row}:${spot.column}`)));
      this.spanCache.set(key, spans);
    }
    return spans;
  }

  /** A span is open to an owner when all of it is free water and it touches the owner's buildings. */
  private spanOpen(state: DuelGameState, span: BridgeSpan, owner: DuelPlayerId): boolean {
    if (span.tiles.some((spot) => state.grid[spot.row][spot.column].building)) return false;
    return span.tiles.some((spot) => this.isAdjacentToBuilt(state, spot.row, spot.column, owner));
  }

  /** The shortest open span through a canal tile, or null. */
  private spanAt(state: DuelGameState, tile: DuelTile, owner: DuelPlayerId): BridgeSpan | null {
    return this.spans(state)
      .filter((span) => span.tiles.some((spot) => spot.row === tile.row && spot.column === tile.column) && this.spanOpen(state, span, owner))
      .sort((a, b) => a.tiles.length - b.tiles.length)[0] ?? null;
  }

  private isAdjacentToBuilt(state: DuelGameState, row: number, column: number, owner: DuelPlayerId): boolean {
    const offsets = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    return offsets.some(([dr, dc]) => {
      const neighbor = state.grid[row + dr]?.[column + dc];
      return !!neighbor && neighbor.owner === owner && !!neighbor.building;
    });
  }

  private hasBuiltBuilding(state: DuelGameState, owner: DuelPlayerId, type: BuildingType): boolean {
    return state.grid.flat().some((tile) => tile.owner === owner && tile.building?.type === type);
  }

  private workerCount(state: DuelGameState, owner: DuelPlayerId): number {
    return state.grid.flat().filter((tile) => tile.owner === owner && tile.building && !FIXTURES.includes(tile.building.type)).length;
  }

  private lighthouseLevel(state: DuelGameState, owner: DuelPlayerId): number {
    return state.grid.flat().find((tile) => tile.owner === owner && tile.building?.type === 'lighthouse')?.building?.level ?? 1;
  }

  private upgradeCostFor(type: BuildingType, level: number): ResourceAmounts {
    if (type === 'lighthouse') return { ...(LIGHTHOUSE_UPGRADE_COSTS[level + 1] ?? {}) };
    return renovationCost(type, level);
  }

  /** Tearing a building down gives half its cost back. */
  private refund(player: DuelPlayer, type: BuildingType): void {
    for (const [key, amount] of Object.entries(DUEL_BUILDINGS[type].cost) as [ResourceKey, number][]) player.resources[key] += Math.floor(amount * 0.5);
  }

  private repairCostFor(type: BuildingType): ResourceAmounts {
    const cost: ResourceAmounts = {};
    for (const [key, amount] of Object.entries(DUEL_BUILDINGS[type].cost) as [ResourceKey, number][]) cost[key] = Math.ceil(amount * 0.3);
    return Object.keys(cost).length ? cost : { wood: 4 };
  }

  private canBuildTypeIn(state: DuelGameState, tile: DuelTile, type: BuildingType, owner: DuelPlayerId): boolean {
    const player = this.seat(state, owner);
    const definition = DUEL_BUILDINGS[type];
    if (state.phase === 'ended' || tile.building || player.actionsRemaining < 1) return false;
    if (this.isHuman(state, owner) && state.phase !== 'player') return false;
    if (definition.requiresTech && !player.techs[definition.requiresTech]) return false;
    if (type === 'bridge') {
      if (tile.zone !== 'canal' || !this.hasBuiltBuilding(state, owner, 'smithy')) return false;
      return !!this.spanAt(state, tile, owner) && this.hasFunds(player, definition.cost);
    }
    if (tile.terrain === 'canal') return false;
    if (!definition.terrains.includes(tile.terrain)) return false;
    if (!this.isAdjacentToBuilt(state, tile.row, tile.column, owner)) return false;
    return this.hasFunds(player, definition.cost);
  }

  private buildFor(state: DuelGameState, tile: DuelTile, type: BuildingType, owner: DuelPlayerId): boolean {
    if (!this.canBuildTypeIn(state, tile, type, owner)) return false;
    const player = this.seat(state, owner);
    this.pay(player, DUEL_BUILDINGS[type].cost);
    if (type === 'bridge') {
      this.spanAt(state, tile, owner)!.tiles.forEach((spot, index) => {
        const spanTile = state.grid[spot.row][spot.column];
        spanTile.building = index === 0 ? { type: 'bridge', level: 1 } : { type: 'bridge', level: 1, bridgeTail: true };
        spanTile.owner = owner;
      });
    } else {
      tile.building = { type, level: 1 };
      tile.owner = owner;
    }
    player.actionsRemaining -= 1;
    return true;
  }

  private upgradeFor(state: DuelGameState, tile: DuelTile, owner: DuelPlayerId): void {
    const building = tile.building!;
    this.pay(this.seat(state, owner), this.upgradeCostFor(building.type, building.level));
    building.level += 1;
    building.damaged = false;
    this.seat(state, owner).actionsRemaining -= 1;
  }

  private researchFor(state: DuelGameState, key: DuelTechKey, owner: DuelPlayerId): void {
    const player = this.seat(state, owner);
    this.pay(player, DUEL_TECHS[key].cost);
    player.techs[key] = true;
    if (!this.researchIsFree(state, player)) player.actionsRemaining -= 1;
    player.researchedAt = roundStamp(state);
    // The first cup is served at once, so the extra action counts from the round it is researched.
    if (key === 'coffee_machine') player.actionsRemaining += 1;
    const unlockedCard = TECH_CARDS[key];
    if (unlockedCard && !player.hand.some((card) => card.buildingType === unlockedCard)) {
      player.hand.push({ id: this.createId(), buildingType: unlockedCard });
    }
  }

  private shipFor(state: DuelGameState, id: number, owner: DuelPlayerId): void {
    const player = this.seat(state, owner);
    const index = player.ships.findIndex((ship) => ship.id === id);
    const ship = player.ships[index];
    const reward = this.shipRewardIn(state, ship, owner);
    this.pay(player, ship.request);
    for (const [key, amount] of Object.entries(reward) as [ResourceKey, number][]) player.resources[key] += amount;
    player.shipsFulfilled += 1;
    player.ships[index] = this.createShipOrder(player.goalIndex);
    player.actionsRemaining -= 1;
  }

  private shipRewardIn(state: DuelGameState, ship: ShipOrder, owner: DuelPlayerId): ResourceAmounts {
    const multiplier = (this.hasBuiltBuilding(state, owner, 'harbor') ? 1.3 : 1) * (this.seat(state, owner).techs.coastal_navigation ? 1.2 : 1);
    return Object.fromEntries((Object.entries(ship.reward) as [ResourceKey, number][])
      .map(([key, amount]) => [key, Math.round(amount * multiplier)])) as ResourceAmounts;
  }

  private buildFailure(state: DuelGameState, tile: DuelTile, type: BuildingType, owner: DuelPlayerId): string {
    const definition = DUEL_BUILDINGS[type];
    if (tile.building) return 'Rutan är redan bebyggd.';
    if (definition.requiresTech && !this.seat(state, owner).techs[definition.requiresTech]) return `Forskning krävs för ${definition.name}.`;
    if (type === 'bridge') {
      if (tile.zone !== 'canal') return 'Kanalbro kan bara byggas över vattenkanalen.';
      if (state.islets.some((islet) => isletTiles(state.grid, islet.row, islet.column ?? DUEL_ISLET_COLUMN).includes(tile))) {
        return this.layoutOf(state) === 'duel' ? 'Holmen ligger i vägen. Bygg bron på en annan rad.' : 'Holmen ligger i vägen. Bygg bron på ett annat ställe.';
      }
      if (!this.hasBuiltBuilding(state, owner, 'smithy')) return 'Du måste först bygga en Smedja innan du kan bygga en Kanalbro.';
      const spans = this.spans(state).filter((span) => span.tiles.some((spot) => spot.row === tile.row && spot.column === tile.column));
      if (!spans.length) return 'Här är kanalen för bred för en bro. Välj ett smalare ställe.';
      if (spans.every((span) => span.tiles.some((spot) => state.grid[spot.row][spot.column].building))) return 'Kanalen är redan upptagen här.';
      return 'Du måste först ha en ansluten byggnad vid kanalens strandkant.';
    }
    if (tile.terrain === 'canal') return 'Vattenkanalen kräver en Kanalbro för att korsa.';
    if (!definition.terrains.includes(tile.terrain)) return `${definition.name} kan inte byggas på ${TERRAINS[tile.terrain].name.toLowerCase()}.`;
    if (!this.isAdjacentToBuilt(state, tile.row, tile.column, owner)) {
      return 'Byggnaden måste ansluta rakt (upp, ner, vänster, höger) till fyrtorn, stuga eller dina byggnader.';
    }
    return `Otillräckliga resurser: ${this.formatCost(definition.cost)}.`;
  }

  /**
   * Runs one round of production for an owner. Every round the buildings eat bread, and without
   * enough of it all but the food chain slow down. At night they also need wood, unlit buildings rest, and from dygn 3 the Natt 2 storm damages unlit buildings. Returns a report.
   */
  private collectProduction(state: DuelGameState, owner: DuelPlayerId, applyStorm: boolean): string[] {
    const player = this.seat(state, owner);
    const night = state.cycleStep >= 5;
    const report: string[] = [];
    const bread = this.breadNeed(owner, state);
    const hungry = player.resources.bread < bread;
    if (bread) {
      player.resources.bread = hungry ? 0 : Math.round((player.resources.bread - bread) * 10) / 10;
      report.push(hungry ? `Brödet räckte inte (${this.formatCost({ bread })}). Byggnaderna gick på halvfart.` : `Byggnaderna åt ${this.formatCost({ bread })}.`);
    }
    let supplied = true;
    if (night) {
      const upkeep = this.nightWood(state, owner);
      supplied = this.hasFunds(player, upkeep);
      if (supplied) {
        this.pay(player, upkeep);
        report.push(`Nattved: −${this.formatCost(upkeep)}.`);
      } else {
        report.push(`Nattveden saknades (${this.formatCost(upkeep)}). Hela nattskiftet stod still.`);
      }
    }
    const productionBoost = !this.isHuman(state, owner) ? this.cpuProduction(state) : 1;
    let resting = 0;
    let damagedNow = 0;
    const stalled = new Set<string>();
    for (const tile of state.grid.flat()) {
      const building = tile.building;
      if (!building || tile.owner !== owner) continue;
      if (building.bridgeTail) continue;
      const lit = this.isProtected(state, tile, owner);
      if (night && (!lit || !supplied)) {
        if (!FIXTURES.includes(building.type)) resting += 1;
        if (applyStorm && !player.techs.storm_catcher && state.cycleStep === 6 && state.turnNumber >= STORM_START_DAY && !lit && !FIXTURES.includes(building.type) && !building.damaged) {
          building.damaged = true;
          building.damagedBy = { cause: 'storm' };
          damagedNow += 1;
        }
        continue;
      }
      const form = buildingForm(building.type, building.level);
      const consumption = form.consumes ?? {};
      if (!this.hasFunds(player, consumption)) {
        stalled.add(form.name);
        continue;
      }
      this.pay(player, consumption);
      const multiplier = this.outputMultiplier(state, tile, owner, night) * productionBoost
        * (hungry && !FIXTURES.includes(building.type) && !FOOD_CHAIN.includes(building.type) ? BREAD_UPKEEP.hungryOutput : 1);
      for (const [key, amount] of Object.entries(form.produces) as [ResourceKey, number][]) {
        player.resources[key] += Math.round(amount * multiplier * 10) / 10;
      }
    }
    const held = state.islets.filter((islet) => islet.owner === owner);
    if (held.length) {
      for (const [key, amount] of Object.entries(ISLET_INCOME) as [ResourceKey, number][]) player.resources[key] += amount * held.length;
      report.push(`${held.map((islet) => islet.name).join(' och ')} gav ${this.formatCost(scaleAmounts(ISLET_INCOME, held.length))}.`);
      const stations = held.filter((islet) => islet.station === 'salvage').length;
      if (stations) {
        const found = scaleAmounts(this.salvage(owner, state), stations);
        for (const [key, amount] of Object.entries(found) as [ResourceKey, number][]) player.resources[key] += amount;
        report.push(`Bärgarna fiskade upp ${this.formatCost(found)}.`);
      }
    }
    if (stalled.size) report.push(`Råvaror saknades: ${Array.from(stalled).join(', ')} stod still.`);
    if (night && resting > 0) report.push(`${resting} byggnader vilade i mörkret.`);
    if (damagedNow > 0) report.push(`Stormen skadade ${damagedNow} oupplysta byggnader (−50 % tills de repareras).`);
    return report;
  }

  /** Research, terrain, windmill, night focus and damage multipliers for one building. */
  private outputMultiplier(state: DuelGameState, tile: DuelTile, owner: DuelPlayerId, night: boolean): number {
    const building = tile.building!;
    const type = building.type;
    const focus = night && NIGHT_FOCUS.includes(type) ? OUTPUT_BONUS.nightFocus : 1;
    const veins = this.seat(state, owner).techs.deep_veins && DIGGERS.includes(type) ? OUTPUT_BONUS.deepVeins : 1;
    const terrain = DIGGERS.includes(type) && tile.terrain === 'iron_vein' ? OUTPUT_BONUS.ironVein : 1;
    const windmill = MILL_FED.includes(type) && this.hasNeighbor(state, tile, owner, 'windmill') ? OUTPUT_BONUS.windmill : 1;
    // Shot at, it burns and makes nothing until dawn. After that it limps along at half speed until repaired.
    const damage = this.isBurning(tile, state) ? 0 : building.damaged ? 0.5 : 1;
    return focus * veins * terrain * windmill * damage;
  }

  private hasNeighbor(state: DuelGameState, tile: DuelTile, owner: DuelPlayerId, type: BuildingType): boolean {
    return [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dr, dc]) => {
      const neighbor = state.grid[tile.row + dr]?.[tile.column + dc];
      return neighbor?.owner === owner && neighbor.building?.type === type;
    });
  }

  private isProtected(state: DuelGameState, tile: DuelTile, owner: DuelPlayerId): boolean {
    const lighthouse = state.grid.flat().find((candidate) => candidate.owner === owner && candidate.building?.type === 'lighthouse');
    if (lighthouse?.building) {
      const bonusRadius = this.seat(state, owner).techs.oil_lamps ? 1 : 0;
      const radius = Math.min(5, lighthouse.building.level + bonusRadius);
      if (Math.abs(lighthouse.row - tile.row) <= radius && Math.abs(lighthouse.column - tile.column) <= radius) return true;
    }
    return state.grid.flat().some((source) => source.owner === owner
      && source.building?.type === 'alchemy_tower'
      && Math.abs(source.row - tile.row) <= 1 && Math.abs(source.column - tile.column) <= 1);
  }

  // ---------------------------------------------------------------------------
  // CPU
  // ---------------------------------------------------------------------------

  /** How much every CPU building produces at this difficulty and seat count. */
  private cpuProduction(state: DuelGameState): number {
    const profile = DIFFICULTIES[state.difficulty];
    const seats = state.seats.length as 3 | 4;
    return profile.crowdProduction?.[seats] ?? profile.production;
  }

  /**
   * Adaptive tempo: a CPU gets an extra action when it trails the human and may ease off when it
   * leads. Only the human's progress counts, so the bots never gang up on each other's pace.
   */
  private cpuActionsFor(state: DuelGameState, cpuId: DuelCpuId): { actions: number; tempo: string } {
    const profile = DIFFICULTIES[state.difficulty];
    const name = this.seatName(cpuId, state);
    const lead = this.seat(state, cpuId).goalIndex - state.players.player.goalIndex;
    const base = BASE_ACTIONS + this.bonusActions(state, cpuId);
    if (lead < 0 && profile.catchUpAction) return { actions: base + 1, tempo: `${name} ligger efter och pressar på med en extra handling.` };
    if (profile.brakeLead > 0 && lead >= profile.brakeLead) return { actions: base - 1, tempo: `${name} leder och tar det lugnare.` };
    return { actions: base, tempo: '' };
  }

  /** Every CPU plays its whole turn, one after the other, until someone wins. */
  private runCpuTurn(state: DuelGameState): void {
    const tempos: string[] = [];
    for (const cpuId of this.cpuSeats(state)) {
      if (this.seat(state, cpuId).out) continue;
      tempos.push(this.runCpuSeat(state, cpuId));
      if (state.winner) break;
    }
    state.cpuTempo = tempos.filter(Boolean).join(' ');
  }

  /** Plays a seat with the AI. Given actions, it spends only those (a person whose time ran out). */
  private runCpuSeat(state: DuelGameState, cpuId: DuelCpuId, remaining?: number): string {
    const cpu = this.seat(state, cpuId);
    this.landBomb(state, cpuId);
    if (state.winner) return '';
    const { actions, tempo } = remaining === undefined ? this.cpuActionsFor(state, cpuId) : { actions: remaining, tempo: '' };
    cpu.actionsRemaining = actions;
    for (let step = 0; step < actions + 2 && cpu.actionsRemaining > 0; step += 1) {
      this.repairForAi(state, cpuId);
      if (!this.takeAiAction(state, cpuId)) break;
      this.checkGoals(state, cpuId);
      if (state.winner) return tempo;
    }
    this.repairForAi(state, cpuId);
    this.netsForAi(state, cpuId);
    this.breadForAi(state, cpuId);
    const discards = this.aiDiscards(state, cpuId);
    if (discards.length) {
      const discardSet = new Set(discards);
      cpu.hand = cpu.hand.filter((_, index) => !discardSet.has(index));
      this.logCpu(state, `Bytte ${discards.length} kort.`, undefined, cpuId);
    }
    this.collectProduction(state, cpuId, true);
    cpu.actionsRemaining = 0;
    this.checkGoals(state, cpuId);
    return tempo;
  }

  /**
   * Buys all that is missing for a cost, when the coins cover it and still leave the reserve.
   * Buys nothing when that would not be enough.
   */
  private buyMissing(state: DuelGameState, owner: DuelPlayerId, cost: ResourceAmounts, reserve: number): void {
    const player = this.seat(state, owner);
    const lots: ResourceKey[] = [];
    for (const [key, amount] of Object.entries(cost) as [ResourceKey, number][]) {
      const short = amount - player.resources[key];
      if (short <= 0) continue;
      const lot = BLACK_MARKET[key];
      if (!lot) return;
      for (let count = Math.ceil(short / lot.amount); count > 0; count -= 1) lots.push(key);
    }
    const bought = player.marketBuys ?? 0;
    const total = lots.reduce((sum, key, index) => sum + marketPrice(key, bought + index), 0);
    if (!lots.length || player.resources.coins < total + Math.max(reserve, cost.coins ?? 0)) return;
    for (const key of lots) this.buyFor(state, key, owner);
    if (this.isHuman(state, owner)) return;
    const goods = Object.fromEntries([...new Set(lots)].map((key) => [key, lots.filter((lot) => lot === key).length * BLACK_MARKET[key]!.amount])) as ResourceAmounts;
    this.logCpu(state, `Köpte ${this.formatCost(goods)} på svarta marknaden.`, undefined, owner as DuelCpuId);
  }

  /** The computer shops for the last goods to the next lighthouse level, or else to the next research. */
  private marketForAi(state: DuelGameState, owner: DuelPlayerId): void {
    const player = this.seat(state, owner);
    const level = this.lighthouseLevel(state, owner);
    const upgrade = LIGHTHOUSE_UPGRADE_COSTS[level + 1];
    const tech = LIGHTHOUSE_UPGRADE_TECHS[level + 1];
    if (upgrade && (!tech || player.techs[tech])) this.buyMissing(state, owner, upgrade, 0);
    const next = this.nextTech(player);
    if (next) this.buyMissing(state, owner, DUEL_TECHS[next].cost, upgrade?.coins ?? 0);
  }

  /** Buys the bread this round's meal is short of, with coins the next lighthouse level can spare. */
  private breadForAi(state: DuelGameState, owner: DuelPlayerId): void {
    this.buyMissing(state, owner, { bread: this.breadNeed(owner, state) }, LIGHTHOUSE_UPGRADE_COSTS[this.lighthouseLevel(state, owner) + 1]?.coins ?? 0);
  }

  private repairForAi(state: DuelGameState, owner: DuelPlayerId): void {
    const player = this.seat(state, owner);
    if (this.canMendMore(state, owner)) this.buyMissing(state, owner, MEND_COST, 0);
    while (!this.mendBlocker(owner, state)) {
      this.mendFor(state, owner);
      if (!this.isHuman(state, owner)) this.logCpu(state, 'Lagade fyren, ett hjärta tillbaka.', this.lighthouseOf(state, owner), owner as DuelCpuId);
    }
    for (const tile of state.grid.flat()) {
      if (tile.owner !== owner || !tile.building?.damaged || this.isBurning(tile, state)) continue;
      const cost = this.repairCostFor(tile.building.type);
      if (!this.hasFunds(player, cost)) continue;
      this.pay(player, cost);
      tile.building.damaged = false;
      if (!this.isHuman(state, owner)) this.logCpu(state, `Reparerade ${buildingForm(tile.building.type, tile.building.level).name}.`, tile, owner as DuelCpuId);
    }
  }

  /** Rivals who can send bombs, or soon will: time to cover the harbours. */
  private netsForAi(state: DuelGameState, owner: DuelPlayerId): void {
    if (!this.rivalsOf(state, owner).some((rival) => this.seat(state, rival).techs.beacon_laser)) return;
    const player = this.seat(state, owner);
    for (const tile of state.grid.flat()) {
      if (tile.building?.type !== 'harbor' || tile.building.net || this.netBlocker(tile.row, tile.column, owner, state)) continue;
      if (!this.canSpare(player, NET_COST)) return;
      this.netFor(state, tile, owner);
      if (!this.isHuman(state, owner)) this.logCpu(state, `Monterade bomnät vid ${buildingForm('harbor', tile.building.level).name}.`, tile, owner as DuelCpuId);
    }
  }

  /** True when the next research can still be paid after this. */
  private canSpare(player: DuelPlayer, cost: ResourceAmounts): boolean {
    const next = this.nextTech(player);
    const reserve: ResourceAmounts = next ? DUEL_TECHS[next].cost : {};
    return (Object.entries(cost) as [ResourceKey, number][]).every(([key, amount]) => player.resources[key] >= amount + (reserve[key] ?? 0));
  }

  /** How much a rival's building is worth taking out. */
  private targetValue(state: DuelGameState, tile: DuelTile, attacker: DuelPlayerId): number {
    const { type, level, damaged } = tile.building!;
    const victim = this.seat(state, tile.owner!);
    const { hearts, most } = this.lighthouseHealth(tile.owner!, state);
    // A rival who can pay for repairs mends as fast as one can shoot: hit the production first, then the lighthouse.
    if (type === 'lighthouse') return hearts <= 2 ? 400 : (this.hasFunds(victim, MEND_COST) ? 12 : 90) + (most - hearts) * 10;
    const made = Object.values(buildingForm(type, level).produces).reduce((sum, amount) => sum + amount, 0);
    const leader = Math.max(...state.seats.map((seat) => this.seat(state, seat).goalIndex));
    // A second hit destroys, which is worth far more than another scratch, and the leader is the one to stop.
    // What makes the goods for repairs matters most: without it the lighthouse stops healing.
    const mends = Object.keys(buildingForm(type, level).produces).some((key) => MEND_COST[key as ResourceKey]);
    // A bridge is worth what hangs on it, most of all when it stands on the attacker's own island.
    const stakes = type === 'bridge' ? this.bridgeStakes(tile.row, tile.column, state).reduce((sum, { row, column, to }) => {
      const building = state.grid[row][column].building!;
      const yields = Object.values(buildingForm(building.type, building.level).produces).reduce((total, amount) => total + amount, 0);
      return sum + (yields + building.level * 3) * (to === attacker ? 2 : 1);
    }, 0) : 0;
    return ((mends ? 30 : 0) + made + level * 3 + (type === 'mirror_shield' ? 8 : 0) + stakes) * (damaged ? 2 : 1) * (this.seat(state, tile.owner!).goalIndex === leader ? 1.4 : 1);
  }

  /** Stations for the computer: salvage early, then what the arms race calls for. */
  private stationMoves(state: DuelGameState, owner: DuelPlayerId): AiMove[] {
    const player = this.seat(state, owner);
    const rivals = this.rivalsOf(state, owner);
    const held = state.islets.filter((islet) => islet.owner === owner);
    const worth: Record<IsletStation, number> = {
      salvage: 9 + Math.max(0, 14 - state.turnNumber * 3),
      mines: rivals.some((rival) => this.seat(state, rival).techs.bomb_ship) ? 20 : 0,
      relay: rivals.some((rival) => state.grid.flat().some((tile) => tile.owner === rival && tile.building?.type === 'mirror_shield')) ? 24 : 0,
    };
    const best = (Object.keys(worth) as IsletStation[])
      .filter((station) => worth[station] > 0 && (station === 'salvage' || !held.some((islet) => islet.station === station)))
      .flatMap((station) => state.islets.map((islet, index) => ({ islet, index, station, gain: worth[station] - (islet.station ? worth[islet.station] : 0) })))
      .filter(({ index, station, gain }) => gain > 4 && !this.stationBlocker(index, station, owner, state) && this.canSpare(player, ISLET_STATIONS[station].cost))
      .sort((a, b) => b.gain - a.gain)[0];
    if (!best) return [];
    const at = nearestTile(isletTiles(state.grid, best.islet.row, best.islet.column ?? DUEL_ISLET_COLUMN), best.islet.row, 0);
    return [{ score: best.gain, at, label: `Byggde ${ISLET_STATIONS[best.station].name} på ${best.islet.name}.`, run: () => this.stationFor(state, best.index, best.station, owner) }];
  }

  private attackMoves(state: DuelGameState, owner: DuelPlayerId): AiMove[] {
    const player = this.seat(state, owner);
    // The easy computer holds back after a few attacks a dygn.
    if (!this.isHuman(state, owner) && state.difficulty === 'easy' && this.attacksToday(state, owner) >= EASY_ATTACKS_PER_DAY) return [];
    return (['laser', 'bomb'] as const).flatMap((weapon) => {
      if (this.weaponBlocker(weapon, owner, state) || !this.canSpare(player, WEAPON_COSTS[weapon])) return [];
      const best = state.grid.flat()
        .filter((tile) => !this.targetBlocker(weapon, tile.row, tile.column, owner, state))
        .map((tile) => {
          // Wearing down a shield or a net is worth something too, but not when the beam bounces back.
          const shield = weapon === 'laser' ? this.shieldFor(state, tile) : null;
          const stopped = shield && !this.hasRelay(owner, state) ? (shield.building!.level >= 3 ? 0 : 0.4) : tile.building!.net && weapon === 'bomb' ? 0.4 : 1;
          return { tile, value: this.targetValue(state, tile, owner) * stopped };
        })
        .filter(({ value }) => value > 0)
        .sort((a, b) => b.value - a.value)[0];
      return best ? [{ score: 10 + best.value, label: '', run: () => { this.attackFor(state, weapon, best.tile, owner); } }] : [];
    });
  }

  /** Fog for the computer: kept for the dark, when every rival with a laser can fire it and it bites hardest. */
  private fogMoves(state: DuelGameState, owner: DuelPlayerId): AiMove[] {
    if (this.weaponBlocker('fog', owner, state)) return [];
    const player = this.seat(state, owner);
    const steps = (seat: DuelPlayer) => TECH_CHAIN.filter((key) => seat.techs[key]).length;
    const spare = this.canSpare(player, WEAPON_COSTS.fog);
    const best = state.grid.flat()
      .filter((tile) => tile.building?.type === 'lighthouse' && !this.targetBlocker('fog', tile.row, tile.column, owner, state))
      // Whoever is behind puts out the leader's laser first and saves up for research later.
      .filter((tile) => spare || steps(this.seat(state, tile.owner!)) > steps(player))
      .filter((tile) => this.fogHidesDark(state, tile.owner!, owner))
      .sort((a, b) => this.seat(state, b.owner!).goalIndex - this.seat(state, a.owner!).goalIndex)[0];
    return best ? [{ score: FOG_VALUE, label: '', run: () => { this.attackFor(state, 'fog', best, owner); } }] : [];
  }

  /** True when fog let out now would cover only dusk and night rounds. */
  private fogHidesDark(state: DuelGameState, rival: DuelPlayerId, owner: DuelPlayerId): boolean {
    const first = this.nextRoundOf(state, rival, owner) - state.turnNumber * 6;
    return first >= 4 && first + FOG_ROUNDS - 1 <= 6;
  }

  /** What a mirror shield on a tile would protect, once anyone is close to having a laser. */
  private shieldValue(state: DuelGameState, owner: DuelPlayerId, tile: DuelTile): number {
    // A few shields are enough; the land is needed for materials.
    if (state.grid.flat().filter((spot) => spot.owner === owner && spot.building?.type === 'mirror_shield').length >= MAX_AI_SHIELDS) return 0;
    const threatened = this.rivalsOf(state, owner).some((rival) => this.seat(state, rival).techs.coffee_machine);
    const uncovered = state.grid.flat().filter((spot) => spot.owner === owner && this.canBeHit(spot) && !this.shieldFor(state, spot)
      && Math.max(Math.abs(spot.row - tile.row), Math.abs(spot.column - tile.column)) <= shieldReach(1)).length;
    return uncovered * (threatened ? 1.6 : 0.5);
  }

  /** How badly the owner needs each resource right now, given its next lighthouse step and the coming night. */
  private resourceNeeds(state: DuelGameState, owner: DuelPlayerId): Record<ResourceKey, number> {
    const player = this.seat(state, owner);
    const level = this.lighthouseLevel(state, owner);
    const target: ResourceAmounts = {};
    const add = (cost: ResourceAmounts, weight = 1) => {
      for (const [key, amount] of Object.entries(cost) as [ResourceKey, number][]) target[key] = (target[key] ?? 0) + amount * weight;
    };
    // The next two steps of the chain: the lighthouse always waits for one further on.
    const [next, after] = TECH_CHAIN.filter((key) => !player.techs[key]);
    if (next) add(DUEL_TECHS[next].cost);
    if (after) add(DUEL_TECHS[after].cost, 0.7);
    if (level < 6) add(LIGHTHOUSE_UPGRADE_COSTS[level + 1]);
    // Hearts to win back, and ammunition for a few rounds.
    if (this.canMendMore(state, owner)) add(MEND_COST, 2);
    if (player.techs.beacon_laser) add(WEAPON_COSTS.laser, 2);
    if (player.techs.bomb_ship) add(WEAPON_COSTS.bomb);
    if (player.techs.storm_catcher && this.rivalsOf(state, owner).some((rival) => this.seat(state, rival).techs.beacon_laser)) add(WEAPON_COSTS.fog);
    // Save up for the building that makes a material the research waits for.
    for (const source of this.missingSources(state, owner)) add(source.cost);
    // Look one step further ahead so producers are ready in time.
    if (level + 2 <= 6) add(LIGHTHOUSE_UPGRADE_COSTS[level + 2], 0.5);
    add(this.nightWood(state, owner), 3);
    const income = this.dayIncome(state, owner);
    const hunger = this.hunger(state, owner, income.bread);
    // Save up for the next bakery before the bread runs out.
    if (hunger > 0) add(DUEL_BUILDINGS.bakery.cost, 1 + hunger);
    const needs = {} as Record<ResourceKey, number>;
    for (const key of RESOURCE_KEYS) {
      const want = target[key] ?? 0;
      // The last few units still count for something, or they get traded away over and over.
      needs[key] = player.resources[key] >= want ? 0 : Math.max(0.3, (want - player.resources[key]) / want);
    }
    // Refined goods pull on their inputs: bakeries eat grain, smithies eat iron and wood.
    needs.bread = Math.max(needs.bread, hunger);
    if (needs.bread > 0 && income.grain < 4) needs.grain = Math.max(needs.grain, needs.bread);
    const metalwork = Math.max(needs.tools, needs.steel);
    if (metalwork > 0 && income.iron < 3) needs.iron = Math.max(needs.iron, metalwork);
    return needs;
  }

  /** How badly the owner needs more bread to feed a few more buildings than it has: 0 is well fed, 2 is about to starve. */
  private hunger(state: DuelGameState, owner: DuelPlayerId, income: number): number {
    const stock = this.seat(state, owner).resources.bread;
    const baked = income + Math.min(stock, this.breadNeed(owner, state));
    const short = breadUpkeep(this.workerCount(state, owner) + AI_BREAD_MARGIN) - baked;
    return short > 0 ? Math.max(0, 2 - stock / short / AI_BREAD_ROUNDS) : 0;
  }

  /**
   * Refined materials the coming research needs that nobody makes yet, with what it takes to start:
   * the building itself, or the upgrade that turns it into the right kind.
   */
  private missingSources(state: DuelGameState, owner: DuelPlayerId): { key: ResourceKey; type: BuildingType; built: boolean; cost: ResourceAmounts }[] {
    const player = this.seat(state, owner);
    const ahead = TECH_CHAIN.filter((key) => !player.techs[key]).slice(0, 3);
    const own = state.grid.flat().filter((tile) => tile.owner === owner && tile.building);
    return (Object.entries(REFINED_SOURCES) as [ResourceKey, BuildingType][])
      .filter(([key]) => ahead.reduce((sum, tech) => sum + (DUEL_TECHS[tech].cost[key] ?? 0), 0) > player.resources[key])
      .filter(([key, type]) => !own.some((tile) => tile.building!.type === type && buildingForm(type, tile.building!.level).produces[key]))
      .map(([key, type]) => {
        const built = own.some((tile) => tile.building!.type === type);
        return { key, type, built, cost: built ? this.upgradeCostFor(type, 1) : DUEL_BUILDINGS[type].cost };
      });
  }

  /** Net resources per day round, without night rules. */
  private dayIncome(state: DuelGameState, owner: DuelPlayerId): DuelResources {
    const copy = structuredClone(state);
    copy.cycleStep = 1;
    const before = { ...this.seat(copy, owner).resources };
    this.collectProduction(copy, owner, false);
    return Object.fromEntries(RESOURCE_KEYS.map((key) => [key, this.seat(copy, owner).resources[key] - before[key]])) as DuelResources;
  }

  private productionValue(state: DuelGameState, owner: DuelPlayerId, type: BuildingType, tile: DuelTile, needs: Record<ResourceKey, number>, level = 1): number {
    const form = buildingForm(type, level);
    const player = this.seat(state, owner);
    let value = 0;
    for (const [key, amount] of Object.entries(form.produces) as [ResourceKey, number][]) value += amount * (0.25 * this.spareWorth(player, key) + needs[key] * 2);
    for (const [key, amount] of Object.entries(form.consumes ?? {}) as [ResourceKey, number][]) value -= amount * (0.2 + needs[key]);
    if ((type === 'iron_mine' || type === 'quarry') && tile.terrain === 'iron_vein') value *= 1.3;
    if (['wheat_farm', 'bakery'].includes(type) && this.hasNeighbor(state, tile, owner, 'windmill')) value *= 1.25;
    if (type === 'mirror_shield' && level === 1) value += this.shieldValue(state, owner, tile);
    if (this.isProtected(state, tile, owner)) value *= 1.25;
    // The first harbour opens ship trade, which is worth more than its own output.
    if (type === 'harbor' && !this.hasBuiltBuilding(state, owner, 'harbor')) value += 6;
    // Another smithy only drains iron once there are tools enough.
    if (type === 'smithy' && needs.tools === 0 && needs.steel === 0 && needs.iron > 0) value = 0;
    return value;
  }

  /** What more of an unneeded resource is worth, from 1 down towards 0 once the store overflows with it. */
  private spareWorth(player: DuelPlayer, key: ResourceKey): number { return Math.min(1, 150 / Math.max(1, player.resources[key])); }

  /** How much a cost hurts: what is scarce weighs the most. */
  private costWeight(cost: ResourceAmounts, needs: Record<ResourceKey, number>): number {
    return (Object.entries(cost) as [ResourceKey, number][]).reduce((sum, [key, amount]) => sum + amount * needs[key] * 0.5, 0);
  }

  /** Picks and performs the best action for an owner. Returns false when nothing useful can be done. */
  private takeAiAction(state: DuelGameState, owner: DuelPlayerId): boolean {
    const player = this.seat(state, owner);
    if (player.actionsRemaining < 1) return false;
    this.marketForAi(state, owner);
    const moves: AiMove[] = [];
    const needs = this.resourceNeeds(state, owner);
    const level = this.lighthouseLevel(state, owner);
    const lighthouseTile = state.grid.flat().find((tile) => tile.owner === owner && tile.building?.type === 'lighthouse');
    const nextTech = LIGHTHOUSE_UPGRADE_TECHS[level + 1];
    const missing = this.missingSources(state, owner);
    const log = (text: string, at?: DuelTile) => { if (!this.isHuman(state, owner)) this.logCpu(state, text, at, owner as DuelCpuId); };

    if (lighthouseTile && level < 6 && (!nextTech || player.techs[nextTech]) && this.hasFunds(player, LIGHTHOUSE_UPGRADE_COSTS[level + 1])) {
      moves.push({ score: 1000, label: `Uppgraderade fyrtornet till nivå ${level + 1}.`, at: lighthouseTile, run: () => this.upgradeFor(state, lighthouseTile, owner) });
    }

    // Research: the first step each round is free and always worth it, more than that costs an action.
    const research = this.nextTech(player);
    if (research && this.hasFunds(player, DUEL_TECHS[research].cost)) {
      moves.push({ score: this.researchIsFree(state, player) ? 900 : 60, label: `Forskade ${DUEL_TECHS[research].name}.`, run: () => this.researchFor(state, research, owner) });
    }

    // Building from the hand on the best available site.
    const night = state.cycleStep >= 4;
    player.hand.forEach((card, index) => {
      const type = card.buildingType;
      if (type === 'bridge') {
        // The open crossing closest to home.
        const home = lighthouseTile ?? { row: 5, column: 5 };
        const span = this.spans(state)
          .filter((candidate) => this.spanOpen(state, candidate, owner))
          .sort((a, b) => Math.abs(a.tiles[0].row - home.row) - Math.abs(b.tiles[0].row - home.row)
            || Math.abs(a.tiles[0].column - home.column) - Math.abs(b.tiles[0].column - home.column))[0];
        const tile = span && state.grid[span.tiles[0].row][span.tiles[0].column];
        if (tile && this.canBuildTypeIn(state, tile, 'bridge', owner) && this.openSites(state, owner) < 6) {
          moves.push({ score: 40, label: 'Byggde Kanalbro över kanalen.', at: tile, run: () => { this.buildFor(state, tile, 'bridge', owner); player.hand[index] = this.drawCard(player.techs); } });
        }
        return;
      }
      let best: { tile: DuelTile; value: number } | null = null;
      for (const tile of state.grid.flat()) {
        if (!this.canBuildTypeIn(state, tile, type, owner)) continue;
        let value = this.productionValue(state, owner, type, tile, needs);
        if (night && !this.isProtected(state, tile, owner)) value *= 0.7;
        value -= Math.abs(tile.row - (lighthouseTile?.row ?? 5)) * 0.05;
        const nearIslet = tile.home === owner && state.islets.some((islet) => islet.owner !== owner
          && Math.max(Math.abs(islet.row - tile.row), Math.abs((islet.column ?? DUEL_ISLET_COLUMN) - tile.column)) <= (islet.reach ?? DEFAULT_ISLET_REACH));
        if (nearIslet && state.turnNumber >= ISLET_START_DAY - 1) value += 1.5;
        if (!best || value > best.value) best = { tile, value };
      }
      if (best) {
        const site = best.tile;
        // One more mouth to feed hurts when bread is already short.
        const mouthPenalty = FOOD_CHAIN.includes(type) ? 0 : needs.bread * MOUTH_PENALTY;
        moves.push({
          score: best.value * 4 - this.costWeight(DUEL_BUILDINGS[type].cost, needs) - mouthPenalty
            + (missing.some((source) => source.type === type && !source.built) ? MISSING_SOURCE_VALUE : 0),
          label: `Byggde ${DUEL_BUILDINGS[type].name}.`,
          at: site,
          run: () => { this.buildFor(state, site, type, owner); player.hand[index] = this.drawCard(player.techs); },
        });
      }
    });

    // Smithies that eat the iron the lighthouse waits for, with tools to spare and no more steel to make: tear one down.
    const steelLeft = TECH_CHAIN.some((key) => !player.techs[key] && DUEL_TECHS[key].cost.steel);
    if (needs.iron > 0 && needs.tools === 0 && !steelLeft && this.dayIncome(state, owner).iron < 2) {
      const smithy = state.grid.flat().find((tile) => tile.owner === owner && tile.building?.type === 'smithy');
      if (smithy) moves.push({ score: 80, label: 'Rev en smedja för att spara järn.', at: smithy, run: () => { this.refund(player, 'smithy'); smithy.building = null; smithy.owner = null; player.actionsRemaining -= 1; } });
    }

    // No room left for the building a new material needs: tear down the least useful one in the way.
    for (const { type } of missing.filter((source) => !source.built)) {
      const { terrains, cost } = DUEL_BUILDINGS[type];
      if (!player.hand.some((card) => card.buildingType === type) || !this.hasFunds(player, cost)) continue;
      if (state.grid.flat().some((tile) => !tile.building && terrains.includes(tile.terrain) && this.isAdjacentToBuilt(state, tile.row, tile.column, owner))) continue;
      const inTheWay = state.grid.flat()
        .filter((tile) => tile.owner === owner && tile.building?.level === 1 && !FIXTURES.includes(tile.building.type) && terrains.includes(tile.terrain))
        .map((tile) => ({ tile, value: this.productionValue(state, owner, tile.building!.type, tile, needs) }))
        .sort((a, b) => a.value - b.value)[0]?.tile;
      if (!inTheWay) continue;
      const old = inTheWay.building!.type;
      moves.push({ score: MISSING_SOURCE_VALUE + 10, label: `Rev ${DUEL_BUILDINGS[old].name} för att få plats med ${DUEL_BUILDINGS[type].name}.`, at: inTheWay, run: () => { this.refund(player, old); inTheWay.building = null; inTheWay.owner = null; player.actionsRemaining -= 1; } });
    }

    // Upgrade the producer of the scarcest resource, or turn a building into the one that makes what research waits for.
    for (const tile of state.grid.flat()) {
      const building = tile.building;
      if (tile.owner !== owner || !building || FIXTURES.includes(building.type)) continue;
      if (building.level >= (DUEL_BUILDINGS[building.type].maxLevel ?? 3)) continue;
      const tech = upgradeTech(building.type, building.level + 1);
      if (tech && !player.techs[tech]) continue;
      const cost = this.upgradeCostFor(building.type, building.level);
      if (!this.hasFunds(player, cost)) continue;
      const value = this.productionValue(state, owner, building.type, tile, needs, building.level + 1) - this.productionValue(state, owner, building.type, tile, needs, building.level);
      const opens = building.level === 1 && missing.some((source) => source.type === building.type);
      const form = buildingForm(building.type, building.level);
      const next = buildingForm(building.type, building.level + 1);
      moves.push({ score: value * 4 - 4 - this.costWeight(cost, needs) * 0.5 + (opens ? MISSING_SOURCE_VALUE : 0), label: `${form.name} blev ${next.name}.`, at: tile, run: () => this.upgradeFor(state, tile, owner) });
    }

    // Ships: worth it when the delivered goods are not needed and the reward is.
    for (const ship of player.ships) {
      if (!this.hasBuiltBuilding(state, owner, 'harbor') || !this.hasFunds(player, ship.request)) continue;
      const reward = this.shipRewardIn(state, ship, owner);
      const gain = (Object.entries(reward) as [ResourceKey, number][]).reduce((sum, [key, amount]) => sum + amount * (0.3 * this.spareWorth(player, key) + needs[key] * 1.5), 0);
      const loss = (Object.entries(ship.request) as [ResourceKey, number][]).reduce((sum, [key, amount]) => sum + amount * (0.3 + needs[key] * 2), 0);
      if (gain > loss) moves.push({ score: gain - loss + 6, label: `Levererade till ${ship.name}.`, run: () => this.shipFor(state, ship.id, owner) });
    }

    // Royal contract: a race, so it is worth more when the rival could deliver it too.
    const contract = state.contract;
    if (contract && this.hasFunds(player, contract.request)) {
      const rivalCanDeliver = this.rivalsOf(state, owner).some((rival) => this.hasFunds(this.seat(state, rival), contract.request));
      const gain = (Object.entries(contract.reward) as [ResourceKey, number][]).reduce((sum, [key, amount]) => sum + amount * (0.3 * this.spareWorth(player, key) + needs[key] * 1.5), 0);
      const loss = (Object.entries(contract.request) as [ResourceKey, number][]).reduce((sum, [key, amount]) => sum + amount * (0.3 + needs[key] * 2), 0);
      const urgency = rivalCanDeliver ? 14 : 6;
      if (gain + urgency > loss) moves.push({ score: gain - loss + urgency + 10, label: `Levererade kungens uppdrag: ${contract.name}.`, run: () => this.contractFor(state, owner) });
    }

    // Canal islets: steady income, and taking one from the rival hurts them too.
    state.islets.forEach((islet, index) => {
      if (this.isletBlocker(index, owner, state)) return;
      const cost = this.isletClaimCost(index, state);
      const costWeight = (Object.entries(cost) as [ResourceKey, number][]).reduce((sum, [key, amount]) => sum + amount * (0.15 + needs[key] * 0.8), 0);
      const roundsLeft = Math.max(4, 30 - state.turnNumber * 3);
      // An attack only wins half the time, but it also takes the income away from the rival.
      const value = 18 + roundsLeft * 0.5 + (islet.king ? KING_ISLET_VALUE : 0) + (islet.station ? 8 : 0);
      // With several rivals, the one in the lead is the one worth hurting.
      const leading = !!islet.owner && this.seat(state, islet.owner).goalIndex >= Math.max(...this.rivalsOf(state, owner).map((seat) => this.seat(state, seat).goalIndex));
      const hurt = islet.owner ? 18 + (leading && state.seats.length > 2 ? 10 : 0) : 0;
      const score = islet.owner ? (value + hurt) * this.isletAttackOdds - costWeight : value - costWeight;
      const home = lighthouseTile ?? state.grid[islet.row][Math.floor(islet.column ?? DUEL_ISLET_COLUMN)];
      const at = nearestTile(isletTiles(state.grid, islet.row, islet.column ?? DUEL_ISLET_COLUMN), home.row, home.column);
      const move: AiMove = {
        score, label: `Tog ${islet.name}.`, at,
        run: () => {
          const defender = islet.owner;
          const loot = this.stationLoot(islet);
          const result = this.isletFor(state, index, owner);
          if (result.roll !== null) move.label = result.won
            ? `Anföll ${islet.name}, tärningen visade ♛ seger och tog den${loot} från ${this.logName(state, defender!)}.`
            : `Anföll ${islet.name} men tärningen visade ✕ förlust.`;
        },
      };
      moves.push(move);
    });

    moves.push(...this.stationMoves(state, owner), ...this.attackMoves(state, owner), ...this.fogMoves(state, owner));

    const viable = moves.filter((move) => move.score > 0).sort((a, b) => b.score - a.score);
    if (!viable.length) return false;
    const mistake = !this.isHuman(state, owner) && viable.length > 1 && viable[0].score < 900 && this.random() < DIFFICULTIES[state.difficulty].mistakeChance;
    const chosen = mistake ? viable[1] : viable[0];
    chosen.run();
    // Attacks write their own line, since it depends on how they went.
    if (chosen.label) log(chosen.label, chosen.at);
    return true;
  }

  /** Records a CPU move, with the tile it happened on so the replay can point at it. */
  private logCpu(state: DuelGameState, text: string, at: DuelTile | undefined, actor: DuelCpuId, shot: AttackShot | null = null): void {
    state.cpuLog.push(text);
    (state.cpuSpots ??= []).push(at ? { row: at.row, column: at.column } : null);
    (state.cpuActors ??= []).push(actor);
    // Online matches from before the shots were recorded have a log without them.
    const shots = (state.cpuShots ??= []);
    while (shots.length < state.cpuLog.length - 1) shots.push(null);
    shots.push(shot);
  }

  private openSites(state: DuelGameState, owner: DuelPlayerId): number {
    return state.grid.flat().filter((tile) => !tile.building && tile.terrain !== 'canal' && this.isAdjacentToBuilt(state, tile.row, tile.column, owner)).length;
  }

  /** Cards the AI would rather swap: unbuildable or currently useless ones (max two). */
  private aiDiscards(state: DuelGameState, owner: DuelPlayerId): number[] {
    const player = this.seat(state, owner);
    const needs = this.resourceNeeds(state, owner);
    // Dig for the card a new material hangs on, and never throw it away.
    const wanted = this.missingSources(state, owner).filter((source) => !source.built).map((source) => source.type);
    if (needs.bread > 1) wanted.push('bakery');
    const digging = wanted.some((type) => !player.hand.some((card) => card.buildingType === type));
    return player.hand
      .map((card, index) => {
        const definition = DUEL_BUILDINGS[card.buildingType];
        const usefulness = (Object.keys(buildingForm(card.buildingType, 2).produces) as ResourceKey[]).reduce((sum, key) => sum + needs[key], card.buildingType === 'mirror_shield' ? 0.5 : 0);
        const placeable = card.buildingType === 'bridge' || state.grid.flat().some((tile) => !tile.building
          && definition.terrains.includes(tile.terrain) && this.isAdjacentToBuilt(state, tile.row, tile.column, owner));
        const affordable = this.hasFunds(player, definition.cost);
        return { index, score: (placeable ? 0 : -2) + (affordable ? 0 : -0.6) + usefulness };
      })
      .filter((entry) => !wanted.includes(player.hand[entry.index].buildingType) && entry.score < (digging ? 0.6 : 0.15))
      .sort((a, b) => a.score - b.score)
      .slice(0, 2)
      .map((entry) => entry.index);
  }

  private checkGoals(state: DuelGameState, owner: DuelPlayerId): void {
    const player = this.seat(state, owner);
    const level = this.lighthouseLevel(state, owner);
    while (player.goalIndex < DUEL_GOALS.length && level >= player.goalIndex + 2) {
      player.goalIndex += 1;
      for (const [key, amount] of Object.entries(GOAL_REWARD) as [ResourceKey, number][]) player.resources[key] += amount;
      if (!this.isHuman(state, owner)) this.logCpu(state, `Klarade etapp ${player.goalIndex}/5.`, undefined, owner as DuelCpuId);
    }
  }

  private hasFunds(player: DuelPlayer, cost: ResourceAmounts): boolean {
    return (Object.entries(cost) as [ResourceKey, number][]).every(([key, amount]) => player.resources[key] >= amount);
  }

  private pay(player: DuelPlayer, cost: ResourceAmounts): void {
    for (const [key, amount] of Object.entries(cost) as [ResourceKey, number][]) player.resources[key] = Math.max(0, player.resources[key] - amount);
  }

  private commit(state: DuelGameState, before: string): void {
    this.history.push(before);
    if (this.history.length > 12) this.history.shift();
    this.undoCount.set(this.history.length);
    this.publish(state);
  }

  private clearHistory(): void {
    this.history.length = 0;
    this.undoCount.set(0);
  }

  private fail(message: string): false { this.status.set(message); return false; }

  private publish(state: DuelGameState): void {
    this.state.set({
      ...state,
      cpuLog: state.cpuLog.slice(),
      cpuSpots: (state.cpuSpots ?? []).slice(),
      roundReport: state.roundReport.slice(),
      contract: state.contract ? { ...state.contract } : null,
      contractsWon: { ...state.contractsWon },
      islets: state.islets.map((islet) => ({ ...islet })),
      cpuActors: (state.cpuActors ?? []).slice(),
      cpuShots: (state.cpuShots ?? []).slice(),
      seats: state.seats.slice(),
      players: Object.fromEntries(state.seats.map((seat) => {
        const player = this.seat(state, seat);
        return [seat, { ...player, resources: { ...player.resources }, hand: player.hand.slice(), ships: player.ships.slice(), techs: { ...player.techs } }];
      })) as DuelGameState['players'],
      grid: state.grid.map((row) => row.map((tile) => ({ ...tile, building: tile.building ? { ...tile.building } : null }))),
    });
    this.persist();
  }

  protected persist(): void {
    if (!this.storage) return;
    try { this.storage.setItem(DUEL_SAVE_KEY, JSON.stringify(this.state())); }
    catch { this.status.set('Spelet kunde inte sparas i webbläsaren.'); }
  }
}
