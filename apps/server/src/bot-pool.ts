import { Worker } from "node:worker_threads";
import type { planBotTurn } from "../../../packages/rules/src/bot.ts";
import type {
  BotMemory,
  BotProfile,
} from "../../../packages/rules/src/bot-personas.ts";
import type { ModuleDef } from "../../../packages/rules/src/mods/compile.ts";
import type { GameState } from "../../../packages/rules/src/types.ts";

export type BotRequest = {
  game: GameState;
  playerId: string;
  profile: BotProfile;
  memory?: BotMemory;
  roomId: string;
  /** Card packs in this game; every worker has card tables of its own. */
  packs?: { hash: string; cards: ModuleDef[] }[];
};
export type BotPlan = ReturnType<typeof planBotTurn>;
export type BotExecutor = {
  plan(request: BotRequest, signal?: AbortSignal): Promise<BotPlan>;
  close(): Promise<void>;
};
export class BotQueueFullError extends Error {
  constructor() {
    super("Bot worker queue is full");
  }
}
type Task = {
  id: number;
  request: BotRequest;
  resolve: (plan: BotPlan) => void;
  reject: (error: Error) => void;
  signal?: AbortSignal;
  abort?: () => void;
  settled: boolean;
};
type Slot = {
  worker: Worker;
  task?: Task;
  timer?: ReturnType<typeof setTimeout>;
  retiring?: boolean;
};

/** One bounded queue for all rooms; CPU work never occupies the HTTP/WS loop. */
export class BotPool implements BotExecutor {
  private slots: Slot[] = [];
  private queue: Task[] = [];
  private sequence = 0;
  private closed = false;
  private size: number;
  private maxQueued: number;
  private timeoutMs: number;
  private workerUrl: URL;
  constructor(
    options: {
      size?: number;
      maxQueued?: number;
      timeoutMs?: number;
      workerUrl?: URL;
    } = {},
  ) {
    this.size = options.size ?? 1;
    this.maxQueued = options.maxQueued ?? 64;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.workerUrl =
      options.workerUrl ?? new URL("./bot-worker.ts", import.meta.url);
    if (
      ![this.size, this.maxQueued, this.timeoutMs].every(
        (v) => Number.isSafeInteger(v) && v > 0,
      ) ||
      this.size > 8
    )
      throw new Error("Invalid bot worker limits");
  }
  plan(request: BotRequest, signal?: AbortSignal): Promise<BotPlan> {
    if (this.closed || signal?.aborted)
      return Promise.reject(
        new DOMException("Bot task cancelled", "AbortError"),
      );
    if (this.queue.length >= this.maxQueued)
      return Promise.reject(new BotQueueFullError());
    return new Promise((resolve, reject) => {
      const task: Task = {
        id: ++this.sequence,
        request,
        resolve,
        reject,
        signal,
        settled: false,
      };
      task.abort = () => {
        const index = this.queue.indexOf(task);
        if (index >= 0) this.queue.splice(index, 1);
        this.finish(task, new DOMException("Bot task cancelled", "AbortError"));
      };
      signal?.addEventListener("abort", task.abort, { once: true });
      this.queue.push(task);
      this.pump();
    });
  }
  private finish(task: Task, error?: Error, plan?: BotPlan) {
    if (task.settled) return;
    task.settled = true;
    if (task.abort) task.signal?.removeEventListener("abort", task.abort);
    if (error) task.reject(error);
    else task.resolve(plan!);
  }
  private spawn(): Slot {
    // Dev servers use --watch, which cannot be inherited by a Worker.
    const worker = new Worker(this.workerUrl, {
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
    const slot: Slot = { worker };
    this.slots.push(slot);
    worker.unref();
    worker.on(
      "message",
      (message: { id: number; plan?: BotPlan; error?: string }) => {
        const task = slot.task;
        if (!task || task.id !== message.id || slot.retiring) return;
        clearTimeout(slot.timer);
        slot.task = undefined;
        this.finish(
          task,
          message.error ? new Error(message.error) : undefined,
          message.plan,
        );
        this.pump();
      },
    );
    worker.on("error", (error) => this.retire(slot, error));
    worker.on("exit", () => this.retire(slot, new Error("Bot worker exited")));
    return slot;
  }
  private retire(slot: Slot, error: Error) {
    if (slot.retiring) return;
    slot.retiring = true;
    clearTimeout(slot.timer);
    if (slot.task) this.finish(slot.task, error);
    slot.task = undefined;
    void slot.worker.terminate().finally(() => {
      const index = this.slots.indexOf(slot);
      if (index >= 0) this.slots.splice(index, 1);
      this.pump();
    });
  }
  private pump() {
    if (this.closed) return;
    while (this.queue.length) {
      let slot = this.slots.find((s) => !s.task && !s.retiring);
      if (!slot && this.slots.length < this.size) slot = this.spawn();
      if (!slot) return;
      const task = this.queue.shift()!;
      slot.task = task;
      const assigned = slot;
      slot.timer = setTimeout(
        () => this.retire(assigned, new Error("Bot worker timed out")),
        this.timeoutMs,
      );
      try {
        slot.worker.postMessage({ id: task.id, request: task.request });
      } catch (error) {
        this.retire(
          slot,
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    }
  }
  async close() {
    this.closed = true;
    for (const task of this.queue.splice(0))
      this.finish(task, new DOMException("Bot pool closed", "AbortError"));
    await Promise.all(
      this.slots.map(async (slot) => {
        slot.retiring = true;
        clearTimeout(slot.timer);
        if (slot.task)
          this.finish(
            slot.task,
            new DOMException("Bot pool closed", "AbortError"),
          );
        await slot.worker.terminate();
      }),
    );
    this.slots = [];
  }
}
