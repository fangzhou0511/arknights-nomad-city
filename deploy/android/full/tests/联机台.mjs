// 联机测试用的台子：真的 Table.java、几个网页、一条随时能掐断的假网络。用法见 联机回归.mjs。
import { execFileSync, spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import { mkdtempSync, rmSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "./edge.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(what, check, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(80)) {
    const got = await check();
    if (got) return got;
  }
  throw new Error("等不到：" + what);
}

const javaTool = (name) =>
  process.env.JAVA_HOME
    ? join(
        process.env.JAVA_HOME,
        "bin",
        name + (process.platform === "win32" ? ".exe" : ""),
      )
    : name;
// 同一次回归里的几台虚拟手机共享一个临时 UDP 端口，只在本机找房。
const probe = createSocket("udp4");
await new Promise((resolve, reject) => {
  probe.once("error", reject);
  probe.bind(0, "127.0.0.1", resolve);
});
const discoveryPort = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const children = new Set();
let classes;
function compile() {
  if (classes) return classes;
  classes = mkdtempSync(join(tmpdir(), "nomad-bench-"));
  execFileSync(
    javaTool("javac"),
    [
      "-encoding",
      "UTF-8",
      "--release",
      "11",
      "-Xlint:-options",
      "-d",
      classes,
      join(here, "../native/java/cn/nomadcity/fullpreview/Table.java"),
      join(here, "TableBench.java"),
    ],
    { windowsHide: true },
  );
  return classes;
}
const pack = (t) => Buffer.from(t).toString("base64"),
  unpack = (t) => Buffer.from(t, "base64").toString();

export const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || undefined,
  args: (process.env.BROWSER_ARGS ?? "").split(" ").filter(Boolean),
});
function cleanup() {
  for (const child of children) child.kill();
  if (
    classes &&
    dirname(classes) === resolve(tmpdir()) &&
    basename(classes).startsWith("nomad-bench-")
  ) {
    rmSync(classes, { recursive: true, force: true, maxRetries: 4 });
    classes = undefined;
  }
}
browser.once("disconnected", cleanup);
process.once("exit", cleanup);

/** 一台装了 App 的手机：网页 + Table.java。kill() 像系统停掉它，start() 像再点开图标。 */
export async function phone({ web, home, width = 915, height = 412 }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1.5,
    hasTouch: true,
    isMobile: true,
  });
  const it = {
    context,
    page: null,
    java: null,
    errors: [],
    heard: [],
    calls: [],
    nearby: true,
  };
  await context.exposeBinding("nomadSend", (_, what, id, a, b, c) => {
    if (what === "turn-note" || what === "live-guest") {
      it.calls.push([what, b]);
      return;
    }
    if (what === "note") return;
    // 初次开房时由系统分配回环端口。重新打开时仍用游戏保存的端口。
    if (what === "host" && a === "18105") a = "0";
    it.java?.stdin.write(
      [what, id, pack(a), pack(b), pack(c)].join(" ") + "\n",
    );
  });
  await context.exposeBinding(
    "nomadCall",
    (_, name, text) => void it.calls.push([name, text]),
  );
  await context.addInitScript(() => {
    const call =
      (name) =>
      (text = "") =>
        void window.nomadCall(name, text);
    window.nomadWire = {
      send: (...all) => void window.nomadSend(...all),
      invited: () => {
        const now = sessionStorage.getItem("test:invited") ?? "";
        sessionStorage.removeItem("test:invited");
        return now;
      },
      trusted: () => false,
      askTrust: call("askTrust"),
      askNote: call("askNote"),
      share: call("share"),
      browse: call("browse"),
      askCamera: call("askCamera"),
    };
  });
  it.start = async (path = "/") => {
    const java = (it.java = spawn(
      javaTool("java"),
      [
        "-Xmx128m",
        "-cp",
        compile(),
        "cn.nomadcity.fullpreview.TableBench",
        resolve(web),
        String(discoveryPort),
      ],
      { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] },
    ));
    children.add(java);
    java.once("exit", () => children.delete(java));
    java.stdin.on("error", (error) => {
      if (!java.killed) it.errors.push(error.message);
    });
    const page = (it.page = await context.newPage());
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => it.errors.push(e.message));
    let order = Promise.resolve();
    createInterface({ input: java.stdout }).on("line", (line) => {
      const [what, id, a, b, c] = line.split(" ");
      const args = [what, Number(id), unpack(a), unpack(b), unpack(c)];
      // 线掐断时别让他从「附近的房间」绕过去。
      if (what === "found" && !it.nearby) return;
      it.heard.push(args);
      order = order
        .then(() => page.evaluate((all) => window.nomadHeard?.(...all), args))
        .catch(() => {});
    });
    await page.goto(home + path);
    return page;
  };
  it.kill = async () => {
    it.java.kill();
    await it.page.close();
  };
  return it;
}
/** 朋友的浏览器，没装 App。 */
export async function visitor(url, { width = 915, height = 412, agent } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1.5,
    hasTouch: true,
    isMobile: true,
    userAgent: agent,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const it = { context, page, errors: [] };
  page.on("pageerror", (e) => it.errors.push(e.message));
  await page.goto(url);
  return it;
}

