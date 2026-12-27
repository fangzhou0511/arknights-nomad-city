import { test, expect, type Page } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";
import { ROLE_BY_ID } from "../../packages/rules/src/data.ts";

// A restored connection can precede the lazy-loaded board. Negative assertions
// are meaningful only once the local hand and controls have mounted.
async function waitForTable(page: Page) {
  await expect(page.locator(".table-area .fan-hand")).toBeAttached({
    timeout: 20000,
  });
}

test("主要行动后仍可发动角色时不催结束，自己的盖牌可预览，别人的保持隐藏", async ({
  page,
}, info) => {
  await fixture(page, "actions", 4, (g) => {
    g.active = 0;
    g.mainDone = true;
    g.players[0].selected = "texas";
    g.players[0].revealed = false;
    g.players[1].selected = "liskarm";
    g.players[1].revealed = false;
    return g;
  });
  await waitForTable(page);
  await expect(page.locator(".turn-guide, [data-end-only]")).toHaveCount(0);
  const badge = page.getByRole("button", { name: "查看本回合盖放的角色" });
  const tip = page.locator(".covered-role-tip");
  await expect(badge).toContainText("德克萨斯");
  if (!info.project.use.hasTouch) {
    await expect(page.locator(".role-ability-link").first()).toBeVisible();
    await page
      .locator(".game-sidebar .player-row")
      .nth(1)
      .locator(".covered-back")
      .hover();
    await expect(tip).toHaveCount(0);
    await badge.hover();
    await expect(tip).toContainText(ROLE_BY_ID.texas.strategy);
    await expect(tip).toContainText(ROLE_BY_ID.texas.tactic);
    await expect(tip.locator("img")).toHaveAttribute("alt", "德克萨斯");
    await expect(tip.locator("img")).toHaveJSProperty("complete", true);
    await expect(tip).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({
      path: info.outputPath("covered-preview.png"),
      animations: "disabled",
    });
    await page.mouse.move(4, 4);
    await expect(tip).toHaveCount(0);
    await page.keyboard.press("Tab");
    await badge.focus();
    await expect(tip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tip).toHaveCount(0);
  }
  await badge.click();
  await expect(page.locator("dialog[open]").last()).toContainText("德克萨斯");
  await expect(tip).toHaveCount(0);
});

test("仅剩结束本轮行动才给出一键提示，点击交棒后不再显示", async ({
  page,
}, info) => {
  await fixture(page, "actions", 4, (g) => {
    g.active = 0;
    g.mainDone = true;
    g.roleBlocked = true;
    g.patterns = [];
    return g;
  });
  await waitForTable(page);
  const end = page.getByRole("button", { name: "结束本轮行动", exact: true });
  await expect(end).toBeVisible();
  await expect(end).toBeInViewport({ ratio: 0.98 });
  if (info.project.use.hasTouch) {
    await expect(end).toHaveAttribute("data-end-only", "true");
  } else {
    await expect(page.locator(".turn-guide-note")).toContainText(
      "本轮行动已完成",
    );
    await expect(page.locator(".turn-guide img")).toBeVisible();
    await expect(end).toHaveCSS("white-space", "nowrap");
    expect(
      await end.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    const area = await page.locator(".turn-guide").boundingBox();
    for (const selector of [
      ".board-stage",
      ".game-sidebar",
      ".room-chat",
      ".region-influence.is-docked",
      ".region-influence-toggle",
    ]) {
      const box = await page
        .locator(selector)
        .first()
        .boundingBox({ timeout: 500 })
        .catch(() => null);
      if (!box) continue;
      expect(
        area!.x >= box.x + box.width - 1 ||
          area!.x + area!.width <= box.x + 1 ||
          area!.y >= box.y + box.height - 1 ||
          area!.y + area!.height <= box.y + 1,
        selector,
      ).toBe(true);
    }
  }
  await page.screenshot({
    path: info.outputPath("end-guide.png"),
    animations: "disabled",
  });
  await end.click();
  await expect(end).toHaveCount(0);
  await expect(page.locator(".turn-guide, [data-end-only]")).toHaveCount(0);
  await expect(page.locator("dialog.action-window[open]")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
  await waitForTable(page);
  await expect(end).toHaveCount(0);
});
