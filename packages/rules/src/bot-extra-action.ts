import { simulateBotCommand, projectView, scoreGame } from "./engine.ts";
import {
  attachedExpert,
  canRetire,
  fanExpert,
  isExtraRole,
} from "./fan/index.ts";
import { ROLE_BY_ID } from "./data.ts";
import { effectRollout } from "./bot-effect-rollout.ts";
import { openingPlay } from "./bot-dual-plan.ts";
import { returnCost } from "./bot-recruit.ts";
import { replyRoutes } from "./bot-placement-reply.ts";
import { nativeTable } from "./bot-native-ability.ts";
import { determinize, evaluate } from "./bot-lookahead.ts";
import { defaultValues } from "./bot-enterprise.ts";
import { DEFAULT_WEIGHTS } from "./bot-weights.ts";
import { mainOpportunity } from "./bot-opportunity.ts";
import { resourceValues } from "./bot-resources.ts";
import { roundsLeft, shortDuel } from "./bot-pace.ts";
import { rulesFor } from "./scenario.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

type Ranked = { action: LegalAction; score: number; index: number };
type Choose = (v: PlayerView) => LegalAction | null;
const price = defaultValues();
const flow = (a: LegalAction) =>
  a.command.type === "role" && a.command.mode?.startsWith("flow|")
    ? a.command.mode.split("|")[1]
    : undefined;
const extra = (a: LegalAction) =>
  a.command.type === "ability" &&
  !a.command.action?.startsWith("guest:") &&
  /额外盖[牌放]|(?:收取|归还).*发动/.test(a.label);
const cover = (v: PlayerView) =>
  v.decision?.kind === "fan-cover" ||
  (v.decision?.kind === "fan-role-pick" && /盖放/.test(v.decision.title));
function hasExtraPlay(owner: PlayerView["players"][number]) {
  const expert = fanExpert(owner.oripathy?.entrepreneur);
  return (
    expert &&
    owner.oripathy?.dilemmas.some((d) =>
      /干员特派|挑选干员|额外盖[牌放]|(?:额外|再次)发动.{0,8}角色/.test(
        expert.describe(d.round, d.side),
      ),
    )
  );
}
function ordinaryFlow(a: LegalAction) {
  const role = flow(a);
  return role && !attachedExpert(role) && !isExtraRole(role);
}

// On a wide menu, first sample visible board-changing effects and
// guaranteed points. Text orders trials only; it never awards points.
function samplePriority(a: LegalAction, closing: boolean) {
  const id = a.command.optionId ?? "";
  const parts = id.split(":");
  const role = ROLE_BY_ID[flow(a) ?? (parts.length > 1 ? parts[1] : id)];
  if (!role) return 0;
  const side = parts.at(-1);
  const text =
    side === "strategy" || side === "tactic"
      ? role[side]
      : role.strategy + role.tactic;
  return (
    Number(/放置|替换|移除|部署|额外执行/.test(text)) * 2 +
    Number(/得\s*\d+\s*分|提升/.test(text)) +
    (closing && /得\s*\d+\s*分/.test(text)
      ? /提升/.test(text)
        ? 0.75
        : 0.5
      : 0)
  );
}
export function shortlistEffects<T>(
  items: T[],
  limit: number,
  action: (x: T) => LegalAction,
  closing = false,
) {
  if (items.length <= limit) return items;
  return items
    .slice()
    .sort(
      (a, b) =>
        samplePriority(action(b), closing) - samplePriority(action(a), closing),
    )
    .slice(0, limit);
}

// Returning an extra card to hand, or drawing it, is not the same as
// playing it. Keep the point when a recruit can no longer be selected
// and there is no extra play left in the current action window.
function dispatch(s: GameState, v: PlayerView, rows: Ranked[]) {
  const points = rows.find((r) => r.action.command.optionId === "score");
  if (!points) return;
  const current = v.phase === "actions" && s.players[s.active].id === v.me;
  const later =
    roundsLeft(v) > 1 || !["actions", "harvest", "cleanup"].includes(v.phase);
  const available =
    current &&
    !s.roleBlocked &&
    !s.queue.length &&
    projectView({ ...s, decision: null }, v.me).actions.some(extra);
  if (!later && !available) {
    points.score = Math.max(...rows.map((r) => r.score)) + price.score;
    return;
  }
  if (available) return;
  // A recruit replaces one card. Use the same public role priors as
  // retirement, and value the improvement only over remaining rounds.
  const p = v.players.find((x) => x.id === v.me)!;
  const weights: Record<string, number> = DEFAULT_WEIGHTS;
  const costs = [...p.hand, ...p.discard]
    .filter((id) => ROLE_BY_ID[id] && canRetire(id))
    .map((id) => weights["role_" + id] ?? weights.role_other);
  if (!costs.length) return;
  const turns = Math.max(
    1,
    roundsLeft(v) - Number(["actions", "harvest", "cleanup"].includes(v.phase)),
  );
  points.score = Math.min(...costs) + price.score / turns;
}

