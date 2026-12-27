/**
 * Every sound effect, with how loud it plays (0-1). The files are public/sounds/<name>.mp3, all levelled to the same
 * peak, so the mix is set here. Names that start with `scene-` belong to the cutscenes.
 */
export const SOUNDS = {
  // Buttons and cards
  click: 0.25, 'sound-on': 0.4, toss: 0.4,
  // Your own moves
  build: 0.6, upgrade: 0.55, repair: 0.5, coins: 0.5, contract: 0.55, 'claim-islet': 0.6, station: 0.5, net: 0.5,
  'dice-bounce': 0.6, 'dice-win': 0.5, 'dice-lose': 0.5,
  // The rivals' moves
  'rival-build': 0.45, 'rival-step': 0.3, 'rival-goal': 0.5,
  // What happens in the match
  goal: 0.55, damage: 0.65, nightfall: 0.45, victory: 0.7, defeat: 0.65,
  'doom-warning': 0.65, lightning: 0.8, storm: 0.65,
  // Weapons and shields
  'laser-charge': 0.6, 'laser-fire': 0.75, 'laser-zap': 0.5, bombship: 0.5, fog: 0.55, shield: 0.5, miss: 0.55,
  'explosion-small': 0.65, 'explosion-big': 0.8,
  // Cutscenes
  'scene-calm': 0.55, 'scene-pling': 0.6, 'scene-spark': 0.5, 'scene-coffee': 0.55, 'scene-kaboom': 0.85, 'scene-mad-laugh': 0.6,
  'scene-quake': 0.75, 'scene-suspense': 0.6, 'scene-button': 0.6, 'scene-doomray': 0.65,
} as const;

export type SoundName = keyof typeof SOUNDS;

export interface PlayOptions {
  /** Seconds to wait before the sound starts. */
  delay?: number;
  /** Playback speed, which also moves the pitch. */
  rate?: number;
  /** Fits the sound to this many seconds by changing its speed a little. */
  fit?: number;
  /** Louder or softer than the usual mix. */
  volume?: number;
}

/** A sound that loads this many seconds too late is dropped, because it would no longer match what is on the screen. */
const LATEST = 0.35;

const isSceneSound = (name: SoundName) => name.startsWith('scene-');

/** Loads and plays the sound effects. Audio is optional: without it, or without a file, the game is just silent. */
export class GameSounds {
  private context?: AudioContext;
  private readonly buffers = new Map<SoundName, Promise<AudioBuffer | null>>();

  /** Plays a sound and returns a function that cuts it off. */
  play(name: SoundName, options: PlayOptions = {}): () => void {
    let gain: GainNode | undefined, stopped = false;
    const context = this.open();
    if (context) {
      const at = context.currentTime + (options.delay ?? 0);
      void this.load(name, context).then((buffer) => {
        if (!buffer || stopped || context.currentTime - at > LATEST) return;
        gain = context.createGain();
        gain.gain.value = SOUNDS[name] * (options.volume ?? 1);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = options.fit ? Math.min(1.25, Math.max(0.8, buffer.duration / options.fit)) : options.rate ?? 1;
        source.connect(gain).connect(context.destination);
        source.start(Math.max(at, context.currentTime));
      });
    }
    return () => { stopped = true; gain?.disconnect(); };
  }

  /** Fetches the cutscene sounds, which are left out until a scene is about to play. */
  loadScenes(): void {
    const context = this.open();
    if (context) this.loadAll(context, isSceneSound);
  }

  close(): void {
    void this.context?.close().catch(() => undefined);
    this.context = undefined;
    this.buffers.clear();
  }

  /** Browsers want a tap before they allow sound, so the first sound played opens the context and fetches the rest. */
  private open(): AudioContext | null {
    if (typeof AudioContext === 'undefined') return null;
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.loadAll(this.context, (name) => !isSceneSound(name));
      }
      if (this.context.state === 'suspended') void this.context.resume().catch(() => undefined);
      return this.context;
    } catch {
      return null;
    }
  }

  private loadAll(context: AudioContext, wanted: (name: SoundName) => boolean): void {
    for (const name of Object.keys(SOUNDS) as SoundName[]) if (wanted(name)) void this.load(name, context);
  }

  private load(name: SoundName, context: AudioContext): Promise<AudioBuffer | null> {
    let buffer = this.buffers.get(name);
    if (!buffer) {
      buffer = fetch(`sounds/${name}.mp3`)
        .then((answer) => { if (!answer.ok) throw new Error(`${answer.status}`); return answer.arrayBuffer(); })
        .then((data) => context.decodeAudioData(data))
        .catch(() => { this.buffers.delete(name); return null; });
      this.buffers.set(name, buffer);
    }
    return buffer;
  }
}
