import {
  applyCommand,
  getLegalActions,
  influenceTargets,
  projectView,
  regionStandings,
  scoreGame,
} from "./engine.ts";
import { determinize } from "./bot-lookahead.ts";
import { nativeTable } from "./bot-native-ability.ts";
import { roundsLeft } from "./bot-pace.ts";
import { rulesFor } from "./scenario.ts";
import { defaultValues } from "./bot-enterprise.ts";
import { ROLE_BY_ID } from "./data.ts";
import {
  expertStep,
  fanApiFor,
  fanExpert,
  fanRoleCleanup,
  fanRoleLasting,
  workshopRole,
} from "./fan/index.ts";
import { removalPool } from "./bot-removal-plan.ts";
import {
  closingPairs,
  independent,
  playClosingPairs,
} from "./bot-closing-pair.ts";
import { orderedDefense } from "./bot-closing-order.ts";
import type { GameState, LegalAction, PlayerView, Step } from "./types.ts";

type Row = { action: LegalAction; score: number; index: number };
type Choose = (view: PlayerView) => LegalAction | null;
type Defense = {
  joint: boolean;
  backup: number;
};
type Result = Defense & { now: number; final: number };

// Only advertised public settlement effects. A stored piece may return
// to a different player, so never infer an available deployment from the
// count alone. The native hook and its real payment menu decide that.
function pending(p: PlayerView["players"][number]) {
  const pool = removalPool(p);
  const expert = fanExpert(p.oripathy?.entrepreneur);
  const role = p.persistent.find((c) => {
    const hook = fanRoleLasting(c.roleId);
    return (
      hook?.cleanup &&
      !workshopRole(c.roleId) &&
      /移除|替换|放置|用标记/.test(hook.cleanupText ?? "")
    );
  })?.roleId;
  const ready =
    expert &&
    p.oripathy?.dilemmas.some((d) =>
      pool?.slot === d.round
        ? pool.owners.length >= pool.cost
        : /收尾[^。]*?(?:放置|移除|替换|执行策略)/.test(
            expert.describe(d.round, d.side),
          ),
    );
  const printed = p.persistent.find((c) => {
    const card = ROLE_BY_ID[c.roleId];
    return (
      card &&
      !fanRoleLasting(c.roleId) &&
      !workshopRole(c.roleId) &&
      /收尾[^。；]*(?:放置|移除|替换)[^。；]*影响力/.test(card.tactic)
    );
  })?.roleId;
  if (ready || role || printed) {
    const chain =
      ready &&
      p.oripathy?.dilemmas.some((d) =>
        /收尾[^。]*执行策略/.test(expert!.describe(d.round, d.side)),
      );
    return { id: p.id, expert: !!ready, role, printed, chain };
  }
}
type Pending = NonNullable<ReturnType<typeof pending>>;
const margin = (s: GameState, id: string) =>
  scoreGame(s).reduce((n, x) => n + (x.playerId === id ? 1 : -1) * x.total, 0);

// Rank real slots by regional margin. Replacements can still fail after
// the removal; only the engine's actual result is used in the comparison.
function mapPick(s: GameState, id: string, actions: LegalAction[]) {
  const kind = s.decision!.kind;
  const regions = regionStandings(s);
  const value = (r: (typeof regions)[number]) =>
    r.winner ? (r.winner === id ? 1 : -1) * r.points : 0;
  let best: LegalAction | undefined,
    high = -Infinity;
  const seen = new Set<string>();
  for (const a of actions) {
    if (!a.target) continue;
    const row = regions.find((r) => r.sites.includes(a.target!));
    if (!row) continue;
    const owner = s.sites[a.target].slots[Number(a.id.split(":").at(-1))];
    const region = row.region,
      key = region + ":" + owner;
    if (seen.has(key)) continue;
    seen.add(key);
    const deltas = [];
    if (owner) deltas.push({ region, playerId: owner, count: -1 });
    if (kind !== "remove") deltas.push({ region, playerId: id, count: 1 });
    const after = regionStandings(s, deltas).find((r) => r.region === region)!;
    const gain = value(after) - value(row);
    if (gain > high) {
      best = a;
      high = gain;
    }
  }
  return best;
}

