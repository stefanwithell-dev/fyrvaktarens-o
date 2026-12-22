import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  PLATFORM_ID,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { BUILDINGS, GOALS, RESOURCES, TECHS } from './game/game-data';
import { GameService } from './game/game.service';
import { BuildingType, ResourceKey, TechKey } from './game/game.models';
import { IslandSceneService } from './scene/island-scene.service';

type PanelTab = 'goals' | 'research' | 'trade';
type ToastKind = 'error' | 'success';

interface GameToast {
  id: number;
  kind: ToastKind;
  message: string;
}

interface PlacementFloatingItem {
  label: string;
  color: string;
  kind: 'gain' | 'cost' | 'bonus';
}

interface PlacementEffectPopup {
  id: number;
  x: number;
  y: number;
  title: string;
  items: PlacementFloatingItem[];
}

@Component({
  selector: 'app-root',
  imports: [CommonModule],
  templateUrl: './views/island-app.html',
  styleUrl: './styles/island-app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:click)': 'cancelCardSelection($event)',
    '(document:keydown.escape)': 'clearCardSelection()',
  },
})
export class App implements AfterViewInit, OnDestroy {
  @ViewChild('boardCanvas') private boardCanvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('cardHand') private cardHand!: ElementRef<HTMLElement>;
  @ViewChild('sceneShell') private sceneShell!: ElementRef<HTMLElement>;

  private readonly platformId = inject(PLATFORM_ID);
  readonly game = inject(GameService);
  readonly scene = inject(IslandSceneService);
  readonly state = this.game.state;
  readonly status = this.game.status;
  readonly selectedTile = signal({ row: 4, column: 4 });
  readonly selectedCardIndex = signal<number | null>(null);
  readonly activeTab = signal<PanelTab>('goals');
  readonly showNewDayDialog = signal(false);
  readonly soundEnabled = signal(true);
  readonly speed = signal(1);
  readonly toasts = signal<GameToast[]>([]);
  readonly placementEffects = signal<PlacementEffectPopup[]>([]);
  readonly resourceDeltaBadges = signal<Partial<Record<ResourceKey, string>>>({});
  readonly resourceRows = (Object.entries(RESOURCES) as [ResourceKey, { name: string; color: string }][])
    .filter(([key]) => !['planks', 'glass', 'steel', 'chemicals'].includes(key));
  readonly buildingDefinitions = BUILDINGS;
  readonly researchRows = Object.entries(TECHS) as [TechKey, (typeof TECHS)[TechKey]][];
  readonly goals = GOALS;

  readonly placementSummary = computed(() => {
    const cardIndex = this.selectedCardIndex();
    const state = this.state();
    if (cardIndex === null) return null;
    const card = state.hand[cardIndex];
    if (!card) return null;
    const definition = BUILDINGS[card.buildingType];
    const terrainsLabel = definition.terrains.map((terrain) => this.game.terrain(terrain).name).join(' / ');
    let buildableCount = 0;
    let terrainCount = 0;
    for (const row of state.grid) {
      for (const tile of row) {
        if (!tile.building && definition.terrains.includes(tile.terrain)) {
          terrainCount += 1;
          if (this.game.canBuildAt(tile.row, tile.column, cardIndex)) {
            buildableCount += 1;
          }
        }
      }
    }
    const missingTech = !!definition.requiresTech && !state.techs[definition.requiresTech];
    const canAfford = this.game.canAfford(definition.cost);
    return {
      buildingName: definition.name,
      terrainsLabel,
      buildableCount,
      terrainCount,
      canAfford,
      missingTech,
      costText: this.game.formatCost(definition.cost),
    };
  });

  private timer?: number;
  private audioContext?: AudioContext;
  private toastSequence = 0;
  private effectSequence = 0;
  private readonly toastTimeouts = new Set<number>();
  private readonly effectTimeouts = new Set<number>();
  private resourceBadgeTimeout?: number;

  constructor() {
    effect(() => {
      const state = this.state();
      const selected = this.selectedTile();
      const cardIndex = this.selectedCardIndex();
      this.scene.updateHighlights(
        state,
        selected,
        this.selectedCardType,
        (row, column) => cardIndex !== null && this.game.canBuildAt(row, column, cardIndex),
        (row, column) => cardIndex !== null && this.matchesSelectedCardTerrain(row, column),
      );
    });
  }

