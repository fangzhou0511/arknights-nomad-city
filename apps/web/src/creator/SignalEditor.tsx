import type {
  SignalDef,
  TriggerDef,
} from "../../../../packages/rules/src/mods/signals.ts";
import { useEditing } from "./fields.tsx";
import { ParameterEditor } from "./ParameterEditor.tsx";

export function SignalEditor() {
  const { def, pack, set, base, goTo } = useEditing();
  const signals = def.signals ?? [],
    triggers = def.triggers ?? [];
  const write = (items: SignalDef[]) =>
    set("signals", items.length ? items : undefined);
  const respond = (items: TriggerDef[]) =>
    set("triggers", items.length ? items : undefined);
  const available = pack.cards
    .flatMap((card) =>
      (card.signals ?? [])
        .filter((d) => !d.private || card === def)
        .map((d) => d.name),
    )
    .filter(Boolean);
  const parts = Object.keys(def.parts ?? {});
  return (
    <details className="wide mk-reactions">
      <summary>
        事件与触发器 · {signals.length} 个事件 / {triggers.length} 项响应
      </summary>
      <div className="mk-flow-config">
        <small>
          在一张卡声明事件，其他卡可按名称响应。派发用「发出自定义事件」。前置响应按优先级从高到低执行，随后运行同名监听段落，最后运行后置响应。同级按启用顺序和表单顺序执行。
        </small>
        {signals.map((d, i) => {
          const patch = (v: Partial<SignalDef>) =>
            write(signals.map((x, j) => (i === j ? { ...x, ...v } : x)));
          return (
            <fieldset key={i} data-path={base + ".signals." + i}>
              <legend>事件 {i + 1}</legend>
              <label>
                全包唯一名称
                <input
                  value={d.name}
                  maxLength={24}
                  onChange={(e) => patch({ name: e.target.value })}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={!!d.private}
                  onChange={(e) =>
                    patch({ private: e.target.checked || undefined })
                  }
                />
                仅本卡收发
              </label>
              <button
                type="button"
                onClick={() => write(signals.filter((_, j) => i !== j))}
              >
                移除事件
              </button>
              <ParameterEditor
                args={d.args}
                change={(args) => patch({ args })}
              />
            </fieldset>
          );
        })}
        <button
          type="button"
          disabled={signals.length >= 16}
          onClick={() => write([...signals, { name: "" }])}
        >
          ＋ 定义事件
        </button>
        {triggers.map((t, i) => {
          const patch = (v: Partial<TriggerDef>) =>
            respond(triggers.map((x, j) => (i === j ? { ...x, ...v } : x)));
          return (
            <fieldset key={i} data-path={base + ".triggers." + i}>
              <legend>响应 {i + 1}</legend>
              <label>
                监听
                <select
                  value={t.event}
                  onChange={(e) => patch({ event: e.target.value })}
                >
                  {!available.includes(t.event) && (
                    <option value={t.event} disabled>
                      {t.event ? "失效 · " + t.event : "请选择事件"}
                    </option>
                  )}
                  {available.map((n, j) => (
                    <option key={j}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                时机
                <select
                  value={t.phase}
                  onChange={(e) =>
                    patch(
                      e.target.value === "before"
                        ? { phase: "before" }
                        : { phase: "after", effect: "run", reason: undefined },
                    )
                  }
                >
                  <option value="before">发生前</option>
                  <option value="after">发生后</option>
                </select>
              </label>
              {t.phase === "before" && (
                <label>
                  处理方式
                  <select
                    value={t.effect ?? "run"}
                    onChange={(e) =>
                      patch({ effect: e.target.value as TriggerDef["effect"] })
                    }
                  >
                    <option value="run">照常继续</option>
                    <option value="cancel">取消后续响应</option>
                    <option value="replace">替代原事件</option>
                  </select>
                </label>
              )}
              <label>
                段落
                <select
                  value={t.part}
                  onChange={(e) => patch({ part: e.target.value })}
                >
                  {!parts.includes(t.part) && (
                    <option value={t.part} disabled>
                      {t.part ? "失效 · " + t.part : "请选择段落"}
                    </option>
                  )}
                  {parts.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              {goTo && parts.includes(t.part) && (
                <button
                  type="button"
                  onClick={() => goTo(base + ".parts." + t.part)}
                >
                  编辑段落
                </button>
              )}
              <label>
                优先级
                <input
                  type="number"
                  min={-99}
                  max={99}
                  value={t.priority ?? 0}
                  onChange={(e) => patch({ priority: +e.target.value })}
                />
              </label>
              <label>
                每人每回合上限
                <input
                  type="number"
                  placeholder="不限"
                  min={1}
                  max={99}
                  value={t.limit ?? ""}
                  onChange={(e) =>
                    patch({
                      limit: e.target.value ? +e.target.value : undefined,
                    })
                  }
                />
              </label>
              <label>
                条件式
                <input
                  placeholder="param > 0"
                  value={String(t.when ?? "")}
                  onChange={(e) => patch({ when: e.target.value || undefined })}
                />
              </label>
              {t.effect && t.effect !== "run" && (
                <>
                  <label>
                    原因
                    <input
                      maxLength={80}
                      value={t.reason ?? ""}
                      onChange={(e) =>
                        patch({ reason: e.target.value || undefined })
                      }
                    />
                  </label>
                  <small>
                    先执行本响应的段落。
                    {t.effect === "replace"
                      ? "跳过其余前置和原事件，继续后置响应。"
                      : "本次事件的其他响应全部跳过。"}
                    已完成的费用不会退回。
                  </small>
                </>
              )}
              <button
                type="button"
                onClick={() => respond(triggers.filter((_, j) => i !== j))}
              >
                移除响应
              </button>
            </fieldset>
          );
        })}
        <button
          type="button"
          disabled={triggers.length >= 24 || !available.length || !parts.length}
          onClick={() =>
            respond([
              ...triggers,
              { event: available[0], phase: "after", part: parts[0] },
            ])
          }
        >
          ＋ 添加响应
        </button>
        <small>
          {!available.length
            ? "请先定义事件。"
            : !parts.length
              ? "请先添加公共段落。"
              : ""}
          用 at(eventData, '货物') 读取参数，eventSource 为发送模块，eventActor
          为发起玩家。私有事件的公开效果仍会展示，请勿在公开消息中写入私密数据。
        </small>
      </div>
    </details>
  );
}
