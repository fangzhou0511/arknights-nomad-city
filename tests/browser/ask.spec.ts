import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";

async function newExpert(page: Page) {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding
    .locator(".mk-kinds button")
    .filter({ hasText: "企业家" })
    .first()
    .click();
  await adding.getByRole("button", { name: "新建企业家" }).click();
}

test("换模板前用游戏自己的窗口问：取消、Esc 不动，确定才换", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Any window of the browser itself is a mistake.
  page.on("dialog", (d) => {
    errors.push(`系统弹窗：${d.message()}`);
    void d.dismiss();
  });
  await newExpert(page);
  await page
    .locator(".mk-hand button")
    .filter({ hasText: "第 1 回合抉择" })
    .click();
  const text = page.getByLabel("第 1 回合 A 面文字");
  await text.fill("获得 9 金券");
  const board = page
    .locator(".mk-hand button")
    .filter({ hasText: "企业家牌" })
    .first();
  await board.click();
  const pick = async () => {
    await page.getByRole("button", { name: "选择模板" }).click();
    await page.getByRole("button", { name: /^模板：马丁/ }).click();
  };
  await pick();
  const model = page.getByRole("button", { name: "用这个模板" });
  const asked = page.getByRole("alertdialog");

  await model.click();
  await expect(asked).toHaveAccessibleName("换成「马丁·费舍尔」的模板？");
  await expect(asked).toHaveAccessibleDescription(/可以撤销/);
  await expect(asked.getByRole("button", { name: "换成模板" })).toBeFocused();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("ask.png") });
  await asked.getByRole("button", { name: "取消" }).click();
  await expect(asked).toHaveCount(0);
  await expect(model).toBeFocused();

  await model.click();
  await page.keyboard.press("Escape");
  await expect(asked).toHaveCount(0);
  // Only the question went away; the window to choose in is still there.
  await expect(model).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(model).toHaveCount(0);
  await page
    .locator(".mk-hand button")
    .filter({ hasText: "第 1 回合抉择" })
    .click();
  await expect(text).toHaveAttribute("data-text", /获得 9 金券/);

  await board.click();
  await pick();
  await model.click();
  await page.setViewportSize({ width: 640, height: 360 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("small.png") });
  const box = (await asked.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(360);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.keyboard.press("Enter");
  await expect(asked).toHaveCount(0);
  await expect(page.locator(".mk")).toContainText(
    "已换成「马丁·费舍尔」的模板",
  );
  expect(errors).toEqual([]);
});

test("工坊：没保存就关会问，盖在工坊窗口上面", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("dialog", (d) => {
    errors.push(d.message());
    void d.dismiss();
  });
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  const shop = page.getByRole("dialog", { name: "模组工坊" });
  await shop.locator("input[type=file]").setInputFiles({
    name: "diy.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "nomad-diy/1",
        name: "试用包",
        cards: ["role-191"],
      }),
    ),
  });
  const enabled = shop.getByRole("switch", { name: "启用 试用包" });
  await enabled.click();
  const asked = page.getByRole("alertdialog");
  await page.keyboard.press("Escape");
  await expect(asked).toHaveAccessibleName("放弃没保存的更改？");
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("unsaved.png") });
  await page.keyboard.press("Escape");
  await expect(asked).toHaveCount(0);
  await expect(shop).toBeVisible();

  await shop.getByLabel("选择 试用包").check();
  await shop.getByRole("button", { name: "移除", exact: true }).click();
  await expect(asked).toHaveAccessibleName("移除选中的 1 组模组？");
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("remove.png") });
  await asked.getByRole("button", { name: "取消" }).click();
  await expect(enabled).toBeVisible();

  await page.keyboard.press("Escape");
  await asked.getByRole("button", { name: "放弃更改" }).click();
  await expect(shop).toHaveCount(0);
  expect(errors).toEqual([]);
});
