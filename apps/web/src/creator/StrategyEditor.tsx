import {
  RESOURCE_NAMES,
  RESOURCES,
} from "../../../../packages/rules/src/data.ts";
import type { Resource } from "../../../../packages/rules/src/types.ts";
import {
  behaviorKinds,
  preferences,
  fallbacks,
  type BehaviorRule,
  type StrategyDef,
} from "../../../../packages/rules/src/mods/strategy.ts";
import { useEditing, Stepper } from "./fields.tsx";
const row = (
  kind: BehaviorRule["kind"],
  name: string,
  priority: number,
  prefer: BehaviorRule["prefer"],
): BehaviorRule => ({ name, kind, priority, score: 0, prefer });
export function StrategyEditor() {
  const { def, set, base } = useEditing();
  const v = def.strategy;
  function edit(next: Partial<StrategyDef>) {
    set("strategy", { ...v, ...next });
  }
  const update = (i: number, next: Partial<BehaviorRule>) =>
    edit({ rules: v?.rules.map((r, j) => (i === j ? { ...r, ...next } : r)) });
  const add = (rules: BehaviorRule[]) =>
    set(
      "strategy",
      v
        ? { ...v, rules: [...v.rules, ...rules] }
        : { fallback: "normal", limit: 8, rules },
    );
  const list = v?.rules ?? [];
  return (
    <details className="wide mk-overrides">
      <summary>人机行为 · {list.length} / 16</summary>
      <small>
        仅在本地试玩或本章战役手动开启。先比较优先级，再比较基础分与目标偏好加分，同分按种子选择。人机只看自己能看到的合法项。
      </small>
      <div className="mk-goto">
        <button
          type="button"
          disabled={list.length >= 16}
          onClick={() =>
            add([row("custom", "阶段 " + (list.length + 1), 1, "any")])
          }
        >
          ＋ 行为
        </button>
        <button
          type="button"
          disabled={list.length > 13}
          onClick={() =>
            add([
              { ...row("strike", "低耐久反击", 8, "strong"), hp: 3 },
              row("strike", "优先击破", 6, "weak"),
              row("move", "主动出击", 4, "far"),
            ])
          }
        >
          ＋ 首领转阶段
        </button>
      </div>
      {v && (
        <>
          <label>
            没有匹配指令
            <select
              value={v.fallback}
              onChange={(e) =>
                edit({ fallback: e.target.value as StrategyDef["fallback"] })
              }
            >
              {Object.entries(fallbacks).map(([k, s]) => (
                <option key={k} value={k}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label>
            每轮最多干预{" "}
            <Stepper
              label="每轮策略预算"
              min={1}
              max={32}
              value={v.limit}
              onChange={(limit) => edit({ limit })}
            />
          </label>
          <details>
            <summary>保留资源</summary>
            <small>
              仅限制明确标价的工坊行动，按调整后的费用核算。段落内额外扣款、系统行动及强制结算另计。
            </small>
            {RESOURCES.map((k) => (
              <label key={k}>
                {RESOURCE_NAMES[k]}{" "}
                <Stepper
                  label={"保留" + RESOURCE_NAMES[k]}
                  min={0}
                  max={999}
                  value={v.reserve?.[k] ?? 0}
                  onChange={(n) => edit({ reserve: { ...v.reserve, [k]: n } })}
                />
              </label>
            ))}
          </details>
          {list.map((r, i) => {
            const patch = (next: Partial<BehaviorRule>) => update(i, next);
            const custom = ["custom", "move", "strike"].includes(r.kind);
            return (
              <details
                key={i}
                className="mk-action"
                data-path={base + ".strategy.rules." + i}
              >
                <summary>
                  {i + 1} · {r.name} · {behaviorKinds[r.kind]} · 优先{" "}
                  {r.priority}
                </summary>
                <div className="mk-modifier">
                  <div>
                    <label>
                      阶段名称
                      <input
                        value={r.name}
                        maxLength={36}
                        onChange={(e) => patch({ name: e.target.value })}
                      />
                    </label>
                    <label>
                      行动类型
                      <select
                        value={r.kind}
                        onChange={(e) =>
                          patch({
                            kind: e.target.value as BehaviorRule["kind"],
                            command: undefined,
                            entity: undefined,
                            hp: undefined,
                          })
                        }
                      >
                        {Object.entries(behaviorKinds).map(([id, title]) => (
                          <option key={id} value={id}>
                            {title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      优先级
                      <input
                        type="number"
                        min={-99}
                        max={99}
                        value={r.priority}
                        onChange={(e) =>
                          patch({ priority: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label>
                      基础分
                      <input
                        type="number"
                        min={-999}
                        max={999}
                        value={r.score}
                        onChange={(e) =>
                          patch({ score: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label>
                      目标偏好
                      <select
                        value={r.prefer}
                        onChange={(e) =>
                          patch({
                            prefer: e.target.value as BehaviorRule["prefer"],
                            region: undefined,
                          })
                        }
                      >
                        {Object.entries(preferences).map(([id, title]) => (
                          <option key={id} value={id}>
                            {title}
                          </option>
                        ))}
                      </select>
                    </label>
                    {r.prefer === "region" && (
                      <label>
                        优先区域
                        <input
                          maxLength={36}
                          value={r.region ?? ""}
                          onChange={(e) =>
                            patch({ region: e.target.value || undefined })
                          }
                        />
                      </label>
                    )}
                    {custom && (
                      <>
                        <label>
                          具体行动
                          <select
                            value={r.command ?? ""}
                            onChange={(e) =>
                              patch({ command: e.target.value || undefined })
                            }
                          >
                            <option value="">不限</option>
                            {def.commands
                              ?.filter(
                                (c) =>
                                  r.kind === "custom" || c.unitOrder === r.kind,
                              )
                              .map((c) => (
                                <option value={c.id} key={c.id}>
                                  {c.label}
                                </option>
                              ))}
                          </select>
                        </label>
                        <label>
                          来源实体
                          <select
                            value={r.entity ?? ""}
                            onChange={(e) =>
                              patch({ entity: e.target.value || undefined })
                            }
                          >
                            <option value="">不限</option>
                            {def.entities?.map((c) => (
                              <option value={c.id} key={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          来源耐久不超过
                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={r.hp ?? ""}
                            placeholder="不限"
                            onChange={(e) =>
                              patch({
                                hp: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              })
                            }
                          />
                        </label>
                      </>
                    )}
                    {(["from", "through"] as const).map((k) => (
                      <label key={k}>
                        {k === "from" ? "开始回合" : "结束回合"}
                        <input
                          type="number"
                          min={1}
                          max={999}
                          value={r[k] ?? ""}
                          placeholder="不限"
                          onChange={(e) =>
                            patch({
                              [k]: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            })
                          }
                        />
                      </label>
                    ))}
                    <label>
                      额外阶段
                      <input
                        maxLength={36}
                        value={r.stage ?? ""}
                        placeholder="不限"
                        onChange={(e) =>
                          patch({ stage: e.target.value || undefined })
                        }
                      />
                    </label>
                    <label>
                      资源条件
                      <select
                        value={r.resource ?? ""}
                        onChange={(e) =>
                          patch({
                            resource: e.target.value
                              ? (e.target.value as Resource)
                              : undefined,
                            minimum: e.target.value ? 1 : undefined,
                          })
                        }
                      >
                        <option value="">不限</option>
                        {RESOURCES.map((k) => (
                          <option key={k} value={k}>
                            {RESOURCE_NAMES[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                    {r.resource && (
                      <label>
                        至少拥有
                        <input
                          type="number"
                          min={0}
                          max={999}
                          value={r.minimum ?? 0}
                          onChange={(e) =>
                            patch({ minimum: Number(e.target.value) })
                          }
                        />
                      </label>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    list.length === 1
                      ? set("strategy", undefined)
                      : edit({ rules: list.filter((_, j) => j !== i) })
                  }
                >
                  移除行为
                </button>
              </details>
            );
          })}
          <small>
            低耐久按 1000 减去耐久与护盾之和计分，最多扣
            999。高攻击按攻击力加分，近处按 1000
            减距离，远处按距离加分。玩家、区域命中加
            100。同一回合达到预算优先停手。战术移动与攻击需要先在自定义行动配置战术指令。
          </small>
        </>
      )}
    </details>
  );
}
