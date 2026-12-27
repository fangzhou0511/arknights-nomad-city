import { gangHarvestScore } from "./bot-paul.ts";
import type { BotDifficulty } from "./bot-personas.ts";
import { FACILITY_BY_ID, PATTERN_BY_ID } from "./data.ts";
import { dilemmasAhead, dilemmaSlot, pace } from "./bot-pace.ts";
import { buryValue } from "./bot-patterns.ts";
import { blueprintScore } from "./bot-martin.ts";
import { modChoice } from "./bot-mods.ts";
import { regionStandings } from "./engine.ts";
import { RHINE_DEPARTMENTS, type OriginalLabReward } from "./original-labs.ts";
import type { LegalAction, PlayerView, Resource, Reward } from "./types.ts";

/**
 * Scores for choices the base heuristic used to answer with its first option:
 * Oripathy entrepreneurs, dilemmas, Stonehoove security, investments and
 * payments, plus shared choices such as roads and resource picks. Returns
 * undefined to leave a choice to the base heuristic. Reads only this seat's
 * normal player view.
 */
export type ChoiceContext = {
  difficulty?: BotDifficulty;
  view: PlayerView;
  action: LegalAction;
  kind: string;
  id: string;
  value: Record<Resource, number>;
  siteValue: (target: string | undefined) => number;
};

const RESOURCE_NAMES: Record<string, Resource> = {
  源岩: "rock",
  源石: "ore",
  异铁: "iron",
  金券: "cash",
  至纯源石: "prime",
  分: "score",
};
const BASIC: Resource[] = ["rock", "ore", "iron"];
const FACILITY_POINTS_BY_NAME = Object.fromEntries(
  Object.values(FACILITY_BY_ID).map((f) => [f.name, f.points]),
);

// The tables below were measured in all-bot Oripathy games (2–4 players, about
// 400 games per entrepreneur): one seat used a forced or random choice against
// the earlier heuristic, and the option with the better average finishing
// place was kept. Remeasure after changing the rules or the base heuristic.

// Entrepreneurs are drawn at random, as a table of players would: picking by
// strength (measured agnes > pioneer > martin > thiago > paul) gave three bots
// the same three entrepreneurs nearly every game. Personas show in how a seat
// plays its entrepreneur instead (dilemma sides, facilities, see
// bot-personas.ts).

/** A fixed per-game draw in [0, 1) for an option, from the public market. */
export function gameDraw(view: PlayerView, id: string) {
  const text = `${view.market.join(",")}:${view.me}:${id}`;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}
/**
 * Dilemma paths, per entrepreneur: how each side, and each pair of sides
 * taken in two rounds, moves the final place. Coding A as −1 and B as +1,
 * a path's place is the sum of main[r]·x_r and pair["r-s"]·x_r·x_s, so a
 * negative main term favours B and a negative pair term favours the two
 * rounds matching (A with A, B with B). Fitted by least squares on
 * 2016 hard four-seat games in which every side of every round was an
 * independent coin flip; terms within one standard error of zero (about
 * 0.02–0.03 places) are left out as noise.
 *
 * Rounds here are the printed ones. A scenario may choose a dilemma in another
 * round; over 2400 games with random rounds and sides, choosing later moved
 * no side by more than about 0.06 places a round and 18 of 20 terms were
 * within two standard errors, so the card decides and there is no such term.
 */
const DILEMMA_MODEL: Record<
  string,
  { main: Record<number, number>; pair: Record<string, number> }
