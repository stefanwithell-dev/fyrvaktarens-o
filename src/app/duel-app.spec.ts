import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DuelApp } from './duel-app';
import { TECH_CHAIN } from './game/duel-data';
import { duelEngine } from './game/duel-engine';
import { DuelGameService } from './game/duel-game.service';
import { IslandSceneService } from './scene/island-scene.service';
import { seatMap, seatsAhead, toLocalState } from './online/seat-view';

describe('the online replay', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    await TestBed.configureTestingModule({ imports: [DuelApp] }).compileComponents();
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('shows what the others did once, with two people and a computer', () => {
    const online = duelEngine.create(3, 7, [0, 1]);
    const map = seatMap(online.duel.seats, 0, online.duel.layout);
    const view = () => toLocalState(duelEngine.view(online, 0).duel, map, ['Ada', 'Bo', '']);
    // There is no WebGL here, and the board has nothing to do with the order of the moves.
    vi.spyOn(IslandSceneService.prototype, 'initialize').mockImplementation(() => undefined);
    const app = TestBed.createComponent(DuelApp).componentInstance;
    const game = TestBed.inject(DuelGameService);
    game.enterOnline({ move: () => undefined, done: () => undefined, serverTile: (row, column) => ({ row, column }), seatsAhead: () => seatsAhead(map) });
    game.applyOnline(view(), true);
    game.endTurn();
    duelEngine.endTurn(online, 0, 'done');
    game.applyOnline(view(), false);
    duelEngine.endTurn(online, 1, 'timeout');
    duelEngine.endTurn(online, 2, 'cpu');
    game.applyOnline(view(), true);

    const steps: number[] = [];
    for (let tick = 0; tick < 200; tick += 1) {
      TestBed.tick();
      const shown = app.replay()?.shown;
      if (shown !== undefined && shown !== steps.at(-1)) steps.push(shown);
      vi.advanceTimersByTime(200);
    }
    expect(steps.length).toBeGreaterThan(2);
    expect(steps).toEqual(steps.map((_, index) => index));
    expect(app.replay()).toBeNull();

    // Pressing Klar, and hearing about the others' moves while waiting, does not bring the old moves back.
    game.endTurn();
    TestBed.tick();
    expect(app.replay()).toBeNull();
    duelEngine.endTurn(online, 0, 'done');
    game.applyOnline(view(), false);
    TestBed.tick();
    expect(app.replay()).toBeNull();

    // The next round's moves can be skipped for good.
    duelEngine.endTurn(online, 1, 'timeout');
    duelEngine.endTurn(online, 2, 'cpu');
    game.applyOnline(view(), true);
    TestBed.tick();
    expect(app.replay()?.lines.length).toBeGreaterThan(0);
    app.finishReplay();
    TestBed.tick();
    expect(app.replay()).toBeNull();
  });
});

describe('the store', () => {
  beforeEach(async () => { await TestBed.configureTestingModule({ imports: [DuelApp] }).compileComponents(); });
  afterEach(() => vi.restoreAllMocks());

  it('shows whole goods, rounded down, with a forecast that adds up', () => {
    vi.spyOn(IslandSceneService.prototype, 'initialize').mockImplementation(() => undefined);
    const app = TestBed.createComponent(DuelApp).componentInstance;
    app.player.resources.wood = 4.8;
    const forecast = vi.spyOn(app, 'forecast');
    const next = (change: number) => { forecast.mockReturnValue({ ...app.player.resources, wood: change }); return app.forecastLabel('wood'); };
    expect(app.inStore(app.player.resources.wood)).toBe(4);
    expect(next(2.4)).toBe('+3');
    expect(next(0.1)).toBe('');
    expect(next(-1.2)).toBe('−1');
  });
});

