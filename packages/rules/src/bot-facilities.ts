import { afterRemoval, removalSwing } from "./bot-crowd.ts";
import { upgradeWorth } from "./bot-enterprise.ts";
import { FACILITY_BY_ID } from "./data.ts";
import { patternProgress } from "./bot-patterns.ts";
import { roundsLeft } from "./bot-pace.ts";
import { teammate } from "./bot-teams.ts";
import { removalThreat } from "./bot-threat.ts";
import { companyLimit, facilityEffects } from "./fan/index.ts";
import type { FacilityEffect } from "./fan/types.ts";
import type { BotWeights } from "./bot-weights.ts";
import type { PlayerView, Resource, Reward, Wallet } from "./types.ts";

type Estimate = { score: number; reward: Reward };
type PlaceValue = (position: PlayerView, site: string) => number;

/** Do not spend the main action on a dead or harmful entry just because
 * the panel has room. Keep the ordinary curve if any other offer can
 * score, completes a pattern or is not fully understood. */
export function buildPriority(
  view: PlayerView,
  w: BotWeights,
  estimate: ReturnType<typeof facilityEstimates>,
) {
  const offers = view.buildTargets?.offers;
  if (!offers?.length) return;
  let best = -Infinity;
  for (const offer of offers) {
    const card = offer.split("@")[0];
    if (FACILITY_BY_ID[card]?.points !== 0) return;
    const entry = estimate(card);
    const cell = Number(offer.split(":").at(-1));
    if (
      !entry ||
      !Number.isInteger(cell) ||
      entry.score > 0 ||
      Object.values(entry.reward).some((n) => n > 0) ||
      patternProgress(view, card, cell) > 0
    )
      return;
    best = Math.max(best, entry.score);
  }
  return best < 0 ? w.main_shift - 1 : w.main_build + w.main_build_full;
}

/** One estimate per card per decision. Cells and payment methods share the
 * entry, but keep their own layout and resource prices. Never run a plugin
 * or inspect a deck while ranking offers. */
export function facilityEstimates(
  view: PlayerView,
  w: BotWeights,
  value: Wallet,
  placeValue: PlaceValue,
) {
  const cache = new Map<string, Estimate | undefined>();
  return (card: string) => {
    if (!cache.has(card)) {
      const effects = facilityEffects(card);
      cache.set(
        card,
        effects?.length
          ? estimateEffects(view, w, value, placeValue, effects)
          : undefined,
      );
    }
    return cache.get(card);
  };
}

/** The same public steps can be the result of a role, skill or building. */
export function estimateEffects(
  view: PlayerView,
  w: BotWeights,
  value: Wallet,
  placeValue: PlaceValue,
  effects: readonly FacilityEffect[],
): Estimate | undefined {
  const me = view.players.find((p) => p.id === view.me)!;
  const reward: Reward = {};
  let score = 0;
  let position = view;
  let moves = 0;
  let mapKind: "remove" | "place" | undefined;
  let upgraded = false;
  // A region taken early can change hands again before scoring. Discount
  // the temporary lead, not the harvest access lost on this turn.
  const retention = 1 / Math.sqrt(Math.max(1, roundsLeft(view)));
  const used = new Set<string>();
  for (const effect of effects) {
    if (effect.kind === "gain") {
      for (const r of Object.keys(effect.reward) as Resource[])
        reward[r] = (reward[r] ?? 0) + effect.reward[r]!;
      continue;
    }
    if (!Number.isSafeInteger(effect.count) || effect.count < 0) return;
    if (!effect.count) continue;
    if (effect.kind === "upgrade") {
      if (upgraded) return;
      upgraded = true;
      score += Math.max(
        0,
        ...view.activeEnterprises.map((company) => {
          const level = me.enterprise[company];
          if (level === undefined) return 0;
          const count = Math.min(
            effect.count,
            companyLimit(company, view.round) - level,
          );
          return count > 0 ? upgradeWorth(view, company, value, count) : 0;
        }),
      );
      continue;
    }
    // Mixed moves can open new slots. Do not pretend the initial legal
    // list remains complete. Bound repeated work inside hard rollouts.
    if (mapKind && mapKind !== effect.kind) return;
    mapKind = effect.kind;
    moves += effect.count;
    const targets = view.buildTargets?.[mapKind];
    if (!targets || moves > 4) return;
    for (let i = 0; i < effect.count; i++) {
      if (mapKind === "place" && used.size >= me.availableMarkers) break;
      let best:
        | { slot: string; site: string; index: number; worth: number }
        | undefined;
      for (const slot of targets) {
        if (used.has(slot)) continue;
        const cut = slot.lastIndexOf(":");
        const site = slot.slice(0, cut);
        const index = Number(slot.slice(cut + 1));
        const owner = position.sites[site].slots[index];
        let worth: number;
        if (effect.kind === "remove") {
          if (effect.who === "self" && owner !== view.me) continue;
          if (effect.who === "opponent" && owner === view.me) continue;
          // Only part of the flat target preference is an actual gain:
          // the marker goes back to its owner. Reprice the region and
          // the lost harvest after EACH hit, including a forced own hit.
          const rival =
            owner && owner !== view.me && !teammate(position, owner);
          const pressure = !owner
            ? 0
            : rival
              ? w.remove_opponent / 2
              : w.remove_own;
          const lead =
            pressure +
            w.remove_swing * removalSwing(position, site, index, false);
          worth =
            (lead > 0 ? retention * lead : lead) +
            removalThreat(position, site, index, false, value);
        } else {
          worth = placeValue(position, site);
        }
        if (!best || worth > best.worth) best = { slot, site, index, worth };
      }
      if (!best) break;
      const { slot, site, index, worth } = best;
      score += worth;
      used.add(slot);
      if (mapKind === "remove") {
        position = afterRemoval(position, site, index);
      } else {
        const at = position.sites[site];
        position = {
          ...position,
          regionStandings: undefined,
          sites: {
            ...position.sites,
            [site]: {
              ...at,
              slots: at.slots.map((owner, i) =>
                i === index ? view.me : owner,
              ),
            },
          },
        };
      }
    }
  }
  return { score, reward };
}
