import { afterEach, describe, expect, it } from "vitest";
import {
  BotPool,
  BotQueueFullError,
  type BotRequest,
} from "../apps/server/src/bot-pool.ts";
import { createGame } from "../packages/rules/src/engine.ts";
const pools: BotPool[] = [];
afterEach(async () => {
  for (const pool of pools.splice(0)) await pool.close();
});
function pool(options = {}) {
  const result = new BotPool({
    workerUrl: new URL("./fixtures/bot-worker.mjs", import.meta.url),
    ...options,
  });
  pools.push(result);
  return result;
}
function request(delay: number): BotRequest {
  return {
    game: createGame(
      [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
      ],
      { seed: 3 },
    ),
    playerId: "a",
    profile: { persona: "balanced", difficulty: "hard" },
    roomId: String(delay),
  };
}
describe("有界人机工作线程池", () => {
  it("CPU 推演期间主线程仍可处理计时器，等待队列有上限并可取消", async () => {
    const p = pool({ size: 1, maxQueued: 1 });
    let finished = false;
    const active = p.plan(request(250)).then((r) => {
      finished = true;
      return r;
    });
    const abort = new AbortController();
    const queued = p.plan(request(0), abort.signal);
    const cancelled = expect(queued).rejects.toMatchObject({
      name: "AbortError",
    });
    await expect(p.plan(request(0))).rejects.toBeInstanceOf(BotQueueFullError);
    await new Promise((r) => setTimeout(r, 30));
    expect(finished).toBe(false);
    abort.abort();
    await cancelled;
    await active;
    expect((await p.plan(request(0))).remarks).toEqual(["0"]);
  });
  it("超时工作线程被终止，队列中的下一项仍可完成", async () => {
    const p = pool({ size: 1, timeoutMs: 1500 });
    const slow = expect(p.plan(request(10000))).rejects.toThrow("timed out");
    const next = p.plan(request(0));
    await slow;
    expect((await next).remarks).toEqual(["0"]);
  });
  it("关闭时撤销运行中和排队中的请求", async () => {
    const p = pool({ size: 1 });
    const active = expect(p.plan(request(500))).rejects.toMatchObject({
      name: "AbortError",
    });
    const queued = expect(p.plan(request(0))).rejects.toMatchObject({
      name: "AbortError",
    });
    await p.close();
    await Promise.all([active, queued]);
  });
});
