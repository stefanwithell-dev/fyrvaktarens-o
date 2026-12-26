import { DurableObject } from 'cloudflare:workers';
import { engineFor, type RoomEngine, type TurnEnd } from './engines';
import type { MatchLimit } from '../src/app/game/duel.models';
import type { Env } from './env';
import { allowRate, LIMITS } from './limits';
import { cleanId, cleanName, json } from './util';

type SeatKind = 'host' | 'open' | 'human' | 'cpu';

export interface Seat {
  kind: SeatKind;
  playerId: string | null;
  name: string;
  /** When the person's socket closed, or null while connected. */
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

interface SocketTag { playerId: string; seat: number; messages: number[] }

type RoomMessage =
  | { t: 'seat'; index: number; kind: 'open' | 'cpu' }
  | { t: 'start' }
  | { t: 'move'; action: unknown }
  | { t: 'done'; discards?: unknown };

const STORE_KEY = 'room';

/**
 * One match. The server runs the rules, so everyone sees the same island and the same dice.
 * Seats play one at a time: a person makes all their moves and presses Klar, then the next
 * seat plays. Computer seats play at once. The record is saved after every change because a
 * hibernating object forgets its memory; that one row per move is the main cost of a match.
 */
export class GameRoom extends DurableObject<Env> {
  private room: RoomRecord | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    void ctx.blockConcurrencyWhile(async () => { this.room = (await ctx.storage.get<RoomRecord>(STORE_KEY)) ?? null; });
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/init' && request.method === 'POST') return this.init(await request.json());

    const room = this.room;
    if (!room) return json({ error: 'Partiet finns inte.' }, 404);
    if (room.phase === 'ended') return json({ error: 'Partiet är slut.' }, 410);
    const playerId = cleanId(url.searchParams.get('id'));
    if (!playerId) return json({ error: 'Ogiltigt id.' }, 400);

    let seat = room.seats.findIndex((candidate) => candidate.playerId === playerId);
    if (seat < 0 && room.phase === 'lobby') {
      seat = room.seats.findIndex((candidate) => candidate.kind === 'open');
      if (seat >= 0) room.seats[seat] = { kind: 'human', playerId, name: cleanName(url.searchParams.get('name')), goneSince: null };
    }
    if (seat < 0) return json({ error: 'Det finns ingen ledig plats.' }, 403);

