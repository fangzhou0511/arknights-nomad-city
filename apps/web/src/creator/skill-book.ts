import {
  BLOCKS,
  type Block,
  type FieldDef,
} from "../../../../packages/rules/src/mods/blocks.ts";
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import {
  isBlock,
  isRecord,
  checkDraft,
} from "../../../../packages/rules/src/mods/draft.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { clipBlocks, placeBlocks, type BlockClip } from "./clip.ts";
import { at, put, newId, slotsOf } from "./model.ts";
import { followWords } from "./follow-words.ts";
import { mark } from "./versions.ts";

type Values = Record<string, unknown>;
type Param = {
  path: string;
  id: string;
  label: string;
  field: FieldDef;
  resource?: boolean;
};
export type Master = {
  id: string;
  name: string;
  clip: BlockClip;
  params: string[];
};
type Link = {
  id: string;
  group: string;
  index: number;
  size: number;
  stamp: string;
  values?: Values;
};
export type Use = {
  card: number;
  path: string;
  start: number;
  count: number;
  changed: boolean;
  values: Values;
};
export const format = "nomad-skill/1";
const clean = (v: unknown): any =>
  Array.isArray(v)
    ? v.map(clean)
    : !isRecord(v)
      ? v
      : Object.fromEntries(
          Object.entries(v)
            .filter(([k]) => !isBlock(v) || k !== "bookRef")
            .map(([k, x]) => [k, clean(x)]),
        );
