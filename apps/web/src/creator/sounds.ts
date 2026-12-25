/** Turns the file an author picks into a small sound inside the pack. */
import {
  LIMITS,
  SOUND_NAME,
} from "../../../../packages/rules/src/mods/pack.ts";

/** What a sound too big to keep as it is gets cut down to. */
const SECONDS = 8;
const RATE = 22050;
/** File types every browser the game runs in can play as they are. */
const KEPT = ["audio/mpeg", "audio/ogg", "audio/wav", "audio/webm"];

function address(type: string, bytes: Uint8Array) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${type};base64,${btoa(text)}`;
}
/** One channel of 16-bit samples, the simplest file there is. */
export function wav(samples: Float32Array, rate = RATE): Uint8Array {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const word = (at: number, text: string) =>
    [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) =>
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true),
  );
  return new Uint8Array(view.buffer);
}
export async function openSound(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  // Read once in any case, so that a file nobody can play is not kept.
  const context = new OfflineAudioContext(1, 1, RATE);
  const sound = await context.decodeAudioData(bytes.slice(0)).catch(() => {
    throw new Error("这个文件放不出声音，换一个 MP3 或 WAV");
  });
  const type = file.type.split(";")[0].replace("audio/x-wav", "audio/wav");
  if (
    bytes.byteLength <= LIMITS.sound &&
    KEPT.includes(type) &&
    sound.duration <= SECONDS * 2
  )
    return address(type, new Uint8Array(bytes));
  const length = Math.ceil(Math.min(SECONDS, sound.duration) * RATE);
  const small = new OfflineAudioContext(1, Math.max(1, length), RATE);
  const source = small.createBufferSource();
  source.buffer = sound;
  source.connect(small.destination);
  source.start();
  const samples = (await small.startRendering()).getChannelData(0).slice();
  // Cut off in the middle, it ends softly instead of with a crack.
  const fade = Math.min(samples.length, RATE / 5);
  if (sound.duration > SECONDS)
    for (let i = 0; i < fade; i++) samples[samples.length - 1 - i] *= i / fade;
  return address("audio/wav", wav(samples));
}
/** A name for a sound, from the file it came in. */
export function soundName(file: string, taken: Record<string, string>) {
  const plain =
    file
      .replace(/\.[^.]*$/, "")
      .replace(/[^\p{L}\p{N}_-]/gu, "")
      .slice(0, 12) || "音效";
  let name = plain;
  for (let n = 2; Object.hasOwn(taken, name); n++) name = `${plain}-${n}`;
  return SOUND_NAME.test(name) ? name : "音效";
}
