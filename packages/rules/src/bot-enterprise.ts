import { ENTERPRISE_TEXT } from "./data.ts";
import { companyLimit, fanRoleLasting } from "./fan/index.ts";
import { DEFAULT_WEIGHTS } from "./bot-weights.ts";
import { rhineGain, labWorthAt } from "./bot-choices.ts";
import { pace, roundsLeft } from "./bot-pace.ts";
import { buildNeeds, valuableOffers } from "./bot-traits.ts";
import type { BotDifficulty } from "./bot-personas.ts";
import type { PlayerView, Resource } from "./types.ts";

/**
 * What enterprise effects are worth, level by level, in the bot's own
 * score units (one point is worth res_score). Normal and hard seats share
 * the effect and reward estimates. The company persona also uses them
 * to draft companies and plan which side of a role to play.
 *
 * Companies not listed here (a home-made one, say) fall back to the
 * resources and points their card text names.
 */
type Values = Record<Resource, number>;

const me = (view: PlayerView) => view.players.find((p) => p.id === view.me)!;

/** Levels whose effect may be fired, as in the rules. */
export function triggerLevels(view: PlayerView, company: string): number[] {
  if (view.oripathy) {
    if (company === "rhodes") return [1, 2, 3];
    if (company === "stonehoove") return [1, 2, 4];
    if (company === "maylander") return [1, 2, 3];
  }
  return (
    (
      {
        rhodes: [1, 2, 4],
        heide: [1, 2, 4],
        rhine: [1],
        bank: [1, 3, 4],
        raythean: [1, 3, 5],
        mama: [2, 3, 4],
        blacksteel: [1, 2, 4],
        rim: [1, 2, 4],
      } as Record<string, number[]>
    )[company] ?? textLevels(company, false)
  );
}

/** Resources and points named in a line of card text, at these values. */
function textWorth(text: string, value: Values) {
  const names: Record<string, Resource> = {
    至纯源石: "prime",
    源岩: "rock",
    源石: "ore",
    异铁: "iron",
    金券: "cash",
    分: "score",
  };
  let total = 0;
  for (const m of text.matchAll(
    /(获得|支付|失去)?\s*(\d+) ?(至纯源石|源岩|源石|异铁|金券|分)/g,
  ))
    total +=
      Number(m[2]) *
      (value[names[m[3]]] ?? 0) *
      (["支付", "失去"].includes(m[1] ?? "") ? -1 : 1);
  return total;
}

/** The card line for one level of a company not modelled here. */
function textLine(company: string, level: number) {
  return (ENTERPRISE_TEXT[company] ?? "")
    .split("\n")
    .find((line) => new RegExp(`(^|、)${level}(、\\d)* ?级`).test(line));
}
function textLevels(company: string, reward: boolean) {
  return [1, 2, 3, 4, 5].filter((level) => {
    const line = textLine(company, level);
    return !!line && /升级奖励/.test(line) === reward;
  });
}

/** Whether the seat can pay now; a cost it cannot pay is worth half later. */
function payable(view: PlayerView, cost: Partial<Record<Resource, number>>) {
  const wallet = me(view).wallet;
  return Object.entries(cost).every(
    ([r, n]) => (wallet[r as Resource] ?? 0) >= (n ?? 0),
  );
}
function optional(
  view: PlayerView,
  cost: Partial<Record<Resource, number>>,
  gain: number,
  value: Values,
) {
  const price = Object.entries(cost).reduce(
    (n, [r, k]) => n + (value[r as Resource] ?? 0) * (k ?? 0),
    0,
  );
  const net = gain - price;
  if (net <= 0) return 0;
  return payable(view, cost) ? net : net * 0.4;
}

/**
 * Resources an effect yields, so a seat short of them for a valuable
 * facility can fire it as a stopgap (山 or a 企业办事处 for 3 源石 from
 * 雷神工业 when a build lacks 源石).
 */
