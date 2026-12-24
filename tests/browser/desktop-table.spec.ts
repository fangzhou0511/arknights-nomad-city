import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import type { GameState } from "../../packages/rules/src/types.ts";
import { fixture } from "./fixtures/table.ts";
import { applyCommand } from "../../packages/rules/src/engine.ts";
import {
  FACILITY_BY_ID,
  PATTERN_BY_ID,
} from "../../packages/rules/src/data.ts";

function change(id: string, edit: (game: GameState) => GameState | void) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.game = edit(room.game!) ?? room.game;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
}

test("建造窗标出能组成样式的设施和城市格，用鼠标拖放，付款前看得到余额", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  let facility = "";
  let completing = -1;
  change(id, (g) => {
    const me = g.players[0];
    me.wallet = { rock: 30, ore: 30, iron: 30, prime: 5, cash: 60, score: 0 };
    // One facility short of a pattern on offer.
    const pattern = g.patterns
      .map((p) => PATTERN_BY_ID[p])
      .find((p) => p?.shape?.length > 1)!;
    const plain = (colour: string) =>
      [...g.market, ...g.facilityDeck]
        .map((ref) => FACILITY_BY_ID[ref.split("@")[0]])
        .find(
          (f) =>
            f.color === colour.split("|")[0] && !f.unique && f.id !== "core",
        )!.id;
    const cells = pattern.shape.map(([row, column, colour]) => ({
      cell: row * 3 + column,
      card: plain(colour),
    }));
    const [missing, ...rest] = cells;
    me.built = Object.fromEntries(
      rest.map(({ cell, card }) => [cell, { cardId: card, used: false }]),
    );
    g.market[0] = facility = `${missing.card}@9`;
    completing = missing.cell;
    return applyCommand(g, me.id, { type: "main", action: "build" });
  });
  await page.reload();
  const picker = page.locator(".build-picker");
  const card = picker.locator(`[data-build-id="${facility}"]`);
  await expect(card.locator(".card-pattern-badge")).toBeVisible({
    timeout: 20000,
  });
  const cell = (n: number) => picker.locator(`[data-drop="${n}"]`);
  const drag = async (from: typeof card, to: typeof card) => {
    const a = (await from.boundingBox())!;
    const b = (await to.boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 3);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    const ghost = (await page.locator(".build-ghost").boundingBox())!;
    expect(
      Math.abs(ghost.x + ghost.width / 2 - b.x - b.width / 2),
    ).toBeLessThan(12);
    await expect(to).toHaveClass(/is-target/);
    await page.mouse.up();
    await expect(page.locator(".build-ghost")).toHaveCount(0);
  };
  await drag(card, cell(completing));
  await expect(cell(completing)).toHaveAttribute("aria-pressed", "true");
  await expect(cell(completing)).toHaveAttribute("data-completes", /\d/);

  const cash = picker.locator('.payment-options [data-payment="cash"]');
  await expect(
    picker.locator(".payment-options .paid-result").first(),
  ).toContainText("→");
  const paid = await cash.count();
  await picker.locator(".payment-options button").first().click();
  const tray = page.locator(".commit-tray strong");
  await expect(tray).toContainText(`城市 ${completing + 1}`);
  await page.screenshot({
    path: info.outputPath("build-drag.png"),
    animations: "disabled",
  });

  // Moved to another cell, it is still paid for the same way.
  const before = (await tray.innerText()).split(" · ").at(-1);
  const other = picker
    .locator(".build-city-grid button:enabled:not([data-moving])")
    .last();
  const target = Number(await other.getAttribute("data-drop"));
  await drag(cell(completing), cell(target));
  await expect(tray).toContainText(`城市 ${target + 1}`);
  expect((await tray.innerText()).split(" · ").at(-1)).toBe(before);
  expect(await cash.count()).toBe(paid);
  await page.getByRole("button", { name: /确认选择/ }).click();
  await expect(picker).toHaveCount(0, { timeout: 15000 });
  await expect
    .poll(() => {
      const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
      try {
        return store.get(id)!.game!.players[0].built[String(target)]?.cardId;
      } finally {
        store.close();
      }
    })
    .toBe(facility.split("@")[0]);
});

