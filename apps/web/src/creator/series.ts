/** Editing metadata only. Each level is an ordinary, independently playable module. */
import { BLOCKS } from "../../../../packages/rules/src/mods/blocks.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import {
  RESOURCE_NAMES,
  RESOURCES,
} from "../../../../packages/rules/src/data.ts";
import {
  LIMITS,
  type CardPack,
} from "../../../../packages/rules/src/mods/pack.ts";
import {
  isRecord,
  checkDraft,
} from "../../../../packages/rules/src/mods/draft.ts";
import { at, put, idsOf, freeId, type Kind } from "./model.ts";
import { TABLES, parseCells } from "./table.ts";
import { fields } from "./source-fields.ts";
import { dependencies } from "./dependencies.ts";
import { followWords } from "./follow-words.ts";

export type Level = {
  id: string;
  level: number;
  custom: Record<string, string>;
  previous?: ModuleDef;
};
export type Series = {
  id: string;
  version: number;
  kind: Kind;
  steps: Record<string, string>;
  members: Level[];
};
export type Growth = {
  key: string;
  title: string;
  start: number;
  min: number;
  max: number;
};
const valid = /^[a-z][a-z0-9-]{0,31}$/;
const plain = (v: unknown) =>
  isRecord(v) && Object.values(v).every((x) => typeof x === "string");
