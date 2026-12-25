/** Cards of one kind as rows and columns, for the table view and CSV files. */
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import {
  LIMITS,
  type CardPack,
} from "../../../../packages/rules/src/mods/pack.ts";
import { adopt, at, newCard, put, type Kind } from "./model.ts";

export type Column = {
  key: string;
  name: string;
  /** What it is called in files that were written by hand. */
  also?: string[];
  type: "text" | "long" | "num" | "pick" | "flag";
  options?: [value: string | number, name: string][];
  min?: number;
  max?: number;
  /** Letters in a text. */
  most?: number;
};
export type Row = { path: string; card: number; id: string };
const text = (key: string, name: string, most: number, also?: string[]) =>
  ({ key, name, type: most > 40 ? "long" : "text", most, also }) as Column;
const num = (key: string, name: string, min: number, max: number) =>
  ({ key, name, type: "num", min, max }) as Column;
const COLORS: Column["options"] = [
  ["red", "红"],
  ["yellow", "黄"],
  ["blue", "蓝"],
  ["wild", "彩色"],
];
export const TABLES: Partial<
  Record<Kind, { list: string; columns: Column[] }>
> = {
  role: {
    list: "roles",
    columns: [
      text("name", "牌名", 24, ["名字", "名称"]),
      text("strategyText", "策略文字", 600, ["策略"]),
      text("tacticText", "计谋文字", 600, ["计谋"]),
    ],
  },
  facility: {
    list: "facilities",
    columns: [
      text("name", "牌名", 24, ["名字", "名称"]),
      { key: "color", name: "颜色", type: "pick", options: COLORS },
      num("cost.rock", RESOURCE_NAMES.rock, 0, 99),
      num("cost.ore", RESOURCE_NAMES.ore, 0, 99),
      num("cost.iron", RESOURCE_NAMES.iron, 0, 99),
      num("cost.prime", RESOURCE_NAMES.prime, 0, 99),
      num("cashCost", "金券造价", 0, 99),
      num("points", "分数", -5, 20),
      num("copies", "张数", 1, 8),
      { key: "unique", name: "每城一张", type: "flag" },
      text("text", "牌面文字", 600, ["文字", "效果"]),
    ],
  },
  pattern: {
    list: "patterns",
    columns: [
      text("name", "牌名", 24, ["名字", "名称"]),
      {
        key: "level",
        name: "等级",
        type: "pick",
        options: [
          [1, "一级"],
          [2, "二级"],
        ],
      },
      num("score", "宣告得分", 0, 30),
      text("description", "牌面文字", 600, ["文字", "效果"]),
    ],
  },
  company: {
    list: "company",
    columns: [
      text("name", "名字", 24, ["牌名", "名称"]),
      text("text", "各级说明", 600, ["文字"]),
    ],
  },
  entrepreneur: {
    list: "expert",
    columns: [
      text("name", "名字", 24, ["牌名", "名称"]),
      ...[0, 1, 2, 3].flatMap((i) => [
        text(`dilemmas.${i}.a`, `第 ${i * 2 + 1} 回合 A`, 600),
        text(`dilemmas.${i}.b`, `第 ${i * 2 + 1} 回合 B`, 600),
      ]),
    ],
  },
};
export function rowsOf(pack: CardPack, kind: Kind): Row[] {
  const table = TABLES[kind];
  if (!table) return [];
  return pack.cards.flatMap((c, card) => {
    if (c.kind !== kind) return [];
    const list = at(c, table.list);
    return Array.isArray(list)
      ? list.map((v: any, i) => ({
          card,
          path: `cards.${card}.${table.list}.${i}`,
          id: v.id,
        }))
      : [{ card, path: `cards.${card}.${table.list}`, id: list.id }];
  });
}
/** What stands in a cell, in words. */
export function show(column: Column, v: unknown): string {
  if (column.type === "pick")
    return column.options!.find(([id]) => id === v)?.[1] ?? "";
  if (column.type === "flag") return v ? "是" : "";
  if (v === undefined || v === null) return column.type === "num" ? "0" : "";
  return String(v);
}
/** A cell from words; `undefined` when they make no sense there. */
export function understand(column: Column, words: string) {
  const v = words.replace(/\r/g, "").trim();
  switch (column.type) {
    case "num": {
      const n = v === "" ? 0 : Number(v);
      return Number.isInteger(n) && n >= column.min! && n <= column.max!
        ? n
        : undefined;
    }
    case "pick": {
      const plain = v.replace(/色$/, "");
      return column.options!.find(
        ([id, name]) =>
          String(id) === v ||
          name === v ||
          name.replace(/[色级]$/, "") === plain,
      )?.[0];
    }
    case "flag":
      return /^(是|1|true|yes|y|√|✓)$/i.test(v)
        ? true
        : /^(否|0|false|no|n|)$/i.test(v)
          ? false
          : undefined;
    default:
      return v.length <= column.most! ? v : undefined;
  }
}
/** One cell changed; the card is called what its only entry is called. */
export function setCell(
  pack: CardPack,
  row: Row,
  column: Column,
  value: unknown,
): CardPack {
  const empty =
    (column.type === "flag" && !value) ||
    (column.key.startsWith("cost.") && value === 0) ||
    (column.key === "text" &&
      value === "" &&
      row.path.includes(".facilities."));
  let next = put(pack, `${row.path}.${column.key}`, empty ? undefined : value);
  if (column.key === "name") {
    const def = next.cards[row.card];
    const before = pack.cards[row.card].name;
    const old = at(pack, `${row.path}.name`);
    if (
      before === old ||
      rowsOf({ ...pack, cards: [def] }, def.kind).length === 1
    )
      next = put(next, `cards.${row.card}.name`, value);
  }
  return next;
}
export type Filled = {
  pack: CardPack;
  changed: number;
  added: number;
  /** What could not be used, in words. */
  skipped: string[];
};
/** Writes a block of cells, adding cards where the rows run out. */
export function fill(
  pack: CardPack,
  kind: Kind,
  firstRow: number,
  columns: readonly (Column | undefined)[],
  cells: readonly (readonly string[])[],
): Filled {
  let next = pack;
  const out = { changed: 0, added: 0, skipped: [] as string[] };
  cells.forEach((line, i) => {
    if (line.every((v) => !v.trim())) return;
    let row = rowsOf(next, kind)[firstRow + i];
    if (!row) {
      if (next.cards.length >= LIMITS.cards) {
        out.skipped.push(`第 ${i + 1} 行：一个卡包最多 ${LIMITS.cards} 项`);
        return;
      }
      next = {
        ...next,
        cards: [...next.cards, adopt(next, newCard(next, kind))],
      };
      out.added++;
      row = rowsOf(next, kind).at(-1)!;
    }
    line.forEach((words, n) => {
      const column = columns[n];
      if (!column) return;
      const value = understand(column, words);
      if (value === undefined)
        return out.skipped.push(
          `第 ${i + 1} 行「${column.name}」写的「${words.trim().slice(0, 12)}」看不懂`,
        );
      if (
        show(column, at(next, `${row.path}.${column.key}`)) ===
        show(column, value)
      )
        return;
      next = setCell(next, row, column, value);
      out.changed++;
    });
  });
  return { pack: next, ...out };
}

