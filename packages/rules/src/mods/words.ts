/** Formulas and blocks said in plain words, and back again for simple ones. */
import { BLOCKS, type Block, type Field } from "./blocks.ts";
import type { ModuleDef } from "./compile.ts";
import { formula, template, type Ast } from "./formula.ts";
import { FUNCS, PROPS, VALUES } from "./library.ts";
import { ENTERPRISE_NAMES, FACILITY_BY_ID, RESOURCE_NAMES } from "../data.ts";

const TIGHT = 9;
const LEVEL: Record<string, number> = {
  "||": 1,
  "&&": 2,
  "==": 3,
  "!=": 3,
  "<": 4,
  "<=": 4,
  ">": 4,
  ">=": 4,
  in: 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6,
  "%": 6,
};
/** Writes a formula out again, always in the same way. */
export function print(ast: Ast, outer = 0): string {
  const wrap = (text: string, level: number) =>
    level < outer ? `(${text})` : text;
  switch (ast[0]) {
    case "lit":
      return typeof ast[1] === "string" ? `'${ast[1]}'` : String(ast[1]);
    case "id":
      return ast[1];
    case "list":
      return `[${ast[1].map((v) => print(v)).join(", ")}]`;
    case "rec":
      return `{${ast[1].map(([k, v]) => `${k}: ${print(v)}`).join(", ")}}`;
    case "get":
      return `${print(ast[1], TIGHT)}.${ast[2]}`;
    case "call":
      return `${ast[1]}(${ast[2].map((v) => print(v)).join(", ")})`;
    case "fn":
      return wrap(
        `${ast[1].length > 1 ? `(${ast[1].join(", ")})` : ast[1][0]} => ${print(ast[2])}`,
        0,
      );
    case "un":
      return wrap(`${ast[1]}${print(ast[2], 8)}`, 8);
    case "bin": {
      const level = LEVEL[ast[1]];
      return wrap(
        `${print(ast[2], level)} ${ast[1]} ${print(ast[3], level + 1)}`,
        level,
      );
    }
    case "if":
      return wrap(
        `${print(ast[1], 1)} ? ${print(ast[2])} : ${print(ast[3])}`,
        0,
      );
  }
}
export const read = (v: unknown): Ast | null => {
  if (typeof v === "number" || typeof v === "boolean") return ["lit", v];
  if (typeof v !== "string" || !v.trim()) return null;
  try {
    return formula(v);
  } catch {
    return null;
  }
};

const WORDS: Record<string, string> = {
  self: "自己",
  opponent: "对手",
  any: "任何人",
  strategy: "策略",
  tactic: "计谋",
  red: "红",
  yellow: "黄",
  blue: "蓝",
  wild: "彩色",
};
export const literal = (v: unknown) =>
  v === null
    ? "无"
    : v === true
      ? "是"
      : v === false
        ? "否"
        : typeof v === "string"
          ? (WORDS[v] ??
            (RESOURCE_NAMES as Record<string, string>)[v] ??
            ENTERPRISE_NAMES[v] ??
            FACILITY_BY_ID[v]?.name ??
            `「${v}」`)
          : String(v);
