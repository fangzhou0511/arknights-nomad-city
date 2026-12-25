/** What the workshop edits: packs, cards, and the places effects live in. */
import type { AiLink } from "./ai-link.ts";
import { voiceOf } from "./words.ts";
import {
  ENTERPRISE_NAMES,
  ENTERPRISE_TEXT,
  FACILITY_BY_ID,
  FACILITY_EFFECT_TEXT,
  PATTERN_BY_ID,
  ROLE_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import {
  ORIPATHY_ENTERPRISE_TEXT,
  oripathyArt,
  ENTREPRENEURS,
} from "../../../../packages/rules/src/oripathy-data.ts";
import {
  BLOCKS,
  type Block,
} from "../../../../packages/rules/src/mods/blocks.ts";
import type {
  FacilityDef,
  ModuleDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import {
  replaceable,
  type CardKind,
} from "../../../../packages/rules/src/mods/originals.ts";
import {
  LIMITS,
  PACK_FORMAT,
  type CardPack,
} from "../../../../packages/rules/src/mods/pack.ts";

import { slotsOf } from "../../../../packages/rules/src/mods/slots.ts";
import { officialCards } from "../../../../packages/rules/src/mods/examples-official-cards.ts";
import { OFFICIAL_EXAMPLES } from "../../../../packages/rules/src/mods/examples-official.ts";
import type { SavedTest } from "./bench.ts";
import { sideAt, sideName, sidePath } from "./dilemma.ts";

export type Kind = ModuleDef["kind"];
export const KINDS: {
  id: Kind;
  name: string;
  /** Said in brackets where the name alone does not tell what it is. */
  about?: string;
  unit: string;
  hint: string;
}[] = [
  {
    id: "role",
    name: "角色",
    unit: "张",
    hint: "一张角色牌，有策略和计谋两面",
  },
  {
    id: "facility",
    name: "设施",
    unit: "种",
    hint: "建在城市里的牌，可以有入场效果",
  },
  {
    id: "pattern",
    name: "城市样式",
    unit: "张",
    hint: "用设施拼出图形，宣告得分",
  },
  {
    id: "company",
    name: "合作企业",
    unit: "家",
    hint: "1–5 级，各级有特效和升级奖励",
  },
  {
    id: "entrepreneur",
    name: "企业家",
    unit: "位",
    hint: "四轮两难抉择、专属行动和计分",
  },
  {
    id: "scenario",
    name: "剧本",
    about: "地图、规则等",
    unit: "个",
    hint: "改整局的玩法：地图、规则数值、计分、新阶段、探索事件和授勋",
  },
];
/**
 * On a phone only cards are made. Scenarios with their maps, sounds and
 * what several players do at once take a mouse and a large screen; a pack
 * that has them keeps them and can be played all the same.
 */
export const kindsOn = (phone: boolean) =>
  phone ? KINDS.filter((k) => k.id !== "scenario") : KINDS;
export const DESK_BLOCKS: readonly string[] = [
  "together",
  "auction",
  "sound",
  "gainGood",
  "payGood",
];
export const kindName = (kind: Kind) => KINDS.find((v) => v.id === kind)!.name;

export type Draft = {
  id: string;
  pack: CardPack;
  updated: number;
  /** Kept with the draft; a finished pack goes out without them. */
  tests?: SavedTest[];
  /** The pack in the workshop that came from this draft, and since when. */
  released?: { hash: string; at: number };
  /** Its copy on the desk where an AI of the player's own works. */
  ai?: AiLink;
};
/** `crypto.randomUUID` is missing where the page came over plain HTTP. */
export const newId = () =>
  crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
export const emptyPack = (name = "我的卡包"): CardPack => ({
  format: PACK_FORMAT,
  name,
  images: {},
  cards: [],
});

type Path = string;
export function at(root: unknown, path: Path): any {
  if (!path) return root;
  return path
    .split(".")
    .reduce<any>(
      (v, key) => (v === null || v === undefined ? v : v[key]),
      root,
    );
}
/** A copy with one place changed; `undefined` takes the entry out. */
export function put<T>(root: T, path: Path, value: unknown): T {
  if (!path) return value as T;
  const [key, ...rest] = path.split(".");
  const from: any = root ?? (/^\d+$/.test(key) ? [] : {});
  const copy: any = Array.isArray(from) ? [...from] : { ...from };
  const next = rest.length ? put(copy[key], rest.join("."), value) : value;
  if (next === undefined && !Array.isArray(copy)) delete copy[key];
  else copy[key] = next;
  return copy;
}
/** A card that stands alone carries the same name as its entry. */
export function renamed(def: ModuleDef, name: string): ModuleDef {
  const one = <T extends { name: string }>(list?: T[]) =>
    list?.map((v) => (v.name === def.name ? { ...v, name } : v));
  return {
    ...def,
    name,
    ...(def.kind === "role" ? { roles: one(def.roles) } : {}),
    ...(def.kind === "facility" ? { facilities: one(def.facilities) } : {}),
    ...(def.kind === "pattern" ? { patterns: one(def.patterns) } : {}),
    ...(def.company?.name === def.name
      ? { company: { ...def.company, name } }
      : {}),
    ...(def.expert?.name === def.name
      ? { expert: { ...def.expert, name } }
      : {}),
  };
}
export const parent = (path: Path): [Path, number] => {
  const cut = path.lastIndexOf(".");
  return [path.slice(0, cut), Number(path.slice(cut + 1))];
};
export function insert<T>(
  root: T,
  list: Path,
  index: number,
  item: unknown,
): T {
  const from = at(root, list);
  const next = Array.isArray(from) ? [...from] : [];
  next.splice(index, 0, item);
  return put(root, list, next);
}
export function removeAt<T>(root: T, path: Path): T {
  const [list, index] = parent(path);
  return put(
    root,
    list,
    (at(root, list) as unknown[]).filter((_, i) => i !== index),
  );
}
/** Moves a block to another place, minding that taking it out shifts others. */
export function relocate<T>(root: T, from: Path, list: Path, index: number): T {
  if (list === from || list.startsWith(`${from}.`)) return root;
  const item = at(root, from);
  const [home, place] = parent(from);
  const without = removeAt(root, from);
  if (home === list)
    return insert(without, list, index > place ? index - 1 : index, item);
  // The target list may sit inside a later block of the list just shortened.
  let target = list;
  if (list.startsWith(`${home}.`)) {
    const [next, ...rest] = list.slice(home.length + 1).split(".");
    if (Number(next) > place)
      target = [home, Number(next) - 1, ...rest].join(".");
  }
  return insert(without, target, index, item);
}

/** A name that is still free, from a wish. */
export function freeId(wish: string, taken: Set<string>) {
  const base = (/^[a-z][a-z0-9-]*$/.test(wish) ? wish : "card").slice(0, 28);
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base.slice(0, 27)}-${i}`;
    if (!taken.has(id)) return id;
  }
}
export function idsOf(pack: CardPack) {
  const out = new Set<string>();
  for (const c of pack.cards)
    for (const v of [
      c,
      ...(c.roles ?? []),
      ...(c.facilities ?? []),
      ...(c.patterns ?? []),
      ...(c.company ? [c.company] : []),
      ...(c.expert ? [c.expert] : []),
      ...(c.scenario?.events?.cards ?? []),
      ...(c.scenario?.awards?.cards ?? []),
    ])
      out.add(v.id);
  return out;
}
/** A card brought in from elsewhere, renamed where its names are taken. */
export function adopt(pack: CardPack, card: ModuleDef): ModuleDef {
  const taken = idsOf(pack);
  let copy = structuredClone(card);
  const change: [string, string][] = [];
  const settle = (v: { id: string }) => {
    const next = freeId(v.id, taken);
    taken.add(next);
    if (next !== v.id) change.push([v.id, next]);
    v.id = next;
  };
  const inner = [
    ...(copy.roles ?? []),
    ...(copy.facilities ?? []),
    ...(copy.patterns ?? []),
    ...(copy.company ? [copy.company] : []),
    ...(copy.expert ? [copy.expert] : []),
    ...(copy.scenario?.events?.cards ?? []),
    ...(copy.scenario?.awards?.cards ?? []),
  ];
  // A card and the thing it is all about may have one name between them.
  const shared = inner[0]?.id === copy.id;
  settle(copy);
  if (shared) {
    taken.delete(copy.id);
    change.length = 0;
  }
  inner.forEach(settle);
  // Formulas name sister cards as card('name'), lists by the bare name.
  if (change.length) {
    let text = JSON.stringify({ ...copy, id: undefined });
    for (const [from, to] of change)
      text = text.replaceAll(`card('${from}')`, `card('${to}')`);
    const id = copy.id;
    copy = { ...JSON.parse(text), id };
    const swap = (v: string) => change.find(([from]) => from === v)?.[1] ?? v;
    for (const plan of copy.expert?.plans ?? []) plan.card = swap(plan.card);
    if (copy.expert?.attached)
      copy.expert.attached = copy.expert.attached.map(swap);
    for (const deck of Object.values(copy.company?.decks ?? {}))
      deck.roles = deck.roles.map(swap);
    for (const role of copy.roles ?? [])
      if (role.details) role.details = role.details.map(swap);
  }
  return copy;
}
/** Asks for a picture until the author brings one. */
export const NO_PICTURE = "";
export const newRole = (id: string, name = "新角色") => ({
  id,
  name,
  image: NO_PICTURE,
  strategyText: "获得 3 金券。",
  tacticText: "放置 1 个影响力。",
  strategy: [{ do: "gain", res: { cash: 3 } }] as Block[],
  tactic: [{ do: "place" }] as Block[],
});
/** A facility that comes with an entrepreneur or a company. */
export const newOwnFacility = (): Omit<FacilityDef, "id"> => ({
  name: "专属设施",
  image: NO_PICTURE,
  color: "wild",
  cost: { rock: 2 },
  cashCost: 10,
  points: 1,
  copies: 0,
  special: true,
});
export function newCard(pack: CardPack, kind: Kind): ModuleDef {
  const id = freeId(
    {
      role: "role",
      facility: "facility",
      pattern: "pattern",
      company: "company",
      entrepreneur: "expert",
      scenario: "scenario",
    }[kind],
    idsOf(pack),
  );
  const base = { id, kind };
  switch (kind) {
    case "scenario":
      return { ...base, name: "新剧本", scenario: { rules: {} } };
    case "role":
      return { ...base, name: "新角色", roles: [newRole(id)] };
    case "facility":
      return {
        ...base,
        name: "新设施",
        facilities: [
          {
            id,
            name: "新设施",
            image: NO_PICTURE,
            color: "red",
            cost: { rock: 2, ore: 2 },
            cashCost: 10,
            points: 1,
            copies: 2,
            text: "获得 3 金券。",
            entry: [{ do: "gain", res: { cash: 3 } }],
          },
        ],
      };
    case "pattern":
      return {
        ...base,
        name: "新样式",
        patterns: [
          {
            id,
            name: "新样式",
            image: NO_PICTURE,
            level: 1,
            score: 3,
            shape: [
              [0, 0, "red"],
              [0, 1, "blue"],
            ],
            description: "宣告后得 3 分。",
          },
        ],
      };
    case "company":
      return {
        ...base,
        name: "新企业",
        company: {
          id,
          name: "新企业",
          image: NO_PICTURE,
          text: "1 级：获得 3 金券。\n2 级升级奖励：获得 1 分。",
          effects: { "1": [{ do: "gain", res: { cash: 3 } }] },
          rewards: { "2": [{ do: "gain", res: { score: 1 } }] },
        },
      };
    case "entrepreneur":
      return {
        ...base,
        name: "新企业家",
        expert: {
          id,
          name: "新企业家",
          image: NO_PICTURE,
          dilemmas: [1, 3, 5, 7].map((round) => ({
            image: NO_PICTURE,
            a: `第 ${round} 回合 A 面的效果`,
            b: `第 ${round} 回合 B 面的效果`,
          })) as NonNullable<ModuleDef["expert"]>["dilemmas"],
          actions: [],
          on: {
            dilemma: [
              {
                do: "if",
                if: "round == 1 && side == 'A'",
                then: [{ do: "gain", res: { cash: 5 } }],
              },
            ],
          },
        },
      };
  }
}
const LEVELS_WITH_EFFECT = (text: string) =>
  text.split("\n").flatMap((line) => {
    const found = /^([1-5](?:、[1-5])*) 级(升级奖励)?：/.exec(line);
    return found && !found[2] ? found[1].split("、") : [];
  });
/** A stand-in for an official card that starts out exactly like it. */
export function fromOfficial(
  pack: CardPack,
  kind: CardKind,
  original: string,
): ModuleDef {
  const o = replaceable(kind, original)!;
  const id = freeId(original.replace(/^o-/, ""), idsOf(pack));
  const base = { id, kind, name: o.name, replaces: original };
  if (o.fixed && kind !== "entrepreneur") {
    // Tied to the official card itself: the same effect from blocks instead.
    const known = adopt(pack, officialCards()[kind][original]);
    const own = { ...known, ...base };
    for (const v of [
      ...(own.roles ?? []),
      ...(own.facilities ?? []),
      ...(own.company ? [own.company] : []),
    ].slice(0, 1))
      v.id = id;
    return own;
  }
  switch (kind) {
    case "role": {
      const r = ROLE_BY_ID[original];
      return {
        ...base,
        roles: [
          {
            id,
            name: r.name,
            image: r.image,
            strategyText: r.strategy,
            tacticText: r.tactic,
            strategy: "original",
            tactic: "original",
          },
        ],
      } as ModuleDef;
    }
    case "facility": {
      const f = FACILITY_BY_ID[original];
      const text = FACILITY_EFFECT_TEXT[f.effect];
      return {
        ...base,
        facilities: [
          {
            id,
            name: f.name,
            image: f.image,
            color: f.color,
            cost: { ...f.cost },
            cashCost: f.cashCost,
            points: f.points,
            copies: f.copies,
            ...(f.unique ? { unique: true } : {}),
            ...(text ? { text } : {}),
            entry: "original",
          },
        ],
      } as ModuleDef;
    }
    case "pattern": {
      const p = PATTERN_BY_ID[original];
      return {
        ...base,
        patterns: [
          {
            id,
            name: p.name,
            image: p.image,
            level: p.level,
            score: p.score,
            shape: p.shape.map((v) => [...v]),
            description: p.description,
            special: "original",
          },
        ],
      } as ModuleDef;
    }
    case "company": {
      const text =
        ENTERPRISE_TEXT[original] ?? ORIPATHY_ENTERPRISE_TEXT[original] ?? "";
      return {
        ...base,
        company: {
          id,
          name: ENTERPRISE_NAMES[original],
          image: o.image,
          text,
          effects: Object.fromEntries(
            LEVELS_WITH_EFFECT(text).map((level) => [level, "original"]),
          ),
          rewards: Object.fromEntries(
            ["2", "3", "4", "5"].map((level) => [level, "original"]),
          ),
        },
      } as ModuleDef;
    }
    case "entrepreneur": {
      const e = ENTREPRENEURS.find((v) => v.id === original)!;
      const card = newCard(pack, kind);
      const known = OFFICIAL_EXAMPLES[original];
      if (known)
        return {
          ...structuredClone(known),
          ...base,
          expert: { ...structuredClone(known.expert!), id },
        };
      return {
        ...card,
        ...base,
        expert: {
          ...card.expert!,
          id,
          name: e.name,
          image: oripathyArt(e.face),
          dilemmas: card.expert!.dilemmas.map((d, i) => ({
            ...d,
            // Side B of an official card is found by the game itself.
            image: oripathyArt(e.dilemmas[i]),
          })) as NonNullable<ModuleDef["expert"]>["dilemmas"],
        },
      };
    }
  }
}

export { slotsOf };
export type { Slot } from "../../../../packages/rules/src/mods/slots.ts";
/** Which slot a problem or a block belongs to. */
export const slotAt = (def: ModuleDef, path: string) =>
  slotsOf(def)
    .filter((s) => path === s.path || path.startsWith(`${s.path}.`))
    .sort((a, b) => b.path.length - a.path.length)[0];

/** Names earlier or enclosing blocks have given, at a place in an effect. */
export function namesAt(def: ModuleDef, path: string): string[] {
  const slot = slotAt(def, path);
  const names = new Set(slot?.given ?? []);
  if (!slot) return [];
  const keys = path.slice(slot.path.length + 1).split(".");
  let list: any = at(def, slot.path);
  const add = (v: unknown) => typeof v === "string" && v && names.add(v);
  for (let i = 0; i < keys.length && Array.isArray(list);) {
    const index = Number(keys[i]);
    list.slice(0, index).forEach((b: any) => {
      if (b?.do === "set") add(b.name);
      if (b?.do === "dice") add(b.as || "die");
      if (b?.do === "together") add(b.as || "answers");
    });
    const here = list[index];
    if (!here || i + 1 >= keys.length) break;
    if (here.do === "repeat") add(here.as || "time");
    if (here.do === "letDo") add("host");
    if (here.do === "each") add(here.as || "x");
    if (here.do === "auction" && keys[i + 1] === "won") {
      add(here.winner || "winner");
      add(here.price || "price");
    }
    if (!here.do && here.each) add(here.as || "x");
    list = here[keys[i + 1]];
    i += 2;
  }
  return [...names];
}

/** What 「我」 is called at a place inside 「让别人来做」; elsewhere nothing. */
export function voiceAt(def: ModuleDef, path: string): string | undefined {
  let out: string | undefined;
  let here: any = def;
  for (const key of path.split(".")) {
    if (here?.do === "letDo" && key === "body") out = voiceOf(here.who, out);
    here = here?.[key];
  }
  return out;
}
export function newBlock(kind: string): Block {
  const block: Block = { do: kind };
  for (const [key, field] of Object.entries(BLOCKS[kind].fields))
    if (field.start !== undefined && !field.optional)
      block[key] = structuredClone(field.start);
  return block;
}
/** They are about the role card whose effect they stand in. */
const ROLE_ONLY = [
  "stay",
  "guestMark",
  "oncePerRound",
  "mapMark",
  "warnRegion",
];
const ROLE_NAMED = ["marks", "endStay", "retire"];
/** Whether an effect belongs to a role card; a shared part may. */
export const ofRole = (path: string) => /^(?:roles|parts)\./.test(path);
export const forRoles = (kind: string) =>
  ROLE_ONLY.includes(kind) || ROLE_NAMED.includes(kind);
/** Why a block can do nothing where it stands. */
export const misplaced = (block: Block, path: string): string | undefined =>
  !ofRole(path) &&
  (ROLE_ONLY.includes(block.do) ||
    (ROLE_NAMED.includes(block.do) && !block.role) ||
    !!block.keep)
    ? block.keep
      ? "「留场」只有写在角色牌上才行，这里没有牌可以留"
      : ROLE_NAMED.includes(block.do)
        ? "要先选好是哪张角色牌，这里不是角色牌的效果"
        : "只有写在角色牌上才行，这里没有牌可以留场"
    : undefined;
/** All such blocks of a card, wherever they are nested. */
export function misplacedIn(def: ModuleDef) {
  const out: { path: string; block: Block; why: string }[] = [];
  const look = (v: unknown, path: string) => {
    if (!v || typeof v !== "object") return;
    const block = v as Block;
    if (block.off) return;
    const why =
      typeof block.do === "string" ? misplaced(block, path) : undefined;
    if (why) out.push({ path, block, why });
    for (const [key, x] of Object.entries(v))
      look(x, path ? `${path}.${key}` : key);
  };
  look(def, "");
  return out;
}
/** What the pack's scenarios call their own resources, by id. */
export const goodsIn = (pack: CardPack) =>
  pack.cards.flatMap((c) => c.scenario?.goods ?? []);
/** Small effects many cards share, ready to be changed. */
export const RECIPES: {
  /** Stays the same for good: authors arrange them. */
  id: string;
  label: string;
  hint: string;
  blocks: Block[];
  /** Only for role cards. */
  role?: boolean;
  /** Nothing the game has of itself, so it is put away at first. */
  rare?: boolean;
}[] = [
  {
    id: "if",
    label: "如果…否则…",
    hint: "满足条件做一件事，不满足做另一件",
    blocks: [
      {
        do: "if",
        if: "me.cash >= 3",
        then: [{ do: "gain", res: { score: 1 } }],
        else: [{ do: "gain", res: { cash: 3 } }],
      },
    ],
  },
  {
    id: "buy",
    label: "可以付钱换效果",
    hint: "问一次，付得起才出现",
    blocks: [
      {
        do: "choose",
        title: "是否支付 3 金券？",
        options: [
          {
            label: "支付 3 金券",
            when: "me.cash >= 3",
            then: [{ do: "pay", res: { cash: 3 } }, { do: "place" }],
          },
          { label: "不执行", idle: true, then: [] },
        ],
      },
    ],
  },
  {
    id: "either",
    label: "二选一",
    hint: "从几种收益里选一种",
    blocks: [
      {
        do: "choose",
        title: "选择一项",
        options: [
          { label: "获得 3 金券", then: [{ do: "gain", res: { cash: 3 } }] },
          { label: "放置 1 个影响力", then: [{ do: "place" }] },
        ],
      },
    ],
  },
  {
    id: "rival",
    label: "选一名对手",
    hint: "让选中的对手失去或得到东西",
    blocks: [
      {
        do: "choose",
        title: "选择一名对手",
        options: [
          {
            each: "others",
            as: "rival",
            label: "{rival.name}",
            then: [{ do: "gain", res: { cash: 2 }, who: "rival" }],
          },
        ],
      },
    ],
  },
  {
    id: "recall",
    label: "收回一张弃牌",
    hint: "从弃牌区拿回手里",
    blocks: [
      {
        do: "choose",
        title: "选择收回的角色牌",
        options: [
          {
            each: "me.recallable",
            as: "role",
            label: "{role.roleName}",
            image: "role.roleImage",
            then: [
              { do: "moveRole", role: "role", from: "discard", to: "hand" },
            ],
          },
          { label: "不收回", idle: true, then: [] },
        ],
      },
    ],
  },
  {
    id: "vote",
    rare: true,
    label: "投票",
    hint: "大家同时选，票多的生效",
    blocks: [
      {
        do: "together",
        title: "投一票",
        options: [{ label: "减税" }, { label: "修路" }],
        as: "answers",
      },
      {
        do: "if",
        if: "count(chose(answers, '修路')) * 2 > playerCount",
        then: [{ do: "gain", res: { rock: 2 }, who: "turnOrder" }],
        else: [{ do: "gain", res: { cash: 3 }, who: "turnOrder" }],
      },
    ],
  },
  {
    id: "auction",
    rare: true,
    label: "拍卖一份好处",
    hint: "大家出价，赢的人得到",
    blocks: [
      {
        do: "auction",
        title: "拍卖 1 至纯源石",
        style: "sealed",
        coin: "cash",
        min: 1,
        winner: "winner",
        price: "price",
        won: [{ do: "gain", res: { prime: 1 }, who: "winner" }],
      },
    ],
  },
  {
    id: "dice",
    rare: true,
    label: "掷骰定结果",
    hint: "小点和大点得到不同的东西",
    blocks: [
      { do: "dice", sides: 6, as: "die", log: "掷出 {die}" },
      {
        do: "if",
        if: "die >= 4",
        then: [{ do: "gain", res: { iron: 2 } }],
        else: [{ do: "gain", res: { cash: 2 } }],
      },
    ],
  },
  {
    role: true,
    id: "stay",
    label: "留场并放标记",
    hint: "配合「留场时 · 每次收尾」使用",
    blocks: [{ do: "stay", marks: 3 }],
  },
  {
    role: true,
    id: "marks",
    label: "用标记换效果",
    hint: "放在收尾里，每次花 1 个标记",
    blocks: [
      {
        do: "choose",
        when: "marks(self) >= 1",
        title: "是否移除 1 个牌上标记？",
        options: [
          {
            label: "移除 1 个标记，获得 3 金券",
            then: [
              { do: "marks", add: -1 },
              { do: "gain", res: { cash: 3 } },
            ],
          },
          { label: "不执行", idle: true, then: [] },
        ],
      },
    ],
  },
];

/** Where a problem is, in the words of the form. */
/** Whether a pattern can be laid in a city, beside the tower in it. */
export function fitsCity(shape: [number, number, string][]): boolean {
  let cells = shape.map(([r, c]) => [r, c]);
  for (let turn = 0; turn < 4; turn++) {
    for (let row = -3; row <= 6; row++)
      for (let col = -3; col <= 6; col++)
        if (
          cells.every(([r, c]) => {
            const [y, x] = [r + row, c + col];
            const tower = y === 2 && x === 1;
            return y >= 0 && y < 4 && x >= 0 && x < 3 && !tower;
          })
        )
          return true;
    cells = cells.map(([r, c]) => [c, -r]);
  }
  return false;
}
export function placeWords(pack: CardPack, path: string): string {
  const found = /^cards\.(\d+)(?:\.(.*))?$/.exec(path);
  if (!found)
    return path.startsWith("sounds")
      ? "音效"
      : path.startsWith("images.")
        ? "图片"
        : ({ name: "卡包名字", author: "作者", note: "卡包说明" }[path] ??
          "卡包");
  const def = pack.cards[Number(found[1])];
  if (!def) return "卡包";
  const rest = found[2] ?? "";
  const place = /^scenario\.maps\.(\d+)(?:\.(nodes|roads)\.(\d+))?/.exec(rest);
  if (place) {
    const map = def.scenario?.maps?.[Number(place[1])];
    const site =
      place[2] && map?.[place[2] as "nodes" | "roads"]?.[Number(place[3])];
    return [
      def.name,
      map?.name || "地图",
      ...(site
        ? [`${place[2] === "nodes" ? "资源点" : "航道"} ${site.id}`]
        : []),
    ].join(" › ");
  }
  const side = sideAt(def, rest);
  if (side) {
    const n = /\.(\d+)/.exec(rest.slice(sidePath(def, side).length))?.[1];
    return [
      def.name,
      sideName(side),
      ...(n === undefined ? [] : [`第 ${Number(n) + 1} 块`]),
    ].join(" › ");
  }
  const told = /^expert\.dilemmas\.(\d)(?:\.([ab])\b)?/.exec(rest);
  if (told)
    return `${def.name} › 第 ${Number(told[1]) * 2 + 1} 回合${told[2] ? ` ${told[2].toUpperCase()} 面文字` : "抉择牌"}`;
  const slot = slotAt(def, rest);
  if (!slot) return def.name;
  const index = /\.(\d+)/.exec(rest.slice(slot.path.length))?.[1];
  return [
    def.name,
    [slot.group, slot.label].filter(Boolean).join(" · "),
    ...(index === undefined ? [] : [`第 ${Number(index) + 1} 块`]),
  ].join(" › ");
}
export const packSize = (pack: CardPack) =>
  [...Object.values(pack.images), ...Object.values(pack.sounds ?? {})].reduce(
    (n, v) => n + v.length,
    0,
  );
export const roomLeft = (pack: CardPack) => LIMITS.bytes - packSize(pack);
export { withoutSpare } from "../../../../packages/rules/src/mods/draft.ts";
