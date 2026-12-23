import { DuelCycleStep, DuelPlayerId } from './duel.models';

/** A point in the match: which dygn, and which of its six rounds. */
export interface DuelPhase { cycleStep: DuelCycleStep; turnNumber: number }

export function phaseBefore({ cycleStep, turnNumber }: DuelPhase): DuelPhase {
  return cycleStep === 1 ? { cycleStep: 6, turnNumber: turnNumber - 1 } : { cycleStep: (cycleStep - 1) as DuelCycleStep, turnNumber };
}

/**
 * The phase each replayed move was made in. The round moves on before your turn begins, so the
 * moves you watch belong to the round before, except those of seats that go ahead of you online.
 */
export function replayPhases(actors: DuelPlayerId[], now: DuelPhase, ahead: DuelPlayerId[] = []): DuelPhase[] {
  const current = { cycleStep: now.cycleStep, turnNumber: now.turnNumber };
  const earlier = phaseBefore(current);
  return actors.map((actor) => (ahead.includes(actor) ? current : earlier));
}
