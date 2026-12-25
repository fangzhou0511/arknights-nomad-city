/**
 * The words on a card read as blocks. Only sentences understood from end to
 * end count: half a sentence would be another effect than the one written.
 */
import type {
  Block,
  Choice,
} from "../../../../packages/rules/src/mods/blocks.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import { alsoHere, settleSide, sidePath, type SideOf } from "./dilemma.ts";
import { at, put, RECIPES } from "./model.ts";
import { headOf, looseOf, type SkillType } from "./skills.ts";

export type Reading = {
  blocks: Block[];
  /** Sentences nothing was made of, as they were written. */
  unread: string[];
  /** Words before an effect that only name it, such as 「轨道轰炸，」. */
  names: string[];
  /** Sentences that say what kind of skill they are, such as 「快速行动：」. */
  skills: {
    said: string;
    type: SkillType;
    blocks: Block[];
    /** What the head of the sentence asks, such as the kind of facility. */
    asked?: string;
    /** 「每累计 2 次」. */
    every?: number;
  }[];
};
export type ReadOptions = {
  /** One side of a dilemma, which may have several skills. */
  sided?: boolean;
  /** The tactic of a role card, which may stay on the table or be used up. */
  tactic?: boolean;
  /** 「收尾」 without 「本回合」 can only mean this once. */
  once?: boolean;
  /** Questions of the card such as 「手里有牌」, by their words. */
  asks?: Map<string, string>;
};

const DIGITS = "零一二三四五六七八九";
const N = "(\\d{1,3}|[一二两三四五六七八九十]{1,3})";
function number(text: string): number {
  if (/^\d+$/.test(text)) return Number(text);
  const one = (c: string) => (c === "两" ? 2 : DIGITS.indexOf(c));
  const ten = text.indexOf("十");
  if (ten < 0) return text.length === 1 ? one(text) : NaN;
  return (
    (ten ? one(text[0]) : 1) * 10 +
    (ten < text.length - 1 ? one(text[ten + 1]) : 0)
  );
}
const RES: Record<string, string> = {
  ...Object.fromEntries(Object.entries(RESOURCE_NAMES).map(([k, v]) => [v, k])),
  分数: "score",
  分: "score",
};
const RES_NAME = Object.keys(RES)
  .sort((a, b) => b.length - a.length)
  .join("|");
const ONE_RES = `${N}(?:个|点|张)?(${RES_NAME})`;
/** 「2源岩、1源石和1分」 */
const RES_LIST = `${ONE_RES}(?:(?:、|和|与|及|，)${ONE_RES})*`;
function amounts(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [, n, name] of text.matchAll(RegExp(ONE_RES, "g")))
    out[RES[name]] = (out[RES[name]] ?? 0) + number(n);
  return out;
}

const EVERYONE = "所有玩家|每位玩家|每名玩家|每个玩家|所有人|每人";
const RIVALS =
  "所有对手|每位对手|每名对手|每个对手|其他玩家|所有其他玩家|各对手|其余玩家";
const whom = (text?: string) =>
  !text
    ? {}
    : { who: RegExp(`^(?:${RIVALS})$`).test(text) ? "others" : "fromMe" };
const WHOSE = "自己的?|己方的?|你的|对手的?|任意玩家的|任何人的|任意|任何";
const owner = (...found: (string | undefined)[]) => {
  const v = found.find(Boolean);
  return !v || /^任/.test(v)
    ? undefined
    : v.startsWith("对手")
      ? "opponent"
      : "self";
};
/** A number that says nothing new stays away, as in a block just added. */
const count = (...found: (string | undefined)[]) => {
  const v = found.find(Boolean);
  const n = v ? number(v) : 1;
  return n === 1 ? {} : { count: n };
};
const some = (field: string, v: unknown) =>
  v === undefined ? {} : { [field]: v };
const times = (n: string | undefined, block: Block): Block[] =>
  !n || number(n) === 1
    ? [block]
    : [{ do: "repeat", times: number(n), body: [block] }];
