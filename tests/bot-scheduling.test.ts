import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import {
  createGameServer,
  type ServerOptions,
} from "../apps/server/src/server.ts";
import type {
  BotExecutor,
  BotPlan,
  BotRequest,
} from "../apps/server/src/bot-pool.ts";
import { chooseBotCommand, planBotTurn } from "../packages/rules/src/bot.ts";
import * as engine from "../packages/rules/src/engine.ts";
import { projectView } from "../packages/rules/src/engine.ts";

const servers: ReturnType<typeof createGameServer>[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
afterEach(async () => {
  for (const app of servers.splice(0)) await app.close();
  vi.restoreAllMocks();
});
async function solo(options: ServerOptions = {}) {
  const app = createGameServer({
    database: ":memory:",
    botDelayMs: 200,
    ...options,
  });
  servers.push(app);
  await new Promise<void>((r) => app.http.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.http.address() as { port: number }).port}`;
  const created = await (
    await fetch(`${base}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "房主" }),
    })
  ).json();
  const id = created.room.id as string;
  const ws = new WebSocket(`${base.replace("http", "ws")}/ws`);
  const inbox: any[] = [];
  ws.on("message", (raw) => inbox.push(JSON.parse(raw.toString())));
  await new Promise<void>((r) => ws.once("open", r));
  ws.send(JSON.stringify({ type: "hello", roomId: id, token: created.token }));
  await expect.poll(() => inbox.some((m) => m.type === "state")).toBe(true);
  const room = () => app.store.get(id)!;
  const act = async (type: string, extra: Record<string, unknown> = {}) => {
    const requestId = randomUUID();
    ws.send(
      JSON.stringify({ type, ...extra, requestId, revision: room().revision }),
    );
    await expect
      .poll(
        () =>
          inbox.find(
            (m) =>
              m.requestId === requestId && ["ack", "error"].includes(m.type),
          ),
        { timeout: 4000, interval: 10 },
      )
      .toBeTruthy();
    const reply = inbox.find(
      (m) => m.requestId === requestId && ["ack", "error"].includes(m.type),
    );
    expect(reply).toMatchObject({ type: "ack" });
  };
  await act("add-bot", { difficulty: "normal" });
  await act("ready", { ready: true });
  await act("start");
  const bot = room().seats.find((s) => s.bot)!.id;
  const host = room().seats.find((s) => !s.bot)!.id;
  for (let n = 0; n < 30 && !projectView(room().game!, bot).actions.length; n++)
    await act("command", {
      command: chooseBotCommand(projectView(room().game!, host)),
    });
  expect(projectView(room().game!, bot).actions.length).toBeGreaterThan(0);
  return { app, base, id, room, act, bot };
}
function controlled() {
  const tasks: {
    request: BotRequest;
    signal?: AbortSignal;
    finish: () => void;
    submit: (plan: BotPlan) => void;
  }[] = [];
  const executor: BotExecutor = {
    plan(request, signal) {
      return new Promise<BotPlan>((resolve) =>
        tasks.push({
          request,
          signal,
          submit: resolve,
          finish: () =>
            resolve(
              planBotTurn(
                projectView(request.game, request.playerId),
                request.profile,
                request.memory,
                request.roomId,
              ),
            ),
        }),
      );
    },
    async close() {
      for (const task of tasks) task.finish();
    },
  };
  return { tasks, executor };
}

describe("人机任务与对局版本", () => {
  it.each(["空计划", "非法计划", "全部拒绝"])(
    "%s 不反复计算同一局面",
    async (mode) => {
      const c = controlled();
      const t = await solo({ botDelayMs: 20, botExecutor: c.executor });
      await expect.poll(() => c.tasks.length).toBe(1);
      const { request, submit } = c.tasks[0];
      const rev = t.room().revision;
      const memory = t.room().seats.find((s) => s.id === t.bot)?.botMemory;
      const plan = planBotTurn(
        projectView(request.game, t.bot),
        request.profile,
        request.memory,
        t.id,
      );
      const rejected = vi.spyOn(console, "error").mockImplementation(() => {});
      if (mode === "全部拒绝") {
        vi.spyOn(engine, "applyCommand").mockImplementation(() => {
          throw new engine.RuleError("拒绝");
        });
      }
      submit({
        ...plan,
        action:
          mode === "空计划"
            ? null
            : { ...plan.action!, command: { type: "bad" } as any },
        remarks: ["不应写入"],
      });
      if (mode === "全部拒绝") {
        await expect
          .poll(() =>
            rejected.mock.calls.some(([v]) =>
              String(v).includes("bot-actions-refused"),
            ),
          )
          .toBe(true);
        await sleep(120);
        expect(c.tasks).toHaveLength(1);
        expect(t.room().revision).toBe(rev);
      } else {
        await expect.poll(() => t.room().revision).toBe(rev + 1);
        expect(
          t.room().game!.log.some((l) => l.text.includes("不应写入")),
        ).toBe(false);
        expect(t.room().seats.find((s) => s.id === t.bot)?.botMemory).toEqual(
          memory,
        );
      }
    },
  );
  it("读取人机行动前的存档后可以再次行动，不与旧回执冲突", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = await solo();
    await t.act("save-game");
    const save = t.app.store.saves(t.id)[0];
    const gameRevision = t.room().game!.revision;
    await expect
      .poll(() => t.room().game!.revision, { timeout: 5000 })
      .toBeGreaterThan(gameRevision);
    await t.act("load-save", { saveId: save.id });
    const loadedRevision = t.room().revision;
    await expect
      .poll(() => t.room().revision, { timeout: 5000 })
      .toBeGreaterThan(loadedRevision);
    expect(t.room().game!.revision).toBeGreaterThan(gameRevision);
    expect(errors.mock.calls.flat().join(" ")).not.toContain(
      "UNIQUE constraint",
    );
  });

  it("结束游戏取消已经排队的人机计时器", async () => {
    const t = await solo({ botDelayMs: 400 });
    await t.act("end-game");
    const before = t.room();
    await sleep(650);
    expect(t.room()).toEqual(before);
  });

  it("人机思考期间结束操作即时完成，迟到结果不能推进结束的棋局", async () => {
    const c = controlled();
    const t = await solo({ botDelayMs: 20, botExecutor: c.executor });
    await expect.poll(() => c.tasks.length).toBe(1);
    await t.act("end-game");
    const before = t.room();
    expect(c.tasks[0].signal?.aborted).toBe(true);
    c.tasks[0].finish();
    await sleep(70);
    expect(t.room()).toEqual(before);
  });

  it("读档后的房间版本不同，旧任务与旧人机记忆都不能写回", async () => {
    const c = controlled();
    const t = await solo({ botDelayMs: 80, botExecutor: c.executor });
    await t.act("save-game");
    const save = t.app.store.saves(t.id)[0];
    await expect.poll(() => c.tasks.length).toBe(1);
    await t.act("load-save", { saveId: save.id });
    const before = t.room();
    c.tasks[0].finish();
    await sleep(40);
    expect(t.room()).toEqual(before);
    await expect.poll(() => c.tasks.length).toBe(2);
    c.tasks[1].finish();
    await expect.poll(() => t.room().revision).toBeGreaterThan(before.revision);
  });
});
