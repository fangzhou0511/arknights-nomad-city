import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";
import type { GameState } from "../../packages/rules/src/types.ts";

test("蒂亚戈收尾的基金投资进入专属窗口，结束后回到收尾窗口", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const game = room.game!;
    const me = game.players[0];
    game.oripathy = {
      expert: true,
      entrepreneurs: ["thiago"],
      security: [],
      contracts: [],
      awards: [],
      flows: [],
      lock: null,
      gavial: null,
      turn: 0,
      marketUnder: {},
    } as unknown as GameState["oripathy"];
    me.wallet.cash = 30;
    me.oripathy = {
      entrepreneur: "thiago",
      markers: 4,
      gangSlots: [],
      // Round 3 side A: dearer investment, more reputation, a second die.
      dilemmas: [{ round: 3, side: "A", used: false, marker: true }],
      awards: [],
      blueprint: [],
    };
    // This seed rolls a 2 and a 5.
    game.randomState = 2720;
    game.decision = {
      playerId: me.id,
      kind: "fixture",
      title: "进入收尾",
      options: [
        {
          id: "cleanup",
          label: "进入企业家收尾",
          steps: [{ kind: "o:entrepreneur-cleanup", actor: me.id, data: {} }],
        },
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const confirm = page.getByRole("button", { name: /确认选择/ });
  await page.getByRole("button", { name: "进入企业家收尾" }).click();
  await confirm.click();

  await page.getByRole("button", { name: "执行一次基金投资" }).click();
  await confirm.click();
  const desk = page.locator(".investment-desk");
  await expect(desk).toBeVisible();
  await expect(page.locator(".investment-window")).toContainText("基金投资");
  await expect(desk.locator(".investment-head h3")).toHaveText("支付费用");
  await desk.locator(".investment-option").first().click();
  await confirm.click();

  await expect(desk.locator(".investment-head h3")).toHaveText("掷骰 · 声望");
  await expect(desk.locator(".investment-dice")).toHaveAttribute(
    "aria-label",
    "掷出 2、5",
  );
  await expect(desk.locator(".investment-table .is-rolled")).toHaveCount(2);
  await page.waitForTimeout(700);
  await page.screenshot({
    path: `test-results/${info.project.name}-investment-roll.png`,
  });
  await desk.getByRole("button", { name: "获得 1 声望" }).click();
  await confirm.click();

  await expect(desk.locator(".investment-head h3")).toHaveText("发动点数");
  await expect(desk.locator(".investment-reputation b")).toHaveText("5");
  await expect(desk.locator(".investment-option")).toHaveCount(2);
  await desk.getByRole("button", { name: /点数 2/ }).click();
  await page.waitForTimeout(700);
  await page.screenshot({
    path: `test-results/${info.project.name}-investment-choose.png`,
  });
  await confirm.click();

  await expect(desk.locator(".investment-head h3")).toHaveText("追加骰子");
  await expect(desk.locator(".investment-die.is-spent")).toHaveCount(1);
  await expect(
    desk.getByRole("button", { name: /支付 2 声望，发动点数 5/ }),
  ).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({
    path: `test-results/${info.project.name}-investment-extra.png`,
  });
  await desk.getByRole("button", { name: "结束本次投资" }).click();
  await confirm.click();

  await expect(page.locator(".investment-desk")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "完成企业家收尾" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "执行一次基金投资" }),
  ).toHaveCount(0);
});
