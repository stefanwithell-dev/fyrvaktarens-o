import { PageLayout, Point } from './scenes';

/** What the camera sees: the page point in the middle of the screen, the scale and a tilt in degrees. */
export interface View { x: number; y: number; scale: number; tilt: number; }

export interface Box { x: number; y: number; width: number; height: number; }

/** A view at a moment, in milliseconds from the start of the move. */
export interface Stop { at: number; view: View; }

export function bounds(shape: readonly Point[]): Box {
  const xs = shape.map(([x]) => x), ys = shape.map(([, y]) => y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The view that shows the whole box with some air around it. */
export function fit(box: Box, screen: { width: number; height: number }, air = 0.04, tilt = 0): View {
  const scale = Math.min(screen.width / (box.width * (1 + air)), screen.height / (box.height * (1 + air)));
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, scale, tilt };
}

export const pageView = (page: PageLayout, screen: { width: number; height: number }): View => fit({ x: 0, y: 0, width: page.width, height: page.height }, screen, 0.01);

/** Moves the view so that the screen fills with paper instead of the dark around it, where the page is big enough. */
export function onPage(view: View, page: PageLayout, screen: { width: number; height: number }, edge = 24): View {
  const inside = (at: number, size: number, seen: number) =>
    seen >= size + 2 * edge ? size / 2 : Math.min(Math.max(at, seen / 2 - edge), size + edge - seen / 2);
  return { ...view, x: inside(view.x, page.width, screen.width / view.scale), y: inside(view.y, page.height, screen.height / view.scale) };
}

/** Scale grows by factors, not steps, so a zoom keeps an even speed. */
export function between(a: View, b: View, t: number): View {
  const mix = (from: number, to: number) => from + (to - from) * t;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), scale: a.scale * (b.scale / a.scale) ** t, tilt: mix(a.tilt, b.tilt) };
}

/** The way a hand moves: off at once, with a long soft landing. */
const reach = (time: number) => {
  const t = Math.min(Math.max(time, 0), 1) ** 0.8;
  return t ** 3 * (10 - 15 * t + 6 * t * t);
};

/** How far apart two views are, in page units. */
export const distance = (a: View, b: View): number => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * Moves the eyes across the page the way a reader does: they set off first, the paper follows in a
 * shallow arc and leans a little, and it only comes closer again once they are nearly there.
 * `air` is how far the paper is held away on the way.
 */
export function glide(from: View, to: View, ms: number, air: number, steps = 48): Stop[] {
  const bend = 0.05 * Math.sign(to.x - from.x);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, along = reach(t), closer = reach((t - 0.1) / 0.9);
    const arc = Math.sin(Math.PI * along) * bend, place = between(from, to, along), size = between(from, to, closer);
    return {
      at: ms * t,
      view: {
        x: place.x + (to.y - from.y) * arc,
        y: place.y - (to.x - from.x) * arc,
        scale: size.scale * (1 - air * Math.sin(Math.PI * (along + closer) / 2)),
        tilt: size.tilt - Math.sin(Math.PI * along) * bend * 18,
      },
    };
  });
}

/** Holding the paper while reading: it is never quite still, and comes a hair closer. Ends exactly at `to`. */
export function hold(from: View, to: View, ms: number, steps = 48): Stop[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, seconds = (ms * t) / 1000, grip = Math.sin(Math.PI * t), view = between(from, to, reach(t));
    const sway = (4 * grip) / view.scale;
    return {
      at: ms * t,
      view: { ...view, x: view.x + sway * Math.sin(seconds * 1.7), y: view.y + sway * 0.8 * Math.sin(seconds * 1.15 + 1), tilt: view.tilt + 0.22 * grip * Math.sin(seconds * 0.9) },
    };
  });
}

/** The view at a moment, so that a new move can start from the middle of the last one. */
export function viewAt(stops: readonly Stop[], at: number): View {
  const next = stops.findIndex((stop) => stop.at >= at);
  if (next < 0) return stops[stops.length - 1].view;
  if (next === 0) return stops[0].view;
  const a = stops[next - 1], b = stops[next];
  return between(a.view, b.view, (at - a.at) / (b.at - a.at || 1));
}

/** The transform of a page whose own origin sits in the middle of the screen. */
export const transformOf = ({ x, y, scale, tilt }: View): string =>
  `rotate(${tilt.toFixed(3)}deg) scale(${scale.toFixed(5)}) translate(${(-x).toFixed(2)}px, ${(-y).toFixed(2)}px)`;

/** A jagged star, the burst behind a sound effect. The spikes are uneven, but the same every time. */
export function starPath(rx: number, ry: number, spikes: number, depth = 0.62): string {
  const points = Array.from({ length: spikes * 2 }, (_, i) => {
    const angle = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
    const reach = i % 2 ? depth : 0.86 + 0.14 * Math.sin(i * 7.3);
    return `${(Math.cos(angle) * rx * reach).toFixed(1)},${(Math.sin(angle) * ry * reach).toFixed(1)}`;
  });
  return `M${points.join('L')}Z`;
}
