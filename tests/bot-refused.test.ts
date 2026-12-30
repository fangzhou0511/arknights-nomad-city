import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import type { BotExecutor, BotPlan } from "../apps/server/src/bot-pool.ts";
import type { ServerOptions } from "../apps/server/src/server.ts";

/** Players whose every move the rules refuse, as an engine fault would. */
const refused = vi.hoisted(() => new Set<string>());
vi.mock("../packages/rules/src/engine.ts", async (original) => {
  const engine =
    await original<typeof import("../packages/rules/src/engine.ts")>();
  return {
    ...engine,
    applyCommand: (...args: Parameters<typeof engine.applyCommand>) => {
      if (refused.has(args[1])) throw new Error("规则出错");
      return engine.applyCommand(...args);
    },
  };
});
const { createGameServer } = await import("../apps/server/src/server.ts");
const { createGame, projectView } =
  await import("../packages/rules/src/engine.ts");

const running: ReturnType<typeof createGameServer>[] = [];
afterEach(async () => {
  refused.clear();
  for (const app of running.splice(0)) await app.close();
  vi.restoreAllMocks();
});
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function serve(options: ServerOptions = {}) {
  const app = createGameServer({
    database: ":memory:",
    botDelayMs: 1,
    ...options,
  });
  running.push(app);
  await new Promise<void>((done) => app.http.listen(0, "127.0.0.1", done));
  const { port } = app.http.address() as { port: number };
  const open = async () => {
    const made = await (
      await fetch(`http://127.0.0.1:${port}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "房主" }),
      })
    ).json();
    return { id: made.room.id as string, token: made.token as string };
  };
  const enter = async ({ id, token }: { id: string; token: string }) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const inbox: any[] = [];
    ws.on("message", (raw) => inbox.push(JSON.parse(raw.toString())));
    await new Promise<void>((done) => ws.once("open", done));
    ws.send(JSON.stringify({ type: "hello", roomId: id, token }));
    await expect.poll(() => inbox.length).toBeGreaterThan(0);
    return { ws, inbox };
  };
  return { app, open, enter };
}

/** A game where the bot, not the host, has to move first. */
async function table(executor: BotExecutor) {
  const server = await serve({ botExecutor: executor });
  const made = await server.open();
  const room = server.app.store.get(made.id)!;
  const bot = {
    ...room.seats[0],
    id: "bot",
    name: "人机",
    ready: true,
    bot: true as const,
    tokenHash: "",
  };
  room.seats.push(bot);
  // The first player of the list opens the game.
  room.game = createGame(
    [bot, room.seats[0]].map(({ id, name }) => ({ id, name })),
    { seed: 1 },
  );
  expect(projectView(room.game, "bot").actions.length).toBeGreaterThan(0);
  server.app.store.save(room);
  const now = () => server.app.store.get(made.id)!;
  return { ...server, made, now, from: room.revision };
}
const bad = {
  action: {
    id: "x",
    label: "x",
    group: "choice",
    command: { type: "choose", optionId: "没有这个选项" },
  },
  memory: { persona: "builder" },
  remarks: ["不该出现"],
} as unknown as BotPlan;

describe("人机的行动被规则拒绝", () => {
  it.each([
    ["不合法", bad],
    ["是空的", { ...bad, action: undefined } as unknown as BotPlan],
  ])("计划%s时改走合法的一步", async (_, answer) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let asked = 0;
    const { enter, made, now, from } = await table({
      // Only the first answer is bad; afterwards the bot keeps thinking.
      plan: () =>
        asked++ ? new Promise<BotPlan>(() => {}) : Promise.resolve(answer),
      close: async () => {},
    });
    await enter(made);
    await expect.poll(() => now().revision).toBe(from + 1);
    const room = now();
    expect(room.seats.find((s) => s.bot)!.botMemory).toBeUndefined();
    expect(room.game!.log.some((l) => l.text.includes("不该出现"))).toBe(false);
  });

  it("哪一步都走不了时停下，局面变了再试", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    let asked = 0;
    const { app, enter, made, now, from } = await table({
      plan: async () => (asked++, bad),
      close: async () => {},
    });
    refused.add("bot");
    await enter(made);
    await expect.poll(() => errors.mock.calls.length).toBe(1);
    await sleep(150);
    expect(asked).toBe(1);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(now().revision).toBe(from);

    refused.clear();
    const room = now();
    room.revision++;
    app.store.save(room);
    // Any reconnection broadcasts the room again.
    await enter(made);
    await expect.poll(() => now().revision).toBeGreaterThan(from + 1);
  });
});

it("聊天记录只留最近说过话的房间，有人在的不清", async () => {
  const { app, open, enter } = await serve({ chatRooms: 2 });
  const rooms = [];
  for (const text of ["一", "二", "三", "四"]) {
    const made = await open();
    const room = app.store.get(made.id)!;
    room.game = createGame([
      { id: room.hostId, name: "房主" },
      { id: "p2", name: "朋友" },
    ]);
    app.store.save(room);
    const { ws, inbox } = await enter(made);
    ws.send(JSON.stringify({ type: "chat", text }));
    await expect.poll(() => inbox.some((m) => m.type === "chat")).toBe(true);
    // The first table stays connected; the others leave.
    if (rooms.length) {
      const gone = new Promise((done) => ws.once("close", done));
      ws.close();
      await gone;
      await sleep(20);
    }
    rooms.push(made);
  }
  const kept = async (made: { id: string; token: string }) => {
    const { inbox } = await enter(made);
    await sleep(50);
    return inbox
      .filter((m) => m.type === "chat-history")
      .flatMap((m) => m.lines.map((l: any) => l.text));
  };
  expect(await Promise.all(rooms.map(kept))).toEqual([["一"], [], [], ["四"]]);
});
