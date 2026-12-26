/**
 * The phone's connection to the online server. Every connection attempt is a request against
 * the Cloudflare account's shared daily quota, so reconnecting always waits longer each time
 * and gives up after a fixed number of tries. A reconnect loop is the fastest way to burn the
 * quota, which would take the owner's other apps down too.
 */
export interface OnlineSocketOptions {
  url: string;
  onMessage: (message: unknown) => void;
  onStatus?: (status: OnlineStatus) => void;
  /** Tries in a row before giving up. */
  maxAttempts?: number;
  /** Tries in a row that never open (the server refused: unknown code, full room) before giving up. */
  maxFailedOpens?: number;
  /** For tests. */
  createSocket?: (url: string) => WebSocketLike;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  random?: () => number;
  now?: () => number;
}

export type OnlineStatus = 'connecting' | 'open' | 'waiting' | 'stopped';

export interface WebSocketLike {
  onopen: ((event: unknown) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

/** First wait 1 s, then 2, 4, 8 … up to 60 s, with a little jitter so phones do not retry in step. */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(60_000, 1000 * 2 ** attempt);
  return Math.round(base * (0.8 + random() * 0.4));
}

/** Codes 4000–4099 mean the server said no on purpose (full, banned id, replaced). Never retry those. */
export function isFinalClose(code: number): boolean {
  return code === 1000 || (code >= 4000 && code < 4100);
}

const PING_MS = 30_000;
/** A connection must stay up this long before the retry counter starts over. */
const STABLE_MS = 30_000;

export class OnlineSocket {
  private socket: WebSocketLike | null = null;
  private attempt = 0;
  private failedOpens = 0;
  private openedAt: number | null = null;
  private stopped = false;
  private retryTimer: unknown = null;
  private pingTimer: unknown = null;
  private readonly maxAttempts: number;

  constructor(private readonly options: OnlineSocketOptions) {
    this.maxAttempts = options.maxAttempts ?? 20;
  }

  connect(): void {
    this.stopped = false;
    this.open();
  }

  send(message: unknown): boolean {
    if (!this.socket || this.openedAt === null) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  close(): void {
    this.stopped = true;
    this.clear();
    this.socket?.close(1000);
    this.socket = null;
    this.status('stopped');
  }

  private open(): void {
    this.status('connecting');
    const create = this.options.createSocket ?? ((url: string) => new WebSocket(url) as unknown as WebSocketLike);
    const socket = create(this.options.url);
    this.socket = socket;
    socket.onopen = () => {
      this.openedAt = this.now();
      this.failedOpens = 0;
      this.status('open');
      this.schedulePing();
    };
    socket.onmessage = (event) => {
      // A socket that was closed or replaced can still deliver a last message: ignore it.
      if (this.socket !== socket) return;
      if (event.data === 'pong' || typeof event.data !== 'string') return;
      let message: unknown;
      try { message = JSON.parse(event.data); } catch { return; /* not ours */ }
      try { this.options.onMessage(message); } catch (problem) { console.error('online message failed', problem); }
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      if (this.openedAt === null) this.failedOpens += 1;
      const lasted = this.openedAt === null ? 0 : this.now() - this.openedAt;
      this.openedAt = null;
      this.socket = null;
      this.clear();
      if (this.stopped || isFinalClose(event.code)) { this.stopped = true; this.status('stopped'); return; }
      if (lasted >= STABLE_MS) this.attempt = 0;
      if (this.attempt >= this.maxAttempts || this.failedOpens >= (this.options.maxFailedOpens ?? 3)) { this.stopped = true; this.status('stopped'); return; }
      const delay = reconnectDelay(this.attempt, this.options.random);
      this.attempt += 1;
      this.status('waiting');
      this.retryTimer = this.timer(() => this.open(), delay);
    };
  }

  private schedulePing(): void {
    // Answered by the server's auto-response, which is free and does not wake the room.
    this.pingTimer = this.timer(() => {
      if (!this.socket || this.openedAt === null) return;
      this.socket.send('ping');
      this.schedulePing();
    }, PING_MS);
  }

  private clear(): void {
    const clear = this.options.clearTimer ?? ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>));
    if (this.retryTimer) clear(this.retryTimer);
    if (this.pingTimer) clear(this.pingTimer);
    this.retryTimer = this.pingTimer = null;
  }

  private timer(run: () => void, ms: number): unknown {
    return (this.options.setTimer ?? setTimeout)(run, ms);
  }

  private now(): number { return (this.options.now ?? Date.now)(); }

  private status(status: OnlineStatus): void { this.options.onStatus?.(status); }
}

/** What online.json allows right now. */
export interface OnlineFlags {
  enabled: boolean;
  /** Matches run in the host's browser when they can. False sends every match to the server. */
  direct: boolean;
}

/**
 * Reads the free kill switch. online.json is a static file, so reading it costs nothing.
 * With "enabled": false no phone makes a single request to the server, except with `?online=1`
 * while "testing" is true. Setting both false stops everything.
 */
export async function onlineFlags(fetcher: typeof fetch = fetch, testing = false): Promise<OnlineFlags> {
  try {
    const response = await fetcher('/online.json', { cache: 'no-store' });
    if (!response.ok) return { enabled: false, direct: false };
    const flags = await response.json() as { enabled?: unknown; testing?: unknown; direct?: unknown };
    // "testing" lets `?online=1` in the address in while it is closed to everyone else.
    return { enabled: flags.enabled === true || (testing && flags.testing === true), direct: flags.direct === true };
  } catch {
    return { enabled: false, direct: false };
  }
}
