import { useState } from "react";
import type {
  MapDef,
  MapNode,
  MapRoad,
} from "../../../../packages/rules/src/types.ts";
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import {
  RESOURCE_NAMES,
  RESOURCES,
} from "../../../../packages/rules/src/data.ts";
import { useEditing } from "./fields.tsx";

const actions = {
  close: "关闭航道",
  open: "开放航道",
  yield: "提高产量",
  build: "设置地图建筑",
  remove: "移除地图建筑",
  lock: "关闭区块活动",
  unlock: "恢复区块活动",
  award: "奖励区块控制者",
} as const;
type Action = keyof typeof actions;
/** A shortcut to ordinary editable moments, scoped to the selected map's seat counts. */
export function TerrainMoment({
  map,
  site,
}: {
  map: MapDef;
  site: MapNode | MapRoad;
}) {
  const { def, set } = useEditing();
  const road = "nodes" in site;
  const [action, pick] = useState<Action>(road ? "close" : "yield");
  const [round, begin] = useState(2);
  const [n, amount] = useState(1);
  const [what, resource] = useState("cash");
  const [title, name] = useState("补给站");
  const [repeat, every] = useState(false);
  const [note, message] = useState("");
  const area = site.id.split("-")[0];
  const list = def.scenario?.moments ?? [];
  const target =
    action === "lock" || action === "unlock" || action === "award"
      ? area
      : site.id;
  const numeric = ["yield", "award", "build"].includes(action);
  const ready =
    Number.isInteger(round) &&
    round >= 1 &&
    round <= 99 &&
    (!numeric || (Number.isInteger(n) && n >= 1 && n <= 99)) &&
    (action !== "build" || !!title.trim()) &&
    map.seats.length > 0;
  function add() {
    if (!ready || list.length >= 20) return;
    const place = "'" + site.id + "'",
      region = "'" + area + "'";
    const block: Block =
      action === "open" || action === "close"
        ? { do: "routeGate", road: place, mode: action }
        : action === "unlock" || action === "lock"
          ? {
              do: "regionGate",
              region,
              mode: action === "lock" ? "close" : "open",
            }
          : action === "award"
            ? { do: "regionGrant", region, res: { [what]: n } }
            : action === "yield"
              ? { do: "siteYield", place, mode: "add", count: n }
              : {
                  do: "siteBuilding",
                  place,
                  name: title.trim() || "建筑",
                  resource: what,
                  count: action === "remove" ? 0 : n,
                };
    const cycle = repeat && (action === "award" || action === "yield");
    const when =
      "round " +
      (cycle ? ">= " : "== ") +
      round +
      " && (" +
      map.seats.map((v) => "playerCount == " + v).join(" || ") +
      ") && any(" +
      (road ? "roads" : "nodes") +
      ", x => x == " +
      place +
      ")";
    const description = target + " · " + actions[action];
    const text =
      (cycle ? "从第 " + round + " 回合起每回合" : "第 " + round + " 回合") +
      description +
      (action === "yield"
        ? " +" + n
        : action === "build"
          ? "「" +
            title +
            "」采集时额外获得 " +
            n +
            " " +
            RESOURCE_NAMES[what as keyof typeof RESOURCE_NAMES]
          : action === "award"
            ? " " +
              n +
              " " +
              RESOURCE_NAMES[what as keyof typeof RESOURCE_NAMES]
            : "");
    set("scenario.moments", [
      ...list,
      {
        name: description,
        at: action === "award" ? "cleanup" : "round",
        once: true,
        when,
        text,
        do: [block],
      },
    ]);
    message(
      "已添加「" + description + "」，可在剧本的「到时候发生什么」修改或删除。",
    );
  }
  return (
    <details className="wide">
      <summary>按回合改变地图</summary>
      <div style={{ display: "grid", gap: 6 }}>
        <small>
          对这张地图当前适用的人数生效。改变编号或适用人数后请核对剧本时机。
        </small>
        <select
          aria-label="地图变化"
          value={action}
          onChange={(e) => {
            pick(e.target.value as Action);
            message("");
          }}
        >
          {(Object.keys(actions) as Action[])
            .filter(
              (k) =>
                ["lock", "unlock", "award"].includes(k) ||
                (road
                  ? ["open", "close"]
                  : ["yield", "build", "remove"]
                ).includes(k),
            )
            .map((k) => (
              <option key={k} value={k}>
                {actions[k]}
              </option>
            ))}
        </select>
        <label>
          第{" "}
          <input
            aria-label="变化回合"
            type="number"
            min={1}
            max={99}
            value={round}
            onChange={(e) => begin(Number(e.target.value))}
          />{" "}
          回合{action === "award" ? "收尾" : "开始"}
        </label>
        {action === "build" && (
          <label>
            名称{" "}
            <input
              maxLength={24}
              value={title}
              onChange={(e) => name(e.target.value)}
            />
          </label>
        )}
        {numeric && (
          <label>
            {action === "yield" ? "增加产量" : "奖励数量"}{" "}
            <input
              type="number"
              min={1}
              max={99}
              value={n}
              onChange={(e) => amount(Number(e.target.value))}
            />
          </label>
        )}
        {(action === "award" || action === "build") && (
          <select
            aria-label="奖励资源"
            value={what}
            onChange={(e) => resource(e.target.value)}
          >
            {RESOURCES.map((k) => (
              <option key={k} value={k}>
                {RESOURCE_NAMES[k]}
              </option>
            ))}
          </select>
        )}
        {(action === "yield" || action === "award") && (
          <label>
            <input
              type="checkbox"
              checked={repeat}
              onChange={(e) => every(e.target.checked)}
            />
            后续每回合重复
          </label>
        )}
        <small>
          {action === "yield"
            ? "尚未探索的资源点会跳过。"
            : action === "close"
              ? "切断整张图的必经航道不会关闭。"
              : action === "lock"
                ? "暂停进入、普通采集和新增影响力，仍可途经。"
                : action === "build"
                  ? "每点一座，普通采集时给采集者额外奖励。"
                  : ""}
        </small>
        <button
          type="button"
          disabled={!ready || list.length >= 20}
          onClick={add}
        >
          {list.length >= 20 ? "剧本时机已满" : "添加到剧本 · " + target}
        </button>
        {note && <small role="status">{note}</small>}
      </div>
    </details>
  );
}
