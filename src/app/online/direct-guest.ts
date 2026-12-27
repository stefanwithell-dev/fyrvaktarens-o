import { DirectLink, directSupported } from './direct-link';
import type { DirectSignal } from './direct-host';

export type GuestStatus = 'connecting' | 'open' | 'lost';

export interface DirectGuestOptions {
  /** Sends to whoever hosts the code. False when the lobby is not connected. */
  signal: (data: DirectSignal) => boolean;
  onMessage: (message: object) => void;
  onStatus: (status: GuestStatus) => void;
  /** Nobody hosts this code. Only before the first connection. */
  onAbsent: () => void;
  /** Both phones are there, but no direct way between them was found. Only before the first connection. */
  onBlocked: () => void;
  /** It is over: refused, or the host never came back. */
  onGone: (text: string) => void;
  /** Going back into a match from before: the host may be away for a moment, so keep trying. */
  returning: boolean;
}

/** From the offer until the host answers. */
const ANSWER_MS = 10_000;
/** From the answer until the connection is up. It takes a second when there is a way at all. */
const CONNECT_MS = 7000;
/** Waits between tries, and the last one over and over. */
const WAITS = [1000, 2000, 4000, 8000, 15_000];
/** How long to look for a host that went away in the middle of the match. */
const PATIENCE_MS = 10 * 60_000;
/** The same, when this phone has just been started and has not seen the match yet. */
const RETURN_PATIENCE_MS = 60_000;

/** A guest's connection to the browser that runs the match. Finds its way back when it breaks. */
export class DirectGuest {
  private link: DirectLink | null = null;
  private number = 0;
  private tries = 0;
  private everOpen = false;
  private lostAt = Date.now();
  private over = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly options: DirectGuestOptions) {}

  connect(): void { void this.attempt(); }

  send(message: object): boolean { return this.link?.send(message) ?? false; }

  close(): void {
    this.over = true;
    clearTimeout(this.timer);
    this.link?.close();
    this.link = null;
  }

  /** What the lobby brought from the host. */
  signalled(signal: DirectSignal): void {
    if (this.over) return;
    if (signal.k === 'refused' && signal.n === this.number) { this.finish(signal.text); return; }
    if (signal.k !== 'answer' || signal.n !== this.number || !this.link) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.failed(), CONNECT_MS);
    this.link.accept(signal.sdp).catch(() => this.failed());
  }

  /** The lobby knows nobody with this code. */
  absent(): void {
    if (this.over) return;
    if (this.everOpen || this.options.returning) this.retry();
    else { this.close(); this.options.onAbsent(); }
  }

  private async attempt(): Promise<void> {
    this.options.onStatus('connecting');
    this.link?.close();
    this.link = null;
    const number = ++this.number;
    if (!directSupported()) { this.close(); this.options.onBlocked(); return; }
    const link = new DirectLink({
      onOpen: () => {
        clearTimeout(this.timer);
        this.everOpen = true;
        this.tries = 0;
        this.options.onStatus('open');
      },
      onMessage: (message) => {
        const { t, text } = message as { t?: string; text?: string };
        if (t === 'closed') this.finish(text ?? '');
        else this.options.onMessage(message as object);
      },
      onLost: () => { if (this.link === link) this.failed(); },
    });
    this.link = link;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.failed(), ANSWER_MS);
    try {
      const sdp = await link.offer();
      if (this.over || number !== this.number) return;
      if (!this.options.signal({ k: 'offer', n: number, sdp })) this.retry();
    } catch (problem) {
      console.error('direct offer failed', problem);
      this.failed();
    }
  }

  private failed(): void {
    if (this.over) return;
    if (this.everOpen || this.options.returning) { this.retry(); return; }
    this.close();
    this.options.onBlocked();
  }

  private retry(): void {
    clearTimeout(this.timer);
    if (this.tries === 0) this.lostAt = Date.now();
    this.link?.close();
    this.link = null;
    if (Date.now() - this.lostAt > (this.everOpen ? PATIENCE_MS : RETURN_PATIENCE_MS)) { this.finish('Värden kom inte tillbaka.'); return; }
    this.options.onStatus('lost');
    this.timer = setTimeout(() => void this.attempt(), WAITS[Math.min(this.tries, WAITS.length - 1)]);
    this.tries += 1;
  }

  private finish(text: string): void {
    this.close();
    this.options.onGone(text);
  }
}
