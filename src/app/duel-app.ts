import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, PLATFORM_ID, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { RESOURCES } from './game/game-data';
import { DuelGameService } from './game/duel-game.service';
import { DIFFICULTIES, DUEL_BUILDINGS, DUEL_GOALS, DUEL_TECHS, STORM_START_DAY } from './game/duel-data';
import { DuelDifficulty } from './game/duel.models';
import { BuildingType, ResourceKey, TechKey } from './game/game.models';
import { IslandSceneService } from './scene/island-scene.service';

type PanelTab = 'goals' | 'research' | 'trade';

@Component({
  selector: 'app-root',
  imports: [CommonModule],
  templateUrl: './views/duel-app.html',
  styleUrl: './styles/duel-app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.night-theme]': 'game.isNight', '(document:keydown)': 'onKeydown($event)' },
})
export class DuelApp implements AfterViewInit, OnDestroy {
  @ViewChild('boardCanvas') private boardCanvas!: ElementRef<HTMLCanvasElement>;

  private readonly platformId = inject(PLATFORM_ID);
  readonly game = inject(DuelGameService);
  readonly scene = inject(IslandSceneService);
  readonly state = this.game.state;
  readonly status = this.game.status;
  readonly selectedTile = signal({ row: 5, column: 1 });
  readonly selectedCardIndex = signal<number | null>(null);
  readonly activeTab = signal<PanelTab>('goals');
  readonly showDiscardDialog = signal(false);
  readonly discardSelection = signal<number[]>([]);
  readonly buildingDefinitions = DUEL_BUILDINGS;
  readonly resourceRows = Object.entries(RESOURCES) as [ResourceKey, { name: string; color: string }][];
  readonly researchRows = Object.entries(DUEL_TECHS) as [TechKey, (typeof DUEL_TECHS)[TechKey]][];
  readonly goals = DUEL_GOALS;
  readonly cycleSteps = ['Dag 1', 'Dag 2', 'Dag 3', 'Skymning 4', 'Natt 1', 'Natt 2'];
  readonly showNewMatchDialog = signal(false);
  readonly newMatchDifficulty = signal<DuelDifficulty>('normal');
  readonly difficulties = DIFFICULTIES;
  readonly difficultyKeys = Object.keys(DIFFICULTIES) as DuelDifficulty[];
  readonly forecast = computed(() => { this.state(); return this.game.forecast(); });
  readonly nextStep = computed(() => { this.state(); return this.game.nextStep(); });
  readonly cpuLevel = computed(() => { this.state(); return this.game.lighthouseLevelOf('cpu'); });
  readonly playerLevel = computed(() => { this.state(); return this.game.lighthouseLevelOf('player'); });
  readonly unlitCount = computed(() => { this.state(); return this.game.unlitBuildings().length; });
  readonly damagedCount = computed(() => { this.state(); return this.game.damagedBuildings().length; });
  readonly upkeep = computed(() => { this.state(); return this.game.nightUpkeep(); });
  readonly neededResources = computed(() => {
    const step = this.nextStep();
    if (!step) return new Set<ResourceKey>();
    return new Set([...(step.techDone ? [] : step.techCost), ...step.upgradeCost].filter((item) => item.have < item.need).map((item) => item.key));
  });
  readonly siteCounts = computed(() => this.state().players.player.hand.map((card) => this.game.siteCount(card.buildingType)));
  readonly roundsToNight = computed(() => { const step = this.state().cycleStep; return step >= 5 ? 0 : 5 - step; });
  readonly stormsComing = computed(() => this.state().turnNumber >= STORM_START_DAY);
  readonly placementCount = computed(() => {
    const cardIndex = this.selectedCardIndex();
    return cardIndex === null ? 0 : this.state().grid.flat().filter((tile) => this.game.canBuildAt(tile.row, tile.column, cardIndex)).length;
  });

  constructor() {
    effect(() => {
      const state = this.state();
      const selected = this.selectedTile();
      const cardIndex = this.selectedCardIndex();
      this.scene.updateHighlights(state, selected, this.selectedCardType,
        (row, column) => cardIndex !== null && this.game.canBuildAt(row, column, cardIndex),
        (row, column) => cardIndex !== null && this.matchesSelectedCardTerrain(row, column));
    });
  }

