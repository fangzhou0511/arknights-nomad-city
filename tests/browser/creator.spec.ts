import { test, expect } from "./fixtures/test.ts";
import { openHomeLobby, clickRoomButton } from "./fixtures/rooms.ts";

test("创作台做卡、试玩、开房，没有卡包的客人直接进来", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(100000);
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
  await page.getByLabel("名字", { exact: true }).first().fill("测试员小林");
  await expect(page.locator(".mk-desk header")).toContainText("已保存");
  await page.screenshot({ path: info.outputPath("desk.png") });

  await page.getByRole("button", { name: "▶ 试玩", exact: true }).click();
  await expect(page.locator(".mk-bench")).toBeVisible();
  await expect(page.locator(".mk-bench")).toContainText("测试员小林");
  await page.screenshot({ path: info.outputPath("bench.png") });
  await page.getByRole("button", { name: "← 回创作台" }).click();
  await expect(page.locator(".mk-desk")).toBeVisible();

  await page.getByRole("button", { name: "导出" }).click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: /^卡包/ }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/\.json$/);
  await page.getByRole("button", { name: "放进工坊" }).click();
  await expect(
    page.locator(".mk-desk header").getByRole("status"),
  ).toContainText("已放进工坊");

  await page.goto("/");
  await openHomeLobby(page);
  await page.getByLabel("企业家昵称").fill("测试房主");
  await clickRoomButton(page, "创建新房间");
  await expect(page.locator(".dossier-fan")).toBeVisible();
  const guest = await browser.newContext();
  try {
    const p = await guest.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(page.url());
    await openHomeLobby(p);
    await p.getByLabel("企业家昵称").fill("测试访客");
    await p.getByRole("button", { name: "加入这场拓荒" }).click();
    await expect(p.locator(".dossier-fan")).toContainText("测试员小林");
    await p.screenshot({ path: info.outputPath("guest.png") });
  } finally {
    await guest.close();
  }
  // 草稿还在，关掉再开也能接着改
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await expect(page.locator(".mk-drafts article").first()).toContainText(
    "1 项",
  );
  expect(errors).toEqual([]);
});