describe('the laser close-up', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    await TestBed.configureTestingModule({ imports: [DuelApp] }).compileComponents();
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const aimed = () => {
    vi.spyOn(IslandSceneService.prototype, 'initialize').mockImplementation(() => undefined);
    const scene = vi.spyOn(IslandSceneService.prototype, 'playLaserScene').mockReturnValue(true);
    const plain = vi.spyOn(IslandSceneService.prototype, 'playShot').mockReturnValue(420);
    const app = TestBed.createComponent(DuelApp).componentInstance;
    app.game.startNewMatch('normal', 2);
    const state = app.game.state();
    state.cycleStep = 5;
    for (const seat of ['player', 'cpu'] as const) state.players[seat].techs = Object.fromEntries(TECH_CHAIN.map((tech) => [tech, true]));
    for (const key of Object.keys(state.players.player.resources) as (keyof typeof state.players.player.resources)[]) state.players.player.resources[key] = 500;
    Object.assign(state.grid[2][8], { owner: 'cpu', building: { type: 'woodcutter', level: 1 } });
    app.startAiming('laser', { row: 2, column: 8 });
    return { app, scene, plain, gone: () => app.sceneView().grid[2][8].building === null };
  };

  it('keeps the damage off the board until the beam is there', () => {
    const { app, scene, plain, gone } = aimed();
    app.fire();
    expect(plain).not.toHaveBeenCalled();
    expect(app.laserScene()).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(gone()).toBe(false);
    const cues = scene.mock.calls[0][1];
    cues.impact(0);
    vi.advanceTimersByTime(1);
    expect(gone()).toBe(true);
    cues.done();
    expect(app.laserScene()).toBe(false);
  });

  it('shows the board as it is when something else takes over', () => {
    const { app, scene, gone } = aimed();
    app.fire();
    scene.mock.calls[0][1].done();
    expect(gone()).toBe(true);
  });

  it('plays the plain shot for those who want less motion', () => {
    const { app, scene, plain } = aimed();
    vi.spyOn(app as unknown as { reducedMotion(): boolean }, 'reducedMotion').mockReturnValue(true);
    app.fire();
    expect(scene).not.toHaveBeenCalled();
    expect(plain).toHaveBeenCalledOnce();
    expect(app.laserScene()).toBe(false);
  });
});

describe('answers to a tap', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    await TestBed.configureTestingModule({ imports: [DuelApp] }).compileComponents();
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const started = () => {
    vi.spyOn(IslandSceneService.prototype, 'initialize').mockImplementation(() => undefined);
    const app = TestBed.createComponent(DuelApp).componentInstance;
    app.game.startNewMatch('normal', 2);
    return app;
  };

  it('says why a card cannot be built on a tile, and goes away by itself', () => {
    const app = started();
    app.chooseCard(0);
    const { row, column } = app.game.homeTile();
    app.chooseTile(row, column);
    expect(app.banner()?.sub).toBe('Rutan är redan bebyggd.');
    expect(app.selectedCardIndex()).toBe(0);
    vi.advanceTimersByTime(6000);
    expect(app.banner()).toBeNull();
  });

  it('says so when the round has no actions left', () => {
    const app = started();
    app.player.actionsRemaining = 0;
    app.chooseCard(0);
    app.chooseTile(0, 0);
    expect(app.banner()?.sub).toBe('Inga handlingar kvar den här rundan.');
  });

  it('shows why the server refused a move', () => {
    const app = started();
    app.game.onlineRefused('Det är inte din tur.');
    TestBed.tick();
    expect(app.banner()?.sub).toBe('Det är inte din tur.');
  });
});

