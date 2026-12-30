import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand } from "../../packages/rules/src/engine.ts";
import { fixture } from "./fixtures/table.ts";

test("物流中枢的延伸枢纽像建设一样选择：左侧三色枢纽，右侧城市格，免费建设无需付款", async ({
  page,
}, info) => {
  const { id } = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  let me = "";
  try {
    const room = store.get(id)!;
    const game = room.game!;
    me = game.players[0].id;
    game.decision = {
      playerId: me,
      kind: "fixture",
      title: "受控场景准备",
      options: [
        {
          id: "extend",
          label: "物流中枢",
          steps: [{ kind: "extend", actor: me, data: {} }],
        },
      ],
    };
    room.game = applyCommand(game, me, { type: "choose", optionId: "extend" });
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const picker = page.locator(".extension-picker");
  await expect(picker).toBeVisible({ timeout: 20000 });
  await expect(page.locator(
      "dialog.interaction-window .modal-heading h2, .decision-title",
    )).toContainText("延伸枢纽");
  const hubs = picker.locator(".build-card");
  await expect(hubs).toHaveCount(3);
  await expect(
    picker.getByRole("button", { name: "选择红色延伸枢纽" }),
  ).toBeVisible();
  // No payment step: the terms say it is free and costs a point.
  await expect(picker.locator(".payment-options")).toHaveCount(0);
  await expect(picker.locator(".extension-terms")).toContainText("免费建设");
  await expect(picker.locator(".extension-terms")).toContainText("失去 1 分");

  // Cells stay closed until a hub is chosen; the core's cell is never open.
  const grid = picker.getByLabel("选择延伸枢纽的城市格");
  await expect(grid.locator("button:enabled")).toHaveCount(0);
  await picker.getByRole("button", { name: "选择黄色延伸枢纽" }).click();
  await expect(grid.locator("button:enabled").first()).toBeVisible();
  await expect(
    grid.getByRole("button", { name: /城市 8，已有/ }),
  ).toBeDisabled();

  // Hubs on the left, the city on the right.
  const cards = (await picker.locator(".build-cards").boundingBox())!;
  const city = (await grid.boundingBox())!;
  expect(cards.x + cards.width).toBeLessThanOrEqual(city.x + 1);

  await grid.getByRole("button", { name: "城市 11，空地" }).click();
  await expect(
    grid.getByRole("button", { name: "城市 11，空地" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".commit-tray strong")).toContainText(
    "黄色延伸枢纽 → 城市 11",
  );
  await page.screenshot({
    path: `test-results/${info.project.name}-extension-picker.png`,
  });
  await page.getByRole("button", { name: "确认选择 →" }).click();
  await expect(picker).toHaveCount(0, { timeout: 10000 });

  const check = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const game = check.get(id)!.game!;
    const player = game.players.find((p) => p.id === me)!;
    expect(player.built["10"].cardId).toBe("extension-yellow");
    expect(game.extensions).not.toContain("extension-yellow");
  } finally {
    check.close();
  }
});
