import { useState } from "react";
import type { ZoneDef } from "../../../../packages/rules/src/mods/library.ts";
import type { Variable } from "../../../../packages/rules/src/mods/variables.ts";
import {
  safeKey,
  typeLabels,
  type Advanced,
  type Column,
  type Item,
  type Scalar,
} from "../../../../packages/rules/src/mods/variable-data.ts";
import { Row, Text, Stepper, Tick } from "./fields.tsx";

const weapon: Column[] = [
  { name: "名称", kind: "text" },
  { name: "攻击", kind: "int" },
  { name: "耐久", kind: "int" },
];
const defaults: Record<Advanced["type"], { schema: Advanced; start: unknown }> =
  {
    text: { schema: { type: "text", limit: 80 }, start: "" },
    enum: {
      schema: { type: "enum", options: ["待命", "行动", "休整"] },
      start: "待命",
    },
    list: { schema: { type: "list", limit: 8, item: "text" }, start: [] },
    dict: { schema: { type: "dict", limit: 8, item: "int" }, start: {} },
    object: {
      schema: { type: "object", fields: weapon },
      start: { 名称: "短刀", 攻击: 2, 耐久: 5 },
    },
    entity: { schema: { type: "entity" }, start: "" },
    site: { schema: { type: "site" }, start: "" },
    timer: { schema: { type: "timer", max: 10 }, start: 0 },
  };
