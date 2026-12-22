import { BoardSpot, DuelGameState, DuelPlayerId } from '../game/duel.models';

/** How far outside the board a ship may sail. */
const OPEN_SEA = 1;

/**
 * A ship's way over the water, tile by tile, from its owner's harbour to the water beside the
 * target. It keeps clear of islets and goes under bridges only when it has to.
 */
export function waterRoute(state: DuelGameState, by: DuelPlayerId, target: BoardSpot): BoardSpot[] {
  const size = state.grid.length;
  const key = (spot: BoardSpot) => (spot.row + OPEN_SEA) * 100 + spot.column + OPEN_SEA;
  const isWater = ({ row, column }: BoardSpot) => {
    if (row < -OPEN_SEA || column < -OPEN_SEA || row >= size + OPEN_SEA || column >= size + OPEN_SEA) return false;
    const zone = state.grid[row]?.[column]?.zone;
    return zone === undefined || zone === 'canal' || zone === 'sea';
  };
  const distance = (a: BoardSpot, b: BoardSpot) => Math.hypot(a.row - b.row, a.column - b.column);
  const effort = (spot: BoardSpot) => 1
    + (state.islets.some((islet) => distance(spot, { row: islet.row, column: islet.column ?? 4.5 }) < 0.9) ? 5 : 0)
    + (state.grid[spot.row]?.[spot.column]?.building ? 2 : 0);

  const water: BoardSpot[] = [];
  for (let row = -OPEN_SEA; row < size + OPEN_SEA; row += 1) {
    for (let column = -OPEN_SEA; column < size + OPEN_SEA; column += 1) if (isWater({ row, column })) water.push({ row, column });
  }
  const nearest = (to: BoardSpot) => water.reduce<BoardSpot | null>((best, spot) => {
    if (spot.row === to.row && spot.column === to.column) return best;
    return !best || distance(spot, to) < distance(best, to) ? spot : best;
  }, null);

  const own = state.grid.flat().filter((tile) => tile.owner === by);
  const home = own.filter((tile) => tile.building?.type === 'harbor').sort((a, b) => distance(a, target) - distance(b, target))[0]
    ?? own.find((tile) => tile.building?.type === 'lighthouse');
  const start = home && nearest(home);
  const end = nearest(target);
  if (!start || !end) return [];

  const best = new Map<number, number>([[key(start), 0]]);
  const cameFrom = new Map<number, BoardSpot>();
  const open = [start];
  while (open.length) {
    open.sort((a, b) => best.get(key(b))! - best.get(key(a))!);
    const here = open.pop()!;
    if (key(here) === key(end)) break;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const next = { row: here.row + dr, column: here.column + dc };
      const cost = best.get(key(here))! + effort(next);
      if (!isWater(next) || cost >= (best.get(key(next)) ?? Infinity)) continue;
      best.set(key(next), cost);
      cameFrom.set(key(next), here);
      open.push(next);
    }
  }
  if (!best.has(key(end))) return [end];
  const route = [end];
  while (cameFrom.has(key(route[0]))) route.unshift(cameFrom.get(key(route[0]))!);
  return route;
}
