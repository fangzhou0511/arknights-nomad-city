import { FACILITY_BY_ID, ROLE_BY_ID } from "./data.ts";
import { regionCounts } from "./bot-choices.ts";
import type { LegalAction, PlayerView, Resource } from "./types.ts";
import type { FlavorState } from "./bot-flavor.ts";
import type { PlanState } from "./bot-plans.ts";

/**
 * Bot personalities and difficulty. A persona adds preferences on top of the
 * base heuristic; it never makes an illegal or hidden-information choice.
 * During a game the bot checks each round whether its plan is progressing and
 * switches to the most workable persona after repeated stalls.
 */
export const BOT_PERSONAS = [
  "balanced",
  "aggressive",
  "conservative",
  "builder",
  "company",
] as const;
export type BotPersona = (typeof BOT_PERSONAS)[number];
export const BOT_DIFFICULTIES = ["beginner", "easy", "normal", "hard"] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];
export type BotProfile = {
  persona: BotPersona | "random";
  difficulty: BotDifficulty | "random";
};
export const DEFAULT_BOT_PROFILE: BotProfile = {
  persona: "balanced",
  difficulty: "hard",
};

export const PERSONA_INFO: Record<
  BotPersona,
  { name: string; motto: string; path: string }
> = {
  balanced: {
    name: "均衡型",
    motto: "按局面权衡资源、建设与区域",
    path: "均衡发展",
  },
  aggressive: {
    name: "侵略型",
    motto: "抢占区块，替换并移除对手影响力",
    path: "区块争夺",
  },
  conservative: {
    name: "保守型",
    motto: "稳健采集，囤积资源，少付路费",
    path: "稳健积累",
  },
  builder: {
    name: "建设型",
    motto: "优先建设设施，经营城市样式",
    path: "城市建设",
  },
  company: {
    name: "企业型",
    motto: "提升合作等级，连锁触发企业特效",
    path: "企业合作",
  },
};
export const DIFFICULTY_INFO: Record<
  BotDifficulty,
  { name: string; motto: string }
> = {
  beginner: {
    name: "新手",
    motto: "不针对真人，出手随意，每回合讲解一次自己的选择",
  },
  easy: { name: "简单", motto: "会忘用特殊行动、贪眼前收益，换路线较慢" },
  normal: { name: "普通", motto: "完整策略，势均力敌时偶尔选错" },
  hard: { name: "困难", motto: "推演本回合后续再出手，不留破绽" },
};

/** Short label such as "侵略型 · 困难"; random parts read "随机". */
export function botStyleLabel(style?: {
  persona: BotPersona | "random";
  difficulty: string;
}) {
  if (!style) return "均衡型 · 困难";
  const persona =
    style.persona === "random" ? "随机风格" : PERSONA_INFO[style.persona].name;
  const level =
    style.difficulty in DIFFICULTY_INFO
      ? DIFFICULTY_INFO[style.difficulty as BotDifficulty].name
      : "随机难度";
  return `${persona} · ${level}`;
}

/** What this seat can measure about its own plan from the public view. */
export type Progress = {
  /** Strongest opponent's public standing minus this seat's; above 0 means behind. */
  gap: number;
  influence: number;
  leads: number;
  built: number;
  enterprise: number;
  wealth: number;
};
export type BotSwitch = {
  round: number;
  from: BotPersona;
  to: BotPersona;
  reason: string;
};
/** Persisted per bot seat; serialisable and derived only from that seat's views. */
export type BotMemory = {
  persona: BotPersona;
  difficulty: BotDifficulty;
  /** Persona chosen at the start, kept to explain later switches. */
  initial: BotPersona;
  round: number;
  mark: Progress;
  strikes: number;
  switches: BotSwitch[];
  /** Quirk, grudges and remarks; missing in memories saved before them. */
  flavor?: FlavorState;
  /** Secret strategic plan, drawn once; null when the seat plays without one. */
  plan?: PlanState | null;
  /** Rounds in which a beginner seat already explained a choice. */
  taught?: number[];
  /** How often this seat chose each role so far. */
  rolesUsed?: Record<string, number>;
};

const WORTH: Record<Resource, number> = {
  rock: 1.1,
  ore: 1.5,
  iron: 1.7,
  cash: 0.4,
  prime: 6,
  score: 0,
};

function me(view: PlayerView) {
  return view.players.find((p) => p.id === view.me)!;
}
function regions(view: PlayerView) {
  return [...new Set(view.board.nodes.map((n) => n.region))];
}

