import {
  redZoneOpensAt,
  OFFICIAL_NUMBERS,
} from "../../../packages/rules/src/data.ts";
import { routeTo } from "../../../packages/rules/src/engine.ts";
import { fanMainCityMove } from "../../../packages/rules/src/fan/index.ts";
import type {
  GameState,
  PlayerView,
} from "../../../packages/rules/src/types.ts";

/** Steps from the city to every resource point, one stretch of road each. */
function stepsFrom(game: PlayerView, start: string) {
  const steps = new Map([[start, 0]]);
  const queue = [start];
  for (const at of queue)
    for (const road of game.board.roads)
      if (road.nodes.includes(at))
        for (const next of road.nodes)
          if (!steps.has(next)) {
            steps.set(next, steps.get(at)! + 1);
            queue.push(next);
          }
  return steps;
}

/**
 * Why the city cannot go to a resource point now, and why it cannot be
 * explored, while a main action is still open: a place that does nothing
 * when clicked looks broken. The rules decide; this only says what they saw.
 */
export function whyNot(
  game: PlayerView,
  id: string,
): { move?: string; explore?: string } {
  const node = game.board.nodes.find((n) => n.id === id);
  const me = game.players.find((p) => p.id === game.me);
  if (
    !node ||
    !me?.city ||
    me.city === id ||
    game.phase !== "actions" ||
    game.decision ||
    !game.actions.some((a) => a.command.type === "main")
  )
    return {};
  const opens = redZoneOpensAt(game.players.length, game.rules);
  if (node.tier === "red" && game.round < opens)
    return { move: `红区第 ${opens} 回合才开放` };
  const why: { move?: string; explore?: string } = {};
  const goes = game.cityDestinations ?? [];
  if (!goes.some((d) => d.target === id)) {
    const steps = stepsFrom(game, me.city);
    const far = steps.get(id) ?? 0;
    const there = game.players.find((p) => p.city === id);
    const cost = fanMainCityMove(
      me as never,
      game.rules?.cityCost ?? OFFICIAL_NUMBERS.cityCost,
    ).oreCost;
    if (far > 1) {
      // The points one step before it, those open to the city now first.
      const before = [
        ...new Set(
          game.board.roads
            .filter((r) => r.nodes.includes(id))
            .flatMap((r) => r.nodes)
            .filter((n) => steps.get(n) === far - 1),
        ),
      ];
      const open = before.filter((n) => goes.some((d) => d.target === n));
      why.move =
        far === 2
          ? `不相邻，要先到 ${(open.length ? open : before).join(" 或 ")}`
          : `不相邻，离你的城市 ${far} 步`;
    } else if (there) why.move = `${there.name} 的城市停在这里`;
    else if (me.wallet.ore < cost)
      why.move = `要 ${cost} 源石，你有 ${me.wallet.ore}`;
    else why.move = "现在不能停在这里";
  }
  if (
    !game.sites[id].resource &&
    !game.explorationTargets?.some((p) => p.target === id)
  ) {
    // Tolls are read off the table alone, which a player's view has in full.
    const toll = routeTo(game as unknown as GameState, me.id, id).cost;
    why.explore =
      toll > me.wallet.cash
        ? `路费 ${toll} 金券，你有 ${me.wallet.cash}`
        : "现在不能探索";
  }
  return why;
}