/** Cells of a CSV file, or of what a spreadsheet puts on the clipboard. */
export function parseCells(source: string): string[][] {
  const file = source.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  const first = file.slice(0, file.indexOf("\n") + 1 || undefined);
  const mark = first.includes("\t")
    ? "\t"
    : first.includes(",") || !first.includes(";")
      ? ","
      : ";";
  const rows: string[][] = [[]];
  let [cell, quoted] = ["", false];
  for (let i = 0; i < file.length; i++) {
    const c = file[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (file[i + 1] === '"') ((cell += c), i++);
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === mark || c === "\n") {
      rows.at(-1)!.push(cell);
      cell = "";
      if (c === "\n") rows.push([]);
    } else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter((r) => r.length > 1 || r[0].trim());
}
const quote = (v: string, mark: string) =>
  /["\n\r]/.test(v) || v.includes(mark) ? `"${v.replaceAll('"', '""')}"` : v;
export function writeCells(pack: CardPack, kind: Kind, mark = ","): string {
  const { columns } = TABLES[kind]!;
  return [
    ["编号", ...columns.map((c) => c.name)],
    ...rowsOf(pack, kind).map((r) => [
      r.id,
      ...columns.map((c) => show(c, at(pack, `${r.path}.${c.key}`))),
    ]),
  ]
    .map((line) => line.map((v) => quote(v, mark)).join(mark))
    .join("\r\n");
}
/** Rows of a file go to the cards they name; unknown ones become new cards. */
export function readTable(pack: CardPack, kind: Kind, source: string): Filled {
  const [head, ...lines] = parseCells(source);
  const { columns } = TABLES[kind]!;
  const found = (head ?? []).map((v) =>
    columns.find((c) => c.name === v.trim() || c.also?.includes(v.trim())),
  );
  if (!found.some(Boolean))
    throw new Error(
      `第一行要写列名，例如：${columns
        .slice(0, 4)
        .map((c) => c.name)
        .join("、")}`,
    );
  const key = head.findIndex((v) => v.trim() === "编号");
  const name = found.findIndex((c) => c?.key === "name");
  const out: Filled = {
    pack,
    changed: 0,
    added: 0,
    skipped: head.flatMap((v, i) =>
      found[i] || i === key || !v.trim() ? [] : [`没有「${v.trim()}」这一列`],
    ),
  };
  lines.forEach((line, i) => {
    const rows = rowsOf(out.pack, kind);
    const same = rows.findIndex((r) =>
      key >= 0 && line[key]?.trim()
        ? r.id === line[key].trim()
        : name >= 0 && at(out.pack, `${r.path}.name`) === line[name]?.trim(),
    );
    const step = fill(out.pack, kind, same < 0 ? rows.length : same, found, [
      line,
    ]);
    out.pack = step.pack;
    out.changed += step.changed;
    out.added += step.added;
    out.skipped.push(
      ...step.skipped.map((v) => v.replace(/^第 1 行/, `第 ${i + 2} 行`)),
    );
  });
  return out;
}
/** Several rows gone at once, and cards that were nothing else. */
export function removeRows(pack: CardPack, kind: Kind, ids: Set<string>) {
  const { list } = TABLES[kind]!;
  return {
    ...pack,
    cards: pack.cards.flatMap((c): ModuleDef[] => {
      if (c.kind !== kind) return [c];
      const items = at(c, list);
      if (!Array.isArray(items)) return ids.has(items.id) ? [] : [c];
      const left = items.filter((v: { id: string }) => !ids.has(v.id));
      return !left.length
        ? []
        : left.length === items.length
          ? [c]
          : [put(c, list, left)];
    }),
  };
}