describe('switching between the match on the phone and one online', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    await TestBed.configureTestingModule({ imports: [DuelApp] }).compileComponents();
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  /** A phone with its own match on the round island, 16 rows, that joins an online duel, which has fewer. */
  const joined = () => {
    vi.spyOn(IslandSceneService.prototype, 'initialize').mockImplementation(() => undefined);
    const game = TestBed.inject(DuelGameService);
    game.startNewMatch('normal', 3);
    const fixture = TestBed.createComponent(DuelApp);
    const app = fixture.componentInstance;
    fixture.detectChanges();
    const join = () => {
      const online = duelEngine.create(2, 7, [0, 1]);
      const map = seatMap(online.duel.seats, 1, online.duel.layout);
      game.enterOnline({ move: () => undefined, done: () => undefined, serverTile: (row, column) => ({ row, column }), seatsAhead: () => seatsAhead(map) });
      game.applyOnline(toLocalState(duelEngine.view(online, 1).duel, map, ['Ada', 'Bo']), false);
    };
    return { app, game, fixture, join };
  };

  it('selects your lighthouse on the board that is shown', () => {
    const { app, game, fixture, join } = joined();
    const drawn = vi.spyOn(IslandSceneService.prototype, 'sync');
    expect(app.selectedTile().row).toBeGreaterThanOrEqual(10);
    join();
    fixture.detectChanges();
    expect(app.state().layout).not.toBe('ring');
    expect(app.selectedTile()).toEqual(game.homeTile());
    expect(app.selectedTileData.building?.type).toBe('lighthouse');
    // The island in 3D is the online one too, without waiting for a tap.
    expect(drawn.mock.lastCall?.[0].grid.length).toBe(app.state().grid.length);

    game.leaveOnline();
    fixture.detectChanges();
    expect(app.state().layout).toBe('ring');
    expect(app.selectedTile()).toEqual(game.homeTile());
  });

  it('keeps the tile you picked while the online match goes on', () => {
    const { app, game, fixture, join } = joined();
    join();
    fixture.detectChanges();
    app.chooseTile(0, 0);
    game.applyOnline(structuredClone(game.state()), true);
    fixture.detectChanges();
    expect(app.selectedTile()).toEqual({ row: 0, column: 0 });
  });

  it('drops the card, the aim and the replay of the match you left', () => {
    const { app, game, fixture, join } = joined();
    const far = game.homeTile();
    app.startAiming('laser', far);
    app.selectedCardIndex.set(0);
    const before = structuredClone(game.state().grid);
    game.onlineReplay.set({ id: 1, before, ahead: [] });
    fixture.detectChanges();
    expect(app.replay()).not.toBeNull();
    join();
    fixture.detectChanges();
    expect(app.aiming()).toBeNull();
    expect(app.aimTarget()).toBeNull();
    expect(app.selectedCardIndex()).toBeNull();
    expect(app.replay()).toBeNull();
    vi.advanceTimersByTime(20000);
    fixture.detectChanges();
    expect(app.replay()).toBeNull();
  });
});

describe('the battle die', () => {
  beforeEach(async () => { await TestBed.configureTestingModule({ imports: [DuelApp] }).compileComponents(); });
  afterEach(() => vi.restoreAllMocks());

  it('keeps the old flag on the islet until the die lies still', () => {
    vi.spyOn(IslandSceneService.prototype, 'initialize').mockImplementation(() => undefined);
    const thrown = vi.spyOn(IslandSceneService.prototype, 'throwDie').mockReturnValue(true);
    const app = TestBed.createComponent(DuelApp).componentInstance;
    app.game.startNewMatch('normal', 2);
    const state = app.game.state();
    state.islets[0].owner = 'cpu';
    vi.spyOn(app.game, 'claimIslet').mockImplementation(() => {
      app.game.state.set({ ...state, islets: state.islets.map((islet, index) => (index ? islet : { ...islet, owner: 'player' as const })) });
      return { roll: 5, won: true };
    });
    app.claimIslet(0);
    expect(thrown.mock.calls[0][0]).toBe(true);
    expect(app.sceneView().islets[0].owner).toBe('cpu');
    app.closeDice();
    expect(app.dice()).not.toBeNull();
    thrown.mock.calls[0][1].done();
    expect(app.sceneView().islets[0].owner).toBe('player');
    app.closeDice();
    expect(app.dice()).toBeNull();
  });
});
