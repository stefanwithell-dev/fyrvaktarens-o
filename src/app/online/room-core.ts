/**
 * One online match: seats, turns and clocks. It runs in two places. Normally the host's browser
 * runs it and the others connect straight to that browser (direct-host.ts). When a direct
 * connection is not possible the same code runs on the server (worker/room.ts).
 */
import { MAX_ROUNDS } from '../game/duel-data';
import type { MatchLimit } from '../game/duel.models';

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


/** The limits every match has, wherever it runs. */
export const ROOM_LIMITS = {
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
} as const;

export type SeatKind = 'host' | 'open' | 'human' | 'cpu';

export interface Seat {
  kind: SeatKind;
  playerId: string | null;
  name: string;
  /** When the person's connection closed, or null while connected. */
  goneSince: number | null;
}

export interface RoomRecord {
  code: string;
  engine: string;
  phase: 'lobby' | 'playing' | 'ended';
  seats: Seat[];
  createdAt: number;
  endedAt: number | null;
  round: number;
  /** Whose turn it is. Seats play one at a time, in seat order. */
  turn: number;
  turnDeadline: number | null;
  movesThisTurn: number;
  winner: number | null;
  endReason: string | null;
  game: unknown;
}


export type RoomMessage =
  | { t: 'seat'; index: number; kind: 'open' | 'cpu' }
  | { t: 'start' }
  | { t: 'move'; action: unknown }
  | { t: 'done'; discards?: unknown };

/** One connected person. */
export interface RoomPeer {
  playerId: string;
  seat: number;
  send(message: object): void;
  close(code: number, reason: string): void;
}

/** What a room needs from the place it runs in. */
export interface RoomPort {
  peers(): RoomPeer[];
  engine(name: string): RoomEngine | null;
  load(): Promise<RoomRecord | null>;
  save(room: RoomRecord): Promise<void>;
}

/** Room codes: four characters without look-alikes such as 0/O and 1/I. */
export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{4}$/;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (byte) => CODE_LETTERS[byte % CODE_LETTERS.length]).join('');
}

/** A short, safe display name. */
export function cleanName(raw: unknown): string {
  return Array.from(String(raw ?? '')).filter((char) => char >= ' ' && char !== '<' && char !== '>').join('').trim().slice(0, 20) || 'Fyrvaktare';
}

/** A player id the client made up and keeps in localStorage. */
export function cleanId(raw: unknown): string | null {
  const id = String(raw ?? '');
  return /^[A-Za-z0-9_-]{8,40}$/.test(id) ? id : null;
}

/** Every seat starts open, so whoever has the code can walk in. Seats still open at the start go to computers. */
export function newRoom(body: { code: string; seatCount: number; engine: string; hostId: string; hostName: string }): RoomRecord {
  const seats: Seat[] = Array.from({ length: body.seatCount }, (_, index) =>
    index === 0 ? { kind: 'host', playerId: body.hostId, name: cleanName(body.hostName), goneSince: Date.now() } : { kind: 'open', playerId: null, name: 'Ledig', goneSince: null });
  return {
    code: body.code, engine: body.engine, phase: 'lobby', seats, createdAt: Date.now(), endedAt: null,
    round: 1, turn: 0, turnDeadline: null, movesThisTurn: 0, winner: null, endReason: null, game: null,
  };
}

/**
 * The server or the host's browser runs the rules, so everyone sees the same island and the same
 * dice. Seats play one at a time: a person makes all their moves and presses Klar, then the next
 * seat plays. Computer seats play at once.
 */
export class Room {
  record: RoomRecord | null = null;

  constructor(private readonly port: RoomPort) {}

  /** The seat a person may sit in, or why there is none. Changes nothing. */
  seatFor(playerId: string): { seat: number } | { error: string; status: number } {
    const room = this.record;
    if (!room) return { error: 'Partiet finns inte.', status: 404 };
    if (room.phase === 'ended') return { error: 'Partiet är slut.', status: 410 };
    let seat = room.seats.findIndex((candidate) => candidate.playerId === playerId);
    if (seat < 0 && room.phase === 'lobby') seat = room.seats.findIndex((candidate) => candidate.kind === 'open');
    return seat < 0 ? { error: 'Det finns ingen ledig plats.', status: 403 } : { seat };
  }

  /** Sits a person down in the seat seatFor gave them. Call joined() once they can be sent to. */
  sit(seat: number, playerId: string, name: string | null): void {
    const chosen = this.record!.seats[seat];
    if (chosen.kind === 'open') Object.assign(chosen, { kind: 'human', playerId, name: cleanName(name) });
    chosen.goneSince = null;
  }

  async joined(): Promise<void> {
    await this.save();
    this.broadcast();
  }

