import { Injectable, signal } from '@angular/core';
import { BUILDINGS, CENTER_INDEX, DAY_DURATION_SECONDS, GOALS, GRID_SIZE, RESOURCES, SAVE_KEY, TECHS, TERRAINS, WEATHERS } from './game-data';
import { BuildingType, GameCard, GameState, IslandTile, PlacementBonusEffect, PlacementEffectSummary, PlacementResourceRate, ResourceAmounts, ResourceKey, ShipOrder, TechKey, TerrainKey } from './game.models';

const HAND_SIZE = 5;
type ShipTemplate = Pick<ShipOrder, 'name' | 'request' | 'reward'>;

@Injectable({ providedIn: 'root' })
export class GameService {
  readonly state = signal<GameState>(this.loadState());
  readonly status = signal('Välj ett spelkort och placera det på en passande ruta.');

  get weather() {
    return WEATHERS[this.state().weatherIndex] ?? WEATHERS[0];
  }

  get currentGoal() {
    return GOALS[this.state().goalIndex] ?? null;
  }

  get lighthouseLevel(): number {
    return this.state().grid[CENTER_INDEX][CENTER_INDEX].building?.level ?? 1;
  }

  formatTime(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
    const seconds = Math.floor(totalSeconds % 60).toString().padStart(2, '0');
    return `${minutes}:${seconds}`;
  }

  formatCost(cost: ResourceAmounts): string {
    const entries = Object.entries(cost) as [ResourceKey, number][];
    return entries.length ? entries.map(([key, amount]) => `${amount} ${RESOURCES[key].name}`).join(' · ') : 'Gratis';
  }

  canAfford(cost: ResourceAmounts): boolean {
    const resources = this.state().resources;
    return (Object.entries(cost) as [ResourceKey, number][]).every(([key, amount]) => resources[key] >= amount);
  }

  canBuildAt(row: number, column: number, cardIndex: number): boolean {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const card = state.hand[cardIndex];
    if (!tile || !card || tile.building) return false;
    const definition = BUILDINGS[card.buildingType];
    return definition.terrains.includes(tile.terrain)
      && (!definition.requiresTech || !!state.techs[definition.requiresTech])
      && this.hasFunds(state, definition.cost);
  }

  building(type: BuildingType) {
    return BUILDINGS[type];
  }

  terrain(key: TerrainKey) {
    return TERRAINS[key];
  }

