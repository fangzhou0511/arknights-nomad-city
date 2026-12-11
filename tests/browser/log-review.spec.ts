import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../../packages/rules/src/bot.ts";
import type { GameState } from "../../packages/rules/src/types.ts";
import {
  commandRows,
  snapshotRow,
  type HistoryRow,
} from "../../apps/server/src/history.ts";
import { fixture } from "./fixtures/table.ts";

/**
 * A finished game played out by bots in this room's seats, with the history
 * the server would have recorded; `keep` drops rows to fake a gap.
 */
async function finishedGame(
  page: Page,
  id: string,
  keep: (row: Omit<HistoryRow, "seq">, i: number) => boolean = () => true,
) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    let s = createGame(
      room.seats.map((v) => ({ id: v.id, name: v.name })),
      { seed: 21 },
    );
    const rows: Omit<HistoryRow, "seq">[] = [snapshotRow("start", s)];
    const states: GameState[] = [s];
    while (s.phase !== "finished") {
      const actor = s.players.find((p) => projectView(s, p.id).actions.length)!;
      const command = chooseBotCommand(projectView(s, actor.id))!;
      const next = applyCommand(s, actor.id, command);
      rows.push(...commandRows(s, next, actor.id, command));
      states.push(next);
      s = next;
    }
    store.record(id, rows.filter(keep));
    room.game = s;
    room.revision++;
    store.save(room);
    await page.reload();
    return { game: s, states, revision: room.revision };
  } finally {
    store.close();
  }
}
/**
 * Records every change badge or turn banner that appears from now on: a
 * review swaps the table, which is not a change to animate.
 */
async function watchJumps(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { jumps: string[] };
    w.jumps = [];
    const flashes = ".number-delta, .turn-announcement";
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof Element)
            for (const e of [node, ...node.querySelectorAll(flashes)])
              if (e.matches(flashes)) w.jumps.push(e.textContent ?? "");
    }).observe(document.body, { childList: true, subtree: true });
  });
}
const jumps = (page: Page) =>
  page.evaluate(() => (window as unknown as { jumps: string[] }).jumps);
const firstHolding = (states: GameState[], seq: number) =>
  states.find((s) => s.log.length >= seq)!;

