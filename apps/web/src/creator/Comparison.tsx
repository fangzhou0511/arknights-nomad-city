import { useRef, useEffect, useState } from "react";
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import { usePack } from "../card-packs.ts";
import { finishDraft } from "./draft-file.ts";
import { versionsOf, type Version } from "./versions.ts";
import { saveFile } from "./save-file.ts";
import {
  trial,
  stats,
  excluded,
  divergence,
  type Subject,
  type Pair,
  type Sample,
} from "./balance.ts";
import type { Setup } from "./bench.ts";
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
  onSeed: (seed: number) => void;
}) {
  const [versions, list] = useState<Version[]>([]),
    [selected, pick] = useState(0),
    [pairs, put] = useState<Pair[]>([]),
    [busy, setBusy] = useState(false),
    [message, say] = useState(""),
    [label, setLabel] = useState("");
  const token = useRef(0);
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
  async function run(count: number, first = setup.seed) {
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
        const ready = await finishDraft({ ...version.pack, cards: [card] });
        if (id !== token.current) return;
        other = { def: ready.cards[0], hash: usePack(ready) };
      }
      setLabel(
        version
          ? version.name + " · " + new Date(version.at).toLocaleString()
          : "当前版本",
      );
      for (let i = 0; i < count; i++) {
        const seed = first + i;
        const batch: Sample[] = [];
        for (const target of [other, { def, hash }]) {
          say(
            "第 " +
              (i + 1) +
              " / " +
              count +
              " 组 · 种子 " +
              seed +
              (batch.length ? " · 当前" : " · 对照"),
          );
          const gen = trial(target, { ...setup, seed });
          let start = performance.now();
          while (true) {
            if (id !== token.current) return;
            const next = gen.next();
            if (next.done) {
              batch.push(next.value);
              break;
            }
            if (performance.now() - start > 30) {
              await new Promise((r) => setTimeout(r, 0));
              start = performance.now();
            }
          }
        }
        put((prev) => [...prev, { a: batch[0], b: batch[1] }]);
      }
      say("已完成 " + count + " 组");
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
          这张卡暂无历史版本。回到创作台按 Ctrl+S 记下当前版本，修改后再来对比。
        </small>
      )}
      <p>
        从种子 {setup.seed}{" "}
        起，按相同设置各跑一次。人机不一定会用自制技能，结果仅供排查。
      </p>
      <div className="mk-bench-row">
        {[1, 5, 20].map((n) => (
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
                    {metrics.map(([name, get]) => {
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
          {pairs.map((pair, i) => {
            const { a, b } = pair;
            const step = divergence(pair);
            return (
              <details key={i}>
                <summary>
                  种子 {a.seed} · {excluded(pair) || "有效"} ·{" "}
                  {step ? "第 " + step + " 步分叉" : "行动相同"}
                </summary>
                {[a, b].map((s, j) => (
                  <p key={j}>
                    {j ? "当前" : "对照"} · {s.players} 人 · {s.moves.length} 步
                    · {s.status} {s.reason} · 触发 {s.triggers} 次 · 直接得分{" "}
                    {s.net.score ?? 0} · 首座 {s.score} 分
                  </p>
                ))}
                <div className="mk-bench-row">
                  <button disabled={busy} onClick={() => void run(1, a.seed)}>
                    重跑此组
                  </button>
                  <button disabled={busy} onClick={() => onSeed(a.seed)}>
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
                      setup: { ...setup, round: 1, rich: false },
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
