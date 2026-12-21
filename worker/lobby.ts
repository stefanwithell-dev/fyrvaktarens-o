import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { allowRate, LIMITS, utcDay } from './limits';
import { cleanId, cleanName, json, newRoomCode } from './util';

/** What the lobby remembers about one connection. It lives on the socket, not in storage. */
interface Visitor { id: string | null; name: string; room: string | null; invites: number[]; messages: number[] }

type LobbyMessage =
  | { t: 'hello'; id: string; name: string }
  | { t: 'invite'; to: string; code: string }
  | { t: 'decline'; to: string; code: string }
  | { t: 'create-room'; seats: number; engine?: string }
  | { t: 'status'; room: string | null };

/**
 * One lobby for the whole app: who is online, invites, and the daily cap on new matches.
 * Sockets hibernate, so an idle lobby costs nothing. Pings get an automatic "pong" that
 * does not wake the object.
 */
export class Lobby extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/usage') {
      const day = utcDay();
      return json({ day, gamesStarted: (await this.ctx.storage.get<number>(`games:${day}`)) ?? 0, gamesPerDay: LIMITS.gamesPerDay, online: this.ctx.getWebSockets().length });
    }
    if (this.ctx.getWebSockets().length >= LIMITS.lobbySockets) return json({ error: 'Lobbyn är full just nu.' }, 503);
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ id: null, name: '', room: null, invites: [], messages: [] } satisfies Visitor);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const me = ws.deserializeAttachment() as Visitor;
    if (!allowRate(me.messages, LIMITS.messagesPer10s, 10_000)) { ws.close(4008, 'För många meddelanden.'); return; }
    ws.serializeAttachment(me);
    let message: LobbyMessage;
    try { message = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }

    if (message.t === 'hello') {
      const id = cleanId(message.id);
      if (!id) { ws.close(4000, 'Ogiltigt id.'); return; }
      me.id = id;
      me.name = cleanName(message.name);
      ws.serializeAttachment(me);
      this.broadcastPresence();
      return;
    }
    if (!me.id) return;

    switch (message.t) {
      case 'status':
        me.room = typeof message.room === 'string' ? message.room.slice(0, 4) : null;
        ws.serializeAttachment(me);
        this.broadcastPresence();
        return;
      case 'invite':
      case 'decline': {
        if (message.t === 'invite' && !allowRate(me.invites, LIMITS.invitesPerMinute, 60_000)) {
          this.send(ws, { t: 'error', text: 'Vänta en stund innan du bjuder in fler.' });
          ws.serializeAttachment(me);
          return;
        }
        ws.serializeAttachment(me);
        for (const other of this.sockets(message.to)) this.send(other, { t: message.t, from: { id: me.id, name: me.name }, code: String(message.code).slice(0, 4) });
        return;
      }
      case 'create-room': {
        const created = await this.createRoom(me, message.seats, message.engine ?? 'duel');
        this.send(ws, created);
        return;
      }
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    try { ws.close(1000, 'Hej då'); } catch { /* already closed */ }
    this.broadcastPresence(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.broadcastPresence(ws);
  }

  /** Starts a room if today's cap allows it. Costs one or two row writes. */
  private async createRoom(me: Visitor, seats: number, engine: string): Promise<object> {
    const seatCount = Math.min(4, Math.max(2, Math.floor(Number(seats) || 2)));
    const day = utcDay();
    const key = `games:${day}`;
    const started = (await this.ctx.storage.get<number>(key)) ?? 0;
    if (started >= LIMITS.gamesPerDay) {
      return { t: 'room-refused', text: `Dagens ${LIMITS.gamesPerDay} onlinepartier är spelade. Spela mot datorn, eller försök igen efter klockan 01.` };
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = newRoomCode();
      const stub = this.env.ROOM.get(this.env.ROOM.idFromName(code));
      const response = await stub.fetch('https://room/init', {
        method: 'POST',
        body: JSON.stringify({ code, seatCount, engine, hostId: me.id, hostName: me.name }),
      });
      if (response.status === 409) continue;
      if (!response.ok) return { t: 'room-refused', text: ((await response.json()) as { error?: string }).error ?? 'Kunde inte skapa partiet.' };
      await this.ctx.storage.put(key, started + 1);
      if (started === 0) await this.ctx.storage.delete(`games:${utcDay(Date.now() - 86_400_000)}`);
      return { t: 'room-created', code };
    }
    return { t: 'room-refused', text: 'Kunde inte skapa partiet. Försök igen.' };
  }

  private sockets(id: string): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => (ws.deserializeAttachment() as Visitor).id === id);
  }

  /** Everyone online gets the new list. Outgoing messages are free. */
  private broadcastPresence(leaving?: WebSocket): void {
    const open = this.ctx.getWebSockets().filter((ws) => ws !== leaving && ws.readyState === WebSocket.OPEN);
    const seen = new Map<string, { id: string; name: string; inGame: boolean }>();
    for (const ws of open) {
      const visitor = ws.deserializeAttachment() as Visitor;
      if (visitor.id) seen.set(visitor.id, { id: visitor.id, name: visitor.name, inGame: !!visitor.room });
    }
    const message = { t: 'presence', players: [...seen.values()] };
    for (const ws of open) this.send(ws, message);
  }

  private send(ws: WebSocket, message: object): void {
    try { ws.send(JSON.stringify(message)); } catch { /* socket went away */ }
  }
}