  get player() { return this.state().players.player; }
  get cpu() { return this.state().players.cpu; }
  get selectedTileData() { const { row, column } = this.selectedTile(); return this.state().grid[row][column]; }
  get selectedCardType(): BuildingType | null {
    const index = this.selectedCardIndex();
    return index === null ? null : this.player.hand[index]?.buildingType ?? null;
  }
  get selectedBuilding() {
    const building = this.selectedTileData.building;
    return building ? DUEL_BUILDINGS[building.type] : null;
  }
  get upgradeCost() { const { row, column } = this.selectedTile(); return this.game.upgradeCostAt(row, column); }
  get upgradeTechRequirement() {
    const { row, column } = this.selectedTile();
    const key = this.game.requiredTechForUpgradeAt(row, column);
    if (!key) return null;
    return { key, name: DUEL_TECHS[key].name, unlocked: !!this.player.techs[key] };
  }
  get canUpgrade() {
    const building = this.selectedTileData.building;
    return !!building && building.level < (DUEL_BUILDINGS[building.type].maxLevel ?? 3);
  }
  get selectedLightStatus() {
    if (!this.game.isNight) return 'Dagsljus';
    return this.game.isProtectedAt(this.selectedTile().row, this.selectedTile().column) ? 'Skyddad' : 'Oskyddad';
  }
  get hasHarbor() { return this.state().grid.flat().some((tile) => tile.owner === 'player' && tile.building?.type === 'harbor'); }
  get selectedOwnerLabel() {
    if (this.selectedTileData.owner === 'cpu') return 'CPU';
    if (this.selectedTileData.owner === 'player') return 'Du';
    if (this.selectedTileData.zone === 'canal') return 'Kanal';
    return this.selectedTileData.zone === 'cpu_half' ? 'Östra stranden' : 'Västra stranden';
  }

  ngAfterViewInit(): void {
    if (isPlatformBrowser(this.platformId)) this.scene.initialize(this.boardCanvas.nativeElement, this.state(), (row, column) => this.chooseTile(row, column));
  }

  ngOnDestroy(): void { this.scene.dispose(); }
  chooseTile(row: number, column: number): void {
    this.selectedTile.set({ row, column });
    const cardIndex = this.selectedCardIndex();
    if (cardIndex !== null) {
      if (this.game.canBuildAt(row, column, cardIndex)) {
        this.game.buildAt(row, column, cardIndex);
        this.selectedCardIndex.set(null);
      } else this.game.status.set(this.game.accessMessage(row, column));
    }
    this.refreshScene();
  }
  chooseCard(index: number): void {
    this.selectedCardIndex.set(this.selectedCardIndex() === index ? null : index);
    const card = this.player.hand[index];
    if (this.selectedCardIndex() !== null && card) this.game.status.set(`Valt kort: ${DUEL_BUILDINGS[card.buildingType].name}. Välj en markerad ruta.`);
    this.refreshScene();
  }
  setTab(tab: PanelTab): void { this.activeTab.set(tab); }
  upgrade(): void { const { row, column } = this.selectedTile(); this.game.upgradeAt(row, column); this.refreshScene(); }
  demolish(): void { const { row, column } = this.selectedTile(); this.game.demolishAt(row, column); this.refreshScene(); }
  research(key: TechKey): void { this.game.unlockTech(key); this.refreshScene(); }
  fulfillShip(id: number): void { this.game.fulfillShip(id); }
  openEndTurnDialog(): void {
    if (this.state().phase !== 'player' || this.state().winner) return;
    this.selectedCardIndex.set(null);
    this.discardSelection.set([]);
    this.showDiscardDialog.set(true);
  }

  toggleDiscardCard(index: number): void {
    const current = this.discardSelection();
    if (current.includes(index)) {
      this.discardSelection.set(current.filter((item) => item !== index));
    } else if (current.length < 2) {
      this.discardSelection.set([...current, index]);
    }
  }

  cancelEndTurnDialog(): void {
    this.showDiscardDialog.set(false);
    this.discardSelection.set([]);
  }

  confirmEndTurn(): void {
    const indices = this.discardSelection();
    this.showDiscardDialog.set(false);
    this.discardSelection.set([]);
    this.game.endTurn(indices);
    this.refreshScene();
  }

  repair(): void { const { row, column } = this.selectedTile(); this.game.repairAt(row, column); this.refreshScene(); }
  get repairCost() { const { row, column } = this.selectedTile(); return this.game.repairCostAt(row, column); }
  get selectedOutput() { const { row, column } = this.selectedTile(); return this.game.buildingOutput(row, column); }