// Both planners start at the same public turn. Share only their first
// redraw and its random cursor. Later samples always draw a new board.
export function turnSamples(state: GameState, me: string) {
  let seed = 1;
  const draw = () =>
    determinize(
      { ...state, log: [], rollback: undefined },
      me,
      () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    );
  let first: GameState | undefined;
  return { first: () => (first ??= draw()), draw };
}

/** Compare our own visible extra-role prompts, including the fee and
 * any resulting expert score change. Never open another seat's prompt.
 * Incomplete or concealed effects retain the original policy. */
export function compareExtraActions(
  state: GameState,
  view: PlayerView,
  ranked: Ranked[],
  choose: Choose,
  hard = false,
  samples?: ReturnType<typeof turnSamples>,
) {
  const me = view.me;
  const kind = view.decision?.kind;
  const direct = kind === "fan-sermon-role";
  const fee = kind === "fan-sermon";
  const covered = cover(view);
  const owner = view.players.find((p) => p.id === me);
  const lead = ranked[0];
  const dual =
    !kind &&
    view.first === view.active &&
    !state.queue.length &&
    lead?.action.command.type === "role" &&
    /^(strategy-tactic|tactic-strategy)$/.test(lead.action.command.mode ?? "")
      ? ranked.find(
          (r) =>
            r.action.command.type === "role" &&
            r.action.command.mode ===
              (lead.action.command.mode === "strategy-tactic"
                ? "tactic-strategy"
                : "strategy-tactic"),
        )
      : undefined;
  const openingDual =
    !!dual &&
    view.round === 1 &&
    state.round === view.round &&
    state.script === view.script &&
    !state.companyDecks &&
    (shortDuel(view) || (view.players.length === 2 && nativeTable(state)));
  if (
    !owner ||
    state.parallel ||
    ranked.length < 2 ||
    state.revision !== view.revision ||
    state.decision?.kind !== kind ||
    (kind
      ? state.decision?.playerId !== me
      : state.players[state.active]?.id !== me) ||
    !(
      direct ||
      fee ||
      dual ||
      covered ||
      kind === "operative-draw" ||
      (!kind && ranked.some((r) => extra(r.action) || ordinaryFlow(r.action)))
    ) ||
    (!openingDual && !nativeTable(state))
  )
    return;
  const sort = () =>
    ranked.sort((a, b) => b.score - a.score || a.index - b.index);
  if (kind === "operative-draw") {
    if (!hasExtraPlay(owner)) return;
    dispatch(state, view, ranked);
    sort();
    return;
  }
  if (covered && state.phase !== "actions") {
    // At the opening cover prompt no action window exists yet. Compare
    // only the visible cards, using their ordinary selection priors.
    const weights: Record<string, number> = DEFAULT_WEIGHTS;
    for (const row of ranked) {
      const id = row.action.command.optionId;
      if (id && owner.hand.includes(id) && ROLE_BY_ID[id])
        row.score = weights["role_" + id] ?? weights.role_other;
    }
    sort();
    return;
  }
  if (state.phase !== "actions" && !direct && !fee) return;
  const root = (samples ?? turnSamples({ ...state, queue: [] }, me)).first();
  const finalLap = state.lap >= rulesFor(view.rules, view.players.length).laps;
  const last = roundsLeft(view) <= 1 && finalLap;
  function score(s: GameState) {
    const scores = scoreGame(s);
    const own = scores.find((x) => x.playerId === me)!;
    const rival = Math.max(
      ...scores.filter((x) => x.playerId !== me).map((x) => x.total),
    );
    const expert = Object.values(own.expert ?? {}).reduce((a, b) => a + b, 0);
    return { lead: own.total - rival, bonus: expert - rival };
  }
  // An available deployment or construction converts now, without
  // spending a card. Check the same follow-up the seat would actually
  // choose, not a hypothetical best slot unavailable to this persona.
  let alternative: Ranked | undefined;
  let swing = 0;
  if (
    !kind &&
    ranked.some((r) => extra(r.action) && r.action.group === "main")
  ) {
    for (const row of ranked) {
      const a = row.action;
      if (
        a.command.type !== "main" ||
        !["deploy", "build"].includes(a.command.action ?? "")
      )
        continue;
      const delta = effectRollout(
        root,
        view,
        a,
        choose,
        (before, after) => evaluate(after, me) - evaluate(before, me),
      );
      if (delta !== undefined && delta > swing) {
        swing = delta;
        alternative = row;
      }
    }
  }
  const settled =
    direct &&
    state.players.length === 2 &&
    state.phase === "actions" &&
    state.mainDone &&
    roundsLeft(view) > 1 &&
    state.players[state.active].id === me &&
    (!finalLap || (state.active + 1) % state.players.length !== state.first)
      ? new Map<LegalAction, GameState>()
      : undefined;
  function play(s: GameState, v: PlayerView, a: LegalAction) {
    return effectRollout(
      s,
      v,
      a,
      choose,
      (before, after, net) => {
        if (
          dual &&
          before.round <= 3 &&
          (a.command.mode === "strategy-tactic" ||
            a.command.mode === "tactic-strategy")
        )
          return openingPlay(before, after, net, me, choose, hard);
        // The engine appends scheduled steps. Resolve just this play's
        // mandatory returns; a previous play's cleanup is already owed.
        const offset = before.scheduled.length;
        if (after.scheduled.length < offset) return;
        const pending = after.scheduled.slice(offset);
        const adjustment = pending.length
          ? returnCost({ ...after, scheduled: pending }, me, choose)
          : 0;
        if (adjustment === undefined) return;
        const x = score(before),
          y = score(after);
        const now = y.lead - x.lead + adjustment;
        if (last && s.mainDone) return now;
        const worth = net + y.bonus - x.bonus + adjustment;
        if (settled && !pending.length && now > 0) settled.set(a, after);
        // Do not let speculative future income displace a guaranteed
        // control swing of at least the same size as the immediate gain.
        return swing > 0 && now <= swing && s.mainDone
          ? Math.min(now, worth)
          : worth;
      },
      false,
      !!dual,
    );
  }
  function best(values: (number | undefined)[]) {
    const known = values.filter((n): n is number => n !== undefined);
    if (known.length === values.length || known.some((x) => x > 0))
      return Math.max(...known);
  }
  function probe(
    s: GameState,
    v: PlayerView,
    a: LegalAction,
    quota: number,
    depth = 0,
  ): number | undefined {
    if (depth > 3 || quota < 1) return;
    if (v.decision?.kind === "fan-sermon-role" || flow(a)) return play(s, v, a);
    const next = simulateBotCommand(s, me, a.command);
    if (
      next.parallel ||
      next.round !== s.round ||
      next.phase !== s.phase ||
      next.active !== s.active ||
      next.randomState !== s.randomState ||
      (next.decision && next.decision.playerId !== me)
    )
      return;
    const follow = projectView(next, me);
    const delta = evaluate(next, me) - evaluate(s, me);
    if (cover(v)) {
      const modes = follow.actions.filter(
        (x) => flow(x) === a.command.optionId,
      );
      if (!modes.length) return finalLap || s.roleBlocked ? delta : undefined;
      const gain = best(
        shortlistEffects(modes, quota, (x) => x).map((x) =>
          play(next, follow, x),
        ),
      );
      return gain === undefined ? undefined : delta + gain;
    }
    if (
      !(
        cover(follow) ||
        ["fan-sermon", "fan-sermon-role"].includes(follow.decision?.kind ?? "")
      ) ||
      !follow.actions.length
    )
      return;
    // Reserve a share for every fee level. A long first payment menu
    // must not exhaust the trials or invalidate already settled skills.
    const width = cover(follow) ? Math.max(1, Math.floor(quota / 2)) : quota;
    const candidates = shortlistEffects(follow.actions, width, (x) => x);
    const share = Math.floor(quota / candidates.length);
    const gain = best(
      candidates.map((x, i) =>
        probe(
          next,
          follow,
          x,
          share + Number(i < quota % candidates.length),
          depth + 1,
        ),
      ),
    );
    return gain === undefined ? undefined : delta + gain;
  }
  if (openingDual && dual) {
    // Selection compared both orders. Recheck on the actual action menu,
    // even if their heuristic scores tie. Never substitute a different role.
    const forward = play(root, view, lead.action);
    const reverse = play(root, view, dual.action);
    if (forward !== undefined && reverse !== undefined && reverse > forward) {
      [lead.score, dual.score] = [dual.score, lead.score];
      ranked.splice(ranked.indexOf(dual), 1);
      ranked.unshift(dual);
    }
    return;
  }
  const updates = new Map<Ranked, number>();
  const base: number[] = [];
  for (const row of ranked) base[row.index] = row.score;
  const applicable = ranked.filter(
    (r) => kind || extra(r.action) || ordinaryFlow(r.action),
  );
  // With a shared final-turn draw, reserve two thirds of the ordinary
  // trial budget for the subsequent combo and main-action comparisons.
  const trials = samples ? 8 : 24;
  const limit = covered ? trials / 2 : trials;
  const candidates = shortlistEffects(applicable, limit, (r) => r.action);
  const share = Math.floor(trials / candidates.length);
  for (const [i, row] of candidates.entries()) {
    const a = row.action;
    const role = flow(a);
    let gain: number | undefined;
    try {
      gain = probe(
        root,
        view,
        a,
        share + Number(i < trials % candidates.length),
      );
    } catch {
      continue;
    }
    if (gain === undefined || !Number.isFinite(gain)) continue;
    if (kind || role) {
      const gap =
        fee && /^\d+$/.test(a.id) ? -Number(a.id) : row.score - ranked[0].score;
      updates.set(
        row,
        role && last && gain < 0
          ? -110
          : (role ? DEFAULT_WEIGHTS.role_strategy : 0) +
              gain * price.score +
              gap / (1 + Math.abs(gap)),
      );
    } else if (gain <= 0) updates.set(row, -110);
    else if (a.group === "main") {
      const alt = mainOpportunity(
        view,
        state,
        base,
        DEFAULT_WEIGHTS,
        price,
        resourceValues(view, price).price,
        true,
      );
      if (alt && alternative && swing >= gain) {
        updates.set(alternative, Math.max(alt.rank, alternative.score));
        updates.set(row, alt.rank - (swing - gain) * price.score - 1);
        continue;
      }
      const reserve =
        alt && roundsLeft(view) > 1 && alt.worth >= gain * price.score ? 1 : 0;
      updates.set(
        row,
        (alt ? alt.rank - alt.worth : 32) + gain * price.score - reserve,
      );
    } else updates.set(row, gain * price.score);
  }
  for (const [row, amount] of updates) row.score = amount;
  if (settled?.size) {
    // Only break an exact tie between the two completed sides of the same
    // role. Preserve the original price and its rank against other cards.
    for (const row of ranked) {
      const first = settled.get(row.action);
      if (!first || !row.action.id.endsWith(":strategy")) continue;
      const other = ranked.find(
        (x) => x.action.id === row.action.id.replace(/:strategy$/, ":tactic"),
      );
      if (!other || other.score !== row.score) continue;
      const second = settled.get(other.action);
      if (!second) continue;
      const a = replyRoutes(root, first, me),
        b = replyRoutes(root, second, me);
      if (!a || !b || a.added === b.added || a.risk === b.risk) continue;
      const worse = a.risk > b.risk ? row : other;
      worse.score -= Math.min(1, Math.abs(a.risk - b.risk));
    }
  }
  // The first seat may use both faces without paying. Compare orders
  // only if both resolve, preserving the rank of playing the card versus
  // taking a different action. Never promote an unknown second face.
  if (dual) {
    const initial = play(root, view, lead.action);
    const reversed = play(root, view, dual.action);
    if (
      initial !== undefined &&
      reversed !== undefined &&
      reversed > initial &&
      lead.score > dual.score
    )
      [lead.score, dual.score] = [dual.score, lead.score];
  }
  if (updates.size || dual) sort();
}
