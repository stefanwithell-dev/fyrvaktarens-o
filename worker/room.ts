import { DurableObject } from 'cloudflare:workers';
import { cleanId, newRoom, Room, type RoomPeer, type RoomRecord } from '../src/app/online/room-core';
import { engineFor } from './engines';
import type { Env } from './env';
import { allowRate, LIMITS } from './limits';
import { json } from './util';

interface SocketTag { playerId: string; seat: number; messages: number[] }

const STORE_KEY = 'room';

/**
 * A match on the server, for when the phones cannot reach each other directly. The match itself
 * is Room; this class is its sockets, storage and alarm. The record is saved after every change
 * because a hibernating object forgets its memory; that one row per move is the main cost of a match.
 */
export class GameRoom extends DurableObject<Env> {
  private readonly room: Room;
  /** The socket that is closing right now, which may still be listed as open. */
  private leaving: WebSocket | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    const load = async () => (await ctx.storage.get<RoomRecord>(STORE_KEY)) ?? null;
    this.room = new Room({
      peers: () => this.ctx.getWebSockets().filter((ws) => ws !== this.leaving && ws.readyState === WebSocket.OPEN).map((ws) => this.peer(ws)),
      engine: (name) => engineFor(name, this.env.ALLOW_TEST_ENGINE === '1'),
      load,
      save: (room) => this.save(room),
    });
    void ctx.blockConcurrencyWhile(async () => { this.room.record = await load(); });
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/init' && request.method === 'POST') return this.init(await request.json());

    const playerId = cleanId(url.searchParams.get('id'));
    if (!playerId) return json({ error: 'Ogiltigt id.' }, 400);
    const place = this.room.seatFor(playerId);
    if ('error' in place) return json({ error: place.error }, place.status);

    for (const old of this.ctx.getWebSockets()) {
      if ((old.deserializeAttachment() as SocketTag).playerId === playerId) old.close(4001, 'Ansluten från en annan enhet.');
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ playerId, seat: place.seat, messages: [] } satisfies SocketTag);
    this.room.sit(place.seat, playerId, url.searchParams.get('name'));
    await this.room.joined();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private async init(body: { code: string; seatCount: number; engine: string; hostId: string; hostName: string }): Promise<Response> {
    if (this.room.record && this.room.record.phase !== 'ended') return json({ error: 'Koden används redan.' }, 409);
    if (!engineFor(body.engine, this.env.ALLOW_TEST_ENGINE === '1')) return json({ error: 'Onlinespelet är inte klart än.' }, 501);
    const hostId = cleanId(body.hostId);
    if (!hostId) return json({ error: 'Ogiltigt id.' }, 400);
    this.room.record = newRoom({ ...body, hostId });
    // A room nobody starts closes when the match time runs out (the alarm save() sets).
    await this.save(this.room.record);
    return json({ ok: true });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const tag = ws.deserializeAttachment() as SocketTag;
    if (!allowRate(tag.messages, LIMITS.messagesPer10s, 10_000)) { ws.close(4008, 'För många meddelanden.'); return; }
    ws.serializeAttachment(tag);
    let message;
    try { message = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    if (message) await this.room.receive(this.peer(ws), message);
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    try { ws.close(1000, 'Hej då'); } catch { /* already closed */ }
    await this.dropped(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropped(ws);
  }

  private async dropped(ws: WebSocket): Promise<void> {
    const tag = ws.deserializeAttachment() as SocketTag | null;
    if (!tag) return;
    this.leaving = ws;
    try { await this.room.dropped(tag.playerId, tag.seat); } finally { this.leaving = null; }
  }

  /** Turn clock, match time limit and clean-up all run through the one alarm. */
  override async alarm(): Promise<void> {
    const room = this.room.record;
    if (room?.phase !== 'ended') return this.room.wake();
    if (room.endedAt && Date.now() >= room.endedAt + LIMITS.keepEndedMs) { await this.ctx.storage.deleteAll(); this.room.record = null; }
  }

  /** One row per save. The alarm is only rewritten when it moves, since that is a write too. */
  private async save(room: RoomRecord): Promise<void> {
    await this.ctx.storage.put(STORE_KEY, room);
    const next = this.room.nextWake() ?? (room.endedAt ?? Date.now()) + LIMITS.keepEndedMs;
    if ((await this.ctx.storage.getAlarm()) !== next) await this.ctx.storage.setAlarm(next);
  }

  private peer(ws: WebSocket): RoomPeer {
    const { playerId, seat } = ws.deserializeAttachment() as SocketTag;
    return {
      playerId, seat,
      send: (message) => { try { ws.send(JSON.stringify(message)); } catch { /* socket went away */ } },
      close: (code, reason) => ws.close(code, reason),
    };
  }
}
