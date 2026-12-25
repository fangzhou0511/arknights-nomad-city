/** Edits of whole effects: several blocks at once, and what only drafts hold. */
import {
  type Choice,
  BLOCKS,
  type Block,
} from "../../../../packages/rules/src/mods/blocks.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import {
  isBlock,
  isRecord,
} from "../../../../packages/rules/src/mods/draft.ts";
import { at, insert, parent, put, relocate } from "./model.ts";

export {
  forChecking,
  withoutMarks,
} from "../../../../packages/rules/src/mods/draft.ts";

/** The keys of a block that hold further blocks. */
export const nests = (block: Block) =>
  Object.entries(BLOCKS[block.do]?.fields ?? {})
    .filter(([, f]) => f.type === "blocks")
    .map(([key]) => key);
export const holds = (block: Block) =>
  block.do === "choose" || nests(block).length > 0;
/** How many blocks sit inside, to be told when they are folded away. */
export function countInside(v: unknown): number {
  if (Array.isArray(v))
    return v.reduce(
      (n: number, x) => n + (isBlock(x) ? 1 : 0) + countInside(x),
      0,
    );
  return isRecord(v)
    ? Object.values(v).reduce((n: number, x) => n + countInside(x), 0)
    : 0;
}

/** Places in one list, in order; anything from another list is left out. */
export function siblings(paths: readonly string[]): [string, number[]] {
  if (!paths.length) return ["", []];
  const [list] = parent(paths[0]);
  return [
    list,
    [
      ...new Set(
        paths.map(parent).flatMap(([home, i]) => (home === list ? [i] : [])),
      ),
    ].sort((a, b) => a - b),
  ];
}
export const taken = (root: unknown, paths: readonly string[]) => {
  const [list, places] = siblings(paths);
  return places.map((i) => at(root, `${list}.${i}`));
};
/** From one place to another in the same list, both included. */
export function range(from: string, to: string) {
  const [list, a] = parent(from);
  const [home, b] = parent(to);
  if (list !== home) return [to];
  return Array.from(
    { length: Math.abs(a - b) + 1 },
    (_, i) => `${list}.${Math.min(a, b) + i}`,
  );
}
type Done<T> = { root: T; paths: string[] };
export function insertAll<T>(
  root: T,
  list: string,
  index: number,
  items: readonly unknown[],
): Done<T> {
  let next = root;
  items.forEach(
    (v, i) => (next = insert(next, list, index + i, structuredClone(v))),
  );
  return { root: next, paths: items.map((_, i) => `${list}.${index + i}`) };
}
export function removeAll<T>(root: T, paths: readonly string[]): T {
  const [list, places] = siblings(paths);
  return places.length
    ? put(
        root,
        list,
        (at(root, list) as unknown[]).filter((_, i) => !places.includes(i)),
      )
    : root;
}
/** One step up or down for all of them, close together afterwards. */
export function shift<T>(
  root: T,
  paths: readonly string[],
  by: -1 | 1,
): Done<T> {
  const [list, places] = siblings(paths);
  const all = at(root, list) as unknown[];
  const picked = places.map((i) => all[i]);
  const rest = all.filter((_, i) => !places.includes(i));
  const start = Math.min(rest.length, Math.max(0, places[0] + by));
  return {
    root: put(root, list, [
      ...rest.slice(0, start),
      ...picked,
      ...rest.slice(start),
    ]),
    paths: picked.map((_, i) => `${list}.${start + i}`),
  };
}
/** Carries blocks to another place, or copies them there. */
export function carry<T>(
  root: T,
  paths: readonly string[],
  list: string,
  index: number,
  copy = false,
): Done<T> {
  const [home, places] = siblings(paths);
  // Never into itself.
  if (places.some((i) => `${list}.`.startsWith(`${home}.${i}.`)))
    return { root, paths: [...paths] };
  if (copy) return insertAll(root, list, index, taken(root, paths));
  if (places.length === 1) {
    const next = relocate(root, `${home}.${places[0]}`, list, index);
    return { root: next, paths: [] };
  }
  // Emptied places first stay behind, so that no path shifts on the way.
  const items = taken(root, paths);
  const gone = Symbol();
  let next = put(
    root,
    home,
    (at(root, home) as unknown[]).map((v, i) =>
      places.includes(i) ? gone : v,
    ),
  );
  items.forEach((v, i) => (next = insert(next, list, index + i, v)));
  const clean = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.filter((x) => x !== gone).map(clean)
      : isRecord(v)
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]))
        : v;
  return { root: clean(next) as T, paths: [] };
}
export type DoerOf = {
  who: string;
  /** Those the card's owner names one of. */
  among?: string;
  body: Block[];
  /** Where the blocks are, from the list on. */
  at: string;
};
const NAMING = "指定一名玩家来做";
const NAMED = "rival";
/** Whoever a whole list is handed over to by the one block in it. */
export const doerIn = (root: unknown, list: string): DoerOf | undefined => {
  const all = at(root, list);
  return Array.isArray(all) ? doerOf(all) : undefined;
};
export function doerOf(all: readonly Block[]): DoerOf | undefined {
  const [one] = all;
  if (all.length !== 1 || !one || one.off || one.memo) return undefined;
  if (one.when !== undefined) return undefined;
  if (one.do === "letDo")
    return {
      who: String(one.who ?? "me"),
      body: (one.body ?? []) as Block[],
      at: "0.body",
    };
  const some = one.options as Choice[] | undefined;
  if (one.do !== "choose" || one.title !== NAMING || some?.length !== 1)
    return undefined;
  const [c] = some;
  const inside = c.each && c.as === NAMED && !c.when && doerOf(c.then ?? []);
  return inside && inside.who === NAMED && !inside.among
    ? { ...inside, among: String(c.each), at: `0.options.0.then.${inside.at}` }
    : undefined;
}
/** Lets somebody do all of a list; without `who` it is 「我」 again. */
export function withDoer<T>(
  root: T,
  list: string,
  who?: string,
  among?: string,
): T {
  const blocks = doerIn(root, list)?.body ?? at(root, list) ?? [];
  const given = (by: string) => [{ do: "letDo", who: by, body: blocks }];
  return put(
    root,
    list,
    among
      ? [
          {
            do: "choose",
            title: NAMING,
            options: [
              {
                each: among,
                as: NAMED,
                label: `{${NAMED}.name}`,
                then: given(NAMED),
              },
            ],
          },
        ]
      : who
        ? given(who)
        : blocks,
  );
}
const PAYS = ["pay", "payBasic"];
/**
 * Whether a payment is made without anything having looked first if there is
 * enough: the rules end the whole effect then.
 */
