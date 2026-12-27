import {
  applyCommand,
  getParallelChoiceToken,
  projectView,
  routeTo,
  scoreGame,
} from "./engine.ts";
import { effectRollout } from "./bot-effect-rollout.ts";
import { defaultValues } from "./bot-enterprise.ts";
import { determinize } from "./bot-lookahead.ts";
import { nativeTable } from "./bot-native-ability.ts";
import { roundsLeft, shortDuel } from "./bot-pace.ts";
import { returnCost } from "./bot-recruit.ts";
import { openingScore, roadOpportunity } from "./bot-opening-payoff.ts";
import { mainOpportunity } from "./bot-opportunity.ts";
import { DEFAULT_WEIGHTS } from "./bot-weights.ts";
import { resourceValues } from "./bot-resources.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

type Row = { action: LegalAction; score: number; index: number };
type Choose = (v: PlayerView) => LegalAction | null;

// A site can pay once before a temporary marker must go back at cleanup.
// Additional markers on the same node do not create additional harvests.
function harvestChange(before: GameState, after: GameState, me: string) {
  if (before.rules?.harvests === 0) return 0;
  const value = defaultValues();
  let total = 0;
  for (const { id } of before.board.nodes) {
    const site = after.sites[id];
    if (
      !site.resource ||
      site.modLocked ||
      site.resource !== before.sites[id].resource
    )
      continue;
    for (const p of before.players) {
      const occupied = (s: GameState) =>
        s.sites[id].slots.includes(p.id) || s.players[p.seat].city === id;
      const change = Number(occupied(after)) - Number(occupied(before));
      if (!change || !p.city) continue;
      const board = change > 0 ? after : before;
      const toll = routeTo(board, p.id, id).cost;
      if (toll > board.players[p.seat].wallet.cash) continue;
      const gain = Math.max(
        0,
        value[site.resource] * site.amount - toll * value.cash,
      );
      total +=
        change * gain * (p.id === me ? 1 : -1 / (before.players.length - 1));
    }
  }
  return total / value.score;
}

// Compare one affordable follow-up, including the actual payment.
function buildOption(s: GameState, me: string, patterns = false) {
  if (s.mainDone || s.mainRemaining <= 0 || s.active !== s.first) return 0;
  const v = projectView(s, me);
  const actions = v.actions.filter(
    (a) => a.command.type === "main" && a.command.action === "build",
  );
  if (!actions.length) return 0;
  const value = defaultValues();
  return (
    (mainOpportunity(
      { ...v, actions },
      s,
      actions.map(() => 0),
      DEFAULT_WEIGHTS,
      value,
      resourceValues(v, value).price,
      false,
      patterns,
    )?.worth ?? 0) / value.score
  );
}

// One immediate build OR one build financed by a single reachable harvest.
// Keep today's costs and public offers fixed, discount the incremental
// opportunity because another seat can take the card. The harvest itself
// is already priced in harvestChange. Never add the two builds together.
export function openingBuild(s: GameState, me: string) {
  if (
    s.round !== 1 ||
    s.players.length !== 2 ||
    roundsLeft(s) < 2 ||
    s.mainDone ||
    s.mainRemaining <= 0 ||
    s.active !== s.first ||
    s.players[s.active].id !== me
  )
    return buildOption(s, me);
  const now = buildOption(s, me, true);
  const p = s.players[s.active];
  if (!p.city || s.rules?.harvests === 0) return now;
  const value = defaultValues();
  let best = 0;
  let wallet: typeof p.wallet | undefined;
  for (const { id } of s.board.nodes) {
    const site = s.sites[id];
    if (
      !site.resource ||
      site.modLocked ||
      (id !== p.city && !site.slots.includes(me))
    )
      continue;
    const toll = routeTo(s, me, id).cost;
    const gain = site.amount * value[site.resource] - toll * value.cash;
    if (gain <= best || toll > p.wallet.cash) continue;
    best = gain;
    wallet = { ...p.wallet, cash: p.wallet.cash - toll };
    wallet[site.resource] += site.amount;
  }
  if (!wallet) return now;
  const players = s.players.slice();
  players[s.active] = { ...p, wallet };
  const later = buildOption({ ...s, players }, me, true);
  return now + Math.max(0, later - now) / 2;
}

/** Reuse the same continuation for choosing the role and ordering its
 * faces. Unresolved payments and unknown cleanup chains keep their prior. */
