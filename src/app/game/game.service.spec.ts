import { beforeEach, describe, expect, it } from 'vitest';
import { GameService } from './game.service';

describe('GameService', () => {
  let game: GameService;

  beforeEach(() => {
    localStorage.removeItem('fyrvaktarens_o_save_v3');
    game = new GameService();
  });

  it('creates a 10 by 10 island with a lighthouse in each half', () => {
    const state = game.state();

    expect(state.grid).toHaveLength(10);
    expect(state.grid.every((row) => row.length === 10)).toBe(true);
    expect(state.grid[5][1].building?.type).toBe('lighthouse');
    expect(state.grid[5][8].building?.type).toBe('lighthouse');
  });

  it('rejects building on the occupied lighthouse tile with a clear reason', () => {
    expect(game.buildAt(5, 1, 0)).toBe(false);
    expect(game.status()).toContain('redan bebyggd');
  });
});
