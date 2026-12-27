import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { agree } from "./fixtures/ask.ts";
import { fixture } from "./fixtures/table.ts";
import { clickRoomButton, openHomeLobby } from "./fixtures/rooms.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { wav } from "../../apps/web/src/creator/sounds.ts";
import { chooseBotCommand } from "../../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../../packages/rules/src/engine.ts";
import type { ModuleDef } from "../../packages/rules/src/mods/compile.ts";
import { SCENARIO_EXAMPLES } from "../../packages/rules/src/mods/examples-scenario.ts";
import {
  PACK_FORMAT,
  type CardPack,
} from "../../packages/rules/src/mods/pack.ts";
import {
  moduleId,
  registerPack,
} from "../../packages/rules/src/mods/register.ts";
import type { GameState } from "../../packages/rules/src/types.ts";
import { acting } from "../fixtures/table-rules.ts";

const bell = wav(
  Float32Array.from({ length: 4000 }, (_, i) => Math.sin(i / 6) * 0.3),
);
const sounds = {
  铃声: `data:audio/wav;base64,${Buffer.from(bell).toString("base64")}`,
};
/** Counts what the page plays, as nothing can be heard here. */
const listen = (page: Page) =>
  page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    (window as any).played = [];
    AudioBufferSourceNode.prototype.start = function (...args) {
      (window as any).played.push(this.buffer?.length ?? 0);
      return start.apply(this, args as []);
    };
  });
const played = (page: Page) =>
  page.evaluate(() => (window as any).played as number[]);

async function share(page: Page, def: ModuleDef, own?: CardPack["sounds"]) {
  const pack: CardPack = {
    format: PACK_FORMAT,
    name: "四期测试",
    images: {},
    ...(own ? { sounds: own } : {}),
    cards: [def],
  };
  const sent = await page.request.post("/api/packs", { data: pack });
  expect(sent.ok(), await sent.text()).toBe(true);
  return [moduleId(registerPack(pack), def.id)];
}
function play(game: GameState, stop: (g: GameState) => boolean) {
  for (let i = 0; i < 6000 && !stop(game); i++) {
    const id = acting(game)!;
    game = applyCommand(game, id, chooseBotCommand(projectView(game, id))!);
  }
  expect(stop(game)).toBe(true);
  return game;
}
/** Puts another game on the table of a room, with more bots when asked. */
async function deal(
  page: Page,
  id: string,
  fanCards: string[],
  stop: (g: GameState, me: string) => boolean,
  seats = 0,
) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    while (room.seats.length < seats)
      room.seats.push({
        ...room.seats[1],
        id: `bot-${room.seats.length}`,
        name: `人机 ${room.seats.length}`,
        tokenHash: `bot-${room.seats.length}`,
      });
    room.fanCards = fanCards;
    room.expansion = true;
    room.game = play(
      createGame(room.seats, { expansion: true, seed: 7, fanCards }),
      (g) => stop(g, room.hostId),
    );
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
}
const quiet = async (page: Page) => {
  await expect(page.locator(".turn-announcement")).toHaveCount(0);
  await page.waitForTimeout(500);
};