/** The places on the map a text speaks of. */
const PLACES: Record<string, string> = {
  资源点: "nodes",
  航道: "roads",
  区块: "regions",
};
const PLACE = "(资源点|航道)";
/** 「选一处，把那里的影响力全部移除」, with what lies next to it if said. */
function clearOut(what: string, whose?: string, beside?: string) {
  // Next to a point lie roads, and next to a road its two points.
  const next = { 资源点: "航道", 航道: "资源点" }[what];
  if (beside && beside !== next) return null;
  const sites = (p: string) =>
    what === "区块"
      ? `${p}.regionSites`
      : beside
        ? `[${p}] + ${p}.${what === "资源点" ? "roadsOf" : "ends"}`
        : `[${p}]`;
  const there = (p: string) =>
    `influence('${owner(whose) ?? "any"}', ${sites(p)})`;
  return [
    {
      do: "choose",
      title: `选择一${what === "航道" ? "条" : "个"}${what}`,
      options: [
        {
          each: `filter(${PLACES[what]}, p => any(${there("p")}))`,
          as: "place",
          label: `{place}：移除 {count(${there("place")})} 个影响力`,
          ...(what === "区块" ? {} : { target: "place" }),
          then: [
            {
              do: "each",
              in: there("place"),
              as: "slot",
              body: [{ do: "removeAt", slot: "slot" }],
            },
          ],
        },
      ],
    },
  ];
}
/** Again and again the same question, so that it is asked for both. */
const recipe = (label: string) =>
  structuredClone(RECIPES.find((r) => r.label === label)!.blocks);

