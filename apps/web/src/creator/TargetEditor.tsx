import type { CommandDef } from "../../../../packages/rules/src/mods/commands.ts";
import {
  targetKinds,
  relations,
  targetSummary,
  hasOwner,
  hasLocation,
  templateGroup,
  type TargetSpec,
} from "../../../../packages/rules/src/mods/targets.ts";
import { useEditing } from "./fields.tsx";
import "./command-targets.css";

const hints: Record<TargetSpec["kind"], string> = {
  player: "玩家编号。队友和敌方按剧本分队区分。",
  role: "已公开选角、常驻或本回合已使用的角色编号。",
  facility:
    "设施格编号。用 commandCard 读取顶层设施卡，配合所属玩家区分同名格。",
  company: "本局启用的合作企业编号，不区分投资人。",
  node: "已开放节点的编号，可在地图点选。",
  road: "未封闭且至少一端已开放的道路编号。",
  region: "区域名称。范围内有开放地点即命中，每个区域只计一次。",
  city: "城市所在节点编号。用 commandOwner 识别所属玩家。",
  entity: "本模块在场的实体实例编号。用 entity 读取作为行动来源的实体。",
  status: "状态名。用 commandTargetHost 区分同名状态的宿主。",
  equipment:
    "选择一个状态作为装备标记。返回状态名，commandTargetHost 是装备宿主。",
  hand: "仅自己可选的角色手牌编号。请勿在公开消息中显示牌名。",
  deck: "本模块的牌堆编号。不会读取暗牌或改变顺序。",
  discard: "玩家公开弃牌中的角色编号。",
};

export function TargetEditor({
  row,
  change,
}: {
  row: CommandDef;
  change: (v: Partial<CommandDef>) => void;
}) {
  const { def } = useEditing();
  const q = row.selector;
  const update = (v: Partial<TargetSpec>) => {
    if (q) change({ selector: { ...q, ...v } });
  };
  const group = q && templateGroup(q.kind);
  const choices =
    group === "statuses"
      ? (def.statuses ?? []).map((s) => ({ id: s.name, name: s.name }))
      : group
        ? (def[group] ?? [])
        : [];
  const manual = (q?.mode ?? "choose") === "choose";
  return (
    <>
      <label>
        目标{" "}
        <select
          value={q ? "advanced" : (row.target ?? "self")}
          onChange={(e) =>
            change(
              e.target.value === "advanced"
                ? {
                    target: undefined,
                    selector: {
                      kind: "player",
                      relation:
                        row.target === "other"
                          ? "other"
                          : row.target === "any"
                            ? "any"
                            : "own",
                    },
                  }
                : {
                    selector: undefined,
                    target: e.target.value as CommandDef["target"],
                  },
            )
          }
        >
          <option value="self">自己</option>
          <option value="other">其他玩家</option>
          <option value="any">任一玩家</option>
          <option value="advanced">高级选择器</option>
        </select>
      </label>
      {q && (
        <div className="mk-targets">
          <strong>{targetSummary(q)}</strong>
          <label>
            选取对象
            <select
              value={q.kind}
              onChange={(e) => {
                const kind = e.target.value as TargetSpec["kind"];
                change({
                  selector: {
                    kind,
                    mode: q.mode,
                    count: q.count,
                    ...(kind === "equipment"
                      ? { template: def.statuses?.[0]?.name }
                      : {}),
                  },
                });
              }}
            >
              {Object.entries(targetKinds).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            方式
            <select
              value={q.mode ?? "choose"}
              onChange={(e) =>
                update({
                  mode: e.target.value as TargetSpec["mode"],
                  count: e.target.value === "all" ? undefined : q.count,
                })
              }
            >
              <option value="choose">手动指定</option>
              <option value="random">随机不重复</option>
              <option value="all">全部命中 · 最多 64 个</option>
            </select>
          </label>
          {q.mode !== "all" && (
            <label>
              数量
              <select
                value={q.count ?? 1}
                onChange={(e) => update({ count: Number(e.target.value) })}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          )}
          {hasOwner(q.kind) && (
            <label>
              归属
              <select
                value={q.relation ?? "any"}
                onChange={(e) =>
                  update({ relation: e.target.value as TargetSpec["relation"] })
                }
              >
                {Object.entries(relations)
                  .filter(([k]) => k !== "neutral" || q.kind === "entity")
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {group && (
            <label>
              {q.kind === "equipment" ? "装备标记" : "限定模板"}
              <select
                value={q.template ?? ""}
                onChange={(e) =>
                  update({ template: e.target.value || undefined })
                }
              >
                <option value="" disabled={q.kind === "equipment"}>
                  {q.kind === "equipment"
                    ? choices.length
                      ? "请选择状态"
                      : "请先创建状态"
                    : "不限"}
                </option>
                {q.template && !choices.some((v) => v.id === q.template) && (
                  <option value={q.template} disabled>
                    已失效 · {q.template}
                  </option>
                )}
                {choices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {q.kind === "entity" && (
            <label>
              阵营
              <input
                value={q.faction ?? ""}
                maxLength={16}
                placeholder="不限"
                onChange={(e) =>
                  update({ faction: e.target.value || undefined })
                }
              />
            </label>
          )}
          {hasLocation(q.kind) && (
            <>
              <label>
                最大距离
                <select
                  value={q.range ?? ""}
                  onChange={(e) =>
                    update({
                      range:
                        e.target.value === ""
                          ? undefined
                          : Number(e.target.value),
                    })
                  }
                >
                  <option value="">不限</option>
                  {Array.from({ length: 13 }, (_, i) => (
                    <option key={i} value={i}>
                      {i ? i + " 格" : "同一地点"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                区域
                <input
                  value={q.region ?? ""}
                  maxLength={80}
                  placeholder="不限"
                  onChange={(e) =>
                    update({ region: e.target.value || undefined })
                  }
                />
              </label>
            </>
          )}
          <small>
            {hints[q.kind]}
            {q.range !== undefined &&
              " 从" +
                (row.entity ? "来源实体" : "自己的城市") +
                "沿开放道路计格，玩家持有物按其城市定位。"}
          </small>
          <small>
            首个编号用 commandTarget，全部编号用
            commandTargets。所属玩家、位置和卡牌分别用
            commandOwner、commandSite、commandCard。段落只执行一次，多目标可添加「对每一个都做一遍」。
          </small>
          {manual && (
            <small>
              选满即确认，可中途撤销或取消。
              {(q.count ?? 1) > 1 || q.kind === "hand"
                ? "额外阶段仅密选行动，轮到结算时再选目标。"
                : "额外阶段可连同目标一起密选。"}
            </small>
          )}
        </div>
      )}
    </>
  );
}
