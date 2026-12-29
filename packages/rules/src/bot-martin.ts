import { FACILITY_BY_ID } from "./data.ts";
import { BLUEPRINT_TITLES } from "./oripathy-data.ts";
import { uniqueConflict } from "./unique.ts";
import type { Facility, PlayerView, Resource } from "./types.ts";

type Seat = PlayerView["players"][number];
const cardOf = (instance: string) => FACILITY_BY_ID[instance.split("@")[0]];

/** Estimate who can use a displayed card, using only public city and wallet data.
 * Actual construction (including any special discounts) stays with the engine. */
function worth(view: PlayerView, p: Seat, card: Facility, fee = 0) {
  if (uniqueConflict(p.built, card.id)) return 0;
  const mine = p.id === view.me;
  const piles = Object.values(p.built);
  const stack =
    mine &&
    piles.some((b) => FACILITY_BY_ID[b.cardId].points < card.points) &&
    Object.values(view.sites).some((s) => s.slots.includes(p.id));
  if (!stack && piles.length >= 12) return 0;
  const cores = piles
    .flatMap((b) => [b, ...(b.layers ?? [])])
    .filter((b) => b.cardId === "core").length;
  // Martin shares an urban entry with one rival. Yellow pays a prime per core.
  const effect = card.effect.startsWith("o-urban-")
    ? Math.max(0, cores - (mine ? 1 / (view.players.length - 1) : 0)) *
      (card.effect === "o-urban-score" ? 1 : 0.7)
    : card.effect === "none"
      ? 0
      : 0.8;
  const affordable =
    p.wallet.cash >= fee &&
    (p.wallet.cash >= card.cashCost + fee ||
      Object.entries(card.cost).every(
        ([r, n]) => p.wallet[r as Resource] >= n + (r === "cash" ? fee : 0),
      ));
  const value = card.points + effect + (stack ? 0.6 : 0);
  return (affordable ? 1 : 0.3) * value;
}

/** Swapping trades ownership, covering changes the next build, tucking a
 * card underneath leaves the current offer untouched. */
export function blueprintScore(view: PlayerView, id: string) {
  const me = view.players.find((p) => p.id === view.me)!;
  const expert = me.oripathy;
  if (expert?.entrepreneur !== "martin") return;
  const [marketId, planId] = id.split("|");
  if (!planId) return;
  const market = cardOf(marketId),
    plan = cardOf(planId);
  if (!market || !plan) return;

  // Keep one copy of each exchange in the shortlist. Separate stacks are
  // distinct even if both top cards have the same name.
  const under = view.oripathy?.marketUnder ?? {};
  let earlier = 0;
  for (const a of view.actions) {
    const other = a.command.optionId ?? a.id;
    if (other >= id) continue;
    earlier++;
    const [top, next] = other.split("|");
    if (
      next &&
      cardOf(next) === plan &&
      cardOf(top) === market &&
      (top === marketId || (!under[top]?.length && !under[marketId]?.length))
    )
      return -100;
  }
  // Only 5B builds straight from private stock, at a two-coupon premium.
  const canBuild = expert.dilemmas.some((d) => d.round === 5 && d.side === "B");
  const privateValue = (card: Facility) =>
    canBuild ? worth(view, me, card, 2) : 0;
  const rivals = view.players.filter((p) => p.id !== me.id);
  const shown = (card: Facility) => {
    const mine = worth(view, me, card);
    const theirs = Math.max(0, ...rivals.map((p) => worth(view, p, card)));
    return view.mainDone ? 0.45 * mine - 0.7 * theirs : mine - 0.35 * theirs;
  };
  // Equal outcomes prefer a stable instance regardless of list order.
  const tie = -earlier * 0.00001;
  if (view.decision?.kind === "o:blueprint-swap")
    return (
      shown(plan) -
      shown(market) +
      privateValue(market) -
      privateValue(plan) +
      tie
    );
  if (view.decision?.title === BLUEPRINT_TITLES.below)
    return 0.2 * shown(plan) - privateValue(plan) + tie;
  return shown(plan) - 0.8 * shown(market) - privateValue(plan) + tie;
}