type Rule = [pattern: string, make: (m: string[]) => Block[] | null];
const SUBJECT = `(${RIVALS}|${EVERYONE})?(?:各自?|分别)?`;
const LEVELS = `(?:${N}级)?(?:的?合作等级)?(?:${N}级|${N}次)?`;
const COMPANY = "(?:合作)?企业";
/** One step each; the longer wording always goes first. */
const RULES: Rule[] = [
  // 资源
  [
    `(?:${SUBJECT})(?:获得|得到|得)(?:合计|任意|自选)${N}个(?:任意的?)?基础资源`,
    (m) => [{ do: "allocate", count: number(m[2]), ...whom(m[1]) }],
  ],
  [
    `(?:${SUBJECT})(?:获得|得到|得)${N}个任意的?基础资源`,
    (m) => [{ do: "allocate", count: number(m[2]), ...whom(m[1]) }],
  ],
  [`自选${N}个基础资源`, (m) => [{ do: "allocate", count: number(m[1]) }]],
  [
    `(?:${SUBJECT})(?:获得|得到|得)(${RES_LIST})`,
    (m) => [{ do: "gain", res: amounts(m[2]), ...whom(m[1]) }],
  ],
  [
    `(?:选择)?(?:1|一)(?:名|位|个)对手(?:，)?(?:令其|让其|使其|其)?(?:获得|得到|得)(${RES_LIST})`,
    (m) => {
      const [block] = recipe("选一名对手");
      block.options[0].then = [
        { do: "gain", res: amounts(m[1]), who: "rival" },
      ];
      return [block];
    },
  ],
  [
    `(?:支付|花费)(?:合计|任意)${N}个(?:任意的?)?基础资源`,
    (m) => [{ do: "payBasic", count: number(m[1]) }],
  ],
  [`(?:支付|花费|付)(${RES_LIST})`, (m) => [{ do: "pay", res: amounts(m[1]) }]],
  [`失去${N}(?:分数|分)`, (m) => [{ do: "pay", res: { score: number(m[1]) } }]],
  // 影响力
  [
    `(?:选择?(?:一|1)[个条处](资源点|航道|区块)，?(?:并|然后)?)(?:移除|清空)(?:(?:[该此其它]|这[个条处])?(资源点|航道|区块)?)(?:[和与及]其?相邻的?(?:所有|全部)?${PLACE})?(?:[上中内里])?的?(?:所有|全部)(${WHOSE})?影响力`,
    (m) => (m[2] && m[2] !== m[1] ? null : clearOut(m[1], m[4], m[3])),
  ],
  [
    `(?:移除|清空)(?:一|1)[个条处](资源点|航道|区块)(?:[和与及]其?相邻的?(?:所有|全部)?${PLACE})?(?:[上中内里])?的?(?:所有|全部)(${WHOSE})?影响力`,
    (m) => clearOut(m[1], m[3], m[2]),
  ],
  [
    `在(?:任意)?(?:(一|1)[个条])?${PLACE}上?放置(?:${N}[次个])?(?:自己的)?影响力`,
    (m) =>
      // On one place all of them would have to go to the same.
      m[1] && m[3] && number(m[3]) > 1
        ? null
        : [{ do: "place", ...count(m[3]), at: PLACES[m[2]] }],
  ],
  [
    `在(?:你|自己)的?(?:移动)?城市所在的?资源点上?放置(?:${N}[次个])?(?:自己的)?影响力`,
    (m) => [{ do: "place", ...count(m[1]), at: "[me.city]" }],
  ],
  [
    `移除${PLACE}上?的?(?:${N}[次个])?(${WHOSE})?影响力`,
    (m) => [
      {
        do: "remove",
        ...count(m[2]),
        ...some("whose", owner(m[3])),
        at: PLACES[m[1]],
      },
    ],
  ],
  [
    `(?:放置或移除|移除或放置)(?:${N}[次个])?影响力(?:，?(?:执行)?${N}次)?`,
    (m) => [{ do: "placeOrRemove", ...count(m[1], m[2]) }],
  ],
  [
    `执行${N}次[：，]?(?:放置或移除|移除或放置)影响力`,
    (m) => [{ do: "placeOrRemove", ...count(m[1]) }],
  ],
  [
    `(?:${SUBJECT})放置?(?:${N}[次个])?(?:自己的)?(?:${N}个)?影响力(?:${N}次)?`,
    (m) => [{ do: "place", ...count(m[2], m[3], m[4]), ...whom(m[1]) }],
  ],
  // The rest of an everyday turn of phrase: 「所有玩家各放置一个」.
  [
    `(?:${SUBJECT})放置${N}个(?!标记)`,
    (m) => [{ do: "place", ...count(m[2]), ...whom(m[1]) }],
  ],
  [
    `移除(${WHOSE})?(?:${N}[次个])?(${WHOSE})?(?:${N}个)?影响力(?:${N}次)?`,
    (m) => [
      {
        do: "remove",
        ...count(m[2], m[4], m[5]),
        ...some("whose", owner(m[1], m[3])),
      },
    ],
  ],
  [
    `移动(${WHOSE})?(?:${N}[次个])?(${WHOSE})?(?:${N}个)?影响力(?:${N}次)?`,
    (m) => {
      const by = owner(m[1], m[3]);
      return /^任/.test(m[1] || m[3] || "")
        ? null
        : [
            {
              do: "shift",
              ...count(m[2], m[4], m[5]),
              ...some("whose", by === "self" ? undefined : by),
            },
          ];
    },
  ],
  [
    `替换(?:${N}[次个])?影响力(?:${N}次)?`,
    (m) => [{ do: "replace", ...count(m[1], m[2]) }],
  ],
  ["(?:将|把)?(?:一|1)条航道改造?[为成]公路", () => [{ do: "publicRoad" }]],
  // 企业
  [
    `(?:选择(?:一|1)家${COMPANY}，?)?提升并触发(?:(?:同一|一|1)家${COMPANY}|它)?`,
    () => [{ do: "upgradeTrigger" }],
  ],
  [
    `(?:选择(?:一|1)家${COMPANY}，?)提升1级并触发(?:它)?`,
    () => [{ do: "upgradeTrigger" }],
  ],
  [
    `所有玩家(?:一起)?提升同一家${COMPANY}${LEVELS}`,
    (m) => [{ do: "upgrade", ...count(...m.slice(1)), all: true }],
  ],
  [
    `(?:${SUBJECT})(?:选择(?:一|1)家${COMPANY}，?提升|提升(?:同?一|1)家${COMPANY})${LEVELS}`,
    (m) => [{ do: "upgrade", ...count(...m.slice(2)), ...whom(m[1]) }],
  ],
  [
    `(?:${SUBJECT})选择(?:一|1)家${COMPANY}，?触发${N}次其?已解锁的?(?:企业)?特效`,
    (m) => times(m[2], { do: "trigger", ...whom(m[1]) }),
  ],
  [
    `(?:${SUBJECT})选择(?:一|1)家${COMPANY}，?触发(?:其(?:(?:一|1)个)?(?:已解锁的?)?(?:企业)?特效)?`,
    (m) => [{ do: "trigger", ...whom(m[1]) }],
  ],
  [
    `(?:${SUBJECT})触发(?:${N}[次个家])?(?:已解锁的)?${COMPANY}(?:的?(?:(?:一|1)个)?(?:已解锁的?)?特效)?(?:${N}次)?`,
    (m) => times(m[2] || m[3], { do: "trigger", ...whom(m[1]) }),
  ],
  // 城市和行动
  ["执行(?:一|1)次建设|建设(?:一|1)[次张座](?:设施)?", () => [{ do: "build" }]],
  ["免费移动城市", () => [{ do: "city", free: true }]],
  ["移动(?:一次)?城市", () => [{ do: "city" }]],
  ["(?:执行(?:一|1)次)?探索(?:一次|1次)?", () => [{ do: "explore" }]],
  ["(?:执行(?:一|1)次)?采集(?:一次|1次)?", () => [{ do: "harvest" }]],
  [
    "(?:本[轮回合]+)?额外执行(?:一|1)次(?:非特殊)?主要行动",
    () => [{ do: "extraMain" }],
  ],
  ["执行(?:一|1)次主要行动", () => [{ do: "actNow" }]],
  ["(?:进行(?:一|1)次)?干员特派", () => [{ do: "operative" }]],
  ["(?:下[一1]?回合)?成为起始玩家", () => [{ do: "firstPlayer" }]],
  ["洗混(?:设施)?牌堆", () => [{ do: "shuffleDeck" }]],
  ["(?:洗回并)?重抽(?:设施)?供应区?", () => [{ do: "refreshMarket" }]],
  ["拆掉(?:自己)?城市[里的中]*(?:一|1)张设施", () => [{ do: "demolish" }]],
  ["(?:多|额外)建(?:一|1)座核心指挥塔", () => [{ do: "addCore" }]],
  [
    "(?:从弃牌区)?收回(?:至多)?(?:一|1)张(?:角色弃牌|弃牌|角色牌)",
    () => recipe("收回一张弃牌"),
  ],
];
const compiled = RULES.map(
  ([pattern, make]) => [RegExp(pattern, "y"), make] as const,
);
const FILLER =
  /(?:立刻|立即|马上|然后|随后|接着|之后|最后|依次|同时|并且|此外|另外|再|并|你|，|、|(?<=，)(?:以|来))+/y;
