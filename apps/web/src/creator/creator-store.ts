/**
 * What the creator keeps beside the drafts themselves: earlier versions,
 * deleted drafts, the clipboard and the author's own blocks. A database of
 * its own, so that older builds still open the one with drafts and packs.
 */
type Name = "versions" | "pictures" | "bin" | "kept";
let opened: Promise<IDBDatabase> | undefined;
function open() {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("nomad-creator", 1);
    request.onupgradeneeded = () => {
      for (const name of ["versions", "pictures", "bin", "kept"])
        request.result.createObjectStore(name);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  opened.catch(() => (opened = undefined));
  return opened;
}
async function run<T>(
  name: Name,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const request = work(tx.objectStore(name));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? request.error);
  });
}
export const box = {
  keys: (name: Name) =>
    run(name, "readonly", (s) => s.getAllKeys()) as Promise<string[]>,
  /** Everything whose key starts with `start`, oldest first. */
  under: <T>(name: Name, start: string) =>
    run(name, "readonly", (s) =>
      s.getAll(IDBKeyRange.bound(start, `${start}\uffff`)),
    ) as Promise<T[]>,
  add: (name: Name, key: string, value: unknown) =>
    run(name, "readwrite", (s) => s.add(value, key)),
  get: <T>(name: Name, key: string) =>
    run(name, "readonly", (s) => s.get(key)) as Promise<T | undefined>,
  put: (name: Name, key: string, value: unknown) =>
    run(name, "readwrite", (s) => s.put(value, key)),
  drop: (name: Name, key: string) =>
    run(name, "readwrite", (s) => s.delete(key)),
};

/** Read media and versions one at a time. Never expand every old picture in memory. */
export async function historySpace() {
  const db = await open();
  return new Promise<{ versions: number; media: number }>((resolve, reject) => {
    const sizes = { versions: 0, media: 0 };
    const tx = db.transaction(["versions", "pictures"]);
    tx.oncomplete = () => resolve(sizes);
    tx.onabort = () => reject(tx.error);
    for (const name of ["versions", "pictures"] as const) {
      const rows = tx.objectStore(name).openCursor();
      rows.onsuccess = () => {
        const row = rows.result;
        if (!row) return;
        if (name === "pictures") sizes.media += new Blob([row.value]).size;
        else sizes.versions += new Blob([JSON.stringify(row.value)]).size;
        row.continue();
      };
    }
  });
}

/** A restored history must not leave half its pictures or versions behind. */
export async function addHistory(
  versions: [string, unknown][],
  media: Record<string, string>,
) {
  const db = await open();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["versions", "pictures"], "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? Error("版本里的图片或音效有冲突"));
    try {
      const pictures = tx.objectStore("pictures");
      for (const [ref, data] of Object.entries(media)) {
        const old = pictures.get(ref);
        old.onsuccess = () => {
          if (old.result === undefined) pictures.add(data, ref);
          else if (old.result !== data) tx.abort();
        };
      }
      for (const [key, value] of versions)
        tx.objectStore("versions").add(value, key);
    } catch (e) {
      tx.abort();
      reject(e);
    }
  });
}
