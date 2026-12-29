import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type { CommandDef } from "../../../../packages/rules/src/mods/commands.ts";
import { TargetEditor } from "./TargetEditor.tsx";
import { useEditing } from "./fields.tsx";
import { freeId } from "./model.ts";

export function Commands() {
  const { def, set, goTo, base } = useEditing();
  const rows = def.commands ?? [];
  const write = (next: CommandDef[]) =>
    set("commands", next.length ? next : undefined);
  const cards = [
    ...(def.roles ?? []),
    ...(def.facilities ?? []),
    ...(def.patterns ?? []),
    ...(def.company ? [def.company] : []),
    ...(def.expert ? [def.expert] : []),
  ];
  const sources = [
    { type: "", id: "", name: "所有玩家" },
    ...cards.map((c) => ({ type: "card", id: c.id, name: "牌 · " + c.name })),
    ...(def.statuses ?? []).map((s) => ({
      type: "status",
      id: s.name,
      name: "状态 · " + s.name,
    })),
    ...(def.entities ?? []).map((e) => ({
      type: "entity",
      id: e.id,
      name: "实体 · " + e.name,
    })),
  ];
  const costs = [
    ...RESOURCES.map((id) => ({ id, name: RESOURCE_NAMES[id] })),
    ...(def.economy?.goods ?? []),
  ];
  const parts = Object.keys(def.parts ?? {});
  return (
    <details className="wide mk-reactions">
      <summary>自定义行动 · {rows.length}</summary>
      <div style={{ display: "grid", gap: 10 }}>
        <small>
          来源须为公开选中的角色、常驻角色、已建成的设施、已宣告图案、已合作企业、自己的企业家、持有的状态或己方及中立实体。启用战术的实体逐个计次和冷却，其他来源由同一玩家共用。战术指令已执行移动或攻击，段落仅填后续效果。
        </small>
        {rows.map((row, index) => {
          const change = (v: Partial<CommandDef>) =>
            write(rows.map((old, i) => (index === i ? { ...old, ...v } : old)));
          const source =
            row.card !== undefined
              ? "card:" + row.card
              : row.status !== undefined
                ? "status:" + row.status
                : row.entity !== undefined
                  ? "entity:" + row.entity
                  : ":";
          const charge = (id: string, n: number) => {
            const cost = { ...row.cost };
            if (n) cost[id] = n;
            else delete cost[id];
            change({ cost: Object.keys(cost).length ? cost : undefined });
          };
          return (
            <fieldset
              key={index}
              data-path={base + ".commands." + index}
              style={{ display: "flex", flexWrap: "wrap", gap: 8, minWidth: 0 }}
            >
              <legend>
                {index + 1} · {row.icon} {row.label}
              </legend>
              <label>
                编号{" "}
                <input
                  value={row.id}
                  maxLength={32}
                  onChange={(e) => change({ id: e.target.value })}
                />
              </label>
              <label>
                名称{" "}
                <input
                  value={row.label}
                  maxLength={24}
                  onChange={(e) => change({ label: e.target.value })}
                />
              </label>
              <label>
                图标{" "}
                <input
                  value={row.icon ?? ""}
                  size={5}
                  maxLength={6}
                  placeholder="✚"
                  onChange={(e) =>
                    change({ icon: e.target.value || undefined })
                  }
                />
              </label>
              <label>
                来源{" "}
                <select
                  value={source}
                  onChange={(e) => {
                    const [type, id] = e.target.value.split(":");
                    change({
                      card: type === "card" ? id : undefined,
                      status: type === "status" ? id : undefined,
                      entity: type === "entity" ? id : undefined,
                      unitOrder: undefined,
                    });
                  }}
                >
                  {!sources.some((v) => v.type + ":" + v.id === source) && (
                    <option value={source} disabled>
                      原来源已移除
                    </option>
                  )}
                  {sources.map((v) => (
                    <option
                      key={v.type + ":" + v.id}
                      value={v.type + ":" + v.id}
                    >
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                时机{" "}
                <select
                  value={row.timing}
                  onChange={(e) =>
                    change({ timing: e.target.value as CommandDef["timing"] })
                  }
                >
                  <option value="main">主要行动</option>
                  <option value="quick">快速行动</option>
                  <option value="free">免费行动</option>
                </select>
              </label>
              {(row.unitOrder ||
                def.entities?.some(
                  (v) => v.id === row.entity && v.tactics,
                )) && (
                <label>
                  战术指令{" "}
                  <select
                    value={row.unitOrder ?? ""}
                    onChange={(e) => {
                      const mode = e.target.value;
                      if (mode === "move" || mode === "strike")
                        change({
                          unitOrder: mode,
                          target: undefined,
                          selector: {
                            kind: mode === "move" ? "node" : "entity",
                          },
                        });
                      else change({ unitOrder: undefined });
                    }}
                  >
                    <option value="">仅运行段落</option>
                    <option value="move">沿路移动后执行段落</option>
                    <option value="strike">攻击后执行段落</option>
                  </select>
                </label>
              )}
              <TargetEditor row={row} change={change} />
              <label>
                限制{" "}
                <select
                  value={row.per}
                  onChange={(e) =>
                    change({ per: e.target.value as CommandDef["per"] })
                  }
                >
                  <option value="turn">每次轮到我</option>
                  <option value="round">每回合</option>
                  <option value="game">每局</option>
                </select>{" "}
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={row.limit}
                  onChange={(e) => change({ limit: +e.target.value })}
                />{" "}
                次
              </label>
              <label>
                冷却{" "}
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={row.cooldown ?? 0}
                  onChange={(e) => change({ cooldown: +e.target.value })}
                />{" "}
                回合
              </label>
              <label>
                不可用时{" "}
                <select
                  value={row.visible ?? "ready"}
                  onChange={(e) =>
                    change({ visible: e.target.value as CommandDef["visible"] })
                  }
                >
                  <option value="ready">隐藏</option>
                  <option value="explain">显示原因</option>
                </select>
              </label>
              {row.visible === "explain" && (
                <label>
                  补充说明{" "}
                  <input
                    value={row.reason ?? ""}
                    maxLength={80}
                    onChange={(e) =>
                      change({ reason: e.target.value || undefined })
                    }
                  />
                </label>
              )}
              <label>
                执行段落{" "}
                <select
                  value={row.part}
                  onChange={(e) => change({ part: e.target.value })}
                >
                  <option disabled value="">
                    {parts.length ? "请选择" : "请先新建段落"}
                  </option>
                  {row.part && !parts.includes(row.part) && (
                    <option disabled value={row.part}>
                      原段落已移除
                    </option>
                  )}
                  {parts.map((part) => (
                    <option key={part}>{part}</option>
                  ))}
                </select>
              </label>
              {goTo && parts.includes(row.part) && (
                <button
                  type="button"
                  onClick={() => goTo(base + ".parts." + row.part)}
                >
                  编辑段落
                </button>
              )}
              <details style={{ width: "100%" }}>
                <summary>
                  资源费用 · {Object.keys(row.cost ?? {}).length} 种
                </summary>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {costs.map((g) => (
                    <label key={g.id}>
                      {g.name}{" "}
                      <input
                        type="number"
                        min={0}
                        max={999}
                        value={row.cost?.[g.id] ?? 0}
                        onChange={(e) => charge(g.id, +e.target.value)}
                      />
                    </label>
                  ))}
                </div>
                <small>
                  填 0
                  表示不收费。含自定义货币时按组合费用直接支付，不能用角色标记代付。
                </small>
              </details>
              <button
                type="button"
                onClick={() => write(rows.filter((_, i) => i !== index))}
              >
                删除行动
              </button>
            </fieldset>
          );
        })}
        <button
          type="button"
          disabled={rows.length >= 16}
          onClick={() =>
            write([
              ...rows,
              {
                id: freeId("action", new Set(rows.map((v) => v.id))),
                label: "新行动",
                timing: "quick",
                limit: 1,
                per: "turn",
                card: cards[0]?.id,
                part: parts[0] ?? "",
              },
            ])
          }
        >
          添加行动
        </button>
        <small>
          段落中用 commandTarget 或 param 读取首个目标编号，用 commandHost
          读取来源编号、设施格或状态宿主，用 commandId 区分行动。冷却 1
          表示下一回合可用。免费行动不消耗主要行动，也不触发快速行动事件，仍会支付设置的费用。
        </small>
      </div>
    </details>
  );
}