export const MAX_LEVEL = 20;
export function seriesOf(pack: CardPack): Series[] {
  if (pack.series === undefined) return [];
  if (!Array.isArray(pack.series))
    throw Error("系列记录格式不正确，请恢复草稿版本");
  const registered = new Set<string>();
  for (const s of pack.series) {
    if (
      !s ||
      typeof s.id !== "string" ||
      !Number.isSafeInteger(s.version) ||
      !Array.isArray(s.members) ||
      !plain(s.steps) ||
      !Object.hasOwn(TABLES, s.kind)
    )
      throw Error("系列来源格式有误");
    const levels = new Set<number>();
    for (const row of s.members) {
      if (
        !row ||
        typeof row.id !== "string" ||
        !plain(row.custom) ||
        !Number.isInteger(row.level) ||
        row.level < 2 ||
        row.level > MAX_LEVEL ||
        levels.has(row.level) ||
        row.previous?.id !== row.id ||
        row.previous.kind !== s.kind
      )
        throw Error("系列等级记录有误");
      levels.add(row.level);
    }
    for (const row of [s, ...s.members]) {
      if (registered.has(row.id)) throw Error("卡牌同时属于多个系列");
      registered.add(row.id);
    }
  }
  return pack.series;
}
export function rootOf(c: ModuleDef) {
  const list = TABLES[c.kind]?.list;
  if (!list) return "";
  const cards = at(c, list);
  return list + (Array.isArray(cards) ? ".0" : "");
}
export function eligible(c: ModuleDef) {
  const root = rootOf(c);
  return (
    !!root &&
    !c.replaces &&
    !!at(c, root)?.id &&
    (c.roles?.length ?? 0) +
      (c.facilities?.length ?? 0) +
      (c.patterns?.length ?? 0) +
      Number(!!c.company) +
      Number(!!c.expert) ===
      1
  );
}
export function growth(c: ModuleDef) {
  const row = rootOf(c),
    columns: Growth[] = [];
  const add = (key: string, title: string, min = 0, max = 999) => {
    const n = at(c, key);
    if (Number.isSafeInteger(n))
      columns.push({ key, title, start: n, min, max });
  };
  for (const f of TABLES[c.kind]!.columns)
    if (f.type === "num") {
      const key = row + "." + f.key;
      if (
        (f.key.startsWith("cost.") || f.key === "cashCost") &&
        at(c, key) === undefined
      )
        columns.push({
          key,
          title: f.key === "cashCost" ? f.name : f.name + "造价",
          start: 0,
          min: 0,
          max: 99,
        });
      else add(key, f.name, f.min, f.max);
    }
  fields(c, "", {
    ref: () => {},
    expression: () => {},
    block: (b, path) => {
      const def = BLOCKS[b.do];
      if (!def) return;
      for (const [key, f] of Object.entries(def.fields)) {
        const label = def.label + " · ";
        if (f.type === "num") add(path + "." + key, label + f.label);
        if (f.type === "res")
          for (const res of RESOURCES)
            add(path + "." + key + "." + res, label + RESOURCE_NAMES[res]);
      }
    },
  });
  return columns;
}
export function extend(pack: CardPack, s: Series, count: number): Series {
  const members = s.members.filter((r) => r.previous || r.level <= count);
  const used = idsOf(pack);
  for (const row of members) used.add(row.id);
  for (let level = 2; level <= Math.min(count, MAX_LEVEL); level++) {
    if (members.some((r) => r.level === level)) continue;
    const id = freeId(s.id.slice(0, 22) + "-lv" + level, used);
    used.add(id);
    members.push({ id, level, custom: {} });
  }
  return { ...s, members: members.sort((a, b) => a.level - b.level) };
}
export function startSeries(pack: CardPack, c: ModuleDef) {
  const steps: Record<string, string> = {};
  const fields = growth(c);
  for (const f of fields) {
    if (f.key.endsWith(".cashCost")) steps[f.key] = "2";
    if (f.key.endsWith(".points")) steps[f.key] = "1";
  }
  const first = fields.find(
    (f) => f.title.startsWith("获得") && f.key.includes(".res."),
  );
  if (first) steps[first.key] = "1";
  return extend(
    pack,
    { id: c.id, version: 0, steps, kind: c.kind, members: [] },
    5,
  );
}
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
/** Compare against the generated value, not the edited version. Arrays with a changed shape stay local. */
function merge(
  old: unknown,
  local: unknown,
  next: unknown,
  kept: string[],
  path = "",
): unknown {
  if (same(old, local) || same(next, local)) return next;
  if (
    Array.isArray(old) &&
    Array.isArray(local) &&
    Array.isArray(next) &&
    old.length === local.length &&
    next.length === old.length &&
    old.every((b, i) => b?.do === local[i]?.do && b?.do === next[i]?.do)
  ) {
    return old.map((b, i) => merge(b, local[i], next[i], kept, path + "." + i));
  }
  if (isRecord(old) && isRecord(local) && isRecord(next)) {
    const keys = new Set([
      ...Object.keys(old),
      ...Object.keys(local),
      ...Object.keys(next),
    ]);
    return Object.fromEntries(
      [...keys].flatMap((key) => {
        const get = (v: Record<string, unknown>) =>
          Object.hasOwn(v, key) ? v[key] : undefined;
        const value = merge(
          get(old),
          get(local),
          get(next),
          kept,
          path ? path + "." + key : key,
        );
        return value === undefined ? [] : [[key, value]];
      }),
    );
  }
  kept.push(path);
  return local;
}
export function valueFor(
  source: ModuleDef,
  row: Level,
  s: Series,
  key: string,
  fields: Growth[],
) {
  if (Object.hasOwn(row.custom, key)) return row.custom[key];
  if (key === "name")
    return at(source, rootOf(source)).name + " · " + row.level + "级";
  if (key === "badge") return "L" + row.level;
  const f = fields.find((v) => v.key === key)!;
  return String(f.start + (row.level - 1) * Number(s.steps[key] || 0));
}
const safeCell = (x: string) =>
  /^\s*[=+@-]/.test(x) && !/^[-+]?\d+$/.test(x) ? "'" + x : x;
