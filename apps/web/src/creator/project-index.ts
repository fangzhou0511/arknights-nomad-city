import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { safeKey } from "../../../../packages/rules/src/mods/variable-data.ts";
import { dependencies } from "./dependencies.ts";
import { fields, expressionRefs } from "./source-fields.ts";
import { checkDraft } from "./draft-file.ts";
import { at, put } from "./model.ts";

export type Row = {
  path: string;
  value: string;
  label: string;
  before?: string;
  editable?: boolean;
  gone?: boolean;
};
const shown = (x: unknown) => (typeof x === "string" ? x : String(x ?? ""));
const names =
  /^(name|label|title|text|description|memo|note|strategyText|tacticText|specialText|declaredText|cleanupText|hint|story|sub|ending|defeat)$/;
// Do not index blobs. Keep paths and values separate, so a period in prose
// or an asset URI can never turn into a write address.
export function catalog(pack: CardPack) {
  const rows: Row[] = [];
  function visit(x: unknown, path: string, depth = 0) {
    if (depth > 80 || !x || typeof x !== "object") return;
    for (const [k, v] of Object.entries(x)) {
      if (
        k.includes(".") ||
        !k ||
        Object.hasOwn(Object.prototype, k) ||
        k === "prototype"
      )
        continue;
      const p = path ? path + "." + k : k;
      if (path === "images" || path === "sounds") {
        rows.push({
          path: p,
          value: k,
          label: path === "images" ? "图片" : "声音",
        });
        continue;
      }
      if (v == null || typeof v === "object") {
        visit(v, p, depth + 1);
        continue;
      }
      if (typeof v === "string" && v.startsWith("data:")) continue;
      const m = /^cards\.(\d+)/.exec(p);
      const label = m
        ? (pack.cards[+m[1]]?.name ?? "卡牌")
        : p.startsWith("skillBook")
          ? "片段库"
          : p.startsWith("campaign")
            ? "战役"
            : "卡包";
      const editable =
        !!m &&
        typeof v === "string" &&
        names.test(k) &&
        !/(?:^|\.)(zones|formulas|bookRef|components|triggers|signals|statuses|selector|args|parameters|rules|links|bindings|gear|tactics|overrides)(?:\.|$)/.test(
          path,
        ) &&
        !(
          k === "name" &&
          ("do" in x || /\.(?:stats|fields|attributes)\.\d+$/.test(path))
        );
      rows.push({ path: p, value: shown(v), label, editable });
    }
  }
  visit(pack, "");
  return rows;
}
export function compareFields(pack: CardPack, rows: Row[], old: CardPack) {
  const earlier = new Map<string, Row>();
  for (const r of catalog(old)) {
    const path = r.path.replace(/^cards\.(\d+)(?=\.)/, (_, n) => {
      const i = pack.cards.findIndex((c) => c.id === old.cards[Number(n)]?.id);
      return i < 0 ? "removed." + n : "cards." + i;
    });
    earlier.set(path, { ...r, path });
  }
  const result: Row[] = [];
  for (const r of rows) {
    const prev = earlier.get(r.path);
    earlier.delete(r.path);
    const asset = /^(images|sounds)\./.test(r.path);
    if (
      !prev ||
      prev.value !== r.value ||
      (asset && at(old, r.path) !== at(pack, r.path))
    )
      result.push({
        ...r,
        before: prev ? (asset ? "旧素材" : prev.value) : "未设置",
      });
  }
  for (const r of earlier.values())
    result.push({ ...r, before: r.value, value: "已删除", gone: true });
  return result;
}