  get selectedTileData() {
    const { row, column } = this.selectedTile();
    return this.state().grid[row][column];
  }

  get selectedCardType(): BuildingType | null {
    const index = this.selectedCardIndex();
    return index === null ? null : this.state().hand[index]?.buildingType ?? null;
  }

  get selectedBuilding() {
    const building = this.selectedTileData.building;
    return building ? BUILDINGS[building.type] : null;
  }

  get upgradeCost() {
    const building = this.selectedTileData.building;
    if (!building) return {};
    return building.type === 'lighthouse'
      ? { wood: 25 * building.level, stone: 20 * building.level, coins: 15 * building.level }
      : { wood: 18 * building.level, stone: 14 * building.level, tools: Math.max(0, building.level - 1) * 3 };
  }

  get canUpgrade(): boolean {
    const building = this.selectedTileData.building;
    if (!building) return false;
    return building.level < (BUILDINGS[building.type].maxLevel ?? 4);
  }

  get hasHarbor(): boolean {
    return this.state().grid.some((row) => row.some((tile) => tile.building?.type === 'harbor'));
  }

  resourceName(resource: string): string {
    return RESOURCES[resource as ResourceKey]?.name ?? resource;
  }

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.scene.initialize(this.boardCanvas.nativeElement, this.state(), (row, column) => this.chooseTile(row, column));
    this.timer = window.setInterval(() => this.game.tick(this.speed()), 1000);
  }

  ngOnDestroy(): void {
    if (this.timer !== undefined) window.clearInterval(this.timer);
    this.toastTimeouts.forEach((timeout) => window.clearTimeout(timeout));
    this.effectTimeouts.forEach((timeout) => window.clearTimeout(timeout));
    if (this.resourceBadgeTimeout !== undefined) window.clearTimeout(this.resourceBadgeTimeout);
    this.scene.dispose();
    void this.audioContext?.close();
  }

  chooseTile(row: number, column: number): void {
    this.selectedTile.set({ row, column });
    const cardIndex = this.selectedCardIndex();
    if (cardIndex !== null) {
      const placedType = this.selectedCardType;
      if (this.game.canBuildAt(row, column, cardIndex)) {
        this.animateCardToTile(cardIndex, row, column);
        if (this.game.buildAt(row, column, cardIndex)) {
          this.selectedCardIndex.set(null);
          this.showToast(this.game.status(), 'success');
          this.playTone(587, 0.1);
          if (placedType) {
            this.triggerBuildingEffect(row, column, placedType, 1);
          }
        } else {
          this.showToast(this.game.status(), 'error');
        }
      } else {
        this.game.buildAt(row, column, cardIndex);
        this.showToast(this.game.status(), 'error');
      }
    }
    this.refreshScene();
  }

  cancelCardSelection(event: MouseEvent): void {
    if (this.selectedCardIndex() === null || !(event.target instanceof Element)) return;
    if (event.target.closest('.card-hand, canvas, .placement-banner')) return;
    this.clearCardSelection();
  }

  clearCardSelection(): void {
    if (this.selectedCardIndex() === null) return;
    this.selectedCardIndex.set(null);
    this.game.status.set('Kortval ångrat.');
    this.refreshScene();
  }

  chooseCard(index: number): void {
    this.selectedCardIndex.set(this.selectedCardIndex() === index ? null : index);
    const card = this.state().hand[index];
    if (this.selectedCardIndex() !== null && card) {
      this.game.status.set(`Valt kort: ${BUILDINGS[card.buildingType].name}. Välj en markerad ruta.`);
      this.playTone(520, 0.07);
    } else {
      this.game.status.set('Kortval ångrat.');
    }
    this.refreshScene();
  }

  setTab(tab: PanelTab): void {
    this.activeTab.set(tab);
  }

  upgrade(): void {
    const { row, column } = this.selectedTile();
    const previousLevel = this.selectedTileData.building?.level ?? 0;
    this.game.upgradeAt(row, column);
    this.refreshScene();
    this.playTone(660, 0.12);
    const upgraded = this.state().grid[row][column].building;
    if (upgraded && upgraded.level > previousLevel) {
      this.triggerBuildingEffect(row, column, upgraded.type, upgraded.level);
    }
  }

  demolish(): void {
    const { row, column } = this.selectedTile();
    this.game.demolishAt(row, column);
    this.refreshScene();
  }

  research(key: TechKey): void {
    this.game.unlockTech(key);
    this.refreshScene();
    this.playTone(740, 0.14);
  }

  fulfillShip(id: number): void {
    this.game.fulfillShip(id);
    this.playTone(587, 0.1);
  }

  redrawHand(): void {
    this.game.redrawHand();
    this.selectedCardIndex.set(null);
    this.refreshScene();
  }

  resetView(): void {
    this.scene.resetView();
  }

  startNewDay(): void {
    this.game.startNewDay();
    this.selectedCardIndex.set(null);
    this.selectedTile.set({ row: 4, column: 4 });
    this.showNewDayDialog.set(false);
    this.refreshScene();
  }

  cycleSpeed(): void {
    this.speed.update((current) => (current === 1 ? 2 : current === 2 ? 4 : 1));
  }

  toggleSound(): void {
    this.soundEnabled.update((enabled) => !enabled);
    if (this.soundEnabled()) this.playTone(520, 0.08);
  }

  formatCost(cost: Partial<Record<ResourceKey, number>>): string {
    return this.game.formatCost(cost);
  }

  affordable(cost: Partial<Record<ResourceKey, number>>): boolean {
    return this.game.canAfford(cost);
  }

  formatNumber(value: number): string {
    return value >= 100 ? Math.floor(value).toString() : value.toFixed(value % 1 === 0 ? 0 : 1);
  }

  dismissToast(id: number): void {
    this.toasts.update((items) => items.filter((toast) => toast.id !== id));
  }

  cardTerrainsBadge(type: BuildingType): string {
    const terrains = BUILDINGS[type].terrains;
    const first = this.game.terrain(terrains[0]).name;
    return terrains.length > 1 ? `${first} +${terrains.length - 1}` : first;
  }

  cardSymbol(type: BuildingType): string {
    const symbols: Record<BuildingType, string> = {
      lighthouse: '✦',
      cottage: '⌂',
      woodcutter: '⌁',
      quarry: '◇',
      iron_mine: '◈',
      wheat_farm: '♧',
      windmill: '✣',
      bakery: '◉',
      smithy: '⚒',
      harbor: '⚓',
      library: '▤',
      alchemy_tower: '✧',
      bridge: '⋈', mirror_shield: '⛨',
    };
    return symbols[type];
  }

  private matchesSelectedCardTerrain(row: number, column: number): boolean {
    const cardType = this.selectedCardType;
    if (!cardType) return false;
    const tile = this.state().grid[row]?.[column];
    if (!tile || tile.building) return false;
    return BUILDINGS[cardType].terrains.includes(tile.terrain);
  }

  private formatRate(value: number): string {
    return value.toFixed(1).replace('.0', '');
  }

  private triggerBuildingEffect(row: number, column: number, type: BuildingType, level: number): void {
    const summary = this.game.describePlacementEffect(row, column, type, level);
    const launchDelay = window.setTimeout(() => {
      this.effectTimeouts.delete(launchDelay);
      this.scene.triggerPlacementEffect(row, column, summary.primaryColor, summary.synergyTiles);

      const point = this.scene.projectTile(row, column);
      const shellRect = this.sceneShell?.nativeElement.getBoundingClientRect();
      if (point && shellRect && shellRect.width > 0 && shellRect.height > 0) {
        const x = Math.min(Math.max(point.x - shellRect.left, 82), shellRect.width - 82);
        const y = Math.min(Math.max(point.y - shellRect.top - 14, 68), Math.max(82, shellRect.height - 175));
        const items: PlacementFloatingItem[] = [
          ...summary.produces.map((entry) => ({
            label: `+${this.formatRate(entry.rate)} ${entry.name}/s`,
            color: entry.color,
            kind: 'gain' as const,
          })),
          ...summary.consumes.map((entry) => ({
            label: `-${this.formatRate(entry.rate)} ${entry.name}/s`,
            color: entry.color,
            kind: 'cost' as const,
          })),
          ...summary.bonuses.map((bonus) => ({
            label: bonus.label,
            color: bonus.tone === 'trade' ? '#367a91' : bonus.tone === 'vein' ? '#b66b3c' : '#c58a27',
            kind: 'bonus' as const,
          })),
        ];

        if (items.length > 0) {
          const id = ++this.effectSequence;
          this.placementEffects.update((list) => [...list.slice(-3), { id, x, y, title: BUILDINGS[type].name, items }]);
          const removeTimeout = window.setTimeout(() => {
            this.effectTimeouts.delete(removeTimeout);
            this.placementEffects.update((list) => list.filter((entry) => entry.id !== id));
          }, 2300);
          this.effectTimeouts.add(removeTimeout);
        }
      }

      const badges: Partial<Record<ResourceKey, string>> = {};
      for (const entry of summary.produces) {
        badges[entry.key] = `+${this.formatRate(entry.rate)}/s`;
      }
      if (Object.keys(badges).length > 0) {
        this.resourceDeltaBadges.set(badges);
        if (this.resourceBadgeTimeout !== undefined) window.clearTimeout(this.resourceBadgeTimeout);
        this.resourceBadgeTimeout = window.setTimeout(() => {
          this.resourceDeltaBadges.set({});
          this.resourceBadgeTimeout = undefined;
        }, 1900);
      }
    }, 170);
    this.effectTimeouts.add(launchDelay);
  }

  private animateCardToTile(index: number, row: number, column: number): void {
    const source = this.cardHand.nativeElement.querySelectorAll<HTMLButtonElement>('.play-card')[index];
    const target = this.scene.projectTile(row, column);
    if (!source || !target) return;
    const bounds = source.getBoundingClientRect();
    const flyer = source.cloneNode(true) as HTMLButtonElement;
    flyer.classList.remove('card-selected');
    flyer.setAttribute('aria-hidden', 'true');
    flyer.tabIndex = -1;
    Object.assign(flyer.style, {
      position: 'fixed',
      left: `${bounds.left}px`,
      top: `${bounds.top}px`,
      width: `${bounds.width}px`,
      height: `${bounds.height}px`,
      margin: '0',
      zIndex: '100',
      pointerEvents: 'none',
      transform: 'none',
      transition: 'none',
    });
    document.body.appendChild(flyer);
    const animation = flyer.animate(
      [
        { left: `${bounds.left}px`, top: `${bounds.top}px`, transform: 'rotate(0deg) scale(1)', opacity: 1 },
        {
          left: `${target.x - bounds.width * 0.2}px`,
          top: `${target.y - bounds.height * 0.2}px`,
          transform: 'rotate(14deg) scale(0.42)',
          opacity: 0.18,
        },
      ],
      { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    animation.onfinish = () => flyer.remove();
    animation.oncancel = () => flyer.remove();
  }

  private refreshScene(): void {
    const cardIndex = this.selectedCardIndex();
    this.scene.sync(
      this.state(),
      this.selectedTile(),
      this.selectedCardType,
      (row, column) => cardIndex !== null && this.game.canBuildAt(row, column, cardIndex),
      (row, column) => cardIndex !== null && this.matchesSelectedCardTerrain(row, column),
    );
  }

  private showToast(message: string, kind: ToastKind): void {
    const id = ++this.toastSequence;
    this.toasts.update((items) => [...items.slice(-1), { id, kind, message }]);
    const timeout = window.setTimeout(() => {
      this.dismissToast(id);
      this.toastTimeouts.delete(timeout);
    }, 3200);
    this.toastTimeouts.add(timeout);
  }

  private playTone(frequency: number, duration: number): void {
    if (!this.soundEnabled()) return;
    try {
      this.audioContext ??= new AudioContext();
      const oscillator = this.audioContext.createOscillator();
      const gain = this.audioContext.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.035, this.audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, this.audioContext.currentTime + duration);
      oscillator.connect(gain);
      gain.connect(this.audioContext.destination);
      oscillator.start();
      oscillator.stop(this.audioContext.currentTime + duration);
    } catch {
      // Audio is optional; unsupported browsers keep the game playable.
    }
  }
}
