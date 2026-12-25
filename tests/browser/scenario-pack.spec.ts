import { test, expect } from "./fixtures/test.ts";
import { agree } from "./fixtures/ask.ts";
import { openHomeLobby, clickRoomButton } from "./fixtures/rooms.ts";

test("创作台写剧本、试玩、开房，大家看得到剧本改了什么", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(100000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await agree(page);
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`) });
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding.getByRole("button", { name: /^剧本/ }).click();
  await adding.getByRole("button", { name: "从示例改" }).click();
  await shot("add");
  await adding.getByRole("button", { name: /荒野集市/ }).click();
  await expect(page.locator(".mk-script")).toContainText("集市议会");
  await shot("form");

  await page.getByRole("button", { name: "改数值…" }).click();
  const rules = page.getByRole("dialog", { name: "剧本的数值" });
  await rules.getByRole("button", { name: "总回合数减 1" }).click();
  await rules.getByRole("button", { name: /^计分/ }).click();
  await rules.getByRole("button", { name: "几个源岩换 1 分减 1" }).click();
  await rules.getByRole("button", { name: "A 区分数加 1" }).click();
  await rules.getByRole("button", { name: "异铁", exact: true }).click();
  await shot("scores");
  await rules.getByRole("button", { name: "选好了" }).click();
  await expect(page.locator(".mk-script")).toContainText("7 回合");
  await expect(page.locator(".mk-script")).toContainText("每 8 个 1 分");

  await page.getByRole("button", { name: "＋ 加一项计分" }).click();
  await page
    .locator(".mk-forms summary", { hasText: "商队营地" })
    .click({ timeout: 5000 });
  await page
    .locator(".mk-section.wide", { hasText: "商队营地" })
    .evaluate((el) => el.scrollIntoView());
  await shot("events");
  await page.getByLabel("从官方事件抄一份").selectOption({ index: 3 });
  await page.getByRole("button", { name: "＋ 加一张授勋" }).click();
  await expect(page.locator(".mk-script")).toContainText("新授勋");
  await page.locator(".mk-forms").evaluate((el) => el.scrollBy(0, 9000));
  await shot("awards");
  await expect(page.getByRole("button", { name: "检查 ✓" })).toBeVisible();

  await page.getByRole("button", { name: /试玩/ }).last().click();
  await expect(page.locator(".mk-bench")).toContainText("荒野集市");
  await shot("bench");
  await page.getByRole("button", { name: "自动试玩" }).click();
  await page.getByRole("button", { name: "打 5 局" }).click();
  await expect(page.locator(".mk-auto")).toContainText("没有卡住", {
    timeout: 60000,
  });
  await expect(page.locator(".mk-auto table")).toContainText("时机 · 集市补给");
  await shot("auto");
  await page.getByRole("button", { name: "关闭" }).last().click();
  await page.getByRole("button", { name: "← 回创作台" }).click();
  await page.getByRole("button", { name: "放进工坊" }).click();
  await expect(
    page.locator(".mk-desk header").getByRole("status"),
  ).toContainText("已放进工坊");

  await page.goto("/");
  await openHomeLobby(page);
  await page.getByLabel("企业家昵称").fill("测试房主");
  await shot("permit");
  await clickRoomButton(page, "创建新房间");
  await expect(page.locator(".dossier-rules").first()).toContainText(
    "剧本「荒野集市」",
  );
  await expect(page.locator(".assembly-lobby")).toContainText("7 回合");
  await page.waitForTimeout(3500);
  await shot("lobby");
  const guest = await browser.newContext();
  try {
    const p = await guest.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(page.url());
    await openHomeLobby(p);
    await p.getByLabel("企业家昵称").fill("测试访客");
    await p.getByRole("button", { name: "加入这场拓荒" }).click();
    await expect(p.locator(".dossier-rules").first()).toContainText("商队名声");
    await p.getByRole("button", { name: "准备出发", exact: true }).click();
    // Two at the same moment: the later one would have to press again.
    await expect(page.locator(".assembly-lobby")).toContainText("1 / 2");
    await page.getByRole("button", { name: "准备出发", exact: true }).click();
    await page.getByRole("button", { name: "开始拓荒" }).click();
    await expect(page.locator(".board-edge-hints")).toBeVisible();
    // Whoever goes first is drawn: the host may get a window to answer.
    await expect(page.locator(".scene-transition")).toHaveCount(0);
    await page.waitForTimeout(1500);
    if (await page.locator(".interaction-window").isVisible())
      await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /回合与终局计分/ }).click();
    await expect(page.locator(".edge-hint-sheet")).toContainText("集市补给");
    await page.waitForTimeout(3500);
    await shot("table");
  } finally {
    await guest.close();
  }
  expect(errors).toEqual([]);
});