const YIELDS: Record<string, Partial<Record<Resource, number>>> = {
  "heide:1": { rock: 4 },
  "raythean:1": { ore: 3 },
  "rim:1": { rock: 1, ore: 1, iron: 1 },
  "bank:1": { cash: 8 },
  "bank:3": { cash: 20 },
  "heide:2": { cash: 15 },
  "mama:2": { cash: 20 },
};
function stopgap(view: PlayerView, key: string, value: Values) {
  const yields = YIELDS[key];
  if (!yields) return 0;
  const needs = buildNeeds(view);
  let total = 0;
  for (const [r, n] of Object.entries(yields)) {
    const short = needs[r as Resource] ?? 0;
    if (short > 0) total += Math.min(short, n ?? 0) * value[r as Resource];
  }
  return total;
}

/** What firing one unlocked effect is worth to this seat now. */
export function effectWorth(
  view: PlayerView,
  company: string,
  level: number,
  value: Values,
  canFireAgain = true,
): number {
  const rivals = view.players.length - 1;
  const point = value.score;
  const roads = view.board.roads.reduce(
    (n, road) =>
      n + (view.sites[road.id]?.slots.filter((o) => o === view.me).length ?? 0),
    0,
  );
  const key = `${company}:${level}`;
  let worth: number | undefined;
  if (view.oripathy && company === "stonehoove")
    worth = { 1: 4.5, 2: 6, 4: 5 }[level];
  else if (view.oripathy && company === "maylander")
    worth = {
      1: 4 * value.cash + 2 * Math.max(value.rock, value.ore, value.iron),
      2: 2.5,
      3: optional(view, { iron: 4 }, 2 * point, value),
    }[level];
  else if (view.oripathy && company === "rhodes")
    worth = { 1: 4, 2: 2.5 + (roads + 1) * value.cash, 3: 3 + 10 * value.cash }[
      level
    ];
  else
    switch (key) {
      case "rhodes:1":
        worth = 4;
        break;
      case "rhodes:2":
        worth = 2.5 + (roads + 1) * value.cash;
        break;
      case "rhodes:4":
        worth = 4;
        break;
      case "heide:1":
        worth = 4 * value.rock;
        break;
      case "heide:2":
        worth = optional(view, { rock: 2 }, 15 * value.cash, value);
        break;
      case "heide:4":
        // A fresh supply and a free facility from it.
        worth = optional(view, { rock: 6 }, 1.6 * point + 2, value);
        break;
      case "rhine:1":
        worth = rhineGain(view, "trigger", value);
        break;
      case "bank:1":
        worth = 8 * value.cash;
        break;
      case "bank:3":
        worth = 20 * value.cash - rivals * 4 * value.cash * 0.3;
        break;
      case "bank:4":
        // A point, and one rival loses one.
        worth = point * 1.5;
        break;
      case "raythean:1":
        worth = 3 * value.ore;
        break;
      case "raythean:3":
        worth = optional(view, { ore: 2 }, 0.8 * point, value);
        break;
      case "raythean:5":
        worth = point;
        break;
      case "mama:2": {
        // Worth it on the way to the 25 金券 that buy three points.
        const cash = me(view).wallet.cash;
        const unlocks =
          canFireAgain &&
          (me(view).enterprise.mama ?? 0) >= 4 &&
          cash < 25 &&
          cash + 20 >= 25;
        worth = Math.max(0, 20 * value.cash - point + (unlocks ? point : 0));
        break;
      }
      case "mama:3":
        worth = point;
        break;
      case "mama:4":
        worth = optional(view, { cash: 25 }, 3 * point, value);
        break;
      case "blacksteel:1":
        worth = 3;
        break;
      case "blacksteel:2":
        worth = 2;
        break;
      case "blacksteel:4":
        worth = 6;
        break;
      case "rim:1":
        worth = value.rock + value.ore + value.iron;
        break;
      case "rim:2":
        worth = optional(view, { cash: 4 }, 3, value);
        break;
      case "rim:4":
        worth = Math.max(0, (pace(view) >= 7 ? 9 : 7) - point);
        break;
    }
  if (worth === undefined)
    worth = Math.max(0, textWorth(textLine(company, level) ?? "", value));
  return worth + stopgap(view, key, value);
}

