// 人机线程出一次错，服务端就让它走「第一个合法选项」，而且不提示，人机会变得很笨。
// 手机上这种错并不少见：切到后台时整个 App 被冻住，时钟却照走，
// 切回来那一刻「想太久」的计时先到，好好的线程被当成卡死。
// 这里接住每一次失败：换一个新线程重想，还不行就在服务端线程里自己想。
// 每一步想了多久、谁想的都记下来（journal.ts），导出记录时能看到。
import {
  BotPool,
  BotQueueFullError,
  type BotExecutor,
  type BotPlan,
  type BotRequest,
} from "@pkg/apps/server/src/bot-pool.ts";
import { projectView } from "@pkg/packages/rules/src/engine.ts";
import { planBotTurn } from "@pkg/packages/rules/src/bot.ts";

type Note = (kind: string, more: Record<string, unknown>) => void;
/** 换几次新线程；都不行才自己想。 */
const AGAIN = 2;

export class SteadyBots implements BotExecutor {
  private pool: BotPool;
  private note: Note;
  constructor(pool: BotPool, note: Note) {
    this.pool = pool;
    this.note = note;
  }
  async plan(request: BotRequest, signal?: AbortSignal): Promise<BotPlan> {
    const { game, playerId, roomId, profile } = request;
    const step = {
      room: roomId,
      who: playerId,
      level: profile.difficulty,
      round: game.round,
      what: game.decision?.kind ?? game.phase,
    };
    let from = Date.now();
    const spent = () => Date.now() - from;
    for (let turn = 0; turn < AGAIN; turn++) {
      from = Date.now();
      try {
        const plan = await this.pool.plan(request, signal);
        this.note("人机", { ...step, ms: spent(), by: turn ? "重想" : "线程" });
        return plan;
      } catch (error) {
        if (signal?.aborted || error instanceof BotQueueFullError) throw error;
        this.note("人机出错", {
          ...step,
          ms: spent(),
          text: String((error as Error)?.message ?? error),
        });
      }
    }
    from = Date.now();
    try {
      const plan = this.think(request);
      this.note("人机", { ...step, ms: spent(), by: "自己想" });
      return plan;
    } catch (error) {
      this.note("人机出错", {
        ...step,
        ms: spent(),
        by: "自己想",
        text: String((error as Error)?.stack ?? error).slice(0, 600),
      });
      throw error;
    }
  }
  /** 不推演的普通走法，几十毫秒就好，不会卡住对局。 */
  private think({ game, playerId, profile, memory, roomId }: BotRequest) {
    return planBotTurn(projectView(game, playerId), profile, memory, roomId);
  }
  close() {
    return this.pool.close();
  }
}