  /** One message from a connected person. */
  async receive(peer: RoomPeer, message: RoomMessage): Promise<void> {
    const room = this.record;
    if (!room) return;
    let error: string | null;
    try {
      error = await this.handle(room, peer.seat, message);
    } catch (problem) {
      // Put the room back as it was saved, so a half-applied message cannot leave phones behind.
      console.error('room message failed', message.t, problem);
      this.record = await this.port.load();
      error = 'Något gick fel. Försök igen.';
    }
    if (error) {
      // A refusal often means this phone shows an old state, so send it the room as it is now.
      peer.send({ t: 'error', text: error });
      this.sendRoom(peer);
    }
  }

  /** Applies one message from a seat. Returns a message for that person when it is refused. */
  private async handle(room: RoomRecord, seat: number, message: RoomMessage): Promise<string | null> {
    const isHost = room.seats[seat]?.kind === 'host';
    switch (message.t) {
      case 'seat': {
        if (room.phase !== 'lobby' || !isHost) return 'Bara värden kan ändra platserna före start.';
        const target = room.seats[message.index];
        if (!target || target.kind === 'host' || (message.kind !== 'open' && message.kind !== 'cpu')) return 'Ogiltig plats.';
        // Closing a seat someone sits in hands it back to the computer.
        for (const peer of this.port.peers()) if (peer.seat === message.index) peer.close(4002, 'Platsen gick till datorn.');
        room.seats[message.index] = message.kind === 'open'
          ? { kind: 'open', playerId: null, name: 'Ledig', goneSince: null }
          : { kind: 'cpu', playerId: null, name: 'Dator', goneSince: null };
        break;
      }
      case 'start': {
        if (room.phase !== 'lobby' || !isHost) return 'Bara värden kan starta.';
        for (const candidate of room.seats) if (candidate.kind === 'open') Object.assign(candidate, { kind: 'cpu', name: 'Dator' });
        const engine = this.engine(room);
        const people = room.seats.flatMap((candidate, index) => (candidate.kind === 'cpu' ? [] : [index]));
        room.game = engine.create(room.seats.length, crypto.getRandomValues(new Uint32Array(1))[0], people);
        room.phase = 'playing';
        room.turn = 0;
        this.startTurn(room, engine);
        break;
      }
      case 'move': {
        if (room.phase !== 'playing' || room.turn !== seat) return 'Det är inte din tur.';
        if (room.movesThisTurn >= ROOM_LIMITS.movesPerTurn) return 'Du har gjort alla drag du får den här turen.';
        const engine = this.engine(room);
        const refused = engine.apply(room.game, seat, message.action);
        if (refused) return refused;
        room.movesThisTurn += 1;
        this.checkWinner(room, engine);
        break;
      }
      case 'done': {
        if (room.phase !== 'playing' || room.turn !== seat) return 'Det är inte din tur.';
        const discards = Array.isArray(message.discards) ? message.discards.filter((index): index is number => Number.isInteger(index)).slice(0, 2) : [];
        this.finishTurn(room, this.engine(room), 'done', discards);
        break;
      }
      default:
        return null;
    }
    await this.save();
    this.broadcast();
    return null;
  }

  /** A person lost the connection. If it is their turn the computer takes it after a grace period. */
  async dropped(playerId: string, seatIndex: number): Promise<void> {
    const room = this.record;
    if (!room || this.port.peers().some((peer) => peer.playerId === playerId)) return;
    const seat = room.seats[seatIndex];
    if (!seat || seat.playerId !== playerId) return;
    seat.goneSince = Date.now();
    if (room.phase === 'playing' && room.turn === seatIndex && room.turnDeadline) {
      room.turnDeadline = Math.min(room.turnDeadline, Date.now() + ROOM_LIMITS.dropSeconds * 1000);
    }
    await this.save();
    this.broadcast();
  }

  /** Turn clock and match time limit. Called when nextWake() is due. */
  async wake(): Promise<void> {
    const room = this.record;
    if (!room || room.phase === 'ended') return;
    const now = Date.now();
    if (now >= room.createdAt + ROOM_LIMITS.maxMatchMs) {
      const reason = 'Tiden för partiet tog slut.';
      if (room.phase === 'playing') this.settle(room, this.engine(room), { unit: 'hours', count: ROOM_LIMITS.maxMatchMs / 3_600_000 }, reason);
      else this.end(room, null, reason);
    } else if (room.phase === 'playing' && room.turnDeadline && now >= room.turnDeadline - 250) {
      this.finishTurn(room, this.engine(room), 'timeout');
    }
    await this.save();
    this.broadcast();
  }

  /** Stops the match for everyone, without a winner. */
  async stop(reason: string): Promise<void> {
    if (!this.record || this.record.phase === 'ended') return;
    this.end(this.record, null, reason);
    await this.save();
    this.broadcast();
  }

