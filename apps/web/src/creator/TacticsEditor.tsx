import {
  orders,
  tacticalError,
  type Tactics,
  type Gear,
} from "../../../../packages/rules/src/mods/march.ts";
import { Row, Stepper, Text } from "./fields.tsx";
import type { EntityDef } from "../../../../packages/rules/src/mods/entities.ts";
export function TacticsEditor({
  unit,
  set,
}: {
  unit: EntityDef;
  set: (v?: Tactics) => void;
}) {
  const v = unit.tactics;
  const gear = v?.gear ?? [],
    terrain = v?.terrain ?? [];
  const patch = (a: Partial<Tactics>) => {
    if (v) set({ ...v, ...a });
  };
  const edit = (i: number, next: Partial<Gear>) =>
    patch({ gear: gear.map((g, k) => (i === k ? { ...g, ...next } : g)) });
  const numbers = [
    ["ap", "行动力", 99],
    ["attack", "攻击", 99],
    ["range", "射程", 12],
  ] as const;
  return (
    <>
      <label>
        <input
          type="checkbox"
          checked={!!v}
          onChange={(e) =>
            set(
              e.target.checked
                ? {
                    order: "hold",
                    ap: 3,
                    attack: 2,
                    range: 1,
                    shield: 0,
                    bag: 3,
                  }
                : undefined,
            )
          }
        />
        启用战术与独立行动
      </label>
      {v && (
        <details open className="mk-action">
          <summary>
            {orders[v.order]} · {v.ap} 行动力 · {v.attack} 攻击 · {v.range} 格
          </summary>
          <small>
            行动力每回合补满。护盾先于耐久扣除。战术指令在自定义行动中添加，攻击消耗
            1 行动力。队友免受攻击，有阵营的双方按阵营判敌。
          </small>
          {numbers.map(([k, label, max]) => (
            <Row key={k} label={label}>
              <Stepper
                label={label}
                min={k === "ap" ? 1 : 0}
                max={max}
                value={v[k]}
                onChange={(n) => patch({ [k]: n })}
              />
            </Row>
          ))}
          <Row label="初始护盾">
            <Stepper
              label="护盾"
              min={0}
              max={999}
              value={v.shield}
              onChange={(shield) => patch({ shield })}
            />
          </Row>
          <Row label="背包格数">
            <Stepper
              label="背包"
              min={0}
              max={12}
              value={v.bag}
              onChange={(bag) => patch({ bag })}
            />
          </Row>
          <Row label="回合开始时">
            <select
              aria-label="自动行为"
              value={v.order}
              onChange={(e) =>
                patch({ order: e.target.value as Tactics["order"] })
              }
            >
              {Object.entries(orders).map(([id, label]) => (
                <option
                  key={id}
                  value={id}
                  disabled={id === "haul" && !unit.capacity}
                >
                  {label}
                </option>
              ))}
            </select>
          </Row>
          {(v.order === "patrol" || v.order === "haul") && (
            <>
              <Row label="依次途经地点">
                <Text
                  label="途经地点"
                  max={384}
                  value={v.route?.join(",") ?? ""}
                  placeholder="A1,A2,A3"
                  onChange={(s) => patch({ route: s.split(/[,，]/) })}
                />
              </Row>
              <small>
                用逗号分隔地图编号。每回合沿低耗路线前往下一个地点，最多走 12
                步，到达末站后重新循环。运输会在末站将货物交还所属玩家。
              </small>
            </>
          )}
          {(v.order === "guard" || v.order === "pursue") && (
            <small>
              优先攻击射程内的敌方实体。没有合适目标时，驻守等待，追击则朝耗费最少的敌人移动，本回合不再攻击。
            </small>
          )}
          <h4>地形费用 · {terrain.length}/16</h4>
          <small>
            每步默认 1。跨越航道时按途经航道与目标地点的较高费用计算。
          </small>
          {terrain.map((r, i) => (
            <Row key={i} label={"区域 " + (i + 1)}>
              <Text
                label="区域名称"
                max={80}
                value={r.region}
                onChange={(region) =>
                  patch({
                    terrain: terrain.map((t, j) =>
                      i === j ? { ...r, region } : t,
                    ),
                  })
                }
              />
              <Stepper
                label="行动力费用"
                min={1}
                max={99}
                value={r.cost}
                onChange={(cost) =>
                  patch({
                    terrain: terrain.map((t, j) =>
                      i === j ? { ...r, cost } : t,
                    ),
                  })
                }
              />
              <button
                type="button"
                onClick={() =>
                  patch({ terrain: terrain.filter((_, j) => j !== i) })
                }
              >
                移除
              </button>
            </Row>
          ))}
          <button
            type="button"
            disabled={terrain.length >= 16}
            onClick={() =>
              patch({ terrain: [...terrain, { region: "", cost: 2 }] })
            }
          >
            ＋ 区域费用
          </button>
          <h4>装备定义 · {gear.length}/12</h4>
          <small>
            在「管理实体装备」中按名称放入背包，再穿戴一件。换装自动归还旧件。玩家背包仅所有者可见，已装备物品公开。
          </small>
          {gear.map((g, i) => (
            <details key={i} open>
              <summary>{g.name || "未命名装备"}</summary>
              <Row label="装备名称">
                <Text
                  label="装备名称"
                  max={24}
                  value={g.name}
                  onChange={(name) => edit(i, { name })}
                />
              </Row>
              {numbers.map(([k, label, max]) => (
                <Row key={k} label={label + "加成"}>
                  <Stepper
                    label={label + "加成"}
                    min={0}
                    max={max}
                    value={g[k]}
                    onChange={(n) => edit(i, { [k]: n })}
                  />
                </Row>
              ))}
              <button
                type="button"
                onClick={() => patch({ gear: gear.filter((_, j) => j !== i) })}
              >
                移除定义
              </button>
            </details>
          ))}
          <button
            type="button"
            disabled={gear.length >= 12}
            onClick={() =>
              patch({
                gear: [
                  ...gear,
                  {
                    name: "装备" + (gear.length + 1),
                    ap: 0,
                    attack: 1,
                    range: 0,
                  },
                ],
              })
            }
          >
            ＋ 装备
          </button>
          {tacticalError(v, unit.capacity) && (
            <p className="mk-bad">{tacticalError(v, unit.capacity)}</p>
          )}
        </details>
      )}
    </>
  );
}
