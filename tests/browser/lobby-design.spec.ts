import { openHomeLobby, clickRoomButton } from "./fixtures/rooms.ts";
import { test, expect } from "./fixtures/test.ts";
test("集结桌从私人邀约改为公开四人局，档案与路网预览同步更新", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await openHomeLobby(page);
  await page.getByLabel("企业家昵称").fill("拓荒先锋");
  const recruitment = page.getByLabel("公开招募同行者");
  await expect(recruitment).toBeChecked();
  await expect(page.getByRole("radio", { name: "不限" })).toBeChecked();
  await page.getByRole("radio", { name: "私人邀约" }).check();
  await clickRoomButton(page, "创建新房间");
  const facts = page.locator(".dossier-facts");
  const preview = page.getByRole("img", { name: "拓荒区棋盘预览" });
  await expect(facts).toContainText("2–4 人 · 私人邀约");
  await expect(preview.locator("rect")).toHaveCount(18);
  await expect(page.locator(".dossier-map img")).toHaveJSProperty(
    "complete",
    true,
  );
  expect(
    await page
      .locator(".dossier-map img")
      .evaluate((image: HTMLImageElement) => image.naturalWidth),
  ).toBeGreaterThan(0);
  await expect(page.locator(".assembly-actions")).toBeInViewport({ ratio: 1 });
  await page.getByLabel("公开招募同行者").click();
  await expect(page.getByLabel("公开招募同行者")).toBeChecked();
  await page.getByLabel("本桌人数").selectOption("4");
  await expect(facts).toContainText("4 人 · 公开招募");
  await expect(page.locator(".room-toolbar .eyebrow")).toHaveText(
    "PUBLIC EXPEDITION",
  );
  await expect(preview.locator("rect")).toHaveCount(22);
  await page.locator(".assembly-open-seat").first().click();
  await page.getByRole("button", { name: "人机同行" }).click();
  await expect(page.locator(".invitation-add-bot")).toBeInViewport({
    ratio: 1,
  });
  await page.screenshot({
    path: info.outputPath("invitation-bots.png"),
    animations: "disabled",
  });
});
test.describe("触摸横屏", () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });
  test("人机邀请可在首屏选择风格、难度并添加", async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await openHomeLobby(page);
    await page.getByLabel("企业家昵称").fill("拓荒先锋");
    await clickRoomButton(page, "创建新房间");
    await expect(page.locator(".phone-layout .assembly-lobby")).toBeVisible();
    await expect(page.locator(".scene-transition")).toHaveCount(0);
    await page.locator(".assembly-open-seat").first().tap();
    await page.getByRole("button", { name: "人机同行" }).tap();
    await expect(
      page.getByRole("radiogroup", { name: "人机风格" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole("radiogroup", { name: "人机难度" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".invitation-add-bot")).toBeInViewport({
      ratio: 1,
    });
    await page.screenshot({
      path: info.outputPath("invitation-touch.png"),
      animations: "disabled",
    });
    await page.locator(".invitation-add-bot").tap();
    await expect(page.locator(".invitation-bot-seat")).toHaveCount(1);
  });
});
