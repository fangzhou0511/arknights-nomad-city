import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand, createGame } from "../../packages/rules/src/engine.ts";
import { fixture } from "./fixtures/table.ts";

test("马丁核心指挥塔：像建设面板一样点城市空格，不付资源，确认后放置", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const { id } = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  let me = "";
  let occupied: string[] = [];
  try {
    const room = store.get(id)!;
    let game = createGame(room.seats, {
      oripathy: true,
      expert: true,
      seed: 42,
    });
    while (game.phase !== "actions")
      game = applyCommand(game, game.decision!.playerId, {
        type: "choose",
        optionId: game.decision!.options[0].id,
      });
    me = room.seats[0].id;
    game.players.find((p) => p.id === me)!.oripathy!.entrepreneur = "martin";
    game.queue = [];
    game.decision = {
      playerId: me,
      kind: "fixture",
      title: "受控核心塔准备",
      options: [
        {
          id: "go",
          label: "开始",
          steps: [{ kind: "o:core", actor: me }],
        },
      ],
    };
    room.game = applyCommand(game, me, { type: "choose", optionId: "go" });
    occupied = Object.keys(room.game.players.find((p) => p.id === me)!.built);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const modal = page.locator("dialog.interaction-window");
  await expect(modal).toBeVisible();
  await expect(page.locator(
      "dialog.interaction-window .modal-heading h2, .decision-title",
    )).toHaveText(
    "选择额外核心指挥塔的位置",
  );
  await expect(modal.locator(".interaction-hint")).toContainText(
    "技能放置不用付资源",
  );
  // The tower is the only card: no facility, no payment to choose.
  await expect(
    modal.locator(".core-picker .build-card > button:first-child"),
  ).toContainText("核心指挥塔");
  await expect(modal.getByText("付款方式")).toHaveCount(0);
  await expect(modal.locator(".extension-terms")).toContainText(
    "免费，不需要资源",
  );
  const grid = modal.getByLabel("选择核心指挥塔的城市格");
  await expect(grid.getByRole("button")).toHaveCount(12);
  // Built cells stay visible but cannot take the tower.
  expect(occupied.length).toBeGreaterThan(0);
  for (const cell of occupied)
    await expect(grid.getByRole("button").nth(Number(cell))).toBeDisabled();
  const free = [...Array(12).keys()].find((i) => !occupied.includes(`${i}`))!;
  const confirm = modal.getByRole("button", {
    name: "确认选择 →",
    exact: true,
  });
  await expect(confirm).toBeDisabled();
  const cell = grid.getByRole("button", {
    name: `城市 ${free + 1}，空地`,
  });
  await cell.click();
  await expect(cell).toHaveAttribute("aria-pressed", "true");
  await expect(cell.locator("img")).toBeVisible();
  await expect(modal.locator(".commit-tray strong")).toHaveText(
    `城市 ${free + 1}`,
  );
  await modal.screenshot({
    path: `test-results/${info.project.name}-martin-core.png`,
  });
  await confirm.click();
  await expect(modal).toBeHidden();
  const check = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const game = check.get(id)!.game!;
    expect(game.players.find((p) => p.id === me)!.built[free]).toEqual({
      cardId: "core",
      used: false,
    });
  } finally {
    check.close();
  }
});