> = {
  thiago: {
    main: {
      1: -0.056,
      3: 0.029,
      5: 0.032,
    },
    pair: {
      "1-3": 0.031,
      "1-7": 0.032,
    },
  },
  agnes: {
    main: {
      1: 0.028,
      3: 0.053,
      5: 0.027,
    },
    pair: {
      "1-5": 0.047,
      "1-7": -0.047,
      "3-5": 0.027,
      "3-7": -0.041,
    },
  },
  paul: {
    main: {
      5: 0.045,
      7: -0.04,
    },
    pair: {
      "1-3": -0.12,
      "1-5": 0.028,
      "3-5": 0.03,
      "5-7": 0.034,
    },
  },
  martin: {
    main: {
      1: -0.035,
      3: -0.068,
      5: 0.056,
      7: 0.124,
    },
    pair: {
      "3-5": 0.036,
      "5-7": 0.023,
    },
  },
  pioneer: {
    main: {
      1: -0.055,
      3: -0.039,
      5: -0.08,
      7: -0.222,
    },
    pair: {
      "1-5": 0.034,
      "3-7": 0.042,
    },
  },
};
const DILEMMA_ROUNDS = [1, 3, 5, 7];
/** Fitted place of a full path (lower is better). */
function pathPlace(who: string, sides: Record<number, "A" | "B">) {
  const model = DILEMMA_MODEL[who];
  if (!model) return 0;
  // A round without a side is one the table leaves out; it moves nothing.
  const x = (r: number) => (sides[r] ? (sides[r] === "B" ? 1 : -1) : 0);
  let place = 0;
  for (const r of DILEMMA_ROUNDS) place += (model.main[r] ?? 0) * x(r);
  for (const [key, g] of Object.entries(model.pair)) {
    const [r, s] = key.split("-").map(Number);
    place += g * x(r) * x(s);
  }
  return place;
}
/**
 * The best place reachable after taking `side` this round: the sides already
 * taken stay, the rounds still to come are chosen as well as the model can.
 * So a side is judged by the path it leads into, partial paths such as
 * 1A–3B included, not by its own round alone. Rounds are the printed ones.
 */
export function dilemmaPathPlace(
  who: string,
  taken: Record<number, "A" | "B">,
  round: number,
  side: "A" | "B",
  /** The rounds still to come; by default all without a recorded side. */
  ahead: readonly number[] = DILEMMA_ROUNDS,
) {
  const later = ahead.filter((r) => r !== round && !taken[r]);
  let best = Infinity;
  for (let m = 0; m < 1 << later.length; m++) {
    const sides = { ...taken, [round]: side };
    later.forEach((r, i) => (sides[r] = (m >> i) & 1 ? "B" : "A"));
    best = Math.min(best, pathPlace(who, sides));
  }
  return best;
}
/**
 * Sides that place influence lose what the seat cannot place: one per
 * missing marker, in final places. The plan gives way only when the table
 * makes the other side worth more than the path.
 */
const DILEMMA_PLACEMENTS: Record<string, Record<string, number>> = {
  pioneer: { "1B": 2, "5B": 2, "7B": 2 },
  martin: { "5A": 1 },
};
const MISSING_PLACEMENT = 0.08;
/**
 * Weight of the places a path is worth: a path a quarter place better is
 * worth 1.5, enough to outweigh the draw; closer paths are left to it.
 */
const DILEMMA_WEIGHT = 6;
/** Most the per-game draw moves one side against the other (±0.8). */
const DILEMMA_DRAW = 0.8;
/** Starting partner companies in the Oripathy draft. */
/** Worth of an enterprise to this seat: its draft value plus levels reached. */
function companyWorth(view: PlayerView, company: string) {
  const me = view.players.find((p) => p.id === view.me)!;
  return (COMPANY_DRAFT[company] ?? 5) + 1.5 * (me.enterprise[company] ?? 0);
}
const COMPANY_DRAFT: Record<string, number> = {
  bank: 9,
  raythean: 8.5,
  maylander: 8,
  rim: 7.5,
  stonehoove: 7,
  // Rhine pays at every level: each upgrade gives the active department's
  // reward, and its own effect switches department for that reward at once.
  rhine: 6.5,
  mama: 6,
  heide: 5.5,
  rhodes: 5.5,
  blacksteel: 4,
};

