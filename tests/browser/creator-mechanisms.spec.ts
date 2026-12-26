import { test, expect } from "./fixtures/test.ts";
test("机制模板可改参数、存入组合、一次撤销", async ({ page }, info) => {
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
  await page.getByRole("button", { name: "新建角色" }).click();
  await page.getByRole("tab", { name: "策略" }).click();
  const open = () =>
    page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await open();
  await page.getByRole("button", { name: "机制模板", exact: true }).click();
  const win = page.getByRole("dialog", { name: "机制模板" });
  await expect(win).toContainText("支付 2 金券，获得 1 源岩");
  await win.getByLabel("支付数量").fill("0");
  await expect(win.getByRole("alert")).toBeVisible();
  await win.getByLabel("支付数量").fill("4");
  await win.getByLabel("整局次数").fill("2");
  await win.getByLabel("组合名称").fill("换源岩");
  await win.getByRole("button", { name: "存成参数组合" }).click();
  await expect(win.getByRole("status")).toContainText("已存进更多组合");
  await page.screenshot({ path: info.outputPath("recipe.png") });
  await win.getByRole("button", { name: "插入并继续编辑" }).click();
  const blocks = page.locator(".mk-stack > .mk-blocks > li");
  await expect(blocks).toHaveCount(2);
  await page.getByRole("button", { name: "撤销", exact: true }).first().click();
  await expect(blocks).toHaveCount(1);
  await open();
  await page.getByRole("button", { name: /^更多组合/ }).click();
  await page
    .locator(".mk-away")
    .getByRole("button", { name: /^换源岩/ })
    .first()
    .click();
  await expect(win.getByLabel("支付数量")).toHaveValue("4");
  await expect(win.getByLabel("整局次数")).toHaveValue("2");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(win).toBeVisible();
  expect(await win.evaluate((w) => w.scrollWidth <= w.clientWidth + 1)).toBe(
    true,
  );
  await page.screenshot({ path: info.outputPath("recipe-phone.png") });
  await win.getByRole("button", { name: "插入并继续编辑" }).click();
  await expect(win).toHaveCount(0);
  expect(errors).toEqual([]);
});
