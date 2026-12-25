import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createGameServer } from "../apps/server/src/server.ts";
import { bannable, SCENARIO_FORMAT } from "../packages/rules/src/scenario.ts";
import type { TableRules } from "../packages/rules/src/types.ts";
import {
  commandRows,
  rebuild,
  snapshotRow,
  type HistoryRow,
} from "../apps/server/src/history.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { ScenarioDef } from "../packages/rules/src/mods/compile.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import type { CardPack } from "../packages/rules/src/mods/pack.ts";
import { moduleId, registerPack } from "../packages/rules/src/mods/register.ts";
import { RoomClient } from "./fixtures/room-client.ts";
import { pack } from "./fixtures/scenario-pack.ts";
import { acting } from "./fixtures/table-rules.ts";

const running: { close(): Promise<unknown> }[] = [];
afterEach(async () => {
  for (const app of running.splice(0)) await app.close();
});
async function start(database = ":memory:") {
  const app = createGameServer({ database });
  running.push(app);
  await new Promise<void>((r) => app.http.listen(0, "127.0.0.1", r));
  const { port } = app.http.address() as { port: number };
  return { app, url: `http://127.0.0.1:${port}` };
}
async function post(url: string, data: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return { status: response.status, body: await response.json() };
}
const scenario = (rules: TableRules) => ({
  format: SCENARIO_FORMAT,
  name: "快局",
  rules,
});

/** A room played by a scenario from a card pack. */
async function shared(url: string, scenario: ScenarioDef) {
  const made: CardPack = pack({
    id: "s",
    kind: "scenario",
    name: "剧本",
    scenario,
  });
  const { status, body } = await post(url + "/api/packs", made);
  return { status, body, fanCards: [moduleId(registerPack(made), "s")] };
}
describe("卡包里的剧本", () => {
  const { maps } = SCENARIO_EXAMPLES.island.scenario!;
  it("事件不够的剧本开不了房；授勋牌拿完为止，少几张也能开", async () => {
    const { url } = await start();
    const event = SCENARIO_EXAMPLES.fair.scenario!.events!.cards![0];
    const few = await shared(url, {
      events: { only: true, cards: [event] },
    });
    const made = await post(url + "/api/rooms", {
      name: "房主",
      fanCards: few.fanCards,
    });
    expect(made.status).toBe(400);
    expect(made.body.error).toMatch(/探索事件/);
    const award = SCENARIO_EXAMPLES.fair.scenario!.awards!.cards![0];
    const poor = await shared(url, { awards: { only: true, cards: [award] } });
    const sent = await post(url + "/api/rooms", {
      name: "房主",
      oripathy: true,
      fanCards: poor.fanCards,
    });
    expect(sent.status).toBe(201);
  });
  it("自制地图只让它支持的人数坐下", async () => {
    const { url } = await start();
    const { fanCards } = await shared(url, { maps });
    const four = await post(url + "/api/rooms", {
      name: "房主",
      targetPlayers: 4,
      fanCards,
    });
    expect(four.status).toBe(400);
    expect(four.body.error).toBe("这个剧本的地图只能 2、3 人玩");
    const made = await post(url + "/api/rooms", { name: "房主", fanCards });
    expect(made.status).toBe(201);
    const { id } = made.body.room;
    const host = new RoomClient(url, id, made.body.token);
    running.push({ close: async () => host.close() });
    await host.until(() => true);
    host.send({ type: "lobby-settings", isPublic: false, targetPlayers: 4 });
    host.send({ type: "lobby-settings", isPublic: true, targetPlayers: null });
    const after = await host.until((r) => !!r.isPublic);
    expect(after.targetPlayers).toBeNull();
    for (const name of ["乙", "丙"])
      expect(
        (await post(`${url}/api/rooms/${id}/join`, { name })).status,
      ).toBeLessThan(300);
    const late = await post(`${url}/api/rooms/${id}/join`, { name: "丁" });
    expect(late.status).toBeGreaterThanOrEqual(400);
  }, 20000);
  it("六人地图开得了六人房，坐满才算齐；五人以上不进公开匹配", async () => {
    const { url } = await start();
    const { fanCards } = await shared(url, SCENARIO_EXAMPLES.plains.scenario!);
    const three = await post(url + "/api/rooms", {
      name: "房主",
      targetPlayers: 3,
      fanCards,
    });
    expect(three.body.error).toBe("这个剧本的地图只能 5、6 人玩");
    const made = await post(url + "/api/rooms", {
      name: "房主",
      targetPlayers: 6,
      fanCards,
    });
    expect(made.status).toBe(201);
    const { id } = made.body.room;
    const host = new RoomClient(url, id, made.body.token);
    running.push({ close: async () => host.close() });
    await host.until(() => true);
    for (const name of ["乙", "丙", "丁", "戊", "己"])
      expect(
        (await post(`${url}/api/rooms/${id}/join`, { name })).status,
      ).toBeLessThan(300);
    expect((await host.until((r) => r.seats.length === 6)).targetPlayers).toBe(
      6,
    );
    const late = await post(`${url}/api/rooms/${id}/join`, { name: "庚" });
    expect(late.status).toBeGreaterThanOrEqual(400);
    // Without a map of its own a table stays at four.
    const plain = await post(url + "/api/rooms", {
      name: "房主",
      targetPlayers: 5,
    });
    expect(plain.status).toBe(400);
  }, 20000);
  it("提前结束的对局，历史对局写着打到第几回合，也能复盘", async () => {
    const { app, url } = await start();
    const { fanCards } = await shared(url, {
      end: { when: "round >= 3", text: "第三回合打完" },
    });
    const made = await post(url + "/api/rooms", { name: "房主", fanCards });
    const { id } = made.body.room;
    await post(`${url}/api/rooms/${id}/join`, { name: "乙" });
    const room = app.store.get(id)!;
    let game = createGame(room.seats, { seed: 4, fanCards });
    const rows: Omit<HistoryRow, "seq">[] = [snapshotRow("start", game)];
    const first = game;
    while (game.phase !== "finished") {
      const mover = acting(game)!;
      const command = chooseBotCommand(projectView(game, mover))!;
      const next = applyCommand(game, mover, command);
      rows.push(...commandRows(game, next, mover, command));
      game = next;
    }
    expect(game.round).toBe(3);
    room.game = game;
    room.revision++;
    app.store.save(room);
    const mine = await post(url + "/api/games", {
      seats: [{ id, token: made.body.token }],
    });
    expect(mine.body.games[0]).toMatchObject({ phase: "finished", round: 3 });
    expect(mine.body.games[0].scores).toHaveLength(2);
    const history = rows.map((r, i) => ({ ...r, seq: i + 1 }));
    expect(rebuild(history, game, first.log.length)).toEqual(first);
    expect(rebuild(history, game, game.log.length)?.phase).toBe("finished");
  }, 30000);
});

