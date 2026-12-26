import { test, expect } from "./fixtures/test.ts";

test("手机创作台横滑卡片，长名不竖排，窗口沿用铜金标题栏", async ({
  page,
}, info) => {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  const heading = page.locator("dialog[open] .modal-heading").last();
  await expect(heading).toBeVisible();
  const brass = await heading.evaluate(
    (el) => getComputedStyle(el).backgroundImage,
  );
  expect(brass).toContain("rgb(68, 59, 46)");
  await heading.evaluate(async (el) => {
    await Promise.all(
      el
        .closest("dialog")!
        .getAnimations()
        .map((a) => a.finished.catch(() => {})),
    );
  });
  await page.screenshot({
    path: info.outputPath("workshop.png"),
    scale: "css",
  });
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  await expect(heading).toHaveCSS("background-image", brass);
  await page.getByRole("button", { name: "新建角色" }).click();
  const name = "西部拓荒队的记录员";
  await page.getByLabel("名字", { exact: true }).first().fill(name);
  const selected = page.locator('.mk-tree [aria-pressed="true"]');
  await expect(selected).toContainText(name);
  await expect(selected).toBeInViewport({ ratio: 0.95 });
  await expect(page.getByRole("button", { name: "放进工坊" })).toBeInViewport();
  const metrics = await selected.evaluate((el) => ({
    height: el.clientHeight,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    work: document.querySelector(".mk-work")!.clientHeight,
  }));
  expect(metrics.overflow).toBeLessThanOrEqual(1);
  expect(metrics.height).toBeLessThanOrEqual(48);
  expect(metrics.work).toBeGreaterThan(150);
  await expect(page.locator(".mk-name")).toContainText("已保存");
  await page.screenshot({
    path: info.outputPath("creator-phone.png"),
    scale: "css",
  });
  const add = page.getByRole("button", { name: "新增企业家", exact: true });
  await add.scrollIntoViewIfNeeded();
  if (info.project.use.hasTouch) await add.tap();
  else await add.click();
  await expect(page.getByRole("button", { name: "新建企业家" })).toBeVisible();
});