/** Worth of a reward's resources at this seat's values. */
function rewardWorth(
  reward: Reward | undefined,
  value: Record<Resource, number>,
) {
  let total = 0;
  for (const [type, n] of Object.entries(reward ?? {}))
    total += (value[type as Resource] ?? 0) * (n ?? 0);
  return total;
}
/** Rough worth of the actions some department rewards grant. */
const LAB_EFFECT_WORTH: Record<string, number> = {
  build: 9,
  "choose-place-or-remove": 8,
  "downgrade-and-reward": 6,
};
/**
 * Worth of one Rhine department reward; one with a price is optional, so it
 * is never worth less than nothing.
 */
export function labRewardWorth(
  reward: OriginalLabReward | undefined,
  value: Record<Resource, number>,
) {
  if (!reward) return 0;
  const effect =
    (reward.effect
      ? (LAB_EFFECT_WORTH[reward.effect] ?? 4) + (reward.free ? 7 : 0)
      : 0) + (reward.chooseOne ? 5 : 0);
  const net =
    rewardWorth(reward.gain, value) + effect - rewardWorth(reward.cost, value);
  return reward.cost ? Math.max(0, net) : net;
}
/** A department's reward at one Rhine level (only levels 2–5 pay). */
export function labWorthAt(
  lab: number | null | undefined,
  level: number,
  value: Record<Resource, number>,
) {
  if (lab == null || level < 2 || level > 5) return 0;
  return labRewardWorth(RHINE_DEPARTMENTS[lab]?.rewards[String(level)], value);
}
/**
 * What raising or triggering Rhine is worth to this seat beyond its level:
 * an upgrade pays the active department at the level reached; the effect
 * (from level 1) switches to the best other department and pays it at the
 * seat's level.
 */
export function rhineGain(
  view: PlayerView,
  kind: "upgrade" | "trigger",
  value: Record<Resource, number>,
) {
  const level = me(view).enterprise.rhine ?? 0;
  const active = view.activeLab;
  if (kind === "upgrade") return labWorthAt(active, level + 1, value);
  if (level < 1) return 0;
  return Math.max(
    0,
    ...RHINE_DEPARTMENTS.map((_, i) =>
      i === active ? 0 : labWorthAt(i, level, value),
    ),
  );
}
/** Thiago's investment die faces, valued as resources or actions. */
const DIE_FACE_VALUE: Record<number, number> = {
  0: 5,
  1: 5,
  2: 6,
  3: 6.5,
  4: 2,
  5: 7,
  6: 7.5,
  7: 12,
};
const AWARD_VALUE: Record<string, number> = {
  快速触发企业: 6,
  "立即获得 1 分": 7,
  "获得 20 金券并修建两条公路": 9,
  持续收尾奖励: 8,
};

function me(view: PlayerView) {
  return view.players.find((p) => p.id === view.me)!;
}

/** Weighted cost of a label such as "1 源岩、2 源石、3 金券"; scarce resources cost more. */
export function labelCost(
  view: PlayerView,
  label: string,
  value: Record<Resource, number>,
) {
  const wallet = me(view).wallet;
  let total = 0;
  for (const m of label.matchAll(/(\d+) (至纯源石|源岩|源石|异铁|金券|分)/g)) {
    const resource = RESOURCE_NAMES[m[2]];
    const amount = Number(m[1]);
    const left = wallet[resource] - amount;
    total += amount * value[resource] * (left < 2 ? 1.4 : 1);
  }
  return total;
}

export function regionOf(view: PlayerView, target: string) {
  return [...view.board.nodes, ...view.board.roads].find((s) => s.id === target)
    ?.region;
}

/** Use final scoring's player totals, with security counted through contracts. */
export function regionCounts(view: PlayerView, region: string | undefined) {
  const standing = regionStandings(view).find((r) => r.region === region);
  const counts = new Map(
    (standing?.players ?? []).map((p) => [p.playerId, p.total]),
  );
  return { counts };
}

