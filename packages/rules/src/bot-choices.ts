import { FACILITY_BY_ID, PATTERN_BY_ID } from "./data.ts";
import { buryValue } from "./bot-patterns.ts";
import type { LegalAction, PlayerView, Resource } from "./types.ts";

/**
 * Scores for choices the base heuristic used to answer with its first option:
 * Oripathy entrepreneurs, dilemmas, Stonehoove security, investments and
 * payments, plus shared choices such as roads and resource picks. Returns
 * undefined to leave a choice to the base heuristic. Reads only this seat's
 * normal player view.
 */
export type ChoiceContext = {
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

/** Entrepreneur pick order. */
const ENTREPRENEUR_VALUE: Record<string, number> = {
  agnes: 10,
  pioneer: 8,
  martin: 7.5,
  thiago: 7,
  paul: 5,
};
/** Dilemma side preference per entrepreneur and round (1, 3, 5, 7). */
const DILEMMA_SIDE: Record<string, Record<number, "A" | "B">> = {
  thiago: { 1: "B", 3: "B", 5: "B", 7: "B" },
  agnes: { 1: "A", 3: "B", 5: "A", 7: "A" },
  paul: { 1: "B", 3: "A", 5: "A", 7: "B" },
  martin: { 1: "B", 3: "B", 5: "A", 7: "A" },
  pioneer: { 1: "B", 3: "B", 5: "B", 7: "B" },
};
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
  mama: 6,
  heide: 5.5,
  rhodes: 5.5,
  blacksteel: 4,
  rhine: 3.5,
};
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

/** Influence per player in a region, counting a parked city as two. */
export function regionCounts(view: PlayerView, region: string | undefined) {
  const sites = [...view.board.nodes, ...view.board.roads].filter(
    (s) => s.region === region,
  );
  const counts = new Map<string, number>();
  for (const p of view.players)
    counts.set(
      p.id,
      sites.reduce(
        (n, s) =>
          n +
          view.sites[s.id].slots.filter((id) => id === p.id).length +
          (p.city === s.id ? 2 : 0),
        0,
      ),
    );
  const security = (view.oripathy?.security ?? []).filter((slot) =>
    sites.some((s) => slot.startsWith(`${s.id}:`)),
  ).length;
  return { counts, security };
}

/** How much this seat loses by removing one of its influence from a site. */
function removalLoss(view: PlayerView, target: string | undefined) {
  if (!target) return 0;
  const { counts, security } = regionCounts(view, regionOf(view, target));
  const mine = counts.get(view.me) ?? 0;
  const strongest = Math.max(
    security,
    ...[...counts].filter(([id]) => id !== view.me).map(([, n]) => n),
  );
  const site = view.sites[target];
  const harvest = site?.resource ? site.amount * 0.4 : 0;
  // Losing a lead or a tie costs control; surplus or hopeless influence is cheap.
  const control = mine === strongest + 1 || mine === strongest ? 6 : 1;
  return control + harvest;
}

/** Stonehoove security counts against every player; place it to hurt the leader. */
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

export function scoreChoice(c: ChoiceContext): number | undefined {
  const { view, action, kind, id, value } = c;
  const player = me(view);
  const title = view.decision?.title ?? "";
  switch (kind) {
    case "o:entrepreneur-draft":
      return ENTREPRENEUR_VALUE[id] ?? 5;
    case "o:dilemma": {
      const who = player.oripathy?.entrepreneur ?? "";
      return DILEMMA_SIDE[who]?.[view.round] === id ? 1 : 0;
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
      if (id === "score") return view.round >= 6 ? 6 : 2;
      return 5;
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
    case "lab":
      // Rhine Lab department: engineering, then structural, then defence.
      return { "0": 2, "2": 1 }[id] ?? 0;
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
