import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

/** Martin for this seat, Agnes for the friend, with a few dilemmas taken. */
async function seedExperts(page: Page, id: string) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    g.oripathy = {
      expert: true,
      entrepreneurs: [],
      security: [],
      contracts: [],
      awards: [],
      flows: [],
      lock: null,
      gavial: null,
      turn: 0,
      marketUnder: {},
    };
    g.round = 6;
    const base = { awards: [], blueprint: [], gangSlots: [] };
    g.players[0].oripathy = {
      ...base,
      entrepreneur: "martin",
      markers: 0,
      dilemmas: [
        { round: 1, side: "A", marker: true, used: false },
        { round: 3, side: "A", marker: false, used: false },
        { round: 5, side: "A", marker: true, used: true },
      ],
    };
    g.players[1].oripathy = {
      ...base,
      entrepreneur: "agnes",
      markers: 3,
      dilemmas: [
        { round: 1, side: "A", marker: true, used: true },
        { round: 3, side: "B", marker: true, used: false },
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
}

test("侧栏抉择小标可点：悬停稍变色，弹出抉择牌，标明主要/快速行动，可关闭或移出自动关闭", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  await seedExperts(page, id);
  const rows = page.locator(".game-sidebar .player-row");
  const chips = (row: number) => rows.nth(row).locator(".dilemma-chip");
  await expect(chips(0)).toHaveCount(3, { timeout: 20000 });
  const ready = chips(0).nth(0);
  // A slight change on hover says the tag can be clicked.
  await expect(ready).toHaveCSS("cursor", "pointer");
  const before = await ready.evaluate((el) => getComputedStyle(el).filter);
  await ready.hover();
  await expect
    .poll(() => ready.evaluate((el) => getComputedStyle(el).filter))
    .not.toBe(before);

  const popover = page.getByRole("dialog", {
    name: "马丁·费舍尔 · 第 1 回合 A 方案",
  });
  await ready.click();
  await expect(popover).toBeVisible();
  // The tag opens the card, not the seat's city.
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(popover.locator("img")).toHaveAttribute("alt", /第 1 回合 A/);
  await expect(popover).toContainText("解锁探索与图纸互换");
  await expect(popover).toContainText("本回合可使用");
  const use = popover.getByRole("button", { name: /点击使用/ });
  await expect(use).toContainText("马丁 · 技术与拓荒");
  await expect(use).toContainText("主要行动 · 用掉你本轮的主要行动");
  await page.screenshot({
    path: `test-results/${info.project.name}-dilemma-popover.png`,
  });

  // The corner closes it.
  await popover.getByRole("button", { name: "关闭抉择牌" }).click();
  await expect(popover).toBeHidden();

  // Leaving it with the pointer closes it too.
  await ready.click();
  await expect(popover).toBeVisible();
  const box = (await popover.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 60, {
    steps: 4,
  });
  await expect(popover).toBeHidden();

  // A lasting effect and another player's card: nothing to press.
  await chips(0).nth(1).click();
  const passive = page.getByRole("dialog", { name: /第 3 回合 A 方案/ });
  await expect(passive).toContainText("持续效果，一直生效");
  await expect(passive.getByRole("button", { name: /点击使用/ })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(passive).toBeHidden();
  await chips(1).nth(1).click();
  const friend = page.getByRole("dialog", {
    name: "艾格尼丝·史密斯 · 第 3 回合 B 方案",
  });
  await expect(friend).toContainText("只能查看");
  await expect(friend.getByRole("button", { name: /点击使用/ })).toHaveCount(0);
  await friend.getByRole("button", { name: "关闭抉择牌" }).click();

  // Using it picks the skill in the action window, to confirm there.
  await ready.click();
  await popover.getByRole("button", { name: /点击使用/ }).click();
  await expect(popover).toBeHidden();
  await expect(
    page.locator('.action-button[data-action-kind="expert"]'),
  ).toHaveAttribute("aria-pressed", "true");
});
