import { test, expect, type Page } from "./fixtures/test.ts";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const decision = (page: Page) =>
  page.locator("dialog[open].interaction-window");

async function workshop(page: Page) {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
}

async function startChapter(page: Page) {
  await page.getByRole("button", { name: /战役档案/ }).click();
  await page.getByLabel("新玩家名").fill("测试档案");
  await button(page, "新建档案").click();
  await expect(page.getByText(/序章 · 雾港支线 · 已解锁/)).toBeVisible();
  await expect(page.getByText(/终章决战 · 未解锁/)).toBeVisible();
  await button(page, "开始本章").click();
  await expect(decision(page)).toContainText("选择初始合作企业");
  await expect(page.locator(".campaign-bar")).toContainText("已保存");
}

async function createCampaign(page: Page) {
  await workshop(page);
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await button(page, "从玩法向导开始").click();
  const wizard = page.locator(".mk-project-wizard");
  await wizard.getByRole("button", { name: "战役", exact: true }).click();
  await wizard.getByLabel("玩法名称").fill("雾港支线");
  await button(page, "生成预览").click();
  await button(page, "应用并编辑").click();
  await expect(page.locator(".mk-name")).toContainText("已保存");
  if (!(await button(page, "放进工坊").isVisible())) {
    await button(page, "☰ 目录").click();
    await button(page, "工具").click();
  }
  await button(page, "放进工坊").click();
  await expect(page.locator(".mk-desk header")).toContainText("已放进工坊");
  await workshop(page);
  await startChapter(page);
}

test("向导创建战役后可从两个入口返回档案，重载续局保留已选企业", async ({
  page,
}, info) => {
  await createCampaign(page);
  // A two-player draft offers four companies and asks the player to pick two.
  const offers = decision(page).locator(".enterprise-offer-select");
  await expect(offers).toHaveCount(4);
  const company = await offers.first().getAttribute("aria-label");
  if (!company) throw Error("缺少初始企业名");
  await offers.first().click();
  await page.getByRole("button", { name: /确认选择/ }).click();
  const table = page.locator(".campaign-table");
  await expect(table).toContainText(company + " 1 级");
  await expect(table.locator(".campaign-bar")).toContainText("已保存");
  if (await decision(page).isVisible())
    await decision(page).getByRole("button", { name: "关闭弹窗" }).click();
  await expect(decision(page)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("campaign-table.png") });
  await button(page, "返回档案").click();
  await expect(button(page, "继续对局")).toBeVisible();

  await workshop(page);
  await page.getByRole("button", { name: /战役档案/ }).click();
  await button(page, "查看档案").click();
  await button(page, "继续对局").click();
  await expect(table.locator(".campaign-bar")).toContainText("序章 · 雾港支线");
  await expect(table).toContainText(company + " 1 级");
  await expect(offers).toHaveCount(3);
  await expect(offers.filter({ hasText: company })).toHaveCount(0);
  await decision(page).getByRole("button", { name: "关闭弹窗" }).click();
  await button(page, "返回战役档案").click();
  await expect(button(page, "继续对局")).toBeVisible();
});

test.describe("横屏触摸战役", () => {
  test.use({ hasTouch: true, viewport: { width: 640, height: 360 } });
  test("资源、计分和返回档案均可直接点按", async ({ page }, info) => {
    await createCampaign(page);
    await decision(page)
      .getByRole("button", { name: /看棋桌|关闭弹窗/ })
      .first()
      .tap();
    await expect(decision(page)).toHaveCount(0);
    for (const [width, height] of [
      [915, 412],
      [640, 360],
    ]) {
      await page.setViewportSize({ width, height });
      const resources = page.locator(".phone-resource-hud [data-resource]");
      await expect(resources).toHaveCount(6);
      await expect
        .poll(() =>
          resources.evaluateAll((cells) =>
            cells
              .filter((cell) => {
                const { x, y, width, height } = cell.getBoundingClientRect();
                const hit = document.elementFromPoint(
                  x + width / 2,
                  y + height / 2,
                );
                return !cell.contains(hit);
              })
              .map((cell) => cell.getAttribute("data-resource")),
          ),
        )
        .toEqual([]);
      await page.screenshot({
        path: info.outputPath("campaign-" + width + ".png"),
      });
    }
    await button(page, "查看资源、玩家与城市").tap();
    await expect(page.locator(".game-sidebar")).toBeVisible();
    await button(page, "关闭配件盘").tap();
    await button(page, "回合与终局计分 ▾").tap();
    const score = page.getByRole("dialog", { name: "回合与终局计分" });
    await expect(score.locator(".round-track .current")).toHaveText("1");
    await button(page, "关闭计分说明").tap();
    await button(page, "返回档案").tap();
    await expect(button(page, "继续对局")).toBeVisible();
  });
});
