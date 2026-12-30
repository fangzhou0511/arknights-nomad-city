// Fresh browser storage per run. Only the checked build is ever served.
import assert from "node:assert/strict";
import { isolated, origin } from "./browser.mjs";
import { play } from "../../android/full/tests/page-tools.mjs";

export const ready = (page) =>
  page.locator("html[data-ipad=ready]").waitFor({ state: "attached" });

export async function openTest(browser, suite, offline = true) {
  const lab = await isolated(browser, suite);
  const { page } = lab;
  await lab.context.setOffline(offline);
  await page.goto(origin);
  await lab.ready();
  assert.equal(await page.evaluate(() => navigator.onLine), !offline);
  return {
    page,
    async finish() {
      await lab.close();
      assert.deepEqual(lab.blocked, []);
      assert.deepEqual(
        lab.errors.filter((e) => !e.includes("IP04 injected service fault")),
        [],
      );
    },
  };
}

export const server = (page) => {
  const worker = page
    .workers()
    .find((w) => w.url().endsWith("/local/server.js"));
  assert.ok(worker, "本机服务 Worker 未运行");
  return worker;
};

export const midTurn =
  "g=>g.round>=2 && g.phase==='actions' && !g.parallel && g.actions.length";
export async function game(page, until = midTurn) {
  const result = await page.evaluate(play, {
    until,
    bots: 1,
    difficulty: "easy",
    waitForPaint: true,
    botDelay: 100,
    // Avoid cycling through optional trades or undo while waiting for round transitions.
    prefer:
      "(g,a)=>a.find(x=>x.command.type==='end')??a.find(x=>x.command.type==='main')??a.find(x=>x.command.type!=='undo')",
    limit: 120000,
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.why, "hit", "预期状态未到达，回合 " + result.round);
  return result.id;
}

// Store comparisons include hidden hands, active choice and action history.
// Do not log credentials or dump complete test records on assertion failures.
export async function snapshot(page, id) {
  return page.evaluate(async (id) => {
    const { room, rows, saves } = await window.nomadRecord.portable68(id);
    const bot = room.seats.find((s) => s.bot);
    const encoded = new TextEncoder().encode(
      JSON.stringify({
        id: room.id,
        host: room.hostId,
        seats: room.seats,
        game: room.game,
        rows,
        saves,
      }),
    );
    return {
      digest: Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", encoded)),
      ),
      round: room.game.round,
      phase: room.game.phase,
      pending: !!room.game.decision,
      scores: room.game.finalScores?.length ?? 0,
      hostMoves: rows.filter(
        (r) =>
          r.kind === "command" && JSON.parse(r.body).playerId === room.hostId,
      ).length,
      slots: saves.length,
      checkpoint: rows.some((r) => r.kind === "checkpoint"),
      botMoved: rows.some(
        (r) => r.kind === "command" && JSON.parse(r.body).playerId === bot?.id,
      ),
    };
  }, id);
}

// Drive the same revision and receipt protocol used by the UI. Reuse the
// original host credential after reload instead of minting a synthetic seat.
export async function connect(page, id) {
  await page.evaluate(async (id) => {
    const token = localStorage.getItem("nomad:seat:" + id);
    if (!token) throw Error("本机没有保留席位");
    const ws = new WebSocket("ws://" + location.host + "/ws");
    const replies = new Map();
    let room;
    async function until(predicate) {
      const end = Date.now() + 15000;
      while (!predicate()) {
        if (Date.now() > end) throw Error("等待本机服务超时");
        await new Promise((r) => setTimeout(r, 25));
      }
    }
    ws.onopen = () =>
      ws.send(JSON.stringify({ type: "hello", roomId: id, token }));
    ws.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.type === "state") room = m.room;
      if (m.requestId) replies.get(m.requestId)?.push(m);
    };
    await until(() => room?.game);
    if (room.me !== room.hostId) throw Error("未恢复到房主席位");
    window.saveTest = async ({
      type,
      requestId = crypto.randomUUID(),
      count = 1,
      fault = false,
    }) => {
      const responses = [];
      replies.set(requestId, responses);
      const message = JSON.stringify({
        type,
        requestId,
        revision: room.revision,
        ...(type === "command"
          ? { command: room.game.actions[0].command }
          : {}),
        ...(type === "load-save" ? { saveId: room.saves[0].id } : {}),
      });
      for (let i = 0; i < count; i++) ws.send(message);
      await until(() =>
        fault
          ? ws.readyState === WebSocket.CLOSED ||
            responses.some((m) => m.type === "ack")
          : responses.length === count,
      );
      if (!fault) {
        for (const m of responses) if (m.type !== "ack") throw Error(m.message);
        await until(() => room.revision >= responses[0].revision);
      }
      return responses.map(({ type, revision }) => ({ type, revision }));
    };
  }, id);
}
export const send = (page, options) =>
  page.evaluate((options) => window.saveTest(options), options);
