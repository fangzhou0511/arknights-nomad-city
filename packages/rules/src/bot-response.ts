import {
  applyCommand,
  projectView,
  regionStandings,
  getLegalActions,
  scoreGame,
  resourceScoring,
  simulateBotStep,
} from "./engine.ts";
import { FACILITY_BY_ID } from "./data.ts";
import { specialYield } from "./bot-patterns.ts";
import { rulesFor } from "./scenario.ts";
import { pace, roundsLeft, shortDuel } from "./bot-pace.ts";
import { openingReply } from "./bot-opening-reply.ts";
import type { BotStyle } from "./bot.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

// On a two-seat board shared regions cancel. Count switches twice:
// losing our points and handing the region to the opponent both matter.
function control(s: GameState | PlayerView, me: string) {
  const rows =
    ("regionStandings" in s && s.regionStandings) || regionStandings(s);
  return rows.reduce(
    (sum, r) => sum + (!r.winner ? 0 : r.winner === me ? r.points : -r.points),
    0,
  );
}

export function openingPursuit(v: PlayerView) {
  return (
    v.phase === "actions" &&
    !v.parallel &&
    !v.script &&
    v.players.length === 2 &&
    v.round <= 3 &&
    v.active !== v.first &&
    v.players[v.active].id === v.me &&
    v.lap < rulesFor(v.rules, 2).laps &&
    control(v, v.me) < 0
  );
}

/** Late main choices, construction, and locations that can swing a region. */
export function responseChoice(
  view: PlayerView,
  candidates: { action: LegalAction }[],
) {
  if (
    view.phase !== "actions" ||
    view.parallel ||
    view.script ||
    pace(view) < 6 ||
    view.players[view.active].id !== view.me
  )
    return false;
  return view.decision
    ? [
        "place",
        "shift-from",
        "shift-to",
        "city",
        "remove",
        "replace",
        "opponent",
        "build",
        "o:normal-place",
      ].includes(view.decision.kind)
    : candidates.some(({ action }) => action.group === "main");
}

/** Keep distinct ways of committing a marker, including the legal
 * option to stop after the first move. Never evict the best prior or
 * a verified combination, or widen the search. */
export function preserveClosingChoices<
  T extends { action: LegalAction; comboLead?: number },
>(view: PlayerView, ranked: T[], candidates: T[]) {
  if (
    view.phase !== "actions" ||
    view.script ||
    view.parallel ||
    roundsLeft(view) !== 1 ||
    view.players[view.active]?.id !== view.me ||
    candidates.length < 2
  )
    return;
  const kind = view.decision?.kind;
  if (kind && kind !== "shift-from") return;
  const key = ({ action: { command } }: T) =>
    kind
      ? command.optionId
      : command.type === "main"
        ? command.action
        : undefined;
  const keep = kind ? ["skip"] : ["deploy", "shift"];
  const topMain = ranked.find((r) => r.action.command.type === "main");
  const combo = candidates.reduce<T | undefined>(
    (a, b) =>
      (b.comboLead ?? -Infinity) > (a?.comboLead ?? -Infinity) ? b : a,
    undefined,
  );
  for (const id of keep) {
    const row = ranked.find((r) => key(r) === id);
    if (!row || candidates.some((r) => key(r) === id)) continue;
    const slot = candidates.findLastIndex(
      (r) => r !== combo && r !== topMain && !keep.includes(key(r) ?? ""),
    );
    if (slot > 0) candidates[slot] = row;
  }
}

type Choose = (view: PlayerView, style: BotStyle) => LegalAction | null;
export type ReplyStart = { state: GameState; lead: number };

/** An expert answering a prompt gets tactical scoring, never our private plan. */
export function replyStyle(state: GameState): BotStyle {
  return state.oripathy?.expert
    ? { persona: "balanced", insight: true, difficulty: "hard" }
    : { persona: "balanced", insight: true };
}

/** Continue from a redrawn world only. The next seat sees its own hand
 * in this sample, never the acting seat's plans, tastes or weights. */
