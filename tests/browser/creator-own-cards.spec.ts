import { test, expect } from "./fixtures/test.ts";
import { takeTemplate } from "./fixtures/template.ts";

test("专属角色和专属设施从模板开始；模板在单独的窗口里挑", async ({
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
  await page
    .getByRole("dialog")
    .locator(".mk-kinds button")
    .filter({ hasText: "企业家" })
    .first()
    .click();
  await page.getByRole("button", { name: "新建企业家" }).click();
  await takeTemplate(page, "马丁");

  await page.getByRole("button", { name: "＋ 附带一张专属角色牌" }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("form.png") });
  await page.getByRole("button", { name: "选择模板" }).click();
  const window = page.getByRole("dialog", { name: "选择模板" });
  await expect(window.locator(".mk-cards button")).toHaveCount(24);
  await window.getByLabel("搜索模板").fill("德克萨斯");
  await expect(window.locator(".mk-cards button")).toHaveCount(1);
  // The only one left is the one that will be taken.
  await expect(window.getByRole("heading", { level: 3 })).toHaveText(
    "德克萨斯",
  );
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("window.png") });
  await window.getByRole("button", { name: "用这个模板" }).click();
  await expect(window).toHaveCount(0);
  await expect(page.getByLabel("牌名", { exact: true })).toHaveValue(
    "德克萨斯",
  );

  await page
    .locator(".mk-hand button")
    .filter({ hasText: "企业家牌" })
    .first()
    .click();
  await page.getByRole("button", { name: "＋ 附带一种专属设施" }).click();
  await page.getByRole("button", { name: "选择模板" }).click();
  await window.getByLabel("搜索模板").fill("红色");
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("facility.png") });
  await window.getByRole("button", { name: /^模板：载具仓库/ }).click();
  await window.getByRole("button", { name: "用这个模板" }).click();
  await expect(page.getByLabel("牌名", { exact: true })).toHaveValue(
    "载具仓库",
  );
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("after.png") });
  await expect(page.getByRole("button", { name: /^检查/ })).toHaveText(
    "检查 ✓",
  );
  expect(errors).toEqual([]);
});
