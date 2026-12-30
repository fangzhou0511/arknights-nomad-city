// @ts-check
// Offline iPad touch counterpart to tests/browser/investment-desk.spec.ts.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import {
  applyCommand,
  createGame,
} from "../../../packages/rules/src/engine.ts";
import { isolated, launch, origin } from "./browser.mjs";

function fixture() {
  const seats = [
    { id: "host", name: "测试房主", ready: true },
    {
      id: "bot",
      name: "测试队友",
      ready: true,
      bot: true,
      botProfile: { persona: "balanced", difficulty: "easy" },
    },
  ];
  let game = createGame(seats, { seed: 52, first: 0, expansion: false });
  while (game.phase !== "actions") {
    assert.ok(game.decision);
    const { playerId, options } = game.decision;
    game = applyCommand(game, playerId, {
      type: "choose",
      optionId: options[0].id,
    });
  }
  const me = game.players[0];
  game.oripathy = {
    expert: true,
    entrepreneurs: ["thiago"],
    security: [],
    contracts: [],
    awards: [],
    flows: [],
    lock: null,
    gavial: null,
    turn: 0,
    marketUnder: {},
  };
  me.wallet = { rock: 20, ore: 20, iron: 20, prime: 2, cash: 30, score: 0 };
  me.oripathy = {
    entrepreneur: "thiago",
    markers: 4,
    gangSlots: [],
    dilemmas: [{ round: 3, side: "A", used: false, marker: true }],
    awards: [],
    blueprint: [],
  };
  game.randomState = 2720;
  game.decision = {
    playerId: me.id,
    kind: "fixture",
    title: "进入收尾",
    options: [
      {
        id: "cleanup",
        label: "进入企业家收尾",
        steps: [{ kind: "o:entrepreneur-cleanup", actor: me.id, data: {} }],
      },
    ],
  };
  const at = new Date().toISOString();
  return {
    format: "nomad-record",
    version: 1,
    room: {
      id: "IP0701",
      hostId: seats[0].id,
      seats,
      revision: 1,
      game,
      expansion: false,
      createdAt: at,
      updatedAt: at,
    },
    saves: [],
    rows: [{ seq: 1, ...snapshotRow("start", game) }],
  };
}

const browser = await launch();
const lab = await isolated(browser, "IP07/investment", true);
const { page, dir } = lab;
/** @param {string|RegExp} name @param {import("@playwright/test").Page|import("@playwright/test").Locator} [root] */
const button = (name, root = page) => root.getByRole("button", { name });
const confirm = button(/确认选择/);
const desk = page.locator(".investment-desk");
const heading = desk.locator(".investment-head h3");
/** @type {string[]} */
const steps = [];
/** @param {string} name */
async function screenshot(name) {
  await page.screenshot({
    path: resolve(dir, name + ".png"),
    animations: "disabled",
  });
  steps.push(name);
}
/** @param {import("@playwright/test").Locator} target */
async function choose(target) {
  await target.tap();
  await confirm.tap();
}
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  assert.deepEqual(page.viewportSize(), { width: 1194, height: 834 });
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  const { id } = await page.evaluate(
    /** @param {ReturnType<typeof fixture>} record */ (record) => {
      const client =
        /** @type {Window & {nomadRecord?: {load(blob: Blob): Promise<{id: string}>}}} */ (
          window
        );
      if (!client.nomadRecord) throw Error("无法导入测试对局");
      return client.nomadRecord.load(new Blob([JSON.stringify(record)]));
    },
    fixture(),
  );
  await page.goto(origin + "/room/" + id);
  await lab.ready();
  await choose(button("进入企业家收尾"));
  await choose(button("执行一次基金投资"));
  await expect(heading).toHaveText("支付费用");
  await choose(desk.locator(".investment-option").first());
  await expect(heading).toHaveText("掷骰 · 声望");
  await expect(desk.locator(".investment-dice")).toHaveAttribute(
    "aria-label",
    "掷出 2、5",
  );
  await expect(desk.locator(".investment-table .is-rolled")).toHaveCount(2);
  await screenshot("01-roll");
  await choose(button("获得 1 声望", desk));
  await expect(heading).toHaveText("发动点数");
  await expect(desk.locator(".investment-reputation b")).toHaveText("5");
  await expect(desk.locator(".investment-option")).toHaveCount(2);
  const two = button(/点数 2/, desk);
  await two.tap();
  await expect(two).toHaveAttribute("aria-pressed", "true");
  await screenshot("02-select");
  await confirm.tap();
  await expect(heading).toHaveText("追加骰子");
  await expect(desk.locator(".investment-die.is-spent")).toHaveCount(1);
  await expect(button(/支付 2 声望，发动点数 5/, desk)).toBeVisible();
  await screenshot("03-extra");
  await choose(button("结束本次投资", desk));
  await expect(desk).toHaveCount(0);
  await expect(button("完成企业家收尾")).toBeVisible();
  await expect(button("执行一次基金投资")).toHaveCount(0);
  await screenshot("04-cleanup");
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
  console.log("PASS", steps);
} catch (e) {
  await page.screenshot({ path: resolve(dir, "error.png") });
  console.error((await page.locator("body").innerText()).slice(-500));
  throw e;
} finally {
  await writeFile(
    resolve(dir, "steps.json"),
    JSON.stringify(steps, null, 2) + "\n",
  );
  await lab.close();
  await browser.close();
}
