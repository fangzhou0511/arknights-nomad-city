import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { createGameServer } from "../apps/server/src/server.ts";
import { MAX_SAVES } from "../apps/server/src/store.ts";
import { StateReceiver } from "../packages/shared/state-sync.ts";

type App = ReturnType<typeof createGameServer>;
const running: App[] = [];
afterEach(async () => {
  for (const app of running.splice(0)) await app.close();
});

async function start() {
  const app = createGameServer({ database: ":memory:" });
  running.push(app);
  await new Promise<void>((r) => app.http.listen(0, "127.0.0.1", r));
  const { port } = app.http.address() as { port: number };
  return {
    app,
    url: `http://127.0.0.1:${port}`,
    ws: `ws://127.0.0.1:${port}/ws`,
  };
}
async function post(url: string, data: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return { status: response.status, body: await response.json() };
}
type Seat = Awaited<ReturnType<typeof client>>;
async function client(address: string, roomId: string, token: string) {
  const ws = new WebSocket(address);
  const states = new StateReceiver<any>();
  const inbox: any[] = [];
  const waiters: { test: (m: any) => boolean; done: (m: any) => void }[] = [];
  let latest: any = null;
  let app: App | null = null;
  ws.on("message", (raw) => {
    const frame = JSON.parse(raw.toString());
    const room = states.receive(frame);
    if (room) latest = room;
    const item = room ? { type: "state", room } : frame;
    const i = waiters.findIndex((w) => w.test(item));
    if (i >= 0) waiters.splice(i, 1)[0].done(item);
    else inbox.push(item);
  });
  await new Promise((r) => ws.once("open", r));
  ws.send(JSON.stringify({ type: "hello", roomId, token }));
  const next = (test: (m: any) => boolean) => {
    const i = inbox.findIndex(test);
    if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
    return new Promise<any>((done, fail) => {
      const timer = setTimeout(() => fail(new Error("timed out")), 5000);
      waiters.push({
        test,
        done: (m) => {
          clearTimeout(timer);
          done(m);
        },
      });
    });
  };
  await next((m) => m.type === "state");
  /** Sends a room message and returns its ack or error. */
  const act = async (
    type: string,
    extra: Record<string, unknown> = {},
    revision = app ? app.store.get(roomId)!.revision : latest.revision,
  ) => {
    const requestId = randomUUID();
    ws.send(JSON.stringify({ type, ...extra, requestId, revision }));
    return next(
      (m) =>
        (m.type === "ack" || m.type === "error") && m.requestId === requestId,
    );
  };
  /** The room as this seat sees it once it has caught up. */
  const room = async () => {
    const at = app!.store.get(roomId)!.revision;
    while (!latest || latest.revision < at)
      await next((m) => m.type === "state");
    return latest;
  };
  return {
    ws,
    next,
    act,
    room,
    bind(server: App) {
      app = server;
    },
  };
}

/** A two-player game in progress with both players online. */
async function table() {
  const server = await start();
  const host = await post(`${server.url}/api/rooms`, { name: "房主" });
  const id: string = host.body.room.id;
  const friend = await post(`${server.url}/api/rooms/${id}/join`, {
    name: "朋友",
  });
  const a = await client(server.ws, id, host.body.token);
  const b = await client(server.ws, id, friend.body.token);
  a.bind(server.app);
  b.bind(server.app);
  for (const c of [a, b]) await c.act("ready", { ready: true });
  expect((await a.act("start")).type).toBe("ack");
  const stored = () => server.app.store.get(id)!;
  return { server, id, a, b, stored };
}
const away = async (c: Seat) => {
  c.ws.close();
  await new Promise((r) => setTimeout(r, 100));
};

