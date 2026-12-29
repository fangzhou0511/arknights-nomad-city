import { useState } from "react";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import {
  layoutFields,
  type LayoutField,
} from "../../../../packages/shared/bench-layout.ts";
import { createBench, trialIds, type Setup } from "./bench.ts";

type Saved = { name: string; setup: Setup };
type Loaded = { token: string; fields: LayoutField[]; names: string[] };
const layoutKey = (memory: string) => "nomad:trial-layout:1:" + memory;
function saved(memory: string): Saved[] {
  const list: Saved[] = JSON.parse(
    localStorage.getItem(layoutKey(memory)) ?? "[]",
  );
  if (
    !Array.isArray(list) ||
    list.some((v) => typeof v.name !== "string" || !v.setup)
  )
    throw Error("本机布局无法读取");
  return list;
}
const message = (e: unknown) =>
  e instanceof Error ? e.message : "无法设置局面";

/** Controls are rebuilt from a seed only on demand, never on each keypress. */
export function TrialLayout({
  def,
  hash,
  setup,
  memory,
  onChange,
}: {
  def: ModuleDef;
  hash: string;
  setup: Setup;
  memory: string;
  onChange: (v: Setup) => void;
}) {
  const [plans, setPlans] = useState<Saved[]>(() => {
    try {
      return saved(memory);
    } catch {
      return [];
    }
  });
  const [draft, name] = useState("");
  const [note, tell] = useState("");
  const [loaded, open] = useState<Loaded>();
  const [seat, select] = useState(0);
  const [group, show] = useState("资源");
  const [query, search] = useState("");
  const base = { ...setup, layout: undefined };
  const token = JSON.stringify(base);
  const current = loaded?.token === token ? loaded : undefined;
  const edits = setup.layout ?? [];
  const values = new Map(edits.map((e) => [e.id, e.value]));
  const reset = () => {
    onChange(base);
    tell("已恢复原始摆局");
  };
  const update = (f: LayoutField, value: number | string) => {
    const next = edits.filter((e) => e.id !== f.id);
    if (value !== f.value) next.push({ id: f.id, value });
    onChange({ ...setup, layout: next.length ? next : undefined });
    tell("");
  };
  const load = () => {
    try {
      const g = createBench(def, hash, base);
      const fields = layoutFields(g, trialIds(def, hash, setup.scope), hash);
      open({ fields, names: g.players.map((p) => p.name), token });
      select(0);
      show("资源");
      search("");
      const stale = edits.filter((e) => !fields.some((f) => f.id === e.id));
      tell(
        stale.length
          ? "有 " + stale.length + " 项已不适用，请先恢复原始摆局"
          : "",
      );
    } catch (e) {
      open(undefined);
      tell(message(e));
    }
  };
  const save = () => {
    try {
      const title =
        draft.trim() || "第 " + setup.round + " 回合 · 种子 " + setup.seed;
      const before = saved(memory);
      if (before.length >= 12)
        throw Error("每种选卡可在本机留 12 份布局，请先移除一份");
      if (before.some((x) => x.name === title))
        throw Error("布局重名，请另起一个名字");
      createBench(def, hash, setup);
      const next = [{ name: title, setup }, ...before];
      localStorage.setItem(layoutKey(memory), JSON.stringify(next));
      setPlans(next);
      name("");
      tell("布局已保存在本机");
    } catch (e) {
      tell(message(e));
    }
  };
  const groups = [
    ...new Set(
      current?.fields
        .filter((f) => f.seat === seat || f.seat === -1)
        .map((f) => f.group) ?? [],
    ),
  ];
  const fields =
    current?.fields.filter(
      (f) =>
        (f.seat === seat || f.seat === -1) &&
        f.group === group &&
        f.label.includes(query.trim()),
    ) ?? [];
  return (
    <details className="mk-trial-custom">
      <summary>
        自由摆局 · 已改 {edits.length} 项 · 本机布局 {plans.length} 份
      </summary>
      <small>
        先选人数、回合和种子，再读取这一局。直接设置不会发动进场技能。地图仅改普通格，设施从牌堆或市场取。已生成的选择不会重算。
      </small>
      <div className="mk-bench-row">
        <button type="button" onClick={load}>
          {current ? "重新读取" : "读取可改项目"}
        </button>
        <button type="button" disabled={!edits.length} onClick={reset}>
          恢复原始摆局
        </button>
      </div>
      {current && (
        <>
          <div className="mk-trial-pick">
            <select
              aria-label="摆局玩家"
              value={seat}
              onChange={(e) => {
                select(Number(e.target.value));
                show("资源");
                search("");
              }}
            >
              {current.names.map((n, i) => (
                <option key={i} value={i}>
                  {n}
                </option>
              ))}
            </select>
            <select
              aria-label="摆局类别"
              value={group}
              onChange={(e) => {
                show(e.target.value);
                search("");
              }}
            >
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>
          <input
            type="search"
            aria-label="筛选摆局项目"
            placeholder="名称、地点或编号"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="mk-trial-fields">
            {fields.map((f) => {
              const value = values.get(f.id) ?? f.value;
              return (
                <label key={f.id}>
                  <span>
                    {f.label}
                    {values.has(f.id) ? " ✎" : ""}
                  </span>
                  {f.choices ? (
                    <select
                      value={String(value)}
                      onChange={(e) => update(f, e.target.value)}
                    >
                      {f.choices.map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="number"
                      min={f.min}
                      max={f.max}
                      step={1}
                      value={value}
                      onChange={(e) =>
                        update(
                          f,
                          e.target.value === "" ? "" : Number(e.target.value),
                        )
                      }
                    />
                  )}
                </label>
              );
            })}
            {!fields.length && <small>没有符合条件的项目</small>}
          </div>
        </>
      )}
      {!!note && <p role="status">{note}</p>}
      <div className="mk-trial-pick">
        <input
          value={draft}
          maxLength={32}
          aria-label="布局名"
          placeholder="给布局起名"
          onChange={(e) => name(e.target.value)}
        />
        <button type="button" onClick={save}>
          保存新布局
        </button>
      </div>
      <small>
        布局只保存在本机，同一份草稿和选卡可再次使用。自动试玩从第一回合开始，略过手动摆局设置。
      </small>
      {plans.map((p) => (
        <div className="mk-trial-pick" key={p.name}>
          <strong>{p.name}</strong>
          <button
            type="button"
            onClick={() => {
              onChange({ ...p.setup, scope: setup.scope });
              name(p.name.slice(0, 29) + " 副本");
              tell("已恢复，可修改后另存副本");
              open(undefined);
            }}
          >
            恢复
          </button>
          <button
            type="button"
            onClick={() => {
              try {
                const next = saved(memory).filter((x) => x.name !== p.name);
                localStorage.setItem(layoutKey(memory), JSON.stringify(next));
                setPlans(next);
                tell("已移除本机布局");
              } catch (e) {
                tell(message(e));
              }
            }}
          >
            移除
          </button>
        </div>
      ))}
    </details>
  );
}
