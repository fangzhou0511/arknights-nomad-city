import { useState, useRef } from "react";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { Modal } from "../components/Modal.tsx";
import { at, kindName, type Kind } from "./model.ts";
import { saveFile } from "./save-file.ts";
import {
  MAX_LEVEL,
  eligible,
  seriesOf,
  startSeries,
  growth,
  rootOf,
  extend,
  previewSeries,
  valueFor,
  fromCSV,
  toCSV,
  unlink,
  type Series,
  type Level,
} from "./series.ts";
import "./series.css";
type Props = {
  pack: CardPack;
  kind: Kind;
  selected?: number;
  close: () => void;
  open: (index: number) => void;
  apply: (pack: CardPack, message: string) => void;
};
const why = (e: unknown) => (e instanceof Error ? e.message : "无法读取系列");
export function SeriesWindow(props: Props) {
  const [initial] = useState(props.pack);
  const [chosen, choose] = useState("");
  const { pack, selected, kind } = props;
  let body;
  try {
    if (pack !== initial) throw Error("卡包已变化，请关闭后重新打开");
    const saved = seriesOf(pack);
    const preference =
      selected === undefined ? undefined : pack.cards[selected]?.id;
    const bases = pack.cards.filter(
      (c) =>
        eligible(c) && !saved.some((s) => s.members.some((m) => m.id === c.id)),
    );
    const id =
      chosen ||
      saved.find(
        (s) =>
          s.id === preference || s.members.some((r) => r.id === preference),
      )?.id ||
      bases.find((c) => c.id === preference)?.id ||
      bases.find((c) => c.kind === kind)?.id ||
      bases[0]?.id ||
      saved[0]?.id;
    const source = bases.find((c) => c.id === id);
    const old = saved.find((s) => s.id === id);
    body = (
      <>
        <div className="mk-bar">
          <label>
            基础卡{" "}
            <select value={id ?? ""} onChange={(e) => choose(e.target.value)}>
              {bases.map((c) => (
                <option key={c.id} value={c.id}>
                  {saved.some((s) => s.id === c.id) ? "联动 · " : ""}
                  {kindName(c.kind)} · {c.name} ({c.id})
                </option>
              ))}
              {saved
                .filter((s) => !bases.some((c) => c.id === s.id))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    失效 · {s.id}
                  </option>
                ))}
            </select>
          </label>
          <span>以原卡为一级，沿表格从上到下升级。关联仅在草稿生效。</span>
        </div>
        {source ? (
          <SeriesEditor key={id} {...props} source={source} old={old} />
        ) : old ? (
          <p>
            基础卡已失效。
            <button
              type="button"
              onClick={() =>
                props.apply(unlink(pack, old.id), "已解除系列，保留所有现有卡")
              }
            >
              解除系列
            </button>
          </p>
        ) : (
          <p>
            请先新建一张独立的角色、设施、图案、公司或企业家卡。替换卡和含多张牌的模块不能作基础卡。
          </p>
        )}
      </>
    );
  } catch (e) {
    body = <p>{why(e)}</p>;
  }
  return (
    <Modal
      title="系列制卡"
      className="dossier-window mk-window mk-table mk-series"
      paged={false}
      onClose={props.close}
    >
      <div className="mk-series-content">{body}</div>
    </Modal>
  );
}
function SeriesEditor({
  pack,
  source,
  old,
  open,
  apply,
}: Props & { source: ModuleDef; old?: Series }) {
  const [s, edit] = useState(() => old ?? startSeries(pack, source));
  const [preview, show] = useState<ReturnType<typeof previewSeries>>();
  const [message, tell] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const columns = growth(source);
  const base = at(source, rootOf(source));
  const count = Math.max(2, ...s.members.map((m) => m.level));
  const min = Math.max(2, ...(old?.members ?? []).map((m) => m.level));
  function change(next: Series) {
    revision.current++;
    edit(next);
    show(undefined);
    tell("");
  }
  function set(row: Level, key: string, value: string) {
    const custom = { ...row.custom };
    if (key !== "id") {
      if (value === "") delete custom[key];
      else custom[key] = value;
    }
    change({
      ...s,
      members: s.members.map((m) =>
        m !== row ? m : { ...row, custom, id: key === "id" ? value : row.id },
      ),
    });
  }
  const keys = ["name", "badge", ...columns.map((f) => f.key)];
  const step = (key: string, v: string) =>
    change({ ...s, steps: { ...s.steps, [key]: v } });
  const go = (id: string) => {
    const i = pack.cards.findIndex((c) => c.id === id);
    return (
      i >= 0 && (
        <button type="button" onClick={() => open(i)}>
          打开
        </button>
      )
    );
  };
  return (
    <>
      <div className="mk-bar">
        <label>
          最高等级{" "}
          <select
            value={count}
            onChange={(e) => change(extend(pack, s, +e.target.value))}
          >
            {Array.from({ length: MAX_LEVEL - min + 1 }, (_, i) => (
              <option key={i}>{i + min}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() =>
            tell(
              saveFile(
                source.id + "-成长表.csv",
                "\ufeff" + toCSV(s, source, columns),
                "text/csv",
              ),
            )
          }
        >
          导出成长表
        </button>
        <input
          ref={input}
          hidden
          type="file"
          accept=".csv,.tsv,text/csv"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
              if (file.size > 1000000) throw Error("成长表请控制在 1 MB 内");
              const token = ++revision.current;
              const csv = await file.text();
              if (token !== revision.current) return;
              change(fromCSV(s, source, columns, csv));
              tell("成长表已读入，预览后可应用");
            } catch (err) {
              tell(why(err));
            }
          }}
        />
        <button type="button" onClick={() => input.current?.click()}>
          读入 CSV
        </button>
        {old && (
          <button
            type="button"
            onClick={() =>
              apply(unlink(pack, s.id), "已解除系列，保留所有现有卡")
            }
          >
            解除整个系列
          </button>
        )}
        <span>
          清空覆盖格恢复联动。解除后保留原牌，更改等级上限会补齐空缺。
        </span>
      </div>
      <div className="mk-table-view">
        <table>
          <thead>
            <tr>
              <th>升级</th>
              <th>编号</th>
              <th>牌名</th>
              <th>角标</th>
              {columns.map((f) => (
                <th key={f.key} title={f.key}>
                  {f.title}
                </th>
              ))}
              <th>已有关联</th>
            </tr>
          </thead>
          <tbody>
            <tr className="chosen">
              <td>每级</td>
              <td colSpan={3}>相对上一级的增量</td>
              {columns.map((f) => (
                <td className="t-num" key={f.key}>
                  <input
                    aria-label={f.title + " 每级增量"}
                    value={s.steps[f.key] ?? ""}
                    placeholder="0"
                    onChange={(e) => step(f.key, e.target.value)}
                  />
                </td>
              ))}
              <td>{old ? "第 " + old.version + " 版" : "新系列"}</td>
            </tr>
            <tr>
              <td>1</td>
              <td>{source.id}</td>
              <td>{base.name}</td>
              <td>{base.face?.badge}</td>
              {columns.map((f) => (
                <td key={f.key}>{f.start}</td>
              ))}
              <td>{go(source.id)}</td>
            </tr>
            {s.members.map((m, i) => {
              const result = preview?.pack.cards.find((c) => c.id === m.id);
              const primary = result && at(result, rootOf(result));
              return (
                <tr key={m.level}>
                  <td>
                    {s.members[i - 1]?.level ?? 1} → {m.level}
                  </td>
                  <td className="t-text">
                    <input
                      aria-label={m.level + " 级编号"}
                      readOnly={!!m.previous || !!preview}
                      value={m.id}
                      onChange={(e) => set(m, "id", e.target.value)}
                    />
                  </td>
                  {keys.map((k) => (
                    <td
                      key={k}
                      className={k === "name" ? "t-long" : "t-num"}
                      data-override={Object.hasOwn(m.custom, k)}
                    >
                      {result ? (
                        k === "name" ? (
                          primary?.name
                        ) : k === "badge" ? (
                          primary?.face?.badge
                        ) : (
                          (at(result, k) ?? 0)
                        )
                      ) : (
                        <input
                          aria-label={
                            m.level +
                            " 级 " +
                            (k === "name"
                              ? "牌名"
                              : k === "badge"
                                ? "角标"
                                : columns.find((f) => f.key === k)?.title)
                          }
                          value={m.custom[k] ?? ""}
                          placeholder={valueFor(
                            source,
                            { ...m, custom: {} },
                            s,
                            k,
                            columns,
                          )}
                          onChange={(e) => set(m, k, e.target.value)}
                        />
                      )}
                    </td>
                  ))}
                  <td>
                    {m.previous ? (
                      <>
                        {go(m.id)}
                        <button
                          type="button"
                          onClick={() =>
                            apply(
                              unlink(pack, s.id, m.id),
                              "已解除第 " + m.level + " 级，保留现有卡",
                            )
                          }
                        >
                          解除
                        </button>
                      </>
                    ) : (
                      "新增"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mk-bar">
        {preview ? (
          <>
            <button
              type="button"
              onClick={() => {
                show(undefined);
                tell("");
              }}
            >
              返回编辑
            </button>
            <button
              type="button"
              onClick={() => apply(preview.pack, preview.summary)}
            >
              应用整批
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              try {
                show(previewSeries(pack, s, source, columns));
                tell("");
              } catch (err) {
                tell(why(err));
              }
            }}
          >
            检查并预览
          </button>
        )}
        <span role="status">
          {message ||
            preview?.summary ||
            "浅色为联动值，高亮格已覆盖。生成卡沿用技能副本，请核对手写说明。整批应用后可一次撤销。"}
        </span>
      </div>
      {preview?.notices.length ? (
        <div className="mk-series-kept">
          依赖提醒 · {preview.notices.join("，")}
        </div>
      ) : null}
      {preview?.kept.length ? (
        <div className="mk-series-kept">
          已保留手改 · {preview.kept.join("，")}
        </div>
      ) : null}
    </>
  );
}
