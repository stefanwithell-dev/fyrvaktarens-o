import { AfterViewInit, Component, ElementRef, HostListener, OnDestroy, ViewChild, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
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

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './views/island-app.html',
  styleUrl: './styles/island-app.css',
})
export class AppComponent implements AfterViewInit, OnDestroy {
  @ViewChild('boardCanvas') private boardCanvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('cardHand') private cardHand!: ElementRef<HTMLElement>;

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
  readonly resourceRows = Object.entries(RESOURCES) as [ResourceKey, { name: string; color: string }][];
  readonly buildingDefinitions = BUILDINGS;
  readonly researchRows = Object.entries(TECHS) as [TechKey, (typeof TECHS)[TechKey]][];
  readonly goals = GOALS;
  private timer?: number;
  private audioContext?: AudioContext;
  private toastSequence = 0;
  private readonly toastTimeouts = new Set<number>();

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
    this.scene.initialize(this.boardCanvas.nativeElement, this.state(), (row, column) => this.chooseTile(row, column));
    this.timer = window.setInterval(() => this.game.tick(this.speed()), 1000);
  }

  ngOnDestroy(): void {
    if (this.timer !== undefined) window.clearInterval(this.timer);
    this.toastTimeouts.forEach((timeout) => window.clearTimeout(timeout));
    this.scene.dispose();
    void this.audioContext?.close();
  }

  chooseTile(row: number, column: number): void {
    this.selectedTile.set({ row, column });
    const cardIndex = this.selectedCardIndex();
    if (cardIndex !== null) {
      if (this.game.canBuildAt(row, column, cardIndex)) {
        this.animateCardToTile(cardIndex, row, column);
        if (this.game.buildAt(row, column, cardIndex)) {
          this.selectedCardIndex.set(null);
          this.showToast(this.game.status(), 'success');
          this.playTone(587, 0.1);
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

  @HostListener('document:click', ['$event'])
  cancelCardSelection(event: MouseEvent): void {
    if (this.selectedCardIndex() === null || !(event.target instanceof Element)) return;
    if (event.target.closest('.card-hand, canvas')) return;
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
    this.game.upgradeAt(row, column);
    this.refreshScene();
    this.playTone(660, 0.12);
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
    this.speed.update((current) => current === 1 ? 2 : current === 2 ? 4 : 1);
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

  cardSymbol(type: BuildingType): string {
    const symbols: Record<BuildingType, string> = {
      lighthouse: '✦', woodcutter: '⌁', quarry: '◇', iron_mine: '◈', wheat_farm: '♧',
      windmill: '✣', bakery: '◉', smithy: '⚒', harbor: '⌂', library: '▤', alchemy_tower: '✧',
    };
    return symbols[type];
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
    const animation = flyer.animate([
      { left: `${bounds.left}px`, top: `${bounds.top}px`, transform: 'rotate(0deg) scale(1)', opacity: 1 },
      { left: `${target.x - bounds.width * 0.2}px`, top: `${target.y - bounds.height * 0.2}px`, transform: 'rotate(14deg) scale(0.42)', opacity: 0.18 },
    ], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    animation.onfinish = () => flyer.remove();
    animation.oncancel = () => flyer.remove();
  }

  private refreshScene(): void {
    const cardIndex = this.selectedCardIndex();
    this.scene.sync(this.state(), this.selectedTile(), this.selectedCardType, (row, column) =>
      cardIndex !== null && this.game.canBuildAt(row, column, cardIndex),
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
