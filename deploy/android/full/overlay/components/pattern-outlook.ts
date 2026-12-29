import { PATTERN_BY_ID } from "../../../../packages/rules/src/data.ts";
import { patternMatches } from "../../../../packages/rules/src/engine.ts";
import type {
  Player,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";

/**
 * Only compare combinations the city has right now. Declaring spends these
 * cells, so another pattern survives if ANY of its matches avoids all of them.
 * Do not predict facilities, tokens or other effects gained afterwards.
 */
export function patternOutlook(game: PlayerView, declaring?: string) {
  const me = game.players.find((p) => p.id === game.me);
  if (!me || !declaring || !game.decision) return null;
  const others = [...new Set(game.patterns)]
    .filter((id) => id !== declaring && PATTERN_BY_ID[id])
    .map((id) => ({
      name: PATTERN_BY_ID[id].name,
      matches: patternMatches(me as unknown as Player, id),
    }))
    .filter(({ matches }) => matches.length > 0);
  if (!others.length) return null;

  const result = new Map<string, { keep: string[]; lose: string[] }>();
  for (const action of game.actions) {
    const preview = game.decision.options.find(
      (o) => o.id === action.command.optionId,
    )?.preview;
    const cells = preview?.cells;
    // Incomplete data from an older room: show the original choices only.
    if (preview?.patternId !== declaring || !cells?.length) return null;
    const keep: string[] = [];
    const lose: string[] = [];
    for (const { name, matches } of others) {
      const left = matches.some((m) =>
        m.every((cell) => !cells.includes(cell)),
      );
      (left ? keep : lose).push(name);
    }
    result.set(action.id, { keep, lose });
  }
  return result;
}