test("去不了的地点说明原因", async ({ page }) => {
  const { id } = await fixture(page, "actions", 2);
  let far = "";
  change(id, (g) => {
    // The other city is never a step away for this seat.
    far = g.players[1].city!;
  });
  await page.reload();
  await expect(page.locator(".game-sidebar")).toBeVisible({ timeout: 20000 });
  await page.keyboard.press("Escape");
  await page
    .locator(`[data-site-id="${far}"]`)
    .first()
    .evaluate((el) =>
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })),
    );
  await expect(page.getByText(/^不能移动城市：.+/)).toBeVisible();
});

test("日志可按角色筛选，对手回顾只列对手上次行动后的记录", async ({ page }) => {
  const { id } = await fixture(page, "actions", 2);
  change(id, (g) => {
    const [me, other] = g.players;
    const add = (actor: string, text: string) =>
      g.log.push({
        ...g.log.at(-1)!,
        seq: g.log.at(-1)!.seq + 1,
        actor,
        text,
      });
    add(me.id, "我先走的一步");
    add(other.id, "使用 德克萨斯 · 策略");
  });
  await page.reload();
  await expect(page.locator(".game-sidebar")).toBeVisible({ timeout: 20000 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "拓荒日志" }).first().click();
  const chips = page.getByRole("group", { name: "筛选日志" });
  const log = page.locator(".journal-window");
  await expect(log.getByText("我先走的一步")).toBeVisible();
  await chips.getByRole("button", { name: "角色" }).click();
  await expect(log.getByText("我先走的一步")).toHaveCount(0);
  await expect(log.locator(".is-role-use")).toHaveCount(1);
  await chips.getByRole("button", { name: "对手回顾" }).click();
  await expect(log.locator(".opponent-recap li")).toHaveCount(1);
  await expect(log.locator(".opponent-recap li")).toContainText("德克萨斯");
});

test("我的对局列出没打完的、历史对局和存档，都能打开", async ({ page }) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  let finished = "";
  try {
    const room = store.get(id)!;
    store.addSave(id, {
      id: "slot-" + id,
      round: 1,
      phase: "actions",
      createdAt: new Date().toISOString(),
      by: "亲自落子的企业家",
      bySeat: room.hostId,
      scores: [],
      game: room.game!,
      seats: {},
    });
    finished = (id.startsWith("Z") ? "Y" : "Z") + id.slice(1);
    const over = structuredClone(room);
    over.id = finished;
    over.game!.phase = "finished";
    over.game!.decision = null;
    over.game!.finalScores = over.game!.players.map((p, i) => ({
      playerId: p.id,
      total: 30 + i,
    })) as GameState["finalScores"];
    store.save(over);
  } finally {
    store.close();
  }
  await page.addInitScript(
    ([from, to]) =>
      localStorage.setItem(
        `nomad:seat:${to}`,
        localStorage.getItem(`nomad:seat:${from}`)!,
      ),
    [id, finished],
  );
  await page.goto("/?view=lobby");
  const listed = page.getByRole("region", { name: "我的对局" });
  await expect(listed.getByRole("button", { name: id })).toBeVisible({
    timeout: 20000,
  });
  await listed.getByRole("button", { name: /全部与历史对局/ }).click();
  const library = page.getByRole("dialog", { name: "我的对局" });
  await library.getByRole("tab", { name: /历史对局/ }).click();
  await expect(library.getByText(`房间 ${finished}`)).toBeVisible();
  await expect(library.getByText("31", { exact: true })).toBeVisible();
  await library.getByRole("tab", { name: /没打完/ }).click();
  await library.getByRole("button", { name: "存档 1" }).click();
  await expect(page.getByRole("dialog", { name: "存档" })).toBeVisible({
    timeout: 20000,
  });
  expect(new URL(page.url()).pathname).toBe(`/room/${id}`);
});
