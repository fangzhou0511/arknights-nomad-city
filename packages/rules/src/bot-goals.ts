import { BASIC } from "./data.ts";
import type { PublicBonus } from "./fan/types.ts";
import { scriptOf } from "./fan/script.ts";
import { roundsLeft } from "./bot-pace.ts";
import type {
  GameState,
  PlayerView,
  Resource,
  Reward,
  Wallet,
} from "./types.ts";

type Board = GameState | PlayerView;

/** Whole bonus points and a separate, discounted value of unfinished
 * objectives. A basic resource can satisfy both a specific and a group
 * threshold. Never add progress to an already paid threshold. */
export function objective(board: Board, wallet: Wallet, change?: Reward) {
  const bonuses = scriptOf(board)?.publicBonuses;
  let earned = 0,
    potential = 0;
  if (bonuses) {
    const left = board.phase === "finished" ? 0 : roundsLeft(board) - 1;
    const have = (r: Resource) => wallet[r] + (change?.[r] ?? 0);
    const missingFor = (needs: PublicBonus["needs"]) => {
      let basic = 0,
        other = 0;
      for (const r of Object.keys(needs) as (keyof typeof needs)[]) {
        if (r === "basicTotal") continue;
        const missing = Math.max(0, needs[r]! - have(r));
        if (BASIC.includes(r)) basic += missing;
        else other += missing;
      }
      return (
        other +
        Math.max(
          basic,
          (needs.basicTotal ?? 0) - BASIC.reduce((n, r) => n + have(r), 0),
        )
      );
    };
    for (const { points, needs, alternatives } of bonuses) {
      let gap = missingFor(needs);
      for (const path of alternatives ?? [])
        gap = Math.min(gap, missingFor(path));
      if (!gap) earned += points;
      else if (left > 0)
        potential += (points * Math.min(1, left / gap)) / (1 + gap);
    }
  }
  return { earned, potential };
}

/** Project one whole payment or collection, including pending harvest tolls. */
export function objectiveChange(view: PlayerView, pending: Reward) {
  if (!scriptOf(view)?.publicBonuses) return;
  const wallet = view.players.find((p) => p.id === view.me)!.wallet;
  const before = objective(view, wallet, pending);
  return (change: Reward) => {
    const net = { ...pending };
    for (const key of Object.keys(change) as Resource[])
      net[key] = (net[key] ?? 0) + change[key]!;
    const after = objective(view, wallet, net);
    return after.earned - before.earned + after.potential - before.potential;
  };
}
