import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, ViewEncapsulation, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { ResearchAct } from '../game/duel.models';
import { CUTSCENES } from './scenes';

/** How long a frame stays before the next one comes. */
const FRAME_MS = 3900;

/**
 * Plays one cutscene over the game. A wide screen shows one frame at a time. On an upright phone
 * the frames line up under each other like a comic page. With reduced motion they are still
 * pictures that wait for a tap.
 */
@Component({
  selector: 'app-cutscene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The drawings come in as markup, so scoped styles would never reach them.
  encapsulation: ViewEncapsulation.None,
  styleUrl: './cutscene.css',
  host: {
    class: 'cutscene', role: 'dialog', 'aria-modal': 'true', '[attr.aria-label]': 'scene().title', tabindex: '-1',
    '(click)': 'next()', '(document:keydown)': 'onKey($event)',
  },
  template: `
    <header><h2>{{ scene().title }}</h2><button type="button" (click)="finish($event)">Hoppa över</button></header>
    <div class="cut-frames">
      @for (frame of frames(); track $index) {
        <figure [class.now]="$index === shown()" [class.waiting]="$index > shown()">
          @if ($index <= shown()) {
            <svg viewBox="0 0 640 360" aria-hidden="true" [innerHTML]="frame.art"></svg>
            <figcaption>{{ frame.caption }}</figcaption>
          }
        </figure>
      }
    </div>
    <footer><button #forward type="button" (click)="next($event)">{{ shown() < frames().length - 1 ? 'Nästa' : 'Tillbaka till ön' }}</button></footer>
  `,
})
export class CutscenePlayer implements OnInit, OnDestroy {
  readonly act = input.required<ResearchAct>();
  readonly calm = input(false);
  /** Each frame as it comes up, for the sounds. */
  readonly frameShown = output<number>();
  readonly closed = output<void>();

  private readonly sanitizer = inject(DomSanitizer);
  private readonly forward = viewChild.required<ElementRef<HTMLButtonElement>>('forward');
  private timer?: ReturnType<typeof setTimeout>;
  readonly shown = signal(0);
  readonly scene = computed(() => CUTSCENES[this.act()]);
  /** The markup is drawn by our own code from constants, so it is safe to trust. */
  readonly frames = computed(() => this.scene().frames.map(({ draw, caption }) => ({ caption, art: this.sanitizer.bypassSecurityTrustHtml(draw()) })));

  constructor() {
    effect(() => this.forward().nativeElement.focus({ preventScroll: true }));
  }

  ngOnInit(): void { this.show(0); }
  ngOnDestroy(): void { clearTimeout(this.timer); }

  next(event?: Event): void {
    event?.stopPropagation();
    if (this.shown() < this.frames().length - 1) this.show(this.shown() + 1);
    else this.finish();
  }

  finish(event?: Event): void {
    event?.stopPropagation();
    clearTimeout(this.timer);
    this.closed.emit();
  }

  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') this.finish();
    else if (event.key === 'ArrowRight') this.next();
  }

  private show(index: number): void {
    clearTimeout(this.timer);
    this.shown.set(index);
    this.frameShown.emit(index);
    if (this.calm()) return;
    // The last frame of a comic page stays until it is tapped, so nobody misses the punch line.
    if (index < this.frames().length - 1) this.timer = setTimeout(() => this.show(index + 1), FRAME_MS);
  }
}
