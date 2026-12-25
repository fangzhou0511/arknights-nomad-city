/**
 * What an author says a lasting skill with: who, does what, to what, and what
 * comes of it. Each word stands for something a pack can already say, a
 * moment of the game with a condition or a rule that is bent, so a new thing
 * to wait for is a new word here and no new kind of skill.
 */
import {
  ENTERPRISE_NAMES,
  FACILITY_BY_ID,
  PATTERN_BY_ID,
  RESOURCE_NAMES,
  ROLE_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import type { Ast } from "../../../../packages/rules/src/mods/formula.ts";
import { companiesIn, explainField, print, read } from "./words.ts";

export type Subject = "me" | "rival" | "any" | "time";
export const SUBJECTS: [Subject, string][] = [
  ["me", "我"],
  ["rival", "对手"],
  ["any", "任何人（含我）"],
  ["time", "到了某个时候"],
];
/** What may stand where the object does. */
type Kind =
  | "good"
  | "slot"
  | "moved"
  | "owner"
  | "place"
  | "city"
  | "facility"
  | "company"
  | "pattern"
  | "role"
  | "action";
export type Verb = {
  id: string;
  name: string;
  group: string;
  /** The moment of the game it stands for, by who does it. */
  on?: Partial<Record<Subject, string>>;
  object?: Kind;
  /** How a card says it; `{}` is where the object goes. */
  say?: string;
  /** Ways a card may put it, to be read back. */
  read?: string;
  /** 「时」 for what is told as it begins. */
  tail?: string;
  /** Rules it can bend, by who does it: a type of skill and what it does. */
  bends?: Partial<Record<Subject, [string, string][]>>;
};
const three = (own: string, tail: string, any = `any${tail}`) => ({
  me: own,
  rival: `rival${tail}`,
  any,
});
export const VERBS: Verb[] = [
  {
    id: "gain",
    name: "得到资源或分数",
    group: "资源",
    on: three("gained", "Gained"),
    object: "good",
    say: "得到{资源或分数}",
    read: "(?:得到|获得)",
    bends: { me: [["extra.scoreChange", "得分失分换成别的"]] },
  },
  {
    id: "pay",
    name: "支付资源或失去分数",
    group: "资源",
    on: three("paid", "Paid"),
    object: "good",
    say: "支付{资源或失去分数}",
    read: "(?:支付|失去)",
  },
  {
    id: "harvest",
    name: "采集",
    group: "资源",
    on: three("harvested", "Harvested"),
    object: "good",
    say: "采集{}",
    bends: { me: [["rule.tracksHarvest", "记下采集到的资源"]] },
  },
  {
    id: "place",
    name: "放置影响力",
    group: "地图",
    on: three("placed", "Placed"),
    object: "slot",
    say: "{}放置影响力",
  },
  {
    id: "move",
    name: "移动影响力",
    group: "地图",
    on: three("ownMoved", "Moved"),
    object: "moved",
    say: "{}移动影响力",
  },
  {
    id: "remove",
    name: "移除影响力",
    group: "地图",
    on: three("removed", "Removed"),
    object: "owner",
    say: "移除{}影响力",
  },
  {
    id: "lose",
    name: "影响力被移除",
    group: "地图",
    on: { me: "lost" },
    say: "自己的影响力被移除",
  },
  {
    id: "explore",
    name: "探索",
    group: "地图",
    on: three("explored", "Explored"),
    object: "place",
    say: "探索{}",
  },
  {
    id: "city",
    name: "移动城市",
    group: "地图",
    on: three("cityMoved", "CityMoved"),
    object: "city",
    say: "移动城市{}",
    bends: { rival: [["rule.blocksCity", "不能停在这些地方"]] },
  },
  {
    id: "control",
    name: "争夺区块",
    group: "地图",
    bends: {
      me: [
        ["rule.winsTies", "平局算我控制"],
        ["rule.cityInfluence", "移动城市多算影响力"],
      ],
    },
  },
  {
    id: "build",
    name: "建设设施",
    group: "城市",
    on: three("built", "Built"),
    object: "facility",
    say: "建设{}",
    read: "(?:建设|建造)",
    bends: {
      me: [
        ["extra.stack", "可以叠建"],
        ["extra.extraSite", "可以建在专属区域"],
      ],
    },
  },
  {
    id: "declare",
    name: "宣告样式",
    group: "城市",
    on: three("ownDeclared", "Declared", "declared"),
    object: "pattern",
    say: "宣告{样式}",
    read: "宣告",
    bends: { any: [["extra.patternNote", "在城市样式上加说明"]] },
  },
  {
    id: "upgrade",
    name: "提升企业等级",
    group: "企业",
    on: three("ownUpgraded", "Upgraded", "upgraded"),
    object: "company",
    say: "提升{企业}",
    read: "提升",
  },
  {
    id: "trigger",
    name: "触发企业特效",
    group: "企业",
    on: three("ownTriggered", "Triggered", "triggered"),
    object: "company",
    say: "触发{}特效",
    bends: { any: [["extra.sharedLevel", "企业等级按别的算"]] },
    read: "触发(?:一?次)?",
  },
  {
    id: "cover",
    name: "盖放角色牌",
    group: "角色牌",
    on: { me: "cover", rival: "rivalCovered", any: "anyCovered" },
    say: "盖放角色牌",
    tail: "时",
  },
  {
    id: "skill",
    name: "用角色技能",
    group: "角色牌",
    on: three("skill", "Skill"),
    object: "role",
    say: "用{角色技能}",
    read: "(?:使)?用",
    bends: {
      me: [
        ["rule.banTactic", "有些角色的计谋不能用"],
        ["rule.keepOnce", "一次性角色用过可以留下"],
      ],
    },
  },
  {
    id: "keep",
    name: "留下一次性角色牌",
    group: "角色牌",
    on: { me: "disable" },
    say: "留下一次性角色牌",
  },
  {
    id: "flip",
    name: "翻开我的专属角色牌",
    group: "我的专属角色牌",
    on: { any: "flip" },
    say: "翻开专属角色牌",
    tail: "时",
  },
  {
    id: "copy",
    name: "用了我的专属角色牌",
    group: "我的专属角色牌",
    on: { rival: "copy" },
    say: "使用专属角色牌",
  },
  {
    id: "unused",
    name: "回合结束还没用我的专属角色牌",
    group: "我的专属角色牌",
    on: { rival: "unused" },
    say: "没有使用专属角色牌",
    tail: "时",
  },
  {
    id: "act",
    name: "执行主要行动",
    group: "行动",
    on: three("ownActed", "Acted"),
    object: "action",
    say: "执行{主要行动}",
    read: "执行",
    bends: {
      me: [["extra.convert", "特殊行动换成别的"]],
      rival: [["extra.guest", "给对手开放的行动"]],
      any: [["extra.onMain", "主要行动之前先做"]],
    },
  },
  {
    id: "turn",
    name: "轮到行动",
    group: "行动",
    on: three("ownTurn", "Turn"),
    say: "轮到行动",
    tail: "时",
  },
  {
    id: "round",
    name: "每回合开始",
    group: "时间",
    on: { time: "round" },
    say: "每回合开始",
    tail: "时",
  },
  {
    id: "cleanup",
    name: "每次收尾",
    group: "时间",
    on: { time: "cleanup" },
    say: "每次收尾",
    tail: "",
  },
];
export type Result =
  "do" | "swap" | "cut" | `rule.${string}` | `extra.${string}`;
/** A sentence without its object, which is a condition of its own. */
export type Sentence = { who: Subject; verb: Verb; result: Result };

export const verbOf = (id: string) => VERBS.find((v) => v.id === id)!;
/** Moments of cards of its own only help an entrepreneur who has some. */
export const verbsFor = (who: Subject, def?: ModuleDef) =>
  VERBS.filter(
    (v) =>
      (v.on?.[who] || v.bends?.[who]) &&
      (v.group !== "我的专属角色牌" ||
        !!def?.roles?.length ||
        !!def?.expert?.on?.[v.on![who]!]),
  );
/** What can come of it: something to do, or a rule that is bent. */
export const resultsFor = (who: Subject, verb: Verb): [Result, string][] => [
  ...(verb.on?.[who] ? [["do", "做下面的积木"] as [Result, string]] : []),
  ...(verb.id === "build"
    ? ([
        ["swap", "费用可以换一种付法"],
        ["cut", "费用减少"],
      ] as [Result, string][])
    : []),
  ...((verb.bends?.[who] ?? []) as [Result, string][]),
];
/** The type of skill a pack keeps such a sentence as. */
export const typeOf = ({ who, verb, result }: Sentence) =>
  result === "do" ? `on.${verb.on![who]}` : result === "cut" ? "swap" : result;
export const PAYER = { me: "self", rival: "opponent", any: "any" } as const;
/** The sentence a type of skill stands for. */
export function sentenceOf(
  type: string,
  swap?: { who?: string; pay?: object },
): Sentence | undefined {
  if (type === "swap" || type === "rule.subsidy")
    return {
      who: swap?.who === "self" ? "me" : swap?.who === "any" ? "any" : "rival",
      verb: verbOf("build"),
      result:
        type === "swap" && !Object.values(swap?.pay ?? {}).some(Boolean)
          ? "cut"
          : "swap",
    };
  for (const verb of VERBS) {
    for (const [who, key] of Object.entries(verb.on ?? {}))
      if (type === `on.${key}`)
        return { who: who as Subject, verb, result: "do" };
    for (const [who, some] of Object.entries(verb.bends ?? {}))
      if (some.some(([v]) => v === type))
        return { who: who as Subject, verb, result: type as Result };
  }
  return undefined;
}
const WHO: Record<Subject, string> = {
  me: "",
  rival: "对手",
  any: "有人",
  time: "",
};
/** 「对手每次建设红色设施后」, the way a card begins such a sentence. */
export function headWords(who: Subject, verb: Verb, object = ""): string {
  const own = verb.say ?? verb.name;
  // Some objects need words of their own for the whole of it.
  const said = object.startsWith("=")
    ? object.slice(1)
    : own.replace(/\{(.*)\}/, (_, none) => object || none);
  const tail = verb.tail ?? "后";
  if (who === "time" || verb.id === "lose") return `${said}${tail}`;
  if (verb.id === "turn")
    return who === "me"
      ? "每次轮到你行动时"
      : `每次轮到${who === "any" ? "任何人" : WHO[who]}行动时`;
  return who === "any"
    ? `每次有人${said}${tail}`
    : `${WHO[who]}每次${said}${tail}`;
}
const MANY = "([2-9]|[1-9]\\d+|[两二三四五])";
const COUNTS = "两二三四五";
/** 「每累计放置 2 个影响力后」: the same head for every so many times. */
export function countedHead(head: string, every?: unknown): string {
  if (every === undefined || every === "" || every === 1) return head;
  const n = typeof every === "number" ? every : `（${explainField(every)}）`;
  return head
    .replace(/^每回合开始/, `每累计 ${n} 个回合开始`)
    .replace(/^自己的影响力被移除/, `自己的影响力每累计 ${n} 次被移除`)
    .replace(
      /每次(有人)?(放置|移动|移除)影响力/,
      (_, any = "", act) => `每累计${any}${act} ${n} 个影响力`,
    )
    .replace(/每次/, `每累计 ${n} 次`);
}
/** Takes the number out of such a head again. */
export function uncounted(text: string): { text: string; every?: number } {
  let every: number | undefined;
  const count = (v: string) => {
    const at = COUNTS.indexOf(v);
    every = at < 0 ? Number(v) : Math.max(2, at + 1);
    return "";
  };
  const next = text
    .replace(
      new RegExp(`^每(?:累计)?\\s*${MANY}\\s*个?回合开始`),
      (_, n) => count(n) + "每回合开始",
    )
    .replace(
      new RegExp(`^自己的影响力每累计\\s*${MANY}\\s*次被移除`),
      (_, n) => count(n) + "自己的影响力被移除",
    )
    .replace(
      new RegExp(
        `^(对手|任何人|有人)?每(?:累计)?(有人)?(放置|移动|移除)\\s*${MANY}\\s*个影响力`,
      ),
      (_, by = "", any = "", act, n) =>
        `${count(n)}${by}每次${any}${act}影响力`,
    )
    .replace(
      new RegExp(`^(对手|任何人|有人)?每(?:累计)?\\s*${MANY}\\s*次`),
      (_, by = "", n) => `${count(n)}${by}每次`,
    );
  return { text: next, ...(every ? { every } : {}) };
}
/** Names of all moments, by the key a pack keeps them under. */
export const MOMENT_NAMES: Record<string, string> = Object.fromEntries(
  VERBS.flatMap((verb) =>
    Object.entries(verb.on ?? {}).map(([who, key]) => {
      const tail = verb.tail ?? "后";
      return [
        key!,
        who === "time"
          ? `${verb.name}${tail}`
          : verb.id === "lose"
            ? "每次自己的影响力被移除后"
            : verb.id === "turn"
              ? headWords(who as Subject, verb)
              : `${who === "any" ? "每次有人" : `${WHO[who as Subject]}每次`}${verb.name}${tail}`,
      ];
    }),
  ),
);

/** One thing the object may be; `text` is the condition that says so. */
export type Thing = {
  text: string;
  label: string;
  /** What a card calls it in the place of the object. */
  say: string;
};
const thing = (text: string, label: string, say = label): Thing => ({
  text,
  label,
  say,
});
const ACTIONS: [string, string][] = [
  ["deploy", "部署"],
  ["shift", "调度"],
  ["explore", "探索"],
  ["city", "移动城市"],
  ["build", "建设"],
  ["special", "城市样式的特殊行动"],
  ["expert", "企业家的特殊行动"],
];
const COLOURS: [string, string][] = [
  ["red", "红色"],
  ["yellow", "黄色"],
  ["blue", "蓝色"],
  ["wild", "彩色"],
];
/** Official cards by name; the same name in two boxes is one choice. */
function namedOnes(
  what: string,
  cards: [id: string, name: string][],
  say = (name: string) => name,
): Thing[] {
  const ids = new Map<string, string[]>();
  for (const [id, name] of cards)
    if (!/^(?:fan|mod)-/.test(id))
      ids.set(name, [...(ids.get(name) ?? []), id]);
  return [...ids]
    .map(([name, some]) =>
      thing(
        some.length > 1
          ? `${what} in [${some.map((id) => `'${id}'`).join(", ")}]`
          : `${what} == '${some[0]}'`,
        name,
        say(name),
      ),
    )
    .sort((a, b) => a.label.localeCompare(b.label, "zh"));
}
/** What the object can be, the usual ones first. */
export function thingsFor(
  verb: Verb,
  who: Subject,
  def?: ModuleDef,
  pack?: Pick<CardPack, "cards">,
): { name: string; items: Thing[] }[] {
  const goods = (
    ["score", "cash", "rock", "ore", "iron", "prime"] as const
  ).map((r) =>
    r === "score"
      ? thing(
          "reward.score >= 1",
          "分数",
          verb.id === "pay" ? "=失去分数" : "分数",
        )
      : thing(`reward.${r} >= 1`, RESOURCE_NAMES[r]),
  );
  const site = (at: string, go: string) => [
    thing(`!${at}.site.isRoad`, `${go}资源点`, `${go}资源点`),
    thing(`${at}.site.isRoad`, `${go}航道`, `${go}航道`),
    ...["A", "B", "C", "D", "E", "F", "G"].map((v) =>
      thing(`${at}.site.region == '${v}'`, `${go} ${v} 区`, `${go} ${v} 区`),
    ),
  ];
  const resource = (at: string, before = "") =>
    (["rock", "ore", "iron", "prime"] as const).map((r) =>
      thing(
        `${at}.resource == '${r}'`,
        `${before}产${RESOURCE_NAMES[r]}的资源点`,
      ),
    );
  switch (verb.object) {
    case "good":
      return [
        {
          name: "哪一种",
          items:
            verb.id === "harvest"
              ? goods.filter((v) => !/score|cash/.test(v.text))
              : goods,
        },
      ];
    case "slot":
      return [
        {
          name: "放在哪里",
          items: [
            ...site("slot", "在"),
            ...(who === "me" && Object.keys(def?.pieces ?? {}).length
              ? [
                  ...Object.entries(def!.pieces!).map(([id, v]) =>
                    thing(`slot.piece == '${id}'`, v.label, `=放置${v.label}`),
                  ),
                ]
              : []),
          ],
        },
      ];
    case "moved":
      return [
        {
          name: "谁的影响力",
          items: [
            thing("owner == me", "我的影响力", "=移动你的影响力"),
            ...(who === "me"
              ? [thing("owner != me", "对手的影响力", "=移动对手的影响力")]
              : [
                  thing(
                    "owner == actor",
                    "他自己的影响力",
                    "=移动自己的影响力",
                  ),
                ]),
          ],
        },
        { name: "移到哪里", items: site("to", "往") },
      ];
    case "owner":
      return [
        {
          name: "谁的影响力",
          items: [
            thing("owner == me", "我的", who === "me" ? "自己的" : "你的"),
            ...(who === "me"
              ? [thing("owner != me", "对手的")]
              : [
                  thing("owner == actor", "他自己的"),
                  thing("owner != actor", "别人的"),
                ]),
          ],
        },
      ];
    case "place":
      return [{ name: "哪种资源点", items: resource("place") }];
    case "city":
      return [
        {
          name: "移到哪里",
          items: [
            ...resource("to", "到"),
            thing(
              "any(influence('self', [to]))",
              "到有我的影响力的资源点",
              "到有你的影响力的资源点",
            ),
          ],
        },
      ];
    case "facility":
      return [
        {
          name: "哪一类",
          items: [
            ...COLOURS.map(([id, name]) =>
              thing(`facility.color == '${id}'`, `${name}设施`),
            ),
            thing("facility.unique", "唯一设施"),
            thing("facility.hasEntry", "有入场效果的设施"),
          ],
        },
        {
          name: "这张卡附带的",
          items: (def?.facilities ?? []).map((v) =>
            thing(
              `facility == card('${v.id}')`,
              `${COLOURS.find(([id]) => id === v.color)?.[1] ?? ""}${v.name}`,
            ),
          ),
        },
        {
          name: "指定一张",
          items: namedOnes(
            "facility",
            Object.values(FACILITY_BY_ID)
              .filter((v) => !/^(extension-|core$)/.test(v.id))
              .map((v) => [
                v.id,
                `${COLOURS.find(([id]) => id === v.color)?.[1] ?? ""}${v.name}`,
              ]),
          ),
        },
      ];
    case "company":
      return [
        {
          name: "哪一家",
          items: [
            ...companiesIn(pack?.cards ?? []).map((v) =>
              thing(`company == card('${v.id}')`, v.name),
            ),
            ...namedOnes("company", Object.entries(ENTERPRISE_NAMES)),
          ],
        },
      ];
    case "pattern":
      return [
        {
          name: "哪一级",
          items: [
            thing("pattern.patternLevel == 1", "Ⅰ级样式"),
            thing("pattern.patternLevel == 2", "Ⅱ级样式"),
          ],
        },
        {
          name: "指定一张",
          items: [
            ...(def?.patterns ?? []).map((v) =>
              thing(`pattern == card('${v.id}')`, v.name),
            ),
            ...namedOnes(
              "pattern",
              Object.values(PATTERN_BY_ID).map((v) => [v.id, v.name]),
            ),
          ],
        },
      ];
    case "role":
      return [
        {
          name: "哪一种技能",
          items: [
            thing("mode == 'strategy'", "策略"),
            thing("mode == 'tactic'", "计谋"),
          ],
        },
        ...[
          {
            name: "哪一类牌",
            items: [
              thing("role.isStarting", "初始角色", "初始角色的技能"),
              thing("!role.isStarting", "招募来的角色", "招募来的角色的技能"),
            ],
          },
          {
            name: "指定一张",
            items: [
              ...(def?.roles ?? []).map((v) =>
                thing(`role == card('${v.id}')`, v.name, `「${v.name}」`),
              ),
              ...namedOnes(
                "role",
                Object.values(ROLE_BY_ID).map((v) => [v.id, v.name]),
                (name) => `「${name}」`,
              ),
            ],
          },
        ],
      ].filter((g) => g.items.length);
    case "action":
      return [
        {
          name: "哪一种",
          items: ACTIONS.map(([id, name]) => thing(`action == '${id}'`, name)),
        },
      ];
  }
  return [];
}
/** The same for a rule, which calls what it looks at by another name. */
export const objectsOf = (
  { who, verb, result }: Sentence,
  def?: ModuleDef,
  pack?: Pick<CardPack, "cards">,
) => {
  if (
    ["rule.winsTies", "rule.cityInfluence", "rule.tracksHarvest"].includes(
      result,
    ) ||
    (result.startsWith("extra.") &&
      !["extra.onMain", "extra.patternNote"].includes(result))
  )
    return [];
  const all = thingsFor(verb, who, def, pack);
  if (result !== "rule.blocksCity")
    return result.startsWith("rule.")
      ? // The rule is about the card, not about one of its skills.
        all.filter((g) => g.name !== "哪一种技能")
      : all;
  return all.map((g) => ({
    ...g,
    items: g.items.map((v) => ({
      ...v,
      text: v.text.replace(/\bto\b/g, "place"),
    })),
  }));
};
const flat = (ast: Ast): Ast[] =>
  ast[0] === "bin" && ast[1] === "&&"
    ? [...flat(ast[2]), ...flat(ast[3])]
    : [ast];
const joined = (parts: Ast[]) =>
  parts.reduce<Ast | undefined>(
    (all, v) => (all ? ["bin", "&&", all, v] : v),
    undefined,
  );
const alike = (a: string, b: string) => {
  const [x, y] = [read(a), read(b)];
  return !!x && !!y && print(x) === print(y);
};
/** Splits a condition into the object and whatever else has to hold. */
export function objectIn(
  things: { items: Thing[] }[],
  condition: string,
): { object?: Thing; rest: string } {
  const ast = condition ? read(condition) : undefined;
  if (!ast) return { rest: condition };
  const parts = flat(ast);
  const all = things.flatMap((g) => g.items);
  for (const [i, part] of parts.entries()) {
    // 「多于 0」 says the same as 「至少 1」.
    const said = print(part).replace(/ > 0$/, " >= 1");
    const object = all.find((v) => alike(v.text, said));
    if (object) {
      const rest = joined(parts.filter((_, n) => n !== i));
      return { object, rest: rest ? print(rest) : "" };
    }
  }
  // Something of the pack itself: its own name says which.
  for (const [i, part] of parts.entries()) {
    const text = print(part);
    const own = /^(?:company|facility|pattern|role) == (card\('[^']+'\))$/.exec(
      text,
    );
    if (!own || things.every((g) => !g.items.length)) continue;
    const name = explainField(own[1]);
    const rest = joined(parts.filter((_, n) => n !== i));
    return {
      object: thing(text, name, text.startsWith("role") ? `「${name}」` : name),
      rest: rest ? print(rest) : "",
    };
  }
  return { rest: condition };
}
/** Puts them together again; brackets only where they are needed. */
export const conditionWith = (object: string | undefined, rest: string) =>
  !object
    ? rest
    : !rest
      ? object
      : `${object} && ${/\|\||\?/.test(rest) ? `(${rest})` : rest}`;

/** All a card may name there; read again and again while one types. */
const names = new Map<string, Thing[]>();
function readable(verb: Verb, who: Subject): Thing[] {
  const key = `${who} ${verb.id}`;
  if (!names.has(key))
    names.set(
      key,
      thingsFor(verb, who).flatMap((g) => g.items),
    );
  return names.get(key)!;
}
type Head = { type: string; rest: string; only?: string };
/** 「对手每次建设红色设施后：…」 as a moment, a condition and what follows. */
export function readHead(text: string): Head | undefined {
  const m = /^(?:每次(有人|任何人|对手)|(对手|任何人|有人)?每次)(?!轮到)/.exec(
    text,
  );
  const by = m?.[1] ?? m?.[2];
  const who: Subject = !by ? "me" : by === "对手" ? "rival" : "any";
  const end = (after: string) => /^(?:后|时)?[：:，,]?/.exec(after)![0].length;
  const turn = /^每次轮到(你|对手|任何人)行动(?:时)?[：:，,]?/.exec(text);
  if (turn) {
    const by = turn[1] === "你" ? "me" : turn[1] === "对手" ? "rival" : "any";
    return done(verbOf("turn").on![by]!, text.slice(turn[0].length));
  }
  if (!m) return undefined;
  const said = text.slice(m[0].length);
  let best: (Head & { length: number }) | undefined;
  for (const verb of VERBS) {
    const key = verb.on?.[who];
    if (!key || !verb.say || verb.id === "lose") continue;
    const [before, after] = verb.say.split(/\{.*\}/);
    const none = /\{(.*)\}/.exec(verb.say)?.[1] ?? "";
    const start = verb.read ?? escape(before);
    const tail = verb.read && !after ? "" : escape(after ?? "");
    const things = [
      ...readable(verb, who),
      ...LOOSE.filter((v) => v.verb === verb.id).map((v) =>
        thing("", "", v.say),
      ),
      thing("", "", none),
    ];
    for (const { text: only, say } of things) {
      const found = new RegExp(
        say.startsWith("=")
          ? `^${escape(say.slice(1))}`
          : `^${start}${escape(say)}${tail}`,
      ).exec(said);
      if (!found || (best && best.length >= found[0].length)) continue;
      const rest = said.slice(found[0].length);
      if (!/^[后时：:，,]/.test(rest)) continue;
      best = {
        length: found[0].length,
        type: `on.${key}`,
        rest: rest.slice(end(rest)),
        ...(only ? { only } : {}),
      };
    }
  }
  if (!best?.rest.trim()) return undefined;
  const { length: _, ...head } = best;
  return head;
  function done(key: string, rest: string): Head | undefined {
    return rest.trim() ? { type: `on.${key}`, rest } : undefined;
  }
}
/** Other words for doing it to anything. */
const LOOSE: { verb: string; say: string }[] = [
  { verb: "build", say: "设施" },
  { verb: "upgrade", say: "企业等级" },
  { verb: "upgrade", say: "一家企业" },
  { verb: "upgrade", say: "一家企业的合作等级" },
  { verb: "upgrade", say: "企业的合作等级" },
  { verb: "upgrade", say: "企业合作等级" },
  { verb: "trigger", say: "企业" },
  { verb: "declare", say: "城市样式" },
  { verb: "gain", say: "资源" },
  { verb: "pay", say: "资源" },
];
const escape = (v: string) => v.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
