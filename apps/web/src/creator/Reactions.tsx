import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import {
  operations,
  type Reaction,
} from "../../../../packages/rules/src/mods/reactions.ts";
import { useEditing } from "./fields.tsx";

const blank = (): Reaction => ({
  name: "金券增益",
  event: "gain",
  resource: "cash",
  op: "percent",
  amount: 150,
  priority: 0,
});
export function Reactions() {
  const { def, set } = useEditing();
  const all = def.reactions ?? [];
  const states = (def.statuses ?? []).filter(
    (v) => !v.host || v.host === "player",
  );
  const store = (rows: Reaction[]) =>
    set("reactions", rows.length ? rows : undefined);
  return (
    <details className="wide mk-reactions">
      <summary>结算前规则 · {all.length}</summary>
      <div style={{ display: "grid", gap: 10 }}>
        <small>
          本卡启用后生效。默认影响全桌，指定状态可限制为持有者。优先级高的先执行，同一事件每条最多一次。只修改经过标准获得、支付或选定格移除步骤的效果。
        </small>
        {all.map((v, i) => {
          const update = (diff: Partial<Reaction>) =>
            store(all.map((x, n) => (n === i ? { ...x, ...diff } : x)));
          const resource = (field: "resource" | "into", label: string) => (
            <label>
              {label}{" "}
              <select
                value={v[field] ?? ""}
                onChange={(e) => update({ [field]: e.target.value })}
              >
                <option disabled value="">
                  请选择
                </option>
                {RESOURCES.map((id) => (
                  <option key={id} value={id}>
                    {RESOURCE_NAMES[id]}
                  </option>
                ))}
              </select>
            </label>
          );
          return (
            <fieldset
              key={i}
              style={{
                minWidth: 0,
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <legend>规则 {i + 1}</legend>
              <input
                maxLength={24}
                aria-label="规则名"
                value={v.name}
                onChange={(e) => update({ name: e.target.value })}
              />
              <label>
                时机{" "}
                <select
                  value={v.event}
                  onChange={(e) => {
                    const event = e.target.value as Reaction["event"];
                    update({
                      event,
                      op:
                        event === "gain"
                          ? "add"
                          : event === "pay"
                            ? "reduce"
                            : "cancel",
                      amount: 1,
                      into: undefined,
                    });
                  }}
                >
                  <option value="gain">获得前</option>
                  <option value="pay">支付前</option>
                  <option value="remove">移除影响力前</option>
                </select>
              </label>
              {v.event !== "remove" && resource("resource", "资源")}
              <label>
                处理{" "}
                <select
                  value={v.op}
                  onChange={(e) =>
                    update({
                      op: e.target.value as Reaction["op"],
                      amount: e.target.value === "percent" ? 150 : 1,
                      into: undefined,
                    })
                  }
                >
                  {Object.entries(operations[v.event] ?? {}).map(
                    ([key, name]) => (
                      <option value={key} key={key}>
                        {name}
                      </option>
                    ),
                  )}
                </select>
              </label>
              {v.op === "swap" && resource("into", "改成")}
              {["add", "percent", "reduce", "ask"].includes(v.op) && (
                <label>
                  {v.op === "percent"
                    ? "百分比"
                    : v.op === "ask"
                      ? "支付金券"
                      : "数量"}{" "}
                  <input
                    style={{ width: "5em" }}
                    type="number"
                    min={v.op === "add" ? -999 : 0}
                    max={999}
                    value={v.amount}
                    onChange={(e) => update({ amount: Number(e.target.value) })}
                  />
                </label>
              )}
              <label>
                适用对象{" "}
                <select
                  value={v.status ?? ""}
                  onChange={(e) =>
                    update({
                      status: e.target.value || undefined,
                      consume: undefined,
                    })
                  }
                >
                  <option value="">全桌</option>
                  {states.map((s) => (
                    <option key={s.name} value={s.name}>
                      有「{s.name}」的玩家
                    </option>
                  ))}
                </select>
              </label>
              {v.status && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!v.consume}
                    onChange={(e) => update({ consume: e.target.checked })}
                  />
                  触发消耗一层
                </label>
              )}
              {(["from", "until", "priority"] as const).map((key, j) => (
                <label key={key}>
                  {["开始回合", "截止回合", "优先级"][j]}{" "}
                  <input
                    type="number"
                    min={j === 2 ? -99 : 1}
                    max={99}
                    style={{ width: "4.7em" }}
                    value={v[key] ?? ""}
                    placeholder={["1", "99", "0"][j]}
                    onChange={(e) =>
                      update({
                        [key]:
                          e.target.value === "" && j !== 2
                            ? undefined
                            : Number(e.target.value),
                      })
                    }
                  />
                </label>
              ))}
              {v.event === "pay" && (
                <small>
                  仅减少实际扣款，不改变前置的支付资格和组合支付。直接扣款不经过本规则。
                </small>
              )}
              {v.event === "remove" && (
                <small>
                  仅保护他人用普通移除或指定移除针对你的影响力。自行支付、移动和替换照常结算。
                </small>
              )}
              {v.op === "later" && (
                <small>若本局没有下一回合，这笔收益不会发放。</small>
              )}
              <button
                type="button"
                onClick={() => store(all.filter((_, n) => n !== i))}
              >
                删除规则
              </button>
            </fieldset>
          );
        })}
        <button
          type="button"
          disabled={all.length >= 16}
          onClick={() => store([...all, blank()])}
        >
          添加结算前规则
        </button>
      </div>
    </details>
  );
}
