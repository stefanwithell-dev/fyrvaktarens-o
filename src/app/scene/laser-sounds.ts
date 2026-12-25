/** The hum and crackle while the lantern charges, rising until the shot. */
export function playLaserCharge(ctx: AudioContext, out: AudioNode, ms: number): void {
  const now = ctx.currentTime;
  const end = now + ms / 1000;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.16, end);
  gain.gain.linearRampToValueAtTime(0.0001, end + 0.04);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(260, now);
  filter.frequency.exponentialRampToValueAtTime(4200, end);
  filter.connect(gain).connect(out);
  for (const [from, to] of [[55, 330], [55.8, 333], [110, 990]]) {
    const tone = ctx.createOscillator();
    tone.type = 'sawtooth';
    tone.frequency.setValueAtTime(from, now);
    tone.frequency.exponentialRampToValueAtTime(to, end);
    tone.connect(filter);
    tone.start(now);
    tone.stop(end + 0.05);
  }
  // Snaps from the coils, closer together towards the end.
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * ms / 1000), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  let snap = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const share = index / samples.length;
    snap = Math.random() < 0.0004 + share * 0.0016 ? 1 : snap * 0.985;
    samples[index] = (Math.random() * 2 - 1) * snap * (0.3 + share * 0.7);
  }
  const crackle = ctx.createBufferSource();
  crackle.buffer = buffer;
  const thin = ctx.createBiquadFilter();
  thin.type = 'highpass';
  thin.frequency.value = 1800;
  const level = ctx.createGain();
  level.gain.value = 0.5;
  crackle.connect(thin).connect(level).connect(out);
  crackle.start(now);
}

/** The shot: a falling zap with a thump under it, and a hum for as long as the beam flies. */
export function playLaserFire(ctx: AudioContext, out: AudioNode, ms: number): void {
  const now = ctx.currentTime;
  const long = ms / 1000;
  for (const [type, from, to, loud] of [['sawtooth', 2400, 150, 0.2], ['square', 1200, 74, 0.1], ['sine', 160, 38, 0.5]] as const) {
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.type = type;
    tone.frequency.setValueAtTime(from, now);
    tone.frequency.exponentialRampToValueAtTime(to, now + 0.42);
    gain.gain.setValueAtTime(loud, now);
    gain.gain.exponentialRampToValueAtTime(loud * 0.18, now + 0.5);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + long + 0.45);
    tone.connect(gain).connect(out);
    tone.start(now);
    tone.stop(now + long + 0.5);
  }
}
