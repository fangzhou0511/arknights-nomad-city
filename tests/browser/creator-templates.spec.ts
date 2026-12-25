import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/test.ts";

async function adding(page: Page) {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  return page.getByRole("dialog");
}

test("从官方卡改：角色、设施、样式和企业搬过来就没有问题", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const window = await adding(page);
  const check = page.getByRole("button", { name: /^检查/ });
  let first = true;
  for (const [kind, name, says] of [
    ["角色", "缪尔赛思", "流形"],
    ["设施", "罗德岛办事处", "干员特派"],
    ["城市样式", "新兴建筑群", ""],
    ["合作企业", "莱茵生命", "科室"],
  ]) {
    if (first)
      await window
        .locator(".mk-kinds button")
        .filter({ hasText: kind })
        .first()
        .click();
    else await page.getByRole("button", { name: `新增${kind}` }).click();
    first = false;
    await window.getByRole("button", { name: "从官方卡改" }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: info.outputPath(`${kind}-list.png`) });
    await window.locator(".mk-cards button", { hasText: name }).first().click();
    await expect(page.locator(".mk-desk")).toBeVisible();
    await expect(check).toHaveText("检查 ✓");
    if (says) await expect(page.locator(".mk-desk")).toContainText(says);
    await page.waitForTimeout(700);
    await page.screenshot({ path: info.outputPath(`${kind}.png`) });
  }
  expect(errors).toEqual([]);
});

test("企业家附带一座核心指挥塔，用积木指定建它", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const window = await adding(page);
  const check = page.getByRole("button", { name: /^检查/ });
  await window
    .locator(".mk-kinds button")
    .filter({ hasText: "企业家" })
    .first()
    .click();
  await window.getByRole("button", { name: "从官方卡改" }).click();
  await window
    .locator(".mk-cards button", { hasText: "拓荒企业家" })
    .first()
    .click();
  await expect(check).toHaveText("检查 ✓");
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath("pioneer.png") });
  // Where its markers come from is a setting to change.
  await page.getByText("牌上的标记").first().scrollIntoViewIfNeeded();
  await expect(page.getByLabel("被移除的影响力可以存上来")).toBeChecked();
  await page.screenshot({ path: info.outputPath("counter.png") });
  await page
    .getByLabel("照官方设施附带一种")
    .selectOption({ label: "核心指挥塔（彩色 · 不进牌堆）" });
  await expect(check).toHaveText("检查 ✓");
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath("tower.png") });
  await page.getByRole("button", { name: "第 1 回合抉择" }).click();
  await page.getByRole("button", { name: "加积木" }).last().click();
  await page.locator('.mk-pick-list [data-block="build"]').click();
  await page.getByRole("button", { name: /^更多设置/ }).click();
  await page
    .getByLabel("指定建哪张设施（不用在供应区里）：挑一个")
    .selectOption({ label: "彩色核心指挥塔" });
  await expect(page.locator(".mk-stack")).toContainText(
    "建设指定的设施「核心指挥塔」",
  );
  await expect(check).toHaveText("检查 ✓");
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("block.png") });
  expect(errors).toEqual([]);
});

test("剧本示例：每张画的是自己的地图，还有官方原版的", async ({
  page,
}, info) => {
  const window = await adding(page);
  await window.getByRole("button", { name: /^剧本/ }).click();
  await window.getByRole("button", { name: "从示例改" }).click();
  const cards = window.locator(".mk-cards button");
  await expect(cards.filter({ hasText: "官方原版地图" })).toHaveCount(1);
  const drawn = (name: string) =>
    cards
      .filter({ hasText: name })
      .locator(".mk-map-picture")
      .evaluate((v) => v.innerHTML);
  expect(await drawn("孤岛矿区")).not.toBe(await drawn("官方原版地图"));
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath("maps.png") });
  await cards.filter({ hasText: "官方原版地图" }).click();
  await expect(page.getByRole("button", { name: /^检查/ })).toHaveText(
    "检查 ✓",
  );
  await page.getByRole("tab", { name: "地图" }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath("official-map.png") });
});