// Follow one fully paid public chain on a redrawn copy, stopping before
// its own repeat menu. Never resolve a private role choice or an event.
function redeem(
  start: GameState,
  id: string,
  steps: Step[],
  observer: string,
  defense: Defense,
) {
  if (!steps.length) return;
  const root: GameState = {
    ...start,
    phase: "cleanup",
    queue: [],
    scheduled: [],
    decision: {
      playerId: id,
      kind: "preview",
      title: "",
      options: [{ id: "go", label: "", steps }],
    },
  };
  const begun = applyCommand(root, id, { type: "choose", optionId: "go" });
  return finish(begun, false, 0);
  function finish(
    s: GameState,
    moved: boolean,
    depth: number,
  ): GameState | undefined {
    for (; depth < 11; depth++) {
      if (
        s.parallel ||
        s.phase !== "cleanup" ||
        s.randomState !== start.randomState ||
        s.facilityDeck.length !== start.facilityDeck.length ||
        s.operativeDeck.length !== start.operativeDeck.length ||
        s.enterpriseDeck.length !== start.enterpriseDeck.length ||
        s.queue.length > 16 ||
        Object.keys(start.eventDecks).some(
          (k) => s.eventDecks[k].length !== start.eventDecks[k].length,
        )
      )
        return;
      if (!s.decision) return moved && !s.queue.length ? s : undefined;
      if (s.decision.playerId !== id || s.decision.private) return;
      const actions = getLegalActions(s, id);
      const kind = s.decision.kind;
      let selected: LegalAction | undefined;
      if (["place", "o:normal-place", "remove", "replace"].includes(kind)) {
        if (!moved && kind === "place" && s.queue[0]?.kind === "remove") {
          let best: GameState | undefined,
            high = -Infinity;
          const pairs = closingPairs(s, id, actions);
          const joint =
            id !== observer &&
            roundsLeft(start) === 2 &&
            pairs.some((a) => pairs.some((b) => independent(a, b)));
          const risk = joint ? margin(start, id) : 0;
          const lines: {
            pair: (typeof pairs)[number];
            loss: number;
            swing: number;
          }[] = [];
          for (const { pair, state } of playClosingPairs(s, id, pairs)) {
            const result = finish(state, true, depth + 2);
            if (!result) continue;
            const counter =
              roundsLeft(start) === 2 ? recovery(start, result, observer) : 0;
            const actual = margin(result, id);
            const score = actual + (observer === id ? counter : -counter);
            if (joint && actual > risk)
              lines.push({ pair, loss: score - risk, swing: actual - risk });
            if (score > high) {
              high = score;
              best = result;
            }
          }
          if (lines.length >= 2) {
            // These are mutually exclusive threats. Keep the lesser net
            // loss that survives covering either route, never their sum.
            const single = Math.max(...regionStandings(s).map((r) => r.points));
            for (const a of lines)
              for (const b of lines) {
                if (!independent(a.pair, b.pair)) continue;
                if (Math.min(a.swing, b.swing) > single) defense.joint = true;
                defense.backup = Math.max(
                  defense.backup,
                  Math.min(a.loss, b.loss),
                );
              }
          }
          if (best) return best;
        }
        selected = mapPick(s, id, actions);
        moved = true;
      } else if (kind === "fan-return") {
        selected = actions.find((a) => a.id === id) ?? actions[0];
      } else if (kind === "fan-keep") {
        selected = actions.find((a) => a.id === "skip");
      } else if (moved) {
        selected = actions.find((a) => a.id === "done" || a.id === "skip");
        // A role may finish with an optional numbered grant before returning
        // to the actual settlement menu. Decline the extra units explicitly.
        if (!selected && actions.every((a) => /^\d+$/.test(a.id)))
          selected = actions.find(
            (a) => a.id === "0" && /不获得|获得\s*0/.test(a.label),
          );
      } else {
        selected =
          actions.find((a) => {
            const role = ROLE_BY_ID[a.id];
            return (
              role &&
              /执行策略/.test(a.label) &&
              /放置|替换|移除/.test(role.strategy + role.tactic)
            );
          }) ??
          actions.find((a) => a.id === "replace") ??
          actions.find((a) => a.id === "place" || a.id === "remove") ??
          actions.find(
            (a) => a.id === "yes" && /放置.*影响力/.test(s.decision!.title),
          ) ??
          (kind === "conditional"
            ? actions.find((a) => a.id !== "skip")
            : undefined);
      }
      if (!selected) return;
      s = applyCommand(s, id, selected.command);
    }
  }
}

