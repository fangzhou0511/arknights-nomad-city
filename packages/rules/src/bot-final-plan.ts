import { lastRound } from "./data.ts";
import {
  simulateBotCommand,
  getLegalActions,
  simulateBotStep,
} from "./engine.ts";
import { replyStyle } from "./bot-response.ts";
import { nativeTable } from "./bot-native-ability.ts";
import { replayCombo } from "./bot-action-combo.ts";
import type { BotStyle } from "./bot.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

type Row = { action: LegalAction; comboPlan?: LegalAction["command"][] };
type Line = { row: Row; stop?: boolean; combo?: Map<GameState, GameState> };
export type Continuation = GameState | { prefix: GameState; steps: number };
type Choose = (v: PlayerView, style: BotStyle) => LegalAction | null;

export function finalContest(s: GameState, v: PlayerView) {
  return (
    s.phase === "actions" &&
    !s.parallel &&
    s.round === lastRound(s) &&
    s.players.length === 2 &&
    s.players[s.active].id === v.me &&
    nativeTable(s) &&
    (v.decision
      ? v.decision.kind === "shift-from" &&
        v.actions.some((a) => a.command.optionId === "skip")
      : !s.mainDone &&
        v.mainRemaining === 1 &&
        v.actions.some(
          (a) => a.command.type === "main" && a.command.action === "shift",
        ))
  );
}

// In a native settlement the policy consults only the last few visible
// choices (marker payments and shifts). Preserve at least three for each
// seat, including private choices, and never shorten a rollback journal.
// No real game, sample root or other line shares the shortened array.
function recentChoices(s: GameState) {
  if (s.log.length <= 8 || s.rollback || s.script) return s;
  let visible = 0;
  for (let i = s.log.length - 1; i > 0; i--) {
    if (!s.log[i].visibility && ++visible === 3)
      return {
        ...s,
        log: s.log.slice(i).map((event, j) => ({ ...event, seq: j + 1 })),
      };
  }
  return s;
}

type Result = { win: number; gap: number };
type ShiftPrefix = {
  fork?: { state: GameState; steps: number; tried: Set<string> };
  same?: Result;
  steps?: number;
};

// Only called on a common redrawn board. Use each actor's own view, including
// for permission prompts. Finish harvest and settlement before comparing.
function finish(
  root: GameState,
  me: string,
  line: Line,
  style: BotStyle,
  choose: Choose,
  deadline: number,
  pressure: boolean,
  shift: ShiftPrefix | undefined,
  stats: FinishStats,
  continuation?: Continuation,
) {
  // The optional stop differs only at the first legal prompt after
  // moving. Reuse that prefix within this world, never across redraws.
  const fork = line.stop ? shift?.fork : undefined;
  if (line.stop && shift && (shift.same || fork)) {
    stats.reusedSteps = (stats.reusedSteps ?? 0) + (shift.steps ?? 0);
    if (shift.same) return shift.same;
  }
  const neutral = replyStyle(root);
  // Preflight already applied every command of this exact plan on this
  // redraw. A missing combo must never fall back to its first action.
  const partial =
    continuation && "prefix" in continuation ? continuation : undefined;
  let s =
    fork?.state ??
    (line.combo
      ? line.combo.get(root)
      : ((continuation && "prefix" in continuation
          ? continuation.prefix
          : continuation) ??
        simulateBotCommand(root, me, line.row.action.command)));
  let moved = !!fork,
    stopped = true;
  const tried = new Set<string>(fork?.tried);
  for (let n = fork?.steps ?? partial?.steps ?? 0; s && n < 100; n++) {
    if (performance.now() >= deadline) return;
    if (s.phase === "finished") {
      const gap = s.finalScores.reduce(
        (a, b) => a + (b.playerId === me ? 1 : -1) * b.total,
        0,
      );
      const result = {
        win: s.winners.includes(me) ? 1 / s.winners.length : 0,
        gap,
      };
      if (shift && !line.stop && (!shift.fork || stopped)) {
        shift.same = result;
        shift.steps = n + 1;
      }
      return result;
    }
    s = recentChoices(s);
    const id =
      s.decision?.playerId ??
      (s.phase === "actions" && !s.parallel
        ? s.players[s.active].id
        : s.players.find((p) => getLegalActions(s!, p.id).length)?.id);
    if (!id) return;
    const branch =
      shift &&
      !line.stop &&
      moved &&
      id === me &&
      !s.parallel &&
      s.lap === root.lap &&
      s.decision?.kind === "shift-from";
    if (branch && shift && !shift.fork) {
      shift.fork = { state: s, steps: n, tried: new Set(tried) };
      shift.steps = n + 1;
    }
    let request: string | undefined;
    s = simulateBotStep(
      s,
      id,
      (v) => {
        const key = (a: LegalAction) => [id, v.lap, a.id].join("/");
        if (!v.decision)
          v.actions = v.actions.filter((a) => !tried.has(key(a)));
        if (!v.actions.length) return;
        const stop =
          line.stop &&
          moved &&
          id === me &&
          v.lap === root.lap &&
          v.decision?.kind === "shift-from";
        let pick = stop
          ? v.actions.find((a) => a.command.optionId === "skip")
          : choose(v, id === me ? style : neutral);
        // Stress the second redraw with a public takeover, when actually
        // available. Still use the engine to pay and choose the target.
        if (pressure && id !== me && !v.decision && pick?.group === "main") {
          const attack = v.actions.find(
            (a) => a.command.type === "special" && /替换.*影响力/.test(a.label),
          );
          if (attack) pick = attack;
        }
        if (!pick || performance.now() >= deadline) return;
        if (branch && pick.command.optionId !== "skip") stopped = false;
        if (id === me && v.decision?.kind === "shift-to") moved = true;
        // Do not loop when the opposing seat declines a repeat request.
        if (!v.decision) request = key(pick);
        return pick.command;
      },
      true,
    );
    if (request && s?.decision?.kind === "fan-permission") tried.add(request);
  }
}

