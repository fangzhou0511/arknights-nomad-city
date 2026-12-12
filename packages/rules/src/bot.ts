// 人机人格的设计原意写在 bot-personas.ts 开头的「人机四种人设」，
// 改任何人格相关的倾向或权重前先读那里。
import { FACILITY_BY_ID, PATTERN_BY_ID, ROLE_BY_ID } from "./data.ts";
import type {
  Command,
  GameState,
  LegalAction,
  PlayerView,
  Resource,
} from "./types.ts";
import { canLookAhead, DEFAULT_LOOKAHEAD, lookahead } from "./bot-lookahead.ts";
import { expectedFind } from "./bot-map.ts";
import { explainChoice } from "./bot-teach.ts";
import {
  blocksLayout,
  drawPatternPlan,
  layoutFit,
  layoutOverlap,
  patternProgress,
  reservedLayout,
  specialGains,
  specialYield,
  paulScore,
  placeableMarkers,
  type PatternPlan,
} from "./bot-patterns.ts";
import {
  planBonus,
  planBudget,
  planCurves,
  regionGain,
  reviewPlanState,
  startPlan,
  type PlanState,
} from "./bot-plans.ts";

function addCurves(a: PersonaCurves, b: PersonaCurves): PersonaCurves {
  const sum: PersonaCurves = { ...a };
  for (const [key, value] of Object.entries(b) as [
    keyof PersonaCurves,
    number,
  ][])
    sum[key] = (sum[key] ?? 0) + value;
  return sum;
}
import { rhineGain, scoreChoice } from "./bot-choices.ts";
import {
  flipTargets,
  REMOVAL_COMPANIES,
  REMOVAL_ROLES,
  removalNeed,
  removalSwing,
} from "./bot-crowd.ts";
import {
  DEFAULT_WEIGHTS,
  PERSONA_WEIGHTS,
  type BotWeights,
} from "./bot-weights.ts";
import {
  budgetScale,
  flavorBonus,
  humanSlip,
  observe,
  // openingRemark: muted with the other public remarks, see planBotTurn.
  startFlavor,
  type FlavorState,
} from "./bot-flavor.ts";
import { enterpriseScore } from "./bot-enterprise.ts";
import {
  DEFAULT_BOT_PROFILE,
  personaBonus,
  personaCurves,
  type PersonaCurves,
  reviewPlan,
  startMemory,
  type BotDifficulty,
  type BotMemory,
  type BotPersona,
  type BotProfile,
  type BotSwitch,
} from "./bot-personas.ts";

/**
 * How a bot plays: its persona, whether it uses the measured Oripathy tables,
 * and optionally its own weights (self-play tuning passes candidates here).
 */
export type BotStyle = {
  persona: BotPersona;
  insight: boolean;
  weights?: BotWeights;
  /** Quirk and grudges of a seat played through planBotTurn. */
  flavor?: FlavorState;
  /** Shifts of the main-action curves' turning points for a persona. */
  curves?: PersonaCurves;
  /** Secret strategic plan steering map targets (see bot-plans.ts). */
  plan?: PlanState | null;
  /** Beginner tier: avoid taking other players' influence where possible. */
  gentle?: boolean;
  /**
   * This seat's own taste in roles and enterprises: a fixed random lean per
   * card (seeded, so a restored room repeats it) and a fatigue per earlier
   * use of the same role, so bots rotate their hands instead of replaying
   * one measured favourite.
   */
  taste?: { seed: string; amplitude: number; used: Record<string, number> };
  /** How tightly this seat holds each resource (1 = as weighted). */
  budget?: Partial<Record<Resource, number>>;
  /** Level II pattern this seat saves panel cells for (see bot-patterns.ts). */
  patternPlan?: PatternPlan;
  /** How strongly the persona's leanings count (1 = in full). */
  personaScale?: number;
  /** The seat's tier, for choices scored differently by tier. */
  difficulty?: BotDifficulty;
};
const STANDARD: BotStyle = { persona: "balanced", insight: true };
const PERSONA_WINDOW = 6;
const MAP_TARGET_KINDS = ["city", "starting-city", "initial-node"];

