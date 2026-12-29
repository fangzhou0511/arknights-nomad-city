import { assetUrl } from "../resource-media.ts";
import {
  DILEMMA_STATE_TEXT,
  dilemmaState,
  specialMarkers,
  type SpecialMarker,
} from "../entrepreneur-markers.ts";
import { useHoverTip } from "./HoverTip.tsx";
import {
  Fragment,
  useCallback,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import {
  ENTERPRISE_IMAGES,
  ENTERPRISE_NAMES,
  FACILITY_BY_ID,
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
} from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
  Resource,
} from "../../../../packages/rules/src/types.ts";
import { DilemmaPopover } from "./DilemmaPopover.tsx";
import { FlipNumber, PresidentBadge } from "./TableMotion.tsx";
import { TablePiece } from "./TablePieces.tsx";
import { PlayerResourceStrip, ResourceStock } from "./ResourceStock.tsx";
import { MarkerBox } from "./MarkerBox.tsx";
import { ResourceScoreTip } from "./ResourceScoreTip.tsx";
import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";
import { GoodsStrip, TeamChip, TeamScores } from "./ScriptParts.tsx";
import { RuleLedger } from "../creator/RuleLedger.tsx";
import { WorkshopPanels } from "./WorkshopPanels.tsx";
import { parallelWords } from "../parallel-words.ts";
import { RoleSlot } from "./CoveredBacks.tsx";
import {
  BlueprintPopover,
  LastingPopover,
  RolePopover,
} from "./SeatPopovers.tsx";

/** The seat popover key for Martin's blueprints; role ids never start with #. */
const BLUEPRINT_POP = "#blueprint";
import type { CardDetail } from "./EnterprisePanel.tsx";
import { lastingCount, lastingStatus, roleName } from "../role-status.ts";
import { oripathyEnterpriseImage } from "../../../../packages/rules/src/oripathy-data.ts";

/**
 * A seat's status, item by item: each label stays with its number, so a
 * narrow seat moves a whole item such as 「手牌 4」 to the next line instead
 * of leaving the number behind. The separator stays at the end of a line.
 */
/** The note on an entrepreneur marker: its count, then what it is for. */
function markerNote(m: SpecialMarker, opens = false) {
  return (
    <>
      <header>
        <b>
          {m.color && (
            <span style={{ color: m.color }} aria-hidden="true">
              ●{" "}
            </span>
          )}
          {m.label}
        </b>
        <span>{m.value}</span>
      </header>
      <p>{m.note}</p>
      {opens && <small>点击查看各色图纸</small>}
    </>
  );
}

function facts(...items: string[]) {
  return items.map((item, i) => (
    <Fragment key={i}>
      <span className="seat-fact">
        {item}
        {i < items.length - 1 && "\u00a0·"}
      </span>
      {i < items.length - 1 && " "}
    </Fragment>
  ));
}

