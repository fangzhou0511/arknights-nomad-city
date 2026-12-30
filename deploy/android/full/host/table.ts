// 和朋友玩：这台手机开房（把别人的请求转给本机服务端），或者去连别人开的房。
// 真正的网络在 App 外壳里（Table.java），这里只传话。界面用 window.nomadTable。
import { guestPath } from "./guest-path.ts";
import { note } from "./journal.ts";
import { BUILD } from "./record.ts";
import {
  checkBuild,
  checkRoom,
  type PlatformReply,
} from "../../../../packages/shared/platform.ts";

type Wire = {
  send(what: string, id: number, a: string, b: string, c: string): void;
  invited?(): string;
  trusted?(): boolean;
  askTrust?(): void;
  askCamera?(): void;
  askNote?(): void;
  share?(text: string): void;
  browse?(url: string): void;
};
const wire = (window as any).nomadWire as Wire | undefined;
const tell = (what: string, id = 0, a = "", b = "", c = "") =>
  wire?.send(what, id, a, b, c);

export type Answer = {
  status: number;
  body: string;
  headers?: Record<string, string>;
};
/** 本机服务端这一头，由 page.ts 接上。ip 有值就是朋友发来的。 */
type Server = {
  ask(
    method: string,
    url: string,
    headers: Record<string, string>,
    body: string,
    ip?: string,
  ): Promise<Answer>;
  open(ip: string, heard: (m: any) => void): number;
  post(m: unknown): void;
};
export type Card = {
  app: "nomad-city";
  version: string;
  at: string;
  rules: string;
  room: string;
  host: string;
  phase: string;
  round: number | null;
  seats: number;
  most: number;
};
export type Near = { base: string; card: Card };
/** 记着哪个房间在谁那里。 */
export type Away = {
  base: string;
  host: string;
  app: boolean;
  hostId?: string;
};

const read = <T>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
};
const HOSTING = "nomad:hosting";
const AWAY = "nomad:remote:";
export const awayOf = (room: string) => read<Away>(AWAY + room);

let server: Server;
/** 正在开的房。port 是 0 时还没开好。 */
let hosting = read<{ room: string; port: number; done?: true }>(HOSTING);
let addresses: string[] = [];
let ready = false;
let problem = "";
let card: Card | null = null;
const watchers = new Set<() => void>();
const changed = () => {
  shown = snapshot();
  for (const call of watchers) call();
};
const snapshot = () => ({
  room: hosting?.room ?? null,
  port: hosting?.port ?? 0,
  addresses,
  ready,
  problem,
  guests: guests.size,
});

// ---- 房主 ----

/** 外壳里的一条线 → 本机服务端里的那一条。 */
const guests = new Map<number, number>();
let shown = snapshot();

async function readCard() {
  if (!hosting) return null;
  const { status, body } = await server.ask(
    "GET",
    `/api/rooms/${hosting.room}`,
    {},
    "",
  );
  if (status !== 200) return null;
  const room = JSON.parse(body);
  if (hosting?.room !== room.id) return null;
  (window as any).nomadGuests = room.seats
    .filter((s: any) => !s.bot && s.connected && s.id !== room.hostId)
    .map((s: any) => s.name);
  card = {
    app: "nomad-city",
    version: BUILD.version,
    at: BUILD.at,
    rules: BUILD.rules,
    room: room.id,
    host: room.seats.find((s: any) => s.id === room.hostId)?.name ?? "",
    phase: room.phase,
    round: room.round,
    seats: room.seats.length,
    most: room.targetPlayers ?? 4,
  };
  tell("card", 0, room.access66 === "private" ? "{}" : JSON.stringify(card));
  return card;
}
let lastNote = "";
function noteText() {
  return `房间 ${hosting?.room} · ${guests.size ? `连着 ${guests.size} 位朋友` : "等朋友加入"}`;
}
function sayNote() {
  if (!hosting || !ready || noteText() === lastNote) return;
  tell("note", 0, "", (lastNote = noteText()));
}
function start(resume = false) {
  if (!hosting) return;
  problem = "";
  server.post({ t: "hosting", room: hosting.room, resume });
  tell("host", 0, String(hosting.port || 18105), (lastNote = noteText()));
  void readCard();
}
function open(room: string, resume = false, previous?: string) {
  const continuing = !!previous && hosting?.room === previous && ready;
  hosting = { room, port: hosting?.port ?? 0 };
  localStorage.setItem(HOSTING, JSON.stringify(hosting));
  note("开房", { room });
  wire?.askNote?.();
  if (continuing) {
    server.post({ t: "hosting", room });
    void readCard();
  } else start(resume);
  changed();
}
function close() {
  note("关房", { room: hosting?.room });
  localStorage.removeItem(HOSTING);
  hosting = null;
  (window as any).nomadGuests = [];
  ready = false;
  card = null;
  server.post({ t: "hosting", room: null });
  tell("unhost");
  changed();
}

