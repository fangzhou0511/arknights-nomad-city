import { influenceTargets } from "./engine.ts";
import { teamsOf } from "./fan/script.ts";
import { estimateEffects } from "./bot-facilities.ts";
import { resourceValues } from "./bot-resources.ts";
import { effectRollout } from "./bot-effect-rollout.ts";
import { compareNativeAbilities } from "./bot-native-ability.ts";
import { mainOpportunity } from "./bot-opportunity.ts";
import { isSkillCandidate, skillEffects } from "./bot-skill-effects.ts";
import { facilityEffects } from "./fan/index.ts";
import type { BotWeights } from "./bot-weights.ts";
import type {
  GameState,
  LegalAction,
  PlayerView,
  Resource,
  Wallet,
} from "./types.ts";

type Estimate = ReturnType<typeof estimateEffects>;
type Ranked = { action: LegalAction; score: number; index: number };

/** The base strategy compares roles, main actions and free skills on
 * different scales. A free loss must not beat the -100 end-turn fallback. */
function skillScore(action: LegalAction, kind: string, net: number) {
  if (action.command.type === "ability") {
    if (net < 0) return -110;
    return action.group === "main" ? Math.min(72, 32 + net) : net;
  }
  if (action.command.type === "role")
    return net < 0 ? -110 : 55 + Math.min(36, net);
  if (
    ["select-role", "operative-draw", "operative-retire", "trim"].includes(kind)
  ) {
    const worth = net / 2;
    return kind === "trim" || kind === "operative-retire" ? -worth : worth;
  }
  return net;
}

/** Cache per action: two cells or payment methods can satisfy different
 * conditions even for the same printed card. */
export function adaptiveEffects(
  view: PlayerView,
  state: GameState | undefined,
  w: BotWeights,
  value: Wallet,
  site: (view: PlayerView, id: string) => number,
) {
  const kind = view.decision?.kind ?? "";
  const cache = new Map<LegalAction, Estimate>();
  const abilities = new Map<LegalAction, { net: number; initial: number }>();
  let prices: ReturnType<typeof resourceValues> | undefined;
  const targets = { ...view.buildTargets };
  function entry(action: LegalAction): Estimate {
    if (cache.has(action)) return cache.get(action);
    const steps = skillEffects(view, action);
    if (!steps) return;
    if (state && state.revision === view.revision) {
      for (const step of steps)
        if (step.kind === "remove" || step.kind === "place")
          targets[step.kind] ??= influenceTargets(state, view.me, step.kind);
    }
    const result = estimateEffects(
      { ...view, buildTargets: targets },
      w,
      value,
      site,
      steps,
    );
    cache.set(action, result);
    return result;
  }
  function skill(action: LegalAction) {
    if (kind === "build") return;
    const effect = entry(action);
    if (!effect) return;
    prices ??= resourceValues(view, value);
    let net = effect.score;
    for (const r of Object.keys(effect.reward) as Resource[])
      net += prices.price(r, effect.reward[r]!);
    if (!Number.isFinite(net)) return;
    const initial = skillScore(action, kind, net);
    if (!kind && action.command.type === "ability")
      abilities.set(action, { net, initial });
    return initial;
  }
  function opportunity(base: number[]) {
    if (!abilities.size || !prices) return;
    let alternative: ReturnType<typeof mainOpportunity> | undefined;
    for (const [i, action] of view.actions.entries()) {
      const known = abilities.get(action);
      if (!known) continue;
      // Future rewards are added by the caller, in the same units as net.
      const net = known.net + (base[i] - known.initial);
      if (action.group !== "main") {
        // An unaffordable payment or a round trip can leave an otherwise
        // repeatable free action with no change at all.
        base[i] = net <= 0 ? -110 : net;
        continue;
      }
      alternative ??= mainOpportunity(
        view,
        state,
        base,
        w,
        value,
        prices.price,
      );
      if (!alternative) continue;
      base[i] =
        net <= 0
          ? -110
          : Math.min(72, alternative.rank + net - alternative.worth);
    }
  }
  return { entry, skill, opportunity };
}

/** Compare complete sibling effects only. A failed or interrupted trial
 * cannot promote the remaining branch. No recursive trials in choose(). */
export function compareScripts(
  state: GameState,
  view: PlayerView,
  ranked: Ranked[],
  choose: (follow: PlayerView) => LegalAction | null,
) {
  if (ranked.length < 2 || state.parallel || state.companyDecks) return;
  const kind = view.decision?.kind ?? "";
  const trial = (row: Ranked) => effectRollout(state, view, row.action, choose);
  const candidate = (row: Ranked) => isSkillCandidate(view, row.action);
  const candidates = ranked.filter(candidate);
  const scripted =
    !!kind &&
    state.decision?.playerId === view.me &&
    !state.decision.private &&
    (state.decision.options.some((option) =>
      option.steps.some((step) => step.kind.startsWith("fan:")),
    ) ||
      (!!teamsOf(view) &&
        ranked.every(({ action }) =>
          view.players.some((p) => p.id === action.command.optionId),
        )));
  if (!candidates.length && !scripted) return;
  if (kind === "build") {
    // The best legal cell for each card carries its own layout/price prior.
    const seen = new Set<string>();
    const group: Ranked[] = [];
    for (const row of ranked) {
      const id = row.action.command.optionId?.split("@")[0];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      group.push(row);
    }
    if (
      group.length < 2 ||
      group.length > 6 ||
      !group.some(
        (r) =>
          candidate(r) &&
          !facilityEffects(r.action.command.optionId!.split("@")[0]) &&
          !skillEffects(view, r.action),
      )
    )
      return;
    const gains = group.map(trial);
    if (gains.some((n) => n === undefined)) return;
    const offsets = new Map<string, number>();
    group.forEach((r, i) =>
      offsets.set(
        r.action.command.optionId!.split("@")[0],
        0.65 * (7 * (gains[i]! - gains[0]!) - (r.score - group[0].score)),
      ),
    );
    for (const row of ranked)
      row.score +=
        offsets.get(row.action.command.optionId?.split("@")[0] ?? "") ?? 0;
  } else if (kind) {
    if (
      ranked.length > 6 ||
      !scripted ||
      kind === "o:dilemma" ||
      kind === "select-role"
    )
      return;
    const gains = ranked.map(trial);
    if (gains.some((n) => n === undefined)) return;
    ranked.forEach((r, i) => {
      r.score += 7 * (gains[i]! - gains[0]!);
    });
  } else {
    const native = compareNativeAbilities(state, view, ranked, choose);
    const group = candidates.filter(
      (r) =>
        !native.has(r.action) &&
        r.score > -50 &&
        (r.action.command.type === "role" ||
          r.action.command.type === "ability") &&
        !skillEffects(view, r.action),
    );
    const gains = group.length <= 5 ? group.map(trial) : [];
    if (gains.length && !gains.some((n) => n === undefined))
      group.forEach((r, i) => {
        const net = gains[i]!;
        // A continuing skill can be valuable without an immediate payment.
        if (net > 0)
          r.score = 0.5 * r.score + 0.5 * skillScore(r.action, kind, net * 7);
      });
  }
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
}