export function openingPlay(
  before: GameState,
  after: GameState,
  net: number,
  me: string,
  choose: Choose,
  hard = false,
) {
  if (after.scheduled.length < before.scheduled.length) return;
  const pending = after.scheduled.slice(before.scheduled.length);
  const upgrade =
    hard &&
    before.round <= 3 &&
    pending.length > 0 &&
    pending.length <= 3 &&
    pending.every(
      ({ at, step }) =>
        at === "cleanup" && step.actor === me && step.kind === "upgrade",
    );
  const returns = upgrade
    ? cleanupUpgrades(after, pending, me, choose)
    : pending.length
      ? returnCost(
          { ...after, scheduled: pending },
          me,
          choose,
          (s, id) => openingScore(s, id).lead,
        )
      : 0;
  if (returns === undefined) return;
  const sameMarket =
    before.market.length === after.market.length &&
    before.market.every((x, i) => x === after.market[i]);
  const p = before.players[before.first],
    q = after.players[after.first];
  const changed =
    before.mainRemaining !== after.mainRemaining ||
    (Object.keys(p.wallet) as Array<keyof typeof p.wallet>).some(
      (k) => k !== "score" && p.wallet[k] !== q.wallet[k],
    );
  const forecast = before.round === 1 && before.players.length === 2;
  const visible =
    forecast && !sameMarket
      ? {
          ...after,
          market: after.market.filter((id) => before.market.includes(id)),
        }
      : after;
  const next =
    forecast || (sameMarket && changed)
      ? openingBuild(visible, me) - openingBuild(before, me)
      : 0;
  return (
    net +
    openingScore(after, me).correction -
    openingScore(before, me).correction +
    returns +
    harvestChange(before, after, me) +
    (hard && before.round <= 3 ? roadOpportunity(before, after, me) : 0) +
    next
  );
}

// Execute only the new, public cleanup upgrades in the order in which the
// role scheduled them. The ordinary rollout accounts for costs, level
// rewards and incremental triggers, so no printed reward is added again.
function cleanupUpgrades(
  after: GameState,
  pending: GameState["scheduled"],
  me: string,
  choose: Choose,
) {
  const root: GameState = {
    ...after,
    phase: "cleanup",
    scheduled: [],
    queue: [],
    decision: {
      kind: "forecast",
      title: "",
      playerId: me,
      options: [
        { id: "resolve", label: "", steps: pending.map((p) => p.step) },
      ],
    },
  };
  const view = projectView(root, me);
  const go = view.actions.find((a) => a.command.optionId === "resolve");
  if (!go) return;
  return effectRollout(root, view, go, choose, (before, next, net) => {
    if (next.scheduled.length) return;
    return (
      net +
      openingScore(next, me).correction -
      openingScore(before, me).correction
    );
  });
}

/** Compare free two-face plays at the first action window. Never resolve
 * the other seats' saved answers, prompts or queued covering effects. */
