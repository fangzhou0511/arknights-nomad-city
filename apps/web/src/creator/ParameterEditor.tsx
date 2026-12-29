import {
  argTypes,
  type Input,
  type ArgType,
} from "../../../../packages/rules/src/mods/inputs.ts";
import "./flow-config.css";
export function ParameterEditor({
  args = [],
  change,
}: {
  args?: Input[];
  change: (items: Input[]) => void;
}) {
  return (
    <div className="mk-flow-config">
      {args.map((a, i) => {
        const patch = (v: Partial<Input>) =>
          change(args.map((x, j) => (i === j ? { ...x, ...v } : x)));
        return (
          <div className="mk-flow-arg" key={i}>
            <label>
              参数名
              <input
                value={a.name}
                maxLength={24}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label>
              类型
              <select
                value={a.type}
                onChange={(e) =>
                  patch({ type: e.target.value as ArgType, initial: undefined })
                }
              >
                {Object.entries(argTypes).map(([k, v]) => (
                  <option value={k} key={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {["int", "text", "bool"].includes(a.type) && (
              <label>
                <input
                  type="checkbox"
                  checked={a.initial !== undefined}
                  onChange={(e) =>
                    patch({
                      initial: e.target.checked
                        ? a.type === "int"
                          ? 0
                          : a.type === "bool"
                            ? false
                            : ""
                        : undefined,
                    })
                  }
                />
                默认值
              </label>
            )}
            {a.initial !== undefined &&
              (a.type === "bool" ? (
                <select
                  aria-label="开关默认值"
                  value={String(a.initial)}
                  onChange={(e) =>
                    patch({ initial: e.target.value === "true" })
                  }
                >
                  <option value="true">开</option>
                  <option value="false">关</option>
                </select>
              ) : (
                <input
                  aria-label="参数默认值"
                  maxLength={160}
                  type={a.type === "int" ? "number" : "text"}
                  value={String(a.initial)}
                  onChange={(e) =>
                    patch({
                      initial:
                        a.type === "int" ? +e.target.value : e.target.value,
                    })
                  }
                />
              ))}
            <button
              type="button"
              onClick={() => change(args.filter((_, j) => j !== i))}
            >
              移除参数
            </button>
          </div>
        );
      })}
      <button
        type="button"
        disabled={args.length >= 8}
        onClick={() => change([...args, { name: "", type: "int" }])}
      >
        ＋ 参数
      </button>
    </div>
  );
}