async function answer(
  id: number,
  request: string,
  authorization: string,
  body: string,
) {
  const [method, ip, url] = request.split(" ");
  const path = guestPath(url) ?? "";
  let reply: Answer = {
    status: 404,
    body: JSON.stringify({ error: "房主没有开这个房间" }),
  };
  try {
    if (
      hosting &&
      method === "POST" &&
      path === "/api/rooms/" + hosting.room + "/invite-status"
    ) {
      const { key, state, name, seat } = JSON.parse(body);
      if (
        typeof key === "string" &&
        /^[a-z0-9-]{6,50}$/.test(key) &&
        ["待查看", "已查看", "已拒绝", "已加入"].includes(state) &&
        typeof name === "string"
      ) {
        window.dispatchEvent(
          new CustomEvent("receipt65", {
            detail: {
              room: hosting.room,
              key,
              state,
              name: name.slice(0, 16),
              seat: typeof seat === "string" ? seat.slice(0, 64) : "",
            },
          }),
        );
        reply = { status: 200, body: "{}" };
      }
    } else if (
      hosting &&
      method === "GET" &&
      (path === "/api/platform" ||
        path === "/api/platform/rooms/" + hosting.room)
    ) {
      const build = BUILD.platform;
      if (path === "/api/platform")
        reply = { status: 200, body: JSON.stringify({ build }) };
      else {
        const current = await server.ask(
          "GET",
          "/api/rooms/" + hosting.room,
          {},
          "",
          ip,
        );
        if (current.status === 200) {
          const r = JSON.parse(current.body);
          const room = {
            id: r.id,
            oripathy: !!r.oripathy,
            rulesVersion: r.oripathy
              ? build.rules.oripathy
              : build.rules.founders,
            fanCards: r.fanCards ?? [],
          };
          reply = { status: 200, body: JSON.stringify({ build, room }) };
        }
      }
    } else if (hosting && method === "GET" && path === "/api/health") {
      // A desktop guest reads the protocol version before joining a room.
      reply = {
        status: 200,
        body: JSON.stringify({
          status: "ok",
          rulesVersion: BUILD.rulesVersion,
        }),
      };
    } else if (method === "GET" && path === "/api/table") {
      const now = await readCard();
      if (now) reply = { status: 200, body: JSON.stringify(now) };
    } else if (
      hosting &&
      method === "GET" &&
      /^\/api\/packs\/[0-9a-f]{16}$/.test(path)
    ) {
      // 这间房用的自制卡，朋友进房时来拿。
      reply = await server.ask(method, path, {}, "", ip);
    } else if (
      hosting &&
      (path === `/api/rooms/${hosting.room}` ||
        path.startsWith(`/api/rooms/${hosting.room}/`))
    )
      reply = await server.ask(
        method,
        url,
        {
          "content-type": "application/json",
          ...(authorization && { authorization }),
        },
        body,
        ip,
      );
  } catch (error) {
    reply = { status: 500, body: JSON.stringify({ error: String(error) }) };
  }
  tell("answer", id, String(reply.status), reply.body);
}

// ---- 客人 ----

let sequence = 0;
const fetching = new Map<number, (a: Answer) => void>();
export const remoteAsk = (
  method: string,
  url: string,
  authorization = "",
  body = "",
) =>
  new Promise<Answer>((ok) => {
    const id = ++sequence;
    fetching.set(id, ok);
    tell("fetch", id, method + " " + url, authorization, body);
  });
