/**
 * Plays a card through whole games for the AI that wrote it. It runs in a
 * thread of its own, so that neither the tables nor the page wait for it.
 */
import { parentPort, workerData } from "node:worker_threads";
import type { CardPack } from "../../../packages/rules/src/mods/pack.ts";
import { registerPack } from "../../../packages/rules/src/mods/register.ts";
import {
  faceless,
  withoutMarks,
} from "../../../packages/rules/src/mods/draft.ts";
import { RESOURCE_NAMES } from "../../../packages/rules/src/data.ts";
import { syncPackCards } from "../../../packages/shared/fan-cards.ts";
import {
  newReport,
  playGame,
  START,
  unseen,
  type Report,
} from "../../../packages/shared/card-bench.ts";
import type { ModuleDef } from "../../../packages/rules/src/mods/compile.ts";

export type TrialRequest = {
  pack: CardPack;
  cards: number[];
  games: number;
  seed: number;
  milliseconds: number;
};
export type TrialResult = {
  card: string;
  games: number;
  finished: number;
  troubles: { text: string; count: number }[];
  stuck: string[];
  used: {
    what: string;
    times: number;
    /** What one use brought its player on average. */
    average?: Record<string, number>;
    example?: string[];
  }[];
  untried: string[];
};
const tenth = (n: number) => Math.round(n * 10) / 10;
function told(def: ModuleDef, report: Report): TrialResult {
  return {
    card: def.name,
    games: report.games,
    finished: report.finished,
    troubles: [...report.troubles].map(([text, count]) => ({ text, count })),
    stuck: report.stuck,
    used: [...report.uses.values()]
      .sort((a, b) => b.count - a.count)
      .map((use) => ({
        what: use.label,
        times: use.count,
        ...(use.measured
          ? {
              average: Object.fromEntries(
                [
                  ...Object.entries(use.sum).map(
                    ([key, n]) => [RESOURCE_NAMES[key as "rock"], n] as const,
                  ),
                  ["影响力", use.influence] as const,
                ]
                  .map(([name, n]) => [name, tenth(n / use.measured)] as const)
                  .filter(([, n]) => n),
              ),
            }
          : {}),
        ...(use.example?.length ? { example: use.example } : {}),
      })),
    untried: unseen(def, report),
  };
}

const { pack, cards, games, seed, milliseconds } = workerData as TrialRequest;
const played = faceless(withoutMarks(pack));
const hash = registerPack(played);
syncPackCards();
const SIDES = ["AAAA", "BBBB", "AABB", "BBAA", "ABAB", "BABA"];
const until = Date.now() + milliseconds;
const reports = cards.map(() => newReport());
// One game of each card before the second of any, should time run out.
for (let n = 0; n < games; n++)
  cards.forEach((card, i) => {
    const def = played.cards[card];
    if (Date.now() > until) return;
    // Both sides of every dilemma get their turn, also after one another.
    const sides = def.expert && SIDES[n % SIDES.length];
    const setup = {
      ...START,
      seed: seed + n,
      curious: true,
      ...(sides ? { sides } : {}),
    };
    for (const _ of playGame(def, hash, setup, reports[i]))
      if (Date.now() > until) break;
  });
parentPort!.postMessage(
  cards.map((card, i) => told(played.cards[card], reports[i])),
);
