import { beforeEach, describe, expect, it } from 'vitest';
import { TECH_CHAIN } from './duel-data';
import { duelEngine } from './duel-engine';
import { DuelRules } from './duel-rules';
import { DuelGameState, DuelPlayerId } from './duel.models';
import { BuildingType } from './game.models';
import { seatMap, toLocalState } from '../online/seat-view';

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

  it('spares the lighthouse, the cottage and anyone without the shield research', () => {
    expect(game.fireLaser(5, 8)).toBe(false);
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
    Object.assign(online.duel.players.player.resources, { science: 100, iron: 50 });
    Object.assign(online.duel.grid[2][8], { owner: 'cpu', building: { type: 'woodcutter', level: 1 } });
    expect(duelEngine.apply(online, 0, { type: 'laser', row: 2, column: 8 })).toBeNull();
    const seen = (seat: number) => toLocalState(online.duel, seatMap(online.duel.seats, seat, 'duel'), ['Anna', 'Bo']);
    expect(seen(1).cpuLog.at(-1)).toBe('Fyrlasern skadade Skogshuggare hos dig.');
    expect(seen(0).cpuLog.at(-1)).toBe('Fyrlasern skadade Skogshuggare hos Bo.');
    expect(seen(1).grid[2][1].building?.damaged).toBe(true);
  });
});