/** What may stand behind a step for it to be over. */
const OVER = /(?=$|，|、|并|再|然后|随后|或)/y;

/** A sentence being read: `text` has no blanks, `i` is where it has got to. */
class Reader {
  i = 0;
  text: string;
  opts: ReadOptions;
  constructor(text: string, opts: ReadOptions) {
    this.text = text;
    this.opts = opts;
  }
  take(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.i;
    const found = pattern.exec(this.text);
    if (found) this.i += found[0].length;
    return found;
  }
  get done() {
    return this.i >= this.text.length;
  }
  /** One step, or `null` with the place unchanged. */
  step(): Block[] | null {
    const from = this.i;
    let best: { end: number; blocks: Block[] } | null = null;
    for (const [pattern, make] of compiled) {
      this.i = from;
      const m = this.take(pattern);
      if (!m) continue;
      OVER.lastIndex = this.i;
      if (!OVER.test(this.text)) continue;
      const blocks = make([...m]);
      if (blocks && (!best || this.i > best.end))
        best = { end: this.i, blocks };
    }
    this.i = best?.end ?? from;
    return best?.blocks ?? null;
  }
  /** Steps up to the end of the sentence. */
  steps(): Block[] | null {
    const out: Block[] = [];
    while (!this.done) {
      this.take(FILLER);
      if (this.done) break;
      const from = this.i;
      const next = this.special() ?? this.step();
      if (!next) return null;
      const first = this.text.slice(from, this.i);
      const all: [string, Block[]][] = [[first, next]];
      while (this.take(/，?(?:或者?|或是)/y)) {
        const start = this.i;
        const other = this.step();
        if (!other) return null;
        all.push([this.text.slice(start, this.i), other]);
      }
      if (all.length > 1) out.push(oneOf(all));
      else out.push(...next);
    }
    return out.length ? out : null;
  }
  /** Turns of phrase that hold the rest of the sentence. */
  special(): Block[] | null {
    const from = this.i;
    const rest = (): Block[] | null => {
      const inner = this.steps();
      if (!inner) this.i = from;
      return inner;
    };
    if (
      this.take(
        this.opts.once
          ? /(?:本回合)?收尾[时阶段，：]*/y
          : /本回合收尾[时阶段，：]*/y,
      )
    ) {
      const body = rest();
      return body && [{ do: "later", body }];
    }
    let m = this.take(RegExp(`(?:执行|重复)${N}次[：:]`, "y"));
    if (m) {
      const body = rest();
      return body && [{ do: "repeat", times: number(m[1]), body }];
    }
    if (this.take(/(?:如果|若|当)/y)) {
      const test = this.question();
      const then = test && rest();
      if (!then) this.i = from;
      return test && then ? [{ do: "if", if: test, then }] : null;
    }
    m = this.take(
      RegExp(`可以?(?:支付|花费|付)(${RES_LIST})(?:，|来|以|：|后)`, "y"),
    );
    if (m) {
      const res = amounts(m[1]);
      const then = rest();
      if (!then || "score" in res) {
        this.i = from;
        return null;
      }
      return [
        {
          do: "choose",
          title: `是否支付${spaced(m[1])}？`,
          options: [
            {
              label: spaced(`支付${m[1]}`),
              when: Object.entries(res)
                .map(([k, n]) => `me.${k} >= ${n}`)
                .join(" && "),
              then: [{ do: "pay", res }, ...then],
            },
            skip(),
          ],
        },
      ];
    }
    if (
      this.take(
        /可以?(?=放|移|替|提|触|建|免费|采|探|收回|拆|额外|获得|成为|重抽|洗)/y,
      )
    ) {
      const start = this.i;
      const then = this.step();
      if (!then) {
        this.i = from;
        return null;
      }
      const label = spaced(this.text.slice(start, this.i));
      return [
        {
          do: "choose",
          title: `是否${label}？`,
          options: [{ label, then }, skip()],
        },
      ];
    }
    if (this.opts.tactic) {
      m = this.take(
        RegExp(
          `(?:持续|留场)(?:，?(?:至多)?放?(?:至多)?${N}个标记)?(?=$|，)`,
          "y",
        ),
      );
      if (m) return [{ do: "stay", marks: m[1] ? number(m[1]) : 0 }];
      if (this.take(/一次性|(?:将?[此本]牌)?(?:用后)?放回游戏盒|用后移出游戏/y))
        return [{ do: "retire" }];
    }
    return null;
  }
  /** 「有 3 金券」, or one of the questions offered for a condition. */
  question(): string | null {
    const end = /(?:的时候|时|的话)?(?:，|：|则|就)/g;
    end.lastIndex = this.i;
    const found = end.exec(this.text);
    if (!found) return null;
    const said = this.text.slice(this.i, found.index);
    this.i = found.index + found[0].length;
    const have = RegExp(
      `^(?:你|自己|我)?(?:有|持有)?(?:至少)?${ONE_RES}(?:以上|或更多)?$`,
    ).exec(said);
    if (have && /有|至少|以上|更多/.test(said))
      return `me.${RES[have[2]]} >= ${number(have[1])}`;
    const bare = (v: string) => v.replace(/^(?:你|我|自己)的?/, "");
    for (const [words, text] of this.opts.asks ?? [])
      if (bare(words) === bare(said)) return text;
    return null;
  }
}
const skip = (): Choice => ({ label: "不执行", idle: true, then: [] });
/** Puts the blanks back between a number and what it counts. */
const spaced = (text: string) =>
  text
    .replace(/(?<=[^\d\s、，])(?=\d)/g, " ")
    .replace(/(?<=\d)(?=[^\d\s])/g, " ")
    .trim();
