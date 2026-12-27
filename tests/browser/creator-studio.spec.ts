import { test, expect } from "./fixtures/test.ts";
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  await page.getByRole("button", { name: "新建角色" }).click();
});
test("触发记录与同版本同种子对照", async ({ page }, info) => {
  test.setTimeout(100000);
  await page.getByLabel("名字", { exact: true }).first().fill("测试员甲");
  await expect(page.locator(".mk-name")).toContainText("已保存");
  await page.getByRole("button", { name: /▶ 试玩/ }).click();
  const bench = page.locator(".mk-bench");
  await bench.getByRole("button", { name: "走完效果" }).click();
  await bench.getByText("触发记录").click();
  const modal = page.getByRole("dialog", { name: "触发记录" });
  await expect(modal).toContainText("本卡");
  await modal.getByText("本卡", { exact: true }).click();
  await expect(modal).toContainText("金券 +3");
  await page.screenshot({
    animations: "disabled",
    path: info.outputPath("trace.png"),
  });
  await page.keyboard.press("Escape");
  await bench.getByText("自动试玩").click();
  await page.getByText("对比历史版本").click();
  await page.getByText("对比 1 组", { exact: true }).click();
  await expect(page.locator(".mk-auto")).toContainText("有效 1 / 1 组", {
    timeout: 60000,
  });
  await expect(page.locator(".mk-auto")).toContainText("行动相同");
  await page.getByText("首座终局分", { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("balance.png") });
  await page.getByText("对比 5 组", { exact: true }).click();
  await page.getByText("停止对比").click();
  await expect(page.locator(".mk-auto")).toContainText("已停止");
});
test("触发记录能展开收起的父积木并回到实际结算的块", async ({ page }) => {
  await page.getByRole("tab", { name: "策略" }).click();
  await page
    .locator(".mk-stack > .mk-blocks > li")
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "套进「如果」" }).click();
  await page.getByRole("button", { name: "收起里面的积木" }).click();
  await page.getByRole("button", { name: /▶ 试玩/ }).click();
  const bench = page.locator(".mk-bench");
  await bench.getByText("走完效果").click();
  await bench.getByText("触发记录").click();
  await page
    .getByRole("dialog", { name: "触发记录" })
    .getByRole("button", { name: /获得资源或分数/ })
    .first()
    .click({ timeout: 8000 });
  await expect(
    page.locator('[data-path="roles.0.strategy.0.then.0"] > .mk-say'),
  ).toHaveAttribute("aria-pressed", "true");
});
test("修改收益后和最初的历史版本比较", async ({ page }, info) => {
  test.setTimeout(90000);
  await page.getByRole("tab", { name: "策略" }).click();
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await page.locator('.mk-palette [data-block="gain"]').click();
  await expect(page.locator(".mk-stack > .mk-blocks > li")).toHaveCount(2);
  await expect(page.locator(".mk-name")).toContainText("已保存");
  await page.getByRole("button", { name: /▶ 试玩/ }).click();
  await page.locator(".mk-bench").getByText("自动试玩").click();
  await page.getByText("对比历史版本").click();
  const choice = page.getByLabel("对照版本", { exact: true });
  await expect(choice.locator("option").nth(1)).toBeAttached();
  await choice.selectOption({ index: 1 });
  await page.getByText("对比 1 组", { exact: true }).click();
  const panel = page.locator(".mk-auto");
  await expect(panel).toContainText("有效 1 / 1 组", { timeout: 60000 });
  const cash = panel.locator("tr", { hasText: "金券" });
  await expect(cash.locator("td").nth(3)).not.toHaveText("0");
  await cash.scrollIntoViewIfNeeded();
  await page.screenshot({
    animations: "disabled",
    path: info.outputPath("difference.png"),
  });
  const downloaded = page.waitForEvent("download");
  await page.getByText("导出结果和行动").click();
  expect((await downloaded).suggestedFilename()).toContain("试玩对比");
});
test("添加变量，预览兑换并插入", async ({ page }, info) => {
  await page.getByRole("tab", { name: "记录和段落" }).click();
  await page.getByLabel("新变量编号").fill("进度");
  await page.getByText("添加整数", { exact: true }).click();
  await expect(page.getByLabel("变量显示名")).toHaveValue("进度");
  await page.screenshot({ path: info.outputPath("variable.png") });
  await page.getByRole("tab", { name: "策略" }).click();
  await page.getByRole("button", { name: "加积木" }).last().click();
  await page.getByRole("button", { name: "机制模板" }).click();
  const modal = page.locator(".mk-recipe");
  await expect(modal).toContainText("金券");
  await page.screenshot({
    animations: "disabled",
    path: info.outputPath("mechanism.png"),
  });
  await modal.getByText("插入并继续编辑").click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^检查/ })).toHaveText(
    "检查 ✓",
  );
});