export const GIVEN_WORDS: Record<string, string> = {
  entity: "实体实例编号",
  entityOwner: "实体所有者",
  entitySite: "实体所在地",
  entityAmount: "此次变动数量",
  args: "组件参数",
  eventData: "事件参数",
  eventSource: "发送事件的模块",
  eventName: "事件名",
  eventActor: "发送事件的玩家",
  eventEffect: "事件处理方式",
  commandTarget: "行动目标编号",
  commandTargets: "全部目标编号",
  commandOwner: "目标所属玩家",
  commandOwners: "各目标所属玩家",
  commandSite: "目标位置",
  commandSites: "各目标位置",
  commandKind: "目标类型",
  commandCard: "目标卡牌",
  commandCards: "各目标卡牌",
  commandTargetHost: "目标状态宿主",
  commandHosts: "各目标状态宿主",
  commandHost: "行动来源编号",
  commandId: "自定义行动编号",
  marks: "牌上的标记",
  markers: "自己在样式上的标记",
  cell: "建在的城市格",
  company: "这家企业",
  level: "等级",
  count: "数量",
  role: "这张角色牌",
  actor: "该玩家",
  action: "刚做的行动",
  reward: "得到的东西",
  place: "那个位置",
  pattern: "这个样式",
  facility: "这张设施",
  old: "原来的内容",
  n: "数量",
  free: "剩余的空位",
  spent: "付出的数量",
  gained: "换来的资源",
  side: "选的那面",
  built: "刚建的设施",
  owner: "牌的主人",
  host: "我（本角色）",
  mode: "用的哪一面",
  answers: "大家的回答",
  winner: "拍下的玩家",
  price: "成交价",
  slot: "那个影响力",
  from: "原来的格子",
  stacked: "是叠建",
  above: "新设施",
  below: "下面的设施",
  round: "回合数",
  die: "骰子掷出的点数",
  time: "正在做第几次",
  lap: "这个阶段的第几轮",
  x: "正在轮到的那一个",
  rival: "选中的对手",
};
/** Given names that stand for something else than a number. */
const THINGS = new Set(
  (
    "args eventData eventSource eventName eventActor eventEffect " +
    "entity entityOwner entitySite commandHost commandId commandTarget " +
    "commandTargets commandOwner commandOwners commandSite commandSites " +
    "commandKind commandCard commandCards commandTargetHost commandHosts " +
    "cell company role actor action reward place pattern facility old gained " +
    "side built owner mode answers winner slot from stacked above below rival"
  ).split(" "),
);
export const isThing = (name: string) => THINGS.has(name);
/** Names the blocks before give, unlike those the game fills in. */
export const fromBlocks = (name: string) =>
  !Object.hasOwn(GIVEN_WORDS, name) ||
  ["die", "time", "x", "rival", "answers", "winner", "price"].includes(name);
const OPS: Record<string, string> = {
  "==": "是",
  "!=": "不是",
  ">=": "至少",
  "<=": "至多",
  ">": "多于",
  "<": "少于",
  "&&": "，且",
  "||": "，或",
  "+": "＋",
  "-": "－",
  "*": "×",
  "/": "÷",
  "%": "除余",
  in: "属于",
};
/** Who 「我」 is while blocks somebody else does are being said. */
let voice: string | undefined;
let aloud = true;
/**
 * Says something from inside a 「让别人来做」, where 「我」 is that player. The
 * text of a card has just named them, so it asks not to hear it every time.
 */
export function speaking<T>(
  who: string | undefined,
  run: () => T,
  each = true,
) {
  const before = [voice, aloud] as const;
  [voice, aloud] = [who, each];
  try {
    return run();
  } finally {
    [voice, aloud] = before;
  }
}
/** What to call whoever does a 「让别人来做」, so that nobody else is meant. */
export function voiceOf(who: unknown, outer = voice): string | undefined {
  const v = String(who || "me");
  if (v === "me") return outer;
  if (v === "actor" || v === "host") return GIVEN_WORDS[v];
  if (v === "activePlayer" || v === "startPlayer") return VALUES[v].label;
  return /^\w+$/.test(v) && !Object.hasOwn(VALUES, v)
    ? "指定的玩家"
    : "轮到的玩家";
}
/** A label about 「我」, for whoever that is here. */
export const mine = (label: string) =>
  voice ? label.replaceAll("我", voice) : label;
/** Names inside `x => …` while it is being said: 「它」, or nothing before 的. */
let inner: string[] = [];
/** 「那个位置和相邻的航道」, without saying twice what they are next to. */
const beside = (some: Ast[], next: Ast) =>
  next[0] === "get" &&
  some.length === 1 &&
  print(some[0]) === print(next[1]) &&
  Object.hasOwn(PROPS, next[2])
    ? mine(PROPS[next[2]].label)
    : explain(next);
