import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, Injector, OnDestroy, PLATFORM_ID, ViewChild, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { RESOURCES } from './game/game-data';
import { DuelGameService } from './game/duel-game.service';
import { BLACK_MARKET, BREAD_UPKEEP, CONTRACT_START_DAY, DIFFICULTIES, DUEL_BUILDINGS, DUEL_GOALS, DUEL_TECHS, ISLET_INCOME, ISLET_STATIONS, NET_COST, RESEARCH_ACTS, STORM_START_DAY, TECH_CHAIN, WEAPON_COSTS, buildingForm, DOOM_DAY, DUEL_CYCLE_LABELS, MEND_COST, doomRounds, isDoomNight } from './game/duel-data';
import { DuelPhase, replayPhases } from './game/replay-phase';
import { AttackShot, BoardSpot, DoomHit, DuelCpuId, DuelDifficulty, DuelGameState, DuelPlayerId, DuelRequirement, DuelTechKey, DuelTile, DuelWeapon, IsletStation, ResearchAct, Verdict, VerdictRow } from './game/duel.models';
import { BuildingInstance, BuildingType, ResourceKey } from './game/game.models';
import { CutscenePlayer } from './cutscene/cutscene';
import { IslandSceneService } from './scene/island-scene.service';
import { playLaserCharge, playLaserFire } from './scene/laser-sounds';
import { DiceRoller } from './scene/dice-roller';
import { CardInfo } from './ui/card-info';
import { Hearts, LighthouseHealth } from './ui/hearts';
import { Cost, ResourceIcon } from './ui/resource-icon';
import { OnlineBar } from './online/online-bar';
import { OnlinePanel } from './online/online-panel';
import { OnlineService } from './online/online.service';

type PanelTab = 'goals' | 'research' | 'trade' | 'rivalry' | 'cpu';
type BannerTone = 'day' | 'dusk' | 'night' | 'storm' | 'doom' | 'cpu';

interface PhaseBanner { id: number; title: string; sub: string; tone: BannerTone; ms: number }
type LightMode = 'auto' | 'on' | 'off';

/** How much of one material the coming goals take, and what each of them needs. */
interface SavingGoal { have: number; need: number; uses: { label: string; need: number }[] }

interface FloatingDelta { key: ResourceKey; label: string; negative: boolean }

const SOUND_KEY = 'fyrvaktarens_o_sound';
const INTRO_KEY = 'fyrvaktarens_o_intro_seen';

/** First-time walkthrough. Each step points at one part of the screen. */
const INTRO_STEPS: { title: string; text: string }[] = [
  { title: 'Välkommen, fyrvaktare', text: 'Den sista fyren som lyser vinner. Slå ut motståndarnas fyrar och håll din egen stående. Faller din fyr är du ute.' },
  { title: 'Spela kort från handen', text: 'Välj ett kort (eller tryck 1–5) och klicka på en gulmarkerad ruta. Nya byggnader måste ligga rakt intill något du redan äger. Varje bygge kostar 1 av dina 3 handlingar. Tryck på ? på kortet så ser du vad byggnaden ger och vad som gör den bättre.' },
  { title: 'Följ "Nästa steg"', text: 'Uppdraget visar vad nästa fyrnivå kräver. Forskningen görs i ordning, och rundans första forskning kostar ingen handling. Förrådet överst visar vad du sparar till: gult saknas, grönt räcker. Tryck på ett material så ser du vad det behövs till och var det kommer ifrån.' },
  { title: 'Bygg om för nya material', text: 'En byggnad som uppgraderas blir något nytt och levererar nya material: skogshuggaren blir sågverk och ger plankor, stenbrottet blir glasbruk och ger glas. Ny forskning kräver dem.' },
  { title: 'Håll byggnaderna mätta', text: 'De fem första byggnaderna klarar sig själva, men sedan äter varje ny byggnad 1 bröd per runda. Räcker inte brödet går allt utom åkrar, kvarnar och bagerier på halvfart. Bygg därför veteåkrar och bagerier i takt med resten av ön. Tryck på brödet i förrådet så ser du hur mycket som går åt.' },
  { title: 'Förbered natten', text: 'Var sjätte runda är två nattrundor. Då arbetar bara byggnader i fyrens ljus, och ön behöver ved för att hålla igång. Från dygn 3 skadar stormen oupplysta byggnader. Knappen ☼ visar fyrljuset på ön.' },
  { title: 'Akta dig för vetenskapen', text: 'Sent i forskningen blir fyrvaktaren galen vetenskapsman. Fyren får laser och skeppen lastas med bomber. Den som har forskat Spegelsköld kan bli beskjuten, men kan också bygga sköldar och nät. Första träffen skadar, den andra förstör. Sprängs en bro tillfaller byggnaderna i kedja från den öns ägare.' },
  { title: 'Fäll en fyr', text: 'En fyr har hjärtan, ett till för varje nivå. Du kan skjuta på den direkt, men ägaren lagar den med sten, plankor och stål. Skjut därför sönder produktionen först: en träffad byggnad brinner och ger inget förrän i gryningen. Skydda din egen med spegelsköldar, eller släck motståndarens laser i två rundor med Dimma på flaska. Från gryningen dygn 6 kan blixten slå ner i en fyr och ta ett hjärta som inte går att laga, men aldrig det sista. Bara höga torn på den egna ön lockar den: fyrnivåer från 3 och uppåt, alkemistorn, spegeltorn och prismasköldar ger 10 procents risk var. Åskmolnet bredvid dygnet visar din risk och räknar ner.' },
  { title: 'Tävla om kungens gunst', text: 'Under ♛ Kamp finns kungens uppdrag (från dygn 3), där den som levererar först tar belöningen, och två kanalholmar som ger mynt och forskning varje runda. Mynten räcker till varor på svarta marknaden, under ⚓ Handel, men varje köp höjer priserna. På en holme du håller kan du bygga en station. En holme som CPU håller tar du genom att anfalla: slå tärningen och få 3 eller 4. Anfallet kostar även om det misslyckas.' },
  { title: 'Avsluta rundan', text: 'Tryck Avsluta runda (eller E). Du kan byta upp till två kort, och CPU gör sedan sitt drag. Ångra (Z) tar tillbaka din senaste handling inom rundan. Lycka till!' },
];

/** Burst colour where each CPU builds during the replay, matching its flags. */
const SEAT_BURST: Record<string, string> = { cpu: '#e0603c', cpu2: '#5b9be0', cpu3: '#a87ad6' };

interface CpuReplay { lines: string[]; spots: (BoardSpot | null)[]; shots: (AttackShot | null)[]; actors: DuelCpuId[]; phases: DuelPhase[]; shown: number; tempo: string }

const spotKey = (spot: BoardSpot) => spot.row * 100 + spot.column;
/** Every tile an attack changes. */
const shotSpots = (shot: AttackShot): BoardSpot[] => [shot.at, ...(shot.shield ? [shot.shield] : []), ...shot.hits, ...(shot.razed ?? []), ...(shot.handed ?? [])];

@Component({
  selector: 'app-root',
  imports: [CommonModule, CutscenePlayer, OnlinePanel, OnlineBar, CardInfo, Cost, Hearts, ResourceIcon],
  templateUrl: './views/duel-app.html',
  styleUrl: './styles/duel-app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.night-theme]': 'shownNight()', '[class.dusk-theme]': 'shownPhase().cycleStep === 4', '[class.laser-playing]': 'laserScene()', '[class.scene-playing]': 'cutscene() !== null', '(document:keydown)': 'onKeydown($event)', '(document:pointerdown)': 'onPointerDown($event)' },
})
export class DuelApp implements AfterViewInit, OnDestroy {
  @ViewChild('boardCanvas') private boardCanvas!: ElementRef<HTMLCanvasElement>;

