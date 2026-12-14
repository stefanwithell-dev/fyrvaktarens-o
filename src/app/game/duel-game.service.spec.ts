import { beforeEach, describe, expect, it } from 'vitest';
import { DUEL_SAVE_KEY } from './duel-data';
import { DuelGameService } from './duel-game.service';

describe('DuelGameService', () => {
  let game: DuelGameService;

  beforeEach(() => {
    localStorage.removeItem(DUEL_SAVE_KEY);
    game = new DuelGameService();
  });

  it('creates a mirrored 10 by 10 board with 40/20/40 zones and starter lighthouse + cottage', () => {
    const state = game.state();
    const tiles = state.grid.flat();

    expect(tiles).toHaveLength(100);
    expect(tiles.filter((tile) => tile.zone === 'player_half')).toHaveLength(40);
    expect(tiles.filter((tile) => tile.zone === 'canal')).toHaveLength(20);
    expect(tiles.filter((tile) => tile.zone === 'cpu_half')).toHaveLength(40);
    expect(state.grid.every((row) => row.every((tile, column) => tile.terrain === row[9 - column].terrain))).toBe(true);
    expect(state.grid[5][1].building?.type).toBe('lighthouse');
    expect(state.grid[5][2].building?.type).toBe('cottage');
    expect(state.grid[5][8].building?.type).toBe('lighthouse');
    expect(state.grid[5][7].building?.type).toBe('cottage');
  });

  it('requires orthogonal adjacency, a smithy, and research before bridges can cross the canal', () => {
    game.state.update((state) => {
      state.players.player.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200 };
      state.players.player.hand[0].buildingType = 'woodcutter';
      return state;
    });

    // Non-adjacent tile (0,0) cannot be built on even if forest
    game.state.update((state) => {
      state.grid[0][0].terrain = 'forest';
      return state;
    });
    expect(game.canBuildAt(0, 0, 0)).toBe(false);

    // Adjacent to cottage (5,2) -> (5,3) is meadow, valid for woodcutter
    expect(game.canBuildAt(5, 3, 0)).toBe(true);
    expect(game.buildAt(5, 3, 0)).toBe(true);

    // Canal (5,4) cannot hold normal buildings, and (5,6) is unreachable across canal
    expect(game.canBuildTypeAt(5, 4, 'woodcutter', 'player')).toBe(false);
    expect(game.canBuildTypeAt(5, 6, 'woodcutter', 'player')).toBe(false);

    // Research Brobygge -> still cannot build bridge without a Smithy
    expect(game.unlockTech('border_expedition')).toBe(true);
    const bridgeIndex = game.player.hand.findIndex((card) => card.buildingType === 'bridge');
    expect(bridgeIndex).toBeGreaterThanOrEqual(0);
    expect(game.canBuildAt(5, 4, bridgeIndex)).toBe(false);

    // Unlock iron_smelting and build a Smithy on (4,2) (adjacent to cottage 5,2)
    expect(game.unlockTech('iron_smelting')).toBe(true);
    game.state.update((state) => {
      state.players.player.actionsRemaining = 3;
      state.players.player.hand[1].buildingType = 'smithy';
      return state;
    });
    expect(game.buildAt(4, 2, 1)).toBe(true);

    // Now bridge can be built across (5,4)-(5,5)
    expect(game.canBuildAt(5, 4, bridgeIndex)).toBe(true);
    expect(game.buildAt(5, 4, bridgeIndex)).toBe(true);
    expect(game.state().grid[5][4].building?.type).toBe('bridge');
    expect(game.state().grid[5][5].building?.type).toBe('bridge');

    // Now (5,6) on the opposite shore is orthogonally connected via the bridge
    game.state.update((state) => {
      state.grid[5][6].terrain = 'meadow';
      state.players.player.actionsRemaining = 1;
      state.players.player.hand[0].buildingType = 'woodcutter';
      return state;
    });
    expect(game.canBuildAt(5, 6, 0)).toBe(true);
    expect(game.buildAt(5, 6, 0)).toBe(true);
    expect(game.state().grid[5][6].owner).toBe('player');
  });

  it('gates each of the 5 lighthouse upgrades behind research and wins at level 6', () => {
    game.state.update((state) => {
      state.players.player.resources = { wood: 500, stone: 500, iron: 500, grain: 500, bread: 500, tools: 500, coins: 500, science: 500 };
      return state;
    });

    // Cannot upgrade lighthouse to level 2 without beacon_masonry
    expect(game.canUpgradeAt(5, 1)).toBe(false);
    expect(game.upgradeAt(5, 1)).toBe(false);

    const sequence: ('beacon_masonry' | 'iron_smelting' | 'archiving' | 'oil_lamps' | 'grand_beacon')[] = [
      'beacon_masonry',
      'iron_smelting',
      'archiving',
      'oil_lamps',
      'grand_beacon',
    ];
    sequence.forEach((tech, idx) => {
      game.state.update((state) => {
        state.players.player.actionsRemaining = 3;
        return state;
      });
      expect(game.unlockTech(tech)).toBe(true);
      expect(game.upgradeAt(5, 1)).toBe(true);
      expect(game.state().grid[5][1].building?.level).toBe(idx + 2);
      expect(game.player.goalIndex).toBe(idx + 1);
    });

    expect(game.state().winner).toBe('player');
    expect(game.state().phase).toBe('ended');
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

  it('allows discarding 1 or 2 cards at end of round and draws replacements next round', () => {
    const initialIds = game.player.hand.map((card) => card.id);
    expect(game.endTurn([0, 1, 2])).toBe(false);

    expect(game.endTurn([1, 3])).toBe(true);
    const nextHand = game.player.hand;
    expect(nextHand).toHaveLength(5);
    expect(nextHand[0].id).toBe(initialIds[0]);
    expect(nextHand[1].id).toBe(initialIds[2]);
    expect(nextHand[2].id).toBe(initialIds[4]);
    expect(nextHand[3].id).not.toBe(initialIds[1]);
    expect(nextHand[4].id).not.toBe(initialIds[3]);
  });

  it('keeps the cottage protected by the lighthouse and pauses unlit buildings at night', () => {
    expect(game.isProtectedAt(5, 2)).toBe(true);
    game.state.update((state) => {
      state.cycleStep = 5;
      state.players.player.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200 };
      // Build adjacent chain out to column 0, row 3 (distance 2 from lighthouse at 5,1)
      state.grid[4][1].building = { type: 'woodcutter', level: 1 };
      state.grid[4][1].owner = 'player';
      state.grid[3][1].terrain = 'forest';
      state.players.player.hand[0].buildingType = 'woodcutter';
      return state;
    });
    expect(game.buildAt(3, 1, 0)).toBe(true);
    expect(game.isProtectedAt(3, 1)).toBe(false);
    const woodAfterBuild = game.player.resources.wood;

    game.endTurn();

    // Cottage (level 1, night focus ×1.25 -> +2.5 wood) and woodcutter at (4,1) (+9 wood) produce,
    // minus 1 wood night upkeep; unlit woodcutter at (3,1) produces 0.
    expect(game.player.resources.wood).toBe(woodAfterBuild - 1 + 9 + 2.5);
  });
});