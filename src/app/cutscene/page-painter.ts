import { Box, View, starPath } from './camera';
import { CutscenePanel, Lettering, Light, PageLayout, PanelPlace } from './scenes';

const INK = '#17110c';
const PAPER = '#fffaf0';
const YELLOW = '#ffe14d';
const BACKDROPS = {
  sun: { ground: '#ffb21f', ray: '#ffe14d' },
  alarm: { ground: '#e3201b', ray: '#ff8a1f' },
  sea: { ground: '#12a9b5', ray: '#7fe6dc' },
};
const ROOM = '#2a1c2b';
/** One step of the ray pattern in degrees, the ray in it, and the time the pattern takes to turn a step. */
const RAY_STEP = 18, RAY = 7, RAY_MS = 5000;
const DOT_STEP = 12, DOT_SCALE = 4;
/** The dots fade in over this many bands. */
const DOT_BANDS = 14;

/** A panel in page units, with everything needed to draw it. */
export interface DrawnPanel extends CutscenePanel {
  place: PanelPlace;
  box: Box;
  height: number;
}

/** How far a panel has come at the moment that is drawn. */
export interface PanelState {
  /** Milliseconds since its ink began to show. Negative before that, Infinity when it is simply there. */
  age: number;
  /** How much its small loops move, 0 to 1. */
  life: number;
}

export interface PageState {
  view: View;
  /** Where the middle of the stage is on the canvas, in CSS pixels, and the pixels of the canvas per CSS pixel. */
  middle: { x: number; y: number };
  ratio: number;
  panels: PanelState[];
}

export type Picture = HTMLImageElement | ImageBitmap;
type Ctx = CanvasRenderingContext2D;

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);
const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 4;
/** Shoots a little past the end and comes back. */
const pop = (t: number) => 1 + 2.4 * (clamp(t) - 1) ** 3 + 1.4 * (clamp(t) - 1) ** 2;
const wave = (t: number) => (1 - Math.cos(2 * Math.PI * t)) / 2;

/** The value at a moment in a loop, eased between keys of [part of the loop, value]. */
export function keyed(keys: readonly (readonly [number, number])[], time: number): number {
  const t = time - Math.floor(time), next = keys.findIndex(([at]) => at >= t);
  if (next <= 0) return keys[0][1];
  const [from, a] = keys[next - 1], [to, b] = keys[next], part = (t - from) / (to - from);
  return a + (b - a) * part * part * (3 - 2 * part);
}

const NOD = [[0, 0], [0.3, 0], [0.45, -2.4], [0.6, -2.4], [0.75, 1.2], [1, 0]] as const;
const SHIVER = [[0, 0], [0.06, 1], [0.14, -1], [0.22, 1], [0.3, -1], [0.38, 1], [0.45, -1], [0.5, 0], [1, 0]] as const;
const PANIC = [[0, 0], [0.06, 1], [0.15, -1], [0.24, 1], [0.33, -1], [0.42, 1], [0.51, -1], [0.6, 0], [1, 0]] as const;
const LIGHTNING = [[0, 0], [0.32, 0], [0.34, 0.75], [0.37, 0], [0.39, 0.75], [0.46, 0], [1, 0]] as const;

/** Breaks a text into as few lines as the width allows, and makes those lines about equally long. */
export function breakLines(text: string, width: number, measure: (line: string) => number): string[] {
  const words = text.split(' ');
  const fill = (limit: number) => words.reduce<string[]>((lines, word) => {
    const last = lines[lines.length - 1], longer = `${last} ${word}`;
    if (last !== undefined && measure(longer) <= limit) lines[lines.length - 1] = longer;
    else lines.push(word);
    return lines;
  }, []);
  const lines = fill(width);
  let low = Math.max(...words.map(measure)), high = width, best = lines;
  while (high - low > 2) {
    const middle = (low + high) / 2, tried = fill(middle);
    if (tried.length > lines.length) low = middle;
    else { high = middle; best = tried; }
  }
  return best;
}

