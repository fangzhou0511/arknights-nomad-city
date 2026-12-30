// 导出和导入一局：存档、每一步、存下的档，加上运行记录（journal.ts）和手机情况。
// 文件是压缩过的 JSON，电脑上用 测试工具/record.mjs 看。
import { flushJournal, note, readJournal, topWindow } from "./journal.ts";

/** rules：规则和服务端源码的指纹，联机时两边要一样。 */
declare const __BUILD__: {
  platform: import("../../../../packages/shared/platform.ts").PlatformBuild;
  version: string;
  commit: string;
  at: string;
  rules: string;
  rulesVersion: string;
};
export const BUILD = __BUILD__;
const FORMAT = "nomad-record";
type Shell = {
  device?(): string;
  shareFile?(name: string, base64: string): string;
  saveFile?(name: string, base64: string): string;
};
const shell = (window as any).nomadShell as Shell | undefined;

const finish = (tx: IDBTransaction) =>
  new Promise<void>((ok, no) => {
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => no(tx.error);
  });
async function games() {
  return new Promise<IDBDatabase>((ok, no) => {
    const open = indexedDB.open("nomad-city");
    open.onsuccess = () => ok(open.result);
    open.onerror = () => no(open.error);
  });
}
const whole = (id: string) => IDBKeyRange.bound([id], [id, []]);
/** 一局用到的创作台卡包，在同一个事务里接着读（database.ts 存的）。 */
export function readPacks(
  tx: IDBTransaction,
  room: string | undefined,
  found: (hash: string, body: string) => void,
) {
  for (const hash of new Set(
    [...(room ?? "").matchAll(/"mod-([0-9a-f]{16})-/g)].map((m) => m[1]),
  )) {
    const pack = tx.objectStore("meta").get("pack:" + hash);
    pack.onsuccess = () => pack.result && found(hash, pack.result.body);
  }
}

/** 一局在手机里的全部内容；没有这局时 room 是 undefined。 */
export async function readGame(id: string) {
  const db = await games();
  try {
    const tx = db.transaction(["rooms", "history", "saves", "meta"]);
    const room = tx.objectStore("rooms").get(id);
    const packs: Record<string, string> = {};
    room.onsuccess = () =>
      readPacks(tx, room.result, (hash, body) => (packs[hash] = body));
    const rows = tx.objectStore("history").getAll(whole(id));
    const saves = tx.objectStore("saves").getAll(whole(id));
    const keys = tx.objectStore("saves").getAllKeys(whole(id));
    await finish(tx);
    return {
      room: room.result === undefined ? undefined : JSON.parse(room.result),
      rows: rows.result as any[],
      packs,
      saves: saves.result.map((save, i) => ({
        id: (keys.result[i] as string[])[1],
        ...save,
      })) as any[],
    };
  } finally {
    db.close();
  }
}

/** 设置之类的小东西。席位凭证不带。 */
function settings() {
  const all: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    if (key.startsWith("nomad:") && !key.startsWith("nomad:seat:"))
      all[key] = localStorage
        .getItem(key)!
        .slice(0, key === "nomad:bot-trouble" ? 8000 : 300);
  }
  return all;
}
function phone() {
  let device: unknown;
  try {
    device = JSON.parse(shell?.device?.() ?? "null");
  } catch {
    device = null;
  }
  return {
    ...(device as object),
    ua: navigator.userAgent,
    cores: navigator.hardwareConcurrency,
    screen: [innerWidth, innerHeight, devicePixelRatio],
    look: document.documentElement.className,
  };
}

const packed = async (text: string) =>
  new Response(
    new Blob([text]).stream().pipeThrough(new CompressionStream("gzip")),
  ).blob();

export const withFriends = (room: any) =>
  room.seats.filter((s: any) => !s.bot).length > 1;

export async function makeRecord(id: string, words: string, feedback = true) {
  const { room, rows, saves, packs } = await readGame(id);
  if (!room) throw new Error("本机没有这局的记录");
  // 文件里有所有人的手牌，和朋友一起打的局没打完不给。
  if (withFriends(room) && room.game?.phase !== "finished" && !room.ended)
    throw new Error("和朋友的这局还没打完。记录里有所有人的手牌，打完才能导出");
  for (const seat of room.seats) delete seat.tokenHash;
  delete room.code66;
  delete room.access66;
  delete room.ask68;
  const free =
    feedback && (await navigator.storage?.estimate?.().catch(() => undefined));
  const record = {
    format: FORMAT,
    version: 1,
    at: new Date().toISOString(),
    app: BUILD,
    ...(feedback
      ? {
          words,
          phone: phone(),
          storage: free && { used: free.usage, most: free.quota },
          settings: settings(),
          page: { path: location.pathname, window: topWindow() },
          // 开局前十分钟起，才看得到这局是怎么开的。
          journal: await readJournal(Date.parse(room.createdAt) - 600_000),
        }
      : {}),
    room,
    rows,
    saves,
    // 用了自己做的卡，别人的手机没有，一起带上。
    ...(Object.keys(packs).length && { packs }),
  };
  const file = await packed(JSON.stringify(record));
  const now = new Date(),
    two = (n: number) => String(n).padStart(2, "0");
  const name = `游城拓荒-${feedback ? "反馈" : "对局"}-${id}-${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}-${now.getMilliseconds()}.json.gz`;
  return { name, file };
}

const base64 = (file: Blob) =>
  new Promise<string>((ok, no) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result).split(",")[1]);
    reader.onerror = () => no(reader.error);
    reader.readAsDataURL(file);
  });

