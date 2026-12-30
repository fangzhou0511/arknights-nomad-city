// Import deterministic starting positions; the packaged service and AI play the rest.
import assert from "node:assert/strict";
import { createGame } from "../../../packages/rules/src/engine.ts";
import { snapshotRow, rebuild } from "../../../apps/server/src/history.ts";
import { PACK_FORMAT, inspect } from "../../../packages/rules/src/mods/pack.ts";
import {
  moduleId,
  registerPack,
} from "../../../packages/rules/src/mods/register.ts";
import { launch } from "./browser.mjs";
import { openTest } from "./save-tools.mjs";

const expert = { oripathy: true, expert: true };
const modes = [
  ["base", 2, {}],
  ["company", 2, { expansion: true }],
  ["official", 2, expert],
  [
    "mixed",
    3,
    {
      ...expert,
      fanCards: ["entrepreneur-caster-agent", "entrepreneur-mizuki"],
    },
  ],
  ["expert", 4, expert],
  ["workshop", 4, {}, { rules: { rounds: 4 }, teams: { count: 2 } }],
];

function fixture(index) {
  const [label, count, settings, scenario] = modes[index];
  const mode = { expansion: false, fanCards: [], ...settings };
  const packs = {};
  if (scenario) {
    const pack = {
      format: PACK_FORMAT,
      name: "小组短局",
      images: {},
      cards: [{ kind: "scenario", id: "short", name: "四轮组队", scenario }],
    };
    assert.deepEqual(inspect(pack), []);
    const hash = registerPack(pack);
    packs[hash] = JSON.stringify(pack);
    mode.fanCards = [moduleId(hash, "short")];
  }
  const seed = 701 + index;
  const seats = Array.from({ length: count }, (_, i) => ({
    id: "seat" + i,
    name: "测试" + i,
    ready: true,
    ...(i
      ? { bot: true, botProfile: { persona: "balanced", difficulty: "easy" } }
      : {}),
  }));
  const game = createGame(seats, { ...mode, seed, first: 0 });
  const at = new Date().toISOString();
  const room = {
    ...mode,
    id: "IPAD0" + index,
    hostId: seats[0].id,
    seats,
    revision: 1,
    game,
    createdAt: at,
    updatedAt: at,
  };
  return {
    seed,
    label,
    record: {
      format: "nomad-record",
      version: 1,
      room,
      packs,
      saves: [],
      rows: [{ seq: 1, ...snapshotRow("start", game) }],
    },
  };
}

async function run(record) {
  const { id } = await window.nomadRecord.load(
    new Blob([JSON.stringify(record)]),
  );
  window.nomadBotDelay(40);
  const ws = new WebSocket("ws");
  await new Promise((ok, no) => {
    const timer = setTimeout(() => no(Error("等待结算超时")), 120000);
    const send = (msg) => ws.send(JSON.stringify(msg));
    ws.onopen = () =>
      send({
        type: "hello",
        roomId: id,
        token: localStorage.getItem("nomad:seat:" + id),
        installed: record.room.fanCards,
      });
    let waiting = false,
      room,
      last = -1;
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === "error") return no(Error(m.message));
      if (m.type === "state") room = m.room;
      if (m.type === "ack") waiting = false;
      if (!room || waiting || room.revision === last) return;
      const g = room.game;
      last = room.revision;
      if (g.phase === "finished") {
        clearTimeout(timer);
        ws.close();
        return ok();
      }
      const actions = g.actions.filter((a) => a.command.type !== "undo");
      if (!actions.length) return;
      const choice =
        actions.find((a) => a.command.type === "end") || actions[0];
      waiting = true;
      send({
        type: "command",
        command: choice.command,
        choiceToken: g.parallel?.choiceToken,
        revision: room.revision,
        requestId: crypto.randomUUID(),
      });
    };
  });
  return window.nomadRecord.portable68(id);
}
const browser = await launch();
try {
  for (const [i, [name]] of modes.entries()) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(name))
      continue;
    const { page, finish } = await openTest(browser, "IP07/" + name);
    try {
      const { record, seed } = fixture(i);
      console.log("START", name, seed);
      const { room, rows } = await page.evaluate(run, record);
      assert.equal(room.game.phase, "finished");
      assert.equal(room.game.round, name === "workshop" ? 4 : 8);
      assert.ok(
        rows.some(
          (r) =>
            r.kind === "command" && JSON.parse(r.body).playerId !== "seat0",
        ),
      );
      const replay = rebuild(rows, room.game, room.game.log.length);
      assert.ok(replay, "shared engine could not replay the last entry");
      assert.deepEqual(replay.finalScores, room.game.finalScores);
      console.log(
        "PASS",
        name,
        seed,
        room.game.round,
        "rounds, replay matches",
      );
    } finally {
      await finish();
    }
  }
} finally {
  await browser.close();
}
