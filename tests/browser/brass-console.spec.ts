import { test, expect } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";

test("驾驶舱保留四人桌选项、选中反馈和键盘取消，窄屏不挤掉确认区", async ({
  page,
}, info) => {
  await fixture(page, "actions");
  await expect(page.locator(".room-chat .sticker-toggle")).toHaveCount(0);
  await page.getByRole("button", { name: "进行行动" }).click();
  const panel = page.getByRole("dialog", { name: "行动安排", exact: true });
  await expect(panel).toHaveAttribute("data-docked", "true");
  await expect(panel.locator(".helm-screen")).toBeVisible();
  for (const selector of [
    ".modal-heading h2",
    ".helm-cycle",
    ".helm-location",
    ".action-section-title",
    ".action-button",
    ".commit-tray strong",
    ".commit-tray button",
  ]) {
    await expect(panel.locator(selector).first()).toHaveCSS(
      "font-family",
      /Nomad Resource Hand/,
    );
  }
  expect(await panel.evaluate((el) => el.matches(":modal"))).toBe(false);
  await expect(page.locator(".board-surface")).toBeVisible();
  await expect(panel.locator(".helm-location")).toContainText("A-01");
  const build = panel
    .locator(".action-button")
    .filter({ hasText: "建设" })
    .first();
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  const commit = panel.getByRole("button", { name: "执行行动 →" });
  await expect(commit).toBeEnabled();
  for (const width of [1366, 1024, 1152, 1920]) {
    await page.setViewportSize({ width, height: width === 1920 ? 1080 : 768 });
    await expect(commit).toBeInViewport({ ratio: 0.99 });
    const sound = await page.locator(".topbar .audio-entry").boundingBox();
    const phase = await page
      .locator(".room-meta .phase-indicator")
      .boundingBox();
    expect(phase!.x + phase!.width).toBeLessThanOrEqual(sound!.x);
    await expect
      .poll(() =>
        page
          .locator(".room-toolbar.in-game button")
          .evaluateAll((buttons) =>
            buttons.every(
              (b) => b.clientHeight <= 38 && b.scrollWidth <= b.clientWidth + 1,
            ),
          ),
      )
      .toBe(true);
    await expect
      .poll(() =>
        panel
          .locator(".helm-controls")
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      )
      .toBeLessThanOrEqual(1);
    await page.screenshot({
      path: info.outputPath("console-" + width + ".png"),
      animations: "disabled",
    });
  }
  await panel.getByRole("button", { name: "取消选择" }).press("Enter");
  await expect(commit).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "拓荒日志" }).click();
  await expect(page.locator(".journal-window .floating-heading")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("journal.png"),
    animations: "disabled",
  });
});
