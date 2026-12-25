import type { Locator, Page } from "@playwright/test";
import { addBlock } from "./fixtures/sentence.ts";
import { expect, test } from "./fixtures/test.ts";

async function creator(page: Page) {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
}
async function martin(page: Page) {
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
  await page.getByLabel("加一个技能").selectOption("lasting");
}
const open = (page: Page) =>
  page.getByRole("button", { name: "在最后加一块积木" }).last().click();
const names = (zone: Locator) => zone.locator(".mk-combo b").allInnerTexts();

test("组合：大功能在常用里，自己搭的存进更多组合，拖动换位置，换草稿、重开都还在", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await creator(page);
  await martin(page);
  await open(page);
  const front = page.locator(".mk-pick-list").first().locator(".mk-combos");
  const away = page.locator(".mk-away");
  const more = away.getByLabel("更多组合", { exact: true });
  const main = away.getByLabel("常用组合", { exact: true });
  await expect(front).toContainText("资源转换（付造价时）");
  await expect(front).toContainText("终局得分");
  await expect(front).not.toContainText("拍卖一份好处");
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("front.png") });

  // 空技能没有东西可存
  await page.keyboard.press("Escape");
  await page.locator(".mk-stack .mk-block > .mk-say").first().click();
  await page.keyboard.press("Delete");
  await open(page);
  await page.getByRole("button", { name: /^更多组合/ }).click();
  await expect(more).toContainText("投票");
  await expect(
    page.getByRole("button", { name: "＋ 把搭好的积木存进来" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(away).toHaveCount(0);
  await page.keyboard.press("Escape");

  // 搭两块，点选，起名，存好以后回到更多组合
  await addBlock(page, "获得资源或分数");
  await page.keyboard.press("Escape");
  await addBlock(page, "放置影响力");
  await page.keyboard.press("Escape");
  await open(page);
  await page.getByRole("button", { name: /^更多组合/ }).click();
  await page.getByRole("button", { name: "＋ 把搭好的积木存进来" }).click();
  const bar = page.getByRole("group", { name: "存成组合" });
  await expect(bar).toContainText("点下面要存的积木");
  const blocks = page.locator(".mk-stack .mk-block > .mk-say");
  await blocks.nth(0).click();
  await blocks.nth(1).click();
  await expect(bar).toContainText("选了 2 块");
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("gather.png") });
  await bar.getByRole("button", { name: "存成组合" }).click();
  await page.getByLabel("给它起个名字").fill("拿钱再放人");
  await page.getByRole("button", { name: "存起来", exact: true }).click();
  await expect.poll(async () => (await names(more))[0]).toBe("拿钱再放人");

  // 改名
  await page.getByRole("button", { name: "组合拿钱再放人的更多操作" }).click();
  await page.getByRole("menuitem", { name: "改名" }).click();
  await page.getByLabel("名字", { exact: true }).fill("拿钱放人");
  await page.getByRole("button", { name: "改名", exact: true }).click();
  await expect(more).toContainText("拿钱放人");

  // 两边互相拖
  const card = (zone: Locator, name: string) =>
    zone.locator(".mk-combo").filter({ hasText: name });
  await card(more, "拿钱放人").dragTo(card(main, "二选一"));
  const order = await names(main);
  expect(order[order.indexOf("二选一") - 1]).toBe("拿钱放人");
  await card(main, "选一名对手").dragTo(card(more, "投票"));
  await expect(card(more, "选一名对手")).toHaveCount(1);
  await expect(card(main, "选一名对手")).toHaveCount(0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("away.png") });
  await page.keyboard.press("Escape");

  // 第一页里换位置，拖到按钮上收起来，下面的积木也能换
  await card(front, "拿钱放人").dragTo(card(front, "如果…否则…"));
  await expect.poll(async () => (await names(front))[0]).toBe("拿钱放人");
  await card(front, "收回一张弃牌").dragTo(
    page.getByRole("button", { name: /^更多组合/ }),
  );
  await expect(card(front, "收回一张弃牌")).toHaveCount(0);
  const goods = page
    .locator(".mk-pick-list section")
    .filter({ has: page.getByRole("heading", { name: "资源", exact: true }) })
    .locator("[data-block]");
  const ids = () =>
    goods.evaluateAll((all) =>
      all.map((v) => (v as HTMLElement).dataset.block),
    );
  const was = await ids();
  await goods.nth(2).dragTo(goods.nth(0));
  await expect.poll(ids).toEqual([was[2], was[0], was[1], ...was.slice(3)]);
  const now = {
    front: await names(front),
    goods: await ids(),
  };
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("arranged.png") });

  // 点一下就用上
  await card(front, "拿钱放人").locator("button").first().click();
  await expect(page.locator(".mk-stack .mk-block")).toHaveCount(4);

  // 整页重开、另一份新草稿：摆法原样
  await page.waitForTimeout(800);
  await creator(page);
  await martin(page);
  await open(page);
  await expect.poll(() => names(front)).toEqual(now.front);
  expect(await ids()).toEqual(now.goods);
  await page.getByRole("button", { name: /^更多组合/ }).click();
  await expect(card(more, "选一名对手")).toHaveCount(1);
  await expect(card(more, "收回一张弃牌")).toHaveCount(1);

  // 恢复原位，自己存的还在
  await page.getByRole("button", { name: "恢复原来的位置" }).click();
  await page.getByRole("button", { name: "恢复", exact: true }).click();
  await expect(card(main, "选一名对手")).toHaveCount(1);
  await expect(card(main, "拿钱放人")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("组合：整块「资源转换」连里面的积木也能存，用时另加一个技能", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await creator(page);
  await martin(page);
  await addBlock(page, "资源转换（付造价时）");
  await page
    .locator(".mk-stack .pinned")
    .getByRole("button", { name: "在最后加一块积木" })
    .click();
  await page.locator('.mk-palette [data-block="gain"]').click();
  await open(page);
  await page.getByRole("button", { name: /^更多组合/ }).click();
  await page.getByRole("button", { name: "＋ 把搭好的积木存进来" }).click();
  await page.locator(".mk-stack .pinned > .mk-say").click();
  const bar = page.getByRole("group", { name: "存成组合" });
  await expect(bar).toContainText("选了「资源转换（付造价时）」");
  await bar.getByRole("button", { name: "存成组合" }).click();
  await page.getByLabel("给它起个名字").fill("我的补贴");
  await page.getByRole("button", { name: "存起来", exact: true }).click();
  const skills = page.locator(".mk-pane .mk-skill");
  const had = await skills.count();
  await page.locator(".mk-away").getByText("我的补贴").click();
  await expect(skills).toHaveCount(had + 1);
  await expect(page.locator(".mk-stack .pinned .mk-block")).toHaveCount(1);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("skill.png") });
  // 窄屏也排得下
  await page.getByRole("button", { name: "收起设置" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("narrow.png") });
  await page.getByRole("button", { name: /^更多组合/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("narrow-away.png") });
  expect(errors).toEqual([]);
});
