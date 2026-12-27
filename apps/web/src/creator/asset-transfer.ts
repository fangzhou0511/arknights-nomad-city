/** Versioned, author-local assets. Only plain, editable contents enter a pack. */
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { templateGroup } from "../../../../packages/rules/src/mods/targets.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import {
  formula,
  template,
  walk,
  type Ast,
} from "../../../../packages/rules/src/mods/formula.ts";
import { print } from "../../../../packages/rules/src/mods/words.ts";
import { box } from "./creator-store.ts";
import { fields } from "./source-fields.ts";
import { entries, guard, revise, type Master } from "./skill-book.ts";
import { detached } from "./clip-dependencies.ts";
import { at, newId, put, slotsOf } from "./model.ts";
import { mark } from "./versions.ts";

export const assetTypes = {
  entities: "实体",
  commands: "行动",
  skills: "技能",
  templates: "技能模板",
  parts: "公共段落",
  statuses: "状态",
  decks: "牌堆",
  reactions: "结算规则",
  pieces: "特殊影响力",
  zones: "记录和变量",
  formulas: "式子",
  layouts: "排版模板",
  images: "图片和图标",
  sounds: "音效",
};
export type Kind = keyof typeof assetTypes;
type Item = { kind: Kind; name: string; value: any; label?: string };
export type Source = { id: string; version: number };
export type Asset = Source & {
  from: string;
  title: string;
  items: Item[];
  notes: string[];
  saved: number;
};
export type Receipt = Source & {
  kind: Kind;
  name: string;
  signature: string;
  target?: string;
};
const keyOf = (kind: Kind, name: string) => JSON.stringify([kind, name]);
export const key = (v: Item) => keyOf(v.kind, v.name);
const assetKey = (s: Source) => "asset-1/" + s.id + "/" + s.version;
export const signature = (value: unknown) => mark(JSON.stringify(value));
export const sourceId = (draft: string, card: string, item: Item) =>
  signature([
    draft,
    ["images", "sounds", "templates"].includes(item.kind) ? "" : card,
    key(item),
  ]);
export async function versions() {
  const keys = await box.keys("kept");
  const rows: Asset[] = [];
  const latest = new Map<string, number>();
  for (const k of keys.filter(
    (k) => typeof k === "string" && k.startsWith("asset-1/"),
  )) {
    const [, id, revision] = k.split("/");
    if (id && Number.isSafeInteger(+revision))
      latest.set(id, Math.max(latest.get(id) ?? 0, +revision));
    const v = await box.get<Asset>("kept", k);
    if (v?.items?.[0] && assetTypes[v.items[0].kind] && assetKey(v) === k)
      rows.push(v);
  }
  return { latest, rows: rows.sort((a, b) => b.saved - a.saved) };
}
export async function publish(v: Asset) {
  await box.add("kept", assetKey(v), v);
}
// Reserve the revision number even after discarding media. Old receipts must
// never silently point at an unrelated future publication.
export const erase = (v: Asset) => box.put("kept", assetKey(v), null);
export async function verifyVersion(v: Asset) {
  const stored = await box.get<Asset>("kept", assetKey(v));
  if (!stored || stored.saved !== v.saved)
    throw Error("版本已被移除，请重新打开资产库");
}
const linkKey = (
  asset: Asset,
  draft: string,
  def: ModuleDef,
  target?: string,
) =>
  "asset-receipt-1/" +
  JSON.stringify([
    draft,
    ["templates", "images", "sounds"].includes(asset.items[0].kind)
      ? ""
      : def.id,
    asset.id,
    target ?? "",
  ]);
