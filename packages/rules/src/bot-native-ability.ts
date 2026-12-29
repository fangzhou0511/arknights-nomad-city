import { scoreGame } from "./engine.ts";
import { FAN_MODULES, fanExpert } from "./fan/index.ts";
import { effectRollout } from "./bot-effect-rollout.ts";
import { scoringOrder, unusedConversion } from "./bot-native-timing.ts";
import { mainOpportunity } from "./bot-opportunity.ts";
import { defaultValues } from "./bot-enterprise.ts";
import { resourceValues } from "./bot-resources.ts";
import { DEFAULT_WEIGHTS } from "./bot-weights.ts";
import type { GameState, LegalAction, Player, PlayerView } from "./types.ts";

/** Only native scoring hooks may run in a sampled position. */
export function nativeTable(s: GameState) {
  return (
    !s.script &&
    !s.companyDecks &&
    !s.pieceKinds?.length &&
    s.players.every((p) => {
      const who = p.oripathy?.entrepreneur;
      return (
        !who?.startsWith("fan-") ||
        FAN_MODULES.some(
          (m) => m.expert?.id === who && !m.id.startsWith("mod-"),
        )
      );
    })
  );
}

/** The ordinary rollout has already counted wallet, regions and resources.
 * Add only the seat's expert points, on fully resolved, redrawn copies. */
export function nativeBonus(
  before: GameState,
  after: GameState,
  me: string,
): number | undefined {
  if (!nativeTable(before) || !nativeTable(after)) return;
  const points = (s: GameState) =>
    Object.values(
      scoreGame(s).find((p) => p.playerId === me)?.expert ?? {},
    ).reduce((a, b) => a + b, 0);
  return points(after) - points(before);
}

type Ranked = {
  action: LegalAction;
  score: number;
  index: number;
  projectedGain?: { against: LegalAction; points: number; prior: number };
};
const value = defaultValues();

// Paying for an unlock, a persistent card or a new move is not by itself
// evidence of a loss. Keep the previous policy for those incomplete values.
function deferred(p: Player) {
  return JSON.stringify([
    p.persistent,
    p.claims,
    p.hand,
    p.selected,
    p.coveredFlows,
    p.fanDual,
    p.revelation,
    p.built,
    p.city,
    p.instructions,
    p.convertedSpecial,
  ]);
}

/** Compare each native ability against doing nothing or spending the same
 * main action elsewhere. The caller excludes these rows from the general
 * opaque-skill pass even if an individual trial was inconclusive. */
export function compareNativeAbilities(
  state: GameState,
  view: PlayerView,
  ranked: Ranked[],
  choose: (v: PlayerView) => LegalAction | null,
) {
  const handled = new Set<LegalAction>();
  const owner = view.players.find((p) => p.id === view.me);
  const expert = fanExpert(owner?.oripathy?.entrepreneur);
  if (
    !expert ||
    !owner ||
    view.decision ||
    state.decision ||
    state.phase !== "actions" ||
    state.players[state.active]?.id !== view.me ||
    !nativeTable(state)
  )
    return handled;
  let alternative: ReturnType<typeof mainOpportunity>;
  const base: number[] = [];
  for (const r of ranked) base[r.index] = r.score;
  for (const row of ranked) {
    const a = row.action;
    if (
      a.command.type !== "ability" ||
      !a.id.startsWith("expert:") ||
      a.id.startsWith("expert:guest:")
    )
      continue;
    handled.add(a);
    // Keep reservations on repeatable exchanges whose tokens have a later use.
    if (a.group === "free" && row.score <= -50) continue;
    let wait = false;
    let preferred: number | undefined;
    const result = effectRollout(
      state,
      view,
      a,
      choose,
      (before, after, net) => {
        const extra = nativeBonus(before, after, view.me);
        if (extra === undefined) return;
        const p = before.players[before.active],
          q = after.players[after.active];
        const gain = net + extra;
        // A scoring override may divert gains for the rest of the turn. If
        // enabling it spends the last free marker, take other actions first.
        if (
          expert.scoreOverride &&
          !expert.scoreOverride(p, before.round, before) &&
          expert.scoreOverride(q, after.round, after)
        ) {
          wait =
            owner.availableMarkers === 1 &&
            a.group !== "main" &&
            view.actions.some((v) => v.group === "main");
          if (!wait && a.group === "quick") {
            const order = scoringOrder(before, after, a, ranked, choose);
            if (order) {
              wait = order.delta < 0;
              if (order.delta > 0) {
                preferred = order.priority + order.delta * value.score;
                if (order.future !== 0)
                  row.projectedGain = {
                    against: order.against,
                    points: order.future,
                    prior: order.priority,
                  };
              }
              return gain;
            }
          }
          if (!wait && gain <= 0) return;
          return gain;
        }
        if (gain <= 0) {
          if (a.group === "quick" && unusedConversion(before, after)) {
            wait = true;
            return gain;
          }
          const advanced = Object.entries(q.enterprise).some(
            ([id, n]) => n > (p.enterprise[id] ?? 0),
          );
          if (
            advanced ||
            deferred(p) !== deferred(q) ||
            JSON.stringify(before.sites) !== JSON.stringify(after.sites)
          )
            return;
        }
        return gain;
      },
    );
    if (result === undefined) continue;
    if (preferred !== undefined) {
      row.score = preferred;
      continue;
    }
    if (wait || result <= 0) {
      if (
        a.group !== "main" ||
        ranked.some((other) => other.action.command.type === "main")
      )
        row.score = -110;
      continue;
    }
    const net = result * value.score;
    if (a.group !== "main") {
      row.score = net;
      continue;
    }
    alternative ??= mainOpportunity(
      view,
      state,
      base,
      DEFAULT_WEIGHTS,
      value,
      resourceValues(view, value).price,
    );
    row.score = Math.min(
      72,
      (alternative ? alternative.rank - alternative.worth : 32) + net,
    );
  }
  return handled;
}
