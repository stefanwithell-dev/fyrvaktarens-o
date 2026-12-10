import { Injectable, signal } from '@angular/core';
import { RESOURCES, TERRAINS } from './game-data';
import { DUEL_BUILDINGS, DUEL_CYCLE_LABELS, DUEL_GOALS, DUEL_SAVE_KEY, DUEL_SHIP_ORDERS, DUEL_TECHS } from './duel-data';
import { DuelCycleStep, DuelGameState, DuelPlayer, DuelPlayerId, DuelResources, DuelTile } from './duel.models';
import { BuildingType, GameCard, ResourceAmounts, ResourceKey, ShipOrder, TechKey, TerrainKey } from './game.models';

const GRID_SIZE = 10;
const HAND_SIZE = 5;
const STARTING_RESOURCES: DuelResources = {
  wood: 45, stone: 25, iron: 5, grain: 12, bread: 6, tools: 2, coins: 20, science: 12,
};

@Injectable({ providedIn: 'root' })
export class DuelGameService {
  readonly state = signal<DuelGameState>(this.loadState());
  readonly status = signal('Din tur. Välj ett kort eller en handling.');

  get cycleLabel(): string { return DUEL_CYCLE_LABELS[this.state().cycleStep - 1]; }
  get isNight(): boolean { return this.state().cycleStep >= 5; }
  get player(): DuelPlayer { return this.state().players.player; }

  terrain(key: TerrainKey) { return TERRAINS[key]; }

  isProtectedAt(row: number, column: number, owner: DuelPlayerId = 'player'): boolean {
    const tile = this.state().grid[row]?.[column];
    return !!tile && this.isProtected(this.state(), tile, owner);
  }

  formatCost(cost: ResourceAmounts): string {
    const entries = Object.entries(cost) as [ResourceKey, number][];
    return entries.length ? entries.map(([key, amount]) => `${amount} ${RESOURCES[key].name}`).join(' · ') : 'Gratis';
  }

  canAfford(cost: ResourceAmounts, owner: DuelPlayerId = 'player'): boolean {
    return this.hasFunds(this.state().players[owner], cost);
  }

  canBuildAt(row: number, column: number, cardIndex: number): boolean {
    const state = this.state();
    const card = state.players.player.hand[cardIndex];
    const tile = state.grid[row]?.[column];
    return state.phase === 'player' && state.players.player.actionsRemaining > 0 && !!card && !!tile
      && this.canBuildTypeIn(state, tile, card.buildingType, 'player');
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
    if (tile.owner === 'cpu') return 'CPU:s område.';
    if (tile.zone === 'center_contested' && tile.owner === null && !this.isCenterUnlockedBy(state, tile, 'player')) {
      return 'Mittzonen är låst. Forska Gränsexpedition och bygg en Pionjärpost vid kanten.';
    }
    if (tile.zone === 'center_contested' && tile.owner === 'player') return 'Upplåst och säkrad av dig.';
    if (tile.owner === 'player') return 'Din planhalva.';
    return 'Ledig mark.';
  }

  buildAt(row: number, column: number, cardIndex: number): boolean {
    const state = this.state();
    const player = state.players.player;
    const card = player.hand[cardIndex];
    const tile = state.grid[row]?.[column];
    if (!card || !tile) return false;
    if (!this.canBuildAt(row, column, cardIndex)) return this.fail(this.buildFailure(state, tile, card.buildingType, 'player'));
    if (!this.buildFor(state, tile, card.buildingType, 'player')) return false;
    player.hand[cardIndex] = this.drawCard(player.techs);
    this.checkGoals(state, 'player');
    this.status.set(`Byggde ${DUEL_BUILDINGS[card.buildingType].name} på ruta ${row + 1}, ${column + 1}.`);
    this.publish(state);
    return true;
  }

  upgradeCostAt(row: number, column: number): ResourceAmounts {
    const building = this.state().grid[row]?.[column]?.building;
    if (!building) return {};
    return building.type === 'lighthouse'
      ? { wood: 18 * building.level, stone: 14 * building.level, coins: 10 * building.level }
      : { wood: 12 * building.level, stone: 8 * building.level };
  }