export function TableDashboard({
  game,
  activeId,
  connectedIds,
  onCity,
  onSupply,
  onEnterprise,
  onUseDilemma,
  resourceFocus = null,
  onResourceFocus,
  onDetail,
}: {
  game: PlayerView;
  activeId?: string;
  connectedIds?: string[];
  onCity: (id: string) => void;
  onSupply: () => void;
  onEnterprise: () => void;
  /** Confirm an available dilemma or panel action. Absent when sending is disabled. */
  onUseDilemma?: (action: LegalAction) => void;
  /** The resource whose harvestable sites are lit on the map. */
  resourceFocus?: Resource | null;
  onResourceFocus?: (type: Resource | null) => void;
  /** Opens a card face, such as a facility held under a lasting role. */
  onDetail?: (detail: CardDetail) => void;
}) {
  const me = game.players.find((p) => p.id === game.me)!;
  // The dilemma card opened from a seat's tag, shown beside the tag.
  const [dilemma, setDilemma] = useState<{
    playerId: string;
    round: number;
    anchor: DOMRect;
  } | null>(null);
  const dilemmaTip = useHoverTip("dilemma-tip");
  const closeDilemma = useCallback(() => setDilemma(null), []);
  // The tags sit inside the seat button: open the card, not the city.
  const openDilemma =
    (playerId: string, round: number) =>
    (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
      if ("key" in event && event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.stopPropagation();
      const anchor = event.currentTarget.getBoundingClientRect();
      dilemmaTip.hide();
      setSeatPop(null);
      setDilemma((open) =>
        open?.playerId === playerId && open.round === round
          ? null
          : { playerId, round, anchor },
      );
    };
  // A seat's role cards this round (roleId null), or one of its lasting roles.
  const [seatPop, setSeatPop] = useState<{
    playerId: string;
    roleId: string | null;
    anchor: DOMRect;
  } | null>(null);
  const closeSeatPop = useCallback(() => setSeatPop(null), []);
  // What an entrepreneur's own marker is for, on a short rest of the pointer.
  const markerTip = useHoverTip("marker-tip");
  const openSeatPop =
    (playerId: string, roleId: string | null) =>
    (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
      if ("key" in event && event.key !== "Enter" && event.key !== " ") return;
      dilemmaTip.hide();
      event.preventDefault();
      event.stopPropagation();
      const anchor = event.currentTarget.getBoundingClientRect();
      setDilemma(null);
      setSeatPop((open) =>
        open?.playerId === playerId && open.roleId === roleId
          ? null
          : { playerId, roleId, anchor },
      );
    };
  const popOpen = (playerId: string, roleId: string | null) =>
    seatPop?.playerId === playerId && seatPop.roleId === roleId;
  return (
    <>
      {markerTip.tip}
      {dilemmaTip.tip}
      <ResourceScoreTip
        player={me}
        players={game.players.length}
        rules={game.rules}
      >
        <div className="section-label">
          <h2>资源储备</h2>
          <MarkerBox key={me.id} count={me.availableMarkers} seat={me.seat} />
        </div>
        <ResourceStock
          wallet={me.wallet}
          counter
          focus={resourceFocus}
          onFocus={onResourceFocus}
        />
        <GoodsStrip game={game} id={me.id} names />
      </ResourceScoreTip>
      {!!game.modRules?.length && (
        <details className="wm-player-panel">
          <summary>工坊规则明细 · {game.modRules.length}</summary>
          <RuleLedger game={game} sources={game.modRules} />
        </details>
      )}
      {game.modLinks?.length ? (
        <WorkshopPanels game={game} onAct={onUseDilemma} />
      ) : null}
      <section className="player-panel">
        <div className="section-label">
          <h2>
            {game.parallel ? parallelWords(game.parallel).heading : "企业家"}
          </h2>
          <span
            className={game.parallel ? "parallel-progress" : undefined}
            role={game.parallel ? "status" : undefined}
          >
            {game.parallel
              ? `${game.parallel.ready.length} / ${game.parallel.participants.length} 已确认`
              : `${game.players.length} 席`}
          </span>
        </div>
        <TeamScores game={game} />
        {game.players.map((p) => (
          <button
            key={p.id}
            data-chat-seat={p.id}
            className={`player-row ${p.id === game.me ? "is-me" : ""} ${p.id === activeId ? "active" : ""}`}
            style={{ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties}
            onClick={() => onCity(p.id)}
            aria-label={`查看${p.name}的城市与资源`}
          >
            <div className="player-row-lead">
              <RoleSlot
                player={p}
                open={popOpen(p.id, null)}
                onOpen={openSeatPop(p.id, null)}
              />
              <div className="entrepreneur-portrait">
                <EntrepreneurPortrait player={p} />
                <span>{PLAYER_SYMBOLS[p.seat]}</span>
              </div>
            </div>
            {game.players[game.first]?.id === p.id && (
              <PresidentBadge compact />
            )}
            <div className="entrepreneur-info">
              <strong>
                {p.name}
                {p.id === game.me && <small> · 你</small>}
                <TeamChip game={game} id={p.id} />
              </strong>
              <small
                className={
                  game.parallel
                    ? `parallel-seat ${game.parallel.ready.includes(p.id) ? "is-ready" : "is-planning"}`
                    : undefined
                }
                data-player-state={
                  game.parallel
                    ? game.parallel.ready.includes(p.id)
                      ? "ready"
                      : "planning"
                    : undefined
                }
              >
                {game.parallel
                  ? game.parallel.ready.includes(p.id)
                    ? game.parallel.kind === "select-role"
                      ? facts("✓ 已盖放", `手牌 ${p.handCount}`)
                      : game.parallel.kind === "harvest"
                        ? "✓ 已确认方案"
                        : "✓ 已选好"
                    : connectedIds && !connectedIds.includes(p.id)
                      ? "离线 · 等待返回"
                      : parallelWords(game.parallel).busy
                  : facts(
                      `可用标记 ${p.availableMarkers}`,
                      `手牌 ${p.handCount}`,
                    )}
              </small>
              {specialMarkers(p, game).length > 0 && (
                <small className="entrepreneur-special">
                  {specialMarkers(p, game).map((m) =>
                    m.pop ? (
                      <span
                        key={m.label}
                        className="special-chip"
                        data-seat-pop
                        role="button"
                        tabIndex={0}
                        aria-haspopup="dialog"
                        aria-expanded={popOpen(p.id, BLUEPRINT_POP)}
                        aria-label={`查看${p.name}的${m.label}：${m.value}`}
                        onMouseEnter={(e) =>
                          markerTip.show(e.currentTarget, markerNote(m, true))
                        }
                        onMouseLeave={markerTip.hide}
                        onClick={(e) => {
                          markerTip.hide();
                          openSeatPop(p.id, BLUEPRINT_POP)(e);
                        }}
                        onKeyDown={openSeatPop(p.id, BLUEPRINT_POP)}
                      >
                        {m.label} <b>{m.value}</b>
                      </span>
                    ) : (
                      <span
                        key={m.label}
                        aria-label={`${m.label} ${m.value}：${m.note}`}
                        tabIndex={0}
                        onFocus={(e) =>
                          markerTip.show(e.currentTarget, markerNote(m))
                        }
                        onBlur={markerTip.hide}
                        onMouseEnter={(e) =>
                          markerTip.show(e.currentTarget, markerNote(m))
                        }
                        onMouseLeave={markerTip.hide}
                      >
                        {m.image && (
                          <img
                            width={21}
                            height={21}
                            style={{ verticalAlign: "middle", marginRight: 4 }}
                            src={assetUrl(m.image)}
                            alt=""
                          />
                        )}
                        {m.color && (
                          <span style={{ color: m.color }} aria-hidden="true">
                            ●{" "}
                          </span>
                        )}
                        {m.label} <b>{m.value}</b>
                        {m.meter && (
                          <progress
                            aria-label={m.label}
                            style={{
                              width: "4em",
                              verticalAlign: "middle",
                              marginLeft: 4,
                            }}
                            max={m.meter.high - m.meter.low}
                            value={m.meter.current - m.meter.low}
                          />
                        )}
                      </span>
                    ),
                  )}
                </small>
              )}
              {!!p.oripathy?.dilemmas.length && (
                <small
                  className="dilemma-strip"
                  aria-label={`${p.name}的抉择：${p.oripathy.dilemmas
                    .map(
                      (d) =>
                        `第 ${d.round} 回合 ${d.side} ${DILEMMA_STATE_TEXT[dilemmaState(d)]}`,
                    )
                    .join("，")}`}
                >
                  {p.oripathy.dilemmas.map((d) => {
                    const state = dilemmaState(d);
                    const glyph = { ready: "●", used: "✓", passive: "∞" }[
                      state
                    ];
                    const explain = (target: HTMLElement) => {
                      if (dilemma) return;
                      dilemmaTip.show(
                        target,
                        <>
                          <header>
                            <b>
                              第 {d.round} 回合 · {d.side} 方案
                            </b>
                            <span data-state={state}>
                              {glyph} {DILEMMA_STATE_TEXT[state]}
                            </span>
                          </header>
                          <small>点击查看抉择牌 ↗</small>
                        </>,
                      );
                    };
                    return (
                      <span
                        key={d.round}
                        className="dilemma-chip"
                        data-state={state}
                        role="button"
                        tabIndex={0}
                        aria-haspopup="dialog"
                        aria-expanded={
                          dilemma?.playerId === p.id &&
                          dilemma.round === d.round
                        }
                        aria-label={`查看${p.name}第 ${d.round} 回合 ${d.side} 方案（${DILEMMA_STATE_TEXT[state]}）`}
                        onMouseEnter={(event) => explain(event.currentTarget)}
                        onMouseLeave={dilemmaTip.hide}
                        onFocus={(event) => {
                          if (event.currentTarget.matches(":focus-visible"))
                            explain(event.currentTarget);
                        }}
                        onBlur={dilemmaTip.hide}
                        onClick={openDilemma(p.id, d.round)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") dilemmaTip.hide();
                          openDilemma(p.id, d.round)(event);
                        }}
                      >
                        {d.round}
                        {d.side}
                        <i aria-hidden="true">{glyph}</i>
                      </span>
                    );
                  })}
                </small>
              )}
              {p.persistent.length > 0 && (
                <small
                  className="lasting-strip"
                  aria-label={`${p.name}的持续角色：${p.persistent
                    .map(
                      (v) =>
                        `${roleName(v.roleId)}（${lastingStatus(v, !!game.oripathy?.pendingRulings, { owner: p.id, gavial: game.oripathy?.gavial })}）`,
                    )
                    .join("，")}`}
                >
                  {p.persistent.map((v) => {
                    const count = lastingCount(v);
                    const name = roleName(v.roleId);
                    const status = lastingStatus(
                      v,
                      !!game.oripathy?.pendingRulings,
                      { owner: p.id, gavial: game.oripathy?.gavial },
                    );
                    const explain = (target: HTMLElement) => {
                      if (seatPop || dilemma) return;
                      dilemmaTip.show(
                        target,
                        <>
                          <header>
                            <b>{name}</b>
                            <span
                              data-state={v.sourceLabel ? "source" : "passive"}
                            >
                              {v.sourceLabel ?? "持续角色"}
                            </span>
                          </header>
                          <p className="lasting-tip-status">{status}</p>
                          <small>点击查看角色详情 ↗</small>
                        </>,
                      );
                    };
                    return (
                      <span
                        key={v.roleId}
                        className="lasting-chip"
                        data-sourced={v.sourceLabel ? true : undefined}
                        data-seat-pop
                        data-role={v.roleId}
                        role="button"
                        tabIndex={0}
                        aria-haspopup="dialog"
                        aria-expanded={popOpen(p.id, v.roleId)}
                        aria-label={`查看${p.name}的持续角色${name}（${v.sourceLabel ? v.sourceLabel + " · " : ""}${status}）`}
                        onMouseEnter={(event) => explain(event.currentTarget)}
                        onMouseLeave={dilemmaTip.hide}
                        onFocus={(event) => {
                          if (event.currentTarget.matches(":focus-visible"))
                            explain(event.currentTarget);
                        }}
                        onBlur={dilemmaTip.hide}
                        onClick={openSeatPop(p.id, v.roleId)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") dilemmaTip.hide();
                          openSeatPop(p.id, v.roleId)(event);
                        }}
                      >
                        {v.sourceLabel ? (
                          <span className="lasting-source">
                            {v.sourceShort ||
                              v.sourceLabel.replace(/角色$/, "") ||
                              v.sourceLabel}
                          </span>
                        ) : (
                          <i aria-hidden="true">∞</i>
                        )}
                        {name}
                        {count !== null && <b>{count}</b>}
                      </span>
                    );
                  })}
                </small>
              )}
            </div>
            <span className="entrepreneur-score">
              <FlipNumber value={p.wallet.score} />
              <small>分</small>
            </span>
            <PlayerResourceStrip wallet={p.wallet} />
            <GoodsStrip game={game} id={p.id} />
          </button>
        ))}
        {dilemma && (
          <DilemmaPopover
            game={game}
            {...dilemma}
            onClose={closeDilemma}
            onUse={onUseDilemma}
          />
        )}
        {seatPop &&
          (seatPop.roleId === BLUEPRINT_POP ? (
            <BlueprintPopover
              game={game}
              playerId={seatPop.playerId}
              anchor={seatPop.anchor}
              onClose={closeSeatPop}
              onDetail={onDetail}
            />
          ) : seatPop.roleId ? (
            <LastingPopover
              game={game}
              playerId={seatPop.playerId}
              roleId={seatPop.roleId}
              anchor={seatPop.anchor}
              onClose={closeSeatPop}
              onDetail={onDetail}
            />
          ) : (
            <RolePopover
              game={game}
              playerId={seatPop.playerId}
              anchor={seatPop.anchor}
              onClose={closeSeatPop}
            />
          ))}
      </section>
      <section className="table-overviews" aria-label="桌面配件">
        <button
          className="table-thumbnail city-thumbnail"
          onClick={() => onCity(game.me)}
          aria-label="我的城市"
        >
          <div className="mini-city" aria-hidden="true">
            {Array.from({ length: 12 }, (_, i) => (
              <span key={i}>
                {me.built[i] && (
                  <img
                    src={assetUrl(FACILITY_BY_ID[me.built[i].cardId].image)}
                    alt=""
                  />
                )}
              </span>
            ))}
          </div>
          <div>
            <strong>移动城市</strong>
            <small>
              {Object.keys(me.built).length} / 12 设施 · {me.city ?? "等待入场"}
            </small>
            <span>展开城市 ↗</span>
          </div>
          <svg
            className="city-thumbnail-model"
            viewBox="-35 -43 70 66"
            aria-hidden="true"
          >
            <TablePiece kind="city" seat={me.seat} />
          </svg>
        </button>
        <button
          className="table-thumbnail facility-thumbnail"
          onClick={onSupply}
          aria-label="设施供应与城市样式"
        >
          <div className="mini-card-stack" aria-hidden="true">
            {game.market.slice(0, 3).map((id) => (
              <img
                key={id}
                src={assetUrl(FACILITY_BY_ID[id.split("@")[0]].image)}
                alt=""
              />
            ))}
          </div>
          <div>
            <strong>设施供应</strong>
            <small>
              {game.market.length} 张待建 · {game.patterns.length} 种样式
            </small>
            <span>查看牌面 ↗</span>
          </div>
        </button>
        {game.expansion && (
          <button
            className="table-thumbnail enterprise-thumbnail"
            onClick={onEnterprise}
            aria-label="合作企业"
          >
            <div className="mini-enterprise" aria-hidden="true">
              {game.activeEnterprises.slice(0, 2).map((id) => (
                <img
                  key={id}
                  src={assetUrl(
                    game.oripathy
                      ? (oripathyEnterpriseImage(id) ?? ENTERPRISE_IMAGES[id])
                      : ENTERPRISE_IMAGES[id],
                  )}
                  alt=""
                />
              ))}
            </div>
            <div>
              <strong>合作企业</strong>
              <small>
                {Object.entries(me.enterprise)
                  .filter(([, level]) => level > 0)
                  .map(([id, level]) => `${ENTERPRISE_NAMES[id]} ${level} 级`)
                  .join(" · ") || "选择合作方向"}
              </small>
              <span>查看企业板 ↗</span>
            </div>
          </button>
        )}
      </section>
    </>
  );
}