/** How much this seat loses by removing one of its influence from a site. */
function removalLoss(view: PlayerView, target: string | undefined) {
  if (!target) return 0;
  const { counts } = regionCounts(view, regionOf(view, target));
  const mine = counts.get(view.me) ?? 0;
  const strongest = Math.max(
    0,
    ...[...counts].filter(([id]) => id !== view.me).map(([, n]) => n),
  );
  const site = view.sites[target];
  const harvest = site?.resource ? site.amount * 0.4 : 0;
  // Losing a lead or a tie costs control; surplus or hopeless influence is cheap.
  const control = mine === strongest + 1 || mine === strongest ? 6 : 1;
  return control + harvest;
}

/** Security contributes through contracts, never as an independent region rival. */
function securityValue(view: PlayerView, target: string | undefined) {
  if (!target) return 0;
  const { counts } = regionCounts(view, regionOf(view, target));
  const mine = counts.get(view.me) ?? 0;
  const contract = (view.oripathy?.contracts ?? []).includes(view.me);
  const opponents = [...counts]
    .filter(([id]) => id !== view.me)
    .map(([, n]) => n);
  const strongest = Math.max(0, ...opponents);
  if (contract) return mine >= strongest - 1 ? 4 + mine : strongest - mine;
  return strongest - mine * 2;
}

/** Roads touching this seat's city or influence help harvesting most. */
function roadValue(view: PlayerView, target: string | undefined) {
  const road = view.board.roads.find((r) => r.id === target);
  if (!road) return 0;
  const player = me(view);
  return road.nodes.reduce(
    (n, node) =>
      n +
      (player.city === node ? 4 : 0) +
      (view.sites[node]?.slots.includes(view.me) ? 1.5 : 0) +
      (view.sites[node]?.resource ? 0.5 : 0),
    0,
  );
}

/** Orthogonal neighbours already built on this seat's 3×4 city panel. */
function cityNeighbours(view: PlayerView, cell: number) {
  return Object.keys(me(view).built).filter((c) => {
    const n = Number(c);
    return (
      Math.abs(n - cell) === 3 ||
      (Math.abs(n - cell) === 1 && Math.floor(n / 3) === Math.floor(cell / 3))
    );
  }).length;
}

const isSlot = (id: string) => /^[A-Z]-\d{2}:\d+$/.test(id);

/** Compare a paid main ability with the ordinary action it displaces.
 * Quick abilities compete with ending the turn, so skip a wasted payment. */
function expertScore({ view, action, value }: ChoiceContext) {
  const player = me(view);
  const expert = player.oripathy;
  const [, roundText] = action.command.action!.split(":");
  const round = Number(roundText);
  const side = expert?.dilemmas.find((d) => d.round === round)?.side;
  if (!expert || !side) return;
  const quick = action.group === "quick";
  const canPlace = player.availableMarkers > 0;
  const skip = -110;
  switch (expert.entrepreneur) {
    case "martin":
      if (round === 1) {
        if (side === "A") {
          const explore = view.explorationTargets?.length;
          if (!explore && !canPlace) return 6;
          return explore ? 53 : player.availableMarkers >= 2 ? 48 : 28;
        }
        return player.city && view.market.length ? 49 - value.ore : 12;
      }
      if (round === 5) {
        if (quick) return 18;
        return expert.blueprint.length ? 54 - 2 * value.cash : skip;
      }
      if (side === "A")
        return Object.values(player.built).some((b) => b.cardId !== "core")
          ? 8
          : skip;
      return canPlace || view.actions.some((a) => a.id === "build") ? 12 : skip;
    case "agnes": {
      if (round === 7) return player.city && !player.selected ? 40 : 14;
      const deploy = round === 1;
      const paidRemoval = round === 3 && side === "B";
      if (
        (deploy && !canPlace && !quick) ||
        (paidRemoval && player.wallet.ore < 2)
      )
        return quick ? skip : 10 * value.cash;
      if (quick) return paidRemoval ? 15 : 20;
      // When commands can pay for the quick form, keep the main action free.
      if (expert.markers >= 2) return 20;
      const tactic = deploy ? 43 : paidRemoval ? 38 : 47;
      return tactic + 10 * value.cash + (player.wallet.cash < 10 ? 6 : 0);
    }
    case "paul":
      if (round === 1) {
        const hasPiece = Object.values(view.sites).some((s) =>
          s.slots.includes(view.me),
        );
        return hasPiece ? 6 : skip;
      }
      if (round === 3) return expert.gangSlots.length < 4 ? 14 : skip;
      return expert.gangSlots.some(
        (slot) => view.sites[slot.split(":")[0]]?.resource,
      )
        ? 12
        : skip;
    case "thiago":
      return 18;
  }
}