/** What reaching a level pays at once (its level-up reward). */
export function rewardWorth(
  view: PlayerView,
  company: string,
  level: number,
  value: Values,
): number {
  const point = value.score;
  if (company === "rhine") return labWorthAt(view.activeLab, level, value) ?? 0;
  if (view.oripathy) {
    if (company === "rhodes") return { 4: 6, 5: 2 * point }[level] ?? 0;
    if (company === "stonehoove")
      return { 3: point, 5: value.prime + 5 }[level] ?? 0;
    if (company === "maylander") return { 4: 6, 5: 2 * point }[level] ?? 0;
  }
  const points: Record<string, Record<number, number>> = {
    heide: { 3: 1, 5: 2 },
    bank: { 5: 3 },
    raythean: { 2: 1, 4: 1 },
    mama: { 5: 3 },
    blacksteel: { 3: 1, 5: 1 },
    rim: { 3: 1, 5: 2 },
  };
  if (company === "rhodes") return [3, 5].includes(level) ? 5 : 0;
  if (points[company]) return (points[company][level] ?? 0) * point;
  const line = textLine(company, level);
  return line && /升级奖励/.test(line)
    ? Math.max(0, textWorth(line, value))
    : 0;
}

/** The best effect this seat could fire from a company at a level. */
function bestAt(
  view: PlayerView,
  company: string,
  level: number,
  value: Values,
) {
  return Math.max(
    0,
    ...triggerLevels(view, company)
      .filter((l) => l <= level)
      .map((l) => effectWorth(view, company, l, value)),
  );
}

/** Effects the seat can still expect to fire this game. */
function triggersLeft(view: PlayerView) {
  return Math.max(0.5, roundsLeft(view) * 0.5);
}

/**
 * Raising a company `count` levels: the level-up rewards, plus a better top
 * effect for the triggers still to come, both from this company (山, 凯尔希)
 * and from any company (企业办事处, 玛恩纳).
 */
export function upgradeWorth(
  view: PlayerView,
  company: string,
  value: Values,
  count = 1,
): number {
  const level = me(view).enterprise[company] ?? 0;
  const to = Math.min(5, level + count);
  let reward = 0;
  for (let l = level + 1; l <= to; l++)
    reward += rewardWorth(view, company, l, value);
  const before = bestAt(view, company, level, value);
  const after = bestAt(view, company, to, value);
  const overall = Math.max(
    0,
    ...view.activeEnterprises.map((c) =>
      bestAt(view, c, me(view).enterprise[c] ?? 0, value),
    ),
  );
  const better = (after - before) * 0.5 + Math.max(0, after - overall) * 0.5;
  return reward + better * triggersLeft(view);
}

/** A build rollout has already received the immediate level rewards.
 * Value only the stronger triggers available in later rounds. Several
 * unlocked companies compete for the same future activation. */
export function remainingTriggers(
  view: PlayerView,
  after: Record<string, number>,
) {
  const later = roundsLeft(view) - 1;
  if (later <= 0) return 0;
  const before = me(view).enterprise;
  const value = defaultValues();
  let best = 0;
  for (const company of view.activeEnterprises) {
    const from = before[company] ?? 0;
    const to = after[company] ?? 0;
    if (to <= from) continue;
    const gain =
      bestAt(view, company, to, value) - bestAt(view, company, from, value);
    if (Number.isFinite(gain)) best = Math.max(best, gain);
  }
  return Math.min(2, (best * later) / (2 * value.score));
}

/** Every unlocked effect of one company at once (凯尔希's tactic). */
export function allEffectsWorth(
  view: PlayerView,
  company: string,
  value: Values,
) {
  const level = me(view).enterprise[company] ?? 0;
  return triggerLevels(view, company)
    .filter((l) => l <= level)
    .reduce((n, l) => n + effectWorth(view, company, l, value), 0);
}

/** The best company to raise and what that is worth. */
export function bestUpgrade(view: PlayerView, value: Values, count = 1) {
  return Math.max(
    0,
    ...view.activeEnterprises
      .filter((c) => (me(view).enterprise[c] ?? 0) < 5)
      .map((c) => upgradeWorth(view, c, value, count)),
  );
}

/**
 * A rule-based estimate of a company's worth over a whole game: every
 * level-up reward, and the top effect fired a few times. The opening pick
 * uses it only for companies the measured table does not cover.
 */
