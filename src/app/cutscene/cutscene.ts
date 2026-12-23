import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, ViewEncapsulation, computed, effect, input, output, signal, viewChild } from '@angular/core';
import { ResearchAct } from '../game/duel.models';
import { CUTSCENES } from './scenes';

/** How long a frame stays before the next one comes. */
const FRAME_MS = 3900;

/**
 * Plays one cutscene over the game as a comic page that fills up panel by panel, with the words
 * lettered on the panels. With reduced motion the pictures stand still and wait for a tap.
 */
@Component({
  selector: 'app-cutscene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The host carries the plain .cutscene class that the styles build on.
  encapsulation: ViewEncapsulation.None,
  styleUrl: './cutscene.css',
  host: {
    class: 'cutscene', role: 'dialog', 'aria-modal': 'true', '[attr.aria-label]': 'scene().title', tabindex: '-1',
    '(click)': 'next()', '(document:keydown)': 'onKey($event)',
  },
  template: `
    <header><h2>{{ scene().title }}</h2><button type="button" (click)="finish($event)">Hoppa över</button></header>
    <div class="cut-page">
      @for (frame of frames(); track $index) {
        <figure class="cut-panel" [class.now]="$index === shown()" [class.waiting]="$index > shown()">
          @if ($index <= shown()) {
            <div class="cut-picture">
              <img [src]="frame.image" [class]="'cut-' + frame.camera" [style.object-position]="frame.focus" [style.transform-origin]="frame.focus" alt="" (load)="ready($index)" (error)="ready($index)" />
            </div>
            @for (line of frame.texts; track line.text) {
              <figcaption [class]="'cut-text ' + line.kind + (line.tail ? ' tail-' + line.tail : '')" [style.left]="line.at.left" [style.right]="line.at.right" [style.top]="line.at.top" [style.bottom]="line.at.bottom">{{ line.text }}</figcaption>
            }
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

  private readonly forward = viewChild.required<ElementRef<HTMLButtonElement>>('forward');
  private timer?: ReturnType<typeof setTimeout>;
  readonly shown = signal(0);
  readonly scene = computed(() => CUTSCENES[this.act()]);
  readonly frames = computed(() => this.scene().frames);

  constructor() {
    effect(() => this.forward().nativeElement.focus({ preventScroll: true }));
  }

  ngOnInit(): void {
    this.show(0);
    // Fetch the rest at once, so the next picture is there when its turn comes.
    for (const frame of this.frames().slice(1)) new Image().src = frame.image;
  }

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

  /** The clock starts when the picture is on screen, so a slow connection never skips one. */
  ready(index: number): void {
    if (index !== this.shown() || this.calm()) return;
    clearTimeout(this.timer);
    // The last frame of a comic page stays until it is tapped, so nobody misses the punch line.
    if (index < this.frames().length - 1) this.timer = setTimeout(() => this.show(index + 1), FRAME_MS);
  }

  private show(index: number): void {
    clearTimeout(this.timer);
    this.shown.set(index);
    this.frameShown.emit(index);
  }
}
