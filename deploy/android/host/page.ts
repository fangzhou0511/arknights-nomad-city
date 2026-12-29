// Run before the application module. Files stay on the WebView's secure origin.
import "./old-webview.ts";
import { setupEntry } from "./entry.ts";

const answers = new Map<number, (m: Reply) => void>();
const sockets = new Map<number, LocalSocket>();
const bots = new Map<number, Worker>();
let sequence = 0;
let stopped = false;
type Reply = {
  status: number;
  headers: Record<string, string>;
  body: string | Uint8Array<ArrayBuffer>;
  error?: boolean;
};
function notice(text: string) {
  const id = "offline-warning";
  if (document.getElementById(id)) return;
  const box = document.createElement("div");
  box.id = id;
  box.setAttribute("role", "alert");
  box.textContent = text;
  const close = document.createElement("button");
  close.textContent = "关闭";
  close.onclick = () => box.remove();
  box.append(close);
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
  if (write) writeFailure();
  else notice("无法打开本地游戏服务，请检查应用存储空间并重新启动。");
  for (const answer of answers.values())
    answer({ error: true, status: 503, headers: {}, body: "" });
  answers.clear();
  for (const socket of sockets.values()) {
    if (write) socket.rejectPending();
    socket.receive({
      t: "close",
      code: 1011,
      reason: "Offline server unavailable",
    });
  }
  for (const bot of bots.values()) bot.terminate();
  bots.clear();
}
const server = new Worker("/offline/server.js");
server.onerror = () => fail();
server.onmessageerror = () => fail();
server.onmessage = ({ data: m }) => {
  if (stopped) return;
  if (m.t === "write-failed") return fail(true);
  if (m.t === "fatal") return fail();
  if (m.t === "storage-error")
    return notice("对局未能读写，请检查应用存储空间。退出前请确认进度已保存。");
  if (m.t === "http") {
    answers.get(m.id)?.(m);
    answers.delete(m.id);
  } else if (m.t === "bot-open") {
    const error = () =>
      server.postMessage({
        t: "bot-failed",
        id: m.id,
        message: "人机线程未能启动",
      });
    try {
      const bot = new Worker("/offline/bot.js");
      bot.onerror = error;
      bot.postMessage({ line: m.line }, [m.line]);
      bots.set(m.id, bot);
    } catch {
      error();
    }
  } else if (m.t === "bot-close") {
    bots.get(m.id)?.terminate();
    bots.delete(m.id);
  } else sockets.get(m.id)?.receive(m);
};

const assets = window.fetch.bind(window);
declare const __MEDIA__: Record<string, unknown>;
window.fetch = async (input, init) => {
  const url = new URL(
    input instanceof Request ? input.url : String(input),
    location.href,
  );
  if (
    url.protocol === "data:" ||
    (url.protocol === "blob:" && url.origin === location.origin)
  )
    return assets(input, init);
  if (url.origin !== location.origin)
    throw new TypeError("离线版不能访问外部地址");
  if (Object.hasOwn(__MEDIA__, url.pathname))
    return new Response(JSON.stringify(__MEDIA__[url.pathname]), {
      headers: { "Content-Type": "application/json" },
    });
  // These assets are bundled. Like the upstream desktop runtime, do not ask for a second ZIP.
  if (url.pathname === "/resource-packs/current.json")
    return new Response("null", {
      headers: { "Content-Type": "application/json" },
    });
  if (!url.pathname.startsWith("/api/")) return assets(input, init);
  const request = new Request(input, init);
  const { method, signal } = request;
  // WebView 101 can read text(), but lacks Request.body. Testing that
  // property would send every POST (including room creation) as empty.
  const body = await request.text();
  if (stopped) throw Error("本地游戏服务未启动");
  return new Promise<Response>((resolve, reject) => {
    const id = ++sequence;
    const abort = () => {
      answers.delete(id);
      reject(signal.reason);
    };
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    answers.set(id, (m) => {
      signal.removeEventListener("abort", abort);
      if (m.error) return reject(Error("本地游戏服务未能读取对局"));
      resolve(new Response(m.body, { status: m.status, headers: m.headers }));
    });
    server.postMessage({
      t: "http",
      id,
      url: url.pathname + url.search,
      method,
      body,
      headers: Object.fromEntries(request.headers),
    });
  });
};

type SocketReply =
  | { t: "open" }
  | { t: "close"; code: number; reason: string }
  | { t: "data"; data: string };
class LocalSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = 0;
  private id = ++sequence;
  private pending?: string;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  constructor(address: string | URL) {
    super();
    const url = new URL(address, location.href);
    if (
      url.host !== location.host ||
      url.pathname !== "/ws" ||
      !["ws:", "wss:"].includes(url.protocol)
    )
      throw new TypeError("仅支持本机对局");
    if (stopped) {
      // The game normally retries a dropped transport. Stay closed while
      // the failure dialog is waiting for an explicit reload.
      this.readyState = LocalSocket.CLOSED;
      return;
    }
    sockets.set(this.id, this);
    server.postMessage({ t: "open", id: this.id });
  }
  receive(m: SocketReply) {
    if (m.t === "open" && this.readyState === 0) {
      this.readyState = 1;
      const e = new Event("open");
      this.onopen?.(e);
      this.dispatchEvent(e);
    } else if (m.t === "data" && this.readyState === 1) {
      if (this.pending && m.data.includes(this.pending)) {
        const reply = JSON.parse(m.data);
        if (
          reply.requestId === this.pending &&
          (reply.type === "ack" || reply.type === "error")
        )
          this.pending = undefined;
      }
      const e = new MessageEvent("message", { data: m.data });
      this.onmessage?.(e);
      this.dispatchEvent(e);
    } else if (m.t === "close") {
      this.readyState = 3;
      sockets.delete(this.id);
      const e = new CloseEvent("close", { code: m.code, reason: m.reason });
      this.onclose?.(e);
      this.dispatchEvent(e);
    }
  }
  send(data: string) {
    if (this.readyState !== 1)
      throw new DOMException("Socket is not open", "InvalidStateError");
    try {
      const message = JSON.parse(data);
      if (typeof message?.requestId === "string")
        this.pending = message.requestId;
    } catch {
      // Leave invalid messages for the upstream protocol handler.
    }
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
window.WebSocket = LocalSocket as unknown as typeof WebSocket;
setupEntry();