const stamp = (blocks: Block[]) => mark(JSON.stringify(clean(blocks)));
export function entries(pack: CardPack): Master[] {
  if (pack.skillBook === undefined) return [];
  if (
    !Array.isArray(pack.skillBook) ||
    !pack.skillBook.every(
      (v) =>
        v &&
        typeof v.id === "string" &&
        typeof v.name === "string" &&
        v.clip?.kind === "blocks" &&
        Array.isArray(v.clip.blocks) &&
        Array.isArray(v.params),
    )
  )
    throw Error("技能库格式错误，请导出草稿后恢复历史版本");
  return pack.skillBook;
}
export function readMaster(text: string): Master {
  const v = JSON.parse(text, (key, value) => {
    if (["__proto__", "prototype", "constructor", "bookRef"].includes(key))
      throw Error("模板包含无效字段");
    return value;
  });
  const clip = v?.clip;
  if (
    v?.format !== format ||
    typeof v.name !== "string" ||
    !v.name.trim() ||
    v.name.length > 40 ||
    clip?.kind !== "blocks" ||
    !Array.isArray(clip.blocks) ||
    !clip.blocks.length ||
    !clip.blocks.every(isBlock) ||
    !isRecord(clip.sounds) ||
    !Array.isArray(v.params)
  )
    throw Error("请选择从公共技能库导出的模板");
  const fields = new Set(parameters(clip).map((f) => f.id));
  if (v.params.some((k: unknown) => typeof k !== "string" || !fields.has(k)))
    throw Error("模板参数与积木不匹配");
  return { id: newId(), name: v.name.trim(), clip, params: v.params };
}
export function parameters(clip: BlockClip) {
  const out: Param[] = [];
  function visit(v: unknown, path: string) {
    if (Array.isArray(v)) {
      v.forEach((item, i) => visit(item, path + "." + i));
      return;
    }
    if (!isRecord(v)) return;
    if (isBlock(v)) {
      const b = Object.hasOwn(BLOCKS, v.do) && BLOCKS[v.do];
      if (!b) throw Error("模板中有无法识别的积木");
      const add = (key: string, field: FieldDef, resource = false) => {
        const here = path + "." + key;
        out.push({
          path: here,
          id: [here, v.do, field.type, resource ? "key" : "value"].join("|"),
          label: b.label + " · " + field.label,
          field,
          resource,
        });
      };
      add("when", { type: "cond", label: "执行条件", optional: true });
      for (const [key, f] of Object.entries(b.fields)) {
        if (f.type === "res" && isRecord(v[key])) {
          for (const r of RESOURCES)
            if (v[key][r] !== undefined) {
              add(key + "." + r, {
                type: "num",
                label: RESOURCE_NAMES[r] + "数量",
              });
              add(
                key + "." + r,
                {
                  type: "enum",
                  label: "资源种类",
                  options: RESOURCES.map((k) => [k, RESOURCE_NAMES[k]]),
                },
                true,
              );
            }
        } else if (
          ["num", "cond", "who", "flag", "good", "coin", "enum"].includes(
            f.type,
          )
        )
          add(key, f);
      }
    }
    for (const [k, x] of Object.entries(v))
      if (
        k !== "bookRef" &&
        /^[a-zA-Z0-9_]+$/.test(k) &&
        !["prototype", "__proto__", "constructor"].includes(k)
      )
        visit(x, path + "." + k);
  }
  visit(clip.blocks, "blocks");
  return out;
}
export function defaults(f: Param, clip: BlockClip) {
  return f.resource ? f.path.split(".").at(-1) : at(clip, f.path);
}
export function renderClip(master: Master, values: Values) {
  let clip = master.clip;
  const fields = parameters(clip).filter(
    (f) => master.params.includes(f.id) && Object.hasOwn(values, f.id),
  );
  for (const f of fields.filter((f) => !f.resource))
    clip = put(clip, f.path, values[f.id] ?? undefined);
  const swaps = new Map<string, Map<string, string>>();
  for (const f of fields.filter((f) => f.resource)) {
    const key = f.path.slice(0, f.path.lastIndexOf("."));
    const dest = String(values[f.id]);
    if (!RESOURCES.some((r) => r === dest)) throw Error("请重新选择资源");
    if (!swaps.has(key)) swaps.set(key, new Map());
    swaps.get(key)!.set(f.path.slice(key.length + 1), dest);
  }
  for (const [path, map] of swaps) {
    const pairs = Object.entries(at(clip, path)).map(
      ([k, v]) => [map.get(k) ?? k, v] as const,
    );
    if (new Set(pairs.map(([k]) => k)).size !== pairs.length)
      throw Error("两种资源不能换到同一格");
    clip = put(clip, path, Object.fromEntries(pairs));
  }
  return clip;
}
export function sourceOf(
  pack: CardPack,
  card: number,
  path: string,
  picked: readonly string[],
) {
  const def = pack.cards[card];
  const selected = picked.filter((k) => isBlock(at(def, k)));
  const list = selected.length
    ? selected[0].slice(0, selected[0].lastIndexOf("."))
    : path;
  const all = at(def, list);
  if (!Array.isArray(all) || !all.length || !all.every(isBlock)) return;
  const indexes = selected
    .map((k) => Number(k.split(".").at(-1)))
    .sort((a, b) => a - b);
  if (
    selected.some((k) => k.slice(0, k.lastIndexOf(".")) !== list) ||
    indexes.some((n, i) => n !== indexes[0] + i)
  )
    return;
  const start = indexes[0] ?? 0,
    count = indexes.length || all.length;
  const blocks: Block[] = all.slice(start, start + count);
  const clip = clean(clipBlocks(pack, def, blocks)) as BlockClip;
  return {
    clip,
    bindable: !JSON.stringify(blocks).includes('"bookRef":'),
    use: { card, path: list, start, count, values: {}, changed: false },
  };
}
export function uses(pack: CardPack, id: string) {
  const rows: Use[] = [];
  pack.cards.forEach((def, card) => {
    const visited = new Set<string>();
    function walk(v: unknown, path: string) {
      if (!v || typeof v !== "object" || visited.has(path)) return;
      visited.add(path);
      if (Array.isArray(v)) {
        for (let i = 0; i < v.length;) {
          const ref: Link | undefined = v[i]?.bookRef;
          if (!ref || ref.id !== id) {
            i++;
            continue;
          }
          const start = i++;
          while (
            i < v.length &&
            v[i]?.bookRef?.group === ref.group &&
            v[i]?.bookRef?.index !== 0
          )
            i++;
          const span = v.slice(start, i);
          rows.push({
            card,
            path,
            start,
            count: span.length,
            values: isRecord(ref.values) ? ref.values : {},
            changed:
              ref.size !== span.length ||
              span.some((x, j) => x.bookRef?.index !== j) ||
              ref.stamp !== stamp(span),
          });
        }
      }
      for (const [key, item] of Object.entries(v))
        if (key !== "bookRef") walk(item, path + "." + key);
    }
    for (const s of slotsOf(def)) walk(at(def, s.path), s.path);
  });
  return rows;
}
function linked(id: string, blocks: Block[], values: Values) {
  const group = newId(),
    size = blocks.length,
    proof = stamp(blocks);
  return blocks.map((b, index) => ({
    ...b,
    bookRef: {
      id,
      group,
      index,
      size,
      stamp: proof,
      ...(index ? {} : { values }),
    } satisfies Link,
  }));
}
function replace(pack: CardPack, u: Use, blocks: Block[]) {
  const def = pack.cards[u.card];
  const list = at(def, u.path) ?? [];
  if (!Array.isArray(list)) throw Error("请先打开可编辑的积木列表");
  const next = put(def, u.path, [
    ...list.slice(0, u.start),
    ...blocks,
    ...list.slice(u.start + u.count),
  ]);
  return put(pack, "cards." + u.card, followWords(def, next));
}
export function detach(pack: CardPack, u: Use) {
  const list = at(pack.cards[u.card], u.path);
  return replace(pack, u, clean(list.slice(u.start, u.start + u.count)));
}
export function install(pack: CardPack, u: Use, m: Master, link: boolean) {
  const def = pack.cards[u.card];
  const clip = renderClip(m, u.values);
  const placed = placeBlocks(pack, def, clip);
  if (placed.problem) throw Error(placed.problem);
  const next = put(placed.pack, "cards." + u.card, placed.def);
  return replace(
    next,
    u,
    link ? linked(m.id, placed.blocks, u.values) : placed.blocks,
  );
}
export function guard(before: CardPack, after: CardPack) {
  const existing = new Set(checkDraft(before).map((p) => p.at + " " + p.text));
  const error = checkDraft(after).find(
    (p) => !existing.has(p.at + " " + p.text),
  );
  if (error) throw Error(error.at + " · " + error.text);
  return after;
}
export function saveMaster(pack: CardPack, m: Master) {
  const all = entries(pack);
  if (!m.name.trim() || all.some((v) => v.name === m.name && v.id !== m.id))
    throw Error("请填写未占用的技能名称");
  if (!all.some((v) => v.id === m.id) && all.length >= 100)
    throw Error("技能库最多保存 100 份模板");
  return { ...pack, skillBook: [...all.filter((v) => v.id !== m.id), m] };
}
export function revise(pack: CardPack, m: Master) {
  let next: CardPack = saveMaster(pack, m);
  const all = uses(pack, m.id);
  if (all.some((u) => u.changed))
    throw Error("有引用被局部修改，请先脱离这些引用，原有内容会保留");
  for (const u of all.reverse()) {
    if (Object.keys(u.values).some((k) => !m.params.includes(k)))
      throw Error("引用仍使用已移除的参数，请先保留参数或脱离该引用");
    next = install(next, u, m, true);
  }
  return guard(pack, next);
}