export function advancedZone(type: Advanced["type"]): ZoneDef {
  const { schema, start } = defaults[type];
  return { variable: { ...schema, scope: "player", life: "game" }, start };
}
export function AddAdvanced({
  add,
  disabled,
}: {
  add: (zone: ZoneDef) => void;
  disabled: boolean;
}) {
  const [type, select] = useState<Advanced["type"]>("text");
  return (
    <>
      <select
        aria-label="高级变量类型"
        value={type}
        onChange={(e) => select(e.target.value as Advanced["type"])}
      >
        {(Object.keys(defaults) as Advanced["type"][]).map((k) => (
          <option key={k} value={k}>
            {typeLabels[k]}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={disabled}
        onClick={() => add(advancedZone(type))}
      >
        添加{typeLabels[type]}
      </button>
    </>
  );
}
const baseValue = (item: Item): unknown =>
  typeof item === "object"
    ? Object.fromEntries(item.fields.map((f) => [f.name, baseValue(f.kind)]))
    : item === "int"
      ? 0
      : item === "bool"
        ? false
        : "";
const kinds = (["int", "bool", "text"] as const).map((k) => (
  <option key={k} value={k}>
    {typeLabels[k]}
  </option>
));
function ValueInput({
  label,
  item,
  value,
  change,
}: {
  label: string;
  item: Item;
  value: unknown;
  change: (next: unknown) => void;
}) {
  if (item === "int")
    return (
      <Stepper
        label={label}
        value={Number(value)}
        min={Number.MIN_SAFE_INTEGER}
        max={Number.MAX_SAFE_INTEGER}
        onChange={change}
      />
    );
  if (item === "bool")
    return <Tick label={label} value={!!value} onChange={change} />;
  if (item === "text")
    return (
      <Text
        label={label}
        value={String(value ?? "")}
        max={160}
        onChange={change}
      />
    );
  const row = value as Record<string, unknown>;
  return (
    <>
      {item.fields.map((f) => (
        <Row key={f.name} label={f.name}>
          <ValueInput
            label={label + " · " + f.name}
            item={f.kind}
            value={row?.[f.name]}
            change={(x) => change({ ...row, [f.name]: x })}
          />
        </Row>
      ))}
    </>
  );
}
/** The field name is also a storage key. Commit only valid names to avoid dropping values. */
function Rename({
  name,
  taken,
  save,
}: {
  name: string;
  taken: (s: string) => boolean;
  save: (s: string) => void;
}) {
  const [text, edit] = useState(name);
  const invalid = !safeKey(text) || taken(text);
  return (
    <>
      <input
        aria-label={"字段名 " + name}
        value={text}
        maxLength={24}
        onChange={(e) => edit(e.target.value)}
        onBlur={() => {
          if (!invalid && text !== name) save(text);
          else edit(name);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
      {invalid && (
        <small className="mk-bad">
          请用不重复的文字、数字、短横线或下划线，避开保留字。
        </small>
      )}
    </>
  );
}
function Columns({
  fields,
  change,
}: {
  fields: Column[];
  change: (next: Column[], source: (number | undefined)[]) => void;
}) {
  const indices = fields.map((_, i) => i);
  return (
    <div className="wide">
      <small>
        对象字段 · 更名保留初值，类型改变会重置这一列。已写好的公式请同步修改。
      </small>
      {fields.map((f, i) => {
        const patch = (delta: Partial<Column>) =>
          change(
            fields.map((g, j) => (i === j ? { ...g, ...delta } : g)),
            indices,
          );
        return (
          <div key={i + "-" + f.name} className="mk-goto">
            <Rename
              name={f.name}
              taken={(s) => fields.some((g, j) => i !== j && s === g.name)}
              save={(name) => patch({ name })}
            />
            <select
              aria-label={f.name + " 类型"}
              value={f.kind}
              onChange={(e) => patch({ kind: e.target.value as Scalar })}
            >
              {kinds}
            </select>
            <button
              type="button"
              disabled={fields.length <= 1}
              aria-label={"删除字段 " + f.name}
              onClick={() =>
                change(
                  fields.filter((_, j) => i !== j),
                  indices.filter((j) => i !== j),
                )
              }
            >
              移除字段
            </button>
          </div>
        );
      })}
      <button
        type="button"
        disabled={fields.length >= 12}
        onClick={() => {
          let n = 1;
          while (fields.some((f) => f.name === "字段" + n)) n++;
          change(
            [...fields, { name: "字段" + n, kind: "int" }],
            [...indices, undefined],
          );
        }}
      >
        ＋ 字段
      </button>
    </div>
  );
}
type Props = {
  v: Variable & Advanced;
  start: unknown;
  update: (changes: Partial<ZoneDef>) => void;
};
export function VariableData({ v, start, update }: Props) {
  const [key, enter] = useState("");
  const change = (value: unknown) => update({ start: value });
  if (v.type === "entity" || v.type === "site")
    return (
      <small className="wide">
        初值为空，开局后再写入
        {v.type === "site"
          ? "本局资源点或航道编号，例如 first(nodes)"
          : "本卡在场的实例编号，例如 first(entityIds('护卫'))，不能跨卡共享"}
        。编号失效时读作空文本，清空用 <code>''</code>。
      </small>
    );
  if (v.type === "timer")
    return (
      <>
        <Row label="回合上限">
          <Stepper
            label="回合上限"
            min={1}
            max={999}
            value={v.max}
            onChange={(max) => update({ variable: { ...v, max } })}
          />
        </Row>
        <Row label="初始回合">
          <Stepper
            label="初始回合"
            value={Number(start)}
            max={v.max}
            onChange={change}
          />
        </Row>
        <small className="wide">
          当前回合算第 1 回合，每个新回合减 1，减至 0
          停止。设值或恢复初值后从当回合重新计时。
        </small>
      </>
    );
  if (v.type === "text")
    return (
      <>
        <Row label="字数上限">
          <Stepper
            label="字数上限"
            min={1}
            max={160}
            value={v.limit}
            onChange={(limit) => update({ variable: { ...v, limit } })}
          />
        </Row>
        <Row label="初值">
          <Text
            label="文本初值"
            max={v.limit}
            value={String(start ?? "")}
            onChange={change}
          />
        </Row>
        <small className="wide">
          在积木中写文本请加引号，如 <code>'探索中'</code>。
        </small>
      </>
    );
  if (v.type === "enum") {
    const options = Array.isArray(v.options) ? v.options : [];
    return (
      <div className="wide">
        <small>选中一项作为初值。更名后请同步修改使用它的积木。</small>
        {options.map((s, i) => (
          <div key={i} className="mk-goto">
            <button
              type="button"
              aria-pressed={s === start}
              onClick={() => change(s)}
            >
              {s === start ? "✓ 初值" : "设为初值"}
            </button>
            <Text
              label={"枚举项 " + (i + 1)}
              max={24}
              value={s}
              onChange={(text) =>
                update({
                  variable: {
                    ...v,
                    options: options.map((t, j) => (i === j ? text : t)),
                  },
                  start: s === start ? text : start,
                })
              }
            />
            <button
              type="button"
              disabled={options.length <= 1}
              onClick={() => {
                const kept = options.filter((_, j) => i !== j);
                update({
                  variable: { ...v, options: kept },
                  start: s === start ? kept[0] : start,
                });
              }}
            >
              移除
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={options.length >= 16}
          onClick={() => {
            let n = 1;
            while (options.includes("选项" + n)) n++;
            update({ variable: { ...v, options: [...options, "选项" + n] } });
          }}
        >
          ＋ 选项
        </button>
      </div>
    );
  }
  if (v.type !== "list" && v.type !== "dict" && v.type !== "object")
    return null;
  const item: Item = v.type === "object" ? { fields: v.fields } : v.item;
  const rows: [string, unknown][] =
    v.type === "object" ? [["初值", start]] : Object.entries(start ?? {});
  const rebuild = (entries: [string, unknown][]) =>
    v.type === "object"
      ? entries[0][1]
      : v.type === "list"
        ? entries.map(([, x]) => x)
        : Object.fromEntries(entries);
  const canAdd =
    v.type !== "dict" || (safeKey(key) && !rows.some(([k]) => k === key));
  if (
    !item ||
    (typeof item !== "object" && !["int", "bool", "text"].includes(item)) ||
    (typeof item === "object" &&
      (!Array.isArray(item.fields) ||
        item.fields.length > 12 ||
        item.fields.some(
          (f) =>
            !f || !safeKey(f.name) || !["int", "bool", "text"].includes(f.kind),
        )))
  )
    return (
      <button type="button" onClick={() => update(advancedZone(v.type))}>
        重置无效结构
      </button>
    );
  return (
    <>
      {v.type !== "object" && (
        <>
          <Row label="容量">
            <Stepper
              label="容量"
              min={1}
              max={32}
              value={v.limit}
              onChange={(limit) => update({ variable: { ...v, limit } })}
            />
          </Row>
          <Row
            label="每项类型"
            hint={rows.length ? "清空所有初值项后可更改类型" : undefined}
          >
            <select
              aria-label="每项类型"
              disabled={!!rows.length}
              value={typeof item === "string" ? item : "object"}
              onChange={(e) =>
                update({
                  variable: {
                    ...v,
                    item:
                      e.target.value === "object"
                        ? { fields: weapon }
                        : (e.target.value as Scalar),
                  },
                })
              }
            >
              {kinds}
              <option value="object">对象</option>
            </select>
          </Row>
        </>
      )}
      {typeof item === "object" && (
        <Columns
          fields={item.fields}
          change={(fields, source) => {
            const converted = rows.map(([k, row]): [string, unknown] => [
              k,
              Object.fromEntries(
                fields.map((f, i) => {
                  const index = source[i],
                    prev = index === undefined ? undefined : item.fields[index];
                  return [
                    f.name,
                    prev?.kind === f.kind
                      ? (row as Record<string, unknown>)?.[prev.name]
                      : baseValue(f.kind),
                  ];
                }),
              ),
            ]);
            update({
              variable:
                v.type === "object"
                  ? { ...v, fields }
                  : { ...v, item: { fields } },
              start: rebuild(converted),
            });
          }}
        />
      )}
      <div className="wide">
        <small>
          初值{v.type !== "object" && " · " + rows.length + " / " + v.limit} ·
          序列化后最多 2000 字符
        </small>
        {rows.map(([k, value], i) => (
          <div key={k} className="mk-goto">
            {v.type !== "object" && <b>{k}</b>}
            <ValueInput
              label={"初值 " + k}
              item={item}
              value={value}
              change={(next) =>
                change(
                  rebuild(
                    rows.map(([name, x], j) => [name, i === j ? next : x]),
                  ),
                )
              }
            />
            {v.type !== "object" && (
              <button
                type="button"
                aria-label={"移除 " + k}
                onClick={() => change(rebuild(rows.filter((_, j) => i !== j)))}
              >
                移除
              </button>
            )}
          </div>
        ))}
        {v.type !== "object" && (
          <div className="mk-goto">
            {v.type === "dict" && (
              <Text
                label="新键名"
                max={24}
                value={key}
                onChange={enter}
                placeholder="新键名"
              />
            )}
            <button
              type="button"
              disabled={!canAdd || rows.length >= v.limit}
              onClick={() => {
                change(rebuild([...rows, [key, baseValue(item)]]));
                enter("");
              }}
            >
              ＋ 初值项
            </button>
            {v.type === "dict" && !!key && !canAdd && (
              <small className="mk-bad">键名重复、无效或属于保留字。</small>
            )}
          </div>
        )}
        <small>
          用「改变变量 → 写入指定项」局部更新。
          {v.type === "list" ? "下标从 0 数，新增请用追加。" : "键名加引号。"}
          读取一项用 <code>at(记录, 下标或键名)</code>。
        </small>
      </div>
    </>
  );
}