  canUpgradeAt(row: number, column: number): boolean {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const building = tile?.building;
    return state.phase === 'player' && state.players.player.actionsRemaining > 0 && tile?.owner === 'player' && !!building
      && building.level < (DUEL_BUILDINGS[building.type].maxLevel ?? 3)
      && this.hasFunds(state.players.player, this.upgradeCostAt(row, column));
  }

  upgradeAt(row: number, column: number): boolean {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const building = tile?.building;
    if (state.phase !== 'player' || state.players.player.actionsRemaining < 1) return this.fail('Inga handlingar kvar den här rundan.');
    if (!tile || !building || tile.owner !== 'player') return this.fail('Du kan bara uppgradera egna byggnader.');
    if (building.level >= (DUEL_BUILDINGS[building.type].maxLevel ?? 3)) return this.fail('Maxnivå uppnådd.');
    const cost = this.upgradeCostAt(row, column);
    if (!this.hasFunds(state.players.player, cost)) return this.fail(`Behöver ${this.formatCost(cost)} för att uppgradera.`);
    this.pay(state.players.player, cost);
    building.level += 1;
    state.players.player.actionsRemaining -= 1;
    this.checkGoals(state, 'player');
    this.status.set(`${DUEL_BUILDINGS[building.type].name} uppgraderades till nivå ${building.level}.`);
    this.publish(state);
    return true;
  }

  demolishAt(row: number, column: number): void {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    if (state.phase !== 'player' || state.players.player.actionsRemaining < 1) return void this.fail('Inga handlingar kvar den här rundan.');
    if (!tile?.building || tile.owner !== 'player' || tile.building.type === 'lighthouse') return;
    const type = tile.building.type;
    for (const [key, amount] of Object.entries(DUEL_BUILDINGS[type].cost) as [ResourceKey, number][]) {
      state.players.player.resources[key] += Math.floor(amount * 0.5);
    }
    tile.building = null;
    state.players.player.actionsRemaining -= 1;
    this.status.set(`${DUEL_BUILDINGS[type].name} revs.`);
    this.publish(state);
  }

  unlockTech(key: TechKey): boolean {
    const state = this.state();
    const player = state.players.player;
    if (state.phase !== 'player' || player.actionsRemaining < 1) return this.fail('Inga handlingar kvar den här rundan.');
    if (player.techs[key]) return false;
    const cost = DUEL_TECHS[key].cost;
    if (!this.hasFunds(player, cost)) return this.fail(`Otillräckliga resurser: ${this.formatCost(cost)}.`);
    this.pay(player, cost);
    player.techs[key] = true;
    player.actionsRemaining -= 1;
    if (key === 'border_expedition' && !player.hand.some((card) => card.buildingType === 'pioneer_post')) {
      player.hand[0] = { id: this.createId(), buildingType: 'pioneer_post' };
    }
    this.checkGoals(state, 'player');
    this.status.set(key === 'border_expedition' ? 'Gränsexpedition utforskad. Pionjärpost tillagd i handen.' : `${DUEL_TECHS[key].name} är nu utforskad.`);
    this.publish(state);
    return true;
  }

  fulfillShip(id: number): void {
    const state = this.state();
    const player = state.players.player;
    if (state.phase !== 'player' || player.actionsRemaining < 1) return void this.fail('Inga handlingar kvar den här rundan.');
    const index = player.ships.findIndex((ship) => ship.id === id);
    if (index < 0) return;
    const ship = player.ships[index];
    if (!this.hasFunds(player, ship.request)) return void this.fail(`Saknar varor till ${ship.name}.`);
    this.pay(player, ship.request);
    const hasHarbor = state.grid.flat().some((tile) => tile.owner === 'player' && tile.building?.type === 'harbor');
    for (const [key, amount] of Object.entries(ship.reward) as [ResourceKey, number][]) {
      player.resources[key] += Math.round(amount * (hasHarbor ? 1.3 : 1));
    }
    player.shipsFulfilled += 1;
    player.ships[index] = this.createShipOrder();
    player.actionsRemaining -= 1;
    this.status.set(`Leveransen till ${ship.name} är klar.`);
    this.publish(state);
  }