const unescape = (x: string) => x.replace(/^'(?=\s*[=+@-])/, "");
const header = (fields: Growth[]) => [
  "等级",
  "编号",
  "牌名",
  "角标",
  ...fields.map((f) => f.title + " · " + f.key),
];
export function toCSV(s: Series, source: ModuleDef, fields: Growth[]) {
  return [
    header(fields),
    ...s.members.map((row) => [
      String(row.level),
      row.id,
      ...["name", "badge", ...fields.map((v) => v.key)].map((k) =>
        valueFor(source, row, s, k, fields),
      ),
    ]),
  ]
    .map((line) =>
      line.map((x) => '"' + safeCell(x).replaceAll('"', '""') + '"').join(","),
    )
    .join("\r\n");
}
export function fromCSV(
  s: Series,
  source: ModuleDef,
  fields: Growth[],
  csv: string,
): Series {
  const [head, ...lines] = parseCells(csv);
  if (!same(head, header(fields)) || !lines.length)
    throw Error("请使用当前系列导出的成长表，列名和顺序须相同");
  const members = s.members.slice();
  const seen = new Set<number>();
  for (const line of lines) {
    const n = Number(line[0]),
      i = members.findIndex((v) => v.level === n);
    if (i < 0 || seen.has(n) || line.length !== head.length)
      throw Error("成长表有重复或未知等级，或列数不符");
    seen.add(n);
    const row = members[i];
    if (row.previous && row.id !== line[1])
      throw Error("已生成的卡不能修改编号");
    const custom = { ...row.custom };
    ["name", "badge", ...fields.map((v) => v.key)].forEach((k, j) => {
      const value = unescape(line[j + 2]);
      if (!value) delete custom[k];
      else if (value !== valueFor(source, row, s, k, fields)) custom[k] = value;
    });
    members[i] = { ...row, custom, id: line[1] };
  }
  return { ...s, members };
}
export function unlink(pack: CardPack, id: string, member?: string) {
  const all = seriesOf(pack).flatMap((s) => {
    if (s.id !== id) return [s];
    if (!member) return [];
    const members = s.members.filter((v) => v.id !== member);
    return members.length ? [{ ...s, members }] : [];
  });
  const { series: _, ...plain } = pack;
  return all.length ? { ...plain, series: all } : plain;
}

export function previewSeries(
  pack: CardPack,
  s: Series,
  source: ModuleDef,
  columns: Growth[],
) {
  const all = seriesOf(pack),
    cards = pack.cards.slice(),
    taken = idsOf(pack),
    kept: string[] = [];
  const row = rootOf(source),
    original = at(source, row),
    members: Level[] = [];
  if (
    !eligible(source) ||
    s.id !== source.id ||
    s.kind !== source.kind ||
    !s.members.length
  )
    throw Error("请先选择一张独立基础卡和等级");
  if (s.members.length >= MAX_LEVEL) throw Error("系列超出等级限制");
  const names = new Set<string>([original.name]);
  const checked = new Set<string>();
  for (const f of columns)
    if (!/^-?\d+$/.test(s.steps[f.key] || "0"))
      throw Error(f.title + " 的增量请填整数");
  for (const k of [
    ...Object.keys(s.steps),
    ...s.members.flatMap((m) => Object.keys(m.custom)),
  ])
    if (!["name", "badge"].includes(k) && !columns.some((f) => f.key === k))
      throw Error("基础卡字段已变化，请先解除旧关联并重新生成 · " + k);
  let added = 0;
  for (const level of s.members) {
    const id = level.id;
    const index = cards.findIndex((c) => c.id === id);
    const issue = (reason: string) =>
      Error("第 " + level.level + " 级 · " + reason);
    if (!valid.test(id) || checked.has(id))
      throw issue("编号请用小写字母开头，至多 32 位，不能重复");
    if (level.previous) {
      if (
        index < 0 ||
        cards[index].kind !== source.kind ||
        at(cards[index], row)?.id !== id
      )
        throw issue("关联牌已移除或更换，请先解除这一项");
    } else if (
      taken.has(id) ||
      all.some((v) => v.members.some((m) => m.id === id))
    )
      throw issue("编号已占用");
    taken.add(id);
    checked.add(id);
    const get = (k: string) => valueFor(source, level, s, k, columns);
    const name = get("name").trim(),
      badge = get("badge").trim();
    if (!name || name.length > 24 || names.has(name) || badge.length > 3)
      throw issue("名称须唯一且不超过 24 字，角标最多 3 字");
    names.add(name);
    let fresh: ModuleDef = JSON.parse(
      JSON.stringify(source, (key, v) => (key === "bookRef" ? undefined : v)),
    );
    fields(fresh, "", {
      ref: () => {},
      modify: true,
      inactive: true,
      expression: (v) =>
        v.replace(/\bcard\(\s*(['"])([a-z][a-z0-9-]*)\1\s*\)/g, (x, _, old) =>
          old === original.id ? "card('" + id + "')" : x,
        ),
    });
    for (const command of fresh.commands ?? [])
      if (command.card === original.id) command.card = id;
    fresh.id = id;
    fresh.name = name;
    const primary = at(fresh, row);
    primary.id = id;
    primary.name = name;
    if (fresh.expert?.attached)
      fresh.expert.attached = fresh.expert.attached.map((v) =>
        v === original.id ? id : v,
      );
    for (const plan of fresh.expert?.plans ?? [])
      if (plan.card === original.id) plan.card = id;
    if (primary.details)
      primary.details = primary.details.map((k: string) =>
        k === original.id ? id : k,
      );
    fresh = put(fresh, row + ".face.badge", badge || undefined);
    const template = fresh;
    for (const f of columns) {
      const text = get(f.key),
        n = Number(text);
      if (
        !/^-?\d+$/.test(text) ||
        !Number.isSafeInteger(n) ||
        n < f.min ||
        n > f.max
      )
        throw issue(f.title + " 需要 " + f.min + "～" + f.max + " 的整数");
      if (n !== f.start)
        fresh = put(
          fresh,
          f.key,
          n === 0 && f.key.includes(".cost.") ? undefined : n,
        );
    }
    fresh = followWords(template, fresh);
    members.push({ ...level, previous: fresh });
    if (index < 0) {
      cards.push(fresh);
      added++;
    } else
      cards[index] = merge(
        level.previous,
        cards[index],
        fresh,
        kept,
        "第 " + level.level + " 级",
      ) as ModuleDef;
  }
  const next = {
    ...pack,
    cards,
    series: [
      ...all.filter((v) => v.id !== s.id),
      { ...s, version: s.version + 1, members },
    ],
  };
  if (cards.length > LIMITS.cards)
    throw Error("生成后超过 " + LIMITS.cards + " 张卡包上限");
  if (JSON.stringify(next.series).length > 1500000)
    throw Error("系列记录过大，请减少等级或解除不需要的关联");
  if (original.image && !Object.hasOwn(pack.images, original.image))
    throw Error("基础卡插图已失效，请重新选择");
  const oldProblems = new Set(checkDraft(pack).map((p) => p.at + " " + p.text));
  const err = checkDraft(next).find(
    (p) => !oldProblems.has(p.at + " " + p.text),
  );
  if (err) throw Error(err.at + " · " + err.text);
  const affected = new Set(members.map((m) => m.id));
  const notices = [
    ...new Set(
      dependencies(next)
        .notes.filter((note) => {
          const index = /^cards\.(\d+)\./.exec(note.path)?.[1];
          return (
            note.warning &&
            index !== undefined &&
            affected.has(cards[Number(index)]?.id)
          );
        })
        .map((note) => note.why),
    ),
  ];
  return {
    notices,
    pack: next,
    added,
    kept,
    summary:
      (original.image ? "" : "基础卡尚无插图，请在发布前补齐。") +
      "新增 " +
      added +
      " 项，现有 " +
      (members.length - added) +
      " 项参与同步，保留 " +
      kept.length +
      " 处手改。",
  };
}
