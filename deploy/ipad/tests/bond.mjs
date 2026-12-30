import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import {
  createGame,
  applyCommand,
} from "../../../packages/rules/src/engine.ts";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import { launch, isolated, origin } from "./browser.mjs";

// Replay the setup of tests/fan-entrepreneurs.test.ts through the first
// cleanup. The bundled worker handles everything after the import.
const seats = ["a", "b", "c"].map((id, i) => ({
  id,
  name: "测试" + i,
  ready: true,
  ...(i === 2
    ? {}
    : { bot: true, botProfile: { persona: "balanced", difficulty: "easy" } }),
}));
const mode = {
  oripathy: true,
  expert: true,
  expansion: false,
  fanCards: ["entrepreneur-caster-agent"],
};
let game = createGame(seats, { ...mode, seed: 42 });
const choose = (optionId) =>
  (game = applyCommand(game, game.decision.playerId, {
    type: "choose",
    optionId,
  }));
const run = (kind) => {
  game.decision = {
    playerId: "c",
    kind: "test",
    title: "结算",
    options: [
      { id: "run", label: "结算", steps: [{ actor: "c", kind, data: {} }] },
    ],
  };
  choose("run");
};
choose("fan-caster-agent");
for (let i = 0; game.decision?.kind !== "fan-predict" && i < 100; i++) {
  const { kind, options } = game.decision;
  choose(
    options.find((o) => kind !== "select-role" || !o.id.startsWith("fan-")).id,
  );
}
assert.equal(game.decision?.kind, "fan-predict");
choose("deploy");
choose("skip");
for (const round of [5, 7])
  game.players[2].oripathy.dilemmas.push({
    round,
    side: "A",
    used: false,
    marker: false,
  });
game.players[2].wallet.cash = 30;
run("fan:entrepreneur-caster-agent:cover");
const hat = "fan-hat-1";
for (const id of ["shift", "b", hat, "b", "fan-hat-2", "b", "show"]) choose(id);
run("fan:entrepreneur-caster-agent:unused");
for (const id of ["1", "2", "0", "0"]) choose(id);
run("o:entrepreneur-cleanup");
assert.equal(game.decision.kind, "fan-cleanup");
const at = new Date().toISOString();
const room = {
  ...mode,
  id: "IPADBD",
  hostId: "c",
  seats,
  revision: 1,
  game,
  createdAt: at,
  updatedAt: at,
};
const record = {
  format: "nomad-record",
  version: 1,
  room,
  saves: [],
  rows: [{ seq: 1, ...snapshotRow("start", game) }],
};
const browser = await launch();
const lab = await isolated(browser, "IP07/bond", true);
const { page } = lab;
page.setDefaultTimeout(4000);
const shot = (label) =>
  page.screenshot({
    path: lab.dir + "/" + label + ".png",
    animations: "disabled",
  });
const read = () =>
  page.evaluate(
    async (id) => (await window.nomadRecord.portable68(id)).room.game,
    room.id,
  );
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  await page.evaluate(
    (record) => window.nomadRecord.load(new Blob([JSON.stringify(record)])),
    record,
  );
  await page.goto(origin + "/room/" + room.id);
  await lab.ready();
  const panel = page.locator(".batch-choices");
  await panel.waitFor();
  const hats = panel.locator("button[data-hat]");
  await shot("offer");
  await expect(hats).toHaveCount(3);
  await panel.getByRole("button", { name: "结束收尾" }).tap();
  await expect(panel).toContainText("本次收尾不发动邦德");
  await panel.getByRole("button", { name: "返回选择" }).tap();
  assert.deepEqual((await read()).players[2].removed, game.players[2].removed);
  await hats.first().tap();
  await expect(hats.first()).toHaveAttribute("aria-pressed", "true");
  await shot("selected");
  await panel.getByRole("button", { name: /发动邦德/ }).tap();
  await expect
    .poll(async () => (await read()).players[2].removed)
    .toContain(hat);

  const iron = panel.getByRole("button", { name: "增加 1 异铁" });
  for (let i = 0; i < 3; i++) await iron.tap();
  await panel.getByRole("button", { name: /确认分配资源/ }).tap();
  await page.getByRole("button", { name: /获得 2 情报/ }).tap();
  await page.getByRole("button", { name: /确认选择/ }).tap();
  await panel.locator(".exchange-grid").waitFor();
  await expect(hats).toHaveCount(0);
  const check = async () => {
    const next = await read();
    const agent = next.players[2];
    assert.equal(next.decision.kind, "fan-cleanup");
    assert.ok(next.decision.options.every((o) => !o.id.startsWith("fan-hat-")));
    assert.equal(agent.wallet.cash, game.players[2].wallet.cash + 10);
    assert.equal(agent.wallet.iron, game.players[2].wallet.iron + 3);
    assert.equal(agent.oripathy.markers, game.players[2].oripathy.markers + 2);
    assert.deepEqual(agent.removed, [...game.players[2].removed, hat]);
    assert.deepEqual(next.players[1].discard, ["fan-hat-2"]);
  };
  await check();
  await page.reload();
  await lab.ready();
  await panel.locator(".exchange-grid").waitFor();
  await expect(hats).toHaveCount(0);
  await check();
  await shot("restored");
} catch (e) {
  await shot("debug");
  throw e;
} finally {
  await lab.close();
  await browser.close();
}
assert.deepEqual(lab.errors, []);
assert.deepEqual(lab.blocked, []);
console.log(
  "PASS 邦德 · 放弃返回、移出灰礼帽之一、10 金券、3 异铁、2 情报、同一收尾仅一次、离线重载",
);
