import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand, projectView } from "../../packages/rules/src/engine.ts";
import type { GameState } from "../../packages/rules/src/types.ts";
import { fixture } from "./fixtures/table.ts";

/** Plays on with simple choices until the given round begins. */
function playTo(game: GameState, round: number) {
  for (let i = 0; i < 3000 && game.round < round; i++) {
    const parallel = game.parallel;
    const actor = parallel
      ? parallel.order.find((id) => !parallel.players[id].ready)!
      : (game.decision?.playerId ?? game.players[game.active].id);
    const actions = projectView(game, actor).actions;
    const action =
      game.decision || parallel
        ? (actions.find((a) => a.id === "done") ?? actions[0])
        : (actions.find(
            (a) => a.command.type === "role" && a.command.mode === "strategy",
          ) ??
          actions.find((a) => a.id === "build") ??
          actions.find((a) => a.id === "deploy") ??
          actions.find((a) => a.id === "end") ??
          actions[0]);
    game = applyCommand(game, actor, action.command);
  }
  return game;
}

test("回合结束弹出小结，日志按行动轮分段并标出剩余资源", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  // The room is first seen in round 1, so only later rounds are summarised.
  await expect(page.locator(".room-toolbar")).toBeVisible();
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.game = playTo(room.game!, 2);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  // Saving makes the server send the room again: the open table sees the
  // round end live, as if the last player had just finished it.
  const summary = page.getByRole("dialog", { name: "第 1 回合小结" });
  await expect(summary).toHaveCount(0);
  await page.getByRole("button", { name: "存档", exact: true }).click();
  const saves = page.getByRole("dialog", { name: "存档" });
  await saves.getByRole("button", { name: "保存", exact: true }).click();
  await expect(saves.locator(".save-slot:not(.is-empty)")).toHaveCount(1);
  // The round's resource receipt comes first; the summary follows it.
  const receipt = page.locator(".receipt-window");
  await expect(receipt).toBeVisible();
  await expect(summary).toHaveCount(0);
  await page.getByRole("button", { name: "继续拓荒" }).click();
  await expect(summary).toBeVisible();
  await expect(summary.locator(".round-summary-net tbody tr")).toHaveCount(2);
  await expect(summary.locator(".round-summary-net")).not.toContainText(
    "无变化",
  );
  await expect(summary.locator(".round-summary-builds li")).not.toContainText([
    "建设 · 购买并放置设施",
  ]);
  await expect(summary).toContainText("第 1 行动轮");
  await expect(summary).toContainText("第 2 行动轮");
  await expect(summary.locator(".journal-player").first()).toHaveCSS(
    "color",
    /rgb/,
  );
  await page.screenshot({
    path: `test-results/${info.project.name}-round-summary.png`,
    animations: "disabled",
  });
  await summary.getByRole("button", { name: "关闭" }).first().click();
  // Opening or reloading the room shows no summary.
  await page.reload();
  await expect(page.locator(".room-toolbar")).toBeVisible();
  await expect(summary).toHaveCount(0);

  await page.getByRole("button", { name: "拓荒日志" }).click();
  const journal = page.getByRole("dialog", { name: "拓荒日志" });
  await expect(
    journal.getByRole("heading", { name: "第 1 回合 · 第 1 行动轮" }),
  ).toBeVisible();
  await expect(
    journal.getByRole("heading", { name: "第 1 回合 · 第 2 行动轮" }),
  ).toBeVisible();
  // Headings stand out: a round opens with a dark band, every heading is a
  // coloured band no smaller than the entries, and the engine's own "turn 1"
  // line is not repeated under its heading.
  const round1 = journal.locator(".journal-heading.is-round", {
    hasText: "第 1 回合",
  });
  await expect(round1).toHaveCount(1);
  const look = await round1.evaluate((el) => {
    const css = getComputedStyle(el);
    const entry = el.parentElement!.querySelector(".journal-entry p")!;
    const lum = (v: string) => {
      const [r, g, b] = v.match(/\d+/g)!.slice(0, 3).map(Number);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return {
      size: parseFloat(css.fontSize),
      entry: parseFloat(getComputedStyle(entry).fontSize),
      bg: lum(css.backgroundColor),
      fg: lum(css.color),
    };
  });
  await round1.scrollIntoViewIfNeeded();
  await journal.locator(".journal").screenshot({
    path: `test-results/${info.project.name}-journal-round.png`,
    animations: "disabled",
  });
  expect(look.size).toBeGreaterThanOrEqual(look.entry);
  expect(look.bg).toBeLessThan(120);
  expect(look.fg).toBeGreaterThan(200);
  await expect(
    journal.locator(".journal-heading:not(.is-round)").first(),
  ).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(journal.locator(".journal-entry")).not.toContainText([
    "第 1 回合 · 第 1 轮行动",
  ]);
  await expect(journal.locator(".journal-change").first()).toContainText(
    /，(剩|现有) \d+/,
  );
  // Picking and dropping harvest sites is planning, not play.
  await expect(journal).not.toContainText("的采集选择");
  await expect(journal).not.toContainText("· 总路费");
  await page.screenshot({
    path: `test-results/${info.project.name}-journal.png`,
    animations: "disabled",
  });
  // The summary sits where the round ends in the log.
  await journal.getByRole("button", { name: "第 1 回合小结 ↗" }).click();
  await expect(summary).toBeVisible();
  await expect(summary.locator(".round-summary-roles")).toContainText(
    "第 1 回合 ·",
  );
});