  /** Selects the player's lighthouse so the inspector shows its upgrade. */
  focusLighthouse(): void {
    const tile = this.state().grid.flat().find((candidate) => candidate.owner === 'player' && candidate.building?.type === 'lighthouse');
    if (tile) this.chooseTile(tile.row, tile.column);
  }
  upgradeLighthouse(): void {
    const tile = this.state().grid.flat().find((candidate) => candidate.owner === 'player' && candidate.building?.type === 'lighthouse');
    if (!tile) return;
    this.selectedTile.set({ row: tile.row, column: tile.column });
    this.game.upgradeAt(tile.row, tile.column);
    this.refreshScene();
  }
  requirementsMet(items: { have: number; need: number }[]): boolean { return items.every((item) => item.have >= item.need); }
  progress(item: { have: number; need: number }): number { return Math.min(100, Math.round((item.have / item.need) * 100)); }
  forecastLabel(key: ResourceKey): string {
    const value = Math.round(this.forecast()[key] * 10) / 10;
    if (value === 0) return '';
    return value > 0 ? `+${this.formatNumber(value)}` : `−${this.formatNumber(-value)}`;
  }

  onKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if (event.key === 'Escape') {
      if (this.showDiscardDialog()) this.cancelEndTurnDialog();
      else if (this.showNewMatchDialog()) this.showNewMatchDialog.set(false);
      else this.selectedCardIndex.set(null);
      this.refreshScene();
      return;
    }
    if (this.showDiscardDialog() && event.key === 'Enter' && target?.tagName !== 'BUTTON') {
      this.confirmEndTurn();
      return;
    }
    if (this.showDiscardDialog() || this.showNewMatchDialog() || this.state().winner) return;
    const index = Number(event.key) - 1;
    if (Number.isInteger(index) && index >= 0 && index < this.player.hand.length && this.player.actionsRemaining > 0) {
      this.chooseCard(index);
      event.preventDefault();
    } else if (event.key === 'e' || event.key === 'E') {
      this.openEndTurnDialog();
      event.preventDefault();
    }
  }

  openNewMatchDialog(): void {
    this.newMatchDifficulty.set(this.state().difficulty);
    this.showNewMatchDialog.set(true);
  }

  resetView(): void { this.scene.resetView(); }
  newMatch(difficulty: DuelDifficulty = this.state().difficulty): void {
    this.showNewMatchDialog.set(false);
    this.game.startNewMatch(difficulty);
    this.selectedTile.set({ row: 5, column: 1 });
    this.selectedCardIndex.set(null);
    this.showDiscardDialog.set(false);
    this.discardSelection.set([]);
    this.refreshScene();
  }

  formatCost(cost: Partial<Record<ResourceKey, number>>): string { return this.game.formatCost(cost); }
  affordable(cost: Partial<Record<ResourceKey, number>>): boolean { return this.game.canAfford(cost); }
  formatNumber(value: number): string { return value >= 100 ? Math.floor(value).toString() : value.toFixed(value % 1 === 0 ? 0 : 1); }
  researchName(key: TechKey): string { return DUEL_TECHS[key].name; }
  resourceName(resource: string): string { return RESOURCES[resource as ResourceKey]?.name ?? resource; }
  cardTerrainBadge(type: BuildingType): string {
    const terrains = DUEL_BUILDINGS[type].terrains;
    const first = this.game.terrain(terrains[0]).name;
    return terrains.length > 1 ? `${first} +${terrains.length - 1}` : first;
  }
  cardSymbol(type: BuildingType): string {
    const symbols: Record<BuildingType, string> = {
      lighthouse: '✦', cottage: '⌂', woodcutter: '⌁', quarry: '◇', iron_mine: '◈', wheat_farm: '♧', windmill: '✣',
      bakery: '◉', smithy: '⚒', harbor: '⚓', library: '▤', alchemy_tower: '✧', bridge: '⋈',
    };
    return symbols[type];
  }

  private matchesSelectedCardTerrain(row: number, column: number): boolean {
    const type = this.selectedCardType;
    const tile = this.state().grid[row]?.[column];
    return !!type && !!tile && !tile.building && DUEL_BUILDINGS[type].terrains.includes(tile.terrain);
  }
  private refreshScene(): void {
    const cardIndex = this.selectedCardIndex();
    this.scene.sync(this.state(), this.selectedTile(), this.selectedCardType,
      (row, column) => cardIndex !== null && this.game.canBuildAt(row, column, cardIndex),
      (row, column) => cardIndex !== null && this.matchesSelectedCardTerrain(row, column));
  }
}