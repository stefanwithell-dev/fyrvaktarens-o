import { existsSync } from 'node:fs';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CutscenePlayer } from './cutscene';
import { CUTSCENES } from './scenes';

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

  /** The test page loads no pictures, so say that the newest one has arrived. */
  const pictureLoads = (fixture: ComponentFixture<CutscenePlayer>) => {
    fixture.detectChanges();
    const pictures = (fixture.nativeElement as HTMLElement).querySelectorAll('img');
    pictures[pictures.length - 1].dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(60_000);
  };

  it('plays its three frames by itself and waits on the last one', () => {
    const { fixture, frames, closed } = start(false);
    vi.advanceTimersByTime(60_000);
    expect(frames).toEqual([0]);
    for (let i = 0; i < 3; i += 1) pictureLoads(fixture);
    expect(frames).toEqual([0, 1, 2]);
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('figcaption')).toHaveLength(4);
    expect(closed()).toBe(0);
    fixture.componentInstance.next();
    expect(closed()).toBe(1);
  });

  it('waits for taps with reduced motion, and can be skipped at once', () => {
    const { fixture, frames, closed } = start(true);
    pictureLoads(fixture);
    expect(frames).toEqual([0]);
    fixture.componentInstance.finish();
    expect(closed()).toBe(1);
  });

  it('has three panels for each act, each with its picture and words', () => {
    for (const scene of Object.values(CUTSCENES)) {
      expect(scene.frames).toHaveLength(3);
      for (const frame of scene.frames) {
        expect(existsSync(`public/${frame.image}`), frame.image).toBe(true);
        expect(frame.texts.length).toBeGreaterThan(0);
      }
    }
  });
});
