/** Only inspect code-bearing fields. A display name that happens to match a
 * formula, or an author's description of a call, is not a reference. */
import { BLOCKS } from "../../../../packages/rules/src/mods/blocks.ts";
import {
  formula,
  template,
  walk,
  type Ast,
} from "../../../../packages/rules/src/mods/formula.ts";
import { isRecord } from "../../../../packages/rules/src/mods/draft.ts";

export type Namespace = "zones" | "parts" | "pieces" | "formulas";
type Ref =
  | Namespace
  | "decks"
  | "commands"
  | "entities"
  | "statuses"
  | "goods"
  | "cards"
  | "events"
  | "sounds"
  | "images"
  | "resources";
type Seen =
  "定义" | "读取" | "写入" | "调用" | "发出" | "监听" | "引用" | "使用";
export type ReadRef = (
  kind: Ref,
  name: string,
  use: Seen,
  path: string,
) => void;
type Visitor = {
  ref: ReadRef;
  expression: (value: string, path: string, text: boolean) => string | void;
  block?: (v: Record<string, any>, path: string) => void;
  modify?: boolean;
  inactive?: boolean;
  replace?: (kind: "zones" | "parts" | "pieces", name: string) => string;
};
const code = new Set([
  "when",
  "if",
  "cond",
  "count",
  "times",
  "price",
  "who",
  "of",
  "for",
  "each",
  "cost",
  "cap",
  "limit",
  "startIf",
  "target",
  "value",
  "points",
  "asked",
  "every",
  "rule",
  "canStrategy",
  "canTactic",
  "canMove",
  "canUse",
  "sharedLevel",
  "banTactic",
  "keepOnce",
  "blocksCity",
  "cityInfluence",
  "winsTies",
  "tracksHarvest",
  "offered",
  "free",
  "safe",
  "fixed",
  "regionBonus",
  "regionPoints",
  "join",
  "max",
  "source",
  "step",
  "to",
  "with",
  "until",
  "onlyIf",
  "amount",
  "score",
  "filter",
  "bonus",
  "onlyWhen",
  "allow",
  "gain",
  "change",
]);
const media = new Set([
  "avatar",
  "image",
  "art",
  "backdrop",
  "scene",
  "bust",
  "back",
  "background",
  "icon",
  "cover",
  "portrait",
]);
const expressionFields = new Set([
  "num",
  "cond",
  "list",
  "id",
  "value",
  "who",
  "res",
]);
const rewards = new Set([
  "gain",
  "res",
  "cost",
  "prices",
  "reward",
  "price",
  "rates",
  "pay",
]);
export function fields(root: unknown, prefix: string, v: Visitor) {
  const visit = (o: unknown, at: string, depth: number, mode?: string) => {
    if (!o || typeof o !== "object" || depth > 100) return;
    if (Array.isArray(o)) {
      o.forEach((x, i) => visit(x, at + "." + i, depth + 1, mode));
      return;
    }
    if (!isRecord(o)) return;
    const block =
      mode !== "formulas" &&
      typeof o.do === "string" &&
      Object.hasOwn(BLOCKS, o.do)
        ? BLOCKS[o.do]
        : undefined;
    if (block && o.off && !v.inactive) return;
    if (block) mode = undefined;
    if (block) v.block?.(o, at);
    for (const [key, item] of Object.entries(o)) {
      if (block && ["bookRef", "memo", "fold", "off", "do"].includes(key))
        continue;
      const path = at ? at + "." + key : key;
      const field = block?.fields[key]?.type;
      if (mode === "res") v.ref("resources", key, "使用", path);
      if (mode === "goods") v.ref("goods", key, "使用", path);
      if (typeof item !== "string") {
        const group =
          field === "res" || (!field && rewards.has(key))
            ? "res"
            : key === "formulas"
              ? "formulas"
              : key === "goods" && !Array.isArray(item)
                ? "goods"
                : field === "choices" ||
                    field === "answers" ||
                    key === "options"
                  ? "choices"
                  : undefined;
        visit(item, path, depth + 1, group);
        continue;
      }
      if (!item) continue;
      const direct = (kind: "zones" | "parts" | "pieces", use: Seen) => {
        v.ref(kind, item, use, path);
        if (v.modify && v.replace) o[key] = v.replace(kind, item);
      };
      if (mode === "formulas" || mode === "res") {
        const changed = v.expression(item, path, false);
        if (v.modify && changed !== undefined) o[key] = changed;
      } else if (key === "name" && (o.do === "call" || o.do === "invoke"))
        direct("parts", "调用");
      else if (key === "name" && (o.do === "variable" || o.do === "note"))
        direct("zones", "写入");
      else if (key === "name" && o.do === "signal")
        v.ref("events", item, "发出", path);
      else if (block?.fields[key]?.label === "哪个牌堆")
        v.ref("decks", item, "引用", path);
      else if (block?.fields[key]?.label === "状态名")
        v.ref("statuses", item, "引用", path);
      else if (key === "entity" && o.do === "createEntity")
        v.ref("entities", item, "引用", path);
      else if (field === "enum" && o.do === "cargoEntity" && key === "good")
        v.ref("resources", item, "使用", path);
      else if (field === "piece") direct("pieces", "引用");
      else if (key === "zone" && !block) direct("zones", "引用");
      else if (field === "good" || field === "coin")
        v.ref("goods", item, "使用", path);
      else if (field === "sound") v.ref("sounds", item, "使用", path);
      else if (field === "text" || (mode === "choices" && key === "label")) {
        if (item.includes("{")) {
          const changed = v.expression(item, path, true);
          if (v.modify && changed !== undefined) o[key] = changed;
        }
      } else if (
        field
          ? expressionFields.has(field)
          : code.has(key) || (key === "image" && mode === "choices")
      ) {
        const changed = v.expression(item, path, false);
        if (v.modify && changed !== undefined) o[key] = changed;
      } else if (media.has(key)) v.ref("images", item, "使用", path);
    }
  };
  visit(root, prefix, 0);
}

export function expressionRefs(
  value: string,
  text: boolean,
  path: string,
  named: Record<string, string>,
  ref: ReadRef,
  dynamic: (path: string, kind: Ref) => void,
) {
  let ast: (Ast | string)[];
  try {
    ast = text ? template(value) : [formula(value)];
  } catch {
    return;
  } // incomplete expressions are reported by the pack checker
  for (const item of ast)
    if (typeof item !== "string")
      walk(item, (node, known) => {
        if (node[0] === "get") ref("resources", node[2], "读取", path);
        if (node[0] !== "id" && node[0] !== "call") return;
        const name = node[1];
        if (Object.hasOwn(named, name)) {
          if (node[0] === "call" || !known.includes(name))
            ref("formulas", name, "调用", path);
          return;
        }
        if (node[0] !== "call") return;
        const kind =
          name === "entityCount" || name === "entityIds"
            ? "entities"
            : name === "deckCount" || name === "deckHeld"
              ? "decks"
              : name === "stacks"
                ? "statuses"
                : name === "note"
                  ? "zones"
                  : name === "pieces" || name === "piecesLeft"
                    ? "pieces"
                    : name === "goods"
                      ? "goods"
                      : name === "card"
                        ? "cards"
                        : undefined;
        if (!kind) return;
        const arg = node[2][0];
        if (arg?.[0] === "lit" && typeof arg[1] === "string")
          ref(kind, arg[1], "读取", path);
        else dynamic(path, kind);
      });
}