const oneOf = (all: [string, Block[]][]): Block => ({
  do: "choose",
  title: "选择一项",
  options: all.map(([label, then]) => ({ label: spaced(label), then })),
});

/**
 * A name in front of the effect: short, and without a word that could be a
 * part of the rule. When in doubt it is none, and the sentence stays unread.
 */
const NAME =
  /^(?![^，：]*(?:[放移除替换提升触发获得支付失去建设采探收抽取洗拆选执改加减让给拿用每若当时可不能只前后次个张各全所对手谁我你其这该此本]|玩家|回合|企业|城市|影响|资源|设施|角色|行动|如果|一次))([^，。；：\d]{2,10})[，：]/;

/** Words of the rules, put into a text as they are; `true` if in bold. */
export const TERMS: [word: string, bold: boolean][] = [
  ["资源点", true],
  ["航道", true],
  ["相邻航道", true],
  ["区块", false],
  ["十字相邻", true],
  ["免费", true],
  ["入场效果", true],
  ["收尾阶段", true],
  ["每回合一次", true],
];
/** What the buttons beside a text put into it: a label, words and a sign. */
export const PHRASES: {
  group: string;
  items: [label: string, words: string, sign?: string][];
}[] = [
  {
    group: "影响力",
    items: [
      ["放置", "放置 1 个影响力", "放置"],
      ["移除", "移除 1 个影响力", "移除"],
      ["移动", "移动 1 个影响力", "移动"],
      ["替换", "替换 1 个影响力", "替换"],
      ["放置或移除", "放置或移除 1 个影响力"],
      ["移除对手的", "移除对手的 1 个影响力"],
    ],
  },
  {
    group: "地图",
    items: [
      ["在资源点放置", "在资源点放置 1 个影响力"],
      ["在航道放置", "在航道放置 1 个影响力"],
      ["清空资源点", "选择一个资源点，移除该资源点的所有影响力"],
      ["清空航道", "选择一条航道，移除该航道的所有影响力"],
      [
        "清空资源点和相邻航道",
        "选择一个资源点，移除该资源点和相邻航道的所有影响力",
      ],
    ],
  },
  {
    group: "资源",
    items: [
      ["得金券", "获得 5 金券", "金券"],
      ["得源岩", "获得 1 源岩", "源岩"],
      ["得源石", "获得 1 源石", "源石"],
      ["得异铁", "获得 1 异铁", "异铁"],
      ["得至纯源石", "获得 1 至纯源石", "至纯源石"],
      ["得基础资源", "获得 1 个任意基础资源"],
      ["得分", "获得 1 分", "分"],
      ["付金券", "支付 3 金券"],
      ["付钱换效果", "可以支付 3 金券，获得 1 分"],
    ],
  },
  {
    group: "企业",
    items: [
      ["提升企业", "提升一家企业 1 级", "提升"],
      ["触发企业", "触发 1 个企业特效", "触发"],
      ["提升并触发", "提升并触发一家企业"],
    ],
  },
  {
    group: "行动",
    items: [
      ["移动城市", "免费移动城市", "城市移动"],
      ["建设", "执行一次建设", "建设"],
      ["探索", "执行一次探索"],
      ["采集", "执行一次采集"],
      ["干员特派", "进行一次干员特派"],
      ["收回弃牌", "收回一张角色弃牌"],
      ["再来一次主要行动", "额外执行一次主要行动"],
      ["当起始玩家", "成为起始玩家"],
      ["铺公路", "将一条航道改造为公路", "公路"],
    ],
  },
];

