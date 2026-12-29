import { TacticsEditor } from "./TacticsEditor.tsx";
import { useState } from "react";
import {
  entityName,
  entityKinds,
  entityHooks,
  type EntityDef,
} from "../../../../packages/rules/src/mods/entities.ts";
import { ask } from "../components/Ask.tsx";
import { useEditing, Row, Text, Stepper } from "./fields.tsx";

const defaults: Record<EntityDef["kind"], [string, string, number, number]> = {
  unit: ["◆", "#357a90", 4, 6],
  convoy: ["▰", "#a6732b", 3, 3],
  boss: ["♛", "#a44652", 12, 1],
  building: ["▦", "#537646", 6, 4],
};

export function Entities() {
  const { def, base, set, say, goTo } = useEditing();
  const [id, identify] = useState("");
  const [kind, choose] = useState<EntityDef["kind"]>("convoy");
  const list = def.entities ?? [],
    parts = Object.keys(def.parts ?? {});
  const key = id.trim(),
    valid =
      entityName(key) && list.length < 16 && !list.some((d) => d.id === key);
  function add() {
    if (!valid) return;
    const [icon, color, hp, cap] = defaults[kind];
    set("entities", [
      ...list,
      {
        id: key,
        name: key,
        kind,
        icon,
        color,
        hp,
        cap,
        neutral: kind === "building" || kind === "boss",
        capacity: kind === "convoy" ? 6 : 0,
      },
    ]);
    identify("");
    say("已定义「" + key + "」。用记录类的「创建地图实体」放到地图上。");
  }
  return (
    <details className="wide">
      <summary>地图实体 · {list.length} / 16</summary>
      <small>
        模板定义属性和行为。每次创建都会获得独立的实例编号，全场最多同时存在 96
        个实体。默认移动只核对开放地点，启用战术后会沿开放路线计算费用。
      </small>
      <div className="mk-goto">
        <select
          aria-label="新实体种类"
          value={kind}
          onChange={(e) => choose(e.target.value as EntityDef["kind"])}
        >
          {Object.entries(entityKinds).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <Text
          label="新实体编号"
          value={id}
          onChange={identify}
          max={24}
          placeholder="例如 运输车"
        />
        <button type="button" disabled={!valid} onClick={add}>
          建立模板
        </button>
      </div>
      {key && !valid && (
        <small>
          请检查数量上限和重复编号。支持文字、数字、下划线及短横线，不能使用保留字。
        </small>
      )}
      {list.map((d, i) => {
        const path = "entities." + i;
        const patch = (next: Partial<EntityDef>) =>
          set(path, { ...d, ...next });
        const stats = d.stats ?? [];
        type Stat = NonNullable<EntityDef["stats"]>[number];
        const edit = (j: number, changes: Partial<Stat>) =>
          patch({
            stats: stats.map((v, k) => (j === k ? { ...v, ...changes } : v)),
          });
        return (
          <details className="mk-action" key={d.id}>
            <summary>
              <span style={{ color: d.color }}>{d.icon || "◆"}</span> {d.name} ·{" "}
              {entityKinds[d.kind]} · 耐久 {d.hp}{" "}
              {d.capacity ? " · 货舱 " + d.capacity : ""}
            </summary>
            <Row label={"编号 · " + d.id} path={path + ".name"}>
              <Text
                label="实体名称"
                value={d.name}
                max={32}
                onChange={(name) => patch({ name })}
              />
            </Row>
            <Row label="图标和颜色">
              <Text
                label="地图图标"
                value={d.icon}
                max={4}
                onChange={(icon) => patch({ icon: icon || undefined })}
              />
              <input
                type="color"
                aria-label="地图颜色"
                value={d.color ?? "#357a90"}
                onChange={(e) => patch({ color: e.target.value })}
              />
            </Row>
            <Row label="阵营">
              <Text
                label="阵营"
                value={d.faction}
                max={16}
                onChange={(faction) => patch({ faction: faction || undefined })}
                placeholder="可选，如 荒原同盟"
              />
            </Row>
            <label>
              <input
                type="checkbox"
                checked={!!d.neutral}
                disabled={
                  !d.neutral && (!!d.capacity || stats.some((a) => a.hidden))
                }
                onChange={(e) => patch({ neutral: e.target.checked })}
              />{" "}
              中立，无所有者
            </label>
            <small>有货舱或私密属性时须指定所有者。创建时默认归操作者。</small>
            <TacticsEditor unit={d} set={(tactics) => patch({ tactics })} />
            <Row label="全场数量上限">
              <Stepper
                label="同模板上限"
                min={1}
                max={32}
                value={d.cap}
                onChange={(cap) => patch({ cap })}
              />
            </Row>
            <Row label="初始耐久 hp">
              <Stepper
                label="耐久"
                min={1}
                value={d.hp}
                onChange={(hp) => patch({ hp })}
              />
            </Row>
            {!d.neutral && (
              <>
                <Row label="货舱容量">
                  <Stepper
                    label="货舱容量"
                    max={99}
                    value={d.capacity ?? 0}
                    onChange={(capacity) => patch({ capacity })}
                  />
                </Row>
                <small>
                  容量 0
                  表示无货舱。用「实体装卸货物」转移所有者的资源。舱内货物公开，摧毁时损失。
                </small>
              </>
            )}
            {stats.map((a, j) => (
              <details className="mk-action" key={j}>
                <summary>
                  {a.hidden ? "仅所有者 · " : ""}
                  {a.name} · {a.start} / {a.max}
                </summary>
                <Row label="属性名" path={path + ".stats." + j + ".name"}>
                  <Text
                    label="属性名"
                    max={24}
                    value={a.name}
                    onChange={(name) => edit(j, { name })}
                  />
                </Row>
                <Row label="初始值">
                  <Stepper
                    label="初始值"
                    value={a.start}
                    max={a.max}
                    onChange={(start) => edit(j, { start })}
                  />
                </Row>
                <Row label="上限">
                  <Stepper
                    label="上限"
                    value={a.max}
                    min={1}
                    onChange={(max) =>
                      edit(j, { max, start: Math.min(max, a.start) })
                    }
                  />
                </Row>
                {!d.neutral && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!a.hidden}
                      onChange={(e) => edit(j, { hidden: e.target.checked })}
                    />{" "}
                    仅所有者可见
                  </label>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      await ask({
                        title: "删除属性「" + a.name + "」？",
                        text: "使用该属性的式子和积木需要另行调整。",
                        yes: "删除",
                      })
                    )
                      patch({ stats: stats.filter((_, k) => k !== j) });
                  }}
                >
                  删除属性
                </button>
              </details>
            ))}
            <button
              type="button"
              disabled={stats.length >= 12}
              onClick={() => {
                let n = 1;
                while (stats.some((a) => a.name === "属性" + n)) n++;
                patch({
                  stats: [...stats, { name: "属性" + n, start: 0, max: 10 }],
                });
              }}
            >
              新增属性 · {stats.length} / 12
            </button>
            {(Object.keys(entityHooks) as (keyof typeof entityHooks)[]).map(
              (k) => (
                <Row label={entityHooks[k]} key={k} path={path + "." + k}>
                  <select
                    value={d[k] ?? ""}
                    aria-label={d.name + entityHooks[k]}
                    onChange={(e) =>
                      patch({ [k]: e.target.value || undefined })
                    }
                  >
                    <option value="">不执行段落</option>
                    {d[k] && !parts.includes(d[k]) && (
                      <option value={d[k]}>缺少「{d[k]}」</option>
                    )}
                    {parts.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                  {goTo && d[k] && parts.includes(d[k]) && (
                    <button
                      type="button"
                      onClick={() => goTo(base + ".parts." + d[k])}
                    >
                      查看段落
                    </button>
                  )}
                </Row>
              ),
            )}
            <small>
              创建与每回合由所有者执行，中立实体由创建者或当轮起始玩家执行。移动、受损和摧毁由操作者执行。entity
              为实例编号，entitySite 为当前位置，entityOwner
              为归属（中立为空），entityAmount
              为损失耐久。致命伤只触发摧毁，原编号立即失效。
            </small>
            <small>
              用 entityIds('{d.id}') 枚举实例，entityStat(entity, 'hp')
              查询耐久，entitySpace(entity) 查询剩余容量。
            </small>
            <button
              type="button"
              onClick={async () => {
                if (
                  await ask({
                    title: "删除模板「" + d.name + "」？",
                    text: "原有段落会保留，请一并调整创建积木和行动引用。",
                    yes: "删除",
                  })
                )
                  set(
                    "entities",
                    list.length > 1
                      ? list.filter((_, j) => i !== j)
                      : undefined,
                  );
              }}
            >
              删除模板
            </button>
          </details>
        );
      })}
    </details>
  );
}