/**
 * Taste applies to the choices that shape a seat's game for the long run:
 * which roles to keep when trimming, which operatives to recruit or retire,
 * which entrepreneur and enterprise to draft. Measured on the same seeds, this costs nothing
 * (balanced seat 0.484/0.512 base, 0.486/0.511 Oripathy). Leaning on the
 * round-by-round role choice itself cost 0.15–0.2, since when a role is
 * played matters a great deal, so that choice only feels fatigue: each
 * earlier use of the same role lowers it, which rotates the hand.
 */
const TASTE_KINDS = [
  "o:entrepreneur-draft",
  "operative-draw",
  "company-draft",
  "trim",
  "operative-retire",
];
/** Fatigue per earlier use of a role; halved with Oripathy, where it cost 0.05. */
const FATIGUE = { base: 3, oripathy: 1.5 };

/** Lean of this seat towards a card, minus fatigue from reusing a role. */
function tasteBonus(
  taste: BotStyle["taste"],
  view: PlayerView,
  action: LegalAction,
  kind: string,
) {
  if (!taste) return 0;
  const id = action.command.optionId ?? action.id;
  if (kind === "select-role")
    return (
      -(view.oripathy ? FATIGUE.oripathy : FATIGUE.base) * (taste.used[id] ?? 0)
    );
  if (!TASTE_KINDS.includes(kind)) return 0;
  const text = `${taste.seed}:${view.me}:taste:${id}`;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const lean = ((h >>> 0) / 4294967296) * 2 - 1;
  // Trimming and retiring give a card up, so a liked card is kept.
  return (
    (kind === "trim" || kind === "operative-retire" ? -lean : lean) *
    taste.amplitude
  );
}

/** Whether a choice removes, replaces or takes another player's influence. */
function takesOpponent(view: PlayerView, action: LegalAction, kind: string) {
  if (
    !["remove", "replace", "opponent", "forced-loss", "forced-take"].includes(
      kind,
    ) ||
    !action.target
  )
    return false;
  const id = action.command.optionId ?? action.id;
  const owner = view.sites[action.target]?.slots[Number(id.split(":").at(-1))];
  return !!owner && owner !== view.me;
}
/** Main actions are ranked on a coarser scale, so a persona may reach further. */
const MAIN_WINDOW = 10;

const resourceNames: Record<string, Resource> = {
  源岩: "rock",
  源石: "ore",
  异铁: "iron",
  金券: "cash",
  至纯源石: "prime",
  分: "score",
};
const lookup = (w: BotWeights, key: string): number | undefined =>
  (w as Record<string, number>)[key];
const valueOf = (
  w: BotWeights,
  budget: Partial<Record<Resource, number>> = {},
): Record<Resource, number> => ({
  rock: w.res_rock * (budget.rock ?? 1),
  ore: w.res_ore * (budget.ore ?? 1),
  iron: w.res_iron * (budget.iron ?? 1),
  cash: w.res_cash * (budget.cash ?? 1),
  prime: w.res_prime * (budget.prime ?? 1),
  score: w.res_score,
});

function income(text: string, value: Record<Resource, number>) {
  let result = 0;
  for (const m of text.matchAll(
    /(获得|支付|失去)?\s*(\d+) (至纯源石|源岩|源石|异铁|金券|分)/g,
  ))
    result +=
      Number(m[2]) *
      value[resourceNames[m[3]]] *
      (["支付", "失去"].includes(m[1]) ? -1 : 1);
  return result;
}
function siteValue(
  view: PlayerView,
  target: string | undefined,
  w: BotWeights,
  value: Record<Resource, number>,
  /** Influence the move adds to the region (a parked city counts as two). */
  extra = 1,
) {
  if (!target) return 0;
  const site = view.sites[target];
  const region = [...view.board.nodes, ...view.board.roads].find(
    (s) => s.id === target,
  )?.region;
  const me = view.players.find((p) => p.id === view.me)!;
  const counts = view.players.map((p) =>
    [...view.board.nodes, ...view.board.roads]
      .filter((s) => s.region === region)
      .reduce(
        (n, s) =>
          n +
          view.sites[s.id].slots.filter((id) => id === p.id).length +
          (p.city === s.id ? 2 : 0),
        0,
      ),
  );
  const mine = counts[me.seat];
  const strongest = Math.max(...counts.filter((_, i) => i !== me.seat));
  const control =
    mine <= strongest && mine + 1 >= strongest
      ? w.site_contest
      : mine > strongest + 1
        ? w.site_ahead
        : w.site_behind;
  return (
    control +
    w.site_region_gain * regionGain(view, region, extra) +
    (site?.resource ? site.amount * value[site.resource] : 0) -
    (site?.slots.includes(view.me) ? w.site_own : 0)
  );
}

