import { useMemo, useState } from "react";
import { Modal } from "../components/Modal.tsx";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { useEditing } from "./fields.tsx";
import { outline, changeAmounts, type OutlineRow } from "./block-navigation.ts";
import "./block-tools.css";
import { DependencyReport } from "./DependencyReport.tsx";

export function BlockNavigator({
  path,
  selection,
  batch,
  jump,
  apply,
  close,
}: {
  path: string;
  selection: readonly string[];
  batch: boolean;
  jump: (relative: string) => void;
  apply: (next: ModuleDef) => void;
  close: () => void;
}) {
  const { pack, base, goTo } = useEditing();
  const [mode, show] = useState(batch ? "批改数量" : "积木目录");
  const [filter, search] = useState("");
  const [ref, select] = useState("");
  const [scope, choose] = useState(
    batch && selection.length ? "选中范围" : "这个技能",
  );
  const all = mode === "引用" && scope === "整个卡包";
  const rows = useMemo(
    () => outline(pack, all ? undefined : base),
    [pack, base, all],
  );
  const within = (at: string, part: string) =>
    at.startsWith(base + "." + part + ".") || at === base + "." + part;
  const visible = rows.filter(
    (r) =>
      all ||
      scope === "这张卡" ||
      (scope === "选中范围"
        ? selection.some((p) => within(r.at, p))
        : within(r.at, path)),
  );
  const refs = [...new Set(visible.flatMap((r) => r.refs))].sort((a, b) =>
    a.localeCompare(b, "zh-CN"),
  );
  const list = visible.filter(
    (r) =>
      (mode !== "引用" || (ref ? r.refs.includes(ref) : r.refs.length > 0)) &&
      [r.text, r.place, ...r.refs]
        .join(" ")
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
  );
  const [limit, more] = useState(80);
  return (
    <Modal
      title="积木导航"
      className="dossier-window mk-window mk-index-window"
      paged={false}
      onClose={close}
    >
      <div className="mk-index-panel">
        <div className="mk-index-controls">
          {["积木目录", "引用", "批改数量", ...(goTo ? ["依赖"] : [])].map(
            (id) => (
              <button
                type="button"
                key={id}
                aria-pressed={mode === id}
                onClick={() => {
                  show(id);
                  select("");
                  search("");
                  more(80);
                  choose(
                    id === "批改数量" && selection.length
                      ? "选中范围"
                      : id === "引用" && goTo
                        ? "整个卡包"
                        : "这个技能",
                  );
                }}
              >
                {id}
              </button>
            ),
          )}
          {mode !== "依赖" && (
            <select
              aria-label="查看范围"
              value={scope}
              onChange={(e) => {
                choose(e.target.value);
                select("");
                more(80);
              }}
            >
              <option>这个技能</option>
              {selection.length > 0 && <option>选中范围</option>}
              {mode === "引用" && goTo && (
                <>
                  <option>这张卡</option>
                  <option>整个卡包</option>
                </>
              )}
            </select>
          )}
        </div>
        {mode === "依赖" && goTo ? (
          <DependencyReport
            pack={pack}
            initialCard={Number(base.split(".")[1])}
            onGo={(where) => {
              close();
              goTo(where);
            }}
          />
        ) : mode === "批改数量" ? (
          <Batch key={scope} rows={visible} apply={apply} />
        ) : (
          <>
            <div className="mk-index-controls">
              {mode === "引用" && (
                <select
                  aria-label="查看引用"
                  value={ref}
                  onChange={(e) => {
                    select(e.target.value);
                    more(80);
                  }}
                >
                  <option value="">全部引用</option>
                  {refs.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              )}
              <input
                type="search"
                aria-label="过滤积木目录"
                placeholder="输入卡名、积木内容或编号"
                value={filter}
                onChange={(e) => {
                  search(e.target.value);
                  more(80);
                }}
              />
              <small>{list.length} 块</small>
            </div>
            {mode === "引用" && (
              <small>
                列出积木和式子里明确写出的记录、资源与卡牌。动态计算的编号可能查不到。
              </small>
            )}
            <div className="mk-index-list">
              {list.slice(0, limit).map((row) => (
                <button
                  type="button"
                  key={row.at}
                  title={row.at}
                  style={{ paddingLeft: 8 + Math.min(6, row.depth) * 10 }}
                  onClick={() => {
                    const isLocal = within(row.at, path);
                    close();
                    if (isLocal) jump(row.at.slice(base.length + 1));
                    else goTo?.(row.at);
                  }}
                >
                  <small>{row.place}</small>
                  <b>
                    {row.off ? "（停用）" : ""}
                    {row.text}
                  </b>
                  {mode === "引用" && <small>{row.refs.join("　")}</small>}
                </button>
              ))}
              {list.length > limit && (
                <button type="button" onClick={() => more(limit + 80)}>
                  显示更多
                </button>
              )}
              {!list.length && <p>没有符合条件的积木。</p>}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

function Batch({
  rows,
  apply,
}: {
  rows: OutlineRow[];
  apply: (next: ModuleDef) => void;
}) {
  const { def, say } = useEditing();
  const values = rows.flatMap((r) =>
    r.amounts.map((a) => ({
      ...a,
      row: r,
      group: a.kind + " · " + a.resource + " × " + a.value,
    })),
  );
  const filters = [...new Set(values.map((a) => a.group))];
  const [target, pick] = useState(filters[0]);
  const [input, enter] = useState("");
  const [skip, omit] = useState<string[]>([]);
  const matches = values.filter((a) => a.group === target);
  const chosen = matches.filter((a) => !skip.includes(a.path));
  const value = Number(input);
  const valid =
    /^[1-9]\d{0,2}$/.test(input) &&
    chosen.length > 0 &&
    value !== chosen[0].value;
  if (!filters.length)
    return <p>范围内没有固定数量的收支、兑换或单价。式子保持原样。</p>;
  return (
    <>
      <div className="mk-index-controls">
        <select
          aria-label="待修改的数量"
          value={target}
          onChange={(e) => {
            pick(e.target.value);
            omit([]);
            enter("");
          }}
        >
          {filters.map((label) => (
            <option key={label}>{label}</option>
          ))}
        </select>
        <input
          aria-label="新的数量"
          inputMode="numeric"
          maxLength={3}
          placeholder="改为 1～999"
          value={input}
          onChange={(e) => enter(e.target.value)}
        />
        <button
          type="button"
          className="mk-red"
          disabled={!valid}
          onClick={() => {
            if (!valid) return;
            apply(changeAmounts(def, chosen, value));
            say("已改 " + chosen.length + " 处数量，撤销一次可以全部还原");
          }}
        >
          修改 {chosen.length} 处
        </button>
      </div>
      <small>
        包含嵌套积木，只改勾选的固定数值。支付条件、式子和手写文字请另行核对。
      </small>
      <div className="mk-index-list">
        {matches.map((a) => (
          <label key={a.path}>
            <input
              type="checkbox"
              checked={!skip.includes(a.path)}
              onChange={(e) =>
                omit(
                  e.target.checked
                    ? skip.filter((x) => x !== a.path)
                    : [...skip, a.path],
                )
              }
            />
            <span>
              <small>
                {a.row.place} {a.row.off ? "（停用）" : ""}
              </small>
              {a.row.text} · {a.resource} {a.value}{" "}
              {valid && !skip.includes(a.path) ? "→ " + value : ""}
            </span>
          </label>
        ))}
      </div>
    </>
  );
}
