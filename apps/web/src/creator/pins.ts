/**
 * What becomes of a price, and rules that are bent, as blocks. A pack keeps
 * them apart from the blocks that are done one after the other: the game asks
 * for them while somebody pays, or all the time. To an author they are blocks
 * like any other; this file finds the place each one belongs to.
 */
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import type {
  ModuleDef,
  PayPartDef,
  PaySwapDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import { BASIC, RESOURCES } from "../../../../packages/rules/src/data.ts";
import type { SideOf } from "./dilemma.ts";
import { extraOf, EXTRAS } from "./extras.ts";
import { at, put, removeAt } from "./model.ts";
import { skillLine } from "./say-card.ts";
import {
  resultsFor,
  sentenceOf,
  typeOf,
  verbOf,
  type Result,
  type Sentence,
} from "./sentence.ts";
import {
  addSkill,
  allBlocksOf,
  askedIn,
  blocksOf,
  carried,
  resay,
  retype,
  skillsOf,
  untouched,
  type Skill,
  type SkillType,
} from "./skills.ts";
import { RULES } from "./standing.ts";
import {
  explainField,
  plain,
  print,
  read,
  resources,
  sayBlock,
} from "./words.ts";

export type PinId = Exclude<Result, "do"> | "score" | `role.${string}`;
export type PinKind = {
  id: PinId;
  label: string;
  hint: string;
  group: "资源" | "规则";
  /** What the blocks in it wait for; without it there is no room for any. */
  inside?: string;
  /** No longer offered, as something else does the same. */
  old?: boolean;
};
export const PINS: PinKind[] = [
  {
    id: "swap",
    label: "资源转换（付造价时）",
    hint: "建设设施时，用别的换掉造价里的资源",
    group: "资源",
    inside: "这样换了以后",
  },
  {
    id: "cut",
    label: "造价减少",
    hint: "建设设施时，造价里少付几个资源",
    group: "资源",
    inside: "这样少付以后",
  },
  {
    id: "score",
    label: "终局得分",
    hint: "整局结束算分时，再得几分",
    group: "资源",
  },
  ...RULES.filter((r) => r.key !== "subsidy").map((r): PinKind => ({
    id: `rule.${r.key}`,
    label: r.name,
    hint: r.hint,
    group: "规则",
  })),
  ...EXTRAS.map(({ key, label, hint, inside, old }): PinKind => ({
    id: `extra.${key}`,
    label,
    hint,
    group: "规则",
    ...(inside ? { inside } : {}),
    ...(old ? { old } : {}),
  })),
];
type Done = { def: ModuleDef; tab: string };
const placeOf = (skill: Skill) => skill.tab.replace(/\.do$/, "");
export const sentenceIn = (def: ModuleDef, skill: Skill) =>
  sentenceOf(
    skill.type,
    skill.type === "swap" ? at(def, placeOf(skill)) : undefined,
  );
/** The block a skill consists of, if it is one of these. */
export const pinOf = (def: ModuleDef, skill: Skill): PinKind | undefined => {
  const result =
    skill.type === "score" ? "score" : sentenceIn(def, skill)?.result;
  return PINS.find((v) => v.id === result);
};
/** The way to pay as it stands; older cards have one without anything set. */
export const swapIn = (def: ModuleDef, skill: Skill): PaySwapDef =>
  skill.type === "swap"
    ? at(def, placeOf(skill))
    : { pay: { cash: 1 }, for: { basic: 1 } };
/** All a skill does to a price: the first one, then those added to it. */
export const partsIn = (def: ModuleDef, skill: Skill): PayPartDef[] => {
  const v = swapIn(def, skill);
  return [v, ...(v.also ?? [])];
};
export const partPath = (skill: Skill, part: number) =>
  part ? `${placeOf(skill)}.also.${part - 1}` : placeOf(skill);
export const isCut = (v: PayPartDef) => !Object.values(v.pay).some(Boolean);
/** 「对手可以把 1 金券 换成 造价里的 1 任意基础资源」 */
export function pinWords(
  def: ModuleDef,
  side: SideOf,
  skill: Skill,
  part = 0,
): string {
  const said = sentenceIn(def, skill);
  if (said?.result.startsWith("extra.")) return extraWords(def, skill);
  if (said?.result !== "swap" && said?.result !== "cut")
    return (
      skillLine(def, side, skill)
        .replace(/^[^：]*：/, "")
        .replace(/。$/, "") || pinOf(def, skill)!.hint.replace(/。$/, "")
    );
  const v = partsIn(def, skill)[part];
  const cut = isCut(v);
  const who = { me: "我", rival: "对手", any: "任何人", time: "" }[said.who];
  const { basic, ...fixed } = v.for;
  const less = [
    ...(basic ? [`${basic} 任意基础资源`] : []),
    ...(Object.values(fixed).some(Boolean) ? [resources(fixed)] : []),
  ].join("、");
  const most = v.most ?? 1;
  return [
    cut
      ? `${who}少付造价里的 ${less || "什么"}`
      : `${who}可以把 ${resources(v.pay)} 换成造价里的 ${less || "什么"}`,
    ...(most > 1 ? [`一次建设最多 ${most} 次`] : []),
    ...(v.toOwner && said.who !== "me" && !cut ? ["付给我"] : []),
  ].join("，");
}
/** What is set on it; the blocks in it say the rest themselves. */
function extraWords(def: ModuleDef, skill: Skill): string {
  const { key, hint } = extraOf(skill.type)!;
  const e = def.expert!;
  switch (key) {
    case "convert":
      return `可以换成「${plain(e.convert!.label)}」${e.convert!.required ? `，用掉 ${e.convert!.required} 个标记` : ""}`;
    case "guest":
      return `对手可以用「${plain(e.guest!.label)}」`;
    case "stack":
      return `设施可以建在自己已有的设施上${{ more: "，分数要更高", same: "，分数不能更低", any: "" }[e.stack!.points]}${e.stack!.influence ? "，另外移除自己 1 个影响力" : ""}`;
    case "extraSite":
      return `设施可以建在「${e.extraSite!.name}」里`;
    case "patternNote":
      return `样式上写着「${e.patternNote!.label}」：${e.patternNote!.lines.filter(Boolean).join("")}`;
    case "sharedLevel":
      return `企业等级算作 ${explainField(e.sharedLevel)}`;
  }
  return hint;
}
const skillAt = (def: ModuleDef, side: SideOf | undefined, tab: string) =>
  skillsOf(def, side).find((v) => v.tab === tab)!;
/**
 * Adds one of them where an author asks for it. A skill that does nothing yet
 * becomes it; one with blocks of its own stays, and a new one stands beside
 * it, as the game asks for the two at different times.
 */
export function addPin(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
  id: PinId,
): Done & { made: boolean; had?: boolean; part?: number } {
  const only = extraOf(id);
  // There is only one of them: show it instead of adding another.
  if (only && at(def, `expert.${only.key}`))
    return { def, tab: `expert.${only.key}.do`, made: false, had: true };
  // A level has no condition, so it is the same whatever side is chosen.
  if (side && id === "extra.sharedLevel")
    return { ...addSkill(def, undefined, id), made: true };
  const now = sentenceIn(def, skill);
  const fits = !!now && resultsFor(now.who, now.verb).some(([v]) => v === id);
  const sentence: Sentence = fits
    ? { ...now, result: id as Result }
    : id === "swap" || id === "cut"
      ? {
          who: !now || now.who === "time" ? "rival" : now.who,
          verb: verbOf("build"),
          result: id,
        }
      : (sentenceOf(id) ?? {
          who: "me",
          verb: verbOf("build"),
          result: "do",
        });
  const asked = now ? askedIn(def, side, skill) : "";
  const blocks = blocksOf(def, side, skill);
  const free =
    now?.result === "do" &&
    (!blocks.length || untouched(skill.type, blocks, asked));
  if (id === "score")
    return {
      ...(free
        ? retype(def, side, skill, "score")
        : addSkill(def, side, "score")),
      made: !free,
    };
  if ((id === "swap" || id === "cut") && now?.verb.id === "build" && !free) {
    if (now.result === "swap" || now.result === "cut") {
      const next = settable(def, side, skill);
      const place = next.tab.replace(/\.do$/, "");
      const v = at(next.def, place) as PaySwapDef;
      const more = [
        ...(v.also ?? []),
        { pay: id === "cut" ? {} : { cash: 1 }, for: { basic: 1 } },
      ];
      return {
        def: put(next.def, `${place}.also`, more),
        tab: next.tab,
        made: false,
        part: more.length,
      };
    }
    // What it did so far is done once the facility stands.
    const ast = read(asked);
    const kept = read(carried(asked, skill.type, "swap"));
    if (
      now.result === "do" &&
      (ast ? print(ast) : "") === (kept ? print(kept) : "")
    ) {
      const next = resay(def, side, skill, sentence);
      const place = next.tab.replace(/\.do$/, "");
      const { do: after, ...v } = at(next.def, place) as PaySwapDef;
      return {
        def: put(next.def, place, { ...v, after }),
        tab: next.tab,
        made: false,
      };
    }
  }
  if (free)
    return withPlace({ ...resay(def, side, skill, sentence), made: false }, id);
  const type = typeOf(sentence) as SkillType;
  const rule =
    type.startsWith("rule.") && RULES.find((r) => id.endsWith(r.key));
  const next = addSkill(
    def,
    side,
    type,
    [],
    undefined,
    fits && !(rule && rule.amount)
      ? carried(asked, skill.type, type)
      : undefined,
  );
  return withPlace(
    {
      ...resay(next.def, side, skillAt(next.def, side, next.tab), sentence),
      made: true,
    },
    id,
  );
}
/** A place for facilities needs something that remembers what is there. */
function withPlace<T extends Done>(done: T, id: PinId): T {
  if (id !== "extra.extraSite") return done;
  const zones = (done.def.zones ?? {}) as Record<string, object>;
  let name = "专属区域";
  for (let n = 2; Object.hasOwn(zones, name); n++) name = `专属区域${n}`;
  const def = put(done.def, "zones", {
    ...zones,
    [name]: { label: name, start: [], facilities: true },
  });
  return { ...done, def: put(def, "expert.extraSite.zone", name) };
}
/** Takes it away again, with what hangs on it or without. */
export function dropPin(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
  keep: boolean,
  part = 0,
): Done | undefined {
  const said = sentenceIn(def, skill);
  if (skill.type === "swap") {
    const place = placeOf(skill);
    const { also = [], after = [], ...v } = at(def, place) as PaySwapDef;
    const gone = part ? also[part - 1] : v;
    const left = [...((keep && gone.do) || []), ...after];
    if (also.length) {
      const { name, who, when } = v;
      const [first, ...rest] = [v, ...also].filter((_, i) => i !== part);
      return {
        def: put(def, place, {
          ...(name ? { name } : {}),
          ...(who ? { who } : {}),
          ...(when === undefined ? {} : { when }),
          ...first,
          ...(rest.length ? { also: rest } : {}),
          ...(left.length ? { after: left } : {}),
        }),
        tab: skill.tab,
      };
    }
    const { do: _, ...bare } = v;
    return resay(
      put(def, place, { ...bare, ...(left.length ? { do: left } : {}) }),
      side,
      skill,
      { ...said!, result: "do" },
    );
  }
  // Nothing else can come of such a sentence.
  if (!said?.verb.on?.[said.who]) return undefined;
  const from =
    keep || !Array.isArray(at(def, skill.tab))
      ? def
      : put(def, skill.tab, undefined);
  return resay(from, side, skill, { ...said, result: "do" });
}

const plainly = (v: unknown, kinds: readonly string[]) =>
  Object.fromEntries(
    Object.entries((v ?? {}) as object).filter(
      ([k, n]) => kinds.includes(k) && Number.isInteger(n) && n >= 1 && n <= 99,
    ),
  );
/** 「建好以后」 becomes 「付造价时」, for one block of the skill. */
export function whilePaying(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
  path: string,
): Done & { made: boolean } {
  const block = at(def, path) as Block;
  const pay = plainly(block.from, RESOURCES);
  const less = plainly(
    block.to,
    RESOURCES.filter((r) => r !== "score"),
  );
  const most = Number(block.most);
  const next = addPin(removeAt(def, path), side, skill, "swap");
  const place =
    next.tab.replace(/\.do$/, "") + (next.part ? `.also.${next.part - 1}` : "");
  return {
    ...next,
    def: put(next.def, place, {
      ...at(next.def, place),
      ...(Object.keys(pay).length ? { pay } : {}),
      ...(Object.keys(less).length ? { for: less } : {}),
      ...(Number.isInteger(most) && most > 1 && most <= 20 ? { most } : {}),
    }),
  };
}
/** The other way round. */
export function onceBuilt(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
  part = 0,
): Done {
  const { who } = swapIn(def, skill);
  const { pay, for: less, most } = partsIn(def, skill)[part];
  const { basic, ...fixed } = less;
  const to = basic
    ? { ...fixed, [BASIC[0]]: (fixed[BASIC[0]] ?? 0) + basic }
    : fixed;
  const next = dropPin(def, side, skill, true, part)!;
  const list = /^expert\.swaps\./.test(next.tab)
    ? next.tab.replace(/do$/, "after")
    : next.tab;
  return {
    ...next,
    def: put(next.def, list, [
      {
        do: "exchange",
        from: pay,
        to,
        ...(most ? { most } : {}),
        ...(who === "self" ? {} : { who: "actor" }),
      },
      ...((at(next.def, list) ?? []) as Block[]),
    ]),
  };
}
/** The first change to a way of paying older cards could not set. */
export const settable = (
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
): Done =>
  skill.type === "swap"
    ? { def, tab: skill.tab }
    : retype(def, side, skill, "swap");

/** What a skill has that another type of the menu has no place for. */
export function lostBy(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
  type: SkillType,
): string[] {
  const at_ = side ?? { round: 1, half: "a" };
  const blocks = blocksOf(def, side, skill);
  const pin = skill.type === "score" ? undefined : pinOf(def, skill);
  if (skill.type === "score") {
    const { points, others } = at(def, skill.tab);
    return type === "score" || (points === 1 && !others) ? [] : ["终局得几分"];
  }
  return [
    ...(skill.type === "swap"
      ? partsIn(def, skill).map((_, i) => pinWords(def, at_, skill, i))
      : pin
        ? [pinWords(def, at_, skill)]
        : []),
    // Points at the end are a number: no blocks fit there.
    ...(type === "score" &&
    !untouched(skill.type, blocks, askedIn(def, side, skill))
      ? allBlocksOf(def, side, skill).map((b) => plain(sayBlock(b)))
      : []),
  ];
}

/** What a role card changes for as long as it stays on the table. */
export const ROLE_PINS: PinKind[] = [
  {
    id: "role.paysBasics",
    label: "资源转换（付款时）",
    hint: "付基础资源时，用牌上的标记换掉几个，和异客一样",
    group: "资源",
  },
  {
    id: "role.dual",
    label: "策略和计谋都用",
    hint: "下次用角色时策略和计谋都用，然后这张进弃牌区，和阿米娅一样",
    group: "规则",
  },
  {
    id: "role.cityMove",
    label: "移动城市更省",
    hint: "移动城市少付源石，还可以在走过的航道放影响力",
    group: "规则",
  },
];
const ROLE_START: Record<string, unknown> = {
  paysBasics: 2,
  dual: true,
  cityMove: { oreDiscount: 1, placeRoad: false },
};
/** `roles.2` for the effects of a card that can stay; none for the others. */
export const stayingRole = (path: string) =>
  /^(roles\.\d+)\.(?:tactic|lasting)\b/.exec(path)?.[1];
export const rolePins = (def: ModuleDef, role: string) =>
  ROLE_PINS.filter(({ id }) => at(def, `${role}.lasting.${id.slice(5)}`));
export const addRolePin = (def: ModuleDef, role: string, id: PinId) =>
  at(def, `${role}.lasting.${id.slice(5)}`)
    ? def
    : put(def, `${role}.lasting`, {
        ...at(def, `${role}.lasting`),
        [id.slice(5)]: structuredClone(ROLE_START[id.slice(5)]),
      });
export const rolePinWords = (def: ModuleDef, role: string, id: PinId) => {
  const v = at(def, `${role}.lasting.${id.slice(5)}`);
  return id === "role.paysBasics"
    ? `我可以把 1 个牌上的标记 换成要付的 1 任意基础资源，每次付款最多 ${v} 次`
    : id === "role.dual"
      ? "下次用角色时策略和计谋都用，然后这张进弃牌区"
      : `移动城市少付 ${v.oreDiscount} 源石${v.placeRoad ? "，走过的航道也放 1 个影响力" : ""}`;
};
/** Whether anything on the card lets it stay. */
export const staysOut = (def: ModuleDef, role: string) => {
  const r = at(def, role);
  return (
    r?.tactic === "original" ||
    JSON.stringify([r?.strategy, r?.tactic]).includes('"do":"stay"')
  );
};