export function companyOutlook(
  view: PlayerView,
  company: string,
  value: Values,
): number {
  let total = 0;
  for (let l = 2; l <= 5; l++) total += rewardWorth(view, company, l, value);
  const levels = triggerLevels(view, company);
  const top = (l: number) => {
    const cash = company === "mama" && l === 4;
    return cash
      ? 3 * value.score - 25 * value.cash * 0.5
      : effectWorth(view, company, l, value);
  };
  const effects = levels.map(top).sort((a, b) => b - a);
  return total + (effects[0] ?? 0) * 3 + (effects[1] ?? 0);
}

/**
 * Measured, not estimated: how much better the company seat finished, as a
 * share of the field (0 = first, 1 = last), for drafting this company rather
 * than the other one offered. 1,224 paired games per mode against balanced
 * bots: the same seed played once with each pick. Differences under about
 * 0.03 are within noise. The rule-based estimate (companyOutlook) ranks
 * these companies differently, e.g. 约翰老妈 first, while 约翰老妈 measured
 * worst in both modes, so the measured edge decides for companies it covers.
 */
export const PICK_EDGE: Record<
  "oripathy" | "expansion",
  Record<string, number>
> = {
  oripathy: {
    raythean: 0.077,
    maylander: 0.056,
    blacksteel: 0.029,
    rim: 0.005,
    rhodes: 0.003,
    stonehoove: -0.007,
    rhine: -0.026,
    bank: -0.033,
    mama: -0.04,
    heide: -0.069,
  },
  expansion: {
    rim: 0.044,
    bank: 0.032,
    heide: 0.025,
    rhodes: 0.007,
    raythean: 0.005,
    blacksteel: -0.022,
    rhine: -0.031,
    mama: -0.059,
  },
};

/**
 * Measured pairings from the same games: the extra edge of drafting the first
 * company when the second is also in play, kept only where it stood beyond
 * 1.5 standard errors. 富森银行 next to 罗德岛 paid off in both modes; 富森银行
 * next to 约翰老妈 showed no measurable gain.
 */
export const PAIR_EDGE: Record<
  "oripathy" | "expansion",
  Record<string, number>
> = {
  oripathy: {
    "bank+rhodes": 0.112,
    "bank+rhine": 0.099,
    "mama+raythean": 0.079,
    "maylander+rhine": -0.075,
    "bank+raythean": -0.077,
    "maylander+heide": -0.089,
    "bank+heide": -0.107,
    "rim+mama": -0.117,
    "blacksteel+rhodes": -0.156,
  },
  expansion: {
    "bank+rhodes": 0.086,
    "blacksteel+rhine": -0.059,
    "rhine+mama": -0.078,
  },
};

/**
 * The company seat's score for drafting a company, in hundredths of the
 * field. A company the games covered uses its measured edge plus the
 * measured pairings with the companies already in play. A company they did
 * not cover (a home-made one) is placed by its rule-based estimate against
 * the covered companies' estimates: as strong as the average one scores 0,
 * and each estimate spread above it adds the typical measured spread.
 */
export function draftScore(
  view: PlayerView,
  company: string,
  value: Values,
): number {
  const mode = view.oripathy ? "oripathy" : "expansion";
  const known = PICK_EDGE[mode];
  let edge = known[company];
  if (edge === undefined) {
    const others = Object.keys(known).map((c) =>
      companyOutlook(view, c, value),
    );
    const mean = others.reduce((a, b) => a + b, 0) / others.length;
    const spread = Math.sqrt(
      others.reduce((a, b) => a + (b - mean) ** 2, 0) / others.length,
    );
    edge =
      Math.max(
        -2,
        Math.min(
          2,
          (companyOutlook(view, company, value) - mean) / (spread || 1),
        ),
      ) * 0.04;
  }
  for (const p of view.activeEnterprises)
    if (p !== company) edge += PAIR_EDGE[mode][`${company}+${p}`] ?? 0;
  return 100 * edge;
}

/**
 * The company seat's own score for an enterprise choice, in place of the
 * standard heuristic's level-and-name estimate; undefined for other choices.
 */
