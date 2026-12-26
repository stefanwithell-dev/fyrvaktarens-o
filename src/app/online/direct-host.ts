import { duelEngine } from '../game/duel-engine';
import { DirectLink } from './direct-link';
import { newRoom, Room, ROOM_LIMITS, RoomEngine, RoomMessage, RoomPeer, RoomRecord } from './room-core';

/** What the phones say to each other through the lobby while they connect. */
export type DirectSignal =
  | { k: 'offer'; n: number; sdp: string }
  | { k: 'answer'; n: number; sdp: string }
  | { k: 'refused'; n: number; text: string }
  /** The guest could not get through, so the match must move to the server. */
  | { k: 'blocked' }
  | { k: 'moved'; code: string };

export interface DirectHostOptions {
  /** The host's own view of the room, the same messages the others get. */
  onMessage: (message: object) => void;
  signal: (to: string, data: DirectSignal) => void;
  /** Keeps the match, so that it survives a reload. Null when there is nothing left to keep. */
  store: (room: RoomRecord | null) => void;
}

interface Guest extends RoomPeer { link: DirectLink }

/** How late the clock may ring before the phone must have been asleep. */
const ASLEEP_MS = 5000;

/** Runs a match in this browser. The others connect to it directly and send it their moves. */
export class DirectHost {
  private readonly room: Room;
  private readonly self: RoomPeer;
  private readonly guests = new Map<string, Guest>();
  private timer?: ReturnType<typeof setTimeout>;
  private closed = false;

  constructor(record: RoomRecord, private readonly options: DirectHostOptions) {
    this.self = { playerId: record.seats[0].playerId!, seat: 0, send: (message) => options.onMessage(message), close: () => undefined };
    this.room = new Room({
      peers: () => [this.self, ...this.guests.values()],
      engine: () => duelEngine as RoomEngine,
      load: () => Promise.resolve(this.saved ? structuredClone(this.saved) : null),
      save: (room) => { this.save(room); return Promise.resolve(); },
    });
    this.room.record = record;
  }

  static create(code: string, seatCount: number, hostId: string, hostName: string, options: DirectHostOptions): DirectHost {
    return new DirectHost(newRoom({ code, seatCount, engine: 'duel', hostId, hostName }), options);
  }

  get code(): string { return this.room.record!.code; }
  get phase(): RoomRecord['phase'] { return this.room.record!.phase; }
  get seats(): RoomRecord['seats'] { return this.room.record!.seats; }

  /** Opens the room, or picks it up again after a reload: the clock stood still while it was gone. */
  async start(): Promise<void> {
    const now = Date.now();
    for (const seat of this.seats) if (seat.kind === 'human') seat.goneSince = now;
    this.seats[0].goneSince = null;
    this.freshTurn();
    await this.room.joined();
  }

  receive(message: object): void { void this.room.receive(this.self, message as RoomMessage); }

  /** A guest wants in. The seat is only taken once the connection is up. */
  async offered(from: { id: string; name: string }, offer: { n: number; sdp: string }): Promise<void> {
    const place = this.room.seatFor(from.id);
    if ('error' in place) { this.options.signal(from.id, { k: 'refused', n: offer.n, text: place.error }); return; }
    let guest: Guest | null = null;
    const link: DirectLink = new DirectLink({
      onOpen: () => {
        const now = this.closed ? { error: 'Partiet finns inte.' } : this.room.seatFor(from.id);
        if ('error' in now) { link.send({ t: 'closed', text: now.error }); link.close(); return; }
        // The same person again, back from a lost connection.
        this.guests.get(from.id)?.link.close();
        guest = {
          playerId: from.id, seat: now.seat, link,
          send: (message) => { link.send(message); },
          close: (_, reason) => {
            link.send({ t: 'closed', text: reason });
            link.close();
            this.guests.delete(from.id);
          },
        };
        this.guests.set(from.id, guest);
        this.room.sit(now.seat, from.id, from.name);
        void this.room.joined();
      },
      onMessage: (message) => { if (guest && message && this.guests.get(from.id) === guest) void this.room.receive(guest, message as RoomMessage); },
      onLost: () => {
        if (!guest || this.guests.get(from.id) !== guest) return;
        this.guests.delete(from.id);
        void this.room.dropped(from.id, guest.seat);
      },
    });
    try {
      this.options.signal(from.id, { k: 'answer', n: offer.n, sdp: await link.answer(offer.sdp) });
    } catch (problem) {
      console.error('direct answer failed', problem);
      link.close();
    }
  }

  /** The host leaves, which ends the match for everyone. */
  async stop(): Promise<void> {
    const waiting = this.phase === 'lobby';
    await this.room.stop('Värden avslutade partiet.');
    for (const guest of [...this.guests.values()]) if (waiting) guest.close(4003, 'Värden stängde partiet.');
    this.options.store(null);
    this.detach();
  }

  /** Lets go of the match without ending it: another tab or the server has it now. */
  detach(): void {
    this.closed = true;
    clearTimeout(this.timer);
    for (const guest of this.guests.values()) guest.link.close();
    this.guests.clear();
  }

  private saved: RoomRecord | null = null;

  private save(room: RoomRecord): void {
    if (this.closed) return;
    this.saved = structuredClone(room);
    this.options.store(room.phase === 'ended' ? null : room);
    clearTimeout(this.timer);
    const next = this.room.nextWake();
    if (next === null) return;
    this.timer = setTimeout(() => {
      // A phone that slept through the turn must not cost the others theirs.
      if (Date.now() - next > ASLEEP_MS) this.freshTurn();
      void this.room.wake();
    }, Math.max(0, next - Date.now()));
  }

  private freshTurn(): void {
    const room = this.room.record!;
    if (room.phase === 'playing') room.turnDeadline = Date.now() + ROOM_LIMITS.turnSeconds * 1000;
  }
}
