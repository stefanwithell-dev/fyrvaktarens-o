import { AttackShot, BoardSpot, DuelGameState, DuelPlayerId, DuelTile } from '../game/duel.models';

/**
 * The whole app is written from the point of view of the seat 'player': its colours, its
 * camera, its hand. Online, the server may seat you anywhere, so the server's view is relabelled
 * to put you in 'player' and the others after you in turn order. In a duel the second seat also
 * has its board mirrored, so your shore is always on the left as on the phone.
 */
const LOCAL_SEATS: DuelPlayerId[] = ['player', 'cpu', 'cpu2', 'cpu3'];

export interface SeatMap {
  /** Server seat id → id on this phone. */
  toLocal: Partial<Record<DuelPlayerId, DuelPlayerId>>;
  /** Id on this phone → server seat index. */
  toIndex: Partial<Record<DuelPlayerId, number>>;
  /** True when columns are mirrored (the second seat of a duel). */
  mirrored: boolean;
}

export function seatMap(serverSeats: DuelPlayerId[], mySeat: number, layout: DuelGameState['layout']): SeatMap {
  const count = serverSeats.length;
  const toLocal: SeatMap['toLocal'] = {};
  const toIndex: SeatMap['toIndex'] = {};
  for (let offset = 0; offset < count; offset++) {
    const index = (mySeat + offset) % count;
    toLocal[serverSeats[index]] = LOCAL_SEATS[offset];
    toIndex[LOCAL_SEATS[offset]] = index;
  }
  return { toLocal, toIndex, mirrored: layout !== 'ring' && mySeat % 2 === 1 };
}

/** The server's game seen from your seat, with seat names for the labels. */
export function toLocalState(server: DuelGameState, map: SeatMap, names: string[]): DuelGameState {
  const local = structuredClone(server);
  const seat = (id: DuelPlayerId | null | undefined): DuelPlayerId | null => (id ? map.toLocal[id] ?? id : null);
  const width = local.grid[0]?.length ?? 0;
  const column = (value: number) => (map.mirrored ? width - 1 - value : value);

  local.seats = server.seats.map((id) => seat(id)!).sort((a, b) => LOCAL_SEATS.indexOf(a) - LOCAL_SEATS.indexOf(b));
  local.humans = (server.humans ?? []).map((id) => seat(id)!);
  local.winner = seat(server.winner);
  if (server.verdict) local.verdict = { ...server.verdict, standings: server.verdict.standings.map((row) => ({ ...row, seat: seat(row.seat)! })) };
  local.players = Object.fromEntries(Object.entries(server.players).map(([id, player]) => [seat(id as DuelPlayerId), player])) as DuelGameState['players'];
  for (const player of Object.values(local.players)) {
    if (player.bombShip) player.bombShip = { ...player.bombShip, column: column(player.bombShip.column), target: seat(player.bombShip.target)! };
  }
  local.contractsWon = Object.fromEntries(Object.entries(server.contractsWon).map(([id, won]) => [seat(id as DuelPlayerId), won]));
  local.cpuActors = (server.cpuActors ?? []).map((id) => seat(id)) as DuelGameState['cpuActors'];
  local.cpuSpots = (server.cpuSpots ?? []).map((spot) => (spot ? { row: spot.row, column: column(spot.column) } : null));
  const spot = (at: BoardSpot): BoardSpot => ({ row: at.row, column: column(at.column) });
  const shot = (one: AttackShot): AttackShot => ({ ...one, by: seat(one.by)!, at: spot(one.at), hits: one.hits.map(spot), ...(one.razed ? { razed: one.razed.map(spot) } : {}), ...(one.handed ? { handed: one.handed.map((at) => ({ ...spot(at), to: seat(at.to)! })) } : {}), ...(one.shield ? { shield: spot(one.shield) } : {}), ...(one.via ? { via: spot(one.via) } : {}) });
  local.cpuShots = (server.cpuShots ?? []).map((one) => (one ? shot(one) : null));
  if (server.doom) local.doom = { ...server.doom, hits: server.doom.hits.map((hit) => ({ ...hit, ...spot(hit), seat: seat(hit.seat)! })) };
  if (server.lastShot) local.lastShot = shot(server.lastShot);
  local.islets = server.islets.map((islet) => ({ ...islet, owner: seat(islet.owner), ...(islet.column === undefined ? {} : { column: column(islet.column) }) }));
  local.names = Object.fromEntries(server.seats.map((id, index) => [seat(id), names[index] ?? '']));

  // Log lines name seats with markers like {cpu2}: "dig" for you, the name for everyone else.
  local.cpuLog = server.cpuLog.map((line) => line.replace(/\{(player|cpu\d?)\}/g, (_, id: DuelPlayerId) => {
    const mine = seat(id)!;
    return mine === 'player' ? 'dig' : local.names?.[mine] || 'en motståndare';
  }));

  const rows: DuelTile[][] = server.grid.map((row) => {
    const tiles = row.map((tile) => {
      const next: DuelTile = { ...tile, building: tile.building ? { ...tile.building } : null, owner: seat(tile.owner), column: column(tile.column) };
      if (tile.home) next.home = seat(tile.home)!;
      const source = next.building?.damagedBy;
      if (source?.by) next.building!.damagedBy = { ...source, by: seat(source.by)! };
      if (map.mirrored && tile.zone !== 'canal' && (tile.zone === 'player_half' || tile.zone === 'cpu_half')) {
        next.zone = tile.zone === 'player_half' ? 'cpu_half' : 'player_half';
      }
      return next;
    });
    return map.mirrored ? tiles.reverse() : tiles;
  });
  local.grid = rows;
  return local;
}

/** The seats that play before you in each round, as this phone names them. */
export function seatsAhead(map: SeatMap): DuelPlayerId[] {
  return LOCAL_SEATS.filter((id) => map.toIndex[id]! < map.toIndex.player!);
}

/** A tile on this phone as the server numbers it. */
export function toServerTile(row: number, column: number, map: SeatMap, width: number): { row: number; column: number } {
  return { row, column: map.mirrored ? width - 1 - column : column };
}
