import { useState } from "react";
import {
  describeRule,
  modes,
  ruleKeys,
  type RuleKey,
  type RuleSource,
} from "../../../../packages/rules/src/mods/overrides.ts";
import { rulesFor } from "../../../../packages/rules/src/scenario.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import "./rule-ledger.css";

export function RuleLedger({
  sources,
  game,
}: {
  sources: RuleSource[];
  game?: PlayerView;
}) {
  const [seat, choose] = useState("");
  const [id, target] = useState("");
  const [area, locate] = useState("");
  const [price, setPrice] = useState(1);
  const [turn, setTurn] = useState(1);
  const [switches, enable] = useState(false);
  const owner = seat || game?.me;
  const units = game?.modEntities?.filter((e) => !!e.profile) ?? [];
  const unit = units.find((e) => e.id === id);
  const printed = game && rulesFor(game.rules, game.players.length);
  const areas = game
    ? [
        ...new Set(
          [...game.board.nodes, ...game.board.roads].map((r) => r.region),
        ),
      ]
    : [];
  const region =
    area ||
    game?.board.nodes.find((v) => v.id === unit?.site)?.region ||
    game?.board.roads.find((v) => v.id === unit?.site)?.region ||
    areas[0];
  const position = game ?? {
    modRules: sources.map((v) =>
      switches && v.flag ? { ...v, enabledThrough: turn } : v,
    ),
    round: turn,
  };
  const keys = Object.keys(ruleKeys) as RuleKey[];
  return (
    <div className="mk-ledger">
      <div className="mk-rule-scope">
        {game ? (
          <label>
            玩家
            <select value={owner} onChange={(e) => choose(e.target.value)}>
              {game.players.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label>
              预览回合
              <input
                type="number"
                min={1}
                max={999}
                value={turn}
                onChange={(e) =>
                  setTurn(
                    Math.max(
                      1,
                      Math.min(999, Math.floor(Number(e.target.value) || 1)),
                    ),
                  )
                }
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={switches}
                style={{ width: "auto" }}
                onChange={(e) => enable(e.target.checked)}
              />
              模拟全部开关开启
            </label>
          </>
        )}
        {units.length > 0 && (
          <label>
            实体或行动来源
            <select
              value={unit?.id ?? ""}
              onChange={(e) => target(e.target.value)}
            >
              <option value="">未指定</option>
              {units.map((e) => (
                <option value={e.id} key={e.id}>
                  {e.name} · {e.id}
                </option>
              ))}
            </select>
          </label>
        )}
        {areas.length > 0 && sources.some((v) => v.key === "unitStep") && (
          <label>
            区域费用
            <select value={region} onChange={(e) => locate(e.target.value)}>
              {areas.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
        )}
        {sources.some((v) => v.key === "commandCash") && (
          <label>
            行动原标价
            <input
              type="number"
              min={1}
              max={999}
              value={price}
              onChange={(e) =>
                setPrice(
                  Math.max(
                    1,
                    Math.min(999, Math.floor(Number(e.target.value) || 1)),
                  ),
                )
              }
            />
          </label>
        )}
      </div>
      {keys.map((key) => {
        const [title, , , normal] = ruleKeys[key];
        const entity = key.startsWith("unit");
        const stats = unit?.profile?.base;
        const base =
          key === "move"
            ? (printed?.cityCost ?? normal)
            : key === "harvest"
              ? (printed?.harvests ?? normal)
              : key === "commandCash"
                ? price
                : key === "unitStep"
                  ? (stats?.terrain?.find((t) => t.region === region)?.cost ??
                    normal)
                  : key === "unitAP" ||
                      key === "unitRange" ||
                      key === "unitAttack"
                    ? (stats?.[key] ?? normal)
                    : normal;
        const { rows, result } = describeRule(position, key, base, {
          owner: entity ? undefined : owner,
          unit: entity || key === "commandCash" ? unit : undefined,
          region: key === "unitStep" ? region : undefined,
        });
        if (!rows.length) return null;
        return (
          <div key={key}>
            <strong>
              {title}
              {entity && !unit ? "（示例）" : ""}
            </strong>
            <b>
              {base} → {result}
            </b>
            {rows.map(({ source: v, reason, before, after }) => (
              <small
                key={v.module + ":" + v.index}
                className={reason ? "lost" : ""}
              >
                {v.source && "「" + v.source + "」"}
                {v.module} · 第 {v.index + 1} 条 · 优先 {v.priority} ·{" "}
                {modes[v.mode]} {v.value}
                {v.group && " · 组 " + v.group}
                {v.flag &&
                  " · " +
                    v.flag +
                    (v.enabledThrough &&
                    v.enabledThrough < Number.MAX_SAFE_INTEGER
                      ? " 至 " + v.enabledThrough
                      : "")}
                {v.from || v.through
                  ? " · " + (v.from ?? 1) + "～" + (v.through ?? "末") + " 回合"
                  : ""}
                {v.seat && " · 座位 " + v.seat}
                {[v.region, v.type, v.faction, v.gear]
                  .filter(Boolean)
                  .map((tag, i) => (
                    <span key={i}> · {tag}</span>
                  ))}
                {reason ? " · " + reason : " · " + before + " → " + after}
              </small>
            ))}
          </div>
        );
      })}
      <small>
        按当前条件试算。实体未指定时显示示例基础值。采集按标准次数预览，结算从剧本的当轮值开始。移动另算卡牌折扣。行动金券按输入标价估算，实际结算以可选行动为准。
      </small>
    </div>
  );
}
