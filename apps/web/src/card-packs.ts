import {
  packHash,
  readPack,
  type CardPack,
} from "../../../packages/rules/src/mods/pack.ts";
import {
  loadedPack,
  moduleId,
  packsOf,
  registerPack,
} from "../../../packages/rules/src/mods/register.ts";
import type { Draft } from "./creator/model.ts";
import { syncPackCards } from "../../../packages/shared/fan-cards.ts";
import { gameFetch } from "./transport.ts";

/**
 * Card packs in this browser. The pictures make them too big for
 * localStorage, so the packs of the workshop are kept in IndexedDB, by
 * their contents. Packs met in somebody else's room are only borrowed.
 */
const mine = new Set<string>();
export const isMyPack = (hash: string) => mine.has(hash);
export const packCards = (pack: CardPack, hash = packHash(pack)) =>
  pack.cards.map((card) => moduleId(hash, card.id));

let opened: Promise<IDBDatabase> | undefined;
function open() {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("nomad-card-packs", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("packs");
      request.result.createObjectStore("drafts");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  opened.catch(() => (opened = undefined));
  return opened;
}
type Shelf = "packs" | "drafts";
async function run<T>(
  shelf: Shelf,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(shelf, mode);
    const request = work(tx.objectStore(shelf));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? request.error);
  });
}
export class DraftConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DraftConflict";
  }
}

const DRAFT_CHANNEL = "nomad:creator-drafts";
export function watchDrafts(refresh: (id?: string) => void) {
  // Shared-storage notifications are optional. Saving always checks IndexedDB.
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(DRAFT_CHANNEL);
    channel.onmessage = (e) => refresh(e.data);
  } catch {
    // Older WebViews only check when the editor regains focus.
  }
  const focus = () => refresh();
  window.addEventListener("focus", focus);
  return () => {
    channel?.close();
    window.removeEventListener("focus", focus);
  };
}
function changed(id: string) {
  try {
    const channel = new BroadcastChannel(DRAFT_CHANNEL);
    channel.postMessage(id);
    channel.close();
  } catch {
    // A notification must not turn a committed save into a failure.
  }
}

/** updated tracks card edits, but tests, publishing and AI links can also change. */
export function sameDraft(a: Draft | undefined, b: Draft | undefined) {
  if (a === b) return true;
  if (!a || !b || a.updated !== b.updated) return false;
  // Don't serialize megabytes of base64 twice per keystroke batch.
  const media = (
    left: Record<string, string> = {},
    right: Record<string, string> = {},
  ) =>
    Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every((key) => left[key] === right[key]);
  const text = (d: Draft) =>
    JSON.stringify({
      ...d,
      ai: d.ai && { ...d.ai, news: undefined },
      pack: { ...d.pack, images: undefined, sounds: undefined },
    });
  return (
    media(a.pack.images, b.pack.images) &&
    media(a.pack.sounds, b.pack.sounds) &&
    text(a) === text(b)
  );
}

/** Compare and change the row within one readwrite transaction, even across tabs. */
async function compareDraft(
  id: string,
  expected: Draft | undefined,
  next: Draft | undefined,
) {
  const db = await open();
  if ((expected && expected.id !== id) || (next && next.id !== id))
    throw Error("草稿编号不一致");
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("drafts", "readwrite");
    const store = tx.objectStore("drafts");
    const row = store.get(id);
    let failure: unknown;
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(failure ?? tx.error ?? Error("草稿没有存下来"));
    row.onsuccess = () => {
      try {
        if (!sameDraft(row.result, expected)) {
          throw new DraftConflict(
            row.result ? "另一窗口已修改这份草稿" : "另一窗口已移除这份草稿",
          );
        }
        if (next) store.put(next, id);
        else store.delete(id);
      } catch (e) {
        failure = e;
        tx.abort();
      }
    };
  });
  changed(id);
}
export const shelf = {
  compareDraft,
  keys: (name: Shelf) =>
    run(name, "readonly", (s) => s.getAllKeys()) as Promise<string[]>,
  get: <T>(name: Shelf, key: string) =>
    run(name, "readonly", (s) => s.get(key)) as Promise<T | undefined>,
  put: (name: Shelf, key: string, value: unknown) =>
    run(name, "readwrite", (s) => s.put(value, key)),
  drop: (name: Shelf, key: string) =>
    run(name, "readwrite", (s) => s.delete(key)),
};

export function usePack(pack: CardPack) {
  const hash = registerPack(pack);
  syncPackCards();
  return hash;
}
/** Before the first screen: the workshop's own packs join the card tables. */
export async function loadMyPacks() {
  for (const hash of await shelf.keys("packs")) {
    try {
      const pack = await shelf.get<CardPack>("packs", hash);
      if (!pack) continue;
      mine.add(usePack(readPack(JSON.stringify(pack))));
    } catch (error) {
      // One broken pack must not keep the others, or the game, away.
      console.error(`卡包 ${hash} 无法读取`, error);
    }
  }
}
/** The catalogue lives in localStorage. Publish it only after all the
 * bodies are durable, and only claim ownership after both writes succeed. */
export async function storePacks<T>(
  packs: Map<string, CardPack>,
  publish: () => T,
  inUse: () => Set<string>,
) {
  if (!packs.size) return publish();
  const db = await open();
  const added: string[] = [];
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("packs", "readwrite");
    const store = tx.objectStore("packs");
    const keys = store.getAllKeys();
    keys.onsuccess = () => {
      try {
        for (const [hash, pack] of packs) {
          if (keys.result.includes(hash)) continue;
          store.add(pack, hash);
          added.push(hash);
        }
      } catch {
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(Error("卡包没有存下来，请检查浏览器存储空间"));
  });
  try {
    const result = publish();
    for (const hash of packs.keys()) mine.add(hash);
    return result;
  } catch (error) {
    const used = inUse();
    for (const hash of added)
      if (!used.has(hash)) await shelf.drop("packs", hash).catch(() => {});
    throw error;
  }
}
export async function forgetPack(hash: string) {
  await shelf.drop("packs", hash);
  mine.delete(hash);
}

export const missingPacks = (ids: readonly string[] | undefined) =>
  packsOf(ids ?? []).filter((hash) => !loadedPack(hash));
/** Fetches the packs a room uses before its table is shown. */
export async function fetchPacks(hashes: string[], signal?: AbortSignal) {
  for (const hash of hashes) {
    const response = await gameFetch(`/api/packs/${hash}`, {
      signal: signal ?? AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error("这个房间的卡包没有找到");
    const pack = readPack(await response.text());
    if (packHash(pack) !== hash) throw new Error("卡包内容与房间不一致");
    usePack(pack);
  }
}
/** Hands the chosen cards' packs to the server before the room is made. */
export async function sharePacks(ids: readonly string[]) {
  const hashes = packsOf(ids);
  if (!hashes.length) return;
  const check = await gameFetch("/api/packs/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hashes }),
    signal: AbortSignal.timeout(15000),
  });
  if (!check.ok) {
    const { error } = await check.json().catch(() => ({}));
    throw Error(error || "卡包核对失败，请稍后重试");
  }
  const missing = new Set<string>((await check.json()).missing);
  for (const hash of hashes) {
    if (!missing.has(hash)) continue;
    const pack = loadedPack(hash);
    if (!pack) throw new Error("卡包没有载入，请重新打开页面");
    const response = await gameFetch("/api/packs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pack),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({ error: "" }));
      throw new Error(
        error ||
          (response.status === 413
            ? "卡包超过上传大小限制"
            : "卡包上传失败，请重试"),
      );
    }
  }
}
