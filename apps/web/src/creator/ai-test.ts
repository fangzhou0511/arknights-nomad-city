import {
  applyCommand,
  getLegalActions,
} from "../../../../packages/rules/src/engine.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import {
  observing,
  type Entry,
} from "../../../../packages/rules/src/mods/trace.ts";
import { linkedCards } from "./dependencies.ts";
import { trialSubject } from "./trial-scope.ts";
import {
  START,
  botMove,
  createBench,
  legalSeat,
  listening,
  outcome,
  runTest,
  trialValues,
  settled,
  type SavedTest,
} from "./bench.ts";

/** Generate an ordinary creator test from actual bench commands. Never execute
 * actions supplied by an AI. An unrelated first turn is not a skill test. */
export async function suggestTest(
  pack: CardPack,
  cardId: string,
  alive: () => boolean,
) {
  const card = pack.cards.find((c) => c.id === cardId);
  if (!card) throw Error("请先选一张卡");
  const cards = linkedCards(pack, card.id);
  const scope = cards.length > 1 ? { cards, outside: [] } : undefined;
  const { def, hash } = await trialSubject(pack, card.id, scope);
  for (const seed of [1, 2, 3]) {
    const setup = { ...START, seed, scope };
    const moves: SavedTest["moves"] = [];
    const issues = new Map<string, number>();
    let game = listening(() => createBench(def, hash, setup), issues);
    let hit = "";
    for (let i = 0; i < 24; i++) {
      if (i % 3 === 0)
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (!alive()) return;
      const id = legalSeat(game);
      if (!id || game.phase === "finished") break;
      const command =
        getLegalActions(game, id).find(
          (a) =>
            a.command.type !== "undo" &&
            JSON.stringify(a.command).includes(hash),
        )?.command ?? botMove(game, id);
      if (!command) break;
      const rows: Entry[] = [];
      game = listening(
        () => observing(rows, () => applyCommand(game, id, command)),
        issues,
      );
      if (issues.size || rows.some((r) => r.failed)) break;
      moves.push({ id, command });
      hit ||=
        rows.find(
          (r) => r.card === def.name && !r.skipped && (!r.threshold || r.hit),
        )?.path ?? "";
      if (!hit || !settled(game)) continue;
      const test: SavedTest = {
        name: def.name + " · 种子 " + seed + " · " + moves.length + " 步",
        hash,
        setup,
        card: cardId,
        moves,
        expect: outcome(game),
        more: trialValues(game, def, hash, setup),
      };
      if (!runTest(def, hash, test).length) return { test, hit };
      break;
    }
  }
  throw Error(
    "前三个种子开局各 24 步内没有找到可重走的本卡触发。可以在试玩里手动摆局面，再存成测试。",
  );
}
