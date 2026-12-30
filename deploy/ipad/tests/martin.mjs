// Exercise tests/bot-martin.test.ts's swap choices through the packaged server and bot.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import { createGame } from "../../../packages/rules/src/engine.ts";
import { BLUEPRINT_TITLES } from "../../../packages/rules/src/oripathy-data.ts";
import { isolated, launch, origin } from "./browser.mjs";

const take = "industrial@0|quarry-yellow@0";
const show = "quarry-yellow@1|industrial@1";
function fixture(side, cash) {
  const seats = [
    { id: "p", name: "对手", ready: true },
    {
      id: "m",
      name: "马丁",
      ready: true,
      bot: true,
      botProfile: { difficulty: "normal", persona: "balanced" },
    },
  ];
  const mode = { expansion: true, oripathy: true, expert: true };
  const game = createGame(seats, { seed: 31, ...mode });
  Object.assign(game, {
    phase: "actions",
    mainDone: true,
    active: 0,
    round: 6,
    queue: [],
    market: ["industrial@0", "quarry-yellow@1"],
  });
  const [rival, me] = game.players;
  assert.ok(me.oripathy);
  const plans = ["quarry-yellow@0", "industrial@1"];
  Object.assign(me.oripathy, {
    entrepreneur: "martin",
    blueprint: plans,
    dilemmas: [{ round: 5, side, used: false, marker: true }],
  });
  me.wallet = { rock: 0, ore: 0, iron: 0, prime: 0, cash, score: 0 };
  rival.wallet = { ...me.wallet, cash: 0 };
  game.decision = {
    kind: "o:blueprint-swap",
    title: BLUEPRINT_TITLES.swap,
    playerId: me.id,
    options: game.market.map((market, i) => {
      const blueprint = plans[i],
        id = market + "|" + blueprint;
      return {
        id,
        label: id,
        steps: [
          {
            kind: "o:blueprint-change",
            actor: me.id,
            data: { market, blueprint, swap: true },
          },
        ],
      };
    }),
  };
  const at = new Date().toISOString();
  return {
    format: "nomad-record",
    version: 1,
    room: {
      ...mode,
      id: "IP0702",
      seats,
      hostId: rival.id,
      game,
      createdAt: at,
      updatedAt: at,
      fanCards: [],
      revision: 1,
    },
    saves: [],
    rows: [{ seq: 1, ...snapshotRow("start", game) }],
  };
}

const browser = await launch();
try {
  for (const [side, cash, expected] of [
    ["A", 40, show],
    ["B", 40, take],
    ["B", 24, show],
  ]) {
    const lab = await isolated(browser, "IP07/martin/" + side + cash, true);
    const { page, dir } = lab;
    try {
      await lab.context.setOffline(true);
      await page.goto(origin);
      await lab.ready();
      const { id } = await page.evaluate(
        (record) => window.nomadRecord.load(new Blob([JSON.stringify(record)])),
        fixture(side, cash),
      );
      // Opening as the human seat lets the server schedule Martin. Never submit the bot's command from this test.
      await page.goto(origin + "/room/" + id);
      await lab.ready();
      const outcome = await page.evaluate(async (id) => {
        for (let tick = 0; tick < 300; tick++) {
          const { room, rows } = await window.nomadRecord.portable68(id);
          const row = rows.find((r) => r.kind === "command");
          if (!row) {
            await new Promise((ok) => setTimeout(ok, 50));
            continue;
          }
          const { playerId, command } = JSON.parse(row.body);
          return {
            // Navigation start to the first persisted move, including UI startup.
            firstMoveMs: Math.round(performance.now()),
            playerId,
            command,
            market: room.game.market,
            blueprint: room.game.players[1].oripathy.blueprint,
          };
        }
        throw Error("马丁未行动");
      }, id);
      await writeFile(
        resolve(dir, "swap.json"),
        JSON.stringify({ side, cash, ...outcome }, null, 2) + "\n",
      );
      assert.equal(outcome.playerId, "m");
      assert.deepEqual(outcome.command, { type: "choose", optionId: expected });
      const industrial = ["industrial@0", "industrial@1"],
        quarries = ["quarry-yellow@0", "quarry-yellow@1"];
      assert.deepEqual(
        outcome.market,
        expected === take ? quarries : industrial,
      );
      assert.deepEqual(
        outcome.blueprint,
        expected === take ? industrial : quarries,
      );
      assert.deepEqual(lab.blocked, []);
      assert.deepEqual(lab.errors, []);
      console.log("PASS", side, cash, expected);
    } finally {
      await lab.close();
    }
  }
} finally {
  await browser.close();
}
