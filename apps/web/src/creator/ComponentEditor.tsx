import { useState } from "react";
import type { LogicComponent } from "../../../../packages/rules/src/mods/components.ts";
import {
  argTypes,
  type ArgType,
} from "../../../../packages/rules/src/mods/inputs.ts";
import { safeKey } from "../../../../packages/rules/src/mods/variable-data.ts";
import { useEditing } from "./fields.tsx";
import { ParameterEditor } from "./ParameterEditor.tsx";

export function ComponentEditor({ go }: { go: (path: string) => void }) {
  const { def, base, set, say } = useEditing();
  const rows = def.components ?? {};
  const available = Object.keys(def.parts ?? {}).filter(
    (n) => safeKey(n) && !Object.hasOwn(rows, n),
  );
  const [selected, select] = useState("");
  const part = available.includes(selected) ? selected : (available[0] ?? "");
  const write = (name: string, v: LogicComponent) =>
    set("components", { ...rows, [name]: v });
  function remove(name: string) {
    const calls = (v: unknown): boolean =>
      !!v &&
      typeof v === "object" &&
      (("do" in v && v.do === "invoke" && "name" in v && v.name === name) ||
        Object.values(v).some(calls));
    if (calls(def)) return say("尚有积木调用「" + name + "」，请先移除调用");
    const next = { ...rows };
    delete next[name];
    set("components", Object.keys(next).length ? next : undefined);
  }
  return (
    <details className="wide mk-reactions">
      <summary>逻辑组件 · {Object.keys(rows).length}</summary>
      <div className="mk-flow-config">
        <small>
          将公共段落设为组件，便可在「添加积木 →
          本卡组件」直接调用。组件只读取传入的参数和对局数据。用 at(args,
          '基础') 读取参数，也可用 args.基础。结果式在段落结束后计算。
        </small>
        {Object.entries(rows).map(([name, c]) => {
          const patch = (v: Partial<LogicComponent>) =>
            write(name, { ...c, ...v });
          return (
            <fieldset key={name} data-path={base + ".components." + name}>
              <legend>{name}</legend>
              <label>
                中文摘要
                <input
                  maxLength={80}
                  value={c.summary}
                  onChange={(e) => patch({ summary: e.target.value })}
                />
              </label>
              <label>
                组件版本
                <input
                  type="number"
                  value={c.version}
                  min={1}
                  max={9999}
                  onChange={(e) => patch({ version: +e.target.value })}
                />
              </label>
              <button type="button" onClick={() => go("parts." + name)}>
                编辑积木
              </button>
              <ParameterEditor
                args={c.args}
                change={(args) => patch({ args })}
              />
              <label>
                输出类型
                <select
                  value={c.output?.type ?? ""}
                  onChange={(e) =>
                    patch({
                      output: e.target.value
                        ? {
                            type: e.target.value as ArgType,
                            value: c.output?.value ?? "",
                          }
                        : undefined,
                    })
                  }
                >
                  <option value="">无返回值</option>
                  {Object.entries(argTypes).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              {c.output && (
                <label>
                  结果式
                  <input
                    placeholder="args.基础 + 2"
                    value={String(c.output.value ?? "")}
                    onChange={(e) =>
                      patch({
                        output: { type: c.output!.type, value: e.target.value },
                      })
                    }
                  />
                </label>
              )}
              <button type="button" onClick={() => remove(name)}>
                解除组件定义，保留段落
              </button>
            </fieldset>
          );
        })}
        <div className="mk-flow-arg">
          <select
            aria-label="转为组件的段落"
            value={part}
            onChange={(e) => select(e.target.value)}
          >
            {!part && <option value="">请先新建可用段落</option>}
            {available.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={!part || Object.keys(rows).length >= 32}
            onClick={() => write(part, { version: 1, summary: part })}
          >
            设为组件
          </button>
        </div>
        <small>
          在资产库收录「公共段落」里的组件，跨包可独立复制，或保留来源关联后手动升级、回退与解除关联。组件版本用于作者说明，与资产库的收录版本分开。
        </small>
      </div>
    </details>
  );
}
