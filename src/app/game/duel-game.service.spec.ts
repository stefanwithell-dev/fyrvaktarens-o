import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DIFFICULTIES, DUEL_BUILDINGS, DUEL_SAVE_KEY, DUEL_TECHS, LIGHTHOUSE_UPGRADE_TECHS, REFINED_SOURCES, TECH_CHAIN, buildingForm } from './duel-data';
import { DuelGameService } from './duel-game.service';
import { ResourceKey } from './game.models';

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

  it('only places coast tiles along the sea edge or the canal, with harbour sites on each island', () => {
    for (let run = 0; run < 30; run += 1) {
      const tiles = new DuelGameService().state().grid.flat();
      const shore = (row: number, column: number) => row === 0 || row === 9 || [0, 3, 6, 9].includes(column);
      expect(tiles.filter((tile) => tile.terrain === 'coast').every((tile) => shore(tile.row, tile.column))).toBe(true);
      expect(tiles.filter((tile) => tile.terrain === 'coast' && tile.column < 4).length).toBeGreaterThanOrEqual(4);
    }
  });

  it('records where each CPU move happened and previews the next renovation level', () => {
    game.endTurn([]);
    const state = game.state();
    expect(state.cpuSpots).toHaveLength(state.cpuLog.length);
    state.cpuLog.forEach((line, index) => {
      if (line.startsWith('Byggde') || line.includes(' blev ')) expect(state.cpuSpots?.[index]).not.toBeNull();
    });
    const woodNow = game.buildingOutput(5, 2).wood ?? 0;
    expect(game.nextLevelOutput(5, 2).wood ?? 0).toBeGreaterThan(woodNow);
  });

  it('marks only lit, supplied buildings as working at night', () => {
    game.state.update((state) => {
      state.grid[5][3].building = { type: 'woodcutter', level: 1 };
      state.grid[5][3].owner = 'player';
      state.grid[0][0].building = { type: 'woodcutter', level: 1 };
      state.grid[0][0].owner = 'player';
      state.players.player.resources.bread = 50;
      state.players.player.resources.wood = 50;
      return { ...state };
    });
    expect(game.isWorkingAtNight(5, 2)).toBe(true);
    expect(game.isWorkingAtNight(0, 0)).toBe(false);
    game.state.update((state) => { state.players.player.resources.wood = 0; return { ...state }; });
    expect(game.isWorkingAtNight(5, 2)).toBe(false);
  });

  it('only lets a player trade with ships after building a harbour', () => {
    game.state.update((state) => {
      for (const key of Object.keys(state.players.player.resources) as (keyof typeof state.players.player.resources)[]) state.players.player.resources[key] = 99;
      return { ...state };
    });
    const ship = game.state().players.player.ships[0];
    expect(game.canTrade()).toBe(false);
    game.fulfillShip(ship.id);
    expect(game.status()).toContain('handelshamn');
    expect(game.state().players.player.shipsFulfilled).toBe(0);

    game.state.update((state) => {
      state.grid[0][0].terrain = 'coast';
      state.grid[0][0].building = { type: 'harbor', level: 1 };
      state.grid[0][0].owner = 'player';
      return { ...state };
    });
    expect(game.canTrade()).toBe(true);
    game.fulfillShip(ship.id);
    expect(game.state().players.player.shipsFulfilled).toBe(1);
  });

  it('posts a royal contract at dawn of dygn 3 that only the first deliverer wins', () => {
    const rich = { wood: 300, stone: 300, iron: 300, grain: 300, bread: 300, tools: 300, coins: 300, science: 300, planks: 300, glass: 300, steel: 300, chemicals: 300 };
    game.state.update((state) => { state.turnNumber = 2; state.cycleStep = 6; return { ...state }; });
    expect(game.state().contract).toBeNull();
    game.endTurn();
    const contract = game.state().contract;
    expect(contract).not.toBeNull();
    expect(game.state().turnNumber).toBe(3);

    game.state.update((state) => { state.players.player.resources = { ...rich }; return { ...state }; });
    expect(game.deliverContract()).toBe(true);
    expect(game.state().contract).toBeNull();
    expect(game.state().contractsWon.player).toBe(1);
    expect(game.player.actionsRemaining).toBe(2);
    expect(game.deliverContract()).toBe(false);
  });

  it('lets a player claim a free canal islet from the shore without a die roll', () => {
    game.state.update((state) => {
      state.turnNumber = 2;
      state.players.player.resources = { wood: 300, stone: 300, iron: 300, grain: 300, bread: 300, tools: 300, coins: 300, science: 300, planks: 300, glass: 300, steel: 300, chemicals: 300 };
      return { ...state };
    });
    expect(game.isletBlocker(0)).toContain('kanalen');
    game.state.update((state) => {
      state.grid[3][3].building = { type: 'woodcutter', level: 1 };
      state.grid[3][3].owner = 'player';
      return { ...state };
    });
    expect(game.claimIslet(0)).toEqual({ roll: null, won: true });
    expect(game.state().islets[0].owner).toBe('player');
    expect(game.player.resources.coins).toBe(292);
    expect(game.isletClaimCost(0)).toEqual({ wood: 15, stone: 12, coins: 12 });
    expect(game.forecast().coins).toBeGreaterThanOrEqual(3);
  });

  it('settles an attack on a held islet with a four-sided die and charges the cost either way', () => {
    game.state.update((state) => {
      state.turnNumber = 2;
      state.players.player.resources = { wood: 300, stone: 300, iron: 300, grain: 300, bread: 300, tools: 300, coins: 300, science: 300, planks: 300, glass: 300, steel: 300, chemicals: 300 };
      state.grid[3][3].building = { type: 'woodcutter', level: 1 };
      state.grid[3][3].owner = 'player';
      state.islets[0].owner = 'cpu';
      state.islets[0].claims = 1;
      return { ...state };
    });
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.3); // rolls a 2
    expect(game.claimIslet(0)).toEqual({ roll: 2, won: false });
    expect(game.state().islets[0].owner).toBe('cpu');
    expect(game.player.resources.coins).toBe(288);
    expect(game.player.actionsRemaining).toBe(2);
    expect(game.undoCount()).toBe(0);

    random.mockReturnValue(0.8); // rolls a 4
    expect(game.claimIslet(0)).toEqual({ roll: 4, won: true });
    expect(game.state().islets[0].owner).toBe('player');
    expect(game.player.resources.coins).toBe(276);
    random.mockRestore();
  });

  it('keeps bridges off the islet rows', () => {
    game.state.update((state) => {
      state.players.player.techs.border_expedition = true;
      state.players.player.resources = { wood: 300, stone: 300, iron: 300, grain: 300, bread: 300, tools: 300, coins: 300, science: 300, planks: 300, glass: 300, steel: 300, chemicals: 300 };
      state.grid[4][0].building = { type: 'smithy', level: 1 };
      state.grid[4][0].owner = 'player';
      for (const row of [2, 3]) { state.grid[row][3].building = { type: 'woodcutter', level: 1 }; state.grid[row][3].owner = 'player'; }
      return { ...state };
    });
    expect(game.canBuildTypeAt(2, 4, 'bridge', 'player')).toBe(false);
    expect(game.canBuildTypeAt(3, 4, 'bridge', 'player')).toBe(true);
  });

  it('requires orthogonal adjacency, a smithy, and research before bridges can cross the canal', () => {
    game.state.update((state) => {
      state.players.player.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200, planks: 200, glass: 200, steel: 200, chemicals: 200 };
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
    for (const tech of TECH_CHAIN.slice(0, TECH_CHAIN.indexOf('border_expedition'))) game.player.techs[tech] = true;
    expect(game.unlockTech('border_expedition')).toBe(true);
    const bridgeIndex = game.player.hand.findIndex((card) => card.buildingType === 'bridge');
    expect(bridgeIndex).toBeGreaterThanOrEqual(0);
    expect(game.canBuildAt(5, 4, bridgeIndex)).toBe(false);

    // Build a Smithy on (4,2) (adjacent to cottage 5,2)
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

  it('gates each of the 5 lighthouse upgrades behind research and plays on after level 6', () => {
    game.state.update((state) => {
      state.players.player.resources = { wood: 2000, stone: 2000, iron: 2000, grain: 2000, bread: 2000, tools: 2000, coins: 2000, science: 2000, planks: 2000, glass: 2000, steel: 2000, chemicals: 2000 };
      return state;
    });

    // Cannot upgrade lighthouse to level 2 without beacon_masonry
    expect(game.canUpgradeAt(5, 1)).toBe(false);
    expect(game.upgradeAt(5, 1)).toBe(false);

    const levels = Object.values(LIGHTHOUSE_UPGRADE_TECHS);
    let level = 1;
    for (const tech of TECH_CHAIN) {
      game.state.update((state) => {
        state.players.player.actionsRemaining = 3;
        return state;
      });
      expect(game.canUpgradeAt(5, 1)).toBe(false);
      expect(game.unlockTech(tech)).toBe(true);
      if (!levels.includes(tech)) continue;
      expect(game.upgradeAt(5, 1)).toBe(true);
      level += 1;
      expect(game.state().grid[5][1].building?.level).toBe(level);
      expect(game.player.goalIndex).toBe(level - 1);
    }
    expect(level).toBe(6);

    expect(game.state().winner).toBeNull();
    expect(game.state().phase).toBe('player');
  });

  it('advances through four day turns into the first night', () => {
    for (let turn = 0; turn < 4; turn += 1) game.endTurn();

    expect(game.state().cycleStep).toBe(5);
    expect(game.cycleLabel).toBe('Natt 1');
    expect(game.player.actionsRemaining).toBe(3);
  });

  it('researches in order, the first each round for free and the rest for one action', () => {
    game.state.update((state) => {
      state.players.player.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200, planks: 200, glass: 200, steel: 200, chemicals: 200 };
      return state;
    });

    expect(game.unlockTech('iron_smelting')).toBe(false);
    expect(game.nextResearch()).toMatchObject({ key: TECH_CHAIN[0], free: true });
    expect(game.unlockTech(TECH_CHAIN[0])).toBe(true);
    expect(game.player.actionsRemaining).toBe(3);
    expect(game.nextResearch()).toMatchObject({ key: TECH_CHAIN[1], free: false });
    for (const tech of TECH_CHAIN.slice(1, 4)) expect(game.unlockTech(tech)).toBe(true);
    expect(game.player.actionsRemaining).toBe(0);
    expect(game.unlockTech(TECH_CHAIN[4])).toBe(false);

    game.endTurn();
    game.state.update((state) => { state.players.player.actionsRemaining = 0; state.players.player.resources.science = 200; return state; });
    expect(game.unlockTech(TECH_CHAIN[4])).toBe(true);
  });

  it('gives an extra action every round with the coffee machine, and keeps storms off with the storm catcher', () => {
    game.state.update((state) => {
      state.turnNumber = 3;
      state.cycleStep = 6;
      state.players.player.techs = { storm_catcher: true, coffee_machine: true };
      state.grid[0][0].building = { type: 'woodcutter', level: 1 };
      state.grid[0][0].owner = 'player';
      return state;
    });
    game.endTurn();
    expect(game.state().grid[0][0].building?.damaged).toBeFalsy();
    expect(game.state().cycleStep).toBe(1);
    expect(game.player.actionsRemaining).toBe(4);
    game.endTurn();
    expect(game.state().cycleStep).toBe(2);
    expect(game.player.actionsRemaining).toBe(4);
  });

  it('serves the first extra action as soon as the coffee machine is researched, and undo takes it back', () => {
    game.state.update((state) => {
      state.players.player.techs = Object.fromEntries(TECH_CHAIN.slice(0, TECH_CHAIN.indexOf('coffee_machine')).map((tech) => [tech, true]));
      state.players.player.resources = { ...state.players.player.resources, science: 200, steel: 200 };
      return state;
    });
    expect(game.unlockTech('coffee_machine')).toBe(true);
    expect(game.player.actionsRemaining).toBe(4);
    game.undo();
    expect(game.player.actionsRemaining).toBe(3);
    expect(game.player.techs.coffee_machine).toBeFalsy();
  });

  it('fills in the skipped steps of a match saved before research became a chain', () => {
    game.state.update((state) => { state.players.player.techs = { beacon_masonry: true, iron_smelting: true }; return state; });
    localStorage.setItem(DUEL_SAVE_KEY, JSON.stringify(game.state()));
    const loaded = new DuelGameService();
    expect(Object.keys(loaded.player.techs).sort()).toEqual(TECH_CHAIN.slice(0, TECH_CHAIN.indexOf('iron_smelting') + 1).sort());
    expect(loaded.nextResearch()?.key).toBe('border_expedition');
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
      state.players.player.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200, planks: 200, glass: 200, steel: 200, chemicals: 200 };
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

  it('scales night upkeep with the number of working buildings', () => {
    expect(game.nightUpkeep()).toEqual({ wood: 1 });
    game.state.update((state) => {
      for (let row = 0; row < 8; row += 1) {
        state.grid[row][0].building = { type: 'woodcutter', level: 1 };
        state.grid[row][0].owner = 'player';
      }
      return state;
    });
    expect(game.nightUpkeep()).toEqual({ bread: 3, wood: 2 });
  });

  it('feeds every building after the fifth one bread a round, and slows all but the food chain without it', () => {
    const settle = (bread: number) => {
      game.startNewMatch('normal');
      game.state.update((state) => {
        for (let row = 0; row < 8; row += 1) {
          state.grid[row][0].building = { type: row === 0 ? 'wheat_farm' : 'woodcutter', level: 1 };
          state.grid[row][0].owner = 'player';
        }
        state.players.player.resources.bread = bread;
        return { ...state };
      });
      return game.forecast();
    };
    const fed = settle(20);
    expect(game.breadNeed()).toBe(3);
    // The cottage bakes one of the three loaves.
    expect(fed.bread).toBe(-2);
    expect(fed.wood).toBe(7 * 9 + 2);
    const hungry = settle(2);
    expect(hungry.bread).toBe(-1);
    expect(hungry.wood).toBe(7 * 4.5 + 2);
    expect(hungry.grain).toBe(fed.grain);
  });

  it('lets the computer buy the bread its buildings lack', () => {
    game.state.update((state) => {
      for (let row = 0; row < 10; row += 1) {
        state.grid[row][9].building = { type: 'woodcutter', level: 1 };
        state.grid[row][9].owner = 'cpu';
      }
      const { resources } = state.players.cpu;
      for (const key of Object.keys(resources) as (keyof typeof resources)[]) resources[key] = 0;
      resources.coins = 500;
      return { ...state };
    });
    game.endTurn();
    expect(game.state().players.cpu.marketBuys).toBeGreaterThan(0);
    expect(game.state().cpuLog.some((line) => /Köpte .*Bröd/.test(line))).toBe(true);
  });

  it('lets the Natt 2 storm damage unlit buildings from dygn 3 and repairs them for resources without an action', () => {
    game.state.update((state) => {
      state.turnNumber = 3;
      state.cycleStep = 6;
      state.players.player.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200, planks: 200, glass: 200, steel: 200, chemicals: 200 };
      state.grid[0][0].building = { type: 'woodcutter', level: 1 };
      state.grid[0][0].owner = 'player';
      return state;
    });
    expect(game.isProtectedAt(0, 0)).toBe(false);
    game.endTurn();
    expect(game.state().grid[0][0].building?.damaged).toBe(true);
    expect(game.state().grid[5][2].building?.damaged).toBeFalsy();
    expect(game.buildingOutput(0, 0)).toEqual({ wood: 4.5 });

    const actions = game.player.actionsRemaining;
    expect(game.repairAt(0, 0)).toBe(true);
    expect(game.state().grid[0][0].building?.damaged).toBe(false);
    expect(game.player.actionsRemaining).toBe(actions);
  });

  it('describes the next lighthouse step with research and upgrade requirements', () => {
    const step = game.nextStep();
    expect(step?.level).toBe(2);
    expect(step?.techDone).toBe(false);
    expect(step?.techsLeft).toBe(1);
    expect(game.nextResearch()?.key).toBe('beacon_masonry');
    expect(step?.upgradeCost.map((item) => item.key)).toEqual(['wood', 'stone', 'coins']);
  });

  it('gives a trailing CPU an extra action on normal but not on easy', () => {
    const service = game as unknown as { cpuActionsFor(state: unknown, cpuId: string): { actions: number } };
    game.state.update((state) => { state.players.player.goalIndex = 2; return state; });
    expect(service.cpuActionsFor(game.state(), 'cpu').actions).toBe(4);
    game.startNewMatch('easy');
    game.state.update((state) => { state.players.cpu.goalIndex = 1; return state; });
    expect(service.cpuActionsFor(game.state(), 'cpu').actions).toBe(2);
  });

  it('keeps a plain duel with one CPU named "CPU"', () => {
    expect(game.state().seats).toEqual(['player', 'cpu']);
    expect(game.seatName('cpu')).toBe('CPU');
  });

  it('runs every CPU seat in turn order and logs who made each move', () => {
    game.state.update((state) => {
      // An extra CPU with its own lighthouse and cottage on the far side of the board.
      const template = structuredClone(state.players.cpu);
      state.players.cpu2 = template;
      state.seats = ['player', 'cpu', 'cpu2'];
      state.grid[0][8].owner = 'cpu2';
      state.grid[0][8].building = { type: 'lighthouse', level: 1 };
      state.grid[0][7].owner = 'cpu2';
      state.grid[0][7].building = { type: 'cottage', level: 1 };
      state.players.cpu2.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200, planks: 200, glass: 200, steel: 200, chemicals: 200 };
      return state;
    });
    expect(game.seatName('cpu')).toBe('CPU 1');
    expect(game.seatName('cpu2')).toBe('CPU 2');
    game.endTurn([]);
    const state = game.state();
    expect(state.cpuActors).toHaveLength(state.cpuLog.length);
    expect(state.cpuActors).toContain('cpu2');
    const firstSecond = state.cpuActors!.indexOf('cpu2');
    expect(state.cpuActors!.slice(firstSecond).every((actor) => actor === 'cpu2')).toBe(true);
    expect(state.players.cpu2?.hand).toHaveLength(5);
    expect(state.players.cpu2?.actionsRemaining).toBe(3);
  });

  describe('the round island', () => {
    for (const seats of [3, 4]) {
      it(`splits it into ${seats} equal wedges with a lighthouse and cottage each`, () => {
        game.startNewMatch('normal', seats);
        const state = game.state();
        expect(state.layout).toBe('ring');
        expect(state.seats).toHaveLength(seats);
        expect(state.grid).toHaveLength(16);
        const sizes = state.seats.map((seat) => state.grid.flat().filter((tile) => tile.home === seat).length);
        expect(new Set(sizes).size).toBe(1);
        expect(sizes[0]).toBeGreaterThanOrEqual(38);
        for (const seat of state.seats) {
          const own = state.grid.flat().filter((tile) => tile.owner === seat).map((tile) => tile.building?.type).sort();
          expect(own).toEqual(['cottage', 'lighthouse']);
          const coast = state.grid.flat().filter((tile) => tile.home === seat && tile.terrain === 'coast');
          expect(coast.length).toBeGreaterThanOrEqual(4);
        }
        // No two wedges touch: canal or sea always lies between them.
        for (const tile of state.grid.flat()) {
          for (const [dr, dc] of [[0, 1], [1, 0]]) {
            const next = state.grid[tile.row + dr]?.[tile.column + dc];
            if (tile.home && next?.home) expect(next.home).toBe(tile.home);
          }
        }
        // Coast only where land meets water.
        const water = (row: number, column: number) => { const t = state.grid[row]?.[column]; return !t || t.zone === 'canal' || t.zone === 'sea'; };
        for (const tile of state.grid.flat().filter((candidate) => candidate.terrain === 'coast')) {
          expect([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dr, dc]) => water(tile.row + dr, tile.column + dc))).toBe(true);
        }
      });
    }

    it('gives all four wedges exactly the same terrain, turned around the centre', () => {
      game.startNewMatch('normal', 4);
      const grid = game.state().grid;
      for (const tile of grid.flat().filter((candidate) => candidate.home === 'player')) {
        // A quarter turn on a 16 × 16 board maps (row, column) to (column, 15 − row).
        expect(grid[tile.column][15 - tile.row].terrain).toBe(tile.terrain);
      }
    });

    it('lets a bridge span the canal arm between two neighbours in one action', () => {
      game.startNewMatch('normal', 4);
      game.state.update((state) => {
        state.players.player.techs.border_expedition = true;
        state.players.player.resources = { wood: 300, stone: 300, iron: 300, grain: 300, bread: 300, tools: 300, coins: 300, science: 300, planks: 300, glass: 300, steel: 300, chemicals: 300 };
        // A smithy and a row of buildings out to the canal arm north of the human's wedge.
        const home = game.homeTile(state);
        for (let row = home.row - 1; row >= 9; row -= 1) state.grid[row][home.column] = { ...state.grid[row][home.column], owner: 'player', building: { type: 'smithy', level: 1 } };
        state.players.player.hand[0].buildingType = 'bridge';
        return { ...state };
      });
      const home = game.homeTile();
      expect(game.state().grid[8][home.column].zone).toBe('canal');
      expect(game.canBuildAt(8, home.column, 0)).toBe(true);
      expect(game.buildAt(8, home.column, 0)).toBe(true);
      const grid = game.state().grid;
      expect(grid[8][home.column].building?.type).toBe('bridge');
      expect(grid[7][home.column].building?.type).toBe('bridge');
      expect([grid[7][home.column], grid[8][home.column]].filter((tile) => tile.building?.bridgeTail)).toHaveLength(1);
      expect(grid[6][home.column].home).toBe('cpu');
      expect(game.player.actionsRemaining).toBe(2);
    });

    it('lets four seats play a whole match without stalling', () => {
      game.startNewMatch('hard', 4);
      let rounds = 0;
      while (!game.state().winner && rounds < 200) {
        game.endTurn();
        rounds += 1;
      }
      expect(game.state().winner).not.toBeNull();
      expect(rounds).toBeLessThan(200);
    });

    it('puts an islet on every canal arm and Kungsholmen in the middle', () => {
      for (const seats of [3, 4]) {
        game.startNewMatch('normal', seats);
        const islets = game.state().islets;
        expect(islets).toHaveLength(seats + 1);
        expect(islets.filter((islet) => islet.king).map((islet) => islet.name)).toEqual(['Kungsholmen']);
        for (const islet of islets) {
          // Every islet covers canal water, so no bridge can cross under it.
          const covered = game.state().grid.flat().filter((tile) => game.isletAt(tile.row, tile.column) === islets.indexOf(islet));
          expect(covered.length).toBeGreaterThan(0);
          expect(covered.every((tile) => tile.zone === 'canal')).toBe(true);
        }
      }
    });

    it('lets the human reach Kungsholmen from the inner corner of their wedge and gives its holder an extra action', () => {
      game.startNewMatch('normal', 4);
      game.state.update((state) => {
        state.turnNumber = 3;
        state.players.player.resources = { wood: 300, stone: 300, iron: 300, grain: 300, bread: 300, tools: 300, coins: 300, science: 300, planks: 300, glass: 300, steel: 300, chemicals: 300 };
        // The human's wedge is the lower-left quarter; its inner corner faces the centre at (9, 6).
        state.grid[9][6] = { ...state.grid[9][6], owner: 'player', building: { type: 'woodcutter', level: 1 } };
        state.grid[9][5] = { ...state.grid[9][5], owner: 'player', building: { type: 'woodcutter', level: 1 } };
        return { ...state };
      });
      const king = game.state().islets.findIndex((islet) => islet.king);
      expect(game.state().grid[9][6].home).toBe('player');
      expect(game.isletBlocker(king)).toBe('');
      expect(game.claimIslet(king)).toEqual({ roll: null, won: true });
      expect(game.state().islets[king].owner).toBe('player');
      game.endTurn([]);
      if (game.state().islets[king].owner === 'player') expect(game.player.actionsRemaining).toBe(4);
    });

    it('starts a new match with the same number of seats by default', () => {
      game.startNewMatch('easy', 3);
      game.startNewMatch('normal');
      expect(game.state().seats).toEqual(['player', 'cpu', 'cpu2']);
      game.startNewMatch('normal', 2);
      expect(game.state().layout).toBe('duel');
      expect(game.state().grid).toHaveLength(10);
    });

    it('tunes CPU production to the number of seats', () => {
      const production = () => (game as unknown as { cpuProduction(state: unknown): number }).cpuProduction(game.state());
      game.startNewMatch('hard', 2);
      expect(production()).toBe(DIFFICULTIES.hard.production);
      game.startNewMatch('hard', 4);
      expect(production()).toBe(DIFFICULTIES.hard.crowdProduction?.[4]);
      game.startNewMatch('easy', 3);
      expect(production()).toBe(DIFFICULTIES.easy.crowdProduction?.[3]);
    });
  });

  it('lets the CPU finish a match on its own without stalling', () => {
    game.startNewMatch('hard');
    let rounds = 0;
    while (!game.state().winner && rounds < 150) {
      game.endTurn();
      rounds += 1;
    }
    expect(game.state().winner).toBe('cpu');
    expect(game.state().cpuLog.length).toBeGreaterThan(0);
  });

  it('undoes the latest player action within the turn and forgets history when the turn ends', () => {
    game.state.update((state) => {
      state.players.player.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200, planks: 200, glass: 200, steel: 200, chemicals: 200 };
      return state;
    });
    expect(game.unlockTech('beacon_masonry')).toBe(true);
    expect(game.upgradeAt(5, 1)).toBe(true);
    expect(game.undoCount()).toBe(2);

    expect(game.undo()).toBe(true);
    expect(game.state().grid[5][1].building?.level).toBe(1);
    expect(game.player.techs.beacon_masonry).toBe(true);
    expect(game.player.actionsRemaining).toBe(3);

    game.endTurn();
    expect(game.undoCount()).toBe(0);
    expect(game.undo()).toBe(false);
  });

  it('previews what a card would produce on a tile and whether it is lit', () => {
    game.state.update((state) => {
      state.grid[4][2].terrain = 'iron_vein';
      return state;
    });
    const preview = game.previewAt(4, 2, 'quarry');
    expect(preview?.buildable).toBe(true);
    expect(preview?.lit).toBe(true);
    expect(preview?.output).toEqual({ stone: 9.1, iron: 2.6 });
    expect(game.previewAt(0, 0, 'quarry')?.buildable).toBe(false);
  });

  it('online, replays only the moves made since you pressed Klar', () => {
    const link = { move: vi.fn(), done: vi.fn(), serverTile: (row: number, column: number) => ({ row, column }), seatsAhead: () => [] };
    const base = structuredClone(game.state());
    const serverState = (lines: number) => ({
      ...structuredClone(base),
      cpuLog: Array.from({ length: lines }, (_, index) => `Drag ${index}.`),
      cpuSpots: Array.from({ length: lines }, () => null),
      cpuActors: Array.from({ length: lines }, () => 'cpu' as const),
      logStart: 0,
    });
    game.enterOnline(link);
    game.applyOnline(serverState(5), true);
    expect(game.state().cpuLog).toHaveLength(0);
    for (const total of [8, 11, 14]) {
      game.endTurn();
      game.applyOnline(serverState(total), true);
      expect(game.state().cpuLog).toEqual([`Drag ${total - 3}.`, `Drag ${total - 2}.`, `Drag ${total - 1}.`]);
    }
  });

  it('turns an upgraded building into a new kind that delivers a new material', () => {
    game.state.update((state) => {
      state.grid[5][3].building = { type: 'woodcutter', level: 1 };
      state.grid[5][3].owner = 'player';
      return state;
    });
    expect(game.buildingOutput(5, 3)).toEqual({ wood: 9 });
    expect(game.nextLevelOutput(5, 3)).toEqual({ wood: 9, planks: 4 });
    expect(game.upgradeAt(5, 3)).toBe(true);
    expect(game.status()).toBe('Skogshuggare blev Sågverk.');
    expect(game.buildingOutput(5, 3)).toEqual({ wood: 9, planks: 4 });
    expect(game.forecast().planks).toBe(4);
  });

  it('asks every research step only for materials that can be made by then', () => {
    for (const [index, key] of TECH_CHAIN.entries()) {
      const done = TECH_CHAIN.slice(0, index);
      for (const material of Object.keys(DUEL_TECHS[key].cost) as (keyof typeof REFINED_SOURCES)[]) {
        const source = REFINED_SOURCES[material];
        if (!source) continue;
        const required = DUEL_BUILDINGS[source].requiresTech;
        expect(!required || done.includes(required), `${key} needs ${material}`).toBe(true);
        expect(buildingForm(source, 2).produces[material]).toBeGreaterThan(0);
      }
    }
  });

  it('will not research without the new material, and spends it when it is there', () => {
    game.state.update((state) => {
      Object.assign(state.players.player.techs, { beacon_masonry: true, coastal_navigation: true });
      Object.assign(state.players.player.resources, { science: 50, planks: 2 });
      return state;
    });
    expect(game.unlockTech('archiving')).toBe(false);
    game.state.update((state) => { state.players.player.resources.planks = 4; return state; });
    expect(game.unlockTech('archiving')).toBe(true);
    expect(game.player.resources.planks).toBe(1);
  });

  it('opens matches saved before the new materials with none of them in store', () => {
    const old = structuredClone(game.state());
    for (const player of Object.values(old.players)) {
      for (const key of ['planks', 'glass', 'steel', 'chemicals'] as const) delete (player.resources as Partial<typeof player.resources>)[key];
    }
    localStorage.setItem(DUEL_SAVE_KEY, JSON.stringify(old));
    const reopened = new DuelGameService();
    expect(reopened.player.resources).toMatchObject({ wood: old.players.player.resources.wood, planks: 0, glass: 0, steel: 0, chemicals: 0 });
    reopened.endTurn();
    expect(Object.values(reopened.player.resources).every(Number.isFinite)).toBe(true);
  });

  describe('the black market', () => {
    const set = (resources: Partial<Record<ResourceKey, number>>, seat: 'player' | 'cpu' = 'player') => game.state.update((state) => {
      Object.assign(state.players[seat]!.resources, resources);
      return state;
    });

    it('sells goods for coins without an action or a harbour, and gets dearer with every purchase', () => {
      set({ coins: 100, steel: 0, wood: 0 });
      const actions = game.player.actionsRemaining;
      expect(game.marketPrice('steel')).toBe(16);
      expect(game.buyGoods('steel')).toBe(true);
      expect(game.player.resources).toMatchObject({ steel: 4, coins: 84 });
      expect(game.player.actionsRemaining).toBe(actions);
      expect(game.marketPrice('steel')).toBe(20);
      expect(game.marketPrice('wood')).toBe(10);
      expect(game.marketPrice('steel', 'cpu')).toBe(16);
      game.undo();
      expect(game.player.resources).toMatchObject({ steel: 0, coins: 100 });
      expect(game.marketPrice('steel')).toBe(16);
    });

    it('refuses a purchase the coins do not cover, and never sells science', () => {
      set({ coins: 15, steel: 0 });
      expect(game.buyGoods('steel')).toBe(false);
      set({ coins: 1000 });
      expect(game.buyGoods('science')).toBe(false);
      expect(game.player.resources).toMatchObject({ steel: 0, coins: 1000 });
    });

    it('lets the computer buy what its next research lacks', () => {
      set({ science: 500, stone: 0, coins: 60 }, 'cpu');
      game.endTurn();
      expect(game.state().cpuLog.join()).toContain('på svarta marknaden');
      expect(game.state().players.cpu.techs.beacon_masonry).toBe(true);
      expect(game.state().players.cpu.marketBuys).toBeGreaterThan(0);
    });
  });

  it('stops a match against the computer after 110 rounds, and the most hearts win', () => {
    const at = (turnNumber: number, cycleStep: 1 | 2) => {
      game.startNewMatch('normal', 2);
      const state = game.state();
      Object.assign(state, { turnNumber, cycleStep });
      const tower = (seat: string) => state.grid.flat().find((tile) => tile.owner === seat && tile.building?.type === 'lighthouse')!.building!;
      Object.assign(tower('player'), { level: 6, wounds: 0 });
      Object.assign(tower('cpu'), { level: 3, wounds: 2 });
      game.endTurn();
      return game.state();
    };
    expect(at(19, 1).winner).toBeNull();
    expect(at(19, 2)).toMatchObject({ winner: 'player', phase: 'ended', verdict: { by: 'hearts', limit: { unit: 'rounds', count: 110 } } });
    expect(game.status()).toBe('Runda 110 var den sista. Du vann!');
  });
});