export function receipts(
  asset: Asset,
  draft: string,
  def: ModuleDef,
  target?: string,
) {
  return box.get<Receipt[]>("kept", linkKey(asset, draft, def, target));
}
export async function link(
  asset: Asset,
  draft: string,
  def: ModuleDef,
  previous: Receipt[],
  next: Receipt | undefined,
  target?: string,
) {
  const k = linkKey(asset, draft, def, target);
  if (
    JSON.stringify((await box.get<Receipt[]>("kept", k)) ?? []) !==
    JSON.stringify(previous)
  )
    throw Error("来源记录已变化，请重新打开资产库");
  if (!next) return box.drop("kept", k);
  return box.put(
    "kept",
    k,
    [
      next,
      ...previous.filter(
        (v) => v.signature !== next.signature || v.name !== next.name,
      ),
    ].slice(0, 32),
  );
}
export function layoutTargets(def: ModuleDef) {
  const out: { path: string; name: string }[] = [];
  const add = (
    v: { name?: string } | undefined,
    path: string,
    title?: string,
  ) => {
    if (v)
      out.push({ path: path + ".face.layout", name: title || v.name || path });
  };
  add(def.company, "company");
  add(def.expert, "expert");
  def.expert?.dilemmas.forEach((_, i) => {
    for (const side of ["", "A", "B"])
      out.push({
        path: "expert.dilemmas." + i + ".face.layout" + side,
        name: "抉择 " + (i * 2 + 1) + " · " + (side || "共享"),
      });
  });
  for (const k of ["roles", "facilities", "patterns"] as const)
    def[k]?.forEach((v, i) => add(v, k + "." + i));
  for (const k of ["events", "awards"] as const)
    def.scenario?.[k]?.cards?.forEach((v, i) =>
      add(v, "scenario." + k + ".cards." + i),
    );
  return out;
}
export function inventory(pack: CardPack, def: ModuleDef) {
  const table = new Map<string, Item>();
  const insert = (kind: Kind, name: string, value: any, label?: string) => {
    if (!name || value === undefined) return;
    const item = { kind, name, value, label };
    const k = key(item);
    if (table.has(k))
      throw Error("请先处理同名" + assetTypes[kind] + "「" + name + "」");
    table.set(k, item);
  };
  for (const kind of ["parts", "zones", "formulas", "pieces"] as const)
    for (const [id, value] of Object.entries(def[kind] ?? {}))
      if (kind === "parts" && def.components?.[id])
        insert(kind, id, { blocks: value, component: def.components[id] },
          "组件 · " + id + " · 第 " + def.components[id].version + " 版");
      else insert(kind, id, value);
  for (const kind of ["images", "sounds"] as const)
    for (const [id, value] of Object.entries(pack[kind] ?? {}))
      insert(kind, id, value);
  for (const k of ["entities", "commands"] as const)
    for (const v of (def as any)[k] ?? [])
      insert(k, v.id, v, v.name ?? v.label);
  for (const d of def.statuses ?? []) insert("statuses", d.name, d);
  for (const d of def.decks ?? []) insert("decks", d.id, d, d.name);
  for (const d of def.reactions ?? []) insert("reactions", d.name, d);
  for (const m of entries(pack)) insert("templates", m.name, m);
  for (const t of layoutTargets(def))
    insert("layouts", t.path, at(def, t.path), t.name);
  for (const s of slotsOf(def)) {
    const blocks = at(def, s.path);
    if (!s.path.startsWith("parts.") && Array.isArray(blocks) && blocks.length)
      insert(
        "skills",
        s.path,
        blocks,
        [s.group, s.label].filter(Boolean).join(" · "),
      );
  }
  return table;
}
type Visit = (kind: Kind, name: string) => string;
const later = "遇到不能安全改名的引用，请先修改来源";
function transform(
  item: Item,
  named: Set<string>,
  visit: Visit,
  warn: (s: string) => void,
) {
  const { kind } = item;
  let value = detached(item.value);
  const local = new Set<string>();
  const calls: Record<string, Kind> = {
    entityCount: "entities",
    entityIds: "entities",
    note: "zones",
    pieces: "pieces",
    piecesLeft: "pieces",
    stacks: "statuses",
    deckHeld: "decks",
    deckCount: "decks",
  };
  function expr(source: string, text: boolean, image = false) {
    const sourceTree = text ? template(source) : [formula(source)];
    const tree = structuredClone(sourceTree);
    let dirty = false;
    for (const ast of tree) {
      if (typeof ast === "string") continue;
      if (image) {
        if (ast[0] === "lit" && typeof ast[1] === "string") {
          const renamed = visit("images", ast[1]);
          if (renamed !== ast[1]) {
            ast[1] = renamed;
            dirty = true;
          }
        } else warn("动态图片需核对目标包素材");
      }
      walk(ast, (n, bound) => {
        if (n[0] !== "id" && n[0] !== "call") return;
        const name = n[1];
        if (n[0] === "id" && bound.includes(name)) return;
        if (named.has(name)) {
          const renamed = visit("formulas", name);
          if (renamed !== name) {
            if (
              n[0] === "id" &&
              (local.has(name) || local.has(renamed) || bound.includes(renamed))
            )
              throw Error(later);
            n[1] = renamed;
            dirty = true;
          }
          return;
        }
        if (n[0] !== "call") return;
        if (name === "goods" || name === "card") {
          warn(
            "核对目标卡包的" +
              (name === "goods" ? "自定资源" : "卡牌") +
              "引用 · " +
              source,
          );
          return;
        }
        if (!Object.hasOwn(calls, name)) return;
        const arg = n[2][0];
        if (arg?.[0] !== "lit" || typeof arg[1] !== "string") {
          warn("动态" + assetTypes[calls[name]] + " · " + source);
          return;
        }
        const renamed = visit(calls[name], arg[1]);
        if (renamed !== arg[1]) {
          arg[1] = renamed;
          dirty = true;
        }
      });
    }
    if (!dirty) return source;
    const result = tree
      .map((a: Ast | string) =>
        typeof a === "string" ? a : text ? "{" + print(a) + "}" : print(a),
      )
      .join("");
    if (
      JSON.stringify(text ? template(result) : [formula(result)]) !==
      JSON.stringify(tree)
    )
      throw Error(later);
    return result;
  }
  const fieldsOf = (v: unknown) => {
    fields(v, "", {
      inactive: true,
      expression() {},
      ref() {},
      block(b) {
        if (b.as) local.add(b.as);
        if (b.do === "set") local.add(b.name);
        if (b.do === "auction") {
          local.add(b.winner || "winner");
          local.add(b.price || "price");
        }
      },
    });
    fields(v, "", {
      inactive: true,
      modify: true,
      expression: (value, path, text) =>
        expr(value, text, path.endsWith(".image")),
      ref(k, name, _usage, path) {
        if (k === "resources") return;
        if (k === "cards" || k === "goods" || k === "events") {
          if (
            k !== "goods" ||
            !["rock", "ore", "iron", "cash", "prime", "score"].includes(name)
          )
            warn(
              "核对目标包的" +
                { cards: "卡牌", goods: "资源", events: "事件" }[k] +
                "「" +
                name +
                "」",
            );
          return;
        }
        const renamed = visit(k, name);
        if (renamed !== name) {
          const i = path.lastIndexOf(".");
          const parent = at(v, path.slice(0, i));
          parent[path.slice(i + 1)] = renamed;
        }
      },
    });
  };
  if (kind === "commands" || kind === "entities") {
    for (const k of [
      "part",
      "onCreate",
      "onMove",
      "onHit",
      "onDestroy",
      "onRound",
    ])
      if (value[k]) value[k] = visit("parts", value[k]);
    if (kind === "commands") {
      if (value.selector?.template) {
        const group = templateGroup(value.selector.kind);
        if (group) value.selector.template = visit(group, value.selector.template);
      }
      if (value.card) warn("请核对行动所属卡牌「" + value.card + "」");
      for (const name of Object.keys(value.cost ?? {}))
        if (!["rock", "ore", "iron", "prime", "cash", "score"].includes(name))
          warn("请核对行动所需自定资源「" + name + "」");
    }
    if (value.entity) value.entity = visit("entities", value.entity);
    if (value.status) value.status = visit("statuses", value.status);
    if (value.image) value.image = visit("images", value.image);
    if (typeof value.when === "string" && value.when)
      value.when = expr(value.when, false);
  }
  if (kind === "parts" || kind === "skills") {
    fieldsOf({ blocks: value });
  }
  if (kind === "pieces") fieldsOf({ piece: value });
  if (kind === "templates") fieldsOf({ blocks: value.clip.blocks });
  if (kind === "formulas") value = expr(value, false);
  if (kind === "statuses")
    for (const k of ["gain", "tick", "lost"])
      if (value[k]) value[k] = visit("parts", value[k]);
  if (kind === "decks")
    for (const c of value.cards) {
      for (const k of ["draw", "use", "discard"])
        if (c[k]) c[k] = visit("parts", c[k]);
      if (c.image) c.image = visit("images", c.image);
    }
  if (kind === "layouts")
    for (const l of value.layers)
      if (l.image) l.image = visit("images", l.image);
  if (kind === "reactions" && value.status)
    value.status = visit("statuses", value.status);
  if (kind === "zones" && value.variable?.shared)
    warn("共享变量「" + item.name + "」需核对联动范围");
  return value;
}
export function capture(
  pack: CardPack,
  def: ModuleDef,
  draft: string,
  root: Item,
  version: number,
): Asset {
  const all = inventory(pack, def);
  if (root.kind === "templates") {
    const clip = (root.value as Master).clip;
    for (const kind of [
      "parts",
      "formulas",
      "zones",
      "pieces",
      "sounds",
    ] as const) {
      for (const [name, value] of Object.entries(clip[kind] ?? {}))
        all.set(keyOf(kind, name), {
          kind, name, value: kind === "parts" && clip.components?.[name]
            ? { blocks: value, component: clip.components[name] }
            : value,
        });
    }
  }
  const named = new Set(
    [...all.values()].filter((v) => v.kind === "formulas").map((v) => v.name),
  );
  const seen = new Set<string>(),
    notes = new Set<string>(),
    items: Item[] = [];
  const queue = [root];
  while (queue.length) {
    const item = queue.shift()!;
    if (seen.has(key(item))) continue;
    seen.add(key(item));
    if (seen.size > 512) throw Error("资产引用超过 512 项，请分开收录");
    const value = transform(
      item,
      named,
      (k, name) => {
        if (k === "images" && name.startsWith("/")) return name;
        const other = all.get(keyOf(k, name));
        if (!other)
          throw Error(
            assetTypes[item.kind] +
              "「" +
              item.name +
              "」缺少" +
              assetTypes[k] +
              "「" +
              name +
              "」",
          );
        if (!seen.has(key(other))) queue.push(other);
        return name;
      },
      (n) => notes.add(n),
    );
    items.push({ ...item, value });
  }
  return {
    id: sourceId(draft, def.id, root),
    version,
    from: pack.name + " · " + def.name,
    title: root.label || root.name,
    items,
    notes: [...notes],
    saved: Date.now(),
  };
}
const capacity = (kind: Kind) =>
  kind === "images" || kind === "templates" ? 40 : kind === "sounds" ? 16 : 24;
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
function diff(before: any, after: any) {
  if (before === undefined) return "";
  if (typeof after === "string" && after.startsWith("data:"))
    return (
      "素材 " +
      Math.round((before.length * 0.75) / 1024) +
      " → " +
      Math.round((after.length * 0.75) / 1024) +
      " KB"
    );
  const changes: string[] = [];
  function walk(a: any, b: any, path: string) {
    if (changes.length >= 8 || equal(a, b)) return;
    if (a && b && typeof a === "object" && typeof b === "object") {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
        walk(a[k], b[k], path ? path + "." + k : k);
    } else {
      const describe = (v: any) =>
        v === undefined ? "无" : String(JSON.stringify(v)).slice(0, 55);
      changes.push(path + " " + describe(a) + " → " + describe(b));
    }
  }
  walk(before, after, "");
  return changes.join("；") + (changes.length >= 8 ? "…" : "");
}
export type Plan = { pack: CardPack; lines: string[]; receipt?: Receipt };
export function plan(
  pack: CardPack,
  def: ModuleDef,
  asset: Asset,
  linked: boolean,
  tracked: Receipt[],
  target?: string,
): Plan {
  const existing = inventory(pack, def);
  const root = asset.items[0];
  const valid = tracked.find((r) => {
    const found = existing.get(keyOf(r.kind, r.name));
    return found && signature(found.value) === r.signature;
  });
  if (linked && tracked.length && !valid)
    throw Error(
      "所关联的内容已被修改或移除。请先恢复、解除关联或改用独立复制。",
    );
  const prior = linked ? valid : undefined;
  const names = new Map<string, string>(),
    occupied = new Set(existing.keys());
  const named = new Set(
    asset.items.filter((v) => v.kind === "formulas").map((v) => v.name),
  );
  const outputKind = (item: Item) =>
    item.kind === "skills" ? "parts" : item.kind;
  const changing = new Set<string>();
  const hasMedia = (v: Item) => v.kind === "sounds" || v.kind === "images";
  for (const item of asset.items) {
    const k = outputKind(item);
    const name =
      item.kind === "skills"
        ? "技能_" + asset.id.slice(-12)
        : item.kind === "layouts"
          ? target
          : item.name;
    if (!name) throw Error("请选择应用排版的牌面");
    const next = prior && item === root ? prior.name : name;
    names.set(key(item), next);
    occupied.add(keyOf(k, next));
  }
  const deps = (kind: Kind, name: string) =>
    names.get(keyOf(kind, name)) ?? name;
  const templateId =
    (prior && root.kind === "templates"
      ? existing.get(keyOf("templates", prior.name))?.value.id
      : undefined) ?? newId();
  function placed(item: Item): Item {
    const name = names.get(key(item))!,
      kind = outputKind(item);
    const value = transform(item, named, deps, () => {});
    if (["statuses", "reactions"].includes(kind)) value.name = name;
    if (["decks", "entities", "commands"].includes(kind)) value.id = name;
    if (kind === "templates") {
      value.id = templateId;
      value.name = name;
      for (const field of [
        "parts",
        "pieces",
        "zones",
        "formulas",
        "sounds",
      ] as const) {
        const children = asset.items
          .filter((v) => v.kind === field)
          .map(placed);
        if (children.length || field === "sounds")
          value.clip[field] = Object.fromEntries(
            children.map((v) => [v.name, field === "parts" && v.value.component ? v.value.blocks : v.value]),
          );
        else delete value.clip[field];
        if (field === "parts") {
          const contracts = children.filter((v) => v.value.component);
          if (contracts.length)
            value.clip.components = Object.fromEntries(contracts.map((v) => [v.name, v.value.component]));
          else delete value.clip.components;
        }
      }
    }
    return { kind, name, value };
  }
  function reserve(item: Item, k: Kind, base: string) {
    let name = base;
    for (let i = 2; occupied.has(keyOf(k, name)); i++) {
      const ending = (k === "commands" ? "-" : "_") + i;
      name = base.slice(0, capacity(k) - ending.length) + ending;
    }
    occupied.add(keyOf(k, name));
    names.set(key(item), name);
    changing.add(key(item));
  }
  // Leaves may force callers to change their names. Never overwrite a dependency used by another asset.
  for (let pass = 0; ; pass++) {
    if (pass > 64) throw Error("依赖过深，请分开复制");
    let any = false;
    for (const item of asset.items) {
      if (changing.has(key(item)) || (item === root && prior)) continue;
      const p = placed(item),
        other = existing.get(key(p));
      if (p.kind === "layouts") continue;
      if (hasMedia(item) && !(item === root && linked)) {
        const match = [...existing.values()].find(
          (v) => v.kind === p.kind && v.value === p.value,
        );
        if (match) {
          if (match.name !== p.name) {
            names.set(key(item), match.name);
            changing.add(key(item));
            any = true;
          }
          continue;
        }
      }
      if (!other || (equal(p.value, other.value) && !(linked && item === root)))
        continue;
      if (item.kind === "zones" && p.value.variable?.shared)
        throw Error("共享变量同名且定义冲突，请先处理共享关系");
      reserve(item, p.kind, p.name);
      any = true;
    }
    if (!any) break;
  }
  if (changing.size && asset.notes.some((n) => n.startsWith("动态")))
    throw Error(
      "存在动态引用且需要改名，无法确定引用的目标，请先在来源显式指定。",
    );
  let next: CardPack = { ...pack, cards: [...pack.cards] };
  let card = { ...def };
  const ix = pack.cards.indexOf(def);
  if (ix < 0) throw Error("目标卡已改变");
  let master: Master | undefined, receipt: Receipt | undefined;
  const lines: string[] = [];
  for (const item of asset.items) {
    const p = placed(item),
      old = existing.get(key(p));
    const changed = !equal(old?.value, p.value);
    const prefix = !old ? "新增" : !changed ? "沿用" : "更新";
    const suffix = diff(old?.value, p.value);
    lines.push(
      prefix +
        " · " +
        assetTypes[p.kind] +
        " · " +
        (p.name === item.name ? p.name : item.name + " → " + p.name) +
        (suffix ? "　" + suffix : ""),
    );
    if (linked && item === root)
      receipt = {
        id: asset.id,
        version: asset.version,
        kind: p.kind,
        name: p.name,
        signature: signature(p.value),
        target,
      };
    if (!changed) continue;
    const { kind, name, value } = p;
    switch (kind) {
      case "layouts":
        card = put(card, name, value);
        break;
      case "templates":
        master = value;
        break;
      case "images":
      case "sounds":
        next = { ...next, [kind]: { ...next[kind], [name]: value } };
        break;
      case "parts": {
        const components = { ...card.components };
        if (value.component) components[name] = value.component;
        else delete components[name];
        card = {
          ...card,
          parts: { ...card.parts, [name]: value.component ? value.blocks : value },
          components: Object.keys(components).length ? components : undefined,
        };
        break;
      }
      case "formulas":
      case "pieces":
      case "zones":
        card = { ...card, [kind]: { ...card[kind], [name]: value } };
        break;
      case "skills":
        throw Error("请先保存为段落");
      default: {
        const rows = [...((card as any)[kind] ?? [])];
        if (old) {
          const i = rows.indexOf(old.value);
          if (i < 0) throw Error("目标已改变");
          rows[i] = value;
        } else rows.push(value);
        card = { ...card, [kind]: rows };
      }
    }
  }
  next.cards[ix] = card;
  if (master) next = revise(next, master);
  return { pack: guard(pack, next), lines, receipt };
}
