import { catalogue } from "../../apps/web/src/diy.ts";
import { test, expect } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";
import { RoomStore, type Room } from "../../apps/server/src/store.ts";
import { applyCommand, createGame } from "../../packages/rules/src/engine.ts";

// MOD rooms admit only browsers that installed the cards (v0.32.0).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (pack) => localStorage.setItem("nomad:diy:1", JSON.stringify([pack])),
    catalogue,
  );
});

function mizukiGame(room: Room) {
  room.fanCards = ["entrepreneur-mizuki"];
  room.expansion = room.oripathy = room.expert = true;
  let g = createGame(room.seats, {
    seed: 42,
    oripathy: true,
    expert: true,
    fanCards: room.fanCards,
  });
  while (g.decision)
    g = applyCommand(g, g.decision.playerId, {
      type: "choose",
      optionId: g.decision.options[0].id,
    });
  const me = g.players[0];
  me.oripathy!.entrepreneur = "fan-mizuki";
  return g;
}

test.use({ actionTimeout: 10000 });
test("水月 · 离图时在指令卡建设，感染者档案可查设施", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = mizukiGame(room);
    const me = g.players[0];
    me.oripathy!.dilemmas = [
      { round: 3, side: "B", used: false, marker: false },
      { round: 7, side: "B", used: false, marker: true },
    ];
    me.instructions = {
      // A blue facility was inverted and removed earlier this round.
      3: {
        roles: [],
        resources: [],
        owners: [],
        spent: ["blue"],
        facilities: [],
      },
      7: {
        roles: [],
        resources: [],
        owners: [],
        spent: [],
        facilities: [],
        city: true,
      },
    };
    me.city = null;
    g.active = g.first = 0;
    g.round = 7;
    g.market = ["quarry-yellow@0"];
    me.wallet = { cash: 99, rock: 10, iron: 10, ore: 10, prime: 1, score: 0 };
    room.game = applyCommand(g, me.id, { type: "main", action: "build" });
    room.revision++;
    store.save(room);
    await page.reload();
    await expect(page.locator(".connection")).toContainText("已连接");
    const modal = page.getByRole("dialog", { name: "行动安排", exact: true });
    await expect(modal).toBeVisible();
    await modal.getByRole("button", { name: /选择设施 固源岩提纯厂/ }).click();
    await modal.locator(".instruction-site").click();
    await modal.getByRole("button", { name: /支付金券/ }).click();
    await page.screenshot({
      path: info.outputPath("build.png"),
      animations: "disabled",
    });
    await modal.getByRole("button", { name: "确认选择 →" }).click();
    await expect
      .poll(
        () =>
          store.get(id)!.game!.players[0].instructions![3].facilities.length,
      )
      .toBe(1);
    await page
      .getByRole("button", { name: /继续拓荒/ })
      .click({ timeout: 6000 });
    await page.getByRole("button", { name: "感染者档案", exact: true }).click();
    const dossier = page.getByRole("dialog", { name: "感染者 · 企业家档案" });
    const item = dossier.getByRole("button", { name: /固源岩提纯厂/ });
    await item.scrollIntoViewIfNeeded();
    await expect(item).toBeVisible();
    await expect(dossier).toContainText("移动城市离图");
    const spent = dossier.getByText("本回合已用颜色 · 蓝");
    await spent.scrollIntoViewIfNeeded();
    await expect(spent).toBeInViewport({ ratio: 1 });
    await expect(dossier.locator(".instruction-stock strong")).toHaveText([
      "进食",
      "进食",
    ]);
    await page.screenshot({
      path: info.outputPath("dossier.png"),
      animations: "disabled",
    });
  } finally {
    store.close();
  }
});

test("水月 · 指令卡按座位着色，进食样式展示每位玩家的标记数", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  const counts = [2, 4, 5];
  const names: string[] = [];
  try {
    const room = store.get(id)!;
    const g = mizukiGame(room);
    g.round = 5;
    const me = g.players[0];
    me.oripathy!.dilemmas = [
      { round: 1, side: "B", used: false, marker: false },
      { round: 5, side: "B", used: false, marker: false },
    ];
    me.instructions = {
      1: {
        roles: [],
        resources: [],
        owners: [me.id],
        spent: [],
        facilities: [],
      },
      5: {
        roles: [],
        resources: [],
        owners: [],
        spent: [],
        facilities: [],
        pattern: "relay",
      },
    };
    g.players.forEach((p, i) => {
      names.push(p.name);
      p.claims = Array.from({ length: counts[i] }, () => ({
        patternId: "relay",
        cooldown: 0,
        uses: 0,
      }));
    });
    room.game = g;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "感染者档案", exact: true }).click();
  const dossier = page.getByRole("dialog", { name: "感染者 · 企业家档案" });
  const source = dossier.locator(".instruction-source");
  await expect(source).toContainText(names[0] + " × 1");
  const label = dossier.getByText("物资中继站 · 11 个标记", { exact: true });
  await expect(label).toHaveCSS("text-decoration-line", "underline");
  await label.hover();
  const tip = page.getByRole("tooltip").filter({ hasText: "共 11 个标记" });
  await expect(tip).toBeInViewport({ ratio: 1 });
  const rows = tip.locator(".instruction-source");
  await expect(rows).toHaveCount(3);
  for (const [i, count] of counts.entries()) {
    await expect(rows.nth(i)).toContainText(names[i] + " × " + count);
  }
  const colors = await rows
    .locator("i")
    .evaluateAll((nodes) => nodes.map((n) => getComputedStyle(n).color));
  expect(new Set(colors).size).toBe(3);
  await expect(source.locator("i")).toHaveCSS("color", colors[0]);
  await page.screenshot({
    path: info.outputPath("marker-sources.png"),
    animations: "disabled",
  });
  await page.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);
  await label.focus();
  await expect(tip).toBeVisible();
  await label.blur();
  await expect(tip).toHaveCount(0);
});

test("进食样式悬停说明直接宣告与额外宣告", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = mizukiGame(room);
    g.round = 5;
    g.players[0].instructions = {
      5: {
        roles: [],
        resources: [],
        owners: [],
        spent: [],
        facilities: [],
        pattern: g.patterns[0],
      },
    };
    room.game = g;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page
    .getByRole("button", { name: "设施供应与城市样式", exact: true })
    .click();
  const label = page
    .locator(".supply-patterns")
    .getByText("进食样式", { exact: true });
  await expect(label).toHaveCSS("text-decoration-line", "underline");
  await label.hover();
  const tip = page.getByRole("tooltip").filter({ hasText: "深蓝之树" });
  await expect(tip).toContainText("直接宣告时照常得分");
  await expect(tip).toContainText("8 金券");
  await expect(tip).toBeInViewport({ ratio: 1 });
  await tip.screenshot({
    path: info.outputPath("fed.png"),
    animations: "disabled",
  });
  await page.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);
  await label.focus();
  await expect(tip).toBeVisible();
  await label.blur();
  await expect(tip).toHaveCount(0);
});
