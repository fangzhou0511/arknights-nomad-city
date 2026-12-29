import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { Modal } from "../components/Modal.tsx";
import {
  catalog,
  compareFields,
  symbols,
  renameSymbol,
  replaceWords,
  type Plan,
  type Row,
} from "./project-index.ts";
import { versionsOf, type Version } from "./versions.ts";
import "./project-index.css";

const modes = ["全局搜索", "批量替换", "重命名", "版本字段"] as const;
export default function ProjectIndex({
  pack,
  draft,
  go,
  close,
  apply,
}: {
  pack: CardPack;
  draft: string;
  go: (path: string) => void;
  close: () => void;
  apply: (next: CardPack, why: string, said: string) => void;
}) {
  const [mode, select] = useState<(typeof modes)[number]>("全局搜索");
  const [term, search] = useState(""),
    [to, input] = useState(""),
    [scope, filter] = useState("");
  const [choice, pick] = useState(""),
    [page, turn] = useState(0);
  const [plan, preview] = useState<(Plan & { base: CardPack }) | null>(null);
  const [older, load] = useState<Version[]>(),
    [version, choose] = useState(0);
  const [error, warn] = useState("");
  const query = useDeferredValue(term.trim());
  const all = useMemo(() => catalog(pack), [pack]);
  const names = useMemo(() => symbols(pack), [pack]);
  const rename = mode === "重命名",
    compare = mode === "版本字段",
    replace = mode === "批量替换";
  const ready = plan?.base === pack ? plan : null;
  useEffect(() => {
    if (!compare || older) return;
    let active = true;
    void versionsOf(draft)
      .then((rows) => {
        if (active) load(rows);
      })
      .catch(() => {
        if (active) {
          load([]);
          warn("版本暂时无法读取");
        }
      });
    return () => {
      active = false;
    };
  }, [compare, draft, older]);
  const reset = () => {
    turn(0);
    preview(null);
    warn("");
  };
  const rows = useMemo(() => {
    const subset = (path: string) =>
      !scope || path.startsWith("cards." + scope + ".");
    const test = (s: string) => s.toLowerCase().includes(query.toLowerCase());
    if (ready) return ready.changes;
    if (rename) return [];
    const source = compare
      ? older?.[version]
        ? compareFields(pack, all, older[version].pack)
        : []
      : all;
    return source.filter(
      (r) =>
        subset(r.path) &&
        (replace
          ? r.editable && query && r.value.includes(query)
          : test([r.path, r.label, r.value, r.before].join(" "))),
    );
  }, [
    all,
    compare,
    older,
    version,
    pack,
    ready,
    rename,
    replace,
    scope,
    query,
  ]);
  const ordinals = useMemo(() => new Map(names.map((x, i) => [x, i])), [names]);
  const candidates = names.filter(
    (item) =>
      (!scope || item.card === Number(scope) || item.card < 0) &&
      item.label.toLowerCase().includes(query.toLowerCase()),
  );
  const chosen =
    candidates.find((x) => String(ordinals.get(x)) === choice) ?? candidates[0];
  const build = () => {
    if ((rename && !chosen) || query !== term.trim()) return;
    try {
      const next = rename
        ? renameSymbol(pack, chosen, to.trim())
        : replaceWords(pack, rows, query, to);
      preview({ ...next, base: pack });
      turn(0);
    } catch (e) {
      warn(e instanceof Error ? e.message : "请先修复草稿格式");
    }
  };
  const total = Math.max(1, Math.ceil(rows.length / 40));
  const current = Math.min(page, total - 1);
  const open = (r: Row) => {
    close();
    go(r.path);
  };
  return (
    <Modal
      className="dossier-window mk-window mk-project-index"
      paged={false}
      title="项目检索与重构"
      onClose={close}
    >
      <div className="mk-setup-body mk-index-body">
        <div className="mk-index-controls">
          {modes.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={m === mode}
              onClick={() => {
                select(m);
                reset();
                pick("");
              }}
            >
              {m}
            </button>
          ))}
        </div>
        <div className="mk-index-controls">
          <input
            aria-label="检索项目"
            autoFocus
            placeholder={
              rename
                ? "筛选定义"
                : replace
                  ? "区分大小写的原文"
                  : "卡名、编号、字段、素材或内容"
            }
            value={term}
            onChange={(e) => {
              search(e.target.value);
              reset();
              pick("");
            }}
          />
          <select
            aria-label="范围"
            value={scope}
            onChange={(e) => {
              filter(e.target.value);
              reset();
              pick("");
            }}
          >
            <option value="">整个项目</option>
            {pack.cards.map((d, i) => (
              <option key={i} value={i}>
                {i + 1} · {d.name}
              </option>
            ))}
          </select>
          {compare && (
            <select
              aria-label="参照版本"
              value={version}
              onChange={(e) => {
                choose(+e.target.value);
                reset();
              }}
            >
              {!older?.length && (
                <option>{older ? "还没有历史版本" : "读取中"}</option>
              )}
              {older?.map((v, i) => (
                <option key={i} value={i}>
                  {v.name} · {new Date(v.at).toLocaleString()}
                </option>
              ))}
            </select>
          )}
        </div>
        {(rename || replace) && (
          <>
            <small>
              {rename
                ? "按定义所在卡和共享范围更新固定引用。动态表达式与独立副本请逐项核对。"
                : "仅修改显示文字，保留花括号内的式子。留空表示删除匹配文字。"}
            </small>
            <div className="mk-index-controls">
              {rename && (
                <select
                  aria-label="选择定义"
                  value={String(names.indexOf(chosen))}
                  onChange={(e) => {
                    pick(e.target.value);
                    reset();
                  }}
                >
                  {!chosen && <option value="-1">无匹配定义</option>}
                  {candidates.map((x) => (
                    <option key={ordinals.get(x)} value={ordinals.get(x)}>
                      {x.label}
                    </option>
                  ))}
                </select>
              )}
              <input
                aria-label="替换内容"
                placeholder={rename ? "新编号" : "替换为"}
                value={to}
                onChange={(e) => {
                  input(e.target.value);
                  reset();
                }}
              />
              {!ready ? (
                <button
                  type="button"
                  disabled={
                    query !== term.trim() ||
                    (rename ? !chosen || !to.trim() : !rows.length)
                  }
                  onClick={build}
                >
                  预览改动
                </button>
              ) : (
                <>
                  <button type="button" onClick={reset}>
                    返回修改
                  </button>
                  <button
                    type="button"
                    disabled={!!ready.error}
                    onClick={() => {
                      apply(
                        ready.next,
                        mode,
                        mode + "完成，共 " + ready.changes.length + " 处",
                      );
                      close();
                    }}
                  >
                    应用 {ready.changes.length} 处
                  </button>
                </>
              )}
            </div>
          </>
        )}
        {(error || ready?.error) && (
          <p role="alert" className="mk-bad">
            {error || ready?.error}
          </p>
        )}
        {!!ready?.manual.size && (
          <details open>
            <summary>未自动更新 · 请人工确认 {ready.manual.size} 处</summary>
            {[...ready.manual].map((p) => (
              <div key={p}>{p}</div>
            ))}
          </details>
        )}
        {(!rename || ready) && (
          <>
            <div className="mk-index-controls">
              <b>
                {ready ? "预计变更" : "匹配"} {rows.length} 处
              </b>
              <button
                type="button"
                disabled={!current}
                onClick={() => turn(current - 1)}
              >
                上一页
              </button>
              {current + 1} / {total}
              <button
                type="button"
                disabled={current + 1 >= total}
                onClick={() => turn(current + 1)}
              >
                下一页
              </button>
            </div>
            <div className="mk-index-list">
              {rows.slice(current * 40, current * 40 + 40).map((r) => (
                <button
                  type="button"
                  key={r.path}
                  disabled={r.gone}
                  onClick={() => open(r)}
                >
                  <small>
                    {r.label} · {r.path}
                  </small>
                  {r.before !== undefined && <del>{r.before}</del>}
                  <span>{r.value || "（空）"}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
