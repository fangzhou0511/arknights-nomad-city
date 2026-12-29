// 和朋友玩：开房、加入、短断线照样走、长断线补交、房主被系统停掉再打开。
//   node 联机回归.mjs <网页文件夹> <端口（serve.mjs 开的）> [截图前缀]
import { RULES_VERSION } from "../../../../packages/rules/src/data.ts";
import {
  NET,
  browser,
  look,
  network,
  phone,
  send,
  step,
  until,
  visitor,
  wait,
} from "./联机台.mjs";
const [web, port, pic] = process.argv.slice(2);
const home = `http://127.0.0.1:${port}`;
let bad = 0;
const ok = (name, pass, more = "") => {
  if (!pass) bad++;
  console.log(pass ? "✓" : "✗", name, pass ? "" : more);
};
const shot = (page, name) =>
  pic && page.screenshot({ path: `${pic}${name}.png` });
const online = async (p) => (await look(p))?.status === "online";
const closeAll = async (page) => {
  for (let i = 0; i < 6 && (await page.locator("dialog[open]").count()); i++) {
    await page
      .locator("dialog[open]")
      .last()
      .locator(".modal-heading button")
      .last()
      .tap()
      .catch(() => {});
    await wait(350);
  }
};
/** 在开局、盖牌里替大家走，直到轮到 who 行动。 */
async function untilTurn(who, all, first = true) {
  const stop = Date.now() + 40000;
  while (Date.now() < stop) {
    const s = await look(who);
    if (
      s?.phase === "actions" &&
      s.turn &&
      s.mine &&
      !s.busy &&
      (!first || !s.decision)
    )
      return s;
    for (const p of all) await step(p);
    await wait(60);
  }
  throw new Error("等不到轮到他：" + JSON.stringify(await look(who)));
}
try {
  const host = await phone({ web, home });
  await host.start();
  const button = (page, name) =>
    page.getByRole("button", { name, exact: true });
  await host.page
    .getByRole("button", { name: /和朋友玩/ })
    .tap({ timeout: 20000 });
  await host.page.getByRole("tab", { name: "开房" }).tap();
  await host.page.locator(".together-name input").fill("小明");
  await button(host.page, "感染者 · 企业家").tap();
  await wait(400);
  await shot(host.page, "开房");
  await button(host.page, "开房").tap();
  await host.page.locator(".qr-code").waitFor();
  await wait(600);
  await shot(host.page, "二维码");
  const room = new URL(host.page.url()).pathname.split("/")[2];
  const real = host.heard.find((h) => h[0] === "hosting")[1];
  ok("开房后网址是这个房间", /^[A-Z0-9]{6}$/.test(room), host.page.url());

  // App 客人：先看附近的房间
  const app = await phone({ web, home });
  await app.start();
  await app.page
    .getByRole("button", { name: /和朋友玩/ })
    .tap({ timeout: 20000 });
  await app.page.locator(".together-name input").fill("小红");
  const near = await until(
    "附近的房间",
    () => app.page.locator(".together li").count(),
    9000,
  ).catch(() => 0);
  ok("不用填地址就能看到附近的房间", near >= 1);
  await wait(300);
  await shot(app.page, "加入");
  app.nearby = false;
  const line = await network(real),
    line2 = await network(real);
  await app.page.getByLabel("房主的地址").fill("一二三");
  await app.page.locator(".together form button[type=submit]").tap();
  ok(
    "地址看不懂会说",
    /看不懂/.test(await app.page.locator(".together-trouble").innerText()),
  );
  await app.page.getByLabel("房主的地址").fill("127.0.0.1:1");
  await app.page.locator(".together form button[type=submit]").tap();
  await until("连不上的提示", async () =>
    /没连上/.test(
      await app.page
        .locator(".together-trouble")
        .innerText()
        .catch(() => ""),
    ),
  );
  await shot(app.page, "连不上");
  await app.page.getByLabel("房主的地址").fill(`http://127.0.0.1:${line.port}`);
  await app.page.locator(".together form button[type=submit]").tap();
  await app.page.locator(".social-window").waitFor({ timeout: 30000 });
  ok(
    "确认前仍在首页，预览含玩法和房主",
    (await app.page.locator(".social-window").innerText()).includes("感染者") &&
      !app.page.url().includes("/room/"),
  );
  await shot(app.page, "房间预览");
  await button(app.page, "确认加入").tap();
  await until("App 客人进房", () => online(app.page));
  ok("App 客人进房", true);

  // 浏览器客人：只输地址，不带房间码
  const web1 = await visitor(`http://127.0.0.1:${line2.port}/`, {
    agent:
      "Mozilla/5.0 (Linux; Android 14; Pixel) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36",
  });
  await web1.page
    .getByRole("button", { name: "窗口进入" })
    .tap({ timeout: 20000 });
  await web1.page
    .locator(".entry-content-ready #nickname")
    .waitFor({ timeout: 20000 });
  await wait(800);
  await shot(web1.page, "浏览器进房");
  ok(
    "浏览器里能换到 App",
    (await web1.page.locator(".permit-app a").count()) === 2,
  );
  const invitation = new URL(
    await web1.page.locator(".permit-app a").first().getAttribute("href"),
  );
  ok(
    "邀请打开正式增强版，并带上房间和地址",
    invitation.protocol === "nomadcity105:" &&
      invitation.host === "join" &&
      invitation.searchParams.get("room") === room &&
      invitation.searchParams.get("at") === new URL(web1.page.url()).host,
  );
  const check=await web1.page.evaluate(async room=> {
    const base=await (await fetch("/api/platform")).json();
    const target=await (await fetch("/api/platform/rooms/"+room)).json();
    return base.build.fingerprint===target.build.fingerprint &&
      !!base.build.resources?.files && target.room.id===room &&
      target.room.rulesVersion===base.build.rules.oripathy && Array.isArray(target.room.fanCards);
  },room);
  ok("入房前核对同一构建、资源清单、感染者规则及模组",check);
  const health = await web1.page.evaluate(async () =>
    (await fetch("/api/health")).json(),
  );
  ok(
    "桌面客人的健康检查能核对规则版本",
    health.status === "ok" && health.rulesVersion === RULES_VERSION,
    JSON.stringify(health),
  );
  const range = await web1.page.evaluate(async () => {
    const response = await fetch("/audio/sfx/click.mp3", {
      headers: { Range: "bytes=1-8" },
    });
    return {
      status: response.status,
      type: response.headers.get("Content-Type"),
      span: response.headers.get("Content-Range"),
      size: (await response.arrayBuffer()).byteLength,
    };
  });
  ok(
    "浏览器客人能分段读取音效",
    range.status === 206 &&
      range.type === "audio/mpeg" &&
      /^bytes 1-8\/\d+$/.test(range.span) &&
      range.size === 8,
    JSON.stringify(range),
  );
  await web1.page.locator("#nickname").fill("小刚");
  await web1.page.locator(".permit-submit").tap();
  await until("浏览器客人进房", () => online(web1.page));
  const all = [host.page, app.page, web1.page];
  await until(
    "房主看到三个人",
    async () => (await look(host.page)).seats.length === 3,
  );
  await until("房主窗口写着连了几位", async () =>
    /连着 2 位/.test(await host.page.locator(".host-ways").innerText()),
  );
  await shot(host.page, "两位朋友");
  await host.page.evaluate(() => window.nomadBack());
  await wait(400);
  for (const p of all) await send(p, "ready", { ready: true });
  await until("都准备好", async () =>
    (await look(host.page)).seats.every((s) => s[2]),
  );
  await shot(host.page, "大厅");
  await send(host.page, "start");
  await until("开局", async () => (await look(web1.page)).phase === "setup");
  await untilTurn(app.page, all);
  ok("打到第一次轮到客人行动", true);
  await wait(500);
  await closeAll(app.page);
  await shot(app.page, "客人的棋桌");

  /** 断着的时候尽量多走几步，返回走成了几步。 */
  const offline = async (page, most, ms) => {
    let n = 0;
    for (
      const end = Date.now() + ms;
      Date.now() < end && n < most;
      await wait(120)
    ) {
      const a = await look(page);
      if (!a.turn || a.busy) break;
      if (await step(page)) n++;
    }
    return n;
  };
  const together = async (page, name) => {
    await until(
      name + "：两边一样",
      async () => {
        const [a, b] = [await look(page), await look(host.page)];
        return (
          a.status === "online" &&
          !a.busy &&
          !a.away &&
          a.at === b.at &&
          (await kept(page)) === 0
        );
      },
      12000,
    );
  };
  const kept = (page) =>
    page.evaluate(
      (r) => JSON.parse(localStorage.getItem("nomad:kept:" + r) ?? "[]").length,
      room,
    );
  let walked = 0;
  for (const [name, page, net] of [
    ["App", app.page, line],
    ["浏览器", web1.page, line2],
  ])
    for (const how of ["cut", "freeze"]) {
      await untilTurn(page, all);
      const before = await look(host.page);
      net[how]();
      await wait(how === "cut" ? 200 : 0);
      const n = await offline(page, 3, 2500);
      walked += n;
      const s = await look(page);
      ok(
        `${name} ${how}：三秒内不提断线`,
        s.status === "online" && (!s.notice || s.busy),
        JSON.stringify(s),
      );
      ok(
        `${name} ${how}：房主那边还没动`,
        (await look(host.page)).at === before.at || how === "freeze",
      );
      net.heal();
      await together(page, `${name} ${how}`);
      const after = await look(page);
      ok(`${name} ${how}：走了 ${n} 步，全补上了`, !after.error, after.error);
    }
  ok("断着时确实走得动", walked >= 4, walked);

  // 长断线：说清楚，还能走
  await untilTurn(app.page, all);
  line.cut();
  await wait(300);
  const n = await offline(app.page, 1, 1500);
  await until("断久了有提示", async () => (await look(app.page)).notice, 11000);
  await shot(app.page, "断线提示-弹窗");
  await closeAll(app.page);
  await shot(app.page, "断线提示");
  const long = await look(app.page);
  ok(
    "断久了说断线",
    /和房主断开了/.test(long.notice) &&
      (n === 0 || /已记下 1 步/.test(long.notice)),
    long.notice,
  );
  await until(
    "别人看到他离线",
    async () =>
      (await look(host.page)).seats.some((s) => s[0] === "小红" && !s[1]),
    9000,
  );
  line.heal();
  await until(
    "说接回来了",
    async () => /接回来了/.test((await look(app.page)).notice),
    6000,
  );
  await shot(app.page, "接回来了");
  await together(app.page, "长断线");

  // 走出去了，回话丢了：不能走两遍
  await untilTurn(app.page, all);
  const same = (await look(host.page)).at;
  // 房主日志里每句话出现几次。只剩一处可放、收获免路费时，游戏自己会接着走一步，那不算重复。
  const said = () =>
    host.page.evaluate(`${NET}.room.game.log.map((l) => l.text)`);
  line.deaf();
  const done = await step(app.page);
  await until(
    "房主已经照做",
    async () => (await look(host.page)).at > same,
    4000,
  );
  await wait(300);
  const once = await said();
  line.cut();
  await wait(300);
  line.heal();
  await together(app.page, "回话丢了");
  const label = done.slice(done.indexOf(":") + 1),
    times = (list) =>
      list.filter((l) => l === label || l.endsWith("→ " + label)).length;
  const later = (await said())
    .slice(once.length)
    .filter((l) => !/放置影响力|^在 .+ 放置影响力/.test(l));
  ok(
    "回话丢了：只算一遍",
    times(await said()) === times(once) &&
      (!later.length || (await look(host.page)).phase !== "actions"),
    JSON.stringify({ done, later }),
  );

  // 房主的 App 被系统停掉，客人还在自己回合里走
  await untilTurn(app.page, all);
  const beforeKill = await look(app.page);
  await host.kill();
  await wait(300);
  const alone = await offline(app.page, 2, 2500);
  await until(
    "停久了有提示",
    async () => (await look(web1.page)).notice,
    11000,
  );
  await closeAll(web1.page);
  await shot(web1.page, "房主不在");
  await shot(app.page, "房主不在-自己回合");
  const restart = Date.now();
  await host.start("/");
  await until(
    "房主自己回到棋桌",
    async () => (await look(host.page))?.phase === "actions",
    20000,
  );
  ok(
    "房主再打开，直接回到这局",
    host.page.url().endsWith("/room/" + room),
    host.page.url(),
  );
  all[0] = host.page;
  ok(
    "端口没变",
    host.heard.filter((h) => h[0] === "hosting").at(-1)[1] === real,
  );
  await together(app.page, "房主回来");
  await until("浏览器客人也自己接回来", async () => {
    const s = await look(web1.page);
    return s.status === "online" && !s.away;
  });
  ok(
    `整桌自己接回来，房主打开后 ${((Date.now() - restart) / 1000).toFixed(1)} 秒`,
    Date.now() - restart < 15000,
  );
  ok(
    `停掉期间走的 ${alone} 步都在`,
    (await look(host.page)).at >= beforeKill.at + alone,
    JSON.stringify([beforeKill.at, alone, await look(host.page)]),
  );
  await until("大家都在线", async () =>
    (await look(host.page)).seats.every((s) => s[1]),
  );

  // 没打完不给导出
  const refuse = await host.page.evaluate(
    (r) =>
      window.nomadRecord.save(r, "", "save").then(
        () => "给了",
        (e) => e.message,
      ),
    room,
  );
  ok("没打完不让导出", /打完才能导出/.test(refuse), refuse);

  // 局面对不上：不硬塞，说清楚
  await untilTurn(app.page, all);
  line.cut();
  await wait(300);
  if (await offline(app.page, 1, 1500)) {
    await app.page.evaluate((r) => {
      const k = "nomad:kept:" + r,
        a = JSON.parse(localStorage.getItem(k));
      a[0].before = "x";
      a[0].message.revision = 1;
      localStorage.setItem(k, JSON.stringify(a));
    }, room);
    const url = app.page.url();
    await app.page.goto("about:blank");
    line.heal();
    await app.page.goto(url);
    await until(
      "回到棋桌",
      async () => (await look(app.page))?.phase === "actions",
      15000,
    );
    await wait(800);
    ok(
      "对不上的步不硬塞",
      (await kept(app.page)) === 0 && !(await look(app.page)).busy,
      JSON.stringify(await look(app.page)),
    );
  } else line.heal();
  await together(app.page, "收尾");
  for (const [who, it] of [
    ["房主", host],
    ["App", app],
    ["浏览器", web1],
  ])
    ok(
      who + "网页没报错",
      !it.errors.length,
      it.errors.slice(0, 3).join(" / "),
    );
} catch (error) {
  bad++;
  console.log("✗ 中断", error.stack.split("\n").slice(0, 6).join("\n"));
  for (const [i, c] of browser.contexts().entries())
    for (const p of c.pages()) {
      console.log(i, p.url(), JSON.stringify(await look(p).catch(() => null)));
      await shot(p, "中断" + i);
    }
}
await browser.close();
console.log(bad ? `有 ${bad} 处不对` : "全部通过");
process.exit(bad ? 1 : 0);
