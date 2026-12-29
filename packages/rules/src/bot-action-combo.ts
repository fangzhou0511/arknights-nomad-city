import {
  simulateBotCommand,
  getLegalActions,
  projectView,
  simulateBotStep,
} from "./engine.ts";
import { evaluate } from "./bot-lookahead.ts";
import { chooseBotAction } from "./bot.ts";
import { replyStyle } from "./bot-response.ts";
import { shortlistEffects, turnSamples } from "./bot-extra-action.ts";
import { nativeTable } from "./bot-native-ability.ts";
import { roundsLeft } from "./bot-pace.ts";
import { returnCost } from "./bot-recruit.ts";
import { DEFAULT_WEIGHTS } from "./bot-weights.ts";
import type { Command, GameState, LegalAction, PlayerView } from "./types.ts";

type Row = {
  action: LegalAction;
  score: number;
  index: number;
  comboLead?: number;
  comboPlan?: Command[];
};
type Choose = (v: PlayerView) => LegalAction | null;
type Rank = (v: PlayerView) => Row[];
export const comboCover = (a: LegalAction) =>
  a.group === "quick" &&
  a.command.type === "ability" &&
  /额外盖[牌放]/.test(a.label);

function publicPayout(s: GameState) {
  const d = s.decision;
  if (
    !d ||
    d.private ||
    !d.options.length ||
    !d.options.every(
      (o) =>
        o.steps.length <= 1 &&
        o.steps.every(
          (step) => step.kind === "o:markers-gain" && step.actor === d.playerId,
        ),
    )
  )
    return;
  const gain = (o: (typeof d.options)[number]) =>
    Number(o.steps[0]?.data?.count ?? 0);
  const best = d.options.reduce((x, y) => (gain(y) > gain(x) ? y : x));
  return simulateBotCommand(s, d.playerId, {
    type: "choose",
    optionId: best.id,
  });
}

/** Replay only our commitments on the caller's redrawn board. If a
 * different event invalidates a payment or menu, discard this sample.
 * The caller can now continue from this board, including actual returns. */
export function replayCombo(world: GameState, me: string, plan: Command[]) {
  if (!plan.length || plan.length > 32) return;
  let s = world;
  try {
    for (let i = 0; i <= plan.length; i++) {
      if (s.decision && s.decision.playerId !== me) {
        const next = publicPayout(s);
        if (!next) return;
        s = next;
      }
      if (
        s.phase !== "actions" ||
        s.round !== world.round ||
        s.lap !== world.lap ||
        s.players[s.active].id !== me ||
        s.parallel ||
        (s.decision &&
          (s.decision.playerId !== me ||
            (s.decision.private && s.decision.kind !== "fan-cover")))
      )
        return;
      if (i === plan.length)
        return s.mainDone && !s.decision && !s.queue.length ? s : undefined;
      s = simulateBotCommand(s, me, plan[i]);
    }
  } catch {
    return;
  }
}

// Measure the next main action on a matched pair, not a flat credit for
// "saving" an action. Pay for every intervening command. On an earlier lap
// there can still be an ordinary turn before the round changes.
function nextTurn(s: GameState, me: string, choose: Choose, deadline: number) {
  const neutral = replyStyle(s);
  const requested = new Set<string>();
  let own = false;
  for (let i = 0; i < 40 && performance.now() < deadline; i++) {
    if (s.phase === "finished") return;
    if (own && !s.decision && !s.parallel && s.mainDone && !s.queue.length)
      return { round: s.round, lap: s.lap, lead: evaluate(s, me) };
    const actor = s.parallel
      ? s.players.find((p) => getLegalActions(s, p.id).length)?.id
      : (s.decision?.playerId ?? s.players[s.active].id);
    if (!actor) return;
    const v = projectView(s, actor);
    if (!i) {
      const stop = v.actions.find((a) => a.command.type === "end");
      if (!stop || actor !== me) return;
      s = simulateBotCommand(s, actor, stop.command);
      continue;
    }
    const menu = s.phase === "actions" && !s.parallel && !s.decision;
    if (menu)
      v.actions = v.actions.filter(
        (a) => !requested.has([actor, s.round, s.lap, a.id].join("/")),
      );
    const a =
      v.actions.length === 1
        ? v.actions[0]
        : actor === me
          ? choose(v)
          : chooseBotAction(v, neutral);
    if (!a) return;
    if (menu && actor === me && a.group === "main") own = true;
    const next = simulateBotCommand(s, actor, a.command);
    if (menu && next.decision?.kind === "fan-permission")
      requested.add([actor, s.round, s.lap, a.id].join("/"));
    s = next;
  }
}