  private readonly platformId = inject(PLATFORM_ID);
  readonly game = inject(DuelGameService);
  readonly online = inject(OnlineService);
  readonly scene = inject(IslandSceneService);
  readonly state = this.game.state;
  readonly status = this.game.status;
  readonly selectedTile = signal(this.game.homeTile());
  readonly selectedCardIndex = signal<number | null>(null);
  readonly activeTab = signal<PanelTab>('goals');
  readonly showDiscardDialog = signal(false);
  readonly discardSelection = signal<number[]>([]);
  /** The building card whose details are open, from the ? on the card. */
  readonly cardInfo = signal<BuildingType | null>(null);
  readonly buildingDefinitions = DUEL_BUILDINGS;
  /** The store, two rows of six: what the land gives on top and what it is refined into right below. */
  readonly resourceRows: ResourceKey[] = [
    'wood', 'stone', 'iron', 'grain', 'tools', 'coins',
    'planks', 'glass', 'steel', 'bread', 'chemicals', 'science',
  ];
  /** The material whose details are open under the store. */
  readonly openResource = signal<ResourceKey | null>(null);
  /** The research chain, one group per act. */
  readonly researchActs = RESEARCH_ACTS.map(({ act, name }) => ({
    act, name, steps: TECH_CHAIN.map((key, index) => ({ key, number: index + 1, ...DUEL_TECHS[key] })).filter((step) => step.act === act),
  }));
  readonly goals = DUEL_GOALS;
  readonly cycleSteps = ['Dag 1', 'Dag 2', 'Dag 3', 'Skymning 4', 'Natt 1', 'Natt 2'];
  readonly showNewMatchDialog = signal(false);
  readonly newMatchDifficulty = signal<DuelDifficulty>('normal');
  readonly difficulties = DIFFICULTIES;
  readonly difficultyKeys = Object.keys(DIFFICULTIES) as DuelDifficulty[];
  readonly forecast = computed(() => { this.state(); return this.game.forecast(); });
  readonly nextStep = computed(() => { this.state(); return this.game.nextStep(); });
  readonly nextResearch = computed(() => { this.state(); return this.game.nextResearch(); });
  /** True when the next research can be done right now. */
  readonly canResearch = computed(() => {
    const next = this.nextResearch();
    const state = this.state();
    return !!next && state.phase === 'player' && this.requirementsMet(next.cost) && (next.free || state.players.player.actionsRemaining > 0);
  });
  readonly cpuLevel = computed(() => { this.state(); return this.game.lighthouseLevelOf('cpu'); });
  readonly playerLevel = computed(() => { this.state(); return this.game.lighthouseLevelOf('player'); });
  readonly unlitCount = computed(() => { this.state(); return this.game.unlitBuildings().length; });
  readonly damagedCount = computed(() => { this.state(); return this.game.damagedBuildings().length; });
  readonly upkeep = computed(() => { this.state(); return this.game.nightUpkeep(); });
  /** True when the store holds too little bread for this round, so most buildings will slow down. */
  readonly hungry = computed(() => this.state().players.player.resources.bread < (this.upkeep().bread ?? 0));
  /** The rule for what buildings eat, for the details under the bread. */
  readonly breadNote = `Öns ${BREAD_UPKEEP.freeBuildings} första byggnader äter inget. Sedan äter varje ny byggnad ${BREAD_UPKEEP.perBuilding} bröd per runda.`;
  /** What you are saving for, per material: the food this round, the next research and the next lighthouse level together. */
  readonly savingGoals = computed(() => {
    const goals = new Map<ResourceKey, SavingGoal>();
    const add = (label: string, cost: DuelRequirement[]) => {
      for (const { key, have, need } of cost) {
        const goal = goals.get(key) ?? { have, need: 0, uses: [] };
        goal.need += need;
        goal.uses.push({ label, need });
        goals.set(key, goal);
      }
    };
    const research = this.nextResearch();
    const step = this.nextStep();
    const { bread } = this.upkeep();
    if (bread) add('Rundans mat åt byggnaderna', [{ key: 'bread', have: this.state().players.player.resources.bread, need: bread }]);
    if (research) add(DUEL_TECHS[research.key].name, research.cost);
    if (step) add(`Fyrtorn nivå ${step.level}`, step.upgradeCost);
    return goals;
  });
  readonly siteCounts = computed(() => this.state().players.player.hand.map((card) => this.game.siteCount(card.buildingType)));
  readonly roundsToNight = computed(() => { const step = this.shownPhase().cycleStep; return step >= 5 ? 0 : 5 - step; });
  /** Short night line in the day box at the top. */
  readonly nightLabel = computed(() => {
    if (this.shownNight()) return '☾ Natt · ved krävs';
    const rounds = this.roundsToNight();
    return `☼ Natt om ${rounds} ${rounds === 1 ? 'runda' : 'rundor'}`;
  });
  /** Tapping the night line spells out upkeep, unlit buildings and damage. */
  explainNight(): void {
    const damaged = this.damagedCount();
    this.explain('Natten', `Kräver ${this.formatCost(this.upkeep())} per runda · ${this.unlitCount()} oupplysta${damaged ? ` · ${damaged} skadade` : ''}`, 'night');
  }
  readonly stormNote = computed(() => {
    const state = this.state();
    if (state.players.player.techs.storm_catcher) return 'Stormfångaren skyddar dina byggnader.';
    return state.turnNumber >= STORM_START_DAY ? 'Stormsäsong: Natt 2 skadar oupplysta byggnader.' : `Stormar börjar dygn ${STORM_START_DAY}.`;
  });
  readonly titleOpen = signal(true);
  readonly titleStage = signal<'menu' | 'mode' | 'difficulty' | 'online'>('menu');
  /** Players in the next match: 2 is a duel, 3 or 4 share the round island. */
  readonly newMatchSeats = signal(2);
  readonly matchModes = [
    { seats: 2, name: 'Duell', note: 'Du mot en CPU på var sin sida av kanalen.' },
    { seats: 3, name: 'Tre öar', note: 'En rund ö i tre bitar. Du mot två CPU.' },
    { seats: 4, name: 'Fyra öar', note: 'En rund ö i fyra bitar. Du mot tre CPU.' },
  ];
  /** Every CPU in the match with its name and progress, for the race pips and the rival panel. */
  readonly rivals = computed(() => {
    const state = this.state();
    return this.game.cpuSeats(state).map((id, index) => ({
      id, index, name: this.game.seatName(id, state), goal: state.players[id]?.goalIndex ?? 0,
      level: this.game.lighthouseLevelOf(id), health: this.shownHealth(id, state), out: !!state.players[id]?.out, contracts: state.contractsWon[id] ?? 0,
    }));
  });
  /** The CPU log, with the mover's name in front when there are several CPUs. */
  readonly cpuLines = computed(() => {
    const state = this.state();
    const several = this.game.cpuSeats(state).length > 1;
    return state.cpuLog.map((line, index) => {
      const actor = state.cpuActors?.[index];
      return several && actor ? `${this.game.seatName(actor, state)}: ${line}` : line;
    });
  });
  /** One gem per action this round: three, plus any from Kungsholmen and the coffee machine. */
  readonly actionGems = computed(() => {
    const state = this.state();
    const count = Math.max(3 + this.game.bonusActions(state, 'player'), state.players.player.actionsRemaining);
    return Array.from({ length: count }, (_, index) => index + 1);
  });
  /** True when any CPU already holds the goods for the royal contract. */
  readonly rivalCanDeliver = computed(() => {
    const contract = this.state().contract;
    return !!contract && this.game.cpuSeats().some((id) => this.game.canAfford(contract.request, id));
  });
  readonly dockOpen = signal(false);
  /** On phones the panel tabs and the weapons are folded behind one button each, so the board stays visible. */
  readonly phoneMenu = signal<'tabs' | 'weapons' | null>(null);
  // On small screens the quest tracker starts folded so the board stays visible.
  readonly questOpen = signal(typeof window === 'undefined' || (window.innerWidth > 860 && window.innerHeight > 560));
  readonly banner = signal<PhaseBanner | null>(null);
  readonly replay = signal<CpuReplay | null>(null);
  /** The board as it was before the CPU moved, so its builds can appear one by one. */
  private readonly replayBefore = signal<DuelTile[][] | null>(null);
  /** Your own attack while it is on its way, with the board as it was before the hit. */
  private readonly heldShot = signal<{ shot: AttackShot; before: DuelTile[][] } | null>(null);
  /** True while the attack that ended the match still plays, so the last word waits for it. */
  readonly endingShot = signal(false);
  /** True during the close-up of your lighthouse firing. The rest of the screen steps aside for it. */
  readonly laserScene = signal(false);
  private laserSound?: GainNode;
  /** Lighthouses doomsday weather has struck in the rules but not yet on the screen. Until then they look as they did. */
  private readonly doomWaiting = signal<DoomHit[]>([]);
  private doomTimers: ReturnType<typeof setTimeout>[] = [];
  /** True while the bolts of doomsday weather fall. */
  readonly doomStriking = signal(false);
  /** The hearts breaking over the lighthouses that were just struck. */
  readonly doomMarks = signal<{ seat: DuelPlayerId; x: number; y: number; loss: number }[]>([]);
  private heldTimer?: ReturnType<typeof setTimeout>;
  private impactTimer?: ReturnType<typeof setTimeout>;
  /** A label floating over the tile the CPU just built on. */
  readonly cpuPing = signal<{ id: number; x: number; y: number; text: string; who: string; seat: DuelCpuId } | null>(null);
  /** Keeps the old phase while the last beam of a skipped replay is still seen. */
  private readonly heldPhase = signal<DuelPhase | null>(null);
  private phaseTimer?: ReturnType<typeof setTimeout>;
  /** The time of day on screen. During a replay it is the round the shown move was made in, not the one that has begun. */
  readonly shownPhase = computed<DuelPhase>(() => {
    const run = this.replay();
    return (run ? run.phases[Math.max(0, run.shown - 1)] : this.heldPhase()) ?? this.state();
  });
  readonly shownNight = computed(() => this.shownPhase().cycleStep >= 5);
  /** Rounds left until the next dawn when lightning can strike. Null before dygn 4 and once the match is over. */
  readonly doom = computed(() => {
    const { turnNumber, cycleStep } = this.shownPhase();
    return this.state().winner ? null : doomRounds(turnNumber, cycleStep);
  });
  /** The risk in percent that lightning strikes your own lighthouse at that dawn. */
  readonly boltRisk = computed(() => this.riskOf('player'));
  riskOf(seat: DuelPlayerId): number { return this.doom() === null ? 0 : Math.round(this.game.boltRisk(seat, this.state()) * 100); }
  /** The storm gathers the night before, and stays until the last bolt has fallen. */
  private readonly doomSky = computed(() => this.doomStriking() || (!this.state().winner && isDoomNight(this.shownPhase().turnNumber, this.shownPhase().cycleStep)));
  private lastHeart(): boolean { return this.game.lighthouseHealth('player', this.state()).hearts === 1; }
  doomLabel(): string {
    const rounds = this.doom();
    const when = rounds === 1 ? 'när den här rundan är slut' : `om ${rounds} rundor`;
    const risk = this.boltRisk();
    return `Blixten kan slå ner i gryningen ${when}. ${risk ? `Dina höga torn ger ${risk} % risk att den tar ett hjärta från din fyr` : this.lastHeart() ? 'Din fyr har ett hjärta kvar, och det tar blixten aldrig' : 'Din ö har inga höga torn, så din fyr går säker'}`;
  }
  /** Tapping the countdown spells it out. */
  explainDoom(): void { this.explain('Blixtrisk', `${this.doomLabel()}. Hjärtan som blixten tar går inte att laga.`, 'doom'); }
  readonly shownCycleLabel = computed(() => DUEL_CYCLE_LABELS[this.shownPhase().cycleStep - 1]);
  /** What the 3D board shows: the live state, minus CPU moves the replay has not reached yet. */
  readonly sceneView = computed<DuelGameState>(() => {
    const { cycleStep, turnNumber } = this.shownPhase();
    const state: DuelGameState = { ...this.state(), cycleStep, turnNumber };
    const run = this.replay();
    const before = this.replayBefore();
    const held = this.heldShot();
    /** Tiles still shown as they were, and the attacks nobody has seen yet. */
    const pending = new Map<number, DuelTile>();
    const unseen: AttackShot[] = [];
    if (run && before) {
      const spotsOf = (index: number) => [...(run.spots[index] ? [run.spots[index]] : []), ...(run.shots[index] ? shotSpots(run.shots[index]) : [])];
      for (let index = run.shown; index < run.lines.length; index += 1) {
        for (const spot of spotsOf(index)) pending.set(spotKey(spot), before[spot.row][spot.column]);
        const shot = run.shots[index];
        if (shot) unseen.push(shot);
      }
      // A ship setting out or a flask of fog changes nothing on land, so it must not give away what comes later.
      for (let index = 0; index < run.shown; index += 1) if (!['launch', 'fog'].includes(run.shots[index]?.kind ?? '')) for (const spot of spotsOf(index)) pending.delete(spotKey(spot));
    }
    if (held) {
      for (const spot of shotSpots(held.shot)) pending.set(spotKey(spot), held.before[spot.row][spot.column]);
      if (held.shot.kind === 'fog' || (held.shot.kind === 'landing' && run)) unseen.push(held.shot);
    }
    for (const hit of this.doomWaiting()) {
      const tile = state.grid[hit.row][hit.column];
      if (!tile.building || pending.has(spotKey(hit))) continue;
      const { wounds = 0, weathered = 0 } = tile.building;
      pending.set(spotKey(hit), { ...tile, building: { ...tile.building, wounds: Math.max(0, wounds - hit.loss), weathered: Math.max(0, weathered - hit.loss) } });
    }
    if (!pending.size) return state;
    // Rewind the ships: one that has landed is still at sea, one that has set out is still in harbour. Fog has not come yet.
    const players = { ...state.players };
    for (const shot of unseen.reverse()) {
      if (shot.kind === 'fog') {
        const victim = before?.[shot.at.row][shot.at.column].owner ?? held?.before[shot.at.row][shot.at.column].owner;
        if (victim && players[victim]) players[victim] = { ...players[victim], foggedUntil: undefined };
        continue;
      }
      const player = players[shot.by];
      if (!player || shot.kind === 'laser') continue;
      players[shot.by] = { ...player, bombShip: shot.kind === 'launch' ? null : { ...shot.at, target: shot.by, launchedAt: 0 } };
    }
    return { ...state, players, grid: state.grid.map((row) => row.map((tile) => pending.get(spotKey(tile)) ?? tile)) };
  });
  readonly hasProgress = computed(() => {
    const state = this.state();
    return !state.winner && (state.turnNumber > 1 || state.cycleStep > 1 || state.grid.flat().filter((tile) => tile.owner === 'player' && tile.building).length > 2);
  });
  readonly dayPhases = [0, 1, 2, 3, 4, 5];
  readonly contractStartDay = CONTRACT_START_DAY;
  readonly isletIncome = ISLET_INCOME;
  /** The battle die while it rolls and shows its result. */
  readonly dice = signal<{ id: number; rolling: boolean; won: boolean; name: string } | null>(null);
  private readonly diceCanvas = viewChild<ElementRef<HTMLCanvasElement>>('diceCanvas');
  private readonly injector = inject(Injector);
  private diceRoller?: DiceRoller;
  private replayTimer?: ReturnType<typeof setTimeout>;
  private bannerTimer?: ReturnType<typeof setTimeout>;
  private announceTimer?: ReturnType<typeof setTimeout>;
  readonly introSteps = INTRO_STEPS;
  readonly Math = Math;
  readonly introStep = signal<number | null>(null);
  readonly soundOn = signal(true);
  readonly lightMode = signal<LightMode>('auto');
  readonly lightVisible = computed(() => this.lightMode() === 'on' || (this.lightMode() === 'auto' && this.shownPhase().cycleStep >= 4));
  readonly hoverTile = signal<{ row: number; column: number } | null>(null);
  readonly hoverPreview = computed(() => {
    const tile = this.hoverTile();
    const type = this.selectedCardType;
    this.state();
    if (!tile || !type) return null;
    const preview = this.game.previewAt(tile.row, tile.column, type);
    const point = this.scene.projectTile(tile.row, tile.column);
    return preview && point ? { ...preview, ...point, name: DUEL_BUILDINGS[type].name } : null;
  });
  readonly floats = signal<{ id: number; items: FloatingDelta[] } | null>(null);
  private audio?: AudioContext;
  private previous?: { playerGoal: number; cpuGoal: number; damaged: number; buildings: number; cycle: number; winner: string | null; out: boolean };
  private floatTimer?: ReturnType<typeof setTimeout>;
  readonly placementCount = computed(() => {
    const cardIndex = this.selectedCardIndex();
    return cardIndex === null ? 0 : this.state().grid.flat().filter((tile) => this.game.canBuildAt(tile.row, tile.column, cardIndex)).length;
  });

