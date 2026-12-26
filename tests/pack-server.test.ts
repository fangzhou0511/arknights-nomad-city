import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { RoomClient } from "./fixtures/room-client.ts";
import { loadedPack, moduleId } from "../packages/rules/src/mods/register.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import { sharePacks, usePack } from "../apps/web/src/card-packs.ts";
import { installed, defaults, saveWorkshop } from "../apps/web/src/diy.ts";
import { FAN_CARDS } from "../packages/shared/fan-cards.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BotPool } from "../apps/server/src/bot-pool.ts";
import { createGameServer } from "../apps/server/src/server.ts";
import type { ServerOptions } from "../apps/server/src/server.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import { packHash, type CardPack } from "../packages/rules/src/mods/pack.ts";
import { fromOfficial, emptyPack } from "../apps/web/src/creator/model.ts";

type App = ReturnType<typeof createGameServer>;
const running: { close(): Promise<unknown> }[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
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
  it("32 包一次建房，第二次不开重复上传，未装包的访客能收到同步", async () => {
    const { url } = await start();
    const items = Array.from({ length: 32 }, () => ({
      ...pack(),
      cards: [EXAMPLES["role-221"]],
    }));
    const ids = items.map((p) => moduleId(usePack(p), p.cards[0].id));
    const actual = globalThis.fetch;
    let uploads = 0;
    vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
      if (path === "/api/packs") uploads++;
      return actual(new URL(path, url), init);
    });
    await sharePacks(ids);
    await sharePacks(ids);
    expect(uploads).toBe(32);
    expect(
      (await post(url + "/api/packs/check", { hashes: ["bad"] })).status,
    ).toBe(400);
    const made = await post(url + "/api/rooms", {
      name: "房主",
      fanCards: ids,
    });
    expect(made.status).toBe(201);
    const roomId = made.body.room.id;
    const host = new RoomClient(url, roomId, made.body.token);
    running.push({ close: async () => host.close() });
    await host.until(() => true);
    const guest = await post(url + "/api/rooms/" + roomId + "/join", {
      name: "访客",
    });
    expect(guest.body.room.fanCards).toEqual(ids);
    expect(
      (await host.until((room) => room.seats.length === 2)).fanCards,
    ).toEqual(ids);
  }, 30000);
  it("清理闲置包时同步释放规则和图片，保留房间及上传中引用的包", async () => {
    const { app, url } = await start();
    const [idle, active, pending] = [pack(), pack(), pack()];
    const [hash, live, hold] = [idle, active, pending].map(
      (p) => app.store.packs.add(JSON.stringify(p)).hash,
    );
    expect(loadedPack(hash)?.images).toEqual({});
    expect(app.store.packs.picture(hash, "face")).toBeTruthy();
    const made = await post(url + "/api/rooms", {
      name: "甲",
      fanCards: idsOf(active),
    });
    expect(made.status).toBe(201);
    const db = app.store.db;
    db.exec("UPDATE packs SET created_at=0");
    for (let i = 0; i < 197; i++)
      db.prepare("INSERT INTO packs VALUES(?,?,0)").run("test" + i, "{}");
    expect(app.store.packs.missing([hold])).toEqual([]);
    await post(url + "/api/packs", pack());
    expect(app.store.packs.has(hash)).toBe(false);
    expect(loadedPack(hash)).toBeUndefined();
    expect(FAN_CARDS.some((c) => idsOf(idle).includes(c.id))).toBe(false);
    expect(app.store.packs.picture(hash, "face")).toBeUndefined();
    expect(app.store.packs.has(live)).toBe(true);
    expect(app.store.packs.has(hold)).toBe(true);
    expect(
      (await post(url + "/api/rooms", { name: "乙", fanCards: idsOf(idle) }))
        .status,
    ).toBe(400);
    await post(url + "/api/packs", idle);
    expect(
      (await post(url + "/api/rooms", { name: "丙", fanCards: idsOf(idle) }))
        .body.room.fanCards,
    ).toEqual(idsOf(idle));
  });
  it("不同剧本同时安装，开房只选启用的，库存保留全部", () => {
    let saved: string | null = null;
    vi.stubGlobal("localStorage", {
      getItem: () => saved,
      setItem: (_: string, v: string) => (saved = v),
    });
    const packs = (["fair", "race"] as const).map((name) => {
      const card = SCENARIO_EXAMPLES[name];
      const hash = usePack({ ...emptyPack(name), cards: [card] });
      return {
        name,
        format: "nomad-diy/1" as const,
        cards: [moduleId(hash, card.id)],
      };
    });
    saveWorkshop({
      packs,
      enabled: ["fair"],
      recent: [],
      presets: [],
      stars: [],
    });
    expect(defaults()).toEqual(packs[0].cards);
    expect(installed()).toEqual(packs.flatMap((p) => p.cards));
  });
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
    const request = {
      game,
      playerId: actor.id,
      profile: { persona: "balanced", difficulty: "hard" },
      roomId: "pack",
      packs: [{ hash: packHash(p), cards: p.cards }],
    } satisfies Parameters<BotPool["plan"]>[0];
    const plan = await pool.plan(request);
    // The same worker switches to a non-mod game, then loads the custom cards again.
    const plain = createGame(
      game.players.map(({ id, name }) => ({ id, name })),
      { seed: 9 },
    );
    const next = plain.players.find(
      (p) => projectView(plain, p.id).actions.length,
    )!;
    expect(
      (
        await pool.plan({
          ...request,
          roomId: "plain",
          game: plain,
          playerId: next.id,
          packs: [],
        })
      ).action,
    ).toBeTruthy();
    const again = await pool.plan(request);
    expect(() =>
      applyCommand(game, actor.id, again.action!.command),
    ).not.toThrow();
    expect(plan.action).toBeTruthy();
    expect(
      projectView(game, actor.id).actions.map((a) => a.command),
    ).toContainEqual(plan.action!.command);
    expect(() =>
      applyCommand(game, actor.id, plan.action!.command),
    ).not.toThrow();
  }, 30000);
});
