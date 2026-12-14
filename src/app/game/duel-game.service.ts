import { Injectable, signal } from '@angular/core';
import { RESOURCES, TERRAINS } from './game-data';
import { DUEL_BUILDINGS, DUEL_CYCLE_LABELS, DUEL_GOALS, DUEL_SAVE_KEY, DUEL_SHIP_ORDERS, DUEL_TECHS, LIGHTHOUSE_UPGRADE_TECHS } from './duel-data';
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
    if (tile.owner === 'cpu') return 'CPU:s byggnad.';
    if (tile.terrain === 'canal') {
      if (tile.owner === 'player') return 'Din kanalbro över till andra sidan.';
      return 'Vattenkanal mellan halvorna. Forska Brobygge och bygg en bro från strandkanten.';
    }
    if (tile.building && tile.owner === 'player') return 'Din byggnad.';
    if (!this.isAdjacentToBuilt(state, row, column, 'player')) {
      return 'Måste ansluta rakt (upp, ner, vänster, höger) till fyrtorn, stuga eller din byggnad.';
    }
    return tile.zone === 'cpu_half' ? 'Ledig mark på andra sidan kanalen.' : 'Ledig byggmark.';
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

  requiredTechForUpgradeAt(row: number, column: number): TechKey | null {
    const building = this.state().grid[row]?.[column]?.building;
    if (!building || building.type !== 'lighthouse') return null;
    return LIGHTHOUSE_UPGRADE_TECHS[building.level + 1] ?? null;
  }

  canUpgradeAt(row: number, column: number): boolean {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const building = tile?.building;
    if (state.phase !== 'player' || state.players.player.actionsRemaining < 1 || tile?.owner !== 'player' || !building) return false;
    if (building.level >= (DUEL_BUILDINGS[building.type].maxLevel ?? 3)) return false;
    const reqTech = this.requiredTechForUpgradeAt(row, column);
    if (reqTech && !state.players.player.techs[reqTech]) return false;
    return this.hasFunds(state.players.player, this.upgradeCostAt(row, column));
  }

  upgradeAt(row: number, column: number): boolean {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const building = tile?.building;
    if (state.phase !== 'player' || state.players.player.actionsRemaining < 1) return this.fail('Inga handlingar kvar den här rundan.');
    if (!tile || !building || tile.owner !== 'player') return this.fail('Du kan bara uppgradera egna byggnader.');
    if (building.level >= (DUEL_BUILDINGS[building.type].maxLevel ?? 3)) return this.fail('Maxnivå uppnådd.');
    const reqTech = this.requiredTechForUpgradeAt(row, column);
    if (reqTech && !state.players.player.techs[reqTech]) {
      return this.fail(`Forska ${DUEL_TECHS[reqTech].name} innan du uppgraderar fyrtornet till nivå ${building.level + 1}.`);
    }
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
    if (!tile?.building || tile.owner !== 'player' || tile.building.type === 'lighthouse' || tile.building.type === 'cottage') return;
    const type = tile.building.type;
    for (const [key, amount] of Object.entries(DUEL_BUILDINGS[type].cost) as [ResourceKey, number][]) {
      state.players.player.resources[key] += Math.floor(amount * 0.5);
    }
    if (type === 'bridge') {
      for (const col of [4, 5]) {
        const spanTile = state.grid[row]?.[col];
        if (spanTile?.building?.type === 'bridge' && spanTile.owner === 'player') {
          spanTile.building = null;
          spanTile.owner = null;
        }
      }
    } else {
      tile.building = null;
      tile.owner = null;
    }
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
    if (key === 'border_expedition' && !player.hand.some((card) => card.buildingType === 'bridge')) {
      player.hand[0] = { id: this.createId(), buildingType: 'bridge' };
    }
    this.checkGoals(state, 'player');
    this.status.set(key === 'border_expedition' ? 'Brobygge utforskad. Kanalbro tillagd i handen.' : `${DUEL_TECHS[key].name} är nu utforskad.`);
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
    const navBonus = player.techs.coastal_navigation ? 1.2 : 1;
    for (const [key, amount] of Object.entries(ship.reward) as [ResourceKey, number][]) {
      player.resources[key] += Math.round(amount * (hasHarbor ? 1.3 : 1) * navBonus);
    }
    player.shipsFulfilled += 1;
    player.ships[index] = this.createShipOrder();
    player.actionsRemaining -= 1;
    this.status.set(`Leveransen till ${ship.name} är klar.`);
    this.publish(state);
  }

  endTurn(discardIndices: number[] = []): boolean {
    const state = this.state();
    if (state.phase !== 'player' || state.winner) return false;
    const player = state.players.player;
    const uniqueIndices = Array.from(new Set(discardIndices)).filter(
      (index) => Number.isInteger(index) && index >= 0 && index < player.hand.length,
    );
    if (uniqueIndices.length > 2) return this.fail('Du kan slänga högst två kort per runda.');
    if (uniqueIndices.length > 0) {
      const discardSet = new Set(uniqueIndices);
      player.hand = player.hand.filter((_, index) => !discardSet.has(index));
    }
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
      while (player.hand.length < HAND_SIZE) player.hand.push(this.drawCard(player.techs));
      while (state.players.cpu.hand.length < HAND_SIZE) state.players.cpu.hand.push(this.drawCard(state.players.cpu.techs));
      player.actionsRemaining = 3;
      state.players.cpu.actionsRemaining = 3;
      state.phase = 'player';
      const drawNote = uniqueIndices.length > 0 ? ` ${uniqueIndices.length} nya kort dragna.` : '';
      this.status.set(
        state.cycleStep === 5
          ? `Natten faller. Stugans ljus tänds — skydda byggnader och säkra proviant.${drawNote}`
          : `CPU:s tur klar. ${DUEL_CYCLE_LABELS[state.cycleStep - 1]} börjar.${drawNote}`,
      );
    } else {
      state.phase = 'ended';
      this.status.set(state.winner === 'player' ? 'Du vann expeditionen!' : 'CPU slutförde expeditionen först.');
    }
    state.lastMove = this.status();
    this.publish(state);
    return true;
  }

  startNewMatch(): void {
    this.state.set(this.createFreshState());
    this.status.set('Ny expedition. Bygg vidare från ditt fyrtorn och din stuga.');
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
      goalIndex: 0, actionsRemaining: 3,
    };
  }

  private generateGrid(): DuelTile[][] {
    const grid = Array.from({ length: GRID_SIZE }, (_, row) => Array.from({ length: GRID_SIZE }, (_, column) => {
      const zone = column < 4 ? 'player_half' : column > 5 ? 'cpu_half' : 'canal';
      const terrain: TerrainKey = zone === 'canal' ? 'canal' : this.randomTerrain();
      return {
        row, column, zone, terrain,
        isBorderEdge: column === 3 || column === 6,
        owner: null,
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
    if (techs.border_expedition) pool.push('bridge');
    return { id: this.createId(), buildingType: pool[Math.floor(Math.random() * pool.length)] };
  }

  private createShipOrder(): ShipOrder {
    const order = DUEL_SHIP_ORDERS[Math.floor(Math.random() * DUEL_SHIP_ORDERS.length)];
    return { ...order, request: { ...order.request }, reward: { ...order.reward }, id: Math.floor(Math.random() * 1_000_000_000), secondsLeft: 0 };
  }

  private createId(): string { return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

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

  private canBuildTypeIn(state: DuelGameState, tile: DuelTile, type: BuildingType, owner: DuelPlayerId): boolean {
    const player = state.players[owner];
    const definition = DUEL_BUILDINGS[type];
    if (state.phase === 'ended' || tile.building || player.actionsRemaining < 1) return false;
    if (owner === 'player' && state.phase !== 'player') return false;
    if (definition.requiresTech && !player.techs[definition.requiresTech]) return false;
    if (type === 'bridge') {
      if (tile.terrain !== 'canal') return false;
      if (!this.hasBuiltBuilding(state, owner, 'smithy')) return false;
      const west = state.grid[tile.row]?.[4];
      const east = state.grid[tile.row]?.[5];
      if (!west || !east || west.building || east.building) return false;
      const touchesNetwork = this.isAdjacentToBuilt(state, tile.row, 4, owner)
        || this.isAdjacentToBuilt(state, tile.row, 5, owner);
      return touchesNetwork && this.hasFunds(player, definition.cost);
    }
    if (tile.terrain === 'canal') return false;
    if (!definition.terrains.includes(tile.terrain)) return false;
    if (!this.isAdjacentToBuilt(state, tile.row, tile.column, owner)) return false;
    return this.hasFunds(player, definition.cost);
  }

  private buildFor(state: DuelGameState, tile: DuelTile, type: BuildingType, owner: DuelPlayerId): boolean {
    if (!this.canBuildTypeIn(state, tile, type, owner)) return false;
    const player = state.players[owner];
    this.pay(player, DUEL_BUILDINGS[type].cost);
    if (type === 'bridge') {
      for (const col of [4, 5]) {
        const spanTile = state.grid[tile.row][col];
        spanTile.building = { type: 'bridge', level: 1 };
        spanTile.owner = owner;
      }
    } else {
      tile.building = { type, level: 1 };
      tile.owner = owner;
    }
    player.actionsRemaining -= 1;
    return true;
  }

  private buildFailure(state: DuelGameState, tile: DuelTile, type: BuildingType, owner: DuelPlayerId): string {
    const definition = DUEL_BUILDINGS[type];
    if (tile.building) return 'Rutan är redan bebyggd.';
    if (definition.requiresTech && !state.players[owner].techs[definition.requiresTech]) return `Forskning krävs för ${definition.name}.`;
    if (type === 'bridge') {
      if (tile.terrain !== 'canal') return 'Kanalbro kan bara byggas över vattenkanalen.';
      if (!this.hasBuiltBuilding(state, owner, 'smithy')) return 'Du måste först bygga en Smedja innan du kan bygga en Kanalbro.';
      const west = state.grid[tile.row]?.[4];
      const east = state.grid[tile.row]?.[5];
      if (west?.building || east?.building) return 'Kanalen är redan upptagen på den raden.';
      return 'Du måste först ha en ansluten byggnad vid kanalens strandkant.';
    }
    if (tile.terrain === 'canal') return 'Vattenkanalen kräver en Kanalbro för att korsa.';
    if (!definition.terrains.includes(tile.terrain)) return `${definition.name} kan inte byggas på ${TERRAINS[tile.terrain].name.toLowerCase()}.`;
    if (!this.isAdjacentToBuilt(state, tile.row, tile.column, owner)) {
      return 'Byggnaden måste ansluta rakt (upp, ner, vänster, höger) till fyrtorn, stuga eller dina byggnader.';
    }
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
      if (building.type === 'bridge' && tile.column === 5) continue;
      const protectedAtNight = this.isProtected(state, tile, owner);
      if (night && (!protectedAtNight || !supplied)) continue;
      const definition = DUEL_BUILDINGS[building.type];
      const levelMultiplier = 1 + (building.level - 1) * 0.35;
      const focusMultiplier = night && ['library', 'smithy', 'bakery', 'cottage'].includes(building.type) ? 1.25 : 1;
      const veinMultiplier = player.techs.deep_veins && ['quarry', 'iron_mine'].includes(building.type) ? 1.35 : 1;
      const consumption = this.scale(definition.consumes ?? {}, levelMultiplier);
      if (!this.hasFunds(player, consumption)) continue;
      this.pay(player, consumption);
      for (const [key, amount] of Object.entries(definition.produces ?? {}) as [ResourceKey, number][]) {
        player.resources[key] += amount * levelMultiplier * focusMultiplier * veinMultiplier;
      }
    }
  }

  private isProtected(state: DuelGameState, tile: DuelTile, owner: DuelPlayerId): boolean {
    const lighthouse = state.grid.flat().find((candidate) => candidate.owner === owner && candidate.building?.type === 'lighthouse');
    if (lighthouse?.building) {
      const bonusRadius = state.players[owner].techs.oil_lamps ? 1 : 0;
      const radius = Math.min(5, lighthouse.building.level + bonusRadius);
      if (Math.abs(lighthouse.row - tile.row) <= radius && Math.abs(lighthouse.column - tile.column) <= radius) return true;
    }
    return state.grid.flat().some((source) => source.owner === owner
      && source.building?.type === 'alchemy_tower'
      && Math.abs(source.row - tile.row) <= 1 && Math.abs(source.column - tile.column) <= 1);
  }

  private takeCpuAction(state: DuelGameState): boolean {
    const cpu = state.players.cpu;
    const hasBuilding = (type: BuildingType) => this.hasBuiltBuilding(state, 'cpu', type);
    const findSite = (type: BuildingType, preferLeft = false) => {
      const sites = state.grid.flat().filter((tile) => this.canBuildTypeIn(state, tile, type, 'cpu'));
      if (!sites.length) return undefined;
      return preferLeft ? sites.sort((a, b) => a.column - b.column)[0] : sites[0];
    };
    const tryResearch = (key: TechKey) => {
      if (cpu.techs[key] || !this.hasFunds(cpu, DUEL_TECHS[key].cost)) return false;
      this.pay(cpu, DUEL_TECHS[key].cost);
      cpu.techs[key] = true;
      if (key === 'border_expedition' && !cpu.hand.some((card) => card.buildingType === 'bridge')) {
        cpu.hand[0] = { id: this.createId(), buildingType: 'bridge' };
      }
      cpu.actionsRemaining -= 1;
      return true;
    };

    const lighthouse = state.grid.flat().find((tile) => tile.owner === 'cpu' && tile.building?.type === 'lighthouse');
    if (lighthouse?.building && lighthouse.building.level < 6) {
      const nextLevel = lighthouse.building.level + 1;
      const reqTech = LIGHTHOUSE_UPGRADE_TECHS[nextLevel];
      if (reqTech && !cpu.techs[reqTech] && tryResearch(reqTech)) return true;
      if (!reqTech || cpu.techs[reqTech]) {
        const cost = { wood: 18 * lighthouse.building.level, stone: 14 * lighthouse.building.level, coins: 10 * lighthouse.building.level };
        if (this.hasFunds(cpu, cost)) {
          this.pay(cpu, cost);
          lighthouse.building.level += 1;
          cpu.actionsRemaining -= 1;
          return true;
        }
      }
    }

    if (!hasBuilding('woodcutter')) {
      const site = findSite('woodcutter', true);
      if (site && this.buildFor(state, site, 'woodcutter', 'cpu')) return true;
    }
    if (!hasBuilding('quarry')) {
      const site = findSite('quarry', true);
      if (site && this.buildFor(state, site, 'quarry', 'cpu')) return true;
    }
    if (cpu.techs.iron_smelting && !hasBuilding('smithy')) {
      const site = findSite('smithy', true);
      if (site && this.buildFor(state, site, 'smithy', 'cpu')) return true;
    }
    if (hasBuilding('smithy') && tryResearch('border_expedition')) return true;
    if (cpu.techs.border_expedition && hasBuilding('smithy') && !hasBuilding('bridge')) {
      const bridgeSite = [5, 4, 6, 3, 7, 2, 8, 1, 9, 0]
        .map((row) => state.grid[row][5])
        .find((tile) => this.canBuildTypeIn(state, tile, 'bridge', 'cpu'));
      if (bridgeSite && this.buildFor(state, bridgeSite, 'bridge', 'cpu')) return true;
    }
    const preferCross = hasBuilding('bridge');
    for (const type of ['library', 'iron_mine', 'wheat_farm', 'woodcutter', 'quarry', 'windmill', 'bakery', 'harbor'] as BuildingType[]) {
      const site = findSite(type, preferCross || !hasBuilding('bridge'));
      if (site && this.buildFor(state, site, type, 'cpu')) return true;
    }
    for (const tech of ['beacon_masonry', 'iron_smelting', 'archiving', 'oil_lamps', 'grand_beacon', 'deep_veins', 'coastal_navigation'] as TechKey[]) {
      if (tryResearch(tech)) return true;
    }
    return false;
  }

  private checkGoals(state: DuelGameState, owner: DuelPlayerId): void {
    const player = state.players[owner];
    const owned = state.grid.flat().filter((tile) => tile.owner === owner && !!tile.building);
    const lighthouseLevel = owned.find((tile) => tile.building?.type === 'lighthouse')?.building?.level ?? 1;
    const goalsMet = [
      lighthouseLevel >= 2,
      lighthouseLevel >= 3,
      lighthouseLevel >= 4,
      lighthouseLevel >= 5,
      lighthouseLevel >= 6,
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