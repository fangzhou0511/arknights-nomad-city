import { applyCommand, projectView, scoreGame } from "./engine.ts";
import { ROLE_BY_ID } from "./data.ts";
import { pace } from "./bot-pace.ts";
import { attachedExpert } from "./fan/index.ts";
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
  width: 4,
  samples: 3,
  maxSteps: 40,
  budgetMs: 600,
};

export type SearchStats = {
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
    p.hand = p.hand.map(back).sort().map(draw);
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
  const totals = scoreGame(state);
  const mine = totals.find((t) => t.playerId === me)?.total ?? 0;
  const best = Math.max(
    ...totals.filter((t) => t.playerId !== me).map((t) => t.total),
  );
  return mine - best;
}

/** Lookahead runs only for sequential action-phase choices, not secret parallel ones. */
export function canLookAhead(state: GameState) {
  return state.phase === "actions" && !state.parallel;
}

/**
 * Picks among the heuristic's top actions by rolling each out to the end of
 * this seat's turn on determinized copies. `prior` keeps a little of the
 * heuristic's (and persona's) preference so equal outcomes keep their style.
 */
export function lookahead(
  state: GameState,
  view: PlayerView,
  ranked: { action: LegalAction; score: number }[],
  style: BotStyle,
  choose: (view: PlayerView, style: BotStyle) => LegalAction | null,
  seed: number,
  options: LookaheadOptions = DEFAULT_LOOKAHEAD,
  prior = 0.15,
  deadline = performance.now() + options.budgetMs,
  report?: (stats: SearchStats) => void,
): LegalAction | null {
  const eligible = ranked.filter((r) => r.score > -50);
  const candidates = eligible.slice(0, options.width);
  if (candidates.length < 2) return ranked[0]?.action ?? null;
  // Reserve one comparison for an entrepreneur main action even on a
  // crowded turn with many role combinations and declarations.
  const ability = eligible.find(
    ({ action }) => action.group === "main" && action.id.startsWith("expert:"),
  );
  if (ability && !candidates.includes(ability))
    candidates[candidates.length - 1] = ability;
  const random = xorshift(seed);
  // The real log was already read by observe(). Rollouts only need their own
  // new entries. Avoid copying the entire journal at every simulated step.
  const simulation = { ...state, log: [] };
  const totals = candidates.map(() => 0);
  let samples = 0;
  sampling: for (let d = 0; d < options.samples; d++) {
    if (performance.now() >= deadline) break;
    const world = determinize(simulation, view.me, random);
    const sample: number[] = [];
    for (const [i, candidate] of candidates.entries()) {
      if (performance.now() >= deadline) break sampling;
      let s: GameState;
      try {
        s = applyCommand(world, view.me, candidate.action.command);
      } catch {
        sample[i] = -Infinity;
        continue;
      }
      for (let step = 0; step < options.maxSteps; step++) {
        if (performance.now() >= deadline) break sampling;
        if (s.phase === "finished") break;
        const next = projectView(s, view.me);
        if (!next.actions.length || next.round !== view.round) break;
        if (performance.now() >= deadline) break sampling;
        const action = choose(next, style);
        if (performance.now() >= deadline) break sampling;
        if (!action) break;
        try {
          s = applyCommand(s, view.me, action.command);
        } catch {
          break;
        }
      }
      if (performance.now() >= deadline) break sampling;
      sample[i] = evaluate(s, view.me);
    }
    // Compare equally sampled candidates; a partial pass would reward whichever
    // action happened to be visited first. With no complete pass use the prior.
    samples++;
    sample.forEach((value, i) => {
      totals[i] += value;
    });
  }
  report?.({
    candidates: candidates.length,
    samples,
    target: options.samples,
    elapsedMs: Math.round(performance.now() - (deadline - options.budgetMs)),
  });
  if (!samples) return candidates[0].action;
  const top = candidates[0].score;
  let pick = 0;
  let best = -Infinity;
  totals.forEach((total, i) => {
    const value = total / samples + prior * (candidates[i].score - top);
    if (value > best) {
      best = value;
      pick = i;
    }
  });
  return candidates[pick].action;
}
