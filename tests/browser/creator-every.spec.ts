import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { addBlock, sayThat } from "./fixtures/sentence.ts";

/** 从马丁改一张企业家，停在第几回合的抉择。 */
async function openMartin(page: Page, round: number) {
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
  await page.getByRole("button", { name: `第 ${round} 回合抉择` }).click();
}
const text = (page: Page, round: number) =>
  page.getByLabel(`第 ${round} 回合 A 面文字`, { exact: true });

test("永续技能可以每累计几次才做一次：一格数字，牌面跟着写", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page, 1);
  await page.getByLabel("加一个技能").selectOption("lasting");
  await sayThat(page, { who: "我", did: "放置影响力" });
  await addBlock(page, "获得资源或分数");
  await page.keyboard.press("Escape");
  const count = page.locator(".mk-every");
  await expect(count).toContainText("累计几次做一次");
  await count.getByRole("button", { name: /增加|加/ }).click();
  await expect(count).toContainText("做完从头数");
  await expect(text(page, 1)).toHaveAttribute(
    "data-text",
    /剩余游戏：每累计放置 2 个影响力后：获得/,
  );
  await page.waitForTimeout(500);
  await count.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("every.png") });
  // 换成对手建设，次数留着
  await sayThat(page, { who: "对手", did: "建设设施", what: "红色设施" });
  await expect(count).toContainText("几个对手合起来数");
  await expect(text(page, 1)).toHaveAttribute(
    "data-text",
    /对手每累计 2 次建设红色设施后：/,
  );
  await page.waitForTimeout(500);
  await expect(page.getByRole("button", { name: /^检查/ })).toHaveText(
    "检查 ✓",
  );
  await page.screenshot({ path: info.outputPath("every-rival.png") });
  expect(errors).toEqual([]);
});

test("牌面：标识紧跟各自的技能，干员特派印成标志", async ({ page }, info) => {
  await openMartin(page, 1);
  await page.getByLabel("加一个技能").selectOption("quick");
  await addBlock(page, "干员特派");
  await page.keyboard.press("Escape");
  await page.getByLabel("加一个技能").selectOption("lasting");
  await sayThat(page, { who: "我", did: "放置影响力" });
  await addBlock(page, "获得资源或分数");
  await page.keyboard.press("Escape");
  await expect(text(page, 1)).toHaveAttribute(
    "data-text",
    /快速行动：进行一次干员特派。/,
  );
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath("page.png") });
  await page.getByRole("button", { name: "编辑牌面" }).first().click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath("face.png") });
  // 预览里的大图，便于细看
  for (const [i, el] of (await page.locator("canvas").all()).entries()) {
    const url = await el.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
    await info.attach(`face-${i}.png`, {
      body: Buffer.from(url.split(",")[1], "base64"),
      contentType: "image/png",
    });
  }
});