/** A text with its measures, in page units. */
interface Letters { lines: string[]; size: number; x: number; y: number; width: number; height: number; }

/**
 * Draws the comic page on one canvas. The page used to be a pile of moving elements, and the
 * browser kept a layer of its own for nearly each of them. That is more than the graphics memory
 * of many phones holds, and then the browser leaves out parts of the page.
 */
export class PagePainter {
  private readonly dots: CanvasPattern | null;
  private readonly star = { outer: new Path2D(starPath(100, 100, 15)), inner: new Path2D(starPath(80, 80, 15)) };
  private readonly outlines: Path2D[];
  private letters = new Map<Lettering, Letters>();

  constructor(private readonly ctx: Ctx, private readonly page: PageLayout, private readonly panels: DrawnPanel[], private readonly pictures: ReadonlyMap<string, Picture>) {
    this.dots = dotPattern(ctx);
    this.outlines = panels.map(({ place }) => {
      const path = new Path2D();
      place.shape.forEach(([x, y], index) => index ? path.lineTo(x, y) : path.moveTo(x, y));
      path.closePath();
      return path;
    });
  }

  /** The lettering must be measured again, because its typeface has arrived. */
  measureAgain(): void { this.letters.clear(); }

  draw({ view, middle, ratio, panels: states }: PageState): void {
    const { ctx, page } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(ratio, 0, 0, ratio, middle.x * ratio, middle.y * ratio);
    ctx.rotate(view.tilt * Math.PI / 180);
    ctx.scale(view.scale, view.scale);
    ctx.translate(-view.x, -view.y);

    this.paper();
    this.panels.forEach((panel, index) => { if (states[index].age > 0) this.panel(panel, states[index], this.outlines[index]); });
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK;
    this.outlines.forEach((outline, index) => {
      const empty = 1 - clamp(states[index].age / 200);
      if (empty) { ctx.fillStyle = `rgba(23, 17, 12, ${0.05 * empty})`; ctx.fill(outline); }
      ctx.stroke(outline);
    });

    // Figures stick out over the frames, but not over the edge of the paper.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, page.width, page.height);
    ctx.clip();
    this.panels.forEach((panel, index) => {
      const state = states[index];
      if (state.age <= 0) return;
      if (panel.figure) {
        ctx.save();
        ctx.globalAlpha = easeOut(state.age / 420);
        this.picture(panel, panel.figure, state, panel.loose);
        ctx.restore();
      }
      for (const light of panel.lights ?? []) this.light(panel, light, state, this.outlines[index]);
    });
    ctx.restore();

    // The fold down the middle and the light across the paper.
    ctx.fillStyle = gradient(ctx, 90, page, [[0.47, 'rgba(23, 17, 12, 0)'], [0.497, 'rgba(23, 17, 12, 0.13)'], [0.503, 'rgba(255, 255, 255, 0.2)'], [0.53, 'rgba(255, 255, 255, 0)']]);
    ctx.fillRect(page.width * 0.47, 0, page.width * 0.06, page.height);
    ctx.fillStyle = gradient(ctx, 115, page, [[0, 'rgba(255, 255, 255, 0.1)'], [0.35, 'rgba(255, 255, 255, 0)'], [0.351, 'rgba(23, 17, 12, 0)'], [1, 'rgba(23, 17, 12, 0.06)']]);
    ctx.fillRect(0, 0, page.width, page.height);

    this.panels.forEach((panel, index) => panel.texts.forEach((text, line) => this.lettering(text, panel.place.words[line], states[index].age - 520)));
  }