  constructor() {
    // First, so that nothing else looks for a tile of the old match on the new board, which may be smaller.
    let swaps = this.game.matchSwaps();
    effect(() => {
      const now = this.game.matchSwaps();
      if (now === swaps) return;
      swaps = now;
      untracked(() => this.showOtherMatch());
    });
    effect(() => {
      const visible = this.lightVisible();
      this.state();
      this.scene.showLight(visible ? (row, column) => this.game.isProtectedAt(row, column) : null);
      this.scene.setNightActivity((row, column) => this.game.isWorkingAtNight(row, column));
    });
    effect(() => this.scene.setDoomSky(this.doomSky(), this.reducedMotion()));
    effect(() => this.reactToState(this.state()));
    // Online: the match starting closes the title, and the others' turns replay when yours comes back.
    effect(() => { if (this.online.inMatch()) this.titleOpen.set(false); });
    void this.online.resumeSaved();
    // Untracked, or every step of the replay would count as a reason to start it over.
    effect(() => { const run = this.game.onlineReplay(); if (run) untracked(() => this.startReplay(run.before, null, run.ahead)); });
    effect(() => { const refusal = this.game.onlineRefusal(); if (refusal) untracked(() => this.explain('Det gick inte', refusal.text, 'dusk')); });
    effect(() => { const roll = this.game.onlineDice(); if (roll) untracked(() => this.rollDice(roll.roll, roll.won, roll.name)); });
    effect(() => {
      const state = this.sceneView();
      const selected = this.selectedTile();
      const cardIndex = this.selectedCardIndex();
      this.scene.updateHighlights(state, selected, this.highlightType, ...this.highlightRules(cardIndex));
    });
  }

