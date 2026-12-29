import { compareScripts } from "./bot-adaptive.ts";
import { compareRepeats } from "./bot-repeat.ts";
import { effectRollout } from "./bot-effect-rollout.ts";
import { defaultValues } from "./bot-enterprise.ts";
import { nativeBonus, nativeTable } from "./bot-native-ability.ts";
import { roundsLeft } from "./bot-pace.ts";
import { applyCommand, scoreGame } from "./engine.ts";
import { expertStep, fanExpert } from "./fan/index.ts";
import { RESOURCES } from "./data.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

type Ranked = { action: LegalAction; score: number; index: number };
const prices = defaultValues();

// Compare the next automatic payout on the *redrawn* copy. A transfer
// can fund our next turn or the rival's. Count only guaranteed wallet
// changes, never further choices, draws or a hypothetical second income.
function income(s: GameState, id: string) {
  const p = s.players.find((v) => v.id === id)!;
  const steps = expertStep(p, "cleanup");
  if (!steps.length) return;
  const result = applyCommand(
    {
      ...s,
      phase: "cleanup",
      queue: [],
      scheduled: [],
      decision: {
        kind: "forecast",
        playerId: id,
        title: "",
        options: [{ id: "go", label: "", steps }],
      },
    },
    id,
    { type: "choose", optionId: "go" },
  );
  if (
    result.decision ||
    result.parallel ||
    result.randomState !== s.randomState ||
    result.round !== s.round ||
    result.phase !== "cleanup" ||
    result.queue.length ||
    result.scheduled.length ||
    result.facilityDeck.length !== s.facilityDeck.length ||
    result.operativeDeck.length !== s.operativeDeck.length ||
    result.enterpriseDeck.length !== s.enterpriseDeck.length
  )
    return;
  const cashflow = s.players.map((v, i) =>
    RESOURCES.reduce(
      (n, r) =>
        n +
        ((result.players[i].wallet[r] - v.wallet[r]) * prices[r]) /
          prices.score,
      0,
    ),
  );
  return (
    cashflow[s.players.indexOf(p)] -
    Math.max(...cashflow.filter((_, i) => s.players[i].id !== id))
  );
}

/** Compare alternatives inside one native prompt, including ordinary
 * payment and placement steps which need no fan dispatcher themselves. */
export function compareNativeChoices(
  state: GameState,
  view: PlayerView,
  ranked: Ranked[],
  choose: (follow: PlayerView) => LegalAction | null,
) {
  const menu = view.decision;
  if (!menu?.kind.startsWith("fan-")) return;
  if (!nativeTable(state) || menu.private || !view.oripathy?.expert)
    return compareScripts(state, view, ranked, choose);
  if (
    state.parallel ||
    state.decision?.playerId !== view.me ||
    state.decision.kind !== menu.kind ||
    ranked.length < 2 ||
    ranked.length > 6 ||
    ranked.length !== view.actions.length
  )
    return;

  // Existing queued events (often the next player's cleanup) are common
  // to all options. Keep the selected option's entire chain, including
  // payments, targets and on-entry effects, up to the next purchase.
  const start = { ...state, queue: [] };
  const closing = roundsLeft(view) <= 1 && view.phase === "cleanup";
  if (compareRepeats(state, view, ranked, choose, prices.score)) return;
  const owner = view.players.find((p) => p.id === view.me);
  const project =
    view.phase === "actions" &&
    roundsLeft(view) > 1 &&
    !!fanExpert(owner?.oripathy?.entrepreneur)?.tableState;
  const incomes: (number | undefined)[] = [];
  const rival = (s: GameState) =>
    Math.max(
      ...scoreGame(s)
        .filter((p) => p.playerId !== view.me)
        .map((p) => p.total),
    );
  const refine = (before: GameState, after: GameState, net: number) => {
    const bonus = nativeBonus(before, after, view.me);
    if (bonus === undefined) return;
    const own = (s: GameState) => s.players.find((p) => p.id === view.me)!;
    const markers = (s: GameState) => own(s).oripathy?.markers ?? 0;
    // Before the last cleanup a paid marker may still buy another skill.
    // A wallet-only loss cannot establish that taking it was a mistake.
    if (!closing && markers(after) > markers(before) && net < 0) net = 0;
    if (project) incomes.push(income(after, view.me));
    return net + bonus - (rival(after) - rival(before));
  };
  const gains: number[] = [];
  for (const row of ranked) {
    const gain = effectRollout(start, view, row.action, choose, refine, true);
    if (gain === undefined) return;
    gains.push(gain);
  }
  if (
    incomes.length === gains.length &&
    incomes.every((n) => n !== undefined && Number.isFinite(n))
  ) {
    for (let i = 0; i < gains.length; i++) gains[i] += incomes[i]!;
  }
  if (gains.every((n) => n === gains[0])) return;
  const top = ranked[0].score;
  ranked.forEach((row, i) => {
    const prior = row.score - top;
    // Keep the long-term plan earlier. On the last cleanup a full point
    // takes precedence over the label or the ordering of a repeated menu.
    const bias = closing ? prior / (1 + Math.abs(prior)) : prior;
    row.score = top + bias + prices.score * (gains[i] - gains[0]);
  });
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
}
