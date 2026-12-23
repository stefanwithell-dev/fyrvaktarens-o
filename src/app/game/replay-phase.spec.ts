import { describe, expect, it } from 'vitest';
import { phaseBefore, replayPhases } from './replay-phase';

describe('replay phase', () => {
  it('steps back one round, across dawn too', () => {
    expect(phaseBefore({ cycleStep: 5, turnNumber: 3 })).toEqual({ cycleStep: 4, turnNumber: 3 });
    expect(phaseBefore({ cycleStep: 1, turnNumber: 3 })).toEqual({ cycleStep: 6, turnNumber: 2 });
  });

  it('shows the computers\' moves in the round they were made', () => {
    const night = { cycleStep: 6, turnNumber: 4 };
    expect(replayPhases(['cpu', 'cpu2'], { cycleStep: 1, turnNumber: 5 })).toEqual([night, night]);
  });

  it('shows seats ahead of you online in the round that has begun', () => {
    const now = { cycleStep: 4, turnNumber: 2 } as const;
    expect(replayPhases(['cpu', 'cpu2'], now, ['cpu2'])).toEqual([{ cycleStep: 3, turnNumber: 2 }, now]);
  });
});
