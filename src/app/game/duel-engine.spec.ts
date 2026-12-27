import { DuelRules } from './duel-rules';
import { duelEngine, OnlineDuel } from './duel-engine';

function playOut(game: OnlineDuel, people: number[], maxRounds = 200): number {
  let rounds = 0;
  while (duelEngine.winner(game) === null && rounds < maxRounds) {
    for (let seat = 0; seat < game.duel.seats.length && duelEngine.winner(game) === null; seat++) {
      duelEngine.endTurn(game, seat, people.includes(seat) ? 'timeout' : 'cpu');
    }
    rounds += 1;
  }
  return rounds;
}

describe('duelEngine (online)', () => {
  it('marks the seats people play, so only computers get the CPU bonuses', () => {
    const game = duelEngine.create(4, 7, [0, 2]);
    expect(game.duel.layout).toBe('ring');
    expect(game.duel.humans).toEqual(['player', 'cpu2']);
  });

  it('deals the same island from the same seed', () => {
    const tiles = (seed: number) => duelEngine.create(3, seed, [0]).duel.grid.flat().map((tile) => tile.terrain).join();
    expect(tiles(42)).toBe(tiles(42));
    expect(tiles(42)).not.toBe(tiles(43));
  });

  it('lets any seat a person plays make moves, and refuses a bad move without changing the game', () => {
    const game = duelEngine.create(4, 1, [0, 2]);
    game.duel.players.cpu2!.resources = { wood: 200, stone: 200, iron: 200, grain: 200, bread: 200, tools: 200, coins: 200, science: 200, planks: 200, glass: 200, steel: 200, chemicals: 200 };
    const before = JSON.stringify(game);
    expect(duelEngine.apply(game, 2, { type: 'research', tech: 'nonsense' as never })).toBeTruthy();
    expect(duelEngine.apply(game, 2, { type: 'build', row: 0, column: 0, card: 0 })).toBeTruthy();
    expect(JSON.stringify(game)).toBe(before);
    expect(duelEngine.apply(game, 2, { type: 'research', tech: 'beacon_masonry' })).toBeNull();
    expect(game.duel.players.cpu2!.techs.beacon_masonry).toBe(true);
    expect(game.duel.players.player.techs.beacon_masonry).toBeFalsy();
  });

  it('sells goods on the black market to the seat whose turn it is', () => {
    const game = duelEngine.create(3, 5, [0, 1]);
    Object.assign(game.duel.players.cpu!.resources, { coins: 40, glass: 0 });
    expect(duelEngine.apply(game, 1, { type: 'buy', goods: 'science' })).toBeTruthy();
    expect(duelEngine.apply(game, 1, { type: 'buy', goods: 'constructor' as never })).toBeTruthy();
    expect(duelEngine.apply(game, 1, { type: 'buy', goods: 'glass' })).toBeNull();
    expect(game.duel.players.cpu).toMatchObject({ marketBuys: 1, resources: { coins: 26, glass: 5 } });
    expect(game.duel.players.player.marketBuys).toBeUndefined();
  });

  it('closes the round only after the last seat', () => {
    const game = duelEngine.create(3, 3, [0, 1]);
    duelEngine.endTurn(game, 0, 'done');
    duelEngine.endTurn(game, 1, 'done');
    expect(game.duel.cycleStep).toBe(1);
    duelEngine.endTurn(game, 2, 'cpu');
    expect(game.duel.cycleStep).toBe(2);
    expect(game.duel.players.player.actionsRemaining).toBeGreaterThan(0);
  });

  it('shows each seat only its own cards and never the dice generator', () => {
    const game = duelEngine.create(2, 5, [0, 1]);
    const view = duelEngine.view(game, 1);
    expect(view.duel.players.cpu!.hand.length).toBe(5);
    expect(view.duel.players.player.hand).toEqual([]);
    expect(view.handCounts.player).toBe(5);
    expect(JSON.stringify(view)).not.toContain('"rng"');
  });

  it('finishes a four-seat match with two people timing out every turn', () => {
    const game = duelEngine.create(4, 11, [0, 2]);
    const rounds = playOut(game, [0, 2]);
    expect(duelEngine.winner(game)).not.toBeNull();
    expect(rounds).toBeLessThan(200);
  });

  it('finishes a duel between two people', () => {
    const game = duelEngine.create(2, 12, [0, 1]);
    playOut(game, [0, 1]);
    expect(duelEngine.winner(game)).not.toBeNull();
  });

  describe('when the rounds run out', () => {
    const lighthouse = (game: OnlineDuel, seat: string) => game.duel.grid.flat().find((tile) => tile.owner === seat && tile.building?.type === 'lighthouse')!.building!;
    const settled = (change: (game: OnlineDuel) => void, seats = 3) => {
      const game = duelEngine.create(seats, 5, [0, 1]);
      change(game);
      duelEngine.settle(game, { unit: 'rounds', count: 110 });
      expect(game.duel.phase).toBe('ended');
      return { by: game.duel.verdict?.by, winner: game.duel.winner, order: game.duel.verdict?.standings.map((row) => row.seat) };
    };

    it('gives the match to the seat with the most hearts, even over a higher lighthouse', () => {
      expect(settled((game) => {
        for (const seat of ['player', 'cpu', 'cpu2']) lighthouse(game, seat).level = 5;
        lighthouse(game, 'player').wounds = 2;
        lighthouse(game, 'cpu').wounds = 1;
        Object.assign(lighthouse(game, 'cpu2'), { level: 6, wounds: 4 });
      })).toEqual({ by: 'hearts', winner: 'cpu', order: ['cpu', 'player', 'cpu2'] });
    });

    it('lets the higher lighthouse decide between equal hearts', () => {
      const result = settled((game) => {
        for (const seat of ['player', 'cpu', 'cpu2']) lighthouse(game, seat).level = 5;
        const { hearts, most } = new DuelRules({ storage: null, state: game.duel }).lighthouseHealth('player', game.duel);
        expect(hearts).toBe(most);
        lighthouse(game, 'player').level = 6;
        const more = new DuelRules({ storage: null, state: game.duel }).lighthouseHealth('player', game.duel).hearts;
        lighthouse(game, 'player').wounds = more - hearts;
      });
      expect(result).toMatchObject({ by: 'level', winner: 'player' });
    });

    it('then counts whole buildings, and at last favours the later turn', () => {
      expect(settled(() => undefined)).toEqual({ by: 'order', winner: 'cpu2', order: ['cpu2', 'cpu', 'player'] });
      expect(settled((game) => {
        for (const seat of ['cpu', 'cpu2'] as const) game.duel.grid.flat().find((tile) => tile.owner === seat && tile.building && tile.building.type !== 'lighthouse')!.building!.damaged = true;
      })).toMatchObject({ by: 'buildings', winner: 'player' });
    });

    it('leaves a match that already has a winner alone', () => {
      const game = duelEngine.create(2, 5, [0, 1]);
      game.duel.winner = 'player';
      duelEngine.settle(game, { unit: 'rounds', count: 110 });
      expect(game.duel).toMatchObject({ winner: 'player' });
      expect(game.duel.verdict).toBeUndefined();
    });
  });
});
