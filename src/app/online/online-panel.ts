import { ChangeDetectionStrategy, Component, OnInit, inject, output, signal } from '@angular/core';
import { OnlineService } from './online.service';

/** The online part of the title screen: name, lobby, invites and the seats before a match. */
@Component({
  selector: 'app-online-panel',
  templateUrl: './online-panel.html',
  styleUrl: './online.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OnlinePanel implements OnInit {
  readonly online = inject(OnlineService);
  readonly back = output<void>();
  /** Close the menu and go back to the online match in progress. */
  readonly resumeMatch = output<void>();
  readonly nameDraft = signal(this.online.name());
  readonly codeDraft = signal('');
  readonly modes = [
    { seats: 2, name: 'Duell' },
    { seats: 3, name: 'Tre öar' },
    { seats: 4, name: 'Fyra öar' },
  ];

  ngOnInit(): void {
    // A finished match has nothing left to show: start from the lobby.
    if (this.online.room()?.phase === 'ended') this.online.leaveRoom();
    void this.online.open();
  }

  value(event: Event): string { return (event.target as HTMLInputElement).value; }

  saveName(): void { if (this.nameDraft().trim()) this.online.setName(this.nameDraft()); }

  leave(): void {
    if (this.online.joining()) { this.online.leaveRoom(); this.online.notice.set(''); }
    else if (this.online.room()) this.online.leaveRoom();
    else { this.online.closeLobby(); this.back.emit(); }
  }

  seatLabel(kind: string, name: string): string {
    if (kind === 'open') return 'Ledig plats';
    if (kind === 'cpu') return 'Dator';
    return name;
  }

  async share(code: string): Promise<void> {
    const text = `Spela Fyrvaktarens Ö med mig! Kod: ${code}`;
    try {
      const canShare = 'share' in navigator;
      if (canShare) await navigator.share({ text, url: location.origin });
      else await navigator.clipboard.writeText(`${text} ${location.origin}`);
      this.online.notice.set(canShare ? '' : 'Koden är kopierad.');
    } catch { /* the person closed the share sheet */ }
  }
}