// Retain a second facility, not another payment method for the first one.
function builds(rows: Row[]) {
  const seen = new Set<string>();
  return rows
    .filter(({ action }) => {
      const card = action.id.split("@")[0];
      if (seen.has(card)) return false;
      seen.add(card);
      return true;
    })
    .slice(0, 2);
}

/** Compare complete same-turn plans. Hold the main, construction, fee,
 * card and face fixed across samples. A revealed event can be answered
 * differently in each world, but cannot select a different plan. */
export function compareActionCombos(
  state: GameState,
  view: PlayerView,
  ranked: Row[],
  choose: Choose,
  difficulty: "normal" | "hard" = "normal",
  rank?: Rank,
  deadline = Infinity,
  draws = turnSamples(state, view.me),
) {
  const me = view.me,
    kind = view.decision?.kind;
  if (
    view.phase !== "actions" ||
    view.parallel ||
    state.parallel ||
    view.players.length !== 2 ||
    view.players[view.active]?.id !== me ||
    state.revision !== view.revision ||
    state.phase !== view.phase ||
    state.active !== view.active ||
    state.round !== view.round ||
    state.lap !== view.lap ||
    state.decision?.kind !== kind ||
    state.players[state.active]?.id !== me ||
    state.stage ||
    state.roleBlocked ||
    ranked.length < 2 ||
    roundsLeft(view) > 2 ||
    (kind
      ? !["build", "fan-cover"].includes(kind) ||
        state.decision?.playerId !== me ||
        !state.mainDone ||
        (kind === "build" && state.decision?.private)
      : state.mainDone ||
        state.queue.length ||
        view.mainRemaining !== 1 ||
        !view.actions.some(comboCover)) ||
    !nativeTable(state) ||
    view.players.some((p) => Object.keys(p.fanState ?? {}).length)
  )
    return;
  const owner = view.players[view.active];
  const known = new Set([...owner.hand, ...owner.discard]);
  if (!known.size) return;
  const roots =
    kind === "fan-cover"
      ? ranked.slice(0, 6)
      : kind === "build"
        ? builds(ranked)
        : ranked.filter((r) => r.action.command.type === "main").slice(0, 5);
  if (!roots.length) return;
  // In a budgeted normal finale spread the trials across all main
  // actions before paying for extra variants. Verify every surviving
  // plan on the second redraw, even when time is short.
  const compact = difficulty === "normal" && Number.isFinite(deadline) && !kind;
  const samples = difficulty === "hard" ? 3 : 2;
  // Check every shortlisted face once. Subsequent worlds only need to
  // verify the two leading lines for each root action.
  const finalists = new Set<string>();
  // A later redraw can only validate an existing finalist. Skip the
  // common payment and placement prompts for all eliminated branches.
  const verifyChoices = new Map<Row, Set<string | undefined>>();
  const totals = new Map<
    string,
    {
      row: Row;
      prefix: string;
      choiceId?: string;
      lead: number;
      extra: number;
      count: number;
      plan: Command[];
      boards: [GameState, GameState][];
    }
  >();
  const valid = (s: GameState) =>
    !s.parallel &&
    s.phase === view.phase &&
    s.round === view.round &&
    s.active === view.active &&
    s.lap === view.lap;

  // Only the acting seat's own prompts are planned. An opponent's free,
  // public marker payout is taken in full without projecting their hand.
  function step(s: GameState, cmd: Command, plan: Command[]) {
    plan.push(cmd);
    return simulateBotCommand(s, me, cmd);
  }
  function finish(s: GameState, plan: Command[], stopBuild = false) {
    for (let i = 0; i < 10 && valid(s); i++) {
      if (!s.decision) return !s.queue.length && s.mainDone ? s : undefined;
      if (
        stopBuild &&
        s.decision.kind === "build" &&
        s.decision.playerId === me
      )
        return s;
      if (s.decision.private || s.queue.length > 32) return;
      const actor = s.decision.playerId;
      if (actor !== me) {
        const next = publicPayout(s);
        if (!next) return;
        s = next;
      } else {
        const next = simulateBotStep(s, me, (v) => {
          const a = v.actions.length === 1 ? v.actions[0] : choose(v);
          if (!a || a.command.type !== "choose") return;
          plan.push(a.command);
          return a.command;
        });
        if (!next) return;
        s = next;
      }
    }
  }
  function run(root: GameState, row: Row, verify: boolean) {
    // The build choice may be preceded by a public reaction. Stop before
    // choosing a facility so an immediately completable pattern is visible.
    if (verify && !verifyChoices.has(row)) return;
    const base: Command[] = [];
    let start = kind ? root : step(root, row.action.command, base);
    const build = !kind && row.action.command.action === "build";
    if (build && start.decision?.playerId !== me && start.decision) {
      const open = finish(start, base, true);
      if (!open) return;
      start = open;
    }
    if (!valid(start)) return;
    const choices =
      build &&
      start.decision?.kind === "build" &&
      start.decision.playerId === me &&
      !start.decision.private &&
      rank
        ? builds(rank(projectView(start, me))).map((r) => r.action)
        : [kind === "build" ? row.action : undefined];
    for (const choice of choices) {
      if (performance.now() >= deadline) return;
      if (verify && !verifyChoices.get(row)?.has(choice?.id)) continue;
      const path = base.slice();
      let hold: GameState | undefined;
      let paid = start,
        before = kind === "fan-cover" ? evaluate(root, me) : 0,
        fee = "";
      if (kind !== "fan-cover") {
        let main = finish(
          choice ? step(start, choice.command, path) : start,
          path,
        );
        if (!main) continue;
        let actions = getLegalActions(main, me);
        if (actions.some((a) => a.command.type === "declare")) {
          const declare = choose(projectView(main, me));
          if (declare?.command.type === "declare") {
            main = finish(step(main, declare.command, path), path);
            if (!main) continue;
            actions = getLegalActions(main, me);
          }
        }
        const pay = actions.find(comboCover);
        if (!pay) continue;
        before = evaluate(main, me);
        fee = pay.id;
        hold = main;
        paid = step(main, pay.command, path);
      }
      if (
        !valid(paid) ||
        paid.decision?.kind !== "fan-cover" ||
        paid.decision.playerId !== me ||
        paid.queue.length
      )
        continue;
      const cards =
        kind === "fan-cover"
          ? [row.action]
          : getLegalActions(paid, me).slice(0, 6);
      const offered = compact
        ? shortlistEffects(cards, 2, (a) => a, true)
        : cards;
      for (const card of offered) {
        const role = card.command.optionId;
        if (!role || !known.has(role)) continue;
        const prefix = JSON.stringify([row.index, choice?.id, fee, card.id]);
        if (verify && !finalists.has(prefix)) continue;
        const picked = path.slice();
        const ready = step(paid, card.command, picked);
        if (!valid(ready) || ready.decision || ready.queue.length) continue;
        const plays = getLegalActions(ready, me).filter(
          (a) =>
            a.command.type === "role" &&
            a.command.mode?.startsWith("flow|" + role + "|"),
        );
        for (const play of plays.slice(0, 2)) {
          if (performance.now() >= deadline) return;
          const key = JSON.stringify([prefix, play.id]);
          if (verify && !finalists.has(key)) continue;
          const plan = picked.slice();
          const end = finish(step(ready, play.command, plan), plan);
          if (!end || end.scheduled.length < root.scheduled.length) continue;
          const scheduled = end.scheduled.slice(root.scheduled.length);
          const cost = scheduled.length
            ? returnCost({ ...end, scheduled }, me, choose)
            : 0;
          if (cost === undefined) continue;
          const lead = evaluate(end, me) + cost;
          const result = totals.get(key) ?? {
            row,
            prefix,
            choiceId: choice?.id,
            lead: 0,
            extra: 0,
            count: 0,
            plan,
            boards: [] as [GameState, GameState][],
          };
          if (hold && roundsLeft(view) === 2) result.boards.push([hold, end]);
          result.count++;
          result.lead += lead;
          result.extra += lead - before;
          totals.set(key, result);
        }
      }
    }
  }
  try {
    for (let i = 0; i < samples; i++) {
      const root = i === 0 ? draws.first() : draws.draw();
      // Opening a hypothetical build prompt on a table with no extra
      // cover would repeat the entire build search for no reason.
      if (
        i === 0 &&
        kind === "build" &&
        !getLegalActions({ ...root, decision: null, queue: [] }, me).some(
          comboCover,
        )
      )
        return;
      for (const row of roots) {
        if (performance.now() >= deadline) return;
        run(root, row, i > 0);
        // Keep the original ranking on incomplete paired comparisons.
        if (performance.now() >= deadline) return;
        if (i === 0) {
          const lines = [...totals]
            .filter(([, x]) => x.row === row)
            .sort(
              ([, a], [, b]) =>
                b.lead - a.lead ||
                (compact ? a.plan.length - b.plan.length : 0),
            )
            .slice(0, compact ? 1 : 2);
          if (lines.length)
            verifyChoices.set(row, new Set(lines.map(([, x]) => x.choiceId)));
          for (const [key, { prefix }] of lines) {
            finalists.add(key);
            finalists.add(prefix);
          }
        }
      }
    }
  } catch {
    return;
  }
  const leads = new Map<Row, number>();
  const follow = new Map<Row, [GameState, GameState][]>();
  for (const { row, count, lead, extra, plan, boards } of totals.values()) {
    if (count !== samples || extra <= 0 || !Number.isFinite(lead)) continue;
    if ((leads.get(row) ?? -Infinity) >= lead / samples) continue;
    row.comboPlan = plan;
    follow.set(row, boards);
    leads.set(row, lead / samples);
  }
  if (!leads.size) return;
  const immediate = new Map(leads);
  if (!kind && roundsLeft(view) === 2 && leads.size >= 2) {
    const head = [...leads].sort((a, b) => b[1] - a[1]).slice(0, 2);
    const deadline = performance.now() + 120;
    // Compare both complete plans and both corresponding hold lines.
    // Use only a gain that survives both redraws and a common horizon.
    function compareNext() {
      const changes = [0, 0];
      for (let d = 0; d < 2; d++) {
        const ends = head.flatMap(([r]) => follow.get(r)![d]);
        const future = ends.map((s) => nextTurn(s, me, choose, deadline));
        if (
          performance.now() >= deadline ||
          future.some(
            (t) =>
              !t || t.round !== future[0]?.round || t.lap !== future[0]?.lap,
          )
        )
          return;
        const deltas = head.map((_, i) => {
          const hold = future[2 * i]!.lead,
            used = future[2 * i + 1]!.lead;
          const now = evaluate(ends[2 * i + 1], me) - evaluate(ends[2 * i], me);
          return used - hold - now;
        });
        if (d && (deltas[0] - deltas[1]) * (changes[0] - changes[1]) <= 0)
          return;
        for (let i = 0; i < 2; i++) changes[i] += deltas[i];
      }
      // Prefer the immediate payoff on a noisy forecast. The other half
      // is the actual incremental gain over holding, averaged over worlds.
      head.forEach(([row, lead], i) => leads.set(row, lead + changes[i] / 4));
    }
    try {
      compareNext();
    } catch {
      /* Keep the matched immediate comparison. */
    }
  }
  const best = Math.max(...leads.values());
  const prior = Math.max(...Array.from(leads.keys(), (r) => r.score));
  for (const [row, lead] of leads) {
    row.comboLead = immediate.get(row);
    const gap = row.score - prior;
    row.score =
      prior +
      Number(lead === best) +
      (lead - best) * DEFAULT_WEIGHTS.res_score +
      gap / (1 + Math.abs(gap));
  }
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
}
