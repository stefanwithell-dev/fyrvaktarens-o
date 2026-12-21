import { DuelPlayerId, DuelTile } from './duel.models';

/**
 * Geometry of the round island that 3 or 4 players share. The island is a circle on a square
 * grid. Canal arms run out from the centre and split it into one wedge (a "tårtbit") per seat.
 * Everything outside the circle is open sea.
 */
export const RING_SIZE = 16;
const RING_CENTER = (RING_SIZE - 1) / 2;
/** Island radius in tiles. Chosen so every wedge has about as much land as a duel half (40 tiles). */
const RING_RADIUS: Record<3 | 4, number> = { 3: 7.6, 4: 8.4 };
/** Half the width of a canal arm, in tiles. */
const CANAL_HALF_WIDTH: Record<3 | 4, number> = { 3: 0.8, 4: 1.0 };
/** Open water in the middle where the arms meet. */
const HUB_RADIUS = 1.6;
/** Directions of the canal arms, in degrees (0 = east, 90 = north/up the screen). */
const CANAL_RAYS: Record<3 | 4, number[]> = { 3: [90, 210, 330], 4: [0, 90, 180, 270] };
/** Direction of each seat's wedge, clockwise from the human, who sits nearest the camera. */
const SEAT_DIRECTIONS: Record<3 | 4, number[]> = { 3: [270, 150, 30], 4: [225, 135, 45, 315] };
/** The longest straight run of canal tiles a bridge can span. */
const MAX_BRIDGE_SPAN = 3;

export const RING_SEATS: DuelPlayerId[] = ['player', 'cpu', 'cpu2', 'cpu3'];

export type RingSeatCount = 3 | 4;

/** What a ring-board tile is: open sea, canal water or land of one seat's wedge. */
export type RingCell = 'sea' | 'canal' | DuelPlayerId;

/** Direction of a seat's wedge in degrees (0 = east, 90 = up the screen). */
export function seatDirection(seat: DuelPlayerId, seatCount: RingSeatCount): number {
  return SEAT_DIRECTIONS[seatCount][RING_SEATS.indexOf(seat)];
}

/** Screen-style coordinates of a tile centre, relative to the island centre (y points up). */
function offset(row: number, column: number): { x: number; y: number } {
  return { x: column - RING_CENTER, y: RING_CENTER - row };
}

function angleGap(a: number, b: number): number {
  const gap = Math.abs(a - b) % 360;
  return Math.min(gap, 360 - gap);
}

export function classifyRingTile(row: number, column: number, seatCount: RingSeatCount): RingCell {
  const { x, y } = offset(row, column);
  const radius = Math.hypot(x, y);
  if (radius > RING_RADIUS[seatCount]) return 'sea';
  if (radius < HUB_RADIUS) return 'canal';
  for (const ray of CANAL_RAYS[seatCount]) {
    const ux = Math.cos(ray * Math.PI / 180);
    const uy = Math.sin(ray * Math.PI / 180);
    if (x * ux + y * uy > 0 && Math.abs(x * uy - y * ux) < CANAL_HALF_WIDTH[seatCount]) return 'canal';
  }
  const angle = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  const seats = RING_SEATS.slice(0, seatCount);
  return seats.reduce((best, seat) => angleGap(angle, seatDirection(seat, seatCount)) < angleGap(angle, seatDirection(best, seatCount)) ? seat : best);
}

/** The ring-board tile nearest to a point given in tile coordinates, among the tiles that pass the filter. */
export function nearestTile<T extends { row: number; column: number }>(tiles: T[], row: number, column: number): T {
  return tiles.reduce((best, tile) => Math.hypot(tile.row - row, tile.column - column) < Math.hypot(best.row - row, best.column - column) ? tile : best);
}

/** Turns a tile position around the island centre by the given angle (degrees, counter-clockwise on screen). */
export function rotatePosition(row: number, column: number, degrees: number): { row: number; column: number } {
  const { x, y } = offset(row, column);
  const radians = degrees * Math.PI / 180;
  const rx = x * Math.cos(radians) - y * Math.sin(radians);
  const ry = x * Math.sin(radians) + y * Math.cos(radians);
  return { row: RING_CENTER - ry, column: rx + RING_CENTER };
}

/** Where a seat's lighthouse and cottage stand: halfway out along its wedge, the cottage one step inwards. */
export function ringStartTiles(grid: DuelTile[][], seat: DuelPlayerId, seatCount: RingSeatCount): { lighthouse: DuelTile; cottage: DuelTile } {
  const land = grid.flat().filter((tile) => tile.home === seat);
  const direction = seatDirection(seat, seatCount) * Math.PI / 180;
  const reach = RING_RADIUS[seatCount] * 0.55;
  const lighthouse = nearestTile(land, RING_CENTER - Math.sin(direction) * reach, RING_CENTER + Math.cos(direction) * reach);
  const neighbours = land.filter((tile) => Math.abs(tile.row - lighthouse.row) + Math.abs(tile.column - lighthouse.column) === 1);
  const cottage = nearestTile(neighbours, RING_CENTER, RING_CENTER);
  return { lighthouse, cottage };
}

