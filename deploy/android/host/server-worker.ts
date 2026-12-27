// Adapt the game's HTTP and WebSocket events locally. Only this Worker owns the store.
import { botFailed, Bytes, WebSocket } from "./node-shims.ts";
import {
  loadRoom,
  loadHashes,
  loadPacks,
  openStorage,
  settled,
} from "./database.ts";
import { createGameServer } from "../../../apps/server/src/server.ts";
import { BotPool } from "../../../apps/server/src/bot-pool.ts";

type RequestMessage = {
  t: "http";
  id: number;
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
};
type Input =
  | RequestMessage
  | { t: "open"; id: number }
  | { t: "data"; id: number; data: string }
  | { t: "close"; id: number; code: number }
  | { t: "bot-failed"; id: number; message: string };
const post = (message: unknown) => self.postMessage(message);
// Do not show a successful action until its write transaction has completed.
let replies = Promise.resolve();
function reply(message: unknown) {
  replies = replies.then(settled).then((committed) => {
    if (committed) post(message);
  });
}
const ready = openStorage(() => {
  post({ t: "write-failed" });
  self.close();
}).then(() =>
  createGameServer({
    database: ":memory:",
    botExecutor: new BotPool({
      timeoutMs: 20000,
      workerUrl: new URL("/offline/bot.js", self.location.href),
    }),
    resourcePackCheck: false,
  }),
);
ready.catch(() => post({ t: "fatal" }));

async function http(m: RequestMessage) {
  const server = await ready;
  const path = m.url.split("?")[0];
  if (path === "/api/feedback" || path === "/api/matchmaking") {
    reply({
      t: "http",
      id: m.id,
      status: 503,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "离线版不提供联网匹配与来信服务。" }),
    });
    return;
  }
  const room = /^\/api\/rooms\/([A-Z0-9]{6})/.exec(path)?.[1];
  if (room) await loadRoom(room);
  if (path === "/api/games" || path === "/api/packs/check") {
    // Prime the synchronous SQLite interface without changing the original request.
    // The server still validates sizes, credentials and pack ids.
    let input;
    try {
      input = JSON.parse(m.body);
    } catch {
      /* reported by the original server */
    }
    if (
      path === "/api/games" &&
      Array.isArray(input?.seats) &&
      input.seats.length <= 20
    ) {
      await Promise.all(
        input.seats.map(
          (seat: { id?: string } | null) => seat?.id && loadRoom(seat.id),
        ),
      );
    }
    if (
      path === "/api/packs/check" &&
      Array.isArray(input?.hashes) &&
      input.hashes.length <= 32
    ) {
      await loadHashes(input.hashes);
    }
  }
  if (path !== "/api/packs") await loadPacks(m.url + m.body);
  const req = {
    method: m.method,
    url: m.url,
    headers: { ...m.headers, host: self.location.host },
    socket: { remoteAddress: "127.0.0.1" },
    async *[Symbol.asyncIterator]() {
      if (m.body) yield Bytes.from(m.body);
    },
  };
  const headers: Record<string, string> = {};
  const res = {
    destroyed: false,
    writableEnded: false,
    headersSent: false,
    status: 200,
    setHeader(key: string, value: string) {
      headers[key] = String(value);
    },
    writeHead(status: number, extra = {}) {
      res.status = status;
      res.headersSent = true;
      Object.assign(headers, extra);
    },
    end(body: string | Uint8Array = "") {
      if (res.writableEnded) return;
      res.writableEnded = true;
      reply({ t: "http", id: m.id, status: res.status, headers, body });
    },
    destroy() {
      res.destroyed = true;
      res.status = 500;
      res.end("{}");
    },
  };
  server.http.emit("request", req as any, res as any);
}

const sockets = new Map<number, WebSocket>();
async function socket(m: Exclude<Input, RequestMessage | { t: "bot-failed" }>) {
  const server = await ready;
  if (m.t === "open") {
    const ws = new WebSocket((out) => reply({ ...out, id: m.id }));
    sockets.set(m.id, ws);
    ws.once("close", () => sockets.delete(m.id));
    server.http.emit(
      "upgrade",
      {
        url: "/ws",
        headers: { host: self.location.host, origin: self.location.origin },
        socket: { remoteAddress: "127.0.0.1" },
      } as any,
      {
        ws,
        once: ws.once.bind(ws),
        write() {},
        destroy: () => ws.terminate(),
      } as any,
      new Uint8Array() as any,
    );
    if (ws.readyState === WebSocket.OPEN) reply(m);
    return;
  }
  const ws = sockets.get(m.id);
  if (!ws) return;
  if (m.t === "close") return ws.close(m.code);
  let hello;
  try {
    hello = JSON.parse(m.data);
  } catch {
    /* original protocol handles malformed messages */
  }
  if (hello?.type === "hello" && typeof hello.roomId === "string")
    await loadRoom(hello.roomId);
  ws.emit("message", m.data, false);
}

let requests = Promise.resolve();
self.onmessage = ({ data: m }: MessageEvent<Input>) => {
  if (m.t === "bot-failed") return botFailed(m.id, m.message);
  requests = requests
    .then(() => (m.t === "http" ? http(m) : socket(m)))
    .catch(() => {
      if (m.t === "http") reply({ t: "http", id: m.id, error: true });
      else if (sockets.has(m.id)) sockets.get(m.id)?.terminate();
      else
        reply({
          t: "close",
          id: m.id,
          code: 1011,
          reason: "Storage unavailable",
        });
      post({ t: "storage-error" });
    });
};
