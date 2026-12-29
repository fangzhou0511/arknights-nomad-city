import { useState, type ReactNode } from "react";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { formula } from "../../../../packages/rules/src/mods/formula.ts";
import { Modal } from "../components/Modal.tsx";
import { preview } from "./logic-preview.ts";
import {
  type Group,
  type Term,
  type Rule,
  type Mode,
  type Operation,
  type Filter,
  comparisons,
  math,
  flags,
  colours,
  sources,
  firstMetric,
  group,
  comparison,
  literal,
  unary,
  write,
  openTree,
} from "./logic-tree.ts";
import "./logic-editor.css";

type Choices = { numbers: Group[]; answers: Group[] };
const has = (groups: Group[], v: string) =>
  groups.some((g) => g.items.some((i) => i.text === v));
const options = (groups: Group[]) =>
  groups.map((g, i) => (
    <optgroup key={i} label={g.name}>
      {g.items.map((v, j) => (
        <option key={j} value={v.text}>
          {v.label}
        </option>
      ))}
    </optgroup>
  ));
const named = (names: Record<string, string>) =>
  Object.entries(names).map(([v, label]) => (
    <option key={v} value={v}>
      {label}
    </option>
  ));
function Action({
  children,
  run,
  disabled,
  pressed,
}: {
  children: ReactNode;
  run: () => void;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={run}
      disabled={disabled}
      aria-pressed={pressed}
    >
      {children}
    </button>
  );
}
function FilterFields({
  rule,
  change,
  who,
  sites,
}: {
  rule: Filter;
  change: (r: Filter) => void;
  who?: boolean;
  sites?: boolean;
}) {
  const metrics = sources.find(([s]) => s === rule.source)![2];
  const flag = flags.includes(rule.metric),
    colour = rule.metric === "v.color";
  return (
    <div className="mk-l-row" role="group" aria-label="筛选范围与条件">
      <select
        aria-label="筛选范围"
        value={rule.source}
        onChange={(e) => change(firstMetric(e.target.value))}
      >
        {sources
          .filter(([s]) =>
            sites ? s === "regions" : !who || s === "players" || s === "others",
          )
          .map(([s, label]) => (
            <option key={s} value={s}>
              {label}
            </option>
          ))}
      </select>
      <select
        aria-label="筛选依据"
        value={rule.metric}
        onChange={(e) => change(firstMetric(rule.source, e.target.value))}
      >
        {metrics.map(([s, label]) => (
          <option key={s} value={s}>
            {label}
          </option>
        ))}
      </select>
      <select
        aria-label="筛选关系"
        value={rule.op}
        onChange={(e) => change({ ...rule, op: e.target.value })}
      >
        {named(flag || colour ? { "==": "是", "!=": "不是" } : comparisons)}
      </select>
      {flag || colour ? (
        <select
          aria-label="筛选目标"
          value={rule.target}
          onChange={(e) => change({ ...rule, target: e.target.value })}
        >
          {named(colour ? colours : { true: "是", false: "否" })}
        </select>
      ) : (
        <input
          aria-label="筛选阈值"
          type="number"
          value={rule.target}
          onChange={(e) => change({ ...rule, target: e.target.value })}
        />
      )}
    </div>
  );
}
const filtered = (
  result: "count" | "any" | "list" | "sites",
  source = "players",
): Term => ({ kind: "filter", result, rule: firstMetric(source) });
function NumberField({
  item,
  change,
  menu,
  depth = 0,
}: {
  item: Term;
  change: (v: Term) => void;
  menu: Choices;
  depth?: number;
}) {
  const listed = item.kind === "text" && has(menu.numbers, item.text);
  const fixed = item.kind === "text" && /^-?\d+(\.\d+)?$/.test(item.text);
  const pick =
    item.kind === "math"
      ? "@" + item.op
      : item.kind === "filter"
        ? "@filter"
        : item.kind === "text" && listed
          ? item.text
          : fixed
            ? "@fixed"
            : "@text";
  const select = (v: string) => {
    if (v === "@fixed") return change(literal("1"));
    if (v === "@text")
      return change(literal(fixed || listed ? "" : write(item)));
    if (v === "@filter") return change(filtered("count"));
    if (v.startsWith("@")) {
      const op = v.slice(1) as Operation;
      return change({
        kind: "math",
        op,
        a: item.kind === "math" ? item.a : item,
        b:
          item.kind === "math"
            ? item.b
            : literal(op === "percent" ? "50" : "2"),
      });
    }
    change(literal(v));
  };
  return (
    <div className="mk-l-number">
      <div className="mk-l-row">
        <select
          aria-label="数值来源或算法"
          value={pick}
          onChange={(e) => select(e.target.value)}
        >
          <option value="@fixed">固定数值</option>
          <option value="@filter">筛选后计数</option>
          {depth < 8 && (
            <optgroup label="运算">
              {Object.entries(math).map(([op, l]) => (
                <option key={op} value={"@" + op}>
                  {l}
                </option>
              ))}
            </optgroup>
          )}
          {options(menu.numbers)}
          <option value="@text">手写式子</option>
        </select>
        {item.kind === "text" && !listed && (
          <input
            aria-label={fixed ? "固定数值" : "数值式子"}
            className="mk-code"
            inputMode={fixed ? "decimal" : "text"}
            spellCheck={false}
            value={item.text}
            onChange={(e) => change(literal(e.target.value))}
          />
        )}
        {item.kind === "math" && (
          <>
            <Action run={() => change(item.a)}>移除运算</Action>
            {depth < 7 && (
              <Action
                run={() =>
                  change({ kind: "math", op: "+", a: item, b: literal("1") })
                }
              >
                外加一层
              </Action>
            )}
          </>
        )}
      </div>
      {item.kind === "math" && (
        <div className="mk-l-children">
          <NumberField
            depth={depth + 1}
            item={item.a}
            change={(a) => change({ ...item, a })}
            menu={menu}
          />
          {!unary(item.op) && (
            <>
              <small>
                {item.op === "percent"
                  ? "取下面的百分数，填 50 表示一半"
                  : math[item.op]}
              </small>
              <NumberField
                depth={depth + 1}
                item={item.b}
                change={(b) => change({ ...item, b })}
                menu={menu}
              />
            </>
          )}
        </div>
      )}
      {item.kind === "filter" && (
        <FilterFields
          rule={item.rule}
          change={(rule) => change({ ...item, rule })}
        />
      )}
    </div>
  );
}

