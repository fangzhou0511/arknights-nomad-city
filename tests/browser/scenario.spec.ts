import { readFileSync } from "node:fs";
import { test, expect } from "./fixtures/test.ts";
import { openHomeLobby, clickRoomButton } from "./fixtures/rooms.ts";

test("改数值、禁用卡、存剧本，客人看得到差别，开局按改过的规则", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await openHomeLobby(page);
  await page.getByLabel("企业家昵称").fill("测试房主");
  await page.getByLabel("创建房间时启用企业扩展").check();
  await page.getByRole("button", { name: /^改规则/ }).click();
  const rules = page.getByRole("dialog", { name: "改规则" });
  await expect(rules).toContainText("和官方规则一样");
  const less = rules.getByRole("button", { name: "总回合数减 1" });
  for (let i = 0; i < 4; i++) await less.click();
  await expect(less).toBeDisabled();
  await rules.getByRole("button", { name: "设施供应区加 1" }).click();
  await rules.getByRole("button", { name: "设施供应区改回官方" }).click();
  await rules.getByRole("button", { name: "2 人局红区开放回合减 1" }).click();
  await rules.getByRole("button", { name: "设施供应区加 1" }).click();
  await page.screenshot({ path: info.outputPath("numbers.png") });

  await rules.getByRole("button", { name: /^禁用卡/ }).click();
  await rules.getByRole("button", { name: "禁用雷蛇" }).click();
  await rules.getByRole("button", { name: /^合作企业/ }).click();
  const companies = rules.getByRole("button", { name: /^禁用/ });
  // The tab itself starts with 禁用 as well.
  while ((await companies.count()) > 1) await companies.last().click();
  await expect(rules.locator(".fan-footer")).toContainText("合作企业只剩 0 家");
  await page.screenshot({ path: info.outputPath("short.png") });
  await rules.getByRole("button", { name: "全部放回" }).click();
  await rules.getByRole("button", { name: /^角色/ }).click();
  await page.screenshot({ path: info.outputPath("banned.png") });

  await rules.getByRole("button", { name: /^存档/ }).click();
  await rules.getByLabel("剧本名字").fill("四回合");
  await rules.getByRole("button", { name: "存下来" }).click();
  await expect(
    rules.getByRole("button", { name: "使用四回合" }),
  ).toBeDisabled();
  await page.screenshot({ path: info.outputPath("kept.png") });
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    rules.getByRole("button", { name: "导出四回合" }).click(),
  ]);
  const saved = readFileSync(await file.path(), "utf8");
  expect(JSON.parse(saved)).toEqual({
    format: "nomad-scenario/1",
    name: "四回合",
    rules: { rounds: 4, supply: 7, redZone: { 2: 5 }, banned: ["liskarm"] },
  });
  await rules.getByRole("button", { name: "删除四回合" }).click();
  await expect(rules.getByRole("button", { name: "使用四回合" })).toHaveCount(
    0,
  );
  await rules.getByRole("button", { name: "使用官方规则" }).click();
  await rules.locator("input[type=file]").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      '{"format":"nomad-scenario/1","name":"x","rules":{"rounds":99}}',
    ),
  });
  await expect(rules.locator(".fan-footer")).toContainText(
    "总回合数：应为 4 到 12 的整数",
  );
  await rules.locator("input[type=file]").setInputFiles({
    name: "good.json",
    mimeType: "application/json",
    buffer: Buffer.from(saved),
  });
  await expect(
    rules.getByRole("button", { name: "使用四回合" }),
  ).toBeDisabled();
  await rules.getByRole("button", { name: "选好了" }).click();
  await expect(page.locator(".permit-rules")).toContainText("四回合");
  await page.locator(".permit-rules").scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("permit.png") });

  await clickRoomButton(page, "创建新房间");
  const facts = page.locator(".dossier-rules");
  await expect(facts).toContainText("4 回合");
  await expect(facts).toContainText("雷蛇");
  await expect(page.locator(".assembly-lobby")).toBeVisible();
  await page.screenshot({ path: info.outputPath("lobby.png") });
  const guest = await browser.newContext();
  try {
    const p = await guest.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(page.url());
    await openHomeLobby(p);
    await p.getByLabel("企业家昵称").fill("测试访客");
    await p.getByRole("button", { name: "加入这场拓荒" }).click();
    await expect(p.locator(".dossier-rules")).toContainText("整局不开放");
    await p.screenshot({ path: info.outputPath("guest.png") });
    await p.getByRole("button", { name: "准备出发", exact: true }).click();
    // Two at the same moment: the later one would have to press again.
    await expect(page.locator(".assembly-lobby")).toContainText("1 / 2");
    await page.getByRole("button", { name: "准备出发", exact: true }).click();
    await page.getByRole("button", { name: "开始拓荒" }).click();
    await expect(p.locator(".game-layout")).toBeVisible();
  } finally {
    await guest.close();
  }
  await expect(page.locator(".round-rail li")).toHaveCount(5);
  await expect(page.locator(".round-rail li.red-start")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("table.png") });
  expect(errors).toEqual([]);
});