test("创作台：音效、同时选择、拍卖、组队和自定资源", async ({ page }, info) => {
  test.setTimeout(80000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await agree(page);
  await listen(page);
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`) });
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding.getByRole("button", { name: /^剧本/ }).click();
  await adding.getByRole("button", { name: "从示例改" }).click();
  await shot("add");
  await adding.getByRole("button", { name: /商会竞标/ }).click();
  await expect(page.locator(".mk-script")).toContainText("信用");

  // 组队
  const teams = page.locator(".mk-section", { hasText: "组队和合作" });
  await teams.locator("summary").click();
  await teams.getByRole("button", { name: "2 队" }).click();
  await teams.getByLabel("第 1 队的名字").fill("赤旗");
  await teams.getByLabel("经过队友的航道不付路费").check();
  await expect(page.locator(".mk-script")).toContainText("2 队对抗");
  await teams.evaluate((el) => el.scrollIntoView());
  await shot("teams");
  await teams.getByRole("button", { name: "全员合作" }).click();
  await expect(page.locator(".mk-script")).toContainText("共同目标");
  await shot("coop");
  await teams.getByRole("button", { name: "各打各的" }).click();
  // 资源
  const goods = page.locator(".mk-section", { hasText: "自定资源" });
  await goods.getByRole("button", { name: "＋ 加一种资源" }).click();
  await expect(page.locator(".mk-script")).toContainText("粮食");
  await goods.evaluate((el) => el.scrollIntoView());
  await shot("goods");
  await expect(page.getByRole("button", { name: "检查 ✓" })).toBeVisible();

  // 积木：拍卖、同时选择、音效
  await page.getByRole("tab", { name: /商会暗拍/ }).click();
  await page.locator(".mk-block").first().click();
  await shot("auction");
  await expect(page.locator(".mk-work")).toContainText("有人拍下时");
  await expect(page.locator(".mk-work")).toContainText("没人出价时");
  await page.getByRole("tab", { name: /商会表决/ }).click();
  await page.locator(".mk-block").first().click();
  await shot("together");
  await expect(page.getByLabel("选项 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "＋ 加选项" }).click();
  await expect(page.getByLabel("选项 3", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "删除选项 3" }).click();
  await shot("together-more");
  expect(errors).toEqual([]);
});

test("牌桌：暗拍、信用、组队和合作的结果", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`) });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { id } = await fixture(page, "actions", 4);
  const { guild, duel, storm } = SCENARIO_EXAMPLES;

  let cards = await share(page, guild);
  await deal(
    page,
    id,
    cards,
    (g, me) =>
      g.parallel?.kind === "together" && getLegalActions(g, me).length > 0,
  );
  await quiet(page);
  await shot("sealed");
  await expect(page.locator(".interaction-window")).toContainText("商会暗拍");
  await expect(page.locator(".player-panel h2").first()).toContainText("商会");
  await expect(
    page.locator(".game-sidebar .goods-strip.with-names"),
  ).toContainText("信用");
  await page
    .locator(".interaction-window")
    .getByRole("button", { name: /出 4 金券/ })
    .click();
  await shot("sealed-chosen");
  await page
    .locator(".interaction-window")
    .getByRole("button", { name: /^确认/ })
    .last()
    .click();
  await expect(page.locator(".parallel-progress")).toContainText("1 / 4");
  await shot("sealed-waiting");
  await deal(
    page,
    id,
    cards,
    (g, me) =>
      g.decision?.kind === "auction" &&
      g.decision.playerId === me &&
      !g.parallel,
  );
  await quiet(page);
  await shot("open-auction");
  await expect(page.locator(".interaction-window")).toContainText("信用明拍");
  await deal(
    page,
    id,
    cards,
    (g) =>
      g.phase === "actions" &&
      !g.decision &&
      Object.values(g.sites).some((v) => v.goods),
  );
  await quiet(page);
  await page.keyboard.press("Escape");
  await expect(page.locator(".site-goods").first()).toBeVisible();
  await shot("site-goods");

  cards = await share(page, duel);
  await deal(page, id, cards, (g) => g.round === 3 && g.phase === "actions");
  await quiet(page);
  await page.keyboard.press("Escape");
  await expect(page.locator(".player-row .team-chip")).toHaveCount(4);
  await expect(page.locator(".player-panel .team-scores")).toContainText(
    "铁锚",
  );
  await shot("teams");
  await deal(page, id, cards, (g) => g.phase === "finished");
  await quiet(page);
  await expect(page.locator(".final-summary h3")).toHaveText(
    /^(铁锚|长风) 获胜$/,
  );
  await page.locator(".final-summary").scrollIntoViewIfNeeded();
  await shot("teams-over");
  cards = await share(page, storm);
  await deal(page, id, cards, (g) => g.phase === "finished");
  await quiet(page);
  await expect(page.locator(".final-summary h3")).toHaveText(/^合作/);
  await page.locator(".final-summary").scrollIntoViewIfNeeded();
  await shot("coop-over");
  expect(errors).toEqual([]);
});

