import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { duelEngine } from '../game/duel-engine';
import { toPieces } from './direct-link';
import { DirectHost } from './direct-host';
import { newRoom, Room, ROOM_LIMITS, RoomEngine, RoomPeer, RoomRecord } from './room-core';

interface View { t: string; phase: string; round: number; turn: number; you: number; seats: { kind: string; connected: boolean }[]; game: { duel: { players: Record<string, { hand: unknown[] }> } } | null; text?: string; endReason: string | null }

const setup = () => {
  let saved: RoomRecord | null = null;
  const peers: (RoomPeer & { inbox: View[]; closed: number | null })[] = [];
  const room = new Room({
    peers: () => peers.filter((peer) => peer.closed === null),
    engine: () => duelEngine as RoomEngine,
    load: () => Promise.resolve(structuredClone(saved)),
    save: (record) => { saved = structuredClone(record); return Promise.resolve(); },
  });
  room.record = newRoom({ code: 'K7QX', seatCount: 2, engine: 'duel', hostId: 'host-1234', hostName: 'Ada' });
  const join = async (id: string) => {
    const place = room.seatFor(id);
    if ('error' in place) return place.error;
    const peer = { playerId: id, seat: place.seat, inbox: [] as View[], closed: null as number | null, send(message: object) { this.inbox.push(message as View); }, close(code: number) { this.closed = code; } };
    peers.push(peer);
    room.sit(place.seat, id, id);
    await room.joined();
    return peer;
  };
  return { room, join };
};

describe('a room', () => {
  it('seats people, deals the match and hides the others’ cards', async () => {
    const { room, join } = setup();
    const host = await join('host-1234');
    if (typeof host === 'string') throw new Error(host);
    await room.receive(host, { t: 'seat', index: 1, kind: 'cpu' });
    expect(await join('bob-12345')).toBe('Det finns ingen ledig plats.');
    await room.receive(host, { t: 'seat', index: 1, kind: 'open' });
    const bob = await join('bob-12345');
    if (typeof bob === 'string') throw new Error(bob);
    await room.receive(bob, { t: 'start' });
    expect(bob.inbox.at(-2)?.text).toBe('Bara värden kan starta.');
    await room.receive(host, { t: 'start' });
    const seen = bob.inbox.at(-1)!;
    expect([seen.phase, seen.turn, seen.you]).toEqual(['playing', 0, 1]);
    expect(seen.game!.duel.players['player'].hand).toEqual([]);
    expect(seen.game!.duel.players['cpu'].hand.length).toBeGreaterThan(0);
    await room.receive(bob, { t: 'done' });
    expect(bob.inbox.at(-2)?.text).toBe('Det är inte din tur.');
    await room.receive(host, { t: 'done' });
    expect(bob.inbox.at(-1)?.turn).toBe(1);
  });

  it('gives the seat back to the same person after a lost connection', async () => {
    const { room, join } = setup();
    const host = await join('host-1234');
    if (typeof host === 'string') throw new Error(host);
    // Seats are open from the start, so the code is all it takes.
    const bob = await join('bob-12345');
    if (typeof bob === 'string') throw new Error(bob);
    await room.receive(host, { t: 'start' });
    bob.closed = 1006;
    await room.dropped('bob-12345', 1);
    expect(host.inbox.at(-1)?.seats[1].connected).toBe(false);
    expect(await join('eve-12345')).toBe('Det finns ingen ledig plats.');
    expect(await join('bob-12345')).toMatchObject({ seat: 1 });
    expect(host.inbox.at(-1)?.seats[1].connected).toBe(true);
  });
});

describe('the time limit', () => {
  it('names a winner in a match that has started, and just closes one that has not', async () => {
    for (const started of [true, false]) {
      const { room, join } = setup();
      const host = await join('host-1234');
      if (typeof host === 'string') throw new Error(host);
      if (started) await room.receive(host, { t: 'start' });
      room.record!.createdAt -= ROOM_LIMITS.maxMatchMs;
      await room.wake();
      expect(host.inbox.at(-1)?.phase).toBe('ended');
      expect(host.inbox.at(-1)?.endReason).toContain('Tiden för partiet tog slut.');
      expect(room.record!.winner === null).toBe(!started);
    }
  });
});

describe('a match in the host’s browser', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const open = (record?: RoomRecord) => {
    const inbox: View[] = [];
    let stored: RoomRecord | null = null;
    const options = { onMessage: (message: object) => { inbox.push(message as View); }, signal: () => undefined, store: (room: RoomRecord | null) => { stored = room && structuredClone(room); } };
    const host = record ? new DirectHost(record, options) : DirectHost.create('K7QX', 2, 'host-1234', 'Ada', options);
    return { host, inbox, stored: () => stored };
  };

  it('plays on when the time for a turn is up, and against the computer', async () => {
    const { host, inbox } = open();
    await host.start();
    host.receive({ t: 'start' });
    await vi.advanceTimersByTimeAsync(10);
    expect([inbox.at(-1)?.phase, inbox.at(-1)?.round]).toEqual(['playing', 1]);
    await vi.advanceTimersByTimeAsync(91_000);
    expect([inbox.at(-1)?.turn, inbox.at(-1)?.round]).toEqual([0, 2]);
  });

  it('goes on where it was after a reload, with a fresh clock', async () => {
    const first = open();
    await first.host.start();
    first.host.receive({ t: 'start' });
    first.host.receive({ t: 'done' });
    await vi.advanceTimersByTimeAsync(10);
    const record = first.stored()!;
    first.host.detach();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const second = open(record);
    await second.host.start();
    expect([second.inbox.at(-1)?.phase, second.inbox.at(-1)?.round, second.inbox.at(-1)?.turn]).toEqual(['playing', 2, 0]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(second.inbox.at(-1)?.round).toBe(2);
  });

  it('gives the turn a new clock when the phone slept through it', async () => {
    const { host, inbox } = open();
    await host.start();
    host.receive({ t: 'start' });
    await vi.advanceTimersByTimeAsync(10);
    vi.setSystemTime(Date.now() + 30 * 60_000);
    await vi.advanceTimersByTimeAsync(91_000);
    expect(inbox.at(-1)?.round).toBe(1);
    await vi.advanceTimersByTimeAsync(91_000);
    expect(inbox.at(-1)?.round).toBe(2);
  });

  it('ends for everyone when the host leaves, and keeps nothing', async () => {
    const { host, inbox, stored } = open();
    await host.start();
    host.receive({ t: 'start' });
    await vi.advanceTimersByTimeAsync(10);
    await host.stop();
    expect(inbox.at(-1)).toMatchObject({ phase: 'ended', endReason: 'Värden avslutade partiet.' });
    expect(stored()).toBeNull();
  });
});

describe('messages between phones', () => {
  it('go in pieces that fit and can be put together again', () => {
    const text = 'abcdefghij';
    const pieces = toPieces(text, 4);
    expect(pieces).toEqual(['+abcd', '+efgh', '.ij']);
    expect(toPieces('abcd', 4)).toEqual(['.abcd']);
    expect(toPieces('', 4)).toEqual(['.']);
  });
});
