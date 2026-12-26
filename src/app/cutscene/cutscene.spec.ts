import { existsSync } from 'node:fs';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { View, bounds, fit, glide, hold, onPage, viewAt } from './camera';
import { CutscenePlayer } from './cutscene';
import { breakLines, keyed } from './page-painter';
import { CUTSCENES, PageLayout } from './scenes';

describe('CutscenePlayer', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const start = (calm: boolean) => {
    const fixture = TestBed.createComponent(CutscenePlayer);
    fixture.componentRef.setInput('act', 2);
    fixture.componentRef.setInput('calm', calm);
    const frames: number[] = [];
    let closed = 0;
    fixture.componentInstance.frameShown.subscribe((frame) => frames.push(frame));
    fixture.componentInstance.closed.subscribe(() => { closed += 1; });
    fixture.detectChanges();
    return { fixture, frames, closed: () => closed };
  };

  /** The test page loads no pictures, so say that they have all arrived. */
  const picturesLoad = async (fixture: ComponentFixture<CutscenePlayer>) => {
    (fixture.nativeElement as HTMLElement).querySelectorAll('.cut-stage img').forEach((img) => img.dispatchEvent(new Event('load')));
    await vi.advanceTimersByTimeAsync(60_000);
    fixture.detectChanges();
  };

  it('glides through its panels by itself and waits on the whole page', async () => {
    const { fixture, frames, closed } = start(false);
    vi.advanceTimersByTime(60_000);
    expect(frames).toEqual([0]);
    await picturesLoad(fixture);
    expect(frames).toEqual([0, 1, 2]);
    expect(fixture.componentInstance.shown()).toBe(4);
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.cut-text')).toHaveLength(4);
    expect(closed()).toBe(0);
    fixture.componentInstance.next();
    expect(closed()).toBe(1);
  });

  it('waits for taps with reduced motion, and can be skipped at once', async () => {
    const { fixture, frames, closed } = start(true);
    await picturesLoad(fixture);
    expect(frames).toEqual([0]);
    fixture.componentInstance.next();
    fixture.componentInstance.next();
    expect(frames).toEqual([0, 1]);
    fixture.componentInstance.finish();
    expect(closed()).toBe(1);
  });
});

describe('the comic pages', () => {
  const pages = Object.values(CUTSCENES).flatMap((scene) => [scene.wide, scene.tall].map((page: PageLayout) => ({ scene, page })));

  it('have every picture, and the three sounds in order', () => {
    for (const { panels } of Object.values(CUTSCENES)) {
      expect(panels.map((panel) => panel.sound).filter((sound) => sound !== undefined)).toEqual([0, 1, 2]);
      for (const file of panels.flatMap((panel) => [panel.image, panel.figure ?? panel.image])) expect(existsSync(`public/${file}`), file).toBe(true);
    }
  });

  it('place every panel and text on the paper, with painted pictures that fill their frames', () => {
    for (const { scene, page } of pages) {
      expect(page.panels).toHaveLength(scene.panels.length);
      page.panels.forEach((place, index) => {
        const panel = scene.panels[index], box = bounds(place.shape), [x, y, width] = place.art;
        expect(place.words, panel.image).toHaveLength(panel.texts.length);
        for (const [left, top] of place.words) expect(left >= 0 && left < page.width && top >= 0 && top < page.height).toBe(true);
        expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= page.width && box.y + box.height <= page.height).toBe(true);
        if (panel.backdrop) return;
        const covers = x <= box.x && y <= box.y && x + width >= box.x + box.width && y + width * 9 / 16 >= box.y + box.height;
        expect(covers, `${panel.image} on the ${page.width} wide page`).toBe(true);
      });
    }
  });
});

describe('the camera', () => {
  const screen = { width: 800, height: 400 };
  const a: View = { x: 100, y: 100, scale: 2, tilt: -1 }, b: View = { x: 900, y: 500, scale: 2, tilt: 1 };

  it('pulls out on its way and lands exactly', () => {
    const stops = glide(a, b, 1000, 0.3);
    expect(stops[0]).toEqual({ at: 0, view: a });
    const last = stops[stops.length - 1];
    expect(last.at).toBe(1000);
    expect(last.view.x).toBeCloseTo(b.x);
    expect(last.view.scale).toBeCloseTo(b.scale);
    expect(Math.min(...stops.map((stop) => stop.view.scale))).toBeCloseTo(1.4, 1);
    expect(viewAt(stops, 5000)).toEqual(last.view);
  });

  it('keeps the paper moving a little while it is read, and ends exactly', () => {
    const stops = hold(a, b, 4000);
    expect(stops[0].view).toEqual(a);
    expect(stops[stops.length - 1].view.x).toBeCloseTo(b.x);
    const still = hold(a, a, 4000);
    expect(Math.max(...still.map((stop) => Math.abs(stop.view.x - a.x)))).toBeGreaterThan(0.5);
    expect(Math.max(...still.map((stop) => Math.abs(stop.view.x - a.x)))).toBeLessThan(3);
  });

  it('shows a whole panel and prefers paper to the dark around it', () => {
    const view = fit({ x: 0, y: 0, width: 400, height: 100 }, screen, 0);
    expect(view.scale).toBe(2);
    const page: PageLayout = { width: 1000, height: 1000, panels: [] };
    expect(onPage(view, page, screen, 0)).toMatchObject({ x: 200, y: 100 });
  });
});

describe('the drawing', () => {
  it('breaks a text into as few lines as fit, about equally long', () => {
    const measure = (line: string) => line.length;
    expect(breakLines('Allt är lugnt.', 20, measure)).toEqual(['Allt är lugnt.']);
    expect(breakLines('Men måsen har hittat en skruv.', 26, measure)).toEqual(['Men måsen har', 'hittat en skruv.']);
    expect(breakLines('Kaffemaskinen', 5, measure)).toEqual(['Kaffemaskinen']);
  });

  it('loops without a seam', () => {
    const keys = [[0, 0], [0.5, 2], [1, 0]] as const;
    expect(keyed(keys, 0)).toBe(0);
    expect(keyed(keys, 1.5)).toBe(2);
    expect(keyed(keys, 2.9999)).toBeCloseTo(0);
  });
});
