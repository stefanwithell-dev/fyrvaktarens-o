import { BLACK_MARKET, DUEL_TECHS, ISLET_STATIONS } from './duel-data';
import { DuelRules } from './duel-rules';
import { DuelGameState, DuelPlayerId, DuelTechKey, IsletStation, MatchLimit } from './duel.models';
import { ResourceKey } from './game.models';

/**
 * The duel and round island as the online server runs them. Seats are numbered in turn order,
 * 0 being the host. The generator's position is part of the stored game, so dice and cards stay
 * fair across the room's sleeps. It is never sent to the phones, since it would reveal the next roll.
 */
export interface OnlineDuel { duel: DuelGameState; rng: number }

export type DuelAction =
  | { type: 'build'; row: number; column: number; card: number }
  | { type: 'upgrade'; row: number; column: number }
  | { type: 'repair'; row: number; column: number }
  | { type: 'demolish'; row: number; column: number }
  | { type: 'research'; tech: DuelTechKey }
  | { type: 'contract' }
  | { type: 'islet'; index: number }
  | { type: 'station'; index: number; station: IsletStation }
  | { type: 'ship'; id: number }
  | { type: 'buy'; goods: ResourceKey }
  | { type: 'laser' | 'bomb' | 'fog' | 'net'; row: number; column: number };

export type TurnEnd = 'done' | 'timeout' | 'cpu';

/** What one seat sees: everything except the other seats' cards, which only show as a count. */
export interface DuelView { duel: DuelGameState; handCounts: Partial<Record<DuelPlayerId, number>> }

/** Small, fast and good enough for dice: mulberry32. */
function generator(seed: number): { next: () => number; seed: () => number } {
  let state = seed | 0;
  return {
    next() {
      state = (state + 0x6d2b79f5) | 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    seed: () => state,
  };
}

/** Runs the rules on a copy, so a refused or failing move leaves the stored game untouched. */
function withRules<T>(game: OnlineDuel, seat: number, run: (rules: DuelRules, id: DuelPlayerId) => T): T {
  const rng = generator(game.rng);
  const rules = new DuelRules({ storage: null, state: structuredClone(game.duel), random: rng.next });
  const id = game.duel.seats[seat];
  if (!id) throw new Error(`No seat ${seat}`);
  rules.actor = id;
  const result = run(rules, id);
  game.duel = rules.state();
  game.rng = rng.seed();
  return result;
}

const isInt = (value: unknown): value is number => Number.isInteger(value);

export const duelEngine = {
  /** A new match. people lists the seats that real people play; the others are computers. */
  create(seatCount: number, seed: number, people: number[]): OnlineDuel {
    const rng = generator(seed);
    const rules = new DuelRules({ storage: null, random: rng.next });
    rules.startNewMatch('normal', seatCount);
    const duel = rules.state();
    duel.humans = people.map((seat) => duel.seats[seat]).filter(Boolean);
    return { duel, rng: rng.seed() };
  },

  /** One move by the seat whose turn it is. Returns the reason when it is refused. */
  apply(game: OnlineDuel, seat: number, action: DuelAction): string | null {
    if (!action || typeof action !== 'object') return 'Okänt drag.';
    const copy = structuredClone(game);
    let refused: string | null = null;
    try {
      withRules(copy, seat, (rules) => {
        const before = JSON.stringify(rules.state());
        const done = (() => {
          switch (action.type) {
            case 'build': return isInt(action.row) && isInt(action.column) && isInt(action.card) && rules.buildAt(action.row, action.column, action.card);
            case 'upgrade': return isInt(action.row) && isInt(action.column) && rules.upgradeAt(action.row, action.column);
            case 'repair': return isInt(action.row) && isInt(action.column) && rules.repairAt(action.row, action.column);
            case 'laser': return isInt(action.row) && isInt(action.column) && rules.fireLaser(action.row, action.column);
            case 'bomb': return isInt(action.row) && isInt(action.column) && rules.launchBomb(action.row, action.column);
            case 'fog': return isInt(action.row) && isInt(action.column) && rules.releaseFog(action.row, action.column);
            case 'net': return isInt(action.row) && isInt(action.column) && rules.mountNet(action.row, action.column);
            case 'demolish':
              if (!isInt(action.row) || !isInt(action.column)) return false;
              rules.demolishAt(action.row, action.column);
              return JSON.stringify(rules.state()) !== before;
            case 'research': return Object.hasOwn(DUEL_TECHS, action.tech) && rules.unlockTech(action.tech);
            case 'contract': return rules.deliverContract();
            case 'islet': return isInt(action.index) && rules.claimIslet(action.index) !== false;
            case 'station': return isInt(action.index) && Object.hasOwn(ISLET_STATIONS, action.station) && rules.buildStation(action.index, action.station);
            case 'buy': return Object.hasOwn(BLACK_MARKET, action.goods) && rules.buyGoods(action.goods);
            case 'ship':
              if (!isInt(action.id)) return false;
              rules.fulfillShip(action.id);
              return JSON.stringify(rules.state()) !== before;
            default: return false;
          }
        })();
        if (!done) refused = rules.status() || 'Draget gick inte.';
        // The mover's phone shows this line, which also carries an attack's die roll.
        else rules.state().lastMove = rules.status();
      });
    } catch {
      refused = 'Draget gick inte.';
    }
    if (refused) return refused;
    game.duel = copy.duel;
    game.rng = copy.rng;
    return null;
  },

  /** Ends a seat's turn: Klar, time out (the AI spends what is left) or a computer seat. */
  endTurn(game: OnlineDuel, seat: number, mode: TurnEnd, discards: number[] = []): void {
    withRules(game, seat, (rules, id) => {
      if (!rules.endSeatTurn(id, mode, mode === 'done' ? discards : [])) rules.endSeatTurn(id, mode);
    });
  },

  winner(game: OnlineDuel): number | null {
    const winner = game.duel.winner;
    return winner ? game.duel.seats.indexOf(winner) : null;
  },

  settle(game: OnlineDuel, limit: MatchLimit): void {
    withRules(game, 0, (rules) => rules.settle(limit));
  },

  out(game: OnlineDuel, seat: number): boolean {
    return !!game.duel.players[game.duel.seats[seat]]?.out;
  },

  view(game: OnlineDuel, seat: number | null): DuelView {
    const duel = structuredClone(game.duel);
    const own = seat === null ? null : duel.seats[seat];
    const handCounts: DuelView['handCounts'] = {};
    for (const id of duel.seats) {
      const holder = duel.players[id];
      if (!holder) continue;
      handCounts[id] = holder.hand.length;
      if (id !== own) holder.hand = [];
    }
    return { duel, handCounts };
  },
};
