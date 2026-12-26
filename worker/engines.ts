import { duelEngine } from '../src/app/game/duel-engine';
import type { MatchLimit } from '../src/app/game/duel.models';

/** How a turn ends: a person pressed Klar, their time ran out (the AI plays the rest), or a computer seat. */
export type TurnEnd = 'done' | 'timeout' | 'cpu';

/**
 * The game rules a room runs. A room only knows seats, turns and clocks; the engine
 * owns everything about the game itself. Seats are numbered 0..seatCount-1 in turn order.
 */
export interface RoomEngine<S = unknown, A = unknown> {
  /** people lists the seats real people play. */
  create(seatCount: number, seed: number, people: number[]): S;
  /** One move by the seat whose turn it is. Returns a message when the move is refused. */
  apply(state: S, seat: number, action: A): string | null;
  /** Ends the seat's turn. Except for 'done', the computer plays the turn (or what is left of it) first. */
  endTurn(state: S, seat: number, mode: TurnEnd, discards?: number[]): void;
  winner(state: S): number | null;
  /** Picks a winner when the match has run out of rounds or time. Without it such a match ends undecided. */
  settle?(state: S, limit: MatchLimit): void;
  /** True for a seat that has been knocked out. Its turns pass at once. */
  out?(state: S, seat: number): boolean;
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
  endTurn(state, seat, mode) { if (mode !== 'done') state.scores[seat] += 1; },
  winner: (state) => { const index = state.scores.findIndex((score) => score >= 10); return index < 0 ? null : index; },
  view: (state) => state,
};

export function engineFor(name: string, allowTest: boolean): RoomEngine | null {
  if (name === 'duel') return duelEngine as RoomEngine;
  if (name === 'count' && allowTest) return countEngine as RoomEngine;
  return null;
}
