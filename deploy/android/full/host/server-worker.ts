// 在网页 Worker 里运行原来的游戏服务端。
import { botFailed, Bytes, WebSocket } from "./node-shims.ts";
import {
  loadPacks,
  loadHashes,
  loadRoom,
  openStorage,
  peek,
  removeRoom,
  removeSave,
  roomAdded,
  settled,
} from "./database.ts";
import { spareState } from "./spare.ts";
import { createGameServer } from "@pkg/apps/server/src/server.ts";
import { BotPool } from "@pkg/apps/server/src/bot-pool.ts";
import { SteadyBots } from "./steady-bots.ts";

// 正常是 650 毫秒；自动测试用 BOT_DELAY=1 编译。
declare const __BOT_DELAY__: number;
let botDelay = __BOT_DELAY__;

const post = (message: unknown) => (self as any).postMessage(message);
const note = (kind: string, more: Record<string, unknown>) =>
  post({ t: "note", kind, more });
// 服务端自己记的错和慢，一起进运行记录。
for (const level of ["error", "warn"] as const) {
  const plain = console[level].bind(console);
  console[level] = (...parts: unknown[]) => {
    note("服务端" + level, {
      text: parts
        .map((p) => String(p instanceof Error ? p.stack : p).slice(0, 600))
        .join(" "),
    });
    plain(...parts);
  };
}
const sockets = new Map<number, { ws: WebSocket; queue: Promise<void> }>();
const own = "127.0.0.1";
/** 对朋友开放的那一间。别的房间一律当没有。 */
let shared: string | null = null;
/** 发给朋友的话，等存档写进手机再出门：手机随时可能被系统停掉，朋友看到的一定已经存好了。 */
let gate = Promise.resolve();
const postSaved = (message: unknown) =>
  void (gate = gate.then(settled).then((saved) => {
    if (saved) post(message);
  }));

const ready = openStorage(() => {
  post({ t: "write-failed" });
  self.close();
}).then(() =>
  createGameServer({
    // 手机比电脑慢，给人机更长的思考上限，超时才会随便走一步。
    // workerUrl 不会用到：shims 里的 Worker 固定加载 /local/bot.js。
    botExecutor: new SteadyBots(
      new BotPool({
        timeoutMs: 20000,
        workerUrl: new URL("/local/bot.js", self.location.href),
      }),
      note,
    ),
    resourcePackCheck: false,
    // 每走一步都重新读，改速度马上生效。
    get botDelayMs() {
      return botDelay;
    },
  }),
);
ready.catch((error) =>
  post({ t: "fatal", message: String(error?.stack ?? error) }),
);

async function http(m: any) {
  const post = postSaved;
  const app = await ready;
  const path = m.url.split("?")[0];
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
  const id = /^\/api\/rooms\/([A-Z0-9]{6})/.exec(m.url)?.[1];
  if (id) await loadRoom(id);
  if (path !== "/api/packs") await loadPacks(m.url + (m.body ?? ""));
  const req = {
    method: m.method,
    url: m.url,
    headers: { host: "localhost", ...m.headers },
    socket: { remoteAddress: m.ip ?? own },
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
      res.writableEnded = true;
      // 卡包是按字节给的；要传给朋友的手机，只能是文字。
      if (typeof body !== "string") body = new TextDecoder().decode(body);
      post({ t: "http", id: m.id, status: res.status, headers, body });
    },
    destroy() {
      res.destroyed = true;
      post({ t: "http", id: m.id, status: 500, headers: {}, body: "{}" });
    },
  };
  app.http.emit("request", req as any, res as any);
}

/** 轮到这位朋友时，多给他一份暗牌重洗过的局面（spare.ts）。 */
function sendSpare(id: number, seat: { room: string; me: string; at: number }) {
  const body = peek(seat.room);
  const room = body && JSON.parse(body);
  if (!room || room.ended || room.revision === seat.at) return;
  seat.at = room.revision;
  const spare = spareState(room.game, seat.me);
  if (spare)
    postSaved({
      t: "data",
      id,
      data: JSON.stringify({
        type: "spare",
        revision: room.revision,
        ...spare,
      }),
    });
}

async function open(id: number, ip?: string) {
  const app = await ready;
  const seat = { room: "", me: "", at: -1 };
  const ws = new WebSocket((out) => {
    if (!ip) return postSaved({ ...out, id });
    postSaved({ ...out, id });
    if (out.t !== "data" || !out.data.startsWith('{"type":"state')) return;
    if (!seat.me && out.data.startsWith('{"type":"state",')) {
      const { room } = JSON.parse(out.data);
      seat.room = room.id;
      seat.me = room.me;
    }
    if (seat.me) sendSpare(id, seat);
  });
  sockets.set(id, { ws, queue: Promise.resolve() });
  ws.once("close", () => sockets.delete(id));
  post({ t: "open", id });
  app.http.emit(
    "upgrade",
    {
      url: "/ws",
      headers: { host: "localhost" },
      socket: { remoteAddress: ip ?? own },
    } as any,
    {
      ws,
      once: ws.once.bind(ws),
      write() {},
      destroy: () => ws.terminate(),
    } as any,
    new Uint8Array() as any,
  );
}

/** 朋友的线。 */
const friends = new Set<number>();
/** 刚打开时存档还没读好，先到的话按顺序等着。 */
let opening: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data: m }: MessageEvent) => {
  if (m.t === "speed") botDelay = m.ms;
  else if (m.t === "bot-failed") botFailed(m.id, m.message);
  else if (m.t === "imported") roomAdded(m.id, m.replace, m.body);
  else if (m.t === "delete-save")
    void ready
      .then(() => (m.save ? removeSave(m.room, m.save) : removeRoom(m.room)))
      .then(
        () => postSaved({ t: "http", id: m.id }),
        (error) => post({ t: "http", id: m.id, error: String(error) }),
      );
  else if (m.t === "http")
    void http(m).catch(() =>
      post({
        t: "http",
        id: m.id,
        status: 503,
        headers: {},
        body: JSON.stringify({ error: "对局读取失败" }),
      }),
    );
  else if (m.t === "hosting") {
    shared = m.room;
    void ready
      .then(async (app) => {
        // relief-plugin.mjs adds this hook only to the phone server.
        if (!("monitor" in app) || typeof app.monitor !== "function")
          throw Error("Missing host monitor");
        if (m.room) await loadRoom(m.room);
        if (m.room === shared) app.monitor(m.room, m.resume === true);
      })
      .catch((error) => post({ t: "fatal", message: String(error) }));
  } else if (m.t === "open") {
    if (m.ip) friends.add(m.id);
    opening = opening.then(() => open(m.id, m.ip));
  } else if (m.t === "data")
    void opening.then(() => {
      const socket = sockets.get(m.id);
      if (!socket) return;
      socket.queue = socket.queue.then(async () => {
        let room: unknown;
        try {
          const said = JSON.parse(m.data);
          room = said?.type === "hello" && said.roomId;
        } catch {
          // 服务端自己会拒绝。
        }
        // 房主换了一间：不是凭证失效，让朋友等着就行。
        if (room && friends.has(m.id) && room !== shared)
          return socket.ws.close(1013, "Another table is open");
        if (typeof room === "string") await loadRoom(room);
        socket.ws.emit("message", m.data, false);
      });
    });
  else if (m.t === "close") {
    friends.delete(m.id);
    void opening.then(() => sockets.get(m.id)?.ws.close(m.code));
  }
};
