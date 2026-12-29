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

  await access("ask");
  const qa = await join("客人甲"),
    qb = await join("客人乙"),
    qc = await join("客人丙");
  await until("三条申请", () => h.r.waiting66?.length === 3);
  ok("申请人重名提示", (await join("客人乙")).taken67?.includes("客人乙"));
  const res = await fetch(url + "/api/rooms/" + id + "/join", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "撤回", cancel67: qc.wait66 }),
  });
  ok(
    "客人撤回",
    (await res.json()).cancelled && !!(await poll(qc.wait66)).error,
  );
  await until("撤回更新", () => h.r.waiting66.length === 2);
  await cmd("batch", {
    tickets: h.r.waiting66.map((t) => t.id),
    approve: true,
  });
  const a = await connect((await poll(qa.wait66)).token),
    b = await connect((await poll(qb.wait66)).token);
  ok(
    "按申请顺序入座",
    h.r.seats.map((s) => s.name).join(",") === "房主,客人甲,客人乙",
  );
  ok("真人重名拒绝", await deny(a, "room66", { op: "rename", name: "房主" }));
  await act(a, "room66", { op: "rename", name: "小甲" });
  ok("客人更名", app.store.get(id).seats[1].name === "小甲");
  a.send({ type: "chat", text: "再等一个人" });
  await pause(260);
  ok("大厅聊天", h.line?.text === "再等一个人");
  ok(
    "客人不能修改玩法",
    await deny(a, "room66", { op: "settings", expansion: true }),
  );
  await act(a, "ready", { ready: true });
  const before = h.r.seats.map((p) => p.id).join();
  await access("private");
  await until("专属", () => h.r.code66);
  const pass = h.r.code66;
  await cmd("settings", {
    expansion: true,
    scenario: {
      format: "nomad-scenario/1",
      name: "试运行",
      rules: { rounds: 6 },
    },
  });
  const r = app.store.get(id);
  ok(
    "玩法回合与头像席位",
    r.expansion &&
      r.scenario.rules.rounds === 6 &&
      r.seats.map((p) => p.id).join() === before,
  );
  ok("保留邀请并重置准备", r.code66 === pass && r.seats.every((p) => !p.ready));
  ok(
    "无效剧本不写入",
    (await deny(h, "room66", {
      op: "settings",
      scenario: { format: "wrong" },
    })) && app.store.get(id).expansion,
  );
  ok(
    "在线玩家不可清理",
    await deny(h, "room66", { op: "vacate", to: b.r.me, bot: true }),
  );
  b.w.close();
  await until(
    "离线",
    () => h.r.seats.find((s) => s.id === b.r.me)?.connected === false,
  );
  ok("其他客人不能清退", await deny(a, "room66", { op: "vacate", to: b.r.me }));
  await cmd("vacate", { to: b.r.me, bot: true });
  ok("离线席位转人机", app.store.get(id).seats[2].bot);
  a.w.close();
  await until(
    "离线甲",
    () => h.r.seats.find((s) => s.id === a.r.me)?.connected === false,
  );
  await cmd("vacate", { to: a.r.me });
  ok("移出离线席", app.store.get(id).seats.length === 2);
  await access("ask");
  const q = await join("客人丁"),
    q2 = await join("客人戊");
  await until("又来两人", () => h.r.waiting66.length === 2);
  await cmd("batch", {
    tickets: h.r.waiting66.map((t) => t.id),
    approve: false,
  });
  ok(
    "批量拒绝",
    !!(await poll(q.wait66)).error && !!(await poll(q2.wait66)).error,
  );
  await act(h, "ready", { ready: true });
  await act(h, "start");
  for (const op of ["settings", "rename", "vacate"])
    ok("开局后拒绝" + op, await deny(h, "room66", { op, name: "x" }));
} finally {
  for (const w of sockets) w.close();
  await app.close();
}
