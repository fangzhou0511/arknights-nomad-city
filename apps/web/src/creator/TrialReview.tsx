import { useEffect, useState } from "react";
import {
  RESOURCE_NAMES,
  RESOURCES,
} from "../../../../packages/rules/src/data.ts";
import {
  applyCommand,
  getLegalActions,
} from "../../../../packages/rules/src/engine.ts";
import { loadedPack } from "../../../../packages/rules/src/mods/register.ts";
import { createBench, redeal, settled, type Setup } from "./bench.ts";
import {
  stats,
  divergence,
  excluded,
  type Sample,
  type Pair,
} from "./balance.ts";

const mean = (values: number[]) =>
  String(Number((stats(values)?.mean ?? 0).toFixed(2)));
export function KeyFigures({ valid }: { valid: Pair[] }) {
  const byScenario = new Map<string, Pair[]>();
  for (const p of valid) {
    const key =
      p.a.players +
      " 人 · " +
      (p.a.target === undefined
        ? "默认发牌"
        : "第 " + (p.a.target + 1) + " 座");
    const group = byScenario.get(key) ?? [];
    group.push(p);
    byScenario.set(key, group);
  }
  function cost(s: "a" | "b") {
    const side = valid.map((p) => p[s]);
    return (
      RESOURCES.flatMap((r) => {
        const add = mean(side.map((v) => v.received?.[r] ?? 0)),
          use = mean(side.map((v) => v.spent?.[r] ?? 0));
        return add === "0" && use === "0"
          ? []
          : [RESOURCE_NAMES[r] + " +" + add + " / −" + use];
      }).join("，") || "无记录"
    );
  }
  return (
    <details>
      <summary>人数、座位与资源收支</summary>
      <p>每局平均直接收入 / 支出（整桌）</p>
      <p>对照　{cost("a")}</p>
      <p>当前　{cost("b")}</p>
      {[...byScenario].map(([key, group]) => {
        const lines = (s: "a" | "b") => {
          const side = group.map((p) => p[s]);
          const finals = side.flatMap((v) =>
            v.partial ? [] : [v.targetScore ?? v.score],
          );
          return (
            "触发局占 " +
            mean(side.map((v) => (v.triggers ? 100 : 0))) +
            "% · 平均触发 " +
            mean(side.map((v) => v.triggers)) +
            " 次" +
            (finals.length
              ? " · " +
                (side[0].target === undefined ? "首座" : "指定座") +
                "终局均分 " +
                mean(finals) +
                "（" +
                finals.length +
                " 局）"
              : "")
          );
        };
        return (
          <div key={key}>
            <b>
              {key} · {group.length} 组
            </b>
            <p>
              对照　{lines("a")}
              <br />
              当前　{lines("b")}
            </p>
          </div>
        );
      })}
    </details>
  );
}
type Frame = { title: string; changes: string; log: string };
async function frames(
  sample: Sample,
  card: string,
  setup: Setup,
  cancel: () => boolean,
) {
  const def = loadedPack(sample.hash)?.cards.find((c) => c.id === card);
  if (!def) throw Error("当前页面缺少对应版本，请重新对比");
  let g = createBench(def, sample.hash, {
      ...setup,
      seed: sample.seed,
      round: 1,
      rich: false,
    }),
    dealt = 1;
  const result: Frame[] = [];
  let tick = performance.now();
  for (const { id, command } of sample.moves) {
    if (cancel()) break;
    if (g.phase === "actions" && settled(g) && dealt < g.round) {
      dealt = g.round;
      g = redeal(g, def, sample.hash, setup);
    }
    const actor = g.players.find((p) => p.id === id);
    const label = getLegalActions(g, id).find(
      (v) => JSON.stringify(v.command) === JSON.stringify(command),
    )?.label;
    const title =
      "第 " +
      g.round +
      " 回合 · " +
      (actor?.name ?? id) +
      " · " +
      (label ?? command.type);
    try {
      const next = applyCommand(g, id, command);
      const changes = next.players.flatMap((player) => {
        const before = g.players.find((p) => p.id === player.id);
        if (!before) return [];
        const values = RESOURCES.flatMap((r) => {
          const n = player.wallet[r] - before.wallet[r];
          return n ? [RESOURCE_NAMES[r] + (n > 0 ? "+" : "") + n] : [];
        });
        return values.length ? [player.name + " " + values.join("、")] : [];
      });
      result.push({
        title,
        changes: changes.join("，") || "没有资源变化",
        log: next.log
          .slice(g.log.length)
          .slice(-3)
          .map((line) => line.text)
          .join(" · "),
      });
      g = next;
    } catch (e) {
      result.push({ title, changes: "重演在此中断", log: String(e) });
      break;
    }
    if (performance.now() - tick > 20) {
      await new Promise((r) => setTimeout(r, 0));
      tick = performance.now();
    }
  }
  return result;
}
export function PairReplay({
  pair,
  setup,
  card,
}: {
  pair: Pair;
  setup: Setup;
  card: string;
}) {
  const first =
    divergence(pair) ||
    (excluded(pair) ? Math.max(pair.a.moves.length, pair.b.moves.length) : 1);
  const [at, jump] = useState(Math.max(1, first));
  const [logs, show] = useState<Frame[][]>();
  const [error, say] = useState("");
  useEffect(() => {
    let closed = false;
    void Promise.all(
      [pair.a, pair.b].map((s) => frames(s, card, setup, () => closed)),
    )
      .then((v) => {
        if (!closed) show(v);
      })
      .catch((e) => {
        if (!closed) say(String(e));
      });
    return () => {
      closed = true;
    };
  }, [pair, setup, card]);
  if (error) return <p role="alert">{error}</p>;
  if (!logs) return <p>正在按行动记录重演…</p>;
  const n = Math.max(...logs.map((v) => v.length));
  if (!n) return <p>开局即停止，没有可重演的行动。</p>;
  const step = Math.min(n, at);
  return (
    <section style={{ overflowWrap: "anywhere" }}>
      <div className="mk-bench-row">
        <button disabled={step <= 1} onClick={() => jump(step - 1)}>
          上一步
        </button>
        <button onClick={() => jump(Math.max(1, first))}>
          {divergence(pair) ? "回到分叉" : "回到定位步"}
        </button>
        <button disabled={step >= n} onClick={() => jump(step + 1)}>
          下一步
        </button>
      </div>
      <label>
        第 {step} / {n} 步
        <input
          style={{ width: "100%" }}
          type="range"
          min={1}
          max={n}
          value={step}
          onChange={(e) => jump(Number(e.target.value))}
        />
      </label>
      {logs.map((rows, i) => {
        const row = rows[step - 1];
        return (
          <p key={i}>
            <b>
              {i ? "当前" : "对照"} · {row?.title ?? "本侧无此步"}
            </b>
            {row && (
              <>
                <br />
                {row.changes}
                <br />
                {row.log}
              </>
            )}
          </p>
        );
      })}
    </section>
  );
}