export const kinds = {
  zones: "变量与记录",
  parts: "段落与组件",
  events: "自定义事件",
  quests: "任务",
  entities: "实体模板",
  decks: "牌堆",
  statuses: "状态",
  images: "图片",
  sounds: "声音",
};
type Kind = keyof typeof kinds;
type SymbolRef = { kind: Kind; name: string; card: number; label: string };
export function symbols(pack: CardPack) {
  const list: SymbolRef[] = [];
  const add = (kind: Kind, name: string, card = -1) => {
    if (
      !name ||
      list.some((r) => r.kind === kind && r.name === name && r.card === card)
    )
      return;
    list.push({
      kind,
      name,
      card,
      label:
        kinds[kind] +
        " · " +
        (card < 0 ? "全包" : card + 1 + " " + pack.cards[card].name) +
        " · " +
        name,
    });
  };
  for (const k of ["images", "sounds"] as const)
    Object.keys(pack[k] ?? {}).forEach((id) => add(k, id));
  pack.cards.forEach((d, i) => {
    for (const id of Object.keys(d.zones ?? {}))
      add("zones", id, d.zones?.[id].variable?.shared ? -1 : i);
    for (const id of Object.keys(d.parts ?? {})) add("parts", id, i);
    for (const q of d.scenario?.quests ?? []) add("quests", q.id, i);
    for (const k of ["entities", "decks"] as const)
      for (const e of d[k] ?? []) add(k, e.id, i);
    for (const t of d.statuses ?? []) add("statuses", t.name, i);
    for (const t of d.signals ?? []) add("events", t.name);
  });
  return list;
}
export type Plan = {
  next: CardPack;
  changes: Row[];
  manual: Set<string>;
  error?: string;
};
function validate(pack: CardPack, plan: Plan) {
  if (!plan.changes.length) {
    plan.error = "没有可应用的改动";
    return plan;
  }
  const known = new Set(checkDraft(pack).map((p) => p.at + " " + p.text));
  const problem = checkDraft(plan.next).find(
    (p) => !known.has(p.at + " " + p.text),
  );
  if (problem) plan.error = problem.at + " · " + problem.text;
  return plan;
}
export function replaceWords(
  pack: CardPack,
  rows: Row[],
  from: string,
  to: string,
) {
  const plan: Plan = { next: pack, changes: [], manual: new Set() };
  if (!from || from === to) return validate(pack, plan);
  for (const r of rows) {
    if (!r.editable) continue;
    const value = r.value
      .split(/(\{[^{}]*\})/)
      .map((s, i) => (i % 2 ? s : s.split(from).join(to)))
      .join("");
    if (value === r.value) continue;
    plan.changes.push({ ...r, before: r.value, value });
    plan.next = put(plan.next, r.path, value);
  }
  return validate(pack, plan);
}
const calls: Partial<Record<Kind, string>> = {
  zones: "note",
  entities: "entityIds|entityCount",
  decks: "deckHeld|deckCount",
  statuses: "stacks",
};
export function renameSymbol(pack: CardPack, item: SymbolRef, to: string) {
  const { kind, name, card } = item;
  const changes: Row[] = [],
    manual = new Set<string>();
  let next = pack;
  const fail = (error: string): Plan => ({
    next: pack,
    changes: [],
    manual,
    error,
  });
  if (
    !safeKey(to) ||
    to === name ||
    !name ||
    name.includes(".") ||
    Object.hasOwn(Object.prototype, name)
  )
    return fail(
      "请用 1～24 个文字、数字、短横线或下划线填写新编号，避开保留字",
    );
  if (
    symbols(pack).some(
      (x) =>
        x.kind === kind &&
        x.name === to &&
        (x.card === card || x.card < 0 || card < 0),
    )
  )
    return fail("相同作用域已有这个编号");
  const scope = (i: number) =>
    card >= 0
      ? i === card
      : kind !== "zones" || !!pack.cards[i]?.zones?.[name]?.variable?.shared;
  const write = (p: string, value: string) => {
    const before = at(next, p);
    if (typeof before !== "string" || before === value) return;
    next = put(next, p, value);
    changes.push({ path: p, label: kinds[kind], before, value });
  };
  const move = (p: string) => {
    const map = at(next, p);
    if (!map || !Object.hasOwn(map, name)) return;
    if (Object.hasOwn(map, to)) throw Error("重名 · " + p);
    next = put(
      next,
      p,
      Object.fromEntries(
        Object.entries(map).map(([k, v]) => [k === name ? to : k, v]),
      ),
    );
    changes.push({ path: p, label: "定义", before: name, value: to });
  };
  const reference = (p: string) => {
    const old = at(next, p);
    if (old === name) write(p, to);
    else if (
      typeof old === "string" &&
      p.endsWith(".source") &&
      old.split(":")[1] === name
    )
      write(p, old.slice(0, old.indexOf(":") + 1) + to);
  };
  if (
    (kind === "events" || kind === "parts") &&
    pack.cards.some((d, i) => scope(i) && d.listen?.includes(name))
  )
    return fail("旧监听要求事件与段落同名，请先解除旧监听");
  for (const g of dependencies(pack).groups)
    if (g.kind === kind && g.name === name)
      for (const r of g.links)
        if (r.use !== "定义" && scope(r.card)) reference(r.path);
  pack.cards.forEach((d, i) => {
    if (!scope(i)) return;
    const base = "cards." + i;
    fields(d, base, {
      inactive: true,
      ref(k, n, _use, p) {
        if (k === kind && n === name) reference(p);
      },
      expression(value, p, text) {
        expressionRefs(
          value,
          text,
          p,
          d.formulas ?? {},
          (k, n, _use, path) => {
            if (k !== kind || n !== name || !calls[kind]) return;
            const old = at(next, path);
            if (typeof old !== "string") return;
            const token = new RegExp(
              '(["\x27])[^"\x27]*?\\1|(?:^|[^\\p{L}\\p{N}_])((?:' +
                calls[kind] +
                ')\\s*\\(\\s*)(["\x27])' +
                name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
                "\\3(?=\\s*[,\\)])",
              "gu",
            );
            const change = (s: string) =>
              s.replace(token, (found, quoted) =>
                quoted
                  ? found
                  : found.slice(0, -name.length - 1) + to + found.slice(-1),
              );
            const updated = text
              ? old.replace(/\{[^{}]*\}/g, change)
              : change(old);
            if (updated === old && old.includes(name)) manual.add(path);
            write(path, updated);
          },
          (path, k) => {
            if (k === kind) manual.add(path);
          },
        );
      },
      block(b, path) {
        if (kind === "parts" && b.do === "invoke" && b.name === name)
          reference(path + ".name");
      },
    });
    if (kind === "quests")
      d.panel?.items?.forEach((item, j) => {
        if (item.source === "quest:" + name || item.source === "goal:" + name)
          reference(base + ".panel.items." + j + ".source");
      });
    if (kind === "quests")
      d.scenario?.quests?.forEach((q, j) => {
        if (q.id === name) reference(base + ".scenario.quests." + j + ".id");
        if (q.after === name)
          reference(base + ".scenario.quests." + j + ".after");
      });
    if (kind === "entities" || kind === "decks" || kind === "statuses")
      d[kind]?.forEach((_, j) =>
        reference(
          base + "." + kind + "." + j + (kind === "statuses" ? ".name" : ".id"),
        ),
      );
    if (kind === "events") {
      d.signals?.forEach((_, j) => reference(base + ".signals." + j + ".name"));
      d.triggers?.forEach((_, j) =>
        reference(base + ".triggers." + j + ".event"),
      );
    }
    if (kind === "parts")
      d.triggers?.forEach((_, j) =>
        reference(base + ".triggers." + j + ".part"),
      );
    if (kind === "zones" || kind === "parts") move(base + "." + kind);
    if (kind === "parts") move(base + ".components");
  });
  if (kind === "images") {
    for (const r of catalog(pack))
      if (
        /\.(?:image|art|avatar|portrait|backdrop|bust|back|cover|figure)$|\.design\.icon$|^design\.icon$/.test(
          r.path,
        ) &&
        r.value === name
      )
        reference(r.path);
  }
  if (kind === "images" || kind === "sounds") move(kind);
  pack.campaign?.chapters?.forEach((chapter, j) => {
    if (!pack.cards.some((d, i) => d.id === chapter.scenario && scope(i)))
      return;
    chapter.exits.forEach((e, k) => {
      if (
        (kind === "zones" && e.when === "choice") ||
        (kind === "quests" && ["quest", "failed"].includes(e.when)) ||
        (kind === "entities" && e.when === "entity")
      )
        reference("campaign.chapters." + j + ".exits." + k + ".key");
    });
  });
  if (
    (kind === "zones" && pack.campaign?.choices?.includes(name)) ||
    (kind === "statuses" && pack.campaign?.statuses?.includes(name))
  )
    return fail("请先解除战役的跨章继承，避免拆散同名绑定");
  if (
    pack.skillBook &&
    JSON.stringify(pack.skillBook).includes(JSON.stringify(name))
  )
    manual.add("片段库中的独立副本");
  return validate(pack, { next, changes, manual });
}
