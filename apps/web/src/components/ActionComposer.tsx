import { fanExpert } from "../../../../packages/rules/src/fan/index.ts";
import { assetUrl } from "../resource-media.ts";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ENTERPRISE_IMAGES,
  ENTERPRISE_NAMES,
  ENTERPRISE_TEXT,
  FACILITY_BY_ID,
  facilityText,
  PATTERN_BY_ID,
  RESOURCE_NAMES,
  ROLE_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  Player,
  PlayerView,
  Resource,
} from "../../../../packages/rules/src/types.ts";
import { patternMatches } from "../../../../packages/rules/src/engine.ts";
import { ResourceToken } from "./TablePieces.tsx";
import { BuildPatterns } from "./BuildPatterns.tsx";
import { useBuildDrag } from "../build-drag.ts";
import { describePayment, patternChances } from "../build-preview.ts";
import { departmentDetail, type CardDetail } from "./EnterprisePanel.tsx";
import { LabSwitchGain } from "./LabSwitchGain.tsx";
import { CardFace } from "./CardArtwork.tsx";
import { PatternPicker } from "./SupplyWindow.tsx";
import { EnterpriseChoices, enterpriseForImage } from "./EnterpriseChoices.tsx";
import { ActionEmblem } from "./ActionEmblem.tsx";
import { NamedText } from "./NamedText.tsx";
import { SubsidyPayment } from "./SubsidyPayment.tsx";
import { OwnWallet, PlayerResourceStrip } from "./ResourceStock.tsx";
import { FACILITY_CHOICE_KINDS, FacilityChoices } from "./FacilityChoices.tsx";

/** Option text that spends, gains or trades resources (至纯源石 included). */
const WALLET_WORDS = /源岩|源石|异铁|金券/;
import {
  ORIPATHY_ENTERPRISE_TEXT,
  oripathyEnterpriseImage,
} from "../../../../packages/rules/src/oripathy-data.ts";
import { OripathyChoices } from "./OripathyPanel.tsx";
import { BlueprintPicker, blueprintMode } from "./BlueprintPicker.tsx";
import {
  HUB_COLOR_NAMES,
  HubsLeft,
  buildsHub,
  facilityDetail,
} from "./HubsLeft.tsx";

/** The facilities under the top one of a stacked cell, top first. */
const buriedNames = (b?: PlayerView["players"][number]["built"][number]) =>
  (b?.layers ?? []).map((v) => FACILITY_BY_ID[v.cardId]?.name ?? "未知设施");

/** The basic resources 极境's strategy would bring now: the lowest ones. */
function elysiumGain(
  wallet: PlayerView["players"][number]["wallet"],
): Resource[] {
  const basic: Resource[] = ["rock", "ore", "iron"];
  const min = Math.min(...basic.map((r) => wallet[r]));
  return basic.filter((r) => wallet[r] === min);
}

export type { CardDetail };
type Choice = NonNullable<PlayerView["decision"]>["options"][number];
const displayLabel = (label: string) =>
  label.replace(/ · 格 (\d+)/g, (_, n: string) => ` · 第 ${Number(n) + 1} 格`);

/**
 * A company named by a choice that has no card of its own, such as one of
 * the companies to upgrade: its board, so its levels are a click away.
 */
function companyImage(game: PlayerView, option: Choice) {
  if (option.image || !game.activeEnterprises.includes(option.id)) return;
  if (ENTERPRISE_NAMES[option.id] !== option.label) return;
  return game.oripathy
    ? (oripathyEnterpriseImage(option.id) ?? ENTERPRISE_IMAGES[option.id])
    : ENTERPRISE_IMAGES[option.id];
}

export function choiceDetail(game: PlayerView, choice: Choice): CardDetail {
  const option = {
    ...choice,
    image: choice.image ?? companyImage(game, choice),
  };
  if (game.decision?.kind === "lab") {
    const lab = departmentDetail(Number(option.id), game);
    if (lab) return { ...lab, text: `本次选择：${option.label}\n${lab.text}` };
  }
  const role = Object.values(ROLE_BY_ID).find((c) => c.image === option.image);
  const facility = Object.values(FACILITY_BY_ID).find(
    (c) => c.image === option.image,
  );
  const pattern = Object.values(PATTERN_BY_ID).find(
    (c) => c.image === option.image,
  );
  const company = enterpriseForImage(option.image);
  const text = role
    ? `策略：${role.strategy}\n计谋：${role.tactic}`
    : facility
      ? facilityText(facility.id)
      : pattern
        ? pattern.description
        : company
          ? game.oripathy
            ? (ORIPATHY_ENTERPRISE_TEXT[company] ?? ENTERPRISE_TEXT[company])
            : ENTERPRISE_TEXT[company]
          : "";
  return {
    title:
      role?.name ??
      facility?.name ??
      pattern?.name ??
      (company ? ENTERPRISE_NAMES[company] : option.label),
    image: option.image,
    text: [`本次选择：${option.label}`, text].filter(Boolean).join("\n"),
  };
}

const actionHelp: Record<string, string> = {
  deploy: "先开始部署，再在棋盘上点选一个高亮位置，放置你的影响力。",
  shift: "先点选自己的影响力，再选择目的地。你可以移动最多两次。",
  explore: "在棋盘选择未知资源点，查看路费，探索后亲自选择事件结果。",
  city: "选择城市停靠点，查看移动费用，再确认移动。",
  build: "从可建设的设施中选牌，选择城市格和付款方式，再确认建设。",
};