/** What a formula means; names a card gave itself stay as they are. */
export function explain(ast: Ast): string {
  const e = explain;
  switch (ast[0]) {
    case "lit":
      return literal(ast[1]);
    case "id":
      if (inner.includes(ast[1])) return "它";
      if (voice && ast[1] === "others") return `${voice}以外的所有玩家`;
      return Object.hasOwn(VALUES, ast[1]) && ast[1] !== "round"
        ? mine(VALUES[ast[1]].label)
        : (GIVEN_WORDS[ast[1]] ?? ast[1]);
    case "list":
      return ast[1].length ? ast[1].map(e).join("、") : "空";
    case "rec":
      return ast[1]
        .map(([k, v]) =>
          Object.hasOwn(RESOURCE_NAMES, k)
            ? `${e(v)} ${RESOURCE_NAMES[k as "rock"]}`
            : `${k} ${e(v)}`,
        )
        .join("、");
    case "get":
      if (
        ast[1][0] === "id" &&
        ast[1][1] === "reward" &&
        Object.hasOwn(RESOURCE_NAMES, ast[2])
      )
        return `这次的${RESOURCE_NAMES[ast[2] as "rock"]}`;
      if (ast[1][0] === "id" && inner.includes(ast[1][1]) && ast[2] in PROPS)
        return mine(PROPS[ast[2]].label);
      return ast[2] === "count" || ast[2] === "length"
        ? `${e(ast[1])}的数量`
        : `${e(ast[1])}的${Object.hasOwn(PROPS, ast[2]) ? mine(PROPS[ast[2]].label) : ast[2]}`;
    case "call": {
      const [, name, args] = ast;
      const [a, b] = args;
      const of = (v: Ast | undefined, none = mine("我")) => (v ? e(v) : none);
      switch (name) {
        case "count":
          return `${e(a).replace(/的$/, "")}的数量`;
        case "any":
          return b
            ? `${e(a)}里有${e(b)}的`
            : a[0] === "call" && a[1] === "influence" && a[2][1]
              ? e(a).replace(/上的(?:所有)?(?=(?:.*的)?影响力$)/, "上有")
              : `有${e(a)}`;
        case "all":
          return `${e(a)}全都${e(b)}`;
        case "filter":
          return `${e(a)}里${e(b).replace(/^它 /, "")}的`;
        case "influence":
          return `${b ? `${e(b)}上的` : ""}${!a || (a[0] === "lit" && a[1] === "any") ? "所有" : `${e(a)}的`}影响力`;
        case "level":
          return `${of(b)}和${e(a)}的合作等级`;
        case "marks":
          return `${!a || (a[0] === "id" && a[1] === "self") ? "这张牌" : e(a)}上的标记`;
        case "note":
          return `${b ? `${e(b)}的` : ""}「${a?.[0] === "lit" ? a[1] : of(a)}」`;
        case "canPay":
          return `${of(b)}付得起 ${of(a)}`;
        case "canUpgrade":
        case "canTrigger":
          return `${of(a)}${FUNCS[name].label}`;
        case "canMove":
          return `${of(a)}有影响力可以移动`;
        case "inPlay":
          return `${of(a, "这张牌")}还在场上`;
        case "usedThisRound":
          return `${of(a, "这张牌")}本回合用过了`;
        case "canBuild":
          return "有能建的设施";
        case "goods":
          return `${of(b)}的${(a?.[0] === "lit" && goodNames[String(a[1])]) || "自定资源"}`;
        case "pieces":
        case "piecesLeft": {
          const piece =
            (a?.[0] === "lit" && pieceNames[String(a[1])]) || "特殊影响力";
          if (name === "piecesLeft") return `${of(b)}还能放几个${piece}`;
          const whose = b?.[0] === "lit" ? b[1] : b ? e(b) : "self";
          return `${{ self: mine("我的"), any: "场上的", opponent: "对手的" }[String(whose)] ?? `${whose}的`}${piece}`;
        }
        case "height":
          return `${b ? `${e(b)}的` : ""}${e(a)}叠了几层`;
        case "card":
          if (a?.[0] === "lit") {
            const name = cardNames[String(a[1])] ?? companyNames[String(a[1])];
            if (name) return name;
          }
          break;
        case "chose":
          return `选了${of(b)}的玩家`;
        case "some":
          return `${of(b)} 个${of(a)}`;
      }
      const label = Object.hasOwn(FUNCS, name) ? mine(FUNCS[name].label) : name;
      return args.length ? `${label}（${args.map(e).join("，")}）` : label;
    }
    case "fn": {
      const outer = inner;
      inner = [...outer, ...ast[1]];
      try {
        return e(ast[2]);
      } finally {
        inner = outer;
      }
    }
    case "un":
      return ast[1] === "!" ? `没有做到：${e(ast[2])}` : `负 ${e(ast[2])}`;
    case "bin":
      if (
        ["==", "!="].includes(ast[1]) &&
        ast[2][0] === "call" &&
        ast[2][1] === "side" &&
        ast[2][2].length === 1 &&
        ast[3][0] === "lit"
      )
        return ast[3][1] === null
          ? `第 ${e(ast[2][2][0])} 回合${ast[1] === "==" ? "还没有抉择" : "已经抉择过"}`
          : `第 ${e(ast[2][2][0])} 回合的抉择${ast[1] === "==" ? "" : "没有"}选 ${ast[3][1]} 面`;
      if (ast[1] === "+" && ast[2][0] === "list")
        return `${e(ast[2])}和${beside(ast[2][1], ast[3])}`;
      return `${e(ast[2])}${["&&", "||"].includes(ast[1]) ? OPS[ast[1]] : ` ${OPS[ast[1]]} `}${e(ast[3])}`;
    case "if":
      return `${e(ast[1])}时${e(ast[2])}，否则${e(ast[3])}`;
  }
}
export function explainField(v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  const ast = read(v);
  return ast ? explain(ast) : String(v);
}
/** A text with its `{…}` parts said in words, in brackets. */
export function plain(v: unknown): string {
  if (typeof v !== "string") return v === undefined || v === null ? "" : `${v}`;
  try {
    return template(v)
      .map((part) => (typeof part === "string" ? part : `〈${explain(part)}〉`))
      .join("");
  } catch {
    return v;
  }
}
export const resources = (v: unknown): string =>
  typeof v === "string"
    ? explainField(v)
    : v && typeof v === "object"
      ? Object.entries(v)
          .filter(([, n]) => n !== 0 && n !== "")
          .map(
            ([k, n]) =>
              `${explainField(n)} ${RESOURCE_NAMES[k as "rock"] ?? k}`,
          )
          .join("、") || "什么也没有"
      : "";