    for (const old of this.ctx.getWebSockets()) {
      if ((old.deserializeAttachment() as SocketTag).playerId === playerId) old.close(4001, 'Ansluten från en annan enhet.');
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ playerId, seat, messages: [] } satisfies SocketTag);
    room.seats[seat].goneSince = null;
    await this.save();
    this.broadcast();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private async init(body: { code: string; seatCount: number; engine: string; hostId: string; hostName: string }): Promise<Response> {
    if (this.room && this.room.phase !== 'ended') return json({ error: 'Koden används redan.' }, 409);
    if (!engineFor(body.engine, this.env.ALLOW_TEST_ENGINE === '1')) return json({ error: 'Onlinespelet är inte klart än.' }, 501);
    const hostId = cleanId(body.hostId);
    if (!hostId) return json({ error: 'Ogiltigt id.' }, 400);
    const seats: Seat[] = Array.from({ length: body.seatCount }, (_, index) =>
      index === 0 ? { kind: 'host', playerId: hostId, name: cleanName(body.hostName), goneSince: Date.now() } : { kind: 'cpu', playerId: null, name: 'Dator', goneSince: null });
    this.room = {
      code: body.code, engine: body.engine, phase: 'lobby', seats, createdAt: Date.now(), endedAt: null,
      round: 1, turn: 0, turnDeadline: null, movesThisTurn: 0, winner: null, endReason: null, game: null,
    };
    // A room nobody starts closes when the match time runs out (the alarm save() sets).
    await this.save();
    return json({ ok: true });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const tag = ws.deserializeAttachment() as SocketTag;
    if (!allowRate(tag.messages, LIMITS.messagesPer10s, 10_000)) { ws.close(4008, 'För många meddelanden.'); return; }
    ws.serializeAttachment(tag);
    const room = this.room;
    if (!room) return;
    let message: RoomMessage;
    try { message = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    let error: string | null;
    try {
      error = await this.handle(room, tag.seat, message);
    } catch (problem) {
      // Put the room back as it was saved, so a half-applied message cannot leave phones behind.
      console.error('room message failed', message.t, problem);
      this.room = (await this.ctx.storage.get<RoomRecord>(STORE_KEY)) ?? null;
      error = 'Något gick fel. Försök igen.';
    }
    if (error) {
      // A refusal often means this phone shows an old state, so send it the room as it is now.
      this.send(ws, { t: 'error', text: error });
      this.sendRoom(ws);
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
        for (const ws of this.ctx.getWebSockets()) {
          if ((ws.deserializeAttachment() as SocketTag).seat === message.index) ws.close(4002, 'Platsen gick till datorn.');
        }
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
        if (room.movesThisTurn >= LIMITS.movesPerTurn) return 'Du har gjort alla drag du får den här turen.';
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

  override async webSocketClose(ws: WebSocket): Promise<void> {
    try { ws.close(1000, 'Hej då'); } catch { /* already closed */ }
    await this.dropped(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropped(ws);
  }

  /** A person lost the connection. If it is their turn the computer takes it after a grace period. */
  private async dropped(ws: WebSocket): Promise<void> {
    const room = this.room;
    if (!room) return;
    const tag = ws.deserializeAttachment() as SocketTag | null;
    if (!tag || this.ctx.getWebSockets().some((other) => other !== ws && (other.deserializeAttachment() as SocketTag).playerId === tag.playerId)) return;
    const seat = room.seats[tag.seat];
    if (!seat || seat.playerId !== tag.playerId) return;
    seat.goneSince = Date.now();
    if (room.phase === 'playing' && room.turn === tag.seat && room.turnDeadline) {
      room.turnDeadline = Math.min(room.turnDeadline, Date.now() + LIMITS.dropSeconds * 1000);
    }
    await this.save();
    this.broadcast(ws);
  }

  /** Turn clock, match time limit and clean-up all run through the one alarm. */
  override async alarm(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    if (room.phase === 'ended') {
      if (room.endedAt && now >= room.endedAt + LIMITS.keepEndedMs) { await this.ctx.storage.deleteAll(); this.room = null; }
      return;
    }
    if (now >= room.createdAt + LIMITS.maxMatchMs) {
      const reason = 'Tiden för partiet tog slut.';
      if (room.phase === 'playing') this.settle(room, this.engine(room), { unit: 'hours', count: LIMITS.maxMatchMs / 3_600_000 }, reason);
      else this.end(room, null, reason);
    } else if (room.phase === 'playing' && room.turnDeadline && now >= room.turnDeadline - 250) {
      this.finishTurn(room, this.engine(room), 'timeout');
    }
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
    if (room.round <= LIMITS.maxRounds) return;
    // The last round is over, and everyone has had as many turns: the best placed seat wins.
    room.round = LIMITS.maxRounds;
    this.settle(room, engine, { unit: 'rounds', count: LIMITS.maxRounds }, `Partiet stannade efter ${LIMITS.maxRounds} rundor.`);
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
      const gone = seat.goneSince !== null && Date.now() - seat.goneSince >= LIMITS.dropSeconds * 1000;
      const out = engine.out?.(room.game, room.turn) ?? false;
      if (seat.kind !== 'cpu' && !gone && !out) {
        const limit = seat.goneSince !== null ? seat.goneSince + LIMITS.dropSeconds * 1000 : Infinity;
        room.turnDeadline = Math.min(Date.now() + LIMITS.turnSeconds * 1000, limit);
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

  /** The next time the room must wake up by itself: turn clock, match time limit or clean-up. */
  private nextAlarm(room: RoomRecord): number {
    if (room.phase === 'ended') return (room.endedAt ?? Date.now()) + LIMITS.keepEndedMs;
    return Math.min(room.turnDeadline ?? Infinity, room.createdAt + LIMITS.maxMatchMs);
  }

  private engine(room: RoomRecord): RoomEngine {
    const engine = engineFor(room.engine, this.env.ALLOW_TEST_ENGINE === '1');
    if (!engine) throw new Error(`No engine ${room.engine}`);
    return engine;
  }

  /** One row per save. The alarm is only rewritten when it moves, since that is a write too. */
  private async save(): Promise<void> {
    if (!this.room) return;
    await this.ctx.storage.put(STORE_KEY, this.room);
    const next = this.nextAlarm(this.room);
    if ((await this.ctx.storage.getAlarm()) !== next) await this.ctx.storage.setAlarm(next);
  }

  /** Each person gets the room plus the part of the game they may see. */
  private broadcast(skip?: WebSocket): void {
    const room = this.room;
    if (!room) return;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === skip || ws.readyState !== WebSocket.OPEN) continue;
      this.sendRoom(ws);
    }
  }

  /** The room as one phone sees it: its own seat, and only the cards in its own hand. */
  private sendRoom(ws: WebSocket): void {
    const room = this.room;
    if (!room) return;
    const engine = engineFor(room.engine, this.env.ALLOW_TEST_ENGINE === '1');
    const tag = ws.deserializeAttachment() as SocketTag;
    this.send(ws, {
      t: 'room', code: room.code, phase: room.phase, round: room.round, turn: room.turn, turnDeadline: room.turnDeadline,
      winner: room.winner, endReason: room.endReason, you: tag.seat,
      seats: room.seats.map((seat) => ({ kind: seat.kind, name: seat.name, connected: seat.kind === 'cpu' || seat.goneSince === null })),
      game: room.game && engine ? engine.view(room.game, tag.seat) : null,
    });
  }

  private send(ws: WebSocket, message: object): void {
    try { ws.send(JSON.stringify(message)); } catch { /* socket went away */ }
  }
}
