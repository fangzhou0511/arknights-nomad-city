import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import {
  BLOCKS,
  type Block,
} from "../../../../packages/rules/src/mods/blocks.ts";
import {
  isRecord,
  isBlock,
} from "../../../../packages/rules/src/mods/draft.ts";
import {
  formula,
  template,
  walk,
  type Ast,
} from "../../../../packages/rules/src/mods/formula.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { placeWords, put } from "./model.ts";
import { sayBlock } from "./words.ts";

type Amount = { path: string; kind: string; resource: string; value: number };
export type OutlineRow = {
  at: string;
  place: string;
  text: string;
  depth: number;
  refs: string[];
  amounts: Amount[];
  off: boolean;
};
const resourceName = (key: string) => {
  const id = RESOURCES.find((r) => r === key);
  return id ? RESOURCE_NAMES[id] : key;
};
const branches: Record<string, string> = {
  then: "满足时",
  else: "不满足时",
  none: "无选项",
  body: "内部",
  won: "拍下后",
};
/** Index a block's own fields. Inner effects have their own rows, even if collapsed. */
function details(block: Block, def: ModuleDef, path: string) {
  const refs = new Set<string>(),
    amounts: Amount[] = [];
  const note = (name: string) =>
    refs.add(
      "记录 · " + (def.zones?.[name]?.label || name) + " (" + name + ")",
    );
  const resource = (id: string) => refs.add("资源 · " + resourceName(id));
  const role = (id: string) => {
    const local = def.roles?.find((v) => v.id === id);
    refs.add("角色 · " + (local?.name || id) + " (" + id + ")");
  };
  const parse = (v: unknown, text = false) => {
    if (typeof v !== "string" || !v.trim()) return;
    let ast: (string | Ast)[];
    try {
      ast = text ? template(v) : [formula(v)];
    } catch {
      return;
    }
    for (const expr of ast)
      if (typeof expr !== "string")
        walk(expr, (node, known) => {
          if (node[0] === "get" && RESOURCES.some((key) => key === node[2]))
            resource(node[2]);
          if (
            node[0] === "id" &&
            node[1] === "role" &&
            !known.includes("role")
          ) {
            const at = /^roles\.(\d+)\./.exec(path);
            role((at && def.roles?.[+at[1]]?.id) || "当前角色");
          }
          if (node[0] !== "call") return;
          const arg = node[2][0];
          if (arg?.[0] !== "lit" || typeof arg[1] !== "string") return;
          const id = arg[1];
          if (node[1] === "note") note(id);
          if (node[1] === "card") {
            if (def.roles?.some((v) => v.id === id)) role(id);
            else refs.add("卡牌 · " + id);
          }
          if (["goods", "held"].includes(node[1])) resource(id);
        });
  };
  if ((block.do === "variable" || block.do === "note") && block.name)
    note(block.name);
  parse(block.when);
  for (const [k, field] of Object.entries(BLOCKS[block.do].fields)) {
    const val = block[k];
    if (val === undefined) continue;
    if (field.type === "res" && isRecord(val)) {
      for (const [id, n] of Object.entries(val)) {
        resource(id);
        parse(n);
        if (typeof n === "number" && Number.isSafeInteger(n) && n > 0) {
          const kind =
            k === "prices"
              ? "单价"
              : k === "to" || block.do === "gain"
                ? "获得"
                : "支付";
          amounts.push({
            path: path + "." + k + "." + id,
            kind,
            resource: resourceName(id),
            value: n,
          });
        }
      }
    } else if (field.type === "good" || field.type === "coin") {
      if (typeof val === "string" && val) resource(val);
    } else if (field.type === "choices" || field.type === "answers") {
      const scan = (options: unknown) => {
        if (!Array.isArray(options)) return;
        for (const option of options)
          if (isRecord(option)) {
            for (const name of ["when", "each", "target", "value", "image"])
              parse(option[name]);
            parse(option.label, true);
            scan(option.options);
          }
      };
      scan(val);
    } else if (field.type === "text") parse(val, true);
    else if (
      ["num", "cond", "list", "id", "value", "who", "res"].includes(field.type)
    )
      parse(val);
  }
  if (
    ["gainGood", "payGood"].includes(block.do) &&
    block.good &&
    Number.isSafeInteger(block.count) &&
    block.count > 0
  )
    amounts.push({
      path: path + ".count",
      kind: block.do === "gainGood" ? "获得" : "支付",
      resource: String(block.good),
      value: block.count,
    });
  return { refs: [...refs], amounts };
}
export function outline(pack: CardPack, onlyCard?: string): OutlineRow[] {
  const rows: OutlineRow[] = [];
  pack.cards.forEach((def, i) => {
    const base = "cards." + i;
    if (onlyCard && onlyCard !== base) return;
    const visit = (v: unknown, path: string, trail: string[], off: boolean) => {
      if (Array.isArray(v)) {
        v.forEach((item, j) => visit(item, path + "." + j, trail, off));
        return;
      }
      if (!isRecord(v)) return;
      const block = isBlock(v) && Object.hasOwn(BLOCKS, v.do);
      if (block) {
        const at = base + "." + path;
        off = off || !!v.off;
        const place = placeWords(pack, at);
        const index = path.split(".").at(-1)!;
        rows.push({
          at,
          place: trail.length
            ? [place, ...trail, "第 " + (+index + 1) + " 块"].join(" › ")
            : place,
          depth: trail.length,
          off,
          text: sayBlock(v) || BLOCKS[v.do].label,
          ...details(v, def, path),
        });
      }
      for (const [k, x] of Object.entries(v)) {
        if (!x || typeof x !== "object") continue;
        const option = k === "then" && /\.options\.\d+$/.test(path);
        const next = option
          ? "选项 " + (+path.split(".").at(-1)! + 1)
          : block && branches[k];
        visit(
          x,
          path ? path + "." + k : k,
          next ? [...trail, next] : trail,
          off,
        );
      }
    };
    visit(def, "", [], false);
  });
  return rows;
}
export function swapBranches(block: Block): Block {
  const { then: yes, else: no, ...rest } = block;
  return { ...rest, then: no ?? [], ...(yes?.length ? { else: yes } : {}) };
}
export function changeAmounts(
  def: ModuleDef,
  amounts: Amount[],
  value: number,
) {
  return amounts.reduce((card, amount) => put(card, amount.path, value), def);
}