export function paysBlindly(root: unknown, path: string): boolean {
  const block = at(root, path);
  if (!PAYS.includes(block?.do) || block.when !== undefined) return false;
  const holder = at(root, path.replace(/\.\w+\.\d+$/, ""));
  return !(
    (holder?.do === "if" && /\.then\.\d+$/.test(path)) ||
    (holder && !holder.do && holder.when !== undefined)
  );
}
/** 「如果付得起，就付」 takes the money without asking. */
export const paysUnasked = (block: Block) =>
  block.do === "if" &&
  Array.isArray(block.then) &&
  PAYS.includes(block.then[0]?.do) &&
  !block.then[0].who;
/** The same as a question: whoever can pay may choose to. */
export function asking(block: Block, cost: string): Block {
  const { do: _, if: test, then, else: other, ...rest } = block;
  const instead = (other ?? []) as Block[];
  return {
    ...rest,
    do: "choose",
    title: `是否${cost}？`,
    options: [
      { label: cost, when: test, then },
      {
        label: "不支付",
        ...(instead.length ? {} : { idle: true }),
        then: instead,
      },
    ],
  };
}
/** Where blocks would end up, or why they cannot go there. */
export type Landing =
  | { list: string; index: number; text: string; why?: undefined }
  | { why: string };
/**
 * What happens to blocks dropped on another block, on one of its options or
 * on one of the lists in it. `null` over the very blocks being carried.
 */