/**
 * Rough public standing per player: scored points, facility points and three
 * per region led. Used to notice that a plan is losing even while it holds ground.
 */
export function standings(view: PlayerView) {
  const led = new Map<string, number>();
  for (const region of regions(view)) {
    const { counts, security } = regionCounts(view, region);
    const top = Math.max(security, ...counts.values());
    const leaders = [...counts].filter(([, n]) => n === top && n > 0);
    if (leaders.length === 1 && top > security)
      led.set(leaders[0][0], (led.get(leaders[0][0]) ?? 0) + 1);
  }
  const points = (b: { cardId: string; layers?: { cardId: string }[] }) =>
    (FACILITY_BY_ID[b.cardId]?.points ?? 0) +
    (b.layers ?? []).reduce(
      (n, l) => n + (FACILITY_BY_ID[l.cardId]?.points ?? 0),
      0,
    );
  return new Map(
    view.players.map((p) => [
      p.id,
      p.wallet.score +
        Object.values(p.built).reduce((n, b) => n + points(b), 0) +
        (led.get(p.id) ?? 0) * 3,
    ]),
  );
}

export function measure(view: PlayerView): Progress {
  const player = me(view);
  let leads = 0;
  for (const region of regions(view)) {
    const { counts, security } = regionCounts(view, region);
    const mine = counts.get(view.me) ?? 0;
    const others = [...counts]
      .filter(([id]) => id !== view.me)
      .map(([, n]) => n);
    if (mine > Math.max(security, ...others)) leads++;
  }
  const standing = standings(view);
  const own = standing.get(view.me) ?? 0;
  return {
    gap:
      Math.max(
        ...[...standing].filter(([id]) => id !== view.me).map(([, n]) => n),
      ) - own,
    influence: Object.values(view.sites).reduce(
      (n, site) => n + site.slots.filter((id) => id === view.me).length,
      0,
    ),
    leads,
    built: Object.values(player.built).reduce(
      (n, b) => n + 1 + (b.layers?.length ?? 0),
      0,
    ),
    enterprise: Object.values(player.enterprise).reduce((n, v) => n + v, 0),
    wealth: (Object.keys(WORTH) as Resource[]).reduce(
      (n, r) => n + player.wallet[r] * WORTH[r],
      0,
    ),
  };
}

/** The plan each persona follows, how it measures progress and when it may judge. */
const PLAN: Record<
  BotPersona,
  {
    progressed: (before: Progress, after: Progress) => boolean;
    stall: string;
    /** First finished round that counts toward a stall. */
    judgeFrom: number;
  }
> = {
  balanced: { progressed: () => true, stall: "", judgeFrom: 99 },
  aggressive: {
    // Holding ground counts; losing a lead or two influence means the way
    // is blocked.
    progressed: (a, b) => b.leads >= a.leads && b.influence >= a.influence - 1,
    stall: "区块争夺连续受阻",
    judgeFrom: 1,
  },
  conservative: {
    // Resources spent on facilities still count; only a shrinking stock
    // is a stall.
    progressed: (a, b) => b.wealth + b.built * 6 >= a.wealth + a.built * 6,
    stall: "资源连续没有积累",
    judgeFrom: 2,
  },
  builder: {
    // Saving up for a facility also counts as progress.
    progressed: (a, b) => b.built > a.built || b.wealth >= a.wealth + 6,
    stall: "连续没有完成建设",
    judgeFrom: 3,
  },
  company: {
    // Facilities feed enterprise effects, so new buildings also count.
    progressed: (a, b) => b.enterprise > a.enterprise || b.built > a.built,
    stall: "企业合作连续停滞",
    judgeFrom: 3,
  },
};

