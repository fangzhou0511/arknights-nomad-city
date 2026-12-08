import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { projectView } from "../../packages/rules/src/engine.ts";
import { fixture } from "./fixtures/table.ts";

/** This seat holds 复合动力系统 with too little 源石 for an ordinary move. */
async function seedComposite(page: Page, id: string) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const me = g.players[0];
    me.claims = [{ patternId: "composite", cooldown: 0, uses: -1 }];
    me.wallet = { ...me.wallet, ore: 1, rock: 2, iron: 2 };
    room.revision++;
    store.save(room);
    return projectView(g, me.id).compositeMove!.destinations[0];
  } finally {
    store.close();
  }
}

test("复合动力系统可在地图地点直接发动：标出卡名、选择支付组合后免费移动城市", async ({
  page,
}) => {
  const { id } = await fixture(page, "actions", 2);
  const to = await seedComposite(page, id);
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
  const site = page.locator(`[data-site-id="${to.target}"]`);
  await expect(site).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(2600);
  await site.click();

  const menu = page.getByRole("dialog", { name: `${to.target} 可执行的行动` });
  await expect(menu).toBeVisible();
  // Only the card can move the city here: 1 源石 is short of an ordinary move.
  await expect(menu.getByRole("button", { name: /^移动城市/ })).toHaveCount(0);
  const card = menu.locator(".composite-action");
  await expect(card.locator(".site-action-source")).toHaveText("复合动力系统");
  await expect(card).toContainText("免费移动城市");
  await expect(card).toHaveAttribute("aria-expanded", "false");
  await card.click();
  const payments = menu.getByRole("group", { name: "复合动力系统的支付方式" });
  await expect(payments.getByRole("button")).toHaveText([
    /1 源石、1 源岩、2 异铁/,
    /1 源石、2 源岩、1 异铁/,
  ]);
  await expect(payments.getByRole("button").first()).toContainText(
    "付后剩 0 源石、1 源岩、0 异铁",
  );
  await page.screenshot({
    path: test.info().outputPath("composite-menu.png"),
    animations: "disabled",
  });
  await payments.getByRole("button").first().click();

  // Paid with the chosen mix and moved, without stopping at either choice.
  const store = () => new RoomStore(process.env.E2E_DATABASE_PATH!);
  await expect
    .poll(
      () => {
        const db = store();
        try {
          const g = db.get(id)!.game!;
          return [g.players[0].city, g.players[0].wallet.ore];
        } finally {
          db.close();
        }
      },
      { timeout: 15000 },
    )
    .toEqual([to.target, 0]);
  const db = store();
  try {
    const g = db.get(id)!.game!;
    expect(g.players[0].wallet).toMatchObject({ rock: 1, iron: 0 });
    expect(g.decision?.kind).not.toBe("composite-payment");
    expect(g.decision?.kind).not.toBe("city");
  } finally {
    db.close();
  }
});
