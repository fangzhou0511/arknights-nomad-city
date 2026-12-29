// 服务端代码用到的 Node 功能，在网页 Worker 里的替代品。
// Only the server and bot workers import this module. No Node globals in the page.
import { sha256 } from "@noble/hashes/sha2.js";

// The server replaces a log entry with Array.prototype.with in history.ts.
// It is missing in WebView 101. Keep the original array immutable.
if (!Array.prototype.with) {
  Object.defineProperty(Array.prototype, "with", {
    configurable: true,
    writable: true,
    value(this: unknown[], index: number, value: unknown) {
      const pos = Math.trunc(index) || 0;
      const i = pos < 0 ? this.length + pos : pos;
      if (i < 0 || i >= this.length) throw new RangeError("Invalid index");
      const copy = Array.from(this);
      copy[i] = value;
      return copy;
    },
  });
}

// ---- 定时器：Node 的定时器对象带 unref() ----
const wrapTimer =
  (start: (...a: any[]) => number) =>
  (...args: any[]) =>
    Object.assign(new Number(start(...args)), { unref() {}, ref() {} });
const rawTimeout = self.setTimeout.bind(self);
const rawInterval = self.setInterval.bind(self);
const rawClearTimeout = self.clearTimeout.bind(self);
const rawClearInterval = self.clearInterval.bind(self);
(self as any).setTimeout = wrapTimer(rawTimeout as any);
(self as any).setInterval = wrapTimer(rawInterval as any);
(self as any).clearTimeout = (t?: unknown) => rawClearTimeout(Number(t ?? 0));
(self as any).clearInterval = (t?: unknown) => rawClearInterval(Number(t ?? 0));

const started = performance.now();
(self as any).process = {
  env: {},
  uptime: () => (performance.now() - started) / 1000,
};

// ---- Buffer：只实现服务端用到的几种转换 ----
export class Bytes extends Uint8Array {
  static from(value: any, encoding?: any): any {
    if (typeof value === "string") {
      if (encoding === "base64")
        return new Bytes(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)));
      if (encoding !== "hex") return new Bytes(new TextEncoder().encode(value));
      const out = new Bytes(value.length >> 1);
      for (let i = 0; i < out.length; i++)
        out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
      return out;
    }
    return new Bytes(value);
  }
  static concat(parts: Uint8Array[]) {
    const out = new Bytes(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
  static byteLength(value: string) {
    return new TextEncoder().encode(value).length;
  }
  toString(encoding = "utf8") {
    if (encoding === "hex")
      return Array.from(this, (b) => b.toString(16).padStart(2, "0")).join("");
    if (encoding === "base64url")
      return btoa(String.fromCharCode(...this))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
    return new TextDecoder().decode(this);
  }
  readUInt32LE(offset = 0) {
    return new DataView(this.buffer, this.byteOffset).getUint32(offset, true);
  }
}
(self as any).Buffer = Bytes;

// ---- node:crypto ----
export function createHash(name: string) {
  if (name !== "sha256") throw Error("Unsupported digest");
  const hash = sha256.create();
  const api = {
    update(value: string) {
      hash.update(new TextEncoder().encode(value));
      return api;
    },
    digest(encoding: string) {
      return new Bytes(hash.digest()).toString(encoding);
    },
  };
  return api;
}
export const randomBytes = (n: number) => crypto.getRandomValues(new Bytes(n));
export function randomInt(max: number) {
  if (!Number.isSafeInteger(max) || max < 1 || max > 2 ** 32)
    throw new RangeError("Invalid upper bound");
  const limit = Math.floor(2 ** 32 / max) * max;
  let value;
  do value = randomBytes(4).readUInt32LE();
  while (value >= limit);
  return value % max;
}
export const randomUUID = () => crypto.randomUUID();
export function timingSafeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) throw RangeError("Expected equal lengths");
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ---- 事件 ----
export class Emitter {
  private handlers = new Map<string, ((...a: any[]) => void)[]>();
  on(type: string, fn: (...a: any[]) => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn]);
    return this;
  }
  once(type: string, fn: (...a: any[]) => void) {
    const run = (...a: any[]) => {
      this.off(type, run);
      fn(...a);
    };
    return this.on(type, run);
  }
  off(type: string, fn: (...a: any[]) => void) {
    this.handlers.set(
      type,
      (this.handlers.get(type) ?? []).filter((f) => f !== fn),
    );
    return this;
  }
  emit(type: string, ...args: any[]) {
    for (const fn of this.handlers.get(type) ?? []) fn(...args);
  }
}