function Branch({
  item,
  change,
  menu,
  depth = 0,
  tools,
}: {
  item: Rule;
  change: (v: Rule) => void;
  menu: Choices;
  depth?: number;
  tools?: ReactNode;
}) {
  const nested = depth < 8;
  const choose = (id: string) => {
    if (id === "@compare") return change({ ...comparison(), not: item.not });
    change({
      kind: "test",
      not: item.not,
      value:
        id === "@filter" ? filtered("any") : literal(id === "@text" ? "" : id),
    });
  };
  const test =
    item.kind === "test" && item.value.kind === "text" ? item.value.text : "";
  const manual = !has(menu.answers, test);
  const selected =
    item.kind === "compare"
      ? "@compare"
      : item.kind === "test" && item.value.kind === "filter"
        ? "@filter"
        : manual
          ? "@text"
          : test;
  return (
    <section className={"mk-l-rule" + (item.not ? " mk-l-negative" : "")}>
      <div className="mk-l-row">
        {item.kind === "group" ? (
          <select
            aria-label="组内条件关系"
            value={item.join}
            onChange={(e) =>
              change({ ...item, join: e.target.value as "&&" | "||" })
            }
          >
            <option value="&&">全部满足</option>
            <option value="||">任意满足</option>
          </select>
        ) : (
          <select
            aria-label="条件类型"
            value={selected}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="@compare">比较两个数</option>
            <option value="@filter">筛选后至少有一项</option>
            {options(menu.answers)}
            <option value="@text">手写条件</option>
          </select>
        )}
        <Action
          pressed={item.not}
          run={() => change({ ...item, not: !item.not })}
        >
          {item.not ? "已反转" : "反转"}
        </Action>
        {item.kind !== "group" && nested && (
          <Action run={() => change(group("&&", [item]))}>包成组</Action>
        )}
        {tools}
      </div>
      {item.kind === "group" && (
        <>
          <div className="mk-l-children">
            {item.items.map((v, i) => (
              <Branch
                key={i}
                item={v}
                menu={menu}
                depth={depth + 1}
                change={(next) =>
                  change({
                    ...item,
                    items: item.items.map((other, j) =>
                      j === i ? next : other,
                    ),
                  })
                }
                tools={
                  <>
                    <Action
                      run={() =>
                        change({
                          ...item,
                          items: [
                            ...item.items.slice(0, i + 1),
                            v,
                            ...item.items.slice(i + 1),
                          ],
                        })
                      }
                    >
                      复制
                    </Action>
                    <Action
                      run={() =>
                        change({
                          ...item,
                          items: item.items.filter((_, j) => i !== j),
                        })
                      }
                    >
                      移除
                    </Action>
                  </>
                }
              />
            ))}
          </div>
          <div className="mk-l-row">
            <Action
              run={() =>
                change({ ...item, items: [...item.items, comparison()] })
              }
            >
              ＋ 条件
            </Action>
            {nested && (
              <Action
                run={() =>
                  change({
                    ...item,
                    items: [
                      ...item.items,
                      group(item.join === "&&" ? "||" : "&&"),
                    ],
                  })
                }
              >
                ＋ 条件组
              </Action>
            )}
            {!item.items.length && (
              <small className="mk-bad">请加入条件或移除空组</small>
            )}
          </div>
        </>
      )}
      {item.kind === "compare" && (
        <div className="mk-l-compare">
          <NumberField
            item={item.a}
            change={(a) => change({ ...item, a })}
            menu={menu}
          />
          <select
            aria-label="条件比较关系"
            value={item.op}
            onChange={(e) => change({ ...item, op: e.target.value })}
          >
            {named(comparisons)}
          </select>
          <NumberField
            item={item.b}
            change={(b) => change({ ...item, b })}
            menu={menu}
          />
        </div>
      )}
      {item.kind === "test" &&
        (item.value.kind === "filter" ? (
          <FilterFields
            rule={item.value.rule}
            change={(rule) =>
              change({
                ...item,
                value: { kind: "filter", result: "any", rule },
              })
            }
          />
        ) : (
          manual && (
            <input
              className="mk-code"
              aria-label="手写条件"
              value={test}
              spellCheck={false}
              onChange={(e) =>
                change({ ...item, value: literal(e.target.value) })
              }
            />
          )
        ))}
    </section>
  );
}

