// Run after build-web.mjs. Set BROWSER_CHANNEL=msedge to test installed Edge.
// node deploy/android/tests/phone.mjs [output-directory] [web-directory]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

const origin = "https://appassets.androidplatform.net";
const www = process.argv[3]
  ? resolve(process.argv[3]) + sep
  : fileURLToPath(new URL("../../../.data/android/www/", import.meta.url));
const out = resolve(process.argv[2] ?? resolve(www, "../phone"));
mkdirSync(out, { recursive: true });
const csp = readFileSync(
  new URL("../native/src/LocalAssets.java", import.meta.url),
  "utf8",
)
  .split("String CSP =")[1]
  .split("static String path")[0]
  .match(/"[^"]*"/g)
  .map(JSON.parse)
  .join("");
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || undefined,
});
const results = [];

async function check(width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  const run = {
    width,
    height,
    steps: [],
    issues: [],
    errors: [],
    screenshots: [],
  };
  results.push(run);
  await page.addInitScript(() => {
    delete Request.prototype.body;
  });
  page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => run.errors.push(e.message));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" ||
      /bot-worker-failed|room-command-failed/.test(msg.text())
    )
      run.errors.push(msg.text().slice(0, 160));
  });
  await context.route("**/*", async (route) => {
    const { origin: host, pathname } = new URL(route.request().url());
    const asset =
      pathname === "/" || /^\/room\/[A-Z0-9]{6}$/.test(pathname)
        ? "index.html"
        : decodeURIComponent(pathname.slice(1));
    const path = resolve(www, asset);
    if (host !== origin || !path.startsWith(www) || !existsSync(path)) {
      run.errors.push("Blocked: " + pathname);
      return route.abort();
    }
    return route.fulfill({
      path,
      headers: { "Content-Security-Policy": csp, "Cache-Control": "no-store" },
    });
  });
  const button = (name) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const shot = async (name) => {
    const file = width + "-" + name + ".png";
    await page.screenshot({
      path: resolve(out, file),
      animations: "disabled",
      scale: "css",
    });
    run.screenshots.push(file);
  };
  const passed = (name) => {
    run.steps.push(name);
    console.log(width, "PASS", name);
  };
  const fit = async (target, name, checkCenter = false) => {
    await expect(target).toBeVisible();
    const problem = await target.evaluate((el, checkCenter) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(
        r.x + r.width / 2,
        r.y + r.height / 2,
      );
      const bounds = [r.x, r.y, r.width, r.height].map(Math.round);
      if (
        r.x < -1 ||
        r.y < -1 ||
        r.right > innerWidth + 1 ||
        r.bottom > innerHeight + 1
      )
        return { bounds, reason: "outside viewport" };
      if (checkCenter && !el.contains(hit))
        return {
          bounds,
          reason: "covered by " + (hit?.className || hit?.tagName),
        };
      return null;
    }, checkCenter);
    if (problem) run.issues.push({ name, ...problem });
  };
  const tap = async (target, name) => {
    await target.scrollIntoViewIfNeeded();
    await fit(target, name, true);
    await target.tap();
  };
  const close = (dialog) =>
    tap(dialog.getByRole("button", { name: "关闭弹窗" }), "关闭弹窗");
  const offline = async (name) => {
    const visible = await page
      .locator(".room-toolbar:visible,.room-recruitment:visible")
      .allInnerTexts();
    const online = visible.join(" ").match(/邀请朋友|私人邀约|招募设置/g);
    if (online) run.issues.push({ name, online });
  };
  const pages = async (panel, name) => {
    const nav = panel.locator(".phone-page-controls:visible").first();
    if (!(await nav.isVisible())) return;
    const viewport = panel.locator(".phone-page-viewport").first();
    const next = nav.getByRole("button", { name: /下一页/ });
    let turns = 0;
    while (await next.isEnabled()) {
      const before = await viewport.evaluate((el) => el.scrollTop);
      await tap(next, name + "下一页");
      await expect
        .poll(() => viewport.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(before);
      assert.ok(++turns < 20, "分页未到末尾");
    }
    assert.ok(
      (await viewport.evaluate(
        (el) => el.scrollHeight - el.scrollTop - el.clientHeight,
      )) <= 2,
      name + "未滚到末尾",
    );
    await tap(nav.getByRole("button", { name: /上一页/ }), name + "上一页");
    await expect(next).toBeEnabled();
  };
  const screen = async (name) => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    if (overflow > 1) run.issues.push({ name, overflow });
    await shot(name);
  };
  try {
    await page.goto(origin);
    await page.locator(".entry-bootstrap").waitFor({ state: "detached" });
    const stage = page.locator(
      ".departure-stage:not(.is-arriving):not(.is-changing)",
    );
    await stage.waitFor();
    await page.evaluate(() => document.fonts.ready);
    await fit(stage, "首页");
    await screen("01-home");
    await tap(button("开始拓荒"), "开始拓荒");
    await page.locator(".home-lobby:not([inert])").waitFor();
    await stage.waitFor();
    const nickname = page.locator("#nickname");
    await tap(nickname, "昵称");
    await nickname.fill("触屏拓荒");
    await screen("02-name");
    await expect(
      page.locator(
        ".permit-discovery:visible,.permit-join:visible,.recruitment-visibility:visible",
      ),
    ).toHaveCount(0);
    await page.locator(".permit-submit").scrollIntoViewIfNeeded();
    await screen("02-permit");
    await tap(page.locator(".permit-submit"), "创建新房间");
    await expect(page.locator(".assembly-seat.is-mine")).toContainText(
      "触屏拓荒",
    );
    await page.locator(".scene-transition").waitFor({ state: "detached" });
    await fit(page.locator(".assembly-lobby"), "房间");
    await offline("房间");
    await fit(page.locator(".assembly-actions .primary-button"), "出发按钮");
    const label = await page
      .locator(".assembly-actions .primary-button")
      .evaluate((el) => {
        const text = el.firstChild;
        const range = document.createRange();
        range.selectNodeContents(text);
        return {
          lines: new Set(
            [...range.getClientRects()].map((r) => Math.round(r.top)),
          ).size,
          overflow: el.scrollWidth - el.clientWidth,
        };
      });
    if (label.lines !== 1 || label.overflow > 1)
      run.issues.push({ name: "开始拓荒", ...label });
    await screen("03-room");
    passed("首页、开局许可与创建房间");
    await tap(page.locator(".assembly-open-seat").first(), "空席位");
    await tap(page.locator(".invitation-add-bot"), "添加人机");
    await expect(page.locator(".invitation-bot-seat")).toBeVisible();
    await screen("04-bot");
    await close(page.locator("dialog[open]"));
    await expect(page.locator(".assembly-seat.occupied")).toHaveCount(2);
    await tap(page.locator(".assembly-actions .secondary-button"), "准备");
    await expect(page.locator(".assembly-seat.is-mine")).toHaveAttribute(
      "data-ready",
      "true",
    );
    await tap(page.locator(".assembly-actions .primary-button"), "出发");
    await page.locator(".game-layout").waitFor();
    await page.locator(".scene-transition").waitFor({ state: "detached" });
    await page.locator(".map-dock button").first().waitFor();
    const action = page.locator("dialog[open].interaction-window");
    if (await action.isVisible()) await close(action);
    await expect(page.locator(".turn-announcement")).toHaveCount(0);
    await offline("棋桌");
    await fit(page.locator(".game-layout"), "棋桌");
    await fit(page.locator(".board-viewport"), "棋盘");
    await screen("05-table");
    passed("添加人机、准备、出发到棋桌");

    const stock = page.locator(".phone-resource-hud [data-resource]");
    await expect(stock).toHaveCount(6);
    for (const cell of await stock.all())
      await fit(cell, await cell.getAttribute("data-resource"), true);
    await tap(button("查看资源、玩家与城市"), "配件盘");
    await fit(page.locator("#phone-dashboard"), "配件盘面板");
    await screen("06-dashboard");
    await pages(page.locator("#phone-dashboard"), "配件盘");
    await tap(button("关闭配件盘"), "关闭配件盘");
    await expect(page.locator("#phone-dashboard")).toBeHidden();
    await tap(button(/回合与终局计分/), "计分");
    const score = page.getByRole("dialog", { name: "回合与终局计分" });
    await fit(score, "计分面板");
    await expect(score.locator(".round-track .current")).toHaveText("1");
    await screen("07-score");
    await pages(score, "计分");
    await tap(button("关闭计分说明"), "关闭计分说明");
    await expect(score).toBeHidden();
    passed("六种资源、配件盘和计分");

    const toggle = page.locator(".fan-toggle");
    await tap(toggle, "展开手牌");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await screen("08-hand");
    const cards = page.locator(".hand-card");
    const points = await cards.evaluateAll((nodes) =>
      nodes.map((el) => {
        const box = el.getBoundingClientRect();
        for (
          let y = Math.max(box.top, 0) + 8;
          y < Math.min(box.bottom, innerHeight) - 8;
          y += 6
        )
          for (
            let x = Math.max(box.left, 0) + 8;
            x < Math.min(box.right, innerWidth) - 8;
            x += 6
          )
            if (document.elementFromPoint(x, y)?.closest(".hand-card") === el)
              return { x, y };
        return null;
      }),
    );
    assert.ok(
      points.length > 0 && points.every(Boolean),
      "每张手牌都应有可触区域",
    );
    const name = await cards.first().getAttribute("aria-label");
    await page.touchscreen.tap(points[0].x, points[0].y);
    const detail = page.getByRole("dialog", {
      name: name.replace(/^查看角色 /, ""),
      exact: true,
    });
    await fit(detail, "角色详情");
    await expect(detail).toContainText("策略：");
    await expect(detail).toContainText("计谋：");
    await screen("09-card");
    await pages(detail, "角色详情");
    await close(detail);
    if ((await toggle.getAttribute("aria-expanded")) === "true")
      await tap(toggle, "收起手牌");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    passed("展开手牌、逐张命中检查、实际打开角色详情并返回");

    await tap(button("返回房间大厅"), "返回房间大厅");
    await fit(page.locator(".assembly-lobby"), "对局中的房间");
    await offline("返回房间");
    await screen("10-back");
    await tap(button(/返回棋桌/), "返回棋桌");
    await expect(page.locator(".game-layout")).toBeVisible();
    await expect(page.locator("#offline-warning")).toHaveCount(0);
    passed("返回房间、回到棋桌");
  } catch (e) {
    run.failure = String(e.message).slice(0, 1200);
    console.error(width, run.failure);
    await shot("failure").catch(() => {});
  } finally {
    if (run.issues.length || run.errors.length)
      console.error(
        width,
        JSON.stringify([run.issues, run.errors.slice(0, 4)]),
      );
    await context.close();
  }
}
try {
  console.log(browser.version(), "Android offline touch");
  for (const size of [
    [915, 412],
    [800, 360],
    [740, 360],
    [640, 360],
  ])
    await check(...size);
} finally {
  const report = { browser: browser.version(), results };
  writeFileSync(resolve(out, "phone.json"), JSON.stringify(report, null, 2));
  await browser.close();
}
const failures = results.filter(
  (r) => r.failure || r.issues.length || r.errors.length,
);
console.log(
  "Full touch and layout checks:",
  results.length - failures.length,
  "/",
  results.length,
);
if (failures.length) process.exitCode = 1;
