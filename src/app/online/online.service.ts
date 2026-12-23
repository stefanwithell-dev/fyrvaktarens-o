import { Injectable, computed, inject, signal } from '@angular/core';
import { DuelGameService } from '../game/duel-game.service';
import { DuelView } from '../game/duel-engine';
import { OnlineSocket, OnlineStatus, onlineEnabled } from './online-socket';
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

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
}
function forget(key: string): void {
  try { localStorage.removeItem(key); } catch { /* private mode */ }
}

/**
 * The phone's side of online play: the lobby (who is online, invites) and the room of the
 * match you sit in. It only connects while the online screen or an online match is open, and
 * every connection backs off and gives up, since each one counts against the shared quota.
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
  readonly playerId: string;
  /** Others online, without you. */
  readonly others = computed(() => this.players().filter((player) => player.id !== this.playerId));
  readonly isHost = computed(() => this.room()?.you === 0);
  readonly inMatch = computed(() => { const room = this.room(); return !!room && room.phase !== 'lobby'; });

  private lobby: OnlineSocket | null = null;
  private roomSocket: OnlineSocket | null = null;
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
  }

  /** Reads the free kill switch, then joins the lobby. `?online=1` opens it while online.json allows testing. */
  async open(): Promise<void> {
    if (this.available() === null) {
      const forced = typeof location !== 'undefined' && new URLSearchParams(location.search).get('online') === '1';
      this.available.set(await onlineEnabled(fetch, forced));
    }
    if (!this.available() || this.lobby || !this.name()) return;
    this.lobby = new OnlineSocket({
      url: this.url('/api/lobby'),
      onMessage: (message) => this.onLobby(message as Record<string, unknown>),
      onStatus: (status) => {
        this.lobbyStatus.set(status);
        if (status === 'open') {
          this.lobby?.send({ t: 'hello', id: this.playerId, name: this.name() });
          if (this.room()) this.lobby?.send({ t: 'status', room: this.room()!.code });
        }
        if (status === 'stopped') this.lobby = null;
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
    if (!code || this.room() || this.roomSocket) return;
    if (this.available() === null) {
      const forced = typeof location !== 'undefined' && new URLSearchParams(location.search).get('online') === '1';
      this.available.set(await onlineEnabled(fetch, forced));
    }
    if (!this.available() || !this.name()) { forget(ROOM_KEY); return; }
    this.resuming = true;
    this.joinRoom(code, true);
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
    if (!this.lobby?.send({ t: 'create-room', seats })) this.notice.set('Inte ansluten än. Försök igen om en stund.');
  }

  joinRoom(raw: string, quiet = false): void {
    const code = raw.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{4}$/.test(code)) { this.notice.set('Koden är fyra tecken, till exempel K7QX.'); return; }
    this.leaveRoom();
    this.notice.set('');
    this.invites.update((list) => list.filter((invite) => invite.code !== code));
    this.roomSocket = new OnlineSocket({
      url: this.url(`/api/room/${code}?id=${encodeURIComponent(this.playerId)}&name=${encodeURIComponent(this.name())}`),
      onMessage: (message) => this.onRoom(message as Record<string, unknown>),
      onStatus: (status) => {
        if (status !== 'stopped') return;
        this.resuming = false;
        if (!this.room()) {
          forget(ROOM_KEY);
          if (!quiet) this.notice.set('Kunde inte gå med. Kontrollera koden, eller så är partiet fullt.');
        }
        this.roomSocket = null;
      },
    });
    this.roomSocket.connect();
    this.lobby?.send({ t: 'status', room: code });
  }

  leaveRoom(): void {
    this.roomSocket?.close();
    this.roomSocket = null;
    this.room.set(null);
    forget(ROOM_KEY);
    this.map = null;
    this.game.leaveOnline();
    this.lobby?.send({ t: 'status', room: null });
  }

  setSeat(index: number, kind: 'open' | 'cpu'): void { this.roomSocket?.send({ t: 'seat', index, kind }); }
  start(): void { this.roomSocket?.send({ t: 'start' }); }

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
      case 'room-created': this.joinRoom(String(message['code'])); break;
      case 'room-refused':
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
    const { game, ...info } = message as unknown as RoomInfo & { game: DuelView | null };
    if (this.resuming) {
      this.resuming = false;
      if (info.phase === 'ended') { this.leaveRoom(); return; }
    }
    this.room.set(info);
    if (info.phase === 'ended') forget(ROOM_KEY);
    else write(ROOM_KEY, info.code);
    if (!game) return;
    if (!this.game.isOnline) {
      this.map = seatMap(game.duel.seats, info.you, game.duel.layout);
      this.width = game.duel.grid[0]?.length ?? 10;
      this.game.enterOnline({
        move: (action) => this.roomSocket?.send({ t: 'move', action }),
        done: (discards) => this.roomSocket?.send({ t: 'done', discards }),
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
