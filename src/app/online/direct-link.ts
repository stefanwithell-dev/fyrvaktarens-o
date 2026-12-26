/**
 * A connection straight between two phones (WebRTC). The lobby only carries the two descriptions
 * that let them find each other; after that nothing passes through the server.
 */

/** Tells a phone its own address on the internet. Free, and sees nothing of the match. */
const ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
/** How long to look for addresses before sending what was found. */
const GATHER_MS = 2500;
/** Every browser takes messages of this size. A whole island is bigger, so it goes in pieces. */
const PIECE = 16_000;
/** A connection that has gone quiet this long is lost, even if the browser still has hope. */
const QUIET_MS = 8000;

export const directSupported = (): boolean => typeof RTCPeerConnection !== 'undefined';

export interface DirectEvents {
  onOpen: () => void;
  onMessage: (message: unknown) => void;
  /** Called once, when the connection is gone or never came up. Not after close(). */
  onLost: () => void;
}

/** Cuts a message into pieces. The first character says whether more follows. */
export function toPieces(text: string, size = PIECE): string[] {
  const pieces: string[] = [];
  for (let at = 0; at < text.length || at === 0; at += size) pieces.push((at + size < text.length ? '+' : '.') + text.slice(at, at + size));
  return pieces;
}

export class DirectLink {
  private readonly connection = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  private channel: RTCDataChannel | null = null;
  private pieces = '';
  private over = false;
  private quiet?: ReturnType<typeof setTimeout>;

  constructor(private readonly events: DirectEvents) {
    this.connection.onconnectionstatechange = () => {
      clearTimeout(this.quiet);
      const state = this.connection.connectionState;
      if (state === 'failed' || state === 'closed') this.lost();
      else if (state === 'disconnected') this.quiet = setTimeout(() => this.lost(), QUIET_MS);
    };
    this.connection.ondatachannel = (event) => this.use(event.channel);
  }

  /** The guest's side: what to send to the host. */
  async offer(): Promise<string> {
    this.use(this.connection.createDataChannel('match'));
    await this.connection.setLocalDescription(await this.connection.createOffer());
    return this.description();
  }

  /** The host's side: takes the guest's description and gives back its own. */
  async answer(offer: string): Promise<string> {
    await this.connection.setRemoteDescription({ type: 'offer', sdp: offer });
    await this.connection.setLocalDescription(await this.connection.createAnswer());
    return this.description();
  }

  async accept(answer: string): Promise<void> { await this.connection.setRemoteDescription({ type: 'answer', sdp: answer }); }

  send(message: object): boolean {
    if (this.over || this.channel?.readyState !== 'open') return false;
    try { for (const piece of toPieces(JSON.stringify(message))) this.channel.send(piece); } catch { return false; }
    return true;
  }

  /** Closes after what was already sent has arrived. */
  close(): void {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.quiet);
    this.channel?.close();
    setTimeout(() => this.connection.close(), 1000);
  }

  private use(channel: RTCDataChannel): void {
    this.channel = channel;
    channel.onopen = () => { if (!this.over) this.events.onOpen(); };
    channel.onclose = () => this.lost();
    channel.onmessage = (event) => {
      if (this.over || typeof event.data !== 'string') return;
      this.pieces += event.data.slice(1);
      if (event.data[0] === '+') return;
      const text = this.pieces;
      this.pieces = '';
      let message: unknown;
      try { message = JSON.parse(text); } catch { return; /* not ours */ }
      try { this.events.onMessage(message); } catch (problem) { console.error('online message failed', problem); }
    };
  }

  private lost(): void {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.quiet);
    this.connection.close();
    this.events.onLost();
  }

  /** The description with the addresses found, sent in one go so that the lobby has little to carry. */
  private async description(): Promise<string> {
    if (this.connection.iceGatheringState !== 'complete') {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, GATHER_MS);
        this.connection.addEventListener('icegatheringstatechange', () => {
          if (this.connection.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); }
        });
      });
    }
    return this.connection.localDescription!.sdp;
  }
}
