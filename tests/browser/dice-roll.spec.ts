import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand } from "../../packages/rules/src/engine.ts";
import type { GameState } from "../../packages/rules/src/types.ts";
import { fixture } from "./fixtures/table.ts";

/** A decision whose one option rolls 刻俄柏's die for the first seat. */
function rollReady(game: GameState) {
  const actor = game.players[0].id;
  game.decision = {
    playerId: actor,
    kind: "fixture",
    title: "受控掷骰准备",
    options: [
      {
        id: "roll",
        label: "刻俄柏掷骰",
        steps: [{ kind: "o:ceobe-roll", actor, data: {} }],
      },
    ],
  };
}

test("刻俄柏掷骰后弹窗告知点数，角色牌窗口高亮掷出的一档", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const game = room.game!;
    game.oripathy = {
      expert: false,
      entrepreneurs: [],
      security: [],
      contracts: [],
      awards: [],
      flows: [],
      lock: null,
      gavial: null,
      turn: 0,
      marketUnder: {},
    } as unknown as GameState["oripathy"];
    game.players[0].played = [{ role: "o-ceobe", mode: "tactic" }];
    // A seed that rolls 3, so the roll only adds 2 至纯源石.
    for (let seed = 1; ; seed++) {
      game.randomState = seed;
      rollReady(game);
      const after = applyCommand(structuredClone(game), game.players[0].id, {
        type: "choose",
        optionId: "roll",
      });
      if (after.log.some((e) => e.text === "刻俄柏掷出 3")) break;
    }
    rollReady(game);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "刻俄柏掷骰", exact: true }).click();
  await page.getByRole("button", { name: "确认选择" }).click();

  const notice = page.getByRole("dialog", { name: "掷骰结果" });
  await expect(notice).toBeVisible();
  await expect(notice.locator("h3")).toContainText("掷出 3 点");
  await expect(notice.locator(".dice-band.is-rolled")).toHaveText(
    "3–4 获得 2 至纯源石",
  );
  await expect(notice.locator(".dice-band:not(.is-rolled)")).toHaveCount(2);
  await page.screenshot({
    path: `test-results/${info.project.name}-dice-notice.png`,
    animations: "disabled",
  });
  await notice.getByRole("button", { name: "知道了" }).click();
  await expect(notice).toHaveCount(0);

  // Anyone opening the seat's role cards later sees what was rolled.
  await page
    .getByRole("button", { name: /本回合的角色牌/ })
    .first()
    .click();
  const card = page.locator(".role-popover-card");
  await expect(card.locator(".dice-rolled-badge")).toContainText("掷出 3");
  await expect(card.locator(".dice-band.is-rolled")).toHaveText(
    "3–4 获得 2 至纯源石",
  );
  await page.screenshot({
    path: `test-results/${info.project.name}-dice-role-card.png`,
    animations: "disabled",
  });

  // A reload shows the roll on the card but does not pop the window again.
  await page.reload();
  await expect(page.locator(".room-toolbar")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "掷骰结果" })).toHaveCount(0);
});
