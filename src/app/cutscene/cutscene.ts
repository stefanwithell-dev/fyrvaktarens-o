import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, ViewEncapsulation, computed, effect, input, output, signal, viewChild } from '@angular/core';
import { ResearchAct } from '../game/duel.models';
import { Stop, View, bounds, fit, glide, onPage, pageView, starPath, transformOf, viewAt } from './camera';
import { CUTSCENES, CutscenePanel, PanelPlace } from './scenes';

/** How long the camera takes to the next panel, and how long it rests on one with and without words. */
const GLIDE_MS = 1500;
const READ_MS = 3300;
const LOOK_MS = 1500;
/** The empty page shows for a moment before the camera dives into the first panel. */
const OPENING_MS = 450;
/** The ink reaches a panel when the camera is this far on its way there. */
const INK_AT = 0.5;

/**
 * Plays one cutscene over the game: a comic page with slanted panels and figures that stick out of
 * them. The camera dives into a panel, pulls out, glides on to the next one and ends on the whole
 * page. With reduced motion it cuts between the panels instead, and waits for a tap at each.
 */
@Component({
  selector: 'app-cutscene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The host carries the plain .cutscene class that the styles build on.
  encapsulation: ViewEncapsulation.None,
  styleUrl: './cutscene.css',
  host: {
    class: 'cutscene', role: 'dialog', 'aria-modal': 'true', '[attr.aria-label]': 'scene().title', tabindex: '-1',
    '[class.calm]': 'calm()',
    '(click)': 'next()', '(document:keydown)': 'onKey($event)',
  },
  template: `
    <header><h2>{{ scene().title }}</h2><button type="button" (click)="finish($event)">Hoppa över</button></header>
    <div #stage class="cut-stage">
      <div #page class="cut-page" [class.tall]="tall()" [style.width.px]="layout().width" [style.height.px]="layout().height">
        @for (panel of panels(); track panel.image) {
          <div [class]="'cut-panel ' + (panel.backdrop ?? 'painted')" [class.waiting]="$index > shown()" [style.clip-path]="panel.clip">
            @if (panel.backdrop) { <div class="cut-rays" [style.left.px]="panel.middle.x" [style.top.px]="panel.middle.y"></div> }
            <img [src]="panel.image" alt="" [style.left.px]="panel.place.art[0]" [style.top.px]="panel.place.art[1]" [style.width.px]="panel.place.art[2]" [style.height.px]="panel.height" (load)="ready($index)" (error)="ready($index)" />
            <div class="cut-dots"></div>
          </div>
        }
        <svg class="cut-frames" [attr.viewBox]="'0 0 ' + layout().width + ' ' + layout().height" aria-hidden="true">
          @for (panel of panels(); track panel.image) { <polygon [attr.points]="panel.points" [class.waiting]="$index > shown()" /> }
        </svg>
        <div class="cut-loose">
          @for (panel of panels(); track panel.image) {
            @if (panel.figure) {
              <img [src]="panel.figure" alt="" [class.waiting]="$index > shown()" [class.shaking]="$index === shown() && panel.camera === 'quake'" [style.left.px]="panel.place.art[0]" [style.top.px]="panel.place.art[1]" [style.width.px]="panel.place.art[2]" [style.height.px]="panel.height" [style.clip-path]="panel.looseClip" />
            }
          }
        </div>
        @for (panel of panels(); track panel.image) {
          @if ($index <= shown()) {
            @for (line of panel.texts; track line.text) {
              <p [class]="'cut-text ' + line.kind + (line.tail ? ' tail-' + line.tail : '')" [style.left.px]="panel.place.words[$index][0]" [style.top.px]="panel.place.words[$index][1]" [style.max-width.px]="panel.place.words[$index][2]">
                @if (line.kind === 'sfx') { <svg viewBox="-100 -100 200 200" preserveAspectRatio="none" aria-hidden="true"><path class="outer" [attr.d]="outerStar" /><path class="inner" [attr.d]="innerStar" /></svg> }
                <span>{{ line.text }}</span>
              </p>
            }
          }
        }
      </div>
    </div>
    <footer><button #forward type="button" (click)="next($event)">{{ shown() < panels().length ? 'Nästa' : 'Tillbaka till ön' }}</button></footer>
  `,
})
export class CutscenePlayer implements OnInit, AfterViewInit, OnDestroy {
  readonly act = input.required<ResearchAct>();
  readonly calm = input(false);
  /** The scene's three story beats as their panels come up, for the sounds. */
  readonly frameShown = output<number>();
  readonly closed = output<void>();

