import { beforeEach, describe, expect, it } from 'vitest';
import { PRISM_COST, TECH_CHAIN, fogLeft } from './duel-data';
import { duelEngine } from './duel-engine';
import { DuelRules } from './duel-rules';
import { DuelCycleStep, DuelGameState, DuelPlayerId, IsletStation } from './duel.models';
import { BuildingType } from './game.models';
import { seatMap, toLocalState } from '../online/seat-view';
import { waterRoute } from '../scene/water-route';

const upTo = (key: (typeof TECH_CHAIN)[number]) => Object.fromEntries(TECH_CHAIN.slice(0, TECH_CHAIN.indexOf(key) + 1).map((tech) => [tech, true]));

describe('weapons and defences', () => {
  let game: DuelRules;
  const change = (edit: (state: DuelGameState) => void) => game.state.update((state) => { edit(state); return state; });
  const put = (row: number, column: number, type: BuildingType, owner: DuelPlayerId, level = 1) => change((state) => {
    Object.assign(state.grid[row][column], { owner, building: { type, level } });
  });
  const at = (row: number, column: number) => game.state().grid[row][column].building;

  beforeEach(() => {
    game = new DuelRules({ storage: null });
    game.startNewMatch('normal', 2);
    change((state) => {
      state.cycleStep = 4;
      state.players.player.techs = upTo('bomb_ship');
      state.players.cpu.techs = upTo('mirror_shield');
      for (const key of Object.keys(state.players.player.resources) as (keyof typeof state.players.player.resources)[]) state.players.player.resources[key] = 500;
    });
    put(2, 8, 'woodcutter', 'cpu');
    put(5, 0, 'harbor', 'player');
  });

  it('damages on the first hit and destroys on the second, once a round and only in the dark', () => {
    change((state) => { state.cycleStep = 2; });
    expect(game.fireLaser(2, 8)).toBe(false);
    change((state) => { state.cycleStep = 4; });
    expect(game.fireLaser(2, 8)).toBe(true);
    expect(at(2, 8)?.damaged).toBe(true);
    expect(game.undoCount()).toBe(0);
    expect(game.fireLaser(2, 8)).toBe(false);
    change((state) => { state.players.player.laserAt = undefined; });
    expect(game.fireLaser(2, 8)).toBe(true);
    expect(at(2, 8)).toBeNull();
    expect(game.state().grid[2][8].owner).toBeNull();
  });

  it('remembers what damaged a building, and from whose hand', () => {
    game.fireLaser(2, 8);
    expect(at(2, 8)?.damagedBy).toEqual({ cause: 'laser', by: 'player' });
    // The other person online sees the shot as coming from the rival across the canal.
    const local = toLocalState(game.state(), seatMap(['player', 'cpu'], 1, 'duel'), ['Ada', 'Bo']);
    expect(local.grid[2][1].building?.damagedBy).toEqual({ cause: 'laser', by: 'cpu' });

    change((state) => {
      Object.assign(state, { cycleStep: 6, turnNumber: 3 });
      state.players.player.techs = {};
    });
    put(9, 0, 'woodcutter', 'player');
    game.endTurn();
    expect(at(9, 0)).toMatchObject({ damaged: true, damagedBy: { cause: 'storm' } });
  });

  it('spares the cottage, and anyone without the shield research early on', () => {
    expect(game.fireLaser(5, 7)).toBe(false);
    change((state) => { state.players.cpu.techs = upTo('storm_catcher'); });
    expect(game.targetBlocker('laser', 2, 8)).toContain('fredad');
    expect(game.fireLaser(2, 8)).toBe(false);
  });

  it('lets a mirror shield stop one beam a dygn, two under the dome, and bounce it at level 3', () => {
    put(3, 8, 'mirror_shield', 'cpu');
    expect(game.fireLaser(2, 8)).toBe(true);
    expect(at(2, 8)?.damaged).toBeFalsy();
    expect(game.shieldCharges(3, 8)).toBe(0);
    change((state) => { state.players.cpu.techs.shield_dome = true; });
    expect(game.shieldCharges(3, 8)).toBe(1);

    change((state) => { state.grid[3][8].building = { type: 'mirror_shield', level: 3 }; state.players.player.laserAt = undefined; });
    expect(game.fireLaser(2, 8)).toBe(true);
    expect(at(5, 0)?.damaged).toBe(true);
  });

  it('asks for the dome research and its own materials before a prism shield', () => {
    put(6, 1, 'mirror_shield', 'player', 2);
    change((state) => { state.players.player.techs = upTo('laser_overload'); state.players.player.techs.shield_dome = false; Object.assign(state.players.player.resources, PRISM_COST); });
    expect(game.upgradeAt(6, 1)).toBe(false);
    expect(game.status()).toContain('Skyddskupol');
    change((state) => { state.players.player.techs.shield_dome = true; });
    expect(game.upgradeAt(6, 1)).toBe(true);
    expect(at(6, 1)?.level).toBe(3);
    expect(game.player.resources.chemicals).toBe(0);
  });

  it.each([[1, 2], [2, 3]])('reaches further than its neighbours: a level %i shield covers %i tiles', (level, reach) => {
    put(6, 8, 'mirror_shield', 'cpu', level);
    put(6 - reach, 8, 'woodcutter', 'cpu');
    put(5 - reach, 8, 'woodcutter', 'cpu');
    expect(game.isShieldedAt(6 - reach, 8)).toBe(true);
    expect(game.isShieldedAt(5 - reach, 8)).toBe(false);
  });

  it('lands the bomb when the next turn begins, and a net stops it', () => {
    put(2, 9, 'harbor', 'cpu');
    expect(game.targetBlocker('bomb', 2, 8)).toContain('Bombskepp');
    expect(game.launchBomb(2, 9)).toBe(true);
    expect(at(2, 9)?.damaged).toBeFalsy();
    expect(game.launchBomb(2, 9)).toBe(false);
    change((state) => { state.grid[2][9].building!.net = 1; });
    game.endTurn();
    expect(game.player.bombShip).toBeNull();
    expect(game.state().roundReport.some((line) => line.includes('nätet'))).toBe(true);
    expect(at(2, 9)?.damaged).toBeFalsy();
    expect(at(2, 9)?.net).toBe(0);
  });

  it('lets bombs reach every building by the water, whatever land it stands on', () => {
    put(1, 9, 'woodcutter', 'cpu');
    put(4, 6, 'woodcutter', 'cpu');
    change((state) => { for (const [row, column] of [[1, 9], [4, 6]]) state.grid[row][column].terrain = 'forest'; });
    expect(game.targetBlocker('bomb', 1, 9)).toBe('');
    expect(game.targetBlocker('bomb', 4, 6)).toBe('');
    expect(game.targetBlocker('bomb', 2, 8)).toContain('intill vatten');
  });

  describe('a bridge that is blown up', () => {
    const owner = (row: number, column: number) => game.state().grid[row][column].owner;
    const bridge = (row: number, column: number, seat: DuelPlayerId) => change((state) => {
      Object.assign(state.grid[row][column], { owner: seat, building: { type: 'bridge', level: 1 } });
      Object.assign(state.grid[row][column + 1], { owner: seat, building: { type: 'bridge', level: 1, bridgeTail: true } });
    });
    const blowUp = (row: number, column: number) => {
      change((state) => { state.grid[row][column].building!.damaged = true; state.players.player.laserAt = undefined; });
      return game.fireLaser(row, column);
    };

    beforeEach(() => {
      put(4, 6, 'woodcutter', 'cpu');
      bridge(4, 4, 'cpu');
      put(4, 3, 'quarry', 'cpu');
      put(3, 3, 'smithy', 'cpu', 2);
      put(9, 3, 'windmill', 'cpu');
    });

    it('gives the chain behind it to the keeper of the island, and nothing else', () => {
      expect(game.bridgeStakes(4, 5)).toEqual([{ row: 4, column: 3, to: 'player' }, { row: 3, column: 3, to: 'player' }]);
      expect(blowUp(4, 4)).toBe(true);
      expect([at(4, 4), at(4, 5)]).toEqual([null, null]);
      expect([owner(4, 3), owner(3, 3), owner(4, 6), owner(9, 3)]).toEqual(['player', 'player', 'cpu', 'cpu']);
      expect(at(3, 3)).toMatchObject({ type: 'smithy', level: 2 });
      expect(game.status()).toContain('2 byggnader på andra sidan bron tillföll dig.');
      const shot = game.state().lastShot!;
      expect(shot.handed).toHaveLength(2);
      const local = toLocalState(game.state(), seatMap(['player', 'cpu'], 1, 'duel'), ['Ada', 'Bo']);
      expect(local.lastShot?.handed?.[0]).toEqual({ row: 4, column: 6, to: 'cpu' });
    });

    it('changes nothing on the first hit, or when another bridge still holds the chain', () => {
      expect(game.fireLaser(4, 4)).toBe(true);
      expect(owner(4, 3)).toBe('cpu');
      bridge(3, 4, 'cpu');
      expect(game.bridgeStakes(4, 4)).toEqual([]);
      expect(blowUp(4, 4)).toBe(true);
      expect([owner(4, 3), owner(3, 3)]).toEqual(['cpu', 'cpu']);
    });

    it.each([true, false])('hands the chain over when its owner tears the bridge down, and undo takes it back (damaged: %s)', (damaged) => {
      put(6, 3, 'woodcutter', 'player');
      bridge(6, 4, 'player');
      put(6, 6, 'quarry', 'player');
      change((state) => { state.grid[6][4].building!.damaged = damaged; });
      game.demolishAt(6, 4);
      expect([owner(6, 6), owner(6, 3), owner(6, 4)]).toEqual(['cpu', 'player', null]);
      expect(game.status()).toContain('1 byggnad på andra sidan bron tillföll CPU.');
      expect(game.undo()).toBe(true);
      expect(owner(6, 6)).toBe('player');
      change((state) => { state.humans = ['player', 'cpu']; });
      game.demolishAt(6, 4);
      expect(game.state().cpuLog.at(-1)).toBe('Rev sin bro. 1 byggnad på andra sidan bron tillföll {cpu}.');
    });

    it('works for a bomb too, and against the player', () => {
      put(5, 9, 'harbor', 'cpu');
      put(6, 3, 'woodcutter', 'player');
      bridge(6, 4, 'player');
      put(6, 6, 'quarry', 'player');
      change((state) => {
        state.humans = ['player', 'cpu'];
        state.grid[6][4].building!.damaged = true;
        state.players.cpu.bombShip = { row: 6, column: 4, target: 'player', launchedAt: 0 };
      });
      game.endSeatTurn('player', 'done');
      expect([owner(6, 6), owner(6, 3)]).toEqual(['cpu', 'player']);
      expect(game.state().cpuLog.at(-1)).toContain('1 byggnad på andra sidan bron tillföll {cpu}.');
    });

    it('shares a chain over several islands on the round island', () => {
      game.startNewMatch('normal', 4);
      const { grid } = game.state();
      const homes = ['cpu', 'cpu2', 'cpu3'] as DuelPlayerId[];
      // The player's bridges: from home to a first island, and from there on to a second one.
      const rules = game as unknown as { spans(state: DuelGameState): { tiles: { row: number; column: number }[]; ends: DuelPlayerId[] }[] };
      const spans = rules.spans(game.state());
      const [first] = spans.filter((span) => span.ends.includes('player'));
      const near = first.ends.find((seat) => seat !== 'player')!;
      const second = spans.find((span) => span.ends.includes(near) && !span.ends.includes('player'))!;
      const far = second.ends.find((seat) => seat !== near)!;
      expect(homes).toContain(far);
      for (const span of [first, second]) span.tiles.forEach((spot, index) => change((state) => {
        Object.assign(state.grid[spot.row][spot.column], { owner: 'player', building: { type: 'bridge', level: 1, ...(index ? { bridgeTail: true } : {}) } });
      }));
      for (const tile of grid.flat()) if (tile.home === near && !tile.building) put(tile.row, tile.column, 'woodcutter', 'player');
      const beyond = second.tiles.flatMap((spot) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dr, dc]) => grid[spot.row + dr]?.[spot.column + dc])).find((tile) => tile?.home === far)!;
      put(beyond.row, beyond.column, 'quarry', 'player');
      const stakes = game.bridgeStakes(first.tiles[0].row, first.tiles[0].column);
      expect(stakes).toContainEqual({ row: beyond.row, column: beyond.column, to: far });
      expect(stakes).toContainEqual({ ...second.tiles[0], to: near });
      expect(stakes.filter(({ to }) => to === far)).toHaveLength(1);
      // Nobody is left to take over an island whose lighthouse has fallen.
      change((state) => { state.players[near]!.out = true; });
      expect(game.bridgeStakes(first.tiles[0].row, first.tiles[0].column)).toEqual([{ row: beyond.row, column: beyond.column, to: far }]);
    });
  });

  it('caps the attacks one seat takes in a round', () => {
    expect(game.fireLaser(2, 8)).toBe(true);
    change((state) => { state.players.cpu.hits!.count = 2; state.players.player.laserAt = undefined; });
    expect(game.fireLaser(2, 8)).toBe(false);
  });

  it('mounts nets on own harbours for materials but no action', () => {
    const actions = game.player.actionsRemaining;
    expect(game.mountNet(5, 0)).toBe(true);
    expect(at(5, 0)?.net).toBe(1);
    expect(game.player.actionsRemaining).toBe(actions);
    expect(game.mountNet(5, 0)).toBe(false);
  });

  it('takes a whole bridge down', () => {
    change((state) => {
      for (const column of [4, 5]) Object.assign(state.grid[4][column], { owner: 'cpu', building: { type: 'bridge', level: 1, damaged: false, ...(column === 5 ? { bridgeTail: true } : {}) } });
      state.players.player.techs.laser_overload = true;
    });
    expect(game.fireLaser(4, 5)).toBe(true);
    expect(at(4, 4)).toBeNull();
    expect(at(4, 5)).toBeNull();
  });

  it('works online: the victim reads about it as their own', () => {
    const online = duelEngine.create(2, 7, [0, 1]);
    online.duel.cycleStep = 4;
    online.duel.players.player.techs = upTo('beacon_laser');
    online.duel.players.cpu.techs = upTo('mirror_shield');
    Object.assign(online.duel.players.player.resources, { science: 100, tools: 50 });
    Object.assign(online.duel.grid[2][8], { owner: 'cpu', building: { type: 'woodcutter', level: 1 } });
    expect(duelEngine.apply(online, 0, { type: 'laser', row: 2, column: 8 })).toBeNull();
    const seen = (seat: number) => toLocalState(online.duel, seatMap(online.duel.seats, seat, 'duel'), ['Anna', 'Bo']);
    expect(seen(1).cpuLog.at(-1)).toBe('Fyrlasern skadade Skogshuggare hos dig.');
    expect(seen(0).cpuLog.at(-1)).toBe('Fyrlasern skadade Skogshuggare hos Bo.');
    expect(seen(1).grid[2][1].building?.damaged).toBe(true);
  });

  it('records each attack for the board, in step with the log and mirrored online', () => {
    put(3, 8, 'mirror_shield', 'cpu', 3);
    put(7, 8, 'woodcutter', 'cpu');
    expect(game.fireLaser(2, 8)).toBe(true);
    const bounced = game.state().lastShot!;
    expect(bounced).toMatchObject({ id: 1, by: 'player', kind: 'laser', at: { row: 2, column: 8 }, shield: { row: 3, column: 8 } });
    expect(bounced.hits).toHaveLength(1);
    expect(at(bounced.hits[0].row, bounced.hits[0].column)?.damaged).toBe(true);

    change((state) => { state.humans = ['player', 'cpu']; state.players.player.laserAt = undefined; });
    expect(game.fireLaser(7, 8)).toBe(true);
    const state = game.state();
    expect(state.cpuShots).toHaveLength(state.cpuLog.length);
    expect(state.cpuShots!.at(-1)).toMatchObject({ id: 2, outcome: 'damaged', hits: [{ row: 7, column: 8 }] });

    const rival = toLocalState(state, seatMap(state.seats, 1, 'duel'), ['Asta', 'Bo']);
    expect(rival.lastShot).toMatchObject({ by: 'cpu', at: { row: 7, column: 1 }, hits: [{ row: 7, column: 1 }] });
  });

  it('finds the bomb ship a way over the water, around the islets', () => {
    put(5, 3, 'harbor', 'player');
    put(8, 6, 'harbor', 'cpu');
    const route = waterRoute(game.state(), 'player', { row: 8, column: 6 });
    expect(route.length).toBeGreaterThan(2);
    for (const spot of route) expect(['canal', undefined]).toContain(game.state().grid[spot.row]?.[spot.column]?.zone);
    route.slice(1).forEach((spot, index) => expect(Math.abs(spot.row - route[index].row) + Math.abs(spot.column - route[index].column)).toBe(1));
    expect(route.at(-1)).toEqual({ row: 8, column: 5 });
  });

  describe('fog in a flask', () => {
    const fog = () => { const tile = game.state().grid.flat().find((spot) => spot.owner === 'cpu' && spot.building?.type === 'lighthouse')!; return [tile.row, tile.column] as const; };
    beforeEach(() => change((state) => { state.players.cpu.techs = upTo('beacon_laser'); Object.assign(state.players.cpu.resources, { science: 500, tools: 500 }); state.players.cpu.actionsRemaining = 3; }));

    it('puts out a rival laser for two rounds, for materials and an action, so a night always leaves one shot', () => {
      expect(game.weaponBlocker('laser', 'cpu')).toBe('');
      expect(game.releaseFog(...fog())).toBe(true);
      expect(game.state().players.player).toMatchObject({ actionsRemaining: 2, resources: { glass: 490, chemicals: 494 } });
      expect(game.state().lastShot).toMatchObject({ kind: 'fog', by: 'player', hits: [] });
      expect(game.weaponBlocker('laser', 'cpu')).toContain('den här rundan och nästa');
      change((state) => { state.cycleStep = 5; });
      expect(game.weaponBlocker('laser', 'cpu')).toContain('släckt den här rundan.');
      change((state) => { state.cycleStep = 6; });
      expect(game.weaponBlocker('laser', 'cpu')).toBe('');
    });

    it('costs a rival who has already played this round just as many turns', () => {
      const [row, column] = (() => { const tile = game.state().grid.flat().find((spot) => spot.owner === 'player' && spot.building?.type === 'lighthouse')!; return [tile.row, tile.column]; })();
      change((state) => {
        state.players.player.techs = upTo('beacon_laser');
        state.players.cpu.techs = upTo('storm_catcher');
        Object.assign(state.players.cpu.resources, { glass: 50, chemicals: 50 });
      });
      game.actor = 'cpu';
      expect(game.releaseFog(row, column)).toBe(true);
      change((state) => { state.cycleStep = 6; });
      expect(game.isFogged('player')).toBe(true);
      change((state) => { state.turnNumber += 1; state.cycleStep = 1; });
      expect(game.isFogged('player')).toBe(false);
    });

    it('hides a level 6 lighthouse by day too, but not its owner’s other weapons or your own laser', () => {
      const [row, column] = fog();
      change((state) => { state.grid[row][column].building!.level = 6; state.cycleStep = 2; });
      expect(game.weaponBlocker('laser', 'cpu')).toBe('');
      expect(game.releaseFog(row, column)).toBe(true);
      expect(game.weaponBlocker('laser', 'cpu')).toContain('Dimman');
      change((state) => { state.cycleStep = 4; });
      expect(game.fireLaser(2, 8)).toBe(true);
    });

    it('warns when the fog would be gone before dark, unless the laser fires by day', () => {
      const [row, column] = fog();
      const wasted = (cycleStep: DuelCycleStep) => { change((state) => { state.cycleStep = cycleStep; }); return game.isFogWasted('cpu'); };
      expect(([1, 2, 3, 4, 5, 6] as const).map(wasted)).toEqual([true, true, false, false, false, false]);
      change((state) => { state.grid[row][column].building!.level = 6; });
      expect(wasted(1)).toBe(false);
    });

    it('leaves every other night clear', () => {
      expect(game.releaseFog(...fog())).toBe(true);
      expect(game.releaseFog(...fog())).toBe(false);
      change((state) => { state.cycleStep = 6; });
      expect(game.targetBlocker('fog', ...fog())).toContain('nyss legat i dimma');
      change((state) => { state.turnNumber += 1; });
      expect(game.targetBlocker('fog', ...fog())).toContain('nyss legat i dimma');
      change((state) => { state.turnNumber += 1; });
      expect(game.targetBlocker('fog', ...fog())).toBe('');
    });

    it('only goes over the lighthouse of someone with a laser, and needs the storm catcher', () => {
      expect(game.targetBlocker('fog', 2, 8)).toContain('över en fyr');
      change((state) => { state.players.cpu.techs = upTo('mirror_shield'); });
      expect(game.targetBlocker('fog', ...fog())).toContain('ingen laser');
      change((state) => { state.players.player.techs = upTo('crystal_optics'); });
      expect(game.weaponBlocker('fog')).toContain('Stormfångare');
    });

    it('works online, where the other person reads about it', () => {
      const online = duelEngine.create(2, 7, [0, 1]);
      online.duel.players.player.techs = upTo('storm_catcher');
      online.duel.players.cpu.techs = upTo('beacon_laser');
      Object.assign(online.duel.players.player.resources, { glass: 50, chemicals: 50 });
      const at = online.duel.grid.flat().find((tile) => tile.owner === 'cpu' && tile.building?.type === 'lighthouse')!;
      expect(duelEngine.apply(online, 0, { type: 'fog', row: at.row, column: at.column })).toBeNull();
      const local = toLocalState(duelEngine.view(online, 1).duel, seatMap(online.duel.seats, 1, 'duel'), ['Ada', 'Bo']);
      expect(local.cpuLog.at(-1)).toBe('Dimma släckte lasern hos dig i två rundor.');
      expect(fogLeft(local.players.player.foggedUntil, local)).toBe(2);
    });
  });

  describe('islet stations', () => {
    const hold = (index: number, owner: DuelPlayerId, station?: IsletStation) => change((state) => { Object.assign(state.islets[index], { owner, station, spent: false }); });

    it('takes research, materials and an action, and only stands on an islet you hold', () => {
      expect(game.buildStation(0, 'salvage')).toBe(false);
      hold(0, 'player');
      expect(game.buildStation(0, 'salvage')).toBe(true);
      expect(game.state().players.player.actionsRemaining).toBe(2);
      expect(game.buildStation(0, 'salvage')).toBe(false);
      change((state) => { state.players.player.techs = upTo('storm_catcher'); });
      expect(game.stationBlocker(0, 'mines')).toContain('Bomnät');
      game.undo();
      expect(game.state().islets[0].station).toBeUndefined();
    });

    it('sinks one bomb ship a dygn with mines, before it reaches the net', () => {
      hold(1, 'cpu', 'mines');
      put(8, 6, 'harbor', 'cpu');
      change((state) => { state.grid[8][6].building!.net = 1; state.humans = ['player', 'cpu']; });
      expect(game.launchBomb(8, 6)).toBe(true);
      change((state) => { state.players.player.bombShip!.launchedAt = 0; });
      game.endSeatTurn('player', 'done');
      game.endSeatTurn('cpu', 'done');
      expect(at(8, 6)).toMatchObject({ net: 1 });
      expect(at(8, 6)?.damaged).toBeFalsy();
      expect(game.state().islets[1].spent).toBe(true);
      expect(game.state().lastShot).toMatchObject({ outcome: 'mine', via: { row: 7, column: 4.5 } });
    });

    it('takes the laser past a shield with the mirror, once a dygn', () => {
      hold(0, 'player', 'relay');
      put(3, 8, 'mirror_shield', 'cpu');
      expect(game.fireLaser(2, 8)).toBe(true);
      expect(at(2, 8)?.damaged).toBe(true);
      expect(game.shieldCharges(3, 8)).toBe(1);
      expect(game.hasRelay()).toBe(false);
      change((state) => { state.players.player.laserAt = undefined; });
      expect(game.fireLaser(2, 8)).toBe(true);
      expect(at(2, 8)).not.toBeNull();
      expect(game.shieldCharges(3, 8)).toBe(0);
    });

    it('goes to whoever takes the islet', () => {
      game = new DuelRules({ storage: null, random: () => 0.99 });
      game.startNewMatch('normal', 2);
      change((state) => {
        state.turnNumber = 3;
        for (const key of Object.keys(state.players.player.resources) as (keyof typeof state.players.player.resources)[]) state.players.player.resources[key] = 500;
      });
      put(2, 3, 'woodcutter', 'player');
      hold(0, 'cpu', 'salvage');
      expect(game.claimIslet(0)).toMatchObject({ won: true });
      expect(game.state().islets[0]).toMatchObject({ owner: 'player', station: 'salvage' });
    });
  });
});