  /** Ends the current seat's turn and hands play to the next person, letting computers play on the way. */
  private finishTurn(room: RoomRecord, engine: RoomEngine, mode: TurnEnd, discards: number[] = []): void {
    engine.endTurn(room.game, room.turn, mode, discards);
    if (this.checkWinner(room, engine)) return;
    this.advance(room, engine);
    this.startTurn(room, engine);
  }

  private advance(room: RoomRecord, engine: RoomEngine): void {
    room.turn = (room.turn + 1) % room.seats.length;
    if (room.turn === 0) room.round += 1;
    if (room.round <= ROOM_LIMITS.maxRounds) return;
    // The last round is over, and everyone has had as many turns: the best placed seat wins.
    room.round = ROOM_LIMITS.maxRounds;
    this.settle(room, engine, { unit: 'rounds', count: ROOM_LIMITS.maxRounds }, `Partiet stannade efter ${ROOM_LIMITS.maxRounds} rundor.`);
  }

  /** Stops a match at one of its limits. The best placed seat wins. */
  private settle(room: RoomRecord, engine: RoomEngine, limit: MatchLimit, reason: string): void {
    engine.settle?.(room.game, limit);
    const winner = engine.winner(room.game);
    this.end(room, winner, winner === null ? reason : `${reason} ${room.seats[winner].name} vann.`);
  }

  /** Plays computer seats and long-gone people at once, then starts a person's clock. */
  private startTurn(room: RoomRecord, engine: RoomEngine): void {
    // One full lap at most: a match with nobody connected still ends by its alarms.
    for (let step = 0; step <= room.seats.length && room.phase === 'playing'; step++) {
      room.movesThisTurn = 0;
      const seat = room.seats[room.turn];
      const gone = seat.goneSince !== null && Date.now() - seat.goneSince >= ROOM_LIMITS.dropSeconds * 1000;
      const out = engine.out?.(room.game, room.turn) ?? false;
      if (seat.kind !== 'cpu' && !gone && !out) {
        const limit = seat.goneSince !== null ? seat.goneSince + ROOM_LIMITS.dropSeconds * 1000 : Infinity;
        room.turnDeadline = Math.min(Date.now() + ROOM_LIMITS.turnSeconds * 1000, limit);
        return;
      }
      engine.endTurn(room.game, room.turn, seat.kind === 'cpu' || out ? 'cpu' : 'timeout');
      if (this.checkWinner(room, engine)) return;
      this.advance(room, engine);
    }
    // Every person has left, so nobody is watching: stop rather than spend the quota.
    if (room.phase === 'playing') this.end(room, null, 'Alla spelare lämnade partiet.');
  }

  private checkWinner(room: RoomRecord, engine: RoomEngine): boolean {
    const winner = engine.winner(room.game);
    if (winner === null) return false;
    this.end(room, winner, `${room.seats[winner].name} vann.`);
    return true;
  }

  private end(room: RoomRecord, winner: number | null, reason: string): void {
    room.phase = 'ended';
    room.winner = winner;
    room.endReason = reason;
    room.endedAt = Date.now();
    room.turnDeadline = null;
  }

  /** The next time the room must do something by itself. Null once the match has ended. */
  nextWake(): number | null {
    const room = this.record;
    if (!room || room.phase === 'ended') return null;
    return Math.min(room.turnDeadline ?? Infinity, room.createdAt + ROOM_LIMITS.maxMatchMs);
  }

  private engine(room: RoomRecord): RoomEngine {
    const engine = this.port.engine(room.engine);
    if (!engine) throw new Error(`No engine ${room.engine}`);
    return engine;
  }

  private async save(): Promise<void> { if (this.record) await this.port.save(this.record); }

  /** Each person gets the room plus the part of the game they may see. */
  private broadcast(): void { for (const peer of this.port.peers()) this.sendRoom(peer); }

  /** The room as one phone sees it: its own seat, and only the cards in its own hand. */
  sendRoom(peer: RoomPeer): void {
    const room = this.record;
    if (!room) return;
    const engine = this.port.engine(room.engine);
    peer.send({
      t: 'room', code: room.code, phase: room.phase, round: room.round, turn: room.turn, turnDeadline: room.turnDeadline,
      // Phones' clocks differ, so the deadline is read against the sender's.
      now: Date.now(),
      winner: room.winner, endReason: room.endReason, you: peer.seat,
      seats: room.seats.map((seat) => ({ kind: seat.kind, name: seat.name, connected: seat.kind === 'cpu' || seat.goneSince === null })),
      game: room.game && engine ? engine.view(room.game, peer.seat) : null,
    });
  }
}
