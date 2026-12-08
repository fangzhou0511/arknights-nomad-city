import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGameServer } from "../apps/server/src/server.ts";
import { StateReceiver } from "../packages/shared/state-sync.ts";

type App = ReturnType<typeof createGameServer>;
const running: App[] = [];
afterEach(async () => {
  for (const app of running.splice(0)) await app.close();
});

async function start(database = ":memory:") {
  const app = createGameServer({ database });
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
async function gameWithFriendAway(database?: string) {
  const server = { ...(await start(database)), hostToken: "" };
  const host = await post(`${server.url}/api/rooms`, { name: "房主" });
  const id: string = host.body.room.id;
  server.hostToken = host.body.token;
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
  c.ws.close();
  return reply.type === "error";
}

/** A claim credential, made by the browser like a match credential. */
const newToken = () => randomBytes(32).toString("hex");
async function claim(
  url: string,
  roomId: string,
  token: string | null,
  method: "POST" | "GET" | "DELETE",
  body?: unknown,
) {
  const response = await fetch(`${url}/api/rooms/${roomId}/claim`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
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

  it("凭证由浏览器生成、经请求头传递，同意后成为席位凭证，旧凭证失效", async () => {
    const { server, id, a, friendSeat, oldToken } = await gameWithFriendAway();
    const token = newToken();
    const asked = await claim(server.url, id, token, "POST", {
      name: "换了名字",
      seatId: friendSeat,
    });
    expect(asked.status).toBe(202);
    expect(asked.body).toMatchObject({ state: "pending", approvers: ["房主"] });
    expect(JSON.stringify(asked.body)).not.toContain(token);
    const prompt = await a.next((m) => m.type === "seat-claim");
    expect(prompt).toMatchObject({ seatName: "朋友", claimant: "换了名字" });
    // Only the digest is stored, never the credential itself.
    const stored = server.app.store.db
      .prepare("SELECT token_hash, body FROM seat_claims")
      .all() as { token_hash: string; body: string }[];
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(token);
    // Asking again with the same credential reports, rather than reopens.
    expect(
      (
        await claim(server.url, id, token, "POST", {
          name: "换了名字",
          seatId: friendSeat,
        })
      ).status,
    ).toBe(202);
    expect((await claim(server.url, id, token, "GET")).body.state).toBe(
      "pending",
    );
    a.ws.send(
      JSON.stringify({
        type: "seat-claim-decision",
        requestId: prompt.requestId,
        approve: true,
      }),
    );
    await a.next((m) => m.type === "seat-claim-closed");
    const done = await claim(server.url, id, token, "GET");
    expect(done.body.state).toBe("approved");
    expect(done.body.room.me).toBe(friendSeat);
    expect(await rejected(server.ws, id, oldToken)).toBe(true);
    expect(await rejected(server.ws, id, token)).toBe(false);
    // The answer can be read again; it carries no credential.
    expect((await claim(server.url, id, token, "GET")).body.state).toBe(
      "approved",
    );
  });

  it("在线玩家拒绝时认领失败，席位凭证不变", async () => {
    const { server, id, a, friendSeat, oldToken } = await gameWithFriendAway();
    const token = newToken();
    await claim(server.url, id, token, "POST", {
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
    expect((await claim(server.url, id, token, "GET")).body.state).toBe(
      "denied",
    );
    expect(await rejected(server.ws, id, token)).toBe(true);
    expect(await rejected(server.ws, id, oldToken)).toBe(false);
  });

  it("申请人可以取消，房内玩家的确认框随之关闭", async () => {
    const { server, id, a, friendSeat, oldToken } = await gameWithFriendAway();
    const token = newToken();
    await claim(server.url, id, token, "POST", {
      name: "换了名字",
      seatId: friendSeat,
    });
    const prompt = await a.next((m) => m.type === "seat-claim");
    expect((await claim(server.url, id, token, "DELETE")).body.state).toBe(
      "cancelled",
    );
    expect(
      await a.next(
        (m) =>
          m.type === "seat-claim-closed" && m.requestId === prompt.requestId,
      ),
    ).toBeTruthy();
    expect(await rejected(server.ws, id, oldToken)).toBe(false);
  });

  it("多人对局没有其他真人在线时不能直接接管", async () => {
    const { server, id, a, friendSeat, oldToken } = await gameWithFriendAway();
    a.ws.close();
    await new Promise((r) => setTimeout(r, 100));
    const asked = await claim(server.url, id, newToken(), "POST", {
      name: "换了名字",
      seatId: friendSeat,
    });
    expect(asked.status).toBe(409);
    expect(asked.body.error).toContain("其他玩家在线确认");
    expect(await rejected(server.ws, id, oldToken)).toBe(false);
  });

  it("只有一位真人的人机对局不能凭房间码接管，原凭证仍可继续", async () => {
    const server = await start();
    const host = await post(`${server.url}/api/rooms`, { name: "独自拓荒" });
    const id: string = host.body.room.id;
    const a = await client(server.ws, id, host.body.token);
    await a.next((m) => m.type === "state");
    const send = async (message: Record<string, unknown>) => {
      const requestId = randomUUID();
      a.ws.send(
        JSON.stringify({
          ...message,
          requestId,
          revision: server.app.store.get(id)!.revision,
        }),
      );
      await a.next((m) => m.type === "ack" && m.requestId === requestId);
    };
    await send({ type: "add-bot" });
    await send({ type: "ready", ready: true });
    await send({ type: "start" });
    a.ws.close();
    await new Promise((r) => setTimeout(r, 100));
    const seat = server.app.store.get(id)!.seats.find((s) => !s.bot)!.id;
    const token = newToken();
    const taken = await claim(server.url, id, token, "POST", {
      name: "换了设备",
      seatId: seat,
    });
    expect(taken.status).toBe(403);
    expect(taken.body.error).toContain("原席位凭证");
    expect(taken.body.room).toBeUndefined();
    expect(await rejected(server.ws, id, token)).toBe(true);
    expect(await rejected(server.ws, id, host.body.token)).toBe(false);
  });

  it("再次交接后旧认领凭证无法从查询、取消或重新申请中读取私牌", async () => {
    const { server, id, a, friendSeat } = await gameWithFriendAway();
    const old = newToken(),
      current = newToken();
    for (const token of [old, current]) {
      await claim(server.url, id, token, "POST", {
        name: "朋友",
        seatId: friendSeat,
      });
      const prompt = await a.next((m) => m.type === "seat-claim");
      a.ws.send(
        JSON.stringify({
          type: "seat-claim-decision",
          requestId: prompt.requestId,
          approve: true,
        }),
      );
      await a.next(
        (m) =>
          m.type === "seat-claim-closed" && m.requestId === prompt.requestId,
      );
      const reply = await claim(server.url, id, token, "GET");
      expect(reply.body.state).toBe("approved");
      expect(
        reply.body.room.game.players.find((p: any) => p.id === friendSeat).hand
          .length,
      ).toBeGreaterThan(0);
    }
    for (const method of ["GET", "DELETE", "POST"] as const) {
      const reply = await claim(
        server.url,
        id,
        old,
        method,
        method === "POST"
          ? { name: "旧持有者", seatId: friendSeat }
          : undefined,
      );
      expect(reply.body.room).toBeUndefined();
      expect(reply.body.state).not.toBe("approved");
    }
    expect((await claim(server.url, id, current, "GET")).body.state).toBe(
      "approved",
    );
  });

  it("从旧版本保留的 approved 记录也必须匹配当前席位凭证", async () => {
    const { server, id, a, friendSeat } = await gameWithFriendAway();
    const token = newToken();
    await claim(server.url, id, token, "POST", {
      name: "朋友",
      seatId: friendSeat,
    });
    const prompt = await a.next((m) => m.type === "seat-claim");
    a.ws.send(
      JSON.stringify({
        type: "seat-claim-decision",
        requestId: prompt.requestId,
        approve: true,
      }),
    );
    await a.next((m) => m.type === "seat-claim-closed");
    const room = server.app.store.get(id)!;
    room.seats.find((s) => s.id === friendSeat)!.tokenHash = "f".repeat(64);
    server.app.store.save(room);
    const reply = await claim(server.url, id, token, "GET");
    expect(reply.body).toEqual({ state: "expired" });
  });

  it("服务重启后待确认的认领仍在，重新上线的玩家会收到并可同意", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nomad-claim-"));
    const database = join(dir, "rooms.sqlite");
    try {
      const { server, id, a, friendSeat } = await gameWithFriendAway(database);
      const hostToken = server.hostToken;
      const token = newToken();
      await claim(server.url, id, token, "POST", {
        name: "换了名字",
        seatId: friendSeat,
      });
      await a.next((m) => m.type === "seat-claim");
      a.ws.close();
      await server.app.close();
      running.splice(running.indexOf(server.app), 1);
      const again = await start(database);
      expect((await claim(again.url, id, token, "GET")).body.state).toBe(
        "pending",
      );
      const host = await client(again.ws, id, hostToken);
      const prompt = await host.next((m) => m.type === "seat-claim");
      host.ws.send(
        JSON.stringify({
          type: "seat-claim-decision",
          requestId: prompt.requestId,
          approve: true,
        }),
      );
      await host.next((m) => m.type === "seat-claim-closed");
      expect((await claim(again.url, id, token, "GET")).body.state).toBe(
        "approved",
      );
      expect(await rejected(again.ws, id, token)).toBe(false);
      host.ws.close();
      await again.app.close();
      running.splice(running.indexOf(again.app), 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("缺少凭证、在线席位、未开局房间与他人凭证都被拒绝", async () => {
    const { server, id, a, friendSeat } = await gameWithFriendAway();
    const hostSeat = server.app.store
      .get(id)!
      .seats.find((s) => s.name === "房主")!.id;
    expect(
      (
        await claim(server.url, id, null, "POST", {
          name: "陌生人",
          seatId: friendSeat,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await claim(server.url, id, "short", "POST", {
          name: "陌生人",
          seatId: friendSeat,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await claim(server.url, id, newToken(), "POST", {
          name: "陌生人",
          seatId: hostSeat,
        })
      ).status,
    ).toBe(409);
    await claim(server.url, id, newToken(), "POST", {
      name: "陌生人",
      seatId: friendSeat,
    });
    await a.next((m) => m.type === "seat-claim");
    // Someone else's credential finds nothing.
    expect((await claim(server.url, id, newToken(), "GET")).body.state).toBe(
      "expired",
    );
    const lobby = await post(`${server.url}/api/rooms`, { name: "新房主" });
    expect(
      (
        await claim(server.url, lobby.body.room.id, newToken(), "POST", {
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
