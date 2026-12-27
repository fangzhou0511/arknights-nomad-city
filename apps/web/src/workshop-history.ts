import {
  packHash,
  readPack,
  type CardPack,
} from "../../../packages/rules/src/mods/pack.ts";
import type { WorkshopData } from "./diy.ts";

// Keep inactive versions out of the startup catalogue. Loading one must not by itself
// register cards, turn a borrowed pack into a local dependency or enable anything.
export type Revision = { hash: string; at: number };
export type Activity = { name: string; updated: number; past: Revision[] };
export const historyLimit = 5;
let opening: Promise<IDBDatabase> | undefined;
function open() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("nomad-workshop-history", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("copies");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  opening.catch(() => (opening = undefined));
  return opening;
}
function positive(n: number) {
  return Number.isSafeInteger(n) && n > 0 && n < 1e15;
}
export function knownActivity(data: Partial<WorkshopData>, names: Set<string>) {
  const seen = new Set<string>();
  const result: Activity[] = [];
  if (Array.isArray(data.activity))
    for (const item of data.activity) {
      if (
        !item ||
        !names.has(item.name) ||
        seen.has(item.name) ||
        !positive(item.updated)
      )
        continue;
      const past = Array.isArray(item.past)
        ? item.past
            .filter(
              (r) =>
                r &&
                typeof r.hash === "string" &&
                /^[0-9a-f]{16}$/.test(r.hash) &&
                positive(r.at),
            )
            .slice(0, historyLimit)
            .map(({ hash, at }) => ({ hash, at }))
        : [];
      result.push({ name: item.name, updated: item.updated, past });
      seen.add(item.name);
    }
  return result;
}
export function trackChanges(
  data: WorkshopData,
  names: string[],
  updates: { old: CardPack; next: CardPack }[],
) {
  if (!names.length && !updates.length) return;
  const now = Date.now();
  const index = new Map(data.activity?.map((row) => [row.name, row]));
  for (const name of names) index.set(name, { name, updated: now, past: [] });
  for (const { old, next } of updates) {
    const name = old.name.trim();
    const hash = packHash(old),
      active = packHash(next);
    const past = (index.get(name)?.past ?? []).filter(
      (r) => r.hash !== active && r.hash !== hash,
    );
    index.set(name, {
      name,
      updated: now,
      past: [{ hash, at: now }, ...past].slice(0, historyLimit),
    });
  }
  data.activity = [...index.values()];
}
async function write(packs: CardPack[], drop: string[]) {
  if (!packs.length && !drop.length) return;
  const db = await open();
  const items = packs.map((pack) => ({ key: packHash(pack), pack }));
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("copies", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(Error("无法保存旧版，请先检查设备存储空间"));
    const store = tx.objectStore("copies");
    try {
      for (const { key, pack } of items) store.put(pack, key);
      for (const key of drop) store.delete(key);
    } catch {
      tx.abort();
    }
  });
}
export const archive = (packs: CardPack[]) => write(packs, []);
export const pastHashes = (data: WorkshopData) =>
  data.activity?.flatMap((row) => row.past.map((r) => r.hash)) ?? [];
export async function pruneHistory(
  candidates: string[],
  current: () => WorkshopData,
) {
  if (!candidates.length) return;
  await open();
  const used = new Set(pastHashes(current()));
  await write(
    [],
    candidates.filter((hash) => !used.has(hash)),
  );
}
export async function loadRevision(name: string, hash: string) {
  const db = await open();
  const value = await new Promise<unknown>((resolve, reject) => {
    const get = db.transaction("copies").objectStore("copies").get(hash);
    get.onsuccess = () => resolve(get.result);
    get.onerror = () => reject(get.error);
  });
  if (!value) throw Error("没有找到这份旧版，请重新导入对应卡包");
  const pack = readPack(value);
  if (packHash(pack) !== hash || pack.name.trim() !== name)
    throw Error("版本内容与编号不符，请重新导入");
  return pack;
}
