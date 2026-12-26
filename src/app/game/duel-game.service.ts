import { Injectable, signal } from '@angular/core';
import { DuelAction } from './duel-engine';
import { DuelRules } from './duel-rules';
import { DuelGameState, DuelPlayerId, DuelTile, DuelTechKey, IsletStation } from './duel.models';
import { ResourceKey } from './game.models';

/** Where moves go while an online match is open. */
export interface OnlineLink {
  move(action: DuelAction): void;
  done(discards: number[]): void;
  /** A tile on this phone as the server numbers it (the second duel seat sees a mirrored board). */
  serverTile(row: number, column: number): { row: number; column: number };
  /** The seats that play before you in a round, as this phone names them. */
  seatsAhead(): DuelPlayerId[];
}

/**
 * The rules for a match on this phone, published through Angular signals and saved in
 * localStorage. During an online match the same rules check each move here first, so the
 * person sees at once what works, and the move is then sent to the server, whose answer
 * replaces the board. Nothing online is saved over the match kept on the phone.
 */
@Injectable({ providedIn: 'root' })
export class DuelGameService extends DuelRules {
  /** Set while an online match is shown. */
  private link: OnlineLink | null = null;
  /** The server said no to a move, and why. */
  readonly onlineRefusal = signal<{ text: string } | null>(null);
  /** Ask the app to replay what the others did since you pressed Klar. */
  readonly onlineReplay = signal<{ id: number; before: DuelTile[][]; ahead: DuelPlayerId[] } | null>(null);
  /** An attack on an islet that the server rolled for. */
  readonly onlineDice = signal<{ id: number; roll: number; won: boolean; name: string } | null>(null);
  /** Goes up each time an online match takes over the screen, or gives it back to the match on the phone. */
  readonly matchSwaps = signal(0);
  private boardAtDone: DuelTile[][] | null = null;
  private awaitingMove = false;
  private pendingIslet: { index: number; name: string } | null = null;
  /** Absolute index of the first log line this phone has not replayed yet. */
  private logSeen = 0;
  /** Absolute index just past the newest log line the server has sent. */
  private logEnd = 0;
  /** Whose turn the last server update said it was, to tell the person when it changes. */
  private myTurn: boolean | null = null;

  constructor() {
    super({ cell: signal });
  }

  get isOnline(): boolean { return this.link !== null; }

  enterOnline(link: OnlineLink): void {
    this.link = link;
    this.boardAtDone = null;
    this.awaitingMove = false;
    this.pendingIslet = null;
    this.onlineRefusal.set(null);
    this.logSeen = 0;
    this.logEnd = 0;
    this.myTurn = null;
    this.undoCount.set(0);
  }

  /** Back to the match kept on the phone. */
  leaveOnline(): void {
    if (!this.link) return;
    this.link = null;
    this.state.set(this.reloadSaved());
    this.matchSwaps.update((count) => count + 1);
    this.status.set('Tillbaka på din egen ö.');
  }

  /** Shows the server's board. myTurn decides whether the actions are open. */
  applyOnline(next: DuelGameState, myTurn: boolean): void {
    if (!this.link) return;
    const start = next.logStart ?? 0;
    const end = start + next.cpuLog.length;
    this.logEnd = end;
    if (this.logSeen === 0 && !this.boardAtDone) this.logSeen = end;
    const from = Math.max(0, this.logSeen - start);
    next.cpuLog = next.cpuLog.slice(from);
    next.cpuSpots = (next.cpuSpots ?? []).slice(from);
    next.cpuActors = (next.cpuActors ?? []).slice(from);
    next.cpuShots = (next.cpuShots ?? []).slice(from);
    next.phase = next.winner ? 'ended' : myTurn ? 'player' : 'cpu';

    if (this.awaitingMove) {
      this.awaitingMove = false;
      if (next.lastMove) this.status.set(next.lastMove);
      const islet = this.pendingIslet;
      this.pendingIslet = null;
      if (islet && /Tärningen visade/.test(next.lastMove ?? '')) {
        const won = next.islets[islet.index]?.owner === 'player';
        this.onlineDice.set({ id: Date.now(), roll: won ? 4 : 1, won, name: islet.name });
      }
    }
    const before = this.boardAtDone;
    const turnChanged = this.myTurn !== myTurn;
    // The first board of this online match.
    if (this.myTurn === null) this.matchSwaps.update((count) => count + 1);
    this.myTurn = myTurn;
    if (myTurn && before) {
      this.boardAtDone = null;
      this.state.set(next);
      this.status.set(next.winner ? this.status() : 'Din tur. Välj ett kort eller en handling.');
      this.onlineReplay.set({ id: Date.now(), before, ahead: this.link.seatsAhead() });
      return;
    }
    if (turnChanged && !next.winner && !before) this.status.set(myTurn ? 'Din tur. Välj ett kort eller en handling.' : 'Väntar på din tur.');
    this.state.set(next);
  }