const tidy = (text: string) =>
  text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/,/g, "，")
    .replace(/:/g, "：")
    .replace(/\s+/g, "");
/** Reads what a card says, sentence by sentence. */
export function readText(text: string, opts: ReadOptions = {}): Reading {
  const blocks: Block[] = [];
  const unread: string[] = [];
  const names: string[] = [];
  const skills: Reading["skills"] = [];
  const whole = (said: string): Block[] | null => {
    // 「犹疑 · …」 is the name of the side, 「入场：…」 when it happens.
    const bare = tidy(said)
      .replace(/^[^，。；：\d]{1,8}·/, "")
      .replace(/^(?:入场|建设时|策略|计谋|立即)：/, "");
    const list = /^(?:二选一|选择一项|选一项|任选一项)[：，]?(.+)$/.exec(bare);
    if (list) {
      const parts = list[1].split(/；|(?:，)?或者?/).filter(Boolean);
      const all = parts.map(
        (p) => [p, new Reader(p, opts).steps()] as [string, Block[] | null],
      );
      return all.length > 1 && all.every(([, v]) => v)
        ? [oneOf(all as [string, Block[]][])]
        : null;
    }
    const steps = new Reader(bare, opts).steps();
    const name = steps ? null : NAME.exec(bare);
    if (!name) return steps;
    const named = new Reader(bare.slice(name[0].length), opts).steps();
    if (named) names.push(name[1]);
    return named;
  };
  for (const sentence of text.split(/[。\n！]/)) {
    const head =
      opts.sided && headOf(sentence.replace(/^\s*[^，。；：\d]{1,8}·\s*/, ""));
    if (head) {
      const own = readText(head.rest, { asks: opts.asks });
      if (own.blocks.length && !own.unread.length)
        skills.push({
          said: sentence.trim(),
          type: head.type,
          blocks: own.blocks,
          ...(head.only ? { asked: head.only } : {}),
          ...(head.every ? { every: head.every } : {}),
        });
      else unread.push(sentence.trim());
      continue;
    }
    // A colon opens a list: its parts only make sense together.
    const parts =
      /[：:]/.test(sentence.replace(/^\s*(?:入场|建设时|立即)\s*[：:]/, "")) ||
      /二选一|选一项|选择一项/.test(sentence)
        ? [sentence]
        : sentence.split(/[；;]/);
    for (const part of parts) {
      if (!tidy(part)) continue;
      const found = whole(part);
      if (found) blocks.push(...found);
      else unread.push(part.trim());
    }
  }
  // A card leaves the table, or stays on it, once all else is done.
  const last = (b: Block) => (b.do === "stay" || b.do === "retire" ? 1 : 0);
  return {
    blocks: blocks.sort((a, b) => last(a) - last(b)),
    unread,
    names,
    skills,
  };
}

