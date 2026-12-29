import { useState, useEffect, useRef } from "react";
import {
  RESOURCE_NAMES,
  RESOURCES,
} from "../../../../packages/rules/src/data.ts";
import { type Sample, type Subject, excluded } from "./balance.ts";
import { type Setup } from "./bench.ts";
import { type Version, versionsOf } from "./versions.ts";
import { saveFile } from "./save-file.ts";
import { useBatch } from "./BatchOptions.tsx";
import { trialSubject } from "./trial-scope.ts";
import { box } from "./creator-store.ts";
import "./experiment.css";

const measures = {
  score: "终局分",
  win: "获胜（1 是，0 否）",
  triggers: "触发次数",
  completed: "公开任务完成数",
  rounds: "经过回合数",
  steps: "执行步数",
  cash: "直接金券净收益",
  iron: "直接异铁净收益",
  ore: "直接源石净收益",
  rock: "直接源岩净收益",
  prime: "直接至纯源石净收益",
};
type Rule = {
  key: keyof typeof measures;
  op: ">=" | "<=" | "=";
  number: number;
};
type Case = {
  name: string;
  setup: Setup;
  hash: string;
  count: number;
  limit: number;
  rules: Rule[];
};
type Result = {
  job: Setup;
  sample: Sample;
  prior?: Sample;
  issues: string[];
  excluded?: string;
};
const blank: Rule = { key: "triggers", op: ">=", number: 1 };
const round = (n: number) => Number(n.toFixed(2));
const pct = (a: number, b: number) =>
  b ? round((a / b) * 100) + "% (" + a + "/" + b + ")" : "—";
