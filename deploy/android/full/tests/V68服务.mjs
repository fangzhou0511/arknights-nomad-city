// 局内模拟时钟只作用于本测试进程。保留原服务对局协议与规则，故意推迟代打的返回。
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { withRelief } from "../relief-plugin.mjs";
const file = pathToFileURL(process.argv[2] + "/apps/server/src/server.ts").href;
registerHooks({
  load(url, context, next) {
    if (url !== file) return next(url, context);
    return {
      format: "module-typescript",
      shortCircuit: true,
      source: withRelief(readFileSync(new URL(url), "utf8")),
    };
  },
});
const { createGameServer } = await import(file);
const now = performance.now.bind(performance);
let extra = 0;
Object.defineProperty(performance, "now", { value: () => now() + extra });
let pending;
const app = createGameServer({
  database: ":memory:",
  botDelayMs: 1,
  botExecutor: {
    plan: (ctx, signal) =>
      new Promise((resolve) => {
        pending = { ctx, resolve, signal };
      }),
    close: async () => {},
  },
});
const sockets = [];
function ok(name, yes) {
  if (!yes) throw Error(name);
  console.log("✓", name);
}
async function until(name, test) {
  for (let i = 0; i < 350; i++) {
    if (test()) return;
    await pause(20);
  }
  throw Error(name);
}
try {
  app.http.listen(0, "127.0.0.1");
  await once(app.http, "listening");
  const url = "http://127.0.0.1:" + app.http.address().port;
  let id;
  async function add(name) {
    const res = await fetch(
      url + "/api/rooms" + (id ? "/" + id + "/join" : ""),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, installed: [] }),
      },
    );
    const data = await res.json();
    if (!data.room) throw Error(data.error);
    id = data.room.id;
    return connect(data.token);
  }
  async function connect(token) {
    const w = new WebSocket(url.replace("http", "ws") + "/ws");
    sockets.push(w);
    const p = { token, errors: [], w, send: (m) => w.send(JSON.stringify(m)) };
    w.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === "chat") p.line = m.line;
      if (m.type === "nudge66") p.taps = (p.taps || 0) + 1;
      if (m.type === "review") p.preview = m;
      if (m.type === "managed-summary") p.report = m.summary;
      if (m.type === "state") p.r = m.room;
      if (m.type === "error") p.errors.push(m.message);
    };
    await once(w, "open");
    p.send({ type: "hello", roomId: id, token, installed: [] });
    await until("认证", () => p.r);
    return p;
  }
  const h = await add("房主");
  app.monitor(id);
  const act = async (p, type, fields = {}) => {
    const rev = app.store.get(id).revision;
    p.send({ type, revision: rev, requestId: randomUUID(), ...fields });
    await until(
      type,
      () => p.errors.length || app.store.get(id).revision > rev,
    );
    if (p.errors.length) throw Error(p.errors.join());
  };
  const cmd = (op, data) => act(h, "room66", { op, ...data });
  const deny = async (p, type, data) => {
    try {
      await act(p, type, data);
    } catch {
      p.errors = [];
      return true;
    }
    return false;
  };
  const access = (value) => cmd("access", { access: value });
  const join = async (name, secret, token) =>
    (
      await fetch(url + "/api/rooms/" + id + "/join", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify({ name, pass66: secret, installed: [] }),
      })
    ).json();
  const poll = async (k) =>
    (await fetch(url + "/api/rooms/" + id + "?wait66=" + k)).json();

  const post = async (token, options) =>
    (
      await fetch(url + "/api/rooms/" + id + "/join", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify({ name: "转入", ...options }),
      })
    ).json();
  await access("private");
  await until("收到邀请码", () => h.r.code66);
  const g = await connect((await join("雪", h.r.code66)).token);
  ok("房主不能转移", !!(await post(h.token, { issue68: true })).error);
  ok("无凭证禁止授权", !!(await post("", { issue68: true })).error);
  let key = (await post(g.token, { issue68: true })).ticket68;
  ok("一次授权", key?.length === 48);
  await post(g.token, { cancelMove68: true });
  ok(
    "撤销后留在浏览器",
    !!(await post("", { move68: key })).error && g.w.readyState === 1,
  );
  const clock = Date.now;
  key = (await post(g.token, { issue68: true })).ticket68;
  Date.now = () => clock() + 62000;
  ok("超时失效", !!(await post("", { move68: key })).error);
  Date.now = clock;
  key = (await post(g.token, { issue68: true })).ticket68;
  const res = await post("", { move68: key });
  if (!res.token) throw Error(res.error);
  const a = await connect(res.token);
  await until("原端断开", () => g.w.readyState === 3);
  ok("保持本人席位", g.r.me === a.r.me && g.token !== a.token);
  ok(
    "旧端和重放失效",
    !!(await post("", { move68: key })).error &&
      !!(await post(g.token, { issue68: true })).error,
  );
  ok("客人不能开自动", await deny(a, "room66", { op: "auto", count: 2 }));
  await cmd("auto", { count: 2 });
  await act(a, "ready", { ready: true });
  await cmd("settings", {
    expansion: true,
    oripathy: false,
    expert: false,
    fanCards: [],
    scenario: {
      format: "nomad-scenario/1",
      name: "快局",
      rules: { rounds: 7 },
    },
  });
  await until("变更", () => a.r.diff68?.length);
  ok(
    "规则差异和准备重置",
    !a.r.seats.some((s) => s.ready) && a.r.diff68.join("").includes("7"),
  );
  console.log(a.r.diff68);
  ok("未准备不能开", await deny(h, "start", { auto68: true }));
  await act(a, "ready", { ready: true });
  await act(h, "ready", { ready: true });
  await cmd("auto", { count: 0 });
  ok("取消后拒绝旧指令", await deny(h, "start", { auto68: true }));
  await cmd("auto", { count: 2 });
  await act(h, "start", { auto68: true });
  await act(h, "save-game");
  const save = app.store.saves(id)[0].id;
  ok("无效建议", await deny(a, "suggest68", { save: "invalid" }));
  await act(a, "suggest68", { save });
  await until("房主收到", () => h.r.ask68);
  ok("只通知房主，尚未投票", !a.r.ask68 && !h.r.vote);
  ok("拒绝重复建议", await deny(a, "suggest68", { save }));
  await act(h, "suggest68", { until: h.r.ask68.until });
  ok("已拒绝", !app.store.get(id).ask68);
  Date.now = () => clock() + 20000;
  await act(a, "suggest68", { save });
  await act(h, "load-save", { saveId: save });
  await until("投票", () => a.r.vote);
  ok("正常读档投票", !!a.r.vote && !app.store.get(id).ask68);
  Date.now = clock;
} finally {
  for (const w of sockets) w.close();
  await app.close();
}