  redrawHand(): void {
    const state = this.state();
    if (state.phase !== 'player' || state.players.player.actionsRemaining < 1) return void this.fail('Handbyte är bara tillgängligt under din tur.');
    const player = state.players.player;
    if (player.handRedrawUsed) return void this.fail('Du har redan bytt hand den här rundan.');
    if (!this.hasFunds(player, { coins: 5 })) return void this.fail('Du behöver 5 Mynt för att byta hand.');
    player.resources.coins -= 5;
    player.hand = Array.from({ length: HAND_SIZE }, () => this.drawCard(player.techs));
    player.handRedrawUsed = true;
    this.status.set('Du drog en ny hand med fem spelkort.');
    this.publish(state);
  }

  endTurn(): void {
    const state = this.state();
    if (state.phase !== 'player' || state.winner) return;
    state.phase = 'cpu';
    this.collectProduction(state, 'player');
    this.checkGoals(state, 'player');
    if (!state.winner) {
      state.players.cpu.actionsRemaining = 3;
      for (let action = 0; action < 3 && state.players.cpu.actionsRemaining > 0; action += 1) {
        if (!this.takeCpuAction(state)) state.players.cpu.actionsRemaining = 0;
        this.checkGoals(state, 'cpu');
        if (state.winner) break;
      }
      this.collectProduction(state, 'cpu');
      this.checkGoals(state, 'cpu');
    }
    if (!state.winner) {
      state.cycleStep = (state.cycleStep % 6 + 1) as DuelCycleStep;
      if (state.cycleStep === 1) state.turnNumber += 1;
      state.players.player.actionsRemaining = 3;
      state.players.cpu.actionsRemaining = 3;
      state.players.player.handRedrawUsed = false;
      state.players.cpu.handRedrawUsed = false;
      state.phase = 'player';
      this.status.set(state.cycleStep === 5 ? 'Natten faller. Skydda utposterna och säkra proviant.' : `CPU:s tur klar. ${DUEL_CYCLE_LABELS[state.cycleStep - 1]} börjar.`);
    } else {
      state.phase = 'ended';
      this.status.set(state.winner === 'player' ? 'Du vann expeditionen!' : 'CPU slutförde expeditionen först.');
    }
    state.lastMove = this.status();
    this.publish(state);
  }

  startNewMatch(): void {
    this.state.set(this.createFreshState());
    this.status.set('Ny expedition. Din tur, 3 handlingar tillgängliga.');
    this.persist();
  }

  private loadState(): DuelGameState {
    try {
      const saved = localStorage.getItem(DUEL_SAVE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as DuelGameState;
        if (parsed.grid?.length === GRID_SIZE && parsed.players?.player?.hand?.length && parsed.players?.cpu) return parsed;
      }
    } catch {
      // A damaged or unavailable save starts a fresh match.
    }
    return this.createFreshState();
  }

  private createFreshState(): DuelGameState {
    return {
      cycleStep: 1, turnNumber: 1, phase: 'player', winner: null,
      players: { player: this.createPlayer(), cpu: this.createPlayer() },
      grid: this.generateGrid(), lastMove: 'Expeditionen har börjat.',
    };
  }

  private createPlayer(): DuelPlayer {
    const techs = {};
    return {
      resources: { ...STARTING_RESOURCES }, techs,
      hand: Array.from({ length: HAND_SIZE }, () => this.drawCard(techs)),
      ships: [this.createShipOrder(), this.createShipOrder()], shipsFulfilled: 0,
      goalIndex: 0, actionsRemaining: 3, handRedrawUsed: false,
    };
  }