export function scoreChoice(c: ChoiceContext): number | undefined {
  const { view, action, kind, id, value } = c;
  const player = me(view);
  const title = view.decision?.title ?? "";
  const mod = modChoice(c, player);
  if (mod !== undefined) return mod;
  if (action.command.type === "ability" && action.id.startsWith("expert:"))
    return expertScore(c);
  switch (kind) {
    case "o:blueprint-swap":
    case "o:blueprint-stack":
      if (c.difficulty === "beginner" || c.difficulty === "easy") return;
      return blueprintScore(view, id);
    case "o:martin-explore-place":
      return id === "place" && player.availableMarkers >= 2 && pace(view) >= 4
        ? 2
        : id === "explore"
          ? 1
          : 0;
    // Equal apart from a small per-game draw; with a room seed the seat's
    // taste decides (see TASTE_KINDS in bot.ts).
    case "o:entrepreneur-draft":
      return 5 + gameDraw(view, id);
    case "o:dilemma": {
      // The side that leads into the better path; where the paths are close,
      // one draw per game, seat and round tips it (hashing "A" and "B"
      // separately would give two near-equal draws), so a board is not
      // always played the same.
      const who = player.oripathy?.entrepreneur ?? "";
      const slot = dilemmaSlot(view);
      const ahead = view.rules && dilemmasAhead(view);
      const taken = Object.fromEntries(
        (player.oripathy?.dilemmas ?? []).map((d) => [d.round, d.side]),
      );
      const side = id === "B" ? "B" : "A";
      const need = DILEMMA_PLACEMENTS[who]?.[`${slot}${side}`] ?? 0;
      const missing = Math.max(0, need - player.availableMarkers);
      return (
        -DILEMMA_WEIGHT *
          (dilemmaPathPlace(who, taken, slot, side, ahead) +
            MISSING_PLACEMENT * missing) +
        DILEMMA_DRAW *
          (gameDraw(view, `dilemma:${slot}`) - 0.5) *
          (side === "B" ? 1 : -1)
      );
    }
    case "company-draft":
      return COMPANY_DRAFT[id] ?? 5;
    case "o:commands":
    case "o:investment-roll":
      // Commands and reputation come from the marker supply; take what fits.
      return (
        Number(/(\d+)/.exec(action.label)?.[1] ?? 0) -
        labelCost(view, action.label.split("·")[1] ?? "", value)
      );
    case "o:entrepreneur-cleanup":
      if (id === "done") return 0;
      if (id === "score") return pace(view) >= 6 ? 6 : 2;
      if (id === "gang") return gangHarvestScore(c) ?? 5;
      return 5;
    case "o:gang-harvest":
      return gangHarvestScore(c, id);
    case "o:investment":
    case "o:basic-payment":
    case "o:build-payment":
    case "composite-payment":
      return -labelCost(view, action.label, value);
    case "o:investment-choose":
      return DIE_FACE_VALUE[Number(id)] ?? 0;
    case "o:investment-extra":
      return id === "done" ? 4 : (DIE_FACE_VALUE[Number(id)] ?? 0);
    case "o:pay-influence":
    case "o:stack-payment":
      return -removalLoss(view, action.target);
    case "o:security-place":
      return securityValue(view, action.target);
    case "o:paul-marker":
      return id === "normal" ? 1 : 0;
    case "o:optional-shift":
      return id === "yes" ? 1 : 0;
    case "o:settlement-return":
      return id === "keep" ? 1 : 0;
    case "lab": {
      // Switching pays the picked department at this seat's level now, and
      // this seat's next upgrade pays it again unless someone switches first.
      const lab = Number(id),
        level = player.enterprise.rhine ?? 0;
      if (view.activeLab == null) {
        // The opening pick pays nothing yet: the levels still to come.
        let ahead = 0;
        for (let next = level + 1; next <= 5; next++)
          ahead += labWorthAt(lab, next, value) * 0.6 ** (next - level - 1);
        return ahead;
      }
      return (
        labWorthAt(lab, level, value) + 0.5 * labWorthAt(lab, level + 1, value)
      );
    }
    case "mercenary":
      return id === "place" ? 1 : 0;
    case "o:share-urban":
      return -(view.players.find((p) => p.id === id)?.wallet.score ?? 0);
    case "o:award-select":
      return AWARD_VALUE[action.label] ?? 5;
    case "o:award-road":
    case "public-road":
      return roadValue(view, action.target ?? id);
    case "o:core":
      return cityNeighbours(view, Number(id));
    case "extend":
      return cityNeighbours(view, Number(id.split(":")[1]));
    case "o:demolish":
      return -(FACILITY_POINTS_BY_NAME[action.label] ?? 2);
    case "o:extra-action":
      return (
        { build: 5, deploy: 4, shift: 2, city: player.wallet.ore >= 6 ? 3 : 1 }[
          id
        ] ?? 0
      );
    case "o:rhodes-office":
      return id === "companies" ? 1 : 0;
    case "o:security-first":
      return id === "place" ? 1 : 0;
    case "allocate":
    case "least":
      if (BASIC.includes(id as Resource))
        return value[id as Resource] - 0.15 * player.wallet[id as Resource];
      return undefined;
    case "optional":
      return id === "yes" ? 1 : 0;
    // Enterprise picks made by role and enterprise effects.
    case "o:low-trigger":
    case "o:swire-company":
    case "o:distinct-upgrade": {
      const [company, level] = id.split(":");
      return companyWorth(view, company) + Number(level ?? 0);
    }
    case "o:borrow-company": {
      const [, company, level] = id.split(":");
      return companyWorth(view, company) + 2 * Number(level ?? 0);
    }
    // Hand a benefit or a shared bonus to the trailing opponent, not the leader.
    case "o:swire-start":
    case "o:ceobe-give":
      if (id === "done") return 0;
      return (
        10 - (view.players.find((p) => p.id === id)?.wallet.score ?? 0) / 3
      );
    case "o:gavial-city":
    case "o:gavial-start":
    case "o:gavial-move":
    case "o:gavial-cleanup":
      return action.target ? c.siteValue(action.target) : undefined;
    case "o:mortgage-build": {
      const card = FACILITY_BY_ID[id.split("@")[0]];
      return card ? card.points * 6 + (card.effect === "none" ? 0 : 5) : 0;
    }
    case "o:borrow-pattern":
      return PATTERN_BY_ID[id]?.score ?? 0;
    // Removed markers kept on a card come back later; the supply does not.
    case "o:removed-marker":
      return id === "supply" ? 0 : 1;
    // B-01 starts with two of each basic resource.
    case "initial-node":
      return id === "B-01" ? 5 : 0;
    // Two- and three-player supply removal: take away the richest card.
    case "market-remove":
      return FACILITY_BY_ID[id.split("@")[0]]?.points ?? 0;
    // 流形乙: bury the cards rivals want most; skip when none is clearly theirs.
    case "o:market-bottom":
      return id === "skip" ? 0 : buryValue(view, id);
  }
  // Generic influence choices identified by slot ids such as "A-01:0".
  if (isSlot(id) && action.target) {
    if (/移除/.test(title) && /自己/.test(title))
      return -removalLoss(view, action.target);
    if (/放置|部署/.test(title)) return c.siteValue(action.target);
  }
  return undefined;
}
