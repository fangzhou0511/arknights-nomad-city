// Exercise the bundled choice UI and save service with a pending cleanup.
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import {
  createGame,
  applyCommand,
} from "../../../packages/rules/src/engine.ts";
import { isolated, launch, origin } from "./browser.mjs";

function fixture() {
  const settings = {
    oripathy: true,
    expert: true,
    expansion: false,
    fanCards: ["entrepreneur-mizuki", "entrepreneur-caster-agent"],
  };
  const seats = ["a", "b", "c"].map((id, i) => ({
    id,
    name: "测试" + i,
    ready: true,
    ...(i === 2
      ? {}
      : { bot: true, botProfile: { persona: "balanced", difficulty: "easy" } }),
  }));
  let state = createGame(seats, { ...settings, seed: 42 });
  const choose = (optionId) => {
    state = applyCommand(state, state.decision.playerId, {
      type: "choose",
      optionId,
    });
  };
  choose("fan-mizuki");
  for (let i = 0; state.decision && i < 100; i++)
    choose(state.decision.options[0].id);
  assert.equal(state.phase, "actions");
  state.active = state.first = 2;
  const me = state.players[2];
  me.wallet.rock = 1;
  me.oripathy.dilemmas = [{ round: 1, side: "A", marker: true, used: false }];
  me.instructions = {
    1: {
      owners: [],
      roles: [],
      facilities: [],
      spent: [],
      resources: ["rock", "ore"],
    },
  };
  state.decision = {
    playerId: me.id,
    kind: "fixture",
    title: "收尾",
    options: [
      {
        id: "go",
        label: "收尾",
        steps: [{ kind: "o:entrepreneur-cleanup", actor: me.id, data: {} }],
      },
    ],
  };
  choose("go");
  assert.ok(state.decision.options.some((o) => o.id === "rock"));
  const at = new Date().toISOString();
  return {
    format: "nomad-record",
    version: 1,
    room: {
      ...settings,
      id: "IP0703",
      hostId: me.id,
      seats,
      revision: 1,
      game: state,
      createdAt: at,
      updatedAt: at,
    },
    saves: [],
    rows: [{ seq: 1, ...snapshotRow("start", state) }],
  };
}
const data = fixture();
const browser = await launch();
const lab = await isolated(browser, "IP07/mizuki", true);
const { page, dir } = lab;
page.setDefaultTimeout(6000);
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  const { id } = await page.evaluate(
    (row) => window.nomadRecord.load(new Blob([JSON.stringify(row)])),
    data,
  );
  await page.goto(origin + "/room/" + id);
  await lab.ready();
  const take = page.getByRole("button", { name: /犹疑.*取回 1 源岩/ });
  const read = () =>
    page.evaluate(async (key) => {
      const { room } = await window.nomadRecord.portable68(key);
      const me = room.game.players[2];
      return [
        me.wallet.rock,
        me.instructions[1].resources,
        room.game.decision?.options.some((o) => o.id === "ore") ?? false,
      ];
    }, id);
  await take.waitFor();
  assert.deepEqual(await read(), [1, ["rock", "ore"], true]);
  await take.tap();
  await page.screenshot({
    path: dir + "/selected.png",
    animations: "disabled",
  });
  await page.getByRole("button", { name: /确认选择/ }).tap();
  await expect.poll(read).toEqual([2, ["ore"], false]);
  await page.reload();
  await lab.ready();
  await page.locator(".board-viewport").waitFor();
  assert.deepEqual(await read(), [2, ["ore"], false]);
  await expect(take).toHaveCount(0);
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
  console.log(
    "PASS Mizuki cleanup: one resource returned, other marker preserved, no second claim after reload",
  );
} catch (e) {
  await page.screenshot({ path: dir + "/failure.png" });
  throw e;
} finally {
  await lab.close();
  await browser.close();
}
