import { useState } from "react";
import { assetUrl } from "../resource-media.ts";
import {
  loadedPack,
  packImage,
  packOf,
} from "../../../../packages/rules/src/mods/register.ts";
import {
  metered,
  showPanelItem,
} from "../../../../packages/rules/src/mods/panel.ts";
import {
  PanelCell,
  Dialogue,
  WorkshopPanelFrame,
} from "./WorkshopPanelFrame.tsx";
import { commandMatches } from "../../../../packages/rules/src/mods/commands.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { RESOURCES, ROLE_BY_ID } from "../../../../packages/rules/src/data.ts";
import { fanModule } from "../../../../packages/rules/src/fan/index.ts";
import type { FanModule } from "../../../../packages/rules/src/fan/types.ts";
import type { PanelItem } from "../../../../packages/rules/src/mods/panel.ts";
import { variableText } from "../../../../packages/rules/src/mods/variable-data.ts";
import {
  readVariable,
  variableHome,
} from "../../../../packages/rules/src/mods/variables.ts";

type Seat = PlayerView["players"][number];
type Dashboard = { game: PlayerView; onAct?: (action: LegalAction) => void };
type View = { amount: number | boolean | string; cards?: string[] };
/** Read the same projected values already used by this seat's dashboard.
 * Neither a raw custom pile nor another player's role hand is ever inspected. */
function inspect(
  game: PlayerView,
  seat: Seat,
  module: FanModule,
  source: string,
  publicOnly: boolean,
  each: boolean,
): View | undefined {
  if (source === "stage") {
    const names = {
      setup: "准备",
      select: "选择角色",
      actions: "行动",
      harvest: "采集",
      cleanup: "清理",
      finished: "结束",
    };
    const stage = game.stage;
    return stage
      ? {
          amount: stage.name + " · 第 " + stage.lap + " 轮",
          cards: stage.note ? [stage.note] : [],
        }
      : { amount: names[game.phase] ?? "—" };
  }
  if (source === "round") return { amount: game.round };
  if (source === "hand")
    return {
      amount: seat.handCount,
      ...(!publicOnly && seat.id === game.me
        ? { cards: seat.hand.map((id) => ROLE_BY_ID[id]?.name ?? "角色牌") }
        : {}),
    };
  const k = source.indexOf(":");
  if (k < 0) return;
  const kind = source.slice(0, k),
    id = source.slice(k + 1);
  if (kind === "quest" || kind === "goal") {
    const key = ".quest." + id;
    const zone = module.zones?.[key];
    if (
      !zone ||
      game.script !== module.id ||
      (zone.see === "self" && (publicOnly || seat.id !== game.me))
    )
      return;
    const owner = kind === "goal" ? game.players[0] : seat;
    const value = owner?.fanState?.[module.id]?.[key];
    return {
      amount:
        typeof value === "string" &&
        ["进行中", "已完成", "已失败", "分支关闭"].includes(value)
          ? value
          : "未开始",
      cards: zone.note ? [zone.note] : [],
    };
  }
  if (kind === "entity") {
    const type = module.entities?.find((e) => e.id === id);
    if (!type) return;
    const units = (game.modEntities ?? []).filter(
      (e) =>
        e.module === module.id &&
        e.type === id &&
        (!each || e.owner === seat.id),
    );
    return {
      amount: units.length,
      cards: units.map((e) => {
        const owner =
          e.owner === null
            ? "中立"
            : game.players.find((v) => v.id === e.owner)?.name;
        const props = (type.stats ?? []).flatMap((stat) => {
          if (stat.hidden && (publicOnly || e.owner !== game.me)) return [];
          const v = e.stats[stat.name];
          return typeof v === "number" ? [stat.name + " " + v] : [];
        });
        return [owner, e.site, "耐久 " + (e.stats.hp ?? "—"), ...props]
          .filter(Boolean)
          .join(" · ");
      }),
    };
  }
  if (kind === "status") {
    if (!module.statuses?.some((d) => d.name === id)) return;
    const cells = seat.fanState?.[module.id]?.["status.cells"];
    const matches = Array.isArray(cells)
      ? cells.filter((c) => c?.name === id && Number.isSafeInteger(c.stacks))
      : [];
    return {
      amount: matches.reduce((sum, c) => sum + c.stacks, 0) + " 层",
      cards: matches.map((c) =>
        [
          c.host || "玩家",
          c.stacks + " 层",
          c.remaining ? "余 " + c.remaining + " 回合" : "持续",
        ].join(" · "),
      ),
    };
  }
  if (kind === "resource") {
    const key = RESOURCES.find((r) => r === id);
    if (key) return { amount: seat.wallet[key] };
  }
  if (kind === "good") return { amount: seat.goods?.[id] ?? 0 };
  if (kind === "zone") {
    const zone = module.zones?.[id];
    const v = zone?.variable;
    if (
      !zone ||
      !v ||
      (zone.see === "self" && (publicOnly || seat.id !== game.me))
    )
      return;
    const who = v.scope === "table" ? game.players[0] : seat;
    const home = variableHome(game, module.id, id, v);
    const value =
      who?.fanState?.[home]?.[id] ??
      (v.type === "timer" ? readVariable(game, zone, undefined) : zone.start);
    return {
      amount:
        typeof value === "number" || typeof value === "boolean"
          ? value
          : variableText(value),
    };
  }
  if (kind === "deck") {
    const deck = module.decks?.find((d) => d.id === id);
    if (!deck) return;
    const projected = seat.fanState?.[module.id]?.[".custom-deck." + id] as
      | {
          held: number;
          visible: { id: string; used: number; shown: boolean }[];
        }
      | undefined;
    if (!projected) return { amount: 0, cards: [] };
    if (!Array.isArray(projected.visible) || !Number.isInteger(projected.held))
      return;
    const cards = projected.visible.flatMap((c) => {
      if (
        !c.shown &&
        deck.see !== "all" &&
        (publicOnly || seat.id !== game.me || deck.see !== "self")
      )
        return [];
      const type = deck.cards.find((d) => d.id === c.id);
      if (!type) return [];
      const left =
        type.after !== "keep" && type.uses && type.uses > 1
          ? "（余 " + (type.uses - c.used) + " 次）"
          : "";
      return [type.name + left];
    });
    const hidden = projected.held - cards.length;
    if (hidden > 0) cards.push("暗牌 × " + hidden);
    return { amount: projected.held, cards };
  }
}