/** What the open pack calls its own resources, by id. */
let goodNames: Record<string, string> = {};
export const nameGoods = (names: Record<string, string>) => {
  goodNames = names;
};
/** Companies made in a pack; any of its cards may ask about them. */
export const companiesIn = (cards: readonly ModuleDef[]) =>
  cards.flatMap((v) =>
    v.company
      ? [{ id: v.company.id, name: v.company.name || "没有名字的企业" }]
      : [],
  );
let companyNames: Record<string, string> = {};
export const nameCompanies = (cards: readonly ModuleDef[]) => {
  companyNames = Object.fromEntries(
    companiesIn(cards).map((v) => [v.id, v.name]),
  );
};
/** What the open card calls its kinds of special influence, by name. */
let pieceNames: Record<string, string> = {};
let cardNames: Record<string, string> = {};
export const nameParts = ({
  pieces = {},
  roles = [],
  facilities = [],
}: Partial<Pick<ModuleDef, "pieces" | "roles" | "facilities">> = {}) => {
  cardNames = Object.fromEntries(
    [...roles, ...facilities].map((v) => [v.id, v.name]),
  );
  pieceNames = Object.fromEntries(
    Object.entries(pieces).map(([k, v]) => [k, v.label]),
  );
};
/** One field of a block in words; empty when it says nothing special. */
export function fieldWords(block: Block, key: string): string {
  const def = BLOCKS[block.do]?.fields[key];
  const v = block[key];
  if (!def) return "";
  if (v === undefined || v === "" || v === null)
    return def.type === "num"
      ? String(def.start ?? 1)
      : (def.type === "who" && aloud && voice) || "";
  switch (def.type) {
    case "res":
      return resources(v);
    case "enum":
      return (
        def.options?.find(([id]) => id === v)?.[1] ?? explainField(v as Field)
      );
    case "text":
      return plain(v);
    case "name":
    case "sound":
      return String(v);
    case "piece":
      return pieceNames[String(v)] ?? "（没有选）";
    case "coin":
    case "good":
      return (
        goodNames[String(v)] ?? RESOURCE_NAMES[v as "rock"] ?? "（没有选）"
      );
    default:
      return explainField(v);
  }
}
export function sayBlock(block: Block): string {
  const def = BLOCKS[block.do];
  if (!def) return `没有「${block.do}」这种积木`;
  if (block.do === "variable") {
    const who = block.who ? fieldWords(block, "who") + "的" : "";
    return (
      who +
      "变量「" +
      (block.name || "未选") +
      "」" +
      fieldWords(block, "op") +
      (block.op === "reset" ? "" : " " + fieldWords(block, "to"))
    );
  }
  if (block.do === "set")
    return `记下「${GIVEN_WORDS[String(block.name)] ?? block.name}」＝${explainField(block.to)}`;
  if (block.do === "log") return `写进对局记录：${plain(block.text)}`;
  if (block.do === "choose") return plain(block.title);
  if (block.do === "sound") return `播放「${block.name || "没有选"}」`;
  if (block.do === "together") return `同时选择：${plain(block.title)}`;
  if (block.do === "auction")
    return `${block.style === "open" ? "明拍" : "暗拍"}：${plain(block.title)}（用${fieldWords(block, "coin")}）`;
  if (block.do === "build" && block.only)
    return `建设指定的设施「${fieldWords(block, "only")}」`;
  return (def.say || def.label).replace(/\[(\w+)\]/g, (_, key) =>
    fieldWords(block, key),
  );
}
/** What is set on a block and its line leaves out, such as 免费. */
export function restOf(block: Block): string {
  const def = BLOCKS[block.do];
  if (!def || ["choose", "together", "auction"].includes(block.do)) return "";
  const out = Object.entries(def.fields).flatMap(([key, f]) => {
    const v = block[key];
    if (v === undefined || v === "" || v === false || v === null) return [];
    if (def.say.includes(`[${key}]`) || key === "source" || !f.optional)
      return [];
    if (["blocks", "name", "text"].includes(f.type)) return [];
    return f.type === "flag"
      ? [f.label]
      : [`${f.label} ${fieldWords(block, key)}`];
  });
  return out.length ? `（${out.join("，")}）` : "";
}
export type Line = { depth: number; text: string; path: string };
/** The whole effect in words, to be held against the text on the card. */
export function describe(
  blocks: unknown,
  path: string,
  depth = 0,
  /** Says every setting of a block, for a reader who cannot see them. */
  full = false,
): Line[] {
  if (blocks === "original")
    return [{ depth, path, text: "和被替换的官方卡一样" }];
  if (!Array.isArray(blocks) || depth > 12) return [];
  return blocks.flatMap((block: Block, i) => {
    const here = `${path}.${i}`;
    const when = block.when ? `如果${explainField(block.when)}：` : "";
    if (block.off)
      return [{ depth, path: here, text: `（停用）${sayBlock(block)}` }];
    const lines: Line[] = [
      {
        depth,
        path: here,
        text: when + sayBlock(block) + (full ? restOf(block) : ""),
      },
    ];
    if (block.do === "choose")
      lines.push(...choices(block.options, `${here}.options`, depth + 1, full));
    if (block.do === "together" && Array.isArray(block.options))
      for (const [n, c] of block.options.entries())
        lines.push({
          depth: depth + 1,
          path: here,
          text: `· ${c.each ? `${explainField(c.each)}里任选：` : ""}${plain(c.label) || `选项 ${n + 1}`}`,
        });
    for (const [key, name] of [
      ["won", "有人拍下时："],
      ["then", ""],
      ["body", ""],
      ["else", "否则："],
      ["none", block.do === "auction" ? "没人出价时：" : "没有可选的时候："],
    ] as const) {
      if (!Array.isArray(block[key]) || !block[key].length) continue;
      if (name) lines.push({ depth, path: here, text: name });
      const inside = () =>
        describe(block[key], `${here}.${key}`, depth + 1, full);
      lines.push(
        ...(block.do === "letDo"
          ? speaking(voiceOf(block.who), inside)
          : inside()),
      );
    }
    return lines;
  });
}
function choices(
  list: unknown,
  path: string,
  depth: number,
  full: boolean,
): Line[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((c, i) => {
    const here = `${path}.${i}`;
    if (c.options) return choices(c.options, `${here}.options`, depth, full);
    const each = c.each ? `${explainField(c.each)}里任选：` : "";
    const when = c.when ? `（${explainField(c.when)}时）` : "";
    return [
      { depth, path: here, text: `· ${each}${plain(c.label)}${when}` },
      ...describe(c.then, `${here}.then`, depth + 1, full),
    ];
  });
}

