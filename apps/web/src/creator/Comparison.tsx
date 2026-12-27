import { useRef, useEffect, useState } from "react";
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import { trialSubject } from "./trial-scope.ts";

import { versionsOf, type Version } from "./versions.ts";
import { saveFile } from "./save-file.ts";
import {
  anomaly,
  rememberBalance,
  stats,
  excluded,
  divergence,
  type Subject,
  type Pair,
  type Sample,
} from "./balance.ts";
import {
  BatchOptions,
  defaultSelection,
  schedule,
  useBatch,
} from "./BatchOptions.tsx";
import { KeyFigures, PairReplay } from "./TrialReview.tsx";
import type { Setup } from "./bench.ts";
// Results are immutable as each pair arrives. Avoid rescanning the same action
// log on every progress update, especially for identical versions.
const splitSteps = new WeakMap<Pair, number>();
function splitStep(pair: Pair) {
  const step = splitSteps.get(pair) ?? divergence(pair);
  splitSteps.set(pair, step);
  return step;
}
const fmt = (n: number) => String(Number(n.toFixed(2)));
const metrics: [string, (v: Sample) => number][] = [
  ["触发次数", (s) => s.triggers],
  ...RESOURCES.map((r): [string, (v: Sample) => number] => [
    r === "score" ? "直接得分" : RESOURCE_NAMES[r],
    (s) => s.net[r] ?? 0,
  ]),
  ["首座终局分", (s) => s.score],
];
export function Comparison({
  def,
  hash,
  draftId,
  setup,
  onSeed,
}: Subject & {
  draftId: string;
  setup: Setup;
  onSeed: (seed: number, options: Setup) => void;
}) {
  const [versions, list] = useState<Version[]>([]),
    [selected, pick] = useState(0),
    [pairs, put] = useState<Pair[]>([]),
    [busy, setBusy] = useState(false),
    [message, say] = useState(""),
    [label, setLabel] = useState("");
  const token = useRef(0),
    task = useBatch();
  const [options, configure] = useState(() => defaultSelection(setup));
  const [replaying, replay] = useState<number>();
  const jobs = useRef<Setup[]>([]);
  const [only, filter] = useState(false);
  useEffect(() => {
    let live = true;
    versionsOf(draftId)
      .then((v) => {
        if (live)
          list(
            v.filter((x) =>
              x.pack.cards.some((c) => c.id === def.id && c.kind === def.kind),
            ),
          );
      })
      .catch(() => {
        if (live) say("无法读取历史版本");
      });
    return () => {
      live = false;
      token.current++;
    };
  }, [def, draftId]);
  async function run(count: number, retry?: Setup) {
    replay(undefined);
    filter(false);
    const id = ++token.current;
    setBusy(true);
    put([]);
    say("准备对照版本…");
    try {
      let other: Subject = { def, hash };
      const version = versions.find((v) => v.at === selected);
      if (version) {
        const card = version.pack.cards.find((c) => c.id === def.id)!;
        if (setup.role && !card.roles?.some((r) => r.id === setup.role))
          throw Error("旧版缺少选定的角色，请重新摆局面");
        const ready = await trialSubject(version.pack, card.id, setup.scope);
        if (id !== token.current) return;
        other = { def: ready.def, hash: ready.hash };
      }
      setLabel(
        version
          ? version.name + " · " + new Date(version.at).toLocaleString()
          : "当前版本",
      );
      const current = { def, hash };
      const batch = retry ? [retry] : schedule(current, options, count);
      jobs.current = batch;
      const finished: Pair[] = [];
      await task.run(
        { current, other, jobs: batch },
        ({ index, setup: job, note, pair }) => {
          if (id !== token.current) return;
          if (note)
            say(
              "第 " +
                index +
                " / " +
                count +
                " 组 · 种子 " +
                job.seed +
                " · " +
                note,
            );
          if (pair) {
            finished.push(pair);
            put([...finished]);
          }
        },
      );
      if (id !== token.current) return;
      if (finished.length) rememberBalance(draftId, def, finished);
      say("已完成 " + finished.length + " 组");
    } catch (e) {
      if (id === token.current)
        say(e instanceof Error ? e.message : "对比失败");
    } finally {
      if (id === token.current) setBusy(false);
    }
  }
  const valid = pairs.filter((p) => !excluded(p));
  const counts = (side: "a" | "b") =>
    ["完成", "卡住", "报错"]
      .map((k) => k + " " + pairs.filter((p) => p[side].status === k).length)
      .join("，");
  const misses = (side: "a" | "b") =>
    valid.filter((p) => !p[side].triggers).length;
  return (
    <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
      <BatchOptions
        value={options}
        subject={{ def, hash }}
        disabled={busy}
        onChange={(value) => {
          configure(value);
          put([]);
          replay(undefined);
          say("");
        }}
      />
      <label>
        对照版本{" "}
        <select
          aria-label="对照版本"
          style={{ maxWidth: "100%" }}
          disabled={busy}
          value={selected}
          onChange={(e) => {
            pick(Number(e.target.value));
            put([]);
            say("");
          }}
        >
          <option value={0}>当前版本（验证结果一致）</option>
          {versions.map((v) => (
            <option key={v.at} value={v.at}>
              {v.name} · {new Date(v.at).toLocaleString()}
            </option>
          ))}
        </select>
      </label>
      {!versions.length && (
        <small>
          这张卡暂无历史版本。回到创作台，点「版本 →
          给现在记一个版本」，修改后再来对比。
        </small>
      )}
      <p>
        从种子 {setup.seed}{" "}
        起，按相同设置各跑一次。人机不一定会用自制技能，结果仅供排查。
      </p>
      {busy && <small>{task.paused ? "已暂停" : task.mode}</small>}
      <div className="mk-bench-row" style={{ flexWrap: "wrap" }}>
        {busy && (
          <button onClick={task.toggle}>
            {task.paused ? "继续对比" : "暂停对比"}
          </button>
        )}
        {[1, 5, 20, 50, 100].map((n) => (
          <button
            key={n}
            className="mk-red"
            disabled={busy}
            onClick={() => void run(n)}
          >
            对比 {n} 组
          </button>
        ))}
        {busy && (
          <button
            onClick={() => {
              token.current++;
              task.cancel();
              setBusy(false);
              say("已停止，仅保留跑完的组");
            }}
          >
            停止对比
          </button>
        )}
      </div>
      <span role="status">{message}</span>
      {!!pairs.length && (
        <>
          <b>
            有效 {valid.length} / {pairs.length} 组 · 当前减对照
          </b>
          <small>
            对照 {label} · {counts("a")}
            <br />
            当前 · {counts("b")}
          </small>
          {valid.length ? (
            <>
              <div style={{ overflowX: "auto" }}>
                <table>
                  <thead>
                    <tr>
                      {[
                        "指标",
                        "对照均值",
                        "当前均值",
                        "平均差",
                        "差值范围",
                        "差值标准差",
                      ].map((v) => (
                        <th key={v}>{v}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {metrics
                      .filter(
                        ([name]) =>
                          name !== "首座终局分" ||
                          !valid.some((p) => p.a.partial || p.b.partial),
                      )
                      .map(([name, get]) => {
                        const a = stats(valid.map((v) => get(v.a)))!,
                          b = stats(valid.map((v) => get(v.b)))!,
                          d = stats(valid.map((v) => get(v.b) - get(v.a)))!;
                        return (
                          <tr key={name}>
                            <td>{name}</td>
                            <td>{fmt(a.mean)}</td>
                            <td>{fmt(b.mean)}</td>
                            <td>{fmt(d.mean)}</td>
                            <td>
                              {fmt(d.low)} 至 {fmt(d.high)}
                            </td>
                            <td>{fmt(d.sd)}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
              <p>
                未触发比例 · 对照 {fmt((100 * misses("a")) / valid.length)}% ·
                当前 {fmt((100 * misses("b")) / valid.length)}%
              </p>
            </>
          ) : (
            <p>没有可比的完整对局，请检查下方的排除原因。</p>
          )}
          <small>
            统计整桌测试卡直接获得和支付的净变化。触发按技能入口首块命中计，嵌套积木不重复算。首座终局分包含其他卡的影响。
          </small>
          {!!valid.length && <KeyFigures valid={valid} />}
          {valid.some((p) => p.a.partial) && (
            <small>仅跑到指定回合的对局不计终局分。</small>
          )}
          <label>
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => filter(e.target.checked)}
            />{" "}
            只看异常组 · 排除组、同版分歧、触发消失，或同人数座位至少 5
            组时差值偏离均值超过 2 个标准差
          </label>
          {only && !pairs.some((p) => anomaly(p, valid, splitStep(p))) && (
            <small>暂未发现上述异常</small>
          )}
          {pairs.map((pair, i) => {
            const flag = anomaly(pair, valid, splitStep(pair));
            if (only && !flag) return null;
            const job = jobs.current[i];
            const { a, b } = pair;
            const step = splitStep(pair);
            return (
              <details
                key={i}
                onToggle={(e) => {
                  if (!e.currentTarget.open && replaying === i)
                    replay(undefined);
                }}
              >
                <summary>
                  种子 {a.seed} · {flag ? "关注 · " + flag : "有效"} ·{" "}
                  {step ? "第 " + step + " 步分叉" : "行动相同"}
                </summary>
                {[a, b].map((s, j) => (
                  <p key={j}>
                    {j ? "当前" : "对照"} · {s.players} 人 · {s.moves.length} 步
                    · {s.status} {s.reason} · 触发 {s.triggers} 次 · 直接得分{" "}
                    {s.net.score ?? 0} ·{" "}
                    {s.partial
                      ? "达到测试回合"
                      : s.status === "完成"
                        ? "首座 " + s.score + " 分"
                        : "无终局分"}
                  </p>
                ))}
                {replaying === i && (
                  <PairReplay pair={pair} card={def.id} setup={job} />
                )}
                <div className="mk-bench-row" style={{ flexWrap: "wrap" }}>
                  <button
                    disabled={busy}
                    onClick={() => replay(replaying === i ? undefined : i)}
                  >
                    {replaying === i
                      ? "收起重演"
                      : step
                        ? "重演到分叉"
                        : "重演行动"}
                  </button>
                  <button disabled={busy} onClick={() => void run(1, job)}>
                    重跑此组
                  </button>
                  <button disabled={busy} onClick={() => onSeed(a.seed, job)}>
                    打开当前版开局
                  </button>
                </div>
              </details>
            );
          })}
          <button
            disabled={busy}
            onClick={() => {
              try {
                say(
                  saveFile(
                    "试玩对比-" + def.name + ".json",
                    JSON.stringify({
                      version: 1,
                      card: def.id,
                      baseline: label,
                      setup: jobs.current[0],
                      settings: jobs.current.slice(0, pairs.length),
                      pairs,
                    }),
                  ),
                );
              } catch {
                say("结果导出失败");
              }
            }}
          >
            导出结果和行动
          </button>
        </>
      )}
    </div>
  );
}
