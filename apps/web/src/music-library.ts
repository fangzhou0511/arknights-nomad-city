import {
  readResourcePackDownloads,
  type ResourcePackDownloads,
} from "../../../packages/shared/resource-pack.ts";
import type { MusicTrack } from "./audio-config.ts";
import {
  check,
  checkVersion,
  limit,
  readAlbum,
  readPack,
  type MusicPack,
  type Album,
} from "./music-pack.ts";
import catalog from "./music-releases.json";

export type Release = {
  album: Album;
  hash: string;
  bytes: number;
  downloads: ResourcePackDownloads;
};
export function release(input: unknown): Release {
  const item = input as Release;
  const album = readAlbum(item?.album);
  check(
    typeof item.hash === "string" &&
      /^[a-f0-9]{64}$/.test(item.hash) &&
      Number.isSafeInteger(item.bytes) &&
      item.bytes > 0 &&
      item.bytes <= limit,
    "唱片目录校验失败。",
  );
  return {
    album,
    hash: item.hash,
    bytes: item.bytes,
    downloads: readResourcePackDownloads(item.downloads),
  };
}
export type RecordTrack = MusicTrack & { seconds?: number; album: string };
export type Disc = {
  id: string;
  title: string;
  version: number;
  enabled: boolean;
  bytes: number;
  tracks: RecordTrack[];
};
type List = { id: string; title: string; ids: string[] };
type Options = {
  scope: string;
  shuffle: boolean;
  disabled: string[];
  lists: List[];
};
const prefsKey = "nomad:records:1";
function options(): Options {
  const fresh = {
    scope: "mix",
    shuffle: false,
    disabled: [],
    lists: [{ id: "favorites", title: "我的收藏", ids: [] }],
  };
  try {
    const o = JSON.parse(localStorage.getItem(prefsKey) ?? "null") as Options;
    if (
      typeof o?.scope === "string" &&
      typeof o.shuffle === "boolean" &&
      Array.isArray(o.disabled) &&
      o.lists[0].id === "favorites" &&
      o.lists.every((l) => typeof l.title === "string" && Array.isArray(l.ids))
    )
      return o;
  } catch {
    /* Private windows may not offer persistent storage. */
  }
  return fresh;
}
function transaction<T>(
  write: boolean,
  action: (store: IDBObjectStore) => IDBRequest<T>,
) {
  return new Promise<T>((resolve, reject) => {
    const opening = indexedDB.open("nomad-records", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("albums");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      try {
        const tx = db.transaction("albums", write ? "readwrite" : "readonly");
        const req = action(tx.objectStore("albums"));
        tx.oncomplete = () => resolve(req.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}
async function unpack(file: File): Promise<MusicPack> {
  check(file.size <= limit && file.size > 0, "请选择不超过 128 MB 的 ZIP。");
  const free = await navigator.storage?.estimate?.().catch(() => undefined);
  if (free?.quota && free.usage !== undefined)
    check(
      free.quota - free.usage >= file.size,
      "可用空间不足，请先释放存储空间。",
    );
  async function localRead() {
    return readPack(new Uint8Array(await file.arrayBuffer()));
  }
  // Offline WebViews can allow app assets but decline module worker requests.
  if (typeof Worker === "undefined") return localRead();
  return new Promise((resolve, reject) => {
    let reader: Worker;
    try {
      reader = new Worker(new URL("./music-pack.worker.ts", import.meta.url), {
        type: "module",
      });
    } catch {
      resolve(localRead());
      return;
    }
    const timer = setTimeout(() => {
      reader.terminate();
      reject(Error("读取超时，请重新导入。"));
    }, 90000);
    function end() {
      clearTimeout(timer);
      reader.terminate();
    }
    reader.onmessage = ({ data }) => {
      end();
      if (data.error) reject(Error(data.error));
      else resolve(data.pack);
    };
    reader.onerror = (event) => {
      event.preventDefault();
      end();
      resolve(localRead());
    };
    reader.postMessage(file);
  });
}
async function playable(blob: Blob, seconds: number) {
  const audio = new Audio(),
    url = URL.createObjectURL(blob);
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () =>
        reject(Error("有曲目无法播放或时长不符，请重新打包。"));
      const timer = setTimeout(fail, 12000);
      audio.onloadedmetadata = () => {
        clearTimeout(timer);
        if (Math.abs(audio.duration - seconds) < Math.max(3, seconds * 0.03))
          resolve();
        else fail();
      };
      audio.onerror = () => {
        clearTimeout(timer);
        fail();
      };
      audio.preload = "metadata";
      audio.src = url;
      audio.load();
    });
  } finally {
    audio.onerror = null;
    audio.onloadedmetadata = null;
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
  }
}
export function playlist(discs: Disc[], prefs: Options, scope = prefs.scope) {
  const enabled = discs.filter((d) => d.enabled);
  if (scope === "mix") return enabled.flatMap((d) => d.tracks);
  const list = prefs.lists.find((l) => l.id === scope);
  if (!list)
    return enabled.find((d) => "album:" + d.id === scope)?.tracks ?? [];
  const map = new Map(
    enabled.flatMap((d) => d.tracks.map((t) => [t.id, t] as const)),
  );
  return list.ids.flatMap((id) => map.get(id) ?? []);
}
const archiveKey = "nomad:releases:1";
function loadReleases() {
  const releases = new Map<string, Release>();
  const put = (r: Release) => {
    if ((releases.get(r.album.id)?.album.version ?? 0) < r.album.version)
      releases.set(r.album.id, r);
  };
  for (const r of catalog) put(release(r));
  try {
    for (const r of JSON.parse(localStorage.getItem(archiveKey) ?? "[]"))
      put(release(r));
  } catch {
    /* Keep shipped entries. */
  }
  return releases;
}
class MusicLibrary {
  prefs = options();
  releases = loadReleases();
  discs: Disc[] = [];
  queue: RecordTrack[] = [];

  private status = 0;
  private notify = () => {};
  private busy = false;
  snapshot = () => this.status;
  async open(tracks: MusicTrack[], notify: () => void) {
    this.notify = notify;
    this.discs = [
      {
        id: "base",
        title: "拓荒原声",
        version: 1,
        enabled: true,
        bytes: 0,
        tracks: tracks.map((t) => ({ ...t, album: "base" })),
      },
    ];
    try {
      const packs = await transaction<MusicPack[]>(false, (s) => s.getAll());
      for (const p of packs) this.mount(p);
    } catch {
      /* Storage unavailable: keep the built-in player working. */
    }
    this.refresh(false);
  }
  private refresh(save = true) {
    for (const disc of this.discs)
      disc.enabled =
        disc.id === "base" || !this.prefs.disabled.includes(disc.id);
    this.queue = playlist(this.discs, this.prefs);
    if (!this.queue.length) {
      this.prefs.scope = "mix";
      this.queue = playlist(this.discs, this.prefs);
    }
    if (save)
      try {
        localStorage.setItem(prefsKey, JSON.stringify(this.prefs));
      } catch {
        /* session only */
      }
    this.status++;
    this.notify();
  }
  private mount(pack: MusicPack) {
    const { id, title, version, tracks } = pack.album;
    const url = (file: string) => URL.createObjectURL(pack.files[file]);

    this.discs.push({
      id,
      title,
      version,
      bytes: pack.bytes,
      enabled: true,
      tracks: tracks.map((t) => ({
        id: "lp_" + id + "_" + t.id,
        title: t.title,
        album: id,
        seconds: t.seconds,
        src: url(t.audio + ".mp3"),
        cover: t.cover ? url(t.cover + ".jpg") : undefined,
      })),
    });
  }
  private eject(id: string) {
    const disc = this.discs.find((d) => d.id === id);
    if (!disc || id === "base") return;
    for (const t of disc.tracks) {
      URL.revokeObjectURL(t.src);
      if (t.cover) URL.revokeObjectURL(t.cover);
    }
    this.discs = this.discs.filter((d) => d !== disc);
  }
  private clean(id: string) {
    const has = new Set(this.discs.flatMap((d) => d.tracks.map((t) => t.id)));
    for (const list of this.prefs.lists)
      list.ids = list.ids.filter(
        (key) => !key.startsWith("lp_" + id + "_") || has.has(key),
      );
  }
  async remove(id: string) {
    check(id !== "base" && !this.busy, "请稍后再试。");
    this.busy = true;
    try {
      await transaction(true, (s) => s.delete(id));
      this.eject(id);
      this.clean(id);
      this.enable(id, true);
    } finally {
      this.busy = false;
    }
  }
  async import(file: File) {
    check(!this.busy, "正在读取唱片，请稍后再试。");
    this.busy = true;
    try {
      if (file.name.toLowerCase().endsWith(".json")) {
        check(file.size <= 256 * 1024, "唱片目录文件过大。");
        const json = JSON.parse(await file.text());
        const entries: Release[] = (Array.isArray(json) ? json : [json]).map(
          release,
        );
        check(
          entries.length > 0 && entries.length <= 50,
          "请选择含 1 至 50 张专辑的目录。",
        );
        const next = new Map(this.releases);
        for (const r of entries) {
          const old = next.get(r.album.id);
          if (old && old.album.version > r.album.version) continue;
          check(
            !old ||
              old.album.version !== r.album.version ||
              old.hash === r.hash,
            "目录与已登记的版本冲突。",
          );
          next.set(r.album.id, r);
        }
        localStorage.setItem(archiveKey, JSON.stringify([...next.values()]));
        this.releases = next;
        this.refresh();
        return { message: "已更新下载目录。", id: entries[0].album.id };
      }
      const p = await unpack(file);
      const { id, title, version } = p.album;
      const entry = this.releases.get(id);
      if (entry)
        check(version >= entry.album.version, "请导入下载目录里的最新版本。");
      if (entry && version === entry.album.version)
        check(
          p.hash === entry.hash && p.bytes === entry.bytes,
          "与下载目录的 SHA-256 不符，请重新下载。",
        );
      const prior = await transaction<MusicPack | undefined>(false, (s) =>
        s.get(id),
      );
      checkVersion(p, prior);
      for (const t of p.album.tracks)
        await playable(p.files[t.audio + ".mp3"], t.seconds);
      for (const [name, blob] of Object.entries(p.files)) {
        if (!name.endsWith(".jpg")) continue;
        const url = URL.createObjectURL(blob);
        try {
          const cover = new Image();
          cover.src = url;
          await cover.decode();
          check(cover.width <= 2048 && cover.height <= 2048, "封面尺寸过大。");
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      await transaction(true, (s) => {
        // Check again in the write transaction if another tab imported a newer version.
        const latest = s.get(id);
        latest.onsuccess = () => {
          if (latest.result?.hash !== prior?.hash) {
            s.transaction.abort();
            return;
          }
          s.put(p, id);
        };
        return latest;
      });
      this.eject(id);
      this.mount(p);
      this.clean(id);
      if (!prior) this.prefs.disabled.push(id);
      this.refresh();
      return {
        id,
        message:
          (prior ? "已更新" : "已导入") +
          "「" +
          title +
          "」" +
          (prior ? "。" : "，播放时自动启用。"),
      };
    } finally {
      this.busy = false;
    }
  }
  enable(id: string, on: boolean) {
    if (id === "base") return;
    this.prefs.disabled = this.prefs.disabled.filter((k) => k !== id);
    if (!on) this.prefs.disabled.push(id);
    this.refresh();
  }
  select(scope: string) {
    if (scope.startsWith("album:"))
      this.prefs.disabled = this.prefs.disabled.filter(
        (k) => k !== scope.slice(6),
      );
    this.prefs.scope = scope;
    this.refresh();
  }
  shuffle() {
    this.prefs.shuffle = !this.prefs.shuffle;
    this.refresh();
  }
  addList(title: string) {
    const id = "list:" + Date.now();
    this.prefs.lists.push({ id, title, ids: [] });
    this.refresh();
    return id;
  }
  removeList(id: string) {
    if (id === "favorites") return;
    this.prefs.lists = this.prefs.lists.filter((l) => l.id !== id);
    this.refresh();
  }
  toggle(listId: string, key: string) {
    const l = this.prefs.lists.find((l) => l.id === listId);
    if (!l) return;
    if (l.ids.includes(key)) l.ids = l.ids.filter((id) => id !== key);
    else l.ids.push(key);
    this.refresh();
  }
}
export const records = new MusicLibrary();
