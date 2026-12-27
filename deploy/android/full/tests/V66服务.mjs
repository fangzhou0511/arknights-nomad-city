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
  await access("private");
  await until("专属码", () => h.r.code66);
  ok("仅限邀请拒绝普通链接", !!(await join("路人")).error);
  const a = await connect((await join("朋友甲", h.r.code66)).token);
  ok("客人不见邀请码", !a.r.code66);
  await access("locked");
  ok("锁房拦截新入座", !!(await join("路人乙")).error);
  ok("锁房允许原凭证", !!(await join("朋友甲", null, a.token)).token);
  ok(
    "非房主不能调权限",
    await deny(a, "room66", { op: "access", access: "open" }),
  );
  await access("ask");
  const q = await join("朋友乙");
  await until("申请", () => h.r.waiting66?.length);
  const first = h.r.waiting66[0].id;
  await cmd("reply", { ticket: first, approve: false });
  ok("拒绝", !!(await poll(q.wait66)).error);
  ok(
    "过期申请",
    await deny(h, "room66", { op: "reply", ticket: first, approve: true }),
  );
  await cmd("bots", { bots: [{}, {}] });
  const q2 = await join("朋友乙");
  await until("满房申请", () => h.r.waiting66?.length);
  const ticket = h.r.waiting66[0].id;
  ok(
    "不能替换真人",
    await deny(h, "room66", {
      op: "reply",
      ticket,
      approve: true,
      replace: a.r.me,
    }),
  );
  await cmd("reply", {
    ticket,
    approve: true,
    replace: h.r.seats.find((p) => p.bot).id,
  });
  const b = await connect((await poll(q2.wait66)).token);
  ok(
    "满房让座保留原真人",
    b.r.seats.some((p) => p.id === a.r.me) && b.r.seats.length === 4,
  );
  await cmd("bots", { bots: [] });
  ok("批量移除只动人机", app.store.get(id).seats.length === 3);
  for (const p of [h, a, b]) await act(p, "ready", { ready: true });
  await act(h, "start");
  await until("进入", () => [h, a, b].every((p) => p.r.game));
  ok("开局后不能换座", await deny(h, "room66", { op: "bots", bots: [] }));
  const actor = [h, a, b].find((p) => p.r.game.actions.length),
    sender = actor === h ? a : h;
  for (let i = 0; i < 2; i++) sender.send({ type: "nudge66", to: actor.r.me });
  await pause(300);
  ok("提醒限频", actor.taps === 1);
  h.send({
    type: "chat",
    text: "测试卡",
    card66: { title: "测试卡", image: "/assets/test.webp", text: "卡面" },
  });
  await pause(250);
  ok("卡面送达", a.line?.card66?.image === "/assets/test.webp");
  for (let i = 0; i < 12; i++) await act(h, "save-game");
  const old = app.store.saves(id)[11].id;
  await act(h, "lock66", { saveId: old, lock: true });
  ok("锁档禁止删", await deny(h, "delete-save", { saveId: old }));
  ok("锁档禁止覆盖", await deny(h, "save-game", { replace66: old }));
  await act(h, "lock66", { saveId: old, lock: false });
  const insert = app.store.addSave.bind(app.store);
  app.store.addSave = () => {
    throw Error("模拟写入失败");
  };
  ok(
    "写入失败保留旧档",
    (await deny(h, "save-game", { replace66: old })) &&
      !!app.store.getSave(id, old),
  );
  app.store.addSave = insert;
  await act(h, "save-game", { replace66: old });
  ok(
    "覆盖后仍12档",
    app.store.saves(id).length === 12 && !app.store.getSave(id, old),
  );
} finally {
  for (const w of sockets) w.close();
  await app.close();
}
