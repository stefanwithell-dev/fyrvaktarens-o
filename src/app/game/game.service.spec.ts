import { beforeEach, describe, expect, it } from 'vitest';
import { GameService } from './game.service';

describe('GameService', () => {
  let game: GameService;

  beforeEach(() => {
    localStorage.removeItem('fyrvaktarens_o_save_v3');
    game = new GameService();
  });

  it('creates a 9 by 9 island with the lighthouse at its center', () => {
    const state = game.state();

    expect(state.grid).toHaveLength(9);
    expect(state.grid.every((row) => row.length === 9)).toBe(true);
    expect(state.grid[4][4].building?.type).toBe('lighthouse');
  });

  it('rejects building on the occupied lighthouse tile with a clear reason', () => {
    expect(game.buildAt(4, 4, 0)).toBe(false);
    expect(game.status()).toContain('redan bebyggd');
  });
});