// ---- node:http ----
class LocalHttp extends Emitter {
  maxHeadersCount = 0;
  maxConnections = 0;
  listen() {}
  close(done?: () => void) {
    done?.();
  }
}
export function createServer(
  _: unknown,
  handler: (req: any, res: any) => void,
) {
  return new LocalHttp().on("request", handler);
}

// ---- ws ----
export class WebSocket extends Emitter {
  static OPEN = 1;
  static CLOSED = 3;
  readyState = 1;
  bufferedAmount = 0;
  extensions = "";
  private out: (m: any) => void;
  constructor(out: (m: any) => void) {
    super();
    this.out = out;
  }
  send(data: string, done?: (e?: Error) => void) {
    if (this.readyState === 1) this.out({ t: "data", data });
    done?.();
  }
  close(code = 1000, reason = "") {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.out({ t: "close", code, reason });
    this.emit("close", code, reason);
  }
  terminate() {
    this.close(1006);
  }
  ping() {
    this.emit("pong");
  }
}
export class WebSocketServer extends Emitter {
  clients = new Set<WebSocket>();
  constructor(_: unknown) {
    super();
  }
  handleUpgrade(_: any, socket: any, __: any, done: (ws: WebSocket) => void) {
    const ws = socket.ws as WebSocket;
    this.clients.add(ws);
    ws.once("close", () => this.clients.delete(ws));
    done(ws);
  }
  close(done?: () => void) {
    done?.();
  }
}

// ---- node:worker_threads：人机思考放在另一个 Worker ----
// 旧版 WebView 可能不支持从 Worker 再加载 bot.js。
// 交给 page.ts 创建，再通过 MessageChannel 将两端直接相连。
let botThreads = 0;
const threads = new Map<number, Worker>();
export class Worker extends Emitter {
  private id = ++botThreads;
  private line: MessagePort;
  constructor(_: unknown, __: unknown) {
    super();
    const { port1, port2 } = new MessageChannel();
    this.line = port1;
    port1.onmessage = (e) => this.emit("message", e.data);
    threads.set(this.id, this);
    (self as any).postMessage({ t: "bot-open", id: this.id, line: port2 }, [
      port2,
    ]);
  }
  unref() {}
  postMessage(value: unknown) {
    this.line.postMessage(value);
  }
  async terminate() {
    threads.delete(this.id);
    this.line.close();
    (self as any).postMessage({ t: "bot-close", id: this.id });
  }
}
/** 网页说这条人机线程出错了。 */
export const botFailed = (id: number, message: string) =>
  threads.get(id)?.emit("error", new Error(message || "人机线程打不开"));
let reply: { postMessage(value: unknown): void } = self as any;
/** 人机线程里用：以后的话都从这条线回。 */

export const parentPort = {
  on(_: string, fn: (value: any) => void) {
    self.onmessage = ({
      data: { line },
    }: MessageEvent<{ line: MessagePort }>) => {
      reply = line;
      line.onmessage = ({ data }) => fn(data);
    };
  },
  postMessage: (value: unknown) => reply.postMessage(value),
};

// ---- node:timers/promises ----
export function setTimeout(
  ms: number,
  value?: unknown,
  options: { signal?: AbortSignal } = {},
) {
  return new Promise((resolve, reject) => {
    const { signal } = options;
    const abort = () => {
      rawClearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const timer = rawTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve(value);
    }, ms);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}

// ---- node:fs / node:path / node:net：单机版不读硬盘，网页文件由 App 直接提供 ----
const noFiles = (): never => {
  throw new Error("单机版没有文件系统");
};
export const existsSync = () => false;
export const statSync = noFiles;
export const createReadStream = noFiles;
export const readdirSync = noFiles;
export const unlinkSync = noFiles;
export const mkdirSync = () => undefined;
export const resolve = (...parts: string[]) => parts.join("/");
export const dirname = (p: string) => p.replace(/\/[^/]*$/, "");
export const extname = (p: string) => /\.[^./]*$/.exec(p)?.[0] ?? "";
export const sep = "/";
export const isIP = (address: string) => (address === "127.0.0.1" ? 4 : 0);

export { DatabaseSync, backup } from "./database.ts";
