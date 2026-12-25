import { beforeEach, describe, expect, it } from 'vitest';
import { DOOM_DAY, MEND_COST, TOWER_RISK_DAY, TECH_CHAIN, TRUCE_ENDS_DAY, doomForecast, isDoomNight, lighthouseHearts } from './duel-data';
import { duelEngine } from './duel-engine';
import { DuelRules } from './duel-rules';
import { DuelGameState, DuelPlayerId } from './duel.models';
import { BuildingInstance, BuildingType, ResourceKey } from './game.models';

const upTo = (key: (typeof TECH_CHAIN)[number]) => Object.fromEntries(TECH_CHAIN.slice(0, TECH_CHAIN.indexOf(key) + 1).map((tech) => [tech, true]));

describe('knocking out a lighthouse', () => {
  let game: DuelRules;
  const change = (edit: (state: DuelGameState) => void) => game.state.update((state) => { edit(state); return state; });
  const put = (row: number, column: number, type: BuildingType, owner: DuelPlayerId, extra: Partial<BuildingInstance> = {}) => change((state) => {
    Object.assign(state.grid[row][column], { owner, building: { type, level: 1, ...extra } });
  });
  const fyr = (seat: DuelPlayerId) => game.state().grid.flat().find((tile) => tile.owner === seat && tile.building?.type === 'lighthouse')!;
  /** Fires again at once: a fresh beam, a fresh round for the victim and a full set of actions. */
  const shoot = (row: number, column: number) => {
    change((state) => {
      state.players.player.laserAt = undefined;
      state.players.player.actionsRemaining = 3;
      for (const seat of state.seats) state.players[seat]!.hits = undefined;
    });
    return game.fireLaser(row, column);
  };
  const setUp = (seats: number) => {
    game = new DuelRules({ storage: null });
    game.startNewMatch('normal', seats);
    change((state) => {
      state.cycleStep = 4;
      state.players.player.techs = upTo('beacon_laser');
      for (const seat of state.seats.slice(1)) state.players[seat]!.techs = upTo('mirror_shield');
      for (const key of Object.keys(state.players.player.resources) as ResourceKey[]) state.players.player.resources[key] = 900;
    });
  };

  beforeEach(() => setUp(2));

  it('does not end the match when the lighthouse is finished', () => {
    change((state) => {
      state.players.player.techs = upTo('grand_beacon');
      fyr('player').building!.level = 5;
    });
    expect(game.upgradeAt(fyr('player').row, fyr('player').column)).toBe(true);
    expect(game.state().players.player.goalIndex).toBe(5);
    expect(game.state().winner).toBeNull();
  });

  it('lets the lighthouse be hit directly, whatever stands beside it', () => {
    const { row, column } = fyr('cpu');
    put(row - 1, column, 'woodcutter', 'cpu');
    expect(game.targetBlocker('laser', row, column)).toBe('');
  });

  it('stops a building that was hit until dawn, also for repairs, and halves it after that', () => {
    const { row, column } = fyr('player');
    put(row - 1, column, 'quarry', 'player', { damaged: true, burningTurn: game.state().turnNumber });
    const spot = () => game.state().grid[row - 1][column];
    expect(game.isBurning(spot())).toBe(true);
    expect(game.buildingOutput(row - 1, column).stone ?? 0).toBe(0);
    expect(game.repairAt(row - 1, column)).toBe(false);
    change((state) => { state.turnNumber += 1; state.cycleStep = 1; });
    const limping = game.buildingOutput(row - 1, column).stone!;
    expect(limping).toBeGreaterThan(0);
    expect(game.repairAt(row - 1, column)).toBe(true);
    expect(game.buildingOutput(row - 1, column).stone).toBeGreaterThan(limping);
  });

  it('makes the computer hit the production while its rival can pay for repairs, and the lighthouse once it cannot', () => {
    const { row, column } = fyr('cpu');
    put(row - 1, column, 'quarry', 'cpu');
    change(() => { fyr('cpu').building!.level = 4; });
    const value = (tile: object) => (game as unknown as { targetValue(state: DuelGameState, tile: object): number }).targetValue(game.state(), tile);
    const quarry = () => game.state().grid[row - 1][column];
    change((state) => { Object.assign(state.players.cpu.resources, { stone: 200, planks: 200, steel: 200 }); });
    expect(value(quarry())).toBeGreaterThan(value(fyr('cpu')));
    change((state) => { state.players.cpu.resources.steel = 0; });
    expect(value(fyr('cpu'))).toBeGreaterThan(value(quarry()));
  });

  it('takes a heart a hit, and the match with the last one', () => {
    const { row, column } = fyr('cpu');
    for (let hit = 1; hit < lighthouseHearts(1); hit += 1) {
      expect(shoot(row, column)).toBe(true);
      expect(game.lighthouseHealth('cpu').hearts).toBe(lighthouseHearts(1) - hit);
      expect(game.state().winner).toBeNull();
    }
    expect(shoot(row, column)).toBe(true);
    expect(game.state()).toMatchObject({ winner: 'player', phase: 'ended' });
    expect(game.state().players.cpu.out).toBe(true);
    expect(game.state().grid.flat().some((tile) => tile.owner === 'cpu')).toBe(false);
    expect(game.state().lastShot?.razed?.length).toBeGreaterThan(0);
  });

  it.each([[2, 1], [5, 2]] as const)('fires at any hour from level 6, but takes two hearts only in the dark (step %i: %i)', (step, hearts) => {
    change((state) => {
      state.cycleStep = step;
      fyr('player').building!.level = 6;
      fyr('cpu').building!.level = 3;
    });
    expect(shoot(fyr('cpu').row, fyr('cpu').column)).toBe(true);
    expect(game.lighthouseHealth('cpu').hearts).toBe(lighthouseHearts(3) - hearts);
  });

  it('lets the easy computer attack twice a dygn, and no more', () => {
    change((state) => {
      state.difficulty = 'easy';
      state.players.cpu.techs = upTo('beacon_laser');
      state.players.cpu.actionsRemaining = 3;
      state.players.player.techs = upTo('mirror_shield');
      for (const key of Object.keys(state.players.cpu.resources) as ResourceKey[]) state.players.cpu.resources[key] = 900;
    });
    const moves = (count: number) => {
      change((state) => { state.players.cpu.attacks = { turn: state.turnNumber, count }; });
      return (game as unknown as { attackMoves(state: DuelGameState, owner: DuelPlayerId): unknown[] }).attackMoves(game.state(), 'cpu').length;
    };
    expect(moves(1)).toBeGreaterThan(0);
    expect(moves(2)).toBe(0);
  });

  it('ends the truce for a seat that never researches shields', () => {
    change((state) => { state.players.cpu.techs = {}; });
    const { row, column } = fyr('cpu');
    expect(game.targetBlocker('laser', row, column)).toContain('fredad');
    change((state) => { state.turnNumber = TRUCE_ENDS_DAY; });
    expect(game.targetBlocker('laser', row, column)).toBe('');
  });

  it('mends as many hearts as the stores can pay for, without an action', () => {
    change((state) => {
      Object.assign(fyr('player').building!, { level: 3, wounds: 3 });
      state.players.player.resources.steel = MEND_COST.steel! * 2;
    });
    const { row, column } = fyr('player');
    expect(game.repairAt(row, column)).toBe(true);
    expect(game.repairAt(row, column)).toBe(true);
    expect(fyr('player').building!.wounds).toBe(1);
    expect(game.state().players.player.actionsRemaining).toBe(3);
    expect(game.repairAt(row, column)).toBe(false);
  });

  it('lets the others play on when one of several is out, on free land', () => {
    setUp(3);
    change(() => { fyr('cpu').building!.wounds = lighthouseHearts(1) - 1; });
    change((state) => { state.islets[0].owner = 'cpu'; });
    const { row, column } = fyr('cpu');
    change((state) => { for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const next = state.grid[row + dr][column + dc]; if (next.building?.type !== 'cottage') next.building = null; } });
    expect(shoot(row, column)).toBe(true);
    expect(game.state().winner).toBeNull();
    expect(game.standing()).toEqual(['player', 'cpu2']);
    expect(game.state().islets[0].owner).toBeNull();
    game.endTurn();
    expect(game.state().players.cpu.hand).toHaveLength(0);
    expect(game.state().cpuActors).not.toContain('cpu');
  });

  it('wears every lighthouse down in the end, but always leaves one', () => {
    change((state) => {
      Object.assign(state, { cycleStep: 6, turnNumber: DOOM_DAY + 4 });
      for (const seat of state.seats) state.players[seat]!.hand = [];
      fyr('player').building!.level = 2;
      state.players.cpu.resources = Object.fromEntries(Object.keys(state.players.cpu.resources).map((key) => [key, 0])) as typeof state.players.cpu.resources;
    });
    game.endTurn();
    expect(game.state().winner).toBe('player');
    expect(game.lighthouseHealth('player').hearts).toBe(1);
    // What the screen needs to show the strike: who lost how much, and the island that fell.
    const { doom } = game.state();
    expect(doom).toMatchObject({ turn: DOOM_DAY + 5, final: true });
    expect(doom!.hits.find((hit) => hit.seat === 'player')).toMatchObject({ loss: lighthouseHearts(2) - 1 });
    expect(doom!.hits.find((hit) => hit.seat === 'cpu')!.razed!.length).toBeGreaterThan(0);
  });

  it('lets tall towers draw a bolt to their own island before the weather comes for all', () => {
    const dawn = (roll: number, wounds = 0) => {
      setUp(2);
      change((state) => {
        Object.assign(state, { cycleStep: 6, turnNumber: TOWER_RISK_DAY });
        for (const seat of state.seats) Object.assign(state.players[seat]!, { hand: [], techs: {} });
        Object.assign(fyr('player').building!, { level: 5, wounds });
      });
      const risk = game.boltRisk('player');
      (game as unknown as { random: () => number }).random = () => roll;
      game.endTurn();
      return risk;
    };
    expect(dawn(0.29)).toBeCloseTo(0.3);
    expect(game.lighthouseHealth('player')).toMatchObject({ hearts: lighthouseHearts(5) - 1, gone: 1 });
    expect(game.lighthouseHealth('cpu').gone).toBe(0);
    expect(game.state().doom).toMatchObject({ towers: true, final: false, hits: [{ seat: 'player', loss: 1 }] });
    dawn(0.31);
    expect(game.lighthouseHealth('player').gone).toBe(0);
    // The last heart is spared, and nobody's towers matter before the first risky dawn.
    expect(dawn(0, lighthouseHearts(5) - 1)).toBe(0);
    expect(game.lighthouseHealth('player').hearts).toBe(1);
    change((state) => { state.turnNumber = TOWER_RISK_DAY - 2; fyr('player').building!.wounds = 0; });
    expect(game.boltRisk('player')).toBe(0);
  });

  it('counts down to the weather from two dygn before', () => {
    expect(doomForecast(DOOM_DAY - 3, 6)).toBeNull();
    expect(doomForecast(DOOM_DAY - 2, 1)).toEqual({ rounds: 12, loss: 1 });
    expect(doomForecast(DOOM_DAY - 1, 6)).toEqual({ rounds: 1, loss: 1 });
    expect(doomForecast(DOOM_DAY, 1)).toEqual({ rounds: 6, loss: 2 });
    expect([4, 5].map((step) => isDoomNight(DOOM_DAY - 1, step))).toEqual([false, true]);
    expect(isDoomNight(DOOM_DAY - 2, 6)).toBe(false);
  });

  it('keeps the hearts the weather took, and lets the rest be mended', () => {
    change((state) => {
      Object.assign(state, { cycleStep: 6, turnNumber: DOOM_DAY - 1 });
      for (const seat of state.seats) Object.assign(state.players[seat]!, { hand: [], techs: {} });
      Object.assign(fyr('player').building!, { level: 4, wounds: 1 });
    });
    game.endTurn();
    expect(game.lighthouseHealth('player')).toEqual({ hearts: lighthouseHearts(4) - 2, most: lighthouseHearts(4), gone: 1 });
    change((state) => { Object.assign(state.players.player.resources, { stone: 200, planks: 200, steel: 200 }); });
    const { row, column } = fyr('player');
    expect(game.repairAt(row, column)).toBe(true);
    expect(game.repairAt(row, column)).toBe(false);
    expect(game.mendBlocker()).toContain('domedagsvädret');
    expect(game.lighthouseHealth('player').hearts).toBe(lighthouseHearts(4) - 1);
  });

  it('passes a fallen person’s turns online and ends when one is left', () => {
    const match = duelEngine.create(3, 7, [0, 1]);
    Object.assign(match.duel.players.cpu!, { out: true, actionsRemaining: 0 });
    expect(duelEngine.out(match, 1)).toBe(true);
    duelEngine.endTurn(match, 0, 'done');
    duelEngine.endTurn(match, 1, 'cpu');
    duelEngine.endTurn(match, 2, 'cpu');
    expect(match.duel.cycleStep).toBe(2);
    expect(match.duel.players.cpu!.actionsRemaining).toBe(0);
  });
});