/** One simple condition; anything else stays a formula. */
export type Clause =
  | { type: "number"; of: string; op: string; to: string }
  | { type: "yes"; of: string; not: boolean }
  | { type: "raw"; text: string };
export type Condition = { join: "&&" | "||"; clauses: Clause[] };
const COMPARE = [">=", "<=", "==", "!=", ">", "<"];
export function toCondition(
  v: unknown,
  numbers: Set<string>,
  answers: Set<string>,
): Condition {
  const ast = read(v);
  if (!ast)
    return {
      join: "&&",
      clauses:
        typeof v === "string" && v.trim() ? [{ type: "raw", text: v }] : [],
    };
  const join = ast[0] === "bin" && ast[1] === "||" ? "||" : "&&";
  const split = (node: Ast): Ast[] =>
    node[0] === "bin" && node[1] === join
      ? [...split(node[2]), ...split(node[3])]
      : [node];
  return {
    join,
    clauses: split(ast).map((node): Clause => {
      if (node[0] === "bin" && COMPARE.includes(node[1])) {
        const of = print(node[2]);
        if (numbers.has(of))
          return { type: "number", of, op: node[1], to: print(node[3]) };
      }
      const not = node[0] === "un" && node[1] === "!";
      const of = print(not ? (node[2] as Ast) : node);
      if (answers.has(of)) return { type: "yes", of, not };
      return { type: "raw", text: print(node) };
    }),
  };
}
export function fromCondition({ join, clauses }: Condition): string {
  const other = join === "&&" ? "||" : "&&";
  return clauses
    .map((c) => {
      if (c.type === "number") return `${c.of} ${c.op} ${c.to || 0}`;
      if (c.type === "yes") return c.not ? `!${wrapped(c.of)}` : c.of;
      const ast = read(c.text);
      const loose =
        clauses.length > 1 &&
        ast &&
        (ast[0] === "if" || (ast[0] === "bin" && ast[1] === other));
      return loose ? `(${c.text})` : c.text;
    })
    .join(` ${join} `);
}
const wrapped = (text: string) => {
  const ast = read(text);
  return ast && (ast[0] === "bin" || ast[0] === "if") ? `(${text})` : text;
};
