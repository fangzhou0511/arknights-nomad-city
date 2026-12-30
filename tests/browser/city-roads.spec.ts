import { test, expect, type Page } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";
import { RoomStore } from "../../apps/server/src/store.ts";

function read(id: string) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    return store.get(id)!.game!;
  } finally {
    store.close();
  }
}

/** A free move whose stop can be reached by two different roads. */
async function freeMove(page: Page) {
  let stop = "";
  let roads: string[] = [];
  const { id } = await fixture(page, "actions", 4, (g) => {
    const me = g.players[0];
    const taken = new Set(g.players.slice(1).map((p) => p.city));
    for (const from of g.board.nodes)
      for (const to of g.board.nodes) {
        if (stop || from.id === to.id || taken.has(from.id) || taken.has(to.id))
          continue;
        const both = g.board.roads.filter(
          (r) => r.nodes.includes(from.id) && r.nodes.includes(to.id),
        );
        if (both.length < 2) continue;
        me.city = from.id;
        stop = to.id;
        roads = both.map((r) => r.id);
      }
    g.decision = {
      playerId: me.id,
      kind: "city",
      title: "选择城市移动目标",
      private: false,
      options: roads.map((road) => ({
        id: `${road}:${stop}`,
        label: `${stop} · 免费`,
        target: stop,
        steps: [
          { kind: "relocate", actor: me.id, data: { road, to: stop } },
        ],
      })),
    };
    return g;
  });
  return { id, stop, roads };
}

test("同一停靠点有几条航道时先选航道，再确认移动", async ({ page }) => {
  const { id, stop, roads } = await freeMove(page);
  expect(roads.length).toBeGreaterThan(1);
  await page.locator(`.board-hit[data-site-id="${stop}"]`).click();
  const panel = page.locator(".route-panel");
  await expect(panel.getByRole("heading")).toHaveText(`前往 ${stop}`);
  const confirm = panel.getByRole("button", { name: /确认移动/ });
  await expect(confirm).toBeDisabled();
  const ways = panel
    .getByRole("group", { name: "选择经过的航道" })
    .getByRole("button");
  await expect(ways).toHaveCount(roads.length);
  await ways.nth(1).click();
  await expect(ways.nth(1)).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({
    path: test.info().outputPath("city-roads.png"),
    animations: "disabled",
  });
  await confirm.click();
  await expect.poll(() => read(id).players[0].city).toBe(stop);
});

test("几份收回奖励一次分好，确认后逐份结算", async ({ page }) => {
  const { id } = await fixture(page, "actions", 2, (g) => {
    const me = g.players[0].id;
    const more = { kind: "recall-reward", actor: me };
    g.queue = [more, more];
    g.decision = {
      playerId: me,
      kind: "recall",
      title: "锡人：选择收回一张弃牌的奖励",
      private: false,
      options: [
        {
          id: "cash",
          label: "获得 5 金券",
          steps: [{ kind: "gain", actor: me, data: { reward: { cash: 5 } } }],
        },
        {
          id: "shift",
          label: "移动一个影响力",
          steps: [{ kind: "shift", actor: me, data: { count: 1 } }],
        },
      ],
    } as never;
    return g;
  });
  const before = read(id).players[0].wallet.cash;
  const open = page.locator(".recall-rewards");
  await expect(open).toContainText("待分配 3 份");
  await open.getByRole("button", { name: "全部拿金券" }).click();
  await expect(page.locator(".recall-confirm")).toContainText("获得 15 金券");
  await page.screenshot({
    path: test.info().outputPath("recall-rewards.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: /确认分配/ }).click();
  await expect.poll(() => read(id).players[0].wallet.cash).toBe(before + 15);
});