function respond(
  start: GameState,
  rival: string,
  choose: Choose,
  deadline: number,
  contest = false,
) {
  const neutral = replyStyle(start);
  let state = start;
  let main = false;
  for (let step = 0; step < 12; ++step) {
    if (
      performance.now() >= deadline ||
      state.phase !== "actions" ||
      state.parallel ||
      state.players[state.active].id !== rival
    )
      return;
    const actor = state.decision?.playerId ?? rival;
    if (actor !== rival && !state.oripathy?.expert) return;
    const view = projectView(state, actor);
    if (performance.now() >= deadline || !view.actions.length) return;
    let action = choose(view, neutral);
    // Take the strongest legal public swing, even if it comes from
    // claiming a vacant region rather than attacking the previous site.
    if (
      contest &&
      actor === rival &&
      view.decision?.kind === "place" &&
      action?.target
    ) {
      const rows = view.regionStandings ?? regionStandings(view);
      const swings = new Map<string, number>();
      const swing = (a: LegalAction) => {
        const row = rows.find((r) => a.target && r.sites.includes(a.target));
        if (!row) return -Infinity;
        if (!swings.has(row.region)) {
          const after = regionStandings(view, [
            { region: row.region, playerId: rival, count: 1 },
          ]).find((r) => r.region === row.region)!;
          const value = (r: typeof after) =>
            !r.winner ? 0 : r.winner === rival ? r.points : -r.points;
          swings.set(row.region, value(after) - value(row));
        }
        return swings.get(row.region)!;
      };
      for (const a of view.actions) if (swing(a) > swing(action)) action = a;
    }
    if (
      !action ||
      action.command.type === "end" ||
      performance.now() >= deadline
    )
      return;
    if (action.group === "main") main = true;
    try {
      state = applyCommand(state, actor, action.command);
    } catch {
      return;
    }
    // A target or payment belongs to the same main action. Do not stop
    // immediately after paying, or allow a second main action.
    if (main && !state.decision && !state.parallel && state.phase === "actions")
      return state;
  }
}

// Construction itself does not pay every harvest. Price replacing a
// lost facility at the cheaper printed payment, in this table's scoring
// units. A declared pattern can instead keep delivering usable actions.
export function facilityReserve(s: GameState, me: string) {
  const p = s.players.find((p) => p.id === me)!;
  const rates = resourceScoring(p, s.players.length, s.rules);
  let replacement = 0;
  for (const cell of Object.values(p.built)) {
    const card = FACILITY_BY_ID[cell.cardId];
    if (!card) continue;
    const cost = rates.reduce(
      (n, r) => n + (card.cost[r.resource] ?? 0) / (r.per ?? Infinity),
      0,
    );
    const cash = rates.find((r) => r.resource === "cash")?.per;
    replacement +=
      cash && card.cashCost > 0 ? Math.min(cost, card.cashCost / cash) : cost;
  }
  const left = Math.max(0, roundsLeft(s) - 1);
  let opportunities = 0;
  if (left && p.claims.length) {
    const v = projectView(s, me);
    for (const id of new Set(p.claims.map((c) => c.patternId))) {
      const uses = p.claims
        .filter((c) => c.patternId === id)
        .reduce((n, c) => n + (c.uses < 0 ? left : c.uses), 0);
      opportunities += Math.min(left, uses) * specialYield(v, id);
    }
  }
  return { replacement, opportunities };
}

/** Advance an already redrawn short duel to the first income and then
 * to our next opportunity to act. Resolve simultaneous choices from each
 * seat's own view. A partial projection never earns a bonus. */
export function openingIncome(
  start: GameState,
  me: string,
  choose: Choose,
  deadline: number,
) {
  const neutral = replyStyle(start);
  let s = start;
  let income: ReturnType<typeof scoreGame> | undefined;
  try {
    for (let step = 0; step < 52; step++) {
      if (
        performance.now() >= deadline ||
        s.phase === "finished" ||
        s.round > start.round + 1
      )
        return;
      if (s.round === start.round + 1) {
        income ??= scoreGame(s);
        if (
          s.phase === "actions" &&
          !s.parallel &&
          !s.decision &&
          s.players[s.active].id === me
        ) {
          const ready = scoreGame(s);
          const margin = (rows: typeof ready) =>
            rows.reduce(
              (n, r) => n + (r.playerId === me ? 1 : -1) * r.total,
              0,
            );
          const mine = income.find((r) => r.playerId === me)!;
          const held = ready.find((r) => r.playerId === me)!.regions;
          const retained = Object.entries(mine.regions).reduce(
            (n, [key, value]) => n + Math.min(value, held[key] ?? 0),
            0,
          );
          return {
            first: s.first,
            lap: s.lap,
            banked: mine.ongoing,
            reserve: facilityReserve(s, me),
            retained,
            income: margin(income),
            ready: margin(ready),
            built: Object.keys(s.players.find((p) => p.id === me)!.built)
              .length,
          };
        }
      }
      const id =
        s.decision?.playerId ??
        (s.phase === "actions" && !s.parallel
          ? s.players[s.active].id
          : s.players.find((p) => getLegalActions(s, p.id).length)?.id);
      if (!id) return;
      const next = simulateBotStep(
        s,
        id,
        (v) => choose(v, neutral)?.command,
        true,
      );
      if (!next) return;
      s = next;
    }
  } catch {
    return;
  }
}