/** True for land that meets water on a side: the sea, the canal or the edge of the board. */
export function isShoreTile(grid: DuelTile[][], row: number, column: number): boolean {
  const tile = grid[row]?.[column];
  if (!tile || tile.zone === 'canal' || tile.zone === 'sea') return false;
  return [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dr, dc]) => {
    const neighbour = grid[row + dr]?.[column + dc];
    return !neighbour || neighbour.zone === 'canal' || neighbour.zone === 'sea';
  });
}

/** A bridge site: a straight run of canal tiles that links two different seats' land. */
export interface BridgeSpan {
  tiles: { row: number; column: number }[];
  ends: [DuelPlayerId, DuelPlayerId];
}

/**
 * Every place a bridge can go: from a land tile, straight across one to MAX_BRIDGE_SPAN canal
 * tiles, onto land of another seat. Tiles are sorted by row, then column; the first is the head
 * that carries the toll income.
 */
export function bridgeSpans(grid: DuelTile[][]): BridgeSpan[] {
  const spans = new Map<string, BridgeSpan>();
  for (const tile of grid.flat()) {
    if (!tile.home) continue;
    for (const [dr, dc] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const run: { row: number; column: number }[] = [];
      let row = tile.row + dr;
      let column = tile.column + dc;
      while (grid[row]?.[column]?.zone === 'canal' && run.length <= MAX_BRIDGE_SPAN) {
        run.push({ row, column });
        row += dr;
        column += dc;
      }
      const end = grid[row]?.[column];
      if (!run.length || run.length > MAX_BRIDGE_SPAN || !end?.home || end.home === tile.home) continue;
      const tiles = run.sort((a, b) => a.row - b.row || a.column - b.column);
      const key = tiles.map((spot) => `${spot.row}:${spot.column}`).join('|');
      if (!spans.has(key)) spans.set(key, { tiles, ends: [tile.home, end.home] });
    }
  }
  return Array.from(spans.values());
}

/** Where a canal islet sits on the round island, and how close a building must stand to reach it. */
export interface RingIsletSite {
  row: number;
  column: number;
  name: string;
  reach: number;
  king: boolean;
}

const ARM_ISLET_DISTANCE = 4.5;
const ARM_NAMES: Record<number, string> = {
  0: 'Östra holmen', 90: 'Norra holmen', 180: 'Västra holmen', 210: 'Sydvästra holmen', 270: 'Södra holmen', 330: 'Sydöstra holmen',
};

/** Canal tiles an islet covers: no bridge can be built across them. */
export function isletTiles(grid: DuelTile[][], row: number, column: number): DuelTile[] {
  return grid.flat().filter((tile) => tile.zone === 'canal' && Math.hypot(tile.row - row, tile.column - column) <= 0.75);
}

/**
 * One islet halfway out along every canal arm, shared by the two wedges on its banks, and
 * Kungsholmen in the open water at the centre, which every seat can reach.
 */
export function ringIslets(grid: DuelTile[][], seatCount: RingSeatCount): RingIsletSite[] {
  const seats = RING_SEATS.slice(0, seatCount);
  // The smallest reach where enough seats have at least two land tiles close enough.
  const reachFor = (row: number, column: number, needed: number) => [1.5, 2, 2.5, 3, 3.5, 4].find((reach) => seats.filter((seat) =>
    grid.flat().filter((tile) => tile.home === seat && Math.max(Math.abs(tile.row - row), Math.abs(tile.column - column)) <= reach).length >= 2,
  ).length >= needed) ?? 4;
  const sites: RingIsletSite[] = CANAL_RAYS[seatCount].map((ray) => {
    const point = { row: RING_CENTER - Math.sin(ray * Math.PI / 180) * ARM_ISLET_DISTANCE, column: RING_CENTER + Math.cos(ray * Math.PI / 180) * ARM_ISLET_DISTANCE };
    const tiles = isletTiles(grid, point.row, point.column);
    const row = tiles.reduce((sum, tile) => sum + tile.row, 0) / tiles.length;
    const column = tiles.reduce((sum, tile) => sum + tile.column, 0) / tiles.length;
    return { row, column, name: ARM_NAMES[ray], reach: reachFor(row, column, 2), king: false };
  });
  sites.push({ row: RING_CENTER, column: RING_CENTER, name: 'Kungsholmen', reach: reachFor(RING_CENTER, RING_CENTER, seatCount), king: true });
  return sites;
}
