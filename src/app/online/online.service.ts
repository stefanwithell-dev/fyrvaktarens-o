import { Injectable, computed, inject, signal } from '@angular/core';
import { DuelGameService } from '../game/duel-game.service';
import { DuelView } from '../game/duel-engine';
import { DirectGuest } from './direct-guest';
import { DirectHost, type DirectSignal } from './direct-host';
import { directSupported } from './direct-link';
import { OnlineSocket, OnlineStatus, onlineFlags } from './online-socket';
import { newRoomCode, ROOM_CODE, type RoomRecord } from './room-core';
import { SeatMap, seatMap, seatsAhead, toLocalState, toServerTile } from './seat-view';

export interface OnlinePlayer { id: string; name: string; inGame: boolean }
export interface OnlineInvite { from: OnlinePlayer; code: string }
export interface RoomSeat { kind: 'host' | 'open' | 'human' | 'cpu'; name: string; connected: boolean }
export interface RoomInfo {
  code: string;
  phase: 'lobby' | 'playing' | 'ended';
  round: number;
  turn: number;
  turnDeadline: number | null;
  winner: number | null;
  endReason: string | null;
  you: number;
  seats: RoomSeat[];
}

const ID_KEY = 'fyrvaktarens_o_online_id';
const NAME_KEY = 'fyrvaktarens_o_online_name';
/** The match this phone sits in, so it can go back in if the app is closed or reloaded. */
const ROOM_KEY = 'fyrvaktarens_o_online_room';
/** 'host' or 'guest' when that match runs in the host's browser. Missing when it runs on the server. */
const DIRECT_KEY = 'fyrvaktarens_o_online_direct';
/** The match this browser runs. */
const HOST_KEY = 'fyrvaktarens_o_online_host';
/** A lobby connection that gave up is tried again this often while a direct match may need it. */
const LOBBY_RETRY_MS = 60_000;
/** How long the old room waits for the guests to hear that the match moved to the server. */
const MOVE_MS = 4000;
/** How long a guest who could not get through waits for the host to move the match. */
const MOVE_WAIT_MS = 20_000;

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
}
function forget(key: string): void {
  try { localStorage.removeItem(key); } catch { /* private mode */ }
}

function savedMatch(): RoomRecord | null {
  try { return JSON.parse(read(HOST_KEY) ?? 'null') as RoomRecord | null; } catch { return null; }
}

/**
 * The phone's side of online play: the lobby (who is online, invites) and the room of the
 * match you sit in. It only connects while the online screen or an online match is open, and
 * every connection backs off and gives up, since each one counts against the shared quota.
 *
 * A match runs in the host's browser, and the others connect straight to it. If a guest cannot
 * get through, the whole room moves to the server before the match starts.
 */
@Injectable({ providedIn: 'root' })
export class OnlineService {
  private readonly game = inject(DuelGameService);

  /** null until online.json has been read. */
  readonly available = signal<boolean | null>(null);
  readonly lobbyStatus = signal<OnlineStatus>('stopped');
  readonly name = signal(read(NAME_KEY) ?? '');
  readonly players = signal<OnlinePlayer[]>([]);
  readonly invites = signal<OnlineInvite[]>([]);
  readonly room = signal<RoomInfo | null>(null);
  readonly notice = signal('');
  /** On the way into a match, which can take some seconds when it has to move to the server. */
  readonly joining = signal(false);
  readonly playerId: string;
  /** Others online, without you. */
  readonly others = computed(() => this.players().filter((player) => player.id !== this.playerId));
  readonly isHost = computed(() => this.room()?.you === 0);
  /** True when this browser runs the match, which then ends if it leaves. */
  readonly hosting = signal(false);
  /** True while the connection to the host's browser is broken. */
  readonly hostLost = signal(false);
  readonly inMatch = computed(() => { const room = this.room(); return !!room && room.phase !== 'lobby'; });