/** On a short public board compare the same first main action or target
 * against a complete rival action in each of two redrawn positions.
 * Demand a durable gain in both control and total lead. Never count the
 * same region twice or treat a forced payment as an action. */
export function openingCounter(
  worlds: ReplyStart[][],
  candidates: { action: LegalAction; score: number }[],
  order: number[],
  view: PlayerView,
  choose: Choose,
  evaluate: (state: GameState, me: string) => number,
  deadline: number,
  points: number,
) {
  const first = order[0];
  const base = candidates[first];
  const building = view.decision?.kind === "build";
  const defense = view.round === 2;
  const placements = defense || !!view.decision;
  const heldBefore = new Set(
    defense
      ? regionStandings(view)
          .filter((r) => r.winner === view.me)
          .map((r) => r.region)
      : [],
  );
  if (worlds.length !== 2 || (!placements && base.action.group !== "main"))
    return;
  const indices = order
    .filter((i) => placements || candidates[i].action.group === "main")
    .filter(
      (i, j, list) =>
        !building ||
        list.findIndex(
          (k) =>
            candidates[k].action.id.split("@")[0] ===
            candidates[i].action.id.split("@")[0],
        ) === j,
    )
    .slice(0, 4);
  if (indices.length < 2) return;
  const rival = view.players[1 - view.active].id;
  const gains = indices.map(() => Infinity);
  const replies: GameState[][] = [];
  for (const world of worlds) {
    const row: GameState[] = [];
    replies.push(row);
    let baseline = 0,
      regions = 0,
      markers = 0,
      facilities = 0,
      retained = 0;
    for (const [j, i] of indices.entries()) {
      const x = world[i];
      if (
        !x ||
        x.state.round !== view.round ||
        x.state.lap !== view.lap + Number(view.active !== view.first) ||
        x.state.decision ||
        x.state.parallel ||
        x.state.players[x.state.active].id !== rival
      )
        return;
      const end = respond(
        x.state,
        rival,
        choose,
        deadline,
        !defense && replies.length === 2,
      );
      if (!end || end.round !== view.round || performance.now() >= deadline)
        return;
      row.push(end);
      const lead = evaluate(end, view.me),
        held = control(end, view.me);
      // The second player faces the next lap's reply. Do not trade
      // an already secure region for a worse hold after that reply.
      if (defense) {
        const kept = regionStandings(end).reduce(
          (n, r) =>
            n +
            (r.winner === view.me && heldBefore.has(r.region) ? r.points : 0),
          0,
        );
        if (!j) retained = kept;
        else if (kept < retained) gains[j] = -Infinity;
      }
      const remaining = Object.values(end.sites).reduce(
        (n, site) => n + site.slots.filter((owner) => owner === view.me).length,
        0,
      );
      const built = Object.keys(end.players[view.active].built).length;
      if (!j) {
        facilities = built;
        baseline = lead;
        regions = held;
        markers = remaining;
        continue;
      }
      // Changing the entire main action must leave material on the board.
      // A transient lead from moving the same pieces is too easy to undo.
      // Do not trade a permanent facility for a single vulnerable marker.
      const lost = Math.max(0, facilities - built);
      if (!placements && remaining - markers <= lost) {
        gains[j] = -Infinity;
        continue;
      }
      const gain = Math.min(lead - baseline, held - regions);
      // A facility may still pay off later. Translate the existing
      // price from heuristic weights to points before sacrificing it.
      const cost = Math.max(0, base.score - candidates[i].score) * points;
      gains[j] = Math.min(gains[j], gain - cost);
    }
  }
  if (performance.now() >= deadline) return;
  let best = 0;
  for (let j = 1; j < indices.length; j++)
    if (gains[j] > (best ? gains[best] : 0)) best = j;
  // Construction menus had no immediate override. Keep that fallback
  // unless both matched continuations justify a different purchase.
  if (building) best = 0;
  const fallback = indices[best];
  if (defense || !shortDuel(view)) return fallback;
  const build = indices.findIndex((i) => candidates[i].action.id === "build");
  if (!placements && build < 0) return fallback;
  const shortlist = [...new Set([best, ...(build < 0 ? [] : [build]), 0, 1, 2])]
    .filter((j) => j < indices.length)
    .slice(0, 3);
  const durable = shortlist.map(() => Infinity);
  for (const row of replies) {
    const ref = openingIncome(row[best], view.me, choose, deadline);
    if (!ref) return fallback;
    for (const [k, j] of shortlist.entries()) {
      if (!k || durable[k] <= 0) continue;
      const alt = openingIncome(row[j], view.me, choose, deadline);
      if (!alt || alt.first !== ref.first || alt.lap !== ref.lap)
        return fallback;
      // Region points already enter both margins. Use retention as a
      // guard, never an extra award for the same region.
      const cost =
        Math.max(0, candidates[fallback].score - candidates[indices[j]].score) *
        points;
      const gain = Math.min(alt.income - ref.income, alt.ready - ref.ready);
      // Trading away a building needs a retained region advantage
      // after the opponent acts, beyond the original price difference.
      const lost = Math.max(0, ref.built - alt.built);
      const held = alt.retained - ref.retained;
      // Both margins already include actual harvest and facility points.
      // When giving up a facility, require enough held points to rebuild
      // and do not also give up a repeatable action in the remaining rounds.
      const rebuild = Math.max(
        0,
        ref.reserve.replacement - alt.reserve.replacement,
      );
      const missing = ref.reserve.opportunities > alt.reserve.opportunities;
      const edge =
        held + alt.banked - ref.banked < 0 ||
        (lost && (held <= Math.ceil(rebuild) || missing))
          ? -Infinity
          : gain;
      durable[k] =
        alt.banked < ref.banked ||
        (alt.banked === ref.banked && held <= 0 && alt.built <= ref.built)
          ? -Infinity
          : Math.min(durable[k], edge - cost);
    }
  }
  if (performance.now() >= deadline) return fallback;
  let pick = 0;
  for (let k = 1; k < shortlist.length; k++)
    if (durable[k] > (pick ? durable[pick] : 0)) pick = k;
  return indices[shortlist[pick]];
}