function value(s: Sample, k: Rule["key"]) {
  switch (k) {
    case "score":
      return s.partial ? undefined : (s.targetScore ?? s.score);
    case "win":
      return s.win === undefined ? undefined : Number(s.win);
    case "triggers":
    case "completed":
    case "steps":
    case "rounds":
      return s[k];
    default:
      return s.net[k] ?? 0;
  }
}
function assess(s: Sample, rules: Rule[]) {
  if (s.status !== "完成") return [(s.cause ?? s.status) + " · " + s.reason];
  if (s.clipped) return ["积木记录超过上限，无法完整断言"];
  return rules.flatMap(({ key, op, number }) => {
    const n = value(s, key);
    return n !== undefined &&
      (op === "=" ? n === number : op === ">=" ? n >= number : n <= number)
      ? []
      : [
          measures[key] +
            " 应 " +
            op +
            " " +
            number +
            "，实际 " +
            (n ?? "无终局值"),
        ];
  });
}
function Summary({ title, samples }: { title: string; samples: Sample[] }) {
  const complete = samples.filter((s) => s.status === "完成" && !s.clipped);
  const ended = complete.filter((s) => !s.partial && s.win !== undefined);
  const total = (fn: (s: Sample) => number) =>
    complete.reduce((a, s) => a + fn(s), 0);
  const rate = (fn: (s: Sample) => number) =>
    complete.length ? round(total(fn) / complete.length) : "—";
  const ids = [...new Set(complete.flatMap((s) => Object.keys(s.uses)))].sort();
  return (
    <section className="mk-ex-metrics">
      <strong>
        {title} · 可统计 {complete.length} / {samples.length} 局
      </strong>
      <p>
        胜率 {pct(ended.filter((s) => s.win).length, ended.length)}
        　启用效果的局数占比{" "}
        {pct(complete.filter((s) => s.triggers > 0).length, complete.length)}
        　公开任务完成率{" "}
        {pct(
          total((s) => s.completed ?? 0),
          total((s) => s.quests ?? 0),
        )}
      </p>
      <p>
        平均回合 {rate((s) => s.rounds ?? 0)}　触发共 {total((s) => s.triggers)}{" "}
        次，场均 {rate((s) => s.triggers)} 次
      </p>
      <small>
        每局直接净收益　
        {RESOURCES.map(
          (k) => RESOURCE_NAMES[k] + " " + rate((s) => s.net[k] ?? 0),
        ).join(" · ")}
      </small>
      <details>
        <summary>各技能和段落的使用率 · {ids.length} 项</summary>
        {ids.map((id) => (
          <div key={id}>
            {id}　
            {pct(
              complete.filter((s) => s.uses[id] > 0).length,
              complete.length,
            )}
            　共 {total((s) => s.uses[id] ?? 0)} 次
          </div>
        ))}
      </details>
    </section>
  );
}
export function Experiment({
  draftId,
  def,
  hash,
  setup,
  open,
}: { draftId: string; setup: Setup; open: (job: Setup) => void } & Subject) {
  const key = "experiment:" + JSON.stringify([draftId, def.id]);
  const initial: Case = {
    name: "场景 1",
    setup: { ...setup, trialSeat: setup.trialSeat ?? 0 },
    hash,
    count: 5,
    limit: 3000,
    rules: [],
  };
  const [form, update] = useState<Case>(initial);
  const [saved, keep] = useState<Case[]>([]);
  const [versions, list] = useState<Version[]>([]);
  const [selected, choose] = useState(0);
  const [runs, set] = useState<Result[]>([]);
  const [name, label] = useState("");
  const [busy, lock] = useState(false);
  const [notice, tell] = useState("");
  const [ready, enable] = useState(false);
  const [failedOnly, filter] = useState(true);
  const [failure, fail] = useState("");
  const generation = useRef(0),
    task = useBatch();
  useEffect(() => {
    let active = true;
    void box
      .get<Case[]>("kept", key)
      .then((v) => {
        if (!active) return;
        if (
          v !== undefined &&
          (!Array.isArray(v) ||
            !v.every((c) => c?.setup && Array.isArray(c.rules)))
        )
          throw Error("场景格式不支持");
        keep(v ?? []);
        enable(true);
      })
      .catch(() => {
        if (active) tell("场景库无法读取，暂时只可试跑");
      });
    void versionsOf(draftId)
      .then((v) => {
        if (active)
          list(
            v.filter((r) =>
              r.pack.cards.some((c) => c.id === def.id && c.kind === def.kind),
            ),
          );
      })
      .catch(() => {
        if (active) tell("未能读取历史版本");
      });
    return () => {
      active = false;
      generation.current++;
    };
  }, [key, draftId, def.id, def.kind]);
  const reset = (data: Partial<Case>) => {
    update({ ...form, ...data });
    set([]);
    tell("");
    fail("");
  };
  const patch = (data: Partial<Setup>) =>
    reset({ setup: { ...form.setup, ...data } });
  const write = async (next: Case[]) => {
    if (!ready) return;
    enable(false);
    try {
      await box.put("kept", key, next);
      keep(next);
      tell("已更新本机场景库");
    } catch {
      tell("本机场景保存失败，请检查存储空间");
    } finally {
      enable(true);
    }
  };
  const valid =
    Number.isSafeInteger(form.count) &&
    form.count > 0 &&
    form.count <= 100 &&
    Number.isSafeInteger(form.limit) &&
    form.limit > 0 &&
    form.limit <= 6000 &&
    Number.isSafeInteger(form.setup.seed) &&
    form.setup.seed > 0 &&
    form.setup.seed + form.count - 1 <= 1e9 &&
    form.rules.length <= 12 &&
    form.rules.every(
      (r) =>
        Number.isSafeInteger(r.number) &&
        Object.hasOwn(measures, r.key) &&
        ["<=", ">=", "="].includes(r.op),
    );
  async function run(retry?: Setup) {
    if (!valid || busy) return;
    const id = ++generation.current;
    lock(true);
    set([]);
    tell("准备场景…");
    fail("");
    try {
      const version = versions.find((v) => v.at === selected);
      const other = version
        ? await trialSubject(version.pack, def.id, form.setup.scope)
        : undefined;
      if (id !== generation.current) return;
      label(version ? version.name + " · " + other?.hash : "");
      const jobs = retry
        ? [retry]
        : Array.from({ length: form.count }, (_, i) => ({
            ...form.setup,
            seed: form.setup.seed + i,
          }));
      await task.run(
        {
          current: { def, hash },
          other: other && { def: other.def, hash: other.hash },
          jobs,
          scenario: { maxSteps: form.limit },
        },
        (p) => {
          if (id !== generation.current) return;
          tell(
            "第 " +
              p.index +
              " / " +
              jobs.length +
              " 组 · 种子 " +
              p.setup.seed +
              " " +
              (p.note ?? ""),
          );
          const sample = p.pair?.b ?? p.sample;
          if (!sample) return;
          const prior = p.pair?.a;
          const issues = assess(sample, form.rules);
          if (prior)
            issues.push(...assess(prior, form.rules).map((v) => "旧版 · " + v));
          // Analysis stores aggregates only. No hand contents, private choices or command log.
          const skip = p.pair ? excluded(p.pair) : undefined;
          set((rows) => [
            ...rows,
            {
              job: p.setup,
              sample: { ...sample, moves: [] },
              prior: prior && { ...prior, moves: [] },
              issues,
              excluded: skip,
            },
          ]);
        },
      );
      if (id === generation.current) tell("已结束本轮试跑");
    } catch (e) {
      if (id === generation.current)
        fail(e instanceof Error ? e.message : "批量计算失败");
    } finally {
      if (id === generation.current) lock(false);
    }
  }
  const failed = runs.filter((x) => x.issues.length);
  const paired = runs.filter((x) => !x.excluded);
  const output = () => {
    const data = {
      format: "nomad-experiment/1",
      card: def.id,
      version: hash,
      baseline: name,
      scenario: form,
      failed,
    };
    tell(
      saveFile("失败样例-" + def.id + ".json", JSON.stringify(data, null, 2)),
    );
  };
  const setting = form.setup;
  return (
    <div className="mk-experiment">
      <fieldset disabled={busy}>
        <legend>场景和断言</legend>
        <div className="mk-ex-row">
          <input
            aria-label="场景名称"
            maxLength={36}
            value={form.name}
            onChange={(e) => reset({ name: e.target.value })}
          />
          <button
            type="button"
            onClick={() =>
              reset({ ...initial, name: "场景 " + (saved.length + 1) })
            }
          >
            取当前摆局
          </button>
          <button
            type="button"
            disabled={
              !ready ||
              !valid ||
              !form.name.trim() ||
              saved.length >= 30 ||
              saved.some((c) => c.name === form.name.trim())
            }
            onClick={() =>
              void write([...saved, { ...form, name: form.name.trim(), hash }])
            }
          >
            另存场景
          </button>
        </div>
        <small>
          按草稿和卡保存，最多 30 个。重名请换名另存。原场景{" "}
          {form.hash.slice(0, 8)} · 当前 {hash.slice(0, 8)}
        </small>
        {!!saved.length && (
          <details>
            <summary>本机场景 · {saved.length}</summary>
            {saved.map((c, j) => (
              <div key={j} className="mk-ex-row">
                <button type="button" onClick={() => reset(c)}>
                  {c.name} · 种子 {c.setup.seed} · {c.count} 局
                </button>
                <button
                  type="button"
                  disabled={!ready}
                  onClick={() => void write(saved.filter((_, i) => i !== j))}
                >
                  移除
                </button>
              </div>
            ))}
          </details>
        )}
        <div className="mk-ex-row">
          <label>
            起始种子
            <input
              type="number"
              min={1}
              max={1e9}
              value={setting.seed}
              onChange={(e) => patch({ seed: +e.target.value })}
            />
          </label>
          <label>
            局数
            <input
              type="number"
              min={1}
              max={100}
              value={form.count}
              onChange={(e) => reset({ count: +e.target.value })}
            />
          </label>
          <label>
            单局步数上限
            <input
              type="number"
              min={1}
              max={6000}
              value={form.limit}
              onChange={(e) => reset({ limit: +e.target.value })}
            />
          </label>
          <label>
            统计席位
            <select
              value={setting.trialSeat ?? 0}
              disabled={!!setting.layout?.length}
              onChange={(e) => patch({ trialSeat: +e.target.value })}
            >
              {Array.from({ length: setting.players }, (_, j) => (
                <option key={j} value={j}>
                  第 {j + 1} 座
                </option>
              ))}
            </select>
          </label>
          <label>
            参照版本
            <select
              value={selected}
              onChange={(e) => {
                choose(+e.target.value);
                reset({});
              }}
            >
              <option value={0}>只跑当前</option>
              {versions.map((v) => (
                <option key={v.at} value={v.at}>
                  {v.name} · {new Date(v.at).toLocaleString()}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          <input
            type="checkbox"
            checked={!!setting.strategy}
            onChange={(e) => patch({ strategy: e.target.checked })}
          />{" "}
          启用本卡人机策略
        </label>
        <small>
          {setting.players} 人 · 第 {setting.round} 回合 ·{" "}
          {setting.phase ?? "actions"} ·{" "}
          {setting.rich ? "资源充足" : "常规资源"} · 摆局修改{" "}
          {setting.layout?.length ?? 0}{" "}
          项。每局种子加一，保留起始摆局，跨回合使用自动试玩的发牌规则。
        </small>
        {form.rules.map((r, j) => {
          const change = (p: Partial<Rule>) =>
            reset({
              rules: form.rules.map((x, n) => (n === j ? { ...x, ...p } : x)),
            });
          return (
            <div className="mk-ex-row" key={j}>
              <select
                aria-label="断言指标"
                value={r.key}
                onChange={(e) => change({ key: e.target.value as Rule["key"] })}
              >
                {Object.entries(measures).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select
                aria-label="比较"
                value={r.op}
                onChange={(e) => change({ op: e.target.value as Rule["op"] })}
              >
                {[">=", "=", "<="].map((op) => (
                  <option key={op}>{op}</option>
                ))}
              </select>
              <input
                type="number"
                aria-label="期望值"
                value={r.number}
                onChange={(e) => change({ number: +e.target.value })}
              />
              <button
                type="button"
                onClick={() =>
                  reset({ rules: form.rules.filter((_, n) => n !== j) })
                }
              >
                移除断言
              </button>
            </div>
          );
        })}
        <button
          type="button"
          disabled={form.rules.length >= 12}
          onClick={() => reset({ rules: [...form.rules, blank] })}
        >
          ＋ 逐局断言
        </button>
      </fieldset>

      <div className="mk-ex-row">
        {busy ? (
          <>
            <button type="button" onClick={task.toggle}>
              {task.paused ? "继续" : "暂停"}
            </button>
            <button
              type="button"
              onClick={() => {
                generation.current++;
                task.cancel();
                lock(false);
                tell("已停止，仅保留已完成的组");
              }}
            >
              停止
            </button>
          </>
        ) : (
          <button
            type="button"
            className="mk-red"
            disabled={!valid}
            onClick={() => void run()}
          >
            运行场景
          </button>
        )}
        <span role="status">
          {notice} {busy && task.mode}
        </span>
        {!valid && (
          <small>局数 1～100，步数 1～6000，种子 1～十亿，断言用整数。</small>
        )}
      </div>
      {failure && <p role="alert">{failure}</p>}
      {!!runs.length && (
        <>
          <b>
            已记录 {runs.length} 组 · 异常或断言失败 {failed.length} 组
            {name && " · 不可配对 " + (runs.length - paired.length) + " 组"}
          </b>
          <Summary title="当前版本" samples={paired.map((r) => r.sample)} />
          {name && (
            <Summary
              title={name}
              samples={paired.flatMap((r) => (r.prior ? [r.prior] : []))}
            />
          )}
          <small>
            胜率按终局获胜名单统计，并列或共同胜利均计入。公开任务只看当前卡和指定席位，全桌任务只算一次，未解锁也计入总数。使用率按本卡技能或段落首块实际执行的局数计算，收益只统计可追踪的直接收支。异常或记录超限不计入统计，版本对照只取可配对组。自动发牌和人机选择不代表玩家行为。
          </small>
          <div className="mk-ex-row">
            <label>
              <input
                type="checkbox"
                checked={failedOnly}
                onChange={(e) => filter(e.target.checked)}
              />
              只看失败或不可配对
            </label>
            <button type="button" disabled={!failed.length} onClick={output}>
              导出失败样例
            </button>
          </div>
          {runs
            .filter((r) => !failedOnly || r.issues.length || r.excluded)
            .map((r) => (
              <div className="mk-ex-metrics" key={r.job.seed}>
                <b>
                  种子 {r.job.seed} · {r.sample.status} · {r.sample.steps ?? 0}{" "}
                  步
                </b>
                {r.issues.map((x, j) => (
                  <div key={j}>{x}</div>
                ))}
                {r.excluded && <small>不计入对照 · {r.excluded}</small>}
                <div className="mk-ex-row">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(r.job)}
                  >
                    只重跑本组
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => open(r.job)}
                  >
                    回到起始摆局
                  </button>
                </div>
              </div>
            ))}
        </>
      )}
    </div>
  );
}
