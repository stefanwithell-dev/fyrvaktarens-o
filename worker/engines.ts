import { duelEngine } from '../src/app/game/duel-engine';
import type { RoomEngine } from '../src/app/online/room-core';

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