test("对局里放出卡包自带的音效", async ({ page }) => {
  await listen(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { id } = await fixture(page, "actions", 2);
  const cards = await share(
    page,
    {
      id: "bell",
      kind: "scenario",
      name: "敲钟",
      scenario: {
        actions: [
          {
            id: "ring",
            label: "敲钟",
            timing: "quick",
            limit: 1,
            per: "round",
            text: "敲一下。",
            do: [{ do: "sound", name: "铃声" }],
          },
        ],
      },
    },
    sounds,
  );
  await deal(
    page,
    id,
    cards,
    (g, me) =>
      g.phase === "actions" && !g.decision && g.players[g.active].id === me,
  );
  await quiet(page);
  if (!(await page.locator(".interaction-window").isVisible()))
    await page.getByRole("button", { name: /行动/ }).last().click();
  await page.getByRole("button", { name: /敲钟/ }).first().click();
  const confirm = page
    .locator(".interaction-window")
    .getByRole("button", { name: /^确认/ });
  if (await confirm.count()) await confirm.last().click();
  // 4000 samples at 22050 Hz, whatever the rate of this machine.
  await expect
    .poll(async () => (await played(page)).some((n) => n > 3900 && n < 9000))
    .toBe(true);
});

test("六人局：大厅六个席位，大地图放得下", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`) });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { id } = await fixture(page, "actions", 4);
  const cards = await share(page, SCENARIO_EXAMPLES.plains);
  await deal(
    page,
    id,
    cards,
    (g, me) =>
      g.round === 2 &&
      g.phase === "actions" &&
      !g.decision &&
      g.players[g.active].id === me,
    6,
  );
  await quiet(page);
  await page.keyboard.press("Escape");
  await expect(page.locator(".player-row")).toHaveCount(6);
  await shot("six-table");
  const bar = page.locator(".game-sidebar");
  await bar.evaluate((el) => el.scrollBy(0, 9000));
  await shot("six-sidebar");
  expect(errors).toEqual([]);
});

test("六人局：创作台放进工坊，大厅选六人，补满人机开局", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await agree(page);
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`) });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding.getByRole("button", { name: /^剧本/ }).click();
  await adding.getByRole("button", { name: "从示例改" }).click();
  await adding.getByRole("button", { name: /六人大会战/ }).click();
  await page.getByRole("tab", { name: "地图" }).click();
  await shot("map-editor");
  await page.getByRole("button", { name: "放进工坊" }).click();
  await expect(
    page.locator(".mk-desk header").getByRole("status"),
  ).toContainText("已放进工坊");

  await page.goto("/");
  await openHomeLobby(page);
  await page.getByLabel("企业家昵称").fill("测试房主");
  await shot("permit");
  const count = page.getByLabel("本桌人数");
  await expect(count.locator("label")).toHaveText(["不限", "5 人", "6 人"]);
  await count.getByRole("radio", { name: "6 人" }).check();
  await clickRoomButton(page, "创建新房间");
  const seated = page.locator(".assembly-seat.occupied");
  await expect(page.locator(".assembly-seat")).toHaveCount(6);
  await expect(seated).toHaveCount(1);
  await page
    .getByRole("button", { name: /^邀请朋友/ })
    .first()
    .click();
  const invite = page.getByRole("dialog");
  await invite.getByRole("button", { name: /^人机同行/ }).click();
  for (let i = 2; i <= 6; i++) {
    await invite.getByRole("button", { name: "＋ 添加人机" }).click();
    await expect(seated).toHaveCount(i);
  }
  await shot("invite");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "准备出发", exact: true }).click();
  await shot("lobby-full");
  await page.getByRole("button", { name: "开始拓荒" }).click();
  await expect(page.locator(".board-edge-hints")).toBeVisible();
  await expect(page.locator(".player-row")).toHaveCount(6);
  await shot("started");
  expect(errors).toEqual([]);
});
