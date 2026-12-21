import { isFinalClose, OnlineSocket, reconnectDelay, type WebSocketLike } from './online-socket';

class FakeSocket implements WebSocketLike {
  onopen: ((event: unknown) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  sent: string[] = [];
  send(data: string): void { this.sent.push(data); }
  close(): void { /* test drives onclose */ }
}

function harness(maxAttempts = 20) {
  const sockets: FakeSocket[] = [];
  const timers: { run: () => void; ms: number }[] = [];
  let clock = 0;
  const statuses: string[] = [];
  const socket = new OnlineSocket({
    url: 'wss://test/api/lobby',
    onMessage: () => undefined,
    onStatus: (status) => statuses.push(status),
    maxAttempts,
    createSocket: () => { const fake = new FakeSocket(); sockets.push(fake); return fake; },
    setTimer: (run, ms) => { const timer = { run, ms }; timers.push(timer); return timer; },
    clearTimer: (timer) => { const index = timers.indexOf(timer as never); if (index >= 0) timers.splice(index, 1); },
    random: () => 0.5,
    now: () => clock,
  });
  return { socket, sockets, timers, statuses, advance: (ms: number) => { clock += ms; } };
}

describe('OnlineSocket', () => {
  it('waits longer before each retry, up to a minute', () => {
    expect([0, 1, 2, 3, 6, 10].map((attempt) => reconnectDelay(attempt, () => 0.5))).toEqual([1000, 2000, 4000, 8000, 60000, 60000]);
  });

  it('gives up after the set number of failed tries', () => {
    const { socket, sockets, timers, statuses, advance } = harness(3);
    socket.connect();
    for (let i = 0; i < 10 && statuses.at(-1) !== 'stopped'; i++) {
      sockets[sockets.length - 1].onopen?.({});
      advance(100);
      timers.length = 0;
      sockets[sockets.length - 1].onclose?.({ code: 1006 });
      timers.shift()?.run();
    }
    expect(sockets.length).toBe(4);
    expect(statuses.at(-1)).toBe('stopped');
  });

  it('does not reset the counter when the server drops the connection at once', () => {
    const { socket, sockets, timers, advance } = harness(5);
    socket.connect();
    for (let i = 0; i < 10; i++) {
      const fake = sockets[sockets.length - 1];
      fake.onopen?.({});
      advance(100);
      timers.length = 0;
      fake.onclose?.({ code: 1006 });
      timers.shift()?.run();
    }
    expect(sockets.length).toBe(6);
  });

  it('starts counting again after a connection that stayed up', () => {
    const { socket, sockets, timers, advance } = harness(2);
    socket.connect();
    sockets[0].onclose?.({ code: 1006 });
    timers.shift()?.run();
    sockets[1].onopen?.({});
    advance(60_000);
    timers.length = 0;
    sockets[1].onclose?.({ code: 1006 });
    expect(timers[0].ms).toBe(1000);
  });

  it('stops after three tries that never open, such as an unknown room code', () => {
    const { socket, sockets, timers, statuses } = harness();
    socket.connect();
    for (let i = 0; i < 10; i++) {
      sockets[sockets.length - 1].onclose?.({ code: 1006 });
      timers.shift()?.run();
    }
    expect(sockets.length).toBe(3);
    expect(statuses.at(-1)).toBe('stopped');
  });

  it('ignores a last message from a socket it already closed', () => {
    const seen: unknown[] = [];
    const sockets: FakeSocket[] = [];
    const socket = new OnlineSocket({ url: 'wss://test', onMessage: (message) => seen.push(message), createSocket: () => { const fake = new FakeSocket(); sockets.push(fake); return fake; }, setTimer: () => null });
    socket.connect();
    sockets[0].onopen?.({});
    socket.close();
    sockets[0].onmessage?.({ data: '{"t":"room","code":"OLD1"}' });
    expect(seen).toEqual([]);
  });

  it('never retries when the server refused on purpose', () => {
    const { socket, sockets, timers } = harness();
    socket.connect();
    sockets[0].onclose?.({ code: 4008 });
    expect(timers.length).toBe(0);
    expect(isFinalClose(1000)).toBe(true);
    expect(isFinalClose(1006)).toBe(false);
  });
});
