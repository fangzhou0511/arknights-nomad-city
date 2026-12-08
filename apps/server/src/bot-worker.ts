import { parentPort } from "node:worker_threads";
import { projectView } from "../../../packages/rules/src/engine.ts";
import { planBotTurn } from "../../../packages/rules/src/bot.ts";
import type { BotRequest } from "./bot-pool.ts";

parentPort!.on(
  "message",
  ({ id, request }: { id: number; request: BotRequest }) => {
    try {
      const { game, playerId, profile, memory, roomId } = request;
      const plan = planBotTurn(
        projectView(game, playerId),
        profile,
        memory,
        roomId,
        game,
      );
      parentPort!.postMessage({ id, plan });
    } catch (error) {
      parentPort!.postMessage({
        id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
);
