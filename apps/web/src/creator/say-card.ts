/** What blocks do, said the way a card says it. */
import type {
  Block,
  Choice,
} from "../../../../packages/rules/src/mods/blocks.ts";
import type {
  ActionDef,
  ModuleDef,
  PaySwapDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import { sideBlocks, type SideOf } from "./dilemma.ts";
import { at } from "./model.ts";
import { PHRASES, readText, sameBlocks } from "./read-text.ts";
import {
  countedHead,
  headWords,
  objectIn,
  objectsOf,
  sentenceOf,
  thingsFor,
} from "./sentence.ts";
import {
  askedIn,
  askedOf,
  everyIn,
  type Skill,
  type SkillType,
} from "./skills.ts";
import { RULES, termAt } from "./standing.ts";
import { swapText } from "../../../../packages/rules/src/fan/swaps.ts";
import { doerOf } from "./block-edit.ts";
import {
  explainField,
  plain,
  print,
  read,
  sayBlock,
  speaking,
  voiceOf,
} from "./words.ts";

const UNITS: Record<string, string> = { ...RESOURCE_NAMES, score: "分" };
/** A number that is written out as one, `0 - 2` among them. */
function fixed(v: unknown): number | undefined {
  if (typeof v === "number") return v;
  const m = /^\s*(?:(\d+)|0\s*-\s*(\d+)|-(\d+))\s*$/.exec(String(v));
  return !m ? undefined : m[1] ? Number(m[1]) : -Number(m[2] ?? m[3]);
}
function amounts(list: [string, number][]): string {
  const said = list.map(([k, n]) => `${Math.abs(n)} ${UNITS[k]}`);
  return said.length > 1
    ? `${said.slice(0, -1).join("、")}和 ${said.at(-1)}`
    : said.join("");
}
function goods(block: Block): string | undefined {
  const res = block.res as Record<string, unknown> | undefined;
  if (!res || typeof res !== "object" || block.who) return undefined;
  const list = Object.entries(res).map(
    ([k, v]) => [k, fixed(v)] as [string, number | undefined],
  );
  if (!list.length || list.some(([k, n]) => n === undefined || !UNITS[k]))
    return undefined;
  const all = (list as [string, number][]).filter(([, n]) => n);
  if (block.do === "pay")
    return `${all.every(([k]) => k === "score") ? "失去" : "支付"} ${amounts(all)}`;
  const lost = all.filter(([, n]) => n < 0);
  const got = all.filter(([, n]) => n > 0);
  return [
    lost.length ? `失去 ${amounts(lost)}` : "",
    got.length ? `获得 ${amounts(got)}` : "",
  ]
    .filter(Boolean)
    .join("，");
}
const known = new Map<string, string>();
/** The words of a common step if they say just this block. */
function phrase(block: Block): string | undefined {
  const {
    when: _w,
    memo: _m,
    fold: _f,
    ...bare
  } = block as Block & {
    memo?: unknown;
    fold?: unknown;
  };
  const key = JSON.stringify(bare);
  const had = known.get(key);
  if (had !== undefined) return had || undefined;
  const numbers = [...new Set(["1", ...(key.match(/\d+/g) ?? [])])];
  let found = "";
  for (const { items } of PHRASES)
    for (const [, words] of items)
      for (const n of /\d/.test(words) ? numbers : ["1"]) {
        if (found) break;
        const said = words.replace(/\d+/, n);
        const { blocks } = readText(said, { once: true });
        if (blocks[0]?.do === block.do && sameBlocks(blocks, [bare]))
          found = said;
      }
  known.set(key, found);
  return found || undefined;
}
const flat = (list: Choice[]): Choice[] =>
  list.flatMap((c) => (Array.isArray(c.options) ? flat(c.options) : [c]));

function step(def: ModuleDef, block: Block, depth: number): string {
  if (block.off || block.do === "set" || block.do === "log") return "";
  if (block.do === "sound") return "";
  const said = phrase(block) ?? body(def, block, depth);
  return block.when && said ? `如果${explainField(block.when)}：${said}` : said;
}
function body(def: ModuleDef, block: Block, depth: number): string {
  const inner = (list: unknown) => sayBlocks(def, list, depth + 1);
  switch (block.do) {
    case "gain":
    case "pay": {
      const said = goods(block);
      if (said) return said;
      break;
    }
    case "exchange": {
      const some = (v: unknown) => {
        const list = Object.entries((v ?? {}) as object).map(
          ([k, n]) => [k, fixed(n)] as [string, number | undefined],
        );
        return list.length && list.every(([k, n]) => n && UNITS[k])
          ? amounts(list as [string, number][])
          : undefined;
      };
      const [from, to] = [some(block.from), some(block.to)];
      if (!from || !to) break;
      const who =
        block.who === "actor"
          ? "该玩家"
          : block.who
            ? explainField(block.who)
            : "";
      const most = fixed(block.most ?? 1);
      const [kind] = Object.keys(block.from as object);
      const times =
        most === undefined
          ? block.most === `reward.${kind}` &&
            fixed((block.from as Record<string, unknown>)[kind]) === 1
            ? "（得到多少就能换多少）"
            : `（最多换的次数：${explainField(block.most)}）`
          : most > 1
            ? `（最多 ${most} 次）`
            : "";
      return `${who}${block.must ? "" : "可以"}支付 ${from}，获得 ${to}${times}`;
    }
    case "expertMarks": {
      const n = fixed(block.add);
      const what = def.expert?.counter?.label || "标记";
      if (n) return `${n < 0 ? "支付" : "获得"} ${Math.abs(n)} ${what}`;
      break;
    }
    case "call": {
      const part = def.parts?.[String(block.name)];
      const said = part && depth < 4 ? inner(part) : "";
      if (said) return said;
      break;
    }
    case "if": {
      const [then, other] = [inner(block.then), inner(block.else)];
      const head = `如果${explainField(block.if)}${block.every ? `，每累计 ${explainField(block.every)} 次` : ""}`;
      if (!then && !other) return "";
      return then
        ? `${head}：${then}${other ? `；否则${other}` : ""}`
        : `${head}以外：${other}`;
    }
    case "letDo": {
      const who = String(block.who ?? "me");
      const said = speaking(voiceOf(who), () => inner(block.body), false);
      const by =
        { me: "", others: "每名对手", players: "每名玩家" }[who] ??
        explainField(who);
      return said && `${by && `由${by}来做：`}${said}`;
    }
    case "repeat": {
      const said = inner(block.body);
      return said && `重复 ${explainField(block.times)} 次：${said}`;
    }
    case "each": {
      const said = inner(block.body);
      return said && `每有 1 个${explainField(block.in)}：${said}`;
    }
    case "choose": {
      if (!Array.isArray(block.options)) break;
      const named = doerOf([{ ...block, when: undefined }]);
      if (named) {
        const does = () => inner(named.body);
        const said = speaking(voiceOf(named.who), does, false);
        const other = named.among === "others" ? "" : "其他";
        return said && `由我指定的 1 名${other}对手来做：${said}`;
      }
      const all = flat(block.options as Choice[]);
      const real = all.filter((c) => c.each || inner(c.then));
      if (!real.length) break;
      const may = real.length < all.length ? "可以" : "";
      const title = plain(block.title).trim();
      if (real.length === 1) {
        let said = inner(real[0].then);
        if (!real[0].each) return may + said;
        const lead = /^可/.test(title) ? title : may + title;
        // The title says already what becomes of the chosen one.
        if (/移除|替换/.test(title))
          said = said.replace(
            /^移除选中的影响力(?:，把影响力放到选中的格子)?(?:，|$)/,
            "",
          );
        return said ? `${lead}，${said}` : lead;
      }
      const each = real.map((c) => (c.each ? plain(c.label) : inner(c.then)));
      return each.length === 2 && !/[：；]/.test(each.join(""))
        ? `${may}${each.join(" 或 ")}`
        : `${may}选择一项：${each.join("；")}`;
    }
  }
  return plain(sayBlock(block));
}
/** Words of formulas no card would print. */
export const clumsy = (words: string) =>
  words.length > 130 ||
  /[〈〉]|逐个换成|去掉重复|的在哪个位置的|等于|选中的|现在归谁|\b[a-z]{2,}\b|：[，。；]|如果[^，；。]*：[^；。]*如果/.test(
    words,
  );
/** A step too long-winded is only named, by its title or its first words. */
function tidy(
  def: ModuleDef,
  blocks: Block[],
  depth: number,
  out: [string, number][],
): [string, number][] {
  if (depth || !out.some(([v]) => clumsy(v))) return out;
  const short = blocks.flatMap((b): string[] => {
    const said = step(def, b, 0);
    if (!said || !clumsy(said)) return said ? [said] : [];
    const title = plain(sayBlock(b));
    return b.do !== "if" && title && !clumsy(title) ? [title] : [];
  });
  return short.length ? short.map((v) => [v, 1]) : out;
}
/** Steps in one sentence, without its full stop. */
export function sayBlocks(def: ModuleDef, blocks: unknown, depth = 0): string {
  if (!Array.isArray(blocks)) return "";
  const said = (blocks as Block[])
    .map((b) => step(def, b, depth))
    .filter(Boolean);
  // The same step again and again is said once.
  const out: [string, number][] = [];
  for (const v of said) {
    const last = out.at(-1);
    if (last?.[0] === v) last[1]++;
    else out.push([v, 1]);
  }
  return tidy(def, blocks as Block[], depth, out)
    .map(([v, n]) => (n > 1 ? `${v}（${n} 次）` : v))
    .reduce(
      (all, v) =>
        !all
          ? v
          : `${all}${/：[^，]*；|选择一项：/.test(all) ? "；" : "，"}${v}`,
      "",
    );
}

/** What an option's button could say, going by its blocks. */
export function optionWords(def: ModuleDef, choice: Choice): string {
  if (choice.options || choice.each) return "";
  const said = sayBlocks(def, choice.then).replace(/；/g, "，");
  return clumsy(said) || said.length > 60 ? "" : said;
}
/** What a question could ask, going by its options. */
export function questionWords(def: ModuleDef, block: Block): string {
  const all = (Array.isArray(block.options) ? block.options : []) as Choice[];
  const real = all.filter((c) => c.options || c.each || c.then?.length);
  if (real.length !== 1 || real.length === all.length)
    return all.length > 1 ? "选择一项" : "";
  const said = optionWords(def, real[0]);
  return said && `是否${said}？`;
}

const TIMING = {
  quick: "快速行动",
  main: "特殊行动",
  free: "不占行动",
} as const;
function points(v: unknown): string {
  const n = fixed(v);
  if (n !== undefined) return n < 0 ? `失去 ${-n} 分` : `获得 ${n} 分`;
  const ast = read(v);
  const share = /^me\.(\w+) \/ (\d+)$/.exec(ast ? print(ast) : "");
  if (share && UNITS[share[1]])
    return `每有 ${share[2]} ${UNITS[share[1]]}，获得 1 分`;
  // 2 * count(…) and count(…): so much for each of them.
  const [each, what] =
    ast?.[0] === "bin" && ast[1] === "*" && ast[2][0] === "lit"
      ? [Number(ast[2][1]), ast[3]]
      : ast?.[0] === "bin" && ast[1] === "*" && ast[3][0] === "lit"
        ? [Number(ast[3][1]), ast[2]]
        : [1, ast];
  if (
    what &&
    /^count\(filter\(regions, (\w+) => \1\.controller == me\)\)$/.test(
      print(what),
    )
  )
    return `每控制 1 个区块，获得 ${each} 分`;
  const said = what ? explainField(print(what)) : explainField(v);
  const thing = /^(.+?)的?(?:数量|个数|有几个)$/.exec(said)?.[1];
  return thing && each > 0
    ? `每有 1 个${thing}，获得 ${each} 分`
    : `获得等于${explainField(v)}的分数`;
}
/** A skill of a side as a line of its card; empty while it does nothing. */
export function skillLine(def: ModuleDef, side: SideOf, skill: Skill): string {
  // A card speaks of whoever set it off as 「该玩家」.
  const line = lineOf(def, side, skill).replaceAll("我（本角色）", "我");
  if (!clumsy(line) || skill.type === "now") return line;
  // Its own name says more than a page of formulas.
  const name = (
    RULES.find((r) => `rule.${r.key}` === skill.type)?.name ?? skill.name
  ).replace(/^[^·]{1,8}· /, "");
  return /^技能|^没有名字$|^终局计分/.test(name) || clumsy(name)
    ? line
    : `${/^[^：]*：/.exec(line)![0]}${name}。`;
}
/** Bent rules, the way the official cards put them. */
function ruleLine(def: ModuleDef, { tab, type }: Skill): string {
  const found = termAt(def, tab);
  if (!found) return "";
  const { rule, term } = found;
  const n = fixed(term.rest);
  const words = term.rest && explainField(term.rest);
  const need = words && !rule.names.length ? `如果${words}：` : "";
  const said = sentenceOf(type);
  const { object, rest } = objectIn(
    said ? objectsOf(said, def) : [],
    term.rest,
  );
  const what = object?.say.replace(/^到/, "");
  const besides = rest && `，条件是${explainField(rest)}`;
  switch (rule.key) {
    case "subsidy":
      return `剩余游戏：对手建设时：${need}可以支付 1 金券，代替 1 个基础资源。`;
    case "winsTies":
      return `分数结算时：结算区块控制时：${need}和别人同样最多的区块由你控制，这些区块的分数 -2。`;
    case "cityInfluence":
      return `分数结算时：结算区块控制时：移动城市算作的影响力 +${n ?? `（${words}）`}。`;
    case "blocksCity":
      return `剩余游戏：对手的移动城市不能停在${what ? what + besides : words ? `这样的资源点：${words}` : "任何资源点"}。`;
    case "banTactic":
      return `剩余游戏：${what ? `${what}的计谋不能用${besides}` : words ? `这些角色牌的计谋不能用：${words}` : "所有角色牌的计谋都不能用"}。`;
    case "keepOnce":
      return `剩余游戏：${what ? `${what}用过后可以留下${besides}` : `一次性角色牌用过后可以留下${words && `，条件是${words}`}`}。`;
  }
  return "";
}
/** 「每次得到分数后」 instead of a condition about what was gained. */
function narrowed(type: SkillType, blocks: unknown) {
  const m = /^on\.(rivalG|g|rivalP|p)(?:ained|aid)$/.exec(type);
  const live = ((blocks ?? []) as Block[]).filter((b) => !b.off);
  const [b] = live;
  if (!m || live.length !== 1 || b.do !== "if" || b.when !== undefined)
    return undefined;
  if ((b.else as unknown[] | undefined)?.length) return undefined;
  const what = /^reward\.(\w+) (?:>= 1|> 0)$/.exec(String(b.if).trim());
  return what && RESOURCE_NAMES[what[1] as "rock"]
    ? {
        head: `${m[1].startsWith("rival") ? "对手" : ""}每次${/g/i.test(m[1].slice(-1)) ? "得到" : what[1] === "score" ? "失去" : "支付"}${RESOURCE_NAMES[what[1] as "rock"]}后`,
        blocks: b.then,
      }
    : undefined;
}
/** Which facilities a rule about building is for. */
const facilityIn = (def: ModuleDef, asked: string) => {
  const { verb } = sentenceOf("swap")!;
  return objectIn(thingsFor(verb, "rival", def), asked);
};
const headBuilds = (def: ModuleDef, asked: string) =>
  `建设${facilityIn(def, asked).object?.say ?? ""}时`;
/** 「对手每次建设红色设施后」, and what has to hold besides. */
function lastingHead(def: ModuleDef, side: SideOf, skill: Skill) {
  const said = sentenceOf(skill.type);
  const asked = askedIn(def, side, skill);
  const { object, rest } = said
    ? objectIn(thingsFor(said.verb, said.who, def), asked)
    : { object: undefined, rest: asked };
  return {
    head: countedHead(
      said ? headWords(said.who, said.verb, object?.say) : skill.name,
      everyIn(def, skill),
    ),
    need: rest ? `如果${explainField(rest)}：` : "",
  };
}
/** Another way to pay, as the official card has its one. */
function swapLine(def: ModuleDef, side: SideOf, { tab }: Skill): string {
  const v = at(def, tab.replace(/\.do$/, "")) as PaySwapDef;
  if (!v?.pay || !Object.values(v.for ?? {}).some(Boolean)) return "";
  const who = { opponent: "对手", self: "你", any: "任何玩家" };
  const asked = String(askedOf(v.when, side) ?? "");
  const { rest } = facilityIn(def, asked);
  const need = rest ? `如果${explainField(rest)}：` : "";
  const parts = [v, ...(v.also ?? [])].flatMap((one) => {
    if (!Object.values(one.for ?? {}).some(Boolean)) return [];
    const [pay, instead] = swapText(one).split("代替 ");
    const most = one.most ?? 1;
    const after = sayBlocks(def, one.do);
    const how = !instead
      ? pay
      : `可以${/^\d/.test(pay) ? `支付 ${pay}` : pay}，代替 ${instead}`;
    return `${how}${most > 1 ? `，每次建设最多 ${most} 次` : ""}${one.toOwner && v.who !== "self" ? "，付出的归你" : ""}${after ? `；${instead ? "有人这样付了以后" : "有人这样少付了以后"}，${after}` : ""}`;
  });
  const built = sayBlocks(def, v.after);
  if (built) parts.push(`建好以后，${built}`);
  return `剩余游戏：${who[v.who ?? "opponent"]}${headBuilds(def, asked)}：${need}${parts.join("；")}。`;
}
/** Rules there are only one of; some are no business of the card's text. */
function extraLine(def: ModuleDef, side: SideOf, skill: Skill): string {
  const place = skill.tab.replace(/\.do$/, "");
  const said = sentenceOf(skill.type)!;
  const { object, rest } = objectIn(
    objectsOf(said, def),
    askedIn(def, side, skill),
  );
  const need = rest ? `如果${explainField(rest)}：` : "";
  const v = at(def, place);
  const does = sayBlocks(def, v.do);
  switch (skill.type) {
    case "extra.scoreChange":
      return does && `剩余游戏：${need}得分和失分改为：${does}。`;
    case "extra.onMain":
      return (
        does &&
        `剩余游戏：每次有人执行${object?.say ?? "主要行动"}之前：${need}${does}。`
      );
    case "extra.convert":
      return (
        does && `剩余游戏：发动城市样式的特殊行动时：${need}可以改为：${does}。`
      );
    case "extra.guest":
      return does && `剩余游戏：对手可以使用：${need}${does}。`;
    case "extra.stack":
      return `剩余游戏：建设时：${need}可以建在自己已有的设施上${{ more: "，新设施的分数要更高", same: "，新设施的分数不能更低" }[v.points as "more"] ?? ""}${v.influence ? "，另外移除自己的 1 个影响力" : ""}。`;
  }
  return "";
}
function lineOf(def: ModuleDef, side: SideOf, skill: Skill): string {
  if (skill.type.startsWith("rule.")) return ruleLine(def, skill);
  if (skill.type === "swap") return swapLine(def, side, skill);
  if (skill.type.startsWith("extra.")) return extraLine(def, side, skill);
  if (skill.type === "now") {
    const said = sayBlocks(def, sideBlocks(def, side));
    return said && `立即：${said}。`;
  }
  if (skill.type === "score") {
    const v = at(def, skill.tab);
    if (v.points === undefined || v.points === "") return "";
    return `分数结算时：${v.others ? "其他玩家" : ""}${points(v.points)}。`;
  }
  const lasts = skill.type.startsWith("on.");
  const { head, need } = lasts
    ? lastingHead(def, side, skill)
    : { head: "", need: "" };
  const only =
    lasts && !askedIn(def, side, skill) && everyIn(def, skill) === undefined
      ? narrowed(skill.type, at(def, skill.tab))
      : undefined;
  const said = sayBlocks(def, only?.blocks ?? at(def, skill.tab));
  if (!said) return "";
  if (lasts) return `剩余游戏：${only?.head ?? head}：${need}${said}。`;
  const a = at(def, skill.tab.replace(/\.do$/, "")) as ActionDef;
  const turns = (a.turns ?? [])
    .map((t) => `如果${explainField(t.when)}，算作${TIMING[t.timing]}`)
    .join("；");
  // What has to be paid is said by the step that pays it.
  const asks =
    a.when && !(a.do as Block[]).some((b) => /^(?:pay|expertMarks)$/.test(b.do))
      ? `需要${explainField(a.when)}：`
      : "";
  return `${TIMING[a.timing]}：${a.once ? "整局一次：" : ""}${a.who === "opponent" ? "对手可以使用：" : a.who === "any" ? "所有玩家都可以使用：" : ""}${asks}${said}${turns && `（${turns}）`}。`;
}
