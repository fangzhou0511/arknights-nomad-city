import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { agree } from "./fixtures/ask.ts";
import { fixture } from "./fixtures/table.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { chooseBotCommand } from "../../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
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

async function share(page: Page, def: ModuleDef) {
  const pack: CardPack = {
    format: PACK_FORMAT,
    name: "四期测试",
    images: {},
    cards: [def],
  };
  const sent = await page.request.post("/api/packs", { data: pack });
  expect(sent.ok(), await sent.text()).toBe(true);
  return [moduleId(registerPack(pack), def.id)];
}
function play(game: GameState, stop: (g: GameState) => boolean) {
  while (!stop(game)) {
    if (game.phase === "finished") return null;
    const id = acting(game)!;
    game = applyCommand(game, id, chooseBotCommand(projectView(game, id))!);
  }
  return game;
}
/** Puts another game on the table of a room, with more bots when asked. */
async function deal(
  page: Page,
  id: string,
  fanCards: string[],
  stop: (g: GameState, me: string) => boolean,
  expert = false,
) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.fanCards = fanCards;
    const mode = expert
      ? { oripathy: true, expert: true }
      : { expansion: true };
    Object.assign(room, mode);
    room.game = null;
    for (let seed = 7; !room.game && seed < 17; seed++)
      room.game = play(
        createGame(room.seats, { ...mode, seed, fanCards }),
        (g) => stop(g, room.hostId),
      );
    expect(room.game).not.toBeNull();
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

test("创作台：在流程里插阶段，改抉择回合、路费和采集次数", async ({
  page,
}, info) => {
  test.setTimeout(80000);
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await agree(page);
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
  await adding.getByRole("button", { name: /^剧本（地图、规则等）/ }).click();
  await shot("add");
  await adding.getByRole("button", { name: "从示例改" }).click();
  await adding.getByRole("button", { name: /互市季/ }).click();
  const flow = page.locator(".mk-round");
  await expect(flow).toHaveText(
    /企业家抉择＋盖放角色交易阶段玩家之间买卖资源＋玩家行动＋采集＋收尾救济阶段给金券最少的人补钱＋/,
  );
  await flow.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot("flow");
  await flow
    .getByRole("button", { name: "在行动之后、采集之前加一个阶段" })
    .click();
  await expect(flow).toHaveText(/玩家行动外交阶段金券换源岩＋采集/);
  await expect(page.locator(".mk-script")).toContainText("外交阶段");
  await flow.getByRole("button", { name: "外交阶段" }).click();
  const third = page.locator("#mk-phase-2");
  await expect(third).toBeInViewport();
  await third.getByLabel("副标题（直说做什么）").fill("花钱买石头");
  await expect(flow).toContainText("外交阶段花钱买石头");
  await expect(page.locator(".mk-script")).toContainText(
    "外交阶段（花钱买石头）",
  );
  await expect(page.locator(".mk-tree")).toContainText(
    "行动前玩家之间买卖资源",
  );
  await shot("phase");
  await third.getByRole("button", { name: /轮到时做什么/ }).click();
  await expect(page.locator(".mk-desk")).toContainText("新阶段");
  await shot("blocks");
  await page.getByRole("tab", { name: "内容", exact: true }).click();

  await page.getByRole("button", { name: "改数值…" }).click();
  const rules = page.getByRole("dialog", { name: "剧本的数值" });
  const row = rules.getByRole("region", { name: "企业家抉择" });
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot("rules");
  const value = (n: string) =>
    row.getByRole("group", { name: `${n}抉择的回合` }).locator("output");
  await expect(value("第二次")).toHaveText("4");
  // 2, 4, 6, 8: the second can be 3, 4 or 5, and below that it is left out.
  await row.getByRole("button", { name: "第二次抉择的回合减 1" }).click();
  await expect(value("第二次")).toHaveText("3");
  await row.getByRole("button", { name: "第二次抉择的回合减 1" }).click();
  await expect(value("第二次")).toHaveText("0");
  await row.getByRole("button", { name: "第二次抉择的回合加 1" }).click();
  await expect(value("第二次")).toHaveText("3");
  await row.getByRole("button", { name: "第二次抉择的回合减 1" }).click();
  await rules.getByRole("button", { name: "航道路费减 1" }).click();
  await rules.getByRole("button", { name: "每回合采集加 1" }).click();
  await rules.getByRole("button", { name: "选好了" }).click();
  for (const text of ["第一次抉择 第 2 回合", "第二次抉择 不抉择", "2 次"])
    await expect(page.locator(".mk-forms")).toContainText(text);
  await expect(page.getByRole("button", { name: "检查 ✓" })).toBeVisible();

  await page.getByRole("button", { name: /试玩/ }).last().click();
  await page.getByRole("button", { name: "自动试玩" }).click();
  await page.getByRole("button", { name: "打 5 局" }).click();
  await expect(page.locator(".mk-auto")).toContainText("没有卡住", {
    timeout: 60000,
  });
  await expect(page.locator(".mk-auto table")).toContainText("阶段 · 外交阶段");
  await shot("auto");
  expect(errors).toEqual([]);
});

test("牌桌：阶段有名字、能停手，路费和抉择回合照剧本写", async ({
  page,
}, info) => {
  test.setTimeout(80000);
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`) });
  const { id } = await fixture(page, "actions", 4);
  const cards = await share(page, SCENARIO_EXAMPLES.season);
  await deal(
    page,
    id,
    cards,
    (g, me) =>
      !!g.stage &&
      g.round === 2 &&
      g.decision?.playerId === me &&
      g.decision.kind === "stage",
  );
  await page.waitForTimeout(700);
  await expect(page.locator(".turn-announcement")).toContainText(
    "交易阶段（玩家之间买卖资源）",
  );
  await shot("banner");
  await expect(page.locator(".phase-indicator")).toHaveText("交易阶段");
  await expect(page.locator(".turn-announcement")).toHaveCount(0);
  const window_ = page.locator(".interaction-window");
  await expect(window_).toContainText("交易阶段 · 轮到你");
  await shot("asked");
  await window_.getByRole("button", { name: /停手/ }).click();
  await window_.getByRole("button", { name: /^确认/ }).last().click();
  await expect(window_.getByText("交易阶段 · 轮到你")).toHaveCount(0);
  await page.waitForTimeout(1500);
  await shot("after");
  await page.getByRole("button", { name: /拓荒日志/ }).click();
  await expect(page.getByRole("dialog")).toContainText("第 2 回合 · 交易阶段");
  await shot("journal");

  await deal(
    page,
    id,
    cards,
    (g, me) =>
      g.decision?.kind === "toll" &&
      g.decision.playerId === me &&
      g.decision.options.length > 1,
  );
  await expect(page.getByText("的 3 金券路费，选一位收款")).toBeVisible();
  await shot("toll");

  await deal(
    page,
    id,
    cards,
    (g, me) =>
      g.round === 2 &&
      g.decision?.kind === "o:dilemma" &&
      g.decision.playerId === me,
    true,
  );
  await expect(page.locator(".interaction-window")).toContainText(
    "牌面第 1 回合",
  );
  await page.waitForTimeout(2500);
  await shot("dilemma");
  expect(errors).toEqual([]);
});
