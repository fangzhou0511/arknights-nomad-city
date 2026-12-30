// 在每档独立 Edge 触摸环境中检查 Android 网页成品。不会访问实体机或模拟器存档。
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { open } from "./edge.mjs";
const root = resolve(import.meta.dirname, "../../../..");
const out = resolve(process.argv[2] || join(root, ".data/android/campaign"));
mkdirSync(out, { recursive: true });
const file = join(out, "孤岛矿区-战役.json");
const pack = JSON.parse(
  readFileSync(join(import.meta.dirname, "island.json"), "utf8"),
);
pack.name = "矿区航行记";
pack.campaign = {
  id: "expedition",
  name: "孤岛航线",
  chapters: [
    {
      id: "land",
      title: "前哨站",
      scenario: "island",
      seats: 2,
      retry: true,
      exits: [{ label: "转入内陆", when: "always", to: "home" }],
    },
    {
      id: "home",
      title: "火山口",
      scenario: "island",
      seats: 3,
      retry: true,
      exits: [{ label: "返航", when: "always", ending: "补给船抵达港口。" }],
    },
  ],
};
writeFileSync(file, JSON.stringify(pack, null, 2));
const ipad = process.argv.includes("--ipad");
const dir = join(root, ipad ? ".data/ipad/www" : ".data/android/full-www");
if (!existsSync(join(dir, "index.html")))
  throw Error(ipad ? "请先构建 iPad 网页" : "请先构建 Android 完整版网页");
const digest = createHash("sha256");
const paths = readdirSync(dir, { recursive: true })
  .filter((f) => /\.(css|js|html)$/.test(f))
  .sort();
for (const f of paths) digest.update(readFileSync(join(dir, f)));
console.log(
  ipad ? "iPad 网页 JS/CSS/HTML 共" : "安卓网页 JS/CSS/HTML 共",
  paths.length,
  "项，按相对路径顺序合并的 SHA256",
  digest.digest("hex"),
);
const port = ipad ? 3011 : 25870;
const server = spawn(
  process.execPath,
  [join(import.meta.dirname, "../serve.mjs"), dir, String(port)],
  { windowsHide: true, stdio: "inherit" },
);
const ready = async () => {
  for (let i = 0; i < 50; i++) {
    if (server.exitCode != null) throw Error("启动本机测试服务失败");
    try {
      if ((await fetch("http://127.0.0.1:" + port)).ok) return;
    } catch {}
    await delay(100);
  }
  throw Error("测试服务未就绪");
};
try {
  await ready();
  for (const [width, height, notch] of ipad
    ? [
        [1024, 768, 0],
        [1194, 834, 0],
      ]
    : [
        [640, 360, 0],
        [915, 412, 48],
      ]) {
    const ctx = await open({ port, width, height, notch }),
      p = ctx.page;
    const button = (name) =>
      p.getByRole("button", { name, exact: typeof name === "string" }).first();
    const shot = (label) =>
      p.screenshot({
        path: join(out, width + "-" + label + ".png"),
        animations: "disabled",
      });
    async function table() {
      const dialog = p.locator("dialog[open].interaction-window");
      await expect(dialog).toContainText("选择初始合作企业");
      await dialog
        .getByRole("button", { name: /看棋桌|关闭弹窗/ })
        .first()
        .tap();
      await expect(dialog).toHaveCount(0);
    }
    try {
      if (ipad) await p.waitForSelector("html[data-ipad=ready]");
      console.log(width, height, "左侧刘海", notch);
      await button(/模组工坊/).tap({ timeout: 18000 });
      const shop = p.getByRole("dialog", { name: "模组工坊" });
      await shop.locator("input[type=file]").setInputFiles(file);
      await expect(shop.getByRole("status")).toContainText("已导入 1 组");
      await button(/战役档案/).tap();
      await p.getByPlaceholder("独立存档名称").fill("远航");
      await button("新建档案").tap();
      await expect(p.getByText(/前哨站 · 已解锁/)).toBeVisible();
      await expect(p.getByText(/火山口 · 未解锁/)).toBeVisible();
      await shot("选择章节");
      await button("开始本章").tap();
      const bar = p.locator(".campaign-bar");
      await expect(bar).toContainText("已保存", { timeout: 12000 });
      await expect(bar).toContainText("前哨站");
      await table();
      await shot("开始本章");
      await button("返回档案").tap();
      await expect(button("继续对局")).toBeVisible();
      await p.goto("http://localhost:" + port);
      if (ipad) await p.waitForSelector("html[data-ipad=ready]");
      await button(/模组工坊/).tap({ timeout: 18000 });
      await button(/战役档案/).tap();
      await button("查看档案").tap();
      await button("继续对局").tap();
      await expect(bar).toContainText("已保存");
      await expect(bar).toContainText("前哨站");
      await table();
      await shot("继续对局");
      await button("返回档案").tap();
      await expect(button("继续对局")).toBeVisible();
      expect(ctx.errors).toEqual([]);
      console.log(
        "通过",
        width,
        "工坊导入、创建档案、首章解锁与次章锁定、开局保存、返回、重进、继续对局，页面错误 0",
      );
    } catch (e) {
      await shot("排查").catch(() => {});
      console.error(
        String(e).slice(0, 650),
        ctx.errors,
        (await p.locator("body").innerText()).slice(-360),
      );
      process.exitCode = 1;
    } finally {
      await ctx.close();
    }
  }
} finally {
  server.kill();
}
