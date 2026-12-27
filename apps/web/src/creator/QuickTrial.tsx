import { studioPulse } from "./StudioFeedback.tsx";
import { useMemo, useState } from "react";
import { ask } from "../components/Ask.tsx";
import { useEditing } from "./fields.tsx";
import { at } from "./model.ts";
import { quickTrial, type SampleInputs } from "./quick-trial.ts";
import "./quick-trial.css";

type Scenario = { name: string; inputs: SampleInputs; expected: string };
const maxCases = 12;
function stored(key: string): { cases: Scenario[]; warning: string } {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (
      !Array.isArray(list) ||
      list.length > maxCases ||
      list.some(
        (v) =>
          !v ||
          typeof v.name !== "string" ||
          typeof v.expected !== "string" ||
          !v.inputs ||
          typeof v.inputs !== "object" ||
          Array.isArray(v.inputs) ||
          Object.values(v.inputs).some(
            (value) =>
              typeof value !== "boolean" && !Number.isSafeInteger(value),
          ),
      )
    )
      throw Error();
    return { cases: list, warning: "" };
  } catch {
    return {
      cases: [],
      warning: "无法读取本机案例。仍可试算，旧记录不会被改写。",
    };
  }
}
export function QuickTrial({ path }: { path: string }) {
  const { draftId, def } = useEditing();
  const key = "nomad.quick-trial.1." + JSON.stringify([draftId, def.id, path]);
  return <Trial key={key} storage={draftId ? key : ""} path={path} />;
}
function Trial({ path, storage }: { path: string; storage: string }) {
  const { pack, def, base, goTo } = useEditing();
  const [open, expand] = useState(false);
  const [values, write] = useState<SampleInputs>({});
  const [name, rename] = useState("");
  const [picked, pick] = useState<Scenario>();
  const [notice, report] = useState("");
  const [compare, compareAll] = useState(false);
  const [cases, update] = useState<Scenario[]>();
  const file = useMemo(
    () => (open && storage ? stored(storage) : undefined),
    [open, storage],
  );
  const result = useMemo(
    () => (open ? quickTrial(pack, def, path, values) : null),
    [open, pack, def, path, values],
  );
  const list = cases ?? file?.cases ?? [];
  const compared = useMemo(
    () =>
      open && compare
        ? list.map((row) => quickTrial(pack, def, path, row.inputs))
        : [],
    [open, compare, list, pack, def, path],
  );
  const blocks = at(def, path);
  if (!Array.isArray(blocks) || !blocks.length) return null;
  function set(k: string, value: number | boolean) {
    write({ ...values, [k]: value });
    pick(undefined);
    report("");
  }
  function keep(next: Scenario[], message: string) {
    if (!storage || file?.warning) return false;
    try {
      // Another tab may have recorded a case in the meantime.
      if (
        JSON.stringify(list) !==
        JSON.stringify(JSON.parse(localStorage.getItem(storage) ?? "[]"))
      ) {
        report("本机案例已更改，请收起试算后重新展开。");
        return false;
      }
      localStorage.setItem(storage, JSON.stringify(next));
      update(next);
      report(message);
      return true;
    } catch {
      report("本机没有保存成功，请检查存储空间与权限。");
      return false;
    }
  }
  function save() {
    if (!result || result.message || list.length >= maxCases) return;
    const row = {
      name: name.trim() || "案例 " + (list.length + 1),
      inputs: Object.fromEntries(
        [...result.inputs].map(([k, v]) => [k, v.value]),
      ),
      expected: result.summary,
    };
    if (keep([row, ...list], "已在本机记下输入和预期结果")) {
      pick(row);
      rename("");
    }
  }
  async function remove(row: Scenario) {
    if (
      await ask({ title: "删除试算案例「" + row.name + "」？", yes: "删除" })
    ) {
      if (
        keep(
          list.filter((x) => x !== row),
          "已删除案例",
        ) &&
        picked === row
      )
        pick(undefined);
    }
  }
  return (
    <details
      className="mk-quick-trial"
      open={open}
      onToggle={(e) => {
        if (e.currentTarget.open) studioPulse("trial", e.currentTarget);
        expand(e.currentTarget.open);
        if (!e.currentTarget.open) {
          update(undefined);
          report("");
          pick(undefined);
          compareAll(false);
        }
      }}
    >
      <summary>
        局部试算<span>示例输入 · 逐步结果 · 案例</span>
      </summary>
      {result && (
        <div className="mk-qt-page">
          <small>
            只算这一段。示例局有三名玩家，设施按红、黄、蓝循环。外层触发、替代支付及其他卡的联动请用完整试玩核对。
          </small>
          <div className="mk-qt-inputs">
            {[...result.inputs].map(([key, v]) => (
              <label key={key}>
                {v.label}
                {typeof v.value === "boolean" ? (
                  <input
                    type="checkbox"
                    checked={v.value}
                    onChange={(e) => set(key, e.currentTarget.checked)}
                  />
                ) : (
                  <input
                    type="number"
                    step={1}
                    value={Number.isFinite(v.value) ? v.value : ""}
                    onChange={(e) => set(key, e.currentTarget.valueAsNumber)}
                  />
                )}
              </label>
            ))}
          </div>
          <div className="mk-qt-actions">
            {result.inputs.has("我.facilities") && (
              <>
                设施数
                {[0, 1, 3, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-label={"设为 " + n + " 座设施"}
                    aria-pressed={
                      result.inputs.get("我.facilities")?.value === n
                    }
                    onClick={() => set("我.facilities", n)}
                  >
                    {n}
                  </button>
                ))}
              </>
            )}
            <button
              type="button"
              onClick={() => {
                write({});
                pick(undefined);
                report("");
              }}
            >
              恢复默认
            </button>
          </div>
          <div className="mk-qt-answer" aria-live="polite">
            {result.message ? (
              <>
                <strong>试算暂停</strong>　{result.message}
                。请在「试玩」里核对。
                {result.rows.length > 0 && <div>暂停前　{result.summary}</div>}
              </>
            ) : (
              <>
                <strong>局部结果</strong>　{result.summary}
              </>
            )}
            {picked && (
              <div className="mk-qt-compare">
                <strong>
                  {picked.name} ·{" "}
                  {result.message
                    ? "无法比较"
                    : picked.expected === result.summary
                      ? "与预期一致"
                      : "与预期不同"}
                </strong>
                　预期 {picked.expected}
              </div>
            )}
          </div>
          {result.lines.length > 0 && (
            <details className="mk-qt-trace">
              <summary>逐步结果 · {result.lines.length} 条</summary>
              <ol>
                {result.lines.map((v, i) => (
                  <li key={i}>
                    {goTo ? (
                      <button
                        type="button"
                        className="mk-link"
                        onClick={() => goTo(base + "." + v.where)}
                      >
                        {v.label}
                      </button>
                    ) : (
                      v.label
                    )}
                    <span className={v.skip ? "mk-qt-skipped" : ""}>
                      {v.detail}
                    </span>
                  </li>
                ))}
              </ol>
            </details>
          )}
          {storage &&
            (file?.warning ? (
              <p role="alert">{file.warning}</p>
            ) : (
              <>
                <div className="mk-qt-actions">
                  <input
                    type="text"
                    maxLength={32}
                    aria-label="试算案例名称"
                    placeholder="案例名称（选填）"
                    value={name}
                    onChange={(e) => rename(e.currentTarget.value)}
                  />
                  <button
                    type="button"
                    disabled={!!result.message || list.length >= maxCases}
                    onClick={save}
                  >
                    存为预期 · {list.length}/{maxCases}
                  </button>
                </div>
                <small>
                  按本机草稿、卡和技能位置保存。位置调整后请核对案例。
                </small>
                {!!list.length && (
                  <div className="mk-qt-actions">
                    <button
                      type="button"
                      aria-pressed={compare}
                      onClick={() => compareAll(!compare)}
                    >
                      {compare ? "收起全部对比" : "全部重算对比"}
                    </button>
                  </div>
                )}
                {list.map((row, i) => (
                  <div className="mk-qt-case" key={i}>
                    <div>
                      <b>{row.name}</b>
                      <small>预期　{row.expected}</small>
                      {compared[i] && (
                        <small>
                          {compared[i].message
                            ? "暂停　" + compared[i].message
                            : compared[i].summary === row.expected
                              ? "与预期一致"
                              : "不同　" + compared[i].summary}
                        </small>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        write(row.inputs);
                        pick(row);
                        report("");
                      }}
                    >
                      载入重算
                    </button>
                    <button
                      type="button"
                      className="mk-del"
                      aria-label={"删除案例 " + row.name}
                      onClick={() => void remove(row)}
                    >
                      删除
                    </button>
                  </div>
                ))}
                <span role="status">{notice}</span>
              </>
            ))}
        </div>
      )}
    </details>
  );
}
