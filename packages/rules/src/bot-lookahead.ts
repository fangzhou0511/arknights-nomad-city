import {
  simulateBotCommand,
  projectView,
  scoreGame,
  simulateBotStep,
} from "./engine.ts";
import { ROLE_BY_ID } from "./data.ts";
import { pace, roundsLeft, shortDuel } from "./bot-pace.ts";
import { scriptOf } from "./fan/script.ts";
import { objective } from "./bot-goals.ts";
import { counterTargets, deniedIncome } from "./bot-counterplay.ts";
import { removalPool } from "./bot-removal-plan.ts";
import { DEFAULT_WEIGHTS } from "./bot-weights.ts";
import { remainingTriggers } from "./bot-enterprise.ts";
import { openingEndpoint } from "./bot-opening-payoff.ts";
import { nextRoundExposure } from "./bot-region-durability.ts";
import { rulesFor } from "./scenario.ts";
import { publicTotals, teamLead, teamSimulationAllowed } from "./bot-teams.ts";
import {
  afterResponse,
  facilityReserve,
  openingCounter,
  openingPursuit,
  preserveClosingChoices,
  replyStyle,
  responseChoice,
  type ReplyStart,
} from "./bot-response.ts";
import { attachedExpert } from "./fan/index.ts";
import {
  finalContest,
  finishChoice,
  type FinishStats,
  type Continuation,
} from "./bot-final-plan.ts";
import type { BotStyle } from "./bot.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

/**
 * Short lookahead for hard bots: try the best few actions on several
 * "determinized" copies of the game, finish the rest of this seat's turn with
 * the normal heuristic, and keep the action whose outcome scores best.
 *
 * A determinized copy keeps everything this seat can see and replaces what
 * it cannot: opponents' hands and face-down roles are redealt from the unseen
 * role cards, every deck is reshuffled and the random seed is replaced. So
 * the search never relies on another player's secret cards or deck order.
 */
export type LookaheadOptions = {
  /** Compare the two finalists after one opponent reply, if time remains. */
  response?: boolean;
  /** Experimental. Compare a trailing seat's next action after the reply. */
  openingPursuit?: boolean;
  /** How many of the heuristic's top actions to compare. */
  width: number;
  /** Determinized copies per action. */
  samples: number;
  /** Safety cap on simulated steps per rollout. */
  maxSteps: number;
  /**
   * Cooperative time budget. Check before each candidate and rollout step;
   * an individual rule operation is atomic. The server runs this in a worker.
   */
  budgetMs: number;
};
export const DEFAULT_LOOKAHEAD: LookaheadOptions = {
  response: true,
  width: 4,
  samples: 3,
  maxSteps: 40,
  budgetMs: 600,
};

export type SearchStats = {
  finish?: FinishStats;
  responseTried?: boolean;
  responseSamples?: number;
  responseChanged?: boolean;
  candidates: number;
  samples: number;
  target: number;
  elapsedMs: number;
};

export function searchOptions(view: PlayerView): LookaheadOptions {
  if (view.decision || view.actions.length < 2) return DEFAULT_LOOKAHEAD;
  const late = pace(view) >= 6;
  return {
    ...DEFAULT_LOOKAHEAD,
    budgetMs: late ? 1500 : 900,
    width: late ? 8 : 6,
    samples: late ? 5 : 4,
  };
}