export type FinishStats = {
  /** Completed whole-menu worlds. Primary coverage is tracked separately. */
  passes: number;
  primaryPasses?: number;
  reusedSteps?: number;
  primaryLines?: number;
  lines: number;
  omitted?: number;
  reason?: "deadline" | "unresolved" | "menu";
  changed: boolean;
};
// Results are paired by world and by plan. Never choose a different
// continuation for each hidden hand, or compare a partial batch.
export function finishChoice(
  worlds: GameState[],
  view: PlayerView,
  ranked: Row[],
  style: BotStyle,
  choose: Choose,
  deadline: number,
  stats: FinishStats,
  // Keys are the redrawn root and the exact candidate, never a live board.
  continuations?: Map<GameState, Map<LegalAction, Continuation>>,
) {
  const [best] = ranked;
  if (!best || (!view.decision && best.action.group !== "main")) {
    stats.reason = "menu";
    return;
  }
  const shift = ranked.find(
    (r) =>
      r.action.command.type === "main" && r.action.command.action === "shift",
  );
  const deploy = ranked.find(
    (r) =>
      r.action.command.type === "main" && r.action.command.action === "deploy",
  );
  const skip = ranked.find((r) => r.action.command.optionId === "skip");
  const other = ranked.find(
    (r) => r !== shift && r !== deploy && r.action.group === "main",
  );
  const combo = ranked.find((r) => r.comboPlan?.length);
  const rows = new Set(
    view.decision
      ? [best, skip, ranked.find((r) => r !== skip)]
      : [best, deploy, shift, other, combo],
  );
  const lines: Line[] = [];
  for (const row of rows)
    if (row) {
      lines.push({ row });
      if (row === shift) lines.push({ row, stop: true });
      if (row.comboPlan) {
        const plan = row.comboPlan;
        const combo = new Map<GameState, GameState>();
        if (
          worlds.every((w) => {
            if (performance.now() >= deadline) return false;
            const result = replayCombo(w, view.me, plan);
            if (!result) return false;
            combo.set(w, result);
            return true;
          })
        )
          lines.push({ row, combo });
        else {
          stats.omitted = (stats.omitted ?? 0) + 1;
          if (row === best) {
            stats.reason =
              performance.now() >= deadline ? "deadline" : "unresolved";
            return;
          }
        }
      }
    }
  stats.lines = lines.length;
  if (lines.length < 2) {
    stats.reason = "menu";
    return;
  }
  const totals = lines.map(() => ({ win: 0, gap: 0 }));
  // On a large menu, test every distinct main against both replies before
  // spending the remaining time on optional stopping and combo variants.
  const primary = lines.filter((l) => !l.stop && !l.combo);
  const staged =
    !view.decision &&
    worlds.length >= 1 &&
    primary.length > 1 &&
    primary.length < lines.length &&
    lines.length >= 5;
  const groups = staged
    ? [primary, lines.filter((l) => l.stop || l.combo)]
    : [lines];
  if (staged) {
    stats.primaryLines = primary.length;
    stats.primaryPasses = 0;
  }
  // External continuations may already have passed a shift prompt.
  // Only pair full replays with the exact same row and pressure policy.
  const shifts = worlds.map((): ShiftPrefix => ({}));
  let eligible = groups[0];
  search: for (const [groupIndex, group] of groups.entries()) {
    for (const [worldIndex, world] of worlds.entries()) {
      try {
        const batch = [];
        for (const line of group) {
          const result = finish(
            world,
            view.me,
            line,
            style,
            choose,
            deadline,
            worldIndex > 0,
            line.row === shift &&
              !line.combo &&
              !continuations?.get(world)?.has(line.row.action)
              ? shifts[worldIndex]
              : undefined,
            stats,
            !line.combo && !line.stop
              ? continuations?.get(world)?.get(line.row.action)
              : undefined,
          );
          if (!result || performance.now() >= deadline) {
            stats.reason =
              performance.now() >= deadline ? "deadline" : "unresolved";
            break;
          }
          batch.push(result);
        }
        if (batch.length !== group.length) break search;
        batch.forEach((r, j) => {
          const i = lines.indexOf(group[j]);
          totals[i].win += r.win;
          totals[i].gap += r.gap;
        });
        if (staged && groupIndex === 0) stats.primaryPasses = worldIndex + 1;
        else stats.passes++;
      } catch {
        stats.reason = "unresolved";
        break search;
      }
    }
    // Variants with fewer samples cannot compete against the primary set.
    if (groupIndex === 1) eligible = lines;
  }
  if (!stats.passes && !stats.primaryPasses) return;
  let winner = 0;
  for (let i = 1; i < lines.length; i++)
    if (
      eligible.includes(lines[i]) &&
      (totals[i].win > totals[winner].win ||
        (totals[i].win === totals[winner].win &&
          totals[i].gap > totals[winner].gap))
    )
      winner = i;
  stats.changed = lines[winner].row !== best;
  return lines[winner].row.action;
}