/** The same effect, whether or not a field says what goes without saying. */
export function sameBlocks(a: unknown, b: unknown): boolean {
  const plain = (v: any): any =>
    Array.isArray(v)
      ? v.map(plain)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .filter(
                ([k, x]) =>
                  x !== undefined &&
                  x !== "" &&
                  x !== false &&
                  k !== "memo" &&
                  k !== "fold" &&
                  !(k === "count" && x === 1 && v.do !== "allocate"),
              )
              .sort(([x], [y]) => (x < y ? -1 : 1))
              .map(([k, x]) => [k, plain(x)]),
          )
        : v;
  return JSON.stringify(plain(a ?? [])) === JSON.stringify(plain(b ?? []));
}

/** One stretch of a card's text and the effect it stands for. */
export type Link = {
  /** Where the blocks are, or would be. */
  path: string;
  text: string;
  opts: ReadOptions;
  side?: SideOf;
};
/** What the text at a place stands for; empty for texts without an effect. */
export function linksOf(
  def: ModuleDef,
  path: string,
  text: string,
  asks?: Map<string, string>,
): Link[] {
  const role = /^(roles\.\d+)\.(strategy|tactic)Text$/.exec(path);
  if (role)
    return [
      {
        path: `${role[1]}.${role[2]}`,
        text,
        opts: {
          asks,
          tactic: role[2] === "tactic",
          once: role[2] === "strategy",
        },
      },
    ];
  const facility = /^(facilities\.\d+)\.text$/.exec(path);
  if (facility)
    return [{ path: `${facility[1]}.entry`, text, opts: { asks, once: true } }];
  const told = /^expert\.dilemmas\.(\d)\.([ab])$/.exec(path);
  if (told) {
    const side: SideOf = {
      round: Number(told[1]) * 2 + 1,
      half: told[2] as "a" | "b",
    };
    return [
      { path: sidePath(def, side), text, opts: { asks, sided: true }, side },
    ];
  }
  if (path === "company.text")
    return text.split("\n").flatMap((line) => {
      const m = /^\s*([1-5一二三四五])\s*级(升级奖励)?\s*[：:]\s*(.*)$/.exec(
        line,
      );
      return m
        ? [
            {
              path: `company.${m[2] ? "rewards" : "effects"}.${number(m[1])}`,
              text: m[3],
              opts: { asks },
            },
          ]
        : [];
    });
  return [];
}
/** What a side says before its author has written anything. */
export const UNWRITTEN = /^第 \d 回合 [AB] 面的效果$/;
const STARTER: Block[] = [{ do: "gain", res: { cash: 5 } }];
const isEnd = (b: Block) => b.do === "stay" || b.do === "retire";
/**
 * The blocks a text stands for at its place. What becomes of a tactic card
 * afterwards has a setting of its own, which stays as long as the text has
 * no say in it (`keep`).
 */
