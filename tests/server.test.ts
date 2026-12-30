import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createGameServer } from "../apps/server/src/server.ts";
import type { ServerOptions } from "../apps/server/src/server.ts";
import {
  createGame,
  applyCommand,
  getParallelChoiceToken,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  rolePlanning,
  harvestPlanning,
  chooseFor,
} from "./fixtures/parallel.ts";
import { RoomStore } from "../apps/server/src/store.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { StateReceiver } from "../packages/shared/state-sync.ts";
import { chatCooldown, type ChatLine } from "../packages/shared/chat.ts";
import { deflateRawSync } from "node:zlib";
type App = ReturnType<typeof createGameServer>;
const running: App[] = [];
afterEach(async () => {
  for (const app of running.splice(0)) await app.close();
});
async function start(database = ":memory:", options: ServerOptions = {}) {
  const app = createGameServer({ ...options, database });
  running.push(app);
  await new Promise<void>((r) => app.http.listen(0, "127.0.0.1", r));
  const address = app.http.address() as { port: number };
  return {
    app,
    url: `http://127.0.0.1:${address.port}`,
    ws: `ws://127.0.0.1:${address.port}/ws`,
  };
}
async function post(
  url: string,
  data: unknown,
  headers: Record<string, string> = {},
) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(data),
  });
  return { status: response.status, body: await response.json() };
}
async function client(
  address: string,
  roomId: string,
  token: string,
  headers: Record<string, string> = {},
  perMessageDeflate = true,
  stateSync = false,
) {
  const ws = new WebSocket(address, { headers, perMessageDeflate });
  const states = new StateReceiver<any>();
  const frames: any[] = [];
  const inbox: any[] = [];
  const waiters: {
    predicate: (m: any) => boolean;
    resolve: (m: any) => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }[] = [];
  ws.on("message", (raw) => {
    const frame = JSON.parse(raw.toString());
    frames.push(frame);
    const room = states.receive(frame);
    const item = room ? { type: "state", room } : frame;
    const index = waiters.findIndex((w) => w.predicate(item));
    if (index >= 0) {
      const w = waiters.splice(index, 1)[0];
      clearTimeout(w.timer);
      w.resolve(item);
    } else inbox.push(item);
  });
  await new Promise((r) => ws.once("open", r));
  ws.send(
    JSON.stringify({
      type: "hello",
      roomId,
      token,
      ...(stateSync ? { stateSync: 1 } : {}),
    }),
  );
  function next(predicate: (m: any) => boolean) {
    const i = inbox.findIndex(predicate);
    if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
    return new Promise<any>((resolve, reject) => {
      const w = {
        predicate,
        resolve,
        reject,
        timer: setTimeout(() => {
          const i = waiters.indexOf(w);
          if (i >= 0) waiters.splice(i, 1);
          reject(new Error("WebSocket message timed out"));
        }, 5000),
      };
      waiters.push(w);
    });
  }
  return { ws, next, frames };
}
describe("房间服务", () => {
  it("首次中英文问候只触发一轮错峰答复，重连与服务重启不重发", async () => {
    const db = join(mkdtempSync(join(tmpdir(), "nomad-hello-")), "test.sqlite");
    const first = await start(db, { botDelayMs: 60000 });
    const create = async (name: string) => {
      const { room: view, token } = (
        await post(first.url + "/api/rooms", { name })
      ).body;
      const room = first.app.store.get(view.id)!;
      for (let i = 1; i <= 3; i++)
        room.seats.push({
          id: randomUUID(),
          bot: true,
          name: "搭档" + i,
          tokenHash: "",
          ready: true,
        });
      room.game = createGame(room.seats, { seed: 12 });
      first.app.store.save(room);
      const c = await client(first.ws, room.id, token);
      await c.next((m) => m.type === "state");
      return { room, token, c };
    };
    const a = await create("甲"),
      b = await create("乙");
    const say = (text: string) => JSON.stringify({ type: "chat", text });
    a.c.ws.send(say("hello there"));
    await a.c.next((m) => m.type === "chat");
    expect(
      first.app.store.db
        .prepare("SELECT 1 FROM metadata WHERE key=?")
        .get("chat:greeted:" + a.room.id),
    ).toBeUndefined();
    a.c.ws.send(say("  HeLLo! "));
    b.c.ws.send(say("你好～"));
    b.c.ws.send(say("hello"));
    await Promise.all(
      [a, b].map(async ({ room, c }) => {
        const replies: ChatLine[] = [];
        for (let i = 0; i < 3; i++)
          replies.push(
            (
              await c.next(
                (m) =>
                  m.type === "chat" && m.line.playerId !== room.seats[0].id,
              )
            ).line,
          );
        expect(replies.map((l) => l.playerId)).toEqual(
          room.seats.slice(1).map((s) => s.id),
        );
        expect(new Set(replies.map((l) => l.text)).size).toBe(3);
        expect(replies[0].text).toMatch(room === a.room ? /^Hello/ : /^你好/);
        expect(replies[2].at - replies[0].at).toBeGreaterThan(1300);
        expect(first.app.store.get(room.id)!.revision).toBe(room.revision);
      }),
    );
    const back = await client(first.ws, b.room.id, b.token);
    expect(
      (await back.next((m) => m.type === "chat-history")).lines,
    ).toHaveLength(5);
    await first.app.close();
    running.splice(running.indexOf(first.app), 1);
    const second = await start(db, { botDelayMs: 60000 });
    const again = await client(second.ws, a.room.id, a.token);
    await again.next((m) => m.type === "state");
    again.ws.send(say("你好"));
    await again.next((m) => m.type === "chat");
    await new Promise((r) => setTimeout(r, 1550));
    expect(again.frames.filter((m) => m.type === "chat")).toHaveLength(1);
  }, 15000);
  it("同席相隔恰好 5 秒不算连发，冷却只从第二条起算", () => {
    const message = (at: number, playerId = "a"): ChatLine => ({
      id: String(at),
      playerId,
      name: playerId,
      text: "你好",
      at,
    });
    const history = [message(0), message(3000, "b"), message(4999)];
    expect(chatCooldown(history, "a", 4999)).toBe(5000);
    expect(chatCooldown(history, "b", 5000)).toBe(0);
    expect(chatCooldown(history, "a", 9998)).toBe(1);
    expect(chatCooldown(history, "a", 9999)).toBe(0);
    expect(chatCooldown([...history, message(9999)], "a", 9999)).toBe(0);
    expect(chatCooldown([message(0), message(5000)], "a", 5000)).toBe(0);
  });
  it("聊天核验发言席位、隔离房间并在重连后恢复，不改写对局", async () => {
    const server = await start();
    const create = async (name: string) =>
      (await post(server.url + "/api/rooms", { name })).body;
    const host = await create("房主");
    const guest = (
      await post(server.url + "/api/rooms/" + host.room.id + "/join", {
        name: "好友",
      })
    ).body;
    const other = await create("旁桌");
    const room = server.app.store.get(host.room.id)!;
    room.game = createGame(room.seats, { seed: 12 });
    server.app.store.save(room);
    const saved = server.app.store.get(room.id)!;
    const connect = async (id: string, token: string) => {
      const conn = await client(server.ws, id, token);
      await conn.next((m) => m.type === "state");
      return conn;
    };
    const a = await connect(room.id, host.token);
    const b = await connect(room.id, guest.token);
    const outside = await connect(other.room.id, other.token);
    a.ws.send(JSON.stringify({ type: "chat", text: "x".repeat(121) }));
    expect((await a.next((m) => m.type === "error")).message).toContain("120");
    a.ws.send(
      JSON.stringify({
        type: "chat",
        text: "  下一轮见！ ",
        name: "好友",
        playerId: room.seats[1].id,
      }),
    );
    const { line } = await b.next((m) => m.type === "chat");
    expect(line).toMatchObject({
      text: "下一轮见！",
      name: "房主",
      playerId: room.seats[0].id,
    });
    expect((await a.next((m) => m.type === "chat")).line).toEqual(line);
    const say = (text: string) => JSON.stringify({ type: "chat", text });
    a.ws.send(say("第二条"));
    expect((await a.next((m) => m.type === "chat-cooldown")).cooldownMs).toBe(
      5000,
    );
    const second = (await b.next((m) => m.type === "chat")).line;
    expect(second.text).toBe("第二条");
    a.ws.send(say("第三条"));
    expect(
      (await a.next((m) => m.type === "chat-cooldown")).cooldownMs,
    ).toBeGreaterThan(0);
    b.ws.send(say("好友正常发言"));
    const reply = (await b.next((m) => m.type === "chat")).line;
    expect(reply.text).toBe("好友正常发言");
    const back = await connect(room.id, host.token);
    const history = await back.next((m) => m.type === "chat-history");
    expect(history.cooldownMs).toBeGreaterThan(0);
    back.ws.send(say("重连后仍在冷却"));
    expect(
      (await back.next((m) => m.type === "chat-cooldown")).cooldownMs,
    ).toBeLessThanOrEqual(history.cooldownMs);
    const reconnect = await connect(room.id, guest.token);
    expect(
      await reconnect.next((m) => m.type === "chat-history"),
    ).toMatchObject({
      lines: [line, second, reply],
      cooldownMs: 0,
    });
    expect(outside.frames.some((m) => m.type.startsWith("chat"))).toBe(false);
    expect(server.app.store.get(room.id)).toMatchObject({
      revision: saved.revision,
      game: saved.game,
    });
  });
  it("整组退回角色只保存一次，拒绝部分请求且重连恢复一致", async () => {
    const database = join(
      mkdtempSync(join(tmpdir(), "nomad-batch-")),
      "rooms.sqlite",
    );
    const server = await start(database);
    const host = (
      await post(`${server.url}/api/rooms`, {
        name: "多选房主",
        oripathy: true,
        expert: false,
      })
    ).body;
    const guest = (
      await post(`${server.url}/api/rooms/${host.room.id}/join`, {
        name: "朋友",
      })
    ).body;
    const room = server.app.store.get(host.room.id)!;
    let s = createGame(room.seats, { oripathy: true, expert: false, seed: 52 });
    for (let n = 0; s.decision?.kind !== "trim"; n++) {
      expect(n).toBeLessThan(100);
      s = applyCommand(s, s.decision!.playerId, {
        type: "choose",
        optionId: s.decision!.options[0].id,
      });
    }
    room.game = s;
    server.app.store.save(room);
    const a = await client(server.ws, room.id, host.token),
      b = await client(server.ws, room.id, guest.token);
    await a.next((m) => m.type === "state");
    await b.next((m) => m.type === "state");
    const ids = s.decision!.options.slice(0, 3).map((o) => o.id);
    const bad = {
      type: "command",
      requestId: randomUUID(),
      revision: room.revision,
      command: { type: "choose-many", optionIds: ids.slice(0, 2) },
    };
    a.ws.send(JSON.stringify(bad));
    expect((await a.next((m) => m.requestId === bad.requestId)).type).toBe(
      "error",
    );
    expect(server.app.store.get(room.id)!.game).toEqual(s);
    const good = {
      ...bad,
      requestId: randomUUID(),
      command: { type: "choose-many", optionIds: ids },
    };
    a.ws.send(JSON.stringify(good));
    expect((await a.next((m) => m.requestId === good.requestId)).type).toBe(
      "ack",
    );
    const saved = structuredClone(server.app.store.get(room.id)!);
    expect(saved.revision).toBe(room.revision + 1);
    expect(saved.game!.revision).toBe(s.revision + 1);
    expect(saved.game!.players[0].privateRemoved).toEqual(ids);
    const friend = await b.next(
      (m) => m.type === "state" && m.room.revision === saved.revision,
    );
    expect(friend.room.game.players[0].removed).toEqual([]);
    a.ws.send(JSON.stringify(good));
    expect((await a.next((m) => m.requestId === good.requestId)).revision).toBe(
      saved.revision,
    );
    expect(server.app.store.get(room.id)!.game).toEqual(saved.game);
    a.ws.close();
    b.ws.close();
    await server.app.close();
    running.splice(running.indexOf(server.app), 1);
    const restored = await start(database),
      recovered = await client(restored.ws, room.id, host.token);
    await recovered.next((m) => m.type === "state");
    expect(restored.app.store.get(room.id)!.game).toEqual(saved.game);
    recovered.ws.close();
  });
  it("感染者首页配置经真实 WebSocket 开局，企业家选择保存并重启恢复", async () => {
    const directory = mkdtempSync(join(tmpdir(), "nomad-oripathy-"));
    const database = join(directory, "rooms.sqlite");
    const server = await start(database);
    const host = (
      await post(`${server.url}/api/rooms`, {
        name: "感染者房主",
        expansion: false,
        oripathy: true,
        expert: true,
      })
    ).body;
    expect(host.room).toMatchObject({
      oripathy: true,
      expert: true,
      expansion: true,
      rulesVersion: "oripathy-2024.1111",
    });
    const guest = (
      await post(`${server.url}/api/rooms/${host.room.id}/join`, {
        name: "感染者朋友",
      })
    ).body;
    const a = await client(server.ws, host.room.id, host.token),
      b = await client(server.ws, host.room.id, guest.token);
    await a.next((m) => m.type === "state");
    await b.next((m) => m.type === "state");
    async function send(seat: typeof a, type: string, extra = {}) {
      const requestId = randomUUID();
      const message = {
        type,
        requestId,
        revision: server.app.store.get(host.room.id)!.revision,
        ...extra,
      };
      seat.ws.send(JSON.stringify(message));
      const response = await seat.next((m) => m.requestId === requestId);
      expect(response.type).toBe("ack");
      return message;
    }
    await send(a, "ready", { ready: true });
    await send(b, "ready", { ready: true });
    await send(a, "start");
    // The server draws the starting seat; entrepreneurs are drafted from the
    // last seat in turn order, which with two players is the other seat.
    const started = server.app.store.get(host.room.id)!.game!;
    const [drafter, drafterId, drafterToken] =
      started.first === 0
        ? [b, guest.room.me, guest.token]
        : [a, host.room.me, host.token];
    expect(started.decision).toMatchObject({
      kind: "o:entrepreneur-draft",
      playerId: drafterId,
    });
    const command = await send(drafter, "command", {
      command: { type: "choose", optionId: "martin" },
    });
    const saved = structuredClone(server.app.store.get(host.room.id)!.game!);
    drafter.ws.send(JSON.stringify(command));
    expect(
      (await drafter.next((m) => m.requestId === command.requestId)).type,
    ).toBe("ack");
    expect(server.app.store.get(host.room.id)!.game).toEqual(saved);
    a.ws.close();
    b.ws.close();
    await server.app.close();
    running.splice(running.indexOf(server.app), 1);
    const restored = await start(database);
    const reconnected = await client(restored.ws, host.room.id, drafterToken);
    const snapshot = await reconnected.next((m) => m.type === "state");
    expect(restored.app.store.get(host.room.id)!.game).toEqual(saved);
    expect(
      snapshot.room.game.players.find((p: any) => p.id === drafterId).oripathy
        .blueprint,
    ).toHaveLength(9);
    expect(snapshot.room.game.decision.options).toEqual([]);
    expect(snapshot.room.game.actions).toEqual([]);
    expect(JSON.stringify(snapshot.room.game)).not.toContain('"randomState"');
    reconnected.ws.close();
  });
  it("只有房主可增删人机，重复添加只执行一次，开局后锁定席位", async () => {
    const server = await start(":memory:", { botDelayMs: 5 });
    const host = (await post(`${server.url}/api/rooms`, { name: "房主" })).body;
    const guest = (
      await post(`${server.url}/api/rooms/${host.room.id}/join`, {
        name: "朋友",
        bot: true,
      })
    ).body;
    expect(guest.room.seats[1].bot).toBeUndefined();
    const a = await client(server.ws, host.room.id, host.token);
    const b = await client(server.ws, host.room.id, guest.token);
    await a.next((m) => m.type === "state");
    await b.next((m) => m.type === "state");
    const request = async (seat: typeof a, type: string, extra = {}) => {
      const requestId = randomUUID();
      const message = {
        type,
        requestId,
        revision: server.app.store.get(host.room.id)!.revision,
        ...extra,
      };
      seat.ws.send(JSON.stringify(message));
      return {
        message,
        response: await seat.next((m) => m.requestId === requestId),
      };
    };
    expect((await request(b, "add-bot")).response.message).toContain(
      "只有房主",
    );
    const added = await request(a, "add-bot");
    expect(added.response.type).toBe("ack");
    a.ws.send(JSON.stringify(added.message));
    expect(
      (await a.next((m) => m.requestId === added.message.requestId)).revision,
    ).toBe(added.response.revision);
    let room = server.app.store.get(host.room.id)!;
    expect(room.seats.filter((s) => s.bot)).toHaveLength(1);
    await request(a, "remove-bot", {
      playerId: room.seats.find((s) => s.bot)!.id,
    });
    expect(server.app.store.get(host.room.id)!.seats).toHaveLength(2);
    expect(
      (await request(a, "add-bot", { persona: "tank" })).response.message,
    ).toContain("人机风格无效");
    await request(a, "add-bot", { persona: "aggressive", difficulty: "easy" });
    await request(a, "add-bot", { persona: "random", difficulty: "random" });
    room = server.app.store.get(host.room.id)!;
    expect(room.seats.filter((s) => s.bot).map((s) => s.botProfile)).toEqual([
      { persona: "aggressive", difficulty: "easy" },
      { persona: "random", difficulty: "random" },
    ]);
    const lobby = await a.next(
      (m) => m.type === "state" && m.room.seats.length === 4,
    );
    expect(
      lobby.room.seats.filter((s: any) => s.bot).map((s: any) => s.botStyle),
    ).toEqual([
      { persona: "aggressive", difficulty: "easy" },
      { persona: "random", difficulty: "random" },
    ]);
    expect((await request(a, "add-bot")).response.message).toContain("满员");
    await request(a, "ready", { ready: true });
    await request(b, "ready", { ready: true });
    expect((await request(a, "start")).response.type).toBe("ack");
    expect(
      (
        await request(a, "remove-bot", {
          playerId: room.seats.find((s) => s.bot)!.id,
        })
      ).response.message,
    ).toContain("开局后");
    const state = await a.next((m) => m.type === "state" && m.room.game);
    expect(
      state.room.seats
        .filter((s: any) => s.bot)
        .every(
          (s: any) => s.connected && s.ready && !s.tokenHash && !s.botMemory,
        ),
    ).toBe(true);
  });
  it("一位真人与人机经真实房间完成八回合，自动行动保存回执", async () => {
    const server = await start(":memory:", { botDelayMs: 1 });
    const host = (await post(`${server.url}/api/rooms`, { name: "真人" })).body;
    const seat = await client(server.ws, host.room.id, host.token);
    await seat.next((m) => m.type === "state");
    const send = async (type: string, extra = {}) => {
      const room = server.app.store.get(host.room.id)!;
      const requestId = randomUUID();
      seat.ws.send(
        JSON.stringify({
          type,
          requestId,
          revision: room.revision,
          ...(room.game?.parallel
            ? { choiceToken: getParallelChoiceToken(room.game, room.hostId) }
            : {}),
          ...extra,
        }),
      );
      return seat.next((m) => m.requestId === requestId);
    };
    await send("add-bot");
    await send("ready", { ready: true });
    await send("start");
    for (
      let n = 0;
      server.app.store.get(host.room.id)!.game!.phase !== "finished";
      n++
    ) {
      expect(n).toBeLessThan(5000);
      const room = server.app.store.get(host.room.id)!;
      const view = projectView(room.game!, room.hostId);
      const command = chooseBotCommand(view);
      if (command) {
        const result = await send("command", { command });
        expect(result.type === "ack" || result.message.includes("已更新")).toBe(
          true,
        );
      } else await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const room = server.app.store.get(host.room.id)!;
    expect(room.game!.finalScores).toHaveLength(2);
    const bot = room.seats.find((s) => s.bot)!;
    expect(
      Number(
        (
          server.app.store.db
            .prepare("SELECT COUNT(*) AS n FROM commands WHERE player_id=?")
            .get(bot.id) as { n: number }
        ).n,
      ),
    ).toBeGreaterThan(20);
    expect(
      projectView(room.game!, room.hostId).players.find((p) => p.id === bot.id)!
        .hand,
    ).toEqual([]);

    // Review: the finished game at any journal entry, for this seat only.
    const rows = server.app.store.history(host.room.id);
    expect(rows[0].kind).toBe("start");
    expect(rows.filter((r) => r.kind === "command").length).toBeGreaterThan(20);
    const revision = room.revision;
    const review = async (seq: unknown) => {
      seat.ws.send(JSON.stringify({ type: "review", seq }));
      return seat.next((m) => m.type === "review" && m.seq === seq);
    };
    const middle = room.game!.log.find((e) => e.round === 4 && !e.visibility)!;
    const shown = await review(middle.seq);
    expect(shown.view.round).toBe(4);
    expect(shown.view.actions).toEqual([]);
    expect(shown.view.me).toBe(room.hostId);
    expect(shown.view.log.at(-1).seq).toBeGreaterThanOrEqual(middle.seq);
    expect(shown.view.phase).not.toBe("finished");
    // The whole game replays, bots' remarks and persona switches included.
    const last = room.game!.log.findLast((e) => !e.visibility)!;
    const end = await review(last.seq);
    expect(end.missing).toBeUndefined();
    expect(end.view.log.at(-1).seq).toBeGreaterThanOrEqual(last.seq);
    expect((await review(0)).missing).toContain("没有这条日志");
    // Reviewing changes nothing.
    expect(server.app.store.get(host.room.id)!.revision).toBe(revision);
    // This exercises a full eight rounds with the default hard worker,
    // including the late-game 1.5s search budgets, then two full replays.
  }, 150000);
  it("真人离线时暂停人机，服务重启后连接原席位继续待选", async () => {
    const directory = mkdtempSync(join(tmpdir(), "nomad-bots-"));
    const database = join(directory, "rooms.sqlite");
    const first = await start(database, { botDelayMs: 1000 });
    const host = (await post(`${first.url}/api/rooms`, { name: "朋友" })).body;
    const { seat: bot } = {
      seat: {
        id: "bot-seat",
        name: "人机企业家 1",
        bot: true as const,
        ready: true,
        tokenHash: "0".repeat(64),
      },
    };
    const room = first.app.store.get(host.room.id)!;
    room.seats.push(bot);
    room.game = rolePlanning(2, room.seats);
    room.revision++;
    first.app.store.save(room);
    const before = JSON.stringify(room.game);
    await first.app.close();
    running.splice(running.indexOf(first.app), 1);
    const second = await start(database, { botDelayMs: 5 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(JSON.stringify(second.app.store.get(room.id)!.game)).toBe(before);
    const resumed = await client(second.ws, room.id, host.token);
    await resumed.next((m) => m.type === "state");
    await expect
      .poll(
        () =>
          second.app.store.get(room.id)!.game!.parallel!.players[bot.id].ready,
      )
      .toBe(true);
    expect(
      second.app.store.get(room.id)!.game!.parallel!.players[room.hostId].ready,
    ).toBe(false);
    expect(
      second.app.store.get(room.id)!.seats.find((s) => s.id === bot.id)!.bot,
    ).toBe(true);
  });
  async function parallelRoom(
    server: Awaited<ReturnType<typeof start>>,
    count: number,
    kind = "select-role",
    stateSync = false,
    compression = true,
  ) {
    const host = await post(`${server.url}/api/rooms`, { name: "房主" });
    const id = host.body.room.id;
    const credentials = [host.body];
    for (let i = 1; i < count; i++)
      credentials.push(
        (await post(`${server.url}/api/rooms/${id}/join`, { name: `朋友${i}` }))
          .body,
      );
    const room = server.app.store.get(id)!;
    room.game =
      kind === "harvest"
        ? harvestPlanning(count, room.seats)
        : rolePlanning(count, room.seats);
    room.revision++;
    server.app.store.save(room);
    const clients = await Promise.all(
      credentials.map((c) =>
        client(server.ws, id, c.token, {}, compression, stateSync),
      ),
    );
    const initialStates = await Promise.all(
      clients.map((c) => c.next((m) => m.type === "state")),
    );
    return { id, clients, credentials, room, initialStates };
  }
  it.each([true, false])(
    "四席增量同步仅发送新增日志，压缩协商 %s，并在新连接重建完整基线",
    async (compression) => {
      const server = await start();
      const { id, clients, room, initialStates, credentials } =
        await parallelRoom(server, 4, "select-role", true, compression);
      await Promise.all(
        clients.map((c, i) =>
          initialStates[i].room.seats.every((s: any) => s.connected)
            ? Promise.resolve()
            : c.next(
                (m) =>
                  m.type === "state" &&
                  m.room.seats.every((s: any) => s.connected),
              ),
        ),
      );
      for (let i = 0; i < 1300; i++)
        room.game!.log.push({
          seq: room.game!.log.length + 1,
          round: 7,
          actor: null,
          text: `第 ${i} 次采集与建设，支付路费并获得资源。这是完整保留的历史记录。`,
        });
      server.app.store.save(room);
      async function choose(seat: number) {
        const current = server.app.store.get(id)!;
        const playerId = current.seats[seat].id;
        const requestId = randomUUID();
        clients[seat].ws.send(
          JSON.stringify({
            type: "command",
            requestId,
            revision: current.revision,
            choiceToken: getParallelChoiceToken(current.game!, playerId),
            command: projectView(current.game!, playerId).actions[0].command,
          }),
        );
        expect(
          (await clients[seat].next((m) => m.requestId === requestId)).type,
        ).toBe("ack");
        return Promise.all(
          clients.map((c) =>
            c.next(
              (m) =>
                m.type === "state" && m.room.revision === current.revision + 1,
            ),
          ),
        );
      }
      await choose(0);
      const bytes = (ws: WebSocket) =>
        (ws as unknown as { _socket: { bytesRead: number } })._socket.bytesRead;
      const before = clients.map((c) => bytes(c.ws));
      const offsets = clients.map((c) => c.frames.length);
      const received = await choose(1);
      const wireBytes = clients.reduce(
        (sum, c, i) => sum + bytes(c.ws) - before[i],
        0,
      );
      const legacyBytes = received.reduce(
        (sum, state) =>
          sum +
          (compression
            ? deflateRawSync(JSON.stringify(state), { level: 3, memLevel: 7 })
                .length
            : Buffer.byteLength(JSON.stringify(state))),
        0,
      );
      expect(wireBytes).toBeLessThan(legacyBytes * 0.2);
      const saved = server.app.store.get(id)!;
      received.forEach((message, i) => {
        expect(message.room.game).toEqual(
          projectView(saved.game!, saved.seats[i].id),
        );
        expect(message.room.game.log.length).toBeGreaterThanOrEqual(1300);
        const updates = clients[i].frames
          .slice(offsets[i])
          .filter((m) => m.type.startsWith("state"));
        expect(updates).toHaveLength(1);
        expect(updates[0].type).toBe("state-delta");
        expect(JSON.stringify(updates)).not.toContain("第 500 次采集");
        expect(JSON.stringify(clients[i].frames)).not.toContain("tokenHash");
        expect(JSON.stringify(clients[i].frames)).not.toContain("randomState");
      });
      const reconnected = await client(
        server.ws,
        id,
        credentials[0].token,
        {},
        compression,
        true,
      );
      const restored = await reconnected.next((m) => m.type === "state");
      expect(reconnected.frames[0]).toMatchObject({
        type: "state",
        sync: { version: 1, sequence: 1 },
      });
      expect(restored.room.game).toEqual(projectView(saved.game!, room.hostId));
    },
  );
  it("四席协商压缩同步后期完整日志，保持私牌隔离和原请求回执", async () => {
    const server = await start();
    const { id, clients, room, initialStates } = await parallelRoom(server, 4);
    await Promise.all(
      clients.map((c, i) =>
        initialStates[i].room.seats.every((s: any) => s.connected)
          ? Promise.resolve()
          : c.next(
              (m) =>
                m.type === "state" &&
                m.room.seats.every((s: any) => s.connected),
            ),
      ),
    );
    for (let i = 0; i < 1300; i++)
      room.game!.log.push({
        seq: room.game!.log.length + 1,
        round: 7,
        actor: null,
        text: `第 ${i} 次采集：获得金券与源石，移动城市经过公路并支付路费。`,
      });
    server.app.store.save(room);
    const receivedBytes = (ws: WebSocket) =>
      (ws as unknown as { _socket: { bytesRead: number } })._socket.bytesRead;
    const before = clients.map((c) => receivedBytes(c.ws));
    expect(
      clients.every((c) => c.ws.extensions.includes("permessage-deflate")),
    ).toBe(true);
    const message = {
      type: "command",
      requestId: randomUUID(),
      revision: room.revision,
      choiceToken: getParallelChoiceToken(room.game!, room.hostId),
      command: projectView(room.game!, room.hostId).actions[0].command,
    };
    clients[0].ws.send(JSON.stringify(message));
    expect(
      (await clients[0].next((m) => m.requestId === message.requestId)).type,
    ).toBe("ack");
    const states = await Promise.all(
      clients.map((c) =>
        c.next(
          (m) => m.type === "state" && m.room.revision === room.revision + 1,
        ),
      ),
    );
    const rawBytes = states.reduce(
      (sum, m) => sum + Buffer.byteLength(JSON.stringify(m)),
      0,
    );
    const wireBytes = clients.reduce(
      (sum, c, i) => sum + receivedBytes(c.ws) - before[i],
      0,
    );
    expect(wireBytes).toBeLessThan(rawBytes * 0.3);
    const saved = server.app.store.get(id)!;
    states.forEach((m, i) => {
      expect(m.room.game).toEqual(projectView(saved.game!, room.seats[i].id));
      expect(m.room.game.log.length).toBeGreaterThanOrEqual(1300);
      expect(m.room.seats.every((s: any) => !s.tokenHash)).toBe(true);
    });
    clients[0].ws.send(JSON.stringify(message));
    expect(
      (await clients[0].next((m) => m.requestId === message.requestId)).type,
    ).toBe("ack");
    expect(server.app.store.get(id)!.revision).toBe(saved.revision);
  });

  it("未协商压缩的客户端仍可同步并准备", async () => {
    const server = await start();
    const host = (await post(`${server.url}/api/rooms`, { name: "兼容客户端" }))
      .body;
    const seat = await client(server.ws, host.room.id, host.token, {}, false);
    const initial = await seat.next((m) => m.type === "state");
    expect(seat.ws.extensions).toBe("");
    const requestId = randomUUID();
    seat.ws.send(
      JSON.stringify({
        type: "ready",
        requestId,
        revision: initial.room.revision,
        ready: true,
      }),
    );
    expect((await seat.next((m) => m.requestId === requestId)).type).toBe(
      "ack",
    );
    expect(
      (
        await seat.next(
          (m) => m.type === "state" && m.room.revision > initial.room.revision,
        )
      ).room.seats[0].ready,
    ).toBe(true);
  });

  it.each([2, 3, 4])(
    "%i 位玩家在同一房间版本同时盖放均成功，屏障只推进一次",
    async (count) => {
      const server = await start();
      const { id, clients, room } = await parallelRoom(server, count);
      const messages = room.seats.map((p) => ({
        type: "command",
        requestId: randomUUID(),
        revision: room.revision,
        choiceToken: getParallelChoiceToken(room.game!, p.id),
        command: projectView(room.game!, p.id).actions[0].command,
      }));
      clients.forEach((c, i) => c.ws.send(JSON.stringify(messages[i])));
      const replies = await Promise.all(
        clients.map((c, i) =>
          c.next((m) => m.requestId === messages[i].requestId),
        ),
      );
      expect(replies.map((r) => r.type)).toEqual(Array(count).fill("ack"));
      const after = server.app.store.get(id)!;
      expect(after.revision).toBe(room.revision + count);
      expect(after.game!.phase).toBe("actions");
      expect(
        after.game!.players.every((p) => p.selected && p.hand.length === 4),
      ).toBe(true);
      expect(
        after.game!.log.filter((e) => e.text === "第 1 回合 · 第 1 轮行动"),
      ).toHaveLength(1);
      clients[0].ws.send(JSON.stringify(messages[0]));
      expect(
        (await clients[0].next((m) => m.requestId === messages[0].requestId))
          .type,
      ).toBe("ack");
      expect(server.app.store.get(id)!.revision).toBe(after.revision);
    },
  );

  it("并行版本仅对本人的未变选择有效，重复、越席、跨阶段和未来版本受校验", async () => {
    const server = await start();
    const { id, clients, room } = await parallelRoom(server, 3);
    const actor = room.seats[0].id;
    const base = {
      type: "command",
      revision: room.revision,
      choiceToken: getParallelChoiceToken(room.game!, actor),
      command: projectView(room.game!, actor).actions[0].command,
    };
    async function send(c: (typeof clients)[number], data: object) {
      const message = { ...data, requestId: randomUUID() };
      c.ws.send(JSON.stringify(message));
      return c.next((m) => m.requestId === message.requestId);
    }
    expect((await send(clients[1], base)).type).toBe("error");
    expect(
      (await send(clients[0], { ...base, revision: room.revision + 1 })).type,
    ).toBe("error");
    const messages = [0, 1].map((i) => ({
      ...base,
      requestId: randomUUID(),
      command: projectView(room.game!, actor).actions[i].command,
    }));
    for (const m of messages) clients[0].ws.send(JSON.stringify(m));
    const replies = await Promise.all(
      messages.map((m) => clients[0].next((r) => r.requestId === m.requestId)),
    );
    expect(replies.map((r) => r.type)).toEqual(["ack", "error"]);
    expect(server.app.store.get(id)!.game!.players[0].hand).toHaveLength(4);
    const after = server.app.store.get(id)!;
    expect(
      (await send(clients[0], { ...base, revision: after.revision })).type,
    ).toBe("error");
    for (let i = 1; i < 3; i++) {
      const playerId = room.seats[i].id;
      // Intentionally keep the original room revision; only this seat's token matters.
      expect(
        (
          await send(clients[i], {
            ...base,
            choiceToken: getParallelChoiceToken(room.game!, playerId),
            command: projectView(room.game!, playerId).actions[0].command,
          })
        ).type,
      ).toBe("ack");
    }
    const acting = server.app.store.get(id)!;
    expect(acting.game!.phase).toBe("actions");
    expect(
      (
        await send(clients[0], {
          ...base,
          revision: acting.revision,
          command: projectView(acting.game!, actor).actions[0].command,
        })
      ).type,
    ).toBe("error");
    expect(server.app.store.get(id)!.revision).toBe(acting.revision);
  });

  it("路费选择中重启保留各人的路线、已确认状态和回执，最后确认才统一到账", async () => {
    const database = join(
      mkdtempSync(join(tmpdir(), "nomad-parallel-")),
      "rooms.sqlite",
    );
    const first = await start(database);
    const { id, clients, credentials, room } = await parallelRoom(
      first,
      3,
      "harvest",
    );
    const ids = room.seats.map((p) => p.id);
    const oldPlanToken = getParallelChoiceToken(room.game!, ids[0]);
    room.game = chooseFor(room.game!, ids[0], "A-02");
    room.game = chooseFor(room.game, ids[1], "done");
    first.app.store.save(room);
    const wallets = room.game.players.map((p) => structuredClone(p.wallet));
    const stalePlan = {
      type: "command",
      requestId: randomUUID(),
      revision: room.revision,
      choiceToken: oldPlanToken,
      command: { type: "choose", optionId: "done" },
    };
    clients[0].ws.send(JSON.stringify(stalePlan));
    expect(
      (await clients[0].next((m) => m.requestId === stalePlan.requestId)).type,
    ).toBe("error");
    expect(first.app.store.get(id)!.game).toEqual(room.game);
    const message = {
      type: "command",
      requestId: randomUUID(),
      revision: room.revision,
      choiceToken: getParallelChoiceToken(room.game, ids[0]),
      command: { type: "choose", optionId: "done" },
    };
    clients[0].ws.send(JSON.stringify(message));
    expect(
      (await clients[0].next((m) => m.requestId === message.requestId)).type,
    ).toBe("ack");
    const saved = first.app.store.get(id)!;
    expect(projectView(saved.game!, ids[0]).decision!.kind).toBe("toll");
    expect(saved.game!.players.map((p) => p.wallet)).toEqual(wallets);
    await first.app.close();
    running.splice(running.indexOf(first.app), 1);
    const second = await start(database);
    const resumed = await client(second.ws, id, credentials[0].token);
    const restored = (await resumed.next((m) => m.type === "state")).room;
    expect(restored.game.parallel.ready).toEqual([ids[1]]);
    expect(restored.game.decision.kind).toBe("toll");
    expect(restored.game.parallel).not.toHaveProperty("players");
    expect(restored.game.parallel).not.toHaveProperty("effects");
    resumed.ws.send(JSON.stringify(message));
    expect(
      (await resumed.next((m) => m.requestId === message.requestId)).type,
    ).toBe("ack");
    expect(second.app.store.get(id)!.game).toEqual(saved.game);
    async function submit(
      c: Awaited<ReturnType<typeof client>>,
      playerId: string,
      optionId: string,
    ) {
      const current = second.app.store.get(id)!;
      const m = {
        type: "command",
        requestId: randomUUID(),
        revision: current.revision,
        choiceToken: getParallelChoiceToken(current.game!, playerId),
        command: { type: "choose", optionId },
      };
      c.ws.send(JSON.stringify(m));
      expect((await c.next((r) => r.requestId === m.requestId)).type).toBe(
        "ack",
      );
    }
    while (
      projectView(second.app.store.get(id)!.game!, ids[0]).decision?.kind ===
      "toll"
    ) {
      const option = projectView(second.app.store.get(id)!.game!, ids[0])
        .actions[0].command.optionId!;
      await submit(resumed, ids[0], option);
    }
    expect(
      second.app.store.get(id)!.game!.players.map((p) => p.wallet),
    ).toEqual(wallets);
    const last = await client(second.ws, id, credentials[2].token);
    await last.next((m) => m.type === "state");
    await submit(last, ids[2], "done");
    const settled = second.app.store.get(id)!.game!;
    expect(settled.round).toBe(2);
    expect(settled.players[0].wallet.rock).toBe(wallets[0].rock + 2);
    expect(settled.players[1].wallet.cash).toBe(wallets[1].cash + 2);
  });

  it("单层可信代理后的玩家分别计算 HTTP 和 WebSocket 限额", async () => {
    const server = await start(":memory:", {
      trustProxy: true,
      securityLimits: { maxPerIp: 1 },
    });
    for (let i = 0; i < 60; i++) {
      const result = await post(
        `${server.url}/api/rooms`,
        { name: "" },
        {
          "X-Forwarded-For": "192.0.2.1",
        },
      );
      expect(result.body.error).toContain("昵称");
    }
    const blocked = await post(
      `${server.url}/api/rooms`,
      { name: "A" },
      {
        "X-Forwarded-For": "192.0.2.1",
      },
    );
    expect(blocked.body.error).toContain("过于频繁");
    const host = await post(
      `${server.url}/api/rooms`,
      { name: "B" },
      {
        "X-Forwarded-For": "192.0.2.1, 2001:db8::2",
      },
    );
    expect(host.status).toBe(201);
    const seat = await client(server.ws, host.body.room.id, host.body.token, {
      "X-Forwarded-For": "2001:db8::2",
    });
    await seat.next((m) => m.type === "state");
    const limited = new WebSocket(server.ws, {
      headers: { "X-Forwarded-For": "2001:db8::2" },
    });
    const status = await new Promise<number>((resolve, reject) => {
      limited.on("unexpected-response", (_, response) => {
        resolve(response.statusCode!);
        response.resume();
        limited.terminate();
      });
      limited.on("open", () => reject(new Error("Expected connection limit")));
      limited.on("error", () => {});
    });
    expect(status).toBe(429);
    const other = await client(server.ws, host.body.room.id, host.body.token, {
      "X-Forwarded-For": "192.0.2.1",
    });
    expect((await other.next((m) => m.type === "state")).room.me).toBe(
      host.body.room.me,
    );
  });
  it("直接访问不能通过伪造转发地址绕过限额", async () => {
    const server = await start();
    for (let i = 0; i < 60; i++) {
      const result = await post(
        `${server.url}/api/rooms`,
        { name: "" },
        {
          "X-Forwarded-For": `192.0.2.${i + 1}`,
        },
      );
      expect(result.body.error).toContain("昵称");
    }
    const result = await post(
      `${server.url}/api/rooms`,
      { name: "A" },
      {
        "X-Forwarded-For": "198.51.100.1",
      },
    );
    expect(result.body.error).toContain("过于频繁");
  });
  it("可信代理传入无效地址时仍按连接来源计算限额", async () => {
    const server = await start(":memory:", { trustProxy: true });
    for (let i = 0; i < 60; i++) {
      const result = await post(
        `${server.url}/api/rooms`,
        { name: "" },
        {
          "X-Forwarded-For": `invalid-${i}`,
        },
      );
      expect(result.body.error).toContain("昵称");
    }
    const result = await post(
      `${server.url}/api/rooms`,
      { name: "A" },
      {
        "X-Forwarded-For": "still-invalid",
      },
    );
    expect(result.body.error).toContain("过于频繁");
  });
  it("同时提交相同状态版本时只接收一条操作，另一条得到过期原因", async () => {
    const server = await start();
    const a = await post(`${server.url}/api/rooms`, { name: "A" });
    const id = a.body.room.id;
    const b = await post(`${server.url}/api/rooms/${id}/join`, { name: "B" });
    const ca = await client(server.ws, id, a.body.token);
    const cb = await client(server.ws, id, b.body.token);
    await ca.next((m) => m.type === "state");
    await cb.next((m) => m.type === "state");
    const revision = server.app.store.get(id)!.revision;
    const ids = [randomUUID(), randomUUID()];
    [ca, cb].forEach((c, i) =>
      c.ws.send(
        JSON.stringify({
          type: "ready",
          ready: true,
          requestId: ids[i],
          revision,
        }),
      ),
    );
    const replies = await Promise.all(
      [ca, cb].map((c, i) => c.next((m) => m.requestId === ids[i])),
    );
    expect(replies.map((r) => r.type).sort()).toEqual(["ack", "error"]);
    expect(replies.find((r) => r.type === "error").message).toContain(
      "最新状态",
    );
    expect(server.app.store.get(id)!.revision).toBe(revision + 1);
    expect(server.app.store.get(id)!.seats.filter((s) => s.ready)).toHaveLength(
      1,
    );
  });
  it("建房、加入、准备、开局、重复提交、过期状态与隐私", async () => {
    const server = await start();
    const host = await post(`${server.url}/api/rooms`, { name: "房主" });
    const id = host.body.room.id;
    const joined = await post(`${server.url}/api/rooms/${id}/join`, {
      name: "朋友",
    });
    const a = await client(server.ws, id, host.body.token);
    const b = await client(server.ws, id, joined.body.token);
    await a.next((m) => m.type === "state");
    await b.next((m) => m.type === "state");
    let room = server.app.store.get(id)!;
    for (const c of [a, b]) {
      const message = {
        type: "ready",
        ready: true,
        requestId: randomUUID(),
        revision: room.revision,
      };
      c.ws.send(JSON.stringify(message));
      await c.next(
        (m) => m.type === "ack" && m.requestId === message.requestId,
      );
      room = server.app.store.get(id)!;
    }
    const startMessage = {
      type: "start",
      requestId: randomUUID(),
      revision: room.revision,
    };
    a.ws.send(JSON.stringify(startMessage));
    await a.next(
      (m) => m.type === "ack" && m.requestId === startMessage.requestId,
    );
    room = server.app.store.get(id)!;
    expect(room.game).not.toBeNull();
    const privateState = await a.next(
      (m) => m.type === "state" && m.room.game !== null,
    );
    expect(
      privateState.room.game.players.some(
        (p: Record<string, unknown>) => "tokenHash" in p || "ready" in p,
      ),
    ).toBe(false);
    const startRevision = room.revision;
    a.ws.send(JSON.stringify(startMessage));
    await a.next(
      (m) => m.type === "ack" && m.requestId === startMessage.requestId,
    );
    expect(server.app.store.get(id)!.revision).toBe(startRevision);
    a.ws.send(
      JSON.stringify({
        type: "command",
        requestId: randomUUID(),
        revision: 0,
        command: { type: "choose", optionId: "invalid" },
      }),
    );
    expect((await a.next((m) => m.type === "error")).message).toContain(
      "最新状态",
    );
    const publicRoom = await (
      await fetch(`${server.url}/api/rooms/${id}`)
    ).json();
    expect(publicRoom.game).toBeNull();
    expect(JSON.stringify(publicRoom)).not.toContain("tokenHash");
    expect(
      (await post(`${server.url}/api/rooms/${id}/join`, { name: "迟到" }))
        .status,
    ).toBe(409);
  });
  it("无效席位凭证无法恢复私人状态", async () => {
    const server = await start();
    const room = await post(`${server.url}/api/rooms`, { name: "A" });
    const ws = await client(server.ws, room.body.room.id, "invalid");
    const error = await ws.next((m) => m.type === "error");
    expect(error.fatal).toBe(true);
    expect(error.message).toContain("凭证");
  });
  it("跨站 WebSocket 请求被拒绝", async () => {
    const server = await start();
    const ws = new WebSocket(server.ws, {
      origin: "https://untrusted.example",
    });
    const status = await new Promise<number>((resolve, reject) => {
      ws.on("unexpected-response", (_req, res) => {
        res.resume();
        resolve(res.statusCode!);
      });
      ws.on("open", () => reject(new Error("Cross-site request allowed")));
      ws.on("error", () => {});
    });
    expect(status).toBe(403);
    ws.terminate();
  });
  it("数据库重启保留席位、完整决策和指令回执", async () => {
    const directory = mkdtempSync(join(tmpdir(), "nomad-test-"));
    const database = join(directory, "state.sqlite");
    const first = await start(database);
    const created = await post(`${first.url}/api/rooms`, { name: "A" });
    const id = created.body.room.id;
    const c = await client(first.ws, id, created.body.token);
    await c.next((m) => m.type === "state");
    const message = {
      type: "ready",
      ready: true,
      requestId: randomUUID(),
      revision: 0,
    };
    c.ws.send(JSON.stringify(message));
    await c.next((m) => m.type === "ack");
    const joined = await post(`${first.url}/api/rooms/${id}/join`, {
      name: "B",
    });
    const persisted = first.app.store.get(id)!;
    persisted.game = createGame(persisted.seats, { seed: 17 });
    first.app.store.save(persisted);
    const pending = structuredClone(persisted.game);
    await first.app.close();
    running.splice(running.indexOf(first.app), 1);
    const second = await start(database);
    const restored = await client(second.ws, id, created.body.token);
    const state = await restored.next((m) => m.type === "state");
    expect(state.room.seats[0].ready).toBe(true);
    restored.ws.send(JSON.stringify(message));
    const ack = await restored.next((m) => m.type === "ack");
    expect(ack.revision).toBe(1);
    expect(second.app.store.get(id)!.revision).toBe(persisted.revision);
    expect(second.app.store.get(id)!.game).toEqual(pending);
    const actor = pending.decision!.playerId;
    expect(actor).toBe(persisted.hostId);
    const command = {
      type: "choose" as const,
      optionId: pending.decision!.options[0].id,
    };
    const expected = applyCommand(pending, actor, command);
    const resumedId = randomUUID();
    restored.ws.send(
      JSON.stringify({
        type: "command",
        requestId: resumedId,
        revision: persisted.revision,
        command,
      }),
    );
    await restored.next((m) => m.type === "ack" && m.requestId === resumedId);
    expect(second.app.store.get(id)!.game).toEqual(expected);
    const backup = await second.app.store.backup(join(directory, "backups"));
    expect(backup.endsWith(".sqlite")).toBe(true);
    const backedUp = new RoomStore(backup);
    try {
      expect(backedUp.get(id)!.game).toEqual(expected);
    } finally {
      backedUp.close();
    }
    expect(joined.status).toBe(201);
  });
});

describe("我的对局", () => {
  it("只回答席位凭证对得上的对局，已结束的带名次", async () => {
    const { app, url } = await start();
    const mine = (await post(url + "/api/rooms", { name: "甲" })).body;
    const other = (await post(url + "/api/rooms", { name: "乙" })).body;
    const id = mine.room.id as string;
    const seats = [
      { id, token: mine.token },
      { id: other.room.id, token: mine.token },
      { id: "ZZZZZZ", token: mine.token },
      { id: "not a room", token: 1 },
      null,
    ];
    const lobby = await post(url + "/api/games", { seats });
    expect(lobby.status).toBe(200);
    expect(lobby.body.games).toHaveLength(1);
    expect(lobby.body.games[0]).toMatchObject({
      id,
      phase: "lobby",
      round: null,
      saves: 0,
      scores: [],
      seats: [{ name: "甲" }],
    });
    expect(JSON.stringify(lobby.body)).not.toContain("tokenHash");

    const room = app.store.get(id)!;
    const rival = { ...room.seats[0], id: randomUUID(), name: "丙" };
    room.seats.push(rival);
    room.game = createGame(room.seats, { expansion: false, seed: 3 });
    room.game.phase = "finished";
    room.game.finalScores = [
      { playerId: room.seats[0].id, total: 21 },
      { playerId: rival.id, total: 34 },
    ] as typeof room.game.finalScores;
    app.store.save(room);
    const done = await post(url + "/api/games", { seats: [seats[0]] });
    expect(done.body.games[0]).toMatchObject({
      phase: "finished",
      scores: [
        { name: "丙", mine: false, total: 34 },
        { name: "甲", mine: true, total: 21 },
      ],
    });
    const [a, b] = room.game.players;
    room.game.finalScores[0].total = 34;
    a.wallet.cash = 2;
    b.wallet.cash = 3;
    a.wallet.prime = 4;
    b.wallet.prime = 1;
    const standings = async () => {
      app.store.save(room);
      return (await post(url + "/api/games", { seats: [seats[0]] })).body
        .games[0].scores;
    };
    expect(await standings()).toMatchObject([
      { name: "丙", rank: 1 },
      { name: "甲", rank: 2 },
    ]);
    a.wallet.cash = 3;
    expect(await standings()).toMatchObject([
      { name: "甲", rank: 1 },
      { name: "丙", rank: 2 },
    ]);
    b.wallet.prime = 4;
    expect(await standings()).toMatchObject([{ rank: 1 }, { rank: 1 }]);
  });
  it("一次最多查询 20 个", async () => {
    const { url } = await start();
    const seats = Array.from({ length: 21 }, () => ({
      id: "AAAAAA",
      token: "",
    }));
    expect((await post(url + "/api/games", { seats })).status).toBe(400);
    expect((await post(url + "/api/games", {})).status).toBe(400);
  });
});

it("导入的对局里没人认领的席位，不会让旧凭证的请求报错", async () => {
  const { app, url, ws } = await start();
  const host = (await post(url + "/api/rooms", { name: "房主" })).body;
  const id = host.room.id;
  const join = url + "/api/rooms/" + id + "/join";
  const guest = (await post(join, { name: "朋友" })).body;
  const room = app.store.get(id)!;
  room.game = createGame(room.seats.map(({ id, name }) => ({ id, name })));
  // As the phone imports a game: only the host's seat has a credential.
  for (const seat of room.seats)
    if (seat.id !== room.hostId) seat.tokenHash = "";
  room.seats.reverse();
  app.store.save(room);

  const back = await post(
    join,
    { name: "朋友" },
    { Authorization: "Bearer " + guest.token },
  );
  expect(back.status).toBe(409);
  expect(back.body.claimable).toHaveLength(2);
  const games = await post(url + "/api/games", {
    seats: [
      { id, token: guest.token },
      { id, token: host.token },
    ],
  });
  expect(games.status).toBe(200);
  expect(games.body.games).toHaveLength(1);

  const socket = new WebSocket(ws);
  const answer = new Promise<any>((done) =>
    socket.on("message", (raw) => done(JSON.parse(raw.toString()))),
  );
  await new Promise((done) => socket.on("open", done));
  socket.send(
    JSON.stringify({ type: "hello", roomId: id, token: guest.token }),
  );
  expect(await answer).toMatchObject({
    type: "error",
    message: "席位凭证无效",
  });
  socket.close();
});

it("选择来源只发给正在选择的人，别人的回合与自己的普通行动不带", async () => {
  const { app, url, ws } = await start();
  const host = (await post(url + "/api/rooms", { name: "甲" })).body;
  const id = host.room.id;
  const guest = (await post(`${url}/api/rooms/${id}/join`, { name: "乙" }))
    .body;
  const seen = async (cause: { actor: string; text: string }) => {
    const room = app.store.get(id)!;
    const [a] = room.seats;
    const game = createGame(room.seats, { seed: 7 });
    game.phase = "actions";
    game.parallel = null;
    game.cause = cause;
    game.decision = {
      playerId: a.id,
      kind: "resource",
      title: "选择一种资源",
      private: false,
      options: [{ id: "ore", label: "源岩", steps: [] }],
    };
    room.game = game;
    app.store.save(room);
    const found = [];
    for (const token of [host.token, guest.token]) {
      const conn = await client(ws, id, token);
      const { room } = await conn.next((m) => m.type === "state");
      found.push(room.game.decision?.source);
      conn.ws.close();
    }
    return found;
  };
  const [a, b] = app.store.get(id)!.seats;
  expect(await seen({ actor: b.id, text: "锡人 · 策略" })).toEqual([
    { text: "锡人 · 策略", owner: "乙" },
    undefined,
  ]);
  expect(await seen({ actor: a.id, text: "锡人 · 策略" })).toEqual([
    { text: "锡人 · 策略" },
    undefined,
  ]);
  expect(await seen({ actor: a.id, text: "建设设施" })).toEqual([
    undefined,
    undefined,
  ]);
});

it("连续的收回奖励一次报出份数，只给本人，后面夹着别的效果就停", async () => {
  const { app, url, ws } = await start();
  const host = (await post(url + "/api/rooms", { name: "甲" })).body;
  const id = host.room.id;
  const guest = (await post(`${url}/api/rooms/${id}/join`, { name: "乙" }))
    .body;
  const seen = async (queue: { kind: string; actor: string }[]) => {
    const room = app.store.get(id)!;
    const [a] = room.seats;
    const game = createGame(room.seats, { seed: 7 });
    game.phase = "actions";
    game.parallel = null;
    game.queue = queue;
    game.decision = {
      playerId: a.id,
      kind: "recall",
      title: "选择收回奖励",
      private: false,
      options: [
        {
          id: "cash",
          label: "5 金券",
          steps: [{ kind: "gain", actor: a.id, data: { reward: { cash: 5 } } }],
        },
        {
          id: "shift",
          label: "移动",
          steps: [{ kind: "shift", actor: a.id, data: { count: 1 } }],
        },
      ],
    };
    room.game = game;
    app.store.save(room);
    const found = [];
    for (const token of [host.token, guest.token]) {
      const conn = await client(ws, id, token);
      const { room } = await conn.next((m) => m.type === "state");
      found.push(room.game.decision?.recallCount);
      conn.ws.close();
    }
    return found;
  };
  const [a, b] = app.store.get(id)!.seats;
  const more = { kind: "recall-reward", actor: a.id };
  expect(await seen([more, more])).toEqual([3, undefined]);
  expect(await seen([])).toEqual([1, undefined]);
  expect(await seen([{ kind: "gain", actor: a.id }, more])).toEqual([
    1,
    undefined,
  ]);
  expect(await seen([more, { ...more, actor: b.id }, more])).toEqual([
    2,
    undefined,
  ]);
});