/** Compare paired changes in lead, not raw scores from different worlds.
 * Only complete pairs count. A plausible reply is not a certain one, so
 * give half weight to the change and keep the full original prior. */
export function afterResponse(
  worlds: ReplyStart[][],
  finalists: [number, number],
  view: PlayerView,
  choose: Choose,
  evaluate: (state: GameState, me: string) => number,
  deadline: number,
  pursuit = false,
) {
  const rival = view.players[(view.active + 1) % view.players.length].id;
  const full =
    pursuit ||
    (view.round <= 3 &&
      view.players.length === 2 &&
      !view.script &&
      view.active === view.first);
  let samples = 0;
  let change = 0;
  let bound = Infinity;
  for (const world of worlds) {
    const deltas: number[] = [];
    const margins: number[][] = [];
    for (const i of finalists) {
      const start = world[i];
      if (!start || start.state.round !== view.round || rival === view.me)
        break;
      const reply = (full ? openingReply : respond)(
        start.state,
        rival,
        choose,
        deadline,
      );
      if (!reply || performance.now() >= deadline) break;
      const lead = evaluate(reply, view.me);
      const delta = lead - start.lead;
      if (pursuit) {
        // A rival's end must actually return control to us. Compare both
        // siblings again after our next complete action, including its cost.
        let next: GameState;
        try {
          next = applyCommand(reply, rival, { type: "end" });
        } catch {
          break;
        }
        if (next.round !== view.round || next.lap !== view.lap + 1) break;
        const retake = openingReply(next, view.me, choose, deadline);
        if (!retake) break;
        margins.push([
          lead,
          control(reply, view.me),
          evaluate(retake, view.me),
          control(retake, view.me),
        ]);
      }
      if (performance.now() >= deadline) break;
      deltas.push(delta);
    }
    if (deltas.length !== 2) break;
    if (pursuit)
      for (const [i, lead] of margins[1].entries())
        bound = Math.min(bound, lead - margins[0][i]);
    change += deltas[1] - deltas[0];
    samples++;
  }
  // A chase needs two complete redraws. Never pay more than the
  // smallest confirmed edge, or add region points to the total twice.
  if (pursuit)
    return {
      samples,
      advantage:
        samples < 2 || bound <= 0
          ? 0
          : Math.min(change / samples, 0.5 * (change / samples + bound)),
    };
  return { samples, advantage: samples ? (0.5 * change) / samples : 0 };
}