  private paper(): void {
    const { ctx, page: { width, height } } = this;
    // A soft shadow in steps: a real blur of the whole page is slow on a phone.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.13)';
    for (let out = 44; out > 0; out -= 6) {
      ctx.beginPath();
      ctx.roundRect(-out, 18 - out, width + 2 * out, height + 2 * out, out);
      ctx.fill();
    }
    ctx.fillStyle = '#b9ae96';
    ctx.fillRect(12, 14, width - 4, height - 4);
    ctx.fillStyle = '#d9cfb8';
    ctx.fillRect(6, 7, width - 2, height - 2);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, width, height);
  }

  private panel(panel: DrawnPanel, state: PanelState, outline: Path2D): void {
    const { ctx } = this, { box } = panel, ink = easeOut(state.age / 420);
    ctx.save();
    ctx.clip(outline);
    ctx.globalAlpha = ink;
    const backdrop = panel.backdrop && BACKDROPS[panel.backdrop];
    ctx.fillStyle = backdrop ? backdrop.ground : ROOM;
    ctx.fillRect(box.x, box.y, box.width, box.height);
    if (backdrop) {
      this.rays(box, backdrop.ray, state.age);
      this.printedDots(box, 1);
    }
    this.picture(panel, panel.image, state);
    if (!backdrop) this.printedDots(box, 0.55);
    // The colours come out of a pale print.
    if (ink < 1) {
      ctx.globalAlpha = 0.6 * (1 - ink);
      ctx.fillStyle = PAPER;
      ctx.fillRect(box.x, box.y, box.width, box.height);
    }
    ctx.restore();
  }

  private rays(box: Box, color: string, age: number): void {
    const { ctx } = this, x = box.x + box.width / 2, y = box.y + box.height * 0.55, reach = Math.hypot(box.width, box.height);
    const turn = Number.isFinite(age) ? (age % RAY_MS) / RAY_MS : 0;
    ctx.beginPath();
    for (let at = 0; at < 360; at += RAY_STEP) {
      const start = (at + turn * RAY_STEP - 90) * Math.PI / 180, end = start + RAY * Math.PI / 180;
      ctx.moveTo(x, y);
      ctx.lineTo(x + reach * Math.cos(start), y + reach * Math.sin(start));
      ctx.lineTo(x + reach * Math.cos(end), y + reach * Math.sin(end));
    }
    ctx.fillStyle = color;
    ctx.fill();
  }

  /** Printed dots that grow stronger towards the lower right corner. */
  private printedDots(box: Box, strength: number): void {
    if (!this.dots) return;
    const { ctx } = this, angle = 160 * Math.PI / 180, dx = Math.sin(angle), dy = -Math.cos(angle);
    const length = Math.abs(box.width * dx) + Math.abs(box.height * dy), wide = box.width + box.height, start = 0.45;
    const alpha = ctx.globalAlpha;
    ctx.save();
    ctx.translate(box.x + box.width / 2, box.y + box.height / 2);
    ctx.rotate(Math.atan2(dy, dx));
    this.dots.setTransform(new DOMMatrix().rotate(-Math.atan2(dy, dx) * 180 / Math.PI).scale(1 / DOT_SCALE));
    ctx.fillStyle = this.dots;
    const step = (1 - start) / DOT_BANDS;
    for (let band = 0; band < DOT_BANDS; band++) {
      ctx.globalAlpha = alpha * strength * (band + 0.5) / DOT_BANDS;
      ctx.fillRect((start + band * step - 0.5) * length, -wide / 2, step * length, wide);
    }
    ctx.restore();
  }

  /** The picture of a panel with its small loop. `part` keeps only that much of it, from the top. */
  private picture(panel: DrawnPanel, file: string, { age, life }: PanelState, part = 1): void {
    const picture = this.pictures.get(file);
    if (!picture) return;
    const { ctx } = this, [x, y, width] = panel.place.art, { height } = panel;
    ctx.save();
    if (panel.life && life && Number.isFinite(age)) {
      const pivot = { x: x + width * 0.55, y: y + height * 0.95 };
      let dx = 0, dy = 0, turn = 0;
      if (panel.life === 'nod') turn = keyed(NOD, age / 2600);
      else if (panel.life === 'tremble') { const jolt = keyed(SHIVER, age / 1500); dx = 3 * jolt; dy = -2 * jolt; }
      else { const jolt = keyed(PANIC, age / 1800); dx = 5 * jolt; dy = -3 * jolt; turn = 0.9 * jolt; }
      ctx.translate(pivot.x + dx * life, pivot.y + dy * life);
      ctx.rotate(turn * life * Math.PI / 180);
      ctx.translate(-pivot.x, -pivot.y);
    }
    ctx.drawImage(picture, 0, 0, picture.width, picture.height * part, x, y, width, height * part);
    ctx.restore();
  }

  private light(panel: DrawnPanel, light: Light, { age, life }: PanelState, outline: Path2D): void {
    if (!life || !Number.isFinite(age)) return;
    const beat = light.beat === 'glow' ? 0.08 + 0.42 * wave(age / 2200) : keyed(LIGHTNING, age / 3100);
    const alpha = beat * life * clamp((age - 300) / 600);
    if (alpha <= 0) return;
    const { ctx } = this, [left, top, width] = panel.place.art;
    const x = left + light.at[0] * width, y = top + light.at[1] * panel.height, reach = light.at[2] * width * 0.48;
    ctx.save();
    if (!light.free) ctx.clip(outline);
    ctx.globalAlpha = alpha;
    const shine = ctx.createRadialGradient(x, y, 0, x, y, reach);
    shine.addColorStop(0, light.color);
    shine.addColorStop(1, `${light.color}00`);
    ctx.fillStyle = shine;
    ctx.fillRect(x - reach, y - reach, 2 * reach, 2 * reach);
    ctx.restore();
  }

  // The lettering ---------------------------------------------------------------

  private font(text: Lettering, size: number): void {
    this.ctx.font = text.kind === 'sfx' ? `400 ${size}px Bangers, 'Barlow Semi Condensed', sans-serif` : `700 ${size}px 'Comic Neue', 'Source Sans 3', sans-serif`;
    this.ctx.letterSpacing = text.kind === 'sfx' ? `${size * 0.04}px` : '0px';
  }

  private measured(text: Lettering, [x, y, room]: readonly [number, number, number]): Letters {
    const known = this.letters.get(text);
    if (known) return known;
    const { ctx } = this, base = letterSize(this.page), effect = text.kind === 'sfx', size = effect ? base * 2.4 : base;
    this.font(text, size);
    const [padX, padY] = effect ? [size * 0.7, size * 0.45] : text.kind === 'speech' ? [size * 0.95 + 4, size * 0.55 + 4] : [size * 0.6 + 4, size * 0.3 + 4];
    const measure = (line: string) => ctx.measureText(line).width;
    const width = effect ? measure(text.text) + 2 * padX : Math.min(measure(text.text) + 2 * padX + 1, room);
    const lines = effect ? [text.text] : breakLines(text.text, width - 2 * padX, measure);
    const letters = { lines, size, x, y, width, height: lines.length * size * (effect ? 1 : 1.16) + 2 * padY };
    this.letters.set(text, letters);
    return letters;
  }

  private lettering(text: Lettering, spot: readonly [number, number, number], age: number): void {
    if (age <= 0) return;
    const { ctx } = this, letters = this.measured(text, spot), { lines, size, x, y, width, height } = letters;
    ctx.save();
    ctx.globalAlpha = clamp(age / 150);
    ctx.translate(x + width / 2, y + height / 2);
    const throb = text.kind === 'sfx' && age > 380 && Number.isFinite(age) ? 1 + 0.05 * wave((age - 380) / 1400) : 1;
    const scale = (0.4 + 0.6 * pop(age / 300)) * throb;
    ctx.scale(scale, scale);
    if (text.kind === 'sfx') ctx.rotate(-7 * Math.PI / 180);
    ctx.translate(-width / 2, -height / 2);
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 4;
    ctx.strokeStyle = INK;
    if (text.kind === 'box') {
      ctx.fillStyle = INK;
      ctx.fillRect(5, 5, width, height);
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = YELLOW;
      ctx.fillRect(4, 4, width - 8, height - 8);
    } else if (text.kind === 'speech') this.bubble(letters, text.tail);
    else this.burst(width, height);

    this.font(text, size);
    ctx.textBaseline = 'alphabetic';
    if (text.kind === 'sfx') {
      const at = { x: size * 0.7, y: height / 2 + size * 0.36 };
      ctx.lineWidth = size * 0.15;
      ctx.fillStyle = INK;
      ctx.strokeText(text.text, at.x + size * 0.05, at.y + size * 0.07);
      ctx.strokeText(text.text, at.x, at.y);
      ctx.fillStyle = '#ffc91f';
      ctx.fillText(text.text, at.x, at.y);
    } else {
      ctx.fillStyle = INK;
      ctx.textAlign = text.kind === 'speech' ? 'center' : 'left';
      const step = size * 1.16, first = (height - lines.length * step) / 2 + step / 2 + size * 0.32;
      lines.forEach((line, index) => ctx.fillText(line, text.kind === 'speech' ? width / 2 : size * 0.6 + 4, first + index * step));
    }
    ctx.restore();
  }

  private bubble({ width, height, size }: Letters, tail?: 'left' | 'up'): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.ellipse(width / 2, height / 2, width / 2 - 2, height / 2 - 2, 0, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.stroke();
    if (!tail) return;
    /** A corner list in parts of a box, filled with one colour. */
    const shape = (color: string, x: number, y: number, w: number, h: number, corners: [number, number][]) => {
      ctx.beginPath();
      corners.forEach(([cx, cy], index) => index ? ctx.lineTo(x + cx * w, y + cy * h) : ctx.moveTo(x + cx * w, y + cy * h));
      ctx.fillStyle = color;
      ctx.fill();
    };
    if (tail === 'left') {
      const top = 4 + (height - 8) * 0.3;
      shape(INK, 4 - 1.5 * size, top, 2.2 * size, 1.1 * size, [[0, 0], [1, 0.15], [0.88, 1]]);
      shape('#fff', 4 - size, top + 5, 2 * size, 1.1 * size - 9, [[0, 0], [1, 0.1], [0.92, 1]]);
    } else {
      const left = 4 + (width - 8) * 0.52;
      shape(INK, left, 4 - 1.4 * size, 1.2 * size, 1.8 * size, [[0.7, 0], [0, 0.9], [1, 1]]);
      shape('#fff', left + 5, 4 - 0.9 * size, 1.2 * size - 10, 1.65 * size, [[0.72, 0], [0, 0.9], [1, 1]]);
    }
  }

  /** The jagged star behind a sound effect. */
  private burst(width: number, height: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    const stretched = (path: Path2D) => {
      const whole = new Path2D();
      whole.addPath(path, new DOMMatrix().scale(width * 1.12 / 200, height * 1.24 / 200));
      return whole;
    };
    const outer = stretched(this.star.outer);
    ctx.fillStyle = '#e3201b';
    ctx.fill(outer);
    ctx.lineWidth = 6;
    ctx.stroke(outer);
    ctx.fillStyle = '#fff';
    ctx.fill(stretched(this.star.inner));
    ctx.restore();
  }
}

/** The letters are bigger on the tall page, because a phone shows it smaller. */
const letterSize = (page: PageLayout) => page.height > page.width ? 48 : 34;

function dotPattern(ctx: Ctx): CanvasPattern | null {
  const tile = document.createElement('canvas'), size = DOT_STEP * DOT_SCALE;
  tile.width = tile.height = size;
  const paint = tile.getContext('2d');
  if (!paint) return null;
  paint.fillStyle = 'rgba(23, 17, 12, 0.3)';
  paint.arc(size / 2, size / 2, 2.85 * DOT_SCALE, 0, 2 * Math.PI);
  paint.fill();
  return ctx.createPattern(tile, 'repeat');
}

/** A gradient over the page with the angle counted as in CSS. */
function gradient(ctx: Ctx, degrees: number, { width, height }: PageLayout, stops: [number, string][]): CanvasGradient {
  const angle = degrees * Math.PI / 180, dx = Math.sin(angle), dy = -Math.cos(angle);
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  const made = ctx.createLinearGradient(width / 2 - dx * half, height / 2 - dy * half, width / 2 + dx * half, height / 2 + dy * half);
  for (const [at, color] of stops) made.addColorStop(at, color);
  return made;
}
