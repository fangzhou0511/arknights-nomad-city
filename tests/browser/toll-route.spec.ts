import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

test("采集路线按收款人上色，可改走同价航道把路费付给银行", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const game = room.game!;
    const [me, rival] = game.players;
    for (const site of Object.values(game.sites)) {
      site.slots.fill(null);
      site.publicRoad = false;
    }
    me.city = "A-01";
    rival.city = "C-03";
    game.sites["A-03"].resource = "rock";
    game.sites["A-03"].amount = 1;
    game.sites["A-03"].slots[0] = me.id;
    // The usual way, A-1 then A-2, pays the rival for A-1.
    game.sites["A-1"].slots[0] = rival.id;
    game.decision = {
      playerId: me.id,
      kind: "fixture",
      title: "受控采集准备",
      options: [
        {
          id: "begin",
          label: "开始采集",
          steps: [{ kind: "harvest", actor: me.id }],
        },
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "开始采集", exact: true }).click();
  await page.getByRole("button", { name: "确认选择" }).click();

  const panel = page.locator(".route-panel");
  await panel.locator(".route-target-list button", { hasText: "A-03" }).click();
  const rivalRoad = page.locator('.route-selected[data-road="A-1"]');
  await expect(rivalRoad).toBeVisible();
  await expect(rivalRoad).toHaveAttribute("style", /--route-color: #66a89d/);
  await expect(
    page.locator('.route-selected[data-road="A-2"]'),
  ).toHaveAttribute("style", /--route-color: #e9c46a/);
  await page.screenshot({
    path: `test-results/${info.project.name}-toll-route-rival.png`,
    animations: "disabled",
  });

  const other = panel.locator(".route-alternatives button", {
    hasText: "经 R-1 付银行",
  });
  await expect(other).toContainText("总路费 4");
  await other.click();
  await expect(page.locator('.route-selected[data-road="R-1"]')).toBeVisible();
  await expect(page.locator('.route-selected[data-road="A-1"]')).toHaveCount(0);
  await expect(
    panel.locator(".route-target-list .picked", { hasText: "A-03" }),
  ).toBeVisible();
  // The way back over the rival's road names them in their seat colour.
  await expect(panel.locator(".route-alternatives small")).toHaveText(
    "同样的路费，也可以换一条航道：",
  );
  const payee = panel.locator(".route-alternatives .named-player").first();
  await expect(payee).toBeVisible();
  await expect(payee).toHaveAttribute("style", /--seat-color: #66a89d/);
  await page.screenshot({
    path: `test-results/${info.project.name}-toll-route-bank.png`,
    animations: "disabled",
  });
});
