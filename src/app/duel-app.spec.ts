import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DuelApp } from './duel-app';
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