/** A pre-existing legal action, submitted through the normal confirmation UI. */
function allowed(game: PlayerView, seat: Seat, module: FanModule, id: string) {
  if (id.startsWith("table:")) {
    if (game.script !== module.id) return;
  } else if (id.startsWith("expert:")) {
    if (!module.expert || seat.oripathy?.entrepreneur !== module.expert.id)
      return;
  } else return;
  return game.actions.find(
    (a) =>
      a.id === id &&
      a.command.type === "ability" &&
      a.command.action === (id.startsWith("table:") ? id : id.slice(7)),
  );
}
function Item({
  game,
  onAct,
  module,
  item,
  me,
  publicOnly,
}: Dashboard & {
  module: FanModule;
  item: PanelItem;
  me: Seat;
  publicOnly: boolean;
}) {
  const key = item.source ?? "";
  if (
    item.gate &&
    !showPanelItem(
      item.gate,
      inspect(game, me, module, item.gate.source, publicOnly, false)?.amount,
    )
  )
    return null;
  if (item.type === "section")
    return (
      <strong>
        {item.icon} {item.label}
      </strong>
    );
  if (item.type === "dialogue")
    return (
      <Dialogue
        item={item}
        src={item.image ? panelImage(module.id, item.image) : undefined}
      />
    );
  if (item.type === "skills") {
    if (publicOnly) return null;
    return (
      <>
        <strong>
          {item.icon} {item.label}
        </strong>
        {(module.commands ?? []).map((c) => (
          <Item
            key={c.id}
            game={game}
            me={me}
            module={module}
            publicOnly={publicOnly}
            onAct={onAct}
            item={{
              type: "action",
              label: c.label,
              icon: c.icon,
              source: "command:" + c.id,
            }}
          />
        ))}
      </>
    );
  }
  if (
    publicOnly &&
    (item.type === "action" ||
      (key.startsWith("zone:") &&
        module.zones?.[key.slice(5)]?.see === "self") ||
      (item.type === "quest" &&
        module.zones?.[".quest." + key.slice(key.indexOf(":") + 1)]?.see !==
          "all"))
  )
    return null;
  const title = (
    <span>
      {item.icon && <i aria-hidden="true">{item.icon} </i>}
      {item.label}
    </span>
  );
  if (item.type === "text") return <p data-tone={item.tone}>{title}</p>;
  if (item.type === "action" && key.startsWith("command:")) {
    const actionId = key.slice(8);
    const def = module.commands?.find((d) => d.id === actionId);
    const options = def
      ? game.actions.filter(
          (a) =>
            a.command.type === "ability" &&
            a.id === a.command.action &&
            commandMatches(a.id, module.id, actionId),
        )
      : [];
    const issue = game.commandIssues?.find(
      (v) => v.module === module.id && v.id === actionId,
    );
    if (!options.length)
      return !def || issue ? (
        <button type="button" disabled>
          {title}
          <small>{issue?.reason ?? "绑定已失效"}</small>
        </button>
      ) : null;
    return (
      <>
        {options.map((a) => (
          <button
            key={a.id}
            type="button"
            disabled={!onAct}
            title={a.hint}
            onClick={() => onAct?.(a)}
          >
            {title}
            <small>
              {a.label}
              {a.hint ? " · " + a.hint : ""}
            </small>
          </button>
        ))}
      </>
    );
  }
  if (item.type === "action") {
    const action = allowed(game, me, module, key);
    return (
      <button
        type="button"
        disabled={!action || !onAct}
        onClick={() => {
          if (action) onAct?.(action);
        }}
      >
        {title}
        <small>
          {!action ? "当前不可用" : !onAct ? "暂时不能操作" : action.label}
        </small>
      </button>
    );
  }
  return (
    <div>
      {title}
      {(item.each ? game.players : [me]).map((seat) => {
        const data = inspect(game, seat, module, key, publicOnly, !!item.each);
        const value = data?.amount;
        return (
          <div key={seat.id} className="wm-panel-result">
            {item.each && <small>{seat.name}</small>}
            {metered(item.type) && typeof value === "number" && (
              <progress
                aria-label={item.label + " " + seat.name}
                value={Math.max(0, value)}
                max={item.max}
              />
            )}
            <b style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>
              {value === undefined
                ? "—"
                : typeof value === "boolean"
                  ? value
                    ? "是"
                    : "否"
                  : value}
              {metered(item.type) && " / " + item.max}
            </b>
            {item.type !== "counter" &&
              !metered(item.type) &&
              !!data?.cards?.length && (
                <small className="wm-panel-hand">{data.cards.join("、")}</small>
              )}
          </div>
        );
      })}
    </div>
  );
}
function panelImage(module: string, name: string) {
  const hash = packOf(module);
  if (!hash) return;
  return assetUrl(packImage(hash, name));
}

export function WorkshopPanels({ game, onAct }: Dashboard) {
  const [spectating, setSpectating] = useState(false);
  const own = game.players.find((p) => p.id === game.me);
  const me = own ?? game.players[0];
  if (!me) return null;
  const publicOnly = spectating || !own;
  return (
    <>
      {game.modLinks?.map(({ id }) => {
        const module = fanModule(id);
        if (!module?.panel) return null;
        return (
          <WorkshopPanelFrame
            key={id}
            panel={module.panel}
            design={loadedPack(packOf(id) ?? "")?.design}
            image={(key) => panelImage(id, key)}
          >
            {own && (
              <label className="wm-panel-observe">
                <input
                  type="checkbox"
                  checked={spectating}
                  onChange={(e) => setSpectating(e.target.checked)}
                />{" "}
                仅看公开信息
              </label>
            )}
            {module.panel.items.map((item, i) => (
              <PanelCell key={i} item={item}>
                <Item
                  game={game}
                  onAct={onAct}
                  module={module}
                  me={me}
                  item={item}
                  publicOnly={publicOnly}
                />
              </PanelCell>
            ))}
          </WorkshopPanelFrame>
        );
      })}
    </>
  );
}
