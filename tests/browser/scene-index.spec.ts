import { test, expect, type Page } from "@playwright/test";
import { openHomeLobby } from "./fixtures/rooms.ts";

/** Both scene buttons on screen, uncovered, stacked one above the other. */
async function indexInView(page: Page) {
  const index = page.getByLabel("首页场景");
  await expect(index).toBeVisible();
  const view = page.viewportSize()!;
  const boxes = [];
  for (const name of ["主视觉", "联机大厅"]) {
    const button = index.getByRole("button", { name, exact: true });
    const box = (await button.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(view.width);
    expect(box.y + box.height).toBeLessThanOrEqual(view.height);
    // Nothing on top of it: the centre hits the button itself.
    expect(
      await button.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        );
        return !!hit && el.contains(hit);
      }),
    ).toBe(true);
    boxes.push(box);
  }
  expect(boxes[1].y).toBeGreaterThan(boxes[0].y + boxes[0].height - 1);
  expect(Math.abs(boxes[1].x - boxes[0].x)).toBeLessThanOrEqual(2);
}

for (const size of [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 1024, height: 768 },
])
  test(`首页场景切换竖排在右侧，进入联机大厅后「01 启程」仍可见可点（${size.width}×${size.height}）`, async ({
    page,
  }, info) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await page.getByRole("button", { name: "窗口进入", exact: true }).click();
    await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
    await indexInView(page);
    await openHomeLobby(page);
    await indexInView(page);
    await page.screenshot({
      path: `test-results/${info.project.name}-scene-index-${size.width}.png`,
    });
    // Back to the first scene from the index itself.
    await page
      .getByLabel("首页场景")
      .getByRole("button", { name: "主视觉", exact: true })
      .click();
    await expect(page.locator(".departure-stage")).toHaveAttribute(
      "data-scene",
      "hero",
    );
    await expect(
      page.getByRole("button", { name: "开始拓荒", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".departure-stage")).not.toHaveClass(
      /is-changing/,
    );
    await page.waitForTimeout(800);
    await indexInView(page);
    await page.screenshot({
      path: `test-results/${info.project.name}-scene-index-hero-${size.width}.png`,
    });
  });