  private readonly forward = viewChild.required<ElementRef<HTMLButtonElement>>('forward');
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly page = viewChild.required<ElementRef<HTMLElement>>('page');
  private timer?: ReturnType<typeof setTimeout>;
  private soundTimer?: ReturnType<typeof setTimeout>;
  private resizes?: ResizeObserver;
  private move?: Animation;
  private shake?: Animation;
  private path: Stop[] = [];
  private readonly loaded = new Set<number>();

  /** The panel the camera is at. One past the last panel means the whole page. */
  readonly shown = signal(0);
  readonly tall = signal(false);
  readonly scene = computed(() => CUTSCENES[this.act()]);
  readonly layout = computed(() => this.tall() ? this.scene().tall : this.scene().wide);
  readonly panels = computed(() => this.scene().panels.map((panel, index) => drawn(panel, this.layout().panels[index])));
  readonly outerStar = starPath(100, 100, 15);
  readonly innerStar = starPath(80, 80, 15);

  constructor() {
    effect(() => this.forward().nativeElement.focus({ preventScroll: true }));
  }

  ngOnInit(): void { this.tall.set(innerHeight > innerWidth); }

  ngAfterViewInit(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizes = new ResizeObserver(() => this.refit());
      this.resizes.observe(this.stage().nativeElement);
    }
    this.path = [{ at: 0, view: pageView(this.layout(), this.screen()) }];
    this.show(0);
  }

  ngOnDestroy(): void {
    this.stop();
    this.resizes?.disconnect();
  }

  next(event?: Event): void {
    event?.stopPropagation();
    if (this.shown() < this.panels().length) this.show(this.shown() + 1);
    else this.finish();
  }

  finish(event?: Event): void {
    event?.stopPropagation();
    this.stop();
    this.closed.emit();
  }

  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') this.finish();
    else if (event.key === 'ArrowRight') this.next();
  }

  /** The clock starts when the picture is there, so a slow connection never skips one. */
  ready(index: number): void {
    this.loaded.add(index);
    if (index === this.shown()) this.schedule();
  }

  private stop(): void {
    clearTimeout(this.timer);
    clearTimeout(this.soundTimer);
    this.move?.cancel();
    this.shake?.cancel();
  }

  private show(index: number): void {
    const from = this.viewNow();
    this.stop();
    this.shown.set(index);
    this.travel(from, index);
    const sound = this.panels()[index]?.sound;
    if (sound !== undefined) {
      const wait = this.calm() ? 0 : this.arrival(index) * INK_AT;
      if (wait) this.soundTimer = setTimeout(() => this.frameShown.emit(sound), wait);
      else this.frameShown.emit(sound);
    }
    if (this.loaded.has(index)) this.schedule();
  }

  /** Go on by itself after a while. The whole page at the end stays until it is tapped. */
  private schedule(): void {
    const index = this.shown();
    if (this.calm() || index >= this.panels().length) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.show(index + 1), this.arrival(index) + this.rest(index));
  }

  private arrival(index: number): number { return GLIDE_MS + (index === 0 ? OPENING_MS : 0); }
  private rest(index: number): number { return this.panels()[index]?.texts.length ? READ_MS : LOOK_MS; }

  // The camera ----------------------------------------------------------------

  private screen(): { width: number; height: number } {
    const { clientWidth, clientHeight } = this.stage().nativeElement;
    // Without a layout, as in the tests, any size will do.
    return { width: clientWidth || 1000, height: clientHeight || 600 };
  }

  /** Where the camera rests at a panel, or on the whole page after the last one. */
  private target(index: number): View {
    const place = this.layout().panels[index];
    // Slanted panels: the camera leans a little, a different way each time.
    if (!place) return pageView(this.layout(), this.screen());
    const box = bounds(place.shape), over = place.over ?? 0;
    return onPage(fit({ ...box, y: box.y - over, height: box.height + over }, this.screen(), 0.07, index % 2 ? 1 : -1), this.layout(), this.screen());
  }

  private viewNow(): View {
    const at = Number(this.move?.currentTime ?? Infinity);
    return this.path.length ? viewAt(this.path, at) : this.target(this.shown());
  }

  private travel(from: View, index: number): void {
    const rest = this.target(index);
    const page = this.page().nativeElement;
    page.style.transform = transformOf(rest);
    this.path = [{ at: 0, view: rest }];
    if (this.calm() || !page.animate) return;

    const panel = this.panels()[index];
    const arrival = this.arrival(index);
    const start = arrival - GLIDE_MS;
    // Dive in close and back off to the whole panel, or arrive and creep closer.
    const middle = panel?.middle;
    // A panel as wide as the page is hardly closer than the page itself, so there the dive must go deeper.
    const wide = rest.scale < pageView(this.layout(), this.screen()).scale * 1.25;
    const close = wide || panel?.camera === 'out' || panel?.camera === 'blast';
    const landing = middle && close ? onPage({ ...rest, ...middle, scale: rest.scale * (wide ? 1.6 : 1.3) }, this.layout(), this.screen()) : panel ? { ...rest, scale: rest.scale * 0.95 } : rest;
    const air = index === 0 || !panel ? 0 : 0.34;
    const stops: Stop[] = glide(from, landing, GLIDE_MS, air).map(({ at, view }) => ({ at: at + start, view }));
    if (start) stops.unshift({ at: 0, view: from });
    if (panel) stops.push(...glide(landing, rest, close ? 1500 : this.rest(index), 0, 12).slice(1).map(({ at, view }) => ({ at: at + arrival, view })));
    this.path = stops;
    const total = stops[stops.length - 1].at;
    this.move = page.animate(stops.map(({ at, view }) => ({ offset: at / total, transform: transformOf(view) })), { duration: total });

    if (panel?.camera === 'quake' || panel?.camera === 'blast') {
      const force = panel.camera === 'blast' ? 13 : 4;
      const jolts = panel.camera === 'blast' ? 14 : 22;
      this.shake = this.stage().nativeElement.animate(
        Array.from({ length: jolts + 1 }, (_, i) => {
          const left = force * (1 - i / jolts);
          return { translate: `${(left * Math.sin(i * 2.4)).toFixed(1)}px ${(left * Math.cos(i * 3.1)).toFixed(1)}px` };
        }), { duration: jolts * 60, delay: arrival * (panel.camera === 'blast' ? INK_AT : 0.85) });
    }
  }

  /** The window changed: take the page that suits it and look at the same panel again. */
  private refit(): void {
    this.tall.set(innerHeight > innerWidth);
    const rest = this.target(this.shown());
    // The observer also reports the first size, which must not stop the opening move.
    const last = this.path[this.path.length - 1]?.view;
    if (last && transformOf(last) === transformOf(rest)) return;
    this.move?.cancel();
    this.page().nativeElement.style.transform = transformOf(rest);
    this.path = [{ at: 0, view: rest }];
  }
}

/** A panel with everything the template needs to draw it. */
function drawn(panel: CutscenePanel, place: PanelPlace) {
  const box = bounds(place.shape);
  return {
    ...panel,
    place,
    height: place.art[2] * (panel.ratio ?? 9 / 16),
    points: place.shape.map((point) => point.join(',')).join(' '),
    clip: `polygon(${place.shape.map(([x, y]) => `${x}px ${y}px`).join(', ')})`,
    middle: { x: box.x + box.width / 2, y: box.y + box.height * 0.55 },
    looseClip: panel.loose === undefined ? null : `inset(0 0 ${(1 - panel.loose) * 100}% 0)`,
  };
}