const titleOf = {
  number: "数值计算",
  condition: "条件组",
  list: "筛选列表",
  who: "筛选玩家",
  sites: "按区块筛选位置",
};
export function LogicEditor({
  mode,
  start,
  title,
  def,
  names,
  menu,
  onDone,
  onClose,
}: {
  mode: Mode;
  start: string;
  title: string;
  def: ModuleDef;
  names: string[];
  menu: Choices;
  onDone: (v: string) => void;
  onClose: () => void;
}) {
  const parse = (s: string) => {
    const tree = openTree(
      s,
      mode,
      new Set(
        [...menu.numbers, ...menu.answers].flatMap((g) =>
          g.items.map((v) => v.text),
        ),
      ),
    );
    return "not" in tree && tree.kind !== "group" ? group("&&", [tree]) : tree;
  };
  const [tree, update] = useState(() => parse(start));
  const [code, setCode] = useState(() => (start.trim() ? start : write(tree)));
  const [advanced, toggle] = useState(false);
  const [values, setValues] = useState<Record<string, number | boolean>>({});
  const [tooLarge, report] = useState(false);
  const change = (node: Rule | Term) => {
    const next = write(node);
    if (next.length > 2000 && next.length > code.length) {
      report(true);
      return;
    }
    report(false);
    update(node);
    setCode(next);
  };
  const input = code.trim();
  let message = "";
  let sample: ReturnType<typeof preview> | undefined;
  try {
    const ast = formula(input);
    sample = preview(ast, def, names, values);
  } catch (e) {
    message = e instanceof Error ? e.message : "式子还没有写完";
  }
  const canFilter =
    tree.kind === "filter" &&
    tree.result === (mode === "sites" ? "sites" : "list") &&
    (mode !== "who" || ["players", "others"].includes(tree.rule.source));
  return (
    <Modal
      className="dossier-window mk-window mk-logic"
      title={titleOf[mode] + " · " + title}
      paged={false}
      onClose={onClose}
    >
      <div className="mk-l-scroll">
        {tooLarge && (
          <small role="alert" className="mk-bad">
            改动后会超过 2000 字，已保留原式。请先拆成几个较短的式子。
          </small>
        )}
        <div className="mk-l-row">
          <Action
            pressed={!advanced}
            run={() => {
              if (advanced) {
                update(parse(input));
                toggle(false);
              }
            }}
          >
            图形编辑
          </Action>
          <Action pressed={advanced} run={() => toggle(true)}>
            高级式子
          </Action>
          <Action
            run={() => {
              const node = parse(start);
              update(node);
              setCode(start.trim() ? start : write(node));
            }}
          >
            还原打开时的内容
          </Action>
        </div>
        {advanced ? (
          <textarea
            aria-label="编辑完整式子"
            className="mk-code"
            spellCheck={false}
            rows={4}
            value={code}
            onChange={(e) => {
              report(false);
              setCode(e.target.value);
            }}
          />
        ) : "not" in tree ? (
          <Branch item={tree} menu={menu} change={change} />
        ) : mode === "number" ? (
          <NumberField item={tree} menu={menu} change={change} />
        ) : tree.kind === "filter" && canFilter ? (
          <FilterFields
            rule={tree.rule}
            who={mode === "who"}
            sites={mode === "sites"}
            change={(rule) => change({ ...tree, rule })}
          />
        ) : (
          <div className="mk-l-row">
            <small>保留了原式。重新筛选会替换整条式子。</small>
            <Action
              run={() => {
                const source =
                  sources.find(
                    ([s]) =>
                      s === input &&
                      (mode !== "who" || s === "players" || s === "others"),
                  )?.[0] ?? "players";
                change(
                  mode === "sites"
                    ? filtered("sites", "regions")
                    : filtered("list", source),
                );
              }}
            >
              重新筛选
            </Action>
          </div>
        )}
        {!advanced && <code className="mk-l-code">{code}</code>}
        {/[/%]/.test(input) && (
          <small>
            除法向下取整。除数为 0 时，除法和取余都得到 0。百分比先乘后除。
          </small>
        )}
        {message ? (
          <p role="alert" className="mk-bad">
            {message}
          </p>
        ) : (
          sample && (
            <div className="mk-l-demo">
              <div className="mk-l-row">
                <b>示例预览</b>
                <output aria-live="polite">
                  {sample.error || sample.result}
                </output>
                {!!Object.keys(values).length && (
                  <Action run={() => setValues({})}>还原示例</Action>
                )}
              </div>
              <small>
                示例使用虚构的三人局。可修改本次计算用到的值，短路跳过的部分不显示。实际效果以试玩为准。
              </small>
              <div className="mk-l-inputs">
                {Array.from(sample.inputs, ([key, field]) => (
                  <label key={key}>
                    {field.label}
                    {typeof field.value === "boolean" ? (
                      <input
                        type="checkbox"
                        checked={field.value}
                        onChange={(e) =>
                          setValues({ ...values, [key]: e.target.checked })
                        }
                      />
                    ) : (
                      <input
                        type="number"
                        value={field.value}
                        onChange={(e) =>
                          setValues({
                            ...values,
                            [key]: Number(e.target.value),
                          })
                        }
                      />
                    )}
                  </label>
                ))}
              </div>
            </div>
          )
        )}
      </div>
      <footer>
        <Action run={onClose}>取消</Action>
        <button
          className="mk-red"
          type="button"
          disabled={!!message || !input}
          onClick={() => onDone(input)}
        >
          应用{titleOf[mode]}
        </button>
      </footer>
    </Modal>
  );
}