// Ask the native cleanup dispatcher for the public printed payment.
// Only the selected effect is replayed. In particular the continuation
// for other seats and the actual next-round draw never enter this line.
function printedSteps(start: GameState, id: string, role: string): Step[] {
  const owner = start.players.find((p) => p.id === id)!;
  const state: GameState = {
    ...start,
    first: owner.seat,
    queue: [],
    scheduled: [],
    decision: {
      playerId: id,
      kind: "preview",
      title: "",
      options: [
        { id: "go", label: "", steps: [{ kind: "cleanup", actor: id }] },
      ],
    },
  };
  const s = applyCommand(state, id, { type: "choose", optionId: "go" });
  const d = s.decision;
  if (
    s.phase !== "cleanup" ||
    s.parallel ||
    !d ||
    d.private ||
    d.playerId !== id ||
    s.round !== start.round ||
    s.randomState !== start.randomState
  )
    return [];
  if (d.kind === "cleanup-order") {
    const pick = d.options.find((o) =>
      o.label.startsWith(ROLE_BY_ID[role].name + "："),
    );
    return (
      pick?.steps.filter(
        (t) => t.kind !== "cause" && t.kind !== "cleanup-order",
      ) ?? []
    );
  }
  const payment = d.options.find((o) => o.id === "yes");
  return payment?.steps.some((t) => t.kind === "place") ? payment.steps : [];
}

// A seat with next round's opening may be able to restore one contested
// region. Price only a real, reachable slot. One move cannot recover
// several regions. Keep only half credit for a possible recovery of our
// own; for an opponent's opening, protect against the full legal reply.
function recovery(before: GameState, after: GameState, id: string) {
  const first =
    before.firstOverride ?? (before.first + 1) % before.players.length;
  const actor = before.players[first].id;
  const old = regionStandings(before),
    now = regionStandings(after);
  const targets = new Set(
    influenceTargets(after, actor, "place").map((slot) => slot.split(":")[0]),
  );
  const value = (r: (typeof old)[number]) =>
    r.winner ? (r.winner === actor ? 1 : -1) * r.points : 0;
  let best = 0;
  for (const row of now) {
    if (row.winner === actor || !row.sites.some((site) => targets.has(site)))
      continue;
    const prev = old.find((r) => r.region === row.region)!;
    if (actor === id && value(row) >= value(prev)) continue;
    const next = regionStandings(after, [
      { region: row.region, playerId: actor, count: 1 },
    ]).find((r) => r.region === row.region)!;
    best = Math.max(best, value(next) - value(row));
  }
  return actor === id ? best / 2 : -best;
}

function settle(
  s: GameState,
  id: string,
  effects: Pending[],
  defense: Defense,
) {
  let current = s;
  for (const item of effects) {
    const owner = current.players.find((p) => p.id === item.id)!;
    const role =
      item.role &&
      fanRoleCleanup(current, item.id, item.role, fanApiFor(current));
    const jobs = [
      item.expert ? expertStep(owner, "cleanup", {}) : [],
      role ? [role] : [],
      item.printed ? printedSteps(current, item.id, item.printed) : [],
    ];
    for (const steps of jobs) {
      const result = redeem(current, item.id, steps, id, defense);
      if (result && margin(result, item.id) > margin(current, item.id))
        current = result;
    }
  }
  return (
    margin(current, id) +
    (roundsLeft(s) === 2 && current !== s ? recovery(s, current, id) : 0)
  );
}

// Complete a single main action including its payments and target prompts.
// A second main action or a choice belonging to someone else is a different
// decision boundary. Do not compare an unfinished line to a finished one.
function resolve(
  start: GameState,
  id: string,
  action: LegalAction,
  choose: Choose,
) {
  let s = applyCommand(start, id, action.command);
  for (let depth = 0; depth <= 7; depth++) {
    if (
      s.phase !== "actions" ||
      s.active !== start.active ||
      s.round !== start.round ||
      s.lap !== start.lap ||
      s.parallel ||
      s.queue.length > 24
    )
      return;
    if (!s.decision) return !s.queue.length && s.mainDone ? s : undefined;
    if (s.decision.playerId !== id || s.decision.private || depth === 7) return;
    const next = choose(projectView(s, id));
    if (!next || next.command.type !== "choose") return;
    s = applyCommand(s, id, next.command);
  }
}

