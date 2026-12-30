import { beforeEach, expect, it, vi } from "vitest";

/** Just enough IndexedDB for the phone's storage: whole stores in memory. */
const disk: Record<string, Map<unknown, any>> = {};
const later = (request: any, result?: unknown) => {
  setTimeout(() => {
    request.result = result;
    request.onsuccess?.();
  }, 1);
  return request;
};
const store = (name: string) => ({
  get: (key: unknown) => later({}, disk[name].get(key)),
  getAll: () => later({}, []),
  getAllKeys: () => later({}, []),
  count: (key: unknown) => later({}, disk[name].has(key) ? 1 : 0),
  put: (value: unknown, key: unknown) => disk[name].set(key, value),
  delete: (key: unknown) => disk[name].delete(key),
  openCursor() {
    const rows = [...disk[name]];
    const request: any = {};
    const next = () => {
      const row = rows.shift();
      later(request, row && { key: row[0], value: row[1], continue: next });
    };
    next();
    return request;
  },
});
const db = {
  close() {},
  transaction() {
    const tx: any = { objectStore: store };
    setTimeout(() => tx.oncomplete?.(), 2);
    return tx;
  },
};

const PACK = "0123456789abcdef";
const SPARE = "fedcba9876543210";
const body = JSON.stringify({ fanCards: ["mod-" + PACK + "-card"] });
beforeEach(() => {
  vi.resetModules();
  for (const name of ["rooms", "history", "saves", "meta"])
    disk[name] = new Map();
  // Both packs came to this phone long ago.
  for (const hash of [PACK, SPARE])
    disk.meta.set("pack:" + hash, { body: "{}", at: 1 });
  disk.rooms.set("OLD001", "{}");
  vi.stubGlobal("indexedDB", { open: () => later({}, db) });
  vi.stubGlobal("IDBKeyRange", { bound: () => ({}) });
});
const open = async () => {
  const phone = await import("../deploy/android/full/host/database.ts");
  await phone.openStorage(() => {
    throw Error("写入失败");
  });
  return phone;
};
const kept = (hash: string) => disk.meta.has("pack:" + hash);

it("导入后还没打开的对局，删别的对局时留着它的卡包", async () => {
  const phone = await open();
  disk.rooms.set("NEW001", body);
  await phone.roomAdded("NEW001");
  await phone.removeRoom("OLD001");
  await phone.settled();
  expect(kept(PACK)).toBe(true);
  expect(kept(SPARE)).toBe(false);
});

it("导入的对局还在读时先不清理，读好再清", async () => {
  const phone = await open();
  disk.rooms.set("NEW001", body);
  let release = () => {};
  const get = store("rooms").get;
  const held = vi.spyOn(db, "transaction").mockImplementationOnce(() => ({
    objectStore: () => ({
      get(key: unknown) {
        const request: any = {};
        release = () => {
          const real = get(key);
          real.onsuccess = () => {
            request.result = real.result;
            request.onsuccess();
          };
        };
        return request;
      },
    }),
  }));
  const reading = phone.roomAdded("NEW001");
  held.mockRestore();
  await phone.removeRoom("OLD001");
  await phone.settled();
  expect(kept(PACK) && kept(SPARE)).toBe(true);
  release();
  await reading;
  disk.rooms.set("OLD002", "{}");
  await phone.roomAdded("OLD002");
  await phone.removeRoom("OLD002");
  await phone.settled();
  expect(kept(PACK)).toBe(true);
  expect(kept(SPARE)).toBe(false);
});

it("用到卡包的对局也删掉后，卡包跟着清理", async () => {
  const phone = await open();
  disk.rooms.set("NEW001", body);
  await phone.roomAdded("NEW001");
  await phone.removeRoom("NEW001");
  await phone.settled();
  expect(kept(PACK)).toBe(false);
  expect(disk.rooms.has("NEW001")).toBe(false);
});
