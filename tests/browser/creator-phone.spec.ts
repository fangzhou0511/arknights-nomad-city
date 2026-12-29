import { test, expect } from "./fixtures/test.ts";
import { emptyPack, newCard } from "../../apps/web/src/creator/model.ts";

test("创作台目录显示所选卡片，长名不竖排，窗口沿用铜金标题栏", async ({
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
  const work = await page.locator(".mk-work").evaluate((el) => el.clientHeight);
  const drawer = page.locator(".project-toggle");
  if ((await drawer.getAttribute("aria-expanded")) === "false")
    await drawer.click();
  const selected = page.locator('.mk-tree section button[aria-pressed="true"]');
  await expect(selected).toContainText(name);
  await expect(selected).toBeInViewport({ ratio: 0.95 });
  const clipped = await page
    .locator(".project-desk > header > button:visible:not(.mk-name)")
    .evaluateAll((buttons) =>
      buttons
        .filter((b) => b.scrollWidth > b.clientWidth + 1)
        .map((b) => b.textContent),
    );
  expect(clipped).toEqual([]);
  const metrics = await selected.evaluate((el) => ({
    height: el.clientHeight,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  expect(metrics.overflow).toBeLessThanOrEqual(1);
  expect(metrics.height).toBeLessThanOrEqual(48);
  expect(work).toBeGreaterThan(150);
  const publish = page.getByRole("button", { name: "放进工坊" });
  if (!(await publish.isVisible())) {
    const tabs = page.locator(".project-pages");
    await tabs.getByText("工具", { exact: true }).click();
    await publish.scrollIntoViewIfNeeded();
    await expect(publish).toBeInViewport();
    await tabs.getByText("卡牌", { exact: true }).click();
    await expect(selected).toBeInViewport({ ratio: 0.95 });
  } else await expect(publish).toBeInViewport();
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

test.describe("横屏触摸目录", () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });
  test("切到末张卡再打开目录时，自动显示已选中的卡而非当前页签", async ({
    page,
  }, info) => {
    const pack = emptyPack();
    for (let n = 1; n <= 16; n++) {
      const card = newCard(pack, "role");
      card.name = card.roles![0].name = "测试角色" + n;
      pack.cards.push(card);
    }
    await page.goto("/");
    await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
    await page.getByRole("button", { name: "模组工坊" }).tap();
    await page.getByRole("button", { name: "创作台", exact: true }).tap();
    await page.locator('.mk-start input[type="file"]').setInputFiles({
      name: "roles.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ format: "nomad-draft/1", drafts: [{ pack }] }),
      ),
    });
    const drawer = page.locator(".project-toggle");
    const tree = page.getByRole("navigation", { name: "卡包里的卡" });
    const last = tree.getByRole("button", { name: "测试角色16", exact: true });
    await expect(drawer).toHaveAttribute("aria-expanded", "false");
    await drawer.tap();
    await expect(last).not.toBeInViewport();
    await last.tap();
    await expect(page.getByLabel("名字", { exact: true }).first()).toHaveValue(
      "测试角色16",
    );
    await expect(tree).toHaveCount(0);
    await drawer.tap();
    await expect(last).toHaveAttribute("aria-pressed", "true");
    await expect(last).toBeInViewport({ ratio: 0.95 });
    // A sticky toolbar can hide a row that still intersects the viewport.
    expect(
      await last.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          ),
        );
      }),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath("selected-card.png"),
      scale: "css",
    });
  });
});
