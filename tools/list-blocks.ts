// node tools/list-blocks.ts
// Prints the appendix of docs/mod-development.md from the code.
import { BLOCKS } from "../packages/rules/src/mods/blocks.ts";
import { FUNCS, PROPS, VALUES } from "../packages/rules/src/mods/library.ts";

const out: string[] = [];
const cell = (text: string) => text.replaceAll("|", "\\|");
const group = <T>(list: [string, T][], by: (v: T) => string) => {
  const found = new Map<string, [string, T][]>();
  for (const item of list) {
    const key = by(item[1]);
    found.set(key, [...(found.get(key) ?? []), item]);
  }
  return found;
};

out.push(
  `### 积木（${Object.keys(BLOCKS).length} 块）`,
  "",
  "带 `?` 的空可以不填。每块积木都能加 `when`（条件不满足就跳过）。",
);
for (const [name, list] of group(Object.entries(BLOCKS), (b) => b.group)) {
  out.push("", `**${name}**`, "", "| 积木 | 意思 | 要填的空 | 层 |");
  out.push("|---|---|---|---|");
  for (const [id, b] of list) {
    const fields = Object.entries(b.fields).map(
      ([key, f]) => `\`${key}${f.optional ? "?" : ""}\` ${f.label}`,
    );
    out.push(
      `| \`${id}\` | ${cell(b.label)} | ${cell(fields.join("；")) || "无"} | ${b.layer} |`,
    );
  }
}
const values = Object.entries(VALUES);
out.push("", `### 式子里的现成数值（${values.length} 个）`, "");
out.push(`${values.map(([id, v]) => `\`${id}\` ${v.label}`).join("、")}。`);
const props = Object.entries(PROPS);
out.push("", `### 式子里的属性（${props.length} 个）`, "");
out.push("写法是「对象.属性」，如 `me.cash`。", "");
for (const [of, list] of group(props, (v) => v.of))
  out.push(
    `- **${of}**：${list.map(([id, v]) => `\`.${id}\` ${v.label}`).join("、")}`,
  );
const funcs = Object.values(FUNCS);
out.push("", `### 式子里的函数（${funcs.length} 个）`, "");
out.push("| 写法 | 意思 |", "|---|---|");
for (const v of funcs) out.push(`| \`${cell(v.use)}\` | ${cell(v.label)} |`);
console.log(out.join("\n"));
