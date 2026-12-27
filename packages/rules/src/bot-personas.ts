import { FACILITY_BY_ID, PATTERN_BY_ID, ROLE_BY_ID } from "./data.ts";
import { regionCounts } from "./bot-choices.ts";
import { dilemmaSlot, pace, roundsLeft } from "./bot-pace.ts";
import { colourFits } from "./bot-patterns.ts";
import { roleSidePreference } from "./bot-enterprise.ts";
import {
  bestStrike,
  buildNeeds,
  cityRoad,
  enterprisePatternsOut,
  ENTERPRISE_PATTERNS,
  hopsFromCity,
  inHomeRegion,
  INFLUENCE_PATTERNS,
  moveStrike,
  panelFull,
  patternLevel,
  PRODUCES,
  reachesScoreStep,
  CASH_PATTERNS,
  MARKET_CYCLERS,
  regionWorth,
  scoreStepsLost,
  sharedSite,
  siteHops,
  valuableOffers,
  regionMargin,
  regionStanding,
} from "./bot-traits.ts";
import type { LegalAction, PlayerView, Resource } from "./types.ts";
import type { FlavorState } from "./bot-flavor.ts";
import type { PlanState } from "./bot-plans.ts";

/*
 * ═══ 人机四种人设（设计者原意；改任何人格相关代码前先读这里）═══
 *
 * 来源：设计者 2026-12-09 的人设描述和当天的补充、企业型的几轮讨论。
 * 代码里各人格的倾向和权重，都应能对回下面某一条。实测会明显削弱强度的
 * 偏好已经调弱或去掉，记在各条的「实测取舍」里，不要原样加回去。
 * 强度的衡量：困难难度、带推演，对标准人机的名次比例，0.5 = 持平，越低越强。
 *
 * 【通用】
 * - 像红警的指挥官：风格和难度可以指定，也可以随机；随机风格保密，换路线或
 *   终局时揭晓。
 * - 避免「坦克指挥官遇上海图」：每回合检查路线进展。困难、普通连续 2 回合，
 *   简单连续 3 回合受挫，就改走当前最可行的风格，并在日志里公开原因；
 *   第 7 回合起不再换。
 * - 同一个企业家在不同人格下打法不同，不要一看到某个企业家就默认某种打法：
 *   - 侵略型拿到马丁，看设施里有没有移动城市、放影响力的；
 *   - 保守型拿到艾格尼丝，选能保住区块的 A/B 面和战术；
 *   - 企业型看设施和探索奖励里与企业有关的。
 * - 企业家 A/B 面按路径整体评估，例如 1A-2A、1A-2B，也可以是 1A-3B 这样的
 *   短路径。当前局势下单独一面的收益大于整条路径时，才放弃路径。
 * - 本体局（没有企业扩展）禁用企业型：不能选，随机也不会抽到。
 *
 * 【侵略型 · 区块争夺】
 * - 开局爱探索，越远越好；但路费到 2 份（6 金券）以上要掂量。代价是资源点
 *   连成一条长线，别人在线上的航道放影响力就能一直收钱。
 * - 攻击性强：移动城市能一次拆掉 2～3 个影响力，就倾向这么走；替换影响力
 *   既伤对手、自己也得利，就替换。
 * - 建设求快，急着宣告拿分。第一回合就宣告对自己有利的样式：放影响力的，
 *   以及前期能拿钱付路费的。
 * - 偏爱能多放置或替换影响力、免费移动城市的设施。
 * - 区块控制不稳，领先差距小，容易被阴。对Ⅱ级样式没兴趣。
 * - 实测取舍：
 *   - 硬拉部署倾向会明显变弱（打分里建设比部署高约 19 分），只留轻微的
 *     部署倾向；
 *   - 本体局偏好「放置影响力」类角色会掉名次，已关闭。
 *
 * 【保守型 · 稳健积累】
 * - 探索像蛛网，先把城市周围探一遍。
 * - 对航道掌控欲强，因为自己的航道免路费。只有航道的 R 区块好控制，也会去
 *   布局。
 * - 城市只为明确目标移动：控制区块、抢别人的高产资源点等。
 * - 区块经营得固若金汤：对手要两次行动才能动摇控制权，和别人的区域影响力差
 *   一般在 2 以上。
 *   - 周围探完后，影响力布在城市周围，因为真被抢了，可以把城市撞过去保住；
 *   - 离城市远的区块要抢就得放更多影响力，只考虑高价值区块（核心区 E、F）。
 * - 建造偏好能放多个影响力的设施和城市样式。替换意愿比侵略型低，除非被逼到
 *   快守不住区块。
 * - 对Ⅱ级样式兴趣不高，非常强时才做。
 * - 实测取舍（2026-12-10，各 270 局）：
 *   - 本体局一律偏好「放置影响力、航道」类角色会掉约 0.08 名次；现在只在
 *     这类角色和最优角色分差不超过 1 时才选，选角节奏和标准人机拉开，
 *     强度不变；
 *   - 影响力围城的权重加倍（城市旁 4，远处低价值区块 -2），城市周围的
 *     影响力占比从 52% 升到 58%，强度不变；
 *   - 有企业扩展时（含感染者局）原本是最强风格（名次 0.30，其余风格
 *     0.39～0.49），优势几乎全来自区块分。这时关掉角色偏好，「先探城市
 *     一圈」的加分减半。改后企业扩展局 0.37，感染者局 0.48。
 *
 * 【建设型 · 城市建设】
 * - 探索和资源点都围绕想建的设施所需的资源：缺什么，就掌控或共享对应的
 *   资源点。
 * - 想要 1～3 分的设施，分越高越想要，因为高分牌少，而且有唯一效果。
 *   - 供应区全是 0 分设施时，先用角色牌等办法把牌放走，刷新供应区；
 *   - 实在不行，建能产出所缺资源的 0 分设施铺路，但颜色要相符，不能打乱
 *     自己正在凑的样式。
 * - 共享资源点：别人探出的资源点上还有空位，就放一个影响力进去。只要对方
 *   不赶它走，它一般不替换或拔掉对方的影响力。
 * - 对Ⅱ级样式很感兴趣；Ⅱ级太弱就挑分值高的样式，哪怕特效从来不用。
 * - 区控只保自己城市所在的区块，但资源一定要够建设；城市面板快建满时，才把
 *   注意力转到区控。
 * - 实测取舍：
 *   - 偏向建造类角色掉约 0.06 名次，所以角色选择和标准人机一样；
 *   - 本体局Ⅱ级样式路线走得太多，会从 0.50 掉到 0.69，本体局已调低。
 *
 * 【企业型 · 企业合作】（只在有企业扩展的局里出现）
 * - 探索和区控与建设型相近，但非常看重企业带来的高收益。
 *   - 对企业相关的样式非常感兴趣；
 *   - 局里没有企业样式时，打法介于建设型和侵略型之间。
 * - 非常看重企业等级，升级速度和总等级都要高过其他风格。企业能给分、给至纯
 *   源石，多触发效果，就能拿到别人拿不到的收益。
 * - 优先只提升自己的路线：凯尔希、山的战术面、入场「两家企业各升一级」、
 *   宣告大型企业园让同一家升两级。玛恩纳的策略面会让所有玩家一起升级，
 *   设计者决定暂不调整它。
 * - 热衷干员特派挑企业类干员（如凯尔希）。凯尔希、玛恩纳倾向策略面和计谋
 *   配合着用；计谋挑当前收益最高的企业触发。
 * - 节奏：
 *   - 前期比别人更早升高企业，早触发高级特效，滚雪球；
 *   - 中期企业满了，慢慢做别的；
 *   - 后期单纯触发高级特效。
 * - 资源：
 *   - 企业得来的资源囤起来，也能救急，例如想移动城市但缺源石，就触发能给
 *     源石的企业；
 *   - 建设偏向能产大量资源的设施，0 分也要；
 *   - 开局有企业样式时，快速攒资源，再连续建造、宣告。
 * - 企业组合整体评估，例如富森拿钱后去约翰老妈买分，不盲猜开局。遇到没见过
 *   的自制企业，按通用估值，评估整体强度和第几级收益最大。
 * - 终局把高价值企业升满拿企业分。精算资源分：最后一回合，花掉资源掉的分比
 *   设施分多才不建。
 */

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
    motto: "远探索、移城拆点、急着宣告，区块抢到就走",
    path: "区块争夺",
  },
  conservative: {
    name: "保守型",
    motto: "围城探索，掌控航道，区块领先两个以上才安心",
    path: "稳健积累",
  },
  builder: {
    name: "建设型",
    motto: "按设施缺口找资源，钟爱Ⅱ级样式，只守城市所在区块",
    path: "城市建设",
  },
  company: {
    name: "企业型",
    motto: "冲企业等级与企业样式，囤资源、精算资源分",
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
  /** Public opportunities of the selected entrepreneur, including future choices. */
  advantages?: import("./bot-advantage.ts").EntrepreneurPlan;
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
  /** Public guest actions already requested during this lap. */
  requests?: { round: number; lap: number; ids: string[] };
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
    const { counts } = regionCounts(view, region);
    const top = Math.max(0, ...counts.values());
    const leaders = [...counts].filter(([, n]) => n === top && n > 0);
    if (leaders.length === 1)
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
    const { counts } = regionCounts(view, region);
    const mine = counts.get(view.me) ?? 0;
    const others = [...counts]
      .filter(([id]) => id !== view.me)
      .map(([, n]) => n);
    if (mine > Math.max(0, ...others)) leads++;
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
        const { counts } = regionCounts(view, region);
        const mine = counts.get(view.me) ?? 0;
        const strongest = Math.max(
          0,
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

/**
 * Personas a seat may play in this game. The company persona is banned from
 * games without enterprises: there it had no plan of its own and only fell
 * back to another persona.
 */
export function personasFor(expansion: boolean): BotPersona[] {
  return BOT_PERSONAS.filter((p) => expansion || p !== "company");
}

/** Resolves random choices once per seat, deterministically from the seed text. */
export function startMemory(
  view: PlayerView,
  profile: BotProfile,
  seed: string,
): BotMemory {
  // A company seat in a game without enterprises (an old save, a tool) is
  // drawn like a random one.
  const drawn =
    profile.persona === "random" ||
    (profile.persona === "company" && !view.expansion);
  const pool = personasFor(view.expansion).filter((p) => p !== "balanced");
  const persona = drawn
    ? pool[Math.floor(fnv(`${seed}:${view.me}:persona`) * pool.length)]
    : (profile.persona as BotPersona);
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
    if (strikes >= limit && pace(view) <= 6)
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
      // With Oripathy the many card effects crowd deployment out, so the
      // lean is a little stronger there.
      return { deploy: -3, shift: 8, deployRank: oripathy ? 4 : 3 };
    case "conservative":
      // Deploys to keep its regions safe; the city only moves for a reason
      // (see clearCityTarget), not for spare ore.
      return { explore: 1, deploy: -1 };
    case "builder":
      // Influence waits until the panel fills (see the place bonus).
      return { deploy: 4 };
    default:
      return {};
  }
}
const EXTRA_ACTION_BONUS: Record<
  BotPersona,
  Partial<Record<string, number>>
> = {
  balanced: {},
  aggressive: { deploy: 2, shift: 2, city: 1 },
  conservative: { deploy: 2, explore: 1 },
  builder: { build: 2 },
  company: { build: 1 },
};
const ROLE_WORDS: Record<BotPersona, RegExp | null> = {
  balanced: null,
  aggressive: /影响力|移除|替换|区块/,
  conservative: /放置|航道/,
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
    [["company", "builder"], []],
    [[], []],
    [[], []],
    [[], []],
  ],
  agnes: [
    // Tactic: place once and 5 cash / place twice, one leaves at cleanup.
    [["conservative"], ["aggressive"]],
    // Resource tactic / four commands, two enterprise upgrades, remove-place.
    [["builder"], ["company", "aggressive"]],
    // Ore and a shift after city moves / a shift-or-remove cleanup tactic.
    [["builder", "company"], ["aggressive"]],
    // Region ties and region score / stronger city, 4 prime, chained moves.
    [["conservative"], ["aggressive"]],
  ],
  paul: [
    [[], []],
    // Gang deployment / toll-free harvest on gang sites.
    [["aggressive"], ["builder", "company"]],
    // Gang region control / protected strongholds and an operative.
    [["aggressive"], ["conservative", "company"]],
    // Leftover resources score / gang regions score.
    [["company"], ["conservative", "aggressive"]],
  ],
  martin: [
    // Exploration and blueprint swaps / moving and stacking supply.
    [["aggressive"], ["builder"]],
    // Facility clusters / highest stack and a free extension.
    [[], ["builder"]],
    // Place influence and 10 cash / blueprint main action.
    [["aggressive", "conservative"], ["builder"]],
    // Demolish for resources / build with prime.
    [["company"], ["builder"]],
  ],
  pioneer: [
    // Prime / place twice.
    [["company"], ["aggressive", "conservative"]],
    [[], []],
    // Trade influence for prime / place twice.
    [["company"], ["aggressive", "conservative"]],
    // Prime reserve score / controlled regions score.
    [["company"], ["conservative", "aggressive"]],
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
  // Several influence at once; replacing is not its way.
  conservative: ["place2", "o-urban-place"],
  company: [
    "enterprise",
    "o-rhodes-office",
    "rock7",
    "ore6",
    "iron4",
    "basic5",
    "adjacent-cash",
    "o-urban-cash",
    "trade",
  ],
  builder: [],
};
/** Exploration rewards each persona leans to, by the option text. */
const EVENT_WORDS: Record<Leaning, RegExp> = {
  aggressive: /影响力|移除|替换/,
  conservative: /影响力|航道/,
  company: /企业|合作等级|特效|干员|源岩|源石|异铁|金券/,
  builder: /设施|建设|图纸/,
};
const ENTERPRISE_KINDS = [
  "enterprise",
  "upgrade",
  "upgrade-trigger",
  "trigger",
  "trigger-all-company",
  "o:low-trigger",
];
/** Choices where a company seat without enterprise patterns plays mixed. */
const MIXED_KINDS = [
  "build",
  "place",
  "shift-to",
  "o:normal-place",
  "remove",
  "replace",
  "city",
  "explore",
];
const PLACE_KINDS = ["place", "shift-to", "o:normal-place"];

/**
 * Whether a conservative city has somewhere worth moving: a site that takes
 * or ties a region with the city's two influence, or a rich site of its own.
 */
function clearCityTarget(view: PlayerView) {
  const city = view.players.find((p) => p.id === view.me)?.city;
  if (!city) return true;
  return view.board.roads.some(
    (road) =>
      road.nodes.includes(city) &&
      road.nodes.some((node) => {
        if (node === city) return false;
        if (view.players.some((p) => p.id !== view.me && p.city === node))
          return false;
        const site = view.sites[node];
        const margin = regionMargin(view, node);
        return (
          (margin >= -2 && margin <= 0) ||
          (!!site?.resource && site.amount * WORTH[site.resource] >= 6)
        );
      }),
  );
}

/** Extra score a persona gives an action on top of the base heuristic. */
export function personaBonus(
  persona: BotPersona,
  view: PlayerView,
  action: LegalAction,
  kind: string,
  id: string,
  gap = 0,
  priced = false,
): number {
  if (persona === "balanced") return 0;
  const own = ownBonus(persona, view, action, kind, id, gap, priced);
  // Without enterprise patterns a company seat plays between the builder
  // and the aggressive seat on the map and in its city.
  if (
    persona === "company" &&
    !enterprisePatternsOut(view) &&
    (MIXED_KINDS.includes(kind) || action.command.type === "declare")
  )
    return (
      own +
      0.5 * ownBonus("aggressive", view, action, kind, id) +
      0.5 * ownBonus("builder", view, action, kind, id)
    );
  return own;
}

/** How far below the best role a conservative seat's favoured role may score
 * in the base game and still be taken (`gap` is best minus this action). */
const ROLE_TIE = 1;
function ownBonus(
  persona: Leaning,
  view: PlayerView,
  action: LegalAction,
  kind: string,
  id: string,
  gap = 0,
  priced = false,
): number {
  const command = action.command;
  if (command.type === "main") {
    // Main actions follow the persona's curves (see personaCurves); the city
    // move also answers to what it would achieve.
    if (command.action !== "city") return 0;
    if (persona === "aggressive") {
      const strike = bestStrike(view);
      return strike >= 2 ? 4 : strike;
    }
    if (persona === "conservative") return clearCityTarget(view) ? 0 : -3;
    return 0;
  }
  // Which side of an enterprise role the company seat plays.
  if (command.type === "role" && persona === "company") {
    const side = roleSidePreference(view);
    return side && command.mode === side ? 8 : 0;
  }
  if (["o:extra-action", "garage"].includes(kind))
    return EXTRA_ACTION_BONUS[persona][id] ?? 0;
  if (command.type === "declare") {
    const pattern = command.patternId;
    const level2 = patternLevel(pattern) === 2;
    const influence = INFLUENCE_PATTERNS.includes(pattern ?? "");
    switch (persona) {
      case "aggressive":
        // In a hurry for what helps at once: influence, and early on the
        // money that pays its long explore routes.
        if (level2) return -4;
        if (influence) return 5;
        if (CASH_PATTERNS.includes(pattern ?? ""))
          return pace(view) <= 3 ? 5 : 2;
        return 1;
      case "conservative":
        return influence ? 3 : 0;
      case "builder":
        // Level II first; otherwise the pattern worth most.
        return level2
          ? 12
          : 8 + (PATTERN_BY_ID[pattern ?? ""]?.score ?? 0) * 0.5;
      case "company":
        return ENTERPRISE_PATTERNS.includes(pattern ?? "") ? 5 : 0;
    }
  }
  if (
    ["select-role", "trim", "operative-draw", "operative-retire"].includes(kind)
  ) {
    const role = ROLE_BY_ID[id];
    // A builder facing a supply of zero-point cards wants it turned over.
    if (
      persona === "builder" &&
      kind === "select-role" &&
      MARKET_CYCLERS.includes(id) &&
      valuableOffers(view).length === 0
    )
      return 3;
    const words = ROLE_WORDS[persona];
    if (!role || !words) return 0;
    // Influence roles cost the aggressive seat 0.06 in the base game, where
    // the strategy sides that place influence compete with richer ones, and
    // the conservative seat 0.08 (180 games each). The conservative seat
    // still takes one there when it is within ROLE_TIE of the best role,
    // which keeps its role timing apart from the standard bot's at no cost.
    // With the expansion the leaning made it far the strongest seat (rank
    // 0.30 against 0.39 to 0.49 for the others, 270 games each), so it is
    // off there.
    if (
      (!view.expansion &&
        (persona === "aggressive" ||
          (persona === "conservative" && gap > ROLE_TIE))) ||
      (persona === "conservative" && view.expansion)
    )
      return 0;
    const text = role.strategy + role.tactic;
    // The company seat goes out of its way for roles that raise levels in
    // the first rounds and for those that fire effects later.
    const bonus = words.test(text)
      ? persona === "company" &&
        (pace(view) <= 4 ? /提升|合作等级/ : /触发/).test(text)
        ? 4
        : 2
      : 0;
    return ["trim", "operative-retire"].includes(kind) ? -bonus : bonus;
  }
  if (kind === "o:dilemma") {
    const who = view.players.find((p) => p.id === view.me)?.oripathy
      ?.entrepreneur;
    const sides = who
      ? DILEMMA_LEANINGS[who]?.[(dilemmaSlot(view) - 1) / 2]
      : null;
    if (!sides) return 0;
    const [a, b] = sides.map((s) => s.includes(persona));
    // 1.5 outweighs a small measured edge, not a clear one (see DILEMMA_MODEL).
    return a !== b && (id === "A" ? a : b) ? 1.5 : 0;
  }
  if (kind === "build") {
    const card = FACILITY_BY_ID[id.split("@")[0]];
    if (!card) return 0;
    if (persona === "builder") {
      // Higher points pull harder. A facility that yields what the valuable
      // cards still need comes next, even at no points, and so does any
      // producer when nothing worth points is on offer; never one whose
      // colour would break the seat's own pattern.
      const cell = Number(id.split(":")[1]);
      const fits = colourFits(view, card.id, cell);
      const produces = PRODUCES[card.effect] ?? [];
      const needs = buildNeeds(view);
      const paving =
        produces.some((r) => (needs[r] ?? 0) >= 1) ||
        (produces.length > 0 && valuableOffers(view).length === 0);
      return 1 + ([0, 1, 2.5, 4][card.points] ?? 4) + (paving && fits ? 3 : 0);
    }
    if (!priced && persona === "company" && roundsLeft(view) <= 1) {
      // Last round: a build is still worth it unless the resources spent
      // cost more final points than the facility brings.
      const lost = scoreStepsLost(view, action.label);
      if (lost > card.points) return -3 * (lost - card.points);
    }
    if (persona === "company")
      return ["enterprise", "o-rhodes-office"].includes(card.effect)
        ? 4
        : FACILITY_LEANINGS.company.includes(card.effect)
          ? 2
          : 0;
    return FACILITY_LEANINGS[persona].includes(card.effect) ? 2 : 0;
  }
  if (kind === "event")
    return EVENT_WORDS[persona].test(action.label) ? 1.5 : 0;
  if (ENTERPRISE_KINDS.includes(kind) || kind === "company-draft") {
    if (persona !== "company" || ["done", "skip", "no"].includes(id)) return 0;
    // Levels are filled up before the game ends.
    return pace(view) >= 6 && kind !== "trigger" ? 6 : 4;
  }
  if (kind === "explore" && action.target) {
    const hops = hopsFromCity(view, action.target);
    // The aggressive seat reaches as far as it can pay for, thinking twice
    // about two tolls or more; the conservative one combs the ground around
    // its city first, half as keenly with the expansion, where the ring was
    // worth 0.04 of its lead.
    if (persona === "aggressive") {
      const toll = Number(/路费 (\d+)/.exec(action.label)?.[1] ?? 0);
      return Math.min(4, hops - 1) - (toll >= 6 ? 2 + (toll - 6) * 0.5 : 0);
    }
    if (persona === "conservative")
      return (
        (hops <= 1 ? 3 : hops === 2 ? 1.5 : hops >= 4 ? -2 : 0) *
        (view.expansion ? 0.5 : 1)
      );
    return 0;
  }
  if (kind === "city" && action.target) {
    const road = id.split(":")[0];
    if (persona === "aggressive")
      return 2.5 * moveStrike(view, road, action.target);
    if (persona === "conservative") {
      const margin = regionMargin(view, action.target);
      const site = view.sites[action.target];
      return (margin >= -2 && margin <= 0) ||
        (site?.resource && site.amount * WORTH[site.resource] >= 6)
        ? 2
        : 0;
    }
    if (persona === "builder") {
      const site = view.sites[action.target];
      return site?.resource && (buildNeeds(view)[site.resource] ?? 0) > 0
        ? 2
        : 0;
    }
    return 0;
  }
  if (
    ["remove", "replace", "opponent", "forced-loss"].includes(kind) &&
    action.target
  ) {
    const owner =
      view.sites[action.target]?.slots[Number(id.split(":").at(-1))];
    if (!owner || owner === view.me) return 0;
    if (persona === "aggressive") return 5;
    // A builder shares resource sites and leaves rivals there alone unless
    // provoked (grudges add their own pull).
    if (persona === "builder" && view.sites[action.target]?.resource) return -3;
    // Only to save a region it is about to lose or win.
    if (persona === "conservative" && ["remove", "replace"].includes(kind)) {
      const margin = regionMargin(view, action.target);
      return margin >= -1 && margin <= 1 ? 1 : -3;
    }
    return 0;
  }
  if (PLACE_KINDS.includes(kind) && action.target) {
    const { mine, strongest } = regionStanding(view, action.target);
    const margin = mine - strongest;
    switch (persona) {
      case "aggressive":
        // Fight where a rival holds the region and one more piece takes or
        // ties it; a lead is left thin, a region two behind is not worth it.
        return strongest > 0 && margin >= -1 && margin <= 0 ? 3 : 0;
      case "conservative": {
        // Deepen the regions it already holds or contests until the lead is
        // two or more, rather than spreading. Pieces go around the city,
        // where a city move can still rescue them; far away only in the
        // richer regions, and the road-only region is easy to hold. The
        // ring weighs double what it did (4 next to the city, -2 far off in
        // a poor region), which put 58% of its pieces there instead of 52%
        // at the same strength.
        const hops = siteHops(view, action.target);
        const worth = regionWorth(view, action.target);
        const depth =
          mine > 0 && margin >= -1 && margin <= 1
            ? 4
            : margin >= 2
              ? -2
              : mine === 0
                ? -1
                : 0;
        const reach =
          hops <= 1 ? 4 : hops === 2 ? 1 : worth.points >= 4 ? 0 : -2;
        return (
          depth +
          reach +
          (worth.roadsOnly ? 2 : 0) +
          (cityRoad(view, action.target) ? 1 : 0)
        );
      }
      case "builder": {
        // Joins a resource site a rival opened when there is room, above
        // all one yielding what it needs.
        const site = view.sites[action.target];
        const share =
          site?.resource && sharedSite(view, action.target)
            ? (buildNeeds(view)[site.resource] ?? 0) > 0
              ? 3
              : 1.5
            : 0;
        if (panelFull(view))
          return share + (margin >= -1 && margin <= 1 ? 2 : 0);
        return share || (inHomeRegion(view, action.target) ? 2 : -1);
      }
      default:
        return 0;
    }
  }
  if (kind === "harvest" && action.target) {
    if (priced && roundsLeft(view) <= 1) return 0;
    const site = view.sites[action.target];
    if (!site?.resource) return 0;
    if (persona === "company")
      return (
        site.amount * WORTH[site.resource] * 0.3 +
        // In the last round, reaching the next resource score step counts.
        (roundsLeft(view) <= 1 &&
        reachesScoreStep(view, site.resource, site.amount)
          ? 2
          : 0)
      );
    if (persona === "builder")
      return (buildNeeds(view)[site.resource] ?? 0) > 0 ? 1.5 : 0;
    return 0;
  }
  // A builder with nothing worth points on offer sends zero-point cards
  // away to draw new ones.
  if (
    persona === "builder" &&
    ["market-remove", "o:market-bottom"].includes(kind) &&
    id !== "skip"
  ) {
    const card = FACILITY_BY_ID[id.split("@")[0]];
    if (card && valuableOffers(view).length === 0)
      return card.points === 0 ? 4 : -4;
  }
  if (kind === "sell" && persona === "company")
    return ["done", "skip", "no"].includes(id) ? 2 : 0;
  return 0;
}
