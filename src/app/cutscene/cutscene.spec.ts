import { TestBed } from '@angular/core/testing';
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

  it('plays its three frames by itself and waits on the last one', () => {
    const { fixture, frames, closed } = start(false);
    vi.advanceTimersByTime(60_000);
    expect(frames).toEqual([0, 1, 2]);
    expect(closed()).toBe(0);
    fixture.componentInstance.next();
    expect(closed()).toBe(1);
  });

  it('waits for taps with reduced motion, and can be skipped at once', () => {
    const { fixture, frames, closed } = start(true);
    vi.advanceTimersByTime(60_000);
    expect(frames).toEqual([0]);
    fixture.componentInstance.finish();
    expect(closed()).toBe(1);
  });

  it('has three drawn frames for each act', () => {
    for (const scene of Object.values(CUTSCENES)) {
      expect(scene.frames).toHaveLength(3);
      for (const frame of scene.frames) expect(frame.draw()).not.toMatch(/undefined|NaN/);
    }
  });
});
