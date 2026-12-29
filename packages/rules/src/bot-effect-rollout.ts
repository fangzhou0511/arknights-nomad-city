import {
  simulateBotCommand,
  projectView,
  regionStandings,
  resourceScoring,
} from "./engine.ts";
import { fanModule } from "./fan/index.ts";
import { goodsPoints } from "./bot-goods.ts";
import { objective } from "./bot-goals.ts";
import { defaultValues, rewardWorth, upgradeWorth } from "./bot-enterprise.ts";
import { determinize } from "./bot-lookahead.ts";
import { roundsLeft } from "./bot-pace.ts";
import { resourceValues } from "./bot-resources.ts";
import { teamEffect, teamSimulationAllowed } from "./bot-teams.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

const MAX_COMMANDS = 7;
const MAX_QUEUE = 32;
const prices = defaultValues();
type Choose = (view: PlayerView) => LegalAction | null;
const me = (v: PlayerView) => v.players.find((p) => p.id === v.me)!;

/** Inspect public declarations, not whether a private variable was set. */
function privatePack(id: string) {
  const mod = fanModule(id);
  return !mod || Object.values(mod.zones ?? {}).some((z) => z.see === "self");
}

function points(v: PlayerView) {
  const p = me(v);
  const { earned, potential } = objective(v, p.wallet);
  let total = p.wallet.score + earned + potential;
  for (const r of v.regionStandings ?? regionStandings(v))
    if (r.winner === v.me || r.shared?.includes(v.me)) total += r.points;
  // Never call a scenario's custom scoring or victory expressions.
  return total + goodsPoints(v, p.goods);
}

/** Price the entire net payment at the original thresholds, including
 * Martin's iron from newly stacked facilities. */
function resources(before: PlayerView, after: PlayerView) {
  const { price, rates } = resourceValues(before, prices);
  const next = resourceScoring(me(after), after.players.length, after.rules);
  return rates.reduce(
    (total, r, i) =>
      total + price(r.resource, next[i].have - r.have) / prices.score,
    0,
  );
}

/** Level rewards have already been paid by the engine. Count only new
 * trigger opportunities, pricing both levels against the same position. */
function enterpriseChange(before: PlayerView, after: PlayerView) {
  if (
    !before.expansion ||
    (roundsLeft(before) <= 1 && before.phase === "cleanup")
  )
    return 0;
  const a = me(before).enterprise,
    b = me(after).enterprise;
  let value = 0;
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const old = a[id] ?? 0,
      now = b[id] ?? 0;
    if (old === now) continue;
    const start = old < now ? before : after;
    let gain = upgradeWorth(start, id, prices, Math.abs(now - old));
    for (
      let level = Math.min(old, now) + 1;
      level <= Math.max(old, now);
      level++
    )
      gain -= rewardWorth(start, id, level, prices);
    value += (Math.sign(now - old) * gain) / prices.score;
  }
  return value;
}

const same = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

// Only a single public card returned to the bottom. Keep the payment and
// the public removal, never offer the sampled replacement to the chooser.
function publicSwap(start: GameState, s: GameState, removed: string) {
  const [drawn, ...rest] = start.facilityDeck;
  const visible = start.market.filter((id) => id !== removed);
  if (
    !drawn ||
    visible.length !== start.market.length - 1 ||
    !same(s.market, [...visible, drawn]) ||
    !same(s.facilityDeck, [...rest, removed]) ||
    (s.decision && JSON.stringify(s.decision).includes(drawn))
  )
    return;
  return visible;
}

function uncertain(start: GameState, s: GameState, me: string) {
  if (
    s.randomState !== start.randomState ||
    !same(s.operativeDeck, start.operativeDeck) ||
    !same(s.enterpriseDeck, start.enterpriseDeck) ||
    Object.keys(start.eventDecks).some(
      (k) => !same(s.eventDecks[k], start.eventDecks[k]),
    )
  )
    return true;
  // A market refill is incidental to construction. A draw kept, used or
  // searched for inside the chain would value one arbitrary sampled card.
  const filled = start.facilityDeck.length - s.facilityDeck.length;
  if (
    filled < 0 ||
    !same(s.facilityDeck, start.facilityDeck.slice(filled)) ||
    start.facilityDeck.slice(0, filled).some((x) => !s.market.includes(x))
  )
    return true;
  return s.players.some((p, i) => {
    const old = start.players[i];
    return (
      p.id !== me &&
      (!same(p.hand, old.hand) ||
        !same(p.coveredFlows ?? [], old.coveredFlows ?? []) ||
        old.selected !== p.selected ||
        old.revealed !== p.revealed)
    );
  });
}

