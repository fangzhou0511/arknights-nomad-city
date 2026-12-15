import { test, expect } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { WebSocket } from "ws";

test("聊天固定在底部，连发后保留草稿，倒计时结束再手动发送", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await fixture(page, "actions", 2);
  const form = page.locator(".room-chat form");
  const button = form.locator('button[type="submit"]');
  const input = form.getByRole("textbox");
  await expect(page.locator(".room-chat.compact")).toBeVisible();
  const bottom = () =>
    form.evaluate(
      (el) =>
        el.closest(".table-area")!.getBoundingClientRect().bottom -
        el.getBoundingClientRect().bottom,
    );
  expect(await bottom()).toBeCloseTo(54, 0);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(input).toBeVisible();
  expect(await bottom()).toBeCloseTo(54, 0);
  const role = page.locator(".selected-role-summary");
  await expect(role).toBeVisible();
  expect((await form.boundingBox())!.y + 36).toBeLessThan(
    (await role.boundingBox())!.y,
  );
  await input.fill("第一条");
  await input.press("Enter");
  await input.fill("第二条");
  await button.click();
  await expect(button).toHaveText(/[1-5] 秒/);
  await input.fill("冷却期间的草稿");
  await input.press("Enter");
  await expect(button).toBeDisabled();
  await expect(input).toHaveValue("冷却期间的草稿");
  await page.screenshot({
    path: `test-results/${info.project.name}-chat-cooldown.png`,
  });
  await expect(button).toBeEnabled({ timeout: 7500 });
  await expect(input).toHaveValue("冷却期间的草稿");
  await button.click();
  await page.locator(".chat-toggle").click();
  await expect(page.locator(".chat-lines article")).toHaveCount(3);
});

test.describe("触屏聊天", () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });
  test("发送后恢复棋桌，气泡标明昵称", async ({ page }, info) => {
    await fixture(page, "actions");
    const toggle = page.locator(".phone-layout .chat-toggle");
    await toggle.tap();
    const field = page.getByRole("textbox", { name: "房间消息" });
    await field.fill("大家好！");
    await page.locator(".room-chat button[type=submit]").tap();
    await expect(field).not.toBeVisible();
    const bubble = page.locator(".seat-speech");
    await expect(bubble).toContainText("亲自落子的企业家");
    await expect(bubble).toHaveCSS("opacity", "1");
    await page.screenshot({
      path: `test-results/${info.project.name}-touch-chat.png`,
    });
    await toggle.tap();
    await expect(page.locator(".chat-lines")).toContainText("大家好！");
    await page.getByRole("button", { name: "收起聊天记录" }).tap();
    await expect(field).not.toBeVisible();
  });
});

test("四人桌聊天可折叠，刷新保留记录，不重播旧气泡", async ({ page }, info) => {
  const { id, seatTokens } = await fixture(page, "actions");
  await page.setViewportSize({ width: 1920, height: 1080 });
  const field = page.getByRole("textbox", { name: "房间消息" });
  const toggle = page.locator(".chat-toggle");
  await expect(field).toBeVisible();
  await field.fill("下一轮我去探索，大家记得留路费！");
  await field.press("Enter");
  const bubble = page.locator(".seat-speech");
  await expect(bubble).toContainText("下一轮我去探索");
  await expect(bubble).toHaveCSS("opacity", "1");
  const anchor = await page
    .locator("[data-chat-seat] .entrepreneur-portrait")
    .first()
    .boundingBox();
  const rect = await bubble.boundingBox();
  expect(rect!.x + rect!.width).toBeLessThan(anchor!.x);
  expect(
    Math.abs(rect!.y + rect!.height / 2 - anchor!.y - anchor!.height / 2),
  ).toBeLessThan(28);
  const peer = new WebSocket(
    new URL("/ws", page.url().replace("http:", "ws:")),
  );
  try {
    await new Promise<void>((resolve, reject) => {
      peer.once("open", resolve);
      peer.once("error", reject);
    });
    peer.send(
      JSON.stringify({ type: "hello", roomId: id, token: seatTokens[3] }),
    );
    peer.send(
      JSON.stringify({
        type: "chat",
        text: "收到！我先补给，下一轮再去北边。",
      }),
    );
    const fourth = bubble.filter({ hasText: "收到！" });
    await expect(fourth).toHaveCSS("opacity", "1");
    const lower = (await fourth.boundingBox())!;
    expect(lower.y + lower.height).toBeLessThan((await field.boundingBox())!.y);
  } finally {
    peer.close();
  }
  await page.screenshot({ path: `test-results/${info.project.name}-chat.png` });
  await toggle.click();
  const log = page.getByRole("log", { name: "聊天记录" });
  await expect(log).toContainText("下一轮我去探索");
  await expect(log).toContainText("收到！");
  await expect(page.locator(".chat-paper")).toHaveCSS("opacity", "1");
  await page.screenshot({
    path: `test-results/${info.project.name}-history.png`,
  });
  await field.press("Escape");
  await expect(log).toHaveCount(0);
  await page.reload();
  await page.setViewportSize({ width: 1366, height: 768 });
  await toggle.click();
  await expect(log).toContainText("下一轮我去探索");
  await toggle.click();
  await expect(bubble).toHaveCount(0);
  await page.screenshot({
    path: `test-results/${info.project.name}-compact.png`,
  });
  await page.setViewportSize({ width: 1140, height: 768 });
  await expect(field).not.toBeVisible();
  await toggle.click();
  await field.fill("窄屏也能聊天");
  await field.press("Enter");
  await expect(field).not.toBeVisible();
  await expect(bubble).toContainText("窄屏也能聊天");
});

test("合作干员手牌与放大预览始终显示原图", async ({ page }, info) => {
  const { id } = await fixture(page, "select");
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.game!.players[0].hand.push("passenger");
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.locator(".fan-toggle").hover();
  const hand = page.locator('.hand-card img[alt="异客"]');
  await expect(hand).toBeVisible();
  await expect
    .poll(() => hand.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  const original = await hand.getAttribute("src");
  await page
    .getByLabel("查看异客的完整效果")
    .evaluate((el: HTMLElement) => el.click());
  const image = page.locator(".artwork-viewport > img");
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("src", original!);
  await expect(
    page.getByRole("button", { name: /清晰排印|扫描原图/ }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "放大牌面" }).click();
  await expect(image).toHaveAttribute("src", original!);
  await expect(page.locator(".operative-copy")).toHaveCount(0);
  await image.screenshot({ path: info.outputPath("operative.png") });
  await page.getByRole("button", { name: "适应窗口" }).click();
  await expect(image).toHaveAttribute("src", original!);
});
