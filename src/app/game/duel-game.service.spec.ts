import { beforeEach, describe, expect, it } from 'vitest';
import { DUEL_SAVE_KEY } from './duel-data';
import { DuelGameService } from './duel-game.service';

describe('DuelGameService', () => {
  let game: DuelGameService;

  beforeEach(() => {
    localStorage.removeItem(DUEL_SAVE_KEY);
    game = new DuelGameService();
  });

  it('creates a mirrored 10 by 10 board with 40/20/40 zones', () => {
    const state = game.state();
    const tiles = state.grid.flat();

    expect(tiles).toHaveLength(100);
    expect(tiles.filter((tile) => tile.zone === 'player_half')).toHaveLength(40);
    expect(tiles.filter((tile) => tile.zone === 'center_contested')).toHaveLength(20);
    expect(tiles.filter((tile) => tile.zone === 'cpu_half')).toHaveLength(40);
    expect(state.grid.every((row) => row.every((tile, column) => tile.terrain === row[9 - column].terrain))).toBe(true);
    expect(state.grid[5][1].building?.type).toBe('lighthouse');
    expect(state.grid[5][8].building?.type).toBe('lighthouse');
  });

  it('keeps the center locked until research and a border post open it', () => {
    game.state.update((state) => {
      state.players.player.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200 };
      return state;
    });
    expect(game.canBuildAt(5, 4, 0)).toBe(false);
    expect(game.accessMessage(5, 4)).toContain('Mittzonen är låst');

    expect(game.unlockTech('border_expedition')).toBe(true);
    const postIndex = game.player.hand.findIndex((card) => card.buildingType === 'pioneer_post');
    expect(postIndex).toBeGreaterThanOrEqual(0);
    expect(game.canBuildAt(5, 3, postIndex)).toBe(true);
    expect(game.buildAt(5, 3, postIndex)).toBe(true);
    expect(game.accessMessage(4, 4)).toBe('Ledig mark.');
    expect(game.accessMessage(5, 5)).toContain('Mittzonen är låst');

    expect(game.upgradeAt(5, 3)).toBe(true);
    expect(game.accessMessage(5, 5)).toBe('Ledig mark.');
    expect(game.player.actionsRemaining).toBe(0);
  });

  it('advances through four day turns into the first night', () => {
    for (let turn = 0; turn < 4; turn += 1) game.endTurn();

    expect(game.state().cycleStep).toBe(5);
    expect(game.cycleLabel).toBe('Natt 1');
    expect(game.player.actionsRemaining).toBe(3);
  });

  it('charges one action for research and rejects a fourth action', () => {
    game.state.update((state) => {
      state.players.player.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200 };
      return state;
    });

    expect(game.unlockTech('iron_smelting')).toBe(true);
    expect(game.unlockTech('archiving')).toBe(true);
    expect(game.unlockTech('border_expedition')).toBe(true);
    expect(game.player.actionsRemaining).toBe(0);
    expect(game.unlockTech('deep_veins')).toBe(false);
  });

  it('allows one coin-paid hand redraw per round without spending an action', () => {
    const actions = game.player.actionsRemaining;
    game.redrawHand();

    expect(game.player.handRedrawUsed).toBe(true);
    expect(game.player.actionsRemaining).toBe(actions);
    expect(game.player.resources.coins).toBe(15);
    game.redrawHand();
    expect(game.player.resources.coins).toBe(15);

    game.endTurn();
    expect(game.player.handRedrawUsed).toBe(false);
  });

  it('pauses an unlit building during the night turn', () => {
    game.state.update((state) => {
      state.cycleStep = 5;
      state.players.player.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200 };
      state.players.player.hand[0].buildingType = 'woodcutter';
      state.grid[0][0].terrain = 'forest';
      return state;
    });
    expect(game.buildAt(0, 0, 0)).toBe(true);
    const woodBeforeNight = game.player.resources.wood;

    game.endTurn();

    expect(game.player.resources.wood).toBe(woodBeforeNight - 1);
    expect(game.isProtectedAt(0, 0)).toBe(false);
  });
});