/** how：share 打开系统的分享菜单，save 存进手机的下载文件夹。返回给人看的结果。 */
export async function exportRecord(
  id: string,
  words: string,
  how: "share" | "save",
  feedback = true,
) {
  note("导出记录", { room: id });
  const { name, file } = await makeRecord(id, words, feedback);
  const send = how === "share" ? shell?.shareFile : shell?.saveFile;
  if (!send) {
    // 电脑浏览器里试的时候走下载。
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    return "已下载 " + name;
  }
  const data = await base64(file);
  const problem =
    how === "share"
      ? shell!.shareFile!(name, data)
      : shell!.saveFile!(name, data);
  if (problem) throw new Error(problem);
  return how === "share" ? "" : `已存到 下载/游城拓荒V71/${name}`;
}

/** 读别人发来的一局，放进这台手机。 */
async function parseRecord(file: Blob, bundle = false) {
  if (file.size > 30_000_000) throw new Error("文件太大，不像是对局记录");
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  let record: any;
  try {
    const zipped = head[0] === 0x1f && head[1] === 0x8b;
    const reader = (
      zipped
        ? file.stream().pipeThrough(new DecompressionStream("gzip"))
        : file.stream()
    ).getReader();
    const decoder = new TextDecoder(),
      chunks: string[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if ((size += part.value.length) > 96000000) {
        await reader.cancel();
        throw Error("内容过大");
      }
      chunks.push(decoder.decode(part.value, { stream: true }));
    }
    record = JSON.parse(chunks.join("") + decoder.decode());
  } catch {
    throw new Error("这个文件读不出来，请选导出的 .json.gz 文件");
  }
  if (bundle && record?.format === "nomad-move/1") {
    if (
      !Array.isArray(record.items) ||
      !record.items.length ||
      record.items.length > 5000 ||
      record.items.some(
        (x: any) =>
          !x ||
          !Number.isInteger(x.group) ||
          x.group < 0 ||
          x.group > 5 ||
          typeof x.name !== "string" ||
          typeof x.kind !== "string",
      )
    )
      throw Error("无效的换机清单");
    return record;
  }
  const { room, rows, saves } = record ?? {};
  const good =
    record?.format === FORMAT &&
    record.version === 1 &&
    /^[A-Z0-9]{6}$/.test(room?.id) &&
    Array.isArray(room.seats) &&
    Array.isArray(rows) &&
    Array.isArray(saves) &&
    room.seats.every(
      (s: any) => typeof s?.id === "string" && typeof s.name === "string",
    ) &&
    room.seats.some((s: any) => s.id === room.hostId && !s.bot) &&
    rows.every(
      (r: any) =>
        Number.isSafeInteger(r?.seq) &&
        typeof r.kind === "string" &&
        typeof r.body === "string",
    ) &&
    saves.every(
      (s: any) =>
        typeof s?.id === "string" &&
        typeof s.summary === "string" &&
        typeof s.body === "string",
    );
  if (!good)
    throw new Error(
      record?.version > 1
        ? "这是更新的版本导出的，请先更新游戏"
        : "这不是导出的对局记录",
    );
  if (
    !room.game ||
    !Array.isArray(room.game.players) ||
    room.game.players.length < 1 ||
    room.game.players.length > 6 ||
    !Number.isSafeInteger(room.game.round) ||
    !room.game.players.every((p: any) =>
      room.seats.some((s: any) => s.id === p?.id),
    ) ||
    typeof room.createdAt !== "string" ||
    typeof room.game.phase !== "string"
  )
    throw Error("缺少有效的棋局数据");
  for (const s of saves) {
    JSON.parse(s.summary);
    JSON.parse(s.body);
  }
  return record;
}
async function existing67(room: any) {
  const db = await games();
  try {
    const req = db.transaction("rooms").objectStore("rooms").get(room.id);
    await finish(req.transaction!);
    if (!req.result) return false;
    const local = JSON.parse(req.result);
    if (local.createdAt !== room.createdAt || local.hostId !== room.hostId)
      throw Error("本机有同号的另一局，已保留原局");
    return true;
  } finally {
    db.close();
  }
}
const active68 = (id: string) =>
  location.pathname.includes("/room/" + id) ||
  (window as any).nomadTable?.get()?.room === id;