  /** Online, a refused move puts the server's board back as it was. */
  onlineRefused(text: string): void {
    this.awaitingMove = false;
    this.pendingIslet = null;
    this.status.set(text);
    if (text) this.onlineRefusal.set({ text });
  }

  override buildAt(row: number, column: number, cardIndex: number): boolean {
    if (!this.link) return super.buildAt(row, column, cardIndex);
    return this.send(super.buildAt(row, column, cardIndex), { type: 'build', ...this.link.serverTile(row, column), card: cardIndex });
  }

  override upgradeAt(row: number, column: number): boolean {
    if (!this.link) return super.upgradeAt(row, column);
    return this.send(super.upgradeAt(row, column), { type: 'upgrade', ...this.link.serverTile(row, column) });
  }

  override repairAt(row: number, column: number): boolean {
    if (!this.link) return super.repairAt(row, column);
    return this.send(super.repairAt(row, column), { type: 'repair', ...this.link.serverTile(row, column) });
  }

  override demolishAt(row: number, column: number): void {
    if (!this.link) return super.demolishAt(row, column);
    const before = this.state();
    super.demolishAt(row, column);
    this.send(this.state() !== before, { type: 'demolish', ...this.link.serverTile(row, column) });
  }

  override fireLaser(row: number, column: number): boolean {
    if (!this.link) return super.fireLaser(row, column);
    return this.send(super.fireLaser(row, column), { type: 'laser', ...this.link.serverTile(row, column) });
  }

  override launchBomb(row: number, column: number): boolean {
    if (!this.link) return super.launchBomb(row, column);
    return this.send(super.launchBomb(row, column), { type: 'bomb', ...this.link.serverTile(row, column) });
  }

  override releaseFog(row: number, column: number): boolean {
    if (!this.link) return super.releaseFog(row, column);
    return this.send(super.releaseFog(row, column), { type: 'fog', ...this.link.serverTile(row, column) });
  }

  override mountNet(row: number, column: number): boolean {
    if (!this.link) return super.mountNet(row, column);
    return this.send(super.mountNet(row, column), { type: 'net', ...this.link.serverTile(row, column) });
  }

  override unlockTech(key: DuelTechKey): boolean {
    if (!this.link) return super.unlockTech(key);
    return this.send(super.unlockTech(key), { type: 'research', tech: key });
  }

  override deliverContract(): boolean {
    if (!this.link) return super.deliverContract();
    return this.send(super.deliverContract(), { type: 'contract' });
  }

  override fulfillShip(id: number): void {
    if (!this.link) return super.fulfillShip(id);
    const before = this.state();
    super.fulfillShip(id);
    this.send(this.state() !== before, { type: 'ship', id });
  }

  override buyGoods(key: ResourceKey): boolean {
    if (!this.link) return super.buyGoods(key);
    return this.send(super.buyGoods(key), { type: 'buy', goods: key });
  }

  override buildStation(index: number, station: IsletStation): boolean {
    if (!this.link) return super.buildStation(index, station);
    return this.send(super.buildStation(index, station), { type: 'station', index, station });
  }

  /** Online the server rolls the die; the result comes back with its answer. */
  override claimIslet(index: number): { roll: number | null; won: boolean } | false {
    if (!this.link) return super.claimIslet(index);
    const state = this.state();
    if (state.phase !== 'player') return false;
    const blocker = this.isletBlocker(index, 'player', state);
    if (blocker) { this.status.set(blocker); return false; }
    this.pendingIslet = { index, name: state.islets[index]?.name ?? '' };
    this.status.set('Tärningen kastas…');
    this.send(true, { type: 'islet', index });
    return false;
  }

  override endTurn(discardIndices: number[] = []): boolean {
    if (!this.link) return super.endTurn(discardIndices);
    const state = this.state();
    if (state.phase !== 'player' || state.winner) return false;
    this.boardAtDone = state.grid;
    // The local log is trimmed to what is new, so count from the server's own end of the log.
    this.logSeen = this.logEnd;
    this.link.done(discardIndices.slice(0, 2));
    this.state.set({ ...state, phase: 'cpu' });
    this.status.set('Klar. De andra spelar sina turer.');
    return false;
  }

  override undo(): boolean {
    return this.link ? false : super.undo();
  }

  override startNewMatch(...args: Parameters<DuelRules['startNewMatch']>): void {
    if (this.link) this.leaveOnline();
    super.startNewMatch(...args);
  }

  /** Online moves are kept on the server, never over the phone's own match. */
  protected override persist(): void {
    if (!this.link) super.persist();
  }

  private send(ok: boolean, action: DuelAction): boolean {
    if (ok && this.link) {
      this.awaitingMove = true;
      this.undoCount.set(0);
      this.link.move(action);
    }
    return ok;
  }
}
