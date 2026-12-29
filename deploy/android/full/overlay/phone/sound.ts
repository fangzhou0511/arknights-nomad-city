import type { AudioCue } from "../audio-config.ts";
// Original short envelopes. Each tap decays to silence before the buffer ends.
const notes: Partial<Record<AudioCue, number[]>> = {
  click: [1220, 720],
  place: [325],
  reward: [1190, 1570],
  build: [245, 185, 490],
  declare: [523, 659, 784, 1046],
  error: [330, 245],
  cover: [0, 0, 0],
};
const cache = new Map<string, AudioBuffer>();
export function effect(ctx: AudioContext, cue: AudioCue) {
  const chord = notes[cue];
  if (!chord) return;
  if (cache.has(cue)) return cache.get(cue);
  const rate = ctx.sampleRate,
    step = cue === "click" ? 0.009 : cue === "declare" ? 0.056 : 0.035;
  const length = cue === "declare" ? 0.18 : cue === "click" ? 0.025 : 0.08;
  const buffer = ctx.createBuffer(
    1,
    Math.ceil(rate * (step * chord.length + length)),
    rate,
  );
  const samples = buffer.getChannelData(0);
  chord.forEach((freq, i) => {
    let last = 0;
    for (let j = 0; j < rate * length; j++) {
      const t = j / rate,
        angle = 2 * Math.PI * freq * t;
      const noise = Math.random() * 2 - 1;
      const wave = freq
        ? Math.sin(angle) * 0.64 +
          Math.sin(angle * 2.03) * 0.16 +
          noise * 0.15 * Math.exp(-130 * t)
        : (noise - last) * 0.32;
      last = noise;
      samples[j + Math.floor(i * rate * step)] +=
        wave * Math.min(1, t * 650) * Math.pow(1 - t / length, 3) * 0.55;
    }
  });
  cache.set(cue, buffer);
  return buffer;
}