// Estimate one visible counter-placement, not the contents of an
// opponent's hand. A deploy and a discovery are alternative ways to
// contest ONE region. Only score the map swing, never the unknown event.
function outlook(s: GameState, id: string, effects: Pending[]) {
  const scores = scoreGame(s);
  const mine = scores.find((x) => x.playerId === id)!;
  const rival = scores.find((x) => x.playerId !== id)!;
  const lead = mine.total - rival.total;
  const next = (s.active + 1) % s.players.length;
  const defense: Defense = { joint: false, backup: 0 };
  const closing = effects.length ? settle(s, id, effects, defense) : lead;
  if (next === s.first) return { now: lead, final: closing, ...defense };
  const after = applyCommand(s, id, { type: "end" });
  if (
    after.active !== next ||
    after.phase !== "actions" ||
    after.round !== s.round ||
    after.lap !== s.lap ||
    after.parallel ||
    after.decision ||
    after.mainDone
  )
    return;
  const other = rival.playerId;
  const actions = getLegalActions(after, other);
  const regions = new Set<string>();
  const sites = new Map(
    [...after.board.nodes, ...after.board.roads].map((x) => [x.id, x.region]),
  );
  if (
    actions.some(
      (a) => a.command.type === "main" && a.command.action === "deploy",
    )
  ) {
    for (const slot of influenceTargets(after, other, "place")) {
      const region = sites.get(slot.split(":")[0]);
      if (region) regions.add(region);
    }
  }
  const explore = actions.find(
    (a) => a.command.type === "main" && a.command.action === "explore",
  );
  if (explore && projectView(after, other).players[next].availableMarkers > 0) {
    const menu = applyCommand(after, other, explore.command);
    if (menu.decision?.kind === "explore")
      for (const o of menu.decision.options) {
        const region = sites.get(o.id);
        if (region && region !== after.oripathy?.lock?.region)
          regions.add(region);
      }
  }
  let loss = 0;
  for (const region of regions) {
    const old = (mine.regions[region] ?? 0) - (rival.regions[region] ?? 0);
    if (old < 0) continue;
    const row = regionStandings(after, [
      { region, playerId: other, count: 1 },
    ]).find((r) => r.region === region)!;
    const gain = (who: string) =>
      row.winner === who || row.shared?.includes(who) ? row.points : 0;
    loss = Math.max(loss, old - gain(id) + gain(other));
  }
  // With a main action still available the same slot cannot be counted
  // twice. Use the stronger threat, not two independent losses.
  return {
    now: lead,
    final: effects.length ? Math.min(closing, lead - loss) : lead - loss,
    ...defense,
  };
}

// Keep the worst paid reply as a veto. With independent threats, give
// half the comparison to that reply, one quarter to the other route and
// one quarter to the actual lead before cleanup. Do not trade a real
// point for an equal reduction in the size of a hypothetical loss.
function improvement(after: Result, before: Result) {
  const final = after.final - before.final;
  if (final < 0 || !(after.joint || before.joint)) return final;
  const now = after.now - before.now;
  if (now < 0 && final <= 0) return now;
  const alternate = now + before.backup - after.backup;
  return (2 * final + alternate + now) / 4;
}

/** The last lap's actual order can differ from the opening order.
 * Resolve paired main actions on identical redraws; the final seat
 * scores immediately, the first seat must survive a legal map reply. */
