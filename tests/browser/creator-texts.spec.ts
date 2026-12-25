import type { Page } from "@playwright/test";
import { addBlock } from "./fixtures/sentence.ts";
import { expect, test } from "./fixtures/test.ts";

async function quickSkill(page: Page) {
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
  await adding.getByRole("button", { name: "从官方卡改" }).click();
  await adding.locator(".mk-cards button", { hasText: "马丁" }).click();
  await page.getByRole("button", { name: "第 5 回合抉择" }).click();
  await page.getByLabel("加一个技能").selectOption("quick");
}

test("问题和按钮文字只给玩家看：和式子分开，能照积木写好", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await quickSkill(page);
  await addBlock(page, "让玩家选择");
  await page.keyboard.press("Escape");
  const block = page.locator(".mk-stack .mk-block").first();
  await block.locator(":scope > .mk-say").first().click();
  await expect(block).toContainText("问「");
  await expect(block).toContainText("按钮「");
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("choose.png") });
  await page
    .getByRole("button", { name: /插入数字或名字$/ })
    .first()
    .click();
  const window = page.getByRole("dialog", { name: /给玩家看的文字/ });
  await expect(window).toContainText("玩家看到");
  await expect(window).not.toContainText("式子助手");
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("text-window.png") });
  await window.getByRole("button", { name: "用这段文字" }).click();
  await expect(window).toHaveCount(0);
  // 选项里放了积木，按钮文字就能照它写
  await block.getByRole("button", { name: "在最后加一块积木" }).first().click();
  await page.locator('.mk-palette [data-block="gain"]').click();
  await page.keyboard.press("Escape");
  await block
    .getByText(/^按钮「/)
    .first()
    .click();
  const suggest = page.getByRole("button", { name: /^照积木写成/ });
  await expect(suggest).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("option.png") });
  await suggest.click();
  await expect(suggest).toHaveCount(0);
  await expect(block.getByText(/^按钮「/).first()).toContainText("获得");
  expect(errors).toEqual([]);
});

test("两个带标识的技能：各印一行，各算各的", async ({ page }, info) => {
  await quickSkill(page);
  await addBlock(page, "获得资源或分数");
  await page.keyboard.press("Escape");
  await page
    .getByLabel("加一个技能")
    .selectOption({ label: "特殊行动（占用主要行动）" });
  await addBlock(page, "放置影响力");
  await page.keyboard.press("Escape");
  await expect(
    page.getByLabel("印上「未使用 / 已使用」", { exact: true }),
  ).toBeChecked();
  await expect(page.getByLabel("标识和谁用")).toHaveValue("");
  await page.waitForTimeout(900);
  await page
    .getByLabel("印上「未使用 / 已使用」", { exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("two-rows.png") });
  await page.getByRole("button", { name: "编辑牌面" }).first().click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath("two-rows-face.png") });
});