export function landing(
  root: unknown,
  carried: readonly string[],
  over: string,
): Landing | null {
  if (carried.includes(over)) return null;
  if (carried.some((p) => over.startsWith(`${p}.`)))
    return { why: "不能放进它自己里面" };
  const target = at(root, over);
  const into = (list: string, name: string): Landing => ({
    list,
    index: ((at(root, list) ?? []) as unknown[]).length,
    text: `放进${name}`,
  });
  if (Array.isArray(target) || target === undefined) {
    const [, key] = /\.(\w+)$/.exec(over)!;
    return into(
      over,
      { else: "「否则」", won: "「有人拍下时」" }[key] ?? "这里",
    );
  }
  // An option of a choice.
  if (!isBlock(target)) {
    if (target.options)
      return { why: "这一项下面还分了几项，请拖到其中一项上" };
    if (target.idle)
      return {
        why: "这一项是「什么也不做」。要在这里做事，先点开它，去掉「这一项什么也不做（跳过）」",
      };
    return into(`${over}.then`, "这个选项");
  }
  const { label } = BLOCKS[target.do] ?? { label: target.do };
  if (target.do === "choose") {
    const open = ((target.options ?? []) as Record<string, unknown>[]).flatMap(
      (c, i) => (c.idle || c.options ? [] : [i]),
    );
    return open.length === 1
      ? into(`${over}.options.${open[0]}.then`, "这个选项")
      : { why: `「${label}」有几个选项，请拖到要放进去的那个选项上` };
  }
  const [list] = nests(target);
  if (list)
    return into(
      `${over}.${list}`,
      target.do === "if" ? "「满足时，依次做」" : `「${label}」`,
    );
  return {
    why:
      target.do === "together"
        ? `「${label}」只收集大家的选择，里面不能放积木。在它后面加一块「如果…否则…」，再按结果做事`
        : `「${label}」是一步做完的，里面不能再放积木。要排前后，拖到两块之间；要有条件地做，先加一块「如果…否则…」`,
  };
}
export const WRAPS = [
  ["if", "套进「如果」"],
  ["choose", "套进「可以选择不做」"],
  ["repeat", "套进「重复几次」"],
] as const;
/** Puts blocks inside a new one that decides about them. */
export function wrap<T>(
  root: T,
  paths: readonly string[],
  kind: (typeof WRAPS)[number][0],
): Done<T> {
  const [list, places] = siblings(paths);
  const inside = taken(root, paths);
  const block: Block =
    kind === "if"
      ? { do: "if", if: "me.cash >= 1", then: inside }
      : kind === "repeat"
        ? { do: "repeat", times: 2, body: inside }
        : {
            do: "choose",
            title: "要执行吗？",
            options: [
              { label: "执行", then: inside },
              { label: "不执行", idle: true, then: [] },
            ],
          };
  const next = insert(removeAll(root, paths), list, places[0], block);
  return { root: next, paths: [`${list}.${places[0]}`] };
}
/** What a holding block would leave behind if it were taken away. */
export function inside(block: Block | undefined): Block[] {
  if (!block) return [];
  if (block.do === "choose")
    return (block.options ?? []).flatMap((c: any) => c.then ?? []);
  return nests(block).flatMap((key) => (block[key] as Block[]) ?? []);
}
export function unwrap<T>(root: T, path: string): Done<T> {
  const [list, index] = parent(path);
  const items = inside(at(root, path));
  return insertAll(removeAll(root, [path]), list, index, items);
}
export function mark<T>(
  root: T,
  paths: readonly string[],
  key: "off" | "fold",
  value: boolean,
): T {
  return paths.reduce(
    (v, path) => put(v, `${path}.${key}`, value || undefined),
    root,
  );
}
/** Folds or opens every holding block below a list. */
export function foldAll<T>(root: T, path: string, value: boolean): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isRecord(v)) return v;
    const next = Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, walk(x)]),
    );
    if (isBlock(next) && holds(next)) {
      if (value) next.fold = true;
      else delete next.fold;
    }
    return next;
  };
  return put(root, path, walk(at(root, path)));
}