function xorshift(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}
function shuffle<T>(items: T[], random: () => number) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** A copy of the game where everything hidden from `me` is redrawn. */
export function determinize(
  state: GameState,
  me: string,
  random: () => number,
): GameState {
  const s = structuredClone(state);
  const others = s.players.filter((p) => p.id !== me);
  const entrepreneur = state.players.find((p) => p.id === me)?.oripathy
    ?.entrepreneur;
  const back = (role: string) =>
    attachedExpert(role)?.back?.id ??
    (role.startsWith("o-flow-")
      ? "flow"
      : ROLE_BY_ID[role]?.operative
        ? "rhodes"
        : "role");
  // An expert's own cards covered beside an opponent were put there by them.
  const known = (role: string) =>
    !!entrepreneur && attachedExpert(role)?.id === entrepreneur;
  const hidden = (p: GameState["players"][number]) =>
    [
      ...p.hand,
      ...Object.values(p.instructions ?? {}).flatMap((c) => c.roles),
      ...(p.selected && !p.revealed ? [p.selected] : []),
      ...(p.coveredFlows ?? []),
      ...p.privateRemoved,
    ].filter((role) => !known(role));
  // Canonical ordering makes a sample independent of the actual hidden deal.
  // Only Rhodes cards belong to the shared deck. Base roles and flows stay
  // with their owner; otherwise simulated recruits can contain ordinary roles
  // or two copies of the same base role in one hand.
  const pool = shuffle(
    [
      ...others.flatMap(hidden).filter((role) => back(role) === "rhodes"),
      ...s.operativeDeck,
    ].sort(),
    random,
  );
  // An expert's attached cards can lie with any player: which one was covered
  // beside whom is as secret as the ones still in that expert's hand.
  const shared: Record<string, string[]> = { rhodes: pool };
  for (const role of others.flatMap(hidden).sort()) {
    const kind = back(role);
    if (!["rhodes", "flow", "role"].includes(kind))
      (shared[kind] ??= []).push(role);
  }
  for (const [kind, cards] of Object.entries(shared))
    if (kind !== "rhodes") shuffle(cards, random);
  for (const p of others) {
    // Until the first hit only the agent knows the predicted action. Keep
    // a neutral placeholder for a hit already queued by the real action.
    if (p.prediction && !p.prediction.public)
      p.prediction = { action: "", label: "", public: false };
    const unseen = hidden(p);
    const base = shuffle(
      unseen.filter((role) => back(role) === "role").sort(),
      random,
    );
    const flows = shuffle(
      unseen.filter((role) => back(role) === "flow").sort(),
      random,
    );
    const decks: Record<string, string[]> = {
      ...shared,
      flow: flows,
      role: base,
    };
    const draw = (kind: string) => decks[kind].shift()!;
    const publicRemoved = p.removed.filter(
      (role) => !p.privateRemoved.includes(role),
    );
    // Covered card backs are public; preserve them while redrawing identities.
    if (p.selected && !p.revealed) p.selected = draw(back(p.selected));
    const covered = p.coveredFlows ?? [];
    p.coveredFlows = p.coveredFlows?.map((role) =>
      known(role) ? role : draw(back(role)),
    );
    // "One skill only" belongs to the covered card, whichever it is drawn as.
    p.singleCovered = p.singleCovered?.map(
      (role) => p.coveredFlows![covered.indexOf(role)] ?? role,
    );
    p.privateRemoved = p.privateRemoved.map(back).sort().map(draw);
    // Mizuki stores a card from hand in secret. The instruction shows
    // only its count, not even its back. Redraw these two zones together.
    const stored = Object.values(p.instructions ?? {}).filter(
      (c) => c.roles.length,
    );
    const hand = [...p.hand, ...stored.flatMap((c) => c.roles)]
      .map(back)
      .sort()
      .map(draw);
    if (stored.length) {
      shuffle(hand, random);
      for (const card of stored) card.roles = hand.splice(0, card.roles.length);
    }
    p.hand = hand;
    p.removed = [...publicRemoved, ...p.privateRemoved];
  }
  s.operativeDeck = pool;
  shuffle(s.facilityDeck.sort(), random);
  shuffle(s.enterpriseDeck.sort(), random);
  for (const deck of Object.values(s.eventDecks)) shuffle(deck.sort(), random);
  s.randomState = Math.floor(random() * 4294967295) + 1;
  return s;
}

