// node:sqlite 的替代品：内存里一份，同时写进手机的 IndexedDB。
// 只认服务端现有的这些 SQL；服务端以后改了语句，这里会直接报错，不会悄悄丢数据。
type Row = Record<string, any>;
type Write = { store: string; key: IDBValidKey | IDBKeyRange; value?: unknown };
type Op = {
  run?: (...a: any[]) => number | void;
  all?: (...a: any[]) => Row[];
};

let idb: IDBDatabase;
const loaded = new Set<string>();
const rooms = new Map<string, string>();
const history = new Map<string, Row[]>();
const saves = new Map<string, Map<string, Row>>();
const commands = new Map<string, Map<string, string>>();
const meta = new Set<string>();
// Store pack bodies lazily. On opening a room the server reads them synchronously.
const PACK = "pack:";
const packKeys = new Map<string, number>();
const packs = new Map<string, { body: string; at: number }>();
const packsIn = (text: string) =>
  new Set(
    [...text.matchAll(/mod-([0-9a-f]{16})-|\/api\/packs\/([0-9a-f]{16})/g)].map(
      (m) => m[1] ?? m[2],
    ),
  );
let undo: (() => void)[] | null = null;
let staged: Write[] = [];
let pending: Write[] = [];
let flushing: Promise<boolean> | null = null;
let failed: () => void;

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

export async function openStorage(onFailure: () => void) {
  failed = onFailure;
  const request = indexedDB.open("nomad-offline", 1);
  request.onupgradeneeded = () => {
    for (const name of ["rooms", "history", "saves", "meta", "commands"])
      request.result.createObjectStore(name);
  };
  idb = await done(request);
  const tx = idb.transaction(["rooms", "meta"]);
  // Server room creation also checks for id collisions. Keep room snapshots
  // available, but read the (larger) history and save slots only on demand.
  const scan = (name: string, visit: (key: string, value: any) => void) =>
    new Promise<void>((resolve, reject) => {
      const cursor = tx.objectStore(name).openCursor();
      cursor.onerror = () => reject(cursor.error);
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return resolve();
        visit(String(row.key), row.value);
        row.continue();
      };
    });
  await Promise.all([
    scan("rooms", (key, body) => rooms.set(key, body)),
    scan("meta", (key, value) => {
      if (key.startsWith(PACK)) packKeys.set(key.slice(PACK.length), value.at);
      else meta.add(key);
    }),
  ]);
}

/** When a room is restored, load its validated packs before the synchronous server lookup. */
export async function loadHashes(hashes: Iterable<string>) {
  const wanted = [...new Set(hashes)].filter(
    (hash) => packKeys.has(hash) && !packs.has(hash),
  );
  if (!wanted.length) return;
  const store = idb.transaction("meta").objectStore("meta");
  const found = await Promise.all(
    wanted.map((hash) => done(store.get(PACK + hash))),
  );
  wanted.forEach((hash, i) => found[i] && packs.set(hash, found[i]));
}

/** 服务端同步读卡包，所以先把这段话里提到的读进内存。 */
export async function loadPacks(text: string) {
  await loadHashes(packsIn(text));
}

function tidyPacks(before: number) {
  const spare = new Set(
    [...packKeys].filter(([, at]) => at < before).map(([hash]) => hash),
  );
  for (const body of rooms.values()) {
    if (!spare.size) break;
    for (const hash of packsIn(body)) spare.delete(hash);
  }
  for (const hash of spare) {
    packs.delete(hash);
    packKeys.delete(hash);
    staged.push({ store: "meta", key: PACK + hash });
  }
  if (!undo) commit();
  return [...spare].map((hash) => ({ hash }));
}

/** 服务端同步读房间，所以先把要用的房间从 IndexedDB 读进内存。 */
export async function loadRoom(id: string) {
  if (loaded.has(id)) return;
  const body = rooms.get(id);
  if (body === undefined) return;
  const tx = idb.transaction(["history", "saves", "commands"]);
  const range = IDBKeyRange.bound([id], [id, []]);
  const [rows, slots, slotKeys, receipts] = await Promise.all([
    done(tx.objectStore("history").getAll(range)),
    done(tx.objectStore("saves").getAll(range)),
    done(tx.objectStore("saves").getAllKeys(range)),
    done(tx.objectStore("commands").getAll(range)),
  ]);
  await loadPacks(body);
  if (loaded.has(id)) return;
  loaded.add(id);
  commands.set(id, new Map(receipts));
  history.set(id, rows);
  saves.set(
    id,
    new Map(slotKeys.map((key, i) => [(key as string[])[1], slots[i]])),
  );
}

// Only expose results after their transaction commits. A failure leaves the
// synchronous cache ahead of disk, so this Worker must not resume or retry.
export const settled = () => flushing ?? Promise.resolve(true);