  get player() { return this.state().players.player; }
  get cpu() { return this.state().players.cpu; }
  get selectedTileData() { const { row, column } = this.selectedTile(); return this.state().grid[row][column]; }
  get selectedCardType(): BuildingType | null {
    const index = this.selectedCardIndex();
    return index === null ? null : this.player.hand[index]?.buildingType ?? null;
  }
  /** What the selected building is now, and what it becomes with one more upgrade. */
  get selectedForm() {
    const building = this.selectedTileData.building;
    return building ? buildingForm(building.type, building.level) : null;
  }
  get nextForm() {
    const building = this.selectedTileData.building;
    return building && this.canUpgrade ? buildingForm(building.type, building.level + 1) : null;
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
    if (!this.shownNight()) return 'Dagsljus';
    return this.game.isProtectedAt(this.selectedTile().row, this.selectedTile().column) ? 'Skyddad' : 'Oskyddad';
  }
  get hasHarbor() { return this.state().grid.flat().some((tile) => tile.owner === 'player' && tile.building?.type === 'harbor'); }
  get selectedOwnerLabel() {
    const tile = this.selectedTileData;
    if (tile.owner) return this.game.seatName(tile.owner);
    if (tile.zone === 'canal') return 'Kanal';
    if (tile.zone === 'sea') return 'Hav';
    if (tile.zone === 'land') return tile.home === 'player' ? 'Din bit av ön' : `${this.game.seatName(tile.home ?? 'cpu')}:s bit`;
    return tile.zone === 'cpu_half' ? 'Östra stranden' : 'Västra stranden';
  }

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.scene.initialize(this.boardCanvas.nativeElement, this.state(), (row, column) => this.chooseTile(row, column));
    this.scene.setHoverListener((tile) => this.hoverTile.set(tile));
    this.scene.showLight(this.lightVisible() ? (row, column) => this.game.isProtectedAt(row, column) : null);
    try {
      this.soundOn.set(localStorage.getItem(SOUND_KEY) !== 'off');
    } catch {
      // Storage is optional.
    }
  }

  ngOnDestroy(): void { this.cancelDoom(); this.scene.dispose(); this.diceRoller?.dispose(); }
  chooseTile(row: number, column: number): void {
    this.phoneMenu.set(null);
    this.selectedTile.set({ row, column });
    const weapon = this.aiming();
    if (weapon) {
      const blocker = this.game.targetBlocker(weapon, row, column);
      this.aimTarget.set(blocker ? null : { row, column });
      this.aimNote.set(blocker);
      this.refreshScene();
      return;
    }
    const cardIndex = this.selectedCardIndex();
    if (cardIndex === null && this.game.isletAt(row, column) !== null && !this.state().grid[row][column].building) {
      this.activeTab.set('rivalry');
      this.dockOpen.set(true);
      return;
    }
    this.tileSheetOpen.set(cardIndex === null);
    if (cardIndex !== null) {
      if (this.game.canBuildAt(row, column, cardIndex)) {
        this.game.buildAt(row, column, cardIndex);
        this.selectedCardIndex.set(null);
      } else {
        // With a mouse the reason is already beside the pointer. A finger has nothing to hover with.
        const reason = this.buildReason(row, column, cardIndex);
        if (this.hoverPreview()?.reason !== reason) this.explain(DUEL_BUILDINGS[this.player.hand[cardIndex].buildingType].name, reason, 'dusk');
      }
    }
    this.refreshScene();
  }
  /** Why the picked card cannot go on this tile. */
  private buildReason(row: number, column: number, cardIndex: number): string {
    if (this.state().phase !== 'player') return 'Vänta på din tur.';
    if (this.player.actionsRemaining < 1) return 'Inga handlingar kvar den här rundan.';
    return this.game.previewAt(row, column, this.player.hand[cardIndex].buildingType)?.reason ?? '';
  }
  chooseCard(index: number): void {
    this.stopAiming();
    this.selectedCardIndex.set(this.selectedCardIndex() === index ? null : index);
    const card = this.player.hand[index];
    if (this.selectedCardIndex() !== null && card) this.game.status.set(`Valt kort: ${DUEL_BUILDINGS[card.buildingType].name}. Välj en markerad ruta.`);
    this.refreshScene();
  }
  /** On phones the building card opens as a sheet when a tile is tapped. */
  readonly tileSheetOpen = signal(false);
  maxLevel(type: BuildingType): number { return DUEL_BUILDINGS[type].maxLevel ?? 3; }
  levelSteps(type: BuildingType): number[] { return Array.from({ length: this.maxLevel(type) }, (_, index) => index + 1); }
  get nextOutput() { const { row, column } = this.selectedTile(); return this.game.nextLevelOutput(row, column); }
  costItems(cost: Partial<Record<ResourceKey, number>>): { key: ResourceKey; have: number; need: number }[] {
    return (Object.entries(cost) as [ResourceKey, number][]).filter(([, need]) => need > 0)
      .map(([key, need]) => ({ key, need, have: this.player.resources[key] ?? 0 }));
  }
  outputItems(output: Partial<Record<ResourceKey, number>>): { key: ResourceKey; value: number }[] {
    return (Object.entries(output) as [ResourceKey, number][]).map(([key, value]) => ({ key, value }));
  }
  toggleResource(key: ResourceKey): void { this.openResource.update((open) => (open === key ? null : key)); }
  buildingName(building: BuildingInstance): string { return buildingForm(building.type, building.level).name; }
  /** Every kind of building that makes a material, the easiest to get first. */
  sourcesOf(key: ResourceKey): { name: string; from: string }[] {
    return (Object.keys(DUEL_BUILDINGS) as BuildingType[]).flatMap((type) => {
      const level = this.levelSteps(type).find((step) => buildingForm(type, step).produces[key]);
      if (!level || type === 'bridge') return [];
      const steps = level > 1 ? `bygg om ${buildingForm(type, level - 1).name}` : '';
      const tech = DUEL_BUILDINGS[type].requiresTech;
      const locked = tech && !this.player.techs[tech] ? `kräver ${DUEL_TECHS[tech].name}` : '';
      return [{ name: buildingForm(type, level).name, from: [steps, locked].filter(Boolean).join(', '), rank: level * 100 - (buildingForm(type, level).produces[key] ?? 0) }];
    }).sort((a, b) => a.rank - b.rank).slice(0, 3);
  }
  previewRenovation(on: boolean): void {
    const { row, column } = this.selectedTile();
    this.scene.showScaffold(on && this.game.canUpgradeAt(row, column) ? { row, column } : null);
  }
  toggleQuest(): void { this.questOpen.update((open) => !open); this.phoneMenu.set(null); }
  /** Only phones show the two buttons that call this. The tabs button also closes an open panel. */
  togglePhoneMenu(menu: 'tabs' | 'weapons'): void {
    const open = this.phoneMenu() === menu || (menu === 'tabs' && this.dockOpen());
    this.dockOpen.set(false);
    this.questOpen.set(false);
    this.phoneMenu.set(open ? null : menu);
  }
  setTab(tab: PanelTab): void {
    this.phoneMenu.set(null);
    if (this.activeTab() === tab && this.dockOpen()) this.dockOpen.set(false);
    else {
      this.activeTab.set(tab);
      this.dockOpen.set(true);
      // Start the long research chain at the step you have reached.
      if (tab === 'research') setTimeout(() => document.querySelector('.row-card.tech.key')?.scrollIntoView({ block: 'center' }));
    }
  }

  // Title screen -------------------------------------------------------------
  continueGame(): void {
    this.titleOpen.set(false);
    this.showPhaseBanner();
    this.maybeShowIntro();
  }
  startFromTitle(difficulty: DuelDifficulty): void {
    this.newMatch(difficulty, this.newMatchSeats());
    this.titleOpen.set(false);
    this.titleStage.set('menu');
    this.showPhaseBanner();
    this.maybeShowIntro();
  }
  openTitle(): void {
    this.titleStage.set('menu');
    this.titleOpen.set(true);
  }
  private maybeShowIntro(): void {
    try { if (!localStorage.getItem(INTRO_KEY)) this.introStep.set(0); } catch { this.introStep.set(0); }
  }

  /** Big centered banner for the phase that just began. */
  private showPhaseBanner(): void {
    clearTimeout(this.announceTimer);
    const state = this.state();
    const step = state.cycleStep;
    let banner: Omit<PhaseBanner, 'id' | 'ms'>;
    if (step === 5) banner = { title: 'Natten faller', sub: `Dygn ${state.turnNumber} · bara upplysta byggnader arbetar`, tone: 'night' };
    else if (step === 6) banner = state.turnNumber >= 3
      ? { title: 'Stormnatt', sub: this.player.techs.storm_catcher ? 'Stormfångaren skyddar dina byggnader' : 'Oupplysta byggnader skadas när rundan slutar', tone: 'storm' }
      : { title: 'Natt 2', sub: 'Sista nattrundan innan gryningen', tone: 'night' };
    else if (step === 4) banner = { title: 'Skymning', sub: `Natten kräver ${this.formatCost(this.upkeep())} per runda`, tone: 'dusk' };
    else banner = { title: step === 1 ? `Dygn ${state.turnNumber}` : `Dag ${step}`, sub: step === 1 ? (state.contract?.postedTurn === state.turnNumber ? `Kungligt uppdrag: ${state.contract.name}` : 'Gryningen bryter · ny dag på ön') : `${3 - step + 2} rundor kvar till natten`, tone: 'day' };
    if (step === 5 && isDoomNight(state.turnNumber, step)) {
      const risk = this.boltRisk();
      banner = { title: 'Domedagsnatt', sub: risk ? `${risk} % risk att blixten slår ner i din fyr i gryningen` : `Blixten söker höga torn i gryningen · ${this.lastHeart() ? 'ditt sista hjärta tar den aldrig' : 'din ö har inga'}`, tone: 'doom' };
      this.playBoom(0.2, true);
    } else if (step >= 4 && !this.weaponReason('laser')) banner.sub = 'Fyrlasern är laddad · tryck på Laser och välj ett mål';
    else if (this.player.techs.beacon_laser && this.game.isFogged('player', state)) banner.sub = `Dimman ligger över din fyr · lasern är släckt ${this.game.fogSpan('player', state)}`;
    if (step === 1 && state.doom?.turn === state.turnNumber) {
      const { hits } = state.doom;
      const struck = hits.map((hit) => (hit.seat === 'player' ? 'din fyr' : `fyren hos ${this.game.seatName(hit.seat, state)}`)).join(' och ');
      banner = { title: 'Blixten slog ner', sub: `Den tog ett hjärta från ${struck}`, tone: 'doom' };
    } else if (step === 1 && state.turnNumber >= DOOM_DAY) banner.sub = 'Blixten missade alla fyrar den här gången';
    else if (step === 1 && state.turnNumber === DOOM_DAY - 1) banner.sub = 'Från nästa gryning kan blixten slå ner i höga torn';
    this.showBanner(banner);
  }
  /** Your turn begins: the weather strikes first when it is due, and then the banner says what happened. */
  private announcePhase(): void {
    if (this.doomWaiting().length) this.strikeDoom(() => this.showPhaseBanner());
    else this.showPhaseBanner();
  }
  /** Holds back what the weather did at dawn until it can be shown. */
  private holdDoom(): void {
    this.cancelDoom();
    const { doom, turnNumber, cycleStep } = this.state();
    if (!doom || doom.turn !== turnNumber || cycleStep !== 1) return;
    this.doomWaiting.set(doom.hits);
  }
  /** A bolt for every lighthouse struck, a heart that breaks over it, and then whatever comes next. */
  private strikeDoom(then: () => void): void {
    const hits = this.doomWaiting();
    this.doomStriking.set(true);
    const falls = this.scene.playDoom(hits, this.reducedMotion());
    hits.forEach((hit, index) => {
      this.playBoom(falls[index] / 1000, true);
      this.doomTimers.push(setTimeout(() => {
        const point = this.scene.projectTile(hit.row, hit.column, 2.4);
        if (point && hit.loss) this.doomMarks.update((marks) => [...marks, { seat: hit.seat, x: Math.min(window.innerWidth - 66, Math.max(66, point.x)), y: point.y, loss: hit.loss }]);
        this.doomWaiting.update((waiting) => waiting.filter((other) => other !== hit));
        this.refreshScene();
      }, falls[index]));
    });
    this.doomTimers.push(setTimeout(() => { this.cancelDoom(); then(); }, Math.max(...falls) + 1900));
  }
  private cancelDoom(): void {
    this.doomTimers.forEach(clearTimeout);
    this.doomTimers = [];
    this.doomWaiting.set([]);
    this.doomMarks.set([]);
    this.doomStriking.set(false);
  }
  /** Answers a tap in words, and stays long enough to be read. */
  private explain(title: string, sub: string, tone: BannerTone): void {
    this.showBanner({ title, sub, tone }, Math.min(6000, 1500 + sub.length * 45));
  }
  private showBanner(banner: Omit<PhaseBanner, 'id' | 'ms'>, ms = 1700): void {
    this.banner.set({ id: Date.now(), ms, ...banner });
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.banner.set(null), ms);
  }

  /** Plays the CPU's moves back one line at a time, then announces the new phase. */
  private startReplay(before: DuelTile[][], ownLanding: AttackShot | null = null, ahead: DuelPlayerId[] = []): void {
    const state = this.state();
    this.holdDoom();
    if (state.winner) {
      // The blow that ended the match is worth seeing before the last word.
      const last = state.lastShot;
      if (last?.razed || last?.kind === 'landing') this.showOwnShot(last, before);
      return;
    }
    const lines = state.cpuLog.length ? this.cpuLines() : [this.game.cpuSeats(state).length > 1 ? 'Datorerna passade.' : 'CPU passade.'];
    const actors = state.cpuLog.length ? lines.map((_, index) => state.cpuActors?.[index] ?? 'cpu') : ['cpu' as const];
    const spots = state.cpuLog.length ? lines.map((_, index) => state.cpuSpots?.[index] ?? null) : [null];
    const shots = lines.map((_, index) => state.cpuShots?.[index] ?? null);
    clearTimeout(this.replayTimer);
    clearTimeout(this.heldTimer);
    clearTimeout(this.announceTimer);
    this.scene.dropLaserScene();
    this.releasePhase();
    this.replayBefore.set(before);
    this.heldShot.set(ownLanding && { shot: ownLanding, before });
    this.replay.set({ lines, spots, shots, actors, phases: replayPhases(actors, state, ahead), shown: 0, tempo: state.cpuTempo });
    this.refreshScene();
    this.replayTimer = setTimeout(() => this.stepReplay(), this.showStorm(before) + 650 * this.replayPace());
  }
  /** Shows what the storm did to your buildings as the round ended. Returns the milliseconds it takes. */
  private showStorm(before: DuelTile[][]): number {
    const struck = this.state().grid.flat().filter((tile) => tile.owner === 'player' && tile.building?.damaged && tile.building.damagedBy?.cause === 'storm'
      && !before[tile.row][tile.column].building?.damaged);
    if (!struck.length) return 0;
    const names = struck.map((tile) => this.buildingName(tile.building!));
    this.scene.playStorm(struck, this.reducedMotion());
    this.playBoom(0.3, true);
    this.showBanner({
      title: 'Stormen slog till',
      sub: `${names.length > 2 ? `${names.length} byggnader` : names.join(' och ')} skadades utanför fyrens ljus`,
      tone: 'storm',
    });
    return 1900;
  }
  private stepReplay(): void {
    const current = this.replay();
    if (!current) return;
    if (current.shown >= current.lines.length) { this.finishReplay(); return; }
    const spot = current.spots[current.shown];
    const shot = current.shots[current.shown];
    this.replay.set({ ...current, shown: current.shown + 1 });
    if (shot) {
      const pace = Math.max(0.7, this.replayPace());
      const impact = this.showShot(shot, pace);
      this.impactTimer = setTimeout(() => {
        this.refreshScene();
        if (spot) this.pingReplay(current, spot);
      }, impact);
      this.replayTimer = setTimeout(() => this.stepReplay(), impact + 1150 * pace);
      return;
    }
    if (spot) {
      // Show the building landing on the CPU island with a burst and a label over it.
      this.refreshScene();
      this.scene.triggerPlacementEffect(spot.row, spot.column, SEAT_BURST[current.actors[current.shown]] ?? '#e0603c');
      this.pingReplay(current, spot);
      this.playTones([220, 294], 0.07, 'triangle');
    } else {
      this.playTones([294 + current.shown * 30], 0.05, 'sine');
    }
    this.replayTimer = setTimeout(() => this.stepReplay(), (spot ? 1150 : 520) * this.replayPace());
  }
  /** A label over the tile the move at current.shown happened on. */
  private pingReplay(current: CpuReplay, spot: BoardSpot): void {
    const point = this.scene.projectTile(spot.row, spot.column);
    const actor = current.actors[current.shown];
    const text = current.lines[current.shown].replace(/\.$/, '').replace(/^CPU \d: /, '');
    if (point) this.cpuPing.set({ id: Date.now(), x: point.x, y: point.y, text, who: this.game.seatName(actor), seat: actor });
  }
  /** With several CPUs there are many more moves to watch, so each one shows for a shorter time. */
  private replayPace(): number {
    const count = this.game.cpuSeats().length;
    return count > 2 ? 0.5 : count > 1 ? 0.65 : 1;
  }
  finishReplay(): void {
    const run = this.replay();
    if (!run) return;
    // Skipping the replay still shows the last beam, or it would only be seen as damage out of nowhere.
    const skippedAt = run.shots.map((shot, index) => index >= run.shown && shot?.kind === 'laser').lastIndexOf(true);
    const skippedLaser = run.shots[skippedAt];
    clearTimeout(this.replayTimer);
    clearTimeout(this.impactTimer);
    if (skippedLaser) {
      this.heldPhase.set(run.phases[skippedAt]);
      this.phaseTimer = setTimeout(() => { this.releasePhase(); this.refreshScene(); }, 1900);
    }
    this.replay.set(null);
    this.replayBefore.set(null);
    this.cpuPing.set(null);
    this.refreshScene();
    // Your own bomb ship arrives when your turn begins.
    const held = this.heldShot();
    if (!held && !skippedLaser) {
      this.announcePhase();
      return;
    }
    // Let it be seen before the banner covers the board.
    if (skippedLaser) this.showShot(skippedLaser, 1);
    if (held) this.showOwnShot(held.shot, held.before);
    clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => this.announcePhase(), 1900);
  }
  private releasePhase(): void {
    clearTimeout(this.phaseTimer);
    this.heldPhase.set(null);
  }
  upgrade(): void {
    const { row, column } = this.selectedTile();
    this.scene.showScaffold(null);
    if (this.game.upgradeAt(row, column)) {
      this.playTones([392, 523, 659, 784], 0.08, 'triangle');
    }
    this.refreshScene();
  }
  demolish(): void { const { row, column } = this.selectedTile(); this.game.demolishAt(row, column); this.refreshScene(); }
  research(key: DuelTechKey): void {
    if (this.game.unlockTech(key)) {
      const act = this.researchActs.find((group) => group.steps.at(-1)?.key === key)?.act;
      // Undoing the research and doing it again does not earn a second show.
      if (act && !this.scenesSeen.has(act)) {
        this.scenesSeen.add(act);
        this.playScene(act);
        return;
      }
      const weapon = this.weapons.find((entry) => entry.tech === key);
      if (weapon) {
        // The panel covers the board where the new button has just appeared.
        if (this.weaponInUse(weapon.key)) this.dockOpen.set(false);
        this.showBanner({ title: weapon.ready, sub: weapon.intro, tone: 'dusk' });
      }
    }
    this.refreshScene();
  }
  // Cutscenes ----------------------------------------------------------------
  /** The cutscene playing now. Only the person who did the research sees it. */
  readonly cutscene = signal<ResearchAct | null>(null);
  private readonly scenesSeen = new Set<ResearchAct>();
  actDone(steps: { key: DuelTechKey }[]): boolean { return steps.every((step) => this.player.techs[step.key]); }
  playScene(act: ResearchAct): void {
    this.cutscene.set(act);
    this.scene.setPaused(true);
  }
  /** The lighthouse changes its looks once the scene is over and the board is in view again. */
  closeScene(): void {
    this.cutscene.set(null);
    this.scene.setPaused(false);
    this.refreshScene();
  }
  sceneSound(frame: number): void {
    switch (`${this.cutscene()}.${frame}`) {
      case '1.0': this.playTones([392, 494, 587, 494, 440, 392], 0.2, 'triangle'); break;
      case '1.1': this.playTones([1760, 1319, 988, 740], 0.07, 'square', 1.2); break;
      case '1.2': this.playTones([220, 440, 880, 1760, 880, 1760], 0.06, 'sawtooth'); break;
      case '2.0': this.playTones([147, 165, 147, 175, 147, 196, 147, 220], 0.13, 'sawtooth'); break;
      case '2.1': this.playBoom(0, true); break;
      case '2.2': this.playTones([523, 440, 554, 466, 587, 494, 622, 523], 0.11, 'square', 0.9); break;
      case '3.0': this.playBoom(0, true); this.playTones([65, 69, 73, 78, 82, 87, 92, 98], 0.24, 'sawtooth'); break;
      case '3.1': this.playTones([330, 311, 330, 311], 0.3, 'triangle'); this.playTones([1047], 0.2, 'square', 2.5); break;
      case '3.2': this.playTones([220, 440, 880, 1760, 1760, 1320, 990, 660], 0.09, 'sawtooth', 0.4); this.playBoom(1.4, true); break;
    }
  }
  fulfillShip(id: number): void { this.game.fulfillShip(id); }
  readonly market = BLACK_MARKET;
  readonly marketGoods = Object.keys(BLACK_MARKET) as ResourceKey[];
  marketBlocker(key: ResourceKey): string { return this.game.marketBlocker(key, 'player', this.state()); }
  buyGoods(key: ResourceKey): void {
    if (this.game.buyGoods(key)) this.playTones([988, 1319], 0.06, 'triangle');
    this.refreshScene();
  }
  deliverContract(): void { if (this.game.deliverContract()) this.playTones([523, 659, 784, 1047], 0.08, 'triangle'); }
  claimIslet(index: number): void {
    const name = this.state().islets[index]?.name ?? '';
    const result = this.game.claimIslet(index);
    if (result && result.roll !== null) this.rollDice(result.roll, result.won, name);
    else if (result) this.playTones([392, 523, 659], 0.08, 'triangle');
    this.refreshScene();
  }
  /** Throws the 3D four-sided die. It tumbles, bounces and lands on a crown (victory) or a cross (defeat). */
  private rollDice(_face: number, won: boolean, name: string): void {
    this.diceRoller?.dispose();
    this.diceRoller = undefined;
    const id = Date.now();
    this.dice.set({ id, rolling: true, won, name });
    const settle = () => {
      if (this.dice()?.id !== id) return;
      this.dice.set({ id, rolling: false, won, name });
      this.playTones(won ? [392, 523, 659, 784] : [330, 262, 196], 0.09, won ? 'triangle' : 'sawtooth');
    };
    afterNextRender({ read: () => {
      const canvas = this.diceCanvas()?.nativeElement;
      if (!canvas) { settle(); return; }
      try {
        this.diceRoller = new DiceRoller(canvas);
        this.diceRoller.roll(won, (strength) => this.playTones([150 + strength * 120, 110], 0.03 + strength * 0.03, 'square'), settle);
      } catch {
        // Without WebGL the result is shown straight away.
        settle();
      }
    } }, { injector: this.injector });
  }
  closeDice(): void {
    if (this.dice()?.rolling) return;
    this.diceRoller?.dispose();
    this.diceRoller = undefined;
    this.dice.set(null);
  }
  // Stations on the islets
  readonly stations = Object.entries(ISLET_STATIONS).map(([key, station]) => ({ key: key as IsletStation, ...station }));
  readonly stationInfo = ISLET_STATIONS;
  /** The islet whose list of stations is open. */
  readonly stationPick = signal<number | null>(null);
  salvageFor(seat: DuelPlayerId) { return this.game.salvage(seat, this.state()); }
  stationBlocker(index: number, station: IsletStation): string { return this.game.stationBlocker(index, station, 'player', this.state()); }
  stationLocked(station: IsletStation): boolean { return !this.player.techs[ISLET_STATIONS[station].tech]; }
  /** The first station is one research step into the first act, so there is nothing to pick before that. */
  readonly stationsOpen = computed(() => { const { techs } = this.state().players.player; return this.stations.some((station) => techs[station.tech]); });
  buildStation(index: number, station: IsletStation): void {
    if (this.game.buildStation(index, station)) {
      this.stationPick.set(null);
      this.playTones([330, 440, 554, 659], 0.07, 'triangle');
    }
    this.refreshScene();
  }
  isletCost(index: number) { return this.game.isletClaimCost(index, this.state()); }
  isletBlocker(index: number): string { return this.game.isletBlocker(index, 'player', this.state()); }
  openEndTurnDialog(): void {
    this.stopAiming();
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

  /** True while discarded cards fly out of the hand before the round ends. */
  readonly tossing = signal(false);
  confirmEndTurn(): void {
    if (this.tossing()) return;
    if (this.discardSelection().length && !this.reducedMotion()) {
      this.tossing.set(true);
      this.playTones([523, 392], 0.06, 'sine');
      setTimeout(() => { this.tossing.set(false); this.finishEndTurn(); }, 420);
      return;
    }
    this.finishEndTurn();
  }
  reducedMotion(): boolean {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }
  private finishEndTurn(): void {
    const indices = this.discardSelection();
    this.showDiscardDialog.set(false);
    this.discardSelection.set([]);
    const before = { ...this.player.resources };
    const boardBefore = structuredClone(this.state().grid);
    const lastSeen = this.state().lastShot?.id ?? 0;
    if (this.game.endTurn(indices)) {
      this.showFloats(before);
      const latest = this.state().lastShot;
      this.startReplay(boardBefore, latest && latest.id > lastSeen && latest.by === 'player' && latest.kind === 'landing' ? latest : null);
    }
    this.refreshScene();
  }

  undo(): void {
    if (this.game.undo()) {
      this.selectedCardIndex.set(null);
      this.refreshScene();
    }
  }

  // Introduction -------------------------------------------------------------
  openIntro(): void { this.introStep.set(0); }
  nextIntro(): void {
    const step = this.introStep();
    if (step === null) return;
    if (step + 1 < INTRO_STEPS.length) this.introStep.set(step + 1);
    else this.closeIntro();
  }
  closeIntro(): void {
    this.introStep.set(null);
    try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* private mode */ }
  }

  // Light, sound, floating numbers ------------------------------------------
  cycleLightMode(): void {
    const order: LightMode[] = ['auto', 'on', 'off'];
    this.lightMode.set(order[(order.indexOf(this.lightMode()) + 1) % order.length]);
  }
  lightModeLabel(): string { return { auto: 'Fyrljus: auto', on: 'Fyrljus: på', off: 'Fyrljus: av' }[this.lightMode()]; }

  toggleSound(): void {
    this.soundOn.set(!this.soundOn());
    try { localStorage.setItem(SOUND_KEY, this.soundOn() ? 'on' : 'off'); } catch { /* private mode */ }
    if (this.soundOn()) this.playTones([660, 880], 0.09);
  }

  floatFor(key: ResourceKey): FloatingDelta | undefined { return this.floats()?.items.find((item) => item.key === key); }

  private showFloats(before: Record<ResourceKey, number>): void {
    const after = this.player.resources;
    const items: FloatingDelta[] = [];
    for (const key of this.resourceRows) {
      const delta = this.inStore(after[key]) - this.inStore(before[key]);
      if (delta !== 0) items.push({ key, negative: delta < 0, label: this.signed(delta) });
    }
    this.floats.set({ id: Date.now(), items });
    clearTimeout(this.floatTimer);
    this.floatTimer = setTimeout(() => this.floats.set(null), 2400);
  }

  /** Plays sounds and vibrates when something important happens in the match. */
  private reactToState(state: DuelGameState): void {
    const tiles = state.grid.flat();
    const current = {
      playerGoal: state.players.player.goalIndex,
      cpuGoal: state.players.cpu.goalIndex,
      damaged: tiles.filter((tile) => tile.owner === 'player' && tile.building?.damaged).length,
      buildings: tiles.filter((tile) => tile.owner === 'player' && tile.building).length,
      cycle: state.cycleStep,
      winner: state.winner,
      out: !!state.players.player.out,
    };
    const previous = this.previous;
    this.previous = current;
    if (!previous || !isPlatformBrowser(this.platformId)) return;
    if (current.out && !previous.out && !current.winner) this.showBanner({ title: 'Din fyr har fallit', sub: 'Du är ute, men kan se hur det går för de andra', tone: 'storm' });
    if (current.winner && !previous.winner) {
      if (current.winner === 'player') this.cue([523, 659, 784, 1047], 0.16, [80, 60, 80, 60, 200]);
      else this.cue([392, 330, 262], 0.22, [300]);
    } else if (current.playerGoal > previous.playerGoal) this.cue([523, 659, 784], 0.13, [60, 40, 120]);
    else if (current.damaged > previous.damaged) this.cue([98, 82, 73], 0.25, [180, 60, 180], 'sawtooth');
    else if (current.cpuGoal > previous.cpuGoal) this.cue([330, 262], 0.18, [120]);
    else if (current.cycle === 5 && previous.cycle !== 5) this.cue([440, 349, 294], 0.2);
    else if (current.buildings > previous.buildings) this.cue([392, 523], 0.08, [25]);
  }

  private cue(frequencies: number[], step: number, vibration?: number[], type: OscillatorType = 'triangle'): void {
    this.playTones(frequencies, step, type);
    if (this.soundOn() && vibration && typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(vibration);
  }

  private playTones(frequencies: number[], step: number, type: OscillatorType = 'triangle', delay = 0): void {
    if (!this.soundOn() || typeof AudioContext === 'undefined') return;
    try {
      this.audio ??= new AudioContext();
      const start = this.audio.currentTime + delay;
      frequencies.forEach((frequency, index) => {
        const oscillator = this.audio!.createOscillator();
        const gain = this.audio!.createGain();
        oscillator.type = type;
        oscillator.frequency.value = frequency;
        const at = start + index * step;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + step * 1.6);
        oscillator.connect(gain).connect(this.audio!.destination);
        oscillator.start(at);
        oscillator.stop(at + step * 1.7);
      });
    } catch {
      // Audio is optional.
    }
  }

  /** A rumble of filtered noise for an explosion. */
  private playBoom(delay: number, big: boolean): void {
    if (!this.soundOn() || typeof AudioContext === 'undefined') return;
    try {
      this.audio ??= new AudioContext();
      const length = big ? 1.1 : 0.7;
      const buffer = this.audio.createBuffer(1, Math.ceil(this.audio.sampleRate * length), this.audio.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let index = 0; index < samples.length; index += 1) samples[index] = (Math.random() * 2 - 1) * (1 - index / samples.length) ** 2;
      const source = this.audio.createBufferSource();
      source.buffer = buffer;
      const filter = this.audio.createBiquadFilter();
      filter.type = 'lowpass';
      const at = this.audio.currentTime + delay;
      filter.frequency.setValueAtTime(big ? 900 : 700, at);
      filter.frequency.exponentialRampToValueAtTime(60, at + length);
      const gain = this.audio.createGain();
      gain.gain.value = big ? 0.5 : 0.35;
      source.connect(filter).connect(gain).connect(this.audio.destination);
      source.start(at);
    } catch {
      // Audio is optional.
    }
  }

  /** Your lighthouse: hearts left and hearts at most. */
  readonly health = computed(() => this.shownHealth('player', this.state()));
  /** Hearts as the screen should show them: those the weather is about to take are still there. */
  private shownHealth(seat: DuelPlayerId, state: DuelGameState): LighthouseHealth {
    const health = this.game.lighthouseHealth(seat, state);
    const coming = this.doomWaiting().find((hit) => hit.seat === seat);
    // A lighthouse that has fallen since then is gone from the board already.
    if (coming && !health.most) return { hearts: coming.loss, most: coming.loss, gone: 0 };
    return coming ? { ...health, hearts: health.hearts + coming.loss, gone: Math.max(0, health.gone - coming.loss) } : health;
  }
  /** The hearts of the lighthouse on the chosen tile. */
  get selectedHealth() {
    const tile = this.selectedTileData;
    return tile.building?.type === 'lighthouse' && tile.owner ? this.shownHealth(tile.owner, this.state()) : null;
  }
  readonly mendCost = MEND_COST;
  mendBlocker(): string { return this.game.mendBlocker('player', this.state()); }
  /** How the match ended, in one line. */
  finaleText(): string {
    const { winner, verdict } = this.state();
    if (!winner) return '';
    if (verdict) return this.verdictText(verdict);
    return winner === 'player' ? 'Din fyr är den enda som lyser över skärgården.' : `Din fyr har fallit. ${this.game.seatName(winner)} härskar över skärgården.`;
  }
  /** Why the winner won when the match ran out of rounds or time. */
  private verdictText({ limit, by, standings }: Verdict): string {
    const [first, second] = standings;
    const name = (row: VerdictRow) => this.game.seatName(row.seat);
    const hearts = (count: number) => `${count} ${count === 1 ? 'hjärta' : 'hjärtan'}`;
    const stop = limit.unit === 'hours' ? `Tiden tog slut efter ${limit.count} timmar.` : `Runda ${limit.count} var den sista.`;
    const intro = `${stop} Då vinner den som har flest hjärtan kvar.`;
    if (by === 'hearts') return `${intro} ${name(first)} hade ${hearts(first.hearts)} och ${second.seat === 'player' ? 'du' : name(second)} ${second.hearts}.`;
    const tied = standings.filter((row) => row.hearts === first.hearts);
    // "du" goes first, so the sentence starts with a capital letter whoever is in it.
    const names = tied.map(name).sort((a, b) => Number(b === 'Du') - Number(a === 'Du'));
    const equal = `${intro} ${names.slice(0, -1).join(', ')} och ${names.at(-1)} hade lika många, ${first.hearts} var.`;
    if (by === 'level') return `${equal} Då avgör högsta fyren: ${name(first)} vann med nivå ${first.level} mot ${second.level}.`;
    if (by === 'buildings') return `${equal} Fyrarna var också lika höga. Då avgör flest hela byggnader: ${name(first)} vann med ${first.buildings} mot ${second.buildings}.`;
    return `${equal} Fyrarna var lika höga och de hela byggnaderna lika många. Då vinner den som spelar senast i rundan, för den som börjar har en fördel: ${name(first)} vann.`;
  }
  /** What damaged a building, and what would have stopped it. */
  damageStory(building: BuildingInstance): string {
    const { cause, by } = building.damagedBy ?? {};
    const who = by && by !== 'player' ? `${this.game.seatName(by)}:s` : 'Din';
    if (cause === 'storm') return 'Stormen slog ner här natt 2, för byggnaden låg utanför fyrens ljus. Höj fyrtornet så att ljuset når hit, eller forska Stormfångare.';
    if (cause === 'laser') return `${who} fyrlaser träffade den. En laddad spegelsköld i närheten stoppar strålen.`;
    if (cause === 'bomb') return `${who === 'Din' ? 'Ditt' : who} bombskepp träffade den. ${building.type === 'harbor' ? 'Ett bomnät stoppar nästa.' : 'En minstation på en holme sänker nästa.'}`;
    if (cause === 'mirror') return 'En laserstråle studsade på en prismasköld och träffade den som sköt.';
    return 'Den skadades i en storm eller ett anfall.';
  }
  /** Opens your damaged buildings one at a time, so they can be repaired. */
  showDamaged(): void {
    const damaged = this.game.damagedBuildings();
    if (!damaged.length) return;
    const { row, column } = this.selectedTile();
    const current = damaged.findIndex((tile) => tile.row === row && tile.column === column);
    const next = damaged[(current + 1) % damaged.length];
    this.selectedCardIndex.set(null);
    this.dockOpen.set(false);
    this.phoneMenu.set(null);
    this.selectedTile.set({ row: next.row, column: next.column });
    this.tileSheetOpen.set(true);
  }
  repair(): void {
    const { row, column } = this.selectedTile();
    if (this.game.repairAt(row, column)) {
      this.scene.triggerPlacementEffect(row, column, '#7fd49a');
      this.playTones([330, 440, 554], 0.07, 'triangle');
    }
    this.refreshScene();
  }
  // Weapons and defences ----------------------------------------------------
  readonly weaponCosts = WEAPON_COSTS;
  readonly netCost = NET_COST;
  /** The weapon being aimed, and the building picked for it. Firing asks for one more tap, since it cannot be undone. */
  readonly aiming = signal<DuelWeapon | null>(null);
  readonly aimTarget = signal<{ row: number; column: number } | null>(null);
  /** Why the building tapped last cannot be hit. */
  readonly aimNote = signal('');
  readonly weapons: { key: DuelWeapon; tech: DuelTechKey; icon: string; label: string; name: string; aim: string; fire: string; ready: string; note: string; intro: string }[] = [
    { key: 'laser', tech: 'beacon_laser', icon: '☀', label: 'Laser', name: 'Fyrlaser', aim: 'Sikta med lasern', fire: 'Skjut', ready: 'Fyrlasern är din', intro: 'Skjut i skymning och natt med knappen Laser på kartan', note: 'Skjuter direkt, i skymning och natt. Från fyrnivå 6 även på dagen, men då tar den bara ett hjärta. Ett skott per runda.' },
    { key: 'bomb', tech: 'bomb_ship', icon: '✹', label: 'Bomb', name: 'Bombskepp', aim: 'Skicka bombskepp', fire: 'Skicka', ready: 'Bombskeppen är dina', intro: 'Skicka skepp med knappen Bomb på kartan', note: 'Når broar och alla byggnader intill vatten. Framme när din nästa tur börjar.' },
    { key: 'fog', tech: 'storm_catcher', icon: '☁', label: 'Dimma', name: 'Dimma på flaska', aim: 'Släpp ut dimma', fire: 'Kasta', ready: 'Dimma på flaska är din', intro: 'Släck en motståndares laser i två rundor, så fort någon har en', note: 'Släcker en motståndares laser i två rundor. Samma fyr kan bara dimmas vartannat dygn.' },
  ];
  weaponInfo(weapon: DuelWeapon) { return this.weapons.find((entry) => entry.key === weapon)!; }
  /** True when a weapon has its place on the board. Fog has nothing to do before a rival has a laser. */
  weaponInUse(weapon: DuelWeapon): boolean {
    return !!this.player.techs[this.weaponInfo(weapon).tech]
      && (weapon !== 'fog' || this.rivals().some((rival) => !rival.out && this.state().players[rival.id]?.techs.beacon_laser));
  }
  /** The arms race starts for you when anyone at the table can shield themselves. */
  readonly armsOpen = computed(() => Object.values(this.state().players).some((player) => player.techs.mirror_shield));
  readonly ownShields = computed(() => this.state().grid.flat().filter((tile) => tile.owner === 'player' && tile.building?.type === 'mirror_shield'));
  readonly ownHarbors = computed(() => this.state().grid.flat().filter((tile) => tile.owner === 'player' && tile.building?.type === 'harbor'));
  /** Bomb ships on their way to you. */
  readonly incoming = computed(() => {
    const state = this.state();
    return state.seats.flatMap((seat) => {
      const ship = state.players[seat]?.bombShip;
      const tile = ship && state.grid[ship.row][ship.column];
      const building = tile?.owner === 'player' && tile.building;
      return ship?.target === 'player' && building
        ? [{ from: this.game.seatName(seat, state), name: this.buildingName(building), harbor: building.type === 'harbor', row: ship.row, column: ship.column }] : [];
    });
  });
  /** What the picked shot would do, in words. */
  readonly aimForecast = computed(() => {
    const weapon = this.aiming();
    const at = this.aimTarget();
    const state = this.state();
    const tile = at && state.grid[at.row][at.column];
    if (!weapon || !tile?.building) return null;
    if (weapon === 'fog') return { name: `Fyren · ${this.game.seatName(tile.owner!)}`, effect: this.game.isFogWasted(tile.owner!, 'player', state) ? 'Lättar före mörkret. Vänta tills det skymmer.' : 'Lasern släcks i två rundor.', stopped: false };
    const destroys = tile.building.damaged || (weapon === 'laser' && !!state.players.player.techs.laser_overload);
    const shielded = weapon === 'laser' && this.game.isShieldedAt(tile.row, tile.column);
    const relayed = shielded && this.game.hasRelay('player', state);
    const stopped = weapon === 'laser' ? shielded && !relayed : !!tile.building.net;
    const health = tile.building.type === 'lighthouse' ? this.game.lighthouseHealth(tile.owner!, state) : null;
    const strength = weapon === 'laser' ? this.game.laserHearts('player', state) : 1;
    const hit = health
      ? health.hearts <= strength ? 'Fyren faller och ägaren är ute!' : `Tar ${strength === 1 ? 'ett hjärta' : 'två hjärtan'}, ${health.hearts - strength} kvar.`
      : this.bridgeForecast(tile, destroys) || (destroys ? 'Förstörs.' : 'Skadas och ger halv produktion.');
    const effect = stopped ? (weapon === 'laser' ? 'En spegelsköld stoppar strålen.' : 'Bomnätet stoppar bomben.') : hit;
    return { name: `${this.buildingName(tile.building)} · ${this.game.seatName(tile.owner!)}`, effect: relayed ? `${effect} Spegelbåken vinklar strålen förbi skölden.` : effect, stopped };
  });
  /** Who gets how many buildings if a bridge is blown up, like "3 byggnader tillfaller dig". Empty when nothing hangs on it. */
  bridgeStakes({ row, column }: BoardSpot): string {
    const stakes = this.game.bridgeStakes(row, column, this.state());
    return [...new Set(stakes.map(({ to }) => to))].map((to) => {
      const count = stakes.filter((spot) => spot.to === to).length;
      return `${count} ${count === 1 ? 'byggnad' : 'byggnader'} tillfaller ${to === 'player' ? 'dig' : this.game.seatName(to)}`;
    }).join(' och ');
  }
  private bridgeForecast(tile: DuelTile, destroys: boolean): string {
    const stakes = this.bridgeStakes(tile);
    return stakes && (destroys ? `Rasar, och ${stakes}.` : `Skadas. Nästa träff spränger den, och ${stakes}.`);
  }
  weaponBlocker(weapon: DuelWeapon): string { return this.game.weaponBlocker(weapon, 'player', this.state()); }
  /** Why the weapon has nothing to do right now, counting that every rival may still be off limits. */
  weaponReason(weapon: DuelWeapon): string {
    const state = this.state();
    const blocker = this.weaponBlocker(weapon);
    if (blocker) return blocker;
    if (state.grid.flat().some((tile) => !this.game.targetBlocker(weapon, tile.row, tile.column, 'player', state))) return '';
    if (weapon === 'fog') {
      const reasons = this.rivals().filter((rival) => !rival.out && state.players[rival.id]?.techs.beacon_laser).map((rival) => {
        const at = this.lighthouseSpot(rival.id);
        return at ? this.game.targetBlocker('fog', at.row, at.column, 'player', state) : '';
      });
      return reasons.find(Boolean) ?? 'Ingen motståndare har någon laser att släcka.';
    }
    return this.rivals().some((rival) => state.players[rival.id]?.techs.mirror_shield)
      ? 'Det finns inget att sikta på just nu.' : 'Motståndarna är fredade tills de har forskat Spegelsköld.';
  }
  readonly usableWeapons = computed(() => { this.state(); return this.weapons.filter((weapon) => this.weaponInUse(weapon.key)); });
  readonly weaponReady = computed(() => this.usableWeapons().some((weapon) => !this.weaponReason(weapon.key)));
  /** The weapon button on the board: starts aiming, or says what is missing. */
  useWeapon(weapon: DuelWeapon): void {
    const reason = this.weaponReason(weapon);
    if (reason) this.showBanner({ title: this.weaponInfo(weapon).label, sub: reason, tone: 'dusk' });
    else this.startAiming(weapon, weapon === 'fog' ? this.onlyFogTarget() : null);
  }
  private lighthouseSpot(seat: DuelPlayerId): BoardSpot | null {
    const tile = this.state().grid.flat().find((candidate) => candidate.owner === seat && candidate.building?.type === 'lighthouse');
    return tile ? { row: tile.row, column: tile.column } : null;
  }
  /** With a single lighthouse to choose there is nothing to aim at. */
  private onlyFogTarget(): BoardSpot | null {
    const spots = this.rivals().flatMap((rival) => this.lighthouseSpot(rival.id) ?? []).filter((at) => !this.game.targetBlocker('fog', at.row, at.column, 'player', this.state()));
    return spots.length === 1 ? spots[0] : null;
  }
  netBlocker(row: number, column: number): string { return this.game.netBlocker(row, column, 'player', this.state()); }
  canTarget(weapon: DuelWeapon): boolean {
    const { row, column } = this.selectedTile();
    return !this.game.targetBlocker(weapon, row, column, 'player', this.state());
  }
  startAiming(weapon: DuelWeapon, at: { row: number; column: number } | null = null): void {
    this.selectedCardIndex.set(null);
    this.tileSheetOpen.set(false);
    // On a phone the panel covers the board you are about to aim at.
    this.dockOpen.set(false);
    this.phoneMenu.set(null);
    this.aiming.set(weapon);
    this.aimTarget.set(at);
    this.aimNote.set('');
    this.refreshScene();
  }
  stopAiming(): void {
    if (!this.aiming()) return;
    this.aiming.set(null);
    this.aimTarget.set(null);
    this.refreshScene();
  }
  fire(): void {
    const weapon = this.aiming();
    const at = this.aimTarget();
    if (!weapon || !at) return;
    const before = structuredClone(this.state().grid);
    const done = weapon === 'laser' ? this.game.fireLaser(at.row, at.column) : weapon === 'fog' ? this.game.releaseFog(at.row, at.column) : this.game.launchBomb(at.row, at.column);
    const shot = this.state().lastShot;
    if (done && shot) this.showOwnShot(shot, before);
    this.stopAiming();
  }
  /** Plays your own attack, and changes the board when it hits. */
  private showOwnShot(shot: AttackShot, before: DuelTile[][]): void {
    clearTimeout(this.heldTimer);
    this.heldShot.set({ shot, before });
    this.refreshScene();
    const landIn = (impact: number) => {
      this.heldTimer = setTimeout(() => {
        this.heldShot.set(null);
        this.refreshScene();
      }, impact);
      if (this.state().winner) setTimeout(() => this.endingShot.set(false), impact + 2600);
    };
    if (this.state().winner) this.endingShot.set(true);
    if (!this.showLaserScene(shot, landIn)) landIn(this.showShot(shot, 1));
  }
  /** Your own laser gets a close-up of the lighthouse. Returns false when the shot should play the plain way. */
  private showLaserScene(shot: AttackShot, landIn: (impact: number) => void): boolean {
    if (shot.kind !== 'laser' || shot.by !== 'player' || this.reducedMotion()) return false;
    let landed = false;
    const playing = this.scene.playLaserScene(shot, {
      charge: (ms) => this.playLaserSound(playLaserCharge, ms),
      fire: (ms) => this.playLaserSound(playLaserFire, ms),
      impact: (delay) => { landed = true; this.soundImpact(shot, delay); landIn(delay); },
      done: () => {
        this.laserScene.set(false);
        if (landed) return;
        // Something else took over the board, so show it as it is.
        this.heldShot.set(null);
        this.endingShot.set(false);
      },
    });
    this.laserScene.set(playing);
    return playing;
  }
  skipLaserScene(): void {
    this.laserSound?.disconnect();
    this.scene.skipLaserScene();
  }
  private playLaserSound(play: (ctx: AudioContext, out: AudioNode, ms: number) => void, ms: number): void {
    if (!this.soundOn() || typeof AudioContext === 'undefined') return;
    try {
      this.audio ??= new AudioContext();
      this.laserSound = this.audio.createGain();
      this.laserSound.connect(this.audio.destination);
      play(this.audio, this.laserSound, ms);
    } catch {
      // Audio is optional.
    }
  }
  /** Draws and sounds an attack. Returns the milliseconds until it hits. */
  private showShot(shot: AttackShot, pace: number): number {
    const impact = this.scene.playShot(shot, pace, this.reducedMotion());
    if (shot.kind === 'laser') this.playTones([220, 440, 880, 1760, 1320, 990, 660], 0.07, 'sawtooth');
    else if (shot.kind === 'fog') this.playTones([523, 440, 349, 262, 196], 0.12, 'sine');
    else this.playTones([196, 165, 131], 0.09, 'sawtooth');
    this.soundImpact(shot, impact);
    return impact;
  }
  private soundImpact(shot: AttackShot, impact: number): void {
    if (shot.outcome === 'shield' || (shot.shield && shot.hits.length)) this.playTones([1568, 2093, 2637], 0.05, 'triangle', impact / 1000);
    else if (shot.outcome === 'net' || shot.outcome === 'miss') this.playTones([330, 220, 147], 0.07, 'sine', impact / 1000);
    if (shot.hits.length || shot.outcome === 'mine') this.playBoom(impact / 1000, shot.outcome === 'destroyed' || shot.outcome === 'mine');
  }
  mountNet(row: number, column: number): void {
    if (this.game.mountNet(row, column)) this.playTones([330, 440, 554], 0.07, 'triangle');
    this.refreshScene();
  }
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
  /** How much the whole number in the store will change this round, so that the two always add up. */
  shownForecast(key: ResourceKey): number {
    const have = this.player.resources[key];
    return this.inStore(have + this.forecast()[key]) - this.inStore(have);
  }
  forecastLabel(key: ResourceKey): string { return this.signed(this.shownForecast(key)); }
  private signed(value: number): string { return value === 0 ? '' : value > 0 ? `+${value}` : `−${-value}`; }

  onPointerDown(event: PointerEvent): void {
    const button = (event.target as HTMLElement | null)?.closest?.('button');
    if (button && !button.disabled) this.playTones([880], 0.025, 'sine');
  }

  onKeydown(event: KeyboardEvent): void {
    if (this.cutscene() !== null) return;
    if (this.laserScene()) { if (['Escape', 'Enter', ' '].includes(event.key)) { event.preventDefault(); this.skipLaserScene(); } return; }
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if (this.titleOpen()) {
      if (event.key === 'Enter' && this.titleStage() === 'menu' && target?.tagName !== 'BUTTON') {
        if (this.hasProgress()) this.continueGame();
        else this.titleStage.set('mode');
      }
      if (event.key === 'Escape') this.titleStage.set('menu');
      return;
    }
    if (this.cardInfo()) {
      if (event.key === 'Escape') this.cardInfo.set(null);
      return;
    }
    if (this.replay()) { this.finishReplay(); return; }
    if (event.key === 'Escape') {
      if (this.introStep() !== null) this.closeIntro();
      else if (this.showDiscardDialog()) this.cancelEndTurnDialog();
      else if (this.showNewMatchDialog()) this.showNewMatchDialog.set(false);
      else this.selectedCardIndex.set(null);
      this.refreshScene();
      return;
    }
    if (this.showDiscardDialog() && event.key === 'Enter' && target?.tagName !== 'BUTTON') {
      this.confirmEndTurn();
      return;
    }
    if (this.introStep() !== null) {
      if (event.key === 'Enter' || event.key === 'ArrowRight') this.nextIntro();
      return;
    }
    if (this.showDiscardDialog() || this.showNewMatchDialog() || this.state().winner) return;
    if ((event.key === 'z' || event.key === 'Z') && !event.altKey) {
      this.undo();
      event.preventDefault();
      return;
    }
    if (event.key === 'l' || event.key === 'L') { this.cycleLightMode(); return; }
    if (event.key === '?') { this.openIntro(); return; }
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
  newMatch(difficulty: DuelDifficulty = this.state().difficulty, seats: number = this.state().seats.length): void {
    this.showNewMatchDialog.set(false);
    // A new match on the phone also leaves any online match, so its board cannot come back.
    if (this.online.room()) this.online.leaveRoom();
    this.scenesSeen.clear();
    this.releasePhase();
    this.cancelDoom();
    this.game.startNewMatch(difficulty, seats);
    this.selectedTile.set(this.game.homeTile());
    this.selectedCardIndex.set(null);
    this.showDiscardDialog.set(false);
    this.discardSelection.set([]);
    this.refreshScene();
  }

  /** An online match took over the screen, or gave it back: lets go of everything that belongs to the old board. */
  private showOtherMatch(): void {
    this.scene.dropLaserScene();
    for (const timer of [this.replayTimer, this.impactTimer, this.heldTimer, this.announceTimer]) clearTimeout(timer);
    this.releasePhase();
    this.cancelDoom();
    this.replay.set(null);
    this.replayBefore.set(null);
    this.heldShot.set(null);
    this.endingShot.set(false);
    this.cpuPing.set(null);
    this.previous = undefined;
    this.aiming.set(null);
    this.aimTarget.set(null);
    this.selectedCardIndex.set(null);
    this.showDiscardDialog.set(false);
    this.discardSelection.set([]);
    this.tileSheetOpen.set(false);
    this.selectedTile.set(this.game.homeTile());
    this.refreshScene();
  }

  formatCost(cost: Partial<Record<ResourceKey, number>>): string { return this.game.formatCost(cost); }
  affordable(cost: Partial<Record<ResourceKey, number>>): boolean { return this.game.canAfford(cost); }
  /** Goods are shown whole. Rounded down, so the store never seems to cover a cost that it does not. */
  inStore(value: number): number { return Math.floor(value); }
  formatNumber(value: number): string { return value >= 100 ? Math.floor(value).toString() : value.toFixed(value % 1 === 0 ? 0 : 1); }
  outputLabel(output: Partial<Record<ResourceKey, number>>): string {
    return (Object.entries(output) as [ResourceKey, number][]).map(([key, amount]) => `+${this.formatNumber(amount)} ${RESOURCES[key].name}`).join(' · ');
  }
  researchName(key: DuelTechKey): string { return DUEL_TECHS[key].name; }
  resourceName(resource: string): string { return RESOURCES[resource as ResourceKey]?.name ?? resource; }
  cardTerrainBadge(type: BuildingType): string {
    const terrains = DUEL_BUILDINGS[type].terrains;
    const first = this.game.terrain(terrains[0]).name;
    return terrains.length > 1 ? `${first} +${terrains.length - 1}` : first;
  }
  cardSymbol(type: BuildingType): string {
    const symbols: Record<BuildingType, string> = {
      lighthouse: '✦', cottage: '⌂', woodcutter: '⌁', quarry: '◇', iron_mine: '◈', wheat_farm: '♧', windmill: '✣',
      bakery: '◉', smithy: '⚒', harbor: '⚓', library: '▤', alchemy_tower: '✧', bridge: '⋈', mirror_shield: '⛨',
    };
    return symbols[type];
  }

  private matchesSelectedCardTerrain(row: number, column: number): boolean {
    const type = this.selectedCardType;
    const tile = this.state().grid[row]?.[column];
    return !!type && !!tile && !tile.building && DUEL_BUILDINGS[type].terrains.includes(tile.terrain);
  }
  /** While a card is chosen or a weapon aims, the board lights up the tiles that fit. */
  private get highlightType(): BuildingType | null { return this.aiming() ? 'mirror_shield' : this.selectedCardType; }
  private highlightRules(cardIndex: number | null): [canPlace: (row: number, column: number) => boolean, matches: (row: number, column: number) => boolean] {
    const weapon = this.aiming();
    if (weapon) return [(row, column) => !this.game.targetBlocker(weapon, row, column, 'player', this.state()), () => false];
    return [
      (row, column) => cardIndex !== null && this.game.canBuildAt(row, column, cardIndex),
      (row, column) => cardIndex !== null && this.matchesSelectedCardTerrain(row, column),
    ];
  }
  private refreshScene(): void {
    const cardIndex = this.selectedCardIndex();
    if (cardIndex === null) this.hoverTile.set(null);
    this.scene.sync(this.sceneView(), this.selectedTile(), this.highlightType, ...this.highlightRules(cardIndex));
  }
}