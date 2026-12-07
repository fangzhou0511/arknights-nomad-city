import { applyCommand, projectView, scoreGame } from "./engine.ts";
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
   * Time budget in milliseconds. After it runs out no new copy is started,
   * so a busy server is not held up by one bot.
   */
  budgetMs: number;
};
export const DEFAULT_LOOKAHEAD: LookaheadOptions = {
  width: 4,
  samples: 3,
  maxSteps: 40,
  budgetMs: 120,
};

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
  const pool = shuffle(
    [
      ...others.flatMap((p) => p.hand),
      ...others.flatMap((p) => (p.selected && !p.revealed ? [p.selected] : [])),
      ...s.operativeDeck,
    ],
    random,
  );
  for (const p of others) {
    p.hand = pool.splice(0, p.hand.length);
    if (p.selected && !p.revealed) p.selected = pool.shift()!;
  }
  s.operativeDeck = pool;
  shuffle(s.facilityDeck, random);
  shuffle(s.enterpriseDeck, random);
  for (const deck of Object.values(s.eventDecks)) shuffle(deck, random);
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
): LegalAction | null {
  const candidates = ranked
    .filter((r) => r.score > -50)
    .slice(0, options.width);
  if (candidates.length < 2) return ranked[0]?.action ?? null;
  const random = xorshift(seed);
  const totals = candidates.map(() => 0);
  const started = Date.now();
  let samples = 0;
  for (let d = 0; d < options.samples; d++) {
    if (d > 0 && Date.now() - started > options.budgetMs) break;
    samples++;
    const world = determinize(state, view.me, random);
    candidates.forEach((candidate, i) => {
      let s: GameState;
      try {
        s = applyCommand(world, view.me, candidate.action.command);
      } catch {
        totals[i] = -Infinity;
        return;
      }
      for (let step = 0; step < options.maxSteps; step++) {
        if (s.phase === "finished") break;
        const next = projectView(s, view.me);
        if (!next.actions.length || next.round !== view.round) break;
        const action = choose(next, style);
        if (!action) break;
        try {
          s = applyCommand(s, view.me, action.command);
        } catch {
          break;
        }
      }
      totals[i] += evaluate(s, view.me);
    });
  }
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
