import { useState, type DragEvent } from "react";
import { assetUrl } from "../resource-media.ts";
import {
  FACILITY_BY_ID,
  facilityText,
} from "../../../../packages/rules/src/data.ts";
import {
  BLUEPRINT_TITLES,
  type BlueprintMode,
} from "../../../../packages/rules/src/oripathy-data.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import type { CardDetail } from "./ActionComposer.tsx";

/** Which of Martin's three blueprint moves the open decision is, if any. */
export function blueprintMode(game: PlayerView): BlueprintMode | null {
  // A card pack's entrepreneur asks the same under its own name.
  const what = (title = "") => title.slice(title.indexOf("：") + 1);
  if (!/^o:blueprint-(swap|stack)$/.test(game.decision?.kind ?? ""))
    return null;
  const title = what(game.decision!.title);
  const entry = Object.entries(BLUEPRINT_TITLES).find(
    ([, v]) => what(v) === title,
  );
  return entry ? (entry[0] as BlueprintMode) : null;
}

const MODE_TEXT: Record<BlueprintMode, { tag: string; text: string }> = {
  swap: {
    tag: "互换",
    text: "图纸进入公共供应，顶替那张设施；被换下的设施收进你的私人图纸。",
  },
  below: {
    tag: "放到下方",
    text: "图纸压在那张设施下面，原设施仍在最上层、照常可建设。",
  },
  above: {
    tag: "盖到上方",
    text: "图纸盖在那张设施上面成为最上层，原设施被压到下面，暂时不能建设。",
  },
};

const facility = (instance: string) => FACILITY_BY_ID[instance.split("@")[0]];
const COLOR_NAMES: Record<string, string> = {
  red: "红",
  blue: "蓝",
  yellow: "黄",
};
/** Blueprints share a name across colours; the colour tells them apart. */
const named = (instance: string) => {
  const card = facility(instance);
  // A facility of every colour has no colour to tell it apart by.
  const color = COLOR_NAMES[card.color];
  return color ? `${color}色${card.name}` : card.name;
};

/**
 * Martin's blueprint moves: the private blueprints on the left, the public
 * supply on the right. Drag a blueprint onto a same-colour supply card (or
 * click one, then the other) to pick the move.
 */
