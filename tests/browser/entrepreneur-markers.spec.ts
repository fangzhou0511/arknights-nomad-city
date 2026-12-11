import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

test("侧栏企业家卡片显示声望、指令、收集标记与剩余帮派影响力", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 4);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const setups = [
      { entrepreneur: "thiago", markers: 3, gangSlots: [] },
      { entrepreneur: "agnes", markers: 4, gangSlots: [] },
      { entrepreneur: "pioneer", markers: 2, gangSlots: [] },
      { entrepreneur: "paul", markers: 0, gangSlots: ["A-1:0"] },
    ];
    room.game!.players.forEach((p, i) => {
      p.oripathy = {
        dilemmas: [],
        awards: [],
        blueprint: [],
        ...setups[i],
      };
    });
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const rows = page.locator(".game-sidebar .player-row");
  await expect(rows.nth(0).locator(".entrepreneur-special")).toHaveText(
    "声望 3",
  );
  await expect(rows.nth(1).locator(".entrepreneur-special")).toHaveText(
    "指令 4",
  );
  await expect(rows.nth(2).locator(".entrepreneur-special")).toHaveText(
    "收集标记 2",
  );
  await expect(rows.nth(3).locator(".entrepreneur-special")).toHaveText(
    "帮派影响力 剩 3/4",
  );
  await page.locator(".game-sidebar").screenshot({
    path: `test-results/${info.project.name}-entrepreneur-markers.png`,
  });
  // Resting on a marker shows what it is for, styled, not the browser's
  // own tooltip; leaving hides it.
  const tip = page.locator(".marker-tip");
  for (const [i, label, text] of [
    [0, "声望", "支付 2 声望可再发动一颗点数不同的骰子"],
    [1, "指令", "支付 2 指令可把一项战术行动当作快速行动执行"],
    [2, "收集标记", "收尾时支付 3 个"],
    [3, "帮派影响力", "不占用你的玩家标记"],
  ] as const) {
    const marker = rows.nth(i).locator(".entrepreneur-special > span");
    await expect(marker).not.toHaveAttribute("title");
    await marker.hover();
    await expect(tip.locator("header")).toContainText(label);
    await expect(tip).toContainText(text);
    if (i === 3)
      await page.screenshot({
        path: `test-results/${info.project.name}-marker-tip.png`,
      });
    await page.mouse.move(5, 5);
    await expect(tip).toHaveCount(0);
  }
});

test("侧栏马丁卡片公开剩余私人图纸的数量、颜色与名称", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 4);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const p = room.game!.players[1];
    p.oripathy = {
      entrepreneur: "martin",
      markers: 0,
      gangSlots: [],
      dilemmas: [],
      awards: [],
      // Two red blueprints built, one swapped for a supply 罗德岛办事处.
      blueprint: [
        `o-rhodes-red@x-0`,
        ...["blue", "yellow"].flatMap((color) =>
          [0, 1, 2].map((i) => `o-urban-${color}@${p.id}-${i}`),
        ),
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const special = page
    .locator(".game-sidebar .player-row")
    .nth(1)
    .locator(".entrepreneur-special > span");
  await expect(special).toHaveText("私人图纸 7");
  // One line, clear of the score; the colours are in the pop-up.
  const row = page.locator(".game-sidebar .player-row").nth(1);
  const gap = await row.evaluate((el) => {
    const chip = el.querySelector(".entrepreneur-special")!;
    const score = el.querySelector(".entrepreneur-score strong")!;
    return (
      score.getBoundingClientRect().left -
      Math.max(
        ...[...chip.querySelectorAll("b")].map(
          (n) => n.getBoundingClientRect().right,
        ),
      )
    );
  });
  expect(gap).toBeGreaterThanOrEqual(0);
  await row.screenshot({
    path: `test-results/${info.project.name}-martin-seat.png`,
  });
  await special.click();
  const pop = page.getByRole("dialog", { name: /的私人图纸$/ });
  await expect(pop).toContainText("私人图纸 · 7 张");
  await expect(pop.getByLabel("红色图纸 1 张")).toContainText("罗德岛办事处");
  await expect(
    pop.getByLabel("蓝色图纸 3 张").getByRole("button", {
      name: "查看城市化区域的牌面",
    }),
  ).toHaveCount(3);
  await pop.screenshot({
    path: `test-results/${info.project.name}-martin-blueprints.png`,
  });
  await pop.getByRole("button", { name: "查看罗德岛办事处的牌面" }).click();
  await expect(
    page.getByRole("dialog", { name: /罗德岛办事处/ }),
  ).toBeVisible();
});
