import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { chooseBotCommand } from "../../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../../packages/rules/src/engine.ts";
import { OFFICIAL_EXAMPLES } from "../../packages/rules/src/mods/examples-official.ts";
import {
  PACK_FORMAT,
  type CardPack,
} from "../../packages/rules/src/mods/pack.ts";
import {
  moduleId,
  registerPack,
} from "../../packages/rules/src/mods/register.ts";
import { acting } from "../fixtures/table-rules.ts";

/** Once windows have finished coming in. */
async function picture(page: Page, path: string) {
  await page.waitForTimeout(500);
  await page.screenshot({ path });
}

/** The window for a new pack, with the entrepreneurs in front. */
async function open(page: Page) {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding
    .locator(".mk-kinds button")
    .filter({ hasText: "企业家" })
    .first()
    .click();
  return adding;
}

test("创作台：特殊影响力、图纸、叠建都能填，积木里能选到", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const adding = await open(page);
  await adding.getByRole("button", { name: "新建企业家" }).click();
  await expect(page.locator(".mk-desk")).toBeVisible();

  const section = (title: string) =>
    page.locator(".mk-section").filter({
      has: page.locator("summary b", { hasText: new RegExp(`^${title}$`) }),
    });
  const pieces = section("特殊影响力");
  await pieces.locator("summary").click();
  await pieces.getByRole("button", { name: "＋ 加一种特殊影响力" }).click();
  await pieces.getByLabel("棋子名字").fill("据点");
  await expect(pieces.locator("h4 .piece-symbol")).toHaveText("据");
  await pieces.getByLabel("棋子上的字").fill("营");
  await expect(pieces.locator("h4 .piece-symbol")).toHaveText("营");
  await picture(page, info.outputPath("pieces-form.png"));

  const plans = section("图纸");
  await plans.locator("summary").click();
  await plans.getByRole("button", { name: "＋ 加一种图纸" }).click();
  await plans.getByLabel("第 1 种图纸", { exact: true }).selectOption({
    label: "蓝色城市化区域",
  });
  await plans.scrollIntoViewIfNeeded();
  await picture(page, info.outputPath("plans-form.png"));

  // What happens to the piece has its own place for blocks.
  await pieces.getByRole("button", { name: /被移除后/ }).click();
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  const palette = page.locator(".mk-palette");
  await palette.getByRole("button", { name: "图纸", exact: true }).click();
  await expect(palette.locator('[data-block="planMove"]')).toBeVisible();
  await picture(page, info.outputPath("palette.png"));
  await palette
    .getByRole("button", { name: "特殊影响力", exact: true })
    .click();
  await palette.locator('[data-block="placePiece"]').click();
  await page.getByLabel("哪一种").selectOption({ label: "据点" });
  await expect(page.locator(".mk-stack")).toContainText("放置 1 个「据点」");
  await picture(page, info.outputPath("piece-block.png"));
  expect(errors).toEqual([]);
});

test("创作台：保罗和马丁的积木版拿来就能用，检查没有问题", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const adding = await open(page);
  const check = page.getByRole("button", { name: /^检查/ });
  await adding.getByRole("button", { name: "从官方卡改" }).click();
  await adding.locator(".mk-cards button", { hasText: "保罗" }).click();
  await expect(page.locator(".mk-desk")).toBeVisible();
  await expect(check).toHaveText("检查 ✓");
  await picture(page, info.outputPath("paul.png"));
  // In place of the official one, so that one stays out of the game.
  await page.getByRole("button", { name: "新增企业家" }).click();
  await page.getByRole("button", { name: "替换官方卡" }).click();
  await page.locator(".mk-cards button", { hasText: "马丁" }).click();
  await expect(check).toHaveText("检查 ✓");
  await page
    .locator(".mk-section summary", { hasText: "图纸" })
    .scrollIntoViewIfNeeded();
  await expect(page.getByLabel(/^第 \d 种图纸$/)).toHaveCount(3);
  await picture(page, info.outputPath("martin.png"));
  // Every side shows its own blocks.
  await page.getByRole("button", { name: "第 3 回合抉择" }).click();
  await expect(page.locator(".mk-stack .mk-block").first()).toContainText(
    "核心指挥塔",
  );
  expect(errors).toEqual([]);
});

