import { MAX_ROUNDS } from '../src/app/game/duel-data';

/**
 * Every cap that keeps online play inside the Cloudflare free tier.
 * The account's quotas are shared with other apps, so this app may use at most
 * about 20 % of each daily quota. See the plan doc for the numbers behind them.
 */
export const LIMITS = {
  /** Online matches that may start per UTC day. ~2100 rows written each (about 72 rounds with four seats) → ~21k of 100k. */
  gamesPerDay: 10,
  /** People connected to the lobby at once. */
  lobbySockets: 50,
  /** Invites one person may send per minute. */
  invitesPerMinute: 4,
  /** A match stops after this many rounds, whatever happens. The seat with the most hearts wins then. */
  maxRounds: MAX_ROUNDS,
  /** Moves one seat may make in one turn. */
  movesPerTurn: 20,
  /** Seconds a person has for one turn before the computer plays the rest of it. */
  turnSeconds: 90,
  /** Seconds a dropped person keeps their turn before the computer takes it. */
  dropSeconds: 60,
  /** A match is closed this long after it was created. The seat with the most hearts wins then too. */
  maxMatchMs: 3 * 60 * 60 * 1000,
  /** A finished match is deleted this long after it ended. */
  keepEndedMs: 24 * 60 * 60 * 1000,
  /** Messages one socket may send per 10 seconds before it is closed. */
  messagesPer10s: 40,
} as const;

/** Today's date in UTC, the day the free-tier quotas reset on. */
export function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** Sliding-window counter kept on a socket's attachment. Returns false when over the limit. */
export function allowRate(stamps: number[], limit: number, windowMs: number, now = Date.now()): boolean {
  while (stamps.length && now - stamps[0] > windowMs) stamps.shift();
  if (stamps.length >= limit) return false;
  stamps.push(now);
  return true;
}