  private generateGrid(): DuelTile[][] {
    const grid = Array.from({ length: GRID_SIZE }, (_, row) => Array.from({ length: GRID_SIZE }, (_, column) => {
      const zone = column < 4 ? 'player_half' : column > 5 ? 'cpu_half' : 'center_contested';
      const terrain = column === 4 || column === 5
        ? row === 0 || row === GRID_SIZE - 1 ? 'coast' : (['iron_vein', 'fertile', 'mountain', 'fertile', 'iron_vein', 'meadow', 'fertile', 'iron_vein'] as TerrainKey[])[(row + column) % 8]
        : this.randomTerrain();
      return {
        row, column, zone, terrain,
        isBorderEdge: column === 3 || column === 6,
        owner: zone === 'player_half' ? 'player' : zone === 'cpu_half' ? 'cpu' : null,
        building: row === 5 && (column === 1 || column === 8) ? { type: 'lighthouse', level: 1 } : null,
      } as DuelTile;
    }));
    for (let row = 0; row < GRID_SIZE; row += 1) {
      for (let column = 0; column < 5; column += 1) grid[row][GRID_SIZE - 1 - column].terrain = grid[row][column].terrain;
    }
    return grid;
  }

  private randomTerrain(): TerrainKey {
    const roll = Math.random();
    if (roll < 0.22) return 'forest';
    if (roll < 0.43) return 'fertile';
    if (roll < 0.64) return 'meadow';
    if (roll < 0.82) return 'mountain';
    if (roll < 0.94) return 'coast';
    return 'iron_vein';
  }

  private drawCard(techs: Partial<Record<TechKey, boolean>>): GameCard {
    const pool: BuildingType[] = ['woodcutter', 'quarry', 'wheat_farm', 'windmill', 'bakery', 'harbor'];
    if (techs.iron_smelting) pool.push('iron_mine', 'smithy');
    if (techs.archiving) pool.push('library');
    if (techs.crystal_optics) pool.push('alchemy_tower');
    if (techs.border_expedition) pool.push('pioneer_post');
    return { id: this.createId(), buildingType: pool[Math.floor(Math.random() * pool.length)] };
  }

  private createShipOrder(): ShipOrder {
    const order = DUEL_SHIP_ORDERS[Math.floor(Math.random() * DUEL_SHIP_ORDERS.length)];
    return { ...order, request: { ...order.request }, reward: { ...order.reward }, id: Math.floor(Math.random() * 1_000_000_000), secondsLeft: 0 };
  }

