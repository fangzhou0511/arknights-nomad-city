import { useState } from "react";
import {
  statusHosts,
  statusName,
  type StatusDef,
} from "../../../../packages/rules/src/mods/status.ts";
import { ask } from "../components/Ask.tsx";
import { useEditing, Row, Text, Stepper } from "./fields.tsx";

const hints: Record<keyof typeof statusHosts, string> = {
  player: "目标编号留空。用 stacks('状态名') 查询自己的层数。",
  role: "填公开角色牌编号，如 card('角色编号')。只认已揭示、留场、已使用或公开弃牌区的角色。",
  facility: "填自己的设施格，按行编号 0 到 11。设施被替换后失效。",
  company: "填当前在场的企业编号，如 'rhine'。",
  region: "填地图已有区块编号，如 'A'。",
  piece:
    "填特殊影响力的格位，如 'A1:0'。按格位和特殊影响力种类识别，移动后原格状态失效。",
};
const hooks = [
  ["gain", "获得或刷新时"],
  ["tick", "新回合仍有效时"],
  ["lost", "结束或驱散时"],
] as const;
export function Statuses() {
  const { def, base, set, say, goTo } = useEditing();
  const [newName, name] = useState("");
  const list = def.statuses ?? [];
  const parts = Object.keys(def.parts ?? {});
  const title = newName.trim();
  const canAdd =
    statusName(title) &&
    list.length < 24 &&
    !list.some((d) => d.name === title);
  const add = () => {
    if (!canAdd) return;
    set("statuses", [
      ...list,
      {
        name: title,
        host: "player",
        cap: 1,
        duration: 2,
        mode: "both",
        color: "#357a90",
      },
    ]);
    name("");
    say("已建状态「" + title + "」。在记录类积木里选择「获得状态」来使用。");
  };
  return (
    <details className="wide">
      <summary>自定义状态 · {list.length} / 24</summary>
      <small>
        状态公开，按目标玩家和编号区分。持续时间含当前回合，0
        表示不限。进入新回合先移除到期状态，仍有效的再执行回合效果。
      </small>
      <div className="mk-goto">
        <Text
          label="新状态名"
          value={newName}
          onChange={name}
          placeholder="例如 充能"
          max={24}
        />
        <button type="button" disabled={!canAdd} onClick={add}>
          新建状态
        </button>
      </div>
      {title && !canAdd && (
        <small>
          检查是否达到上限、重名，或包含文字、数字、下划线和短横线以外的字符。
        </small>
      )}
      {list.map((d, i) => {
        const update = (patch: Partial<StatusDef>) =>
          set("statuses." + i, { ...d, ...patch });
        const host = d.host ?? "player";
        return (
          <details key={d.name} className="mk-action">
            <summary>
              <span style={{ color: d.color }}>{d.icon || "●"}</span> {d.name} ·{" "}
              {statusHosts[host]} · {d.cap ?? 1} 层上限
            </summary>
            <Row label="图标和颜色">
              <Text
                label={d.name + "的图标"}
                value={d.icon}
                max={4}
                onChange={(v) => update({ icon: v || undefined })}
              />
              <input
                aria-label={d.name + "的颜色"}
                type="color"
                value={d.color ?? "#357a90"}
                onChange={(e) => update({ color: e.target.value })}
              />
            </Row>
            <Row label="状态说明">
              <Text
                label={d.name + "的说明"}
                long
                max={160}
                value={d.description}
                onChange={(v) => update({ description: v || undefined })}
              />
            </Row>
            <Row label="附加到">
              <select
                value={host}
                aria-label={d.name + "的目标类型"}
                onChange={(e) =>
                  update({ host: e.target.value as StatusDef["host"] })
                }
              >
                {Object.entries(statusHosts).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </Row>
            <small>
              {hints[host]}{" "}
              {host === "player"
                ? ""
                : "查询用 stacks('" + d.name + "', me, 目标编号)。"}
            </small>
            <Row label="持续回合">
              <Stepper
                label={d.name + "的持续回合"}
                value={d.duration ?? 0}
                max={99}
                onChange={(duration) => update({ duration })}
              />
            </Row>
            <Row label="层数上限">
              <Stepper
                label={d.name + "的层数上限"}
                value={d.cap ?? 1}
                min={1}
                max={999}
                onChange={(cap) => update({ cap })}
              />
            </Row>
            <Row label="再次获得">
              <select
                aria-label={d.name + "的重复获得方式"}
                value={d.mode ?? "both"}
                onChange={(e) =>
                  update({ mode: e.target.value as StatusDef["mode"] })
                }
              >
                <option value="both">叠加并刷新</option>
                <option value="stack">仅叠加，不刷新</option>
                <option value="refresh">仅刷新，保持层数</option>
              </select>
            </Row>
            <label>
              <input
                type="checkbox"
                checked={d.dispel !== false}
                onChange={(e) => update({ dispel: e.target.checked })}
              />
              允许驱散
            </label>
            {hooks.map(([key, label]) => (
              <Row label={label} key={key}>
                <select
                  aria-label={d.name + label}
                  value={d[key] ?? ""}
                  onChange={(e) =>
                    update({ [key]: e.target.value || undefined })
                  }
                >
                  <option value="">不执行段落</option>
                  {d[key] && !parts.includes(d[key]) && (
                    <option value={d[key]}>缺少「{d[key]}」</option>
                  )}
                  {parts.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                {goTo && d[key] && parts.includes(d[key]) && (
                  <button
                    type="button"
                    onClick={() => goTo(base + ".parts." + d[key])}
                  >
                    查看段落
                  </button>
                )}
              </Row>
            ))}
            <small>
              从「写好的段落」选择响应。目标玩家执行，param 为层数，statusSource
              为最近施加者，statusHost 为目标编号，statusName
              为名称。结束时传入原层数。
            </small>
            <button
              type="button"
              onClick={async () => {
                if (
                  !(await ask({
                    title: "删除状态「" + d.name + "」？",
                    text: "不会删除响应段落或积木，请检查原有引用。",
                    yes: "删除",
                  }))
                )
                  return;
                set(
                  "statuses",
                  list.length > 1 ? list.filter((_, n) => n !== i) : undefined,
                );
              }}
            >
              删除状态
            </button>
          </details>
        );
      })}
    </details>
  );
}