export function enterpriseScore(
  view: PlayerView,
  kind: string,
  id: string,
  label: string,
  value: Values,
): number | undefined {
  const [first, second, third] = id.split(":");
  switch (kind) {
    case "upgrade":
    case "o:distinct-upgrade": {
      const m = /(\d+) → (\d+)/.exec(label);
      const count = m ? Math.max(1, Number(m[2]) - Number(m[1])) : 1;
      return upgradeWorth(view, first, value, count);
    }
    case "upgrade-trigger": {
      const level = Math.min(5, (me(view).enterprise[first] ?? 0) + 1);
      return (
        upgradeWorth(view, first, value) + bestAt(view, first, level, value)
      );
    }
    case "trigger":
    case "o:low-trigger":
      return second
        ? effectWorth(view, first, Number(second), value)
        : undefined;
    case "o:borrow-company":
      return third
        ? effectWorth(view, second, Number(third), value)
        : undefined;
    case "trigger-all-company":
      return allEffectsWorth(view, first, value);
    case "company-draft":
      return draftScore(view, first, value);
    case "o:rhodes-office": {
      // Two different companies against an operative (about 6).
      const gains = view.activeEnterprises
        .filter((c) => (me(view).enterprise[c] ?? 0) < 5)
        .map((c) => upgradeWorth(view, c, value))
        .sort((a, b) => b - a);
      return id === "companies" ? (gains[0] ?? 0) + (gains[1] ?? 0) : 6;
    }
  }
  return undefined;
}

// Unlike a future unlock, an effect that must be paid for right now
// cannot earn partial credit when the payment is impossible.
const TRIGGER_COST: Record<string, ["rock" | "ore" | "iron" | "cash", number]> =
  {
    "heide:2": ["rock", 2],
    "heide:4": ["rock", 6],
    "raythean:3": ["ore", 2],
    "mama:4": ["cash", 25],
    "rim:2": ["cash", 4],
    "maylander:3": ["iron", 4],
  };

function fireNow(
  view: PlayerView,
  company: string,
  level: number,
  value: Values,
) {
  const player = me(view);
  const cost = TRIGGER_COST[company + ":" + level];
  if (cost) {
    const [resource, n] = cost;
    const shortage = n - player.wallet[resource];
    if (shortage > 0) {
      if (resource === "cash") return -100;
      const payer = player.persistent.find(
        (p) => p.roleId === "passenger" || fanRoleLasting(p.roleId)?.paysBasics,
      );
      if (
        !payer ||
        shortage >
          Math.min(payer.markers, fanRoleLasting(payer.roleId)?.paysBasics ?? 2)
      )
        return -100;
      // The ordinary valuation discounts an unaffordable effect. Account
      // for substitutes before applying it, without changing the table.
      const paid = { ...player, wallet: { ...player.wallet, [resource]: n } };
      view = {
        ...view,
        players: view.players.map((p) => (p === player ? paid : p)),
      };
    }
  }
  if (company === "rhodes") {
    if (
      level === 1 &&
      !view.activeEnterprises.some(
        (c) =>
          c !== company &&
          c in player.enterprise &&
          player.enterprise[c] < companyLimit(c, view.round),
      )
    )
      return -100;
    if (level === (view.oripathy ? 3 : 4) && !player.discard.length)
      return -100;
  }
  // Keep the setup value during the last action phase, where another
  // trigger is possible. After that there is no new turn to spend it.
  const canFireAgain =
    roundsLeft(view) > 1 ||
    (view.phase !== "harvest" && view.phase !== "cleanup");
  return effectWorth(view, company, level, value, canFireAgain);
}

/** Use the actual action's unlocked level, including borrowed effects.
 * Unknown companies retain their own fallback and card-pack handling. */
