/**
 * The skills of one side of a dilemma, or without a side those that the
 * entrepreneur always has. A pack keeps them in three places:
 * what is done once on choosing the side stands in the effect all sides
 * share, buttons are actions of the entrepreneur, and what lasts hangs on a
 * moment of the game behind `side(5) == 'A'`. Here they are one list, and a
 * skill moves from one place to another when its type changes.
 */
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import type {
  ActionDef,
  ModuleDef,
  PaySwapDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import type { Ast } from "../../../../packages/rules/src/mods/formula.ts";
import { EXPERT_EVENTS } from "../../../../packages/rules/src/mods/pack.ts";
import { expertGiven } from "../../../../packages/rules/src/mods/slots.ts";
import {
  dilemmaPath,
  settleSide,
  sideBlocks,
  sidePath,
  SIDES,
  type SideOf,
} from "./dilemma.ts";
import { extraOf, EXTRAS } from "./extras.ts";
import { doerIn, withDoer } from "./block-edit.ts";
import { at, put, removeAt } from "./model.ts";
import {
  MOMENT_NAMES,
  PAYER,
  readHead,
  uncounted,
  sentenceOf,
  typeOf as typeSaid,
  type Sentence,
} from "./sentence.ts";
import {
  dropTerm,
  putTerm,
  putTerms,
  ruleOf,
  RULES,
  speaksOf,
  termAt,
  termsOf,
} from "./standing.ts";
import { plain, print, read } from "./words.ts";

export const sideTab = ({ round, half }: SideOf) => `side.${round}.${half}`;
const letter = (side: SideOf) => side.half.toUpperCase() as "A" | "B";
export const chosen = (side: SideOf) =>
  `side(${side.round}) == '${letter(side)}'`;

/** Moments a skill can wait for, as an author says them. */
export const MOMENTS: Record<string, string> = MOMENT_NAMES;
export const SWAP_NAME = "建设的造价可以资源转换";
export type SkillType =
  | "now"
  | "quick"
  | "main"
  | "free"
  | "varies"
  | "once"
  | "score"
  | "swap"
  | `rule.${string}`
  | `extra.${string}`
  | `on.${string}`;
/** What lasts is one entry in the menus; a sentence says the rest. */
export const LASTING = "lasting";
export const TYPES: {
  group: string;
  types: [SkillType | typeof LASTING, string][];
}[] = [
  { group: "选了就生效", types: [["now", "选这一面时，立刻做一次"]] },
  {
    group: "自己点按钮",
    types: [
      ["quick", "快速行动"],
      ["main", "特殊行动（占用主要行动）"],
      ["free", "不占行动"],
      ["varies", "按条件变化"],
      ["once", "一次性（整局只能用一次）"],
    ],
  },
  {
    group: "自动发生",
    types: [
      [LASTING, "永续（谁做了什么，就怎样）"],
      ["score", "终局计分"],
    ],
  },
];
/** The kinds a skill can be: of a side, or of the entrepreneur itself. */
export const typesFor = (side?: SideOf): typeof TYPES =>
  side
    ? TYPES
    : [
        {
          group: "开局做一次",
          types: [["on.companies", `开局（${EXPERT_EVENTS.companies}）`]],
        },
        ...TYPES.slice(1),
      ];
/** The entry of the menu a type stands under. */
export const menuType = (type: SkillType): SkillType | typeof LASTING =>
  sentenceOf(type) ? LASTING : type;
/** What an entry of the menu begins as. */
export const typeFrom = (entry: string): SkillType =>
  entry === LASTING ? "on.gained" : (entry as SkillType);
export const TIMINGS: [ActionDef["timing"], string][] = [
  ["quick", "快速行动"],
  ["main", "特殊行动（占用主要行动）"],
  ["free", "不占行动"],
];
export type Skill = {
  /** The tab it is edited in: its blocks, or the side for the first one. */
  tab: string;
  type: SkillType;
  /** What kind it is, in a word. */
  kind: string;
  name: string;
  /** Also a skill of the other side. */
  both?: boolean;
};

const typeOf = (a: ActionDef): SkillType =>
  a.turns?.length ? "varies" : a.once ? "once" : a.timing;
const KINDS: Record<string, string> = {
  now: "立刻",
  quick: "快速",
  main: "特殊",
  free: "不占行动",
  varies: "变化",
  once: "一次性",
  score: "终局",
  swap: "永续",
};
const same = (formula: unknown, text: string) => {
  const ast = read(formula);
  return !!ast && print(ast) === text;
};
/** What something asks besides `head`; undefined if it does not ask that. */
function beyond(when: unknown, head: string): string | undefined {
  const ast = read(when);
  const text = ast ? print(ast) : "";
  if (text === head) return "";
  if (!text.startsWith(`${head} && `)) return undefined;
  // Without the brackets it only needed beside the other.
  const rest = read(text.slice(head.length + 4));
  return rest ? print(rest) : undefined;
}
/** What a scoring entry asks besides the side; undefined if not of the side. */
const besides = (when: unknown, side: SideOf) => beyond(when, chosen(side));
/**
 * A block that does nothing but hold one lasting skill: of a side behind
 * `side(5) == 'A'`, of the entrepreneur itself behind `true`. What else has
 * to hold stands behind that.
 */
const heldFor = (
  b: Block | undefined,
  side: SideOf | undefined,
): string | undefined =>
  b?.do === "if" &&
  !b.off &&
  b.when === undefined &&
  !(b.else as unknown[] | undefined)?.length
    ? side
      ? besides(b.if, side)
      : beyond(b.if, "true")
    : undefined;
const holds = (b: Block | undefined, side?: SideOf) =>
  heldFor(b, side) !== undefined;
const heldBy = (b: Block | undefined) =>
  holds(b) || SIDES.some((s) => holds(b, s));
const holding = (side: SideOf | undefined, asked?: string) =>
  side ? onSide(side, asked)! : asked ? `true && (${asked})` : "true";
/** Bent rules: those of a side, or those that always hold. */
const ruleSkills = (def: ModuleDef, side?: SideOf): Skill[] =>
  RULES.flatMap((rule) =>
    termsOf(def, rule).flatMap((t, i): Skill[] =>
      (side ? speaksOf(t, side) : t.round === undefined)
        ? [
            {
              tab: `rule.${rule.key}.${i}`,
              type: `rule.${rule.key}`,
              kind: "永续",
              name: rule.name,
              ...(side && !t.half ? { both: true } : {}),
            },
          ]
        : [],
    ),
  );
/** Other ways to pay: those of a side, or those there always are. */
const swapSkills = (def: ModuleDef, side?: SideOf): Skill[] =>
  (def.expert!.swaps ?? []).flatMap((v, i): Skill[] =>
    (
      side
        ? besides(v.when, side) !== undefined
        : !SIDES.some((s) => besides(v.when, s) !== undefined)
    )
      ? [
          {
            tab: `expert.swaps.${i}.do`,
            type: "swap",
            kind: KINDS.swap,
            name: v.name || SWAP_NAME,
          },
        ]
      : [],
  );
/** What the entrepreneur has once at most: of a side by its condition. */
const extraSkills = (def: ModuleDef, side?: SideOf): Skill[] =>
  EXTRAS.flatMap(({ key, label }): Skill[] => {
    const value = def.expert![key];
    if (value === undefined || value === null || value === "") return [];
    const when = typeof value === "object" ? value.when : undefined;
    return (
      side
        ? besides(when, side) !== undefined
        : !SIDES.some((s) => besides(when, s) !== undefined)
    )
      ? [
          {
            tab: `expert.${key}.do`,
            type: `extra.${key}`,
            kind: "永续",
            name: label,
          },
        ]
      : [];
  });
const momentName = (key: string) =>
  MOMENTS[key] ?? EXPERT_EVENTS[key as "cleanup"];
/** Skills that hang on one moment, each in a block of its own. */
const heldSkills = (key: string, list: Block[], side?: SideOf): Skill[] =>
  list.flatMap((b, i): Skill[] =>
    holds(b, side)
      ? [
          {
            tab: `expert.on.${key}.${i}.then`,
            type: `on.${key}`,
            kind: "永续",
            name: String(b.memo ?? "") || momentName(key),
          },
        ]
      : [],
  );
/** What the entrepreneur does whichever sides are chosen. */
function ownSkills(def: ModuleDef): Skill[] {
  const e = def.expert!;
  return [
    ...Object.entries(e.on ?? {}).flatMap(([key, list]): Skill[] =>
      key === "dilemma"
        ? []
        : [
            // Blocks without a holder of their own are one skill together.
            ...(list.length && list.every(heldBy)
              ? []
              : [
                  {
                    tab: `expert.on.${key}`,
                    type: `on.${key}` as SkillType,
                    kind: key === "companies" ? "开局" : "永续",
                    name: momentName(key),
                  },
                ]),
            ...heldSkills(key, list),
          ],
    ),
    ...(e.actions ?? []).flatMap((a, i): Skill[] =>
      a.uses === undefined
        ? [
            {
              tab: `expert.actions.${i}.do`,
              type: typeOf(a),
              kind: KINDS[typeOf(a)],
              name: plain(a.label) || "没有名字",
            },
          ]
        : [],
    ),
    ...(e.scores ?? []).flatMap((v, i): Skill[] =>
      SIDES.some((s) => besides(v.when, s) !== undefined)
        ? []
        : [
            {
              tab: `expert.scores.${i}`,
              type: "score",
              kind: KINDS.score,
              name: v.name || "终局计分",
            },
          ],
    ),
    ...swapSkills(def),
    ...ruleSkills(def),
    ...extraSkills(def),
  ];
}
/** Where the author's own order of the skills is kept, with the face. */
const orderPath = (side?: SideOf) =>
  side
    ? `${dilemmaPath(side.round)}.face.order.${letter(side)}`
    : "expert.face.order.own";
/** A name for every skill that stays when others move: `now`, `score#2`. */
export function keysOf(def: ModuleDef, list: Skill[]): string[] {
  const seen: Record<string, number> = {};
  // Counted as they are stored, not as they are shown.
  const spot = (v: Skill) => Number(/\.(\d+)(?:\.|$)/.exec(v.tab)?.[1] ?? 0);
  const keys = new Map(
    [...list]
      .sort((a, b) => spot(a) - spot(b))
      .map((v) => {
        const action = /^expert\.actions\.(\d+)/.exec(v.tab);
        if (action)
          return [v, `a:${def.expert!.actions![Number(action[1])].id}`];
        const kind = v.type;
        seen[kind] = (seen[kind] ?? 0) + 1;
        return [v, kind === "now" ? kind : `${kind}#${seen[kind]}`];
      }),
  );
  return list.map((v) => keys.get(v)!);
}
/** All skills in the order their author wants them in. */
export function skillsOf(def: ModuleDef, side?: SideOf): Skill[] {
  const all = storedSkills(def, side);
  const order: unknown = at(def, orderPath(side));
  if (!Array.isArray(order) || !order.length) return all;
  const keys = keysOf(def, all);
  const rank = (i: number) => {
    const n = order.indexOf(keys[i]);
    return n < 0 ? order.length + i : n;
  };
  return all
    .map((v, i) => [v, rank(i)] as const)
    .sort((a, b) => a[1] - b[1])
    .map(([v]) => v);
}
/** Those that do something; one more while it is open and still empty. */
export function shownSkills(
  def: ModuleDef,
  side: SideOf | undefined,
  tab?: string,
): Skill[] {
  const all = skillsOf(def, side);
  return all.filter(
    (v) =>
      v.type !== "now" ||
      v.tab === tab ||
      all.length === 1 ||
      (side && sideBlocks(def, side).length > 0),
  );
}
/** 技能一, 技能二: what a skill is called where its kind stands beside it. */
export const skillName = (i: number) =>
  `技能${["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"][i] ?? i + 1}`;
/** Puts a skill in the place of another; both in the list and in the game. */
export function arrangeSkills(
  def: ModuleDef,
  side: SideOf | undefined,
  moved: string,
  onto: string,
): { def: ModuleDef; tab: string } {
  const list = skillsOf(def, side);
  const from = list.findIndex((v) => v.tab === moved);
  const to = list.findIndex((v) => v.tab === onto);
  if (from < 0 || to < 0 || from === to) return { def, tab: moved };
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  // Those kept in one list change places there: buttons follow in the game.
  const homes = new Map<string, { index: number; skill: Skill }[]>();
  for (const skill of next) {
    const m = /^(expert\.(?:actions|scores|swaps|on\.\w+))\.(\d+)(?:\.|$)/.exec(
      skill.tab,
    );
    if (m)
      homes.set(m[1], [
        ...(homes.get(m[1]) ?? []),
        { index: Number(m[2]), skill },
      ]);
  }
  const tabs = new Map(next.map((v) => [v.tab, v.tab]));
  let out = def;
  for (const [home, some] of homes) {
    const spots = some.map((v) => v.index).sort((a, b) => a - b);
    const kept = [...(at(def, home) as unknown[])];
    some.forEach(({ index, skill }, i) => {
      kept[spots[i]] = (at(def, home) as unknown[])[index];
      tabs.set(
        skill.tab,
        skill.tab.replace(`${home}.${index}`, `${home}.${spots[i]}`),
      );
    });
    out = put(out, home, kept);
  }
  const stored = storedSkills(out, side);
  const sorted = next.map((v) =>
    stored.find((x) => x.tab === tabs.get(v.tab))!,
  );
  const plainly = sorted.every((v, i) => v === stored[i]);
  out = put(out, orderPath(side), plainly ? undefined : keysOf(out, sorted));
  // Nothing of an order stays behind once it is the usual one.
  const face = orderPath(side).replace(/\.order\.\w+$/, "");
  if (plainly && !Object.keys(at(out, `${face}.order`) ?? {}).length)
    out = put(out, `${face}.order`, undefined);
  if (plainly && !Object.keys(at(out, face) ?? {}).length)
    out = put(out, face, undefined);
  return { def: out, tab: tabs.get(moved)! };
}
function storedSkills(def: ModuleDef, side?: SideOf): Skill[] {
  if (!side) return def.expert ? ownSkills(def) : [];
  const e = def.expert!;
  const S = letter(side);
  return [
    {
      tab: sideTab(side),
      type: "now",
      kind: KINDS.now,
      name: "选了这一面时",
    },
    ...(e.actions ?? []).flatMap((a, i): Skill[] =>
      a.uses === side.round && (!a.side || a.side === S)
        ? [
            {
              tab: `expert.actions.${i}.do`,
              type: typeOf(a),
              kind: KINDS[typeOf(a)],
              name: plain(a.label) || "没有名字",
              ...(a.side ? {} : { both: true }),
            },
          ]
        : [],
    ),
    ...Object.entries(e.on ?? {}).flatMap(([key, list]) =>
      key === "dilemma" ? [] : heldSkills(key, list, side),
    ),
    ...(e.scores ?? []).flatMap((v, i): Skill[] =>
      besides(v.when, side) !== undefined
        ? [
            {
              tab: `expert.scores.${i}`,
              type: "score",
              kind: KINDS.score,
              name: v.name || "终局计分",
            },
          ]
        : [],
    ),
    ...swapSkills(def, side),
    ...ruleSkills(def, side),
    ...extraSkills(def, side),
  ];
}
/** What a side opens with: its first skill that does something. */
export function openTab(def: ModuleDef, side: SideOf): string {
  return shownSkills(def, side)[0].tab;
}
/** The side a skill's tab belongs to; `near` settles one of both sides. */
export function sideOfSkill(
  def: ModuleDef | undefined,
  tab: string,
  near?: SideOf,
): SideOf | undefined {
  if (!def?.expert) return undefined;
  const found = SIDES.filter((s) =>
    skillsOf(def, s).some((v) => v.tab === tab),
  );
  return (
    found.find((s) => s.round === near?.round && s.half === near.half) ??
    found[0]
  );
}
/**
 * Other places of the entrepreneur that ask for this side: its pieces, its
 * numbers with a name, the cards beside it. What they do is part of the side,
 * but no skill that could be moved.
 */
export function mentionsOf(def: ModuleDef, side: SideOf): string[] {
  const seen = new Set<string>();
  const here = (text: string) => {
    if (!text.includes(`side(${side.round})`)) return false;
    const plainly = text.replace(/"/g, "'").replace(/\s+/g, " ");
    return (
      plainly.includes(chosen(side)) ||
      new RegExp(`side\\(${side.round}\\)(?! ==)`).test(plainly)
    );
  };
  const {
    on: _on,
    actions: _a,
    scores: _s,
    swaps: _w,
    dilemmas: _d,
    ...e
  } = def.expert!;
  const look = (path: string, value: unknown) => {
    if (here(JSON.stringify(value) ?? "")) seen.add(path);
  };
  for (const [key, value] of Object.entries(e))
    if (
      !RULES.some((r) => r.key === key) &&
      (key === "sharedLevel" || !EXTRAS.some((r) => r.key === key))
    )
      look(`expert.${key}`, value);
  for (const key of ["formulas", "parts", "pieces"] as const)
    for (const [name, value] of Object.entries(
      (def as unknown as Record<string, object>)[key] ?? {},
    ))
      look(`${key}.${name}`, value);
  return [...seen];
}
/** Blocks for this side among those written for a moment by hand. */
export const looseOf = (def: ModuleDef, side: SideOf) =>
  Object.entries(def.expert?.on ?? {}).flatMap(([key, list]) =>
    key === "dilemma"
      ? []
      : list.flatMap((block, i) =>
          !holds(block, side) &&
          !block.off &&
          JSON.stringify([block.when, block.if]).includes(chosen(side))
            ? [{ block, key, path: `expert.on.${key}.${i}` }]
            : [],
        ),
  );

const newAction = (def: ModuleDef, side?: SideOf): ActionDef => {
  const all = def.expert!.actions ?? [];
  const taken = new Set(all.map((a) => a.id));
  let n = all.length + 1;
  while (taken.has(`action-${n}`)) n++;
  return {
    id: `action-${n}`,
    label: skillName(
      side
        ? shownSkills(def, side).filter(
            (v) => v.type !== "now" || sideBlocks(def, side).length,
          ).length
        : skillsOf(def).length,
    ),
    timing: "quick",
    // Once a round, which its page can change.
    ...(side ? tied(def, side) : { own: true }),
    do: [],
  };
};
/**
 * An action that is used up with the marker of its dilemma: once a round,
 * and one of the player's own markers lies on the card until then.
 */
export const isStamped = (a: ActionDef) =>
  a.uses !== undefined && !a.again && (!a.own || !!a.stamp);
/** It takes the marker of the side, which there is one of. */
export const isShared = (a: ActionDef) => isStamped(a) && !a.own;
/** The other skills of a side that take its one marker. */
const sharers = (def: ModuleDef, { round, half }: SideOf) =>
  (def.expert?.actions ?? []).filter(
    (a) =>
      a.uses === round &&
      (!a.side || a.side === half.toUpperCase()) &&
      isShared(a),
  );
/** 「未使用 / 已使用」 stands on the sides that have such an action. */
export function restamp(before: ModuleDef, after: ModuleDef): ModuleDef {
  const has = (def: ModuleDef, side: SideOf) => sharers(def, side).length > 0;
  let next = after;
  // The first with a marker takes that of the side, once nobody has it.
  for (const side of SIDES) {
    if (has(next, side)) continue;
    const i = (next.expert?.actions ?? []).findIndex(
      (a) => a.uses === side.round && a.side === letter(side) && isStamped(a),
    );
    if (i < 0) continue;
    const { own: _o, stamp: _s, ...a } = next.expert!.actions![i];
    next = put(next, `expert.actions.${i}`, a);
  }
  for (const side of SIDES) {
    const path = `${dilemmaPath(side.round)}.marked`;
    const now: string[] = at(next, path) ?? [];
    const S = letter(side);
    const want = has(next, side);
    if (want === now.includes(S) || (!want && !has(before, side))) continue;
    const marks = want ? [...now, S].sort() : now.filter((v) => v !== S);
    next = put(next, path, marks.length ? marks : undefined);
  }
  return next;
}
/** What makes an action one of the side. */
const tied = (def: ModuleDef, side: SideOf): Partial<ActionDef> => {
  // The side has one marker: a second skill brings one of its own.
  return {
    uses: side.round,
    side: letter(side),
    ...(sharers(def, side).length ? { own: true, stamp: true } : {}),
  };
};
/** What an action keeps besides its type. */
function typed(a: ActionDef, type: SkillType): ActionDef {
  const { turns, once: _, ...rest } = a;
  if (type === "varies")
    return {
      ...rest,
      turns: turns ?? [
        {
          when: "me.cash >= 3",
          timing: a.timing === "quick" ? "main" : "quick",
        },
      ],
    };
  if (type === "once") {
    const { again: _again, ...one } = rest;
    return { ...one, once: true };
  }
  return { ...rest, timing: type as ActionDef["timing"] };
}
const isAction = (type: SkillType) =>
  ["quick", "main", "free", "varies", "once"].includes(type);

/** Adds a bent rule, for a side or for good. */
function addRule(
  def: ModuleDef,
  side: SideOf | undefined,
  type: SkillType,
  rest?: string,
) {
  const rule = ruleOf(type)!;
  const terms = termsOf(def, rule);
  const start = rule.amount
    ? "1"
    : rule.key === "blocksCity"
      ? "any(influence('self', [place]))"
      : "";
  return {
    def: putTerms(def, rule, [...terms, { ...side, rest: rest ?? start }]),
    tab: `${type}.${terms.length}`,
  };
}
/** Adds a skill as the last of a side; the tab is where it is edited. */
export function addSkill(
  def: ModuleDef,
  side: SideOf | undefined,
  type: SkillType,
  blocks: Block[] = [],
  name?: string,
  /** What else has to hold, for a lasting one. */
  asked?: string,
  /** Every how many times, for one at a moment. */
  every?: unknown,
): { def: ModuleDef; tab: string } {
  const stored = counting(
    storeSkill(def, side, type, blocks, name, asked),
    type,
    every,
  );
  const next = { ...stored, def: restamp(def, stored.def) };
  const last = skillsOf(next.def, side).at(-1);
  return type === "now" || !last
    ? next
    : arrangeSkills(next.def, side, next.tab, last.tab);
}
function storeSkill(
  def: ModuleDef,
  side: SideOf | undefined,
  type: SkillType,
  blocks: Block[] = [],
  name?: string,
  asked?: string,
): { def: ModuleDef; tab: string } {
  const e = def.expert!;
  if (type === "now") {
    if (!side) return { def, tab: "face" };
    if (!blocks.length) return { def, tab: sideTab(side) };
    const path = sidePath(def, side);
    const next = put(def, path, [...sideBlocks(def, side), ...blocks]);
    return { def: settleSide(next, side, path), tab: sideTab(side) };
  }
  if (isAction(type)) {
    const i = e.actions?.length ?? 0;
    const action = typed(newAction(def, side), type);
    const next = put(def, `expert.actions`, [
      ...(e.actions ?? []),
      { ...action, ...(name ? { label: name } : {}), do: blocks },
    ]);
    return { def: next, tab: `expert.actions.${i}.do` };
  }
  if (type === "swap") {
    const i = e.swaps?.length ?? 0;
    return {
      def: put(def, "expert.swaps", [
        ...(e.swaps ?? []),
        {
          ...(name ? { name } : {}),
          pay: { cash: 1 },
          for: { basic: 1 },
          ...(side || asked ? { when: onSide(side, asked) } : {}),
          ...(blocks.length ? { do: blocks } : {}),
        },
      ]),
      tab: `expert.swaps.${i}.do`,
    };
  }
  if (type === "score") {
    const i = e.scores?.length ?? 0;
    return {
      def: put(def, "expert.scores", [
        ...(e.scores ?? []),
        {
          name: name || `终局计分 ${i + 1}`,
          points: 1,
          ...(side ? { when: chosen(side) } : {}),
        },
      ]),
      tab: `expert.scores.${i}`,
    };
  }
  if (ruleOf(type)) return addRule(def, side, type, asked || undefined);
  const extra = extraOf(type);
  if (extra) {
    const tab = `expert.${extra.key}.do`;
    // One at most: whoever asks for another is shown the one there is.
    if (at(def, `expert.${extra.key}`)) return { def, tab };
    const value = structuredClone(extra.start);
    return {
      def: put(
        def,
        `expert.${extra.key}`,
        typeof value === "object"
          ? {
              ...value,
              when: onSide(side, asked) ?? "true",
              ...(extra.inside ? { do: blocks } : {}),
            }
          : value,
      ),
      tab,
    };
  }
  const list = e.on?.[type.slice(3)] ?? [];
  // Before the first round there is nothing to tell apart.
  if (!side && type === "on.companies")
    return {
      def: put(def, `expert.${type}`, [...list, ...blocks]),
      tab: `expert.${type}`,
    };
  return {
    def: put(def, `expert.${type}`, [
      ...list,
      {
        do: "if",
        if: holding(side, asked),
        then: blocks,
        ...(name ? { memo: name } : {}),
      },
    ]),
    tab: `expert.${type}.${list.length}.then`,
  };
}
const GAINS = /^on\.(?:g|rivalG|anyG)ained$/;
/** The good a condition is about, 分数 where it names none. */
const goodOf = (asked = "") =>
  /\breward\.(\w+) (?:>= 1|> 0)/.exec(asked)?.[1] ?? "score";
/** What a new skill begins with, where an example says more than nothing. */
export const startsOf = (
  type: SkillType,
  asked?: string,
): { blocks: Block[]; asked?: string } => {
  if (!GAINS.test(type)) return { blocks: [] };
  const good = goodOf(asked);
  return {
    asked: asked || "reward.score >= 1",
    blocks: [
      {
        do: "exchange",
        from: { [good]: 1 },
        to: good === "prime" ? { score: 1 } : { prime: 1 },
        most: `reward.${good}`,
        ...(type === "on.gained" ? {} : { who: "actor" }),
      },
    ],
  };
};
const alike = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
/** Nothing in it, or only the example nobody has changed. */
export const untouched = (type: SkillType, blocks: Block[], asked?: string) =>
  alike(blocks, startsOf(type, asked).blocks);
/** Blocks for a place where nobody gains anything and nobody else acts. */
const alone = (blocks: Block[]): Block[] =>
  blocks.map((b) => {
    if (b.do !== "exchange") return b;
    const { most, who, ...rest } = b;
    return {
      ...rest,
      ...(most === undefined || /\breward\b/.test(String(most))
        ? {}
        : { most }),
      ...(who === undefined || who === "actor" ? {} : { who }),
    } as Block;
  });
/** The example among the blocks goes along with the sentence above them. */
const followed = (
  blocks: Block[],
  was: [SkillType, string],
  now: [SkillType, string],
) => {
  const [old] = startsOf(...was).blocks;
  const [next] = startsOf(...now).blocks;
  return old && next ? blocks.map((b) => (alike(b, old) ? next : b)) : blocks;
};
/** What a lasting skill asks besides its side. */
export function askedIn(
  def: ModuleDef,
  side: SideOf | undefined,
  { type, tab }: Skill,
): string {
  if (ruleOf(type)) return termAt(def, tab)?.term.rest ?? "";
  if (type === "swap" || extraOf(type)) {
    const when = askedOf(at(def, tab.replace(/\.do$/, ""))?.when, side);
    return when === "true" || when === true ? "" : String(when ?? "");
  }
  return /^expert\.on\..*\.then$/.test(tab)
    ? (heldFor(at(def, tab.replace(/\.then$/, "")), side) ?? "")
    : "";
}
/** Only what happens again and again at a moment can be counted. */
export const canCount = (type: SkillType) =>
  type.startsWith("on.") && type !== "on.companies";
/** Every how many times a lasting skill does something. */
export const everyIn = (def: ModuleDef, { type, tab }: Skill): unknown =>
  canCount(type) && /\.then$/.test(tab)
    ? at(def, tab.replace(/then$/, "every"))
    : undefined;
/** Sets that number; the first time a skill needs a holder for it. */
export function everyFor(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
  every: unknown,
): { def: ModuleDef; tab: string } {
  const plain = every === undefined || every === "" || every === 1;
  const next = /\.then$/.test(skill.tab)
    ? { def, tab: skill.tab }
    : plain
      ? undefined
      : asking(def, side, skill, "");
  return next
    ? counting(next, skill.type, plain ? undefined : every)
    : { def, tab: skill.tab };
}
const counting = (
  next: { def: ModuleDef; tab: string },
  type: SkillType,
  every: unknown,
) =>
  canCount(type) && /\.then$/.test(next.tab)
    ? {
        def: put(next.def, next.tab.replace(/then$/, "every"), every),
        tab: next.tab,
      }
    : next;
/** Gives a lasting skill another condition, which may move it. */
export function askFor(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
  asked: string,
): { def: ModuleDef; tab: string } {
  const was = askedIn(def, side, skill);
  const next = asking(def, side, skill, asked);
  // Without a good of its own the sentence is about any of them.
  if (!GAINS.test(skill.type) || !/\breward\./.test(asked)) return next;
  const blocks = (at(next.def, next.tab) ?? []) as Block[];
  return {
    ...next,
    def: put(
      next.def,
      next.tab,
      followed(blocks, [skill.type, was], [skill.type, asked]),
    ),
  };
}
function asking(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
  asked: string,
): { def: ModuleDef; tab: string } {
  if (skill.type === "rule.subsidy") {
    const next = retype(def, side, skill, "swap");
    const own = skillsOf(next.def, side).find((v) => v.tab === next.tab)!;
    return asking(next.def, side, own, asked);
  }
  const { tab } = skill;
  if (ruleOf(skill.type))
    return { def: putTerm(def, tab, { rest: asked }), tab };
  if (skill.type === "swap" || extraOf(skill.type))
    return {
      def: put(
        def,
        tab.replace(/do$/, "when"),
        onSide(side, asked || undefined) ??
          (skill.type === "swap" ? undefined : "true"),
      ),
      tab,
    };
  if (/\.then$/.test(tab))
    return {
      def: put(def, tab.replace(/then$/, "if"), holding(side, asked)),
      tab,
    };
  // Loose blocks of the entrepreneur get a holder first.
  const list = (at(def, tab) ?? []) as Block[];
  const kept = list.filter(heldBy);
  return {
    def: put(def, tab, [
      ...kept,
      {
        do: "if",
        if: holding(undefined, asked),
        then: list.filter((b) => !heldBy(b)),
      },
    ]),
    tab: `${tab}.${kept.length}.then`,
  };
}
const parts = (ast: Ast): Ast[] =>
  ast[0] === "bin" && ast[1] === "&&"
    ? [...parts(ast[2]), ...parts(ast[3])]
    : [ast];
const namesIn = (v: unknown): string[] =>
  !Array.isArray(v)
    ? []
    : v[0] === "id" && typeof v[1] === "string"
      ? [v[1]]
      : v.flatMap(namesIn);
export const givenTo = (type: SkillType): string[] =>
  type === "swap" || type === "rule.subsidy"
    ? ["actor", "facility"]
    : (ruleOf(type)?.names ??
      (extraOf(type) ? (extraOf(type)!.given ?? []) : undefined) ??
      expertGiven(type.slice(3)));
/** What of a condition still says something once the sentence is another. */
export function carried(asked: string, from: SkillType, to: SkillType): string {
  // The place a city goes to has another name in the rule about it.
  const [was, is] =
    from === "rule.blocksCity"
      ? ["place", "to"]
      : to === "rule.blocksCity"
        ? ["to", "place"]
        : [];
  const ast = asked
    ? read(
        was && from !== to
          ? asked.replace(new RegExp(`\\b${was}\\b`, "g"), is!)
          : asked,
      )
    : undefined;
  if (!ast) return "";
  const alike = sentenceOf(from)?.verb.object === sentenceOf(to)?.verb.object;
  const old = givenTo(from).map((v) => (v === was ? is : v));
  const now = givenTo(to).filter((v) => alike || v === "actor");
  return parts(ast)
    .filter((v) => namesIn(v).every((n) => !old.includes(n) || now.includes(n)))
    .map((v) => (v[0] === "bin" && v[1] === "||" ? `(${print(v)})` : print(v)))
    .join(" && ");
}
/** Makes a lasting skill say another sentence, with the blocks it has. */
export function resay(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
  sentence: Sentence,
): { def: ModuleDef; tab: string } {
  const type = typeSaid(sentence) as SkillType;
  const next = retype(def, side, skill, type);
  // Without anybody else in the sentence nobody else can do it.
  if (sentence.who === "me" || sentence.who === "time")
    for (const list of [next.tab, next.tab.replace(/\.do$/, ".after")]) {
      const by = doerIn(next.def, list);
      if (by?.who === "actor") next.def = withDoer(next.def, list);
      else if (/\bactor\b/.test(by?.among ?? ""))
        next.def = withDoer(next.def, list, undefined, "others");
    }
  if (type !== "swap") return next;
  const place = next.tab.replace(/\.do$/, "");
  const { who: _w, toOwner, pay, ...rest } = at(next.def, place) as PaySwapDef;
  const who: PaySwapDef["who"] =
    sentence.who === "time" ? undefined : PAYER[sentence.who];
  const paid = Object.values(pay ?? {}).some(Boolean);
  const cut = sentence.result === "cut";
  return {
    def: put(next.def, place, {
      ...rest,
      ...(who === "opponent" ? {} : { who }),
      pay: cut ? {} : paid ? pay : { cash: 1 },
      ...(toOwner && who !== "self" && !cut ? { toOwner } : {}),
    }),
    tab: next.tab,
  };
}
/** With those that stand in the other parts of a skill about building. */
export const allBlocksOf = (
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
): Block[] => {
  const v: PaySwapDef | undefined =
    skill.type === "swap" ? at(def, skill.tab.replace(/\.do$/, "")) : undefined;
  return v
    ? [v, ...(v.also ?? [])]
        .flatMap((one) => one.do ?? [])
        .concat(v.after ?? [])
    : blocksOf(def, side, skill);
};
export const blocksOf = (
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
): Block[] =>
  skill.type === "now"
    ? sideBlocks(def, side!)
    : skill.type === "score" || ruleOf(skill.type)
      ? []
      : ((at(def, skill.tab) ?? []) as Block[]).filter(
          // Skills of a side stay where they are.
          (b) => side || !skill.type.startsWith("on.") || !heldBy(b),
        );

/** A skill on its way to another side or card, without what ties it here. */
export type SkillData = {
  type: SkillType;
  /** What it is called on this side; it only stands in menus. */
  name: string;
  blocks?: Block[];
  /** What else has to hold, for a lasting one. */
  asked?: string;
  /** Every how many times, for one at a moment. */
  every?: unknown;
  action?: Omit<ActionDef, "id" | "do" | "uses" | "side" | "own" | "stamp">;
  /** Once a round, with no marker on the side it was on. */
  bare?: boolean;
  /** Takes the one marker of the side together with others. */
  shares?: boolean;
  /** An action of the entrepreneur itself that nothing counts. */
  often?: boolean;
  score?: { name: string; points: unknown; others?: boolean; when?: string };
  /** Another way to pay, without what happens afterwards. */
  swap?: Omit<PaySwapDef, "do">;
  /** The condition or number of a bent rule. */
  rule?: string;
  /** What is set for a rule there is only one of, without its blocks. */
  extra?: unknown;
};
export function takeSkill(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
): SkillData {
  const place = skill.tab.replace(/\.(do|then)$/, "");
  const { type, name } = skill;
  if (type === "score") {
    const v = at(def, place);
    const when = side ? besides(v.when, side) : v.when;
    const { when: _, ...score } = v;
    return { type, name, score: { ...score, ...(when ? { when } : {}) } };
  }
  if (ruleOf(type))
    return { type, name, rule: termAt(def, skill.tab)?.term.rest ?? "" };
  const blocks = blocksOf(def, side, skill);
  if (extraOf(type)) {
    const value = at(def, place);
    const asked = askedIn(def, side, skill);
    if (typeof value !== "object") return { type, name, extra: value };
    const { when: _w, do: _o, ...extra } = value;
    return { type, name, blocks, extra, ...(asked ? { asked } : {}) };
  }
  if (type === "swap") {
    const { when: old, do: _d, ...swap } = at(def, place) as PaySwapDef;
    const when = side ? besides(old, side) : old;
    return {
      type,
      name,
      blocks,
      swap: { ...swap, ...(when ? { when } : {}) } as SkillData["swap"],
    };
  }
  if (!isAction(type)) {
    const asked = askedIn(def, side, skill);
    const every = everyIn(def, skill);
    return {
      type,
      name,
      blocks,
      ...(asked ? { asked } : {}),
      ...(every === undefined ? {} : { every }),
    };
  }
  const {
    id: _i,
    do: _d,
    uses: _u,
    side: _s,
    own,
    stamp,
    ...action
  } = at(def, place) as ActionDef;
  const often = !side && !own && !action.again && !action.who;
  const bare = !!side && !!own && !stamp && !action.again;
  return {
    type,
    name,
    blocks,
    action,
    ...(often ? { often } : {}),
    ...(bare ? { bare } : {}),
  };
}
/** Puts a copied skill at the end of a side; one done at once joins that. */
export function pasteSkill(
  def: ModuleDef,
  side: SideOf | undefined,
  data: SkillData,
): { def: ModuleDef; tab: string } {
  // The entrepreneur itself has nothing to choose, only the start.
  const type = !side && data.type === "now" ? "on.companies" : data.type;
  if (ruleOf(type)) return addRule(def, side, type, data.rule);
  const extra = extraOf(type);
  if (extra && at(def, `expert.${extra.key}`))
    return { def, tab: `expert.${extra.key}.do` };
  const next = addSkill(
    def,
    side,
    type,
    structuredClone(data.blocks ?? []),
    type.startsWith("on.") && data.name !== nameOf(type)
      ? data.name
      : undefined,
    data.asked,
  );
  const place = next.tab.replace(/\.(do|then)$/, "");
  if (data.extra !== undefined)
    return {
      def: put(
        next.def,
        place,
        typeof data.extra === "object"
          ? { ...at(next.def, place), ...data.extra }
          : data.extra,
      ),
      tab: next.tab,
    };
  if (data.action) {
    const { own: had, stamp, ...made } = at(next.def, place) as ActionDef;
    const free = data.action.again || (!side && data.often);
    const own = !data.shares && (had || data.bare);
    return {
      def: restamp(
        next.def,
        put(next.def, place, {
          ...made,
          ...(own && !free ? { own } : {}),
          ...(own && !free && !data.bare && stamp ? { stamp } : {}),
          ...data.action,
        }),
      ),
      tab: next.tab,
    };
  }
  const some = data.score ?? data.swap;
  if (some) {
    const { when, ...rest } = some;
    const all = onSide(side, when);
    return {
      def: put(next.def, place, {
        ...rest,
        ...(all ? { when: all } : {}),
        ...(data.swap && data.blocks?.length
          ? { do: at(next.def, next.tab) }
          : {}),
      }),
      tab: next.tab,
    };
  }
  return data.every === undefined ? next : counting(next, type, data.every);
}
/** A condition of its own, together with that of its side. */
export const onSide = (side: SideOf | undefined, when: unknown) =>
  [
    ...(side ? [chosen(side)] : []),
    ...(when !== undefined && when !== "" ? [side ? `(${when})` : when] : []),
  ].join(" && ") || undefined;
/** What is asked besides the side, for those that keep it in `when`. */
export const askedOf = (when: unknown, side: SideOf | undefined) =>
  side ? besides(when, side) || undefined : when;
const nameOf = (type: SkillType) =>
  type === "now" ? "选了这一面时" : momentName(type.slice(3));

export const dropSkill = (
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
): ModuleDef => restamp(def, without(def, side, skill));
function without(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
): ModuleDef {
  if (/^expert\.on\.\w+$/.test(skill.tab)) {
    const kept = ((at(def, skill.tab) ?? []) as Block[]).filter(heldBy);
    return put(def, skill.tab, kept.length ? kept : undefined);
  }
  if (skill.type === "now") {
    if (!side) return def;
    if (!sideBlocks(def, side).length) return def;
    const path = sidePath(def, side);
    return settleSide(put(def, path, []), side, path);
  }
  if (ruleOf(skill.type)) return dropTerm(def, skill.tab, side);
  const place = skill.tab.replace(/\.(do|then)$/, "");
  if (extraOf(skill.type)) return put(def, place, undefined);
  // One of both sides stays with the other.
  if (side && skill.both)
    return put(def, `${place}.side`, side.half === "a" ? "B" : "A");
  const next = removeAt(def, place);
  // A moment nothing hangs on any more would only be an empty tab.
  const list = place.replace(/\.\d+$/, "");
  return (at(next, list) as unknown[] | undefined)?.length
    ? next
    : put(next, list, undefined);
}
/** Makes another kind of skill of one, with the blocks it has. */
export function retype(
  def: ModuleDef,
  side: SideOf | undefined,
  skill: Skill,
  type: SkillType,
): { def: ModuleDef; tab: string } {
  if (type === skill.type) return { def, tab: skill.tab };
  if (isAction(type) && isAction(skill.type)) {
    const place = skill.tab.replace(/\.do$/, "");
    return {
      def: restamp(def, put(def, place, typed(at(def, place), type))),
      tab: skill.tab,
    };
  }
  const blocks = allBlocksOf(def, side, skill);
  const place = skill.tab.replace(/\.(do|then)$/, "");
  const name =
    ruleOf(skill.type) || extraOf(skill.type)
      ? undefined
      : isAction(skill.type)
        ? at(def, `${place}.label`)
        : skill.type === "score" || skill.type === "swap"
          ? at(def, `${place}.name`)
          : skill.type === "now"
            ? undefined
            : at(def, `${place}.memo`);
  const asked =
    sentenceOf(type) &&
    sentenceOf(skill.type) &&
    !ruleOf(type)?.amount &&
    !ruleOf(skill.type)?.amount
      ? carried(askedIn(def, side, skill), skill.type, type)
      : "";
  // An example nobody changed makes room for the next one.
  const was = skill.type.startsWith("on.") ? askedIn(def, side, skill) : "";
  // A button keeps it: what stood there a moment ago must not be gone.
  const button = isAction(type) || type === "now" || type === "on.companies";
  const start = startsOf(type, asked);
  const idle =
    !blocks.length ||
    (!button &&
      ((skill.type.startsWith("on.") && untouched(skill.type, blocks, was)) ||
        (isAction(skill.type) &&
          start.blocks.length > 0 &&
          alike(blocks, alone(start.blocks)))));
  const fresh = type.startsWith("on.") && idle;
  const added = addSkill(
    dropSkill(def, side, skill),
    side,
    type,
    idle
      ? start.blocks
      : button
        ? alone(blocks)
        : followed(blocks, [skill.type, was], [type, asked || was]),
    name,
    asked || (fresh ? start.asked : undefined),
  );
  const next = counting(added, type, everyIn(def, skill));
  // It stays where it was among the others.
  const place_ = skillsOf(def, side).findIndex((v) => v.tab === skill.tab);
  const there = skillsOf(next.def, side)[place_];
  return type === "now" || skill.type === "now" || !there
    ? next
    : arrangeSkills(next.def, side, next.tab, there.tab);
}
/** Gives a skill to another side, or to the entrepreneur itself. */
export function moveSkill(
  def: ModuleDef,
  from: SideOf | undefined,
  skill: Skill,
  to: SideOf | undefined,
): { def: ModuleDef; tab: string } {
  if (ruleOf(skill.type))
    return {
      def: putTerm(def, skill.tab, { round: to?.round, half: to?.half }),
      tab: skill.tab,
    };
  const place = skill.tab.replace(/\.(do|then)$/, "");
  if (isAction(skill.type)) {
    const { uses, side: _s, own, stamp, ...rest } = at(def, place);
    // Once a round without a marker stays so on another side.
    const bare = from && own && !stamp;
    // Out of the way first: it must not count as another one of the side.
    const free = put(def, place, rest);
    const next = to
      ? put(free, place, {
          ...rest,
          ...(bare
            ? { uses: to.round, side: letter(to), own }
            : tied(free, to)),
        })
      : (uses || own) && !rest.again
        ? put(free, place, { ...rest, own: true })
        : free;
    return { def: restamp(def, next), tab: skill.tab };
  }
  if (skill.type === "score" || skill.type === "swap") {
    const when = onSide(to, askedOf(at(def, place).when, from));
    return { def: put(def, `${place}.when`, when), tab: skill.tab };
  }
  if (extraOf(skill.type)) {
    const value = at(def, place);
    return typeof value === "object"
      ? {
          def: put(
            def,
            `${place}.when`,
            onSide(to, askedIn(def, from, skill)) ?? "true",
          ),
          tab: skill.tab,
        }
      : { def, tab: skill.tab };
  }
  const blocks = blocksOf(def, from, skill);
  const type = skill.type === "now" ? "on.companies" : skill.type;
  return counting(
    addSkill(
      dropSkill(def, from, skill),
      to,
      type,
      blocks,
      skill.name === nameOf(skill.type) ? undefined : skill.name,
      askedIn(def, from, skill),
    ),
    type,
    everyIn(def, skill),
  );
}

/** 「快速行动：…」 at the head of a sentence tells what kind of skill it is. */
const HEADS: [RegExp, SkillType][] = [
  [/^(?:整局一次|一次性|整局限一次)[：:]/, "once"],
  [/^快速行动[：:，,]?/, "quick"],
  [/^(?:特殊行动|主要行动)[：:，,]?/, "main"],
  [/^不占行动[：:，,]/, "free"],
  [/^(?:每次|每回合|每个)收尾(?:阶段)?(?:时)?[：:，,]?/, "on.cleanup"],
  [/^每(?:个)?回合开始(?:时)?[：:，,]?/, "on.round"],
  [/^自己的影响力被移除(?:后|时)?[：:，,]?/, "on.lost"],
];
export function headOf(
  sentence: string,
):
  { type: SkillType; rest: string; only?: string; every?: number } | undefined {
  const whole = sentence.trim().replace(/^剩余游戏[：:]\s*/, "");
  const { text, every } = uncounted(whole);
  if (every) {
    const head = headOf(text);
    return head && canCount(head.type) ? { ...head, every } : undefined;
  }
  // 「对手每次得到分数后」 says who, what and to what.
  const said = readHead(text);
  if (said) return said as ReturnType<typeof headOf>;
  for (const [head, type] of HEADS) {
    const m = head.exec(text);
    if (m && m[0].length < text.length) {
      const rest = text.slice(m[0].length);
      const once = /^整局一次[：:]/.exec(rest);
      return once
        ? { type: "once", rest: rest.slice(once[0].length) }
        : { type, rest };
    }
  }
  return undefined;
}
/** What a kind of skill is called in a few words. */
export const typeName = (type: SkillType): string =>
  type.startsWith("on.") && type !== "on.companies"
    ? `永续 · ${momentName(type.slice(3))}`
    : type === "swap"
      ? `永续 · ${SWAP_NAME}`
      : (typesFor()
          .flatMap((g) => g.types)
          .concat(TYPES[0].types)
          .find(([id]) => id === type)?.[1]
          .replace(/（.*/, "") ??
        ruleOf(type)?.name ??
        extraOf(type)?.label ??
        "");
