import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { createGameServer } from "../apps/server/src/server.ts";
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

async function client(address: string, roomId: string, token: string) {
  const ws = new WebSocket(address);
  const states = new StateReceiver<any>();
  const inbox: any[] = [];
  const waiters: { test: (m: any) => boolean; done: (m: any) => void }[] = [];
  ws.on("message", (raw) => {
    const frame = JSON.parse(raw.toString());
    const room = states.receive(frame);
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
  return { ws, next };
}

/** A two-seat game in progress; the friend's connection is closed. */
async function gameWithFriendAway() {
  const server = await start();
  const host = await post(`${server.url}/api/rooms`, { name: "房主" });
  const id: string = host.body.room.id;
  const friend = await post(`${server.url}/api/rooms/${id}/join`, {
    name: "朋友",
  });
  const a = await client(server.ws, id, host.body.token);
  const b = await client(server.ws, id, friend.body.token);
  await a.next((m) => m.type === "state");
  await b.next((m) => m.type === "state");
  for (const c of [a, b]) {
    const revision = server.app.store.get(id)!.revision;
    const requestId = randomUUID();
    c.ws.send(
      JSON.stringify({ type: "ready", ready: true, requestId, revision }),
    );
    await c.next((m) => m.type === "ack" && m.requestId === requestId);
  }
  const requestId = randomUUID();
  a.ws.send(
    JSON.stringify({
      type: "start",
      requestId,
      revision: server.app.store.get(id)!.revision,
    }),
  );
  await a.next((m) => m.type === "ack" && m.requestId === requestId);
  b.ws.close();
  await new Promise((r) => setTimeout(r, 100));
  const friendSeat = server.app.store
    .get(id)!
    .seats.find((s) => s.name === "朋友")!.id;
  return { server, id, a, friendSeat, oldToken: friend.body.token as string };
}

async function rejected(address: string, roomId: string, token: string) {
  const c = await client(address, roomId, token);
  const reply = await c.next((m) => m.type === "error" || m.type === "state");
  return reply.type === "error";
}

describe("对局中认领席位", () => {
  it("新浏览器加入已开局房间时列出可认领的离线席位", async () => {
    const { server, id, friendSeat } = await gameWithFriendAway();
    const joined = await post(`${server.url}/api/rooms/${id}/join`, {
      name: "换了名字",
    });
    expect(joined.status).toBe(409);
    expect(joined.body.claimable).toEqual([{ id: friendSeat, name: "朋友" }]);
  });

  it("在线玩家同意后换发新凭证，旧凭证失效", async () => {
    const { server, id, a, friendSeat, oldToken } = await gameWithFriendAway();
    const asked = await post(`${server.url}/api/rooms/${id}/claim`, {
      name: "换了名字",
      seatId: friendSeat,
    });
    expect(asked.status).toBe(202);
    expect(asked.body.approvers).toEqual(["房主"]);
    const prompt = await a.next((m) => m.type === "seat-claim");
    expect(prompt).toMatchObject({ seatName: "朋友", claimant: "换了名字" });
    const poll = () =>
      post(`${server.url}/api/rooms/${id}/claim/${asked.body.requestId}`, {
        secret: asked.body.secret,
      });
    expect((await poll()).status).toBe(202);
    a.ws.send(
      JSON.stringify({
        type: "seat-claim-decision",
        requestId: prompt.requestId,
        approve: true,
      }),
    );
    await a.next((m) => m.type === "seat-claim-closed");
    const done = await poll();
    expect(done.status).toBe(200);
    expect(done.body.room.me).toBe(friendSeat);
    expect(await rejected(server.ws, id, oldToken)).toBe(true);
    expect(await rejected(server.ws, id, done.body.token)).toBe(false);
    // The answer is handed out once.
    expect((await poll()).status).toBe(404);
  });

  it("在线玩家拒绝时认领失败，席位凭证不变", async () => {
    const { server, id, a, friendSeat, oldToken } = await gameWithFriendAway();
    const asked = await post(`${server.url}/api/rooms/${id}/claim`, {
      name: "陌生人",
      seatId: friendSeat,
    });
    const prompt = await a.next((m) => m.type === "seat-claim");
    a.ws.send(
      JSON.stringify({
        type: "seat-claim-decision",
        requestId: prompt.requestId,
        approve: false,
      }),
    );
    await a.next((m) => m.type === "seat-claim-closed");
    const done = await post(
      `${server.url}/api/rooms/${id}/claim/${asked.body.requestId}`,
      { secret: asked.body.secret },
    );
    expect(done.status).toBe(403);
    expect(await rejected(server.ws, id, oldToken)).toBe(false);
  });

  it("房内没有其他真人在线时直接接管", async () => {
    const { server, id, a, friendSeat } = await gameWithFriendAway();
    a.ws.close();
    await new Promise((r) => setTimeout(r, 100));
    const claimed = await post(`${server.url}/api/rooms/${id}/claim`, {
      name: "换了名字",
      seatId: friendSeat,
    });
    expect(claimed.status).toBe(200);
    expect(claimed.body.room.me).toBe(friendSeat);
    expect(await rejected(server.ws, id, claimed.body.token)).toBe(false);
  });

  it("不能认领在线席位、未开局房间，也不能用错的密钥取结果", async () => {
    const { server, id, a } = await gameWithFriendAway();
    const hostSeat = server.app.store
      .get(id)!
      .seats.find((s) => s.name === "房主")!.id;
    expect(
      (
        await post(`${server.url}/api/rooms/${id}/claim`, {
          name: "陌生人",
          seatId: hostSeat,
        })
      ).status,
    ).toBe(409);
    const asked = await post(`${server.url}/api/rooms/${id}/claim`, {
      name: "陌生人",
      seatId: server.app.store.get(id)!.seats.find((s) => s.name === "朋友")!
        .id,
    });
    await a.next((m) => m.type === "seat-claim");
    expect(
      (
        await post(
          `${server.url}/api/rooms/${id}/claim/${asked.body.requestId}`,
          { secret: "wrong-secret-value" },
        )
      ).status,
    ).toBe(404);
    const lobby = await post(`${server.url}/api/rooms`, { name: "新房主" });
    expect(
      (
        await post(`${server.url}/api/rooms/${lobby.body.room.id}/claim`, {
          name: "陌生人",
          seatId: lobby.body.room.seats[0].id,
        })
      ).status,
    ).toBe(409);
  });

  it("公开房间信息带上当前回合", async () => {
    const { server, id } = await gameWithFriendAway();
    const room = await (await fetch(`${server.url}/api/rooms/${id}`)).json();
    expect(room.round).toBe(1);
    expect(JSON.stringify(room)).not.toContain("tokenHash");
  });
});