/** How workable each persona is right now; -Infinity means impossible. */
export function personaFit(view: PlayerView, persona: BotPersona): number {
  const player = me(view);
  switch (persona) {
    case "balanced":
      return 3;
    case "aggressive": {
      if (player.availableMarkers <= 0) return -Infinity;
      let open = 0;
      for (const region of regions(view)) {
        const { counts, security } = regionCounts(view, region);
        const mine = counts.get(view.me) ?? 0;
        const strongest = Math.max(
          security,
          ...[...counts].filter(([id]) => id !== view.me).map(([, n]) => n),
        );
        const empty = [...view.board.nodes, ...view.board.roads].some(
          (s) => s.region === region && view.sites[s.id].slots.includes(null),
        );
        if (empty && strongest - mine >= 0 && strongest - mine <= 2) open++;
      }
      return Math.min(player.availableMarkers, 6) * 0.25 + open * 0.5;
    }
    case "builder": {
      const free = 12 - Object.keys(player.built).length;
      if (free <= 0) return -Infinity;
      const affordable = view.market.filter((instance) => {
        const card = FACILITY_BY_ID[instance.split("@")[0]];
        if (!card) return false;
        const basic = (["rock", "ore", "iron", "prime"] as const).every(
          (r) => (card.cost[r] ?? 0) <= player.wallet[r],
        );
        return basic && card.cashCost <= player.wallet.cash;
      }).length;
      return affordable * 2 + Math.min(free, 4) * 0.5;
    }
    case "company":
      if (!view.expansion) return -Infinity;
      return (
        2 +
        Object.values(player.enterprise).reduce((n, v) => n + v, 0) * 0.5 +
        (view.activeEnterprises.length ? 1 : 0)
      );
    case "conservative":
      return 3.5;
  }
}

