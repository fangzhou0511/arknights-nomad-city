import { parentPort } from "node:worker_threads";
import { projectView } from "../../../packages/rules/src/engine.ts";
import { planBotTurn } from "../../../packages/rules/src/bot.ts";
import {
  registerCards,
  releaseServerPacks,
} from "../../../packages/rules/src/mods/register.ts";
import type { BotRequest } from "./bot-pool.ts";
import type { SearchStats } from "../../../packages/rules/src/bot-lookahead.ts";

// Each worker plans one move at a time; never retain another room's custom skills.
let currentPacks = new Set<string>();
const search = { decisions: 0, completed: 0, fallback: 0, elapsedMs: 0 };
function trackSearch(stats: SearchStats) {
  search.decisions++;
  if (stats.samples === stats.target) search.completed++;
  if (!stats.samples) search.fallback++;
  search.elapsedMs += stats.elapsedMs;
  if (search.decisions % 100 === 0)
    console.info(JSON.stringify({ event: "bot-search", ...search }));
}

parentPort!.on(
  "message",
  ({ id, request }: { id: number; request: BotRequest }) => {
    try {
      const { game, playerId, profile, memory, roomId, packs } = request;
      const nextPacks = new Set((packs ?? []).map((p) => p.hash));
      releaseServerPacks(
        new Set([...currentPacks].filter((h) => !nextPacks.has(h))),
      );
      currentPacks = nextPacks;
      for (const pack of packs ?? []) registerCards(pack.hash, pack.cards);
      const plan = planBotTurn(
        projectView(game, playerId),
        profile,
        memory,
        roomId,
        game,
        undefined,
        trackSearch,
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