export function compareClosingReplies(
  state: GameState,
  view: PlayerView,
  ranked: Row[],
  choose: Choose,
  difficulty: "normal" | "hard" = "normal",
  neutral?: Choose,
  deadline = Infinity,
) {
  if (
    view.phase !== "actions" ||
    view.players.length !== 2 ||
    view.parallel ||
    view.players[view.active].id !== view.me ||
    ranked.length < 2 ||
    view.lap < rulesFor(view.rules, 2).laps - 1 ||
    roundsLeft(view) > 2 ||
    view.mainRemaining > 1 ||
    state.active !== view.active ||
    state.revision !== view.revision ||
    state.phase !== view.phase ||
    state.round !== view.round ||
    state.lap !== view.lap ||
    state.first !== view.first ||
    state.parallel ||
    !nativeTable(state) ||
    view.players.some((p) => Object.keys(p.fanState ?? {}).length)
  )
    return;
  const kind = view.decision?.kind;
  const early = view.lap !== rulesFor(view.rules, 2).laps;
  // The penultimate lap still leaves a regular turn to both seats. Only
  // compare immediate sites against a known settlement chain here.
  if (
    early &&
    (roundsLeft(view) !== 2 ||
      !kind ||
      ![
        "place",
        "o:normal-place",
        "replace",
        "remove",
        "city",
        "shift-to",
      ].includes(kind))
  )
    return;
  if (
    state.decision?.kind !== kind ||
    state.decision?.private ||
    (kind
      ? state.decision?.playerId !== view.me ||
        !state.mainDone ||
        ![
          "place",
          "o:normal-place",
          "city",
          "remove",
          "replace",
          "shift-to",
          "explore",
          "build",
        ].includes(kind)
      : state.mainDone ||
        ranked[0].action.group !== "main" ||
        state.queue.length)
  )
    return;

  const effects = [view.players[view.first], view.players[1 - view.first]]
    .map(pending)
    .filter((x): x is Pending => !!x);
  if (difficulty === "hard" && !effects.length) return;
  if (early && !effects.some((e) => e.id !== view.me && e.chain)) return;
  // Without a neutral policy the old public-only estimate is still safe.
  // Do not run the defender's private plan on the other player's turn.
  const sequential =
    neutral && effects.some((e) => e.id !== view.me && e.chain)
      ? neutral
      : undefined;
  const sites = new Map(
    [...view.board.nodes, ...view.board.roads].map((x) => [x.id, x.region]),
  );
  const keys = new Set<string>();
  const candidates: Row[] = [];
  for (const row of ranked) {
    if (!kind && row.action.group !== "main") continue;
    const a = row.action;
    const key =
      kind === "build"
        ? a.id.split("@")[0]
        : (sites.get(a.target ?? "") ?? a.id);
    if (keys.has(key)) continue;
    keys.add(key);
    candidates.push(row);
    if (
      candidates.length ===
      (sequential && difficulty === "normal"
        ? 2
        : early || difficulty === "hard"
          ? 3
          : 6)
    )
      break;
  }
  if (candidates.length < 2) return;
  let seed = 1;
  const source = { ...state, log: [], rollback: undefined };
  const samples = new Map<Row, Result[]>();
  // Commit only entire paired worlds. An interrupted second pass cannot
  // give its earlier candidates a different sample size from the rest.
  let completed = 0;
  const passes = sequential && !early && view.first !== view.active ? 1 : 2;
  try {
    worlds: for (let d = 0; d < passes; ++d) {
      if (performance.now() >= deadline) break;
      const batch = new Map<Row, Result>();
      const root = determinize(
        source,
        view.me,
        () => (seed = (seed * 16807) % 2147483647) / 2147483647,
      );
      for (const row of candidates) {
        const final = resolve(root, view.me, row.action, choose);
        const end =
          sequential &&
          final &&
          orderedDefense(final, view.me, choose, sequential, deadline);
        if (performance.now() >= deadline) break worlds;
        const score = sequential
          ? end === undefined || !final
            ? undefined
            : {
                now: margin(final, view.me),
                final: end,
                joint: false,
                backup: 0,
              }
          : final && outlook(final, view.me, effects);
        if (score === undefined) {
          if (row === ranked[0]) break worlds;
          continue;
        }
        batch.set(row, score);
      }
      for (const [row, score] of batch)
        samples.set(row, [...(samples.get(row) ?? []), score]);
      completed++;
    }
  } catch {
    return;
  }
  if (!completed) return;
  const base = ranked[0],
    reference = samples.get(base)!;
  let best = base,
    advantage = 0;
  for (const [row, values] of samples) {
    if (values.length !== completed) continue;
    const gains = values.map((v, i) => improvement(v, reference[i]));
    if (gains.some((x) => x < 0)) continue;
    const mean = gains.reduce((a, b) => a + b, 0) / completed;
    // Before the last round leave room for income and the seat's plan.
    const edge =
      roundsLeft(view) === 1
        ? mean
        : mean / (early ? 4 : 2) -
          (base.score - row.score) / defaultValues().score;
    if (edge > advantage) {
      best = row;
      advantage = edge;
    }
  }
  if (best !== base) {
    best.score = base.score + advantage * defaultValues().score;
    ranked.sort((a, b) => b.score - a.score || a.index - b.index);
  }
}