/** Score lead over the best opponent if the game were scored now. */
export function evaluate(state: GameState, me: string) {
  let totals =
    state.script && !teamSimulationAllowed(state)
      ? publicTotals(projectView(state, me, { historical: true }))
      : scoreGame(state);
  if (state.script) {
    const banked = totals;
    // scoreGame and publicTotals already include every achieved bonus.
    if (scriptOf(state)?.publicBonuses && state.phase !== "finished")
      totals = totals.map((row) => ({
        ...row,
        total:
          row.total +
          objective(
            state,
            state.players.find((p) => p.id === row.playerId)!.wallet,
          ).potential,
      }));
    const lead = teamLead(
      state,
      me,
      totals,
      banked === totals ? undefined : banked,
    );
    if (lead !== undefined) return lead;
  }
  const mine = totals.find((t) => t.playerId === me)?.total ?? 0;
  const best = Math.max(
    ...totals.filter((t) => t.playerId !== me).map((t) => t.total),
  );
  return mine - best;
}

/** Lookahead runs only for sequential action-phase choices, not secret parallel ones. */
export function canLookAhead(state: GameState) {
  return (
    state.phase === "actions" &&
    !state.parallel &&
    (!state.script || teamSimulationAllowed(state))
  );
}

type RankedAction = {
  action: LegalAction;
  score: number;
  /** Full score margin of a verified alternate continuation of this action. */
  comboLead?: number;
  comboPlan?: LegalAction["command"][];
  projectedGain?: { against: LegalAction; points: number; prior: number };
};

/** Compare the best representative of each option first, then refill in
 * the original order. Keep the top prior first even on a timeout. */
function diverseCandidates(
  eligible: RankedAction[],
  width: number,
  key: (action: LegalAction) => string,
) {
  if (width < 2 || eligible.length <= width) return eligible.slice(0, width);
  const seen = new Set<string>();
  const keep = new Set<RankedAction>();
  for (const row of eligible) {
    const id = key(row.action);
    if (seen.has(id)) continue;
    seen.add(id);
    keep.add(row);
    if (keep.size >= width) break;
  }
  for (const row of eligible) {
    if (keep.size >= width) break;
    keep.add(row);
  }
  return eligible.filter((row) => keep.has(row));
}

/**
 * Picks among the heuristic's top actions by rolling each out to the end of
 * this seat's turn on determinized copies. `prior` keeps a little of the
 * heuristic's (and persona's) preference so equal outcomes keep their style.
 */
