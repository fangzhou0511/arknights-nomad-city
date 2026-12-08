import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

test("岩蹄安保影响力用墨黑盾徽棋子，与黄色和第五位玩家的棋子分得开", async ({
  page,
}) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const sites = Object.entries(g.sites)
      .filter(([, s]) => s.slots.length >= 2)
      .slice(0, 3);
    // Seat the two players in the yellow and fifth (bronze) colours.
    const [yellow, fifth] = g.players;
    yellow.seat = 3;
    fifth.seat = 4;
    sites.forEach(([, s], i) => {
      s.slots = s.slots.map(() => null);
      s.slots[0] = (i % 2 ? fifth : yellow).id;
    });
    g.oripathy = {
      expert: true,
      entrepreneurs: [],
      security: sites.map(([sid]) => `${sid}:1`),
      contracts: [],
      awards: [],
      flows: [],
      lock: null,
      gavial: null,
      turn: 0,
      marketUnder: {},
    } as never;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();

  const security = page.locator('.piece-influence[data-variant="security"]');
  await expect(security).toHaveCount(3, { timeout: 20000 });
  // No seat of its own: neither the bronze fifth seat nor its ✚.
  await expect(security.first()).not.toHaveAttribute("data-seat", /.*/);
  await expect(security.locator(".piece-shield")).toHaveCount(3);
  await expect(security.locator("text")).toHaveCount(0);
  const top = (selector: string) =>
    page.locator(selector).first().locator("polygon").first();
  const securityTop = await top(
    '.piece-influence[data-variant="security"]',
  ).getAttribute("fill");
  const yellowTop = await top('.piece-influence[data-seat="3"]').getAttribute(
    "fill",
  );
  const fifthTop = await top('.piece-influence[data-seat="4"]').getAttribute(
    "fill",
  );
  expect(securityTop).not.toBe(yellowTop);
  expect(securityTop).not.toBe(fifthTop);
  // Dark: every channel of its lit top face stays well below the seat colours.
  const channels = securityTop!.match(/\d+/g)!.map(Number);
  expect(Math.max(...channels)).toBeLessThan(110);
  // The fifth player keeps their own piece and symbol.
  await expect(
    page.locator('.piece-influence[data-seat="4"] .piece-symbol').first(),
  ).toHaveText("✚");
});