function fnv(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/** Resolves random choices once per seat, deterministically from the seed text. */
export function startMemory(
  view: PlayerView,
  profile: BotProfile,
  seed: string,
): BotMemory {
  const persona =
    profile.persona === "random"
      ? BOT_PERSONAS[1 + Math.floor(fnv(`${seed}:${view.me}:persona`) * 4)]
      : profile.persona;
  const difficulty =
    profile.difficulty === "random"
      ? // Random play is a contest: the teaching tier is only chosen on purpose.
        BOT_DIFFICULTIES[1 + Math.floor(fnv(`${seed}:${view.me}:level`) * 3)]
      : profile.difficulty;
  return {
    persona,
    difficulty,
    initial: persona,
    round: view.round,
    mark: measure(view),
    strikes: 0,
    switches: [],
  };
}

/**
 * Where a company seat goes in a game without enterprises. Going by the
 * opening position sent 49 of 56 to the aggressive path, the weakest one in
 * the base game (0.59 against the standard bot at hard, conservative 0.40),
 * so the seat draws from its seed instead, leaning conservative.
 */
function companyFallback(view: PlayerView): BotPersona {
  const roll = fnv(`${view.me}:${view.players.length}:company-fallback`);
  return roll < 0.5 ? "conservative" : roll < 0.8 ? "builder" : "aggressive";
}

function switchTo(
  view: PlayerView,
  memory: BotMemory,
  reason: string,
  forced?: BotPersona,
): BotMemory {
  const options = BOT_PERSONAS.filter((p) => p !== memory.persona)
    .map((p) => ({ p, fit: personaFit(view, p) }))
    .filter((v) => v.fit > -Infinity)
    .sort((a, b) => b.fit - a.fit);
  const to = forced ?? options[0]?.p ?? "balanced";
  return {
    ...memory,
    persona: to,
    strikes: 0,
    switches: [
      ...memory.switches,
      { round: view.round, from: memory.persona, to, reason },
    ],
  };
}

/**
 * Advances a bot's memory to the current view: checks feasibility on its
 * first decision and, once per new round, whether the last round progressed.
 */
export function reviewPlan(view: PlayerView, memory: BotMemory): BotMemory {
  let next = memory;
  if (
    personaFit(view, next.persona) === -Infinity &&
    next.persona === "company"
  )
    return switchTo(view, next, "本局没有企业扩展", companyFallback(view));
  if (view.round <= next.round) return next;
  const plan = PLAN[next.persona];
  const now = measure(view);
  const finished = view.round - 1;
  if (next.persona !== "balanced" && finished >= Math.min(plan.judgeFrom, 3)) {
    const stalled =
      finished >= plan.judgeFrom &&
      (!plan.progressed(next.mark, now) ||
        (next.persona === "aggressive" && personaFit(view, "aggressive") < 1));
    // Holding its own ground is not enough if the leader keeps pulling away.
    const losing = finished >= 3 && now.gap > 6 && now.gap >= next.mark.gap + 5;
    const strikes = stalled || losing ? next.strikes + 1 : 0;
    next = { ...next, strikes };
    const limit =
      next.difficulty === "easy" || next.difficulty === "beginner" ? 3 : 2;
    // From round 7 there is too little game left for a new plan to pay off.
    if (strikes >= limit && view.round <= 6)
      next = switchTo(
        view,
        next,
        `${losing && !stalled ? "连续被领先者拉开差距" : plan.stall} ${strikes} 回合`,
      );
  }
  return { ...next, round: view.round, mark: now };
}

/**
 * Line for the public game log when a bot changes course. The log already
 * shows the acting seat's name in front of each entry.
 */
export function switchNotice(change: BotSwitch) {
  return `${change.reason}，由${PERSONA_INFO[change.from].path}改走${PERSONA_INFO[change.to].path}`;
}

/**
 * Where a persona moves the turning points of the main-action curves:
 * explore and city in rounds and ore, deploy in markers (negative keeps
 * deploying with fewer left), shift and deployRank in rank points.
 */
export type PersonaCurves = {
  explore?: number;
  deploy?: number;
  city?: number;
  shift?: number;
  deployRank?: number;
  /** Rank points added to a city move (negative keeps the city still). */
  cityRank?: number;
  /** Rank points added to exploration. */
  exploreRank?: number;
};
export function personaCurves(
  persona: BotPersona,
  oripathy = false,
): PersonaCurves {
  switch (persona) {
    case "aggressive":
      // A light deploy lean keeps the style (about 14% of main actions are
      // deployments, against 2% for the standard bot) without the cost of
      // the earlier +8/+20, which measured 0.61–0.63 against 0.48–0.52.
      return { deploy: -3, shift: 8, deployRank: 3 };
    case "conservative":
      return { explore: 1, city: -1, deploy: 2 };
    default:
      return {};
  }
}
const EXTRA_ACTION_BONUS: Record<
  BotPersona,
  Partial<Record<string, number>>
> = {
  balanced: {},
  aggressive: { deploy: 2, shift: 2 },
  conservative: { explore: 2, city: 2 },
  builder: { build: 2 },
  company: {},
};
const ROLE_WORDS: Record<BotPersona, RegExp | null> = {
  balanced: null,
  aggressive: /影响力|移除|替换|区块/,
  conservative: /源岩|源石|异铁|金券|资源/,
  // Measured: steering the builder towards building roles cost it about 0.06
  // in average finishing place, so it picks roles like the standard bot.
  builder: null,
  company: /企业|合作等级|特效/,
};
type Leaning = Exclude<BotPersona, "balanced">;
/**
 * Which personas each dilemma side suits, by entrepreneur and round (1, 3, 5,
 * 7): A side first, then B. A persona takes its side over the measured one
 * (see DILEMMA_MODEL in bot-choices.ts), so the same entrepreneur plays
 * differently under different personas. Sides that suit no persona, or suit
 * the seat on both faces, keep the measured choice.
 */
const DILEMMA_LEANINGS: Record<string, [Leaning[], Leaning[]][]> = {
  thiago: [
    // Basic resources and cheap investment / a cash loan.
    [["conservative", "builder"], []],
    [[], []],
    [[], []],
    [[], []],
  ],
  agnes: [
    // Tactic: place once and 5 cash / place twice, one leaves at cleanup.
    [["conservative"], ["aggressive"]],
    // Resource tactic / four commands, two enterprise upgrades, remove-place.
    [["conservative"], ["company", "aggressive"]],
    // Ore and a shift after city moves / a shift-or-remove cleanup tactic.
    [["conservative"], ["aggressive"]],
    // Region ties and region score / stronger city, 4 prime, chained moves.
    [["aggressive"], ["conservative"]],
  ],
  paul: [
    [[], []],
    // Gang deployment / toll-free harvest on gang sites.
    [["aggressive"], ["conservative"]],
    // Gang region control / protected strongholds and an operative.
    [["aggressive"], ["conservative", "company"]],
    // Leftover resources score / gang regions score.
    [["conservative"], ["aggressive"]],
  ],
  martin: [
    // Exploration and blueprint swaps / moving and stacking supply.
    [["conservative"], ["builder"]],
    // Facility clusters / highest stack and a free extension.
    [[], ["builder"]],
    // Place influence and 10 cash / blueprint main action.
    [["aggressive"], ["builder"]],
    // Demolish for resources / build with prime.
    [["conservative"], ["builder"]],
  ],
  pioneer: [
    // Prime / place twice.
    [["conservative"], ["aggressive"]],
    [[], []],
    // Trade influence for prime / place twice.
    [["conservative"], ["aggressive"]],
    // Prime reserve score / controlled regions score.
    [["conservative"], ["aggressive"]],
  ],
};
/** Facility entry effects each persona reaches for when choosing what to build. */
const FACILITY_LEANINGS: Record<Leaning, string[]> = {
  aggressive: [
    "place2",
    "replace-or-place",
    "remove-move-explore",
    "free-move",
    "o-urban-place",
  ],
  conservative: [
    "rock7",
    "ore6",
    "iron4",
    "basic5",
    "adjacent-cash",
    "o-urban-cash",
    "trade",
  ],
  company: ["enterprise", "o-rhodes-office"],
  builder: [],
};
/** Exploration rewards each persona leans to, by the option text. */
const EVENT_WORDS: Record<Leaning, RegExp> = {
  aggressive: /影响力|移除|替换/,
  conservative: /源岩|源石|异铁|金券/,
  company: /企业|合作等级|特效|干员/,
  builder: /设施|建设|图纸/,
};
const ENTERPRISE_KINDS = [
  "enterprise",
  "upgrade",
  "upgrade-trigger",
  "trigger",
  "trigger-all-company",
  "o:low-trigger",
  "o:rhodes-office",
];

/** Extra score a persona gives an action on top of the base heuristic. */
export function personaBonus(
  persona: BotPersona,
  view: PlayerView,
  action: LegalAction,
  kind: string,
  id: string,
): number {
  if (persona === "balanced") return 0;
  const command = action.command;
  // Main actions follow the persona's curves (see personaCurves).
  if (command.type === "main") return 0;
  if (["o:extra-action", "garage"].includes(kind))
    return EXTRA_ACTION_BONUS[persona][id] ?? 0;
  if (command.type === "declare") return persona === "builder" ? 10 : 0;
  if (
    ["select-role", "trim", "operative-draw", "operative-retire"].includes(kind)
  ) {
    const role = ROLE_BY_ID[id];
    const words = ROLE_WORDS[persona];
    if (!role || !words) return 0;
    // Influence roles cost the aggressive seat 0.06 in the base game, where
    // the strategy sides that place influence compete with richer ones.
    if (persona === "aggressive" && !view.expansion) return 0;
    const bonus = words.test(role.strategy + role.tactic) ? 2 : 0;
    return ["trim", "operative-retire"].includes(kind) ? -bonus : bonus;
  }
  if (kind === "o:dilemma") {
    const who = view.players.find((p) => p.id === view.me)?.oripathy
      ?.entrepreneur;
    const sides = who ? DILEMMA_LEANINGS[who]?.[(view.round - 1) / 2] : null;
    if (!sides) return 0;
    const [a, b] = sides.map((s) => s.includes(persona));
    // 1.5 outweighs a small measured edge, not a clear one (see DILEMMA_MODEL).
    return a !== b && (id === "A" ? a : b) ? 1.5 : 0;
  }
  if (kind === "build") {
    const card = FACILITY_BY_ID[id.split("@")[0]];
    if (!card) return 0;
    if (persona === "builder") return 1 + card.points * 0.5;
    return FACILITY_LEANINGS[persona].includes(card.effect) ? 2 : 0;
  }
  if (kind === "event")
    return EVENT_WORDS[persona].test(action.label) ? 1.5 : 0;
  if (ENTERPRISE_KINDS.includes(kind) || kind === "company-draft")
    return persona === "company" && !["done", "skip", "no"].includes(id)
      ? 4
      : 0;
  if (
    persona === "aggressive" &&
    ["remove", "replace", "opponent", "forced-loss"].includes(kind) &&
    action.target
  ) {
    const owner =
      view.sites[action.target]?.slots[Number(id.split(":").at(-1))];
    return owner && owner !== view.me ? 5 : 0;
  }
  if (["place", "shift-to", "o:normal-place"].includes(kind) && action.target) {
    const site = view.sites[action.target];
    if (persona === "aggressive") {
      const region = [...view.board.nodes, ...view.board.roads].find(
        (s) => s.id === action.target,
      )?.region;
      const { counts, security } = regionCounts(view, region);
      const mine = counts.get(view.me) ?? 0;
      const strongest = Math.max(
        security,
        ...[...counts].filter(([o]) => o !== view.me).map(([, n]) => n),
      );
      // Fight where one more piece takes or holds the region; a region the
      // seat trails by two or more is not worth feeding.
      return strongest > 0 && strongest - mine >= -1 && strongest - mine <= 0
        ? 3
        : 0;
    }
  }
  if (kind === "harvest" && persona === "conservative" && action.target) {
    const site = view.sites[action.target];
    return site?.resource ? site.amount * WORTH[site.resource] * 0.3 : 0;
  }
  if (kind === "sell" && persona === "conservative")
    return ["done", "skip", "no"].includes(id) ? 2 : 0;
  return 0;
}
