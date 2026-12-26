import { duelEngine } from '../game/duel-engine';
import { seatMap, seatsAhead, toLocalState, toServerTile } from './seat-view';

describe('seat view', () => {
  it('puts the second duel seat in "player", mirrors the board and maps taps back', () => {
    const game = duelEngine.create(2, 4, [0, 1]);
    const map = seatMap(game.duel.seats, 1, game.duel.layout);
    game.duel.doom = { turn: 7, hits: [{ seat: 'cpu', row: 3, column: 8, loss: 1 }] };
    const row = { hearts: 2, most: 3, gone: 0, level: 3, buildings: 4 };
    game.duel.verdict = { limit: { unit: 'rounds', count: 110 }, by: 'hearts', standings: [{ ...row, seat: 'cpu' }, { ...row, hearts: 1, seat: 'player' }] };
    const local = toLocalState(game.duel, map, ['Stefan', 'Bo']);
    expect(local.verdict?.standings.map((entry) => entry.seat)).toEqual(['player', 'cpu']);
    expect(local.doom?.hits).toEqual([{ seat: 'player', row: 3, column: 1, loss: 1 }]);
    expect(map.mirrored).toBe(true);
    expect(local.seats).toEqual(['player', 'cpu']);
    expect(local.names?.cpu).toBe('Stefan');
    const serverHome = game.duel.grid.flat().find((tile) => tile.owner === 'cpu' && tile.building?.type === 'lighthouse')!;
    const localHome = local.grid.flat().find((tile) => tile.owner === 'player' && tile.building?.type === 'lighthouse')!;
    expect(localHome.column).toBe(9 - serverHome.column);
    expect(local.grid[localHome.row][localHome.column]).toBe(localHome);
    expect(localHome.zone).toBe('player_half');
    expect(toServerTile(localHome.row, localHome.column, map, 10)).toEqual({ row: serverHome.row, column: serverHome.column });
    expect(local.players.player).toEqual(game.duel.players.cpu);
  });

  it('relabels the round island in turn order from your seat, without mirroring', () => {
    const game = duelEngine.create(4, 9, [0, 2]);
    const map = seatMap(game.duel.seats, 2, game.duel.layout);
    const local = toLocalState(game.duel, map, ['A', '', 'C', '']);
    expect(map.mirrored).toBe(false);
    expect(map.toLocal).toEqual({ cpu2: 'player', cpu3: 'cpu', player: 'cpu2', cpu: 'cpu3' });
    expect(seatsAhead(map)).toEqual(['cpu2', 'cpu3']);
    expect(local.humans).toEqual(['cpu2', 'player']);
    expect(local.grid.flat().filter((tile) => tile.home === 'player').length)
      .toBe(game.duel.grid.flat().filter((tile) => tile.home === 'cpu2').length);
  });
});