/** Resolve just this effect through its own prompts on a redrawn copy.
 * Compare siblings at the same menu only. Undefined means keep the prior.
 * No second action, other seat, simultaneous choice or new round is played. */
export function effectRollout(
  state: GameState,
  view: PlayerView,
  action: LegalAction,
  choose: Choose,
  refine?: (
    before: GameState,
    after: GameState,
    net: number,
  ) => number | undefined,
  stopOnRepeat = false,
  extendedDual = false,
): number | undefined {
  if (
    state.parallel ||
    state.companyDecks ||
    state.phase === "finished" ||
    state.revision !== view.revision ||
    state.phase !== view.phase ||
    state.round !== view.round ||
    state.active !== view.active ||
    state.script !== view.script ||
    (state.script && privatePack(state.script)) ||
    !teamSimulationAllowed(state) ||
    view.players.some((p) => Object.keys(p.fanState ?? {}).some(privatePack))
  )
    return;
  try {
    let seed = 1;
    const start = determinize(
      { ...state, log: [], rollback: undefined },
      view.me,
      () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    );
    // A scenario can enqueue every seat's stage in advance. Stop exactly
    // before the next stage turn, preserving this choice's own continuation.
    if (start.stage) {
      const index = start.queue.findIndex((step) =>
        /^fan:[^:]+:stage-(turn|lap|over)$/.test(step.kind),
      );
      if (index >= 0) start.queue.length = index;
    }
    let s = start;
    let comparison = start;
    let candidate: LegalAction | null = action;
    let current = view;
    // Two faces can each enqueue a fee, marker transfers, a target and
    // a company trigger. Keep single actions and search rollouts short.
    const limit =
      extendedDual &&
      action.command.type === "role" &&
      (action.command.mode === "strategy-tactic" ||
        action.command.mode === "tactic-strategy")
        ? 20
        : MAX_COMMANDS;
    for (let i = 0; i < limit; i++) {
      if (!candidate || s.queue.length > MAX_QUEUE) return;
      const pick = candidate;
      const legal = current.actions.find(
        (v) =>
          v.id === pick.id &&
          JSON.stringify(v.command) === JSON.stringify(pick.command),
      );
      if (
        !legal ||
        legal.command.type === "end" ||
        legal.command.type === "undo"
      )
        return;
      const option = s.decision?.options.find(
        (o) => o.id === legal.command.optionId,
      );
      if ((option?.steps.length ?? 0) + s.queue.length > MAX_QUEUE) return;
      s = simulateBotCommand(s, view.me, legal.command);
      if (comparison !== start) {
        // Another use of the market needs the missing card. Fall back.
        if (
          !same(comparison.market, s.market) ||
          !same(comparison.facilityDeck, s.facilityDeck)
        )
          return;
      } else if (
        extendedDual &&
        start.round === 1 &&
        start.players.length === 2 &&
        action.command.type === "role" &&
        current.decision?.kind === "market-remove" &&
        option?.steps[0]?.kind === "market-remove-at" &&
        option.steps[0].data?.bottom &&
        start.facilityDeck.length
      ) {
        const market = publicSwap(start, s, option.id);
        if (!market) return;
        s = { ...s, market };
        comparison = { ...start, market, facilityDeck: s.facilityDeck };
      }
      if (
        s.parallel ||
        s.phase !== start.phase ||
        s.active !== start.active ||
        s.round !== start.round ||
        s.lap !== start.lap ||
        s.stage?.name !== start.stage?.name ||
        uncertain(comparison, s, view.me)
      )
        return;
      // Recurring conversion menus offer another independent purchase.
      const repeated =
        stopOnRepeat &&
        refine &&
        s.decision?.playerId === view.me &&
        !s.decision.private &&
        s.decision.kind.startsWith("fan-") &&
        s.decision.kind === view.decision?.kind;
      if (!s.decision || repeated) {
        if (!repeated && s.queue.length) return;
        const after = projectView(s, view.me, { historical: true });
        const net =
          teamEffect(view, after) ??
          points(after) -
            points(view) +
            resources(view, after) +
            enterpriseChange(view, after);
        if (!Number.isFinite(net)) return;
        const result = refine ? refine(start, s, net) : net;
        return Number.isFinite(result) ? result : undefined;
      }
      // A newly revealed secret prompt (e.g. peeking at another player's
      // role) must not turn a sampled card into a known future outcome.
      if (
        s.decision.playerId !== view.me ||
        s.decision.private ||
        i + 1 === limit
      )
        return;
      current = projectView(s, view.me);
      candidate = choose(current);
    }
  } catch {
    // A sampled card might not satisfy a requirement. Never score a partial effect.
    return;
  }
}
