import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BotPool } from "../apps/server/src/bot-pool.ts";
import { createGameServer } from "../apps/server/src/server.ts";
import type { ServerOptions } from "../apps/server/src/server.ts";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import { packHash, type CardPack } from "../packages/rules/src/mods/pack.ts";
import { fromOfficial, emptyPack } from "../apps/web/src/creator/model.ts";

type App = ReturnType<typeof createGameServer>;
const running: { close(): Promise<unknown> }[] = [];
afterEach(async () => {
  for (const app of running.splice(0)) await app.close();
});
async function start(database = ":memory:", options: ServerOptions = {}) {
  const app: App = createGameServer({ ...options, database });
  running.push(app);
  await new Promise<void>((r) => app.http.listen(0, "127.0.0.1", r));
  const { port } = app.http.address() as { port: number };
  return { app, url: `http://127.0.0.1:${port}` };
}
async function post(url: string, data: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof data === "string" ? data : JSON.stringify(data),
  });
  return { status: response.status, body: await response.json() };
}
const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
let made = 0;
/** A new pack every time: a changed official role and a role of its own. */
function pack(): CardPack {
  const liskarm = fromOfficial(emptyPack(), "role", "liskarm");
  liskarm.roles![0].image = "face";
  return {
    ...emptyPack("联机测试 " + ++made),
    images: { face: PIXEL },
    cards: [liskarm, EXAMPLES["role-221"]],
  };
}
const idsOf = (p: CardPack) => p.cards.map((c) => `mod-${packHash(p)}-${c.id}`);

describe("卡包随房间分发", () => {
  it("上传后按内容编号取回，图片单独取", async () => {
    const { url } = await start();
    const p = pack();
    const sent = await post(url + "/api/packs", p);
    expect(sent).toEqual({ status: 201, body: { hash: packHash(p) } });
    expect((await post(url + "/api/packs", p)).status).toBe(201);
    const got = await fetch(`${url}/api/packs/${packHash(p)}`);
    expect(got.headers.get("cache-control")).toContain("immutable");
    expect(await got.json()).toEqual(p);
    const image = await fetch(`${url}/assets/fan/mod-${packHash(p)}-face.webp`);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect((await image.arrayBuffer()).byteLength).toBeGreaterThan(50);
    for (const path of [
      "/api/packs/0000000000000000",
      `/assets/fan/mod-${packHash(p)}-constructor.webp`,
    ])
      expect((await fetch(url + path)).status, path).toBe(404);
  });
  it("写坏的卡包不收，也不能开出缺卡包的房间", async () => {
    const { url } = await start();
    for (const bad of ["{", "null", { ...pack(), cards: [{ id: "x" }] }])
      expect((await post(url + "/api/packs", bad)).status).toBe(400);
    const absent = await post(url + "/api/rooms", {
      name: "房主",
      fanCards: ["mod-0123456789abcdef-one"],
    });
    expect(absent.status).toBe(400);
    expect(absent.body.error).toContain("卡包");
  });
  it("没装过卡包的人也能加入；房间重启后接着打", async () => {
    const database = join(
      mkdtempSync(join(tmpdir(), "nomad-pack-")),
      "r.sqlite",
    );
    const { app, url } = await start(database);
    const p = pack();
    await post(url + "/api/packs", p);
    const host = await post(url + "/api/rooms", {
      name: "房主",
      fanCards: idsOf(p),
    });
    expect(host.status).toBe(201);
    expect(host.body.room.fanCards).toEqual(idsOf(p));
    const guest = await post(`${url}/api/rooms/${host.body.room.id}/join`, {
      name: "访客",
    });
    expect(guest.status).toBeLessThan(300);
    const room = app.store.get(host.body.room.id)!;
    room.game = createGame(room.seats, { seed: 9, fanCards: room.fanCards });
    expect(room.game.players[0].hand).toContain(`fan-m${packHash(p)}-liskarm`);
    app.store.save(room);
    await running.pop()!.close();
    const after = JSON.parse(
      execFileSync(
        process.execPath,
        [resolve("tests/fixtures/pack-restart.mjs"), database, room.id],
        { encoding: "utf8" },
      )
        .trim()
        .split("\n")
        .at(-1)!,
    );
    expect(after).toEqual({ end: "finished", cards: idsOf(p) });
  }, 30000);
  it("人机线程从请求里认识卡包", async () => {
    const { url } = await start();
    const p = pack();
    await post(url + "/api/packs", p);
    const pool = new BotPool({ size: 1 });
    running.push(pool);
    const game = createGame(
      ["a", "b"].map((id) => ({ id, name: id })),
      { seed: 9, fanCards: idsOf(p) },
    );
    const actor = game.players.find(
      (v) => projectView(game, v.id).actions.length,
    )!;
    const plan = await pool.plan({
      game,
      playerId: actor.id,
      profile: { persona: "balanced", difficulty: "hard" },
      roomId: "pack",
      packs: [{ hash: packHash(p), cards: p.cards }],
    });
    expect(plan).toBeTruthy();
  }, 30000);
});
