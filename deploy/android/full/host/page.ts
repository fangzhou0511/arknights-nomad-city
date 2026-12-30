import "./old-webview.ts";
import "./media.ts";
import { flushJournal, note } from "./journal.ts";
import "./back.ts";
import "./edges.ts";
import "./keyboard.ts";
import "./pictures.ts";
import { gameMoved } from "./power.ts";
import {
  bundle68,
  portable68,
  BUILD,
  exportRecord,
  importRecord,
  readPacks,
  inspect67,
  readGame,
} from "./record.ts";
import {
  awayOf,
  remoteAsk,
  RemoteSocket,
  startTable,
  type Answer,
} from "./table.ts";

// 抢在游戏网页之前运行：把它发往服务器的请求转给本机 Worker。
let stopped = false;
const server = new Worker("/local/server.js");
const answers = new Map<number, (m: any) => void>();
const sockets = new Map<
  number,
  { receive(m: any): void; rejectPending?(): void }
>();
/** 替服务端开的人机线程（原因见 node-shims.ts 的 Worker）。 */
const bots = new Map<number, Worker>();
let sequence = 0;

function notice(text: string, detail = "") {
  note("红条提示", { text, detail });
  const box = document.createElement("div");
  box.className = "local-notice";
  box.textContent = text;
  if (detail) {
    const more = document.createElement("small");
    more.textContent = detail;
    box.append(more);
  }
  box.onclick = () => box.remove();
  (document.body ?? document.documentElement).append(box);
}
function writeFailure() {
  const dialog = document.createElement("dialog");
  dialog.id = "offline-write-error";
  dialog.setAttribute("role", "alertdialog");
  dialog.setAttribute("aria-label", "对局写入失败");
  dialog.textContent =
    "对局写入失败，本次操作没有保存。请检查设备存储空间，再重新加载上次保存的进度。";
  const reload = document.createElement("button");
  reload.textContent = "重新加载";
  reload.onclick = () => location.reload();
  dialog.oncancel = (event) => event.preventDefault();
  dialog.append(reload);
  document.body.append(dialog);
  dialog.showModal();
}
function fail(write = false) {
  if (stopped) return;
  stopped = true;
  server.terminate();
  if ((window as any).nomadTable?.get().room)
    (window as any).nomadTable.close();
  if (write) writeFailure();
  else notice("无法打开本地游戏服务，请检查应用存储空间并重新启动。");
  for (const answer of answers.values())
    answer({
      error: "本地服务已停止",
      status: 503,
      headers: {},
      body: JSON.stringify({ error: "本地服务已停止" }),
    });
  answers.clear();
  for (const socket of sockets.values()) {
    if (write) socket.rejectPending?.();
    socket.receive({
      t: "close",
      code: 1011,
      reason: "Offline server unavailable",
    });
  }
  for (const bot of bots.values()) bot.terminate();
  bots.clear();
}

server.onmessage = ({ data: m }) => {
  if (stopped) return;
  if (m.t === "write-failed") return fail(true);
  if (m.t === "http") {
    answers.get(m.id)?.(m);
    answers.delete(m.id);
  } else if (m.t === "bot-open") {
    const bot = new Worker("/local/bot.js");
    bot.onerror = (e) =>
      server.postMessage({ t: "bot-failed", id: m.id, message: e.message });
    bot.postMessage({ line: m.line }, [m.line]);
    bots.set(m.id, bot);
  } else if (m.t === "bot-close") {
    bots.get(m.id)?.terminate();
    bots.delete(m.id);
  } else if (m.t === "note") note(m.kind, m.more);
  else if (m.t === "fatal") {
    note("本地服务未启动", { message: m.message });
    fail();
  } else sockets.get(m.id)?.receive(m);
};
note("打开", {
  build: BUILD.at,
  path: location.pathname,
  size: [innerWidth, innerHeight, devicePixelRatio],
});
/** 「导出记录」和「导入对局」（components/RecordExport.tsx）。 */
(window as any).nomadRecord = {
  build: BUILD,
  save: exportRecord,
  inspect67,
  async finished67(id: string) {
    const { room } = await readGame(id);
    if (!room?.game?.finalScores || room.game.phase !== "finished")
      throw new Error("结算后可生成战报");
    return {
      game: room.game,
      expert: room.expert,
      oripathy: room.oripathy,
      expansion: room.expansion,
    };
  },
  bundle68,
  portable68,
  load: (file: Blob, choice?: string) =>
    importRecord(
      file,
      (id, replace, body) =>
        server.postMessage({ t: "imported", id, replace, body }),
      choice,
    ),
};
/** 「我的对局」里删一个存档，不写存档号就删整局（components/GameLibrary.tsx）。 */
(window as any).nomadDeleteSave = (room: string, save?: string) =>
  new Promise<void>((ok, no) => {
    if (stopped) return no(Error("本地服务已停止"));
    const id = ++sequence;
    answers.set(id, (m) => (m.error ? no(new Error(m.error)) : ok()));
    server.postMessage({ t: "delete-save", id, room, save });
  });