test("对局结束后点日志任一条，回看当时的棋桌（含别家城市），只读且可前后翻、退出回到终局", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const { game, states, revision } = await finishedGame(page, id);
  const friend = game.players[1];
  await expect(page.locator(".final-summary")).toBeVisible({ timeout: 20000 });
  await watchJumps(page);

  await page.getByRole("button", { name: "拓荒日志", exact: true }).click();
  const journal = page.getByRole("dialog", { name: "拓荒日志" });
  await expect(journal.locator(".journal-review-hint")).toBeVisible();
  // The drawer starts at the latest entries; earlier ones are a click away.
  await journal.getByRole("button", { name: /显示更早的 \d+ 条记录/ }).click();
  // An entry from round 4, by the friend, that is public.
  const target = game.log.find(
    (e) => e.round === 4 && e.actor === friend.id && !e.visibility,
  )!;
  const entry = journal.locator(`.journal-entry[data-seq="${target.seq}"]`);
  await expect(entry).toHaveAttribute("role", "button");
  await entry.scrollIntoViewIfNeeded();
  await entry.click();
  // The journal floats beside the map and stays open, marking the entry
  // under review; it is closed here to look at the table.
  await expect(entry).toHaveAttribute("aria-pressed", "true");
  await journal.getByRole("button", { name: "关闭窗口", exact: true }).click();
  await expect(journal).toHaveCount(0);

  const bar = page.getByRole("region", { name: "复盘" });
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("第 4 回合");
  await expect(bar).toContainText(target.text);
  await expect(bar.locator(".review-loading")).toHaveCount(0, {
    timeout: 15000,
  });
  const then = firstHolding(states, target.seq);
  await expect(page.locator(".room-meta strong")).toContainText(
    `第 ${then.round} / 8 回合`,
  );
  // The finished game's results are gone; nothing can be played.
  await expect(page.locator(".final-summary")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "进行行动", exact: true }),
  ).toBeDisabled();
  // Stepping into the past is not reported as a change to this player.
  await expect(page.getByText("行动回响")).toHaveCount(0);
  // The friend's public resources and city, as they were.
  const theirs = then.players.find((p) => p.id === friend.id)!;
  const seat = page.getByRole("button", {
    name: `查看${friend.name}的城市与资源`,
    exact: true,
  });
  await expect(seat.locator('[data-resource="cash"]')).toHaveAttribute(
    "aria-label",
    `金券 ${theirs.wallet.cash}`,
  );
  await seat.click();
  // That city differs from its final one, so this is not the present table.
  expect(Object.keys(theirs.built).length).toBeLessThan(
    Object.keys(friend.built).length,
  );
  const city = page.locator(".city-window");
  await expect(city.locator(".city-grid .built")).toHaveCount(
    Object.keys(theirs.built).length,
  );
  await page.screenshot({
    path: `test-results/${info.project.name}-log-review-city.png`,
  });
  await page.keyboard.press("Escape");
  await page.screenshot({
    path: `test-results/${info.project.name}-log-review.png`,
  });

  // Step through the journal, as this player sees it.
  const visible = projectView(game, game.players[0].id).log;
  const at = visible.findIndex((e) => e.seq === target.seq);
  await bar.getByRole("button", { name: "下一条 ›" }).click();
  await expect(bar).toContainText(`第 ${at + 2}/`);
  await bar.getByRole("button", { name: "‹ 上一条" }).click();
  await bar.getByRole("button", { name: "‹ 上一条" }).click();
  await expect(bar).toContainText(`第 ${at}/`);
  // The journal marks the entry on the table, even an early one.
  await bar.getByRole("button", { name: "拓荒日志" }).click();
  await expect(journal.getByRole("button", { name: /显示更早的/ })).toHaveCount(
    0,
  );
  await expect(
    journal.locator('.journal-entry[aria-pressed="true"]'),
  ).toHaveAttribute("data-seq", String(visible[at - 1].seq));
  await page.keyboard.press("Escape");

  // Back to the finished game; the room never changed.
  await bar.getByRole("button", { name: "退出复盘" }).click();
  await expect(bar).toHaveCount(0);
  await expect(page.locator(".final-summary")).toBeVisible();
  await expect(page.locator(".room-meta strong")).toContainText(
    "第 8 / 8 回合",
  );
  await expect(page.locator(".room-toolbar")).toHaveAttribute(
    "data-revision",
    String(revision),
  );
  // Nothing flashed as a change on the way in, through or out.
  expect(await jumps(page)).toEqual([]);
});

test("操作记录缺失时明确显示无法重建，不把终局棋桌当作当时的状态", async ({
  page,
}) => {
  const { id } = await fixture(page, "actions", 2);
  // Keep only the start: no command can be replayed.
  const { game } = await finishedGame(page, id, (r) => r.kind === "start");
  await expect(page.locator(".final-summary")).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "拓荒日志", exact: true }).click();
  const target = game.log.find((e) => e.round === 3 && !e.visibility)!;
  await page.getByRole("button", { name: /显示更早的 \d+ 条记录/ }).click();
  const entry = page.locator(`.journal-entry[data-seq="${target.seq}"]`);
  await entry.scrollIntoViewIfNeeded();
  await entry.click();
  const missing = page.getByRole("alert").filter({ hasText: "无法重建" });
  await expect(missing).toBeVisible({ timeout: 15000 });
  await expect(missing).toContainText("不能用现在的棋桌代替");
  // The present table is covered, not offered as that moment.
  const box = (await page.locator(".review-missing").boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.width).toBeGreaterThanOrEqual(view.width - 1);
  expect(box.height).toBeGreaterThanOrEqual(view.height - 1);
  await missing.getByRole("button", { name: "退出复盘" }).click();
  await expect(page.locator(".review-missing")).toHaveCount(0);
  await expect(page.locator(".final-summary")).toBeVisible();
});

test("对局进行中日志不能点开复盘", async ({ page }) => {
  await fixture(page, "actions", 2);
  await page.getByRole("button", { name: "拓荒日志", exact: true }).click();
  const journal = page.getByRole("dialog", { name: "拓荒日志" });
  await expect(journal.locator(".journal-entry").first()).toBeVisible({
    timeout: 20000,
  });
  await expect(journal.locator(".journal-entry[role=button]")).toHaveCount(0);
  await expect(journal.locator(".journal-review-hint")).toHaveCount(0);
});