async function flush() {
  while (pending.length) {
    const writes = pending;
    pending = [];
    try {
      await new Promise<void>((ok, no) => {
        const tx = idb.transaction(
          ["rooms", "history", "saves", "meta", "commands"],
          "readwrite",
          {
            durability: "strict",
          } as IDBTransactionOptions,
        );
        tx.oncomplete = () => ok();
        tx.onabort = () => no(tx.error);
        try {
          for (const w of writes) {
            const store = tx.objectStore(w.store);
            if (w.value === undefined) store.delete(w.key);
            else store.put(w.value, w.key as IDBValidKey);
          }
        } catch (error) {
          // A synchronous exception does not automatically roll back puts
          // already enqueued in this transaction.
          tx.abort();
          no(error);
        }
      });
    } catch {
      pending = [];
      idb.close();
      failed();
      return false;
    }
  }
  flushing = null;
  return true;
}
function commit() {
  pending.push(...staged);
  staged = [];
  if (pending.length) flushing ??= Promise.resolve().then(flush);
}
function put<K, V>(map: Map<K, V>, key: K, value: V) {
  const had = map.has(key);
  const old = map.get(key)!;
  map.set(key, value);
  undo?.push(() => void (had ? map.set(key, old) : map.delete(key)));
  return !had;
}
function within<K, V>(map: Map<string, Map<K, V>>, id: string) {
  let inner = map.get(id);
  if (!inner) map.set(id, (inner = new Map()));
  return inner;
}
const claims = new Map<string, Row>();
const claimRows = (fits: (c: Row) => boolean) =>
  [...claims.values()].filter(fits);
const none: Op = { run: () => 0, all: () => [] };