const lines = new Map<number, RemoteSocket>();
export class RemoteSocket {
  readyState = 0;
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  private id = ++sequence;
  constructor(base: string) {
    lines.set(this.id, this);
    tell("dial", this.id, base.replace(/^http/, "ws") + "/ws");
  }
  heard(what: string, a: string, b: string) {
    if (what === "dialed") {
      this.readyState = 1;
      this.onopen?.(new Event("open"));
    } else if (what === "heard") {
      if (this.readyState === 1) this.onmessage?.({ data: a });
    } else {
      this.readyState = 3;
      lines.delete(this.id);
      this.onclose?.({ code: Number(a), reason: b });
    }
  }
  send(data: string) {
    if (!/^\{"type":"(hello|chat|beat)/.test(data))
      note("操作", { sent: data.slice(0, 300), far: true });
    tell("tell", this.id, data);
  }
  close() {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    tell("drop", this.id);
  }
}

/** 从一整条链接、「192.168.1.5:18105」或只有地址里读出要连哪里。 */
export function readAddress(
  text: string,
): { base: string; room: string } | null {
  let words = text.trim().replace(/：/g, ":").replace(/。/g, ".");
  const link = /((?:https?|nomadcity105|nomadcitypreview):\/\/\S+)/i.exec(
    words,
  )?.[1];
  if (link) words = link;
  try {
    const url = new URL(/^\w+:\/\//.test(words) ? words : "http://" + words);
    if (
      url.protocol === "nomadcity105:" ||
      url.protocol === "nomadcitypreview:"
    )
      return readAddress(
        `${url.searchParams.get("at")}/room/${url.searchParams.get("room")}?invite=${encodeURIComponent(url.searchParams.get("invite") || "")}`,
      );
    if (
      !/^https?:$/.test(url.protocol) ||
      !/^(\[[\da-f:]+\]|[\w-]+(\.[\w-]+)+|localhost)$/i.test(url.hostname)
    )
      return null;
    // 光写地址，就当是 App 开的房；写了 https 的是网上的服务器。
    if (!url.port && !link && /^[\d.]+$/.test(url.hostname)) url.port = "18105";
    const secret = url.searchParams.get("invite"),
      key = /\/room\/([a-z0-9]{6})/i.exec(url.pathname)?.[1]?.toUpperCase();
    if (key && secret && /^[a-f0-9]{32}$/.test(secret))
      sessionStorage.setItem("pass66:" + url.origin + "/" + key, secret);
    return {
      base: url.origin,
      room:
        /\/room\/([a-z0-9]{6})/i.exec(url.pathname)?.[1].toUpperCase() ?? "",
    };
  } catch {
    return null;
  }
}
export class JoinProblem extends Error {
  /** 版本不一样时，去哪里下载房主的那一份。 */
  update?: string;
}
/** 连上看看对不对，对的话记下来，以后这个房间的请求都发到那里。返回房间码。 */
async function probe(base: string, room: string) {
  const answer = await remoteAsk("GET", base + "/api/table");
  if (!answer.status)
    throw new JoinProblem(
      "没连上。看看你们是不是连着同一个 Wi-Fi（或者连房主的热点），房主有没有把游戏开着",
    );
  let far: Card | null = null;
  try {
    far = JSON.parse(answer.body);
  } catch {
    // 不是我们的服务器。
  }
  if (far?.app === "nomad-city" && /^[A-Z0-9]{6}$/.test(far.room)) {
    if (far.rules !== BUILD.rules) {
      const wrong = new JoinProblem(
        `两边版本不一样，规则会对不上。房主是 ${far.at} 打的包，你是 ${BUILD.at}`,
      );
      if (far.at > BUILD.at) wrong.update = base + "/app.apk";
      else wrong.message += "，请房主更新";
      throw wrong;
    }
    if (room && room !== far.room)
      throw new JoinProblem(`房主现在开的是 ${far.room}，不是 ${room}`);
    room = far.room;
  } else {
    // PC and platform hosts require the room code.
    if (!room) throw new JoinProblem("这个地址是电脑版的，还要填 6 位房间码");
  }
  if (!/^[A-Z0-9]{6}$/.test(room)) throw new JoinProblem("请检查房间码");
  const profile = await remoteAsk("GET", base + "/api/platform/rooms/" + room);
  let modules: string[];
  try {
    if (profile.status !== 200)
      throw Error("房主未提供有效的版本信息，请核对房号并更新客户端");
    const info: PlatformReply = JSON.parse(profile.body);
    checkBuild(BUILD.platform, info.build);
    modules = checkRoom(BUILD.platform, room, info.room);
  } catch (e) {
    throw new JoinProblem(e instanceof Error ? e.message : "联网校验失败");
  }
  const result = await remoteAsk("GET", base + "/api/rooms/" + room);
  if (result.status !== 200)
    throw new JoinProblem("没找到这间房，请确认房间码或让房主重新开放");
  let data;
  try {
    data = JSON.parse(result.body);
  } catch {}
  if (
    data?.id !== room ||
    JSON.stringify(data.fanCards ?? []) !== JSON.stringify(modules) ||
    !Array.isArray(data.seats) ||
    data.seats.length > 6 ||
    !data.seats.every(
      (s: any) => typeof s?.name === "string" && typeof s.id === "string",
    ) ||
    typeof data.hostId !== "string" ||
    typeof data.phase !== "string" ||
    (data.round != null && !Number.isInteger(data.round)) ||
    (data.targetPlayers != null && !Number.isInteger(data.targetPlayers))
  )
    throw new JoinProblem("房间信息无效，原席位未变");
  return { room: data, app: far?.app === "nomad-city" };
}
async function reach(
  base: string,
  room: string,
  valid = () => true,
  expected?: string,
) {
  const probeResult = await probe(base, room);
  if (!valid()) throw new JoinProblem("已取消连接");
  const info = probeResult.room;
  if (info.ended || info.phase === "finished")
    throw new JoinProblem("本局已结束");
  room = info.id;
  if (
    (expected && expected !== info.hostId) ||
    (awayOf(room)?.hostId && awayOf(room)?.hostId !== info.hostId)
  )
    throw new JoinProblem("房主身份有变化，已保留原席位");
  const old = awayOf(room);
  if (!old && localStorage.getItem("nomad:seat:" + room))
    throw new JoinProblem("房间码与本机对局相同，已保留本机席位");
  const away: Away = {
    base,
    hostId: info.hostId,
    host: info.seats.find((s: any) => s.id === info.hostId)?.name ?? "",
    app: probeResult.app,
  };
  localStorage.setItem(AWAY + room, JSON.stringify(away));
  note("去连", { room, app: away.app });
  return room;
}

/** 房主换了 Wi-Fi，地址会变：喊一声，找回开着同一个房间的那台。 */
async function follow(room: string) {
  const away = awayOf(room);
  if (!away?.app || !away.hostId) return;
  const near = await look();
  const found = near.find((n) => n.card.room === room);
  if (found && found.base !== away.base) {
    try {
      const candidate = await probe(found.base, room);
      if (
        !candidate.app ||
        (away.hostId && candidate.room.hostId !== away.hostId) ||
        awayOf(room)?.base !== away.base
      )
        return;
      localStorage.setItem(
        AWAY + room,
        JSON.stringify({
          ...away,
          base: found.base,
          hostId: candidate.room.hostId,
        }),
      );
    } catch {
      return;
    }
    note("房主换了地址", { room });
  }
}
let looking: Promise<Near[]> | null = null;
let near: Near[] = [];
let looked = () => {};
const spotted = new Set<(list: Near[]) => void>();
function look(each?: (list: Near[]) => void) {
  if (each) spotted.add(each);
  looking ??= new Promise<Near[]>((ok) => {
    near = [];
    looked = () => {
      looking = null;
      spotted.clear();
      ok(near);
    };
    tell("look");
  });
  return looking;
}

(window as any).nomadHeard = (
  what: string,
  id: number,
  a: string,
  b: string,
  c: string,
) => {
  switch (what) {
    // 房主
    case "hosting":
      if (!hosting) return tell("unhost");
      if (hosting.port !== id)
        localStorage.setItem(
          HOSTING,
          JSON.stringify((hosting = { ...hosting, port: id })),
        );
      if (
        ready &&
        addresses.slice().sort().join(",") !== a.split(",").sort().join(",")
      ) {
        window.dispatchEvent(
          new CustomEvent("wifi65", {
            detail: { room: hosting.room, address: a.split(",")[0] },
          }),
        );
      }
      addresses = a ? a.split(",") : [];
      ready = true;
      return changed();
    case "host-failed":
      ready = false;
      problem = a;
      return changed();
    case "host-lost":
      ready = false;
      return start();
    case "ask":
      return void answer(id, a, b, c);
    case "open": {
      const inner = server.open(a, (m) => {
        if (m.t === "data") tell("say", id, m.data);
        else if (m.t === "close")
          tell("hang", id, String(m.code), m.reason ?? "");
      });
      guests.set(id, inner);
      sayNote();
      return changed();
    }
    case "data":
      return server.post({ t: "data", id: guests.get(id), data: a });
    case "gone":
      server.post({ t: "close", id: guests.get(id), code: 1000 });
      guests.delete(id);
      sayNote();
      return changed();
    // 客人
    case "fetched":
      fetching.get(id)?.({ status: Number(a), body: b });
      return void fetching.delete(id);
    case "found":
      try {
        const found = JSON.parse(b) as Card;
        if (found.app !== "nomad-city" || found.room === hosting?.room) return;
        near = [
          ...near.filter((n) => n.card.room !== found.room),
          { base: a, card: found },
        ];
        for (const call of spotted) call(near);
      } catch {
        // 别的软件也在用这个号。
      }
      return;
    case "looked":
      return looked();
    default:
      lines.get(id)?.heard(what, a, b);
  }
};
(window as any).nomadInvited = () => dispatchEvent(new Event("nomad-invited"));

/** 接上本机服务端。上次开着房被系统停掉的话，马上照原样开起来，大家自己会连回来。 */
export function startTable(inner: Server) {
  server = inner;
  if (!wire) return;
  if (
    hosting?.done ||
    (hosting && !localStorage.getItem("nomad:seat:" + hosting.room))
  ) {
    localStorage.removeItem(HOSTING);
    hosting = null;
  }
  if (hosting) {
    note("接着开房", { room: hosting.room });
    if (location.pathname === "/")
      history.replaceState(null, "", "/room/" + hosting.room);
    start();
  }
  shown = snapshot();
  // 换了 Wi-Fi 或切出去又回来：地址重新问一遍；连着的人数和名片也跟着更新。
  const check = () => {
    if (!hosting) return;
    if (ready) tell("where");
    void readCard();
  };
  setInterval(check, 5000);
  window.addEventListener("online", check);
  window.addEventListener("focus", check);
  document.addEventListener(
    "visibilitychange",
    () => document.hidden || check(),
  );
}

(window as any).nomadTable = wire && {
  subscribe(call: () => void) {
    watchers.add(call);
    return () => void watchers.delete(call);
  },
  get: () => shown,
  open,
  close,
  /** 这局打完了：下次打开 App 不用再自动开房。 */
  done(room: string) {
    if (hosting?.room !== room || hosting.done) return;
    localStorage.setItem(
      HOSTING,
      JSON.stringify((hosting = { ...hosting, done: true })),
    );
  },
  look,
  follow,
  reach,
  probe,
  receipt65: (base: string, room: string, body: string) =>
    remoteAsk("POST", base + "/api/rooms/" + room + "/invite-status", "", body),
  liveGuest: (active: boolean) => tell("live-guest", 0, "", active ? "1" : "0"),
  alertGame: (text: string) => tell("turn-note", 0, "", text),
  askNote: () => wire.askNote?.(),
  readAddress,
  awayOf,
  forget: (room: string) => localStorage.removeItem(AWAY + room),
  invited: () => wire.invited?.() ?? "",
  trusted: () => wire.trusted?.() ?? true,
  askTrust: () => wire.askTrust?.(),
  share: (text: string) => wire.share?.(text),
  browse: (url: string) => wire.browse?.(url),
  askCamera: () => wire.askCamera?.(),
};
