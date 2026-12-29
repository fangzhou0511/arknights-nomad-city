/**
 * Music and voices in the Android app are played by the system's own player,
 * not the page's: after a return from another app the page's `<audio>` can
 * stay at "loading" for good, and nothing the page does brings it back. This
 * stands in for `Audio` with the few things audio.ts and role-voices.ts use.
 * The other end is Sounds.java.
 */
type Shell = {
  play(
    id: number,
    path: string,
    at: number,
    volume: number,
    loop: boolean,
    music: boolean,
  ): void;
  pause(id: number): void;
  seek(id: number, at: number): void;
  set(id: number, volume: number, loop: boolean): void;
  close(id: number): void;
};
const shell =
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { nomadSounds?: Shell }).nomadSounds;
const open = new Map<number, ShellAudio>();
let last = 0;
if (shell)
  (window as unknown as Record<string, unknown>).nomadSound = (
    id: number,
    what: string,
    at: number,
  ) => open.get(id)?.heard(what, at);

class ShellAudio extends EventTarget {
  paused = true;
  ended = false;
  error: { code: number } | null = null;
  preload = "";
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private id = 0;
  private file = "";
  private at = 0;
  private loud = 1;
  private again = false;
  private music: boolean;
  constructor(music: boolean) {
    super();
    this.music = music;
  }
  private tell(what: string) {
    this.dispatchEvent(new Event(what));
    if (what === "ended") this.onended?.();
    if (what === "error") this.onerror?.();
  }
  /** What the system's player says. */
  heard(what: string, at: number) {
    if (what === "error") {
      this.release();
      this.paused = true;
      this.error = { code: 4 };
      this.tell("error");
      return;
    }
    if (what === "ended") {
      this.paused = this.ended = true;
      this.at = 0;
      this.tell("ended");
      return;
    }
    this.at = at;
    if (what === "at") this.tell("timeupdate");
    else {
      this.paused = what === "pause";
      this.tell(what);
    }
  }
  private release() {
    if (!this.id) return;
    shell!.close(this.id);
    open.delete(this.id);
    this.id = 0;
  }
  getAttribute(name: string) {
    return name === "src" ? this.file || null : null;
  }
  removeAttribute(name: string) {
    if (name !== "src") return;
    this.release();
    this.file = "";
  }
  get src() {
    return this.file;
  }
  set src(file: string) {
    this.file = file;
    this.at = 0;
    this.load();
  }
  /** As `<audio>` does: whatever was open is dropped, and it stands still. */
  load() {
    this.release();
    this.paused = true;
    this.ended = false;
    this.error = null;
  }
  get currentTime() {
    return this.at;
  }
  set currentTime(at: number) {
    this.at = at;
    if (this.id) shell!.seek(this.id, at);
  }
  get volume() {
    return this.loud;
  }
  set volume(volume: number) {
    if (volume === this.loud) return;
    this.loud = volume;
    if (this.id) shell!.set(this.id, volume, this.again);
  }
  get loop() {
    return this.again;
  }
  set loop(loop: boolean) {
    if (loop === this.again) return;
    this.again = loop;
    if (this.id) shell!.set(this.id, this.loud, loop);
  }
  play() {
    if (!this.file) return Promise.reject(new Error("没有曲目"));
    if (this.error || this.ended) this.load();
    this.paused = false;
    if (!this.id) {
      this.id = ++last;
      open.set(this.id, this);
    }
    shell!.play(
      this.id,
      new URL(this.file, location.href).pathname,
      this.at,
      this.loud,
      this.again,
      this.music,
    );
    return Promise.resolve();
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    if (this.id) shell!.pause(this.id);
    queueMicrotask(() => this.tell("pause"));
  }
}

/** Files of an imported pack live in the page, so only the page can play them. */
const pageOnly = (src: string) => !shell || src.startsWith("blob:");
export const fits = (audio: HTMLAudioElement, src: string) =>
  audio instanceof ShellAudio !== pageOnly(src);
export function newAudio(src: string, music: boolean): HTMLAudioElement {
  return pageOnly(src)
    ? new Audio()
    : (new ShellAudio(music) as unknown as HTMLAudioElement);
}
/** For the run log of the app. */
export function logSound(what: string) {
  if (shell)
    window.dispatchEvent(new CustomEvent("nomad:sound", { detail: what }));
}
