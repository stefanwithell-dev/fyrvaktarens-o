/**
 * The game rules a room runs. A room only knows seats, turns and clocks; the engine
 * owns everything about the game itself. Seats are numbered 0..seatCount-1 in turn order.
 */
export interface RoomEngine<S = unknown, A = unknown> {
  create(seatCount: number, seed: number): S;
  /** One move by the seat whose turn it is. Returns a message when the move is refused. */
  apply(state: S, seat: number, action: A): string | null;
  /** Ends the seat's turn. With auto the computer plays the rest of the turn for that seat first. */
  endTurn(state: S, seat: number, auto: boolean): void;
  winner(state: S): number | null;
  /** What one seat may see. Hides other seats' cards. */
  view(state: S, seat: number | null): unknown;
}

/** A tiny counting game, only for testing rooms with `wrangler dev`. */
interface CountState { scores: number[]; moves: number }
export const countEngine: RoomEngine<CountState, { add: number }> = {
  create: (seatCount) => ({ scores: Array(seatCount).fill(0), moves: 0 }),
  apply(state, seat, action) {
    if (!action || typeof action.add !== 'number' || action.add < 1 || action.add > 3) return 'Lägg till 1–3.';
    state.scores[seat] += Math.floor(action.add);
    state.moves += 1;
    return null;
  },
  endTurn(state, seat, auto) { if (auto) state.scores[seat] += 1; },
  winner: (state) => { const index = state.scores.findIndex((score) => score >= 10); return index < 0 ? null : index; },
  view: (state) => state,
};

export type EngineName = 'count';

export function engineFor(name: string, allowTest: boolean): RoomEngine | null {
  // The duel engine joins here once it is pulled out of DuelGameService (step 1 of the plan).
  if (name === 'count' && allowTest) return countEngine as RoomEngine;
  return null;
}