  private lobby: OnlineSocket | null = null;
  private roomSocket: OnlineSocket | null = null;
  private host: DirectHost | null = null;
  private guest: DirectGuest | null = null;
  private direct = false;
  /** A code this phone could not reach directly. It waits for the host to move the match to the server. */
  private blocked: string | null = null;
  /** The match is on its way from this browser to the server: who comes along, and which seats the host gave to computers. */
  private moving: { host: DirectHost; guests: Set<string>; computers: number[] } | null = null;
  private awake: WakeLockSentinel | null = null;
  private lobbyTimer?: ReturnType<typeof setTimeout>;
  private map: SeatMap | null = null;
  private width = 10;
  /** True while going back into a saved match, which is dropped quietly if it has ended. */
  private resuming = false;

  constructor() {
    let id = read(ID_KEY);
    if (!id || !/^[A-Za-z0-9_-]{8,40}$/.test(id)) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join('');
      write(ID_KEY, id);
    }
    this.playerId = id;
    // The browser lets the screen lock go when the page is hidden.
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void this.stayAwake(); });
  }

  private async readFlags(): Promise<void> {
    if (this.available() !== null) return;
    const forced = typeof location !== 'undefined' && new URLSearchParams(location.search).get('online') === '1';
    const flags = await onlineFlags(fetch, forced);
    this.direct = flags.direct;
    this.available.set(flags.enabled);
  }

  /** Reads the free kill switch, then joins the lobby. `?online=1` opens it while online.json allows testing. */
  async open(): Promise<void> {
    await this.readFlags();
    if (!this.available() || this.lobby || !this.name()) return;
    this.lobby = new OnlineSocket({
      url: this.url('/api/lobby'),
      onMessage: (message) => this.onLobby(message as Record<string, unknown>),
      onStatus: (status) => {
        this.lobbyStatus.set(status);
        if (status === 'open') {
          this.lobby?.send({ t: 'hello', id: this.playerId, name: this.name() });
          if (this.room()) this.lobby?.send({ t: 'status', room: this.room()!.code });
          if (this.host) this.lobby?.send({ t: 'host', code: this.host.code });
        }
        if (status === 'stopped') {
          this.lobby = null;
          // The lobby is how a guest who lost the connection finds the way back.
          clearTimeout(this.lobbyTimer);
          if (this.host || this.guest) this.lobbyTimer = setTimeout(() => { if (this.host || this.guest) void this.open(); }, LOBBY_RETRY_MS);
        }
      },
    });
    this.lobby.connect();
  }

  /**
   * At app start: goes back into the match the phone sat in before it was closed or reloaded.
   * Only one connection, and none at all when no match was saved.
   */
  async resumeSaved(): Promise<void> {
    const code = read(ROOM_KEY);
    if (!code || this.room() || this.roomSocket || this.host || this.guest) return;
    await this.readFlags();
    if (!this.available() || !this.name()) { forget(ROOM_KEY); return; }
    const role = read(DIRECT_KEY);
    if (role === 'host') {
      const record = savedMatch();
      if (!record || record.code !== code) { this.forgetRoom(); return; }
      this.startHost((options) => new DirectHost(record, options));
    } else if (role === 'guest') {
      this.joinDirect(code, true);
    } else {
      this.resuming = true;
      this.joinServer(code, true);
    }
  }

  setName(raw: string): void {
    const name = raw.trim().slice(0, 20);
    this.name.set(name);
    write(NAME_KEY, name);
    if (this.lobby) this.lobby.send({ t: 'hello', id: this.playerId, name });
    else void this.open();
  }

  /** Leaves the lobby, for when the online screen closes outside a match. */
  closeLobby(): void {
    if (this.room()) return;
    this.lobby?.close();
    this.lobby = null;
    this.players.set([]);
  }

  createRoom(seats: number): void {
    this.notice.set('');
    if (this.direct && directSupported() && this.lobbyStatus() === 'open') {
      this.startHost((options) => DirectHost.create(newRoomCode(), seats, this.playerId, this.name(), options));
      return;
    }
    if (!this.lobby?.send({ t: 'create-room', seats })) this.notice.set('Inte ansluten än. Försök igen om en stund.');
  }

  joinRoom(raw: string): void {
    const code = raw.trim().toUpperCase();
    if (!ROOM_CODE.test(code)) { this.notice.set('Koden är fyra tecken, till exempel K7QX.'); return; }
    this.leaveRoom();
    this.notice.set('');
    this.invites.update((list) => list.filter((invite) => invite.code !== code));
    this.joining.set(true);
    if (this.direct) this.joinDirect(code, false);
    else this.joinServer(code);
  }

  /** Goes into a match that runs on the server. */
  private joinServer(code: string, quiet = false): void {
    this.roomSocket = new OnlineSocket({
      url: this.url(`/api/room/${code}?id=${encodeURIComponent(this.playerId)}&name=${encodeURIComponent(this.name())}`),
      onMessage: (message) => this.onRoom(message as Record<string, unknown>),
      onStatus: (status) => {
        if (status !== 'stopped') return;
        this.resuming = false;
        this.joining.set(false);
        if (!this.room()) {
          this.forgetRoom();
          if (!quiet) this.notice.set('Kunde inte gå med. Kontrollera koden, eller så är partiet fullt.');
        }
        this.roomSocket = null;
      },
    });
    this.roomSocket.connect();
    this.lobby?.send({ t: 'status', room: code });
  }

  /** Goes into a match that runs in the host's browser, or on the server when nobody hosts the code. */
  private joinDirect(code: string, returning: boolean): void {
    if (!returning) this.notice.set('Ansluter till värden…');
    const current = () => this.guest === guest;
    const guest: DirectGuest = new DirectGuest({
      returning,
      signal: (data) => this.lobby?.send({ t: 'signal', code, data }) ?? false,
      onMessage: (message) => { if (current()) this.onRoom(message as Record<string, unknown>); },
      onStatus: (status) => {
        if (!current()) return;
        if (status === 'open') { this.hostLost.set(false); this.notice.set(''); }
        if (status === 'lost') this.hostLost.set(true);
      },
      onAbsent: () => {
        if (!current()) return;
        this.guest = null;
        this.notice.set('');
        this.joinServer(code);
      },
      onBlocked: () => {
        if (!current()) return;
        this.guest = null;
        this.blocked = code;
        this.notice.set('Telefonerna når inte varandra direkt. Partiet flyttas till servern…');
        this.lobby?.send({ t: 'signal', code, data: { k: 'blocked' } satisfies DirectSignal });
        setTimeout(() => {
          if (this.blocked !== code) return;
          this.blocked = null;
          this.joining.set(false);
          this.notice.set('Värden svarar inte. Be värden öppna spelet, och försök igen.');
        }, MOVE_WAIT_MS);
      },
      onGone: (text) => {
        if (!current()) return;
        this.leaveRoom();
        if (!returning) this.notice.set(text);
      },
    });
    this.guest = guest;
    void this.open();
    guest.connect();
  }

  /** Runs a match in this browser. */
  private startHost(create: (options: ConstructorParameters<typeof DirectHost>[1]) => DirectHost): void {
    this.leaveRoom();
    const current = () => this.host === host;
    const host: DirectHost = create({
      onMessage: (message) => { if (current()) this.onRoom(message as Record<string, unknown>); },
      signal: (to, data) => this.signalTo(to, host.code, data),
      store: (record) => {
        if (!current()) return;
        if (record) write(HOST_KEY, JSON.stringify(record));
        else forget(HOST_KEY);
      },
    });
    this.host = host;
    this.hosting.set(true);
    void host.start();
    this.lobby?.send({ t: 'status', room: host.code });
    if (!this.lobby?.send({ t: 'host', code: host.code })) void this.open();
    void this.stayAwake();
  }

  private signalTo(to: string, code: string, data: DirectSignal): void { this.lobby?.send({ t: 'signal', to, code, data }); }

  private onSignal(from: { id: string; name: string }, code: string, data: DirectSignal): void {
    if (data?.k === 'offer') {
      if (this.host?.code === code) void this.host.offered(from, data);
    } else if (data?.k === 'blocked') {
      this.moveToServer(from.id, code);
    } else if (data?.k === 'moved') {
      // Only from the match this phone sits in or is trying to reach.
      if (this.blocked !== code && !(this.guest && read(ROOM_KEY) === code)) return;
      if (!ROOM_CODE.test(data.code)) return;
      this.leaveRoom();
      this.notice.set('');
      this.joining.set(true);
      this.joinServer(data.code);
    } else if (data?.k === 'refused' && this.blocked === code) {
      this.blocked = null;
      this.joining.set(false);
      this.notice.set(data.text);
    } else {
      this.guest?.signalled(data);
    }
  }

  /** A guest cannot reach this browser, so the server takes the room, if the match has not started. */
  private moveToServer(guestId: string, code: string): void {
    if (this.moving?.host.code === code) { this.moving.guests.add(guestId); return; }
    const host = this.host;
    if (!host || host.code !== code) return;
    if (host.phase !== 'lobby') { this.signalTo(guestId, code, { k: 'refused', n: 0, text: 'Partiet har redan börjat.' }); return; }
    const people = host.seats.slice(1).flatMap((seat) => (seat.kind === 'human' && seat.playerId ? [seat.playerId] : []));
    const computers = host.seats.flatMap((seat, index) => (seat.kind === 'cpu' ? [index] : []));
    this.moving = { host, guests: new Set([guestId, ...people]), computers };
    this.notice.set('En spelare når inte din telefon direkt. Partiet flyttas till servern…');
    this.lobby?.send({ t: 'create-room', seats: host.seats.length });
  }

  /** The server has no room to give, so the match stays here without the guest who could not get in. */
  private moveRefused(text: string): void {
    const { host, guests } = this.moving!;
    this.moving = null;
    this.notice.set(text);
    const seated = new Set(host.seats.map((seat) => seat.playerId));
    for (const id of guests) if (!seated.has(id)) this.signalTo(id, host.code, { k: 'refused', n: 0, text: `Det gick inte att ansluta direkt. ${text}` });
  }

  /** The host sits in the new room: set the same seats there and bring everyone over. */
  private finishMove(): void {
    const { host, guests, computers } = this.moving!;
    this.moving = null;
    for (const index of computers) this.setSeat(index, 'cpu');
    for (const id of guests) this.signalTo(id, host.code, { k: 'moved', code: this.room()!.code });
    this.notice.set('');
    setTimeout(() => host.detach(), MOVE_MS);
  }

  /** The screen of the phone that runs the match must stay on, or the others lose it. */
  private async stayAwake(): Promise<void> {
    if (!this.host || this.awake || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    try {
      this.awake = await navigator.wakeLock.request('screen');
      this.awake.addEventListener('release', () => { this.awake = null; });
      if (!this.host) void this.awake?.release();
    } catch { /* low battery, or the page is not showing */ }
  }

  private forgetRoom(): void { for (const key of [ROOM_KEY, DIRECT_KEY, HOST_KEY]) forget(key); }

  leaveRoom(): void {
    const { host, guest, roomSocket } = this;
    this.host = this.guest = this.roomSocket = null;
    this.moving = this.blocked = null;
    if (host) {
      this.lobby?.send({ t: 'host', code: null });
      void host.stop();
    }
    guest?.close();
    roomSocket?.close();
    void this.awake?.release();
    this.hosting.set(false);
    this.hostLost.set(false);
    this.joining.set(false);
    this.room.set(null);
    this.forgetRoom();
    this.map = null;
    this.game.leaveOnline();
    this.lobby?.send({ t: 'status', room: null });
  }

  setSeat(index: number, kind: 'open' | 'cpu'): void { this.send({ t: 'seat', index, kind }); }
  start(): void { this.send({ t: 'start' }); }

  private send(message: object): void {
    if (this.host) this.host.receive(message);
    else (this.guest ?? this.roomSocket)?.send(message);
  }

  invite(player: OnlinePlayer): void {
    const room = this.room();
    if (!room) return;
    if (!room.seats.some((seat) => seat.kind === 'open')) this.setSeat(room.seats.findIndex((seat, index) => index > 0 && seat.kind === 'cpu'), 'open');
    this.lobby?.send({ t: 'invite', to: player.id, code: room.code });
    this.notice.set(`Inbjudan skickad till ${player.name}.`);
  }

  decline(invite: OnlineInvite): void {
    this.lobby?.send({ t: 'decline', to: invite.from.id, code: invite.code });
    this.invites.update((list) => list.filter((item) => item !== invite));
  }

  private onLobby(message: Record<string, unknown>): void {
    switch (message['t']) {
      case 'presence': this.players.set(message['players'] as OnlinePlayer[]); break;
      case 'invite': {
        const invite = { from: message['from'] as OnlinePlayer, code: String(message['code']) };
        this.invites.update((list) => [...list.filter((item) => item.code !== invite.code), invite]);
        break;
      }
      case 'decline': this.notice.set(`${(message['from'] as OnlinePlayer).name} tackade nej.`); break;
      case 'room-created': {
        const { moving } = this;
        if (moving) {
          // Without leaveRoom: the guests stay in the old room until the new one is ready.
          this.lobby?.send({ t: 'host', code: null });
          this.host = null;
          this.hosting.set(false);
          this.room.set(null);
          void this.awake?.release();
          this.forgetRoom();
        }
        this.joinServer(String(message['code']));
        break;
      }
      case 'signal': this.onSignal(message['from'] as { id: string; name: string }, String(message['code']), message['data'] as DirectSignal); break;
      case 'no-host': {
        const code = String(message['code']);
        if (this.blocked === code) { this.blocked = null; this.joinServer(code); } else this.guest?.absent();
        break;
      }
      case 'host-refused': if (this.host) { this.leaveRoom(); this.notice.set('Kunde inte skapa partiet. Försök igen.'); } break;
      case 'host-replaced': {
        const host = this.host;
        if (!host) break;
        // The other tab keeps the saved match, so this one only steps back.
        this.host = null;
        host.detach();
        this.hosting.set(false);
        this.room.set(null);
        this.map = null;
        this.game.leaveOnline();
        this.notice.set('Partiet fortsätter i en annan flik.');
        break;
      }
      case 'room-refused':
        if (this.moving) { this.moveRefused(String(message['text'] ?? '')); break; }
        this.notice.set(String(message['text'] ?? ''));
        break;
      case 'error': this.notice.set(String(message['text'] ?? '')); break;
    }
  }

  private onRoom(message: Record<string, unknown>): void {
    if (message['t'] === 'error') {
      const text = String(message['text'] ?? '');
      if (this.game.isOnline) this.game.onlineRefused(text);
      this.notice.set(text);
      return;
    }
    if (message['t'] !== 'room') return;
    const { game, now, ...info } = message as unknown as RoomInfo & { game: DuelView | null; now?: number };
    if (now && info.turnDeadline) info.turnDeadline += Date.now() - now;
    if (this.resuming) {
      this.resuming = false;
      if (info.phase === 'ended') { this.leaveRoom(); return; }
    }
    this.joining.set(false);
    this.room.set(info);
    if (this.moving && !this.host) this.finishMove();
    if (info.phase === 'ended') {
      this.forgetRoom();
      // Nothing more will come, and the host may leave at any time.
      this.guest?.close();
      this.guest = null;
      this.hostLost.set(false);
    } else {
      write(ROOM_KEY, info.code);
      if (this.host || this.guest) write(DIRECT_KEY, this.host ? 'host' : 'guest');
      else forget(DIRECT_KEY);
    }
    if (!game) return;
    if (!this.game.isOnline) {
      this.map = seatMap(game.duel.seats, info.you, game.duel.layout);
      this.width = game.duel.grid[0]?.length ?? 10;
      this.game.enterOnline({
        move: (action) => this.send({ t: 'move', action }),
        done: (discards) => this.send({ t: 'done', discards }),
        serverTile: (row, column) => toServerTile(row, column, this.map!, this.width),
        seatsAhead: () => seatsAhead(this.map!),
      });
    }
    // Computer seats keep their usual names (CPU 1, CPU 2 …), so they can be told apart.
    const local = toLocalState(game.duel, this.map!, info.seats.map((seat) => (seat.kind === 'cpu' ? '' : seat.name)));
    this.game.applyOnline(local, info.phase === 'playing' && info.turn === info.you);
  }

  private url(path: string): string {
    const secure = location.protocol === 'https:';
    return `${secure ? 'wss' : 'ws'}://${location.host}${path}`;
  }
}
