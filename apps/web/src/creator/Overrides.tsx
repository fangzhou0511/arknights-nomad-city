import { useState } from "react";
import {
  orderRules,
  modes,
  limits,
  ruleKeys,
  type OverrideDef,
  type RuleKey,
} from "../../../../packages/rules/src/mods/overrides.ts";
import { useEditing, Stepper } from "./fields.tsx";
import { RuleLedger } from "./RuleLedger.tsx";
const keys = Object.keys(ruleKeys) as RuleKey[];
export function Overrides() {
  const { pack, def, set } = useEditing();
  const list = def.overrides ?? [];
  const [key, pick] = useState<RuleKey>("move");
  const [all, include] = useState(false);
  const write = (values: OverrideDef[]) =>
    set("overrides", values.length ? values : undefined);
  const sources = orderRules(
    (all ? pack.cards : [def]).flatMap((c) =>
      (c.overrides ?? []).map((v, index) => ({ ...v, index, module: c.id })),
    ),
  );
  return (
    <details className="wide mk-overrides">
      <summary>规则覆盖 · {list.length} / 16</summary>
      <p>
        留空条件作用于全桌。按设值、增减、乘法、除法向下取整、上下限结算。同组只取优先级最高的有效项，同级按模块编号和条目顺序。
      </p>
      <div className="mk-goto">
        <select
          aria-label="覆盖目标"
          value={key}
          onChange={(e) => pick(e.target.value as RuleKey)}
        >
          {keys.map((k) => (
            <option key={k} value={k}>
              {ruleKeys[k][0]}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={list.length >= 16}
          onClick={() =>
            write([
              ...list,
              { key, mode: "set", priority: 0, value: ruleKeys[key][3] },
            ])
          }
        >
          添加覆盖
        </button>
      </div>
      {list.map((v, i) => {
        const patch = (p: Partial<OverrideDef>) =>
          write(list.map((row, j) => (j === i ? { ...v, ...p } : row)));
        const [label, min, max] = ruleKeys[v.key];
        const [low, high] = limits(v.key, v.mode);
        const gear = [
          ...new Set(
            (def.entities ?? [])
              .filter((d) => !v.type || d.id === v.type)
              .flatMap((d) => d.tactics?.gear?.map((g) => g.name) ?? []),
          ),
        ];
        return (
          <fieldset key={i + "-" + v.key}>
            <legend>
              {i + 1} · {label}（{min}～{max}）
            </legend>
            <select
              aria-label="运算"
              value={v.mode}
              onChange={(e) => {
                const mode = e.target.value as OverrideDef["mode"];
                const [a, b] = limits(v.key, mode);
                patch({
                  mode,
                  value: Math.max(
                    a,
                    Math.min(
                      b,
                      ["mul", "div"].includes(mode)
                        ? 1
                        : mode === "add"
                          ? 0
                          : v.value,
                    ),
                  ),
                });
              }}
            >
              {Object.entries(modes).map(([id, title]) => (
                <option value={id} key={id}>
                  {title}
                </option>
              ))}
            </select>
            <Stepper
              label={label}
              value={v.value}
              min={low}
              max={high}
              onChange={(value) => patch({ value })}
            />
            <label>
              优先级{" "}
              <Stepper
                value={v.priority}
                label="优先级"
                min={-99}
                max={99}
                onChange={(priority) => patch({ priority })}
              />
            </label>
            <label>
              互斥组{" "}
              <input
                value={v.group ?? ""}
                placeholder="可留空"
                maxLength={20}
                onChange={(e) => patch({ group: e.target.value || undefined })}
              />
            </label>
            <details className="mk-modifier">
              <summary>
                来源、对象与期限 · {v.source || v.flag || "默认"}
                {v.from || v.through
                  ? " · 第 " +
                    (v.from ?? 1) +
                    "～" +
                    (v.through ?? "末") +
                    " 回合"
                  : ""}
              </summary>
              <div>
                <label>
                  来源说明
                  <input
                    maxLength={60}
                    value={v.source ?? ""}
                    onChange={(e) =>
                      patch({ source: e.target.value || undefined })
                    }
                    placeholder="如 雨天泥泞"
                  />
                </label>
                <label>
                  开关名称
                  <input
                    maxLength={24}
                    value={v.flag ?? ""}
                    onChange={(e) =>
                      patch({ flag: e.target.value || undefined })
                    }
                    placeholder="默认常开"
                  />
                </label>
                {(["from", "through"] as const).map((k) => (
                  <label key={k}>
                    {k === "from" ? "开始回合" : "结束回合"}
                    <input
                      type="number"
                      min={1}
                      max={999}
                      placeholder="不限"
                      value={v[k] ?? ""}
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
                {v.key !== "finish" && (
                  <>
                    <label>
                      玩家
                      <select
                        value={v.seat ?? ""}
                        onChange={(e) =>
                          patch({
                            seat: e.target.value
                              ? Number(e.target.value)
                              : undefined,
                          })
                        }
                      >
                        <option value="">不限</option>
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option value={n} key={n}>
                            座位 {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {v.key === "unitStep" ? "途经区域" : "所在区域"}
                      <input
                        maxLength={60}
                        placeholder="不限"
                        value={v.region ?? ""}
                        onChange={(e) =>
                          patch({ region: e.target.value || undefined })
                        }
                      />
                    </label>
                    <label>
                      实体阵营
                      <input
                        maxLength={16}
                        placeholder="不限"
                        value={v.faction ?? ""}
                        onChange={(e) =>
                          patch({ faction: e.target.value || undefined })
                        }
                      />
                    </label>
                    <label>
                      本卡实体
                      <select
                        value={v.type ?? ""}
                        onChange={(e) =>
                          patch({
                            type: e.target.value || undefined,
                            gear: undefined,
                          })
                        }
                      >
                        <option value="">不限</option>
                        {(def.entities ?? []).map((d) => (
                          <option value={d.id} key={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      穿戴装备
                      <select
                        value={v.gear ?? ""}
                        onChange={(e) =>
                          patch({ gear: e.target.value || undefined })
                        }
                      >
                        <option value="">不限</option>
                        {gear.map((g) => (
                          <option key={g}>{g}</option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </div>
              <small>
                填写开关名时，需用本卡的「启停动态规则」开启。条件全部满足才生效。实体规则检查实例，玩家规则检查所属实体，卸装后下次查询即失效。次数类规则在分配次数时生效。
              </small>
              {v.key === "commandCash" && (
                <small>
                  仅调整原本标有金券价格的自定义行动，单个来源逐一计算。
                </small>
              )}
            </details>
            <button
              type="button"
              onClick={() => write(list.filter((_, j) => i !== j))}
            >
              移除
            </button>
            {v.key === "finish" && (
              <small>
                0 表示关闭。达到后在回合末按原有排名和合作目标结算。
              </small>
            )}
            {v.key === "replace" && (
              <small>0 表示关闭。每次建设最多替代 12 份，仍可选原付法。</small>
            )}
            {v.key === "hand" && (
              <small>
                回合初回收后从手牌末尾弃掉超额普通角色，附属与额外角色除外。
              </small>
            )}
            {v.key === "capacity" && (
              <small>
                仅开放前若干普通空格，保留已有建筑、叠建和特殊位置。
              </small>
            )}
          </fieldset>
        );
      })}
      <label>
        <input
          type="checkbox"
          checked={all}
          onChange={(e) => include(e.target.checked)}
        />{" "}
        模拟同时启用本包所有模块
      </label>
      <small>按标准对局估算，实际启用组合见对局的规则明细。</small>
      {sources.length > 0 && <RuleLedger sources={sources} />}
    </details>
  );
}