/** 人机每一步之间停多久，由菜单里的「人机速度」调。 */
(window as any).nomadBotDelay = (ms: number) => {
  localStorage.setItem("nomad:bot-delay", String(ms));
  server.postMessage({ t: "speed", ms });
};
/** 把一局里人机走的每一步重想一遍，看有没有走错（历史对局里的「查人机」）。 */
(window as any).nomadCheckBots = async (
  id: string,
  progress: (share: number) => void,
) => {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const open = indexedDB.open("nomad-city");
    open.onsuccess = () => ok(open.result);
    open.onerror = () => no(open.error);
  });
  const [body, rows, packs] = await new Promise<[string, unknown[], string[]]>(
    (ok, no) => {
      const tx = db.transaction(["rooms", "history", "meta"]);
      const room = tx.objectStore("rooms").get(id);
      const packs: string[] = [];
      room.onsuccess = () =>
        readPacks(tx, room.result, (_, body) => packs.push(body));
      const all = tx
        .objectStore("history")
        .getAll(IDBKeyRange.bound([id], [id, []]));
      tx.oncomplete = () => ok([room.result, all.result, packs]);
      tx.onerror = () => no(tx.error);
    },
  );
  db.close();
  const worker = new Worker("/local/bot.js");
  try {
    return await new Promise((ok, no) => {
      worker.onerror = (e) => no(new Error(e.message || "线程打不开"));
      worker.onmessage = ({ data }) => {
        if (data.share !== undefined) progress(data.share);
        else if (data.result) ok(data.result);
        else no(new Error(data.error));
      };
      worker.postMessage({
        check: { id, room: JSON.parse(body), rows, packs },
      });
    });
  } finally {
    worker.terminate();
  }
};
const savedDelay = Number(localStorage.getItem("nomad:bot-delay"));
if (savedDelay > 0) server.postMessage({ t: "speed", ms: savedDelay });
server.onerror = () => fail();
server.onmessageerror = () => fail();

const networkFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request?.url ?? String(input), location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith("/api/"))
    return networkFetch(input, init);
  if (stopped) throw Error("本地游戏服务已停止");
  const req = new Request(input, init);
  // Older WebViews can read text() without supporting Request.body.
  const body = await req.text();
  if (stopped) throw Error("本地游戏服务已停止");
  // 在别人那里开着的房间，请求发到别人那里。
  const away = awayOf(
    /^\/api\/rooms\/([A-Z0-9]{6})/.exec(url.pathname)?.[1] ??
      // 那间房用的卡包也在别人那里。
      (url.pathname.startsWith("/api/packs/")
        ? url.searchParams.get("room")
        : null) ??
      "",
  );
  if (away)
    return remoteAsk(
      req.method,
      away.base + url.pathname + url.search,
      req.headers.get("authorization") ?? "",
      body,
    ).then(({ status, body }) => {
      if (!status) throw new TypeError("没连上房主，请稍后再试");
      return new Response(body, {
        status,
        headers: { "Content-Type": "application/json" },
      });
    });
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const signal = req.signal;
    const abort = () => {
      answers.delete(id);
      reject(signal!.reason);
    };
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once: true });
    answers.set(id, (m) => {
      signal?.removeEventListener("abort", abort);
      if (m.error) return reject(Error(m.error));
      resolve(new Response(m.body, { status: m.status, headers: m.headers }));
    });
    server.postMessage({
      t: "http",
      id,
      method: req.method,
      url: url.pathname + url.search,
      headers: Object.fromEntries(req.headers),
      body,
    });
  });
};

class LocalSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 0;
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  private id = ++sequence;
  private pending?: string;
  constructor() {
    if (stopped) {
      this.readyState = 3;
      return;
    }
    sockets.set(this.id, this);
    server.postMessage({ t: "open", id: this.id });
  }
  receive(m: any) {
    if (m.t === "open") {
      this.readyState = 1;
      this.onopen?.(new Event("open"));
    } else if (m.t === "data") {
      if (this.pending && m.data.includes(this.pending)) {
        const reply = JSON.parse(m.data);
        if (
          reply.requestId === this.pending &&
          (reply.type === "ack" || reply.type === "error")
        )
          this.pending = undefined;
      }
      if (String(m.data).startsWith('{"type":"state')) gameMoved();
      else if (m.data.startsWith('{"type":"error'))
        note("操作被拒绝", { text: String(m.data).slice(0, 300) });
      this.onmessage?.({ data: m.data });
    } else if (m.t === "close") {
      this.readyState = 3;
      sockets.delete(this.id);
      this.onclose?.({ code: m.code, reason: m.reason });
    }
  }
  send(data: string) {
    try {
      const message = JSON.parse(data);
      if (typeof message?.requestId === "string")
        this.pending = message.requestId;
    } catch {
      // Leave invalid messages for the upstream protocol handler.
    }
    // 第一句带着席位凭证，聊天是私事，都不记。
    if (!/^\{"type":"(hello|chat)/.test(data))
      note("操作", { sent: data.slice(0, 300) });
    server.postMessage({ t: "data", id: this.id, data });
  }
  rejectPending() {
    // The game restores unacknowledged commands on reload. Use the normal
    // error path to clear only the failed command, never this seat or its saves.
    if (this.pending)
      this.receive({
        t: "data",
        data: JSON.stringify({
          type: "error",
          requestId: this.pending,
          message: "对局写入失败",
        }),
      });
  }
  close(code = 1000) {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    server.postMessage({ t: "close", id: this.id, code });
  }
}
/** 这个房间在别人那里就连别人，不然连本机服务端。 */
(window as any).WebSocket = Object.assign(
  function (url: string) {
    const room = new URL(url, location.href).searchParams.get("room");
    const away = room && awayOf(room);
    return away ? new RemoteSocket(away.base) : new LocalSocket();
  },
  // prototype 是给测试脚本挂钩用的。
  {
    CONNECTING: 0,
    OPEN: 1,
    CLOSING: 2,
    CLOSED: 3,
    prototype: LocalSocket.prototype,
  },
);
startTable({
  ask: (method, url, headers, body, ip) =>
    new Promise<Answer>((ok) => {
      if (stopped) return ok({ status: 503, body: "{}" });
      const id = ++sequence;
      answers.set(id, ok);
      server.postMessage({ t: "http", id, method, url, headers, body, ip });
    }),
  open(ip, heard) {
    const id = ++sequence;
    sockets.set(id, {
      receive(m) {
        if (m.t === "close") sockets.delete(id);
        heard(m);
      },
    });
    server.postMessage({ t: "open", id, ip });
    return id;
  },
  post: (m) => server.postMessage(m),
});

// App 本来就是全屏横屏，告诉网页已经全屏，不用再提示。
if (document.documentElement.dataset.client !== "mac") {
  Object.defineProperty(Document.prototype, "fullscreenElement", {
    get: () => document.documentElement,
  });
  Element.prototype.requestFullscreen = async () => {};
  Document.prototype.exitFullscreen = async () => {};
}

// 没开房时，点空席位直接切到“人机同行”，相关文字也换掉。开了房就保持原样。
const wording: Record<string, string> = {
  邀请朋友加入: "添加人机",
  "邀请朋友或添加人机，即可准备出发": "添加人机，即可准备出发",
  "人机自动准备、选牌、行动和采集，可与朋友混合入座。每位企业家独立持有资源并计分。":
    "人机自动准备、选牌、行动和采集。每位企业家独立持有资源并计分。",
  "安排完毕后关闭凭证，在大厅准备并开始拓荒。":
    "安排完毕后关闭此窗口，在大厅准备并开始拓荒。",
  "签下你的名字，召集同行的企业家。": "签下你的名字，和人机一起拓荒。",
};
new MutationObserver(() => {
  if ((window as any).nomadTable?.get().room) return;
  document
    .querySelector<HTMLButtonElement>(
      '.invitation-mode-tabs button:last-child[aria-pressed="false"]',
    )
    ?.click();
  for (const element of document.querySelectorAll(
    "h2, .assembly-readiness *, .assembly-readiness, .invitation-bots > *, .permit-intro",
  ))
    for (const node of element.childNodes)
      if (node.nodeType === Node.TEXT_NODE) {
        const text = wording[node.nodeValue!.trim()];
        if (text) node.nodeValue = text;
      }
}).observe(document, { childList: true, subtree: true, characterData: true });