export function compareDualPlans(
  s: GameState,
  v: PlayerView,
  ranked: Row[],
  choose: Choose,
  hard = false,
) {
  const me = v.me;
  if (
    v.decision?.kind !== "select-role" ||
    v.decision.playerId !== me ||
    v.phase !== "select" ||
    s.phase !== v.phase ||
    s.revision !== v.revision ||
    s.round !== v.round ||
    s.first !== v.first ||
    v.players[v.first]?.id !== me ||
    s.players[s.first]?.id !== me ||
    s.roleBlocked ||
    ranked.length < 2 ||
    ranked.length > 12 ||
    ranked.length !== v.actions.length ||
    (!nativeTable(s) &&
      !(
        v.round === 1 &&
        shortDuel(v) &&
        !s.companyDecks &&
        s.script === v.script
      ))
  )
    return;
  const hand = v.players[v.first].hand;
  const entry = s.parallel?.players[me];
  const own = s.parallel ? entry?.decision : s.decision;
  if (
    own?.kind !== "select-role" ||
    own.playerId !== me ||
    (s.parallel &&
      (s.parallel.kind !== "select-role" ||
        entry?.ready ||
        entry?.queue.length ||
        entry?.effects.length)) ||
    (v.parallel &&
      (v.parallel.kind !== "select-role" ||
        !v.parallel.choiceToken ||
        v.parallel.choiceToken !== getParallelChoiceToken(s, me))) ||
    !ranked.every(
      ({ action: a }) =>
        a.command.type === "choose" &&
        a.command.optionId &&
        hand.includes(a.command.optionId),
    )
  )
    return;
  try {
    let seed = 1;
    // The legacy single-seat barrier runs the normal select-role-at and
    // begin-actions steps. Do not submit a command to any other seat.
    const root = determinize(
      {
        ...s,
        parallel: null,
        decision: own,
        log: [],
        rollback: undefined,
        queue: [{ kind: "begin-actions", actor: me, data: {} }],
      },
      me,
      () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    );
    const opening = v.round <= 3;
    const weight = 1 / Math.sqrt(Math.max(1, roundsLeft(v)));
    // Rollout already prices payments and our own full region delta.
    // Retain the expert score and discount both sides' provisional leads.
    const correction = (state: GameState) => {
      const scores = scoreGame(state);
      const control = (p: (typeof scores)[number]) =>
        Object.values(p.regions).reduce((a, b) => a + b, 0);
      const own = scores.find((p) => p.playerId === me)!;
      const rival = Math.max(
        ...scores
          .filter((p) => p !== own)
          .map((p) => p.total - (1 - weight) * control(p)),
      );
      return (
        Object.values(own.expert ?? {}).reduce((a, b) => a + b, 0) -
        (1 - weight) * control(own) -
        rival
      );
    };
    const values = new Map<Row, number>();
    for (const row of ranked) {
      if (row.score <= -50) continue;
      const trial = applyCommand(root, me, row.action.command);
      if (
        trial.phase !== "actions" ||
        trial.round !== v.round ||
        trial.active !== v.first ||
        trial.parallel ||
        trial.decision ||
        trial.queue.length ||
        trial.randomState !== root.randomState ||
        trial.players[trial.active].selected !== row.action.command.optionId
      )
        continue;
      const menu = projectView(trial, me);
      let modes = menu.actions.filter(
        (a) =>
          a.command.type === "role" &&
          (a.command.mode === "strategy-tactic" ||
            a.command.mode === "tactic-strategy"),
      );
      if (opening && !modes.length)
        modes = menu.actions.filter(
          (a) =>
            a.command.type === "role" &&
            (a.command.mode === "strategy" || a.command.mode === "tactic"),
        );
      if (!modes.length || (!opening && modes.length !== 2)) continue;
      const prior = opening ? 0 : correction(trial);
      const outcomes = modes.map((a) =>
        effectRollout(
          trial,
          menu,
          a,
          choose,
          (before, after, net) => {
            if (opening) {
              if (
                after.players[v.first].persistent.length !==
                before.players[v.first].persistent.length
              )
                return;
              return openingPlay(before, after, net, me, choose, hard);
            }
            // A newly unlocked main action or lasting ability needs a
            // longer horizon. Leave the existing role prior in charge.
            if (
              after.scheduled.length < before.scheduled.length ||
              after.mainRemaining !== before.mainRemaining ||
              after.players[v.first].persistent.length !==
                before.players[v.first].persistent.length
            )
              return;
            const pending = after.scheduled.slice(before.scheduled.length);
            const returns = pending.length
              ? returnCost({ ...after, scheduled: pending }, me, choose)
              : 0;
            if (returns === undefined) return;
            return net + correction(after) - prior + weight * returns;
          },
          false,
          true,
        ),
      );
      if (outcomes.every((x): x is number => x !== undefined))
        values.set(row, Math.max(...outcomes));
    }
    if (values.size < 2) return;
    // Keep the resolved group's mean prior against unknown cards. In
    // opening rounds compare the actual outcomes within that group,
    // retaining persona and fatigue order for equal outcomes.
    const average =
      [...values.values()].reduce((a, b) => a + b, 0) / values.size;
    const unit = defaultValues().score;
    const prior =
      [...values.keys()].reduce((n, row) => n + row.score, 0) / values.size;
    for (const [row, gain] of values)
      row.score = opening
        ? prior + unit * (gain - average)
        : row.score + (unit / 2) * Math.max(-1, Math.min(1, gain - average));
    ranked.sort(
      (a, b) => b.score - a.score || (opening ? 0 : a.index - b.index),
    );
  } catch {
    // If the visible selection is no longer legal, preserve its prior.
  }
}
