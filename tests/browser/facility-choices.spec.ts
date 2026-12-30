import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";
import { applyCommand } from "../../packages/rules/src/engine.ts";
import { FACILITY_BY_ID } from "../../packages/rules/src/data.ts";

test("流形乙把设施放到牌堆底时按牌面挑选：同名设施合成一张标出张数，完成整理在牌下", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  let market: string[] = [];
  try {
    const room = store.get(id)!;
    let g = room.game!;
    const me = g.players[0].id;
    g.oripathy = {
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
    } as never;
    // Two copies of the first facility, as the supply can hold.
    g.market = [...g.market, `${g.market[0].split("@")[0]}@copy`];
    market = g.market;
    g.decision = {
      playerId: me,
      kind: "fixture",
      title: "规则场景",
      options: [
        {
          id: "run",
          label: "执行",
          steps: [{ kind: "o:market-bottom", actor: me, data: { count: 2 } }],
        },
      ],
    };
    g = applyCommand(g, me, { type: "choose", optionId: "run" });
    room.game = g;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const composer = page.locator(".composer-body");
  await expect(page.locator(
      "dialog.interaction-window .modal-heading h2, .decision-title",
    )).toHaveText(
    "流形乙：将不同名称的设施放到牌堆底",
    { timeout: 20000 },
  );
  const cards = [...new Set(market.map((v) => v.split("@")[0]))];
  const tiles = composer.locator(".facility-choice");
  await expect(tiles).toHaveCount(cards.length);
  await expect(tiles.locator("img").first()).toBeVisible();
  const copied = FACILITY_BY_ID[market[0].split("@")[0]].name;
  const doubled = composer.getByRole("button", {
    name: new RegExp(`选择设施 (.色)?${copied}（供应中有 [0-9]+ 张）`),
  });
  await expect(doubled).toBeVisible();
  await expect(doubled.locator(".facility-copies")).toHaveText(/×\d/);
  // Finishing is a plain option below the cards.
  const finish = composer.getByRole("button", { name: "完成整理" });
  expect((await finish.boundingBox())!.y).toBeGreaterThan(
    (await tiles.last().boundingBox())!.y,
  );
  await doubled.click();
  await expect(doubled).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".commit-tray strong")).toHaveText(copied);
  await expect(doubled.locator("img")).toHaveAttribute("src", /cards/);
  await page.screenshot({
    path: info.outputPath("facility-choices.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: /确认选择/ }).click();
  // The next round leaves out every copy of the facility already moved.
  await expect(
    composer.getByRole("button", { name: new RegExp(`选择设施 ${copied}`) }),
  ).toHaveCount(0);
  // Every colour of that name goes too: the rule asks for different names.
  await expect(tiles).toHaveCount(
    cards.filter((c) => FACILITY_BY_ID[c].name !== copied).length,
  );
});