  private createId(): string { return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

  private canBuildTypeIn(state: DuelGameState, tile: DuelTile, type: BuildingType, owner: DuelPlayerId): boolean {
    const player = state.players[owner];
    const definition = DUEL_BUILDINGS[type];
    if (state.phase === 'ended' || tile.building || player.actionsRemaining < 1) return false;
    if (owner === 'player' && state.phase !== 'player') return false;
    if (tile.owner !== owner && !(tile.owner === null && tile.zone === 'center_contested' && this.isCenterUnlockedBy(state, tile, owner))) return false;
    if (type === 'pioneer_post') {
      if (!tile.isBorderEdge || tile.column !== (owner === 'player' ? 3 : 6) || !player.techs.border_expedition) return false;
    } else {
      if (!definition.terrains.includes(tile.terrain)) return false;
      if (tile.zone === 'player_half' && owner !== 'player') return false;
      if (tile.zone === 'cpu_half' && owner !== 'cpu') return false;
      if (tile.zone === 'center_contested' && !this.isCenterUnlockedBy(state, tile, owner)) return false;
    }
    if (definition.requiresTech && !player.techs[definition.requiresTech]) return false;
    return this.hasFunds(player, definition.cost);
  }

  private isCenterUnlockedBy(state: DuelGameState, tile: DuelTile, owner: DuelPlayerId): boolean {
    const edgeColumn = owner === 'player' ? 3 : 6;
    const nearColumn = owner === 'player' ? 4 : 5;
    const farColumn = owner === 'player' ? 5 : 4;
    return state.grid.some((row) => {
      const post = row[edgeColumn];
      return post?.owner === owner && post.building?.type === 'pioneer_post'
        && Math.abs(post.row - tile.row) <= 1
        && (tile.column === nearColumn || (post.building.level >= 2 && tile.column === farColumn));
    });
  }

  private buildFor(state: DuelGameState, tile: DuelTile, type: BuildingType, owner: DuelPlayerId): boolean {
    if (!this.canBuildTypeIn(state, tile, type, owner)) return false;
    const player = state.players[owner];
    this.pay(player, DUEL_BUILDINGS[type].cost);
    tile.building = { type, level: 1 };
    if (tile.zone === 'center_contested') tile.owner = owner;
    player.actionsRemaining -= 1;
    return true;
  }

  private buildFailure(state: DuelGameState, tile: DuelTile, type: BuildingType, owner: DuelPlayerId): string {
    const definition = DUEL_BUILDINGS[type];
    if (tile.building) return 'Rutan är redan bebyggd.';
    if (tile.owner && tile.owner !== owner) return 'Rutan tillhör motståndaren.';
    if (tile.zone === 'center_contested' && !this.isCenterUnlockedBy(state, tile, owner)) return this.accessMessage(tile.row, tile.column);
    if (type === 'pioneer_post' && (!tile.isBorderEdge || tile.column !== (owner === 'player' ? 3 : 6))) return 'Pionjärpost kan bara byggas längs din kant mot mitten.';
    if (definition.requiresTech && !state.players[owner].techs[definition.requiresTech]) return `Forskning krävs för ${definition.name}.`;
    if (type !== 'pioneer_post' && !definition.terrains.includes(tile.terrain)) return `${definition.name} kan inte byggas på ${TERRAINS[tile.terrain].name.toLowerCase()}.`;
    return `Otillräckliga resurser: ${this.formatCost(definition.cost)}.`;
  }

  private collectProduction(state: DuelGameState, owner: DuelPlayerId): void {
    const player = state.players[owner];
    const night = state.cycleStep >= 5;
    let supplied = true;
    if (night) {
      supplied = this.hasFunds(player, { bread: 1, wood: 1 });
      if (supplied) this.pay(player, { bread: 1, wood: 1 });
    }
    for (const tile of state.grid.flat()) {
      const building = tile.building;
      if (!building || tile.owner !== owner) continue;
      const protectedAtNight = this.isProtected(state, tile, owner);
      if (night && (!protectedAtNight || !supplied)) continue;
      const definition = DUEL_BUILDINGS[building.type];
      const levelMultiplier = 1 + (building.level - 1) * 0.35;
      const focusMultiplier = night && ['library', 'smithy', 'bakery'].includes(building.type) ? 1.25 : 1;
      const consumption = this.scale(definition.consumes ?? {}, levelMultiplier);
      if (!this.hasFunds(player, consumption)) continue;
      this.pay(player, consumption);
      for (const [key, amount] of Object.entries(definition.produces ?? {}) as [ResourceKey, number][]) {
        player.resources[key] += amount * levelMultiplier * focusMultiplier;
      }
    }
  }

  private isProtected(state: DuelGameState, tile: DuelTile, owner: DuelPlayerId): boolean {
    const lighthouse = state.grid.flat().find((candidate) => candidate.owner === owner && candidate.building?.type === 'lighthouse');
    if (lighthouse?.building) {
      const radius = Math.min(4, lighthouse.building.level);
      if (Math.abs(lighthouse.row - tile.row) <= radius && Math.abs(lighthouse.column - tile.column) <= radius) return true;
    }
    return state.grid.flat().some((source) => source.owner === owner
      && ['pioneer_post', 'alchemy_tower'].includes(source.building?.type ?? '')
      && Math.abs(source.row - tile.row) <= 1 && Math.abs(source.column - tile.column) <= 1);
  }

  private takeCpuAction(state: DuelGameState): boolean {
    const cpu = state.players.cpu;
    const hasBuilding = (type: BuildingType) => state.grid.flat().some((tile) => tile.owner === 'cpu' && tile.building?.type === type);
    const findSite = (type: BuildingType) => state.grid.flat().find((tile) => this.canBuildTypeIn(state, tile, type, 'cpu'));
    if (!hasBuilding('woodcutter')) {
      const site = findSite('woodcutter');
      if (site && this.buildFor(state, site, 'woodcutter', 'cpu')) return true;
    }
    if (!hasBuilding('quarry')) {
      const site = findSite('quarry');
      if (site && this.buildFor(state, site, 'quarry', 'cpu')) return true;
    }
    if (!cpu.techs.border_expedition && this.hasFunds(cpu, DUEL_TECHS.border_expedition.cost)) {
      this.pay(cpu, DUEL_TECHS.border_expedition.cost);
      cpu.techs.border_expedition = true;
      cpu.hand[0] = { id: this.createId(), buildingType: 'pioneer_post' };
      cpu.actionsRemaining -= 1;
      return true;
    }
    if (cpu.techs.border_expedition && !hasBuilding('pioneer_post')) {
      const site = [4, 5, 3, 6].map((row) => state.grid[row][6]).find((tile) => this.canBuildTypeIn(state, tile, 'pioneer_post', 'cpu'));
      if (site && this.buildFor(state, site, 'pioneer_post', 'cpu')) return true;
    }
    const post = state.grid.flat().find((tile) => tile.owner === 'cpu' && tile.building?.type === 'pioneer_post');
    if (post?.building && post.building.level < 2 && this.hasFunds(cpu, { wood: 12, stone: 8 })) {
      this.pay(cpu, { wood: 12, stone: 8 });
      post.building.level += 1;
      cpu.actionsRemaining -= 1;
      return true;
    }
    for (const type of ['wheat_farm', 'woodcutter', 'quarry', 'windmill', 'bakery', 'harbor'] as BuildingType[]) {
      const site = findSite(type);
      if (site && this.buildFor(state, site, type, 'cpu')) return true;
    }
    return false;
  }

  private checkGoals(state: DuelGameState, owner: DuelPlayerId): void {
    const player = state.players[owner];
    const owned = state.grid.flat().filter((tile) => tile.owner === owner);
    const centerCount = owned.filter((tile) => tile.zone === 'center_contested').length;
    const hasBuilding = (type: BuildingType) => owned.some((tile) => tile.building?.type === type);
    const goalsMet = [
      owned.filter((tile) => tile.building && tile.building.type !== 'lighthouse').length >= 2,
      !!player.techs.border_expedition && hasBuilding('pioneer_post'),
      centerCount >= 3,
      owned.some((tile) => tile.building?.type === 'pioneer_post' && tile.building.level >= 2),
      centerCount >= 8,
    ];
    while (goalsMet[player.goalIndex]) {
      player.goalIndex += 1;
      player.resources.coins += 20;
      if (player.goalIndex >= DUEL_GOALS.length) {
        state.winner = owner;
        state.phase = 'ended';
        break;
      }
    }
  }

  private hasFunds(player: DuelPlayer, cost: ResourceAmounts): boolean {
    return (Object.entries(cost) as [ResourceKey, number][]).every(([key, amount]) => player.resources[key] >= amount);
  }

  private pay(player: DuelPlayer, cost: ResourceAmounts): void {
    for (const [key, amount] of Object.entries(cost) as [ResourceKey, number][]) player.resources[key] = Math.max(0, player.resources[key] - amount);
  }

  private scale(amounts: ResourceAmounts, multiplier: number): ResourceAmounts {
    return Object.fromEntries((Object.entries(amounts) as [ResourceKey, number][]).map(([key, amount]) => [key, amount * multiplier])) as ResourceAmounts;
  }

  private fail(message: string): false { this.status.set(message); return false; }

  private publish(state: DuelGameState): void {
    this.state.set({
      ...state,
      players: {
        player: { ...state.players.player, resources: { ...state.players.player.resources }, hand: state.players.player.hand.slice(), ships: state.players.player.ships.slice(), techs: { ...state.players.player.techs } },
        cpu: { ...state.players.cpu, resources: { ...state.players.cpu.resources }, hand: state.players.cpu.hand.slice(), ships: state.players.cpu.ships.slice(), techs: { ...state.players.cpu.techs } },
      },
      grid: state.grid.map((row) => row.map((tile) => ({ ...tile, building: tile.building ? { ...tile.building } : null }))),
    });
    this.persist();
  }

  private persist(): void {
    try { localStorage.setItem(DUEL_SAVE_KEY, JSON.stringify(this.state())); }
    catch { this.status.set('Spelet kunde inte sparas i webbläsaren.'); }
  }
}