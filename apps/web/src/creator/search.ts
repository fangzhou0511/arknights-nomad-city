/** Finding words anywhere in a pack, and changing them in its texts. */
import { BLOCKS } from "../../../../packages/rules/src/mods/blocks.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { placeWords } from "./model.ts";
import { sayBlock } from "./words.ts";

export type Hit = {
  /** Where to go: a block, an option, or a field of the card. */
  at: string;
  place: string;
  text: string;
  /** Can be changed by 替换. */
  plain: boolean;
};
const isRecord = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v);
/** Words the players read; everything else is a name or a formula. */
const TEXTS = new Set([
  "name",
  "note",
  "label",
  "title",
  "text",
  "strategyText",
  "tacticText",
  "description",
  "a",
  "b",
  "status",
  "specialText",
  "declaredText",
  "cleanupText",
  "handLabel",
  "badge",
  "sub",
  "story",
  "mark",
  "hint",
  "unit",
  "log",
  "memo",
  "secret",
  "source",
]);
const isText = (key: string, holder: Record<string, any>) =>
  TEXTS.has(key) &&
  // In a block these are what it is called by others.
  !(typeof holder.do === "string" && ["name", "source"].includes(key));

export function findIn(pack: CardPack, query: string): Hit[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return [];
  const has = (v: string) => v.toLowerCase().includes(wanted);
  const hits: Hit[] = [];
  const walk = (v: unknown, path: string) => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}.${i}`));
    if (!isRecord(v)) return;
    const block = typeof v.do === "string";
    let found = "";
    let open = false;
    for (const [key, x] of Object.entries(v)) {
      if (
        typeof x !== "string" ||
        ["id", "do", "image", "back", "avatar", "bust", "art"].includes(key) ||
        ["figure", "tint", "align", "ink"].includes(key)
      )
        continue;
      if (!has(x)) continue;
      const text = isText(key, v);
      if (block) {
        found ||= x;
        open ||= text;
      } else
        hits.push({
          at: `${path}.${key}`,
          place: placeWords(pack, `${path}.${key}`),
          text: x,
          plain: text,
        });
    }
    if (block) {
      const say = sayBlock(v as any);
      const label = BLOCKS[v.do]?.label ?? "";
      if (found || has(say) || has(label) || (v.off && has("停用")))
        hits.push({
          at: path,
          place: placeWords(pack, path),
          text:
            v.memo && has(v.memo) ? `${say}（备注：${v.memo}）` : say || label,
          plain: open,
        });
    }
    for (const [key, x] of Object.entries(v))
      if (typeof x === "object") walk(x, `${path}.${key}`);
  };
  pack.cards.forEach((c, i) => walk(c, `cards.${i}`));
  return hits.slice(0, 300);
}
/** Changes texts only: formulas and names between blocks stay as they are. */
export function replaceIn(pack: CardPack, from: string, to: string) {
  let count = 0;
  const change = (v: string) =>
    v
      // What stands in braces is a formula inside a text.
      .split(/(\{[^{}]*\})/)
      .map((part, i) => {
        if (i % 2 || !part.includes(from)) return part;
        const pieces = part.split(from);
        count += pieces.length - 1;
        return pieces.join(to);
      })
      .join("");
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isRecord(v)) return v;
    return Object.fromEntries(
      Object.entries(v).map(([key, x]) => [
        key,
        typeof x === "string" && isText(key, v) ? change(x) : walk(x),
      ]),
    );
  };
  const cards = from ? (walk(pack.cards) as CardPack["cards"]) : pack.cards;
  return { pack: count ? { ...pack, cards } : pack, count };
}
