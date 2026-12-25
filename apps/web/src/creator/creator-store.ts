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
  get: <T>(name: Name, key: string) =>
    run(name, "readonly", (s) => s.get(key)) as Promise<T | undefined>,
  put: (name: Name, key: string, value: unknown) =>
    run(name, "readwrite", (s) => s.put(value, key)),
  drop: (name: Name, key: string) =>
    run(name, "readwrite", (s) => s.delete(key)),
};