function BuildPicker({
  game,
  selected,
  onSelect,
  onDetail,
  disabled,
  preferredFacility,
  walletShown,
}: {
  game: PlayerView;
  selected: LegalAction | null;
  onSelect: (a: LegalAction | null) => void;
  onDetail: (d: CardDetail) => void;
  disabled: boolean;
  preferredFacility?: string;
  walletShown: boolean;
}) {
  const [chosen, setInstance] = useState(() =>
    preferredFacility &&
    game.actions.some((a) =>
      a.command.optionId?.startsWith(`${preferredFacility}:`),
    )
      ? preferredFacility
      : "",
  );
  const [chosenCell, setCell] = useState("");
  const options = game.actions.flatMap((action) => {
    const match = /^(.+):(\d+|instruction):(resources|cash|free)$/.exec(
      action.command.optionId ?? "",
    );
    return match
      ? [{ action, instance: match[1], cell: match[2], mode: match[3] }]
      : [];
  });
  const cards = [...new Set(options.map((o) => o.instance))];
  const player = game.players.find((p) => p.id === game.me)!;
  /** The city cells a card may go to. */
  const cellsFor = (id: string) => [
    ...new Set(
      options
        .filter((o) => o.instance === id && o.cell !== "instruction")
        .map((o) => o.cell),
    ),
  ];
  // Which cards complete a pattern, and in which cells.
  const chances = useMemo(
    () =>
      new Map(
        cards.map((id) => [
          id,
          patternChances(game, id, cellsFor(id)).filter((p) => p.after.length),
        ]),
      ),
    [game],
  );
  const { root, preview } = useBuildDrag(!disabled, (id, cell, moved) => {
    // Moved to another cell, it is still paid for the way it was.
    const mode =
      moved && options.find((o) => o.action.id === selected?.id)?.mode;
    const same = options.find(
      (o) => o.instance === id && o.cell === cell && o.mode === mode,
    );
    setInstance(id);
    setCell(cell);
    onSelect(same?.action ?? null);
  });
  const instance = preview?.id ?? chosen;
  const cell = preview ? preview.cell : chosenCell;
  // Moving from cell to cell keeps the prices, or the window would jump.
  const paying = preview ? (preview.from ? chosenCell : "") : chosenCell;
  const placedImage = instance && FACILITY_BY_ID[instance.split("@")[0]]?.image;
  const buildSite = fanExpert(player.oripathy?.entrepreneur)?.presentation
    ?.buildSite;
  const stacked = Object.entries(player.built).filter(
    ([, b]) => b.layers?.length,
  );
  // Where a card comes from when it is not the public supply.
  const source = (id: string) => {
    const holder = player.persistent.find((v) => v.stash.includes(id));
    if (holder) return `${ROLE_BY_ID[holder.roleId]?.name ?? "角色"}暂存`;
    if (player.oripathy?.blueprint.includes(id)) return "自己的图纸";
    return "";
  };
  return (
    <div className="build-picker" ref={root}>
      {/* A long supply (Martin's blueprints, stacked builds) must not push
          the city and payment out of sight: they keep their own column. The
          two columns share a box so that column stops above the patterns. */}
      <div className="build-main">
        <div className="build-choice">
          <h3>
            <b>1</b> 选择设施
          </h3>
          <div className="build-cards">
            {cards.map((id) => {
              const card = FACILITY_BY_ID[id.split("@")[0]];
              const from = source(id);
              return (
                <div className="build-card" key={id}>
                  <button
                    data-build-id={id}
                    className={instance === id ? "picked" : ""}
                    aria-label={`选择设施 ${card.name}${from ? `（${from}）` : ""}`}
                    aria-pressed={instance === id}
                    disabled={disabled}
                    onClick={() => {
                      setInstance(id);
                      setCell("");
                      onSelect(null);
                    }}
                  >
                    <img src={assetUrl(card.image)} alt="" />
                    <strong>{card.name}</strong>
                    {!!chances.get(id)?.length && (
                      <span
                        className="card-pattern-badge"
                        title={chances
                          .get(id)!
                          .map(
                            (p) =>
                              `建在 ${p.after.map((c) => Number(c) + 1).join("、")} 号格可组成「${PATTERN_BY_ID[p.id].name}」`,
                          )
                          .join("\n")}
                      >
                        可成样式
                      </span>
                    )}
                    {from && <span className="supply-held-tag">{from}</span>}
                  </button>
                  <button
                    className="subtle-button"
                    aria-label={`查看${card.name}的牌面`}
                    onClick={() =>
                      onDetail({
                        title: card.name,
                        image: card.image,
                        text: facilityDetail(game, card.id),
                      })
                    }
                  >
                    牌面 ↗
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <div className="build-steps">
          {/* The city is there from the start; a card opens its cells. */}
          {
            <>
              {instance && buildsHub(instance.split("@")[0]) && (
                <HubsLeft game={game} />
              )}
              <h3>
                <b>2</b>{" "}
                {options.some((o) => o.cell === "instruction")
                  ? "选择建设位置"
                  : "放入城市"}
                {!instance && (
                  <small className="build-steps-hint">
                    先在左边选一张设施，或直接拖进来
                  </small>
                )}
              </h3>
              {options.some(
                (o) => o.instance === instance && o.cell === "instruction",
              ) && (
                <button
                  type="button"
                  data-drop="instruction"
                  data-moving={
                    chosenCell === "instruction" ? chosen : undefined
                  }
                  className={`instruction-site ${preview && cell === "instruction" ? "is-target" : ""}`}
                  aria-pressed={cell === "instruction"}
                  disabled={disabled}
                  onClick={() => {
                    setCell("instruction");
                    onSelect(null);
                  }}
                >
                  {buildSite?.label ?? "额外建设位置"}
                  {buildSite?.hint && <small>{buildSite.hint}</small>}
                </button>
              )}
              <div
                className={`build-city-grid ${instance ? "" : "is-idle"} ${preview ? "is-dragging" : ""}`}
                aria-label="选择建设城市格"
              >
                {Array.from({ length: 12 }, (_, i) => {
                  const built = player.built[i];
                  const buried = buriedNames(built);
                  const legal = options.some(
                    (o) => o.instance === instance && o.cell === String(i),
                  );
                  const completes = (chances.get(instance) ?? []).filter((p) =>
                    p.after.includes(String(i)),
                  );
                  const here = cell === String(i);
                  // The card lies in the cell it was put in.
                  const placed = here && !!placedImage;
                  return (
                    <button
                      key={i}
                      data-drop={i}
                      data-moving={
                        chosenCell === String(i) ? chosen : undefined
                      }
                      data-completes={completes.length || undefined}
                      disabled={disabled || !legal}
                      aria-label={`城市 ${i + 1}${built ? `，已有${FACILITY_BY_ID[built.cardId].name}${built.used ? "，已用于宣告" : ""}${buried.length ? `，已叠建 ${buried.length + 1} 层，下层${buried.join("、")}` : ""}` : "，空地"}`}
                      title={
                        [
                          completes.length &&
                            `建在这里可组成${completes.map((p) => `「${PATTERN_BY_ID[p.id].name}」`).join("")}`,
                          buried.length &&
                            `已叠建 ${buried.length + 1} 层\n上层：${FACILITY_BY_ID[built.cardId].name}\n下层：${buried.join("、")}`,
                        ]
                          .filter(Boolean)
                          .join("\n") || undefined
                      }
                      aria-pressed={here}
                      className={`${here ? "picked" : ""} ${here && preview ? "is-target" : ""} ${preview?.from === String(i) ? "is-origin" : ""} ${built && legal ? "can-overbuild" : ""} ${built?.used ? "is-declared" : ""}`}
                      onClick={() => {
                        setCell(String(i));
                        onSelect(null);
                      }}
                    >
                      {placed ? (
                        <img src={assetUrl(placedImage)} alt="" />
                      ) : built ? (
                        <img
                          src={assetUrl(FACILITY_BY_ID[built.cardId].image)}
                          alt={FACILITY_BY_ID[built.cardId].name}
                        />
                      ) : (
                        <span>+</span>
                      )}
                      <small>{i + 1}</small>
                      {completes.length > 0 && (
                        <em className="completes-label">成样式</em>
                      )}
                      {built?.used && (
                        <span className="declared-label">已宣告</span>
                      )}
                      {!!buried.length && (
                        <span className="stacked-label">
                          已叠 {buried.length + 1} 层
                        </span>
                      )}
                      {built && legal && (
                        <span className="overbuild-label">可叠建</span>
                      )}
                    </button>
                  );
                })}
              </div>
              {stacked.length > 0 && (
                <p className="stacked-hint">
                  已叠建的格子：
                  {stacked
                    .map(
                      ([i, b]) =>
                        `${Number(i) + 1} 号格「${FACILITY_BY_ID[b.cardId].name}」下面压着${buriedNames(
                          b,
                        )
                          .map((name) => `「${name}」`)
                          .join("")}`,
                    )
                    .join("；")}
                  。
                </p>
              )}
              {Object.values(player.built).some((b) => b?.used) && (
                <p className="declared-hint">
                  标「已宣告」的设施已经用于宣告过样式，不能再参与新的样式宣告；规划样式时请避开这些格子。
                </p>
              )}
            </>
          }
          {paying !== "" && (
            <>
              <h3>
                <b>3</b> 选择付款方式
                {/* What you hold, to weigh the two prices against. */}
                {!walletShown && (
                  <span
                    className="payment-wallet"
                    role="group"
                    aria-label="你的资源"
                  >
                    <PlayerResourceStrip wallet={player.wallet} />
                  </span>
                )}
              </h3>
              <div className="action-list payment-options">
                {options
                  .filter((o) => o.instance === instance && o.cell === paying)
                  .map(({ action, mode }) => (
                    <button
                      key={action.id}
                      className={`action-button ${selected?.id === action.id ? "picked" : ""}`}
                      aria-pressed={selected?.id === action.id}
                      disabled={disabled}
                      onClick={() => onSelect(action)}
                    >
                      <span>
                        {mode === "resources"
                          ? "支付资源"
                          : mode === "cash"
                            ? "支付金券"
                            : "免费建设"}
                        <small>{action.label.split(" · ").at(-1)}</small>
                      </span>
                      <PaidResult game={game} action={action} mode={mode} />
                    </button>
                  ))}
              </div>
            </>
          )}
        </div>
      </div>
      <BuildPatterns
        game={game}
        instance={instance}
        cell={cell}
        onDetail={onDetail}
        cells={cellsFor(instance)}
      />
    </div>
  );
}

/** 「金券 20 → 10」 beside a price: only what the payment changes. */
function PaidResult({
  game,
  action,
  mode,
}: {
  game: PlayerView;
  action: LegalAction;
  mode: string;
}) {
  const payment = describePayment(
    game,
    action.label.split(" · ").at(-1) ?? "",
    mode,
  );
  if (!payment.changes.length)
    return (
      <span className="paid-result" data-payment={payment.kind}>
        {payment.label}
      </span>
    );
  return (
    <span className="paid-result" data-payment={payment.kind}>
      {payment.changes.map((c) => (
        <span
          key={c.resource}
          aria-label={`付款后${RESOURCE_NAMES[c.resource]} ${c.before} 变为 ${c.after}`}
        >
          <ResourceToken type={c.resource} />
          {c.before}
          <i aria-hidden="true">→</i>
          <b>{c.after}</b>
        </span>
      ))}
    </span>
  );
}

/**
 * The logistics hub's free extension: pick one of the hubs still on offer,
 * then a free cell of your city. No payment step, the build is free.
 */
function ExtensionPicker({
  game,
  selected,
  onSelect,
  onDetail,
  disabled,
}: {
  game: PlayerView;
  selected: LegalAction | null;
  onSelect: (a: LegalAction | null) => void;
  onDetail: (d: CardDetail) => void;
  disabled: boolean;
}) {
  const options = game.actions.flatMap((action) => {
    const match = /^(extension-[a-z]+):(\d+)$/.exec(
      action.command.optionId ?? "",
    );
    return match ? [{ action, hub: match[1], cell: match[2] }] : [];
  });
  const skip = game.actions.find((a) => a.command.optionId === "no");
  const hubs = [...new Set(options.map((o) => o.hub))];
  const picked = options.find((o) => o.action.id === selected?.id);
  const [hub, setHub] = useState(() => (hubs.length === 1 ? hubs[0] : ""));
  const player = game.players.find((p) => p.id === game.me)!;
  const hubName = (id: string) =>
    `${HUB_COLOR_NAMES[FACILITY_BY_ID[id].color] ?? ""}色延伸枢纽`;
  return (
    <div className="build-picker extension-picker">
      <h3>
        <b>1</b> 选择延伸枢纽
      </h3>
      <div className="build-cards">
        {hubs.map((id) => {
          const card = FACILITY_BY_ID[id];
          return (
            <div className="build-card" key={id} data-hub={card.color}>
              <button
                className={hub === id ? "picked" : ""}
                aria-label={`选择${hubName(id)}`}
                aria-pressed={hub === id}
                disabled={disabled}
                onClick={() => {
                  setHub(id);
                  if (picked && picked.hub !== id) onSelect(null);
                }}
              >
                <img src={assetUrl(card.image)} alt="" />
                <strong>{hubName(id)}</strong>
              </button>
              <button
                className="subtle-button"
                aria-label={`查看${hubName(id)}的牌面`}
                onClick={() =>
                  onDetail({
                    title: hubName(id),
                    image: card.image,
                    text: facilityText(card.id),
                  })
                }
              >
                牌面 ↗
              </button>
            </div>
          );
        })}
      </div>
      <h3>
        <b>2</b> 放入城市
      </h3>
      <div className="build-city-grid" aria-label="选择延伸枢纽的城市格">
        {Array.from({ length: 12 }, (_, i) => {
          const built = player.built[i];
          const option = options.find(
            (o) => o.hub === hub && o.cell === String(i),
          );
          const isPicked = picked?.cell === String(i) && picked.hub === hub;
          return (
            <button
              key={i}
              disabled={disabled || !option}
              aria-label={`城市 ${i + 1}${built ? `，已有${FACILITY_BY_ID[built.cardId].name}${built.used ? "，已用于宣告" : ""}` : "，空地"}`}
              aria-pressed={isPicked}
              className={`${isPicked ? "picked" : ""} ${built?.used ? "is-declared" : ""}`}
              onClick={() => option && onSelect(option.action)}
            >
              {built ? (
                <img
                  src={assetUrl(FACILITY_BY_ID[built.cardId].image)}
                  alt={FACILITY_BY_ID[built.cardId].name}
                />
              ) : isPicked ? (
                <img src={assetUrl(FACILITY_BY_ID[hub].image)} alt="" />
              ) : (
                <span>+</span>
              )}
              <small>{i + 1}</small>
              {built?.used && <span className="declared-label">已宣告</span>}
            </button>
          );
        })}
      </div>
      <div className="extension-terms">
        <p>
          <b>免费建设</b>：不支付资源或金券，建成时失去 1 分。
          {!hub && " 先在左侧选择一张枢纽。"}
        </p>
        {skip && (
          <button
            className={`action-button ${selected?.id === skip.id ? "picked" : ""}`}
            aria-pressed={selected?.id === skip.id}
            disabled={disabled}
            onClick={() => onSelect(skip)}
          >
            <span>跳过，不建设延伸枢纽</span>
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Martin Fisher's extra core command tower: a skill placement, so there is no
 * card or payment to choose, only a free cell of your own city.
 */
function CorePicker({
  game,
  selected,
  onSelect,
  onDetail,
  disabled,
}: {
  game: PlayerView;
  selected: LegalAction | null;
  onSelect: (a: LegalAction | null) => void;
  onDetail: (d: CardDetail) => void;
  disabled: boolean;
}) {
  const card = FACILITY_BY_ID.core;
  const player = game.players.find((p) => p.id === game.me)!;
  const options = game.actions.filter((a) =>
    /^\d+$/.test(a.command.optionId ?? ""),
  );
  return (
    <div className="build-picker extension-picker core-picker">
      <h3>
        <b>1</b> 放置的设施
      </h3>
      <div className="build-cards">
        <div className="build-card">
          <button className="picked" aria-pressed disabled>
            <img src={assetUrl(card.image)} alt="" />
            <strong>{card.name}</strong>
          </button>
          <button
            className="subtle-button"
            aria-label={`查看${card.name}的牌面`}
            onClick={() =>
              onDetail({
                title: card.name,
                image: card.image,
                text: facilityText(card.id),
              })
            }
          >
            牌面 ↗
          </button>
        </div>
      </div>
      <h3>
        <b>2</b> 放入城市
      </h3>
      <div className="build-city-grid" aria-label="选择核心指挥塔的城市格">
        {Array.from({ length: 12 }, (_, i) => {
          const built = player.built[i];
          const option = options.find((a) => a.command.optionId === String(i));
          const isPicked = !!option && selected?.id === option.id;
          return (
            <button
              key={i}
              disabled={disabled || !option}
              aria-label={`城市 ${i + 1}${built ? `，已有${FACILITY_BY_ID[built.cardId].name}${built.used ? "，已用于宣告" : ""}` : "，空地"}`}
              aria-pressed={isPicked}
              className={`${isPicked ? "picked" : ""} ${built?.used ? "is-declared" : ""}`}
              onClick={() => option && onSelect(option)}
            >
              {built ? (
                <img
                  src={assetUrl(FACILITY_BY_ID[built.cardId].image)}
                  alt={FACILITY_BY_ID[built.cardId].name}
                />
              ) : isPicked ? (
                <img src={assetUrl(card.image)} alt="" />
              ) : (
                <span>+</span>
              )}
              <small>{i + 1}</small>
              {built?.used && <span className="declared-label">已宣告</span>}
            </button>
          );
        })}
      </div>
      <div className="extension-terms">
        <p>
          <b>技能放置</b>：免费，不需要资源或金券。点城市里的空格，再确认放置。
        </p>
      </div>
    </div>
  );
}

type ActionKind = "main" | "quick" | "expert" | "end" | "choice";
const ACTION_KINDS: ActionKind[] = ["main", "quick", "expert", "end"];
const ACTION_SECTION_TITLES: Partial<Record<ActionKind, string>> = {
  main: "主要行动",
  quick: "快速行动 · 不占主要行动",
  expert: "企业家技能 · 抉择与专属能力",
};
/**
 * A skill offered both ways (Agnes's tactics: a special action, or a quick
 * one for 2 commands) shares an id up to its last part. Returns that shared
 * stem, or null for a skill offered only one way.
 */
function skillPair(a: LegalAction, all: LegalAction[]) {
  const way = /:(main|quick)$/.exec(a.id);
  if (!way) return null;
  const stem = a.id.slice(0, -way[0].length);
  const other = `${stem}:${way[1] === "main" ? "quick" : "main"}`;
  return all.some((b) => b.id === other) ? stem : null;
}
/** Each pair main first, so the special use sits left and the quick right. */
function pairSkills(items: LegalAction[]) {
  const rank = (a: LegalAction) =>
    skillPair(a, items) && a.group === "quick" ? 1 : 0;
  const stem = (a: LegalAction) => skillPair(a, items) ?? a.id;
  const first = new Map<string, number>();
  items.forEach((a, i) => {
    if (!first.has(stem(a))) first.set(stem(a), i);
  });
  return [...items].sort(
    (a, b) => first.get(stem(a))! - first.get(stem(b))! || rank(a) - rank(b),
  );
}
function actionKind(a: LegalAction): ActionKind {
  if (a.group === "free" && a.id.startsWith("mod-command:")) return "quick";
  if (a.id.startsWith("expert:")) return "expert";
  return a.group === "main" || a.group === "quick" || a.group === "end"
    ? a.group
    : "choice";
}

export function ActionComposer({
  game,
  selected,
  target,
  disabled,
  onSelect,
  onCommit,
  onTarget,
  onDetail,
  hideOptions = false,
  preferredFacility,
  walletShown = false,
}: {
  game: PlayerView;
  selected: LegalAction | null;
  target: string;
  disabled: boolean;
  onSelect: (a: LegalAction | null) => void;
  onCommit: () => void;
  onTarget: (id: string) => void;
  onDetail: (d: CardDetail) => void;
  hideOptions?: boolean;
  preferredFacility?: string;
  /** The window's own bar already shows what you hold. */
  walletShown?: boolean;
}) {
  const [search, setSearch] = useState("");
  const decision = game.decision;
  // Free slots on one site are interchangeable, so a placement lists each
  // site once and takes its first free slot.
  const placing = decision?.kind === "place";
  const listed = game.actions.filter(
    (a, i, all) =>
      (!target || a.target === target) &&
      (!search || a.label.includes(search)) &&
      (!placing || all.findIndex((b) => b.target === a.target) === i),
  );
  // There can be dozens of pieces on the map, so giving up comes first.
  const isSkip = (a: LegalAction) =>
    !!decision?.options.some((o) => o.target) &&
    a.command.optionId === "skip" &&
    !a.target;
  const actions = [
    ...listed.filter(isSkip),
    ...listed.filter((a) => !isSkip(a)),
  ];
  const label = (text: string) =>
    placing ? text.replace(/ · 格 \d+/g, "") : displayLabel(text);
  // On your own turn, main actions, quick actions and the entrepreneur's
  // skills each get a heading and a colour; choices inside a step do not.
  const sections = (
    decision
      ? [{ kind: "choice" as ActionKind, items: actions }]
      : ACTION_KINDS.map((kind) => ({
          kind,
          items:
            kind === "expert"
              ? pairSkills(actions.filter((a) => actionKind(a) === kind))
              : actions.filter((a) => actionKind(a) === kind),
        }))
  ).filter((v) => v.items.length);
  const titled =
    sections.filter((v) => ACTION_SECTION_TITLES[v.kind]).length > 1;
  const option = decision?.options.find(
    (o) => o.id === selected?.command.optionId,
  );
  const preview = option ? choiceDetail(game, option) : null;
  const me = game.players.find((p) => p.id === game.me)!;
  const role =
    selected?.command.type === "role"
      ? ROLE_BY_ID[
          selected.command.mode?.startsWith("flow|")
            ? selected.command.mode.split("|")[1]
            : me.selected!
        ]
      : null;
  const roleMode = selected?.command.mode?.split("|").at(-1);
  const isOripathyChoice = ["o:dilemma", "o:entrepreneur-draft"].includes(
    decision?.kind ?? "",
  );
  const boardChoice =
    decision?.kind !== "event" && game.actions.some((a) => a.target);
  const isFacilityChoice = FACILITY_CHOICE_KINDS.includes(decision?.kind ?? "");
  const isBuild = decision?.kind === "build";
  const isExtend = decision?.kind === "extend";
  const isCore = decision?.kind === "o:core";
  const blueprint = blueprintMode(game);
  const isEnterpriseChoice = decision?.options.some((o) =>
    enterpriseForImage(o.image),
  );
  const hasExplanation =
    (preview?.image && decision?.kind !== "event") ||
    preview?.text?.includes("\n") ||
    role ||
    selected?.command.type === "main" ||
    selected?.command.type === "end" ||
    selected?.command.type === "declare";
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Enterprise dossiers show their summary below the cards; keep the selected
    // card in view when the offer list spans several rows.
    if (
      selected &&
      !isBuild &&
      !isExtend &&
      !isCore &&
      !isEnterpriseChoice &&
      !isOripathyChoice &&
      !blueprint &&
      body.current
    )
      body.current.scrollTop = 0;
  }, [
    selected?.id,
    isBuild,
    isExtend,
    isCore,
    isEnterpriseChoice,
    isOripathyChoice,
    blueprint,
  ]);
  // Selling, paying or trading resources: say what you hold right there.
  const showsWallet =
    !walletShown &&
    !!decision &&
    decision.playerId === game.me &&
    !isBuild &&
    !isExtend &&
    !isCore &&
    !blueprint &&
    !isEnterpriseChoice &&
    !isFacilityChoice &&
    (decision.kind === "sell" ||
      decision.options.some((o) => WALLET_WORDS.test(o.label)));
  const atHelm = !decision && !hideOptions;
  return (
    <>
      {atHelm && (
        <div className="helm-screen">
          <div className="helm-cycle">
            <span>第 {game.round} 回合</span>
            <span>第 {game.lap} 轮</span>
          </div>
          <div className="helm-monitor" aria-hidden="true" />
          <div className="helm-location">
            移动城市　·　{me.city ?? "尚未停靠"}
          </div>
        </div>
      )}
      <div
        className={`composer-body ${isEnterpriseChoice ? "enterprise-composer" : ""}${atHelm ? " helm-controls" : ""}`}
        ref={body}
      >
        <p className="decision-title">
          {decision?.title ?? (atHelm ? "选择行动" : "这一步，由你决定")}
        </p>
        <p className="interaction-hint">
          {isEnterpriseChoice
            ? "挑选合作伙伴，查看企业能力，再确认你的选择。"
            : blueprint
              ? "左边是你的私人图纸，右边是公共设施供应：把图纸拖到同色设施上。"
              : isBuild
                ? "设施、位置和费用都由你选择。"
                : isExtend
                  ? "挑一张延伸枢纽，再点城市里的空格。"
                  : isCore
                    ? "技能放置不用付资源：点城市里的空格，再确认放置。"
                    : boardChoice
                      ? "点击棋盘高亮位置，再确认落子。"
                      : decision?.kind === "select-role"
                        ? "挑选一张角色牌，确认后秘密盖放。"
                        : decision
                          ? "点选牌面或选项，查看效果后确认。"
                          : "选择主要行动，也可以先发动角色能力。"}
        </p>
        {!decision && <DeclareBlocked game={game} />}
        {showsWallet && <OwnWallet wallet={me.wallet} game={game} />}
        {selected &&
          !isBuild &&
          !isExtend &&
          !isCore &&
          !blueprint &&
          !isEnterpriseChoice &&
          !isOripathyChoice &&
          !isFacilityChoice &&
          hasExplanation && (
            <div className="action-explanation">
              {preview?.image &&
                decision?.kind !== "event" &&
                !me.hand.some(
                  (id) => ROLE_BY_ID[id].image === preview.image,
                ) && (
                  <button
                    className="preview-art"
                    onClick={() => onDetail(preview)}
                    aria-label="放大所选牌面"
                  >
                    <CardFace src={preview.image} title={preview.title} />
                  </button>
                )}
              {preview?.text &&
                preview.text
                  .split("\n")
                  .slice(1)
                  .map((line, i) => <p key={i}>{line}</p>)}
              {role && (
                <>
                  <h3>{role.name}</h3>
                  {roleMode?.split("-").map((mode, i) => (
                    <p key={i}>
                      <b>{mode === "strategy" ? "策略" : "计谋"}：</b>
                      {mode === "strategy" ? role.strategy : role.tactic}
                    </p>
                  ))}
                </>
              )}
              {selected.command.type === "main" && (
                <p>
                  {actionHelp[selected.id] ??
                    "开始行动后，按提示亲自选择目标。"}
                </p>
              )}
              {selected.command.type === "end" && (
                <p>结束你的本轮行动，交给下一位企业家。</p>
              )}
              {selected.command.type === "declare" &&
                selected.command.patternId && (
                  <div className="declare-preview">
                    <img
                      src={assetUrl(
                        PATTERN_BY_ID[selected.command.patternId].image,
                      )}
                      alt={PATTERN_BY_ID[selected.command.patternId].name}
                    />
                    <p>
                      {PATTERN_BY_ID[selected.command.patternId].description}
                    </p>
                    <b>
                      下一步：亲自挑选设施组合，确认后获得{" "}
                      {PATTERN_BY_ID[selected.command.patternId].score} 分。
                    </b>
                  </div>
                )}
            </div>
          )}
        {hideOptions ? null : isOripathyChoice ? (
          <OripathyChoices
            game={game}
            selected={selected}
            disabled={disabled}
            onSelect={onSelect}
            onDetail={onDetail}
          />
        ) : isEnterpriseChoice ? (
          <EnterpriseChoices
            game={game}
            actions={actions}
            selected={selected}
            disabled={disabled}
            onSelect={onSelect}
            onDetail={onDetail}
            detailFor={(choice) => choiceDetail(game, choice)}
          />
        ) : blueprint ? (
          <BlueprintPicker
            game={game}
            mode={blueprint}
            selected={selected}
            onSelect={onSelect}
            onDetail={onDetail}
            disabled={disabled}
          />
        ) : isBuild ? (
          <BuildPicker
            game={game}
            selected={selected}
            onSelect={onSelect}
            onDetail={onDetail}
            disabled={disabled}
            preferredFacility={preferredFacility}
            walletShown={walletShown}
          />
        ) : isExtend ? (
          <ExtensionPicker
            game={game}
            selected={selected}
            onSelect={onSelect}
            onDetail={onDetail}
            disabled={disabled}
          />
        ) : isCore ? (
          <CorePicker
            game={game}
            selected={selected}
            onSelect={onSelect}
            onDetail={onDetail}
            disabled={disabled}
          />
        ) : isFacilityChoice ? (
          <FacilityChoices
            actions={actions}
            built={me.built}
            selected={selected}
            disabled={disabled}
            onSelect={onSelect}
            onDetail={onDetail}
          />
        ) : decision?.kind === "pattern" ? (
          <PatternPicker
            game={game}
            selected={selected}
            onSelect={onSelect}
            onDetail={onDetail}
            disabled={disabled}
          />
        ) : (
          <>
            {target && (
              <button
                className="subtle-button target-filter"
                onClick={() => {
                  onTarget("");
                  onSelect(null);
                }}
              >
                ← 重选位置 · {target}
              </button>
            )}
            {!decision && !!game.commandIssues?.length && (
              <details className="mod-command-issues">
                <summary>暂不可用的行动 · {game.commandIssues.length}</summary>
                {game.commandIssues.map((v) => (
                  <p key={v.module + ":" + v.id}>
                    {v.label} · {v.reason}
                  </p>
                ))}
              </details>
            )}
            {actions.length > 12 && (
              <input
                className="choice-search"
                aria-label="筛选行动"
                placeholder="输入名称或位置…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            <div
              className={`action-list ${decision?.options.some((o) => o.image) ? "illustrated-choices" : ""}`}
            >
              {sections.map((section) => (
                <Fragment key={section.kind}>
                  {titled && ACTION_SECTION_TITLES[section.kind] && (
                    <h5
                      className="action-section-title"
                      data-action-kind={section.kind}
                    >
                      {ACTION_SECTION_TITLES[section.kind]}
                    </h5>
                  )}
                  {section.items.map((a) => {
                    const o = decision?.options.find(
                      (o) => o.id === a.command.optionId,
                    );
                    const paired =
                      section.kind === "expert" &&
                      skillPair(a, section.items) !== null;
                    return (
                      <div
                        className={`action-row${paired ? ` skill-pair-${a.group}` : ""}`}
                        key={a.id}
                      >
                        <button
                          className={`action-button ${selected?.id === a.id ? "picked" : ""} ${a.group === "end" ? "end-action" : ""} ${a.group === "quick" ? "quick-action" : ""}`}
                          data-action-kind={
                            decision ? undefined : actionKind(a)
                          }
                          disabled={disabled}
                          aria-label={
                            a.quickBadge
                              ? `${a.quickBadge} · ${label(a.label)}`
                              : label(a.label)
                          }
                          aria-pressed={selected?.id === a.id}
                          onClick={() => onSelect(a)}
                        >
                          {o?.image && <img src={assetUrl(o.image)} alt="" />}
                          {a.command.type === "main" && (
                            <ActionEmblem action={a.id} />
                          )}
                          {a.quickBadge && (
                            <strong className="quick-origin">
                              {a.quickBadge}
                            </strong>
                          )}
                          {decision?.kind === "o:build-payment" ? (
                            <SubsidyPayment label={a.label} />
                          ) : !decision && actionKind(a) === "expert" ? (
                            <SkillLabel
                              game={game}
                              text={label(a.label)}
                              way={
                                a.group === "free"
                                  ? "free"
                                  : a.group === "main"
                                    ? "main"
                                    : "quick"
                              }
                            />
                          ) : (
                            <SpecialLabel
                              game={game}
                              text={label(a.label)}
                              quick={!!a.quickBadge}
                            />
                          )}
                          {decision?.kind === "lab" && o && (
                            <LabSwitchGain game={game} lab={Number(o.id)} />
                          )}
                          {a.sources ? (
                            <span className="action-sources" title={a.hint}>
                              {a.sources.map((v) => (
                                <span
                                  key={v.name}
                                  className={`action-source${v.spent ? " spent" : ""}`}
                                >
                                  {v.name}
                                  <b>{v.note}</b>
                                </span>
                              ))}
                            </span>
                          ) : (
                            a.hint && (
                              <em className="action-kind-tag action-source-tag">
                                {a.hint}
                              </em>
                            )
                          )}
                          {a.command.type === "role" &&
                            (a.command.mode?.startsWith("flow|")
                              ? a.command.mode.split("|")[1]
                              : me.selected) === "elysium" &&
                            a.command.mode?.includes("strategy") && (
                              <span
                                className="role-gain"
                                aria-label={`获得 4 ${elysiumGain(me.wallet)
                                  .map((r) => RESOURCE_NAMES[r])
                                  .join(" 或 ")}`}
                              >
                                {elysiumGain(me.wallet).map((r, i) => (
                                  <span key={r}>
                                    {i > 0 && "/"}
                                    <ResourceToken type={r} />
                                  </span>
                                ))}
                                <b>4</b>
                              </span>
                            )}
                          <span aria-hidden="true">
                            {selected?.id === a.id ? "✓" : "›"}
                          </span>
                        </button>
                        {o &&
                          (o.image ||
                            companyImage(game, o) ||
                            (decision?.kind === "lab" &&
                              departmentDetail(Number(o.id)))) && (
                            <button
                              className="choice-detail-button"
                              aria-label={
                                companyImage(game, o)
                                  ? `查看${o.label}的企业板`
                                  : `查看${o.label}的牌面`
                              }
                              onClick={() => onDetail(choiceDetail(game, o))}
                            >
                              ↗
                            </button>
                          )}
                      </div>
                    );
                  })}
                </Fragment>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="commit-tray" aria-live="polite">
        <span className="commit-caption">
          {selected ? "已选 · 等你确认" : "等待你选牌或落子"}
        </span>
        <strong>
          {selected ? (
            <NamedText game={game} text={label(selected.label)} />
          ) : isBuild ? (
            "选择设施 → 城市格 → 付款方式"
          ) : isExtend ? (
            "选择延伸枢纽 → 城市格"
          ) : isCore ? (
            "选择城市格 → 确认放置"
          ) : (
            "先选择，再执行"
          )}
        </strong>
        <div>
          <button
            className="secondary-button"
            disabled={!selected || disabled}
            onClick={() => onSelect(null)}
          >
            取消选择
          </button>
          <button
            className="primary-button"
            disabled={!selected || disabled}
            onClick={onCommit}
          >
            {disabled
              ? "正在结算…"
              : selected?.command.type === "main" ||
                  selected?.command.type === "role" ||
                  selected?.command.type === "special" ||
                  selected?.quickBadge
                ? "执行行动 →"
                : "确认选择 →"}
          </button>
        </div>
      </div>
    </>
  );
}

/**
 * A pattern's special action names the pattern, then what it does this time
 * ("放置 3 个影响力"), which goes on its own line.
 */
/**
 * A pattern the city already forms but cannot be declared: declaring puts a
 * marker on the pattern card, and none is left. Without this the declare
 * action is simply missing, with nothing to say why.
 */
function DeclareBlocked({ game }: { game: PlayerView }) {
  const me = game.players.find((p) => p.id === game.me);
  if (!me || me.availableMarkers > 0 || !game.actions.length) return null;
  const formed = game.patterns.filter(
    (id) =>
      PATTERN_BY_ID[id] &&
      patternMatches(me as unknown as Player, id).length > 0,
  );
  if (!formed.length) return null;
  // Agnes keeps her commands as markers: paying them frees markers.
  const commands =
    me.oripathy?.entrepreneur === "agnes" ? me.oripathy.markers : 0;
  return (
    <p className="declare-blocked" role="note">
      <b>
        已拼出{formed.map((id) => `「${PATTERN_BY_ID[id].name}」`).join("")}
        ，但暂时不能宣告
      </b>
      <span>
        宣告要在样式卡上放 1 个标记，你的可用标记已经用完。
        {commands > 0
          ? "支付指令会把标记退回手里，腾出 1 个就能宣告。"
          : "等有标记回到手里，就能宣告。"}
      </span>
    </p>
  );
}

/**
 * An entrepreneur skill: its effect, and under it which action it takes and
 * what that way costs or adds, in the colour of that kind of action.
 */
function SkillLabel({
  game,
  text,
  way,
}: {
  game: PlayerView;
  text: string;
  way: "main" | "quick" | "free";
}) {
  const note = /^(.*)（(?:快速行动|特殊行动)：(.+)）$/.exec(text);
  return (
    <span className="skill-label">
      <NamedText game={game} text={note ? note[1] : text} />
      <small className="skill-way" data-way={way}>
        {way === "free" ? "自由兑换" : way === "main" ? "主要行动" : "快速行动"}
        {note && ` · ${note[2]}`}
      </small>
    </span>
  );
}

function SpecialLabel({
  game,
  text,
  quick,
}: {
  game: PlayerView;
  text: string;
  quick?: boolean;
}) {
  const [kind, name, ...effect] = text.split(" · ");
  if (kind !== "特殊行动" || !effect.length)
    return (
      <span>
        <NamedText game={game} text={text} />
      </span>
    );
  return (
    <span className="special-action-label">
      <NamedText
        game={game}
        text={quick ? `使用${name}` : `${kind} · ${name}`}
      />
      <small className="special-effect">{effect.join(" · ")}</small>
    </span>
  );
}
