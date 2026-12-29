import { useMemo, useState } from "react";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import type { EntityInstance } from "../../../../packages/rules/src/mods/entities.ts";
import {
  orders,
  routeHint,
  routes,
} from "../../../../packages/rules/src/mods/march.ts";

export function UnitRoutes({
  game,
  unit,
}: {
  game: PlayerView;
  unit: EntityInstance;
}) {
  const [goal, pick] = useState("");
  const p = unit.profile;
  const map = useMemo(
    () => (p ? routes(game, unit.site, p.terrain) : null),
    [game, p, unit.site],
  );
  const distances = useMemo(
    () => (p ? routes(game, unit.site, []) : null),
    [game, p, unit.site],
  );
  if (!p || !map || !distances) return null;
  const target = goal || p.waypoint || "";
  const dist = distances.get(target)?.cost;
  const sites = [...game.board.nodes, ...game.board.roads];
  const points = new Map(sites.map((v) => [v.id, v]));
  const minX = Math.min(...sites.map((v) => v.x)),
    minY = Math.min(...sites.map((v) => v.y));
  const scale = Math.min(
    290 / Math.max(1, Math.max(...sites.map((v) => v.x)) - minX),
    135 / Math.max(1, Math.max(...sites.map((v) => v.y)) - minY),
  );
  const point = (id: string) => {
    const data = points.get(id);
    return data
      ? ([(data.x - minX) * scale + 15, (data.y - minY) * scale + 15] as const)
      : ([-10, -10] as const);
  };
  return (
    <div>
      <div>
        {orders[p.order]} · 行动力 {p.left}/{p.ap} · 攻击 {p.attack} · 射程{" "}
        {p.range} · 护盾 {unit.duty?.shield ?? 0}
      </div>
      <div>
        装备 {unit.duty?.equipped ?? "无"}
        {unit.duty?.items && " · 背包 " + (unit.duty.items.join("、") || "空")}
      </div>
      <label>
        路线预览{" "}
        <select
          style={{ maxWidth: "100%" }}
          value={target}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">选择目标地点</option>
          {sites.map((v) => (
            <option value={v.id} key={v.id}>
              {v.region} · {v.id} · {map.get(v.id)?.cost ?? "不可达"}
            </option>
          ))}
        </select>
      </label>
      {target && (
        <div aria-live="polite">
          <svg
            viewBox="0 0 320 165"
            role="img"
            aria-label={"到 " + target + " 的路线和射程"}
            style={{
              width: "100%",
              maxHeight: 165,
              display: "block",
              background: "#152b35",
              borderRadius: 6,
              marginBlock: 6,
            }}
          >
            {game.board.roads.map((road) =>
              road.nodes.map((n) => {
                const [x, y] = point(n),
                  [rx, ry] = point(road.id);
                return (
                  <line
                    key={road.id + "-" + n}
                    x1={x}
                    y1={y}
                    x2={rx}
                    y2={ry}
                    stroke={
                      game.sites[road.id]?.modClosed ? "#f2a38c" : "#53717a"
                    }
                    strokeDasharray={
                      game.sites[road.id]?.modClosed ? "3 3" : undefined
                    }
                  />
                );
              }),
            )}
            {game.board.nodes.map((n) => {
              const [x, y] = point(n.id);
              const inRange =
                (distances.get(n.id)?.cost ?? Infinity) <= p.range;
              const reachable = (map.get(n.id)?.cost ?? Infinity) <= p.left;
              return (
                <g key={n.id}>
                  {inRange && (
                    <circle
                      cx={x}
                      cy={y}
                      r={5.6}
                      stroke="#f8d790"
                      fill="none"
                    />
                  )}
                  <circle
                    cx={x}
                    cy={y}
                    r={3.1}
                    fill={reachable ? "#87dbd3" : "#8e989c"}
                  >
                    <title>{n.id}</title>
                  </circle>
                </g>
              );
            })}
            <polyline
              points={map
                .get(target)
                ?.path.map((id) => point(id).join(","))
                .join(" ")}
              fill="none"
              stroke="#ffce6d"
              strokeWidth={2.7}
              strokeLinejoin="round"
            />
            {[unit.site, target].map((id, i) => {
              const [x, y] = point(id);
              return (
                <g key={i} transform={"translate(" + x + "," + y + ")"}>
                  <circle
                    r={7}
                    fill={i ? "#f9d38d" : "#91eded"}
                    stroke="#152b35"
                    strokeWidth={1.5}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={9}
                    fill="#152b35"
                  >
                    {i ? "终" : "起"}
                  </text>
                </g>
              );
            })}
          </svg>
          <small>青点可达 · 金圈在射程内 · 虚线封路</small>
          <div>{routeHint(map.get(target), p)}</div>
          {dist !== undefined && (
            <div>
              距离 {dist} 格 ·{" "}
              {dist > p.range
                ? "超出射程"
                : !p.attack
                  ? "不能攻击"
                  : !p.left
                    ? "行动力不足"
                    : "在射程内"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