const unfinished68 = (r: any) =>
  withFriends(r) && r.game?.phase !== "finished" && !r.ended;
function summary68({ room, saves, rows }: any) {
  return {
    round: room.game.round,
    built: room.game.players.reduce(
      (n: number, p: any) => n + Object.keys(p.built || {}).length,
      0,
    ),
    saves: saves.length,
    time: room.updatedAt,
    steps: rows.length,
  };
}
export async function inspect67(file: Blob) {
  const data = await parseRecord(file, true);
  if (data.format === "nomad-move/1") return { bundle: data.items };
  const { room, saves, rows } = data,
    had = await existing67(room);
  const old = had ? await readGame(room.id) : null;
  const diverged =
    old &&
    rows
      .slice(0, old.rows.length)
      .some(
        (row: any, i: number) =>
          old.rows[i].body !== row.body || old.rows[i].kind !== row.kind,
      );
  return {
    id: room.id,
    had,
    names: room.seats.map((s: any) => s.name),
    mode: room.expert
      ? "感染者 · 企业家"
      : room.oripathy
        ? "感染者"
        : room.expansion
          ? "企业扩展"
          : "基础版",
    finished: room.game.phase === "finished",
    ...summary68(data),
    local: old && summary68(old),
    diverged,
    canUpdate:
      old &&
      !active68(room.id) &&
      !unfinished68(old.room) &&
      !unfinished68(room),
  };
}
export async function portable68(id: string) {
  const { file } = await makeRecord(id, "", false);
  return parseRecord(file);
}
export async function bundle68(items: any[], share: boolean) {
  const text = JSON.stringify({ format: "nomad-move/1", items });
  if (new Blob([text]).size > 96000000)
    throw Error("解压后超过 96 MB，请分批选择");
  const file = await packed(text);
  if (file.size > 30000000) throw Error("压缩后超过 30 MB，请分批选择");
  const name = "游城拓荒-换机-" + Date.now() + ".json.gz",
    body = await base64(file);
  const error = share
    ? shell!.shareFile!(name, body)
    : shell!.saveFile!(name, body);
  if (error) throw Error(error);
  return share ? "已打开系统分享" : "已保存到 下载/游城拓荒V71/" + name;
}
export async function importRecord(
  file: Blob,
  added: (id: string, replace: boolean, body: string) => void,
  choice = "keep",
) {
  const record = await parseRecord(file),
    { room } = record,
    original = room.id,
    had = await existing67(room);
  if (had && choice === "keep") return { id: original, had: true };
  const update = had && choice === "update",
    old = update ? await readGame(original) : null;
  if (
    update &&
    (active68(original) ||
      !old?.room ||
      unfinished68(old.room) ||
      unfinished68(room))
  )
    throw Error("请退出对局并关闭主持后再更新，未完真人局不能覆盖");
  delete room.code66;
  delete room.access66;
  delete room.ask68;
  // Adding a missing pack can trigger cleanup. Refresh existing dependencies first.
  const hashes = [
    ...new Set([
      ...Object.keys(record.packs ?? {}),
      ...Array.from(
        JSON.stringify(room).matchAll(
          /mod-([0-9a-f]{16})-|\/api\/packs\/([0-9a-f]{16})/g,
        ),
        (m) => m[1] ?? m[2],
      ),
    ]),
  ];
  for (let i = 0; i < hashes.length; i += 32) {
    const response = await fetch("/api/packs/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hashes: hashes.slice(i, i + 32) }),
    });
    if (!response.ok) throw Error("无法核对本局卡包");
  }
  // 卡包交给本机服务端检查和保存，和开房时一样；内容不对它会拒绝。
  for (const [hash, body] of Object.entries(record.packs ?? {})) {
    const answer = await fetch("/api/packs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: String(body),
    });
    if (!answer.ok || (await answer.json()).hash !== hash)
      throw new Error("这局用的卡包读不出来");
  }
  const db = await games();
  const extra = had
    ? Array.from(crypto.getRandomValues(new Uint8Array(3)), (n) =>
        n.toString(16).padStart(2, "0"),
      )
        .join("")
        .toUpperCase()
    : original;
  const id = update ? original : extra;
  const token = btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  const hash = [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
    ),
  ]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const key = "nomad:seat:" + extra,
    stamp = new Date().toISOString();
  try {
    if (
      (extra === original && had) ||
      localStorage.getItem(key) ||
      (window as any).nomadTable?.awayOf(extra)
    )
      throw Error("房间码已被占用，请重试");
    const fresh = old || record;
    const expected = old && JSON.stringify(old.room);
    fresh.room.id = extra;
    fresh.room.imported = true;
    if (had) {
      fresh.room.createdAt = stamp;
      fresh.room.updatedAt = stamp;
    }
    for (const seat of fresh.room.seats)
      seat.tokenHash = seat.id === fresh.room.hostId ? hash : "";
    if (update) {
      const previous = JSON.parse(expected!);
      if (
        previous.createdAt !== room.createdAt ||
        previous.hostId !== room.hostId
      )
        throw Error("同号不同局");
      for (const seat of room.seats)
        seat.tokenHash =
          seat.id === room.hostId
            ? previous.seats.find((p: any) => p.id === room.hostId).tokenHash
            : "";
      room.revision = Math.max(previous.revision, room.revision) + 1;
      room.imported = true;
    }
    localStorage.setItem(key, token);
    try {
      const tx = db.transaction(
          ["rooms", "history", "saves", "meta"],
          "readwrite",
        ),
        done = finish(tx);
      const put = (data: any, target: string) => {
        tx.objectStore("rooms").add(JSON.stringify(data.room), target);
        for (const row of data.rows)
          tx.objectStore("history").put(row, [target, row.seq]);
        for (const { id: slot, ...save } of data.saves)
          tx.objectStore("saves").put(save, [target, slot]);
      };
      if (update) {
        const check = tx.objectStore("rooms").get(original);
        check.onsuccess = () => {
          if (active68(original) || check.result !== expected) {
            tx.abort();
            return;
          }
          tx.objectStore("rooms").delete(original);
          for (const name of ["history", "saves"])
            tx.objectStore(name).delete(whole(original));
          tx.objectStore("meta").delete("receipts:" + original);
          put(record, original);
        };
      }
      put(fresh, extra);
      await done.catch(() => {
        throw Error("写入冲突或空间不足，原进度已保留");
      });
    } catch (e) {
      localStorage.removeItem(key);
      throw e;
    }
    added(extra, false, JSON.stringify(fresh.room));
    if (update) added(original, true, JSON.stringify(room));
    if (had)
      try {
        localStorage.setItem(
          "nomad:alias66:" + extra + ":" + stamp,
          (update ? "更新前保护 · " : "文件副本 · ") + original,
        );
      } catch {}
    note("导入对局", { room: id });
    void flushJournal();
    return { id, had: false, backup: update ? extra : undefined };
  } finally {
    db.close();
  }
}