/** 夹在中间的网络。cut：线断、也连不上；freeze：线还在，但什么都过不去；heal：恢复。 */
export async function network(port) {
  const pairs = new Set();
  let state = "ok";
  const it = { port: 0, sent: [] };
  const server = createServer((near) => {
    if (state === "cut") return near.destroy();
    const far = connect(port, "127.0.0.1");
    const pair = [near, far];
    pairs.add(pair);
    const end = () => {
      pairs.delete(pair);
      near.destroy();
      far.destroy();
    };
    for (const s of pair) {
      s.on("error", end);
      s.on("close", end);
    }
    const pass = (to, back) => (data) => {
      if (state === "ok" || (state === "deaf" && !back)) to.write(data);
    };
    near.on("data", pass(far, false));
    far.on("data", pass(near, true));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  it.port = server.address().port;
  it.cut = () => {
    state = "cut";
    for (const p of [...pairs]) p[0].destroy();
  };
  browser.once("disconnected", () => {
    it.cut();
    server.close();
  });
  it.freeze = () => void (state = "freeze");
  /** 发得出去，收不回来：房主已经照做了，客人不知道。 */
  it.deaf = () => void (state = "deaf");
  it.heal = () => {
    // 冻住期间丢了字节的线不能再用，和真的一样由两头重连。
    if (state !== "ok") for (const p of [...pairs]) p[0].destroy();
    state = "ok";
  };
  return it;
}

/** 从 React 里拿到这一页正在用的 net（useRoom 的结果），不改游戏代码。 */
export const NET = `(() => {
  const root = document.getElementById("root");
  const key = Object.keys(root).find((k) => k.startsWith("__reactContainer"));
  // 页面刚打开，界面还没画。
  if (!key) return;
  const stack = [root[key].stateNode.current];
  while (stack.length) {
    const f = stack.pop();
    if (f.memoizedProps?.net?.send) return f.memoizedProps.net;
    if (f.sibling) stack.push(f.sibling);
    if (f.child) stack.push(f.child);
  }
})()`;
export const look = (page) =>
  page.evaluate(`(() => {
  const n = ${NET};
  if (!n) return null;
  const g = n.room?.game;
  return { status: n.status, busy: n.busy, error: n.error, away: n.away, revision: n.room?.revision, phase: g?.phase ?? "lobby", round: g?.round, lap: g?.lap, turn: g?.players[g.active]?.id === g?.me, mine: !!g?.actions?.length, at: g?.revision, decision: g?.decision?.kind,
    seats: n.room?.seats.map((s) => [s.name, s.connected, s.ready]), notice: document.querySelector(".link-notice")?.innerText ?? "" };
})()`);
export const send = (page, type, extra = {}) =>
  page.evaluate(
    `${NET}.send(${JSON.stringify(type)}, ${JSON.stringify(extra)})`,
  );
/** 随便走一步能走的。返回走了什么；现在不能走就是空。 */
export const step = (page, avoid = "^$") =>
  page.evaluate(`(() => {
  const n = ${NET}, g = n?.room?.game;
  if (!g || n.busy || n.status !== "online" || !g.actions?.length) return "";
  const useful = g.actions.filter((a) => !/end|pass|undo/.test(a.command.type) && !new RegExp(${JSON.stringify(avoid)}).test(a.id));
  const list = useful.length ? useful : g.actions.filter((a) => a.command.type !== "undo");
  const a = list[Math.floor(Math.random() * list.length)];
  n.send("command", { command: a.command });
  return a.command.type + ":" + a.label;
})()`);