describe("开房时改规则", () => {
  it("房间带着规则，进房的人看得到，重启和开局后还在", async () => {
    const database = join(
      mkdtempSync(join(tmpdir(), "nomad-rules-")),
      "r.sqlite",
    );
    let { url } = await start(database);
    const rules: TableRules = {
      rounds: 4,
      laps: 1,
      redZone: { 2: 3 },
      banned: ["liskarm"],
    };
    const made = await post(url + "/api/rooms", {
      name: "房主",
      expansion: true,
      isPublic: true,
      targetPlayers: 2,
      // Numbers that are as printed are not kept.
      scenario: scenario({ ...rules, supply: 6 }),
    });
    expect(made.status).toBe(201);
    expect(made.body.room.scenario).toEqual({ name: "快局", rules });
    const { id } = made.body.room;
    await running.pop()!.close();

    ({ url } = await start(database));
    const guest = await post(`${url}/api/rooms/${id}/join`, { name: "访客" });
    expect(guest.body.room.scenario).toEqual({ name: "快局", rules });
    const clients = [made.body.token, guest.body.token].map(
      (token: string) => new RoomClient(url, id, token),
    );
    running.push({
      close: async () => clients.forEach((c) => c.close()),
    });
    const [host, other] = clients;
    const everyone = (n: number) =>
      Promise.all(
        clients.map((c) =>
          c.until(
            (r) =>
              r.seats.filter((s) => s.connected).length === 2 &&
              r.seats.filter((s) => s.ready).length === n,
          ),
        ),
      );
    await everyone(0);
    host.send({ type: "ready", ready: true });
    await everyone(1);
    other.send({ type: "ready", ready: true });
    await everyone(2);
    host.send({ type: "start" });
    for (const c of clients) {
      const room = await c.until((r) => !!r.game);
      expect(room.game!.rules).toEqual(rules);
      expect(room.game!.log.some((e) => e.text.includes("本局改了规则"))).toBe(
        true,
      );
    }
    const mine = await post(url + "/api/games", {
      seats: [{ id, token: made.body.token }],
    });
    expect(mine.body.games[0].rounds).toBe(4);
  }, 30000);
  it("没改规则的房间和以前一样", async () => {
    const { app, url } = await start();
    for (const rules of [undefined, {}, { rounds: 8, laps: 2 }]) {
      const made = await post(url + "/api/rooms", {
        name: "房主",
        ...(rules ? { scenario: scenario(rules) } : {}),
      });
      expect(made.body.room.scenario).toBeNull();
      expect(app.store.get(made.body.room.id)).not.toHaveProperty("scenario");
    }
  });
  it("写坏的、禁过头的规则开不了房，并说明原因", async () => {
    const { url } = await start();
    const all = bannable("company").map((c) => c.id);
    for (const [value, text] of [
      [scenario({ rounds: 99 }), "4 到 12"],
      [{ rules: {} }, "不是剧本文件"],
      [scenario({ banned: ["nobody"] }), "没有这张官方卡"],
      [scenario({ banned: all }), "合作企业只剩 0 家"],
    ] as const) {
      const sent = await post(url + "/api/rooms", {
        name: "房主",
        expansion: true,
        scenario: value,
      });
      expect(sent.status).toBe(400);
      expect(sent.body.error).toContain(text);
    }
  });
  it("公开房间标出改了规则，快速匹配不会排进去", async () => {
    const { app, url } = await start();
    const made = await post(url + "/api/rooms", {
      name: "房主",
      isPublic: true,
      scenario: scenario({ rounds: 6 }),
    });
    const row = (
      app.store as unknown as {
        db: { prepare(sql: string): { get(id: string): { body: string } } };
      }
    ).db
      .prepare("SELECT body FROM public_rooms WHERE id=?")
      .get(made.body.room.id);
    expect(JSON.parse(row.body).scenario).toBe("快局");
  });
});