export function developmentScore(
  view: PlayerView,
  kind: string,
  id: string,
  label: string,
  value: Values,
  difficulty?: BotDifficulty,
) {
  if (
    ![
      "trigger",
      "o:low-trigger",
      "o:borrow-company",
      "upgrade",
      "o:distinct-upgrade",
      "upgrade-trigger",
      "trigger-all-company",
    ].includes(kind)
  )
    return;
  const parts = id.split(":");
  const [company, level] =
    kind === "o:borrow-company" ? parts.slice(-2) : parts;
  if (
    !Object.hasOwn(PICK_EDGE[view.oripathy ? "oripathy" : "expansion"], company)
  )
    return;
  if (
    kind === "trigger" ||
    kind === "o:low-trigger" ||
    kind === "o:borrow-company"
  )
    return level ? fireNow(view, company, Number(level), value) : undefined;
  if (kind === "trigger-all-company")
    return allEffectsWorth(view, company, value);
  const player = me(view);
  const from = player.enterprise[company] ?? 0;
  // An all-player upgrade may legally offer a company already capped
  // for this seat, and a double upgrade can stop after just one level.
  const shown = /(\d+) → (\d+)/.exec(label);
  const to = shown
    ? Number(shown[2])
    : Math.min(companyLimit(company, view.round), from + 1);
  if (to <= from && kind !== "upgrade-trigger") return -100;
  let upgrade = to > from ? upgradeWorth(view, company, value, to - from) : 0;
  // Emma's 7A is recorded before its free upgrade. Only newly capped
  // ordinary companies add to her final score, even on a double upgrade.
  if (
    difficulty === "hard" &&
    from < 5 &&
    to === 5 &&
    player.oripathy?.entrepreneur === "fan-emma" &&
    company !== player.exclusiveCompany &&
    player.oripathy.dilemmas.some((d) => d.round === 7 && d.side === "A")
  )
    upgrade += 2 * value.score;
  if (kind !== "upgrade-trigger") return upgrade;
  // The same company immediately fires after upgrading. Rhine in
  // particular uses the new level to pay the chosen department.
  const raised = {
    ...player,
    enterprise: { ...player.enterprise, [company]: to },
  };
  const next = {
    ...view,
    players: view.players.map((p) => (p === player ? raised : p)),
  };
  return (
    upgrade +
    Math.max(
      0,
      ...triggerLevels(view, company)
        .filter((l) => l <= to)
        .map((l) => fireNow(next, company, l, value)),
    )
  );
}

/** Resource worth at the default weights, for persona bonuses. */
export function defaultValues(): Values {
  const w = DEFAULT_WEIGHTS;
  return {
    rock: w.res_rock,
    ore: w.res_ore,
    iron: w.res_iron,
    cash: w.res_cash,
    prime: w.res_prime,
    score: w.res_score,
  };
}

/**
 * Which side of an enterprise role the company seat plays. 凯尔希 raises
 * one company two levels early and, once a company is high, fires all its
 * effects at once (the card then leaves the game); 山's tactic raises and
 * fires a company for 2 金券. 玛恩纳 keeps its usual strategy and turns to
 * its tactic only as a stopgap, for the basic resources a valuable
 * facility lacks.
 */
export function roleSidePreference(
  view: PlayerView,
): "strategy" | "tactic" | null {
  const role = me(view).selected;
  const value = defaultValues();
  let strategy = 0;
  let tactic = 0;
  if (role === "kaltsit") {
    strategy = bestUpgrade(view, value, 2) + value.score;
    tactic = Math.max(
      0,
      ...view.activeEnterprises.map((c) => allEffectsWorth(view, c, value)),
    );
  } else if (role === "mountain") {
    strategy = value.score + 2;
    tactic =
      me(view).wallet.cash >= 2
        ? Math.max(
            0,
            ...view.activeEnterprises
              .filter((c) => (me(view).enterprise[c] ?? 0) < 5)
              .map(
                (c) =>
                  upgradeWorth(view, c, value) +
                  bestAt(view, c, (me(view).enterprise[c] ?? 0) + 1, value),
              ),
          ) -
          2 * value.cash
        : 0;
  } else if (role === "mlynar") {
    // Only when one of each basic resource is exactly what a facility worth
    // points still lacks.
    const wallet = me(view).wallet;
    const bridged = valuableOffers(view).some((card) => {
      const short = (["rock", "ore", "iron"] as const).map(
        (r) => (card.cost[r] ?? 0) - wallet[r],
      );
      return (
        short.every((n) => n <= 1) &&
        short.some((n) => n > 0) &&
        (card.cost.cash ?? 0) <= wallet.cash
      );
    });
    return bridged ? "tactic" : null;
  } else return null;
  if (tactic > strategy + 1) return "tactic";
  if (strategy > tactic + 1) return "strategy";
  return null;
}