  describePlacementEffect(row: number, column: number, type: BuildingType, level = 1): PlacementEffectSummary {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const definition = BUILDINGS[type];
    const weather = WEATHERS[state.weatherIndex] ?? WEATHERS[0];
    const lighthouseLevel = state.grid[CENTER_INDEX][CENTER_INDEX].building?.level ?? 1;
    const stormPenalty = weather.id === 'storm' && lighthouseLevel < weather.lighthouseRequired ? 0.72 : 1;
    const worldMultiplier = weather.productionMultiplier * stormPenalty * (1 + state.stars * 0.06);
    const levelMultiplier = 1 + (level - 1) * 0.35;

    let extraMultiplier = 1;
    const bonuses: PlacementBonusEffect[] = [];
    const synergyTiles: { row: number; column: number }[] = [];
    const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]];

    if (state.techs.deep_veins && ['quarry', 'iron_mine'].includes(type)) {
      extraMultiplier *= 1.35;
    }
    if (state.techs.archiving && type === 'library') {
      extraMultiplier *= 1.2;
    }
    if (type === 'iron_mine' && tile?.terrain === 'iron_vein') {
      extraMultiplier *= definition.veinMultiplier ?? 1;
      bonuses.push({ label: 'Järnåder ×1.75', tone: 'vein' });
    }
    if (type === 'quarry' && tile?.terrain === 'iron_vein') {
      bonuses.push({ label: 'Järnåder-bonus', tone: 'vein' });
    }
    if (type === 'wheat_farm' || type === 'bakery') {
      const windmillNeighbors = neighbors
        .map(([dr, dc]) => state.grid[row + dr]?.[column + dc])
        .filter((neighbor): neighbor is IslandTile => !!neighbor && neighbor.building?.type === 'windmill');
      if (windmillNeighbors.length > 0) {
        extraMultiplier *= 1.25;
        bonuses.push({ label: 'Kvarnbonus +25%', tone: 'synergy' });
        windmillNeighbors.forEach((n) => synergyTiles.push({ row: n.row, column: n.column }));
      }
    }
    if (type === 'windmill') {
      const boostedNeighbors = neighbors
        .map(([dr, dc]) => state.grid[row + dr]?.[column + dc])
        .filter((neighbor): neighbor is IslandTile => !!neighbor && (neighbor.building?.type === 'wheat_farm' || neighbor.building?.type === 'bakery'));
      if (boostedNeighbors.length > 0) {
        bonuses.push({ label: `+25% på ${boostedNeighbors.length} granne${boostedNeighbors.length > 1 ? 'r' : ''}`, tone: 'synergy' });
        boostedNeighbors.forEach((n) => synergyTiles.push({ row: n.row, column: n.column }));
      } else {
        bonuses.push({ label: '+25% till åker & bageri intill', tone: 'synergy' });
      }
    }
    if (type === 'harbor') {
      bonuses.push({ label: '+30% skeppshandel', tone: 'trade' });
    }

    const totalProduces: Partial<Record<ResourceKey, number>> = {};
    const totalMult = levelMultiplier * worldMultiplier * extraMultiplier;
    for (const [key, amount] of Object.entries(definition.produces ?? {}) as [ResourceKey, number][]) {
      totalProduces[key] = (totalProduces[key] ?? 0) + amount * totalMult;
    }
    if (type === 'quarry' && tile?.terrain === 'iron_vein') {
      for (const [key, amount] of Object.entries(definition.veinBonus ?? {}) as [ResourceKey, number][]) {
        totalProduces[key] = (totalProduces[key] ?? 0) + amount * totalMult;
      }
    }

    const produces: PlacementResourceRate[] = (Object.entries(totalProduces) as [ResourceKey, number][]).map(([key, rate]) => ({
      key,
      name: RESOURCES[key].name,
      color: RESOURCES[key].color,
      rate,
    }));

    const consumes: PlacementResourceRate[] = (Object.entries(definition.consumes ?? {}) as [ResourceKey, number][]).map(([key, amount]) => ({
      key,
      name: RESOURCES[key].name,
      color: RESOURCES[key].color,
      rate: amount * levelMultiplier,
    }));

    const primaryColor = produces[0]?.color ?? '#d9a742';
    return { produces, consumes, bonuses, synergyTiles, primaryColor };
  }

  tick(seconds = 1): void {
    const state = this.state();
    for (let second = 0; second < seconds; second += 1) {
      this.produceOneSecond(state);
      this.checkGoal(state);
    }
    this.publish(state, state.elapsedSeconds % 10 === 0);
  }

  buildAt(row: number, column: number, cardIndex: number): boolean {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const card = state.hand[cardIndex];
    if (!tile || !card) return false;
    const definition = BUILDINGS[card.buildingType];

    if (tile.building) return this.fail(`Ruta ${row + 1}, ${column + 1} är redan bebyggd.`);
    if (!definition.terrains.includes(tile.terrain)) return this.fail(`${definition.name} kan inte byggas på ${TERRAINS[tile.terrain].name.toLowerCase()}.`);
    if (definition.requiresTech && !state.techs[definition.requiresTech]) return this.fail(`Forskning krävs för ${definition.name}.`);
    if (!this.hasFunds(state, definition.cost)) return this.fail(`Otillräckliga resurser: ${this.formatCost(definition.cost)}.`);

    this.pay(state, definition.cost);
    tile.building = { type: card.buildingType, level: 1 };
    state.hand[cardIndex] = this.drawCard(state.techs);
    this.status.set(`Byggde ${definition.name} på ruta ${row + 1}, ${column + 1}.`);
    this.publish(state);
    return true;
  }

  upgradeAt(row: number, column: number): void {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    const building = tile?.building;
    if (!tile || !building) return;
    const definition = BUILDINGS[building.type];
    const maxLevel = definition.maxLevel ?? 4;
    if (building.level >= maxLevel) return;
    const cost: ResourceAmounts = building.type === 'lighthouse'
      ? { wood: 25 * building.level, stone: 20 * building.level, coins: 15 * building.level }
      : { wood: 18 * building.level, stone: 14 * building.level, tools: Math.max(0, building.level - 1) * 3 };
    if (!this.hasFunds(state, cost)) {
      this.fail(`Behöver ${this.formatCost(cost)} för att uppgradera.`);
      return;
    }

    this.pay(state, cost);
    building.level += 1;
    this.status.set(`${definition.name} uppgraderades till nivå ${building.level}.`);
    this.publish(state);
  }

  demolishAt(row: number, column: number): void {
    const state = this.state();
    const tile = state.grid[row]?.[column];
    if (!tile?.building || tile.building.type === 'lighthouse') return;
    const definition = BUILDINGS[tile.building.type];
    for (const [key, amount] of Object.entries(definition.cost) as [ResourceKey, number][]) {
      state.resources[key] += Math.floor(amount * 0.5);
    }
    tile.building = null;
    this.status.set(`${definition.name} revs. Hälften av byggmaterialet återvanns.`);
    this.publish(state);
  }

  unlockTech(key: TechKey): void {
    const state = this.state();
    const tech = TECHS[key];
    if (state.techs[key]) return;
    if (!this.hasFunds(state, tech.cost)) {
      this.fail(`Otillräckliga resurser: ${this.formatCost(tech.cost)}.`);
      return;
    }
    this.pay(state, tech.cost);
    state.techs[key] = true;
    this.status.set(`${tech.name} är nu utforskad.`);
    this.publish(state);
  }

  fulfillShip(id: number): void {
    const state = this.state();
    const index = state.ships.findIndex((ship) => ship.id === id);
    if (index < 0) return;
    const ship = state.ships[index];
    if (!this.hasFunds(state, ship.request)) {
      this.fail(`Saknar varor till ${ship.name}.`);
      return;
    }
    this.pay(state, ship.request);
    const bonus = state.grid.some((row) => row.some((tile) => tile.building?.type === 'harbor')) ? 1.3 : 1;
    for (const [key, amount] of Object.entries(ship.reward) as [ResourceKey, number][]) {
      state.resources[key] += Math.round(amount * bonus);
    }
    state.shipsFulfilled += 1;
    state.ships[index] = this.createShipOrder();
    this.status.set(`Leveransen till ${ship.name} är klar.`);
    this.publish(state);
  }

  redrawHand(): void {
    const state = this.state();
    if (!this.hasFunds(state, { coins: 5 })) {
      this.fail('Du behöver 5 Mynt för att byta hand.');
      return;
    }
    this.pay(state, { coins: 5 });
    state.hand = Array.from({ length: HAND_SIZE }, () => this.drawCard(state.techs));
    this.status.set('Du drog en ny hand med fem spelkort.');
    this.publish(state);
  }

  startNewDay(): void {
    const previous = this.state();
    const bonusStar = previous.goalIndex >= GOALS.length ? 1 : 0;
    this.state.set(this.createFreshState(previous.stars + bonusStar, previous.day + 1));
    this.status.set(`Välkommen till dag ${previous.day + 1}.`);
    this.persist();
  }

  resetCamera(callback: () => void): void {
    callback();
  }

  private loadState(): GameState {
    try {
      const saved = localStorage.getItem(SAVE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as GameState;
        if (parsed.grid?.length === GRID_SIZE && parsed.hand?.length) return parsed;
      }
    } catch {
      // A damaged or unavailable save starts a fresh expedition.
    }
    return this.createFreshState();
  }

  private createFreshState(stars = 0, day = 1): GameState {
    const techs: Partial<Record<TechKey, boolean>> = {};
    return {
      day, stars, elapsedSeconds: 0, weatherIndex: 0, weatherTimer: 240, techs,
      goalIndex: 0, shipsFulfilled: 0,
      resources: { wood: 45 + stars * 8, stone: 25 + stars * 5, iron: 5, grain: 12, bread: 6, tools: 2, coins: 20 + stars * 10, science: 10 },
      grid: this.generateGrid(),
      hand: Array.from({ length: HAND_SIZE }, () => this.drawCard(techs)),
      ships: [this.createShipOrder(), this.createShipOrder()],
    };
  }

  private generateGrid(): IslandTile[][] {
    const grid: IslandTile[][] = [];
    const candidates: IslandTile[] = [];
    for (let row = 0; row < GRID_SIZE; row += 1) {
      const tiles: IslandTile[] = [];
      for (let column = 0; column < GRID_SIZE; column += 1) {
        const distance = Math.hypot(row - CENTER_INDEX, column - CENTER_INDEX);
        const edge = row === 0 || column === 0 || row === GRID_SIZE - 1 || column === GRID_SIZE - 1 || distance > 3.95;
        const terrain: TerrainKey = edge ? 'coast' : this.randomTerrain();
        const tile: IslandTile = {
          row, column, terrain,
          building: row === CENTER_INDEX && column === CENTER_INDEX ? { type: 'lighthouse', level: 1 } : null,
        };
        tiles.push(tile);
        if (!edge && terrain !== 'coast') candidates.push(tile);
      }
      grid.push(tiles);
    }
    let veins = grid.flat().filter((tile) => tile.terrain === 'iron_vein').length;
    while (veins < 3 && candidates.length) {
      const tile = candidates.splice(Math.floor(Math.random() * candidates.length), 1)[0];
      if (tile.terrain !== 'iron_vein') {
        tile.terrain = 'iron_vein';
        veins += 1;
      }
    }
    return grid;
  }

  private randomTerrain(): TerrainKey {
    const roll = Math.random();
    if (roll < 0.25) return 'forest';
    if (roll < 0.48) return 'fertile';
    if (roll < 0.68) return 'meadow';
    if (roll < 0.87) return 'mountain';
    return 'iron_vein';
  }

  private drawCard(techs: Partial<Record<TechKey, boolean>>): GameCard {
    const pool: BuildingType[] = ['woodcutter', 'quarry', 'wheat_farm', 'windmill', 'bakery', 'harbor'];
    if (techs.iron_smelting) pool.push('iron_mine', 'smithy');
    if (techs.archiving) pool.push('library');
    if (techs.crystal_optics) pool.push('alchemy_tower');
    return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, buildingType: pool[Math.floor(Math.random() * pool.length)] };
  }

  private createShipOrder(): ShipOrder {
    const templates: ShipTemplate[] = [
      { name: 'Skärgårdsskutan Freja', request: { wood: 28, bread: 10 }, reward: { coins: 35, science: 18 } },
      { name: 'Malmbriggen Nordstjärnan', request: { stone: 24, iron: 12 }, reward: { coins: 45, science: 22 } },
      { name: 'Handelsjakten Måsen', request: { bread: 16, tools: 6 }, reward: { coins: 55, science: 28 } },
      { name: 'Kustfararen Svea', request: { wood: 35, tools: 8 }, reward: { coins: 60, science: 30 } },
    ];
    const order = templates[Math.floor(Math.random() * templates.length)];
    return { ...order, id: Date.now() + Math.random(), secondsLeft: 180 };
  }

  private produceOneSecond(state: GameState): void {
    state.elapsedSeconds = Math.min(DAY_DURATION_SECONDS, state.elapsedSeconds + 1);
    state.weatherTimer -= 1;
    if (state.weatherTimer <= 0) {
      state.weatherIndex = (state.weatherIndex + 1) % WEATHERS.length;
      state.weatherTimer = 240;
    }
    const weather = WEATHERS[state.weatherIndex];
    const lighthouseLevel = state.grid[CENTER_INDEX][CENTER_INDEX].building?.level ?? 1;
    const stormPenalty = weather.id === 'storm' && lighthouseLevel < weather.lighthouseRequired ? 0.72 : 1;
    const multiplier = weather.productionMultiplier * stormPenalty * (1 + state.stars * 0.06);

    for (const row of state.grid) {
      for (const tile of row) {
        const building = tile.building;
        if (!building) continue;
        const definition = BUILDINGS[building.type];
        const levelMultiplier = 1 + (building.level - 1) * 0.35;
        if (definition.consumes && !this.hasFunds(state, this.scale(definition.consumes, levelMultiplier))) continue;
        if (definition.consumes) this.pay(state, this.scale(definition.consumes, levelMultiplier));
        let extraMultiplier = 1;
        if (state.techs.deep_veins && ['quarry', 'iron_mine'].includes(building.type)) extraMultiplier *= 1.35;
        if (state.techs.archiving && building.type === 'library') extraMultiplier *= 1.2;
        if (building.type === 'iron_mine' && tile.terrain === 'iron_vein') extraMultiplier *= definition.veinMultiplier ?? 1;
        if (building.type === 'wheat_farm' || building.type === 'bakery') {
          const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]];
          if (neighbors.some(([dr, dc]) => state.grid[tile.row + dr]?.[tile.column + dc]?.building?.type === 'windmill')) extraMultiplier *= 1.25;
        }
        this.addProduction(state, definition.produces, levelMultiplier * multiplier * extraMultiplier);
        if (building.type === 'quarry' && tile.terrain === 'iron_vein') this.addProduction(state, definition.veinBonus, levelMultiplier * multiplier * extraMultiplier);
      }
    }
    for (let index = 0; index < state.ships.length; index += 1) {
      const ship = state.ships[index];
      ship.secondsLeft -= 1;
      if (ship.secondsLeft <= 0) state.ships[index] = this.createShipOrder();
    }
  }

  private checkGoal(state: GameState): void {
    const goal = GOALS[state.goalIndex];
    if (!goal?.achieved(state)) return;
    state.goalIndex += 1;
    state.stars += 1;
    state.resources.coins += 25;
    this.status.set('Etappmål avklarat: +1 fyrvaktarstjärna och 25 Mynt.');
  }

  private hasFunds(state: GameState, cost: ResourceAmounts): boolean {
    return (Object.entries(cost) as [ResourceKey, number][]).every(([key, amount]) => state.resources[key] >= amount);
  }

  private pay(state: GameState, cost: ResourceAmounts): void {
    for (const [key, amount] of Object.entries(cost) as [ResourceKey, number][]) state.resources[key] = Math.max(0, state.resources[key] - amount);
  }

  private addProduction(state: GameState, amounts: ResourceAmounts | undefined, multiplier: number): void {
    for (const [key, amount] of Object.entries(amounts ?? {}) as [ResourceKey, number][]) state.resources[key] += amount * multiplier;
  }

  private scale(amounts: ResourceAmounts, multiplier: number): ResourceAmounts {
    return Object.fromEntries((Object.entries(amounts) as [ResourceKey, number][]).map(([key, amount]) => [key, amount * multiplier])) as ResourceAmounts;
  }

  private fail(message: string): false {
    this.status.set(message);
    return false;
  }

  private publish(state: GameState, persist = true): void {
    this.state.set({ ...state, resources: { ...state.resources }, grid: state.grid.map((row) => row.slice()), hand: state.hand.slice(), ships: state.ships.map((ship) => ({ ...ship })) });
    if (persist) this.persist();
  }

  private persist(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.state()));
    } catch {
      this.status.set('Spelet kunde inte sparas i webbläsaren.');
    }
  }
}