/** A table where the host has blueprints and somebody else the gang. */
async function sit(page: Page, moving: boolean) {
  const { id } = await fixture(page, "actions", 3);
  const { paul, martin } = OFFICIAL_EXAMPLES;
  const pack: CardPack = {
    format: PACK_FORMAT,
    name: "棋子和图纸",
    images: {},
    cards: [
      {
        ...paul,
        name: "帮派头目",
        expert: { ...paul.expert!, name: "帮派头目" },
      },
      {
        ...martin,
        name: "建筑师",
        expert: { ...martin.expert!, name: "建筑师" },
      },
    ],
  };
  const sent = await page.request.post("/api/packs", { data: pack });
  expect(sent.ok(), await sent.text()).toBe(true);
  const hash = registerPack(pack);
  const fanCards = [moduleId(hash, "paul"), moduleId(hash, "martin")];
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const me = room.hostId;
    let g = createGame(room.seats, {
      seed: 7,
      expansion: true,
      oripathy: true,
      expert: true,
      fanCards,
    });
    // The host builds from blueprints, somebody else has the gang.
    for (
      let n = 0;
      n < 900 && !(g.phase === "actions" && acting(g) === me && !g.decision);
      n++
    ) {
      const seat = acting(g)!;
      const own = getLegalActions(g, seat).find((a) =>
        a.label.includes(seat === me ? "建筑师" : "帮派头目"),
      );
      g = applyCommand(
        g,
        seat,
        own?.command ?? chooseBotCommand(projectView(g, seat))!,
      );
    }
    const mine = g.players.find((p) => p.id === me)!;
    const boss = g.players.find((p) => p.id !== me)!;
    mine.oripathy!.entrepreneur = `fan-m${hash}-martin`;
    boss.oripathy!.entrepreneur = `fan-m${hash}-paul`;
    mine.oripathy!.dilemmas = [
      { round: 1, side: "A", used: false, marker: true },
    ];
    mine.oripathy!.blueprint = ["red", "blue", "yellow"].flatMap((c) =>
      [0, 1].map((i) => `o-urban-${c}@${me}-${i}`),
    );
    Object.assign(mine.wallet, { rock: 9, ore: 9, iron: 9, cash: 60 });
    const kind = `${fanCards[0]}/gang`;
    for (const slot of ["C-02:0", "E-01:1"]) {
      const [site, i] = slot.split(":");
      g.sites[site].slots[Number(i)] = boss.id;
      (g.pieces ??= {})[slot] = { kind, by: boss.id };
    }
    boss.oripathy!.blueprint = [];
    // As far as the question which blueprint goes to the supply.
    const act = (text: RegExp) => {
      const all = getLegalActions(g, me);
      g = applyCommand(
        g,
        me,
        (all.find((a) => text.test(a.label)) ?? all[0]).command,
      );
    };
    if (moving) {
      act(/技术与拓荒/);
      while (g.decision?.kind !== "o:blueprint-swap") act(/放置两次/);
    }
    room.fanCards = fanCards;
    Object.assign(room, { expansion: true, oripathy: true, expert: true });
    room.game = g;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
  await expect(page.locator(".turn-announcement")).toHaveCount(0);
}

test("牌桌：特殊影响力看得出来，图纸的标记和说明写对", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await sit(page, false);
  const gang = page.locator('.table-piece[data-variant="special"]');
  await expect(gang).toHaveCount(2);
  await expect(gang.first().locator(".piece-symbol")).toHaveText("帮");
  await expect(page.getByText("剩 2/4").first()).toBeVisible();
  await picture(page, info.outputPath("table.png"));
  await page
    .getByRole("button", { name: /私人图纸/ })
    .first()
    .click();
  const pile = page.locator(".blueprint-popover");
  await expect(pile).toContainText("建筑师");
  await expect(pile).toContainText("自己的图纸");
  await expect(pile).not.toContainText("马丁");
  expect(errors).toEqual([]);
});

test("牌桌：卡包企业家换图纸，用的是官方那个拖放窗口", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await sit(page, true);
  await expect(page.locator(".blueprint-picker")).toBeVisible({
    timeout: 15000,
  });
  await picture(page, info.outputPath("swap.png"));
  await expect(page.locator(".composer-body")).not.toContainText("马丁");
  expect(errors).toEqual([]);
});