/** Legal actions ranked best first by a deterministic heuristic over this seat's view. */
export function rankBotActions(
  view: PlayerView,
  style: BotStyle = STANDARD,
): { action: LegalAction; index: number; score: number }[] {
  // Bots always use their moves: giving one up has no score to compare with.
  if (view.decision?.kind === "shift-from")
    view = {
      ...view,
      actions: view.actions.filter((a) => a.command.optionId !== "skip"),
    };
  const me = view.players.find((p) => p.id === view.me)!;
  const kind = view.decision?.kind;
  const options = view.decision?.options ?? [];
  const w = style.weights
    ? { ...DEFAULT_WEIGHTS, ...style.weights }
    : DEFAULT_WEIGHTS;
  const value = valueOf(w, style.budget);
  const curve = style.curves ?? {};
  const plan = style.patternPlan;
  const layout = plan
    ? reservedLayout(view, plan.target, style.taste?.seed ?? "")
    : undefined;
  /**
   * Response curve from low to high as x crosses zero. Far from the turning
   * point it returns the exact end value, so equal ranks still tie.
   */
  const blend = (low: number, high: number, x: number) => {
    const t = x * w.main_curve;
    if (t >= 20) return high;
    if (t <= -20) return low;
    return low + (high - low) / (1 + Math.exp(-t));
  };
  const baseScore = (action: LegalAction, id: string) => {
    const option = options.find((o) => o.id === id);
    const paul = paulScore(view, action, kind ?? "", id);
    if (paul !== undefined) return paul;
    // The company seat reads what each enterprise effect actually pays.
    if (style.persona === "company" && view.expansion) {
      const worth = enterpriseScore(view, kind ?? "", id, action.label, value);
      if (worth !== undefined) return worth;
    }
    const special = style.insight
      ? scoreChoice({
          view,
          action,
          kind: kind ?? "",
          id,
          value,
          siteValue: (target) => siteValue(view, target, w, value),
          difficulty: style.difficulty,
        })
      : undefined;
    if (special !== undefined) return special;
    if (kind === "harvest") {
      if (id === "done") return 0;
      if (
        id.startsWith("unselect:") ||
        id.startsWith("route:") ||
        id === "reset"
      )
        return -1000;
      const done = options.find((o) => o.id === "done");
      const previousCost =
        done?.preview?.tolls?.reduce((n, t) => n + t.amount, 0) ?? 0;
      const cost = Number(/总路费 (\d+)/.exec(action.label)?.[1] ?? 0);
      const site = view.sites[action.target!];
      return site?.resource
        ? site.amount * value[site.resource] -
            (cost - previousCost) * value.cash
        : w.harvest_empty;
    }
    if (
      [
        "sell",
        "security",
        "recall",
        "conditional",
        "rhine-structural-downgrade",
      ].includes(kind ?? "") &&
      ["done", "skip", "no"].includes(id)
    )
      return 1;
    if (
      ["select-role", "trim", "operative-draw", "operative-retire"].includes(
        kind ?? "",
      )
    ) {
      const role = ROLE_BY_ID[id];
      const worth = role
        ? (lookup(w, `role_${id}`) ?? w.role_other) +
          (view.expansion && ["mlynar", "mountain"].includes(id)
            ? w.role_expansion
            : 0) +
          (id in REMOVAL_ROLES ? w.removal_role * removalNeed(view) : 0)
        : 0;
      return ["trim", "operative-retire"].includes(kind!) ? -worth : worth;
    }
    if (kind === "place" || kind === "shift-to")
      return siteValue(view, action.target, w, value);
    if (kind === "shift-from")
      return -siteValue(view, action.target, w, value, 0);
    if (kind === "city" || kind === "explore" || kind === "starting-city")
      return (
        siteValue(view, action.target, w, value, kind === "explore" ? 1 : 2) +
        (!view.sites[action.target!]?.resource
          ? w.site_unexplored +
            w.explore_outlook *
              (expectedFind(
                view,
                view.board.nodes.find((n) => n.id === action.target)?.tier ??
                  "green",
                value,
              ) -
                1.5)
          : 0) -
        Number(/路费 (\d+)/.exec(action.label)?.[1] ?? 0) * value.cash
      );
    if (kind === "build") {
      const card = FACILITY_BY_ID[id.split("@")[0]];
      const cell = Number(id.split(":")[1]);
      const builtNeighbors = Object.keys(me.built).filter(
        (c) =>
          Math.abs(Number(c) - cell) === 3 ||
          (Math.abs(Number(c) - cell) === 1 &&
            Math.floor(Number(c) / 3) === Math.floor(cell / 3)),
      ).length;
      const cost = [
        ...action.label.matchAll(/(\d+) (源岩|源石|异铁|金券|至纯源石)/g),
      ].reduce((n, m) => n + Number(m[1]) * value[resourceNames[m[2]]], 0);
      return card
        ? card.points * w.build_points +
            (card.effect === "none" ? 0 : w.build_effect) +
            builtNeighbors * w.build_neighbour +
            (w.build_pattern
              ? w.build_pattern * patternProgress(view, card.id, cell)
              : 0) +
            (layout
              ? w.build_target *
                Math.min(
                  view.round >= plan!.fillFrom ? Infinity : 0,
                  layoutFit(layout, plan!.target, card.id, cell),
                )
              : 0) -
            cost
        : 0;
    }
    if (kind === "pattern")
      return (
        (PATTERN_BY_ID[option?.preview?.patternId ?? ""]?.score ?? 1) -
        (layout
          ? 5 *
            layoutOverlap(
              layout,
              [...action.label.matchAll(/\d+/g)].map((m) =>
                String(Number(m[0]) - 1),
              ),
            )
          : 0)
      );
    if (
      [
        "enterprise",
        "upgrade",
        "upgrade-trigger",
        "trigger",
        "trigger-all-company",
      ].includes(kind ?? "")
    ) {
      const company = id.split(":")[0];
      return (
        (me.enterprise[company] ?? 0) * w.ent_level +
        (lookup(w, `ent_${company}`) ?? w.ent_other) +
        (company === "rhine"
          ? (kind === "trigger" || kind === "trigger-all-company"
              ? 0
              : rhineGain(view, "upgrade", value)) +
            (kind === "upgrade" || kind === "enterprise"
              ? 0
              : rhineGain(view, "trigger", value))
          : 0) +
        (REMOVAL_COMPANIES.includes(company)
          ? w.removal_company * removalNeed(view)
          : 0)
      );
    }
    if (kind === "toll")
      return id === view.me
        ? w.toll_self
        : -(view.players.find((p) => p.id === id)?.wallet.score ?? 0);
    if (
      kind === "event" ||
      kind === "allocate" ||
      kind === "rhine-defense" ||
      kind === "commercial"
    )
      return income(action.label, value);
    if (
      ["remove", "replace", "opponent", "forced-loss", "forced-take"].includes(
        kind ?? "",
      )
    ) {
      const owner = action.target
        ? view.sites[action.target]?.slots[Number(id.split(":").at(-1))]
        : null;
      return (
        (owner && owner !== view.me ? w.remove_opponent : w.remove_own) +
        income(action.label, value) +
        (w.remove_swing
          ? w.remove_swing *
            removalSwing(
              view,
              action.target,
              Number(id.split(":").at(-1)),
              kind === "replace",
            )
          : 0)
      );
    }
    if (action.command.type === "declare")
      return layout &&
        action.command.patternId !== plan!.target &&
        view.round >= plan!.holdFrom &&
        view.round < 7 &&
        blocksLayout(view, action.command.patternId!, layout)
        ? w.declare_hold
        : w.main_declare +
            (PATTERN_BY_ID[action.command.patternId!]?.score ?? 0);
    if (action.command.type === "role") {
      const mode = action.command.mode ?? "";
      const side = me.selected ? REMOVAL_ROLES[me.selected] : undefined;
      return (
        (mode === "strategy"
          ? w.role_strategy
          : mode === "strategy-tactic"
            ? w.role_both
            : w.role_tactic) +
        (side && !mode.startsWith("flow") && mode.includes(side)
          ? w.removal_use * Math.min(2, flipTargets(view))
          : 0)
      );
    }
    if (action.command.type === "main") {
      const ranks: Record<string, number> = {
        build:
          w.main_build +
          blend(
            w.main_build_full,
            w.main_build_room,
            8.5 - Object.keys(me.built).length,
          ),
        explore:
          blend(
            w.main_explore_late,
            w.main_explore_early,
            w.main_explore_until + (curve.explore ?? 0) + 0.5 - view.round,
          ) + (curve.exploreRank ?? 0),
        deploy:
          blend(
            w.main_deploy_few,
            w.main_deploy_many,
            placeableMarkers(me) -
              (w.main_deploy_markers + (curve.deploy ?? 0)) -
              0.5,
          ) + (view.round > 3 ? (curve.deployRank ?? 0) : 0),
        city:
          blend(
            w.main_city_poor,
            w.main_city_rich,
            me.wallet.ore - (w.main_city_ore + (curve.city ?? 0)) + 0.5,
          ) + (curve.cityRank ?? 0),
        shift: w.main_shift + (curve.shift ?? 0),
      };
      return ranks[action.command.action!] ?? 0;
    }
    if (action.command.type === "special") {
      const yieldShare = specialYield(view, action.command.patternId!);
      if (!yieldShare) return 0;
      const gains = specialGains(view, action.command.patternId!);
      return (
        w.main_special * yieldShare +
        w.special_extra * gains.extra +
        w.special_move * gains.moves -
        w.special_cost *
          Object.entries(gains.cost).reduce(
            (n, [r, amount]) => n + amount * value[r as Resource],
            0,
          ) -
        (gains.blocksRole ? w.special_role_block : 0)
      );
    }
    if (action.command.type === "end") return -100;
    if (["done", "skip", "no", "cancel"].includes(id)) return 0;
    return income(action.label, value);
  };
  const base = view.actions.map((action) =>
    baseScore(action, action.command.optionId ?? action.id),
  );
  const top = base.indexOf(Math.max(...base));
  const best = base[top];
  const bestType = view.actions[top]?.command.type;
  // A persona only chooses among actions of the same kind that are close to
  // the best; it never turns a clearly worse action, or a main action over a
  // special action, declaration or role, into the pick.
  return view.actions
    .map((action, index) => ({
      action,
      index,
      score:
        base[index] +
        (style.gentle && takesOpponent(view, action, kind ?? "") ? -20 : 0) +
        // Where the city goes is the plan's call, so that bonus is not limited.
        (MAP_TARGET_KINDS.includes(kind ?? "")
          ? planBonus(style.plan ?? undefined, view, action, kind ?? "")
          : 0) +
        (base[index] >=
          best - (bestType === "main" ? MAIN_WINDOW : PERSONA_WINDOW) &&
        action.command.type === bestType
          ? personaBonus(
              style.persona,
              view,
              action,
              kind ?? "",
              action.command.optionId ?? action.id,
              best - base[index],
            ) *
              (style.personaScale ?? 1) +
            flavorBonus(
              style.flavor,
              view,
              action,
              kind ?? "",
              action.command.optionId ?? action.id,
            ) +
            (MAP_TARGET_KINDS.includes(kind ?? "")
              ? 0
              : planBonus(style.plan ?? undefined, view, action, kind ?? "")) +
            // Taste only tips choices that are close; measured unlimited it
            // made base-game seats play roles at the wrong time (0.49 → 0.69).
            tasteBonus(style.taste, view, action, kind ?? "")
          : 0),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

/** A deterministic heuristic that reads only this seat's normal player view. */
export function chooseBotAction(
  view: PlayerView,
  style: BotStyle = STANDARD,
): LegalAction | null {
  return rankBotActions(view, style)[0]?.action ?? null;
}

export function chooseBotCommand(view: PlayerView): Command | null {
  return chooseBotAction(view)?.command ?? null;
}

/**
 * How much of the heuristic's own ranking the search keeps. With Oripathy
 * the many card effects make the scored outcome the better guide; in the
 * base game the heuristic (with its region-gain sense) is already sound and
 * the search should only overrule it on a clear difference. Personas keep
 * more of their preference so hard seats do not all play alike. Measured
 * with the balanced seat against the standard bot (162 games each): base
 * 0.15/0.5/1/2 → -4.4/+3.6/+8.0/+10.9; Oripathy 0.15/1 → +33.3/+25.5.
 * Results of this size vary by about ±5 between seed sets.
 */
/**
 * Chances of the two level II pattern routes (see drawPatternPlan) by mode
 * and starting persona; the rest repeat the small patterns. Against standard
 * bots a route seat ranks about 0.79-0.83 in base games (the small patterns'
 * special actions are worth more there) and 0.56-0.60 with Oripathy, where
 * patterns matter less, so the routes stay a minority, likeliest for the
 * builder. Measured over 120 games per route.
 */
const PATTERN_ROUTES: Record<
  "base" | "oripathy",
  Record<BotPersona, { late: number; early: number }>
> = {
  // The aggressive seat has no patience for level II patterns; the builder
  // seeks them out.
  base: {
    balanced: { late: 0.05, early: 0.03 },
    aggressive: { late: 0, early: 0 },
    conservative: { late: 0.05, early: 0.03 },
    company: { late: 0.05, early: 0.03 },
    // 0.15/0.10 left the builder at 0.56 against the standard bot at hard.
    builder: { late: 0.1, early: 0.06 },
  },
  oripathy: {
    balanced: { late: 0.12, early: 0.08 },
    aggressive: { late: 0, early: 0 },
    conservative: { late: 0.12, early: 0.08 },
    company: { late: 0.18, early: 0.12 },
    builder: { late: 0.4, early: 0.25 },
  },
};

function lookaheadPrior(persona: BotPersona, oripathy: boolean) {
  // The conservative seat explores and moves its city more, choices the
  // search judges better than the region sense: 0.5 measured +12.5 against
  // +8.5 for 2 over two seed sets of 162 games. With the expansion it is
  // among the strongest hard seats (rank share .369 against standard bots,
  // 540 games), but 2 there changed nothing (.381, +.012 ± .042 over the same
  // seeds), so the expansion keeps 0.5 too.
  if (!oripathy) return persona === "conservative" ? 0.5 : 2;
  // With Oripathy the search flattened the personas: their main-action mixes
  // differed by 0.173 (mean pairwise L1) without it and 0.102 at a prior of
  // 0.5. At 1 they differ by 0.138 for a small cost (four personas against
  // the standard bot, 120 games each: 0.306 → 0.319); at 2 by 0.168 but 0.365.
  return persona === "balanced" ? 0.15 : 1;
}

type TierTuning = {
  /** Tempers the persona's leanings (1 = as designed). */
  scale?: number;
  /** The tier's chance of a slip (see humanSlip). */
  slip?: number;
  /** Offsets added to the persona's main-action curves. */
  curves?: PersonaCurves;
  /** Hard seats: how much of the ranking the search keeps (see lookaheadPrior). */
  prior?: number;
};
/**
 * Per-tier corrections by mode, for a persona or for `all` of them. Seats
 * below hard play without the lookahead, which keeps a persona's leanings
 * in check, so there some personas drift apart. Hard seats read `scale`
 * and `curves`, which shape the ranking the lookahead starts from, and
 * `prior`, how far the search may overrule that ranking.
 *
 * Rank share against standard bots (0 = always first, 0.5 = even, lower is
 * stronger; 270 games a cell):
 * - Normal, expansion: the company seat ran well ahead of the other personas
 *   (.404); at scale 0.6 it came to .447 and at 0.3 to .483, in with the
 *   rest. Tempering the expansion's balanced slip (.538 → .535 at 0) barely
 *   moved it, so that stays as it is.
 * - Normal, base game: the aggressive seat's deploy lean from round 4
 *   (deployRank) went unchecked without the lookahead: 9.3% of its main
 *   actions were deployments and exploration fell to 16%. Without it: 3.5%
 *   deployments, 21% exploration, .656 → .600 (balanced is about .60).
 *   Dropping its deploy curve as well changed nothing.
 * - Hard, expansion: the balanced seat played like the standard bot (2.9%
 *   deployments against about 10% for the other personas) and was the
 *   weakest hard seat (.490 over 540 games; company and conservative about
 *   .375). The conservative seat's prior of 0.5 with a deploy lean brings it
 *   to .438 (paired −.052 ± .044 over two seed sets); the lean alone gave
 *   −.031 ± .023, the prior alone −.035 ± .063 on one set. It deploys about
 *   9% of its main actions and hardly moves its city.
 */
const TIER_TUNING: Partial<
  Record<
    BotDifficulty,
    Record<
      "base" | "exp" | "ori",
      Partial<Record<BotPersona | "all", TierTuning>>
    >
  >
> = {
  hard: {
    base: {},
    exp: { balanced: { prior: 0.5, curves: { deploy: -1, deployRank: 2 } } },
    ori: {},
  },
  normal: {
    base: { aggressive: { curves: { deployRank: -3 } } },
    exp: { company: { scale: 0.3 } },
    ori: {},
  },
};
function tierTuning(
  difficulty: BotDifficulty,
  persona: BotPersona,
  view: PlayerView,
): TierTuning | undefined {
  const mode = view.oripathy ? "ori" : view.expansion ? "exp" : "base";
  const table = TIER_TUNING[difficulty]?.[mode];
  if (!table?.all && !table?.[persona]) return undefined;
  return { ...table.all, ...table[persona] };
}

/** Taste strength by difficulty: harder seats stay closer to the best pick. */
const TASTE_AMPLITUDE = { beginner: 6, easy: 6, normal: 5, hard: 4 } as const;

/** Counts a chosen role, so the same card tires with each use. */
function noteRole(
  memory: BotMemory,
  view: PlayerView,
  action: LegalAction | undefined,
) {
  if (!action || view.decision?.kind !== "select-role") return;
  const id = action.command.optionId ?? action.id;
  memory.rolesUsed = {
    ...memory.rolesUsed,
    [id]: (memory.rolesUsed?.[id] ?? 0) + 1,
  };
}

function slipRoll(view: PlayerView, seed: string) {
  return (salt: string) => {
    const text = `${seed}:${view.me}:${view.revision}:${view.actions.length}:${salt}`;
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967296;
  };
}

/**
 * One decision for a bot seat with a persona and difficulty. Pass back the
 * returned memory with the next view; it records the plan, stalls, switches,
 * quirk and grudges. `seed` (such as the room id) fixes random personas,
 * quirks and slips, so a restored room repeats the same choice. `remarks`
 * are short public lines for the game log, spoken by this seat. Pass the full
 * game state to let hard seats look ahead; the search redraws every hidden
 * card before using it (see bot-lookahead.ts).
 */
export function planBotTurn(
  view: PlayerView,
  profile: BotProfile = DEFAULT_BOT_PROFILE,
  memory?: BotMemory,
  seed = "",
  state?: GameState,
  /** Weight overrides, used by self-play tuning. */
  weights?: Partial<BotWeights>,
): {
  action: LegalAction | null;
  memory: BotMemory;
  switched?: BotSwitch;
  remarks: string[];
} {
  const deadline = performance.now() + DEFAULT_LOOKAHEAD.budgetMs;
  const start = memory ?? startMemory(view, profile, seed);
  const remarks: string[] = [];
  const beginner = start.difficulty === "beginner";
  const seen = observe(view, start.flavor ?? startFlavor(view, seed));
  // Public remarks are muted for now. In real games a seat spoke only a few
  // times per game (mostly "据点被 X 拆了"), and only as plain rows in the
  // journal, so players hardly ever saw them. The remark text is still
  // produced (observe / reviewPlanState / openingRemark in bot-flavor.ts and
  // bot-plans.ts); to bring the remarks back, restore the three commented
  // lines below in planBotTurn. Grudges, quirks and plan changes still steer
  // choices, and the teaching tier's per-round explanation is unaffected.
  // The teaching tier holds no grudges in public.
  // if (seen.remark && !beginner) remarks.push(seen.remark);
  // A plan is drawn once, from the persona the seat starts with. With
  // entrepreneurs it waits until this seat has one, since some of them keep
  // many markers off the map and favour other plans.
  const waiting =
    start.plan === undefined &&
    !!view.oripathy?.expert &&
    !view.players.find((p) => p.id === view.me)?.oripathy?.entrepreneur;
  const drawn =
    start.plan !== undefined
      ? start.plan
      : beginner
        ? null
        : waiting
          ? undefined
          : (startPlan(view, start.persona, slipRoll(view, seed)("plan")) ??
            null);
  const planned = drawn ? reviewPlanState(view, drawn) : undefined;
  // Muted, see above: if (planned?.remark) remarks.push(planned.remark);
  const next = {
    ...reviewPlan(view, start),
    flavor: seen.state,
    plan: waiting && !beginner ? undefined : (planned?.state ?? null),
  };
  const switched =
    next.switches.length > start.switches.length
      ? next.switches.at(-1)
      : undefined;
  // A chosen persona announces itself, unless it already had to change course.
  // Muted, see above:
  // if (!memory && profile.persona !== "random" && !switched)
  //   remarks.unshift(openingRemark(start.persona));
  const style: BotStyle = {
    persona: next.persona,
    // Easy seats keep the measured Oripathy choices; without them easy fell
    // to the beginner level in Oripathy games (-32.7 against -34.6).
    insight: !beginner,
    gentle: beginner,
    difficulty: next.difficulty,
    taste: {
      seed,
      amplitude: TASTE_AMPLITUDE[next.difficulty],
      used: next.rolesUsed ?? {},
    },
    flavor: seen.state,
    curves: addCurves(
      personaCurves(next.persona, !!view.oripathy),
      planCurves(view, next.plan ?? undefined),
    ),
    plan: next.plan,
    patternPlan: beginner
      ? undefined
      : drawPatternPlan(
          view,
          seed,
          PATTERN_ROUTES[view.oripathy ? "oripathy" : "base"][next.initial],
        ),
    budget: {
      ...budgetScale(next.persona, seen.state.quirk, !!view.expansion),
      ...planBudget(view, next.plan),
    },
    weights: {
      ...DEFAULT_WEIGHTS,
      ...PERSONA_WEIGHTS[next.persona],
      ...weights,
    },
  };
  const tuning = tierTuning(next.difficulty, next.persona, view);
  if (tuning?.scale !== undefined) style.personaScale = tuning.scale;
  if (tuning?.curves)
    style.curves = addCurves(style.curves ?? {}, tuning.curves);
  const ranked = rankBotActions(view, style);
  const roll = slipRoll(view, seed);
  if (next.difficulty === "hard" && state && canLookAhead(state)) {
    const action = lookahead(
      state,
      view,
      ranked,
      style,
      chooseBotAction,
      Math.floor(roll("lookahead") * 4294967295),
      undefined,
      tuning?.prior ?? lookaheadPrior(next.persona, !!view.oripathy),
      deadline,
    );
    noteRole(next, view, action ?? undefined);
    return { action, memory: next, switched, remarks };
  }
  const pick = humanSlip(ranked, next.difficulty, roll, tuning?.slip);
  noteRole(next, view, pick?.action);
  // The teaching tier explains one of its choices each round.
  if (beginner && pick && !next.taught?.includes(view.round)) {
    const line = explainChoice(view, pick.action, view.decision?.kind ?? "");
    if (line) {
      remarks.push(line);
      next.taught = [...(next.taught ?? []), view.round];
    }
  }
  return { action: pick?.action ?? null, memory: next, switched, remarks };
}