const statements: Record<string, Op> = {
  // 房间
  "SELECT body FROM rooms WHERE id=?": {
    all: (id) => (rooms.has(id) ? [{ body: rooms.get(id) }] : []),
  },
  "INSERT INTO rooms VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,body=excluded.body,updated_at=excluded.updated_at":
    {
      run: (id, _revision, body) => {
        if (put(rooms, id, body)) {
          loaded.add(id);
          undo?.push(() => void loaded.delete(id));
        }
        staged.push({ store: "rooms", key: id, value: body });
      },
    },
  "SELECT count(*) AS total FROM rooms": { all: () => [{ total: rooms.size }] },
  // 指令回执用来核对断线重发。每条单独保存，冷启动后原编号可重放。
  "SELECT response FROM commands WHERE room_id=? AND player_id=? AND command_id=?":
    {
      all: (room, player, id) => {
        const response = commands.get(room)?.get(player + "|" + id);
        return response ? [{ response }] : [];
      },
    },
  "INSERT INTO commands VALUES(?,?,?,?)": {
    run: (room, player, id, response) => {
      const all = within(commands, room);
      put(all, player + "|" + id, response);
      const key = player + "|" + id;
      staged.push({
        store: "commands",
        key: [room, key],
        value: [key, response],
      });
    },
  },
  "SELECT COUNT(*) AS n FROM commands WHERE room_id=?": {
    all: (room) => [{ n: commands.get(room)?.size ?? 0 }],
  },
  // 复盘记录
  "SELECT MAX(seq) AS seq FROM room_history WHERE room_id=?": {
    all: (room) => [{ seq: history.get(room)?.at(-1)?.seq ?? null }],
  },
  "INSERT INTO room_history VALUES(?,?,?,?,?)": {
    run: (room, seq, kind, logLength, body) => {
      // at：这一步是几点走的，导出记录时用。
      const row = { seq, kind, logLength, body, at: Date.now() };
      put(history, room, [...(history.get(room) ?? []), row]);
      staged.push({ store: "history", key: [room, seq], value: row });
    },
  },
  "SELECT seq,kind,log_length AS logLength,body FROM room_history WHERE room_id=? ORDER BY seq":
    { all: (room) => history.get(room) ?? [] },
  // 存档位
  "SELECT COUNT(*) AS n FROM room_saves WHERE room_id=?": {
    all: (room) => [{ n: saves.get(room)?.size ?? 0 }],
  },
  "SELECT summary FROM room_saves WHERE room_id=? ORDER BY created_at DESC,id":
    {
      all: (room) =>
        [...(saves.get(room) ?? [])]
          .sort(
            ([a, x], [b, y]) =>
              y.createdAt.localeCompare(x.createdAt) || a.localeCompare(b),
          )
          .map(([, row]) => row),
    },
  "SELECT body FROM room_saves WHERE room_id=? AND id=?": {
    all: (room, id) => {
      const row = saves.get(room)?.get(id);
      return row ? [row] : [];
    },
  },
  "INSERT INTO room_saves VALUES(?,?,?,?,?)": {
    run: (id, room, createdAt, summary, body) => {
      const row = { createdAt, summary, body };
      put(within(saves, room), id, row);
      staged.push({ store: "saves", key: [room, id], value: row });
    },
  },
  "DELETE FROM room_saves WHERE room_id=? AND id=?": {
    run: (room, id) => {
      const slots = saves.get(room);
      const row = slots?.get(id);
      if (!slots || !row) return 0;
      slots.delete(id);
      undo?.push(() => void slots.set(id, row));
      staged.push({ store: "saves", key: [room, id] });
    },
  },
  // 创作台的卡包
  "SELECT 1 FROM packs WHERE hash=?": {
    all: (hash) => (packKeys.has(hash) ? [{ 1: 1 }] : []),
  },
  "SELECT body FROM packs WHERE hash=?": {
    all: (hash) => {
      const pack = packs.get(hash);
      return pack ? [{ body: pack.body }] : [];
    },
  },
  "INSERT OR IGNORE INTO packs VALUES(?,?,?)": {
    run: (hash, body, at) => {
      if (packKeys.has(hash)) return 0;
      put(packs, hash, { body, at });
      put(packKeys, hash, at);
      staged.push({ store: "meta", key: PACK + hash, value: { body, at } });
    },
  },
  "SELECT COUNT(*) AS n FROM packs": { all: () => [{ n: packKeys.size }] },
  "UPDATE packs SET created_at=? WHERE hash=? AND created_at<?": {
    run: (at, hash, before) => {
      const pack = packs.get(hash);
      if (!pack || pack.at >= before) return 0;
      const value = { ...pack, at };
      put(packs, hash, value);
      put(packKeys, hash, at);
      staged.push({ store: "meta", key: PACK + hash, value });
    },
  },
  "SELECT json_extract(body, ?) AS data FROM packs WHERE hash=?": {
    all: (path, hash) => {
      const pack = packs.get(hash);
      return pack
        ? [
            {
              data:
                JSON.parse(pack.body).images?.[
                  path.slice("$.images.".length)
                ] ?? null,
            },
          ]
        : [];
    },
  },
  [`DELETE FROM packs WHERE created_at<? AND NOT EXISTS (SELECT 1 FROM rooms WHERE instr(rooms.body,'"mod-'||packs.hash||'-')>0) RETURNING hash`]:
    { all: tidyPacks },
  // 人机问候只说一次
  "INSERT OR IGNORE INTO metadata(key,value) VALUES(?, '1')": {
    run: (key) => {
      if (meta.has(key)) return 0;
      meta.add(key);
      undo?.push(() => void meta.delete(key));
      staged.push({ store: "meta", key, value: "1" });
    },
  },
  // 没有招募、匹配和来信
  "INSERT INTO public_rooms VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body":
    none,
  "DELETE FROM public_rooms WHERE id=?": none,
  "SELECT body FROM public_rooms ORDER BY created_at,id LIMIT 1000": none,
  "SELECT body FROM match_tickets WHERE token_hash=?": none,
  "SELECT rowid AS sequence,body FROM match_tickets WHERE status IN ('waiting','matched') ORDER BY rowid":
    none,
  "DELETE FROM match_tickets WHERE (status IN ('joined','expired') AND updated_at<?) OR (status='cancelled' AND updated_at<?)":
    none,
  // The server checks for pending claims on connection. No external peers are admitted.
  "SELECT body FROM seat_claims WHERE token_hash=?": {
    all: (key) => claimRows((c) => c.key === key),
  },
  "SELECT body FROM seat_claims WHERE status='pending' AND json_extract(body,'$.id')=?":
    {
      all: (id) =>
        claimRows(
          (c) => c.status === "pending" && JSON.parse(c.body).id === id,
        ),
    },
  "INSERT INTO seat_claims VALUES(?,?,?,?,?) ON CONFLICT(token_hash) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at,status=excluded.status":
    {
      run: (key, room, body, updated, status) =>
        void put(claims, key, { key, room, body, updated, status }),
    },
  "SELECT body FROM seat_claims WHERE status='pending'": {
    all: () => claimRows((c) => c.status === "pending"),
  },
  "SELECT body FROM seat_claims WHERE status='pending' AND room_id=?": {
    all: (room) => claimRows((c) => c.status === "pending" && c.room === room),
  },
  "SELECT body FROM seat_claims WHERE room_id=? AND status='approved'": {
    all: (room) => claimRows((c) => c.status === "approved" && c.room === room),
  },
  "DELETE FROM seat_claims WHERE status!='pending' AND updated_at<?": {
    run: (before) => {
      for (const c of [...claims.values()])
        if (c.status !== "pending" && c.updated < before) claims.delete(c.key);
    },
  },
};

export class DatabaseSync {
  get isTransaction() {
    return !!undo;
  }
  exec(sql: string) {
    if (sql.startsWith("BEGIN")) undo = [];
    else if (sql === "COMMIT") {
      undo = null;
      commit();
    } else if (sql === "ROLLBACK") {
      for (const back of undo!.reverse()) back();
      undo = null;
      staged = [];
    }
  }
  prepare(sql: string) {
    const op = statements[sql.replace(/\s+/g, " ").trim()];
    if (!op) throw new Error("单机版不支持的存档语句：" + sql);
    return {
      run(...args: any[]) {
        const changes = op.run!(...args) ?? 1;
        if (!undo) commit();
        return { changes };
      },
      get: (...args: any[]) => op.all!(...args)[0],
      all: (...args: any[]) => op.all!(...args),
    };
  }
  close() {}
}
export const backup = async () => {
  throw new Error("单机版没有备份");
};