export function BlueprintPicker({
  game,
  mode,
  selected,
  onSelect,
  onDetail,
  disabled,
}: {
  game: PlayerView;
  mode: BlueprintMode;
  selected: LegalAction | null;
  onSelect: (a: LegalAction | null) => void;
  onDetail: (d: CardDetail) => void;
  disabled: boolean;
}) {
  const options = game.actions.flatMap((action) => {
    const [market, blueprint] = (action.command.optionId ?? "").split("|");
    return market && blueprint ? [{ action, market, blueprint }] : [];
  });
  const me = game.players.find((p) => p.id === game.me)!;
  const blueprints = me.oripathy?.blueprint ?? [];
  // Copies of the same blueprint are interchangeable: show each kind once.
  const kinds = [...new Set(blueprints.map((v) => v.split("@")[0]))];
  const picked = options.find((o) => o.action.id === selected?.id);
  const [kind, setKind] = useState(() =>
    picked ? picked.blueprint.split("@")[0] : "",
  );
  const [over, setOver] = useState("");
  const optionFor = (market: string, k = kind) =>
    options.find((o) => o.market === market && o.blueprint.startsWith(`${k}@`));
  const drop = (market: string) => {
    setOver("");
    const option = optionFor(market);
    if (option && !disabled) onSelect(option.action);
  };
  const { tag, text } = MODE_TEXT[mode];
  const detail = (instance: string) => {
    const card = facility(instance);
    onDetail({
      title: card.name,
      image: card.image,
      text: facilityText(card.id),
    });
  };
  return (
    <div className="blueprint-picker" data-mode={mode}>
      <p className="blueprint-mode" role="note">
        <b>{tag}</b>
        {text}只能选择与图纸同色的设施。
      </p>
      <div className="blueprint-columns">
        <section aria-label="我的私人图纸">
          <h3>
            <b>1</b> 我的私人图纸
          </h3>
          <div className="blueprint-cards">
            {kinds.map((k) => {
              const card = FACILITY_BY_ID[k];
              const usable = options.some((o) =>
                o.blueprint.startsWith(`${k}@`),
              );
              const count = blueprints.filter((v) =>
                v.startsWith(`${k}@`),
              ).length;
              return (
                <div className="blueprint-card" key={k}>
                  <button
                    className={kind === k ? "picked" : ""}
                    data-color={card.color}
                    aria-label={`选择图纸 ${named(k)}`}
                    aria-pressed={kind === k}
                    disabled={disabled || !usable}
                    draggable={!disabled && usable}
                    onDragStart={(event: DragEvent) => {
                      event.dataTransfer.setData("text/plain", k);
                      event.dataTransfer.effectAllowed = "move";
                      setKind(k);
                      if (picked && !picked.blueprint.startsWith(`${k}@`))
                        onSelect(null);
                    }}
                    onDragEnd={() => setOver("")}
                    onClick={() => {
                      setKind(k);
                      if (picked && !picked.blueprint.startsWith(`${k}@`))
                        onSelect(null);
                    }}
                  >
                    <img src={assetUrl(card.image)} alt="" draggable={false} />
                    <strong>{named(k)}</strong>
                    {count > 1 && <small>×{count}</small>}
                  </button>
                  <button
                    className="subtle-button"
                    aria-label={`查看图纸 ${named(k)} 的牌面`}
                    onClick={() => detail(k)}
                  >
                    牌面 ↗
                  </button>
                </div>
              );
            })}
          </div>
        </section>
        <section aria-label="公共设施供应">
          <h3>
            <b>2</b> 拖到同色的公共设施上
          </h3>
          <div className="blueprint-cards">
            {game.market.map((market) => {
              const card = facility(market);
              const option = kind ? optionFor(market) : undefined;
              const isPicked = picked?.market === market;
              const under = game.oripathy?.marketUnder[market]?.length ?? 0;
              const art = isPicked ? facility(picked.blueprint) : null;
              return (
                <div
                  className={`blueprint-card supply-target ${option ? "can-drop" : kind ? "cannot-drop" : ""} ${over === market ? "drag-over" : ""}`}
                  key={market}
                  data-instance={market}
                  onDragOver={(event) => {
                    if (!option) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setOver(market);
                  }}
                  onDragLeave={() => over === market && setOver("")}
                  onDrop={(event) => {
                    event.preventDefault();
                    drop(market);
                  }}
                >
                  <button
                    className={isPicked ? "picked" : ""}
                    data-color={card.color}
                    aria-label={`图纸${tag}：${named(market)}`}
                    aria-pressed={isPicked}
                    disabled={disabled || !option}
                    onClick={() => drop(market)}
                  >
                    <span className="blueprint-stack">
                      {art && mode === "above" && (
                        <img
                          className="blueprint-ghost above"
                          src={assetUrl(art.image)}
                          alt=""
                        />
                      )}
                      <img
                        src={assetUrl(
                          art && mode === "swap" ? art.image : card.image,
                        )}
                        alt=""
                        draggable={false}
                      />
                      {art && mode === "below" && (
                        <img
                          className="blueprint-ghost below"
                          src={assetUrl(art.image)}
                          alt=""
                        />
                      )}
                    </span>
                    <strong>{named(market)}</strong>
                    {!!under && <small>下有 {under} 张</small>}
                  </button>
                  <button
                    className="subtle-button"
                    aria-label={`查看设施 ${named(market)} 的牌面`}
                    onClick={() => detail(market)}
                  >
                    牌面 ↗
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>
      <p className="blueprint-result" aria-live="polite">
        {picked
          ? `${named(picked.blueprint)} ${
              mode === "swap"
                ? `与 ${named(picked.market)} 互换：图纸进入供应，${named(picked.market)} 收进你的私人图纸。`
                : mode === "below"
                  ? `放到 ${named(picked.market)} 下方：${named(picked.market)} 仍在最上层。`
                  : `盖在 ${named(picked.market)} 上方：成为最上层，${named(picked.market)} 压到下面。`
            }`
          : kind
            ? "把图纸拖到右侧亮起的同色设施上，或直接点那张设施。"
            : "先在左侧选一张私人图纸。"}
      </p>
    </div>
  );
}
