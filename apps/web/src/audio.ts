import { records } from "./music-library.ts";
import {
  AUDIO_CUES,
  AUDIO_STORAGE_KEY,
  audioPreferences,
  musicTracks,
  adjacentTrack,
  type AudioCue,
  type AudioPreferences,
  type MusicTrack,
} from "./audio-config.ts";
import { RoleVoicePlayer, type RoleVoice } from "./role-voices.ts";
import { assetFetch, assetUrl } from "./resource-media.ts";
import { loadedPack } from "../../../packages/rules/src/mods/register.ts";

class GameAudio {
  private preferences: AudioPreferences;
  private context: AudioContext | null = null;
  private files = new Map<string, Promise<ArrayBuffer | null>>();
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private voices = new Set<AudioBufferSourceNode>();
  private listeners = new Set<() => void>();
  private lastSound = 0;
  private unlocked = false;
  private musicActivated = false;
  private musicDucked = false;
  private roleVoices = new RoleVoicePlayer(
    () => this.preferences,
    () => this.musicActivated,
    (enabled) => {
      this.musicDucked = enabled;
      if (this.musicElement)
        this.musicElement.volume =
          this.preferences.volume *
          this.preferences.musicVolume *
          (enabled ? 0.28 : 1);
    },
    (cue) => void this.play(cue),
  );
  private musicElement: HTMLAudioElement | null = null;
  private tracks: MusicTrack[] = [];
  private trackRequest: Promise<void> | null = null;
  private playback: "idle" | "loading" | "playing" | "paused" | "error" =
    "idle";
  musicSnapshot = () => this.playback;
  private setPlayback(value: typeof this.playback) {
    if (this.playback === value) return;
    this.playback = value;
    this.listeners.forEach((listener) => listener());
  }
  constructor() {
    let stored: unknown;
    try {
      stored = JSON.parse(localStorage.getItem(AUDIO_STORAGE_KEY) ?? "null");
    } catch {
      stored = null;
    }
    this.preferences = audioPreferences(stored);
    if (typeof document !== "undefined")
      document.addEventListener("visibilitychange", () => {
        this.syncMusic();
        this.roleVoices.refresh();
      });
  }
  snapshot = () => this.preferences;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  update(patch: Partial<AudioPreferences>) {
    this.preferences = audioPreferences({ ...this.preferences, ...patch });
    try {
      localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(this.preferences));
    } catch {
      /* Preferences still work for this visit. */
    }
    if (
      this.preferences.muted ||
      !this.preferences.effects ||
      this.preferences.volume === 0 ||
      this.preferences.effectsVolume === 0
    )
      for (const voice of this.voices) {
        try {
          voice.stop();
        } catch {
          /* Already ended. */
        }
      }
    this.syncMusic();
    this.roleVoices.refresh();
    this.listeners.forEach((listener) => listener());
  }
  async unlock() {
    // HTML media starts within the gesture, independently of Web Audio resume.
    this.musicActivated = true;
    this.syncMusic();
    try {
      this.context ??= new AudioContext();
      if (this.context.state === "suspended") await this.context.resume();
      this.unlocked = this.context.state === "running";
      this.syncMusic();
    } catch {
      this.unlocked = false;
    }
  }
  preload() {
    for (const file of new Set(
      Object.values(AUDIO_CUES).map((cue) => cue.file),
    ))
      if (!this.buffers.has(file)) this.file(file);
    void this.loadMusic();
    void this.roleVoices.load();
  }
  private file(file: string) {
    if (!this.files.has(file))
      this.files.set(
        file,
        assetFetch("/audio/sfx/" + file + ".mp3")
          .then((response) => (response.ok ? response.arrayBuffer() : null))
          .then((bytes) => {
            if (!bytes) this.files.delete(file);
            return bytes;
          })
          .catch(() => {
            this.files.delete(file);
            return null;
          }),
      );
    return this.files.get(file)!;
  }
  private buffer(file: string) {
    if (!this.buffers.has(file)) {
      const promise = this.file(file)
        .then(async (bytes) => {
          if (!bytes || !this.context) {
            this.buffers.delete(file);
            return null;
          }
          const decoded = await this.context.decodeAudioData(bytes.slice(0));
          // 解码完成后立即释放原始压缩字节流，避免双份音频内存驻留
          this.files.delete(file);
          return decoded;
        })
        .catch(() => {
          this.files.delete(file);
          this.buffers.delete(file);
          return null;
        });
      this.buffers.set(file, promise);
    }
    return this.buffers.get(file)!;
  }
  async play(cue: AudioCue) {
    const prefs = this.preferences;
    if (prefs.muted || !prefs.effects || !prefs.volume || !prefs.effectsVolume)
      return;
    if (!this.context || !this.unlocked) return;
    const now = performance.now();
    if (now - this.lastSound < 45) return;
    this.lastSound = now;
    const sound = AUDIO_CUES[cue],
      started = now;
    const buffer = await this.buffer(sound.file);
    if (
      !buffer ||
      !this.context ||
      performance.now() - started > 1200 ||
      this.preferences.muted ||
      !this.preferences.effects ||
      !this.preferences.volume ||
      !this.preferences.effectsVolume ||
      this.context.state !== "running"
    )
      return;
    if (this.voices.size >= 4) return;
    this.sound(buffer, sound.gain);
  }
  private sound(buffer: AudioBuffer, loudness: number) {
    const voice = this.context!.createBufferSource(),
      gain = this.context!.createGain();
    voice.buffer = buffer;
    gain.gain.value =
      this.preferences.volume * this.preferences.effectsVolume * loudness;
    voice.connect(gain);
    gain.connect(this.context!.destination);
    this.voices.add(voice);
    voice.onended = () => {
      this.voices.delete(voice);
      voice.disconnect();
      gain.disconnect();
    };
    voice.start();
  }
  /** A card pack's sound, by the `<pack>/<name>` its log entry carries. */
  playPack(id: string) {
    const cut = id.indexOf("/");
    const sounds = loadedPack(id.slice(0, cut))?.sounds;
    const name = id.slice(cut + 1);
    return sounds && Object.hasOwn(sounds, name)
      ? this.playData(sounds[name])
      : undefined;
  }
  /** Decoded straight from its address: nothing is fetched for it. */
  async playData(data: string, asked = false) {
    // Trying one out counts as the gesture that lets the page make sounds.
    if (asked) await this.unlock();
    const silent = () => {
      const { muted, effects, volume, effectsVolume } = this.preferences;
      return muted || !effects || !volume || !effectsVolume;
    };
    if (silent() || !this.context || !this.unlocked) return;
    if (!this.buffers.has(data)) {
      const text = atob(data.slice(data.indexOf(",") + 1));
      const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
      this.buffers.set(
        data,
        this.context.decodeAudioData(bytes.buffer).catch(() => null),
      );
    }
    const buffer = await this.buffers.get(data)!;
    if (!buffer || silent() || this.context.state !== "running") return;
    if (this.voices.size >= 6) return;
    this.sound(buffer, 0.8);
  }
  handleClick(event: MouseEvent) {
    const element = event.target;
    if (!(element instanceof Element)) return;
    const button = element.closest<HTMLElement>("button, [role=button]");
    if (
      !button ||
      button.matches(":disabled") ||
      button.getAttribute("aria-disabled") === "true" ||
      button.closest("[data-quiet-studio]") ||
      button.dataset.sound === "none"
    )
      return;
    const explicit = button.dataset.sound;
    const label = button.getAttribute("aria-label") ?? button.textContent ?? "";
    const cue: AudioCue =
      explicit && explicit in AUDIO_CUES
        ? (explicit as AudioCue)
        : /取消|返回|关闭|收起|退出|^×$/.test(label.trim())
          ? "back"
          : /盖放/.test(label)
            ? "cover"
            : /确认|准备|加入|创建|开始|盖放|领取|全屏体验/.test(label)
              ? "confirm"
              : button.matches(".hand-card, .action-button, [aria-pressed]")
                ? "select"
                : "click";
    // Resume from this click's user activation; do not autoplay on page load.
    void this.unlock().then(() => this.play(cue));
  }
  loadMusic() {
    this.trackRequest ??= assetFetch("/audio/music.json", { cache: "no-cache" })
      .then(async (response) => {
        if (!response.ok) return;
        const raw = await response.text();
        if (raw.length > 32768) return;
        return musicTracks(JSON.parse(raw), location.origin);
      })
      .catch(() => [])
      .then((base) =>
        records.open(base ?? [], () => {
          this.tracks = records.queue;
          if (
            this.tracks.length &&
            !this.tracks.some((t) => t.id === this.preferences.track)
          ) {
            this.update({ track: this.tracks[0].id });
          } else {
            this.syncMusic();
            this.listeners.forEach((listener) => listener());
          }
        }),
      );
    return this.trackRequest;
  }
  musicTracks() {
    return this.tracks;
  }
  playRoleVoices(voices: RoleVoice[]) {
    return this.roleVoices.play(voices);
  }
  private nextTrack(direction: -1 | 1) {
    if (records.prefs.shuffle && this.tracks.length > 1 && direction === 1) {
      const rest = this.tracks.filter((t) => t.id !== this.preferences.track);
      return rest[Math.floor(Math.random() * rest.length)];
    }
    return adjacentTrack(this.tracks, this.preferences.track, direction);
  }
  stepMusic(direction: -1 | 1) {
    const track = this.nextTrack(direction);
    if (!track) return;
    if (this.musicElement) this.musicElement.currentTime = 0;
    this.update({ track: track.id, music: true });
  }
  retryMusic() {
    this.musicElement?.load();
    return this.unlock();
  }
  private syncMusic() {
    const prefs = this.preferences;
    const track =
      this.tracks.find((track) => track.id === prefs.track) ?? this.tracks[0];
    if (
      !track ||
      !this.musicActivated ||
      prefs.muted ||
      !prefs.music ||
      document.hidden
    ) {
      this.musicElement?.pause();
      this.setPlayback(this.musicActivated ? "paused" : "idle");
      return;
    }
    if (!this.musicElement) {
      const audio = new Audio();
      this.musicElement = audio;
      audio.preload = "metadata";
      audio.addEventListener("playing", () => this.setPlayback("playing"));
      audio.addEventListener("pause", () => this.setPlayback("paused"));
      const waiting = () => {
        if (
          this.preferences.music &&
          !this.preferences.muted &&
          !document.hidden
        )
          this.setPlayback("loading");
      };
      audio.addEventListener("waiting", waiting);
      audio.addEventListener("loadstart", waiting);
      audio.addEventListener("error", () => this.setPlayback("error"));
      audio.addEventListener("ended", () => {
        if (
          this.preferences.music &&
          !this.preferences.muted &&
          !document.hidden
        )
          this.stepMusic(1);
      });
    }
    const element = this.musicElement;
    const source = assetUrl(track.src);
    if (element.getAttribute("src") !== source) {
      element.src = source;
      this.setPlayback("loading");
    }
    element.loop = prefs.musicMode === "repeat";
    element.volume =
      prefs.volume * prefs.musicVolume * (this.musicDucked ? 0.28 : 1);
    if (element.paused)
      void element.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        if (
          element.getAttribute("src") === source &&
          this.preferences.music &&
          !this.preferences.muted &&
          !document.hidden
        )
          this.setPlayback("error");
      });
  }
}
export const gameAudio = new GameAudio();
