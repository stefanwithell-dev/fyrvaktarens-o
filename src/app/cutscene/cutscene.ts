import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, ViewEncapsulation, computed, effect, input, output, signal, viewChild } from '@angular/core';
import { ResearchAct } from '../game/duel.models';
import { Stop, View, bounds, distance, fit, glide, hold, onPage, pageView, viewAt } from './camera';
import { DrawnPanel, PagePainter, Picture } from './page-painter';
import { CUTSCENES, CutscenePanel, PanelPlace } from './scenes';

/** The way to the next panel takes this long, and a page length further away this much longer. */
const GLIDE_MS = 1250;
const FAR_MS = 700;
/** The time a panel gets, and what every letter to read adds to it. */
const LOOK_MS = 1900;
const LETTER_MS = 55;
/** The magazine comes up, and lies still for a moment before the reading starts. */
const PICK_UP_MS = 800;
const OPENING_MS = 1150;
/** The ink reaches a panel when the camera is this far on its way there. */
const INK_AT = 0.4;
/** The small loops of a panel start and stop over this long. */
const LIFE_MS = 250;
/** Sharper than this is not seen on a phone, and more pixels than this are too slow to draw. */
const MAX_RATIO = 2.5;
const MAX_PIXELS = 6_000_000;

/**
 * Plays one cutscene over the game: a comic page with slanted panels and figures that stick out of
 * them. The camera moves like somebody reading a magazine: it wanders from panel to panel, lingers
 * as long as the words need and ends on the whole page. With reduced motion it cuts between the panels instead, and waits for a tap at each.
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
    <canvas #canvas aria-hidden="true"></canvas>
    <div #stage class="cut-stage">
      <div hidden>
        @for (file of files(); track file) { <img #art [src]="file" alt="" (load)="ready(file, art)" (error)="ready(file)" /> }
      </div>
      @for (panel of panels(); track panel.image) {
        @if ($index <= shown()) {
          @for (line of panel.texts; track line.text) { <p class="cut-text">{{ line.text }}</p> }
        }
      }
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
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private timer?: ReturnType<typeof setTimeout>;
  private soundTimer?: ReturnType<typeof setTimeout>;
  private resizes?: ResizeObserver;
  private frame = 0;
  private lastDraw = 0;
  private painter?: PagePainter;
  private closing = false;
  /** The camera's way, and when it set off. */
  private path: Stop[] = [];
  private setOff = 0;
  /** When the camera reaches the panel it is on its way to. */
  private arrival = 0;
  private shake?: { start: number; force: number; jolts: number };
  /** When the ink of each panel begins to show, and how lively its small loops are. */
  private readonly inked: number[] = [];
  private readonly life: number[] = [];
  private readonly pictures = new Map<string, Picture>();
  private readonly arrived = new Set<string>();

  /** The panel the camera is at. One past the last panel means the whole page. */
  readonly shown = signal(0);
  readonly tall = signal(false);
  readonly scene = computed(() => CUTSCENES[this.act()]);
  readonly layout = computed(() => this.tall() ? this.scene().tall : this.scene().wide);
  readonly panels = computed(() => this.scene().panels.map((panel, index) => drawn(panel, this.layout().panels[index])));
  readonly files = computed(() => [...new Set(this.scene().panels.flatMap((panel) => panel.figure ? [panel.image, panel.figure] : [panel.image]))]);

  constructor() {
    effect(() => this.forward().nativeElement.focus({ preventScroll: true }));
  }

  /** Only what the reader looks at moves; on the whole page at the end, everything does. */
  alive(index: number): boolean {
    return !this.calm() && (index === this.shown() || this.shown() === this.panels().length);
  }

  ngOnInit(): void { this.tall.set(innerHeight > innerWidth); }

  ngAfterViewInit(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizes = new ResizeObserver(() => this.refit());
      this.resizes.observe(this.stage().nativeElement);
    }
    this.prepare();
    // The lettering is drawn, so nothing else asks the browser for its typefaces in time.
    if (document.fonts) {
      void Promise.allSettled(["700 48px 'Comic Neue'", '400 48px Bangers'].map((font) => document.fonts.load(font))).then(() => {
        this.painter?.measureAgain();
        this.redraw();
      });
    }
    // The magazine starts below the screen, a little crooked, as it is picked up.
    const whole = pageView(this.layout(), this.screen());
    this.path = [{ at: 0, view: { ...whole, y: whole.y - this.layout().height * 1.1, scale: whole.scale * 0.92, tilt: -7 } }];
    this.show(0);
  }

  ngOnDestroy(): void {
    this.closing = true;
    this.stop();
    cancelAnimationFrame(this.frame);
    this.resizes?.disconnect();
    for (const picture of this.pictures.values()) if ('close' in picture) picture.close();
    this.pictures.clear();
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

  /** The clock starts when the pictures of a panel are there, so a slow connection never skips one. */
  async ready(file: string, image?: HTMLImageElement): Promise<void> {
    if (image && typeof createImageBitmap === 'function') {
      // Unpacked now, off the main thread, so that the camera does not halt when the picture is first drawn.
      const picture = await createImageBitmap(image).catch(() => image);
      if (this.closing) { if ('close' in picture) picture.close(); return; }
      this.pictures.set(file, picture);
    } else if (image) this.pictures.set(file, image);
    this.arrived.add(file);
    this.redraw();
    const panel = this.panels()[this.shown()];
    if (panel && (file === panel.image || file === panel.figure) && this.isLoaded(panel)) this.schedule();
  }

  private isLoaded(panel: CutscenePanel): boolean {
    return this.arrived.has(panel.image) && (!panel.figure || this.arrived.has(panel.figure));
  }

  private stop(): void {
    clearTimeout(this.timer);
    clearTimeout(this.soundTimer);
    this.shake = undefined;
  }

  private show(index: number): void {
    const from = this.viewNow();
    this.stop();
    this.shown.set(index);
    this.travel(from, index);
    this.inked[index] = this.calm() ? -Infinity : performance.now() + this.inkTime(index);
    this.redraw();
    const panel = this.panels()[index], sound = panel?.sound;
    if (sound !== undefined) {
      const wait = this.calm() ? 0 : this.inkTime(index);
      if (wait) this.soundTimer = setTimeout(() => this.frameShown.emit(sound), wait);
      else this.frameShown.emit(sound);
    }
    if (panel && this.isLoaded(panel)) this.schedule();
  }

  /** Go on by itself after a while. The whole page at the end stays until it is tapped. */
  private schedule(): void {
    const index = this.shown();
    if (this.calm() || index >= this.panels().length) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.show(index + 1), this.arrival + this.rest(index));
  }

  private rest(index: number): number {
    return LOOK_MS + LETTER_MS * (this.panels()[index]?.texts ?? []).reduce((sum, line) => sum + line.text.length, 0);
  }

  private inkTime(index: number): number {
    const start = index === 0 ? OPENING_MS : 0;
    return start + (this.arrival - start) * INK_AT;
  }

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
    return this.path.length ? viewAt(this.path, performance.now() - this.setOff) : this.target(this.shown());
  }

  private travel(from: View, index: number): void {
    const rest = this.target(index);
    this.setOff = performance.now();
    this.path = [{ at: 0, view: rest }];
    this.arrival = 0;
    if (this.calm()) return;

    const whole = pageView(this.layout(), this.screen());
    const start = index === 0 ? OPENING_MS : 0;
    const way = index === 0 ? whole : from;
    const far = Math.min(distance(way, rest) / this.layout().width, 1);
    const glideMs = GLIDE_MS + FAR_MS * far;
    this.arrival = start + glideMs;

    const panel = this.panels()[index];
    // A blast throws the paper at the reader. Otherwise it lands a touch away and comes closer while they read.
    const landing = panel ? { ...rest, scale: rest.scale * (panel.camera === 'blast' ? 1.16 : 0.97) } : rest;
    const stops: Stop[] = index === 0 ? [...glide(from, whole, PICK_UP_MS, 0), { at: start, view: whole }] : [];
    const add = (more: Stop[], after: number) => stops.push(...more.slice(stops.length ? 1 : 0).map(({ at, view }) => ({ at: at + after, view })));
    add(glide(way, landing, glideMs, panel && index ? 0.08 + 0.12 * far : 0), start);
    add(hold(landing, rest, panel ? this.rest(index) : 6000), this.arrival);
    this.path = stops;
    if (panel?.camera === 'blast') this.shake = { start: this.setOff + this.inkTime(index), force: 13, jolts: 14 };
    else if (panel?.camera === 'quake') this.shake = { start: this.setOff + this.arrival * 0.85, force: 4, jolts: 22 };
  }

  /** How far the paper is knocked aside, in pixels. The jolts grow weaker until they are gone. */
  private jolt(now: number): { x: number; y: number } {
    const at = this.shake ? (now - this.shake.start) / 60 : -1;
    if (!this.shake || at < 0 || at >= this.shake.jolts) return { x: 0, y: 0 };
    const left = this.shake.force * (1 - at / this.shake.jolts);
    return { x: left * Math.sin(at * 2.4), y: left * Math.cos(at * 3.1) };
  }

  /** The window changed: take the page that suits it and look at the same panel again. */
  private refit(): void {
    const before = this.layout(), size = this.prepare();
    this.tall.set(innerHeight > innerWidth);
    // The observer also reports the first size, which must not stop the opening move.
    if (before === this.layout() && !size) return;
    if (before !== this.layout()) this.prepare(true);
    this.path = [{ at: 0, view: this.target(this.shown()) }];
    this.redraw();
  }

  // The drawing ---------------------------------------------------------------

  /** Fits the canvas to the window. Tells whether its size changed. */
  private prepare(newPage = false): boolean {
    const canvas = this.canvas().nativeElement, { clientWidth: width, clientHeight: height } = canvas;
    const ratio = Math.min(devicePixelRatio || 1, MAX_RATIO, Math.sqrt(MAX_PIXELS / Math.max(width * height, 1)));
    const wide = Math.round(width * ratio), high = Math.round(height * ratio);
    const changed = canvas.width !== wide || canvas.height !== high;
    if (changed) { canvas.width = wide; canvas.height = high; }
    if (!this.painter || newPage) {
      const ctx = canvas.getContext('2d');
      this.painter = ctx ? new PagePainter(ctx, this.layout(), this.panels(), this.pictures) : undefined;
    }
    return changed;
  }

  /** Draws the page before the next frame, and goes on doing so for as long as something moves. */
  private redraw(): void {
    if (!this.painter || this.closing || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw(performance.now());
      if (!this.calm()) this.redraw();
    });
  }

  private draw(now: number): void {
    const canvas = this.canvas().nativeElement, stage = this.stage().nativeElement, jolt = this.jolt(now);
    const step = Math.min((now - this.lastDraw) / LIFE_MS, 1);
    this.lastDraw = now;
    this.painter?.draw({
      view: this.viewNow(),
      middle: { x: stage.offsetLeft + stage.clientWidth / 2 + jolt.x, y: stage.offsetTop + stage.clientHeight / 2 + jolt.y },
      ratio: canvas.width / (canvas.clientWidth || 1),
      panels: this.panels().map((_, index) => {
        const goal = this.alive(index) ? 1 : 0, life = this.life[index] ?? goal;
        this.life[index] = life + Math.sign(goal - life) * Math.min(step, Math.abs(goal - life));
        return { age: index > this.shown() ? -1 : now - (this.inked[index] ?? 0), life: this.life[index] };
      }),
    });
  }
}

/** A panel with everything the template needs to draw it. */
function drawn(panel: CutscenePanel, place: PanelPlace): DrawnPanel {
  return { ...panel, place, box: bounds(place.shape), height: place.art[2] * (panel.ratio ?? 9 / 16) };
}
