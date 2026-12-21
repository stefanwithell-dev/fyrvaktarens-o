import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { OnlineService } from './online.service';

/** Whose turn it is in an online match, how long is left, and who is connected. */
@Component({
  selector: 'app-online-bar',
  template: `
    @if (online.room(); as room) {
      <div class="online-bar" [class.my-turn]="mine()" role="status" aria-live="polite">
        <span class="bar-text">{{ text() }}</span>
        <span class="chips">
          @for (seat of room.seats; track $index) {
            <span class="chip" [class.active]="$index === room.turn && room.phase === 'playing'" [class.gone]="!seat.connected">{{ $index === room.you ? 'Du' : seat.kind === 'cpu' ? 'Dator' : seat.name }}</span>
          }
        </span>
        <button class="o-btn o-small o-ghost" type="button" (click)="online.leaveRoom()">{{ room.phase === 'ended' ? 'Klar' : 'Lämna' }}</button>
      </div>
    }
  `,
  styleUrl: './online.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OnlineBar implements OnDestroy {
  readonly online = inject(OnlineService);
  private readonly now = signal(Date.now());
  private readonly timer = setInterval(() => this.now.set(Date.now()), 1000);
  readonly mine = computed(() => { const room = this.online.room(); return !!room && room.phase === 'playing' && room.turn === room.you; });
  readonly text = computed(() => {
    const room = this.online.room();
    if (!room) return '';
    if (room.phase === 'ended') return room.endReason ?? 'Partiet är slut.';
    const left = room.turnDeadline ? Math.max(0, Math.ceil((room.turnDeadline - this.now()) / 1000)) : 0;
    const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const seat = room.seats[room.turn];
    const who = this.mine() ? 'Din tur' : seat?.kind === 'cpu' ? 'Datorn spelar' : `${seat?.name ?? ''}s tur`;
    return `Runda ${room.round} · ${who} · ${clock}`;
  });

  ngOnDestroy(): void { clearInterval(this.timer); }
}
