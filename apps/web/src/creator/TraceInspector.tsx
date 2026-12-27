import { useState } from "react";
import {
  RESOURCE_NAMES,
  RESOURCES,
} from "../../../../packages/rules/src/data.ts";
import { moduleId } from "../../../../packages/rules/src/mods/register.ts";
import {
  holder,
  storedValue,
  valueError,
  variableHome,
} from "../../../../packages/rules/src/mods/variables.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { Preview } from "./DebugAction.tsx";
import { at } from "./model.ts";
import "./trace-inspector.css";

type Fork = ReturnType<Preview["fork"]>;
export function TraceInspector({
  preview,
  def,
  hash,
  fork,
  compare,
  i,
  seek,
  local,
}: {
  preview: Preview;
  def: ModuleDef;
  hash: string;
  fork?: Fork;
  compare: (value?: Fork) => void;
  i: number;
  seek: (value: number) => void;
  local: boolean;
}) {
  const [watch, filter] = useState("");
  const [pins, pin] = useState<string[]>([]);
  const [focus, select] = useState("cash");
  const [value, input] = useState("");
  const [note, tell] = useState("");
  const run = fork ?? preview;
  const { row, before } = run.frames[i];
  const after = run.frames[i + 1]?.before ?? run.end;
  const stack = row.stack ?? [row.path];
  const raw = local ? at(def, row.path) : undefined;
  const cond = row.block === "if" ? raw?.if : raw?.when;
  const until = (depth: number) =>
    run.frames.findIndex(
      ({ row: r }, j) =>
        j > i && ((r.stack?.length ?? 1) <= depth || r.module !== row.module),
    );
  const over = until(stack.length),
    out = until(stack.length - 1);
  const counters = [
    ...new Set([...pins, ...before.keys(), ...after.keys()]),
  ].filter((k) => pins.includes(k) || k.includes(watch.trim()));
  const variables = Object.entries(def.zones ?? {}).filter(
    ([, z]) => z.variable && z.see !== "self",
  );
  const edit = () => {
    try {
      if (!value.trim()) throw Error("请先输入试算值");
      let problem = "";
      const copy = preview.fork(i, (game) => {
        try {
          const p = game.players.find((v) => v.name === row.actor);
          if (!p) throw Error("找不到当前执行席位");
          const resource = RESOURCES.find((r) => r === focus);
          if (resource) {
            const n = Number(value);
            if (!Number.isSafeInteger(n) || n < 0 || n > 9999)
              throw Error("资源试算限 0～9999 的整数");
            p.wallet[resource] = n;
          } else {
            const key = focus.slice(2);
            const zone = def.zones?.[key],
              v = zone?.variable;
            if (!v || zone.see === "self") throw Error("请选择公开变量");
            const module = moduleId(hash, def.id);
            const next = JSON.parse(value);
            const why = valueError(v, next, game, module);
            if (why) throw Error(why);
            const owner = holder(game, p, v);
            ((owner.fanState ??= {})[variableHome(game, module, key, v)] ??=
              {})[key] = storedValue(game, v, next);
          }
        } catch (e) {
          problem = e instanceof Error ? e.message : "值无效";
        }
      });
      if (problem) throw Error(problem);
      compare(copy);
      tell(
        "已在第 " + (i + 1) + " 块之前改值并从原行动重算。只读副本不会入档。",
      );
    } catch (e) {
      tell(e instanceof Error ? e.message : "无法复制这一步");
    }
  };
  return (
    <section className="mk-trace-inspector">
      <div className="mk-bench-row">
        <button
          type="button"
          disabled={!run.frames[i + 1]}
          onClick={() => seek(i + 1)}
        >
          单步进入
        </button>
        <button type="button" disabled={over < 0} onClick={() => seek(over)}>
          跨过
        </button>
        <button type="button" disabled={out < 0} onClick={() => seek(out)}>
          跳出
        </button>
        <select
          aria-label="跳到记录"
          value={i}
          onChange={(e) => seek(+e.target.value)}
        >
          {run.frames.map(({ row: r }, n) => (
            <option key={n} value={n}>
              {n + 1} · {r.card} · {r.path} · {r.note.slice(0, 25)}
            </option>
          ))}
        </select>
      </div>
      <div className="mk-trace-stack">
        <strong>
          {fork ? "副本" : "原行动"} · {row.card}
        </strong>
        {stack.map((p, n) => (
          <span key={n}> › {p}</span>
        ))}
      </div>
      {cond != null && (
        <div>
          条件应成立 · <code>{String(cond)}</code>　
          {row.comparisons?.length
            ? "实际比较 " + row.comparisons.join("，")
            : "请结合分支结果查看"}
        </div>
      )}
      {!!row.direct && (
        <div>
          直接收支　
          {RESOURCES.filter((k) => !!row.direct?.[k])
            .map((k) => RESOURCE_NAMES[k] + " " + row.direct![k])
            .join(" · ") || "无"}
        </div>
      )}
      <details>
        <summary>观察公开变量与费用 · 固定 {pins.length} 项</summary>
        <input
          type="search"
          value={watch}
          onChange={(e) => filter(e.target.value)}
          aria-label="查找观察值"
          placeholder="输入资源或变量名"
        />
        <div className="mk-trace-counters">
          {counters.map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={pins.includes(k)}
              onClick={() =>
                pin(
                  pins.includes(k) ? pins.filter((v) => v !== k) : [...pins, k],
                )
              }
            >
              <span>
                {pins.includes(k) ? "★ " : "☆ "}
                {k}
              </span>
              <span>
                {before.get(k) ?? "—"} → {after.get(k) ?? "—"}
              </span>
            </button>
          ))}
        </div>
      </details>
      {fork ? (
        <>
          <b>副本 · {fork.note || "本次指令已结算"}</b>
          <button
            type="button"
            onClick={() => {
              compare(undefined);
              seek(preview.cursor);
              tell("");
            }}
          >
            丢弃副本，回原断点
          </button>
        </>
      ) : (
        local && (
          <details>
            <summary>复制现场，改值试算</summary>
            <small>
              修改当前执行者 {row.actor} 的一项公开值。结构值填
              JSON，文本加双引号。从同一行动和随机状态开始，在当前积木前写入，遇到新选择停止。
            </small>
            <div className="mk-bench-row">
              <select
                value={focus}
                onChange={(e) => {
                  select(e.target.value);
                  input("");
                }}
                aria-label="试算项目"
              >
                {RESOURCES.map((k) => (
                  <option key={k} value={k}>
                    {RESOURCE_NAMES[k]}
                  </option>
                ))}
                {variables.map(([key, z]) => (
                  <option key={key} value={"z:" + key}>
                    {z.label || key} · {key}
                  </option>
                ))}
              </select>
              <input
                value={value}
                maxLength={2000}
                onChange={(e) => input(e.target.value)}
                aria-label="试算值"
                placeholder="副本中的值"
              />
              <button type="button" onClick={edit}>
                复制并重算
              </button>
            </div>
          </details>
        )
      )}
      {note && <small role="status">{note}</small>}
    </section>
  );
}
