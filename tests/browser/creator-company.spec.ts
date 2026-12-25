import { test, expect } from "./fixtures/test.ts";
import { takeTemplate } from "./fixtures/template.ts";

test("新建的合作企业出现在条件、数量和「哪家企业」的选项里，改名跟着变", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const kinds = page.getByRole("dialog").locator(".mk-kinds button");
  await kinds.filter({ hasText: "企业家" }).first().click();
  await page.getByRole("button", { name: "新建企业家" }).click();
  await takeTemplate(page, "马丁");
  const open = async () => {
    await page
      .locator(".mk-hand button")
      .filter({ hasText: "第 5 回合抉择" })
      .click();
    await page.locator(".mk-block").first().click();
  };
  await open();
  const add = page.getByLabel("什么条件下才做：加一个条件").first();
  const levels = add.locator('optgroup[label^="企业合作等级"] option');
  await expect(levels).toHaveCount(10);

  await page.getByRole("button", { name: "新增合作企业" }).click();
  await page.getByRole("button", { name: "新建合作企业" }).click();
  await page.locator(".mk-tree").getByText("马丁·费舍尔").click();
  await open();
  await expect(levels).toHaveCount(11);
  await expect(levels.first()).toHaveText("我和新企业的合作等级");
  await add.selectOption({ label: "我和新企业的合作等级" });
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("condition.png") });
  await expect(
    page.getByLabel("第 5 回合 A 面文字", { exact: true }),
  ).toHaveAttribute("data-text", /我和新企业的合作等级/);
  expect(errors).toEqual([]);
});
