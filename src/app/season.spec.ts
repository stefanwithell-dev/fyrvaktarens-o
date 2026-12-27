import { describe, expect, it } from 'vitest';
import { isWinter } from './season';

describe('the winter theme', () => {
  it('is on in December, January and February only', () => {
    const months = Array.from({ length: 12 }, (_, month) => month).filter((month) => isWinter(new Date(2027, month, 15), ''));
    expect(months).toEqual([0, 1, 11]);
  });

  it('starts and ends at midnight', () => {
    expect(isWinter(new Date(2026, 10, 30, 23, 59), '')).toBe(false);
    expect(isWinter(new Date(2026, 11, 1), '')).toBe(true);
    expect(isWinter(new Date(2028, 1, 29, 23, 59), '')).toBe(true);
    expect(isWinter(new Date(2028, 2, 1), '')).toBe(false);
  });

  it('can be shown or hidden from the address', () => {
    expect(isWinter(new Date(2027, 6, 1), '?tema=vinter')).toBe(true);
    expect(isWinter(new Date(2027, 0, 1), '?tema=vanligt')).toBe(false);
    expect(isWinter(new Date(2027, 0, 1), '?tema=annat&online=1')).toBe(true);
  });
});