export function expected(
  def: ModuleDef,
  link: Link,
  blocks: Block[],
  keep: boolean,
): Block[] {
  const now = at(def, link.path);
  if (!link.opts.tactic || !Array.isArray(now)) return blocks;
  const set = (now as Block[]).filter(isEnd);
  const said = blocks.filter(isEnd);
  if (!said.length) return keep ? [...blocks, ...set] : blocks;
  // 「持续」 alone does not tell how many markers fit.
  return said.length === 1 && said[0].do === "stay" && !said[0].marks
    ? [
        ...blocks.filter((b) => !isEnd(b)),
        set.find((b) => b.do === "stay") ?? said[0],
      ]
    : blocks;
}
/** Whether a side does nothing of its own but takes part in what others do. */
export const elsewhere = (def: ModuleDef, { side, path }: Link) =>
  !!side &&
  !at(def, path)?.length &&
  alsoHere(def, side).length + looseOf(def, side).length > 0;
/** Whether an effect still is what its text says, so that it may follow it. */
export function follows(def: ModuleDef, link: Link): boolean {
  if (elsewhere(def, link)) return false;
  const now = at(def, link.path);
  if (now === "original") return false;
  const { blocks } = readText(link.text, link.opts);
  if (sameBlocks(now, expected(def, link, blocks, true))) return true;
  return UNWRITTEN.test(link.text) && sameBlocks(now, STARTER);
}
/** Puts the effect a text stands for in its place. */
export function fill(def: ModuleDef, link: Link, blocks: Block[]): ModuleDef {
  if (sameBlocks(at(def, link.path), blocks)) return def;
  if (link.side)
    return settleSide(put(def, link.path, blocks), link.side, link.path);
  // A level or an entry without an effect is left out of the pack.
  const gone = !blocks.length && !link.path.startsWith("roles.");
  return put(def, link.path, gone ? undefined : blocks);
}
/** Changes a text, and every effect that still said the same as before. */
export function write(
  def: ModuleDef,
  path: string,
  text: string,
  asks?: Map<string, string>,
): ModuleDef {
  const before = linksOf(def, path, String(at(def, path) ?? ""), asks);
  const free = before.filter((l) => follows(def, l));
  const now = linksOf(def, path, text, asks);
  const among = (list: Link[], l: Link) => list.some((v) => v.path === l.path);
  let next = put(def, path, text);
  for (const link of free) if (!among(now, link)) next = fill(next, link, []);
  for (const link of now) {
    if (among(before, link) ? !among(free, link) : at(def, link.path)?.length)
      continue;
    const old = before.find((l) => l.path === link.path);
    const ended = !!old && readText(old.text, old.opts).blocks.some(isEnd);
    next = fill(
      next,
      link,
      expected(def, link, readText(link.text, link.opts).blocks, !ended),
    );
  }
  return next;
}
/**
 * Puts some words into a text where the writer is. An effect that follows
 * the text follows this as well; one made by hand gets the step at its end.
 * A `term` goes into the sentence as it is, a step stands apart from others.
 */
export function insertWords(
  def: ModuleDef,
  path: string,
  words: string,
  from: number,
  to: number,
  asks?: Map<string, string>,
  term?: boolean,
): { def: ModuleDef; text: string; at: number } {
  const old = String(at(def, path) ?? "");
  const text = UNWRITTEN.test(old) ? "" : old;
  const [head, tail] = UNWRITTEN.test(old)
    ? ["", ""]
    : [text.slice(0, from), text.slice(to)];
  const before =
    term || !head.trim() || /[，。；：、\n]\s*$/.test(head) ? "" : "，";
  const after =
    term || !tail.trim() || /^\s*[，。；、\n]/.test(tail) ? "" : "，";
  const whole = head + before + words + after + tail;
  const start = head.length + before.length;
  const links = linksOf(def, path, old, asks);
  const byHand = new Set(
    links.filter((l) => !follows(def, l)).map((l) => l.path),
  );
  let next = write(def, path, whole, asks);
  for (const link of linksOf(next, path, whole, asks)) {
    const was = links.find((l) => l.path === link.path);
    const now = at(next, link.path);
    if (was?.text === link.text || now === "original" || !byHand.has(link.path))
      continue;
    const list = (now ?? []) as Block[];
    const ends = list.findIndex(isEnd);
    const cut = ends < 0 ? list.length : ends;
    next = fill(next, link, [
      ...list.slice(0, cut),
      ...readText(words, link.opts).blocks,
      ...list.slice(cut),
    ]);
  }
  return { def: next, text: whole, at: start };
}
