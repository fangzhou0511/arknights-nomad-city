import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { isRecord } from "../../../../packages/rules/src/mods/draft.ts";
import { mark } from "./versions.ts";
import { sayBlock } from "./words.ts";
import { at, placeWords } from "./model.ts";

type Row = {
  name: string;
  before: string;
  after: string;
  card: boolean;
  selected: boolean;
};
type Read = (checked: ReadonlySet<number>) => unknown;
const show = (v: unknown) => {
  if (v === undefined) return "无";
  if (typeof v === "string") return v.startsWith("data:") ? "媒体文件" : v;
  if (isRecord(v) && v.do) {
    try {
      return sayBlock(v as Parameters<typeof sayBlock>[0]);
    } catch {
      /* The original draft can be incomplete. */
    }
  }
  return JSON.stringify(v);
};

function reordered(a: unknown[], b: unknown[]) {
  if (a.length < 2) return false;
  const previous = new Map(a.map((item, i) => [JSON.stringify(item), i]));
  return b.some((item, i) => {
    const from = previous.get(JSON.stringify(item));
    return (
      from !== undefined &&
      from !== i &&
      JSON.stringify(a[i]) !== JSON.stringify(item)
    );
  });
}

export function selectedBlocks(
  pack: CardPack,
  cardId?: string,
  picked: readonly string[] = [],
) {
  const def = pack.cards.find((c) => c.id === cardId);
  if (!def) return [];
  return picked.filter((path) => typeof at(def, path)?.do === "string");
}

/** A selectable tree. Arrays that change shape stay together. We never apply
 * a positional update to a different card, or splice a reordered list by index. */
export function aiChoices(
  pack: CardPack,
  answer: CardPack,
  cardId?: string,
  picked: readonly string[] = [],
) {
  const rows: Row[] = [];
  const selected = selectedBlocks(pack, cardId, picked);
  const add = (
    title: string,
    a: unknown,
    b: unknown,
    card = false,
    block = false,
    media = false,
  ): Read => {
    const files = (v: unknown) =>
      isRecord(v)
        ? Object.entries(v)
            .map(
              ([key, data]) =>
                key + " · " + (typeof data === "string" ? mark(data) : "无效"),
            )
            .join("\n") || "无"
        : "无";
    const oldText = media ? files(a) : show(a);
    const newText = media ? files(b) : show(b);
    const needsData = !media && oldText === newText;
    const key =
      rows.push({
        name: title,
        card,
        selected: block,
        before: needsData ? (JSON.stringify(a) ?? "无") : oldText,
        after: needsData ? (JSON.stringify(b) ?? "无") : newText,
      }) - 1;
    return (on) => (on.has(key) ? b : a);
  };
  const index = new Map(pack.cards.map((c, i) => [c.id, i]));
  const row = (id: string, path: string, a: unknown, b: unknown): Read => {
    if (JSON.stringify(a) === JSON.stringify(b)) return () => a;
    const mine = id === cardId;
    const deep = mine && selected.some((p) => p.startsWith(path + "."));
    const focus = mine && selected.includes(path);
    const pos = index.get(id);
    const card =
      pos === undefined
        ? answer.cards.find((c) => c.id === id)!
        : pack.cards[pos];
    // Keep a selected block whole, unless one of its children was selected.
    if (
      !focus &&
      path.split(".").length < 24 &&
      !/\.(nodes|roads|regions)$/.test(path)
    ) {
      if (
        Array.isArray(a) &&
        Array.isArray(b) &&
        a.length === b.length &&
        a.every((v, i) => v?.id === b[i]?.id) &&
        !reordered(a, b) &&
        (deep || a.every((v, i) => isRecord(v) && isRecord(b[i])))
      ) {
        const items = a.map((v, i) => row(id, path + "." + i, v, b[i]));
        return (on) => items.map((get) => get(on));
      }
      if (
        isRecord(a) &&
        isRecord(b) &&
        (deep || (!a.do && !b.do)) &&
        a.kind === b.kind &&
        (!a.do || a.do === b.do) &&
        (!path || !path.endsWith("maps"))
      ) {
        const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].map(
          (k) => ({
            key: k,
            get: row(
              id,
              path ? path + "." + k : k,
              Object.hasOwn(a, k) ? a[k] : undefined,
              Object.hasOwn(b, k) ? b[k] : undefined,
            ),
          }),
        );
        return (on) =>
          Object.fromEntries(
            fields
              .map(({ key, get }) => [key, get(on)])
              .filter(([, v]) => v !== undefined),
          );
      }
    }
    let name = card.name;
    if (pos !== undefined && path) {
      try {
        name = placeWords(pack, "cards." + pos + "." + path);
      } catch {
        /* Show path instead. */
      }
      name += " · " + path;
    } else
      name +=
        a === undefined
          ? " · 新增卡牌"
          : b === undefined
            ? " · 移除卡牌"
            : " · 整张替换";
    return add(name, a, b, mine, focus);
  };
  const meta = (["name", "note", "author", "images", "sounds"] as const).map(
    (key, i) => {
      const a = pack[key],
        b = answer[key];
      return {
        key,
        get:
          JSON.stringify(a) === JSON.stringify(b)
            ? () => a
            : add(
                ["卡包名称", "说明", "作者", "图片文件", "音效文件"][i],
                a,
                b,
                false,
                false,
                i >= 3,
              ),
      };
    },
  );
  const all = [...new Set([...pack.cards, ...answer.cards].map((c) => c.id))];
  const cards = all.map((id) =>
    row(
      id,
      "",
      pack.cards.find((c) => c.id === id),
      answer.cards.find((c) => c.id === id),
    ),
  );
  const nextOrder = answer.cards.map((c) => c.id);
  const order =
    nextOrder.some((id, i) => all[i] !== id) &&
    all.every((id) => nextOrder.includes(id))
      ? add("卡牌顺序", all, nextOrder)
      : () => all;
  const merge = (on: ReadonlySet<number>): CardPack => {
    if (on.size === rows.length && rows.length) return answer;
    const out: CardPack = { ...pack, cards: [] };
    const merged = new Map(all.map((id, i) => [id, cards[i](on)]));
    for (const id of order(on) as string[]) {
      const card = merged.get(id);
      if (card) out.cards.push(card as CardPack["cards"][number]);
    }
    for (const { key, get } of meta) {
      const v = get(on);
      if (v === undefined) Reflect.deleteProperty(out, key);
      else Object.assign(out, { [key]: v });
    }
    return out;
  };
  return { rows, merge, limited: selected.length > 0 };
}
