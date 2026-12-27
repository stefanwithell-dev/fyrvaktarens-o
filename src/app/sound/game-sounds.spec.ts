import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameSounds, SOUNDS } from './game-sounds';

/** Just enough of Web Audio to see what is played, when and how loud. */
function fakeAudio() {
  const started: { at: number; rate: number; gain: number }[] = [];
  const clock = { now: 10 };
  class FakeContext {
    state = 'running';
    destination = {};
    get currentTime() { return clock.now; }
    createGain() { return { gain: { value: 1 }, connect: (next: unknown) => next, disconnect: vi.fn() }; }
    createBufferSource() {
      let gain = { gain: { value: 0 } };
      const source = {
        buffer: null, playbackRate: { value: 1 },
        connect: (next: typeof gain) => { gain = next; return next; },
        start: (at: number) => started.push({ at, rate: source.playbackRate.value, gain: gain.gain.value }),
      };
      return source;
    }
    decodeAudioData() { return Promise.resolve({ duration: 2 }); }
    close() { return Promise.resolve(); }
  }
  const fetched = vi.fn<(url: string) => Promise<unknown>>(() => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }));
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('fetch', fetched);
  return { started, clock, urls: () => fetched.mock.calls.map(([url]) => url) };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('GameSounds', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches each board sound once, and the cutscene sounds only when a scene is coming', async () => {
    const audio = fakeAudio(), sounds = new GameSounds();
    sounds.play('click');
    sounds.play('click');
    await settle();
    const scenes = Object.keys(SOUNDS).filter((name) => name.startsWith('scene-')).length;
    expect(audio.urls().length).toBe(Object.keys(SOUNDS).length - scenes);
    expect(audio.urls().some((url) => url.includes('scene-'))).toBe(false);
    sounds.loadScenes();
    expect(audio.urls().length).toBe(Object.keys(SOUNDS).length);
    expect(audio.started.length).toBe(2);
  });

  it('starts at the asked moment, fitted to the length and in the mix', async () => {
    const audio = fakeAudio();
    new GameSounds().play('laser-charge', { delay: 0.5, fit: 1.9 });
    await settle();
    expect(audio.started).toEqual([{ at: 10.5, rate: 2 / 1.9, gain: SOUNDS['laser-charge'] }]);
  });

  it('drops a sound that was cut off, or that loaded too late to match the picture', async () => {
    const audio = fakeAudio(), sounds = new GameSounds();
    sounds.play('laser-fire')();
    sounds.play('build');
    audio.clock.now = 11;
    await settle();
    expect(audio.started).toEqual([]);
  });

  it('stays silent without Web Audio', () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(() => new GameSounds().play('click')()).not.toThrow();
  });
});