export function lookahead(
  state: GameState,
  view: PlayerView,
  ranked: RankedAction[],
  style: BotStyle,
  choose: (view: PlayerView, style: BotStyle) => LegalAction | null,
  seed: number,
  options: LookaheadOptions = DEFAULT_LOOKAHEAD,
  prior = 0.15,
  deadline = performance.now() + options.budgetMs,
  report?: (stats: SearchStats) => void,
): LegalAction | null {
  if (state.script && !teamSimulationAllowed(state))
    return ranked[0]?.action ?? null;
  const eligible = ranked.filter((r) => r.score > -50);
  const expert = !!view.oripathy?.expert && !view.script;
  const build = view.decision?.kind === "build";
  const openingTrade =
    style.difficulty === "hard" &&
    view.round <= 3 &&
    !view.script &&
    !state.companyDecks &&
    !state.pieceKinds?.length &&
    [
      "trigger",
      "o:low-trigger",
      "upgrade-trigger",
      "public-road",
      "o:award-road",
    ].includes(view.decision?.kind ?? "");
  const place =
    expert &&
    ["place", "o:normal-place", "shift-to"].includes(view.decision?.kind ?? "");
  const projectUpgrades =
    build &&
    expert &&
    view.players.some(
      (p) => p.id === view.me && p.oripathy?.entrepreneur?.startsWith("fan-"),
    );
  const lastLap =
    pace(view) === 8 &&
    view.lap >= rulesFor(view.rules, view.players.length).laps;
  // At the last opportunity a paid quick skill can lose real points.
  // "end" normally scores -100 to make it a fallback during a rollout.
  // It is a genuine alternative here: keep the skill on a tie.
  const end =
    expert &&
    !view.decision &&
    lastLap &&
    eligible.length > 0 &&
    eligible.every(
      ({ action }) =>
        action.id.startsWith("expert:") && action.group === "quick",
    )
      ? ranked.find(({ action }) => action.command.type === "end")
      : undefined;
  // Multiple open slots at one location or within one region should not
  // hide other regions. Keep distinct non-map choices such as skipping.
  let candidates: RankedAction[];
  if (build)
    candidates = diverseCandidates(
      eligible,
      options.width,
      (a) => (a.command.optionId ?? a.id).split("@")[0],
    );
  else if (place) {
    const regions = new Map(
      [...view.board.nodes, ...view.board.roads].map((n) => [n.id, n.region]),
    );
    candidates = diverseCandidates(
      eligible,
      options.width,
      (a) => regions.get(a.target ?? "") ?? a.id,
    );
  } else
    candidates = eligible.slice(
      0,
      end && options.width > 1 ? options.width - 1 : options.width,
    );
  if (end && options.width > 1)
    candidates.push({ action: end.action, score: candidates[0].score });
  if (candidates.length < 2) return ranked[0]?.action ?? null;
  // Only reserve an existing legal target. Keep the original first choice
  // for a timeout and compare the actual region result on every sample.
  const pressure = counterTargets(view);
  if (pressure && eligible.length > candidates.length) {
    let best: RankedAction | undefined;
    let denial = 0;
    for (const row of eligible) {
      const target = pressure.get(row.action.id);
      if (target && target.loss + target.income > denial) {
        best = row;
        denial = target.loss + target.income;
      }
    }
    if (best && !candidates.includes(best))
      candidates[candidates.length - 1] = best;
  }
  // Reserve one comparison for an entrepreneur main action even on a
  // crowded turn with many role combinations and declarations.
  const ability = eligible.find(
    ({ action }) => action.group === "main" && action.id.startsWith("expert:"),
  );
  if (ability && !candidates.includes(ability))
    candidates[candidates.length - 1] = ability;
  // Agnes and fan experts can use a quick skill before the main action.
  // Keep the top pick and the main skill, within the original width.
  if (expert && !view.decision && !end) {
    const quick = eligible.find(
      ({ action }) =>
        action.group === "quick" && action.id.startsWith("expert:"),
    );
    if (quick && !candidates.includes(quick)) {
      const slot = candidates.findLastIndex((r) => r !== ability);
      if (slot > 0) candidates[slot] = quick;
    }
    // A deployment can deny points to a rival as well as score our own.
    // Preserve the high-priority pick and the two skill reservations.
    const deploy = eligible.find(
      ({ action }) =>
        action.command.type === "main" && action.command.action === "deploy",
    );
    if (deploy && !candidates.includes(deploy)) {
      const slot = candidates.findLastIndex(
        (r) => r !== ability && r !== quick,
      );
      if (slot > 0) candidates[slot] = deploy;
    }
  }
  // Keep one verified continuation in a crowded main or payment menu.
  // Leave the original first choice untouched for the timeout fallback.
  let combo: RankedAction | undefined;
  for (const r of eligible)
    if (
      r.comboLead !== undefined &&
      r.comboLead > (combo?.comboLead ?? -Infinity)
    )
      combo = r;
  if (combo && candidates.length > 1 && !candidates.includes(combo)) {
    const slot = candidates.findLastIndex((r) => r !== ability);
    if (slot > 0) candidates[slot] = combo;
  }
  const terminal = options.response && finalContest(state, view);
  if (terminal) preserveClosingChoices(view, eligible, candidates);
  const endings: GameState[] = [];
  const continuations = terminal
    ? new Map<GameState, Map<LegalAction, Continuation>>()
    : undefined;
  // Leave time for two paired full settlements instead of spending the
  // entire main-action budget on five short forecasts.
  if (terminal && !view.decision && options.samples > 3)
    options = { ...options, samples: 3 };
  const random = xorshift(seed);
  // The real log was already read by observe(). Rollouts only need their own
  // new entries. Avoid copying the entire journal at every simulated step.
  const simulation = { ...state, log: [] };
  const pool = expert
    ? removalPool(view.players.find((p) => p.id === view.me)!)
    : undefined;
  const totals = candidates.map(() => 0);
  // Before a following seat acts, a one-marker lead may last only as
  // long as the next deployment. Use paired redrawn replies on close
  // opening choices. No bonus for a particular seat or entrepreneur.
  const pursuit = !!options.openingPursuit && openingPursuit(view);
  const contest =
    style.difficulty === "hard" &&
    view.players[view.active].id === view.me &&
    shortDuel(view) &&
    ((view.round === 1 &&
      view.active === view.first &&
      (view.decision
        ? ["place", "build", "shift-to", "city", "replace", "remove"].includes(
            view.decision.kind,
          )
        : view.mainRemaining === 1 && candidates[0].action.group === "main")) ||
      (view.round === 2 &&
        view.decision &&
        ["place", "shift-to", "city", "replace", "remove"].includes(
          view.decision.kind,
        ) &&
        (view.active === view.first ||
          view.lap < rulesFor(view.rules, 2).laps)));
  const openingReply =
    style.difficulty === "hard" &&
    view.round <= 3 &&
    view.players.length === 2 &&
    view.players[view.active].id === view.me &&
    (view.active === view.first || pursuit) &&
    !view.script &&
    !state.pieceKinds?.length &&
    (view.decision
      ? [
          "place",
          "remove",
          "replace",
          "shift-to",
          "city",
          "build",
          "o:normal-place",
        ].includes(view.decision.kind)
      : candidates.some((c) => c.action.group === "main"));
  // Only the first seat's last action can give the rival consecutive
  // turns across cleanup. Check the actual override again after its reply.
  const horizon =
    style.difficulty === "hard" &&
    view.players.length === 2 &&
    view.active === view.first &&
    view.players[view.active].id === view.me &&
    view.lap === rulesFor(view.rules, 2).laps &&
    (view.rules?.ties ?? "none") === "none" &&
    pace(view) >= 3 &&
    pace(view) < 5 &&
    roundsLeft(view) > 1 &&
    (openingReply ||
      (!view.decision && view.mainRemaining === 1 && shortDuel(view)));
  const replies: ReplyStart[][] | undefined =
    options.response &&
    (contest || openingReply || horizon || responseChoice(view, candidates)) &&
    !state.companyDecks
      ? []
      : undefined;
  let samples = 0;
  // In short games compare real midgame chains with the value of
  // buying a facility. Early purchases still have many turns to repay.
  const compareSequence =
    !view.decision &&
    shortDuel(view) &&
    pace(view) >= 3 &&
    pace(view) < 6 &&
    view.lap === rulesFor(view.rules, 2).laps &&
    view.mainRemaining === 1 &&
    candidates[0].action.id === "build";
  const development =
    !view.decision &&
    view.round <= 3 &&
    shortDuel(view) &&
    view.mainRemaining === 1 &&
    candidates.some((c) => c.action.id === "build");
  const complete = candidates.map(() => compareSequence);
  const markers = (s: GameState) =>
    Object.values(s.sites).reduce(
      (n, site) => n + site.slots.filter((id) => id === view.me).length,
      0,
    );
  const before = compareSequence ? markers(state) : 0;
  let stableClosing =
    lastLap && !view.script && view.players[view.active].id === view.me;
  sampling: for (let d = 0; d < options.samples; d++) {
    if (performance.now() >= deadline) break;
    const world = determinize(simulation, view.me, random);
    const saved =
      terminal && d < 2 ? new Map<LegalAction, Continuation>() : undefined;
    if (saved) {
      endings.push(world);
      continuations!.set(world, saved);
    }
    const sample: number[] = [];
    const reserves: number[] = [];
    let settled = true;
    for (const [i, candidate] of candidates.entries()) {
      if (performance.now() >= deadline) break sampling;
      let s: GameState;
      try {
        s = simulateBotCommand(world, view.me, candidate.action.command);
      } catch {
        sample[i] = -Infinity;
        continue;
      }
      let reusable = !!saved;
      let prefix = !!saved && !view.decision;
      for (let step = 0; step < options.maxSteps; step++) {
        if (performance.now() >= deadline) break sampling;
        if (s.phase === "finished") break;
        // Removal and guest skills can ask another player before our
        // reward is queued. Answer only that prompt, never their turn.
        const actor =
          expert &&
          s.phase === "actions" &&
          !s.parallel &&
          s.players[s.active].id === view.me &&
          s.decision
            ? s.decision.playerId
            : view.me;
        // finish() has its own declined-request guard and must replay
        // opponent prompts, even when the main action looks identical.
        if (actor !== view.me || s.decision?.kind === "fan-permission")
          reusable = false;
        if (terminal) {
          // The two policies agree up to the first opponent prompt,
          // declined request or journal trim. Resume only this exact
          // prefix, accounting for its steps in the settlement limit.
          if (prefix) {
            prefix =
              reusable &&
              s.phase === "actions" &&
              !s.parallel &&
              s.players[s.active].id === view.me &&
              s.round === view.round &&
              (!s.decision || s.decision.playerId === view.me);
            if (prefix) {
              saved!.set(candidate.action, { prefix: s, steps: step });
              if (s.log.length > 8) prefix = false;
            }
          }
          // Generate the legal menu once on this actor's detached draft.
          // Never reuse a menu across actors or hidden-hand samples.
          if (s.round !== view.round) break;
          try {
            const advanced = simulateBotStep(s, actor, (next) => {
              if (!next.actions.length || performance.now() >= deadline) return;
              const pick = choose(
                next,
                actor === view.me ? style : replyStyle(s),
              );
              if (performance.now() < deadline) return pick?.command;
            });
            if (!advanced) break;
            s = advanced;
          } catch {
            break;
          }
          continue;
        }
        const next = projectView(s, actor);
        if (!next.actions.length || next.round !== view.round) break;
        if (performance.now() >= deadline) break sampling;
        const action = choose(next, actor === view.me ? style : replyStyle(s));
        if (performance.now() >= deadline) break sampling;
        if (!action) break;
        try {
          s = simulateBotCommand(s, actor, action.command);
        } catch {
          break;
        }
      }
      if (
        expert &&
        s.phase === "actions" &&
        !s.parallel &&
        s.round === view.round &&
        s.players[s.active].id === view.me &&
        s.decision &&
        s.decision.playerId !== view.me
      )
        break sampling;
      if (performance.now() >= deadline) break sampling;
      // A partial effect chain cannot be matched to a completed trade.
      // Score all siblings on the same basis or retain the previous pass.
      if (
        openingTrade &&
        (s.phase !== "actions" ||
          s.round !== view.round ||
          s.parallel ||
          s.decision ||
          s.players[s.active].id === view.me)
      )
        break sampling;
      if (
        reusable &&
        (s.phase === "finished" ||
          (s.phase === "actions" &&
            !s.decision &&
            !s.parallel &&
            s.players[s.active].id !== view.me))
      )
        saved!.set(candidate.action, s);
      const lead = openingTrade
        ? openingEndpoint(view, s)
        : evaluate(s, view.me);
      sample[i] = lead + deniedIncome(s, pressure?.get(candidate.action.id));
      // A short-lived control gain can displace a repeatable action.
      // Use only the built and declared position after a finished turn.
      if (
        development &&
        s.phase === "actions" &&
        s.round === view.round &&
        !s.decision &&
        !s.parallel &&
        s.players[s.active].id !== view.me
      ) {
        const reserve = facilityReserve(s, view.me);
        reserves.push(
          reserve.replacement +
            Math.min(
              1,
              reserve.opportunities / Math.max(1, roundsLeft(view) - 1),
            ),
        );
      }
      // A complete payment can fund a later placement. Count only
      // newly banked groups, before cleanup, never a settled reward.
      if (pool && s.round === view.round && s.phase === "actions") {
        const seat = s.players.find((p) => p.id === view.me)!;
        const stored = seat.instructions?.[pool.slot]?.owners;
        if (stored) {
          const groups =
            Math.floor(stored.length / pool.cost) -
            Math.floor(pool.owners.length / pool.cost);
          if (
            groups > 0 &&
            (stored.includes(seat.id) ||
              view.players.find((p) => p.id === view.me)!.availableMarkers > 0)
          )
            sample[i] += Math.min(2, groups);
        }
      }
      if (projectUpgrades && s.round === view.round && s.phase !== "finished") {
        const seat = s.players.find((p) => p.id === view.me)!;
        sample[i] += remainingTriggers(view, seat.enterprise);
      }
      if (complete[i])
        complete[i] =
          s.phase === "actions" &&
          !s.parallel &&
          !s.decision &&
          s.round === view.round &&
          s.players[s.active].id !== view.me &&
          (i === 0 ||
            (candidate.action.command.type === "special" &&
              markers(s) - before >= 2));
      if (
        stableClosing &&
        s.phase === "actions" &&
        s.players[s.active].id === view.me
      )
        settled = false;
      // Retain only the ends of the first two matched worlds, never the
      // real state. Do not divert time from the original sampling passes.
      if (replies && d < 2) (replies[d] ??= [])[i] = { state: s, lead };
    }
    // Compare equally sampled candidates; a partial pass would reward whichever
    // action happened to be visited first. With no complete pass use the prior.
    if (
      stableClosing &&
      (!settled ||
        sample.some(
          (value, i) =>
            !Number.isFinite(value) ||
            (samples > 0 && totals[i] / samples !== value),
        ))
    )
      stableClosing = false;
    if (development && reserves.length === candidates.length)
      reserves.forEach((n, i) => {
        sample[i] += n - reserves[0];
      });
    samples++;
    sample.forEach((value, i) => {
      totals[i] += value;
    });
  }
  // The ranking includes both turns. A completed search already scored
  // this turn, so restore the unadjusted prior and add only the next-use
  // difference, with its sign, if the comparison move was also sampled.
  const basePrior = (r: RankedAction) => r.projectedGain?.prior ?? r.score;
  const top = basePrior(candidates[0]);
  // Building prices and entry effects are in heuristic units (normally
  // seven per point). Do not count a seven-unit preference as seven VP.
  const unit = style.weights?.res_score ?? DEFAULT_WEIGHTS.res_score;
  // Rescale the destination values, not the entire main-action menu.
  // A quick skill's availability must not erase the value of exploration.
  const mapContest = !!pressure || (expert && pace(view) >= 6 && place);
  const scale = (build || mapContest) && unit > 0 ? prior / unit : prior;
  // The combo pass has already finished all of its own matched worlds.
  // If the later, greedy search runs out of time, compare it to completed
  // passes only. Keep the prior when even the first pass is incomplete.
  const timedCombo =
    combo !== undefined &&
    samples > 0 &&
    samples < options.samples &&
    performance.now() >= deadline;
  // A paid build can compete with a whole sequence of placements in
  // the last lap. Compare complete turn outcomes in victory points.
  const matched =
    complete[0] && samples === options.samples && totals.every(Number.isFinite);
  const values = totals.map((total, i) => {
    if (!samples) return 0;
    const projection = candidates[i].projectedGain;
    const future =
      projection && candidates.some((r) => r.action === projection.against)
        ? projection.points
        : 0;
    let bias = scale * (basePrior(candidates[i]) - top);
    // If every matched world completed our last turn with the same leads,
    // let style break close calls without overturning a full point.
    if (
      (stableClosing && samples === options.samples) ||
      (matched && complete[i] && total > totals[0])
    )
      bias /= 1 + Math.abs(bias);
    // A completed combo and the greedy rollout are alternatives. A
    // partially sampled or illegal move cannot borrow another outcome.
    const lead = total / samples;
    const verified = candidates[i].comboLead;
    return verified !== undefined &&
      Number.isFinite(lead) &&
      (samples === options.samples || timedCombo)
      ? Math.max(lead + future, verified) + bias
      : lead + bias + future;
  });
  const order = values.map((_, i) => i).sort((a, b) => values[b] - values[a]);
  const [first, second] = order;
  const gap = values[first] - values[second];
  // ReplyStart records the greedy continuation. It is not the board
  // reached after an alternate paid skill, so a reply to that board
  // cannot be subtracted from a better combo on either side.
  const usedCombo = (i: number) => {
    const row = candidates[i];
    const gain = row.projectedGain;
    const future =
      gain && candidates.some((r) => r.action === gain.against)
        ? gain.points
        : 0;
    return (
      row.comboLead !== undefined &&
      row.comboLead > totals[i] / samples + future
    );
  };
  // Compare only completed pairs. The main score includes banked and
  // region points. The next deployment is uncertain, and replacing a
  // facility is worth at most one extra point in this short forecast.
  let initialCost: number | undefined;
  const horizonLead = (s: GameState, me: string) => {
    const lead = evaluate(s, me) - nextRoundExposure(s, me) / 2;
    if (
      development ||
      view.decision ||
      !candidates.some((c) => c.action.id === "build")
    )
      return lead;
    initialCost ??= facilityReserve(state, me).replacement;
    const reserve = facilityReserve(s, me);
    return lead + Math.max(-1, Math.min(1, reserve.replacement - initialCost));
  };
  const response =
    !contest &&
    replies &&
    replies.length &&
    samples === options.samples &&
    gap <= 4 &&
    !usedCombo(first) &&
    !usedCombo(second) &&
    performance.now() < deadline
      ? afterResponse(
          replies,
          [first, second],
          view,
          choose,
          horizon ? horizonLead : evaluate,
          deadline,
          openingReply && pursuit,
        )
      : undefined;
  const counter =
    contest && replies && samples === options.samples && unit > 0 && !combo
      ? openingCounter(
          replies,
          candidates,
          order,
          view,
          choose,
          evaluate,
          deadline,
          prior / unit,
        )
      : undefined;
  const selected =
    counter ?? (response && response.advantage > gap ? second : first);
  const changed = selected !== first;
  const finish: FinishStats | undefined =
    terminal && samples === options.samples
      ? { passes: 0, lines: 0, changed: false }
      : undefined;
  const finalPick = finish
    ? finishChoice(
        endings,
        view,
        [
          candidates[selected],
          ...order.filter((i) => i !== selected).map((i) => candidates[i]),
        ],
        style,
        choose,
        deadline,
        finish,
        continuations,
      )
    : undefined;
  report?.({
    ...(finish ? { finish } : {}),
    candidates: candidates.length,
    samples,
    target: options.samples,
    elapsedMs: Math.round(performance.now() - (deadline - options.budgetMs)),
    responseTried: counter !== undefined || !!response,
    responseSamples: counter !== undefined ? 2 : (response?.samples ?? 0),
    responseChanged: changed,
  });
  return finalPick ?? candidates[selected].action;
}