describe("结束游戏与存档", () => {
  it("任何玩家都能保存，房内所有人看到同一份存档列表", async () => {
    const { a, b, stored } = await table();
    const saved = await b.act("save-game");
    expect(saved.type).toBe("ack");
    const seen = await a.room();
    expect(seen.saves).toHaveLength(1);
    expect(seen.saves[0]).toMatchObject({
      round: stored().game!.round,
      by: "朋友",
      scores: [
        { name: "房主", score: expect.any(Number) },
        { name: "朋友", score: expect.any(Number) },
      ],
    });
    expect(JSON.stringify(seen.saves)).not.toContain("tokenHash");
    expect(seen.saves[0].game).toBeUndefined();
  });

  it("存档不受棋局版本号影响，旧版本号也能保存", async () => {
    const { a, stored } = await table();
    const stale = stored().revision - 1;
    expect((await a.act("save-game", {}, stale)).type).toBe("ack");
  });

  it("房主结束时需在线玩家同意；同意后本局结束，不能再行动", async () => {
    const { a, b, stored } = await table();
    expect((await a.act("end-game")).type).toBe("ack");
    const asked = await b.room();
    expect(asked.vote).toMatchObject({ kind: "end", voters: [asked.me] });
    expect(stored().ended).toBeFalsy();
    expect(
      (await b.act("table-vote", { voteId: asked.vote.id, approve: true }))
        .type,
    ).toBe("ack");
    expect(stored().ended).toMatchObject({ by: "房主" });
    const after = await a.room();
    expect(after.ended).toBeTruthy();
    expect(after.vote).toBeNull();
    const move = after.game.actions[0];
    if (move) {
      const reply = await a.act("command", { command: move.command });
      expect(reply).toMatchObject({ type: "error", message: "本局已经结束" });
    }
  });

  it("有人拒绝时本局继续，房主看到原因", async () => {
    const { a, b, stored } = await table();
    await a.act("end-game");
    const asked = await b.room();
    await b.act("table-vote", { voteId: asked.vote.id, approve: false });
    expect(stored().ended).toBeFalsy();
    const host = await a.room();
    expect(host.vote).toBeNull();
    expect(host.voteResult.text).toBe("朋友 没有同意结束本局");
  });

  it("其他人都不在线时房主直接结束", async () => {
    const { a, b, stored } = await table();
    await away(b);
    expect((await a.act("end-game")).type).toBe("ack");
    expect(stored().ended).toMatchObject({ by: "房主" });
  });

  it("结束后读取存档恢复当时的对局", async () => {
    const { a, b, stored } = await table();
    await a.act("save-game");
    const save = (await a.room()).saves[0];
    const before = structuredClone(stored().game);
    const move = (await a.room()).game.actions[0];
    if (move) await a.act("command", { command: move.command });
    await away(b);
    await a.act("end-game");
    expect(stored().ended).toBeTruthy();
    expect((await a.act("load-save", { saveId: save.id })).type).toBe("ack");
    expect(stored().ended).toBeNull();
    expect(stored().game).toEqual(before);
  });

  it("对局进行中读取存档也要在线玩家同意", async () => {
    const { a, b, stored } = await table();
    await b.act("save-game");
    const save = (await a.room()).saves[0];
    await a.act("load-save", { saveId: save.id });
    const asked = await b.room();
    expect(asked.vote).toMatchObject({ kind: "load", saveId: save.id });
    expect(asked.vote.label).toBe(`读取第 ${save.round} 回合的存档`);
    await b.act("table-vote", { voteId: asked.vote.id, approve: true });
    expect(stored().vote).toBeNull();
    expect(stored().game!.round).toBe(save.round);
  });

  it("只有房主能结束或读取；只有房主或保存者能删除；存档位有上限", async () => {
    const { a, b, server, id } = await table();
    expect(await b.act("end-game")).toMatchObject({
      type: "error",
      message: "只有房主可以结束游戏",
    });
    await a.act("save-game");
    const save = (await b.room()).saves[0];
    expect(await b.act("load-save", { saveId: save.id })).toMatchObject({
      type: "error",
      message: "只有房主可以读取存档",
    });
    expect(await b.act("delete-save", { saveId: save.id })).toMatchObject({
      type: "error",
    });
    expect((await a.act("delete-save", { saveId: save.id })).type).toBe("ack");
    expect(server.app.store.saves(id)).toHaveLength(0);
    for (let i = 0; i < MAX_SAVES; i++)
      expect((await b.act("save-game")).type).toBe("ack");
    expect(await b.act("save-game")).toMatchObject({
      type: "error",
      message: `存档位已满（${MAX_SAVES} 个），请先删除一个旧存档`,
    });
  });

  it("人机对局结束后人机不再行动", async () => {
    const server = await start();
    const host = await post(`${server.url}/api/rooms`, { name: "独自拓荒" });
    const id: string = host.body.room.id;
    const a = await client(server.ws, id, host.body.token);
    a.bind(server.app);
    await a.act("add-bot");
    await a.act("ready", { ready: true });
    await a.act("start");
    expect((await a.act("end-game")).type).toBe("ack");
    const revision = server.app.store.get(id)!.revision;
    await new Promise((r) => setTimeout(r, 1500));
    expect(server.app.store.get(id)!.revision).toBe(revision);
    expect(server.app.store.get(id)!.ended).toBeTruthy();
  });

  it("公开房间信息只带结束状态，不带存档与请求", async () => {
    const { a, server, id } = await table();
    await a.act("save-game");
    const room = await (await fetch(`${server.url}/api/rooms/${id}`)).json();
    expect(room.ended).toBeNull();
    expect(room.saves).toBeUndefined();
    expect(room.vote).toBeUndefined();
  });
});
